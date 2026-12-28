// The robots' voices: one mp3 sprite each (made by tools/voice/build.py), fetched the first time that robot speaks.
import { isLate, late } from './late';
type At = { x: number; y: number; z: number };
type Ear = At & { yaw: number };
interface Table { sync: number; voices: { file: string; keys: Record<string, [number, number][]> }[] }
interface Bank { buf: AudioBuffer; shift: number; keys: Table['voices'][number]['keys'] }
interface Call { voice: number; keys: string[]; prio: number; at?: At; ear?: Ear; volume: number; asked: number }
interface Line { voice: number; prio: number; end: number; gain: GainNode; pan: StereoPannerNode; srcs: AudioBufferSourceNode[]; at?: At; ear?: Ear; volume: number }

/** Higher cuts in over lower. A line ranks as its highest key; directions add nothing. */
const PRIORITY: Record<string, number> = {
  win: 9, lose: 9, allheads: 9,
  down: 8, pod: 8, fire: 8,
  help: 7, landslide: 7,
  trawler: 6, yoke: 6, engine: 6, tyre: 6, caught: 6, thrown: 6,
  leaper: 5, runner: 5, horde: 5, raider: 5, fuel: 5, stop: 5,
  truck: 4, core: 4, here: 4, landed: 4, junkbody: 4, rebuilt: 4, checkpoint: 4,
  thanks: 3, reload: 2,
  left: 0, right: 0, ahead: 0, behind: 0,
};
/** Robots talking at once, seconds before a robot repeats itself, metres a voice carries well. */
const TALKERS = 2, AGAIN = 4, RANGE = 40;

export class Voices {
  private table: Promise<Table> | null = null;
  private readonly banks = new Map<number, Bank>();
  private readonly loading = new Set<number>();
  private readonly waiting: Call[] = [];
  private readonly lines: Line[] = [];
  private readonly said = new Map<string, number>();

  private readonly ctx: () => AudioContext | null;
  private readonly out: () => AudioNode | null;

  constructor(ctx: () => AudioContext | null, out: () => AudioNode | null) { this.ctx = ctx; this.out = out; }

  /** Robot `voice` (0 to 5) says `keys` one after another. No `at` means it is our own robot. `at` and `listener` are kept and followed. */
  say(voice: number, keys: string[], at?: At, listener?: Ear, volume = 1): void {
    const ctx = this.ctx();
    if (!ctx || ctx.state !== 'running' || !keys.length) return;
    // Only the first key counts for repeats: "Trawler, left" must not silence "Leaper, left".
    const was = this.said.get(`${voice} ${keys[0]}`);
    if (was !== undefined && ctx.currentTime - was < AGAIN) return;
    const call: Call = { voice, keys, prio: Math.max(...keys.map((k) => PRIORITY[k] ?? 0)), at, ear: listener, volume, asked: ctx.currentTime };
    if (this.banks.has(voice)) { this.start(ctx, call); return; }
    // Not here yet: keep the most pressing line of each robot until it is.
    const i = this.waiting.findIndex((w) => w.voice === voice);
    if (i < 0) this.waiting.push(call); else if (call.prio >= this.waiting[i].prio) this.waiting[i] = call;
    void this.load(ctx, voice);
  }

  /** Follow the speakers and drop finished lines. Does nothing while all are quiet. */
  tick(): void {
    if (!this.lines.length) return;
    const ctx = this.ctx();
    if (!ctx) return;
    for (let i = this.lines.length - 1; i >= 0; i--) {
      const l = this.lines[i];
      if (ctx.currentTime >= l.end) this.lines.splice(i, 1); else this.place(l);
    }
  }

