// One fighter's senses, memory and decisions. A mind knows only what it saw, heard or was told,
// and it acts only by filling in the same command a player sends.
import { Act, Btn, Ev, Kit, LimbBit, Move, Op, allied, bitIndex, machine, placeOf, type Cmd, Rope } from './contracts.ts';
import { Pilot, rideShoot } from './driver.ts';
import { Seat } from './truck.ts';
import { newTrace } from './collide.ts';
import { clamp, nextSeed, rand, wrapAngle } from './math.ts';
import { LinkKind, PathQuery, arrived, steer, type CoverPoint, type Nav } from './nav.ts';
import { ammoOf, isDown } from './player.ts';
import { eyeX, eyeZ } from './poses.ts';
import { In, Out, Tactics, brainFor, type Brain } from './tactics.ts';
import { BODY, COMBAT, DT, FOES, MOVE, TICK_HZ } from './tuning.ts';
import { PartMode, type Part, type Player, type World } from './world.ts';
import { isHead } from './arsenal.ts';

export const Bark = {
  CONTACT: 1, LOST: 2, RELOAD: 3, HURT: 4, MAN_DOWN: 5, COVER_ME: 6, FLANKING: 7, PINNING: 8, FALLING_BACK: 9, HOLDING: 10, PUSHING: 11, BAITING: 12, NOISE: 13,
  LEADER_DOWN: 14, ROGER: 15, ARRIVED: 16, CANNOT: 17, RECOVERING: 18, GOT_ONE: 19, HELPING: 20,
  /** Between two who carry the heavy battery (battery.ts). */
  LEFT: 21, RIGHT: 22, TO_TRUCK: 23, DROP_IT: 24,
} as const;
/** How much of a normal look a machine in uniform gets: little from afar, more up close, less in the dark. */
const disguised = (d: number): number => (d < 3 ? 0.35 : d < 8 ? 0.12 : 0.03) * Mind.sight;
export const Role = { FREE: 0, SUPPRESS: 1, FLANK: 2, ADVANCE: 3, HOLD: 4, FALLBACK: 5, FOLLOW: 6, MOVE: 7 } as const;

const LOOKX = Array.from({ length: 8 }, (_, a) => Math.sin(a * 0.7854)), LOOKZ = Array.from({ length: 8 }, (_, a) => Math.cos(a * 0.7854)), around = newTrace();
/** Ticks between two looks around. Each mind takes its own turn. */
const LOOK = 6;
/** Nobody near and nobody watching: look and decide this many times less often. */
const DOZE = 4, DOZE_FAR = 60;
const NEVER = -1e6;
const sec = (s: number): number => Math.round(s * TICK_HZ);

/** What tells people and machines apart. */
const KIND = {
  human: { sight: 75, quick: 2, turn: 5.5, error: 0.026, want: 14 },
  robot: { sight: 85, quick: 3.4, turn: 8, error: 0.017, want: 10 },
};
export interface Known { x: number; y: number; z: number; vx: number; vz: number; /** Tick of the last news, first hand or told. */ at: number; /** 0 to 1: how sure. */ aware: number; visible: boolean; /** Ticks in a row in sight. */ since: number; /** Only the head shows. */ head: boolean }
const newKnown = (): Known => ({ x: 0, y: 0, z: 0, vx: 0, vz: 0, at: NEVER, aware: 0, visible: false, since: 0, head: false });

/** Shared by everyone on one side who takes orders from the same leader. */
export interface Command { claims: Map<number, number>; cx: number; cz: number; focus: number; /** Extra seconds of path cost for ground an enemy can see. */ danger: Float32Array | null; /** Tick of the next moment to lean out together. */ beat: number }

export class Mind {
  readonly p: Player;
  readonly nav: Nav;
  readonly known: Known[] = Array.from({ length: 64 }, newKnown);
  readonly side: Command;
  /** Evolved habits; see tactics.ts. */
  tactics: Tactics;
  /** 1 is a seasoned fighter; lower aims and notices worse. */
  skill = 1;
  /** Range cut by dust or darkness (1 is a clear day). */
  static sight = 1;
  target = -1;
  /** What of a machine an enemy shoots at just now: 0 the body, 1 and 2 an arm, 3 and 4 a leg, 5 the head. Picked anew every burst or so. */
  private spot = 0; private spotAt = 0;
  /** The yardstick for tests: the same eyes and hands, but it stands where it is and shoots. */
  rooted = false;
  /** 0 to 1: how pinned down by near misses. */
  pinned = 0;
  role: number = Role.FREE;
  /** Where orders point: a place, and how far from it is still fine. */
  ax = 0; ay = 0; az = 0; leash = 0;
  /** Stay quiet until the target is this close (ambush, bait). */
  holdFire = 0;
  /** Keep low while nothing happens: the one it follows is sneaking. */
  low = false;
  /** A place worth looking at, and since when. */
  ox = 0; oy = 0; oz = 0; oddAt = NEVER;
  /** How many more places round there to look at. */
  hunt = 3;

  private readonly path: PathQuery;
  private step = 0;
  private walking = false;
  private gx = 0; private gy = 0; private gz = 0;
  /** Index of the cover being used or gone to. */
  cover = -1;
  settled = false;
  private saw = false;
  private decideAt = 0;
  /** Look for cover no further than this, when set. */
  private reach = 0;
  private heard = 0;
  private yaw = 0; private pitch = 0;
  private burst = 0; private rest = 0;
  /** Times this cover was shot at while leaning out, and a cover to stay away from. */
  private spoilt = 0; private shun = -1;
  private peekT = 0; private out = false;
  private strafe = 1; private strafeT = 0;
  private mx = 0; private mz = 0; private markT = 0; private stuck = 0; stuckTicks = 0;
  private barkAt = NEVER;
  private seed: number;
  private readonly robot: boolean;
  private readonly near: number[] = [];
  private readonly odd = newKnown();

  constructor(p: Player, nav: Nav, side: Command, seed: number, brain?: Brain) {
    this.p = p; this.nav = nav; this.side = side; this.path = new PathQuery(nav);
    this.seed = nextSeed((seed * 2654435761 + p.id * 40503) >>> 0);
    this.robot = machine(p.team);
    this.tactics = new Tactics(brain ?? brainFor(this.robot));
    this.yaw = p.spawn.yaw;
  }
  /** For the F9 view: the way ahead, and what it is about. */
  plan() {
    const way: number[] = [], { nav, path } = this;
    if (this.walking && path.state === 2) for (let i = this.step; i < path.length; i++) { const n = path.nodes[i]; way.push(nav.x[n], nav.y[n], nav.z[n]); }
    return { id: this.p.id, way, role: this.role, cover: this.cover, target: this.target, settled: this.settled };
  }
  private rnd(): number { this.seed = nextSeed(this.seed); return rand(this.seed); }
  get kind() { return this.robot ? KIND.robot : KIND.human; }
  /** Driver controller used whenever this mind sits behind a wheel. */
  readonly pilot = new Pilot();
  private readonly seatAim = { yaw: 0, pitch: 0, burst: 0, rest: 0 };

