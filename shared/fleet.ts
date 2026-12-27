// The trucks of a world: who sits in them, what is broken, what they hit. Decided by the server; only the driver's own machine is
// also run by the driver (see net.ts), from the same `stepTruck`.
import { Stat } from './tally.ts';
import { MOVER, type Mover } from './collide.ts';
import { RING_APART, TOW, isTowed, newRing, ringOf, towId, type Ring } from './tow.ts';
import { Broke, Ev, LimbBit, Move, Use, allied, machine, onFoot, placeOf, Rope, seatOf, truckOf, useOf, type Cmd } from './contracts.ts';
import { PRESETS, STOCK, encode, loadout, type Loadout } from './gunsmith.ts';
import { clamp } from './math.ts';
import { isDown } from './player.ts';
import {
  BONNET_BOX, BOXES, CRADLE, LEDGE, LEDGES, DOCK_SEAT, Gear, METAL, PANE, Pane, PLOUGH_HIGH_BOX, PartBit, REACH, SEATS, SHELL, SPOTS, Seat, T, TRUCK, TRUCK_SCALE, TRUCK_SIZE, TW, W0, WN, axesOf, driveOf, enters, newAxes, newDrive, newRide, newTruck, onTruck, push,
  rideOf, rpmOf, shownAt, speedOf, stepTruck, wheelX, wheelZ, type Drive, type Ride, type TruckEnv, type TruckState,
  HULK,
} from './truck.ts';
import { DT, HEAD, TICK_HZ } from './tuning.ts';
import { LATCH, hasSling, layRide } from './sling.ts';
import { SOCK_IN, SOCK_OUT, SOCK_PICK, seatBlocked } from './socket.ts';
import { hasThumper } from './thumper.ts';
import { HABITS, Habit, LOOKS, MOUNTS, MOUNT_AT, Mount, Up, power, tune, upAt } from './upgrades.ts';
import { FIT, PARTS_MOUNT, Rig, THUMP, WORKSHOP, armour } from './workshop.ts';
import { NoiseKind } from './noise.ts';
import { canThump, thump } from './faults.ts';
import type { Player, World } from './world.ts';

/** Tap-interact offer when standing next to a roadside wreck to scavenge a replacement headlight lamp. */
export const LAMP_SCAVENGE = useOf(Use.TAKE, 8);

/** Special Use.MEND part ids for plugging a robot's right arm into a dead engine, and taking it back. */
/** And for pouring speed into the truck instead. */
export const OVERCLOCK = 12;
/** And for putting a head on the dashboard back on a body. */
export const REBUILD = 13;
export const ARM_IN = 10, ARM_OUT = 11;
export const TRUCKS = 8, DENTS = 32;
/** Past poses kept: place and turn. More than for bodies, so that a rider far away on a slow line still shoots from their own seat. */
const HN = 64, HF = 7;
/** Ticks a driver's words may be late before the truck is left to roll out: a lost packet on a slow line holds them up for some 12. */
const LATE = 24;
/** Below this a door opens (15 km/h); standing still for all that needs quiet hands. */
const SLOW = 15 / 3.6, STILL = 0.8;
/** How much each part takes: points of bullet damage from whole to ruined. */
const TOUGH = [520, 170, 130, 1e9, 260] as const;
/** Seconds to mend a ruined part, to change seats, to push a truck back on its wheels alone. */
const MEND = 7, SWAP = 3;
/** From here an engine is dead and only an arm in it helps; the arm leaves it at 0.9, which tools can mend. */
const SEIZED = 0.94;
/** Which parts each seat reaches: `Broke`, tyres from 5 in the order front left, front right, rear left, rear right. */
const REACHES: readonly (readonly number[])[] = [[3, 5], [0, 1, 2, 3, 6], [], [4, 7], [8, 4], [7, 8], []];
/** Where one stands to work on them. */
const AT: readonly (readonly [number, number])[] = [[0.6 * TRUCK_SCALE, 1.5 * TRUCK_SCALE], [0, 2.5 * TRUCK_SCALE], [-0.6 * TRUCK_SCALE, 1.5 * TRUCK_SCALE], [0.9 * TRUCK_SCALE, 0.7 * TRUCK_SCALE], [-1 * TRUCK_SCALE, -0.9 * TRUCK_SCALE], [wheelX(0), wheelZ(0)], [wheelX(1), wheelZ(1)], [wheelX(2), wheelZ(2)], [wheelX(3), wheelZ(3)]];
/** The gun on the bed, and what a gunner has at the belt besides: it comes and goes with the seat. */
export const MOUNT: Loadout = loadout([encode(PRESETS[8].build), encode(STOCK[1]), encode(STOCK[2])])!;

/** One blow in the metal: where, which way it went in, and how hard. Eight bytes on the wire. */
export interface Dent { x: number; y: number; z: number; nx: number; ny: number; nz: number; /** Kilojoules. */ e: number; /** Tick it last changed. */ at: number }
export interface Vehicle {
  id: number; live: boolean; kind: number;
  s: TruckState; axes: Float64Array;
  /** Player in each seat, or -1. */
  seats: Int16Array;
  drive: Drive;
  /** Tick its driver last moved it, and when it last did anything at all. */
  driven: number; moved: number;
  /** Ticks a person at the wheel is late with: it stands still here until their words come, then makes up for them two at a time. Riders are shown where it will be. */
  owes: number;
  /** Tick the driver last used the horn. */
  honked: number;
  /** Tick another truck last pushed against it. */
  shoved: number;
  /** Tick a head on the dashboard last held the wheel. */
  steered: number;
  /** 0 whole, 1 cracked, 2 holed, 3 gone. */
  glass: Uint8Array; paneHurt: Float64Array;
  dents: Dent[];
  /** 1 sound to 0 burning, and the seconds until it is only a wreck. */
  hull: number; fire: number;
  /** Rounds and heat of the gun on the bed while nobody holds it; what its gunner put down. */
  belt: number; heat: number; put: { l: Loadout; ammo: [number, number, number]; weapon: number } | null;
  /** Tick anything but the pose last changed; a state its driver could not have foreseen. */
  changed: number; touched: number;
  hist: Float64Array[];
  /** Player id whose right arm is plugged into the engine to keep it running, or -1. */
  armOwner: number;
  /** The same for the arm socket on the bed (socket.ts). */
  socketOwner: number;
  /** The part the crew is patching, or -1. */
  fixing: number;
  /** Slice 12: mounted upgrades (1 byte each), show-off looks, squad habits, radio knob (0..3), and docked player (-1 none). */
  kit: Uint8Array;
  looks: Uint8Array;
  habits: Float32Array;
  radio: number;
  docked: number;
  /** Who hangs on the tailgate (-1 none). */
  hung: Int16Array;
  dockMount: number;
  /** The man-sling lets go at this tick; 0: nobody has pulled the latch. */
  fling: number;
  hurtAt: number; hurt: number;
}

const ax = newAxes(), spot = { x: 0, y: 0, z: 0 };

export class Fleet implements TruckEnv {
  readonly list: Vehicle[] = [];
  /** Grip of the road in this weather. */
  wet = 1;
  /** Asked before each ruined part's worth of mending; the mode takes its price here. */
  pay: (p: Player) => boolean = () => true;
  /** Optional seated tap-X module job hook (priority 2: active fault -> module job -> exit). */
  moduleOffer: ((v: Vehicle, p: Player, seat: number) => number) | null = null;
  moduleTap: ((v: Vehicle, p: Player, seat: number, offer: number) => boolean) | null = null;
  private readonly w: World;
  private readonly movers: Mover[] = [];
  private posed = -1;
  constructor(w: World) { this.w = w; w.col.movers = this.movers; }
  get col(): World['col'] { return this.w.col; }

  add(x: number, y: number, z: number, yaw: number, kind = 0): Vehicle {
    let v = this.list.find((o) => !o.live);
    if (!v) {
      if (this.list.length >= TRUCKS) throw new Error('Too many trucks');
      v = { id: this.list.length, live: true, kind, s: newTruck(), axes: newAxes(), seats: new Int16Array(SEATS).fill(-1), hung: new Int16Array(LEDGES).fill(-1), drive: newDrive(), driven: -99, moved: 0, owes: 0, shoved: -999, honked: -999, steered: -999, glass: new Uint8Array(6), paneHurt: new Float64Array(6), dents: [], hull: 1, fire: 0, belt: MOUNT.guns[0].mag, heat: 0, put: null, changed: 0, touched: 0, hist: Array.from({ length: HN }, () => new Float64Array(HF)), armOwner: -1, socketOwner: -1, fixing: -1, kit: new Uint8Array(MOUNTS), looks: new Uint8Array(LOOKS), habits: new Float32Array(HABITS), radio: 0, fling: 0, docked: -1, dockMount: -1, hurtAt: -99, hurt: 0 };
      this.list.push(v);
      this.movers.push({ on: true, x: 0, y: 0, z: 0, axes: newAxes(), col: SHELL, reach: REACH });
    }
    v.live = true; v.kind = kind; v.s.set(newTruck(x, y, z, yaw)); v.seats.fill(-1); v.hung.fill(-1); v.glass.fill(0); v.paneHurt.fill(0); v.dents.length = 0; v.hull = 1; v.fire = 0; v.belt = MOUNT.guns[0].mag; v.heat = 0; v.put = null; v.armOwner = -1; v.socketOwner = -1;
    v.kit.fill(0); v.looks.fill(0); v.habits.fill(0); v.radio = 0; v.docked = -1; v.dockMount = -1; v.fling = 0;
    tune(v.s, v.kit, v.habits);
    v.changed = v.touched = v.moved = this.w.tick;
    axesOf(v.s, v.axes);
    for (let k = 0; k < HN; k++) this.record(v, k);
    this.posed = -1;
    return v;
  }
  remove(v: Vehicle): void {
    for (const id of v.seats) { const p = id >= 0 ? this.w.byId(id) : undefined; if (p) this.leave(p, true); }
    if (v.docked >= 0) { const p = this.w.byId(v.docked); if (p) this.leave(p, true); v.docked = -1; v.dockMount = -1; }
    for (const id of v.hung) { const p = id >= 0 ? this.w.byId(id) : undefined; if (p) this.leave(p, true); }
    v.live = false; v.changed = this.w.tick; this.posed = -1;
  }
  of(p: Player): Vehicle | null { return p.s.seat ? this.list[truckOf(p.s.seat)] ?? null : null; }
  driver(v: Vehicle): Player | undefined { return v.seats[0] >= 0 ? this.w.byId(v.seats[0]) : undefined; }

