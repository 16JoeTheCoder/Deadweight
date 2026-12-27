// Slice 19, Stage 2: the dead on the bonnet and the edge of the roof, and every way of getting rid of them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { box, type Level } from '../collide.ts';
import { Btn } from '../contracts.ts';
import { BONNET_L, BONNET_R, CLIMBER, Horde, ROOF_EDGE, ZKind, ZState, type Zombie } from '../horde.ts';
import { Pane, Seat, T } from '../truck.ts';
import { Mount, Up, packUp } from '../upgrades.ts';
import { World, newCmd, type Player } from '../world.ts';

const field: Level = { brushes: [box('concrete', 0, -0.5, 900, 400, 1, 2400)], anchors: [], spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] };
function yard(speed: number, seed = 3) {
  const w = new World(field); w.edge = 4000;
  const h = w.horde = new Horde(w, seed); h.directorOn = false;
  const v = w.fleet.add(0, 0, 0, 0), c = newCmd(), at = { speed };
  const sit = (seat: number): Player => { const p = w.add(0, { x: 4, y: 0, z: 0, yaw: 0 }); assert.ok(w.fleet.enter(p, v, seat)); return p; };
  const step = (n: number, who?: Player, each?: (i: number) => void): void => {
    for (let i = 0; i < n; i++) { if (at.speed >= 0) { v.s[T.VZ] = at.speed; v.s[T.VX] = 0; } each?.(i); if (who) w.stepPlayer(who, c, 0); w.step(); }
  };
  const put = (slot: number, kind: number = ZKind.LEAPER): Zombie => { const z = h.spawn(0, 0, 40, kind)!; z.asleep = false; z.state = ZState.CLING; z.clingTruck = v.id; z.clingSlot = slot; z.timer = 0; return z; };
  return { w, h, v, c, at, sit, step, put };
}
const health = (p: Player): number => p.integrity.reduce((a, b) => a + b, 0);

test('leapers in the way of a fast truck land on its front: two on the bonnet, one on the roof, no more', () => {
  const { v, at, step, h } = yard(18), front = new Set<number>(); let most = 0;
  step(60 * 25, undefined, (i) => {
    if (i % 12 === 0) { const z = h.spawn(v.s[T.X] + ((i / 12) % 3 - 1) * 0.7, 0, v.s[T.Z] + 16, ZKind.LEAPER); if (z) z.asleep = false; }
    const on = h.list.filter((z) => z.live && z.state === ZState.CLING && z.clingSlot >= BONNET_L);
    for (const z of on) front.add(z.clingSlot);
    assert.equal(new Set(on.map((z) => z.clingSlot)).size, on.length, 'one to a place'); most = Math.max(most, on.length);
  });
  assert.equal(at.speed, 18); assert.deepEqual([...front].sort((a, b) => a - b), [BONNET_L, BONNET_R, ROOF_EDGE]); assert.ok(most <= 3);
  assert.equal(v.s[T.CLING], h.list.filter((z) => z.live && z.state === ZState.CLING).length, 'and each weighs on the truck');
});

test('it beats the windscreen in, then hurts the driver and jerks the wheel', () => {
  const { w, v, step, sit, put } = yard(15), d = sit(Seat.DRIVER); w.rules.hurt = true; const was = health(d); put(BONNET_L);
  const seen = [0]; step(Math.ceil(60 * CLIMBER.beat * 3) + 10, undefined, () => { if (seen.at(-1) !== v.glass[Pane.WIND]) seen.push(v.glass[Pane.WIND]); });
  if (seen.at(-1) !== v.glass[Pane.WIND]) seen.push(v.glass[Pane.WIND]);
  assert.deepEqual(seen, [0, 1, 2, 3]); assert.equal(health(d), was, 'safe behind the glass');
  let turn = 0; step(Math.ceil(60 * CLIMBER.beat) + 10, undefined, () => { turn = Math.max(turn, Math.abs(v.s[T.WY])); });
  assert.ok(health(d) < was, 'hurt through the hole'); assert.ok(turn > 0.08, `the truck swerves: ${turn}`);
});

test('braking hard throws it ahead, driving on and gentle braking do not; a hard swerve does', () => {
  for (const [g, off] of [[0.2, false], [0.8, true]] as const) {
    const q = yard(20), z = q.put(BONNET_R), side = q.put(0); q.step(60); assert.equal(z.state, ZState.CLING);
    q.step(60, undefined, () => { q.at.speed = Math.max(0, q.at.speed - (g * 9.81) / 60); });
    assert.equal(z.state !== ZState.CLING, off, `${g} g`); assert.equal(side.state, ZState.CLING, 'the one on the tailgate is pressed against it');
  }
  const q = yard(20), z = q.put(BONNET_L); q.step(30, undefined, () => { q.v.s[T.WY] = 1.2; }); assert.notEqual(z.state, ZState.CLING);
});

test('the passenger shoots it through the windscreen, which breaks; the roof seat kicks it off and the cab cannot', () => {
  const q = yard(12), p = q.sit(Seat.PASSENGER), z = q.put(BONNET_R); q.step(5, p);
  const was = z.hp; q.c.yaw = Math.atan2(z.x - p.s.x, z.z - 0.4 - p.s.z); q.c.pitch = Math.atan2(p.s.y + p.s.eye - (z.y + 0.33), Math.hypot(z.x - p.s.x, z.z - 0.4 - p.s.z)); q.c.buttons = Btn.FIRE;
  q.step(60, p); q.c.buttons = 0;
  assert.ok(z.hp < was || !z.live, `hit: ${was} to ${z.hp}`); assert.ok(q.v.glass[Pane.WIND] > 0, 'and there are holes in the glass');
  for (const [seat, gone] of [[Seat.PASSENGER, false], [Seat.ROOF, true]] as const) {
    const k = yard(12); k.v.kit[Mount.ROOF_R] = packUp(Up.PLATFORM, 1); const who = k.sit(seat), y = k.put(BONNET_L); k.step(5, who); k.c.buttons = Btn.KICK; k.step(3, who);
    assert.equal(y.state !== ZState.CLING, gone, `seat ${seat}`);
  }
});

test('the shock cage throws it clear', () => {
  const q = yard(12), z = q.put(BONNET_L); q.step(5); assert.ok(q.h.shockTruck(q.v) > 0); assert.equal(z.state, ZState.STAGGER);
});
