// Magnet looting: scrap and ammunition lie beside the road, and whoever stands in the bed, on the roof or hangs on the tow rope pulls them into the truck in passing.
// The server alone decides. Both machines ask `canPull` and `inReach`, so what shines is what will come.
import { Btn, Ev, Move, placeOf, truckOf } from './contracts.ts';
import { newTrace } from './collide.ts';
import { CHUNK } from './frame.ts';
import type { Vehicle } from './fleet.ts';
import { Seat, T } from './truck.ts';
import { DT } from './tuning.ts';
import { Up, packUp } from './upgrades.ts';
import { Rig, type Crate, type Workshop } from './workshop.ts';
import type { Player, World } from './world.ts';

export const LOOT = 12;
export const Pull = { SCRAP: 0, AMMO: 1, PARTS: 2 } as const;
export const PULLING = {
  /** Metres, the cosine of the angle off the look, and the fastest truck, metres a second (60 km/h). */
  reach: 12, cone: Math.cos(Math.PI / 3), fast: 60 / 3.6,
  /** Ticks between two that let go of the ground; seconds one flies, and more for each metre. */
  beat: 9, fly: 0.3, far: 0.045,
  /** One place in so many metres of road may have something; how many of those have. */
  every: 45, some: 0.6,
  /** What it is worth: scrap, rounds for the bed gun. */
  scrap: 2, ammo: 40,
};
/** Loose on the ground, or on its way to `by` since `t` seconds; `dx..dz`: from the hands to where it lay. */
export interface Loot { live: boolean; kind: number; x: number; y: number; z: number; by: number; t: number; dx: number; dy: number; dz: number; changed: number }
export const newLoot = (): Loot => ({ live: false, kind: 0, x: 0, y: 0, z: 0, by: -1, t: 0, dx: 0, dy: 0, dz: 0, changed: -999 });

/** Who may pull: anybody with hands free in the bed or on the roof, or on the tow rope (`rwho` of -2 and below names the truck). The two in the cab have the shock cage on that key. */
export function canPull(s: { seat: number; rwho: number; alive: number }): boolean {
  if (!s.alive) return false;
  const p = placeOf(s.seat);
  return s.seat ? p > Seat.PASSENGER && p <= Seat.ROOF : s.rwho <= -2;
}
/** The truck it goes into, or -1. */
export const pullsFor = (s: { seat: number; rwho: number }): number => (s.seat ? truckOf(s.seat) : s.rwho <= -2 ? -2 - s.rwho : -1);
/** Near enough, and within the angle of the look. */
export function inReach(ex: number, ey: number, ez: number, yaw: number, pitch: number, x: number, y: number, z: number): boolean {
  const dx = x - ex, dy = y - ey, dz = z - ez, d2 = dx * dx + dy * dy + dz * dz, c = Math.cos(pitch);
  return d2 < PULLING.reach * PULLING.reach && dx * Math.sin(yaw) * c - dy * Math.sin(pitch) + dz * Math.cos(yaw) * c > PULLING.cone * Math.sqrt(d2);
}
/** Seconds the way takes from so far off. */
export const flight = (q: { dx: number; dy: number; dz: number }): number => PULLING.fly + PULLING.far * Math.sqrt(q.dx * q.dx + q.dy * q.dy + q.dz * q.dz);
/** Where one on its way is, seen from the hands: it lifts off slowly and snaps in. */
export function along(q: Loot, hx: number, hy: number, hz: number): void {
  const u = Math.min(1, q.t / flight(q)), k = 1 - u * u;
  q.x = hx + q.dx * k; q.z = hz + q.dz * k; q.y = hy + q.dy * k + 1.2 * u * (1 - u);
}

