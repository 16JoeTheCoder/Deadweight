// Small WebAudio mixer: decoded one-shots with distance and direction, plus a few loops.
import { deadVoices } from './dead-voice';
import type { Mat } from '@shared/collide';
import { isLate, late } from './late';

export const surfaceSound = (m: Mat): string => (m === 'metal' || m === 'dark' ? 'impact_metal' : m === 'wood' ? 'impact_wood' : 'impact_stone');

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  /** Everything far off: steps back while a gun goes off close by. */
  private far!: GainNode;
  /** All but the ultimates. */
  private others!: GainNode;
  private readonly last = new Map<string, [number, number]>();
  private weather: 'clear' | 'dust' | 'rain' = 'clear';
  private readonly bank = new Map<string, AudioBuffer[]>();
  private readonly loops = new Map<string, { gain: GainNode; src: AudioBufferSourceNode }>();
  private lx = 0; private ly = 0; private lz = 0; private rx = 1; private rz = 0;
  private voices = 0;
  volume = 0.7;
  /** For the voices (see voice.ts). */
  get context(): AudioContext | null { return this.ctx ?? null; }
  get talk(): AudioNode | null { return this.ctx ? this.others : null; }

  /** Browsers only allow sound after a click, so this runs from the first one. */
  async start(): Promise<void> {
    if (this.ctx) { void this.ctx.resume(); return; }
    this.ctx = new AudioContext();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.others = this.ctx.createGain(); this.others.connect(this.master);
    this.far = this.ctx.createGain(); this.far.connect(this.master);
    // Loud things press quiet ones down for a moment, instead of the whole mix crackling.
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.16;
    this.master.connect(comp).connect(this.ctx.destination);
    const base = `${import.meta.env.BASE_URL}assets/sfx/`;
    const list: Record<string, string[]> = await (await fetch(`${base}sfx.json`)).json();
    await Promise.all(Object.entries(list).map(async ([name, files]) => {
      const put = async (get: (f: string) => Promise<ArrayBuffer>): Promise<void> => { this.bank.set(name, await Promise.all(files.map(async (f) => this.ctx!.decodeAudioData(await get(f))))); };
      // The wind is not waited for: it joins when it has come.
      if (files.every((f) => isLate(`sfx/${f}`))) void put((f) => late(`sfx/${f}`)).then(() => this.air(this.weather));
      else await put(async (f) => (await fetch(base + f)).arrayBuffer());
    }));
    // Rain is noise with the top taken off, so it needs no file.
    const n = this.ctx.sampleRate * 2, rain = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = rain.getChannelData(0);
    for (let i = 0, y = 0; i < n; i++) { y += 0.32 * (Math.random() * 2 - 1 - y); d[i] = y * Math.min(1, i / 2000, (n - i) / 2000); }
    this.bank.set('rain', [rain]);
    this.motor(); this.might();
    this.air(this.weather);
  }
  /** The truck's voice, made of numbers: a four-cylinder at 1500 turns a minute, the same under load, tyres on the road, and a skid. */
  private motor(): void {
    const ctx = this.ctx!, R = ctx.sampleRate, put = (name: string, secs: number, f: (t: number, i: number) => number): void => {
      const n = Math.round(R * secs), b = ctx.createBuffer(1, n, R), d = b.getChannelData(0), fade = Math.min(2400, n >> 3);
      for (let i = 0; i < n + fade; i++) { const v = f(i / R, i); if (i < n) d[i] = v; else { const k = (i - n) / fade; d[i - n] = d[i - n] * k + v * (1 - k); } }
      this.bank.set(name, [b]);
    };
    // Two strokes a turn; each cylinder a little different, so that it beats instead of humming.
    const fire = 50, uneven = [1, 0.82, 0.94, 0.76], TAU = Math.PI * 2;
    let low = 0, mid = 0, hiss = 0;
    const pulse = (t: number, sharp: number): number => { const c = t * fire, k = Math.floor(c) & 3, u = c - Math.floor(c); return uneven[k] * (Math.exp(-u * sharp) * Math.sin(TAU * u * 1.6) - 0.25 * Math.exp(-u * 3)); };
    put('engine', 0.96, (t) => { hiss += 0.12 * (Math.random() * 2 - 1 - hiss); low += 0.09 * (pulse(t, 5) + 0.18 * Math.sin(TAU * 25 * t) - low); return low * 1.9 + hiss * 0.16; });
    put('engine_load', 0.96, (t) => { hiss += 0.5 * (Math.random() * 2 - 1 - hiss); mid += 0.3 * (pulse(t, 11) - mid); return Math.tanh(mid * 3.2 + hiss * 0.22 * (0.5 + Math.abs(pulse(t, 6)))) * 0.62; });
    put('horn_on', 1, (t) => Math.tanh(Math.sign(Math.sin(TAU * 392 * t)) * 0.4 + Math.sign(Math.sin(TAU * 311 * t)) * 0.4 + Math.sin(TAU * 784 * t) * 0.3) * 0.5);
    let a = 0, b = 0; put('tyres', 2, () => { a += 0.06 * (Math.random() * 2 - 1 - a); b += 0.25 * (Math.random() * 2 - 1 - b); return a * 2.4 + b * 0.25; });
    let p = 0, w = 0; put('skid', 1.5, (t) => { w += 0.02 * (Math.random() * 2 - 1 - w); p += (TAU * (760 + 900 * w)) / R; b += 0.4 * (Math.random() * 2 - 1 - b); return (Math.sin(p) * 0.35 + Math.sin(p * 1.51 + t) * 0.2) * (0.7 + b) + b * 0.4; });
  }
  /** The ultimates' voices, made of numbers too: a hum that climbs, the blow, a beam, a roar, sparks and ice. */
  private might(): void {
    const ctx = this.ctx!, R = ctx.sampleRate, TAU = Math.PI * 2;
    const put = (name: string, secs: number, f: (t: number, u: number) => number): void => { const n = Math.round(R * secs), b = ctx.createBuffer(1, n, R), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = f(i / R, i / n) * Math.min(1, i / 60, (n - i) / 900); this.bank.set(name, [b]); };
    let p = 0, q = 0, low = 0, mid = 0;
    const noise = (): number => Math.random() * 2 - 1, soft = (k: number): number => (low += k * (noise() - low)), rough = (k: number): number => (mid += k * (noise() - mid));
    put('ult_hum', 1.6, (_t, u) => { p += (TAU * (38 + 70 * u * u)) / R; q += (TAU * (57 + 210 * u * u * u)) / R; return (Math.sin(p) * 0.55 + Math.sin(q) * 0.22 * u + Math.sin(q * 2.01) * 0.1 * u * u) * u * (1 + 0.25 * Math.sin(u * u * 160)); });
    put('ult_boom', 2.2, (t) => { p += (TAU * (30 + 95 * Math.exp(-t * 9))) / R; return Math.tanh(Math.sin(p) * 2.4 * Math.exp(-t * 2.2) + soft(0.03) * 9 * Math.exp(-t * 1.9) + noise() * 0.9 * Math.exp(-t * 40)) * 0.95; });
    put('ult_beam', 0.9, (t, u) => { p += (TAU * (190 - 70 * u)) / R; q += (TAU * (761 - 260 * u + 30 * Math.sin(t * 190))) / R; return Math.tanh(((p % TAU) / Math.PI - 1) * 0.5 + Math.sin(q) * 0.4 + rough(0.5) * 0.9) * (1 - u) ** 1.2 * 0.7; });
    put('ult_fire', 1.7, (t, u) => (soft(0.05) * 5 + rough(0.35) * 0.5 * (0.6 + 0.4 * Math.sin(t * 61))) * Math.min(1, u * 9) * (1 - u) ** 1.5 * 0.8);
    put('beep', 0.09, (t, u) => Math.sin(TAU * 1480 * t) * Math.min(1, u * 20) * (1 - u) * 0.5);
    put('buzz', 1, (t) => Math.tanh(Math.sin(TAU * 100 * t) * 1.6 + Math.sin(TAU * 200 * t) * 0.9 + Math.sin(TAU * 700 * t) * 0.35 * (Math.sin(TAU * 100 * t) > 0.3 ? 1 : 0)) * 0.3);
    put('horn', 0.7, (t, u) => Math.tanh((Math.sign(Math.sin(TAU * 392 * t)) * 0.4 + Math.sign(Math.sin(TAU * 311 * t)) * 0.4 + Math.sin(TAU * 784 * t) * 0.3)) * Math.min(1, u * 30, (1 - u) * 12) * 0.35);
    let gate = 0; put('ult_zap', 1.1, (_t, u) => { if (Math.random() < 90 / R) gate = 1; gate *= 1 - 260 / R; p += (TAU * 100) / R; return (noise() * gate * 0.9 + Math.sign(Math.sin(p)) * 0.14 * (1 - u)) * (1 - u); });
    put('ult_ice', 1.8, (t, u) => { let v = 0; for (let k = 0; k < 6; k++) v += Math.sin(TAU * t * (1310 + 517 * k + 60 * Math.sin(k * 7))) * Math.exp(-t * (2.2 + k)) * 0.16; return v + rough(0.6) * 0.5 * Math.exp(-t * 7) + soft(0.04) * 2 * (1 - u) ** 2; });
    // Slice 17: shock cage crack & hot metal sizzle, flare strike, engine knock warning, loose part clatter, plough hinge clank.
    let zgate = 0; put('shock_crack', 0.65, (t, u) => { if (Math.random() < 160 / R) zgate = 1; zgate *= 1 - 380 / R; const snap = Math.exp(-t * 48) * (noise() * 1.4 + Math.sin(TAU * 920 * t) * 0.5); const arc = (noise() * zgate * 0.85 + Math.sin(TAU * 120 * t) * 0.25) * Math.exp(-t * 4.2); const sizzle = rough(0.55) * 0.35 * (1 - u); return Math.tanh((snap + arc + sizzle) * 1.4) * 0.85; });
    put('flare_strike', 0.75, (t, u) => (Math.exp(-t * 42) * noise() * 0.9 + rough(0.45) * (0.28 + 0.18 * Math.sin(t * 70)) * Math.min(1, u * 12) * (1 - u * 0.6)) * 0.65);
    put('engine_knock', 0.26, (t) => (Math.sin(TAU * 210 * t) * Math.exp(-t * 36) + Math.sin(TAU * 520 * t) * Math.exp(-t * 55) * 0.55 + soft(0.18) * Math.exp(-t * 24)) * 0.75);
    put('part_drop', 0.55, (t) => (Math.sin(TAU * 340 * t) * Math.exp(-t * 14) + Math.sin(TAU * 615 * t) * Math.exp(-t * 19) * 0.5 + Math.sin(TAU * 240 * Math.max(0, t - 0.18)) * (t > 0.18 ? Math.exp(-(t - 0.18) * 18) : 0) * 0.65 + rough(0.3) * Math.exp(-t * 25) * 0.3) * 0.65);
    put('plough_clank', 0.42, (t) => (Math.sin(TAU * 145 * t) * Math.exp(-t * 14) + Math.sin(TAU * 410 * t) * Math.exp(-t * 28) * 0.5 + soft(0.12) * Math.exp(-t * 10) * 1.4) * 0.75);
    deadVoices(put, R);
  }
  /** Everything else falls quiet for a while, down to `left`, then comes back. The ultimates themselves are heard over it. */
  hush(seconds: number, left: number): void {
    const { ctx } = this; if (!ctx) return;
    const t = ctx.currentTime; for (const g of [this.others.gain, this.far.gain]) { g.cancelScheduledValues(t); g.setTargetAtTime(left, t, seconds ? 0.12 : 0.03); if (seconds) g.setTargetAtTime(1, t + seconds, 0.05); }
  }
  /** Wind and rain for the weather. */
  air(w: 'clear' | 'dust' | 'rain'): void { this.weather = w; this.loop('ambience', w === 'dust' ? 0.7 : 0.32, w === 'dust' ? 0.82 : 1); this.loop('rain', w === 'rain' ? 0.16 : 0); }
  listen(x: number, y: number, z: number, yaw: number): void { this.lx = x; this.ly = y; this.lz = z; this.rx = Math.cos(yaw); this.rz = -Math.sin(yaw); }

  play(name: string, volume = 1, rate = 1, at?: { x: number; y: number; z: number }, range = 40): void {
    const set = this.bank.get(name), ctx = this.ctx;
    if (!set?.length || !ctx) return;
    let gain = volume, pan = 0, far = 0;
    if (at) {
      const dx = at.x - this.lx, dy = at.y - this.ly, dz = at.z - this.lz, d = Math.hypot(dx, dy, dz);
      if (d > range * 3) return;
      gain *= 1 / (1 + (d / (range * 0.25)) ** 1.5);
      pan = d > 0.5 ? ((dx * this.rx + dz * this.rz) / d) * 0.8 : 0;
      far = Math.min(1, d / range);
    }
    // In a big fight the faintest go first, and the same sound twice in one instant is only the louder one.
    if (gain < 0.004 || this.voices > 48 || (this.voices > 20 && gain < 0.03) || (this.voices > 32 && gain < 0.1)) return;
    const t = ctx.currentTime, was = this.last.get(name);
    if (was && t - was[0] < 0.03 && gain <= was[1]) return;
    if (was) { was[0] = t; was[1] = gain; } else this.last.set(name, [t, gain]);
    if (gain > 0.45 && /_(near|mid|close)$|blast|explo/.test(name)) { const f = this.far.gain; f.cancelScheduledValues(t); f.setTargetAtTime(0.5, t, 0.01); f.setTargetAtTime(1, t + 0.12, 0.25); }
    const src = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createStereoPanner();
    src.buffer = set[Math.floor(Math.random() * set.length)];
    src.playbackRate.value = rate * (0.97 + Math.random() * 0.06);
    g.gain.value = gain;
    p.pan.value = pan;
    if (far > 0.25) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 14000 * (1 - far * 0.8);
      src.connect(f).connect(g);
    } else src.connect(g);
    g.connect(p).connect(name.startsWith('ult_') ? this.master : far > 0.25 ? this.far : this.others);
    this.voices++;
    src.onended = () => { this.voices--; };
    src.start();
  }
  /** Keep a loop running at a volume; 0 fades it out. */
  loop(name: string, volume: number, rate = 1): void {
    const ctx = this.ctx, buf = this.bank.get(name)?.[0];
    if (!ctx || !buf) return;
    let l = this.loops.get(name);
    if (!l) {
      if (volume <= 0) return;
      const src = ctx.createBufferSource(), gain = ctx.createGain();
      src.buffer = buf; src.loop = true; gain.gain.value = 0;
      src.connect(gain).connect(this.others);
      src.start();
      l = { gain, src };
      this.loops.set(name, l);
    }
    l.gain.gain.setTargetAtTime(volume, ctx.currentTime, 0.06);
    l.src.playbackRate.setTargetAtTime(rate, ctx.currentTime, 0.1);
  }
}
