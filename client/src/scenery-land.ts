// Ground, plants, the small things people left behind, and everything beyond the edge of a level.
import type { Art, Tagged } from '@shared/gen/kit';
import { Kind, L } from './scenery-material';
import { Dice, dim, mix, seedOf, type P3, type RGB, type Shape } from './scenery-shape';
import { barrel, board, DARK, scree, setting, STEEL, WARM, WOOD, type Place, type Spark } from './scenery-things';
import type { Where } from './scenery-houses';

export interface Box2 { x0: number; z0: number; x1: number; z1: number }
export const SOIL: Record<1 | 2, RGB> = { 1: [0.71, 0.57, 0.405], 2: [0.5, 0.445, 0.375] };
export const soil = (s: Shape, act: 1 | 2): Shape => s.paint(SOIL[act], act === 1 ? L.sand : L.dirt, { kind: Kind.ground, under: act === 1 ? L.dirt : L.debris });
const solid = (b: Tagged) => b.solid;

/** Roads in red, stains in green and tyre marks in blue, painted once for the whole level. */
export class Map2 {
  readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D; readonly k: number;
  constructor(b: Box2, size = 2048) {
    this.canvas.width = this.canvas.height = size; this.k = size / Math.max(b.x1 - b.x0, b.z1 - b.z0); this.g = this.canvas.getContext('2d')!;
    this.g.fillStyle = '#000'; this.g.fillRect(0, 0, size, size); this.g.globalCompositeOperation = 'lighter'; this.g.lineCap = 'round'; this.g.setTransform(this.k, 0, 0, this.k, -b.x0 * this.k, -b.z0 * this.k);
  }
  road(a: Art): void {
    const { g } = this, turned = a.q & 1, w = turned ? a.d : a.w, d = turned ? a.w : a.d;
    g.save(); g.filter = 'none';
    // Soft shoulders: a few rectangles, each a bit narrower.
    for (const [o, v] of [[0.5, 60], [0.15, 90], [-0.2, 105]]) { g.fillStyle = `rgb(${v},0,0)`; g.fillRect(a.x - w / 2 - (turned ? 0 : o), a.z - d / 2 - (turned ? o : 0), w + (turned ? 0 : 2 * o), d + (turned ? 2 * o : 0)); }
    g.restore();
  }
  stain(x: number, z: number, r: number, k: number): void { const { g } = this, f = g.createRadialGradient(x, z, 0, x, z, r); f.addColorStop(0, `rgba(0,255,0,${k})`); f.addColorStop(0.55, `rgba(0,255,0,${k * 0.6})`); f.addColorStop(1, 'rgba(0,255,0,0)'); g.fillStyle = f; g.fillRect(x - r, z - r, r * 2, r * 2); }
  /** Two wheels through a row of points. */
  tyres(line: readonly (readonly [number, number])[], k = 0.6, half = 0.84): void {
    const { g } = this; g.strokeStyle = `rgba(0,0,255,${k})`; g.lineWidth = 0.26;
    for (const e of [-1, 1]) { g.beginPath(); line.forEach(([x, z], i) => { const p = line[Math.max(0, i - 1)], n = line[Math.min(line.length - 1, i + 1)], dx = n[0] - p[0], dz = n[1] - p[1], l = Math.hypot(dx, dz) || 1; const X = x + (e * half * dz) / l, Z = z - (e * half * dx) / l; if (i) g.lineTo(X, Z); else g.moveTo(X, Z); }); g.stroke(); }
  }
}

/** Sand blown against the foot of a wall. */
export function drift(s: Shape, b: Tagged, act: 1 | 2, w: Where): void {
  const d = new Dice(seedOf(b.x, b.z, 21)); soil(s, act); s.ou = s.ov = 0;
  for (const [nx, nz, l, o] of [[1, 0, b.hz, b.hx], [-1, 0, b.hz, b.hx], [0, 1, b.hx, b.hz], [0, -1, b.hx, b.hz]]) {
    if (l < 0.8 || d.chance(0.25)) continue;
    const n = Math.max(2, Math.round(l * 1.1)), y0 = Math.max(0, b.min[1]), H = d.in(0.1, 0.28), D = d.in(0.5, 1.2), at = (i: number, k: number): [number, number] => { const t = -l + (i / n) * 2 * l; return [b.x + nx * (o + k) + nz * t, b.z + nz * (o + k) - nx * t]; };
    const probe = at(n / 2, 0.35); if (w.at(probe[0], y0 + 0.1, probe[1])) continue;
    let last: number[] | null = null;
    for (let i = 0; i <= n; i++) {
      const end = Math.sin((i / n) * Math.PI) ** 0.5, h = H * end * d.in(0.45, 1), dd = D * end * d.in(0.7, 1) + 0.03, ids = [[-0.04, h, 0.5], [dd * 0.38, h * 0.42, 0.72], [dd, -0.012, 1]].map(([k, y, ny]) => { const [x, z] = at(i, k), g = Math.sqrt(1 - ny * ny); return s.v(x, y0 + y, z, nx * g, ny, nz * g, x, z); });
      if (last) for (let j = 0; j < 2; j++) s.quadI(last[j + 1], ids[j + 1], ids[j], last[j]); last = ids;
    }
  }
}

