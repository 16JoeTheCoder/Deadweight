import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Btn, Move, Op, placeOf, truckOf } from '../contracts.ts';
import { TRIP_CHUNKS, TRIP_LEGS, legStartM } from '../gen/network.ts';
import { Land } from '../land.ts';
import { HAUL_CAP_M, HAUL_HOLD_S, HAUL_PLATEAU_M, haulDifficulty } from '../long-haul.ts';
import { levelOf } from '../match.ts';
import { ClientSession, Loopback, MAX_SNAPSHOT, ServerHost } from '../net.ts';
import { Open } from '../open.ts';
import { RoadPhase, SAVE_VERSION } from '../road-types.ts';
import { load, newRun, save } from '../run.ts';
import { canSave, exportSave, loadSaveText, reassignGroup } from '../saves.ts';
import { loadOrCreateKeyring, rotateKey, signSave, verifySave } from '../../server/src/sign.ts';
import { DOCK_SEAT, Seat, T, newDrive, newTruck, speedOf, stepTruck } from '../truck.ts';
import { DT, TICK_HZ } from '../tuning.ts';
import { COMMON, Habit, Look, MOUNTS, Mount, Up, dials, habit, knows, packUp, pool, power, starter, tierAt, tune, upAt, weight } from '../upgrades.ts';
import { armour } from '../workshop.ts';
import { World, newCmd } from '../world.ts';

test('upgrade data pack/unpack and net.ts round trip (8 mounted parts synced across 2 clients, < 1,200 B)', () => {
  const parts: [number, number, number][] = [
    [Mount.BUMPER, Up.PLOUGH, 2],
    [Mount.ROOF_F, Up.GUN, 3],
    [Mount.ROOF_R, Up.PLATFORM, 1],
    [Mount.CAB, Up.CAGES, 2],
    [Mount.BED_FL, Up.RADIATOR, 1],
    [Mount.BED_FR, Up.BENCH, 2],
    [Mount.LEFT, Up.TURBO, 3],
    [Mount.TAIL, Up.FLAMER, 1],
  ];

  const spec = { seed: 1201, trucks: 1, length: 'short' as const, trip: true, dead: true };
  const land = new Land();
  const w = new World(levelOf('open', undefined, spec), land);
  const open = new Open(w, land, spec);
  const v = w.fleet.list[0];
  assert.ok(v && w.workshop);

  for (const [m, up, tier] of parts) {
    w.workshop!.set(v, m, packUp(up, tier));
    assert.equal(upAt(v.kit, m), up);
    assert.equal(tierAt(v.kit, m), tier);
  }
  v.looks[Look.PAINT] = 5;
  v.looks[Look.BODY] = 2;
  v.looks[Look.TROPHY] = 1;
  v.habits[Habit.OVERCLOCK] = 200; // level 2
  v.habits[Habit.RAM] = 20; // level 2
  v.radio = 3;
  w.workshop!.found = (1 << Up.GUN) | (1 << Up.MORTAR);
  w.workshop!.drop(packUp(Up.TURBO, 2), v.s[T.X] + 3, v.s[T.Z], 24);
  w.workshop!.open.add(v.id);
  v.changed = w.tick;

  const host = new ServerHost(w);
  const linkA = new Loopback(0, 0);
  const linkB = new Loopback(0, 0);
  const pA = host.join(linkA.server, 0, { x: v.s[T.X] - 2.5, y: v.s[T.Y] + 0.5, z: v.s[T.Z], yaw: 0 });
  const pB = host.join(linkB.server, 0, { x: v.s[T.X] + 2.5, y: v.s[T.Y] + 0.5, z: v.s[T.Z], yaw: 0 });
  const cA = new ClientSession(w.level, w.col, linkA.client);
  const cB = new ClientSession(w.level, w.col, linkB.client);
  void pA; void pB;

  let maxBytes = 0;
  const origSendA = linkA.server.send.bind(linkA.server);
  linkA.server.send = (d) => { if (d.length > maxBytes) maxBytes = d.length; origSendA(d); };
  const origSendB = linkB.server.send.bind(linkB.server);
  linkB.server.send = (d) => { if (d.length > maxBytes) maxBytes = d.length; origSendB(d); };

  const cmd = newCmd();
  let t = 0;
  for (let i = 0; i < 60; i++) {
    cA.tick(t, cmd);
    cB.tick(t, cmd);
    w.workshop!.open.add(v.id);
    host.tick(t);
    t += DT;
  }
  void open;

  assert.ok(maxBytes > 0 && maxBytes <= MAX_SNAPSHOT && maxBytes < 1200, `max packet size ${maxBytes} B`);
  for (const c of [cA, cB]) {
    const tv = c.trucks[0];
    assert.ok(tv.present);
    for (const [m, up, tier] of parts) {
      assert.equal(upAt(tv.kit, m), up, `mount ${m} up`);
      assert.equal(tierAt(tv.kit, m), tier, `mount ${m} tier`);
    }
    assert.equal(tv.looks[Look.PAINT], 5);
    assert.equal(tv.looks[Look.BODY], 2);
    assert.equal(tv.looks[Look.TROPHY], 1);
    assert.equal(tv.habits[Habit.OVERCLOCK], 2);
    assert.equal(tv.habits[Habit.RAM], 2);
    assert.equal(tv.radio, 3);
    assert.equal(tv.garageOpen, true);
    assert.equal(c.found, (1 << Up.GUN) | (1 << Up.MORTAR));
    assert.ok(c.crates.some((cr) => cr.live && upAt([cr.up], 0) === Up.TURBO && cr.price === 24));
  }
});

