import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collider, box, type Material } from '../collide.ts';
import { COMPOUND } from '../compound.ts';
import { Btn, Use, placeOf } from '../contracts.ts';
import { Gear, Seat, T, TRUCK, TW, W0, WN, axesOf, newAxes, newDrive, newTruck, speedOf, stepTruck, type TruckEnv, type TruckState } from '../truck.ts';
import { FAULTS, FAULT_BLOWS, FAULT_SECS, Fault } from '../fault-kinds.ts';
import { Faults, FAULT_EVERY, FAULT_GRACE, canThump, thump } from '../faults.ts';
import { ahead } from '../crew.ts';
import { gearFor } from '../driving.ts';
import { World, newCmd } from '../world.ts';
import { Land } from '../land.ts';
import { levelOf } from '../match.ts';
import { Open } from '../open.ts';
import { THUMP } from '../workshop.ts';

const field = (mat: Material = 'concrete'): TruckEnv => ({ col: new Collider([box(mat, 0, -1, 0, 4000, 2, 4000)]), wet: 1, crash() {} }) as never;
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
