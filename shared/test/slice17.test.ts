// Slice 17 comprehensive simulation & netcode verification (Stages 2–5).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collider, box, type Level, type Mat } from '../collide.ts';
import { COMPOUND } from '../compound.ts';
import { Btn, Op } from '../contracts.ts';
import { Crew } from '../crew.ts';
import { FAULT_SECS, Fault } from '../fault-kinds.ts';
import { FAULT_APART, FAULT_EVERY, FAULT_GRACE, Faults } from '../faults.ts';
import { MAX_FLARE_LIGHTS } from '../flares.ts';
import { LAMP_SCAVENGE } from '../fleet.ts';
import { Highway } from '../gen/highway.ts';
import { Horde, ZOMBIE_CAP, ZKind, ZState } from '../horde.ts';
import { Land } from '../land.ts';
import { eligiblePartBits } from '../loose-parts.ts';
import { ClientSession, Loopback, ServerHost, TICK_SECONDS } from '../net.ts';
import { NO_EXHAUST_MULT, NoiseKind } from '../noise.ts';
import {
  Gear, PART_BITS, PartBit, Seat, T, TRUCK, TRUCK_SCALE, TW, W0, WN,
  newDrive, newTruck, stepTruck, type TruckEnv, type TruckState,
} from '../truck.ts';
import { DAY_CYCLE_S, DT, TICK_HZ } from '../tuning.ts';
import { Mount, Up, packUp, tune } from '../upgrades.ts';
import { PARTS_MOUNT, Workshop } from '../workshop.ts';
import { World, newCmd } from '../world.ts';

const flatLevel = (): Level => ({
  brushes: [box('concrete', 0, -0.5, 0, 400, 1, 400)],
  anchors: [],
  spawn: { x: 0, y: 0, z: 0, yaw: 0 },
  dummies: [],
});

const fieldEnv = (mat: Mat = 'concrete'): TruckEnv => ({
  col: new Collider([box(mat, 0, -1, 0, 400, 2, 400)]),
  wet: 1,
  crash() {},
}) as never;

const rollingTruck = (v: number, g: number): TruckState => {
  const s = newTruck();
  s[T.VZ] = v;
  s[T.GEAR] = g;
  s[T.REV] = (v / TRUCK.radius) * TRUCK.ratio[g];
  for (let i = 0; i < 4; i++) s[W0 + i * WN + TW.SPIN] = v / TRUCK.radius;
  return s;
};

test('fault and noise determinism: identical seed and inputs produce identical fault schedule and noise', () => {
  const run = (seed: number) => {
    const w = new World(flatLevel());
    const v = w.fleet.add(0, 0, 0, 0);
    const f = new Faults(w, seed);
    w.difficulty = 'hard';
    const log: string[] = [];
    let prevFault = 0;
    let noiseSum = 0;
    for (let t = 1; t <= 60 * 900; t++) {
      w.tick = t;
      v.s[T.VZ] = 20;
      v.s[T.REV] = (t % 300 < 90) ? 550 : 220;
      if (v.s[T.REV] > 420) w.noiseField.emit(v.s[T.X], v.s[T.Z], NoiseKind.ENGINE_HIGH, 1, v.id);
      w.noiseField.step(DT);
      f.tick(v, 1.5, t % 600 > 300, false);
      const { s } = v;
      if (s[T.WARN] > 0) {
        s[T.WARN] = Math.max(0, s[T.WARN] - DT);
        if (s[T.WARN] === 0) s[T.LEFT] = FAULT_SECS[s[T.FAULT]];
      } else if (s[T.FAULT] && (s[T.LEFT] -= DT) <= 0) {
        s[T.FAULT] = s[T.LEFT] = 0;
      }
      if (s[T.FAULT] !== prevFault) {
        log.push(`${t}:${s[T.FAULT]}`);
        prevFault = s[T.FAULT];
      }
      if (t % 60 === 0) noiseSum += Math.round(w.noiseField.truckLevel[v.id] * 100);
    }
    return { log, noiseSum, lost: v.s[T.LOST] };
  };
  const a = run(4242), b = run(4242);
  assert.ok(a.log.length >= 6, `expected several faults, got ${a.log.length}`);
  assert.deepEqual(a.log, b.log);
  assert.equal(a.noiseSum, b.noiseSum);
  assert.equal(a.lost, b.lost);
});

