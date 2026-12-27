// What stands along the open road between one town and the next: poles with their wires, stones, dead trees, wrecks on the shoulder,
// plus seeded stops (towns with no rim so trucks drive right through, fuel stations, traders, roadblocks, raider camps, wrecks,
// home base gate, and out-of-date blocked forks). All solid, deterministic from the seed alone.
import { DESERT, makeKit, makeRng, newOut, type Kit, type Tagged } from './kit.ts';
import { buildHappening, happeningIn } from './happening-plan.ts';
import { buildRoadblock, roadblockIn } from './roadblock-plan.ts';
import { bareTree, boulder, car, crates, jersey, palm, truck } from './props.ts';
import { fuelStation, haulFurnish, powerStation } from './haul-props.ts';
import { HERO_Z, dressChunk, heroesOf, houseChunk, midChunk, standArt, townHouse, yardChunk } from './stream-art.ts';
import { regionAt } from './regions.ts';
import { CHUNK } from '../frame.ts';
import { dressStretch, strength } from './environs.ts';
import type { Highway } from './highway.ts';
import { POWER_Z, networkOf, type RoadFork, type RoadStop } from './network.ts';
import {
  PLACE_BY_KIND, detourForChunk, pickDistinctBuilding, placeForChunk, trackRegionAt,
  type DetourSite, type PlaceKind, type TrackId,
} from './tracks.ts';

/** Metres from the middle of the road to the poles, and between them: three to a chunk, so the row never breaks. */
const POLES = 11, GAP = CHUNK / 3;

/** A simple desert block building seated on the land (no rim/keepIn, open street corridor). */
function building(k: Kit, w: number, h: number, d: number, roofWall = true): void {
  k.put('plaster', 0, 0, 0, w, h, d);
  if (roofWall) {
    k.put('plaster', 0, h, -d / 2 + 0.16, w, 0.9, 0.32);
    k.put('plaster', 0, h, d / 2 - 0.16, w, 0.9, 0.32);
    k.put('plaster', -w / 2 + 0.16, h, 0, 0.32, 0.9, d);
    k.put('plaster', w / 2 - 0.16, h, 0, 0.32, 0.9, d);
  }
}

/** Pitched European timber/plaster house or concrete panel block (distinct silhouette from flat desert blocks). */
function euroBuilding(k: Kit, w: number, h: number, d: number, style: 'pitched' | 'panel' | 'bunker'): void {
  if (style === 'panel') {
    k.put('concrete', 0, 0, 0, w, h, d);
    k.put('dark', 0, h, 0, w * 0.96, 0.35, d * 0.96);
    // Stairwell core on roof
    k.put('concrete', w * 0.2, h, 0, Math.min(3.4, w * 0.3), 2.1, Math.min(3.4, d * 0.3));
    return;
  }
  if (style === 'bunker') {
    k.put('concrete', 0, 0, 0, w, h, d);
    k.put('concrete', 0, h, 0, w + 0.8, 0.7, d + 0.8);
    k.put('dark', 0, h * 0.55, d * 0.5, w * 0.55, 0.65, 0.35);
    return;
  }
  k.put('plaster', 0, 0, 0, w, h, d);
  // Stepped pitched roof tiers (purely solid boxes, no spires or religious shapes).
  for (let tier = 0; tier < 3; tier++) {
    const frac = 1 - tier * 0.28;
    k.put('wood', 0, h + tier * 0.75, 0, w * frac + 0.4, 0.75, d + 0.3);
  }
}

/** Build a distinct building variant chosen by `pickDistinctBuilding()` so no identical building repeats within 150 m. */
function distinctBuilding(k: Kit, track: TrackId, variant: number, w: number, h: number, d: number): void {
  if (track === 'europe') {
    const styles: readonly ('pitched' | 'panel' | 'bunker')[] = ['pitched', 'panel', 'bunker', 'pitched', 'panel', 'pitched', 'panel', 'bunker'];
    const s = styles[variant % styles.length];
    euroBuilding(k, w, h * (0.9 + (variant % 3) * 0.12), d, s);
  } else {
    building(k, w, h * (0.85 + (variant % 3) * 0.15), d, (variant & 1) === 0);
    if (variant % 4 === 1) k.put('wood', 0, h * 0.6, d * 0.5 + 1.4, w * 0.8, 0.25, 2.8); // shade awning
    if (variant % 4 === 2) k.put('metal', w * 0.22, h, -d * 0.2, 1.4, 1.3, 1.4); // rooftop AC/tank
  }
}

