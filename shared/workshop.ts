// The truck is home: crates of parts found on the road, carried to a mount and bolted on, and what the bolted parts do by themselves.
// Weapons on mounts need no hands and no key: they see to whatever is nearest, or to what somebody of the crew just pointed out.
import { standing } from './arsenal.ts';
import { Broke, Ev, LimbBit, Note, Op, Use, allied, placeOf, truckOf, useOf } from './contracts.ts';
import type { Vehicle } from './fleet.ts';
import { Harpoons } from './harpoon.ts';
import { MagnetLoot } from './magnet-loot.ts';
import { ZKind, ZState } from './horde.ts';
import { clamp, nextSeed, rand } from './math.ts';
import { HULK, Pane, PartBit, T, TRUCK_SCALE, TW, W0, WN, onTruck, push, speedOf } from './truck.ts';
import { DT, TICK_HZ } from './tuning.ts';
import { HABITS, Habit, LOOKS, LOOK_MOST, MOUNTS, MOUNT_AT, TIERS, UP, Up, canMove, clashes, costOf, fits, habit, offer, packUp, pool, power, soundUp, tune, upAt } from './upgrades.ts';
import type { Player, World } from './world.ts';

export const CRATES = 12, MINES = 8, CLOUDS = 4;
/** `Use.MEND` with this part: bolt the crate in hand onto the mount in `limb` (15 = install spare engine parts kit). */
export const FIT = 14, PARTS_MOUNT = 15;
/** `Use.MEND` with this part, on a tap: hit what is stuck. */
export const THUMP = 15;
/** `Use.MEND` with this part, on a tap: bolt a carried loose truck part back on. */
export const BOLT_PART = 16;
export const WORKSHOP = {
  /** Seconds of holding the key; metres from which a crate is picked up. */
  fit: 1.2, reach: 2.4,
  /** How long what somebody pointed out goes first, in ticks. */
  told: 5 * TICK_HZ,
  gun: { range: 48, damage: 20, ticks: [11, 9, 7] }, flame: { range: 11, damage: 9 },
  mine: { ticks: 5 * TICK_HZ, arm: 0.6, reach: 2.6, blast: 5.5, damage: 260 }, mortar: { least: 22, range: 75, ticks: 8 * TICK_HZ, fly: 1.7, blast: 6.5, damage: 230 },
  saw: { damage: 34 }, spike: { damage: 12 }, smoke: { ticks: 22 * TICK_HZ, seconds: 7, reach: 9 },
  /** Louder music: how much more of the dead, and how much more scrap, for each step of the knob. */
  loud: 3, draw: 0.13, more: 0.2,
};
/** What `Ev.RIG` tells of (`other` is the truck, `bits` this, `value` the mount or a size). */
export const Rig = { FITTED: 0, TAKEN: 1, GUN: 2, FLAME: 3, HARPOON: 4, MINE: 5, BOOM: 6, MORTAR: 7, SAW: 8, SMOKE: 9, RADIO: 10, FOUND: 11,
  /** The heavy battery: `value` hands on it now (`other` is its number); in the truck, `value` scrap with it. */
  LIFTED: 12, POWERED: 13,
  /** The truck's own troubles (faults.ts): a fist on it (`value` the fault, plus 16 if that did it), one lands, the exhaust bangs, a part sheds/bolts, lamp scavenged, flare thrown, shock cage, searchlight, plough. */
  THUMP: 14, FAULT: 15, BANG: 16, SHED: 17, BOLT: 18, LAMP: 19, FLARE: 20, SHOCK: 21, SEARCH: 22, PLOUGH: 23,
  /** Clingers thrown off by a hard turn, and the dead knocked over by a part of ours that came off (`value` how many). */
  SHAKEN: 24, BOWLED: 25,
  /** The harpoon (harpoon.ts): a spear goes off, bites (`value` a `Catch`), what is dragged strikes something (`value` m/s), the line is cut, snaps, or comes free of a dead one; it hits nothing worth it. */
  SPEAR: 30, HOOKED: 31, SMACK: 32, CUT: 33, SNAP: 34, LOOSE: 35, MISS: 36,
  /** Something pulled in with the magnet is in the truck (`value` a `Pull`). */
  PULLED: 37,
  /** The Thumper: a beat of the loader (`value` 1 to 3, plus 4 off time), the shot (towards the place told), a shell that hit too near. */
  LOADED: 40, SHOT: 41, DUD: 42,
  /** A bullet of the arm socket ends here, 1 in somebody; an arm goes in (1), comes out (0) or out in pieces (2). */
  SOCKET: 43, PLUGGED: 44,
  /** The man-sling: the latch is pulled (0), somebody flies (1), and comes down on one of them (2). */
  SLUNG: 45,
  /** One of the dead lands on the front (`value` 0 the bonnet, 1 the roof), or strikes from there (`value` 2 the glass, 3 through it). */
  CLIMBER: 50,
  /** The road is closed ahead (`value` 0), or has been searched (`value` the scrap it held). */
  BLOCK: 51,
  /** A Howler (`value` 0 takes breath, 1 screams, `other` the truck it calls the dead to, 2 is cut short); a Tailgater takes hold (`value` robots it threw off) or, at 100, loses it. */
  HOWL: 52, TAILED: 53 } as const;

