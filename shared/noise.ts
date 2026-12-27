// Slice 17 Stage 3: One deterministic, zero-allocation noise field per room.
// Sources have loudness, radius and decay; the dead hear them (wake sleeping hordes, turn toward loud sources, raise spawns within the 60 cap).
import { clamp } from './math.ts';
import { DT } from './tuning.ts';

export const NoiseKind = {
  ENGINE_HIGH: 0,
  HORN: 1,
  STUCK_HORN: 2,
  BACKFIRE: 3,
  CRANK: 4,
  GUNFIRE: 5,
  SEARCHLIGHT: 6,
  FLARE: 7,
  SHOCK_CAGE: 8,
  CRASH: 9,
  /** Reserved for Slices 18 & 19. */
  THUMPER: 10,
  HOWLER: 11,
} as const;

export interface NoiseDef {
  /** Base loudness 0..100. */
  loudness: number;
  /** Hearing radius in metres. */
  radius: number;
  /** Seconds before it decays to silence. */
  decay: number;
}

/** Data table for every noise source (Stage 3 item 10a). */
export const NOISE_TABLE: readonly NoiseDef[] = [
  { loudness: 42, radius: 75, decay: 0.5 },   // ENGINE_HIGH (>80% rev limit)
  { loudness: 72, radius: 130, decay: 1.4 },  // HORN
  { loudness: 80, radius: 150, decay: 1.8 },  // STUCK_HORN
  { loudness: 92, radius: 175, decay: 2.4 },  // BACKFIRE
  { loudness: 58, radius: 95, decay: 1.2 },   // CRANK
  { loudness: 68, radius: 120, decay: 1.1 },  // GUNFIRE (unsuppressed)
  { loudness: 56, radius: 110, decay: 0.6 },  // SEARCHLIGHT (light counts as noise for the dead)
  { loudness: 30, radius: 38, decay: 0.7 },   // FLARE
  { loudness: 78, radius: 135, decay: 1.8 },  // SHOCK_CAGE
  { loudness: 85, radius: 145, decay: 2.2 },  // CRASH
  { loudness: 100, radius: 220, decay: 3.0 }, // THUMPER (Slice 18)
  { loudness: 96, radius: 200, decay: 3.2 },  // HOWLER (Slice 19)
] as const;

export const MAX_NOISE_SLOTS = 24;
/** Loudness multiplier when a truck is missing its exhaust pipe. */
export const NO_EXHAUST_MULT = 1.5;

export interface NoiseSlot {
  live: boolean;
  kind: number;
  x: number;
  z: number;
  /** Peak loudness at emission (0..100). */
  peak: number;
  /** Current loudness after linear decay (0..100). */
  loudness: number;
  /** Effective hearing radius (m). */
  radius: number;
  /** Seconds remaining. */
  ttl: number;
  /** Total decay duration (s). */
  decay: number;
  /** Truck id (0..7) if emitted by a truck, else -1. */
  truckId: number;
}

export interface NoiseQueryOut {
  heard: boolean;
  x: number;
  z: number;
  loudness: number;
  kind: number;
}

export const newNoiseOut = (): NoiseQueryOut => ({ heard: false, x: 0, z: 0, loudness: 0, kind: -1 });

export class NoiseField {
  readonly slots: NoiseSlot[] = Array.from({ length: MAX_NOISE_SLOTS }, () => ({
    live: false, kind: 0, x: 0, z: 0, peak: 0, loudness: 0, radius: 0, ttl: 0, decay: 1, truckId: -1,
  }));
  /** Smoothed current noise level (0..100) per truck id (0..7) for the dash noise bar. */
  readonly truckLevel = new Float32Array(8);
  /** Instantaneous peak noise emitted by each truck this tick. */
  private readonly truckPeak = new Float32Array(8);
  /** Global ambient noise pressure (0..1) that boosts the spawn director (still inside the 60 cap). */
  pressure = 0;

  reset(): void {
    for (let i = 0; i < MAX_NOISE_SLOTS; i++) this.slots[i].live = false;
    this.truckLevel.fill(0);
    this.truckPeak.fill(0);
    this.pressure = 0;
  }

  /** Chunk-origin shift keeps all active noise coordinates aligned with the moving frame. */
  shift(dx: number, dz: number): void {
    for (let i = 0; i < MAX_NOISE_SLOTS; i++) {
      const s = this.slots[i];
      if (!s.live) continue;
      s.x += dx;
      s.z += dz;
    }
  }

