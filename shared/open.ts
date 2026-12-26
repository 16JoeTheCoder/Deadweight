// The open road as a running place: ground that comes and goes around the crew, their trucks, and the frame that follows them.
import type { Level } from './collide.ts';
import { CHUNK, REBASE } from './frame.ts';
import { Land } from './land.ts';
import { Stream } from './stream.ts';
import type { Player, World } from './world.ts';
import type { Vehicle } from './fleet.ts';
import { T } from './truck.ts';

/** One road, and how many trucks start on it. */
export interface OpenSpec { seed: number; trucks: number }
/** Where the first truck stands, metres down the road; the next ones stand behind it. */
export const START = 40, APART = 11;
/** A level with nothing in it: the ground is streamed. */
export function openLevel(spec: OpenSpec): Level {
  return { brushes: [], anchors: [], dummies: [], spawn: { x: -2.6, y: 0.3, z: START, yaw: 0 }, open: spec };
}

export class Open {
  readonly land: Land;
  readonly stream: Stream;
  private readonly w: World;
  constructor(w: World, land: Land, spec: OpenSpec) {
    this.w = w; this.land = land;
    this.stream = new Stream(spec.seed, land);
    this.stream.step(0, START);
    w.edge = 1e9; w.depth = -400; w.freeGuns = false;
    for (let i = 0; i < spec.trucks; i++) { const z = START - i * APART, x = this.stream.road.x(z); w.fleet.add(x, land.height(x, z) + 0.05, z, Math.atan2(this.stream.road.slope(z), 1)); }
  }
  /** Before the world's own tick. */
  tick(): void {
    const { w, land } = this;
    let lo = Infinity, hi = -Infinity, x = 0, z = 0, n = 0;
    const at = (pz: number): void => { lo = Math.min(lo, pz); hi = Math.max(hi, pz); };
    for (const p of w.players) if (p.s.alive) { at(p.s.z); if (p.team === 0) { x += p.s.x; z += p.s.z; n++; } }
    for (const v of w.fleet.list) if (v.live && this.near(v)) at(v.s[T.Z]);
    if (lo > hi) return;
    this.stream.step(lo, hi);
    if (n && (Math.abs(z / n) > REBASE || Math.abs(x / n) > REBASE)) { w.shift(w.originX + Math.round(x / n / CHUNK), w.originZ + Math.round(z / n / CHUNK)); land.origin(w.originX, w.originZ); }
  }
  /** Trucks left far behind are not waited for. */
  private near(v: Vehicle): boolean { return this.w.players.some((p: Player) => p.s.alive === 1 && Math.abs(p.s.z - v.s[T.Z]) < CHUNK * 2); }
}