  // ---------------------------------------------------------------- where they are, or were

  private record(v: Vehicle, k: number): void { shownAt(v.s, v.owes, v.hist[k]); }
  private at(v: Vehicle, back: number): ArrayLike<number> {
    return back <= 0 ? v.s : v.hist[(((this.w.tick - Math.min(HN - 1, back)) % HN) + HN) % HN];
  }
  /** Stand the movers where they were that many ticks ago. */
  pose(back: number): void {
    const key = back <= 0 ? -1 : this.w.tick * 64 + Math.min(63, back);
    if (key >= 0 && this.posed === key) return;
    this.posed = key;
    for (const v of this.list) {
      const m = this.movers[v.id], q = this.at(v, back);
      m.on = v.live; m.x = q[0]; m.y = q[1]; m.z = q[2];
      if (v.live) axesOf(q, m.axes);
    }
  }
  private readonly seen = newRide();
  /** The seat of a rider as they saw it. The driver is always in the present. */
  ride(p: Player, back: number): Ride | null {
    const v = this.of(p);
    if (!v) return null;
    const seat = placeOf(p.s.seat), q = this.at(v, seat === Seat.DRIVER ? 0 : back), r = this.seen;
    rideOf(q, axesOf(q, ax), seat, r, p.s.yaw); if (seat === DOCK_SEAT && v.dockMount === Mount.TAIL) layRide(q, ax, r); r.heavy = seat === Seat.GUNNER && hasThumper(v.kit);
    this.pull(v, r);
    return r;
  }
  private pull(v: Vehicle, r: Ride): void {
    const { s } = v, x = r.x - s[T.X], y = r.y - s[T.Y], z = r.z - s[T.Z];
    r.vx = s[T.VX] + s[T.WY] * z - s[T.WZ] * y; r.vy = s[T.VY] + s[T.WZ] * x - s[T.WX] * z; r.vz = s[T.VZ] + s[T.WX] * y - s[T.WY] * x;
  }
  shift(dx: number, dz: number): void {
    for (const v of this.list) { v.s[T.X] += dx; v.s[T.Z] += dz; for (const h of v.hist) { h[0] += dx; h[2] += dz; } }
    this.posed = -1; this.pose(0);
  }

  // ---------------------------------------------------------------- driving

  /** One command of whoever holds the wheel. */
  drive(p: Player, c: Cmd): void {
    const v = this.of(p);
    if (!v) return;
    if (placeOf(p.s.seat) >= CRADLE) { if (this.w.pods?.steers(p)) this.nod(v, c); return; }
    if (placeOf(p.s.seat) !== Seat.DRIVER) return;
    const off = !p.s.alive || (machine(p.team) && (isDown(p.s) || !(p.s.mask & LimbBit.HEAD)));
    driveOf(c, v.s, v.drive);
    if (off) { v.drive.gas = v.drive.brake = v.drive.steer = 0; }
    this.run(v);
    v.driven = this.w.tick; v.owes--;
  }
  /** A head has no hands: it leans on the wheel, which jerks about, and now and then on the horn. */
  private nod(v: Vehicle, c: Cmd): void {
    const { drive: d, s } = v, t = this.w.tick, jerk = Math.sin(t * 0.061) * Math.sin(t * 0.023 + 1) * 0.55 + (t % 170 < 14 ? (t % 340 < 170 ? 0.7 : -0.7) : 0), fast = speedOf(s);
    d.gas = Math.max(0, c.mz) * 0.6; d.brake = Math.max(0, -c.mz); d.steer = clamp(c.mx * 0.8 + jerk, -1, 1); d.hand = 0; d.oc = 0;
    d.gear = c.mz < 0 && fast < 1 ? Gear.R : c.mz > 0 && s[T.GEAR] < Gear.FIRST ? Gear.FIRST : s[T.GEAR];
    if (d.gear === Gear.R && c.mz < 0) { d.gas = 0.5; d.brake = 0; }
    else if (d.gear >= Gear.FIRST && rpmOf(s) > 3600) d.gear = Math.min(Gear.TOP, d.gear + 1); else if (d.gear > Gear.FIRST && rpmOf(s) < 1300) d.gear--;
    v.steered = t;
    if (t % 420 === 0) { this.w.event(Ev.EMOTE, 255, v.id, 5, 0, s[T.X], s[T.Y] + 1, s[T.Z], 0, 0); this.w.noise(s[T.X], s[T.Y], s[T.Z], 60, -1); }
  }
  private run(v: Vehicle): void {
    const { col } = this.w;
    this.pose(0);
    col.skip = v.id;
    this.now = v; this.mate = null;
    stepTruck(v.s, v.drive, this);
    col.skip = -1;
    axesOf(v.s, v.axes);
  }
  private now!: Vehicle;
  /** The other truck in a collision. */
  private mate: Vehicle | null = null;
  other(brush: number): TruckState | null {
    const o = this.list[(brush - MOVER) >> 8];
    if (!o) return null;
    o.touched = o.moved = o.shoved = this.w.tick;
    this.mate = o;
    return o.s;
  }