  /** Shift remembered positions and goals after a local-frame rebase. */
  shift(dx: number, dz: number): void {
    for (const k of this.known) { k.x += dx; k.z += dz; }
    this.odd.x += dx; this.odd.z += dz;
    this.ax += dx; this.az += dz; this.ox += dx; this.oz += dz; this.gx += dx; this.gz += dz;
    if (this.job) { this.job.x += dx; this.job.z += dz; }
    if (this.exit) { this.exit.x += dx; this.exit.z += dz; }
  }

  /** Forget everything: a new body, a new fight. */
  reset(): void {
    for (const k of this.known) { k.at = NEVER; k.aware = 0; k.visible = false; k.since = 0; }
    this.target = -1; this.pinned = 0; this.walking = false; this.settled = false; this.oddAt = NEVER; this.decideAt = 0; this.stuck = 0; this.yaw = this.p.spawn.yaw;
    this.leaveCover();
  }
  private leaveCover(): void { if (this.cover >= 0 && this.side.claims.get(this.cover) === this.p.id) this.side.claims.delete(this.cover); this.cover = -1; this.settled = false; }
  bark(w: World, what: number, every = 4): void {
    if (w.tick - this.barkAt < sec(every)) return;
    this.barkAt = w.tick;
    const s = this.p.s;
    w.event(Ev.BARK, this.p.id, 0, what, 0, s.x, s.y + 1.6, s.z, 0, 0);
    if (!this.robot) w.noise(s.x, s.y + 1.6, s.z, 18, this.p.id);
  }

  // ---------------------------------------------------------------- senses

  /** News about somebody, first hand or from a friend. */
  tell(id: number, x: number, y: number, z: number, at: number, aware: number): boolean {
    const k = this.known[id];
    if (at <= k.at) return false;
    const fresh = k.aware < 1 && aware >= 1;
    k.x = x; k.y = y; k.z = z; k.vx = k.vz = 0; k.at = at; k.aware = Math.max(k.aware, aware);
    return fresh;
  }

  private doze = 1;
  /** Is anybody about who could tell the difference? People count as watching when they face this way. */
  private drowse(w: World): void {
    const s = this.p.s; let foe = Infinity, person = Infinity, seen = this.target >= 0;
    for (const o of w.players) {
      if (o === this.p || !o.s.alive) continue;
      const dx = s.x - o.s.x, dz = s.z - o.s.z, d = Math.hypot(dx, dz);
      if (!allied(o.team, this.p.team)) foe = Math.min(foe, d);
      if (o.brain || o.dummy) continue;
      person = Math.min(person, d);
      if ((dx * Math.sin(o.s.yaw) + dz * Math.cos(o.s.yaw)) > d * 0.5) seen = true;
    }
    this.path.near = person === Infinity ? foe : person;
    const was = this.doze; this.doze = !seen && Math.min(foe, person) > DOZE_FAR ? DOZE : 1;
    if (was > this.doze) this.decideAt = Math.min(this.decideAt, w.tick + sec(0.5));
  }

  private look(w: World): void {
    const s = this.p.s, { kind } = this, ex = eyeX(s), ey = s.y + s.eye, ez = eyeZ(s), fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
    const range = kind.sight * Mind.sight, blind = (s.parts & 3) >= 2 ? 0.5 : 1;
    for (const o of w.players) {
      if (o === this.p || allied(o.team, this.p.team)) continue;
      const k = this.known[o.id], t = o.s;
      if (o.markedBy >= 0 && allied(o.markedBy, this.p.team) && w.tick - o.marked < LOOK * this.doze) this.tell(o.id, t.x, t.y, t.z, w.tick, 0.9);
      if (!t.alive || t.move === Move.CARRIED) {
        // Seeing somebody fall, or having had them in sight: they are no longer a worry.
        if (k.visible || (k.at > NEVER && w.tick - k.at > sec(2) && w.col.clear(ex, ey, ez, t.x, t.y + 0.3, t.z))) { k.at = NEVER; k.aware = 0; }
        k.visible = false; k.since = 0;
        continue;
      }
      const tx = eyeX(t), tz = eyeZ(t), dx = tx - ex, dz = tz - ez, dy = t.y + t.height * 0.7 - ey, d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      const lit = Mind.sight < 0.8 && t.weapon >= 0 && o.guns[t.weapon].light && !(t.gear & 8);
      let sees = 0;
      if (d < range * (lit ? 1.6 : 1) * blind * (t.move === Move.HEAD ? 0.3 : 1)) {
        const ahead = (dx * fx + dz * fz) / Math.hypot(dx, dz);
        if (ahead > 0.25 || d < 2.5) {
          k.head = false;
          if (w.col.clear(ex, ey, ez, tx, t.y + t.height * 0.68, tz)) sees = 1;
          else if (w.col.clear(ex, ey, ez, tx, t.y + t.height - 0.14, tz)) { sees = 0.55; k.head = true; }
          sees *= ahead > 0.8 ? 1 : 0.5;
        }
      }
      if (sees > 0) {
        const showy = (t.sinceShot < 0.3 ? 3 : 1) * (Math.hypot(t.vx, t.vz) > 6 ? 1.5 : t.height < 1.5 ? 0.6 : 1);
        k.aware = Math.min(1, k.aware + ((LOOK * this.doze) / TICK_HZ) * sees * showy * kind.quick * this.skill * (o.disguise ? disguised(d) : 1) / (0.12 + (d / kind.sight) * 0.9));
      } else if (w.tick - k.at > sec(2)) k.aware = Math.max(0, k.aware - 0.03);
      const now = sees > 0 && k.aware >= 1;
      if (now) {
        if (!k.visible && w.tick - k.at > sec(6)) this.bark(w, Bark.CONTACT);
        k.x = t.x; k.y = t.y; k.z = t.z; k.vx = t.vx; k.vz = t.vz; k.at = w.tick;
        k.since += LOOK * this.doze;
      } else k.since = 0;
      k.visible = now;
      if (!now && k.at > NEVER && w.tick - k.at > sec(25)) {
        // Out of sight, not out of mind: worth a look where they were.
        if (w.tick - this.oddAt > sec(5)) { this.ox = k.x; this.oy = k.y; this.oz = k.z; this.oddAt = w.tick; this.hunt = 5; }
        k.at = NEVER; k.aware = Math.min(k.aware, 0.5); }
    }
  }

