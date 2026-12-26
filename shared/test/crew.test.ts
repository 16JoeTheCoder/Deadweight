import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Match } from '../match.ts';
import { RoadPhase } from '../road-types.ts';
import { Seat, T } from '../truck.ts';
import { placeOf } from '../contracts.ts';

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
test('haul: losing the truck ends the run', () => {
  const m = match({ length: 'long', haul: true });
  m.attach(link, 0); m.world.fleet.list[0].s[T.DEAD] = 1;
  for (let i = 0; i < 300; i++) m.tick();
  assert.equal(m.open!.haul!.view.phase, RoadPhase.LOST);
});