test('driver prediction parity: faults, bonnet pop, shock cd, plough heat, and searchlight drain match identically on client & server', () => {
  // Direct pure stepTruck parity across two independent TruckState copies.
  const envA = fieldEnv(), envB = fieldEnv();
  const kit = new Uint8Array(12);
  kit[Mount.BUMPER] = packUp(Up.PLOUGH, 1);
  kit[Mount.ROOF_F] = packUp(Up.LIGHTS, 1);
  const habits = new Float32Array(3);
  const a = rollingTruck(16, 4), b = rollingTruck(16, 4);
  tune(a, kit, habits); tune(b, kit, habits);
  a[T.FAULT] = b[T.FAULT] = Fault.BONNET;
  a[T.LEFT] = b[T.LEFT] = 10;
  a[T.PLOUGH] = b[T.PLOUGH] = 2; // High shield cuts cooling
  a[T.SEARCH] = b[T.SEARCH] = 1; // Searchlight drains charge
  a[T.SHOCK_CD] = b[T.SHOCK_CD] = 6;
  const d = newDrive();
  d.gas = 0.85; d.gear = 4; d.steer = 0.15;
  for (let i = 0; i < 360; i++) {
    stepTruck(a, d, envA);
    stepTruck(b, d, envB);
  }
  assert.equal(a[T.BONNET], 1);
  assert.ok(a[T.SHOCK_CD] < 0.05);
  assert.ok(a[T.CHARGE] < 0.95);
  for (let i = 0; i < a.length; i++) assert.equal(a[i], b[i], `slot ${i} diverged`);

  // Verify High plough warms radiator faster than Middle plough at driving speed.
  const mid = rollingTruck(18, 4), high = rollingTruck(18, 4);
  tune(mid, kit, habits); tune(high, kit, habits);
  mid[T.TEMP] = high[T.TEMP] = 95;
  mid[T.PLOUGH] = 0; high[T.PLOUGH] = 2;
  const dHeat = newDrive(); dHeat.gas = 1; dHeat.gear = 4;
  for (let i = 0; i < 600; i++) {
    stepTruck(mid, dHeat, envA);
    stepTruck(high, dHeat, envB);
  }
  assert.ok(high[T.TEMP] > mid[T.TEMP] + 1.5, `high plough temp ${high[T.TEMP].toFixed(2)} vs mid ${mid[T.TEMP].toFixed(2)}`);

  // End-to-end Loopback driver prediction with 100 ms RTT and 0% loss while driving with active Slice 17 states.
  const w = new World(flatLevel());
  const v = w.fleet.add(0, 0, 10, 0);
  v.kit[Mount.BUMPER] = packUp(Up.PLOUGH, 1);
  tune(v.s, v.kit, v.habits);
  v.s[T.PLOUGH] = 2;
  v.s[T.SHOCK_CD] = 5;
  const host = new ServerHost(w);
  const link = new Loopback(0.05, 0);
  const p = host.join(link.server, 0, { x: 0, y: 0, z: 6, yaw: 0 });
  w.fleet.enter(p, v, Seat.DRIVER);
  const c = new ClientSession(w.level, w.col, link.client);
  const cmd = newCmd();
  let t = 0;
  for (let i = 0; i < 20; i++) { c.tick(t, cmd); host.tick(t); t += TICK_SECONDS; }
  for (let i = 0; i < 240; i++) {
    cmd.mz = i < 180 ? 1 : 0;
    cmd.mx = Math.sin(i / 40) * 0.25;
    cmd.drive = Gear.FIRST + 2;
    c.tick(t, cmd);
    host.tick(t);
    t += TICK_SECONDS;
  }
  assert.ok(c.own, 'client predicts own driven truck');
  assert.ok(c.truckWorst < 0.15, `truckWorst ${c.truckWorst.toFixed(3)} m`);
  assert.equal(c.own[T.PLOUGH], 2);
});

