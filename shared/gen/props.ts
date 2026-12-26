// Pieces that blocks are put together from: houses you can enter, stairs, vehicles, cover, tanks and rocks.
import type { Mat } from '../collide.ts';
import { EASY, EAST, NORTH, SOUTH, STEEP, WEST, cm, type Kit, type Slope } from './kit.ts';

/** Height from one floor to the next: twelve steps of 30 cm. */
export const FL = 3.6;
const RUN = 0.34, WALL_H = 3.3, HEAD = 2.4, SILL = 1.05;
type Paint = readonly [Mat, number];
interface Op { at: number; w: number; door: boolean }

/** Wall made of a head band, a sill band and piers, so a row of openings costs few boxes. */
function band(k: Kit, p: Paint, axis: 'x' | 'z', a: number, b: number, across: number, y: number, h: number, t: number, ops: Op[], side = Math.sign(across)): void {
  const o = { tint: p[1] };
  for (const q of ops) k.hole(axis, q.at, across, y + (q.door ? 0 : SILL), q.w, HEAD - (q.door ? 0 : SILL), t, q.door, side);
  const seg = (s: number, e: number, y0: number, y1: number) => {
    if (e - s < 0.05) return;
    if (axis === 'x') k.put(p[0], (s + e) / 2, y + y0, across, e - s, y1 - y0, t, o);
    else k.put(p[0], across, y + y0, (s + e) / 2, t, y1 - y0, e - s, o);
  };
  if (!ops.length) return seg(a, b, 0, h);
  seg(a, b, HEAD, h);
  let sill = a, pier = a;
  for (const q of ops) {
    const s = q.at - q.w / 2, e = q.at + q.w / 2;
    if (q.door) { seg(sill, s, 0, SILL); sill = e; }
    seg(pier, s, SILL, HEAD);
    pier = e;
  }
  seg(sill, b, 0, SILL);
  seg(pier, b, SILL, HEAD);
}
/** Openings spread evenly over a wall from a to b. `door` is where one must be, if any. */
function openings(k: Kit, a: number, b: number, door: number | null, chance: number, w = 1.2): Op[] {
  const out: Op[] = [], n = Math.floor((b - a - 0.4) / 3.3);
  for (let i = 0; i < n; i++) {
    const at = cm(a + ((i + 0.5) * (b - a)) / n);
    if (door !== null && Math.abs(at - door) < 0.75 + w / 2 + 0.35) continue;
    if (k.r.chance(chance)) out.push({ at, w, door: false });
  }
  if (door !== null) out.push({ at: door, w: 1.5, door: true });
  return out.sort((p, q) => p.at - q.at);
}

/** Outside stairs up to `y + FL`, with a landing. The first step is at (x, z); they climb towards +z (`s` 1) or -z. */
export function flight(k: Kit, mat: Mat, x: number, z: number, y: number, s: number, w = 1.3, landing = 1.4, tint = 0): void {
  for (let i = 0; i < 12; i++) k.put(mat, x, y, z + s * (i + 0.5) * RUN, w, 0.3 * (i + 1), RUN, { tint });
  if (landing) k.put(mat, x, y, z + s * (12 * RUN + landing / 2), w, FL, landing, { tint });
}
/** Rails round a roof with a gap on the +x side between z = g0 and g1. */
function rails(k: Kit, p: Paint, x0: number, x1: number, d: number, y: number, h: number, g0: number, g1: number): void {
  const t = 0.26, o = { tint: p[1] }, m = (x0 + x1) / 2, w = x1 - x0;
  k.put(p[0], m, y, -d / 2 + t / 2, w, h, t, o);
  k.put(p[0], m, y, d / 2 - t / 2, w, h, t, o);
  k.put(p[0], x0 + t / 2, y, 0, t, h, d - 2 * t, o);
  if (g0 - (-d / 2 + t) > 0.1) k.put(p[0], x1 - t / 2, y, (g0 - d / 2 + t) / 2, t, h, g0 + d / 2 - t, o);
  if (d / 2 - t - g1 > 0.1) k.put(p[0], x1 - t / 2, y, (g1 + d / 2 - t) / 2, t, h, d / 2 - t - g1, o);
}
export const corners = (k: Kit, x0: number, x1: number, z0: number, z1: number, y: number) => { for (const x of [x0, x1]) for (const z of [z0, z1]) k.anchor(x, y, z); };

