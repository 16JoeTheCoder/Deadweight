import { slowness } from './machine.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { box, Collider, newTrace, type Brush, type Level } from '../collide.ts';
import { COMPOUND } from '../compound.ts';
import { YARD } from '../yard.ts';
import { nextSeed, rand } from '../math.ts';
import { LinkKind, Nav, PathQuery, arrived, steer } from '../nav.ts';
import { Btn } from '../contracts.ts';
import { copyState, newPlayerState } from '../player.ts';
import { World, newCmd } from '../world.ts';

const FRESH = newPlayerState();

let seed = 1;
const rnd = () => { seed = nextSeed(seed); return rand(seed); };
const NAMES = Object.keys(LinkKind);
/** The world puts anyone further out than this back at the spawn. */
const EDGE = 138;

/** Boxes, walls, blocks and ramps thrown about, turned and overlapping. */
function field(size: number, n: number, s: number): Level {
  seed = s;
  const b = [box('sand', 0, -0.5, 0, size, 1, size)];
  while (b.length < n) {
    const x = (rnd() - 0.5) * (size - 8), z = (rnd() - 0.5) * (size - 8), k = rnd(), yaw = rnd() < 0.4 ? rnd() * 3 : 0;
    if (k < 0.5) { const h = 0.3 + rnd() * 2.6; b.push(box('wood', x, h / 2, z, 0.6 + rnd() * 3, h, 0.6 + rnd() * 3, { yaw })); }
    else if (k < 0.7) b.push(box('mud', x, 1.6, z, 4 + rnd() * 8, 3.2, 0.4, { yaw: rnd() < 0.5 ? Math.PI / 2 : 0 }));
    else if (k < 0.9) { const h = 3 + rnd() * 5; b.push(box('concrete', x, h / 2, z, 4 + rnd() * 6, h, 4 + rnd() * 6, { yaw })); }
    else b.push(box('wood', x, 0.8, z, 2.5, 0.3, 6, { yaw, pitch: 0.3 }));
  }
  return { brushes: b, anchors: [], spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] };
}
/** Houses of one or two floors with doors, windows and outside stairs, and loose props between them. */
function town(size: number, n: number, s: number): Level {
  seed = s;
  const b: Brush[] = [box('sand', 0, -0.5, 0, size, 1, size)];
  const put = (x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0) => b.push(box('mud', x, y + h / 2, z, w, h, d, { yaw }));
  while (b.length < n * 0.72) {
    const cx = Math.round((rnd() - 0.5) * (size - 40)), cz = Math.round((rnd() - 0.5) * (size - 40)), w = 8 + rnd() * 6, d = 8 + rnd() * 6, storeys = rnd() < 0.5 ? 1 : 2;
    for (let f = 0; f < storeys; f++) {
      const y = f * 3.4;
      for (const side of [-1, 1]) {
        const at = (rnd() - 0.5) * (w - 4), z = cz + (side * d) / 2, x = cx + (side * w) / 2, m = (rnd() - 0.5) * (d - 4);
        put(cx + (at - 0.75 - w / 2) / 2, y, z, at - 0.75 + w / 2, 3.1, 0.3); put(cx + (at + 0.75 + w / 2) / 2, y, z, w / 2 - at - 0.75, 3.1, 0.3); put(cx + at, y + 2.3, z, 1.5, 0.8, 0.3);
        if (f) put(cx + at, y, z, 1.5, 1.05, 0.3);
        put(x, y, cz + (m - 0.6 - d / 2) / 2, 0.3, 3.1, d / 2 + m - 0.6); put(x, y, cz + (m + 0.6 + d / 2) / 2, 0.3, 3.1, d / 2 - m - 0.6);
        put(x, y, cz + m, 0.3, 1.05, 1.2); put(x, y + 2.1, cz + m, 0.3, 1, 1.2);
      }
      put(cx, y + 3.1, cz, w + 0.3, 0.3, d + 0.3);
    }
    for (let i = 0; i < 12; i++) put(cx + w / 2 + 1.2, 0, cz - d / 2 + i * 0.36, 1.6, 0.283 * (i + 1), 0.36);
    put(cx + w / 2 + 1.2, 0, cz - d / 2 + 5.12, 1.6, 3.4, 1.8);
  }
  while (b.length < n) put((rnd() - 0.5) * (size - 8), 0, (rnd() - 0.5) * (size - 8), 0.7 + rnd() * 2.4, 0.5 + rnd() * 1.3, 0.7 + rnd() * 1.2, rnd() * 3);
  return { brushes: b, anchors: [], spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] };
}

const build = (level: Level) => new Nav(level, new Collider(level.brushes));
const LEVELS: [string, Level][] = [['compound', COMPOUND], ['yard', YARD], ['box field', field(60, 120, 9)], ['town', town(300, 2500, 4)]];
const NAVS = LEVELS.map(([, l]) => build(l));

