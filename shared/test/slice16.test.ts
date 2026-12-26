// Slice 16 Stages 1 & 2 tests:
// - Hold-X car seat selection (Op.SEAT_PICK: any free/bot seat while moving, roof gated by platform, 255 exit)
// - Night-longer-than-day cycle (dayCycle)
// - Stronger zombies
// - Gentler, slower repair & overclock Q&A (4.5 s base window, 0 arm damage on miss)
// - Stage 2b: a slow truck (95..100 km/h, a 6 s burst to 115..120, about 70 with half an engine), raiders a little faster
// - Consumable Spare Engine Parts (Up.PARTS) roadside field repair
import assert from 'node:assert/strict';
import test from 'node:test';
import { Collider, box } from '../collide.ts';
import { COMPOUND } from '../compound.ts';
import { Op, placeOf } from '../contracts.ts';
import { Horde, ZKind } from '../horde.ts';
import { Land } from '../land.ts';
import { levelOf } from '../match.ts';
import { BASE_PERFECT_TICKS, Mechanics } from '../mechanics.ts';
import { Open } from '../open.ts';
import { presentQuestion } from '../questions.ts';
import { gearFor } from '../driving.ts';
import { BURST, Gear, Seat, T, newDrive, newTruck, speedOf, stepTruck, type TruckState } from '../truck.ts';
import { DAY_CYCLE_S, dayCycle } from '../tuning.ts';
import { Up, packUp } from '../upgrades.ts';
import { PARTS_MOUNT } from '../workshop.ts';
import { Brains, World, newCmd } from '../world.ts';

test('Op.SEAT_PICK switches to any free or bot-occupied seat and exits on 255', () => {
  const w = new World(COMPOUND);
  const v = w.fleet.add(0, 0, 10, 0);
  const p = w.add(0, { x: 0, y: 0, z: 8, yaw: 0 });
  const bot = w.add(0, { x: 2, y: 0, z: 8, yaw: 0 }, Brains.still);
  w.fleet.enter(p, v, Seat.DRIVER);
  w.fleet.enter(bot, v, Seat.GUNNER);

  // Switch directly from Driver -> Gunner (swaps with allied bot cleanly).
  const c = newCmd();
  c.seq++; c.op = Op.SEAT_PICK; c.opArg = Seat.GUNNER;
  w.stepPlayer(p, c, 0);
  assert.equal(placeOf(p.s.seat), Seat.GUNNER);
  assert.equal(placeOf(bot.s.seat), Seat.DRIVER);

  // Switch to free Bed Left.
  c.seq++; c.op = Op.SEAT_PICK; c.opArg = Seat.LEFT;
  w.stepPlayer(p, c, 0);
  assert.equal(placeOf(p.s.seat), Seat.LEFT);

  // Exit via 255.
  c.seq++; c.op = Op.SEAT_PICK; c.opArg = 255;
  w.stepPlayer(p, c, 0);
  assert.equal(p.s.seat, 0);
});

test('dayCycle spends more than half the cycle in deep night and >60% in night/twilight', () => {
  let nightSteps = 0, darkSteps = 0, daySteps = 0;
  const N = 480;
  for (let i = 0; i < N; i++) {
    const c = dayCycle((i / N) * DAY_CYCLE_S);
    if (c.isNight) nightSteps++;
    if (c.night > 0 || c.dusk > 0) darkSteps++;
    if (c.day === 1) daySteps++;
  }
  assert.ok(nightSteps > daySteps * 1.5, `night ${nightSteps} vs day ${daySteps}`);
  assert.ok(darkSteps / N > 0.65, `dark share ${(darkSteps / N).toFixed(2)}`);
});

test('stronger zombies & gentler repair/overclock Q&A (no arm damage on miss, 4.5s perfect window)', () => {
  const w = new World(COMPOUND);
  const p = w.add(0, { x: 0, y: 0, z: 0, yaw: 0 });
  const v = w.fleet.add(0, 0, 4, 0);
  const h = w.horde = new Horde(w, 5);
  h.directorOn = false;
  const r = h.spawn(0, 0, 10, ZKind.RUNNER)!;
  const s = h.spawn(3, 0, 10, ZKind.SHAMBLER)!;
  assert.ok(r.hp >= 120 && s.hp >= 240, `buffed HP: runner=${r.hp} shambler=${s.hp}`);

  const mech = w.mechanics = new Mechanics(w, 12);
  assert.ok(BASE_PERFECT_TICKS >= 240, `generous window: ${BASE_PERFECT_TICKS} ticks`);
  const j = mech.start(p, v, 'overclock', 0, 100)!;
  const q = presentQuestion([], j.qIndex, j.choiceSeed);
  const hpBefore = p.integrity[3];
  const miss = mech.answer(p, (q.answer + 1) % 4, 150, 0, 0)!;
  assert.equal(miss.ok, false);
  assert.equal(p.integrity[3], hpBefore, 'wrong answer does not injure mechanic arm');
  // Clear lockout and answer 3.2 s later -> still perfect!
  j.lockout = 0;
  const q2 = presentQuestion([], j.qIndex, j.choiceSeed);
  const hit = mech.answer(p, q2.answer, 150 + 190, 0, 0)!;
  assert.ok(hit.ok && hit.perfect && v.s[T.OC] > 0.45, `generous OC charge: ${v.s[T.OC]}`);
});

