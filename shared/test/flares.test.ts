import test from 'node:test';
import assert from 'node:assert/strict';
import { Collider, box } from '../collide.ts';
import { FLARE_LURE_RADIUS, FLARE_TTL, Flares, MAX_FLARE_LIGHTS, MAX_FLARES, newFlareLureOut } from '../flares.ts';

test('flares land, burn for 45 s, lure runners away from truck, and never exceed 4 moving lights', () => {
  const col = new Collider([box('concrete', 0, -0.5, 0, 200, 1, 200)]);
  const flares = new Flares();
  const idx = new Int8Array(MAX_FLARE_LIGHTS);
  const bright = new Float32Array(MAX_FLARE_LIGHTS);
  const lure = newFlareLureOut();

  // Throw 6 flares in sequence: at most 4 moving lights returned, newest first.
  for (let i = 0; i < 6; i++) {
    flares.throw(15 + i * 2, 1.2, 0, 4, 2, 0, i * 10);
  }
  const n = flares.selectLights(idx, bright);
  assert.equal(n, MAX_FLARE_LIGHTS);
  // Newest flare should be first, and oldest of the 4 slightly dimmed.
  assert.ok(flares.list[idx[0]].seq > flares.list[idx[3]].seq);
  assert.ok(bright[0] > bright[3]);

  // Step 3 seconds: flares settle on the ground.
  for (let t = 0; t < 180; t++) flares.step(col, t);
  assert.ok(flares.list[0].settled, 'flare should settle onto ground');
  assert.ok(Math.abs(flares.list[0].y) < 0.25, `expected flare near y=0, got ${flares.list[0].y}`);

  // Runner near flare (and flare > 6 m from truck at origin) is lured toward flare.
  flares.nearestLure(flares.list[0].x + 5, 0, 0, 0, lure);
  assert.equal(lure.found, true);
  assert.ok(lure.dist < FLARE_LURE_RADIUS);

  // Flare right at the truck does not lure away from the truck.
  flares.reset();
  flares.throw(1, 0.5, 0, 0, 0, 0, 1);
  flares.nearestLure(5, 0, 0, 0, lure);
  assert.equal(lure.found, false);

  // Flare expires after 45 s.
  for (let t = 0; t < FLARE_TTL * 60 + 5; t++) flares.step(col, t);
  assert.equal(flares.selectLights(idx, bright), 0);
  assert.equal(flares.list.length, MAX_FLARES);
});
