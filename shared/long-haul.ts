// The Long Haul: an endless road scored by distance. What stands along it is planned by place (gen/encounters.ts and
// gen/haul-props.ts); this makes it happen: the dead that come, what the air does to the truck, what can be taken, and
// The Giant from 15 km on. The screen knows the same plan and draws the weather and the lights itself.
import { Ev, Note } from './contracts.ts';
import { Crew } from './crew.ts';
import { CHUNK } from './frame.ts';
import { spotOf, type Planned } from './gen/encounters.ts';
import type { Highway } from './gen/highway.ts';
import { makeRng, type Rng } from './gen/kit.ts';
import { regionAt, type RegionDef } from './gen/regions.ts';
import { Horde, ZKind, type Boss, type Zombie } from './horde.ts';
import type { Land } from './land.ts';
import { Mechanics } from './mechanics.ts';
import { clamp } from './math.ts';
import { saveTruck } from './open-trip.ts';
import { RoadPhase, newRoadView, type OpenCheckpoint, type RoadView } from './road-types.ts';
import { DT } from './tuning.ts';
import { T, TRUCK, speedOf } from './truck.ts';
import { Ultimates } from './ultimates.ts';
import { Look } from './upgrades.ts';
import type { World } from './world.ts';
import type { Vehicle } from './fleet.ts';

/**
 * The Giant: from `atM` on it walks ahead of the crew, comes off the horizon over `approachS` seconds from `far` to
 * `near` metres, and falls when both legs are gone. Its legs are two upright capsules, `hip` metres either side.
 */
export const GIANT = { atM: 15_000, hp: 600, hip: 6.5, legH: 18, legR: 3, far: 1200, near: 90, side: 320, approachS: 600, fallS: 10 } as const;

export interface GiantState {
  active: boolean;
  beaten: boolean;
  /** Seconds since first sighted. */
  approachS: number;
  /** World metres (not the simulation's own, which move). */
  x: number; z: number;
  /** Which side of the road it came from. */
  side: 1 | -1;
  legLHp: number; legRHp: number;
  /** Seconds it has been falling; 0 while it stands. */
  fall: number;
  shedCd: number;
}

/** Seconds of standing still that fill the tank. */
export const PUMP_S = 25;
/** Difficulty climbs until 60 km, holds level 60–100 km, and triggers the Last Base holdout at 100 km. */
export const HAUL_PLATEAU_M = 60_000, HAUL_CAP_M = 100_000, HAUL_HOLD_S = 60;
/** Normalized Long Haul difficulty 0..1: climbs linearly to 60 km and plateaus thereafter. */
export const haulDifficulty = (distanceM: number): number => clamp(distanceM / HAUL_PLATEAU_M, 0, 1);
const TRIGGER_M = 150, CHECKPOINT_M = 2500;

/** The fused ones a place may hold from 10 km out. */
const SMALLER = [ZKind.YOKE, ZKind.HOWLER, ZKind.TAILGATER] as const;
export class LongHaul implements Boss {
  readonly w: World;
  readonly land: Land;
  readonly road: Highway;
  readonly horde: Horde;
  readonly ultimates: Ultimates;
  readonly mechanics: Mechanics;
  readonly view: RoadView = newRoadView();
  readonly friendlyIds: number[];

  distanceM = 40;
  bestDistanceM = 40;
  seconds = 0;
  scrap = 35;
  /** True once the 100 km Last Base final holdout is completed. */
  ended = false;
  readonly weekly: boolean;
  private holdElapsed = 0;
  currentRegion: RegionDef;
  readonly giant: GiantState = { active: false, beaten: false, approachS: 0, x: 0, z: 0, side: 1, legLHp: GIANT.hp, legRHp: GIANT.hp, fall: 0, shedCd: 0 };
  onCheckpoint: (cp: OpenCheckpoint) => void = () => {};

  readonly crew: Crew;
  /** Seconds the run has been beyond saving. */
  private lost = 0;
  private checkpointM = 1500;
  /** The last entry of the plan that has begun, and those whose goods are gone. */
  private begun = -1;
  private readonly taken = new Set<number>();
  /** Dead still to come from the entry that owes them. */
  private owed = 0;
  private from: Planned | null = null;
  private rnd: Rng = makeRng(1);
  private big: Zombie | null = null; private bigGen = 0; private bigFor: Planned | null = null;
  private pump = 0;
  private legHit = 0;

