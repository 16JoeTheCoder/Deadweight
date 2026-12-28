// Slice 17 Stages 3 & 4: Road flares — consumable thrown from any seat (seat wheel) or on foot (body wheel).
// Burns red for 45 s, lights 18 m (at most 4 moving lights, oldest dims first), and lures Runners within 25 m away from the truck.
import { newTrace, type Collider } from './collide.ts';
import { clamp } from './math.ts';
import { DT, MOVE } from './tuning.ts';

export const MAX_FLARES = 8;
export const MAX_FLARE_LIGHTS = 4;
export const FLARE_START_COUNT = 4;
export const FLARE_TTL = 45;
export const FLARE_LIGHT_RADIUS = 18;
export const FLARE_LURE_RADIUS = 25;
/** A later flare within this many metres takes the pack over after so many seconds. */
const CHAIN_R = 34, CHAIN_SECS = 5;

export interface Flare {
  id: number;
  live: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Seconds remaining (counts down from FLARE_TTL = 45 to 0). */
  ttl: number;
  /** Sequence order (monotonic, used to find newest 4 for moving lights). */
  seq: number;
  settled: boolean;
  changed: number;
}

export interface FlareLureOut {
  found: boolean;
  x: number;
  z: number;
  dist: number;
}

export const newFlareLureOut = (): FlareLureOut => ({ found: false, x: 0, z: 0, dist: Infinity });

const tr = newTrace();

export class Flares {
  readonly list: Flare[] = Array.from({ length: MAX_FLARES }, (_, i) => ({
    id: i, live: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ttl: 0, seq: 0, settled: false, changed: 0,
  }));
  private nextSeq = 1;

  reset(): void {
    for (let i = 0; i < MAX_FLARES; i++) {
      const f = this.list[i];
      f.live = false;
      f.ttl = 0;
      f.settled = false;
      f.changed = 0;
    }
    this.nextSeq = 1;
  }

  /** Rebase active flare positions when the road corridor shifts chunk origins. */
  shift(dx: number, dz: number): void {
    for (let i = 0; i < MAX_FLARES; i++) {
      const f = this.list[i];
      if (!f.live) continue;
      f.x += dx;
      f.z += dz;
    }
  }

  /** Throw a new burning flare. Reuses a free slot or evicts the oldest active flare if all 8 slots are busy. */
  throw(x: number, y: number, z: number, vx: number, vy: number, vz: number, tick: number): Flare {
    let slot = -1;
    let oldestSeq = Infinity;
    for (let i = 0; i < MAX_FLARES; i++) {
      const f = this.list[i];
      if (!f.live) { slot = i; break; }
      if (f.seq < oldestSeq) { oldestSeq = f.seq; slot = i; }
    }
    const f = this.list[slot < 0 ? 0 : slot];
    f.live = true;
    f.x = x; f.y = y; f.z = z;
    f.vx = vx; f.vy = vy; f.vz = vz;
    f.ttl = FLARE_TTL;
    f.seq = this.nextSeq++;
    f.settled = false;
    f.changed = tick;
    return f;
  }

  /** Step flare ballistics, bounces, ground rest, and burn timer. Zero allocations. */
  step(col: Collider, tick: number): void {
    for (let i = 0; i < MAX_FLARES; i++) {
      const f = this.list[i];
      if (!f.live) continue;
      f.ttl -= DT;
      if (f.ttl <= 0) {
        f.live = false;
        f.ttl = 0;
        f.changed = tick;
        continue;
      }
      if (!f.settled) {
        f.vy += MOVE.gravity * DT;
        const dx = f.vx * DT, dy = f.vy * DT, dz = f.vz * DT;
        col.skip = -2;
        col.sweep(f.x, f.y + 0.08, f.z, dx, dy, dz, 0.08, 0.04, tr);
        col.skip = -1;
        f.x += dx * tr.t;
        f.y += dy * tr.t;
        f.z += dz * tr.t;
        if (tr.t < 1) {
          const vn = f.vx * tr.nx + f.vy * tr.ny + f.vz * tr.nz;
          if (vn < 0) {
            f.vx -= tr.nx * vn * 1.35;
            f.vy -= tr.ny * vn * 1.35;
            f.vz -= tr.nz * vn * 1.35;
          }
          f.vx *= 0.62;
          f.vz *= 0.62;
          if (tr.ny > 0.65 && Math.hypot(f.vx, f.vy, f.vz) < 0.75) {
            f.vx = f.vy = f.vz = 0;
            f.settled = true;
          }
        }
        f.changed = tick;
      }
    }
  }

