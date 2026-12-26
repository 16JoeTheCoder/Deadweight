// Walls and everything on them: boxes from the rules in the skin of their building, openings with frames and shutters, blind fronts, roofs.
import type { Brush } from '@shared/collide';
import type { Art, Opening, Tagged } from '@shared/gen/kit';
import { Kind, L } from './scenery-material';
import { Dice, dim, mix, seedOf, type P3, type RGB, type Shape } from './scenery-shape';
import { barrel, crumple, DARK, GLASS, GREY, RUST, STEEL, stone, THINGS, WARM, WOOD, type Place } from './scenery-things';

/** Finds what stands at a point: brushes sorted into columns of 4 m. */
export class Where {
  private readonly cells = new Map<number, Tagged[]>();
  constructor(brushes: readonly Tagged[]) {
    for (const b of brushes) {
      if (b.hx > 60 && b.hz > 60) continue;
      for (let i = Math.floor(b.min[0] / 4); i <= Math.floor(b.max[0] / 4); i++) for (let k = Math.floor(b.min[2] / 4); k <= Math.floor(b.max[2] / 4); k++) { const c = this.cells.get(i * 4096 + k); if (c) c.push(b); else this.cells.set(i * 4096 + k, [b]); }
    }
  }
  private readonly none: Tagged[] = [];
  near(x: number, z: number): Tagged[] { return this.cells.get(Math.floor(x / 4) * 4096 + Math.floor(z / 4)) ?? this.none; }
  at(x: number, y: number, z: number, ok?: (b: Tagged) => boolean, not?: Brush): Tagged | null {
    const c = this.cells.get(Math.floor(x / 4) * 4096 + Math.floor(z / 4));
    if (c) search: for (const b of c) {
      if (b === not || x < b.min[0] || x > b.max[0] || y < b.min[1] || y > b.max[1] || z < b.min[2] || z > b.max[2] || (ok && !ok(b))) continue;
      const p = b.planes; for (let i = 0; i < p.length; i += 4) if (p[i] * x + p[i + 1] * y + p[i + 2] * z > p[i + 3]) continue search;
      return b;
    }
    return null;
  }
  /** Nothing solid within a box this wide around a point. */
  free(x: number, y: number, z: number, r: number, h: number): boolean {
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const u of [0.05, h * 0.5, h]) if (this.at(x + i * r, y + u, z + k * r, solid)) return false;
    return true;
  }
}
const solid = (b: Tagged) => b.solid;
/** Brushes drawn as boxes, not taken over by a shaped thing: only these hide a face or carry on an edge. */
const plain = (b: Tagged) => b.solid && !(b.art && THINGS[b.art.kind]) && !b.art?.kind.match(/^(rock|hulk|far)$/);

export interface Skin { c: RGB; layer: number; under: number; blend: number; kind?: number }
const HOT: Skin[] = [
  { c: [0.8, 0.69, 0.53], layer: L.plaster, under: L.mud, blend: 0.4 }, { c: [0.72, 0.58, 0.42], layer: L.mud, under: L.bricky, blend: 0.3 }, { c: [0.84, 0.78, 0.67], layer: L.plaster, under: L.bricky, blend: 0.42 }, { c: [0.72, 0.52, 0.38], layer: L.plaster, under: L.mud, blend: 0.45 },
  { c: [0.65, 0.5, 0.35], layer: L.mud, under: L.mud, blend: 0 }, { c: [0.77, 0.66, 0.52], layer: L.cracked, under: L.mud, blend: 0.35 }, { c: [0.6, 0.66, 0.62], layer: L.paint, under: L.bricky, blend: 0.48 }, { c: [0.68, 0.56, 0.42], layer: L.bricky, under: L.plaster, blend: 0.45 },
];
const GREYS: Skin[] = [
  { c: [0.62, 0.59, 0.53], layer: L.concrete, under: L.stained, blend: 0.5 }, { c: [0.68, 0.57, 0.4], layer: L.paint, under: L.brick, blend: 0.44 }, { c: [0.52, 0.31, 0.23], layer: L.brick, under: L.stained, blend: 0.34 }, { c: [0.5, 0.55, 0.47], layer: L.paint, under: L.concrete, blend: 0.46 },
  { c: [0.52, 0.57, 0.6], layer: L.paint, under: L.brick, blend: 0.42 }, { c: [0.66, 0.49, 0.41], layer: L.plaster, under: L.brick, blend: 0.45 }, { c: [0.72, 0.69, 0.62], layer: L.cracked, under: L.brick, blend: 0.4 }, { c: [0.45, 0.42, 0.38], layer: L.stained, under: L.concrete, blend: 0.4 },
];
const root = (a: Art): Art => { let r = a; while (r.up) r = r.up; return r; };
/** The skin of a building, the same for all its walls. */
export function skinOf(a: Art, act: 1 | 2): Skin {
  const r = a.kind === 'hulk' ? a : root(a), d = new Dice(seedOf(r.x, r.z, 3)), s = d.pick(act === 1 ? HOT : GREYS);
  return { ...s, c: dim(s.c, d.in(0.9, 1.08)), blend: Math.min(0.62, s.blend * d.in(0.75, 1.25)) };
}
const ROOF: RGB[] = [[0.5, 0.29, 0.21], [0.42, 0.37, 0.33], [0.48, 0.43, 0.36]];
/** How a brush is painted, from its material, what it belongs to and where. */
export function skinFor(b: Tagged, act: 1 | 2): Skin {
  const a = b.art, k = 1 + b.tint * 0.55, wall = a && /^(house|ruin|arcade|factory|hall|garden|mouth|edge)$/.test(a.kind) && (b.mat === 'mud' || b.mat === 'plaster' || b.mat === 'sand' || (b.mat === 'rubble' && a.kind !== 'edge') || (b.mat === 'concrete' && b.hy > 0.25 && Math.min(b.hx, b.hz) < 0.35 && a.kind !== 'edge' && a.kind !== 'mouth'));
  if (wall) return skinOf(a!, act);
  switch (b.mat) {
    case 'mud': return { c: dim([0.7, 0.55, 0.4], k), layer: L.mud, under: L.bricky, blend: 0.36 };
    case 'plaster': return b.tint > 0.4 ? { c: [0.55, 0.95, 0.8], layer: L.concrete, under: 0, blend: 0, kind: Kind.glow } : { c: dim([0.8, 0.72, 0.58], k), layer: L.plaster, under: L.bricky, blend: 0.4 };
    case 'concrete': return a?.kind === 'house' && b.hy < 0.2 ? { c: act === 1 ? [0.6, 0.5, 0.38] : [0.47, 0.44, 0.4], layer: act === 1 ? L.mud : L.concrete, under: L.dirt, blend: 0.4 } : { c: mix(dim(b.hy < 0.3 && b.hx * b.hz > 9 ? [0.55, 0.51, 0.44] : [0.68, 0.63, 0.55], k), act === 1 ? [0.7, 0.58, 0.43] : [0.58, 0.57, 0.55], 0.3), layer: b.hy < 0.3 && b.hx * b.hz > 1 ? L.cracked : L.concrete, under: b.hy < 0.3 ? L.dirt : L.stained, blend: 0.42 };
    case 'wood': return { c: dim([0.52, 0.39, 0.27], k), layer: L.planks, under: L.dirt, blend: 0.22 };
    case 'metal': return Math.min(b.hx, b.hz) > 0.6 || (b.hy < 0.13 && Math.max(b.hx, b.hz) > 1.5) ? { c: dim([0.5, 0.48, 0.44], k), layer: L.sheet, under: L.rusty, blend: 0.4, kind: Kind.gloss } : { c: dim([0.46, 0.44, 0.4], k), layer: L.concrete, under: L.rusty, blend: 0.45, kind: Kind.gloss };
    case 'canvas': return { c: dim([0.56, 0.5, 0.36], k), layer: L.cloth, under: L.stained, blend: 0.3 };
    case 'rubble': return a?.kind === 'house' ? { c: ROOF[1], layer: L.sheet, under: L.rusty, blend: 0.5 } : { c: dim(act === 1 ? [0.62, 0.5, 0.36] : [0.52, 0.48, 0.43], k), layer: L.debris, under: L.dirt, blend: 0.45 };
    case 'dark': return { c: dim([0.19, 0.18, 0.17], 1 + b.tint), layer: L.concrete, under: L.rusty, blend: 0.3 };
    default: return { c: dim([0.72, 0.59, 0.43], k), layer: L.sand, under: L.dirt, blend: 0.3 };
  }
}

