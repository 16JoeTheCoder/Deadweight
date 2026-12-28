// The body as an arsenal: heads that outlive it, heads and friends carried about, limbs lent, an arm left behind to shoot.
import {
  Btn, Ev, Kit, LOW_POWER, LimbBit, Move, Op, PARENT_LIMB, PartMode, SENTRY_OUT, Upgrade, Use, allied, bitIndex, machine, originOf, setOrigin, upgradeOn, useOf, type Cmd,
} from './contracts.ts';
import { newAim, solveAim } from './aim.ts';
import { nextSeed, segSeg } from './math.ts';
import { ammoOf, isDown } from './player.ts';
import { newSocket, socket } from './poses.ts';
import { COMBAT, DT, GEAR, HEAD, SENTRY, TICK_HZ, USE } from './tuning.ts';
import { SPEAKER } from './junk.ts';
import type { Part, Player, World } from './world.ts';

/** (See pods.ts.) */
const POD = 63;

const aim = newAim(), at = newSocket(), near = { t: 0 };
const LIMBS = [LimbBit.LEG_L, LimbBit.LEG_R, LimbBit.ARM_R, LimbBit.ARM_L] as const;
const far = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const legless = (p: Player) => (p.s.mask & (LimbBit.LEG_L | LimbBit.LEG_R)) === 0;
/** A head on its own, wherever it is. */
export const isHead = (p: Player): boolean => p.s.move === Move.HEAD || ((p.s.move === Move.CARRIED || p.s.move === Move.SEAT) && p.s.mask === LimbBit.HEAD);
/** Up and able to do something for others. */
export const standing = (p: Player): boolean => p.s.alive === 1 && !isHead(p) && p.s.move !== Move.CARRIED && !(machine(p.team) && (isDown(p.s) || !(p.s.mask & LimbBit.HEAD)));
const carrierOf = (p: Player): number => (p.s.on > 0 && p.s.on < 256 ? (p.s.on & 63) - 1 : -1);

/** What the interact key says for a power core at your feet, a crate of parts, and for pouring battery into a friend's next ultimate (`Use.WAKE`, with a limb). */
const CORE = useOf(Use.TAKE, 1), CRATE = useOf(Use.TAKE, 2), FEED = Use.WAKE + 100;
const isFeed = (use: number): boolean => use > 0 && (use & 15) === Use.WAKE && use >> 10 === 1;

export class Arsenal {
  private readonly w: World;
  /** Parts that bullets can hit: heads out scouting and planted arms. */
  readonly targets: Part[] = [];
  constructor(w: World) { this.w = w; }

  // ---------------------------------------------------------------- heads

  /** The part that is this player's own head, out on its own. */
  headOf(p: Player): Part | null {
    if (p.s.mask & LimbBit.HEAD) return null;
    for (const q of this.w.parts) if (q.live && q.bit === LimbBit.HEAD && q.origin === p.id) return q;
    return null;
  }

  /** The body is finished and the head is not: it carries on by itself. False when there is no head left to do so. */
  pop(p: Player, by: number, vx = 0, vy = 3, vz = 0): boolean {
    const { w } = this, s = p.s, out = this.headOf(p);
    if (!machine(p.team) || !s.alive || isHead(p) || (!out && (!(s.mask & LimbBit.HEAD) || p.integrity[0] <= 0))) return false;
    this.letGo(p);
    this.release(p);
    w.fleet.leave(p, true);
    w.event(Ev.POP, p.id, by, s.mask & ~LimbBit.HEAD, 0, s.x, s.y, s.z, s.yaw, 0);
    if (out) { p.integrity[0] = out.hp; s.x = out.x; s.y = out.y - HEAD.height / 2; s.z = out.z; s.vx = out.vx; s.vy = out.vy; s.vz = out.vz; out.live = false; out.changed = w.tick; }
    else {
      s.y += Math.max(0.1, s.height - 0.35);
      s.vx = s.vx * 0.5 + vx; s.vy = vy; s.vz = s.vz * 0.5 + vz;
    }
    p.integrity[0] = Math.min(p.integrity[0], HEAD.strength);
    s.mask = LimbBit.HEAD; s.foreign = s.from0 = s.from1 = 0;
    s.move = Move.HEAD; s.height = HEAD.height; s.eye = HEAD.eye;
    s.grounded = s.crouched = s.stun = s.rope = s.cover = s.cgt = s.peek = s.lean = s.reloadT = s.act = s.ads = s.sprintT = s.switchT = 0;
    s.gear &= Upgrade.OPTICS;
    s.recalling = 0; s.magHeld = -1; s.fluid = 1; s.power = 100; s.respawnT = 0; s.on = 0; s.load = 0; s.useT = 0;
    p.using = 0;
    w.wounds(p);
    return true;
  }

