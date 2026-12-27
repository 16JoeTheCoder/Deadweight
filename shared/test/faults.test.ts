import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collider, box, type Mat } from '../collide.ts';
import { COMPOUND } from '../compound.ts';
import { Btn, LimbBit, Use, placeOf, useOf } from '../contracts.ts';
import { Gear, PartBit, Seat, T, TRUCK, TRUCK_SCALE, TW, W0, WN, axesOf, newAxes, newDrive, newTruck, speedOf, stepTruck, type TruckEnv, type TruckState } from '../truck.ts';
import { FAULTS, FAULT_BLOWS, FAULT_SECS, Fault } from '../fault-kinds.ts';
import { Faults, FAULT_EVERY, FAULT_GRACE, canThump, faultRateScale, thump } from '../faults.ts';
import { ahead } from '../crew.ts';
import { gearFor } from '../driving.ts';
import { Horde, ZKind, ZState } from '../horde.ts';
import { eligiblePartBits } from '../loose-parts.ts';
import { Mechanics } from '../mechanics.ts';
import { ClientSession, Loopback, ServerHost } from '../net.ts';
import { Mount, Up, packUp, tune } from '../upgrades.ts';
import { World, newCmd } from '../world.ts';
import { Land } from '../land.ts';
import { levelOf } from '../match.ts';
import { Open } from '../open.ts';
import { THUMP, Workshop } from '../workshop.ts';

const field = (mat: Mat = 'concrete'): TruckEnv => ({ col: new Collider([box(mat, 0, -1, 0, 4000, 2, 4000)]), wet: 1, crash() {} }) as never;
const rolling = (v: number, g: number): TruckState => { const s = newTruck(); s[T.VZ] = v; s[T.GEAR] = g; s[T.REV] = (v / TRUCK.radius) * TRUCK.ratio[g]; for (let i = 0; i < 4; i++) s[W0 + i * WN + TW.SPIN] = v / TRUCK.radius; return s; };
const A = newAxes();
const slide = (s: TruckState): number => { axesOf(s, A); return Math.atan2(s[T.VX] * A[0] + s[T.VZ] * A[2], s[T.VX] * A[6] + s[T.VZ] * A[8]); };

