import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Btn, Ev, LimbBit, MOVE_NAMES, Move, Op, PREDICTED, originOf, setOrigin } from '../contracts.ts';
import { box, type Level } from '../collide.ts';
import { Buf, ClientSession, Loopback, MAX_SNAPSHOT, ServerHost, TICK_SECONDS, readSelf, writeSelf } from '../net.ts';
import { STATE_KEYS, STATE_U32, newPlayerState } from '../player.ts';
import { newCapsules, poseCapsules } from '../poses.ts';
import { Brains, MAX_BODIES, World, newCmd } from '../world.ts';

const level = (): Level => ({ brushes: [box('sand', 0, -0.5, 0, 250, 1, 250)], anchors: [], spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] });
function setup(rtt: number, loss: number, w = new World(level())) {
  const host = new ServerHost(w), link = new Loopback(rtt / 2, loss), me = host.join(link.server, 0, w.level.spawn);
  const c = new ClientSession(w.level, w.col, link.client), cmd = newCmd();
  let t = 0;
  const step = (n: number, each?: (i: number) => void) => { for (let i = 0; i < n; i++) { each?.(i); c.tick(t, cmd); cmd.op = 0; host.tick(t); t += TICK_SECONDS; } };
  step(60);
  return { w, host, link, me, c, cmd, step };
}

test('a full state survives the wire bit for bit', () => {
  const a = newPlayerState(), b = newPlayerState(), buf = new Buf();
  STATE_KEYS.forEach((k, i) => { a[k] = i < STATE_KEYS.length - STATE_U32 ? Math.fround(i * 1.37 - 20.1) : (0xf0000000 + i * 977) >>> 0; });
  writeSelf(buf, a);
  buf.at = 0;
  readSelf(buf, b);
  assert.deepEqual(b, a);
});

test('predicted events are looked up by type, in any order', () => {
  for (const t of [Ev.JUMP, Ev.FIRE, Ev.CANCEL]) assert.equal(PREDICTED[t], 1);
  for (const t of [Ev.HIT, Ev.SEVER, Ev.TEAR, Ev.SPAWN]) assert.equal(PREDICTED[t], 0);
  assert.equal(MOVE_NAMES[Move.CARRIED], 'CARRIED');
});

test('an op is applied exactly once at 400 ms with 25% loss', () => {
  const r = setup(0.4, 0.25), got: number[] = [], sent: number[] = [];
  const raw = r.w.stepPlayer.bind(r.w);
  r.w.stepPlayer = (p, cmd, back) => { if (cmd.op) got.push(cmd.opArg); raw(p, cmd, back); };
  for (let k = 1; k <= 25; k++) { r.cmd.op = Op.PING; r.cmd.opArg = k; sent.push(k); r.step(7); }
  r.step(2400);
  assert.deepEqual(got, sent);
});

test('possess swaps bodies without leaving anything behind', () => {
  const r = setup(0.1, 0.05), other = r.w.add(0, { x: 20, y: 0, z: 5, yaw: 1 }, Brains.pace);
  r.step(30);
  r.cmd.mz = 1;
  r.step(30);
  r.host.possess(r.host.clients[0], other);
  r.step(60);
  assert.equal(r.c.id, other.id);
  assert.equal(r.me.brain, Brains.pace);
  assert.equal(other.brain, null);
  const before = r.c.corrections;
  r.step(120);
  r.cmd.mz = 0;
  r.step(60);
  assert.ok(r.c.corrections - before < 6);
  assert.ok(Math.hypot(r.c.s.x - other.s.x, r.c.s.z - other.s.z) < 1e-6);
  assert.ok(r.c.remotes.get(r.me.id)?.view.present && !r.c.remotes.get(other.id)?.view.present);
});

