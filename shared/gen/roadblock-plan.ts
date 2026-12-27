// Where a road may be closed at night, from its seed alone: about one every 8 to 12 km, clear of stops, landmarks, forks and other places.
// Here only what stands on the shoulders for good, an old checkpoint by day; shared/roadblocks.ts drags the wrecks across when it is dark.
import { CHUNK } from '../frame.ts';
import { happeningsOf } from './happening-plan.ts';
import type { Highway } from './highway.ts';
import { cm, makeRng, type Kit } from './kit.ts';
import { networkOf } from './network.ts';
import { boulder, car, container, crates, jersey, truck } from './props.ts';
import { planSetPieces } from './setpieces.ts';
import { heroesOf } from './stream-art.ts';

/** A heap of wrecks, a convoy left standing, a toll gate that came down, the rubble of a bridge. */
export const BlockKind = { WRECKS: 0, CONVOY: 1, GATE: 2, RUBBLE: 3 } as const;
/** Metres: the first at this at the earliest, and how much later at most; then from one to the next. Clear of happenings, of set pieces. */
const FIRST = 3000, FIRST_VARY = 1800, NEXT = 8000, NEXT_VARY = 4000, CLEAR = [170, 125], PIECE = 260;
export interface Roadblock { i: number; kind: number; z: number; /** Where its loot lies: 1 is right. */ side: -1 | 1 }

const plans = new WeakMap<Highway, readonly Roadblock[]>();
export function roadblocksOf(road: Highway): readonly Roadblock[] {
  let list = plans.get(road);
  if (list) return list;
  const out: Roadblock[] = [], r = makeRng((road.seed ^ 0x71b10c) >>> 0);
  if (!road.haul) {
    const net = networkOf(road, road.length), haps = happeningsOf(road), heroes = heroesOf(road), pieces = road.dead ? planSetPieces(road, road.length) : [], last = net.totalM - 9 * CHUNK;
    // A crowded short road may have no quiet place for one: then a little nearer to the others.
    const free = (z: number, clear: number): boolean => {
      const c = Math.floor(z / CHUNK), l = z - c * CHUNK;
      return l >= 30 && l <= 98 && c % 5 !== 3 && !net.stopAt(c) && !road.environIn(c)?.def.shut && net.stops.every((s) => Math.abs(z - s.z) > 260) && net.forks.every((f) => z < f.fromZ - 60 || z > f.toZ + 60)
        && haps.every((h) => Math.abs(z - h.z) > clear) && heroes.every((h) => Math.abs(z - (h.chunk + 0.5) * CHUNK) > 110) && pieces.every((p) => Math.abs(z - p.z) > PIECE);
    };
    let kind = r.int(0, 3);
    const from = FIRST + r.int(0, FIRST_VARY / 4) * 4;
    for (const clear of CLEAR) for (let z = from; z < last && (clear === CLEAR[0] || !out.length);) {
      if (!free(z, clear)) { z += 4; continue; }
      out.push({ i: out.length, kind, z, side: r.chance(0.5) ? 1 : -1 });
      kind = (kind + r.int(1, 3)) % 4; z += NEXT + r.int(0, NEXT_VARY / 4) * 4;
    }
  }
  plans.set(road, out);
  return out;
}
export const roadblockIn = (road: Highway, chunk: number): Roadblock | undefined => road.haul ? undefined : roadblocksOf(road).find((b) => Math.floor(b.z / CHUNK) === chunk);

/** The shoulders: enough to make going round slow, never on the tarmac. */
export function buildRoadblock(b: Roadblock, at: (off: number, z: number, size: number) => Kit): void {
  const z = cm(b.z - Math.floor(b.z / CHUNK) * CHUNK), s = b.side, K = BlockKind;
  crates(at(s * 13.5, z + 7, 1), 0, 0, 2);
  switch (b.kind) {
    case K.WRECKS: for (const e of [-1, 1]) { car(at(e * 11, z, 1.4), 0, 0, 'x', true); car(at(e * 15, z + e * 2, 1.2), 0, 0, 'z', true); } break;
    case K.CONVOY: truck(at(-s * 10.6, z + 3, 1.6), 0, 0, 'z', false); truck(at(s * 10.8, z - 5, 1.6), 0, 0, 'z', true); jersey(at(-s * 14, z, 0.4), 0, 0, 'x'); break;
    case K.GATE:
      for (const e of [-1, 1]) { const k = at(e * 9.4, z, 0.8); k.put('concrete', 0, 0, 0, 0.9, 4.6, 0.9); k.deco('metal', 0, 4.6, 0, 1.1, 0.25, 1.1, { tint: -0.3 }); jersey(at(e * 12.4, z, 0.4), 0, 0, 'x'); }
      container(at(s * 18, z + 2, 2.6), 0, 0, 'z', 0, true); break;
    case K.RUBBLE:
      for (const e of [-1, 1]) { const k = at(e * 10.2, z, 1.8); k.put('concrete', 0, 0, 0, 2.2, 5.4, 1.8); k.deco('metal', 0.5, 5.4, 0.2, 0.06, 1.1, 0.06, { tint: -0.4 }); k.deco('metal', -0.6, 5.4, -0.3, 0.06, 0.8, 0.06, { tint: -0.4 }); boulder(at(e * 13.4, z + e, 1.2), 0, 0, 1.7); boulder(at(e * 12.6, z - 3, 1), 0, 0, 1.1); }
      break;
  }
}
