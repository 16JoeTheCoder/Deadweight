// What a road trip meets between its stops: fifteen kinds of place, laid out from the road's seed alone, and what of each is solid.
// `furnish` builds them into the chunks on server and screen alike; shared/happenings.ts runs them, client/src/happenings-view.ts
// draws whatever moves. The tarmac is never closed: at least one lane, or the shoulder beside it, stays free.
import { CHUNK } from '../frame.ts';
import { mast } from './haul-props.ts';
import type { Highway } from './highway.ts';
import { cm, makeRng, type Kit } from './kit.ts';
import { networkOf, powerSpot } from './network.ts';
import { apc, bags, boulder, car, container, crates, jersey, tent, tower, truck } from './props.ts';
import { planSetPieces } from './setpieces.ts';
import { heroesOf } from './stream-art.ts';

export const HapKind = { PLANE: 0, SMOKE: 1, TANKER: 2, TURRET: 3, NEST: 4, SIREN: 5, MINES: 6, CONVOY: 7, BROKEN: 8, SNIPER: 9, TOLL: 10, ROOFS: 11, BUS: 12, HERD: 13, ALARM: 14 } as const;
const BOTH = [0, 1, 2, 3, 4, 5, 6, 7], RAIDERS = [...BOTH, 8, 9, 10, 11], DEAD = [...BOTH, 12, 13, 14];
/** Metres: before the first, from one to the next, before the same kind comes again, and clear of stops, set pieces, landmarks and forks. */
export const FIRST = 830, GAP = 750, REPEAT = 6000, STOP_CLEAR = 130, PIECE_CLEAR = 150, HERO_CLEAR = 100, FORK_CLEAR = 30;
/** And from where a battery stands: a crew halts there for a while, out of a sniper's sight. */
export const POWER_CLEAR = 190;
/** `z` is its middle in metres down the road; `side` 1 is right. */
export interface Happening { i: number; kind: number; z: number; side: -1 | 1 }

const plans = new WeakMap<Highway, readonly Happening[]>();
export function happeningsOf(road: Highway): readonly Happening[] {
  let list = plans.get(road);
  if (list) return list;
  const out: Happening[] = [], pool = road.dead ? DEAD : RAIDERS, r = makeRng((road.seed ^ 0x3a99e1 ^ (road.dead ? 0x5e4d : 0)) >>> 0);
  if (!road.haul) {
    const net = networkOf(road, road.length), heroes = heroesOf(road), pieces = road.dead ? planSetPieces(road, road.length) : [], cells = net.stops.filter((s) => s.power).map((s) => powerSpot(s, road).z), last = net.totalM - 9 * CHUNK, was = new Map<number, number>();
    const free = (z: number): boolean => {
      const c = Math.floor(z / CHUNK), l = z - c * CHUNK;
      return l >= 36 && l <= 92 && c % 5 !== 3 && !net.stopAt(c) && net.stops.every((s) => z < s.z - STOP_CLEAR || z > s.z + STOP_CLEAR + (s.kind === 'town' ? CHUNK : 0))
        && cells.every((c) => Math.abs(z - c) > POWER_CLEAR) && net.forks.every((f) => z < f.fromZ - FORK_CLEAR || z > f.toZ + FORK_CLEAR) && pieces.every((p) => Math.abs(z - p.z) > PIECE_CLEAR) && heroes.every((h) => Math.abs(z - (h.chunk + 0.5) * CHUNK) > HERO_CLEAR);
    };
    for (let z = FIRST + r.int(0, 40) * 4; z < last;) {
      if (!free(z)) { z += 4; continue; }
      const can = pool.filter((k) => z - (was.get(k) ?? -1e9) >= REPEAT);
      const kind = r.pick(can), x = road.x(z), rough = (s: number): number => { let n = 0; for (const o of [10, 16, 24]) n += Math.abs(road.height(x + s * o, z) - road.y(z)) + Math.abs(road.height(x + s * o, z - 16) - road.height(x + s * o, z + 16)); return n; };
      // On the flatter side, where a truck can pull up beside it.
      out.push({ i: out.length, kind, z, side: rough(1) <= rough(-1) ? 1 : -1 });
      was.set(kind, z);
      z += GAP + r.int(0, 60) * 4;
    }
  }
  plans.set(road, out);
  return out;
}
/** The one with its middle in this chunk. */
export const happeningIn = (road: Highway, chunk: number): Happening | undefined => road.haul ? undefined : happeningsOf(road).find((h) => Math.floor(h.z / CHUNK) === chunk);

