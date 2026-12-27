// The tow rope: hook the ring of a truck driving off, ski behind it, swing out, trip, come up into the bed or onto the tailgate, and all of it the same on the owner's machine over a slow line.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { box, type Level, type Mat } from '../collide.ts';
import { Btn, LimbBit, Move, Rope, placeOf } from '../contracts.ts';
import { CHUNK } from '../frame.ts';
import { Horde, ZKind } from '../horde.ts';
import { Land } from '../land.ts';
import { Match, levelOf } from '../match.ts';
import { ClientSession, type Transport } from '../net.ts';
import { findHook, newHook } from '../player.ts';
import { Stream } from '../stream.ts';
import { TOW, isTowed, towId } from '../tow.ts';
import { Gear, LEDGE, Seat, T } from '../truck.ts';
import { DT } from '../tuning.ts';
import { World, newCmd, type Player } from '../world.ts';

const field = (mat: Mat = 'concrete'): Level => ({ brushes: [box(mat, 0, -0.5, 900, 400, 1, 2400)], anchors: [], spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] });
/** A truck that holds its speed up the field, and somebody behind it. */
function yard(speed: number, mat: Mat = 'concrete', back = 9) {
  const w = new World(field(mat)); w.edge = 4000; const v = w.fleet.add(0, 0, 0, 0), p = w.add(0, { x: 0, y: 0, z: -3 - back, yaw: 0 }), c = newCmd(), at = { speed };
  const step = (n: number, each?: (i: number) => void): void => {
    for (let i = 0; i < n; i++) {
      v.s[T.VZ] = at.speed; v.s[T.VX] = 0; v.s[T.WY] = 0;
      each?.(i); w.stepPlayer(p, c, 0); w.step(); v.s[T.X] = 0;
    }
  };
  return { w, v, p, c, at, step };
}
/** Look at the ring and press the hook. */
function hook(q: ReturnType<typeof yard>, p: Player = q.p): void {
  const r = q.w.fleet.tow(q.v.id, 0, p)!; q.c.yaw = Math.atan2(r.x - p.s.x, r.z - p.s.z); q.c.pitch = Math.atan2(p.s.y + p.s.eye - r.y, Math.hypot(r.x - p.s.x, r.z - p.s.z));
  q.c.buttons = Btn.GRAPPLE; q.step(1); q.c.buttons = 0;
}

test('hook on, ski behind, swing out but not past the side, and come back to the middle', () => {
  const q = yard(4), { p, v, c } = q; q.step(20); hook(q);
  assert.ok(isTowed(p.s.rwho), 'the ring is what it hooks'); q.step(40); assert.equal(p.s.rope, Rope.ATTACHED, 'and it holds without the key');
  for (let k = 0; k < 120; k++) { q.at.speed = 4 + k / 6; q.step(3); }
  const off = (): number => Math.atan2(p.s.x - p.s.rx, p.s.rz - p.s.z), far = (): number => Math.hypot(p.s.x - p.s.rx, p.s.rz - p.s.z);
  assert.equal(p.s.rbit, 0, 'on its feet'); assert.ok(p.s.vz > 21, `${p.s.vz}`); assert.ok(far() < TOW.line + 1.2 && far() > 5, `${far()}`); assert.ok(p.s.y < 0.3, `${p.s.y}`);
  c.mx = 1; let most = 0; q.step(400, () => { most = Math.max(most, Math.abs(off())); });
  assert.ok(most > 0.5 && most < TOW.wide + 0.12, `swung ${((most * 180) / Math.PI).toFixed(0)} degrees`); assert.ok(Math.abs(off()) > 0.35);
  c.mx = 0; q.step(500); assert.ok(Math.abs(off()) < 0.25, `back in the middle: ${off()}`);
});