/** A box of the rules as it is, without faces nobody can see, with worn edges only where it really ends. */
export function drawBrush(s: Shape, b: Tagged, k: Skin, w: Where): void {
  const roof = b.art?.kind === 'house' && b.axes[4] < 0.95 && b.mat !== 'wood' && b.mat !== 'concrete';
  s.paint(roof ? ROOF[Math.round(Math.abs(b.art!.x)) % 3] : k.c, roof ? L.sheet : k.layer, { kind: k.kind ?? Kind.wall, under: roof ? L.rusty : k.under, blend: k.blend }); s.ou = s.ov = 0;
  const A = b.axes, h = [b.hx, b.hy, b.hz], C = [b.x, b.y, b.z], straight = A[4] > 0.999, P = (n: number, sg: number, u: number, du: number, v: number, dv: number, out: number, q: number) => C[q] + A[n * 3 + q] * sg * (h[n] + out) + A[u * 3 + q] * du + A[v * 3 + q] * dv;
  const covered = (n: number, sg: number, u: number, du: number, v: number, dv: number, out: number) => w.at(P(n, sg, u, du, v, dv, out, 0), P(n, sg, u, du, v, dv, out, 1), P(n, sg, u, du, v, dv, out, 2), plain, b);
  for (let f = 0; f < 6; f++) {
    const n = f >> 1, sg = f & 1 ? -1 : 1, ny = A[n * 3 + 1] * sg;
    if (ny < -0.9 && (b.min[1] < 0.02 || !b.solid)) continue;
    // v is the direction closer to upright, u the other.
    let u = (n + 1) % 3, v = (n + 2) % 3, hand = sg; if (Math.abs(A[u * 3 + 1]) > Math.abs(A[v * 3 + 1])) { [u, v] = [v, u]; hand = -hand; }
    const U = h[u], V = h[v], iu = Math.max(0, U - 0.06), iv = Math.max(0, V - 0.06);
    if (b.solid) {
      const c = covered(n, sg, u, 0, v, 0, 0.012);
      if (c && [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([p, q]) => covered(n, sg, u, p * iu, v, q * iv, 0.012))) continue;
    }
    // An edge shows when nothing carries on beside it, just under the face.
    const ends = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([p, q]) => {
      if (!b.solid) return true;
      let n1 = 0; for (const t of [-0.8, 0, 0.8]) if (covered(n, sg, u, p ? p * (U + 0.03) : t * U, v, q ? q * (V + 0.03) : t * V, -0.02)) n1++;
      return n1 < 2;
    });
    const up = A[v * 3 + 1] < 0 ? -1 : 1, nx = A[n * 3] * sg, nz = A[n * 3 + 2] * sg, boards = k.layer === L.planks && V > U, ids: number[] = [];
    for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const x = P(n, sg, u, p * U, v, q * V, 0, 0), y = P(n, sg, u, p * U, v, q * V, 0, 1), z = P(n, sg, u, p * U, v, q * V, 0, 2);
      let a = straight ? (Math.abs(ny) > 0.7 ? x : Math.abs(nx) > Math.abs(nz) ? z : x) : p * U + b.x, c = straight ? (Math.abs(ny) > 0.7 ? z : -y) : -q * V * up; if (boards) [a, c] = [c, a];
      const lo = ends[up > 0 ? 2 : 3] ? 0 : 100, hi = ends[up > 0 ? 3 : 2] ? 0 : 100, t = q * up;
      ids.push(s.v(x, y, z, nx, ny, nz, a, c, (ends[0] ? 0 : 100) + (p < 0 ? 0 : 2 * U), (ends[1] ? 0 : 100) + (p > 0 ? 0 : 2 * U), lo + (t < 0 ? 0 : 2 * V), hi + (t > 0 ? 0 : 2 * V)));
    }
    if (hand > 0) s.quadI(ids[0], ids[1], ids[2], ids[3]); else s.quadI(ids[0], ids[3], ids[2], ids[1]);
  }
}

