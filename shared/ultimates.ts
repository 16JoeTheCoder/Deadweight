// Slice 10 Stages 1 & 2: Power slot, Ultimate Cores (no squad repeats), Battery Feeding (LOW_POWER floor = 20),
// Damage & Navigation Volumes (never editing static colliders), Stasis Field held bullets (max 96), and all 12 Ultimates!
// Deterministic 60 Hz simulation in shared/, server-authoritative from player view at Op tick.
import { Ev, FULL_BODY_MASK, LOW_POWER, LimbBit, Move, PartMode, truckOf } from './contracts.ts';
import { ZKind, ZState, isAbom, type Zombie } from './horde.ts';
import { clamp, nextSeed, rand, segSeg } from './math.ts';
import { newTrace, type Collider } from './collide.ts';
import type { PlayerState } from './player.ts';
import { DT, TICK_HZ } from './tuning.ts';
import { T, TRUCK_SCALE } from './truck.ts';
import type { Player, World } from './world.ts';

export const Ult = {
  NONE: 0,
  ORBITAL_STRIKE: 1,
  ARC_BLAST: 2,
  MAGNET_STORM: 3,
  TITAN_FRAME: 4,
  BLACK_HOLE: 5,
  CRYO_WAVE: 6,
  CHAIN_LIGHTNING: 7,
  RAIL_LANCE: 8,
  FAULT_LINE: 9,
  PART_SWARM: 10,
  REBIRTH: 11,
  STASIS_FIELD: 12,
} as const;
export const ULT_COUNT = 12;

export interface UltDef {
  id: number;
  name: string;
  cost: number;
  cooldown: number;
  windup: number;
  duration: number;
  radius: number;
}

export const ULT_DEFS: Record<number, UltDef> = {
  [Ult.ORBITAL_STRIKE]: { id: 1, name: 'Orbital Strike', cost: 42, cooldown: 120, windup: 2.6, duration: 11.0, radius: 4.5 },
  [Ult.ARC_BLAST]: { id: 2, name: 'Arc Blast', cost: 34, cooldown: 95, windup: 1.0, duration: 0.6, radius: 3 },
  [Ult.MAGNET_STORM]: { id: 3, name: 'Magnet Storm', cost: 38, cooldown: 115, windup: 0.8, duration: 4.5, radius: 25 },
  [Ult.TITAN_FRAME]: { id: 4, name: 'Titan Frame', cost: 45, cooldown: 140, windup: 0.8, duration: 15.0, radius: 5 },
  [Ult.BLACK_HOLE]: { id: 5, name: 'Black Hole', cost: 44, cooldown: 130, windup: 0.5, duration: 3.5, radius: 16 },
  [Ult.CRYO_WAVE]: { id: 6, name: 'Cryo Wave', cost: 32, cooldown: 90, windup: 0.5, duration: 6.0, radius: 20 },
  [Ult.CHAIN_LIGHTNING]: { id: 7, name: 'Chain Lightning', cost: 36, cooldown: 105, windup: 0.4, duration: 8.0, radius: 14 },
  [Ult.RAIL_LANCE]: { id: 8, name: 'Rail Lance', cost: 40, cooldown: 120, windup: 1.5, duration: 10.0, radius: 2.6 },
  [Ult.FAULT_LINE]: { id: 9, name: 'Fault Line', cost: 38, cooldown: 115, windup: 0.6, duration: 20.0, radius: 3.2 },
  [Ult.PART_SWARM]: { id: 10, name: 'Part Swarm', cost: 36, cooldown: 110, windup: 0.5, duration: 20.0, radius: 18 },
  [Ult.REBIRTH]: { id: 11, name: 'Rebirth', cost: 55, cooldown: 180, windup: 0.8, duration: 1.0, radius: 30 },
  [Ult.STASIS_FIELD]: { id: 12, name: 'Stasis Field', cost: 38, cooldown: 115, windup: 0.4, duration: 8.0, radius: 15 },
};