test('a flick of the handbrake starts a drift; throttle and wheel hold it, it swaps sides, and letting go ends it', () => {
  for (const mat of ['concrete', 'sand'] as const) for (const [v, g] of [[13, 3], [19, 4], [25, 5]]) {
    const env = field(mat), s = rolling(v, g), d = newDrive(); d.gear = g;
    let up = 1, least = 9, other = 0, slow = 99;
    for (let k = 0; k < 60 * 8; k++) {
      const t = k / 60;
      d.gas = 1; d.hand = Number(t > 0.2 && t < 0.7); d.steer = t < 0.1 ? 0 : t < 3 ? 1 : t < 5.5 ? -1 : 0; d.gear = gearFor(s);
      stepTruck(s, d, env);
      const a = slide(s); up = Math.min(up, A[4]);
      if (t > 1.5 && t < 3) { least = Math.min(least, -a); slow = Math.min(slow, Math.hypot(s[T.VX], s[T.VZ])); }
      if (t > 4.8 && t < 5.5) other = Math.max(other, a);
    }
    const say = `${mat} from ${v}: held ${least.toFixed(2)}, other side ${other.toFixed(2)}, slowest ${slow.toFixed(1)}, up ${up.toFixed(2)}`;
    assert.ok(least > 0.4 && least < 1 && other > 0.5 && other < 1, say);
    assert.ok(slow > v * 0.75 && up > 0.95, say);
    assert.ok(Math.abs(slide(s)) < 0.05 && s[T.DRIFT] === 0, `${say}: straight again`);
  }
});
test('no handbrake, no drift: hard cornering stays a corner', () => {
  const env = field(), s = rolling(17, 4), d = newDrive(); d.gear = 4;
  for (let k = 0; k < 240; k++) { d.gas = 1; d.steer = 1; d.gear = gearFor(s); stepTruck(s, d, env); assert.equal(s[T.DRIFT], 0); assert.ok(Math.abs(slide(s)) < 0.35); }
});
test('every fault announces itself, lands, passes, and leaves a truck that drives', () => {
  for (let k = 1; k < FAULTS; k++) {
    const env = field(), s = rolling(17, 4), d = newDrive(); s[T.FAULT] = k; s[T.WARN] = 3; d.gear = 4;
    let landed = 0;
    for (let t = 0; t < 60 * 110; t++) { d.gas = 0.7; d.steer = 0; d.gear = s[T.STALL] ? Gear.FIRST : gearFor(s); stepTruck(s, d, env); if (!landed && s[T.WARN] === 0) landed = t; }
    assert.ok(landed > 175 && landed < 185, `fault ${k} landed at ${landed}`);
    assert.equal(s[T.FAULT], 0, `fault ${k} passes`);
    assert.ok(speedOf(s) > 10 && !s[T.STALL], `fault ${k}: ${speedOf(s).toFixed(1)} m/s`);
  }
});
test('a jammed box refuses a gear, a stuck pedal pushes until the brake, a backfire cuts the push', () => {
  const run = (k: number, secs: number, set: (d: ReturnType<typeof newDrive>) => void): TruckState => { const env = field(), s = rolling(14, 4), d = newDrive(); d.gear = 4; if (k) { s[T.FAULT] = k; s[T.LEFT] = FAULT_SECS[k]; } set(d); for (let t = 0; t < secs * 60; t++) stepTruck(s, d, env); return s; };
  assert.equal(run(Fault.GEARBOX, 2, (d) => { d.gear = 5; })[T.GEAR], 4);
  assert.equal(run(0, 2, (d) => { d.gear = 5; })[T.GEAR], 5);
  assert.ok(speedOf(run(Fault.THROTTLE, 2, () => {})) > speedOf(run(0, 2, () => {})) + 2);
  assert.equal(run(Fault.THROTTLE, 2, (d) => { d.brake = 1; })[T.FAULT], 0);
  assert.ok(speedOf(run(Fault.BACKFIRE, 4, (d) => { d.gas = 1; })) < speedOf(run(0, 4, (d) => { d.gas = 1; })) - 0.5);
});

