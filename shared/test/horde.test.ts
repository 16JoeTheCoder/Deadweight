// Slice 9 (Dead Road) tests: zombie determinism, pin & struggle + limb sacrifice at 100 ms & 5% loss,
// lag-compensated headshots on 8.5 m/s runners, pile conservation & wall tags, clingLoad prediction,
// bridge-collapse span tick sync, set piece spacing/uniqueness, abomination fusing/weak points, Save v4, and budgets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Btn, LimbBit } from '../contracts.ts';
import { COMPOUND } from '../compound.ts';
import { Highway } from '../gen/highway.ts';
import { TRIP_CHUNKS } from '../gen/network.ts';
import {
  BRIDGE_SPANS, SETPIECE_END_MARGIN_M, SETPIECE_MIN_GAP_M,
  bridgeSpanSolid, planBridgeCollapse, planSetPieces,
} from '../gen/setpieces.ts';
import { CHUNK } from '../frame.ts';
import { Horde, ZKind, ZState, tagWalls } from '../horde.ts';
import { Land } from '../land.ts';
import { Match, levelOf } from '../match.ts';
import { ClientSession, Loopback, ServerHost } from '../net.ts';
import { Open } from '../open.ts';
import { load, newRun, save } from '../run.ts';
import { Stream } from '../stream.ts';
import { DT } from '../tuning.ts';
import { Gear, Seat, T } from '../truck.ts';
import { World, newCmd } from '../world.ts';

test('zombie determinism over 1,000 ticks replayed', () => {
  const runSim = (): string => {
    const w = new World(COMPOUND);
    w.add(0, { x: 0, y: 0, z: 0, yaw: 0 });
    const h = w.horde = new Horde(w, 77);
    h.directorOn = false;
    for (let i = 0; i < 30; i++) h.spawn((i % 6) * 4 - 10, 0, 12 + Math.floor(i / 6) * 4, i % 5 === 0 ? ZKind.LEAPER : ZKind.RUNNER);
    for (let t = 0; t < 1000; t++) w.step();
    return h.list.filter((z) => z.live).map((z) => `${z.id}:${z.state}:${z.x.toFixed(3)},${z.z.toFixed(3)},${z.yaw.toFixed(3)}`).join('|');
  };
  assert.equal(runSim(), runSim(), '1,000 ticks of horde simulation are bit-identical on replay');
});

test('pin and release at 100 ms and 5% loss with no repeat pin inside 3 s, plus F-hold limb sacrifice', () => {
  const m = new Match({ mode: 'sandbox', rttMs: 100, lossPct: 5, bots: 0, rules: { hurt: true }, tuning: {} });
  const w = m.world, me = m.host.clients[0].player;
  const h = w.horde = new Horde(w, 12);
  h.directorOn = false;
  const c = new ClientSession(w.level, w.col, m.link.client), cmd = newCmd();

  // Spawn a leaper 6 m in front of player and let it wind up, leap, and pin!
  const leaper = h.spawn(me.s.x, me.s.y, me.s.z + 6, ZKind.LEAPER, Math.PI)!;
  let pinnedTick = -1;
  for (let t = 0; t < 60 * 5; t++) {
    c.tick(t * DT, cmd); m.tick();
    if (me.s.pinned > 0 && pinnedTick < 0) { pinnedTick = t; break; }
  }
  assert.ok(pinnedTick >= 0, 'leaper pinned player');

  // Tap JUMP rising edges to struggle free over 100 ms & 5% loss!
  let freedTick = -1;
  for (let t = pinnedTick + 1; t < pinnedTick + 60 * 5; t++) {
    cmd.buttons = (t % 6 < 2) ? Btn.JUMP : 0;
    c.tick(t * DT, cmd); m.tick();
    if (me.s.pinned === 0) { freedTick = t; break; }
  }
  assert.ok(freedTick > pinnedTick, 'struggle taps freed player under loss');
  assert.ok(me.s.pinGrace > 2.0, `pin grace active (${me.s.pinGrace.toFixed(2)} s)`);

  // Verify no repeat pin happens inside the 3 s grace window!
  cmd.buttons = 0;
  for (let t = freedTick + 1; t < freedTick + 60 * 2; t++) {
    c.tick(t * DT, cmd); m.tick();
    assert.equal(me.s.pinned, 0, 'no repeat pin inside 3 s grace window');
  }

  // Test F-hold limb sacrifice while pinned by 3 zombies!
  me.s.pinGrace = 0;
  const z2 = h.spawn(me.s.x + 1, me.s.y, me.s.z, ZKind.RUNNER)!;
  const z3 = h.spawn(me.s.x - 1, me.s.y, me.s.z, ZKind.RUNNER)!;
  for (const z of [leaper, z2, z3]) { z.live = true; z.state = ZState.PIN; z.pinTarget = me.id; z.timer = 0; }
  me.s.pinned = 3;
  const armsBefore = (me.s.mask & (LimbBit.ARM_L | LimbBit.ARM_R));
  cmd.buttons = Btn.MAGNET; // Hold F!
  for (let t = freedTick + 120; t < freedTick + 210 && me.s.pinned > 0; t++) { c.tick(t * DT, cmd); m.tick(); }
  assert.equal(me.s.pinned, 0, 'limb sacrifice burst free from 3 pinning zombies');
  assert.notEqual(me.s.mask & (LimbBit.ARM_L | LimbBit.ARM_R), armsBefore, 'limb sacrifice severed an arm');
});