export interface MudHouse { w: number; d: number; two?: boolean; stair?: boolean; p?: Paint; rail?: number }
/** Flat-roofed house centred on the origin: doors on the -z and +z sides, stairs on the +x side (add 1.4 m) to the roof. */
export function mudHouse(k: Kit, o: MudHouse): void {
  const done = k.tag('house', { w: o.w, d: o.d, h: o.two ? 2 : 1, n: k.look.act });
  const { w, d } = o, { r } = k, p = o.p ?? r.pick(k.look.walls), t = 0.4, X = w / 2, Z = d / 2, stair = o.stair ?? true;
  const low: Paint = [p[0], p[1] - 0.06];
  k.put('concrete', 0, 0, 0, w - 0.1, 0.08, d - 0.1, { tint: -0.15 });
  const near = (span: number) => cm(r.pick([-1, 0, 1]) * (span / 2 - 1.6) * 0.9);
  const dS = near(w), dN = near(w);
  band(k, p, 'x', -X, X, -Z + t / 2, 0, WALL_H, t, openings(k, -X, X, dS, 0.8));
  band(k, p, 'x', -X, X, Z - t / 2, 0, WALL_H, t, openings(k, -X, X, dN, 0.55));
  band(k, p, 'z', -Z + t, Z - t, -X + t / 2, 0, WALL_H, t, openings(k, -Z + t, Z - t, null, 0.45));
  band(k, p, 'z', -Z + t, Z - t, X - t / 2, 0, WALL_H, t, stair ? [] : openings(k, -Z + t, Z - t, null, 0.35));
  k.put('concrete', 0, WALL_H, 0, w, 0.3, d + 0.3, { tint: -0.12 + p[1] / 2 });
  const g0 = -Z + 0.3 + 12 * RUN, h = o.rail ?? r.pick([0.5, 0.6, 1.1]), top = (at: number) => { if (stair) flight(k, p[0], at + 0.65, -Z + 0.3, 0, 1, 1.3, 1.4, p[1] - 0.1); };
  top(X);
  for (let x = -X + 0.9; x < X - 0.5; x += 3.2) k.deco('wood', x, 2.86, -Z - 0.35, 0.17, 0.17, 1);
  // A room divider or a table and shelf.
  if (d > 7.5 && r.chance(0.35)) {
    const at = r.chance(0.5) ? -X + 2 : X - 2;
    band(k, low, 'x', -X + t, X - t, r.cm(-0.6, 0.6), 0, WALL_H, 0.22, [{ at, w: 1.6, door: true }], 0);
  } else { const a = r.cm(-1, 1), end = k.tag('table', { x: -X + 1.3, y: 0.08, z: a, w: 0.9, h: 0.8, d: 1.8 }); k.put('wood', -X + 1.3, 0.08, a, 0.9, 0.8, 1.8, { tint: r.cm(-0.1, 0.1) }); end(); }
  k.slot('loot', X - 1.1, Z - 1.6, 0.08, SOUTH);
  if (o.two && w >= 8 && d >= 8) {
    const x1 = X - 3.7;
    rails(k, low, -X, X, d, FL, h, stair ? g0 : Z, stair ? g0 + 1.4 : Z);
    band(k, p, 'x', -X, x1, -Z + t / 2 + 0.02, FL, WALL_H, t, openings(k, -X, x1, null, 0.9));
    band(k, p, 'x', -X, x1, Z - t / 2 - 0.02, FL, WALL_H, t, openings(k, -X, x1, null, 0.6));
    band(k, p, 'z', -Z + t, Z - t, -X + t / 2 + 0.02, FL, WALL_H, t, openings(k, -Z + t, Z - t, null, 0.6));
    band(k, p, 'z', -Z + t, Z - t, x1 - t / 2, FL, WALL_H, t, [{ at: Z - 1.35, w: 1.5, door: true }], 1);
    k.put('concrete', (x1 - X) / 2, FL + WALL_H, 0, X + x1 + 0.1, 0.3, d + 0.3, { tint: -0.12 + p[1] / 2 });
    // Boards where there is room for them, steps where it is tight.
    const boards = d >= 8.8, e = Z - 2.4 - (boards ? 4.8 : 12 * RUN);
    if (boards) { k.ramp('wood', x1 + 0.6, FL, Z - 2.4, SOUTH, 1.2, FL, STEEP, 0.18, -0.05); k.put(p[0], x1 + 0.6, FL, e - 0.6, 1.2, FL, 1.2, { tint: p[1] - 0.1 }); }
    else flight(k, p[0], x1 + 0.6, Z - 2.4, FL, -1, 1.2, 1.2, p[1] - 0.1);
    rails(k, low, -X, x1, d, FL * 2, 0.6, e - 1.2, e);
    k.slot('lookouts', -X + 1.6, 0.4, FL * 2, SOUTH);
    corners(k, -X, x1, -Z, Z, FL * 2 + 0.6);
  } else {
    rails(k, low, -X, X, d, FL, h, stair ? g0 : Z, stair ? g0 + 1.4 : Z);
    if (stair) k.slot('lookouts', -X + 1.4, -Z + 1.5, FL, SOUTH);
    if (r.chance(0.5)) { const end = k.tag('cistern', { x: -X + 1.6, y: FL, z: Z - 1.6, w: 1.2, h: 1.1, d: 1.2 }); k.put('concrete', -X + 1.6, FL, Z - 1.6, 1.2, 1.1, 1.2, { tint: -0.2 }); end(); }
    corners(k, -X, X, -Z, Z, FL + h);
  }
  done();
}

