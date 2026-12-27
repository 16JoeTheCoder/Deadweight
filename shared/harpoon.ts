// The harpoon reel: the one at the bed gun fires the spear by hand, it bites one of the dead, a truck or a giant's leg, and the drum winds
// that in to a set length and drags it behind. The driver swings it into wrecks, posts and other dead; both sides pay by the speed between them.
import { Ev, LimbBit, allied } from './contracts.ts';
import type { Vehicle } from './fleet.ts';
import { ABOM_DEFS, ZKind, ZState, isAbom, type Zombie } from './horde.ts';
import { MOVER, newTrace } from './collide.ts';
import { clamp, wrapAngle } from './math.ts';
import { feel, haul, newLines, tie, untie, type Body, type Line, type LineSpec } from './rope.ts';
import { RING, Seat, T, TRUCK, TRUCK_SCALE, onTruck, push, speedOf } from './truck.ts';
import { DT, TICK_HZ } from './tuning.ts';
import { MOUNTS, Up, power } from './upgrades.ts';
import { Rig } from './workshop.ts';
import type { Player, World } from './world.ts';

/** Two mounts take a harpoon, so a truck has two spears at most. */
export const SPEARS = 2;
export const HARPOON = {
  /** Metres it reaches and flies a second; how forgiving it is; damage of the bite for each tier. */
  range: 32, speed: 80, near: 0.6, bite: 25,
  /** Metres it is dragged behind, plus its own size. */
  goal: 6.5,
  /** Ticks until the next shot after a miss, and after a catch has gone. */
  miss: 1.5 * TICK_HZ, gone: 3 * TICK_HZ,
  /** Metres a second between two bodies below which nothing breaks. */
  soft: 3,
  /** A heavy one digs in and heaves to one side: every so many ticks, for so many. */
  heave: 3.2 * TICK_HZ, heaving: 1.1 * TICK_HZ,
};
export const Spear = { READY: 0, FLYING: 1, HELD: 2, WINDING: 3 } as const;
export const Catch = { NONE: 0, ZED: 1, TRUCK: 2, GIANT: 3 } as const;
/** A better drum: holds more before it slips, and the line more before it snaps. */
const SPECS: readonly LineSpec[] = [1, 2, 3].map((t) => ({ spring: 24_000, damp: 1800, give: 13_000 + 4000 * t, breaks: 34_000 + 9000 * t, reel: 4 + 1.5 * t, wind: 45, longest: 34 }));
/** Kilograms by `ZKind`; how hard those that heave do it, metres a second squared. */
const MASS: readonly number[] = [75, 70, 420, 1100, 2200, 110, 130, 120, 45, 45], HEAVE: readonly number[] = [0, 0, 3, 6, 7.5, 0, 0, 0, 0, 0];
export const massOfDead = (kind: number): number => MASS[kind] ?? 75;
/** Half as wide as it is thrown about. */
const girth = (kind: number): number => (isAbom(kind) ? 0.55 * ABOM_DEFS[kind].scale : 0.42);

export interface Reel {
  phase: number; line: Line; what: number;
  /** Slot of a dead one and which life of it; or the number of a truck, and where on it the spear sits. */
  who: number; gen: number; lx: number; lz: number;
  /** The spear in the air: place and way; for a catch, where the hook is. */
  x: number; y: number; z: number; dx: number; dy: number; dz: number; flown: number; /** Ticks in the past its gunner saw the others. */ back: number;
  /** Tick from which it can fire again, since when it holds, when it last struck something, who fired it, and ticks the truck has been held up. */
  next: number; since: number; hit: number; by: number; stuck: number;
}
const newReel = (line: Line): Reel => ({ phase: Spear.READY, line, what: Catch.NONE, who: -1, gen: 0, lx: 0, lz: 0, x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 1, flown: 0, back: 0, next: 0, since: 0, hit: -99, by: -1, stuck: 0 });
/** How many spears are fitted. */
export function spears(kit: ArrayLike<number>): number { let n = 0; for (let m = 0; m < MOUNTS; m++) if ((kit[m] & 63) === Up.HARPOON) n++; return Math.min(SPEARS, n); }
/** The one at the bed gun has the spear in hand and not the gun: weapon 2, where the gun is weapon 1. Both machines ask this, so nobody fires a round too many. */
export const spearInHand = (kit: ArrayLike<number>, place: number, slot: number): boolean => place === Seat.GUNNER && slot === 1 && spears(kit) > 0;