const crewed = () => {
  const w = new World(COMPOUND), v = w.fleet.add(0, 0, 10, 0);
  return { w, v };
};
test('trouble comes at the pace of the difficulty, never early, never twice the same in a row', () => {
  for (const difficulty of ['easy', 'medium', 'hard'] as const) {
    const { w, v } = crewed(), f = new Faults(w, 7); w.difficulty = difficulty;
    const kinds: number[] = []; let first = 0, was = 0;
    v.s[T.VZ] = 20;
    for (let t = 1; t <= 60 * 3600; t++) {
      w.tick = t; f.tick(v, 1, false, false);
      const { s } = v; if (s[T.WARN] > 0) { s[T.WARN] = Math.max(0, s[T.WARN] - 1 / 60); if (s[T.WARN] === 0) s[T.LEFT] = FAULT_SECS[s[T.FAULT]]; } else if (s[T.FAULT] && (s[T.LEFT] -= 1 / 60) <= 0) s[T.FAULT] = s[T.LEFT] = 0;
      if (s[T.FAULT] && !was) { kinds.push(s[T.FAULT]); first ||= t / 60; } was = s[T.FAULT];
    }
    assert.ok(first >= FAULT_GRACE - 1, `${difficulty}: first after ${first.toFixed(0)} s`);
    const want = (3600 - FAULT_GRACE) / (FAULT_EVERY[difficulty] + 22);
    assert.ok(kinds.length > want * 0.7 && kinds.length < want * 1.3, `${difficulty}: ${kinds.length} in an hour, about ${want.toFixed(0)} wanted`);
    for (let i = 1; i < kinds.length; i++) assert.notEqual(kinds[i], kinds[i - 1]);
    if (difficulty === 'hard') assert.ok(new Set(kinds).size > 8, `kinds seen: ${new Set(kinds).size}`);
  }
});
test('easing off during the warning halves the damage', () => {
  const hurt = (gas: number): number => { const { w, v } = crewed(), f = new Faults(w, 3); f.begin(v, Fault.HOSE, 1); v.s[T.GAS] = gas; for (let t = 0; t < 70; t++) { w.tick++; v.s[T.WARN] = Math.max(0, v.s[T.WARN] - 1 / 60); f.tick(v, 1, false, false); } return v.s[T.RADIATOR]; };
  assert.ok(Math.abs(hurt(1) - 0.44) < 0.01 && Math.abs(hurt(0) - 0.22) < 0.01, `${hurt(1)} ${hurt(0)}`);
});
test('fists put right what they can reach, and nothing else', () => {
  const { v } = crewed(), w = { tick: 5, event() {} } as never, near = { s: { x: 0, z: 15 } } as never, wheel = { s: { x: 2, z: 12.8 } } as never, far = { s: { x: 9, z: 19 } } as never;
  for (let k = 1; k < FAULTS; k++) {
    v.s[T.FAULT] = k; v.s[T.WARN] = 0; v.s[T.LEFT] = FAULT_SECS[k];
    const any = [canThump(v, near, Seat.PASSENGER), canThump(v, near, Seat.DRIVER), canThump(v, near, -1) || canThump(v, wheel, -1)];
    assert.equal(any.some(Boolean), FAULT_BLOWS[k] > 0, `fault ${k}: ${any}`);
    assert.equal(canThump(v, far, -1), false);
    for (let n = 1; n <= FAULT_BLOWS[k]; n++) { thump(w, v, 1); assert.equal(v.s[T.FAULT] === 0, n === FAULT_BLOWS[k], `fault ${k}, blow ${n}`); }
  }
});
test('a tap on the key hits it from the front seat, at speed too, and nobody falls out', () => {
  const { w, v } = crewed(), p = w.add(0, { x: 0, y: 0, z: 8, yaw: 0 });
  w.fleet.enter(p, v, Seat.PASSENGER);
  v.s[T.FAULT] = Fault.HORN; v.s[T.LEFT] = FAULT_SECS[Fault.HORN]; v.s[T.VZ] = 12;
  assert.equal(w.fleet.choices(p) & 0x7fff, Use.MEND | (THUMP << 4));
  const c = newCmd();
  for (let n = 0; n < 2; n++) for (let t = 0; t < 16; t++) { c.seq++; c.buttons = t > 3 && t < 9 ? Btn.USE : 0; w.stepPlayer(p, c, 0); }
  assert.equal(v.s[T.FAULT], 0); assert.equal(placeOf(p.s.seat), Seat.PASSENGER);
});
test('an empty truck that stands ahead leads nobody (after a restore the crew waited behind it for ever)', () => {
  const { w, v } = crewed(), far = w.fleet.add(0, 0, 30, 0), p = w.add(0, { x: 0, y: 0, z: 8, yaw: 0 });
  assert.ok(ahead(far, v) && !ahead(v, far));
  w.fleet.enter(p, v, Seat.DRIVER);
  assert.ok(ahead(v, far) && !ahead(far, v));
});
test('a heatwave makes the engine run hotter, but never hot enough to hurt it by itself', () => {
  const heat = (conditions: 'heatwave'[]): number => {
    const spec = { seed: 7, trucks: 1, length: 'short' as const, trip: true, dead: true, track: 'europe' as const, conditions }, land = new Land(), w = new World(levelOf('open', undefined, spec), land), o = new Open(w, land, spec), v = w.fleet.list[0];
    let top = 0;
    for (let t = 0; t < 60 * 100; t++) { v.s[T.RADIATOR] = v.s[T.ENGINE] = 0; o.tick(); w.step(); top = Math.max(top, v.s[T.TEMP]); }
    return top;
  };
  const cool = heat([]), hot = heat(['heatwave']);
  assert.ok(hot > cool + 5 && hot < 112, `${cool.toFixed(1)} against ${hot.toFixed(1)} degrees`);
});

