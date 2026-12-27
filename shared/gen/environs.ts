// Stretches of 400 to 1200 m that look like nowhere else on the road: a canyon, a dune sea, a causeway through a flood. Each has a land shape of
// its own beside the tarmac, things that grow or lie there, and a mood. All of it follows from the seed; the client reads the same list to paint it.
import { CHUNK } from '../frame.ts';
import type { Highway } from './highway.ts';
import { line, ramp, sheet } from './hills.ts';
import { axesBox, cm, makeRng, turn, type Kit, type Out } from './kit.ts';
import { networkOf } from './network.ts';
import { boulder, jersey, truck } from './props.ts';
import { standArt } from './stream-art.ts';
import { detourForChunk, trackRegionAt, type TrackId } from './tracks.ts';

export type EnvKind = 'canyon' | 'dunes' | 'dry-river' | 'salt-pans' | 'arches' | 'burnt-palms' | 'terraces'
  | 'pine-corridor' | 'birch-bog' | 'sunflowers' | 'snow-pass' | 'quarry-edge' | 'causeway' | 'burnt-forest' | 'pylon-line' | 'orchard' | 'lake-shore';
export interface EnvDef {
  track: TrackId;
  /** Regions it belongs to. */
  homes: readonly string[];
  /** Metres it runs for. */
  long: readonly [number, number];
  /** Shapes the land so much that forks, detours and buildings keep out. */
  shut?: boolean;
  /** Metres of the water below the road, for land that is level and wet; `level` alone only levels the road. */
  wet?: number; level?: boolean;
  /** Share of the usual loose stones and dead trees. */
  stones: number; trees: number;
}
export const ENVIRONS: Record<EnvKind, EnvDef> = {
  canyon: { track: 'desert', homes: ['desert', 'mountain-pass'], long: [450, 1000], shut: true, stones: 0.8, trees: 0.3 },
  dunes: { track: 'desert', homes: ['desert', 'salt-flats', 'coast'], long: [500, 1200], shut: true, stones: 0, trees: 0 },
  'dry-river': { track: 'desert', homes: ['ruined-city', 'oasis-farm', 'coast', 'mountain-pass'], long: [440, 700], shut: true, level: true, stones: 1, trees: 0.5 },
  'salt-pans': { track: 'desert', homes: ['salt-flats', 'coast'], long: [600, 1200], level: true, stones: 0, trees: 0 },
  arches: { track: 'desert', homes: ['desert', 'mountain-pass', 'ruined-city'], long: [420, 900], shut: true, stones: 1.2, trees: 0.3 },
  'burnt-palms': { track: 'desert', homes: ['oasis-farm', 'ruined-city', 'coast'], long: [400, 900], stones: 0.2, trees: 0 },
  terraces: { track: 'desert', homes: ['oasis-farm', 'mountain-pass'], long: [420, 900], shut: true, stones: 0.1, trees: 0 },
  'pine-corridor': { track: 'europe', homes: ['pine-forest', 'mountain-pass-eu', 'military-zone'], long: [500, 1200], stones: 0.5, trees: 0 },
  'birch-bog': { track: 'europe', homes: ['swamp', 'pine-forest', 'exclusion-zone'], long: [440, 900], shut: true, level: true, wet: 1, stones: 0, trees: 0 },
  sunflowers: { track: 'europe', homes: ['farmland', 'panel-city', 'exclusion-zone'], long: [450, 1200], stones: 0, trees: 0 },
  'snow-pass': { track: 'europe', homes: ['mountain-pass-eu'], long: [500, 1200], shut: true, stones: 0.8, trees: 0 },
  'quarry-edge': { track: 'europe', homes: ['industrial-belt', 'military-zone', 'mountain-pass-eu', 'panel-city'], long: [520, 900], shut: true, stones: 0.4, trees: 0.3 },
  causeway: { track: 'europe', homes: ['swamp', 'farmland', 'industrial-belt'], long: [500, 1200], shut: true, level: true, wet: 1.5, stones: 0, trees: 0 },
  'burnt-forest': { track: 'europe', homes: ['military-zone', 'exclusion-zone', 'pine-forest'], long: [450, 1100], stones: 0.6, trees: 0 },
  'pylon-line': { track: 'europe', homes: ['industrial-belt', 'panel-city', 'exclusion-zone'], long: [600, 1200], stones: 0.2, trees: 0 },
  orchard: { track: 'europe', homes: ['farmland', 'panel-city'], long: [400, 800], stones: 0, trees: 0 },
  'lake-shore': { track: 'europe', homes: ['pine-forest', 'swamp', 'mountain-pass-eu', 'farmland'], long: [500, 1200], shut: true, level: true, wet: 1.7, stones: 0.5, trees: 0 },
};
export const ENV_KINDS = Object.keys(ENVIRONS) as EnvKind[];

