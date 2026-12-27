// How many of the worst fights this machine carries: 1, 2, 3 and 4 rooms at once, each on its own thread like on the server.
// npm run stress -- [minutes for each step, 5] [rooms at most, 4]     Nothing else should be running; the server itself may stay up.
import { Worker } from 'node:worker_threads';
import { cpus } from 'node:os';
import type { FromGame, GameData, RoomLoad } from '../../src/game.ts';
import { Headroom } from '../../src/headroom.ts';

const minutes = Number(process.argv[2] ?? 5), most = Number(process.argv[3] ?? 4), wait = (s: number): Promise<void> => new Promise((r) => setTimeout(r, s * 1000));
const options = (seed: number): GameData['options'] => ({ mode: 'open', rttMs: 0, lossPct: 0, bots: 0, seed, rules: { hurt: false, jams: true, heat: true }, tuning: {}, online: true, open: { seed, trucks: 2, length: 'long', trip: true, dead: true } }) as GameData['options'];
const rooms: Worker[] = [], head = new Headroom();
let loads: RoomLoad[][] = [], out = 0, big = 0, broke = 0;
const rows: string[] = [];
console.log(`${cpus().length} x ${cpus()[0].model}, ${minutes} min for each step`);
await wait(1); const bare = process.memoryUsage().rss / 1e6;
for (let n = 1; n <= most; n++) {
  const w = new Worker(new URL('../../src/game.ts', import.meta.url), { workerData: { options: options(6 + n), gen: 1, seats: [0, 1, 2, 3, 4, 5], stress: true } satisfies GameData, resourceLimits: { maxOldGenerationSizeMb: 256 } }), i = n - 1;
  w.on('message', (m: FromGame) => { if (m.t === 'out') { out += m.data.length; big = Math.max(big, m.data.length); } else if (m.t === 'load') loads[i].push(m); });
  w.on('error', (e) => { broke++; console.error(e); });
  rooms.push(w);
  loads = rooms.map(() => []); await wait(12); loads = rooms.map(() => []); out = big = 0; head.look();
  const t0 = performance.now(); await wait(minutes * 60 - 12);
  const s = (performance.now() - t0) / 1000, { cpu, freeMb } = head.look(), all = loads.flat(), mean = (f: (l: RoomLoad) => number): number => all.reduce((a, l) => a + f(l), 0) / all.length, top = (f: (l: RoomLoad) => number): number => Math.max(...all.map(f));
  const row = [n, mean((l) => l.p50).toFixed(2), mean((l) => l.p99).toFixed(2), top((l) => l.p99).toFixed(2), top((l) => l.worst).toFixed(1), (cpu * 100).toFixed(0), Math.round(process.memoryUsage().rss / 1e6), Math.round(freeMb), Math.round(top((l) => l.heapMb)), Math.round(top((l) => l.bufferMb)), (out / s / n / 6 / 1000).toFixed(1), big].join(' | ');
  rows.push(`| ${row} |`); console.log(rows.at(-1));
}
console.log(`\nBare process ${Math.round(bare)} MB. ${broke} rooms broke.\n\n| Rooms | tick p50 ms | p99 mean | p99 worst 10 s | worst tick | CPU % of the machine | rss MB | free MB | heap MB per room, most | buffers MB | KB/s per player | largest packet |\n|---|---|---|---|---|---|---|---|---|---|---|---|\n${rows.join('\n')}`);
process.exit(broke ? 1 : 0);