test('Slice 17 truck state: lamps/flares init, bonnet fault sync, high plough heats faster, shock cd ticks, searchlight drains battery, noise scales with missing exhaust', () => {
  const s = newTruck();
  assert.equal(s[T.LAMP_L], 1);
  assert.equal(s[T.LAMP_R], 1);
  assert.equal(s[T.FLARES], 4);

  // Bonnet pops open on Fault.BONNET and closes when cleared.
  const env = field(), d = newDrive();
  s[T.FAULT] = Fault.BONNET; s[T.WARN] = 0; s[T.LEFT] = 10;
  stepTruck(s, d, env);
  assert.equal(s[T.BONNET], 1);
  s[T.FAULT] = 0; s[T.LEFT] = 0;
  stepTruck(s, d, env);
  assert.equal(s[T.BONNET], 0);

  // High plough (shield) cuts radiator airflow at speed (> 5 m/s) so engine runs hotter.
  const runTemp = (ploughPos: number): number => {
    const q = rolling(20, 4), dr = newDrive();
    q[T.PLOUGH] = ploughPos; q[T.TEMP] = 85; dr.gas = 1; dr.gear = 4;
    for (let i = 0; i < 60 * 15; i++) stepTruck(q, dr, env);
    return q[T.TEMP];
  };
  assert.ok(runTemp(2) > runTemp(0) + 2.5, `high plough temp ${runTemp(2).toFixed(1)} vs mid ${runTemp(0).toFixed(1)}`);

  // Shock cooldown ticks down; searchlight drains battery faster and shuts off at empty battery.
  const sq = newTruck();
  sq[T.SHOCK_CD] = 2.0; sq[T.SEARCH] = 1; sq[T.CHARGE] = 0.02;
  for (let i = 0; i < 60 * 3; i++) stepTruck(sq, d, env);
  assert.equal(sq[T.SHOCK_CD], 0);
  assert.equal(sq[T.CHARGE], 0);
  assert.equal(sq[T.SEARCH], 0);

  // Missing exhaust raises live noise level.
  const nQuiet = rolling(18, 4), nLoud = rolling(18, 4);
  nLoud[T.LOST] = PartBit.EXHAUST;
  const nd = newDrive(); nd.gas = 0.9; nd.gear = 4;
  for (let i = 0; i < 60 * 2; i++) { stepTruck(nQuiet, nd, env); stepTruck(nLoud, nd, env); }
  assert.ok(nLoud[T.NOISE] > nQuiet[T.NOISE] * 1.25, `exhaust noise ${nLoud[T.NOISE].toFixed(1)} vs ${nQuiet[T.NOISE].toFixed(1)}`);
});