  constructor(w: World, land: Land, road: Highway, friendlyIds: number[], checkpoint?: OpenCheckpoint, bots = true, weekly = false) {
    this.w = w;
    this.land = land;
    this.road = road;
    this.friendlyIds = [...friendlyIds];
    this.weekly = Boolean(weekly || checkpoint?.weekly);
    this.horde = w.horde ?? (w.horde = new Horde(w, road.seed));
    this.horde.longTrip = true;
    this.horde.boss = this;
    this.ultimates = w.ultimates ?? (w.ultimates = new Ultimates(w, road.seed));
    this.mechanics = w.mechanics ?? (w.mechanics = new Mechanics(w, road.seed));
    this.currentRegion = regionAt(road.seed, checkpoint?.distance ?? 40);
    // Scrap is what pays for repairs.
    w.fleet.pay = (p) => {
      if (p.team !== 0) return true;
      if (this.scrap < 4) return false;
      this.scrap -= 4;
      return true;
    };

    if (checkpoint) {
      this.distanceM = Math.max(40, checkpoint.distance);
      this.bestDistanceM = Math.max(this.distanceM, checkpoint.bestDistance ?? this.distanceM);
      this.checkpointM = this.distanceM + CHECKPOINT_M;
      this.seconds = checkpoint.seconds;
      this.scrap = checkpoint.scrap;
      this.giant.beaten = Boolean(checkpoint.giantSeen);
    }
    // What lies behind the start is over.
    this.begun = road.haul!.from(this.distanceM) - 1;
    this.view.phase = RoadPhase.SNEAK;
    this.crew = new Crew(w, land, road, this.horde, this.friendlyIds);
    if (bots) this.crew.fill();
  }

  private get ox(): number { return this.land.originX * CHUNK; }
  private get oz(): number { return this.land.originZ * CHUNK; }
  /** Height of the ground at a world place, also where no chunk has been built. */
  private floor(x: number, z: number): number { const h = this.land.height(x - this.ox, z - this.oz); return h > -1e8 ? h : this.road.height(x, z); }
  /** World x of a place `off` metres right of the road. */
  private beside(z: number, off: number): number { const s = this.road.slope(z); return this.road.x(z) + off * Math.sqrt(1 + s * s); }

  // ---------------------------------------------------------------- The Giant's legs, as bullets find them

  struck(ox: number, oy: number, oz: number, nx: number, ny: number, nz: number, max: number, cast: Parameters<Boss['struck']>[7]): number {
    const g = this.giant;
    if (!g.active) return Infinity;
    const x = g.x - this.ox, z = g.z - this.oz;
    // Far from the ray's whole reach: nothing to work out.
    if (Math.abs(z - oz) > max + 20 && Math.abs(x - ox) > max + 20) return Infinity;
    const y = this.road.height(g.x, g.z);
    let best = Infinity;
    for (let leg = 0; leg < 2; leg++) {
      if ((leg ? g.legRHp : g.legLHp) <= 0) continue;
      const lx = x + (leg ? GIANT.hip : -GIANT.hip), t = cast(ox, oy, oz, nx, ny, nz, Math.min(max, best), lx, y, z, lx, y + GIANT.legH, z, GIANT.legR);
      if (t < best) { best = t; this.legHit = leg; }
    }
    return best;
  }
  hurt(damage: number): void { this.hitGiantLeg(this.legHit as 0 | 1, damage); }
  at(out: { x: number; y: number; z: number }): boolean {
    const g = this.giant, leg = this.legHit;
    if (!g.active || (leg ? g.legRHp : g.legLHp) <= 0) return false;
    out.x = g.x - this.ox + (leg ? GIANT.hip : -GIANT.hip); out.y = this.road.height(g.x, g.z) + 1.6; out.z = g.z - this.oz;
    return true;
  }