/** A part in a crate: on the ground, or in somebody's arms (`by`, else -1). `price`: what a garage wants for it. */
export interface Crate { id: number; live: boolean; up: number; x: number; y: number; z: number; by: number; price: number; changed: number }
export interface Mine { live: boolean; x: number; y: number; z: number; t: number; tier: number; /** Shells of a mortar fall instead of lying: seconds left. */ falls: number }
export interface Cloud { x: number; y: number; z: number; t: number }
const at = { x: 0, y: 0, z: 0 };

export class Workshop {
  readonly crates: Crate[] = Array.from({ length: CRATES }, (_, id) => ({ id, live: false, up: 0, x: 0, y: 0, z: 0, by: -1, price: 0, changed: 0 }));
  readonly mines: Mine[] = Array.from({ length: MINES }, () => ({ live: false, x: 0, y: 0, z: 0, t: 0, tier: 1, falls: 0 }));
  readonly clouds: Cloud[] = Array.from({ length: CLOUDS }, () => ({ x: 0, y: 0, z: 0, t: 0 }));
  /** Blueprints of everybody here, as bits: what can turn up at all. */
  seen: number[] = [];
  /** Parts first found in this run, for each player's own list. */
  found = 0;
  readonly ids: readonly number[];
  readonly harpoons: Harpoons;
  readonly loot: MagnetLoot;
  private readonly w: World; private readonly purse: { scrap: number }; private readonly ground: (x: number, z: number) => number;
  private seed: number; private had: number;
  private readonly next = new Map<number, number>();
  private told = { x: 0, y: 0, z: 0, tick: -9999 };
  /** Kills counted towards the next bit of scrap of the magnet. */
  private pulled = 0;
  constructor(w: World, ids: readonly number[], purse: { scrap: number }, ground: (x: number, z: number) => number, seed: number) {
    this.w = w; this.ids = ids; this.harpoons = new Harpoons(w, ids, ground); this.loot = new MagnetLoot(w, this, purse, ground, seed); this.purse = purse; this.ground = ground; this.seed = nextSeed(seed ^ 0x574f524b); this.had = purse.scrap;
  }
  private readonly rnd = (): number => { this.seed = nextSeed(this.seed); return rand(this.seed); };
  shift(dx: number, dz: number): void {
    for (const c of this.crates) { c.x += dx; c.z += dz; } for (const m of this.mines) { m.x += dx; m.z += dz; } for (const c of this.clouds) { c.x += dx; c.z += dz; }
    this.harpoons.shift(dx, dz); this.loot.shift(dx, dz);
    this.told.x += dx; this.told.z += dz;
  }
  reset(): void { this.harpoons.reset(); this.loot.reset(); for (const c of this.crates) { c.live = false; c.by = -1; c.changed = this.w.tick; } for (const m of this.mines) m.live = false; for (const c of this.clouds) c.t = 0; this.had = this.purse.scrap; }

  // ---------------------------------------------------------------- crates