/** Slab with one rectangular hole. */
function slab(k: Kit, p: Paint, X: number, Z: number, y: number, hole?: [number, number, number, number]): void {
  const o = { tint: p[1] };
  if (!hole) { k.put(p[0], 0, y, 0, X * 2, 0.3, Z * 2, o); return; }
  const [a, b, c, e] = hole;
  k.put(p[0], 0, y, (-Z + c) / 2, X * 2, 0.3, c + Z, o);
  k.put(p[0], 0, y, (e + Z) / 2, X * 2, 0.3, Z - e, o);
  k.put(p[0], (-X + a) / 2, y, (c + e) / 2, a + X, 0.3, e - c, o);
  k.put(p[0], (b + X) / 2, y, (c + e) / 2, X - b, 0.3, e - c, o);
}
export interface TownHouse { w: number; d: number; floors: number; roof: 'flat' | 'gable'; p?: Paint; sides?: boolean }
/** Tall house centred on the origin with stairs inside along the +z wall; street door on -z, back door on +z. Needs w >= 9, d >= 8. */
export function townHouse(k: Kit, o: TownHouse): void {
  const done = k.tag('house', { w: o.w, d: o.d, h: o.floors, n: 2, tint: Number(o.roof === 'gable') });
  const { w, d, floors } = o, { r } = k, p = o.p ?? r.pick(k.look.walls), t = 0.4, X = w / 2, Z = d / 2, X0 = -X + 2.6, X1 = X0 + 12 * RUN;
  const stone: Paint = ['concrete', -0.3], dS = cm(r.pick([-1, 0, 1]) * (X - 1.9));
  k.put('concrete', 0, 0, 0, w - 0.1, 0.1, d - 0.1, { tint: -0.35 });
  for (let f = 0; f < floors; f++) {
    const y = f * FL, up = f < floors - 1 || o.roof === 'flat', lane = Z - t - 0.75 - (f % 2) * 1.5;
    band(k, p, 'x', -X, X, -Z + t / 2, y, WALL_H, t, openings(k, -X, X, f ? null : dS, 0.92, 1.3));
    band(k, p, 'x', -X, X, Z - t / 2, y, WALL_H, t, f ? openings(k, X1 - 0.5, X, null, 1) : [{ at: X - 1.35, w: 1.5, door: true }]);
    for (const s of [-1, 1]) band(k, p, 'z', -Z + t, Z - t, s * (X - t / 2), y, WALL_H, t, o.sides === false ? [] : openings(k, -Z + t, Z - 3.6, null, 0.45));
    if (up) {
      // The stairs have gone; whoever fought here laid boards and doors over the holes.
      k.ramp(f % 2 ? 'wood' : 'concrete', X0 - 0.72, y, lane, EAST, 1.45, FL, STEEP, 0.2, -0.15);
    }
    slab(k, f === floors - 1 ? stone : ['wood', -0.05], X, Z, y + WALL_H, up ? [X0 + 0.2, X1, lane - 0.75, lane + 0.75] : undefined);
    if (f) k.deco('concrete', 0, y - 0.32, 0, w + 0.2, 0.22, d + 0.2, { tint: -0.1 });
    // Something to hide behind on every floor.
    if (r.chance(0.7)) k.put('wood', r.cm(-X + 1.5, X - 3.4), y, -Z + 1.6 + r.cm(0, 1), 1.8, 0.85, 0.7, { tint: r.cm(-0.15, 0.1) });
    k.slot(f ? 'lookouts' : 'loot', X - 1.4, -Z + 1.3, f ? y : 0.1, SOUTH);
  }
  const H = floors * FL;
  if (o.roof === 'flat') {
    rails(k, p, -X, X, d, H, 0.9, Z, Z);
    k.put('concrete', X - 1.4, H, -Z + 2.4, 1.5, 1.5, 1.2, { tint: -0.25 });
    corners(k, -X, X, -Z, Z, H + 0.9);
  } else {
    const rise = cm((Z * 8) / 15), roof: Paint = r.pick([['mud', -0.55], ['dark', 0.35], ['rubble', -0.3]] as const);
    k.ramp(roof[0], 0, H, -Z - 0.02, NORTH, w - 0.7, rise, EASY, 0.24, roof[1]);
    k.ramp(roof[0], 0, H, Z + 0.02, SOUTH, w - 0.7, rise, EASY, 0.24, roof[1]);
    // Stepped gables hide the slab ends.
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) k.put(p[0], s * (X - t / 2), H + (i * rise) / 3, 0, t, rise / 3 + 0.35, d * (1 - i / 3), { tint: p[1] });
    k.put('mud', r.pick([-1, 1]) * (X - 1.4), H, 1.2, 0.8, rise + 1, 0.8, { tint: -0.4 });
    corners(k, -X, X, -Z, Z, H + 0.3);
    k.anchor(0, H + rise, 0);
  }
  done();
}

