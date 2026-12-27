// Buildings beside the open road: enough of them, off every lane, never two alike side by side.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHUNK } from '../frame.ts';
import { Highway } from '../gen/highway.ts';
import { networkOf } from '../gen/network.ts';
import { furnish } from '../gen/roadside.ts';
import { modelOf } from '../gen/stream-art.ts';
import type { TrackId } from '../gen/tracks.ts';

const KINDS = new Set(['mud-house', 'cafe', 'shell-house', 'shop-row', 'depot', 'garage', 'farmhouse', 'brick-shop', 'barn', 'terrace', 'mill', 'panel-block']);

test('the open road is never bare for long, and its houses keep off it', () => {
  for (const track of ['desert', 'europe'] as TrackId[]) for (const seed of [3, 7, 9, 13]) {
    const road = new Highway(seed, 'short', false, track), net = networkOf(road, 'short'), chunks = net.totalChunks, near: number[] = [], seen = new Set<string>();
    let last: string[] = [], houses = 0;
    for (let i = 0; i < chunks; i++) {
      const cx = Math.round(road.x((i + 0.5) * CHUNK) / CHUNK), arts = new Set<object>(), here: string[] = [];
      for (const b of furnish(road, i, cx)) {
        const x = cx * CHUNK + b.x, z = i * CHUNK + b.z, kind = b.art && modelOf(b.art.kind);
        if (b.hx > 2.4 && b.hz > 2.4 && b.hy > 1.2 && Math.abs(x - road.x(z)) < 80) near.push(z);
        if (!kind || !KINDS.has(kind)) continue;
        for (const e of [-b.hz, 0, b.hz]) assert.ok(Math.abs(x - road.x(z + e)) - b.hx > 8, `${track} ${seed}: ${kind} at ${Math.round(z)} m stands ${(Math.abs(x - road.x(z + e)) - b.hx).toFixed(1)} m from the middle of the road`);
        if (!arts.has(b.art!)) { arts.add(b.art!); here.push(kind); seen.add(kind); houses++; }
      }
      assert.equal(new Set(here).size, here.length, `${track} ${seed}: twice the same in chunk ${i}`);
      // Town streets show all six.
      if (net.stopAt(i)) { last = []; continue; }
      assert.ok(!here.some((k) => last.includes(k)), `${track} ${seed}: the same again in chunk ${i}, next to its twin`);
      last = here;
    }
    near.sort((a, b) => a - b);
    let bare = 0;
    for (let i = 1; i < near.length; i++) bare = Math.max(bare, near[i] - near[i - 1]);
    assert.ok(bare < 800, `${track} ${seed}: nothing for ${Math.round(bare)} m`);
    assert.ok(seen.size === 6 && houses > 60, `${track} ${seed}: ${houses} houses of ${seen.size} kinds`);
  }
});
