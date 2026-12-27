// Slice 14 Stage 3: lightweight background moment recorder (<= 200 KB ring buffer, 10 Hz, 20 s)
// and end-of-run clip exporter (720p30 WebM via MediaRecorder, or 1280x720 dashcam PNG fallback card).

export type MomentKind = 'down' | 'rescue' | 'crash' | 'ultimate' | 'clutch';
export type CamAngle = 'dash' | 'hood' | 'chase' | 'side';

export interface MomentFrame {
  t: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  speed: number;
  hull: number;
  fuel: number;
  hp: number;
  seat: number;
  event: number;
}

export interface RecordedMoment {
  id: number;
  kind: MomentKind;
  score: number;
  title: string;
  atSec: number;
  camAngle: CamAngle;
  seed: number;
  frames: MomentFrame[];
}

export interface ClipOptions {
  /** Playback callback invoked while recording to drive camera/scene from recorded frames. */
  onFrame?: (frame: MomentFrame, angle: CamAngle, progress: number) => void;
  /** Target capture frame rate (default 30). */
  fps?: number;
  /** Max clip duration in seconds (default 6, capped to 20). */
  maxDurationS?: number;
  /** Override card title if falling back to a still card. */
  title?: string;
  /** Optional postcard/screenshot image drawn behind the fallback award card. */
  awardImage?: CanvasImageSource | null;
  /** Preferred video bitrate in bits/sec (default 2_500_000 for crisp 720p30). */
  videoBitsPerSecond?: number;
}

export type ClipResult =
  | { ok: true; kind: 'video'; blob: Blob; mimeType: string; durationS: number }
  | { ok: true; kind: 'card'; blob: Blob | null; dataUrl: string };

export const MAX_MOMENTS = 8;
export const RING_SECONDS = 20;
export const SAMPLE_HZ = 10;
export const SAMPLE_DT = 1 / SAMPLE_HZ;
export const RING_FRAMES = RING_SECONDS * SAMPLE_HZ; // 200 frames
const DEDUPE_WINDOW_S = 10;
const FIELDS = 15; // floats per sample in ring buffer (200 * 15 * 4 = 12 KB)

const DEFAULT_ANGLE: Record<MomentKind, CamAngle> = {
  down: 'side',
  rescue: 'chase',
  crash: 'hood',
  ultimate: 'chase',
  clutch: 'dash',
};

const KIND_COLOR: Record<MomentKind, string> = {
  down: '#ef4444',
  rescue: '#22c55e',
  crash: '#f97316',
  ultimate: '#eab308',
  clutch: '#38bdf8',
};

const KIND_LABEL: Record<MomentKind, string> = {
  down: 'MAN DOWN',
  rescue: 'RESCUE',
  crash: 'IMPACT',
  ultimate: 'ULTIMATE',
  clutch: 'CLUTCH',
};

/**
 * Lightweight per-player moment recorder that runs in the background with zero video encoding.
 * Uses a flat Float32Array ring buffer (~12 KB) holding the last 20 s at 10 Hz.
 */
export class MomentRecorder {
  private readonly ring = new Float32Array(RING_FRAMES * FIELDS);
  private head = 0;
  private count = 0;
  private sampleAcc = SAMPLE_DT;
  private clock = 0;
  private nextId = 1;
  private seed = 0;
  private readonly saved: RecordedMoment[] = [];

  /** Approximate memory footprint of the ring buffer + saved moment snapshots in bytes. */
  byteSize(): number {
    let savedBytes = 0;
    for (let i = 0; i < this.saved.length; i++) {
      savedBytes += this.saved[i].frames.length * FIELDS * 8;
    }
    return this.ring.byteLength + savedBytes;
  }

  /** Set the deterministic match/run seed associated with recorded moments. */
  setSeed(seed: number): void {
    this.seed = seed >>> 0;
  }

  /**
   * Push a live decoded state sample. Internally throttled to 10 Hz when `dt` is supplied
   * (zero heap allocations on skipped or recorded ticks).
   */
  record(frame: MomentFrame, dt = SAMPLE_DT): void {
    this.clock = frame.t > this.clock ? frame.t : this.clock + dt;
    this.sampleAcc += dt;
    if (this.sampleAcc < SAMPLE_DT) return;
    this.sampleAcc -= SAMPLE_DT;
    if (this.sampleAcc > SAMPLE_DT) this.sampleAcc = 0;

