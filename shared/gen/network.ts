// Seeded road network for Open Road: stops (towns, fuel stations, traders, wrecks, roadblocks, raider camps, home gate),
// branching forks (including out-of-date blocked routes still drawn open on the paper map), and named landmarks.
// Pure seeded math, deterministic across all runtimes, zero per-tick allocations.
import { CHUNK } from '../frame.ts';
import { makeRng } from './kit.ts';
import type { Highway } from './highway.ts';
import { placeForChunk } from './tracks.ts';

export type TripLength = 'short' | 'long' | 'story' | 'haul';
export type StopKind = 'fuel' | 'trader' | 'town' | 'wreck' | 'checkpoint' | 'camp' | 'home';
export type BlockKind = 'none' | 'bridge-out' | 'rockslide';

export interface RoadStop {
  id: number;
  kind: StopKind;
  name: string;
  /** Chunk index along +Z, and world Z in metres. */
  chunk: number;
  z: number;
  /** World X of the highway at `z`. */
  x: number;
  /** Side of the highway for off-shoulder stops (-1 left, +1 right, 0 straddles road). */
  side: -1 | 0 | 1;
  /** True for fuel stations, traders, and town exits (saves checkpoint). */
  checkpoint: boolean;
  /** A town's power station, by the way out of it: which side of the road (see `powerSpot`). */
  power?: -1 | 1;
  /** Scrap or fuel richness 1..3. */
  tier: number;
}

export interface RoadFork {
  id: number;
  name: string;
  /** Starting and rejoining Z (metres). */
  fromZ: number;
  toZ: number;
  /** Chunk where the spur branches off and where an out-of-date block lies. */
  fromChunk: number;
  blockChunk: number;
  /** -1 west/left, +1 east/right, and lateral swing in metres. */
  side: -1 | 1;
  swing: number;
  /** Out-of-date road status: drawn as open on the old paper map, physically blocked in the world. */
  blocked: BlockKind;
}

export interface Landmark {
  name: string;
  kind: 'mesa' | 'tower' | 'flats' | 'wadi' | 'crater';
  x: number;
  z: number;
}

export const TRIP_CHUNKS: Record<TripLength, number> = {
  /** ~15.4 km (3 legs, ~30 min with stops and fights). */
  short: 120,
  /** ~30.7 km (6 legs, ~60 min). */
  long: 240,
  /** ~61.4 km (12 legs, The Road Home story). */
  story: 480,
  /** 100 km cap for the Long Haul arcade mode. */
  haul: 782,
};
export const TRIP_LEGS: Record<TripLength, number> = { short: 3, long: 6, story: 12, haul: 20 };
/** Starting world Z (metres) for leg `leg` (0-based) on a trip of `length`. */
export function legStartM(leg: number, length: TripLength): number {
  if (leg <= 0) return 40;
  const total = TRIP_CHUNKS[length] * CHUNK, legs = TRIP_LEGS[length];
  return Math.round(Math.min(total - CHUNK * 4, (leg / legs) * total));
}

const PREFIX = ['Dry', 'Red', 'Salt', 'Crow', 'Ash', 'Iron', 'Low', 'Broken', 'Nine', 'Dust', 'Copper', 'Cold', 'White', 'Grey', 'Sun', 'Hollow'];
const TOWN_N = ['Well', 'Kiln', 'Crossing', 'Mill', 'Post', 'Market', 'Yard', 'Gate', 'Basin', 'Hollow'];
const FUEL_N = ['Pumps', 'Station', 'Stop', 'Tank', 'Depot', 'Service'];
const TRADER_N = ['Bazaar', 'Post', 'Exchange', 'Garage', 'Shed', 'Lot'];
const CHECK_N = ['Barrier', 'Toll', 'Checkpoint', 'Gate', 'Bridge', 'Pass'];
const CAMP_N = ['Outpost', 'Camp', 'Roost', 'Hideout', 'Scrapyard'];
const WRECK_N = ['Convoy', 'Wreck', 'Pileup', 'Derelict', 'Hulk'];
const LAND_N: Record<Landmark['kind'], string[]> = {
  mesa: ['Mesa', 'Butte', 'Bluff', 'Shelf'],
  tower: ['Mast', 'Relay', 'Spire', 'Silo'],
  flats: ['Flats', 'Pan', 'Alkali', 'Bed'],
  wadi: ['Wadi', 'Wash', 'Gulch', 'Cut'],
  crater: ['Crater', 'Pit', 'Sink', 'Bowl'],
};
const FORK_N = ['Old Freight Track', 'Bypass Spur', 'Quarry Road', 'Salt Track', 'Canyon Cut', 'Service Loop', 'Old Survey Line', 'Dry River Road'];

