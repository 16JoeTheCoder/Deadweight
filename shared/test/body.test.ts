// Cover without a key, and wounds instead of a health bar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { box, type Brush, type Level } from '../collide.ts';
import { castBody } from '../aim.ts';
import { Btn, Ev, LimbBit, bitIndex } from '../contracts.ts';
import { faint, isDown, partState, newPlayerState, STATE_KEYS, STATE_U32, copyState, roundState } from '../player.ts';
import { eyeX } from '../poses.ts';
import { BODY, COMBAT, MOVE } from '../tuning.ts';
import { World, newCmd } from '../world.ts';

const level = (...b: Brush[]): Level => ({ brushes: [box('sand', 0, -0.5, 0, 200, 1, 200), ...b], anchors: [], spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] });
function make(l: Level, team = 0, x = 0) {
  const w = new World(l), p = w.add(team, { x, y: 0, z: 0, yaw: 0 }), c = newCmd();
  return { w, p, s: p.s, c, run: (n: number) => { for (let i = 0; i < n; i++) { c.seq++; w.stepPlayer(p, c, 0); w.step(); } }, count: (t: number) => w.events.filter((e, i) => i < w.eventCount && e.type === t).length };
}
/** Rays from far in front of the wall, over the whole body: how many touch it. */
function seenFrom(s: Parameters<typeof castBody>[0], w: World): number {
  let n = 0;
  for (let y = 0.1; y < 2; y += 0.1) for (let x = -1; x <= 1; x += 0.05) {
    const t = castBody(s, s.x + x, y, 20, 0, 0, -20, 1);
    if (t < 1 && w.col.clear(s.x + x, y, 20, s.x + x, y, 20 - 20 * t)) n++;
  }
  return n;
}
const LOW = box('concrete', 0, 0.55, 1.05, 4, 1.1, 0.4);

test('low cover: standing still at it hides the whole body, aiming comes up, walking off ends it at once', () => {
  const r = make(level(LOW));
  r.run(60);
  assert.equal(r.s.cover, 1);
  assert.equal(seenFrom(r.s, r.w), 0, 'nothing shows');
  r.c.buttons = Btn.FIRE; r.run(20);
  assert.equal(r.count(Ev.FIRE), 0, 'no shots into the cover');
  r.c.buttons = Btn.ADS; r.run(25);
  assert.ok(r.s.peek === 1 && r.s.height > 1.8 && seenFrom(r.s, r.w) > 20);
  r.c.buttons = Btn.ADS | Btn.FIRE; r.run(4);
  assert.ok(r.count(Ev.FIRE) > 0);
  r.c.buttons = 0; r.run(30);
  assert.equal(seenFrom(r.s, r.w), 0);
  r.c.mz = -1; r.run(2);
  assert.ok(r.s.cover === 0 && r.s.height > 1.8);
  r.run(20);
  assert.ok(Math.hypot(r.s.vx, r.s.vz) > MOVE.walkSpeed - 0.1, 'full speed, no snag');
});
test('high cover: hidden behind the corner, leaning out of the open side to shoot', () => {
  for (const side of [1, -1]) {
    // The wall ends 0.5 m to the open side.
    const r = make(level(box('mud', -side * 2, 1.5, 1.05, 5, 3, 0.4)));
    r.run(60);
    assert.equal(r.s.cover, 2);
    assert.equal(seenFrom(r.s, r.w), 0, `side ${side}`);
    r.c.buttons = Btn.ADS; r.run(30);
    assert.ok(Math.sign(r.s.lean) === side && Math.abs(r.s.lean) > 0.95, `${r.s.lean}`);
    assert.ok(r.w.col.clear(eyeX(r.s), r.s.y + r.s.eye, r.s.z, eyeX(r.s), 1.5, 20), 'a clear shot');
    assert.ok(seenFrom(r.s, r.w) > 10);
    r.c.buttons = 0; r.run(30);
    assert.equal(seenFrom(r.s, r.w), 0);
  }
});
test('no cover from open ground, a plain wall, a thin pole or while sprinting past', () => {
  for (const b of [[], [box('mud', 0, 1.5, 1.05, 20, 3, 0.4)], [box('wood', 0, 1.5, 0.8, 0.2, 3, 0.2)]]) { const r = make(level(...b)); r.run(60); assert.equal(r.s.cover, 0); }
  const r = make(level(LOW), 0, -1.5);
  Object.assign(r.c, { mx: 1, buttons: Btn.SPRINT }); r.run(20);
  assert.equal(r.s.cover, 0);
});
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