  /**
   * For tests and pictures: the trucks and crew to `z` metres down the road, standing, with the crowd cleared. `near`
   * (0 to 1) puts The Giant that far along its way in.
   */
  skip(z: number, near?: number): void {
    const { w } = this;
    if (z > 0) {
      this.friendlyIds.forEach((id, i) => {
        const v = w.fleet.list[id];
        if (!v) return;
        const at = z - i * 12, x = this.road.x(at), from = [v.s[T.X], v.s[T.Z]];
        v.s[T.X] = x - this.ox; v.s[T.Z] = at - this.oz; v.s[T.Y] = this.floor(x, at) + TRUCK.stand + 0.2; v.s[T.VX] = v.s[T.VY] = v.s[T.VZ] = v.s[T.WX] = v.s[T.WY] = v.s[T.WZ] = 0;
        v.s[T.QX] = v.s[T.QZ] = 0;
        const yaw = Math.atan(this.road.slope(at));
        v.s[T.QY] = Math.sin(yaw / 2); v.s[T.QW] = Math.cos(yaw / 2);
        v.changed = v.touched = v.moved = w.tick;
        for (const p of w.players) {
          if (p.team !== 0 || Math.hypot(p.s.x - from[0], p.s.z - from[1]) > 80) continue;
          p.s.x += v.s[T.X] - from[0]; p.s.z += v.s[T.Z] - from[1]; p.s.y = v.s[T.Y] + 0.6; p.s.vx = p.s.vy = p.s.vz = 0;
        }
      });
      this.horde.clear();
      this.distanceM = z; this.bestDistanceM = Math.max(this.bestDistanceM, z); this.checkpointM = z + CHECKPOINT_M;
      this.begun = this.road.haul!.from(z) - 1; this.owed = 0; this.big = null;
    }
    if (near !== undefined && !this.giant.beaten) {
      this.walk(null);
      const g = this.giant;
      if (!g.active) return;
      g.approachS = near * GIANT.approachS;
      g.z = this.distanceM + GIANT.near + (1 - near) * (GIANT.far - GIANT.near);
      this.walk(null);
    }
  }

  /** Damage one of The Giant's two legs (0 = left, 1 = right). True when that was the last of both. */
  hitGiantLeg(leg: 0 | 1, damage: number): boolean {
    const g = this.giant;
    if (!g.active || g.beaten) return false;
    const before = leg === 0 ? g.legLHp : g.legRHp, after = Math.max(0, before - damage);
    if (leg === 0) g.legLHp = after; else g.legRHp = after;
    if (before > 0 && after <= 0) this.note(Note.HUNTERS, 2);
    if (g.legLHp > 0 || g.legRHp > 0) return false;
    g.active = false;
    g.beaten = true;
    g.fall = DT;
    this.scrap += 120;
    const lead = this.w.fleet.list[this.friendlyIds[0]];
    if (lead) this.ultimates.dropCore(lead.s[T.X] + 3, lead.s[T.Y], lead.s[T.Z] + 6, 0);
    for (const id of this.friendlyIds) { const v = this.w.fleet.list[id]; if (v?.live) { v.looks[Look.TROPHY] = 3; v.changed = this.w.tick; } }
    this.note(Note.WON, 1);
    return true;
  }

  captureCheckpoint(): OpenCheckpoint {
    const trucks = this.friendlyIds.map((id) => this.w.fleet.list[id]).filter(Boolean).map(saveTruck);
    const crewUlts = this.w.players.filter((p) => p.team === 0).map((p) => [p.id, p.s.powerId, Math.round(p.s.powerCd)] as [number, number, number]);
    const seats: [number, number][] = this.w.players.filter((p) => p.team === 0).slice(0, 6).map((p) => [p.s.powerId, Math.round(p.s.powerCd)]);
    const cp: OpenCheckpoint = {
      length: 'haul',
      runLength: 'haul',
      track: 'haul',
      leg: Math.floor(this.distanceM / 5000),
      distance: Math.round(this.distanceM),
      chunk: Math.floor(this.distanceM / CHUNK),
      stop: 0,
      scrap: this.scrap,
      heat: Math.round(this.horde.intensity * 100),
      seconds: Math.round(this.seconds),
      trucks,
      mode: 'haul',
      region: this.currentRegion.id,
      bestDistance: Math.round(this.bestDistanceM),
      giantSeen: this.giant.active || this.giant.beaten,
      crewUlts,
      seats,
      fusion: this.horde.nestsBurned,
    };
    if (this.weekly) cp.weekly = true;
    return cp;
  }

