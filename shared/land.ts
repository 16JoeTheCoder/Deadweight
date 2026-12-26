// The ground of the long road as a collider: chunks come and go, and each keeps coordinates of its own. Moving the frame
// only changes where they are looked up.
import { Collider, MOVER, SKIN, TOUCH, newTrace, type Mat, type Trace } from './collide.ts';
import { CHUNK } from './frame.ts';
import { CELL, COLS, HALF, ROWS, Surface, type Chunk } from './gen/highway.ts';

interface Tile { chunk: Chunk; col: Collider | null; x: number; z: number; /** How far its boxes reach beyond its own edges. */ over: number }
const N = COLS + 1;
const MATS: Record<number, Mat> = { [Surface.ROAD]: 'concrete', [Surface.GRAVEL]: 'rubble', [Surface.SAND]: 'sand', [Surface.MUD]: 'mud', [Surface.ROCK]: 'rubble' };
/** `Trace.brush` for the ground, and how boxes of several chunks share the numbers below it. */
export const GROUND = 1 << 24;
const MANY = 1 << 14;

export class Land extends Collider {
  /** The chunk the origin of the frame is at. */
  originX = 0; originZ = 0;
  /** In order of their index. */
  readonly tiles: Tile[] = [];
  private readonly one = newTrace();
  constructor() { super([]); }

  add(chunk: Chunk): void {
    if (this.tiles.some((t) => t.chunk.index === chunk.index)) return;
    let over = 0;
    for (const b of chunk.brushes) over = Math.max(over, -b.min[2], b.max[2] - CHUNK);
    this.tiles.push({ chunk, col: chunk.brushes.length ? new Collider(chunk.brushes) : null, over, ...this.where(chunk) });
    this.tiles.sort((a, b) => a.chunk.index - b.chunk.index);
  }
  drop(index: number): void { const i = this.tiles.findIndex((t) => t.chunk.index === index); if (i >= 0) this.tiles.splice(i, 1); }
  has(index: number): boolean { return this.tiles.some((t) => t.chunk.index === index); }
  origin(x: number, z: number): void { this.originX = x; this.originZ = z; for (const t of this.tiles) Object.assign(t, this.where(t.chunk)); }
  private where(c: Chunk): { x: number; z: number } { return { x: (c.cx - this.originX) * CHUNK, z: (c.index - this.originZ) * CHUNK }; }

  private tile(z: number): Tile | null {
    const { tiles } = this;
    if (!tiles.length) return null;
    const i = Math.floor(z / CHUNK) + this.originZ - tiles[0].chunk.index;
    // Chunks are without gaps, so the place in the list follows from the index.
    return tiles[i] ?? null;
  }
  /** Height of the bare ground, or -Infinity where there is none. */
  height(x: number, z: number): number {
    const t = this.tile(z);
    if (!t) return -Infinity;
    const u = Math.max(0, Math.min(COLS - 1e-9, (x - t.x + HALF) / CELL)), v = Math.max(0, Math.min(ROWS, (z - t.z) / CELL));
    const i = Math.floor(u), j = Math.min(ROWS - 1, Math.floor(v)), a = u - i, b = v - j, g = t.chunk.ground, o = j * N + i;
    return a >= b ? g[o] + (g[o + 1] - g[o]) * a + (g[o + N + 1] - g[o + 1]) * b : g[o] + (g[o + N + 1] - g[o + N]) * a + (g[o + N] - g[o]) * b;
  }
  surface(x: number, z: number): number {
    const t = this.tile(z);
    if (!t) return Surface.SAND;
    const i = Math.max(0, Math.min(COLS - 1, Math.floor((x - t.x + HALF) / CELL))), j = Math.max(0, Math.min(ROWS - 1, Math.floor((z - t.z) / CELL)));
    return t.chunk.kind[j * COLS + i];
  }
  /** Slope at a point, written into the trace: the triangle it stands on. */
  private lean(x: number, z: number, out: Trace): void {
    const t = this.tile(z);
    let gx = 0, gz = 0;
    if (t) {
      const u = Math.max(0, Math.min(COLS - 1e-9, (x - t.x + HALF) / CELL)), v = Math.max(0, Math.min(ROWS, (z - t.z) / CELL)), i = Math.floor(u), j = Math.min(ROWS - 1, Math.floor(v)), g = t.chunk.ground, o = j * N + i;
      if (u - i >= v - j) { gx = g[o + 1] - g[o]; gz = g[o + N + 1] - g[o + 1]; } else { gx = g[o + N + 1] - g[o + N]; gz = g[o + N] - g[o]; }
    }
    const n = 1 / Math.sqrt(gx * gx + gz * gz + CELL * CELL);
    out.nx = -gx * n; out.ny = CELL * n; out.nz = -gz * n;
  }

