// Proof that a leg can be played on foot: a walker with the player's size floods a half-metre grid.
import { Collider, newTrace, type Trace } from '../collide.ts';
import { MOVE } from '../tuning.ts';

const R = MOVE.radius, H = MOVE.standHeight, HH = H / 2 - R, MID = H / 2, CELL = 0.5, UP = MOVE.stepHeight, DOWN = 0.45;
type P = { x: number; y: number; z: number };

/** Solid floor within 30 cm under the point, and room to stand. */
export function canStand(c: Collider, p: P): boolean {
  const t = newTrace(), top = 0.31;
  c.sweep(p.x, p.y + MID + top, p.z, 0, -0.65, 0, R, HH, t);
  if (t.stuck || t.brush < 0 || t.ny < 0.7) return false;
  const y = top - t.t * 0.65;
  return Math.abs(y) < 0.3;
}

export class Walker {
  private readonly c: Collider;
  private readonly seen = new Set<number>();
  /** Nodes reached but not walked on from: x, y, z. */
  private open: number[] = [];
  readonly reached: number[] = [];
  steps = 0;
  private readonly tr: Trace = newTrace();

  constructor(c: Collider, from: P) {
    this.c = c;
    const x = Math.round(from.x / CELL) * CELL, z = Math.round(from.z / CELL) * CELL;
    const y = this.floor(x, from.y + 0.3, z, 0.8);
    if (y !== null) this.push(x, y, z);
  }
  private push(x: number, y: number, z: number): void {
    const key = Math.round(x / CELL) + 400 + (Math.round(z / CELL) + 400) * 1000 + Math.floor((y + 8) / 1.5) * 1000000;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.open.push(x, y, z);
    this.reached.push(x, y, z);
  }
  /** Height of the floor under a walker whose feet are at y, looking `down` metres. */
  private floor(x: number, y: number, z: number, down: number): number | null {
    const t = this.c.sweep(x, y + MID, z, 0, -down, 0, R, HH, this.tr);
    return t.stuck || t.brush < 0 || t.ny < 0.7 ? null : y - t.t * down;
  }
  /** One short move with a step up or down; returns the new height. */
  private step(x: number, y: number, z: number, dx: number, dz: number): number | null {
    const { c, tr } = this;
    let lift = 0.02;
    c.sweep(x, y + MID + lift, z, dx, 0, dz, R, HH, tr);
    if (tr.stuck) return null;
    if (tr.brush >= 0) {
      // A slope needs less headroom than a step.
      for (lift of [0.12, UP]) {
        c.sweep(x, y + MID + lift, z, dx, 0, dz, R, HH, tr);
        if (tr.brush < 0 && !tr.stuck) break;
      }
      if (tr.brush >= 0 || tr.stuck) return null;
    }
    return this.floor(x + dx, y + lift, z + dz, lift + DOWN);
  }
  private walk(x: number, y: number, z: number, dx: number, dz: number): void {
    // Level and clear in one go; stairs and slopes a quarter at a time.
    const { c, tr } = this;
    c.sweep(x, y + MID + 0.02, z, dx, 0, dz, R, HH, tr);
    if (tr.stuck) return;
    let f = tr.brush < 0 ? this.floor(x + dx, y + 0.02, z + dz, 0.1) : null;
    if (f === null) {
      f = y;
      for (let i = 0; i < 4 && f !== null; i++) f = this.step(x + (dx * i) / 4, f, z + (dz * i) / 4, dx / 4, dz / 4);
    }
    if (f !== null) this.push(x + dx, f, z + dz);
  }
  /** Walk on until a point is reached, nearest places first. With no goal, walk everywhere. */
  reach(goal: P | null, limit = 400000): boolean {
    const near = (x: number, y: number, z: number) => goal !== null && Math.abs(x - goal.x) <= 0.76 && Math.abs(z - goal.z) <= 0.76 && Math.abs(y - goal.y) < 0.7;
    for (let i = 0; i < this.reached.length; i += 3) if (near(this.reached[i], this.reached[i + 1], this.reached[i + 2])) return true;
    // Buckets by distance to the goal, one per metre: a cheap priority queue.
    const gx = goal?.x ?? 0, gz = goal?.z ?? 0, gy = goal?.y ?? 0, buckets: number[][] = [];
    const file = (x: number, y: number, z: number) => { const d = Math.floor(Math.abs(x - gx) + Math.abs(z - gz) + Math.abs(y - gy) * 2); (buckets[d] ??= []).push(x, y, z); if (d < low) low = d; };
    let low = 0, found = false;
    const pour = () => { for (let i = 0; i < this.open.length; i += 3) file(this.open[i], this.open[i + 1], this.open[i + 2]); this.open = []; };
    pour();
    low = 0;
    while (!found && low < buckets.length) {
      const b = buckets[low];
      if (!b?.length) { low++; continue; }
      const z = b.pop()!, y = b.pop()!, x = b.pop()!;
      if (++this.steps > limit) { this.open.push(x, y, z); break; }
      this.walk(x, y, z, CELL, 0); this.walk(x, y, z, -CELL, 0); this.walk(x, y, z, 0, CELL); this.walk(x, y, z, 0, -CELL);
      for (let i = 0; i < this.open.length; i += 3) found ||= near(this.open[i], this.open[i + 1], this.open[i + 2]);
      pour();
    }
    // Whatever is left waits for the next goal.
    for (const b of buckets) if (b) for (const v of b) this.open.push(v);
    return found;
  }
}
