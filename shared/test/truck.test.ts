import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collider, box, type Brush } from '../collide.ts';
import { Land } from '../land.ts';
import { Stream } from '../stream.ts';
import { Gear, T, TRUCK, TW, W0, WN, axesOf, newAxes, newDrive, newTruck, rpmOf, speedOf, stepTruck, type Drive, type TruckEnv, type TruckState } from '../truck.ts';

const say = (s: string): void => { if (process.env.SHOW) console.log(s); };
interface Hit { x: number; y: number; z: number; energy: number }
const place = (...b: Brush[]): TruckEnv & { hits: Hit[] } => { const hits: Hit[] = []; return { col: new Collider([box('concrete', 0, -1, 0, 3000, 2, 3000), ...b]), wet: 1, hits, crash: (_s, x, y, z, _nx, _ny, _nz, energy) => { hits.push({ x, y, z, energy }); } }; };
const run = (env: TruckEnv, s: TruckState, secs: number, f: (d: Drive, s: TruckState, t: number) => void, d = newDrive()): TruckState => { d.gear = s[T.GEAR]; for (let k = 0; k < secs * 60; k++) { f(d, s, k / 60); stepTruck(s, d, env); } return s; };
/** Rolling along at a speed in a gear. */
const rolling = (v: number, gear: number): TruckState => { const s = newTruck(); s[T.VZ] = v; s[T.GEAR] = gear; s[T.REV] = (v / TRUCK.radius) * TRUCK.ratio[gear]; for (let i = 0; i < 4; i++) s[W0 + i * WN + TW.SPIN] = v / TRUCK.radius; return s; };
const shifts = (d: Drive, s: TruckState): void => { if (d.gear < Gear.FIRST) d.gear = Gear.FIRST; if (s[T.SHIFT] === 0 && rpmOf(s) > 4700 && d.gear < Gear.TOP) d.gear++; };
const A = newAxes();

test('numbers of a real pickup: 0 to 60, top speed, braking, turning circle, lean', () => {
  const env = place(), s = newTruck();
  let t60 = 0;
  run(env, s, 40, (d, s, t) => { d.gas = 1; shifts(d, s); if (!t60 && speedOf(s) > 60 / 3.6) t60 = t; });
  const top = speedOf(s) * 3.6;
  const b = rolling(27.8, Gear.TOP), z0 = b[T.Z];
  run(env, b, 6, (d) => { d.brake = 1; });
  const stop = b[T.Z] - z0;
  const c = newTruck();
  let lo = Infinity, hi = -Infinity;
  run(env, c, 40, (d, s, t) => { d.gear = Gear.FIRST; d.gas = speedOf(s) < 3 ? 0.5 : 0; d.steer = 1; if (t > 10) { lo = Math.min(lo, s[T.X]); hi = Math.max(hi, s[T.X]); } });
  const l = rolling(16.7, 4);
  let lean = 0;
  run(env, l, 4, (d) => { d.gas = 0.5; d.steer = 1; lean = Math.max(lean, Math.abs(Math.asin(axesOf(l, A)[1])) * 57.3); });
  say(`0-60 ${t60.toFixed(1)} s, top ${top.toFixed(0)}, stop from 100 ${stop.toFixed(1)} m, circle ${(hi - lo).toFixed(1)} m, lean ${lean.toFixed(1)}`);
  assert.ok(t60 > 7 && t60 < 11 && top > 94 && top < 101 && stop > 30 && stop < 55 && hi - lo > 8 && hi - lo < 14 && lean > 2 && lean < 7.5, `0-60=${t60.toFixed(1)} top=${top.toFixed(0)} stop=${stop.toFixed(1)} circle=${(hi - lo).toFixed(1)} lean=${lean.toFixed(1)}`);
});

test('parked on a slope it neither creeps nor shakes', () => {
  for (const [pitch, yaw] of [[0.2, 0], [-0.25, 0], [0.18, Math.PI / 2]]) {
    const env: TruckEnv = { col: new Collider([box('concrete', 0, 0, 0, 400, 2, 400, { pitch })]), wet: 1, crash() {} }, s = newTruck(0, 1.1, 0, yaw);
    run(env, s, 4, (d) => { d.hand = 1; d.brake = 1; });
    const x = s[T.X], z = s[T.Z];
    let shake = 0;
    run(env, s, 20, (d) => { d.hand = 1; d.brake = 1; shake = Math.max(shake, Math.hypot(s[T.VX], s[T.VY], s[T.VZ])); });
    say(`slope ${pitch}: moved ${Math.hypot(s[T.X] - x, s[T.Z] - z).toExponential(1)} m, fastest ${shake.toExponential(1)}`);
    assert.ok(Math.hypot(s[T.X] - x, s[T.Z] - z) < 0.01 && shake < 0.01);
  }
});