export interface Stretch {
  id: number; kind: EnvKind; def: EnvDef;
  /** Metres from the start of the road, and over how many it comes and goes. */
  from: number; to: number; ease: number;
  /** The side a lopsided one is on: the lake, the pit, the slope that rises. */
  side: -1 | 1;
  seed: number;
  /** Height the road is brought to, of the water, and where the river crosses. */
  level: number; water: number; mid: number;
}
/** 0 outside, 1 in the middle of it. */
export const strength = (e: Stretch, z: number): number => ramp(z, e.from, e.from + e.ease) * (1 - ramp(z, e.to - e.ease, e.to));

/** The road's own height inside a stretch: gentle, and the same for everything that stands on it. */
export function lift(e: Stretch, k: number, z: number, y: number): number {
  if (e.def.level) return y + (e.level - y) * k;
  switch (e.kind) {
    case 'canyon': return y - 3 * k;
    case 'dunes': return y + k * 1.1 * line(e.seed ^ 21, z / 105);
    case 'pine-corridor': return y + k * 1.2 * line(e.seed ^ 22, z / 120);
    case 'snow-pass': { const u = (z - e.from) / (e.to - e.from), s = 4 * u * (1 - u); return s <= 0 ? y : y + 8 * s * s * (3 - 2 * s); }
    default: return y;
  }
}