/** Painted on the ground ahead: aimed first, fired by a second press. The beams follow the user's look until they leave. */
export const AIMED: ReadonlySet<number> = new Set([Ult.ORBITAL_STRIKE, Ult.BLACK_HOLE, Ult.STASIS_FIELD]);
export const BEAMS: ReadonlySet<number> = new Set([Ult.ARC_BLAST, Ult.RAIL_LANCE]);
/** How far a spot can be painted, metres; how long the pillar burns, seconds. */
const PAINT = 70, BURN = 1;
/** Where a beam leaves the chest, above the feet. */
export const CHEST = 1.25;
const trace = newTrace();
/** The spot on the ground a player is painting. The same answer on both ends. False: nothing to stand it on, or no open sky above. */
export function paint(s: PlayerState, col: Collider, sky: boolean, out: { x: number; y: number; z: number }): boolean {
  const cp = Math.cos(s.pitch), dx = Math.sin(s.yaw) * cp, dy = -Math.sin(s.pitch), dz = Math.cos(s.yaw) * cp, ey = s.y + s.eye;
  const was = col.skip;
  col.skip = s.seat ? truckOf(s.seat) : was;
  col.sweep(s.x, ey, s.z, dx * PAINT, dy * PAINT, dz * PAINT, 0, 0, trace);
  col.skip = was;
  const t = Math.max(0, trace.t * PAINT - 0.3);
  out.x = s.x + dx * t; out.z = s.z + dz * t; out.y = ey + dy * t;
  // Down to the ground below it, off walls and out of the air.
  col.sweep(out.x, out.y + 0.2, out.z, 0, -60, 0, 0, 0, trace);
  if (trace.brush < 0 && trace.t >= 1) return false;
  out.y += 0.2 - 60 * trace.t;
  return !sky || col.clear(out.x, out.y + 0.6, out.z, out.x, out.y + 60, out.z);
}

/** Dropped Ultimate Core in the world. Hold X to take; rolls a non-repeating ultimate for the squad! */
export interface CoreDrop {
  id: number;
  live: boolean;
  x: number; y: number; z: number;
  /** Optional pre-rolled ultimate (0 = roll on pickup from unheld ultimates). */
  ultId: number;
}

/** Active ultimate effect / damage & navigation volume (never edits static colliders!). */
export interface ActiveUlt {
  id: number;
  ultId: number;
  owner: number;
  startTick: number;
  x: number; y: number; z: number;
  yaw: number; pitch: number;
  /** Feed multiplier (1.0 .. 1.5). */
  scale: number;
  elapsed: number;
  windup: number;
  duration: number;
  fired: boolean;
  /** How far a beam gets before a wall, metres. */
  len: number;
  /** True for braced Arc Blast (no user shove + longer beam). */
  braced: boolean;
  /** Stasis Field held squad bullets (max 96, oldest land first when dome ends). */
  heldBullets: { ox: number; oy: number; oz: number; dx: number; dy: number; dz: number; damage: number; owner: number }[];
}

const tmpSeg = { t: 0 }, spot = { x: 0, y: 0, z: 0 };
const MAX_STASIS_BULLETS = 96;

export class Ultimates {
  readonly w: World;
  readonly cores: CoreDrop[] = [];
  readonly active: ActiveUlt[] = [];
  /** Zombie slot -> frozen seconds remaining (Cryo Wave). */
  readonly frozen = new Float32Array(80);
  /** Optional bridge/roof guard callback (true if world (x, z) is under a roof/tunnel or on a bridge). */
  underRoof: (x: number, z: number) => boolean = () => false;
  onBridge: (x: number, z: number) => boolean = () => false;
  /** Weather wetness multiplier for Chain Lightning spread. */
  rainSpread = 1;
  /** Telemetry for balance verification. */
  killsByUlt = new Int32Array(ULT_COUNT + 1);
  batterySpentByUlt = new Float64Array(ULT_COUNT + 1);

  private seed: number;
  private nextId = 1;

  constructor(w: World, seed = 1) {
    this.w = w;
    this.seed = nextSeed(seed ^ 0x554c5453);
  }

  private rnd(): number { this.seed = nextSeed(this.seed); return rand(this.seed); }

  shift(dx: number, dz: number): void {
    for (const c of this.cores) if (c.live) { c.x += dx; c.z += dz; }
    for (const a of this.active) {
      a.x += dx; a.z += dz;
      for (const b of a.heldBullets) { b.ox += dx; b.oz += dz; }
    }
  }