  /** Once a tick, after everybody's commands. */
  step(): void {
    const { w } = this;
    if (!this.list.length) return;
    for (const v of this.list) {
      if (!v.live) continue;
      const d = this.driver(v), { s } = v;
      // One tick more owed, and those driven taken off; what is left over from lost words fades. Below zero: a driver who had long been a little behind caught up at once, and the truck is shown easing after.
      v.owes = d && !d.brain && w.tick - v.driven <= LATE ? clamp((v.owes + 1) * (v.driven === w.tick ? 0.98 : 1), -8, LATE) : Math.abs(v.owes) > 0.1 ? v.owes * 0.8 : 0;
      // A driver whose words are late catches up later; one who is gone lets it roll out.
      if (!d && w.tick - v.steered < 15) { v.moved = w.tick; this.run(v); }
      else if (!d || (!d.brain && w.tick - v.driven > LATE) || (d.brain && v.driven !== w.tick)) {
        v.drive.gas = v.drive.steer = 0; v.drive.brake = s[T.GEAR] === Gear.N ? 0 : 0.28; v.drive.gear = s[T.GEAR] === Gear.N ? Gear.N : s[T.GEAR]; v.drive.hand = 0;
        const slow = Math.abs(speedOf(s)) < 3;
        if (slow) { v.drive.gear = Gear.N; v.drive.hand = v.drive.brake = this.leanedOn(v) || (!d && v.kind >= 4 && w.tick - v.shoved < 20) ? 0.04 : 1; } // Left empty by raiders: it rolls aside when a truck leans on it.
        const speed = Math.hypot(s[T.VX], s[T.VY], s[T.VZ]) + Math.hypot(s[T.WX], s[T.WY], s[T.WZ]);
        if (speed > 0.02) v.moved = w.tick;
        // At rest it sleeps until something touches it.
        if (w.tick - v.moved < TICK_HZ) this.run(v); else if (s[T.STALL] === 0 && !d) { s[T.STALL] = 1; s[T.REV] = 0; }
      }
      this.bump(v);
      this.burn(v);
      this.syncBonnet(v);
      if (v.heat > 0) v.heat = Math.max(0, v.heat - MOUNT.guns[0].cool * (0.35 + v.heat) * DT);
      if (s[T.Y] < w.depth) this.wreck(v, -1);
    }
    this.pose(0);
    for (const v of this.list) if (v.live) this.seatAll(v);
  }
  /** Keep `T.BONNET === 2` while anyone is repairing the engine bay/radiator/sump/spare-parts at a stopped truck; close when done or moving > 1.5 m/s. */
  private syncBonnet(v: Vehicle): void {
    const { w } = this, { s } = v;
    const sp = Math.hypot(s[T.VX], s[T.VZ]);
    let repairing = false;
    if (!s[T.DEAD] && sp <= 1.5) {
      if (w.mechanics) {
        for (const job of w.mechanics.jobs.values()) {
          if (job.truckId === v.id && job.kind === 'repair' && job.part <= 2) { repairing = true; break; }
        }
      }
      if (!repairing) {
        for (let i = 0; i < w.players.length; i++) {
          const p = w.players[i];
          if (!p.s.alive || p.using < RIDING || p.held < 0.3) continue;
          const hold = p.s.offer >>> 16, kind = hold & 15, id = (hold >> 4) & 63;
          if (kind !== Use.MEND) continue;
          const isBay = id <= 2 || id === ARM_IN || id === ARM_OUT || (id === FIT && ((hold >> 10) & 15) === PARTS_MOUNT);
          if (!isBay) continue;
          if ((this.of(p) ?? this.by(p)) === v) { repairing = true; break; }
        }
      }
    }
    if (repairing) {
      if (s[T.BONNET] !== 2) { s[T.BONNET] = 2; v.changed = v.touched = w.tick; }
    } else if (s[T.BONNET] === 2) {
      s[T.BONNET] = 0; v.changed = v.touched = w.tick;
    }
  }
  /** Bodies in the seats go where the truck is now. */
  private seatAll(v: Vehicle): void {
    if (this.w.pods?.down.size) for (const p of this.w.players) if (p.s.seat && placeOf(p.s.seat) >= CRADLE && placeOf(p.s.seat) < DOCK_SEAT && truckOf(p.s.seat) === v.id) this.sitIn(p, v, placeOf(p.s.seat));
    if (v.docked >= 0) {
      const dp = this.w.byId(v.docked);
      if (!dp || dp.s.seat !== seatOf(v.id, DOCK_SEAT)) { v.docked = -1; v.dockMount = -1; }
      else this.sitDocked(dp, v);
    }
    for (let k = 0; k < LEDGES; k++) {
      const p = v.hung[k] >= 0 ? this.w.byId(v.hung[k]) : undefined;
      if (!p || p.s.seat !== seatOf(v.id, LEDGE + k)) { v.hung[k] = -1; continue; }
      const to = this.w.tick % 20 ? -1 : this.bedSeat(v);
      if (to >= 0) { v.hung[k] = -1; this.enter(p, v, to); } else this.sitIn(p, v, LEDGE + k);
    }
    for (let k = 0; k < SEATS; k++) {
      const p = v.seats[k] >= 0 ? this.w.byId(v.seats[k]) : undefined;
      if (!p) { v.seats[k] = -1; continue; }
      if (p.s.seat !== seatOf(v.id, k)) { v.seats[k] = -1; continue; }
      this.sitIn(p, v, k);
    }
  }
  private sitDocked(p: Player, v: Vehicle): void {
    if (v.dockMount === Mount.TAIL) {
      const r = this.seen, f = Math.fround;
      layRide(v.s, v.axes, r); this.pull(v, r);
      p.s.x = f(r.x); p.s.y = f(r.y - SPOTS[DOCK_SEAT].eye); p.s.z = f(r.z); p.s.vx = f(r.vx); p.s.vy = f(r.vy); p.s.vz = f(r.vz);
      return;
    }
    const m = v.dockMount >= 0 && v.dockMount < MOUNTS ? MOUNT_AT[v.dockMount] : MOUNT_AT[Mount.BUMPER];
    onTruck(v.s, v.axes, m[0] * TRUCK_SCALE, m[1] * TRUCK_SCALE - TRUCK.stand, m[2] * TRUCK_SCALE, spot);
    const f = Math.fround, r = this.seen;
    r.x = spot.x; r.y = spot.y; r.z = spot.z;
    this.pull(v, r);
    p.s.x = f(spot.x); p.s.y = f(spot.y); p.s.z = f(spot.z);
    p.s.vx = f(r.vx); p.s.vy = f(r.vy); p.s.vz = f(r.vz);
  }
  private sitIn(p: Player, v: Vehicle, k: number): void {
    const r = rideOf(v.s, v.axes, k, this.seen, p.s.yaw), f = Math.fround;
    this.pull(v, r);
    p.s.x = f(r.x); p.s.y = f(r.y - SPOTS[k].eye); p.s.z = f(r.z); p.s.vx = f(r.vx); p.s.vy = f(r.vy); p.s.vz = f(r.vz);
  }
  remember(): void { const k = this.w.tick % HN; for (const v of this.list) if (v.live) this.record(v, k); }

  /** People in the way are thrown aside. */
  private bump(v: Vehicle): void {
    const { s, axes: a } = v, { w } = this, fast = Math.hypot(s[T.VX], s[T.VZ]);
    if (w.tick - v.moved > 2 && fast < 0.05) return;
    for (const p of w.players) {
      const q = p.s;
      if (!q.alive || !(onFoot(q.move) || q.move === Move.HEAD)) continue;
      const x = q.x - s[T.X], y = q.y + q.height * 0.5 - s[T.Y], z = q.z - s[T.Z];
      if (x * x + z * z > 20 || Math.abs(y) > 2.8) continue;
      const lx = x * a[0] + y * a[1] + z * a[2], ly = x * a[3] + y * a[4] + z * a[5], lz = x * a[6] + y * a[7] + z * a[8], r = 0.38;
      // Up on the bed they stand on it, not before it.
      const foot = ly - q.height * 0.5, onBed = foot > 0.02 && Math.abs(lx) < 0.86 * TRUCK_SCALE && lz > -2.8 * TRUCK_SCALE && lz < -1.1 * TRUCK_SCALE;
      if (foot > 1.3 || ly + q.height * 0.5 < -0.4) continue;
      if (onBed) { if (q.grounded) { q.x += s[T.VX] * DT; q.y += s[T.VY] * DT; q.z += s[T.VZ] * DT; } continue; }
      const ox = 0.92 * TRUCK_SCALE + r - Math.abs(lx), oz = (lz > 0 ? 2.28 : 2.82) * TRUCK_SCALE + r - Math.abs(lz);
      if (ox <= 0 || oz <= 0) continue;
      // Out by the nearest side; at speed, always off the front.
      const v0 = speedOf(s), front = Math.abs(v0) > 3 && (lz > 0) === (v0 > 0) ? oz < 1.2 : oz < ox, sx = lx > 0 ? 1 : -1, sz = lz > 0 ? 1 : -1;
      const nx = front ? a[6] * sz : a[0] * sx, nz = front ? a[8] * sz : a[2] * sx, out = front ? oz : ox;
      const into = (s[T.VX] - q.vx) * nx + (s[T.VZ] - q.vz) * nz;
      w.col.skip = v.id;
      w.col.sweep(q.x, q.y + q.height * 0.5, q.z, nx * out, 0.02, nz * out, 0.3, Math.max(0, q.height * 0.5 - 0.35), hitTrace);
      w.col.skip = -1;
      q.x += nx * out * hitTrace.t; q.z += nz * out * hitTrace.t;
      if (into <= 0) continue;
      q.vx += nx * into * 1.1; q.vz += nz * into * 1.1;
      const by = this.driver(v), friend = by && allied(by.team, p.team);
      if (into > 4) {
        q.vy = Math.max(q.vy, Math.min(6, into * 0.35)); q.grounded = 0;
        const j = Math.min(90, p.mass) * into * 0.8;
        push(s, 0, 0, front ? 2 * sz : 0, -nx * j, 0, -nz * j); axesOf(s, a); v.touched = w.tick;
        // Friends get a shove and a dent, not a funeral.
        w.damage(p, by?.id ?? p.id, into > 11 ? LimbBit.TORSO : LimbBit.LEG_L << (lx > 0 ? 1 : 0), Math.min(200, (into - 3.5) ** 2 * (friend ? 0.15 : 1.6)), q.x, q.y + 0.8, q.z, nx, 0.25, nz, 0);
        if (into > 8 && p.mass > 60) this.dent(v, clamp(lx, -0.9, 0.9), 0.2, front ? 2.28 * sz : lz, front ? 0 : -sx, 0, front ? -sz : 0, 0.5 * 80 * into * into * 0.4);
      }
    }
  }

  // ---------------------------------------------------------------- damage

