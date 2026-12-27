// The Thumper: a cannon on the bed for two. The gunner points it, the loader beside it works a shell in with three timed beats on the held key,
// and the third one sends it off half a second later, on a tick stamped in the truck's own state so that its driver feels the kick right on time.
import { newTrace } from './collide.ts';
import { Btn, Ev, LimbBit, placeOf } from './contracts.ts';
import type { Vehicle } from './fleet.ts';
import { ZKind, ZState, isAbom } from './horde.ts';
import { MODEL_Y, MODEL_Z, Seat, T, TRUCK_SCALE, onTruck } from './truck.ts';
import { seatBlocked } from './socket.ts';
import { DT, TICK_HZ } from './tuning.ts';
import { Mount, Up, tierAt, upAt } from './upgrades.ts';
import { Rig } from './workshop.ts';
import type { Player, World } from './world.ts';

export const THUMPER = {
  rack: 4,
  /** Seconds the key is held for one beat: under `tap` it is an ordinary tap, right between `from` and `to`, past `off` the hand is taken away again. */
  tap: 0.2, from: 0.45, to: 0.8, off: 1,
  /** Seconds before the next beat: after a good one, and after one off time. */
  gap: 0.08, late: 0.8,
  /** Seconds a beat of a machine takes, and of a gunner who has nobody to load. */
  bot: 0.8, alone: 1.7,
  /** Ticks from the slam to the shot: longer than a slow line there and back. */
  fuse: 30,
  /** Metres: nearer than `least` the shell is not armed yet. Speed and drop of it, seconds it lasts. */
  least: 8, blast: 6, speed: 140, drop: 9.8, life: 2.5,
  damage: 340, direct: 700,
  /** N s that go into the truck. */
  kick: 2600,
} as const;
/** Where the barrel turns, in the model's own metres, and how far the muzzle is from there. */
export const PIVOT = [0, 1.96, -1.53] as const, BARREL = 1.66;

/** The Thumper is on, and works. */
export const hasThumper = (kit: ArrayLike<number>): boolean => upAt(kit, Mount.BED_FL) === Up.THUMPER;
/** The loader's next beat: 1 take a shell, 2 ram it, 3 slam the breech; 0 nothing to do. */
export const beatOf = (shells: number, breech: number, kick: number): number => (kick > 0 ? 0 : breech > 0 ? breech + 1 : shells > 0 ? 1 : 0);

/** Where the muzzle is with the gun pointed that way, and the way it points. */
export function muzzleAt(s: ArrayLike<number>, a: ArrayLike<number>, yaw: number, pitch: number, out: { x: number; y: number; z: number }): void {
  onTruck(s, a, PIVOT[0], PIVOT[1] * TRUCK_SCALE + MODEL_Y, PIVOT[2] * TRUCK_SCALE + MODEL_Z, out);
  const l = BARREL * TRUCK_SCALE, c = Math.cos(pitch) * l;
  out.x += Math.sin(yaw) * c; out.y -= Math.sin(pitch) * l; out.z += Math.cos(yaw) * c;
}

interface Post { held: number; wait: number; pulled: number; armed: boolean; yaw: number; pitch: number; by: number }
interface Shell { live: boolean; x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; by: number; truck: number; tier: number }
const at = { x: 0, y: 0, z: 0 }, tr = newTrace();

export class Thumper {
  readonly shells: Shell[] = Array.from({ length: 4 }, () => ({ live: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: 0, by: -1, truck: -1, tier: 1 }));
  private readonly posts: Post[] = Array.from({ length: 8 }, () => ({ held: 0, wait: 0, pulled: -99, armed: false, yaw: 0, pitch: 0, by: -1 }));
  private readonly w: World;
  constructor(w: World) { this.w = w; }
  reset(): void { for (const q of this.shells) q.live = false; for (const q of this.posts) { q.held = q.wait = 0; q.pulled = -99; q.armed = false; } }
  shift(dx: number, dz: number): void { for (const q of this.shells) { q.x += dx; q.z += dz; } }

