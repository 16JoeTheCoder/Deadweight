import { ARM_IN } from '../fleet.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collider, box, type Brush, type Level } from '../collide.ts';
import { Btn, Ev, LimbBit, Move, Use, placeOf } from '../contracts.ts';
import { ClientSession, Loopback, ServerHost } from '../net.ts';
import { Gear, Pane, Seat, T, TRUCK, TRUCK_SCALE, TW, W0, axesOf, newAxes, rpmOf, speedOf } from '../truck.ts';
import { World, newCmd, type Player } from '../world.ts';
import type { Cmd, GameEvent } from '../contracts.ts';

const say = (s: string): void => { if (process.env.SHOW) console.log(s); };
const plain = (...more: Brush[]): Level => ({ brushes: [box('concrete', 0, -1, 0, 3000, 2, 3000), ...more], anchors: [], spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] });
const open = (l: Level): World => { const w = new World(l); w.edge = 1500; w.freeGuns = false; w.autoRespawn = false; return w; };
const hold = (w: World, p: Player, secs: number, c: Partial<Cmd>): void => { for (let i = 0; i < secs * 60; i++) { w.stepPlayer(p, Object.assign(newCmd(), { yaw: p.s.yaw }, c), 0); w.step(); } };

/** Two windows: a server and a client with its own copy of the level, 100 ms and lossy. */
function online(l: Level, lat = 0.05, jit = 0.01, loss = 0.05) {
  const w = open(l), host = new ServerHost(w), links: Loopback[] = [];
  const join = (x: number, z: number) => {
    const link = new Loopback(lat, loss), p = host.join(link.server, 0, { x, y: 0, z, yaw: 0 }), c = new ClientSession(l, new Collider(l.brushes), link.client), cmd = newCmd(), events: GameEvent[] = [];
    c.onEvent = (e) => { events.push({ ...e }); };
    link.jitter = jit;
    links.push(link);
    return { p, c, cmd, events };
  };
  let now = 0;
  const run = (secs: number, all: ReturnType<typeof join>[], each: (t: number) => void = () => {}): void => { for (let i = 0; i < secs * 60; i++) { now += 1 / 60; each(i / 60); for (const a of all) a.c.tick(now, a.cmd); host.tick(now); for (const a of all) a.c.interpolate(1); } };
  return { w, host, join, run };
}

test('in and out: by the nearest door, one to a seat, not above 15 km/h, never into an enemy truck', () => {
  const w = open(plain()), v = w.fleet.add(0, 0, 0, 0), a = w.add(0, { x: -1.6, y: 0, z: -0.2, yaw: 0 }), b = w.add(0, { x: -1.7, y: 0, z: 0, yaw: 0 }), foe = w.add(2, { x: 1.6, y: 0, z: -0.2, yaw: 0 });
  hold(w, a, 0.5, {});
  assert.equal(w.fleet.choices(a) & 15, Use.SEAT);
  hold(w, a, 0.1, { buttons: Btn.USE }); hold(w, a, 0.1, {});
  assert.equal(a.s.move, Move.SEAT); assert.equal(placeOf(a.s.seat), Seat.DRIVER);
  hold(w, b, 0.1, { buttons: Btn.USE }); hold(w, b, 0.1, {});
  assert.ok(b.s.move !== Move.SEAT || placeOf(b.s.seat) !== Seat.DRIVER);
  if (b.s.seat) w.fleet.leave(b);
  assert.equal(w.fleet.choices(foe) & 15, 0);
  v.s[T.VZ] = 6;
  assert.equal(w.fleet.choices(a) & 15, 0);
  hold(w, a, 0.1, { buttons: Btn.USE, drive: 16 | Gear.N }); hold(w, a, 0.1, { drive: 16 | Gear.N });
  assert.equal(a.s.move, Move.SEAT);
  hold(w, a, 6, { mz: -1, drive: 16 | Gear.N });
  hold(w, a, 0.1, { buttons: Btn.USE }); hold(w, a, 0.6, {});
  assert.ok(a.s.move === Move.GROUND && a.s.y > -0.01 && a.s.y < 0.1 && Math.abs(a.s.x - v.s[T.X]) > 1.1, `${a.s.move} ${a.s.x} ${a.s.y}`);
});

