// Cover on a key: getting there, staying hidden, leaning out, moving along, and getting away again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { box, type Brush, type Level } from '../collide.ts';
import { castBody } from '../aim.ts';
import { Btn, Ev, Move } from '../contracts.ts';
import { nextSeed, rand } from '../math.ts';
import { eyeX, eyeZ } from '../poses.ts';
import { COVER, MOVE } from '../tuning.ts';
import { World, newCmd } from '../world.ts';

const level = (...b: Brush[]): Level => ({ brushes: [box('sand', 0, -0.5, 0, 200, 1, 200), ...b], anchors: [], spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] });
function make(l: Level, at: Partial<{ x: number; z: number; yaw: number }> = {}) {
  const w = new World(l), p = w.add(0, { x: 0, y: 0, z: 0, yaw: 0, ...at }), c = newCmd();
  c.yaw = at.yaw ?? 0;
  const run = (n: number) => { for (let i = 0; i < n; i++) { c.seq++; w.stepPlayer(p, c, 0); w.step(); } };
  return { w, p, s: p.s, c, run, press: (b: number) => { const had = c.buttons; c.buttons = had | b; run(1); c.buttons = had; run(1); }, count: (t: number) => w.events.filter((e, i) => i < w.eventCount && e.type === t).length };
}
/** Level rays from the far side of a wall that faces `yaw`, over the whole body: how many touch it. */
function shows(s: Parameters<typeof castBody>[0], w: World, yaw: number, top = 1.9): number {
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  let n = 0;
  for (let y = 0.1; y < top; y += 0.08) for (let k = -1.2; k <= 1.2; k += 0.05) {
    const x = s.x + fz * k + fx * 15, z = s.z - fx * k + fz * 15, t = castBody(s, x, y, z, -fx * 15, 0, -fz * 15, 1);
    if (t < 1 && w.col.clear(x, y, z, x - fx * 15 * t, y, z - fz * 15 * t)) n++;
  }
  return n;
}
const ANGLES = [0, 30, 45, 70].map((d) => (d * Math.PI) / 180);
/** A wall whose near face is `d` in front of the origin, turned by `yaw`; `shift` moves it along itself. */
const wall = (yaw: number, d: number, h: number, long = 5, shift = 0, thick = 0.4) => box('concrete', Math.sin(yaw) * (d + thick / 2) + Math.cos(yaw) * shift, h / 2, Math.cos(yaw) * (d + thick / 2) - Math.sin(yaw) * shift, long, h, thick, { yaw });

