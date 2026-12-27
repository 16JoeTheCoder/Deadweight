// The arm socket: an arm goes in, fights by itself, and always finds its way back to its owner.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { box, type Level } from '../collide.ts';
import { Btn, Ev, LimbBit, Op, Use, placeOf } from '../contracts.ts';
import { Horde, ZKind } from '../horde.ts';
import { restoreTruck, saveTruck } from '../open-trip.ts';
import { SOCK_IN, SOCK_OUT, SOCK_PICK, freeSeat } from '../socket.ts';
import { Seat, T, TRUCK_SCALE } from '../truck.ts';
import { DT } from '../tuning.ts';
import { Mount, Up, packUp } from '../upgrades.ts';
import { Rig, Workshop } from '../workshop.ts';
import { World, newCmd } from '../world.ts';

const flat = (): Level => ({ brushes: [box('concrete', 0, -0.5, 0, 400, 1, 400)], anchors: [], spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] });
const ARM = LimbBit.ARM_R, K = TRUCK_SCALE;
function yard(mount: number = Mount.BED_RR) {
  const w = new World(flat()), v = w.fleet.add(0, 0, 0, 0);
  w.workshop = new Workshop(w, [v.id], { scrap: 0 }, () => 0, 7); w.horde = new Horde(w, 7); w.horde.directorOn = false;
  w.workshop.set(v, mount, packUp(Up.ARMSOCKET, 1));
  const p = w.add(0, { x: 1.9 * K, y: 0, z: -2.15 * K, yaw: 0 }), c = newCmd();
  const step = (n = 1): void => { for (let i = 0; i < n; i++) { if (!p.brain) w.stepPlayer(p, c, 0); w.step(); } };
  const told = (bits: number): number[] => { const l: number[] = []; for (let i = Math.max(0, w.eventCount - w.events.length); i < w.eventCount; i++) { const e = w.events[i % w.events.length]; if (e.type === Ev.RIG && e.bits === bits) l.push(e.value); } return l; };
  const hold = (s: number): void => { c.buttons |= Btn.USE; step(Math.round(s / DT)); c.buttons &= ~Btn.USE; step(4); };
  return { w, v, h: w.horde, p, c, step, told, hold };
}

test('held on foot beside it the arm goes in, and out again', () => {
  const { w, v, p, step, told, hold } = yard();
  step(30);
  const offer = w.fleet.choices(p) >>> 16;
  assert.equal(offer & 15, Use.MEND); assert.equal((offer >> 4) & 63, SOCK_IN);
  hold(2);
  assert.equal(v.socketOwner, p.id); assert.equal(p.s.mask & (ARM | LimbBit.PLATE_ARM_R), 0);
  assert.equal((w.fleet.choices(p) >>> 20) & 63, SOCK_OUT);
  hold(2);
  assert.equal(v.socketOwner, -1); assert.ok(p.s.mask & ARM); assert.deepEqual(told(Rig.PLUGGED), [1, 0]);
});

test('it brings down what comes, as fast as one of the crew', () => {
  const { v, h, w, p, step, told } = yard();
  assert.ok(w.socket.work(p, v, SOCK_IN));
  for (let i = 0; i < 4; i++) h.spawn(-3 + i * 2, 0, -28, ZKind.RUNNER, 0, true);
  const t0 = w.tick;
  while (h.list.some((z) => z.live) && w.tick - t0 < 1200) step();
  const took = (w.tick - t0) * DT, shots = told(Rig.SOCKET), hits = shots.filter(Boolean).length / shots.length;
  console.log(`four runners from 28 m in ${took.toFixed(1)} s, ${shots.length} shots told, ${(hits * 100).toFixed(0)}% hit`);
  assert.ok(!h.list.some((z) => z.live) && took < 15, `${took} s`); assert.ok(hits > 0.3 && hits < 1);
});

test('nothing to shoot at, nothing shot; and never through the cab', () => {
  const { v, h, w, p, step, told } = yard();
  w.socket.work(p, v, SOCK_IN); step(120); assert.equal(told(Rig.SOCKET).length, 0);
  h.spawn(0.6, 0, 9, ZKind.RUNNER, Math.PI, true); step(6); assert.equal(told(Rig.SOCKET).length, 0);
});

