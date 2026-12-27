// Slice 14 Stage 1: Five-act story director for home trips, Long Haul wave/breather/Giant/100km pacing,
// adaptive squad reader (disabled on Weekly Road), and colliding world systems (fire in dry crops,
// wreck chain explosions, collapsing horde piles onto trucks, wind-carried corrosive gas clouds).
import { makeRng } from './gen/kit.ts';
import type { TripLength } from './gen/network.ts';
import { HAUL_CAP_M } from './long-haul.ts';
import { clamp } from './math.ts';
import { DT } from './tuning.ts';

export type StoryAct = 1 | 2 | 3 | 4 | 5;
export type DirectorBeatKind =
  | 'calm-teach'
  | 'first-fusion'
  | 'midpoint-city'
  | 'crisis-giant'
  | 'crisis-truck'
  | 'home-gate'
  | 'region-wave'
  | 'town-breather'
  | 'giant-peak'
  | 'last-base'
  | 'fuel-stop'
  | 'garage-breather';

export interface DirectorBeat {
  act: StoryAct;
  kind: DirectorBeatKind;
  atM: number;
  atSec: number;
  intensity: number;
  note: string;
}

export interface SquadStatus {
  /** Minimum fuel across live friendly trucks (0..1). */
  fuel: number;
  /** Fraction of friendly squad currently upright & healthy (0..1). */
  health: number;
  /** Average truck hull integrity (0..1). */
  hull: number;
  /** Recent kills per minute (proxy for winning easily). */
  paceKpm: number;
  /** Seconds since the last significant beat or threat. */
  quietSec: number;
}

export interface DirectorOutput {
  act: StoryAct;
  intensity: number;
  fusionScale: number;
  wantFuelStop: boolean;
  wantBreather: boolean;
  wantGiant: boolean;
  beat: DirectorBeat | null;
}

/** Deterministic target length in metres for each trip length. */
export function tripTotalM(length: TripLength): number {
  if (length === 'short') return 15_360;
  if (length === 'long') return 30_720;
  if (length === 'story') return 61_440;
  return HAUL_CAP_M; // 100 km Long Haul
}

export class StoryDirector {
  readonly seed: number;
  readonly length: TripLength;
  readonly weekly: boolean;
  readonly totalM: number;
  act: StoryAct = 1;
  intensity = 0.25;
  quietSec = 0;
  maxQuietSec = 0;
  readonly history: DirectorBeat[] = [];
  private readonly fired = new Set<string>();
  private nextRegionWaveM = 3500;
  private elapsedSec = 0;
  private readonly rng: ReturnType<typeof makeRng>;

  constructor(seed: number, length: TripLength, weekly = false) {
    this.seed = seed >>> 0;
    this.length = length;
    this.weekly = weekly;
    this.totalM = tripTotalM(length);
    this.rng = makeRng((this.seed ^ 0x514d0001) >>> 0);
  }

