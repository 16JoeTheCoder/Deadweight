// Level geometry as convex brushes, and swept vertical-capsule / ray tests against it.

export type Mat = 'sand' | 'mud' | 'plaster' | 'concrete' | 'wood' | 'metal' | 'canvas' | 'rubble' | 'dark';

/** An oriented box. `axes` holds its local X, Y, Z directions as rows. */
export interface Brush {
  mat: Mat;
  x: number; y: number; z: number;
  hx: number; hy: number; hz: number;
  axes: number[];
  /** nx, ny, nz, d per plane; inside is n.p <= d. */
  planes: Float64Array;
  min: [number, number, number];
  max: [number, number, number];
  /** False for scenery you can walk through. */
  solid: boolean;
  tint: number;
}

export interface BoxOpts { yaw?: number; pitch?: number; roll?: number; solid?: boolean; tint?: number }

/** Box by centre and full size. Yaw turns about Y, then pitch about local X (positive lowers the +Z end), then roll. */
export function box(mat: Mat, x: number, y: number, z: number, w: number, h: number, d: number, o: BoxOpts = {}): Brush {
  const cy = Math.cos(o.yaw ?? 0), sy = Math.sin(o.yaw ?? 0);
  const cp = Math.cos(o.pitch ?? 0), sp = Math.sin(o.pitch ?? 0);
  const cr = Math.cos(o.roll ?? 0), sr = Math.sin(o.roll ?? 0);
  // Pitched basis first, then roll X and Y about Z.
  const X = [cy, 0, -sy], Z = [sy * cp, -sp, cy * cp], Y = [sy * sp, cp, cy * sp];
  const axes = [
    X[0] * cr + Y[0] * sr, X[1] * cr + Y[1] * sr, X[2] * cr + Y[2] * sr,
    Y[0] * cr - X[0] * sr, Y[1] * cr - X[1] * sr, Y[2] * cr - X[2] * sr,
    ...Z,
  ];
  const half = [w / 2, h / 2, d / 2];
  const c = [x, y, z];
  const min: [number, number, number] = [0, 0, 0], max: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const e = Math.abs(axes[i]) * half[0] + Math.abs(axes[3 + i]) * half[1] + Math.abs(axes[6 + i]) * half[2];
    min[i] = c[i] - e;
    max[i] = c[i] + e;
  }
  const planes: number[] = [];
  const add = (nx: number, ny: number, nz: number, dist: number) => {
    for (let i = 0; i < planes.length; i += 4) if (planes[i] * nx + planes[i + 1] * ny + planes[i + 2] * nz > 0.99999) return;
    planes.push(nx, ny, nz, dist);
  };
  for (let a = 0; a < 3; a++) {
    const nx = axes[a * 3], ny = axes[a * 3 + 1], nz = axes[a * 3 + 2], at = nx * x + ny * y + nz * z;
    add(nx, ny, nz, at + half[a]);
    add(-nx, -ny, -nz, half[a] - at);
  }
  // Axis-aligned bevels stop rotated boxes from growing long sharp corners when expanded by the capsule.
  add(1, 0, 0, max[0]); add(-1, 0, 0, -min[0]);
  add(0, 1, 0, max[1]); add(0, -1, 0, -min[1]);
  add(0, 0, 1, max[2]); add(0, 0, -1, -min[2]);
  return { mat, x, y, z, hx: half[0], hy: half[1], hz: half[2], axes, planes: new Float64Array(planes), min, max, solid: o.solid ?? true, tint: o.tint ?? 0 };
}

export interface Trace {
  /** Fraction travelled, 1 when nothing was hit. */
  t: number;
  nx: number; ny: number; nz: number;
  brush: number;
  /** Set when the start point was already inside something (that brush is then ignored). */
  stuck: boolean;
}
export const newTrace = (): Trace => ({ t: 1, nx: 0, ny: 0, nz: 0, brush: -1, stuck: false });

/** Something solid that moves and turns as a whole: boxes in its own axes, wherever it is now. */
export interface Mover { on: boolean; x: number; y: number; z: number; /** Its right, up and ahead. */ axes: Float64Array; col: Collider; /** Nothing of it is further from its middle. */ reach: number }
/** `Trace.brush` of a mover: this, plus 256 for each place in the list, plus its box. */
export const MOVER = 1 << 25;

const CELL = 4;
export const SKIN = 0.001;
/** Overlaps shallower than this count as resting contact, not as being inside. */
export const TOUCH = 0.0005;

export class Collider {
  readonly brushes: Brush[];
  private readonly cells: Int32Array[] = [];
  /** Bounds of every brush, six numbers each: read far more often than the brushes themselves. */
  private readonly box: Float64Array;
  private readonly x0: number;
  private readonly z0: number;
  private readonly nx: number;
  private readonly nz: number;
  private readonly stamp: Int32Array;
  private pass = 0;
  /** What moves about here, and which of it is let through right now (-1: none, -2: all). */
  movers: Mover[] = [];
  skip = -1;