test('weight slows acceleration and raises Heat; Fuel Bladder extends fuel; armour softens damage', () => {
  const flatCol = {
    movers: [] as never[],
    skip: -1,
    mat: () => 'concrete' as const,
    clear: () => true,
    sweep: (_x: number, y: number, _z: number, _dx: number, dy: number, _dz: number, _r: number, _h: number, out: { t: number; nx: number; ny: number; nz: number; brush: number; stuck: boolean }) => {
      if (dy < 0 && y + dy <= 0) { out.t = Math.max(0, -y / dy); out.nx = 0; out.ny = 1; out.nz = 0; out.brush = 0; out.stuck = false; }
      else { out.t = 1; out.brush = -1; out.stuck = false; }
    },
  };
  const env = { col: flatCol as unknown as World['col'], wet: 1, crash: () => {} };

  const light = newTruck(0, 0, 0, 0);
  const heavy = newTruck(0, 0, 0, 0);
  const kitLight = new Uint8Array(MOUNTS);
  const kitHeavy = new Uint8Array(MOUNTS);
  kitHeavy[Mount.BUMPER] = packUp(Up.RAM, 3);
  kitHeavy[Mount.BED_FL] = packUp(Up.MORTAR, 3);
  kitHeavy[Mount.BED_FR] = packUp(Up.BANK, 3);
  kitHeavy[Mount.BED_RL] = packUp(Up.CRANE, 3);
  kitHeavy[Mount.BED_RR] = packUp(Up.BENCH, 3);
  kitHeavy[Mount.LEFT] = packUp(Up.SAWS, 3);
  kitHeavy[Mount.RIGHT] = packUp(Up.DOORS, 3);
  kitHeavy[Mount.TAIL] = packUp(Up.FLAMER, 3);

  const habits = new Float32Array(3);
  tune(light, kitLight, habits);
  tune(heavy, kitHeavy, habits);
  assert.ok(weight(kitHeavy) > 1000, `heavy load ${weight(kitHeavy)} kg`);

  const dLight = newDrive(); dLight.gas = 1; dLight.gear = 2;
  const dHeavy = newDrive(); dHeavy.gas = 1; dHeavy.gear = 2;
  for (let i = 0; i < TICK_HZ * 6; i++) {
    stepTruck(light, dLight, env);
    stepTruck(heavy, dHeavy, env);
  }
  assert.ok(speedOf(heavy) < speedOf(light), `heavy speed ${speedOf(heavy).toFixed(2)} < light ${speedOf(light).toFixed(2)}`);
  assert.ok(dials(heavy, 1).heat > dials(light, 1).heat, `heavy heat ${dials(heavy, 1).heat.toFixed(3)} > light ${dials(light, 1).heat.toFixed(3)}`);

  // Fuel bladder lowers burn rate via T.SPARE.
  const bare = newTruck(0, 0, 0, 0);
  const bladder = newTruck(0, 0, 0, 0);
  const kitBladder = new Uint8Array(MOUNTS);
  kitBladder[Mount.UNDER] = packUp(Up.BLADDER, 3);
  tune(bare, kitLight, habits);
  tune(bladder, kitBladder, habits);
  assert.ok(bladder[T.SPARE] > 0);
  for (let i = 0; i < TICK_HZ * 10; i++) {
    stepTruck(bare, dLight, env);
    stepTruck(bladder, dLight, env);
  }
  assert.ok(bladder[T.FUEL] > bare[T.FUEL], `bladder fuel ${bladder[T.FUEL]} > bare ${bare[T.FUEL]}`);

  // Armour reduces frontal & side damage.
  assert.ok(armour(kitHeavy, 0, 2.2) < 0.7);
  assert.ok(armour(kitHeavy, 1.0, 0) < 0.6);
  assert.equal(armour(kitLight, 0, 2.2), 1);

  // Habits produce bent frame pull & overclock whistle.
  habits[Habit.OVERCLOCK] = 450;
  habits[Habit.RAM] = 50;
  assert.equal(habit(habits, Habit.OVERCLOCK), 3);
  assert.equal(habit(habits, Habit.RAM), 3);
  tune(light, kitLight, habits);
  assert.ok(light[T.PULLS] < 0);
  assert.ok(light[T.BOOST] > 0);
  assert.ok(light[T.COOL] < 0);
});

