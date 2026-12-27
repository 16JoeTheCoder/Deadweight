// The Thumper: three beats and a shot, what six metres of it do, and the kick that reaches the driver's own machine on the same tick.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { box, type Level } from '../collide.ts';
import { Btn, Ev, Move, placeOf } from '../contracts.ts';
import { CHUNK } from '../frame.ts';
import { Horde, ZKind, ZState } from '../horde.ts';
import { Land } from '../land.ts';
import { Match, levelOf } from '../match.ts';
import { ClientSession, type Transport } from '../net.ts';
import { Stream } from '../stream.ts';
import { THUMPER, beatOf } from '../thumper.ts';
import { Gear, Seat, T } from '../truck.ts';
import { DT } from '../tuning.ts';
import { Mount, Up, packUp } from '../upgrades.ts';
import { Rig, Workshop } from '../workshop.ts';
import { World, newCmd, type Player } from '../world.ts';

const flat = (): Level => ({ brushes: [box('concrete', 0, -0.5, 0, 400, 1, 400)], anchors: [], spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] });
function yard(...seats: number[]) {
  const w = new World(flat()), v = w.fleet.add(0, 0, 0, 0);
  w.workshop = new Workshop(w, [v.id], { scrap: 0 }, () => 0, 7); w.horde = new Horde(w, 7); w.horde.directorOn = false;
  w.workshop.set(v, Mount.BED_FL, packUp(Up.THUMPER, 1));
  const crew = seats.map((k) => { const p = w.add(0, { x: 3, y: 0, z: k, yaw: 0 }); assert.ok(w.fleet.enter(p, v, k)); return { p, c: newCmd() }; });
  const step = (n = 1): void => { for (let i = 0; i < n; i++) { for (const q of crew) if (!q.p.brain) w.stepPlayer(q.p, q.c, 0); w.step(); } };
  const told = (bits: number): number[] => { const l: number[] = []; for (let i = Math.max(0, w.eventCount - w.events.length); i < w.eventCount; i++) { const e = w.events[i % w.events.length]; if (e.type === Ev.RIG && e.bits === bits) l.push(e.value); } return l; };
  /** One press of the loader, held so long. */
  const press = (q: { c: { buttons: number } }, s: number, rest = 8): void => { q.c.buttons |= Btn.USE; step(Math.round(s / DT)); q.c.buttons &= ~Btn.USE; step(rest); };
  return { w, v, h: w.horde, crew, step, told, press };
}

test('three good beats in under three seconds, one shell, one shot; the gun of the bed keeps quiet', () => {
  const { w, v, crew, told, press, step } = yard(Seat.GUNNER, Seat.RIGHT), [gun, load] = crew;
  gun.c.yaw = 0.6; gun.c.buttons = Btn.FIRE;
  const belt = gun.p.s.ammo0, t0 = w.tick;
  for (let i = 0; i < 3; i++) press(load, 0.6);
  assert.ok((w.tick - t0) * DT < 2.6, `${((w.tick - t0) * DT).toFixed(2)} s`);
  assert.deepEqual(told(Rig.LOADED), [1, 2, 3]); assert.equal(v.s[T.SHELLS], 3);
  assert.equal(told(Rig.SHOT).length, 0, 'not yet: the fuse');
  step(THUMPER.fuse);
  assert.equal(told(Rig.SHOT).length, 1); assert.equal(gun.p.s.ammo0, belt);
  assert.ok(gun.p.s.seat && load.p.s.seat, 'both still sit');
});

test('off time costs, a tap and a long hold do nothing', () => {
  const { v, crew, told, press, step } = yard(Seat.GUNNER, Seat.RIGHT), load = crew[1];
  press(load, 0.32); assert.deepEqual(told(Rig.LOADED), [5]);
  press(load, 0.6); assert.deepEqual(told(Rig.LOADED), [5], 'the hand is still busy');
  step(48); press(load, 0.6); assert.deepEqual(told(Rig.LOADED), [5, 2]);
  press(load, 1.4); assert.deepEqual(told(Rig.LOADED), [5, 2], 'the hand was taken away');
  assert.equal(v.s[T.BREECH], 2);
  press(load, 0.05); assert.notEqual(placeOf(load.p.s.seat), Seat.RIGHT, 'a tap still gets out of a standing truck');
});

test('no slam with nobody to point it, no beat with an empty rack', () => {
  const { v, crew, told, press } = yard(Seat.RIGHT), load = crew[0];
  press(load, 0.6); press(load, 0.6); press(load, 0.6);
  assert.deepEqual(told(Rig.LOADED), [1, 2]);
  assert.equal(beatOf(0, 0, 0), 0); assert.equal(beatOf(3, 0, 12), 0); assert.equal(beatOf(0, 2, 0), 3); void v;
});