/** Walks one body about with ordinary input only. */
function walker(level: Level, nav: Nav) {
  const w = new World({ ...level, dummies: [], resupply: undefined }), p = w.add(0, { x: 0, y: 0, z: 0, yaw: 0 }), c = newCmd();
  return {
    put(a: number) { w.respawn(p); Object.assign(p.s, { x: nav.x[a], y: nav.y[a], z: nav.z[a] }); c.buttons = 0; },
    /** A flight may first have to wait for the winch. */
    follow(a: number, b: number, kind: number, ticks = kind === LinkKind.GRAPPLE ? 540 : 180) {
      for (let i = 0; i < ticks; i++) {
        steer(nav, a, b, kind, p.s, c);
        w.stepPlayer(p, c, 0);
        if (arrived(nav, b, p.s)) return true;
      }
      return false;
    },
  };
}

LEVELS.forEach(([name, level], v) => test(`${name}: the real physics can follow the links`, (t) => {
  const nav = NAVS[v], body = walker(level, nav), all = new Array(7).fill(0), tried = new Array(7).fill(0), ok = new Array(7).fill(0);
  for (const k of nav.kind) all[k]++;
  seed = 77;
  for (let a = 0; a < nav.n; a++) {
    if (Math.max(Math.abs(nav.x[a]), Math.abs(nav.z[a])) > EDGE) continue;
    for (let l = nav.start[a]; l < nav.start[a + 1]; l++) {
      const k = nav.kind[l], b = nav.to[l];
      if (rnd() > (k === LinkKind.WALK ? 2500 : 4000) / all[k] || Math.max(Math.abs(nav.x[b]), Math.abs(nav.z[b])) > EDGE) continue;
      tried[k]++;
      body.put(a);
      if (body.follow(a, b, k)) ok[k]++;
    }
  }
  t.diagnostic(`${nav.n} nodes, ${nav.covers.length} covers; ${NAMES.map((q, k) => `${q} ${all[k]} (${ok[k]}/${tried[k]})`).join(', ')}`);
  for (let k = 0; k < 7; k++) if (tried[k]) assert.ok(ok[k] / tried[k] >= (k >= LinkKind.WALLRUN ? 0.9 : tried[k] < 50 ? 0.95 : 0.98), `${NAMES[k]} ${ok[k]}/${tried[k]}`);
}));

LEVELS.forEach(([name, level], v) => test(`${name}: whole paths can be walked`, (t) => {
  const nav = NAVS[v], body = walker(level, nav), q = new PathQuery(nav);
  let found = 0, done = 0, ropes = 0;
  seed = 5;
  for (let i = 0; i < 4000 && found < 120; i++) {
    const a = Math.floor(rnd() * nav.n), b = Math.floor(rnd() * nav.n);
    if (!nav.byFoot[a] || Math.max(Math.abs(nav.x[a]), Math.abs(nav.z[a]), Math.abs(nav.x[b]), Math.abs(nav.z[b])) > EDGE) continue;
    q.begin(a, b, (i & 1) === 1);
    while (q.step(200) === 1);
    if (q.state !== 2) continue;
    found++;
    assert.equal(q.nodes[0], a);
    if (q.length < 256) assert.equal(q.nodes[q.length - 1], b);
    body.put(a);
    let good = true;
    for (let k = 1; k < q.length && good; k++) { good = body.follow(q.nodes[k - 1], q.nodes[k], q.kinds[k]); if (q.kinds[k] === LinkKind.GRAPPLE) ropes++; }
    if (good) done++;
  }
  t.diagnostic(`${done}/${found} paths, ${ropes} grapples`);
  // The box field is a mess of turned, overlapping boxes; a brain has to look for a new way there now and then.
  assert.ok(found >= 20 && done / found >= (name === 'box field' ? 0.88 : 0.97), `${done}/${found}`);
}));

LEVELS.forEach(([name, level], v) => test(`${name}: nodes cover the floor`, (t) => {
  const nav = NAVS[v], h = name === 'compound' ? 31 : name === 'box field' ? 29 : name === 'yard' ? 73 : 140;
  let all = 0, near = 0, foot = 0, rope = 0;
  seed = 3;
  for (let i = 0; i < 5000; i++) {
    const x = (rnd() * 2 - 1) * h, z = (rnd() * 2 - 1) * h;
    for (let y = nav.floorAt(x, 60, z, 80); y > -0.3; y = nav.floorAt(x, y - 0.4, z, 80)) {
      all++;
      const n = nav.nearest(x, y, z);
      if (n < 0 || Math.hypot(nav.x[n] - x, nav.z[n] - z) > 1.5 || !nav.corner(x, y, z, nav.x[n], nav.y[n], nav.z[n])) continue;
      near++; foot += nav.byFoot[n]; rope += nav.byRope[n];
    }
  }
  const pc = (q: number) => `${((q / all) * 100).toFixed(1)}%`;
  t.diagnostic(`${all} floor points: ${pc(near)} walk to a node within 1.5 m; from the spawn ${pc(foot)} on foot, ${pc(rope)} with a rope`);
  assert.ok(near / all > 0.98);
  assert.equal(nav.byFoot[nav.nearest(level.spawn.x, level.spawn.y, level.spawn.z)], 1);
}));

