export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (t: number): number => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };
export const approach = (v: number, to: number, step: number): number => (v < to ? Math.min(to, v + step) : Math.max(to, v - step));
export const wrapAngle = (a: number): number => {
  const r = (a + Math.PI) % (2 * Math.PI);
  return (r < 0 ? r + 2 * Math.PI : r) - Math.PI;
};
export const lerpAngle = (a: number, b: number, t: number): number => a + wrapAngle(b - a) * t;

/** mulberry32: advance the seed, then read it. Keep the seed in copyable state. */
export const nextSeed = (seed: number): number => (seed + 0x6d2b79f5) >>> 0;
export function rand(seed: number): number {
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/**
 * Closest approach of segments P (p, p+d) and Q (q0..q1). Writes the parameter on P to `out.t`
 * and returns the squared distance.
 */
export function segSeg(
  px: number, py: number, pz: number, dx: number, dy: number, dz: number,
  ax: number, ay: number, az: number, bx: number, by: number, bz: number, out: { t: number },
): number {
  const ex = bx - ax, ey = by - ay, ez = bz - az;
  const rx = px - ax, ry = py - ay, rz = pz - az;
  const a = dx * dx + dy * dy + dz * dz;
  const e = ex * ex + ey * ey + ez * ez;
  const f = ex * rx + ey * ry + ez * rz;
  const c = dx * rx + dy * ry + dz * rz;
  const b = dx * ex + dy * ey + dz * ez;
  const den = a * e - b * b;
  let s = den > 1e-9 ? clamp((b * f - c * e) / den, 0, 1) : 0;
  let t = e > 1e-9 ? (b * s + f) / e : 0;
  if (t < 0 || t > 1) {
    t = clamp(t, 0, 1);
    s = a > 1e-9 ? clamp((b * t - c) / a, 0, 1) : 0;
  }
  out.t = s;
  const x = rx + dx * s - ex * t, y = ry + dy * s - ey * t, z = rz + dz * s - ez * t;
  return x * x + y * y + z * z;
}
