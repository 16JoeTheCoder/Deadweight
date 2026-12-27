// Slice 9 Stage 2 & 3: Dead Road trip director — Open Road overrun by the dead instead of raiders!
// Loud 25 s fuel pumping, shops, garages (8 truck upgrades), flesh nests (burning slows fusion clock),
// driver fatigue heat (warns at 6 min), telegraphed set pieces (bridge collapse, waterfall, stampede,
// tanker chain, dark tunnel), rescue-first crew bots, and Home Gate Holdout with Landslide!
import { Ev, FULL_BODY_MASK, Move, Note, placeOf } from './contracts.ts';
import { FUEL_PUMP_S } from './battery.ts';
import { Crew } from './crew.ts';
import { Errands } from './errands.ts';
import { CHUNK } from './frame.ts';
import type { Highway } from './gen/highway.ts';
import { networkOf, type RoadNetwork, type TripLength } from './gen/network.ts';
import {
  BRIDGE_SPANS, TELEGRAPH_TICKS, bridgeSpanSolid, planBridgeCollapse, planSetPieces,
  type BridgeCollapse, type SetPiece,
} from './gen/setpieces.ts';
import { Happenings, type HapHost } from './happenings.ts';
import { Roadblocks } from './roadblocks.ts';
import { Horde, ZKind, ZState, tagWalls } from './horde.ts';
import type { Land } from './land.ts';
import { clamp } from './math.ts';
import { restoreTruck, saveTruck } from './open-trip.ts';
import { RoadPhase, newRoadView, type OpenCheckpoint, type RoadView, type SavedTruck } from './road-types.ts';
import { DT } from './tuning.ts';
import { Seat, T, TW, W0, WN, axesOf, newTruck, speedOf } from './truck.ts';
import type { Vehicle } from './fleet.ts';
import type { Player, World } from './world.ts';

/** Garage truck upgrade bits (saved in Save v4). */
export const TruckUp = {
  PLOUGH: 1, CAGES: 2, BIG_TANK: 4, ARMOUR: 8, SPOTLIGHT: 16, GUN_UP: 32, WINCH: 64, EXTRA_SEAT: 128,
} as const;

/** Seconds at the wheel before driver heat warns (~6 min). */
export const DRIVER_HEAT_WARN = 360;
export { FUEL_PUMP_S };
/** What a trader's can holds, of a tank. */
export const CAN = 0.3;
/** Seconds to set a nest alight. */
export const NEST_S = 6;

export class DeadRoad implements HapHost {
  readonly w: World;
  readonly land: Land;
  readonly road: Highway;
  readonly network: RoadNetwork;
  readonly length: TripLength;
  readonly horde: Horde;
  readonly setPieces: SetPiece[];
  readonly view: RoadView = newRoadView();
  readonly friendlyIds: number[];

  scrap = 30;
  upgrades = 0;
  nestsBurned = 0;
  seconds = 0;
  checkpoints = 0;
  resumes = 0;
  /** Active bridge collapse schedule (null when none active). */
  bridge: BridgeCollapse | null = null;
  /** Per-player driving fatigue heat in seconds (cools away from wheel; warns at 360 s). */
  readonly driverHeat = new Float32Array(64);
  /** Fuel pumping progress at current fuel stop (0..FUEL_PUMP_S). */
  pumpT = 0;
  /** Seconds a nest has been burning; nothing else. */
  private burnT = 0;
  /** Last saved Save v4 checkpoint. */
  checkpoint: OpenCheckpoint;
  onCheckpoint: (cp: OpenCheckpoint) => void = () => {};

  readonly crew: Crew;
  readonly errands: Errands;
  /** What lies between the stops. */
  readonly happenings: Happenings;
  readonly roadblocks: Roadblocks;
  private readonly visited = new Set<number>();
  private readonly setPieceTriggered = new Set<number>();
  private readonly crateStops = new Set<number>();
  private readonly tankerHits = new Map<number, number>();
  private holdElapsed = 0;
  private readonly holdDuration: number;
  private resumeTimer = -1;
  readonly weekly: boolean;

