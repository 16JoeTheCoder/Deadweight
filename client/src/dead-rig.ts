// The dead's skeletons, worked out once at load: every frame of every clip becomes a row of skin matrices for the shader.
// Runners take their clips from zombie-clips; the fused ones have none in their files, so their motion is posed here
// (ported from art/zombies/src/aboms.mjs, with strides long enough for the speed they really move at).
// All of this works in the files' own right-handed space; the matrices come out mirrored into the game's.

type V3 = number[];
type Q = number[];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const lerp = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => mul(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));
const qq = (a: Q, b: Q): Q => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const inv = (q: Q): Q => [-q[0], -q[1], -q[2], q[3]];
const rot = (q: Q, v: V3): V3 => { const t = mul(cross(q, v), 2); return add(add(v, mul(t, q[3])), cross(q, t)); };
const axisX = (a: number): Q => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
const euler = (p: number, y: number, r: number): Q => qq([0, Math.sin(y / 2), 0, Math.cos(y / 2)], qq(axisX(p), [0, 0, Math.sin(r / 2), Math.cos(r / 2)]));
const between = (a: V3, b: V3): Q => { const x = norm(a), y = norm(b), c = cross(x, y), w = 1 + dot(x, y), l = Math.hypot(c[0], c[1], c[2], w) || 1; return [c[0] / l, c[1] / l, c[2] / l, w / l]; };

export interface Skel { names: string[]; parents: number[]; restT: V3[]; restR: Q[]; bindQ: Q[]; bindP: V3[]; id: Record<string, number> }
export interface Range { start: number; rows: number; loop: boolean; duration: number }
export interface Baked { data: Float32Array; rows: number; clips: Record<string, Range> }

export function skeleton(names: string[], parents: number[], restT: V3[], restR: Q[]): Skel {
  const sk: Skel = { names, parents, restT, restR, bindQ: [], bindP: [], id: Object.fromEntries(names.map((n, i) => [n, i])) };
  const bind = solve(sk, restR, restT);
  sk.bindQ = bind.wq; sk.bindP = bind.wp;
  return sk;
}
function solve(sk: Skel, q: Q[], t: V3[]): { wq: Q[]; wp: V3[] } {
  const wq: Q[] = [], wp: V3[] = [];
  for (let j = 0; j < sk.parents.length; j++) {
    const p = sk.parents[j];
    if (p < 0) { wq[j] = q[j]; wp[j] = t[j]; } else { wq[j] = qq(wq[p], q[j]); wp[j] = add(wp[p], rot(wq[p], t[j])); }
  }
  return { wq, wp };
}
/** One posed frame as 3x4 skin matrices, row by row, mirrored in X. */
function writeRow(sk: Skel, q: Q[], t: V3[], out: Float32Array, at: number, size?: Record<number, number>): void {
  const { wq, wp } = solve(sk, q, t);
  for (let j = 0; j < sk.parents.length; j++) {
    const r = qq(wq[j], inv(sk.bindQ[j])), [x, y, z, w] = r, g = size?.[j] ?? 1, m = sub(wp[j], mul(rot(r, sk.bindP[j]), g));
    out.set([
      1 - 2 * (y * y + z * z), -2 * (x * y - w * z), -2 * (x * z + w * y), -m[0],
      -2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), m[1],
      -2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y), m[2],
    ], at + j * 12);
    // Flesh on a swollen bone grows about it; what hangs from that bone does not.
    if (g !== 1) for (let k = 0; k < 12; k++) if (k % 4 !== 3) out[at + j * 12 + k] *= g;
  }
}
function baker(sk: Skel) {
  const frames: Float32Array[] = [], clips: Record<string, Range> = {};
  return {
    clip(name: string, rows: number, loop: boolean, duration: number, pose: (t: number) => { q: Q[]; t: V3[]; size?: Record<number, number> }): void {
      clips[name] = { start: frames.length, rows, loop, duration };
      for (let f = 0; f < rows; f++) { const p = pose(f / (loop ? rows : rows - 1)), row = new Float32Array(sk.parents.length * 12); writeRow(sk, p.q, p.t, row, 0, p.size); frames.push(row); }
    },
    done(): Baked {
      const size = sk.parents.length * 12, data = new Float32Array(size * frames.length);
      frames.forEach((f, i) => data.set(f, i * size));
      return { data, rows: frames.length, clips };
    },
  };
}

