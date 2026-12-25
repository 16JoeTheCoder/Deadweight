// Fighters working together: they tell each other what they see, a leader runs plays, and orders from a player override them.
import { standing } from './arsenal.ts';
import { isDown } from './player.ts';
import { FIRETEAM, Move, Op, allied, machine } from './contracts.ts';
import { Bark, Mind, Role, strength, type Command } from './ai.ts';
import { newAim, solveAim } from './aim.ts';
import { nextSeed, rand } from './math.ts';
import { Out, type Brain } from './tactics.ts';
import type { Nav } from './nav.ts';
import { DT, TICK_HZ } from './tuning.ts';
import type { Player, World } from './world.ts';

export const Play = { NONE: 0, PIN: 1, BOUND: 2, HOLD: 3, FALLBACK: 4, BAIT: 5, RUSH: 6 } as const;
const PLAYS = 7;
/** Ticks between two rounds of radio talk, and how far a shout carries without a leader's radio. */
const TALK = 30, SHOUT = 22;

export class Squad implements Command {
  readonly minds: Mind[] = [];
  readonly claims = new Map<number, number>();
  cx = 0; cz = 0; focus = -1;
  danger: Float32Array | null = null;
  beat = 0;
  private sweep = 0;
  leader = -1;
  play: number = Play.NONE;
  /** Follows a player's orders instead of running plays. */
  readonly ordered: boolean;
  /** Seconds left in this play; seconds without coordination after losing the leader. */
  private left = 0;
  lost = 0;
  private swap = 0;
  private flip = 0;
  private alive = 0;
  private seed: number;
  /** What has worked so far, as survivors saw it: kept between 0.5 and 1.5, so habits shift but nobody turns clairvoyant. */
  readonly trust = new Float64Array(PLAYS).fill(1);
  private readonly byForce: Mind[] = [];

  constructor(seed: number, ordered = false) { this.seed = nextSeed(seed >>> 0); this.ordered = ordered; }
  private rnd(): number { this.seed = nextSeed(this.seed); return rand(this.seed); }

  add(p: Player, nav: Nav, skill = 1, brain?: Brain): Mind {
    const m = new Mind(p, nav, this, this.seed + p.id, brain);
    m.skill = skill;
    this.minds.push(m);
    p.brain = (_, w) => m.drive(w);
    p.fetching = () => (p.brain ? m.fetch : -1);
    if (this.leader < 0) this.leader = p.id;
    return m;
  }
  drop(id: number): void {
    // Nobody fell: somebody else leads, without a word.
    if (this.mind(id)?.p.s.alive) { this.alive = Math.max(0, this.alive - 1); if (id === this.leader) this.leader = this.minds.find((m) => m.p.id !== id && m.p.s.alive)?.p.id ?? -1; }
    const i = this.minds.findIndex((m) => m.p.id === id);
    if (i >= 0) this.minds.splice(i, 1);
    for (const [c, who] of this.claims) if (who === id) this.claims.delete(c);
  }
  mind(id: number): Mind | undefined { return this.minds.find((m) => m.p.id === id); }

  /** A few places every tick: can the enemy we worry about see it? The whole neighbourhood takes a few seconds. */
  private survey(w: World): void {
    const nav = this.minds[0]?.nav, eye = this.minds.find((m) => m.p.s.alive && m.target >= 0), hint = eye ?? this.minds.find((m) => m.p.s.alive && w.tick - m.oddAt < TICK_HZ * 20);
    if (!nav || !hint) return;
    const k = eye ? eye.known[eye.target] : { x: hint.ox, y: hint.oy, z: hint.oz }, d = this.danger ??= new Float32Array(nav.n);
    let rays = 30;
    for (let tries = 600; tries > 0 && rays > 0; tries--) {
      const i = this.sweep = (this.sweep + 7) % nav.n, dx = nav.x[i] - k.x, dz = nav.z[i] - k.z;
      if (dx * dx + dz * dz > 2500) { d[i] *= 0.7; continue; }
      rays--;
      d[i] = w.col.clear(k.x, k.y + 1.5, k.z, nav.x[i], nav.y[i] + 1.1, nav.z[i]) ? 0.45 : 0;
    }
  }

