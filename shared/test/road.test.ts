// The road trip on the server: legs start, are seen, end and are reported; the same seeds give the same leg.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Mind } from '../ai.ts';
import { FULL_BODY_MASK, LimbBit, Move, Note, Ev } from '../contracts.ts';
import { Match, type LegSpec } from '../match.ts';
import { Buf, readRoad, writeRoad } from '../net.ts';
import { DroneState, RoadPhase, newRoadView, type RoadSetup } from '../road-types.ts';
import { newRun, finishLeg, setupFor, choices, depart } from '../run.ts';
import { DT } from '../tuning.ts';
import { drain } from './util.ts';

const LEG: LegSpec = { seed: 11, node: 0, kind: 'town', act: 1 };
const setup = (o: Partial<RoadSetup> = {}): RoadSetup => ({ mode: 'road', heat: 0, crew: newRun(11, []).crew, contract: null, nicknames: {}, ...o });
const start = (o: Partial<RoadSetup> = {}, leg: Partial<LegSpec> = {}): Match => new Match({ mode: 'road', rttMs: 0, lossPct: 0, bots: 0, rules: {}, tuning: {}, leg: { ...LEG, ...leg }, road: setup(o) });
const go = (m: Match, seconds: number, each?: () => void): void => { for (let i = 0; i < seconds * 60 && !m.road!.result; i++) { each?.(); m.tick(); drain(m); } };
const notes = (m: Match): number[] => { const w = m.world, out: number[] = []; for (let i = Math.max(0, w.eventCount - w.events.length); i < w.eventCount; i++) { const e = w.events[i % w.events.length]; if (e.type === Ev.NOTE) out.push(e.bits); } return out; };

