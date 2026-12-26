// Gun handling: recoil path, heat, jams, reloads and the high-ready run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { box, type Level } from '../collide.ts';
import { Act, Btn, Ev, LimbBit } from '../contracts.ts';
import { STOCK_LOADOUT, loadout } from '../gunsmith.ts';
import { ammoOf, heatOf } from '../player.ts';
import { DT, GUN, WEAPONS } from '../tuning.ts';
import { World, newCmd } from '../world.ts';

const FLAT: Level = { brushes: [box('sand', 0, -0.5, 0, 400, 1, 400)], anchors: [], spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] };
function rig(team = 0, seed = 5) {
  const w = new World(FLAT), p = w.add(team, FLAT.spawn), c = newCmd();
  p.s.rng = seed;
  w.rules.jams = false;
  const run = (n: number, buttons = 0, each?: (i: number) => void) => { for (let i = 0; i < n; i++) { c.buttons = buttons; w.step(); w.stepPlayer(p, c, 0); each?.(i); } };
  return { w, p, s: p.s, c, run };
}

test('recoil follows a path that can be learned, and recovers', () => {
  const trail = (seed: number, team = 0) => {
    const r = rig(team, seed), out: number[] = [];
    let last = r.s.ammo0;
    r.run(190, Btn.FIRE, () => { if (r.s.ammo0 !== last) { last = r.s.ammo0; out.push(r.s.recP, r.s.recY); } });
    return { out, r };
  };
  const a = trail(5), b = trail(991);
  assert.deepEqual(a.out, trail(5).out, 'same seed, same recoil');
  assert.notDeepEqual(a.out, b.out);
  for (let i = 0; i < 40; i++) assert.ok(Math.abs(a.out[i] - b.out[i]) < 0.012, `shot ${i >> 1} strays ${Math.abs(a.out[i] - b.out[i])}`);
  assert.ok(Math.max(...a.out.filter((_, i) => i % 2 === 0)) > 0.04);
  const human = trail(5, 1);
  assert.ok(human.out[16] > a.out[16] * 1.25, 'people climb more than machines');
  a.r.run(60);
  assert.ok(Math.abs(a.r.s.recP) < 0.002 && a.r.s.spray === 0);
});

test('a hurt arm shakes the gun more', () => {
  const climb = (hurt: number) => { const r = rig(); if (hurt) r.w.damage(r.p, 0, LimbBit.ARM_R, hurt, 0, 1, 0, 0, 0, 1, 0); r.run(40, Btn.FIRE); return [r.s.recP, r.s.armHurt]; };
  const [a] = climb(0), [b, hurt] = climb(50);
  assert.ok(hurt > 0.6 && b > a * 1.3, `${a} ${b} ${hurt}`);
});

test('sustained fire overheats, locks briefly, then frees', () => {
  const r = rig();
  let locked = -1, freed = -1;
  r.run(1200, Btn.FIRE, (i) => { r.s.ammo0 = 30; if (r.s.hot && locked < 0) locked = i; if (locked >= 0 && !r.s.hot && freed < 0) freed = i; });
  assert.ok(locked * DT > 3 && locked * DT < 8, `locks after ${locked * DT} s`);
  assert.ok((freed - locked) * DT > 1 && (freed - locked) * DT < 3.5, `for ${(freed - locked) * DT} s`);
  const one = rig(); one.run(170, Btn.FIRE);
  assert.ok(!one.s.hot, 'one magazine never locks it');
  const off = rig(); off.w.rules.heat = false; off.run(900, Btn.FIRE, () => { off.s.ammo0 = 30; });
  assert.ok(!off.s.hot && heatOf(off.s) === 0);
});

test('jams are seeded, likelier when hot, and R clears them', () => {
  const count = (seed: number, heat: number) => {
    const r = rig(0, seed); r.w.rules.jams = true;
    const at: number[] = [];
    r.run(12000, Btn.FIRE, (i) => { r.s.ammo0 = 30; r.s.heat0 = heat; r.s.hot = 0; if (r.s.jam) { at.push(i); r.s.jam = 0; } });
    return at;
  };
  const cold = count(3, 0), hot = count(3, 0.9);
  assert.deepEqual(cold, count(3, 0));
  assert.ok(hot.length > cold.length * 2.5, `${cold.length} cold, ${hot.length} hot of about 2350`);
  const r = rig(); r.s.jam = 1;
  r.w.rules.jams = true;
  r.run(30, Btn.FIRE);
  assert.equal(r.s.ammo0, 30, 'a jammed gun does not fire');
  r.run(1); r.run(1, Btn.RELOAD);
  assert.ok(r.s.act >= Act.CLEAR);
  r.run(Math.ceil(WEAPONS[0].clear / DT) + 1);
  assert.equal(r.s.jam, 0); assert.equal(r.s.ammo0, 29); assert.equal(r.s.reloadT, 0);
});