test('nobody sits where it stands, on either side, and whoever sat there finds another seat', () => {
  for (const [mount, seat] of [[Mount.BED_RR, Seat.REAR], [Mount.BED_RL, Seat.LEFT]] as const) {
    const { w, v, p } = yard(mount);
    assert.ok(!w.fleet.enter(p, v, seat)); assert.notEqual(freeSeat(v), seat);
    assert.ok(w.fleet.enter(p, v, Seat.RIGHT)); assert.ok(!w.fleet.pickSeat(p, seat)); assert.equal(placeOf(p.s.seat), Seat.RIGHT);
    w.workshop!.set(v, mount, 0); assert.ok(w.fleet.pickSeat(p, seat));
    w.workshop!.set(v, mount, packUp(Up.ARMSOCKET, 1));
    assert.ok(p.s.seat && placeOf(p.s.seat) !== seat); assert.equal(v.seats[seat], -1);
  }
});

test('from a seat on the bed by the wheel, on the move too', () => {
  const { w, v, p, c, step } = yard();
  w.fleet.enter(p, v, Seat.RIGHT); v.s[T.VZ] = 12;
  c.op = Op.SEAT_PICK; c.opArg = SOCK_PICK; step(); c.op = Op.NONE;
  assert.equal(v.socketOwner, p.id); assert.equal(placeOf(p.s.seat), Seat.RIGHT); assert.ok(!(p.s.mask & ARM));
  assert.ok(w.fleet.pickSeat(p, SOCK_PICK)); assert.ok(p.s.mask & ARM);
});

test('the arm comes home: taken off, sold, moved, wrecked, knocked about', () => {
  { const { w, v, p } = yard(); w.socket.work(p, v, SOCK_IN); w.workshop!.set(v, Mount.BED_RR, 0); assert.equal(v.socketOwner, -1); assert.ok(p.s.mask & ARM); }
  { const { w, v, p } = yard(); w.socket.work(p, v, SOCK_IN); p.s.x = 30; w.fleet.wreck(v, -1); assert.ok(p.s.mask & ARM); assert.ok(p.integrity[3] < w.full(p, 3) * 0.2, 'a wreck ruins it'); }
  {
    const { w, v, p, told } = yard(); w.socket.work(p, v, SOCK_IN);
    w.socket.struck(v, 0.9 * K, -2.2 * K, 120); assert.equal(v.socketOwner, p.id); assert.ok(p.integrity[3] < w.full(p, 3), 'a blow hurts it');
    w.socket.struck(v, -0.9 * K, 2.2 * K, 900); assert.equal(v.socketOwner, p.id, 'not one at the other end');
    w.socket.struck(v, 0.9 * K, -2.2 * K, 260); assert.equal(v.socketOwner, -1); assert.ok(p.s.mask & ARM); assert.equal(told(Rig.PLUGGED).at(-1), 2);
  }
});

test('death, leaving, a new body and the save are clean', () => {
  { const { w, v, p, step } = yard(); w.socket.work(p, v, SOCK_IN); w.kill(p, p.id); step(); assert.equal(v.socketOwner, -1); w.respawn(p); step(); assert.ok(p.s.mask & ARM); }
  { const { w, v, p, step } = yard(); w.socket.work(p, v, SOCK_IN); w.remove(p.id); step(2); assert.equal(v.socketOwner, -1); }
  { const { w, v, p, step } = yard(); w.socket.work(p, v, SOCK_IN); w.restore(p); step(); assert.equal(v.socketOwner, -1, 'nobody has three arms'); }
  {
    const { w, v, p } = yard(); w.socket.work(p, v, SOCK_IN);
    const saved = saveTruck(v); assert.equal(saved.socketOwner, p.id);
    restoreTruck(v, saved, 0, 0, 0, 0, w.tick); assert.equal(v.socketOwner, -1); assert.equal(v.kit[Mount.BED_RR] & 63, Up.ARMSOCKET);
  }
});

test('an arm lent to the gun is no wound, another one still is', () => {
  const { w, v, p, step } = yard(); w.socket.work(p, v, SOCK_IN); step(600);
  assert.equal(p.s.fluid, 1);
  p.s.mask &= ~LimbBit.ARM_L; step(600); assert.ok(p.s.fluid < 1 && p.s.fluid > 0.9);
});
