// What level blocks are made with: seeded random numbers, boxes that are bit-identical in every browser, and local
// coordinates that turn by quarters. Nothing here may call Math.sin, cos, hypot or pow.
import { makeBuilder, type Builder, type Hole } from '../build.ts';
import { box, type BoxOpts, type Brush, type Mat } from '../collide.ts';
import { nextSeed, rand } from '../math.ts';

export interface Slot { x: number; y: number; z: number; yaw: number }
export type V3 = [number, number, number];
export const cm = (v: number): number => Math.round(v * 100) / 100;

export interface Rng {
  /** 0 to 1. */
  f(): number;
  /** Between a and b, in whole centimetres. */
  cm(a: number, b: number): number;
  /** Whole number from a to b, both included. */
  int(a: number, b: number): number;
  chance(p: number): boolean;
  pick<T>(list: readonly T[]): T;
  shuffle<T>(list: T[]): T[];
}
export function makeRng(seed: number): Rng {
  let s = seed >>> 0;
  const f = () => rand(s = nextSeed(s));
  const int = (a: number, b: number) => a + Math.floor(f() * (b - a + 1));
  return {
    f, int,
    cm: (a, b) => cm(a + (b - a) * f()),
    chance: (p) => f() < p,
    pick: (l) => l[int(0, l.length - 1)],
    shuffle: (l) => { for (let i = l.length - 1; i > 0; i--) { const j = int(0, i), t = l[i]; l[i] = l[j]; l[j] = t; } return l; },
  };
}

/** Angles come in steps of 3.75 degrees; 24 steps make a quarter turn. Slot facings use the same steps. */
export const NORTH = 0, EAST = 24, SOUTH = 48, WEST = 72;
const STEP = Math.PI / 48;
const COS = [1, 0.9978589232386035, 0.9914448613738104, 0.9807852804032304, 0.9659258262890683, 0.9469301294951057, 0.9238795325112867,
  0.8968727415326884, 0.8660254037844387, 0.8314696123025452, 0.7933533402912352, 0.7518398074789774, 0.7071067811865476];
const SIN = [0, 0.06540312923014306, 0.13052619222005157, 0.19509032201612825, 0.25881904510252074, 0.3214394653031616, 0.3826834323650898,
  0.442288690219001, 0.5, 0.5555702330196022, 0.6087614290087207, 0.6593458151000688, 0.7071067811865476];
type CS = readonly [number, number];
export function turn(n: number): CS {
  const m = ((n % 96) + 96) % 96, q = Math.floor(m / 24), r = m % 24;
  const c = r <= 12 ? COS[r] : SIN[24 - r], s = r <= 12 ? SIN[r] : COS[24 - r];
  return q === 0 ? [c, s] : q === 1 ? [-s, c] : q === 2 ? [-c, -s] : [s, -c];
}
/** Slopes with exact sides: rise, run, length. */
export const STEEP = [3, 4, 5] as const, EASY = [8, 15, 17] as const, LOW = [5, 12, 13] as const;
export type Slope = readonly [number, number, number];

