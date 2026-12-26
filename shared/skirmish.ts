// Skirmish: your machines and a fireteam against waves of people, with a locker to go back to.
import { Ev, FIRETEAM, Kit, Op, Upgrade, allied } from './contracts.ts';
import { PRESETS, STOCK, encode, loadout, type Loadout } from './gunsmith.ts';
import { nextSeed, rand } from './math.ts';
import { Nav } from './nav.ts';
import { Squad, command } from './squad.ts';
import { DT, TICK_HZ } from './tuning.ts';
import { isHead, standing } from './arsenal.ts';
import type { Player, World } from './world.ts';

/** What `Ev.MODE` carries: phase in `value`, wave in `bits`, enemies left in `other`, seconds to the next phase in `x`, waves in all in `y`. */
export const Phase = { READY: 0, FIGHT: 1, PAUSE: 2, WON: 3, LOST: 4 } as const;
/** Seconds until a machine whose head was destroyed is rebuilt, and how long bare heads may hold out before all is lost. */
const BACK = 20, ALONE = 45;
/** Who comes along with each wave: 1 a scrap hunter, 2 a jammer, 3 rockets, 4 a marksman. */
const GUESTS = [[], [1], [1, 4], [3, 2, 4], [3, 1, 2, 4, 3]];
const EARNED = [Upgrade.ACTUATORS, Upgrade.OPTICS, Upgrade.SHIELD];
const WAVES = [6, 9, 12, 15, 18], CAP = 16, FRIENDS = 3, FIRETEAM_SIZE = 4;

const kit = (long: number, other: number): Loadout => loadout([encode(PRESETS[long].build), encode(PRESETS[other].build), encode(STOCK[2])])!;
const KITS = [kit(3, 6), kit(3, 6), kit(4, 6), kit(5, 6)], MARKSMAN = kit(7, 5);

export class Skirmish {
  readonly w: World;
  readonly nav: Nav;
  /** The player's machines, the fireteam, then two enemy squads. */
  readonly squads: Squad[];
  wave = 0;
  phase: number = Phase.READY;
  private timer = 8;
  private left = -1;
  private owed = 0;
  private seed: number;
  skill = 0.66;
  /** The body the player drives: respawns and "all lost" look at the whole team. */
  onLost: ((p: Player) => boolean) | null = null;

  constructor(w: World, me: Player, seed: number) {
    this.w = w; this.seed = nextSeed(seed);
    this.nav = new Nav(w.level, w.col);
    const at = this.nav.nearest(w.level.spawn.x, w.level.spawn.y, w.level.spawn.z), can = this.nav.cameFrom(at);
    for (let i = 0; i < this.nav.n; i++) if (can[i] && this.nav.byFoot[i] && Math.hypot(this.nav.x[i], this.nav.z[i]) < 75 && this.nav.y[i] < 3) this.doors.push(i);
    w.freeGuns = false;
    w.autoRespawn = false;
    this.squads = [new Squad(seed + 1, true), new Squad(seed + 2, true), new Squad(seed + 3), new Squad(seed + 4)];
    for (let i = 0; i < FRIENDS; i++) this.squads[0].add(w.add(0, this.beside(me.spawn, i)), this.nav, 0.85);
    for (let i = 0; i < FIRETEAM_SIZE; i++) this.squads[1].add(w.add(FIRETEAM, this.beside(me.spawn, i + FRIENDS)), this.nav, 0.7);
    for (const q of this.squads.slice(0, 2)) q.order(w, Op.ORDER_FOLLOW, 0, 0, 0, -1, me);
    w.onOp = (p, op, arg) => { if (op >= Op.ORDER_MOVE && op <= Op.ORDER_RECOVER) command(w, this.squads.slice(0, 2), p, op, arg); };
    this.tell();
  }
  private barred = 0;
  private readonly doors: number[] = [];
  private rnd(): number { this.seed = nextSeed(this.seed); return rand(this.seed); }
  private beside(s: Player['spawn'], i: number): Player['spawn'] { return { x: s.x + (i % 4) * 1.4 - 2.1, y: s.y, z: s.z - 1.5 - Math.floor(i / 4) * 1.5, yaw: s.yaw }; }
  private get foes(): number { let n = 0; for (const p of this.w.players) n += Number(p.team === 1 && p.s.alive === 1); return n; }
  private tell(): void { this.w.event(Ev.MODE, 0, Math.min(255, Math.max(0, this.left)), this.wave, this.phase, Math.max(0, this.timer), WAVES.length, 0, 0, 0); }