const tr = newTrace(), end = { x: 0, y: 0, z: 0 }, leg = { x: 0, y: 0, z: 0 }, body: Body = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };

export class Harpoons {
  /** By truck, then by spear. */
  readonly reels: Reel[][] = [];
  private readonly lines: Line[][] = [];
  readonly ids: readonly number[]; private readonly w: World; private readonly ground: (x: number, z: number) => number;
  /** Trucks whose trigger is still down since the last shot. */
  private readonly held = new Set<number>();
  constructor(w: World, ids: readonly number[], ground: (x: number, z: number) => number) { this.w = w; this.ids = ids; this.ground = ground; }

  of(id: number): Reel[] {
    if (!this.reels[id]) { const lines = this.lines[id] = newLines(); this.reels[id] = [newReel(lines[0]), newReel(lines[1])]; }
    return this.reels[id];
  }
  shift(dx: number, dz: number): void { for (const id of this.ids) for (const r of this.of(id)) { r.x += dx; r.z += dz; } }
  reset(): void { for (const id of this.ids) { for (const r of this.of(id)) { r.phase = Spear.READY; r.what = Catch.NONE; r.next = 0; untie(r.line); } const v = this.w.fleet.list[id]; if (v) v.s[T.TOWX] = v.s[T.TOWZ] = 0; } }
  /** Whether this truck is on somebody's line: it must not be cleared away. */
  holds(id: number): boolean { for (const k of this.ids) for (const r of this.of(k)) if (r.phase === Spear.HELD && r.what === Catch.TRUCK && r.who === id) return true; return false; }

  // ---------------------------------------------------------------- firing and cutting

  /** The gunner's trigger, each tick with the spear in hand. */
  trigger(p: Player, v: Vehicle, down: boolean, yaw: number, pitch: number): void {
    if (!down) { this.held.delete(v.id); return; }
    if (this.held.has(v.id)) return;
    this.held.add(v.id);
    this.fire(v, p, yaw, pitch);
  }
  /** A free spear goes off from the gunner's eye along the look. */
  fire(v: Vehicle, p: Player, yaw: number, pitch: number): boolean {
    const { w } = this, n = spears(v.kit), all = this.of(v.id);
    for (let i = 0; i < n; i++) {
      const r = all[i];
      if (r.phase !== Spear.READY || w.tick < r.next) continue;
      const c = Math.cos(pitch), s = p.s;
      r.dx = Math.sin(yaw) * c; r.dy = -Math.sin(pitch); r.dz = Math.cos(yaw) * c;
      r.x = s.x + r.dx * 0.7; r.y = s.y + s.eye - 0.12 + r.dy * 0.7; r.z = s.z + r.dz * 0.7;
      r.phase = Spear.FLYING; r.flown = 0; r.back = p.brain ? 0 : w.rewind; r.by = p.id; r.what = Catch.NONE;
      w.event(Ev.RIG, p.id, v.id, Rig.SPEAR, i, r.x, r.y, r.z, yaw, pitch);
      w.noise(r.x, r.y, r.z, 45, p.id);
      return true;
    }
    return false;
  }
  /** Anybody aboard may cut it. */
  cut(v: Vehicle, by: number): boolean {
    let any = false;
    for (const r of this.of(v.id)) if (r.phase === Spear.HELD) { this.free(v, r, Rig.CUT, by); any = true; }
    return any;
  }
  private free(v: Vehicle, r: Reel, why: number, by = 255): void {
    const { w } = this;
    if (r.what === Catch.ZED) {
      const z = w.horde?.list[r.who];
      if (z?.live && z.gen === r.gen && z.state === ZState.ROPED) {
        // It rolls on a little and gets up.
        z.state = ZState.STAGGER; z.staggerT = 1.6; z.vx = clamp(z.vx, -9, 9); z.vz = clamp(z.vz, -9, 9); z.vy = 0; z.changed = w.tick;
      }
    } else if (r.what === Catch.GIANT && why === Rig.SNAP) w.horde?.boss?.hurt(140, r.by);
    untie(r.line);
    r.phase = Spear.WINDING; r.what = Catch.NONE; r.next = w.tick + HARPOON.gone; r.stuck = 0;
    w.event(Ev.RIG, by, v.id, why, 0, r.x, r.y, r.z, 0, 0);
  }

