// Gunsmith: rules, numbers, codes, and that every mount really meets the part that goes on it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LATE } from '../../client/src/late-list.ts';
import { FAR_SKIPS, PRESETS, STOCK, STOCK_LOADOUT, loadout, clone, decode, defOf, encode, faults, legal, misfit, partOf, pointsOf, walk, type Build } from '../gunsmith.ts';
import { BOLTS, FITS, PARTS, PART } from '../parts.ts';
import { WEAPONS } from '../tuning.ts';
import { Btn } from '../contracts.ts';
import { World, newCmd } from '../world.ts';
import { ClientSession, Loopback, ServerHost } from '../net.ts';
import { YARD } from '../yard.ts';

// Mesh boxes straight from the shipped file, in part space (mm; x muzzle, y left, z up), and triangle counts.
const boxes = new Map<string, { lo: number[]; hi: number[]; tris: number }>();
// The file of the first download and the rest of the near parts (tools/late.mjs).
const assets = '../../client/public/assets/', files = ['guns/parts.glb', `stream/late/${LATE['guns/rest.glb'].file}`];
const [first, rest] = files.map((file) => {
  const glb = fs.readFileSync(new URL(assets + file, import.meta.url));
  const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
  return json.meshes.map((m: { name: string; primitives: { attributes: { POSITION: number }; indices: number }[] }) => {
    const p = m.primitives[0], a = json.accessors[p.attributes.POSITION], [x0, y0, z0] = a.min, [x1, y1, z1] = a.max;
    boxes.set(m.name, { lo: [z0 * 1000, x0 * 1000, y0 * 1000], hi: [z1 * 1000, x1 * 1000, y1 * 1000], tris: json.accessors[p.indices].count / 3 });
    return m.name;
  }) as string[];
});

test('the first download has a far version of everything and the near parts of the guns everybody starts with', () => {
  const have = new Set(first);
  for (const n of rest) assert.ok(!have.has(n) && !n.endsWith('.far') && have.has(`${n}.far`), n);
  for (const b of STOCK) {
    walk(b, (p) => assert.ok(have.has(p.model), p.model));
    if (BOLTS[b.part]) assert.ok(have.has(BOLTS[b.part]), BOLTS[b.part]);
  }
});

test('the table is sound: unique ids, a model and a fitting name for everything, every slot fillable', () => {
  assert.equal(new Set(PARTS.map((p) => p.id)).size, PARTS.length);
  assert.ok(PARTS.length < 255, 'numbers must fit a byte');
  for (const p of PARTS) {
    assert.ok(boxes.has(p.model) && boxes.has(`${p.model}.far`), `model ${p.model}`);
    if (!p.platform) assert.ok(FITS[p.fits], `fitting ${p.fits}`);
    for (const s of p.slots) { assert.ok(PARTS.some((q) => misfit(q, s) === ''), `${p.id}.${s.id}`); for (const t of s.takes) assert.ok(FITS[t], t); }
  }
});

test('attach points: each part overlaps the one it is mounted on', () => {
  for (const p of PARTS) for (const s of p.slots) for (const q of PARTS.filter((c) => misfit(c, s) === '')) {
    // The pistol's barrel mounts through the frame's slot but sits inside the slide.
    const a = boxes.get(q.fits === 'p-barrel' ? 'pi.slide' : p.model)!, b = boxes.get(q.model)!, k = s.over ? -1 : 1;
    // Distance between the two boxes on each axis, with the child moved to its slot.
    const gap = [0, 1, 2].map((i) => { const f = i === 0 ? 1 : k, lo = f > 0 ? b.lo[i] : -b.hi[i], hi = f > 0 ? b.hi[i] : -b.lo[i]; return Math.max(a.lo[i] - (hi + s.at[i]), lo + s.at[i] - a.hi[i]); });
    assert.ok(Math.max(...gap) < 1.6, `${q.id} floats ${Math.max(...gap).toFixed(1)} mm off ${p.id}.${s.id}`);
  }
});

test('stated lengths match the models', () => {
  for (const p of PARTS) if (p.len && ['barrel', 'muzzle', 'hand', 'tube'].includes(p.kind)) {
    const real = boxes.get(p.model)!.hi[0];
    assert.ok(Math.abs(real - p.len) < 6, `${p.id}: says ${p.len}, model ends at ${real.toFixed(1)}`);
  }
});

test('every preset is legal, survives its code, and stays inside the triangle budget', () => {
  for (const { name, build } of PRESETS) {
    assert.deepEqual(faults(build), [], name);
    assert.ok(legal(build, partOf(build).platform!.sidearm ? 2 : 0));
    const code = encode(build);
    assert.ok(code.length <= 24, `${name}: ${code.length} bytes`);
    assert.deepEqual(decode(code), build);
    let full = 0, far = 0;
    walk(build, (p) => { full += boxes.get(p.model)!.tris; if (!FAR_SKIPS.has(p.kind)) far += boxes.get(`${p.model}.far`)!.tris; });
    const bolt = BOLTS[build.part];
    if (bolt) full += boxes.get(bolt)!.tris;
    assert.ok(full <= 30000 && far <= 2000, `${name}: ${full} full, ${far} far`);
    const q = pointsOf(build);
    assert.ok(q.muzzle[2] > q.foregrip[2] - 0.05 && q.stock[2] < 0 && q.sight[1] > q.muzzle[1], name);
  }
});