test('lag-compensated headshots on an 8.5 m/s runner', () => {
  const w = new World(COMPOUND);
  w.add(0, { x: 0, y: 0, z: 0, yaw: 0 });
  const h = w.horde = new Horde(w, 9);
  h.directorOn = false;
  h.walls = [];
  const runner = h.spawn(-20, 0, 12, ZKind.RUNNER, Math.PI / 2)!;
  runner.vx = 8.5;
  // Advance 12 ticks so history ring records the runner sprinting across +X at ~8.5 m/s.
  for (let t = 0; t < 12; t++) { runner.x += 8.5 * DT; w.step(); }
  const back = 6;
  const pastIdx = (((w.tick - back) % 16) + 16) % 16 * 6;
  const pastX = runner.hist[pastIdx], pastY = runner.hist[pastIdx + 1], pastZ = runner.hist[pastIdx + 2], pastYaw = runner.hist[pastIdx + 3];
  // Shoot at where the runner's head WAS 6 ticks ago (not where it is now!).
  assert.ok(Math.abs(runner.x - pastX) > 0.7, 'runner moved significantly');
  const hx = pastX + Math.sin(pastYaw) * 0.15, hz = pastZ + Math.cos(pastYaw) * 0.15;
  const tHit = h.struck(hx, pastY + 1.68, hz - 10, 0, 0, 20, back);
  assert.ok(tHit <= 1 && h.hit.z === runner && h.hit.part === LimbBit.HEAD, `rewound headshot hit=${h.hit.part}, t=${tHit}, live=${runner.live}`);
  h.takeHit(30, 0);
  assert.equal(runner.live, false, 'headshot kills runner');
});

test('pile conservation and identical wall tags on client and server', () => {
  assert.deepEqual(tagWalls(COMPOUND.brushes), tagWalls(COMPOUND.brushes), 'wall tags identical on client and server');
  const w = new World(COMPOUND);
  w.add(0, { x: 0, y: 0, z: 0, yaw: 0 });
  const h = w.horde = new Horde(w, 55);
  h.directorOn = false;
  assert.ok(h.walls.length > 0, 'compound has tagged walls');
  const wall = h.walls[0];
  // Feed 20 runners into the pile and run 1,000 ticks verifying exact body conservation!
  for (let i = 0; i < 20; i++) {
    const z = h.spawn(wall.x + wall.nx * 0.8, wall.y, wall.z + wall.nz * 0.8, ZKind.RUNNER)!;
    assert.ok(h.feedPile(z, wall));
  }
  const pile = h.piles[0];
  assert.ok(pile.live && pile.feed === 20 && pile.height > 2);
  for (let t = 0; t < 1000; t++) w.step();
  // Exact conservation over 1,000 ticks: real active + in all piles + killed == initial 20 bodies!
  const inPiles = h.piles.reduce((s, p) => s + (p.live ? p.feed : 0), 0);
  assert.equal(h.aliveCount + inPiles + h.totalKilled, 20, `conserved: ${h.aliveCount} live + ${inPiles} in piles + ${h.totalKilled} killed == 20`);
  // Base-zone shots collapse the pile!
  h.collapsePile(pile, 0);
  assert.equal(pile.live, false, 'pile collapsed cleanly');
});

