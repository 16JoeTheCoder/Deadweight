// The heavy battery of a power station: two carry it, one at each end, a gun in the other hand. Alone it barely moves.
// How a carrier walks is in player.ts (`haulage`), so both screens foresee it; here is who holds what, and what the machines do about it.
import { standing } from './arsenal.ts';
import { Bark } from './ai.ts';
import { Btn, Ev, LimbBit, Move, Use, allied, truckOf, useOf, type Cmd } from './contracts.ts';
import type { Vehicle } from './fleet.ts';
import { clamp, wrapAngle } from './math.ts';
import { ammoOf, armCount } from './player.ts';
import { Seat, T, TRUCK_SCALE } from './truck.ts';
import { CARRY, TICK_HZ } from './tuning.ts';
import { Rig } from './workshop.ts';
import type { Player, World } from './world.ts';

export const BATTERIES = 3;
/** Seconds to pump an empty tank full where the dead hear it. */
export const FUEL_PUMP_S = 25;
/** What interact offers: take an end, let go of it, put it in the truck. */
export const LIFT = useOf(Use.TAKE, 3), LET_GO = useOf(Use.TAKE, 4), LOAD = useOf(Use.TAKE, 5);
/** `p.using` while the key that did one of these is still down. */
const GRIP = 1 << 22;
/** `a` and `b` are the ids at its two ends, -1 for nobody. `stop`: where it came from. */
export interface Battery { id: number; live: boolean; x: number; y: number; z: number; yaw: number; a: number; b: number; stop: number; changed: number }

/** How well a bot at the other end keeps off it: told to shoot, it stays off until this tick. */
interface Helper { battery: number; until: number }

export class Batteries {
  readonly list: Battery[] = Array.from({ length: BATTERIES }, (_, id) => ({ id, live: false, x: 0, y: 0, z: 0, yaw: 0, a: -1, b: -1, stop: -1, changed: 0 }));
  /** Told when one is in a truck: the stop it came from. */
  onLoaded: (stop: number, v: Vehicle) => void = () => {};
  private readonly w: World; private readonly trucks: readonly number[]; private readonly purse: { scrap: number }; private readonly ground: (x: number, z: number) => number;
  private readonly off = new Map<number, number>();
  private readonly helpers = new Map<number, Helper>();
  constructor(w: World, trucks: readonly number[], purse: { scrap: number }, ground: (x: number, z: number) => number) { this.w = w; this.trucks = trucks; this.purse = purse; this.ground = ground; }

  shift(dx: number, dz: number): void { for (const c of this.list) { c.x += dx; c.z += dz; } }
  reset(): void { for (const c of this.list) { this.free(c); c.live = false; } this.helpers.clear(); this.off.clear(); }
  /** One stands ready in its cradle. */
  put(x: number, z: number, yaw: number, stop: number): Battery {
    const c = this.list.find((q) => !q.live) ?? this.list.find((q) => q.a < 0) ?? this.list[0];
    this.free(c);
    c.live = true; c.x = x; c.z = z; c.y = this.ground(x, z) + 0.05; c.yaw = yaw; c.stop = stop; c.changed = this.w.tick;
    return c;
  }
  held(p: Player): Battery | null { if (p.s.haul) for (const c of this.list) if (c.live && (c.a === p.id || c.b === p.id)) return c; return null; }
  mate(c: Battery, p: Player): Player | undefined { const id = c.a === p.id ? c.b : c.a; return id < 0 ? undefined : this.w.byId(id); }
  /** One with a free end within reach. */
  near(p: Player): Battery | null {
    let best: Battery | null = null, d: number = CARRY.reach;
    for (const c of this.list) { if (!c.live || (c.a >= 0 && c.b >= 0) || Math.abs(c.y - p.s.y) > 1.6) continue; const l = Math.hypot(c.x - p.s.x, c.z - p.s.z); if (l < d) { d = l; best = c; } }
    return best;
  }
  /** The truck of ours it could be put into from where it is. */
  truckBy(c: Battery): Vehicle | null {
    for (const id of this.trucks) {
      const v = this.w.fleet.list[id];
      if (!v?.live || v.s[T.DEAD] || Math.hypot(v.s[T.VX], v.s[T.VZ]) > 1) continue;
      const dx = c.x - v.s[T.X], dz = c.z - v.s[T.Z], a = v.axes, side = Math.abs(dx * a[0] + dz * a[2]) - 0.9 * TRUCK_SCALE, along = Math.abs(dx * a[6] + dz * a[8]) - 2.4 * TRUCK_SCALE;
      if (Math.hypot(Math.max(0, side), Math.max(0, along)) < CARRY.load) return v;
    }
    return null;
  }

