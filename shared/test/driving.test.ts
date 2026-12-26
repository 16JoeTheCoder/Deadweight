// Keys behind the wheel: the table of its own, and what the hands make of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeBinds, upgradeBinds, BINDS } from '../binds.ts';
import { DRIVE_KEYS, DRIVE_LIST, Hands } from '../driving.ts';
import { Collider, box } from '../collide.ts';
import { Gear, T, driveOf, newDrive, newTruck, speedOf, stepTruck, type TruckEnv } from '../truck.ts';
import { newCmd } from '../world.ts';

const table = Object.fromEntries(DRIVE_LIST.map((k) => [k, DRIVE_KEYS[k][1]]));
const env: TruckEnv = { col: new Collider([box('concrete', 0, -0.5, 0, 4000, 1, 4000)]), wet: 1, crash() {} };
const start = () => { const s = newTruck(0, 0.05, 0), h = new Hands(), c = newCmd(), d = newDrive(); h.take(s); return { s, h, run: (secs: number, auto = false) => { for (let i = 0; i < secs * 60; i++) { h.step(s, auto, c); stepTruck(s, driveOf(c, s, d), env); } } }; };

test('old saved keys load as they were, with the driving keys beside them at their defaults', () => {
  const saved = { forward: 'KeyW', grapple: 'KeyE', ping: 'KeyQ', jump: 'Space', kick: 'KeyG' }, foot = { ...saved, kick: 'KeyV', cover: 'KeyT' };
  const on = mergeBinds(foot, upgradeBinds(saved, BINDS, foot));
  assert.equal(on.grapple, 'KeyE'); assert.equal(on.ping, 'KeyQ'); assert.equal(on.jump, 'Space'); assert.equal(on.kick, 'KeyG');
  assert.deepEqual(mergeBinds(table, {}), table);
  // A key moved in one table takes nothing from the other, and never two from its own.
  const own = mergeBinds(table, { up: 'KeyR', down: 'KeyF' });
  assert.equal(own.up, 'KeyR'); assert.equal(new Set(Object.values(own)).size, DRIVE_LIST.length);
});
test('throttle from neutral takes first gear; E and Q go one gear at a time', () => {
  const { s, h, run } = start();
  h.down.add('gas'); run(1.5);
  assert.equal(s[T.GEAR], Gear.FIRST); assert.ok(speedOf(s) > 2);
  h.press('up'); h.down.delete('up'); run(0.6); assert.equal(s[T.GEAR], Gear.FIRST + 1);
  h.press('down'); h.down.delete('down'); run(0.1); assert.equal(s[T.GEAR], Gear.FIRST);
});
test('the brake held at a standstill reverses after half a second, and the throttle goes ahead again', () => {
  const { s, h, run } = start();
  run(0.3); h.down.add('brake'); run(0.4); assert.equal(s[T.GEAR], Gear.N);
  run(2); assert.equal(s[T.GEAR], Gear.BACK); assert.ok(speedOf(s) < -1.5, `${speedOf(s)}`);
  h.down.delete('brake'); h.down.add('gas'); run(3); assert.equal(s[T.GEAR], Gear.FIRST); assert.ok(speedOf(s) > 1);
});
test('reverse asked for at speed is refused, and the wish is dropped rather than kept for later', () => {
  const { s, h, run } = start();
  h.down.add('gas'); run(4); h.down.clear(); for (let i = 0; i < 2; i++) h.press('down');
  run(0.6); assert.notEqual(s[T.GEAR], Gear.R); assert.notEqual(h.want, Gear.R);
});
test('the automatic box runs through all gears and back without stalling', () => {
  const { s, h, run } = start();
  h.down.add('gas'); run(32, true); assert.ok(s[T.GEAR] >= Gear.TOP - 1, `gear ${s[T.GEAR]}`); assert.ok(speedOf(s) > 30, `${speedOf(s)}`);
  h.down.clear(); h.down.add('brake'); for (let i = 0; i < 20 && speedOf(s) > 3; i++) run(0.5, true);
  assert.ok(s[T.GEAR] <= Gear.FIRST + 1, `gear ${s[T.GEAR]}`); assert.equal(s[T.STALL], 0);
});
