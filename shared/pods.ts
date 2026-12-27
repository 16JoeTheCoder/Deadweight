// Nobody sits out: a robot that is finished blows its head out in a small rocket pod, which comes down in a cradle on the truck's dashboard.
// From there it is welded together again, by friends with scrap or, after a while, by the cradle itself out of junk.
import { seatBlocked } from './socket.ts';
import { Stat } from './tally.ts';
import { isHead, standing } from './arsenal.ts';
import { Ev, FULL_BODY_MASK, LOW_POWER, LimbBit, Move, Note, allied, machine, placeOf, seatOf, truckOf, type Cmd } from './contracts.ts';
import type { Vehicle } from './fleet.ts';
import { ZState, ZKind, type Zombie } from './horde.ts';
import { Arm, Chest, SPEAKER, TOASTER, deal, hasArm, hasChest, junkLimbs, setJunk } from './junk.ts';
import { clamp, nextSeed, rand } from './math.ts';
import { CRADLE, CRADLES, SPOTS, T, onTruck } from './truck.ts';
import { DT, HEAD, TICK_HZ } from './tuning.ts';
import { Habit } from './upgrades.ts';
import type { Player, World } from './world.ts';

/** `PlayerState.on` while the pod flies: carried by nobody (body 62, which is never given out). */
export const POD = 63;
export const PODS = {
  /** Seconds of beeping before it goes; metres a second of the flight, its shortest and longest; metres one hop goes at most. */
  beep: 1.5, speed: 25, least: 0.8, most: 6, hop: 150,
  /** Seconds after going down at which the cradle welds by itself, and the least it stays there; hands on it; when machines lend theirs. */
  weld: 20, rest: 4, hands: 3, crew: 7,
  /** Scrap for a rebuild, and how much more each next one costs. Sound parts it buys. */
  cost: 10, more: 5, parts: 3,
  /** Metres from which a friend catches it. */
  reach: 3,
  /** Held by the dead for this long, it goes off in their hands. */
  held: 25,
  /** Seconds the director leans on the squad after somebody goes down. */
  heat: 25,
  /** Metres a friend is thrown: speed and upward part. */
  throwOut: 14.5, throwUp: 7,
};
/** Beside the limbs in `Op.REBUILD`: somebody is picking which get the sound parts. */
export const CHOOSING = 128;
export const Phase = { WAIT: 0, FLY: 1, CRADLE: 2 } as const;
interface Down { phase: number; /** Seconds left of the wait, or since something in the phase began. */ t: number; since: number; caught: boolean; work: number; held: number; hop: boolean }

/** How the pod flies: from where it left to where the goal is now, however that has moved. `u` 0 to 1. */
export function arc(m: { m0x: number; m0y: number; m0z: number }, gx: number, gy: number, gz: number, u: number, to: { x: number; y: number; z: number }): void {
  const d = Math.hypot(gx - m.m0x, gz - m.m0z), h = 3 + Math.min(16, d * 0.13);
  to.x = m.m0x + (gx - m.m0x) * u; to.y = m.m0y + (gy - m.m0y) * u + h * 4 * u * (1 - u); to.z = m.m0z + (gz - m.m0z) * u;
}
/** Limb indices in the order sound parts go on. */
const FIRST = [1, 3, 4, 5, 2] as const;
const at = { x: 0, y: 0, z: 0 }, goal = { x: 0, y: 0, z: 0 };

export class Pods {
  readonly down = new Map<number, Down>();
  /** Rebuilds paid for in this run, and spare sound parts by limb index. */
  rebuilds = 0;
  readonly bin = new Uint8Array(6);
  /** For the end of the run and for tests. */
  flown = 0; welded = 0;
  /** Seconds of extra pressure left. */
  heat = 0;
  private readonly w: World; private readonly ids: readonly number[]; private readonly purse: { scrap: number }; private readonly ground: (x: number, z: number) => number;
  private seed: number; private had: number;
  constructor(w: World, ids: readonly number[], purse: { scrap: number }, ground: (x: number, z: number) => number, seed: number) {
    this.w = w; this.ids = ids; this.purse = purse; this.ground = ground; this.seed = nextSeed(seed ^ 0x504f4453); this.had = purse.scrap;
  }
  private readonly rnd = (): number => { this.seed = nextSeed(this.seed); return rand(this.seed); };

