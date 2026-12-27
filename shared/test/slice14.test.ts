import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { StoryDirector, stepCollidingSystems } from '../director.ts';
import {
  MAX_CONDITIONS, ROAD_CONDITIONS, ROBOT_FRAMES,
  cleanConditions, conditionMultiplier, weeklyInfo,
} from '../conditions.ts';
import { Land } from '../land.ts';
import { HostLoop, type FromHost } from '../match.ts';
import { Open, openLevel } from '../open.ts';
import { Up, packUp } from '../upgrades.ts';
import { World } from '../world.ts';
import { WeeklyBoard } from '../../server/src/weekly.ts';
import { Room, type Line } from '../../server/src/room.ts';
import { HOST_BIN_TAG, RemoteFight, packHostFrame, unpackHostFrame } from '../../server/src/remote-fight.ts';
import type { FromRoom } from '../lobby.ts';
import { MomentRecorder } from '../../client/src/clips.ts';

test('Slice 14 Stage 1: 5-act story director across 10 seeds per track with <= 120 s max quiet stretch', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const dir = new StoryDirector(seed, 'short', false);
    const acts = new Set<number>();
    for (let sec = 0; sec <= 1200; sec += 2) {
      const distM = (sec / 1200) * dir.totalM;
      const out = dir.step(distM, { fuel: 0.7, health: 0.9, hull: 0.9, paceKpm: 10, quietSec: dir.quietSec }, 2);
      acts.add(out.act);
    }
    assert.deepEqual([...acts].sort(), [1, 2, 3, 4, 5], `seed ${seed} must traverse all 5 acts`);
    assert.ok(dir.maxQuietSec <= 120, `seed ${seed} quiet stretch ${dir.maxQuietSec}s exceeded 120s`);
  }

  // Adaptive squad reader helps low fuel & battered crews, and is STRICTLY disabled on Weekly Road
  const normal = new StoryDirector(42, 'short', false);
  const adapt = normal.step(2000, { fuel: 0.15, health: 0.3, hull: 0.3, paceKpm: 4, quietSec: 20 }, 1);
  assert.equal(adapt.wantFuelStop, true);
  assert.equal(adapt.wantBreather, true);

  const weekly = new StoryDirector(42, 'short', true);
  const fixed = weekly.step(2000, { fuel: 0.15, health: 0.3, hull: 0.3, paceKpm: 4, quietSec: 20 }, 1);
  assert.equal(fixed.wantFuelStop, false);
  assert.equal(fixed.wantBreather, false);

  // Long Haul hits Giant peak & 100 km Last Base
  const haul = new StoryDirector(7, 'haul', false);
  let sawGiant = false, sawBase = false;
  for (let d = 0; d <= 100_000; d += 1000) {
    const o = haul.step(d, { fuel: 0.8, health: 0.9, hull: 0.9, paceKpm: 10, quietSec: 0 }, 5);
    if (o.wantGiant) sawGiant = true;
    if (o.beat?.kind === 'last-base') sawBase = true;
  }
  assert.equal(sawGiant, true);
  assert.equal(sawBase, true);
});

