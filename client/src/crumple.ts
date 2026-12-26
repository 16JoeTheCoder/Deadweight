// BeamNG-style client metal crumple cage: ~200 nodes & ~800 beams on High (coarser on Low), plastic yield + beam snapping,
// sleeps after ~0.32 s so wrecks cost 0 ms/frame. Panels that exceed snap energy tear off into pooled tumbling debris.
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Dent } from '@shared/fleet';
import { clamp } from '@shared/math';
import { MODEL_Y, MODEL_Z, TRUCK_SCALE } from '@shared/truck';

const K = TRUCK_SCALE;
const X0 = -0.96 * K, X1 = 0.96 * K, Y0 = 0.4 * K, Y1 = 1.82 * K, Z0 = -2.66 * K, Z1 = 2.54 * K;

interface Beam { a: number; b: number; rest: number; orig: number; yieldLim: number; snapLim: number; broken: boolean }
interface Skin { mesh: Mesh; rest: Float32Array; live: Float32Array }

export interface TornPanel {
  mesh: Mesh;
  vx: number; vy: number; vz: number;
  wx: number; wy: number; wz: number;
  life: number;
}

const PANELS: readonly { name: 'bonnet' | 'doorL' | 'doorR' | 'tailgate'; x: number; y: number; z: number; r: number; snap: number }[] = [
  { name: 'bonnet', x: 0, y: 1.12 * K, z: 1.75 * K, r: 1.25 * K, snap: 190 },
  { name: 'doorL', x: -0.9 * K, y: 0.95 * K, z: 0.25 * K, r: 0.95 * K, snap: 155 },
  { name: 'doorR', x: 0.9 * K, y: 0.95 * K, z: 0.25 * K, r: 0.95 * K, snap: 155 },
  { name: 'tailgate', x: 0, y: 0.9 * K, z: -2.6 * K, r: 1.05 * K, snap: 145 },
];

export class CrumpleCage {
  private readonly nx: number;
  private readonly ny: number;
  private readonly nz: number;
  private readonly count: number;
  private readonly restP: Float32Array;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly pin: Float32Array;
  private readonly beams: Beam[] = [];
  private readonly skins: Skin[] = [];
  private readonly seen = new Float32Array(32);
  private readonly panelEnergy = new Float32Array(4);
  readonly torn = new Uint8Array(4);
  private sleepT = 0;
  private dirty = false;
  private initialized = false;
  /** Last solve duration in ms, for budget telemetry. */
  lastMs = 0;

  constructor(low = false) {
    this.nx = low ? 3 : 5;
    this.ny = low ? 3 : 4;
    this.nz = low ? 6 : 10;
    const { nx, ny, nz } = this, n = nx * ny * nz;
    this.count = n;
    this.restP = new Float32Array(n * 3);
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.pin = new Float32Array(n);

    const idx = (ix: number, iy: number, iz: number): number => (iz * ny + iy) * nx + ix;
    for (let iz = 0; iz < nz; iz++) for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) {
      const i = idx(ix, iy, iz), o = i * 3;
      const fx = ix / (nx - 1), fy = iy / (ny - 1), fz = iz / (nz - 1);
      const x = X0 + (X1 - X0) * fx, y = Y0 + (Y1 - Y0) * fy, z = Z0 + (Z1 - Z0) * fz;
      this.restP[o] = this.pos[o] = x;
      this.restP[o + 1] = this.pos[o + 1] = y;
      this.restP[o + 2] = this.pos[o + 2] = z;
      // Inner ladder-frame core is stiffer than outer sheet metal so the cabin never flattens completely.
      const core = Math.abs(fx - 0.5) < 0.3 && fy < 0.45 && fz > 0.15 && fz < 0.85;
      this.pin[i] = core ? 0.55 : 0.08;
    }

