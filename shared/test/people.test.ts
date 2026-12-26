// People are ordinary people: what one hit does to them, and what it does not do to a machine.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { box } from '../collide.ts';
import { LimbBit, ROGUES } from '../contracts.ts';
import { PARTS } from '../parts.ts';
import { Brains, World, type Player } from '../world.ts';

const make = (team: number): { w: World; p: Player } => {
  const w = new World({ brushes: [box('sand', 0, -0.5, 0, 200, 1, 200)], anchors: [], spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] });
  w.add(0, { x: 0, y: 0, z: 0, yaw: 0 });
  return { w, p: w.add(team, { x: 0, y: 0, z: 10, yaw: 0 }, Brains.still) };
};
const hit = (w: World, p: Player, bit: number, damage: number) => w.damage(p, 0, bit, damage, p.s.x, 1, p.s.z, 0, 0, 1, 0);
const RIFLES = PARTS.flatMap((q) => (q.platform?.key === 'rifle' && q.platform.pellets === 1 ? [q.platform] : []));

test('any rifle: one to the head, two or three to the body', () => {
  assert.ok(RIFLES.length > 3);
  for (const g of RIFLES) {
    const a = make(1); hit(a.w, a.p, LimbBit.HEAD, g.damage); assert.equal(a.p.s.alive, 0, `${g.name} to the head`);
    const b = make(1); let n = 0; while (b.p.s.alive && n < 9) { hit(b.w, b.p, n & 1 ? LimbBit.PLATE_CHEST : LimbBit.TORSO, g.damage); n++; }
    assert.ok(n === 2 || n === 3, `${g.name}: ${n}`);
  }
});
test('a hit limb is ruined but stays on; a blast takes it off', () => {
  const { w, p } = make(1), mask = p.s.mask;
  hit(w, p, LimbBit.LEG_L, 24); assert.ok(p.s.legHurt > 0.67, 'limps after one');
  hit(w, p, LimbBit.LEG_L, 24); hit(w, p, LimbBit.ARM_R, 24); hit(w, p, LimbBit.ARM_R, 24);
  assert.equal(p.s.mask, mask); assert.equal(p.s.alive, 1);
  hit(w, p, LimbBit.LEG_R, 85); assert.ok(!(p.s.mask & LimbBit.LEG_R));
});
test('an arm in the way is no shield: once ruined, rounds go through it', () => {
  for (const limb of [LimbBit.ARM_L, LimbBit.LEG_R]) { const { w, p } = make(1); let n = 0; while (p.s.alive && n < 20) { hit(w, p, limb, 24); n++; } assert.ok(n >= 4 && n <= 5, `${n} hits`); }
});
test('people flinch and stagger; machines and players do not', () => {
  const a = make(1); hit(a.w, a.p, LimbBit.TORSO, 24); assert.ok(a.p.s.vz > 0.5 && a.p.s.recP > 0.05 && a.p.s.fireCd > 0.1);
  for (const team of [0, ROGUES]) { const b = make(team); hit(b.w, b.p, LimbBit.TORSO, 24); assert.equal(b.p.s.vz, 0); assert.equal(b.p.s.recP, 0); assert.ok(b.p.s.alive); }
});