  // ---------------------------------------------------------------- cores & non-repeating squad rolls

  /** Roll a random ultimate (1..12) not currently held by anyone in team 0! */
  rollForSquad(): number {
    const held = new Set<number>();
    for (const p of this.w.players) if (p.team === 0 && p.s.powerId > 0) held.add(p.s.powerId);
    const avail: number[] = [];
    for (let id = 1; id <= ULT_COUNT; id++) if (!held.has(id)) avail.push(id);
    if (!avail.length) return 1 + Math.floor(this.rnd() * ULT_COUNT);
    return avail[Math.floor(this.rnd() * avail.length)];
  }

  /** Drop an ultimate core from an abomination kill (Yoke 15%, Howler and Tailgater 20%, Trawler 50%, Landslide 100%) or event/torso loss. */
  maybeDropFromAbom(kind: number, x: number, y: number, z: number): CoreDrop | null {
    const chance = kind === ZKind.LANDSLIDE ? 1 : kind === ZKind.TRAWLER ? 0.5 : kind === ZKind.YOKE ? 0.15 : isAbom(kind) ? 0.2 : 0;
    if (chance <= 0 || this.rnd() > chance) return null;
    return this.dropCore(x, y, z, 0);
  }

  dropCore(x: number, y: number, z: number, ultId = 0): CoreDrop {
    const c: CoreDrop = { id: this.nextId++, live: true, x, y, z, ultId };
    if (this.cores.length >= 6) this.cores.shift();
    this.cores.push(c);
    return c;
  }

  /** Robot picks up nearest live core within 3.5 m (assigns non-repeating ultimate from squad pool). */
  takeCore(p: Player): boolean {
    if (!p.s.alive || p.team !== 0) return false;
    const c = this.coreBy(p);
    if (!c) return false;
    c.live = false; this.cores.splice(this.cores.indexOf(c), 1);
    // The one it had stays behind for somebody else.
    if (p.s.powerId > 0) this.dropCore(p.s.x, p.s.y, p.s.z, p.s.powerId);
    const id = c.ultId > 0 ? c.ultId : this.rollForSquad();
    p.s.powerId = id;
    p.s.powerCd = 0;
    p.s.powerFeed = 0;
    this.w.event(Ev.ULT, p.id, id, 4, 0, p.s.x, p.s.y + 1.2, p.s.z, 0, 0);
    return true;
  }

  /** The core within reach, if any. */
  coreBy(p: Player): CoreDrop | null { return this.cores.find((o) => o.live && Math.hypot(o.x - p.s.x, o.z - p.s.z) < 2.6 && Math.abs(o.y - p.s.y) < 3) ?? null; }

  /** A robot that is gone for good, head and all, leaves its core to the others. A head that gets away keeps it. */
  onLost(p: Player): void {
    if (p.s.powerId > 0) {
      this.dropCore(p.s.x, p.s.y, p.s.z, p.s.powerId);
      p.s.powerId = 0; p.s.powerCd = 0; p.s.powerFeed = 0;
    }
  }

  // ---------------------------------------------------------------- battery feeding (LOW_POWER = 20 floor)

  /** Teammate `feeder` pours battery into `receiver`'s next ultimate (up to +50% size), stopping at LOW_POWER (20). */
  feed(feeder: Player, receiver: Player, amount = 10): boolean {
    if (!feeder.s.alive || !receiver.s.alive || feeder === receiver || feeder.team !== receiver.team) return false;
    if (receiver.s.powerId <= 0 || receiver.s.powerFeed >= 0.5) return false;
    const avail = feeder.s.power - LOW_POWER;
    if (avail <= 0) return false;
    const give = Math.min(amount, avail, (0.5 - receiver.s.powerFeed) * 60);
    if (give <= 0) return false;
    feeder.s.power -= give;
    receiver.s.powerFeed = clamp(receiver.s.powerFeed + give / 60, 0, 0.5);
    return true;
  }

  // ---------------------------------------------------------------- firing all 12 ultimates