  constructor(
    w: World,
    land: Land,
    road: Highway,
    length: TripLength,
    friendlyIds: number[],
    opts: { bots?: boolean; checkpoint?: OpenCheckpoint; weekly?: boolean } = {},
  ) {
    this.w = w;
    this.land = land;
    this.road = road;
    this.length = length;
    this.network = networkOf(road, length);
    this.friendlyIds = [...friendlyIds];
    this.weekly = Boolean(opts.weekly ?? opts.checkpoint?.weekly);
    this.holdDuration = length === 'story' ? 110 : length === 'long' ? 95 : 70;

    this.horde = w.horde = new Horde(w, road.seed);
    this.horde.longTrip = length !== 'short';
    this.setPieces = planSetPieces(road, length);
    this.happenings = new Happenings(w, land, road, this);
    this.roadblocks = new Roadblocks(w, land, road, this);

    w.fleet.pay = (p: Player) => {
      if (p.team !== 0) return true;
      if (this.scrap < 4) return false;
      this.scrap -= 4;
      return true;
    };

    if (opts.checkpoint) {
      this.checkpoint = opts.checkpoint;
      this.applyCheckpoint(opts.checkpoint);
    } else {
      this.checkpoint = this.captureCheckpoint(40, 0, -1);
    }

    this.crew = new Crew(w, land, road, this.horde, this.friendlyIds);
    this.errands = this.crew.errands = new Errands(w, land, road, this.network);
    this.crew.happenings = this.happenings;
    if (opts.bots !== false) this.crew.fill();
    this.view.phase = RoadPhase.SNEAK;
  }

  private worldZOf(localZ: number): number { return localZ + this.land.originZ * CHUNK; }
  private worldXOf(localX: number): number { return localX + this.land.originX * CHUNK; }

  /** Purchase a garage truck upgrade (returns true if bought). */
  buyUpgrade(bit: number, cost = 15): boolean {
    if ((this.upgrades & bit) || this.scrap < cost) return false;
    this.scrap -= cost;
    this.upgrades |= bit;
    if (bit === TruckUp.ARMOUR) {
      for (const id of this.friendlyIds) { const v = this.w.fleet.list[id]; if (v && v.live) v.hull = 1; }
    }
    return true;
  }

  /** Burn a roadside flesh nest: slows abomination fusion clock & awards scrap. */
  burnNest(stopId: number): void {
    if (this.visited.has(stopId)) return;
    this.visited.add(stopId);
    this.nestsBurned++;
    this.horde.nestsBurned = this.nestsBurned;
    this.scrap += 14;
    this.note(Note.GO, this.nestsBurned);
  }

  /** Record a rifle/explosive hit on a tanker-chain set piece (3 rifle hits or explosive detonates!). */
  hitTanker(setPieceId: number, explosive = false): boolean {
    const sp = this.setPieces.find((s) => s.id === setPieceId && s.kind === 'tanker-chain');
    if (!sp || sp.used) return false;
    const n = (this.tankerHits.get(setPieceId) ?? 0) + (explosive ? 3 : 1);
    this.tankerHits.set(setPieceId, n);
    if (n >= 3) {
      sp.used = true;
      const lx = sp.x - this.land.originX * CHUNK, lz = sp.z - this.land.originZ * CHUNK;
      this.horde.blast(lx, this.land.height(lx, lz) + 1, lz, 28, 320, 255);
      this.w.event(Ev.BROKE, 255, 0, 9, 1, lx, this.land.height(lx, lz) + 2, lz, 0, 0);
      return true;
    }
    return false;
  }

  captureCheckpoint(worldZ: number, chunk: number, stopId: number): OpenCheckpoint {
    const trucks: SavedTruck[] = [];
    for (const id of this.friendlyIds) {
      const v = this.w.fleet.list[id];
      if (v) trucks.push(saveTruck(v));
    }
    const seats: [number, number][] = this.w.players.filter((p) => p.team === 0).slice(0, 6).map((p) => [p.s.powerId, Math.round(p.s.powerCd)]);
    const cp: OpenCheckpoint = {
      length: this.length,
      runLength: this.length,
      track: 'dead',
      leg: Math.max(0, Math.floor((worldZ / Math.max(1, this.network.totalM)) * (this.length === 'story' ? 12 : this.length === 'long' ? 6 : 3))),
      distance: Math.max(0, Math.round(worldZ)),
      chunk: Math.max(0, chunk),
      stop: stopId,
      scrap: this.scrap,
      heat: Math.round(this.horde.intensity * 100),
      seconds: Math.round(this.seconds),
      trucks,
      mode: 'dead',
      setPiecesUsed: this.setPieces.filter((s) => s.used).map((s) => s.id),
      truckUpgrades: this.upgrades,
      nestsBurned: this.nestsBurned,
      fusion: this.horde.nestsBurned,
      seats,
      happened: this.happenings.saved(),
    };
    if (this.weekly) cp.weekly = true;
    return cp;
  }

