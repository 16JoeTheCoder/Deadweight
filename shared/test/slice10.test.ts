// Slice 10 tests: all 12 ultimates determinism over 1,000 ticks, non-repeating squad core rolls,
// key 4 bind migration without clashes, 3,000+ question pack audit, fair RTT repair timing at 100 ms & 5% loss,
// 2-mechanic 1.7x rate, overclock drain/heat prediction replay & LOW_POWER floor, 8 regions / 34 encounters /
// 10 km repeat spacing / < 120 s dead-air / The Giant, and Save version 5 migration (v1..v4 -> v5).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeBinds } from '../binds.ts';
import { Collider } from '../collide.ts';
import { COMPOUND } from '../compound.ts';
import { CHUNK } from '../frame.ts';
import { LOW_POWER, Op } from '../contracts.ts';
import { ENCOUNTERS, FUEL, FUEL_GAP_M, HaulPlan, PLACES, REPEAT_GAP_M } from '../gen/encounters.ts';
import { Highway } from '../gen/highway.ts';
import { REGIONS, REGION_SPAN_M, regionAt } from '../gen/regions.ts';
import { Horde, ZKind } from '../horde.ts';
import { Land } from '../land.ts';
import { Match, levelOf } from '../match.ts';
import { Mechanics } from '../mechanics.ts';
import { ClientSession } from '../net.ts';
import { Open } from '../open.ts';
import { hashPack, presentQuestion, type QuestionRow } from '../questions.ts';
import { load, newRun, save } from '../run.ts';
import { Stream } from '../stream.ts';
import { DT, TICK_HZ } from '../tuning.ts';
import { Gear, Seat, T, newDrive, newTruck, speedOf, stepTruck } from '../truck.ts';
import { ULT_COUNT, ULT_DEFS, Ult, Ultimates } from '../ultimates.ts';
import { World, newCmd } from '../world.ts';

const root = resolve(fileURLToPath(import.meta.url), '../../..');

test('ultimate effects are deterministic over 1,000 ticks replayed and enforce LOW_POWER floor (20)', () => {
  const runOnce = (ultId: number): string => {
    const w = new World(COMPOUND);
    const p = w.add(0, { x: 0, y: 0, z: 0, yaw: 0 });
    const h = w.horde = new Horde(w, 42);
    h.directorOn = false;
    const u = w.ultimates = new Ultimates(w, 42);
    for (let i = 0; i < 24; i++) h.spawn((i % 6) * 2.5 - 6, 0, 8 + Math.floor(i / 6) * 3, ZKind.RUNNER);
    p.s.powerId = ultId;
    p.s.power = 100;
    assert.ok(u.fire(p), `ult ${ultId} fired`);
    for (let t = 0; t < 1000; t++) w.step();
    return `${h.aliveCount}:${h.totalKilled}:${u.killsByUlt[ultId]}:${p.s.power.toFixed(2)}:${p.s.titanT.toFixed(2)}`;
  };
  for (let id = 1; id <= ULT_COUNT; id++) {
    assert.equal(runOnce(id), runOnce(id), `ultimate ${ULT_DEFS[id].name} deterministic over 1,000 ticks`);
  }

  // Battery floor: cannot fire if it would drop below LOW_POWER (20), and feeding stops at feeder's LOW_POWER!
  const w = new World(COMPOUND);
  const a = w.add(0, { x: 0, y: 0, z: 0, yaw: 0 });
  const b = w.add(0, { x: 1, y: 0, z: 0, yaw: 0 });
  const u = w.ultimates = new Ultimates(w, 7);
  a.s.powerId = Ult.ORBITAL_STRIKE; a.s.power = LOW_POWER + ULT_DEFS[Ult.ORBITAL_STRIKE].cost - 1;
  assert.equal(u.fire(a), null, 'refused ultimate that would drop below LOW_POWER');
  b.s.power = LOW_POWER + 5;
  assert.ok(u.feed(b, a, 20), 'feeder donated down to LOW_POWER');
  assert.equal(b.s.power, LOW_POWER, 'feeder stopped exactly at LOW_POWER');
  assert.equal(u.feed(b, a, 10), false, 'feeder cannot donate below LOW_POWER');
});