  /** Whose head is worth a pod: robots of the squad. */
  ours(p: Player): boolean { return p.team === 0 && machine(p.team) && !p.dummy; }
  get cost(): number { return PODS.cost + PODS.more * this.rebuilds; }
  /** A new run, or back at the checkpoint: everyone is whole and rebuilding is cheap again. */
  reset(): void {
    this.down.clear(); this.rebuilds = 0; this.heat = 0; this.bin.fill(0); this.had = this.purse.scrap;
    for (const v of this.w.fleet.list) v.steered = -999;
    for (const p of this.w.players) if (this.ours(p)) { p.s.junk = 0; p.s.on = 0; p.s.mt = 0; this.w.refit(p); }
  }

  // ---------------------------------------------------------------- going down

  /** Instead of dying. True: the head goes on by itself. */
  save(p: Player, by: number): boolean {
    if (!this.ours(p) || !p.s.alive) return false;
    const { w } = this;
    p.integrity[0] = HEAD.strength;
    if (!isHead(p)) {
      if (!(p.s.mask & LimbBit.HEAD) && !w.arsenal.headOf(p)) p.s.mask |= LimbBit.HEAD;
      if (!w.arsenal.pop(p, by)) return false;
    }
    this.begin(p, PODS.beep);
    return true;
  }
  /** The head is off: `wait` seconds of beeping are left. */
  begin(p: Player, wait: number): void {
    if (this.down.has(p.id) || !this.ours(p)) return;
    this.down.set(p.id, { phase: Phase.WAIT, t: wait, since: 0, caught: false, work: 0, held: 0, hop: false });
    this.w.mechanics?.stop(p.id);
    p.s.junk = 0; p.s.pinned = p.s.struggle = 0;
    this.heat = PODS.heat;
    const v = this.truck(p);
    if (v) this.w.workshop?.mark(v, Habit.DOWN, 1);
  }
  /** The nearest truck of ours that still goes. */
  private truck(p: Player): Vehicle | null {
    let best: Vehicle | null = null, d = Infinity;
    for (const id of this.ids) { const v = this.w.fleet.list[id]; if (!v?.live || v.s[T.DEAD]) continue; const l = Math.hypot(v.s[T.X] - p.s.x, v.s[T.Z] - p.s.z); if (l < d) { d = l; best = v; } }
    return best;
  }
  private free(v: Vehicle): number {
    for (let k = CRADLE; k < CRADLE + CRADLES; k++) { const seat = seatOf(v.id, k); if (!this.w.players.some((p) => p.s.seat === seat || (p.s.on === POD && p.s.mvx === seat))) return seat; }
    return seatOf(v.id, CRADLE);
  }
  private launch(p: Player, d: Down): void {
    const { w } = this, s = p.s, f = Math.fround, v = this.truck(p);
    s.m0x = s.x; s.m0y = s.y; s.m0z = s.z; s.mt = 0; s.mvx = 0; s.m1x = s.x; s.m1y = s.y; s.m1z = s.z;
    let far = 0;
    if (v) {
      far = Math.hypot(v.s[T.X] - s.x, v.s[T.Z] - s.z);
      d.hop = far > PODS.hop;
      if (d.hop) { const k = Math.min(0.6, 0.9 * PODS.hop / far); s.m1x = f(s.x + (v.s[T.X] - s.x) * k); s.m1z = f(s.z + (v.s[T.Z] - s.z) * k); far *= k; } else s.mvx = this.free(v);
    } else {
      d.hop = false;
      let o: Player | null = null, near = PODS.hop;
      for (const q of w.players) if (q !== p && allied(q.team, p.team) && standing(q)) { const l = Math.hypot(q.s.x - s.x, q.s.z - s.z); if (l < near) { near = l; o = q; } }
      if (o) { s.m1x = f(o.s.x + Math.sin(o.s.yaw) * 1.4); s.m1z = f(o.s.z + Math.cos(o.s.yaw) * 1.4); far = near; }
    }
    if (!s.mvx) s.m1y = f(this.ground(s.m1x, s.m1z) + 0.1);
    s.mdur = f(clamp(far / PODS.speed, PODS.least, PODS.most));
    s.move = Move.CARRIED; s.on = POD; s.grounded = 0; s.rope = 0;
    d.phase = Phase.FLY; d.t = 0; this.flown++;
    // Sent like the leaving head, with the seconds it will take.
    w.event(Ev.POP, p.id, p.id, 0, s.mdur, s.x, s.y, s.z, s.yaw, 1);
    w.noise(s.x, s.y, s.z, 40, p.id);
  }
  private land(p: Player, d: Down): void {
    const { w } = this, s = p.s, v = s.mvx ? w.fleet.list[truckOf(s.mvx)] : null;
    s.on = 0; s.mt = 0;
    if (v?.live && !v.s[T.DEAD]) {
      for (const o of w.players) if (o !== p && allied(o.team, p.team) && standing(o) && Math.hypot(o.s.x - s.x, o.s.y + 0.9 - s.y, o.s.z - s.z) < PODS.reach) { if (!d.caught) w.tally?.add(o.id, Stat.CAUGHT); d.caught = true; }
      this.dock(p, s.mvx, d);
      if (d.caught) w.event(Ev.CARRY, p.id, p.id, 3, 1, s.x, s.y, s.z, 0, 0);
      return;
    }
    s.move = Move.HEAD; s.vx = s.vy = s.vz = 0; d.phase = Phase.WAIT; d.t = d.hop ? 0.4 : PODS.beep;
    if (d.hop) return;
    for (const o of w.players) if (o !== p && allied(o.team, p.team) && standing(o) && !o.s.seat && Math.hypot(o.s.x - s.x, o.s.z - s.z) < PODS.reach && w.arsenal.lift(o, p)) { d.caught = true; return; }
  }
  private dock(p: Player, seat: number, d: Down): void {
    const s = p.s, v = this.w.fleet.list[truckOf(seat)];
    s.on = 0; s.seat = seat; s.move = Move.SEAT; s.mask = LimbBit.HEAD; s.height = HEAD.height; s.eye = HEAD.eye; s.grounded = 1;
    d.phase = Phase.CRADLE; d.t = 0; d.work = 0;
    p.using = 0; v.changed = this.w.tick;
    this.w.event(Ev.SEAT, p.id, v.id, placeOf(seat) + 1, 0, s.x, s.y, s.z, 0, 0);
  }
  /** Whether this head may hold the wheel: nobody with hands is left. */
  steers(p: Player): boolean {
    if (!isHead(p) || !p.s.seat || !this.down.size) return false;
    let first: Player | null = null;
    for (const q of this.w.players) {
      if (!this.ours(q) || !q.s.alive) continue;
      if (!isHead(q)) return false;
      if (q.s.seat && truckOf(q.s.seat) === truckOf(p.s.seat) && (!first || (first.brain && !q.brain))) first = q;
    }
    return first === p;
  }

