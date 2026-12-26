// Shared helpers. Coordinates: the game's truck model metres before TRUCK_SCALE (x right, y up, z forward), origin at the mount point.
import { Forge, BARE, DARK, mix, mul } from '../repo/client/src/forge.ts';
export { BARE, DARK, mix, mul };
export const STEEL = [0.34, 0.35, 0.37], IRON = [0.2, 0.2, 0.2], RUST = [0.34, 0.2, 0.12], OLIVE = [0.27, 0.3, 0.19], PAINT = [0.29, 0.34, 0.24], RUBBER = [0.075, 0.075, 0.08], BRASS = [0.68, 0.53, 0.22], COPPER = [0.66, 0.36, 0.19], HAZARD = [0.83, 0.6, 0.1], RED = [0.62, 0.13, 0.1], LAMP = [1, 0.95, 0.76], GLASS = [0.2, 0.3, 0.36], ARC = [0.55, 0.85, 1], FIRE = [1, 0.55, 0.12], FIRE2 = [1, 0.85, 0.3], SOOT = [0.07, 0.065, 0.06];
const { sin, cos, PI, hypot, atan2 } = Math;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const along = (a, b, t) => add(a, mul(sub(b, a), t));

/** One moving piece. Everything is given in module space; vertices are stored relative to the pivot. */
export class Part extends Forge {
  constructor(far, name, pivot = [0, 0, 0], o = {}) { super(); this.far = far; this.name = name; this.pivot = pivot; this.o = o; }
  sd(s) { return this.far ? Math.max(4, s >> 1) : s; }
  rod(a, b, r, col, s = 10, r2 = r, end = col) { this.tube(a, b, r, r2, this.sd(s), col, 0, end); return this; }
  /** Chamfered box near, plain block far. */
  bx(at, size, col, turn = 0, cut = 0.2) {
    if (this.far) { const c = cos(turn), s = sin(turn); this.block(at, [size[0] / 2, 0, 0], [0, c * size[1] / 2, s * size[1] / 2], [0, -s * size[2] / 2, c * size[2] / 2], col); }
    else this.box(at, size, col, 0, turn, cut);
    return this;
  }
  /** A square bar between two points. */
  bar(a, b, w, h, col) {
    const d = sub(b, a), l = hypot(...d) || 1, z = mul(d, 1 / l), k = Math.abs(z[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0];
    let x = [k[1] * z[2] - k[2] * z[1], k[2] * z[0] - k[0] * z[2], k[0] * z[1] - k[1] * z[0]]; x = mul(x, 1 / (hypot(...x) || 1));
    const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    this.block(along(a, b, 0.5), mul(x, w / 2), mul(y, h / 2), mul(z, l / 2), col); return this;
  }
  path(pts, r, col, s = 6) { for (let i = 1; i < pts.length; i++) this.rod(pts[i - 1], pts[i], r, col, s); return this; }
  /** Bolt heads standing out along `dir`. */
  bolts(list, dir = [0, 1, 0], r = 0.014, col = BARE) { if (!this.far) for (const p of list) this.tube(p, add(p, mul(dir, 0.012)), r, r * 0.85, 6, col); return this; }
  /** Coil spring from a to b. */
  spring(a, b, radius, wire, turns, col) {
    if (this.far) return this.rod(a, b, radius, col, 8);
    const d = sub(b, a), l = hypot(...d), z = mul(d, 1 / l), k = Math.abs(z[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let u = [k[1] * z[2] - k[2] * z[1], k[2] * z[0] - k[0] * z[2], k[0] * z[1] - k[1] * z[0]]; u = mul(u, 1 / hypot(...u));
    const v = [z[1] * u[2] - z[2] * u[1], z[2] * u[0] - z[0] * u[2], z[0] * u[1] - z[1] * u[0]], N = turns * 8, pts = [];
    for (let i = 0; i <= N; i++) { const q = i / 8 * PI * 2; pts.push(add(along(a, b, i / N), add(mul(u, cos(q) * radius), mul(v, sin(q) * radius)))); }
    for (let i = 1; i <= N; i++) this.tube(pts[i - 1], pts[i], wire, wire, 4, col); return this;
  }
  /** Hydraulic ram: barrel and bright rod. */
  ram(a, b, r = 0.035) { const m = along(a, b, 0.58); this.rod(a, m, r, IRON, 10); this.rod(m, b, r * 0.58, BARE, 8); this.rod(a, along(a, b, 0.06), r * 1.25, DARK, 10); return this; }
  /** Black and yellow bars across a strip from a to b. */
  hazard(a, b, w, h, n = 8) { for (let i = 0; i < n; i++) this.bar(along(a, b, i / n), along(a, b, (i + 1) / n), w, h, i & 1 ? DARK : HAZARD); return this; }
}