/** Chunks: where the first pumps may stand, and the least from one station to the next (the stop after that is up to 14 further). */
const FIRST_FUEL = 36, FUEL_EVERY = 47;
/** Places big enough to be a city. */
const CITIES: ReadonlySet<string> = new Set(['ruined-city', 'panel-town', 'harbour']);
/** Metres into the second chunk of its town, and from the middle of the road, at which a power station's battery stands. */
export const POWER_Z = 80, POWER_OFF = 40;
/** Where that is in the world. */
export function powerSpot(s: RoadStop, road: Highway): { x: number; z: number } {
  const z = (s.chunk + 1) * CHUNK + POWER_Z, k = road.slope(z);
  return { x: road.x(z) + (s.power ?? 1) * POWER_OFF * Math.sqrt(1 + k * k), z };
}

export class RoadNetwork {
  readonly seed: number;
  readonly length: TripLength;
  readonly totalChunks: number;
  readonly totalM: number;
  readonly stops: readonly RoadStop[];
  readonly forks: readonly RoadFork[];
  readonly landmarks: readonly Landmark[];
  private readonly byChunk = new Map<number, RoadStop>();
  private readonly forkBlockByChunk = new Map<number, RoadFork>();

  constructor(road: Highway, length: TripLength = 'short') {
    this.seed = road.seed;
    this.length = length;
    this.totalChunks = TRIP_CHUNKS[length];
    this.totalM = this.totalChunks * CHUNK;
    const r = makeRng((this.seed ^ (length === 'story' ? 0x5707a1 : length === 'long' ? 0x2f6e2b1 : 0x6a09e667)) >>> 0);
    const used = new Set<string>();
    const pickName = (pool: readonly string[]): string => {
      for (let i = 0; i < 24; i++) {
        const n = `${r.pick(PREFIX)} ${r.pick(pool)}`;
        if (!used.has(n)) { used.add(n); return n; }
      }
      return `${r.pick(PREFIX)} ${r.pick(pool)}`;
    };

    const stops: RoadStop[] = [];
    // Place stops every 8..13 chunks (~1.0..1.7 km) along the highway, starting around chunk 8..10.
    // Pattern ensures regular fuel stations, towns, traders, wrecks, roadblocks and raider camps.
    const cycle: StopKind[] = ['wreck', 'town', 'checkpoint', 'trader', 'camp', 'town', 'wreck', 'camp'];
    let ci = 0, fuelAt = FIRST_FUEL - FUEL_EVERY, towns = 0;
    let chunk = r.int(7, 10);
    while (chunk < this.totalChunks - 8) {
      let kind = cycle[ci % cycle.length];
      // Pumps come by distance, 6 to 8 km apart; everything else takes its turn.
      if (chunk - fuelAt >= FUEL_EVERY) { kind = 'fuel'; fuelAt = chunk; }
      else ci++;
      const z = (chunk + 0.5) * CHUNK;
      const x = Math.round(road.x(z) * 10) / 10;
      const side: -1 | 0 | 1 = (kind === 'town' || kind === 'checkpoint') ? 0 : (r.chance(0.5) ? 1 : -1);
      const pool = kind === 'town' ? TOWN_N : kind === 'fuel' ? FUEL_N : kind === 'trader' ? TRADER_N : kind === 'checkpoint' ? CHECK_N : kind === 'camp' ? CAMP_N : WRECK_N;
      const stop: RoadStop = {
        id: stops.length,
        kind,
        name: pickName(pool),
        chunk,
        z,
        x,
        side,
        checkpoint: kind === 'fuel' || kind === 'trader' || kind === 'town',
        tier: chunk > this.totalChunks * 0.6 ? 3 : chunk > this.totalChunks * 0.3 ? 2 : 1,
      };
      // Every second town has a power station, and every city.
      if (kind === 'town' && (towns++ % 2 === 1 || CITIES.has(placeForChunk(road.track, this.seed, chunk).kind))) stop.power = Math.imul(this.seed ^ chunk, 0x9e3779b1) < 0 ? 1 : -1;
      stops.push(stop);
      this.byChunk.set(chunk, stop);
      // Towns span 2 chunks so you drive through a real desert settlement; its exit chunk is also linked.
      if (kind === 'town') this.byChunk.set(chunk + 1, stop);
      chunk += kind === 'town' ? r.int(10, 14) : r.int(8, 12);
    }

    // Never a road without one.
    if (!stops.some((s) => s.power)) { const t = stops.filter((s) => s.kind === 'town').pop(); if (t) t.power = 1; }

    // Home Base Gate finale at the end of the road.
    const homeChunk = this.totalChunks - 2;
    const homeZ = (homeChunk + 0.5) * CHUNK;
    const home: RoadStop = {
      id: stops.length,
      kind: 'home',
      name: 'Home Gate',
      chunk: homeChunk,
      z: homeZ,
      x: Math.round(road.x(homeZ) * 10) / 10,
      side: 0,
      checkpoint: true,
      tier: 3,
    };
    stops.push(home);
    this.byChunk.set(homeChunk, home);
    this.stops = stops;

    // Seeded secondary forks and out-of-date blocked routes (3 on short, 6 on long, 10 on story).
    const forks: RoadFork[] = [];
    const forkCount = length === 'story' ? 10 : length === 'long' ? 6 : 3;
    const span = Math.floor((this.totalChunks - 20) / forkCount);
    for (let i = 0; i < forkCount; i++) {
      const fromChunk = 12 + i * span + r.int(0, Math.max(1, Math.floor(span * 0.35)));
      const lenChunks = r.int(5, 8);
      const toChunk = Math.min(this.totalChunks - 6, fromChunk + lenChunks);
      const side: -1 | 1 = (i % 2 === 0 ? 1 : -1) * (r.chance(0.25) ? -1 : 1) as -1 | 1;
      // Half of forks are out-of-date (bridge gone or rockslide) — drawn open on the paper map!
      const blocked: BlockKind = i === 0 || i % 2 === 1 ? (i % 4 === 1 ? 'bridge-out' : 'rockslide') : 'none';
      const blockChunk = fromChunk + Math.max(1, Math.floor((toChunk - fromChunk) * 0.45));
      const fork: RoadFork = {
        id: i,
        name: FORK_N[(i + r.int(0, FORK_N.length - 1)) % FORK_N.length],
        fromZ: fromChunk * CHUNK + 24,
        toZ: toChunk * CHUNK - 24,
        fromChunk,
        blockChunk,
        side,
        swing: r.int(85, 165),
        blocked,
      };
      forks.push(fork);
      if (blocked !== 'none') this.forkBlockByChunk.set(blockChunk, fork);
    }
    this.forks = forks;

    // Named landmarks off the road for map orientation.
    const landmarks: Landmark[] = [];
    const kinds: Landmark['kind'][] = ['mesa', 'tower', 'flats', 'wadi', 'crater'];
    const lmCount = length === 'story' ? 24 : length === 'long' ? 14 : 8;
    for (let i = 0; i < lmCount; i++) {
      const z = ((i + 0.5) / lmCount) * this.totalM;
      const side = i % 2 === 0 ? -1 : 1;
      const k = kinds[(i + r.int(0, kinds.length - 1)) % kinds.length];
      landmarks.push({
        name: pickName(LAND_N[k]),
        kind: k,
        x: Math.round((road.x(z) + side * r.int(120, 290)) * 10) / 10,
        z: Math.round(z),
      });
    }
    this.landmarks = landmarks;
  }

