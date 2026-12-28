// What a road trip's crew does at the places it passes: a battery stands ready at every power station, and machines at the wheel pull up
// for fuel, for a fresh battery when theirs runs low, and for a box of spare parts when the engine needs one.
import { FUEL_PUMP_S } from './battery.ts';
import type { Vehicle } from './fleet.ts';
import { CHUNK } from './frame.ts';
import type { Highway } from './gen/highway.ts';
import { powerSpot, type RoadNetwork } from './gen/network.ts';
import type { Land } from './land.ts';
import { Seat, T, TRUCK_SCALE, TW, W0, WN, truckSpeed } from './truck.ts';
import { DT } from './tuning.ts';
import { Up } from './upgrades.ts';
import { PARTS_MOUNT, type Crate } from './workshop.ts';
import type { Player, World } from './world.ts';

/** Below these a machine at the wheel stops for more; above this much wear it stops for parts. */
const FUEL_LOW = 0.62, CHARGE_LOW = 0.68, WORN = 0.3;
/** Seconds after which it gives up and drives on, metres ahead it looks. */
const PATIENCE = 80, AHEAD = 175;
/** So far gone it pulls over to be mended by its riders, once nobody hostile is near; ticks before it does so again. */
const HURT = 1.5, AGAIN = 45 * 60;
const worn = (s: ArrayLike<number>): number => Math.max(s[T.ENGINE], s[T.RADIATOR], s[T.SUMP], s[T.WEAR], s[T.TANK]);
/** How far gone: flat tyres count together, an engine or a radiator nearly by itself. */
const harm = (s: ArrayLike<number>): number => { let n = 2 * Math.max(0, s[T.ENGINE] - 0.3, s[T.RADIATOR] - 0.3) * 1.6; for (let i = 0; i < 4; i++) if (s[W0 + i * WN + TW.FLAT] > 0.3) n += s[W0 + i * WN + TW.FLAT]; return n; };
type Kind = 'fuel' | 'power' | 'parts';
interface Job { kind: Kind; key: string; z: number; stop: number; t: number; crate: Crate | null; runner: number }

export class Errands {
  /** The most a machine at the wheel may drive now, m/s; 0: stay put. */
  limit = Infinity;
  /** What has been done, for tests and tallies. */
  readonly count = { fuel: 0, power: 0, parts: 0, gaveUp: 0 };
  job: Job | null = null;
  private gone = 0; private mending = 0; private rested = 0;
  private readonly laid = new Set<number>(); private readonly over = new Set<string>();
  private readonly w: World; private readonly land: Land; private readonly road: Highway; private readonly net: RoadNetwork;
  constructor(w: World, land: Land, road: Highway, net: RoadNetwork) { this.w = w; this.land = land; this.road = road; this.net = net; }
  reset(): void { this.w.batteries?.reset(); this.laid.clear(); this.over.clear(); this.job = null; this.mending = this.rested = 0; this.limit = Infinity; }