test('the dead, the headless and the removed leave their seat; the truck rolls out without them', () => {
  const w = open(plain()), v = w.fleet.add(0, 0, 0, 0), a = w.add(0, { x: 0, y: 0, z: 9, yaw: 0 }), b = w.add(0, { x: 0, y: 0, z: 9, yaw: 0 });
  w.fleet.enter(a, v, Seat.DRIVER); w.fleet.enter(b, v, Seat.GUNNER);
  const mag = a.s.ammo0, own = b.loadout;
  assert.notEqual(b.loadout.key, a.loadout.key);
  hold(w, a, 4, { mz: 1, drive: 16 | Gear.FIRST });
  const at = v.s[T.Z];
  assert.ok(at > 8, `went ${at}`);
  w.damage(a, b.id, LimbBit.TORSO, 9999, a.s.x, a.s.y, a.s.z, 0, 0, 0, 0);
  assert.equal(a.s.move, Move.HEAD); assert.equal(v.seats[0], -1); assert.equal(a.s.ammo0, mag);
  w.kill(b, a.id);
  assert.equal(v.seats[Seat.GUNNER], -1); assert.equal(b.s.ammo0, w.add(0, w.level.spawn).s.ammo0); assert.notEqual(b.loadout.key, own.key);
  for (let i = 0; i < 900; i++) w.step();
  assert.ok(v.s[T.Z] > at && Math.abs(speedOf(v.s)) < 0.05);
});

test('driver at 100 ms and 5% loss: gears arrive, prediction holds, dents and all', () => {
  const l = plain(box('concrete', 0, 0.42, 90, 8, 0.3, 12, { pitch: -0.1 }), box('concrete', 40, 2, 400, 80, 4, 1)), { w, join, run } = online(l), a = join(-3, 0), v = w.fleet.add(0, 0, 0, 0);
  run(0.6, [a]);
  w.fleet.enter(a.p, v, Seat.DRIVER);
  run(0.5, [a]);
  assert.ok(a.c.driving && a.c.own);
  let gear: number = Gear.FIRST, worstView = 0, last = [0, 0, 0];
  const shifts: number[] = [];
  run(16, [a], (t) => {
    const s = a.c.own!;
    if (s[T.SHIFT] === 0 && s[T.GEAR] === gear && rpmOf(s) > 3700 && gear < Gear.TOP) { gear++; shifts.push(gear); }
    Object.assign(a.cmd, { mz: t > 13 ? -1 : 1, mx: Math.sin(t * 0.8) * 0.25, drive: 16 | gear | (t > 14.5 ? 8 : 0) });
    // What is drawn never jumps: compare the step on screen with the speed.
    const n = a.c.trucks[0].now, d = Math.hypot(n[0] - last[0], n[1] - last[1], n[2] - last[2]);
    if (t > 0.1) worstView = Math.max(worstView, d - Math.hypot(n[7], n[8], n[9]) / 60);
    last = [n[0], n[1], n[2]];
  });
  say(`corrections ${a.c.truckFixes}, worst ${a.c.truckWorst.toExponential(1)} m, jump on screen ${worstView.toFixed(3)} m, gears ${shifts.join()}, server gear ${v.s[T.GEAR]}, at z ${v.s[T.Z].toFixed(0)}`);
  assert.ok(shifts.length >= 3 && v.s[T.GEAR] === gear);
  assert.ok(a.c.truckWorst < 0.01, `worst ${a.c.truckWorst}`);
  assert.ok(worstView < 0.05, `jump ${worstView}`);
  assert.ok(Math.hypot(a.c.self.x - a.c.trucks[0].now[0], a.c.self.z - a.c.trucks[0].now[2]) < 1);
});