  // ---------------------------------------------------------------- each tick

  tick(): void {
    const { w } = this;
    for (const id of this.ids) {
      const v = w.fleet.list[id];
      if (!v) continue;
      const all = this.of(id), n = v.live && !v.s[T.DEAD] ? spears(v.kit) : 0;
      for (let i = 0; i < SPEARS; i++) {
        const r = all[i];
        if (i >= n) { if (r.phase === Spear.HELD) this.free(v, r, Rig.CUT); if (r.phase !== Spear.READY) r.phase = Spear.READY; continue; }
        if (r.phase === Spear.FLYING) this.fly(v, r);
        else if (r.phase === Spear.HELD) this.drag(v, r);
        else if (r.phase === Spear.WINDING && w.tick >= r.next) r.phase = Spear.READY;
      }
      if (n) this.bot(v, all, n);
      if (feel(v.s, this.lines[id])) v.moved = w.tick;
    }
  }

  private fly(v: Vehicle, r: Reel): void {
    const { w } = this, l = HARPOON.speed * DT, dx = r.dx * l, dy = r.dy * l, dz = r.dz * l, p = w.byId(r.by), { back } = r;
    w.col.skip = v.id;
    w.col.sweep(r.x, r.y, r.z, dx, dy, dz, 0, 0, tr);
    w.col.skip = -1;
    // Trucks are looked at below, box by box.
    let t = tr.t < 1 && !tr.stuck && tr.brush < MOVER ? tr.t : 9, what: number = Catch.NONE, z: Zombie | null = null;
    const h = w.horde;
    if (h) {
      const u = h.struck(r.x, r.y, r.z, dx, dy, dz, back);
      if (h.hitBoss && u < t) { t = u; what = Catch.GIANT; }
      else if (h.hitBody && u < t && !(h.hitBody.state === ZState.CLING)) { t = u; what = Catch.ZED; z = h.hitBody; }
      // A spear this long is hard to aim from a bumping bed: what it only just passes it takes as well.
      else if (u > 1) for (const o of h.list) {
        if (!o.live || o.state === ZState.CLING || o.state === ZState.ROPED) continue;
        const sc = ABOM_DEFS[o.kind]?.scale ?? 1, ox = o.x - r.x, oy = o.y + sc - r.y, oz = o.z - r.z, at = clamp((ox * dx + oy * dy + oz * dz) / (l * l), 0, 1);
        if (at < t && (ox - dx * at) ** 2 + (oz - dz * at) ** 2 < (HARPOON.near * sc) ** 2 && Math.abs(oy - dy * at) < sc) { t = at; what = Catch.ZED; z = o; }
      }
    }
    const u = w.fleet.struck(p, r.x, r.y, r.z, dx, dy, dz, back), o = w.fleet.struckBy;
    if (u < t && o.v && o.v !== v && !this.ids.includes(o.v.id)) { t = u; what = Catch.TRUCK; }
    const on = Math.min(1, t);
    r.x += dx * on; r.y += dy * on; r.z += dz * on; r.flown += l * on;
    if (t > 1) { if (r.flown > HARPOON.range) this.miss(v, r, 0); return; }
    if (what === Catch.NONE) { this.miss(v, r, 1); return; }
    const tier = Math.ceil(power(v.kit, Up.HARPOON)), spec = SPECS[clamp(tier, 1, 3) - 1];
    let goal = HARPOON.goal, b: Body = r as unknown as Body;
    r.what = what; r.who = -1;
    if (z) {
      const { x, y } = z, zz = z.z;
      r.who = z.slot; r.gen = z.gen;
      if (z.haulPart >= 0 || z.haulHead >= 0) { z.haulHead = -1; if (z.haulPart >= 0) { const q = w.parts[z.haulPart]; if (q?.live) { q.mode = 1; q.changed = w.tick; } z.haulPart = -1; } }
      w.horde!.hurtZombie(z, HARPOON.bite * tier * (isAbom(z.kind) ? 2 : 0.5), LimbBit.TORSO, r.by, false);
      if (!z.live) { r.x = x; r.y = y + 1; r.z = zz; this.miss(v, r, 0); return; }
      z.state = ZState.ROPED; z.asleep = false; z.pinTarget = -1; z.changed = w.tick; z.vy = 0;
      b = z; goal += girth(z.kind) * 2;
    } else if (what === Catch.TRUCK) {
      const prey = o.v!;
      r.who = prey.id; r.lx = clamp(o.lx, -0.9, 0.9); r.lz = o.lz;
      w.fleet.weakenBy(prey, 0.05 * tier); goal += 3; b = this.grip(prey, r);
    } else { goal = 14; body.x = r.x; body.y = r.y; body.z = r.z; body.vx = body.vy = body.vz = 0; b = body; }
    tie(r.line, spec, v.s, v.axes, RING.x, RING.y, RING.z, b, goal);
    r.phase = Spear.HELD; r.since = w.tick; r.hit = w.tick; r.stuck = 0;
    w.event(Ev.RIG, r.by < 0 ? 255 : r.by, v.id, Rig.HOOKED, what, r.x, r.y, r.z, 0, 0);
  }
  private miss(v: Vehicle, r: Reel, clang: number): void {
    r.phase = Spear.WINDING; r.what = Catch.NONE; r.next = this.w.tick + HARPOON.miss;
    if (clang) this.w.event(Ev.RIG, 255, v.id, Rig.MISS, 0, r.x, r.y, r.z, 0, 0);
  }
  /** The place on another truck where the spear sits, and how fast that goes. */
  private grip(o: Vehicle, r: Reel): Body {
    const s = o.s; onTruck(s, o.axes, r.lx, 0, r.lz, end);
    const x = end.x - s[T.X], y = end.y - s[T.Y], z = end.z - s[T.Z];
    body.x = end.x; body.y = end.y; body.z = end.z;
    body.vx = s[T.VX] + s[T.WY] * z - s[T.WZ] * y; body.vy = s[T.VY] + s[T.WZ] * x - s[T.WX] * z; body.vz = s[T.VZ] + s[T.WX] * y - s[T.WY] * x;
    return body;
  }