  /** Call every tick; most of it happens every half second. */
  update(w: World): void {
    if (!this.minds[0]?.rooted) this.survey(w);
    if (w.tick % TALK !== this.seed % TALK) return;
    const dt = TALK * DT;
    let n = 0, x = 0, z = 0;
    for (const m of this.minds) if (m.p.s.alive) { n++; x += m.p.s.x; z += m.p.s.z; }
    if (!n) { this.alive = 0; return; }
    this.cx = x / n; this.cz = z / n;
    // Losing the leader leaves everyone on their own for a while; then somebody takes over.
    if (!this.mind(this.leader)?.p.s.alive) {
      if (this.lost <= 0) { this.lost = 9; this.play = Play.NONE; for (const m of this.minds) if (!this.ordered) m.role = Role.FREE; this.say(w, Bark.LEADER_DOWN); }
      else if ((this.lost -= dt) <= 0) this.leader = this.minds.find((m) => m.p.s.alive)!.p.id;
    } else this.lost = 0;
    if (n < this.alive) {
      this.say(w, Bark.MAN_DOWN);
      this.trust[this.play] = Math.max(0.5, this.trust[this.play] * 0.8);
      this.left = Math.min(this.left, 1);
    }
    this.alive = n;
    this.talk(w);
    this.rescue(w);
    if (!this.ordered && this.lost <= 0) this.lead(w, dt, n);
  }
  private say(w: World, bark: number): void { const m = this.minds.find((q) => q.p.s.alive); m?.bark(w, bark, 2); }

  /** Send the nearest free hand for a friend's head, or to start somebody up again. */
  private rescue(w: World): void {
    const team = this.minds[0].p.team;
    if (!allied(team, 0) && !machine(team)) return;
    for (const o of w.players) {
      if (!o.s.alive || o.s.on || !allied(o.team, team) || !(o.s.move === Move.HEAD || (machine(o.team) && isDown(o.s))) || w.players.some((p) => (p.fetching?.() ?? -1) === o.id)) continue;
      let best = 45, who: Mind | null = null;
      for (const m of this.minds) {
        if (m.fetch >= 0 || !standing(m.p) || (m.target >= 0 && w.tick - m.known[m.target].at < TICK_HZ * 3)) continue;
        const d = Math.hypot(m.p.s.x - o.s.x, m.p.s.z - o.s.z);
        if (d < best) { best = d; who = m; }
      }
      if (who) who.fetch = o.id;
    }
  }

  /** Pass on sightings: over the radio while there is a leader, by shouting otherwise. What is told is as old as when it was seen. */
  private talk(w: World): void {
    const count = new Map<number, number>();
    for (const a of this.minds) {
      if (!a.p.s.alive) continue;
      for (const o of w.players) {
        const k = a.known[o.id];
        if (allied(o.team, a.p.team) || k.aware < 0.7 || w.tick - k.at > TICK_HZ * 3) continue;
        if (k.visible) count.set(o.id, (count.get(o.id) ?? 0) + 1);
        for (const b of this.minds) {
          if (b === a || !b.p.s.alive || (this.lost > 0 && Math.hypot(a.p.s.x - b.p.s.x, a.p.s.z - b.p.s.z) > SHOUT)) continue;
          b.tell(o.id, k.x, k.y, k.z, k.at, k.visible ? 0.9 : 0.6);
        }
      }
    }
    // Fire on whoever is most exposed.
    let best = 0;
    this.focus = -1;
    for (const [id, c] of count) if (c > best) { best = c; this.focus = id; }
  }

  private lead(w: World, dt: number, n: number): void {
    const boss = this.mind(this.leader)!, k = boss.target >= 0 ? boss.known[boss.target] : null;
    if (!k) { if (this.play !== Play.NONE) { this.play = Play.NONE; for (const m of this.minds) { m.role = Role.FREE; m.leash = m.holdFire = 0; } } return; }
    this.left -= dt; this.swap -= dt;
    if (this.left <= 0) this.choose(w, n, Math.hypot(k.x - this.cx, k.z - this.cz));
    if (this.play === Play.BOUND && this.swap <= 0) { this.swap = 4 + this.rnd() * 2; this.flip ^= 1; this.byForce.forEach((m, i) => { m.role = (i & 1) === this.flip ? Role.ADVANCE : Role.SUPPRESS; }); }
    // The bait is taken, or was not: spring the trap.
    if (this.play === Play.BAIT && (this.left < 1 || this.byForce.some((m) => m.pinned > 0.5))) for (const m of this.minds) m.holdFire = 0;
  }