export interface ClipFile { joints: string[]; parents: number[]; restT: V3[]; restR: Q[]; clips: Record<string, { frames: number; duration: number; offset: number }> }
/** The runner's clips, in the game's clip format: pelvis (int16 / 8000) then a quaternion per joint. */
export function bakeRunner(sk: Skel, file: ClipFile, bin: Int16Array): Baked {
  const n = file.joints.length, stride = 4 + n * 4, pelvis = sk.id.pelvis, b = baker(sk);
  for (const [name, c] of Object.entries(file.clips)) {
    const loop = name !== 'leap', frames = loop ? c.frames - 1 : c.frames, rows = name === 'idle' ? frames >> 1 : frames;
    b.clip(name, rows, loop, c.duration, (u) => {
      // Frames lie evenly on the clip; take the two around the wanted time.
      const s = u * (c.frames - 1), f = Math.min(c.frames - 2, Math.floor(s)), k = s - f, o = c.offset + f * stride;
      const q = file.joints.map((_, j) => { const a = o + 4 + j * 4, out = [0, 1, 2, 3].map((i) => bin[a + i] * (1 - k) + bin[a + stride + i] * k); const l = Math.hypot(...out) || 1; return out.map((v) => v / l); });
      const t = sk.restT.slice();
      t[pelvis] = [0, 1, 2].map((i) => (bin[o + i] * (1 - k) + bin[o + stride + i] * k) / 8000);
      return { q, t };
    });
  }
  return b.done();
}

/** A skeleton being posed. Turns are "as if the parent were at rest", so children follow parents. */
class Posing {
  readonly q: Q[];
  readonly t: V3[];
  readonly size: Record<number, number> = {};
  private readonly sk: Skel;
  constructor(sk: Skel) { this.sk = sk; this.q = sk.restR.slice(); this.t = sk.restT.slice(); }
  private frame(j: number): Q { const p = this.sk.parents[j]; return p < 0 ? [0, 0, 0, 1] : this.sk.bindQ[p]; }
  turn(name: string, r: Q): void { const j = this.sk.id[name]; if (j === undefined) return; const P = this.frame(j); this.q[j] = qq(qq(qq(inv(P), r), P), this.q[j]); }
  e(name: string, p: number, y: number, r: number): void { this.turn(name, euler(p, y, r)); }
  move(name: string, d: V3): void { const j = this.sk.id[name]; if (j !== undefined) this.t[j] = add(this.t[j], rot(inv(this.frame(j)), d)); }
  private world(j: number): { q: Q; p: V3 } {
    const up = this.sk.parents[j];
    if (up < 0) return { q: this.q[j], p: this.t[j] };
    const w = this.world(up);
    return { q: qq(w.q, this.q[j]), p: add(w.p, rot(w.q, this.t[j])) };
  }
  grow(name: string, k: number): void { const j = this.sk.id[name]; if (j !== undefined) this.size[j] = k; }
  has(name: string): boolean { return this.sk.id[name] !== undefined; }
  pos(name: string): V3 { return this.world(this.sk.id[name]).p; }
  private aim(j: number, from: V3, to: V3): void { const p = this.sk.parents[j], w = qq(between(from, to), this.world(j).q); this.q[j] = p < 0 ? w : qq(inv(this.world(p).q), w); }
  /** Two bones reach for a place, the joint bending to where it already points. */
  reach(upper: string, lower: string, end: string, goal: V3): void {
    const U = this.sk.id[upper], L = this.sk.id[lower], E = this.sk.id[end];
    if (U === undefined || L === undefined || E === undefined) return;
    const base = this.world(U).p, mid = this.world(L).p, tip = this.world(E).p;
    const a = Math.hypot(...sub(mid, base)), b = Math.hypot(...sub(tip, mid)), full = sub(goal, base);
    const dist = Math.max(Math.abs(a - b) * 1.01, Math.min(Math.hypot(...full), (a + b) * 0.999)), d = norm(full);
    const c = Math.max(-1, Math.min(1, (a * a + dist * dist - b * b) / (2 * a * dist)));
    let side = sub(mid, lerp(base, tip, 0.5));
    side = norm(sub(side, mul(d, dot(side, d))));
    const elbow = add(base, add(mul(d, c * a), mul(side, Math.sqrt(1 - c * c) * a)));
    this.aim(U, sub(mid, base), sub(elbow, base));
    const at = this.world(L).p;
    this.aim(L, sub(this.world(E).p, at), sub(add(base, mul(d, dist)), at));
  }
}