  canFire(p: Player): boolean {
    const id = p.s.powerId;
    if (!p.s.alive || id <= 0 || id > ULT_COUNT || p.s.powerCd > 0) return false;
    const def = ULT_DEFS[id];
    // Battery floor: cannot fire if it would drop user below LOW_POWER (20)!
    if (p.s.power - def.cost < LOW_POWER) return false;
    if (id === Ult.TITAN_FRAME && p.s.move === Move.SEAT) return false;
    return true;
  }

  /** A friend close behind, who takes the kick. */
  private bracing(p: Player): boolean {
    const sy = Math.sin(p.s.yaw), cy = Math.cos(p.s.yaw);
    return this.w.players.some((o) => {
      if (o === p || o.team !== p.team || !o.s.alive) return false;
      const dx = o.s.x - p.s.x, dz = o.s.z - p.s.z;
      return Math.hypot(dx, dz) < 2.8 && dx * sy + dz * cy < -0.2;
    });
  }
  /** A beam goes on until a wall or the ground stops it. */
  private reach(u: ActiveUlt, len: number): number {
    const cp = Math.cos(u.pitch), col = this.w.col;
    col.skip = -2;
    col.sweep(u.x, u.y + CHEST, u.z, Math.sin(u.yaw) * cp * len, -Math.sin(u.pitch) * len, Math.cos(u.yaw) * cp * len, 0, 0, trace);
    col.skip = -1;
    return Math.max(2, len * trace.t);
  }
  /** One of the dead is caught: hurt, and thrown along `yaw` if that finishes it. */
  private strike(u: ActiveUlt, z: Zombie, damage: number, yaw: number, force: number, weak = false): void {
    const h = this.w.horde!;
    h.blow(yaw, force);
    h.hurtZombie(z, damage, LimbBit.TORSO, u.owner, weak);
    if (!z.live) this.killsByUlt[u.ultId]++;
  }
  /** Everything along a beam from the chest, piles too. */
  private lane(u: ActiveUlt, halfW: number, damage: number, force: number, weak: boolean): void {
    const h = this.w.horde;
    if (!h) return;
    const cp = Math.cos(u.pitch), dx = Math.sin(u.yaw) * cp * u.len, dy = -Math.sin(u.pitch) * u.len, dz = Math.cos(u.yaw) * cp * u.len, y = u.y + CHEST;
    for (const p of h.piles) if (p.live && segSeg(u.x, y, u.z, dx, dy, dz, p.x, p.y, p.z, p.x, p.y + Math.max(1, p.height), p.z, tmpSeg) <= (halfW + 1.6) ** 2) h.collapsePile(p, u.owner);
    for (const z of h.list) {
      if (!z.live || segSeg(u.x, y, u.z, dx, dy, dz, z.x, z.y + 0.2, z.z, z.x, z.y + 1.7, z.z, tmpSeg) > (halfW + 0.3) ** 2) continue;
      // Along the beam, and out to the side they stood on.
      const side = (z.x - u.x) * Math.cos(u.yaw) - (z.z - u.z) * Math.sin(u.yaw);
      this.strike(u, z, damage, u.yaw + clamp(side * 0.45, -0.9, 0.9), force, weak);
    }
  }

  /** Server fires player's ultimate using their authoritative view (yaw, pitch, position) at this tick! */
  fire(p: Player): ActiveUlt | null {
    if (!this.canFire(p)) return null;
    const id = p.s.powerId, def = ULT_DEFS[id];
    const s = p.s;
    let tx = s.x, ty = s.y, tz = s.z;
    if (AIMED.has(id)) {
      const sky = id === Ult.ORBITAL_STRIKE;
      if (!paint(s, this.w.col, sky, spot) || (sky && this.underRoof(spot.x, spot.z))) return null;
      tx = spot.x; ty = spot.y; tz = spot.z;
    } else if (id === Ult.FAULT_LINE && this.onBridge(s.x, s.z)) return null;

    // Arc Blast bracing check: teammate standing within 2.5 m behind user!
    const braced = id === Ult.ARC_BLAST && this.bracing(p);

    const scale = 1 + clamp(s.powerFeed, 0, 0.5);
    s.power -= def.cost;
    s.powerCd = def.cooldown;
    s.powerFeed = 0;
    this.batterySpentByUlt[id] += def.cost;

    const u: ActiveUlt = {
      id: this.nextId++,
      ultId: id,
      owner: p.id,
      startTick: this.w.tick,
      x: tx, y: ty, z: tz,
      yaw: s.yaw, pitch: s.pitch,
      scale,
      elapsed: 0,
      windup: def.windup,
      duration: id === Ult.TITAN_FRAME ? def.duration * scale : def.duration,
      fired: false,
      len: 0,
      braced,
      heldBullets: [],
    };
    this.active.push(u);
    this.w.event(Ev.ULT, p.id, id, braced ? 2 : 0, scale, tx, ty, tz, s.yaw, s.pitch);
    return u;
  }

