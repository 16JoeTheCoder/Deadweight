// The man-sling: somebody lies down, somebody pulls, and the way through the air is the same on the server and on the machine of whoever flies.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { box, type Level } from '../collide.ts';
import { Btn, Ev, Move, Op, Use, placeOf, useOf } from '../contracts.ts';
import { CHUNK } from '../frame.ts';
import { Horde, ZKind } from '../horde.ts';
import { Land } from '../land.ts';
import { Match, levelOf } from '../match.ts';
import { ClientSession, type Transport } from '../net.ts';
import { LATCH, THROW } from '../sling.ts';
import { Stream } from '../stream.ts';
import { DOCK_SEAT, Gear, Seat, T, TRUCK_SCALE } from '../truck.ts';
import { DT } from '../tuning.ts';
import { Mount, Up, packUp } from '../upgrades.ts';
import { Rig, Workshop } from '../workshop.ts';
import { World, newCmd } from '../world.ts';

const flat = (): Level => ({ brushes: [box('concrete', 0, -0.5, 0, 600, 1, 600)], anchors: [], spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] });
function yard(fitted = true, on = true) {
  const w = new World(flat()), v = w.fleet.add(0, 0, 0, 0);
  w.workshop = new Workshop(w, [v.id], { scrap: 0 }, () => 0, 7); w.workshop.sling = on; w.horde = new Horde(w, 7); w.horde.directorOn = false;
  if (fitted) w.workshop.set(v, Mount.TAIL, packUp(Up.SLING, 1));
  const [p, q] = [0, 1].map((i) => w.add(0, { x: 0.2, y: 0, z: -4 * TRUCK_SCALE - i * 2, yaw: 0 })), c = newCmd(), d = newCmd();
  const step = (n = 1): void => { for (let i = 0; i < n; i++) { w.stepPlayer(p, c, 0); if (!q.brain) w.stepPlayer(q, d, 0); w.step(); } };
  const told = (): number[] => { const l: number[] = []; for (let i = Math.max(0, w.eventCount - w.events.length); i < w.eventCount; i++) { const e = w.events[i % w.events.length]; if (e.type === Ev.RIG && e.bits === Rig.SLUNG) l.push(e.value); } return l; };
  return { w, v, p, q, c, d, step, told };
}

test('a tap at the tail lies down, a tap from the bed pulls the latch, and it is 25 to 40 metres, unhurt', () => {
  const { w, v, p, q, c, d, step, told } = yard();
  p.s.z = -3.3 * TRUCK_SCALE; step(20);
  c.buttons = Btn.USE; step(3); c.buttons = 0; step(4);
  assert.equal(placeOf(p.s.seat), DOCK_SEAT); assert.equal(v.dockMount, Mount.TAIL);
  assert.ok(w.fleet.enter(q, v, Seat.REAR)); step(8);
  assert.equal(w.fleet.choices(q) & 0x7fff, useOf(Use.MEND, LATCH));
  const z0 = p.s.z, whole = [...p.integrity];
  d.buttons = Btn.USE; step(3); d.buttons = 0; step(4); assert.ok(v.fling > 0);
  step(THROW.fuse); assert.equal(p.s.seat, 0); assert.equal(v.docked, -1);
  let top = 0; for (let i = 0; i < 200 && !p.s.grounded; i++) { step(); top = Math.max(top, p.s.y); }
  const far = z0 - p.s.z;
  console.log(`thrown ${far.toFixed(1)} m, ${top.toFixed(1)} m high`);
  assert.ok(far > 25 && far < 40 && top > 5, `${far} m, ${top} m`); assert.deepEqual([...p.integrity], whole); assert.deepEqual(told(), [0, 1]);
});

test('coming down on a big one hurts it a lot, on nobody nothing', () => {
  const { w, v, p, q, step, told } = yard();
  w.fleet.enter(p, v, DOCK_SEAT); w.fleet.enter(q, v, Seat.LEFT); step(5);
  const z = w.horde!.spawn(p.s.x, 0, p.s.z - 27, ZKind.YOKE, 0, true)!, hp = z.hp;
  assert.ok(w.manSling.pull(v, q.id));
  for (let i = 0; i < 160 && told().length < 3; i++) { z.x = p.s.seat ? z.x : p.s.x; z.z = p.s.seat ? z.z : Math.min(z.z, p.s.z); step(); }
  assert.deepEqual(told(), [0, 1, 2]); assert.ok(!z.live || z.hp < hp - 500, `${hp} to ${z.hp}`); assert.ok(p.s.alive);
});

test('a machine on the bed pulls when the one in the cradle says so; by the wheel one gets in on the move', () => {
  const { w, v, p, q, c, step, told } = yard();
  w.fleet.enter(p, v, Seat.LEFT); w.fleet.enter(q, v, Seat.GUNNER); q.brain = () => {}; v.s[T.VZ] = 15;
  c.op = Op.SEAT_PICK; c.opArg = DOCK_SEAT; step(); c.op = Op.NONE; assert.equal(placeOf(p.s.seat), DOCK_SEAT); assert.equal(v.seats[Seat.LEFT], -1);
  step(10); assert.deepEqual(told(), []);
  c.buttons = Btn.FIRE; step(2); c.buttons = 0; step(THROW.fuse + 4); assert.deepEqual(told(), [0, 1]); assert.equal(p.s.move, Move.AIR);
});