export function tuft(s: Shape, x: number, y: number, z: number, h: number, c: RGB, d: Dice, n = 9): void {
  for (let i = 0; i < n; i++) {
    const a = d.f() * 6.28, l = h * d.in(0.55, 1), out = l * d.in(0.25, 0.8), w = 0.012 + h * 0.022, dx = Math.sin(a), dz = Math.cos(a), g = dim(c, d.in(0.75, 1.2)); s.paint(g, L.cloth, { kind: Kind.leaf, a: 0 });
    const p = s.v(x + dz * w, y, z - dx * w, dx * 0.3, 0.95, dz * 0.3, 0, 0), q = s.v(x - dz * w, y, z + dx * w, dx * 0.3, 0.95, dz * 0.3, 0.05, 0); s.a_(0.35); const m = s.v(x + dx * out * 0.45 + dz * w * 0.7, y + l * 0.7, z + dz * out * 0.45 - dx * w * 0.7, dx * 0.4, 0.9, dz * 0.4, 0, 0.1), k = s.v(x + dx * out * 0.45 - dz * w * 0.7, y + l * 0.7, z + dz * out * 0.45 + dx * w * 0.7, dx * 0.4, 0.9, dz * 0.4, 0.05, 0.1); s.a_(0.8); const t = s.v(x + dx * out, y + l, z + dz * out, dx * 0.4, 0.9, dz * 0.4, 0, 0.2); s.quadI(p, q, k, m, true); s.tri(m, k, t, true);
  }
}
/** A thorny bush: a knot of twigs with small leaves. Too thin to hide behind. */
export function bush(s: Shape, x: number, y: number, z: number, r: number, c: RGB, d: Dice): void {
  for (let i = 0; i < 13; i++) {
    const a = d.f() * 6.28, up = d.in(0.25, 1.4), l = r * d.in(0.6, 1), dx = Math.sin(a) * Math.cos(up), dy = Math.sin(up), dz = Math.cos(a) * Math.cos(up); s.paint([0.36, 0.28, 0.2], L.cloth, { kind: Kind.leaf, a: 0.1 }).rod([x, y, z], [x + dx * l, y + dy * l, z + dz * l], 0.008, 3);
    for (let j = 0; j < 4; j++) { const t = d.in(0.45, 1.05) * l, w = r * d.in(0.09, 0.17), b = d.f() * 6.28, ex = Math.sin(b) * w, ez = Math.cos(b) * w; s.paint(dim(c, d.in(0.7, 1.25)), L.cloth, { kind: Kind.leaf, a: 0.4 }); const px = x + dx * t, py = y + dy * t, pz = z + dz * t; s.quadI(s.v(px - ex, py, pz - ez, dx, 0.8, dz, 0, 0), s.v(px + ez * 0.5, py + w * 0.4, pz - ex * 0.5, dx, 0.8, dz, 0.1, 0), s.v(px + ex, py + w * 0.5, pz + ez, dx, 0.8, dz, 0.1, 0.1), s.v(px - ez * 0.5, py + w * 0.2, pz + ex * 0.5, dx, 0.8, dz, 0, 0.1), true); }
  }
}
/** Grass, bushes, stones and litter over a square of ground. `clear` says how good a spot is, 0 on roads. */
export function scrub(s: Shape, x0: number, z0: number, size: number, act: 1 | 2, w: Where, clear: (x: number, z: number) => boolean): void {
  const d = new Dice(seedOf(x0, z0, 5)), n = Math.round((size * size) / 9), dry: RGB = act === 1 ? [0.62, 0.51, 0.29] : [0.5, 0.46, 0.27], green: RGB = act === 1 ? [0.42, 0.43, 0.24] : [0.35, 0.4, 0.22];
  const roofed = (x: number, z: number) => { for (let y = 2.3; y < 4.2; y += 0.12) if (w.at(x, y, z)) return true; return false; };
  for (let i = 0; i < n; i++) {
    const x = x0 + d.f() * size, z = z0 + d.f() * size, k = d.f(), patch = Math.sin(x * 0.23 + Math.sin(z * 0.17) * 2) + Math.cos(z * 0.21 - x * 0.07); if (w.at(x, 0.15, z, solid) || !clear(x, z) || (k < 0.68 && roofed(x, z))) continue;
    const edge = !!(w.at(x + 0.6, 0.3, z, solid) || w.at(x - 0.6, 0.3, z, solid) || w.at(x, 0.3, z + 0.6, solid) || w.at(x, 0.3, z - 0.6, solid));
    if (k < (edge ? 0.6 : 0.16 + patch * 0.13)) tuft(s, x, 0, z, d.in(0.16, 0.5), mix(dry, green, d.f() * (patch > 0.4 ? 0.9 : 0.3)), d, d.int(6, 12)); else if (k < 0.68 && patch > 0.7 && d.chance(0.35)) bush(s, x, 0, z, d.in(0.3, 0.7), mix(green, dry, d.f() * 0.6), d);
    else if (k > 0.8) scree(s, x, 0, z, 0.35, d.int(1, 4), dim(act === 1 ? SOIL[1] : [0.5, 0.46, 0.41], 0.95), d, act === 1 ? L.rock : L.debris, 0.15);
  }
}
/** Rows of something dry in a walled garden. */
export function rows(s: Shape, a: Art, act: 1 | 2): void {
  const d = new Dice(seedOf(a.x, a.z, 6)); s.push(a.x, a.y, a.z, (a.q * Math.PI) / 2, 0, 0, a.flip); s.paint(act === 1 ? [0.5, 0.37, 0.25] : [0.33, 0.28, 0.22], L.dirt, { kind: Kind.wall, blend: 0 });
  for (let x = -a.w / 2 + 1; x < a.w / 2 - 0.5; x += 1.15) { s.push(x, 0, 0).press([[-a.d / 2 + 0.5, 0], [a.d / 2 - 0.5, 0], [a.d / 2 - 0.7, 0.13], [-a.d / 2 + 0.7, 0.13]], 0.6, true, (y) => (y > 0.05 ? 0.16 : 0)).pop(); }
  for (let x = -a.w / 2 + 1; x < a.w / 2 - 0.5; x += 1.15) for (let z = -a.d / 2 + 0.9; z < a.d / 2 - 0.6; z += 0.75) if (d.chance(0.68)) { if (d.chance(0.3)) bush(s, x, 0.1, z, 0.4, [0.38, 0.42, 0.2], d); else tuft(s, x + d.in(-0.1, 0.1), 0.1, z, d.in(0.25, 0.6), mix([0.56, 0.48, 0.26], [0.36, 0.42, 0.18], d.f()), d, 8); s.paint(act === 1 ? [0.5, 0.37, 0.25] : [0.33, 0.28, 0.22], L.dirt); }
  s.pop();
}

