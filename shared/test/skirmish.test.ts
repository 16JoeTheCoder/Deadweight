// The skirmish runs by itself: waves come, end, and the same seed gives the same fight.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Kit } from '../contracts.ts';
import { COMPOUND } from '../compound.ts';
import { Skirmish } from '../skirmish.ts';
import { World } from '../world.ts';

function play(seed: number, seconds: number, wave = 0, each?: (w: World, sk: Skirmish) => void): { w: World; sk: Skirmish } {
  const w = new World(COMPOUND), me = w.add(0, COMPOUND.spawn), sk = new Skirmish(w, me, seed);
  sk.wave = wave;
  for (let i = 0; i < seconds * 60; i++) { sk.tick(); w.step(); each?.(w, sk); }
  return { w, sk };
}
const where = (w: World) => w.players.map((p) => [p.id, p.s.alive, p.s.mask, p.s.x, p.s.y, p.s.z, p.s.yaw].join()).join('\n');

test('the same seed plays the same skirmish', () => {
  const a = play(5, 40), b = play(5, 40), c = play(6, 40);
  assert.equal(where(a.w), where(b.w));
  assert.notEqual(where(a.w), where(c.w));
});
test('at most 16 enemies at once, and the last wave brings every special enemy', () => {
  let most = 0, kits = 0;
  play(3, 60, 4, (w) => { const foes = w.players.filter((p) => p.team === 1 && p.s.alive); most = Math.max(most, foes.length); for (const p of foes) kits |= p.s.gear; });
  assert.ok(most > 4 && most <= 16, `${most}`);
  for (const [name, bit] of Object.entries(Kit)) assert.ok(kits & bit, name);
});
test('a wave comes even when the player stares at the way in', () => {
  // Seeds that once waited for ever.
  for (const seed of [1, 11]) { let seen = 0; play(seed, 45, 0, (w) => { seen = Math.max(seen, w.players.filter((p) => p.team === 1).length); }); assert.ok(seen >= 4, `seed ${seed}: ${seen}`); }
});
