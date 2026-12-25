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

const CELL = 4;
const SKIN = 0.001;
/** Overlaps shallower than this count as resting contact, not as being inside. */
const TOUCH = 0.0005;

export class Collider {
  readonly brushes: Brush[];
  private readonly cells: Int32Array[] = [];
  private readonly x0: number;
  private readonly z0: number;
  private readonly nx: number;
  private readonly nz: number;
  private readonly stamp: Int32Array;
  private pass = 0;

  constructor(brushes: Brush[]) {
    this.brushes = brushes;
    this.stamp = new Int32Array(brushes.length);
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
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const cell = this.cells[cz * this.nx + cx];
        for (let k = 0; k < cell.length; k++) {
          const i = cell[k];
          if (this.stamp[i] === pass) continue;
          this.stamp[i] = pass;
          const b = this.brushes[i];
          if (b.min[0] > hx || b.max[0] < lx || b.min[1] > hy || b.max[1] < ly || b.min[2] > hz || b.max[2] < lz) continue;
          const pl = b.planes;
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
    return out;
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
  }

  /** True when nothing solid lies on the segment. */
  clear(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    return this.sweep(ax, ay, az, bx - ax, by - ay, bz - az, 0, 0, clearTrace).brush < 0;
  }
}
const clearTrace = newTrace();

export interface Level {
  brushes: Brush[];
  /** Points the grapple prefers. */
  anchors: [number, number, number][];
  spawn: { x: number; y: number; z: number; yaw: number };
  dummies: { x: number; y: number; z: number; yaw: number }[];
  /** Lockers that repair, reload and hand out other guns. */
  resupply?: { x: number; y: number; z: number }[];
}