test('without the part, or without the switch, there is none of it', () => {
  { const { w, v, p } = yard(false); assert.ok(!w.fleet.enter(p, v, DOCK_SEAT)); assert.ok(!w.manSling.pull(v, 0)); }
  { const { w } = yard(false, false); assert.equal((w.workshop as unknown as { pool: number }).pool & (1 << Up.SLING), 0); }
});

for (const [rtt, loss] of [[0.1, 0.05], [0.15, 0.03]]) test(`the flight is foreseen at ${rtt * 1000} ms and ${loss * 100}% loss`, () => {
  const open = { seed: 5, trucks: 1, sling: true }, m = new Match({ mode: 'open', rttMs: 0, lossPct: 0, bots: 0, open, rules: {}, tuning: {} }), w = m.world, truck = w.fleet.list[0];
  truck.kit[Mount.TAIL] = packUp(Up.SLING, 1);
  let seed = 3, now = 0;
  const rnd = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pipe = (): Transport => {
    const q: [number, Uint8Array][] = []; let last = 0;
    return { send: (d) => { last = Math.max(last, now + rtt / 2 + rnd() * 0.008 + (rnd() < loss ? 0.04 + rtt : 0)); q.push([last, d.slice()]); }, receive: () => (q.length && q[0][0] <= now ? q.shift()![1] : null) };
  };
  const seats = [Seat.DRIVER, Seat.LEFT].map((seat) => {
    const up = pipe(), down = pipe(), land = new Land(), stream = new Stream(open.seed, land, 3, 2), player = m.attach({ send: down.send, receive: up.receive }, -1, null).player;
    w.fleet.enter(player, truck, seat);
    const c = new ClientSession(levelOf('open', undefined, open), land, { send: up.send, receive: down.receive });
    stream.step(40, 40); c.onShift = () => land.origin(c.originX, c.originZ);
    return { c, stream, cmd: newCmd(), player };
  });
  const [ann, bo] = seats;
  let throws = 0, worst = 0, step = 0, at = 0, zWas = 0;
  for (let t = 0; t < 60 * 40; t++) {
    now = t * DT;
    if (t > 600 && !bo.player.s.seat && bo.player.s.grounded && t - at > 240) { w.fleet.enter(bo.player, truck, DOCK_SEAT); at = t; }
    if (placeOf(bo.player.s.seat) === DOCK_SEAT && t - at === 90) w.manSling.pull(truck, 0);
    if (t === 600) { w.fleet.enter(bo.player, truck, DOCK_SEAT); at = t; }
    m.tick();
    const o = ann.c.own, k = ann.cmd;
    if (o) {
      const a = ann.c.trucks[0].axes, z = o[T.Z] + ann.c.originZ * CHUNK + 9 + Math.hypot(o[T.VX], o[T.VZ]) * 0.7, want = Math.atan2(ann.stream.road.x(z) - o[T.X] - ann.c.originX * CHUNK, z - o[T.Z] - ann.c.originZ * CHUNK);
      k.mx = Math.max(-1, Math.min(1, (want - Math.atan2(a[6], a[8])) * 4)); k.mz = Math.hypot(o[T.VX], o[T.VZ]) > 17 ? 0 : 1;
      k.drive = 16 | (o[T.GEAR] < Gear.FIRST ? Gear.FIRST : o[T.REV] * 9.55 > 3600 && o[T.SHIFT] <= 0 ? Math.min(Gear.TOP, o[T.GEAR] + 1) : o[T.GEAR]);
    }
    const was = bo.c.s.seat;
    const x = bo.c.s.x, y = bo.c.s.y, z0 = bo.c.s.z, flew = !was && !bo.c.s.grounded && bo.c.s.move === Move.AIR;
    for (const s of seats) { s.c.tick(now, s.cmd); s.c.interpolate(1); s.stream.step(s.c.s.z, s.c.s.z); }
    if (was && !bo.c.s.seat) { throws++; zWas = t; }
    // On their way every step is as long as their speed says; whatever is over is the server putting them right. (`worst` counts the seat they were in as well.)
    const n = bo.c.s;
    if (flew && !n.grounded && !n.seat && Math.abs(n.z - z0) < 100) worst = Math.max(worst, Math.hypot(n.x - x - n.vx * DT, n.y - y - n.vy * DT, n.z - z0 - n.vz * DT));
    if (t - at === 200) step = zWas - at;
  }
  console.log(`rtt ${rtt}: ${throws} throws, put right by ${worst.toFixed(3)} m at worst; seen to go ${step - 90} ticks after the latch`);
  assert.ok(throws >= 4, `${throws} throws`); assert.ok(worst < 0.5, `put right by ${worst} m`);
});
