// Two people in one truck, both on a slow line where a lost packet holds up all behind it: the one beside the driver must not see the truck halt and leap.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHUNK } from '../frame.ts';
import { Land } from '../land.ts';
import { Match, levelOf } from '../match.ts';
import { ClientSession, type Transport } from '../net.ts';
import { Stream } from '../stream.ts';
import { Gear, T } from '../truck.ts';
import { DT } from '../tuning.ts';
import { newCmd } from '../world.ts';

for (const [rtt, loss, limit] of [[0.1, 0.05, 0.3], [0.15, 0.03, 0.45]]) test(`the rider sees a smooth truck while the driver plays at ${rtt * 1000} ms and ${loss * 100}% loss`, () => {
  const open = { seed: 5, trucks: 1 }, m = new Match({ mode: 'open', rttMs: 0, lossPct: 0, bots: 0, open, rules: {}, tuning: {} }), truck = m.world.fleet.list[0];
  let seed = 3, now = 0;
  const rnd = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pipe = (): Transport => {
    const q: [number, Uint8Array][] = []; let last = 0;
    return { send: (d) => { last = Math.max(last, now + rtt / 2 + rnd() * 0.008 + (rnd() < loss ? 0.04 + rtt : 0)); q.push([last, d.slice()]); }, receive: () => (q.length && q[0][0] <= now ? q.shift()![1] : null) };
  };
  const seats = [0, 1].map((seat) => {
    const up = pipe(), down = pipe(), land = new Land(), stream = new Stream(open.seed, land, 3, 2, 'short');
    m.world.fleet.enter(m.attach({ send: down.send, receive: up.receive }, -1, null).player, truck, seat);
    const c = new ClientSession(levelOf('open', undefined, open), land, { send: up.send, receive: down.receive });
    stream.step(40, 40); c.onShift = () => land.origin(c.originX, c.originZ);
    return { c, stream, cmd: newCmd() };
  });
  const [ann, bo] = seats;
  let last = 0, worst = 0, seen = 0;
  for (let t = 0; t < 60 * 40; t++) {
    now = t * DT; m.tick();
    const o = ann.c.own, k = ann.cmd;
    if (o) {
      const a = ann.c.trucks[0].axes, z = o[T.Z] + ann.c.originZ * CHUNK + 9 + Math.hypot(o[T.VX], o[T.VZ]) * 0.7, want = Math.atan2(ann.stream.road.x(z) - o[T.X] - ann.c.originX * CHUNK, z - o[T.Z] - ann.c.originZ * CHUNK);
      k.mx = Math.max(-1, Math.min(1, (want - Math.atan2(a[6], a[8])) * 4)); k.mz = 1;
      k.drive = 16 | (o[T.GEAR] < Gear.FIRST ? Gear.FIRST : o[T.REV] * 9.55 > 3600 && o[T.SHIFT] <= 0 ? Math.min(Gear.TOP, o[T.GEAR] + 1) : o[T.GEAR]);
    }
    for (const s of seats) { s.c.tick(now, s.cmd); s.c.interpolate(1); s.stream.step(s.c.s.z, s.c.s.z); }
    const n = bo.c.trucks[0].now, z = n[2] + bo.c.originZ * CHUNK;
    if (t > 600) { if (last) worst = Math.max(worst, Math.abs(z - last - n[9] * DT)); seen++; last = z; }
  }
  assert.ok(truck.s[T.VZ] > 20 && seen > 1000, `only ${truck.s[T.VZ].toFixed(1)} m/s`);
  assert.ok(ann.c.truckWorst < 0.05, `driver put right by ${ann.c.truckWorst}`);
  assert.ok(worst < limit, `the truck leapt ${worst.toFixed(2)} m for its rider`);
});