test('roof seat (6) requires Roof Platform; docking a friend onto a mount and undocking cleanly', () => {
  const spec = { seed: 42, trucks: 1, length: 'short' as const, trip: true, dead: true };
  const land = new Land();
  const w = new World(levelOf('open', undefined, spec), land);
  new Open(w, land, spec);
  const v = w.fleet.list[0];
  const p = w.add(0, { x: v.s[T.X] - 2, y: v.s[T.Y], z: v.s[T.Z], yaw: 0 });

  assert.equal(w.fleet.enter(p, v, Seat.ROOF), false, 'roof seat locked without platform');
  w.workshop!.set(v, Mount.ROOF_R, packUp(Up.PLATFORM, 1));
  assert.ok(power(v.kit, Up.PLATFORM) > 0);
  assert.equal(w.fleet.enter(p, v, Seat.ROOF), true, 'roof seat opens with platform');
  assert.equal(placeOf(p.s.seat), Seat.ROOF);
  w.fleet.leave(p);

  // Dock via Op.DOCK onto second gun mount, track truck, then toggle off cleanly.
  w.workshop!.set(v, Mount.ROOF_F, packUp(Up.GUN, 2));
  const cmd = newCmd(); cmd.op = Op.DOCK; cmd.opArg = Mount.ROOF_F + 1; cmd.buttons = Btn.FIRE;
  w.stepPlayer(p, cmd, 0);
  assert.equal(v.docked, p.id);
  assert.equal(v.dockMount, Mount.ROOF_F);
  assert.equal(truckOf(p.s.seat), v.id);
  assert.equal(placeOf(p.s.seat), DOCK_SEAT);

  cmd.op = Op.DOCK; cmd.opArg = Mount.ROOF_F + 1; cmd.buttons = 0;
  w.stepPlayer(p, cmd, 0);
  assert.equal(v.docked, -1);
  assert.equal(v.dockMount, -1);
  assert.equal(p.s.seat, 0);
  assert.notEqual(p.s.move, Move.SEAT);
});