/** Build one of the 18 track places or 13 Stage 4 beyond-town places (strictly obeying content rules). */
function buildSpecialPlace(
  kind: PlaceKind,
  layout: number,
  track: TrackId,
  seed: number,
  z0: number,
  at: (off: number, z: number, size: number) => Kit,
  r: ReturnType<typeof makeRng>,
  /** Its plain houses too; a town has a main street of its own. */
  rows = true,
): void {
  const s = (layout & 1) ? -1 : 1;
  const spec = PLACE_BY_KIND[kind];
  let slot = 0;
  const putRow = (side: number, z: number, w: number, h: number, d: number): void => {
    if (!rows) return;
    const x = side * (22 + w * 0.5);
    const v = pickDistinctBuilding(seed, z0 + z, slot++, 8);
    distinctBuilding(at(x, z, Math.max(w, d) * 0.35), track, v, w, h, d);
  };
  switch (kind) {
    case 'salt-flats-stop':
    case 'oil-field': {
      // Industrial pumps & lattice flare stack / derrick off the highway
      const base = at(s * 28, 60, 4);
      base.put('concrete', 0, 0, 0, 14, 0.5, 18);
      for (const px of [-2.4, 2.4]) for (const pz of [-2.4, 2.4]) base.put('metal', px, 0.5, pz, 0.55, 14, 0.55);
      base.put('metal', 0, 14.5, 0, 3.6, 1.0, 3.6);
      base.put('metal', 0, 6.0, 0, 4.6, 0.45, 4.6);
      building(at(s * 42, 42 + layout * 6, 3.5), 9, 3.8, 11, true);
      crates(at(s * 18, 72, 0.8), 0, 0, 3);
      break;
    }
    case 'coast': {
      const tw = at(s * 36, 66, 3.5);
      tw.put('plaster', 0, 0, 0, 6.2, 16, 6.2);
      tw.put('dark', 0, 16, 0, 4.8, 2.6, 4.8);
      tw.put('metal', 0, 18.6, 0, 5.4, 0.8, 5.4);
      putRow(s, 36, 10, 4.2, 12);
      break;
    }
    case 'market-town':
    case 'roadside-village':
    case 'oasis-farm':
    case 'eu-village':
    case 'harbour':
    case 'panel-town':
    case 'ruined-city':
    case 'campus':
    case 'film-set': {
      // Wide pocket town with open central tarmac (>= 13 m clear each side) and distinct buildings
      const rows = spec.widePocket ? 3 : 2;
      for (const side of [-1, 1]) {
        for (let row = 0; row < rows; row++) {
          const z = 22 + row * 38 + ((layout * 7 + row * 5) % 9) - 4;
          const w = r.cm(9, 13.5), d = r.cm(10.5, 16), h = kind === 'panel-town' || kind === 'ruined-city' || kind === 'campus' ? r.cm(7, 11.5) : r.cm(3.8, 6.8);
          putRow(side, z, w, h, d);
          if (row === 1 && (kind === 'market-town' || kind === 'oasis-farm')) {
            // Market arcade / shade canopy along sidewalk (no religious structures)
            at(side * 15, z, 2).put('canvas', 0, 3.1, 0, 5.5, 0.28, 14);
          }
        }
      }
      // Gantry crane for harbour
      if (kind === 'harbour') {
        const g = at(s * 34, 64, 3);
        g.put('metal', -6, 0, 0, 1.1, 14, 1.1);
        g.put('metal', 6, 0, 0, 1.1, 14, 1.1);
        g.put('metal', 0, 13.5, 0, 16, 1.4, 2.2);
      }
      break;
    }
    case 'exclusion-zone':
    case 'industrial-belt': {
      // Hyperbolic stepped cooling tower + concrete turbine hall (generic industrial)
      const c = at(s * 42, 68, 5);
      c.put('concrete', 0, 0, 0, 15, 7, 15);
      c.put('concrete', 0, 7, 0, 12, 7, 12);
      c.put('concrete', 0, 14, 0, 13, 4, 13);
      euroBuilding(at(s * 24, 36, 4), 10, 5.4, 14, 'panel');
      jersey(at(s * 12, 54, 0.4), 0, 0, 'z');
      break;
    }
    case 'military-zone':
    case 'prison': {
      // Concrete bunkers & anti-tank dragon's teeth (strictly generic, zero markings)
      euroBuilding(at(-24, 52 + layout * 4, 3.5), 11, 3.8, 9, 'bunker');
      euroBuilding(at(24, 72 - layout * 4, 3.5), 11, 3.8, 9, 'bunker');
      for (let i = 0; i < 4; i++) {
        at(-14 - i * 2.4, 42 + i * 2.5, 0.5).put('concrete', 0, 0, 0, 1.3, 1.2, 1.3);
        at(14 + i * 2.4, 82 - i * 2.5, 0.5).put('concrete', 0, 0, 0, 1.3, 1.2, 1.3);
      }
      crates(at(s * 16, 62, 0.8), 0, 0, 3);
      break;
    }
    case 'toll-plaza': {
      // Overhead concrete canopy & toll booths straddling highway (leaving a clean 12 m central drive lane)
      const g = at(0, 64, 2);
      g.put('concrete', -13.5, 0, 0, 2.4, 5.8, 6.2);
      g.put('concrete', -7.2, 0, 0, 1.8, 5.8, 5.4);
      g.put('concrete', 7.2, 0, 0, 1.8, 5.8, 5.4);
      g.put('concrete', 13.5, 0, 0, 2.4, 5.8, 6.2);
      g.put('concrete', 0, 5.5, 0, 31, 1.2, 7.6);
      break;
    }
    case 'border-wall': {
      // Tall concrete wall across the plain with a single 13 m driveable steel gate
      const w = at(0, 64, 3);
      w.put('concrete', -24, 0, 0, 34, 6.8, 2.4);
      w.put('concrete', 24, 0, 0, 34, 6.8, 2.4);
      w.put('metal', 0, 5.8, 0, 14.5, 1.2, 2.6);
      euroBuilding(at(s * 18, 52, 3), 6.5, 4.4, 6.5, 'bunker');
      break;
    }
    case 'drive-in': {
      // Giant battered outdoor screen + projection hut
      const sc = at(s * 34, 64, 3);
      sc.put('metal', -7, 0, 0, 0.9, 13, 0.9);
      sc.put('metal', 7, 0, 0, 0.9, 13, 0.9);
      sc.put('plaster', 0, 4.2, 0, 16, 8.8, 0.8);
      car(at(s * 16, 56, 1.2), 0, 0, 'x', true);
      car(at(s * 20, 72, 1.2), 0, 0, 'x', true);
      break;
    }
    case 'quarry':
    case 'robot-factory': {
      // Stepped industrial hall + conveyor bridge + yard crates
      const h = at(s * 30, 62, 4.5);
      h.put('metal', 0, 0, 0, 16, 7.2, 22);
      h.put('concrete', -s * 9, 0, -4, 4, 10.5, 5);
      h.put('metal', -s * 4, 6.4, 0, 10, 1.4, 2.4);
      crates(at(s * 15, 52, 0.8), 0, 0, 3);
      crates(at(s * 15, 72, 0.8), 0, 0, 3);
      break;
    }
    case 'observatory': {
      const ob = at(s * 38, 64, 4.5);
      ob.put('concrete', 0, 0, 0, 13, 6.2, 13);
      ob.put('plaster', 0, 6.2, 0, 11.4, 3.6, 11.4);
      ob.put('plaster', 0, 9.8, 0, 8.2, 2.2, 8.2);
      ob.put('dark', 0, 7.8, 4.6, 2.2, 4.4, 2.6);
      break;
    }
    case 'ferry-crossing':
    case 'swamp': {
      const fb = at(s * 28, 64, 4);
      fb.put('metal', 0, 0, 0, 12, 2.6, 28);
      fb.put('plaster', 0, 2.6, -9, 9.5, 4.4, 6.5);
      truck(at(s * 28, 72, 1.4), 0, 0, 'z', true);
      break;
    }
    default: {
      // truck-stop / seed-vault / forest / mountain-pass / eu-mountain-pass / desert-base / europe-base
      putRow(s, 50 + layout * 3, 10.5, 4.6, 12.5);
      if (kind === 'seed-vault' || kind === 'forest') {
        const m = at(s * 32, 74, 2);
        m.put('metal', 0, 0, 0, 1.4, 17, 1.4);
        m.put('plaster', 0, 16, 0, 6.2, 1.1, 1.1);
      } else {
        crates(at(s * 14, 66, 0.8), 0, 0, 3);
        truck(at(s * 16, 82, 1.4), 0, 0, 'z', true);
      }
      break;
    }
  }
}