  /** Everybody's blueprints and the common parts. */
  get pool(): number { const all = pool(this.seen), one = 1 << Up.SLING; return (this.sling ? all | one : all & ~one) >>> 0; }
  /** The man-sling can turn up here (`?sling=1`). */
  sling = false;
  drop(up: number, x: number, z: number, price = 0): Crate {
    // The one nobody wants longest makes room.
    let c = this.crates.find((q) => !q.live);
    if (!c) { c = this.crates[0]; for (const q of this.crates) if (q.by < 0 && (c.by >= 0 || q.changed < c.changed)) c = q; }
    c.live = true; c.up = up; c.x = x; c.z = z; c.y = this.ground(x, z) + 0.02; c.by = -1; c.price = price; c.changed = this.w.tick;
    return c;
  }
  /** Beside a stop: `n` crates in a row (always includes a Spare Engine Parts kit on larger drops), for the taking or for scrap. */
  lay(x: number, z: number, stop: number, leg: number, n: number, sold: boolean): void {
    const items = offer(this.pool, Math.imul(stop + 1, 2654435761) ^ this.seed, leg, n);
    if (n >= 2 && !items.some((u) => (u & 63) === Up.PARTS)) items[items.length - 1] = packUp(Up.PARTS, 1);
    for (const id of this.ids) { const v = this.w.fleet.list[id]; if (v?.live) this.w.thumper.refill(v); }
    items.forEach((up, i) => this.drop(up, x + (i - (n - 1) / 2) * 1.6, z, sold ? costOf(up & 63, up >> 6) : 0));
    this.w.event(Ev.RIG, 255, 255, Rig.FOUND, n, x, this.ground(x, z) + 1, z, 0, 0);
  }
  held(p: Player): Crate | null { for (const c of this.crates) if (c.live && c.by === p.id) return c; return null; }
  /** The crate one could pick up here. */
  near(p: Player): Crate | null {
    let best: Crate | null = null, d: number = WORKSHOP.reach;
    for (const c of this.crates) { if (!c.live || c.by >= 0 || Math.abs(c.y - p.s.y) > 1.6) continue; const l = Math.hypot(c.x - p.s.x, c.z - p.s.z); if (l < d) { d = l; best = c; } }
    return best;
  }
  take(p: Player): boolean {
    const c = this.near(p);
    if (!c || !standing(p) || this.held(p) || this.purse.scrap < c.price) return false;
    this.purse.scrap -= c.price; this.had = this.purse.scrap;
    c.price = 0; c.by = p.id; c.changed = this.w.tick;
    // Whoever has held it knows how it is made.
    this.found |= 1 << (c.up & 63);
    // Picking up a supply/parts crate also tops up cab road flares (+1 up to 8) on the nearest friendly truck.
    if ((c.up & 63) === Up.PARTS) {
      for (const id of this.ids) {
        const v = this.w.fleet.list[id];
        if (v?.live && !v.s[T.DEAD]) { v.s[T.FLARES] = Math.min(8, Math.round(v.s[T.FLARES]) + 1); v.changed = this.w.tick; this.w.thumper.refill(v, 2); break; }
      }
    }
    this.w.event(Ev.RIG, p.id, c.id, Rig.TAKEN, c.up, c.x, c.y + 0.4, c.z, 0, 0);
    return true;
  }
  /** Into somebody's lap from afar: the crane's hook, or a magnet. */
  hand(c: Crate, p: Player): void { c.by = p.id; c.changed = this.w.tick; this.found |= 1 << (c.up & 63); this.w.event(Ev.RIG, p.id, c.id, Rig.TAKEN, c.up, c.x, c.y + 0.4, c.z, 0, 0); }
  letGo(p: Player): void { const c = this.held(p); if (c) { c.by = -1; c.x = p.s.x + Math.sin(p.s.yaw) * 0.8; c.z = p.s.z + Math.cos(p.s.yaw) * 0.8; c.y = this.ground(c.x, c.z) + 0.02; c.changed = this.w.tick; } }

  // ---------------------------------------------------------------- mounts

