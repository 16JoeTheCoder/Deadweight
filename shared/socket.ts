// The arm socket: a gun post on the corner of the bed with nobody behind it, until a robot plugs its own right arm in. From then on it aims and
// fires by itself, as well as one of the crew would, and its owner gets by with one arm until they take the other one back.
import { isHead } from './arsenal.ts';
import { newTrace } from './collide.ts';
import { Ev, LimbBit, allied, bitIndex, machine, placeOf } from './contracts.ts';
import type { Vehicle } from './fleet.ts';
import { ZKind, ZState } from './horde.ts';
import { clamp, wrapAngle } from './math.ts';
import { MODEL_Y, MODEL_Z, Seat, T, TRUCK_SCALE, onTruck } from './truck.ts';
import { BODY, DT } from './tuning.ts';
import { MOUNT_AT, Mount, Up, tierAt, upAt } from './upgrades.ts';
import { Rig } from './workshop.ts';
import type { Player, World } from './world.ts';

/** `Use.MEND` with these parts: the arm goes in, the arm comes out. `PICK`: the same from a seat on the bed, by its wheel. */
export const SOCK_IN = 17, SOCK_OUT = 18, SOCK_PICK = 254;
export const SOCKET = {
  /** Metres it sees, one bullet, seconds between two; how many to a burst and a magazine, ticks between bursts, seconds to reload. */
  range: 75, damage: 24, every: 0.1, burst: 5, mag: 30, rest: 18, reload: 2.2,
  /** How fast it turns, and how far it wanders about the mark: both as one of the crew. */
  turn: 7.5, spread: 0.045,
  /** To either side of straight ahead there is the cab. */
  cab: 0.62,
  /** Kilojoules of a blow in the bed near it that do nothing, and that finish it; the same for a bullet's damage. */
  shrugs: 40, wrecks: 260, bullets: 420,
} as const;
/** Up from the bed to the gun, and in from the mount to the post, in the model's own metres. */
const HIGH = 0.92, IN = 0.38;

/** The mount an arm socket sits on, or -1. */
export const socketAt = (kit: ArrayLike<number>): number => (upAt(kit, Mount.BED_RR) === Up.ARMSOCKET ? Mount.BED_RR : upAt(kit, Mount.BED_RL) === Up.ARMSOCKET ? Mount.BED_RL : -1);
/** A socket stands where somebody would sit. */
export const seatBlocked = (kit: ArrayLike<number>, seat: number): boolean => (seat === Seat.REAR && upAt(kit, Mount.BED_RR) === Up.ARMSOCKET) || (seat === Seat.LEFT && upAt(kit, Mount.BED_RL) === Up.ARMSOCKET);
/** The first seat somebody could take, or -1. */
export function freeSeat(v: Vehicle): number { for (let k = 0; k < v.seats.length; k++) if (v.seats[k] < 0 && k !== Seat.ROOF && !seatBlocked(v.kit, k)) return k; return -1; }

/** Where the gun sits on a truck that stands so. */
export function socketSpot(s: ArrayLike<number>, a: ArrayLike<number>, mount: number, out: { x: number; y: number; z: number }): void {
  const [x, y, z] = MOUNT_AT[mount];
  onTruck(s, a, (x + (x > 0 ? IN : -IN)) * TRUCK_SCALE, (y + HIGH) * TRUCK_SCALE + MODEL_Y, z * TRUCK_SCALE + MODEL_Z, out);
}

/** An arm that works in the socket is no wound: how fast a body leaks with that one hole left out. */
export function leakWith(scale: number, s: { mask: number; parts: number }, plugged: boolean): number {
  if (!plugged || s.mask & LimbBit.ARM_R) return scale;
  const k = BODY.robot;
  let rate = 0;
  for (let i = 1; i < 6; i++) rate += !(s.mask & (1 << i)) ? k.gone : ((s.parts >>> (i * 2)) & 3) >= 2 ? (i === 1 ? k.torso : k.limb) : 0;
  return (scale * (rate - k.gone)) / rate;
}

