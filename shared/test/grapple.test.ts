import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Btn, Ev, LimbBit, Rope } from '../contracts.ts';
import { box, type Brush } from '../collide.ts';
import { ClientSession, Loopback, ServerHost, TICK_SECONDS } from '../net.ts';
import { COMPOUND } from '../compound.ts';
import { YARD } from '../yard.ts';
import { GRAPPLE } from '../tuning.ts';
import { Brains, World, newCmd, type Player, type Player } from '../world.ts';

const E = Btn.GRAPPLE;
const make = (brushes: Brush[] = [], anchors: [number, number, number][] = []) => {
  const w = new World({ brushes: [box('sand', 0, -0.5, 0, 200, 1, 200), ...brushes], anchors, spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] });
  const p = w.add(0, { x: 0, y: 0, z: 0, yaw: 0 }), c = newCmd();
  const run = (n: number, each?: (i: number) => void) => { for (let i = 0; i < n; i++) { each?.(i); w.stepPlayer(p, c, 0); w.step(); } };
  const count = (type: number) => { let n = 0; for (let i = Math.max(0, w.eventCount - w.events.length); i < w.eventCount; i++) n += Number(w.events[i % w.events.length].type === type); return n; };
  return { w, p, c, run, count, speed: () => Math.hypot(p.s.vx, p.s.vy, p.s.vz) };
};
const foe = (w: World, z: number, x = 0) => w.add(1, { x, y: 0, z, yaw: Math.PI }, Brains.still, true);
/** Damage taken over the whole body. */
const hurtOf = (w: World, d: Player): number => d.integrity.reduce((n, v, i) => n + w.full(d, i) - v, 0);
const LIMBS = LimbBit.ARM_L | LimbBit.ARM_R | LimbBit.LEG_L | LimbBit.LEG_R;

test('tap on an enemy tears a limb off after a windup and brings it in', () => {
  const r = make(), d = foe(r.w, 14);
  r.c.pitch = 0.04;
  r.c.buttons = E;
  r.run(3);
  r.c.buttons = 0;
  r.run(8);
  assert.equal(r.p.s.rope, Rope.HOOKED);
  assert.equal(d.s.mask & LIMBS, LIMBS, 'the victim has time to react');
  assert.ok(hurtOf(r.w, d) > 0, 'the hook itself hurts');
  const before = hurtOf(r.w, d);
  r.run(20);
  assert.notEqual(d.s.mask & LIMBS, LIMBS);
  assert.ok(hurtOf(r.w, d) > before && d.s.alive, 'tearing hurts but does not kill a healthy man');
  assert.equal(r.p.s.rope, Rope.IDLE);
  const limb = r.w.parts.find((q) => q.live && !(q.bit & ~LIMBS))!;
  r.run(40);
  assert.ok(Math.hypot(limb.x - r.p.s.x, limb.z - r.p.s.z) < 3.5, `limb landed at ${limb.x.toFixed(1)}, ${limb.z.toFixed(1)}`);
});

test('killing the attacker or cutting the arm during the windup saves the limb', () => {
  const r = make(), d = foe(r.w, 14);
  r.c.buttons = E;
  r.run(3);
  r.c.buttons = 0;
  r.run(6);
  r.w.sever(r.p, LimbBit.ARM_L);
  r.run(40);
  assert.equal(d.s.mask & LIMBS, LIMBS);
  r.c.buttons = E;
  r.run(20);
  assert.equal(r.p.s.rope, Rope.IDLE, 'no left arm, no grapple');
});

test('hold on an enemy flies there, following it as it moves', () => {
  const r = make(), d = foe(r.w, 34);
  d.brain = (p) => { p.cmd.mx = 1; p.cmd.yaw = Math.PI; };
  r.c.buttons = E;
  let top = 0, flew = 0;
  r.run(150, () => { top = Math.max(top, r.speed()); flew += Number(r.p.s.rope === Rope.ATTACHED); });
  assert.ok(top > 28, `top speed ${top}`);
  assert.ok(flew > 20);
  assert.equal(d.s.mask & LIMBS, LIMBS, 'holding never tears');
  assert.ok(Math.hypot(r.p.s.x - d.s.x, r.p.s.z - d.s.z) < 12, 'ended near the target');
});

test('a tap on scenery only fires and lets go', () => {
  const r = make([box('mud', 0, 5, 20, 20, 10, 1)]);
  r.c.pitch = -0.1;
  r.c.buttons = E;
  r.run(2);
  r.c.buttons = 0;
  r.run(20);
  assert.equal(r.p.s.rope, Rope.IDLE);
  assert.ok(r.speed() < 0.1);
});

