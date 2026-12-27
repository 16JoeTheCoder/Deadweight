// The run between legs: every map can be driven, the truck keeps its books, saves survive and bad ones are refused.
import { pack, unpack } from '../looks.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FULL_BODY_MASK, LimbBit, Upgrade } from '../contracts.ts';
import type { LegResult, RunState } from '../road-types.ts';
import * as run from '../run.ts';

const result = (r: RunState, o: Partial<LegResult> = {}): LegResult => ({ won: true, heat: 50, scrap: 10, fuel: 1, parts: [], upgrades: [], chassis: [], crew: r.crew.map((c) => ({ ...c, limbs: [...c.limbs] as [number, number, number, number] })), stats: { kills: 3 }, seconds: 60, ...o });

test('300 route maps: 5 columns of 2 or 3, no dead ends, every place reachable, roads never cross', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const m = run.makeRoute(seed), at = (c: number) => m.filter((n) => n.column === c);
    for (let c = 0; c < 5; c++) {
      assert.ok(at(c).length === 2 || at(c).length === 3);
      for (const n of at(c)) { assert.ok(n.next.length >= 1 && n.next.length <= 2, `${seed}`); assert.ok(n.next.every((i) => m[i].column === c + 1)); }
      for (const n of at(c + 1)) assert.ok(at(c).some((p) => p.next.includes(n.id)), `seed ${seed}: ${n.id} cut off`);
      const l = at(c); for (let i = 1; i < l.length; i++) assert.ok(Math.max(...l[i - 1].next) <= Math.min(...l[i].next), `seed ${seed}: crossing`);
    }
    assert.equal(at(5).length, 1); assert.ok(m.some((n) => n.kind === 'radio'));
    assert.deepEqual(m, run.makeRoute(seed));
  }
});
test('a run can be driven to the end, saved at every stop', () => {
  let r = run.newRun(42, []), stops = 0;
  while (r.phase === 'truck') {
    const n = run.choices(r)[0];
    if (n.kind === 'radio') { const free = run.radioFor(r, n.id).choices.findIndex((c) => !c.cost); assert.ok(run.answer(r, n.id, free)); }
    else { const s = run.setupFor(r, n.id)!; assert.equal(s.leg.node, n.id); run.depart(r); run.finishLeg(r, n.id, result(r)); }
    const again = run.load(run.save(r)); assert.deepEqual(again, r); r = again!;
    assert.ok(++stops < 9);
  }
  assert.ok(r.won); assert.equal(stops, 6); assert.ok(run.earned(r).includes('paint'));
});
test('the truck charges for work, swaps limbs with their damage and upgrades, and refuses nonsense', () => {
  const r = run.newRun(1, []); r.scrap = 40;
  const [a, b] = r.crew; a.mask &= ~LimbBit.ARM_L; b.gear = Upgrade.SHIELD; b.parts = 2 << 4;
  const k = run.moveLimb(r, 1, 0, 0);
  assert.ok(k); assert.ok(a.mask & LimbBit.ARM_L); assert.ok(!(b.mask & LimbBit.ARM_L)); assert.equal(a.limbs[0], 1); assert.equal(a.gear, Upgrade.SHIELD); assert.equal(b.gear, 0);
  assert.ok(run.buyLimb(r, 1, 0)); assert.equal(r.scrap, 40 - run.COST.limb); assert.equal(b.mask, FULL_BODY_MASK);
  assert.ok(!run.buyLimb(r, 1, 0), 'already has one'); assert.ok(!run.moveLimb(r, 1, 1, 0)); assert.ok(!run.fit(r, 0, Upgrade.OPTICS), 'none in the truck');
  b.state = 'head'; assert.ok(run.rebuild(r, 1, 'standard')); assert.equal(b.state, 'body'); b.state = 'head'; assert.ok(!run.rebuild(r, 1, 'standard'), 'no spare left');
});
test('the run ends when no body is left and no head can have one', () => {
  const lose = (state: 'head' | 'lost', chassis: 'standard'[]) => { const r = run.newRun(3, []); r.chassis = [...chassis]; const n = run.choices(r)[0].id; run.depart(r); for (const c of r.crew) c.state = state; run.finishLeg(r, n, result(r)); return r.phase; };
  assert.equal(lose('head', ['standard']), 'truck'); assert.equal(lose('head', []), 'over'); assert.equal(lose('lost', ['standard']), 'over');
});
test('every robot has a look of its own; version 1 and 2 saves migrate cleanly to version 3 with Open Road checkpoints', () => {
  const r = run.newRun(5, [], 6), looks = r.crew.map((c) => unpack(c.look));
  assert.equal(new Set(looks.map((l) => l.paint)).size, 6); assert.equal(new Set(looks.map((l) => l.number)).size, 6);
  assert.deepEqual(run.newRun(99, [], 6).crew.map((c) => c.look), r.crew.map((c) => c.look));
  for (const l of looks) assert.deepEqual(unpack(pack(l)), l);
  r.scrap = 44; r.crew[2].mask = 0x3f;
  // Version 1 -> Version 6 migration
  const old1 = JSON.parse(run.save(r)); old1.version = 1; for (const c of old1.crew) delete c.look;
  const now1 = run.load(JSON.stringify(old1))!;
  assert.equal(now1.version, 8); assert.equal(now1.scrap, 44); assert.equal(now1.crew[2].mask, 0x3f); assert.deepEqual(now1.crew.map((c) => c.look), r.crew.map((c) => c.look));
  // Version 2 -> Version 6 migration
  const old2 = JSON.parse(run.save(r)); old2.version = 2;
  const now2 = run.load(JSON.stringify(old2))!;
  assert.equal(now2.version, 8); assert.equal(now2.scrap, 44);
  now2.crew[1].look = r.crew[0].look; assert.equal(run.load(run.save(now2))!.crew[1].look, r.crew[0].look, 'a changed look stays');
  // Open Road / Dead Road / Long Haul checkpoint & dents survive Save v6 round-trip
  now2.open = {
    length: 'short', distance: 4280, chunk: 33, stop: 3, scrap: 52, heat: 34, seconds: 420,
    trucks: [{ live: true, kind: 0, fuel: 0.75, hull: 0.82, belt: 110, armOwner: -1, wear: [0.2, 0.1, 0, 0.05, 0, 0.4, 0, 0, 0.15], glass: [1, 2, 0, 0, 0, 3], dents: [[0.8, 0.2, 2.1, -1, 0, 0, 42.5]], kit: new Array(12).fill(0), looks: new Array(6).fill(0), habits: [0, 0, 0], trophies: 0, radio: 0, flares: 4, lost: 0, lamps: [1, 1], plough: 0, shells: 4, socketOwner: -1 }],
    mode: 'haul', setPiecesUsed: [0], truckUpgrades: 3, nestsBurned: 1, region: 'desert', bestDistance: 4280, giantSeen: false, crewUlts: [[0, 1, 30]],
  };
  const back = run.load(run.save(now2))!;
  assert.deepEqual(back.open, now2.open);
  // Broken v2 (missing look) is still refused
  old1.version = 2; assert.equal(run.load(JSON.stringify(old1)), null);
});
test('damaged, foreign and broken saves are refused without throwing', () => {
  const good = JSON.parse(run.save(run.newRun(5, [])));
  for (const bad of ['', '{', 'null', '[]', '{}', JSON.stringify({ ...good, version: 9 }), JSON.stringify({ ...good, crew: [] }), JSON.stringify({ ...good, heat: 'x' }), JSON.stringify({ ...good, parts: [99999] }), JSON.stringify({ ...good, node: 1.5 }), JSON.stringify({ ...good, done: null }), JSON.stringify({ ...good, open: { length: 'bad' } })]) assert.equal(run.load(bad), null, bad.slice(0, 40));
});