test('bad fits are refused with a reason', () => {
  const c = clone(PRESETS[0].build);
  c.on.barrel = { part: 'ak-b16', on: {} };
  assert.match(faults(c)[0], /Made for the 7\.62x39 trunnion/);
  const tower = clone(PRESETS[0].build);
  tower.on.barrel.on.gas = { part: 'ar-gs', on: {} };
  assert.match(faults(tower)[0], /hits the front sight block/);
  const long = clone(PRESETS[1].build);
  long.on.hand = { part: 'ar-h15', on: {} };
  assert.match(faults(long)[0], /too long for this barrel/);
  const front = clone(PRESETS[0].build);
  front.on.hand.on.front = { part: 'o-hi', on: {} };
  assert.match(faults(front)[0], /not a front sight/);
  const tube = clone(PRESETS[6].build);
  tube.on.tube = { part: 'sg-t8', on: {} };
  assert.match(faults(tube)[0], /longer than the barrel/);
  const none = clone(PRESETS[0].build);
  delete none.on.trigger;
  assert.deepEqual(faults(none), ['Trigger missing.']);
  assert.ok(!legal(none, 0) && !legal(PRESETS[0].build, 2) && !legal(null, 0));
  assert.equal(decode([1, 2, 3]), null);
  assert.equal(decode([250]), null);
});

test('parts change the numbers the way they claim', () => {
  const base = defOf(PRESETS[0].build), swap = (slot: string, part: string, on: Record<string, Build> = {}) => { const c = clone(PRESETS[0].build); c.on[slot] = { part, on }; return defOf(c); };
  assert.ok(swap('barrel', 'ar-b11', PRESETS[0].build.on.barrel.on).speed < base.speed * 0.95);
  const comp = clone(PRESETS[0].build); comp.on.barrel.on.muzzle = { part: 'mz-comp', on: {} };
  assert.ok(defOf(comp).kickP < base.kickP * 0.9 && defOf(comp).noise > base.noise);
  const can = clone(PRESETS[0].build); can.on.barrel.on.muzzle = { part: 'mz-can', on: {} };
  assert.ok(defOf(can).noise <= base.noise - 28 && defOf(can).heat > base.heat && defOf(can).ergo < base.ergo && defOf(can).adsTime > base.adsTime);
  assert.equal(swap('mag', 'ar-m40').mag, 40);
  assert.deepEqual(WEAPONS[0], base);
});

test('the simulation fires the build in hand', () => {
  const fight = (build: Build) => {
    const w = new World(YARD), p = w.add(0, YARD.spawn), c = newCmd();
    w.rules.jams = false;
    p.guns = [defOf(build), WEAPONS[1], WEAPONS[2]];
    w.respawn(p);
    const def = p.guns[0], full = p.s.ammo0;
    let ticks = 0, speed = 0;
    c.buttons = Btn.FIRE;
    while (p.s.ammo0 > full - 10) { w.step(); w.stepPlayer(p, c, 0); if (!speed && w.bullets.count) { const i = w.bullets.live[0]; speed = Math.hypot(w.bullets.vx[i], w.bullets.vy[i], w.bullets.vz[i]); } if (++ticks > 600) break; }
    return { def, full, ticks, speed };
  };
  for (const i of [0, 3, 5, 8]) {
    const r = fight(PRESETS[i].build);
    assert.equal(r.full, r.def.mag, PRESETS[i].name);
    assert.ok(Math.abs(r.speed - r.def.speed) < 2, `${r.speed} ${r.def.speed}`);
    assert.ok(Math.abs(r.ticks / 60 - r.def.interval * 9) < 0.06, `${PRESETS[i].name} fires at ${r.ticks / 60 / 9}, says ${r.def.interval}`);
  }
});
void PART;

test('builds cross the wire: asked for by the client, checked by the server, seen by everyone, predicted without drift', () => {
  const w = new World(YARD), host = new ServerHost(w);
  const [a, b] = [0, 1].map((i) => { const link = new Loopback(0.05, 0.05); host.join(link.server, i, { ...YARD.spawn, x: YARD.spawn.x + i * 3 }); return { link, s: new ClientSession(w.level, w.col, link.client), cmd: newCmd() }; });
  let t = 0;
  const run = (n: number) => { for (let i = 0; i < n; i++) { a.s.tick(t, a.cmd); b.s.tick(t, b.cmd); host.tick(t); t += 1 / 60; } };
  run(40);
  const mine = loadout([encode(PRESETS[8].build), encode(PRESETS[3].build), encode(PRESETS[10].build)])!;
  a.s.request(mine);
  run(40);
  assert.equal(a.s.guns[0].mag, 100);
  assert.equal(b.s.loadoutOf(0).key, mine.key);
  assert.equal(b.s.loadoutOf(1).key, STOCK_LOADOUT.key);
  assert.equal(w.players[0].s.ammo0, 100);
  const before = a.s.corrections;
  a.cmd.buttons = Btn.FIRE;
  run(120);
  assert.ok(w.players[0].s.ammo0 < 85 && a.s.corrections - before < 3, `${w.players[0].s.ammo0} left, ${a.s.corrections - before} corrections`);
  // A rifle in the pistol's place never gets past the server.
  b.s.request({ ...mine, codes: [mine.codes[0], mine.codes[1], mine.codes[0]] });
  run(40);
  assert.equal(b.s.loadoutOf(1).key, STOCK_LOADOUT.key);
});