  /** Put a head on a body: its owner is back, at half strength. */
  plug(p: Player, x: number, y: number, z: number, yaw: number): void {
    const { w } = this;
    w.fresh(p, x, y, z, yaw);
    for (let i = 0; i < p.integrity.length; i++) p.integrity[i] *= 0.5;
    w.wounds(p);
    w.event(Ev.SPAWN, p.id, 0, 0, 0.5, x, y, z, yaw, 0);
    w.event(Ev.REPAIR, p.id, 0, 0, 0, x, y, z, 0, 0);
  }

  /** Bowl your own head ahead and look out of it. The body waits, blind and still. */
  throwHead(p: Player): void {
    const { w } = this, s = p.s;
    if (!machine(p.team) || !standing(p) || !(s.mask & LimbBit.HEAD)) return;
    const cp = Math.cos(s.pitch), q = w.detach(p, LimbBit.HEAD, 1);
    if (!q) return;
    q.mode = PartMode.THROWN; q.hp = Math.min(q.hp, HEAD.strength);
    q.vx = s.vx + Math.sin(s.yaw) * cp * HEAD.thrown; q.vy = 3 - Math.sin(s.pitch) * HEAD.thrown; q.vz = s.vz + Math.cos(s.yaw) * cp * HEAD.thrown;
  }

  // ---------------------------------------------------------------- carrying

  cargo(p: Player): Player[] { return this.w.players.filter((o) => o.s.move === Move.CARRIED && carrierOf(o) === p.id); }
  lift(p: Player, o: Player): boolean {
    const mine = this.cargo(p), head = isHead(o);
    if (o.s.on || o === p) return false;
    let slot = 0;
    if (head) { const used = new Set(mine.filter(isHead).map((q) => q.s.on >> 6)); while (used.has(slot)) slot++; if (slot >= USE.heads) return false; }
    else { if (mine.some((q) => !isHead(q))) return false; this.letGo(o); }
    o.s.on = (p.id + 1) | (slot << 6);
    o.s.move = Move.CARRIED; o.s.rope = 0; o.s.vx = o.s.vy = o.s.vz = 0;
    this.w.event(Ev.CARRY, p.id, o.id, head ? 1 : 0, 1, o.s.x, o.s.y, o.s.z, 0, 0);
    return true;
  }
  /** No longer carried, or no longer looking through a camera. */
  private release(o: Player): void {
    const s = o.s, c = carrierOf(o), p = c >= 0 ? this.w.byId(c) : undefined;
    s.on = 0;
    if (s.move !== Move.CARRIED) return;
    const head = s.mask === LimbBit.HEAD;
    s.move = head ? Move.HEAD : Move.AIR; s.grounded = 0;
    // Set down where the carrier stands: the one place sure to be free.
    if (p) { s.x = p.s.x; s.z = p.s.z; s.y = p.s.y + (head ? 0.4 : 0.02); s.vx = p.s.vx * 0.3; s.vz = p.s.vz * 0.3; }
    this.w.event(Ev.CARRY, Math.max(0, c), o.id, head ? 1 : 0, 0, s.x, s.y, s.z, 0, 0);
  }
  setDown(o: Player): void { this.release(o); }
  /** Put down everything: the hands are gone, or needed. */
  letGo(p: Player): void { if (p.s.haul) this.w.batteries?.letGo(p); this.w.workshop?.letGo(p); this.w.looseParts.letGo(p); for (const o of this.cargo(p)) this.release(o); }