const plans = new WeakMap<Highway, readonly Stretch[]>();
/** Every stretch of a road, in order. No chunk holds two, and none touches a town or a stop. */
export function environsOf(road: Highway): readonly Stretch[] {
  let list = plans.get(road);
  if (list) return list;
  const out: Stretch[] = [];
  if (!road.haul) {
    const net = networkOf(road, road.length), last = net.totalChunks - 6, r = makeRng((road.seed ^ 0x2e71a5) >>> 0), used = new Map<EnvKind, number>(), first = r.int(3, 4);
    const taken = (c: number): boolean => !!net.stopAt(c) || c >= last;
    const crowded = (c: number): boolean => !!net.forkAt(c * CHUNK + 1) || !!net.forkAt((c + 1) * CHUNK - 1) || !!net.forkAt((c + 0.5) * CHUNK) || !!detourForChunk(road.track, road.seed, c);
    const steep = (e: Stretch): boolean => {
      for (let z = e.from - 8; z <= e.to + 8; z += 8) {
        const a = road.plain(z - 4), b = road.plain(z + 4), k = strength(e, z), ya = lift(e, strength(e, z - 4), z - 4, a), yb = lift(e, strength(e, z + 4), z + 4, b);
        if (Math.abs(yb - ya) > 8 * 0.112 || (e.def.wet && k > 0.3 && (ya + yb) / 2 < e.water + 0.6)) return true;
      }
      return false;
    };
    for (let c = first; c < last;) {
      if (taken(c)) { c++; continue; }
      let end = c; while (!taken(end)) end++;
      const home = trackRegionAt(road.track, road.seed, ((c + end) / 2) * CHUNK).id;
      const kinds = r.shuffle(ENV_KINDS.filter((k) => ENVIRONS[k].homes.includes(home) && ENVIRONS[k].track === road.track && k !== out[out.length - 1]?.kind)).sort((a, b) => (used.get(a) ?? 0) - (used.get(b) ?? 0));
      let made: Stretch | null = null;
      for (const kind of kinds) {
        const def = ENVIRONS[kind], side = r.chance(0.5) ? 1 : -1, seed = r.int(1, 0x3fffffff), want = r.cm(def.long[0], def.long[1]);
        // The longest free row of chunks it may have, then the longest piece of that with a road no steeper than any other.
        let a = c, b = c;
        for (let i = c, from = c; i <= end; i++) if (i === end || (def.shut && crowded(i))) { if (i - from > b - a) { a = from; b = i; } from = i + 1; }
        const room = (b - a) * CHUNK;
        for (let len = Math.min(want, room - 8); len >= def.long[0] && !made; len -= 90) for (let t = 0; t < 5 && !made; t++) {
          const from = Math.round(a * CHUNK + 4 + (room - 8 - len) * (t === 0 ? 0.5 : (t - 1) / 3)), to = Math.round(from + len), ease = Math.round(Math.max(100, Math.min(200, len * 0.24)));
          const level = Math.round((road.plain(from + ease) + road.plain(to - ease) + road.plain((from + to) / 2)) * (100 / 3)) / 100;
          const e: Stretch = { id: out.length, kind, def, from, to, ease, side, seed, level, water: def.wet ? level - def.wet : -Infinity, mid: (from + to) / 2 };
          if (!steep(e)) made = e;
        }
        if (made) break;
      }
      if (!made) { c = end + 1; continue; }
      out.push(made); used.set(made.kind, (used.get(made.kind) ?? 0) + 1);
      // The rest of the run may have another, if there is room for one.
      c = Math.floor(made.to / CHUNK) + 1;
    }
  }
  plans.set(road, out);
  return out;
}
/** Which stretch each chunk belongs to. */
export function environsByChunk(road: Highway): readonly (Stretch | undefined)[] {
  const by: (Stretch | undefined)[] = [];
  for (const e of environsOf(road)) for (let c = Math.floor(e.from / CHUNK); c <= Math.floor((e.to - 1e-6) / CHUNK); c++) by[c] = e;
  return by;
}

/** Four numbers a row of ground shares, so that they are worked out once: the edges of a wall left and right, or the river's place and slant. */
export function rowOf(e: Stretch, z: number, out: Float64Array): void {
  if (e.kind === 'dry-river') {
    const c = (v: number): number => e.side * (ramp(v, e.mid - 36, e.mid + 36) * 80 - 40) + 6 * line(e.seed ^ 31, v / 60) * (1 - ramp(v, e.mid - 56, e.mid - 36) + ramp(v, e.mid + 36, e.mid + 56)), s = (c(z + 1) - c(z - 1)) / 2;
    out[0] = c(z); out[1] = 1 / Math.sqrt(1 + s * s); return;
  }
  for (let i = 0; i < 2; i++) { const s = e.seed ^ (41 + i * 8); out[i * 2] = line(s, z / 46); out[i * 2 + 1] = line(s ^ 5, z / 15); }
}
/** Lengths of a dune from crest to crest, and of a terrace. */
const DUNE = 74, STEP = 12;
/** Metres from one terrace up to the next, and down on the other side. */
export const RISE = 3, FALL = -2;