const TAU = Math.PI * 2;
const sm = (t: number): number => t * t * (3 - 2 * t);
const clamp = (t: number): number => Math.min(1, Math.max(0, t));
/** Rise, hold, strike: a slow lift, a fast blow and a slow recovery. */
const blow = (t: number) => ({ up: t < 0.45 ? sm(t / 0.45) : t < 0.55 ? 1 - (t - 0.45) / 0.1 : 0, hit: t < 0.45 ? 0 : t < 0.55 ? sm((t - 0.45) / 0.1) : t < 0.7 ? 1 : 1 - sm((t - 0.7) / 0.3) });
const twitch = (t: number, n: number, seed: number): number => { const s = Math.sin((Math.floor(t * n) % n + seed) * 91.7) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; };
/** A planted foot slides back under the body for `st` of the cycle, then swings forward. It covers stride / st metres a cycle. */
const step = (rest: V3, u: number, stride: number, lift: number, st: number): V3 => {
  u = ((u % 1) + 1) % 1;
  if (u < st) return add(rest, [0, 0, stride * (0.5 - u / st)]);
  const v = (u - st) / (1 - st);
  return add(rest, [0, Math.sin(v * Math.PI) * lift, stride * (-0.5 + sm(v))]);
};
/** Metres of model ground one walk cycle covers. */
export const STRIDE: Record<string, number> = { yoke: 1.15 / 0.44, trawler: 1.0 / 0.42, landslide: 1.3 / 0.48, howler: 1.0 / 0.5, tailgater: 1.25 / 0.24 };

type Pose = (t: number, r: Posing) => void;
const reachFeet = (r: Posing, legs: string[][], goals: V3[]): void => legs.forEach((l, i) => r.reach(l[0], l[1], l[2], goals[i]));
const YOKE_LEGS = [['a.thigh_l', 'a.calf_l', 'a.foot_l'], ['a.thigh_r', 'a.calf_r', 'a.foot_r']];
const HANDS = ['fl', 'fr', 'bl', 'br'].flatMap((b) => ['l', 'r'].map((s) => [`${b}.upperarm_${s}`, `${b}.lowerarm_${s}`, `${b}.hand_${s}`]));
const SLIDE_LEGS = ['legL', 'legR'].map((n) => [`${n}.hip`, `${n}.pelvis`, `${n}.foot`]);