LEVELS.forEach(([name, level], v) => test(`${name}: a press at a cover point takes that cover`, (t) => {
  const w = new World(level), p = w.add(0, level.spawn), c = newCmd(), all = NAVS[v].covers, step = Math.max(1, Math.floor(all.length / 300));
  let tried = 0, took = 0;
  for (let i = 0; i < all.length; i += step) {
    const k = all[i];
    copyState(p.s, FRESH); Object.assign(p.s, { x: k.x, y: k.y, z: k.z });
    c.yaw = Math.atan2(k.fx, k.fz);
    for (let n = 0; n < 40; n++) { c.buttons = n ? 0 : Btn.COVER; w.stepPlayer(p, c, 0); }
    tried++; took += Number(p.s.cover === k.kind && Math.hypot(p.s.x - k.x, p.s.z - k.z) < 0.5);
  }
  t.diagnostic(`${took} of ${tried}`);
  assert.ok(took > tried * 0.97, `${took} of ${tried}`);
}));

LEVELS.forEach(([name, level], v) => test(`${name}: cover points match the player's cover rule`, (t) => {
  const nav = NAVS[v], col = new Collider(level.brushes), tr = newTrace();
  let low = 0;
  for (const c of nav.covers) {
    const ray = (shift: number, up: number, far: number) => col.sweep(c.x + c.fz * shift, c.y + up, c.z - c.fx * shift, c.fx * far, 0, c.fz * far, 0, 0, tr).brush >= 0;
    const at = `${c.x} ${c.y} ${c.z}`;
    assert.ok(Math.abs(Math.hypot(c.fx, c.fz) - 1) < 1e-6 && c.node >= 0 && c.node < nav.n, at);
    assert.ok(ray(0, 1, 0.9) && Math.abs(tr.ny) < 0.3 && tr.nx * c.fx + tr.nz * c.fz < -0.9, `${at}: wall`);
    assert.ok(tr.t * 0.9 > 0.4 && tr.t * 0.9 < 0.56, `${at}: gap ${tr.t * 0.9}`);
    assert.ok(ray(-0.27, 1, 0.9) && ray(0.27, 1, 0.9), `${at}: width`);
    assert.ok(!col.sweep(c.x, c.y + 0.96, c.z, 0, 0.001, 0, 0.4, 0.55, tr).stuck, `${at}: inside something`);
    if (c.kind === 1) { low++; assert.ok(c.side === 0 && !ray(0, 1.55, 1.4), `${at}: low`); continue; }
    assert.ok(ray(0, 1.55, 0.9) && ray(0.26 * c.side, 1.55, 0.9) && !ray(0.8 * c.side, 1.55, 1.4), `${at}: high`);
  }
  t.diagnostic(`${low} low, ${nav.covers.length - low} high`);
  assert.ok(nav.covers.length > 50);
  const out: number[] = [], n = nav.coversNear(level.spawn.x, level.spawn.z, 20, out);
  assert.deepEqual(out.slice(0, n).sort((a, b) => a - b), nav.covers.flatMap((c, i) => (Math.hypot(c.x - level.spawn.x, c.z - level.spawn.z) <= 20 ? [i] : [])));
}));

const SLOW = slowness();
test('building is quick and always gives the same answer', (t) => {
  for (const [v, most] of [[0, 160], [3, 420]]) {
    const again = [1, 2, 3, 4].map(() => build(LEVELS[v][1])), ms = again.map((q) => q.buildMs);
    t.diagnostic(`${LEVELS[v][0]}: ${ms.map((q) => q.toFixed(0)).join(', ')} ms`);
    assert.ok(Math.min(...ms) < most * SLOW, `${ms} at ${SLOW.toFixed(2)}`);
    for (const k of ['x', 'y', 'z', 'start', 'to', 'kind', 'cost', 'region', 'covers'] as const) assert.deepEqual(again[0][k], NAVS[v][k], k);
  }
});

test('searching stays inside its budget', (t) => {
  for (const [name, v] of [['compound', 0], ['town', 3]] as const) {
    const nav = NAVS[v], q = new PathQuery(nav);
    let ms = 0, steps = 0;
    seed = 11;
    for (let i = 0; i < 300; i++) {
      q.begin(Math.floor(rnd() * nav.n), Math.floor(rnd() * nav.n), i % 2 === 1);
      const t0 = performance.now();
      while (q.state === 1) { q.step(200); steps++; }
      ms += performance.now() - t0;
    }
    t.diagnostic(`${name}: step(200) takes ${(ms / steps).toFixed(3)} ms, ${(steps / 300).toFixed(1)} steps a search`);
    assert.ok(ms / steps < 0.2 * SLOW);
  }
});