interface Post { yaw: number; pitch: number; cd: number; burst: number; rest: number; ammo: number; plate: boolean; seen: number }
const at = { x: 0, y: 0, z: 0 }, tr = newTrace();

export class ArmSocket {
  readonly posts: Post[] = Array.from({ length: 8 }, () => ({ yaw: Math.PI, pitch: 0, cd: 0, burst: 0, rest: 0, ammo: 0, plate: false, seen: 0 }));
  private readonly mark = { x: 0, y: 0, z: 0, vx: 0, vz: 0, far: 0 };
  private readonly w: World;
  constructor(w: World) { this.w = w; }

  /** What a hold of the key does for a robot on foot at this place beside the truck: a part of `Use.MEND`, or -1. */
  offer(p: Player, v: Vehicle, lx: number, lz: number): number {
    const m = socketAt(v.kit);
    if (m < 0 || !machine(p.team) || Math.hypot(MOUNT_AT[m][0] * 2 * TRUCK_SCALE - lx, MOUNT_AT[m][2] * TRUCK_SCALE - lz) > 1.5 * TRUCK_SCALE) return -1;
    return this.may(p, v);
  }
  private may(p: Player, v: Vehicle): number {
    if (v.socketOwner === p.id) return SOCK_OUT;
    return v.socketOwner < 0 && p.s.mask & LimbBit.ARM_R && !isHead(p) ? SOCK_IN : -1;
  }
  /** From a seat on the bed, at any speed. */
  pick(p: Player, v: Vehicle): boolean {
    const seat = placeOf(p.s.seat);
    if (socketAt(v.kit) < 0 || (seat !== Seat.LEFT && seat !== Seat.RIGHT && seat !== Seat.REAR) || !machine(p.team)) return false;
    return this.work(p, v, this.may(p, v));
  }
  /** The arm goes in or comes out. */
  work(p: Player, v: Vehicle, part: number): boolean {
    if (part < 0 || socketAt(v.kit) < 0 || this.may(p, v) !== part) return false;
    if (part === SOCK_OUT) { this.back(v); return true; }
    const q = this.posts[v.id];
    q.plate = (p.s.mask & LimbBit.PLATE_ARM_R) !== 0; q.ammo = SOCKET.mag; q.cd = 0.6; q.burst = q.rest = 0;
    q.yaw = Math.atan2(-v.axes[6], -v.axes[8]); q.pitch = 0;
    p.s.mask &= ~(LimbBit.ARM_R | LimbBit.PLATE_ARM_R);
    v.socketOwner = p.id; this.told(v, p.id, 1);
    return true;
  }
  /** Its owner has the arm again. `ruined`: only just. */
  back(v: Vehicle, ruined = false): void {
    const { w } = this, p = v.socketOwner >= 0 ? w.byId(v.socketOwner) : undefined;
    if (v.socketOwner < 0) return;
    v.socketOwner = -1;
    if (!p || !this.waits(p)) { this.told(v, 255, 0); return; }
    p.s.mask |= LimbBit.ARM_R | (this.posts[v.id].plate && !ruined ? LimbBit.PLATE_ARM_R : 0);
    const k = bitIndex(LimbBit.ARM_R);
    if (ruined) p.integrity[k] = Math.min(p.integrity[k], w.full(p, k) * 0.12);
    w.wounds(p);
    this.told(v, p.id, ruined ? 2 : 0);
  }
  /** Somebody who still goes about with one arm: alive, more than a head, and not made whole by something else. */
  private waits(p: Player): boolean { return p.s.alive === 1 && !isHead(p) && !(p.s.mask & LimbBit.ARM_R); }
  /** Whoever goes for good takes the arm along. */
  gone(id: number): void { for (const v of this.w.fleet.list) if (v.socketOwner === id) this.back(v); }
  private told(v: Vehicle, who: number, value: number): void {
    v.changed = v.touched = v.moved = this.w.tick;
    const m = socketAt(v.kit);
    socketSpot(v.s, v.axes, m < 0 ? Mount.BED_RR : m, at);
    this.w.event(Ev.RIG, who, v.id, Rig.PLUGGED, value, at.x, at.y, at.z, 0, 0);
  }