test('LooseParts: Fault.LOOSE_PART sheds eligible parts, skips protected mounts, tumbles to rest, picks up and bolts back on with X, and syncs over net', () => {
  const flat = { brushes: [box('concrete', 0, -1, 0, 200, 2, 200)], anchors: [], spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] };
  const w = new World(flat);
  w.autoRespawn = false;
  const v = w.fleet.add(0, 0, 10, 0);
  // Protect BUMPER with Up.PLOUGH and TAILGATE with Mount.TAIL upgrade.
  v.kit[Mount.BUMPER] = packUp(Up.PLOUGH, 1);
  v.kit[Mount.TAIL] = packUp(Up.FLAMER, 1);
  tune(v.s, v.kit, v.habits);
  const avail = eligiblePartBits(v);
  assert.equal(avail & PartBit.BUMPER, 0);
  assert.equal(avail & PartBit.TAILGATE, 0);
  assert.ok((avail & PartBit.DOOR_L) !== 0);

  // Shed via Faults landing Fault.LOOSE_PART.
  const f = new Faults(w, 5);
  f.begin(v, Fault.LOOSE_PART, 0.1);
  for (let t = 0; t < 20; t++) { w.tick++; v.s[T.WARN] = Math.max(0, v.s[T.WARN] - 1 / 60); f.tick(v, 1, false, false); }
  const lp = w.looseParts.list.find((q) => q.live);
  assert.ok(lp, 'loose part spawned');
  assert.ok((v.s[T.LOST] & lp!.partBit) !== 0, 'T.LOST bit set');
  assert.notEqual(lp!.partBit, PartBit.BUMPER);
  assert.notEqual(lp!.partBit, PartBit.TAILGATE);

  // Let it tumble and settle on the ground.
  for (let t = 0; t < 180; t++) w.step();
  assert.ok(lp!.live && lp!.resting, 'loose part came to rest on ground');

  // Verify net sync of loose part and new TruckView fields.
  const host = new ServerHost(w), link = new Loopback(0.02, 0);
  const p = host.join(link.server, 0, { x: lp!.x, y: 0, z: lp!.z, yaw: 0 });
  const c = new ClientSession(flat, new Collider(flat.brushes), link.client);
  let now = 0;
  for (let i = 0; i < 30; i++) { now += 1 / 60; c.tick(now, newCmd()); host.tick(now); c.interpolate(1); }
  assert.equal(c.trucks[v.id].lost, v.s[T.LOST]);
  assert.equal(c.trucks[v.id].flares, 4);
  assert.equal(c.trucks[v.id].lampL, 1);
  const syncedLp = c.looseParts.find((q) => q.live);
  assert.ok(syncedLp && syncedLp.partBit === lp!.partBit, 'loose part synced to client');

  // Pick up loose part with X, carry to truck, tap X to bolt back on without Spare parts.
  p.s.x = lp!.x; p.s.z = lp!.z; p.s.y = 0;
  const cmd = newCmd();
  cmd.buttons = Btn.USE; w.stepPlayer(p, cmd, 0); w.step();
  cmd.buttons = 0; w.stepPlayer(p, cmd, 0); w.step();
  assert.equal(lp!.by, p.id, 'player picked up loose part');

  p.s.x = v.s[T.X] + 2.2; p.s.z = v.s[T.Z]; p.s.y = 0;
  cmd.buttons = Btn.USE; w.stepPlayer(p, cmd, 0); w.step();
  cmd.buttons = 0; w.stepPlayer(p, cmd, 0); w.step();
  assert.equal(v.s[T.LOST] & lp!.partBit, 0, 'part bolted back on');
  assert.equal(lp!.live, false, 'loose part consumed on refit');
});