test('Stage 2 item 8 limits hold over 50 seeds: grace 3 min, none during set piece, >= 20 s apart, one at a time, difficulty rates', () => {
  const counts = { easy: 0, medium: 0, hard: 0 };
  for (let seed = 1; seed <= 50; seed++) {
    const diff = seed <= 17 ? 'easy' : seed <= 34 ? 'medium' : 'hard';
    const w = new World(flatLevel());
    w.difficulty = diff;
    const v = w.fleet.add(0, 0, 0, 0);
    const f = new Faults(w, seed * 131 + 7);
    v.s[T.VZ] = 20;
    // Simulate 16 minutes per seed with a forced set piece at 5..7 min and elevated rate 2.5 to stress >= 20 s spacing.
    let active = 0;
    let lastEndTick = -999999;
    let lastStartTick = -999999;
    for (let t = 1; t <= 60 * 960; t++) {
      w.tick = t;
      const inSetPiece = t >= 60 * 300 && t <= 60 * 420;
      const rate = t > 60 * 500 ? 2.5 : 1.0;
      f.tick(v, rate, t > 60 * 600, inSetPiece);
      const { s } = v;
      if (s[T.WARN] > 0) {
        s[T.WARN] = Math.max(0, s[T.WARN] - DT);
        if (s[T.WARN] === 0) s[T.LEFT] = FAULT_SECS[s[T.FAULT]];
      } else if (s[T.FAULT] && (s[T.LEFT] -= DT) <= 0) {
        s[T.FAULT] = s[T.LEFT] = 0;
      }
      if (s[T.FAULT] && !active) {
        assert.ok(t >= FAULT_GRACE * TICK_HZ, `seed ${seed}: fault at ${t / 60}s < grace`);
        assert.equal(inSetPiece, false, `seed ${seed}: fault started during forced set piece at ${t / 60}s`);
        if (lastEndTick > 0) {
          assert.ok(t - lastEndTick >= FAULT_APART * TICK_HZ - 2, `seed ${seed}: gap ${(t - lastEndTick) / 60}s < ${FAULT_APART}s`);
        }
        assert.ok(t - lastStartTick >= FAULT_APART * TICK_HZ, `seed ${seed}: starts too close`);
        lastStartTick = t;
        active = s[T.FAULT];
        counts[diff]++;
      } else if (!s[T.FAULT] && active) {
        active = 0;
        lastEndTick = t;
      } else if (s[T.FAULT] && active) {
        // Strictly at most one fault at a time (kind cannot overwrite mid-fault).
        assert.equal(s[T.FAULT], active, `seed ${seed}: fault overwritten while active`);
      }
    }
  }
  const avgEasy = counts.easy / 17, avgMed = counts.medium / 17, avgHard = counts.hard / 16;
  assert.ok(avgHard > avgMed && avgMed > avgEasy, `difficulty ordering: easy=${avgEasy.toFixed(2)} med=${avgMed.toFixed(2)} hard=${avgHard.toFixed(2)}`);
  assert.equal(FAULT_EVERY.easy, 150);
  assert.equal(FAULT_EVERY.medium, 90);
  assert.equal(FAULT_EVERY.hard, 60);
});