/** Shutters, frames, glass, cloth and lamps around one opening. The frame's z looks out of the building, x runs along the wall. */
export function drawOpening(p: Place, o: Opening, k: Skin, d: Dice, w: Where, act: 1 | 2, lit: boolean): void {
  const s = p.main, q = p.small, yaw = (o.q * Math.PI) / 2, t = o.t / 2, X = o.w / 2, sin = Math.sin(yaw), cos = Math.cos(yaw), wx = (x: number, z: number) => o.x + x * cos + z * sin, wz = (x: number, z: number) => o.z - x * sin + z * cos;
  /** Is there wall to hang something on, and room for it? */
  const room = (x: number, y: number) => !!w.at(wx(x, t - 0.1), o.y + y, wz(x, t - 0.1), solid) && !w.at(wx(x, t + 0.12), o.y + y, wz(x, t + 0.12));
  const paint: RGB = act === 1 ? d.pick([[0.34, 0.46, 0.46], [0.45, 0.33, 0.22], [0.42, 0.48, 0.34], [0.5, 0.42, 0.3]] as RGB[]) : d.pick([[0.42, 0.33, 0.25], [0.36, 0.4, 0.4], [0.6, 0.57, 0.5]] as RGB[]);
  for (const c of [s, q]) c.push(o.x, o.y, o.z, yaw);
  const wood = (k1 = 1) => s.paint(dim(paint, k1), L.planks, { under: L.dirt, blend: 0.28 });
  // Lining, lintel and sill, thin enough that nobody catches on them.
  if (!o.inner) { if (act === 1) s.paint([0.4, 0.3, 0.21], L.planks); else s.paint(dim(k.c, 0.85), L.concrete, { under: L.stained, blend: 0.4 }); s.box(0, o.h - 0.03, 0, o.w + 0.36, 0.17, o.t + 0.07); }
  wood(0.9); for (const e of [-1, 1]) s.box(e * (X - 0.025), o.door ? 0.08 : 0.05, -0.02, 0.05, o.h - 0.11, 0.12); s.box(0, o.h - 0.07, -0.02, o.w - 0.06, 0.05, 0.12);
  if (o.inner) { q.paint(d.pick([[0.55, 0.3, 0.2], [0.5, 0.45, 0.33], [0.35, 0.4, 0.38]] as RGB[]), L.cloth, { kind: Kind.leaf }).cloth(5, 5, (u, v) => [-X + 0.05 + u * 0.32, o.h - 0.08 - v * 1.9, Math.sin(u * 14) * 0.035], 0.5, 1.9, (_u, v) => v * 0.35); for (const c of [s, q]) c.pop(); return; }
  if (!o.door) {
    s.paint(dim(k.c, 1.08), L.concrete, { under: L.stained, blend: 0.45 }).box(0, -0.06, 0.05, o.w + 0.14, 0.09, o.t + 0.06);
    // What is left of the glass: splinters in the corners.
    q.paint([0.3, 0.36, 0.36], L.concrete, { kind: Kind.glass });
    for (const [cx, cy, a, b] of [[-1, 0, 0.26, 0.2], [1, 0, 0.16, 0.34], [-1, 1, 0.3, 0.22], [1, 1, 0.18, 0.2]]) if (d.chance(0.6)) { const x = cx * (X - 0.05), y = cy ? o.h - 0.08 : 0.04, m = d.in(0.6, 1), i = q.v(x, y, -0.02, 0, 0, 1, 0, 0), j = q.v(x - cx * a * m, y, -0.02, 0, 0, 1, 0, 0), l = q.v(x, y + (cy ? -b : b) * m, -0.02, 0, 0, 1, 0, 0); q.tri(i, j, l, true); }
    if (d.chance(0.62)) for (const e of [-1, 1]) {
      const sw = X - 0.03, x = e * (X + sw / 2 + 0.05); if (!room(x, 0.3) || !room(x + e * sw * 0.45, o.h - 0.2) || d.chance(0.12)) continue;
      const hang = d.chance(0.1) ? 0.16 : 0; s.push(x, o.h, t + 0.035, 0, 0, e * hang); wood(1); s.box(0, -o.h + 0.02, 0, sw, o.h - 0.04, 0.03); wood(0.82); for (const y of [-o.h + 0.14, -0.26]) s.box(0, y, 0.025, sw, 0.1, 0.03); s.paint(DARK, L.rusty).box(-e * sw * 0.42, -0.24, 0.045, 0.14, 0.035, 0.012).box(-e * sw * 0.42, -o.h + 0.17, 0.045, 0.14, 0.035, 0.012); s.pop();
    }
    if (d.chance(0.45)) { const e = d.chance(0.5) ? -1 : 1, c = d.pick([[0.62, 0.55, 0.42], [0.55, 0.32, 0.24], [0.4, 0.46, 0.44], [0.6, 0.5, 0.28]] as RGB[]); q.paint(DARK, L.rusty).rod([-X, o.h - 0.1, -t - 0.05], [X, o.h - 0.1, -t - 0.05], 0.012, 4); q.paint(c, L.cloth, { kind: Kind.leaf, under: L.stained, blend: 0.3 }).cloth(6, 5, (u, v) => [e * (X - 0.02 - u * 0.3 * (1 - 0.25 * Math.sin(v * 3))), o.h - 0.1 - v * (o.h - 0.05), -t - 0.05 + Math.sin(u * 16) * 0.035], 0.6, o.h, (_u, v) => v * 0.55); }
  } else {
    q.paint(dim(k.c, 0.8), L.concrete, { under: L.dirt, blend: 0.5 }).box(0, 0.06, 0, o.w, 0.03, o.t + 0.1);
    const lw = X - 0.03;
    for (const e of [-1, 1]) {
      const x = e * (X + lw / 2 + 0.06); if (d.chance(0.25) || !room(x, 0.4) || !room(x + e * lw * 0.45, 2)) continue;
      // The leaf stands open, flat to the wall.
      wood(1); s.box(x, 0.1, t + 0.04, lw, o.h - 0.16, 0.045); wood(0.8); for (const y of [0.2, 1.1, 1.95]) s.box(x, y, t + 0.072, lw - 0.02, 0.12, 0.022); s.box(x, 0.32, t + 0.07, 0.08, 1.63, 0.018);
      s.paint(STEEL, L.rusty, { kind: Kind.gloss }).box(x + e * lw * 0.38, 1.02, t + 0.1, 0.03, 0.16, 0.05);
    }
    if (d.chance(0.45) && room(0, o.h + 0.5)) {
      const c = d.pick([[0.55, 0.28, 0.2], [0.33, 0.42, 0.42], [0.62, 0.54, 0.38]] as RGB[]), Y = o.h + 0.62, W = X + 0.5;
      s.paint(c, L.cloth, { kind: Kind.leaf, under: L.stained, blend: 0.3 }).cloth(8, 3, (u, v) => [(u * 2 - 1) * W, Y - v * 0.42 - Math.sin(u * Math.PI) * v * 0.06, t + 0.02 + v * 1.05], W * 2, 1.1, (_u, v) => v * 0.12); s.cloth(12, 1, (u, v) => [(u * 2 - 1) * W, Y - 0.42 - Math.sin(u * Math.PI) * 0.06 - v * (0.14 + 0.05 * Math.abs(Math.sin(u * 19))), t + 1.07], W * 2, 0.2, (_u, v) => v * 0.7);
      s.paint(STEEL, L.rusty); for (const e of [-1, 1]) s.rod([e * W, Y, t], [e * W, Y - 0.42, t + 1.06], 0.014, 4).rod([e * W, Y - 0.75, t], [e * W, Y - 0.42, t + 1.06], 0.012, 4); s.rod([-W, Y - 0.42, t + 1.06], [W, Y - 0.42, t + 1.06], 0.014, 4);
    } else if (lit && room(0, o.h + 0.35)) {
      s.paint(DARK, L.rusty, { kind: Kind.gloss }).rod([0, o.h + 0.42, t], [0, o.h + 0.46, t + 0.26], 0.014, 4).lathe(0, o.h + 0.34, t + 0.28, [[0.13, 0], [0.05, 0.1], [0, 0.12]], 10); s.paint(WARM, L.concrete, { kind: Kind.glow }).lathe(0, o.h + 0.27, t + 0.28, [[0, 0], [0.045, 0.03], [0.045, 0.07]], 8);
      p.lamps.push({ x: wx(0, t + 0.5), y: o.y + o.h + 0.1, z: wz(0, t + 0.5), r: 7, power: 1 }); p.sparks.push({ x: wx(0, t + 0.3), y: o.y + o.h + 0.28, z: wz(0, t + 0.3), size: 1.3, kind: 'halo', c: WARM });
    }
  }
  for (const c of [s, q]) c.pop();
}