  /** Intercept a squad bullet if it enters an active Stasis Field dome (max 96 held bullets). */
  catchStasisBullet(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, damage: number, owner: number): boolean {
    for (const u of this.active) {
      if (u.ultId !== Ult.STASIS_FIELD || !u.fired) continue;
      const r = ULT_DEFS[Ult.STASIS_FIELD].radius * u.scale;
      if (Math.hypot(ox - u.x, oz - u.z) <= r + 4) {
        if (u.heldBullets.length >= MAX_STASIS_BULLETS) u.heldBullets.shift();
        u.heldBullets.push({ ox, oy, oz, dx, dy, dz, damage, owner });
        return true;
      }
    }
    return false;
  }

  /** Chain Lightning hook when a player with active `chainT > 0` hits a zombie! */
  onChainHit(owner: Player, hitZ: Zombie, baseDamage: number): void {
    const h = this.w.horde;
    if (!h || owner.s.chainT <= 0) return;
    const jumpRange = 14 * this.rainSpread;
    let jumps = 0;
    for (const z of h.list) {
      if (!z.live || z === hitZ || jumps >= 6) continue;
      if (Math.hypot(z.x - hitZ.x, z.z - hitZ.z) <= jumpRange) {
        this.w.event(Ev.ZHIT, owner.id, z.id - 64, 1, 1, z.x, z.y + 1.1, z.z, 0, 0);
        h.hurtZombie(z, baseDamage * 0.85, LimbBit.TORSO, owner.id, false);
        if (!z.live) this.killsByUlt[Ult.CHAIN_LIGHTNING]++;
        jumps++;
      }
    }
    // Arcs top up nearby teammates' batteries!
    for (const mate of this.w.players) {
      if (mate !== owner && mate.team === owner.team && mate.s.alive && Math.hypot(mate.s.x - owner.s.x, mate.s.z - owner.s.z) < 12) {
        mate.s.power = Math.min(100, mate.s.power + 6);
      }
    }
  }

  // ---------------------------------------------------------------- 60 Hz step

