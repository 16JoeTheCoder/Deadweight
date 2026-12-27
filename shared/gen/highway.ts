// The long road: where it runs, how high the land is, and one chunk of it after another, from the seed alone.
// The road always leads towards +Z, so chunks lie in a row and never overlap. No engine trigonometry: every browser gets the same numbers.
import { CHUNK } from '../frame.ts';
import type { Brush } from '../collide.ts';
import { furnish } from './roadside.ts';
import { networkOf, type TripLength } from './network.ts';
import { HaulPlan } from './encounters.ts';
import { detourForChunk, placeForChunk, PLACE_BY_KIND, type TrackId } from './tracks.ts';

/** Metres between ground points, points along a chunk, and half its width in metres. */
export const CELL = 4, ROWS = CHUNK / CELL, HALF = 448, COLS = (2 * HALF) / CELL;
export const Surface = { ROAD: 0, GRAVEL: 1, SAND: 2, MUD: 3, ROCK: 4 } as const;
/** Half the width of the tarmac, and where the shoulder ends. */
export const LANE = 4.4, SHOULDER = 7;

const mix = (a: number, b: number): number => {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return (h ^ (h >>> 15)) >>> 0;
};
/** -1 to 1. */
const at1 = (seed: number, i: number): number => mix(seed, i) / 2147483648 - 1;
const at2 = (seed: number, i: number, j: number): number => mix(mix(seed, i), j) / 2147483648 - 1;
const fade = (u: number): number => u * u * u * (u * (u * 6 - 15) + 10);
const ramp = (v: number, lo: number, hi: number): number => { const u = (v - lo) / (hi - lo); return u <= 0 ? 0 : u >= 1 ? 1 : fade(u); };
function line(seed: number, v: number): number { const i = Math.floor(v), u = fade(v - i), a = at1(seed, i); return a + (at1(seed, i + 1) - a) * u; }
function sheet(seed: number, x: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(z), u = fade(x - i), v = fade(z - j), a = at2(seed, i, j), b = at2(seed, i + 1, j), c = at2(seed, i, j + 1), d = at2(seed, i + 1, j + 1);
  const p = a + (b - a) * u, q = c + (d - c) * u;
  return p + (q - p) * v;
}

