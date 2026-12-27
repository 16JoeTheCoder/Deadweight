// The worst fight, kept up: six machines in two trucks, two of them in tow behind the first with a harpoon line and the Thumper on it, 60 of the dead round them, three heaps and an abomination, while the road goes on being built.
import type { Match } from '../../../shared/match.ts';
import { Rope } from '../../../shared/contracts.ts';
import { TOW, isTowed, towId } from '../../../shared/tow.ts';
import { Mount, Up, packUp } from '../../../shared/upgrades.ts';
import { ZKind } from '../../../shared/horde.ts';
import { rand, nextSeed } from '../../../shared/math.ts';
import { NET } from '../../../shared/tuning.ts';
import { T } from '../../../shared/truck.ts';

/** How often the lines were there when looked at: two robots in tow and one catch, of three. */
export const lines = { live: 0, looks: 0 };
export function fill(match: Match): () => void {
  const w = match.world, h = w.horde!;
  for (const p of w.players) if (p.team === 0 && !p.brain) match.open!.give(p);
  let seed = 7, n = 0;
  const near = (r: number, kind: number): void => { const v = w.fleet.list[0].s; seed = nextSeed(seed); const a = rand(seed) * 6.28; h.spawn(v[T.X] + Math.cos(a) * r, v[T.Y], v[T.Z] + Math.sin(a) * r, kind); };
  let fitted = false;
  /** Two in tow and something on the harpoon, hooked again as soon as it is lost. */
  const tow = (): void => {
    const v = w.fleet.list[0], shop = w.workshop; if (!shop || !v?.live) return;
    if (!fitted) { fitted = true; shop.set(v, Mount.BUMPER, packUp(Up.HARPOON, 1)); shop.set(v, Mount.BED_FL, packUp(Up.THUMPER, 1)); }
    const two = w.players.filter((p) => p.team === 0).slice(-2);
    if (n % 30 === 0) { lines.looks += 3; for (const p of two) if (isTowed(p.s.rwho)) lines.live++; if (shop.harpoons.of(v.id).some((r) => r.line.live)) lines.live++; }
    for (const [i, p] of two.entries()) {
      if (!p.s.alive || isTowed(p.s.rwho)) continue;
      if (p.s.seat) w.fleet.leave(p);
      const r = w.fleet.tow(v.id, 0, p); if (!r) continue;
      p.s.x = r.x - r.fx * TOW.start + (i ? 1.5 : -1.5); p.s.z = r.z - r.fz * TOW.start; p.s.y = r.y; p.s.vx = r.vx; p.s.vz = r.vz; p.s.vy = 0;
      p.s.rope = Rope.ATTACHED; p.s.rwho = towId(v.id); p.s.rlen = TOW.start; p.s.rbit = p.s.rtap = p.s.rtear = p.s.rt = p.s.rticks = 0;
    }
    if (n % 30 || shop.harpoons.of(v.id).some((r) => r.line.live)) return;
    let best = 30, at = null; for (const z of h.list) if (z.live) { const d = Math.hypot(z.x - v.s[T.X], z.z - v.s[T.Z]); if (d < best) { best = d; at = z; } }
    const g = w.players.find((p) => p.team === 0 && p.s.alive && p.s.seat); if (!at || !g) return;
    shop.harpoons.fire(v, g, Math.atan2(at.x - g.s.x, at.z - g.s.z), Math.atan2(g.s.y + g.s.eye - at.y - 0.9, Math.hypot(at.x - g.s.x, at.z - g.s.z)));
  };
  return () => {
    // Their pages would answer 100 ms later; unanswered, everything would be sent again and again.
    for (const c of match.host.clients) { c.ackTick = w.tick - (w.tick % NET.snapshotEvery) - 6; c.ackBits = -1; if (w.tick % 6 === 0) c.ackEvent = c.sentEvent; }
    // Nobody wins or loses here, and the truck never dies.
    for (const v of w.fleet.list) if (v.live) { v.hull = 1; v.s[T.FUEL] = 1; }
    tow();
    if (n++ % 30) return;
    let live = 0, big = 0; for (const z of h.list) if (z.live) { live++; if (z.kind >= ZKind.YOKE) big++; }
    if (!big) near(25, ZKind.LANDSLIDE);
    for (; live < 60; live++) near(18 + (live % 5) * 6, live % 9 ? ZKind.RUNNER : ZKind.LEAPER);
    const v = w.fleet.list[0].s;
    for (const q of h.piles) if (q.live && Math.hypot(q.x - v[T.X], q.z - v[T.Z]) > 90) h.collapsePile(q, -1);
    for (let k = h.piles.filter((q) => q.live).length; k < 3; k++) {
      const x = v[T.X] + 14 + k * 8, z = v[T.Z] + 20, z0 = h.spawn(x, v[T.Y], z, ZKind.RUNNER);
      if (z0 && h.feedPile(z0, { id: 9000 + n + k, x, y: v[T.Y], z, nx: 1, nz: 0, width: 6, topY: v[T.Y] + 4, dropSide: 0 })) { const q = h.piles.find((o) => o.wallId === 9000 + n + k)!; q.feed = 30; q.height = 3.5; }
    }
  };
}