/** A unit that hums on a wall; out of reach, so it need not stop bullets. */
export function cooler(s: Shape, x: number, y: number, z: number, d: Dice): void {
  s.paint([0.7, 0.67, 0.6], L.concrete, { kind: Kind.gloss, under: L.rusty, blend: d.in(0.2, 0.5) }).box(x, y, z + 0.17, 0.82, 0.56, 0.3); s.paint(DARK, L.concrete).push(x - 0.13, y + 0.28, z + 0.325, 0, Math.PI / 2).lathe(0, 0, 0, [[0, 0.004], [0.21, 0.004], [0.21, 0]], 14).pop();
  s.paint([0.62, 0.6, 0.54], L.concrete); for (const e of [-0.13, 0, 0.13]) s.box(x - 0.13, y + 0.27 + e, z + 0.33, 0.44, 0.014, 0.012); s.paint(STEEL, L.rusty); for (const e of [-0.3, 0.3]) s.box(x + e, y - 0.05, z + 0.17, 0.04, 0.05, 0.36);
}
export function dish(s: Shape, x: number, y: number, z: number, yaw: number, d: Dice, r = 0.42): void {
  s.paint(STEEL, L.rusty).rod([x, y, z], [x, y + 0.5, z], 0.025, 5); s.paint([0.72, 0.7, 0.64], L.concrete, { kind: Kind.gloss, under: L.rusty, blend: d.in(0.2, 0.5) }).push(x, y + 0.55, z, yaw, 0.95).lathe(0, 0, 0, [[0, 0], [r * 0.5, 0.05], [r * 0.85, 0.15], [r, 0.24], [r, 0.24], [r * 0.85, 0.17], [r * 0.5, 0.075], [0, 0.03]], 14).rod([0, 0.03, 0], [0, 0.42, 0], 0.012, 4).box(0, 0.4, 0, 0.06, 0.09, 0.06).pop();
}
/** A line of washing between two points. */
export function washing(s: Shape, a: P3, b: P3, d: Dice): void {
  const l = Math.hypot(b[0] - a[0], b[2] - a[2]), yaw = Math.atan2(b[0] - a[0], b[2] - a[2]) - Math.PI / 2; s.paint([0.7, 0.66, 0.56], L.cloth).cable(a, b, 0.22, 0.008, 8);
  for (let x = 0.7; x < l - 0.8;) {
    const w = d.in(0.45, 1.3), t = (x + w / 2) / l, y = a[1] + (b[1] - a[1]) * t - 0.22 * 4 * t * (1 - t), h = w > 0.8 ? d.in(0.9, 1.4) : d.in(0.5, 0.8);
    s.paint(d.pick([[0.75, 0.72, 0.64], [0.55, 0.24, 0.18], [0.32, 0.42, 0.5], [0.7, 0.58, 0.32], [0.38, 0.42, 0.32], [0.66, 0.6, 0.5]] as RGB[]), L.cloth, { kind: Kind.leaf }).push(a[0] + (b[0] - a[0]) * t, y, a[2] + (b[2] - a[2]) * t, yaw).cloth(5, 4, (u, v) => [(u - 0.5) * w * (1 - v * 0.06), -v * h + Math.cos(u * Math.PI * 2) * 0.015, Math.sin(u * 9 + v) * 0.05 * v], w, h, (_u, v) => 0.1 + v * 0.9).pop();
    x += w + d.in(0.1, 0.5);
  }
}

/** A blind front with real recesses: `w` wide and `h` high around x = 0, looking along z. Nobody gets behind it. */
function front(p: Place, w: number, h: number, k: Skin, d: Dice, act: 1 | 2, shops: boolean, pitch: number): void {
  const s = p.main, q = p.small, n = Math.max(2, Math.round(w / pitch)), cw = w / n, floors = Math.max(1, Math.floor((h - 0.6) / 3.4)), ww = Math.min(1.5, cw * 0.52), R = 0.2, wall = () => s.paint(k.c, k.layer, { under: k.under, blend: k.blend });
  const flat = (x0: number, x1: number, y0: number, y1: number, l = false, r = false, b = false, t = false) => {
    if (x1 - x0 < 0.01 || y1 - y0 < 0.01) return; const g = (x: number, y: number) => s.v(x, y, 0, 0, 0, 1, x + s.ou, -y, (l ? 0 : 100) + x - x0, (r ? 0 : 100) + x1 - x, (b ? 0 : 100) + y - y0, (t ? 0 : 100) + y1 - y);
    s.quadI(g(x0, y0), g(x1, y0), g(x1, y1), g(x0, y1));
  };
  s.ou = d.in(0, 20); const ou = s.ou, trim = act === 2 && d.chance(0.6), at = (x: number, y: number, z: number) => s.world(x, y, z);
  let y0 = 0;
  for (let f = 0; f < floors; f++) {
    const b = f * 3.4, sill = f || !shops ? b + 1.05 : b, head = f || !shops ? sill + 1.5 : b + 2.6;
    s.ou = ou; wall(); flat(-w / 2, w / 2, y0, sill, f === 0, f === 0); y0 = head;
    for (let i = 0; i <= n; i++) { const c = -w / 2 + i * cw; flat(i ? c - cw / 2 + ww / 2 : -w / 2, i < n ? c + cw / 2 - ww / 2 : w / 2, sill, head, i > 0, i < n); }
    if (trim && f) { s.paint(dim(k.c, 0.9), L.concrete, { under: L.stained, blend: 0.45 }).box(0, b - 0.12, 0.05, w, 0.16, 0.12, 8); }
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + (i + 0.5) * cw, x0 = x - ww / 2, x1 = x + ww / 2, H = head - sill; s.ou = ou;
      s.paint(dim(k.c, 0.8), k.layer, { under: k.under, blend: k.blend }); s.face([x0, sill, 0], [x1, sill, 0], [x1, sill, -R], [x0, sill, -R]); s.face([x0, head, -R], [x1, head, -R], [x1, head, 0], [x0, head, 0]); s.face([x0, sill, 0], [x0, sill, -R], [x0, head, -R], [x0, head, 0]); s.face([x1, sill, -R], [x1, sill, 0], [x1, head, 0], [x1, head, -R]);
      const pick = d.f(), back = (c: RGB, l: number, o: object) => { s.paint(c, l, o); s.face([x0, sill, -R + 0.02], [x1, sill, -R + 0.02], [x1, head, -R + 0.02], [x0, head, -R + 0.02], true); };
      if (!f && shops) { back(d.pick([[0.42, 0.44, 0.42], [0.36, 0.44, 0.48], [0.5, 0.42, 0.32]] as RGB[]), L.sheet, { kind: Kind.gloss, under: L.rusty, blend: 0.45 }); s.paint(STEEL, L.rusty).box(x, sill + 0.02, -R + 0.06, ww, 0.1, 0.05); continue; }
      if (pick < 0.13) { back([0.95, 0.62, 0.3], L.concrete, { kind: Kind.glow, blend: 1 }); const e = at(x, sill + 0.8, 0.8); if (d.chance(0.5)) p.lamps.push({ x: e[0], y: e[1], z: e[2], r: 4.5, power: 0.5 }); }
      else if (pick < 0.28) back(d.pick([[0.36, 0.45, 0.44], [0.46, 0.36, 0.26], [0.5, 0.48, 0.42]] as RGB[]), L.planks, { under: L.dirt, blend: 0.3 });
      else if (pick < 0.62) back(GLASS, L.concrete, { kind: Kind.glass }); else back([0.045, 0.042, 0.04], L.concrete, { kind: Kind.plain });
      if (pick >= 0.62 && d.chance(0.4)) for (let j = 0; j < 3; j++) s.paint(WOOD, L.planks).push(x, sill + 0.2 + j * 0.45, -0.1, 0, 0, d.in(-0.12, 0.12)).box(0, 0, 0, ww + 0.05, 0.17, 0.035).pop();
      if (pick < 0.13 || pick >= 0.28) { s.paint(act === 1 ? [0.42, 0.34, 0.25] : [0.6, 0.58, 0.52], L.planks); for (const e of [-1, 0, 1]) s.box(x + e * (ww / 2 - 0.03), sill, -R + 0.05, 0.05, H, 0.05, 12); s.box(x, sill + H * 0.62, -R + 0.05, ww, 0.05, 0.05); s.box(x, sill, -R + 0.05, ww, 0.05, 0.05); }
      s.paint(dim(k.c, 1.05), L.concrete, { under: L.stained, blend: 0.5 }).box(x, sill - 0.08, 0.04, ww + 0.2, 0.08, 0.16, 32);
      if (d.chance(0.17) && f) cooler(q, x + d.in(-0.1, 0.1), sill - 0.7, 0, d);
      else if (d.chance(0.17) && f && cw > 2.4) {
        const bw = Math.min(cw * 0.86, 2.6), D = 0.85, y = b + 0.02; s.paint([0.6, 0.57, 0.51], L.concrete, { under: L.stained, blend: 0.6 }).box(x, y - 0.16, D / 2, bw, 0.16, D, 32); s.paint(STEEL, L.rusty); s.box(x, y + 0.92, D - 0.03, bw, 0.04, 0.05); for (const e of [-1, 1]) s.box(x + e * (bw / 2 - 0.025), y + 0.92, D / 2, 0.05, 0.04, D);
        for (let j = 0; j <= 8; j++) s.box(x - bw / 2 + 0.02 + (j * (bw - 0.04)) / 8, y, D - 0.03, 0.02, 0.92, 0.02, 12); for (const e of [-1, 1]) for (let j = 1; j < 3; j++) s.box(x + e * (bw / 2 - 0.025), y, (j * D) / 3, 0.02, 0.92, 0.02, 12);
        if (d.chance(0.55)) q.paint(d.pick([[0.6, 0.28, 0.2], [0.68, 0.6, 0.45], [0.34, 0.42, 0.46]] as RGB[]), L.cloth, { kind: Kind.leaf }).cloth(6, 4, (u, v) => [x + (u - 0.5) * bw * 0.6, y + 0.97 - v * 0.85, D + 0.02 + Math.sin(u * 11) * 0.02], bw * 0.6, 0.85, (_u, v) => v * 0.4);
        if (d.chance(0.4)) q.paint([0.5, 0.26, 0.17], L.concrete).lathe(x + bw * 0.3, y, D * 0.6, [[0.1, 0], [0.15, 0.24], [0.13, 0.24]], 9).paint([0.34, 0.38, 0.2], L.cloth, { kind: Kind.leaf }).cloth(3, 2, (u, v) => [x + bw * 0.3 + (u - 0.5) * 0.5, y + 0.2 + v * 0.4, D * 0.6 + (u - 0.5) * 0.3], 0.4, 0.4, () => 0.3);
      } else if (d.chance(0.1)) { const c = d.pick([[0.55, 0.3, 0.2], [0.36, 0.43, 0.4], [0.62, 0.55, 0.4]] as RGB[]); s.paint(c, L.cloth, { kind: Kind.leaf, under: L.stained, blend: 0.3 }).cloth(6, 2, (u, v) => [x + (u - 0.5) * (ww + 0.5), head + 0.25 - v * 0.5, 0.02 + v * 0.75], ww + 0.5, 0.9, (_u, v) => v * 0.2); }
    }
  }
  s.ou = ou; wall(); flat(-w / 2, w / 2, y0, h, false, false, false, true);
  // Pipes, a cable run, a board without words.
  s.paint([0.42, 0.4, 0.36], L.concrete, { kind: Kind.gloss, under: L.rusty, blend: 0.55 }); for (let i = 1; i < n; i += d.int(2, 3)) { const x = -w / 2 + i * cw; s.rod([x, 0.1, 0.07], [x, h, 0.07], 0.055, 6); for (let y = 2; y < h; y += 3.4) s.box(x, y, 0.05, 0.16, 0.06, 0.12); }
  q.paint(DARK, L.concrete); const y = 3.4 * Math.max(1, floors - 1) - 0.35; for (let i = 0; i < 2; i++) q.cable([-w / 2, y + i * 0.14, 0.04], [w / 2, y + i * 0.1 - 0.2, 0.04], 0.12, 0.014, 8);
  if (h > 7 && d.chance(0.3)) { const x = d.in(-w / 4, w / 4), c = d.pick([[0.5, 0.24, 0.18], [0.26, 0.38, 0.42], [0.64, 0.5, 0.24]] as RGB[]), g = d.pick([[0.8, 0.75, 0.64], [0.72, 0.6, 0.35]] as RGB[]); s.paint(c, L.paint, { under: L.rusty, blend: 0.45 }).box(x, 2.95, 0.12, 3.2, 0.75, 0.12); s.paint(g, L.paint, { under: L.rusty, blend: 0.4 }).push(x - 1.1, 3.32, 0.185, 0, Math.PI / 2).lathe(0, 0, 0, [[0, 0.004], [0.24, 0.004], [0.24, 0]], 14).pop().box(x + 0.35, 3.42, 0.185, 1.8, 0.08, 0.008).box(x + 0.35, 3.2, 0.185, 1.8, 0.08, 0.008); }
}