  tick(): void {
    const { w } = this, h = w.horde;

    // 1. Decay Cryo freeze timers & handle truck ram shatter (0 damage to truck!).
    for (let i = 0; i < this.frozen.length; i++) {
      if (this.frozen[i] <= 0) continue;
      this.frozen[i] = Math.max(0, this.frozen[i] - DT);
      const z = h?.list[i];
      if (!z || !z.live) { this.frozen[i] = 0; continue; }
      z.vx = 0; z.vz = 0; z.state = ZState.STAGGER; z.staggerT = Math.max(z.staggerT, 0.2);
      // Frozen zombies shatter on truck ram with zero damage to truck!
      for (const v of w.fleet.list) {
        if (v.live && !v.s[T.DEAD] && Math.hypot(v.s[T.X] - z.x, v.s[T.Z] - z.z) < 3.4 * TRUCK_SCALE) {
          h!.hurtZombie(z, 999, LimbBit.HEAD, -1, false);
          this.killsByUlt[Ult.CRYO_WAVE]++;
          this.frozen[i] = 0;
          break;
        }
      }
    }

    // Each footfall of a Titan crushes what is under it.
    if (h && w.tick % 24 === 0) for (const p of w.players) {
      if (p.s.titanT <= 0 || !p.s.alive || p.s.seat || Math.hypot(p.s.vx, p.s.vz) < 1) continue;
      for (const z of h.list) if (z.live && Math.hypot(z.x - p.s.x, z.z - p.s.z) < 2.6 && Math.abs(z.y - p.s.y) < 2.5) { h.blow(Math.atan2(z.x - p.s.x, z.z - p.s.z), 6); h.hurtZombie(z, 140, LimbBit.TORSO, p.id, false); if (!z.live) this.killsByUlt[Ult.TITAN_FRAME]++; }
      w.event(Ev.LAND, p.id, 0, 0, 14, p.s.x, p.s.y, p.s.z, 0, 0);
    }

    // 2. Step all active ultimates & damage/nav volumes.
    for (let i = this.active.length - 1; i >= 0; i--) {
      const u = this.active[i];
      u.elapsed += DT;
      if (!u.fired && u.elapsed >= u.windup) {
        u.fired = true;
        const o = w.byId(u.owner);
        // What starts at the user starts where they are now, and the beams go where they look now.
        if (!AIMED.has(u.ultId) && o) { u.x = o.s.x; u.y = o.s.y; u.z = o.s.z; }
        if (BEAMS.has(u.ultId) && o) {
          u.yaw = o.s.yaw; u.pitch = clamp(o.s.pitch, -0.5, 0.35); u.braced = u.ultId === Ult.ARC_BLAST && this.bracing(o);
          u.len = this.reach(u, u.ultId === Ult.RAIL_LANCE ? 300 : (u.braced ? 52 : 40) * u.scale);
        }
        w.event(Ev.ULT, u.owner, u.ultId, 1 | (u.braced ? 2 : 0), u.len || ULT_DEFS[u.ultId].radius * u.scale, u.x, u.y, u.z, u.yaw, u.pitch);
        this.impact(u);
      }
      if (u.fired) this.sustain(u);
      if (u.elapsed >= u.windup + u.duration) {
        this.finish(u);
        this.active.splice(i, 1);
      }
    }
  }

  private killInRadius(u: ActiveUlt, cx: number, cz: number, radius: number, damage: number, collapsePiles = true, force = 7): void {
    const h = this.w.horde;
    if (!h) return;
    if (collapsePiles) {
      for (const p of h.piles) if (p.live && Math.hypot(p.x - cx, p.z - cz) <= radius + 2.5) h.collapsePile(p, u.owner);
    }
    for (const z of h.list) {
      if (!z.live) continue;
      const d = Math.hypot(z.x - cx, z.z - cz);
      if (d <= radius) this.strike(u, z, damage, Math.atan2(z.x - cx, z.z - cz), force);
    }
  }

