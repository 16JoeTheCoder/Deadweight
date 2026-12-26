// The open road as a running place: ground that comes and goes around the crew, their trucks, the trip director, and the frame that follows them.
import type { Level } from './collide.ts';
import { CHUNK, REBASE } from './frame.ts';
import { legStartM, type TripLength } from './gen/network.ts';
import {
  newCargoJob, radiationAt, trackRegionAt, detourForChunk, placeForChunk,
  type CargoJob, type CargoKind, type RareFindKind, type TrackId,
} from './gen/tracks.ts';
import { cleanConditions, type FallenWreck, type RoadConditionId } from './conditions.ts';
import { StoryDirector, type DirectorOutput } from './director.ts';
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
import { Up, packUp, starter } from './upgrades.ts';
import { Workshop } from './workshop.ts';
import { Batteries } from './battery.ts';
import { Broke, Ev, LimbBit, Move } from './contracts.ts';
import { DT, dayCycle } from './tuning.ts';
import type { Player, World } from './world.ts';
import type { Vehicle } from './fleet.ts';
import { T, TRUCK, rpmOf, speedOf } from './truck.ts';

/** One road, how many trucks start on it, trip length, and optional Dead Road / Long Haul / checkpoint flags. */
export interface OpenSpec {
  seed: number;
  trucks: number;
  length?: TripLength;
  /** Slice 13: two tracks (desert or europe). */
  track?: TrackId;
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
  /** Slice 14: up to 3 selectable Road Conditions (heatwave, night, thick-fog, melee-only, double-fusions, glass-truck, one-truck-six). */
  conditions?: RoadConditionId[];
  /** Slice 14: Weekly Road fallen crews' wrecks spawned along the road to strip. */
  wrecks?: FallenWreck[];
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
  readonly track: TrackId;
  readonly conditions: readonly RoadConditionId[];
  readonly director: StoryDirector;
  readonly trip: OpenTrip | null;
  readonly dead: DeadRoad | null;
  readonly haul: LongHaul | null;
  /** Slice 13: active cargo job, detour secrets, story fragments, rare finds. */
  cargo: (CargoJob & { targetZ: number }) | null = null;
  cargoDelivered = 0;
  cargoFailed = 0;
  readonly secretsFound = new Set<string>();
  readonly fragmentsFound = new Set<string>();
  readonly rareFinds: RareFindKind[] = [];
  /** Slice 14: latest director output and spawned weekly wrecks. */
  lastDirector: DirectorOutput | null = null;
  private readonly weeklyWrecks: FallenWreck[];
  private readonly spawnedWrecks = new Set<number>();
  private readonly prevSpeed = new Float32Array(8);
  private readonly w: World;
  constructor(w: World, land: Land, spec: OpenSpec) {
    this.w = w; this.land = land;
    this.track = spec.track ?? 'desert';
    this.conditions = cleanConditions(spec.conditions);
    this.weeklyWrecks = spec.wrecks ? [...spec.wrecks] : [];
    const length: TripLength = spec.haul ? 'haul' : spec.length ?? 'short';
    this.director = new StoryDirector(spec.seed, length, !!spec.weekly);
    this.stream = new Stream(spec.seed, land, 2, 2, length, spec.haul, this.track);
    if (this.conditions.includes('melee-only')) w.rules.shoot = false;
    const startLeg = !spec.checkpoint && spec.startLeg && spec.startLeg > 0 ? spec.startLeg : 0;
    const startZ = spec.checkpoint ? Math.max(START, spec.checkpoint.distance) : startLeg > 0 ? Math.max(START, legStartM(startLeg, length)) : START;
    if (spec.checkpoint || startLeg > 0) {
      const cx = Math.round(this.stream.road.x(startZ) / CHUNK), cz = Math.floor(startZ / CHUNK);
      w.originX = cx; w.originZ = cz; land.origin(cx, cz);
    }
    this.stream.step(startZ - w.originZ * CHUNK - 40, startZ - w.originZ * CHUNK + 40);
    w.edge = 1e9; w.depth = -400; w.freeGuns = false;
    const count = this.conditions.includes('one-truck-six') ? 1 : Math.max(1, Math.min(2, spec.trucks || 1));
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
      w.batteries = new Batteries(w, friendlyIds, purse, (x, z) => land.height(x, z));
      if (!spec.checkpoint) {
        // Every new run starts with a bare truck regardless of blueprints; leg 0 starts with 1 Spare Engine Parts kit beside it.
        for (const id of friendlyIds) { const v = w.fleet.list[id]; if (v) { v.kit.fill(0); ws.fit(v); } }
        const v0 = w.fleet.list[friendlyIds[0]];
        const bx = v0 ? v0.s[T.X] : 0, bz = v0 ? v0.s[T.Z] : 0;
        if (startLeg > 0) {
          const pack = starter(startLeg, spec.seed);
          purse.scrap += pack.scrap;
          pack.parts.forEach((up, i) => ws.drop(up, bx + 2.4 + i * 1.4, bz - 2));
        } else {
          ws.drop(packUp(Up.PARTS, 1), bx - 2.4, bz - 1.5);
        }
      }
    }
  }
  private told = false;
  private readonly gone = new Set<number>();
  private readonly friendly: number[] = [];
  private readonly breakdownT = new Float32Array(8);
  private breakdownCount = 0;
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
    this.tickTrackRules();
    this.trip?.tick();
    this.dead?.tick();
    this.haul?.tick();
    const { tally } = w, view = (this.trip ?? this.dead ?? this.haul)?.view;
    if (tally && view && !this.told) { tally.tick(); if (view.phase >= RoadPhase.WON) { this.told = true; tally.tell(); } }
  }

  /** Accept a cargo job (fragile, bomb, battery) to deliver down the highway for bonus scrap. */
  startCargo(kind: CargoKind, distM = 1200): CargoJob & { targetZ: number } {
    const leadZ = this.leadWorldZ();
    const job = { ...newCargoJob(kind), targetZ: leadZ + Math.max(400, distM) };
    this.cargo = job;
    return job;
  }

  private leadWorldZ(): number {
    let best = START;
    for (const id of this.friendly) {
      const v = this.w.fleet.list[id];
      if (v?.live && !v.s[T.DEAD]) best = Math.max(best, v.s[T.Z] + this.w.originZ * CHUNK);
    }
    return best;
  }

  /** Slice 13 track rules: Desert sun heat, Europe Exclusion Zone radiation, off-road detour discovery, and Cargo jobs. */
  private tickTrackRules(): void {
    const { w } = this;
    const purse = this.trip ?? this.dead ?? this.haul;
    for (const id of this.friendly) {
      const v = w.fleet.list[id];
      if (!v?.live || v.s[T.DEAD]) continue;
      const wz = v.s[T.Z] + w.originZ * CHUNK;
      const wx = v.s[T.X] + w.originX * CHUNK;
      const sp = Math.abs(speedOf(v.s));
      const reg = trackRegionAt(this.track, this.stream.road.seed, wz);
      // Desert heat rule & Heatwave condition: engines run hotter under sustained speed.
      const heatwave = this.conditions.includes('heatwave');
      if (purse && (reg.rule === 'heat' || heatwave) && sp > 12 && v.s[T.TEMP] < (heatwave ? 0.92 : 0.78)) {
        v.s[T.TEMP] = Math.min(heatwave ? 0.92 : 0.78, v.s[T.TEMP] + (heatwave ? 0.012 : 0.008) * DT);
      }
      // Realistic roadside & midnight breakdowns: build with revs and heat, faster at night.
      if (purse) {
        const cyc = dayCycle(w.tick * DT);
        const isNight = this.conditions.includes('night') || cyc.isNight;
        const rate = (isNight ? 1.5 : 1.0) * (sp < 3 ? 0.15 : 0.45 + 0.7 * Math.min(1.2, rpmOf(v.s) / TRUCK.limit) + 0.5 * Math.max(0, Math.min(1, (v.s[T.TEMP] - 95) / 20)));
        this.breakdownT[id] += DT * rate;
        if (this.breakdownT[id] >= 115) {
          this.breakdownT[id] = 0;
          const pick = (this.breakdownCount++ + id + this.stream.road.seed) & 3;
          if (pick === 0) {
            v.s[T.RADIATOR] = Math.min(1, v.s[T.RADIATOR] + 0.44);
            v.s[T.TEMP] = Math.max(v.s[T.TEMP], 112);
            w.event(Ev.BROKE, 255, v.id, Broke.RADIATOR, v.s[T.RADIATOR], v.s[T.X], v.s[T.Y] + 0.8, v.s[T.Z], 0, 0);
          } else if (pick === 1) {
            v.s[T.SUMP] = Math.min(1, v.s[T.SUMP] + 0.42);
            v.s[T.OIL] = Math.max(0.15, v.s[T.OIL] - 0.35);
            w.event(Ev.BROKE, 255, v.id, Broke.SUMP, v.s[T.SUMP], v.s[T.X], v.s[T.Y] + 0.5, v.s[T.Z], 0, 0);
          } else if (pick === 2) {
            v.s[T.ENGINE] = Math.min(0.95, v.s[T.ENGINE] + 0.36);
            if (v.s[T.ENGINE] > 0.65) { v.s[T.STALL] = 1; v.s[T.CRANK] = 0; }
            w.event(Ev.BROKE, 255, v.id, Broke.ENGINE, v.s[T.ENGINE], v.s[T.X], v.s[T.Y] + 0.9, v.s[T.Z], 0, 0);
          } else {
            v.s[T.WEAR] = Math.min(1, v.s[T.WEAR] + 0.42);
            w.event(Ev.BROKE, 255, v.id, Broke.CLUTCH, v.s[T.WEAR], v.s[T.X], v.s[T.Y] + 0.5, v.s[T.Z], 0, 0);
          }
          v.changed = v.touched = w.tick;
          // Breakdown noise at night draws nearby zombies toward the stalled truck!
          w.noise(v.s[T.X], v.s[T.Y], v.s[T.Z], isNight ? 105 : 65, -1);
          if (isNight && w.horde) w.horde.intensity = Math.min(1, w.horde.intensity + 0.25);
        }
      }
      // Glass Truck condition amplifies sudden hard impact wear.
      if (this.conditions.includes('glass-truck') && this.prevSpeed[id] - sp > 7) {
        w.fleet.dent(v, 0, 0.3, 1.8, 0, 0, -1, 18_000);
      }
      // Cargo job load & crash detection
      if (this.cargo && this.cargo.active && !this.cargo.failed) {
        if (this.cargo.kg > 0) v.s[T.LOAD] = Math.max(v.s[T.LOAD], this.cargo.kg);
        const drop = this.prevSpeed[id] - sp;
        if (drop > 6.5 && this.cargo.maxHits > 0) {
          this.cargo.hits++;
          if (this.cargo.hits >= this.cargo.maxHits) {
            this.cargo.failed = true;
            this.cargo.active = false;
            this.cargoFailed++;
            if (this.cargo.kind === 'bomb') {
              // Bomb cargo detonation damages the truck and blasts nearby enemies!
              w.fleet.dent(v, 0, 0.5, -1.5, 0, -1, 0, 38_000);
              w.horde?.blast(v.s[T.X], v.s[T.Y] + 1, v.s[T.Z], 12, 160, -1);
            }
          }
        }
        if (!this.cargo.failed && wz >= this.cargo.targetZ) {
          this.cargo.active = false;
          this.cargoDelivered++;
          if (purse) purse.scrap += this.cargo.reward;
        }
      }
      this.prevSpeed[id] = sp;
      // Off-road detour discovery check (every 15 ticks).
      if (w.tick % 15 === 0) {
        const ch = Math.floor(wz / CHUNK);
        const det = detourForChunk(this.track, this.stream.road.seed, ch);
        if (det) {
          const detZ = ch * CHUNK + 64;
          const detX = this.stream.road.x(detZ) + det.offX;
          if (Math.hypot(wx - detX, wz - detZ) < 28) {
            const key = `${ch}:${det.secret}`;
            if (!this.secretsFound.has(key)) {
              this.secretsFound.add(key);
              if (purse) purse.scrap += 65;
            }
            const placed = placeForChunk(this.track, this.stream.road.seed, ch, false);
            if (placed.fragment) this.fragmentsFound.add(placed.fragment);
            if (det.rare && !this.rareFinds.includes(det.rare)) this.rareFinds.push(det.rare);
          }
        }
      }
    }
    // Slice 14: Step five-act story director & spawn fallen Weekly Road crew wrecks along the shoulder.
    const leadZ = this.leadWorldZ();
    let minFuel = 1, hullSum = 0, hullN = 0, aliveN = 0, teamN = 0;
    for (const id of this.friendly) {
      const v = w.fleet.list[id];
      if (!v?.live) continue;
      minFuel = Math.min(minFuel, v.s[T.FUEL]);
      hullSum += 1 - Math.min(1, v.s[T.WEAR]);
      hullN++;
    }
    for (const p of w.players) if (p.team === 0) { teamN++; if (p.s.alive) aliveN++; }
    const out = this.director.step(leadZ, {
      fuel: minFuel,
      health: teamN ? aliveN / teamN : 1,
      hull: hullN ? hullSum / hullN : 1,
      paceKpm: w.horde ? (w.horde.totalKilled / Math.max(1, w.horde.runSeconds / 60)) : 8,
      quietSec: this.director.quietSec,
    }, DT);
    this.lastDirector = out;
    if (w.horde) {
      if (this.conditions.includes('double-fusions')) w.horde.runSeconds += DT;
      if (out.wantBreather) w.horde.intensity = Math.min(w.horde.intensity, 0.25);
    }
    if (w.workshop && this.weeklyWrecks.length && w.tick % 30 === 0) {
      for (let i = 0; i < this.weeklyWrecks.length; i++) {
        if (this.spawnedWrecks.has(i)) continue;
        const wr = this.weeklyWrecks[i];
        if (Math.abs(wr.distanceM - leadZ) < 160) {
          this.spawnedWrecks.add(i);
          const lx = this.stream.road.x(wr.distanceM) + 9 - w.originX * CHUNK;
          const lz = wr.distanceM - w.originZ * CHUNK;
          w.workshop.drop(wr.part, lx, lz, 0);
        }
      }
    }
    // Europe Exclusion Zone radiation rule: slow-moving or stopped robots in hotspots take gentle radiation damage!
    if (this.track === 'europe' && w.tick % 30 === 0) {
      for (const p of w.players) {
        if (p.team !== 0 || !p.s.alive) continue;
        const wx = p.s.x + w.originX * CHUNK, wz = p.s.z + w.originZ * CHUNK;
        const rad = radiationAt(this.track, this.stream.road.seed, wx, wz);
        if (rad <= 0.15) continue;
        const spd = Math.hypot(p.s.vx, p.s.vz);
        // Moving fast (> 8 m/s) keeps exposure brief; lingering damages chassis slowly.
        if (spd < 8) {
          w.damage(p, 255, LimbBit.TORSO, Math.round(rad * 6), p.s.x, p.s.y + 1, p.s.z, 0, 0, 0, 0);
        }
      }
    }
  }
  /** Somebody joining becomes one of the crew (their own machine again if it is still about); whoever leaves is carried on by a machine. */
  take(own: Player | null = null): Player | undefined { return this.trip ? this.trip.take(own) : (this.dead ?? this.haul)?.crew.take(own); }
  give(p: Player): void { if (this.trip) this.trip.give(p); else (this.dead ?? this.haul)?.crew.give(p); }
  /** Trucks left far behind are not waited for. */
  private near(v: Vehicle): boolean { return this.w.players.some((p: Player) => p.s.alive === 1 && Math.abs(p.s.z - v.s[T.Z]) < CHUNK * 2); }
}