test('reel in and climb into the bed; with the bed full one hangs on the tailgate until there is room', () => {
  for (const full of [false, true]) {
    const q = yard(15), { p, v, c, w } = q, crew: Player[] = [];
    if (full) for (const k of [Seat.REAR, Seat.LEFT, Seat.RIGHT, Seat.GUNNER]) { const o = w.add(0, { x: 8, y: 0, z: 0, yaw: 0 }); w.fleet.enter(o, v, k); crew.push(o); }
    p.s.vz = 12; hook(q); q.step(60); c.mz = 1; q.step(900);
    assert.equal(p.s.move, Move.SEAT, `${p.s.rope} ${p.s.rlen}`); assert.equal(p.s.rwho, -1);
    if (!full) { assert.ok(placeOf(p.s.seat) >= Seat.GUNNER && placeOf(p.s.seat) <= Seat.REAR); continue; }
    assert.equal(placeOf(p.s.seat), LEDGE); assert.ok(Math.abs(p.s.z - v.s[T.Z]) < 5);
    w.fleet.leave(crew[1]); c.mz = 0; q.step(40); assert.equal(placeOf(p.s.seat), Seat.LEFT);
  }
});

test('gravel throws one down at speed, tarmac does not; on the back the legs pay; the key lets go', () => {
  for (const mat of ['concrete', 'rubble'] as const) {
    const q = yard(18, mat), { p } = q, whole = [...p.integrity]; p.s.vz = 15; hook(q);
    let down = 0; q.step(420, () => { down ||= p.s.rbit; });
    assert.equal(down, mat === 'rubble' ? 1 : 0, mat);
    const hurt = p.integrity.some((k, i) => k < whole[i]); if (mat === 'rubble') assert.ok(hurt, `${p.integrity}`); else assert.ok(!hurt, `${p.integrity}`);
    q.c.buttons = Btn.GRAPPLE; q.step(1); assert.equal(p.s.rope, Rope.IDLE); assert.ok(p.s.stun > 0, 'head over heels'); assert.ok(p.s.alive);
  }
});

test('two at most on one ring, and nobody behind a wreck', () => {
  const q = yard(6), { w, v, p } = q; hook(q); q.step(20);
  const b = w.add(0, { x: 1, y: 0, z: -9, yaw: 0 }), d = w.add(0, { x: -1, y: 0, z: -9, yaw: 0 });
  b.s.rwho = towId(v.id); assert.equal(w.fleet.tow(v.id, 0, d), null); assert.ok(w.fleet.tow(v.id, 0, p)); b.s.rwho = -1; assert.ok(w.fleet.tow(v.id, 0, d));
  v.s[T.DEAD] = 1; assert.equal(w.fleet.tow(v.id, 0, p), null); q.step(2); assert.equal(p.s.rope, Rope.IDLE);
});

test('the dead in the way are knocked aside; a fused one throws one down', () => {
  for (const [kind, down] of [[ZKind.RUNNER, 0], [ZKind.YOKE, 1]]) {
    const q = yard(18), { p, w } = q; w.horde = new Horde(w, 3); w.horde.directorOn = false; p.s.vz = 15; hook(q); q.step(120);
    const z = w.horde.spawn(p.s.x, p.s.y, p.s.z + 0.3, kind)!, hp = z.hp; w.fleet.sweep(p);
    assert.ok(z.hp < hp, `${z.hp} of ${hp}`); assert.equal(p.s.rbit, down);
  }
});

test('from a parked truck, from the front and from too far there is no ring to hook', () => {
  const q = yard(0), { p, w, v } = q, out = newHook(), look = (x: number, z: number): boolean => { p.s.x = x; p.s.z = z; const r = w.fleet.tow(v.id, 0, p)!; p.s.yaw = Math.atan2(r.x - x, r.z - z); p.s.pitch = 0.1; w.lookFrom(p); findHook(p.s, w.col, w.level, w.see(), out, (i) => w.fleet.tow(i, 0, p)); return out.who === towId(v.id); };
  assert.ok(look(0, -12)); assert.ok(!look(0, 12)); assert.ok(!look(0, -40));
});

