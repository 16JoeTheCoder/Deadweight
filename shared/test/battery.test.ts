// Slice 16 Stage 3: the heavy battery (two carry it, one gun hand each), fumes, a flat battery, and how far apart pumps and power stations stand.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Batteries, LIFT } from '../battery.ts';
import { Collider, box, type Level } from '../collide.ts';
import { Btn, LimbBit } from '../contracts.ts';
import { Highway } from '../gen/highway.ts';
import { networkOf } from '../gen/network.ts';
import { ClientSession, Loopback, ServerHost } from '../net.ts';
import { Gear, Seat, T, speedOf } from '../truck.ts';
import { CARRY } from '../tuning.ts';
import { Brains, World, newCmd, type Player } from '../world.ts';
import type { Cmd } from '../contracts.ts';

const say = (s: string): void => { if (process.env.SHOW) console.log(s); };
const level = (): Level => ({ brushes: [box('concrete', 0, -1, 0, 3000, 2, 3000)], anchors: [], spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] });
function yard() {
  const w = new World(level()); w.edge = 1500; w.freeGuns = false; w.autoRespawn = false;
  const v = w.fleet.add(0, 0, 40, 0), purse = { scrap: 0 }, b = w.batteries = new Batteries(w, [v.id], purse, () => 0);
  return { w, v, b, purse };
}
const steps = (w: World, secs: number, all: [Player, Partial<Cmd>][]): void => { for (let i = 0; i < secs * 60; i++) { for (const [p, c] of all) w.stepPlayer(p, Object.assign(newCmd(), { yaw: p.s.yaw }, c), 0); w.step(); } };
const pair = (y: ReturnType<typeof yard>): [Player, Player] => {
  const c = y.b.put(0, 0, 0, 1), p = y.w.add(0, { x: -0.95, y: 0, z: 0, yaw: 0 }), q = y.w.add(0, { x: 0.95, y: 0, z: 0, yaw: 0 });
  steps(y.w, 0.2, [[p, {}], [q, {}]]);
  assert.equal(p.s.offer, LIFT);
  steps(y.w, 0.1, [[p, { buttons: Btn.USE }], [q, { buttons: Btn.USE }]]); steps(y.w, 0.1, [[p, {}], [q, {}]]);
  assert.deepEqual([c.a, c.b, p.s.haul, q.s.haul], [p.id, q.id, 2, 2]);
  return [p, q];
};

test('alone it barely moves, together it goes, against each other it does not', () => {
  const one = yard(), c = one.b.put(0, 0, 0, 1), p = one.w.add(0, { x: -0.95, y: 0, z: 0, yaw: 0 });
  steps(one.w, 0.1, [[p, { buttons: Btn.USE }]]); steps(one.w, 3, [[p, { mz: 1 }]]);
  assert.ok(p.s.z > 1 && p.s.z < 3 && Math.hypot(c.x - p.s.x, c.z - p.s.z) < CARRY.arm + 0.1, `alone ${p.s.z.toFixed(2)} m in 3 s`);
  const two = yard(), [a, b] = pair(two);
  steps(two.w, 3, [[a, { mz: 1 }], [b, { mz: 1 }]]);
  assert.ok(a.s.z > 8 && Math.abs(a.s.z - b.s.z) < 0.3, `together ${a.s.z.toFixed(2)} m in 3 s`);
  const not = yard(), [x, y] = pair(not);
  steps(not.w, 3, [[x, { mz: 1 }], [y, { mz: -1 }]]);
  assert.ok(Math.abs((x.s.z + y.s.z) / 2) < 0.4 && Math.hypot(x.s.x - y.s.x, x.s.z - y.s.z) < CARRY.lose, `opposed ${x.s.z.toFixed(2)} ${y.s.z.toFixed(2)}`);
});

test('the other hand still shoots; a lost arm, a door or the key lets go', () => {
  const y = yard(), [a, b] = pair(y), mag = a.s.ammo0;
  steps(y.w, 1, [[a, { buttons: Btn.FIRE }], [b, {}]]);
  assert.ok(a.s.ammo0 < mag && a.s.haul === 2, `${mag} -> ${a.s.ammo0}`);
  b.s.mask &= ~(LimbBit.ARM_L | LimbBit.ARM_R);
  steps(y.w, 0.1, [[a, {}], [b, {}]]);
  assert.deepEqual([a.s.haul, b.s.haul], [1, 0]);
  steps(y.w, 0.1, [[a, { buttons: Btn.USE }]]);
  assert.equal(a.s.haul, 0); assert.equal(y.b.list[0].a, -1); assert.ok(y.b.list[0].live && y.b.list[0].y < 0.2);
});

test('beside the truck it goes in: battery and overclock full, the crew charged, scrap for it', () => {
  const y = yard(), [a, b] = pair(y);
  y.v.s[T.CHARGE] = 0.1; y.v.s[T.OC] = 0; a.s.power = 30;
  for (let i = 0; i < 40 && !y.b.truckBy(y.b.list[0]); i++) steps(y.w, 0.25, [[a, { mz: 1 }], [b, { mz: 1 }]]);
  steps(y.w, 0.1, [[a, {}], [b, {}]]); steps(y.w, 0.1, [[a, { buttons: Btn.USE }], [b, {}]]);
  assert.ok(!y.b.list[0].live && y.v.s[T.CHARGE] > 0.99 && y.v.s[T.OC] > 0.99 && a.s.power > 99 && y.purse.scrap === CARRY.scrap && a.s.haul === 0 && b.s.haul === 0);
});