test('blueprints widen crate/garage pool without altering bare starting truck; starter packs add scrap + 2 common crates', () => {
  const vetBlueprints = (1 << Up.GUN) | (1 << Up.MORTAR) | (1 << Up.HARPOON) | (1 << Up.SAWS);
  const spec = { seed: 777, trucks: 1, length: 'short' as const, trip: true, dead: true, blueprints: [vetBlueprints] };
  const land = new Land();
  const w = new World(levelOf('open', undefined, spec), land);
  new Open(w, land, spec);
  const v = w.fleet.list[0];

  // Truck starts completely bare despite veteran blueprints.
  assert.equal(Array.from(v.kit).reduce((a, b) => a + b, 0), 0, 'bare starting truck');
  assert.equal(w.workshop!.pool, pool([vetBlueprints]));
  assert.ok(knows(w.workshop!.pool, Up.MORTAR));
  assert.ok(knows(w.workshop!.pool, Up.GUN));
  assert.ok(!knows(COMMON, Up.MORTAR));

  // Starting at leg 3 grants starter scrap + 2 common crates beside truck; truck STILL bare.
  const baseSpec = { seed: 888, trucks: 1, length: 'story' as const, trip: true, dead: true, blueprints: [vetBlueprints] };
  const baseLand = new Land();
  const baseW = new World(levelOf('open', undefined, baseSpec), baseLand);
  const baseOpen = new Open(baseW, baseLand, baseSpec);
  const baseScrap = baseOpen.dead!.scrap;

  const legSpec = { ...baseSpec, startLeg: 3 };
  const legLand = new Land();
  const legW = new World(levelOf('open', undefined, legSpec), legLand);
  const legOpen = new Open(legW, legLand, legSpec);
  const pack = starter(3, 888);

  assert.equal(pack.parts.length, 2);
  for (const b of pack.parts) assert.ok(knows(COMMON, b & 63), 'starter crate part is common');
  assert.equal(Array.from(legW.fleet.list[0].kit).reduce((a, b) => a + b, 0), 0, 'starter truck stays bare');
  assert.equal(legOpen.dead!.scrap, baseScrap + pack.scrap);
  assert.equal(legW.workshop!.crates.filter((c) => c.live).length, 2);
  assert.ok(legW.originZ * 128 >= legStartM(3, 'story') - 128);
});

test('all 4 run lengths exist; Long Haul difficulty plateaus at 60 km and ends cleanly at 100 km Last Base holdout', () => {
  assert.equal(TRIP_LEGS.short, 3);
  assert.equal(TRIP_LEGS.long, 6);
  assert.equal(TRIP_LEGS.story, 12);
  assert.equal(TRIP_LEGS.haul, 20);
  assert.ok(TRIP_CHUNKS.story > TRIP_CHUNKS.long && TRIP_CHUNKS.long > TRIP_CHUNKS.short);
  assert.ok(TRIP_CHUNKS.haul * 128 >= HAUL_CAP_M);

  // Difficulty climbs to 60 km then holds level 60..100 km.
  assert.ok(haulDifficulty(30_000) > haulDifficulty(10_000));
  assert.equal(haulDifficulty(HAUL_PLATEAU_M), 1);
  assert.equal(haulDifficulty(80_000), 1);
  assert.equal(haulDifficulty(HAUL_CAP_M), 1);

  // Run Long Haul up to 100 km -> triggers Last Base holdout -> ends cleanly as WON.
  const spec = { seed: 9001, trucks: 1, haul: true, trip: true };
  const land = new Land();
  const w = new World(levelOf('open', undefined, spec), land);
  const open = new Open(w, land, spec);
  const haul = open.haul!;
  haul.horde.directorOn = false;

  haul.skip(HAUL_CAP_M + 50);
  haul.tick();
  assert.equal(haul.view.phase, RoadPhase.HOLD, 'enters Last Base holdout at 100 km');

  for (let i = 0; i < (HAUL_HOLD_S + 2) * TICK_HZ; i++) {
    haul.tick();
    if (haul.ended) break;
  }
  assert.equal(haul.ended, true);
  assert.equal(haul.view.phase, RoadPhase.WON);
  assert.equal(haul.view.progress, 1);
  assert.equal(haul.view.timer, 0);
});