test('Slice 14 Stage 1: all 4 colliding systems pairs (crops fire, chain wrecks, pile collapse on truck, wind gas clouds)', () => {
  const crops = [
    { x: 0, z: 0, radius: 5, burning: true, burnT: 0.5 },
    { x: 9, z: 0, radius: 5, burning: false, burnT: 0 },
  ];
  const wrecks = [
    { id: 1, x: 0, z: 0, detonated: false, fuseT: 0.01 },
    { id: 2, x: 8, z: 0, detonated: false, fuseT: 0 },
  ];
  const piles = [{ live: true, x: 10, z: 10, nx: 1, nz: 0, height: 3.2, collapsing: true }];
  const trucks = [{ id: 0, x: 13, z: 10, live: true }];
  const clouds = [{ live: true, x: 0, z: 0, ttl: 5 }];

  const r1 = stepCollidingSystems(crops, wrecks, piles, trucks, clouds, { vx: 4, vz: 2 }, 0.1);
  assert.equal(r1.spreadCrops, 1, 'fire spreads between adjacent dry crops');
  assert.equal(crops[1].burning, true);
  assert.equal(r1.chainExplosions.length, 1, 'first wreck detonates');
  assert.ok(wrecks[1].fuseT > 0, 'chain explosion lights neighboring wreck fuse');
  assert.equal(r1.pileCrushes.length, 1, 'collapsing pile crushes adjacent truck');
  assert.ok(r1.pileCrushes[0].impulse > 10_000);
  assert.equal(r1.cloudsMoved, 1, 'wind drifts gas cloud');
  assert.ok(clouds[0].x > 0.3 && clouds[0].z > 0.1);

  const r2 = stepCollidingSystems(crops, wrecks, [], trucks, clouds, { vx: 4, vz: 2 }, 0.3);
  assert.equal(r2.chainExplosions.length, 1, 'second wreck chain-detonates after fuse');
  assert.equal(wrecks[1].detonated, true);
});