  tick(): void {
    const { w } = this;
    // The truck gone or everybody down: that was the run, and how far it came is the score.
    if (this.view.phase >= RoadPhase.WON) return;
    this.lost = this.crew.lead() && w.players.some((p) => p.team === 0 && p.s.alive) ? 0 : this.lost + DT;
    if (this.lost > 4) { this.view.phase = RoadPhase.LOST; return; }
    this.crew.tick();
    this.seconds += DT;
    const lead = this.crew.lead();
    if (lead) {
      const wz = lead.s[T.Z] + this.oz;
      if (wz > this.distanceM) this.distanceM = wz;
      if (this.distanceM > this.bestDistanceM) this.bestDistanceM = this.distanceM;

      // Overclock raises the pressure and brings dead from ahead: nobody simply outruns everything.
      if (lead.s[T.OC] > 0 && Math.abs(speedOf(lead.s)) > 28) {
        this.horde.intensity = Math.min(1, this.horde.intensity + DT * 0.25);
        if (w.tick % 90 === 0) {
          const z = wz + 85, x = this.road.x(z) + (w.tick & 1 ? 4 : -4);
          this.horde.spawn(x - this.ox, this.floor(x, z), z - this.oz, ZKind.RUNNER, Math.PI);
        }
      }
      this.encounter(lead, wz);
    }
    this.currentRegion = regionAt(this.road.seed, this.distanceM);
    this.walk(lead);

    if (this.distanceM >= HAUL_CAP_M && this.view.phase !== RoadPhase.HOLD) {
      this.view.phase = RoadPhase.HOLD;
      this.holdElapsed = 0;
      this.note(Note.HOLD, 1);
    }
    if (this.view.phase === RoadPhase.HOLD) {
      this.crew.hold = true;
      this.holdElapsed += DT;
      this.horde.intensity = 1;
      this.horde.phase = 'peak';
      if (this.w.tick % 90 === 0 && lead) {
        const z = this.distanceM + 55, x = this.road.x(z) + (this.w.tick & 1 ? 6 : -6);
        this.horde.spawn(x - this.ox, this.floor(x, z), z - this.oz, this.w.tick % 360 === 0 ? ZKind.LEAPER : ZKind.RUNNER, Math.PI);
      }
      this.view.heat = 100;
      this.view.left = this.horde.aliveCount;
      this.view.progress = clamp(this.holdElapsed / HAUL_HOLD_S, 0, 1);
      this.view.timer = Math.max(0, Math.ceil(HAUL_HOLD_S - this.holdElapsed));
      this.view.wave = Math.floor(this.distanceM / 1000);
      this.view.loot = Math.floor(this.bestDistanceM / 100);
      if (this.holdElapsed >= HAUL_HOLD_S) {
        this.view.phase = RoadPhase.WON;
        this.ended = true;
        this.view.progress = 1;
        this.view.timer = 0;
        this.horde.clear();
        this.note(Note.WON, 2);
      }
      return;
    }

    if (this.distanceM >= this.checkpointM) {
      this.checkpointM = this.distanceM + CHECKPOINT_M;
      if (!this.weekly) this.onCheckpoint(this.captureCheckpoint());
      w.pods?.checkpoint();
    }

    // What the screen is told. In this mode `wave` is km, `timer` and `loot` distance and best in hundreds of metres,
    // `progress` the fuel pumped.
    this.view.heat = Math.round(clamp(this.horde.intensity * 100, 0, 100));
    this.view.left = this.horde.aliveCount;
    this.view.progress = this.pump / PUMP_S;
    this.view.wave = Math.floor(this.distanceM / 1000);
    this.view.timer = Math.floor(this.distanceM / 100);
    this.view.loot = Math.floor(this.bestDistanceM / 100);
    this.view.phase = this.horde.intensity >= 0.7 ? RoadPhase.ALARM : RoadPhase.SNEAK;
  }

  /** Whatever the plan has round here. */
  private encounter(lead: Vehicle, wz: number): void {
    const plan = this.road.haul!, e = plan.list[plan.from(wz - TRIGGER_M)];
    const near = wz > e.z - TRIGGER_M;
    if (near && e.i > this.begun) this.begin(e);
    this.send(wz);
    this.ultimates.rainSpread = 1;
    this.crew.hold = false;
    if (this.big && this.bigFor) {
      // The big one: what it carried falls with it.
      if (this.big.gen !== this.bigGen) this.big = null;
      else if (!this.big.live) { if (this.big.hp <= 0) this.ultimates.dropCore(this.big.x, this.big.y, this.big.z, 0); this.big = null; }
    }
    if (!near) return;
    this.weather(lead, e);
    this.goods(lead, e, wz);
  }