/** The height of the land `t` metres from the middle of the road, on the side `sd`, where the road is at `road` and it would otherwise be at `h`. */
export function shape(e: Stretch, k: number, x: number, z: number, t: number, sd: number, road: number, h: number, row: Float64Array): number {
  const s = e.seed, near = sd === e.side;
  let to = h;
  switch (e.kind) {
    case 'canyon': {
      const i = sd > 0 ? 0 : 2, bay = ramp(line(s ^ (61 + i), z / 34), 0.35, 0.8) * 13, a = Math.max(13.5, 18 + 4.5 * row[i] + 1.6 * row[i + 1]) + bay, b = 3 * row[i + 1];
      to = road - 0.3 + 0.4 * sheet(s ^ 6, x / 21, z / 21) + 11 * ramp(t, a, a + 5) + 10 * ramp(t, a + 10 + b, a + 15 + b) + 9 * ramp(t, a + 27 - b, a + 33 - b) + ramp(t, a + 2, a + 40) * 3.5 * sheet(s ^ 7, x / 44, z / 44);
      break;
    }
    case 'dunes': {
      // A long windward slope and a short steep lee, bent by the wind.
      const p = (z + 0.55 * x) / DUNE + 1.25 * sheet(s ^ 6, x / 150, z / 150), f = p - Math.floor(p), tall = 0.62 + 0.38 * sheet(s ^ 7, x / 120, z / 120);
      to = road - 0.2 + ramp(t, 8, 40) * (f < 0.74 ? ramp(f, -0.12, 0.74) : 1 - ramp(f, 0.74, 1.06)) * 12.5 * tall + ramp(t, 60, 220) * 6;
      break;
    }
    case 'dry-river': {
      const d = Math.abs(sd * t - row[0]) * row[1], flat = road - 0.1 + (h - road) * 0.4;
      to = flat + (road - 4.1 + 0.3 * sheet(s ^ 6, x / 9, z / 9) - flat) * (1 - ramp(d, 10, 19)) * ramp(t, 8.8, 12);
      break;
    }
    case 'salt-pans': {
      to = road - 0.5 + 0.05 * sheet(s ^ 6, x / 11, z / 11);
      // Raked heaps in rows on one side.
      if (near && t > 26 && t < 112) {
        const u = x / 21, v = z / 21, i = Math.floor(u), j = Math.floor(v), a = (u - i - 0.5) * 21, b = (v - j - 0.5) * 21, big = 3.1 + 0.8 * line(s ^ 9, i * 7 + j);
        if (line(s ^ 10, z / 90) > -0.35) to += ramp(t, 28, 36) * (1 - ramp(t, 98, 110)) * Math.max(0, big - Math.sqrt(a * a + b * b) * 0.52);
      }
      break;
    }
    case 'arches': {
      const q = sheet(s ^ 6, x / 38, z / 58);
      to = road - 0.2 + (h - road) * 0.25 + ramp(t, 19, 30) * (3 * ramp(q, -0.1, 0.35) + (12 + 6 * sheet(s ^ 7, x / 60, z / 60)) * ramp(q, 0.3, 0.46) + 7 * ramp(q, 0.52, 0.64));
      break;
    }
    case 'burnt-palms': {
      // Dry ditches between the plots.
      const u = x / 30, v = z / 44, a = Math.abs(u - Math.floor(u) - 0.5), b = Math.abs(v - Math.floor(v) - 0.5);
      to = road - 0.25 + (h - road) * 0.35 - ramp(t, 14, 18) * 0.7 * Math.max(ramp(a, 0.42, 0.5), ramp(b, 0.44, 0.5));
      break;
    }
    case 'terraces': {
      const u = Math.max(0, (t - 13 - 2.5 * row[sd > 0 ? 0 : 2]) / STEP), i = Math.floor(u), up = Math.min(near ? 7 : 3, i + ramp(u - i, 0.68, 1));
      to = road - 0.2 + (near ? RISE : FALL) * up + 0.08 * sheet(s ^ 6, x / 12, z / 12) + (near ? ramp(t, 13 + STEP * 7, 220) * 14 : 0);
      break;
    }
    case 'pine-corridor': to = road + (h - road) * 0.4 + 2.4 * ramp(t, 11, 27) + ramp(t, 40, 170) * 7; break;
    case 'burnt-forest': to = road + (h - road) * 0.7 + 1.1 * ramp(t, 11, 24) + 0.5 * sheet(s ^ 6, x / 8, z / 8) * ramp(t, 12, 20); break;
    case 'birch-bog': to = road - 0.2 + (e.water - road + 0.32 + 0.95 * sheet(s ^ 6, x / 15, z / 19) + 0.25 * sheet(s ^ 7, x / 6, z / 6) + ramp(t, 90, 260) * 3) * ramp(t, 9, 15); break;
    case 'causeway': {
      // Under water but for a few low islands, where the farms were.
      const isle = ramp(sheet(s ^ 7, x / 62, z / 62), 0.38, 0.75) * ramp(t, 30, 46);
      to = road - 0.25 + (e.water - road - 0.45 + 0.28 * sheet(s ^ 6, x / 14, z / 14) + 2.6 * isle + ramp(t, 250, 330) * 6) * ramp(t, 8, 15.5);
      break;
    }
    case 'lake-shore':
      to = near ? road - 0.25 + (e.water - road - 0.45 + 0.2 * sheet(s ^ 6, x / 14, z / 14) - 0.35 * ramp(t, 40, 90)) * ramp(t, 8.5, 19 + 4 * row[sd > 0 ? 0 : 2]) + 3.2 * ramp(sheet(s ^ 7, x / 55, z / 55), 0.58, 0.8) * ramp(t, 60, 80)
        : road + (h - road) * 0.3 + ramp(t, 11, 60) * 9;
      break;
    case 'sunflowers': to = road - 0.15 + (h - road) * 0.42; break;
    case 'orchard': to = road - 0.15 + (h - road) * 0.35; break;
    case 'pylon-line': to = road + (h - road) * (0.35 + 0.4 * ramp(t, 40, 90)); break;
    case 'snow-pass':
      to = road + (h - road) * 0.35 + 0.95 * ramp(t, 7.6, 10.4) * (1 - ramp(t, 11.5, 15)) + (near ? 25 * ramp(t, 13, 66) + ramp(t, 20, 46) * 6 * sheet(s ^ 6, x / 21, z / 21) + ramp(t, 60, 200) * 26 : -8.5 * ramp(t, 14, 84));
      break;
    case 'quarry-edge':
      to = near ? road - 0.2 + 0.7 * ramp(t, 10, 12.4) * (1 - ramp(t, 14, 17)) - 5.5 * ramp(t, 17, 21.5) - 5.5 * ramp(t, 30, 35) - 6 * ramp(t, 45, 50) + 11 * ramp(t, 122, 128) + 11 * ramp(t, 138, 144) + 9 * ramp(t, 154, 160) + 0.4 * sheet(s ^ 6, x / 10, z / 10) * ramp(t, 24, 40)
        : road + (h - road) * 0.5 + 6 * ramp(t, 17 + 3 * row[sd > 0 ? 0 : 2], 23 + 3 * row[sd > 0 ? 0 : 2]);
      break;
  }
  h += (to - h) * k * ramp(t, 7.4, 12);
  // Where the water ends the land is above it, and it rises to that from the land outside.
  if (e.def.wet && t > 9) h += Math.max(0, Math.min(e.water + 0.5, road - 0.15) - 2.6 * ramp(k, 0.4, 0.95) - h) * ramp(k, 0, 0.36);
  return h;
}