  /** The rack is filled up: at a stop, or by some shells out of a crate. */
  refill(v: Vehicle, n: number = THUMPER.rack): void {
    if (!hasThumper(v.kit) || v.s[T.SHELLS] >= THUMPER.rack) return;
    v.s[T.SHELLS] = Math.min(THUMPER.rack, v.s[T.SHELLS] + n); this.told(v);
  }
  /** Fitted or taken off. */
  fitted(v: Vehicle): void { v.s[T.SHELLS] = THUMPER.rack; v.s[T.BREECH] = v.s[T.KICK] = 0; this.posts[v.id].armed = false; }
  private told(v: Vehicle): void { v.changed = v.touched = v.moved = this.w.tick; }

  /** Before somebody's own step: the trigger of the one who points it is the word to go. A machine that loads keeps its hands off its gun, but not while the shell in it waits for a mark. */
  before(p: Player, v: Vehicle, buttons: number): number {
    if (!hasThumper(v.kit)) return buttons;
    const seat = placeOf(p.s.seat);
    if (seat === Seat.GUNNER) { if (buttons & Btn.FIRE && (!p.brain || this.worth(p))) this.posts[v.id].pulled = this.w.tick; }
    else if (seat === Seat.RIGHT && p.brain && beatOf(v.s[T.SHELLS], v.s[T.BREECH], v.s[T.KICK]) % 3 && v.seats[Seat.GUNNER] >= 0) return buttons & ~(Btn.FIRE | Btn.ADS);
    return buttons;
  }
  /** A machine does not waste a shell: one of them stands along the barrel, far enough off. */
  private worth(p: Player): boolean {
    const { w } = this, s = p.s, c = Math.cos(s.pitch), dx = Math.sin(s.yaw) * c, dy = -Math.sin(s.pitch), dz = Math.cos(s.yaw) * c, y0 = s.y + s.eye;
    const hit = (x: number, y: number, z: number): boolean => {
      const ox = x - s.x, oy = y - y0, oz = z - s.z, on = ox * dx + oy * dy + oz * dz;
      return on > THUMPER.least + 2 && on < 95 && (ox - dx * on) ** 2 + (oy - dy * on) ** 2 + (oz - dz * on) ** 2 < 9;
    };
    if (w.horde) for (const z of w.horde.list) if (z.live && hit(z.x, z.y + 1, z.z)) return true;
    for (const o of w.players) if (o.s.alive && o.team !== p.team && hit(o.s.x, o.s.y + 1, o.s.z)) return true;
    return !!w.horde?.boss && w.horde.list.every((z) => !z.live);
  }

  /** The held key of the loader. True: it had the key, nothing else gets to see it. */
  loads(p: Player, held: boolean): boolean {
    if (!p.s.seat || placeOf(p.s.seat) !== Seat.RIGHT) return false;
    const v = this.w.fleet.of(p);
    if (!v || v.s[T.DEAD] || !hasThumper(v.kit)) return false;
    const q = this.posts[v.id], beat = this.next(v);
    if (!held) {
      const h = q.held;
      q.held = 0;
      if (h < THUMPER.tap) return false;
      p.using = 0; p.s.useT = 0; p.s.offer = 0;
      if (h < THUMPER.off && beat) this.turn(v, beat, p.id, h < THUMPER.from || h > THUMPER.to);
      return true;
    }
    // Between two beats the hand waits; with nothing to load the key means what it always does.
    if (!beat && !q.held) return false;
    if (q.wait > 0) return true;
    q.held += DT;
    if (q.held < THUMPER.tap) return false;
    p.held = 1; p.s.offer = 0; p.s.useT = Math.fround(Math.min(1, q.held / THUMPER.off));
    return true;
  }
  /** The slam waits for somebody to point it. */
  private next(v: Vehicle): number { const b = beatOf(v.s[T.SHELLS], v.s[T.BREECH], v.s[T.KICK]); return b === 3 && v.seats[Seat.GUNNER] < 0 ? 0 : b; }
  private turn(v: Vehicle, beat: number, by: number, off: boolean): void {
    const { s } = v, q = this.posts[v.id], { w } = this;
    if (beat === 1) s[T.SHELLS]--;
    s[T.BREECH] = beat === 3 ? 0 : beat;
    q.wait = off ? THUMPER.late : THUMPER.gap;
    if (beat === 3) this.arm(v, q);
    this.told(v);
    onTruck(s, v.axes, 0.3, PIVOT[1] * TRUCK_SCALE + MODEL_Y, -2 * TRUCK_SCALE + MODEL_Z, at);
    w.event(Ev.RIG, by, v.id, Rig.LOADED, beat + (off ? 4 : 0), at.x, at.y, at.z, 0, 0);
  }
  private arm(v: Vehicle, q: Post): void {
    const { s, axes: a } = v;
    this.point(v, q); q.armed = true;
    const x = Math.sin(q.yaw), z = Math.cos(q.yaw), f = Math.fround;
    s[T.KICK] = THUMPER.fuse;
    s[T.KICKX] = f(-THUMPER.kick * (x * a[0] + z * a[2])); s[T.KICKZ] = f(-THUMPER.kick * (x * a[6] + z * a[8]));
  }
  private point(v: Vehicle, q: Post): void {
    const g = v.seats[Seat.GUNNER] >= 0 ? this.w.byId(v.seats[Seat.GUNNER]) : undefined;
    if (g) { q.yaw = g.s.yaw; q.pitch = g.s.pitch; q.by = g.id; }
  }