test('Missing part effects: DOOR_L exposes driver to clinger, BUMPER multiplies ram radiator dmg, TAILGATE slides bed crates', () => {
  const flat = { brushes: [box('concrete', 0, -1, 0, 400, 2, 400)], anchors: [], spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] };
  // 1. Missing DOOR_L lets a single clinging zombie damage the seated driver.
  const w = new World(flat);
  w.horde = new Horde(w, 7);
  const v = w.fleet.add(0, 0, 10, 0);
  const drv = w.add(0, { x: 0, y: 0, z: 8, yaw: 0 });
  w.fleet.enter(drv, v, Seat.DRIVER);
  v.s[T.LOST] = PartBit.DOOR_L;
  v.s[T.VZ] = 5;
  const z = w.horde.spawn(v.s[T.X] - 1.2, 0, v.s[T.Z], ZKind.RUNNER, 0)!;
  z.state = ZState.CLING; z.clingTruck = v.id; z.clingSlot = 7; z.timer = 1.55;
  const hpBefore = drv.integrity[2];
  for (let t = 0; t < 10; t++) { v.s[T.VZ] = 5; w.step(); }
  assert.ok(drv.integrity[2] < hpBefore, 'clinger swiped driver through missing DOOR_L');

  // 2. Missing BUMPER increases frontal ram radiator damage x1.8.
  const w2 = new World(flat);
  const vOk = w2.fleet.add(0, 0, 10, 0), vNoBumper = w2.fleet.add(20, 0, 10, 0);
  vNoBumper.s[T.LOST] = PartBit.BUMPER;
  const runCrash = (q: typeof vOk) => {
    (w2.fleet as unknown as { blow: (v: typeof vOk, x: number, y: number, z: number, nx: number, ny: number, nz: number, e: number) => void })
      .blow(q, 0, 0, 2.2 * TRUCK_SCALE, 0, 0, -1, 90_000);
    return q.s[T.RADIATOR];
  };
  const rOk = runCrash(vOk), rNo = runCrash(vNoBumper);
  assert.ok(rNo > rOk * 1.65 && rNo < rOk * 1.95, `radiator damage no bumper ${rNo.toFixed(3)} vs bumper ${rOk.toFixed(3)}`);

  // 3. Missing TAILGATE slides uncarried bed crate backward under forward acceleration.
  const ws = new Workshop(w2, [vNoBumper.id], { scrap: 0 }, () => 0, 3);
  w2.workshop = ws;
  vNoBumper.s[T.LOST] = PartBit.TAILGATE;
  vNoBumper.s[T.VZ] = 8; vNoBumper.s[T.GAS] = 1;
  const cr = ws.drop(packUp(Up.PARTS, 1), vNoBumper.s[T.X], vNoBumper.s[T.Z] - 1.8 * TRUCK_SCALE);
  const z0 = cr.z;
  for (let t = 0; t < 20; t++) { vNoBumper.s[T.VZ] = 8; vNoBumper.s[T.GAS] = 1; ws.tick(); }
  assert.ok(cr.z < z0 - 0.5, `bed crate slid out from ${z0.toFixed(2)} to ${cr.z.toFixed(2)}`);
});

