import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isHead } from '../arsenal.ts';
import { Btn, LimbBit, Move, Op, placeOf, seatOf, truckOf } from '../contracts.ts';
import { Arm, Leg, SPEAKER, deal, gait, hands, junkAt, junkLimbs, setJunk } from '../junk.ts';
import { Match } from '../match.ts';
import { newCmd } from '../world.ts';
import { PODS, Phase } from '../pods.ts';
import { CRADLE, Seat, T } from '../truck.ts';
import type { Player } from '../world.ts';

const match = (open: object = {}): Match => new Match({ mode: 'open', rttMs: 0, lossPct: 0, bots: 0, rules: { hurt: true }, tuning: {}, online: true, open: { seed: 7, trucks: 1, length: 'short', trip: true, ...open } });
const run = (m: Match, s: number, each?: () => void): void => { for (let i = 0; i < s * 60; i++) { m.tick(); each?.(); } };
const rider = (m: Match): Player => m.world.players.find((p) => p.team === 0 && placeOf(p.s.seat) === Seat.LEFT)!;
const whole = (p: Player): boolean => (p.s.mask & 0x3f) === 0x3f;

for (const [name, more] of Object.entries({ trip: {}, dead: { dead: true }, haul: { haul: true, length: 'long' } })) {
  test(`${name}: a finished robot's head flies into a cradle of the moving truck, keeps its ultimate, and is welded together`, () => {
    const m = match(more), w = m.world, pods = w.pods!;
    run(m, 25);
    const v = w.fleet.list[0], p = rider(m);
    p.s.powerId = 3; pods['purse'].scrap = 0;
    const from = [p.s.x, p.s.z], z0 = v.s[T.Z] + w.originZ * 128;
    w.fleet.leave(p); p.s.x = from[0] - 9; p.s.z = from[1] - 60;
    w.damage(p, p.id, LimbBit.TORSO, 9999, p.s.x, p.s.y, p.s.z, 0, 0, 0, 0);
    assert.ok(isHead(p) && p.s.alive, 'the head goes on'); assert.equal(p.s.powerId, 3);
    let flew = false, t = 0;
    while (!p.s.seat && t < 14 * 60) { m.tick(); t++; flew ||= p.s.on === 63; }
    assert.ok(flew); assert.ok(placeOf(p.s.seat) >= CRADLE, `in a cradle, not ${placeOf(p.s.seat)}`);
    assert.ok(Math.hypot(p.s.x - v.s[T.X], p.s.z - v.s[T.Z]) < 3, 'which is on the truck');
    assert.ok(t < 11 * 60, `${t / 60} s`);
    run(m, 22);
    assert.ok(!isHead(p) && whole(p), 'welded after a while'); assert.equal(p.s.powerId, 3, 'the ultimate stayed with the head');
    assert.ok(junkLimbs(p.s.junk).length >= 4, 'out of junk'); assert.equal(truckOf(p.s.seat), v.id); assert.ok(placeOf(p.s.seat) < CRADLE);
    void z0;
  });
}
test('hands on the cradle: three seconds, scrap that costs more each time, sound parts', () => {
  const m = match(), w = m.world, pods = w.pods!, purse = pods['purse'];
  run(m, 3);
  const v = w.fleet.list[0], mate = w.players.find((p) => p.team === 0 && placeOf(p.s.seat) === Seat.PASSENGER)!;
  purse.scrap = 40;
  for (const cost of [10, 15]) {
    const p = rider(m) ?? w.players.find((q) => q.team === 0 && q !== mate && placeOf(q.s.seat) > Seat.PASSENGER)!;
    w.kill(p, p.id);
    let n = 0; while (pods.down.get(p.id)?.phase !== Phase.CRADLE && n++ < 900) m.tick();
    const c = w.fleet.choices(mate) >>> 16; assert.equal((c >> 4) & 63, 13, 'the key offers it');
    const had = purse.scrap; let k = 0;
    while (pods.work(v, 1 << 4) < 1) k++;
    assert.ok(Math.abs(k / 60 - PODS.hands) < 0.1); assert.equal(had - purse.scrap, cost);
    assert.ok(junkLimbs(p.s.junk).length <= 2 && junkAt(p.s.junk, 4) === 0, 'the leg asked for is sound');
  }
});
test('a squad of heads steers by itself and is welded together again', () => {
  const m = match({ dead: true }), w = m.world, pods = w.pods!, v = w.fleet.list[0];
  run(m, 20);
  const crew = w.players.filter((p) => p.team === 0), z = v.s[T.Z] + w.originZ * 128;
  for (const p of crew) w.kill(p, p.id);
  assert.ok(crew.every(isHead));
  let steered = 0; run(m, 14, () => { if (w.tick - v.steered < 2) steered++; });
  assert.ok(crew.every((p) => p.s.seat || !isHead(p)), 'all aboard'); assert.ok(steered > 100, 'one of them leans on the wheel');
  assert.ok(v.s[T.Z] + w.originZ * 128 > z + 20);
  run(m, 14);
  assert.ok(crew.every((p) => p.s.alive) && crew.filter((p) => !isHead(p)).length >= 4); assert.equal(pods.rebuilds >= 0, true);
});
test('junk is dealt and felt the same on both ends', () => {
  let n = 1; const rnd = (): number => (n = (n * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 300; i++) { const j = deal(rnd, i & 0x3e); assert.equal(junkLimbs(j).filter((k) => k && i & (1 << k)).length, 0); assert.ok(!(junkAt(j, 2) === Arm.DOOR && junkAt(j, 3) === Arm.DOOR)); assert.ok(j < 4096); }
  const pipe = setJunk(0, 3, Arm.PIPE); assert.ok(hands(pipe, 63) > 1); assert.equal(hands(pipe, 63 & ~LimbBit.ARM_R), 1);
  assert.notEqual(gait(setJunk(0, 4, Leg.POST), 63, 1, 0), 1); assert.equal(gait(0, 63, 1, 0), 1);
  // The same world twice: the same welds.
  const once = (): string => { const m = match({ dead: true }); run(m, 5); const p = rider(m); w(m, p); return p.s.junk + ' ' + m.world.pods!.rebuilds; };
  const w = (m: Match, p: Player): void => { m.world.kill(p, p.id); run(m, 32); };
  assert.equal(once(), once());
});
test('a carried head is thrown about fifteen metres, or shoots from an empty shoulder', () => {
  const m = match(), w = m.world; run(m, 1);
  const [a, b] = w.players.filter((p) => p.team === 0 && placeOf(p.s.seat) > 0);
  a.brain = b.brain = null;
  for (const p of [a, b]) w.fleet.leave(p);
  a.s.x += 30; a.s.y = 30; w.kill(b, b.id);
  assert.ok(w.arsenal.lift(a, b)); a.s.mask &= ~LimbBit.ARM_L;
  const shots = w.bullets.count, c = newCmd(); c.buttons = Btn.FIRE; w.stepPlayer(b, c, 0);
  assert.equal(w.bullets.count, shots + 1);
  w.arsenal.setDown(b); w.pods!.throwOff(a, b);
  const x = b.s.x, z = b.s.z, y = b.s.y; let t = 0;
  while (b.s.y > y - 1.1 && t++ < 200) { c.buttons = 0; w.stepPlayer(b, c, 0); }
  const d = Math.hypot(b.s.x - x, b.s.z - z); assert.ok(d > 8 && d < 17, `${d} m`);
  void Op; void Move; void seatOf; void SPEAKER;
});