// ---- small stories, at the foot of a wall that lies towards -z
type Tale = (p: Place, s: Shape, d: Dice) => void;
const stool = (s: Shape, x: number, z: number, c: RGB, d: Dice, down = false) => { s.push(x, down ? 0.17 : 0, z, d.f() * 6, down ? 1.5 : 0); s.paint(c, L.concrete, { kind: Kind.gloss, under: L.dirt, blend: 0.3 }).box(0, 0.4, 0, 0.36, 0.035, 0.36); for (const a of [-1, 1]) for (const b of [-1, 1]) s.rod([a * 0.14, 0.4, b * 0.14], [a * 0.18, 0, b * 0.18], 0.017, 4); s.pop(); };
const TALES: Tale[] = [
  // Tea, and a game nobody finished.
  (_p, s, d) => { s.paint(WOOD, L.planks).box(0, 0.36, 0.65, 0.7, 0.04, 0.6); for (const a of [-1, 1]) for (const b of [-1, 1]) s.box(a * 0.3, 0, 0.65 + b * 0.25, 0.04, 0.36, 0.04, 12); board(s, 0.05, 0.4, 0.62); s.push(-0.24, 0.4, 0.75, 0, 0, 0).pop(); setting(s, -0.12, 0.4, 0.62, new Dice(3)); stool(s, 0.75, 0.6, [0.55, 0.2, 0.15], d); stool(s, -0.8, 0.9, [0.24, 0.36, 0.48], d, d.chance(0.4)); },
  // A ball that has not moved for a while, two stones for a goal.
  (_p, s, d) => { s.paint([0.7, 0.67, 0.58], L.cloth, { under: L.dirt, blend: 0.5 }).lump(d.in(-0.4, 0.4), 0, 0.45, 0.22, 0.22, 0.22, 0.05, 0.11, () => 0); s.paint([0.72, 0.68, 0.58], L.paint); for (const x of [-1.2, 1.2]) s.box(x, 0.02, 0.012, 0.05, 1.5, 0.006); s.box(0, 1.52, 0.012, 2.45, 0.05, 0.006); },
  // Fire in a ring of stones with a pot over it.
  (p, s, d) => {
    for (let i = 0; i < 9; i++) { const a = i * 0.7; s.paint(dim([0.42, 0.38, 0.33], d.in(0.8, 1.2)), L.rock).lump(Math.sin(a) * 0.33, -0.03, 1.1 + Math.cos(a) * 0.33, 0.2, 0.17, 0.18, 0.09, 0.06, () => 0); }
    for (let i = 0; i < 5; i++) s.paint([0.13, 0.1, 0.08], L.planks).push(0, 0.05, 1.1, i * 1.3).rod([0, 0, -0.28], [0, 0.1, 0.25], 0.03, 5).pop();
    s.paint(STEEL, L.rusty); for (let i = 0; i < 3; i++) s.rod([Math.sin(i * 2.09) * 0.42, 0, 1.1 + Math.cos(i * 2.09) * 0.42], [0, 1, 1.1], 0.014, 4); s.rod([0, 1, 1.1], [0, 0.62, 1.1], 0.008, 3); s.paint([0.16, 0.155, 0.15], L.rusty, { kind: Kind.gloss }).lathe(0, 0.38, 1.1, [[0, 0], [0.13, 0.02], [0.16, 0.1], [0.14, 0.22], [0.15, 0.24]], 12);
    const g = s.world(0, 0.1, 1.1); p.sparks.push({ x: g[0], y: g[1] + 0.2, z: g[2], size: 0.34, kind: 'fire', c: WARM }, { x: g[0], y: g[1] + 0.25, z: g[2], size: 2.2, kind: 'halo', c: [1, 0.5, 0.18] }); for (let i = 0; i < 2; i++) p.sparks.push({ x: g[0], y: g[1] + 0.9, z: g[2], size: 0.7, kind: 'smoke', c: [0.45, 0.42, 0.38], a: 0.16 }); p.lamps.push({ x: g[0], y: g[1] + 0.6, z: g[2], r: 7, power: 1.2 }); p.stain(g[0], g[2], 0.8, 0.8); stool(s, 0.95, 1.2, [0.5, 0.42, 0.3], d);
  },
  // An empty bowl and a dish of water.
  (_p, s) => { s.paint([0.36, 0.44, 0.5], L.concrete, { kind: Kind.gloss }).lathe(0, 0, 0.3, [[0.09, 0], [0.13, 0.06], [0.12, 0.06], [0.07, 0.015], [0, 0.015]], 12); s.paint([0.6, 0.56, 0.5], L.concrete, { kind: Kind.gloss }).lathe(0.34, 0, 0.36, [[0.08, 0], [0.11, 0.05], [0.1, 0.045]], 12).paint([0.12, 0.14, 0.14], L.concrete, { kind: Kind.glass }).lathe(0.34, 0.035, 0.36, [[0.095, 0], [0, 0]], 12); s.paint([0.56, 0.42, 0.26], L.cloth).box(-0.55, 0, 0.4, 0.7, 0.05, 0.5); },
  // Two pairs of sandals by a mat, a broom.
  (_p, s, d) => { s.paint([0.5, 0.24, 0.17], L.cloth).box(0, 0, 0.55, 1.3, 0.012, 0.8); for (let i = 0; i < 4; i++) { const x = -0.45 + i * 0.13 + (i > 1 ? 0.45 : 0); s.paint([0.3, 0.2, 0.13], L.cloth).push(x, 0.012, 1.08, d.in(-0.3, 0.3)).box(0, 0, 0, 0.085, 0.02, 0.25).box(0, 0.02, 0.05, 0.09, 0.035, 0.03).pop(); } s.paint(WOOD, L.planks).rod([-0.9, 0.1, 0.35], [-0.95, 1.5, 0.06], 0.014, 5); s.paint([0.6, 0.48, 0.26], L.cloth).lump(-0.9, 0, 0.36, 0.26, 0.24, 0.09, 0.08, 0.04, () => 0); },
  // A bicycle leaning on the wall.
  (_p, s, d) => {
    s.push(0, 0, 0.28, Math.PI / 2, 0, 0.16); const c = d.pick([[0.45, 0.16, 0.12], [0.2, 0.32, 0.3], [0.24, 0.27, 0.36]] as RGB[]);
    for (const z of [-0.52, 0.52]) { s.paint([0.13, 0.12, 0.12], L.concrete); let p: P3 | null = null; for (let i = 0; i <= 18; i++) { const a = (i / 18) * 6.283, q: P3 = [0, 0.33 + Math.cos(a) * 0.32, z + Math.sin(a) * 0.32]; if (p) s.rod(p, q, 0.018, 4); p = q; } s.paint(STEEL, L.concrete, { kind: Kind.gloss }); for (let i = 0; i < 6; i++) { const a = i * 1.047; s.rod([0, 0.33, z], [0, 0.33 + Math.cos(a) * 0.31, z + Math.sin(a) * 0.31], 0.003, 3); } }
    s.paint(c, L.concrete, { kind: Kind.gloss, under: L.rusty, blend: 0.4 }); const t: [P3, P3][] = [[[0, 0.33, -0.52], [0, 0.3, -0.06]], [[0, 0.33, -0.52], [0, 0.78, -0.18]], [[0, 0.3, -0.06], [0, 0.84, -0.2]], [[0, 0.3, -0.06], [0, 0.78, 0.36]], [[0, 0.76, -0.18], [0, 0.8, 0.36]], [[0, 0.33, 0.52], [0, 0.95, 0.33]]]; for (const [a, b] of t) s.rod(a, b, 0.016, 5); s.rod([-0.25, 0.97, 0.3], [0.25, 0.97, 0.3], 0.012, 4); s.paint(DARK, L.cloth).box(0, 0.85, -0.22, 0.13, 0.05, 0.25); s.pop();
  },
  // Jerrycans, a funnel, a stain.
  (p, s, d) => { for (let i = 0; i < 3; i++) { s.paint(d.pick([[0.36, 0.38, 0.27], [0.46, 0.2, 0.14], [0.6, 0.5, 0.26]] as RGB[]), L.concrete, { kind: Kind.gloss, under: L.rusty, blend: 0.4 }).push(-0.4 + i * 0.4, 0, 0.25 + d.in(0, 0.1), d.in(-0.3, 0.3)).box(0, 0, 0, 0.17, 0.42, 0.34).box(0, 0.45, 0, 0.03, 0.03, 0.2).box(0, 0.42, -0.08, 0.03, 0.04, 0.03).box(0, 0.42, 0.08, 0.03, 0.04, 0.03).pop(); } barrel(s, 0.95, 0, 0.36, d.pick([[0.26, 0.36, 0.44], [0.5, 0.26, 0.17]] as RGB[]), d); const g = s.world(0.2, 0, 0.7); p.stain(g[0], g[2], 0.9, 0.8); },
  // A post held here: spent cases, a water bottle, a radio still on.
  (p, s, d) => { for (let i = 0; i < 26; i++) s.paint([0.62, 0.47, 0.2], L.concrete, { kind: Kind.gloss }).push(d.in(-0.6, 0.6), 0.006, d.in(0.2, 1), d.f() * 6).box(0, 0, 0, 0.012, 0.012, 0.05).pop(); s.paint([0.4, 0.42, 0.3], L.concrete, { kind: Kind.gloss, under: L.rusty, blend: 0.2 }).box(-0.7, 0, 0.3, 0.42, 0.24, 0.2); s.paint(DARK, L.concrete).box(-0.7, 0.24, 0.3, 0.16, 0.03, 0.03).rod([-0.86, 0.24, 0.3], [-0.95, 1.2, 0.28], 0.005, 3); s.paint([0.3, 0.9, 0.4], L.concrete, { kind: Kind.glow }).box(-0.6, 0.15, 0.405, 0.05, 0.025, 0.01); s.paint([0.5, 0.58, 0.6], L.concrete, { kind: Kind.glass }).cyl(0.5, 0, 0.3, 0.04, 0.24, 8); const g = s.world(-0.6, 0.2, 0.5); p.sparks.push({ x: g[0], y: g[1], z: g[2], size: 0.25, kind: 'halo', c: [0.3, 1, 0.45] }); s.paint([0.55, 0.48, 0.34], L.cloth).box(0.1, 0, 0.6, 1.7, 0.03, 0.62); },
  // Pots with something that still grows.
  (_p, s, d) => { for (let i = 0; i < 4; i++) { const x = -0.7 + i * 0.45, r = d.in(0.11, 0.19); s.paint(dim([0.58, 0.33, 0.21], d.in(0.8, 1.1)), L.plaster).lathe(x, 0, 0.28, [[r * 0.65, 0], [r, r * 1.5], [r, r * 1.5], [r * 1.12, r * 1.5], [r * 1.12, r * 1.8], [r * 0.9, r * 1.8], [r * 0.9, r * 1.5], [0, r * 1.5]], 10); if (d.chance(0.8)) bush(s, x, r * 1.5, 0.28, 0.32, [0.32, 0.42, 0.19], d); } },
  // Tyres and a tool box: somebody was mending a car.
  (p, s, d) => { for (let i = 0; i < 3; i++) s.paint([0.12, 0.115, 0.11], L.asphalt, { kind: Kind.plain, span: 0.8 }).lathe(-0.5 + d.in(-0.03, 0.03), i * 0.2, 0.42, [[0.17, 0.02], [0.3, 0], [0.33, 0.05], [0.33, 0.15], [0.3, 0.2], [0.17, 0.18]], 16); s.paint([0.5, 0.17, 0.12], L.concrete, { kind: Kind.gloss, under: L.rusty, blend: 0.4 }).box(0.35, 0, 0.35, 0.5, 0.2, 0.22).box(0.35, 0.2, 0.35, 0.2, 0.05, 0.03); s.paint(STEEL, L.concrete, { kind: Kind.gloss }).push(0.4, 0.01, 0.75, 0.6).box(0, 0, 0, 0.03, 0.012, 0.3).box(0, 0, 0.16, 0.07, 0.012, 0.06).pop(); const g = s.world(0.1, 0, 0.8); p.stain(g[0], g[2], 0.7, 0.8); },
];
export function tale(p: Place, x: number, y: number, z: number, yaw: number, i: number): void { p.small.push(x, y, z, yaw); TALES[i % TALES.length](p, p.small, new Dice(seedOf(x, z, i))); p.small.pop(); }
export const TALE_COUNT = TALES.length;
/** A road sign with holes in it and nothing left to read. */
export function sign(s: Shape, x: number, z: number, yaw: number, d: Dice): void {
  s.push(x, 0, z, yaw, d.in(-0.06, 0.06), d.in(-0.1, 0.1)).paint(STEEL, L.rusty, { kind: Kind.gloss }).rod([0, 0, 0], [0, 2.6, 0], 0.032, 6); const c = d.pick([[0.24, 0.36, 0.46], [0.66, 0.5, 0.2], [0.56, 0.2, 0.15]] as RGB[]), round = d.chance(0.4), o = { kind: Kind.gloss, under: L.rusty, blend: 0.42 };
  if (round) s.paint(c, L.concrete, o).push(0, 2.2, 0.05, 0, Math.PI / 2).lathe(0, 0, 0, [[0, 0], [0.38, 0], [0.38, 0.02], [0.38, 0.02], [0, 0.02]], 20).paint([0.72, 0.7, 0.62], L.concrete, o).lathe(0, 0.021, 0, [[0.27, 0], [0, 0]], 20).pop(); else { s.paint(c, L.concrete, o).box(0, 1.75, 0.05, 1.3, 0.8, 0.025); s.paint([0.72, 0.7, 0.62], L.concrete, o).box(0, 1.8, 0.066, 1.2, 0.03, 0.006).box(0, 2.47, 0.066, 1.2, 0.03, 0.006).push(0.2, 2.15, 0.07, 0, 0, 0.785).box(0, -0.18, 0, 0.09, 0.36, 0.006).box(0.12, 0.09, 0, 0.3, 0.09, 0.006).pop(); }
  for (let i = 0; i < 6; i++) s.paint([0.06, 0.05, 0.05], L.concrete, { kind: Kind.plain }).push(d.in(-0.3, 0.3), 2.15 + d.in(-0.28, 0.28), 0.078, 0, Math.PI / 2).lathe(0, 0, 0, [[0.028, 0], [0, 0]], 7).pop(); s.pop();
}

