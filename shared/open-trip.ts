// Open Road trip director (Stages 4 & 5): crew bots, stops (towns, fuel stations, traders, wrecks, roadblocks, raider camps,
// home gate holdout), checkpoints (Save v3), truck loss handling, enemy vehicles (raider technicals & light bikes/buggies),
// and heat-driven pursuit. Deterministic from seed, 60 Hz, runs in shared/ on the server.
import { isHead } from './arsenal.ts';
import { FUEL_PUMP_S } from './battery.ts';
import { Errands } from './errands.ts';
import { ahead, awaits, catchUp, handOver, patchUp, takeWheel } from './crew.ts';
import { Ev, FULL_BODY_MASK, Move, Note, placeOf } from './contracts.ts';
import { Pilot, boardTruck, rideShoot, type PilotRole } from './driver.ts';
import { CHUNK } from './frame.ts';
import { PRESETS, STOCK, encode, loadout, type Loadout } from './gunsmith.ts';
import { networkOf, type RoadNetwork, type RoadStop, type TripLength } from './gen/network.ts';
import type { Highway } from './gen/highway.ts';
import { Happenings, type Guard, type HapHost } from './happenings.ts';
import { Roadblocks } from './roadblocks.ts';
import type { Land } from './land.ts';
import { clamp, nextSeed, rand } from './math.ts';
import { newRoadView, RoadPhase, type OpenCheckpoint, type RoadView, type SavedTruck } from './road-types.ts';
import { DT } from './tuning.ts';
import { Seat, T, TW, W0, WN, axesOf, newTruck, speedOf } from './truck.ts';
import { HABITS, LOOKS, Look, MOUNTS, soundKit, tune } from './upgrades.ts';
import type { Vehicle } from './fleet.ts';
import type { Player, World } from './world.ts';

const RAIDER_KIT: Loadout = loadout([encode(PRESETS[3].build), encode(PRESETS[6].build), encode(STOCK[2])])!;
/** What a tower's watch carries, and how long it takes over each shot, in ticks: the glint is seen for the last of it. */
const RAIDER_SCOPE: Loadout = loadout([encode(PRESETS[7].build), encode(PRESETS[6].build), encode(STOCK[2])])!;
const SCOPE = 230, GLINT = 90;
const RAIDER_HEAVY: Loadout = loadout([encode(PRESETS[4].build), encode(PRESETS[6].build), encode(STOCK[2])])!;

/** Number of starting trucks for `players` humans: 1–4 -> 1 truck, 5–6 -> 2 trucks; `force` overrides for tests. */
export function trucksFor(players: number, force?: number): number {
  if (force === 1 || force === 2) return force;
  return players >= 5 ? 2 : 1;
}

/** Serialize one truck (including fuel, all 9 part wears, 6 glass panes, up to 32 dents, and Slice 12 kit/looks/habits/trophies/radio). */
export function saveTruck(v: Vehicle): SavedTruck {
  const s = v.s;
  return {
    live: v.live && !s[T.DEAD],
    kind: v.kind,
    fuel: +s[T.FUEL].toFixed(2),
    charge: +s[T.CHARGE].toFixed(2),
    hull: +v.hull.toFixed(3),
    belt: Math.round(v.belt),
    armOwner: v.armOwner,
    wear: [
      +s[T.ENGINE].toFixed(3), +s[T.RADIATOR].toFixed(3), +s[T.SUMP].toFixed(3), +s[T.CLUTCH].toFixed(3), +s[T.TANK].toFixed(3),
      +s[W0 + TW.FLAT].toFixed(3), +s[W0 + WN + TW.FLAT].toFixed(3), +s[W0 + 2 * WN + TW.FLAT].toFixed(3), +s[W0 + 3 * WN + TW.FLAT].toFixed(3),
    ],
    glass: Array.from(v.glass),
    dents: v.dents.slice(0, 32).map((d) => [+d.x.toFixed(3), +d.y.toFixed(3), +d.z.toFixed(3), +d.nx.toFixed(3), +d.ny.toFixed(3), +d.nz.toFixed(3), +d.e.toFixed(2)]),
    kit: Array.from(v.kit),
    looks: Array.from(v.looks),
    habits: Array.from(v.habits, (h) => +h.toFixed(2)),
    trophies: v.looks[Look.TROPHY],
    radio: v.radio & 3,
    flares: Math.max(0, Math.min(20, Math.round(s[T.FLARES]))),
    lost: s[T.LOST] & 255,
    lamps: [+s[T.LAMP_L].toFixed(2), +s[T.LAMP_R].toFixed(2)],
    plough: Math.max(0, Math.min(2, Math.round(s[T.PLOUGH]))),
    shells: Math.max(0, Math.min(4, s[T.SHELLS] + Number(s[T.BREECH] > 0))),
    socketOwner: v.socketOwner,
  };
}

