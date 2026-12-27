// The man-sling (a prototype behind ?sling=1): one of the crew lies down in the cradle on the tail, a second pulls the latch, and off they go backwards,
// high over whatever is chasing. The throw does the thrown nothing; what they come down on is another matter.
import { Btn, Ev, LimbBit, Move, Use, placeOf, useOf } from './contracts.ts';
import type { Vehicle } from './fleet.ts';
import { ZState, isAbom } from './horde.ts';
import type { PlayerState } from './player.ts';
import { DOCK_SEAT, MODEL_Y, MODEL_Z, Seat, TRUCK_SCALE, onTruck, type Ride } from './truck.ts';
import { DT } from './tuning.ts';
import { MOUNT_AT, Mount, Up, tierAt, upAt } from './upgrades.ts';
import { Rig } from './workshop.ts';
import type { Player, World } from './world.ts';

/** `Use.MEND` with this part, on a tap from a seat on the bed: pull the latch. */
export const LATCH = 19;
export const THROW = {
  /** Ticks from the latch to the throw: long enough for a slow line to have the word before it is seen to happen. */
  fuse: 20,
  /** Metres a second backwards and up, on top of the truck's own speed; what each better one adds. */
  back: 19, up: 12.5, better: 1.6,
  /** What one falls on: how near, what it does to a big one, to a small one, and to a giant. */
  reach: 1.5, big: 900, small: 260, giant: 1500,
} as const;
/** The cradle, from the tail mount in the model's own metres: how high it is, and how far in. */
const HIGH = 0.95, IN = 1.1;

export const hasSling = (kit: ArrayLike<number>): boolean => upAt(kit, Mount.TAIL) === Up.SLING;
/** Where the eyes of somebody in the cradle are: `rideOf` for that one place. */
export function layRide(s: ArrayLike<number>, a: ArrayLike<number>, r: Ride): void {
  const m = MOUNT_AT[Mount.TAIL];
  onTruck(s, a, 0, (m[1] + HIGH) * TRUCK_SCALE + MODEL_Y, (m[2] + IN) * TRUCK_SCALE + MODEL_Z, r);
}
/** Off the cradle and into the air. The server and the thrown one's own machine both do this, on the tick at which the thrower's truck is seen at the end of its fuse. */
export function throwOff(s: PlayerState, r: Ride, tier: number): void {
  const f = Math.fround, sin = Math.sin(r.yaw), cos = Math.cos(r.yaw), v = THROW.back + THROW.better * (tier - 1);
  s.seat = 0; s.move = Move.AIR; s.grounded = 0; s.height = 1.9; s.eye = 1.68; s.fall = 0; s.sinceJump = 0; s.coyote = 0; s.jumpBuf = 0;
  // The arm lets go upright over the tail.
  s.x = f(r.x - sin * 2.35); s.y = f(r.y + 0.65); s.z = f(r.z - cos * 2.35);
  s.vx = f(r.vx - sin * v); s.vy = f(THROW.up + THROW.better * 0.4 * (tier - 1)); s.vz = f(r.vz - cos * v);
}
/** Is it time, for somebody who sees the truck as it was at tick `seen`. */
export const flung = (seat: number, fling: number, seen: number): boolean => fling > 0 && placeOf(seat) === DOCK_SEAT && seen >= fling;

interface Flight { live: boolean; id: number; truck: number; t: number; x: number; y: number; z: number; hits: number; last: number }

export class ManSling {
  readonly flights: Flight[] = Array.from({ length: 6 }, () => ({ live: false, id: -1, truck: -1, t: 0, x: 0, y: 0, z: 0, hits: 0, last: -1 }));
  private readonly w: World;
  constructor(w: World) { this.w = w; }
  shift(dx: number, dz: number): void { for (const q of this.flights) { q.x += dx; q.z += dz; } }

  /** Who lies in it, or -1. */
  lies(v: Vehicle): number { return v.dockMount === Mount.TAIL ? v.docked : -1; }
  /** On foot at the tail: a tap lies down. */
  free(v: Vehicle, lx: number, lz: number): boolean { return hasSling(v.kit) && v.docked < 0 && lz < -2.5 * TRUCK_SCALE && Math.abs(lx) < 0.7 * TRUCK_SCALE; }
  /** From a seat on the bed: the latch, while somebody lies there. */
  offer(v: Vehicle, seat: number): number { return this.lies(v) >= 0 && !v.fling && seat >= Seat.GUNNER && seat <= Seat.REAR ? useOf(Use.MEND, LATCH) : 0; }
  pull(v: Vehicle, by: number): boolean {
    if (this.lies(v) < 0 || v.fling || !hasSling(v.kit)) return false;
    const { w } = this;
    v.fling = w.tick + THROW.fuse; v.changed = v.touched = v.moved = w.tick;
    this.told(v, by, 0);
    return true;
  }
  private told(v: Vehicle, by: number, value: number): void {
    const m = MOUNT_AT[Mount.TAIL];
    onTruck(v.s, v.axes, 0, m[1] * TRUCK_SCALE + MODEL_Y, m[2] * TRUCK_SCALE + MODEL_Z, at);
    this.w.event(Ev.RIG, by, v.id, Rig.SLUNG, value, at.x, at.y, at.z, 0, 0);
  }

