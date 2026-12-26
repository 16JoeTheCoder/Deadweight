// NEAT: evolves the small networks in shared/brains.ts, offline. Run: node shared/train/neat.ts human|robot [generations] [workers]
// Kept on a short leash: it starts from "change nothing", outputs are bounded in tactics.ts, big networks pay for their size,
// and the winner is only kept if it beats the hand-tuned habits on maps it has never seen.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { COMPOUND } from '../compound.ts';
import type { Level } from '../contracts.ts';
import { nextSeed, rand } from '../math.ts';
import { In, NOTHING, Out, type Brain } from '../tactics.ts';
import { fight, type Fight, type Setup } from '../test/fights.ts';
import { YARD } from '../yard.ts';
import { makeLeg, type LegKind } from '../gen/leg.ts';

interface Job { id: number; brain: Brain; foe: Brain | null; seed: number; human: boolean; map: number; us: number; them: number }
/** Generated legs of every kind, so habits are learned for ground in general. Training rotates through the first ones; the final exam uses only the last ones. */
const KINDS: LegKind[] = ['town', 'wadi', 'depot', 'checkpoint', 'ambush'], LEARN = 20, EXAM = 10;
const maps = new Map<number, Level>();
function mapNo(i: number): Level {
  if (i === 0) return COMPOUND;
  if (i === 1) return YARD;
  let l = maps.get(i);
  if (!l) maps.set(i, l = makeLeg(4000 + i * 17, i % 7, KINDS[i % 5], (i >> 1) % 2 ? 1 : 2).level);
  return l;
}

if (!isMainThread) {
  parentPort!.on('message', (j: Job) => {
    const o: Setup = { human: j.human, brain: j.brain, foe: j.foe ?? undefined, level: mapNo(j.map), us: j.us, them: j.them, limit: 90 };
    parentPort!.postMessage({ id: j.id, r: fight(j.seed, o) });
  });
} else await main();

/** A win is worth most; bodies left and speed break ties, so there is always a slope to climb. */
function worth(r: Fight, us: number, them: number): number { return (r.winner === 0 ? 1 : r.winner === 1 ? 0 : 0.25) + 0.25 * (r.a / us - r.b / them); }

interface Gene { from: number; to: number; w: number; on: boolean; no: number }
interface Genome { genes: Gene[]; fit: number; shared: number }

