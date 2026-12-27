// The worst fight run flat out on one thread, for comparing two versions of the code: the clock of a resting processor does not matter here.
// node server/test/stress/bench.ts [seconds of game, 60] [seed, 7]     Add --cpu-prof to see where the time goes. Compare two versions one after the other.
import { Match } from '../../../shared/match.ts';
import { fill, lines } from './fill.ts';
const secs = Number(process.argv[2] ?? 60), seed = Number(process.argv[3] ?? 7);
const m = new Match({ mode: 'open', rttMs: 0, lossPct: 0, bots: 0, seed, rules: { hurt: false, jams: true, heat: true }, tuning: {}, online: true, open: { seed, trucks: 2, length: 'long', trip: true, dead: true } } as never);
for (let s = 0; s < 6; s++) m.attach({ send: () => undefined, receive: () => null }, s, null as never);
const more = fill(m), n = secs * 60, took = new Float32Array(n);
for (let i = 0; i < 720; i++) { m.tick(); more(); }
for (let i = 0; i < n; i++) { const t = performance.now(); m.tick(); more(); took[i] = performance.now() - t; }
const mean = took.reduce((a, b) => a + b, 0) / n; took.sort();
console.log(`mean ${mean.toFixed(3)}  p50 ${took[n >> 1].toFixed(3)}  p99 ${took[Math.floor(n * 0.99)].toFixed(3)}  worst ${took[n - 1].toFixed(1)} ms   lines there ${((100 * lines.live) / Math.max(1, lines.looks)).toFixed(0)}%`);
process.exit(0);