  /** Before somebody's own step. `seen`: the tick they see the truck at. */
  before(p: Player, v: Vehicle, buttons: number, seen: number): void {
    if (this.lies(v) !== p.id) return;
    // With nobody else to do it, a machine on the bed pulls when the one in the cradle says so.
    if (!v.fling && buttons & Btn.FIRE && !(p.s.prev & Btn.FIRE)) for (let k = Seat.GUNNER; k <= Seat.REAR; k++) { const o = v.seats[k] >= 0 ? this.w.byId(v.seats[k]) : undefined; if (o?.brain) { this.pull(v, o.id); break; } }
    if (!flung(p.s.seat, v.fling, seen)) return;
    const r = this.w.ride();
    if (!r) return;
    this.w.fleet.leave(p, true, true);
    throwOff(p.s, r, tierAt(v.kit, Mount.TAIL));
    const q = this.flights.find((o) => !o.live) ?? this.flights[0];
    q.live = true; q.id = p.id; q.truck = v.id; q.t = 0; q.hits = 0; q.last = -1; q.x = p.s.x; q.y = p.s.y; q.z = p.s.z;
    this.told(v, p.id, 1);
    this.w.noise(p.s.x, p.s.y, p.s.z, 60, p.id);
  }

  tick(): void {
    const { w } = this;
    for (const v of w.fleet.list) if (v.live && v.fling && w.tick > v.fling + 90) v.fling = 0;
    for (const q of this.flights) {
      if (!q.live) continue;
      const p = w.byId(q.id);
      q.t += DT;
      if (!p || !p.s.alive || p.s.seat || p.s.move === Move.CARRIED || p.s.move === Move.HEAD || q.t > 5) { q.live = false; continue; }
      this.strike(q, p);
      q.x = p.s.x; q.y = p.s.y; q.z = p.s.z;
      if (p.s.grounded || p.s.rope) q.live = false;
    }
  }
  /** Whoever is in the way of a robot coming down. Their own way through the air is left alone, or their machine would have to be put right. */
  private strike(q: Flight, p: Player): void {
    const { w } = this, s = p.s, h = w.horde;
    if (!h || s.vy > 0) return;
    for (const z of h.list) {
      if (!z.live || q.hits >= 4 || z.slot === q.last) continue;
      const big = isAbom(z.kind), tall = big ? 3.2 : 1.9, d = Math.hypot(z.x - s.x, z.z - s.z);
      if (d > THROW.reach + (big ? 0.7 : 0) || s.y > z.y + tall || s.y < z.y - 1) continue;
      q.hits++; q.last = z.slot;
      if (big) { z.state = ZState.STAGGER; z.staggerT = Math.max(z.staggerT, 2.2); z.changed = w.tick; }
      h.blow(Math.atan2(s.vx, s.vz), 8);
      h.hurtZombie(z, big ? THROW.big : THROW.small, LimbBit.TORSO, p.id, big);
      this.landed(p, z.x, Math.max(z.y + 0.8, s.y), z.z);
    }
    if (!h.boss || q.hits) return;
    // A giant is hit like by a very big bullet, a body's length ahead of the feet.
    const k = 1 + 1.2 / Math.max(0.05, Math.hypot(s.x - q.x, s.y - q.y, s.z - q.z)), dx = (s.x - q.x) * k, dy = (s.y - q.y) * k, dz = (s.z - q.z) * k;
    if (h.struck(q.x, q.y + 0.6, q.z, dx, dy, dz, 0) <= 1) { q.hits = 9; h.takeHit(THROW.giant, p.id); this.landed(p, s.x, s.y, s.z); }
  }
  private landed(p: Player, x: number, y: number, z: number): void {
    this.w.event(Ev.RIG, p.id, 255, Rig.SLUNG, 2, x, y, z, 0, 0); this.w.noise(x, y, z, 70, p.id);
  }
}
const at = { x: 0, y: 0, z: 0 };