test('a passenger at 25 m/s, 100 ms, 5% loss: every shot leaves from where the screen showed it', () => {
  const { w, join, run } = online(plain()), a = join(-3, 0), b = join(3, 0), v = w.fleet.add(0, 0, 0, 0), shots: GameEvent[] = [];
  run(0.6, [a, b]);
  w.fleet.enter(a.p, v, Seat.DRIVER); w.fleet.enter(b.p, v, Seat.PASSENGER);
  run(0.5, [a, b]);
  v.s[T.VZ] = 25; v.s[T.GEAR] = 5; for (let i = 0; i < 4; i++) v.s[W0 + i * 8 + TW.SPIN] = 25 / TRUCK.radius; v.touched = w.tick;
  a.cmd.drive = 16 | 5; a.cmd.mz = 0.6;
  let seen = w.eventCount;
  run(8, [a, b], (t) => {
    a.cmd.mx = Math.sin(t) * 0.15;
    b.cmd.yaw = 1.3 + Math.sin(t * 2) * 0.3; b.cmd.pitch = 0.05; b.cmd.buttons = t > 1 && t % 0.6 < 0.2 ? Btn.FIRE : t % 3 > 2.9 ? Btn.RELOAD : 0;
    for (; seen < w.eventCount; seen++) { const e = w.events[seen % w.events.length]; if (e.type === Ev.FIRE) shots.push({ ...e }); }
  });
  const mine = b.events.filter((e) => e.type === Ev.FIRE && e.who === b.p.id);
  let n = 0, worst = 0, sum = 0;
  for (const e of mine) {
    const o = shots.find((q) => q.bits === e.bits);
    if (!o) continue;
    // Where both cross a wall 40 m off to the right.
    const at = (q: GameEvent): [number, number] => { const u = 40 / Math.sin(q.yaw); return [q.z + Math.cos(q.yaw) * u, q.y - Math.tan(q.pitch) * u]; }, [z0, y0] = at(e), [z1, y1] = at(o), d = Math.hypot(z0 - z1 , y0 - y1);
    n++; sum += d; worst = Math.max(worst, d);
  }
  say(`${n} of ${mine.length} shots matched, mean ${(sum / n * 100).toFixed(2)} cm, worst ${(worst * 100).toFixed(1)} cm, speed ${speedOf(v.s).toFixed(1)}`);
  assert.ok(n > 15 && n >= mine.length - 2 && worst < 0.1, `${n} ${worst}`);
});

test('who may shoot where: not the driver, others in their arc, the gunner from the belt of the truck', () => {
  const w = open(plain()), v = w.fleet.add(0, 0, 0, 0), p = w.add(0, { x: 0, y: 0, z: 9, yaw: 0 });
  const fires = (seat: number, yaw: number): number => { w.fleet.enter(p, v, seat); let n = 0; const from = w.eventCount; hold(w, p, 0.6, { yaw, buttons: Btn.FIRE }); for (let i = from; i < w.eventCount; i++) if (w.events[i % w.events.length].type === Ev.FIRE) n++; hold(w, p, 0.2, { yaw }); return n; };
  assert.equal(fires(Seat.DRIVER, 0), 0);
  assert.ok(fires(Seat.PASSENGER, 1.3) > 0); assert.equal(fires(Seat.PASSENGER, -1.3), 0);
  assert.ok(fires(Seat.LEFT, -1.5) > 0); assert.equal(fires(Seat.LEFT, 1.5), 0);
  assert.ok(fires(Seat.GUNNER, 2.5) > 0);
  const left = p.s.ammo0;
  w.fleet.enter(p, v, Seat.REAR); assert.equal(v.belt, left); assert.notEqual(p.s.ammo0, left);
  w.fleet.enter(p, v, Seat.GUNNER); assert.equal(p.s.ammo0, left);
});