test('gears: too high too early stalls it, holding the pedal starts it, too low too fast hurts, hard shifts wear the clutch', () => {
  const env = place(), s = rolling(4, Gear.FIRST);
  run(env, s, 6, (d) => { d.gear = 5; d.gas = 1; });
  const stalled = s[T.STALL] === 1 || s[T.CRANK] > 0;
  const lug = rolling(1.4, Gear.FIRST);
  let died = false;
  run(env, lug, 4, (d) => { d.gear = Gear.TOP; d.gas = 1; died ||= lug[T.STALL] === 1; });
  assert.ok(died, `fifth gear at walking pace: ${rpmOf(s).toFixed(0)} ${stalled}`);
  let took = 0;
  const cold = newTruck(); cold[T.STALL] = 1; cold[T.REV] = 0;
  run(env, cold, 5, (d, s, t) => { d.gas = 1; if (!s[T.STALL] && !took) took = t; });
  const hurt = newTruck(); hurt[T.STALL] = 1; hurt[T.REV] = 0; hurt[T.ENGINE] = 0.7;
  let slow = 0;
  run(env, hurt, 5, (d, s, t) => { d.gas = 1; if (!s[T.STALL] && !slow) slow = t; });
  assert.ok(took > 0.5 && took < 1.2 && slow > took + 1, `${took} ${slow}`);
  const fast = rolling(27, Gear.TOP);
  let most = 0;
  run(env, fast, 2, (d) => { d.gear = Gear.FIRST; most = Math.max(most, rpmOf(fast)); });
  assert.ok(most > 6600 && fast[T.ENGINE] > 0.02 && fast[T.WEAR] > 0.004 && fast[T.ENGINE] < 0.65, `rpm ${most}, engine ${fast[T.ENGINE]}, clutch ${fast[T.WEAR]}`);
  const worn = newTruck(), fresh = newTruck(); worn[T.WEAR] = 0.95;
  for (const q of [worn, fresh]) run(env, q, 5, (d, s) => { d.gas = 1; shifts(d, s); });
  assert.ok(speedOf(worn) < speedOf(fresh) * 0.85, `${speedOf(worn)} ${speedOf(fresh)}`);
  say(`clutch after one bad downshift ${fast[T.WEAR].toFixed(3)}, engine ${fast[T.ENGINE].toFixed(3)}, rpm ${most.toFixed(0)}`);
});

test('backwards: through neutral, or by holding the brake; never while rolling ahead', () => {
  const env = place(), s = newTruck();
  run(env, s, 3, (d) => { d.gear = Gear.R; d.gas = 1; });
  assert.ok(speedOf(s) < -3);
  const h = newTruck();
  run(env, h, 3, (d) => { d.gear = Gear.BACK; d.brake = 1; });
  assert.ok(speedOf(h) < -3);
  const f = rolling(15, 3);
  run(env, f, 0.5, (d) => { d.gear = Gear.R; });
  assert.equal(f[T.GEAR], 3);
});

test('off a ramp: it flies, lands on its wheels, bounces and settles without breaking up', () => {
  const env = place(box('concrete', 0, 0.42, 40, 6, 0.3, 12, { pitch: -0.12 })), s = rolling(20, 4);
  let high = 0, down = 0, air = 0;
  run(env, s, 8, (d) => { d.gas = 0.3; high = Math.max(high, s[T.Y]); down = Math.max(down, ...[0, 1, 2, 3].map((i) => s[W0 + i * WN])); if ([0, 1, 2, 3].every((i) => s[W0 + i * WN] < 0.004)) air++; });
  say(`ramp: up to ${high.toFixed(2)} m, in the air ${air} ticks, springs pressed to ${down.toFixed(3)}`);
  assert.ok(air > 12 && down > 0.22 && axesOf(s, A)[4] > 0.99 && Math.abs(s[T.Y] - (TRUCK.stand - 0.026)) < 0.04 && Math.abs(s[T.X]) < 1);
});

test('walls stop it; glancing blows turn it; the harder the hit the more goes into metal', () => {
  const e: number[] = [];
  for (const v of [5, 15, 30]) {
    const env = place(box('concrete', 0, 2, 40, 30, 4, 0.3)), s = rolling(v, 3);
    run(env, s, 9, (d) => { d.gear = Gear.N; });
    assert.ok(s[T.Z] < 40 - 1.9 && s[T.Z] > 15, `through the wall: ${s[T.Z]}`);
    e.push(Math.max(...env.hits.map((h) => h.energy)));
  }
  assert.ok(e[0] < e[1] && e[1] < e[2], e.join());
  const env = place(box('concrete', 4, 2, 60, 0.4, 4, 90, { yaw: 0.2 })), s = rolling(18, 4);
  run(env, s, 5, (d) => { d.gas = 0.2; });
  say(`wall energies ${e.map((v) => Math.round(v / 1000)).join()} kJ; glancing: at ${s[T.X].toFixed(1)},${s[T.Z].toFixed(1)} up ${axesOf(s, A)[4].toFixed(2)}`);
  assert.ok(axesOf(s, A)[4] > 0.8 && s[T.Z] > 50);
  const pole = place(box('metal', 0.1, 1.5, 30, 0.2, 3, 0.2)), p = rolling(15, 3);
  run(pole, p, 4, (d) => { d.gear = Gear.N; });
  assert.ok(p[T.Z] < 29, `past the pole: ${p[T.Z]}`);
});

