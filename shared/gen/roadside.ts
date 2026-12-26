// What stands along the open road between one town and the next: poles with their wires, stones, dead trees, wrecks on the shoulder.
// All of it is solid, so it comes from the seed like the ground and is the same for everybody.
import { DESERT, makeKit, makeRng, newOut, type Kit, type Tagged } from './kit.ts';
import { bareTree, boulder, car, crates, jersey, palm, truck } from './props.ts';
import { CHUNK } from '../frame.ts';
import type { Highway } from './highway.ts';

/** Metres from the middle of the road to the poles, and between them: three to a chunk, so the row never breaks. */
const POLES = 11, GAP = CHUNK / 3;

export function furnish(road: Highway, index: number, cx: number): Tagged[] {
  const out = newOut(), r = makeRng((Math.imul(road.seed ^ 0x51ab, 48271) + Math.imul(index, 69621)) >>> 0), k = makeKit(out, r, DESERT, { x: 0, y: 0, z: 0, q: 0, flip: false }), z0 = index * CHUNK, x0 = cx * CHUNK;
  /** A kit standing on the land, `off` metres to the right of the road; `size` is how far its foot reaches, so that it never hangs in the air. */
  const at = (off: number, z: number, size: number): Kit => {
    const s = road.slope(z0 + z), x = road.x(z0 + z) + off * Math.sqrt(1 + s * s), h = (a: number, b: number): number => road.height(x + a, z0 + z + b);
    return k.at(Math.round((x - x0) * 100) / 100, z, 0, false, Math.min(h(-size, -size), h(size, -size), h(-size, size), h(size, size)) - 0.06);
  };
  for (let i = 0; i < 3; i++) at(POLES, Math.round((i + 0.5) * GAP * 100) / 100, 0.2).pole(0, 0, 7.4);
  // The first stretch stays clear: the crew starts there.
  if (index < 1) return out.brushes;
  const side = (): number => (r.chance(0.5) ? 1 : -1);
  for (let n = r.int(2, 5); n > 0; n--) {
    // Stones lie in groups, the big one first.
    const off = side() * r.cm(17, 170), z = r.cm(6, CHUNK - 6), big = r.cm(1.2, 3.4);
    for (let i = r.int(1, 4), s = big, a = 0, b = 0; i > 0; i--, s *= r.cm(0.45, 0.7), a += side() * r.cm(1, 1.8) * big, b += side() * r.cm(0.4, 1.4) * big) if (s > 0.5 && z + b > 3 && z + b < CHUNK - 3 && Math.abs(off + a) > 13) boulder(at(off + a, z + b, s * 0.4), 0, 0, s);
  }
  for (let n = r.int(1, 5); n > 0; n--) { const t = at(side() * r.cm(14, 130), r.cm(3, CHUNK - 3), 0.2); if (r.chance(0.2)) palm(t, 0, 0); else bareTree(t, 0, 0); }
  if (r.chance(0.3)) { const s = side(); car(at(s * r.cm(6.4, 10), r.cm(12, CHUNK - 12), 1.2), 0, 0, r.chance(0.7) ? 'z' : 'x', true); }
  else if (r.chance(0.12)) truck(at(side() * r.cm(8, 14), r.cm(16, CHUNK - 16), 1.4), 0, 0, 'z', r.chance(0.5));
  if (r.chance(0.14)) { const s = side(), z = r.cm(20, CHUNK - 20); for (let i = 0; i < 3; i++) if (r.chance(0.8)) jersey(at(s * (5.6 + i * 0.35), z + i * 3.1, 0.4), 0, 0, 'z'); }
  if (r.chance(0.12)) crates(at(side() * r.cm(8, 20), r.cm(10, CHUNK - 10), 0.8), 0, 0, r.int(1, 3));
  return out.brushes;
}