  tick(): void {
    const { w } = this;
    for (const v of w.fleet.list) {
      if (!v.live) continue;
      const q = this.posts[v.id], { s } = v;
      if (!hasThumper(v.kit) || s[T.DEAD]) { q.armed = false; q.held = 0; continue; }
      if (q.wait > 0) q.wait -= DT;
      if (q.armed) {
        // The countdown runs in the truck's own steps, so it must not fall asleep.
        v.moved = w.tick; this.point(v, q);
        if (s[T.KICK] <= 0) { q.armed = false; this.shoot(v, q); }
        continue;
      }
      if (w.tick % 30 === v.id && v.kind < 4) this.man(v);
      const l = v.seats[Seat.RIGHT] >= 0 ? w.byId(v.seats[Seat.RIGHT]) : undefined, g = v.seats[Seat.GUNNER];
      if ((l && !l.brain) || g < 0 || q.wait > 0) continue;
      const beat = this.next(v);
      if (!beat || (beat === 3 && w.tick - q.pulled > 12)) continue;
      this.turn(v, beat, l?.id ?? g, false);
      q.wait = l ? THUMPER.bot : THUMPER.alone;
    }
    for (const q of this.shells) if (q.live) this.fly(q);
  }
  /** Somebody points it and nobody loads: a machine of the crew climbs over. With the last shell gone a machine leaves it for its own gun, and goes back once there are new ones. */
  private man(v: Vehicle): void {
    const { s } = v, { w } = this, g = v.seats[Seat.GUNNER] >= 0 ? w.byId(v.seats[Seat.GUNNER]) : undefined;
    if (s[T.SHELLS] + s[T.BREECH] + s[T.KICK] <= 0) {
      if (g?.brain) for (const k of [Seat.LEFT, Seat.REAR, Seat.RIGHT, Seat.PASSENGER]) if (v.seats[k] < 0 && !seatBlocked(v.kit, k)) { w.fleet.swap(g, v, k); return; }
      return;
    }
    if (!g) for (const k of [Seat.LEFT, Seat.REAR, Seat.PASSENGER, Seat.RIGHT]) {
      const p = v.seats[k] >= 0 ? w.byId(v.seats[k]) : undefined;
      if (p?.brain && p.s.alive && !p.s.pinned) { w.fleet.swap(p, v, Seat.GUNNER); return; }
    }
    if (v.seats[Seat.GUNNER] < 0 || v.seats[Seat.RIGHT] >= 0) return;
    for (const k of [Seat.LEFT, Seat.REAR, Seat.PASSENGER]) {
      const p = v.seats[k] >= 0 ? this.w.byId(v.seats[k]) : undefined;
      if (p?.brain && p.s.alive && !p.s.pinned) { this.w.fleet.swap(p, v, Seat.RIGHT); return; }
    }
  }

