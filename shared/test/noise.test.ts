import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_NOISE_SLOTS, NO_EXHAUST_MULT, NOISE_TABLE, NoiseField, NoiseKind, newNoiseOut } from '../noise.ts';

test('noise field is deterministic for the same sequence of events', () => {
  const run = () => {
    const nf = new NoiseField();
    const out = newNoiseOut();
    const samples: number[] = [];
    for (let t = 0; t < 300; t++) {
      if (t % 30 === 0) nf.emit(t * 0.5, 10, NoiseKind.ENGINE_HIGH, 1, 0);
      if (t === 60) nf.emit(35, 12, NoiseKind.BACKFIRE, NO_EXHAUST_MULT, 0);
      if (t === 120) nf.emit(40, 14, NoiseKind.STUCK_HORN, 1, 0);
      if (t === 180) nf.emit(42, 18, NoiseKind.SEARCHLIGHT, 1, 0);
      nf.step();
      nf.query(50, 15, out);
      samples.push(Math.round(nf.truckLevel[0] * 100), Math.round(out.loudness * 100), Math.round(nf.pressure * 1000));
    }
    return samples;
  };
  assert.deepEqual(run(), run());
});

test('noise field respects slot cap, decay, exhaust multiplier, quiet hiding, and stays under 0.3 ms/tick', () => {
  const nf = new NoiseField();
  const out = newNoiseOut();

  // Fill every source kind at once; slot count stays bounded by MAX_NOISE_SLOTS.
  for (let k = 0; k < NOISE_TABLE.length; k++) {
    for (let j = 0; j < 4; j++) nf.emit(j * 40, k * 20, k, 1, j === 0 ? 0 : -1);
  }
  assert.equal(nf.slots.length, MAX_NOISE_SLOTS);
  assert.ok(nf.slots.filter((s) => s.live).length <= MAX_NOISE_SLOTS);

  // Missing exhaust raises loudness by 1.5x (clamped at 100).
  nf.reset();
  nf.emit(0, 0, NoiseKind.ENGINE_HIGH, 1, 0);
  nf.query(0, 0, out);
  const normal = out.loudness;
  nf.reset();
  nf.emit(0, 0, NoiseKind.ENGINE_HIGH, NO_EXHAUST_MULT, 0);
  nf.query(0, 0, out);
  assert.ok(out.loudness > normal * 1.4, `expected exhaust-off noise (${out.loudness}) > 1.4 * normal (${normal})`);

  // Quiet hiding: stopped, engine off, lights off, noise decayed.
  nf.reset();
  assert.equal(nf.isQuiet(0, 0, false, false), true);
  assert.equal(nf.isQuiet(0, 0, true, false), false);
  assert.equal(nf.isQuiet(0, 0, false, true), false);

  // Stress timing: 600 ticks with 60 zombie queries + 24 active sources must stay well under 0.3 ms/tick.
  nf.reset();
  const t0 = performance.now();
  for (let t = 0; t < 600; t++) {
    for (let k = 0; k < 6; k++) nf.emit(k * 15, (t % 20) * 5, k, 1, k === 0 ? 0 : -1);
    nf.step();
    for (let z = 0; z < 60; z++) nf.query((z % 10) * 18, Math.floor(z / 10) * 18, out);
  }
  const perTick = (performance.now() - t0) / 600;
  assert.ok(perTick < 0.3, `noise step + 60 queries took ${perTick.toFixed(4)} ms/tick (limit 0.3 ms)`);
});

test('a new sound takes a free slot and leaves the others alone', () => {
  const f = new NoiseField();
  f.emit(0, 0, NoiseKind.HORN, 1, 0); f.emit(50, 0, NoiseKind.GUNFIRE, 1, -1); f.emit(0, 50, NoiseKind.CRASH, 1, -1);
  assert.deepEqual(f.slots.filter((s) => s.live).map((s) => s.kind), [NoiseKind.HORN, NoiseKind.GUNFIRE, NoiseKind.CRASH]);
});
