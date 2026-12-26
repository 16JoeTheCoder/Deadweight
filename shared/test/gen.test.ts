// Generated levels: the hand-made ones are unchanged, and every leg is repeatable, closed and playable on foot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { readFileSync, readdirSync } from 'node:fs';
import { Collider, box, type Level } from '../collide.ts';
import { COMPOUND } from '../compound.ts';
import { YARD } from '../yard.ts';
import { Walker } from '../gen/check.ts';
import { makeRng, turn } from '../gen/kit.ts';
import { BLOCKS, checkLeg, type Leg, type LegKind } from '../gen/leg.ts';
import { print, slots, type Job } from './legs.worker.ts';

const KINDS: LegKind[] = ['town', 'wadi', 'depot', 'checkpoint', 'ambush', 'finale'];
const kindOf = (i: number): [LegKind, 1 | 2] => [KINDS[i % 6], ((Math.floor(i / 6) % 2) + 1) as 1 | 2];
const sha = (l: Level) => createHash('sha256').update(JSON.stringify([l.brushes.map((b) => ({ ...b, planes: [...b.planes] })), l.anchors])).digest('hex');
const seeds = 200;
const THREADS = Math.max(1, Math.min(6, availableParallelism() - 2)), legs: Leg[] = [], again: string[] = [];
await Promise.all(Array.from({ length: THREADS }, (_, n) => new Promise<void>((done, fail) => {
  const jobs = Array.from({ length: seeds }, (_, i): Job => [i, i * 7919 + 1, i % 12, ...kindOf(i)]).filter(([i]) => i % THREADS === n);
  new Worker(new URL('./legs.worker.ts', import.meta.url), { workerData: jobs }).once('error', fail).once('message', (made: { i: number; leg: Leg; again: string }[]) => { for (const m of made) { legs[m.i] = m.leg; again[m.i] = m.again; } done(); });
})));

test('the compound and the yard are what they were before the shared builder', () => {
  assert.equal(sha(COMPOUND), '542ae603fdc58b25732530c007874ae3897e67362495818f30db0f27962d8609');
  assert.equal(sha(YARD), 'bb38321d94874aa10fe263e54711b709bb7d3b48232397fb8123498516ee35f4');
});

test('generation uses no trigonometry of the engine, and its own table is right', () => {
  const dir = new URL('../gen/', import.meta.url);
  for (const f of readdirSync(dir)) for (const line of readFileSync(new URL(f, dir), 'utf8').split('\n')) if (!line.trim().startsWith('//')) assert.doesNotMatch(line, /Math\.(sin|cos|tan|asin|acos|atan|atan2|hypot|pow|exp|log|random)\b/, f);
  for (let n = -96; n < 192; n++) { const [c, s] = turn(n), a = (n * Math.PI) / 48; assert.ok(Math.abs(c - Math.cos(a)) < 1e-12 && Math.abs(s - Math.sin(a)) < 1e-12, `step ${n}`); }
  const r = makeRng(1);
  assert.ok(Array.from({ length: 50 }, () => r.cm(-3, 3)).every((v) => Math.abs(v) <= 3 && Math.abs(v * 100 - Math.round(v * 100)) < 1e-9));
});

test(`${seeds} legs of every kind are playable and the same twice`, () => {
  const bad = legs.flatMap((l, i) => l.problems.map((p) => `${kindOf(i)} ${l.seed}: ${p}`));
  assert.deepEqual(bad, []);
  legs.forEach((l, i) => assert.equal(again[i], print(l)));
  assert.equal(new Set(legs.map((l) => l.hash)).size, seeds);
});

test('legs keep to their budgets', () => {
  const by = (f: (l: Leg) => number) => legs.map(f).sort((a, b) => a - b), most = by((l) => l.level.brushes.length), ms = by((l) => l.ms / l.tries), check = by((l) => l.checkMs / l.tries);
  const retries = legs.reduce((n, l) => n + l.tries - 1, 0);
  console.log(`brushes ${most[0]}/${most[seeds / 2]}/${most[seeds - 1]}, build ms ${ms[seeds / 2].toFixed(1)} p99 ${ms[seeds - 2].toFixed(1)}, check ms ${check[seeds / 2].toFixed(0)} p99 ${check[seeds - 2].toFixed(0)}, retries ${retries}`);
  assert.ok(most[seeds - 1] < 2900 && ms[seeds / 2] < 50 && retries < seeds / 5);
});