  private begin(e: Planned): void {
    this.begun = e.i;
    this.pump = 0;
    this.rnd = makeRng(e.seed);
    this.from = e;
    const d = e.def;
    // More of them the further out, plateauing at 60 km.
    const diffZ = Math.min(e.z, HAUL_PLATEAU_M);
    this.owed = d.dead && d.dead !== 'big' ? d.n + Math.min(14, 2 * Math.floor(diffZ / 8000)) : 0;
    if (this.w.workshop && (d.loot === 'fuel' || d.id === 'scrapyard' || d.id === 'supply-flare' || d.id === 'market-town' || d.id === 'city')) {
      const s = spotOf(e), z = e.z + s.dz, x = this.beside(z, s.off);
      this.w.workshop.lay(x - this.ox, z - this.oz, e.i, Math.floor(diffZ / 5000), d.loot === 'fuel' ? 2 : 1, d.id === 'scrapyard');
    }
    if (d.loot === 'core') {
      const s = spotOf(e), z = e.z + s.dz, x = this.beside(z, s.off);
      if (d.dead !== 'big') this.ultimates.dropCore(x - this.ox, this.floor(x, z), z - this.oz, 0);
    }
    if (d.dead === 'big') {
      const x = this.beside(e.z, e.side * 9);
      this.big = this.horde.spawn(x - this.ox, this.floor(x, e.z), e.z - this.oz, ZKind.LANDSLIDE, Math.PI, true);
      this.bigGen = this.big?.gen ?? 0;
      this.bigFor = e;
      // One is out already: the core lies there for the taking.
      if (!this.big) this.ultimates.dropCore(x - this.ox, this.floor(x, e.z), e.z - this.oz, 0);
    }
  }

  /** One of those owed, every few ticks, in the pattern that fits the place. */
  private send(wz: number): void {
    const e = this.from;
    if (!e || !this.owed || this.w.tick % 5) return;
    if (wz > e.z + e.def.len + 200) { this.owed = 0; return; }
    const r = this.rnd, side = this.owed & 1 ? 1 : -1;
    let z = e.z, off = 0;
    switch (e.def.dead) {
      case 'ahead': z += r.cm(0, 45); off = r.cm(-5, 5); break;
      case 'cross': z += r.cm(-9, 9); off = e.side * r.cm(16, 38); break;
      case 'ring': { const a = r.cm(0, 6.28), d = r.cm(3, 13); z += Math.sin(a) * d; off = e.side * 20 + Math.cos(a) * d; break; }
      case 'town': z += r.cm(0, e.def.len); off = side * r.cm(10, 30); break;
      default: z += r.cm(-35, 35); off = side * r.cm(12, 28);
    }
    const x = this.beside(z, off), km = Math.min(e.z, HAUL_PLATEAU_M) / 1000, n = this.owed;
    // One big one to a place at most, and none while another is about: the Trawler at every other place far out, else the three smaller ones in turn.
    const big = n <= 2 && km >= 10 && !this.horde.alive() ? (n === 2 ? (km >= 18 && e.i & 1 ? ZKind.TRAWLER : -1) : SMALLER[e.i % 3]) : -1;
    const kind = big >= 0 ? big : km >= 3 && r.chance(Math.min(0.3, km / 60) + (e.def.id === 'lighthouse' ? 0.6 : 0)) ? ZKind.LEAPER : ZKind.RUNNER;
    if (this.horde.spawn(x - this.ox, this.floor(x, z), z - this.oz, kind, off > 0 ? -Math.PI / 2 : Math.PI / 2)) this.owed--;
  }

  /** What the air there does to the truck. The screen shows it. */
  private weather(v: Vehicle, e: Planned): void {
    const air = e.def.air;
    if (!air) return;
    if (air === 'acid') {
      // It eats the plate, though never through; a chain of lightning jumps further in it.
      this.ultimates.rainSpread = 1.65;
      if (v.hull > 0.25) { const was = v.hull; v.hull -= DT * 0.004; if (Math.floor(was * 100) !== Math.floor(v.hull * 100)) v.changed = this.w.tick; }
    } else if (air === 'dark') this.horde.intensity = Math.max(this.horde.intensity, 0.7);
    else if (air === 'heat' || air === 'fire' || air === 'sand') {
      if (Math.abs(speedOf(v.s)) > 5) v.s[T.TEMP] += DT * (air === 'heat' ? 1.1 : air === 'fire' ? 0.8 : 0.5);
    }
  }