/** Across (towards its side) and along: where the mines lie, and the middle of the cleared path. */
export const MINE_AT: readonly (readonly [number, number])[] = [[1.8, -16], [-2.4, -13], [-4.8, -7], [0.3, -3], [2.5, 3], [-3.4, 6], [-0.9, 12], [1.9, 17]], PATH = 6.6;
/** Crates that fell from the plane: along the verge. */
export const DROP_AT: readonly number[] = [-74, -46, -20, 14, 44, 72], DROP_OFF = 6;
/** The trucks of the convoy: across, along. */
export const CONVOY_AT: readonly (readonly [number, number])[] = [[9.6, -26], [-9.8, 0], [9.8, 25]];
/** How high the nest hangs, the sniper stands and the ambush lies. */
export const NEST_H = 13, DECK_H = 6.4, ROOF_H = 5.4;

type At = (off: number, z: number, size: number) => Kit;
/** Solid, but drawn by the screen's own hand because it moves. */
const moving = (k: Kit, x: number, z: number, w: number, h: number, d: number): void => { const done = k.tag('moving'); k.put('metal', x, 0, z, w, h, d); done(); };

/** A twin-engined freighter on its belly, nose to the road: fuselage along x, `k` turned so that +x is the nose. */
function plane(k: Kit): void {
  const { r } = k, skin = 0.32, tube = (x: number, y: number, R: number, L: number, tint: number): void => {
    // A round body out of flat strips through the middle, each tipped a little further.
    for (let i = 0; i < 6; i++) k.loose('metal', x, y, 0, L - i * 0.012, R * 2, R * 0.54, 0, i * 8, tint - (i & 1) * 0.03);
  };
  k.put('metal', 0, 0, 0, 15, 2.5, 2.3, { tint: skin });
  tube(0, 1.35, 1.5, 15, skin); tube(8, 1.25, 1.24, 1.6, skin - 0.05); tube(9.1, 1.15, 0.8, 1.2, skin - 0.4);
  // Cab glass, a row of ports, the torn cargo door and the hold behind it.
  k.deco('dark', 7.7, 1.95, 0, 1.1, 0.5, 2.2); for (let x = -5; x <= 5; x += 2) k.deco('dark', x, 1.7, 0, 0.5, 0.42, 3.06);
  k.deco('dark', -4.4, 0.4, -0.9, 2.6, 1.9, 1.3, { tint: -0.1 });
  // High wing: one half still up, the other broken down to the ground; an engine on each.
  k.put('metal', 1.6, 2.7, 0, 3, 0.36, 5, { tint: skin - 0.05 });
  k.loose('metal', 1.6, 3.5, 6.6, 2.8, 0.3, 9, 0, -3, skin); k.loose('metal', 1.6, 1.6, -5.6, 2.8, 0.3, 7.6, 1, -7, skin);
  for (const [y, z] of [[3, 4.6], [0.9, -6.4]]) { for (let i = 0; i < 4; i++) k.loose('metal', 2.7, y, z, 3 - i * 0.02, 1.2, 0.5, 0, i * 12, -0.25); k.deco('dark', 4.3, y - 0.3, z, 0.4, 0.6, 0.6); k.loose('dark', 4.45, y, z, 0.08, 3.1, 0.26, 0, z > 0 ? 5 : 17, 0.1); k.loose('dark', 4.45, y, z, 0.08, 2.4, 0.26, 0, z > 0 ? 29 : 41, 0.1); }
  // The tail has snapped and leans.
  for (let i = 0; i < 6; i++) k.loose('metal', -9.6, 1.5 + (i % 2) * 0.01, 0.4, 4, 2 , 0.7, 3, i * 8, skin - 0.08);
  k.loose('metal', -10.8, 3.6, 0.7, 2, 3.4, 0.24, 3, 2, skin); k.loose('canvas', -10.9, 4.5, 0.72, 2.02, 0.7, 0.27, 3, 2, -0.35); k.loose('metal', -10.9, 2.4, 0.6, 1.6, 0.2, 6, 3, 1, skin);
  // The furrow it cut and what came off.
  for (let i = 0; i < 5; i++) boulder(k, r.cm(6, 11), r.cm(-4, 4), r.cm(0.5, 1));
  for (let i = 0; i < 9; i++) k.loose('metal', r.cm(-9, 11), 0.15, r.cm(-8, 8), r.cm(0.5, 1.8), 0.1, r.cm(0.4, 1.4), r.int(0, 95), r.int(-6, 6), 0.1);
}