  // ---------------------------------------------------------------- back together

  /** The head waiting on this truck, whoever has waited longest. */
  waiting(v: Vehicle): Player | null {
    let best: Player | null = null, t = -1;
    for (const [id, d] of this.down) { const p = this.w.byId(id); if (p && d.phase === Phase.CRADLE && truckOf(p.s.seat) === v.id && d.since > t) { t = d.since; best = p; } }
    return best;
  }
  /** What the key says of it: the price in fives, plus 32 when there is not enough scrap and all of it will be junk. */
  get price(): number { return Math.min(31, this.cost / 5) | (this.purse.scrap < this.cost ? 32 : 0); }
  /** One tick of hands on the cradle: how far along, 0 to 1. `want`: limb indices as bits that should get the sound parts;
   *  with `CHOOSING` the weld waits, all but done, until the key is let go. */
  work(v: Vehicle, want = 0): number {
    const p = this.waiting(v), d = p && this.down.get(p.id);
    if (!p || !d) return 0;
    d.work += DT / PODS.hands;
    if (d.work < 1 - 1e-6) return d.work;
    if (want & CHOOSING) { d.work = 1; return 0.99; }
    this.rebuild(p, true, want);
    return 1;
  }
  /** The key was let go while choosing. */
  chosen(v: Vehicle, want: number, by: number): void { const p = this.waiting(v); if (p && want & CHOOSING && this.down.get(p.id)!.work >= 1) { this.w.tally?.add(by, Stat.SAVED); this.rebuild(p, true, want); } }
  /** A body again. `paid`: with scrap for sound parts, if there is any. */
  rebuild(p: Player, paid: boolean, want = 0): void {
    const { w, purse, bin } = this, s = p.s, d = this.down.get(p.id);
    if (!d || !isHead(p)) return;
    let n = d.caught ? 1 : 0;
    if (paid && purse.scrap >= this.cost) { purse.scrap -= this.cost; this.had = purse.scrap; this.rebuilds++; n += PODS.parts; } else paid = false;
    let real = 0;
    for (const i of FIRST) if (n > 0 && want & (1 << i)) { real |= 1 << i; n--; }
    for (const i of FIRST) if (n > 0 && !(real & (1 << i))) { real |= 1 << i; n--; }
    // Whatever lies in the scrap bin and fits goes on as well.
    if (paid) for (const i of FIRST) if (!(real & (1 << i)) && bin[i]) { bin[i]--; real |= 1 << i; }
    const v = s.seat ? w.fleet.list[truckOf(s.seat)] : null, seat = s.seat;
    this.down.delete(p.id); this.welded++;
    const { x, y, z, yaw } = s;
    s.seat = 0;
    w.fresh(p, x, y + 0.1, z, yaw, true);
    s.junk = deal(this.rnd, real);
    // Everything runs lower than new, and nobody is torn apart again at once.
    w.refit(p); s.power = paid ? 90 : 60; s.pinGrace = 3;
    w.event(Ev.SPAWN, p.id, 0, 1, paid ? 1 : 0.5, x, y, z, yaw, 0);
    w.event(Ev.REPAIR, p.id, 0, 0, 0, x, y, z, 0, 0);
    if (!v) return;
    s.seat = seat;
    const k = [1, 2, 3, 4, 5, 0].find((q) => v.seats[q] < 0 && !seatBlocked(v.kit, q));
    if (k === undefined || !w.fleet.enter(p, v, k)) w.fleet.leave(p);
  }
  /** At a stop where things are made whole: prizes are worn out, junk is swapped for what the bin and the garage have. */
  checkpoint(): void {
    for (const p of this.w.players) {
      if (!this.ours(p) || isHead(p)) continue;
      const s = p.s;
      if (hasArm(s.junk, FULL_BODY_MASK, Arm.JAW)) for (const i of [2, 3]) if (((s.junk >>> ((i - 1) * 2)) & 3) === 3) s.junk = setJunk(s.junk, i, 0);
      if (hasChest(s.junk, Chest.SPINE)) s.junk = setJunk(s.junk, 1, 0);
      const list = junkLimbs(s.junk).filter((i) => i > 0);
      let free = 1;
      for (const i of list) { if (this.bin[i]) this.bin[i]--; else if (free) free--; else continue; s.junk = setJunk(s.junk, i, 0); p.integrity[i] = this.w.full(p, i); }
      if (!junkLimbs(s.junk).some((i) => i > 0)) s.junk &= ~(SPEAKER | TOASTER);
      this.w.wounds(p);
    }
  }