  // ---------------------------------------------------------------- limbs

  private lendable(from: Player, to: Player): number {
    if (!machine(to.team) || !machine(from.team)) return 0;
    for (const bit of LIMBS) if (!(to.s.mask & bit) && from.s.mask & bit) return bit;
    return 0;
  }
  lend(from: Player, to: Player, bit: number): boolean {
    const { w } = this, k = bitIndex(bit);
    if (!(from.s.mask & bit) || to.s.mask & bit || !machine(to.team) || !machine(from.team)) return false;
    for (const child in PARENT_LIMB) if (PARENT_LIMB[child] === bit) w.sever(from, Number(child));
    const origin = originOf(from.s, k, from.id);
    const up = from.s.gear & upgradeOn(bit); from.s.gear &= ~up; to.s.gear |= up;
    from.s.mask &= ~bit; setOrigin(from.s, k, from.id, from.id);
    to.s.mask |= bit; setOrigin(to.s, k, origin, to.id);
    to.integrity[k] = from.integrity[k];
    w.wounds(from); w.wounds(to);
    w.event(Ev.LEND, to.id, from.id, bit, 0, to.s.x, to.s.y + 1, to.s.z, 0, 0);
    return true;
  }
  /** Take off a borrowed limb, so its owner can call it back. */
  private giveBack(p: Player): boolean {
    for (const bit of LIMBS) if (p.s.mask & p.s.foreign & bit) { this.w.detach(p, bit, 1); return true; }
    return false;
  }

  // ---------------------------------------------------------------- the arm that stays behind