  private drag(v: Vehicle, r: Reel): void {
    const { w } = this, l = r.line;
    if (r.what === Catch.GIANT) {
      if (!w.horde?.boss?.at?.(leg)) { this.free(v, r, Rig.LOOSE); return; }
      body.x = r.x = leg.x; body.y = r.y = leg.y; body.z = r.z = leg.z; body.vx = body.vy = body.vz = 0;
      if (!haul(l, v.s, v.axes, body, Infinity)) this.free(v, r, Rig.SNAP);
      return;
    }
    if (r.what === Catch.TRUCK) {
      const o = w.fleet.list[r.who];
      if (!o?.live || this.ids.includes(o.id)) { this.free(v, r, Rig.LOOSE); return; }
      const b = this.grip(o, r), s = o.s;
      r.x = b.x; r.y = b.y; r.z = b.z;
      const x = b.x - s[T.X], y = b.y - s[T.Y], z = b.z - s[T.Z];
      if (!haul(l, v.s, v.axes, b, Infinity)) { this.free(v, r, Rig.SNAP); return; }
      // Shoved: an empty one rolls instead of standing on its handbrake.
      o.moved = o.touched = o.shoved = w.tick;
      const j = l.pull * DT;
      if (j > 0) push(s, x * 0.7, Math.min(0, y), z * 0.7, l.dx * j, 0, l.dz * j);
      this.mow(s[T.X], s[T.Y] - 0.4, s[T.Z], s[T.VX], s[T.VZ], 1.3 * TRUCK_SCALE, TRUCK.mass, r, -1);
      return;
    }
    const h = w.horde, z = h?.list[r.who];
    if (!h || !z || !z.live || z.gen !== r.gen) { this.free(v, r, Rig.LOOSE); return; }
    // Whatever stunned it a moment ago: on the line it goes where the line goes.
    if (z.state !== ZState.ROPED) z.changed = w.tick;
    z.state = ZState.ROPED;
    const { kind } = z, mass = massOfDead(kind), wide = girth(kind), big = isAbom(kind), pull = HEAVE[kind] ?? 0, beat = w.tick - r.since;
    if (!haul(l, v.s, v.axes, z, mass)) { r.x = z.x; r.y = z.y + 0.5; r.z = z.z; this.free(v, r, Rig.SNAP); return; }
    let rub = big ? 0.34 : 0.45;
    if (pull && beat % HARPOON.heave < HARPOON.heaving && beat > HARPOON.heaving) {
      const side = Math.floor(beat / HARPOON.heave) & 1 ? 1 : -1;
      z.vx += -l.dz * side * pull * DT; z.vz += l.dx * side * pull * DT; rub *= 1.5;
    }
    z.vy = 0;
    let sp = Math.sqrt(z.vx * z.vx + z.vz * z.vz);
    const keep = sp > 0 ? Math.max(0, 1 - (rub * 9.8 * DT) / sp) : 0;
    z.vx *= keep; z.vz *= keep; sp *= keep;
    // Head to the truck, on its front.
    if (l.pull > 0) { const d = wrapAngle(Math.atan2(l.dx, l.dz) - z.yaw); z.yaw = wrapAngle(z.yaw + clamp(d, -6 * DT, 6 * DT)); }
    // ---- what stands in its way
    let mx = z.vx * DT, mz = z.vz * DT;
    if (sp > 0.05) {
      w.col.skip = v.id;
      w.col.sweep(z.x, z.y + wide + 0.35, z.z, mx, 0, mz, wide, 0, tr);
      w.col.skip = -1;
      if (tr.t < 1 && !tr.stuck && Math.abs(tr.ny) < 0.6) {
        const o = tr.brush >= MOVER ? w.fleet.list[(tr.brush - MOVER) >> 8] : undefined, nx = tr.nx, nz = tr.nz;
        const into = -((z.vx - (o ? o.s[T.VX] : 0)) * nx + (z.vz - (o ? o.s[T.VZ] : 0)) * nz);
        mx *= tr.t; mz *= tr.t;
        if (into > 0) {
          z.vx += nx * into * 1.2; z.vz += nz * into * 1.2;
          if (o) {
            const j = Math.min(12_000, into * ((mass * TRUCK.mass) / (mass + TRUCK.mass)));
            push(o.s, z.x - o.s[T.X], 0, z.z - o.s[T.Z], -nx * j, 0, -nz * j); o.touched = o.moved = w.tick;
            if (into > HARPOON.soft && !this.ids.includes(o.id)) w.fleet.weakenBy(o, (j * into) / 260_000);
          }
          this.smack(z, r, into, 1);
          if (!z.live) return;
        }
      }
    }
    z.x += mx; z.z += mz;
    this.offTruck(v, z, r, wide);
    if (!z.live) return;
    z.y = this.ground(z.x, z.z);
    // The road takes its share.
    if (w.tick % 30 === r.who % 30 && sp > 4) { h.hurtZombie(z, sp * (big ? 0.45 : 0.07), LimbBit.TORSO, r.by, false); if (!z.live) return; }
    if (sp > HARPOON.soft) { const lost = this.mow(z.x, z.y, z.z, z.vx, z.vz, wide, mass, r, z.slot); if (lost > 0) { const k = Math.max(0.3, 1 - lost / mass); z.vx *= k; z.vz *= k; } }
    r.x = z.x; r.y = z.y + wide * 0.8; r.z = z.z;
    z.changed = w.tick;
  }
  /** A blow for what is dragged, `share` of it its own. */
  private smack(z: Zombie, r: Reel, speed: number, share: number): void {
    const { w } = this;
    if (speed <= HARPOON.soft || w.tick - r.hit < 8) return;
    r.hit = w.tick;
    w.event(Ev.RIG, 255, r.by < 0 ? 255 : r.by, Rig.SMACK, Math.min(40, speed), z.x, z.y + 0.6, z.z, 0, 0);
    w.noise(z.x, z.y, z.z, 35, r.by);
    w.horde!.blow(Math.atan2(z.vx, z.vz), Math.min(12, speed * 0.6));
    w.horde!.hurtZombie(z, (speed - HARPOON.soft) ** 2 * (isAbom(z.kind) ? 1.7 : 0.9) * share, LimbBit.TORSO, r.by, false);
  }
  /** Whoever a dragged body meets goes down, and it feels each of them. Kilograms it ran into. */
  private mow(x: number, y: number, z0: number, vx: number, vz: number, wide: number, mass: number, r: Reel, own: number): number {
    const { w } = this, h = w.horde, speed = Math.sqrt(vx * vx + vz * vz);
    let met = 0;
    if (speed < HARPOON.soft) return 0;
    if (h) for (const o of h.list) {
      if (!o.live || o.slot === own || o.state === ZState.CLING || o.state === ZState.ROPED || Math.abs(o.y - y) > 2) continue;
      const near = wide + girth(o.kind) + 0.15;
      if ((o.x - x) ** 2 + (o.z - z0) ** 2 > near * near) continue;
      const rel = Math.hypot(vx - o.vx, vz - o.vz), theirs = massOfDead(o.kind);
      // Still reeling from the last one of these.
      if (rel < HARPOON.soft || (o.state === ZState.STAGGER && o.staggerT > 1)) continue;
      const dmg = Math.min(600, (rel - 1) ** 2 * 1.5);
      met += theirs;
      h.blow(Math.atan2(vx, vz), Math.min(14, rel * 0.7));
      h.hurtZombie(o, (dmg * mass * 1.6) / (mass + theirs), LimbBit.TORSO, r.by, false);
      if (o.live) { o.state = ZState.STAGGER; o.staggerT = 1.6; o.asleep = false; o.vx = vx * (mass / (mass + theirs)); o.vz = vz * (mass / (mass + theirs)); o.changed = w.tick; }
      const me = own >= 0 ? h.list[own] : null;
      if (me?.live) this.smack(me, r, rel, theirs / (mass + theirs));
    }
    for (const p of w.players) {
      const s = p.s;
      if (!s.alive || s.seat || allied(p.team, 0) || Math.abs(s.y - y) > 2 || (s.x - x) ** 2 + (s.z - z0) ** 2 > (wide + 0.5) ** 2) continue;
      w.damage(p, r.by, LimbBit.TORSO, Math.min(200, (speed - 1) ** 2 * 0.8), s.x, s.y + 0.8, s.z, vx / speed, 0.3, vz / speed, 6);
      met += 40;
    }
    return met * 0.5;
  }
  /** The truck itself is in the way as well: past its flank, or against the tailgate. */
  private offTruck(v: Vehicle, z: Zombie, r: Reel, wide: number): void {
    const { s, axes: a } = v, dx = z.x - s[T.X], dz = z.z - s[T.Z], lx = dx * a[0] + dz * a[2], lz = dx * a[6] + dz * a[8];
    const ox = 0.95 * TRUCK_SCALE + wide - Math.abs(lx), rear = -2.85 * TRUCK_SCALE - wide, oz = lz > 0 ? 2.3 * TRUCK_SCALE + wide - lz : lz - rear;
    if (ox <= 0 || oz <= 0 || Math.abs(z.y - s[T.Y]) > 2.5) return;
    const tail = lz < 0 && oz < ox, nx = tail ? -a[6] : a[0] * (lx < 0 ? -1 : 1), nz = tail ? -a[8] : a[2] * (lx < 0 ? -1 : 1), out = Math.min(0.4, tail ? oz : ox);
    const into = (s[T.VX] - z.vx) * nx + (s[T.VZ] - z.vz) * nz, ahead = !tail && lz > 1.6 * TRUCK_SCALE ? Math.hypot(s[T.VX] - z.vx, s[T.VZ] - z.vz) : 0;
    z.x += nx * out; z.z += nz * out;
    if (into > 0) { z.vx += nx * into; z.vz += nz * into; }
    this.smack(z, r, Math.max(into, ahead * 0.8), 1);
  }

