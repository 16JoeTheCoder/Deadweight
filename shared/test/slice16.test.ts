// Slice 16 Stages 1 & 2 tests:
// - Hold-X car seat selection (Op.SEAT_PICK: any free/bot seat while moving, roof gated by platform, 255 exit)
// - Night-longer-than-day cycle (dayCycle)
// - Stronger zombies
// - Gentler, slower repair & overclock Q&A (4.5 s base window, 0 arm damage on miss)
// - Realistic up-to-250 km/h truck top speed & high-speed stability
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
import { Gear, Seat, T, newDrive, newTruck, speedOf, stepTruck } from '../truck.ts';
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

test('realistic highway truck hits ~250 km/h on overclock & Spare Engine Parts repair breakdowns', () => {
  const env = { col: new Collider([box('concrete', 0, -1, 0, 6000, 2, 6000)]), wet: 1, crash() {} };
  const s = newTruck();
  s[T.OC] = 1;
  s[T.BOOST] = 0.27; // Turbo fitted
  const d = newDrive();
  d.gear = Gear.FIRST;
  let peak = 0;
  for (let k = 0; k < 45 * 60; k++) {
    d.gas = 1;
    d.oc = s[T.OC] > 0.05 && k > 25 * 60 ? 1 : 0;
    d.gear = s[T.GEAR] < Gear.FIRST ? Gear.FIRST : gearFor(s, true);
    stepTruck(s, d, env);
    peak = Math.max(peak, speedOf(s) * 3.6);
  }
  assert.ok(peak >= 245 && peak <= 272, `top speed ${peak.toFixed(1)} km/h`);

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
