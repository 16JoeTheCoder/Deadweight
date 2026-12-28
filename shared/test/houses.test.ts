// Buildings beside the open road: enough of them, off every lane, never two alike side by side.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHUNK } from '../frame.ts';
import { Highway } from '../gen/highway.ts';
import { networkOf } from '../gen/network.ts';
import { furnish } from '../gen/roadside.ts';
import { ART, housesOf, modelOf, type HouseKind } from '../gen/stream-art.ts';
import { kitsForTrack, type TrackId } from '../gen/tracks.ts';

const ofTrack = (track: TrackId): Set<HouseKind> => new Set(kitsForTrack(track).flatMap((k) => housesOf(k.id).flat()));
const KINDS = new Set<string>([...ofTrack('desert'), ...ofTrack('europe')]);
const MID_KINDS = new Set(['grain-silo', 'pumpjack', 'road-shack', 'pylon', 'brick-stack', 'stone-wall', 'yard-fence', 'bus-shelter', 'plane-tail', 'sprinkler', 'field-pump', 'hay-cart', 'bee-hives', ...KINDS]);
const SEEDS = [2, 3, 7, 9, 13, 17, 23, 31, 42] as const;

test('every region has a face of its own, and a kind keeps to one half of its country', () => {
  for (const track of ['desert', 'europe'] as TrackId[]) {
    const kits = kitsForTrack(track), all = ofTrack(track), halves = [0, 1].map((h) => new Set(kits.flatMap((k) => housesOf(k.id)[h])));
    assert.equal(all.size, 14); assert.equal(halves[0].size + halves[1].size, 14, 'a kind stands in both halves');
    assert.equal(new Set(kits.map((k) => housesOf(k.id).flat().sort().join())).size, kits.length);
    for (const k of kits) for (const half of housesOf(k.id)) assert.ok(half.length >= 3 && new Set(half).size === half.length, k.id);
    for (const k of all) assert.equal(ART[k].pack, track);
  }
});

test('the open road is never bare for long, and its houses keep off it', () => {
  for (const track of ['desert', 'europe'] as TrackId[]) for (const seed of SEEDS) {
    const road = new Highway(seed, 'short', false, track), net = networkOf(road, 'short'), chunks = net.totalChunks, near: number[] = [], seen = new Set<string>();
    let last: string[] = [], houses = 0, midCount = 0;
    for (let i = 0; i < chunks; i++) {
      const cx = Math.round(road.x((i + 0.5) * CHUNK) / CHUNK), arts = new Set<object>(), midArts = new Set<object>(), here: string[] = [];
      const brushes = furnish(road, i, cx);
      // A stretch with a land of its own (a lake, a tunnel, a graveyard of ships) is something to look at too.
      if (road.environIn(i)?.def.shut) near.push(i * CHUNK, (i + 0.5) * CHUNK);
      const isOrdinary = i > 1 && !net.stopAt(i) && i % 5 !== 3 && !net.blockedForkAt(i);
      const artBoxes = new Map<object, { kind: string; minX: number; maxX: number; minZ: number; maxZ: number }>();
      for (const b of brushes) {
        const x = cx * CHUNK + b.x, z = i * CHUNK + b.z, kind = b.art && modelOf(b.art.kind);
        const roadOff = Math.abs(x - road.x(z));
        if (b.hx > 2.4 && b.hz > 2.4 && b.hy > 1.2 && roadOff < 80) near.push(z);
        if (kind && MID_KINDS.has(kind) && roadOff >= 40 && roadOff <= 135 && !midArts.has(b.art!)) { midArts.add(b.art!); midCount++; }
        if (isOrdinary && kind && b.solid && kind !== 'gantry' && kind !== 'guardrail') {
          const prev = artBoxes.get(b.art!);
          if (!prev) artBoxes.set(b.art!, { kind, minX: b.min[0], maxX: b.max[0], minZ: b.min[2], maxZ: b.max[2] });
          else { prev.minX = Math.min(prev.minX, b.min[0]); prev.maxX = Math.max(prev.maxX, b.max[0]); prev.minZ = Math.min(prev.minZ, b.min[2]); prev.maxZ = Math.max(prev.maxZ, b.max[2]); }
        }
        if (!kind || !KINDS.has(kind)) continue;
        for (const e of [-b.hz, 0, b.hz]) assert.ok(Math.abs(x - road.x(z + e)) - b.hx > 8, `${track} ${seed}: ${kind} at ${Math.round(z)} m stands ${(Math.abs(x - road.x(z + e)) - b.hx).toFixed(1)} m from the middle of the road`);
        if (!arts.has(b.art!)) { arts.add(b.art!); here.push(kind); seen.add(kind); houses++; }
      }
      if (isOrdinary) {
        // No two streamed art models on an ordinary stretch may overlap each other.
        const list = [...artBoxes.values()];
        for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
          const A = list[a], B = list[b];
          const overlap = A.minX < B.maxX - 0.1 && A.maxX > B.minX + 0.1 && A.minZ < B.maxZ - 0.1 && A.maxZ > B.minZ + 0.1;
          assert.ok(!overlap, `${track} ${seed} chunk ${i}: ${A.kind} overlaps ${B.kind}`);
        }
      }
      assert.equal(new Set(here).size, here.length, `${track} ${seed}: twice the same in chunk ${i}`);
      // Town streets show six kinds.
      if (net.stopAt(i)) { last = []; continue; }
      assert.ok(!here.some((k) => last.includes(k)), `${track} ${seed}: the same again in chunk ${i}, next to its twin`);
      last = here;
    }
    near.sort((a, b) => a - b);
    let bare = 0;
    for (let i = 1; i < near.length; i++) bare = Math.max(bare, near[i] - near[i - 1]);
    assert.ok(bare < 750, `${track} ${seed}: nothing for ${Math.round(bare)} m`);
    assert.ok(seen.size >= 11 && houses > 60, `${track} ${seed}: ${houses} houses of ${seen.size} kinds`);
    assert.ok(midCount > 90, `${track} ${seed}: only ${midCount} middle-distance structures`);
  }
});
