// Fixed-size pool of up to 8 dynamic moving lights (4 on Low) shared across the world & body shaders.
// Filled each frame by priority: searchlight (0), nearest truck headlights (1), road flares (2, max 4),
// bonnet work light (3). Zero per-frame allocations; preallocated Float32Arrays bind directly to WebGL.

export const MAX_MOVING_LIGHTS = 8;
export const LOW_MOVING_LIGHTS = 4;
export const MAX_FLARE_LIGHTS = 4;

export const LightPriority = {
  SEARCHLIGHT: 0,
  HEADLIGHT: 1,
  FLARE: 2,
  WORK: 3,
} as const;

const CAP = 24;

export class MovingLights {
  /** `(x, y, z, invRadius)` per light slot (32 floats). */
  readonly posRad = new Float32Array(MAX_MOVING_LIGHTS * 4);
  /** `(dx, dy, dz, cosOuter)` per light slot; `cosOuter <= -1.0` means omni point light. */
  readonly dirCone = new Float32Array(MAX_MOVING_LIGHTS * 4);
  /** `(r, g, b, innerSoftness)` per light slot. */
  readonly colPow = new Float32Array(MAX_MOVING_LIGHTS * 4);

  /** Number of committed active lights for the current frame (`0..8`, or `0..4` on Low). */
  count = 0;
  /** Number of committed flare lights in the current frame (`0..4`). */
  flareCount = 0;
  /** True when Low quality preset is active (caps pool to `LOW_MOVING_LIGHTS`). */
  lowQuality = false;

  private limit = MAX_MOVING_LIGHTS;
  private candCount = 0;
  private readonly candPrio = new Uint8Array(CAP);
  private readonly candOrder = new Float32Array(CAP);
  private readonly candPosRad = new Float32Array(CAP * 4);
  private readonly candDirCone = new Float32Array(CAP * 4);
  private readonly candColPow = new Float32Array(CAP * 4);
  private readonly candIdx = new Int32Array(CAP);

  /** Clear staging candidates for a new frame. Zero allocations. */
  beginFrame(lowQuality = this.lowQuality): void {
    this.lowQuality = lowQuality;
    this.limit = lowQuality ? LOW_MOVING_LIGHTS : MAX_MOVING_LIGHTS;
    this.candCount = 0;
  }

  /**
   * Submit a candidate light for this frame.
   * - `priority`: `LightPriority` (`0` highest .. `3` lowest).
   * - `cosOuter`: `<= -1` for omni point light, else `cos(outerHalfAngle)`.
   * - `innerSoftness`: smoothstep feather width (`cosInner - cosOuter`, e.g. `0.08..0.25`).
   * - `sortKey`: ascending tie-breaker within the same priority (e.g., distance for headlights, age in seconds for flares so oldest dims/drops first).
   */
  add(
    priority: number,
    x: number, y: number, z: number,
    radius: number,
    dx: number, dy: number, dz: number,
    cosOuter: number,
    r: number, g: number, b: number,
    innerSoftness = 0.15,
    sortKey = 0,
  ): void {
    if (radius <= 0.05 || (r <= 0.001 && g <= 0.001 && b <= 0.001)) return;
    const i = this.candCount;
    if (i >= CAP) return;

    let nx = dx, ny = dy, nz = dz;
    if (cosOuter > -1) {
      const len = Math.hypot(dx, dy, dz);
      if (len < 1e-5) return;
      const inv = 1 / len;
      nx *= inv; ny *= inv; nz *= inv;
    } else {
      nx = 0; ny = -1; nz = 0;
    }

    this.candPrio[i] = priority;
    this.candOrder[i] = sortKey;
    const o = i * 4;
    this.candPosRad[o] = x;
    this.candPosRad[o + 1] = y;
    this.candPosRad[o + 2] = z;
    this.candPosRad[o + 3] = 1 / radius;
    this.candDirCone[o] = nx;
    this.candDirCone[o + 1] = ny;
    this.candDirCone[o + 2] = nz;
    this.candDirCone[o + 3] = cosOuter;
    this.candColPow[o] = r;
    this.candColPow[o + 1] = g;
    this.candColPow[o + 2] = b;
    this.candColPow[o + 3] = innerSoftness;
    this.candIdx[i] = i;
    this.candCount = i + 1;
  }

  /** Submit an omni-directional point light (e.g. a road flare). Zero allocations. */
  addPoint(
    priority: number,
    x: number, y: number, z: number,
    radius: number,
    r: number, g: number, b: number,
    sortKey = 0,
  ): void {
    this.add(priority, x, y, z, radius, 0, -1, 0, -2, r, g, b, 0, sortKey);
  }

  /** Submit a directional spotlight cone (e.g. searchlight, headlight, work light). Zero allocations. */
  addSpot(
    priority: number,
    x: number, y: number, z: number,
    radius: number,
    dx: number, dy: number, dz: number,
    cosOuter: number,
    r: number, g: number, b: number,
    innerSoftness = 0.12,
    sortKey = 0,
  ): void {
    this.add(priority, x, y, z, radius, dx, dy, dz, cosOuter, r, g, b, innerSoftness, sortKey);
  }

  /**
   * Sort staged candidates by `(priority, sortKey)` ascending, enforce the max-4 flare cap,
   * and pack up to `limit` lights into `posRad` / `dirCone` / `colPow`. Zero allocations.
   */
  commit(): void {
    const n = this.candCount;
    if (n === 0) {
      this.count = 0;
      this.flareCount = 0;
      return;
    }

    // In-place insertion sort on `candIdx[0..n-1]` (tiny n <= 24 -> ~0.001 ms, 0 allocations).
    const { candIdx, candPrio, candOrder } = this;
    for (let i = 1; i < n; i++) {
      const key = candIdx[i];
      const kp = candPrio[key];
      const ko = candOrder[key];
      let j = i - 1;
      while (j >= 0) {
        const cur = candIdx[j];
        const cp = candPrio[cur];
        if (cp < kp || (cp === kp && candOrder[cur] <= ko)) break;
        candIdx[j + 1] = cur;
        j--;
      }
      candIdx[j + 1] = key;
    }

    const { posRad, dirCone, colPow, candPosRad, candDirCone, candColPow, limit } = this;
    let out = 0;
    let flares = 0;
    for (let i = 0; i < n && out < limit; i++) {
      const src = candIdx[i];
      if (candPrio[src] === LightPriority.FLARE) {
        if (flares >= MAX_FLARE_LIGHTS) continue;
        flares++;
      }
      const so = src * 4, d = out * 4;
      posRad[d]     = candPosRad[so];
      posRad[d + 1] = candPosRad[so + 1];
      posRad[d + 2] = candPosRad[so + 2];
      posRad[d + 3] = candPosRad[so + 3];
      dirCone[d]     = candDirCone[so];
      dirCone[d + 1] = candDirCone[so + 1];
      dirCone[d + 2] = candDirCone[so + 2];
      dirCone[d + 3] = candDirCone[so + 3];
      colPow[d]     = candColPow[so];
      colPow[d + 1] = candColPow[so + 1];
      colPow[d + 2] = candColPow[so + 2];
      colPow[d + 3] = candColPow[so + 3];
      out++;
    }
    this.count = out;
    this.flareCount = flares;
  }
}

/** Shared moving-lights pool read by `scenery-material.ts` and populated each frame before render. */
export const movingLights = new MovingLights();
