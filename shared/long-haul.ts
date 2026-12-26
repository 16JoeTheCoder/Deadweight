// Slice 10 Stage 4: The Long Haul — endless road scored by distance travelled across 8 regions,
// cities & region kits, 34-encounter Never-Boring Director, The Giant (>= 15 km, 10-min horizon approach,
// beaten by bringing down both legs at a dam/bridge/refinery set piece), Ultimates, Mechanics, Overclock, and Save v5.
import { Ev, Note } from './contracts.ts';
import { Crew } from './crew.ts';
import { CHUNK } from './frame.ts';
import type { Highway } from './gen/highway.ts';
import { EncounterDirector, type ActiveEncounter } from './gen/encounters.ts';
import { makeRegionPlace, regionAt, type RegionDef, type RegionPlace } from './gen/regions.ts';
import { Horde, ZKind } from './horde.ts';
import type { Land } from './land.ts';
import { Mechanics } from './mechanics.ts';
import { clamp } from './math.ts';
import { saveTruck } from './open-trip.ts';
import { RoadPhase, newRoadView, type OpenCheckpoint, type RoadView } from './road-types.ts';
import { DT } from './tuning.ts';
import { T, speedOf } from './truck.ts';
import { Ultimates } from './ultimates.ts';
import type { World } from './world.ts';

/** Signature Long Haul boss: walking giant made of thousands of fused dead, seen 10 min out (>= 15 km). */
export interface GiantState {
  active: boolean;
  beaten: boolean;
  /** Seconds since first sighted on horizon (approaches road over ~600 s). */
  approachS: number;
  x: number; z: number;
  legLHp: number; legRHp: number;
  trapKind: 'dam' | 'bridge' | 'refinery';
  shedCd: number;
}

export class LongHaul {
  readonly w: World;
  readonly land: Land;
  readonly road: Highway;
  readonly horde: Horde;
  readonly ultimates: Ultimates;
  readonly mechanics: Mechanics;
  readonly encounters: EncounterDirector;
  readonly view: RoadView = newRoadView();
  readonly friendlyIds: number[];

  distanceM = 40;
  bestDistanceM = 40;
  seconds = 0;
  scrap = 35;
  currentRegion: RegionDef;
  readonly placesVisited: RegionPlace[] = [];
  readonly giant: GiantState = { active: false, beaten: false, approachS: 0, x: 0, z: 0, legLHp: 500, legRHp: 500, trapKind: 'dam', shedCd: 0 };
  lastEncounter: ActiveEncounter | null = null;
  onCheckpoint: (cp: OpenCheckpoint) => void = () => {};

  readonly crew: Crew;
  /** Seconds the run has been beyond saving. */
  private lost = 0;
  private nextPlaceZ = 1800;
  private placeCount = 0;
  private checkpointZ = 1500;

  constructor(w: World, land: Land, road: Highway, friendlyIds: number[], checkpoint?: OpenCheckpoint, bots = true) {
    this.w = w;
    this.land = land;
    this.road = road;
    this.friendlyIds = [...friendlyIds];
    this.horde = w.horde ?? (w.horde = new Horde(w, road.seed));
    this.horde.longTrip = true;
    this.ultimates = w.ultimates ?? (w.ultimates = new Ultimates(w, road.seed));
    this.mechanics = w.mechanics ?? (w.mechanics = new Mechanics(w, road.seed));
    this.encounters = new EncounterDirector(road.seed);
    this.currentRegion = regionAt(road.seed, checkpoint?.distance ?? 40);

    if (checkpoint) {
      this.distanceM = Math.max(40, checkpoint.distance);
      this.bestDistanceM = Math.max(this.distanceM, checkpoint.bestDistance ?? this.distanceM);
      this.seconds = checkpoint.seconds;
      this.scrap = checkpoint.scrap;
      this.giant.beaten = Boolean(checkpoint.giantSeen);
      if (checkpoint.encountersUsed) this.encounters.restore(checkpoint.encountersUsed);
    }
    this.view.phase = RoadPhase.SNEAK;
    this.crew = new Crew(w, land, road, this.horde, this.friendlyIds);
    if (bots) this.crew.fill();
  }