  /**
   * Emit a noise impulse or refresh a continuous source of the same kind/truck.
   * Zero allocations; reuses existing matching continuous slot or overwrites the quietest/oldest slot when full.
   */
  emit(x: number, z: number, kind: number, mult = 1, truckId = -1): void {
    const def = NOISE_TABLE[kind];
    if (!def || mult <= 0) return;
    const loud = clamp(def.loudness * mult, 0, 100);
    const radius = def.radius * Math.min(1.6, Math.sqrt(mult));
    const decay = def.decay;

    if (truckId >= 0 && truckId < 8 && loud > this.truckPeak[truckId]) {
      this.truckPeak[truckId] = loud;
    }

    // Refresh matching slot for the same continuous source (engine, searchlight, stuck horn, flare) to avoid flooding slots.
    let pick = -1;
    let lowest = Infinity;
    for (let i = 0; i < MAX_NOISE_SLOTS; i++) {
      const s = this.slots[i];
      if (s.live && s.kind === kind && s.truckId === truckId && (s.x - x) ** 2 + (s.z - z) ** 2 < 25) {
        pick = i;
        break;
      }
      // A free slot first; only when there is none does the quietest sound give way.
      if (!s.live) { if (pick < 0 || this.slots[pick].live) pick = i; } else if ((pick < 0 || this.slots[pick].live) && s.loudness < lowest) { lowest = s.loudness; pick = i; }
    }
    if (pick < 0) pick = 0;
    const s = this.slots[pick];
    s.live = true;
    s.kind = kind;
    s.x = x;
    s.z = z;
    s.peak = loud;
    s.loudness = loud;
    s.radius = radius;
    s.ttl = decay;
    s.decay = decay;
    s.truckId = truckId;
  }

  /** Convert an existing World.noise(x, y, z, radius) call into the horde noise field. */
  fromWorldNoise(x: number, z: number, radius: number, truckId = -1): void {
    if (radius < 14) return;
    const mult = clamp(radius / NOISE_TABLE[NoiseKind.GUNFIRE].radius, 0.35, 1.5);
    this.emit(x, z, NoiseKind.GUNFIRE, mult, truckId);
  }

  /** Step decay and update smoothed per-truck noise bars and global spawn pressure. Zero allocations. */
  step(dt = DT): void {
    let maxLoud = 0;
    for (let i = 0; i < MAX_NOISE_SLOTS; i++) {
      const s = this.slots[i];
      if (!s.live) continue;
      s.ttl -= dt;
      if (s.ttl <= 0) {
        s.live = false;
        s.loudness = 0;
        continue;
      }
      s.loudness = s.peak * (s.ttl / s.decay);
      if (s.loudness > maxLoud) maxLoud = s.loudness;
      if (s.truckId >= 0 && s.truckId < 8 && s.loudness > this.truckPeak[s.truckId]) {
        this.truckPeak[s.truckId] = s.loudness;
      }
    }
    for (let t = 0; t < 8; t++) {
      const target = this.truckPeak[t];
      const cur = this.truckLevel[t];
      // Fast rise, smooth decay so the dash noise bar reads naturally.
      this.truckLevel[t] = target > cur
        ? Math.min(100, cur + (target - cur) * Math.min(1, dt * 10))
        : Math.max(0, cur - dt * 18);
      this.truckPeak[t] = 0;
    }
    const targetP = clamp(maxLoud / 100, 0, 1);
    this.pressure = targetP > this.pressure
      ? Math.min(1, this.pressure + (targetP - this.pressure) * Math.min(1, dt * 2.5))
      : Math.max(0, this.pressure - dt * 0.08);
  }

  /**
   * Find the strongest audible noise source at `(x, z)` (weighted by distance inside its radius).
   * Writes into caller-provided `out` with zero allocations.
   */
  query(x: number, z: number, out: NoiseQueryOut): NoiseQueryOut {
    out.heard = false;
    out.loudness = 0;
    out.kind = -1;
    let bestScore = 0;
    for (let i = 0; i < MAX_NOISE_SLOTS; i++) {
      const s = this.slots[i];
      if (!s.live || s.loudness <= 1) continue;
      const dx = s.x - x, dz = s.z - z;
      const r2 = s.radius * s.radius;
      const d2 = dx * dx + dz * dz;
      if (d2 > r2) continue;
      const falloff = 1 - Math.sqrt(d2) / Math.max(1, s.radius);
      const score = s.loudness * (0.25 + 0.75 * falloff);
      if (score > bestScore) {
        bestScore = score;
        out.heard = true;
        out.x = s.x;
        out.z = s.z;
        out.loudness = score;
        out.kind = s.kind;
      }
    }
    return out;
  }

  /** True if any active noise reaches `(x, z)` strongly enough to wake a sleeping treeline/field horde. */
  wakes(x: number, z: number, threshold = 10): boolean {
    for (let i = 0; i < MAX_NOISE_SLOTS; i++) {
      const s = this.slots[i];
      if (!s.live || s.loudness < threshold) continue;
      const dx = s.x - x, dz = s.z - z;
      if (dx * dx + dz * dz <= s.radius * s.radius) return true;
    }
    return false;
  }

  /** Spawn director intensity boost (0..0.45) derived from noise pressure. */
  spawnBoost(): number {
    return this.pressure * 0.45;
  }

  /**
   * Stage 3 item 10d (quiet hiding): true when a stopped truck has engine off/stalled and lights off
   * and almost no noise is being emitted near it, so a wandering group may walk past.
   */
  isQuiet(truckId: number, speed: number, engineRunning: boolean, searchlightOn: boolean): boolean {
    if (truckId < 0 || truckId >= 8) return false;
    return speed < 0.6 && !engineRunning && !searchlightOn && this.truckLevel[truckId] < 8;
  }
}