  /** Fuel by really stopping; scrap by stopping beside it or walking up; a battery beside the turbines. */
  private goods(v: Vehicle, e: Planned, wz: number): void {
    const loot = e.def.loot;
    if (!loot || loot === 'core' || this.taken.has(e.i)) return;
    const s = spotOf(e), z = e.z + s.dz, x = this.beside(z, s.off) - this.ox, lz = z - this.oz;
    const still = Math.abs(speedOf(v.s)) < 1.5, away = Math.hypot(v.s[T.X] - x, v.s[T.Z] - lz);
    const ws = this.w.workshop;
    if (ws) {
      if (loot === 'fuel' && still && away < 26) ws.open.add(v.id);
      else ws.open.delete(v.id);
    }
    if (loot === 'fuel') {
      // Machines at the wheel pull up when the tank is low.
      if (v.s[T.FUEL] < 0.6 && z - wz > -8 && z - wz < 48) this.crew.hold = true;
      if (!still || away > 26) return;
      // The pumps roar while they run: stand by.
      if (this.pump === 0) this.note(Note.FUEL, 0);
      this.pump += DT;
      this.horde.intensity = 1; this.horde.phase = 'peak';
      if (this.w.tick % 540 === 0) { this.from = e; this.owed = 5; }
      if (this.pump < PUMP_S) return;
      this.pump = 0;
      // No power stations on this road: the pumps charge the battery too.
      v.s[T.FUEL] = 1; v.s[T.CHARGE] = 1; v.changed = this.w.tick;
      this.taken.add(e.i);
      this.note(Note.FUEL, 1);
      if (!this.weekly) this.onCheckpoint(this.captureCheckpoint());
      return;
    }
    let got = still && away < (loot === 'battery' ? 24 : 17);
    for (const p of this.w.players) if (p.team === 0 && p.s.alive && !p.s.seat && Math.hypot(p.s.x - x, p.s.z - lz) < 4) got = true;
    if (!got) return;
    this.taken.add(e.i);
    if (loot === 'battery') {
      for (const p of this.w.players) if (p.team === 0 && p.s.alive) p.s.power = 100;
      v.s[T.CHARGE] = 1; v.changed = this.w.tick;
      this.note(Note.CELL, 1);
    } else {
      // (A note's number goes no higher than 31.)
      const n = Math.min(30, 10 + Math.floor(e.z / 3000) * 2 + Math.floor(e.def.len / 40));
      this.scrap += n;
      // A supply drop carries fuel as well.
      if (e.def.id === 'supply-flare') { v.s[T.FUEL] = Math.min(1, v.s[T.FUEL] + 0.35); v.changed = this.w.tick; }
      this.note(Note.SCRAP, n);
    }
  }

  /** The Giant walks ahead of the crew, nearer all the time, and drops dead off itself when it is close. */
  private walk(lead: Vehicle | null): void {
    const g = this.giant;
    if (g.fall > 0) { g.fall = g.fall + DT >= GIANT.fallS ? 0 : g.fall + DT; return; }
    if (g.beaten) return;
    if (!g.active) {
      if (this.distanceM < GIANT.atM) return;
      g.active = true; g.approachS = 0;
      g.side = this.road.seed & 1 ? 1 : -1;
      g.z = this.distanceM + GIANT.far;
      g.x = this.road.x(g.z) + g.side * GIANT.side;
      this.note(Note.HUNTERS, 1);
    }
    g.approachS += DT;
    const close = clamp(g.approachS / GIANT.approachS, 0, 1), limp = g.legLHp > 0 && g.legRHp > 0 ? 1 : 0.5;
    const goal = this.distanceM + GIANT.near + (1 - close) * (GIANT.far - GIANT.near);
    // It can keep up with a truck going ahead, and comes back to one standing only at a slow walk.
    g.z += clamp(goal - g.z, -6 * limp * DT, 40 * limp * DT);
    g.x = this.road.x(g.z) + g.side * (1 - close) * (1 - close) * GIANT.side;
    g.shedCd -= DT;
    if (!lead || g.shedCd > 0 || g.z - this.oz - lead.s[T.Z] > 170) return;
    g.shedCd = 4;
    for (let i = -1; i <= 1; i += 2) {
      const x = g.x + i * 9, z = g.z - 6;
      this.horde.spawn(x - this.ox, this.floor(x, z), z - this.oz, ZKind.RUNNER, Math.PI);
    }
  }

  private note(kind: number, value: number): void {
    const p = this.w.players.find((q) => q.team === 0 && q.s.alive) ?? this.w.players[0];
    if (p) this.w.event(Ev.NOTE, p.id, 0, kind, value, p.s.x, p.s.y, p.s.z, 0, 0);
  }
}