  private tell(c: Battery): void {
    c.changed = this.w.tick;
    const a = this.w.byId(c.a), b = this.w.byId(c.b), n = a && b ? 2 : 1;
    if (a) a.s.haul = n;
    if (b) b.s.haul = n;
  }
  take(p: Player): boolean {
    const c = this.near(p), s = p.s;
    if (!c || s.haul || !standing(p) || s.seat || s.pinned > 0 || !armCount(s.mask) || s.load > 50 || this.w.workshop?.held(p)) return false;
    if (c.a < 0) c.a = p.id; else c.b = p.id;
    const q = this.wish(p); q.x = q.z = 0;
    s.hk = 0; s.hx = s.x; s.hz = s.z; s.hvx = s.hvz = 0;
    this.tell(c);
    this.w.event(Ev.RIG, p.id, c.id, Rig.LIFTED, c.b < 0 ? 1 : 2, c.x, c.y + 0.4, c.z, 0, 0);
    return true;
  }
  letGo(p: Player): void {
    const c = this.held(p);
    p.s.haul = 0;
    if (!c) return;
    if (c.a === p.id) c.a = c.b;
    c.b = -1;
    this.tell(c);
    if (c.a < 0) c.y = this.ground(c.x, c.z) + 0.05;
    this.w.event(Ev.RIG, p.id, c.id, Rig.LIFTED, 0, c.x, c.y + 0.3, c.z, 0, 0);
    this.w.noise(c.x, c.y, c.z, 24, p.id);
  }
  private free(c: Battery): void { for (const id of [c.a, c.b]) { const p = this.w.byId(id); if (p) p.s.haul = 0; } c.a = c.b = -1; c.changed = this.w.tick; }
  private load(c: Battery, v: Vehicle, by: number): void {
    const { w } = this;
    this.free(c); c.live = false;
    v.s[T.CHARGE] = 1; v.s[T.OC] = 1; v.changed = v.touched = v.moved = w.tick;
    for (const p of w.players) if (p.team === 0 && p.s.alive) p.s.power = 100;
    this.purse.scrap += CARRY.scrap;
    w.event(Ev.RIG, by, v.id, Rig.POWERED, CARRY.scrap, v.s[T.X], v.s[T.Y] + 0.6, v.s[T.Z], 0, 0);
    this.onLoaded(c.stop, v);
  }

  /** Where each carrier's keys point, over the ground, as of their last step. */
  private readonly wishes = new Map<number, { x: number; z: number }>();
  private wish(p: Player): { x: number; z: number } { let q = this.wishes.get(p.id); if (!q) this.wishes.set(p.id, q = { x: 0, z: 0 }); return q; }
  /** Before a carrier's own step: where the other end really is and how it moves. The step carries both on by itself until it hears again. */
  before(p: Player, cmd: Cmd): void {
    const c = this.held(p), s = p.s, sin = Math.sin(cmd.yaw), cos = Math.cos(cmd.yaw), A = this.wish(p);
    A.x = cmd.mx * cos + cmd.mz * sin; A.z = cmd.mz * cos - cmd.mx * sin;
    if (!c) { s.haul = 0; return; }
    const o = this.mate(c, p);
    if (!o) { s.hx = Math.fround(c.x); s.hz = Math.fround(c.z); s.hvx = s.hvz = 0; return; }
    s.hx = o.s.x; s.hz = o.s.z; s.hvx = o.s.vx; s.hvz = o.s.vz;
    // Pulled along, the other one still means to go elsewhere: 3 says so, as the way it moves does not.
    const B = this.wish(o);
    s.haul = A.x * B.x + A.z * B.z < -0.2 ? 3 : 2;
  }