  /** Where a crate of this part would go from here: the same part first (two of a kind make a better one), then the nearest free mount. -1: nowhere. */
  spot(v: Vehicle, up: number, lx: number, lz: number): number {
    let best = -1, far = Infinity;
    for (let m = 0; m < MOUNTS; m++) {
      if (!fits(up & 63, m)) continue;
      const on = v.kit[m], same = (on & 63) === (up & 63);
      if (clashes(v.kit, up & 63, m) & ~(same ? 1 << m : 0)) continue;
      if (same && on >> 6 >= TIERS) continue;
      const d = Math.hypot(MOUNT_AT[m][0] * TRUCK_SCALE - lx, MOUNT_AT[m][2] * TRUCK_SCALE - lz) - (same ? 50 : 0);
      if (d < far) { far = d; best = m; }
    }
    // Full: what sits nearest makes way.
    if (best < 0) for (let m = 0; m < MOUNTS; m++) if (fits(up & 63, m) && v.kit[m] !== up && (v.kit[m] & 63) !== (up & 63)) { const d = Math.hypot(MOUNT_AT[m][0] * TRUCK_SCALE - lx, MOUNT_AT[m][2] * TRUCK_SCALE - lz); if (d < far) { far = d; best = m; } }
    return best;
  }
  /** True if the truck has any mechanical damage/wear/heat that a Spare Engine Parts kit can fix. */
  needsParts(v: Vehicle): boolean {
    const s = v.s;
    if (s[T.ENGINE] > 0.04 || s[T.RADIATOR] > 0.04 || s[T.SUMP] > 0.04 || s[T.WEAR] > 0.04 || s[T.TANK] > 0.04 || s[T.OIL] < 0.85 || s[T.TEMP] > 105 || s[T.LAMP_L] < 0.9 || s[T.LAMP_R] < 0.9 || v.hull < 0.96) return true;
    for (let i = 0; i < 4; i++) if (s[W0 + i * WN + TW.FLAT] > 0.04 || s[W0 + i * WN + TW.SPRUNG] > 0.04) return true;
    return false;
  }
  /** What the interact key says beside a standing truck with a crate in the arms; 0 without. */
  choice(p: Player, v: Vehicle, lx: number, lz: number): number {
    const c = this.held(p);
    if (!c || !this.ids.includes(v.id)) return 0;
    if ((c.up & 63) === Up.PARTS) return this.needsParts(v) ? useOf(Use.MEND, FIT, PARTS_MOUNT) : 0;
    const m = this.spot(v, c.up, lx, lz);
    return m < 0 ? 0 : useOf(Use.MEND, FIT, m);
  }
  bolt(p: Player, v: Vehicle, m: number): void {
    const c = this.held(p);
    if (!c) return;
    if (m === PARTS_MOUNT && (c.up & 63) === Up.PARTS) {
      c.live = false; c.by = -1; c.changed = this.w.tick;
      const s = v.s, fix = 0.68;
      s[T.ENGINE] = Math.max(0, s[T.ENGINE] - fix);
      s[T.RADIATOR] = Math.max(0, s[T.RADIATOR] - fix);
      s[T.SUMP] = Math.max(0, s[T.SUMP] - fix);
      s[T.WEAR] = Math.max(0, s[T.WEAR] - fix);
      s[T.TANK] = Math.max(0, s[T.TANK] - fix);
      s[T.OIL] = Math.min(1, s[T.OIL] + fix);
      s[T.TEMP] = Math.min(s[T.TEMP], 85);
      s[T.LAMP_L] = 1; s[T.LAMP_R] = 1;
      v.glass[Pane.LAMP_L] = 0; v.glass[Pane.LAMP_R] = 0;
      v.paneHurt[Pane.LAMP_L] = 0; v.paneHurt[Pane.LAMP_R] = 0;
      s[T.FAULT] = s[T.WARN] = s[T.LEFT] = 0;
      if (s[T.STALL] && s[T.FUEL] > 0 && s[T.ENGINE] < 0.95) { s[T.STALL] = 0; s[T.REV] = Math.max(s[T.REV], 100); }
      for (let i = 0; i < 4; i++) {
        const o = W0 + i * WN;
        s[o + TW.FLAT] = Math.max(0, s[o + TW.FLAT] - fix);
        s[o + TW.SPRUNG] = Math.max(0, s[o + TW.SPRUNG] - fix);
        s[o + TW.BENT] *= 0.35;
      }
      v.hull = Math.min(1, v.hull + 0.35);
      v.changed = v.touched = v.moved = this.w.tick;
      this.w.event(Ev.BROKE, p.id, v.id, Broke.MENDED | Broke.ENGINE, 0, s[T.X], s[T.Y] + 1, s[T.Z], 0, 0);
      this.w.noise(s[T.X], s[T.Y], s[T.Z], 30, p.id);
      return;
    }
    if (!fits(c.up & 63, m)) return;
    const on = v.kit[m];
    let up = c.up;
    c.live = false; c.by = -1; c.changed = this.w.tick;
    if ((on & 63) === (up & 63)) up = packUp(up & 63, Math.min(TIERS, Math.max(on >> 6, up >> 6) + 1));
    else this.clear(v, up & 63, m, p.s.x, p.s.z);
    this.set(v, m, up, p.id);
  }
  /** Whatever stands in the way of a part comes off and lies there in its crate. */
  private clear(v: Vehicle, up: number, m: number, x: number, z: number): void {
    const off = clashes(v.kit, up, m);
    for (let o = 0, n = 0; o < MOUNTS; o++) if (off & (1 << o)) { if (upAt(v.kit, o) === Up.ARMSOCKET) this.w.socket.back(v); this.drop(v.kit[o], x + n++ * 1.2, z); v.kit[o] = 0; }
  }
  set(v: Vehicle, m: number, up: number, by = 255): void {
    if ((up & 63) !== upAt(v.kit, m) && ((up & 63) === Up.THUMPER || upAt(v.kit, m) === Up.THUMPER)) this.w.thumper.fitted(v);
    const sock = (up & 63) === Up.ARMSOCKET || upAt(v.kit, m) === Up.ARMSOCKET;
    v.kit[m] = soundUp(up, m);
    if (sock) this.w.socket.fitted(v);
    this.fit(v);
    onTruck(v.s, v.axes, MOUNT_AT[m][0] * TRUCK_SCALE, 0.4, MOUNT_AT[m][2] * TRUCK_SCALE, at);
    this.w.event(Ev.RIG, by, v.id, Rig.FITTED, m, at.x, at.y, at.z, 0, 0);
    this.w.noise(at.x, at.y, at.z, 22, by);
  }
  /** What is on the truck goes into the machine's own numbers. */
  fit(v: Vehicle): void { tune(v.s, v.kit, v.habits); v.changed = v.touched = v.moved = this.w.tick; }
  /** Standing at a garage: parts may be moved about and sold. */
  open = new Set<number>();
  /** From the garage view: `arg` is a mount and, in the high half, where it goes (15: sold). */
  move(p: Player, arg: number): void {
    const v = this.w.fleet.of(p) ?? this.beside(p), from = arg & 15, to = arg >> 4;
    if (!v || !this.open.has(v.id) || from >= MOUNTS || !v.kit[from]) return;
    const up = v.kit[from];
    if (to === 15) { this.purse.scrap += Math.round(costOf(up & 63, up >> 6) * 0.5); this.had = this.purse.scrap; this.set(v, from, 0, p.id); return; }
    if (!canMove(v.kit, from, to)) return;
    v.kit[from] = v.kit[to]; this.set(v, to, up, p.id);
  }
  look(p: Player, arg: number): void {
    const v = this.w.fleet.of(p) ?? this.beside(p), k = arg & 7, n = arg >> 3;
    if (!v || !this.ids.includes(v.id) || k >= LOOKS || n > LOOK_MOST[k]) return;
    v.looks[k] = n; v.changed = this.w.tick;
  }
  private beside(p: Player): Vehicle | null { for (const id of this.ids) { const v = this.w.fleet.list[id]; if (v?.live && Math.hypot(v.s[T.X] - p.s.x, v.s[T.Z] - p.s.z) < 6 * TRUCK_SCALE) return v; } return null; }
  /** Round goes the knob: off, low, loud, all the way. */
  radio(p: Player): void {
    const v = this.w.fleet.of(p);
    if (!v || !this.ids.includes(v.id)) return;
    v.radio = (v.radio + 1) % (WORKSHOP.loud + 1); v.changed = this.w.tick;
    this.w.event(Ev.RIG, p.id, v.id, Rig.RADIO, v.radio, p.s.x, p.s.y + 1, p.s.z, 0, 0);
  }
  request(p: Player, op: number, arg: number): boolean {
    if (op === Op.RADIO) this.radio(p); else if (op === Op.FIT_MOVE) this.move(p, arg); else if (op === Op.LOOK) this.look(p, arg);
    else if (op === Op.CUT_LINE) { const v = this.w.fleet.of(p); if (v && p.s.alive && this.ids.includes(v.id)) this.harpoons.cut(v, p.id); }
    else return false;
    return true;
  }
  pointed(x: number, y: number, z: number): void { this.told = { x, y, z, tick: this.w.tick }; }