/** `box()` for yaw then pitch given as cosine and sine, so no engine's own trigonometry is involved. */
const exactBox = (mat: Mat, x: number, y: number, z: number, w: number, h: number, d: number, [cy, sy]: CS, [cp, sp]: CS, solid: boolean, tint: number): Brush => axesBox(mat, x, y, z, w, h, d, [cy, 0, -sy, sy * sp, cp, cy * sp, sy * cp, -sp, cy * cp], solid, tint);
/** The same for a box whose own directions are known. */
export function axesBox(mat: Mat, x: number, y: number, z: number, w: number, h: number, d: number, axes: number[], solid = true, tint = 0): Brush {
  const half = [w / 2, h / 2, d / 2], c = [x, y, z];
  const min: V3 = [0, 0, 0], max: V3 = [0, 0, 0], planes: number[] = [];
  for (let i = 0; i < 3; i++) {
    const e = Math.abs(axes[i]) * half[0] + Math.abs(axes[3 + i]) * half[1] + Math.abs(axes[6 + i]) * half[2];
    min[i] = c[i] - e; max[i] = c[i] + e;
  }
  const add = (nx: number, ny: number, nz: number, dist: number) => {
    for (let i = 0; i < planes.length; i += 4) if (planes[i] * nx + planes[i + 1] * ny + planes[i + 2] * nz > 0.99999) return;
    planes.push(nx, ny, nz, dist);
  };
  for (let a = 0; a < 3; a++) {
    const nx = axes[a * 3], ny = axes[a * 3 + 1], nz = axes[a * 3 + 2], at = nx * x + ny * y + nz * z;
    add(nx, ny, nz, at + half[a]);
    add(-nx, -ny, -nz, half[a] - at);
  }
  for (let i = 0; i < 3; i++) for (const s of [1, -1]) add(i === 0 ? s : 0, i === 1 ? s : 0, i === 2 ? s : 0, s > 0 ? max[i] : -min[i]);
  return { mat, x, y, z, hx: half[0], hy: half[1], hz: half[2], axes, planes: new Float64Array(planes), min, max, solid, tint };
}

/** Everything a block may offer the game, in world space. */
export interface Meta {
  starts: Slot[]; exits: Slot[]; objectives: Slot[]; spawns: Slot[]; lookouts: Slot[]; cameras: Slot[]; droneRoutes: V3[][];
  loot: Slot[]; chassis: Slot[]; stations: Slot[];
  /** The middle of each doorway into a building, facing in. */
  doors: Slot[];
}
export type SlotKind = Exclude<keyof Meta, 'droneRoutes'>;
export const newMeta = (): Meta => ({ starts: [], exits: [], objectives: [], spawns: [], lookouts: [], cameras: [], droneRoutes: [], loot: [], chassis: [], stations: [], doors: [] });
/** What a group of brushes stands for, so that the client can draw a car where the rules know three boxes. Rules never read it. */
export interface Art {
  kind: string;
  /** Place, quarter turns and mirror, like `Place`. */
  x: number; y: number; z: number; q: number; flip: boolean;
  w: number; h: number; d: number;
  /** A number whose meaning belongs to the kind. */
  n: number;
  tint: number;
  /** What it is part of. */
  up: Art | null;
  holes: Opening[];
}
/** A door or window: middle of its foot in the world, and the quarter its outside faces (0 is +z, 1 is +x). `inner` ones join two rooms. */
export interface Opening { x: number; y: number; z: number; q: number; w: number; h: number; t: number; door: boolean; inner: boolean }
export type Tagged = Brush & { art?: Art };
export interface Out { brushes: Tagged[]; anchors: V3[]; meta: Meta; art?: Art | null }
export const newOut = (): Out => ({ brushes: [], anchors: [], meta: newMeta() });
/** Mirror in x first, then `q` quarter turns, then a move. */
export interface Place { x: number; y: number; z: number; q: number; flip: boolean }

/** Colours of a country. */
export interface Look { act: 1 | 2; walls: readonly (readonly [Mat, number])[]; rock: readonly [Mat, number]; road: readonly [Mat, number]; pave: readonly [Mat, number]; ground: readonly [Mat, number] }
export const DESERT: Look = {
  act: 1, walls: [['mud', 0], ['mud', 0.12], ['mud', -0.12], ['plaster', 0], ['plaster', -0.14], ['plaster', 0.1], ['sand', -0.08]],
  rock: ['mud', -0.08], road: ['concrete', -0.62], pave: ['sand', -0.16], ground: ['sand', 0],
};
export const TOWN: Look = {
  act: 2, walls: [['concrete', -0.1], ['concrete', -0.3], ['plaster', -0.22], ['plaster', -0.05], ['mud', -0.32], ['mud', -0.45], ['rubble', 0.1]],
  rock: ['rubble', -0.12], road: ['concrete', -0.95], pave: ['concrete', -0.2], ground: ['rubble', -0.05],
};

