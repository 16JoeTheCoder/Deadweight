// Slice 9 Stage 2 & 3: Dead Road trip director — Open Road overrun by the dead instead of raiders!
// Loud 25 s fuel pumping, shops, garages (8 truck upgrades), flesh nests (burning slows fusion clock),
// driver fatigue heat (warns at 6 min), telegraphed set pieces (bridge collapse, waterfall, stampede,
// tanker chain, dark tunnel), rescue-first crew bots, and Home Gate Holdout with Landslide!
import { isHead } from './arsenal.ts';
import { Ev, FULL_BODY_MASK, Move, Note, placeOf } from './contracts.ts';
import { Pilot, boardTruck } from './driver.ts';
import { CHUNK } from './frame.ts';
import type { Highway } from './gen/highway.ts';
import { networkOf, type RoadNetwork, type TripLength } from './gen/network.ts';
import {
  BRIDGE_SPANS, TELEGRAPH_TICKS, bridgeSpanSolid, planBridgeCollapse, planSetPieces,
  type BridgeCollapse, type SetPiece,
} from './gen/setpieces.ts';
import { Horde, ZKind, ZState, tagWalls } from './horde.ts';
import type { Land } from './land.ts';
import { clamp, wrapAngle } from './math.ts';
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
/** Seconds to pump a full tank at a Dead Road fuel station (loud!). */
export const FUEL_PUMP_S = 25;

interface DeadBot {
  p: Player;
  pilot: Pilot;
  preferTruck: number;
  yaw: number;
  pitch: number;
}

export class DeadRoad {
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
  /** Last saved Save v4 checkpoint. */
  checkpoint: OpenCheckpoint;
  onCheckpoint: (cp: OpenCheckpoint) => void = () => {};

  private readonly bots: DeadBot[] = [];
  private readonly visited = new Set<number>();
  private readonly setPieceTriggered = new Set<number>();
  private readonly tankerHits = new Map<number, number>();
  private holdElapsed = 0;
  private readonly holdDuration: number;
  private resumeTimer = -1;
  private readonly startTrucks: number;

  constructor(
    w: World,
    land: Land,
    road: Highway,
    length: TripLength,
    friendlyIds: number[],
    opts: { bots?: boolean; checkpoint?: OpenCheckpoint } = {},
  ) {
    this.w = w;
    this.land = land;
    this.road = road;
    this.length = length;
    this.network = networkOf(road, length);
    this.friendlyIds = [...friendlyIds];
    this.startTrucks = friendlyIds.length;
    this.holdDuration = length === 'long' ? 95 : 70;

    this.horde = w.horde = new Horde(w, road.seed);
    this.horde.longTrip = length === 'long';
    this.setPieces = planSetPieces(road, length);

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

    if (opts.bots !== false) this.spawnCrewBots();
    this.view.phase = RoadPhase.SNEAK;
  }

  private worldZOf(localZ: number): number { return localZ + this.land.originZ * CHUNK; }
  private worldXOf(localX: number): number { return localX + this.land.originX * CHUNK; }

  private spawnCrewBots(): void {
    const wantTotal = this.startTrucks >= 2 ? 6 : 5;
    const existing = this.w.players.filter((p) => p.team === 0).length;
    for (let i = 0; i < Math.max(0, wantTotal - existing); i++) {
      const preferTruck = this.startTrucks >= 2 && i >= 2 ? this.friendlyIds[1] : this.friendlyIds[0];
      const v = this.w.fleet.list[preferTruck];
      const bx = v ? v.s[T.X] + (i & 1 ? 2.4 : -2.4) : -2.6;
      const bz = v ? v.s[T.Z] - 2 - i * 1.2 : 36;
      const pilot = new Pilot();
      pilot.road = this.road; pilot.speed = 24;
      const bot: DeadBot = { p: null as unknown as Player, pilot, preferTruck, yaw: 0, pitch: 0 };
      const p = this.w.add(0, { x: bx, y: this.land.height(bx, bz), z: bz, yaw: 0 }, (pl, world) => this.stepBot(bot, pl, world));
      bot.p = p;
      this.bots.push(bot);
      if (v && v.live && !v.s[T.DEAD]) {
        const order = preferTruck === this.friendlyIds[0]
          ? [Seat.GUNNER, Seat.PASSENGER, Seat.LEFT, Seat.RIGHT, Seat.REAR]
          : [Seat.DRIVER, Seat.GUNNER, Seat.PASSENGER, Seat.LEFT, Seat.RIGHT, Seat.REAR];
        for (const seat of order) if (v.seats[seat] < 0 && this.w.fleet.enter(p, v, seat)) break;
      }
    }
  }

