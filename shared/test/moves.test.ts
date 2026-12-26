import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Btn, LimbBit, Move, ROGUES, Rope } from '../contracts.ts';
import { box, type Brush } from '../collide.ts';
import { COMPOUND } from '../compound.ts';
import { World, newCmd, Brains, type Player } from '../world.ts';

const FLOOR = box('sand', 0, -0.5, 0, 200, 1, 200);
const make = (brushes: Brush[], x = 0, y = 0, z = 0, yaw = 0, anchors: [number, number, number][] = []) => {
  const w = new World({ brushes: [FLOOR, ...brushes], anchors, spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] });
  const p = w.add(0, { x, y, z, yaw });
  return { w, p, c: Object.assign(newCmd(), { yaw }) };
};
/** Largest change of velocity in one tick, ignoring jumps: a snap shows up here. */
const run = (w: World, p: Player, c: ReturnType<typeof newCmd>, ticks: number, each?: (i: number) => void) => {
  let snap = 0;
  for (let i = 0; i < ticks; i++) {
    const { vx, vz, x, y, z } = p.s, jumped = p.s.sinceJump;
    each?.(i);
    w.stepPlayer(p, c, 0);
    w.step();
    if (p.s.sinceJump >= jumped) snap = Math.max(snap, Math.hypot(p.s.vx - vx, p.s.vz - vz));
    assert.ok(Math.hypot(p.s.x - x, p.s.y - y, p.s.z - z) < 0.7, `teleported at ${i}`);
    assert.ok(Number.isFinite(p.s.x + p.s.y + p.s.z), 'NaN');
  }
  return snap;
};
const jumpOnto = (w: World, p: Player, c: ReturnType<typeof newCmd>) => {
  Object.assign(c, { mz: 1, buttons: Btn.SPRINT });
  run(w, p, c, 25);
  c.buttons |= Btn.JUMP;
  run(w, p, c, 2);
  c.buttons &= ~Btn.JUMP;
};

test('wall-run holds speed and never snaps', () => {
  const { w, p, c } = make([box('mud', 1.3, 4, 10, 1, 8, 40)], 0, 0, -8, 0.12);
  jumpOnto(w, p, c);
  let ticks = 0;
  const snap = run(w, p, c, 80, () => { ticks += Number(p.s.move === Move.WALLRUN); });
  assert.ok(ticks > 40, `ran ${ticks} ticks`);
  assert.ok(snap < 3.2, `snap ${snap}`);
});

test('wall-run flows around an outer corner', () => {
  // Wall face x = 0.8, ending at z = 6; the next face looks along +z.
  const { w, p, c } = make([box('mud', 5.8, 4, -4, 10, 8, 20)], 0, 0, -6, 0.12);
  jumpOnto(w, p, c);
  let around = false;
  run(w, p, c, 100, () => { if (p.s.move === Move.WALLRUN && p.s.wnz > 0.95 && p.s.x > 1.5) around = true; });
  assert.ok(around, `ended at ${p.s.x.toFixed(1)} ${p.s.z.toFixed(1)} normal ${p.s.wnx.toFixed(2)} ${p.s.wnz.toFixed(2)}`);
});

test('wall-run flows around an inner corner', () => {
  const { w, p, c } = make([box('mud', 1.3, 4, 0, 1, 8, 30), box('mud', -5, 4, 6.5, 14, 8, 1)], 0, 0, -6, 0.1);
  jumpOnto(w, p, c);
  let around = false;
  run(w, p, c, 80, () => { if (p.s.move === Move.WALLRUN && p.s.wnz < -0.95 && p.s.x < -1) around = true; });
  assert.ok(around, `ended at ${p.s.x.toFixed(1)} ${p.s.z.toFixed(1)}`);
});

test('wall-jumps chain between parallel walls', () => {
  const { w, p, c } = make([box('mud', 2.5, 5, 10, 1, 10, 60), box('mud', -2.5, 5, 10, 1, 10, 60)], 1.2, 0, -14, 0.05);
  jumpOnto(w, p, c);
  let jumps = 0, sides = '';
  run(w, p, c, 150, (i) => {
    const on = p.s.move === Move.WALLRUN && p.s.wtime > 0.2;
    c.buttons = Btn.SPRINT | (on && i % 2 ? Btn.JUMP : 0);
    if (on && i % 2) { jumps++; sides += p.s.wnx > 0 ? 'L' : 'R'; }
  });
  assert.ok(jumps >= 3 && /RLR/.test(sides), sides);
  assert.ok(p.s.y > 1, `height ${p.s.y}`);
});

test('mantles onto ledges at several heights', () => {
  for (const h of [1.4, 2, 2.6, 3]) {
    const { w, p, c } = make([box('concrete', 0, h / 2, 6, 6, h, 6)], 0, 0, 0, 0);
    c.mz = 1;
    run(w, p, c, 90, (i) => { c.buttons = i > 20 && i < 24 ? Btn.JUMP : 0; if (p.s.z > 3.6) c.mz = 0; });
    assert.ok(p.s.y > h - 0.05 && p.s.grounded, `ledge ${h}: y ${p.s.y.toFixed(2)} z ${p.s.z.toFixed(2)}`);
  }
});

