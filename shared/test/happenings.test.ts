// What a road trip meets between its stops: where they are, what each does, what it costs on the wire and in a tick, and that a save brings them back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHUNK } from '../frame.ts';
import { networkOf, powerSpot } from '../gen/network.ts';
import { FIRST, FORK_CLEAR, GAP, HERO_CLEAR, HapKind as K, PATH, PIECE_CLEAR, POWER_CLEAR, REPEAT, STOP_CLEAR, happeningsOf } from '../gen/happening-plan.ts';
import { Highway } from '../gen/highway.ts';
import { furnish } from '../gen/roadside.ts';
import { planSetPieces } from '../gen/setpieces.ts';
import { heroesOf } from '../gen/stream-art.ts';
import type { TrackId } from '../gen/tracks.ts';
import { DONE, TOLL, type HapHost, type Happenings } from '../happenings.ts';
import { Land } from '../land.ts';
import { Match, levelOf } from '../match.ts';
import { ClientSession } from '../net.ts';
import { Open } from '../open.ts';

import { cleanOpen } from '../run.ts';
import { T } from '../truck.ts';
import { World, newCmd } from '../world.ts';

const TRACKS: TrackId[] = ['desert', 'europe'];
const roads = (dead: boolean): Highway[] => TRACKS.flatMap((t) => [1, 2, 3, 4, 5, 6, 7, 8].map((s) => new Highway(s * 7919, 'short', false, t, dead)));

test('the plan: 10 to 14 on a Short road, apart, off everything else, no kind twice within 6 km, the same every time', () => {
  for (const dead of [false, true]) for (const road of roads(dead)) {
    const list = happeningsOf(road), net = networkOf(road, road.length), pieces = dead ? planSetPieces(road, road.length) : [];
    assert.ok(list.length >= 10 && list.length <= 14, `${list.length} on ${road.seed}`);
    assert.deepEqual(list, happeningsOf(new Highway(road.seed, 'short', false, road.track, dead)));
    list.forEach((h, i) => {
      assert.ok(h.z >= FIRST && (!i || h.z - list[i - 1].z >= GAP), 'too soon');
      assert.ok(!list.some((q) => q !== h && q.kind === h.kind && Math.abs(q.z - h.z) < REPEAT), 'the same again');
      assert.ok(net.stops.every((s) => Math.abs(h.z - s.z) >= STOP_CLEAR) && net.forks.every((f) => h.z < f.fromZ - FORK_CLEAR || h.z > f.toZ + FORK_CLEAR), 'at a stop or a fork');
      assert.ok(net.stops.every((s) => !s.power || Math.abs(h.z - powerSpot(s, road).z) > POWER_CLEAR), 'where a battery is fetched');
      assert.ok(pieces.every((p) => Math.abs(h.z - p.z) > PIECE_CLEAR) && heroesOf(road).every((q) => Math.abs(h.z - (q.chunk + 0.5) * CHUNK) > HERO_CLEAR), 'at a set piece or a landmark');
      assert.equal(dead ? h.kind >= 8 && h.kind <= 11 : h.kind >= 12, false, 'the wrong mode');
    });
  }
});

test('a way past each: the middle of the road is free of anything solid, and so is the path by the mines', () => {
  for (const dead of [false, true]) for (const road of roads(dead).slice(0, 12)) for (const h of happeningsOf(road)) {
    const c = Math.floor(h.z / CHUNK), cx = Math.round(road.x((c + 0.5) * CHUNK) / CHUNK), list = furnish(road, c, cx).filter((b) => !b.deco);
    // Some line within the tarmac or a shoulder, 2.6 m wide, for the whole length of the chunk.
    const free = (lane: number): boolean => list.every((b) => {
      const z = b.z + c * CHUNK, x = b.x + cx * CHUNK, rx = Math.abs(b.axes[0]) * b.hx + Math.abs(b.axes[3]) * b.hy + Math.abs(b.axes[6]) * b.hz;
      return b.y - b.hy > road.height(x, z) + 3 || b.y + b.hy < road.height(x, z) + 0.12 || Math.abs(x - road.x(z) - lane) > rx + 1.3;
    });
    // The middle itself: a driver who knows of none of this keeps to it, raiders too.
    assert.ok(free(0), `kind ${h.kind} on ${road.seed} at ${h.z}`);
    if (h.kind === K.MINES) assert.ok(free(h.side * PATH), `no path at ${h.z}`);
  }
});

