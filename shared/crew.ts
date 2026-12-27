// The rest of the crew on roads full of the dead: they fill the seats, get rescues done first, and step aside for people.
import { isHead } from './arsenal.ts';
import { Broke, Btn, Ev, LimbBit, Op, placeOf, truckOf } from './contracts.ts';
import { Pilot, boardTruck } from './driver.ts';
import type { Errands } from './errands.ts';
import type { Vehicle } from './fleet.ts';
import { CHUNK } from './frame.ts';
import type { Highway } from './gen/highway.ts';
import type { Happenings } from './happenings.ts';
import { TAIL, upFront, ZKind, ZState, type Horde } from './horde.ts';
import type { Land } from './land.ts';
import { clamp, wrapAngle } from './math.ts';
import { freeSeat } from './socket.ts';
import { Pane, Seat, T, truckSpeed } from './truck.ts';
import { DT, TICK_HZ, dayCycle } from './tuning.ts';
import type { Player, World } from './world.ts';

/** Throwing a Tailgater off: seconds until the driver has noticed it, ticks hard over to each side, and how far from the middle of the road (m) and across it (radians) it goes at most. */
const SWERVE = { wait: 1.2, beat: 50, edge: 3.6, turn: 0.42 } as const;
/** How near somebody on foot must be for a machine at the wheel to wait for them, metres. */
const WAIT = 45;
/** People of ours. */
export const person = (p: Player): boolean => p.team === 0 && !p.brain && !p.dummy;
/** A person with a body to walk about in. */
const walker = (p: Player): boolean => person(p) && p.s.alive === 1 && !p.s.seat && !isHead(p);

/** Which of two trucks leads: the one somebody is in, then the one further on. An empty one that stands ahead leads nobody. */
export function ahead(v: Vehicle, than: Vehicle | null): boolean {
  if (!than) return true;
  const a = v.seats.some((q) => q >= 0), b = than.seats.some((q) => q >= 0);
  return a !== b ? a : v.s[T.Z] > than.s[T.Z];
}
/** Should a machine driving `v` hold still: a person is on foot beside it. */
export function awaits(w: World, v: Vehicle): boolean {
  for (const p of w.players) if (walker(p) && Math.hypot(p.s.x - v.s[T.X], p.s.z - v.s[T.Z]) < WAIT) return true;
  return false;
}
/** Metres behind the truck at which one of the crew is out of the fight and out of sight, and simply back aboard. */
const LEFT = 90;
/** Machines thrown off and left behind are back on the truck, or they would walk after it for the rest of the run. */
export function catchUp(w: World, v: Vehicle | null, bots: readonly { p: Player }[]): void {
  if (!v || w.tick % 60) return;
  for (const { p } of bots) {
    if (!p.s.alive || p.s.seat || p.s.pinned > 0 || (w.pods && isHead(p)) || Math.hypot(p.s.x - v.s[T.X], p.s.z - v.s[T.Z]) < LEFT) continue;
    const k = freeSeat(v);
    if (k < 0) return;
    if (isHead(p)) w.restore(p);
    w.fleet.enter(p, v, k);
  }
}
/** Seconds a machine needs for a whole part: half as fast as a person who answers well. */
const CREW_MEND = 20;
const MEND_FIRST = [Broke.TANK, Broke.RADIATOR, Broke.SUMP, Broke.ENGINE, Broke.CLUTCH, Broke.TYRE, Broke.TYRE + 1, Broke.TYRE + 2, Broke.TYRE + 3];
/** A truck that can go no further is patched up by one of its riders, unless a person is at work on it and three times slower with somebody hostile `near`. */
export function patchUp(w: World, v: Vehicle | null, bots: readonly { p: Player }[], near: boolean): void {
  if (!v || w.tick % 6 || Math.hypot(v.s[T.VX], v.s[T.VZ]) > 1) return;
  // A flipped truck with bot crew aboard is pushed back onto its wheels.
  if (v.axes[4] < 0.5 && bots.some(({ p }) => p.s.alive && p.s.seat && truckOf(p.s.seat) === v.id)) {
    for (let i = 0; i < 6; i++) w.fleet.right(v);
    return;
  }
  if (v.armOwner >= 0) return;
  // Whatever leaks comes first: an engine mended over a dry radiator is dead again within a minute.
  // Under fire each part only until it runs again; the rest when it is quiet.
  let part = -1;
  for (const k of MEND_FIRST) if (w.fleet.state(v, k) > (v.fixing === k && !near ? 0 : 0.3)) { part = k; break; }
  v.fixing = part;
  if (part < 0 || w.mechanics?.workersOn(v.id) || !bots.some(({ p }) => p.s.alive && p.s.seat && truckOf(p.s.seat) === v.id && (p.s.mask & LimbBit.ARM_R))) return;
  const step = 0.1 / CREW_MEND / (near ? 3 : 1), to = Math.max(0, w.fleet.state(v, part) - step);
  if (part === Broke.SUMP) v.s[T.OIL] = Math.min(1, v.s[T.OIL] + 0.1 / CREW_MEND);
  w.fleet.setPart(v, part, to);
  if (part === Broke.ENGINE || part === Broke.RADIATOR) v.s[T.TEMP] = Math.max(80, v.s[T.TEMP] - 0.6);
  if (to <= 0) w.event(Ev.BROKE, 255, v.id, Broke.MENDED | part, 0, v.s[T.X], v.s[T.Y] + 1, v.s[T.Z], 0, 0);
}
/** Nobody at the wheel while a person rides, or with no person left: somebody climbs over, unless the person on foot may want it. */
export function takeWheel(w: World, v: Vehicle | null, bots: readonly { p: Player }[]): void {
  if (!v || v.seats[Seat.DRIVER] >= 0 || w.tick % 30 || awaits(w, v)) return;
  const people = w.players.filter((p) => person(p) && p.s.alive && !isHead(p));
  if (people.length && !people.some((p) => p.s.seat && truckOf(p.s.seat) === v.id)) return;
  const b = bots.find((q) => q.p.s.alive && !isHead(q.p) && q.p.s.seat && truckOf(q.p.s.seat) === v.id);
  if (b) w.fleet.enter(b.p, v, Seat.DRIVER);
}
/** The machine a newcomer becomes: riding rather than walking, and not the one at the wheel. It stops thinking for itself. */
export function handOver<B extends { p: Player }>(bots: B[], own: Player | null = null): Player | undefined {
  let best = own ? bots.findIndex((b) => b.p === own) : -1, top = -1;
  if (best < 0) bots.forEach(({ p }, i) => { const s = isHead(p) ? 1 : p.s.alive ? 1 + (p.s.seat ? 2 : 0) + (p.s.seat && placeOf(p.s.seat) !== Seat.DRIVER ? 1 : 0) + (placeOf(p.s.seat) === Seat.GUNNER ? 1 : 0) : 0; if (s > top && s) { top = s; best = i; } });
  if (best < 0) return undefined;
  const [b] = bots.splice(best, 1);
  b.p.brain = null;
  return b.p;
}