/** What stands in chunk `h` lies in, at metres `z` of it. */
export function buildHappening(h: Happening, at: At): void {
  const s = h.side, z = cm(h.z - Math.floor(h.z / CHUNK) * CHUNK), K = HapKind;
  switch (h.kind) {
    case K.PLANE: plane(at(s * 24, z, 6).at(0, 0, s > 0 ? 2 : 0)); break;
    // One lane shut; whoever keeps to the middle just gets by.
    case K.SMOKE: car(at(s * 4.2, z, 1), 0, 0, 'x', true); car(at(s * 7.4, z + 3.6, 1), 0, 0, 'z', true); break;
    case K.TANKER: truck(at(s * 9.6, z, 1.6), 0, 0, 'z', true); crates(at(s * 13.4, z - 3, 1), 0, 0, 2); break;
    case K.TURRET: {
      const post = at(s * 10.6, z, 0.8);
      moving(post, 0, 0, 1.5, 1.1, 1.5);
      bags(at(s * 8.6, z, 0.6), 0, 0, 4.4, 'z', 0.8);
      tent(at(s * 19, z - 7, 3), 0, 0, 'x', 5); tent(at(s * 19.5, z + 6, 3), 0, 0, 'x', 5);
      crates(at(s * 13.6, z + 9, 1), 0, 0, 3); container(at(s * 24, z, 3), 0, 0, 'z', 0, true);
      break;
    }
    case K.NEST: { const k = at(s * 11, z, 1.6); mast(k, NEST_H - 0.6, 2.6); k.put('concrete', 0, 0, 0, 1.2, 0.9, 1.2); crates(at(s * 14.6, z + 3, 1), 0, 0, 1); break; }
    case K.SIREN: { const k = at(s * 9.2, z, 1); moving(k, 0, 0, 0.4, 4.6, 0.4); moving(k, s * 0.4, 2.7, 2.2, 1.7, 2.2); bags(at(s * 12.4, z, 0.6), 0, 0, 5, 'z', 0.9); break; }
    case K.MINES: crates(at(s * 11.6, z + 24, 1), 0, 0, 3); jersey(at(-s * 8.4, z - 24, 0.4), 0, 0, 'x'); jersey(at(-s * 8.4, z + 24, 0.4), 0, 0, 'x'); car(at(-s * 8.6, z + 4, 1.2), 0, 0, 'z', true); break;
    case K.CONVOY: CONVOY_AT.forEach(([o, d], i) => { const k = at(s * o, z + d, 1.6); if (i === 1) apc(k, 0, 0, 'z'); else truck(k, 0, 0, 'z', false); }); crates(at(s * 13.4, z - 24, 1), 0, 0, 2); crates(at(s * 13.6, z + 20, 1), 0, 0, 3); break;
    case K.BROKEN: truck(at(s * 9, z, 1.6).at(0, 0, 2), 0, 0, 'z', false); crates(at(s * 12.8, z + 3, 1), 0, 0, 2); break;
    case K.SNIPER: tower(at(s * 16.5, z, 1.8), 0, 0, DECK_H); bags(at(s * 12, z - 6, 0.6), 0, 0, 4, 'x'); crates(at(s * 13.2, z + 4, 1), 0, 0, 2); break;
    case K.TOLL: for (const e of [-1, 1]) { car(at(e * 9.6, z, 1.4), 0, 0, 'x', true); jersey(at(e * 7.6, z + 3, 0.5), 0, 0, 'z'); } moving(at(s * 7.3, z, 0.4), 0, 0, 0.7, 1.1, 0.7); bags(at(s * 12.6, z - 6, 0.6), 0, 0, 4, 'x'); break;
    case K.ROOFS: for (const e of [-1, 1]) { const k = at(e * 10, z + e * 3, 2.4); container(k, 0, 0, 'z', 0, e === s); container(k, 0, 0, 'z', 2.7); } crates(at(s * 10, z - 5.6, 1), 0, 0, 2); break;
    case K.BUS: moving(at(s * 8.9, z, 1.5), 0, 0, 2.5, 3, 10.4); break;
    case K.HERD: for (const e of [-1, 1]) for (const d of [-22, -16, 16, 22]) { const k = at(e * 13, z + d, 0.3); k.put('wood', 0, 0, 0, 0.18, 1.3, 0.18, { tint: -0.3 }); k.deco('wood', 0, 0.9, 1.6, 0.08, 0.14, 5, { tint: -0.3 }); } break;
    case K.ALARM: car(at(s * 8.6, z, 1.2), 0, 0, 'z', false); jersey(at(s * 11.4, z - 4, 0.5), 0, 0, 'z'); break;
  }
}
