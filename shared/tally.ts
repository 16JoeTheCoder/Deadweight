// What everybody did on this run, counted as it happens, and the one award each gets for it at the end.
import { Broke, Ev, Move, Note, isPlate, placeOf, truckOf, type GameEvent } from './contracts.ts';
import { ZKind } from './horde.ts';
import { Seat, T } from './truck.ts';
import { TICK_HZ } from './tuning.ts';
import type { World } from './world.ts';

/** Numbers kept for each body. Seconds, metres, kJ or plain counts. */
export const Stat = {
  SHOTS: 0, HITS: 1, KILLS: 2, HEADS: 3, GIANTS: 4, PILE: 5, LOST: 6, LENT: 7, SAVED: 8, FLOWN: 9, REBUILT: 10, CAUGHT: 11, SCRAP: 12, HONKS: 13, PINGS: 14, JUMPS: 15, RELOADS: 16,
  ROPES: 17, KICKS: 18, ULTS: 19, MENDED: 20, CRASH: 21, DRIVEN: 22, TOP: 23, RIDDEN: 24, IDLE: 25, PINNED: 26, OVERCLOCK: 27, WALKED: 28, HEAD: 29, JUNK: 30, RIGHT: 31, PERFECT: 32, WRONG: 33,
  GUNNED: 34, THROWN: 35, DRY: 36, ALL: 37,
} as const;
export const STATS = 38;

/** The awards, by number: only ever add at the end. `par`: what makes it a fair claim on a half hour's run; `fixed`: does not grow with the length of the run. */
export const AWARDS: readonly { stat: number; par: number; fixed?: boolean; proud?: boolean }[] = [
  { stat: Stat.IDLE, par: 420 }, { stat: Stat.HONKS, par: 12 }, { stat: Stat.REBUILT, par: 3 }, { stat: Stat.FLOWN, par: 3 }, { stat: Stat.CRASH, par: 2500 },
  { stat: Stat.PINNED, par: 14 }, { stat: Stat.SCRAP, par: 60 }, { stat: Stat.OVERCLOCK, par: 90 }, { stat: Stat.LOST, par: 7 }, { stat: Stat.JUMPS, par: 120 },
  { stat: Stat.DRY, par: 14 }, { stat: Stat.RELOADS, par: 70 }, { stat: Stat.PINGS, par: 40 }, { stat: Stat.RIDDEN, par: 1300 }, { stat: Stat.WRONG, par: 6 },
  { stat: Stat.HEAD, par: 80 }, { stat: Stat.WALKED, par: 2600 }, { stat: Stat.JUNK, par: 420 }, { stat: Stat.THROWN, par: 2 }, { stat: Stat.KICKS, par: 30 },
  { stat: Stat.SAVED, par: 3, proud: true }, { stat: Stat.PERFECT, par: 12, proud: true }, { stat: Stat.DRIVEN, par: 14000, proud: true }, { stat: Stat.PILE, par: 60, proud: true }, { stat: Stat.GIANTS, par: 2, proud: true },
  { stat: Stat.HITS, par: 0.6, fixed: true, proud: true }, { stat: Stat.HEADS, par: 30, proud: true }, { stat: Stat.KILLS, par: 130, proud: true }, { stat: Stat.MENDED, par: 5, proud: true }, { stat: Stat.GUNNED, par: 70, proud: true },
  { stat: Stat.LENT, par: 2, proud: true }, { stat: Stat.ULTS, par: 5, proud: true }, { stat: Stat.TOP, par: 118, fixed: true, proud: true }, { stat: Stat.CAUGHT, par: 2, proud: true }, { stat: Stat.ROPES, par: 40, proud: true },
];
const DRIVER = 22, WORST = 4, AIM = 25;
export interface Won { id: number; award: number; n: number }

const EVERY = 6, STEP = EVERY / TICK_HZ;

export class Tally {
  private readonly n = new Float32Array(64 * STATS);
  private readonly w: World;
  private ticks = 0;
  constructor(w: World) { this.w = w; }
  add(id: number, stat: number, by = 1): void { if (id >= 0 && id < 62) this.n[id * STATS + stat] += by; }
  of(id: number, stat: number): number { return this.n[id * STATS + stat]; }
  /** A body handed out again starts from nothing. */
  clear(id: number): void { this.n.fill(0, id * STATS, (id + 1) * STATS); }

