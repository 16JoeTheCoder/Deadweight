import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Match } from '../match.ts';
import { RoadPhase } from '../road-types.ts';
import { Seat, T } from '../truck.ts';
import { Broke, placeOf } from '../contracts.ts';

const link = { send() {}, receive: () => null };
const match = (open: object): Match => new Match({ mode: 'open', rttMs: 0, lossPct: 0, bots: 0, rules: { hurt: false }, tuning: {}, online: true, open: { seed: 7, trucks: 1, length: 'short', trip: true, ...open } } as never);
const modes = { open: {}, dead: { dead: true }, haul: { haul: true } } as const;
for (const [name, more] of Object.entries(modes)) {
  test(`${name}: a second person joins into a seat, the truck waits for one on foot, and a leaver's machine goes on`, () => {
    const m = match(more);
    const w = m.world, a = m.attach(link, 0), b = m.attach(link, 1), n = w.players.filter((p) => p.team === 0).length;
    assert.equal(n, 5, 'joining takes a place in the crew, not a new body');
    assert.ok(b.player.s.seat, 'and that place is a seat'); assert.equal(a.player.brain, null, 'no machine thinks for a person'); assert.equal(b.player.brain, null);
    const v = w.fleet.list[0], z = v.s[T.Z];
    // The first person walks beside the truck; whoever drives must wait.
    if (a.player.s.seat) w.fleet.leave(a.player, false, true);
    a.player.s.x = v.s[T.X] + 6; a.player.s.z = v.s[T.Z];
    for (let i = 0; i < 600; i++) m.tick();
    assert.ok(Math.abs(v.s[T.Z] - z) < 3, `the truck left without them: ${(v.s[T.Z] - z).toFixed(1)} m`);
    // Aboard but not at the wheel: somebody drives.
    for (const s of [Seat.PASSENGER, Seat.GUNNER, Seat.LEFT, Seat.RIGHT, Seat.REAR]) if (!a.player.s.seat && v.seats[s] < 0) w.fleet.enter(a.player, v, s);
    assert.ok(a.player.s.seat); const z1 = v.s[T.Z] + w.originZ * 128;
    for (let i = 0; i < 900; i++) m.tick();
    assert.ok(v.s[T.Z] + w.originZ * 128 - z1 > 30, 'nobody took the wheel');
    m.detach(b); assert.ok(b.player.brain, 'a machine carries on');
    assert.equal(m.attach(link, 1, b.player).player, b.player, 'and it is theirs again when they come back');
    assert.ok(placeOf(b.player.s.seat) >= 0);
  });
}
const run = (m: Match, s: number): void => { for (let i = 0; i < s * 60; i++) m.tick(); };
test('whoever dies far down the road comes back at the truck, never at the start', () => {
  const m = match({}), w = m.world, me = m.attach(link, 0).player, v = w.fleet.list[0];
  if (!me.s.seat || placeOf(me.s.seat) === Seat.DRIVER) w.fleet.enter(me, v, v.seats.findIndex((s, k) => k > 0 && s < 0));
  run(m, 40);
  const bot = w.players.find((p) => p.brain && p.team === 0 && placeOf(p.s.seat) !== Seat.DRIVER)!;
  assert.ok(v.s[T.Z] + w.originZ * 128 > 400, 'the truck is well away');
  w.kill(bot, bot.id);
  run(m, 5);
  assert.ok(bot.s.alive); assert.ok(bot.s.seat, 'back aboard a moving truck');
  assert.ok(Math.hypot(bot.spawn.x - v.s[T.X], bot.spawn.z - v.s[T.Z]) < 8);
});
test('riders clear a jammed gun and mend a dead engine by themselves', () => {
  const m = match({ haul: true }), w = m.world; m.attach(link, 0);
  run(m, 5);
  const v = w.fleet.list[0], bot = w.players.find((p) => p.brain && placeOf(p.s.seat) > Seat.GUNNER)!;
  bot.s.jam = 1; w.fleet.setPart(v, Broke.ENGINE, 1);
  run(m, 90);
  assert.equal(bot.s.jam & 1, 0); assert.ok(w.fleet.state(v, Broke.ENGINE) < 0.94, 'it runs again');
});
test('haul: losing the truck ends the run', () => {
  const m = match({ length: 'long', haul: true });
  m.attach(link, 0); m.world.fleet.list[0].s[T.DEAD] = 1;
  for (let i = 0; i < 300; i++) m.tick();
  assert.equal(m.open!.haul!.view.phase, RoadPhase.LOST);
});