/** Build a 200-380 m off-road detour site (driveable pocket with secret loot / story fragment landmark). */
function buildDetour(detour: DetourSite, track: TrackId, at: (off: number, z: number, size: number) => Kit): void {
  const zInChunk = 64;
  const k = at(detour.offX, zInChunk, 4);
  if (track === 'europe') euroBuilding(k, 9, 4.4, 11, detour.secret === 'cellar' ? 'bunker' : 'pitched');
  else building(k, 9, 4.2, 11, true);
  // Tall mast or beacon frame so attentive players spot it 300 m off the highway!
  at(detour.offX + (detour.offX > 0 ? 7 : -7), zInChunk, 0.5).pole(0, 0, 12.5);
  crates(at(detour.offX - (detour.offX > 0 ? 7 : -7), zInChunk + 4, 0.8), 0, 0, 3);
}

function buildStop(
  road: Highway,
  stop: RoadStop,
  index: number,
  track: TrackId,
  seed: number,
  at: (off: number, z: number, size: number) => Kit,
  r: ReturnType<typeof makeRng>,
  /** Is there room for something this large? */
  room: (off: number, z: number, halfX: number, halfZ: number) => boolean,
): void {
  const s = stop.side || 1;
  const z0 = index * CHUNK;
  switch (stop.kind) {
    case 'fuel': fuelStation(at, s, 64); break;
    case 'trader': {
      // Walled scrapyard & trader post off the shoulder: stall canopy, supply stacks, mast, parked salvage truck.
      const yard = at(s * 25, 64, 8);
      yard.put('sand', 0, 0, 0, 26, 0.2, 36);
      yard.put(track === 'europe' ? 'concrete' : 'plaster', s * 12, 0, 0, 0.7, 3.2, 36);
      yard.put(track === 'europe' ? 'concrete' : 'plaster', 0, 0, -17.5, 24, 3.2, 0.7);
      yard.put(track === 'europe' ? 'concrete' : 'plaster', 0, 0, 17.5, 24, 3.2, 0.7);
      distinctBuilding(at(s * 32, 64, 5), track, index & 7, 8, 3.8, 11);
      yard.put('wood', -s * 1.5, 3.0, 0, 7.0, 0.36, 16);
      at(s * 20, 48, 0.3).pole(0, 0, 10.5);
      crates(at(s * 21, 56, 1), 0, 0, 3);
      crates(at(s * 21, 72, 1), 0, 0, 2);
      truck(at(s * 16, 86, 1.4), 0, 0, 'z', false);
      break;
    }
    case 'town': {
      // Two-chunk town straddling the highway: open central tarmac (>= 13 m clear each side) so trucks drive right through!
      const second = index > stop.chunk;
      const placed = placeForChunk(track, seed, stop.chunk, false);
      if (!second && placed.kind !== 'market-town' && placed.kind !== 'panel-town') {
        buildSpecialPlace(placed.kind, placed.layout, track, seed, z0, at, r, false);
      }
      let slot = 0;
      for (const side of [-1, 1]) {
        for (let row = 0; row < 3; row++) {
          const z = 20 + row * 40 + r.cm(-4, 4);
          // The main street: all six kinds in each half, in another order across the road.
          townHouse(road, stop.chunk, seed + stop.chunk + (second ? 3 : 0) + row + (side > 0 ? 3 : 0), side, 19.5, z, at, room);
          slot++;
          if (r.chance(0.65)) {
            const w2 = r.cm(8, 12), d2 = r.cm(10, 15), h2 = r.cm(4.0, 8.2);
            const x2 = side * (42 + w2 * 0.5), z2 = z + r.cm(-5, 5);
            const v2 = pickDistinctBuilding(seed, z0 + z2, slot++, 8);
            // The power station has that ground to itself.
            if (!(second && stop.power === side)) distinctBuilding(at(x2, z2, Math.max(w2, d2) * 0.35), track, v2, w2, h2, d2);
          }
          if (r.chance(0.55)) crates(at(side * 13.5, z + 10, 0.8), 0, 0, r.int(1, 3));
          if (r.chance(0.45)) car(at(side * 10.2, z - 8, 1.2), 0, 0, 'z', true);
        }
      }
      if (second && stop.power) powerStation(at, stop.power, POWER_Z);
      if (second) {
        const g = at(0, 114, 1);
        g.put('metal', -9.2, 0, 0, 0.8, 6.4, 0.8);
        g.put('metal', 9.2, 0, 0, 0.8, 6.4, 0.8);
        g.put('metal', 0, 5.8, 0, 19.2, 0.9, 0.7);
      }
      break;
    }
    case 'checkpoint': {
      const placed = placeForChunk(track, seed, index, false);
      if (placed.kind === 'toll-plaza' || placed.kind === 'border-wall' || placed.kind === 'military-zone') {
        buildSpecialPlace(placed.kind, placed.layout, track, seed, z0, at, r);
      }
      // Staggered roadblock chokepoint: tight lanes flanked by concrete barriers, guardhouse & watchtower.
      jersey(at(-4.3, 52, 0.4), 0, 0, 'x');
      jersey(at(-7.5, 52, 0.4), 0, 0, 'x');
      jersey(at(4.3, 68, 0.4), 0, 0, 'x');
      jersey(at(7.5, 68, 0.4), 0, 0, 'x');
      distinctBuilding(at(-16, 60, 3), track, 2, 6, 3.4, 7);
      const tow = at(16, 60, 2.5);
      for (const px of [-1.8, 1.8]) for (const pz of [-1.8, 1.8]) tow.put('metal', px, 0, pz, 0.5, 6.0, 0.5);
      tow.put('wood', 0, 5.6, 0, 4.8, 0.4, 4.8);
      tow.put('metal', 0, 6.0, -2.2, 4.8, 1.2, 0.4);
      tow.put('metal', 0, 6.0, 2.2, 4.8, 1.2, 0.4);
      crates(at(-11, 74, 0.8), 0, 0, 3);
      crates(at(11, 46, 0.8), 0, 0, 2);
      break;
    }
    case 'wreck': {
      truck(at(s * 9.5, 58, 1.4), 0, 0, 'z', true);
      car(at(s * 13.5, 70, 1.2), 0, 0, 'x', true);
      car(at(-s * 9.2, 76, 1.2), 0, 0, 'z', true);
      crates(at(s * 15, 62, 0.8), 0, 0, 3);
      break;
    }
    case 'camp': {
      for (let i = 0; i < 3; i++) {
        const x = s * (24 + (i % 2) * 11), z = 44 + i * 20;
        const v = pickDistinctBuilding(seed, z0 + z, i, 8);
        distinctBuilding(at(x, z, 3.5), track, v, 6.5, 3.1, 7.5);
      }
      for (let i = 0; i < 4; i++) jersey(at(s * 14, 42 + i * 14, 0.4), 0, 0, 'z');
      crates(at(s * 19, 64, 0.9), 0, 0, 3);
      truck(at(s * 17, 86, 1.4), 0, 0, 'z', false);
      break;
    }
    case 'home': {
      // Home Base Gate finale: fortified wall & heavy gate straddling the highway, side bunkers, approach yard.
      const g = at(0, 74, 3);
      g.put('concrete', -19, 0, 0, 22, 8.4, 3.2);
      g.put('concrete', 19, 0, 0, 22, 8.4, 3.2);
      g.put('metal', 0, 0, 0, 16.4, 6.8, 1.8);
      g.put('concrete', 0, 6.3, 0, 22, 2.2, 3.6);
      distinctBuilding(at(-26, 62, 4), track, 2, 8, 6.2, 8);
      distinctBuilding(at(26, 62, 4), track, 5, 8, 6.2, 8);
      jersey(at(-8, 46, 0.4), 0, 0, 'x');
      jersey(at(8, 46, 0.4), 0, 0, 'x');
      crates(at(-14, 54, 0.9), 0, 0, 3);
      crates(at(14, 54, 0.9), 0, 0, 3);
      break;
    }
  }
}