  /** The interact key while a battery has a say in it: with an end in the hand it lets go, or loads beside a truck. */
  use(p: Player, held: boolean): boolean {
    const { s } = p;
    if (p.using === GRIP) { if (!held) p.using = 0; s.offer = 0; s.useT = 0; return true; }
    if (p.using !== 0 || s.seat || !s.alive) return false;
    const c = this.held(p), what = c ? (this.truckBy(c) ? LOAD : LET_GO) : this.near(p) && standing(p) && s.load <= 50 && !this.w.workshop?.held(p) ? LIFT : 0;
    if (!what) return false;
    if (!held) { if (!p.brain) s.offer = what; s.useT = 0; return true; }
    p.using = GRIP; s.offer = 0; s.useT = 0;
    if (what === LIFT) this.take(p); else if (what === LOAD) this.load(c!, this.truckBy(c!)!, p.id); else this.letGo(p);
    return true;
  }

  /** The ping key with an end in the hand: at one of them "drop and shoot", at the truck "back to it", to a side that side. */
  call(p: Player): boolean {
    const c = this.held(p);
    if (!c) return false;
    const { w } = this, s = p.s, away = (x: number, z: number): number => Math.abs(wrapAngle(Math.atan2(x - s.x, z - s.z) - s.yaw));
    let what: number = 0;
    const foe = this.foe(p, 35, 0.3);
    if (foe) what = Bark.DROP_IT;
    if (!what) for (const id of this.trucks) { const v = w.fleet.list[id]; if (v?.live && !v.s[T.DEAD] && away(v.s[T.X], v.s[T.Z]) < 0.5) what = Bark.TO_TRUCK; }
    if (!what) {
      // Left or right of the way they are going, or else of where the other end is.
      const go = Math.hypot(s.vx, s.vz) > 0.5 ? Math.atan2(s.vx, s.vz) : Math.atan2(s.hx - s.x, s.hz - s.z);
      what = wrapAngle(s.yaw - go) < 0 ? Bark.LEFT : Bark.RIGHT;
    }
    w.event(Ev.BARK, p.id, 0, what, 0, s.x, s.y + 1.6, s.z, 0, 0);
    const o = this.mate(c, p);
    if (what === Bark.DROP_IT && o?.brain) { this.off.set(o.id, w.tick + 5 * TICK_HZ); this.letGo(o); }
    return true;
  }

  tick(): void {
    const { w } = this;
    for (const c of this.list) {
      if (!c.live) continue;
      for (const id of [c.a, c.b]) {
        if (id < 0) continue;
        const p = w.byId(id);
        if (!p) { if (c.a === id) c.a = c.b; c.b = -1; this.tell(c); continue; }
        const o = this.mate(c, p);
        if (!p.s.alive || p.s.seat || !standing(p) || p.s.pinned > 0 || !armCount(p.s.mask) || (o && Math.hypot(p.s.x - o.s.x, p.s.z - o.s.z) > CARRY.lose) || Math.abs(p.s.y - c.y) > 3) this.letGo(p);
      }
      const a = w.byId(c.a), b = w.byId(c.b);
      if (!a) continue;
      if (b) { c.x = (a.s.x + b.s.x) / 2; c.z = (a.s.z + b.s.z) / 2; c.y = (a.s.y + b.s.y) / 2 + 0.35; c.yaw = Math.atan2(b.s.x - a.s.x, b.s.z - a.s.z); }
      else {
        // Dragged behind on the ground.
        const dx = c.x - a.s.x, dz = c.z - a.s.z, d = Math.hypot(dx, dz) || 1;
        if (d > CARRY.arm) { c.x = a.s.x + (dx / d) * CARRY.arm; c.z = a.s.z + (dz / d) * CARRY.arm; }
        c.y = this.ground(c.x, c.z) + 0.05; c.yaw = Math.atan2(dx, dz);
      }
      c.changed = w.tick;
      // It hums and clanks.
      if (w.tick % 90 === 0) w.noise(c.x, c.y, c.z, 26, a.id);
    }
  }

  // ---------------------------------------------------------------- machines