/** Restore a truck's state, wear, glass, dents, upgrades, looks, habits, trophies, and radio from a saved checkpoint. */
export function restoreTruck(v: Vehicle, saved: SavedTruck, x: number, y: number, z: number, yaw: number, tick: number): void {
  v.live = saved.live;
  v.kind = saved.kind;
  v.s.set(newTruck(x, y, z, yaw));
  v.s[T.FUEL] = saved.fuel;
  v.s[T.CHARGE] = saved.charge ?? 1;
  v.s[T.DEAD] = saved.live ? 0 : 1;
  v.s[T.ENGINE] = saved.wear[0] ?? 0;
  v.s[T.RADIATOR] = saved.wear[1] ?? 0;
  v.s[T.SUMP] = saved.wear[2] ?? 0;
  v.s[T.CLUTCH] = saved.wear[3] ?? 0;
  v.s[T.TANK] = saved.wear[4] ?? 0;
  for (let i = 0; i < 4; i++) v.s[W0 + i * WN + TW.FLAT] = saved.wear[5 + i] ?? 0;
  for (let i = 0; i < 6; i++) { v.glass[i] = saved.glass[i] ?? 0; v.paneHurt[i] = v.glass[i] * 60; }
  v.hull = saved.hull;
  v.fire = 0;
  v.belt = saved.belt;
  v.armOwner = -1;
  v.dents.length = 0;
  for (const d of saved.dents) v.dents.push({ x: d[0], y: d[1], z: d[2], nx: d[3], ny: d[4], nz: d[5], e: d[6], at: tick });
  const kit = saved.kit ? soundKit(saved.kit) : null;
  for (let m = 0; m < MOUNTS; m++) v.kit[m] = kit ? kit[m] : 0;
  for (let k = 0; k < LOOKS; k++) v.looks[k] = saved.looks ? (saved.looks[k] ?? 0) : 0;
  if (saved.trophies !== undefined) v.looks[Look.TROPHY] = saved.trophies;
  for (let h = 0; h < HABITS; h++) v.habits[h] = saved.habits ? (saved.habits[h] ?? 0) : 0;
  v.radio = (saved.radio ?? 0) & 3;
  v.s[T.FLARES] = saved.flares ?? 4;
  v.s[T.LOST] = (saved.lost ?? 0) & 255;
  v.s[T.LAMP_L] = saved.lamps?.[0] ?? 1;
  v.s[T.LAMP_R] = saved.lamps?.[1] ?? 1;
  v.s[T.PLOUGH] = saved.plough ?? 0;
  v.s[T.SHELLS] = saved.shells ?? 4;
  v.socketOwner = -1;
  v.docked = -1; v.dockMount = -1;
  tune(v.s, v.kit, v.habits);
  v.changed = v.touched = v.moved = tick;
  axesOf(v.s, v.axes);
}

/** Max enemy vehicles and enemy foot/crew bodies active simultaneously (matches Slice 8 budgets). */
const MAX_ENEMY_VEHICLES = 4, MAX_ENEMY_BODIES = 24;
/** Scrap cost per full repair cycle via Fleet.pay. */
const MEND_SCRAP = 4;

interface EnemyUnit extends Guard {
  /** Belongs to a happening: no concern of those who hunt. */
  place?: boolean; set?: boolean;
  pilot: Pilot | null;
  gun: { yaw: number; pitch: number; burst: number; rest: number };
  homeZ: number;
  pursuer: boolean;
  fireCd: number;
}
const PLAIN = { calm: false, post: false, scope: false, glint: 0 };

interface CrewBot {
  p: Player;
  pilot: Pilot;
  gun: { yaw: number; pitch: number; burst: number; rest: number };
  preferTruck: number;
}

export class OpenTrip implements HapHost {
  readonly w: World;
  readonly land: Land;
  readonly road: Highway;
  readonly network: RoadNetwork;
  readonly length: TripLength;
  readonly view: RoadView = newRoadView();
  /** Friendly trucks (indices into w.fleet.list, always the first 1 or 2). */
  readonly friendlyIds: number[] = [];
  /** Current scrap pool for field repairs and traders. */
  scrap = 25;
  /** Current heat 0..100 (drives raider pursuit). */
  heat = 0;
  /** Elapsed trip seconds. */
  seconds = 0;
  /** Last saved checkpoint (restored if all friendly trucks are lost or server restarts). */
  checkpoint: OpenCheckpoint;
  /** Called whenever a checkpoint is saved (e.g. room persists Save v3 to disk). */
  onCheckpoint: (cp: OpenCheckpoint) => void = () => {};
  /** Count of stops visited, checkpoints saved, enemies spawned, and checkpoint resumes (for tests/telemetry). */
  checkpoints = 0;
  resumes = 0;
  stopsCleared = 0;
  enemiesKilled = 0;

  private seed: number;
  private readonly crewBots: CrewBot[] = [];
  private readonly enemies: EnemyUnit[] = [];
  private readonly enemyTrucks = new Set<number>();
  private readonly visited = new Set<number>();
  private readonly spawnedStops = new Set<number>();
  private readonly known = Array.from({ length: 64 }, () => ({ x: 0, y: 0, z: 0, vx: 0, vz: 0, visible: false, since: 0 }));
  private pursuitCd = 8;
  private quietS = 0;
  private holdWaveCd = 0;
  private holdDuration: number;
  private holdElapsed = 0;
  private resumeTimer = -1;
  private readonly startTrucks: number;
  private readonly botsOn: boolean;
  private readonly threatsOn: boolean;
  readonly weekly: boolean;
  private readonly crateStops = new Set<number>();
  readonly errands: Errands;
  /** What lies between the stops. */
  readonly happenings: Happenings;
  readonly roadblocks: Roadblocks;

  constructor(
    w: World,
    land: Land,
    road: Highway,
    length: TripLength,
    friendlyIds: number[],
    opts: { bots?: boolean; threats?: boolean; checkpoint?: OpenCheckpoint; startScrap?: number; weekly?: boolean } = {},
  ) {
    this.w = w;
    this.land = land;
    this.road = road;
    this.length = length;
    this.network = networkOf(road, length);
    this.errands = new Errands(w, land, road, this.network);
    this.friendlyIds = [...friendlyIds];
    this.happenings = new Happenings(w, land, road, this);
    this.roadblocks = new Roadblocks(w, land, road, this);
    this.startTrucks = friendlyIds.length;
    this.botsOn = opts.bots ?? true;
    this.threatsOn = opts.threats ?? true;
    this.weekly = Boolean(opts.weekly ?? opts.checkpoint?.weekly);
    this.seed = nextSeed(road.seed ^ 0x4f70656e);
    this.scrap = opts.startScrap ?? 25;
    this.holdDuration = length === 'story' ? 110 : length === 'long' ? 95 : 70;

    // Wire field repair scrap cost to Open Road scrap pool.
    w.fleet.pay = (p: Player) => {
      if (p.team !== 0) return true;
      if (this.scrap < MEND_SCRAP) return false;
      this.scrap -= MEND_SCRAP;
      return true;
    };

    if (opts.checkpoint) {
      this.checkpoint = opts.checkpoint;
      this.applyCheckpoint(opts.checkpoint);
    } else {
      this.checkpoint = this.captureCheckpoint(40, 0, -1);
    }

    if (this.botsOn) this.spawnCrewBots();
    this.view.phase = RoadPhase.SNEAK;
  }