  /** The Long Haul plans its own places, so the road has none of these. */
  bare(): this { (this.stops as RoadStop[]).length = 0; (this.forks as RoadFork[]).length = 0; this.byChunk.clear(); this.forkBlockByChunk.clear(); return this; }
  stopAt(chunk: number): RoadStop | undefined { return this.byChunk.get(chunk); }
  blockedForkAt(chunk: number): RoadFork | undefined { return this.forkBlockByChunk.get(chunk); }

  /** If `z` lies along a secondary fork spur, returns its world X offset from the main highway and active flag. */
  forkAt(z: number): { fork: RoadFork; offset: number; progress: number } | null {
    for (let i = 0; i < this.forks.length; i++) {
      const f = this.forks[i];
      if (z >= f.fromZ && z <= f.toZ) {
        const u = (z - f.fromZ) / (f.toZ - f.fromZ);
        // Smooth bell curve: 0 at both junctions, peaks at f.swing in the middle.
        const s = 4 * u * (1 - u);
        const bell = s * s * (3 - 2 * s);
        return { fork: f, offset: f.side * f.swing * bell, progress: u };
      }
    }
    return null;
  }

  /** Nearest stop ahead of or at world Z. */
  nextStop(z: number): RoadStop {
    for (let i = 0; i < this.stops.length; i++) if (this.stops[i].z >= z - 40) return this.stops[i];
    return this.stops[this.stops.length - 1];
  }
}

const cache = new WeakMap<Highway, Map<TripLength, RoadNetwork>>();
export function networkOf(road: Highway, length: TripLength = 'short'): RoadNetwork {
  let m = cache.get(road);
  if (!m) { m = new Map(); cache.set(road, m); }
  let net = m.get(length);
  if (!net) { net = new RoadNetwork(road, length); if (road.haul) net.bare(); m.set(length, net); }
  return net;
}