const hash = (a: number, b: number): number => { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
const tr = newTrace();

export class MagnetLoot {
  readonly list: Loot[] = Array.from({ length: LOOT }, newLoot);
  /** The middle of the road at so many metres from its start, in metres from the start too; without one nothing lies about. */
  road: ((z: number) => number) | null = null;
  /** The last place of the road looked at. */
  private laid = -1;
  private readonly w: World; private readonly ws: Workshop; private readonly purse: { scrap: number }; private readonly ground: (x: number, z: number) => number; private readonly seed: number;
  constructor(w: World, ws: Workshop, purse: { scrap: number }, ground: (x: number, z: number) => number, seed: number) { this.w = w; this.ws = ws; this.purse = purse; this.ground = ground; this.seed = seed ^ 0x4c4f4f54; }
  shift(dx: number, dz: number): void { for (const q of this.list) { q.x += dx; q.z += dz; } }
  reset(): void { for (const q of this.list) q.live = false; this.laid = -1; }

  /** Something on the ground there. The oldest nobody took makes room only for what `must` lie. */
  drop(kind: number, x: number, z: number, must = false): boolean {
    let c: Loot | null = null;
    for (const q of this.list) if (!q.live) { c = q; break; }
    if (!c && must) for (const q of this.list) if (q.by < 0 && (!c || q.changed < c.changed)) c = q;
    if (!c) return false;
    c.live = true; c.kind = kind; c.x = x; c.z = z; c.y = this.ground(x, z) + 0.06; c.by = -1; c.t = 0; c.changed = this.w.tick;
    return true;
  }
  /** A raider's truck broke up, or a big one fell: a few pieces around it. */
  burst(x: number, z: number, n: number): void { for (let i = 0; i < n; i++) { const a = hash(this.w.tick, i) * 6.283, r = 1.6 + 0.7 * i; this.drop(i === 1 ? Pull.AMMO : Pull.SCRAP, x + Math.cos(a) * r, z + Math.sin(a) * r, true); } }

  tick(): void {
    const { w } = this;
    if (w.tick % 30 === 0) this.lay();
    for (const p of w.players) {
      if (!(p.s.prev & Btn.MAGNET) || (w.tick + p.id * 3) % PULLING.beat || !canPull(p.s)) continue;
      const v = w.fleet.list[pullsFor(p.s)];
      if (v?.live && !v.s[T.DEAD] && Math.hypot(v.s[T.VX], v.s[T.VZ]) <= PULLING.fast) this.pull(p, v);
    }
    for (const q of this.list) {
      if (!q.live || q.by < 0) continue;
      const p = w.byId(q.by), v = p ? w.fleet.list[pullsFor(p.s)] : undefined;
      // Let go, or gone from the truck: it falls where it is.
      if (!p || !canPull(p.s) || !v?.live) { q.by = -1; q.y = this.ground(q.x, q.z) + 0.06; q.changed = w.tick; continue; }
      q.t += DT;
      along(q, p.s.x, p.s.y + p.s.eye * 0.75, p.s.z);
      if (q.t < flight(q)) continue;
      q.live = false; q.changed = w.tick;
      if (q.kind === Pull.AMMO) w.fleet.feed(v, PULLING.ammo); else this.purse.scrap += PULLING.scrap;
      w.event(Ev.RIG, p.id, v.id, Rig.PULLED, q.kind, q.x, q.y, q.z, 0, 0);
    }
  }

  /** The nearest thing that can come: loot, or a crate of engine parts for free hands aboard. */
  private pull(p: Player, v: Vehicle): void {
    const { w } = this, { s } = p, ey = s.y + s.eye, hands = this.hands(p, v);
    let best: Loot | null = null, crate: Crate | null = null, d = Infinity;
    for (const q of this.list) {
      if (!q.live || q.by >= 0 || !inReach(s.x, ey, s.z, s.yaw, s.pitch, q.x, q.y, q.z)) continue;
      const l = (q.x - s.x) ** 2 + (q.z - s.z) ** 2;
      if (l < d) { d = l; best = q; }
    }
    if (hands) for (const c of this.ws.crates) {
      if (!c.live || c.by >= 0 || c.price || (c.up & 63) !== Up.PARTS || !inReach(s.x, ey, s.z, s.yaw, s.pitch, c.x, c.y, c.z)) continue;
      const l = (c.x - s.x) ** 2 + (c.z - s.z) ** 2;
      if (l < d) { d = l; crate = c; }
    }
    if (crate) { this.ws.hand(crate, hands!); w.event(Ev.RIG, p.id, v.id, Rig.PULLED, Pull.PARTS, crate.x, crate.y, crate.z, 0, 0); return; }
    if (!best) return;
    best.by = p.id; best.t = 0; best.dx = best.x - s.x; best.dy = best.y - s.y - s.eye * 0.75; best.dz = best.z - s.z; best.changed = w.tick;
  }
  /** Whoever aboard can hold a crate: the one pulling, or another in the back. */
  private hands(p: Player, v: Vehicle): Player | null {
    if (p.s.seat && p.s.move === Move.SEAT && !this.ws.held(p)) return p;
    for (let i = Seat.PASSENGER; i < v.seats.length; i++) { const o = v.seats[i] >= 0 ? this.w.byId(v.seats[i]) : undefined; if (o?.s.alive && !this.ws.held(o)) return o; }
    return null;
  }

  /** What lies beside the road ahead of the first truck, always the same for the same road; what nobody took is cleared away behind the last. */
  private lay(): void {
    const { w, road } = this;
    let lo = Infinity, hi = -Infinity;
    for (const id of this.ws.ids) { const v = w.fleet.list[id]; if (v?.live && !v.s[T.DEAD]) { lo = Math.min(lo, v.s[T.Z]); hi = Math.max(hi, v.s[T.Z]); } }
    if (!road || hi === -Infinity) return;
    for (const q of this.list) if (q.live && q.by < 0 && (q.z < lo - 70 || q.z > hi + 260)) { q.live = false; q.changed = w.tick; }
    const oz = w.originZ * CHUNK, now = Math.floor((hi + oz) / PULLING.every);
    // Taken back to a checkpoint, or put somewhere else.
    if (this.laid < now || this.laid > now + 5) this.laid = now;
    if (this.laid >= now + 3) return;
    const k = ++this.laid, { seed } = this;
    if (hash(seed, k) > PULLING.some) return;
    const kind = hash(seed ^ 1, k), side = hash(seed ^ 2, k) < 0.5 ? -1 : 1, n = kind < 0.6 ? 1 + Math.floor(hash(seed ^ 3, k) * 2.4) : 1;
    if (kind > 0.92) {
      // Rarely a whole kit of engine parts, and never so many that they push other crates out.
      let free = 0; for (const c of this.ws.crates) if (!c.live) free++;
      const z = k * PULLING.every, x = this.beside(z, side * 7.4);
      if (free > 9 && this.open(x, z - oz)) this.ws.drop(packUp(Up.PARTS, 1), x, z - oz);
      return;
    }
    for (let i = 0; i < n; i++) {
      const z = k * PULLING.every + i * 1.3, x = this.beside(z, side * (5.8 + 2.6 * hash(seed ^ (4 + i), k)));
      if (this.open(x, z - oz)) this.drop(kind < 0.6 ? Pull.SCRAP : Pull.AMMO, x, z - oz);
    }
  }
  /** So many metres to one side of the middle, square to the road, which may run at a slant. */
  private beside(z: number, off: number): number { const s = (this.road!(z + 2) - this.road!(z - 2)) / 4; return this.road!(z) + off * Math.sqrt(1 + s * s) - this.w.originX * CHUNK; }
  /** Nothing solid stands there. */
  private open(x: number, z: number): boolean {
    const y = this.ground(x, z);
    this.w.col.sweep(x, y + 3, z, 0, -2.6, 0, 0.3, 0, tr);
    return tr.t >= 1 && !tr.stuck;
  }
}
