// The open road as a running place: ground that comes and goes around the crew, their trucks, the trip director, and the frame that follows them.
import type { Level } from './collide.ts';
import { CHUNK, REBASE } from './frame.ts';
import { legStartM, type TripLength } from './gen/network.ts';
import { Land } from './land.ts';
import { DeadRoad } from './dead-road.ts';
import { LongHaul } from './long-haul.ts';
import { Mechanics } from './mechanics.ts';
import { OpenTrip, trucksFor } from './open-trip.ts';
import { Pods } from './pods.ts';
import { RoadPhase, type OpenCheckpoint } from './road-types.ts';
import { Tally } from './tally.ts';
import { Stream } from './stream.ts';
import { Ultimates } from './ultimates.ts';
import { starter } from './upgrades.ts';
import { Workshop } from './workshop.ts';
import { Move } from './contracts.ts';
import type { Player, World } from './world.ts';
import type { Vehicle } from './fleet.ts';
import { T } from './truck.ts';

/** One road, how many trucks start on it, trip length, and optional Dead Road / Long Haul / checkpoint flags. */
export interface OpenSpec {
  seed: number;
  trucks: number;
  length?: TripLength;
  /** Spawn crew bots & road threats (defaults to true in matches; tests can set false for pure physics). */
  trip?: boolean;
  /** Slice 9: Dead Road mode (zombies, horde piles, set pieces & abominations instead of raiders). */
  dead?: boolean;
  /** Slice 10: Endless Long Haul mode (8 regions, 34 encounters, The Giant, scored by distance). */
  haul?: boolean;
  /** Optional saved checkpoint to resume from (Save v6). */
  checkpoint?: OpenCheckpoint;
  /** Slice 12: blueprint bitmasks from all squad players (widens garage/crate pool; never equips the bare starting truck). */
  blueprints?: number[];
  /** Slice 12: optional starting leg checkpoint (0 = fresh start; > 0 adds starter pack scrap + 2 common crates, truck stays bare). */
  startLeg?: number;
  /** Slice 12: weekly road disables saves. */
  weekly?: boolean;
}
/** Where the first truck stands, metres down the road; the next ones stand behind it. */
export const START = 40, APART = 12;
/** On foot this far (m) from every truck, nobody walks back. */
const STRAY = 260;
export { trucksFor };
/** A level with nothing in it: the ground is streamed. */
export function openLevel(spec: OpenSpec): Level {
  return { brushes: [], anchors: [], dummies: [], spawn: { x: -2.6, y: 0.3, z: START, yaw: 0 }, open: spec };
}