/** Underfoot, by the numbers of `Surface`: sand 2, mud 3, rock 4; -1 where it is as everywhere. */
export function underfoot(e: Stretch, k: number, t: number): number {
  if (k < 0.5 || t < 13) return -1;
  switch (e.kind) {
    case 'canyon': case 'arches': return t > 24 ? 4 : 2;
    case 'quarry-edge': return 4;
    case 'dunes': case 'salt-pans': case 'snow-pass': return 2;
    case 'birch-bog': case 'causeway': case 'sunflowers': case 'orchard': case 'terraces': return 3;
    case 'lake-shore': return 3;
    default: return -1;
  }
}

/** Where the masts of a pylon line stand: one on each side in every chunk. */
export const MAST = 25;
/** What stands in a stretch and is solid. `free` says whether a circle is clear of what stands there already and of every other road. */
export function dressStretch(road: Highway, e: Stretch, index: number, x0: number, out: Out, at: (off: number, z: number, size: number) => Kit, free: (off: number, z: number, r: number) => boolean): void {
  const z0 = index * CHUNK, r = makeRng((Math.imul(e.seed, 48271) + Math.imul(index, 92821)) >>> 0), power = (z: number): number => strength(e, z0 + z);
  /** Trees on a loose grid, thinner where the stretch begins. */
  const grove = (kind: string, side: number, a: number, b: number, step: number, share: number, tall: readonly [number, number], wide = 0.34, keep: (off: number, z: number) => boolean = () => true): void => {
    for (let off = a; off < b; off += step) for (let z = step / 2; z < CHUNK - 1; z += step) {
      const o = side * cm(off + r.f() * step * 0.8), w = cm(Math.min(CHUNK - 1, Math.max(1, z + (r.f() - 0.5) * step * 0.8))), p = r.f(), h = r.cm(tall[0], tall[1]), n = r.int(0, 999);
      if (p > share * power(w) || !free(o, w, 1.1) || !keep(o, w)) continue;
      const k = at(o, w, 0.3), done = k.tag(`env:${kind}`, { h, n, w: wide });
      k.put('wood', 0, 0, 0, wide, h * 0.72, wide); done();
    }
  };
  const height = (off: number, z: number): number => { const s = road.slope(z0 + z); return road.height(road.x(z0 + z) + off * Math.sqrt(1 + s * s), z0 + z); };
  const both = (f: (side: number) => void): void => { f(-1); f(1); };
  switch (e.kind) {
    case 'pine-corridor': both((s) => { grove('pine', s, 11.5, 24, 4.8, 0.86, [13, 21]); grove('pine', s, 24, 58, 7.4, 0.62, [12, 21]); }); break;
    case 'burnt-forest': both((s) => grove('snag', s, 13, 60, 7, 0.5, [6, 14])); break;
    case 'birch-bog': both((s) => grove('birch', s, 12.5, 58, 6.2, 0.36, [7, 12], 0.24)); break;
    case 'burnt-palms': both((s) => grove('burnt-palm', s, 14, 66, 8.4, 0.62, [6, 10])); break;
    case 'orchard': both((s) => {
      // Straight rows, with a tree gone here and there.
      for (let off = 15; off < 72; off += 8) for (let z = 4; z < CHUNK; z += 8) { const p = r.f(), n = r.int(0, 999); if (p > 0.86 * power(z) || !free(s * off, z, 1.6)) continue; const k = at(s * off, z, 0.3), done = k.tag('env:apple', { h: 4.6, n, w: 0.36 }); k.put('wood', 0, 0, 0, 0.36, 2.2, 0.36); done(); }
    }); break;
    case 'terraces': grove('olive', e.side, 14, 92, 13, 0.34, [3.4, 4.6], 0.4); grove('olive', -e.side, 14, 50, 13, 0.3, [3.4, 4.6], 0.4); break;
    case 'sunflowers': if (r.chance(0.7)) grove('poplar', r.chance(0.5) ? 1 : -1, 12.6, 13.6, 9, 0.8, [11, 15], 0.4); break;
    case 'snow-pass': grove('snow-pine', e.side, 20, 64, 8.5, 0.42, [8, 15]); grove('snow-pine', -e.side, 18, 70, 8.5, 0.4, [8, 15]);
      // Whips that show the road under the snow: they bend, so they are not solid.
      both((s) => { for (let z = 8; z < CHUNK; z += 16) if (power(z) > 0.3) { const k = at(s * 6.6, z, 0.1), done = k.tag('env:marker', { h: 2.6 }); k.deco('wood', 0, 0, 0, 0.08, 2.6, 0.08); done(); } });
      break;
    case 'lake-shore':
      grove('pine', -e.side, 14, 58, 7.2, 0.55, [10, 18]);
      grove('birch', e.side, 11.5, 22, 7, 0.22, [7, 11], 0.24, (o, z) => height(o, z) > e.water + 0.25);
      if (index % 3 === 1 && power(64) > 0.95) {
        // A jetty with half its boards gone, and a boat that stayed.
        const s = road.slope(z0 + 64), c = 1 / Math.sqrt(1 + s * s), rx = road.x(z0 + 64) - x0, ax = [c, 0, -s * c, 0, 1, 0, s * c, 0, c], deck = e.water + 0.75, done = at(0, 64, 0.1).tag('env:jetty');
        for (let i = 0; i < 9; i++) if (i < 5 || r.chance(0.6)) { const o = e.side * (20.5 + i * 2.6); out.brushes.push(axesBox('wood', rx + o * c, deck - 0.09, 64 - o * s * c, 2.5, 0.18, 2.4, ax, true, r.cm(-0.3, 0))); }
        for (let i = 0; i < 5; i++) for (const q of [-1, 1]) { const o = e.side * (21 + i * 5.2); out.brushes.push(axesBox('wood', rx + o * c + q * 1.15 * s * c, deck - 0.4, 64 - o * s * c + q * 1.15 * c, 0.26, 2.6, 0.26, ax, true, -0.35)); }
        done();
      }
      break;
    case 'causeway':
      both((s) => grove('snag', s, 20, 90, 12, 0.24, [4, 9]));
      // Posts along the edge, some leaning into the water.
      both((s) => { for (let z = 5; z < CHUNK; z += 10) if (power(z) > 0.6 && r.chance(0.82)) { const k = at(s * 8.1, z, 0.2); k.put('concrete', 0, 0, 0, 0.26, 1.15, 0.26, { tint: 0.12 }); } });
      break;
    case 'pylon-line': both((s) => { if (power(64) > 0.12 && free(s * MAST, 64, 4)) standArt(at(s * MAST, 64, 2.6), 'pylon', s < 0); }); both((s) => grove('pine', s, 48, 76, 7.4, 0.6, [10, 17])); break;
    case 'quarry-edge': {
      // Blocks on the bank keep wheels out of the pit.
      for (let z = 3; z < CHUNK - 1; z += 4.6) if (power(z) > 0.25) { const k = at(e.side * 12.9, z, 0.7); k.put('rubble', 0, -0.3, 0, r.cm(1, 1.4), r.cm(1, 1.35), r.cm(2, 2.7), { tint: r.cm(-0.12, 0.1) }); }
      for (let i = r.int(2, 4); i > 0; i--) { const off = e.side * r.cm(58, 112), z = r.cm(8, 120); if (power(z) > 0.7 && free(off, z, 3)) boulder(at(off, z, 1), 0, 0, r.cm(1.6, 4)); }
      if (index & 1 && power(64) > 0.8 && free(e.side * 80, 70, 6)) truck(at(e.side * 80, 70, 1.4), 0, 0, 'z', false);
      break;
    }
    case 'canyon': for (let i = r.int(2, 5); i > 0; i--) { const off = (r.chance(0.5) ? 1 : -1) * r.cm(13, 17), z = r.cm(5, 123), s = r.cm(1, 2.8); if (power(z) > 0.4 && free(off, z, s)) boulder(at(off, z, s * 0.4), 0, 0, s); } break;
    case 'dry-river': bridge(road, e, index, x0, out, at, r.cm(-0.1, 0.05)); break;
    case 'arches': arch(road, e, index, x0, out, at, free); break;
    case 'dunes': if (r.chance(0.35) && power(60) > 0.7) jersey(at(e.side * 8.6, 60, 0.4), 0, 0, 'z'); break;
    default: break;
  }
}