    const add = (a: number, b: number, stiff: number): void => {
      const oa = a * 3, ob = b * 3;
      const d = Math.hypot(this.restP[ob] - this.restP[oa], this.restP[ob + 1] - this.restP[oa + 1], this.restP[ob + 2] - this.restP[oa + 2]);
      if (d < 1e-4) return;
      this.beams.push({ a, b, rest: d, orig: d, yieldLim: d * (0.045 * stiff), snapLim: d * (0.34 * stiff), broken: false });
    };
    // Structural edges + face diagonals + shear braces (~800 beams on High).
    for (let iz = 0; iz < nz; iz++) for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) {
      const a = idx(ix, iy, iz);
      if (ix + 1 < nx) add(a, idx(ix + 1, iy, iz), 1);
      if (iy + 1 < ny) add(a, idx(ix, iy + 1, iz), 1);
      if (iz + 1 < nz) add(a, idx(ix, iy, iz + 1), 1);
      if (ix + 1 < nx && iz + 1 < nz) { add(a, idx(ix + 1, iy, iz + 1), 1.15); add(idx(ix + 1, iy, iz), idx(ix, iy, iz + 1), 1.15); }
      if (iy + 1 < ny && iz + 1 < nz) add(a, idx(ix, iy + 1, iz + 1), 1.15);
      if (ix + 1 < nx && iy + 1 < ny) add(a, idx(ix + 1, iy + 1, iz), 1.15);
    }
  }

  get active(): boolean { return this.sleepT > 0; }
  get nodeCount(): number { return this.count; }
  get beamCount(): number { return this.beams.length; }

  /** Attach deformable meshes lazily on the first impact so clean trucks keep 0 extra vertex buffers. */
  private bind(parts: Record<string, Mesh>): void {
    if (this.initialized) return;
    this.initialized = true;
    for (const name of ['body', 'bonnet', 'doorL', 'doorR', 'tailgate']) {
      const m = parts[name];
      if (!m) continue;
      const raw = m.getVerticesData('position');
      if (!raw) continue;
      const rest = Float32Array.from(raw), live = Float32Array.from(raw);
      m.setVerticesData('position', live, true);
      this.skins.push({ mesh: m, rest, live });
    }
  }

  /** Sync new or grown server dents into cage impulses and check for panels tearing off. */
  sync(dents: readonly Dent[], parts: Record<string, Mesh>, onTear: (name: 'bonnet' | 'doorL' | 'doorR' | 'tailgate', e: number) => void): void {
    for (let i = 0; i < dents.length && i < 32; i++) {
      const d = dents[i], delta = d.e - this.seen[i];
      if (delta <= 0.5) continue;
      this.seen[i] = d.e;
      this.bind(parts);
      // Convert physics space (CG origin) to model space (ground origin).
      const mx = d.x, my = d.y - MODEL_Y, mz = d.z - MODEL_Z;
      const radius = clamp(0.65 + Math.sqrt(delta) * 0.05, 0.7, 1.55) * K;
      const power = clamp(Math.sqrt(delta) * 0.14, 0.25, 2.4);
      const { pos, vel, count } = this;
      for (let k = 0; k < count; k++) {
        const o = k * 3;
        const dist = Math.hypot(pos[o] - mx, pos[o + 1] - my, pos[o + 2] - mz);
        if (dist > radius) continue;
        const w = (1 - dist / radius);
        const fall = w * w * power;
        vel[o] -= d.nx * fall * 3.8;
        vel[o + 1] -= d.ny * fall * 3.8;
        vel[o + 2] -= d.nz * fall * 3.8;
      }
      // Track panel impact energy for tear-off.
      for (let p = 0; p < PANELS.length; p++) {
        if (this.torn[p]) continue;
        const q = PANELS[p];
        if (Math.hypot(mx - q.x, my - q.y, mz - q.z) < q.r) {
          this.panelEnergy[p] += delta;
          if (this.panelEnergy[p] >= q.snap) { this.torn[p] = 1; onTear(q.name, delta); }
        }
      }
      this.sleepT = 0.34;
      this.dirty = true;
    }
  }

  /** Advance active cage and bake displacements into vertex buffers. Zero work when asleep. */
  step(dt: number): void {
    if (this.sleepT <= 0) { this.lastMs = 0; return; }
    const t0 = performance.now();
    const h = Math.min(dt, 0.033);
    this.sleepT -= h;
    const { pos, vel, restP, pin, beams, count } = this;
    const damp = Math.exp(-9 * h);
    for (let i = 0; i < count; i++) {
      const o = i * 3;
      vel[o] *= damp; vel[o + 1] *= damp; vel[o + 2] *= damp;
      pos[o] += vel[o] * h; pos[o + 1] += vel[o + 1] * h; pos[o + 2] += vel[o + 2] * h;
      // Soft tether to chassis core + hard max deformation cap so mesh never inverts.
      const k = pin[i] * 0.25;
      if (k > 0) {
        pos[o] += (restP[o] - pos[o]) * k * h * 8;
        pos[o + 1] += (restP[o + 1] - pos[o + 1]) * k * h * 8;
        pos[o + 2] += (restP[o + 2] - pos[o + 2]) * k * h * 8;
      }
      const dx = pos[o] - restP[o], dy = pos[o + 1] - restP[o + 1], dz = pos[o + 2] - restP[o + 2];
      const maxD = 0.42 * K, d = Math.hypot(dx, dy, dz);
      if (d > maxD) { const s = maxD / d; pos[o] = restP[o] + dx * s; pos[o + 1] = restP[o + 1] + dy * s; pos[o + 2] = restP[o + 2] + dz * s; }
    }

    // 3 beam constraint passes with plastic yield & snapping.
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < beams.length; i++) {
        const b = beams[i];
        if (b.broken) continue;
        const oa = b.a * 3, ob = b.b * 3;
        const dx = pos[ob] - pos[oa], dy = pos[ob + 1] - pos[oa + 1], dz = pos[ob + 2] - pos[oa + 2];
        const dist = Math.hypot(dx, dy, dz) || 1e-5;
        const diff = dist - b.rest;
        if (Math.abs(dist - b.orig) > b.snapLim) { b.broken = true; continue; }
        if (Math.abs(diff) > b.yieldLim) b.rest += (diff - Math.sign(diff) * b.yieldLim) * 0.55;
        const corr = ((dist - b.rest) / dist) * 0.32;
        const wa = 1 - pin[b.a] * 0.7, wb = 1 - pin[b.b] * 0.7, ws = wa + wb || 1;
        const ca = corr * (wa / ws), cb = corr * (wb / ws);
        pos[oa] += dx * ca; pos[oa + 1] += dy * ca; pos[oa + 2] += dz * ca;
        pos[ob] -= dx * cb; pos[ob + 1] -= dy * cb; pos[ob + 2] -= dz * cb;
      }
    }

    if (this.dirty) this.bake();
    if (this.sleepT <= 0) { this.vel.fill(0); this.dirty = false; }
    this.lastMs = performance.now() - t0;
  }

  /** Trilinearly sample cage displacement onto every deformable mesh vertex. */
  private bake(): void {
    const { nx, ny, nz, pos, restP } = this;
    const invX = (nx - 1) / (X1 - X0), invY = (ny - 1) / (Y1 - Y0), invZ = (nz - 1) / (Z1 - Z0);
    const cell = (ix: number, iy: number, iz: number): number => ((iz * ny + iy) * nx + ix) * 3;
    for (let s = 0; s < this.skins.length; s++) {
      const sk = this.skins[s];
      if (!sk.mesh.isEnabled()) continue;
      const { rest, live } = sk, len = rest.length;
      for (let i = 0; i < len; i += 3) {
        const rx = rest[i], ry = rest[i + 1], rz = rest[i + 2];
        const gx = clamp((rx - X0) * invX, 0, nx - 1.001);
        const gy = clamp((ry - Y0) * invY, 0, ny - 1.001);
        const gz = clamp((rz - Z0) * invZ, 0, nz - 1.001);
        const ix = gx | 0, iy = gy | 0, iz = gz | 0;
        const tx = gx - ix, ty = gy - iy, tz = gz - iz;
        const w000 = (1 - tx) * (1 - ty) * (1 - tz), w100 = tx * (1 - ty) * (1 - tz);
        const w010 = (1 - tx) * ty * (1 - tz), w110 = tx * ty * (1 - tz);
        const w001 = (1 - tx) * (1 - ty) * tz, w101 = tx * (1 - ty) * tz;
        const w011 = (1 - tx) * ty * tz, w111 = tx * ty * tz;
        const c000 = cell(ix, iy, iz), c100 = cell(ix + 1, iy, iz), c010 = cell(ix, iy + 1, iz), c110 = cell(ix + 1, iy + 1, iz);
        const c001 = cell(ix, iy, iz + 1), c101 = cell(ix + 1, iy, iz + 1), c011 = cell(ix, iy + 1, iz + 1), c111 = cell(ix + 1, iy + 1, iz + 1);
        for (let a = 0; a < 3; a++) {
          const disp =
            (pos[c000 + a] - restP[c000 + a]) * w000 + (pos[c100 + a] - restP[c100 + a]) * w100 +
            (pos[c010 + a] - restP[c010 + a]) * w010 + (pos[c110 + a] - restP[c110 + a]) * w110 +
            (pos[c001 + a] - restP[c001 + a]) * w001 + (pos[c101 + a] - restP[c101 + a]) * w101 +
            (pos[c011 + a] - restP[c011 + a]) * w011 + (pos[c111 + a] - restP[c111 + a]) * w111;
          live[i + a] = rest[i + a] + disp;
        }
      }
      sk.mesh.updateVerticesData('position', live, false, false);
    }
  }
}