interface Mate { p: Player; pilot: Pilot; truck: number; yaw: number; pitch: number }

export class Crew {
  readonly bots: Mate[] = [];
  /** Set to stop where they are (a gate to hold). */
  hold = false;
  errands: Errands | null = null;
  happenings: Happenings | null = null;
  private lastFlareTick = -9999;
  private readonly w: World; private readonly land: Land; private readonly road: Highway; private readonly horde: Horde; private readonly ids: number[];
  constructor(w: World, land: Land, road: Highway, horde: Horde, ids: number[]) { this.w = w; this.land = land; this.road = road; this.horde = horde; this.ids = ids; }

  /** Make the crew up to five for one truck, six for two. */
  fill(): void {
    const two = this.ids.length >= 2, n = (two ? 6 : 5) - this.w.players.filter((p) => p.team === 0).length;
    for (let i = 0; i < n; i++) {
      const truck = two && i >= 2 ? this.ids[1] : this.ids[0], v = this.w.fleet.list[truck];
      const x = v ? v.s[T.X] + (i & 1 ? 2.4 : -2.4) : -2.6, z = v ? v.s[T.Z] - 2 - i * 1.2 : 36;
      const p = this.w.add(0, { x, y: this.land.height(x, z), z, yaw: 0 });
      this.give(p, truck);
      if (v && v.live && !v.s[T.DEAD]) for (const seat of truck === this.ids[0] ? [Seat.GUNNER, Seat.PASSENGER, Seat.LEFT, Seat.RIGHT, Seat.REAR] : [Seat.DRIVER, Seat.GUNNER, Seat.PASSENGER, Seat.LEFT, Seat.RIGHT, Seat.REAR]) if (v.seats[seat] < 0 && this.w.fleet.enter(p, v, seat)) break;
    }
  }
  /** Somebody left: their machine goes on by itself. */
  give(p: Player, truck = this.ids[0]): void {
    const pilot = new Pilot(); pilot.road = this.road; pilot.speed = 24;
    const b: Mate = { p, pilot, truck, yaw: p.s.yaw, pitch: 0 };
    p.brain = () => this.think(b);
    this.bots.push(b);
  }
  take(own: Player | null = null): Player | undefined { return handOver(this.bots, own); }