  // ---------------------------------------------------------------- a bot at the gun

  /** It takes a fused one or a raider when the shot is clear and the truck can bear it, and lets go before the truck suffers. */
  private bot(v: Vehicle, all: Reel[], n: number): void {
    const { w } = this, { s } = v, p = w.byId(v.seats[Seat.GUNNER]), fast = Math.abs(speedOf(s));
    let holding = false;
    for (let i = 0; i < n; i++) {
      const r = all[i];
      if (r.phase !== Spear.HELD) continue;
      holding = true;
      const long = w.tick - r.since;
      // Held up with the foot down, on its side, or long enough: off. Without a person at the gun nobody else would do it.
      r.stuck = s[T.GAS] > 0.35 && fast < 4 ? r.stuck + 1 : Math.max(0, r.stuck - 2);
      if (p && !p.brain) continue;
      if (r.stuck > 75 || v.axes[4] < 0.8 || long > (r.what === Catch.GIANT ? 4 : 16) * TICK_HZ || (fast < 1 && long > 5 * TICK_HZ)) this.free(v, r, Rig.CUT, p?.id ?? 255);
    }
    if (holding || !p?.brain || !p.s.alive || (w.tick + v.id * 7) % 24 || fast > 24) return;
    let tx = 0, ty = 0, tz = 0, best = 26;
    if (w.horde) for (const z of w.horde.list) {
      if (!z.live || !isAbom(z.kind) || z.state === ZState.CHARGE) continue;
      // The biggest only at a crawl: at speed it would only cost the line.
      if (fast > (z.kind === ZKind.YOKE ? 22 : z.kind === ZKind.TRAWLER ? 14 : 8)) continue;
      const d = Math.hypot(z.x - s[T.X], z.z - s[T.Z]);
      if (d < 5 || d >= best) continue;
      best = d; tx = z.x + z.vx * d / HARPOON.speed; ty = z.y + ABOM_DEFS[z.kind].scale; tz = z.z + z.vz * d / HARPOON.speed;
    }
    for (const o of w.fleet.list) {
      if (!o.live || this.ids.includes(o.id) || o.seats[0] < 0 || fast < 6) continue;
      const dx = o.s[T.X] - s[T.X], dz = o.s[T.Z] - s[T.Z], d = Math.hypot(dx, dz);
      // Only one behind or beside: the line would do nothing to one ahead.
      if (d < 7 || d >= best || dx * v.axes[6] + dz * v.axes[8] > 2) continue;
      best = d; tx = o.s[T.X] + o.s[T.VX] * d / HARPOON.speed; ty = o.s[T.Y]; tz = o.s[T.Z] + o.s[T.VZ] * d / HARPOON.speed;
    }
    if (best >= 26) return;
    const ex = p.s.x, ey = p.s.y + p.s.eye, ez = p.s.z;
    w.col.skip = v.id;
    const k = 1 - 3.6 / best, open = w.col.clear(ex, ey, ez, ex + (tx - ex) * k, ey + (ty - ey) * k, ez + (tz - ez) * k);
    w.col.skip = -1;
    if (open) this.fire(v, p, Math.atan2(tx - ex, tz - ez), -Math.atan2(ty - ey, Math.hypot(tx - ex, tz - ez)));
  }
}