  private listen(w: World): void {
    const s = this.p.s;
    if (w.noiseCount - this.heard > w.noises.length) this.heard = w.noiseCount - w.noises.length;
    for (; this.heard < w.noiseCount; this.heard++) {
      const n = w.noises[this.heard % w.noises.length];
      if (n.who === this.p.id || (n.team >= 0 && allied(n.team, this.p.team))) continue;
      const dx = s.x - n.x, dy = s.y + 1.3 - n.y, dz = s.z - n.z, d = Math.hypot(dx, dy, dz);
      if (n.dx || n.dy || n.dz) {
        // A shot going past close by keeps heads down, and says roughly where it came from.
        const along = dx * n.dx + dy * n.dy + dz * n.dz;
        if (along > 0 && along < 120) {
          const off = Math.hypot(dx - n.dx * along, dy - n.dy * along, dz - n.dz * along);
          if (off < 1.6 && w.col.clear(n.x, n.y, n.z, n.x + n.dx * along * 0.96, n.y + n.dy * along * 0.96, n.z + n.dz * along * 0.96)) this.pinned = Math.min(1, this.pinned + 0.16 * (1.8 - off));
        }
      }
      if (d > n.range || (n.who >= 0 && w.byId(n.who)?.disguise)) continue;
      const err = d * 0.14, x = n.x + (this.rnd() * 2 - 1) * err, z = n.z + (this.rnd() * 2 - 1) * err;
      if (n.who >= 0) { const k = this.known[n.who]; if (!k.visible && w.tick - k.at > sec(0.7)) { this.tell(n.who, x, n.y - 1.5 > s.y - 2 ? Math.max(0, n.y - 1.5) : n.y, z, w.tick, 0.7); } }
      if (this.target < 0) { if (w.tick - this.oddAt > sec(3)) this.decideAt = Math.min(this.decideAt, w.tick + sec(0.3)); this.ox = x; this.oy = n.y; this.oz = z; this.oddAt = w.tick; this.hunt = 3; }
    }
  }

  private pick(w: World): void {
    const s = this.p.s, was = this.target;
    let best = 0.05;
    this.target = -1;
    for (const o of w.players) {
      const k = this.known[o.id];
      if (o === this.p || k.at === NEVER || allied(o.team, this.p.team)) continue;
      const d = Math.hypot(k.x - s.x, k.z - s.z), age = (w.tick - k.at) / TICK_HZ;
      const u = (k.visible ? 3 : 1.2) - d / 45 - age / 14 + (k.head ? -0.4 : 0) + (o.id === was ? 0.5 : 0) + (o.id === this.side.focus ? 0.4 + this.tactics.out[Out.FOCUS] * 0.8 : 0) + (d < 7 ? 1 : 0) - (o.s.move === Move.HEAD ? 1.2 : 0);
      if (u > best) { best = u; this.target = o.id; }
    }
    const sees = this.target >= 0 && this.known[this.target].visible;
    if (sees && !this.saw && this.walking) this.decideAt = Math.min(this.decideAt, w.tick);
    this.saw = sees;
    if (this.target >= 0 && was < 0) this.decideAt = Math.min(this.decideAt, w.tick);
  }

  // ---------------------------------------------------------------- decisions

  get hurt(): number { const s = this.p.s; return Math.max(s.torsoHurt, s.legHurt * 0.6, 1 - s.fluid); }

  /** Take stock, and let the evolved habits have their say. Runs about once a second. */
  private ponder(w: World, k: Known | null): void {
    const { in: i } = this.tactics, s = this.p.s;
    let guns = 0, foes = 0, near = 0;
    for (const o of w.players) {
      if (o === this.p) continue;
      if (allied(o.team, this.p.team)) { if (o.s.alive && Math.hypot(o.s.x - s.x, o.s.z - s.z) < 20) near++; continue; }
      const q = this.known[o.id];
      if (q.visible) guns++;
      if (w.tick - q.at < sec(10)) foes++;
    }
    i[In.BIAS] = 1; i[In.HURT] = this.hurt; i[In.PINNED] = this.pinned; i[In.GUNS] = Math.min(1, guns / 4); i[In.FOES] = Math.min(1.5, foes / 4); i[In.FRIENDS] = Math.min(1.5, near / 4);
    i[In.FAR] = k ? Math.min(1.5, Math.hypot(k.x - s.x, k.z - s.z) / 40) : 1.5; i[In.STALE] = k ? Math.min(1, (w.tick - k.at) / sec(12)) : 1;
    i[In.COVER] = this.settled && this.cover >= 0 ? 1 : 0; i[In.AMMO] = Math.min(1, ammoOf(s) / this.p.guns[s.weapon].mag); i[In.ODDS] = clamp((near + 1 - foes) / 4, -1, 1);
    // Eight looks around: a street, a courtyard and a room are different fights.
    let open = 0;
    const x = eyeX(s), y = s.y + 1.4, z = eyeZ(s);
    for (let a = 0; a < 8; a++) open += w.col.sweep(x, y, z, LOOKX[a] * 40, 0, LOOKZ[a] * 40, 0, 0, around).t;
    i[In.OPEN] = open / 8;
    i[In.CLUTTER] = Math.min(1, this.nav.coversNear(s.x, s.z, 12, this.near) / 30);
    i[In.THEIRS] = k ? Math.min(1, this.nav.coversNear(k.x, k.z, 12, this.near) / 30) : 0;
    i[In.ABOVE] = k ? clamp((s.y - k.y) / 5, -1, 1) : 0;
    this.tactics.think();
  }

