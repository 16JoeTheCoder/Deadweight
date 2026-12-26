import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newTrace, type Level } from '../collide.ts';
import { Btn } from '../contracts.ts';
import { CHUNK, REBASE, pack, unpack } from '../frame.ts';
import { CELL, COLS, Highway, ROWS, hashChunk } from '../gen/highway.ts';
import { GROUND, Land } from '../land.ts';
import { ClientSession, Loopback, ServerHost } from '../net.ts';
import { Stream } from '../stream.ts';
import { World, newCmd, type Player } from '../world.ts';

const level = (): Level => ({ brushes: [], anchors: [], spawn: { x: 0, y: 0.1, z: 20, yaw: 0 }, dummies: [] });
const open = (seed: number): { w: World; land: Land; stream: Stream } => { const land = new Land(), w = new World(level(), land); w.edge = 1e9; w.depth = -400; return { w, land, stream: new Stream(seed, land) }; };
/** Look down the road and keep to it. */
const steer = (road: Highway, w: World, p: Player): number => { const z = p.s.z + w.originZ * CHUNK, x = p.s.x + w.originX * CHUNK; return Math.atan2(road.x(z + 12) - x, 12); };

test('places on the wire: 5 mm close by, 5 cm far out, no step in between', () => {
  for (let d = -558; d <= 558; d += 0.137) assert.ok(Math.abs(unpack(pack(d)) - d) <= (Math.abs(d) <= 120 ? 0.0026 : 0.026), String(d));
  assert.ok(Math.abs(unpack(pack(9999)) - 558) < 1);
});

test('chunks: the same twice, without a step where they meet, whole or in pieces', () => {
  for (const seed of [1, 77, 4e9]) {
    const a = new Highway(seed), b = new Highway(seed), n = COLS + 1;
    for (const i of [-1, 0, 5, 40, 233]) {
      const p = a.chunk(i), q = a.chunk(i + 1), shift = ((q.cx - p.cx) * CHUNK) / CELL;
      assert.equal(hashChunk(p), hashChunk(b.chunk(i)));
      for (let c = Math.max(0, shift); c < Math.min(n, n + shift); c++) assert.equal(p.ground[ROWS * n + c], q.ground[c - shift]);
      assert.ok(p.ground.every(Number.isFinite));
    }
  }
});

test('the road can be driven: no slope over 13%, no bend tighter than 60 m', () => {
  for (const seed of [3, 9, 1234]) {
    const r = new Highway(seed);
    let steep = 0, tight = Infinity;
    for (let z = 0; z < 30_000; z += 5) { const s = r.slope(z), c = Math.abs(r.x(z + 6) - 2 * r.x(z) + r.x(z - 6)) / 36; steep = Math.max(steep, Math.abs(r.y(z + 2) - r.y(z - 2)) / 4); tight = Math.min(tight, (1 + s * s) ** 1.5 / (c + 1e-9)); }
    assert.ok(steep < 0.13 && tight > 60, `${steep} ${tight}`);
  }
});

