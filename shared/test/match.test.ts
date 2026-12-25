import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HostLoop, type FromHost, type MatchOptions, type ToHost } from '../match.ts';
import { ClientSession, type Transport } from '../net.ts';
import { newCmd } from '../world.ts';

const options: MatchOptions = { mode: 'range', rttMs: 0, lossPct: 0, bots: 0, rules: {}, tuning: {} };

test('the host keeps its own time, however rarely it is woken, and stands still when paused', () => {
  let now = 0, snaps = 0;
  const loop = new HostLoop((m) => { snaps += Number(m.t === 'snap'); }, () => now);
  loop.receive({ t: 'start', gen: 1, options });
  loop.receive({ t: 'pause', on: false });
  loop.wake();
  const t0 = loop.match!.world.tick;
  // Sixty seconds with nobody at the page, on an uneven clock.
  for (let i = 0; now < 60000; i++) { now += 3 + (i * 7) % 11; loop.wake(); }
  assert.ok(Math.abs(loop.match!.world.tick - t0 - 3600) <= 2, `${loop.match!.world.tick - t0} ticks`);
  assert.ok(snaps > 1700);
  // A long stall is not caught up: at most five ticks.
  const t1 = loop.match!.world.tick;
  now += 5000; loop.wake();
  assert.ok(loop.match!.world.tick - t1 <= 5);
  loop.receive({ t: 'pause', on: true });
  const t2 = loop.match!.world.tick;
  for (let i = 0; i < 100; i++) { now += 16; loop.wake(); }
  assert.equal(loop.match!.world.tick, t2);
});

test('a session plays through the worker wire without corrections, and stale packets are ignored', () => {
  let now = 0;
  const inbox: Uint8Array[] = [];
  let gen = 1;
  const loop = new HostLoop((m: FromHost) => { if (m.t === 'snap' && m.gen === gen) inbox.push(new Uint8Array(m.data.slice(0), 0, m.n)); }, () => now);
  const send = (m: ToHost) => loop.receive(m);
  send({ t: 'start', gen, options });
  const link: Transport = {
    send: (d) => { const data = new ArrayBuffer(2048); new Uint8Array(data).set(d); send({ t: 'cmd', gen, data, n: d.length, back: [] }); },
    receive: () => inbox.shift() ?? null,
  };
  const w = loop.match!.world, c = new ClientSession(w.level, w.col, link), cmd = Object.assign(newCmd(), { mz: 1 });
  send({ t: 'pause', on: false });
  for (let i = 0; i < 300; i++) { now += 1000 / 60; cmd.yaw = i / 50; c.tick(i / 60, cmd); loop.wake(); }
  assert.ok(c.ready && c.corrections === 0, `${c.corrections}`);
  assert.ok(Math.hypot(c.s.x - w.players[0].s.x, c.s.z - w.players[0].s.z) < 0.4);
  const data = new ArrayBuffer(2048);
  send({ t: 'cmd', gen: 0, data, n: 40, back: [] });
  assert.ok(loop.match!.host.clients[0].queue.length < 5);
});