/** Everything about one road that follows from its seed. Places are absolute here, in metres from the start. */
export class Highway {
  readonly seed: number;
  readonly length: TripLength;
  readonly track: TrackId;
  /** The Long Haul's plan: no network stops then, but its own things at their own places. */
  readonly haul: HaulPlan | null;
  /** Overrun by the dead, not by raiders: which happenings it has. */
  readonly dead: boolean;
  constructor(seed: number, length: TripLength = 'long', haul = false, track: TrackId = 'desert', dead = false) {
    this.dead = dead;
    this.seed = seed >>> 0; this.length = length; this.track = track; this.haul = haul ? new HaulPlan(this.seed) : null;
  }
  /** Distance to secondary fork spur centreline, or Infinity if none at z. */
  forkOff(x: number, z: number): number {
    const f = networkOf(this, this.length).forkAt(z);
    if (!f) return Infinity;
    return Math.abs(x - (this.x(z) + f.offset));
  }
  /** The middle of the road. Straight for the first stretch, so everybody starts on it. */
  x(z: number): number {
    const s = this.seed, k = ramp(z, 40, 400);
    return k === 0 ? 0 : k * (260 * (line(s ^ 1, z / 900) - line(s ^ 1, 0)) + 28 * line(s ^ 2, z / 260));
  }
  /** Sideways metres per metre ahead. */
  slope(z: number): number { return (this.x(z + 2) - this.x(z - 2)) / 4; }
  /** Height of the road. */
  y(z: number): number { return ramp(z, 40, 300) * (13 * line(this.seed ^ 3, z / 700) + 1.6 * line(this.seed ^ 4, z / 180)); }
  /** Metres to the middle of the road, square to it. */
  off(x: number, z: number): number { const s = this.slope(z); return Math.abs(x - this.x(z)) / Math.sqrt(1 + s * s); }
  height(x: number, z: number): number { return this.lie(x, z, this.off(x, z), this.y(z)); }
  surface(x: number, z: number, off: number): number {
    if (off < 12) return off < LANE + 1 ? Surface.ROAD : Surface.GRAVEL;
    if (this.forkOff(x, z) < 5.5) return Surface.GRAVEL;
    const wild = this.wild(x, z);
    return wild > 0.45 ? Surface.GRAVEL : wild < -0.62 ? Surface.ROCK : Surface.SAND;
  }
  /** Patches of the land: gravel at the top, bare rock at the bottom, sand between. -1 to 1. */
  wild(x: number, z: number): number { return sheet(this.seed ^ 8, x / 38, z / 38); }
  lie(x: number, z: number, off: number, road: number): number {
    const s = this.seed, fo = this.forkOff(x, z);
    const ch = Math.floor(z / CHUNK);
    const detour = detourForChunk(this.track, this.seed, ch);
    const detOff = detour ? Math.abs(x - (this.x(z) + detour.offX)) : Infinity;
    const stop = networkOf(this, this.length).stopAt(ch);
    const wide = !!stop && PLACE_BY_KIND[placeForChunk(this.track, this.seed, ch, stop.kind === 'home').kind].widePocket;
    // Flatten slightly along secondary fork spurs, wide town pockets, and off-road detour pockets so detours are driveable.
    let eff = fo < 22 ? Math.min(off, Math.max(SHOULDER, fo * 1.4)) : off;
    if (wide && off < 140) eff = Math.min(eff, SHOULDER + (off - SHOULDER) * 0.35);
    if (detOff < 55) eff = Math.min(eff, SHOULDER + detOff * 0.3);
    const k = ramp(eff, SHOULDER, 90);
    // The tarmac lies a hand above the shoulder and drains to a shallow ditch.
    let h = road - 0.12 * ramp(off, LANE, SHOULDER) - 0.5 * ramp(off, SHOULDER, 12) * (1 - ramp(off, 14, 26));
    if (off > SHOULDER) h += 0.05 * ramp(off, SHOULDER, 11) * at2(s ^ 9, Math.round(x / CELL), Math.round(z / CELL));
    if (k > 0) h += k * (9 * (sheet(s ^ 5, x / 170, z / 170) + 0.35) + 2.2 * sheet(s ^ 6, x / 52, z / 52) + 0.4 * sheet(s ^ 7, x / 17, z / 17));
    // The band ends in a ridge nobody drives over (pushed out slightly when a 200-380 m detour sits on that side).
    const rim = detour ? 410 : 300;
    return off > rim ? h + 60 * ramp(off, rim, rim + 120) : h;
  }
  chunk(index: number): Chunk { const m = new Mason(this, index); while (!m.step(ROWS)); return m.chunk; }
}
/** Builds one chunk a few rows at a time, so that it never takes a whole tick. */
export class Mason {
  readonly chunk: Chunk;
  private readonly road: Highway;
  private row = 0; private bare = false;
  constructor(road: Highway, index: number) {
    this.road = road;
    const cx = Math.round(road.x((index + 0.5) * CHUNK) / CHUNK);
    this.chunk = { index, cx, ground: new Float32Array((COLS + 1) * (ROWS + 1)), kind: new Uint8Array(COLS * ROWS), low: Infinity, high: -Infinity, brushes: [] };
  }
  /** True once it is finished. */
  step(rows: number): boolean {
    const rest = rows;
    const { road, chunk: c } = this, z0 = c.index * CHUNK, x0 = c.cx * CHUNK - HALF, n = COLS + 1;
    for (; rows > 0 && this.row <= ROWS; rows--, this.row++) {
      const j = this.row, z = z0 + j * CELL, zz = z + CELL / 2, mid = road.x(z), s = road.slope(z), k = 1 / Math.sqrt(1 + s * s), y = road.y(z), mid2 = road.x(zz), s2 = road.slope(zz), k2 = 1 / Math.sqrt(1 + s2 * s2);
      for (let i = 0; i < n; i++) {
        const x = x0 + i * CELL, h = Math.fround(road.lie(x, z, Math.abs(x - mid) * k, y));
        c.ground[j * n + i] = h; if (h < c.low) c.low = h; if (h > c.high) c.high = h;
        if (j < ROWS && i < COLS) c.kind[j * COLS + i] = road.surface(x + CELL / 2, zz, Math.abs(x + CELL / 2 - mid2) * k2);
      }
    }
    if (this.row <= ROWS) return false;
    // What stands on it gets a tick of its own, unless somebody is about to step on it.
    if (rest < 99 && this.row === ROWS + 1 && !this.bare) { this.bare = true; return false; }
    c.brushes = furnish(road, c.index, c.cx);
    return true;
  }
}
/** One piece of the road. Its coordinates run from the middle of its band (x) and its near edge (z). */
export interface Chunk {
  index: number;
  /** Where its middle lies, in chunk lengths from the start. */
  cx: number;
  /** Heights at the grid points, row after row; what each cell is made of. */
  ground: Float32Array; kind: Uint8Array;
  low: number; high: number;
  brushes: Brush[];
}
export function hashChunk(c: Chunk): number {
  let h = 0x811c9dc5;
  const eat = (v: number): void => { h = Math.imul(h ^ (Math.round(v * 200) | 0), 0x01000193) >>> 0; };
  eat(c.index); eat(c.cx); for (const v of c.ground) eat(v); for (const v of c.kind) eat(v);
  for (const b of c.brushes) { eat(b.x); eat(b.y); eat(b.z); eat(b.hx); eat(b.hy); eat(b.hz); for (const a of b.axes) eat(a * 50); }
  return h;
}
