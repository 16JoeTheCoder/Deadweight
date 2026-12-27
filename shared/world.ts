// The authoritative game: every player, bullet and loose limb. Only a server runs this.
import type { Tally } from './tally.ts';
import { PathDesk } from './nav.ts';
import {
  Btn, Ev, FULL_BODY_MASK, onFoot, Op, placeOf, truckOf, Kit, LIMB_COUNT, LimbBit, Move, PARENT_LIMB, PartMode, Rope, Upgrade, upgradeOn, allied, bitIndex, isPlate, machine, originOf, setOrigin, type Cmd, type GameEvent,
} from './contracts.ts';
import { Arsenal, isHead } from './arsenal.ts';
import { Foes } from './foes.ts';
import { Fleet, type Vehicle } from './fleet.ts';
import { Flares } from './flares.ts';
import { Fault } from './fault-kinds.ts';
import { Horde } from './horde.ts';
import { setJunk, strength } from './junk.ts';
import { LooseParts } from './loose-parts.ts';
import { NO_EXHAUST_MULT, NoiseField, NoiseKind } from './noise.ts';
import { POD, PODS, type Pods } from './pods.ts';
import { Mechanics } from './mechanics.ts';
import { Ultimates } from './ultimates.ts';
import { spearInHand, spears } from './harpoon.ts';
import { ManSling } from './sling.ts';
import { ArmSocket, leakWith } from './socket.ts';
import { Thumper } from './thumper.ts';
import { Rig, type Workshop } from './workshop.ts';
import type { Batteries } from './battery.ts';
import type { Ring } from './tow.ts';
import { PartBit, Seat, T, limitOf, rpmOf, type Ride } from './truck.ts';
import { Up, power } from './upgrades.ts';
import { Collider, newTrace, type Level } from './collide.ts';
import { Targets, bodyHit, castBody, muzzleOrigin } from './aim.ts';
import { Bullets } from './bullets.ts';
import { CHUNK, shiftSpot, shiftState } from './frame.ts';
import { clamp, lerp, segSeg } from './math.ts';
import { copyState, isDown, newPlayerState, stepPlayer, type PlayerEnv, type PlayerState, type Rules } from './player.ts';
import { CAPS, newCapsules, poseCapsules } from './poses.ts';
import { STOCK_LOADOUT, type Loadout } from './gunsmith.ts';
import { BODY, COMBAT, DIFFICULTY, DT, GEAR, GRAPPLE, MAGNET, MOVE, NET, TICK_HZ, WEAPONS, type Difficulty, type WeaponDef, SENTRY } from './tuning.ts';

export { PartMode };

/** A limb or plate that has come off. Its flight is simulated here; how it tumbles is up to the client. */
export interface Part {
  id: number;
  live: boolean;
  owner: number;
  /** The body it was built for: a lent limb still belongs to its lender. */
  origin: number;
  bit: number;
  mode: number;
  /** Player moving it with the magnet, or -1. */
  by: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  t: number;
  power: number;
  /** Strength left in it: what it goes back on with. */
  hp: number;
  /** Bodies already hurt by this flight, as bits: ids 0 to 31, then 32 to 62. */
  hitLo: number; hitHi: number;
  /** Tick of the last change worth sending. */
  changed: number;
  /** The upgrade fixed to it. */
  gear: number;
  /** A sentry: the way it was planted, where it points now, its gun, rounds and next shot, whom it sees. */
  yaw: number; pitch: number; aimYaw: number; aimPitch: number; weapon: number; ammo: number; wait: number; seen: number; seed: number;
}

/** Places looked at per tick, all searches of a fight together. */
const WAYS = 480;
/** Least ticks between two pulls on the horn. */
const HONK_TICKS = 40;
export interface Noise { x: number; y: number; z: number; range: number; who: number; team: number; dx: number; dy: number; dz: number }
/** Metres at which things other than shots and steps are heard. */
const HEARD: Record<number, number> = { [Ev.LAND]: 12, [Ev.SLIDE]: 14, [Ev.ROPE_HIT]: 22, [Ev.KICK]: 12, [Ev.RELOAD]: 9, [Ev.TEAR]: 25, [Ev.SEVER]: 14, [Ev.DOWN]: 12 };
/** How far a gun is heard, from its decibels: about 95 m bare, 30 m through a suppressor. */
export const earshot = (db: number): number => Math.max(15, Math.min(110, 95 * 2 ** ((db - 164) / 14)));

export interface Player {
  id: number;
  team: number;
  s: PlayerState;
  cmd: Cmd;
  integrity: Float64Array;
  spawn: { x: number; y: number; z: number; yaw: number };
  /** Drives a server-side body (dummies, load tests). */
  brain: ((p: Player, w: World) => void) | null;
  /** Whose head its mind is after, so two do not go for the same one. */
  fetching?: () => number;
  /** Cannot be killed or moved by hits when true; still loses limbs. */
  dummy: boolean;
  /** Kilograms, for knockback. Anything far heavier than a person cannot be kicked over. */
  mass: number;
  /** How much tougher than normal the torso and the plates are. */
  tough: number; armour: number;
  /** Seconds spent resting at a locker; who last drew blood. */
  rest: number; hurtBy: number;
  /** Tick it died. */
  fell: number;
  /** Interact in progress (see `Use`; -1: done, waiting for the key to come up); when and by which team it was last pointed out; its own last ping. */
  /** Upgrades waiting for it at the locker; tick of its last rocket. */
  due: number; launched: number;
  /** Ticks of its last step and last honk; limb indices (as bits) it wants sound parts for when it next welds a friend together. */
  stepped: number; honked: number; wantParts: number;
  using: number; /** Seconds the key has been down on something to do with a truck. */ held: number; marked: number; markedBy: number; pinged: number;
  /** Rifle, long gun, sidearm, as this body carries them. */
  guns: readonly WeaponDef[];
  loadout: Loadout;
  /** Guns asked for where they may not be changed yet. */
  wants: Loadout | null;
  /** What its frame weighs beyond the usual, in kilograms; dressed as one of them. */
  frame: number; disguise: number;
  /** Tick the guns last changed, so clients are told. */
  equipped: number;
  // Ring of past states for lag compensation.
  hist: Float64Array;
}

/** A mode that puts more into the world: things to shoot and use, stepped after everybody has moved. */
export interface Extra {
  /** How far along this stretch of a bullet's path something of its own is hit, or 9; then `hit` is called if nothing came first. */
  struck(team: number, x: number, y: number, z: number, dx: number, dy: number, dz: number): number;
  hit(by: number): void;
  /** What interact would do here, as `Use.TAKE - 1` and so on: 1 to 3, or 0. */
  offer(p: Player): number;
  use(p: Player, what: number): void;
  /** Whether a head may look through this camera. */
  works(camera: number): boolean;
  step(): void;
}

const HF = 15;
const HN = 16;
/** Loose parts at once; the client keeps as many. */
export const PARTS = 96;
/** Most bodies at once; their ids fit two 32-bit words and one spare value. */
/** (Body 62 is never given out: it carries whoever flies in a pod.) */
export const MAX_BODIES = 62;
const EVENTS = 512;
/** How close to a locker counts. */
const RESUPPLY = 2.2;
/** Metres from the middle; further out the wire format runs out of room. */
/** Half the width of the world. Positions are sent with 16 bits at 200 steps a metre, which reaches 163 m. */
export const BOUNDS = 158;

export const newCmd = (): Cmd => ({ seq: 0, mx: 0, mz: 0, yaw: 0, pitch: 0, buttons: 0, slot: 0, op: 0, opArg: 0, drive: 0, viewTick: -1 });

const tr = newTrace();
const hitT = { t: 0 };
const fireAt = { x: 0, y: 0, z: 0 };