  /** How good a cover is against what this mind knows. */
  private worth(w: World, i: number, c: CoverPoint, k: Known): number {
    const s = this.p.s, dx = k.x - c.x, dz = k.z - c.z, d = Math.hypot(dx, dz) || 1, face = (c.fx * dx + c.fz * dz) / d;
    if (face < 0.74 || d < 4) return -9;
    const owner = this.side.claims.get(i);
    if (owner !== undefined && owner !== this.p.id) return -9;
    const mine = Math.hypot(k.x - s.x, k.z - s.z), go = Math.hypot(c.x - s.x, c.z - s.z) + Math.abs(c.y - s.y) * 2, { role } = this;
    const want = (this.far || this.kind.want) * this.tactics.times(Out.RANGE, 2.2) * (this.hurt > 0.5 ? 1.6 : 1);
    let u = 2 * face - Math.abs(d - want) / want - go / (role === Role.SUPPRESS || role === Role.HOLD ? 9 : 16) * this.tactics.times(Out.BOLD, 1.8) + clamp((c.y - k.y) / 6, -0.3, 0.6) + (i === this.shun ? -2 : i === this.cover ? 0.45 + this.tactics.out[Out.STAY] * 0.6 : 0);
    if (this.side.danger && this.side.danger[c.node] > 0.1) u -= 0.7 + this.tactics.out[Out.SHY] * 0.9;
    if (role === Role.ADVANCE) u += (mine - d) / 9;
    else if (role === Role.FALLBACK) u += (d - mine) / 9;
    else if (role === Role.FLANK) {
      // Round the side: far from the line between the enemy and the rest of us.
      const qx = this.side.cx - k.x, qz = this.side.cz - k.z, q = Math.hypot(qx, qz) || 1;
      u += 1.6 * (1 + (dx * qx + dz * qz) / (d * q));
    }
    if (this.leash) u -= Math.max(0, Math.hypot(c.x - this.ax, c.z - this.az) - this.leash) / 4;
    for (const o of w.players) {
      if (o === this.p || !o.s.alive) continue;
      if (allied(o.team, this.p.team)) { if (Math.hypot(o.s.x - c.x, o.s.z - c.z) < 2.2) u -= 1; continue; }
      const n = this.known[o.id];
      if (n === k || w.tick - n.at > sec(6)) continue;
      const ox = n.x - c.x, oz = n.z - c.z, od = Math.hypot(ox, oz) || 1;
      if (od < 45 && (c.fx * ox + c.fz * oz) / od < 0.2) u -= 0.5;
    }
    return u;
  }

  private takeBest(w: World, k: Known): boolean {
    const { nav } = this, s = this.p.s, at = nav.nearest(s.x, s.y, s.z), home = at < 0 ? -1 : nav.region[at];
    let best = this.leash ? -6 : -0.6, pick = -1;
    const scan = (x: number, z: number, r: number) => {
      const n = nav.coversNear(x, z, r, this.near), skip = Math.max(1, Math.ceil(n / 40)), from = Math.floor(this.rnd() * skip);
      for (let j = from; j < n; j += skip) {
        const i = this.near[j], c = nav.covers[i];
        if (!this.robot && home >= 0 && nav.region[c.node] !== home) continue;
        const u = this.worth(w, i, c, k);
        if (u > best) { best = u; pick = i; }
      }
    };
    scan(s.x, s.z, this.reach || 18);
    if (this.reach) { /* only what is at hand */ } else if (this.leash) scan(this.ax, this.az, Math.max(6, this.leash));
    else { const d = Math.hypot(k.x - s.x, k.z - s.z); if (d > 30 || this.role === Role.ADVANCE || this.role === Role.FLANK) { const u = clamp(1 - this.kind.want / d, 0.2, 0.8); scan(s.x + (k.x - s.x) * u, s.z + (k.z - s.z) * u, 18); } }
    if (pick < 0) return false;
    if (pick !== this.cover) {
      this.leaveCover();
      const c = nav.covers[pick];
      this.spoilt = 0;
      if (!this.goTo(c.x, c.y, c.z)) return false;
      this.cover = pick;
      this.side.claims.set(pick, this.p.id);
    }
    return true;
  }

  private outgunned(w: World): boolean {
    let guns = 0;
    for (const o of w.players) if (this.known[o.id].visible) guns++;
    for (const o of w.players) if (o !== this.p && o.s.alive && allied(o.team, this.p.team) && Math.hypot(o.s.x - this.p.s.x, o.s.z - this.p.s.z) < 25 && o.s.sinceShot < 1) guns--;
    return guns > 1 + this.tactics.out[Out.BOLD] * 1.5 || this.hurt > 0.35 + this.tactics.out[Out.BOLD] * 0.3;
  }
  /** Out of sight of everyone in view, in as few steps as possible. */
  private duck(w: World): boolean {
    const s = this.p.s, turn = this.rnd() * 6.283;
    for (let r = 1.5; r < 6.5; r += 1.5) for (let j = 0; j < 10; j++) {
      const a = turn + j * 0.628, i = this.nav.nearest(s.x + Math.cos(a) * r, s.y, s.z + Math.sin(a) * r);
      if (i < 0) continue;
      const { x, y, z } = { x: this.nav.x[i], y: this.nav.y[i], z: this.nav.z[i] };
      let hidden = this.nav.corner(s.x, s.y, s.z, x, y, z);
      for (const o of w.players) if (hidden && this.known[o.id].visible) hidden = !w.col.clear(eyeX(o.s), o.s.y + o.s.eye, eyeZ(o.s), x, y + 1.5, z);
      if (hidden) return this.goTo(x, y, z);
    }
    return false;
  }

  goTo(x: number, y: number, z: number): boolean {
    const s = this.p.s, a = this.nav.nearest(s.x, s.y, s.z), b = this.nav.nearest(x, y, z);
    if (a < 0 || b < 0) return false;
    this.gx = x; this.gy = y; this.gz = z;
    this.path.begin(a, b, this.robot && (this.p.s.mask & (LimbBit.ARM_L | LimbBit.LEG_L | LimbBit.LEG_R)) === (LimbBit.ARM_L | LimbBit.LEG_L | LimbBit.LEG_R), this.side.danger);
    this.step = 0; this.walking = true; this.settled = false; this.markT = 0;
    return true;
  }

  /** Same goal, new way: the squad knows more about what the enemy can see by now. */
  private replan(): void { if (this.path.state === 2 && this.path.kinds[this.step] === LinkKind.WALK && this.p.s.grounded) { const c = this.cover; this.goTo(this.gx, this.gy, this.gz); this.cover = c; } }