  // ---------------------------------------------------------------- what the parts do

  private ready(v: Vehicle, up: number, ticks: number): boolean {
    const k = v.id * 64 + up;
    if (this.w.tick < (this.next.get(k) ?? 0)) return false;
    this.next.set(k, this.w.tick + Math.round(ticks));
    return true;
  }
  /** The nearest of them to a point, what was pointed out first. */
  private readonly aim = { x: 0, y: 0, z: 0, zed: -1, man: -1, d: 0 };
  private find(x: number, y: number, z: number, least: number, range: number): boolean {
    const { w, aim, told } = this, said = w.tick - told.tick < WORKSHOP.told;
    let best = Infinity;
    aim.zed = aim.man = -1;
    const near = (ox: number, oy: number, oz: number): number => {
      const d = Math.hypot(ox - x, oy - y, oz - z);
      if (d < least || d > range) return Infinity;
      return said && Math.hypot(ox - told.x, oz - told.z) < 7 ? d - 1000 : d;
    };
    if (w.horde) for (const q of w.horde.list) {
      if (!q.live || q.state === ZState.CLING || q.state === ZState.ROPED) continue;
      const d = near(q.x, q.y + 1, q.z);
      if (d < best) { best = d; aim.zed = q.slot; aim.man = -1; aim.x = q.x; aim.y = q.y + (q.kind === ZKind.TAILGATER ? 0.8 : q.kind > ZKind.LEAPER ? 2 : 1.1); aim.z = q.z; }
    }
    for (const p of w.players) {
      if (!p.s.alive || allied(p.team, 0)) continue;
      const d = near(p.s.x, p.s.y + 1, p.s.z);
      if (d < best) { best = d; aim.man = p.id; aim.zed = -1; aim.x = p.s.x; aim.y = p.s.y + p.s.height * 0.6; aim.z = p.s.z; }
    }
    aim.d = best;
    return best < Infinity;
  }
  private hurt(damage: number, by: number): void {
    const { w, aim } = this;
    if (aim.zed >= 0 && w.horde) { const q = w.horde.list.find((o) => o.slot === aim.zed); if (q?.live) w.horde.hurtZombie(q, damage, LimbBit.TORSO, by, false); }
    else { const p = w.byId(aim.man); if (p) w.damage(p, by, LimbBit.TORSO, damage, p.s.x, p.s.y + 1, p.s.z, 0, 0, 0, 0); }
  }
  /** A burst that means only them: the dead, people of the other side and their trucks. */
  boom(x: number, y: number, z: number, reach: number, damage: number, by: number): void {
    const { w } = this;
    w.horde?.blast(x, y, z, reach, damage, by);
    for (const p of w.players) { const d = Math.hypot(p.s.x - x, p.s.y + 0.9 - y, p.s.z - z); if (p.s.alive && !allied(p.team, 0) && d < reach) w.damage(p, by, LimbBit.TORSO, damage * 0.7 * (1 - d / reach), p.s.x, p.s.y + 0.9, p.s.z, (p.s.x - x) / (d || 1), 0.4, (p.s.z - z) / (d || 1), 5); }
    for (const v of w.fleet.list) { const d = Math.hypot(v.s[T.X] - x, v.s[T.Z] - z); if (v.live && !v.s[T.DEAD] && !this.ids.includes(v.id) && d < reach + 1.5) { push(v.s, 0, 0, 0, 0, 5200, 0); w.fleet.weakenBy(v, damage / 700); v.touched = w.tick; } }
    w.event(Ev.RIG, 255, 255, Rig.BOOM, reach, x, y, z, 0, 0); w.noise(x, y, z, 110, by);
  }
  private crewOf(v: Vehicle): number { for (const id of v.seats) if (id >= 0) return id; return -1; }