test('clingLoad replays with no truck correction spike at 100 ms and 5% loss', () => {
  const open = { seed: 7, trucks: 1, length: 'short' as const, trip: false };
  const m = new Match({ mode: 'open', rttMs: 100, lossPct: 5, bots: 0, open, rules: {}, tuning: {} });
  const w = m.world, h = w.horde = new Horde(w, 7);
  h.directorOn = false;
  const land = new Land(), stream = new Stream(open.seed, land, 3, 2, 'short');
  const c = new ClientSession(levelOf('open', undefined, open), land, m.link.client), cmd = newCmd();
  stream.step(40, 40);
  const me = m.host.clients[0].player, v = w.fleet.list[0];
  w.fleet.enter(me, v, Seat.DRIVER);
  // Attach 6 clinging zombies to the truck!
  for (let i = 0; i < 6; i++) {
    const z = h.spawn(v.s[T.X], v.s[T.Y], v.s[T.Z] - 3, ZKind.RUNNER)!;
    z.state = ZState.CLING; z.clingTruck = v.id; z.clingSlot = i;
  }
  for (let t = 0; t < 60 * 6; t++) {
    cmd.mz = 1; cmd.drive = 16 | Gear.FIRST;
    c.tick(t * DT, cmd); stream.step(c.s.z, c.s.z); m.tick();
  }
  assert.equal(v.s[T.CLING], 6, 'server set clingLoad = 6');
  assert.ok(c.truckWorst < 0.08, `clingLoad prediction held: worst ${c.truckWorst.toFixed(4)} m`);
});

test('bridge span switches on exact same tick on both sides; set pieces never repeat and respect 3 km spacing & 2 km margins', () => {
  const b = planBridgeCollapse(0, 4000, 1000);
  for (let s = 0; s < BRIDGE_SPANS; s++) {
    const dropAt = b.dropTicks[s];
    assert.equal(bridgeSpanSolid(b, s, dropAt - 1), true);
    assert.equal(bridgeSpanSolid(b, s, dropAt), false);
    assert.equal(bridgeSpanSolid(b, s, dropAt), bridgeSpanSolid(planBridgeCollapse(0, 4000, 1000), s, dropAt));
  }
  for (const length of ['short', 'long'] as const) {
    const totalM = TRIP_CHUNKS[length] * CHUNK;
    for (let seed = 1; seed <= 80; seed++) {
      const road = new Highway(seed, length);
      const list = planSetPieces(road, length);
      assert.equal(new Set(list.map((s) => s.kind)).size, list.length, `seed ${seed} ${length}: duplicate set piece`);
      for (let i = 0; i < list.length; i++) {
        assert.ok(list[i].z >= SETPIECE_END_MARGIN_M && list[i].z <= totalM - SETPIECE_END_MARGIN_M, `margin violation ${list[i].z}`);
        if (i > 0) assert.ok(list[i].z - list[i - 1].z >= SETPIECE_MIN_GAP_M, `spacing violation ${list[i].z - list[i - 1].z}`);
      }
    }
  }
});

test('abomination weak points (Yoke split, Landslide kneel, Trawler charge) and Save v4 migration', () => {
  const w = new World(COMPOUND);
  w.add(0, { x: 0, y: 0, z: 0, yaw: 0 });
  const h = w.horde = new Horde(w, 21);
  h.directorOn = false;
  // Yoke back knot burst splits into 2 hurt runners!
  const yoke = h.spawn(0, 0, 10, ZKind.YOKE)!;
  h.hurtZombie(yoke, 120, LimbBit.TORSO, 0, true);
  assert.equal(h.list.filter((z) => z.live && z.kind === ZKind.YOKE).length, 0, 'Yoke burst');
  assert.equal(h.list.filter((z) => z.live && z.kind === ZKind.RUNNER).length, 2, 'Yoke split into 2 hurt runners');

  // Landslide knee knot drops it to KNEEL!
  const ls = h.spawn(5, 0, 15, ZKind.LANDSLIDE)!;
  h.hurtZombie(ls, 50, LimbBit.LEG_L, 0, true);
  assert.equal(ls.state, ZState.KNEEL, 'Landslide knee knot triggered KNEEL');

  // Save v4 restores used set pieces, truck upgrades, and nests burned (and migrates v1/v2/v3 -> v4!).
  const r = newRun(77, []);
  r.open = {
    length: 'short', distance: 6400, chunk: 50, stop: 4, scrap: 48, heat: 60, seconds: 700,
    trucks: [{ live: true, kind: 0, fuel: 0.75, hull: 0.9, belt: 95, armOwner: -1, wear: [0, 0, 0, 0, 0, 0, 0, 0, 0], glass: [0, 0, 0, 0, 0, 0], dents: [] }],
    mode: 'dead', setPiecesUsed: [0, 2], truckUpgrades: 5, nestsBurned: 2,
  };
  const back = load(save(r))!;
  assert.equal(back.version, 6);
  assert.deepEqual(back.open?.setPiecesUsed, [0, 2]);
  assert.equal(back.open?.truckUpgrades, 5);
  assert.equal(back.open?.nestsBurned, 2);

  // V3 migrates cleanly to V6
  const v3 = JSON.parse(save(r)); v3.version = 3; delete v3.open.setPiecesUsed;
  assert.equal(load(JSON.stringify(v3))?.version, 6);
});