  /** The nearest of them to `p` it could shoot, within `cone` radians of the look. */
  private readonly spot = { x: 0, y: 0, z: 0, d: 0 };
  private foe(p: Player, range: number, cone = 9): { x: number; y: number; z: number; d: number } | null {
    const { w, spot } = this, s = p.s;
    let best = range;
    const see = (x: number, y: number, z: number): void => {
      const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz);
      if (d >= best || (cone < 4 && Math.abs(wrapAngle(Math.atan2(dx, dz) - s.yaw)) > cone)) return;
      best = d; spot.x = x; spot.y = y; spot.z = z; spot.d = d;
    };
    if (w.horde) for (const z of w.horde.list) if (z.live) see(z.x, z.y + 1.1, z.z);
    for (const o of w.players) if (o.s.alive && !allied(o.team, p.team)) see(o.s.x, o.s.y + o.s.height * 0.65, o.s.z);
    return best < range ? spot : null;
  }
  /** Walk towards (dx, dz) at `pace` (0 to 1) whatever way it looks, and shoot what comes near. */
  private walk(p: Player, dx: number, dz: number, pace: number, sprint = false): void {
    const { w } = this, s = p.s, c = p.cmd, l = Math.hypot(dx, dz), foe = this.foe(p, 28);
    // Nobody runs past what is about to grab them.
    if (foe && foe.d < 16) sprint = false;
    if (foe && !sprint) {
      const y = foe.y - s.y - s.eye;
      c.yaw = wrapAngle(Math.atan2(foe.x - s.x, foe.z - s.z)); c.pitch = clamp(-Math.atan2(y, foe.d || 1), -0.9, 0.8);
      if (s.jam) { if (w.tick % 20 === 0) c.buttons |= Btn.RELOAD; } else if (ammoOf(s) > 0 && (w.tick + p.id * 5) % 14 < 6) c.buttons |= Btn.FIRE;
    } else if (l > 0.05) { c.yaw = Math.atan2(dx, dz); c.pitch = 0; }
    if (l < 0.05 || pace <= 0) return;
    const ux = (dx / l) * pace, uz = (dz / l) * pace, sin = Math.sin(c.yaw), cos = Math.cos(c.yaw);
    c.mx = ux * cos - uz * sin; c.mz = ux * sin + uz * cos;
    if (sprint) c.buttons |= Btn.SPRINT;
  }
  /** Towards a place, round whatever is in the way: held up for half a second, it tries one side and then the other. */
  private readonly held_up = new Map<number, { n: number; side: number; go: number }>();
  walkTo(p: Player, x: number, z: number, pace = 1, sprint = false): void {
    let q = this.held_up.get(p.id);
    if (!q) this.held_up.set(p.id, q = { n: 0, side: 1, go: 0 });
    let dx = x - p.s.x, dz = z - p.s.z;
    if (q.go > 0) { q.go--; const k = q.side; [dx, dz] = [dx * 0.25 + dz * k, dz * 0.25 - dx * k]; }
    else if (Math.hypot(p.s.vx, p.s.vz) < 0.35) { if (++q.n > 30) { q.n = 0; q.go = 40; q.side = -q.side; } } else q.n = 0;
    this.walk(p, dx, dz, pace, sprint);
  }
  /** Where to stand to take the free end: opposite whoever has the other one. */
  private toEnd(p: Player, c: Battery): void {
    const a = this.w.byId(c.a), s = p.s;
    let x = c.x, z = c.z;
    if (a) { const dx = c.x - a.s.x, dz = c.z - a.s.z, l = Math.hypot(dx, dz) || 1; x += (dx / l) * 0.9; z += (dz / l) * 0.9; }
    const d = Math.hypot(x - s.x, z - s.z);
    if (d > 1.1 && Math.hypot(c.x - s.x, c.z - s.z) > CARRY.reach - 0.5) { this.walkTo(p, x, z, 1, d > 6); return; }
    this.walk(p, 0, 0, 0);
    if (this.w.tick % 8 < 2) p.cmd.buttons |= Btn.USE;
  }
  /** What a machine of ours does about batteries this tick; false: nothing, it goes on with its own business. */
  assist(p: Player): boolean {
    const { w } = this, s = p.s;
    const c = this.held(p);
    if (c) {
      const o = this.mate(c, p), v = this.truckBy(c), want = this.going.get(c.id) ?? null;
      if (!o) {
        // Left with it: wait for somebody to take the other end, or leave it when nobody means to carry it.
        if (want === null && !this.someoneFor(c, p)) this.letGo(p);
        else this.walk(p, 0, 0, 0);
        return true;
      }
      if (v && (want !== null || o.brain)) { this.load(c, v, p.id); return true; }
      let dx = 0, dz = 0, pace = 0;
      if (!o.brain || c.a !== p.id) {
        // The way the other one means to go, not the way they happen to be pulled.
        const k = this.wish(o);
        dx = k.x; dz = k.z; pace = Math.min(1, Math.hypot(dx, dz));
      } else if (want !== null) { const t = w.fleet.list[want]; if (t) { this.walkTo(p, t.s[T.X], t.s[T.Z]); return true; } }
      this.walk(p, dx, dz, pace);
      return true;
    }
    const job = this.helpers.get(p.id);
    if (!job) return false;
    const b = this.list[job.battery];
    if (!b.live || (b.a >= 0 && b.b >= 0) || w.tick > job.until || (b.a < 0 && !this.going.has(b.id))) { this.helpers.delete(p.id); return false; }
    if (s.seat) { const v = w.fleet.of(p); if (v && Math.hypot(v.s[T.VX], v.s[T.VZ]) < 1.5) w.fleet.leave(p); return true; }
    this.toEnd(p, b);
    return true;
  }
  /** Batteries the machines fetch by themselves, and for which truck. */
  private readonly going = new Map<number, number>();
  fetch(c: Battery, truck: number): void { this.going.set(c.id, truck); }
  forget(c: Battery): void { if (!this.going.delete(c.id)) return; for (const id of [c.a, c.b]) { const p = this.w.byId(id); if (p?.brain) this.letGo(p); } }
  /** Is this machine out for a battery. */
  /** Is any of them within `r` metres of it. */
  threatened(c: Battery, r: number): boolean {
    const { w } = this;
    if (w.horde) for (const z of w.horde.list) if (z.live && Math.hypot(z.x - c.x, z.z - c.z) < r) return true;
    for (const o of w.players) if (o.team !== 0 && o.s.alive && Math.hypot(o.s.x - c.x, o.s.z - c.z) < r) return true;
    return false;
  }
  busy(p: Player): boolean { return !!p.s.haul || this.helpers.has(p.id); }
  private someoneFor(c: Battery, not: Player): boolean { for (const [id, h] of this.helpers) if (h.battery === c.id && id !== not.id) return true; return false; }
  /** Whoever is nearest of the machines goes for each end that lacks one: at once for a person, both for an errand. Never the one at the wheel. */
  assign(bots: readonly { p: Player }[]): void {
    const { w } = this;
    if (w.tick % 10) return;
    for (const c of this.list) {
      if (!c.live) { this.going.delete(c.id); continue; }
      const fetch = this.going.has(c.id), person = [c.a, c.b].some((id) => id >= 0 && !w.byId(id)?.brain);
      let need = fetch ? Number(c.a < 0) + Number(c.b < 0) : person && c.b < 0 ? 1 : 0;
      for (const [id, h] of this.helpers) {
        if (h.battery !== c.id) continue;
        const p = w.byId(id);
        // Whoever has an end already, or is down to a head, is not on the way for the other one.
        if (!p || c.a === id || c.b === id || !p.s.alive || !armCount(p.s.mask) || !(p.s.mask & LimbBit.HEAD)) this.helpers.delete(id); else need--;
      }
      while (need-- > 0) {
        let best: Player | null = null, d = 60;
        for (const { p } of bots) {
          const s = p.s, v = s.seat ? w.fleet.of(p) : null;
          if (!s.alive || s.haul || s.pinned > 0 || this.helpers.has(p.id) || (this.off.get(p.id) ?? 0) > w.tick || !(s.mask & LimbBit.HEAD) || !armCount(s.mask) || s.move === Move.HEAD || s.move === Move.CARRIED || s.load > 50) continue;
          if (v && (v.seats[Seat.DRIVER] === p.id || Math.hypot(v.s[T.VX], v.s[T.VZ]) > 1.5)) continue;
          if (!v && s.seat) continue;
          const l = Math.hypot(c.x - s.x, c.z - s.z) + (truckOf(s.seat) >= 0 ? 0 : -10);
          if (l < d) { d = l; best = p; }
        }
        if (!best) break;
        this.helpers.set(best.id, { battery: c.id, until: w.tick + 40 * TICK_HZ });
      }
    }
    for (const id of this.helpers.keys()) if (!w.byId(id)?.brain) this.helpers.delete(id);
  }
}