  private async load(ctx: AudioContext, voice: number): Promise<void> {
    if (this.loading.has(voice)) return;
    this.loading.add(voice);
    const base = `${import.meta.env.BASE_URL}assets/voice/`;
    const get = async (file: string): Promise<Response> => { const r = await fetch(base + file); if (!r.ok) throw new Error(`${file}: ${r.status}`); return r; };
    try {
      this.table ??= get('voices.json').then((r) => r.json() as Promise<Table>);
      const table = await this.table, v = table.voices[voice];
      if (!v) return;
      const buf = await ctx.decodeAudioData(isLate(`voice/${v.file}`) ? await late(`voice/${v.file}`) : await (await get(v.file)).arrayBuffer()), d = buf.getChannelData(0);
      // Decoders differ in how much silence they leave in front of an mp3, so the file starts with a mark.
      let first = 0;
      while (first < d.length && Math.abs(d[first]) < 0.2) first++;
      const shift = Math.max(-0.1, Math.min(0.1, first / buf.sampleRate - table.sync));
      this.banks.set(voice, { buf, shift, keys: v.keys });
    } catch (e) {
      this.table = null;
      console.warn('voice not loaded', e);
    } finally {
      this.loading.delete(voice);
      const i = this.waiting.findIndex((w) => w.voice === voice);
      if (i >= 0) {
        const [call] = this.waiting.splice(i, 1);
        // Old news is not worth saying.
        if (this.banks.has(voice) && ctx.currentTime - call.asked < 1.5) this.start(ctx, call);
      }
    }
  }

  private start(ctx: AudioContext, c: Call): void {
    const out = this.out(), bank = this.banks.get(c.voice);
    if (!out || !bank) return;
    if (c.at && c.ear && Math.hypot(c.at.x - c.ear.x, c.at.y - c.ear.y, c.at.z - c.ear.z) > RANGE * 3) return;
    const clips = c.keys.map((k) => { const set = bank.keys[k]; return set?.[Math.floor(Math.random() * set.length)]; }).filter((x) => x !== undefined);
    if (!clips.length) return;
    const t = ctx.currentTime;
    for (let i = this.lines.length - 1; i >= 0; i--) if (t >= this.lines[i].end) this.lines.splice(i, 1);
    // One thing at a time per robot, and only so many robots at once.
    let cut = this.lines.findIndex((l) => l.voice === c.voice);
    if (cut < 0 && this.lines.length >= TALKERS) cut = this.lines.reduce((low, l, i) => (l.prio < this.lines[low].prio ? i : low), 0);
    if (cut >= 0) {
      const old = this.lines[cut];
      if (c.prio <= old.prio) return;
      old.gain.gain.setTargetAtTime(0, t, 0.008);
      for (const s of old.srcs) s.stop(t + 0.04);
      this.lines.splice(cut, 1);
    }
    const gain = ctx.createGain(), pan = ctx.createStereoPanner();
    gain.connect(pan).connect(out);
    let end = t + 0.01;
    const srcs = clips.map(([from, length]) => {
      const src = ctx.createBufferSource();
      src.buffer = bank.buf;
      src.connect(gain);
      src.start(end, from + bank.shift, length);
      end += length;
      return src;
    });
    srcs[srcs.length - 1].onended = () => { pan.disconnect(); };
    const line: Line = { voice: c.voice, prio: c.prio, end, gain, pan, srcs, at: c.at, ear: c.ear, volume: c.volume };
    this.place(line);
    this.lines.push(line);
    this.said.set(`${c.voice} ${c.keys[0]}`, t);
  }

  /** Volume and side from where the speaker is, as the other sounds do it. */
  private place(l: Line): void {
    let gain = l.volume, pan = 0;
    const { at, ear } = l;
    if (at && ear) {
      const dx = at.x - ear.x, dy = at.y - ear.y, dz = at.z - ear.z, d = Math.hypot(dx, dy, dz);
      gain *= 1 / (1 + (d / (RANGE * 0.25)) ** 1.5);
      pan = d > 0.5 ? ((dx * Math.cos(ear.yaw) - dz * Math.sin(ear.yaw)) / d) * 0.8 : 0;
    }
    l.gain.gain.value = gain;
    l.pan.pan.value = pan;
  }
}