const spinQ = new Quaternion(), tmpV = new Vector3();
/** Pooled tumbling torn-off panels (doors, bonnet, tailgate). */
export class DebrisPanels {
  readonly list: TornPanel[] = [];
  spawn(src: Mesh, vx: number, vy: number, vz: number, energy: number): void {
    src.setEnabled(false);
    const clone = src.clone(`${src.name}-torn`, null, true);
    if (!clone) return;
    clone.setEnabled(true);
    clone.position.copyFrom(src.getAbsolutePosition());
    clone.rotationQuaternion = src.absoluteRotationQuaternion.clone();
    const kick = clamp(Math.sqrt(energy) * 0.28, 2.5, 9);
    this.list.push({
      mesh: clone,
      vx: vx + (Math.random() - 0.5) * kick, vy: vy + 2.2 + Math.random() * kick * 0.5, vz: vz + (Math.random() - 0.5) * kick,
      wx: (Math.random() - 0.5) * 6, wy: (Math.random() - 0.5) * 6, wz: (Math.random() - 0.5) * 6,
      life: 12,
    });
    if (this.list.length > 8) { const old = this.list.shift()!; old.mesh.dispose(); }
  }
  shift(dx: number, dz: number): void { for (const p of this.list) { p.mesh.position.x += dx; p.mesh.position.z += dz; } }
  update(dt: number, floorAt: (x: number, z: number) => number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      if ((p.life -= dt) <= 0) { p.mesh.dispose(); this.list.splice(i, 1); continue; }
      p.vy -= 14 * dt;
      p.mesh.position.x += p.vx * dt; p.mesh.position.y += p.vy * dt; p.mesh.position.z += p.vz * dt;
      const g = floorAt(p.mesh.position.x, p.mesh.position.z) + 0.14;
      if (p.mesh.position.y < g) {
        p.mesh.position.y = g;
        p.vy = Math.abs(p.vy) > 1.2 ? -p.vy * 0.32 : 0;
        p.vx *= 0.72; p.vz *= 0.72; p.wx *= 0.65; p.wy *= 0.65; p.wz *= 0.65;
      }
      if (Math.abs(p.wx) + Math.abs(p.wy) + Math.abs(p.wz) > 0.05) {
        Quaternion.RotationYawPitchRollToRef(p.wy * dt, p.wx * dt, p.wz * dt, spinQ);
        p.mesh.rotationQuaternion!.multiplyInPlace(spinQ);
      }
      tmpV.setAll(0);
    }
  }
  clear(): void { for (const p of this.list) p.mesh.dispose(); this.list.length = 0; }
}
