// Machines play whole legs, loud: straight for the cell, then for the way out. How hard is the road?
// Run: node shared/test/legs.ts [legs per act] [first seed] [act]
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { machine } from '../contracts.ts';
import type { LegKind } from '../gen/leg.ts';
import { Match } from '../match.ts';
import { newRun } from '../run.ts';
import { Role } from '../ai.ts';
import { isHead } from '../arsenal.ts';
import { Ev, LimbBit } from '../contracts.ts';
import { TICK_HZ } from '../tuning.ts';
import { drain } from './util.ts';

export interface Played { act: number; kind: string; won: boolean; over: boolean; seconds: number; left: number; kills: number; head: number; torso: number; limbs: number; worst: number }
const KINDS: LegKind[] = ['town', 'wadi', 'depot', 'checkpoint', 'ambush'];
/** `hand`: how well the one in front shoots; a person is about 1. */
export function playLeg(seed: number, act: 1 | 2, hand = 1, limit = 420): Played {
  const kind = KINDS[seed % KINDS.length], node = act === 1 ? 1 + (seed % 5) : 7 + (seed % 5);
  const m = new Match({ mode: 'road', rttMs: 0, lossPct: 0, bots: 0, rules: {}, tuning: {}, leg: { seed: 1000 + seed, node, kind, act }, road: { mode: 'road', heat: 0, crew: newRun(seed, []).crew, contract: null, nicknames: {} } });
  const r = m.road!, w = m.world, me = r.crew[0], q = r.squads[0], mind = q.add(me, r.nav, hand);
  const hits = [0, 0, 0];
  let seen = w.eventCount, worst = 0;
  for (let t = 0; t < limit * TICK_HZ && !r.result; t++) {
    // Whoever carries on leads; the rest follow.
    const lead = me.s.alive && !isHead(me) ? mind : q.minds.find((n) => n.p.s.alive && !isHead(n.p));
    if (lead && t % 30 === 0) {
      q.followed = lead.p;
      const c = r.view.cell, to = c && !c.have ? r.leg.objective : r.leg.exit, s = lead.p.s, far = Math.hypot(to.x - s.x, to.z - s.z);
      if (c && !c.have && far < 3) r.use(lead.p, 1);
      lead.role = lead.target >= 0 && s.sinceShot < 3 ? Role.ADVANCE : Role.MOVE; lead.leash = lead.role === Role.ADVANCE ? 14 : 3; lead.low = false; lead.holdFire = 0;
      lead.ax = to.x; lead.ay = to.y; lead.az = to.z;
      if (!lead.walking) lead.goTo(to.x, to.y, to.z);
    }
    const at = performance.now(); m.tick(); if (t > 300) worst = Math.max(worst, performance.now() - at); drain(m);
    for (; seen < w.eventCount; seen++) { const e = w.events[seen % w.events.length]; if (e.type === Ev.HIT && machine(w.byId(e.who)?.team ?? 9)) hits[e.bits === LimbBit.HEAD ? 0 : e.bits & (LimbBit.ARM_L | LimbBit.ARM_R | LimbBit.LEG_L | LimbBit.LEG_R) ? 2 : 1]++; }
  }
  return { act, kind, won: !!r.result?.won, over: !!r.result, seconds: r.result?.seconds ?? limit, left: r.crew.filter((p) => p.s.alive && !isHead(p)).length, kills: r.stats.kills, head: hits[0], torso: hits[1], limbs: hits[2], worst };
}

if (!isMainThread) for (const [seed, act] of workerData.jobs as [number, 1 | 2][]) parentPort!.postMessage(playLeg(seed, act));
else if (process.argv[1]?.endsWith('legs.ts')) {
  const n = Number(process.argv[2] ?? 100), from = Number(process.argv[3] ?? 1), acts = process.argv[4] ? [Number(process.argv[4])] : [1, 2];
  const jobs = acts.flatMap((a) => Array.from({ length: n }, (_, i) => [from + i, a])), threads = Math.min(8, Math.max(1, availableParallelism() - 3)), all: Played[] = [];
  await Promise.all(Array.from({ length: threads }, (_, k) => new Promise<void>((done, fail) => { const t = new Worker(new URL(import.meta.url), { workerData: { jobs: jobs.filter((_, i) => i % threads === k) } }); t.on('message', (p: Played) => all.push(p)); t.on('error', fail); t.on('exit', () => done()); })));
  for (const a of acts) {
    const l = all.filter((p) => p.act === a), won = l.filter((p) => p.won), mean = (f: (p: Played) => number) => l.reduce((s, p) => s + f(p), 0) / l.length, sum = (f: (p: Played) => number) => l.reduce((s, p) => s + f(p), 0);
    const hits = sum((p) => p.head + p.torso + p.limbs) || 1, share = (f: (p: Played) => number) => `${Math.round(sum(f) / hits * 100)}%`;
    console.log(`act ${a}: ${won.length}/${l.length} won (${Math.round(won.length / l.length * 100)}%), ${l.filter((p) => !p.over).length} out of time, ${mean((p) => p.seconds).toFixed(0)} s, ${mean((p) => p.left).toFixed(1)} of 5 standing, ${mean((p) => p.kills).toFixed(1)} killed; hits on machines: head ${share((p) => p.head)}, body ${share((p) => p.torso)}, limbs ${share((p) => p.limbs)}`);
    console.log(`  ${KINDS.map((k) => { const o = l.filter((p) => p.kind === k); return `${k} ${o.filter((p) => p.won).length}/${o.length}`; }).join(', ')}`);
  }
}