// ---- landmarks and the world beyond
/** One tall thing per place, seen from everywhere in it. Its foot is out of reach. */
export function landmark(p: Place, x: number, z: number, i: number, d: Dice): void {
  const s = p.main, iron = () => s.paint([0.42, 0.36, 0.31], L.rusty, { kind: Kind.gloss }), lattice = (w: number, h: number, top: number, step: number) => { iron(); for (let y = 0; y < h; y += step) { const a = w + ((top - w) * y) / h, b = w + ((top - w) * Math.min(h, y + step)) / h, t = Math.min(h, y + step); for (const [e, f] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { s.rod([e * a, y, f * a], [e * b, t, f * b], 0.09, 5); const [g, k] = [-f, e]; s.rod([e * a, y, f * a], [g * b, t, k * b], 0.045, 4).rod([e * b, t, f * b], [g * b, t, k * b], 0.045, 4); } } };
  s.push(x, 0, z, d.in(0, 1.5)); const red = (y: number) => { const g = s.world(0, y, 0); s.paint([1, 0.2, 0.12], L.concrete, { kind: Kind.glow }).cyl(0, y, 0, 0.16, 0.3, 8); p.sparks.push({ x: g[0], y: g[1] + 0.2, z: g[2], size: 3, kind: 'halo', c: [1, 0.16, 0.08] }); };
  if (i === 0) { lattice(3.4, 21, 2.2, 5.25); s.paint([0.66, 0.62, 0.54], L.concrete, { kind: Kind.gloss, under: L.rusty, blend: 0.5 }).lathe(0, 20.6, 0, [[0, -1.4], [2, -1], [3.7, 0.2], [3.7, 0.2], [3.7, 4.6], [3.7, 4.6], [3.9, 4.6], [2.2, 6], [0, 6.7]], 24); iron().lathe(0, 21, 0, [[4.4, 0], [4.4, 0.1], [4.4, 0.1], [3.6, 0.1]], 24); for (let k = 0; k < 16; k++) { const a = (k / 16) * 6.283; s.rod([Math.sin(a) * 4.35, 21, Math.cos(a) * 4.35], [Math.sin(a) * 4.35, 22, Math.cos(a) * 4.35], 0.025, 4); } s.rod([0, 0, 0], [0, 20, 0], 0.25, 8); red(27.4); }
  else if (i === 1) { lattice(1.5, 38, 0.5, 2.4); s.rod([0, 38, 0], [0, 43, 0], 0.06, 5); s.paint([0.75, 0.72, 0.66], L.concrete, { kind: Kind.gloss }); for (let k = 0; k < 4; k++) s.push(0, 28 + k * 2.3, 0, k * 1.7, 1.35).lathe(0, 0.9, 0, [[0, 0], [0.7, 0.1], [0.95, 0.35], [0.7, 0.14], [0, 0.04]], 14).pop(); iron(); for (let k = 0; k < 3; k++) s.cable([0, 34, 0], [Math.sin(k * 2.09) * 17, 0, Math.cos(k * 2.09) * 17], 0.5, 0.03, 6); red(43); }
  else if (i === 2) { lattice(1.1, 30, 1.1, 2.6); s.paint([0.66, 0.5, 0.2], L.concrete, { kind: Kind.gloss, under: L.rusty, blend: 0.5 }).box(0, 30, 0, 2.4, 2.2, 2.4); for (let k = 0; k < 13; k++) { const a = -9 + k * 2.6; s.rod([-0.6, 32.2, a], [-0.6, 32.2, a + 2.6], 0.07, 4).rod([0.6, 32.2, a], [0.6, 32.2, a + 2.6], 0.07, 4).rod([0, 33.4, a], [0, 33.4, a + 2.6], 0.07, 4).rod([-0.6, 32.2, a], [0, 33.4, a + 1.3], 0.04, 3).rod([0.6, 32.2, a], [0, 33.4, a + 1.3], 0.04, 3).rod([0, 33.4, a + 1.3], [0.6, 32.2, a + 2.6], 0.04, 3); } iron().rod([0, 33, 0], [0, 37.5, 0], 0.12, 5).rod([0, 37.5, 0], [0, 33.4, 20], 0.035, 3).rod([0, 37.5, 0], [0, 33.4, -8.6], 0.035, 3).rod([0, 32.2, 15], [0, 17, 15], 0.03, 3).box(0, 16.4, 15, 0.5, 0.6, 0.3); s.paint([0.6, 0.57, 0.5], L.concrete).box(0, 30.8, -8, 2, 1.6, 2.2); red(37.6); }
  else if (i === 3) { iron(); for (const e of [-4.4, 0, 4.4]) { s.rod([e, 0, 0], [e, 15, 0], 0.16, 6).rod([e, 0, -4], [e, 12, -0.2], 0.09, 5); } for (let y = 8.4; y < 15.2; y += 1.3) s.rod([-6.6, y, 0], [6.6, y, 0], 0.05, 4); s.paint([0.66, 0.6, 0.48], L.sheet, { under: L.rusty, blend: 0.5 }).box(-3.4, 8.4, 0.12, 6.2, 6, 0.06).box(4.9, 10.4, 0.12, 3, 4, 0.06); s.paint([0.52, 0.22, 0.15], L.paint, { under: L.rusty, blend: 0.4 }).push(-3.4, 11.6, 0.16, 0, Math.PI / 2).lathe(0, 0, 0, [[0, 0.01], [2, 0.01], [2, 0]], 24).pop(); }
  else { s.paint([0.55, 0.36, 0.27], L.brick, { under: L.stained, blend: 0.45 }).lathe(0, 0, 0, [[2.4, 0], [1.9, 14], [1.55, 31], [1.55, 31], [1.8, 31.2], [1.8, 32.4], [1.4, 32.4]], 20); s.paint([0.7, 0.66, 0.58], L.paint, { under: L.brick, blend: 0.5 }).lathe(0, 24, 0, [[1.7, 0], [1.66, 2.4]], 20).lathe(0, 28, 0, [[1.63, 0], [1.6, 1.6]], 20); iron(); for (let y = 1; y < 31; y += 0.6) s.rod([-0.25, y, 2.42 - y * 0.027], [0.25, y, 2.42 - y * 0.027], 0.02, 3); const g = s.world(0, 32.5, 0); for (let k = 0; k < 5; k++) p.sparks.push({ x: g[0], y: g[1], z: g[2], size: 5, kind: 'smoke', c: [0.36, 0.34, 0.32], a: 0.3 }); red(32.5); }
  s.pop();
}

/** Hills, towns and pylons all round, painted with their share of haze already in them; then the land that carries them. */
export function horizon(s: Shape, sparks: Spark[], act: 1 | 2, place: string, cx: number, cz: number, seed: number): void {
  const d = new Dice(seed), far = (c: RGB, share: number) => { s.paint(c, L.rock, { kind: Kind.far }); return share; }, wild = act === 1;
  const ridge = (R: number, base: number, high: number, c: RGB, share: number, mesa: number, N = 300) => {
    far(c, share); const o = d.f() * 90, f = (t: number) => { const a = t * Math.PI * 2, h = 0.5 + 0.24 * Math.sin(a * 3 + o) + 0.12 * Math.sin(a * 7 + o * 2) + 0.07 * Math.sin(a * 17 + o * 3) + 0.055 * Math.sin(a * 41 + o) + 0.03 * Math.sin(a * 89 + o * 5); return base + high * (mesa ? Math.min(1, Math.max(0, (h - 0.45) * 5)) * (0.62 + 0.38 * Math.sin(a * 5 + o)) + h * 0.22 : Math.max(0.05, h)); };
    let last: number[] | null = null;
    for (let i = 0; i <= N; i++) {
      const t = i / N, a = t * Math.PI * 2, x = Math.sin(a), z = Math.cos(a), h = f(t), lit = 0.94 + 0.12 * Math.sin(a * 23 + Math.sin(a * 9) * 2), rows = [[place === 'open' ? -90 : -6, 1.05], [h * 0.45, 0.98], [h * 0.8, lit], [h, lit * 1.12]].map(([y, k], j) => { s.paint(dim(c, k), L.rock, { kind: Kind.far }); const r = R + j * h * 0.16; return s.v(cx + x * r, y, cz + z * r, -x, 0.3, -z, 0, 0, Math.min(1, share + (j ? 0 : 0.14))); });
      if (last) for (let j = 0; j < 3; j++) s.quadI(last[j], rows[j], rows[j + 1], last[j + 1], true); last = rows;
    }
  };
  // The open road is seen for more than a kilometre: its hills stand behind that.
  if (place === 'open') { ridge(1440, 60, 330, [0.4, 0.36, 0.38], 0.86, 0, 360); ridge(1330, 18, 190, [0.5, 0.37, 0.29], 0.76, 1, 360); return; }
  if (wild) { ridge(900, 30, 215, [0.4, 0.36, 0.38], 0.82, 0); ridge(640, 8, 118, [0.5, 0.36, 0.27], 0.66, 1); ridge(400, 1, place === 'wadi' ? 62 : 34, [0.6, 0.44, 0.31], 0.44, place === 'wadi' ? 1 : 0); }
  else { ridge(900, 20, 130, [0.34, 0.36, 0.38], 0.84, 0); ridge(520, 2, 16, [0.34, 0.33, 0.29], 0.64, 0); }
  const slab = (x: number, z: number, w: number, h: number, l: number, share: number, c: RGB, windows: number) => {
    const yaw = Math.atan2(cx - x, cz - z); s.push(x, -1, z, yaw);
    const wall = (a: P3, b: P3, k: number) => { s.paint(dim(c, k), L.rock, { kind: Kind.far }); const v = (p: P3, y: number) => s.v(p[0], y, p[2], 0, 0, 1, 0, 0, share); s.quadI(v(a, 0), v(b, 0), v(b, h), v(a, h), true); };
    wall([-w / 2, 0, 0], [w / 2, 0, 0], 1); wall([w / 2, 0, 0], [w / 2, 0, -l], 0.75); wall([-w / 2, 0, -l], [-w / 2, 0, 0], 1.12); s.paint(dim(c, 1.15), L.rock, { kind: Kind.far }); s.quadI(s.v(-w / 2, h, 0, 0, 1, 0, 0, 0, share), s.v(w / 2, h, 0, 0, 1, 0, 0, 0, share), s.v(w / 2, h, -l, 0, 1, 0, 0, 0, share), s.v(-w / 2, h, -l, 0, 1, 0, 0, 0, share), true);
    if (h > 7) { s.paint(dim(c, 0.5), L.rock, { kind: Kind.far }); for (let y = 3; y < h - 2; y += 3.4) { const g = (x1: number, y1: number) => s.v(x1, y1, 0.12, 0, 0, 1, 0, 0, Math.min(1, share + 0.05)); for (let q = -w / 2 + 1; q < w / 2 - 1.6; q += 3) if (d.chance(0.8)) s.quadI(g(q, y), g(q + 1.5, y), g(q + 1.5, y + 1.6), g(q, y + 1.6)); } }
    for (let i = 0; i < windows; i++) { const q = -w / 2 + 1 + 3 * d.int(0, Math.max(0, Math.floor(w / 3) - 1)), y = 3 + 3.4 * d.int(0, Math.max(0, Math.floor((h - 5) / 3.4))); if (y + 1.5 > h) continue; s.paint([1, 0.66, 0.32], L.concrete, { kind: Kind.glow, blend: 1 }).box(q + 0.75, y, 0.16, 1.4, 1.5, 0.04, 8 | 32); }
    s.pop();
  };
  const town = wild ? 42 : 150, arc = wild ? 0.7 : 6.283, from = d.f() * 6.28;
  for (let i = 0; i < town; i++) { const a = from + d.f() * arc, R = d.in(wild ? 230 : 205, wild ? 400 : 470), k = (R - 200) / 270, w = d.in(9, 24); slab(cx + Math.sin(a) * R, cz + Math.cos(a) * R, w, wild ? d.in(4, 11) : d.pick([7, 10.5, 14, 17.5, 21, 31, 42]) * d.in(0.85, 1.1), d.in(8, 16), 0.3 + 0.32 * Math.max(0, k), wild ? dim([0.68, 0.54, 0.39], d.in(0.8, 1.1)) : mix(dim([0.5, 0.47, 0.43], d.in(0.75, 1.15)), [0.46, 0.33, 0.27], d.f() * 0.6), d.chance(0.35) ? d.int(1, 3) : 0); }
  // Pylons walk off towards the hills.
  for (const side of [0, 1]) {
    const a = from + 2.2 + side * 2.4, ux = Math.sin(a), uz = Math.cos(a), px = Math.sin(a + 1.2), pz = Math.cos(a + 1.2); let prev: P3[] | null = null;
    for (let i = -2; i < 6; i++) { const x = cx + ux * 235 + px * i * 85, z = cz + uz * 235 + pz * i * 85, share = Math.min(0.8, 0.3 + Math.hypot(x - cx, z - cz) / 1100); far([0.3, 0.28, 0.27], share); const e = (y: number, o: number): P3 => [x + ux * o, y, z + uz * o], v = (q: P3) => q, bar = (p: P3, q: P3, r: number) => { const n = s.count; s.rod(v(p), v(q), r, 3); s.share(n, share); }; bar(e(0, -3), e(24, -0.6), 0.16); bar(e(0, 3), e(24, 0.6), 0.16); bar(e(24, -0.6), e(31, 0), 0.13); bar(e(24, 0.6), e(31, 0), 0.13); for (let y = 4; y < 24; y += 5) { const o = 3 - (y / 24) * 2.4, u = 3 - ((y + 5) / 24) * 2.4; bar(e(y, -o), e(y + 5, u), 0.08); bar(e(y, o), e(y + 5, -u), 0.08); } for (const y of [21, 26]) bar(e(y, -5.4), e(y, 5.4), 0.11); const tips = [e(21, -5.2), e(21, 5.2), e(26, -5.2), e(26, 5.2)]; if (prev) tips.forEach((t, j) => { const n = s.count; s.cable(prev![j], t, 5, 0.05, 6); s.share(n, share); }); prev = tips; }
  }
  // Something burns out there.
  for (let i = 0; i < (wild ? 2 : 4); i++) { const a = from + 1 + i * d.in(1.2, 2), R = d.in(260, 420), x = cx + Math.sin(a) * R, z = cz + Math.cos(a) * R; let r = 5, y = 4, ox = 0; for (let j = 0; j < 20; j++) { sparks.push({ x: x + ox, y, z: z + ox * 0.4, size: r * 1.25, kind: 'plume', c: [0.1 + j * 0.008, 0.1 + j * 0.008, 0.1 + j * 0.008], a: 0.55 - j * 0.025 }); y += r * 0.6; ox += r * 0.2 + j * 0.5; r *= 1.1; } }
  // The land between, with a hole where the level lies.
  soil(s, act); s.ou = s.ov = 0;
  const rings = [148, 260, 420, 700, 1250], N = 40, ids = rings.map((R, j) => Array.from({ length: N + 1 }, (_v, i) => { const a = (i / N) * Math.PI * 2, q = j ? 1 : 1 / Math.max(Math.abs(Math.sin(a)), Math.abs(Math.cos(a))), x = Math.sin(a) * R * q, z = Math.cos(a) * R * q; return s.v(x, j ? -0.3 - j * 0.4 : -0.05, z, 0, 1, 0, x, z); }));
  for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < N; i++) s.quadI(ids[j][i], ids[j + 1][i], ids[j + 1][i + 1], ids[j][i + 1]);
}
