// The six orders, and what Attack and Fetch make of what the player looks at.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Role } from '../ai.ts';
import { LimbBit, Op } from '../contracts.ts';
import { Match } from '../match.ts';
import { Loot, lootKind } from '../road-types.ts';
import { newRun } from '../run.ts';
import { drain } from './util.ts';

/** A quiet leg: nobody but the crew. */
const leg = (seed = 11): Match => {
  const m = new Match({ mode: 'road', rttMs: 0, lossPct: 0, bots: 0, rules: {}, tuning: {}, leg: { seed, node: 0, kind: 'town', act: 1 }, road: { mode: 'road', heat: 0, crew: newRun(seed, []).crew, contract: null, nicknames: {} } });
  for (const p of [...m.world.players]) if (p.team === 1) { m.world.kill(p, p.id); p.s.y = -50; }
  return m;
};
const go = (m: Match, seconds: number, until?: () => boolean): boolean => { for (let i = 0; i < seconds * 60; i++) { m.tick(); drain(m); if (until?.()) return true; } return !until; };
const face = (m: Match, x: number, y: number, z: number): void => { const s = m.road!.crew[0].s; s.yaw = Math.atan2(x - s.x, z - s.z); s.pitch = Math.atan2(s.y + s.eye - y, Math.hypot(x - s.x, z - s.z)); };
const put = (m: Match, i: number, x: number, y: number, z: number): void => { Object.assign(m.road!.crew[i].s, { x, y, z, vx: 0, vy: 0, vz: 0 }); };

test('Attack on an enemy: some keep shooting, the others go round', () => {
  const m = leg(), r = m.road!, me = r.crew[0], foe = m.world.add(1, { x: me.s.x + 12, y: me.s.y, z: me.s.z, yaw: 0 });
  // Somewhere in plain sight of the truck.
  const n = Array.from({ length: r.nav.n }, (_, i) => i).find((i) => { const d = Math.hypot(r.nav.x[i] - me.s.x, r.nav.z[i] - me.s.z); return r.nav.byFoot[i] && d > 9 && d < 14 && [0.4, 1.1, 1.6].every((h) => m.world.col.clear(me.s.x, me.s.y + 1.68, me.s.z, r.nav.x[i], r.nav.y[i] + h, r.nav.z[i])); })!;
  Object.assign(foe.s, { x: r.nav.x[n], y: r.nav.y[n], z: r.nav.z[n] });
  go(m, 0.1); m.world.rules.hurt = false; face(m, foe.s.x, foe.s.y + 1.1, foe.s.z);
  m.world.onOp!(me, Op.ORDER_ATTACK, 0);
  const roles = r.squads[0].minds.map((q) => q.role);
  assert.ok(roles.includes(Role.SUPPRESS) && roles.includes(Role.FLANK), roles.join());
});
test('Attack on a doorway: they line up beside it, then go in', () => {
  const m = leg(), r = m.road!, { nav } = r;
  const d = r.leg.doors.find((q) => { const n = nav.nearest(q.x - Math.sin(q.yaw) * 7, q.y, q.z - Math.cos(q.yaw) * 7); return n >= 0 && nav.byFoot[n] && m.world.col.clear(nav.x[n], nav.y[n] + 1.6, nav.z[n], q.x, q.y + 1.2, q.z); })!;
  assert.ok(d);
  const deep = (i: number) => { const s = r.crew[i].s; return (s.x - d.x) * Math.sin(d.yaw) + (s.z - d.z) * Math.cos(d.yaw); };
  r.crew.forEach((_, i) => { const n = nav.nearest(d.x - Math.sin(d.yaw) * (7 + i * 0.7), d.y, d.z - Math.cos(d.yaw) * (7 + i * 0.7)); put(m, i, nav.x[n], nav.y[n], nav.z[n]); });
  go(m, 0.3); face(m, d.x, d.y + 1.2, d.z);
  m.world.onOp!(r.crew[0], Op.ORDER_ATTACK, 0);
  go(m, 1); assert.ok([1, 2, 3, 4].every((i) => deep(i) < 0.3), 'nobody runs in alone');
  assert.ok(go(m, 14, () => [1, 2, 3, 4].filter((i) => deep(i) > 0.5).length >= 3), `inside: ${[1, 2, 3, 4].map((i) => deep(i).toFixed(1))}`);
});
test('Fetch: one goes for the nearest thing, the rest carry on; a torn arm comes flying back', () => {
  const m = leg(), r = m.road!, me = r.crew[0], w = m.world;
  go(m, 1);
  const p = w.detach(me, LimbBit.ARM_L, 1)!; p.vx = p.vy = p.vz = 0; const n = r.nav.nearest(me.s.x + 9, me.s.y, me.s.z); Object.assign(p, { x: r.nav.x[n], y: r.nav.y[n] + 0.3, z: r.nav.z[n] });
  go(m, 0.5); face(m, p.x, p.y, p.z);
  w.onOp!(me, Op.ORDER_FETCH, 0);
  assert.equal(r.squads[0].minds.filter((q) => q.job).length, 1);
  assert.ok(go(m, 12, () => !p.live || Math.hypot(p.x - me.s.x, p.z - me.s.z) < 3), `still ${Math.hypot(p.x - me.s.x, p.z - me.s.z).toFixed(1)} m away`);
});
test('Fetch: fuel lying about', () => {
  const m = leg(), r = m.road!, i = r.leg.loot.findIndex((_, k) => lootKind(r.leg.hash, k) === Loot.FUEL), l = r.leg.loot[i];
  r.crew.forEach((_, k) => { const n = r.nav.nearest(l.x + 5 + k, l.y, l.z); put(m, k, r.nav.x[n], r.nav.y[n], r.nav.z[n]); });
  go(m, 0.2); m.world.onOp!(r.crew[0], Op.ORDER_FETCH, 0);
  assert.ok(go(m, 15, () => !(r.view.loot & (1 << i))));
});
test('the old orders still work, and unknown ones do nothing', () => {
  const m = leg(), r = m.road!, q = r.squads[0].minds;
  for (const op of [Op.ORDER_MOVE, Op.ORDER_COVER, Op.ORDER_SUPPRESS, Op.ORDER_FLANK, Op.ORDER_BREACH, Op.ORDER_GRAPPLE, Op.ORDER_REGROUP, Op.ORDER_RECOVER, Op.ORDER_HOLD]) { m.world.onOp!(r.crew[0], op, 0); go(m, 0.1); }
  assert.ok(q.every((k) => k.role === Role.HOLD)); m.world.onOp!(r.crew[0], 32, 0); assert.ok(q.every((k) => k.role === Role.HOLD));
});