  /** Crew bot AI: drives truck #2 in convoy, puts RESCUES FIRST (shooting zombies pinning allies), clears clingers, shoots horde. */
  private stepBot(bot: DeadBot, p: Player, w: World): void {
    const cmd = p.cmd;
    cmd.mx = cmd.mz = cmd.buttons = cmd.drive = 0;
    if (!p.s.alive) return;
    if (p.s.pinned > 0) {
      // Bot taps JUMP to struggle against a single pin!
      if (w.tick % 10 === 0) cmd.buttons |= 1; // Btn.JUMP
      return;
    }
    if (p.s.seat) {
      const v = w.fleet.of(p);
      if (!v) return;
      const seat = placeOf(p.s.seat);
      if (seat === Seat.DRIVER) {
        const lead = this.leadFriendlyTruck();
        if (lead && lead.id !== v.id) { bot.pilot.role = 'convoy'; bot.pilot.target = lead.id; bot.pilot.speed = 27; }
        else { bot.pilot.role = this.view.phase === RoadPhase.HOLD ? 'stop' : 'road'; bot.pilot.speed = 24; }
        bot.pilot.step(p, v, w, cmd);
        return;
      }
      // Seated gunner/passenger: prioritize pinning zombies (rescue first!), then clinging zombies, then nearest zombie!
      const target = this.pickZombieTarget(p.s.x, p.s.z, 95);
      if (target) {
        const dx = target.x - p.s.x, dy = (target.y + 1.35) - (p.s.y + 1.6), dz = target.z - p.s.z;
        const d = Math.hypot(dx, dz) || 1;
        bot.yaw = wrapAngle(Math.atan2(dx, dz));
        bot.pitch = clamp(-Math.atan2(dy, d), -0.9, 0.7);
        cmd.yaw = bot.yaw; cmd.pitch = bot.pitch;
        if (d < 2.8 && target.state === ZState.CLING && w.tick % 18 === 0) cmd.buttons |= 256; // Btn.KICK shove
        else if (w.tick % 8 < 5) cmd.buttons |= 8; // Btn.FIRE
      }
      return;
    }
    const targetTruck = this.leadFriendlyTruck();
    if (targetTruck && targetTruck.seats.some((s) => s < 0) && boardTruck(p, targetTruck, w, cmd)) return;
    const z = this.pickZombieTarget(p.s.x, p.s.z, 75);
    if (z) {
      const dx = z.x - p.s.x, dy = (z.y + 1.35) - (p.s.y + 1.5), dz = z.z - p.s.z;
      cmd.yaw = Math.atan2(dx, dz);
      cmd.pitch = clamp(-Math.atan2(dy, Math.hypot(dx, dz) || 1), -0.9, 0.9);
      if (w.tick % 10 < 5) cmd.buttons |= 8;
    }
  }

  /** Rescues first: zombies pinning a friendly always beat non-pinning zombies! */
  private pickZombieTarget(x: number, zPos: number, maxRange: number) {
    let best = null as (typeof this.horde.list)[number] | null;
    let bestScore = -1e9;
    for (let i = 0; i < this.horde.list.length; i++) {
      const z = this.horde.list[i];
      if (!z.live) continue;
      const d = Math.hypot(z.x - x, z.z - zPos);
      if (d > maxRange) continue;
      const score = (z.state === ZState.PIN ? 500 : z.state === ZState.CLING ? 220 : z.kind >= ZKind.YOKE ? 120 : 0) - d;
      if (score > bestScore) { bestScore = score; best = z; }
    }
    return best;
  }