const yoke: { walk: Pose; attack: Pose } = {
  walk(t, r) {
    const feet = YOKE_LEGS.map((l) => r.pos(l[2]));
    r.move('core', [0.05 * Math.sin(t * TAU), 0.06 * Math.cos(t * TAU * 2) - 0.1, 0]); r.e('core', 0.07 * Math.sin(t * TAU * 2), 0.09 * Math.sin(t * TAU), 0.07 * Math.sin(t * TAU));
    reachFeet(r, YOKE_LEGS, [step(feet[0], t, 1.15, 0.3, 0.44), step(feet[1], t + 0.5, 1.15, 0.3, 0.44)]);
    for (const [s, o] of [['l', 0], ['r', 0.5]] as const) { r.e(`a.upperarm_${s}`, -0.55 * Math.sin((t + o) * TAU), 0, 0); r.e(`b.upperarm_${s}`, 0.5 * Math.sin((t + o + 0.25) * TAU), 0, 0); r.e(`b.lowerarm_${s}`, -0.35 * Math.max(0, Math.sin((t + o) * TAU)), 0, 0); }
    r.e('b.spine_02', 0.12 * Math.sin(t * TAU * 2 + 1), 0.15 * Math.sin(t * TAU), 0); r.e('a.Head', 0.1, 0.3 * twitch(t, 5, 1), 0.3 * twitch(t, 4, 2)); r.e('b.Head', 0.2 * twitch(t, 4, 5), 0.4 * twitch(t, 5, 6), 0.3 * twitch(t, 3, 7));
  },
  attack(t, r) {
    const { up, hit } = blow(t), feet = YOKE_LEGS.map((l) => r.pos(l[2]));
    r.move('core', [0, -0.07 * hit + 0.04 * up - 0.05, 0.22 * hit - 0.12 * up]); r.e('core', 0.3 * hit - 0.2 * up, 0, 0); r.e('a.spine_02', 0.25 * hit - 0.2 * up, 0, 0); r.e('b.spine_01', 0.5 * hit - 0.45 * up, 0, 0);
    for (const [s, x] of [['l', 0.28], ['r', -0.28]] as const) {
      r.e(`a.upperarm_${s}`, 0.5 * up - 0.9 * hit, 0, 0);
      r.reach(`b.upperarm_${s}`, `b.lowerarm_${s}`, `b.hand_${s}`, lerp(lerp(r.pos(`b.hand_${s}`), [x * 2.4, 2.25, 0.05], up), [x, 0.85, 1.25], hit));
    }
    r.e('a.jaw', 0.3 * up, 0, 0); r.e('b.jaw', 0.35 * up - 0.5 * hit, 0, 0); r.e('b.Head', -0.4 * up + 0.3 * hit, 0, 0);
    reachFeet(r, YOKE_LEGS, feet);
  },
};
/** Its mouth juts out in front, where the throat can be shot (model metres). */
const MAW: V3 = [0, 0.16, 0.22];
const trawler: { walk: Pose; attack: Pose } = {
  walk(t, r) {
    const hands = HANDS.map((h) => r.pos(h[2]));
    r.move('core', [0.03 * Math.sin(t * TAU), 0.05 * Math.cos(t * TAU * 2), 0]); r.e('core', 0.05 * Math.sin(t * TAU * 2), 0.07 * Math.sin(t * TAU), 0.08 * Math.sin(t * TAU));
    r.move('maw', MAW);
    // Diagonal pairs step together, the two hands of a body just apart.
    reachFeet(r, HANDS, hands.map((h, i) => step(h, t + ([0, 0.5, 0.5, 0][i >> 1]) + (i & 1) * 0.09, 1.0, 0.3, 0.42)));
    r.e('maw_top', -0.22 - 0.12 * Math.sin(t * TAU * 2), 0, 0); r.e('maw_bot', 0.22 + 0.12 * Math.sin(t * TAU * 2), 0, 0);
    r.e('top.spine_02', 0.2 * Math.sin(t * TAU), 0.3 * Math.sin(t * TAU + 1), 0); r.e('top.upperarm_l', 0.4 * Math.sin(t * TAU * 2), 0, 0); r.e('top.upperarm_r', 0, 0, 0.4 * Math.sin(t * TAU));
    ['fl', 'fr', 'bl', 'br', 'top', 'rear'].forEach((n, i) => r.e(`${n}.Head`, 0.25 * twitch(t, 4, i), 0.4 * twitch(t, 5, i + 9), 0.3 * twitch(t, 3, i + 20)));
  },
  attack(t, r) {
    const { up, hit } = blow(t), hands = HANDS.map((h) => r.pos(h[2]));
    r.move('core', [0, -0.22 * up + 0.06 * hit, -0.2 * up + 0.5 * hit]); r.e('core', -0.3 * up + 0.12 * hit, 0, 0);
    r.move('maw', MAW);
    r.e('maw_top', -0.22 - 0.6 * up - 0.45 * clamp(hit * 2) * (t < 0.56 ? 1 : 0), 0, 0); r.e('maw_bot', 0.22 + 0.5 * up + 0.4 * (t > 0.45 && t < 0.56 ? 1 : 0), 0, 0);
    // Front legs raised, mouth first.
    reachFeet(r, HANDS, hands.map((h, i) => (i < 4 ? add(h, [(i < 2 ? -0.2 : 0.2) * hit, 0.75 * Math.sin(clamp((t - 0.3) / 0.35) * Math.PI), 0.5 * hit]) : h)));
    r.e('top.upperarm_l', -hit, 0, 0); r.e('top.upperarm_r', -1.2 * hit, 0, 0); r.e('top.jaw', 0.3 * up, 0, 0);
  },
};
const SLIDE_HEADS = ['chestA', 'backA', 'crown', 'armA', 'armB', 'armL'];
const heads = (r: Posing, t: number, k: number): void => SLIDE_HEADS.forEach((n, i) => r.e(`${n}.Head`, k * 0.25 * twitch(t, 6, i), k * 0.45 * twitch(t, 7, i + 9), k * 0.3 * twitch(t, 5, i + 20)));
const landslide: { walk: Pose; attack: Pose } = {
  walk(t, r) {
    const f = SLIDE_LEGS.map((l) => r.pos(l[2])), thud = Math.abs(Math.sin(t * TAU)) ** 0.4;
    r.move('core', [0.09 * Math.sin(t * TAU), 0.09 * thud - 0.19, 0]); r.e('core', 0.06 + 0.04 * Math.sin(t * TAU * 2), 0.1 * Math.sin(t * TAU), 0.06 * Math.sin(t * TAU));
    r.e('chest', 0.05 * Math.sin(t * TAU * 2 + 0.6), -0.14 * Math.sin(t * TAU), 0.03 * Math.sin(t * TAU));
    reachFeet(r, SLIDE_LEGS, [step(f[0], t, 1.3, 0.42, 0.48), step(f[1], t + 0.5, 1.3, 0.42, 0.48)]);
    r.e('armR', 0.32 * Math.sin(t * TAU + 0.5), 0, 0.06 * Math.sin(t * TAU)); r.e('armB.spine_01', 0.18 * Math.sin(t * TAU), 0, 0);
    r.e('armL.upperarm_l', 0.4 * Math.sin(t * TAU * 2), 0, 0); r.e('chestA.upperarm_l', 0.3 * Math.sin(t * TAU * 3), 0.2, 0); r.e('backA.upperarm_r', 0, 0, 0.35 * Math.sin(t * TAU * 2));
    heads(r, t, 1);
  },
  attack(t, r) {
    const { up, hit } = blow(t), f = SLIDE_LEGS.map((l) => r.pos(l[2]));
    r.move('core', [0, -0.26 * hit + 0.04 * up - 0.1, 0.18 * hit - 0.08 * up]); r.e('core', 0.3 * hit - 0.1 * up, 0.25 * up - 0.3 * hit, 0);
    r.e('chest', 0.3 * hit - 0.18 * up, 0.3 * up - 0.3 * hit, 0.1 * up);
    r.e('armR0', -0.6 * up - 0.3 * hit, 0, -0.1 * up); r.e('armR', -0.85 * up - 0.4 * hit, 0, -0.14 * up); r.e('armB.spine_01', -0.6 * up + 0.15 * hit, 0, 0);
    for (const s of ['l', 'r']) r.e(`armB.upperarm_${s}`, -0.4 * up + 0.35 * hit, 0, (s === 'l' ? 0.3 : -0.3) * up);
    r.e('crown.jaw', 0.4 * up, 0, 0); r.e('crown.spine_02', -0.3 * up + 0.2 * hit, 0, 0);
    reachFeet(r, SLIDE_LEGS, f); heads(r, t, up);
  },
};

