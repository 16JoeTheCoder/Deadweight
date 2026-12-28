// Small things one can do with the truck: the horn calls the dead, flares hand a pack on, a hard turn throws clingers off, a part that falls off knocks down whoever runs behind.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { box, type Level } from '../collide.ts';
import { Ev, Op } from '../contracts.ts';
import { newFlareLureOut } from '../flares.ts';
import { Horde, ZKind, ZState } from '../horde.ts';
import { NoiseKind } from '../noise.ts';
import { Seat, T } from '../truck.ts';
import { Rig, Workshop } from '../workshop.ts';
import { World, newCmd } from '../world.ts';

const flat = (): Level => ({ brushes: [box('concrete', 0, -0.5, 0, 400, 1, 400)], anchors: [], spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] });
function yard() {
  const w = new World(flat()), v = w.fleet.add(0, 0, 0, 0), p = w.add(0, { x: 3, y: 0, z: 0, yaw: 0 });
  w.workshop = new Workshop(w, [v.id], { scrap: 0 }, () => 0, 7); w.horde = new Horde(w, 7); w.horde.directorOn = false;
  w.fleet.enter(p, v, Seat.DRIVER);
  const told = (bits: number): number => { let n = 0; for (let i = Math.max(0, w.eventCount - 400); i < w.eventCount; i++) { const e = w.events[i % w.events.length]; if (e.type === Ev.RIG && e.bits === bits) n += e.value; } return n; };
  return { w, v, p, h: w.horde, told };
}

test('the horn: only the driver, not more than once every 40 ticks, and the dead turn to it', () => {
  const { w, v, p, h } = yard(), c = newCmd();
  const loud = (): number => w.noiseField.slots.filter((q) => q.live && q.kind === NoiseKind.HORN).length;
  c.op = Op.HORN; w.stepPlayer(p, c, 0);
  assert.equal(loud(), 1, JSON.stringify([v.honked, v.s[T.CHARGE], p.s.seat, p.s.alive]));
  assert.equal(w.honk(p), false, 'too soon');
  const z = h.spawn(40, 0, 40, ZKind.RUNNER)!; const d0 = Math.hypot(z.x - v.s[T.X], z.z - v.s[T.Z]);
  c.op = 0; for (let i = 0; i < 60; i++) { w.stepPlayer(p, c, 0); w.step(); }
  assert.ok(Math.hypot(z.x - v.s[T.X], z.z - v.s[T.Z]) < d0 - 2, 'comes to the truck');
  assert.equal(w.honk(p), true, 'again later');
  w.fleet.pickSeat(p, Seat.PASSENGER); for (let i = 0; i < 60; i++) w.step();
  if (p.s.seat % 16 !== Seat.DRIVER + 1) assert.equal(w.honk(p), false, 'not from another seat');
});

test('two flares along a ditch: the pack goes to the first and then on to the second', () => {
  const { w } = yard(), out = newFlareLureOut(), f = w.flares.list;
  Object.assign(f[0], { live: true, x: 20, y: 0, z: 0, ttl: 30, seq: 1 }); Object.assign(f[1], { live: true, x: 40, y: 0, z: 0, ttl: 44, seq: 2 });
  assert.equal(w.flares.nearestLure(21, 0, 0, 0, out).x, 20, 'the new one is not burning well yet');
  f[1].ttl = 35;
  assert.equal(w.flares.nearestLure(21, 0, 0, 0, out).x, 40, 'then it takes them over');
  f[1].live = false;
  assert.equal(w.flares.nearestLure(21, 0, 0, 0, out).x, 20, 'and gives them back when it is out');
});

test('a hard turn throws the clingers off and says how many', () => {
  const { v, h, told } = yard();
  for (let i = 0; i < 3; i++) { const z = h.spawn(2 + i, 0, -3, ZKind.RUNNER)!; z.state = ZState.CLING; z.clingTruck = v.id; z.clingSlot = i; }
  for (let i = 0; i < 14; i++) { v.s[T.VX] += 0.4; v.s[T.VZ] = 15; h.tick(); }
  assert.equal(told(Rig.SHAKEN), 3); assert.ok(h.list.every((z) => !z.live || z.state !== ZState.CLING));
});

test('a part that comes off at speed bowls over the dead behind, one lying still does not', () => {
  const { w, v, h, told } = yard();
  v.s[T.VZ] = 24; const q = w.looseParts.shed(v, 0.5)!; q.vx = 0; q.vz = 16; q.vy = 0.5; q.y = 0.6;
  const zs = [6, 9].map((d) => h.spawn(q.x, 0, q.z + d, ZKind.RUNNER)!);
  for (let i = 0; i < 50; i++) w.looseParts.tick();
  assert.ok(told(Rig.BOWLED) >= 1 && zs.some((z) => z.state === ZState.STAGGER), `${told(Rig.BOWLED)}`);
  const z = h.spawn(q.x, 0, q.z, ZKind.RUNNER)!; q.vx = q.vz = 0; q.resting = true; for (let i = 0; i < 20; i++) w.looseParts.tick();
  assert.notEqual(z.state, ZState.STAGGER);
});