test('every PartBit sheds, respects bumper/tailgate mounts, bolts back on, bot refits lost parts, and missing exhaust raises noise x1.5 & doubles backfire odds', () => {
  const w = new World(flatLevel());
  const v = w.fleet.add(0, 0, 10, 0);
  const p = w.add(0, { x: 0, y: 0, z: 6, yaw: 0 });

  // Mount guards: bumper with plough/harpoon never sheds; tailgate with Mount.TAIL never sheds.
  v.kit[Mount.BUMPER] = packUp(Up.PLOUGH, 1);
  v.kit[Mount.TAIL] = packUp(Up.MINES, 1);
  const masked = eligiblePartBits(v);
  assert.equal(masked & PartBit.BUMPER, 0);
  assert.equal(masked & PartBit.TAILGATE, 0);
  v.kit[Mount.BUMPER] = packUp(Up.HARPOON, 1);
  assert.equal(eligiblePartBits(v) & PartBit.BUMPER, 0);
  v.kit[Mount.BUMPER] = 0;
  v.kit[Mount.TAIL] = 0;
  assert.equal(eligiblePartBits(v), 0xff);

  // Shed, pick up, carry, and bolt back on every single PartBit.
  for (const bit of PART_BITS) {
    const q = w.looseParts.shed(v, 0.2, bit)!;
    assert.ok(q, `shed bit ${bit}`);
    assert.ok((v.s[T.LOST] & bit) !== 0);
    // Let it settle on the ground.
    for (let i = 0; i < 180; i++) { w.tick++; w.looseParts.tick(); }
    assert.ok(q.resting, `part ${bit} settled`);
    p.s.x = q.x; p.s.z = q.z; p.s.y = q.y;
    assert.equal(w.looseParts.take(p), true, `pick up bit ${bit}`);
    assert.equal(w.looseParts.held(p), q);
    p.s.x = v.s[T.X] + 1.5; p.s.z = v.s[T.Z]; p.s.y = v.s[T.Y];
    assert.equal(w.looseParts.bolt(p, v, q), true, `bolt bit ${bit}`);
    assert.equal(v.s[T.LOST] & bit, 0);
    assert.equal(q.live, false);
  }

  // Bot refit job: stopped truck missing MIRROR_L lying 8 m away -> non-driver bot hops out, grabs it, bolts it back on.
  const bot = w.add(0, { x: 0, y: 0, z: 10, yaw: 0 });
  bot.brain = () => {};
  w.fleet.enter(bot, v, Seat.PASSENGER);
  const shed = w.looseParts.shed(v, 0.3, PartBit.MIRROR_L)!;
  shed.x = v.s[T.X] + 7.5; shed.z = v.s[T.Z]; shed.y = 0.16; shed.vx = shed.vy = shed.vz = 0; shed.resting = true;
  const bots = [{ p: bot }];
  for (let i = 0; i < 420 && (v.s[T.LOST] & PartBit.MIRROR_L); i++) {
    bot.cmd.mx = bot.cmd.mz = bot.cmd.buttons = bot.cmd.drive = 0;
    w.looseParts.assist(bot, v, bots);
    w.stepPlayer(bot, bot.cmd, 0);
    w.step();
  }
  assert.equal(v.s[T.LOST] & PartBit.MIRROR_L, 0, 'bot refitted missing mirror');

  // Missing exhaust raises truck noise by x1.5 and doubles backfire fault odds.
  const wQuiet = new World(flatLevel()), vQuiet = wQuiet.fleet.add(0, 0, 0, 0);
  const wLoud = new World(flatLevel()), vLoud = wLoud.fleet.add(0, 0, 0, 0);
  vLoud.s[T.LOST] |= PartBit.EXHAUST;
  vQuiet.s[T.REV] = vLoud.s[T.REV] = 520; // > 80% of rev limit even after 1 tick of fleet.step()
  vQuiet.drive.gas = vLoud.drive.gas = 1;
  wQuiet.step(); wLoud.step();
  assert.ok(
    vQuiet.s[T.NOISE] > 0 && Math.abs(vLoud.s[T.NOISE] / vQuiet.s[T.NOISE] - NO_EXHAUST_MULT) < 0.05,
    `exhaust noise ratio: ${vLoud.s[T.NOISE]} / ${vQuiet.s[T.NOISE]}`,
  );

  // Backfire pick frequency with vs without exhaust across 400 samples.
  const countBackfire = (lostExhaust: boolean) => {
    const tw = new World(flatLevel()), tv = tw.fleet.add(0, 0, 0, 0);
    tw.difficulty = 'hard';
    let bf = 0;
    for (let s = 1; s <= 400; s++) {
      tv.s.set(newTruck());
      if (lostExhaust) tv.s[T.LOST] = PartBit.EXHAUST;
      tw.tick = 0;
      const f = new Faults(tw, s * 17 + 3);
      tw.tick = FAULT_GRACE * TICK_HZ + 10;
      f.due[tv.id] = 100;
      tv.s[T.VZ] = 20;
      f.tick(tv, 1, false, false);
      if (tv.s[T.FAULT] === Fault.BACKFIRE) bf++;
    }
    return bf;
  };
  const bfNormal = countBackfire(false), bfNoEx = countBackfire(true);
  assert.ok(bfNoEx > bfNormal * 1.45, `backfire counts: normal=${bfNormal}, noExhaust=${bfNoEx}`);
});

test('Stage 3: sleeping off-road hordes wake on noise, quiet hiding lets hordes pass, and noise boosts spawns inside 60 cap', () => {
  const w = new World(flatLevel());
  const v = w.fleet.add(0, 0, 0, 0);
  const p = w.add(0, { x: 0, y: 0, z: 0, yaw: 0 });
  w.fleet.enter(p, v, Seat.DRIVER);
  const horde = new Horde(w);
  w.horde = horde;

  // Sleeping horde at 30 m off-road stays asleep while truck is stopped & quiet.
  v.s[T.STALL] = 1; // engine off -> quiet
  const sleeper = horde.spawn(30, 0, 0, ZKind.SHAMBLER, 0, false, true)!;
  assert.equal(sleeper.asleep, true);
  for (let i = 0; i < 120; i++) w.step();
  assert.equal(sleeper.asleep, true, 'sleeper stays asleep when truck is quiet > 18 m away');
  assert.ok(Math.hypot(sleeper.x - 30, sleeper.z) < 0.5, 'sleeper did not advance');

  // Quiet hiding: an awake zombie > 25 m away ignores a stopped silent lights-off truck outside set pieces.
  const wanderer = horde.spawn(0, 0, 28, ZKind.RUNNER, 0, false, false)!;
  const startDist = Math.hypot(wanderer.x - v.s[T.X], wanderer.z - v.s[T.Z]);
  for (let i = 0; i < 120; i++) w.step();
  const endDist = Math.hypot(wanderer.x - v.s[T.X], wanderer.z - v.s[T.Z]);
  assert.ok(endDist > startDist - 2, `quiet hiding failed: zombie closed from ${startDist.toFixed(1)} to ${endDist.toFixed(1)}`);

  // Loud gunfire wakes the sleeper and attracts it toward the truck.
  w.noise(v.s[T.X], v.s[T.Y], v.s[T.Z], 95, p.id);
  for (let i = 0; i < 90; i++) w.step();
  assert.equal(sleeper.asleep, false, 'loud gunfire woke sleeper');
  assert.ok(sleeper.x < 28, `woken sleeper moved toward noise: x=${sleeper.x.toFixed(2)}`);

  // Noise spawn boost strictly respects ZOMBIE_CAP = 60.
  const liveCount = () => horde.list.filter((z) => z.live).length;
  for (let i = 0; i < 90; i++) horde.spawn(10 + (i % 10), 0, 20 + Math.floor(i / 10), ZKind.SHAMBLER);
  assert.equal(liveCount(), ZOMBIE_CAP);
  w.noiseField.emit(0, 0, NoiseKind.CRASH, 1, v.id);
  for (let i = 0; i < 120; i++) w.step();
  assert.ok(liveCount() <= ZOMBIE_CAP, `count ${liveCount()} exceeded cap ${ZOMBIE_CAP}`);
});