  private decide(w: World): void {
    const s = this.p.s, k = this.target >= 0 ? this.known[this.target] : null, { role } = this;
    this.decideAt = w.tick + sec(1.2 + this.rnd()) * this.doze;
    this.ponder(w, k);
    const fromPost = this.leash ? Math.hypot(s.x - this.ax, s.z - this.az) : 0;
    if (k) {
      // Caught in the open: shooting back beats running, unless cover is a few steps away.
      if (k.visible && !this.settled && role !== Role.FALLBACK && Math.hypot(k.x - s.x, k.z - s.z) < 45) {
        const far = this.walking ? Math.hypot(this.gx - s.x, this.gz - s.z) : 99;
        if (this.cover < 0 || far > 5) {
          this.leaveCover(); this.walking = false;
          this.reach = (this.robot ? 5 : 8) * this.tactics.times(Out.REACH, 2.5);
          // Several guns on us: out of sight first, then think.
          const near = (this.outgunned(w) && this.duck(w)) || this.takeBest(w, k);
          this.reach = 0;
          this.decideAt = w.tick + sec(near ? 1.5 : 0.8);
          return;
        }
      }
      const age = (w.tick - k.at) / TICK_HZ;
      // Nothing there any more: go and see, unless told to stay.
      if (age > 7 && !this.leash && role !== Role.HOLD && role !== Role.SUPPRESS && (!this.walking || this.settled)) { this.leaveCover(); if (this.goTo(k.x, k.y, k.z)) return; }
      if (this.walking && this.cover >= 0 && !k.visible) { this.replan(); return; }
      if (this.takeBest(w, k)) { if (this.walking && k.visible && this.rnd() < 0.3) this.bark(w, Bark.COVER_ME, 9); return; }
      this.leaveCover();
      if (this.leash && fromPost > this.leash) this.goTo(this.ax, this.ay, this.az);
      else if (!k.visible && !this.leash) this.goTo(k.x, k.y, k.z);
      return;
    }
    if (this.leash) {
      if (fromPost > this.leash) { this.leaveCover(); this.goTo(this.ax + (this.rnd() - 0.5) * 3, this.ay, this.az + (this.rnd() - 0.5) * 3); }
      return;
    }
    if (this.walking && !this.settled) this.replan();
    if (this.oddAt > NEVER && this.hunt > 0 && (!this.walking || this.settled)) {
      const held = this.settled && this.cover >= 0;
      this.leaveCover(); this.bark(w, Bark.NOISE, 12);
      const o = this.odd; o.x = this.ox; o.y = this.oy; o.z = this.oz;
      const off = Math.hypot(o.x - s.x, o.z - s.z);
      // From cover to cover, but never back and forth between two of them.
      if (off > 14 && this.hunt > 1 && !held && this.takeBest(w, o)) return;
      // There, and nobody: look round the corners near it.
      if (off < 5) { this.hunt--; o.x += (this.rnd() - 0.5) * 30; o.z += (this.rnd() - 0.5) * 30; }
      if (!this.goTo(o.x, o.y, o.z)) this.hunt--;
    }
  }

  // ---------------------------------------------------------------- helping friends

  /** A friend whose head lies about, or who has shut down. */
  fetch = -1;
  /** Something to go and get for a player: a loose part, or a thing that is picked up by standing on it. */
  job: { x: number; y: number; z: number; part: Part | null; to: Player } | null = null;
  private bring(w: World, c: Cmd): number {
    const s = this.p.s, j = this.job!, q = j.part;
    if (q) { if (!q.live || q.mode !== PartMode.REST && q.mode !== PartMode.LOOSE) { this.job = null; return 0; } j.x = q.x; j.y = q.y; j.z = q.z; }
    const dx = j.x - s.x, dz = j.z - s.z, d = Math.hypot(dx, dz);
    if (d < (q ? 1.5 : 0.9) && Math.abs(j.y - s.y) < 1.6) {
      this.walking = false; this.job = null;
      // Thrown so that it lands at the feet of whoever asked.
      if (q) { const o = j.to.s, tx = o.x - q.x, tz = o.z - q.z, l = Math.hypot(tx, tz) || 1, T = 0.4 + l * 0.03, k = Math.max(0, l - 1) / l / T; q.mode = PartMode.LOOSE; q.vx = tx * k; q.vz = tz * k; q.vy = (o.y - q.y) / T - 0.5 * MOVE.gravity * T; q.changed = w.tick; c.yaw = this.yaw = Math.atan2(tx, tz); }
      this.bark(w, Bark.ARRIVED, 2);
      return 0;
    }
    if (!this.walking || Math.hypot(this.gx - j.x, this.gz - j.z) > 1.5) { this.leaveCover(); if (!this.goTo(j.x, j.y, j.z)) { this.job = null; this.bark(w, Bark.CANNOT, 2); return 0; } }
    return 1;
  }
  /** A scrap hunter's way out, and how far off a marksman likes to stay. */
  exit: { x: number; y: number; z: number } | null = null;
  far = 0;
  private bare = 0;
  /** 0: nothing to do, 1: on the way, 2: there, and busy with the hands. */
  private errand(w: World, c: Cmd): number {
    const { p } = this, s = p.s, o = this.fetch >= 0 ? w.byId(this.fetch) : undefined;
    const head = !!o && isHead(o), mine = !!o && o.s.on > 0 && (o.s.on & 63) - 1 === p.id;
    if (!o || !o.s.alive || (!head && !isDown(o.s)) || (o.s.on > 0 && !mine)) { this.fetch = -1; return 0; }
    let goal: { x: number; y: number; z: number } = o.s;
    if (mine) {
      let best = 9e9;
      for (const q of [...(w.level.resupply ?? []), ...(w.level.chassis ?? [])]) { const d = Math.hypot(q.x - s.x, q.z - s.z); if (d < best) { best = d; goal = q; } }
      if (best > 8e9) { this.fetch = -1; return 0; }
    }
    const dx = goal.x - s.x, dz = goal.z - s.z, d = Math.hypot(dx, dz);
    if (d < 1.6 && Math.abs(goal.y - s.y) < 1.5) {
      this.walking = false;
      c.yaw = this.yaw = Math.atan2(dx, dz); c.pitch = this.pitch = head && !mine ? 0.8 : 0.4;
      // Slow things want the key held; picking up is one press.
      if (mine || !head || w.tick % 30 < 6) c.buttons |= Btn.USE;
      if (s.vx * s.vx + s.vz * s.vz < 1) c.buttons |= Btn.SLIDE;
      this.bark(w, Bark.RECOVERING, 10);
      return 2;
    }
    if (!this.walking || Math.hypot(this.gx - goal.x, this.gz - goal.z) > 1.5) { this.leaveCover(); if (!this.goTo(goal.x, goal.y, goal.z)) { this.fetch = -1; return 0; } }
    return 1;
  }

  /** The scrap hunter: limbs first, then away with them. Fights only when cornered. */
  private scavenge(w: World, c: Cmd): number {
    const s = this.p.s, has = w.foes.hauled(this.p), k = this.target >= 0 ? this.known[this.target] : null;
    if (k?.visible && !has && Math.hypot(k.x - s.x, k.z - s.z) < 9) return 0;
    const loot = has ? null : w.foes.loot(this.p, 45), goal = has ? this.exit : loot;
    if (!goal) return 0;
    if (Math.hypot(goal.x - s.x, goal.z - s.z) < 1.6 && Math.abs(goal.y - s.y) < 1.8) { this.walking = false; if (has) w.foes.escape(this.p); else c.buttons |= Btn.USE; return 1; }
    if (!this.walking || Math.hypot(this.gx - goal.x, this.gz - goal.z) > 1.5) { this.leaveCover(); if (!this.goTo(goal.x, goal.y, goal.z)) return 0; }
    return 1;
  }

