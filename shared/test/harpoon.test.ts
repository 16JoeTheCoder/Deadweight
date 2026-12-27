// The line (rope.ts) and the harpoon that uses it: it breaks where it should, never spikes the driver, and the bots get on with it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collider, box } from '../collide.ts';
import { CHUNK } from '../frame.ts';
import { LINES, TOW, feel, haul, newLine, newLines, tie, type Body, type LineSpec } from '../rope.ts';
import { Gear, RING, T, axesOf, newAxes, newDrive, newTruck, onTruck, speedOf, stepTruck, truckSpeed, type TruckEnv } from '../truck.ts';
import { DT } from '../tuning.ts';

const env: TruckEnv = { col: new Collider([box('concrete', 0, -0.5, 0, 4000, 1, 4000)]), wet: 1, crash() {} };
const SPEC: LineSpec = { spring: 24_000, damp: 1800, give: 20_000, breaks: 45_000, reel: 6, wind: 45, longest: 32 };
/** A truck driven ahead with something on its line for so many seconds; `each` sees every tick. */
function tow(secs: number, mass: number, rub: number, o: { gear?: number; gas?: number; v?: number; side?: number; shift?: number; each?: (s: Float32Array, b: Body, len: number, live: boolean) => void } = {}) {
  const s = newTruck(0, 0.05, 0), a = newAxes(), d = newDrive(), b: Body = { x: o.side ?? 3, y: 0.5, z: -12, vx: 0, vy: 0, vz: 0 }, lines = newLines(), l = lines[0];
  s[T.VZ] = o.v ?? 10; s[T.GEAR] = d.gear = o.gear ?? Gear.FIRST + 1; d.gas = o.gas ?? 0.6;
  tie(l, SPEC, s, axesOf(s, a), RING.x, RING.y, RING.z, b, 7);
  for (let t = 0; t < secs * 60; t++) {
    if (o.shift && t === 60) { s[T.X] += o.shift; b.x += o.shift; }
    stepTruck(s, d, env); axesOf(s, a);
    if (l.live) haul(l, s, a, b, mass);
    const v = Math.hypot(b.vx, b.vz), slow = v > 0 ? Math.max(0, 1 - (rub * 9.8 * DT) / v) : 0;
    b.vx *= slow; b.vz *= slow; b.vy = 0; b.x += b.vx * DT; b.z += b.vz * DT;
    feel(s, lines);
    o.each?.(s, b, l.len, l.live);
  }
  return { s, b, l };
}

test('the same line twice comes out the same, and a moved origin changes nothing', () => {
  const one = tow(8, 400, 0.4), two = tow(8, 400, 0.4), far = tow(8, 400, 0.4, { shift: CHUNK });
  assert.deepEqual(one.b, two.b); assert.deepEqual([...one.s], [...two.s]);
  assert.ok(Math.abs(far.b.x - CHUNK - one.b.x) < 0.02 && Math.abs(far.b.z - one.b.z) < 0.02, `${far.b.x - CHUNK - one.b.x}, ${far.b.z - one.b.z}`);
  // It has been wound in and follows.
  assert.ok(Math.abs(one.l.len - 7) < 0.3 && one.b.vz > 3, `len ${one.l.len}, body at ${one.b.vz}`);
});
test('the drum slips under a hard pull, and with all of the line out it snaps instead of stretching', () => {
  let longest = 0, snapped = false;
  const most = SPEC.longest + SPEC.breaks / SPEC.spring;
  tow(6, Infinity, 0, { gas: 1, v: 25, each: (s, b, _len, live) => { if (live) longest = Math.max(longest, Math.hypot(s[T.X] - b.x, s[T.Z] - b.z)); else snapped = true; } });
  assert.ok(snapped, 'never snapped'); assert.ok(longest > SPEC.longest - 1 && longest < most + 3.5, `${longest} m of ${most}`);
  assert.equal(tow(3, 75, 0.4, { gas: 1, v: 30 }).l.live, true, 'a light one is simply snatched along');
});
test('the truck feels it slowly, turns and leans from it, and is never made faster', () => {
  const s = newTruck(0, 0.05, 0), a = newAxes(), d = newDrive(), lines = newLines(), l = lines[0];
  s[T.VZ] = 15; d.gear = s[T.GEAR] = Gear.N;
  const b: Body = { x: 25, y: 0.5, z: 25, vx: 0, vy: 0, vz: 0 };
  tie(l, { ...SPEC, longest: 5, breaks: 1e9 }, s, axesOf(s, a), RING.x, RING.y, RING.z, b, 5);
  let was = 0, lean = 0, speed = truckSpeed(s), full = 0;
  for (let t = 0; t < 90; t++) {
    // The thing keeps ahead and to the right, as a giant would.
    b.x = s[T.X] + 25; b.z = s[T.Z] + 25;
    haul(l, s, axesOf(s, a), b, Infinity); feel(s, lines);
    const f = Math.hypot(s[T.TOWX], s[T.TOWZ]);
    assert.ok(Math.abs(f - was) <= (TOW.most / TOW.rise) * DT + 0.01); was = f; if (f < TOW.most * 0.99) full = t;
    stepTruck(s, d, env); lean = Math.max(lean, Math.abs(axesOf(s, a)[1]));
    // The spinning wheels give back a little of what a slide took; the line itself never adds.
    assert.ok(truckSpeed(s) < speed + 0.25 && truckSpeed(s) <= 15, `faster: ${speed} to ${truckSpeed(s)}`); speed = Math.min(speed, truckSpeed(s));
  }
  assert.ok(full >= TOW.rise * 60 - 2, `full after ${full} ticks`);
  assert.ok(lean > 0.02 && Math.abs(Math.atan2(a[6], a[8])) > 0.1, `lean ${lean}, yaw ${Math.atan2(a[6], a[8])}`);
  l.live = false; for (let t = 0; t < 40; t++) feel(s, lines);
  assert.equal(s[T.TOWX] + s[T.TOWZ], 0); assert.equal(lines.length, LINES);
});
test('a heavy one holds the truck back', () => {
  const free = tow(14, 75, 0.3, { gas: 1, v: 14, gear: Gear.FIRST + 2 }), heavy = tow(14, 2200, 0.35, { gas: 1, v: 14, gear: Gear.FIRST + 2 });
  assert.ok(speedOf(heavy.s) < speedOf(free.s) - 2 && speedOf(heavy.s) > 3, `${speedOf(heavy.s)} against ${speedOf(free.s)}`);
});
void onTruck; void newLine;