  // ---------------------------------------------------------------- strokes of luck

  private jumped = -99;
  /** A round of theirs went into one of the dead. A pipe sometimes sends it on into the next. */
  struck(p: Player, z: Zombie, damage: number): void {
    const { w } = this;
    if (!p.s.junk || !w.horde || w.tick === this.jumped || !hasArm(p.s.junk, p.s.mask, Arm.PIPE) || this.rnd() > 0.15) return;
    this.jumped = w.tick;
    for (const o of w.horde.list) if (o.live && o !== z && Math.hypot(o.x - z.x, o.z - z.z) < 6) { w.horde.hurtZombie(o, damage, LimbBit.TORSO, p.id, false); return; }
  }
  /** What is left of a blow from the dead: a car door in front stops bites, a toaster sometimes eats one whole. */
  softened(p: Player, amount: number, bit: number, dx: number, dz: number): number {
    const { junk, mask, yaw } = p.s;
    if (!junk) return amount;
    if (hasArm(junk, mask, Arm.DOOR) && bit !== LimbBit.HEAD && dx * Math.sin(yaw) + dz * Math.cos(yaw) < -0.4) amount *= 0.35;
    if (junk & TOASTER && this.rnd() < 0.15) { this.w.event(Ev.EMOTE, p.id, 0, 6, 0, p.s.x, p.s.y + 1.7, p.s.z, 0, 0); return 0; }
    return hasChest(junk, Chest.SPINE) ? amount * 0.7 : amount;
  }
  /** Something big fell to this robot: now and then a piece of it is worth wearing. */
  prize(p: Player, kind: number): void {
    if (!this.ours(p) || !standing(p) || this.rnd() > 0.25) return;
    const i = kind === ZKind.TRAWLER || kind === ZKind.TAILGATER ? 2 : kind === ZKind.YOKE || kind === ZKind.HOWLER ? 1 : 0;
    if (!i || !(p.s.mask & (1 << i))) return;
    p.s.junk = setJunk(p.s.junk, i, 3); p.integrity[i] = this.w.full(p, i);
    this.w.wounds(p);
    this.w.event(Ev.NOTE, p.id, 0, Note.PART, i, p.s.x, p.s.y + 1, p.s.z, 0, 0);
  }
  /** A voice box that can only honk: runners near it stumble. */
  honk(p: Player): void {
    const { w } = this;
    w.event(Ev.EMOTE, p.id, 0, 5, 0, p.s.x, p.s.y + 1.5, p.s.z, 0, 0); w.noise(p.s.x, p.s.y, p.s.z, 50, p.id);
    if (!(p.s.junk & SPEAKER) || !w.horde || w.tick - p.honked < TICK_HZ * 6) return;
    p.honked = w.tick;
    for (const z of w.horde.list) if (z.live && z.kind <= ZKind.LEAPER && z.state === ZState.RUN && Math.hypot(z.x - p.s.x, z.z - p.s.z) < 9) { z.state = ZState.STAGGER; z.staggerT = 1.2; z.changed = w.tick; }
  }
  /** Chests: a microwave hums and now and then cooks what is close; a washing machine throws off whoever holds on. */
  private chests(): void {
    const { w } = this;
    for (const p of w.players) {
      if (!p.s.junk || !p.s.alive || (w.tick + p.id * 13) % TICK_HZ) continue;
      const { junk } = p.s;
      if (hasChest(junk, Chest.MICROWAVE)) {
        w.noise(p.s.x, p.s.y, p.s.z, 26, p.id);
        if (w.horde && !p.s.seat && this.rnd() < 0.12) for (const z of w.horde.list) if (z.live && z.kind <= ZKind.LEAPER && Math.hypot(z.x - p.s.x, z.z - p.s.z) < 4 && z.state === ZState.RUN) { z.state = ZState.STAGGER; z.staggerT = 1.5; z.changed = w.tick; }
      }
      if (hasChest(junk, Chest.WASHER) && p.s.pinned > 0 && this.rnd() < 0.35) p.s.struggle = 1;
    }
  }
  private readonly nextShot = new Int32Array(64);
  /** Two heads, one body: a head carried by somebody with an empty shoulder sits in it and shoots what hangs there. */
  shoulder(p: Player, cmd: Cmd): void {
    const { w } = this, s = p.s;
    if (s.move !== Move.CARRIED || s.on === POD || !(cmd.buttons & 8) || w.tick < this.nextShot[p.id]) return;
    const c = w.byId((s.on & 63) - 1);
    if (!c || c.s.mask & LimbBit.ARM_L || !standing(c) || c.s.power <= LOW_POWER / 2) return;
    this.nextShot[p.id] = w.tick + 9;
    const seed = (w.tick * 977 + p.id) >>> 0, y = c.s.y + c.s.height * 0.8, x = c.s.x - Math.cos(c.s.yaw) * 0.32, z = c.s.z + Math.sin(c.s.yaw) * 0.32;
    w.event(Ev.SHOT, p.id, 0, seed, 0.02, x, y, z, s.yaw, s.pitch);
    w.bullets.shoot(p.id, 0, p.guns[0], seed, x, y, z, s.yaw, s.pitch, 0.02);
  }
  /** Out of the arms and away, about fifteen metres. */
  throwOff(p: Player, o: Player): void {
    this.w.tally?.add(p.id, Stat.THROWN);
    const s = o.s, f = Math.fround, sin = Math.sin(p.s.yaw), cos = Math.cos(p.s.yaw);
    s.x = f(s.x + sin * 0.5); s.z = f(s.z + cos * 0.5); s.y = f(p.s.y + 1.1);
    s.vx = f(p.s.vx + sin * PODS.throwOut); s.vz = f(p.s.vz + cos * PODS.throwOut); s.vy = PODS.throwUp; s.grounded = 0;
    const d = this.down.get(o.id);
    if (d) { d.t = 3; d.phase = Phase.WAIT; }
  }