  sentryOf(p: Player): Part | null { for (const q of this.w.parts) if (q.live && q.mode === PartMode.SENTRY && q.origin === p.id) return q; return null; }
  plant(p: Player): void {
    const { w } = this, s = p.s;
    if (!machine(p.team) || !standing(p) || !s.grounded || !(s.mask & LimbBit.ARM_R) || this.sentryOf(p)) return;
    const ammo = ammoOf(s);
    if (ammo <= 0) return;
    let x = s.x + Math.sin(s.yaw) * 0.55, z = s.z + Math.cos(s.yaw) * 0.55;
    if (!w.col.clear(s.x, s.y + 0.6, s.z, x, s.y + 0.6, z)) { x = s.x; z = s.z; }
    const q = w.detach(p, LimbBit.ARM_R, 1);
    if (!q) return;
    q.mode = PartMode.SENTRY; q.x = x; q.z = z; q.y = w.floor(x, s.y + 0.6, z) + SENTRY.height;
    q.vx = q.vy = q.vz = 0; q.yaw = s.yaw; q.pitch = 0; q.aimYaw = s.yaw; q.aimPitch = 0; q.weapon = s.weapon; q.ammo = ammo; q.wait = SENTRY.unfold; q.hp = Math.max(q.hp, SENTRY.strength); q.seen = -1;
    if (s.weapon === 0) s.ammo0 = 0; else if (s.weapon === 1) s.ammo1 = 0; else s.ammo2 = 0;
  }
  private guard(q: Part): void {
    const { w } = this, p = w.byId(q.origin);
    if (!p) { q.live = false; q.changed = w.tick; return; }
    q.wait -= DT;
    if (q.ammo <= 0) return;
    if ((w.tick + q.id) % 8 === 0) {
      let best = SENTRY.range;
      q.seen = -1;
      for (const o of w.players) {
        if (!o.s.alive || allied(o.team, p.team)) continue;
        const dx = o.s.x - q.x, dz = o.s.z - q.z, d = Math.hypot(dx, dz);
        if (d >= best || (dx * Math.sin(q.yaw) + dz * Math.cos(q.yaw)) / (d || 1) < Math.cos(SENTRY.arc) || !w.col.clear(q.x, q.y, q.z, o.s.x, o.s.y + o.s.height * 0.6, o.s.z)) continue;
        best = d; q.seen = o.id;
      }
    }
    const o = q.seen >= 0 ? w.byId(q.seen) : undefined;
    if (!o || !o.s.alive) return;
    const dx = o.s.x - q.x, dz = o.s.z - q.z, t = w.tick * DT + q.id;
    const yaw = Math.atan2(dx, dz) + Math.sin(t * 2.1) * SENTRY.wobble, pitch = -Math.atan2(o.s.y + o.s.height * 0.6 - q.y, Math.hypot(dx, dz)) + Math.sin(t * 3.3) * SENTRY.wobble * 0.6;
    const turn = Math.atan2(Math.sin(yaw - q.aimYaw), Math.cos(yaw - q.aimYaw)), step = SENTRY.turn * DT;
    q.aimYaw += Math.max(-step, Math.min(step, turn)); q.aimPitch += Math.max(-step, Math.min(step, pitch - q.aimPitch));
    if (w.tick % 4 === 0) q.changed = w.tick;
    if (q.wait > 0 || Math.abs(turn) > 0.08) return;
    const g = p.guns[q.weapon], seed = q.seed = nextSeed(q.seed || q.id * 977 + 3);
    q.wait = Math.max(SENTRY.pause, g.interval * 1.4); q.ammo--;
    w.event(Ev.SHOT, p.id, q.weapon, seed, SENTRY.spread, q.x, q.y, q.z, q.aimYaw, q.aimPitch);
    const cp = Math.cos(q.aimPitch);
    w.noise(q.x, q.y, q.z, w.heard(g.noise), p.id, Math.sin(q.aimYaw) * cp, -Math.sin(q.aimPitch), Math.cos(q.aimYaw) * cp);
    w.bullets.shoot(p.id, q.weapon, g, seed, q.x, q.y, q.z, q.aimYaw, q.aimPitch, SENTRY.spread);
  }
  /** Shot at, or trodden on. */
  hurt(q: Part, by: number, amount: number, x: number, y: number, z: number, yaw: number): void {
    const { w } = this, p = w.byId(q.origin);
    q.hp -= amount;
    w.event(Ev.HIT, 255, by, q.bit, q.hp <= 0 ? 1 : 0, x, y, z, yaw, 0);
    if (q.hp > 0) return;
    q.mode = PartMode.LOOSE; q.vy = 2; q.by = -1; q.changed = w.tick;
    if (q.bit === LimbBit.HEAD && p) w.kill(p, by);
  }
  /** Bullet step against heads and sentries: how far along, or 9. */
  struck(team: number, x: number, y: number, z: number, dx: number, dy: number, dz: number): { q: Part; t: number } | null {
    let found: { q: Part; t: number } | null = null;
    for (const q of this.targets) {
      const p = this.w.byId(q.origin);
      if (!q.live || !p || allied(p.team, team)) continue;
      const r = q.bit === LimbBit.HEAD ? 0.16 : 0.2, low = q.bit === LimbBit.HEAD ? 0 : SENTRY.height * 0.8;
      if (segSeg(x, y, z, dx, dy, dz, q.x, q.y - low, q.z, q.x, q.y + 0.01, q.z, near) < r * r && (!found || near.t < found.t)) found = { q, t: near.t };
    }
    return found;
  }

  // ---------------------------------------------------------------- pointing things out