/** A house after the shells: broken walls, a corner of the first floor left, and rubble to climb up to it. Needs w >= 11. */
export function shell(k: Kit, w: number, d: number, p: Paint = k.r.pick(k.look.walls)): void {
  const done = k.tag('ruin', { w, d });
  const { r } = k, X = w / 2, Z = d / 2, t = 0.45;
  k.put('concrete', 0, 0, 0, w, 0.08, d, { tint: -0.35 });
  for (const [axis, a, b, at] of [['x', -X, X, -Z + t / 2], ['x', -X, X, Z - t / 2], ['z', -Z + t, Z - t, -X + t / 2], ['z', -Z + t, Z - t, X - t / 2]] as const) {
    const n = Math.max(3, Math.round((b - a) / 2.6)), gap = r.int(1, n - 2), s = (b - a) / n;
    for (let i = 0; i < n; i++) {
      if (i === gap) continue;
      // Walls stay tall where the floor rests on them.
      const c = a + (i + 0.5) * s, corner = axis === 'x' ? c < 0 && at > 0 : c > 0 && at < 0;
      const h = corner ? r.cm(3.6, 6.5) : r.pick([1.1, 1.3, 2.2, 3.1, 4.4]) + r.cm(0, 0.3);
      if (axis === 'x') k.put(p[0], c, 0, at, s, h, t, { tint: p[1] }); else k.put(p[0], at, 0, c, t, h, s, { tint: p[1] });
    }
  }
  // Room to turn onto the foot of the slope, whatever the width.
  const e = Math.min(-0.1, X - 6.1);
  k.put('wood', (e - X) / 2 - 0.05, WALL_H, Z / 2 - 0.1, X + e - 0.1, 0.3, Z, { tint: -0.1 });
  k.put('concrete', e - 0.25, 0, 0.35, 0.5, WALL_H, 0.5, { tint: -0.3 });
  k.ramp('concrete', e + 4.8, 0, Z / 2, WEST, 2.2, FL, STEEP, 0.3, -0.3);
  rubble(k, X / 2, Z - 1.3, 0.8);
  rubble(k, X / 2 - 1, -Z / 2, 1);
  k.slot('lookouts', -X + 1.6, Z / 2, FL, SOUTH);
  k.slot('loot', -X + 1.5, Z / 2 + 0.6, 0.08, EAST);
  k.anchor(-X, FL + 0.3, Z); k.anchor(0, FL, 0);
  done();
}