    const o = this.head * FIELDS;
    const r = this.ring;
    r[o] = frame.t;
    r[o + 1] = frame.x;
    r[o + 2] = frame.y;
    r[o + 3] = frame.z;
    r[o + 4] = frame.vx;
    r[o + 5] = frame.vy;
    r[o + 6] = frame.vz;
    r[o + 7] = frame.yaw;
    r[o + 8] = frame.pitch;
    r[o + 9] = frame.speed;
    r[o + 10] = frame.hull;
    r[o + 11] = frame.fuel;
    r[o + 12] = frame.hp;
    r[o + 13] = frame.seat;
    r[o + 14] = frame.event;

    this.head = (this.head + 1) % RING_FRAMES;
    if (this.count < RING_FRAMES) this.count++;
  }

  /**
   * Tag a notable moment around the current ring buffer window.
   * Deduplicates within 10 s windows (keeping the higher score) and retains the top `MAX_MOMENTS`.
   */
  tag(
    kind: MomentKind,
    score: number,
    title: string,
    camAngle: CamAngle = DEFAULT_ANGLE[kind],
    seed = this.seed,
  ): RecordedMoment | null {
    const atSec = this.clock;
    // Check 10 s deduplication window.
    for (let i = 0; i < this.saved.length; i++) {
      const m = this.saved[i];
      if (Math.abs(m.atSec - atSec) < DEDUPE_WINDOW_S) {
        if (score <= m.score) return null;
        this.saved.splice(i, 1);
        break;
      }
    }

    const moment: RecordedMoment = {
      id: this.nextId++,
      kind,
      score,
      title,
      atSec,
      camAngle,
      seed,
      frames: this.snapshotRing(),
    };

    this.saved.push(moment);
    this.saved.sort((a, b) => b.score - a.score);
    if (this.saved.length > MAX_MOMENTS) {
      this.saved.length = MAX_MOMENTS;
    }
    return moment;
  }

  /** Return all retained moments sorted by descending score. */
  moments(): readonly RecordedMoment[] {
    return this.saved;
  }

  /** Return up to `n` highest-scoring moments. */
  top(n = 3): RecordedMoment[] {
    return this.saved.slice(0, Math.max(0, n));
  }

  /** Reset ring buffer and saved moments for a new run. */
  clear(): void {
    this.ring.fill(0);
    this.head = 0;
    this.count = 0;
    this.sampleAcc = SAMPLE_DT;
    this.clock = 0;
    this.saved.length = 0;
  }

  private snapshotRing(): MomentFrame[] {
    const out: MomentFrame[] = new Array(this.count);
    const r = this.ring;
    const start = (this.head - this.count + RING_FRAMES) % RING_FRAMES;
    for (let i = 0; i < this.count; i++) {
      const idx = (start + i) % RING_FRAMES;
      const o = idx * FIELDS;
      out[i] = {
        t: r[o],
        x: r[o + 1],
        y: r[o + 2],
        z: r[o + 3],
        vx: r[o + 4],
        vy: r[o + 5],
        vz: r[o + 6],
        yaw: r[o + 7],
        pitch: r[o + 8],
        speed: r[o + 9],
        hull: r[o + 10],
        fuel: r[o + 11],
        hp: r[o + 12],
        seat: r[o + 13],
        event: r[o + 14],
      };
    }
    return out;
  }
}

function pickMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'video/webm';
  }
  const candidates = [
    'video/webm;codecs=vp8',
    'video/webm;codecs=vp9',
    'video/webm',
  ];
  for (let i = 0; i < candidates.length; i++) {
    if (MediaRecorder.isTypeSupported(candidates[i])) return candidates[i];
  }
  return '';
}

