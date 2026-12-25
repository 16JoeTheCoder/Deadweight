// Headless fights: the thinking AI against one that stands and shoots, or against itself with other habits.
// Run: node shared/test/fights.ts [fights] [first seed] [human|robot]
import { STOCK_LOADOUT } from '../gunsmith.ts';
import { Nav } from '../nav.ts';
import { Squad } from '../squad.ts';
import { COMPOUND } from '../compound.ts';
import { YARD } from '../yard.ts';
import { Collider } from '../collide.ts';
import type { Level } from '../contracts.ts';
import { ROGUES } from '../contracts.ts';
import type { Brain } from '../tactics.ts';
import { TICK_HZ } from '../tuning.ts';
import { World } from '../world.ts';

export interface Fight { a: number; b: number; winner: number; seconds: number; stuck: number; ms: number; worst: number }
export interface Setup { human: boolean; /** Bodies on our side and on theirs. */ us?: number; them?: number; limit?: number; level?: Level; /** Our habits. */ brain?: Brain; /** Theirs; leave out for the yardstick that stands and shoots, each on its own. */ foe?: Brain }

const maps = new Map<Level, { nav: Nav; home: Int32Array }>();
function mapOf(level: Level): { nav: Nav; home: Int32Array } {
  let m = maps.get(level);
  if (!m) {
    const nav = new Nav(level, new Collider(level.brushes)), region = nav.region[nav.nearest(level.spawn.x, level.spawn.y, level.spawn.z)], home: number[] = [];
    for (let i = 0; i < nav.n; i++) if (nav.region[i] === region && nav.y[i] < 1.5 && Math.hypot(nav.x[i], nav.z[i]) < 60) home.push(i);
    maps.set(level, m = { nav, home: Int32Array.from(home) });
  }
  return m;
}
export function fight(seed: number, o: Setup): Fight {
  const { human, us = 4, them = 4, limit = 120, level = COMPOUND } = o, w = new World(level), { nav, home } = mapOf(level);
  w.autoRespawn = false;
  const place = (x: number, z: number) => { let best = 0, d0 = Infinity; for (const i of home) { const d = (nav.x[i] - x) ** 2 + (nav.z[i] - z) ** 2 + nav.y[i] ** 2 * 9; if (d < d0) { d0 = d; best = i; } } return best; };
  const teams = human ? [1, 2] : [0, ROGUES], flip = seed & 1, turn = level === COMPOUND ? 0 : (seed * 2.4) % 6.283, cs = Math.cos(turn), sn = Math.sin(turn);
  const squads = [new Squad(seed * 97), ...Array.from({ length: o.foe ? 1 : them }, (_, i) => new Squad(seed * 97 + 1 + i))];
  for (let i = 0; i < Math.max(us, them) * 2; i++) {
    const side = i % 2, j = i >> 1, n = side ? them : us;
    if (j >= n) continue;
    const z0 = side ^ flip ? 30 : -14, x0 = (j - (n - 1) / 2) * 3 + ((seed * 13) % 9) - 4, at = place(x0 * cs + z0 * sn, z0 * cs - x0 * sn), yaw = (side ^ flip ? Math.PI : 0) + turn;
    const p = w.add(teams[side], { x: nav.x[at], y: nav.y[at], z: nav.z[at], yaw });
    w.equip(p, STOCK_LOADOUT);
    const m = squads[side ? (o.foe ? 1 : 1 + j) : 0].add(p, nav, 1, side ? o.foe ?? { hidden: [], links: [] } : o.brain);
    if (side && !o.foe) m.rooted = true;
    // Both know a fight is on, and roughly where.
    const oz = side ^ flip ? -14 : 30;
    m.ox = oz * sn; m.oy = 0; m.oz = oz * cs; m.oddAt = 0;
  }
  const alive = (t: number) => { let c = 0; for (const p of w.players) c += Number(p.team === t && p.s.alive === 1); return c; };
  let ms = 0, worst = 0, t = 0;
  const t0 = performance.now();
  for (; t < limit * TICK_HZ && alive(teams[0]) && alive(teams[1]); t++) {
    const at = performance.now();
    for (const q of squads) q.update(w);
    w.step();
    if (t > 120) worst = Math.max(worst, performance.now() - at);
  }
  ms = performance.now() - t0;
  const a = alive(teams[0]), b = alive(teams[1]);
  return { a, b, winner: a && !b ? 0 : b && !a ? 1 : -1, seconds: t / TICK_HZ, stuck: Math.max(...squads[0].minds.map((m) => m.stuckTicks / TICK_HZ)), ms: ms / t, worst };
}
if (process.argv[1]?.endsWith('fights.ts')) {
  const n = Number(process.argv[2] ?? 40), from = Number(process.argv[3] ?? 1);
  const hand: Brain = { hidden: [], links: [] };
  for (const human of process.argv[4] ? [process.argv[4] === 'human'] : [true, false]) for (const [name, o] of [['stand and shoot', { human }], ['same, yard', { human, level: YARD }], ['hand-tuned habits', { human, foe: hand }]] as [string, Setup][]) {
    const all = Array.from({ length: n }, (_, i) => fight(from + i, o)), wins = all.filter((f) => f.winner === 0).length, lost = all.filter((f) => f.winner === 1).length;
    const mid = (g: (f: Fight) => number) => all.map(g).sort((x, y) => x - y)[n >> 1];
    console.log(`${human ? 'humans' : 'robots'} against ${name}: ${wins}/${n} won, ${lost} lost, ${n - wins - lost} undecided; ${mid((f) => f.seconds).toFixed(0)} s, tick ${mid((f) => f.ms).toFixed(2)} ms, worst ${mid((f) => f.worst).toFixed(1)}; longest stuck ${Math.max(...all.map((f) => f.stuck)).toFixed(0)} s`);
  }
}