  // ---------------------------------------------------------------- acting

  /** Fill in this tick's command. */
  drive(w: World): void {
    const { p } = this, s = p.s, c = p.cmd;
    c.mx = c.mz = 0; c.buttons = 0; c.op = Op.NONE; c.opArg = 0;
    const was = s.prev & Btn.COVER;
    if (!s.alive || (this.robot && isDown(s)) || s.move === Move.CARRIED || s.move === Move.HEAD) { c.yaw = s.yaw; c.pitch = s.pitch; if (!s.alive && this.cover >= 0) this.leaveCover(); this.walking = false; this.fetch = -1; if (s.alive && isHead(p) && !s.on) { if ((this.bare += DT) > 45) { c.op = Op.GIVE_UP; this.bare = 0; } } else this.bare = 0; return; }
    this.pinned = Math.max(0, this.pinned - DT * 0.35);
    this.listen(w);
    if ((w.tick + p.id) % LOOK === 0) { this.drowse(w); if (this.doze === 1 || (w.tick + p.id) % (LOOK * DOZE) === 0) { this.look(w); this.pick(w); } }
    if (s.move === Move.SEAT) {
      const v = w.fleet.of(p);
      if (v && placeOf(s.seat) === Seat.DRIVER) { this.pilot.step(p, v, w, c); this.yaw = c.yaw; this.pitch = c.pitch; return; }
      if (v) {
        this.seatAim.yaw = this.yaw; this.seatAim.pitch = this.pitch;
        rideShoot(p, v, w, c, this.seatAim, this.skill, this.target, this.known);
        this.yaw = this.seatAim.yaw; this.pitch = this.seatAim.pitch;
        return;
      }
    }
    const busy = this.fetch >= 0 && !(this.target >= 0 && this.known[this.target].visible) ? this.errand(w, c) : this.job ? this.bring(w, c) : s.gear & Kit.HUNTER && this.pinned < 0.6 ? this.scavenge(w, c) : 0;
    if (busy === 2) return;
    if (w.tick >= this.decideAt && !this.rooted && !busy) this.decide(w);
    if (this.path.state === 1) w.paths.ask(this.path);

    const k = this.target >= 0 ? this.known[this.target] : null, sees = !!k?.visible, fresh = !!k && w.tick - k.at < sec(4);
    // Off the wall before going anywhere.
    if (this.walking && (s.cover || s.cgt > 0)) { if (!was) c.buttons |= Btn.COVER; c.yaw = this.yaw; c.pitch = this.pitch; return; }
    if (this.follow(w, c)) { this.yaw = c.yaw; this.pitch = c.pitch; return; }
    const cover = this.settled && this.cover >= 0 ? this.nav.covers[this.cover] : null, going = this.mx !== 0 || this.mz !== 0;

    // Where to look.
    let yaw = this.yaw, pitch = 0;
    // Moving towards trouble: slowly, gun up, eyes on where it should be.
    const ox = k ? k.x : this.ox, oz = k ? k.z : this.oz, wary = (k !== null || w.tick - this.oddAt < sec(20)) && this.role !== Role.FALLBACK, away = Math.hypot(ox - s.x, oz - s.z);
    const stalk = wary && going && away < 80 && away > 3 && (this.side.danger === null || this.exposed());
    if (k && (sees || (fresh && (!going || stalk)))) {
      // Once the sights are steady, go for the head.
      const target = w.byId(this.target)!, steady = !this.rooted && k.since > 24 && Math.hypot(k.x - s.x, k.z - s.z) < 30;
      let h = sees ? (k.head || steady ? target.s.height - 0.13 : target.s.height * 0.66) : 1.25, sx = sees ? eyeX(target.s) - target.s.x : 0, sz = sees ? eyeZ(target.s) - target.s.z : 0;
      // Enemies fight a machine by taking it apart; the player's own squad knows better.
      if (p.team !== 0 && machine(target.team) && !k.head && sees && target.s.move !== Move.HEAD) {
        if (w.tick >= this.spotAt) { const r = this.rnd(); this.spotAt = w.tick + sec(0.5 + this.rnd() * 0.6); this.spot = r < 0.6 ? 0 : r < 0.95 ? 1 + Math.floor((r - 0.6) / 0.0875) : 5; }
        const q = this.spot, tall = target.s.height, side = q === 0 || q === 5 || !(target.s.mask & (2 << q)) ? 0 : q & 1 ? -1 : 1, wide = side * (q < 3 ? 0.27 : 0.13);
        h = q === 5 ? tall - 0.13 : side && q > 2 ? (target.s.cover ? tall * 0.66 : tall * 0.27) : tall * 0.66;
        sx += Math.cos(target.s.yaw) * wide; sz -= Math.sin(target.s.yaw) * wide;
      }
      const dx0 = k.x + sx - eyeX(s), dz0 = k.z + sz - eyeZ(s), far = Math.hypot(dx0, dz0) || 1, age = (w.tick - k.at) * DT, fly = far / p.guns[s.weapon].speed + (sees ? age : 0);
      const dx = dx0 + k.vx * fly, dz = dz0 + k.vz * fly;
      const t = w.tick * DT + p.id * 7.3, calm = 0.35 + 1.9 * Math.exp(-(k.since * DT) / 0.65) * (cover ? 0.45 : 1), move = clamp(Math.hypot(s.vx, s.vz) / 6, 0, 1);
      const amp = (this.kind.error / this.skill) * (1 + 1.6 * this.pinned + move + s.armHurt + (sees ? Math.hypot(k.vx, k.vz) * 0.3 : 0)) * calm;
      yaw = Math.atan2(dx, dz) + amp * (Math.sin(t * 1.7) + Math.sin(t * 3.9 + 1)) * 0.6 - s.recY * 0.9;
      pitch = -Math.atan2(k.y + h - (s.y + s.eye), far) + amp * (Math.sin(t * 2.3 + 2) + Math.sin(t * 5.1)) * 0.35 + s.recP * 0.9;
    } else if (cover) yaw = Math.atan2(cover.fx, cover.fz);
    else if (stalk) yaw = Math.atan2(ox - s.x, oz - s.z);
    else if (going) yaw = Math.atan2(this.mx, this.mz);
    else if (w.tick - this.oddAt < sec(6)) yaw = Math.atan2(this.ox - s.x, this.oz - s.z);
    else yaw += Math.sin(w.tick * 0.011 + p.id) * 0.006;

    // Tucked behind cover the body must face it.
    if (cover && !s.cover && s.cgt <= 0 && !was) c.buttons |= Btn.COVER;
    if (cover) {
      const wall = Math.atan2(cover.fx, cover.fz);
      if (!this.out || Math.abs(wrapAngle(yaw - wall)) > 0.75) { if (this.out && k && fresh) { this.leaveCover(); this.decideAt = w.tick; } else { yaw = wall; pitch = 0; } }
    }
    const turn = this.kind.turn * DT * (sees ? 1 : 0.8), dy = wrapAngle(yaw - this.yaw);
    this.yaw = wrapAngle(this.yaw + clamp(dy * 0.35, -turn, turn)); this.pitch += clamp((pitch - this.pitch) * 0.35, -turn, turn);
    c.yaw = this.yaw; c.pitch = clamp(this.pitch, -1.4, 1.4);
    const off = Math.abs(dy) + Math.abs(pitch - this.pitch) * 0.7;

    const gun = p.guns[s.weapon], ammo = ammoOf(s), d = k ? Math.hypot(k.x - s.x, k.z - s.z) : 99;
    // Legs: along the path, or side to side while trading shots in the open.
    let wx = this.mx, wz = this.mz;
    if (this.low && !sees && s.grounded) c.buttons |= Btn.SLIDE;
    // Far off in the open: get low and shoot straight. Close by: keep moving.
    if (!going && !cover && sees && !this.rooted && d > 14 * this.tactics.times(Out.LOW, 3)) c.buttons |= Btn.SLIDE;
    else if (!going && !cover && sees && !this.leash && !this.rooted) {
      if (--this.strafeT < 0) { this.strafeT = sec(0.4 + this.rnd() * 0.8); this.strafe = this.rnd() < 0.5 ? -1 : 1; }
      const back = d < 7 ? -0.7 : 0;
      wx = Math.cos(c.yaw) * this.strafe + Math.sin(c.yaw) * back; wz = -Math.sin(c.yaw) * this.strafe + Math.cos(c.yaw) * back;
      if (this.onEdge(w, wx, wz)) { this.strafe = -this.strafe; wx = wz = 0; }
    }
    if (wx || wz) {
      const cs = Math.cos(c.yaw), sn = Math.sin(c.yaw), l = Math.max(1, Math.hypot(wx, wz));
      c.mx = (wx * cs - wz * sn) / l; c.mz = (wz * cs + wx * sn) / l;
      const left = Math.hypot(this.gx - s.x, this.gz - s.z);
      if (going && left > 3 && !(stalk && !sees && left > 6 && away < 40 * this.tactics.times(Out.STALK, 1.8)) && (!sees || d > 14 || this.role === Role.FALLBACK) && c.mz > 0.6 && s.legHurt < 0.6) c.buttons |= Btn.SPRINT;
    }

    // Peeking: out for a burst or two, then back.
    let steady = !going || (sees && d > 9 && !(c.buttons & Btn.SPRINT));
    if (cover) {
      if (--this.peekT <= 0) {
        const was = this.out, scared = 1 + this.pinned * 1.5 + this.hurt;
        this.out = !was && !!k && w.tick - k.at < sec(12) && s.reloadT === 0 && ammo > 0 && this.pinned < 0.75;
        // Out together: one gun leaning out alone draws every shot.
        if (this.out) this.peekT = sec(((0.85 + this.rnd() * 0.5) / scared) * (this.role === Role.SUPPRESS ? 1.3 : 1) * this.tactics.times(Out.PEEK, 2.5));
        else {
          const { side } = this, soon = w.tick + sec(0.5 * scared * this.tactics.times(Out.TUCK, 2.5));
          if (side.beat < soon) side.beat = soon + sec(0.3 + this.rnd() * 0.5);
          this.peekT = side.beat - w.tick + Math.floor(this.rnd() * 8);
          // They are waiting for this head to show again: somewhere else, then.
          if (was && this.pinned > 0.45 && ++this.spoilt > 1) { this.spoilt = 0; this.shun = this.cover; this.decideAt = w.tick; }
        }
      }
      if (this.out && (ammo === 0 || s.jam)) { this.out = false; this.peekT = sec(0.4); }
      steady = this.out;
    } else this.out = false;
    if (((steady && k && (sees || fresh) && (cover || d > 9)) || (stalk && !(c.buttons & Btn.SPRINT))) ) c.buttons |= Btn.ADS;

    // A rocket, when there is a clear shot, room for it, and no friend of ours near the other end.
    if (s.gear & Kit.ROCKET) c.slot = k && sees && k.since > 20 && d > 11 && d < 55 && w.tick - p.launched > FOES.reload * TICK_HZ && !w.players.some((o) => o !== p && o.s.alive && allied(o.team, p.team) && Math.hypot(o.s.x - k.x, o.s.z - k.z) < 6) ? 1 : 0;

    // The trigger.
    const blind = !sees && this.role === Role.SUPPRESS && !!cover && this.out && !!k && w.tick - k.at < sec(6);
    const ready = k && s.reloadT === 0 && !s.jam && ammo > 0 && (sees || blind) && off < 0.035 + 0.5 / Math.max(4, d) && k.since * this.skill > (blind ? 0 : (this.robot ? 5 : 11) * (cover ? 0.5 : 1)) && !(this.holdFire && d > this.holdFire && s.sinceShot > 3) && !(c.buttons & Btn.SPRINT) && (!cover || s.peek > 0.9);
    if (this.rest > 0) this.rest--;
    else if (this.burst <= 0 && ready) this.burst = Math.max(1, Math.round((d < 10 ? 9 : d < 25 ? 5 : 3) * (0.7 + this.rnd() * 0.7) * (blind ? 1.6 : 1)));
    if (this.burst > 0 && this.rest <= 0) {
      if (!ready || this.friendAhead(w, c.yaw, d)) { this.burst = 0; this.rest = 6; }
      else if (gun.auto || !(s.prev & Btn.FIRE)) { c.buttons |= Btn.FIRE; if (s.fireCd <= DT) this.burst--; if (this.burst <= 0) this.rest = sec((d < 10 ? 0.12 : 0.22) + this.rnd() * 0.3); }
    }
    // Housekeeping when nobody is looking.
    const quiet = !sees && (!cover || !this.out);
    if (s.jam ? w.tick % 20 === 0 : s.reloadT === 0 && (ammo === 0 || (quiet && ammo < gun.mag * 0.45)) && w.tick % 20 === 0) { c.buttons |= Btn.RELOAD; if (!s.jam) this.bark(w, Bark.RELOAD, 6); }
    if (s.act >= Act.EMPTY || s.act === 0 ? false : quiet) c.buttons &= ~Btn.SPRINT;
    if (this.robot && (s.mask & 63) !== 63 && quiet && s.charge > 25 && this.loose(w)) { c.buttons |= Btn.MAGNET; this.bark(w, Bark.RECOVERING, 8); }
    if (this.hurt > 0.6) this.bark(w, Bark.HURT, 14);
  }