  private rnd(): number { this.seed = nextSeed(this.seed); return rand(this.seed); }

  private worldZOf(localZ: number): number { return localZ + this.land.originZ * CHUNK; }
  private worldXOf(localX: number): number { return localX + this.land.originX * CHUNK; }

  /** Spawn friendly crew bots to fill seats (total crew = 5 for 1 truck, 6 for 2 trucks). */
  private spawnCrewBots(): void {
    const wantTotal = this.startTrucks >= 2 ? 6 : 5;
    const existing = this.w.players.filter((p) => p.team === 0).length;
    const toSpawn = Math.max(0, wantTotal - existing);
    for (let i = 0; i < toSpawn; i++) {
      const preferTruck = this.startTrucks >= 2 && i >= 2 ? this.friendlyIds[1] : this.friendlyIds[0];
      const v = this.w.fleet.list[preferTruck];
      const bx = v ? v.s[T.X] + (i & 1 ? 2.4 : -2.4) : -2.6;
      const bz = v ? v.s[T.Z] - 2 - i * 1.2 : 36;
      const by = this.land.height(bx, bz);
      const pilot = new Pilot();
      pilot.road = this.road;
      pilot.speed = 24;
      const bot: CrewBot = { p: null as unknown as Player, pilot, gun: { yaw: 0, pitch: 0, burst: 0, rest: 0 }, preferTruck };
      const p = this.w.add(0, { x: bx, y: by, z: bz, yaw: 0 }, (pl, world) => this.stepCrewBot(bot, pl, world));
      bot.p = p;
      this.crewBots.push(bot);
      // Board gunner/passenger/bed on truck 0, or driver/gunner/bed on truck 1 (never steal seat 0 of truck 0 from human!).
      if (v && v.live && !v.s[T.DEAD]) {
        const order = preferTruck === this.friendlyIds[0]
          ? [Seat.GUNNER, Seat.PASSENGER, Seat.LEFT, Seat.RIGHT, Seat.REAR]
          : [Seat.DRIVER, Seat.GUNNER, Seat.PASSENGER, Seat.LEFT, Seat.RIGHT, Seat.REAR];
        for (const seat of order) {
          if (v.seats[seat] < 0 && this.w.fleet.enter(p, v, seat)) break;
        }
      }
    }
  }

  /** A newcomer becomes one of the crew; whoever leaves is carried on by a machine. */
  take(own: Player | null = null): Player | undefined { return handOver(this.crewBots, own); }
  give(p: Player): void {
    const pilot = new Pilot(); pilot.road = this.road; pilot.speed = 24;
    const bot: CrewBot = { p, pilot, gun: { yaw: p.s.yaw, pitch: 0, burst: 0, rest: 0 }, preferTruck: this.friendlyIds[0] };
    p.brain = (pl, world) => this.stepCrewBot(bot, pl, world);
    this.crewBots.push(bot);
  }

  private stepCrewBot(bot: CrewBot, p: Player, w: World): void {
    const cmd = p.cmd;
    cmd.mx = cmd.mz = cmd.buttons = cmd.drive = 0;
    if (!p.s.alive) return;
    if (isHead(p)) {
      const v = w.fleet.of(p);
      if (v && w.pods?.steers(p)) { bot.pilot.role = 'road'; bot.pilot.speed = 9; bot.pilot.step(p, v, w, cmd); }
      return;
    }
    if (p.s.pinned <= 0 && (w.batteries?.assist(p) || this.errands.assist(p) || w.looseParts.assist(p, this.leadFriendlyTruck(), this.crewBots))) return;
    if (p.s.seat) {
      const v = w.fleet.of(p);
      if (!v) return;
      const seat = placeOf(p.s.seat);
      if (seat === Seat.DRIVER) {
        // Truck 1 follows Truck 0 in convoy; Truck 0 drives forward if a bot took over driving (e.g. human moved to gunner).
        const lead = this.leadFriendlyTruck();
        if (lead && lead.id !== v.id) {
          bot.pilot.role = 'convoy';
          bot.pilot.target = lead.id;
          bot.pilot.speed = 28;
        } else {
          // Stop if holding at Home Gate; otherwise cruise highway
          bot.pilot.role = this.view.phase === RoadPhase.HOLD || awaits(w, v) || this.errands.limit <= 0 ? 'stop' : 'road';
          bot.pilot.speed = Math.min(24, this.errands.limit);
          bot.pilot.lane = this.happenings.lane;
        }
        bot.pilot.step(p, v, w, cmd);
      } else {
        const foe = this.nearestEnemy(p.s.x, p.s.z, 130);
        if (foe) {
          this.known[foe.id].x = foe.s.x;
          this.known[foe.id].y = foe.s.y;
          this.known[foe.id].z = foe.s.z;
          this.known[foe.id].vx = foe.s.vx;
          this.known[foe.id].vz = foe.s.vz;
          this.known[foe.id].visible = true;
          this.known[foe.id].since = 20;
          rideShoot(p, v, w, cmd, bot.gun, 0.85, foe.id, this.known);
        } else this.happenings.shoot(p, cmd);
      }
      return;
    }
    // On foot: if a friendly truck is alive and stopped/slow, board it (handling truck loss pile-in!).
    const target = this.pickBoardingTruck(bot.preferTruck);
    if (target) {
      if (boardTruck(p, target, w, cmd)) return;
    }
    // Otherwise shoot nearest visible enemy on foot.
    const foe = this.nearestEnemy(p.s.x, p.s.z, 85);
    if (foe) {
      const dx = foe.s.x - p.s.x, dy = (foe.s.y + 1.1) - (p.s.y + 1.5), dz = foe.s.z - p.s.z;
      cmd.yaw = Math.atan2(dx, dz);
      cmd.pitch = clamp(-Math.atan2(dy, Math.hypot(dx, dz) || 1), -0.9, 0.9);
      if (w.tick % 14 < 5) cmd.buttons = 8; // Btn.FIRE
    }
  }

  private pickBoardingTruck(preferId: number): Vehicle | null {
    const pref = this.w.fleet.list[preferId];
    if (pref && pref.live && !pref.s[T.DEAD] && pref.seats.some((s) => s < 0)) return pref;
    for (const id of this.friendlyIds) {
      const v = this.w.fleet.list[id];
      if (v && v.live && !v.s[T.DEAD] && v.seats.some((s) => s < 0)) return v;
    }
    return null;
  }