  private shoot(v: Vehicle, q: Post): void {
    const { w } = this, b = this.shells.find((o) => !o.live) ?? this.shells[0], { s } = v;
    muzzleAt(s, v.axes, q.yaw, q.pitch, at);
    // From the barrel to where the gunner's eyes meet the line, sixty metres on.
    const g = w.byId(q.by), c = Math.cos(q.pitch), far = 60, ex = g ? g.s.x : at.x, ey = g ? g.s.y + g.s.eye : at.y, ez = g ? g.s.z : at.z;
    const dx = ex + Math.sin(q.yaw) * c * far - at.x, dy = ey - Math.sin(q.pitch) * far - at.y, dz = ez + Math.cos(q.yaw) * c * far - at.z, d = Math.hypot(dx, dy, dz) || 1;
    b.live = true; b.t = 0; b.by = q.by; b.truck = v.id; b.tier = tierAt(v.kit, Mount.BED_FL);
    b.x = at.x; b.y = at.y; b.z = at.z;
    b.vx = (dx / d) * THUMPER.speed + s[T.VX]; b.vy = (dy / d) * THUMPER.speed + s[T.VY]; b.vz = (dz / d) * THUMPER.speed + s[T.VZ];
    // It is told with the place it flies towards; the muzzle everybody sees for themselves.
    w.event(Ev.RIG, q.by < 0 ? 255 : q.by, v.id, Rig.SHOT, 0, at.x + b.vx * 0.4, at.y + b.vy * 0.4, at.z + b.vz * 0.4, 0, 0);
    w.noise(at.x, at.y, at.z, 130, q.by);
    this.told(v);
  }
  private fly(q: Shell): void {
    const { w } = this, dx = q.vx * DT, dy = q.vy * DT, dz = q.vz * DT, far = Math.hypot(dx, dy, dz);
    q.t += DT;
    const skip = w.col.skip; w.col.skip = q.truck;
    w.col.sweep(q.x, q.y, q.z, dx, dy, dz, 0.05, 0.05, tr);
    w.col.skip = skip;
    let t = tr.brush >= 0 || tr.stuck ? tr.t : 9;
    const armed = q.t * THUMPER.speed > THUMPER.least, zt = w.horde ? w.horde.struck(q.x, q.y, q.z, dx, dy, dz, 0) : 9;
    if (zt <= 1 && zt < t) {
      t = zt;
      w.horde!.blow(Math.atan2(dx, dz), 6);
      w.horde!.takeHit(armed ? THUMPER.direct * (0.8 + 0.2 * q.tier) : 60, q.by);
    }
    for (const p of w.players) {
      if (!p.s.alive || p.id === q.by || p.team === (w.byId(q.by)?.team ?? 0)) continue;
      const ox = p.s.x - q.x, oy = p.s.y + 0.9 - q.y, oz = p.s.z - q.z, on = Math.max(0, Math.min(1, (ox * dx + oy * dy + oz * dz) / (far * far)));
      if (on < t && (ox - dx * on) ** 2 + (oy - dy * on) ** 2 + (oz - dz * on) ** 2 < 0.8) t = on;
    }
    if (t > 1) { q.x += dx; q.y += dy; q.z += dz; q.vy -= THUMPER.drop * DT; if (q.t > THUMPER.life) q.live = false; return; }
    q.live = false;
    const x = q.x + dx * t, y = q.y + dy * t, z = q.z + dz * t;
    if (!armed) { w.event(Ev.RIG, 255, q.truck, Rig.DUD, 0, x, y, z, 0, 0); return; }
    this.burst(x, y, z, q);
  }
  /** Six metres of it: the small ones fly, the fused ones go down, and a Landslide loses its knees. */
  private burst(x: number, y: number, z: number, q: Shell): void {
    const { w } = this, tier = 0.8 + 0.2 * q.tier;
    if (w.horde) for (const o of w.horde.list) {
      if (!o.live || !isAbom(o.kind)) continue;
      const d = Math.hypot(o.x - x, o.z - z);
      if (d > THUMPER.blast) continue;
      if (o.kind === ZKind.LANDSLIDE) { if (o.state !== ZState.KNEEL) w.horde.hurtZombie(o, THUMPER.damage, d % 0.2 < 0.1 ? LimbBit.LEG_L : LimbBit.LEG_R, q.by, true); }
      else { o.state = ZState.STAGGER; o.staggerT = Math.max(o.staggerT, 2.2); o.changed = w.tick; }
    }
    if (w.workshop) w.workshop.boom(x, y, z, THUMPER.blast, THUMPER.damage * tier, q.by);
    else { w.horde?.blast(x, y, z, THUMPER.blast, THUMPER.damage * tier, q.by); w.event(Ev.RIG, 255, 255, Rig.BOOM, THUMPER.blast, x, y, z, 0, 0); w.noise(x, y, z, 110, q.by); }
  }
}
export const FUSE_S = THUMPER.fuse / TICK_HZ;