  private arms(v: Vehicle): void {
    const { w } = this, { s, kit, axes: a } = v, by = this.crewOf(v);
    if (by < 0) return;
    const who = by, fast = speedOf(s);
    const gun = power(kit, Up.GUN), flame = power(kit, Up.FLAMER), mines = power(kit, Up.MINES), tube = power(kit, Up.MORTAR), saws = power(kit, Up.SAWS), spikes = power(kit, Up.SPIKES);
    if (gun) {
      const q = WORKSHOP.gun;
      if (w.tick >= (this.next.get(v.id * 64 + Up.GUN) ?? 0)) {
        onTruck(s, a, 0, 1.6, 0.1, at);
        const { x, y, z } = at;
        // Looking takes time as well: with nothing about it looks again in a moment.
        if (this.find(x, y, z, 0, q.range) && w.col.clear(x, y, z, this.aim.x, this.aim.y, this.aim.z)) {
          this.ready(v, Up.GUN, q.ticks[Math.min(2, Math.ceil(gun) - 1)]);
          const hit = this.rnd() < clamp(1.05 - this.aim.d / 70, 0.35, 0.95) || this.aim.d < 0;
          w.event(Ev.RIG, who, v.id, Rig.GUN, hit ? 1 : 0, this.aim.x, this.aim.y, this.aim.z, 0, 0);
          if (hit) this.hurt(q.damage * (0.8 + gun * 0.2), who);
          if (w.tick % 5 === 0) w.noise(x, y, z, 70, who);
        } else this.ready(v, Up.GUN, 20);
      }
    }
    if (tube && w.tick >= (this.next.get(v.id * 64 + Up.MORTAR) ?? 0)) {
      const q = WORKSHOP.mortar, m = this.mines.find((o) => !o.live);
      if (m && this.find(s[T.X], s[T.Y], s[T.Z], q.least, q.range)) {
        this.ready(v, Up.MORTAR, q.ticks / (0.7 + 0.3 * tube));
        m.live = true; m.x = this.aim.x + (this.rnd() - 0.5) * 3; m.z = this.aim.z + (this.rnd() - 0.5) * 3; m.y = this.ground(m.x, m.z); m.falls = q.fly; m.t = 0; m.tier = Math.ceil(tube);
        w.event(Ev.RIG, who, v.id, Rig.MORTAR, q.fly, m.x, m.y, m.z, 0, 0);
      } else this.ready(v, Up.MORTAR, 30);
    }
    if (mines && fast > 5 && w.tick >= (this.next.get(v.id * 64 + Up.MINES) ?? 0)) {
      onTruck(s, a, 0, -0.4, -4.6, at);
      const m = this.mines.find((o) => !o.live), { x, z } = at;
      onTruck(s, a, 0, 0, -16, at);
      if (m && this.chased(v, at.x, at.z, 15)) {
        this.ready(v, Up.MINES, WORKSHOP.mine.ticks / (0.6 + 0.4 * mines));
        m.live = true; m.x = x; m.z = z; m.y = this.ground(x, z); m.t = 0; m.falls = 0; m.tier = Math.ceil(mines);
        w.event(Ev.RIG, who, v.id, Rig.MINE, 0, x, m.y, z, 0, 0);
      } else this.ready(v, Up.MINES, 20);
    }
    if (!(w.tick % 6)) {
      const ax = a[0], az = a[2], fx = a[6], fz = a[8];
      let lit = false, cut = false;
      const each = (x: number, y: number, z: number, hit: (d: number) => void, clung: boolean): void => {
        const dx = x - s[T.X], dz = z - s[T.Z], side = Math.abs(dx * ax + dz * az), along = dx * fx + dz * fz;
        if (Math.abs(y - s[T.Y]) > 3) return;
        if (flame && along < -2.6 * TRUCK_SCALE && along > -2.6 * TRUCK_SCALE - WORKSHOP.flame.range && side < 0.9 + (-along - 2.6 * TRUCK_SCALE) * 0.35 && s[T.FUEL] > 0.02) { hit(WORKSHOP.flame.damage * (0.6 + 0.4 * flame)); lit = true; }
        if (saws && side < 2.1 * TRUCK_SCALE && side > 0.7 * TRUCK_SCALE && Math.abs(along) < 1.2 * TRUCK_SCALE) { hit(WORKSHOP.saw.damage * (0.6 + 0.4 * saws)); cut = true; }
        if (spikes && (clung || (Math.abs(fast) > 4 && side < 1.7 * TRUCK_SCALE && Math.abs(along) < 2.4 * TRUCK_SCALE))) hit(WORKSHOP.spike.damage * spikes);
      };
      if (flame || saws || spikes) {
        if (w.horde) for (const q of w.horde.list) if (q.live) each(q.x, q.y, q.z, (d) => { if (q.live) w.horde!.hurtZombie(q, d, LimbBit.TORSO, who, false); }, q.state === ZState.CLING && q.clingTruck === v.id);
        for (const p of w.players) if (p.s.alive && !p.s.seat && !allied(p.team, 0)) each(p.s.x, p.s.y, p.s.z, (d) => w.damage(p, who, LimbBit.TORSO, d, p.s.x, p.s.y + 0.8, p.s.z, 0, 0, 0, 0), false);
        if (lit) { s[T.FUEL] = Math.max(0, s[T.FUEL] - 0.00025); if (this.ready(v, Up.FLAMER, 24)) w.event(Ev.RIG, who, v.id, Rig.FLAME, flame, s[T.X], s[T.Y], s[T.Z], 0, 0); }
        if (cut && this.ready(v, Up.SAWS, 24)) w.event(Ev.RIG, who, v.id, Rig.SAW, saws, s[T.X], s[T.Y], s[T.Z], 0, 0);
      }
    }
  }
  private chased(v: Vehicle, x: number, z: number, reach: number): boolean {
    const { w } = this;
    if (w.horde) for (const q of w.horde.list) if (q.live && Math.hypot(q.x - x, q.z - z) < reach) return true;
    for (const o of w.fleet.list) if (o !== v && o.live && o.kind !== HULK && !o.s[T.DEAD] && !this.ids.includes(o.id) && Math.hypot(o.s[T.X] - x, o.s[T.Z] - z) < reach + 8) return true;
    return false;
  }
  private smoke(v: Vehicle): void {
    const tier = power(v.kit, Up.SMOKE), { w } = this, q = WORKSHOP.smoke;
    if (!tier) return;
    const pressed = v.s[T.CLING] >= 3 || w.tick - v.hurtAt < 6 || (v.hull < 0.5 && w.tick - v.changed < 6);
    if (!pressed || !this.ready(v, Up.SMOKE, q.ticks / (0.7 + 0.3 * tier))) return;
    let c = this.clouds[0]; for (const o of this.clouds) if (o.t < c.t) c = o;
    c.x = v.s[T.X]; c.y = v.s[T.Y]; c.z = v.s[T.Z]; c.t = q.seconds;
    // Those hanging on let go, those about lose it from sight for a moment.
    if (w.horde) for (const z of w.horde.list) if (z.live && z.kind <= ZKind.LEAPER && Math.hypot(z.x - c.x, z.z - c.z) < q.reach) { z.clingTruck = -1; z.clingSlot = -1; z.state = ZState.STAGGER; z.staggerT = 1.2 + this.rnd(); z.changed = w.tick; }
    w.event(Ev.RIG, 255, v.id, Rig.SMOKE, q.seconds, c.x, c.y, c.z, 0, 0);
  }
  /** Whether smoke stands between two places. */
  hidden(x: number, z: number, tx: number, tz: number): boolean {
    for (const c of this.clouds) {
      if (c.t <= 0) continue;
      const dx = tx - x, dz = tz - z, l = dx * dx + dz * dz, u = l > 0 ? clamp(((c.x - x) * dx + (c.z - z) * dz) / l, 0, 1) : 0;
      if ((x + dx * u - c.x) ** 2 + (z + dz * u - c.z) ** 2 < 36) return true;
    }
    return false;
  }
  /** One of the dead fell: near a magnet that is worth something. */
  fell(x: number, z: number): void {
    for (const id of this.ids) {
      const v = this.w.fleet.list[id], tier = v?.live ? power(v.kit, Up.MAGNET) : 0;
      if (!tier || Math.hypot(v.s[T.X] - x, v.s[T.Z] - z) > 14) continue;
      this.pulled += tier;
      if (this.pulled >= 8) { this.pulled -= 8; this.purse.scrap++; this.had++; }
      return;
    }
  }
  /** Seconds overclocked, blows given with the front, somebody down: the truck remembers. */
  mark(v: Vehicle, h: number, by: number): void {
    const was = habit(v.habits, h);
    v.habits[h] += by;
    if (habit(v.habits, h) !== was) this.fit(v);
  }