export interface Kit extends Omit<Builder, 'brushes' | 'anchors' | 'wall'> {
  r: Rng; look: Look;
  /** A kit in local coordinates of this one. */
  at(x: number, z: number, q?: number, flip?: boolean, y?: number): Kit;
  /** Scenery turned by steps of 3.75 degrees, and tipped (positive lowers its +z end). Never solid. */
  loose(mat: Mat, x: number, y: number, z: number, w: number, h: number, d: number, yaw: number, pitch?: number, tint?: number): void;
  /** A solid sloping slab whose top starts at (x, y, z) and climbs `rise` towards `dir`. */
  ramp(mat: Mat, x: number, y: number, z: number, dir: number, w: number, rise: number, slope?: Slope, t?: number, tint?: number): void;
  slot(kind: SlotKind, x: number, z: number, y?: number, yaw?: number): void;
  route(points: V3[]): void;
  /** Everything built until the returned function is called belongs to one thing. */
  tag(kind: string, o?: { x?: number; y?: number; z?: number; q?: number; w?: number; h?: number; d?: number; n?: number; tint?: number }): () => void;
  /** Notes an opening `at` metres along a wall, `y` its foot. `side` is where its outside lies across the wall, 0 between two rooms. */
  hole(axis: 'x' | 'z', at: number, across: number, y: number, w: number, h: number, t: number, door: boolean, side: number): void;
  /** As in the builder; outer walls are those off the middle. */
  wall(mat: Mat, axis: 'x' | 'z', a: number, b: number, across: number, y: number, h: number, t: number, holes?: Hole[], side?: number): void;
}