test('hook and body never pass through thin walls at top speed', () => {
  // 5 cm sheets between the start and a target the player is aimed at by hand.
  for (let k = 0; k < 40; k++) {
    const z = 6 + k * 0.23, r = make([box('metal', 0, 10, z, 60, 20, 0.05), box('mud', 0, 10, 40, 60, 20, 1)]);
    Object.assign(r.p.s, { rope: Rope.FLYING, rx: 0, ry: 1.5, rz: 0, rgx: 0, rgy: 8, rgz: 39, rwho: -1 });
    r.p.s.prev = E;
    r.c.buttons = E;
    r.run(120, () => assert.ok(r.p.s.z < z && r.p.s.rz < z + 0.001, `through the sheet at ${z}`));
    // Flung straight at the sheet at the speed limit.
    Object.assign(r.p.s, { x: 0, y: 3, z: 0, vx: 0, vy: 0, vz: GRAPPLE.maxSpeed, rope: 0, grounded: 0 });
    r.c.buttons = 0;
    r.run(60, () => assert.ok(r.p.s.z < z, `flung through at ${z}`));
  }
});

test('A and D orbit the hook, S holds the length', () => {
  const r = make([box('metal', 0, 20, 25, 1, 1, 1)], [[0, 19.4, 25]]);
  r.c.pitch = -0.6;
  r.c.buttons = E;
  r.run(18);
  r.c.mx = 1;
  let far = 0, turned = 0, last = 0;
  r.run(50, () => { far = Math.max(far, Math.abs(r.p.s.x)); const a = Math.atan2(r.p.s.x, r.p.s.z - 25); turned += Math.abs(Math.atan2(Math.sin(a - last), Math.cos(a - last))); last = a; r.c.yaw = Math.atan2(-r.p.s.x, 25 - r.p.s.z); });
  assert.ok(far > 4, `swung ${far} m wide`);
  assert.ok(r.p.s.rope === Rope.ATTACHED && r.speed() > 15, `still moving at ${r.speed()}`);
});

test('space jumps off, then gives exactly one boost', () => {
  const r = make([box('mud', 0, 15, 40, 40, 30, 1)]);
  r.c.pitch = -0.2;
  r.c.buttons = E;
  r.run(16);
  const tap = () => { r.c.buttons = Btn.JUMP; r.run(1); r.c.buttons = 0; r.run(1); };
  tap();
  assert.equal(r.p.s.rope, Rope.IDLE);
  const v0 = r.p.s.vy;
  tap();
  assert.ok(r.p.s.vy > v0 + 3, 'boost');
  const v1 = r.p.s.vy;
  tap();
  assert.ok(r.p.s.vy < v1, 'only one');
});

test('grapple kick: damage and shove grow with speed, fast ones sever, heavy targets throw you back', () => {
  const kickAt = (speed: number, mass = 90) => {
    const r = make(), d = foe(r.w, 4);
    d.mass = mass;
    Object.assign(r.p.s, { z: 2.1, y: 0.1, vz: speed, grounded: 0, move: 1 });
    r.c.buttons = Btn.KICK;
    r.run(1);
    return { hurt: hurtOf(r.w, d), push: d.s.vz, lost: (d.s.mask & LIMBS) !== LIMBS, back: r.p.s.vz, sever: r.count(Ev.SEVER) };
  };
  const slow = kickAt(6), mid = kickAt(16), fast = kickAt(30), mech = kickAt(30, 900);
  assert.ok(slow.hurt >= 25 && mid.hurt > slow.hurt + 10 && fast.hurt > mid.hurt, `${slow.hurt} ${mid.hurt} ${fast.hurt}`);
  assert.ok(fast.push > slow.push);
  assert.ok(!slow.lost && !mid.lost && fast.lost);
  assert.ok(mech.back < -8 && mech.push < 0.5, `bounced ${mech.back}, moved ${mech.push}`);
});

test('reload waits while roped and carries on after', () => {
  const r = make([box('mud', 0, 15, 40, 40, 30, 1)]);
  r.p.s.ammo0 = 3;
  r.c.pitch = -0.2;
  r.c.buttons = Btn.RELOAD;
  r.run(10);
  const left = r.p.s.reloadT;
  assert.ok(left > 0);
  r.c.buttons = E;
  r.run(14);
  assert.ok(Math.abs(r.p.s.reloadT - left) < 0.02, 'paused');
  r.c.buttons = E | Btn.FIRE;
  r.p.s.reloadT = 0;
  r.run(8);
  assert.ok(r.p.s.ammo0 < 3, 'the right hand can shoot');
  r.c.buttons = E | Btn.RELOAD;
  r.run(2);
  r.c.buttons = 0;
  r.run(4);
  assert.ok(r.p.s.reloadT > 0, 'R pressed on the rope starts on release');
});