test('reloads: chambered is quicker and keeps the round, dry is slower, one arm doubles it', () => {
  const time = (ammo: number, mask = 0) => { const r = rig(); r.s.ammo0 = ammo; if (mask) r.s.mask &= ~mask; r.run(1, Btn.RELOAD); let n = 1; while (r.s.reloadT > 0 && n < 900) { r.run(1); n++; } return [n * DT, r.s.ammo0]; };
  const [tac, a] = time(10), [dry, b] = time(0), [one] = time(10, LimbBit.ARM_L);
  assert.ok(Math.abs(tac - WEAPONS[0].reload) < 0.05 && Math.abs(dry - WEAPONS[0].reloadEmpty) < 0.05, `${tac} ${dry}`);
  assert.equal(a, 31); assert.equal(b, 30);
  assert.ok(Math.abs(one - tac * 2) < 0.06);
});

test('reloads can be broken off; seated rounds stay', () => {
  const r = rig(); r.s.ammo0 = 10;
  r.run(1, Btn.RELOAD); r.run(20); r.run(1, Btn.FIRE);
  assert.equal(r.s.reloadT, 0); assert.ok(r.s.ammo0 <= 10 && r.s.ammo0 >= 9);
  r.run(30); r.run(1, Btn.RELOAD); r.run(Math.ceil((WEAPONS[0].reload * GUN.seated) / DT) + 1); r.run(1, Btn.FIRE);
  assert.ok(r.s.reloadT === 0 && r.s.ammo0 >= 30);
  const g = rig(); g.c.slot = 1; g.run(60); g.s.ammo1 = 1; g.run(1, Btn.RELOAD);
  g.run(Math.ceil((WEAPONS[1].shell * 2) / DT) + 2); g.run(1, Btn.FIRE);
  assert.ok(g.s.reloadT === 0 && ammoOf(g.s) >= 2 && ammoOf(g.s) <= 3, `shells ${ammoOf(g.s)}`);
});

test('the run holds the gun up; firing waits a moment for it to come down', () => {
  const r = rig(); r.c.mz = 1;
  r.run(60, Btn.SPRINT);
  assert.equal(r.s.sprintT, 1);
  let n = 0; while (r.s.ammo0 === 30 && n < 60) { r.run(1, Btn.FIRE); n++; }
  assert.ok(n * DT > 0.12 && n * DT < 0.3, `${n * DT}`);
  const g = rig(); g.c.mz = 1; g.c.slot = 2; g.run(60); g.run(60, Btn.SPRINT); g.run(1, Btn.FIRE | Btn.SPRINT); g.run(20, Btn.SPRINT);
  assert.equal(g.s.ammo2, 14, 'a single click still fires once the gun is down');
});

test('a click made while loading an empty gun fires once when the reload is done', () => {
  for (const slot of [0, 2]) {
    const w = new World({ brushes: [box('sand', 0, -0.5, 0, 200, 1, 200)], anchors: [], spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] });
    const p = w.add(0, w.level.spawn), c = newCmd(), s = p.s;
    const run = (n: number) => { for (let i = 0; i < n; i++) { w.stepPlayer(p, c, 0); w.step(); } };
    c.slot = slot;
    run(60);
    if (slot) s.ammo2 = 0; else s.ammo0 = 0;
    run(20);
    assert.ok(s.reloadT > 0);
    c.buttons = Btn.FIRE; run(2); c.buttons = 0;
    const mag = p.guns[slot].mag, shots = () => { let n = 0; for (let i = 0; i < w.eventCount; i++) n += Number(w.events[i % 512].type === Ev.FIRE); return n; };
    assert.equal(shots(), 0);
    run(400);
    assert.equal(shots(), 1);
    assert.equal(slot ? s.ammo2 : s.ammo0, mag - 1);
  }
});

test('with enemies about, other guns wait for a locker or the next spawn', () => {
  const lv: Level = { ...FLAT, resupply: [{ x: 10, y: 0, z: 0 }] };
  const other = loadout([STOCK_LOADOUT.codes[1], STOCK_LOADOUT.codes[0], STOCK_LOADOUT.codes[2]])!;
  const w = new World(lv), p = w.add(0, lv.spawn), before = p.loadout.key;
  w.freeGuns = false;
  w.ask(p, other); w.step();
  assert.equal(p.loadout.key, before);
  p.s.x = 9; w.step();
  assert.equal(p.loadout.key, other.key);
  // And at a spawn.
  p.s.x = 0; w.ask(p, STOCK_LOADOUT); w.step();
  assert.equal(p.loadout.key, other.key);
  w.respawn(p);
  assert.equal(p.loadout.key, STOCK_LOADOUT.key);
  // Where nobody fights it is immediate.
  w.freeGuns = true; w.ask(p, other);
  assert.equal(p.loadout.key, other.key);
});