  /** Standing where an enemy could see us, or about to. */
  private exposed(): boolean {
    const { path, side } = this, d = side.danger!;
    for (let i = this.step; i < Math.min(path.length, this.step + 4); i++) if (d[path.nodes[i]] > 0.1) return true;
    return false;
  }
  /** Some limb of ours lies around. */
  private loose(w: World): boolean { for (const q of w.parts) if (q.live && q.origin === this.p.id && q.bit < LimbBit.PLATE_SH_L && q.mode !== PartMode.FLIGHT && q.mode !== PartMode.SENTRY) return true; return false; }
  /** A friend stands in the line of fire. */
  private friendAhead(w: World, yaw: number, d: number): boolean {
    const s = this.p.s, fx = Math.sin(yaw), fz = Math.cos(yaw), ex = eyeX(s), ez = eyeZ(s);
    for (const o of w.players) {
      if (o === this.p || !o.s.alive || !allied(o.team, this.p.team)) continue;
      const dx = o.s.x - ex, dz = o.s.z - ez, along = dx * fx + dz * fz;
      if (along > 0.3 && along < d && Math.abs(dx * fz - dz * fx) < 0.45 && Math.abs(o.s.y - s.y) < 1.5) return true;
    }
    return false;
  }
  /** Nothing to stand on a step that way. */
  private onEdge(w: World, x: number, z: number): boolean { const s = this.p.s; return w.col.clear(s.x + x * 0.9, s.y + 0.6, s.z + z * 0.9, s.x + x * 0.9, s.y - 1, s.z + z * 0.9); }