  mark(p: Player, o: Player): void {
    o.marked = this.w.tick; o.markedBy = p.team;
    this.w.workshop?.pointed(o.s.x, o.s.y + o.s.height, o.s.z);
    this.w.event(Ev.MARK, p.id, o.id, 1, 0, o.s.x, o.s.y + o.s.height, o.s.z, 0, 0);
  }
  private ping(p: Player): void {
    const { w } = this, s = p.s;
    if (w.tick - p.pinged < TICK_HZ * 0.4) return;
    p.pinged = w.tick;
    const eye = this.eyeOf(p);
    const x = s.x, y = s.y, z = s.z, e = s.eye;
    s.x = eye.x; s.y = eye.y - e; s.z = eye.z;
    solveAim(s, s.yaw, s.pitch, w.col, w.lookFrom(p), aim);
    s.x = x; s.y = y; s.z = z;
    const o = aim.who >= 0 ? w.byId(aim.who) : undefined;
    if (o && !allied(o.team, p.team)) this.mark(p, o);
    else { w.workshop?.pointed(aim.x, aim.y, aim.z); w.event(Ev.MARK, p.id, 255, 0, 0, aim.x, aim.y, aim.z, 0, 0); }
  }
  /** Where this player is looking from: their eyes, their head across the yard, or a camera on a wall. */
  private readonly view = { x: 0, y: 0, z: 0 };
  eyeOf(p: Player): { x: number; y: number; z: number } {
    const { view } = this, s = p.s, cam = s.on >= 256 ? this.w.level.cameras?.[s.on - 256] : undefined, q = cam ?? this.headOf(p);
    if (q) { view.x = q.x; view.y = q.y + (cam ? 0 : 0.1); view.z = q.z; } else { view.x = s.x; view.y = s.y + s.eye; view.z = s.z; }
    return view;
  }
  /** Heads have nothing to do but look: whatever they see, everyone knows. */
  private watch(p: Player): void {
    const { w } = this, e = this.eyeOf(p), fx = Math.sin(p.cmd.yaw || p.s.yaw), fz = Math.cos(p.cmd.yaw || p.s.yaw);
    for (const o of w.players) {
      if (!o.s.alive || allied(o.team, p.team) || (o.markedBy === p.team && w.tick - o.marked < TICK_HZ * 1.5)) continue;
      const dx = o.s.x - e.x, dz = o.s.z - e.z, d = Math.hypot(dx, dz) || 1;
      if (d < HEAD.sight && (dx * fx + dz * fz) / d > 0.6 && w.col.clear(e.x, e.y, e.z, o.s.x, o.s.y + o.s.height * 0.8, o.s.z)) { this.mark(p, o); return; }
    }
  }

  // ---------------------------------------------------------------- the interact key

  /** What holding interact would do right now. */
  offer(p: Player): number {
    const { w } = this, s = p.s;
    if (!s.alive || s.move === Move.CARRIED) return 0;
    const station = w.atLocker(p) || w.atChassis(p);
    if (s.move === Move.HEAD) {
      if (s.on >= 256) return useOf(Use.LEAVE, 0);
      if (station) return useOf(Use.PLUG, p.id);
      const cams = w.level.cameras ?? [];
      let best = HEAD.radio, pick = -1;
      cams.forEach((c, i) => { const d = far(c, s); if (d < best && (w.extra?.works(i) ?? true)) { best = d; pick = i; } });
      return pick < 0 ? 0 : useOf(Use.CAMERA, pick);
    }
    if (!standing(p)) return 0;
    const load = this.cargo(p), core = w.ultimates?.coreBy(p);
    if (core) return useOf(Use.TAKE, 1);
    if (w.workshop?.held(p)) return useOf(Use.DROP, 0);
    if (w.workshop?.near(p)) return CRATE;
    if (station) { const h = load.find(isHead); if (h) return useOf(Use.PLUG, h.id); }
    let found = 0, best = 9;
    for (const o of w.players) {
      if (o === p || !o.s.alive || !allied(o.team, p.team) || o.s.on) continue;
      const dx = o.s.x - s.x, dz = o.s.z - s.z, d = Math.hypot(dx, dz);
      if (d > USE.reach || Math.abs(o.s.y - s.y) > 1.6 || (d > 0.7 && (dx * Math.sin(s.yaw) + dz * Math.cos(s.yaw)) / d < 0.35) || d >= best) continue;
      const lent = machine(o.team) ? this.lendable(p, o) : 0, head = o.s.move === Move.HEAD;
      const can = head ? (load.filter(isHead).length < USE.heads ? Use.HEAD : 0) : !machine(o.team) ? 0 : isDown(o.s) ? Use.WAKE : lent ? Use.LEND : legless(o) && load.every(isHead) ? Use.BODY : w.ultimates && s.power > LOW_POWER + 5 && o.s.powerId > 0 && o.s.powerFeed < 0.49 ? FEED : 0;
      if (can) { best = d; found = can === FEED ? useOf(Use.WAKE, o.id, 1) : useOf(can, o.id, can === Use.LEND ? bitIndex(lent) : 0); }
    }
    const more = found ? 0 : w.extra?.offer(p) ?? 0;
    if (more) return useOf(Use.TAKE - 1 + more, 0);
    return found || (load.length ? useOf(Use.DROP, 0) : 0);
  }