  /** A chain: a flare lets go of its pack once a later one near it has burnt for a moment, so two thrown along a ditch lead them down it. */
  private spent(f: Flare, tx: number, tz: number, minT2: number): boolean {
    for (let k = 0; k < MAX_FLARES; k++) {
      const g = this.list[k];
      if (g.live && g.seq > f.seq && g.ttl < FLARE_TTL - CHAIN_SECS && (g.x - f.x) ** 2 + (g.z - f.z) ** 2 < CHAIN_R * CHAIN_R && (g.x - tx) ** 2 + (g.z - tz) ** 2 >= minT2) return true;
    }
    return false;
  }

  /**
   * Find the nearest burning flare within `maxR` (25 m) of `(x, z)` that is at least `minFromTruck` metres
   * away from the truck `(tx, tz)`, so Runners steer toward a lit flare away from the truck (Stage 3 item 10c).
   */
  nearestLure(x: number, z: number, tx: number, tz: number, out: FlareLureOut, maxR = FLARE_LURE_RADIUS, minFromTruck = 6): FlareLureOut {
    out.found = false;
    out.dist = maxR;
    const minT2 = minFromTruck * minFromTruck;
    for (let i = 0; i < MAX_FLARES; i++) {
      const f = this.list[i];
      if (!f.live) continue;
      // Ignore flares lying right inside/under the truck itself.
      const ftx = f.x - tx, ftz = f.z - tz;
      if (ftx * ftx + ftz * ftz < minT2 || this.spent(f, tx, tz, minT2)) continue;
      const dx = f.x - x, dz = f.z - z;
      const d = Math.hypot(dx, dz);
      if (d < out.dist) {
        out.found = true;
        out.x = f.x;
        out.z = f.z;
        out.dist = d;
      }
    }
    return out;
  }

  /**
   * Select up to `MAX_FLARE_LIGHTS` (4) newest live flares for the moving-lights array, oldest dims first.
   * Writes indices into `outIdx` (length >= 4) and brightness `0..1` into `outIntensity` (length >= 4).
   * Returns count `0..4`. Zero allocations.
   */
  selectLights(outIdx: Int8Array, outIntensity: Float32Array): number {
    let n = 0;
    for (let i = 0; i < MAX_FLARES; i++) {
      const f = this.list[i];
      if (!f.live) continue;
      // Insertion sort by descending seq (newest first), keeping at most MAX_FLARE_LIGHTS.
      let pos = n < MAX_FLARE_LIGHTS ? n++ : -1;
      if (pos < 0) {
        if (f.seq <= this.list[outIdx[MAX_FLARE_LIGHTS - 1]].seq) continue;
        pos = MAX_FLARE_LIGHTS - 1;
      }
      while (pos > 0 && f.seq > this.list[outIdx[pos - 1]].seq) {
        outIdx[pos] = outIdx[pos - 1];
        pos--;
      }
      outIdx[pos] = i;
    }
    for (let k = 0; k < n; k++) {
      const f = this.list[outIdx[k]];
      // Fade gently during last 5 s, and dim the 4th oldest slightly if at cap so transitions never snap.
      const fade = clamp(f.ttl / 5, 0, 1);
      const rankDim = n === MAX_FLARE_LIGHTS && k === MAX_FLARE_LIGHTS - 1 ? 0.72 : 1;
      outIntensity[k] = fade * rankDim;
    }
    return n;
  }
}
