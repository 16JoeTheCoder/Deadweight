// The worst fight, kept up: six machines in two trucks, 60 of the dead round them, three heaps and an abomination, while the road goes on being built.
import type { Match } from '../../../shared/match.ts';
import { ZKind } from '../../../shared/horde.ts';
import { rand, nextSeed } from '../../../shared/math.ts';
import { NET } from '../../../shared/tuning.ts';
import { T } from '../../../shared/truck.ts';

export function fill(match: Match): () => void {
  const w = match.world, h = w.horde!;
  for (const p of w.players) if (p.team === 0 && !p.brain) match.open!.give(p);
  let seed = 7, n = 0;
  const near = (r: number, kind: number): void => { const v = w.fleet.list[0].s; seed = nextSeed(seed); const a = rand(seed) * 6.28; h.spawn(v[T.X] + Math.cos(a) * r, v[T.Y], v[T.Z] + Math.sin(a) * r, kind); };
  return () => {
    // Their pages would answer 100 ms later; unanswered, everything would be sent again and again.
    for (const c of match.host.clients) { c.ackTick = w.tick - (w.tick % NET.snapshotEvery) - 6; c.ackBits = -1; if (w.tick % 6 === 0) c.ackEvent = c.sentEvent; }
    // Nobody wins or loses here, and the truck never dies.
    for (const v of w.fleet.list) if (v.live) { v.hull = 1; v.s[T.FUEL] = 1; }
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