function buildForkBlock(fork: RoadFork, road: Highway, z0: number, at: (off: number, z: number, size: number) => Kit): void {
  const f = networkOf(road, road.length).forkAt(z0 + 64);
  const off = f ? f.offset : fork.side * fork.swing * 0.85;
  if (fork.blocked === 'rockslide') {
    for (let i = -3; i <= 3; i++) boulder(at(off + i * 2.8, 64 + ((i * 7) % 5), 1.8), 0, 0, 2.8 + (Math.abs(i) % 2) * 1.1);
  } else if (fork.blocked === 'bridge-out') {
    const b = at(off, 54, 2);
    b.put('concrete', 0, 0, 0, 12.4, 2.8, 3.6);
    jersey(at(off - 2.5, 44, 0.4), 0, 0, 'x');
    jersey(at(off + 2.5, 44, 0.4), 0, 0, 'x');
    const b2 = at(off, 78, 2);
    b2.put('concrete', 0, 0, 0, 12.4, 2.8, 3.6);
  }
}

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

  const track = road.track;
  const net = networkOf(road, road.length);
  const stop = net.stopAt(index);
  if (stop) buildStop(road, stop, index, track, road.seed, at, r, (off, z, hx, hz) => {
    const s = road.slope(z0 + z), x = road.x(z0 + z) + off * Math.sqrt(1 + s * s) - x0;
    return !out.brushes.some((b) => { const wx = Math.max(b.hx, b.hz), flat = b.hy < 0.4; return !flat && Math.abs(b.x - x) < hx + wx && Math.abs(b.z - z) < hz + wx; });
  });
  const bfork = net.blockedForkAt(index);
  if (bfork) buildForkBlock(bfork, road, z0, at);

  // Off-road detour site 200-380 m away from highway (Stage 4).
  const detour = detourForChunk(track, road.seed, index);
  if (detour) buildDetour(detour, track, at);

  // Periodic roadside beyond-town / track special places on non-stop chunks.
  let hasSpecial = false;
  // A stretch with a land shape of its own keeps such places out, and buildings from where the land rises, falls or is under water.
  const env = road.environIn(index), shut = !!env?.def.shut, build = (x: number, z: number): boolean => {
    if (!env || strength(env, z) < 0.12) return true;
    // Between canyon walls there is room only where they stand back.
    if (env.kind === 'canyon') return Math.abs(road.height(x, z) - road.y(z)) < 1.5;
    if (env.kind === 'birch-bog' || env.kind === 'arches' || (env.kind === 'lake-shore' && (x > road.x(z) ? 1 : -1) === env.side)) return false;
    const y = road.height(x, z) - road.y(z); return env.kind === 'causeway' || (y > -1.6 && y < 9);
  };
  if (!stop && index >= 3 && index % 5 === 3 && !shut) {
    const placed = placeForChunk(track, road.seed, index, false);
    buildSpecialPlace(placed.kind, placed.layout, track, road.seed, z0, at, r);
    hasSpecial = true;
  }

  // The Long Haul's own things. Where they stand, nothing else does.
  let planned = false, trees = 1, stones = 1;
  if (road.haul) {
    const first = road.haul.from(z0 - 100), next = road.haul.list[first];
    planned = next.z - 90 < z0 + CHUNK;
    haulFurnish(road.haul.list, first, index, at);
    ({ trees, stones } = regionAt(road.seed, z0 + CHUNK / 2));
  } else {
    const reg = trackRegionAt(track, road.seed, z0 + CHUNK / 2);
    trees = reg.trees * (env?.def.trees ?? 1);
    stones = reg.stones * (env?.def.stones ?? 1);
  }

  const side = (): number => (r.chance(0.5) ? 1 : -1);
  // What the crew runs into here (shared/happenings.ts): houses keep their distance from it.
  const hap = happeningIn(road, index);
  if (hap) buildHappening(hap, at);
  const block = hap ? undefined : roadblockIn(road, index), place = hap ?? block;
  if (block) buildRoadblock(block, at);
  const busy = !!stop || planned || hasSpecial || !!place;
  const minOff = busy ? 80 : 17;
  for (let n = Math.round(r.int(2, busy ? 3 : 5) * stones); n > 0; n--) {
    const off = side() * r.cm(minOff, 170), z = r.cm(6, CHUNK - 6), big = r.cm(1.2, 3.4);
    for (let i = r.int(1, 4), s = big, a = 0, b = 0; i > 0; i--, s *= r.cm(0.45, 0.7), a += side() * r.cm(1, 1.8) * big, b += side() * r.cm(0.4, 1.4) * big) if (s > 0.5 && z + b > 3 && z + b < CHUNK - 3 && Math.abs(off + a) > (busy ? 75 : 13)) boulder(at(off + a, z + b, s * 0.4), 0, 0, s);
  }
  const palmChance = track === 'europe' ? 0 : road.haul ? 0.06 : 0.2;
  for (let n = Math.round(r.int(1, busy ? 3 : 5) * trees); n > 0; n--) {
    const t = at(side() * r.cm(busy ? 75 : 14, 130), r.cm(3, CHUNK - 3), 0.2);
    if (palmChance > 0 && r.chance(palmChance)) palm(t, 0, 0); else bareTree(t, 0, 0);
  }
  if (!busy) {
    if (r.chance(0.3)) { const s = side(); car(at(s * r.cm(7.6, 11.4), r.cm(12, CHUNK - 12), 1.2), 0, 0, r.chance(0.7) ? 'z' : 'x', true); }
    else if (r.chance(0.12)) truck(at(side() * r.cm(8, 14), r.cm(16, CHUNK - 16), 1.4), 0, 0, 'z', r.chance(0.5));
    if (r.chance(0.14)) { const s = side(), z = r.cm(20, CHUNK - 20); for (let i = 0; i < 3; i++) if (r.chance(0.8)) jersey(at(s * (5.6 + i * 0.35), z + i * 3.1, 0.4), 0, 0, 'z'); }
    if (r.chance(0.12) && !shut) crates(at(side() * r.cm(8, 20), r.cm(10, CHUNK - 10), 0.8), 0, 0, r.int(1, 3));
  }
  // The whole ground of each model, the gaps between its solid parts included: nothing else may stand in those.
  const plots = new Map<object, [number, number, number, number]>(); let counted = 0;
  const taken = (x: number, z: number, hx: number, hz: number): boolean => {
    for (; counted < out.brushes.length; counted++) {
      const b = out.brushes[counted]; if (!b.art?.kind.startsWith('model:') || !b.solid) continue;
      const q = plots.get(b.art); if (!q) { plots.set(b.art, [b.min[0], b.max[0], b.min[2], b.max[2]]); continue; }
      q[0] = Math.min(q[0], b.min[0]); q[1] = Math.max(q[1], b.max[0]); q[2] = Math.min(q[2], b.min[2]); q[3] = Math.max(q[3], b.max[2]);
    }
    for (const q of plots.values()) if (x + hx > q[0] && x - hx < q[1] && z + hz > q[2] && z - hz < q[3]) return true;
    return false;
  };
  // Models that are fetched on the way, from seeds of their own: a landmark every few kilometres, smaller things in between.
  if (!road.haul) {
    const hero = heroesOf(road).find((h) => h.chunk === index);
    if (hero) standArt(at(hero.side * hero.off, HERO_Z, 3), hero.kind, hero.side < 0);
    else if ((!busy || place) && !detour && !bfork) {
      const f = net.forkAt(z0 + 64), free = (off: number): boolean => !f || Math.abs(off - f.offset) > 18;
      const spot = (off: number, z: number): [number, number] => { const s = road.slope(z0 + z); return [road.x(z0 + z) + off * Math.sqrt(1 + s * s), z0 + z]; };
      const clear = (off: number, z: number, hx: number, hz: number, maxSlope = 1.2): boolean => {
        if (z < hz + 2 || z > CHUNK - hz - 2) return false;
        if (place && Math.abs(z0 + z - place.z) < 34 + hz && Math.abs(off) < 36 + hx) return false;
        const [x, wz] = spot(off, z), was = out.brushes;
        if (!build(x, wz)) return false;
        // The road bends: both ends of the house/prop have to keep off it.
        for (const e of [-hz, 0, hz]) if (Math.abs(x - road.x(wz + e)) < hx + 9.5) return false;
        if (f && Math.abs(off - f.offset) < 14 + hx) return false;
        if (taken(x - x0, z, hx, hz)) return false;
        let lo = Infinity, hi = -Infinity;
        const sx = Math.min(4.4, Math.max(1.2, hx)), sz = Math.max(1, hz - 1);
        for (const a of [-sx, 0, sx]) for (const b of [-sz, 0, sz]) { const h = road.height(x + a, wz + b); lo = Math.min(lo, h); hi = Math.max(hi, h); }
        if (hi - lo > maxSlope) return false;
        for (const b of was) { const w = Math.max(b.hx, b.hz); if (Math.abs(b.x - (x - x0)) < hx + w && Math.abs(b.z - z) < hz + w) return false; }
        return true;
      };
      let homes: readonly { off: number; z: number; hx: number; hz: number }[] = [];
      if (index > 1) {
        const placed = homes = houseChunk(road, index, at, clear);
        yardChunk(road, index, placed, at, clear, {
          crates: (off, z, n) => crates(at(off, z, 0.8), 0, 0, n),
          car: (off, z, axis) => car(at(off, z, 1.2), 0, 0, axis, true),
          truck: (off, z) => truck(at(off, z, 1.4), 0, 0, 'z', true),
          boulder: (off, z, size) => boulder(at(off, z, size * 0.4), 0, 0, size),
          scrub: (off, z) => { const t = at(off, z, 0.2); if (palmChance > 0 && r.chance(palmChance)) palm(t, 0, 0); else bareTree(t, 0, 0); },
        });
        midChunk(road, index, at, clear, placed.map((h) => h.kind), false);
      }
      if ((!shut || env!.kind === 'dunes' || env!.kind === 'terraces' || env!.kind === 'snow-pass' || env!.kind === 'quarry-edge') && !place) dressChunk(road, index, (off, z, size) => at(off, z, size), free, (off, z, hx = 4, hz = 6) => { const [x, wz] = spot(off, z); if (!build(x, wz) || taken(x - x0, z, hx, hz)) return false; if (homes.some((h) => Math.abs(h.off - off) < h.hx + hx + 0.5 && Math.abs(h.z - z) < h.hz + hz + 0.5)) return false; for (let i = 0; i < out.brushes.length; i++) { const b = out.brushes[i]; if ((b.hy > 0.4 || (b.art && b.solid)) && Math.abs(b.x - (x - x0)) < b.hx + hx + 0.5 && Math.abs(b.z - z) < b.hz + hz + 0.5) return false; } return true; });
    } else if (!stop && !planned && !detour && !bfork && index > 1) {
      // Special-place chunks still get outer middle-distance silhouettes (68-125 m) so the horizon stays rich.
      const f = net.forkAt(z0 + 64);
      const spot = (off: number, z: number): [number, number] => { const s = road.slope(z0 + z); return [road.x(z0 + z) + off * Math.sqrt(1 + s * s), z0 + z]; };
      midChunk(road, index, at, (off, z, hx, hz, maxSlope = 2.0) => {
        if (z < hz + 2 || z > CHUNK - hz - 2) return false;
        const [x, wz] = spot(off, z), was = out.brushes;
        if (!build(x, wz)) return false;
        for (const e of [-hz, 0, hz]) if (Math.abs(x - road.x(wz + e)) < hx + 12) return false;
        if (f && Math.abs(off - f.offset) < 16 + hx) return false;
        if (taken(x - x0, z, hx, hz)) return false;
        let lo = Infinity, hi = -Infinity;
        const sx = Math.min(4.4, Math.max(1.2, hx)), sz = Math.max(1, hz - 1);
        for (const a of [-sx, 0, sx]) for (const b of [-sz, 0, sz]) { const h = road.height(x + a, wz + b); lo = Math.min(lo, h); hi = Math.max(hi, h); }
        if (hi - lo > maxSlope) return false;
        for (const b of was) { const w = Math.max(b.hx, b.hz); if (Math.abs(b.x - (x - x0)) < hx + w && Math.abs(b.z - z) < hz + w) return false; }
        return true;
      }, [], true);
    }
  }
  if (env) {
    const f = net.forkAt(z0 + 64), had = out.brushes.length;
    dressStretch(road, env, index, x0, out, at, (off, z, rad) => {
      const s = road.slope(z0 + z), x = road.x(z0 + z) + off * Math.sqrt(1 + s * s), g = net.forkAt(z0 + z) ?? f;
      if (g && Math.abs(x - road.x(z0 + z) - g.offset) < 7 + rad) return false;
      if (detour && Math.abs(x - road.x(z0 + z) - detour.offX) < 16 && Math.abs(z - 64) < 16) return false;
      for (let i = 0; i < had; i++) { const b = out.brushes[i]; if (Math.abs(b.x - (x - x0)) < b.hx + rad + 0.6 && Math.abs(b.z - z) < b.hz + rad + 0.6) return false; }
      return true;
    });
  }
  return out.brushes;
}