test('packets stay in one piece, near bodies come twice as often, ids up to 62 work', () => {
  const w = new World(level()), r = setup(0.1, 0, w);
  for (let i = 1; i < MAX_BODIES; i++) { const a = i * 2.4, d = i % 2 ? 12 + (i % 9) : 60; w.add(1, { x: Math.sin(a) * d, y: 0, z: Math.cos(a) * d, yaw: 0 }, (p, q) => { p.s.ammo0 = 30; p.s.alive = 1; Brains.busy(p, q); }); }
  assert.throws(() => w.add(1, w.level.spawn));
  let worst = 0;
  const send = r.link.server.send;
  r.link.server.send = (d) => { worst = Math.max(worst, d.length); send(d); };
  r.step(400);
  assert.ok(worst <= MAX_SNAPSHOT + 20 && worst > 600, `${worst} bytes`);
  assert.equal([...r.c.remotes.values()].filter((v) => v.view.present).length, MAX_BODIES - 1);
  r.c.interpolate(1);
  for (const v of r.c.remotes.values()) { const p = w.byId(v.view.id)!; assert.ok(Math.hypot(v.view.x - p.s.x, v.view.z - p.s.z) < 6, `body ${v.view.id}`); }
  // A thrown part hits body 62 once, and body 30 is not mistaken for it.
  const q = w.parts[0], d = w.byId(62)!, before = d.integrity[1];
  Object.assign(q, { live: true, owner: 0, origin: 0, bit: LimbBit.LEG_L, mode: 4, by: 0, x: d.s.x, y: d.s.y + 1, z: d.s.z - 0.6, vx: 0, vy: 0, vz: 20, t: 0, power: 5, hitLo: 1 << 30, hitHi: 0 });
  w.step();
  assert.ok(d.integrity[1] < before && q.hitHi === 1 << 30);
});

test('a limb remembers whose it is', () => {
  const s = newPlayerState();
  setOrigin(s, 2, 41, 7); setOrigin(s, 4, 62, 7);
  assert.deepEqual([0, 2, 4].map((i) => originOf(s, i, 7)), [7, 41, 62]);
  setOrigin(s, 2, 7, 7);
  assert.equal(s.foreign, 1 << 4);
  const w = new World(level()), a = w.add(0, w.level.spawn);
  setOrigin(a.s, 2, 9, a.id);
  w.sever(a, LimbBit.ARM_L);
  assert.equal(w.parts.find((q) => q.live && q.bit === LimbBit.ARM_L)!.origin, 9);
});

test('a shot rewound to a tucked moment misses, to a peeking one hits', () => {
  const caps = newCapsules(), p = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, move: 0, height: 1.9, mask: 0xfff, cover: 2, peek: 0, lean: 0, cnx: 0, cnz: -1, cside: 1 };
  poseCapsules(p, caps);
  const tucked = caps[3];
  poseCapsules({ ...p, peek: 1, lean: 1 }, caps);
  assert.ok(caps[3] - tucked > 0.5, 'the head moves out');
  // Tucked behind a pillar, out in the open one moment earlier.
  const w = new World({ ...level(), brushes: [box('sand', 0, -0.5, 0, 250, 1, 250), box('mud', 0, 1.5, 9.2, 0.9, 3, 0.4)] });
  const a = w.add(0, { x: 0.6, y: 0, z: 0, yaw: 0 }), d = w.add(1, { x: 0, y: 0, z: 10, yaw: Math.PI }, Brains.still);
  const shoot = (back: number) => {
    const c = newCmd();
    a.s.prev = 0; a.s.fireCd = 0; a.s.recP = a.s.recY = 0; a.s.ads = 1;
    const hx = d.s.x - 0.62 * -1, n = w.eventCount;
    c.yaw = Math.atan2(hx - 0.6, 10); c.pitch = 0.002; c.buttons = Btn.FIRE | Btn.ADS;
    w.stepPlayer(a, c, back);
    for (let i = 0; i < 12; i++) w.step();
    let hits = 0;
    for (let i = n; i < w.eventCount; i++) hits += Number(w.events[i % 512].type === Ev.HIT);
    return hits;
  };
  d.brain = (q) => { q.s.cover = 2; q.s.cnz = 1; q.s.peek = 1; q.s.lean = -1; };
  for (let i = 0; i < 14; i++) w.step();
  assert.ok(shoot(0) > 0, 'leaning out is hit');
  w.respawn(d);
  for (let i = 0; i < 14; i++) w.step();
  d.brain = (q) => { q.s.cover = 2; q.s.cnz = 1; q.s.peek = q.s.lean = 0; };
  for (let i = 0; i < 4; i++) w.step();
  assert.equal(shoot(0), 0, 'tucked now');
  w.respawn(d); d.brain = (q) => { q.s.cover = 2; q.s.cnz = 1; q.s.peek = 1; q.s.lean = -1; };
  for (let i = 0; i < 14; i++) w.step();
  d.brain = (q) => { q.s.cover = 2; q.s.cnz = 1; q.s.peek = q.s.lean = 0; };
  for (let i = 0; i < 4; i++) w.step();
  assert.ok(shoot(6) > 0, 'but still out as the shooter saw it');
});
