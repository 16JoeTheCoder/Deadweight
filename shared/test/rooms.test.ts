// Several people in one match, broken packets, and the truck's list of actions.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanCode, cleanName, cleanSay, SAY } from '../lobby.ts';
import { Match } from '../match.ts';
import type { Transport } from '../net.ts';
import * as R from '../run.ts';

const quiet = (): Transport & { box: Uint8Array[]; sent: number } => { const box: Uint8Array[] = []; return { box, sent: 0, send() { this.sent++; }, receive: () => box.shift() ?? null }; };
const match = (many = 5) => new Match({ mode: 'road', rttMs: 0, lossPct: 0, bots: 0, seed: 3, online: true, rules: { hurt: true, jams: true, heat: true }, tuning: {}, leg: { seed: 3, node: 0, kind: 'town', act: 1 }, road: { mode: 'road', heat: 0, crew: R.newRun(3, [], many).crew, contract: null, nicknames: {} } });

test('each friend gets the machine of their seat, a sixth included, and leaving gives it back its mind', () => {
  const m = match(6), l = Array.from({ length: 6 }, quiet), c = l.map((t, i) => m.attach(t, i));
  assert.equal(new Set(c.map((q) => q.player.id)).size, 6);
  c.forEach((q, i) => { assert.equal(m.road!.slotOf(q.player), i); assert.equal(q.player.brain, null); });
  for (let i = 0; i < 90; i++) m.tick();
  assert.ok(l.every((t) => t.sent > 20));
  m.detach(c[2]); assert.ok(c[2].player.brain); assert.equal(m.attach(quiet(), 2).player.id, c[2].player.id);
  for (const q of [...m.host.clients]) m.detach(q);
  for (let i = 0; i < 90; i++) m.tick();
});
test('a newcomer gets the best machine, somebody returning their own', () => {
  const m = match(), a = m.attach(quiet(), 0), [, one, two, three, four] = m.road!.crew;
  one.s.mask &= ~4; two.s.power = 20; four.integrity[1] *= 0.5;
  const b = m.attach(quiet()); assert.equal(b.player, three);
  m.detach(b); m.detach(a); assert.equal(m.attach(quiet(), -1, one).player, one);
});
test('random bytes never stop a match', () => {
  const m = match(), a = quiet(); m.attach(a, 0);
  let r = 12345; const next = (): number => (r = (Math.imul(r, 1103515245) + 12345) >>> 0) >>> 16;
  for (let i = 0; i < 4000; i++) { a.box.push(Uint8Array.from({ length: next() % 200 }, () => next() & 255)); if (i % 4 === 0) m.tick(); }
  const { s } = m.host.clients[0].player; assert.ok([s.x, s.y, s.z, s.yaw, s.pitch].every(Number.isFinite));
});
test('nonsense at the truck does nothing', () => {
  const r = R.newRun(9, []), before = R.save(r);
  for (const [op, a] of [['toString', []], ['repair', [-1]], ['repair', [99]], ['repair', [1.5]], ['moveLimb', [0, 0, 0]], ['moveLimb', [0, 9, 1]], ['fit', [0, 'x']], ['rebuild', [0, '__proto__']], ['buyLimb', [0, 99]], ['takeContract', ['toString']], ['repair', 'no'], ['charge', [null]]] as [string, unknown][]) { let ok = true; assert.doesNotThrow(() => { ok = R.work(r, op, a); }, op); assert.equal(ok, false, `${op} ${JSON.stringify(a)}`); }
  assert.equal(R.save(r), before);
  for (const contract of ['toString', '__proto__', 7, {}]) assert.equal(R.load(JSON.stringify({ ...r, contract }))!.contract, null);
  assert.equal(R.load(JSON.stringify({ ...r, parts: [1.5] })), null);
  R.enlist(r, 6); assert.equal(r.crew.length, 6); assert.deepEqual(R.load(R.save(r)), r);
});
test('names and codes', () => { assert.equal(cleanName('<img src=x>  Zoë'), 'img srcx Zoë'); assert.equal(cleanName(7), 'Player'); assert.equal(cleanName('x'.repeat(50)).length, 14); assert.equal(cleanCode(' ab-c9 99zz'), 'ABC999'); });
test('typed messages are one short line', () => { assert.equal(cleanSay('  hi\n\u0000there\u202e '), 'hi there'); assert.equal(cleanSay({}), ''); assert.equal(cleanSay('x'.repeat(500)).length, SAY); });