/** Solid building nobody can enter, with a grid of dark windows. In a `row` its ends are hidden, so they stay plain. */
export function hulk(k: Kit, w: number, h: number, d: number, p: Paint = k.r.pick(k.look.walls), row = false): void {
  const done = k.tag('hulk', { w, h, d, n: Number(row) });
  const o = { tint: p[1] }, n = Math.max(2, Math.round(w / (row ? 5 : 3))), m = row ? 0 : Math.max(1, Math.round(d / 4)), floors = Math.floor((h - 0.6) / 3.4);
  k.put(p[0], 0, 0, 0, w, h, d, o);
  for (let f = 0; f < floors; f++) k.deco('dark', 0, f * 3.4 + 1.1, 0, w + 0.08, 1.5, d + 0.08, { tint: 0.1 });
  for (let i = 0; i <= n; i++) k.deco(p[0], -w / 2 + 0.7 + (i * (w - 1.4)) / n, 0, 0, 1.3, h - 0.02, d + 0.26, o);
  for (let i = 0; m && i <= m; i++) k.deco(p[0], 0, 0, -d / 2 + 0.75 + (i * (d - 1.5)) / m, w + 0.26, h - 0.04, 1.4, o);
  k.put('concrete', 0, h, 0, w + 0.5, 0.35, d + 0.5, { tint: -0.25 });
  corners(k, -w / 2, w / 2, -d / 2, d / 2, h + 0.3);
  done();
}

