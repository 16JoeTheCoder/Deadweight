// Skirmishes played by machines alone, with one of them in the player's place. Run: node shared/test/waves.ts [fights] [first seed]
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { COMPOUND } from '../compound.ts';
import { Phase, Skirmish } from '../skirmish.ts';
import { World } from '../world.ts';

if (!isMainThread) for (const seed of workerData as number[]) {
  const w = new World(COMPOUND), me = w.add(0, COMPOUND.spawn), sk = new Skirmish(w, me, seed);
  sk.squads[0].add(me, sk.nav, 1).leash = 9;
  let t = 0;
  for (; t < 900 * 60 && sk.phase !== Phase.WON && sk.phase !== Phase.LOST; t++) { sk.tick(); w.step(); }
  parentPort!.postMessage([sk.phase === Phase.WON, sk.wave, t / 60]);
} else {
  const n = Number(process.argv[2] ?? 24), from = Number(process.argv[3] ?? 1), threads = Math.min(8, Math.max(1, availableParallelism() - 3)), all: [boolean, number, number][] = [];
  await Promise.all(Array.from({ length: threads }, (_, k) => new Promise<void>((done, fail) => { const t = new Worker(new URL(import.meta.url), { workerData: Array.from({ length: n }, (_, i) => from + i).filter((_, i) => i % threads === k) }); t.on('message', (m) => all.push(m)); t.on('error', fail); t.on('exit', () => done()); })));
  console.log(`${all.filter((a) => a[0]).length}/${n} won; lost in wave ${[1, 2, 3, 4, 5].map((v) => `${v}: ${all.filter((a) => !a[0] && a[1] === v).length}`).join(', ')}; ${(all.reduce((s, a) => s + a[2], 0) / n / 60).toFixed(1)} min`);
}