test('a press moves the body onto a wall 1.5 m off, whatever its angle, and hides all of it', () => {
  for (const yaw of ANGLES) for (const look of [0, 0.9, -1.8, 3]) {
    const r = make(level(wall(yaw, MOVE.radius + 1.45, 1.1)), { yaw: yaw + look });
    r.press(Btn.COVER);
    let n = 2;
    while (!r.s.cover && n < 60) { r.run(1); n++; }
    assert.ok(n <= 24, `${yaw} ${look}: ${n} ticks`);
    r.run(30);
    const gap = MOVE.radius + 1.45 - (r.s.x * Math.sin(yaw) + r.s.z * Math.cos(yaw));
    assert.ok(Math.abs(gap - COVER.gap) < 0.03 && r.s.cover === 1, `${yaw} ${look}: gap ${gap}`);
    assert.ok(Math.abs(r.s.cnx + Math.sin(yaw)) < 1e-5 && Math.abs(r.s.cnz + Math.cos(yaw)) < 1e-5, 'the wall it leans on');
    for (const pitch of [0, -0.6, 0.6]) { r.c.pitch = pitch; r.run(5); assert.equal(shows(r.s, r.w, yaw), 0, `${yaw} ${look} ${pitch}`); }
    // Along the wall it stays hidden too.
    r.c.mx = Math.cos(look); r.c.mz = Math.sin(look);
    for (let i = 0; i < 90; i++) { r.run(1); if (i % 6 === 0) assert.equal(shows(r.s, r.w, yaw), 0, `moving ${yaw} ${look} ${i}`); }
    assert.ok(r.s.cover === 1 && Math.hypot(r.s.x, r.s.z) > 1, 'moved, and stopped at the end');
  }
});
test('at an edge: hidden until aiming, then out of the open side with a clear shot, at any angle', () => {
  for (const yaw of ANGLES) for (const side of [1, -1]) {
    const r = make(level(wall(yaw, 1, 3, 5, -side * 2.1)), { yaw });
    r.press(Btn.COVER); r.run(40);
    assert.equal(r.s.cover, 2);
    r.c.mx = side; r.run(60); r.c.mx = 0; r.run(20);
    assert.equal(shows(r.s, r.w, yaw), 0, `${yaw} ${side}`);
    r.c.buttons = Btn.FIRE; r.run(20);
    assert.equal(r.count(Ev.FIRE), 0, 'no shots while hidden');
    r.c.buttons = Btn.ADS; r.run(30);
    assert.ok(r.s.peek === 1 && Math.sign(r.s.lean) === side && Math.abs(r.s.lean) > 0.95, `${r.s.lean}`);
    const x = eyeX(r.s), z = eyeZ(r.s);
    assert.ok(r.w.col.clear(x, 1.6, z, x + Math.sin(yaw) * 20, 1.6, z + Math.cos(yaw) * 20) && shows(r.s, r.w, yaw) > 10);
    r.c.buttons = Btn.ADS | Btn.FIRE; r.run(4);
    assert.ok(r.count(Ev.FIRE) > 0);
    r.c.buttons = 0; r.run(30);
    assert.equal(shows(r.s, r.w, yaw), 0);
  }
});
test('aiming in the middle of a high wall goes to the nearest edge first', () => {
  const r = make(level(wall(0, 1, 3, 5, -1)), {});
  r.press(Btn.COVER); r.run(30);
  assert.ok(r.s.cover === 2 && r.s.lean === 0);
  r.c.buttons = Btn.ADS; r.run(60);
  assert.ok(r.s.peek === 1 && r.s.lean > 0.95 && r.s.x > 0.5);
});
test('cover up to 8 m away is run to; pulling back calls it off', () => {
  for (const pull of [false, true]) {
    const r = make(level(wall(0, 7.5, 1.1)));
    r.press(Btn.COVER); r.run(20);
    assert.ok(r.s.cgt > 0 && r.s.vz > 7);
    if (pull) { r.c.mz = -1; r.run(3); assert.ok(r.s.cgt === 0 && !r.s.cover); r.run(30); assert.ok(r.s.vz < -4); continue; }
    r.run(60);
    assert.ok(r.s.cover === 1 && r.s.z > 6.9);
  }
  // Nothing within reach, a gap in the ground, something in the way: no run.
  for (const l of [level(), level(wall(0, 9.5, 1.1)), level(wall(0, 7, 1.1), box('wood', 0, 0.4, 3, 6, 0.8, 0.2))]) { const r = make(l); r.press(Btn.COVER); r.run(5); assert.ok(!r.s.cover && r.s.cgt === 0); }
});
test('a second press, pulling away, sprinting off and jumping over all let go', () => {
  const at = () => { const r = make(level(wall(0, 1, 1.1))); r.press(Btn.COVER); r.run(40); assert.equal(r.s.cover, 1); return r; };
  let r = at(); r.press(Btn.COVER); r.run(20); assert.ok(!r.s.cover && r.s.height > 1.8 && r.s.lean === 0 && r.s.cnx === 0 && r.s.cnz === 0);
  r = at(); r.c.mz = -1; r.run(2); assert.equal(r.s.cover, 0); r.run(20); assert.ok(Math.hypot(r.s.vx, r.s.vz) > MOVE.walkSpeed - 0.1, 'full speed, no snag');
  r = at(); r.c.mx = 1; r.run(5); assert.equal(r.s.cover, 1); r.c.buttons = Btn.SPRINT; r.run(25); assert.ok(!r.s.cover && r.s.vx > 7);
  r = at(); r.press(Btn.JUMP); assert.ok(r.s.move === Move.MANTLE && !r.s.cover); r.c.mz = 1; r.run(70); assert.ok(r.s.z > 2 && r.s.y < 0.1, 'over the top');
});
test('no cover from open ground or a thin pole', () => {
  for (const b of [[], [box('wood', 0, 1.5, 0.8, 0.2, 3, 0.2)]]) { const r = make(level(...b)); r.press(Btn.COVER); r.run(60); assert.equal(r.s.cover, 0); }
});
test('a shot rewound to a hidden moment misses, though the body is out by now', () => {
  const w = new World(level(wall(0, 10, 1.1, 5, 0)));
  const a = w.add(0, { x: 0, y: 0, z: 0, yaw: 0 }), d = w.add(1, { x: 0, y: 0, z: 11.2, yaw: Math.PI });
  let t = 0, aim = false;
  d.brain = (q) => { q.cmd.yaw = Math.PI; q.cmd.buttons = (t++ === 0 ? Btn.COVER : 0) | (aim ? Btn.ADS : 0); };
  for (let i = 0; i < 60; i++) w.step();
  assert.equal(d.s.cover, 1);
  aim = true;
  for (let i = 0; i < 11; i++) w.step();
  assert.equal(d.s.peek, 1);
  // At the head as it stands now, once as it is and once as it was twelve ticks ago.
  const shoot = (back: number): number => {
    const c = newCmd(), n = w.eventCount;
    a.s.prev = 0; a.s.fireCd = a.s.recP = a.s.recY = 0; a.s.ads = 1;
    c.yaw = Math.atan2(eyeX(d.s) - a.s.x, eyeZ(d.s) - a.s.z); c.pitch = 0.02; c.buttons = Btn.FIRE | Btn.ADS;
    w.stepPlayer(a, c, back);
    for (let i = 0; i < 6; i++) w.step();
    let hits = 0;
    for (let i = n; i < w.eventCount; i++) hits += Number(w.events[i % 512].type === Ev.HIT);
    return hits;
  };
  assert.equal(shoot(12), 0, 'hidden as the shooter saw it');
  assert.ok(shoot(0) > 0, 'out now');
});
test('200 random walls: always hidden or not in cover at all, never stuck', () => {
  let seed = 77, took = 0;
  const rnd = () => rand(seed = nextSeed(seed));
  for (let n = 0; n < 200; n++) {
    const bits = Array.from({ length: 5 }, () => {
      const a = rnd() * 6.283, d = 1.5 + rnd() * 5, high = rnd() < 0.5;
      return box('mud', Math.sin(a) * d, (high ? 3 : 1.1) / 2, Math.cos(a) * d, 0.6 + rnd() * 5, high ? 3 : 1.05 + rnd() * 0.4, 0.2 + rnd(), { yaw: rnd() * 3.14 });
    });
    const r = make(level(...bits), { yaw: rnd() * 6.28 });
    if (r.w.col.sweep(0, 0.96, 0, 0, 0.001, 0, 0.4, 0.55, { t: 1, nx: 0, ny: 0, nz: 0, brush: -1, stuck: false }).stuck) continue;
    r.press(Btn.COVER);
    for (let i = 0; i < 240; i++) {
      if (i % 40 === 0) { r.c.mx = Math.round(rnd() * 2 - 1); r.c.mz = Math.round(rnd() * 2 - 1); r.c.yaw += rnd() - 0.5; r.c.buttons = rnd() < 0.3 ? Btn.ADS : rnd() < 0.2 ? Btn.COVER : 0; }
      const x = r.s.x, z = r.s.z;
      r.run(1);
      assert.ok(Math.hypot(r.s.x - x, r.s.z - z) < 0.2, `${n}: no jump`);
    }
    took += Number(r.s.cover > 0);
    if (r.s.cover) {
      r.c.mx = r.c.mz = r.c.buttons = 0; r.run(40);
      if (r.s.cover) assert.equal(shows(r.s, r.w, Math.atan2(-r.s.cnx, -r.s.cnz), r.s.cover === 1 ? 1.02 : 1.9), 0, `wall ${n}`);
    }
    // Let go, and walk: some way must be open.
    if (r.s.cover || r.s.cgt > 0) r.press(Btn.COVER);
    r.c.buttons = 0; r.c.mx = 0; r.c.mz = 1; r.run(5);
    const x = r.s.x, z = r.s.z;
    let far = 0;
    for (let k = 0; k < 8 && far < 1; k++) { r.c.yaw += 0.785; r.run(40); far = Math.hypot(r.s.x - x, r.s.z - z); }
    assert.ok(far >= 1, `${n}: stuck`);
    assert.ok(!r.s.cover && r.s.height > 1.8);
  }
  assert.ok(took > 25, `${took}`);
});