const HOWL_HEADS = ['h1', 'h2', 'h3', 'h4', 'h5'];
/** Its heads, by how far they are drawn back (above 0) or thrown forward, and how wide the jaws are. */
const mouths = (r: Posing, t: number, back: number, wide: number, shake: number): void => HOWL_HEADS.forEach((n, i) => {
  r.e(`${n}.neck_01`, -0.3 * back, 0, 0); r.e(`${n}.Head`, -0.35 * back + shake * 0.2 * twitch(t, 6, i), shake * 0.4 * twitch(t, 7, i + 9), shake * 0.25 * twitch(t, 5, i + 20)); r.e(`${n}.jaw`, wide, 0, 0);
});
const howler: { walk: Pose; attack: Pose; stand: Pose; swell: Pose } = {
  walk(t, r) {
    const feet = YOKE_LEGS.map((l) => r.pos(l[2]));
    r.move('core', [0.05 * Math.sin(t * TAU), 0.04 * Math.cos(t * TAU * 2) - 0.07, 0]); r.e('core', 0.05 + 0.04 * Math.sin(t * TAU * 2), 0.08 * Math.sin(t * TAU), 0.07 * Math.sin(t * TAU));
    reachFeet(r, YOKE_LEGS, [step(feet[0], t, 1.0, 0.24, 0.5), step(feet[1], t + 0.5, 1.0, 0.24, 0.5)]);
    r.e('a.upperarm_l', -0.45 * Math.sin(t * TAU), 0, 0); r.e('a.upperarm_r', 0.45 * Math.sin(t * TAU), 0, 0);
    // The bag swings after the step.
    r.e('crop', 0.1 * Math.sin(t * TAU * 2 + 1), 0.12 * Math.sin(t * TAU + 0.8), 0); mouths(r, t, 0, -0.1, 1);
  },
  /** Standing off: it breathes, and the heads look about. */
  stand(t, r) {
    const feet = YOKE_LEGS.map((l) => r.pos(l[2])), b = Math.sin(t * TAU * 2);
    r.move('core', [0.03 * Math.sin(t * TAU), 0.012 * b - 0.03, 0]); r.e('core', 0, 0.05 * Math.sin(t * TAU), 0.04 * Math.sin(t * TAU)); r.e('a.spine_02', 0.04 * b, 0, 0);
    r.e('a.upperarm_l', 0.1 * b, 0, 0.05); r.e('a.upperarm_r', 0.08 * b, 0, -0.05); r.grow('crop', 1 + 0.04 * b); mouths(r, t, 0, -0.15, 1);
    reachFeet(r, YOKE_LEGS, feet);
  },
  /** Taking breath: bent back, arms out, heads laid back, the throat twice what it was. */
  swell(t, r) {
    const k = sm(t), feet = YOKE_LEGS.map((l) => r.pos(l[2]));
    r.move('core', [0.012 * Math.sin(t * 40) * k, -0.09 * k, -0.08 * k]); r.e('core', -0.14 * k, 0, 0); r.e('a.spine_02', -0.16 * k, 0, 0);
    r.e('a.upperarm_l', 0.35 * k, 0, 0.55 * k); r.e('a.upperarm_r', 0.35 * k, 0, -0.55 * k); r.e('b.upperarm_l', 0, 0.3 * k, 0.2 * k); r.e('b.upperarm_r', 0, -0.3 * k, -0.2 * k);
    r.grow('crop', 1 + 0.42 * k); r.grow('ruff', 1 + 0.12 * k); r.move('crop', [0, 0.02 * k, 0.09 * k]); mouths(r, t, k, -0.3 * k, 0.3);
    reachFeet(r, YOKE_LEGS, feet);
  },
  /** The scream: everything is flung forward and the bag empties. */
  attack(t, r) {
    const hit = sm(clamp(t / 0.12)), left = 1 - sm(clamp((t - 0.7) / 0.3)), k = hit * left, shiver = Math.sin(t * 95) * k, feet = YOKE_LEGS.map((l) => r.pos(l[2]));
    r.move('core', [0.012 * shiver, -0.1 * k - 0.03, 0.1 * k]); r.e('core', 0.16 * k - 0.14 * (1 - hit), 0, 0.015 * shiver); r.e('a.spine_02', 0.2 * k - 0.16 * (1 - hit), 0, 0);
    r.e('a.upperarm_l', 0.65 * k, 0, 0.6 * k); r.e('a.upperarm_r', 0.65 * k, 0, -0.6 * k);
    r.grow('crop', 1 + 0.42 * (1 - sm(clamp(t / 0.75))) + 0.05 * shiver); mouths(r, t, 1 - hit - 0.75 * k, 0.15 * k - 0.15, 0.25 + 0.5 * k);
    reachFeet(r, YOKE_LEGS, feet);
  },
};
const ARMS_FORE = [['a.upperarm_l', 'a.lowerarm_l', 'a.hand_l'], ['a.upperarm_r', 'a.lowerarm_r', 'a.hand_r']], ARMS_TOP = [['c.upperarm_l', 'c.lowerarm_l', 'c.hand_l'], ['c.upperarm_r', 'c.lowerarm_r', 'c.hand_r']];
const HINDS = [['b.thigh_l', 'b.calf_l', 'b.foot_l'], ['b.thigh_r', 'b.calf_r', 'b.foot_r']], FOURS = [...ARMS_FORE, ...HINDS];
/** Where its hands have hold of the tailgate, when it hangs there (model metres), left and right. */
const HOLD: V3[] = [[0.42, 1.0, 1.0], [-0.42, 1.0, 1.0]], HOLD_TOP: V3[] = [[0.2, 1.2, 1.02], [-0.16, 1.2, 1.04]];
const tailgater: { walk: Pose; attack: Pose; hang: Pose } = {
  /** A gallop: the hands land one after the other, then both feet, and the back bends and stretches between. */
  walk(t, r) {
    const g = FOURS.map((l) => r.pos(l[2])), w = t * TAU, bend = Math.sin(w + 0.5);
    r.move('core', [0, 0.05 * Math.sin(w * 2) - 0.03, 0.05 * bend]); r.e('core', 0.13 * Math.sin(w + 0.9), 0.04 * Math.sin(w), 0.05 * Math.sin(w));
    r.e('fore', -0.16 * bend, 0, 0); r.e('hind', 0.24 * bend, 0, 0);
    reachFeet(r, FOURS, g.map((h, i) => step([h[0] * 0.85, h[1], i < 2 ? 0.72 : -0.62], t + [0, 0.13, 0.52, 0.62][i], 1.25, i < 2 ? 0.34 : 0.28, 0.24)));
    // The one on top reaches for what is ahead.
    ARMS_TOP.forEach((l, i) => { const at = r.pos(l[2]); r.reach(l[0], l[1], l[2], add(at, [0, 0.1 * Math.sin(w + i * 2.2), 0.16 * Math.sin(w * 0.5 * 2 + i * 3)])); });
    r.e('a.Head', -0.1 + 0.12 * bend, 0.2 * twitch(t, 4, 3), 0); r.e('c.Head', 0.1 * twitch(t, 5, 7), 0.35 * twitch(t, 4, 8), 0.25 * twitch(t, 3, 9)); r.e('c.jaw', 0.15 * Math.sin(w), 0, 0);
  },
  attack(t, r) {
    const { up, hit } = blow(t), g = FOURS.map((l) => r.pos(l[2]));
    r.move('core', [0, 0.05 * up - 0.02 * hit, 0.34 * hit - 0.16 * up]); r.e('core', -0.3 * up + 0.08 * hit, 0, 0);
    reachFeet(r, HINDS, [g[2], g[3]]);
    ARMS_FORE.forEach((l, i) => r.reach(l[0], l[1], l[2], lerp(lerp(g[i], [g[i][0] * 1.2, 1.15, 0.7], up), [g[i][0] * 0.5, 0.75, 1.5], hit)));
    ARMS_TOP.forEach((l, i) => r.reach(l[0], l[1], l[2], lerp(r.pos(l[2]), [(i ? -1 : 1) * 0.15, 0.95, 1.5], hit)));
    r.e('a.jaw', 0.2 * up - 0.3 * hit, 0, 0); r.e('c.jaw', 0.2 * up - 0.3 * hit, 0, 0);
  },
  /** On the tailgate: four hands over the edge, it hauls backwards with its feet braced on the road. */
  hang(t, r) {
    const w = t * TAU, pull = 0.5 + 0.5 * Math.sin(w), g = HINDS.map((l) => r.pos(l[2]));
    r.move('core', [0.05 * Math.sin(w), 0.14 - 0.04 * pull, 0.12 - 0.13 * pull]); r.e('core', -0.34 - 0.07 * pull, 0.08 * Math.sin(w), 0.06 * Math.sin(w)); r.e('hind', 0.18, 0, 0);
    ARMS_FORE.forEach((l, i) => r.reach(l[0], l[1], l[2], HOLD[i])); ARMS_TOP.forEach((l, i) => r.reach(l[0], l[1], l[2], HOLD_TOP[i]));
    reachFeet(r, HINDS, g.map((h, i) => add(step([h[0] * 1.1, h[1], -0.45], t * 2 + i * 0.5, 0.34, 0.1, 0.6), [0, 0, 0])));
    r.e('a.Head', 0.15 + 0.25 * twitch(t, 5, 3), 0.35 * twitch(t, 6, 4), 0.2 * twitch(t, 4, 5)); r.e('c.Head', 0.2 + 0.3 * twitch(t, 6, 7), 0.45 * twitch(t, 5, 8), 0.3 * twitch(t, 4, 9)); r.e('c.jaw', 0.2 * Math.sin(w * 3), 0, 0);
  },
};

