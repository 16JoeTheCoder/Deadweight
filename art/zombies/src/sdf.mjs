// Organic meshing: rounded cones and ellipsoids blended smoothly, meshed with surface nets, skinned from the same primitives.
import { V, Q } from './rig.mjs';

export function cone(a, b, r1, r2, o = {}) {
  const ba = V.sub(b, a), l2 = V.dot(ba, ba) || 1e-9, rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1 / l2;
  const R = Math.max(r1, r2), c = V.lerp(a, b, 0.5), br = Math.sqrt(l2) / 2 + R;
  return { ...o, c, br, a, b, d(x, y, z) {
    const px = x - a[0], py = y - a[1], pz = z - a[2];
    const u = px * ba[0] + py * ba[1] + pz * ba[2], w = u - l2;
    const qx = px * l2 - ba[0] * u, qy = py * l2 - ba[1] * u, qz = pz * l2 - ba[2] * u;
    const x2 = qx * qx + qy * qy + qz * qz, y2 = u * u * l2, z2 = w * w * l2, k = Math.sign(rr) * rr * rr * x2;
    if (Math.sign(w) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
    if (Math.sign(u) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
    return (Math.sqrt(x2 * a2 * il2) + u * rr) * il2 - r1;
  } };
}
export function ball(c, r, o = {}) { return { ...o, c, br: r, d: (x, y, z) => Math.hypot(x - c[0], y - c[1], z - c[2]) - r }; }
/** Ellipsoid with radii r, optionally turned by quaternion q. */
export function egg(c, r, o = {}, q = null) {
  const qi = q && Q.inv(q);
  return { ...o, c, br: Math.max(...r), d(x, y, z) {
    let p = [x - c[0], y - c[1], z - c[2]]; if (qi) p = Q.rot(qi, p);
    const k0 = Math.hypot(p[0] / r[0], p[1] / r[1], p[2] / r[2]), k1 = Math.hypot(p[0] / r[0] ** 2, p[1] / r[1] ** 2, p[2] / r[2] ** 2);
    return k1 ? k0 * (k0 - 1) / k1 : -Math.min(...r);
  } };
}

const hash = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
export function noise(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz), L = (a, b, t) => a + (b - a) * t;
  return L(L(L(hash(ix, iy, iz), hash(ix + 1, iy, iz), u), L(hash(ix, iy + 1, iz), hash(ix + 1, iy + 1, iz), u), v),
    L(L(hash(ix, iy, iz + 1), hash(ix + 1, iy, iz + 1), u), L(hash(ix, iy + 1, iz + 1), hash(ix + 1, iy + 1, iz + 1), u), v), w);
}
export const fbm = (p, f) => noise(p[0] * f, p[1] * f, p[2] * f) * 0.6 + noise(p[0] * f * 2.3, p[1] * f * 2.3, p[2] * f * 2.3) * 0.28 + noise(p[0] * f * 5.1, p[1] * f * 5.1, p[2] * f * 5.1) * 0.12;

const smin = (a, b, k) => { if (k <= 0) return Math.min(a, b); const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const smax = (a, b, k) => -smin(-a, -b, k);

/** Union of prims (prim.k = blend radius), then subtract prims flagged `sub`. */
export function field(list, x, y, z) {
  let d = 1e9;
  for (const p of list) if (!p.sub) d = smin(d, p.d(x, y, z), p.k ?? 0.02);
  for (const p of list) if (p.sub) d = smax(d, -p.d(x, y, z), p.k ?? 0.01);
  return d;
}

/**
 * Surface nets over the whole list, clipped by `clip(x,y,z)` (negative inside the wanted region).
 * Returns positions, indices and a flag per vertex for faces made by the clip (cut flesh).
 */
export function mesh(list, voxel, clip = null, box = null) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const p of box ?? list) if (!p.sub) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p.c[a] - p.br - 0.03); hi[a] = Math.max(hi[a], p.c[a] + p.br + 0.03); }
  const n = [0, 1, 2].map((a) => Math.ceil((hi[a] - lo[a]) / voxel) + 2);
  const [nx, ny, nz] = n, val = new Float32Array(nx * ny * nz).fill(1);
  const B = 8, half = B * voxel * 0.87;
  for (let bz = 0; bz < nz; bz += B) for (let by = 0; by < ny; by += B) for (let bx = 0; bx < nx; bx += B) {
    const cx = lo[0] + (bx + B / 2) * voxel, cy = lo[1] + (by + B / 2) * voxel, cz = lo[2] + (bz + B / 2) * voxel;
    const near = list.filter((p) => Math.hypot(cx - p.c[0], cy - p.c[1], cz - p.c[2]) < p.br + half + 0.08);
    if (!near.some((p) => !p.sub)) continue;
    let d0 = field(near, cx, cy, cz); if (clip) d0 = Math.max(d0, clip(cx, cy, cz));
    const far = Math.abs(d0) > half * 1.8 + 0.03;
    for (let z = bz; z < Math.min(nz, bz + B); z++) for (let y = by; y < Math.min(ny, by + B); y++) for (let x = bx; x < Math.min(nx, bx + B); x++) {
      let d = d0;
      if (!far) { const px = lo[0] + x * voxel, py = lo[1] + y * voxel, pz = lo[2] + z * voxel; d = field(near, px, py, pz); if (clip) d = Math.max(d, clip(px, py, pz)); }
      val[x + y * nx + z * nx * ny] = d;
    }
  }
  const pos = [], cell = new Int32Array(nx * ny * nz).fill(-1), idx = [];
  const corner = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    const o = x + y * nx + z * nx * ny;
    let inside = 0; for (let c = 0; c < 8; c++) if (val[o + corner[c]] < 0) inside++;
    if (inside === 0 || inside === 8) continue;
    let sx = 0, sy = 0, sz = 0, m = 0;
    for (const [a, b] of edges) {
      const va = val[o + corner[a]], vb = val[o + corner[b]];
      if ((va < 0) === (vb < 0)) continue;
      const t = va / (va - vb);
      sx += (a & 1) + ((b & 1) - (a & 1)) * t; sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t; sz += (a >> 2) + ((b >> 2) - (a >> 2)) * t; m++;
    }
    cell[o] = pos.length / 3;
    pos.push(lo[0] + (x + sx / m) * voxel, lo[1] + (y + sy / m) * voxel, lo[2] + (z + sz / m) * voxel);
  }
  const step = [1, nx, nx * ny];
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
    const o = x + y * nx + z * nx * ny;
    for (let a = 0; a < 3; a++) {
      const v0 = val[o], v1 = val[o + step[a]];
      if ((v0 < 0) === (v1 < 0)) continue;
      const u = step[(a + 1) % 3], w = step[(a + 2) % 3];
      const q = [cell[o - u - w], cell[o - w], cell[o], cell[o - u]];
      if (q.some((i) => i < 0)) continue;
      if (v0 < 0) idx.push(q[0], q[1], q[2], q[0], q[2], q[3]); else idx.push(q[0], q[2], q[1], q[0], q[3], q[2]);
    }
  }
  return { positions: Float32Array.from(pos), indices: Uint32Array.from(idx) };
}

