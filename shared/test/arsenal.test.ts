// Heads that outlive bodies, bags, lent limbs, sentries: Slice 4 stage 4.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Btn, Ev, FULL_BODY_MASK, Kit, LimbBit, Move, Op, PartMode, Rope, Use, originOf } from '../contracts.ts';
import { COMPOUND } from '../compound.ts';
import { Collider } from '../collide.ts';
import { ClientSession, Loopback, ServerHost } from '../net.ts';
import { newSocket, socket } from '../poses.ts';
import { DT, SENTRY } from '../tuning.ts';
import { World, newCmd, type Player } from '../world.ts';

const spot = (x: number, z: number, yaw = 0) => ({ x, y: 0.02, z, yaw });
const setup = (...at: [number, number, number?][]) => { const w = new World(COMPOUND); return { w, p: at.map(([x, z, yaw]) => w.add(0, spot(x, z, yaw))) }; };
/** Run the world, each body with fixed buttons. */
function run(w: World, ticks: number, buttons: Map<Player, Partial<ReturnType<typeof newCmd>>> = new Map()): void {
  for (let i = 0; i < ticks; i++) {
    for (const p of w.players) { const c = Object.assign(newCmd(), { yaw: p.s.yaw }, buttons.get(p)); if (i) c.op = 0; w.stepPlayer(p, c, 0); }
    w.step();
  }
}
const tap = (w: World, p: Player, ticks = 1) => { run(w, 1); run(w, ticks, new Map([[p, { buttons: Btn.USE }]])); run(w, 1); };
const wreck = (w: World, p: Player) => { w.damage(p, p.id, LimbBit.TORSO, 500, p.s.x, 1, p.s.z, 0, 0, 1, 0); };

