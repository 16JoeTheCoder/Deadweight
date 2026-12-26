// How light it is at every place in a level: worked out once from its boxes, kept in a small box of numbers the shader reads.
// Red is open space around a point, green is how much sky it sees, blue and alpha are warm and cold lamplight. Costs one look-up per pixel.
import { Constants } from '@babylonjs/core/Engines/constants';
import { RawTexture3D } from '@babylonjs/core/Materials/Textures/rawTexture3D';
import type { Scene } from '@babylonjs/core/scene';
import type { Brush } from '@shared/collide';
import { air } from './scenery-material';

/** A lamp, a fire or a lit room; `r` is how far it reaches. */
export interface Lamp { x: number; y: number; z: number; r: number; power: number; cool?: boolean }
const CELL = 0.8, LOW = -4.8, TOP = 17.6;

export function bakeAir(scene: Scene, brushes: readonly Brush[], lamps: readonly Lamp[], x0: number, z0: number, x1: number, z1: number): RawTexture3D {
  const nx = Math.ceil((x1 - x0) / CELL), nz = Math.ceil((z1 - z0) / CELL), ny = Math.round((TOP - LOW) / CELL), row = nx, slab = nx * ny, n = slab * nz;
  // Memory order x, y, z.
  const full = new Float32Array(n), at = (v: number, o: number, m: number) => Math.min(m - 1, Math.max(0, Math.floor((v - o) / CELL)));
  for (const b of brushes) {
    if (!b.solid && b.hx * b.hz < 3) continue;
    if (b.max[0] < x0 || b.min[0] > x1 || b.max[2] < z0 || b.min[2] > z1 || b.max[1] - b.min[1] < 0.04) continue;
    const straight = b.axes[4] > 0.999 && (Math.abs(b.axes[0]) > 0.999 || Math.abs(b.axes[2]) > 0.999);
    const i0 = at(b.min[0], x0, nx), i1 = at(b.max[0] - 1e-6, x0, nx), j0 = at(b.min[1], LOW, ny), j1 = at(b.max[1] - 1e-6, LOW, ny), k0 = at(b.min[2], z0, nz), k1 = at(b.max[2] - 1e-6, z0, nz);
    for (let k = k0; k <= k1; k++) {
      const az = z0 + k * CELL, fz = Math.min(b.max[2], az + CELL) - Math.max(b.min[2], az);
      for (let j = j0; j <= j1; j++) {
        const ay = LOW + j * CELL, fy = Math.min(b.max[1], ay + CELL) - Math.max(b.min[1], ay);
        for (let i = i0; i <= i1; i++) {
          const ax = x0 + i * CELL, o = k * slab + j * row + i;
          if (straight) {
            // Thin slabs and walls still close the cell off: what counts is how much of its widest side they cover.
            const fx = Math.min(b.max[0], ax + CELL) - Math.max(b.min[0], ax), thin = Math.min(fx, fy, fz);
            full[o] = Math.min(1, full[o] + ((fx * fy * fz) / Math.max(thin, 1e-6)) / (CELL * CELL) * Math.min(1, thin / 0.25));
          } else {
            const px = ax + CELL / 2 - b.x, py = ay + CELL / 2 - b.y, pz = az + CELL / 2 - b.z, a = b.axes;
            if (Math.abs(px * a[0] + py * a[1] + pz * a[2]) < b.hx + 0.3 && Math.abs(px * a[3] + py * a[4] + pz * a[5]) < b.hy + 0.3 && Math.abs(px * a[6] + py * a[7] + pz * a[8]) < b.hz + 0.3) full[o] = 1;
          }
        }
      }
    }
  }
  // Sky: from the top down, each cell sees what the cells above it see, a little of it from the sides.
  const sky = new Float32Array(n).fill(1);
  for (let j = ny - 2; j >= 0; j--) for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
    const o = k * slab + j * row + i, u = o + row;
    const l = i ? u - 1 : u, r = i < nx - 1 ? u + 1 : u, f = k ? u - slab : u, b = k < nz - 1 ? u + slab : u;
    sky[o] = (1 - full[o]) * (sky[u] * 0.36 + (sky[l] + sky[r] + sky[f] + sky[b]) * 0.16);
  }
  // Lamps: straight lines through the cells, stopped by what is solid.
  const warm = new Float32Array(n), cold = new Float32Array(n);
  for (const p of lamps) {
    const R = p.r, to = p.cool ? cold : warm;
    const i0 = at(p.x - R, x0, nx), i1 = at(p.x + R, x0, nx), j0 = at(p.y - R, LOW, ny), j1 = at(p.y + R, LOW, ny), k0 = at(p.z - R, z0, nz), k1 = at(p.z + R, z0, nz);
    for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = x0 + (i + 0.5) * CELL - p.x, dy = LOW + (j + 0.5) * CELL - p.y, dz = z0 + (k + 0.5) * CELL - p.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d > R) continue;
      let see = 1;
      const steps = Math.floor(d / CELL);
      for (let s = 1; s < steps && see > 0.04; s++) {
        const f = s / steps;
        see *= 1 - full[Math.max(0, Math.min(nz - 1, Math.floor((p.z + dz * f - z0) / CELL))) * slab + Math.max(0, Math.min(ny - 1, Math.floor((p.y + dy * f - LOW) / CELL))) * row + Math.max(0, Math.min(nx - 1, Math.floor((p.x + dx * f - x0) / CELL)))];
      }
      const g = 1 - d / R; to[k * slab + j * row + i] += p.power * g * g * (0.35 + 1.3 / (1 + d * d * 0.35)) * see;
    }
  }
  // Open space: what is solid, smeared twice along each axis.
  let a = full, c = new Float32Array(n);
  const smear = (step: number, count: number, reach: number) => {
    for (let o = 0; o < n; o++) { const q = Math.floor(o / step) % count, l = q ? a[o - step] : a[o], r = q < count - 1 ? a[o + step] : a[o]; c[o] = a[o] * (1 - 2 * reach) + (l + r) * reach; }
    [a, c] = [c, a];
  };
  a = full.slice();
  for (let t = 0; t < 2; t++) { smear(1, nx, 0.3); smear(row, ny, 0.3); smear(slab, nz, 0.3); }
  const out = new Uint8Array(n * 4), byte = (v: number) => (v <= 0 ? 0 : v >= 1 ? 255 : v * 255);
  for (let o = 0; o < n; o++) { out[o * 4] = byte(1.32 - a[o] * 1.35); out[o * 4 + 1] = byte(sky[o] * 1.12); out[o * 4 + 2] = byte(Math.sqrt(warm[o] / 1.5)); out[o * 4 + 3] = byte(Math.sqrt(cold[o] / 1.5)); }
  const t = new RawTexture3D(out, nx, ny, nz, Constants.TEXTUREFORMAT_RGBA, scene, false, false, Constants.TEXTURE_BILINEAR_SAMPLINGMODE);
  t.wrapU = t.wrapV = t.wrapR = Constants.TEXTURE_CLAMP_ADDRESSMODE;
  air.at = [x0, LOW, z0]; air.size = [1 / (nx * CELL), 1 / (ny * CELL), 1 / (nz * CELL)];
  return t;
}