test('six metres of it: the small go, a fused one is knocked down, a Landslide kneels, nothing near is touched', () => {
  const at = (z: number, kind: number, d = 0) => { const y = yard(Seat.GUNNER, Seat.RIGHT), o = y.h.spawn(d, 0, z, kind, 0, true)!; o.hp = kind === ZKind.RUNNER ? 85 : o.hp; return { ...y, o }; };
  const fire = (y: ReturnType<typeof at>, pitch: number) => { y.crew[0].c.pitch = pitch; y.v.s[T.BREECH] = 2; const { o } = y, x = o.x, z = o.z; y.press(y.crew[1], 0.6, 1); for (let i = 0; i < 70; i++) { if (o.live && o.state !== ZState.STAGGER && o.state !== ZState.KNEEL) { o.x = x; o.z = z; o.vx = o.vz = 0; } y.step(); } };
  // Aimed at the ground beside it, some 25 m off.
  const run = at(26, ZKind.RUNNER, 2); fire(run, 0.075); assert.ok(!run.o.live, 'a runner two metres off');
  const yoke = at(26, ZKind.TRAWLER, 2.6), hp = yoke.o.hp; fire(yoke, 0.075); assert.ok(yoke.o.hp < hp, 'hurt'); assert.equal(yoke.told(Rig.BOOM).length, 1);
  const big = at(26, ZKind.LANDSLIDE, 2.6), was = big.o.hp; fire(big, 0.075); assert.equal(big.o.state, ZState.KNEEL); assert.ok(big.o.hp < was);
  const near = at(7, ZKind.RUNNER); fire(near, 0.5); assert.equal(near.told(Rig.BOOM).length, 0); assert.equal(near.told(Rig.DUD).length, 1);
});

test('machines load by themselves and wait for the word; alone, the gunner loads slowly', () => {
  const y = yard(Seat.GUNNER, Seat.LEFT), [gun, bot] = y.crew; bot.p.brain = () => {};
  y.step(240);
  assert.equal(placeOf(bot.p.s.seat), Seat.RIGHT, 'climbs over to load'); assert.equal(y.v.s[T.BREECH], 2); assert.equal(y.told(Rig.SHOT).length, 0);
  gun.c.buttons = Btn.FIRE; gun.c.pitch = -0.05; y.step(40); assert.equal(y.told(Rig.SHOT).length, 1);
  gun.c.buttons = 0; y.step(150); assert.equal(y.v.s[T.BREECH], 2, 'ready again');
  const one = yard(Seat.GUNNER); one.step(60); assert.ok(one.v.s[T.BREECH] < 2); one.step(150); assert.equal(one.v.s[T.BREECH], 2);
  one.crew[0].c.buttons = Btn.FIRE; one.step(200); assert.equal(one.told(Rig.SHOT).length, 1);
});

test('a machine that points it holds fire until something is worth a shell', () => {
  const y = yard(Seat.GUNNER, Seat.RIGHT), [gun, bot] = y.crew; bot.p.brain = () => {};
  gun.p.brain = (p: Player) => { p.cmd.buttons = Btn.FIRE; p.cmd.yaw = 0; p.cmd.pitch = 0.05; };
  y.step(240); assert.equal(y.told(Rig.SHOT).length, 0);
  y.h.spawn(0, 0, 30, ZKind.RUNNER, 0, true); y.step(60); assert.equal(y.told(Rig.SHOT).length, 1);
});

test('the rack is filled at a stop and a little by a crate of parts', () => {
  const { w, v } = yard(Seat.DRIVER);
  v.s[T.SHELLS] = 0; w.thumper.refill(v, 2); assert.equal(v.s[T.SHELLS], 2);
  w.workshop!.lay(6, 0, 1, 0, 2, false); assert.equal(v.s[T.SHELLS], THUMPER.rack);
});

