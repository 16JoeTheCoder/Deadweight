// Wounds instead of a health bar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { box, type Brush, type Level } from '../collide.ts';
import { Btn, Ev, LimbBit, bitIndex } from '../contracts.ts';
import { faint, isDown, partState, newPlayerState, STATE_KEYS, STATE_U32, copyState, roundState } from '../player.ts';
import { BODY, COMBAT } from '../tuning.ts';
import { World, newCmd } from '../world.ts';

const level = (...b: Brush[]): Level => ({ brushes: [box('sand', 0, -0.5, 0, 200, 1, 200), ...b], anchors: [], spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] });
function make(l: Level, team = 0, x = 0) {
  const w = new World(l), p = w.add(team, { x, y: 0, z: 0, yaw: 0 }), c = newCmd();
  return { w, p, s: p.s, c, run: (n: number) => { for (let i = 0; i < n; i++) { c.seq++; w.stepPlayer(p, c, 0); w.step(); } }, count: (t: number) => w.events.filter((e, i) => i < w.eventCount && e.type === t).length };
}
test('parts go from fine to damaged to leaking, and slow the body', () => {
  const r = make(level()), leg = LimbBit.LEG_L, k = bitIndex(leg), hit = (bit: number, n: number) => r.w.damage(r.p, 99, bit, n, 0, 1, 0, 0, 0, 1, 0);
  const speed = () => { Object.assign(r.c, { mz: 1, buttons: Btn.SPRINT }); r.run(40); return Math.hypot(r.s.vx, r.s.vz); };
  const quick = speed();
  hit(leg, 35); assert.equal(partState(r.s.parts, k), 1);
  const hurt = speed(); assert.ok(hurt < quick);
  hit(leg, 30); assert.equal(partState(r.s.parts, k), 2);
  const limp = speed(); assert.ok(limp < hurt * 0.75, 'no sprint on a leaking leg');
  assert.ok(r.s.fluid < 1 && r.s.alive);
  hit(leg, 30); assert.equal(r.s.mask & leg, 0);
  const torso = r.p.integrity[1];
  assert.equal(torso, COMBAT.integrity[1], 'limb hits stay in the limb');
});
test('damage survives losing and refitting a limb, and a locker clears it', () => {
  const l = level(); l.resupply = [{ x: 30, y: 0, z: 0 }];
  const r = make(l), arm = LimbBit.ARM_L, k = bitIndex(arm);
  const refit = () => { r.c.buttons = Btn.MAGNET; r.run(150); r.c.buttons = 0; r.run(5); assert.ok(r.s.mask & arm); };
  r.w.damage(r.p, 99, arm, 25, 0, 1, 0, 0, 0, 1, 0);
  const left = r.p.integrity[k];
  r.w.sever(r.p, arm); r.run(40); refit();
  assert.equal(r.p.integrity[k], left);
  r.w.damage(r.p, 99, arm, 90, 0, 1, 0, 0, 0, 1, 0); r.run(200); refit();
  assert.ok(Math.abs(r.p.integrity[k] - r.w.full(r.p, k) * BODY.mended) < 1e-6 && r.s.fluid < 1);
  r.s.x = 30; r.run(200);
  assert.ok(r.p.integrity[k] === r.w.full(r.p, k) && r.s.fluid === 1 && r.s.parts === 0 && r.count(Ev.REPAIR) === 1);
});
test('people bleed out from a lost limb; a machine that runs dry stops, and can be started again', () => {
  const man = make(level(), 1);
  man.w.sever(man.p, LimbBit.ARM_L); man.run(60 * 9);
  assert.equal(man.s.alive, 1);
  man.run(60 * 4);
  assert.equal(man.count(Ev.DEATH), 1);
  const bot = make(level());
  bot.s.parts = 2 << 2; bot.s.fluid = 0.1; bot.run(60 * 7);
  assert.ok(faint(bot.s) > 0.7);
  bot.s.fluid = 0.0001; bot.run(2);
  assert.ok(isDown(bot.s) && bot.s.alive && bot.count(Ev.DOWN) === 1);
  Object.assign(bot.c, { mz: 1, buttons: Btn.FIRE }); const z = bot.s.z; bot.run(60);
  assert.ok(Math.abs(bot.s.z - z) < 0.05 && bot.count(Ev.FIRE) === 0);
  bot.s.fluid = 0.5; bot.run(60);
  assert.ok(bot.s.z > z + 1);
  bot.s.fluid = 0; bot.run(60 * (BODY.down + 1));
  // Nobody came: the head gives up on the body and carries on alone.
  assert.equal(bot.count(Ev.POP), 1); assert.ok(bot.s.alive && bot.s.mask === LimbBit.HEAD);
});
test('the torso never comes off, and is the end of the body', () => {
  for (const bit of [LimbBit.TORSO, LimbBit.HEAD]) {
    const r = make(level(), 1);
    r.w.damage(r.p, 99, bit, 101, 0, 1, 0, 0, 0, 1, 0);
    assert.ok(!r.s.alive && r.s.mask & LimbBit.TORSO);
  }
});

test('rounding and copying the state leave out no field', () => {
  const a = newPlayerState(), b = newPlayerState();
  STATE_KEYS.forEach((k, i) => { a[k] = i < STATE_KEYS.length - STATE_U32 ? 0.1 + i : i + 1; });
  copyState(b, a);
  assert.deepEqual(b, a);
  roundState(a);
  STATE_KEYS.forEach((k, i) => assert.equal(a[k], i < STATE_KEYS.length - STATE_U32 ? Math.fround(0.1 + i) : i + 1, k));
});