test('grapple pulls to an anchor, keeps momentum, and needs an arm', () => {
  const { w, p, c } = make([box('metal', 0, 9.5, 24, 1, 1, 1)], 0, 0, 0, 0, [[0, 9, 23.5]]);
  c.pitch = -0.3; c.mz = 1;
  c.buttons = Btn.GRAPPLE;
  let top = 0, path = '';
  run(w, p, c, 110, (i) => { top = Math.max(top, Math.hypot(p.s.vx, p.s.vy, p.s.vz)); if (i % 5 === 0) path += `${p.s.y.toFixed(1)}/${p.s.z.toFixed(1)} `; });
  assert.equal(p.s.rope, Rope.ATTACHED);
  assert.ok(top > 11 && p.s.y > 2, `top ${top} path ${path}`);
  const v = Math.hypot(p.s.vx, p.s.vz);
  c.buttons = 0;
  run(w, p, c, 3);
  assert.equal(p.s.rope, Rope.IDLE);
  assert.ok(Math.hypot(p.s.vx, p.s.vz) > v * 0.9);
  w.respawn(p);
  w.sever(p, LimbBit.ARM_L);
  w.sever(p, LimbBit.ARM_R);
  c.buttons = Btn.GRAPPLE;
  run(w, p, c, 20);
  assert.equal(p.s.rope, Rope.IDLE);
});

test('stairs, low ceilings and crawling do not trap the player', () => {
  const steps = Array.from({ length: 8 }, (_, i) => box('concrete', 0, (i + 1) * 0.15, 4 + i * 0.4, 4, (i + 1) * 0.3, 0.4));
  const a = make(steps);
  a.c.mz = 1;
  run(a.w, a.p, a.c, 82);
  assert.ok(a.p.s.y > 1.8, `climbed ${a.p.s.y}`);
  const b = make([box('concrete', 0, 2.3, 8, 6, 2, 4)]);
  Object.assign(b.c, { mz: 1, buttons: Btn.SPRINT });
  run(b.w, b.p, b.c, 150, (i) => { b.c.buttons = Btn.SPRINT | (i > 30 && i < 60 ? Btn.SLIDE : 0); });
  assert.ok(b.p.s.z > 11 && b.p.s.height > 1.8, `z ${b.p.s.z} h ${b.p.s.height}`);
});

test('shots break limbs, limbs come back, no arms means no gun', () => {
  const { w, p, c } = make([]);
  const d = w.add(ROGUES, { x: 0, y: 0, z: 10, yaw: Math.PI }, Brains.still, true);
  // Leg shots: 85 hp at 24 each.
  c.pitch = 0.118;
  c.yaw = -0.013;
  run(w, p, c, 200, (i) => { c.buttons = Btn.ADS | (i > 30 && i % 30 === 0 ? Btn.FIRE : 0); });
  assert.ok((d.s.mask & (LimbBit.LEG_L | LimbBit.LEG_R)) !== (LimbBit.LEG_L | LimbBit.LEG_R), `mask ${d.s.mask.toString(2)}`);
  c.buttons = 0;
  w.sever(p, LimbBit.ARM_L);
  assert.equal(p.s.mask & (LimbBit.ARM_L | LimbBit.PLATE_SH_L | LimbBit.PLATE_ARM_L), 0);
  run(w, p, c, 60);
  c.buttons = Btn.MAGNET;
  run(w, p, c, 150);
  assert.ok(p.s.mask & LimbBit.ARM_L && p.s.mask & LimbBit.PLATE_ARM_L, `mask ${p.s.mask.toString(2)}`);
  w.sever(p, LimbBit.ARM_L);
  w.sever(p, LimbBit.ARM_R);
  const ammo = p.s.ammo0;
  c.buttons = Btn.FIRE;
  run(w, p, c, 20);
  assert.equal(p.s.ammo0, ammo);
});

test('tap launches a loose limb at an enemy', () => {
  const { w, p, c } = make([]);
  const d = w.add(1, { x: 0, y: 0, z: 9, yaw: Math.PI }, Brains.still, true);
  w.sever(p, LimbBit.LEG_L);
  run(w, p, c, 40);
  c.pitch = 0.06;
  c.buttons = Btn.MAGNET;
  run(w, p, c, 4);
  c.buttons = 0;
  run(w, p, c, 60);
  assert.ok(d.integrity[1] < w.full(d, 1), `torso ${d.integrity[1]}`);
});

test('grapple: reeling in to a roof edge puts you on the roof', () => {
  const w = new World(COMPOUND), p = w.add(0, { x: -14.5, y: 0, z: -2.7, yaw: 0 }), c = newCmd(), s = p.s;
  for (let i = 0; i < 300 && !(i > 90 && s.grounded); i++) {
    const dz = 4.3 - s.z;
    c.mz = i > 10 ? 1 : 0;
    if (i < 25 || s.rope) c.pitch = -Math.atan2(7.4 - s.y - s.eye, dz);
    c.buttons = i > 10 ? Btn.GRAPPLE : 0;
    w.stepPlayer(p, c, 0);
    w.step();
  }
  assert.ok(s.grounded && s.y > 6.9, `feet at ${s.y.toFixed(2)}`);
});