test('shooting from low cover (LMB or RMB+LMB) and high cover corner clears the wall and hits targets', () => {
  // Low cover up to 1.45 m tall: aiming over the top in 3rd-person hits an enemy behind it instead of clipping the wall.
  for (const buttons of [Btn.THIRD | Btn.ADS | Btn.FIRE, Btn.THIRD | Btn.FIRE]) {
    const r = make(level(wall(0, 1, 1.45, 5, 0, 0.5)), { yaw: 0 });
    const foe = r.w.add(1, { x: 0, y: 0, z: 12, yaw: Math.PI });
    r.press(Btn.COVER);
    r.run(40);
    assert.equal(r.s.cover, 1);
    r.c.buttons = buttons;
    r.c.pitch = 0.03;
    r.run(35);
    assert.ok(r.count(Ev.FIRE) > 0, `fired with buttons=${buttons}`);
    assert.ok(r.count(Ev.HIT) > 0 || !foe.s.alive, `hit target over low cover (buttons=${buttons})`);
  }
  // High cover corner: RMB+LMB leans out in sync with peek and hits a target right past the thick corner.
  const r = make(level(wall(0, 1, 3, 5, -2.1, 0.6)), { yaw: 0 });
  const foe = r.w.add(1, { x: 0.65, y: 0, z: 10, yaw: Math.PI });
  r.press(Btn.COVER);
  r.run(40);
  r.c.mx = 1; r.run(60); r.c.mx = 0; r.run(15);
  assert.equal(r.s.cover, 2);
  r.c.buttons = Btn.THIRD | Btn.ADS;
  r.run(20);
  assert.ok(r.s.peek === 1 && r.s.lean > 0.95);
  // Aim crosshair straight at the enemy from the leaned-out camera/eye.
  r.c.yaw = Math.atan2(foe.s.x - (eyeX(r.s) + 0.45), foe.s.z - eyeZ(r.s));
  r.c.pitch = 0.04;
  r.c.buttons = Btn.THIRD | Btn.ADS | Btn.FIRE;
  r.run(25);
  assert.ok(r.count(Ev.FIRE) > 0, 'fired around high cover');
  assert.ok(r.count(Ev.HIT) > 0 || !foe.s.alive, 'hit target around high cover corner');
});
