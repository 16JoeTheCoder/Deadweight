// The open road as the server runs it: get in, drive several kilometres, and the world is moved along without anybody noticing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { seatOf, Move } from '../contracts.ts';
import { newCmd } from '../world.ts';
import { Match, levelOf } from '../match.ts';
import { ClientSession } from '../net.ts';
import { Land } from '../land.ts';
import { Stream } from '../stream.ts';
import { DT } from '../tuning.ts';
import { Gear, T } from '../truck.ts';

test('driving four kilometres down the road at 100 ms and 5% loss, over several moves of the world', () => {
  const open = { seed: 5, trucks: 1 }, m = new Match({ mode: 'open', rttMs: 100, lossPct: 5, bots: 0, open, rules: {}, tuning: {} });
  const land = new Land(), stream = new Stream(open.seed, land, 3, 2), c = new ClientSession(levelOf('open', undefined, open), land, m.link.client), cmd = newCmd();
  stream.step(40, 40);
  c.onShift = () => { land.origin(c.originX, c.originZ); shifts++; };
  const me = m.host.clients[0].player, v = m.world.fleet.list[0];
  m.world.fleet.enter(me, v, 0);
  let shifts = 0, gap = 0, still = 0;
  for (let t = 0; t < 60 * 260 && v.s[T.Z] + m.world.originZ * 128 < 4000; t++) {
    const s = c.own;
    if (s) {
      const ax = c.trucks[0].axes, z = s[T.Z] + c.originZ * 128 + 9 + Math.hypot(s[T.VX], s[T.VZ]) * 0.7, want = Math.atan2(stream.road.x(z) - s[T.X] - c.originX * 128, z - s[T.Z] - c.originZ * 128), have = Math.atan2(ax[6], ax[8]);
      const fast = Math.hypot(s[T.VX], s[T.VZ]), rpm = s[T.REV] * 9.55;
      cmd.mx = Math.max(-1, Math.min(1, (want - have) * 4)); cmd.mz = fast > 24 ? 0 : 1;
      cmd.drive = 16 | (s[T.GEAR] < Gear.FIRST ? Gear.FIRST : rpm > 3600 && s[T.SHIFT] <= 0 ? Math.min(Gear.TOP, s[T.GEAR] + 1) : s[T.GEAR]);
    }
    c.tick(t * DT, cmd); c.interpolate(1); stream.step(c.s.z, c.s.z); m.tick();
    if (t > 120 && c.own) { gap = Math.max(gap, Math.abs(c.own[T.Y] - land.height(c.own[T.X], c.own[T.Z]) - 0.66)); if (Math.hypot(v.s[T.VX], v.s[T.VZ]) < 1) still++; }
  }
  assert.equal(me.s.move, Move.SEAT); assert.equal(me.s.seat, seatOf(0, 0));
  assert.ok(v.s[T.Z] + m.world.originZ * 128 >= 4000, `got to ${v.s[T.Z] + m.world.originZ * 128}`);
  assert.ok(shifts >= 3 && m.world.originZ >= 24, `${shifts} moves`);
  assert.ok(c.truckWorst < 0.05, `worst correction ${c.truckWorst} in ${c.truckFixes}`);
  assert.ok(gap < 1.2 && still < 300, `gap ${gap}, stood ${still}`);
});