const flat = { col: new Collider([box('concrete', 0, -1, 0, 9000, 2, 9000)]), wet: 1, crash() {} };
/** Flat out in the automatic box with what four robots and a few upgrades weigh; from `oc` seconds on with overclock held. */
function flatOut(secs: number, set: (s: TruckState) => void = () => {}, oc = Infinity, see: (s: TruckState, t: number) => void = () => {}): TruckState {
  const s = newTruck(), d = newDrive();
  s[T.LOAD] = 400; set(s);
  for (let k = 0; k < secs * 60; k++) {
    d.gas = 1; d.oc = k >= oc * 60 ? 1 : 0; d.gear = s[T.GEAR] < Gear.FIRST ? Gear.FIRST : gearFor(s);
    stepTruck(s, d, flat); see(s, k / 60);
  }
  return s;
}

test('the truck is slow: 95 to 100 km/h flat out, 0 to 60 in about ten seconds, reverse about 20, half an engine under 72', () => {
  let t60 = 0, top = 0;
  const s = flatOut(60, undefined, Infinity, (s, t) => { top = Math.max(top, speedOf(s)); if (!t60 && speedOf(s) > 60 / 3.6) t60 = t; });
  assert.ok(speedOf(s) > 26.3 && top < 27.9, `top ${speedOf(s).toFixed(2)}..${top.toFixed(2)} m/s`);
  assert.ok(t60 > 9 && t60 < 11, `0 to 60 in ${t60.toFixed(1)} s`);
  assert.ok(s[T.TEMP] < 105 && s[T.ENGINE] === 0, 'flat out on the flat does not hurt it');
  // Every upgrade that pulls makes it quicker, not faster.
  assert.ok(speedOf(flatOut(60, (q) => { q[T.BOOST] = 0.33; })) < 28.5);
  const hurt = flatOut(60, (q) => { q[T.ENGINE] = 0.5; });
  assert.ok(speedOf(hurt) > 17 && speedOf(hurt) <= 20, `half an engine: ${speedOf(hurt).toFixed(2)}`);
  assert.equal(hurt[T.GEAR], Gear.TOP, 'a hurt engine still finds its top gear');
  const r = newTruck(), d = newDrive(); d.gear = Gear.R; d.gas = 1;
  for (let k = 0; k < 900; k++) stepTruck(r, d, flat);
  assert.ok(speedOf(r) < -5 && speedOf(r) > -6.7, `reverse ${speedOf(r).toFixed(2)}`);
  assert.ok(r[T.WEAR] < 0.02, `reversing burns no clutch: ${r[T.WEAR].toFixed(3)}`);
});

test('overclock is a burst: to 115..120 km/h for about 6 s, however big the battery bank, then heat', () => {
  for (const [bank, boost] of [[0, 0], [1.2, 0.33]]) {
    let top = 0, quick = 0;
    const s = flatOut(60, (q) => { q[T.OC] = 1; q[T.BANK] = bank; q[T.BOOST] = boost; }, 30, (q) => { const v = speedOf(q); top = Math.max(top, v); if (v > 29.5) quick += 1 / 60; });
    assert.ok(top > 31.5 && top < 33.5, `burst ${top.toFixed(2)} m/s`);
    assert.ok(quick > 2 && quick < 9, `fast for ${quick.toFixed(1)} s`);
    assert.ok(speedOf(s) < 28.5);
  }
  // The burst comes back three times slower than it went.
  const s = newTruck(), d = newDrive(); s[T.BURST] = BURST.secs;
  for (let k = 0; k < 9 * 60; k++) stepTruck(s, d, flat);
  assert.ok(Math.abs(s[T.BURST] - 3) < 0.1, `${s[T.BURST]}`);
});

test('raiders are a little faster than the truck, slower than its burst or near it', () => {
  const car = speedOf(flatOut(60, (q) => { q[T.TUNE] = 0.12; })), bike = speedOf(flatOut(60, (q) => { q[T.TUNE] = 0.18; }));
  assert.ok(car > 29.5 && car < 32 && bike > car && bike < 33.5, `${car.toFixed(1)} ${bike.toFixed(1)}`);
});

test('Spare Engine Parts repair breakdowns', () => {
  // Spare Engine Parts kit fixes a broken-down truck in the field.
  const spec = { seed: 42, trucks: 1, length: 'short' as const, trip: true, dead: true };
  const land = new Land();
  const w = new World(levelOf('open', undefined, spec), land);
  new Open(w, land, spec);
  const v = w.fleet.list[0];
  const p = w.add(0, { x: v.s[T.X] - 2.2, y: v.s[T.Y], z: v.s[T.Z] - 1.5, yaw: 0 });
  v.s[T.ENGINE] = 0.85; v.s[T.RADIATOR] = 0.9; v.s[T.SUMP] = 0.8; v.s[T.STALL] = 1; v.s[T.TEMP] = 120; v.hull = 0.5;
  const crate = w.workshop!.drop(packUp(Up.PARTS, 1), p.s.x, p.s.z);
  assert.ok(w.workshop!.take(p));
  assert.equal(w.workshop!.held(p), crate);
  w.workshop!.bolt(p, v, PARTS_MOUNT);
  assert.equal(crate.live, false, 'parts crate consumed');
  assert.ok(v.s[T.ENGINE] < 0.25 && v.s[T.RADIATOR] < 0.25 && v.s[T.STALL] === 0 && v.s[T.TEMP] <= 85 && v.hull > 0.8);
});