export class World implements PlayerEnv {
  readonly level: Level;
  readonly col: Collider;
  readonly players: Player[] = [];
  readonly bullets = new Bullets();
  readonly parts: Part[] = [];
  tick = 0;
  /** Ring of events; `eventCount` is the id of the next one. */
  readonly events: GameEvent[] = Array.from({ length: EVENTS }, () => ({
    type: 0, tick: 0, who: 0, other: 0, bits: 0, value: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0,
  }));
  eventCount = 0;
  /** Switches for calm testing. `hurt` is whether human players take damage. */
  readonly rules: Rules = { shoot: false, hurt: true, jams: true, heat: true };
  /** Combat difficulty: defaults to 'hard' (1×) for raw unit tests; matches pass the player's chosen difficulty. */
  difficulty: Difficulty = 'hard';
  get leakScale(): number { const l = DIFFICULTY[this.difficulty].leak, p = this.actor; return p ? leakWith(l, p.s, this.socket.owns(p.id)) : l; }
  /** In a mode with enemies, guns change only at a locker or a spawn. */
  freeGuns = true;
  /** Bodies come back by themselves; otherwise the mode decides. */
  autoRespawn = true;
  get guns(): readonly WeaponDef[] { return this.actor.guns; }
  get team(): number { return this.actor.team; }
  bodies = new Float64Array(64 * 4);
  bodyCount = 0;
  /** Things loud enough to hear, for whoever listens: a ring, `noiseCount` is the number of the next one. */
  readonly noises: Noise[] = Array.from({ length: 128 }, () => ({ x: 0, y: 0, z: 0, range: 0, who: -1, team: -1, dx: 0, dy: 0, dz: 0 }));
  noiseCount = 0;
  /** Discrete requests the world does not handle itself (orders, taking over). */
  onOp: ((p: Player, op: number, arg: number) => void) | null = null;
  extra: Extra | null = null;
  readonly arsenal = new Arsenal(this);
  /** Where every fighter's way is looked for. */
  readonly paths = new PathDesk();
  readonly foes = new Foes(this);
  readonly fleet: Fleet;
  /** Slice 17: truck body parts that fall off and bolt back on. */
  readonly looseParts: LooseParts;
  /** Slice 17 Stage 3: deterministic room noise field for the dead and dash noise bar. */
  readonly noiseField = new NoiseField();
  /** Slice 17 Stages 3 & 4: thrown road flares (45 s burn, 25 m Runner lure, max 4 moving lights). */
  readonly flares = new Flares();
  /** Slice 9: zombie & abomination crowd simulation (active in Dead Road & zombie mixer modes). */
  horde: Horde | null = null;
  /** Slice 10: 12 Ultimates, cores, battery feeding, and damage/nav volumes. */
  ultimates: Ultimates | null = null;
  /** Where heads fly home and get new bodies (the open road). */
  pods: Pods | null = null;
  /** What everybody did, for the awards at the end of a run. */
  tally: Tally | null = null;
  /** Slice 10: 2-mechanic quick-fire repair & overclock quiz jobs. */
  mechanics: Mechanics | null = null;
  /** Slice 12: truck upgrades, crates, mines, smoke, radio, and habits. */
  workshop: Workshop | null = null;
  /** Slice 18: the cannon for two. */
  readonly thumper = new Thumper(this);
  readonly socket = new ArmSocket(this);
  readonly manSling = new ManSling(this);
  batteries: Batteries | null = null;
  private actor!: Player;
  rewind = 0;
  /** The same without a limit: only for the seat a player sits in, which is nobody else's business. */
  private behind = 0;
  private catchUp = 0;
  private readonly seen = new Targets();
  private seenFor = -1;
  private readonly caps = newCapsules();
  private readonly pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, move: 0, height: 0, mask: 0, cover: 0, peek: 0, lean: 0, cnx: 0, cnz: 0, cside: 1 };
  private hitPlayer: Player | null = null;
  private hitBit = 0;

  /** The chunk the origin is at (see frame.ts), how far out the world goes, and the depth nobody comes back from. */
  originX = 0; originZ = 0;
  edge = BOUNDS; depth = -12;
  /** Whoever else remembers places. */
  readonly onShift: ((dx: number, dz: number) => void)[] = [];
  /** Move everything so that the origin lies at another chunk. */
  shift(ox: number, oz: number): void {
    const dx = (this.originX - ox) * CHUNK, dz = (this.originZ - oz) * CHUNK, b = this.bullets;
    this.originX = ox; this.originZ = oz;
    for (const p of this.players) {
      shiftState(p.s, dx, dz);
      p.spawn = { ...p.spawn, x: p.spawn.x + dx, z: p.spawn.z + dz };
      for (let i = 0; i < p.hist.length; i += HF) { p.hist[i] += dx; p.hist[i + 2] += dz; }
    }
    for (const q of this.parts) shiftSpot(q, dx, dz);
    for (let k = 0; k < b.count; k++) { b.x[b.live[k]] += dx; b.z[b.live[k]] += dz; }
    for (const e of this.events) shiftSpot(e, dx, dz);
    for (const n of this.noises) shiftSpot(n, dx, dz);
    for (const r of this.foes.rockets) shiftSpot(r, dx, dz);
    this.fleet.shift(dx, dz);
    this.looseParts.shift(dx, dz);
    this.noiseField.shift(dx, dz);
    this.flares.shift(dx, dz);
    this.horde?.shift(dx, dz);
    this.ultimates?.shift(dx, dz);
    this.thumper.shift(dx, dz); this.manSling.shift(dx, dz); this.workshop?.shift(dx, dz); this.batteries?.shift(dx, dz);
    this.seenFor = -1;
    for (const f of this.onShift) f(dx, dz);
  }

  constructor(level: Level, col = new Collider(level.brushes)) {
    this.level = level;
    this.col = col;
    this.fleet = new Fleet(this);
    this.looseParts = new LooseParts(this);
    for (let id = 0; id < PARTS; id++) {
      this.parts.push({ id, live: false, owner: 0, origin: 0, bit: 0, mode: 0, by: -1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: 0, power: 0, hp: 0, hitLo: 0, hitHi: 0, changed: 0, gear: 0, yaw: 0, pitch: 0, aimYaw: 0, aimPitch: 0, weapon: 0, ammo: 0, wait: 0, seen: -1, seed: 0 });
    }
  }

  add(team: number, spawn: Player['spawn'], brain: Player['brain'] = null, dummy = false): Player {
    if (this.players.length >= MAX_BODIES) throw new Error('Too many bodies');
    const used = new Set(this.players.map((q) => q.id));
    let id = 0;
    while (used.has(id)) id++;
    const p: Player = {
      id, team, s: newPlayerState(), cmd: newCmd(), integrity: new Float64Array(LIMB_COUNT), spawn, brain, dummy, mass: COMBAT.bodyMass, tough: 1, armour: 1, rest: 0, hurtBy: id, fell: 0, due: this.freeGuns ? 7 : 0, launched: -9999, stepped: 0, honked: -9999, wantParts: 0, using: 0, held: 0, marked: -9999, markedBy: -1, pinged: -9999, guns: STOCK_LOADOUT.guns, loadout: STOCK_LOADOUT, equipped: this.tick, wants: null, frame: 0, disguise: 0,
      hist: new Float64Array(HN * HF),
    };
    p.s.rng = (id * 7919 + 17) >>> 0;
    this.players.push(p);
    this.respawn(p);
    return p;
  }

  remove(id: number): void {
    const gone = this.byId(id);
    if (gone) { this.socket.gone(id); this.fleet.leave(gone); }
    const i = this.players.findIndex((p) => p.id === id);
    if (i >= 0) this.players.splice(i, 1);
    for (const q of this.parts) if (q.live && (q.owner === id || q.origin === id)) { q.live = false; q.changed = this.tick; }
  }

  byId(id: number): Player | undefined {
    for (const p of this.players) if (p.id === id) return p;
    return undefined;
  }

  respawn(p: Player): void {
    this.arsenal.letGo(p); this.fleet.leave(p);
    this.fresh(p, p.spawn.x, p.spawn.y, p.spawn.z, p.spawn.yaw);
    this.event(Ev.SPAWN, p.id, 0, 0, 0, p.s.x, p.s.y, p.s.z, p.s.yaw, 0);
  }
  /** A whole new body for somebody, standing here. */
  fresh(p: Player, x: number, y: number, z: number, yaw: number, keep = false): void {
    if (p.wants) this.equip(p, p.wants);
    const s = p.s, rng = s.rng, prev = s.prev, weapon = s.weapon, core = s.powerId, wait = s.powerCd;
    copyState(s, FRESH);
    s.rng = rng; s.prev = prev; s.weapon = s.nextWeapon = weapon; s.powerId = core; s.powerCd = wait;
    s.x = x; s.y = y; s.z = z;
    s.yaw = p.cmd.yaw = yaw;
    p.using = p.using ? -1 : 0;
    s.ammo0 = p.guns[0].mag; s.ammo1 = p.guns[1].mag; s.ammo2 = p.guns[2].mag;
    this.restore(p, keep);
  }
  atChassis(p: Player): boolean {
    for (const q of this.level.chassis ?? []) if (Math.hypot(p.s.x - q.x, p.s.z - q.z) < RESUPPLY && Math.abs(p.s.y - q.y) < 1.5) return true;
    return false;
  }
  heard(db: number): number { return earshot(db); }

  /** A changed loadout: at once where nobody fights, otherwise at the next locker or spawn. */
  ask(p: Player, l: Loadout): void { if (this.freeGuns || this.atLocker(p)) this.equip(p, l); else p.wants = l; }
  atLocker(p: Player): boolean {
    for (const q of this.level.resupply ?? []) if (Math.hypot(p.s.x - q.x, p.s.z - q.z) < RESUPPLY && Math.abs(p.s.y - q.y) < 1.5) return true;
    return false;
  }
  /** Standing at a locker: the guns asked for, full magazines, and after a quiet moment a whole body. */
  private resupply(p: Player): void {
    if (p.wants) this.equip(p, p.wants);
    const s = p.s, g = p.guns;
    if (s.move === Move.CARRIED || s.move === Move.HEAD || this.arsenal.headOf(p)) return;
    if (p.due && machine(p.team)) { s.gear |= p.due; this.event(Ev.UPGRADE, p.id, 0, p.due, 0, s.x, s.y + 1, s.z, 0, 0); p.due = 0; }
    p.rest = s.sinceShot > 1 && Math.hypot(s.vx, s.vz) < 1 ? p.rest + DT : 0;
    if (p.rest > BODY.repair && (s.parts || s.fluid < 1 || s.power < 100 || s.mask !== FULL_BODY_MASK)) { this.restore(p); this.event(Ev.REPAIR, p.id, 0, 0, 0, s.x, s.y, s.z, 0, 0); }
    if (s.reloadT === 0 && s.sinceShot > 1) { s.ammo0 = Math.max(s.ammo0, g[0].mag); s.ammo1 = Math.max(s.ammo1, g[1].mag); s.ammo2 = Math.max(s.ammo2, g[2].mag); }
  }

  /** Hand over three fresh guns, loaded and cold. */
  equip(p: Player, l: Loadout): void {
    const s = p.s;
    p.wants = null;
    p.equipped = this.tick;
    if (l === p.loadout) return;
    p.loadout = l; p.guns = l.guns;
    s.ammo0 = l.guns[0].mag; s.ammo1 = l.guns[1].mag; s.ammo2 = l.guns[2].mag;
    s.heat0 = s.heat1 = s.heat2 = 0; s.hot = s.jam = 0; s.act = 0; s.reloadT = 0; s.spray = 0;
  }

  /** Strength of a part when new. */
  full(p: Player, i: number): number { return (machine(p.team) ? COMBAT.integrity : COMBAT.human)[i] * (i === 1 ? p.tough : i > 5 ? p.armour : 1) * (p.s.junk && i < 6 ? strength(p.s.junk, i) : 1); }
  /** Every part it has at the strength that part has when new. */
  refit(p: Player): void { for (let i = 0; i < LIMB_COUNT; i++) p.integrity[i] = this.full(p, i); this.wounds(p); }
  /** Give back every limb, as new. `keep`: those lying about are left where they are. */
  restore(p: Player, keep = false): void {
    p.s.junk = 0;
    p.s.mask = FULL_BODY_MASK;
    p.s.foreign = p.s.from0 = p.s.from1 = 0;
    p.s.fluid = 1; p.s.power = 100;
    for (let i = 0; i < LIMB_COUNT; i++) p.integrity[i] = this.full(p, i);
    this.wounds(p);
    if (!keep) for (const q of this.parts) if (q.live && q.origin === p.id) { q.live = false; q.changed = this.tick; }
  }

  // ---- PlayerEnv

  emit(type: number, s: PlayerState, value: number, x: number, y: number, z: number): void {
    this.event(type, this.idOf(s), 0, 0, value, x, y, z, s.yaw, s.pitch);
  }
  private idOf(s: PlayerState): number {
    if (this.actor?.s === s) return this.actor.id;
    for (const p of this.players) if (p.s === s) return p.id;
    return 0;
  }
  event(type: number, who: number, other: number, bits: number, value: number, x: number, y: number, z: number, yaw: number, pitch: number): void {
    const e = this.events[this.eventCount++ % EVENTS];
    e.type = type; e.tick = this.tick; e.who = who; e.other = other; e.bits = bits; e.value = value;
    e.x = x; e.y = y; e.z = z; e.yaw = yaw; e.pitch = pitch;
    this.tally?.event(e);
    const loud = type === Ev.FIRE ? 0 : type === Ev.STEP ? (value > 6 ? 16 : value > 3 ? 7 : 0) : HEARD[type] ?? 0;
    if (loud) this.noise(x, y, z, loud, who);
  }
  /** `d`: the direction of a shot, so those it passes know they are being shot at. */
  noise(x: number, y: number, z: number, range: number, who: number, dx = 0, dy = 0, dz = 0): void {
    const n = this.noises[this.noiseCount++ % this.noises.length];
    n.x = x; n.y = y; n.z = z; n.range = range; n.who = who; n.team = this.byId(who)?.team ?? -1; n.dx = dx; n.dy = dy; n.dz = dz;
    this.noiseField.fromWorldNoise(x, z, range);
  }

  fire(s: PlayerState, seed: number, yaw: number, pitch: number, spread: number): void {
    const p = this.actor;
    muzzleOrigin(s, this.col, fireAt);
    const ex = fireAt.x, ey = fireAt.y, ez = fireAt.z;
    if (s.gear & Kit.ROCKET && s.weapon === 1) { this.foes.launch(p, ex, ey, ez, yaw, pitch); return; }
    this.event(Ev.FIRE, p.id, s.weapon, seed, spread, ex, ey, ez, yaw, pitch);
    const cp = Math.cos(pitch);
    this.noise(ex, ey, ez, earshot(p.guns[s.weapon].noise), p.id, Math.sin(yaw) * cp, -Math.sin(pitch), Math.cos(yaw) * cp);
    const n = this.bullets.shoot(p.id, s.weapon, p.guns[s.weapon], seed, ex, ey, ez, yaw, pitch, spread);
    // Catch the new shot up through the past the shooter was looking at.
    const skip = this.col.skip;
    this.col.skip = -2;
    for (let k = this.bullets.count - 1, end = this.bullets.count - n; k >= end; k--) {
      let alive = true;
      for (this.catchUp = this.rewind; alive && this.catchUp > 0; this.catchUp--) alive = this.bullets.advance(k, this.col, this.strike, null);
      this.catchUp = 0;
      if (!alive) this.bullets.remove(k);
    }
    this.col.skip = skip;
  }

  ride(): Ride | null { return this.fleet.ride(this.actor, this.behind); }
  tow(truck: number): Ring | null { return this.fleet.tow(truck, this.behind, this.actor); }
  board(s: PlayerState, truck: number): void { if (this.actor.s === s) this.boarding = truck; }
  private boarding = -1;
  /** Skin off on the road: the legs take it, then the back. */
  scrape(s: PlayerState, hard: number): void {
    const p = this.actor.s === s ? this.actor : this.players.find((q) => q.s === s);
    if (!p || !s.alive || hard <= 0) return;
    const leg = s.mask & LimbBit.LEG_L && (this.tick & 32 || !(s.mask & LimbBit.LEG_R)) ? LimbBit.LEG_L : s.mask & LimbBit.LEG_R ? LimbBit.LEG_R : LimbBit.TORSO;
    this.damage(p, p.id, leg, 9 * hard, s.x, s.y + 0.4, s.z, 0, 0, 0, 0);
  }
  /** What one body sees right now, outside its own step. */
  lookFrom(p: Player): Targets { this.actor = p; this.seenFor = -1; this.rewind = this.behind = 0; return this.see(); }
  /** Height of the ground below a point. */
  floor(x: number, y: number, z: number): number { this.col.sweep(x, y, z, 0, -40, 0, 0, 0, tr); return tr.brush < 0 ? y : y - 40 * tr.t; }

  /** Everyone but the acting player, rewound to what they saw. Built at most once per command. */
  see(): Targets {
    const me = this.actor, out = this.seen;
    if (this.seenFor === me.id) return out;
    this.seenFor = me.id;
    out.n = 0;
    for (const p of this.players) {
      if (p === me || out.n === out.list.length || !this.loadPose(p, this.rewind)) continue;
      const t = out.list[out.n++];
      Object.assign(t, this.pose);
      t.id = p.id; t.foe = !allied(p.team, me.team); t.mass = p.mass;
      t.vx = p.s.vx; t.vy = p.s.vy; t.vz = p.s.vz;
    }
    return out;
  }

  kick(s: PlayerState, who: number, bit: number, speed: number, heavy: boolean): void {
    const p = this.byId(who), me = this.actor, k = COMBAT.kick;
    if (!p) return;
    const dx = p.s.x - s.x, dz = p.s.z - s.z, d = Math.hypot(dx, dz) || 1, over = Math.max(0, speed - k.fast);
    const amount = k.damage + over * k.damagePerSpeed, x = p.s.x - (dx / d) * 0.2, z = p.s.z - (dz / d) * 0.2;
    // Something heavy takes it all on one part and stays put.
    if (heavy) { this.damage(p, me.id, bit, amount, x, p.s.y + 1.1, z, dx / d, 0.25, dz / d, 0); return; }
    this.damage(p, me.id, LimbBit.TORSO, amount, x, p.s.y + 1.1, z, dx / d, 0.25, dz / d, (k.knockback + over * k.pushPerSpeed) * (COMBAT.bodyMass / p.mass));
    if (speed > k.sever && bit !== LimbBit.TORSO) this.sever(p, bit, (dx / d) * speed * 0.4, 4, (dz / d) * speed * 0.4);
  }

  sling(s: PlayerState, who: number): void {
    const p = this.byId(who);
    if (!p || !p.s.alive || !allied(p.team, this.actor.team) || p.s.move === Move.CARRIED || p.s.move === Move.SEAT) return;
    const f = p.s;
    f.vx = s.vx * 0.9 + Math.sin(s.yaw) * 6; f.vz = s.vz * 0.9 + Math.cos(s.yaw) * 6; f.vy = Math.max(6, s.vy * 0.5 + 5); f.grounded = 0; f.y += 0.02;
  }

  spear(s: PlayerState, who: number, bit: number, tear: boolean): void {
    const p = this.byId(who), me = this.actor;
    if (!p || !p.s.alive) return;
    const dx = s.x - s.rx, dy = s.y + 1.2 - s.ry, dz = s.z - s.rz, d = Math.hypot(dx, dy, dz) || 1;
    if (allied(p.team, me.team)) {
      // A friend is not torn but fetched: thrown so that they land beside you.
      if (!tear || p.s.move === Move.CARRIED || p.s.move === Move.SEAT) return;
      const f = p.s, T = 0.35 + d * 0.022, k = Math.max(0, d - 1.6) / d / T;
      f.vx = dx * k; f.vz = dz * k; f.vy = (s.y - f.y) / T - 0.5 * MOVE.gravity * T; f.grounded = 0; f.y += 0.02;
      if (f.move !== Move.HEAD) f.move = Move.AIR;
      return;
    }
    // Two lines on one enemy: both limbs go at once, one each way.
    if (tear) for (const o of this.players) if (o !== me && (o.s.rope === Rope.HOOKED || o.s.rope === Rope.ATTACHED) && o.s.rwho === who && o.s.rbit !== bit && allied(o.team, me.team)) {
      const ox = o.s.x - p.s.x, oz = o.s.z - p.s.z, od = Math.hypot(ox, oz) || 1;
      this.event(Ev.TEAR, p.id, o.id, o.s.rbit, 0, o.s.rx, o.s.ry, o.s.rz, Math.atan2(ox, oz), 0);
      this.sever(p, o.s.rbit, (ox / od) * 9, 5, (oz / od) * 9);
      this.damage(p, me.id, LimbBit.TORSO, 40, p.s.x, p.s.y + 1.2, p.s.z, 0, 0, 0, 0);
      if (!p.s.alive) return;
    }
    if (!tear) { this.damage(p, me.id, bit, GRAPPLE.hitDamage, s.rx, s.ry, s.rz, -dx / d, 0, -dz / d, 0); return; }
    this.event(Ev.TEAR, p.id, me.id, bit, 0, s.rx, s.ry, s.rz, Math.atan2(dx, dz), 0);
    const alive = p.s.alive;
    this.damage(p, me.id, bit, GRAPPLE.tearDamage, s.rx, s.ry, s.rz, dx / d, 0.2, dz / d, 2.5 * (COMBAT.bodyMass / p.mass));
    if (bit === LimbBit.TORSO || !alive) return;
    // The limb comes back along the rope: thrown so that it arrives at the attacker's feet.
    this.sever(p, bit);
    const T = GRAPPLE.pullTime;
    for (const q of this.parts) if (q.live && q.owner === p.id && q.bit === bit) {
      q.by = me.id;
      q.vx = (dx / d) * Math.max(0, d - 1.2) / T; q.vz = (dz / d) * Math.max(0, d - 1.2) / T; q.vy = dy / T - 0.5 * MOVE.gravity * T;
    }
  }

  /** Tap: launch the nearest loose part at whatever the player looks at. */
  tap(s: PlayerState): void {
    if (!s.alive) return;
    let best: Part | null = null, bd = MAGNET.radius;
    for (const q of this.parts) {
      if (!q.live || q.mode > 1) continue;
      const d = Math.hypot(q.x - s.x, q.y - s.y - 1.2, q.z - s.z);
      if (d < bd) { bd = d; best = q; }
    }
    if (!best) return;
    best.power = COMBAT.mass[bitIndex(best.bit)] * (s.charge / MAGNET.charge);
    s.charge -= MAGNET.tapCost;
    s.chargeWait = MAGNET.regenDelay;
    best.mode = PartMode.GRAB;
    best.by = this.actor.id;
    best.t = 0;
    best.hitLo = best.hitHi = 0;
    best.changed = this.tick;
    this.event(Ev.TAP, this.actor.id, 0, best.bit, best.id, best.x, best.y, best.z, 0, 0);
  }

  // ---- damage

  private loadPose(p: Player, back: number): boolean {
    const q = this.pose, h = p.hist;
    if (back <= 0) {
      const s = p.s;
      q.x = s.x; q.y = s.y; q.z = s.z; q.yaw = s.yaw; q.pitch = s.pitch; q.move = s.move; q.height = s.height; q.mask = s.mask; q.cover = s.cover; q.peek = s.peek; q.lean = s.lean; q.cnx = s.cnx; q.cnz = s.cnz; q.cside = s.cside;
      return s.alive === 1;
    }
    const i = (((this.tick - back) % HN) + HN) % HN * HF;
    if (!h[i + 8]) return false;
    q.x = h[i]; q.y = h[i + 1]; q.z = h[i + 2]; q.yaw = h[i + 3]; q.pitch = h[i + 4]; q.move = h[i + 5]; q.height = h[i + 6]; q.cover = h[i + 9]; q.peek = h[i + 10]; q.lean = h[i + 11]; q.cnx = h[i + 12]; q.cnz = h[i + 13]; q.cside = h[i + 14];
    // Limbs are never rewound: what is gone now cannot be hit.
    q.mask = p.s.mask & h[i + 7];
    return p.s.alive === 1;
  }

  /** Bullet step against every body, at the time the shooter saw. */
  private readonly strike = (i: number, dx: number, dy: number, dz: number, maxT: number): boolean => {
    const b = this.bullets, owner = b.owner[i];
    const px = b.x[i], py = b.y[i], pz = b.z[i];
    let best = maxT + 1e-6;
    this.hitPlayer = null;
    for (const p of this.players) {
      if (p.id === owner || !this.loadPose(p, this.catchUp)) continue;
      const t = castBody(this.pose, px, py, pz, dx, dy, dz, best);
      if (t < best) { best = t; this.hitPlayer = p; this.hitBit = bodyHit.bit; }
    }
    const v: Player | null = this.hitPlayer as Player | null;
    const from = this.byId(owner), team = from?.team ?? -1, w = (from?.guns ?? WEAPONS)[b.weapon[i]], sp = Math.hypot(b.vx[i], b.vy[i], b.vz[i]);
    if (this.fleet.list.length) {
      const t = this.fleet.struck(from, px, py, pz, dx * maxT, dy * maxT, dz * maxT, this.catchUp), first = t <= 1 && t * maxT < best;
      this.fleet.take(first ? t : best / (maxT || 1), w.damage, first, owner);
      if (first) return true;
    }
    if (this.arsenal.targets.length) {
      const got = this.arsenal.struck(team, px, py, pz, dx * maxT, dy * maxT, dz * maxT);
      if (got && got.t * maxT < best) { const t = got.t * maxT; this.arsenal.hurt(got.q, owner, w.damage, px + dx * t, py + dy * t, pz + dz * t, Math.atan2(dx, dz)); return true; }
    }
    if (this.ultimates && team === 0 && this.ultimates.catchStasisBullet(px, py, pz, dx * maxT, dy * maxT, dz * maxT, w.damage, owner)) {
      return true;
    }
    if (this.horde) {
      const zt = this.horde.struck(px, py, pz, dx * maxT, dy * maxT, dz * maxT, this.catchUp);
      const zDist = zt * maxT;
      // Shots aimed at a pile on a pinned teammate hit the pinning zombies first!
      const saveAlly = !!v && v.s.pinned > 0 && allied(team, v.team);
      if (zt <= 1 && (zDist < best || (saveAlly && zDist < best + 0.85))) {
        const hitZ = this.horde.hit.z;
        // It goes down along the shot; a stronger round throws it harder.
        const id = this.horde.hitId, weak = this.horde.hit.weak ? 8 : 0, bit = this.horde.hit.part, yaw = Math.atan2(dx, dz);
        this.horde.blow(yaw, Math.min(6, 1.5 + w.damage * 0.03));
        const z = this.horde.hitBody;
        this.horde.takeHit(w.damage * DIFFICULTY[this.difficulty].foeIn, owner);
        const by = this.pods && z ? this.byId(owner) : undefined;
        if (by && z) this.pods!.struck(by, z, w.damage);
        if (!hitZ || hitZ.live) this.event(Ev.ZHIT, owner, id, (bit ? bitIndex(bit) : 1) | weak, 0, px + dx * zDist, py + dy * zDist, pz + dz * zDist, yaw, 0);
        if (hitZ && from && this.ultimates && from.s.chainT > 0) this.ultimates.onChainHit(from, hitZ, w.damage);
        return true;
      }
    }
    if (this.extra) {
      const t = this.extra.struck(team, px, py, pz, dx * maxT, dy * maxT, dz * maxT) * maxT;
      if (t < best) { this.extra.hit(owner); return true; }
    }
    if (!v) return false;
    const mine = this.byId(owner);
    if (allied(team, v.team)) {
      // Your own stray rounds cost a friendly machine a limb at worst, never its life.
      if (mine && !mine.brain && machine(v.team) && this.hitBit >= LimbBit.ARM_L && this.hitBit <= LimbBit.LEG_R) this.damage(v, owner, this.hitBit, w.damage * 0.35, px + dx * best, py + dy * best, pz + dz * best, b.vx[i] / sp, b.vy[i] / sp, b.vz[i] / sp, 0);
    } else {
      // A forearm shield stops most of what comes from the front, except at the head and legs.
      const guard = v.s.gear & Upgrade.SHIELD && v.s.sprintT < 0.3 && (this.hitBit & (LimbBit.HEAD | LimbBit.LEG_L | LimbBit.LEG_R)) === 0 && (b.vx[i] * Math.sin(v.s.yaw) + b.vz[i] * Math.cos(v.s.yaw)) / sp < -0.75;
      this.damage(v, owner, this.hitBit, w.damage * (guard ? GEAR.shield : 1), px + dx * best, py + dy * best, pz + dz * best, b.vx[i] / sp, b.vy[i] / sp, b.vz[i] / sp, w.push * 0.4);
    }
    return true;
  };

  damage(p: Player, by: number, bit: number, amount: number, x: number, y: number, z: number, dx: number, dy: number, dz: number, push: number): void {
    const s = p.s, human = !machine(p.team);
    if (!s.alive || (!this.rules.hurt && !p.brain && by !== p.id)) return;
    // On its way home, or in the cradle, nothing gets at a head.
    if (this.pods && (s.on === POD || (s.seat && isHead(p)))) return;
    if (s.titanT > 0) { amount *= 0.15; push = 0; }
    const diff = DIFFICULTY[this.difficulty];
    if (human) {
      if (by !== p.id) amount *= diff.foeIn;
    } else if (by !== p.id) {
      const src = by < 64 ? this.byId(by) : undefined;
      if (by >= 64) amount *= diff.hordeIn;
      else if (!src || !allied(src.team, p.team)) amount *= diff.robotIn;
    }
    if (this.pods && s.junk && (amount = this.pods.softened(p, amount, bit, dx, dz)) <= 0) return;
    // A vest without plates in it stops nothing.
    if (human && p.armour === 1 && isPlate(bit)) bit = PARENT_LIMB[bit] ?? LimbBit.TORSO;
    // A ruined arm or leg that still hangs on a person stops nothing either.
    if (human && bit >= LimbBit.ARM_L && bit <= LimbBit.LEG_R && amount <= 60 && p.integrity[bitIndex(bit)] <= 0) bit = LimbBit.TORSO;
    const k = bitIndex(bit);
    if (push > 2) s.stun = COMBAT.stun;
    if (s.move === Move.SEAT) push = 0;
    if (!p.dummy || push > 2) {
      s.vx += dx * push; s.vz += dz * push;
      if (push > 2) { s.vy += 2; s.grounded = 0; }
    }
    // A hit breaks a recall, so F must be held again.
    if (s.recalling) { s.recalling = 0; s.magHeld = -1; }
    if (s.move === Move.CARRIED) push = 0;
    p.integrity[k] -= amount * (bit === LimbBit.HEAD && !isHead(p) ? COMBAT.headMultiplier : 1);
    p.hurtBy = by;
    this.wounds(p);
    const kills = k < 2 && p.integrity[k] <= 0;
    this.event(Ev.HIT, p.id, by, bit, kills ? 1 : 0, x, y, z, Math.atan2(dx, dz), -Math.asin(Math.max(-1, Math.min(1, dy))));
    if (kills && k === 1) {
      if (this.arsenal.pop(p, by, dx * 2, 4, dz * 2)) return;
    }
    // Bullets ruin a person's arm or leg; only a blast, a kick or the hook takes it off.
    const off = !human || isPlate(bit) || (bit === LimbBit.HEAD ? p.integrity[k] < -COMBAT.overkill : amount > 60);
    if (p.integrity[k] <= 0 && bit !== LimbBit.TORSO && off) this.sever(p, bit, dx * 3, 2.5, dz * 3);
    // Machines and players take it standing; a person driven by the server jerks away, gun and all.
    if (human && p.brain && !p.dummy && s.alive && !kills) {
      const f = COMBAT.flinch, side = dx * Math.cos(s.yaw) - dz * Math.sin(s.yaw);
      s.vx += dx * f.push; s.vz += dz * f.push;
      s.recP = Math.min(0.2, s.recP + f.gun); s.recY = Math.max(-0.2, Math.min(0.2, s.recY + f.gun * (side >= 0 ? 1 : -1))); s.fireCd = Math.max(s.fireCd, f.wait);
    }
    if (kills && s.alive) this.kill(p, by);
  }

  /** Tell the predicted state how ruined each part still attached is. */
  wounds(p: Player): void {
    const s = p.s, lost = (i: number) => (s.mask & (1 << i) ? Math.max(0, Math.min(1, 1 - p.integrity[i] / this.full(p, i))) : 0);
    let parts = 0;
    for (let i = 0; i < LIMB_COUNT; i++) { const left = 1 - lost(i); parts |= (left > BODY.damaged ? 0 : left > BODY.leaking ? 1 : left > 0 ? 2 : 3) << (i * 2); }
    s.parts = parts;
    s.torsoHurt = Math.fround(lost(1)); s.armHurt = Math.fround(Math.max(lost(2), lost(3))); s.legHurt = Math.fround(Math.max(lost(4), lost(5)));
  }

  kill(p: Player, by: number): void {
    const s = p.s;
    if (!s.alive || this.pods?.save(p, by)) return;
    this.arsenal.letGo(p); this.fleet.leave(p);
    if (this.ultimates) this.ultimates.onLost(p);
    this.mechanics?.stop(p.id);
    s.alive = 0; s.on = 0;
    p.fell = this.tick;
    s.respawnT = COMBAT.respawn;
    if (!allied(p.team, 0)) this.workshop?.fell(s.x, s.z);
    this.event(Ev.DEATH, p.id, by, 0, 0, s.x, s.y, s.z, s.yaw, 0);
  }

  sever(p: Player, bit: number, vx = 0, vy = 2, vz = 0): void {
    if (!(p.s.mask & bit) || bit === LimbBit.TORSO) return;
    // A machine's head comes off alive, unless it is what was shot.
    if (bit === LimbBit.HEAD && this.arsenal.pop(p, p.hurtBy, vx, vy, vz)) return;
    // Plates on an arm go flying separately.
    if (!isPlate(bit)) for (const child in PARENT_LIMB) if (PARENT_LIMB[child] === bit) this.sever(p, Number(child), vx * 0.6, vy + 1, vz * 0.6);
    this.detach(p, bit, 0, vx, vy, vz);
    if (bit === LimbBit.HEAD && p.s.alive) this.kill(p, p.id);
  }
  /** Turn a limb into a loose part. `gently`: taken off on purpose. */
  detach(p: Player, bit: number, gently: number, vx = 0, vy = 1, vz = 0): Part | null {
    if (!(p.s.mask & bit)) return null;
    if (gently) for (const child in PARENT_LIMB) if (PARENT_LIMB[child] === bit) this.sever(p, Number(child));
    this.loadPose(p, 0);
    p.s.mask &= ~bit;
    if (p.s.junk) p.s.junk = setJunk(p.s.junk, bitIndex(bit), 0);
    poseCapsules(this.pose, this.caps);
    const i = bitIndex(bit) * CAPS, c = this.caps;
    let q: Part | null = null;
    for (const o of this.parts) if (!o.live) { q = o; break; }
    if (!q) {
      // Full: recycle whichever has lain still longest.
      for (const o of this.parts) if (o.mode === PartMode.REST && (!q || o.changed < q.changed) && !this.arsenal.targets.includes(o)) q = o;
      q ??= this.parts.find((o) => !this.arsenal.targets.includes(o))!;
    }
    q.live = true; q.owner = p.id; q.origin = isPlate(bit) ? p.id : originOf(p.s, bitIndex(bit), p.id); q.bit = bit; q.mode = PartMode.LOOSE; q.by = -1;
    q.x = (c[i] + c[i + 3]) / 2; q.y = (c[i + 1] + c[i + 4]) / 2; q.z = (c[i + 2] + c[i + 5]) / 2;
    const out = COMBAT.detachSpeed, rx = q.x - p.s.x, rz = q.z - p.s.z, l = Math.hypot(rx, rz) || 1;
    q.vx = p.s.vx * 0.5 + vx + (rx / l) * out; q.vy = vy; q.vz = p.s.vz * 0.5 + vz + (rz / l) * out;
    q.gear = p.s.gear & upgradeOn(bit); p.s.gear &= ~q.gear;
    q.t = 0; q.changed = this.tick; q.hp = p.integrity[bitIndex(bit)];
    if (!isPlate(bit)) setOrigin(p.s, bitIndex(bit), p.id, p.id);
    this.wounds(p);
    this.event(Ev.SEVER, p.id, q.id, bit, gently, q.x, q.y, q.z, 0, 0);
    return q;
  }

  private dock(p: Player, q: Part): boolean {
    const parent = PARENT_LIMB[q.bit];
    if (parent && !(p.s.mask & parent)) return false;
    p.s.mask |= q.bit; p.s.gear |= q.gear;
    // The real thing takes the place of whatever was welded on.
    if (p.s.junk) p.s.junk = setJunk(p.s.junk, bitIndex(q.bit), 0);
    if (!isPlate(q.bit)) setOrigin(p.s, bitIndex(q.bit), q.origin, p.id);
    const k = bitIndex(q.bit), full = this.full(p, k);
    // Damage stays until a locker mends it.
    p.integrity[k] = Math.max(full * BODY.mended, Math.min(full, q.hp));
    this.wounds(p);
    q.live = false;
    q.changed = this.tick;
    this.event(Ev.DOCK, p.id, q.id, q.bit, 0, q.x, q.y, q.z, 0, 0);
    return true;
  }

  private stepParts(): void {
    for (const p of this.players) {
      const s = p.s;
      // Only robots pull themselves back together.
      if (!s.recalling || !machine(p.team)) continue;
      if (!s.alive || s.charge <= 0) { s.recalling = 0; continue; }
      if (this.foes.jammed(p)) continue;
      let pulling = false;
      for (const q of this.parts) {
        if (!q.live || q.origin !== p.id) continue;
        if (q.mode <= PartMode.LOOSE || q.mode === PartMode.SENTRY || q.mode === PartMode.THROWN) {
          // A sentry comes home with the rounds it has left.
          if (q.mode === PartMode.SENTRY) { const s = p.s; if (q.weapon === 0) s.ammo0 = Math.max(s.ammo0, q.ammo); else if (q.weapon === 1) s.ammo1 = Math.max(s.ammo1, q.ammo); else s.ammo2 = Math.max(s.ammo2, q.ammo); } q.t = q.mode === PartMode.SENTRY ? -SENTRY.fold : 0; q.mode = PartMode.RECALL; q.by = p.id; q.hitLo = q.hitHi = 0; q.changed = this.tick; }
        pulling ||= q.mode === PartMode.RECALL;
      }
      // Holding with nothing to pull costs nothing.
      if (pulling) { s.charge = Math.max(0, s.charge - MAGNET.holdDrain * DT); s.chargeWait = MAGNET.regenDelay; }
    }
    for (const q of this.parts) {
      if (!q.live || q.mode === PartMode.REST || q.mode === PartMode.SENTRY || q.mode === PartMode.HAULED) continue;
      const free = q.mode === PartMode.LOOSE || q.mode === PartMode.THROWN;
      q.t += DT;
      let r = 0.12, bounce = true;
      if (free) {
        q.vy += MOVE.gravity * DT;
        // Torn off by a spear: it stops when it gets to whoever pulled.
        const to = q.by >= 0 ? this.byId(q.by) : null;
        if (to && (q.t > 1 || Math.hypot(to.s.x - q.x, to.s.z - q.z) < 1.8)) { q.by = -1; q.vx *= 0.12; q.vz *= 0.12; q.vy *= 0.3; }
      }
      else {
        const p = this.byId(q.by);
        if (!p || !p.s.alive || (q.mode === PartMode.RECALL && !p.s.recalling)) { q.mode = PartMode.LOOSE; q.by = -1; continue; }
        const s = p.s, cy = s.y + s.height * 0.65;
        if (q.mode === PartMode.RECALL) {
          // The stand folds first.
          if (q.t < 0) { q.vx = q.vy = q.vz = 0; q.changed = this.tick; continue; }
          let dx = s.x - q.x, dy = cy - q.y, dz = s.z - q.z;
          if (Math.hypot(dx, dy, dz) < MAGNET.arrive && this.dock(p, q)) continue;
          // Pulled towards a point above and beside the body, which closes in on it as the part does.
          const way = Math.hypot(dx, dz), up = Math.min(MAGNET.arcMost, way * MAGNET.arcUp), side = Math.min(MAGNET.arcMost, way * MAGNET.arcSide) / (way || 1) * (q.bit & (LimbBit.ARM_L | LimbBit.LEG_L) ? -1 : 1), sx = dz * side, sz = -dx * side;
          dx += sx; dy += up; dz += sz;
          let ax = dx * MAGNET.stiffness - q.vx * MAGNET.damping, ay = dy * MAGNET.stiffness - q.vy * MAGNET.damping, az = dz * MAGNET.stiffness - q.vz * MAGNET.damping;
          const a = Math.hypot(ax, ay, az), k = a > MAGNET.maxAccel ? MAGNET.maxAccel / a : 1;
          ax *= k; ay *= k; az *= k;
          q.vx += ax * DT; q.vy += ay * DT; q.vz += az * DT;
          bounce = q.t < MAGNET.ghostAfter;
        } else if (q.mode === PartMode.GRAB) {
          const cp = Math.cos(s.pitch), fx = Math.sin(s.yaw) * cp, fy = -Math.sin(s.pitch), fz = Math.cos(s.yaw) * cp;
          const left = Math.max(DT, MAGNET.grabTime - q.t);
          if (q.t < MAGNET.grabTime) {
            const g = MAGNET.grabDistance;
            q.vx = (s.x + fx * g - q.x) / left; q.vy = (cy + fy * g - q.y) / left; q.vz = (s.z + fz * g - q.z) / left;
            bounce = false;
          } else {
            const ey = s.y + s.eye;
            this.col.sweep(s.x, ey, s.z, fx * 80, fy * 80, fz * 80, 0, 0, tr);
            const d = 80 * tr.t, tx = s.x + fx * d - q.x, ty = ey + fy * d - q.y, tz = s.z + fz * d - q.z, l = Math.hypot(tx, ty, tz) || 1;
            q.vx = (tx / l) * MAGNET.launchSpeed; q.vy = (ty / l) * MAGNET.launchSpeed; q.vz = (tz / l) * MAGNET.launchSpeed;
            q.mode = PartMode.FLIGHT;
            q.t = 0;
          }
        } else {
          q.vy += MOVE.gravity * MAGNET.flightGravity * DT;
          if (q.t > MAGNET.flightTime) { q.mode = PartMode.LOOSE; q.by = -1; }
        }
        q.changed = this.tick;
        if (q.mode === PartMode.FLIGHT || q.mode === PartMode.RECALL) this.partHits(q);
        r = 0.08;
      }
      let dx = q.vx * DT, dy = q.vy * DT, dz = q.vz * DT;
      if (bounce) {
        for (let n = 0; n < 3; n++) {
          this.col.sweep(q.x, q.y, q.z, dx, dy, dz, r, 0, tr);
          q.x += dx * tr.t; q.y += dy * tr.t; q.z += dz * tr.t;
          if (tr.brush < 0) break;
          const into = q.vx * tr.nx + q.vy * tr.ny + q.vz * tr.nz;
          const e = q.mode === PartMode.RECALL ? 1 : q.mode === PartMode.THROWN ? 1.5 : 1.35;
          q.vx -= tr.nx * into * e; q.vy -= tr.ny * into * e; q.vz -= tr.nz * into * e;
          if (free && into < -3) this.noise(q.x, q.y, q.z, q.mode === PartMode.THROWN ? 22 : 14, -1);
          // A bowled head rolls on; anything else drags.
          if (tr.ny > 0.7 && free) { const drag = q.mode === PartMode.THROWN ? 0.985 : 0.82; q.vx *= drag; q.vz *= drag; }
          if (q.mode === PartMode.FLIGHT) { q.mode = PartMode.LOOSE; q.by = -1; q.vx *= 0.3; q.vy *= 0.3; q.vz *= 0.3; }
          if (tr.ny > 0.7 && free && q.mode !== PartMode.FLIGHT && Math.hypot(q.vx, q.vy, q.vz) < 0.5) { q.mode = PartMode.REST; q.vx = q.vy = q.vz = 0; q.changed = this.tick; break; }
          const left = 1 - tr.t;
          dx = q.vx * DT * left; dy = q.vy * DT * left; dz = q.vz * DT * left;
        }
      } else { q.x += dx; q.y += dy; q.z += dz; }
      if (free) q.changed = this.tick;
      if (q.y < this.depth - 8) { q.live = false; q.changed = this.tick; if (q.bit === LimbBit.HEAD) { const p = this.byId(q.origin); if (p && !(p.s.mask & LimbBit.HEAD)) this.kill(p, p.id); } }
    }
  }

  /** A thrown or returning part hurts enemies it passes through, once each. */
  private partHits(q: Part): void {
    const sp = Math.hypot(q.vx, q.vy, q.vz);
    if (sp < MAGNET.minImpactSpeed) return;
    const me = this.byId(q.by);
    for (const p of this.players) {
      if (p.id === q.by || !p.s.alive || allied(p.team, me?.team ?? -1) || ((p.id < 32 ? q.hitLo : q.hitHi) >>> (p.id & 31)) & 1) continue;
      const s = p.s;
      if (segSeg(q.x, q.y, q.z, q.vx * DT, q.vy * DT, q.vz * DT, s.x, s.y + 0.3, s.z, s.x, s.y + s.height - 0.3, s.z, hitT) > 0.55 * 0.55) continue;
      if (p.id < 32) q.hitLo |= 1 << p.id; else q.hitHi |= 1 << (p.id - 32);
      const mass = COMBAT.mass[bitIndex(q.bit)];
      const thrown = q.mode === PartMode.FLIGHT;
      this.damage(p, q.by, LimbBit.TORSO, thrown ? q.power * MAGNET.damagePerKg : sp * mass * MAGNET.recallDamagePerMomentum,
        q.x, q.y, q.z, q.vx / sp, 0.2, q.vz / sp, thrown ? 5 : 2.5);
      if (thrown) { q.mode = PartMode.LOOSE; q.by = -1; q.vx *= -0.15; q.vz *= -0.15; }
    }
  }

  // ---- stepping

  /** Run one player's command. `rewind` is how many ticks in the past they saw everyone else. */
  stepPlayer(p: Player, cmd: Cmd, rewind: number): void {
    this.actor = p; p.stepped = this.tick;
    this.seenFor = -1;
    this.behind = Math.max(0, Math.round(rewind));
    this.rewind = Math.min(NET.maxRewindTicks, this.behind);
    if (!p.s.alive) {
      p.s.respawnT -= DT;
      if (p.s.respawnT <= 0 && this.autoRespawn) this.respawn(p);
    }
    let n = 0;
    for (const o of this.players) {
      if (o === p || !o.s.alive || !onFoot(o.s.move)) continue;
      const b = this.bodies;
      b[n * 4] = o.s.x; b[n * 4 + 1] = o.s.y; b[n * 4 + 2] = o.s.z; b[n * 4 + 3] = o.s.height;
      if (++n === 64) break;
    }
    this.bodyCount = n;
    const { fleet } = this;
    if (fleet.list.length) {
      if (p.s.seat) { fleet.drive(p, cmd); this.col.skip = truckOf(p.s.seat); }
      // Trucks stand where this player saw them, for their feet as for their eyes.
      fleet.pose(p.s.seat && placeOf(p.s.seat) === 0 ? 0 : this.rewind);
    }
    if (p.s.haul) { if (this.batteries) this.batteries.before(p, cmd); else p.s.haul = 0; }
    // Slice 17 Stage 4: passenger searchlight aim + weapon lock, and cab F shock-cage trigger.
    let restoreButtons = cmd.buttons;
    if (p.s.alive && p.s.seat) {
      const seat = placeOf(p.s.seat), v = fleet.of(p);
      if (v && v.live && !v.s[T.DEAD]) {
        if (seat === Seat.PASSENGER && v.s[T.SEARCH] > 0) {
          v.s[T.SYAW] = Math.fround(cmd.yaw);
          v.s[T.SPITCH] = Math.fround(clamp(cmd.pitch, -0.7, 0.7));
          cmd.buttons &= ~Btn.FIRE;
        }
        if ((cmd.buttons & Btn.KICK) && !(p.s.prev & Btn.KICK)) this.horde?.shove(p, v, seat);
        // Weapon 2 at the bed gun is the harpoon, where one is fitted.
        if (seat === Seat.GUNNER && this.workshop && spears(v.kit)) {
          const spear = spearInHand(v.kit, seat, cmd.slot);
          this.workshop.harpoons.trigger(p, v, spear && (cmd.buttons & Btn.FIRE) !== 0, cmd.yaw, cmd.pitch);
          if (spear) cmd.buttons &= ~Btn.FIRE;
        }
        cmd.buttons = this.thumper.before(p, v, cmd.buttons);
        if (v.dockMount >= 0) this.manSling.before(p, v, cmd.buttons, this.tick + 1 - this.behind);
        if (seat <= Seat.PASSENGER && (cmd.buttons & Btn.MAGNET) && !(p.s.prev & Btn.MAGNET)) {
          this.fireShockCage(p, v);
          cmd.buttons &= ~Btn.MAGNET;
        }
      }
    }
    this.boarding = -1;
    stepPlayer(p.s, cmd, this);
    if (this.boarding >= 0) fleet.board(p, this.boarding); else if (p.s.rwho < -1) fleet.sweep(p);
    cmd.buttons = restoreButtons;
    this.col.skip = -1;
    if (this.rewind) fleet.pose(0);
    if (cmd.op) {
      if (cmd.op === Op.POWER_FIRE) this.ultimates?.fire(p);
      else if (cmd.op === Op.TAKE_CORE) this.ultimates?.takeCore(p);
      else if (cmd.op === Op.FEED) { const mate = this.byId(cmd.opArg); if (mate) this.ultimates?.feed(p, mate); }
      else if (cmd.op === Op.REBUILD) p.wantParts = cmd.opArg;
      else if (cmd.op === Op.REPAIR_ANSWER) this.mechanics?.answer(p, cmd.opArg, this.tick, this.behind, 0);
      else if (cmd.op === Op.OVERCLOCK_JOB) { const v = this.fleet.of(p); if (v) this.mechanics?.start(p, v, 'overclock', 0, this.tick); }
      else if (cmd.op === Op.DOCK) {
        const v = this.fleet.of(p) ?? this.fleet.list.find((q) => q.live && !q.s[T.DEAD] && Math.hypot(q.s[T.X] - p.s.x, q.s[T.Z] - p.s.z) < 8);
        if (v) this.fleet.dock(p, v, cmd.opArg === 255 ? -1 : cmd.opArg - 1);
      }
      else if (cmd.op === Op.SEAT_PICK) this.fleet.pickSeat(p, cmd.opArg);
      else if (cmd.op === Op.FLARE) this.throwFlare(p);
      else if (cmd.op === Op.SEARCHLIGHT) this.toggleSearchlight(p);
      else if (cmd.op === Op.HORN) this.honk(p);
      else if (cmd.op === Op.PLOUGH_POS) this.setPloughPos(p, cmd.opArg);
      else if (cmd.op === Op.SHOCK_CAGE) { const v = this.fleet.of(p); if (v && placeOf(p.s.seat) <= Seat.PASSENGER) this.fireShockCage(p, v); }
      else if (this.workshop?.request(p, cmd.op, cmd.opArg)) { /* handled */ }
      else this.onOp?.(p, cmd.op, cmd.opArg);
    }
    this.arsenal.use(p, cmd);
    this.pods?.shoulder(p, cmd);
    if (p.s.alive && isDown(p.s)) this.drained(p); else if (p.s.alive) p.s.respawnT = 0;
    if (!p.s.seat && (p.s.y < this.depth || Math.abs(p.s.x) > this.edge || Math.abs(p.s.z) > this.edge)) this.respawn(p);
  }

  /** Out of blood: dead. A machine only stops, and has a while for somebody to start it again. */
  private drained(p: Player): void {
    const s = p.s;
    if (!machine(p.team)) { this.kill(p, p.hurtBy); return; }
    if (s.respawnT <= 0) { s.respawnT = this.pods ? PODS.beep : BODY.down; this.event(Ev.DOWN, p.id, p.hurtBy, 0, 0, s.x, s.y, s.z, s.yaw, 0); }
    s.respawnT -= DT;
    if (s.respawnT > 0) return;
    if (!this.arsenal.pop(p, p.hurtBy)) this.kill(p, p.hurtBy); else this.pods?.begin(p, 0);
  }

  /** Brains, bullets and loose parts. Call once per tick, after the players' own commands. */
  step(): void {
    for (const p of this.players) {
      if (!p.brain) continue;
      p.brain(p, this);
      p.cmd.seq++;
      this.stepPlayer(p, p.cmd, 0);
    }
    this.paths.run(WAYS);
    this.fleet.step();
    this.col.skip = -2;
    for (let k = this.bullets.count - 1; k >= 0; k--) if (!this.bullets.advance(k, this.col, this.strike, null)) this.bullets.remove(k);
    this.col.skip = -1;
    this.stepParts();
    this.arsenal.step();
    this.foes.step();
    this.extra?.step();
    if (this.level.resupply) for (const p of this.players) if (p.s.alive && this.atLocker(p)) this.resupply(p);
    this.workshop?.harpoons.tick();
    this.horde?.tick();
    this.pods?.tick();
    this.ultimates?.tick();
    this.mechanics?.tick();
    this.thumper.tick(); this.socket.tick(); this.manSling.tick();
    this.workshop?.tick();
    this.batteries?.tick();
    this.looseParts.tick();
    this.flares.step(this.col, this.tick);
    this.stepNoise();
    this.record();
    this.tick++;
  }

  /** Slice 17 Stage 3: feed live truck noise sources into the room noise field and sync `T.NOISE` for the HUD bar. */
  private stepNoise(): void {
    const list = this.fleet.list;
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      if (!v.live || v.s[T.DEAD]) continue;
      const s = v.s;
      const exMult = (s[T.LOST] & PartBit.EXHAUST) !== 0 ? NO_EXHAUST_MULT : 1;
      if (!s[T.STALL] && rpmOf(s) > limitOf(s) * 0.8) {
        this.noiseField.emit(s[T.X], s[T.Z], NoiseKind.ENGINE_HIGH, exMult, v.id);
      }
      if (s[T.STALL] > 0 && s[T.CRANK] > 0) {
        this.noiseField.emit(s[T.X], s[T.Z], NoiseKind.CRANK, exMult, v.id);
      }
      if (s[T.FAULT] === Fault.HORN && s[T.WARN] <= 0) {
        this.noiseField.emit(s[T.X], s[T.Z], NoiseKind.STUCK_HORN, 1, v.id);
      }
      if (s[T.SEARCH] > 0) {
        this.noiseField.emit(s[T.X], s[T.Z], NoiseKind.SEARCHLIGHT, 1, v.id);
      }
    }
    this.noiseField.step(DT);
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      if (!v.live) continue;
      v.s[T.NOISE] = Math.fround(this.noiseField.truckLevel[v.id]);
    }
  }

  /** Stage 4 item 11: Throw a burning road flare from any seat or on foot (draws from cab flare stash). */
  throwFlare(p: Player): boolean {
    if (!p.s.alive) return false;
    let v: Vehicle | null = this.fleet.of(p);
    if (!v) {
      let best: Vehicle | null = null, bd = 30;
      for (const q of this.fleet.list) {
        if (!q.live || q.s[T.DEAD] || q.kind >= 4 || q.s[T.FLARES] < 1) continue;
        const d = Math.hypot(q.s[T.X] - p.s.x, q.s[T.Z] - p.s.z);
        if (d < bd) { bd = d; best = q; }
      }
      v = best ?? this.fleet.list.find((q) => q.live && !q.s[T.DEAD] && q.kind < 4 && q.s[T.FLARES] >= 1) ?? null;
    }
    if (!v || v.s[T.FLARES] < 1) return false;
    v.s[T.FLARES] = Math.max(0, Math.floor(v.s[T.FLARES]) - 1);
    v.changed = v.touched = this.tick;
    const yaw = p.s.yaw, pitch = clamp(p.s.pitch, -0.8, 0.6), cp = Math.cos(pitch);
    const fx = Math.sin(yaw) * cp, fy = -Math.sin(pitch), fz = Math.cos(yaw) * cp;
    const sx = p.s.x + fx * 0.8, sy = p.s.y + p.s.eye - 0.15, sz = p.s.z + fz * 0.8;
    const f = this.flares.throw(sx, sy, sz, fx * 15 + p.s.vx, fy * 15 + 4.5, fz * 15 + p.s.vz, this.tick);
    this.noiseField.emit(f.x, f.z, NoiseKind.FLARE, 1, -1);
    this.event(Ev.RIG, p.id, v.id, Rig.FLARE, f.id, sx, sy, sz, yaw, pitch);
    return true;
  }

  /** Stage 4 item 12: Passenger toggles roof searchlight (`Up.LIGHTS`). */
  toggleSearchlight(p: Player): boolean {
    const v = this.fleet.of(p);
    if (!p.s.alive || !v || !v.live || v.s[T.DEAD] || placeOf(p.s.seat) !== Seat.PASSENGER) return false;
    if (power(v.kit, Up.LIGHTS) <= 0) return false;
    if (v.s[T.SEARCH] > 0) {
      v.s[T.SEARCH] = 0;
    } else {
      if (v.s[T.CHARGE] <= 0.02) return false;
      v.s[T.SEARCH] = 1;
      v.s[T.SYAW] = Math.fround(p.s.yaw);
      v.s[T.SPITCH] = Math.fround(clamp(p.s.pitch, -0.7, 0.7));
    }
    v.changed = v.touched = this.tick;
    this.event(Ev.RIG, p.id, v.id, Rig.SEARCH, v.s[T.SEARCH], v.s[T.X], v.s[T.Y] + 1.4, v.s[T.Z], v.s[T.SYAW], v.s[T.SPITCH]);
    return true;
  }

  /** Stage 4 item 14: Driver sets ram plough blade height (`0` mid, `1` low scoop, `2` high shield; `255` cycles). */
  /** The horn on purpose: it calls the dead to the truck and away from whoever is on foot. */
  honk(p: Player): boolean {
    const v = this.fleet.of(p);
    if (!p.s.alive || !v || !v.live || v.s[T.DEAD] || placeOf(p.s.seat) !== Seat.DRIVER || v.s[T.CHARGE] < 0.02 || this.tick - v.honked < HONK_TICKS) return false;
    v.honked = this.tick; v.s[T.CHARGE] = Math.max(0, v.s[T.CHARGE] - 0.002); v.touched = this.tick;
    this.noiseField.emit(v.s[T.X], v.s[T.Z], NoiseKind.HORN, 1, v.id);
    this.noise(v.s[T.X], v.s[T.Y], v.s[T.Z], 60, p.id);
    this.event(Ev.EMOTE, p.id, v.id, 5, 1, v.s[T.X], v.s[T.Y] + 1, v.s[T.Z], 0, 0);
    return true;
  }
  setPloughPos(p: Player, arg: number): boolean {
    const v = this.fleet.of(p);
    if (!p.s.alive || !v || !v.live || v.s[T.DEAD] || placeOf(p.s.seat) !== Seat.DRIVER) return false;
    if (power(v.kit, Up.PLOUGH) <= 0) return false;
    const pos = arg === 255 ? (Math.round(v.s[T.PLOUGH]) + 1) % 3 : clamp(arg, 0, 2) | 0;
    v.s[T.PLOUGH] = pos;
    v.changed = v.touched = this.tick;
    this.event(Ev.RIG, p.id, v.id, Rig.PLOUGH, pos, v.s[T.X], v.s[T.Y] + 0.5, v.s[T.Z], 0, 0);
    return true;
  }

  /** Stage 4 item 13: Cab shock cage discharge (`Up.CAGES`, costs 0.14 battery, 8 s cooldown, throws all clingers 3–5 m). */
  fireShockCage(p: Player, v: Vehicle): boolean {
    if (!p.s.alive || !v.live || v.s[T.DEAD] || power(v.kit, Up.CAGES) <= 0) return false;
    if (v.s[T.SHOCK_CD] > 0 || v.s[T.CHARGE] < 0.14) return false;
    v.s[T.CHARGE] = Math.max(0, v.s[T.CHARGE] - 0.14);
    v.s[T.SHOCK_CD] = 8.0;
    v.changed = v.touched = this.tick;
    const thrown = this.horde ? this.horde.shockTruck(v) : 0;
    this.noiseField.emit(v.s[T.X], v.s[T.Z], NoiseKind.SHOCK_CAGE, 1, v.id);
    this.event(Ev.RIG, p.id, v.id, Rig.SHOCK, thrown, v.s[T.X], v.s[T.Y] + 1.0, v.s[T.Z], 0, 0);
    return true;
  }

  private record(): void {
    this.fleet.remember();
    const o = (this.tick % HN) * HF;
    for (const p of this.players) {
      const h = p.hist, s = p.s;
      h[o] = s.x; h[o + 1] = s.y; h[o + 2] = s.z; h[o + 3] = s.yaw; h[o + 4] = s.pitch; h[o + 5] = s.move; h[o + 6] = s.height; h[o + 7] = s.mask; h[o + 8] = s.alive; h[o + 9] = s.cover; h[o + 10] = s.peek; h[o + 11] = s.lean; h[o + 12] = s.cnx; h[o + 13] = s.cnz; h[o + 14] = s.cside;
    }
  }
}
const FRESH = newPlayerState();