  applyCheckpoint(cp: OpenCheckpoint): void {
    const { w, land, road } = this;
    this.horde.clear();
    const zWorld = Math.max(40, cp.distance);
    const xWorld = road.x(zWorld);
    const ox = Math.round(xWorld / CHUNK), oz = Math.floor(zWorld / CHUNK);
    w.shift(ox, oz);
    land.origin(ox, oz);
    const lx = xWorld - ox * CHUNK, lz = zWorld - oz * CHUNK, yaw = Math.atan2(road.slope(zWorld), 1);
    const gy = road.height(xWorld, zWorld);

    for (let i = 0; i < this.friendlyIds.length; i++) {
      const v = w.fleet.list[this.friendlyIds[i]];
      if (!v) continue;
      const st = cp.trucks[i];
      for (const sid of [...v.seats]) { const p = sid >= 0 ? w.byId(sid) : undefined; if (p) w.fleet.leave(p, false, true); }
      const tz = lz - i * 12, tx = road.x(zWorld - i * 12) - ox * CHUNK, ty = road.height(xWorld, zWorld - i * 12) + 0.08;
      if (st) {
        const fixed: SavedTruck = { ...st, live: i === 0 ? true : st.live, hull: i === 0 ? Math.max(0.55, st.hull) : st.hull, fuel: Math.max(0.35, st.fuel) };
        restoreTruck(v, fixed, tx, ty, tz, yaw, w.tick);
      } else {
        v.live = true; v.s.set(newTruck(tx, ty, tz, yaw)); v.hull = 1; v.fire = 0; axesOf(v.s, v.axes);
      }
    }
    let fi = 0;
    for (const p of w.players) {
      if (p.team !== 0) continue;
      w.restore(p);
      p.s.mask = FULL_BODY_MASK; p.s.pinned = 0; p.s.struggle = 0; p.s.pinGrace = 3;
      p.s.x = lx - 2.6 + (fi % 3) * 1.4; p.s.y = gy + 0.25; p.s.z = lz - Math.floor(fi / 3) * 2.2;
      p.s.vx = p.s.vy = p.s.vz = 0; p.s.seat = 0; p.s.move = Move.GROUND;
      fi++;
    }
    this.scrap = cp.scrap;
    this.seconds = cp.seconds;
    this.horde.runSeconds = cp.seconds;
    this.upgrades = cp.truckUpgrades ?? 0;
    this.nestsBurned = cp.nestsBurned ?? 0;
    this.horde.nestsBurned = this.nestsBurned;
    const used = new Set(cp.setPiecesUsed ?? []);
    for (const sp of this.setPieces) sp.used = used.has(sp.id);
    this.bridge = null;
    this.pumpT = 0;
    this.holdElapsed = 0;
    this.resumeTimer = -1;
    this.view.phase = RoadPhase.SNEAK;
    this.happenings.restore(cp.happened); this.roadblocks.restore(cp.distance);
    w.pods?.reset(); this.errands?.reset(); w.flares.reset(); w.thumper.reset(); w.noiseField.reset(); w.looseParts.reset();
  }