test('handbrake throws the tail out; on flat ground it does not roll over, and on its side it stays down', () => {
  const env = place(), s = rolling(17, 3);
  let slide = 0, up = 1;
  run(env, s, 4, (d, _s, t) => { d.steer = 1; d.hand = t > 0.4 && t < 1.6 ? 1 : 0; axesOf(s, A); if (Math.hypot(s[T.VX], s[T.VZ]) > 4) slide = Math.max(slide, Math.abs(Math.atan2(s[T.VX] * A[0] + s[T.VZ] * A[2], s[T.VX] * A[6] + s[T.VZ] * A[8]))); up = Math.min(up, A[4]); });
  say(`handbrake: ${(slide * 57.3).toFixed(0)} degrees of slide, least upright ${up.toFixed(2)}`);
  assert.ok(slide > 0.35 && slide < 1.9 && up > 0.95);
  for (const v of [15, 25, 33]) for (const w of [1, -1]) { const q = rolling(v, 5); let low = 1; run(env, q, 5, (d, _s, t) => { d.steer = Math.sin(t * 3) * w; d.gas = 0.6; low = Math.min(low, axesOf(q, A)[4]); }); assert.ok(low > 0.9, `rolled at ${v}: ${low}`); }
  const side = newTruck(0, 0.6, 0); side[T.QX] = 0; side[T.QY] = 0; side[T.QZ] = Math.SQRT1_2; side[T.QW] = Math.SQRT1_2;
  run(env, side, 8, () => {});
  assert.ok(Math.hypot(side[T.VX], side[T.VY], side[T.VZ]) < 0.05 && side[T.Y] > 0.3, `${side[T.Y]}`);
});

test('ten minutes down the real road at speed: stays on its wheels, the same on replay, and costs little', () => {
  const go = (): { s: TruckState; far: number; worst: number; us: number } => {
    const land = new Land(), st = new Stream(31, land), env: TruckEnv = { col: land, wet: 1, crash() {} }, s = newTruck(0, 0.2, 10), d = newDrive();
    st.step(10, 10);
    let worst = 1, us = 0;
    for (let k = 0; k < 36_000; k++) {
      const x = s[T.X], z = s[T.Z], v = Math.hypot(s[T.VX], s[T.VZ]), look = 8 + v * 0.9, tx = st.road.x(z + look) - x;
      st.step(z, z);
      axesOf(s, A);
      const off = Math.atan2(tx, look) - Math.atan2(A[6], A[8]);
      d.steer = Math.max(-1, Math.min(1, off * 3)); d.gas = v < 24 ? 1 : 0.1; d.brake = v > 27 ? 0.4 : 0;
      if (d.gear < Gear.FIRST) d.gear = Gear.FIRST;
      if (s[T.SHIFT] === 0) { if (rpmOf(s) > 4700 && d.gear < Gear.TOP) d.gear++; else if (rpmOf(s) < 1800 && d.gear > Gear.FIRST) d.gear--; }
      const t0 = performance.now(); stepTruck(s, d, env); us += performance.now() - t0;
      worst = Math.min(worst, axesOf(s, A)[4]);
      assert.ok(Number.isFinite(s[T.X]) && s[T.Y] > land.height(s[T.X], s[T.Z]), `under the ground at ${z}`);
      if (Math.abs(s[T.X] - st.road.x(s[T.Z])) > 60) assert.fail(`left the road at ${z}`);
    }
    return { s, far: s[T.Z], worst, us: (us / 36_000) * 1000 };
  };
  const a = go(), b = go();
  assert.deepEqual(a.s, b.s);
  say(`road: ${(a.far / 1000).toFixed(1)} km in 10 min, least upright ${a.worst.toFixed(2)}, ${b.us.toFixed(1)} us a tick, fuel ${a.s[T.FUEL].toFixed(2)}, ${a.s[T.TEMP].toFixed(0)} degrees, clutch ${a.s[T.WEAR].toFixed(2)}`);
  assert.ok(a.far > 10_000 && a.worst > 0.85 && b.us < 100);
});