  /** Somewhere to walk in from: far from everyone on our side and out of their sight. */
  private entry(): Player['spawn'] | null {
    const { nav, w, doors } = this;
    let far = 14, last = -1;
    for (let tries = 0; tries < 60; tries++) {
      const i = doors[Math.floor(this.rnd() * doors.length)];
      let ok = true, room = 99;
      for (const p of w.players) {
        const dx = p.s.x - nav.x[i], dz = p.s.z - nav.z[i], d = Math.hypot(dx, dz);
        if (p.s.alive && allied(p.team, 0)) room = Math.min(room, d); else if (p.s.alive && d < 1.2) room = 0;
        if (allied(p.team, 0) ? p.s.alive && (d < 28 || (d < 80 && w.col.clear(p.s.x, p.s.y + 1.7, p.s.z, nav.x[i], nav.y[i] + 1.5, nav.z[i]))) : p.s.alive && d < 1.2) ok = false;
      }
      if (room > far) { far = room; last = i; }
      if (ok) return { x: nav.x[i], y: nav.y[i], z: nav.z[i], yaw: Math.atan2(-nav.x[i], -nav.z[i]) };
    }
    // Everything is watched. Wait a little, then come in at the far end anyway.
    if (++this.barred > 9 && last >= 0) { this.barred = 0; return { x: nav.x[last], y: nav.y[last], z: nav.z[last], yaw: Math.atan2(-nav.x[last], -nav.z[last]) }; }
    return null;
  }
  private bring(): void {
    const at = this.entry();
    if (!at) return;
    const { w } = this, gone = w.players.find((p) => p.team === 1 && !p.s.alive && w.tick - p.fell > TICK_HZ * 6);
    const q = this.squads[2 + (this.owed & 1)];
    if (gone) { for (const s of this.squads) s.drop(gone.id); w.remove(gone.id); }
    const p = w.add(1, at), skill = this.skill * (1 + this.wave * 0.05);
    const guest = GUESTS[this.wave - 1][WAVES[this.wave - 1] - this.owed] ?? 0;
    w.equip(p, guest === 4 ? MARKSMAN : KITS[Math.floor(this.rnd() * KITS.length)]);
    const m = q.add(p, this.nav, skill);
    p.s.gear |= guest === 1 ? Kit.HUNTER : guest === 2 ? Kit.JAMMER : guest === 3 ? Kit.ROCKET : 0;
    if (guest === 1) m.exit = at;
    if (guest === 4) m.far = 40;
    // They came for a reason: roughly where the noise is.
    const goal = w.players.find((o) => o.team === 0 && o.s.alive);
    if (goal) { m.ox = goal.s.x + (this.rnd() - 0.5) * 14; m.oy = goal.s.y; m.oz = goal.s.z + (this.rnd() - 0.5) * 14; m.oddAt = w.tick; m.hunt = 5; }
    this.owed--;
  }

  /** Seconds since any of our machines stood on its feet. */
  private alone = 0;
  /** True death: twenty seconds, then a new body at the locker. */
  private returns(): void {
    const { w } = this, home = w.level.resupply?.[0];
    let up = 0;
    for (const p of w.players) {
      if (p.team !== 0) continue;
      if (standing(p)) up++;
      else if (!p.s.alive && w.tick - p.fell > BACK * TICK_HZ && home) this.rebuild(p);
    }
    this.alone = up ? 0 : this.alone + DT;
  }
  private reward(p: Player): void {
    let all = 0;
    for (let i = 0; i < Math.min(this.wave, EARNED.length); i++) all |= EARNED[i];
    if (p.brain) p.s.gear |= all; else p.due = all & ~p.s.gear;
  }
  private rebuild(p: Player): void {
    const { w, nav } = this, h = w.level.resupply![0], i = nav.nearest(h.x + (this.rnd() - 0.5) * 3, h.y, h.z + 1 + this.rnd() * 1.5);
    this.w.arsenal.plug(p, i < 0 ? h.x : nav.x[i], i < 0 ? h.y : nav.y[i] + 0.02, i < 0 ? h.z : nav.z[i], w.level.spawn.yaw);
    this.reward(p);
    for (const q of this.squads) q.mind(p.id)?.reset();
  }

  /** Before the world steps. */
  tick(): void {
    const { w } = this;
    if (this.phase < Phase.WON) this.returns();
    for (const q of this.squads) q.update(w);
    this.squads[0].keepUp(); this.squads[1].keepUp();
    if (this.phase >= Phase.WON) return;
    if (this.phase !== Phase.FIGHT) {
      const before = Math.ceil(this.timer);
      this.timer -= DT;
      if (this.timer <= 0) { this.wave++; this.owed = WAVES[this.wave - 1]; this.phase = Phase.FIGHT; this.timer = 0; } else if (Math.ceil(this.timer) !== before && before <= 5) this.tell();
    } else {
      if (this.owed > 0 && w.tick % 20 === 0 && this.foes < CAP) this.bring();
      // Stragglers come looking, so a wave always ends.
      if (w.tick % (TICK_HZ * 20) === 0) for (const q of this.squads.slice(2)) for (const m of q.minds) if (m.target < 0) { const o = w.players.find((p) => allied(p.team, 0) && p.s.alive); if (o) { m.ox = o.s.x; m.oy = o.s.y; m.oz = o.s.z; m.oddAt = w.tick; m.hunt = 5; } }
    }
    const left = this.phase === Phase.FIGHT ? this.owed + this.foes : 0;
    if (this.phase === Phase.FIGHT && left === 0) {
      this.phase = this.wave === WAVES.length ? Phase.WON : Phase.PAUSE;
      this.timer = this.phase === Phase.PAUSE ? 18 : 0;
      this.left = 0;
      // The dead of our side are replaced at the locker while it is quiet.
      if (this.phase === Phase.PAUSE) for (const p of w.players) if (allied(p.team, 0) && (!p.s.alive || (isHead(p) && p.brain))) w.respawn(p);
      // Each wave beaten earns the machines an upgrade: yours waits at the locker, theirs is fitted at once.
      if (this.phase === Phase.PAUSE) for (const p of w.players) if (p.team === 0) this.reward(p);
      this.tell();
    } else if (left !== this.left) { this.left = left; this.tell(); }
    if (this.alone > ALONE || !w.players.some((p) => p.team === 0 && p.s.alive)) { this.phase = Phase.LOST; this.tell(); }
  }
}