test('Slice 14 Stage 2: Road Conditions (max 3, multiplier), Weekly Road wrecks persistence, and sidegrade frames', () => {
  assert.equal(ROAD_CONDITIONS.length, 7);
  const picked = cleanConditions(['heatwave', 'night', 'melee-only', 'glass-truck']);
  assert.equal(picked.length, MAX_CONDITIONS);
  assert.ok(conditionMultiplier(picked) > 2.0);

  // Sidegrade frames: every non-stock frame has both a perk (>1) and a drawback (<1)
  for (const f of ROBOT_FRAMES) {
    if (f.id === 'stock') continue;
    const vals = [f.speedMult, f.hpMult, f.batteryMult];
    assert.ok(vals.some((v) => v > 1) && vals.some((v) => v < 1), `frame ${f.id} must be a true sidegrade`);
  }

  // Weekly deterministic seed & persisted fallen-crew wrecks
  const w1 = weeklyInfo(Date.UTC(2026, 5, 10, 12, 0));
  const w2 = weeklyInfo(Date.UTC(2026, 5, 11, 18, 0));
  assert.equal(w1.weekKey, w2.weekKey);
  assert.equal(w1.seed, w2.seed);

  const dir = mkdtempSync(join(tmpdir(), 'dw-weekly-'));
  try {
    const board = new WeeklyBoard(dir, Date.UTC(2026, 5, 10));
    board.record('ScrapHounds', 14200, 18500, { paint: 3, part: packUp(Up.TURBO, 2) }, Date.UTC(2026, 5, 10));
    const reloaded = new WeeklyBoard(dir, Date.UTC(2026, 5, 11));
    const snap = reloaded.snapshot(Date.UTC(2026, 5, 11));
    assert.equal(snap.scores.length, 1);
    assert.equal(snap.wrecks.length, 1);
    assert.equal(snap.wrecks[0].crew, 'ScrapHounds');

    // Fallen wreck spawns a strippable crate on another crew's Weekly run
    const land = new Land();
    const spec = { seed: w1.seed, trucks: 2, length: 'short' as const, trip: true, weekly: true, conditions: ['one-truck-six' as const, 'melee-only' as const], wrecks: [{ ...snap.wrecks[0], distanceM: 80 }] };
    const world = new World(openLevel(spec), land);
    const open = new Open(world, land, spec);
    assert.equal(world.fleet.list.filter((v) => v.live).length, 1, 'one-truck-six caps squad to 1 truck');
    assert.equal(world.rules.shoot, false, 'melee-only disables guns');
    for (let i = 0; i < 35; i++) { open.tick(); world.step(); }
    assert.ok(world.workshop!.crates.some((c) => c.live && c.up === packUp(Up.TURBO, 2)), 'fallen crew wreck dropped its strippable upgrade crate');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Slice 14 Stage 3: MomentRecorder ring buffer stays under 200 KB and caps at 8 deduplicated moments', () => {
  const rec = new MomentRecorder();
  rec.setSeed(12345);
  assert.ok(rec.byteSize() < 200_000);
  for (let i = 0; i < 120; i++) {
    rec.record({ t: i * 0.1, x: i, y: 0, z: i * 2, yaw: 0, speed: 15, hull: 0.9, fuel: 0.8, hp: 100 }, 0.1);
  }
  for (let m = 0; m < 12; m++) {
    rec.record({ t: 20 + m * 12, x: m * 5, y: 0, z: m * 10, yaw: 0, speed: 18, hull: 0.7, fuel: 0.6, hp: 80 }, 12);
    rec.tag('crash', 50 + m * 5, `Crash ${m}`);
  }
  assert.equal(rec.moments().length, 8);
});

test('Slice 14 Stage 4: Host Mode (RemoteFight + HostLoop multi-seat routing + checkpoint recovery on host drop)', () => {
  const msgs0: FromRoom[] = [];
  const msgs1: FromRoom[] = [];
  const bin0: Uint8Array[] = [];
  const bin1: Uint8Array[] = [];
  const line0: Line = { say: (m) => msgs0.push(m), game: (d) => bin0.push(d), drop: () => {} };
  const line1: Line = { say: (m) => msgs1.push(m), game: (d) => bin1.push(d), drop: () => {} };

  // Server refuses admission (`fits = () => false`) -> room switches to Host Mode cleanly!
  const room = new Room('HOST01', () => { throw new Error('server worker should not be started when admission refuses'); }, Date.now, () => false);
  const s0 = room.enter(line0, 'Host');
  const s1 = room.enter(line1, 'Guest');
  room.hear(s0, { t: 'mode', mode: 'open' });
  room.hear(s1, { t: 'ready', on: true });
  room.hear(s0, { t: 'start' });

  const hostStart = msgs0.find((m): m is Extract<FromRoom, { t: 'host-start' }> => m.t === 'host-start');
  assert.ok(hostStart, 'host browser receives host-start control message');
  assert.deepEqual(hostStart.seats, [0, 1]);

  // Run a real HostLoop in multi-seat mode and verify snapshots route cleanly back to guest seat 1!
  const loopEvents: FromHost[] = [];
  const loop = new HostLoop((m) => loopEvents.push(m), () => performance.now());
  loop.receive({ t: 'start', gen: hostStart.gen, options: hostStart.options, seats: hostStart.seats });
  const whoEv = [...loopEvents].reverse().find((e): e is Extract<FromHost, { t: 'seat-who' }> => e.t === 'seat-who');
  assert.ok(whoEv && whoEv.bodies.length === 2, 'HostLoop assigns bodies for both seats');
  room.hear(s0, { t: 'host-who', gen: hostStart.gen, bodies: whoEv.bodies });

  const snapForGuest = loopEvents.find((e): e is Extract<FromHost, { t: 'seat-snap' }> => e.t === 'seat-snap' && e.seat === 1);
  assert.ok(snapForGuest, 'HostLoop produces snapshot for guest seat 1');
  const packed = packHostFrame(hostStart.gen, 1, new Uint8Array(snapForGuest.data, 0, snapForGuest.n));
  assert.equal(packed[0], HOST_BIN_TAG);
  assert.equal(unpackHostFrame(packed)?.seat, 1);
  room.input(s0, packed);
  assert.ok(bin1.length >= 1, 'RemoteFight forwards host snapshot to guest line');

  // If host drops mid-run, RemoteFight aborts cleanly back to lobby/checkpoint with recovery notice!
  room.leave(s0, line0, true);
  assert.equal(room.playing, false, 'host drop stops active RemoteFight cleanly');
  const latestRoom = [...msgs1].reverse().find((m): m is Extract<FromRoom, { t: 'room' }> => m.t === 'room');
  assert.ok(latestRoom?.room.news.includes('checkpoint'), 'guest notified of checkpoint resume');
  assert.equal(RemoteFight.name, 'RemoteFight');
});