/** Things on a roof nobody reaches. */
function roofscape(p: Place, w: number, d0: number, y: number, d: Dice, act: 1 | 2): void {
  const s = p.main, q = p.small, X = w / 2 - 1.2, Z = d0 / 2 - 1.2;
  if (X < 0.5 || Z < 0.5) return;
  if (d.chance(0.65)) { const x = d.in(-X, X) * 0.6, c = act === 1 ? ([0.7, 0.58, 0.43] as RGB) : GREY; s.paint(c, L.plaster, { under: L.bricky, blend: 0.45 }).box(x, y, Z * 0.3, 2.6, 2.3, 2.4, 8); s.paint([0.5, 0.45, 0.38], L.concrete, { under: L.stained, blend: 0.4 }).box(x, y + 2.3, Z * 0.3, 2.9, 0.14, 2.7); s.paint([0.3, 0.33, 0.32], L.planks).box(x, y, Z * 0.3 - 1.22, 0.9, 1.9, 0.05); }
  for (let i = d.int(1, 3); i > 0; i--) { const x = d.in(-X, X), z = d.in(-Z, Z); s.paint(STEEL, L.rusty); for (const e of [-0.45, 0.45]) for (const g of [-0.45, 0.45]) s.box(x + e, y, z + g, 0.06, 0.9, 0.06, 12); barrel(s, x, y + 0.9, z, d.pick([[0.14, 0.14, 0.15], [0.62, 0.6, 0.55], [0.26, 0.36, 0.44]] as RGB[]), d, 1.35, 0.6); }
  for (let i = d.int(2, 5); i > 0; i--) dish(q, d.in(-X, X), y, (d.chance(0.5) ? -1 : 1) * Z, d.in(1.8, 2.8), d, d.in(0.35, 0.7));
  if (d.chance(0.6)) { const x = d.in(-X, X), z = d.in(-Z, Z), h = d.in(2.6, 5); s.paint(STEEL, L.rusty).rod([x, y, z], [x, y + h, z], 0.025, 5); for (let i = 0; i < 4; i++) s.rod([x - 0.5 + i * 0.07, y + h - 0.2 - i * 0.16, z], [x + 0.5 - i * 0.07, y + h - 0.2 - i * 0.16, z], 0.012, 3); }
  if (d.chance(0.55) && X > 2) { const z = d.in(-Z, Z); s.paint(WOOD, L.planks).rod([-X, y, z], [-X, y + 1.9, z], 0.035, 5).rod([X, y, z], [X, y + 1.9, z], 0.035, 5); washing(q, [-X, y + 1.85, z], [X, y + 1.85, z], d); }
  s.paint(RUST, L.rusty); if (act === 1 || d.chance(0.4)) for (const a of [-1, 1]) for (const b of [-1, 1]) for (let i = 0; i < 4; i++) s.rod([a * (w / 2 - 0.2) + (i & 1) * 0.12 * -a, y, b * (d0 / 2 - 0.2) + (i >> 1) * 0.12 * -b], [a * (w / 2 - 0.2) + (i & 1) * 0.12 * -a + d.in(-0.1, 0.1), y + d.in(0.5, 1.1), b * (d0 / 2 - 0.2) + (i >> 1) * 0.12 * -b + d.in(-0.1, 0.1)], 0.012, 3);
}
/** A whole blind building; the frame stands on its middle. `row` ones have neighbours at both x ends. */
export function blind(p: Place, w: number, h: number, d0: number, k: Skin, d: Dice, act: 1 | 2, row: boolean, cheap = false): void {
  const s = p.main, shops = h > 7 && d.chance(0.6);
  for (const [yaw, W, D] of [[0, w, d0], [Math.PI, w, d0], [Math.PI / 2, d0, w], [-Math.PI / 2, d0, w]]) {
    const side = Math.abs(Math.abs(yaw) - Math.PI / 2) < 0.1; for (const c of [s, p.small]) c.push(Math.sin(yaw) * D / 2, 0, Math.cos(yaw) * D / 2, yaw);
    if ((side && row) || (cheap && side)) { s.paint(k.c, k.layer, { under: k.under, blend: Math.min(0.62, k.blend + 0.1) }); s.face([-W / 2, 0, 0], [W / 2, 0, 0], [W / 2, h, 0], [-W / 2, h, 0]); } else front(p, W, h, k, d, act, shops && !side, cheap ? 5 : row ? 3.6 : 3);
    for (const c of [s, p.small]) c.pop();
  }
  s.paint(dim(k.c, 0.82), L.concrete, { under: L.stained, blend: 0.55 }).box(0, h, 0, w + (row ? 0 : 0.4), 0.3, d0 + 0.4); s.paint(k.c, k.layer, { under: k.under, blend: k.blend }); for (const e of [-1, 1]) { s.box(0, h + 0.3, e * (d0 / 2 - 0.1), w, 0.6, 0.2, 8); s.box(e * (w / 2 - 0.1), h + 0.3, 0, 0.2, 0.6, d0 - 0.4, 8); }
  if (!cheap) roofscape(p, w, d0, h + 0.3, d, act);
}