  /** The machine's own report of a blow, in its own axes (joules). */
  crash(_s: TruckState, x: number, y: number, z: number, nx: number, ny: number, nz: number, energy: number): void {
    const v = this.now, o = this.mate, a = axesOf(v.s, ax);
    this.mate = null;
    onTruck(v.s, a, x, y, z, spot);
    if (o) {
      // The same blow from the other side.
      const b = o.axes, px = spot.x - o.s[T.X], py = spot.y - o.s[T.Y], pz = spot.z - o.s[T.Z], gx = -(a[0] * nx + a[3] * ny + a[6] * nz), gy = -(a[1] * nx + a[4] * ny + a[7] * nz), gz = -(a[2] * nx + a[5] * ny + a[8] * nz);
      this.blow(o, px * b[0] + py * b[1] + pz * b[2], px * b[3] + py * b[4] + pz * b[5], px * b[6] + py * b[7] + pz * b[8], gx * b[0] + gy * b[1] + gz * b[2], gx * b[3] + gy * b[4] + gz * b[5], gx * b[6] + gy * b[7] + gz * b[8], energy);
    }
    this.blow(v, x, y, z, nx, ny, nz, energy);
  }
  private blow(v: Vehicle, x: number, y: number, z: number, nx: number, ny: number, nz: number, energy: number): void {
    const { w } = this, raw = energy / 1000, soft = armour(v.kit, x, z), e = raw * soft;
    // One crash is many touches: the hardest counts, what follows only if it is worse.
    if (w.tick - v.hurtAt < 12 && e < v.hurt * 1.3) return;
    const more = w.tick - v.hurtAt < 12 ? e - v.hurt : e;
    v.hurtAt = w.tick; v.hurt = e;
    onTruck(v.s, axesOf(v.s, ax), x, y, z, spot);
    w.event(Ev.CRASH, 255, v.id, 0, Math.min(255, e), spot.x, spot.y, spot.z, 0, 0);
    w.noise(spot.x, spot.y, spot.z, Math.min(90, 12 + e), -1);
    if (e >= 3) w.noiseField.emit(spot.x, spot.z, NoiseKind.CRASH, clamp(e / 45, 0.35, 1.4), v.id);
    if (z > 1.4 * TRUCK_SCALE && raw > 15) w.workshop?.mark(v, Habit.RAM, raw / 1000);
    if (e < 3) return;
    this.dent(v, x, y, z, nx, ny, nz, energy * soft);
    this.harm(v, x, y, z, more);
    if (more > 110) for (const id of v.seats) {
      const p = id >= 0 ? w.byId(id) : undefined;
      if (p) w.damage(p, v.seats[0] >= 0 ? v.seats[0] : p.id, LimbBit.TORSO, Math.min(45, (more - 110) / 9), p.s.x, p.s.y + 0.8, p.s.z, 0, 0, 0, 0);
    }
  }
  /** Remember the mark. Near ones become one; the faintest makes room. */
  /** Record a dent on the vehicle (authoritative on server, synced once in order). */
  dent(v: Vehicle, x: number, y: number, z: number, nx: number, ny: number, nz: number, energy: number): void {
    const e = energy / 1000, { dents } = v, at = v.changed = this.w.tick;
    for (const d of dents) if (Math.hypot(d.x - x, d.y - y, d.z - z) < 0.45 && d.nx * nx + d.ny * ny + d.nz * nz > 0.6) {
      const k = e / (d.e + e);
      d.x += (x - d.x) * k; d.y += (y - d.y) * k; d.z += (z - d.z) * k; d.e = Math.min(900, d.e + e * 0.7); d.at = at;
      return;
    }
    const d = { x, y, z, nx, ny, nz, e: Math.min(900, e), at };
    if (dents.length < DENTS) { dents.push(d); return; }
    let i = 0;
    for (let k = 1; k < DENTS; k++) if (dents[k].e < dents[i].e) i = k;
    if (dents[i].e < e) dents[i] = d;
  }
  /** What a blow of that many kilojoules does to the parts behind the metal. */
  private harm(v: Vehicle, x: number, y: number, z: number, e: number): void {
    e *= armour(v.kit, x, z);
    if (v.socketOwner >= 0) this.w.socket.struck(v, x, z, e);
    const { s } = v, over = (from: number, full: number): number => Math.max(0, e - from) / full, K = TRUCK_SCALE;
    if (z > 1.5 * K) {
      const noBumper = (s[T.LOST] & PartBit.BUMPER) !== 0 ? 1.8 : 1;
      const ploughLow = s[T.PLOUGH] === 1 && power(v.kit, Up.PLOUGH) > 0 ? 0.5 : 1;
      if (Math.abs(x) < 0.75 * K) this.hurtPart(v, Broke.RADIATOR, over(25, 260) * noBumper * ploughLow);
      this.hurtPart(v, Broke.ENGINE, over(110, 900) * ploughLow);
      if (y < 0.5 * K && e > 10) {
        const lampDmg = over(10, 48) * ploughLow;
        const leftHit = x <= 0.15 * K, rightHit = x >= -0.15 * K;
        if (leftHit && s[T.LAMP_L] > 0) {
          s[T.LAMP_L] = Math.max(0, s[T.LAMP_L] - lampDmg);
          if (s[T.LAMP_L] <= 0) this.breakPane(v, Pane.LAMP_L, 3);
        }
        if (rightHit && s[T.LAMP_R] > 0) {
          s[T.LAMP_R] = Math.max(0, s[T.LAMP_R] - lampDmg);
          if (s[T.LAMP_R] <= 0) this.breakPane(v, Pane.LAMP_R, 3);
        }
        v.changed = v.touched = this.w.tick;
      }
    }
    if (y < -0.15 * K) this.hurtPart(v, Broke.SUMP, over(20, 160));
    if (z < -1.9 * K) this.hurtPart(v, Broke.TANK, over(70, 500));
    if (e > 55) this.breakPane(v, Pane.WIND, e > 260 ? 3 : e > 130 ? 2 : 1);
    if (e > 45 && Math.abs(x) > 0.5 * K) this.breakPane(v, x < 0 ? Pane.LEFT : Pane.RIGHT, e > 90 ? 3 : 1);
    if (e > 70 && z < -1.5 * K) this.breakPane(v, Pane.BACK, 3);
    if (y > 0.6 * K) for (let i = 0; i < 4; i++) this.breakPane(v, i, e > 40 ? 3 : 1);
    for (let i = 0; i < 4; i++) {
      const o = W0 + i * WN, d = Math.hypot(wheelX(i) - x, wheelZ(i) - z);
      if (d > 1.1 * K || y > 0.45 * K) continue;
      const k = 1 - d / (1.1 * K);
      s[o + TW.BENT] = clamp(s[o + TW.BENT] + (wheelX(i) > 0 ? -1 : 1) * over(30, 1500) * k, -0.14, 0.14);
      s[o + TW.SPRUNG] = Math.min(1, s[o + TW.SPRUNG] + over(60, 500) * k);
    }
    this.weaken(v, over(20, 2600));
  }
  private hurtPart(v: Vehicle, part: number, by: number): void {
    if (by <= 0 || !v.live) return;
    const was = this.state(v, part), now = Math.min(1, was + by);
    this.setPart(v, part, now);
    if (Math.floor(now * 4) > Math.floor(was * 4) || (now >= 1 && was < 1)) { onTruck(v.s, v.axes, AT[part][0], 0, AT[part][1], spot); this.w.event(Ev.BROKE, 255, v.id, part, now, spot.x, spot.y, spot.z, 0, 0); }
    if (part === Broke.TANK && now >= 1 && was < 1) this.weaken(v, 0.35);
  }
  /** How broken a part is, 0 to 1. Tyres from 5 on. */
  state(v: Vehicle, part: number): number { return v.s[slotOf(part)]; }
  setPart(v: Vehicle, part: number, to: number): void { v.s[slotOf(part)] = to; v.changed = v.touched = v.moved = this.w.tick; }
  breakPane(v: Vehicle, i: number, to: number): void {
    if (v.glass[i] >= to) return;
    v.glass[i] = to; v.changed = this.w.tick;
    if (i === Pane.LAMP_L && to >= 3) { v.s[T.LAMP_L] = 0; v.touched = this.w.tick; }
    else if (i === Pane.LAMP_R && to >= 3) { v.s[T.LAMP_R] = 0; v.touched = this.w.tick; }
    onTruck(v.s, v.axes, i === 1 || i === 4 ? -0.8 : i === 2 || i === 5 ? 0.8 : 0, 0.7, i === 0 ? 0.4 : i === 3 ? -1.1 : i > 3 ? 2.2 : -0.3, spot);
    this.w.event(Ev.GLASS, 255, v.id, i, to, spot.x, spot.y, spot.z, 0, 0);
  }
  weakenBy(v: Vehicle, by: number): void { this.weaken(v, by); }
  private weaken(v: Vehicle, by: number): void {
    if (v.s[T.DEAD] || by <= 0) return;
    v.hull = Math.max(0, v.hull - by); v.changed = this.w.tick;
    if (v.hull <= 0 && v.fire <= 0) { v.fire = 10; this.w.event(Ev.BROKE, 255, v.id, Broke.WRECK, 0, v.s[T.X], v.s[T.Y], v.s[T.Z], 0, 0); }
  }
  private burn(v: Vehicle): void {
    if (v.fire <= 0) return;
    v.fire = Math.max(0, v.fire - DT);
    if (v.fire <= 0) this.wreck(v, -1);
  }
  /** Gone for good: everybody out, and those too near get hurt. */
  wreck(v: Vehicle, by: number): void {
    const { s } = v, { w } = this;
    if (s[T.DEAD]) return;
    for (const p of w.players) if (p.s.seat && truckOf(p.s.seat) === v.id) this.leave(p, true);
    if (v.armOwner >= 0) { v.armOwner = -1; }
    w.socket.back(v, true);
    s[T.DEAD] = 1; s[T.STALL] = 1; s[T.ENGINE] = 1; v.hull = 0; v.fire = 0;
    v.changed = v.touched = v.moved = w.tick;
    if (w.workshop && !w.workshop.ids.includes(v.id)) w.workshop.loot.burst(s[T.X], s[T.Z], 3);
    for (let i = 0; i < 6; i++) this.breakPane(v, i, 3);
    w.event(Ev.BROKE, 255, v.id, Broke.WRECK, 1, s[T.X], s[T.Y], s[T.Z], 0, 0);
    w.noise(s[T.X], s[T.Y], s[T.Z], 120, -1);
    for (const p of w.players) {
      const dx = p.s.x - s[T.X], dy = p.s.y + 0.8 - s[T.Y], dz = p.s.z - s[T.Z], d = Math.hypot(dx, dy, dz);
      if (p.s.alive && d < 6) w.damage(p, by < 0 ? p.id : by, LimbBit.TORSO, 70 * (1 - d / 6), p.s.x, p.s.y + 0.8, p.s.z, dx / (d || 1), 0.4, dz / (d || 1), 6 * (1 - d / 6));
    }
  }