/** A crew put down `far` metres before the first happening of that kind; machines do nothing unless asked. */
function at(kind: number, far: number, dead: boolean, slant = 0) {
  for (let seed = 1; ; seed++) {
    const spec = { seed, trucks: 1, length: 'short' as const, trip: true, dead, track: TRACKS[seed & 1] }, road = new Highway(seed, 'short', false, spec.track, dead), h = happeningsOf(road).find((q) => q.kind === kind);
    if (!h || Math.abs(road.slope(h.z)) < slant) continue;
    const land = new Land(), w = new World(levelOf('open', undefined, spec), land), open = (w.difficulty = 'medium', new Open(w, land, spec)), trip = (open.trip ?? open.dead)!, hap: Happenings = trip.happenings;
    trip.applyCheckpoint({ ...trip.checkpoint, distance: h.z - far });
    const v = w.fleet.list[trip.friendlyIds[0]];
    /** Held where it is put: `off` metres to its side, `dz` along. */
    let hold: [number, number] | null = null;
    const place = (): void => { if (!hold) return; const z = h.z + hold[1], x = road.x(z) + h.side * hold[0]; v.s[T.X] = x - w.originX * CHUNK; v.s[T.Z] = z - w.originZ * CHUNK; v.s[T.VX] = v.s[T.VZ] = 0; };
    const run = (s: number, until?: () => boolean): boolean => { for (let i = 0; i < s * 60; i++) { place(); open.tick(); place(); w.step(); v.hull = Math.max(v.hull, 0.6); if (until?.()) return true; } return !until; };
    return { w, trip, host: trip as HapHost, hap, h, v, run, stay: (off: number, dz: number) => { hold = [off, dz]; place(); }, go: () => { hold = null; }, state: () => ({ phase: hap.phase[h.i], bits: hap.bits[h.i], t: hap.t[h.i] }) };
  }
}
/** Hit whatever it offers, `n` times, from `up` metres above. */
function shoot(g: ReturnType<typeof at>, k: number, n: number): void {
  const a = (g.hap as unknown as { aims: { x: number; y: number; z: number; on: boolean }[] }).aims[k];
  assert.ok(a.on, 'nothing to hit');
  for (let i = 0; i < n; i++) { assert.ok(g.hap.struck(0, a.x, a.y + 9, a.z, 0, -18, 0) < 1, 'missed'); g.hap.hit(); }
}

test('goods by the road pay whoever stops, or runs over them', () => {
  for (const [kind, dead, off, dz, s] of [[K.SMOKE, true, 5, -3, 5], [K.MINES, true, 6.6, 24, 6], [K.SIREN, true, 3, 0, 9], [K.ALARM, true, 3, 0, 6], [K.BUS, true, 3, 0, 8], [K.CONVOY, true, 3, -26, 6]] as const) {
    const g = at(kind, 100, dead), was = g.host.scrap;
    g.run(1); g.stay(off, dz);
    assert.ok(g.run(s, () => g.host.scrap > was), `kind ${kind} paid nothing`);
  }
  const g = at(K.PLANE, 130, true), was = g.host.scrap; g.run(1); g.stay(6, -74); g.run(0.5); assert.equal(g.host.scrap, was + 5); assert.equal(g.state().bits, 1); g.run(1); assert.equal(g.host.scrap, was + 5, 'once only');
  const f = at(K.TANKER, 100, true); f.run(1); f.v.s[T.FUEL] = 0.3; f.stay(2, 0); f.run(20, () => f.v.s[T.FUEL] > 0.6); assert.ok(f.v.s[T.FUEL] > 0.6, `fuel ${f.v.s[T.FUEL]}`);
});

test('the tanker serves a truck in the far lane, and no place keeps a crew for good', () => {
  const f = at(K.TANKER, 100, true); f.run(1); f.v.s[T.FUEL] = 0.3; f.stay(-2.5, -1); f.run(12, () => f.state().phase === DONE); assert.equal(f.state().phase, DONE); assert.ok(f.v.s[T.FUEL] > 0.6);
  const g = at(K.TANKER, 100, true); g.run(1); g.v.s[T.FUEL] = 0.3; g.stay(-9, -1); g.run(2); assert.equal(g.hap.limit, 0); g.run(31); assert.equal(g.hap.limit, Infinity);
});

test('where the road runs aslant a halt level with it still counts, and no machine waits for ever', () => {
  const f = at(K.TANKER, 100, true, 0.6); f.run(1); f.v.s[T.FUEL] = 0.3; f.stay(0, 0); f.run(20, () => f.v.s[T.FUEL] > 0.6); assert.ok(f.v.s[T.FUEL] > 0.6, `fuel ${f.v.s[T.FUEL]}`);
  // Nothing to be had, for whatever reason: it goes on all the same.
  const g = at(K.TANKER, 100, true); g.run(1); (g.hap as unknown as { halted: () => boolean }).halted = () => false; g.v.s[T.FUEL] = 0.3;
  assert.ok(g.run(90, () => { g.v.s[T.FUEL] = 0.3; return g.v.s[T.Z] + g.w.originZ * CHUNK > g.h.z + 40; }), 'still there');
});