test('a truck is cover: it stops shots and sight, glass does not, and what is hit breaks', () => {
  const w = open(plain()), v = w.fleet.add(0, 0, 0, Math.PI / 2), p = w.add(0, { x: 0, y: 0, z: -12, yaw: 0 }), foe = w.add(2, { x: -1.7, y: 0, z: 1.8, yaw: Math.PI }, null, true);
  foe.brain = (q) => { q.cmd.buttons = 0; };
  for (let i = 0; i < 90; i++) w.step();
  const shoot = (x: number, y: number): void => { for (let i = 0; i < 6; i++) { p.s.ammo0 = 30; p.s.jam = 0; const d = 11.1, ey = p.s.y + p.s.eye, at = { yaw: Math.atan2(x - p.s.x, d), pitch: Math.atan2(ey - y, d) }; hold(w, p, 0.5, { ...at, buttons: Btn.ADS }); hold(w, p, 0.05, { ...at, buttons: Btn.FIRE | Btn.ADS }); hold(w, p, 0.3, at); } };
  const at = foe.integrity[1];
  shoot(-1.7, 0.9);
  assert.equal(foe.integrity[1], at, 'shot through the bed');
  assert.ok(!w.col.clear(0, 0.8, -5, 0, 0.8, 5) && w.col.clear(0, 2.6, -5, 0, 2.6, 5));
  // The side facing the shooter is its right: its front points to +X.
  shoot(1.5 * TRUCK_SCALE, 0.38 * TRUCK_SCALE); assert.ok(v.s[W0 + 1 * 8 + TW.FLAT] > 0.3, `tyre ${v.s[W0 + 8 + TW.FLAT]}`);
  shoot(-0.3 * TRUCK_SCALE, 1.45 * TRUCK_SCALE); assert.ok(v.glass[Pane.RIGHT] >= 1, `glass ${[...v.glass]}`);
});

test('mend from the seat or beside it, change seats standing still, push it back onto its wheels', () => {
  const w = open(plain()), v = w.fleet.add(0, 0, 0, 0), p = w.add(0, { x: 0, y: 0, z: 9, yaw: 0 }), bot = w.add(0, { x: 0, y: 0, z: 12, yaw: 0 }, (q) => { q.cmd.buttons = 0; });
  w.fleet.enter(p, v, Seat.PASSENGER); w.fleet.enter(bot, v, Seat.DRIVER);
  v.s[T.WEAR] = 0.08;
  assert.notEqual((w.fleet.choices(p) >>> 16) & 15, Use.MEND, 'light wear is not offered');
  v.s[T.WEAR] = 0;
  v.s[T.RADIATOR] = 0.6; v.s[T.TANK] = 0.5;
  hold(w, p, 0.2, {}); hold(w, p, 6, { buttons: Btn.USE }); hold(w, p, 0.2, {});
  assert.equal(v.s[T.RADIATOR], 0); assert.equal(v.s[T.TANK], 0.5, 'out of reach');
  hold(w, p, 0.2, {}); hold(w, p, 4, { buttons: Btn.USE }); hold(w, p, 0.2, {});
  assert.equal(placeOf(p.s.seat), Seat.DRIVER); assert.equal(placeOf(bot.s.seat), Seat.PASSENGER);
  w.fleet.leave(p); w.fleet.leave(bot);
  v.s[T.QX] = 0; v.s[T.QY] = 0; v.s[T.QZ] = Math.SQRT1_2; v.s[T.QW] = Math.SQRT1_2; v.s[T.Y] = 1.15; v.moved = w.tick;
  hold(w, p, 3, {});
  assert.ok(axesOf(v.s, newAxes())[4] < 0.4, 'lies on its side');
  p.s.x = v.s[T.X] + 2.4; p.s.z = v.s[T.Z]; hold(w, p, 0.2, {});
  assert.equal((w.fleet.choices(p) >>> 16) & 15, Use.RIGHT);
  hold(w, p, 5, { buttons: Btn.USE }); hold(w, p, 3, {});
  assert.ok(axesOf(v.s, newAxes())[4] > 0.98, `up ${axesOf(v.s, newAxes())[4]}`);
});