test('everything is inside the bounds and every leg offers enough', () => {
  for (const l of legs) {
    for (const b of l.level.brushes) assert.ok(b.min[0] >= -150.001 && b.max[0] <= 150.001 && b.min[2] >= -150.001 && b.max[2] <= 150.001);
    for (const s of slots(l)) assert.ok(l.blocks.some((b) => Math.abs(s.x - b.x) <= b.w / 2 && Math.abs(s.z - b.z) <= b.d / 2), 'slot in a block');
    assert.ok(l.spawns.length >= 12 && l.lookouts.length >= 5 && l.loot.length >= 6 && l.chassis.length >= 1 && l.cameras.length >= 2 && l.droneRoutes.length >= 1, `${l.seed} ${l.spawns.length} ${l.lookouts.length} ${l.loot.length} ${l.chassis.length} ${l.cameras.length} ${l.droneRoutes.length}`);
    assert.equal(l.level.resupply!.length, 1);
    assert.deepEqual(l.level.dummies, []);
    if (l.twist === 'bridge-out') assert.ok(l.blocks.some((b) => b.name === 'bridgeOut'));
  }
});

test('roads meet at every socket', () => {
  for (const l of legs) {
    const n = new Map<string, number>();
    for (const b of l.blocks) for (const s of b.sockets) n.set(s.join(), (n.get(s.join()) ?? 0) + 1);
    const ends = [...n].filter(([, c]) => c === 1).map(([k]) => Math.abs(Number(k.split(',')[2]))), edge = Math.max(...l.blocks.map((b) => Math.abs(b.z) + b.d / 2));
    assert.equal(ends.length, l.biome === 'home base' ? 3 : 2);
    assert.ok(ends.every((z) => z === edge) && [...n.values()].every((c) => c < 3));
  }
  assert.ok(Object.keys(BLOCKS).length >= 20);
  assert.equal(new Set(legs.flatMap((l) => l.blocks.map((b) => b.name))).size, Object.keys(BLOCKS).length, 'every block gets used');
});

test('nobody can walk out of a leg', () => {
  for (const l of legs.slice(0, 24)) {
    const w = new Walker(new Collider(l.level.brushes), l.start);
    w.reach(null);
    for (let i = 0; i < w.reached.length; i += 3) {
      const x = w.reached[i], z = w.reached[i + 2];
      assert.ok(l.blocks.some((b) => Math.abs(x - b.x) <= b.w / 2 + 0.7 && Math.abs(z - b.z) <= b.d / 2 + 0.7), `${l.seed} leaks at ${x},${z}`);
    }
  }
});

test('every leg has doorways, and each can be walked to', () => {
  for (const l of legs.slice(0, 24)) {
    assert.ok(l.doors.length >= 6, `${l.seed} has ${l.doors.length}`);
    const w = new Walker(new Collider(l.level.brushes), l.start);
    for (const s of l.doors) assert.ok(w.reach(s), `${l.seed} door ${s.x},${s.y},${s.z}`);
  }
});

test('a broken leg is turned down', () => {
  const l = legs[0], { x, z } = l.start, B = l.level.brushes;
  const with_ = (...extra: Leg['level']['brushes']) => checkLeg({ ...l, level: { ...l.level, brushes: [...B, ...extra] } });
  assert.deepEqual(checkLeg(l), []);
  const cage = [-2, 2].flatMap((s) => [box('mud', x + s, 2, z, 0.4, 4, 4.4), box('mud', x, 2, z + s, 4.4, 4, 0.4)]);
  assert.match(with_(...cage)[0], /cannot be reached/);
  assert.match(with_(box('mud', l.exit.x, 1, l.exit.z, 3, 2, 3))[0], /exit has no footing/);
  assert.match(with_(box('mud', 155, 1, 0, 3, 2, 3))[0], /outside/);
  assert.match(checkLeg({ ...l, spawns: [{ ...l.start, z: z + 1 }, ...l.spawns] })[0], /in sight of the start/);
});