  /** Step director at `dt` seconds given current world distance `distM` and squad telemetry. */
  step(distM: number, status: SquadStatus, dt = DT): DirectorOutput {
    this.elapsedSec += dt;
    this.quietSec += dt;
    if (this.quietSec > this.maxQuietSec) this.maxQuietSec = this.quietSec;

    const frac = clamp(distM / Math.max(1, this.totalM), 0, 1);
    let beat: DirectorBeat | null = null;
    let baseIntensity = 0.35;
    let fusionScale = 1.0;
    let wantFuelStop = false;
    let wantBreather = false;
    let wantGiant = false;

    if (this.length === 'haul') {
      // Long Haul: wave per 3.5 km region, town breather mid-region, Giant peak after 25 km, Last Base at 100 km.
      this.act = frac < 0.2 ? 1 : frac < 0.45 ? 2 : frac < 0.7 ? 3 : frac < 0.95 ? 4 : 5;
      baseIntensity = clamp(0.3 + frac * 0.65, 0.25, 0.95);
      if (distM >= this.nextRegionWaveM && distM < HAUL_CAP_M - 1500) {
        const waveIdx = Math.floor(distM / 3500);
        const kind: DirectorBeatKind = (waveIdx % 2 === 1) ? 'region-wave' : 'town-breather';
        beat = this.fire(`haul-${waveIdx}`, this.act, kind, distM, kind === 'region-wave' ? 0.85 : 0.25,
          kind === 'region-wave' ? 'Region border surge' : 'Town breather stop');
        this.nextRegionWaveM += 3500;
      }
      if (distM >= 25_000 && !this.fired.has('haul-giant')) {
        wantGiant = true;
        beat = this.fire('haul-giant', 4, 'giant-peak', distM, 0.95, 'The Giant appears on the horizon');
      }
      if (distM >= HAUL_CAP_M - 200 && !this.fired.has('haul-last-base')) {
        beat = this.fire('haul-last-base', 5, 'last-base', distM, 1.0, 'Last Base holdout at 100 km');
      }
    } else {
      // Five-act arc for Short / Long / Story ("The Road Home") trips:
      // Act 1 (0..18%): calm teach
      // Act 2 (18..42%): rising trouble & first fusions
      // Act 3 (42..65%): midpoint city
      // Act 4 (65..88%): crisis (Giant or dying truck)
      // Act 5 (88..100%): Home Gate finale
      if (frac < 0.18) {
        this.act = 1; baseIntensity = 0.25;
        if (!this.fired.has('act1')) beat = this.fire('act1', 1, 'calm-teach', distM, 0.25, 'Act 1: Open highway');
      } else if (frac < 0.42) {
        this.act = 2; baseIntensity = 0.52;
        if (!this.fired.has('act2')) beat = this.fire('act2', 2, 'first-fusion', distM, 0.6, 'Act 2: Rising trouble & first fusions');
      } else if (frac < 0.65) {
        this.act = 3; baseIntensity = 0.72;
        if (!this.fired.has('act3')) beat = this.fire('act3', 3, 'midpoint-city', distM, 0.78, 'Act 3: Midpoint city');
      } else if (frac < 0.88) {
        this.act = 4; baseIntensity = 0.9;
        if (!this.fired.has('act4')) {
          const isGiant = (this.seed & 1) === 0;
          wantGiant = isGiant;
          beat = this.fire('act4', 4, isGiant ? 'crisis-giant' : 'crisis-truck', distM, 0.95,
            isGiant ? 'Act 4: Crisis — Giant sighting' : 'Act 4: Crisis — Truck pushed to the limit');
        }
      } else {
        this.act = 5; baseIntensity = 1.0;
        if (!this.fired.has('act5')) beat = this.fire('act5', 5, 'home-gate', distM, 1.0, 'Act 5: Home Gate holdout');
      }
    }

    // Adaptive squad reader (STRICTLY disabled on Weekly Road so every crew competes on the exact same curve).
    if (!this.weekly) {
      if (status.fuel < 0.24) {
        wantFuelStop = true;
        if (!beat && this.quietSec > 15) {
          beat = this.fire(`fuel-${Math.floor(distM / 1500)}`, this.act, 'fuel-stop', distM, 0.3, 'Fuel cache spotted ahead');
        }
      }
      if (status.health < 0.45 || status.hull < 0.4) {
        wantBreather = true;
        baseIntensity *= 0.65;
        if (!beat && this.quietSec > 15) {
          beat = this.fire(`breather-${Math.floor(distM / 1800)}`, this.act, 'garage-breather', distM, 0.22, 'Quiet garage breather');
        }
      } else if (status.health > 0.85 && status.paceKpm >= 14) {
        fusionScale = 1.35;
        baseIntensity = Math.min(1, baseIntensity + 0.14);
      }
    }

    // Never allow a > 95 s dead-air stretch (guarantees <= 120 s max quiet stretch across all seeds).
    if (!beat && this.quietSec >= 85) {
      const idx = Math.floor(this.elapsedSec / 85);
      const kind: DirectorBeatKind = this.rng.chance(0.35) ? 'town-breather' : 'region-wave';
      beat = this.fire(`pace-${idx}`, this.act, kind, distM, kind === 'region-wave' ? Math.max(0.6, baseIntensity) : 0.3,
        kind === 'region-wave' ? 'Road skirmish ahead' : 'Quiet salvage pocket');
    }

    this.intensity += (baseIntensity - this.intensity) * Math.min(1, dt * 1.5);
    return { act: this.act, intensity: this.intensity, fusionScale, wantFuelStop, wantBreather, wantGiant, beat };
  }