  private worldZOf(localZ: number): number { return localZ + this.land.originZ * CHUNK; }

  /** Damage one of The Giant's two legs (0 = left, 1 = right) at the destination set piece. */
  hitGiantLeg(leg: 0 | 1, damage: number): boolean {
    if (!this.giant.active || this.giant.beaten) return false;
    if (leg === 0) this.giant.legLHp = Math.max(0, this.giant.legLHp - damage);
    else this.giant.legRHp = Math.max(0, this.giant.legRHp - damage);
    if (this.giant.legLHp <= 0 && this.giant.legRHp <= 0) {
      this.giant.active = false;
      this.giant.beaten = true;
      this.scrap += 120;
      const lead = this.w.fleet.list[this.friendlyIds[0]];
      if (lead) this.ultimates.dropCore(lead.s[T.X] + 3, lead.s[T.Y], lead.s[T.Z] + 6, 0);
      this.note(Note.WON, 1);
      return true;
    }
    return false;
  }

  captureCheckpoint(): OpenCheckpoint {
    const trucks = this.friendlyIds.map((id) => this.w.fleet.list[id]).filter(Boolean).map(saveTruck);
    const crewUlts = this.w.players.filter((p) => p.team === 0).map((p) => [p.id, p.s.powerId, Math.round(p.s.powerCd)] as [number, number, number]);
    return {
      length: 'long',
      distance: Math.round(this.distanceM),
      chunk: Math.floor(this.distanceM / CHUNK),
      stop: this.placeCount,
      scrap: this.scrap,
      heat: Math.round(this.horde.intensity * 100),
      seconds: Math.round(this.seconds),
      trucks,
      mode: 'haul',
      region: this.currentRegion.id,
      bestDistance: Math.round(this.bestDistanceM),
      giantSeen: this.giant.active || this.giant.beaten,
      encountersUsed: this.encounters.exportUsed(),
      crewUlts,
    };
  }