  tick(): void {
    const { w } = this;
    this.seconds += DT;
    const lead = this.crew.lead();
    const human = w.players.find((p) => p.team === 0 && !p.brain && p.s.alive) ?? w.players.find((p) => p.team === 0 && p.s.alive);
    const refZ = lead ? this.worldZOf(lead.s[T.Z]) : human ? this.worldZOf(human.s.z) : 40;
    const refX = lead ? this.worldXOf(lead.s[T.X]) : human ? this.worldXOf(human.s.x) : 0;

    // Keep wall tags synced to the active chunk around the convoy so horde piles form on town/stop walls!
    if (w.tick % 60 === 0 && this.land.tiles.length > 0) {
      const tile = this.land.tiles.find((t) => t.chunk.index === Math.floor(refZ / CHUNK));
      if (tile) this.horde.walls = tagWalls(tile.chunk.brushes);
    }

    // 1. Driver fatigue heat: builds at wheel, cools away from wheel; warns at 6 min.
    for (const p of w.players) {
      if (p.team !== 0) continue;
      const driving = p.s.alive === 1 && p.s.move === Move.SEAT && placeOf(p.s.seat) === Seat.DRIVER;
      if (driving) this.driverHeat[p.id] = Math.min(DRIVER_HEAT_WARN * 2, this.driverHeat[p.id] + DT);
      else this.driverHeat[p.id] = Math.max(0, this.driverHeat[p.id] - DT * 1.8);
    }

    // 2. Truck loss / squad wipe check -> pile into surviving truck, or resume at checkpoint if none remain!
    const liveTrucks = this.friendlyIds.filter((id) => { const v = w.fleet.list[id]; return v && v.live && !v.s[T.DEAD]; });
    const anyAlive = w.players.some((p) => p.team === 0 && p.s.alive);
    if (liveTrucks.length === 0 || !anyAlive) {
      if (this.resumeTimer < 0) { this.resumeTimer = 2.5; this.note(Note.HOLD, 0); }
      else if ((this.resumeTimer -= DT) <= 0) { this.resumes++; this.applyCheckpoint(this.checkpoint); return; }
    } else {
      this.resumeTimer = -1;
    }
    this.crew.hold = this.view.phase === RoadPhase.HOLD;
    this.horde.inSetPiece = Boolean(this.bridge || this.view.phase === RoadPhase.HOLD);
    this.crew.tick();
    if (this.view.phase < RoadPhase.HOLD) this.errands.tick(lead, this.crew.bots, refZ, !!lead && w.tick % 15 === 0 && this.horde.list.some((q) => q.live && Math.hypot(q.x - lead.s[T.X], q.z - lead.s[T.Z]) < 30)); else this.errands.limit = Infinity;
    if (this.view.phase < RoadPhase.HOLD) { this.happenings.tick(lead, refZ); this.roadblocks.tick(lead, refZ); this.errands.limit = Math.min(this.errands.limit, this.happenings.limit, this.roadblocks.limit); }

    // 3. Stops (loud 25 s fuel pumping, shops/garages, flesh nests, town checkpoints, Home Gate finale).
    if (this.view.phase < RoadPhase.WON) this.checkStops(refX, refZ, lead);

    // 4. Telegraphed set pieces.
    if (this.view.phase < RoadPhase.WON) this.tickSetPieces(refX, refZ);

    // 5. Home Gate Holdout finale (spawns Landslide + horde waves until gate opens!).
    if (this.view.phase === RoadPhase.HOLD) this.tickHoldout(refX, refZ);

    // 6. Sync RoadView HUD.
    this.view.heat = Math.round(clamp(this.horde.intensity * 100, 0, 100));
    this.view.left = this.horde.aliveCount;
    if (this.view.phase !== RoadPhase.HOLD && this.view.phase < RoadPhase.WON) {
      this.view.progress = clamp(refZ / this.network.totalM, 0, 1);
      this.view.phase = this.horde.intensity >= 0.7 || this.pumpT > 0 ? RoadPhase.ALARM : RoadPhase.SNEAK;
    }
  }

