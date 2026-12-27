// The truck's own troubles: which comes next, when, what it does as it lands, and the hands that put it right.
import { Broke, Ev } from './contracts.ts';
import { FAULT_BLOWS, FAULT_SECS, Fault } from './fault-kinds.ts';
import { eligiblePartBits } from './loose-parts.ts';
import { NO_EXHAUST_MULT, NoiseKind } from './noise.ts';
import { PartBit, Seat, SPOTS, T, TRUCK_SCALE, TW, W0, WN, speedOf } from './truck.ts';
import { DT, TICK_HZ } from './tuning.ts';
import { Up, power } from './upgrades.ts';
import { Rig } from './workshop.ts';
import type { Vehicle } from './fleet.ts';
import { ZState } from './horde.ts';
import type { Player, World } from './world.ts';

/** Seconds at the wheel from one to the next, and none at all this early or this soon after another. */
export const FAULT_EVERY = { easy: 150, medium: 90, hard: 60 } as const;
export const FAULT_GRACE = 180, FAULT_APART = 20;
/** How often each comes up beside the others. */
const ODDS = [0, 3, 2, 2, 2, 2, 2, 1.4, 1.4, 1, 1.5, 1.5, 1, 1, 1.8] as const;
/** What the passenger's fist reaches, what the driver's does, and what needs somebody outside: at the nose, or at any wheel. */
const INSIDE: readonly number[] = [Fault.BONNET, Fault.HORN, Fault.GEARBOX, Fault.ELECTRICS, Fault.THROTTLE], WHEEL: readonly number[] = [Fault.HORN, Fault.GEARBOX, Fault.ELECTRICS];

/** Reliability upgrades & clean maintenance slow fault buildup (up to 35% slower); neglected worn parts speed it up. */
export function faultRateScale(v: Vehicle): number {
  const { s, kit } = v;
  const upBonus = Math.min(0.35, 0.06 * power(kit, Up.RADIATOR) + 0.06 * power(kit, Up.CLUTCH) + 0.05 * power(kit, Up.BANK) + 0.08 * power(kit, Up.BENCH));
  const avgWear = (s[T.ENGINE] + s[T.RADIATOR] + s[T.SUMP] + s[T.WEAR]) * 0.25;
  return (1 - upBonus) * (1 + avgWear * 0.35);
}

/** Whether this one's fist would help from where they are. */
export function canThump(v: Vehicle, p: Player, seat: number): boolean {
  const k = v.s[T.FAULT];
  if (!FAULT_BLOWS[k] || v.s[T.DEAD] || v.s[T.WARN] > 0) return false;
  if (seat >= 0) return (seat === Seat.PASSENGER ? INSIDE : seat === Seat.DRIVER ? WHEEL : []).includes(k);
  if (k !== Fault.BONNET && k !== Fault.WOBBLE || Math.abs(speedOf(v.s)) > 0.8) return false;
  const a = v.axes, x = p.s.x - v.s[T.X], z = p.s.z - v.s[T.Z], lx = Math.abs(x * a[0] + z * a[2]), lz = x * a[6] + z * a[8];
  return k === Fault.BONNET ? lz > 1.3 * TRUCK_SCALE && lz < 4 * TRUCK_SCALE && lx < 1.8 * TRUCK_SCALE : lx < 2.4 * TRUCK_SCALE && Math.abs(lz) > SPOTS[0].doorZ + 0.5 && Math.abs(lz) < 3.4 * TRUCK_SCALE;
}
/** One blow. */
export function thump(w: World, v: Vehicle, by: number): void {
  const { s } = v, k = s[T.FAULT], n = FAULT_BLOWS[k];
  if (!n) return;
  s[T.LEFT] = Math.fround(s[T.LEFT] - FAULT_SECS[k] / n - 0.01);
  const done = s[T.LEFT] <= FAULT_SECS[k] * 0.12;
  if (done) s[T.FAULT] = s[T.LEFT] = 0;
  v.changed = v.touched = w.tick;
  w.event(Ev.RIG, by, v.id, Rig.THUMP, done ? k | 16 : k, s[T.X] + v.axes[6] * 1.6, s[T.Y] + 0.6, s[T.Z] + v.axes[8] * 1.6, 0, 0);
}