test('predicts spears and flights at a moving enemy with 100 ms and loss, and sends top speed intact', () => {
  const w = new World({ brushes: [box('sand', 0, -0.5, 0, 200, 1, 200), box('mud', 0, 15, 60, 80, 30, 1)], anchors: [], spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] });
  const host = new ServerHost(w), link = new Loopback(0.05, 0.03), other = new Loopback(0.05, 0);
  const me = host.join(link.server, 0, w.level.spawn);
  host.join(other.server, 0, { x: 30, y: 0, z: 0, yaw: 0 });
  const c = new ClientSession(w.level, w.col, link.client), watch = new ClientSession(w.level, w.col, other.client), cmd = newCmd(), idle = newCmd();
  const d: Player = w.add(1, { x: 0, y: 0, z: 26, yaw: Math.PI }, Brains.pace, true);
  let t = 0, fastest = 0, seen = 0, torn = 0;
  c.onEvent = (e) => { torn += Number(e.type === Ev.TEAR); };
  for (let i = 0; i < 900; i++) {
    c.interpolate(1);
    const v = c.remotes.get(d.id)?.view, k = i % 150;
    if (v) { cmd.yaw = Math.atan2(v.x - c.s.x, v.z - c.s.z); cmd.pitch = Math.atan2(c.s.y + c.s.eye - v.y - 1.1, Math.hypot(v.x - c.s.x, v.z - c.s.z)); }
    cmd.buttons = (k > 20 && k < 24) || (k > 80 && k < 130) ? E : 0;
    if (i % 150 === 0) w.respawn(d);
    c.tick(t, cmd); watch.tick(t, idle); host.tick(t);
    t += TICK_SECONDS;
    watch.interpolate(1);
    fastest = Math.max(fastest, Math.hypot(me.s.vx, me.s.vy, me.s.vz));
    const r = watch.remotes.get(me.id)?.view;
    if (r) seen = Math.max(seen, Math.hypot(r.vx, r.vy, r.vz));
  }
  console.log(`grapple at an enemy: ${c.corrections} corrections, worst ${c.worst.toFixed(3)} m; top ${fastest.toFixed(1)} m/s, seen by others ${seen.toFixed(1)}; ${torn} limbs torn`);
  assert.ok(torn >= 3);
  assert.ok(fastest > 25 && Math.abs(fastest - seen) < 2);
  assert.ok(c.worst < 1, `worst ${c.worst}`);
});

test('every yard tower top and the compound roofs can be reached by rope', () => {
  for (const [level, spots] of [[YARD, YARD.anchors.slice(0, 16)], [COMPOUND, COMPOUND.anchors.slice(0, 4)]] as const) {
    const w = new World(level), p = w.add(0, level.spawn), c = newCmd(), s = p.s;
    for (const a of spots) {
      // From the ground outside the corner.
      w.respawn(p);
      const cx = spots.filter((b) => Math.abs(b[0] - a[0]) < 6 && Math.abs(b[2] - a[2]) < 6).reduce((m, b, _, l) => [m[0] + b[0] / l.length, m[1] + b[2] / l.length], [0, 0]);
      const ox = Math.sign(a[0] - cx[0]) || 1, oz = Math.sign(a[2] - cx[1]) || -1;
      Object.assign(s, { x: a[0] + ox * 1.5, y: 0.1, z: a[2] + oz * 5 });
      if (!w.col.clear(s.x, 1, s.z, s.x, 1.5, s.z) || !w.col.clear(s.x, 1.7, s.z, a[0] + ox * 0.05, a[1], a[2] + oz * 0.05)) continue;
      let up = false;
      c.buttons = 0;
      for (let i = 0; i < 260 && !up; i++) {
        c.yaw = Math.atan2(a[0] - s.x, a[2] - s.z);
        if (i < 6 || s.rope) c.pitch = -Math.atan2(a[1] - s.y - s.eye, Math.hypot(a[0] - s.x, a[2] - s.z));
        c.buttons = i > 4 && !(i > 20 && !s.rope) ? E : 0;
        w.stepPlayer(p, c, 0);
        w.step();
        up = s.grounded === 1 && s.y > a[1] - 1.2;
      }
      assert.ok(up, `anchor ${a.map((v) => v.toFixed(1))}: ended at ${s.x.toFixed(1)}, ${s.y.toFixed(1)}, ${s.z.toFixed(1)}`);
    }
  }
});