  /** Walk the path. Sets `mx`, `mz` (a world direction), or returns true when a special move has taken over the whole command. */
  private follow(w: World, c: Player['cmd']): boolean {
    this.mx = this.mz = 0;
    if (this.hop > 0) {
      // Wedged somewhere: hop off it, whichever way.
      if (--this.hop === 0) this.goTo(this.gx, this.gy, this.gz);
      this.mx = this.hopX; this.mz = this.hopZ;
      if (this.hop % 20 > 14) c.buttons |= Btn.JUMP;
      return false;
    }
    const { path, nav } = this, s = this.p.s;
    if (!this.walking || path.state === 1) return false;
    if (path.state === 3 || path.state === 0) { this.walking = false; this.leaveCover(); this.decideAt = Math.max(this.decideAt, w.tick + sec(0.5)); return false; }
    const last = path.length - 1;
    // Pass nodes already reached, and cut corners where the way is free.
    while (this.step < last) {
      const a = path.nodes[this.step], flat = Math.hypot(nav.x[a] - s.x, nav.z[a] - s.z);
      if (flat < 0.7 && Math.abs(nav.y[a] - s.y) < 0.6 && s.grounded) this.step++; else break;
    }
    if (w.tick % 8 === this.p.id % 8 && s.grounded) {
      for (let j = Math.min(last, this.step + 6); j > this.step; j--) {
        let plain = true;
        for (let i = this.step + 1; i <= j && plain; i++) plain = path.kinds[i] === LinkKind.WALK;
        const n = path.nodes[j];
        if (plain && nav.corner(s.x, s.y, s.z, nav.x[n], nav.y[n], nav.z[n])) { this.step = j; break; }
      }
    }
    // Getting nowhere: try again from here, then give up on this place.
    if (++this.markT % 60 === 0) {
      const moved = Math.hypot(s.x - this.wasX, s.z - this.wasZ) + Math.abs(s.y - this.wasY);
      if (moved < 0.5) { this.stuckTicks += 60; if (++this.stuck > 2) { this.stuck = 0; this.walking = false; this.leaveCover(); this.decideAt = w.tick + 5; return false; } const a = this.rnd() * 6.283; this.hopX = Math.sin(a); this.hopZ = Math.cos(a); this.hop = 35; return false; }
      this.stuck = 0;
      this.wasX = s.x; this.wasY = s.y; this.wasZ = s.z;
    }
    const at = path.nodes[this.step], kind = this.step > 0 ? path.kinds[this.step] : LinkKind.WALK;
    if (kind !== LinkKind.WALK && kind !== LinkKind.STEP) { if (arrived(nav, at, s)) { this.step++; this.tries = 0; } else if (s.rcd > 0 && kind === LinkKind.GRAPPLE && s.rope === Rope.IDLE ? false : ++this.tries > 300) {
      // This jump or climb does not work out for us: everyone goes another way for a while.
      this.tries = 0; this.stuckTicks += 60;
      (this.side.danger ??= new Float32Array(nav.n))[at] = 60;
      this.goTo(this.gx, this.gy, this.gz);
      return false;
    } else { steer(nav, path.nodes[this.step - 1], at, kind, s, c); return true; } }
    let x = nav.x[at], z = nav.z[at];
    if (this.step >= last) { x = this.gx; z = this.gz; }
    const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz);
    if (this.step >= last && path.length > 200 && Math.hypot(this.gx - nav.x[path.nodes[last]], this.gz - nav.z[path.nodes[last]]) > 3) { this.goTo(this.gx, this.gy, this.gz); return false; }
    if (this.step >= last && d < (this.cover >= 0 ? 0.16 : 0.6)) { this.walking = false; this.settled = true; this.out = false; this.peekT = sec(0.25); return false; }
    // Slow down for the last step, so the body stops where it should.
    const k = this.step >= last ? clamp(d / 0.8, 0.25, 1) : 1;
    this.mx = (dx / (d || 1)) * k; this.mz = (dz / (d || 1)) * k;
    if (this.stuck && w.tick % 40 < 3) c.buttons |= Btn.JUMP;
    return false;
  }
  private hop = 0; private hopX = 0; private hopZ = 0;
  private tries = 0;
  private wasX = 0; private wasY = 0; private wasZ = 0;
  get where(): { walking: boolean; path: PathQuery; step: number } { return { walking: this.walking, path: this.path, step: this.step }; }
}

export const strength = (p: Player): number => (p.s.alive ? 0.4 + 0.6 * clamp(p.integrity[bitIndex(LimbBit.TORSO)] / COMBAT.integrity[1], 0, 1) * (p.s.fluid > BODY.low ? 1 : 0.6) : 0);