  /** A stretch of a bullet's path against every truck but the shooter's own, `back` ticks ago: how far along something stops it, or 9. */
  /** What `struck` found last. */
  get struckBy(): Readonly<{ v: Vehicle | null; lx: number; lz: number }> { return this.hit; }
  private readonly hit = { v: null as Vehicle | null, what: 0, t: 9, lx: 0, lz: 0 };
  private readonly panes: number[] = [];
  struck(owner: Player | undefined, x: number, y: number, z: number, dx: number, dy: number, dz: number, back: number): number {
    const { hit } = this;
    hit.v = null; hit.t = 9; this.panes.length = 0;
    const own = owner?.s.seat ? truckOf(owner.s.seat) : -1;
    for (const v of this.list) {
      if (!v.live || (v.id === own && placeOf(owner!.s.seat) !== Seat.PASSENGER)) continue;
      const mine = v.id === own, q = mine ? v.s : this.at(v, back), px = x - q[0], py = y - q[1], pz = z - q[2], l = dx * dx + dy * dy + dz * dz, u = l > 0 ? clamp(-(px * dx + py * dy + pz * dz) / l, 0, 1) : 0;
      if ((px + dx * u) ** 2 + (py + dy * u) ** 2 + (pz + dz * u) ** 2 > REACH * REACH) continue;
      const a = axesOf(q, ax);
      const lx = px * a[0] + py * a[1] + pz * a[2], ly = px * a[3] + py * a[4] + pz * a[5], lz = px * a[6] + py * a[7] + pz * a[8], ex = dx * a[0] + dy * a[1] + dz * a[2], ey = dx * a[3] + dy * a[4] + dz * a[5], ez = dx * a[6] + dy * a[7] + dz * a[8];
      for (const b of BOXES) {
        // Of the passenger's own truck only the windscreen is in the way.
        if (mine && b.what !== PANE + Pane.WIND) continue;
        const t = enters(b, lx, ly, lz, ex, ey, ez);
        if (t > 1) continue;
        // Glass only marks where it went through.
        if (b.what >= PANE) { if (v.glass[b.what - PANE] < 3) this.panes.push(v.id, b.what - PANE, t); }
        else if (t < hit.t) { hit.t = t; hit.v = v; hit.what = b.what; hit.lx = lx + ex * t; hit.lz = lz + ez * t; }
      }
      // Raised bonnet during bonnet-up repair (`T.BONNET === 2`) acts as front steel cover against incoming shots!
      if (mine) continue;
      if (v.s[T.BONNET] === 2) {
        const bt = enters(BONNET_BOX, lx, ly, lz, ex, ey, ez);
        if (bt <= 1 && bt < hit.t) { hit.t = bt; hit.v = v; hit.what = METAL; hit.lx = lx + ex * bt; hit.lz = lz + ez * bt; }
      }
      // Ram plough held high (`T.PLOUGH === 2`) on a stopped/slow truck acts as a tall front steel shield!
      if (v.s[T.PLOUGH] === 2 && Math.hypot(v.s[T.VX], v.s[T.VZ]) < 2.0) {
        const pt = enters(PLOUGH_HIGH_BOX, lx, ly, lz, ex, ey, ez);
        if (pt <= 1 && pt < hit.t) { hit.t = pt; hit.v = v; hit.what = METAL; hit.lx = lx + ex * pt; hit.lz = lz + ez * pt; }
      }
    }
    return hit.t;
  }
  /** The shot got at least as far as `upTo`: glass on the way breaks, and what stopped it, if it was a truck, takes the damage. */
  take(upTo: number, damage: number, stopped: boolean, by: number): void {
    const { hit, panes } = this;
    for (let i = 0; i < panes.length; i += 3) if (panes[i + 2] <= upTo) {
      const v = this.list[panes[i]], k = panes[i + 1];
      v.paneHurt[k] += damage;
      this.breakPane(v, k, v.paneHurt[k] > 150 || k > 3 ? 3 : v.paneHurt[k] > 60 ? 2 : 1);
    }
    const { v, what, lx, lz } = hit;
    if (!stopped || !v) return;
    const d = damage * armour(v.kit, lx, lz);
    if (v.socketOwner >= 0) this.w.socket.struck(v, lx, lz, d, true);
    if (what === METAL) { this.weaken(v, d / 9000); return; }
    // The metal in front of the engine takes the edge off.
    this.hurtPart(v, what, what >= 5 ? d / 55 : d / TOUGH[what]);
    this.weaken(v, d / 5000);
    void by;
  }

  /** Somebody at the wheel of another one is up against it and wants past: an empty one gives way, or it would wedge them in for good. */
  private leanedOn(v: Vehicle): boolean {
    for (const o of this.list) if (o !== v && o.live && o.seats[Seat.DRIVER] >= 0 && Math.abs(o.drive.gas) > 0.3 && Math.hypot(o.s[T.X] - v.s[T.X], o.s[T.Z] - v.s[T.Z]) < 5.5 * TRUCK_SCALE && Math.abs(o.s[T.Y] - v.s[T.Y]) < 3) return true;
    return false;
  }

  // ---------------------------------------------------------------- in, out, and hands on it