  tick(): void {
    const { w, purse } = this;
    this.loot.tick();
    for (const id of this.ids) {
      const v = w.fleet.list[id];
      if (!v?.live || v.s[T.DEAD]) continue;
      if (v.drive.oc && v.s[T.OC] > 0) this.mark(v, Habit.OVERCLOCK, DT);
      this.arms(v); this.smoke(v);
      const sun = power(v.kit, Up.SOLAR), crane = power(v.kit, Up.CRANE);
      if (sun && w.tick % TICK_HZ === 0) for (const p of w.players) if (p.s.alive && p.s.seat && truckOf(p.s.seat) === v.id) p.s.power = Math.min(100, p.s.power + 0.22 * sun);
      // The crane fetches crates that lie near a slow truck onto somebody's lap.
      if (crane && w.tick % 30 === 0 && Math.abs(speedOf(v.s)) < 7) {
        const c = this.crates.find((o) => o.live && o.by < 0 && !o.price && Math.hypot(o.x - v.s[T.X], o.z - v.s[T.Z]) < 5 + 3 * crane), q = c && w.players.find((p) => p.s.seat && truckOf(p.s.seat) === v.id && placeOf(p.s.seat) > 0 && placeOf(p.s.seat) < 7 && !this.held(p));
        if (c && q) { c.by = q.id; c.changed = w.tick; this.found |= 1 << (c.up & 63); w.event(Ev.RIG, q.id, c.id, Rig.TAKEN, c.up, c.x, c.y + 0.4, c.z, 0, 0); }
      }
      if (v.radio) {
        if (w.horde) w.horde.intensity = Math.min(1, w.horde.intensity + DT * 0.02 * v.radio);
        if (w.tick % 30 === 0) w.noise(v.s[T.X], v.s[T.Y], v.s[T.Z], 40 + v.radio * 40, this.crewOf(v));
      }
      // Missing tailgate: loose crates resting in the truck bed slide out the back under forward acceleration.
      if ((v.s[T.LOST] & PartBit.TAILGATE) !== 0 && v.s[T.GAS] > 0.55 && speedOf(v.s) > 3.5) {
        const a = v.axes, sx = v.s[T.X], sz = v.s[T.Z], K = TRUCK_SCALE;
        for (let i = 0; i < this.crates.length; i++) {
          const c = this.crates[i];
          if (!c.live || c.by >= 0) continue;
          const dx = c.x - sx, dz = c.z - sz;
          const lx = dx * a[0] + dz * a[2], lz = dx * a[6] + dz * a[8];
          if (Math.abs(lx) < 1.15 * K && lz > -2.85 * K && lz < -0.75 * K) {
            const slide = Math.max(2.2, v.s[T.GAS] * 5.2) * DT;
            c.x -= a[6] * slide; c.z -= a[8] * slide;
            c.y = this.ground(c.x, c.z) + 0.02;
            c.changed = w.tick;
          }
        }
      }
    }
    // Loud music makes all that is found worth more.
    const gain = purse.scrap - this.had, loud = this.loud();
    if (gain > 1 && loud) purse.scrap += Math.round(gain * loud * WORKSHOP.more);
    this.had = purse.scrap;
    for (const c of this.crates) {
      if (!c.live || c.by < 0) continue;
      const p = w.byId(c.by);
      if (!p?.s.alive || (!standing(p) && !p.s.seat)) { c.by = -1; c.y = this.ground(c.x, c.z) + 0.02; c.changed = w.tick; continue; }
      c.x = p.s.x + Math.sin(p.s.yaw) * 0.55; c.z = p.s.z + Math.cos(p.s.yaw) * 0.55; c.y = p.s.y + 0.75;
    }
    for (const m of this.mines) {
      if (!m.live) continue;
      m.t += DT;
      const q = m.falls ? WORKSHOP.mortar : WORKSHOP.mine;
      if (m.falls) { if (m.t < m.falls) continue; } else {
        if (m.t > 60) { m.live = false; continue; }
        if (m.t < WORKSHOP.mine.arm || (w.tick & 3) || !this.steppedOn(m)) continue;
      }
      m.live = false;
      this.boom(m.x, m.y + 0.6, m.z, q.blast * (0.9 + 0.1 * m.tier), q.damage * (0.75 + 0.25 * m.tier), this.crewAny());
    }
    for (const c of this.clouds) if (c.t > 0) c.t -= DT;
  }
  /** The loudest radio of ours. */
  loud(): number { let n = 0; for (const id of this.ids) { const v = this.w.fleet.list[id]; if (v?.live && !v.s[T.DEAD]) n = Math.max(n, v.radio); } return n; }
  private crewAny(): number { for (const p of this.w.players) if (p.team === 0) return p.id; return -1; }
  private steppedOn(m: Mine): boolean {
    const { w } = this, r = WORKSHOP.mine.reach;
    if (w.horde) for (const q of w.horde.list) if (q.live && Math.hypot(q.x - m.x, q.z - m.z) < r) return true;
    for (const p of w.players) if (p.s.alive && !p.s.seat && !allied(p.team, 0) && Math.hypot(p.s.x - m.x, p.s.z - m.z) < r) return true;
    for (const v of w.fleet.list) if (v.live && !v.s[T.DEAD] && !this.ids.includes(v.id) && Math.hypot(v.s[T.X] - m.x, v.s[T.Z] - m.z) < r + 1.4) return true;
    return false;
  }
}
/** How much a part softens (0: nothing left, 1: all of it) what comes at that place of the truck, in its own axes. */
export function armour(kit: ArrayLike<number>, x: number, z: number): number {
  let k = 1;
  const K = TRUCK_SCALE;
  if (z > 1.4 * K) k *= 1 / (1 + 0.35 * power(kit, Up.PLOUGH) + 0.2 * power(kit, Up.RAM));
  if (Math.abs(x) > 0.6 * K && Math.abs(z) < 1.6 * K) k *= 1 / (1 + 0.45 * power(kit, Up.DOORS));
  return k;
}
export const upName = (up: number): string => UP[up & 63]?.name ?? '';
export const HABIT_SLOTS = HABITS;
void Note;
