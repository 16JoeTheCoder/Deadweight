// Stretches with land of their own: the same from the same seed, joined on without a step, never on the tarmac, and all of them met.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHUNK } from '../frame.ts';
import { Land } from '../land.ts';
import { Match } from '../match.ts';
import { Stream } from '../stream.ts';
import { ENV_KINDS, environsOf, strength } from '../gen/environs.ts';
import { Highway, hashChunk } from '../gen/highway.ts';
import { networkOf } from '../gen/network.ts';
import { furnish } from '../gen/roadside.ts';
import { detourForChunk, type TrackId } from '../gen/tracks.ts';

const TRACKS: TrackId[] = ['desert', 'europe'], SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], road = (seed: number, track: TrackId): Highway => new Highway(seed, 'short', false, track);

test('the same seed gives the same land, another seed another', () => {
  for (const track of TRACKS) {
    const a = road(5, track), b = road(5, track), l = environsOf(a);
    assert.deepEqual(l, environsOf(b)); assert.notDeepEqual(l.map((e) => e.from), environsOf(road(6, track)).map((e) => e.from));
    // Asked for in another order, the ground is still the same.
    const at = l.map((e) => Math.floor(e.mid / CHUNK)), back = [...at].reverse().map((i) => hashChunk(b.chunk(i))).reverse();
    assert.deepEqual(at.map((i) => hashChunk(a.chunk(i))), back);
  }
});

test('every kind turns up over ten roads, long enough, apart, and off the stops', () => {
  const seen = new Map<string, number>();
  for (const track of TRACKS) for (const seed of SEEDS) {
    const r = road(seed, track), net = networkOf(r, 'short'); let last = -1;
    for (const e of environsOf(r)) {
      seen.set(e.kind, (seen.get(e.kind) ?? 0) + 1);
      assert.ok(e.def.track === track && e.to - e.from >= 380 && e.to - e.from <= 1210, `${e.kind} ${e.to - e.from} m`);
      assert.ok(e.ease >= 95 && e.ease <= 200, `${e.kind} comes in over ${e.ease} m`);
      const a = Math.floor(e.from / CHUNK), b = Math.floor((e.to - 1e-6) / CHUNK); assert.ok(a > last, 'two in one chunk'); last = b;
      for (let c = a; c <= b; c++) assert.ok(!net.stopAt(c), `${e.kind} over a stop`);
    }
  }
  for (const k of ENV_KINDS) assert.ok(seen.has(k), `${k} never turns up`);
});

test('no step on the road, no hole beside it, and no jump where a stretch begins', () => {
  for (const track of TRACKS) for (const seed of SEEDS) {
    const r = road(seed, track);
    for (const e of environsOf(r)) {
      for (let z = e.from - 20; z <= e.to + 20; z += 2) {
        assert.ok(Math.abs(r.y(z + 2) - r.y(z)) < 0.27, `${track} ${seed} ${e.kind}: slope at ${z}`);
        const s = r.slope(z), q = Math.sqrt(1 + s * s), y = r.y(z);
        // The tarmac and the verge the wheels use belong to the road.
        for (const off of [-6, -3, 0, 3, 6]) { const h = r.height(r.x(z) + off * q, z), n = r.height(r.x(z + 2) + off * q, z + 2); assert.ok(Math.abs(h - y) < 0.75, `${track} ${seed} ${e.kind}: ${(h - y).toFixed(2)} at ${off}, ${z}`); assert.ok(Math.abs(n - h) < 0.45, `${e.kind}: a step at ${off}, ${z}`); }
      }
      // (The ground of a side road has an edge of its own.)
      for (const z of [e.from, e.to]) { assert.equal(strength(e, z), 0); for (const off of [-150, -60, -20, 20, 60, 150]) { const x = r.x(z) + off; if (r.forkOff(x, z) < 30 || detourForChunk(track, seed, Math.floor(z / CHUNK))) continue; assert.ok(Math.abs(r.height(x, z - 0.25) - r.height(x, z + 0.25)) < 0.5, `${e.kind}: jump at ${off}, ${z}`); } }
      // Along the way in, the pull grows by little: a tenth in five metres at most.
      for (let z = e.from; z < e.to; z += 5) assert.ok(Math.abs(strength(e, z + 5) - strength(e, z)) < 0.1);
      for (let z = e.from; z < e.to; z += 16) for (let off = -200; off <= 200; off += 8) assert.ok(Number.isFinite(r.height(r.x(z) + off, z)));
    }
  }
});

test('nothing solid of a stretch stands on the tarmac or hangs over it too low', () => {
  let solids = 0;
  for (const track of TRACKS) for (const seed of SEEDS.slice(0, 6)) {
    const r = road(seed, track);
    for (const e of environsOf(r)) for (let i = Math.floor(e.from / CHUNK); i <= Math.floor((e.to - 1e-6) / CHUNK); i++) {
      const cx = Math.round(r.x((i + 0.5) * CHUNK) / CHUNK);
      for (const b of furnish(r, i, cx)) {
        if (!b.solid || !b.art?.kind.startsWith('env:')) continue;
        solids++;
        const z = i * CHUNK + b.z, s = r.slope(z), q = Math.sqrt(1 + s * s), a = b.axes, X = cx * CHUNK + b.x;
        const clear = Math.abs(X - r.x(z)) / q - (b.hx * Math.abs(a[0] - a[2] * s) + b.hy * Math.abs(a[3] - a[5] * s) + b.hz * Math.abs(a[6] - a[8] * s)) / q;
        const under = b.y - (b.hx * Math.abs(a[1]) + b.hy * Math.abs(a[4]) + b.hz * Math.abs(a[7])) - r.y(z), over = b.y + (b.hx * Math.abs(a[1]) + b.hy * Math.abs(a[4]) + b.hz * Math.abs(a[7])) - r.y(z);
        assert.ok(clear > 4.6 || under > 5.5 || over < 0.1, `${track} ${seed} ${b.art.kind}: ${clear.toFixed(2)} m from the middle, ${under.toFixed(1)} over the road at ${z.toFixed(0)}`);
      }
    }
  }
  assert.ok(solids > 2000, `only ${solids}`);
});

test('server and client agree on the land, and it depends on the length of the trip', () => {
  const m = new Match({ mode: 'open', rttMs: 0, lossPct: 0, bots: 0, open: { seed: 5, trucks: 1 }, rules: {}, tuning: {} }), a = m.open!.stream.road, b = new Stream(5, new Land(), 3, 2, 'short').road;
  assert.equal(a.length, b.length);
  for (let i = 0; i < 20; i++) assert.equal(hashChunk(a.chunk(i)), hashChunk(b.chunk(i)), `chunk ${i}`);
  // Stops lie elsewhere on a longer trip, so a client has to be told which it is.
  assert.notDeepEqual(environsOf(a).map((e) => e.from), environsOf(new Highway(5, 'long')).map((e) => e.from));
});