  /** Put somebody in a seat, whatever they were doing. */
  enter(p: Player, v: Vehicle, seat: number): boolean {
    if (seat === DOCK_SEAT) return hasSling(v.kit) && this.dock(p, v, Mount.TAIL);
    if (!v.live || v.s[T.DEAD] || v.kind === HULK || seat < 0 || seat >= SEATS || v.seats[seat] >= 0) return false;
    if ((seat === Seat.ROOF && power(v.kit, Up.PLATFORM) <= 0) || seatBlocked(v.kit, seat)) return false;
    const { s } = p, { w } = this;
    if (s.seat) this.leave(p, false, true);
    v.seats[seat] = p.id;
    s.seat = seatOf(v.id, seat); s.move = Move.SEAT; s.rope = 0; s.reloadT = s.act = s.ads = s.sprintT = s.cover = s.peek = s.lean = 0; s.recalling = 0;
    if (seat === Seat.GUNNER) {
      v.put = { l: p.loadout, ammo: [s.ammo0, s.ammo1, s.ammo2], weapon: s.weapon };
      w.equip(p, MOUNT); s.weapon = s.nextWeapon = 0; s.switchT = 0; s.ammo0 = v.belt; s.heat0 = v.heat;
    }
    v.touched = v.changed = v.moved = w.tick;
    v.driven = w.tick;
    axesOf(v.s, v.axes); this.seatAll(v);
    w.event(Ev.SEAT, p.id, v.id, seat + 1, 0, s.x, s.y + 1, s.z, 0, 0);
    return true;
  }
  /** A free place on the bed, or -1. */
  private bedSeat(v: Vehicle): number { for (const k of [Seat.REAR, Seat.LEFT, Seat.RIGHT, Seat.GUNNER]) if (v.seats[k] < 0) return k; return -1; }
  private readonly ring = newRing();
  /** The tow ring as it was that many ticks ago. Raiders' trucks have none that anybody may use, and it holds two. */
  tow(truck: number, back: number, who: Player): Ring | null {
    const v = this.list[truck];
    // A Tailgater has its hands on it.
    if (!v || !v.live || v.kind >= 4 || v.s[T.DEAD] || v.s[T.TAIL]) return null;
    if (who.s.rwho !== towId(truck)) { let n = 0; for (const p of this.w.players) if (p !== who && p.s.alive && p.s.rwho === towId(truck)) n++; if (n >= TOW.most) return null; }
    const now = this.at(v, back);
    return ringOf(now, v.hist[(((this.w.tick - Math.min(HN - 1, Math.max(0, back) + RING_APART)) % HN) + HN) % HN], this.ring);
  }
  /** Up the tow rope: into the bed, or onto the tailgate while that is full. */
  board(p: Player, truck: number): void {
    const v = this.list[truck], { s } = p, { w } = this;
    if (!v || !v.live || v.s[T.DEAD] || v.s[T.TAIL] || !s.alive || s.seat) return;
    const seat = this.bedSeat(v);
    if (seat >= 0) { s.rwho = -1; s.rbit = 0; this.enter(p, v, seat); return; }
    const k = v.hung.indexOf(-1);
    if (k < 0) return;
    v.hung[k] = p.id; s.rwho = -1; s.rbit = 0;
    s.seat = seatOf(v.id, LEDGE + k); s.move = Move.SEAT; s.rope = 0; s.reloadT = s.act = s.ads = s.sprintT = s.cover = s.peek = s.lean = 0; s.recalling = 0;
    v.touched = v.changed = v.moved = w.tick;
    axesOf(v.s, v.axes); this.seatAll(v);
    w.event(Ev.SEAT, p.id, v.id, LEDGE + k + 1, 0, s.x, s.y + 1, s.z, 0, 0);
  }
  /** Whoever is towed goes through the dead behind the truck like a sack of bricks. */
  sweep(p: Player): void {
    const { s } = p, h = this.w.horde, fast = Math.hypot(s.vx, s.vz);
    if (!h || fast < 7 || !isTowed(s.rwho) || s.rope !== Rope.ATTACHED) return;
    const r = h.plough(s.x, s.y, s.z, s.vx, s.vz, 26 + fast * 2.2, p.id);
    if (r === 2 && !s.rbit) { s.rbit = 1; s.rtap = 0; s.vx *= 0.3; s.vz *= 0.3; this.w.scrape(s, fast * 0.05); }
  }
  /** Rounds for the belt of the bed gun, whether somebody has it in hand or not. */
  feed(v: Vehicle, n: number): void {
    const p = v.seats[Seat.GUNNER] >= 0 ? this.w.byId(v.seats[Seat.GUNNER]) : undefined, most = MOUNT.guns[0].mag;
    if (p && v.put) p.s.ammo0 = Math.max(p.s.ammo0, Math.min(most, p.s.ammo0 + n)); else v.belt = Math.max(v.belt, Math.min(most, v.belt + n));
    v.changed = this.w.tick;
  }
  /** Dock a player (whole or head) onto a truck mount (crane arm, second gun, or bumper hood ornament). */
  dock(p: Player, v: Vehicle, mount = -1): boolean {
    if (!v.live || v.s[T.DEAD] || !p.s.alive) return false;
    if (v.docked === p.id) { this.leave(p); return true; }
    if (v.docked >= 0) return false;
    const head = p.s.mask === LimbBit.HEAD;
    if (mount < 0) {
      if (head) mount = Mount.BUMPER;
      else if (upAt(v.kit, Mount.ROOF_F) === Up.GUN) mount = Mount.ROOF_F;
      else if (upAt(v.kit, Mount.BED_RL) === Up.CRANE) mount = Mount.BED_RL;
      else if (upAt(v.kit, Mount.BED_RR) === Up.CRANE) mount = Mount.BED_RR;
      else mount = Mount.BUMPER;
    }
    const ok = mount === Mount.BUMPER || upAt(v.kit, mount) === Up.CRANE || upAt(v.kit, mount) === Up.GUN || (mount === Mount.TAIL && hasSling(v.kit));
    if (!ok || mount >= MOUNTS) return false;
    if (p.s.seat) this.leave(p, false, true);
    v.docked = p.id; v.dockMount = mount; v.fling = 0;
    const { s } = p, { w } = this;
    s.seat = seatOf(v.id, DOCK_SEAT); s.move = Move.SEAT; s.rope = 0; s.reloadT = s.act = s.ads = s.sprintT = s.cover = s.peek = s.lean = 0; s.recalling = 0;
    v.changed = v.touched = v.moved = w.tick;
    axesOf(v.s, v.axes); this.seatAll(v);
    w.event(Ev.SEAT, p.id, v.id, DOCK_SEAT + 1, mount, s.x, s.y + 1, s.z, 0, 0);
    return true;
  }
  /** Out beside the door, or wherever there is room. `silent`: only on the way to another seat. */
  leave(p: Player, thrown = false, silent = false): void {
    const { s } = p, { w } = this, v = this.of(p), seat = placeOf(s.seat);
    if (!s.seat) return;
    s.seat = 0;
    if (!v) return;
    if (seat === DOCK_SEAT || v.docked === p.id) { v.docked = -1; v.dockMount = -1; }
    else if (seat >= LEDGE) v.hung[seat - LEDGE] = -1;
    else if (v.seats[seat] === p.id) v.seats[seat] = -1;
    // Passenger leaving the seat switches off the roof searchlight.
    if (seat === Seat.PASSENGER && v.s[T.SEARCH] > 0) { v.s[T.SEARCH] = 0; v.touched = w.tick; }
    if (seat === Seat.GUNNER && v.put) {
      v.belt = s.ammo0; v.heat = s.heat0;
      const k = v.put;
      v.put = null;
      w.equip(p, k.l); [s.ammo0, s.ammo1, s.ammo2] = k.ammo; s.weapon = s.nextWeapon = k.weapon; s.switchT = 0;
    }
    v.changed = w.tick;
    if (silent) return;
    const head = s.mask === LimbBit.HEAD;
    s.move = head ? Move.HEAD : Move.AIR; s.grounded = 0; s.height = head ? HEAD.height : 1.9; s.eye = head ? HEAD.eye : 1.68;
    const f = Math.fround, d = SPOTS[seat], a = axesOf(v.s, ax), h = Math.max(0.4, s.height / 2);
    // The own side first, then the others, then on top. At speed, clear the sides first so rewound poses never clip behind the tailgate.
    const K = TRUCK_SCALE, moving = Math.abs(speedOf(v.s)) > 1;
    const sides: readonly (readonly [number, number])[] = [[-1.7 * K, -0.3 * K], [1.7 * K, -0.3 * K], [-1.7 * K, -2 * K], [1.7 * K, -2 * K]];
    const door: readonly [number, number] = [Math.abs(d.doorX) > 0.5 ? Math.sign(d.doorX) * Math.max(Math.abs(d.doorX), 1.65 * K) : d.doorX, d.doorZ < -2.6 * K ? Math.min(d.doorZ, -3.7 * K) : d.doorZ];
    const ways: readonly (readonly [number, number])[] = moving && Math.abs(d.doorX) < 1.1 * K
      ? [...sides, door, [0, -3.7 * K], [0, 3.2 * K]]
      : [door, ...sides, [0, -3.7 * K], [0, 3.2 * K]];
    w.col.skip = -1; this.pose(0);
    let ok = false;
    for (const [x, z] of ways) {
      onTruck(v.s, a, x, 0.4, z, spot);
      const y = Math.max(spot.y, s.y + 0.3);
      w.col.skip = v.id;
      const above = w.col.clear(s.x, s.y + 1, s.z, s.x, y + 1.2, s.z);
      w.col.skip = -1;
      if (!above) continue;
      w.col.sweep(spot.x, y + h + 0.6, spot.z, 0, -4, 0, 0.35, h - 0.35, hitTrace);
      if (hitTrace.stuck || hitTrace.brush >= MOVER) continue;
      w.col.skip = v.id;
      const free = w.col.clear(s.x, y + 0.9, s.z, spot.x, y + 0.9, spot.z);
      w.col.skip = -1;
      if (!free) continue;
      s.x = f(spot.x); s.y = f(y + 0.6 - 4 * hitTrace.t + 0.02); s.z = f(spot.z); ok = true;
      break;
    }
    if (!ok) { onTruck(v.s, a, 0, 1.88 * K - TRUCK.stand, -0.2, spot); s.x = f(spot.x); s.y = f(spot.y); s.z = f(spot.z); }
    s.vx = f(v.s[T.VX] * (thrown ? 0.7 : 0.5)); s.vz = f(v.s[T.VZ] * (thrown ? 0.7 : 0.5)); s.vy = thrown ? 2 : 0;
    w.event(Ev.SEAT, p.id, v.id, 0, 0, s.x, s.y + 1, s.z, 0, 0);
  }