test('Stage 4: headlights break one at a time, repair with Spare parts, and scavenge off a roadside wreck', () => {
  // Include a metal wreck brush at (12, 0.7, 10) for scavenging.
  const lvl: Level = {
    brushes: [box('concrete', 0, -0.5, 0, 400, 1, 400), box('metal', 12, 0.7, 10, 2.2, 1.4, 4.4)],
    anchors: [],
    spawn: { x: 0, y: 0, z: 0, yaw: 0 },
    dummies: [],
  };
  const w = new World(lvl);
  const v = w.fleet.add(0, 0, 10, 0);
  const p = w.add(0, { x: 10.2, y: 0, z: 10, yaw: 0 });
  w.workshop = new Workshop(w, [v.id], { scrap: 100 }, () => 0, 7);
  assert.equal(v.s[T.LAMP_L], 1);
  assert.equal(v.s[T.LAMP_R], 1);

  // Frontal left impact (60 kJ) damages left headlight while sparing right headlight.
  (w.fleet as unknown as { harm(v: unknown, x: number, y: number, z: number, e: number): void }).harm(v, -0.8 * TRUCK_SCALE, 0.1, 2.4 * TRUCK_SCALE, 60);
  assert.ok(v.s[T.LAMP_L] < 0.7, `left lamp damaged: ${v.s[T.LAMP_L]}`);
  assert.equal(v.s[T.LAMP_R], 1, 'right lamp untouched');

  // Scavenge off the nearby metal wreck brush with X restores the damaged headlight!
  assert.equal(w.fleet.choices(p) & 0x7fff, LAMP_SCAVENGE);
  const cmd = newCmd();
  for (let i = 0; i < 8; i++) { cmd.seq++; cmd.buttons = i >= 1 && i <= 4 ? Btn.USE : 0; w.stepPlayer(p, cmd, 0); }
  assert.equal(v.s[T.LAMP_L], 1, 'lamp restored by scavenging wreck');

  // Zombie frontal swipe chips right headlight; Spare engine parts also restores it.
  v.s[T.LAMP_R] = 0.2;
  assert.equal(w.workshop.needsParts(v), true);
  const crate = w.workshop.drop(packUp(Up.PARTS, 1), 1, 10, 0);
  p.s.x = crate.x; p.s.z = crate.z;
  assert.equal(w.workshop.take(p), true);
  w.workshop.bolt(p, v, PARTS_MOUNT);
  assert.equal(v.s[T.LAMP_R], 1, 'Spare engine parts restored headlight');
});