  private perform(p: Player, use: number): void {
    const { w } = this, kind = use & 15, id = (use >> 4) & 63, o = w.byId(id);
    switch (kind) {
      case Use.HEAD: case Use.BODY: if (o) this.lift(p, o); break;
      case Use.DROP: {
        if (w.workshop?.held(p)) { w.workshop.letGo(p); break; }
        // A friend goes flying; the last one picked up first.
        const o = w.pods ? this.cargo(p).pop() : undefined;
        if (!o) { this.letGo(p); break; }
        this.release(o); w.pods!.throwOff(p, o);
        break;
      }
      case Use.TAKE: if (use === CORE) { w.ultimates?.takeCore(p); break; } if (use === CRATE) { w.workshop?.take(p); break; } w.extra?.use(p, 1); break;
      case Use.THROW: case Use.DRESS: w.extra?.use(p, kind - Use.TAKE + 1); break;
      case Use.LEND: if (o) this.lend(p, o, 1 << (use >> 10)); break;
      case Use.CAMERA: p.s.on = 256 + id; break;
      case Use.LEAVE: p.s.on = 0; break;
      case Use.PLUG: if (o && isHead(o)) this.plug(o, p.s.x, p.s.y + 0.02, p.s.z, p.s.yaw); break;
      case Use.WAKE: if (o) {
        // A cable between two batteries: what one has, both share.
        const share = Math.max(12, (p.s.power + Math.max(0, o.s.power)) / 2);
        p.s.power = Math.min(p.s.power, share); o.s.power = share;
        o.s.fluid = Math.max(o.s.fluid, 0.45); o.s.respawnT = 0;
        w.event(Ev.WAKE, o.id, p.id, 0, 0, o.s.x, o.s.y + 1, o.s.z, 0, 0);
      }
    }
  }