for (const [rtt, loss] of [[0.1, 0.05]]) test(`half a minute in tow at ${rtt * 1000} ms and ${loss * 100}% loss: nobody is pulled about`, (t) => {
  const open = { seed: 5, trucks: 1 }, m = new Match({ mode: 'open', rttMs: 0, lossPct: 0, bots: 0, open, rules: {}, tuning: {} }), truck = m.world.fleet.list[0];
  let seed = 3, now = 0;
  const rnd = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pipe = (): Transport => {
    const q: [number, Uint8Array][] = []; let last = 0;
    return { send: (d) => { last = Math.max(last, now + rtt / 2 + rnd() * 0.008 + (rnd() < loss ? 0.04 + rtt : 0)); q.push([last, d.slice()]); }, receive: () => (q.length && q[0][0] <= now ? q.shift()![1] : null) };
  };
  const seats = [0, 1].map((seat) => {
    const up = pipe(), down = pipe(), land = new Land(), stream = new Stream(open.seed, land, 3, 2), who = m.attach({ send: down.send, receive: up.receive }, -1, null).player;
    if (!seat) m.world.fleet.enter(who, truck, 0);
    const c = new ClientSession(levelOf('open', undefined, open), land, { send: up.send, receive: down.receive });
    stream.step(40, 40); c.onShift = () => land.origin(c.originX, c.originZ);
    return { c, stream, who, cmd: newCmd() };
  });
  const [ann, bo] = seats; let fast = 0, spikes = 0, worst = 0, held = 0, falls = 0, was = 0, tries = 0;
  for (let i = 0; i < 60 * 45; i++) {
    now = i * DT; m.world.horde && (m.world.horde.directorOn = false); m.tick();
    const o = ann.c.own, k = ann.cmd, b = bo.cmd, s = bo.c.s, slow = i % 900 > 800;
    if (i === 200) { const a = truck.axes; bo.who.s.x = truck.s[T.X] - a[6] * 10; bo.who.s.z = truck.s[T.Z] - a[8] * 10; bo.who.s.y = m.world.floor(bo.who.s.x, truck.s[T.Y] + 2, bo.who.s.z) + 0.1; }
    if (o && i > 330) {
      const a = ann.c.trucks[0].axes, z = o[T.Z] + ann.c.originZ * CHUNK + 9 + Math.hypot(o[T.VX], o[T.VZ]) * 0.7, want = Math.atan2(ann.stream.road.x(z) - o[T.X] - ann.c.originX * CHUNK, z - o[T.Z] - ann.c.originZ * CHUNK);
      k.mx = Math.max(-1, Math.min(1, (want - Math.atan2(a[6], a[8])) * 4)); k.mz = slow ? -0.6 : 1;
      k.drive = 16 | (o[T.GEAR] < Gear.FIRST ? Gear.FIRST : o[T.REV] * 9.55 > 3600 && o[T.SHIFT] <= 0 ? Math.min(Gear.TOP, o[T.GEAR] + 1) : o[T.GEAR]);
    }
    b.buttons = 0; b.mx = i > 700 ? Math.sign(Math.sin(i / 130)) : 0; b.mz = 0;
    const r = bo.c.tow(0);
    if (r && s.rope === Rope.IDLE && i > 260 && s.rcd <= 0 && i % 20 === 0) { b.yaw = Math.atan2(r.x - s.x, r.z - s.z); b.pitch = Math.atan2(s.y + s.eye - r.y, Math.hypot(r.x - s.x, r.z - s.z)); b.buttons = Btn.GRAPPLE; tries++; }
    for (const q of seats) { q.c.tick(now, q.cmd); q.c.interpolate(1); q.stream.step(q.c.s.z, q.c.s.z); }
    if (isTowed(s.rwho) && s.rope === Rope.ATTACHED) held++; if (s.rbit && !was) falls++; was = s.rbit;
    fast = Math.max(fast, isTowed(s.rwho) && s.rope === Rope.ATTACHED ? Math.hypot(s.vx, s.vz) : 0); if (i === 420) bo.c.worst = 0;
    if (i > 420) { const fix = bo.c.worst; if (fix > worst) worst = fix; if (fix > 0.5) spikes++; bo.c.worst = 0; }
  }
  t.diagnostic(`held ${(held / 60).toFixed(0)} s, ${tries} hooks, ${falls} falls, worst correction ${worst.toFixed(3)} m, as fast as ${fast.toFixed(0)} m/s`);
  assert.ok(fast > 15, `only ${fast.toFixed(0)} m/s`); assert.ok(held > 60 * 28, `held ${(held / 60).toFixed(0)} s`); assert.equal(spikes, 0, `worst ${worst.toFixed(2)} m`);
  assert.ok(bo.who.s.mask & LimbBit.LEG_L);
});