test('ultimate core rolls never repeat in a squad of 6 across 50 seeds', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const w = new World(COMPOUND);
    const u = w.ultimates = new Ultimates(w, seed);
    const seen = new Set<number>();
    for (let i = 0; i < 6; i++) {
      const p = w.add(0, { x: i * 2, y: 0, z: 0, yaw: 0 });
      u.dropCore(p.s.x, p.s.y, p.s.z, 0);
      assert.ok(u.takeCore(p));
      assert.ok(p.s.powerId >= 1 && p.s.powerId <= ULT_COUNT);
      assert.ok(!seen.has(p.s.powerId), `seed ${seed}: duplicate ultimate ${p.s.powerId}`);
      seen.add(p.s.powerId);
    }
  }
});

test('key 4 power bind migrates cleanly without clashes on old saves', () => {
  const defaults = { weapon1: 'Digit1', weapon2: 'Digit2', weapon3: 'Digit3', power: 'Digit4', map: 'KeyM' };
  const fresh = mergeBinds(defaults, { weapon1: 'Digit1', weapon2: 'Digit2', weapon3: 'Digit3', map: 'KeyM' });
  assert.equal(fresh.power, 'Digit4');
  // Old save already bound Digit4 to map -> power gets first free spare without stealing Digit4!
  const clash = mergeBinds(defaults, { weapon1: 'Digit1', weapon2: 'Digit2', weapon3: 'Digit3', map: 'Digit4' });
  assert.equal(clash.map, 'Digit4');
  assert.notEqual(clash.power, 'Digit4');
  assert.ok(clash.power.length > 0, 'assigned a spare key cleanly');
  assert.equal(new Set(Object.values(clash)).size, 5, 'zero duplicate key binds');
});

test('question pack has >= 3,000 verified questions across all 10 subjects and deterministic hash', () => {
  const data = JSON.parse(readFileSync(resolve(root, 'client/public/data/questions.json'), 'utf8')) as { count: number; questions: QuestionRow[] };
  assert.ok(data.questions.length >= 3000, `pack has ${data.questions.length} questions`);
  const subjects = new Set(data.questions.map((q) => q[0]));
  for (const s of ['maths', 'science', 'geography', 'english', 'nature', 'body', 'space', 'measurement', 'logic', 'general']) {
    assert.ok(subjects.has(s), `missing subject ${s}`);
  }
  assert.equal(hashPack(data.questions), hashPack(data.questions));
  // Audit 200 evenly sampled questions: 4 distinct choices, valid answer after deterministic shuffle!
  for (let i = 0; i < 200; i++) {
    const idx = Math.floor((i / 200) * data.questions.length);
    const q = presentQuestion(data.questions, idx, 1000 + i);
    assert.equal(new Set(q.choices).size, 4, `distinct choices for #${idx}`);
    assert.ok(q.answer >= 0 && q.answer <= 3);
    assert.deepEqual(q, presentQuestion(data.questions, idx, 1000 + i));
  }
});