export class Open {
  readonly land: Land;
  readonly stream: Stream;
  readonly trip: OpenTrip | null;
  readonly dead: DeadRoad | null;
  readonly haul: LongHaul | null;
  private readonly w: World;
  constructor(w: World, land: Land, spec: OpenSpec) {
    this.w = w; this.land = land;
    const length: TripLength = spec.haul ? 'haul' : spec.length ?? 'short';
    this.stream = new Stream(spec.seed, land, 2, 2, length, spec.haul);
    const startLeg = !spec.checkpoint && spec.startLeg && spec.startLeg > 0 ? spec.startLeg : 0;
    const startZ = spec.checkpoint ? Math.max(START, spec.checkpoint.distance) : startLeg > 0 ? Math.max(START, legStartM(startLeg, length)) : START;
    if (spec.checkpoint || startLeg > 0) {
      const cx = Math.round(this.stream.road.x(startZ) / CHUNK), cz = Math.floor(startZ / CHUNK);
      w.originX = cx; w.originZ = cz; land.origin(cx, cz);
    }
    this.stream.step(startZ - w.originZ * CHUNK - 40, startZ - w.originZ * CHUNK + 40);
    w.edge = 1e9; w.depth = -400; w.freeGuns = false;
    const count = Math.max(1, Math.min(2, spec.trucks || 1));
    const friendlyIds = this.friendly;
    for (let i = 0; i < count; i++) {
      const z = startZ - i * APART, x = this.stream.road.x(z);
      const lx = x - w.originX * CHUNK, lz = z - w.originZ * CHUNK;
      const v = w.fleet.add(lx, land.height(lx, lz) + 0.05, lz, Math.atan2(this.stream.road.slope(z), 1), i);
      friendlyIds.push(v.id);
    }
    if (spec.trip || spec.dead || spec.haul) {
      w.ultimates ??= new Ultimates(w, spec.seed);
      w.mechanics ??= new Mechanics(w, spec.seed);
    }
    if (spec.haul) {
      this.trip = null; this.dead = null;
      this.haul = new LongHaul(w, land, this.stream.road, friendlyIds, spec.checkpoint, spec.trip !== false, spec.weekly);
    } else if (spec.dead) {
      this.trip = null; this.haul = null;
      this.dead = new DeadRoad(w, land, this.stream.road, length, friendlyIds, { bots: spec.trip !== false, checkpoint: spec.checkpoint, weekly: spec.weekly });
    } else {
      this.dead = null; this.haul = null;
      this.trip = spec.trip ? new OpenTrip(w, land, this.stream.road, length, friendlyIds, { checkpoint: spec.checkpoint, weekly: spec.weekly }) : null;
    }
    const purse = this.trip ?? this.dead ?? this.haul;
    if (purse) {
      w.tally = new Tally(w);
      w.pods = new Pods(w, friendlyIds, purse, (x, z) => land.height(x, z), spec.seed);
      const ws = w.workshop = new Workshop(w, friendlyIds, purse, (x, z) => land.height(x, z), spec.seed);
      ws.seen = [...(spec.blueprints ?? [])];
      if (!spec.checkpoint) {
        // Every new run starts with a bare truck regardless of blueprints.
        for (const id of friendlyIds) { const v = w.fleet.list[id]; if (v) { v.kit.fill(0); ws.fit(v); } }
        if (startLeg > 0) {
          const pack = starter(startLeg, spec.seed);
          purse.scrap += pack.scrap;
          const v0 = w.fleet.list[friendlyIds[0]];
          const bx = v0 ? v0.s[T.X] : 0, bz = v0 ? v0.s[T.Z] : 0;
          pack.parts.forEach((up, i) => ws.drop(up, bx + 2.4 + i * 1.4, bz - 2));
        }
      }
    }
  }
  private told = false;
  private readonly gone = new Set<number>();
  private readonly friendly: number[] = [];
  /** A new body stands beside the truck, never back at the start of the road; if the truck is driving, in it. */
  private comeBack(): void {
    const { w } = this;
    let v: Vehicle | null = null;
    for (const q of w.fleet.list) if (q.live && !q.s[T.DEAD] && this.friendly.includes(q.id) && (!v || q.s[T.Z] > v.s[T.Z])) v = q;
    if (!v) return;
    for (const p of w.players) {
      if (p.team !== 0) continue;
      if (!p.s.alive) this.gone.add(p.id);
      else if (this.gone.delete(p.id) && !p.s.seat && Math.hypot(v.s[T.VX], v.s[T.VZ]) > 3) { const k = v.seats.findIndex((s) => s < 0); if (k >= 0) w.fleet.enter(p, v, k); }
      if (p.s.alive && !p.s.seat && p.s.move !== Move.CARRIED && w.tick % 30 === p.id % 30) this.fetch(p);
      const side = p.id & 1 ? 2.6 : -2.6, back = (p.id % 3) * 1.3;
      p.spawn.x = v.s[T.X] + v.axes[0] * side - v.axes[6] * back; p.spawn.z = v.s[T.Z] + v.axes[2] * side - v.axes[8] * back;
      p.spawn.y = this.land.height(p.spawn.x, p.spawn.z) + 0.1; p.spawn.yaw = Math.atan2(v.axes[6], v.axes[8]);
    }
  }
  /** Whoever is on foot too far from every truck to walk back, and off the edge of the land soon, is put in the nearest or beside it. */
  private fetch(p: Player): void {
    const { w } = this, s = p.s;
    let v: Vehicle | null = null, d = STRAY;
    for (const q of w.fleet.list) if (q.live && !q.s[T.DEAD] && this.friendly.includes(q.id)) { const l = Math.hypot(q.s[T.X] - s.x, q.s[T.Z] - s.z); if (l < STRAY) return; if (!v || l < d) { v = q; d = l; } }
    if (!v) return;
    const k = v.seats.findIndex((o) => o < 0);
    if (k >= 0) { w.fleet.enter(p, v, k); return; }
    const side = p.id & 1 ? 2.6 : -2.6;
    s.x = Math.fround(v.s[T.X] + v.axes[0] * side); s.z = Math.fround(v.s[T.Z] + v.axes[2] * side); s.y = Math.fround(this.land.height(s.x, s.z) + 0.1);
    s.vx = s.vy = s.vz = 0;
  }
  /** Before the world's own tick. */
  tick(): void {
    const { w, land } = this;
    let lo = Infinity, hi = -Infinity, x = 0, z = 0, n = 0;
    const at = (pz: number): void => { lo = Math.min(lo, pz); hi = Math.max(hi, pz); };
    for (const p of w.players) if (p.s.alive) { at(p.s.z); if (p.team === 0) { x += p.s.x; z += p.s.z; n++; } }
    for (const v of w.fleet.list) if (v.live && this.near(v)) at(v.s[T.Z]);
    if (lo <= hi) {
      this.stream.step(lo, hi);
      if (n && (Math.abs(z / n) > REBASE || Math.abs(x / n) > REBASE)) {
        w.shift(w.originX + Math.round(x / n / CHUNK), w.originZ + Math.round(z / n / CHUNK));
        land.origin(w.originX, w.originZ);
      }
    }
    this.comeBack();
    this.trip?.tick();
    this.dead?.tick();
    this.haul?.tick();
    const { tally } = w, view = (this.trip ?? this.dead ?? this.haul)?.view;
    if (tally && view && !this.told) { tally.tick(); if (view.phase >= RoadPhase.WON) { this.told = true; tally.tell(); } }
  }
  /** Somebody joining becomes one of the crew (their own machine again if it is still about); whoever leaves is carried on by a machine. */
  take(own: Player | null = null): Player | undefined { return this.trip ? this.trip.take(own) : (this.dead ?? this.haul)?.crew.take(own); }
  give(p: Player): void { if (this.trip) this.trip.give(p); else (this.dead ?? this.haul)?.crew.give(p); }
  /** Trucks left far behind are not waited for. */
  private near(v: Vehicle): boolean { return this.w.players.some((p: Player) => p.s.alive === 1 && Math.abs(p.s.z - v.s[T.Z]) < CHUNK * 2); }
}