test('the toll: paid it drops and they stay calm; the winch drops it too, and they do not', () => {
  const g = at(K.TOLL, 100, false); g.run(1); g.host.scrap = 40; g.stay(0, -9);
  assert.ok(g.run(6, () => g.state().phase === 2)); assert.equal(g.host.scrap, 40 - TOLL); assert.equal(g.state().bits, 1);
  const q = at(K.TOLL, 100, false); q.run(1); shoot(q, 0, 3); q.run(0.1); assert.equal(q.state().phase, 2); assert.equal(q.state().bits, 4);
});

test('what is shot breaks: turret, nest, tanker, mines, bus', () => {
  const t = at(K.TURRET, 60, true); t.run(1); shoot(t, 0, 14); t.run(0.1); assert.equal(t.state().phase, 2);
  const n = at(K.NEST, 110, true), was = n.host.scrap; n.stay(0, -110); n.run(1); shoot(n, 9, 4); assert.equal(n.state().phase, DONE); assert.ok(n.host.scrap > was);
  const f = at(K.TANKER, 100, true); f.run(1); shoot(f, 0, 4); assert.equal(f.state().bits & 1, 1);
  const m = at(K.MINES, 60, true); m.run(1); shoot(m, 2, 1); assert.equal(m.state().bits, 4);
  const b = at(K.BUS, 60, true), live = (): number => b.w.horde!.list.filter((z) => z.live).length; b.run(1); const n0 = live(); shoot(b, 0, 5); b.run(0.2); assert.equal(b.state().phase, 2); assert.ok(live() > n0 + 4, 'nobody came out');
});

test('mines go off under a truck that takes the middle, and not under one on the path', () => {
  const g = at(K.MINES, 60, true); g.run(1); g.stay(PATH, 0); g.run(0.5); assert.equal(g.state().bits, 0);
  g.stay(0.3, -3); g.run(0.2); assert.notEqual(g.state().bits, 0);
});

test('a save keeps what is over; an old one, or a spoilt one, still loads', () => {
  const g = at(K.TURRET, 60, true); g.run(1); g.hap.phase[g.h.i] = DONE;
  const cp = { ...g.trip.checkpoint, happened: g.hap.saved() };
  assert.deepEqual(cp.happened, [g.h.i]);
  g.trip.applyCheckpoint(cp); assert.equal(g.state().phase, DONE);
  const old = { ...cp } as Partial<typeof cp>; delete old.happened;
  g.trip.applyCheckpoint(old as typeof cp); assert.equal(g.state().phase, 0);
  assert.deepEqual(cleanOpen(cp)!.happened, [g.h.i]); assert.ok(cleanOpen(old)); assert.equal(cleanOpen({ ...cp, happened: [-1, 'x'] })!.happened, undefined);
});

for (const dead of [false, true]) test(`on the wire, ${dead ? 'the dead' : 'raiders'}: nothing when none is near, the client sees the same, under 20 KB/s at every one`, () => {
  const m = new Match({ mode: 'open', rttMs: 0, lossPct: 0, bots: 0, rules: { hurt: true }, tuning: {}, difficulty: 'medium', open: { seed: 9, trucks: 1, length: 'short', trip: true, dead, track: 'desert' } });
  const w = m.world, trip = (m.open!.trip ?? m.open!.dead)!, c = new ClientSession(w.level, w.col, m.link.client), cmd = newCmd();
  const step = (n: number): void => { for (let i = 0; i < n; i++) { c.tick(m.now, cmd); m.tick(); } };
  step(60); assert.equal(trip.happenings.near, -1); assert.equal(c.happening.i, -1);
  let worst = 0, cost = 0, ticks = 0; const raw = trip.happenings.tick.bind(trip.happenings);
  trip.happenings.tick = (a, b) => { const t = performance.now(); raw(a, b); cost += performance.now() - t; ticks++; };
  for (const h of trip.happenings.plan) {
    trip.applyCheckpoint({ ...trip.checkpoint, distance: h.z - 90 }); step(90);
    m.link.down.bytes = 0; step(300);
    worst = Math.max(worst, m.link.down.bytes / 5 / 1024);
    const i = trip.happenings.near; step(3); assert.equal(c.happening.i, i); assert.ok(Math.abs(c.happening.phase - trip.happenings.phase[i]) <= 1);
  }
  console.log(`worst ${worst.toFixed(1)} KB/s; ${(cost / ticks).toFixed(4)} ms a tick`);
  assert.ok(worst < 20, `${worst} KB/s`); assert.ok(cost / ticks < 0.1, `${cost / ticks} ms`);
});
