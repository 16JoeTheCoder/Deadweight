// A room draws its road's seed from 32 bits; the other tests use small ones. Anything that takes one for a signed number breaks from 2^31 on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHUNK } from '../frame.ts';
import { happeningsOf } from '../gen/happening-plan.ts';
import { Highway } from '../gen/highway.ts';
import { networkOf } from '../gen/network.ts';
import { furnish } from '../gen/roadside.ts';
import type { TrackId } from '../gen/tracks.ts';

test('every stretch of a road builds, whatever its seed', () => {
  for (const track of ['desert', 'europe'] as TrackId[]) for (const seed of [0x7fffffff, 0x80000000, 0x80000001, 3123456789, 0xfffffffe, 0xffffffff]) for (const dead of [false, true]) {
    const road = new Highway(seed, 'short', false, track, dead), chunks = networkOf(road, 'short').totalChunks;
    for (let i = -1; i <= chunks; i++) for (const b of furnish(road, i, Math.round(road.x((i + 0.5) * CHUNK) / CHUNK))) assert.ok(Number.isFinite(b.x + b.y + b.z + b.hx + b.hy + b.hz), `${track} ${seed} ${i}`);
    assert.ok(happeningsOf(road).length >= 8, `${track} ${seed}`);
  }
});