  /** Every event of the world comes by here as it is raised. */
  event(e: GameEvent): void {
    const { who, other, bits } = e;
    switch (e.type) {
      case Ev.FIRE: this.add(who, Stat.SHOTS); break;
      case Ev.DRY: this.add(who, Stat.DRY); break;
      case Ev.ZHIT: this.add(who, Stat.HITS); if (other >= 80) this.add(who, Stat.PILE); break;
      case Ev.ZDIE: {
        const kind = bits >> 4, p = this.w.byId(who);
        this.add(who, Stat.KILLS);
        if ((bits & 7) === 0) this.add(who, Stat.HEADS);
        if (kind === ZKind.TRAWLER || kind === ZKind.YOKE || kind === ZKind.LANDSLIDE) this.add(who, Stat.GIANTS);
        if (p?.s.seat && placeOf(p.s.seat) === Seat.GUNNER) this.add(who, Stat.GUNNED);
        break;
      }
      case Ev.SEVER: if (!isPlate(bits)) this.add(who, Stat.LOST); break;
      case Ev.LEND: this.add(other, Stat.LENT); break;
      case Ev.WAKE: this.add(other, Stat.SAVED); break;
      case Ev.POP: if (e.pitch > 0) this.add(who, Stat.FLOWN); break;
      case Ev.SPAWN: if (bits) this.add(who, Stat.REBUILT); break;
      case Ev.NOTE: if (bits === Note.SCRAP) this.add(who, Stat.SCRAP, e.value); break;
      case Ev.EMOTE: this.add(who, Stat.HONKS); break;
      case Ev.MARK: this.add(who, Stat.PINGS); break;
      case Ev.JUMP: this.add(who, Stat.JUMPS); break;
      case Ev.RELOAD: this.add(who, Stat.RELOADS); break;
      case Ev.ROPE_HIT: this.add(who, Stat.ROPES); break;
      case Ev.KICK: this.add(who, Stat.KICKS); break;
      case Ev.ULT: if (!(bits & 1)) this.add(who, Stat.ULTS); break;
      case Ev.BROKE: if (bits & Broke.MENDED) this.add(who, Stat.MENDED); break;
      case Ev.CRASH: { const v = this.w.fleet.list[other]; if (v && v.seats[Seat.DRIVER] >= 0) this.add(v.seats[Seat.DRIVER], Stat.CRASH, e.value); break; }
    }
  }

  tick(): void {
    if (++this.ticks % EVERY) return;
    const { w, n } = this;
    for (const p of w.players) {
      const s = p.s, at = p.id * STATS;
      if (p.team !== 0 || p.id > 61 || !s.alive) continue;
      const c = p.cmd, still = !c.mx && !c.mz && !c.buttons && !c.drive;
      if (still) n[at + Stat.IDLE] += STEP;
      if (s.pinned) n[at + Stat.PINNED] += STEP;
      if (s.junk) n[at + Stat.JUNK] += STEP;
      if (s.move === Move.HEAD || s.move === Move.CARRIED) n[at + Stat.HEAD] += STEP;
      if (s.seat) {
        const v = w.fleet.list[truckOf(s.seat)], place = placeOf(s.seat);
        if (!v) continue;
        const speed = Math.hypot(v.s[T.VX], v.s[T.VZ]);
        if (place === Seat.DRIVER) {
          n[at + Stat.DRIVEN] += speed * STEP; n[at + Stat.TOP] = Math.max(n[at + Stat.TOP], speed * 3.6);
          if (v.s[T.OC] > 0.2) n[at + Stat.OVERCLOCK] += STEP;
        } else if (place !== Seat.GUNNER) n[at + Stat.RIDDEN] += STEP;
      } else n[at + Stat.WALKED] += Math.hypot(s.vx, s.vz) * STEP;
    }
  }

  /** How strong somebody's claim on an award is: 1 is what a good run gives. */
  private claim(id: number, a: number, runs: number): number {
    const { stat, par, fixed } = AWARDS[a], of = (k: number): number => this.of(id, k);
    if (a === AIM) return of(Stat.SHOTS) < 60 ? 0 : of(Stat.HITS) / of(Stat.SHOTS) / par;
    // A good driver gets far without hitting much; a bad one is not the one who drove the furthest.
    if (a === DRIVER) return of(stat) / (par * runs) / (1 + of(Stat.CRASH) / (of(stat) / 8 + 200));
    if (a === WORST) return of(stat) / (par * runs) / (1 + of(Stat.DRIVEN) / (par * runs * 8));
    return of(stat) / (fixed ? par : par * runs);
  }
  private shown(id: number, a: number): number { return a === AIM ? Math.min(100, (100 * this.of(id, Stat.HITS)) / Math.max(1, this.of(id, Stat.SHOTS))) : this.of(id, AWARDS[a].stat); }

  /** One each, all different, the clearest claims first; people choose before machines. */
  awards(): Won[] {
    const runs = Math.max(0.15, this.ticks / (TICK_HZ * 1800)), out: Won[] = [], taken = new Set<number>();
    for (const machines of [false, true]) {
      const left = this.w.players.filter((p) => p.team === 0 && !p.dummy && !!p.brain === machines && p.id < 62).map((p) => p.id);
      while (left.length && taken.size < AWARDS.length) {
        let best = -1, who = left[0], award = 0;
        for (const id of left) for (let a = 0; a < AWARDS.length; a++) if (!taken.has(a)) { const c = this.claim(id, a, runs); if (c > best) { best = c; who = id; award = a; } }
        // Nothing at all to show for it: a machine goes without.
        if (best <= 0) { if (machines) break; if (!taken.has(0)) award = 0; }
        taken.add(award); left.splice(left.indexOf(who), 1);
        out.push({ id: who, award, n: this.shown(who, award) });
      }
    }
    return out;
  }
  /** Told as news, so that everybody hears of it the same way they hear of all else. */
  tell(): void {
    for (const { id, award, n } of this.awards()) {
      const p = this.w.byId(id)!, k = n > 300 ? 100 : 1;
      this.w.event(Ev.NOTE, id, k, Note.AWARD | (award << 8), n / k, p.s.x, p.s.y, p.s.z, 0, 0);
    }
  }
}