test('Stage 4 & 5: road flares sync over net, cap at 4 lights, lure Runners, and bots throw flares at night', () => {
  const w = new World(flatLevel());
  const v = w.fleet.add(0, 0, 0, 0);
  v.s[T.FLARES] = 6;
  const host = new ServerHost(w);
  const link = new Loopback(0.02, 0);
  const p = host.join(link.server, 0, { x: 0, y: 0, z: 0, yaw: 0 });
  w.fleet.enter(p, v, Seat.PASSENGER);
  const c = new ClientSession(w.level, w.col, link.client);
  const horde = new Horde(w);
  w.horde = horde;

  // Throw 5 flares -> count decrements by 5, moving lights capped at MAX_FLARE_LIGHTS = 4, synced to ClientSession.flares.
  const cmd = newCmd();
  let t = 0;
  for (let i = 0; i < 15; i++) { c.tick(t, cmd); host.tick(t); t += TICK_SECONDS; }
  for (let f = 0; f < 5; f++) {
    cmd.yaw = 1.2 + f * 0.15;
    cmd.pitch = -0.15;
    cmd.op = Op.FLARE;
    c.tick(t, cmd);
    host.tick(t);
    t += TICK_SECONDS;
    cmd.op = 0;
    for (let i = 0; i < 12; i++) { c.tick(t, cmd); host.tick(t); t += TICK_SECONDS; }
  }
  assert.equal(v.s[T.FLARES], 1, '5 flares consumed from cab stash');
  const lightIdx = new Int8Array(4), lightInt = new Float32Array(4);
  const nLights = w.flares.selectLights(lightIdx, lightInt);
  assert.equal(nLights, MAX_FLARE_LIGHTS, `lights ${nLights} === ${MAX_FLARE_LIGHTS}`);
  const syncedLive = c.flares.filter((fl) => fl.live).length;
  assert.ok(syncedLive >= 4, `client synced ${syncedLive} flares`);

  // Runner flare lure: put one lit flare 14 m to the right, Runner 18 m ahead steers toward the flare instead of the truck.
  w.flares.reset();
  const fl = w.flares.throw(14, 0.2, 0, 0, 0, 0, w.tick);
  fl.settled = true;
  const runner = horde.spawn(10, 0, 12, ZKind.RUNNER)!;
  const distToFlare0 = Math.hypot(runner.x - 14, runner.z);
  for (let i = 0; i < 90; i++) w.step();
  const distToFlare1 = Math.hypot(runner.x - 14, runner.z);
  assert.ok(distToFlare1 < distToFlare0 - 3, `Runner lured toward flare: ${distToFlare0.toFixed(1)} -> ${distToFlare1.toFixed(1)}`);

  // Bot night flare throw: dark lamps at night causes seated non-driver bot to throw a flare.
  const w2 = new World(flatLevel());
  const land = new Land();
  const road = new Highway(7);
  const horde2 = new Horde(w2);
  w2.horde = horde2;
  const v2 = w2.fleet.add(0, 0, 10, 0);
  v2.s[T.FLARES] = 3;
  v2.s[T.LAMP_L] = 0; v2.s[T.LAMP_R] = 0;
  const crew = new Crew(w2, land, road, horde2, [v2.id]);
  const b = w2.add(0, { x: 0, y: 0, z: 10, yaw: 0 });
  w2.fleet.enter(b, v2, Seat.PASSENGER);
  crew.give(b, v2.id);
  // Advance tick into night (DAY_CYCLE_S * 0.5 is squarely inside 38..92% night window).
  w2.tick = Math.floor(DAY_CYCLE_S * 0.5 * TICK_HZ);
  w2.step();
  assert.equal(v2.s[T.FLARES], 2, 'bot threw a road flare at night with dark headlights');
  assert.ok(w2.flares.list.some((qf) => qf.live), 'flare is live in world');
});

test('Stage 4: searchlight blinds Runners at 70 m with 6 s immunity, locks passenger fire, drains battery, turns off on exit', () => {
  const w = new World(flatLevel());
  const v = w.fleet.add(0, 0, 0, 0);
  v.kit[Mount.ROOF_F] = packUp(Up.LIGHTS, 1);
  const p = w.add(0, { x: 0, y: 0, z: 0, yaw: 0 });
  w.fleet.enter(p, v, Seat.PASSENGER);
  const horde = new Horde(w);
  w.horde = horde;

  // Toggle searchlight on.
  const cmd = newCmd();
  cmd.op = Op.SEARCHLIGHT;
  w.stepPlayer(p, cmd, 0);
  assert.equal(v.s[T.SEARCH], 1);

  // Passenger holding beam cannot fire weapon while aiming at Runner 55 m ahead.
  const runner = horde.spawn(0, 0, 55, ZKind.RUNNER)!;
  const ammo0 = p.s.ammo0;
  const charge0 = v.s[T.CHARGE];
  cmd.op = 0;
  cmd.yaw = 0;
  cmd.pitch = 0;
  cmd.buttons = Btn.FIRE;
  for (let i = 0; i < 45; i++) {
    cmd.seq++;
    w.stepPlayer(p, cmd, 0);
    w.step(); // steps horde once per tick
  }
  assert.equal(p.s.ammo0, ammo0, 'passenger cannot fire while holding searchlight');
  assert.equal(runner.state, ZState.STAGGER, 'Runner blinded inside 70 m cone');
  assert.ok(runner.blindCd > 4.5, `6 s blind immunity set (${runner.blindCd.toFixed(2)})`);
  assert.ok(v.s[T.CHARGE] < charge0, 'searchlight drained truck battery');

  // After stagger ends (~1.2 s total), Runner is still immune until 6 s passes.
  for (let i = 0; i < 60; i++) {
    cmd.seq++;
    w.stepPlayer(p, cmd, 0);
    w.step();
  }
  assert.notEqual(runner.state, ZState.STAGGER, 'Runner immune during 6 s cooldown');

  // Leaving seat turns searchlight off.
  w.fleet.leave(p, false, true);
  assert.equal(v.s[T.SEARCH], 0);
});