export class Faults {
  /** Seconds at the wheel since the last, per truck. */
  readonly due = new Float32Array(8);
  private readonly seen = new Float32Array(8);
  private readonly easy = new Float32Array(8);
  private readonly late = new Float32Array(8);
  private readonly lastEnd = new Int32Array(8).fill(-999999);
  private readonly recent: number[] = [];
  /** This truck's own habit for the whole run: it comes up three times as often, and again sooner. Never one that does lasting damage. */
  readonly habit: number;
  private r: number;
  private readonly start: number;
  private readonly w: World;
  constructor(w: World, seed: number) { this.w = w; this.r = (seed * 2654435761 + 97) >>> 0; this.start = w.tick; this.habit = 1 + ((seed * 7919 + 3) >>> 0) % 8; }
  private roll(): number { this.r = (Math.imul(this.r ^ (this.r >>> 15), 2246822519) + 3266489917) >>> 0; return this.r / 4294967296; }
  private pick(v: Vehicle, night: boolean): number {
    const { s } = v, sick = (k: number): number => (k === Fault.HOSE ? s[T.RADIATOR] : k === Fault.OIL ? s[T.SUMP] : k === Fault.ENGINE || k === Fault.BACKFIRE ? s[T.ENGINE] : k === Fault.GEARBOX || k === Fault.CLUTCH ? s[T.WEAR] : 0);
    // What does lasting damage leaves a truck alone that is in a bad way already: trouble is to be dealt with, not to end the trip.
    let flats = 0; for (let i = 0; i < 4; i++) flats += s[W0 + i * WN + TW.FLAT];
    const bad = s[T.ENGINE] > 0.4 || s[T.RADIATOR] > 0.5 || s[T.SUMP] > 0.5 || s[T.TEMP] > 114, spare = (k: number): boolean => (bad && k >= Fault.ENGINE && k <= Fault.OIL) || (k === Fault.CLUTCH && s[T.WEAR] > 0.5) || (k === Fault.TYRE && flats > 0.5) || (k === Fault.LOOSE_PART && !eligiblePartBits(v));
    const noExhaust = (s[T.LOST] & PartBit.EXHAUST) !== 0;
    const odds = ODDS.map((o, k) => ((k === this.habit ? this.recent[this.recent.length - 1] === k : this.recent.includes(k)) || spare(k) ? 0 : o * (k === this.habit ? 3 : 1) * (1 + sick(k)) * (k === Fault.ELECTRICS && night ? 1.8 : 1) * (k === Fault.BACKFIRE && noExhaust ? 2 : 1)));
    let at = this.roll() * odds.reduce((a, b) => a + b, 0);
    for (let k = 1; k < odds.length; k++) if ((at -= odds[k]) < 0) return k;
    return Fault.BACKFIRE;
  }
  /** Announce one now: `secs` until it lands. */
  begin(v: Vehicle, kind: number, secs = 8 + 4 * this.roll()): void {
    v.s[T.FAULT] = kind; v.s[T.WARN] = Math.fround(secs); v.s[T.LEFT] = 0;
    this.seen[v.id] = secs; this.easy[v.id] = 0; this.due[v.id] = 0; this.late[v.id] = 0;
    if (this.recent.push(kind) > 4) this.recent.shift();
    v.changed = v.touched = this.w.tick;
  }
  /** Once a tick for each truck of ours. `rate`: how fast trouble brews; `quiet`: not now. */
  tick(v: Vehicle, rate: number, night: boolean, quiet: boolean): void {
    const { w } = this, { s } = v, id = v.id;
    if (s[T.DEAD]) { s[T.FAULT] = s[T.WARN] = 0; return; }
    if (!s[T.FAULT]) {
      if (this.seen[id]) { this.seen[id] = 0; this.lastEnd[id] = w.tick; v.changed = v.touched = w.tick; }
      if (Math.abs(speedOf(s)) > 3) this.due[id] += DT * rate * faultRateScale(v);
      if (quiet || Math.abs(speedOf(s)) < 6 || w.tick - this.start < FAULT_GRACE * TICK_HZ || w.tick - this.lastEnd[id] < FAULT_APART * TICK_HZ || this.due[id] < Math.max(FAULT_APART, FAULT_EVERY[w.difficulty])) return;
      this.begin(v, this.pick(v, night));
      return;
    }
    if (s[T.WARN] > 0) { this.easy[id] += (s[T.GAS] < 0.4 ? 1 : -1) * DT; this.seen[id] = s[T.WARN]; return; }
    if (this.seen[id] > 0) { this.seen[id] = -1; this.land(v, night); }
    this.live(v, night);
  }
  /** The moment it happens. A driver who took the foot off in time saves half of the damage. */
  private land(v: Vehicle, night: boolean): void {
    const { w } = this, { s } = v, k = s[T.FAULT], part = this.easy[v.id] > 0 ? 0.5 : 1;
    const broke = (what: number, how: number): void => w.event(Ev.BROKE, 255, v.id, what, how, s[T.X], s[T.Y] + 0.7, s[T.Z], 0, 0);
    if (k === Fault.HOSE) { s[T.RADIATOR] = Math.min(1, s[T.RADIATOR] + 0.44 * part); s[T.TEMP] = Math.max(s[T.TEMP], 112); broke(Broke.RADIATOR, s[T.RADIATOR]); }
    else if (k === Fault.OIL) { s[T.SUMP] = Math.min(1, s[T.SUMP] + 0.42 * part); s[T.OIL] = Math.max(0.15, s[T.OIL] - 0.35 * part); broke(Broke.SUMP, s[T.SUMP]); }
    else if (k === Fault.ENGINE) { s[T.ENGINE] = Math.min(0.9, s[T.ENGINE] + 0.36 * part); broke(Broke.ENGINE, s[T.ENGINE]); }
    else if (k === Fault.CLUTCH) { s[T.WEAR] = Math.min(1, s[T.WEAR] + 0.42 * part); broke(Broke.CLUTCH, s[T.WEAR]); }
    else if (k === Fault.TYRE) { const i = Math.floor(this.roll() * 4), o = W0 + i * WN + TW.FLAT; s[o] = Math.max(s[o], part); broke(Broke.TYRE + i, s[o]); }
    else if (k === Fault.LOOSE_PART) { w.looseParts.shed(v, this.roll()); }
    v.changed = v.touched = w.tick;
    w.event(Ev.RIG, 255, v.id, Rig.FAULT, k, s[T.X], s[T.Y] + 0.6, s[T.Z], 0, 0);
    const exMult = (s[T.LOST] & PartBit.EXHAUST) !== 0 ? NO_EXHAUST_MULT : 1;
    if (k === Fault.BACKFIRE) w.noiseField.emit(s[T.X], s[T.Z], NoiseKind.BACKFIRE, exMult, v.id);
    else if (k === Fault.HORN) w.noiseField.emit(s[T.X], s[T.Z], NoiseKind.STUCK_HORN, 1, v.id);
    this.heard(v, night, 1);
  }
  private heard(v: Vehicle, night: boolean, k: number): void {
    const { s } = v, mult = (s[T.LOST] & PartBit.EXHAUST) !== 0 ? NO_EXHAUST_MULT : 1;
    this.w.noise(s[T.X], s[T.Y], s[T.Z], (night ? 105 : 65) * k * mult, -1);
  }
  private live(v: Vehicle, night: boolean): void {
    const { w } = this, { s } = v, k = s[T.FAULT], left = s[T.LEFT];
    if (k === Fault.BACKFIRE && Math.floor(left / 1.6) !== Math.floor((left + DT) / 1.6)) {
      const exMult = (s[T.LOST] & PartBit.EXHAUST) !== 0 ? NO_EXHAUST_MULT : 1;
      w.event(Ev.RIG, 255, v.id, Rig.BANG, 1, s[T.X] - v.axes[6] * 2.6, s[T.Y] - 0.3, s[T.Z] - v.axes[8] * 2.6, 0, 0);
      w.noiseField.emit(s[T.X], s[T.Z], NoiseKind.BACKFIRE, exMult, v.id);
      this.heard(v, night, 1); this.singe(v);
    }
    if (k === Fault.HORN && w.tick % 45 === 0) {
      w.noiseField.emit(s[T.X], s[T.Z], NoiseKind.STUCK_HORN, 1, v.id);
      this.heard(v, night, 0.8);
    }
    // A mate in the front seat notices after a while and hits the thing, as a person would.
    if (!FAULT_BLOWS[k]) return;
    this.late[v.id] += DT;
    if (this.late[v.id] < 4) return;
    for (const seat of [Seat.PASSENGER, Seat.DRIVER]) {
      const p = v.seats[seat] >= 0 ? w.byId(v.seats[seat]) : undefined;
      if (p?.brain && p.s.alive && canThump(v, p, seat)) { this.late[v.id] = 3; thump(w, v, p.id); return; }
    }
  }
  /** The flame out of the exhaust: whoever hangs on at the back lets go. */
  private singe(v: Vehicle): void {
    const list = this.w.horde?.list; if (!list) return;
    for (const z of list) {
      if (!z.live || z.state !== ZState.CLING || z.clingTruck !== v.id) continue;
      if ((z.x - v.s[T.X]) * v.axes[6] + (z.z - v.s[T.Z]) * v.axes[8] > 0) continue;
      z.clingTruck = z.clingSlot = -1; z.state = ZState.STAGGER; z.staggerT = 1.4; z.vx = -v.axes[6] * 4; z.vz = -v.axes[8] * 4; z.changed = this.w.tick;
    }
  }
}