  private checkStops(refX: number, refZ: number, lead: Vehicle | null): void {
    const speed = lead ? Math.abs(speedOf(lead.s)) : 0;
    // A stop is something to stop at: nothing is filled, mended, found or burned from a truck going by.
    const halted = !!lead && speed < 2.5, ws = this.w.workshop;
    if (ws) ws.open.clear();
    let pumpingNow = false, burning = false;
    for (let i = 0; i < this.network.stops.length; i++) {
      const stop = this.network.stops[i];
      const dz = stop.z - refZ;
      if (dz > 220) break;
      if (dz < -200) continue;

      if (ws && !this.crateStops.has(stop.id) && dz < 200 && dz > -40 && (stop.kind === 'trader' || stop.kind === 'wreck' || stop.kind === 'town')) {
        this.crateStops.add(stop.id);
        const side = stop.side || 1, wx = stop.x + side * 8, lx = wx - this.land.originX * CHUNK, lz = stop.z - this.land.originZ * CHUNK;
        const leg = Math.max(0, Math.floor((stop.z / Math.max(1, this.network.totalM)) * (this.length === 'story' ? 12 : this.length === 'long' ? 6 : 3)));
        ws.lay(lx, lz, stop.id, leg, stop.kind === 'trader' ? 3 : 2, stop.kind === 'trader');
      }
      if (ws && stop.kind === 'trader' && halted && Math.abs(dz) < 55 && Math.abs(refX - stop.x) < 60) {
        for (const id of this.friendlyIds) { const v = this.w.fleet.list[id]; if (v?.live && !v.s[T.DEAD]) ws.open.add(v.id); }
      }

      if (stop.kind === 'home' && refZ >= stop.z - 85 && this.view.phase !== RoadPhase.HOLD) {
        this.view.phase = RoadPhase.HOLD; this.view.wave = 1; this.holdElapsed = 0;
        this.saveHere(stop.z - 60, stop.chunk, stop.id);
        // Spawn Landslide boss at the Home Gate!
        const lx = this.road.x(stop.z - 120) - this.land.originX * CHUNK;
        const lz = stop.z - 120 - this.land.originZ * CHUNK;
        this.horde.spawn(lx, this.land.height(lx, lz), lz, ZKind.LANDSLIDE, 0, true);
        this.note(Note.HOLD, 0);
        return;
      }

      if (this.visited.has(stop.id)) continue;

      if (stop.kind === 'fuel' && halted && Math.abs(dz) < 48 && Math.abs(refX - stop.x) < 55) {
        // Loud 25 s fuel pumping draws horde streams!
        pumpingNow = true;
        this.pumpT += DT;
        this.horde.intensity = 1.0;
        this.horde.phase = 'peak';
        // It runs in bit by bit: who has to leave early keeps what is in.
        let full = true;
        for (const id of this.friendlyIds) {
          const v = this.w.fleet.list[id];
          if (v && v.live && !v.s[T.DEAD]) { v.s[T.FUEL] = Math.min(1, v.s[T.FUEL] + DT / FUEL_PUMP_S); if (v.s[T.FUEL] < 1) full = false; if (this.w.tick % 30 === 0) v.changed = this.w.tick; }
        }
        if (full) {
          this.pumpT = 0;
          this.refillFlares(2);
          this.visited.add(stop.id);
          this.saveHere(stop.z, stop.chunk, stop.id);
        }
      } else if (stop.kind === 'trader' && halted && Math.abs(dz) < 48 && Math.abs(refX - stop.x) < 55) {
        // Garage/Shop: repair trucks & refuel + save checkpoint
        if (this.scrap >= 10) {
          this.scrap -= 10;
          for (const id of this.friendlyIds) {
            const v = this.w.fleet.list[id];
            if (!v || !v.live || v.s[T.DEAD]) continue;
            v.s[T.FUEL] = Math.min(1, v.s[T.FUEL] + CAN); v.s[T.ENGINE] = Math.max(0, v.s[T.ENGINE] - 0.6); v.s[T.RADIATOR] = Math.max(0, v.s[T.RADIATOR] - 0.6);
            for (let k = 0; k < 4; k++) v.s[W0 + k * WN + TW.FLAT] = Math.max(0, v.s[W0 + k * WN + TW.FLAT] - 0.6);
            v.hull = Math.min(1, v.hull + 0.5); v.changed = this.w.tick;
          }
        }
        this.refillFlares(2);
        this.visited.add(stop.id);
        this.saveHere(stop.z, stop.chunk, stop.id);
      } else if (stop.kind === 'camp' && Math.abs(dz) < 45 && Math.abs(refX - stop.x) < 55) {
        // The nest fights back for as long as it takes to set alight.
        if (halted) { burning = true; this.burnT += DT; this.horde.intensity = 1; if (this.burnT >= NEST_S) { this.burnT = 0; const x = stop.x - this.land.originX * CHUNK, z = stop.z - this.land.originZ * CHUNK; this.w.event(Ev.BROKE, 255, 0, 9, 1, x, this.land.height(x, z) + 1.5, z, 0, 0); this.burnNest(stop.id); } }
      } else if (stop.kind === 'wreck' && halted && Math.abs(dz) < 42) {
        // Shop/salvage supplies: scrap, flares & battery top-off
        this.scrap += 18 + stop.tier * 5;
        this.refillFlares(2);
        for (const p of this.w.players) if (p.team === 0 && p.s.alive) p.s.power = Math.min(100, p.s.power + 35);
        this.visited.add(stop.id);
      } else if (stop.kind === 'town' && refZ >= stop.z + CHUNK * 0.95) {
        this.visited.add(stop.id);
        this.scrap += 12;
        this.refillFlares(2);
        this.saveHere(stop.z + CHUNK * 0.95, stop.chunk + 1, stop.id);
      }
    }
    if (!burning) this.burnT = 0;
    if (!pumpingNow && this.pumpT > 0) this.pumpT = Math.max(0, this.pumpT - DT * 0.5);
  }