test('Stage 4: shock cage throws clingers 3-5 m into stagger, costs 0.14 charge, 8 s cooldown, triggers on Op.SHOCK_CAGE & cab F', () => {
  const w = new World(flatLevel());
  const v = w.fleet.add(0, 0, 0, 0);
  v.kit[Mount.CAB] = packUp(Up.CAGES, 1);
  const p = w.add(0, { x: 0, y: 0, z: 0, yaw: 0 });
  w.fleet.enter(p, v, Seat.DRIVER);
  const horde = new Horde(w);
  w.horde = horde;

  const clinger = horde.spawn(1.2, 1.0, 0.2, ZKind.RUNNER)!;
  clinger.state = ZState.CLING;
  clinger.clingTruck = v.id;
  clinger.clingSlot = 0;

  const charge0 = v.s[T.CHARGE];
  // Trigger via cab F (Btn.MAGNET rising edge).
  const cmd = newCmd();
  cmd.buttons = Btn.MAGNET;
  w.stepPlayer(p, cmd, 0);
  assert.ok(Math.abs((charge0 - v.s[T.CHARGE]) - 0.14) < 0.01, `charge cost ${(charge0 - v.s[T.CHARGE]).toFixed(3)}`);
  assert.ok(v.s[T.SHOCK_CD] > 7.9 && v.s[T.SHOCK_CD] <= 8.0, `cooldown ${v.s[T.SHOCK_CD]}`);
  assert.equal(clinger.state, ZState.STAGGER);
  assert.equal(clinger.clingTruck, -1);
  assert.ok(Math.hypot(clinger.vx, clinger.vz) >= 4, 'clinger thrown outward');

  // Cooldown prevents immediate second fire via Op.SHOCK_CAGE.
  const chargeAfter = v.s[T.CHARGE];
  cmd.buttons = 0;
  cmd.op = Op.SHOCK_CAGE;
  w.stepPlayer(p, cmd, 0);
  assert.ok(Math.abs(v.s[T.CHARGE] - chargeAfter) < 0.01, 'cannot refire during 8 s cooldown');

  // Let clinger fly & settle -> thrown ~3-5 m away.
  for (let i = 0; i < 60; i++) w.step();
  const d = Math.hypot(clinger.x - v.s[T.X], clinger.z - v.s[T.Z]);
  assert.ok(d >= 2.8 && d <= 8, `clinger thrown to ${d.toFixed(2)} m`);
});

test('Stage 4: ram plough Low scoops bodies & halves ram damage; High acts as front shield when stopped', () => {
  const w = new World(flatLevel());
  const v = w.fleet.add(0, 0, 0, 0);
  v.kit[Mount.BUMPER] = packUp(Up.PLOUGH, 1);
  const driver = w.add(0, { x: 0, y: 0, z: 0, yaw: 0 });
  w.fleet.enter(driver, v, Seat.DRIVER);
  const horde = new Horde(w);
  w.horde = horde;

  // Driver switches plough to Low (1) via Op.PLOUGH_POS.
  const cmd = newCmd();
  cmd.op = Op.PLOUGH_POS; cmd.opArg = 1;
  w.stepPlayer(driver, cmd, 0);
  assert.equal(v.s[T.PLOUGH], 1);

  // Low plough halves frontal ram radiator damage compared to Middle (0).
  const vMid = w.fleet.add(20, 0, 0, 0);
  vMid.kit[Mount.BUMPER] = packUp(Up.PLOUGH, 1);
  vMid.s[T.PLOUGH] = 0;
  const harm = (w.fleet as unknown as { harm(veh: unknown, x: number, y: number, z: number, e: number): void }).harm.bind(w.fleet);
  harm(v, 0, 0.2, 2.4 * TRUCK_SCALE, 160);
  harm(vMid, 0, 0.2, 2.4 * TRUCK_SCALE, 160);
  assert.ok(v.s[T.RADIATOR] > 0 && v.s[T.RADIATOR] < vMid.s[T.RADIATOR] * 0.65, `low plough rad ${v.s[T.RADIATOR].toFixed(3)} vs mid ${vMid.s[T.RADIATOR].toFixed(3)}`);

  // Low plough scoops rammed zombie up & over the bonnet (vy >= 7).
  v.s[T.VZ] = 16;
  const victim = horde.spawn(v.s[T.X], 0, v.s[T.Z] + 2.7 * TRUCK_SCALE, ZKind.SHAMBLER)!;
  horde.tick();
  assert.ok(victim.vy >= 7, `scooped vy=${victim.vy.toFixed(2)}`);

  // High plough (2) while stopped blocks frontal shots and frontal zombie attacks.
  v.s[T.VZ] = v.s[T.VX] = 0;
  cmd.op = Op.PLOUGH_POS; cmd.opArg = 2;
  w.stepPlayer(driver, cmd, 0);
  assert.equal(v.s[T.PLOUGH], 2);
  const hitT = w.fleet.struck(undefined, v.s[T.X], v.s[T.Y] + 1.2, v.s[T.Z] + 6, 0, 0, -10, 0);
  assert.ok(hitT <= 1, `high plough stops frontal shot (t=${hitT})`);
  const radBefore = v.s[T.RADIATOR];
  const attacker = horde.spawn(v.s[T.X], 0, v.s[T.Z] + 3.2 * TRUCK_SCALE, ZKind.SHAMBLER)!;
  attacker.swipeCd = 0;
  for (let i = 0; i < 60; i++) horde.tick();
  assert.equal(v.s[T.RADIATOR], radBefore, 'high plough blocked frontal zombie swipes');
});