  /** The first place the lowest point of the shape goes under the ground, or 2. Its slope goes into `out`. */
  private sunk = false;
  private dig(px: number, py: number, pz: number, dx: number, dy: number, dz: number, out: Trace): number {
    // Lines of the grid and of its diagonals cut the path into pieces over one triangle each, so between them all is straight.
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    let t = 0, g = py - this.height(px, pz);
    // Resting on the ground counts as above it; from further down there is no way but up.
    const floor = Math.min(0, g) - 1e-6;
    if (g < -TOUCH) { this.sunk = true; this.lean(px, pz, out); return out.nx * dx + out.ny * dy + out.nz * dz < 0 ? 0 : 2; }
    if (dx === 0 && dz === 0) { if (dy >= 0 || g + dy >= floor) return 2; this.lean(px, pz, out); return Math.max(0, g) / -dy; }
    // Above the highest ground on the way: nothing to look for.
    const a = this.tile(pz), b = this.tile(pz + dz), top = Math.max(a?.chunk.high ?? -Infinity, b?.chunk.high ?? -Infinity);
    if (Math.abs(dz) <= CHUNK && Math.min(py, py + dy) > top) return 2;
    const ix = dx > 0 ? 1 : -1, iz = dz > 0 ? 1 : -1, dd = dx - dz, id = dd > 0 ? 1 : -1;
    let u = Math.floor(px / CELL) + (dx > 0 ? 1 : 0), v = Math.floor(pz / CELL) + (dz > 0 ? 1 : 0), w = Math.floor((px - pz) / CELL) + (dd > 0 ? 1 : 0);
    let tx = dx ? (u * CELL - px) / dx : Infinity, tz = dz ? (v * CELL - pz) / dz : Infinity, td = Math.abs(dd) > 1e-9 ? (w * CELL - px + pz) / dd : Infinity;
    for (let n = 0; n < 400; n++) {
      let next = Math.min(tx, tz, td);
      if (next === tx) tx = ((u += ix) * CELL - px) / dx; else if (next === tz) tz = ((v += iz) * CELL - pz) / dz; else td = ((w += id) * CELL - px + pz) / dd;
      if (next <= t) continue;
      next = Math.min(1, next);
      const h = py + dy * next - this.height(px + dx * next, pz + dz * next);
      if (h < floor) {
        const mid = (t + next) / 2;
        this.lean(px + dx * mid, pz + dz * mid, out);
        return g <= 0 ? t : t + (next - t) * (g / (g - h));
      }
      t = next; g = h;
      if (t >= 1 || len === 0) return 2;
    }
    return 2;
  }

  override sweep(px: number, py: number, pz: number, dx: number, dy: number, dz: number, r: number, hh: number, out: Trace): Trace {
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz), back = len > 0 ? SKIN / len : 0;
    this.sunk = false;
    const t = this.dig(px, py - r - hh, pz, dx, dy, dz, out);
    out.stuck = this.sunk;
    if (t <= 1 + back) { out.t = Math.min(1, Math.max(0, t - back)); out.brush = GROUND; } else { out.t = 1; out.brush = -1; }
    const lo = Math.min(pz, pz + dz) - r, hi = Math.max(pz, pz + dz) + r, { one } = this;
    for (let k = 0; k < this.tiles.length; k++) {
      const c = this.tiles[k];
      if (!c.col || c.z - c.over > hi || c.z + CHUNK + c.over < lo) continue;
      c.col.sweep(px - c.x, py, pz - c.z, dx, dy, dz, r, hh, one);
      if (one.stuck) out.stuck = true;
      if (one.brush >= 0 && (out.brush < 0 || one.t < out.t)) { out.t = one.t; out.nx = one.nx; out.ny = one.ny; out.nz = one.nz; out.brush = (c.chunk.index % 1000) * MANY + one.brush; }
    }
    if (this.movers.length) this.moving(px, py, pz, dx, dy, dz, r, hh, out);
    return out;
  }
  private readonly dug = newTrace();
  override clear(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    if (this.dig(ax, ay, az, bx - ax, by - ay, bz - az, this.dug) <= 1) return false;
    const lo = Math.min(az, bz), hi = Math.max(az, bz);
    for (const c of this.tiles) if (c.col && c.z - c.over <= hi && c.z + CHUNK + c.over >= lo && !c.col.clear(ax - c.x, ay, az - c.z, bx - c.x, by, bz - c.z)) return false;
    return this.past(ax, ay, az, bx, by, bz);
  }
  override unstick(p: { x: number; y: number; z: number }, r: number, hh: number): void {
    const h = this.height(p.x, p.z) + r + hh;
    if (p.y < h) p.y = h + SKIN;
    for (const c of this.tiles) {
      if (!c.col || c.z - c.over > p.z + r || c.z + CHUNK + c.over < p.z - r) continue;
      p.x -= c.x; p.z -= c.z; c.col.unstick(p, r, hh); p.x += c.x; p.z += c.z;
    }
    if (this.movers.length) this.shove(p, r, hh);
  }
  override mat(brush: number, x: number, z: number): Mat {
    if (brush >= MOVER) return 'metal';
    if (brush === GROUND) return MATS[this.surface(x, z)];
    for (const t of this.tiles) if (t.chunk.index % 1000 === Math.floor(brush / MANY)) return t.chunk.brushes[brush % MANY]?.mat ?? 'sand';
    return 'sand';
  }
}