/** Brains for range dummies and load tests. Real enemies come in a later slice. */
export const Brains = {
  still(p: Player): void { p.cmd.buttons = 0; },
  /** Walks back and forth across its spawn. */
  pace(p: Player, w: World): void {
    p.cmd.yaw = p.spawn.yaw;
    p.cmd.mx = Math.sin((w.tick / TICK_HZ) * 0.9 + p.id) > 0 ? 0.6 : -0.6;
    p.cmd.buttons = 0;
  },
  /** Test dummy: stands or paces, and fires short, imperfect bursts at whoever it can see while `rules.shoot` is on. */
  dummy(paces: boolean) {
    return (p: Player, w: World): void => {
      const c = p.cmd, s = p.s;
      c.buttons = 0; c.mx = 0; c.pitch = 0; c.yaw = p.spawn.yaw;
      if (paces) Brains.pace(p, w);
      if (!w.rules.shoot || !s.alive) return;
      let foe: Player | null = null, near = 60;
      for (const o of w.players) {
        if (allied(o.team, p.team) || !o.s.alive) continue;
        const d = Math.hypot(o.s.x - s.x, o.s.y - s.y, o.s.z - s.z);
        if (d < near && w.col.clear(s.x, s.y + s.eye, s.z, o.s.x, o.s.y + o.s.height * 0.7, o.s.z)) { near = d; foe = o; }
      }
      if (!foe) return;
      const t = w.tick + p.id * 41, wob = 0.02 + 0.25 / near;
      c.yaw = Math.atan2(foe.s.x - s.x, foe.s.z - s.z) + Math.sin(t * 0.031) * wob;
      c.pitch = Math.atan2(s.y + s.eye - foe.s.y - foe.s.height * 0.7, Math.hypot(foe.s.x - s.x, foe.s.z - s.z)) + Math.sin(t * 0.047) * wob * 0.6;
      // Three rounds, then a pause long enough to answer.
      if (s.jam) c.buttons = t % 30 === 0 ? Btn.RELOAD : 0;
      else if (t % 100 < 16) c.buttons = Btn.FIRE;
    };
  },
  /** Runs, jumps and shoots constantly: the worst case for budgets. */
  busy(p: Player, w: World): void {
    const t = w.tick / TICK_HZ + p.id * 1.7;
    p.cmd.yaw = lerp(-3, 3, (Math.sin(t * 0.4) + 1) / 2);
    p.cmd.pitch = Math.sin(t * 0.7) * 0.15;
    p.cmd.mz = 1;
    p.cmd.mx = Math.sin(t * 0.9);
    p.cmd.slot = 0;
    if (p.s.jam && w.tick % 30 === 0) { p.cmd.buttons = Btn.RELOAD; return; }
    p.cmd.buttons = Btn.FIRE | (Math.sin(t) > 0.3 ? Btn.ADS : 0) | (Math.sin(t * 1.3) > 0.95 ? Btn.JUMP : 0);
  },
};