/** Smooth normal from the field itself. */
export function normalAt(list, clip, x, y, z, e = 0.003) {
  const f = (a, b, c) => { const d = field(list, a, b, c); return clip ? Math.max(d, clip(a, b, c)) : d; };
  return V.norm([f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)]);
}
export const near = (list, p, r) => list.filter((q) => Math.hypot(p[0] - q.c[0], p[1] - q.c[1], p[2] - q.c[2]) < q.br + r);
/** Four strongest bones at a point. */
export function weights(list, p) {
  const sum = new Map(); let min = 1e9; const ds = [];
  for (const q of list) if (!q.sub && q.bone !== undefined) { const d = q.d(p[0], p[1], p[2]); ds.push([q, d]); min = Math.min(min, d); }
  for (const [q, d] of ds) { const w = Math.exp(-(d - min) / (q.soft ?? 0.018)); if (w > 0.02) sum.set(q.bone, Math.max(sum.get(q.bone) ?? 0, w)); }
  const top = [...sum].sort((a, b) => b[1] - a[1]).slice(0, 4), t = top.reduce((s, e) => s + e[1], 0) || 1;
  const j = [0, 0, 0, 0], w = [0, 0, 0, 0];
  top.forEach(([b, v], i) => { j[i] = b; w[i] = v / t; });
  return { j, w };
}