test('a robot with a ruined torso carries on as a head; shooting the head is death', () => {
  const { w, p: [a] } = setup([0, -20]);
  wreck(w, a);
  assert.equal(a.s.alive, 1); assert.equal(a.s.move, Move.HEAD); assert.equal(a.s.mask, LimbBit.HEAD);
  run(w, 300);
  assert.equal(a.s.alive, 1); assert.equal(a.s.respawnT, 0);
  const z = a.s.z;
  run(w, 120, new Map([[a, { mz: 1, yaw: 0 }]]));
  assert.ok(a.s.z - z > 1.5 && a.s.z - z < 3.5, `rolled ${a.s.z - z}`);
  w.damage(a, a.id, LimbBit.HEAD, 60, a.s.x, 0.2, a.s.z, 0, 0, 1, 0);
  assert.equal(a.s.alive, 0);
});
test('people have no such luck', () => {
  const w = new World(COMPOUND), h = w.add(1, spot(0, -20));
  wreck(w, h);
  assert.equal(h.s.alive, 0);
});
test('a head is picked up, carried, and plugged in at the locker at half strength', () => {
  const { w, p: [a, b] } = setup([2, -19, Math.PI], [2, -20]);
  wreck(w, b); run(w, 60);
  a.s.x = b.s.x; a.s.z = b.s.z + 0.5;
  tap(w, a);
  assert.equal(b.s.move, Move.CARRIED);
  run(w, 30);
  assert.ok(a.s.load > 0);
  const seat = newSocket(); socket(a.s, 0, true, seat);
  assert.ok(Math.hypot(b.s.x - seat.x, b.s.y - seat.y, b.s.z - seat.z) < 0.01);
  a.s.x = 5; a.s.z = -19;
  run(w, 10);
  tap(w, a, 125);
  assert.equal(b.s.mask, FULL_BODY_MASK); assert.equal(b.s.move, Move.GROUND);
  assert.ok(b.integrity[1] <= 51 && b.integrity[1] > 40);
});
test('a thrown head scouts, the body waits, recall brings it back', () => {
  const { w, p: [a] } = setup([0, -20]);
  run(w, 5);
  run(w, 90, new Map([[a, { op: Op.THROW_HEAD, mz: 1 }]]));
  assert.equal(a.s.mask & LimbBit.HEAD, 0); assert.equal(a.s.alive, 1);
  const q = w.arsenal.headOf(a)!;
  assert.ok(Math.hypot(q.x - a.s.x, q.z - a.s.z) > 5, 'went somewhere');
  assert.ok(Math.abs(a.s.z + 20) < 0.3, 'the body stayed');
  run(w, 240, new Map([[a, { buttons: Btn.MAGNET }]]));
  assert.ok(a.s.mask & LimbBit.HEAD, 'back on');
  run(w, 60, new Map([[a, { op: Op.THROW_HEAD }]]));
  const at = w.arsenal.headOf(a)!, x = at.x, z = at.z;
  wreck(w, a);
  assert.equal(a.s.move, Move.HEAD); assert.ok(Math.hypot(a.s.x - x, a.s.z - z) < 0.01, 'carries on where the head was');
});
test('a lent leg keeps its owner, and only its owner can call it back', () => {
  const { w, p: [a, b] } = setup([0, -19], [0, -18]);
  run(w, 5);
  w.sever(b, LimbBit.LEG_L);
  for (const q of w.parts) q.live = false;
  a.integrity[4] = 50;
  tap(w, a);
  assert.equal(a.s.mask & LimbBit.LEG_L, 0); assert.ok(b.s.mask & LimbBit.LEG_L);
  assert.equal(originOf(b.s, 4, b.id), a.id); assert.equal(b.integrity[4], 50);
  w.sever(b, LimbBit.LEG_L);
  run(w, 90, new Map([[b, { buttons: Btn.MAGNET }]]));
  assert.equal(b.s.mask & LimbBit.LEG_L, 0, 'not the wearer');
  run(w, 200, new Map([[a, { buttons: Btn.MAGNET }]]));
  assert.ok(a.s.mask & LimbBit.LEG_L, 'the lender'); assert.equal(a.s.foreign, 0);
});
test('a planted arm shoots what it sees, can be destroyed, and comes home', () => {
  const { w, p: [a] } = setup([0, -20]);
  const foe = w.add(1, spot(0, -10));
  run(w, 5);
  run(w, 240, new Map([[a, { op: Op.SENTRY }]]));
  const q = w.arsenal.sentryOf(a)!;
  assert.ok(q && q.ammo < 30, 'fired'); assert.equal(a.s.mask & LimbBit.ARM_R, 0);
  assert.ok(foe.integrity.some((v, i) => v < w.full(foe, i)) || !foe.s.alive, 'and hit');
  const left = q.ammo;
  run(w, 240, new Map([[a, { buttons: Btn.MAGNET }]]));
  assert.ok(a.s.mask & LimbBit.ARM_R); assert.ok(a.s.ammo0 >= left);
  run(w, 5); run(w, 5, new Map([[a, { op: Op.SENTRY }]]));
  w.arsenal.hurt(w.arsenal.sentryOf(a)!, foe.id, 999, 0, 0, 0, 0);
  assert.equal(w.arsenal.sentryOf(a), null);
});
test('the stand unfolds before the arm shoots, folds before it leaves, and comes home on an arc', () => {
  const { w, p: [a] } = setup([0, -20]);
  w.add(1, spot(0, -10));
  run(w, 5); run(w, 1, new Map([[a, { op: Op.SENTRY }]]));
  const q = w.arsenal.sentryOf(a)!, t0 = w.tick, full = q.ammo;
  while (q.ammo === full && w.tick - t0 < 120) run(w, 1);
  assert.ok((w.tick - t0) * DT >= SENTRY.unfold - 2 * DT, `first shot after ${(w.tick - t0) * DT} s`);
  a.s.z = -32;
  const from = q.z, pull = new Map([[a, { buttons: Btn.MAGNET }]]);
  let up = 0, side = 0, wait = 0;
  for (let i = 0; i < 240 && q.live; i++) {
    run(w, 1, pull);
    if (q.mode === PartMode.RECALL && q.z === from) wait++;
    if (q.live) { up = Math.max(up, q.y); side = Math.max(side, Math.abs(q.x - a.s.x)); }
  }
  assert.ok(a.s.mask & LimbBit.ARM_R, 'home');
  assert.ok(Math.abs(wait * DT - SENTRY.fold) < 0.05, `folded for ${wait * DT} s`);
  assert.ok(up > 1.6 && side > 0.5, `rose to ${up}, swung ${side}`);
});
test('a shut-down friend is started by a held key, or carried after a tap', () => {
  const { w, p: [a, b] } = setup([0, -19], [0, -18]);
  run(w, 5);
  b.s.power = 0;
  run(w, 5);
  tap(w, a, 125);
  assert.ok(Math.abs(b.s.power - 50) < 1 && Math.abs(a.s.power - 50) < 1);
  b.s.power = 0;
  run(w, 5); tap(w, a, 5);
  assert.equal(b.s.move, Move.CARRIED);
  run(w, 30);
  assert.ok(a.s.load > 50);
  tap(w, a);
  assert.notEqual(b.s.move, Move.CARRIED);
});
test('a carried player is drawn on the carrier and never corrected, with 100 ms and 5 % loss', () => {
  const w = new World(COMPOUND), host = new ServerHost(w), link = new Loopback(0.05, 0.05), me = host.join(link.server, 0, spot(0, -20));
  const mate = w.add(0, spot(0, -19.4));
  mate.brain = (p, world) => { p.cmd.yaw = Math.sin(world.tick / 60) * 2; p.cmd.mz = 1; p.cmd.buttons = 0; };
  const c = new ClientSession(COMPOUND, new Collider(COMPOUND.brushes), link.client), cmd = newCmd();
  let now = 0;
  const go = (n: number) => { for (let i = 0; i < n; i++) { c.tick(now, cmd); host.tick(now); now += DT; } };
  go(100);
  wreck(w, me);
  mate.s.x = me.s.x; mate.s.z = me.s.z;
  go(20); mate.s.x = me.s.x; mate.s.z = me.s.z; w.arsenal['lift'](mate, me);
  go(60);
  assert.equal(c.s.move, Move.CARRIED);
  const before = c.corrections, seat = newSocket();
  for (let i = 0; i < 120; i++) {
    go(1); c.interpolate(1);
    const v = c.remotes.get(mate.id)!.view;
    socket(v, 0, true, seat);
    assert.ok(Math.hypot(c.self.x - seat.x, c.self.y - seat.y, c.self.z - seat.z) < 0.1);
  }
  assert.equal(c.corrections, before);
});
test('a head at a camera looks from there and marks whom it sees', () => {
  const { w, p: [a] } = setup([-4, -3, 0]);
  const foe = w.add(1, spot(-4, -8));
  wreck(w, a); run(w, 30);
  a.s.offer = 0;
  assert.equal(w.arsenal.offer(a) & 15, Use.CAMERA);
  tap(w, a);
  assert.ok(a.s.on >= 256);
  run(w, 60, new Map([[a, { yaw: Math.PI }]]));
  assert.equal(foe.markedBy, 0);
  assert.ok(w.events.some((e) => e.type === Ev.MARK && e.other === foe.id));
  assert.equal(PartMode.SENTRY, 5);
});
test('a tap of the grapple fetches a friend whole, and a jump off one flings them', () => {
  const { w, p: [a, b] } = setup([0, -20], [0, -8, Math.PI]);
  run(w, 10);
  run(w, 90, new Map([[a, { buttons: 0 }]]));
  for (let i = 0; i < 90; i++) { for (const p of w.players) w.stepPlayer(p, Object.assign(newCmd(), { yaw: p.s.yaw, buttons: p === a && i < 3 ? Btn.GRAPPLE : 0 }), 0); w.step(); }
  assert.equal(b.s.mask, FULL_BODY_MASK);
  assert.ok(Math.abs(b.integrity[1] - w.full(b, 1)) < 1e-6 && b.s.z < -15, `landed at ${b.s.z}`);
  const vy = b.s.vy; w['actor'] = a; w.sling(a.s, b.id);
  assert.ok(b.s.vy > vy + 4);
});
test('upgrades sit on their part: lost with it, back with it', () => {
  const { w, p: [a] } = setup([5.4, -19]);
  run(w, 5);
  assert.equal(a.s.gear & 7, 7, 'fitted at the locker');
  a.s.z = -10; a.s.x = 0;
  w.sever(a, LimbBit.LEG_R);
  assert.equal(a.s.gear & 7, 3);
  run(w, 240, new Map([[a, { buttons: Btn.MAGNET }]]));
  assert.equal(a.s.gear & 7, 7);
});
test('a scrap hunter takes a limb and drops it when he falls; a jammer keeps it from coming back', () => {
  const { w, p: [a] } = setup([0, -20]);
  const foe = w.add(1, spot(0, -17));
  run(w, 5);
  w.sever(a, LimbBit.ARM_L); run(w, 90);
  const q = w.parts.find((o) => o.live && o.bit === LimbBit.ARM_L)!;
  foe.s.gear |= Kit.JAMMER; foe.s.x = 3; foe.s.z = -17;
  run(w, 60, new Map([[a, { buttons: Btn.MAGNET }]]));
  assert.equal(a.s.mask & LimbBit.ARM_L, 0, 'jammed');
  foe.s.gear = Kit.HUNTER; foe.s.x = q.x; foe.s.z = q.z; run(w, 2);
  run(w, 3, new Map([[foe, { buttons: Btn.USE }]]));
  assert.equal(q.mode, PartMode.HAULED);
  run(w, 60, new Map([[a, { buttons: Btn.MAGNET }]]));
  assert.equal(q.mode, PartMode.HAULED, 'out of reach');
  w.kill(foe, a.id); run(w, 200, new Map([[a, { buttons: Btn.MAGNET }]]));
  assert.ok(a.s.mask & LimbBit.ARM_L, 'home again');
});
test('a rocket flies slowly enough to dodge and takes limbs where it bursts', () => {
  const { w, p: [a] } = setup([0, 0]);
  const foe = w.add(1, spot(0, -22));
  run(w, 5);
  w.foes.launch(foe, 0, 1.4, -21, 0, 0);
  run(w, 30); assert.equal(a.s.mask, FULL_BODY_MASK, 'still on its way');
  run(w, 60);
  assert.notEqual(a.s.mask & 63, 63);
  assert.ok(w.events.some((e) => e.type === Ev.BLAST));
});
test('two spears on one enemy tear both limbs at once, one each way', () => {
  const { w, p: [a, b] } = setup([-6, 0], [6, 0]);
  const foe = w.add(1, spot(0, 0));
  run(w, 5);
  for (const [p, bit] of [[a, LimbBit.ARM_L], [b, LimbBit.ARM_R]] as const) Object.assign(p.s, { rope: Rope.HOOKED, rwho: foe.id, rbit: bit, rx: 0, ry: 1.2, rz: 0 });
  w['actor'] = a; w.spear(a.s, foe.id, LimbBit.ARM_L, true);
  assert.equal(foe.s.mask & (LimbBit.ARM_L | LimbBit.ARM_R), 0);
  const l = w.parts.find((q) => q.live && q.bit === LimbBit.ARM_L)!, r = w.parts.find((q) => q.live && q.bit === LimbBit.ARM_R)!;
  assert.ok(l.vx < -2 && r.vx > 2, `${l.vx} ${r.vx}`);
});
test('your own stray rounds can cost a friend a limb, never their life', () => {
  const { w, p: [a, b] } = setup([0, -20], [0, -14, Math.PI]);
  run(w, 60);
  for (let i = 0; i < 900; i++) { a.s.ammo0 = 30; for (const p of w.players) w.stepPlayer(p, Object.assign(newCmd(), { yaw: p.s.yaw, buttons: p === a && i % 8 < 4 ? Btn.FIRE : 0 }), 0); w.step(); }
  assert.equal(b.s.alive, 1);
  assert.ok(b.integrity[1] >= w.full(b, 1) - 1e-6, 'torso untouched');
});