  /** The furthest truck of ours still running. */
  lead(): Vehicle | null {
    let best: Vehicle | null = null;
    for (const id of this.ids) { const v = this.w.fleet.list[id]; if (v && v.live && !v.s[T.DEAD] && ahead(v, best)) best = v; }
    return best;
  }
  tick(): void {
    const { w } = this;
    const v = this.lead();
    catchUp(w, v, this.bots); takeWheel(w, v, this.bots); patchUp(w, v, this.bots, !!v && !!this.target(v.s[T.X], v.s[T.Z], 35));
    // Down to a head: a person on foot nearby picks them up.
    const by = w.players.find((p) => person(p) && p.s.alive && !p.s.seat);
    if (by && !w.pods) for (const { p } of this.bots) if (p.s.alive && isHead(p) && Math.hypot(p.s.x - by.s.x, p.s.z - by.s.z) < 6) w.arsenal.lift(by, p);
  }

  private think(b: Mate): void {
    const { p } = b, { w } = this, cmd = p.cmd;
    cmd.mx = cmd.mz = cmd.buttons = cmd.drive = 0;
    if (!p.s.alive) return;
    if (isHead(p)) {
      const v = w.fleet.of(p);
      if (v && w.pods?.steers(p)) { b.pilot.role = 'road'; b.pilot.speed = 9; b.pilot.step(p, v, w, cmd); }
      return;
    }
    if (p.s.pinned > 0) { if (w.tick % 10 === 0) cmd.buttons |= Btn.JUMP; return; }
    if (w.batteries?.assist(p) || this.errands?.assist(p) || w.looseParts.assist(p, this.lead(), this.bots)) return;
    const v = p.s.seat ? w.fleet.of(p) : null;
    if (v && placeOf(p.s.seat) === Seat.DRIVER) {
      const lead = this.lead(), behind = lead && lead.id !== v.id;
      b.pilot.role = behind ? 'convoy' : this.hold || awaits(w, v) || (this.errands?.limit ?? 1) <= 0 ? 'stop' : 'road';
      if (behind) b.pilot.target = lead.id;
      // Into a pack with a worn radiator: slow enough that bodies cost it nothing.
      const worn = w.fleet.state(v, Broke.RADIATOR) > 0.5 && this.packAhead(v);
      b.pilot.speed = behind ? 27 : Math.min(worn ? 11.5 : 24, this.errands?.limit ?? 24);
      b.pilot.lane = behind ? 0 : this.happenings?.lane ?? 0;
      b.pilot.step(p, v, w, cmd);
      // Somebody kneels on the bonnet: tread on the brake.
      if (w.horde && w.horde.onBonnet(v) > 1.1 && truckSpeed(v.s) > 7) { cmd.mz = -1; cmd.buttons &= ~Btn.SPRINT; }
      // One has hung on the tailgate for a moment: throw the back about, hard over one way and then the other, but only where the road is.
      else if (truckSpeed(v.s) > 7 && !v.s[T.STALL] && w.horde && w.horde.tailed(v) > SWERVE.wait) this.swerve(v, cmd);
      return;
    }
    if (v && this.tryNightFlare(v, b, cmd)) return;
    if (!v) { const t = this.lead(); if (t && freeSeat(t) >= 0 && boardTruck(p, t, w, cmd)) return; }
    if ((p.s.jam || p.s.ammo0 === 0) && p.s.reloadT === 0 && w.tick % 20 === 0) cmd.buttons |= Btn.RELOAD;
    const z = this.target(p.s.x, p.s.z, v ? 95 : 75, v, v ? placeOf(p.s.seat) : 0);
    if (!z) { this.happenings?.shoot(p, cmd); return; }
    const dx = z.x - p.s.x, dy = z.y - p.s.y - 0.2, dz = z.z - p.s.z, d = Math.hypot(dx, dz) || 1;
    cmd.yaw = b.yaw = wrapAngle(Math.atan2(dx, dz)); cmd.pitch = b.pitch = clamp(-Math.atan2(dy, d), -0.9, 0.8);
    if (v && d < 2.8 && z.state === ZState.CLING && w.tick % 18 === 0) cmd.buttons |= Btn.KICK;
    else if (w.tick % 8 < 5) cmd.buttons |= Btn.FIRE;
  }
  /** At night, a seated non-driver bot throws a flare if both headlights are out or while stopped mending with >= 4 Runners within 22 m (max once per 50 s). */
  private tryNightFlare(v: Vehicle, b: Mate, cmd: Player['cmd']): boolean {
    const { w } = this;
    if (v.s[T.FLARES] < 1 || w.tick - this.lastFlareTick < 50 * TICK_HZ) return false;
    if (dayCycle(w.tick * DT).night <= 0.5) return false;
    const darkLamps = v.s[T.LAMP_L] < 0.2 && v.s[T.LAMP_R] < 0.2;
    let runners = 0;
    if (!darkLamps && truckSpeed(v.s) < 1.5) {
      for (const q of this.horde.list) {
        if (q.live && q.kind === ZKind.RUNNER && Math.hypot(q.x - v.s[T.X], q.z - v.s[T.Z]) <= 22) {
          if (++runners >= 4) break;
        }
      }
    }
    if (!darkLamps && runners < 4) return false;
    // Throw out and away from the truck so Runners lure away (>= 6 m) instead of onto the hood.
    const fwd = Math.atan2(v.axes[6], v.axes[8]);
    cmd.yaw = b.yaw = wrapAngle(fwd + (darkLamps ? 0.35 : 1.05));
    cmd.pitch = b.pitch = -0.18;
    cmd.op = Op.FLARE;
    cmd.opArg = 0;
    this.lastFlareTick = w.tick;
    return true;
  }
  /** Hard over towards the side with more road, and back before the edge. */
  private swerve(v: Vehicle, cmd: Player['cmd']): void {
    const z = v.s[T.Z] + this.w.originZ * CHUNK, off = v.s[T.X] + this.w.originX * CHUNK - this.road.x(z), drift = Math.atan2(v.axes[6], v.axes[8]) - Math.atan(this.road.slope(z));
    // Off the road or across it already: the pilot's own steering comes first.
    if (Math.abs(off) > SWERVE.edge || Math.abs(wrapAngle(drift)) > SWERVE.turn) return;
    cmd.mx = this.w.tick % (2 * SWERVE.beat) < SWERVE.beat ? 1 : -1;
  }
  private packAhead(v: Vehicle): boolean {
    let n = 0;
    for (const q of this.horde.list) {
      if (!q.live) continue;
      const dx = q.x - v.s[T.X], dz = q.z - v.s[T.Z], along = dx * v.axes[6] + dz * v.axes[8];
      if (along > 4 && along < 60 && Math.abs(dx * v.axes[0] + dz * v.axes[2]) < 7) n++;
    }
    return n > 1;
  }
  /** Those holding a friend down first, then a Howler, then what drags on the tailgate and those on the truck, then the big ones, then the nearest. */
  private target(x: number, z: number, range: number, on: Vehicle | null = null, seat = 0): Horde['list'][number] | null {
    let best: Horde['list'][number] | null = null, top = -1e9;
    for (const q of this.horde.list) {
      // Those asleep, or on their way past, are best left alone; whoever hangs on the harpoon is dealt with.
      if (!q.live || q.asleep || q.state === ZState.ROPED) continue;
      // The cab hides the bonnet from the bed, and the others leave it to the driver until the glass is nearly out.
      if (on && q.state === ZState.CLING && q.clingTruck === on.id && upFront(q.clingSlot) && (on.glass[Pane.WIND] < 2 || (seat !== Seat.PASSENGER && seat !== Seat.ROOF && seat !== Seat.GUNNER))) continue;
      const d = Math.hypot(q.x - x, q.z - z), score = (q.state === ZState.PIN ? 500 : q.kind === ZKind.HOWLER ? 340 : q.clingSlot === TAIL ? 300 : q.state === ZState.CLING ? 220 : q.kind >= ZKind.YOKE ? 120 : 0) - d;
      if (d <= range && score > top) { top = score; best = q; }
    }
    return best;
  }
}