test('a crash marks it, breaks what is behind, and whoever joins later sees the same dents', () => {
  const l = plain(box('concrete', 0, 2, 60, 30, 4, 1)), { w, join, run } = online(l), a = join(-3, 0), v = w.fleet.add(0, 0, 0, 0);
  run(0.5, [a]);
  w.fleet.enter(a.p, v, Seat.DRIVER);
  v.s[T.VZ] = 20; for (let i = 0; i < 4; i++) v.s[W0 + i * 8 + TW.SPIN] = 20 / TRUCK.radius; v.touched = w.tick;
  run(5, [a], () => { a.cmd.drive = 16 | Gear.N; });
  say(`dents ${v.dents.map((d) => `${d.x.toFixed(1)},${d.y.toFixed(1)},${d.z.toFixed(1)}:${d.e.toFixed(0)}kJ`).join(' ')}; radiator ${v.s[T.RADIATOR].toFixed(2)} engine ${v.s[T.ENGINE].toFixed(2)} hull ${v.hull.toFixed(2)} glass ${[...v.glass]} driver ${a.p.integrity[1].toFixed(0)}`);
  assert.ok(v.dents.length >= 1 && v.s[T.RADIATOR] > 0.2 && v.glass[Pane.WIND] > 0);
  const b = join(-6, 0);
  run(1.5, [a, b]);
  for (const c of [a.c, b.c]) {
    assert.equal(c.trucks[0].dents.length, v.dents.length);
    c.trucks[0].dents.forEach((d, i) => assert.ok(Math.hypot(d.x - v.dents[i].x, d.y - v.dents[i].y, d.z - v.dents[i].z) < 0.03 && Math.abs(d.e - v.dents[i].e) < 0.05));
    assert.ok(Math.abs(c.trucks[0].radiator - v.s[T.RADIATOR]) < 0.01);
    assert.deepEqual([...c.trucks[0].glass], [...v.glass]);
  }
});

test('people in the way are hurt by enemies at speed and only shoved by friends; two trucks share a blow', () => {
  const run = (team: number): { hurt: number; moved: number } => {
    const w = open(plain()), v = w.fleet.add(0, 0, 0, 0), a = w.add(0, { x: 0, y: 0, z: -9, yaw: 0 }), o = w.add(team, { x: 0.3, y: 0, z: 20, yaw: 0 }, (q) => { q.cmd.buttons = 0; });
    w.fleet.enter(a, v, Seat.DRIVER); v.s[T.VZ] = 15; for (let i = 0; i < 4; i++) v.s[W0 + i * 8 + TW.SPIN] = 15 / TRUCK.radius;
    const full = o.integrity[1];
    hold(w, a, 3, { drive: 16 | Gear.N });
    return { hurt: full - o.integrity[1] + (o.s.alive ? 0 : 999), moved: o.s.z - 20 };
  };
  const foe = run(2), friend = run(0);
  say(`foe ${JSON.stringify(foe)} friend ${JSON.stringify(friend)}`);
  assert.ok(foe.hurt > 80 && friend.hurt < 30 && friend.moved > 2);
  const w = open(plain()), v = w.fleet.add(0, 0, 0, 0), o = w.fleet.add(0.2, 0, 30, 0);
  v.s[T.VZ] = 14; for (let i = 0; i < 4; i++) v.s[W0 + i * 8 + TW.SPIN] = 14 / TRUCK.radius;
  let most = 0;
  for (let i = 0; i < 240; i++) { w.step(); most = Math.max(most, o.s[T.VZ]); }
  say(`rammed truck reached ${most.toFixed(1)} m/s, dents ${v.dents.length} and ${o.dents.length}`);
  assert.ok(most > 3 && most < 11 && o.s[T.Z] > 31 && v.s[T.Z] < o.s[T.Z] - 4);
});