  /** What a tap and a hold of interact would do here: the first in the low half, the second in the high. 0: nothing about trucks. */
  choices(p: Player, keep = -1): number {
    const { s } = p, own = this.of(p);
    if (!this.list.length || !s.alive) return 0;
    if (own) {
      const seat = placeOf(s.seat), fast = Math.hypot(own.s[T.VX], own.s[T.VZ]);
      if (seat >= LEDGE) return useOf(Use.LEAVE, 0);
      if (seat >= CRADLE && seat !== DOCK_SEAT) return 0;
      const reaches = REACHES[seat] ?? [];
      let hold = 0;
      if (keep >= 0 && reaches.includes(keep) && this.state(own, keep) > 0) hold = useOf(Use.MEND, keep);
      else for (const k of reaches) if (this.state(own, k) > 0.12) { hold = useOf(Use.MEND, k); break; }
      // A friend on the dashboard comes before all that can wait.
      if ((!hold || this.state(own, (hold >> 4) & 63) < 0.6) && this.w.pods?.waiting(own)) hold = useOf(Use.MEND, REBUILD, this.w.pods.price);
      if (!hold && seat <= Seat.PASSENGER && fast < STILL && machine(p.team)) {
        if (own.armOwner === p.id) hold = useOf(Use.MEND, ARM_OUT);
        else if (own.armOwner < 0 && own.s[T.ENGINE] >= SEIZED && (s.mask & LimbBit.ARM_R)) hold = useOf(Use.MEND, ARM_IN);
      }
      if (!hold && seat !== Seat.DRIVER && seat !== DOCK_SEAT && fast >= STILL && this.w.mechanics && own.s[T.OC] < 0.9 && !own.s[T.DEAD]) hold = useOf(Use.MEND, OVERCLOCK);
      if (!hold && seat !== DOCK_SEAT && fast < STILL) { const to = this.next(own, seat, p); if (to >= 0) hold = useOf(Use.SWAP, to); }
      // Seated X tap priority order (Stage 2 item 7b): active fault -> module job -> exit.
      const modTap = this.moduleOffer ? this.moduleOffer(own, p, seat) : this.w.manSling.offer(own, seat);
      const tap = canThump(own, p, seat) ? useOf(Use.MEND, THUMP) : modTap ? modTap : fast < SLOW || (seat === DOCK_SEAT && own.dockMount === Mount.TAIL) ? useOf(Use.SEAT, 0) : 0;
      return (tap | (hold << 16)) >>> 0;
    }
    if (!onFoot(s.move) || (machine(p.team) && (isDown(s) || !(s.mask & LimbBit.HEAD)))) return 0;
    // A core at one's feet comes before the truck beside it.
    const core = this.w.ultimates?.coreBy(p);
    if (core && Math.hypot(core.x - s.x, core.z - s.z) < 1.4) return 0;
    for (const v of this.list) {
      if (!v.live || v.s[T.DEAD] || v.kind === HULK || Math.hypot(v.s[T.X] - s.x, v.s[T.Z] - s.z) > 4.6 * TRUCK_SCALE || Math.abs(v.s[T.Y] - s.y) > 2.5 * TRUCK_SCALE) continue;
      const a = v.axes, x = s.x - v.s[T.X], z = s.z - v.s[T.Z], lx = x * a[0] + z * a[2], lz = x * a[6] + z * a[8], fast = Math.hypot(v.s[T.VX], v.s[T.VZ]);
      if (a[4] < 0.5) return fast < STILL ? (useOf(Use.RIGHT, v.id) << 16) >>> 0 : 0;
      if (fast > SLOW || v.seats.some((id) => { const o = id >= 0 ? this.w.byId(id) : undefined; return o && !allied(o.team, p.team); })) continue;
      if (canThump(v, p, -1)) return (useOf(Use.MEND, THUMP) | 1 << 15) >>> 0;
      let seat = -1, best = 1.7 * TRUCK_SCALE, part = -1, near = 1.5 * TRUCK_SCALE, fit = 0;
      for (let k = 0; k < SEATS; k++) {
        if ((k === Seat.ROOF && power(v.kit, Up.PLATFORM) <= 0) || seatBlocked(v.kit, k)) continue;
        const q = SPOTS[k], d = Math.hypot(q.doorX - lx, q.doorZ - lz) + (k === Seat.REAR ? 0.2 : k === Seat.ROOF ? 0.35 : 0);
        if (v.seats[k] < 0 && d < best) { best = d; seat = k; }
      }
      if (this.w.manSling.free(v, lx, lz)) seat = DOCK_SEAT;
      if (fast < SLOW && lz > -1.2 * TRUCK_SCALE && Math.abs(lx) < 2.4 && this.w.pods?.waiting(v)) part = REBUILD;
      else if (fast < STILL && (fit = this.w.workshop?.choice(p, v, lx, lz) ?? 0)) {
        const tap = seat < 0 ? 0 : useOf(Use.SEAT, seatOf(v.id, seat) - 1) | 1 << 15;
        return (tap | (fit << 16)) >>> 0;
      } else if (fast < STILL) {
        if (machine(p.team) && Math.hypot(AT[0][0] - lx, AT[0][1] - lz) < 2.2) {
          if (v.armOwner === p.id) part = ARM_OUT;
          else if (v.armOwner < 0 && v.s[T.ENGINE] >= SEIZED && (s.mask & LimbBit.ARM_R)) part = ARM_IN;
        }
        if (part < 0) for (let k = 0; k < AT.length; k++) { const d = Math.hypot(AT[k][0] - lx, AT[k][1] - lz) - 0.6; if (d < near && this.state(v, k) > (k === keep ? 0 : 0.12)) { near = d; part = k; } }
        const sock = part < 0 || part < ARM_IN ? this.w.socket.offer(p, v, lx, lz) : -1;
        if (sock >= 0 && (part < 0 || this.state(v, part) < 0.6)) part = sock;
      }
      const tap = seat < 0 ? 0 : useOf(Use.SEAT, seatOf(v.id, seat) - 1) | 1 << 15, hold = part < 0 ? 0 : useOf(Use.MEND, part, part === REBUILD ? this.w.pods!.price : 0);
      if (tap || hold) return (tap | (hold << 16)) >>> 0;
    }
    // Standing next to a roadside wreck while a nearby friendly truck needs a headlight: scavenge a lamp!
    if (this.lampNeed(p) && this.wreckNear(p)) return (LAMP_SCAVENGE | 1 << 15) >>> 0;
    return 0;
  }
  /** Nearest live friendly truck within 25 m missing a headlight. */
  private lampNeed(p: Player): Vehicle | null {
    let best: Vehicle | null = null, bd = 25;
    for (const v of this.list) {
      if (!v.live || v.s[T.DEAD] || v.kind >= 4) continue;
      if (v.s[T.LAMP_L] >= 0.9 && v.s[T.LAMP_R] >= 0.9) continue;
      const d = Math.hypot(v.s[T.X] - p.s.x, v.s[T.Z] - p.s.z);
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }
  /** True if `p` is standing within ~3.2 m of a wrecked vehicle or static metal wreck brush. */
  private wreckNear(p: Player): boolean {
    for (const v of this.list) {
      if (v.live && v.s[T.DEAD] && Math.hypot(v.s[T.X] - p.s.x, v.s[T.Z] - p.s.z) < 4.5) return true;
    }
    const { col } = this.w, sx = p.s.x, sy = p.s.y + 0.85, sz = p.s.z;
    const prevSkip = col.skip; col.skip = -2;
    let found = false;
    for (let k = 0; k < 4; k++) {
      const a = p.s.yaw + k * (Math.PI * 0.5), dx = Math.sin(a) * 2.5, dz = Math.cos(a) * 2.5;
      col.sweep(sx, sy, sz, dx, 0, dz, 0.25, 0.2, hitTrace);
      if (hitTrace.brush >= 0 && hitTrace.brush < MOVER && col.mat(hitTrace.brush, sx + dx * hitTrace.t, sz + dz * hitTrace.t) === 'metal') { found = true; break; }
    }
    col.skip = prevSkip;
    return found;
  }
  /** Scavenge a headlight lamp off a nearby wreck and fit it onto the nearest friendly truck needing one. */
  scavengeLamp(p: Player): boolean {
    const v = this.lampNeed(p);
    if (!v || !this.wreckNear(p)) return false;
    const left = v.s[T.LAMP_L] <= v.s[T.LAMP_R];
    const slot = left ? T.LAMP_L : T.LAMP_R, pane = left ? Pane.LAMP_L : Pane.LAMP_R;
    v.s[slot] = 1; v.glass[pane] = 0; v.paneHurt[pane] = 0;
    v.changed = v.touched = this.w.tick;
    this.w.event(Ev.RIG, p.id, v.id, Rig.LAMP, left ? 0 : 1, v.s[T.X], v.s[T.Y] + 0.6, v.s[T.Z], 0, 0);
    return true;
  }
  /** The next seat one can climb over to: free, or held by a bot of ours who swaps. */
  private next(v: Vehicle, seat: number, p: Player): number {
    const row = seat < 2 ? [0, 1] : power(v.kit, Up.PLATFORM) > 0 ? [2, 3, 5, 4, Seat.ROOF] : [2, 3, 5, 4];
    for (let k = 1; k < row.length; k++) {
      const to = row[(row.indexOf(seat) + k) % row.length], o = v.seats[to] >= 0 ? this.w.byId(v.seats[to]) : undefined;
      if (!seatBlocked(v.kit, to) && (!o || (o.brain && allied(o.team, p.team)))) return to;
    }
    return -1;
  }
  /** The interact key wherever a truck has a say in it. True: nothing else gets to see the key. */
  use(p: Player, held: boolean): boolean {
    const { s } = p, { w } = this;
    if (!this.list.length) return false;
    if (w.thumper.loads(p, held)) return true;
    if (p.using === 0) {
      if (!held) {
        if (p.brain || (w.tick + p.id) % 6) return !!s.seat;
        const c = this.choices(p);
        if (!c) return !!s.seat;
        s.offer = c; s.useT = 0;
        return true;
      }
      const c = this.choices(p);
      if (!c) return !!s.seat;
      p.using = RIDING; p.held = 0; s.offer = c;
      return true;
    }
    if (p.using < RIDING) return !!s.seat;
    const hold = s.offer >>> 16, tap = s.offer & 0x7fff, v = this.of(p) ?? this.by(p), jobs = p.brain ? null : w.mechanics;
    // A press while working puts the tools down.
    if (jobs?.jobs.has(p.id)) { if (held && p.held < 0) { jobs.stop(p.id); p.held = 1; s.offer = 0; } else if (!held) p.held = -1; s.useT = 0; return true; }
    if (!held) {
      if (p.wantParts) { if (v && (hold >> 4 & 63) === REBUILD && (hold & 15) === Use.MEND) w.pods?.chosen(v, p.wantParts, p.id); p.wantParts = 0; }
      if (p.held < 0.3 && tap) {
        if (tap === LAMP_SCAVENGE) { this.scavengeLamp(p); }
        else if (v) {
          const seat = s.seat ? placeOf(s.seat) : -1;
          if ((tap & 15) === Use.MEND && ((tap >> 4) & 63) === THUMP) { if (canThump(v, p, seat)) thump(w, v, p.id); }
          else if ((tap & 15) === Use.MEND && ((tap >> 4) & 63) === LATCH) w.manSling.pull(v, p.id);
          else if (s.seat && (tap & 15) !== Use.SEAT && this.moduleTap?.(v, p, seat, tap)) { /* handled module tap */ }
          else if (s.seat) this.leave(p);
          else this.enter(p, v, (tap >> 4) & 15);
        }
      }
      p.using = 0; s.useT = 0;
      return true;
    }
    p.held += DT;
    if (p.held < 0.3 || !hold || !v) return true;
    const kind = hold & 15, id = (hold >> 4) & 63, was = s.offer, keep = kind === Use.MEND ? id : -1;
    if (w.tick % 6 === 0 && this.choices(p, keep) !== was) { const c = this.choices(p, keep); if ((c >>> 16 & 15) !== kind) { p.using = RIDING; s.offer = c; s.useT = 0; p.held = 0.3; return true; } s.offer = c; }
    if (kind === Use.MEND) {
      if (id === FIT) {
        s.useT = Math.fround(Math.min(1, s.useT + DT / WORKSHOP.fit));
        if (s.useT >= 1) { w.workshop?.bolt(p, v, (hold >> 10) & 15); p.using = RIDING; p.held = 1; s.offer = 0; s.useT = 0; }
        return true;
      }
      if (id === REBUILD) {
        s.useT = Math.fround(w.pods?.work(v, p.wantParts) ?? 0);
        if (s.useT >= 1) { w.tally?.add(p.id, Stat.SAVED); p.using = RIDING; p.held = 1; s.offer = 0; s.useT = 0; p.wantParts = 0; }
        return true;
      }
      // People mend by hand and head: the key only starts the job.
      if (jobs && id < ARM_IN || id === OVERCLOCK) { if (jobs?.start(p, v, id === OVERCLOCK ? 'overclock' : 'repair', id === OVERCLOCK ? 0 : id, w.tick)) { p.held = 0; s.offer = 0; } else { p.using = RIDING; } return true; }
      if (id === ARM_IN || id === ARM_OUT) {
        s.useT = Math.fround(Math.min(1, s.useT + DT / 1.5));
        if (s.useT >= 1) {
          if (id === ARM_IN && v.armOwner < 0 && (s.mask & LimbBit.ARM_R)) {
            s.mask &= ~(LimbBit.ARM_R | LimbBit.PLATE_ARM_R);
            v.armOwner = p.id; this.setPart(v, Broke.ENGINE, 0.52); v.s[T.STALL] = 0; v.s[T.REV] = Math.max(v.s[T.REV], 90);
            w.event(Ev.BROKE, p.id, v.id, Broke.MENDED | Broke.ENGINE, 0, s.x, s.y + 1, s.z, 0, 0);
          } else if (id === ARM_OUT && v.armOwner === p.id) {
            s.mask |= LimbBit.ARM_R; v.armOwner = -1; this.setPart(v, Broke.ENGINE, 0.9);
            w.event(Ev.REPAIR, p.id, v.id, 0, 0, s.x, s.y + 1, s.z, 0, 0);
          }
          p.using = RIDING; p.held = 1; s.offer = 0; s.useT = 0;
        }
        return true;
      }
      if (id === SOCK_IN || id === SOCK_OUT) {
        s.useT = Math.fround(Math.min(1, s.useT + DT / 1.5));
        if (s.useT >= 1) { w.socket.work(p, v, id); p.using = RIDING; p.held = 1; s.offer = 0; s.useT = 0; }
        return true;
      }
      const left = this.state(v, id);
      if (left <= 0) return true;
      // Each quarter of a part costs its share.
      if (Math.floor(left * 4 - 1e-6) !== Math.floor((left - DT / MEND) * 4 - 1e-6) && !this.pay(p)) return true;
      this.setPart(v, id, Math.max(0, left - DT / MEND));
      if (id >= 5) { const o = W0 + (id - 5) * WN; v.s[o + TW.BENT] *= 1 - DT * 0.6; v.s[o + TW.SPRUNG] = Math.max(0, v.s[o + TW.SPRUNG] - DT / MEND); }
      if (id === Broke.SUMP) v.s[T.OIL] = Math.min(1, v.s[T.OIL] + DT / MEND);
      if (id === Broke.RADIATOR) v.s[T.TEMP] = Math.max(80, v.s[T.TEMP] - 6 * DT);
      s.useT = Math.fround(1 - this.state(v, id));
      if (this.state(v, id) <= 0) { w.event(Ev.BROKE, p.id, v.id, Broke.MENDED | id, 0, s.x, s.y + 1, s.z, 0, 0); s.useT = 0; }
    } else if (kind === Use.SWAP) {
      s.useT = Math.fround(Math.min(1, s.useT + DT / SWAP));
      if (s.useT >= 1) { this.swap(p, v, id); p.using = RIDING; p.held = 1; s.offer = 0; s.useT = 0; }
    } else if (kind === Use.RIGHT) this.heave(v);
    return true;
  }
  private by(p: Player): Vehicle | null {
    let best: Vehicle | null = null, d = 5 * TRUCK_SCALE;
    for (const v of this.list) { const l = Math.hypot(v.s[T.X] - p.s.x, v.s[T.Z] - p.s.z); if (v.live && l < d) { d = l; best = v; } }
    return best;
  }
  swap(p: Player, v: Vehicle, to: number): void {
    const from = placeOf(p.s.seat), o = v.seats[to] >= 0 ? this.w.byId(v.seats[to]) : undefined;
    if (o) this.leave(o, false, true);
    this.enter(p, v, to);
    if (o) this.enter(o, v, from);
  }
  /** Direct seat selection from the car-mode hold-X position menu (0..6 = seat, 255 = exit). */
  pickSeat(p: Player, arg: number): boolean {
    const v = this.of(p);
    if (!v || !p.s.alive || v.s[T.DEAD]) return false;
    const from = placeOf(p.s.seat);
    if (from >= CRADLE && from !== DOCK_SEAT) return false;
    if (arg === 255) {
      this.leave(p, Math.abs(speedOf(v.s)) >= SLOW);
      return true;
    }
    if (arg === SOCK_PICK) return this.w.socket.pick(p, v);
    if (arg === DOCK_SEAT) return hasSling(v.kit) && v.docked < 0 && this.dock(p, v, Mount.TAIL);
    if (arg < 0 || arg >= SEATS || arg === from || seatBlocked(v.kit, arg)) return false;
    if (arg === Seat.ROOF && power(v.kit, Up.PLATFORM) <= 0) return false;
    const o = v.seats[arg] >= 0 ? this.w.byId(v.seats[arg]) : undefined;
    if (o && (!o.brain || !allied(o.team, p.team))) return false;
    if (from === DOCK_SEAT) {
      if (o) return false;
      return this.enter(p, v, arg);
    }
    this.swap(p, v, arg);
    return true;
  }
  /** Right a flipped truck one tick's worth (used by on-foot Use.RIGHT and bot crews). */
  right(v: Vehicle): void { this.heave(v); }
  /** One pair of hands (or the winch) for one tick: over it goes, slowly, and falls onto its wheels. */
  private heave(v: Vehicle): void {
    const { s, axes: a } = v;
    if (a[4] > 0.72) return;
    const sign = a[1] > 0 ? -1 : 1, turn = 0.55 * DT * sign, h = Math.sin(turn / 2), c = Math.cos(turn / 2), qx = s[T.QX], qy = s[T.QY], qz = s[T.QZ], qw = s[T.QW], x = a[6] * h, y = a[7] * h, z = a[8] * h;
    s[T.QX] = x * qw + c * qx + y * qz - z * qy; s[T.QY] = y * qw + c * qy + z * qx - x * qz; s[T.QZ] = z * qw + c * qz + x * qy - y * qx; s[T.QW] = c * qw - x * qx - y * qy - z * qz;
    s[T.VX] = s[T.VZ] = s[T.VY] = s[T.WX] = s[T.WY] = s[T.WZ] = 0;
    axesOf(s, a);
    this.w.col.skip = v.id; this.w.col.sweep(s[T.X], s[T.Y] + 1, s[T.Z], 0, -4, 0, 0, 0, hitTrace); this.w.col.skip = -1;
    // Kept off the ground by its widest edge.
    if (hitTrace.brush >= 0) s[T.Y] = Math.max(s[T.Y], s[T.Y] + 1 - 4 * hitTrace.t + Math.abs(a[1]) * 0.95 + Math.max(0.2, a[4]) * 0.25 + (a[4] < 0 ? -a[4] * 1.15 : 0));
    v.moved = v.touched = v.changed = this.w.tick;
  }
}
/** `Player.using` while a truck has the key. */
const RIDING = 1 << 20;
const hitTrace = { t: 1, nx: 0, ny: 0, nz: 0, brush: -1, stuck: false };
export const slotOf = (part: number): number => (part >= 5 ? W0 + (part - 5) * WN + TW.FLAT : [T.ENGINE, T.RADIATOR, T.SUMP, T.WEAR, T.TANK][part]);
export { TRUCK, TRUCK_SIZE };