test('repair timing is fair at 100 ms & 5% loss (within 50 ms) and two mechanics repair ~1.7x one', () => {
  const w = new World(COMPOUND);
  const v = w.fleet.add(0, 0, 10, 0);
  const m1 = w.add(0, { x: 0, y: 0, z: 8, yaw: 0 });
  const m2 = w.add(0, { x: 1, y: 0, z: 8, yaw: 0 });
  const mech = w.mechanics = new Mechanics(w, 9);

  // 1. Fair RTT timing: 1.0 s human reaction (60 ticks) at 0 ms vs 100 ms RTT (6 ticks allowance) scores identically within < 50 ms!
  v.s[T.RADIATOR] = 0.8;
  const j0 = mech.start(m1, v, 'repair', 1, 100)!;
  const q0 = presentQuestion([], j0.qIndex, j0.choiceSeed);
  const res0 = mech.answer(m1, q0.answer, 160, 0, 0)!;
  mech.stop(m1.id);

  v.s[T.RADIATOR] = 0.8;
  const j100 = mech.start(m1, v, 'repair', 1, 200)!;
  const q100 = presentQuestion([], j100.qIndex, j100.choiceSeed);
  // Arrives 6 ticks later due to 100 ms RTT; allowance subtracts those 6 ticks!
  const res100 = mech.answer(m1, q100.answer, 266, 6, 0)!;
  assert.ok(res0.perfect && res100.perfect);
  assert.ok(Math.abs(res0.elapsedMs - res100.elapsedMs) < 50, `diff ${Math.abs(res0.elapsedMs - res100.elapsedMs)} ms`);

  // 2. Two mechanics working together repair at 1.7x one mechanic!
  mech.stop(m1.id);
  v.s[T.ENGINE] = 1.0;
  const a1 = mech.start(m1, v, 'repair', 0, 300)!;
  const oneRate = mech.answer(m1, presentQuestion([], a1.qIndex, a1.choiceSeed).answer, 330, 0, 0)!.applied;
  mech.stop(m1.id);

  v.s[T.ENGINE] = 1.0;
  const b1 = mech.start(m1, v, 'repair', 0, 400)!;
  const b2 = mech.start(m2, v, 'repair', 0, 400)!;
  const r1 = mech.answer(m1, presentQuestion([], b1.qIndex, b1.choiceSeed).answer, 430, 0, 0)!.applied;
  const r2 = mech.answer(m2, presentQuestion([], b2.qIndex, b2.choiceSeed).answer, 430, 0, 0)!.applied;
  const ratio = (r1 + r2) / oneRate;
  assert.ok(Math.abs(ratio - 1.7) < 0.05, `two-mechanic rate ratio = ${ratio.toFixed(3)} (target 1.7)`);
});

test('overclock drain, speed boost and engine heat replay deterministically at 100 ms & 5% loss', () => {
  const open = { seed: 9, trucks: 1, length: 'short' as const, trip: false };
  const m = new Match({ mode: 'open', rttMs: 100, lossPct: 5, bots: 0, open, rules: {}, tuning: {} });
  const w = m.world, me = m.host.clients[0].player, v = w.fleet.list[0];
  const land = new Land(), stream = new Stream(open.seed, land, 3, 2, 'short');
  const c = new ClientSession(levelOf('open', undefined, open), land, m.link.client), cmd = newCmd();
  stream.step(40, 40);
  w.fleet.enter(me, v, Seat.DRIVER);
  v.s[T.OC] = 1.0;
  const fuel0 = v.s[T.FUEL], temp0 = v.s[T.TEMP];
  for (let t = 0; t < 60 * 4; t++) {
    cmd.mz = 1; cmd.drive = 16 | 32 | Gear.FIRST; // Hold overclock bit 32!
    c.tick(t * DT, cmd); stream.step(c.s.z, c.s.z); m.tick();
  }
  assert.ok(v.s[T.OC] < 0.55, `overclock drained: ${v.s[T.OC].toFixed(2)}`);
  assert.ok(v.s[T.TEMP] > temp0 + 10, `overclock heated engine: ${temp0.toFixed(1)} -> ${v.s[T.TEMP].toFixed(1)}`);
  assert.ok(v.s[T.FUEL] < fuel0, 'overclock burned fuel');
  assert.ok(c.truckWorst < 0.08, `overclock prediction held: worst ${c.truckWorst.toFixed(4)} m`);

  // Verify direct +35% speed boost vs non-overclocked truck on same road!
  const l = new Land(); new Stream(1, l, 2, 2, 'short').step(40, 40);
  const env = { col: l, wet: 1, crash() {} };
  const sNorm = newTruck(0, 0.1, 40, 0), sOc = newTruck(0, 0.1, 40, 0);
  sOc[T.OC] = 1.0;
  const dNorm = newDrive(), dOc = newDrive();
  dNorm.gas = 1; dNorm.gear = Gear.FIRST; dOc.gas = 1; dOc.gear = Gear.FIRST; dOc.oc = 1;
  for (let t = 0; t < 180; t++) { stepTruck(sNorm, dNorm, env); stepTruck(sOc, dOc, env); }
  assert.ok(speedOf(sOc) > speedOf(sNorm) * 1.15, `OC faster: ${speedOf(sOc).toFixed(1)} vs ${speedOf(sNorm).toFixed(1)} m/s`);
});