export function makeKit(out: Out, r: Rng, look: Look, p: Place): Kit {
  const map = (x: number, z: number): [number, number] => {
    let a = p.flip ? -x : x, b = z;
    for (let i = 0; i < p.q; i++) { const t = a; a = b; b = -t; }
    return [a + p.x, b + p.z];
  };
  const spin = (n: number) => (((p.flip ? -n : n) + p.q * 24) % 96 + 96) % 96;
  const place = (x: number, y: number, z: number): V3 => { const [a, b] = map(x, z); return [cm(a), cm(y + p.y), cm(b)]; };
  const loose: Kit['loose'] = (mat, x, y, z, w, h, d, yaw, pitch = 0, tint = 0) => {
    const c = place(x, y, z);
    out.brushes.push(exactBox(mat, c[0], c[1], c[2], cm(w), cm(h), cm(d), turn(spin(yaw)), turn(pitch), false, tint));
  };
  const add = (mat: Mat, x: number, y: number, z: number, w: number, h: number, d: number, o: BoxOpts = {}) => {
    if (o.solid === false && (o.yaw || o.pitch)) return loose(mat, x, y, z, w, h, d, Math.round((o.yaw ?? 0) / STEP), Math.round((o.pitch ?? 0) / STEP), o.tint);
    const [ax, az] = map(x - w / 2, z - d / 2), [bx, bz] = map(x + w / 2, z + d / 2);
    const x0 = cm(Math.min(ax, bx)), x1 = cm(Math.max(ax, bx)), z0 = cm(Math.min(az, bz)), z1 = cm(Math.max(az, bz)), y0 = cm(y - h / 2 + p.y), y1 = cm(y + h / 2 + p.y);
    if (x1 - x0 < 0.015 || y1 - y0 < 0.015 || z1 - z0 < 0.015) return;
    out.brushes.push(box(mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, { solid: o.solid ?? true, tint: o.tint ?? 0 }));
  };
  const b = makeBuilder(add, (x, y, z) => { out.anchors.push(place(x, y, z)); });
  const slot: Kit['slot'] = (kind, x, z, y = 0, yaw = 0) => {
    const c = place(x, y, z);
    let n = spin(yaw);
    if (n > 48) n -= 96;
    out.meta[kind].push({ x: c[0], y: c[1], z: c[2], yaw: Math.round(n * STEP * 1000) / 1000 });
  };
  const tag: Kit['tag'] = (kind, o = {}) => {
    const c = place(o.x ?? 0, o.y ?? 0, o.z ?? 0), up = out.art ?? null, from = out.brushes.length, q = o.q ?? 0;
    const art: Art = { kind, x: c[0], y: c[1], z: c[2], q: (p.q + (p.flip ? 4 - q : q)) % 4, flip: p.flip, w: o.w ?? 0, h: o.h ?? 0, d: o.d ?? 0, n: o.n ?? 0, tint: o.tint ?? 0, up, holes: [] };
    out.art = art;
    return () => { for (let i = from; i < out.brushes.length; i++) out.brushes[i].art ??= art; out.art = up; };
  };
  const hole: Kit['hole'] = (axis, at, across, y, w, h, t, door, side) => {
    const c = axis === 'x' ? place(at, y, across) : place(across, y, at), out3 = axis === 'x' ? (side < 0 ? SOUTH : NORTH) : side < 0 ? WEST : EAST;
    out.art?.holes.push({ x: c[0], y: c[1], z: c[2], q: spin(out3) / 24, w, h, t, door, inner: !side });
    if (door && side) { if (axis === 'x') slot('doors', at, across, y, out3 + 48); else slot('doors', across, at, y, out3 + 48); }
  };
  return {
    ...b, r, look, loose, slot, tag, hole,
    wall: (mat, axis, a, e, across, y, h, t, holes = [], side = Math.sign(across)) => {
      b.wall(mat, axis, a, e, across, y, h, t, holes);
      for (const o of holes) hole(axis, o.at, across, y + o.y0, o.w, o.y1 - o.y0, t, o.y0 < 0.05 && o.y1 > 2.2, side);
    },
    crate: (x, y, z, s, yaw) => { const done = tag('crate', { x, y, z, w: s, h: s, d: s }); b.crate(x, y, z, s, yaw); done(); },
    pole: (x, z, h) => { const done = tag('pole', { x, z, h }); b.pole(x, z, h); done(); },
    at: (x, z, q = 0, flip = false, y = 0) => {
      const [a, c] = map(x, z);
      return makeKit(out, r, look, { x: a, y: p.y + y, z: c, q: (p.q + (p.flip ? 4 - q : q)) % 4, flip: p.flip !== flip });
    },
    ramp: (mat, x, y, z, dir, w, rise, slope = EASY, t = 0.3, tint = 0) => {
      const [up, run, len] = slope, L = (rise * len) / up, s = up / len, c = run / len, [cy, sy] = turn(spin(dir));
      // Middle of the top face, then down half the thickness along its normal.
      const m = place(x, y, z), f = (L / 2) * c - (t / 2) * -s;
      out.brushes.push(exactBox(mat, m[0] + sy * f, m[1] + (L / 2) * s - (t / 2) * c, m[2] + cy * f, cm(w), t, L, [cy, sy], [c, -s], true, tint));
    },
    route: (pts) => { out.meta.droneRoutes.push(pts.map(([x, y, z]) => place(x, y, z))); },
  };
}

/** 32-bit FNV-1a over the brushes in half-centimetre steps. */
export function hashBrushes(brushes: readonly Brush[]): number {
  let h = 0x811c9dc5;
  const eat = (v: number) => { const n = Math.round(v) | 0; for (let s = 0; s < 32; s += 8) h = Math.imul(h ^ ((n >>> s) & 255), 0x01000193); };
  for (const b of brushes) {
    for (const v of [b.x, b.y, b.z, b.hx, b.hy, b.hz]) eat(v * 200);
    for (const v of b.axes) eat(v * 1000);
    eat(b.tint * 100); eat(b.mat.charCodeAt(0) * 256 + b.mat.charCodeAt(1)); eat(b.solid ? 1 : 0);
  }
  return h >>> 0;
}