  private impact(u: ActiveUlt): void {
    const { w } = this, h = w.horde, owner = w.byId(u.owner);
    const sy = Math.sin(u.yaw), cy = Math.cos(u.yaw);

    switch (u.ultId) {
      case Ult.ORBITAL_STRIKE: {
        // What stands at the edge is thrown clear.
        const r = ULT_DEFS[Ult.ORBITAL_STRIKE].radius * u.scale;
        if (h) for (const z of h.list) if (z.live) {
          const d = Math.hypot(z.x - u.x, z.z - u.z);
          if (d > r && d < r * 2.2) { z.state = ZState.STAGGER; z.staggerT = 1.6; z.vx = ((z.x - u.x) / d) * 11; z.vz = ((z.z - u.z) / d) * 11; z.changed = w.tick; }
        }
        break;
      }
      case Ult.ARC_BLAST: {
        // A lane through hordes and piles, which costs the user some chest and a shove.
        if (owner && owner.s.alive) {
          owner.integrity[1] = Math.max(10, owner.integrity[1] - 15); w.wounds(owner);
          if (!u.braced && owner.s.move !== Move.SEAT) { owner.s.vx -= sy * 11; owner.s.vz -= cy * 11; }
        }
        this.lane(u, 1.5 * u.scale, 420, 13, false);
        break;
      }
      case Ult.MAGNET_STORM: {
        // Lift loose parts/limbs within 25 m and slam dead; return squad dropped limbs to owners!
        const r = ULT_DEFS[Ult.MAGNET_STORM].radius * u.scale;
        this.killInRadius(u, u.x, u.z, r, 140, true);
        for (const pt of w.parts) {
          if (pt.live && Math.hypot(pt.x - u.x, pt.z - u.z) <= r) {
            pt.mode = PartMode.RECALL; pt.by = pt.origin; pt.changed = w.tick;
          }
        }
        break;
      }
      case Ult.TITAN_FRAME: {
        if (owner && owner.s.alive) {
          owner.s.titanT = u.duration;
          // Initial stomp shockwave
          this.killInRadius(u, owner.s.x, owner.s.z, 7 * u.scale, 220, true);
        }
        break;
      }
      case Ult.BLACK_HOLE: {
        // Collapse any pile inside immediately; pull runs in sustain(), bursts in finish().
        if (h) for (const p of h.piles) if (p.live && Math.hypot(p.x - u.x, p.z - u.z) <= 16 * u.scale) h.collapsePile(p, u.owner);
        break;
      }
      case Ult.CRYO_WAVE: {
        const r = ULT_DEFS[Ult.CRYO_WAVE].radius * u.scale;
        if (h) for (let i = 0; i < h.list.length; i++) {
          const z = h.list[i];
          if (z.live && Math.hypot(z.x - u.x, z.z - u.z) <= r) this.frozen[i] = 6.0 * u.scale;
        }
        break;
      }
      case Ult.CHAIN_LIGHTNING: {
        if (owner && owner.s.alive) owner.s.chainT = 8.0 * u.scale;
        break;
      }
      case Ult.RAIL_LANCE: {
        // Through everything on the way to the horizon.
        this.lane(u, 1.6 * u.scale, 900, 18, true);
        break;
      }
      case Ult.FAULT_LINE: {
        // 40 m fissure swallows dead on impact and stays a 20 s damage/nav volume!
        const len = 40 * u.scale, halfW = 2.4 * u.scale;
        if (h) for (const z of h.list) {
          if (z.live && segSeg(u.x, 0, u.z, sy * len, 0, cy * len, z.x, 0, z.z, z.x, 0, z.z, tmpSeg) <= halfW * halfW) {
            this.strike(u, z, 320, u.yaw, 3);
          }
        }
        break;
      }
      case Ult.REBIRTH: {
        // Snap every robot within 30 m & trucks back whole; reattach heads!
        const r = ULT_DEFS[Ult.REBIRTH].radius * u.scale;
        for (const p of w.players) {
          if (p.team !== 0) continue;
          if (Math.hypot(p.s.x - u.x, p.s.z - u.z) <= r || p.s.move === Move.CARRIED || p.s.move === Move.HEAD) {
            w.restore(p);
            p.s.alive = 1; p.s.mask = FULL_BODY_MASK; p.s.pinned = 0; p.s.move = Move.GROUND; p.s.on = 0;
          }
        }
        for (const v of w.fleet.list) {
          if (v.live && v.kind < 4 && Math.hypot(v.s[T.X] - u.x, v.s[T.Z] - u.z) <= r + 10) {
            v.hull = 1; v.fire = 0; v.s[T.DEAD] = 0; v.s[T.ENGINE] = v.s[T.RADIATOR] = v.s[T.SUMP] = v.s[T.CLUTCH] = v.s[T.TANK] = 0;
            v.s[T.OIL] = 1; v.s[T.TEMP] = 80; v.changed = w.tick;
          }
        }
        break;
      }
      default: break;
    }
  }