test('Bonnet-up repairs prop bonnet (T.BONNET=2), block frontal shots and zombie attacks, upgrades lower fault rate, and seated X obeys fault->module->exit order', () => {
  const flat = { brushes: [box('concrete', 0, -1, 0, 200, 2, 200)], anchors: [], spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] };
  const w = new World(flat);
  w.mechanics = new Mechanics(w, 3);
  w.horde = new Horde(w, 3);
  const v = w.fleet.add(0, 0, 10, 0);
  const mech = w.add(0, { x: 0.7 * TRUCK_SCALE, y: 0, z: 10 + 1.5 * TRUCK_SCALE, yaw: 0 });
  v.s[T.ENGINE] = 0.5;
  assert.ok(w.mechanics.start(mech, v, 'repair', 0, w.tick));
  assert.equal(v.s[T.BONNET], 2, 'bonnet props open on engine repair');

  // Frontal bullet aimed over the engine bay is stopped by BONNET_BOX while T.BONNET === 2.
  const shooter = w.add(2, { x: 0, y: 0, z: 22, yaw: Math.PI });
  const tOpen = w.fleet.struck(shooter, 0, 1.5, 22, 0, 0, -15, 0);
  assert.ok(tOpen <= 1, `raised bonnet stops frontal shot (t=${tOpen})`);
  v.s[T.BONNET] = 0;
  const tClosed = w.fleet.struck(shooter, 0, 1.5, 22, 0, 0, -15, 0);
  assert.ok(tClosed > tOpen || tClosed === 9, 'closed bonnet lets high shot over hood pass further');
  v.s[T.BONNET] = 2;

  // Frontal zombie attack on mechanic at engine bay is blocked by raised bonnet.
  const z = w.horde.spawn(mech.s.x, 0, mech.s.z + 1.1, ZKind.RUNNER, Math.PI)!;
  z.timer = 1.0;
  const torsoBefore = mech.integrity[1];
  for (let t = 0; t < 4; t++) w.step();
  assert.equal(mech.integrity[1], torsoBefore, 'raised bonnet blocked frontal zombie swipe');
  assert.equal(z.state, ZState.STAGGER, 'blocked zombie staggered');

  // Ending mechanic job lowers the bonnet back to 0.
  w.mechanics.stop(mech.id);
  w.step();
  assert.equal(v.s[T.BONNET], 0, 'bonnet closes when repair finishes');

  // Reliability upgrades lower fault accrual rate up to 35%; worn parts raise it.
  const vBase = w.fleet.add(15, 0, 10, 0);
  const baseScale = faultRateScale(vBase);
  assert.equal(baseScale, 1);
  vBase.kit[Mount.BED_FL] = packUp(Up.RADIATOR, 3);
  vBase.kit[Mount.UNDER] = packUp(Up.CLUTCH, 2);
  vBase.kit[Mount.BED_FR] = packUp(Up.BENCH, 2);
  assert.ok(faultRateScale(vBase) <= 0.7 && faultRateScale(vBase) >= 0.64, `upgraded scale ${faultRateScale(vBase).toFixed(2)}`);
  vBase.kit.fill(0);
  vBase.s[T.ENGINE] = 0.8; vBase.s[T.RADIATOR] = 0.8;
  assert.ok(faultRateScale(vBase) > 1.1, `worn scale ${faultRateScale(vBase).toFixed(2)}`);

  // Seated X priority: active fault (including ELECTRICS under-dash) -> module job -> exit.
  const pass = w.add(0, { x: 2, y: 0, z: 10, yaw: 0 });
  w.fleet.enter(pass, v, Seat.PASSENGER);
  w.fleet.moduleOffer = () => useOf(Use.MEND, 20);
  v.s[T.FAULT] = Fault.ELECTRICS; v.s[T.WARN] = 0; v.s[T.LEFT] = FAULT_SECS[Fault.ELECTRICS];
  assert.equal(w.fleet.choices(pass) & 0x7fff, useOf(Use.MEND, THUMP), 'fault job beats module and exit');
  v.s[T.FAULT] = 0; v.s[T.LEFT] = 0;
  assert.equal(w.fleet.choices(pass) & 0x7fff, useOf(Use.MEND, 20), 'module job beats exit');
  w.fleet.moduleOffer = null;
  assert.equal(w.fleet.choices(pass) & 0x7fff, useOf(Use.SEAT, 0), 'exit when no fault or module job');
});

test('every truck has one habit for the run: it comes up most, but not twice in a row', () => {
  const habits = new Set<number>();
  for (let seed = 1; seed <= 8; seed++) {
    const { w, v } = crewed(), f = new Faults(w, seed); w.difficulty = 'hard'; habits.add(f.habit);
    assert.equal(new Faults(w, seed).habit, f.habit); assert.ok(f.habit >= Fault.BACKFIRE && f.habit <= Fault.WOBBLE);
    const n = new Array<number>(15).fill(0); let was = 0, last = 0; v.s[T.VZ] = 20;
    for (let t = 1; t <= 60 * 5000; t++) {
      w.tick = t; f.tick(v, 1, false, false); const k = v.s[T.FAULT];
      if (k && !was) { assert.notEqual(k, last); n[k]++; last = k; v.s[T.WARN] = 0; } else if (k) v.s[T.FAULT] = v.s[T.LEFT] = 0;
      for (const p of [T.ENGINE, T.RADIATOR, T.SUMP, T.WEAR]) v.s[p] = 0; was = v.s[T.FAULT];
    }
    assert.ok(n[f.habit] >= Math.max(...n) * 0.8, `seed ${seed}, habit ${f.habit}: ${n}`);
  }
  assert.ok(habits.size >= 4, `${habits.size}`);
});
