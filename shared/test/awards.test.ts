// The awards at the end of a run: one each, all different, from what was really done.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Ev, Note } from '../contracts.ts';
import { Match } from '../match.ts';
import { AWARDS, Stat } from '../tally.ts';

const trip = (): Match => new Match({ mode: 'open', rttMs: 0, lossPct: 0, bots: 0, rules: { hurt: true }, tuning: {}, open: { seed: 7, trucks: 1, length: 'short', trip: true, dead: true } });

test('everybody gets one award, no two the same, and people choose first', () => {
  const m = trip(), w = m.world, t = w.tally!;
  for (let i = 0; i < 60 * 60; i++) m.tick();
  const people = w.players.filter((p) => !p.brain && p.team === 0), won = t.awards();
  assert.ok(people.length && won.length > people.length);
  assert.equal(new Set(won.map((a) => a.id)).size, won.length);
  assert.equal(new Set(won.map((a) => a.award)).size, won.length);
  for (const [i, p] of people.entries()) assert.equal(won[i].id, p.id);
});

test('what stands out is what is rewarded, and all of it reaches the page', () => {
  const m = trip(), w = m.world, t = w.tally!, me = w.players.find((p) => !p.brain)!;
  for (let i = 0; i < 60; i++) m.tick();
  t.add(me.id, Stat.PERFECT, 40);
  assert.equal(AWARDS[t.awards()[0].award].stat, Stat.PERFECT);
  const was = w.eventCount;
  m.control({ k: 'give', end: true }); m.tick(); m.tick();
  let told = 0;
  for (let k = was; k < w.eventCount; k++) { const e = w.events[k % w.events.length]; if (e.type === Ev.NOTE && (e.bits & 255) === Note.AWARD) told++; }
  assert.equal(told, t.awards().length, 'told once each');
});