  private sustain(u: ActiveUlt): void {
    const h = this.w.horde;
    if (!h) return;
    const sy = Math.sin(u.yaw), cy = Math.cos(u.yaw);

    if (u.ultId === Ult.ORBITAL_STRIKE) {
      // The pillar burns for a second, then the crater goes on hurting whatever crosses it: a volume, never a collider.
      const burning = u.elapsed < u.windup + BURN;
      if (this.w.tick % (burning ? 6 : 10) === 0) this.killInRadius(u, u.x, u.z, ULT_DEFS[Ult.ORBITAL_STRIKE].radius * u.scale, burning ? 600 : 38, burning, burning ? 9 : 2);
    } else if (u.ultId === Ult.CRYO_WAVE) {
      // The ice stays: whatever steps on it is held until it melts.
      const r = ULT_DEFS[Ult.CRYO_WAVE].radius * u.scale, left = u.windup + u.duration - u.elapsed;
      if (left > 0 && this.w.tick % 6 === 0) for (let i = 0; i < h.list.length; i++) { const z = h.list[i]; if (z.live && this.frozen[i] <= 0 && Math.hypot(z.x - u.x, z.z - u.z) <= r) this.frozen[i] = left; }
    } else if (u.ultId === Ult.MAGNET_STORM && this.w.tick % 15 === 0) {
      this.killInRadius(u, u.x, u.z, ULT_DEFS[Ult.MAGNET_STORM].radius * u.scale, 45, false);
    } else if (u.ultId === Ult.BLACK_HOLE) {
      // Pull dead toward singularity ball for 3 s!
      const r = 16 * u.scale;
      for (const z of h.list) {
        if (!z.live) continue;
        const dx = u.x - z.x, dz = u.z - z.z, d = Math.hypot(dx, dz);
        // Nothing runs once it has them: feet slide, slowly at the rim and fast near the middle.
        if (d <= r) { z.vx = z.vz = 0; z.state = ZState.STAGGER; z.staggerT = Math.max(z.staggerT, 0.2); if (d > 0.6) { const v = Math.min(d, (6 + 16 * (1 - d / r)) * DT); z.x += (dx / d) * v; z.z += (dz / d) * v; } }
      }
    } else if (u.ultId === Ult.RAIL_LANCE || u.ultId === Ult.FAULT_LINE) {
      // Burning trench / Fault Line: 10-20 s damage & navigation volume!
      if (this.w.tick % 12 === 0) {
        const len = (u.ultId === Ult.RAIL_LANCE ? 120 : 40) * u.scale, halfW = 2.4 * u.scale;
        for (const z of h.list) {
          if (z.live && segSeg(u.x, 0, u.z, sy * len, 0, cy * len, z.x, 0, z.z, z.x, 0, z.z, tmpSeg) <= halfW * halfW) {
            this.strike(u, z, 34, u.yaw, 2);
          }
        }
      }
    } else if (u.ultId === Ult.PART_SWARM) {
      // 12 orbiting part drones shoot nearby dead every 0.35 s for 20 s!
      if (this.w.tick % Math.round(TICK_HZ * 0.35) === 0) {
        const owner = this.w.byId(u.owner);
        const cx = owner?.s.x ?? u.x, cz = owner?.s.z ?? u.z;
        let shots = 0;
        for (const z of h.list) {
          if (!z.live || shots >= 3) continue;
          if (Math.hypot(z.x - cx, z.z - cz) <= 18 * u.scale) {
            this.strike(u, z, 45, Math.atan2(z.x - cx, z.z - cz), 5);
            shots++;
          }
        }
      }
    } else if (u.ultId === Ult.STASIS_FIELD) {
      // Dead inside 15 m dome move at 0.1x speed!
      const r = ULT_DEFS[Ult.STASIS_FIELD].radius * u.scale;
      for (const z of h.list) {
        if (!z.live) continue;
        if (Math.hypot(z.x - u.x, z.z - u.z) <= r) { z.x -= z.vx * DT * 0.9; z.z -= z.vz * DT * 0.9; }
      }
    }
  }

  private finish(u: ActiveUlt): void {
    const h = this.w.horde;
    if (u.ultId === Ult.BLACK_HOLE) {
      // Singularity burst!
      this.killInRadius(u, u.x, u.z, 10 * u.scale, 550, true);
    } else if (u.ultId === Ult.STASIS_FIELD && h) {
      // Release all held bullets (oldest first!) against CURRENT positions (not rewound)!
      for (const b of u.heldBullets) {
        const t = h.struck(b.ox, b.oy, b.oz, b.dx, b.dy, b.dz, 0);
        if (t <= 1 && h.hit.z) {
          const was = h.hit.z.live;
          h.takeHit(b.damage, b.owner);
          if (was && !h.hit.z.live) this.killsByUlt[Ult.STASIS_FIELD]++;
        }
      }
      u.heldBullets.length = 0;
    }
  }
}