  private leadFriendlyTruck(): Vehicle | null {
    let best: Vehicle | null = null;
    for (const id of this.friendlyIds) {
      const v = this.w.fleet.list[id];
      if (v && v.live && !v.s[T.DEAD] && (!best || v.s[T.Z] > best.s[T.Z])) best = v;
    }
    return best;
  }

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
    return {
      length: this.length,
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
    };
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
  }

  tick(): void {
    const { w } = this;
    this.seconds += DT;
    const lead = this.leadFriendlyTruck();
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
      for (const b of this.bots) {
        if (b.p.s.alive && isHead(b.p) && human && !human.s.seat && Math.hypot(b.p.s.x - human.s.x, b.p.s.z - human.s.z) < 6) w.arsenal.lift(human, b.p);
      }
    }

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
    let pumpingNow = false;
    for (let i = 0; i < this.network.stops.length; i++) {
      const stop = this.network.stops[i];
      const dz = stop.z - refZ;
      if (dz > 220) break;
      if (dz < -200) continue;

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

      if (stop.kind === 'fuel' && Math.abs(dz) < 48 && Math.abs(refX - stop.x) < 55) {
        // Loud 25 s fuel pumping draws horde streams!
        pumpingNow = true;
        this.pumpT += DT;
        this.horde.intensity = 1.0;
        this.horde.phase = 'peak';
        if (this.pumpT >= FUEL_PUMP_S || speed > 14) {
          for (const id of this.friendlyIds) {
            const v = this.w.fleet.list[id];
            if (v && v.live && !v.s[T.DEAD]) { v.s[T.FUEL] = 1; v.changed = this.w.tick; }
          }
          this.pumpT = 0;
          this.visited.add(stop.id);
          this.saveHere(stop.z, stop.chunk, stop.id);
        }
      } else if (stop.kind === 'trader' && Math.abs(dz) < 48 && Math.abs(refX - stop.x) < 55) {
        // Garage/Shop: repair trucks & refuel + save checkpoint
        if (this.scrap >= 10) {
          this.scrap -= 10;
          for (const id of this.friendlyIds) {
            const v = this.w.fleet.list[id];
            if (!v || !v.live || v.s[T.DEAD]) continue;
            v.s[T.FUEL] = 1; v.s[T.ENGINE] = Math.max(0, v.s[T.ENGINE] - 0.6); v.s[T.RADIATOR] = Math.max(0, v.s[T.RADIATOR] - 0.6);
            for (let k = 0; k < 4; k++) v.s[W0 + k * WN + TW.FLAT] = Math.max(0, v.s[W0 + k * WN + TW.FLAT] - 0.6);
            v.hull = Math.min(1, v.hull + 0.5); v.changed = this.w.tick;
          }
        }
        this.visited.add(stop.id);
        this.saveHere(stop.z, stop.chunk, stop.id);
      } else if (stop.kind === 'camp' && Math.abs(dz) < 45 && Math.abs(refX - stop.x) < 55) {
        // Flesh nest beside the road: passing/clearing burns it & slows fusion clock!
        this.burnNest(stop.id);
      } else if (stop.kind === 'wreck' && Math.abs(dz) < 42) {
        // Shop/salvage supplies: scrap & battery top-off
        this.scrap += 18 + stop.tier * 5;
        for (const p of this.w.players) if (p.team === 0 && p.s.alive) p.s.power = Math.min(100, p.s.power + 35);
        this.visited.add(stop.id);
      } else if (stop.kind === 'town' && refZ >= stop.z + CHUNK * 0.95) {
        this.visited.add(stop.id);
        this.scrap += 12;
        this.saveHere(stop.z + CHUNK * 0.95, stop.chunk + 1, stop.id);
      }
    }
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

  private saveHere(worldZ: number, chunk: number, stopId: number): void {
    this.checkpoints++;
    this.checkpoint = this.captureCheckpoint(worldZ, chunk, stopId);
    this.onCheckpoint(this.checkpoint);
    this.note(Note.GO, stopId + 1);
  }

  private note(kind: number, value: number): void {
    const p = this.w.players.find((q) => q.team === 0 && q.s.alive) ?? this.w.players[0];
    if (p) this.w.event(Ev.NOTE, p.id, 0, kind, value, p.s.x, p.s.y, p.s.z, 0, 0);
  }
}