test('a machine takes the other end by itself and goes the way the person goes', () => {
  const y = yard(), c = y.b.put(0, 0, 0, 1), p = y.w.add(0, { x: -0.95, y: 0, z: 0, yaw: 0 }), bot = y.w.add(0, { x: 7, y: 0, z: 4, yaw: 0 }, Brains.still);
  bot.brain = (q) => { q.cmd.mx = q.cmd.mz = q.cmd.buttons = 0; y.b.assist(q); };
  const bots = [{ p: bot }], run = (secs: number, k: Partial<Cmd>): void => { for (let i = 0; i < secs * 60; i++) { y.b.assign(bots); steps(y.w, 1 / 60, [[p, k]]); } };
  run(0.1, { buttons: Btn.USE });
  for (let i = 0; i < 12 && c.b < 0; i++) run(0.5, {});
  assert.equal(c.b, bot.id);
  const z = p.s.z;
  run(3, { mz: 1 });
  assert.ok(p.s.z - z > 6, `went ${(p.s.z - z).toFixed(1)} m with a machine`);
});

test('two people carry it at 100 ms and 5% loss without a jump', () => {
  const y = yard(), host = new ServerHost(y.w), l = level();
  const join = (x: number) => { const link = new Loopback(0.05, 0.05); link.jitter = 0.01; const p = host.join(link.server, 0, { x, y: 0, z: 0, yaw: 0 }), c = new ClientSession(l, new Collider(l.brushes), link.client); return { p, c, cmd: newCmd() }; };
  const c = y.b.put(0, 0, 0, 1), a = join(-0.95), b = join(0.95);
  let now = 0, far = 0;
  const run = (secs: number, f: (t: number) => void): void => { for (let i = 0; i < secs * 60; i++) { now += 1 / 60; f(i / 60); for (const q of [a, b]) { q.c.tick(now, q.cmd); far = Math.max(far, q.c.s.z); } host.tick(now); } };
  run(1.5, () => {}); run(0.2, () => { a.cmd.buttons = b.cmd.buttons = Btn.USE; }); run(0.5, () => { a.cmd.buttons = b.cmd.buttons = 0; });
  assert.ok(c.a >= 0 && c.b >= 0, 'both have an end');
  const before = [a.c.corrections, b.c.corrections];
  a.c.worst = b.c.worst = 0;
  // Straight, a corner, a stop, back.
  run(9, (t) => { const k = t < 3 ? [0, 1] : t < 5 ? [1, 0] : t < 6 ? [0, 0] : [0, -1]; for (const q of [a, b]) { q.cmd.mx = k[0]; q.cmd.mz = k[1]; } });
  const fixes = a.c.corrections + b.c.corrections - before[0] - before[1], worst = Math.max(a.c.worst, b.c.worst);
  say(`corrections ${fixes}, worst ${worst.toFixed(3)} m, got to ${far.toFixed(1)} m`);
  assert.ok(a.p.s.haul >= 2);
  assert.ok(worst < 0.1 && far > 7, `worst ${worst.toFixed(3)} m, got to ${far.toFixed(1)} m`);
  const seen = a.c.batteries[0];
  assert.ok(seen.live && seen.a === c.a && seen.b === c.b && Math.hypot(seen.x - c.x, seen.z - c.z) < 1);
});

test('on fumes and flat it still climbs; only the good things are gone', () => {
  const y = yard(), s = y.v.s, p = y.w.add(0, { x: 0, y: 0, z: 40, yaw: 0 });
  y.w.fleet.enter(p, y.v, Seat.DRIVER);
  s[T.FUEL] = 0; s[T.CHARGE] = 0; s[T.OC] = 1;
  steps(y.w, 14, [[p, { mz: 1, drive: 16 | 32 | Gear.FIRST }]]);
  assert.equal(s[T.STALL], 0); assert.equal(s[T.BURST], 0, 'no overclock on a flat battery');
  assert.ok(speedOf(s) > 2, `${(speedOf(s) * 3.6).toFixed(0)} km/h in first`);
});

test('pumps stand 6 to 8 km apart and every road has a power station', () => {
  for (const track of ['desert', 'europe'] as const) for (const length of ['short', 'long', 'story'] as const) for (let seed = 1; seed <= 40; seed++) {
    const net = networkOf(new Highway(seed, length, false, track), length), fuel = net.stops.filter((q) => q.kind === 'fuel').map((q) => q.z / 1000);
    assert.ok(fuel.length > 0 && fuel[0] < 8, `${track} ${length} ${seed}: first pumps at ${fuel[0]}`);
    for (let i = 1; i < fuel.length; i++) assert.ok(fuel[i] - fuel[i - 1] >= 5.9 && fuel[i] - fuel[i - 1] <= 8.2, `${track} ${length} ${seed}: ${fuel}`);
    assert.ok(net.totalM / 1000 - fuel[fuel.length - 1] < 10, `${track} ${length} ${seed}: home is ${net.totalM / 1000 - fuel[fuel.length - 1]} km from the last pumps`);
    assert.ok(net.stops.some((q) => q.power), `${track} ${length} ${seed}: no power station`);
  }
});