/** What a house has besides its boxes: pipes, coolers, dishes, wires, a lamp inside, cloth over the rail. */
/** What people left in the room behind a door: a rug, things on the walls, bedding. All of it thin or above the head of a wall, so it is no cover and looks like none. */
export function indoors(p: Place, o: Opening, w: Where, d: Dice, seen: Set<string>): void {
  const yaw = (o.q * Math.PI) / 2, nx = Math.sin(yaw), nz = Math.cos(yaw), sx = nz, sz = -nx, y = o.y, q = p.small;
  const ray = (x: number, z: number, dx: number, dz: number) => { let t = 0; while (t < 9 && !w.at(x + dx * t, y + 1.7, z + dz * t, solid)) t += 0.1; let u = Math.max(0, t - 0.1); while (u < t && !w.at(x + dx * u, y + 1.7, z + dz * u, solid)) u += 0.01; return u; };
  const x0 = o.x - nx * 0.4, z0 = o.z - nz * 0.4, deep = ray(x0, z0, -nx, -nz); if (deep < 1.8 || deep > 8.8 || !w.at(x0 - nx, y + 3.42, z0 - nz) && !w.at(x0 - nx, y + 3.05, z0 - nz)) return;
  const mx = x0 - nx * deep * 0.5, mz = z0 - nz * deep * 0.5, r = ray(mx, mz, sx, sz), l = ray(mx, mz, -sx, -sz), cx = mx + sx * (r - l) / 2, cz = mz + sz * (r - l) / 2, key = `${Math.round(cx)},${Math.round(cz)},${Math.round(y)}`;
  if (r + l < 2 || r > 8.8 || l > 8.8 || seen.has(key)) return; seen.add(key);
  const dye: RGB = d.pick([[0.46, 0.16, 0.12], [0.2, 0.27, 0.36], [0.5, 0.36, 0.17], [0.27, 0.32, 0.22]] as RGB[]), pale: RGB = [0.7, 0.62, 0.48], floor = w.at(cx, y + 0.02, cz)?.max[1] ?? y;
  if (w.free(cx, y, cz, 0.7, 0.5)) {
    const W = Math.min(1.9, (r + l) * 0.6), D = Math.min(2.9, deep * 0.7); q.push(cx, floor + 0.006, cz, yaw + d.in(-0.12, 0.12));
    q.paint(dim(dye, 0.75), L.cloth, { under: L.dirt, blend: 0.4 }).box(0, 0, 0, W, 0.012, D); q.paint(pale, L.cloth, { under: L.dirt, blend: 0.4 }); for (const e of [-1, 1]) q.box(e * (W / 2 - 0.16), 0.003, 0, 0.05, 0.012, D - 0.3).box(0, 0.003, e * (D / 2 - 0.16), W - 0.3, 0.012, 0.05).box(0, 0.0015, e * (D / 2 + 0.05), W, 0.006, 0.1);
    q.paint(dye, L.cloth, { under: L.dirt, blend: 0.4 }).box(0, 0.002, 0, W - 0.42, 0.012, D - 0.42); for (let i = -1; i <= 1; i++) q.paint(i ? pale : dim(dye, 1.7), L.cloth).push(0, 0.004, i * D * 0.24, Math.PI / 4).box(0, 0, 0, 0.42, 0.013, 0.42).pop(); q.pop();
  }
  // Along each wall, where nothing opens and nothing stands.
  for (const [dx, dz, out, wide] of [[-nx, -nz, deep / 2, (r + l) / 2], [sx, sz, (r + l) / 2, deep / 2], [-sx, -sz, (r + l) / 2, deep / 2], [nx, nz, deep / 2, (r + l) / 2]]) for (const at of wide > 2.4 ? [-0.6, 0, 0.6] : wide > 1.3 ? [-0.5, 0.5] : [0]) {
    if (!d.chance(0.72)) continue; const ax = dz, az = -dx, off = at * wide, X = cx + dx * out + ax * off, Z = cz + dz * out + az * off;
    const wall = (s: number, h: number) => !!w.at(X + ax * s + dx * 0.05, y + h, Z + az * s + dz * 0.05, solid) && !w.at(X + ax * s - dx * 0.08, y + h, Z + az * s - dz * 0.08);
    if (![-0.5, 0, 0.5].every((s) => wall(s, 1.35) && wall(s, 2.1))) continue;
    q.push(X, y, Z, Math.atan2(-dx, -dz)); const k = d.int(0, 5);
    if (k < 2) { q.paint(WOOD, L.planks).box(0, 1.55, 0.1, 0.9, 0.03, 0.2); for (const e of [-1, 1]) q.box(e * 0.33, 1.42, 0.06, 0.03, 0.13, 0.12); for (let u = -0.34; u < 0.36; u += d.in(0.13, 0.24)) { const h = d.in(0.09, 0.2), R = d.in(0.035, 0.06); q.paint(d.pick([[0.62, 0.42, 0.28], [0.75, 0.72, 0.63], [0.3, 0.42, 0.42], [0.55, 0.5, 0.2]] as RGB[]), L.plaster).lathe(u, 1.58, 0.1, [[0, 0], [R * 0.7, 0], [R, h * 0.45], [R * 0.6, h * 0.85], [R * 0.75, h]], 8); } }
    else if (k === 2) { q.paint(dye, L.cloth, { kind: Kind.leaf, under: L.dirt, blend: 0.25 }).cloth(7, 5, (u, v) => [-0.55 + u * 1.1, 2.3 - v * 1.15, 0.03 + Math.sin(u * 19) * 0.012 * (0.4 + v)], 1.1, 1.15, () => 0); for (const [v0, v1, c] of [[0.1, 0.16, pale], [0.24, 0.28, pale], [0.36, 0.62, dim(dye, 0.6)], [0.44, 0.54, pale], [0.7, 0.74, pale], [0.82, 0.88, pale], [1, 1.06, dim(pale, 0.8)]] as [number, number, RGB][]) q.paint(c, L.cloth, { kind: Kind.leaf, under: L.dirt, blend: 0.3 }).cloth(7, 1, (u, v) => [-0.55 + u * 1.1, 2.3 - (v0 + v * (v1 - v0)) * 1.15, 0.036 + Math.sin(u * 19) * 0.012 * (0.4 + v0 + v * (v1 - v0))], 1.1, 0.1, () => 0); q.paint(WOOD, L.planks).rod([-0.6, 2.31, 0.03], [0.6, 2.31, 0.03], 0.014, 5); }
    else if (k === 3) { q.push(0, 1.75, 0.012, 0, 0, d.chance(0.4) ? d.in(-0.2, 0.2) : 0); q.paint(WOOD, L.planks).box(0, 0, 0, 0.5, 0.38, 0.025); q.paint(mix([0.46, 0.55, 0.6], pale, d.f()), L.paint).box(0, 0.17, 0.004, 0.42, 0.17, 0.025); q.paint([0.5, 0.42, 0.28], L.paint).box(0, 0.04, 0.004, 0.42, 0.13, 0.025); q.pop(); }
    else if (k === 4 && w.free(X - dx * 0.55, y, Z - dz * 0.55, 0.42, 0.4)) { q.paint(mix(pale, dye, 0.2), L.cloth, { under: L.stained, blend: 0.4 }); q.push(0, floor - y - 0.02, 0.52).lump(0, 0, 0, 1.8, 0.15, 0.82, 0.3, 0.06, () => 0).pop(); q.paint(dim(dye, 1.1), L.cloth).push(-0.62, floor - y + 0.11, 0.52).lump(0, 0, 0, 0.34, 0.12, 0.6, 0.15, 0.05, () => 0).pop(); }
    else { q.paint(WOOD, L.planks).box(0, 1.78, 0.012, 0.8, 0.08, 0.024); for (const u of [-0.3, -0.1, 0.1, 0.3]) q.rod([u, 1.8, 0.02], [u, 1.83, 0.09], 0.01, 4); const c = d.pick([[0.42, 0.42, 0.3], [0.5, 0.45, 0.36], [0.24, 0.28, 0.32]] as RGB[]); q.paint(c, L.cloth, { kind: Kind.leaf }).cloth(4, 5, (u, v) => [-0.3 + (u - 0.5) * (0.12 + v * 0.42), 1.8 - v * 0.85, 0.07 + Math.sin(u * 9) * 0.025 * v], 0.5, 0.85, () => 0); }
    q.pop();
  }
}