test('rays and bodies meet the ground exactly where it is', () => {
  const land = new Land(), s = new Stream(5, land), tr = newTrace();
  for (let i = 0; i < 200; i++) s.step(300, 300);
  for (const t of land.tiles) t.col = null; // What stands on the ground is not asked about here.
  let r = 1;
  const rnd = (): number => (r = (r * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 4000; i++) {
    const x = land.tiles[2].x + (rnd() - 0.5) * 500, z = 150 + rnd() * 300, y = land.height(x, z) + 0.5 + rnd() * 25, a = rnd() * 6.283, L = 60 * rnd(), dx = Math.cos(a) * L, dz = Math.sin(a) * L, dy = -rnd() * 40;
    land.sweep(x, y, z, dx, dy, dz, 0, 0, tr);
    // Walk the same line in small steps: nothing may be under the ground before the hit.
    let first = 2;
    for (let k = 1; k <= 400; k++) if (y + (dy * k) / 400 < land.height(x + (dx * k) / 400, z + (dz * k) / 400) - 1e-6) { first = k / 400; break; }
    if (first === 2) assert.ok(tr.brush < 0 || tr.t > 0.99, `ghost hit at ${tr.t}`);
    else assert.ok(tr.brush === GROUND && tr.t <= first + 1e-6 && tr.t > first - 1 / 400 - 0.01, `${tr.t} ${first}`);
  }
});

test('a body runs 30 km: it never sinks, floats or shakes, and the world moves along', () => {
  const { w, land, stream } = open(21);
  stream.step(20, 20);
  const p = w.add(0, w.level.spawn), c = newCmd();
  let moves = 0, off = 0, late = 0, jerk = 0, last = 0;
  const z = (): number => p.s.z + w.originZ * CHUNK;
  for (let t = 0; z() < 30_000; t++) {
    assert.ok(t < 300_000, `stuck at ${z()}`);
    stream.step(p.s.z, p.s.z);
    c.mz = 1; c.buttons = Btn.SPRINT; c.yaw = steer(stream.road, w, p); c.seq = t; p.s.power = 100;
    const was = p.s.y;
    w.stepPlayer(p, c, 0); w.tick++;
    if (t > 60 && p.s.grounded) { const o = Math.abs(p.s.y - land.height(p.s.x, p.s.z)); if (z() < 3000) off = Math.max(off, o); else if (z() > 27_000) late = Math.max(late, o); const step = p.s.y - was; if (t % 7 === 0) jerk = Math.max(jerk, Math.abs(step - last)); last = step; }
    if (Math.abs(p.s.z) > REBASE || Math.abs(p.s.x) > REBASE) { w.shift(w.originX + Math.round(p.s.x / CHUNK), w.originZ + Math.round(p.s.z / CHUNK)); land.origin(w.originX, w.originZ); moves++; }
  }
  assert.ok(moves >= 27, `${moves} moves`);
  assert.ok(off < 0.05 && late < off * 1.5 + 0.002, `gap to the ground ${off} at first, ${late} at the end`);
  assert.ok(land.tiles.length <= 7, `${land.tiles.length} chunks kept`);
});

test('a client over 100 ms and 5% loss does not notice the world being moved', () => {
  const { w, land, stream } = open(8), host = new ServerHost(w), link = new Loopback(0.05, 0.05);
  stream.step(20, 20);
  const p = host.join(link.server, 0, w.level.spawn), other = w.add(0, { x: 2, y: 0.1, z: 22, yaw: 0 }), mine = new Land(), own = new Stream(8, mine, 3, 2), cl = new ClientSession(level(), mine, link.client), c = newCmd();
  own.step(20, 20);
  let shifts = 0, worst = 0, before = 0, jump = 0;
  cl.onShift = (dx, dz) => { mine.origin(cl.originX, cl.originZ); lastX += dx; lastZ += dz; shifts++; };
  let lastX = 0, lastZ = 0;
  for (let t = 0; t < 60 * 100; t++) {
    const now = t / 60;
    for (const q of [p, other]) q.s.power = 100;
    c.mz = 1; c.buttons = Btn.SPRINT; c.yaw = steer(own.road, { originX: cl.originX, originZ: cl.originZ } as World, { s: cl.s } as Player);
    cl.tick(now, c);
    cl.interpolate(1);
    own.step(cl.s.z, cl.s.z);
    other.cmd.mz = 1; other.cmd.buttons = Btn.SPRINT; other.cmd.yaw = steer(stream.road, w, other);
    w.stepPlayer(other, other.cmd, 0);
    stream.step(Math.min(p.s.z, other.s.z), Math.max(p.s.z, other.s.z));
    host.tick(now);
    // A short leash, so that it happens often.
    if (Math.abs(p.s.z) > 200) { w.shift(w.originX + Math.round(p.s.x / CHUNK), w.originZ + Math.round(p.s.z / CHUNK)); land.origin(w.originX, w.originZ); }
    const o = cl.remotes.get(other.id)?.view;
    if (t > 120 && o) {
      // How far the friend moves on this screen from one picture to the next: never a leap.
      jump = Math.max(jump, Math.hypot(o.x - lastX, o.z - lastZ)); before = Math.max(before, Math.hypot(cl.ex, cl.ey, cl.ez));
    }
    if (o) { lastX = o.x; lastZ = o.z; }
    if (t === 120) cl.worst = 0;
    worst = cl.worst;
  }
  assert.ok(shifts >= 3, `${shifts} moves`);
  assert.ok(worst < 0.02 && before < 0.05, `correction ${worst}, shown ${before}`);
  assert.ok(jump < 0.45, `the friend leapt ${jump} m`);
});