  private choose(w: World, n: number, d: number): void {
    // Whatever survived until now worked a little.
    this.trust[this.play] = Math.min(1.5, this.trust[this.play] * 1.08);
    let ours = 0, foes = 0;
    for (const m of this.minds) ours += strength(m.p);
    const boss = this.mind(this.leader)!;
    for (const o of w.players) if (!allied(o.team, boss.p.team) && o.s.alive && w.tick - boss.known[o.id].at < TICK_HZ * 10) foes++;
    const odds = ours / Math.max(1, foes), hurtShare = 1 - ours / n;
    // Even odds are for trading shots from cover; crossing open ground is for when we have the upper hand.
    const upper = odds > 1.25;
    const want = [0, n > 1 ? (upper ? 1.3 : 0.35) : 0, n > 2 ? (upper ? 1 : 0.15) : 0, upper ? 0.2 : 1.4, odds < 0.6 || hurtShare > 0.5 ? 1 : 0.03, n > 2 && d > 18 && !upper ? 0.3 : 0, odds > 1.9 ? 1.4 : 0];
    let sum = 0;
    for (let i = 1; i < PLAYS; i++) sum += want[i] = (want[i] + 0.05) * boss.tactics.times(Out.PLAY + i - 1, 8) * this.trust[i] * (i === this.play ? 0.5 : 1);
    let r = this.rnd() * sum, pick: number = Play.PIN;
    for (let i = 1; i < PLAYS; i++) { r -= want[i]; if (r <= 0) { pick = i; break; } }
    this.play = pick;
    this.left = pick === Play.FALLBACK ? 7 : 9 + this.rnd() * 7;
    const list = this.byForce;
    list.length = 0;
    for (const m of this.minds) if (m.p.s.alive) { m.leash = m.holdFire = 0; list.push(m); }
    list.sort((a, b) => strength(b.p) - strength(a.p) || a.p.id - b.p.id);
    list.forEach((m, i) => {
      m.role = pick === Play.PIN ? (i % 2 ? Role.SUPPRESS : Role.FLANK) : pick === Play.HOLD ? Role.HOLD : pick === Play.FALLBACK ? (i === 0 ? Role.SUPPRESS : Role.FALLBACK) : pick === Play.RUSH ? Role.ADVANCE : pick === Play.BAIT ? (i === 0 ? Role.ADVANCE : Role.HOLD) : i & 1 ? Role.SUPPRESS : Role.ADVANCE;
      if (pick === Play.BAIT && i > 0) m.holdFire = 20;
    });
    this.swap = 4;
    boss.bark(w, [0, Bark.FLANKING, Bark.PUSHING, Bark.HOLDING, Bark.FALLING_BACK, Bark.BAITING, Bark.PUSHING][pick], 3);
  }

  // ---------------------------------------------------------------- orders from a player