export function dress(p: Place, a: Art, w: Where, act: 1 | 2, hooks: P3[]): void {
  const s = p.main, q = p.small, d = new Dice(seedOf(a.x, a.z, 9)), X = a.w / 2, Z = a.d / 2, floors = a.h, H = floors * 3.6, yaw = (a.q * Math.PI) / 2;
  for (const c of [s, q]) c.push(a.x, a.y, a.z, yaw, 0, 0, a.flip);
  const free = (x: number, y: number, z: number) => { const g = s.world(x, y, z); return !w.at(g[0], g[1], g[2]); };
  // Rain pipes at two corners, kinked near the ground.
  for (const [x, z, e] of [[X - 0.3, -Z - 0.06, -1], [-X + 0.35, Z + 0.06, 1]]) if (d.chance(0.75) && free(x, 1.5, z + e * 0.05) && free(x, H - 0.8, z + e * 0.05)) { s.paint(act === 1 ? [0.55, 0.47, 0.36] : [0.4, 0.39, 0.36], L.concrete, { kind: Kind.gloss, under: L.rusty, blend: 0.5 }).rod([x, 0.35, z], [x, H - 0.25, z], 0.05, 7).rod([x, 0.35, z], [x + 0.12, 0.12, z + e * 0.1], 0.05, 7); for (let y = 1.2; y < H; y += 2) s.box(x, y, z, 0.16, 0.05, 0.13); p.stain(s.world(x, 0, z)[0], s.world(x, 0, z)[2], 0.7, 0.45); }
  for (const f of a.holes) {
    if (f.door || f.inner || f.y - a.y < 3 || !d.chance(0.3)) continue;
    const c = Math.cos((f.q * Math.PI) / 2), i = Math.sin((f.q * Math.PI) / 2); if (w.at(f.x + i * (f.t / 2 + 0.3), f.y - 0.5, f.z + c * (f.t / 2 + 0.3))) continue;
    p.main.pop(); s.push(f.x, f.y, f.z, (f.q * Math.PI) / 2); cooler(s, 0.1, -0.78, f.t / 2, d); s.pop(); s.push(a.x, a.y, a.z, yaw, 0, 0, a.flip);
  }
  // On the outer face of the roof's rail, where nobody walks.
  const rail = H + 0.35;
  for (let i = d.int(1, 2); i > 0; i--) { const x = d.in(-X + 0.8, X - 1), z = -Z - 0.02; if (free(x, rail, z - 0.3)) dish(q, x, rail - 0.05, z - 0.08, Math.PI, d); }
  if (d.chance(0.5)) { const x = d.in(-X + 1.2, X - 1.6), z = -Z - 0.03, top = H + 0.42; if (!free(x, top - 0.15, -Z + 0.12)) q.paint(d.pick([[0.55, 0.24, 0.17], [0.3, 0.38, 0.44], [0.62, 0.5, 0.3]] as RGB[]), L.cloth, { kind: Kind.leaf }).cloth(6, 4, (u, v) => [x + (u - 0.5) * 1.3, top - v * 0.95, z - 0.02 - Math.sin(u * 9) * 0.02], 1.3, 1, (_u, v) => v * 0.3); }
  const mast = act === 1 ? 0.55 : 0.35; if (d.chance(mast)) { const x = -X + 0.13, z = -Z + 0.13; s.paint(STEEL, L.rusty).rod([x, H + 0.3, z], [x, H + 3.4, z], 0.022, 5); for (let i = 0; i < 4; i++) s.rod([x - 0.45 + i * 0.06, H + 3.3 - i * 0.15, z], [x + 0.45 - i * 0.06, H + 3.3 - i * 0.15, z], 0.01, 3); }
  if (a.tint === 0) { s.paint(RUST, L.rusty); for (const [ex, ez] of [[-1, 1], [1, -1]]) for (let i = 0; i < 3; i++) s.rod([ex * (X - 0.1), H + 0.3, ez * (Z - 0.1 - i * 0.05)], [ex * (X - 0.1) + d.in(-0.08, 0.08), H + d.in(1.2, 1.7), ez * (Z - 0.1 - i * 0.05)], 0.011, 3); }
  for (const [ex, ez] of [[-1, -1], [1, 1]]) hooks.push(s.world(ex * (X - 0.05), H - 0.35, ez * (Z + 0.02)));
  // A lamp left on in one of the rooms.
  const lit = d.int(0, floors); if (lit < floors) { const g = s.world(d.in(-X, X) * 0.3, lit * 3.6 + 2.5, -Z * 0.3); p.lamps.push({ x: g[0], y: g[1] - 0.4, z: g[2], r: 8, power: 1.15 }); p.sparks.push({ x: g[0], y: g[1], z: g[2], size: 0.7, kind: 'halo', c: WARM }); q.pop(); q.paint(WARM, L.concrete, { kind: Kind.glow }).lathe(g[0], g[1] - 0.05, g[2], [[0.02, 0], [0.05, 0.04], [0.045, 0.09], [0.02, 0.13]], 8); q.paint(DARK, L.cloth).rod([g[0], g[1] + 0.07, g[2]], [g[0], g[1] + 0.8, g[2]], 0.007, 3); q.push(a.x, a.y, a.z, yaw, 0, 0, a.flip); }
  // A rug and bedding on the floor.
  if (d.chance(0.8)) { const c = d.pick([[0.48, 0.18, 0.13], [0.3, 0.33, 0.4], [0.52, 0.4, 0.22]] as RGB[]), x = d.in(-0.5, 0.8), z = d.in(-0.4, 0.4); q.paint(c, L.cloth).box(x, 0.1, z, 2.2, 0.012, 1.5); q.paint(mix(c, [0.8, 0.7, 0.5], 0.6), L.cloth).box(x, 0.111, z, 1.9, 0.005, 1.2); q.paint(dim(c, 0.8), L.cloth).box(x, 0.114, z, 1.5, 0.005, 0.8); }
  for (const c of [s, q]) c.pop();
}