  private tickSetPieces(refX: number, refZ: number): void {
    for (const sp of this.setPieces) {
      if (sp.used || this.setPieceTriggered.has(sp.id)) continue;
      if (refZ < sp.z - 80 || refZ > sp.z + 60) continue;
      this.setPieceTriggered.add(sp.id);
      // 3 s telegraphed cue before the set piece kicks in!
      this.note(Note.REINFORCED, sp.id + 1);
      if (sp.kind === 'bridge-collapse') {
        // Wait until rear friendly truck is onto the bridge (or announce immediately for 1 truck).
        this.bridge = planBridgeCollapse(sp.id, sp.z - 36, this.w.tick);
        sp.used = true;
      } else if (sp.kind === 'overpass-waterfall' || sp.kind === 'field-stampede' || sp.kind === 'dark-tunnel') {
        sp.used = true;
        const lx = sp.x - this.land.originX * CHUNK, lz = sp.z - this.land.originZ * CHUNK;
        const count = sp.kind === 'field-stampede' ? 14 : 9;
        for (let i = 0; i < count; i++) {
          const sx = lx + (sp.kind === 'field-stampede' ? -38 + i * 5 : (i - 4) * 3);
          const sz = lz + (sp.kind === 'dark-tunnel' ? 12 + i * 4 : 25 + (i % 4) * 5);
          this.horde.spawn(sx, this.land.height(sx, sz) + (sp.kind === 'overpass-waterfall' ? 4 : 0), sz, i === 0 ? ZKind.LEAPER : ZKind.RUNNER);
        }
      }
      void refX;
    }

    // Check bridge collapse span drops: drop any ground body standing on a collapsed span!
    if (this.bridge) {
      const b = this.bridge;
      for (let s = 0; s < BRIDGE_SPANS; s++) {
        if (!bridgeSpanSolid(b, s, this.w.tick)) {
          // Span `s` has dropped on this exact deterministic tick on both server and client!
          const sz0 = b.startZ + s * b.spanLength, sz1 = sz0 + b.spanLength;
          for (const z of this.horde.list) {
            if (!z.live) continue;
            const wz = this.worldZOf(z.z);
            if (wz >= sz0 && wz <= sz1 && Math.abs(this.worldXOf(z.x) - this.road.x(wz)) < 8) {
              z.live = false; z.state = ZState.DEAD; z.changed = this.w.tick;
            }
          }
        }
      }
      if (this.w.tick > b.dropTicks[b.dropTicks.length - 1] + TELEGRAPH_TICKS) this.bridge = null;
    }
  }

  private tickHoldout(refX: number, refZ: number): void {
    this.holdElapsed += DT;
    this.view.progress = clamp(this.holdElapsed / this.holdDuration, 0, 1);
    this.view.timer = Math.max(0, Math.ceil(this.holdDuration - this.holdElapsed));
    this.horde.intensity = 1.0;
    this.horde.phase = 'peak';
    void refX; void refZ;
    if (this.holdElapsed >= this.holdDuration) {
      this.view.phase = RoadPhase.WON;
      this.view.progress = 1;
      this.view.timer = 0;
      this.horde.clear();
      this.note(Note.WON, 0);
    }
  }

  private refillFlares(add: number): void {
    for (const id of this.friendlyIds) {
      const v = this.w.fleet.list[id];
      if (v?.live && !v.s[T.DEAD]) { v.s[T.FLARES] = Math.min(8, Math.round(v.s[T.FLARES]) + add); v.changed = this.w.tick; }
    }
  }

  private saveHere(worldZ: number, chunk: number, stopId: number): void {
    this.checkpoints++;
    this.checkpoint = this.captureCheckpoint(worldZ, chunk, stopId);
    if (!this.weekly) this.onCheckpoint(this.checkpoint);
    this.w.pods?.checkpoint();
    this.note(Note.GO, stopId + 1);
  }

  private note(kind: number, value: number): void {
    const p = this.w.players.find((q) => q.team === 0 && q.s.alive) ?? this.w.players[0];
    if (p) this.w.event(Ev.NOTE, p.id, 0, kind, value, p.s.x, p.s.y, p.s.z, 0, 0);
  }
}