  private fire(key: string, act: StoryAct, kind: DirectorBeatKind, atM: number, intensity: number, note: string): DirectorBeat | null {
    if (this.fired.has(key)) return null;
    this.fired.add(key);
    this.quietSec = 0;
    const b: DirectorBeat = { act, kind, atM, atSec: this.elapsedSec, intensity, note };
    this.history.push(b);
    return b;
  }
}

// ---------------------------------------------------------------- Colliding Systems (Slice 14 Stage 1)

export interface CropPatch {
  x: number;
  z: number;
  radius: number;
  burning: boolean;
  burnT: number;
}

export interface WreckCharge {
  id: number;
  x: number;
  z: number;
  detonated: boolean;
  fuseT: number;
}

export interface WindVector {
  vx: number;
  vz: number;
}

export interface CollidingResult {
  spreadCrops: number;
  chainExplosions: { x: number; z: number }[];
  pileCrushes: { truckId: number; impulse: number }[];
  cloudsMoved: number;
}

/**
 * Resolves the four Slice 14 colliding systems deterministically on any tick:
 * 1. Fire spreads between overlapping/adjacent dry crop patches.
 * 2. Explosions chain-detonate nearby fuel wrecks after a short fuse (0.25 s).
 * 3. Collapsing horde piles adjacent to a truck slam its roof/hull with downward/lateral impulse.
 * 4. Ambient wind drifts corrosive gas clouds smoothly across the road.
 */
export function stepCollidingSystems(
  crops: CropPatch[],
  wrecks: WreckCharge[],
  piles: readonly { live: boolean; x: number; z: number; nx: number; nz: number; height: number; collapsing?: boolean }[],
  trucks: readonly { id: number; x: number; z: number; live: boolean }[],
  clouds: { live: boolean; x: number; z: number; ttl: number }[],
  wind: WindVector,
  dt = DT,
): CollidingResult {
  let spreadCrops = 0;
  const chainExplosions: { x: number; z: number }[] = [];
  const pileCrushes: { truckId: number; impulse: number }[] = [];
  let cloudsMoved = 0;

  // 1. Fire spreads through adjacent dry crops.
  for (let i = 0; i < crops.length; i++) {
    const a = crops[i];
    if (!a.burning) continue;
    a.burnT += dt;
    if (a.burnT < 0.4) continue;
    for (let j = 0; j < crops.length; j++) {
      if (i === j) continue;
      const b = crops[j];
      if (b.burning) continue;
      if (Math.hypot(a.x - b.x, a.z - b.z) <= a.radius + b.radius + 2.5) {
        b.burning = true;
        b.burnT = 0;
        spreadCrops++;
      }
    }
  }

  // 2. Explosions chain through wrecks (short fuse -> blast -> ignites neighboring wrecks within 11 m).
  for (let i = 0; i < wrecks.length; i++) {
    const w = wrecks[i];
    if (w.detonated || w.fuseT <= 0) continue;
    w.fuseT -= dt;
    if (w.fuseT <= 0) {
      w.detonated = true;
      chainExplosions.push({ x: w.x, z: w.z });
      for (let j = 0; j < wrecks.length; j++) {
        const o = wrecks[j];
        if (!o.detonated && o.fuseT <= 0 && Math.hypot(o.x - w.x, o.z - w.z) <= 11.5) {
          o.fuseT = 0.25;
        }
      }
    }
  }

  // 3. Collapsing horde piles fall onto nearby trucks (< 5.5 m from pile face).
  for (let i = 0; i < piles.length; i++) {
    const p = piles[i];
    if (!p.collapsing || p.height < 1.8) continue;
    for (let j = 0; j < trucks.length; j++) {
      const t = trucks[j];
      if (!t.live) continue;
      if (Math.hypot(t.x - (p.x + p.nx * 1.5), t.z - (p.z + p.nz * 1.5)) <= 5.5) {
        pileCrushes.push({ truckId: t.id, impulse: Math.round(p.height * 4500) });
      }
    }
  }

  // 4. Wind carries corrosive gas clouds.
  if (wind.vx !== 0 || wind.vz !== 0) {
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      if (!c.live || c.ttl <= 0) continue;
      c.x += wind.vx * dt;
      c.z += wind.vz * dt;
      cloudsMoved++;
    }
  }

  return { spreadCrops, chainExplosions, pileCrushes, cloudsMoved };
}