async function main(): Promise<void> {
  const human = process.argv[2] !== 'robot', GENS = Number(process.argv[3] ?? 40), WORKERS = Number(process.argv[4] ?? 6), POP = 48;
  let seed = human ? 77 : 78;
  const rnd = (): number => { seed = nextSeed(seed); return rand(seed); };
  const gauss = (): number => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(6.283 * rnd());

  const waiting = new Map<number, (r: Fight) => void>(), queue: Job[] = [], idle: Worker[] = [];
  let next = 0;
  const pump = (): void => { while (idle.length && queue.length) idle.pop()!.postMessage(queue.shift()); };
  const crew = Array.from({ length: WORKERS }, () => {
    const w = new Worker(new URL(import.meta.url));
    w.on('message', ({ id, r }: { id: number; r: Fight }) => { waiting.get(id)!(r); waiting.delete(id); idle.push(w); pump(); });
    idle.push(w);
    return w;
  });
  const play = (j: Omit<Job, 'id' | 'human'>): Promise<Fight> => new Promise((done) => { const id = next++; waiting.set(id, done); queue.push({ ...j, id, human }); pump(); });

  // Innovation numbers: the same new link or split gets the same number everywhere.
  const numbers = new Map<string, number>(), splits = new Map<string, number>();
  const FIRST = In.COUNT + Out.COUNT;
  const number = (a: number, b: number): number => { const k = `${a}>${b}`; let n = numbers.get(k); if (n === undefined) numbers.set(k, n = numbers.size); return n; };
  const nodesOf = (g: Genome): number[] => [...new Set(g.genes.flatMap((q) => [q.from, q.to]))].filter((n) => n >= FIRST);
  /** Hidden nodes in working order, or null when there is a loop. */
  const sorted = (genes: Gene[]): number[] | null => {
    const left = new Set(genes.flatMap((q) => [q.from, q.to]).filter((n) => n >= FIRST)), out: number[] = [];
    while (left.size) {
      const free = [...left].filter((n) => !genes.some((q) => q.on && q.to === n && left.has(q.from))).sort((a, b) => a - b);
      if (!free.length) return null;
      for (const n of free) { left.delete(n); out.push(n); }
    }
    return out;
  };
  const brainOf = (g: Genome): Brain => ({ hidden: sorted(g.genes) ?? [], links: g.genes.filter((q) => q.on).map((q) => [q.from, q.to, Math.round(q.w * 1000) / 1000]) });

  const addLink = (g: Genome): void => {
    const hid = nodesOf(g), pick = (l: number[]) => l[Math.floor(rnd() * l.length)];
    for (let i = 0; i < 20; i++) {
      const a = pick([...Array(In.COUNT).keys(), ...hid]), b = pick([...Array.from({ length: Out.COUNT }, (_, k) => In.COUNT + k), ...hid]);
      if (a === b || g.genes.some((q) => q.from === a && q.to === b)) continue;
      const gene = { from: a, to: b, w: gauss() * 0.7, on: true, no: number(a, b) };
      if (sorted([...g.genes, gene])) { g.genes.push(gene); return; }
    }
  };
  const addNode = (g: Genome): void => {
    const on = g.genes.filter((q) => q.on);
    if (!on.length || nodesOf(g).length >= 8) return;
    const q = on[Math.floor(rnd() * on.length)], k = `${q.from}>${q.to}`;
    let n = splits.get(k);
    if (n === undefined || g.genes.some((x) => x.to === n)) splits.set(k, n = FIRST + Math.max(-1, ...splits.values().map((v) => v - FIRST)) + 1);
    q.on = false;
    g.genes.push({ from: q.from, to: n, w: 1, on: true, no: number(q.from, n) }, { from: n, to: q.to, w: q.w, on: true, no: number(n, q.to) });
  };
  const mutate = (g: Genome): Genome => {
    for (const q of g.genes) if (rnd() < 0.7) q.w = rnd() < 0.08 ? gauss() : Math.max(-3, Math.min(3, q.w + gauss() * 0.25));
    if (rnd() < 0.35) addLink(g);
    if (rnd() < 0.08) addNode(g);
    if (rnd() < 0.08 && g.genes.length > 1) g.genes.splice(Math.floor(rnd() * g.genes.length), 1);
    return g;
  };
  const cross = (a: Genome, b: Genome): Genome => {
    const other = new Map(b.genes.map((q) => [q.no, q])), genes = a.genes.map((q) => { const o = other.get(q.no); return { ...(o && rnd() < 0.5 ? o : q) }; });
    return { genes: sorted(genes) ? genes : a.genes.map((q) => ({ ...q })), fit: 0, shared: 0 };
  };
  const apart = (a: Genome, b: Genome): number => {
    const other = new Map(b.genes.map((q) => [q.no, q.w]));
    let same = 0, dw = 0;
    for (const q of a.genes) { const w = other.get(q.no); if (w !== undefined) { same++; dw += Math.abs(w - q.w); } }
    return (a.genes.length + b.genes.length - 2 * same) / Math.max(6, a.genes.length, b.genes.length) + 0.4 * (same ? dw / same : 0);
  };
  /** The same mix for everybody: the yardstick, the hand-tuned habits, and the best so far; even numbers and outnumbered; both ends of both maps. */
  let rival: Brain = NOTHING;
  const trial = async (b: Brain, from: number, n: number, where: number[], only?: 'stand' | 'hand'): Promise<number> => {
    const all: Promise<number>[] = [];
    for (let i = 0; i < n; i++) {
      const k = i >> 1, foe = only === 'stand' ? null : only === 'hand' ? NOTHING : k % 4 === 0 ? null : k % 4 === 3 ? rival : NOTHING, them = !only && k % 5 === 4 ? 5 : 4;
      all.push(play({ brain: b, foe, seed: from + i, map: where[k % where.length], us: 4, them }).then((r) => (only ? Number(r.winner === 0) : worth(r, 4, them))));
    }
    return (await Promise.all(all)).reduce((x, y) => x + y, 0) / n;
  };

  let pop: Genome[] = Array.from({ length: POP }, (_, i) => { const g: Genome = { genes: [], fit: 0, shared: 0 }; for (let k = 0; k < (i ? 2 + (i % 4) : 0); k++) addLink(g); return g; });
  let limit = 1.1;
  const champions: Genome[] = [];
  for (let gen = 0; gen < GENS; gen++) {
    // Six maps a generation, never the same six twice running.
    const from = 100_000 + gen * 1000, t0 = Date.now(), today = Array.from({ length: 6 }, (_, i) => (gen * 6 + i * 7) % LEARN);
    await Promise.all(pop.map(async (g) => { g.fit = (await trial(brainOf(g), from, 24, today)) - g.genes.filter((q) => q.on).length * 0.0015; }));
    pop.sort((a, b) => b.fit - a.fit);
    const species: Genome[][] = [];
    for (const g of pop) { const s = species.find((q) => apart(q[0], g) < limit); if (s) s.push(g); else species.push([g]); }
    limit += species.length > 8 ? 0.1 : species.length < 5 ? -0.1 : 0;
    const low = pop[pop.length - 1].fit;
    const share = species.map((s) => s.reduce((x, g) => x + (g.fit - low + 0.01), 0) / s.length), total = share.reduce((x, y) => x + y, 0);
    champions.push(structuredClone(pop[0]));
    if (gen % 4 === 3) rival = brainOf(pop[0]);
    console.log(`${human ? 'human' : 'robot'} ${gen}: best ${pop[0].fit.toFixed(3)} middle ${pop[POP >> 1].fit.toFixed(3)} links ${pop[0].genes.filter((q) => q.on).length} species ${species.length} ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    const young: Genome[] = species.filter((s) => s.length > 2).map((s) => structuredClone(s[0]));
    species.forEach((s, i) => {
      const parents = s.slice(0, Math.max(1, Math.ceil(s.length * 0.4))), n = Math.round((share[i] / total) * (POP - 4));
      for (let k = 0; k < n && young.length < POP; k++) { const a = parents[Math.floor(rnd() * parents.length)], b = parents[Math.floor(rnd() * parents.length)]; young.push(mutate(a === b || rnd() < 0.3 ? structuredClone(a) : a.fit >= b.fit ? cross(a, b) : cross(b, a))); }
    });
    while (young.length < POP) young.push(mutate(structuredClone(pop[Math.floor(rnd() * 8)])));
    pop = young;
  }
  // One lucky generation proves nothing: the last champions meet again on many more fights, then the best on fights nobody has seen.
  const late = champions.slice(-12);
  const again = await Promise.all(late.map((g) => trial(brainOf(g), 900_000, 200, Array.from({ length: LEARN }, (_, i) => i))));
  const best = brainOf(late[again.indexOf(Math.max(...again))]);
  const exam = Array.from({ length: EXAM }, (_, i) => LEARN + i);
  rival = NOTHING;
  const [a0, a1, h, m0, m1] = await Promise.all([trial(NOTHING, 5_000_000, 400, exam, 'stand'), trial(best, 5_000_000, 400, exam, 'stand'), trial(best, 6_000_000, 400, exam, 'hand'), trial(NOTHING, 7_000_000, 400, exam), trial(best, 7_000_000, 400, exam)]);
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
  console.log(`unseen maps: stand and shoot ${pct(a0)} -> ${pct(a1)}; against hand-tuned ${pct(h)}; mixed score ${m0.toFixed(3)} -> ${m1.toFixed(3)}`);
  const kept = m1 > m0 + 0.02 && a1 >= a0 - 0.02;
  console.log(kept ? 'kept' : 'not better: thrown away', JSON.stringify(best));
  const out = process.argv[5];
  if (kept && out) { const all = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : {}; all[human ? 'human' : 'robot'] = best; writeFileSync(out, JSON.stringify(all)); }
  await Promise.all(crew.map((w) => w.terminate()));
}