test('a leg opens with the crew aboard and nobody alarmed', () => {
  const m = start(); go(m, 5);
  const r = m.road!;
  assert.equal(r.crew.length, 5); assert.ok(r.crew.every((p) => p.s.alive));
  assert.ok(m.world.players.filter((p) => p.team === 1).length >= 9);
  assert.equal(r.view.phase, RoadPhase.SNEAK); assert.ok(r.view.heat < 10, `heat ${r.view.heat}`);
  assert.ok(r.view.cell);
});
test('the same seeds give the same leg, body for body', () => {
  const at = () => { const m = start(); go(m, 20); return JSON.stringify(m.report().bodies) + m.road!.view.heat; };
  assert.equal(at(), at());
});
test('what the truck sent is what stands there, and what stands there comes back', () => {
  const crew = newRun(11, []).crew;
  crew[1].mask &= ~LimbBit.ARM_L; crew[2].limbs[2] = 1; crew[3].state = 'head'; crew[4].state = 'lost'; crew[2].parts = 1 << 4;
  const m = start({ crew }); go(m, 0.2);
  const [, a, b, h] = m.road!.crew;
  assert.equal(m.road!.crew.length, 4); assert.ok(!(a.s.mask & LimbBit.ARM_L)); assert.equal(b.s.foreign & LimbBit.LEG_L, LimbBit.LEG_L); assert.equal(h.s.move, Move.CARRIED);
  const r = m.road!, me = r.crew[0], e = r.leg.exit;
  r.crew.forEach((p, i) => { if (p.s.move !== Move.CARRIED) Object.assign(p.s, { x: e.x + (i % 2), y: e.y, z: e.z + i * 0.5 }); });
  go(m, 2);
  assert.ok(r.result?.won, 'home'); const back = r.result!.crew;
  assert.ok(!(back[1].mask & LimbBit.ARM_L)); assert.equal(back[2].limbs[2], 1); assert.equal(back[3].state, 'head'); assert.equal(back[4].state, 'lost'); assert.ok(me.s.alive);
});
test('gunfire and drones raise heat; steps of it bring more people once', () => {
  const m = start({ heat: 24 }), r = m.road!, me = r.crew[0], foe = m.world.players.find((p) => p.team === 1)!;
  Object.assign(me.s, { x: foe.s.x + 6, y: foe.s.y, z: foe.s.z });
  m.world.rules.hurt = false;
  // Read as it goes: a fight writes many events over them.
  const n: number[] = []; go(m, 12, () => n.push(...notes(m)));
  assert.ok(r.view.heat > 25, `heat ${r.view.heat}`);
  assert.ok(n.includes(Note.SEEN)); assert.equal(n.filter((k) => k === Note.REINFORCED).length >= 1, true);
});
test('a uniform holds from afar, and a machine-like act within sight ends it', () => {
  const look = (disguise: number, sprint: boolean): number => {
    const m = start(), w = m.world, r = m.road!, me = r.crew[0];
    for (const p of r.crew.slice(1)) w.kill(p, p.id);
    const f = w.players.find((p) => p.team === 1 && r.squads.some((q) => q.mind(p.id)?.leash !== 3))!, n = r.nav.nearest(f.s.x + Math.sin(f.s.yaw) * 12, f.s.y, f.s.z + Math.cos(f.s.yaw) * 12);
    me.disguise = disguise; let top = 0;
    go(m, 4, () => { Object.assign(me.s, { x: r.nav.x[n], y: r.nav.y[n], z: r.nav.z[n] }); if (sprint) me.s.sinceShot = 0; for (const q of r.squads.slice(1)) for (const k of q.minds) top = Math.max(top, k.known[me.id].aware); });
    return disguise ? me.disguise : top;
  };
  assert.equal(look(0, false), 1, 'plainly seen'); assert.equal(look(1, false), 1, 'still dressed'); assert.equal(look(1, true), 0, 'a shot gives it away');
});
test('two hits bring a drone down; one leaves it flying', () => {
  const m = start({}, { kind: 'depot', node: 2 }), r = m.road!, d = r.view.drones;
  go(m, 0.1);
  assert.ok(d.length > 0, 'has drones'); const o = d[0];
  for (let i = 1; i <= 2; i++) { assert.ok(r.struck(0, o.x - 1, o.y, o.z, 2, 0, 0) < 1); r.hit(0); go(m, 0.05); assert.equal(o.state === DroneState.FALLING, i === 2); }
  go(m, 5); assert.equal(o.state, DroneState.GONE);
});
test('the cell burns whoever holds on, and cools on the ground', () => {
  const m = start(), r = m.road!, me = r.crew[0], c = r.view.cell!;
  for (const p of [...m.world.players]) if (p !== me && p.team !== 1) m.world.kill(p, p.id); else if (p.team === 1) m.world.remove(p.id);
  r.use(me, 1); go(m, 15); assert.equal(c.holder, me.id); assert.ok(c.burn > 0.6);
  r.use(me, 2); go(m, 4); assert.equal(c.holder, -1); assert.ok(c.burn < 0.6);
  r.use(me, 1); go(m, 18); assert.equal(c.holder, -1); assert.notEqual(me.s.mask, FULL_BODY_MASK, 'cost an arm');
});
test('extraction needs the cell; losing every body ends any leg', () => {
  const m = start({ mode: 'extract' }), r = m.road!, e = r.leg.exit;
  const move = () => r.crew.forEach((p, i) => Object.assign(p.s, { x: e.x + (i % 2), y: e.y, z: e.z + i * 0.4 }));
  move(); go(m, 1.5); assert.equal(r.result, null);
  r.use(r.crew[0], 1); move(); go(m, 1); assert.ok(r.result?.won);
  const l = start(); for (const p of l.road!.crew) l.world.kill(p, p.id); go(l, 1); assert.equal(l.road!.result?.won, false);
});
test('the finale opens its gate in time, and holdout keeps coming', () => {
  const m = start({}, { node: 13, kind: 'finale', act: 2 }), r = m.road!;
  assert.equal(r.view.phase, RoadPhase.HOLD); m.world.rules.hurt = false;
  go(m, 75); assert.ok(r.view.wave >= 1); assert.ok(m.world.players.some((p) => p.team === 1)); assert.ok(r.view.timer < 230);
  const h = start({ mode: 'holdout' }, { node: 13, kind: 'finale', act: 2 }); h.world.rules.hurt = false; go(h, 40); assert.ok(h.road!.view.wave >= 1); assert.ok(h.road!.view.progress > 0); assert.ok(h.world.players.length <= 24);
});
test('the road section survives the wire and stays small', () => {
  const m = start({}, { kind: 'depot', node: 6, act: 2 }); go(m, 3);
  const b = new Buf(), v = newRoadView(), t = m.road!.view; writeRoad(b, t); const n = b.at; b.end = n; b.at = 0; readRoad(b, v);
  assert.equal(b.at, n); assert.ok(n < 130, `${n} bytes`); assert.equal(v.drones.length, t.drones.length); assert.equal(v.cameras.length, t.cameras.length);
  assert.ok(Math.abs(v.cell!.x - t.cell!.x) < 0.01); assert.equal(v.loot >>> 0, t.loot >>> 0);
});
test('24 bodies and drones on a 300 m leg stay within the tick budget', () => {
  const m = start({ heat: 80, contract: 'hunted' }, { kind: 'depot', node: 8, act: 2 }); m.world.rules.hurt = false; go(m, 20);
  const t: number[] = []; go(m, 10, () => { t.push(performance.now()); });
  const d = t.slice(1).map((x, i) => x - t[i]).sort((a, b) => a - b), n = m.world.players.filter((p) => p.s.alive).length;
  console.log(`${n} alive, median ${d[d.length >> 1].toFixed(2)} ms, p99 ${d[Math.floor(d.length * 0.99)].toFixed(2)} ms`);
  assert.ok(d[d.length >> 1] < 4); assert.ok(DT > 0 && Mind.sight > 0);
});
test('a whole run on the server: every result folds back into the run', () => {
  const r = newRun(5, []); let legs = 0;
  while (r.phase === 'truck' && legs < 2) {
    const n = choices(r).find((c) => c.kind !== 'radio') ?? null; if (!n) break;
    const s = setupFor(r, n.id)!; depart(r);
    const m = new Match({ mode: 'road', rttMs: 0, lossPct: 0, bots: 0, rules: {}, tuning: {}, leg: s.leg, road: s.road }), q = m.road!;
    q.crew.forEach((p, i) => Object.assign(p.s, { x: q.leg.exit.x + i * 0.4, y: q.leg.exit.y, z: q.leg.exit.z })); go(m, 2);
    assert.ok(q.result?.won); finishLeg(r, n.id, q.result!); legs++;
  }
  assert.equal(r.stats.legs, legs); assert.ok(legs >= 1);
});