/** A low bridge: two broad kerbs of concrete that reach down to the river bed, with a parapet and arches in their flanks. */
function bridge(road: Highway, e: Stretch, index: number, x0: number, out: Out, at: (off: number, z: number, size: number) => Kit, tint: number): void {
  const z0 = index * CHUNK, row = new Float64Array(4), BAY = 6;
  for (const sd of [-1, 1]) for (let z = Math.ceil(z0 / BAY) * BAY; z < z0 + CHUNK; z += BAY) {
    // Whole bays only where the bed runs under this flank.
    rowOf(e, z, row);
    if (strength(e, z) < 0.99 || Math.abs(sd * 11 - row[0]) * row[1] > 19) continue;
    const s = road.slope(z), c = 1 / Math.sqrt(1 + s * s), ax = [c, 0, -s * c, 0, 1, 0, s * c, 0, c], len = BAY / c + 0.3, done = at(sd * 9, z - z0, 0.1).tag('env:bridge', { n: sd });
    const put = (off: number, y: number, w: number, h: number, d: number, solid = true, mat: 'concrete' | 'dark' = 'concrete', t = tint): void => { out.brushes.push(axesBox(mat, cm(road.x(z) - x0 + sd * off * c), cm(y + h / 2), cm(z - z0 - sd * off * s * c), w, h, d, ax, solid, t)); };
    put(7.9, e.level - 5, 6, 4.98, len);
    put(10.5, e.level - 0.02, 0.5, 0.95, len, true, 'concrete', tint + 0.08);
    put(10.95, e.level - 0.5, 0.35, 0.3, len, false, 'concrete', tint + 0.1);
    put(10.78, e.level - 4.6, 0.3, 3.1, len * 0.56, false, 'dark', -0.4);
    put(10.95, e.level - 5, 0.5, 4.5, 0.7, false, 'concrete', tint - 0.06);
    done();
  }
}