  /** `z` is where the lead truck is, in the world. */
  tick(v: Vehicle | null, bots: readonly { p: Player }[], z: number, near = false): void {
    const { w } = this, b = w.batteries;
    if (!b) return;
    b.onLoaded = this.loaded;
    if (w.tick % 20 === 0) {
      for (const s of this.net.stops) {
        if (!s.power || this.laid.has(s.id) || s.z - z > 200) continue;
        const at = powerSpot(s, this.road), x = at.x - this.land.originX * CHUNK, lz = at.z - this.land.originZ * CHUNK;
        // Only once there is ground to stand it on.
        if (!Number.isFinite(this.land.height(x, lz))) continue;
        this.laid.add(s.id);
        if (at.z - z > -30) b.put(x, lz, 0, s.id);
      }
      for (const c of b.list) if (c.live && c.a < 0 && z - (c.z + this.land.originZ * CHUNK) > 220) { c.live = false; b.forget(c); }
    }
    b.assign(bots);
    this.limit = Infinity;
    const at = v && v.seats[Seat.DRIVER] >= 0 ? w.byId(v.seats[Seat.DRIVER]) : undefined;
    // A seat empty for a moment, as they change places, ends nothing.
    if (!v || !at?.brain) { if (at || ++this.gone > 180) this.end(false); return; }
    this.gone = 0;
    if (this.mending > 0) {
      this.mending = near || harm(v.s) <= 0 ? 0 : this.mending - 1;
      if (this.mending > 0) { this.limit = 0; return; }
      this.rested = w.tick + AGAIN;
    } else if (!near && w.tick > this.rested && w.tick % 15 === 0 && harm(v.s) > HURT && this.riders(v)) this.mending = PATIENCE * 60;
    if (!this.job && w.tick % 15 === 0) this.job = this.find(v, z);
    const j = this.job;
    if (!j) return;
    const d = j.z - z, speed = truckSpeed(v.s);
    // Rammed past the place while braking for it: two can carry a battery that much further.
    if (d < (j.kind === 'power' ? -45 : -25)) { this.end(true); return; }
    this.limit = d < 1.5 || (d < 6 && speed < 0.5) ? 0 : Math.max(2.5, Math.sqrt(4.4 * d));
    if (speed > 0.8 || d > 6) return;
    if ((j.t += DT) > PATIENCE) { this.count.gaveUp++; this.end(true); return; }
    this.limit = 0;
    const out = bots.some(({ p }) => p.s.alive && !p.s.seat && Math.hypot(p.s.x - v.s[T.X], p.s.z - v.s[T.Z]) < 90) && v.seats.slice(0, 6).some((q) => q < 0);
    if (j.kind === 'fuel') { if (v.s[T.FUEL] >= 0.99 || j.t > FUEL_PUMP_S + 5) this.finish(j, v.s[T.FUEL] >= 0.99); return; }
    if (j.kind === 'power') {
      const c = b.list.find((q) => q.live && q.stop === j.stop);
      // From the truck they clear the yard first, for half the time they have.
      if (c) { if (c.a >= 0 || j.t > PATIENCE / 3 || !b.threatened(c, 22)) b.fetch(c, v.id); return; }
      if (!out) this.end(true);
      return;
    }
    // Mended by its riders meanwhile: not worth the wait.
    if (j.crate && j.crate.live && j.crate.by < 0 && worn(v.s) < WORN * 0.7) { if (!out) this.end(true); j.crate = null; return; }
    if (!j.crate) { if (!out) this.end(true); return; }
    if (j.runner < 0) {
      let best = 1e9;
      for (const { p } of bots) if (p.s.alive && p !== at && w.batteries && !w.batteries.busy(p) && p.s.mask & 1 && Math.hypot(p.s.x - v.s[T.X], p.s.z - v.s[T.Z]) < 30) { const l = p.id + (p.s.seat ? 0 : -99); if (l < best) { best = l; j.runner = p.id; } }
      if (j.runner < 0) this.end(true);
    } else if (j.crate && !j.crate.live && !out) this.finish(j, true);
  }
  private readonly loaded = (): void => { this.count.power++; };
  private riders(v: Vehicle): boolean { for (let k = 1; k < 7; k++) if (v.seats[k] >= 0 && this.w.byId(v.seats[k])?.brain) return true; return false; }
  private finish(j: Job, done: boolean): void { if (done) this.count[j.kind]++; else this.count.gaveUp++; this.end(true); }
  private end(over: boolean): void {
    const j = this.job;
    if (!j) return;
    if (over) this.over.add(j.key);
    if (j.kind === 'power') for (const c of this.w.batteries!.list) if (c.stop === j.stop) this.w.batteries!.forget(c);
    this.job = null; this.limit = Infinity;
  }
  private find(v: Vehicle, z: number): Job | null {
    const s = v.s, w = this.w, make = (kind: Kind, id: number, at: number, stop: number, crate: Crate | null = null): Job | null => {
      const key = `${kind}${id}`;
      return at - z > 3 && at - z < AHEAD && !this.over.has(key) ? { kind, key, z: at, stop, t: 0, crate, runner: -1 } : null;
    };
    for (const q of this.net.stops) {
      if (q.z - z > AHEAD) break;
      const j = (q.kind === 'fuel' && s[T.FUEL] < FUEL_LOW ? make('fuel', q.id, q.z, q.id) : null)
        ?? (q.power && s[T.CHARGE] < CHARGE_LOW && (!this.laid.has(q.id) || w.batteries!.list.some((c) => c.live && c.stop === q.id)) ? make('power', q.id, powerSpot(q, this.road).z, q.id) : null);
      if (j) return j;
    }
    if (w.workshop && worn(s) > WORN)
      for (const c of w.workshop.crates) if (c.live && c.by < 0 && !c.price && (c.up & 63) === Up.PARTS) { const j = make('parts', c.id * 1000 + c.changed % 1000, c.z + this.land.originZ * CHUNK, -1, c); if (j) return j; }
    return null;
  }
  /** The machine sent for the box: there, back, and into the engine. False: not this one's business. */
  assist(p: Player): boolean {
    const j = this.job, { w } = this, ws = w.workshop, v = w.fleet.list[0];
    if (!j || j.kind !== 'parts' || j.runner !== p.id || !ws || !j.crate || !w.batteries) return false;
    const has = ws.held(p), mine = has === j.crate, s = p.s;
    if (has && !mine) { ws.letGo(p); return true; }
    if (!j.crate.live || (j.crate.by >= 0 && !mine)) return false;
    if (s.seat) { const o = w.fleet.of(p); if (o && truckSpeed(o.s) < 1.5) w.fleet.leave(p); return true; }
    const truck = this.truck(p) ?? v, tx = mine ? truck.s[T.X] : j.crate.x, tz = mine ? truck.s[T.Z] : j.crate.z;
    if (!mine) { if (ws.near(p) === j.crate) ws.take(p); }
    else if (Math.hypot(tx - s.x, tz - s.z) < 3.2 * TRUCK_SCALE) { ws.bolt(p, truck, PARTS_MOUNT); return true; }
    w.batteries.walkTo(p, tx, tz);
    return true;
  }
  private truck(p: Player): Vehicle | null {
    let best: Vehicle | null = null, d = 60;
    for (const id of this.w.workshop!.ids) { const v = this.w.fleet.list[id]; if (!v?.live || v.s[T.DEAD]) continue; const l = Math.hypot(v.s[T.X] - p.s.x, v.s[T.Z] - p.s.z); if (l < d) { d = l; best = v; } }
    return best;
  }
}