  /** Follow the interact key for one player, after their own step. */
  use(p: Player, cmd: Cmd): void {
    const { w } = this, s = p.s, held = (cmd.buttons & Btn.USE) !== 0;
    if (cmd.op) this.request(p, cmd.op);
    if (s.gear & Kit.HUNTER) { if (held) w.foes.grab(p); return; }
    if (w.batteries?.use(p, held)) return;
    if ((!p.brain || w.looseParts.active(p)) && w.looseParts.use(p, held)) return;
    if (w.fleet.use(p, held)) return;
    if (p.using > 1 << 19) p.using = 0;
    if (p.using === 0) {
      if (!held) { if (!p.brain && (w.tick + p.id) % 6 === 0) s.offer = this.offer(p); s.useT = 0; return; }
      p.using = this.offer(p) || -1;
      s.offer = Math.max(0, p.using);
      const kind = p.using & 15;
      if (p.using > 0 && kind !== Use.WAKE && kind !== Use.PLUG && p.using !== CORE) { this.perform(p, p.using); p.using = -1; s.offer = 0; }
      return;
    }
    if (!held) {
      // A tap on somebody shut down picks them up instead.
      if (p.using > 0 && (p.using & 15) === Use.WAKE && !isFeed(p.using) && s.useT * USE.time < 0.3) { const o = w.byId((p.using >> 4) & 63); if (o && isDown(o.s)) this.lift(p, o); }
      p.using = 0; s.useT = 0;
      return;
    }
    if (p.using < 0) return;
    if (w.tick % 6 === 0 && this.offer(p) !== p.using) { p.using = -1; s.useT = 0; s.offer = 0; return; }
    // Feeding goes on for as long as the key is held and there is something to give.
    if (isFeed(p.using)) { const o = w.byId((p.using >> 4) & 63); if (!o || !w.ultimates?.feed(p, o, 24 * DT)) { p.using = -1; s.offer = 0; } s.useT = o ? Math.fround(o.s.powerFeed * 2) : 0; return; }
    s.useT = Math.fround(Math.min(1, s.useT + DT / (p.using === CORE ? 0.5 : USE.time)));
    if (s.useT >= 1) { this.perform(p, p.using); p.using = -1; s.useT = 0; s.offer = 0; }
  }
  private request(p: Player, op: number): void {
    const { w } = this;
    if (!p.s.alive) return;
    if (op === Op.PING) { if (p.s.haul && w.batteries?.call(p)) return; this.ping(p); if (p.s.junk & SPEAKER) w.pods?.honk(p); }
    else if (op === Op.THROW_HEAD) this.throwHead(p);
    else if (op === Op.SENTRY) this.plant(p);
    else if (op >= Op.EMOTE_1 && op <= Op.EMOTE_4) this.w.event(Ev.EMOTE, p.id, 0, op - Op.EMOTE_1 + 1, 0, p.s.x, p.s.y + 1.4, p.s.z, 0, 0);
    else if (op === Op.DROP) { if (!this.giveBack(p)) this.letGo(p); }
    else if (op === Op.GIVE_UP && w.pods && isHead(p)) { if (p.s.seat) w.pods.rebuild(p, false); }
    else if (op === Op.GIVE_UP && isHead(p)) { this.release(p); this.w.kill(p, p.id); }
    else if (op >= Op.LEND_ARM_L && op <= Op.LEND_LEG_R) {
      const bit = [LimbBit.ARM_L, LimbBit.ARM_R, LimbBit.LEG_L, LimbBit.LEG_R][op - Op.LEND_ARM_L];
      const o = this.w.players.find((q) => q !== p && q.s.alive && allied(q.team, p.team) && standing(q) && !(q.s.mask & bit) && far(q.s, p.s) < USE.reach);
      if (o) this.lend(p, o, bit);
    }
  }

  /** Once a tick, after everyone has moved. */
  step(): void {
    const { w } = this;
    this.targets.length = 0;
    for (const q of w.parts) if (q.live) {
      if (q.mode === PartMode.SENTRY) { this.guard(q); this.targets.push(q); }
      else if (q.bit === LimbBit.HEAD && w.byId(q.origin)?.s.alive) this.targets.push(q);
    }
    for (const p of w.players) {
      const s = p.s;
      if (s.move === Move.CARRIED && s.on !== POD) {
        const c = w.byId(carrierOf(p));
        if (!c || !standing(c) || !s.alive) { if (s.alive) this.release(p); else s.on = 0; }
        else {
          socket(c.s, s.on >> 6, s.mask === LimbBit.HEAD, at);
          s.x = Math.fround(at.x); s.y = Math.fround(at.y); s.z = Math.fround(at.z);
          s.vx = c.s.vx; s.vy = c.s.vy; s.vz = c.s.vz; s.grounded = 1;
        }
      }
      if ((w.tick + p.id * 5) % 20 !== 0 || !s.alive) continue;
      // What a body carries weighs on it.
      let load = p.frame + GEAR.mass * (Number(!!(s.gear & Upgrade.SHIELD)) + Number(!!(s.gear & Upgrade.OPTICS)) + Number(!!(s.gear & Upgrade.ACTUATORS)));
      for (const o of w.players) if (o.s.move === Move.CARRIED && carrierOf(o) === p.id) load += o.s.mask === LimbBit.HEAD ? COMBAT.mass[0] : COMBAT.bodyMass * 0.8;
      s.load = load;
      s.gear = machine(p.team) && this.sentryOf(p) ? s.gear | SENTRY_OUT : s.gear & ~SENTRY_OUT;
      if (isHead(p) || !(s.mask & LimbBit.HEAD) || (s.gear & Upgrade.OPTICS && machine(p.team))) this.watch(p);
    }
  }
}
