// The open road as the server runs it: get in, drive several kilometres, and the world is moved along without anybody noticing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { seatOf, Move } from '../contracts.ts';
import { Pilot, rideShoot } from '../driver.ts';
import { CHUNK } from '../frame.ts';
import { newCmd, World } from '../world.ts';
import { Match, levelOf } from '../match.ts';
import { ClientSession, Loopback, ServerHost } from '../net.ts';
import { Land } from '../land.ts';
import { Stream } from '../stream.ts';
import { DT } from '../tuning.ts';
import { Gear, Seat, T, TRUCK, newDrive, newTruck, speedOf, stepTruck } from '../truck.ts';
import { Open } from '../open.ts';

test('driving four kilometres down the road at 100 ms and 5% loss, over several moves of the world', () => {
  const open = { seed: 5, trucks: 1 }, m = new Match({ mode: 'open', rttMs: 100, lossPct: 5, bots: 0, open, rules: {}, tuning: {} });
  const land = new Land(), stream = new Stream(open.seed, land, 3, 2), c = new ClientSession(levelOf('open', undefined, open), land, m.link.client), cmd = newCmd();
  stream.step(40, 40);
  c.onShift = () => { land.origin(c.originX, c.originZ); shifts++; };
  const me = m.host.clients[0].player, v = m.world.fleet.list[0];
  m.world.fleet.enter(me, v, 0);
  let shifts = 0, gap = 0, still = 0;
  for (let t = 0; t < 60 * 260 && v.s[T.Z] + m.world.originZ * 128 < 4000; t++) {
    const s = c.own;
    if (s) {
      const ax = c.trucks[0].axes, z = s[T.Z] + c.originZ * 128 + 9 + Math.hypot(s[T.VX], s[T.VZ]) * 0.7, want = Math.atan2(stream.road.x(z) - s[T.X] - c.originX * 128, z - s[T.Z] - c.originZ * 128), have = Math.atan2(ax[6], ax[8]);
      const fast = Math.hypot(s[T.VX], s[T.VZ]), rpm = s[T.REV] * 9.55;
      cmd.mx = Math.max(-1, Math.min(1, (want - have) * 4)); cmd.mz = fast > 24 ? 0 : 1;
      cmd.drive = 16 | (s[T.GEAR] < Gear.FIRST ? Gear.FIRST : rpm > 3600 && s[T.SHIFT] <= 0 ? Math.min(Gear.TOP, s[T.GEAR] + 1) : s[T.GEAR]);
    }
    c.tick(t * DT, cmd); c.interpolate(1); stream.step(c.s.z, c.s.z); m.tick();
    if (t > 120 && c.own) { gap = Math.max(gap, Math.abs(c.own[T.Y] - land.height(c.own[T.X], c.own[T.Z]) - TRUCK.stand)); if (Math.hypot(v.s[T.VX], v.s[T.VZ]) < 1) still++; }
  }
  assert.equal(me.s.move, Move.SEAT); assert.equal(me.s.seat, seatOf(0, 0));
  assert.ok(v.s[T.Z] + m.world.originZ * 128 >= 4000, `got to ${v.s[T.Z] + m.world.originZ * 128}`);
  assert.ok(shifts >= 3 && m.world.originZ >= 24, `${shifts} moves`);
  assert.ok(c.truckWorst < 0.05, `worst correction ${c.truckWorst} in ${c.truckFixes}`);
  assert.ok(gap < 1.2 && still < 300, `gap ${gap}, stood ${still}`);
});

