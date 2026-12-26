// Six frantic people on generated maps, jumping, sliding and swinging at random: nobody may end up in a wall, under the ground, off the map or stuck.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newTrace } from '../collide.ts';
import { Btn } from '../contracts.ts';
import { legOf } from '../match.ts';
import { World } from '../world.ts';

test('nobody leaves the world or gets into a wall', () => {
  let r = 77; const rnd = (): number => (r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 2 ** 32, tr = newTrace();
  for (const [i, kind] of (['town', 'wadi', 'depot', 'checkpoint', 'finale', 'town', 'wadi', 'depot'] as const).entries()) {
    const { level } = legOf({ seed: 31 + i * 31, node: 1, kind, act: kind === 'finale' || i % 2 ? 2 : 1 }), w = new World(level);
    const l = Array.from({ length: 6 }, () => ({ p: w.add(0, level.spawn, () => {}), yaw: rnd() * 6, x: 0, z: 0, still: 0 }));
    for (let t = 0; t < 3600; t++) {
      l.forEach((q, k) => {
        const c = q.p.cmd;
        if (rnd() < 0.02) q.yaw = rnd() * 6.28;
        if (rnd() < 0.015) c.pitch = rnd() * 1.6 - 1.1;
        if (rnd() < 0.05) c.mx = Math.floor(rnd() * 3) - 1;
        c.yaw = q.yaw; c.mz = rnd() < 0.95 ? 1 : -1; q.p.s.hp = 100;
        c.buttons = Btn.SPRINT | (rnd() < 0.12 ? Btn.JUMP : 0) | (t % 70 < 25 && k % 2 ? Btn.SLIDE : 0) | (t % 110 < 60 ? Btn.GRAPPLE : 0);
      });
      w.step();
      if (t % 10) continue;
      for (const q of l) {
        const { s } = q.p, y = s.y + 0.6, where = `${kind} ${31 + i * 31}, tick ${t}, ${s.x.toFixed(1)} ${s.y.toFixed(1)} ${s.z.toFixed(1)}`;
        assert.ok(!level.brushes.some((b) => { if (!b.solid) return false; for (let n = 0; n < b.planes.length; n += 4) if (b.planes[n] * s.x + b.planes[n + 1] * y + b.planes[n + 2] * s.z - b.planes[n + 3] > -0.12) return false; return true; }), `in a wall: ${where}`);
        w.col.sweep(s.x, y, s.z, 0, -60, 0, 0.3, 0.12, tr); assert.ok(tr.t < 1, `nothing underfoot: ${where}`);
        if (Math.hypot(s.x - q.x, s.z - q.z) > 0.6) { q.x = s.x; q.z = s.z; q.still = 0; } else assert.ok(++q.still < 72, `stuck: ${where}`);
      }
    }
  }
});
