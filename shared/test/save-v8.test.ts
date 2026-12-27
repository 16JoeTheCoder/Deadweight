// Slice 18: the new parts and their room on the truck, and save version 8 with every older one still loading.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SAVE_VERSION, type SavedTruck } from '../road-types.ts';
import { load, newRun, save } from '../run.ts';
import { COMMON, Mount, UP, UPS, Up, canMove, clashes, heldBy, kgOf, offer, packUp, power, soundKit, weight } from '../upgrades.ts';

const kitOf = (...on: [number, number, number][]): number[] => { const k = Array<number>(12).fill(0); for (const [m, up, tier] of on) k[m] = packUp(up, tier); return k; };
const truck = (kit: number[]): SavedTruck => ({
  live: true, kind: 0, fuel: 0.7, hull: 0.9, belt: 100, armOwner: -1, wear: [0.1, 0.2, 0, 0.15, 0, 0, 0, 0.3, 0], glass: [0, 1, 0, 0, 3, 0], dents: [],
  charge: 0.85, flares: 2, lost: 9, lamps: [0.4, 1], plough: 1, kit, shells: 2, socketOwner: 3,
});
const runWith = (t: SavedTruck) => { const r = newRun(1808, []); r.open = { length: 'short', distance: 3200, chunk: 25, stop: 2, scrap: 40, heat: 20, seconds: 420, trucks: [t], mode: 'dead', track: 'desert' }; return r; };

test('save v8 keeps the shells, the socket and the new parts', () => {
  assert.equal(SAVE_VERSION, 8);
  const kit = kitOf([Mount.BED_FL, Up.THUMPER, 2], [Mount.BED_RR, Up.ARMSOCKET, 1]), r = load(save(runWith(truck(kit))));
  assert.equal(r?.version, 8);
  const t = r!.open!.trucks[0];
  assert.deepEqual([t.shells, t.socketOwner, t.flares, t.lost, t.plough], [2, 3, 2, 9, 1]);
  assert.deepEqual(t.kit, kit);
});

test('every version from 2 to 7 still loads, with a full rack and nobody\'s arm on the socket', () => {
  for (let version = 2; version <= 7; version++) {
    const old = JSON.parse(save(runWith(truck(kitOf([Mount.TAIL, Up.MAGNET, 2], [Mount.BED_FL, Up.MORTAR, 1], [Mount.BED_FR, Up.BLADDER, 3])))));
    old.version = version;
    const t0 = old.open.trucks[0];
    delete t0.shells; delete t0.socketOwner;
    if (version < 7) for (const k of ['flares', 'lost', 'lamps', 'plough']) delete t0[k];
    const r = load(JSON.stringify(old));
    assert.equal(r?.version, 8, `version ${version}`);
    const t = r!.open!.trucks[0];
    assert.deepEqual([t.shells, t.socketOwner], [4, -1]);
    assert.deepEqual(t.kit, t0.kit, 'what was bolted on stays on');
    assert.equal(t.flares, version < 7 ? 4 : 2);
  }
});

test('a save with nonsense in it is mended, not refused', () => {
  const bad = JSON.parse(save(runWith(truck(kitOf([Mount.BED_FL, Up.THUMPER, 1], [Mount.BED_FR, Up.MORTAR, 1], [Mount.TAIL, Up.SLING, 1])))));
  bad.open.trucks[0].shells = 99; bad.open.trucks[0].socketOwner = 'me';
  const t = load(JSON.stringify(bad))!.open!.trucks[0];
  assert.deepEqual([t.shells, t.socketOwner], [4, -1]);
  assert.deepEqual(t.kit, kitOf([Mount.BED_FL, Up.THUMPER, 1]), 'the first part keeps its place, what overlaps is gone');
});

test('a wide part takes its mounts, and counts and weighs once', () => {
  assert.equal(UPS, 32); assert.equal(UP.length, UPS);
  const kit = kitOf([Mount.BED_FL, Up.THUMPER, 2]);
  assert.equal(power(kit, Up.THUMPER), 2); assert.equal(weight(kit), kgOf(packUp(Up.THUMPER, 2)));
  assert.equal(heldBy(kit, Mount.BED_FR), Mount.BED_FL); assert.equal(heldBy(kit, Mount.BED_RL), -1);
  assert.equal(clashes(kit, Up.MORTAR, Mount.BED_FR), 1 << Mount.BED_FL);
  assert.equal(clashes(kit, Up.SLING, Mount.TAIL), 1 << Mount.BED_FL, 'never together with the man-sling');
  assert.equal(clashes(kit, Up.ARMSOCKET, Mount.BED_RR), 0);
  assert.equal(clashes(kitOf([Mount.BED_RL, Up.ARMSOCKET, 1]), Up.ARMSOCKET, Mount.BED_RR), 1 << Mount.BED_RL, 'one arm socket a truck');
  const more = kitOf([Mount.BED_FL, Up.THUMPER, 1], [Mount.BED_RL, Up.MORTAR, 1]);
  assert.ok(!canMove(more, Mount.BED_RL, Mount.BED_FR)); assert.ok(canMove(more, Mount.BED_RL, Mount.BED_RR));
  assert.deepEqual(soundKit([255, 'x', -1, 0, packUp(Up.THUMPER, 3)]), kitOf([Mount.BED_FL, Up.THUMPER, 3]));
});

test('all 32 parts fit the blueprint bits', () => {
  const all = 0xffffffff, got = new Set<number>();
  for (let h = 0; h < 400; h++) for (const b of offer(all, h * 7919, 3, 4)) got.add(b & 63);
  for (let u = 1; u < UPS; u++) assert.ok(got.has(u), `${UP[u].name} is offered`);
  assert.ok(COMMON > 0 && Number.isInteger(COMMON));
});