  private leadFriendlyTruck(): Vehicle | null {
    let best: Vehicle | null = null;
    for (const id of this.friendlyIds) {
      const v = this.w.fleet.list[id];
      if (v && v.live && !v.s[T.DEAD] && ahead(v, best)) best = v;
    }
    return best;
  }

  private nearestEnemy(x: number, z: number, maxRange: number): Player | null {
    let best: Player | null = null, bestD = maxRange * maxRange;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i].p;
      if (!e.s.alive || this.enemies[i].calm) continue;
      const dx = e.s.x - x, dz = e.s.z - z, d2 = dx * dx + dz * dz;
      if (d2 < bestD) { bestD = d2; best = e; }
    }
    return best;
  }

  private captureCheckpoint(worldZ: number, chunk: number, stopId: number): OpenCheckpoint {
    const trucks: SavedTruck[] = [];
    for (const id of this.friendlyIds) {
      const v = this.w.fleet.list[id];
      if (v) trucks.push(saveTruck(v));
    }
    const seats: [number, number][] = this.w.players.filter((p) => p.team === 0).slice(0, 6).map((p) => [p.s.powerId, Math.round(p.s.powerCd)]);
    const cp: OpenCheckpoint = {
      length: this.length,
      runLength: this.length,
      track: 'open',
      leg: Math.max(0, Math.floor((worldZ / Math.max(1, this.network.totalM)) * (this.length === 'story' ? 12 : this.length === 'long' ? 6 : 3))),
      distance: Math.max(0, Math.round(worldZ)),
      chunk: Math.max(0, chunk),
      stop: stopId,
      scrap: this.scrap,
      heat: Math.round(this.heat),
      seconds: Math.round(this.seconds),
      trucks,
      mode: 'open',
      seats,
      happened: this.happenings.saved(),
    };
    if (this.weekly) cp.weekly = true;
    return cp;
  }

  /** Restore the world, trucks, and crew to a saved checkpoint (used on server restart or losing the last truck). */
  applyCheckpoint(cp: OpenCheckpoint): void {
    const { w, land, road } = this;
    // Clear active enemies and enemy vehicles.
    this.clearEnemies();
    const targetChunk = Math.max(0, Math.floor(cp.distance / CHUNK));
    const zWorld = Math.max(40, cp.distance);
    const xWorld = road.x(zWorld);
    const ox = Math.round(xWorld / CHUNK), oz = targetChunk;
    w.shift(ox, oz);
    land.origin(ox, oz);
    const lx = xWorld - ox * CHUNK, lz = zWorld - oz * CHUNK;
    const yaw = Math.atan2(road.slope(zWorld), 1);

    // Ensure ground around checkpoint is loaded before placing trucks.
    const gy = road.height(xWorld, zWorld);
    for (let i = 0; i < this.friendlyIds.length; i++) {
      const v = w.fleet.list[this.friendlyIds[i]];
      if (!v) continue;
      const st = cp.trucks[i];
      // Evict riders before moving trucks.
      for (const sid of [...v.seats]) { const p = sid >= 0 ? w.byId(sid) : undefined; if (p) w.fleet.leave(p, false, true); }
      const tz = lz - i * 12, tx = road.x(zWorld - i * 12) - ox * CHUNK, ty = road.height(xWorld, zWorld - i * 12) + 0.08;
      if (st) {
        // If resuming after losing the last truck, ensure at least one truck is live with minimum fuel.
        const fixed: SavedTruck = { ...st, live: i === 0 ? true : st.live, hull: i === 0 ? Math.max(0.55, st.hull) : st.hull, fuel: Math.max(0.35, st.fuel) };
        restoreTruck(v, fixed, tx, ty, tz, yaw, w.tick);
      } else {
        v.live = true;
        v.s.set(newTruck(tx, ty, tz, yaw));
        v.hull = 1; v.fire = 0; v.changed = v.touched = v.moved = w.tick;
        axesOf(v.s, v.axes);
      }
    }

    // Revive and place friendly players next to / inside truck 0.
    let fi = 0;
    for (const p of w.players) {
      if (p.team !== 0) continue;
      w.restore(p);
      p.s.mask = FULL_BODY_MASK;
      p.s.x = lx - 2.6 + (fi % 3) * 1.4;
      p.s.y = gy + 0.25;
      p.s.z = lz - Math.floor(fi / 3) * 2.2;
      p.s.vx = p.s.vy = p.s.vz = 0;
      p.s.seat = 0; p.s.move = Move.GROUND;
      fi++;
    }
    this.scrap = cp.scrap;
    this.heat = cp.heat;
    this.seconds = cp.seconds;
    this.holdElapsed = 0;
    this.resumeTimer = -1;
    this.view.phase = RoadPhase.SNEAK;
    this.view.progress = clamp(cp.distance / this.network.totalM, 0, 1);
    this.happenings.restore(cp.happened); this.roadblocks.restore(cp.distance);
    w.pods?.reset(); this.errands.reset(); w.flares.reset(); w.thumper.reset(); w.noiseField.reset(); w.looseParts.reset();
  }

  private clearEnemies(): void {
    for (const u of this.enemies) if (this.w.byId(u.p.id)) this.w.remove(u.p.id);
    this.enemies.length = 0;
    for (const id of this.enemyTrucks) {
      const v = this.w.fleet.list[id];
      if (v && v.live) this.w.fleet.remove(v);
    }
    this.enemyTrucks.clear();
  }

  /** Step once per 60 Hz server tick (called from Open.tick). */
  tick(): void {
    const { w } = this;
    this.seconds += DT;
    const lead = this.leadFriendlyTruck();
    const human = w.players.find((p) => p.team === 0 && !p.brain && p.s.alive) ?? w.players.find((p) => p.team === 0 && p.s.alive);
    const refZ = lead ? this.worldZOf(lead.s[T.Z]) : human ? this.worldZOf(human.s.z) : 40;
    const refX = lead ? this.worldXOf(lead.s[T.X]) : human ? this.worldXOf(human.s.x) : 0;

    // 1. Check truck loss: if 2 trucks and 1 burns out, surviving bots pile into the other; if NONE left, resume at checkpoint!
    const liveTrucks = this.friendlyIds.filter((id) => {
      const v = w.fleet.list[id];
      return v && v.live && !v.s[T.DEAD];
    });
    const anyHumanAlive = w.players.some((p) => p.team === 0 && p.s.alive);
    if (liveTrucks.length === 0 || !anyHumanAlive) {
      if (this.resumeTimer < 0) {
        this.resumeTimer = 2.5;
        this.note(Note.HOLD, 0);
      } else {
        this.resumeTimer -= DT;
        if (this.resumeTimer <= 0) {
          this.resumes++;
          this.applyCheckpoint(this.checkpoint);
          return;
        }
      }
    } else {
      this.resumeTimer = -1;
      // If a crew bot is down to a head, lift them into glovebox / carrier if nearby.
      for (const b of this.crewBots) {
        if (!w.pods && b.p.s.alive && isHead(b.p) && human && !human.s.seat && Math.hypot(b.p.s.x - human.s.x, b.p.s.z - human.s.z) < 6) {
          w.arsenal.lift(human, b.p);
        }
      }
    }

    // 2. Somebody takes an empty wheel while a person rides.
    catchUp(w, lead, this.crewBots); takeWheel(w, lead, this.crewBots); patchUp(w, lead, this.crewBots, !!lead && w.tick % 6 === 0 && !!this.nearestEnemy(lead.s[T.X], lead.s[T.Z], 40));

    if (this.view.phase < RoadPhase.HOLD) this.errands.tick(lead, this.crewBots, refZ, !!lead && w.tick % 15 === 0 && !!this.nearestEnemy(lead.s[T.X], lead.s[T.Z], 90)); else this.errands.limit = Infinity;
    if (this.view.phase < RoadPhase.HOLD) { this.happenings.tick(lead, refZ); this.roadblocks.tick(lead, refZ); this.errands.limit = Math.min(this.errands.limit, this.happenings.limit, this.roadblocks.limit); }

    // 3. Stops & checkpoints along the highway.
    if (this.view.phase < RoadPhase.WON) {
      this.checkStops(refX, refZ, lead);
    }

    // 4. Home Gate Holdout finale.
    if (this.view.phase === RoadPhase.HOLD) {
      this.tickHoldout(refX, refZ);
    }

    // 5. Heat & enemy pursuit + cleanup (every 10 ticks to keep CPU minimal).
    if (this.threatsOn && w.tick % 10 === 0 && this.view.phase < RoadPhase.WON) {
      this.tickThreats(refX, refZ, lead);
    }

    // 6. Sync RoadView for client HUD.
    this.view.heat = Math.round(clamp(this.heat, 0, 100));
    if (this.view.phase !== RoadPhase.HOLD && this.view.phase < RoadPhase.WON) {
      this.view.progress = clamp(refZ / this.network.totalM, 0, 1);
      this.view.phase = this.heat >= 35 || this.enemyTrucks.size > 0 ? RoadPhase.ALARM : RoadPhase.SNEAK;
    }
    this.view.left = this.enemies.reduce((n, u) => n + (u.p.s.alive ? 1 : 0), 0);
  }

  private checkStops(refX: number, refZ: number, lead: Vehicle | null): void {
    const speed = lead ? Math.abs(speedOf(lead.s)) : 0;
    const ws = this.w.workshop;
    if (ws) ws.open.clear();
    for (let i = 0; i < this.network.stops.length; i++) {
      const stop = this.network.stops[i];
      const dz = stop.z - refZ;
      if (dz > 260) break;
      if (dz < -220) continue;

      if (ws && !this.crateStops.has(stop.id) && dz < 200 && dz > -40 && (stop.kind === 'trader' || stop.kind === 'wreck' || stop.kind === 'town')) {
        this.crateStops.add(stop.id);
        const side = stop.side || 1, wx = stop.x + side * 8, lx = wx - this.land.originX * CHUNK, lz = stop.z - this.land.originZ * CHUNK;
        const leg = Math.max(0, Math.floor((stop.z / Math.max(1, this.network.totalM)) * (this.length === 'story' ? 12 : this.length === 'long' ? 6 : 3)));
        ws.lay(lx, lz, stop.id, leg, stop.kind === 'trader' ? 3 : 2, stop.kind === 'trader');
      }
      if (ws && stop.kind === 'trader' && Math.abs(dz) < 55 && Math.abs(refX - stop.x) < 60 && speed < 2.5) {
        for (const id of this.friendlyIds) { const v = this.w.fleet.list[id]; if (v?.live && !v.s[T.DEAD]) ws.open.add(v.id); }
      }

      // Spawn stop defenders as convoy approaches within 210 m.
      if (this.threatsOn && !this.spawnedStops.has(stop.id) && dz < 210 && dz > -40) {
        this.spawnedStops.add(stop.id);
        this.populateStop(stop);
      }

      if (stop.kind === 'home' && refZ >= stop.z - 85 && this.view.phase !== RoadPhase.HOLD) {
        this.view.phase = RoadPhase.HOLD;
        this.view.wave = 1;
        this.holdElapsed = 0;
        this.holdWaveCd = 2;
        this.saveHere(stop.z - 60, stop.chunk, stop.id);
        this.note(Note.HOLD, 0);
        return;
      }

      if (this.visited.has(stop.id)) continue;

      if (stop.kind === 'fuel' && Math.abs(dz) < 48 && Math.abs(refX - stop.x) < 55 && speed < 2.5) {
        // Halted at the pumps: it runs in bit by bit, quicker than where the dead hear it. Full: a checkpoint.
        let full = true;
        for (const id of this.friendlyIds) {
          const v = this.w.fleet.list[id];
          if (v && v.live && !v.s[T.DEAD]) { v.s[T.FUEL] = Math.min(1, v.s[T.FUEL] + (DT * 2) / FUEL_PUMP_S); if (v.s[T.FUEL] < 1) full = false; if (this.w.tick % 30 === 0) v.changed = this.w.tick; }
        }
        if (!full) continue;
        this.refillFlares(2);
        this.visited.add(stop.id);
        this.stopsCleared++;
        this.saveHere(stop.z, stop.chunk, stop.id);
      } else if (stop.kind === 'trader' && Math.abs(dz) < 48 && Math.abs(refX - stop.x) < 55) {
        // Trader: spend 12 scrap if available to patch trucks & refuel; always saves checkpoint.
        if (this.scrap >= 12) {
          this.scrap -= 12;
          for (const id of this.friendlyIds) {
            const v = this.w.fleet.list[id];
            if (!v || !v.live || v.s[T.DEAD]) continue;
            v.s[T.FUEL] = Math.min(1, v.s[T.FUEL] + 0.3);
            v.s[T.ENGINE] = Math.max(0, v.s[T.ENGINE] - 0.5);
            v.s[T.RADIATOR] = Math.max(0, v.s[T.RADIATOR] - 0.5);
            v.s[T.SUMP] = Math.max(0, v.s[T.SUMP] - 0.5);
            v.s[T.CLUTCH] = Math.max(0, v.s[T.CLUTCH] - 0.5);
            v.s[T.TANK] = Math.max(0, v.s[T.TANK] - 0.5);
            for (let k = 0; k < 4; k++) v.s[W0 + k * WN + TW.FLAT] = Math.max(0, v.s[W0 + k * WN + TW.FLAT] - 0.5);
            v.hull = Math.min(1, v.hull + 0.45);
            v.belt = Math.max(v.belt, 100);
            v.changed = this.w.tick;
          }
        }
        this.refillFlares(2);
        this.visited.add(stop.id);
        this.stopsCleared++;
        this.saveHere(stop.z, stop.chunk, stop.id);
      } else if (stop.kind === 'wreck' && Math.abs(dz) < 42 && (speed < 14 || Math.abs(refX - stop.x) < 28)) {
        this.scrap += 16 + stop.tier * 6;
        this.refillFlares(2);
        this.visited.add(stop.id);
        this.stopsCleared++;
        this.note(Note.GO, this.scrap);
      } else if (stop.kind === 'town' && refZ >= stop.z + CHUNK * 0.95) {
        // Town exit saves checkpoint!
        this.visited.add(stop.id);
        this.stopsCleared++;
        this.scrap += 10 + stop.tier * 4;
        this.refillFlares(2);
        this.saveHere(stop.z + CHUNK * 0.95, stop.chunk + 1, stop.id);
      } else if ((stop.kind === 'checkpoint' || stop.kind === 'camp') && refZ >= stop.z + 55) {
        this.visited.add(stop.id);
        this.stopsCleared++;
        this.heat = Math.min(100, this.heat + 12);
        this.scrap += 8;
      }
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

  private populateStop(stop: RoadStop): void {
    if (stop.kind === 'fuel' || stop.kind === 'trader' || stop.kind === 'wreck' || stop.kind === 'home') return;
    const count = stop.kind === 'town' ? 5 + stop.tier : stop.kind === 'checkpoint' ? 4 + stop.tier : 3 + stop.tier;
    for (let i = 0; i < count; i++) {
      if (this.aliveEnemies() >= MAX_ENEMY_BODIES) break;
      const side = stop.side !== 0 ? stop.side : (i & 1 ? 1 : -1);
      const off = stop.kind === 'checkpoint' ? side * (7 + (i % 3) * 3) : side * (12 + (i % 4) * 5);
      const wz = stop.z - 25 + i * 11;
      const wx = this.road.x(wz) + off;
      this.spawnFootRaider(wx, wz, i % 3 === 0);
    }
    // Spawn 1 enemy technical or raider bike at towns, checkpoints, and camps.
    if (this.enemyTrucks.size < MAX_ENEMY_VEHICLES) {
      const kind = stop.kind === 'camp' ? 6 : 4 + (stop.id & 1);
      const role: PilotRole = stop.kind === 'checkpoint' ? 'block' : stop.kind === 'camp' ? 'flank' : 'chase';
      const wz = stop.z + (stop.kind === 'town' ? 65 : 22);
      this.spawnEnemyVehicle(wz, (stop.side || 1) * 5, kind, role, false);
    }
  }

  private tickHoldout(refX: number, refZ: number): void {
    this.holdElapsed += DT;
    this.view.progress = clamp(this.holdElapsed / this.holdDuration, 0, 1);
    this.view.timer = Math.max(0, Math.ceil(this.holdDuration - this.holdElapsed));
    this.holdWaveCd -= DT;
    if (this.holdWaveCd <= 0) {
      this.view.wave = Math.min(4, Math.floor(this.holdElapsed / (this.holdDuration / 3)) + 1);
      this.holdWaveCd = 18;
      // Spawn raider wave approaching the Home Gate yard from behind (-Z).
      const wz = Math.max(100, refZ - 95);
      for (let i = 0; i < 4; i++) {
        if (this.aliveEnemies() >= MAX_ENEMY_BODIES) break;
        this.spawnFootRaider(this.road.x(wz) + (i - 1.5) * 6, wz - i * 4, i === 0);
      }
      if (this.enemyTrucks.size < MAX_ENEMY_VEHICLES) {
        this.spawnEnemyVehicle(Math.max(80, refZ - 120), (this.view.wave & 1 ? 1 : -1) * 4, this.view.wave & 1 ? 4 : 6, 'ram', true);
      }
    }
    void refX;
    if (this.holdElapsed >= this.holdDuration) {
      this.view.phase = RoadPhase.WON;
      this.view.progress = 1;
      this.view.timer = 0;
      this.clearEnemies();
      this.note(Note.GO, 99);
    }
  }

  private tickThreats(refX: number, refZ: number, lead: Vehicle | null): void {
    const dt = DT * 10;
    // Prune dead or far-behind (> 300 m) enemies and enemy vehicles.
    let activeNear = 0;
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const u = this.enemies[i];
      if (!this.w.byId(u.p.id)) { this.enemies.splice(i, 1); continue; }
      if (!u.p.s.alive) {
        this.enemiesKilled++;
        if (u.pursuer) this.heat = Math.max(0, this.heat - 4);
        this.w.remove(u.p.id);
        this.enemies.splice(i, 1);
        continue;
      }
      const wz = this.worldZOf(u.p.s.z);
      if (Math.abs(wz - refZ) > 310) {
        if (u.p.s.seat) this.w.fleet.leave(u.p, false, true);
        this.w.remove(u.p.id);
        this.enemies.splice(i, 1);
        continue;
      }
      if (!u.place && Math.abs(wz - refZ) < 160) activeNear++;
    }

    for (const id of [...this.enemyTrucks]) {
      const v = this.w.fleet.list[id];
      if (!v || !v.live) { this.enemyTrucks.delete(id); continue; }
      const wz = this.worldZOf(v.s[T.Z]);
      const empty = v.seats.every((s) => s < 0);
      const hasFriend = v.seats.some((s) => s >= 0 && this.w.byId(s)?.team === 0);
      const hasFoe = v.seats.some((s) => s >= 0 && (this.w.byId(s)?.team ?? 0) !== 0);
      if (hasFriend && !hasFoe) {
        this.enemyTrucks.delete(id);
        if (!this.friendlyIds.includes(id)) this.friendlyIds.push(id);
        this.w.fleet.list[id].s[T.TUNE] = 0;
        continue;
      }
      // One on somebody's harpoon line stays as long as it hangs there.
      if (this.w.workshop?.harpoons.holds(id)) continue;
      if (v.s[T.DEAD] || Math.abs(wz - refZ) > 320 || (empty && Math.abs(wz - refZ) > 120)) {
        if (v.s[T.DEAD]) { this.heat = Math.max(0, this.heat - 10); this.scrap += 8; }
        this.w.fleet.remove(v);
        this.enemyTrucks.delete(id);
      }
    }

    // Heat dynamics: rises when shooting or fighting near enemies; cools when outrunning pursuers.
    const shooting = this.w.players.some((p) => p.team === 0 && p.s.alive && (p.cmd.buttons & 8) !== 0);
    const fast = lead ? Math.abs(speedOf(lead.s)) : 0;
    // Shots at what stands alone by the road tell nobody anything: only those with a hunter near do.
    if (shooting && (activeNear > 0 || !this.happenings.busy)) { this.heat = Math.min(100, this.heat + dt * 5.5); this.quietS = 0; }
    else if (activeNear > 0) { this.heat = Math.min(100, this.heat + dt * 1.2); this.quietS = 0; }
    else {
      this.quietS += dt;
      // Losing pursuers cools heat steadily once clear of contact.
      const cool = (this.quietS > 12 ? 1.8 : 0.7) * (fast > 22 ? 1.3 : 1);
      this.heat = Math.max(0, this.heat - dt * cool);
    }

    // Pursuit spawns by heat level.
    // One thing at a time: nobody new joins the hunt while the crew has a happening on its hands.
    this.pursuitCd = this.happenings.busy ? Math.max(this.pursuitCd, 5) : this.pursuitCd - dt;
    const wantVeh = this.heat >= 75 ? 3 : this.heat >= 50 ? 2 : this.heat >= 25 ? 1 : 0;
    if (this.pursuitCd <= 0 && this.enemyTrucks.size < Math.min(MAX_ENEMY_VEHICLES, wantVeh) && refZ > 220 && refZ < this.network.totalM - 300) {
      this.pursuitCd = this.heat >= 65 ? 16 : 26;
      const behind = this.rnd() < 0.7;
      const wz = behind ? Math.max(80, refZ - 115) : refZ + 175;
      const kind = this.rnd() < 0.45 ? (6 + (this.w.tick & 1)) : (4 + (this.w.tick & 1));
      const roles: PilotRole[] = behind ? ['chase', 'flank', 'ram'] : ['block', 'flank'];
      const role = roles[Math.floor(this.rnd() * roles.length)];
      this.spawnEnemyVehicle(wz, (this.rnd() < 0.5 ? -1 : 1) * 3.5, kind, role, true);
    }
    void refX;
  }

  private aliveEnemies(): number {
    let n = 0;
    for (let i = 0; i < this.enemies.length; i++) if (this.enemies[i].p.s.alive) n++;
    return n;
  }

  /** For what lies between the stops: one of theirs, and trouble on the road. */
  guard(x: number, z: number, up: number, heavy: boolean): Guard | null {
    if (!this.threatsOn || !this.spawnFootRaider(x, z, heavy, up)) return null;
    const u = this.enemies[this.enemies.length - 1];
    u.place = true;
    return u;
  }
  /** Whoever hunts them has lost them in the smoke: pulls up, and the road forgets a little. */
  lose(): void { this.heat = Math.max(0, this.heat - 35); for (const u of this.enemies) if (u.pursuer && u.pilot) u.pilot.role = 'stop'; }
  hunt(z: number, off: number): void { if (this.threatsOn && z > 60 && z < this.network.totalM - 200) this.spawnEnemyVehicle(z, off, off < 0 ? 6 : 4, off < 0 ? 'chase' : 'flank', true); }

  private spawnFootRaider(worldX: number, worldZ: number, heavy: boolean, up = 0): Player | null {
    if (this.aliveEnemies() >= MAX_ENEMY_BODIES) return null;
    const lx = worldX - this.land.originX * CHUNK, lz = worldZ - this.land.originZ * CHUNK;
    const ly = this.road.height(worldX, worldZ) + 0.1 + up;
    const unit: EnemyUnit = { ...PLAIN, p: null as unknown as Player, pilot: null, gun: { yaw: Math.PI, pitch: 0, burst: 0, rest: 0 }, homeZ: worldZ, pursuer: false, fireCd: 0 };
    const p = this.w.add(1, { x: lx, y: ly, z: lz, yaw: Math.PI }, (pl, world) => this.stepEnemy(unit, pl, world), true);
    this.w.equip(p, heavy ? RAIDER_HEAVY : RAIDER_KIT);
    unit.p = p;
    this.enemies.push(unit);
    return p;
  }

  /** Spawn an enemy raider technical (`kind 4..5`) or light raider bike/buggy (`kind 6..7`) with AI driver + gunner/rider. */
  spawnEnemyVehicle(worldZ: number, offX: number, kind: number, role: PilotRole, pursuer: boolean): Vehicle | null {
    if (this.enemyTrucks.size >= MAX_ENEMY_VEHICLES || this.w.fleet.list.filter((v) => v.live).length >= 7) return null;
    const wx = this.road.x(worldZ) + offX;
    const lx = wx - this.land.originX * CHUNK, lz = worldZ - this.land.originZ * CHUNK;
    const ly = this.road.height(wx, worldZ) + 0.12;
    const yaw = Math.atan2(this.road.slope(worldZ), 1);
    const v = this.w.fleet.add(lx, ly, lz, yaw, kind);
    // Light raider bikes/buggies (kind 6..7) are fragile; technicals (4..5) take more punishment.
    v.hull = kind >= 6 ? 0.55 : 0.85;
    // Tuned a little past ours: about 110 and 115 km/h, so only a burst of overclock gets away from them.
    v.s[T.TUNE] = Math.fround(kind >= 6 ? 0.18 : 0.12);
    this.enemyTrucks.add(v.id);

    const lead = this.leadFriendlyTruck();
    const isBike = kind >= 6;
    const seats = isBike ? [Seat.DRIVER, Seat.PASSENGER] : [Seat.DRIVER, Seat.GUNNER, Seat.PASSENGER];
    for (const seat of seats) {
      if (this.aliveEnemies() >= MAX_ENEMY_BODIES) break;
      const pilot = seat === Seat.DRIVER ? new Pilot() : null;
      if (pilot) {
        pilot.road = this.road;
        pilot.role = role;
        pilot.target = lead ? lead.id : this.friendlyIds[0] ?? 0;
        pilot.speed = isBike ? 33 : 29;
        pilot.lane = offX >= 0 ? 4.5 : -4.5;
      }
      const unit: EnemyUnit = { ...PLAIN, p: null as unknown as Player, pilot, gun: { yaw, pitch: 0, burst: 0, rest: 0 }, homeZ: worldZ, pursuer, fireCd: 0 };
      const p = this.w.add(1, { x: lx, y: ly + 0.4, z: lz, yaw }, (pl, world) => this.stepEnemy(unit, pl, world), true);
      this.w.equip(p, seat === Seat.PASSENGER ? RAIDER_KIT : RAIDER_HEAVY);
      unit.p = p;
      this.enemies.push(unit);
      this.w.fleet.enter(p, v, seat);
    }
    return v;
  }

  private stepEnemy(u: EnemyUnit, p: Player, w: World): void {
    const cmd = p.cmd;
    cmd.mx = cmd.mz = cmd.buttons = cmd.drive = 0;
    if (!p.s.alive) return;
    const target = this.nearestFriendly(p.s.x, p.s.z, 175);
    const lead = this.leadFriendlyTruck();

    if (p.s.seat) {
      const v = w.fleet.of(p);
      if (!v) return;
      const seat = placeOf(p.s.seat);
      if (seat === Seat.DRIVER && u.pilot) {
        if (lead) u.pilot.target = lead.id;
        u.pilot.step(p, v, w, cmd);
      } else if (target) {
        this.known[target.id].x = target.s.x;
        this.known[target.id].y = target.s.y;
        this.known[target.id].z = target.s.z;
        this.known[target.id].vx = target.s.vx;
        this.known[target.id].vz = target.s.vz;
        this.known[target.id].visible = true;
        this.known[target.id].since = 20;
        // Raider gunners use Mind-standard inaccuracy (0.68) and target tyres/robots.
        rideShoot(p, v, w, cmd, u.gun, 0.68, target.id, this.known);
      }
      return;
    }

    // One of a place that has noticed nothing yet, or a watch on a tower: a glint first, then one round.
    if (u.scope && !u.calm && !u.set) { u.set = true; w.equip(p, RAIDER_SCOPE); }
    if (u.calm || !target) { u.glint = 0; return; }
    const dx = target.s.x - p.s.x, dy = (target.s.y + 1.0) - (p.s.y + 1.5), dz = target.s.z - p.s.z;
    const d = Math.hypot(dx, dz) || 1;
    cmd.yaw = Math.atan2(dx, dz);
    cmd.pitch = clamp(-Math.atan2(dy, d), -0.9, 0.9);
    if (u.scope) {
      const fly = d / 700;
      cmd.yaw = Math.atan2(dx + target.s.vx * fly, dz + target.s.vz * fly);
      u.fireCd = d < 170 ? (u.fireCd + 1) % SCOPE : 0;
      u.glint = Math.max(0, u.fireCd - SCOPE + GLINT) * 2;
      if (u.fireCd === SCOPE - 1 && w.col.clear(p.s.x, p.s.y + 1.5, p.s.z, target.s.x, target.s.y + 1.0, target.s.z)) cmd.buttons = 8;
      else if (p.s.jam || p.s.ammo0 === 0) cmd.buttons = w.tick % 20 === 0 ? 32 : 0;
      return;
    }
    if (d > 28 && d < 120 && !u.post) cmd.mz = 0.7;
    if (d < 105 && w.col.clear(p.s.x, p.s.y + 1.5, p.s.z, target.s.x, target.s.y + 1.0, target.s.z)) {
      if ((w.tick + p.id * 7) % 28 < 7) cmd.buttons = 8; // Btn.FIRE in controlled bursts
    }
  }

  private nearestFriendly(x: number, z: number, maxRange: number): Player | null {
    let best: Player | null = null, bestD = maxRange * maxRange;
    for (const p of this.w.players) {
      if (p.team !== 0 || !p.s.alive) continue;
      const dx = p.s.x - x, dz = p.s.z - z, d2 = dx * dx + dz * dz;
      if (d2 < bestD) { bestD = d2; best = p; }
    }
    return best;
  }

  private note(kind: number, value: number): void {
    const p = this.w.players.find((q) => q.team === 0 && q.s.alive) ?? this.w.players[0];
    if (p) this.w.event(Ev.NOTE, p.id, 0, kind, value, p.s.x, p.s.y, p.s.z, 0, 0);
  }
}
