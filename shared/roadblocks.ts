// Slice 19, Stage 1: the road closed at night. Three burnt-out cars across the tarmac between two burning flares, seen from far off.
// Ram through, or stop, push or drag them aside and search the place; the fires and the work draw whoever is about.
import { Ev } from './contracts.ts';
import type { Vehicle } from './fleet.ts';
import { CHUNK } from './frame.ts';
import type { Highway } from './gen/highway.ts';
import { BlockKind, roadblocksOf, type Roadblock } from './gen/roadblock-plan.ts';
import type { HapHost } from './happenings.ts';
import { ZKind } from './horde.ts';
import type { Land } from './land.ts';
import { NoiseKind } from './noise.ts';
import { HULK, T, truckSpeed } from './truck.ts';
import { DT, TICK_HZ, dayCycle } from './tuning.ts';
import { Rig } from './workshop.ts';
import type { World } from './world.ts';

/** Metres: laid out this far ahead, forgotten this far behind; searched within `reach`. Seconds to search it. What it holds, who comes. */
export const BLOCK = { ahead: 460, behind: 140, late: 280, held: 200, reach: 17, search: 6, scrap: 14, flares: 2, dead: 12, raiders: 3, /** A burnt-out car weighs this much less than ours. */ light: -1500 };
export const BlockState = { AHEAD: 0, UP: 1, OVER: 2 } as const;
/** Across, along and turned (from straight across) for each of the three, by kind. */
const LAY: readonly (readonly (readonly [number, number, number])[])[] = [
  [[-5.4, 0.4, 0.2], [-0.2, -0.7, -0.28], [5.2, 0.5, 0.12]], [[-5, -2.6, 0.75], [0.3, 0.2, 0.55], [5.4, 2.8, 0.7]],
  [[-5.2, 0, 0], [0, 0.2, 0.06], [5.3, -0.1, -0.06]], [[-5.3, 1.2, -0.4], [0.2, -0.4, 0.1], [5.1, 1.1, 0.42]],
];
const FIRES: readonly (readonly [number, number])[] = [[-3.6, -5.5], [3.8, -5]];

export class Roadblocks {
  readonly plan: readonly Roadblock[];
  readonly state: Uint8Array;
  /** The one standing now, or -1; its cars; how long the crew has searched it, and whether it has been emptied. */
  up = -1; searched = 0; paid = false; private since = 0;
  readonly cars: Vehicle[] = [];
  /** For a machine at the wheel: no faster than this. */
  limit = Infinity;
  /** For tests: closed by day too. */
  always = false;
  private readonly height: number[] = [];
  /** Which flare, and its number: one the crew threw may have taken its place. */
  private readonly fires: number[] = [];
  private seen = false; private called = false;
  private readonly w: World; private readonly land: Land; private readonly road: Highway; private readonly host: HapHost;
  constructor(w: World, land: Land, road: Highway, host: HapHost) {
    this.w = w; this.land = land; this.road = road; this.host = host;
    this.plan = roadblocksOf(road); this.state = new Uint8Array(this.plan.length);
  }

  /** Those already behind, for a checkpoint. */
  restore(distance: number): void {
    this.clear();
    for (const b of this.plan) this.state[b.i] = b.z < distance + 60 ? BlockState.OVER : BlockState.AHEAD;
  }
  private clear(): void {
    for (const v of this.cars) if (v.live) this.w.fleet.remove(v);
    this.cars.length = this.fires.length = this.height.length = 0; this.up = -1; this.searched = 0; this.paid = this.seen = this.called = false; this.limit = Infinity;
  }

