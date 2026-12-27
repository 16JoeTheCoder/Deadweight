// Slice 16's gate: a crew of machines alone gets down a whole Short road on both tracks and in both modes: it drives, refuels, fetches a heavy battery, mends with spare parts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
import type { Trip } from './trip.ts';

const play = (dead: boolean, track: string, seed: number): Promise<Trip> => new Promise((ok, no) => {
  new Worker(new URL('./trip.worker.ts', import.meta.url), { workerData: { dead, track, seed } }).once('message', ok).once('error', no);
});
const ROADS = [[false, 'desert', 7], [false, 'europe', 9], [true, 'desert', 7], [true, 'europe', 9]] as const;

test('four trips end to end, nobody at the keys', async (t) => {
  const all = await Promise.all(ROADS.map(([dead, track, seed]) => play(dead, track, seed)));
  all.forEach((r, i) => {
    const name = `${ROADS[i][0] ? 'Dead Road' : 'Open Road'} ${ROADS[i][1]}`, line = `${name}: ${r.km.toFixed(1)} km in ${r.minutes.toFixed(1)} min, fuel ${r.fuel}, batteries ${r.power}, parts ${r.parts}, Thumper beats ${r.beats} shots ${r.shots}, arms lent ${r.lent} back ${r.back}, given up ${r.gaveUp}, back to a checkpoint ${r.resumes}, longest stand ${r.idle.toFixed(0)} s`;
    t.diagnostic(line);
    assert.ok(r.won, `${line}: ${r.why}\n${r.log.join('\n')}`);
    assert.ok(r.fuel > 0 && r.power > 0, line);
    assert.ok(r.idle < 180, line);
    // The two parts that need hands get them, from machines too.
    assert.ok(r.blocks > 0 && (!ROADS[i][0] || r.flung > 0), `${line}, roadblocks ${r.blocks} (${r.searched} searched), thrown off ${r.flung}`);
    t.diagnostic(`roadblocks ${r.blocks} (${r.searched} searched), thrown off ${r.flung}`);
    assert.ok(r.beats >= 3 && r.shots > 0 && r.lent > 0 && r.back > 0, line);
  });
  // Riders often mend the truck while it halts for the box, and then drive on without it: not every road needs one.
  assert.ok(all.filter((r) => r.parts > 0).length >= 2, `spare parts fetched on only ${all.filter((r) => r.parts > 0).length} roads`);
});