for (const [rtt, loss] of [[0.1, 0.05], [0.15, 0.03]]) test(`the kick puts the driver right by less than half a metre at ${rtt * 1000} ms and ${loss * 100}% loss`, () => {
  const open = { seed: 5, trucks: 1 }, m = new Match({ mode: 'open', rttMs: 0, lossPct: 0, bots: 0, open, rules: {}, tuning: {} }), truck = m.world.fleet.list[0];
  truck.kit[Mount.BED_FL] = packUp(Up.THUMPER, 1); m.world.thumper.fitted(truck);
  let seed = 3, now = 0;
  const rnd = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pipe = (): Transport => {
    const q: [number, Uint8Array][] = []; let last = 0;
    return { send: (d) => { last = Math.max(last, now + rtt / 2 + rnd() * 0.008 + (rnd() < loss ? 0.04 + rtt : 0)); q.push([last, d.slice()]); }, receive: () => (q.length && q[0][0] <= now ? q.shift()![1] : null) };
  };
  const seats = [Seat.DRIVER, Seat.GUNNER, Seat.RIGHT].map((seat) => {
    const up = pipe(), down = pipe(), land = new Land(), stream = new Stream(open.seed, land, 3, 2);
    m.world.fleet.enter(m.attach({ send: down.send, receive: up.receive }, -1, null).player, truck, seat);
    const c = new ClientSession(levelOf('open', undefined, open), land, { send: up.send, receive: down.receive }), hears = { shots: 0, beats: 0 };
    c.onEvent = (e) => { if (e.type === Ev.RIG && e.bits === Rig.SHOT) hears.shots++; if (e.type === Ev.RIG && e.bits === Rig.LOADED) hears.beats++; };
    stream.step(40, 40); c.onShift = () => land.origin(c.originX, c.originZ);
    return { c, stream, cmd: newCmd(), hears };
  });
  const [ann, bo, cy] = seats;
  let side = 0, was = 0, kicks = 0;
  for (let t = 0; t < 60 * 40; t++) {
    now = t * DT;
    // Somebody keeps the rack full.
    if (truck.s[T.SHELLS] < 2) m.world.thumper.refill(truck);
    const before = truck.s[T.KICK]; was = truck.s[T.VX];
    m.tick();
    if (before > 0 && truck.s[T.KICK] === 0) { kicks++; side = Math.max(side, Math.abs(truck.s[T.VX] - was)); }
    const o = ann.c.own, k = ann.cmd;
    if (o) {
      const a = ann.c.trucks[0].axes, z = o[T.Z] + ann.c.originZ * CHUNK + 9 + Math.hypot(o[T.VX], o[T.VZ]) * 0.7, want = Math.atan2(ann.stream.road.x(z) - o[T.X] - ann.c.originX * CHUNK, z - o[T.Z] - ann.c.originZ * CHUNK);
      k.mx = Math.max(-1, Math.min(1, (want - Math.atan2(a[6], a[8])) * 4)); k.mz = 1;
      k.drive = 16 | (o[T.GEAR] < Gear.FIRST ? Gear.FIRST : o[T.REV] * 9.55 > 3600 && o[T.SHIFT] <= 0 ? Math.min(Gear.TOP, o[T.GEAR] + 1) : o[T.GEAR]);
    }
    bo.cmd.yaw = 1.5; bo.cmd.pitch = 0.02; bo.cmd.buttons = Btn.FIRE;
    cy.cmd.yaw = 1.5; cy.cmd.buttons = t > 300 && t % 48 < 37 ? Btn.USE : 0;
    for (const s of seats) { s.c.tick(now, s.cmd); s.c.interpolate(1); s.stream.step(s.c.s.z, s.c.s.z); }
  }
  assert.ok(kicks >= 8 && truck.s[T.VZ] > 15, `${kicks} shots at ${truck.s[T.VZ].toFixed(1)} m/s`);
  assert.ok(side > 0.35, `a kick one can feel: ${side.toFixed(2)} m/s`);
  assert.ok(ann.c.truckWorst < 0.5, `driver put right by ${ann.c.truckWorst}`);
  assert.ok(bo.hears.shots >= kicks - 1 && cy.hears.beats >= kicks * 3 - 3, `${bo.hears.shots} shots, ${cy.hears.beats} beats heard`);
  assert.equal(bo.c.s.move, Move.SEAT); assert.ok(bo.c.worst < 0.5, `gunner put right by ${bo.c.worst}`);
  console.log(`rtt ${rtt}: ${kicks} kicks, ${side.toFixed(2)} m/s sideways, driver worst ${ann.c.truckWorst.toFixed(4)} m, fixes ${ann.c.truckFixes}`);
});

test('with the rack empty a machine leaves the Thumper for its own gun, and goes back when there are shells; a person stays', () => {
  const { w, v, crew, step } = yard(Seat.GUNNER, Seat.RIGHT), [gun, load] = crew;
  v.s[T.SHELLS] = 0; step(60);
  assert.equal(placeOf(gun.p.s.seat), Seat.GUNNER, 'a person stays');
  gun.p.brain = () => gun.c; load.p.brain = () => load.c; step(60);
  assert.equal(v.seats[Seat.GUNNER], -1); assert.ok(gun.p.s.seat && load.p.s.seat, 'both still ride');
  w.thumper.refill(v); step(90);
  assert.ok(v.seats[Seat.GUNNER] >= 0 && v.seats[Seat.RIGHT] >= 0, `${v.seats}`);
});