  // ---------------------------------------------------------------- once a tick

  tick(): void {
    const { w, purse } = this;
    this.chests();
    // Whatever brings in scrap brings a spare part with it.
    if (purse.scrap >= this.had + 8) { const i = FIRST[Math.floor(this.rnd() * FIRST.length)]; this.bin[i] = Math.min(9, this.bin[i] + 1); }
    this.had = purse.scrap;
    if (this.heat > 0) { this.heat -= DT; if (w.horde) w.horde.intensity = Math.min(1, w.horde.intensity + DT * 0.14); }
    for (const p of w.players) if (p.s.alive && isHead(p) && this.ours(p) && !this.down.has(p.id)) this.begin(p, PODS.beep);
    for (const [id, d] of this.down) {
      const p = w.byId(id), s = p?.s;
      if (!p || !s || !s.alive || !isHead(p)) { this.down.delete(id); continue; }
      d.since += DT;
      if (s.move === Move.SEAT) {
        const v = w.fleet.list[truckOf(s.seat)];
        if (!v?.live || v.s[T.DEAD]) { w.fleet.leave(p, true); d.phase = Phase.WAIT; d.t = PODS.beep; continue; }
        d.phase = Phase.CRADLE; d.t += DT;
        if (d.since > PODS.weld && d.t > PODS.rest) { this.rebuild(p, false); continue; }
        // The crew lends a hand if nobody else does, and only for sound parts.
        if (d.t > PODS.crew && purse.scrap >= this.cost && w.tick % 2 === 0 && this.waiting(v) === p && w.players.some((q) => q.brain && standing(q) && q.s.seat && truckOf(q.s.seat) === v.id && placeOf(q.s.seat) > 0)) { this.work(v); if (this.down.get(id) === d) this.work(v); }
      } else if (s.on === POD) {
        // (The clock runs in the player's own step, where both ends count it.)
        if (!p.brain && w.tick - p.stepped > 30) s.mt = Math.fround(s.mt + DT);
        const v = s.mvx ? w.fleet.list[truckOf(s.mvx)] : null, u = clamp(s.mt / s.mdur, 0, 1), x = s.x, y = s.y, z = s.z;
        if (v?.live && !v.s[T.DEAD]) { const q = SPOTS[placeOf(s.mvx)]; onTruck(v.s, v.axes, q.x, q.y - q.eye, q.z, goal); } else { if (s.mvx) { s.mvx = 0; s.m1x = Math.fround(s.x); s.m1z = Math.fround(s.z); s.m1y = Math.fround(this.ground(s.x, s.z) + 0.1); } goal.x = s.m1x; goal.y = s.m1y; goal.z = s.m1z; }
        arc(s, goal.x, goal.y, goal.z, u, at);
        s.x = Math.fround(at.x); s.y = Math.fround(at.y); s.z = Math.fround(at.z); s.vx = Math.fround((s.x - x) * TICK_HZ); s.vy = Math.fround((s.y - y) * TICK_HZ); s.vz = Math.fround((s.z - z) * TICK_HZ);
        if (u >= 1) this.land(p, d);
      } else if (s.move === Move.CARRIED) {
        // A friend with a seat puts it in the cradle; one on foot too long welds where they stand.
        const c = w.byId((s.on & 63) - 1), v = c?.s.seat ? w.fleet.list[truckOf(c.s.seat)] : null;
        if (v?.live && this.ids.includes(v.id)) { s.on = 0; this.dock(p, this.free(v), d); } else if (d.since > PODS.weld) { w.arsenal.setDown(p); this.rebuild(p, false); }
      } else {
        d.phase = Phase.WAIT;
        const held = w.horde?.list.some((q) => q.live && q.haulHead === id);
        if (held) { d.held += DT; d.t = PODS.beep; if (d.held < PODS.held) continue; for (const q of w.horde!.list) if (q.haulHead === id) { q.haulHead = -1; q.state = ZState.STAGGER; q.staggerT = 1.5; } d.held = 0; d.t = 0; }
        d.t -= DT;
        if (d.t > 0) continue;
        if (this.truck(p) || d.since < PODS.weld) { if (this.truck(p) || !d.caught) this.launch(p, d); d.t = PODS.beep; } else this.rebuild(p, false);
      }
    }
  }
}