test('Gate 1: 30 km by vehicle with Pilot AI, two clients stream identical chunks, 6 vehicles < 0.6 ms/tick, packets < 1200 B', () => {
  // 1. 30 km autonomous drive via Pilot across ~29 frame rebases with no drift or sinking.
  const spec = { seed: 19, trucks: 1 }, land = new Land(), w = new World(levelOf('open', undefined, spec), land);
  const open = new Open(w, land, spec), v = w.fleet.list[0], pilot = new Pilot();
  pilot.road = open.stream.road; pilot.speed = 32;
  const drv = w.add(0, { x: 0, y: 0, z: 40, yaw: 0 }, (p, world) => pilot.step(p, v, world, p.cmd));
  w.fleet.enter(drv, v, Seat.DRIVER);
  let maxErr = 0;
  for (let t = 0; t < 60 * 1400 && v.s[T.Z] + w.originZ * CHUNK < 30_000; t++) {
    open.tick(); w.step();
    const gy = land.height(v.s[T.X], v.s[T.Z]);
    assert.ok(Number.isFinite(v.s[T.Y]) && v.s[T.Y] > gy - 0.1, `sank at ${v.s[T.Z] + w.originZ * CHUNK}`);
    maxErr = Math.max(maxErr, Math.abs(v.s[T.X] + w.originX * CHUNK - open.stream.road.x(v.s[T.Z] + w.originZ * CHUNK)));
  }
  const dist = v.s[T.Z] + w.originZ * CHUNK;
  assert.ok(dist >= 30_000, `reached only ${dist.toFixed(0)} m`);
  assert.ok(w.originZ >= 200 && maxErr < 35, `originZ ${w.originZ}, max off road ${maxErr.toFixed(1)} m`);

  // 2. Six vehicles physics budget (< 0.6 ms/tick) + packet size (< 1200 bytes) + two clients with identical chunks.
  const spec2 = { seed: 7, trucks: 2 }, l2 = new Land(), w2 = new World(levelOf('open', undefined, spec2), l2);
  const o2 = new Open(w2, l2, spec2);
  for (let i = 0; i < 4; i++) w2.fleet.add(o2.stream.road.x(60 + i * 18) + (i & 1 ? 3 : -3), l2.height(0, 60 + i * 18) + 0.1, 60 + i * 18, 0);
  const host = new ServerHost(w2), aLink = new Loopback(0.05, 0.02), bLink = new Loopback(0.05, 0.02);
  const pa = host.join(aLink.server, 0, { x: -2, y: 0.2, z: 40, yaw: 0 }), pb = host.join(bLink.server, 0, { x: 2, y: 0.2, z: 40, yaw: 0 });
  w2.fleet.enter(pa, w2.fleet.list[0], Seat.DRIVER); w2.fleet.enter(pb, w2.fleet.list[0], Seat.GUNNER);
  const lA = new Land(), sA = new Stream(spec2.seed, lA, 3, 2), cA = new ClientSession(levelOf('open', undefined, spec2), lA, aLink.client);
  const lB = new Land(), sB = new Stream(spec2.seed, lB, 3, 2), cB = new ClientSession(levelOf('open', undefined, spec2), lB, bLink.client);
  sA.step(40, 40); sB.step(40, 40);
  cA.onShift = () => lA.origin(cA.originX, cA.originZ); cB.onShift = () => lB.origin(cB.originX, cB.originZ);
  let maxPkt = 0;
  const origSend = aLink.server.send.bind(aLink.server);
  aLink.server.send = (d: Uint8Array) => { maxPkt = Math.max(maxPkt, d.byteLength); origSend(d); };
  const cmdA = newCmd(), cmdB = newCmd();
  const t0 = performance.now();
  for (let t = 0; t < 300; t++) {
    cmdA.mz = 1; cmdA.drive = 16 | Gear.FIRST;
    cA.tick(t * DT, cmdA); cB.tick(t * DT, cmdB);
    sA.step(cA.s.z, cA.s.z); sB.step(cB.s.z, cB.s.z);
    o2.tick(); host.tick(t * DT);
  }
  const msPerTick = (performance.now() - t0) / 300;
  // Measure pure 6-vehicle stepTruck cost directly.
  const trucks6 = Array.from({ length: 6 }, (_, i) => newTruck(i * 4, 0.2, 40 + i * 10)), env = { col: l2, wet: 1, crash() {} }, drv6 = newDrive();
  drv6.gas = 0.8; drv6.gear = Gear.FIRST;
  const v0 = performance.now();
  for (let t = 0; t < 300; t++) for (let i = 0; i < 6; i++) stepTruck(trucks6[i], drv6, env);
  const vehMs = (performance.now() - v0) / 300;
  assert.deepEqual(lA.tiles.map((t) => t.chunk.index), lB.tiles.map((t) => t.chunk.index), 'two clients stream identical chunks');
  assert.ok(maxPkt > 0 && maxPkt < 1200, `packet ${maxPkt} B`);
  assert.ok(vehMs < 0.6, `6 vehicles ${vehMs.toFixed(3)} ms/tick (budget 0.6 ms)`);
  assert.ok(msPerTick < 4, `whole tick ${msPerTick.toFixed(2)} ms`);
});

test('Stage 2: bot convoy driver follows lead truck and seated gunner shoots visible enemy', () => {
  const spec = { seed: 11, trucks: 2 }, land = new Land(), w = new World(levelOf('open', undefined, spec), land);
  const open = new Open(w, land, spec), lead = w.fleet.list[0], wing = w.fleet.list[1];
  const pLead = new Pilot(); pLead.road = open.stream.road; pLead.speed = 18;
  const pWing = new Pilot(); pWing.road = open.stream.road; pWing.role = 'convoy'; pWing.target = lead.id; pWing.speed = 24;
  const d1 = w.add(0, { x: 0, y: 0, z: 40, yaw: 0 }, (p, world) => pLead.step(p, lead, world, p.cmd));
  const d2 = w.add(0, { x: 0, y: 0, z: 28, yaw: 0 }, (p, world) => pWing.step(p, wing, world, p.cmd));
  const gunState = { yaw: 0, pitch: 0, burst: 0, rest: 0 };
  const foe = w.add(2, { x: open.stream.road.x(90) + 4, y: land.height(open.stream.road.x(90) + 4, 90), z: 90, yaw: Math.PI }, (p) => { p.cmd.buttons = 0; }, true);
  const known = Array.from({ length: 64 }, () => ({ x: 0, y: 0, z: 0, vx: 0, vz: 0, visible: false, since: 0 }));
  const gunner = w.add(0, { x: 0, y: 0, z: 40, yaw: 0 }, (p, world) => {
    known[foe.id] = { x: foe.s.x, y: foe.s.y, z: foe.s.z, vx: foe.s.vx, vz: foe.s.vz, visible: foe.s.alive === 1, since: 20 };
    rideShoot(p, lead, world, p.cmd, gunState, 1, foe.id, known);
  });
  w.fleet.enter(d1, lead, Seat.DRIVER); w.fleet.enter(d2, wing, Seat.DRIVER); w.fleet.enter(gunner, lead, Seat.GUNNER);
  const foeHp0 = foe.integrity[1];
  for (let t = 0; t < 60 * 10; t++) { open.tick(); w.step(); }
  assert.ok(lead.s[T.Z] > 140 && wing.s[T.Z] > 100 && Math.abs(lead.s[T.Z] - wing.s[T.Z]) < 45, `convoy z: ${lead.s[T.Z].toFixed(0)} vs ${wing.s[T.Z].toFixed(0)}`);
  assert.ok(!foe.s.alive || foe.integrity[1] < foeHp0 || gunner.s.ammo0 < 100, `gunner fired: ammo ${gunner.s.ammo0}, foe hp ${foe.integrity[1]}`);
});