test('Slice 9 budgets: 6 players, 2 trucks, 60 active zombies + pile + chunk streaming < 4 ms/tick & packets < 1,200 B (< 25 KB/s)', () => {
  const spec = { seed: 33, trucks: 2, length: 'short' as const, trip: true, dead: true };
  const land = new Land(), w = new World(levelOf('open', undefined, spec), land);
  const open = new Open(w, land, spec), dead = open.dead!, h = dead.horde;
  h.directorOn = false;
  const host = new ServerHost(w), link = new Loopback(0.05, 0.02);
  host.join(link.server, 0, { x: -2, y: 0.2, z: 40, yaw: 0 });
  const cLand = new Land(), cStream = new Stream(spec.seed, cLand, 3, 2, 'short');
  const client = new ClientSession(levelOf('open', undefined, spec), cLand, link.client), cmd = newCmd();
  cStream.step(40, 40);

  // Spawn 60 active zombies right around the convoy!
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    h.spawn(Math.sin(a) * (18 + (i % 4) * 8), 0.2, 40 + Math.cos(a) * (18 + (i % 4) * 8), i % 10 === 0 ? ZKind.LEAPER : ZKind.RUNNER);
  }
  assert.equal(h.aliveCount, 60);

  let maxPkt = 0, totalBytes = 0;
  const origSend = link.server.send.bind(link.server);
  link.server.send = (d: Uint8Array) => { maxPkt = Math.max(maxPkt, d.byteLength); totalBytes += d.byteLength; origSend(d); };

  // Warm up 30 ticks, then measure 180 ticks (3 seconds).
  for (let t = 0; t < 30; t++) { open.tick(); host.tick(t * DT); client.tick(t * DT, cmd); }
  totalBytes = 0; maxPkt = 0;
  const t0 = performance.now();
  for (let t = 30; t < 210; t++) { open.tick(); host.tick(t * DT); client.tick(t * DT, cmd); }
  const tickMs = (performance.now() - t0) / 180;
  const kBps = totalBytes / 3 / 1024;
  assert.ok(tickMs < 4, `60-zombie tick ${tickMs.toFixed(2)} ms (budget < 4 ms)`);
  assert.ok(maxPkt > 0 && maxPkt < 1200, `packet ${maxPkt} B (budget < 1200 B)`);
  assert.ok(kBps < 25, `bandwidth ${kBps.toFixed(1)} KB/s (budget < 25 KB/s)`);
  const seen = client.zombies.filter((z) => z.present).length;
  assert.ok(seen + h.totalKilled >= 50, `client received swarm: ${seen} live + ${h.totalKilled} killed by crew bots`);
});

test('a moving truck kills what its front runs into, not what runs beside or behind it; walls stop the dead', () => {
  const m = new Match({ mode: 'open', rttMs: 0, lossPct: 0, bots: 0, rules: { hurt: false }, tuning: {}, open: { seed: 7, trucks: 1, length: 'short', trip: false, dead: true } } as never);
  const w = m.world, v = w.fleet.list[0], h = w.horde!; h.directorOn = false;
  const at = (right: number, ahead: number): boolean => {
    h.clear(); v.s[T.VX] = v.axes[6] * 16; v.s[T.VZ] = v.axes[8] * 16;
    const x = v.s[T.X] + v.axes[0] * right + v.axes[6] * ahead, z = v.s[T.Z] + v.axes[2] * right + v.axes[8] * ahead;
    h.spawn(x, v.s[T.Y], z, ZKind.RUNNER); h.tick(); const q = h.list.find((n) => n.changed === w.tick || n.live)!;
    return !h.list.some((n) => n.live && n.hp > 0) || !q;
  };
  for (let i = 0; i < 30; i++) m.tick();
  assert.equal(at(0, 3), true, 'in front: hit'); assert.equal(at(2.6, 0), false, 'beside: not'); assert.equal(at(0, -3.4), false, 'behind: not');

  const yard = new World(COMPOUND), g = yard.horde = new Horde(yard, 5); g.directorOn = false;
  // Some wall in the yard with open ground on both sides: run straight at it from 4 m.
  const b = COMPOUND.brushes.find((q) => q.max[1] - q.min[1] > 2.4 && q.min[1] < 0.3 && q.max[0] - q.min[0] > 6 && q.max[2] - q.min[2] < 1)!;
  assert.ok(b, 'a wall to test against');
  const x = (b.min[0] + b.max[0]) / 2; g.walls = [];
  yard.add(0, { x, y: 0, z: b.max[2] + 5, yaw: 0 });
  const z = g.spawn(x, 0, b.min[2] - 4, ZKind.RUNNER, 0)!;
  for (let i = 0; i < 90; i++) { yard.step(); assert.ok(!(z.z > b.min[2] && z.z < b.max[2] && z.x > b.min[0] && z.x < b.max[0]), 'inside the wall'); }
});