test('worst-case Slice 17 fight stays strictly under 20 KB/s per player and 1200 B max packet', () => {
  const w = new World(COMPOUND);
  const v0 = w.fleet.add(0, 0, 8, 0);
  const v1 = w.fleet.add(8, 0, 8, 0);
  v0.kit[Mount.ROOF_F] = packUp(Up.LIGHTS, 1);
  v0.kit[Mount.BUMPER] = packUp(Up.PLOUGH, 1);
  v0.kit[Mount.CAB] = packUp(Up.CAGES, 1);
  v0.s[T.SEARCH] = 1;
  v0.s[T.FAULT] = Fault.BACKFIRE;
  v0.s[T.LEFT] = 12;
  w.looseParts.shed(v0, 0.2, PartBit.DOOR_L);
  w.looseParts.shed(v1, 0.5, PartBit.EXHAUST);
  for (let f = 0; f < 4; f++) w.flares.throw(-6 + f * 4, 0.3, 18, 0, 0, 0, w.tick);

  const horde = new Horde(w);
  w.horde = horde;
  for (let i = 0; i < ZOMBIE_CAP; i++) {
    horde.spawn(-20 + (i % 10) * 4, 0, 22 + Math.floor(i / 10) * 4, i % 3 === 0 ? ZKind.RUNNER : ZKind.SHAMBLER);
  }

  const host = new ServerHost(w);
  const link = new Loopback(0.05, 0);
  const p0 = host.join(link.server, 0, { x: 0, y: 0, z: 4, yaw: 0 });
  w.fleet.enter(p0, v0, Seat.PASSENGER);
  const c = new ClientSession(w.level, w.col, link.client);

  let serverBytes = 0;
  let maxPacket = 0;
  const origSend = link.server.send.bind(link.server);
  link.server.send = (data: Uint8Array) => {
    serverBytes += data.byteLength;
    if (data.byteLength > maxPacket) maxPacket = data.byteLength;
    origSend(data);
  };

  // Run 5 full seconds (300 ticks) of chaotic fight with sweeping searchlight, 60 moving zombies, 4 flares, and loose parts.
  const cmd = newCmd();
  let t = 0;
  // Warm up initial full snapshot for 20 ticks before measuring steady-state fight bandwidth.
  for (let i = 0; i < 20; i++) { c.tick(t, cmd); host.tick(t); t += TICK_SECONDS; }
  serverBytes = 0; maxPacket = 0;

  const secs = 5;
  for (let i = 0; i < secs * TICK_HZ; i++) {
    cmd.yaw = Math.sin(i / 25) * 0.9;
    cmd.pitch = -0.05;
    c.tick(t, cmd);
    host.tick(t);
    t += TICK_SECONDS;
  }
  const kbps = (serverBytes / secs) / 1024;
  console.log(`Slice 17 worst-case fight bandwidth: ${kbps.toFixed(2)} KB/s, max packet ${maxPacket} B`);
  assert.ok(kbps < 20, `bandwidth ${kbps.toFixed(2)} KB/s exceeded 20 KB/s budget`);
  assert.ok(maxPacket < 1200, `max packet ${maxPacket} B exceeded 1200 B cap`);
});
