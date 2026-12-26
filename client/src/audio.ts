// Small WebAudio mixer: decoded one-shots with distance and direction, plus a few loops.
import type { Mat } from '@shared/collide';

export const surfaceSound = (m: Mat): string => (m === 'metal' || m === 'dark' ? 'impact_metal' : m === 'wood' ? 'impact_wood' : 'impact_stone');

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  /** Everything far off: steps back while a gun goes off close by. */
  private far!: GainNode;
  private readonly last = new Map<string, [number, number]>();
  private weather: 'clear' | 'dust' | 'rain' = 'clear';
  private readonly bank = new Map<string, AudioBuffer[]>();
  private readonly loops = new Map<string, { gain: GainNode; src: AudioBufferSourceNode }>();
  private lx = 0; private ly = 0; private lz = 0; private rx = 1; private rz = 0;
  private voices = 0;
  volume = 0.7;

  /** Browsers only allow sound after a click, so this runs from the first one. */
  async start(): Promise<void> {
    if (this.ctx) { void this.ctx.resume(); return; }
    this.ctx = new AudioContext();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.far = this.ctx.createGain(); this.far.connect(this.master);
    // Loud things press quiet ones down for a moment, instead of the whole mix crackling.
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.16;
    this.master.connect(comp).connect(this.ctx.destination);
    const base = `${import.meta.env.BASE_URL}assets/sfx/`;
    const list: Record<string, string[]> = await (await fetch(`${base}sfx.json`)).json();
    await Promise.all(Object.entries(list).map(async ([name, files]) => {
      this.bank.set(name, await Promise.all(files.map(async (f) => this.ctx!.decodeAudioData(await (await fetch(base + f)).arrayBuffer()))));
    }));
    // Rain is noise with the top taken off, so it needs no file.
    const n = this.ctx.sampleRate * 2, rain = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = rain.getChannelData(0);
    for (let i = 0, y = 0; i < n; i++) { y += 0.32 * (Math.random() * 2 - 1 - y); d[i] = y * Math.min(1, i / 2000, (n - i) / 2000); }
    this.bank.set('rain', [rain]);
    this.air(this.weather);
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
    g.connect(p).connect(far > 0.25 ? this.far : this.master);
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
      src.connect(gain).connect(this.master);
      src.start();
      l = { gain, src };
      this.loops.set(name, l);
    }
    l.gain.gain.setTargetAtTime(volume, ctx.currentTime, 0.06);
    l.src.playbackRate.setTargetAtTime(rate, ctx.currentTime, 0.1);
  }
}