// ---- cover and clutter
export function rubble(k: Kit, x: number, z: number, s: number): void {
  const done = k.tag('rubble', { x, z, w: s });
  const { r } = k;
  k.put('rubble', x, 0, z, cm(2 * s), cm(0.5 * s), cm(1.6 * s), { tint: -0.1 });
  k.put('rubble', x + r.cm(-0.3, 0.3) * s, 0, z + r.cm(-0.2, 0.2) * s, cm(1.2 * s), cm(0.85 * s), cm(1 * s));
  for (let i = 0; i < 3; i++) k.loose(i ? 'rubble' : 'concrete', x + r.cm(-1.1, 1.1) * s, 0.12 * s, z + r.cm(-0.9, 0.9) * s, 1.1 * s, 0.35 * s, 0.7 * s, r.int(2, 22), r.int(-6, 6), r.cm(-0.2, 0.05));
  done();
}
export function boulder(k: Kit, x: number, z: number, s: number): void {
  const done = k.tag('boulder', { x, z, w: s });
  const { r } = k, [m, t] = k.look.rock;
  k.put(m, x, 0, z, s, cm(s * 0.75), cm(s * 0.85), { tint: t });
  k.loose(m, x, s * 0.35, z, s * 1.05, s * 0.72, s * 1.05, r.int(6, 18), r.int(-2, 2), t - 0.06);
  done();
}
/** Concrete road barrier along `axis`. */
export function jersey(k: Kit, x: number, z: number, axis: 'x' | 'z', n = 1): void {
  for (let i = 0; i < n; i++) {
    const p = (i - (n - 1) / 2) * 2.75, t = k.r.cm(-0.15, 0.05);
    const done = axis === 'x' ? k.tag('jersey', { x: x + p, z }) : k.tag('jersey', { x, z: z + p, q: 1 });
    if (axis === 'x') { k.put('concrete', x + p, 0, z, 2.6, 0.35, 0.7, { tint: t }); k.put('concrete', x + p, 0.35, z, 2.6, 0.75, 0.34, { tint: t }); }
    else { k.put('concrete', x, 0, z + p, 0.7, 0.35, 2.6, { tint: t }); k.put('concrete', x, 0.35, z + p, 0.34, 0.75, 2.6, { tint: t }); }
    done();
  }
}
/** Sandbag wall, chest high. */
export function bags(k: Kit, x: number, z: number, len: number, axis: 'x' | 'z', h = 1.1): void {
  const done = k.tag('bags', { x, z, w: len, h, d: 0.5, q: axis === 'x' ? 0 : 1 });
  const box = (y: number, l: number, hh: number, t: number, tint: number, solid: boolean, off = 0) =>
    axis === 'x' ? k.put('canvas', x + off, y, z, l, hh, t, { tint, solid }) : k.put('canvas', x, y, z + off, t, hh, l, { tint, solid });
  box(0, len, h, 0.5, -0.3, true);
  for (let i = 0; i < 3; i++) box(0.08 + i * (h / 3), len - 0.1 + (i & 1) * 0.25, h / 3 - 0.14, 0.62, -0.2 + i * 0.04, false, (i & 1) * 0.1);
  done();
}
export function crates(k: Kit, x: number, z: number, n = 2, y = 0): void {
  const { r } = k, s = r.cm(1, 1.35);
  k.crate(x, y, z, s);
  if (n > 1) { const a = z + r.cm(-0.3, 0.3), done = k.tag('goods', { x: x + s + 0.15, y, z: a, w: 1, h: 1, d: 1.1 }); k.put('wood', x + s + 0.15, y, a, 1, 1, 1.1, { tint: 0.08 }); done(); }
  if (n > 2) { const a = x + r.cm(-0.1, 0.1), done = k.tag('goods', { x: a, y: y + s, z, w: 0.9, h: 0.8, d: 0.9, n: 1 }); k.put('wood', a, y + s, z, 0.9, 0.8, 0.9, { tint: -0.05 }); done(); }
}
export function container(k: Kit, x: number, z: number, axis: 'x' | 'z', y = 0, open = false): void {
  const done = k.tag('container', { x, z, y, q: axis === 'x' ? 1 : 0, n: Number(open) });
  const c = k.at(x, z, axis === 'x' ? 1 : 0, false, y), t = k.r.pick([-0.5, -0.25, 0, 0.25]), o = { tint: t }, L = 6.1, W = 2.6, H = 2.7;
  if (open) {
    c.put('metal', 0, 0, 0, W, 0.12, L, o);
    c.put('metal', 0, H - 0.12, 0, W, 0.12, L, o);
    for (const s of [-1, 1]) c.put('metal', s * (W / 2 - 0.05), 0.12, 0, 0.1, H - 0.24, L, o);
  } else c.put('metal', 0, 0, 0, W, H, L, o);
  if (!open) for (const s of [-2, 0, 2]) c.deco('metal', 0, 0.1, s, W + 0.12, H - 0.2, 0.7, { tint: t - 0.12 });
  c.anchor(W / 2, H, L / 2); c.anchor(-W / 2, H, -L / 2);
  done();
}
export function car(k: Kit, x: number, z: number, axis: 'x' | 'z', wreck = k.r.chance(0.6)): void {
  const done = k.tag('car', { x, z, q: axis === 'x' ? 1 : 0, n: Number(wreck) });
  const c = k.at(x, z, axis === 'x' ? 1 : 0), m: Mat = wreck ? 'metal' : k.r.pick(['metal', 'plaster', 'canvas'] as const), o = { tint: wreck ? -0.34 : k.r.cm(-0.4, 0.1) };
  c.put(m, 0, 0.4, 0, 1.84, 0.6, 4.4, o);
  c.put(m, 0, 1, -0.3, 1.6, 0.6, 2.1, { tint: o.tint - 0.1 });
  c.deco('dark', 0, 1.12, -0.3, 1.64, 0.36, 1.9, { tint: -0.1 });
  for (const s of [-1, 1]) c.put('dark', 0, 0, s * 1.4, 1.9, 0.68, 0.68, { tint: -0.2 });
  if (!wreck) c.deco('metal', 0, 0.45, 0, 1.7, 0.2, 4.6, { tint: -0.3 });
  done();
}
export function truck(k: Kit, x: number, z: number, axis: 'x' | 'z', tanker = false): void {
  const c = k.at(x, z, axis === 'x' ? 1 : 0, k.r.chance(0.5)), t = k.r.cm(-0.4, -0.1), army: Mat = tanker ? 'metal' : 'canvas';
  const done = c.tag('truck', { n: Number(tanker), tint: t });
  c.put('dark', 0, 0.55, 0, 1.3, 0.4, 8.2);
  c.put(army, 0, 0.7, 3, 2.4, 1.9, 2, { tint: t });
  c.deco('dark', 0, 1.7, 3.06, 2.44, 0.65, 1.95, { tint: 0.05 });
  if (tanker) { c.put('metal', 0, 1, -1.3, 2.4, 1.5, 6, { tint: 0.15 }); c.put('metal', 0, 0.95, -1.3, 1.7, 2, 5.9, { tint: 0.1 }); }
  else { c.put(army, 0, 1, -1.3, 2.4, 0.5, 6, { tint: t - 0.1 }); c.put('canvas', 0, 1.5, -2.2, 2.3, 1.6, 4, { tint: t }); }
  for (const s of [3, -1.8, -3.2]) c.put('dark', 0, 0, s, 2.46, 0.95, 0.95, { tint: -0.2 });
  c.anchor(0, 3, -1.3);
  done();
}
export function apc(k: Kit, x: number, z: number, axis: 'x' | 'z'): void {
  const c = k.at(x, z, axis === 'x' ? 1 : 0, k.r.chance(0.5)), t = k.r.cm(-0.3, 0);
  const done = c.tag('apc', { n: 0, tint: t });
  for (const s of [-1, 1]) c.put('dark', s * 1.15, 0, 0, 0.5, 0.95, 5.6);
  c.put('metal', 0, 0.45, 0, 2.7, 1.2, 6, { tint: t });
  c.put('metal', 0, 1.65, -0.5, 1.7, 0.65, 2, { tint: t - 0.1 });
  c.loose('metal', 0.1, 1.95, 1.7, 0.14, 0.14, 2.8, 2, 3, -0.4);
  c.anchor(0, 2.3, -0.5);
  done();
}
export function palm(k: Kit, x: number, z: number): void {
  const done = k.tag('palm', { x, z });
  const { r } = k, h = r.cm(5, 7), lean = r.cm(-0.3, 0.3);
  for (let i = 0; i < 3; i++) k.put('wood', x + lean * i, (i * h) / 3, z, 0.36 - i * 0.05, h / 3 + 0.05, 0.36 - i * 0.05, { tint: -0.1 });
  const at = [[0, 1], [0.87, 0.5], [0.87, -0.5], [0, -1], [-0.87, -0.5], [-0.87, 0.5]];
  at.forEach(([sx, sz], i) => k.loose('rubble', x + lean * 2 + sx, h + 0.1 - (i % 2) * 0.2, z + sz, 0.36, 0.05, 2.3, i * 16, 6 + (i % 2) * 3, 0.35));
  done();
}
export function bareTree(k: Kit, x: number, z: number): void {
  const done = k.tag('tree', { x, z });
  const h = k.r.cm(3.5, 5.5);
  k.put('wood', x, 0, z, 0.36, h, 0.36, { tint: -0.35 });
  for (let i = 0; i < 3; i++) { const n = i * 32 + k.r.int(0, 8); k.loose('wood', x, h - 0.3 - i * 0.6, z, 0.13, 0.13, 2.6, n, k.r.int(-12, -7), -0.35); }
  done();
}
export function lamp(k: Kit, x: number, z: number, s = 1): void {
  const done = k.tag('lamp', { x, z, n: s });
  k.put('metal', x, 0, z, 0.2, 6, 0.2, { tint: -0.3 });
  k.put('metal', x + s * 0.8, 5.85, z, 1.8, 0.14, 0.14, { tint: -0.3 });
  k.deco('plaster', x + s * 1.5, 5.72, z, 0.6, 0.13, 0.3, { tint: 0.3 });
  k.anchor(x, 5.9, z);
  done();
}
/** Round tank out of six strips through the middle; two are solid, with a square to fill the corners. */
export function tank(k: Kit, x: number, z: number, R: number, y: number, h: number, tint = 0): void {
  const done = k.tag('tank', { x, z, y, w: R, h, tint });
  const s = R * 0.536;
  k.put('metal', x, y, z, R * 2, h, s, { tint });
  k.put('metal', x, y, z, s, h - 0.02, R * 2, { tint });
  k.put('metal', x, y, z, R * 1.46, h - 0.04, R * 1.46, { tint });
  // Fills the notches between those three, so that a bullet stops where the round wall is seen.
  for (const [i, [a, b]] of [[1.8, 0.9], [0.9, 1.8], [1.64, 1.2], [1.2, 1.64]].entries()) k.put('metal', x, y, z, R * a, h - 0.06 - i * 0.02, R * b, { tint });
  for (const [i, n] of [8, 16, 32, 40].entries()) k.loose('metal', x, y + h / 2 - 0.03 - i * 0.01, z, R * 2, h - 0.06, s, n, 0, tint);
  for (const n of [0, 8, 16]) k.loose('metal', x, y + h - 0.5, z, R * 2 + 0.12, 0.2, s * 1.03, n + (n ? 0 : 24), 0, tint - 0.2);
  for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) k.anchor(x + a * R, y + h, z + b * R);
  done();
}
/** Watchtower on legs, `h` metres to the deck; a board ramp comes up from -z. */
export function tower(k: Kit, x: number, z: number, h = 4.8): void {
  const done = k.tag('tower', { x, z, h });
  const c = k.at(x, z), y = h, wood = { tint: -0.1 };
  for (const i of [-1, 1]) for (const j of [-1, 1]) c.put('wood', i * 1.65, 0, j * 1.65, 0.24, y + 2.6, 0.24, wood);
  c.put('wood', 0, y - 0.25, 0, 3.7, 0.25, 3.7);
  c.put('metal', 0, y + 2.6, 0, 4.2, 0.14, 4.2, { tint: -0.15 });
  for (const s of [-1, 1]) c.put('canvas', s * 1.78, y, 0, 0.14, 1.1, 3.6, { tint: -0.2 });
  c.put('canvas', 0, y, 1.78, 3.4, 1.1, 0.14, { tint: -0.2 });
  c.put('canvas', 1.1, y, -1.78, 1.3, 1.1, 0.14, { tint: -0.2 });
  c.ramp('wood', -0.75, 0, -1.85 - (y * 4) / 3, NORTH, 1.3, y, STEEP, 0.16, -0.05);
  c.put('wood', -0.75, 0, -1.85 - (y * 2) / 3, 1.2, y / 2 - 0.3, 0.2, wood);
  c.slot('lookouts', 0.7, 0.4, y, NORTH);
  corners(c, -1.85, 1.85, -1.85, 1.85, y + 2.7);
  done();
}
/** Roof on posts over the area, bottom edge at `h`. */
export function canopy(k: Kit, x: number, z: number, w: number, d: number, h: number, p: Paint = ['metal', -0.1]): void {
  const done = k.tag('canopy', { x, z, w, h, d });
  for (const i of [-1, 1]) for (const j of [-1, 1]) k.put('metal', x + i * (w / 2 - 0.5), 0, z + j * (d / 2 - 0.5), 0.35, h, 0.35, { tint: -0.25 });
  k.put(p[0], x, h, z, w, 0.35, d, { tint: p[1] });
  k.deco('metal', x, h + 0.05, z, w + 0.12, 0.2, d + 0.12, { tint: -0.4 });
  corners(k, x - w / 2, x + w / 2, z - d / 2, z + d / 2, h + 0.35);
  done();
}
/** Earth or concrete bank: a slope with its body filled in. Its top edge meets y = rise. */
export function bank(k: Kit, p: Paint, x: number, z: number, dir: number, w: number, rise: number, slope: Slope = EASY): void {
  const done = k.tag('bank', { x, z, q: dir / 24, w, h: rise });
  k.ramp(p[0], x, 0, z, dir, w, rise, slope, slope === STEEP ? 0.7 : 0.9, p[1]);
  const run = (rise * slope[1]) / slope[0], [sx, sz] = dir === NORTH ? [0, 1] : dir === SOUTH ? [0, -1] : dir === EAST ? [1, 0] : [-1, 0];
  for (let i = 1; i < 4; i++) {
    const s = (run * i) / 4, l = run / 4, h = (rise * i) / 4 - 0.12;
    if (h > 0.1) k.put(p[0], x + sx * (s + l / 2), 0, z + sz * (s + l / 2), sx ? l : w - 0.1, h, sx ? w - 0.1 : l, { tint: p[1] - 0.08 });
  }
  done();
}
/** Tent of two sloping canvas sheets, open at both ends. */
export function tent(k: Kit, x: number, z: number, axis: 'x' | 'z', L = 5): void {
  const done = k.tag('tent', { x, z, q: axis === 'x' ? 1 : 0, d: L });
  const c = k.at(x, z, axis === 'x' ? 1 : 0), t = k.r.cm(-0.3, -0.1);
  c.ramp('canvas', -2.6, 0, 0, EAST, L, 2.7, [20, 21, 29], 0.08, t);
  c.ramp('canvas', 2.6, 0, 0, WEST, L, 2.7, [20, 21, 29], 0.08, t - 0.05);
  c.deco('wood', 0, 2.62, 0, 0.12, 0.12, L + 0.5);
  c.put('canvas', 1.1, 0, 0, 0.8, 0.4, 2, { tint: 0.1 });
  done();
}