  /** Fitted, moved or taken off: whoever sat there finds another seat, and an arm in it goes home. */
  fitted(v: Vehicle): void {
    this.back(v);
    for (const k of [Seat.LEFT, Seat.REAR]) {
      const p = seatBlocked(v.kit, k) && v.seats[k] >= 0 ? this.w.byId(v.seats[k]) : undefined, to = p ? freeSeat(v) : -1;
      if (p) { if (to < 0) this.w.fleet.leave(p); else this.w.fleet.enter(p, v, to); }
    }
  }
  owns(id: number): boolean { for (const v of this.w.fleet.list) if (v.live && v.socketOwner === id) return true; return false; }
  /** A blow in the metal at that place, of that many kilojoules; or a bullet. The arm pays for it. */
  struck(v: Vehicle, x: number, z: number, by: number, shot = false): void {
    const m = v.socketOwner >= 0 ? socketAt(v.kit) : -1;
    if (m < 0 || Math.hypot(MOUNT_AT[m][0] * 1.6 * TRUCK_SCALE - x, MOUNT_AT[m][2] * TRUCK_SCALE - z) > 0.9 * TRUCK_SCALE) return;
    const p = this.w.byId(v.socketOwner), part = shot ? by / SOCKET.bullets : (by - SOCKET.shrugs) / (SOCKET.wrecks - SOCKET.shrugs);
    if (!p || part <= 0) return;
    const k = bitIndex(LimbBit.ARM_R);
    p.integrity[k] -= this.w.full(p, k) * part;
    if (p.integrity[k] <= 0) this.back(v, true);
  }

