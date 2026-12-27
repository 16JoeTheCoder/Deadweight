// Slice 19, Stage 1: roadblocks at night: where they are, ramming one, pushing through one, searching one, and none by day.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHUNK } from '../frame.ts';
import { Highway } from '../gen/highway.ts';
import { happeningsOf } from '../gen/happening-plan.ts';
import { networkOf } from '../gen/network.ts';
import { roadblocksOf } from '../gen/roadblock-plan.ts';
import { furnish } from '../gen/roadside.ts';
import { Broke } from '../contracts.ts';
import { Match } from '../match.ts';
import { BLOCK, BlockState } from '../roadblocks.ts';
import { Mount, Up, packUp } from '../upgrades.ts';
import { Gear, Seat, T } from '../truck.ts';

test('one every 8 to 15 km, never at a stop or on top of another place, shoulders only', () => {
  let n = 0;
  for (const dead of [false, true]) for (const track of ['desert', 'europe'] as const) for (const length of ['short', 'long'] as const) for (let seed = 1; seed < 9; seed++) {
    const road = new Highway(seed, length, false, track, dead), list = roadblocksOf(road), net = networkOf(road, road.length); n += list.length;
    assert.ok(list.length >= 1, `${track} ${seed} ${length}: none`);
    list.forEach((b, i) => {
      const c = Math.floor(b.z / CHUNK); assert.ok(!net.stopAt(c));
      if (i) { const gap = b.z - list[i - 1].z; assert.ok(gap >= 8000 && gap < 15500, `${gap}`); }
      assert.ok(happeningsOf(road).every((h) => Math.abs(h.z - b.z) > 120));
      if (length === 'long') return;
      const cx = Math.round(road.x((c + 0.5) * CHUNK) / CHUNK);
      for (const q of furnish(road, c, cx)) if (q.solid && q.hy > 0.3 && Math.abs(c * CHUNK + q.z - b.z) < 12) { const z = c * CHUNK + q.z; assert.ok(Math.abs(cx * CHUNK + q.x - road.x(z)) - q.hx > 6.6, `${track} ${seed}: ${b.kind} reaches onto the tarmac`); }
    });
  }
  assert.ok(n > 60);
});

function trip(dead: boolean, seed = 7, far = 400) {
  const m = new Match({ mode: 'open', rttMs: 0, lossPct: 0, bots: 0, open: { seed, trucks: 1, dead, track: 'desert', trip: true, length: 'short' }, rules: { hurt: true }, tuning: {} }), w = m.world;
  const t = (m.open!.dead ?? m.open!.trip)!; t.happenings.restore(t.happenings.plan.map((h) => h.i));
  m.control({ k: 'give', block: 0, far, calm: true }); return { m, w, t, b: t.roadblocks };
}

test('it stands when the crew is 400 m away, three cars and two fires; by day the road is open', () => {
  const { m, b, w, t } = trip(true); for (let i = 0; i < 40; i++) m.tick();
  assert.equal(b.up, 0); assert.equal(b.cars.length, 3); assert.equal(w.flares.list.filter((f) => f.live).length, 2);
  for (let i = 0; i < 200; i++) m.tick();
  for (const f of w.flares.list) if (f.live) assert.ok(Math.abs(f.y - t.road.y(b.plan[0].z - 5)) < 1.5, 'the fires lie on the road, though its ground is not there yet');
  const day = trip(true); day.b.always = false; day.b.restore(0); for (let i = 0; i < 40; i++) day.m.tick();
  assert.equal(day.b.up, -1);
});

test('rammed at full speed it opens, and costs the front of the truck; a low plough halves that', () => {
  const cost: number[] = [];
  for (const plough of [0, 1]) {
    const { m, b, t, w } = trip(true), v = w.fleet.list[t.friendlyIds[0]]; for (let i = 0; i < 75; i++) m.tick();
    assert.equal(b.up, 0); for (const id of v.seats) if (id >= 0) w.fleet.leave(w.byId(id)!, true);
    const z0 = b.plan[0].z, at = () => v.s[T.Z] + t.land.originZ * CHUNK; let jump = 0;
    const { road, land } = t, up = v.s[T.Y] - road.y(at());
    v.s[T.Z] += z0 - at() - 16; v.s[T.X] = road.x(at()) - land.originX * CHUNK; v.s[T.Y] = road.y(at()) + up;
    if (plough) { v.kit[Mount.BUMPER] = packUp(Up.PLOUGH, 1); v.s[T.PLOUGH] = 1; }
    v.s[T.VX] = v.axes[6] * 25; v.s[T.VZ] = v.axes[8] * 25; v.s[T.VY] = 25 * (road.y(at() + 1) - road.y(at())); const y = v.s[T.Y], was = w.fleet.state(v, Broke.RADIATOR);
    for (let i = 0; i < 180; i++) { m.tick(); jump = Math.max(jump, v.s[T.Y] - y); }
    cost.push(w.fleet.state(v, Broke.RADIATOR) - was); console.log(`plough ${plough}: ${(at() - z0).toFixed(1)} m past, up ${jump.toFixed(2)} m, radiator ${cost.at(-1)!.toFixed(2)}, lamps ${v.s[T.LAMP_L].toFixed(2)} ${v.s[T.LAMP_R].toFixed(2)}, engine ${w.fleet.state(v, 0).toFixed(2)} hull ${v.hull.toFixed(2)}`);
    assert.ok(at() - z0 > 0, 'through'); assert.ok(b.cars.some((c) => Math.abs(c.s[T.Z] + t.land.originZ * CHUNK - z0) > 3), 'pushed away');
  }
  assert.ok(cost[0] > 0.3 && cost[0] < 0.8, `${cost[0]}`); assert.ok(cost[1] < cost[0] * 0.65, `${cost}`);
});

test('standing beside it searches it: scrap, flares, and company', () => {
  for (const dead of [true, false]) {
    const { m, b, t, w } = trip(dead, 7, 14), v = w.fleet.list[t.friendlyIds[0]]; b.always = true;
    m.control({ k: 'give', block: 0, far: 400 }); for (let i = 0; i < 75; i++) m.tick();
    for (const id of v.seats) if (id >= 0) w.fleet.leave(w.byId(id)!, true);
    v.s[T.Z] += b.plan[0].z - (v.s[T.Z] + t.land.originZ * CHUNK) - 12; v.s[T.GEAR] = Gear.N; const scrap = t.scrap, foes = w.horde ? w.horde.aliveCount : w.players.filter((p) => p.team === 1).length;
    for (let i = 0; i < 60 * (BLOCK.search + 7); i++) m.tick();
    assert.ok(b.paid, `${dead}: searched ${b.searched}`); assert.ok(t.scrap >= scrap + BLOCK.scrap);
    assert.ok((w.horde ? w.horde.aliveCount : w.players.filter((p) => p.team === 1).length) > foes, 'somebody came');
  }
  assert.ok(Seat && BlockState);
});
