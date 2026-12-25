import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Bark } from '../ai.ts';
import { Collider } from '../collide.ts';
import { COMPOUND } from '../compound.ts';
import { Ev, FIRETEAM, Op, allied } from '../contracts.ts';
import { Match } from '../match.ts';
import { Nav } from '../nav.ts';
import { Squad } from '../squad.ts';
import { In, NOTHING, Out, Tactics } from '../tactics.ts';
import { World } from '../world.ts';
import { fight } from './fights.ts';

const nav = new Nav(COMPOUND, new Collider(COMPOUND.brushes));
/** Two people with a solid wall between them. */
function walled(): { w: World; a: ReturnType<Squad['add']>; b: ReturnType<Squad['add']> } {
  const w = new World(COMPOUND);
  w.autoRespawn = false;
  // Find two spots a few metres apart that cannot see each other at any height.
  for (let i = 0; i < nav.n; i++) for (let j = i + 1; j < Math.min(nav.n, i + 400); j++) {
    const d = Math.hypot(nav.x[i] - nav.x[j], nav.z[i] - nav.z[j]);
    if (d < 4 || d > 9 || Math.abs(nav.x[i]) > 40 || Math.abs(nav.z[i]) > 40 || nav.y[i] > 0.2 || nav.y[j] > 0.2) continue;
    let hidden = true;
    for (const h of [0.2, 0.8, 1.4, 1.7]) for (const g of [0.2, 0.8, 1.4, 1.7]) hidden &&= !w.col.clear(nav.x[i], h, nav.z[i], nav.x[j], g, nav.z[j]);
    if (!hidden) continue;
    const yaw = Math.atan2(nav.x[j] - nav.x[i], nav.z[j] - nav.z[i]);
    const p = w.add(1, { x: nav.x[i], y: 0, z: nav.z[i], yaw }), q = w.add(2, { x: nav.x[j], y: 0, z: nav.z[j], yaw: yaw + Math.PI });
    const a = new Squad(1).add(p, nav), b = new Squad(2).add(q, nav);
    a.rooted = b.rooted = true;
    return { w, a, b };
  }
  throw new Error('no such place');
}

test('nobody knows what they have not seen, heard or been told', () => {
  const { w, a, b } = walled();
  for (let i = 0; i < 300; i++) { w.step(); assert.equal(a.known[b.p.id].visible, false); assert.equal(a.target, -1); }
  assert.ok(a.known[b.p.id].at < 0);
});

test('a shot is heard from a distance, only roughly placed, and never as sight', () => {
  const { w, a, b } = walled();
  for (let i = 0; i < 120; i++) w.step();
  w.noise(b.p.s.x, 1.5, b.p.s.z, 90, b.p.id);
  for (let i = 0; i < 3; i++) w.step();
  const k = a.known[b.p.id];
  assert.ok(k.at > 0 && !k.visible && k.aware < 1);
  assert.ok(Math.hypot(k.x - b.p.s.x, k.z - b.p.s.z) < 3);
});

test('the same seed plays the same fight', () => {
  const strip = ({ winner, a, b, seconds, stuck }: ReturnType<typeof fight>) => ({ winner, a, b, seconds, stuck });
  assert.deepEqual(strip(fight(5, { human: true, limit: 25 })), strip(fight(5, { human: true, limit: 25 })));
});

test('an empty network changes nothing, and no network can push a factor out of bounds', () => {
  const t = new Tactics(NOTHING);
  t.in.fill(1); t.think();
  assert.equal(t.times(Out.RANGE, 2), 1);
  const wild = new Tactics({ hidden: [], links: [[In.BIAS, In.COUNT + Out.RANGE, 1000]] });
  wild.in[In.BIAS] = 1; wild.think();
  assert.ok(wild.times(Out.RANGE, 2) <= 2 && wild.times(Out.RANGE, 2) > 1.9);
});

test('skirmish: friends never target each other, orders move them, and the dead player takes over a machine', () => {
  const m = new Match({ mode: 'skirmish', rttMs: 0, lossPct: 0, bots: 0, seed: 3, rules: {}, tuning: {} }), w = m.world, sk = m.skirmish!;
  assert.ok(allied(0, FIRETEAM) && !allied(0, 1) && !allied(FIRETEAM, 1));
  for (let i = 0; i < 200; i++) m.tick();
  const me = m.host.clients[0].player;
  w.onOp!(me, Op.ORDER_HOLD, 0);
  assert.ok(sk.squads[0].minds.every((q) => q.leash > 0));
  assert.ok(w.events.some((e) => e.type === Ev.BARK && e.bits === Bark.HOLDING));
  for (let i = 0; i < 700; i++) m.tick();
  for (const q of [...sk.squads[0].minds, ...sk.squads[1].minds]) if (q.target >= 0) assert.ok(!allied(w.byId(q.target)!.team, q.p.team));
  w.kill(me, me.id);
  w.onOp!(me, Op.TAKE_OVER, 0);
  const now = m.host.clients[0].player;
  assert.ok(now !== me && now.team === 0 && now.s.alive === 1);
  assert.ok(!sk.squads[0].mind(now.id), 'the body we drive has no mind of its own');
  assert.ok(sk.squads[0].mind(me.id), 'the old body gets one for when it returns');
});

test('a whole skirmish step stays cheap', () => {
  const m = new Match({ mode: 'skirmish', rttMs: 0, lossPct: 0, bots: 0, seed: 4, rules: {}, tuning: {} }), t: number[] = [];
  for (let i = 0; i < 3000; i++) { const a = performance.now(); m.tick(); t.push(performance.now() - a); }
  t.sort((x, y) => x - y);
  assert.ok(t[1500] < 1.5, `median ${t[1500].toFixed(2)} ms`);
});
