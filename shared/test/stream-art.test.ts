// Streamed models: every one there is has a file, landmarks keep their distance and leave the road free.
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { CHUNK } from '../frame.ts';
import { Highway } from '../gen/highway.ts';
import { furnish } from '../gen/roadside.ts';
import { networkOf } from '../gen/network.ts';
import { ART, HERO_Z, heroKinds, heroesOf } from '../gen/stream-art.ts';
import { kitsForTrack } from '../gen/tracks.ts';
import { STREAM } from '../../client/src/stream-list.ts';

test('every model has its file, of the size the list says, in its own pack', () => {
  for (const [name, def] of Object.entries(ART)) {
    const f = STREAM[name], path = new URL(`../../client/public/assets/stream/${f?.file}`, import.meta.url);
    assert.ok(f && existsSync(path) && statSync(path).size === f.bytes && f.file.startsWith(`${def.pack}/${name}.`), name);
  }
});

test('a whole country is under 6 MB', () => {
  for (const track of ['desert', 'europe'] as const) {
    const heroes = new Set<string>(kitsForTrack(track).flatMap((r) => heroKinds(r.id)));
    const sum = Object.entries(ART).filter(([n, d]) => d.pack === 'common' || d.pack === track || heroes.has(n)).reduce((a, [n]) => a + STREAM[n].bytes, 0);
    assert.ok(sum < 6e6, `${track}: ${sum}`);
  }
});

test('landmarks: one every 5 to 8 km (9 where a lake or a town lies in between), never two alike in a row, never at a stop, nothing solid of them low over the road', () => {
  for (const track of ['desert', 'europe'] as const) for (const length of ['short', 'long'] as const) for (let seed = 1; seed < 7; seed++) {
    const road = new Highway(seed, length, false, track), list = heroesOf(road), net = networkOf(road, road.length);
    assert.ok(list.length >= 2, `${track} ${seed}: ${list.length}`);
    list.forEach((h, i) => {
      assert.ok(!net.stopAt(h.chunk));
      if (i) { const gap = (h.chunk - list[i - 1].chunk) * CHUNK; assert.ok(gap >= 5000 && gap <= 9000 && h.kind !== list[i - 1].kind, `${track} ${seed}: ${gap} m`); }
      if (length === 'long' && i > 2) return;
      const cx = Math.round(road.x((h.chunk + 0.5) * CHUNK) / CHUNK);
      for (const b of furnish(road, h.chunk, cx)) {
        if (!b.solid || b.art?.kind !== `model:${h.kind}`) continue;
        const z = h.chunk * CHUNK + b.z, x = cx * CHUNK + b.x, off = Math.abs(x - road.x(z)) - b.hx;
        assert.ok(off > 6 || b.y - b.hy > road.y(z) + 6, `${h.kind} at ${off.toFixed(1)} m from the middle, ${(b.y - b.hy - road.y(z)).toFixed(1)} m up`);
      }
    });
  }
  assert.ok(HERO_Z > 0 && HERO_Z < CHUNK);
});