  tick(): void {
    const { w } = this;
    // The truck gone or everybody down: that was the run, and how far it came is the score.
    if (this.view.phase >= RoadPhase.WON) return;
    this.lost = this.crew.lead() && w.players.some((p) => p.team === 0 && p.s.alive) ? 0 : this.lost + DT;
    if (this.lost > 4) { this.view.phase = RoadPhase.LOST; return; }
    this.crew.tick();
    this.seconds += DT;
    const lead = this.w.fleet.list[this.friendlyIds[0]];
    if (lead && lead.live && !lead.s[T.DEAD]) {
      const wz = this.worldZOf(lead.s[T.Z]);
      if (wz > this.distanceM) this.distanceM = wz;
      if (this.distanceM > this.bestDistanceM) this.bestDistanceM = this.distanceM;

      // Overclock raises director intensity & spawns streams AHEAD of the truck (nobody simply outruns everything)!
      const fast = Math.abs(speedOf(lead.s));
      if (lead.s[T.OC] > 0 && fast > 34) {
        this.horde.intensity = Math.min(1, this.horde.intensity + DT * 0.25);
        if (w.tick % 90 === 0) {
          const aheadZ = lead.s[T.Z] + 85;
          const ax = this.road.x(this.worldZOf(aheadZ)) - this.land.originX * CHUNK;
          this.horde.spawn(ax + (w.tick & 1 ? 4 : -4), this.land.height(ax, aheadZ), aheadZ, ZKind.RUNNER, Math.PI);
        }
      }
    }

    // 1. Update active region every ~3.5 km & generate region-kit towns/cities!
    const reg = regionAt(this.road.seed, this.distanceM);
    if (reg.id !== this.currentRegion.id) {
      this.currentRegion = reg;
      this.note(Note.GO, this.placesVisited.length + 1);
    }
    if (this.distanceM >= this.nextPlaceZ) {
      this.placeCount++;
      const size = this.placeCount % 4 === 0 ? 'city' : this.placeCount % 3 === 0 ? 'market-town' : this.placeCount % 2 === 0 ? 'village' : 'hamlet';
      const place = makeRegionPlace(this.road.seed, this.distanceM + 200, size);
      this.placesVisited.push(place);
      this.nextPlaceZ = this.distanceM + place.lengthM + (size === 'city' ? 2400 : 1400);
      // Crossing a city is the loudest stretch of the trip!
      if (size === 'city') { this.horde.intensity = 1; this.horde.phase = 'peak'; }
    }

    // 2. Step Never-Boring Encounter Director (guarantees < 120 s quiet stretch & no repeats within 10 km!).
    const needFuel = Boolean(lead && lead.s[T.FUEL] < 0.35);
    const enc = this.encounters.step(this.distanceM, DT, this.seconds, needFuel);
    if (enc) {
      this.lastEncounter = enc;
      this.handleEncounter(enc);
    }

    // 3. The Giant: appears once per run at >= 15 km on the horizon, approaches over ~10 min, sheds runners!
    if (!this.giant.active && !this.giant.beaten && this.distanceM >= 15_000) {
      this.giant.active = true;
      this.giant.approachS = 0;
      this.giant.x = this.road.x(this.distanceM + 1200) + 320;
      this.giant.z = this.distanceM + 1200;
      this.giant.trapKind = this.placeCount % 3 === 0 ? 'dam' : this.placeCount % 3 === 1 ? 'bridge' : 'refinery';
      this.note(Note.HUNTERS, 99);
    }
    if (this.giant.active) {
      this.giant.approachS += DT;
      // Turns toward the road as approachS nears 600 s (~10 min) and sheds runners!
      const close = clamp(this.giant.approachS / 600, 0, 1);
      const targetX = this.road.x(this.distanceM + 120);
      this.giant.x += (targetX - this.giant.x) * DT * (0.04 + close * 0.2);
      this.giant.z = this.distanceM + (1 - close) * 900 + 80;
      this.giant.shedCd -= DT;
      if (close > 0.5 && this.giant.shedCd <= 0 && lead) {
        this.giant.shedCd = 5;
        this.horde.spawn(lead.s[T.X] + 18, lead.s[T.Y], lead.s[T.Z] + 45, ZKind.RUNNER, Math.PI);
      }
    }

    // 4. Periodic checkpoint save every 2.5 km.
    if (this.distanceM >= this.checkpointZ) {
      this.checkpointZ = this.distanceM + 2500;
      this.onCheckpoint(this.captureCheckpoint());
    }

    // 5. Sync HUD view.
    this.view.heat = Math.round(clamp(this.horde.intensity * 100, 0, 100));
    this.view.left = this.horde.aliveCount;
    this.view.progress = clamp((this.distanceM % 10_000) / 10_000, 0, 1);
    this.view.wave = Math.floor(this.distanceM / 1000); // km travelled!
    this.view.phase = this.horde.intensity >= 0.7 ? RoadPhase.ALARM : RoadPhase.SNEAK;
  }

  private handleEncounter(enc: ActiveEncounter): void {
    const lead = this.w.fleet.list[this.friendlyIds[0]];
    if (!lead) return;
    if (enc.def.id === 'crashed-satellite') {
      this.ultimates.dropCore(lead.s[T.X] + 8, lead.s[T.Y], lead.s[T.Z] + 65, 0);
    } else if (enc.def.id === 'landslide-cross') {
      this.horde.spawn(lead.s[T.X], lead.s[T.Y], lead.s[T.Z] + 75, ZKind.LANDSLIDE, Math.PI, true);
    } else if (enc.def.id === 'acid-rain') {
      this.ultimates.rainSpread = 1.65;
    } else if (enc.def.id === 'fuel-station') {
      lead.s[T.FUEL] = Math.min(1, lead.s[T.FUEL] + 0.5);
    } else if (enc.def.id === 'wind-turbines') {
      for (const p of this.w.players) if (p.team === 0 && p.s.alive) p.s.power = 100;
    }
    this.note(Note.GO, this.encounters.history.length);
  }

  private note(kind: number, value: number): void {
    const p = this.w.players.find((q) => q.team === 0 && q.s.alive) ?? this.w.players[0];
    if (p) this.w.event(Ev.NOTE, p.id, 0, kind, value, p.s.x, p.s.y, p.s.z, 0, 0);
  }
}