function formatTimecode(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = Math.floor(s % 60);
  const tenths = Math.floor((s * 10) % 10);
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}.${tenths}`;
}

/**
 * Render a crisp 1280×720 dashcam-styled award card when video recording is unsupported.
 */
export async function renderFallbackCard(
  moment: RecordedMoment,
  title: string = moment.title,
  awardImage?: CanvasImageSource | null,
): Promise<{ ok: true; kind: 'card'; blob: Blob | null; dataUrl: string }> {
  const W = 1280;
  const H = 720;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  if (!g) {
    return { ok: true, kind: 'card', blob: null, dataUrl: '' };
  }

  // Background image or rugged dusk-desert gradient.
  if (awardImage) {
    try {
      g.drawImage(awardImage, 0, 0, W, H);
    } catch {
      const bg = g.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#18202c');
      bg.addColorStop(0.55, '#593b2a');
      bg.addColorStop(1, '#14110f');
      g.fillStyle = bg;
      g.fillRect(0, 0, W, H);
    }
  } else {
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#151c24');
    bg.addColorStop(0.52, '#62412c');
    bg.addColorStop(1, '#120f0d');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
  }

  // Dark dashcam vignette & subtle scanlines.
  const vig = g.createRadialGradient(W * 0.5, H * 0.48, H * 0.25, W * 0.5, H * 0.5, W * 0.65);
  vig.addColorStop(0, 'rgba(0,0,0,0.08)');
  vig.addColorStop(1, 'rgba(0,0,0,0.72)');
  g.fillStyle = vig;
  g.fillRect(0, 0, W, H);

  g.fillStyle = 'rgba(0,0,0,0.06)';
  for (let y = 0; y < H; y += 4) g.fillRect(0, y, W, 1);

  // Dashcam corner frame brackets.
  const pad = 42;
  const arm = 48;
  g.strokeStyle = 'rgba(240,234,216,0.78)';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(pad, pad + arm); g.lineTo(pad, pad); g.lineTo(pad + arm, pad);
  g.moveTo(W - pad - arm, pad); g.lineTo(W - pad, pad); g.lineTo(W - pad, pad + arm);
  g.moveTo(pad, H - pad - arm); g.lineTo(pad, H - pad); g.lineTo(pad + arm, H - pad);
  g.moveTo(W - pad - arm, H - pad); g.lineTo(W - pad, H - pad); g.lineTo(W - pad, H - pad - arm);
  g.stroke();

  // Top bar: REC indicator, cam angle, timecode.
  const accent = KIND_COLOR[moment.kind];
  g.fillStyle = '#ef4444';
  g.beginPath();
  g.arc(pad + 26, pad + 32, 10, 0, Math.PI * 2);
  g.fill();

  g.font = '700 22px monospace';
  g.fillStyle = '#f3eee2';
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.fillText(`REC  ${moment.camAngle.toUpperCase()} CAM`, pad + 48, pad + 32);

  g.textAlign = 'right';
  g.fillStyle = '#e2dcc8';
  g.fillText(`T+${formatTimecode(moment.atSec)}  ·  SEED ${moment.seed}`, W - pad - 20, pad + 32);

  // Moment kind badge.
  const badgeText = KIND_LABEL[moment.kind];
  g.font = '800 20px system-ui, -apple-system, sans-serif';
  const bw = g.measureText(badgeText).width + 32;
  g.fillStyle = accent;
  g.fillRect(pad + 18, H - 230, bw, 38);
  g.fillStyle = '#111315';
  g.textAlign = 'left';
  g.fillText(badgeText, pad + 34, H - 210);

  // Bold title.
  g.fillStyle = '#f8f4ea';
  g.font = '800 54px system-ui, -apple-system, sans-serif';
  g.fillText(title.slice(0, 36), pad + 18, H - 150);

  // Bottom telemetry bar from latest frame.
  const last = moment.frames[moment.frames.length - 1];
  const kmh = last ? Math.round(Math.abs(last.speed) * 3.6) : 0;
  const hull = last ? Math.round(Math.max(0, Math.min(1, last.hull)) * 100) : 100;
  const fuel = last ? Math.round(Math.max(0, Math.min(1, last.fuel)) * 100) : 100;
  const hp = last ? Math.round(Math.max(0, Math.min(1, last.hp)) * 100) : 100;

  g.font = '600 22px monospace';
  g.fillStyle = '#cbd5e1';
  g.fillText(`SPD ${kmh} KM/H   HULL ${hull}%   FUEL ${fuel}%   HP ${hp}%`, pad + 18, H - 86);

  // Mini speed sparkline on the right side.
  if (moment.frames.length > 1) {
    const gx = W - pad - 300;
    const gy = H - 130;
    const gw = 280;
    const gh = 64;
    g.fillStyle = 'rgba(10,14,18,0.58)';
    g.fillRect(gx, gy, gw, gh);
    g.strokeStyle = accent;
    g.lineWidth = 3;
    g.beginPath();
    let maxSpd = 10;
    for (let i = 0; i < moment.frames.length; i++) {
      const s = Math.abs(moment.frames[i].speed);
      if (s > maxSpd) maxSpd = s;
    }
    for (let i = 0; i < moment.frames.length; i++) {
      const x = gx + (i / (moment.frames.length - 1)) * gw;
      const y = gy + gh - 6 - (Math.abs(moment.frames[i].speed) / maxSpd) * (gh - 12);
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob | null>((resolve) => {
    try { canvas.toBlob((b) => resolve(b), 'image/png'); } catch { resolve(null); }
  });
  return { ok: true, kind: 'card', blob, dataUrl };
}

/**
 * Record an end-of-run highlight clip up to 720p30 WebM via `MediaRecorder` + `canvas.captureStream`.
 * Cleanly falls back to `renderFallbackCard` when `MediaRecorder` or `captureStream` is unavailable.
 */
export async function recordMomentClip(
  canvas: HTMLCanvasElement,
  moment: RecordedMoment,
  opts: ClipOptions = {},
): Promise<ClipResult> {
  const title = opts.title ?? moment.title;
  const canStream = typeof MediaRecorder !== 'undefined' && typeof canvas.captureStream === 'function';
  const mimeType = canStream ? pickMimeType() : '';
  if (!canStream || !mimeType) {
    return renderFallbackCard(moment, title, opts.awardImage);
  }

  const fps = Math.max(10, Math.min(30, Math.round(opts.fps ?? 30)));
  const maxDurationS = Math.max(0.5, Math.min(RING_SECONDS, opts.maxDurationS ?? 6));
  const frames = moment.frames;
  const naturalDuration = frames.length > 1 ? Math.max(0.5, frames[frames.length - 1].t - frames[0].t) : maxDurationS;
  const durationS = Math.min(maxDurationS, naturalDuration);

  let stream: MediaStream;
  let recorder: MediaRecorder;
  try {
    stream = canvas.captureStream(fps);
    recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: opts.videoBitsPerSecond ?? 2_500_000,
    });
  } catch {
    return renderFallbackCard(moment, title, opts.awardImage);
  }

  const chunks: Blob[] = [];
  return new Promise<ClipResult>((resolve) => {
    let settled = false;
    let rafId = 0;
    const stopStream = (): void => {
      try {
        for (const tr of stream.getTracks()) tr.stop();
      } catch { /* ignore */ }
    };
    const fallback = async (): Promise<void> => {
      if (settled) return;
      settled = true;
      if (rafId) cancelAnimationFrame(rafId);
      stopStream();
      resolve(await renderFallbackCard(moment, title, opts.awardImage));
    };

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.onerror = () => { void fallback(); };
    recorder.onstop = () => {
      if (settled) return;
      settled = true;
      if (rafId) cancelAnimationFrame(rafId);
      stopStream();
      if (!chunks.length) {
        void renderFallbackCard(moment, title, opts.awardImage).then(resolve);
        return;
      }
      resolve({
        ok: true,
        kind: 'video',
        blob: new Blob(chunks, { type: mimeType }),
        mimeType,
        durationS,
      });
    };

    const startMs = performance.now();
    const step = (): void => {
      if (settled) return;
      const elapsedS = (performance.now() - startMs) / 1000;
      const progress = Math.min(1, elapsedS / durationS);
      if (opts.onFrame && frames.length) {
        const idx = Math.min(frames.length - 1, Math.floor(progress * (frames.length - 1)));
        opts.onFrame(frames[idx], moment.camAngle, progress);
      }
      if (elapsedS >= durationS) {
        try {
          if (recorder.state !== 'inactive') recorder.stop();
        } catch {
          void fallback();
        }
        return;
      }
      rafId = requestAnimationFrame(step);
    };

    try {
      recorder.start(250);
      rafId = requestAnimationFrame(step);
    } catch {
      void fallback();
    }
  });
}