/** Rock that the wind has cut through: one arch over the road, others beside it. */
function arch(road: Highway, e: Stretch, index: number, x0: number, out: Out, at: (off: number, z: number, size: number) => Kit, free: (off: number, z: number, r: number) => boolean): void {
  const z0 = index * CHUNK, r = makeRng((e.seed ^ Math.imul(index, 7919)) >>> 0), over = Math.floor(e.mid / CHUNK) === index;
  const span = (off: number, z: number, half: number, high: number, thick: number, deep: number): void => {
    const s = road.slope(z0 + z), c = 1 / Math.sqrt(1 + s * s), X = road.x(z0 + z) - x0 + off * c, Z = z - off * s * c, N = 12, done = at(off, z, 0.1).tag('env:arch', { w: thick, d: deep, n: r.int(0, 999), h: high });
    // Both feet stand in the ground, however uneven.
    const foot = (q: number): number => road.height(x0 + X + q * c, z0 + Z - q * s * c), base = Math.min(foot(-half), foot(half), foot(0)) - 1.2;
    const lean = r.chance(0.5) ? 1 : -1;
    let [px, py] = [half, 0];
    for (let i = 1; i <= N; i++) {
      const [a, b] = turn(i * 4), nx = half * a, ny = (high + 1.2) * b, dx = nx - px, dy = ny - py, l = Math.sqrt(dx * dx + dy * dy), ux = dx / l, uy = dy / l, t = thick * (1.5 - 0.75 * b + 0.22 * a * lean + 0.12 * ((i * 5) % 3 - 1)), mx = (nx + px) / 2, my = (ny + py) / 2;
      // Its x runs along the arch, its y out of it, its z along the road.
      out.brushes.push(axesBox('mud', cm(X + mx * c), cm(base + my), cm(Z - mx * s * c), cm(l + t * 0.28), cm(t), cm(deep * (1.25 - 0.4 * b)), [ux * c, uy, -ux * s * c, -uy * c, ux, uy * s * c, s * c, 0, c], true, -0.05));
      px = nx; py = ny;
    }
    done();
  };
  if (over) span(0, Math.max(14, Math.min(CHUNK - 14, e.mid - z0)), 21.5, 17, 6.2, 11);
  for (let i = 0; i < 2; i++) { const off = (i ? 1 : -1) * r.cm(34, 60), z = r.cm(16, 112), big = r.cm(8, 14); if (strength(e, z0 + z) > 0.8 && free(off, z, big + 2) && r.chance(0.7)) span(off, z, big, big * 1.2, r.cm(3.6, 5), r.cm(5, 9)); }
}