  constructor(brushes: Brush[]) {
    this.brushes = brushes;
    this.stamp = new Int32Array(brushes.length);
    this.box = new Float64Array(brushes.length * 6);
    brushes.forEach((b, i) => this.box.set([...b.min, ...b.max], i * 6));
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const b of brushes) {
      if (!b.solid) continue;
      x0 = Math.min(x0, b.min[0]); z0 = Math.min(z0, b.min[2]);
      x1 = Math.max(x1, b.max[0]); z1 = Math.max(z1, b.max[2]);
    }
    this.x0 = x0;
    this.z0 = z0;
    this.nx = Math.max(1, Math.ceil((x1 - x0) / CELL));
    this.nz = Math.max(1, Math.ceil((z1 - z0) / CELL));
    const lists: number[][] = Array.from({ length: this.nx * this.nz }, () => []);
    brushes.forEach((b, i) => {
      if (!b.solid) return;
      for (let cz = this.cz(b.min[2] - 0.01); cz <= this.cz(b.max[2] + 0.01); cz++) {
        for (let cx = this.cx(b.min[0] - 0.01); cx <= this.cx(b.max[0] + 0.01); cx++) lists[cz * this.nx + cx].push(i);
      }
    });
    this.cells = lists.map((l) => Int32Array.from(l));
  }

  private cx(x: number): number { return Math.min(this.nx - 1, Math.max(0, Math.floor((x - this.x0) / CELL))); }
  private cz(z: number): number { return Math.min(this.nz - 1, Math.max(0, Math.floor((z - this.z0) / CELL))); }

  /**
   * Sweep a vertical capsule (centre p, radius r, inner half-length hh) by d. r = hh = 0 is a ray.
   * Corners are mitred rather than round, which is exact for flat faces and cheap everywhere.
   */
  sweep(px: number, py: number, pz: number, dx: number, dy: number, dz: number, r: number, hh: number, out: Trace): Trace {
    out.t = 1;
    out.brush = -1;
    out.stuck = false;
    const lx = Math.min(px, px + dx) - r - SKIN, hx = Math.max(px, px + dx) + r + SKIN;
    const ly = Math.min(py, py + dy) - r - hh - SKIN, hy = Math.max(py, py + dy) + r + hh + SKIN;
    const lz = Math.min(pz, pz + dz) - r - SKIN, hz = Math.max(pz, pz + dz) + r + SKIN;
    const cx0 = this.cx(lx), cx1 = this.cx(hx), cz0 = this.cz(lz), cz1 = this.cz(hz);
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const back = len > 0 ? SKIN / len : 0;
    const pass = ++this.pass;
    let best = Infinity;
    const { box } = this, wide = 2 * r + 0.05, many = cx1 > cx0 && cz1 > cz0;
    for (let cz = cz0; cz <= cz1; cz++) {
      let a = cx0, z = cx1;
      if (many) {
        // Only the cells of this row that the path really crosses.
        const near = this.z0 + cz * CELL - wide, far = near + CELL + 2 * wide;
        let t0 = 0, t1 = 1;
        if (dz > 1e-9 || dz < -1e-9) {
          const u = (near - pz) / dz, v = (far - pz) / dz;
          // The outermost rows also hold whatever lies beyond the grid.
          if (cz > 0 && cz < this.nz - 1) { t0 = Math.max(0, Math.min(u, v)); t1 = Math.min(1, Math.max(u, v)); }
        }
        if (t0 > t1) continue;
        const xa = px + dx * t0, xb = px + dx * t1;
        a = Math.max(cx0, this.cx(Math.min(xa, xb) - wide)); z = Math.min(cx1, this.cx(Math.max(xa, xb) + wide));
      }
      for (let cx = a; cx <= z; cx++) {
        const cell = this.cells[cz * this.nx + cx];
        for (let k = 0; k < cell.length; k++) {
          const i = cell[k];
          if (this.stamp[i] === pass) continue;
          this.stamp[i] = pass;
          const o = i * 6;
          if (box[o] > hx || box[o + 3] < lx || box[o + 1] > hy || box[o + 4] < ly || box[o + 2] > hz || box[o + 5] < lz) continue;
          const pl = this.brushes[i].planes;
          let enter = -Infinity, leave = Infinity, hit = -1, outside = false;
          for (let q = 0; q < pl.length; q += 4) {
            const ny = pl[q + 1];
            const dist = pl[q] * px + ny * py + pl[q + 2] * pz - pl[q + 3] - r - hh * Math.abs(ny);
            const v = pl[q] * dx + ny * dy + pl[q + 2] * dz;
            if (dist > -TOUCH) outside = true;
            if (v < -1e-12) {
              const t = dist / -v;
              if (t > enter) { enter = t; hit = q; }
            } else if (v > 1e-12) {
              const t = dist / -v;
              if (t < leave) leave = t;
            } else if (dist > -TOUCH) { enter = Infinity; break; }
          }
          if (!outside) { out.stuck = true; continue; }
          if (hit < 0 || enter > leave || enter * len < -TOUCH * 4 || enter - back > 1 || enter >= best) continue;
          best = enter;
          out.t = Math.min(1, Math.max(0, enter - back));
          out.nx = pl[hit]; out.ny = pl[hit + 1]; out.nz = pl[hit + 2];
          out.brush = i;
        }
      }
    }
    return this.movers.length ? this.moving(px, py, pz, dx, dy, dz, r, hh, out) : out;
  }
  /** The same path against everything that moves, in the axes of each. An upright shape leans with it a little; no harm at the angles a truck stands at. */
  protected moving(px: number, py: number, pz: number, dx: number, dy: number, dz: number, r: number, hh: number, out: Trace): Trace {
    if (this.skip === -2) return out;
    for (let k = 0; k < this.movers.length; k++) {
      const m = this.movers[k], a = m.axes, x = px - m.x, y = py - m.y, z = pz - m.z, far = m.reach + r + hh;
      if (!m.on || k === this.skip) continue;
      // Nearest the path comes to its middle.
      const l = dx * dx + dy * dy + dz * dz, u = l > 0 ? Math.max(0, Math.min(1, -(x * dx + y * dy + z * dz) / l)) : 0, nx = x + dx * u, ny = y + dy * u, nz = z + dz * u;
      if (nx * nx + ny * ny + nz * nz > far * far) continue;
      const t = m.col.sweep(x * a[0] + y * a[1] + z * a[2], x * a[3] + y * a[4] + z * a[5], x * a[6] + y * a[7] + z * a[8], dx * a[0] + dy * a[1] + dz * a[2], dx * a[3] + dy * a[4] + dz * a[5], dx * a[6] + dy * a[7] + dz * a[8], r, hh, inner);
      if (t.stuck) out.stuck = true;
      if (t.brush < 0 || (out.brush >= 0 && t.t >= out.t)) continue;
      out.t = t.t; out.brush = MOVER + k * 256 + t.brush;
      out.nx = a[0] * t.nx + a[3] * t.ny + a[6] * t.nz; out.ny = a[1] * t.nx + a[4] * t.ny + a[7] * t.nz; out.nz = a[2] * t.nx + a[5] * t.ny + a[8] * t.nz;
    }
    return out;
  }
  /** Nothing that moves lies on the segment. */
  protected past(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    if (this.movers.length === 0) return true;
    outer.t = 1; outer.brush = -1;
    return this.moving(ax, ay, az, bx - ax, by - ay, bz - az, 0, 0, outer).brush < 0;
  }
  protected shove(p: { x: number; y: number; z: number }, r: number, hh: number): void {
    if (this.skip === -2) return;
    for (let k = 0; k < this.movers.length; k++) {
      const m = this.movers[k], a = m.axes, x = p.x - m.x, y = p.y - m.y, z = p.z - m.z;
      if (!m.on || k === this.skip || Math.hypot(x, y, z) > m.reach + r + hh) continue;
      const q = { x: x * a[0] + y * a[1] + z * a[2], y: x * a[3] + y * a[4] + z * a[5], z: x * a[6] + y * a[7] + z * a[8] };
      m.col.unstick(q, r, hh);
      p.x = m.x + a[0] * q.x + a[3] * q.y + a[6] * q.z; p.y = m.y + a[1] * q.x + a[4] * q.y + a[7] * q.z; p.z = m.z + a[2] * q.x + a[5] * q.y + a[8] * q.z;
    }
  }

  /** Push a capsule out of anything it overlaps, along the shallowest plane. */
  unstick(p: { x: number; y: number; z: number }, r: number, hh: number): void {
    for (let i = 0; i < this.brushes.length; i++) {
      const b = this.brushes[i];
      if (!b.solid || b.min[0] > p.x + r || b.max[0] < p.x - r || b.min[2] > p.z + r || b.max[2] < p.z - r
        || b.min[1] > p.y + r + hh || b.max[1] < p.y - r - hh) continue;
      const pl = b.planes;
      let best = -Infinity, at = -1;
      for (let q = 0; q < pl.length; q += 4) {
        const dist = pl[q] * p.x + pl[q + 1] * p.y + pl[q + 2] * p.z - pl[q + 3] - r - hh * Math.abs(pl[q + 1]);
        if (dist > best) { best = dist; at = q; }
      }
      if (best >= 0) continue;
      const push = -best + SKIN;
      p.x += pl[at] * push; p.y += pl[at + 1] * push; p.z += pl[at + 2] * push;
    }
    if (this.movers.length) this.shove(p, r, hh);
  }

  /** What a hit of `sweep` is made of; the place matters only where the ground is one piece. */
  mat(brush: number, _x: number, _z: number): Mat { return brush >= MOVER ? 'metal' : this.brushes[brush].mat; }

  /** True when nothing solid lies on the segment. */
  clear(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean { return this.free(ax, ay, az, bx, by, bz) && this.past(ax, ay, az, bx, by, bz); }
  private free(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const dx = bx - ax, dy = by - ay, dz = bz - az, { box, cells, stamp, nx, nz } = this, pass = ++this.pass;
    // Walk the grid cell by cell along the line, and stop at the first thing in the way.
    const ix = dx > 1e-9 ? 1 : dx < -1e-9 ? -1 : 0, iz = dz > 1e-9 ? 1 : dz < -1e-9 ? -1 : 0;
    let gx = Math.floor((ax - this.x0) / CELL), gz = Math.floor((az - this.z0) / CELL);
    let tx = ix ? (this.x0 + (gx + (ix > 0 ? 1 : 0)) * CELL - ax) / dx : Infinity, tz = iz ? (this.z0 + (gz + (iz > 0 ? 1 : 0)) * CELL - az) / dz : Infinity;
    const sx = ix ? CELL / Math.abs(dx) : 0, sz = iz ? CELL / Math.abs(dz) : 0, rx = 1 / (dx || 1e-30), ry = 1 / (dy || 1e-30), rz = 1 / (dz || 1e-30);
    for (;;) {
      if (gx >= 0 && gz >= 0 && gx < nx && gz < nz) {
        const cell = cells[gz * nx + gx];
        for (let k = 0; k < cell.length; k++) {
          const i = cell[k];
          if (stamp[i] === pass) continue;
          stamp[i] = pass;
          // Against the bounds first; most things fail here.
          const o = i * 6;
          let u = (box[o] - ax) * rx, v = (box[o + 3] - ax) * rx, lo = u < v ? u : v, hi = u < v ? v : u;
          u = (box[o + 1] - ay) * ry; v = (box[o + 4] - ay) * ry;
          if (u > v) { const w = u; u = v; v = w; }
          if (u > lo) lo = u; if (v < hi) hi = v;
          u = (box[o + 2] - az) * rz; v = (box[o + 5] - az) * rz;
          if (u > v) { const w = u; u = v; v = w; }
          if (u > lo) lo = u; if (v < hi) hi = v;
          if (lo > hi + 1e-6 || hi < -1e-6 || lo > 1 + 1e-6) continue;
          if (this.cuts(i, ax, ay, az, dx, dy, dz)) return false;
        }
      }
      if (tx < tz) { if (tx > 1) return true; gx += ix; tx += sx; } else { if (tz > 1) return true; gz += iz; tz += sz; }
    }
  }
  /** The segment runs into this brush from outside: the same rule as `sweep`. */
  private cuts(i: number, px: number, py: number, pz: number, dx: number, dy: number, dz: number): boolean {
    const pl = this.brushes[i].planes, len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    let enter = -Infinity, leave = Infinity, hit = false, outside = false;
    for (let q = 0; q < pl.length; q += 4) {
      const dist = pl[q] * px + pl[q + 1] * py + pl[q + 2] * pz - pl[q + 3], v = pl[q] * dx + pl[q + 1] * dy + pl[q + 2] * dz;
      if (dist > -TOUCH) outside = true;
      if (v < -1e-12) { const t = dist / -v; if (t > enter) { enter = t; hit = true; } }
      else if (v > 1e-12) { const t = dist / -v; if (t < leave) leave = t; }
      else if (dist > -TOUCH) return false;
    }
    return outside && hit && enter <= leave && enter * len >= -TOUCH * 4 && enter - (len > 0 ? SKIN / len : 0) <= 1;
  }
}

const inner = newTrace(), outer = newTrace();

export interface Level {
  brushes: Brush[];
  /** Points the grapple prefers. */
  anchors: [number, number, number][];
  /** Middles of the 40 m squares the place is made of. Nobody gets further out than the top of the rim around them. */
  area?: [number, number][];
  spawn: { x: number; y: number; z: number; yaw: number };
  dummies: { x: number; y: number; z: number; yaw: number }[];
  /** Lockers that repair, reload and hand out other guns. */
  resupply?: { x: number; y: number; z: number }[];
  /** Bodies without a head, waiting for one, and cameras a head can look through. */
  chassis?: { x: number; y: number; z: number; yaw: number }[];
  cameras?: { x: number; y: number; z: number; yaw: number }[];
  /** The open road: its seed and its trucks. The ground is streamed (see open.ts). */
  open?: { seed: number; trucks: number };
}