test('shot to pieces it burns, throws everybody out and is a wreck; on foot one can lean on a truck', () => {
  const w = open(plain()), v = w.fleet.add(0, 0, 0, 0), a = w.add(0, { x: -3, y: 0, z: 0, yaw: Math.PI / 2 });
  hold(w, a, 2, { yaw: Math.PI / 2, mz: 1 });
  assert.ok(a.s.x < -1.2 * TRUCK_SCALE && a.s.x > -1.45 * TRUCK_SCALE, `walked to ${a.s.x}`);
  w.fleet.enter(a, v, Seat.DRIVER);
  v.hull = 0.01; v.s[T.TANK] = 0.99;
  const foe = w.add(2, { x: 0, y: 0, z: 14, yaw: Math.PI });
  hold(w, foe, 2, { yaw: Math.PI, pitch: Math.atan2(1.68 - 0.8, 12), buttons: Btn.FIRE });
  assert.ok(v.fire > 0 || v.s[T.DEAD] > 0, `hull ${v.hull}`);
  hold(w, foe, 11, {});
  assert.equal(v.s[T.DEAD], 1); assert.equal(a.s.seat, 0); assert.equal(w.fleet.enter(a, v, Seat.DRIVER), false);
});

test('arm-in-engine trick keeps a ruined engine running one-armed and returns the arm when removed', () => {
  const w = open(plain()), v = w.fleet.add(0, 0, 0, 0), p = w.add(0, { x: 0, y: 0, z: 9, yaw: 0 });
  w.fleet.enter(p, v, Seat.DRIVER);
  v.s[T.ENGINE] = 0.95; v.s[T.STALL] = 1;
  hold(w, p, 0.2, {});
  assert.equal((w.fleet.choices(p) >>> 16) & 15, Use.MEND);
  hold(w, p, 2.2, { buttons: Btn.USE }); hold(w, p, 0.2, {});
  assert.equal(v.armOwner, p.id);
  assert.equal(p.s.mask & LimbBit.ARM_R, 0, 'right arm is in the engine');
  assert.ok(v.s[T.ENGINE] < 0.6 && v.s[T.STALL] === 0, 'truck runs with arm plugged in');
  hold(w, p, 2.2, { buttons: Btn.USE }); hold(w, p, 0.2, {});
  assert.equal(v.armOwner, -1);
  assert.ok((p.s.mask & LimbBit.ARM_R) !== 0, 'right arm returned');
});

test('an engine an arm was taken out of can be mended with tools: no endless loop for one person alone', () => {
  const w = open(plain()), v = w.fleet.add(0, 0, 0, 0), p = w.add(0, { x: 0, y: 0, z: 9, yaw: 0 }), part = () => (w.fleet.choices(p) >>> 20) & 63;
  w.fleet.enter(p, v, Seat.DRIVER);
  v.s[T.ENGINE] = 1; hold(w, p, 0.2, {});
  assert.equal(part(), ARM_IN);
  v.s[T.ENGINE] = 0.9; hold(w, p, 0.2, {});
  assert.notEqual(part(), ARM_IN);
});

test('leaving a moving truck as passenger clears the hull with no runaway corrections at 100 ms and 5% loss', () => {
  const { w, join, run } = online(plain()), a = join(-3, 0), b = join(3, 0), v = w.fleet.add(0, 0, 0, 0);
  run(0.5, [a, b]);
  w.fleet.enter(a.p, v, Seat.DRIVER);
  w.fleet.enter(b.p, v, Seat.GUNNER);
  run(1.5, [a, b], (t) => { Object.assign(a.cmd, { mz: 1, drive: 16 | (t < 0.7 ? Gear.FIRST : Gear.FIRST + 1) }); });
  const before = b.c.corrections;
  w.fleet.leave(b.p);
  run(1.5, [a, b], () => { Object.assign(a.cmd, { mz: 1, drive: 16 | (Gear.FIRST + 1) }); });
  assert.ok(b.c.corrections - before <= 3, `passenger exit corrections=${b.c.corrections - before}`);
  assert.equal(b.p.s.grounded, 1, 'passenger landed cleanly on foot');
});