/** Broken tops and iron rods on walls that shells have opened. */
export function jagged(p: Place, b: Tagged, k: Skin, d: Dice): void {
  const s = p.main, along = b.hx > b.hz, l = Math.max(b.hx, b.hz), t = Math.min(b.hx, b.hz), y = b.max[1], low = y - b.min[1] < 2, most = low ? 0.08 : 0.75;
  // One ragged line from end to end: high shoulders, sudden drops, never even.
  const line: [number, number][] = [[-l, low ? 0.02 : d.in(0, 0.5)]]; let h = line[0][1];
  for (let x = -l; x < l - 0.15;) { x = Math.min(l, x + d.in(0.12, 0.42)); h = d.chance(0.22) ? d.in(0, most) : Math.max(0.01, Math.min(most, h + d.in(-0.16, 0.14) * (low ? 0.3 : 1))); line.push([x, h]); }
  s.push(b.x, y - 0.01, b.z, along ? 0 : -Math.PI / 2).paint(dim(k.c, 0.92), k.layer, { under: k.under, blend: Math.min(0.7, k.blend + 0.25) });
  for (let i = 1; i < line.length; i++) {
    const [x0, h0] = line[i - 1], [x1, h1] = line[i]; s.ou = b.x + b.z; s.ov = -y;
    s.face([x0, 0, t], [x1, 0, t], [x1, h1, t], [x0, h0, t]); s.face([x1, 0, -t], [x0, 0, -t], [x0, h0, -t], [x1, h1, -t]);
  }
  s.paint(dim(k.c, 0.8), k.under === L.stained ? L.debris : k.under, { under: L.dirt, blend: 0.4 }); for (let i = 1; i < line.length; i++) s.face([line[i - 1][0], line[i - 1][1], t], [line[i][0], line[i][1], t], [line[i][0], line[i][1], -t], [line[i - 1][0], line[i - 1][1], -t]);
  const e = line[line.length - 1]; s.face([l, 0, t], [l, 0, -t], [l, e[1], -t], [l, e[1], t]); s.face([-l, 0, -t], [-l, 0, t], [-l, line[0][1], t], [-l, line[0][1], -t]);
  s.pop();
  if (!low) { s.paint(RUST, L.rusty); for (let i = d.int(0, 3); i > 0; i--) { const x = d.in(-l, l) * 0.9, g: P3 = [b.x + (along ? x : 0), y - 0.1, b.z + (along ? 0 : x)], q: P3 = [g[0] + d.in(-0.15, 0.15), y + d.in(0.5, 0.9), g[2] + d.in(-0.15, 0.15)]; s.rod(g, q, 0.011, 4).rod(q, [q[0] + d.in(-0.3, 0.3), q[1] + d.in(-0.1, 0.25), q[2] + d.in(-0.3, 0.3)], 0.011, 4); } }
}

/** Rock faces: one skin per box, overlapping its neighbours a little so that no joint shows. */
export function cliff(s: Shape, b: Tagged, act: 1 | 2, cell = 1): void {
  const kind = b.art?.kind, c = dim(stone(act), 1 + b.tint * 0.4), big = b.hx * b.hz > 9, far = kind !== 'rock' && kind !== 'bank', k = crumple(b.min[1] < 0.5 ? 0 : -9, kind === 'bank' ? 0 : far ? 1.25 : 0.55), over = big ? 0.2 : 0.1, flat = b.axes[4] > 0.99, top = b.max[1];
  if (kind === 'bank') s.paint(act === 1 ? [0.66, 0.51, 0.36] : [0.5, 0.45, 0.39], L.dirt, { kind: Kind.rock, under: L.debris, blend: 0.5 }); else s.paint(c, act === 1 ? L.cliff : L.rock, { kind: Kind.rock, under: L.rock, blend: 0.44 });
  s.pushAxes(b.x, b.y, b.z, b.axes);
  // Upper boxes reach down into the one below, so that no light shows under them.
  const deep = b.min[1] > 0.3 && flat ? 0.7 : 0.06;
  s.lump(0, -b.hy - deep, 0, b.hx * 2 + (b.hx > b.hz ? over : 0.06), b.hy * 2 + deep + 0.02, b.hz * 2 + (b.hz >= b.hx ? over : 0.06), big ? cell : 0.55, big ? 0.35 : Math.min(b.hx, b.hz) * 0.4, (x, y, z) => k(x, y, z) * (kind === 'bank' || (flat && !far && y > top - 0.12) ? 0.4 : 1), b.min[1] > 0.3, 0.38);
  s.pop();
}
/** What has fallen on a ledge hides the seam between two boxes of rock. */
export function talus(s: Shape, b: Tagged, act: 1 | 2, d: Dice): void {
  const c = dim(stone(act), 0.95), y = b.min[1];
  for (const [nx, nz, l, o] of [[1, 0, b.hz, b.hx], [-1, 0, b.hz, b.hx], [0, 1, b.hx, b.hz], [0, -1, b.hx, b.hz]]) for (let t = -l; t < l; t += d.in(0.5, 1.5)) {
    const r = d.in(0.12, 0.42), q = o + d.in(-0.1, 0.3); s.paint(dim(c, d.in(0.8, 1.1)), act === 1 ? L.cliff : L.rock, { kind: Kind.rock, under: L.rock, blend: 0.5 }).push(b.x + nx * q + nz * t, y - r * 0.25, b.z + nz * q - nx * t, d.f() * 6, d.in(-0.4, 0.4)).lump(0, 0, 0, r * 2, r * 1.3, r * 1.7, r, r * 0.4, () => 0, false, 0.7).pop();
  }
}
/** Loops of razor wire along a wall's top. */
export function razor(s: Shape, b: Tagged): void {
  const along = b.hx > b.hz, l = Math.max(b.hx, b.hz), n = Math.floor(l * 2 * 1.3) * 5; let p: P3 | null = null; s.paint([0.5, 0.48, 0.45], L.concrete, { kind: Kind.gloss });
  for (let i = 0; i <= n; i++) { const t = (i / 5) * Math.PI * 2, x = -l + (i / n) * l * 2, y = b.min[1] + 0.27 + Math.cos(t) * 0.27, z = Math.sin(t) * 0.27, q: P3 = along ? [b.x + x, y, b.z + z] : [b.x + z, y, b.z + x]; if (p) s.rod(p, q, 0.011, 3); p = q; }
}