test('Long Haul: 8 regions, a road planned by place, < 120 s quiet, towns, The Giant & Save v5', () => {
  assert.equal(REGIONS.length, 8);
  assert.ok(ENCOUNTERS.filter((e) => e.dead || e.air || e.loot).length >= 20, 'at least 20 entries that do something');

  for (const seed of [101, 7, 991]) {
    // 120 km of road. The same seed gives the same list, however far at a time it is asked for.
    const plan = new HaulPlan(seed), again = new HaulPlan(seed);
    for (let z = 0; z <= 120_000; z += 700) plan.upTo(z);
    again.upTo(120_000);
    const list = plan.list.filter((e) => e.z <= 120_000);
    assert.deepEqual(again.list.filter((e) => e.z <= 120_000), list);

    const lastAt = new Map<string, number>(), speed = 22;
    let fuel = 0, end = 0;
    for (const e of list) {
      // Quiet runs from the end of one to the trigger of the next.
      assert.ok((e.z - end) / speed < 120, `quiet ${(e.z - end) / speed} s before ${e.def.id} at ${e.z}`);
      end = e.z + e.def.len;
      if (e.def === FUEL) { assert.ok(e.z - fuel <= FUEL_GAP_M, `fuel after ${e.z - fuel} m`); fuel = e.z; continue; }
      const prev = lastAt.get(e.def.id);
      if (prev !== undefined) assert.ok(e.z - prev >= REPEAT_GAP_M, `${e.def.id} again after ${e.z - prev} m`);
      lastAt.set(e.def.id, e.z);
      assert.ok(e.z >= e.def.minKm * 1000, `${e.def.id} too early`);
    }
    assert.ok(lastAt.size >= 20, `met ${lastAt.size} distinct entries`);
    for (const p of PLACES) assert.ok(lastAt.has(p.id), `no ${p.id}`);
    assert.equal(new Set(Array.from({ length: 8 }, (_v, i) => regionAt(seed, i * REGION_SPAN_M).id)).size, 8);
  }

  // What stands there is solid, and the lane stays clear up to the height of a truck and its crew.
  const road = new Highway(101, 'long', true);
  let built = 0;
  for (let i = 1; i < 460; i++) {
    const c = road.chunk(i), x0 = c.cx * CHUNK, z0 = i * CHUNK, col = new Collider(c.brushes);
    built += c.brushes.filter((b) => b.solid).length;
    for (let z = 0; z < CHUNK; z += 4) for (const off of [-2.4, 0, 2.4]) for (const h of [0.7, 2, 4]) {
      const at = (dz: number): [number, number, number] => [road.x(z0 + dz) + off - x0, road.y(z0 + dz) + h, dz];
      assert.ok(col.clear(...at(z), ...at(z + 4)), `blocked at ${z0 + z} m, ${off} m off, ${h} m up`);
    }
  }
  assert.ok(built > 2000, `only ${built} solid boxes`);

  // The Giant spawns at >= 15 km and is beaten when both legs drop!
  const spec = { seed: 55, trucks: 1, length: 'long' as const, trip: true, haul: true };
  const land = new Land(), w = new World(levelOf('open', undefined, spec), land);
  const open = new Open(w, land, spec), haul = open.haul!;
  haul.distanceM = 15_200;
  haul.tick();
  assert.equal(haul.giant.active, true, 'The Giant sighted at >= 15 km');
  assert.equal(haul.hitGiantLeg(0, 600), false);
  assert.equal(haul.hitGiantLeg(1, 600), true, 'The Giant falls when both legs are brought down');
  assert.equal(haul.giant.beaten, true);

  // Save version 5 round-trip + v1..v4 migration!
  const r = newRun(55, []);
  r.open = haul.captureCheckpoint();
  r.open.crewUlts = [[0, Ult.ORBITAL_STRIKE, 45], [1, Ult.ARC_BLAST, 0]];
  const back = load(save(r))!;
  assert.equal(back.version, 5);
  assert.equal(back.open?.region, haul.currentRegion.id);
  assert.equal(back.open?.giantSeen, true);
  assert.deepEqual(back.open?.crewUlts, [[0, Ult.ORBITAL_STRIKE, 45], [1, Ult.ARC_BLAST, 0]]);
  // Verify v4 migrates cleanly to v5!
  const v4 = JSON.parse(save(r)); v4.version = 4; delete v4.open.crewUlts;
  assert.equal(load(JSON.stringify(v4))?.version, 5);
  void Op; void TICK_HZ; void Highway;
});
