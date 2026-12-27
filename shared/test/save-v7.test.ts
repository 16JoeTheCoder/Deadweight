import test from 'node:test';
import assert from 'node:assert/strict';
import { SAVE_VERSION, type SavedTruck } from '../road-types.ts';
import { load, newRun, save } from '../run.ts';

test('Save v7 round-trips flares, lost parts, headlight health, and plough position, and migrates v6 cleanly', () => {
  assert.ok(SAVE_VERSION >= 7);
  const run = newRun(1707, []);
  const truck: SavedTruck = {
    live: true, kind: 0, fuel: 0.72, hull: 0.88, belt: 100, armOwner: -1,
    wear: [0.1, 0.2, 0, 0.15, 0, 0, 0, 0.3, 0],
    glass: [0, 1, 0, 0, 3, 0],
    dents: [],
    charge: 0.85,
    flares: 2,
    lost: 1 | 8 | 32, // bumper + left door + exhaust
    lamps: [0.35, 1],
    plough: 2, // high shield
  };
  run.open = {
    length: 'short', distance: 3200, chunk: 25, stop: 2, scrap: 40, heat: 20, seconds: 420,
    trucks: [truck], mode: 'dead', track: 'desert',
  };

  const reloaded = load(save(run));
  assert.ok(reloaded?.open);
  assert.equal(reloaded.version, SAVE_VERSION);
  const t = reloaded.open.trucks[0];
  assert.equal(t.flares, 2);
  assert.equal(t.lost, 1 | 8 | 32);
  assert.deepEqual(t.lamps, [0.35, 1]);
  assert.equal(t.plough, 2);

  // Migrate a v6 save without Slice 17 fields -> v7 with safe defaults.
  const v6 = JSON.parse(save(run));
  v6.version = 6;
  delete v6.open.trucks[0].flares;
  delete v6.open.trucks[0].lost;
  delete v6.open.trucks[0].lamps;
  delete v6.open.trucks[0].plough;
  const migrated = load(JSON.stringify(v6));
  assert.ok(migrated?.open);
  assert.equal(migrated.version, SAVE_VERSION);
  const mt = migrated.open.trucks[0];
  assert.equal(mt.flares, 4);
  assert.equal(mt.lost, 0);
  assert.deepEqual(mt.lamps, [1, 1]);
  assert.equal(mt.plough, 0);
});