test('save envelope HMAC sign, verify, key rotation (old key verifies), and tampered/unsigned unverified load', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dw-sign-'));
  try {
    const ring = loadOrCreateKeyring(dir);
    const oldKid = ring.active;

    const r = newRun(555, [], 5);
    r.open = {
      length: 'story', runLength: 'story', track: 'dead', leg: 4, distance: 18500, chunk: 144, stop: 8, scrap: 88, heat: 42, seconds: 2400,
      trucks: [{
        live: true, kind: 0, fuel: 0.7, hull: 0.85, belt: 100, armOwner: -1,
        wear: [0.1, 0, 0, 0, 0, 0, 0, 0, 0], glass: [0, 0, 0, 0, 0, 0], dents: [],
        kit: [packUp(Up.PLOUGH, 2), packUp(Up.GUN, 1), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        looks: [3, 1, 2, 0, 0, 2], habits: [190, 8, 5], trophies: 2, radio: 2,
      }],
      mode: 'dead', fusion: 3, seats: [[1, 10], [2, 0], [3, 25], [4, 0], [5, 15]],
    };

    const env = signSave(r, ring)!;
    assert.ok(env);
    assert.equal(env.kid, oldKid);
    assert.equal(env.v, SAVE_VERSION);

    const ok1 = verifySave(env, ring);
    assert.equal(ok1.ok, true);
    assert.equal(ok1.verified, true);
    assert.equal(ok1.payload?.version, SAVE_VERSION);

    // Rotate key: old save STILL verifies under old kid!
    const newKid = rotateKey(ring, dir);
    assert.notEqual(newKid, oldKid);
    const okOld = verifySave(env, ring);
    assert.equal(okOld.ok, true);
    assert.equal(okOld.verified, true);
    assert.equal(okOld.kid, oldKid);

    // Reload keyring from disk: both keys persisted.
    const reloadedRing = loadOrCreateKeyring(dir);
    assert.equal(reloadedRing.active, newKid);
    assert.equal(verifySave(env, reloadedRing).verified, true);

    // Tampered MAC still loads, marked unverified.
    const tampered = { ...env, mac: env.mac.replace(/^[0-9a-f]/, (c) => (c === '0' ? '1' : '0')) };
    const badMac = verifySave(tampered, reloadedRing);
    assert.equal(badMac.ok, true);
    assert.equal(badMac.verified, false);
    assert.ok(badMac.payload);

    // Unknown kid / missing key loads as unverified.
    const foreign = { ...env, kid: 'k_unknown000000' };
    const missKey = verifySave(foreign, reloadedRing);
    assert.equal(missKey.ok, true);
    assert.equal(missKey.verified, false);

    // Raw unsigned save (host mode) loads as unverified.
    const unsigned = verifySave(save(r), reloadedRing);
    assert.equal(unsigned.ok, true);
    assert.equal(unsigned.verified, false);
    assert.ok(unsigned.payload);

    // Corrupt JSON is rejected.
    assert.equal(verifySave('{not-json', reloadedRing).ok, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('save v6 migration from v1..v5, new-group seat/ultimate/core reassignment, and weekly road save refusal', () => {
  const base = newRun(2026, [], 6);
  base.scrap = 64;
  base.open = {
    length: 'long', distance: 9200, chunk: 71, stop: 5, scrap: 64, heat: 30, seconds: 900,
    trucks: [{
      live: true, kind: 0, fuel: 0.8, hull: 0.9, belt: 90, armOwner: -1,
      wear: [0, 0, 0, 0, 0, 0, 0, 0, 0], glass: [0, 0, 0, 0, 0, 0], dents: [],
    }],
    mode: 'dead',
    seats: [[1, 5], [2, 12], [3, 0], [4, 8], [5, 0]],
  };

  for (const oldVer of [1, 2, 3, 4, 5]) {
    const raw = JSON.parse(save(base));
    raw.version = oldVer;
    if (oldVer === 1) for (const c of raw.crew) delete c.look;
    const migrated = load(JSON.stringify(raw))!;
    assert.ok(migrated, `v${oldVer} migrates`);
    assert.equal(migrated.version, SAVE_VERSION);
    assert.equal(migrated.scrap, 64);
    assert.equal(migrated.open!.trucks[0].kit!.length, MOUNTS);
    assert.equal(migrated.open!.trucks[0].looks!.length, 6);
    assert.equal(migrated.open!.trucks[0].habits!.length, 3);
    assert.equal(migrated.open!.trucks[0].radio, 0);
  }

  // New group of 3 inherits seats 0..2; spare cores from seats 3..4 return deterministically by seed.
  const copyA = load(save(base))!;
  const copyB = load(save(base))!;
  const gA = reassignGroup(copyA, 3, 2026);
  const gB = reassignGroup(copyB, 3, 2026);
  assert.deepEqual(gA.seats, [[1, 5], [2, 12], [3, 0]]);
  assert.deepEqual(gA.spareCores, gB.spareCores);
  assert.deepEqual([...gA.spareCores].sort((a, b) => a - b), [4, 5]);

  // Weekly road saves are refused everywhere.
  const weeklyRun = load(save(base))!;
  weeklyRun.open!.weekly = true;
  assert.equal(canSave(weeklyRun), false);
  assert.equal(exportSave(weeklyRun), null);
  assert.equal(loadSaveText(save(weeklyRun)).run, null);

  const dir = mkdtempSync(join(tmpdir(), 'dw-weekly-'));
  try {
    const ring = loadOrCreateKeyring(dir);
    assert.equal(signSave(weeklyRun, ring), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