  tick(): void {
    for (const v of this.w.fleet.list) {
      if (!v.live || v.socketOwner < 0) continue;
      const m = socketAt(v.kit), p = this.w.byId(v.socketOwner);
      if (m < 0 || !p || !this.waits(p)) { this.back(v); continue; }
      if (!v.s[T.DEAD]) this.fight(v, m, p);
    }
  }
  /** Turns on the worst of them, and fires in bursts. */
  private fight(v: Vehicle, m: number, p: Player): void {
    const { w, mark } = this, q = this.posts[v.id], { s, axes: a } = v, truck = Math.atan2(a[6], a[8]);
    if (q.cd > 0) q.cd -= DT;
    if (q.rest > 0) q.rest--;
    socketSpot(s, a, m, at);
    const { x, y, z } = at;
    // One look around in six ticks is quick enough.
    if ((w.tick + v.id) % 6 === 0) q.seen = this.look(v, p, x, y, z, truck) ? 7 : 0; else if (q.seen > 0) q.seen--;
    let yaw = truck + Math.PI, pitch = 0;
    if (q.seen) {
      const fly = mark.far / 880, wander = SOCKET.spread * (1 + Math.hypot(s[T.VX], s[T.VZ]) * 0.025), t = w.tick * DT + v.id * 5.1;
      const dx = mark.x - x + (mark.vx - s[T.VX]) * fly, dz = mark.z - z + (mark.vz - s[T.VZ]) * fly;
      yaw = Math.atan2(dx, dz) + wander * Math.sin(t * 2.3); pitch = -Math.atan2(mark.y - y, mark.far) + wander * 0.5 * Math.cos(t * 3.1);
    }
    const most = SOCKET.turn * DT, off = wrapAngle(yaw - q.yaw), dip = clamp(pitch, -0.9, 0.7) - q.pitch;
    q.yaw = wrapAngle(q.yaw + clamp(off, -most, most)); q.pitch += clamp(dip, -most, most);
    if (!q.seen || Math.abs(off) + Math.abs(dip) > 0.14 || q.cd > 0 || q.rest > 0) return;
    if (q.ammo <= 0) { q.ammo = SOCKET.mag; q.cd = SOCKET.reload; return; }
    if (q.burst <= 0) q.burst = SOCKET.burst;
    q.ammo--; q.cd = SOCKET.every; if (--q.burst <= 0) q.rest = SOCKET.rest;
    this.shoot(v, p, q, x, y, z, SOCKET.damage * (0.8 + 0.2 * tierAt(v.kit, m)));
  }
  /** Those holding a friend down first, then those on the truck, then the big ones, then the nearest: as the crew does. */
  private look(v: Vehicle, p: Player, x: number, y: number, z: number, truck: number): boolean {
    const { w, mark } = this;
    let top = -1e9;
    const take = (ox: number, oy: number, oz: number, vx: number, vz: number, more: number): void => {
      const far = Math.hypot(ox - x, oz - z), score = more - far;
      if (far > SOCKET.range || score <= top || (Math.abs(wrapAngle(Math.atan2(ox - x, oz - z) - truck)) < SOCKET.cab && oy < y + far * 0.05)) return;
      if (!w.col.clear(x, y, z, ox, oy, oz)) return;
      top = score; mark.x = ox; mark.y = oy; mark.z = oz; mark.vx = vx; mark.vz = vz; mark.far = Math.max(0.5, far);
    };
    const skip = w.col.skip; w.col.skip = v.id;
    if (w.horde) for (const o of w.horde.list) if (o.live) take(o.x, o.y + (o.kind > ZKind.LEAPER ? 1.8 : 1.1), o.z, o.vx, o.vz, o.state === ZState.PIN ? 500 : o.state === ZState.CLING ? 220 : o.kind >= ZKind.YOKE ? 120 : 0);
    for (const o of w.players) if (o.s.alive && !allied(o.team, p.team)) take(o.s.x, o.s.y + o.s.height * 0.65, o.s.z, o.s.vx, o.s.vz, 0);
    w.col.skip = skip;
    return top > -1e9;
  }
  /** One bullet, there at once. */
  private shoot(v: Vehicle, p: Player, q: Post, x: number, y: number, z: number, damage: number): void {
    const { w } = this, c = Math.cos(q.pitch), R = SOCKET.range + 15, dx = Math.sin(q.yaw) * c * R, dy = -Math.sin(q.pitch) * R, dz = Math.cos(q.yaw) * c * R;
    const skip = w.col.skip; w.col.skip = v.id;
    w.col.sweep(x, y, z, dx, dy, dz, 0, 0, tr);
    w.col.skip = skip;
    let t = tr.brush >= 0 ? tr.t : 1, man: Player | null = null;
    const zt = w.horde ? w.horde.struck(x, y, z, dx, dy, dz, 0) : 9, dead = zt < t;
    if (dead) t = zt;
    for (const o of w.players) {
      if (!o.s.alive || allied(o.team, p.team)) continue;
      const ox = o.s.x - x, oy = o.s.y + o.s.height * 0.6 - y, oz = o.s.z - z, on = (ox * dx + oy * dy + oz * dz) / (R * R);
      if (on > 0 && on < t && (ox - dx * on) ** 2 + (oz - dz * on) ** 2 < 0.1 && Math.abs(oy - dy * on) < 0.7) { t = on; man = o; }
    }
    if (man) w.damage(man, p.id, LimbBit.TORSO, damage, x + dx * t, y + dy * t, z + dz * t, dx / R, dy / R, dz / R, 1);
    else if (dead) { w.horde!.blow(q.yaw, 1); w.horde!.takeHit(damage, p.id); }
    w.event(Ev.RIG, p.id, v.id, Rig.SOCKET, man || dead ? 1 : 0, x + dx * t, y + dy * t, z + dz * t, 0, 0);
    if (q.burst === 0) w.noise(x, y, z, 90, p.id);
  }
}