  /** Once a tick; `at` is how far down the road the crew is, in metres. */
  tick(lead: Vehicle | null, at: number): void {
    const { w } = this;
    if (this.up < 0) {
      if (w.tick % 30 || !lead) return;
      for (const b of this.plan) {
        const d = b.z - at;
        if (this.state[b.i] !== BlockState.AHEAD || d > BLOCK.ahead) continue;
        const sky = dayCycle(w.tick * DT);
        // By day, or once it would appear before their eyes, the road stays open.
        if (d < BLOCK.late && !this.always) this.state[b.i] = BlockState.OVER;
        else if (this.always || sky.night > 0.2 || sky.dusk > 0.5) this.close(b);
      }
      return;
    }
    const b = this.plan[this.up], d = b.z - at;
    if (d < -BLOCK.behind || d > BLOCK.ahead + 300) { this.state[b.i] = d < 0 ? BlockState.OVER : BlockState.AHEAD; this.clear(); return; }
    // The ground out there comes in only as they get nearer: until then the cars are held where they were put.
    if (d > BLOCK.held || w.tick - this.since < TICK_HZ) for (let i = 0; i < this.cars.length; i++) {
      const s = this.cars[i].s;
      s[T.Y] = this.height[i]; s[T.VX] = s[T.VY] = s[T.VZ] = s[T.WX] = s[T.WY] = s[T.WZ] = 0;
    }
    // The fires burn until it is behind them.
    for (let i = 0; i < this.fires.length; i += 2) { const q = w.flares.list[this.fires[i]]; if (q.live && q.seq === this.fires[i + 1]) q.ttl = Math.max(q.ttl, 20); }
    if (!lead) return;
    if (!this.seen && d < 330) { this.seen = true; this.tell(lead, 0, b); }
    this.limit = d < -8 ? Infinity : d < 16 ? 3.2 : d < 70 ? 8 : Infinity;
    if (this.paid || Math.abs(d) > BLOCK.reach || truckSpeed(lead.s) > 2.5) return;
    this.searched += DT;
    if (w.tick % TICK_HZ === 0) w.noiseField.emit(lead.s[T.X], lead.s[T.Z], NoiseKind.CRASH, 0.8, lead.id);
    if (!this.called && this.searched > 1) { this.called = true; this.call(b); }
    if (this.searched < BLOCK.search) return;
    this.paid = true; this.host.scrap += BLOCK.scrap;
    lead.s[T.FLARES] = Math.min(8, lead.s[T.FLARES] + BLOCK.flares); lead.changed = lead.touched = w.tick;
    this.tell(lead, BLOCK.scrap, b);
  }

  private tell(lead: Vehicle, value: number, b: Roadblock): void {
    const x = this.road.x(b.z) - this.land.originX * CHUNK, z = b.z - this.land.originZ * CHUNK;
    this.w.event(Ev.RIG, 255, lead.id, Rig.BLOCK, value, x, this.road.height(this.road.x(b.z), b.z) + 1, z, 0, 0);
  }

  private close(b: Roadblock): void {
    const { w, land, road } = this;
    // Room for raiders and our own stays free.
    if (w.fleet.list.filter((v) => v.live).length > 4) return;
    this.up = b.i; this.since = w.tick; this.state[b.i] = BlockState.UP;
    const put = (off: number, along: number, up: number): [number, number, number] => { const z = b.z + along, x = road.x(z) + off; return [x - land.originX * CHUNK, road.height(x, z) + up, z - land.originZ * CHUNK]; };
    for (const [off, along, turn] of LAY[b.kind]) {
      const [x, y, z] = put(off, along, 0.3), v = w.fleet.add(x, y, z, Math.atan2(road.slope(b.z), 1) + Math.PI / 2 + turn, HULK);
      v.s[T.LOAD] = BLOCK.light; v.s[T.STALL] = 1; v.s[T.REV] = 0; v.s[T.FUEL] = v.s[T.CHARGE] = 0; v.s[T.LAMP_L] = v.s[T.LAMP_R] = 0; v.glass.fill(3);
      w.fleet.dent(v, -0.7, 0.3, 1.9, 0.6, 0, -0.8, 160_000); w.fleet.dent(v, 0.9, 0.3, -0.6, -1, 0, 0, 120_000);
      this.cars.push(v); this.height.push(v.s[T.Y]);
    }
    for (const [off, along] of FIRES) { const [x, y, z] = put(off, along, 0.03), f = w.flares.throw(x, y, z, 0, 0, 0, w.tick); f.settled = true; this.fires.push(f.id, f.seq); }
  }

  /** The work is heard: the dead come out of the dark on both sides, or raiders who had been waiting for this. */
  private call(b: Roadblock): void {
    const { w, land, road, host } = this;
    if (w.horde) {
      for (let i = 0; i < BLOCK.dead; i++) {
        const z = b.z + (i % 2 ? 1 : -1) * (14 + (i * 7) % 30), off = (i % 4 < 2 ? 1 : -1) * (34 + (i * 5) % 16), x = road.x(z) + off;
        const q = w.horde.spawn(x - land.originX * CHUNK, road.height(x, z), z - land.originZ * CHUNK, i % 6 === 5 ? ZKind.LEAPER : ZKind.RUNNER);
        if (q) q.asleep = false;
      }
    } else if (host.guard) for (let i = 0; i < BLOCK.raiders; i++) {
      const z = b.z + 26 + i * 7, g = host.guard(road.x(z) + (i - 1) * 13, z, 0, i === 1);
      if (g) g.calm = false;
    }
  }
}
export { BlockKind };
