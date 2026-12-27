// Slice 19, Stage 4: the first drive: one tip at a time, each once, only for what the truck has, and an end to it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FirstDrive, LEG, type Drive1 } from '../first-drive.ts';

const base = (): Drive1 => ({ at: 0, dead: true, seat: 0, speed: 0, gear: 1, autoGears: false, wheel: false, flares: 4, night: false, lights: false, lit: false, thumper: false, warn: false, fault: false, bonnet: false, towed: false, block: -1 });
/** Drives `metres` at 20 m/s and tells what was said, in order. */
function drive(f: FirstDrive, d: Drive1, to: number, each: (d: Drive1, tip: string) => void = () => {}): string[] {
  const said: string[] = []; let last = '';
  d.speed = 20;
  while (d.at < to) { d.at += 2; const t = f.step(d, 0.1)?.id ?? ''; if (t && t !== last) said.push(t); last = t; each(d, t); }
  return said;
}

test('a driver alone hears of gears, the wheel, flares and the rope, each once, and then no more', () => {
  const f = new FirstDrive(), said = drive(f, base(), 9000);
  assert.deepEqual(said, ['gears', 'wheel', 'flare', 'tow']); assert.ok(f.over);
});
test('only what the truck has, and nothing about gears that change themselves', () => {
  const d = base(); d.lights = d.night = d.thumper = d.autoGears = true;
  assert.deepEqual(drive(new FirstDrive(), d, 9000), ['wheel', 'flare', 'lightSeat', 'tow', 'thumper']);
});
test('doing it ends the tip; trouble comes first, and the one it cut off comes back', () => {
  const f = new FirstDrive(), d = base(), heard: string[] = []; let warned = 0;
  drive(f, d, 3000, (q, tip) => {
    if (tip && heard.at(-1) !== tip) heard.push(tip);
    if (tip === 'gears') { q.gear = 3; }
    if (tip === 'flare' && !warned) { warned = 1; q.warn = q.fault = true; }
    if (tip === 'warn' && ++warned > 40) q.warn = false;
    if (tip === 'fault' && ++warned > 90) q.fault = false;
  });
  assert.deepEqual(heard, ['gears', 'wheel', 'flare', 'warn', 'fault', 'flare', 'tow']);
});
test('a closed road is told of even after the leg; joining half-way tells nothing', () => {
  const f = new FirstDrive(), d = base(); drive(f, d, LEG.end + 500);
  assert.ok(!f.over); d.block = 300; assert.equal(f.step(d, 0.1)?.id, 'block'); d.block = -1; for (let i = 0; i < 50; i++) f.step(d, 0.1);
  assert.ok(f.over);
  const g = new FirstDrive(), e = base(); e.at = 5000; assert.equal(g.step(e, 0.1), null); assert.ok(g.over);
});