  /** Everyone stays round a moving point until told otherwise. */
  followed: Player | null = null;
  order(w: World, op: number, x: number, y: number, z: number, foe: number, from: Player): void {
    let i = 0;
    this.followed = op === Op.ORDER_FOLLOW || op === Op.ORDER_REGROUP ? from : null;
    const live = this.minds.filter((m) => m.p.s.alive);
    for (const m of live) {
      const a = (i++ / Math.max(1, live.length)) * 6.283, s = m.p.s;
      m.holdFire = 0; m.low = false;
      m.role = Role.HOLD; m.leash = 5; m.ax = x; m.ay = y; m.az = z;
      if (foe >= 0) { const o = w.byId(foe)!.s; m.tell(foe, o.x, o.y, o.z, w.tick, 0.95); }
      switch (op) {
        case Op.ORDER_MOVE: case Op.ORDER_GRAPPLE: m.role = Role.MOVE; m.leash = 3; m.goTo(x + Math.cos(a) * 1.3, y, z + Math.sin(a) * 1.3); break;
        case Op.ORDER_COVER: m.leash = 8; m.goTo(x + Math.cos(a) * 1.3, y, z + Math.sin(a) * 1.3); break;
        case Op.ORDER_HOLD: m.ax = s.x; m.ay = s.y; m.az = s.z; break;
        case Op.ORDER_SUPPRESS: m.role = Role.SUPPRESS; m.ax = s.x; m.ay = s.y; m.az = s.z; m.leash = 12; if (foe < 0) this.mark(w, m, x, y, z); break;
        case Op.ORDER_FLANK: m.role = Role.FLANK; m.leash = 0; if (foe < 0) this.mark(w, m, x, y, z); break;
        case Op.ORDER_BREACH: m.role = Role.ADVANCE; m.leash = 6; m.goTo(x + Math.cos(a), y, z + Math.sin(a)); break;
        case Op.ORDER_FOLLOW: m.role = Role.FOLLOW; m.leash = 9; break;
        case Op.ORDER_REGROUP: m.role = Role.FOLLOW; m.leash = 5; m.goTo(from.s.x, from.s.y, from.s.z); break;
        case Op.ORDER_RECOVER: m.role = Role.HOLD; m.ax = s.x; m.ay = s.y; m.az = s.z; m.leash = 8; break;
      }
    }
    live[0]?.bark(w, op === Op.ORDER_SUPPRESS ? Bark.PINNING : op === Op.ORDER_FLANK ? Bark.FLANKING : op === Op.ORDER_RECOVER ? Bark.RECOVERING : op === Op.ORDER_HOLD ? Bark.HOLDING : Bark.ROGER, 0);
  }
  /** "Shoot at that place": the nearest enemy to it that anyone has heard of. */
  private mark(w: World, m: Mind, x: number, y: number, z: number): void { m.ox = x; m.oy = y; m.oz = z; m.oddAt = w.tick; }
  /** Keep the leash on whoever is being followed. */
  private pace = 0;
  keepUp(): void {
    const f = this.followed;
    if (!f) return;
    for (const m of this.minds) { m.ax = f.s.x; m.ay = f.s.y; m.az = f.s.z; }
    if (++this.pace % 15) return;
    // Quiet, they stay close and as low as whoever they follow, and nobody fires first. In a fight they spread out and half of them go round the side.
    let fight = f.s.sinceShot < 4;
    for (const m of this.minds) if (m.p.s.alive && (m.p.s.sinceShot < 4 || m.pinned > 0.15 || m.p.s.fluid < 0.6)) fight = true;
    const sneak = !fight && f.s.height < 1.5;
    let i = 0;
    for (const m of this.minds) {
      if (!m.p.s.alive) continue;
      const trouble = m.target >= 0 && fight;
      m.low = sneak; m.holdFire = sneak ? 8 : 0;
      m.leash = trouble ? 18 : 6;
      m.role = trouble && i++ % 2 ? Role.FLANK : Role.FOLLOW;
    }
  }
}

const aim = newAim();
/** Where a player's order points: along their own aim. `group`: 0 all, 1 the machines, 2 the fireteam. */
export function command(w: World, squads: readonly Squad[], from: Player, op: number, group: number): void {
  const s = from.s, seen = w.lookFrom(from);
  solveAim(s, s.yaw, s.pitch, w.col, seen, aim);
  // A wall or an enemy in mid-air is not a place to stand: drop to the floor in front of it.
  const back = 0.6 / Math.max(1, Math.hypot(aim.x - s.x, aim.z - s.z)), x = aim.x + (s.x - aim.x) * back, z = aim.z + (s.z - aim.z) * back;
  const foe = aim.who >= 0 && !allied(w.byId(aim.who)!.team, from.team) ? aim.who : -1, y = w.floor(x, aim.y + 0.3, z);
  for (const q of squads) {
    const people = q.minds[0]?.p.team === FIRETEAM;
    if (group === 0 || (group === 1 && !people) || (group === 2 && people)) q.order(w, op, x, y, z, foe, from);
  }
}