/** Dropping in a heap: the middle falls and pitches over while what stood on the ground stays there and folds. */
const collapse = (legs: string[][], drop: number, pitch: number): Pose => (t, r) => {
  const k = t * t, feet = legs.map((l) => r.pos(l[2]));
  r.move('core', [0.12 * k, -drop * k, 0.15 * k]); r.e('core', pitch * k, 0.2 * k, 0.35 * k);
  reachFeet(r, legs, feet.map((f, i) => [f[0] * (1 + 0.25 * k), f[1] * (1 - k) + 0.05 * k, f[2] + (i % 2 ? -0.2 : 0.3) * k]));
  for (const name of ['a.Head', 'b.Head', 'fl.Head', 'fr.Head', 'top.Head', ...SLIDE_HEADS.map((n) => `${n}.Head`), ...HOWL_HEADS.map((n) => `${n}.Head`)]) r.e(name, 0.6 * k, 0.3 * k, 0.4 * k);
  r.e('armR0', 0.4 * k, 0, 0.5 * k); r.e('armR', 0.5 * k, 0, 0.3 * k); r.e('b.spine_02', 0.6 * k, 0, -0.5 * k); r.e('a.spine_02', 0.3 * k, 0, 0.3 * k);
};

export type AbomKey = 'yoke' | 'trawler' | 'landslide' | 'howler' | 'tailgater';
/** How each moves, how long its blow takes, and how it falls. */
const MOVES: Record<AbomKey, { m: { walk: Pose; attack: Pose }; blow: number; die: Pose }> = {
  yoke: { m: yoke, blow: 1.3, die: collapse(YOKE_LEGS, 0.62, 1.15) }, trawler: { m: trawler, blow: 1.5, die: collapse(HANDS, 0.62, 0.15) }, landslide: { m: landslide, blow: 2.2, die: collapse(SLIDE_LEGS, 1.35, 1.05) },
  howler: { m: howler, blow: 1.2, die: collapse(YOKE_LEGS, 0.62, 1.2) }, tailgater: { m: tailgater, blow: 0.9, die: collapse(FOURS, 0.42, 0.1) },
};
/** Walk, attack, collapse (and the landslide's drop to its knees, the howler's breath, the tailgater's hold) for one of the fused. */
export function bakeAbom(sk: Skel, key: AbomKey): Baked {
  const b = baker(sk), { m, blow: secs, die } = MOVES[key];
  const run = (fn: Pose) => (t: number) => { const r = new Posing(sk); fn(t, r); return r; };
  b.clip('walk', 24, true, 1, run(m.walk));
  b.clip('attack', 30, false, secs, run(m.attack));
  b.clip('die', 14, false, 0.9, run(die));
  if (key === 'landslide') b.clip('kneel', 8, false, 0.35, run((t, r) => {
    const f = SLIDE_LEGS.map((l) => r.pos(l[2]));
    r.move('core', [0, -0.72 * sm(t), 0.1 * t]); r.e('core', 0.3 * t, 0, 0); r.e('chest', 0.18 * t, 0, 0); r.e('armR', 0.35 * t, 0, 0);
    reachFeet(r, SLIDE_LEGS, f); heads(r, 0.3, t);
  }));
  if (key === 'howler') { b.clip('stand', 32, true, 3.2, run(howler.stand)); b.clip('swell', 14, false, 0.8, run(howler.swell)); }
  if (key === 'tailgater') b.clip('hang', 20, true, 0.9, run(tailgater.hang));
  return b.done();
}
