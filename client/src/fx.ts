// Pooled sprites, tracers, decals and the grapple line. Everything lives in a few dynamic meshes.
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Constants } from '@babylonjs/core/Engines/constants';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { newTrace, type Collider, type Mat } from '@shared/collide';
import type { Stage } from './stage';

/** Cells of atlas.png. */
export const Cell = { MUZZLE: 0, SMOKE: 3, DIRT: 5, STREAK: 10, GLOW: 11, HOLE: 12, DROP: 11 } as const;

/** A batch of textured quads in one draw call. */
export class Quads {
  readonly mesh: Mesh;
  readonly pos: Float32Array;
  readonly col: Float32Array;
  readonly uv: Float32Array;
  readonly cap: number;
  used = 0;
  private last = 0;
  constructor(stage: Stage, tex: Texture, name: string, cap: number, additive: boolean) {
    this.cap = cap;
    this.pos = new Float32Array(cap * 12);
    this.col = new Float32Array(cap * 16);
    this.uv = new Float32Array(cap * 8);
    const idx = new Uint16Array(cap * 6);
    for (let i = 0; i < cap; i++) idx.set([0, 1, 2, 0, 2, 3].map((k) => k + i * 4), i * 6);
    const v = new VertexData();
    v.positions = this.pos; v.colors = this.col; v.uvs = this.uv; v.indices = idx;
    this.mesh = new Mesh(name, stage.scene);
    v.applyToMesh(this.mesh, true);
    const m = new StandardMaterial(name, stage.scene);
    m.diffuseTexture = tex;
    m.useAlphaFromDiffuseTexture = true;
    m.emissiveColor = Color3.White();
    m.disableLighting = true;
    m.backFaceCulling = false;
    m.disableDepthWrite = true;
    m.fogEnabled = !additive;
    m.alphaMode = additive ? Constants.ALPHA_ADD : Constants.ALPHA_COMBINE;
    this.mesh.material = m;
    this.mesh.hasVertexAlpha = true;
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
  }
  /** Quad with centre c and half-axes a and b. */
  put(i: number, cx: number, cy: number, cz: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, cell: number, r: number, g: number, b: number, a: number): void {
    const p = this.pos, o = i * 12, c = this.col, k = i * 16, u = this.uv, q = i * 8;
    p[o] = cx - ax - bx; p[o + 1] = cy - ay - by; p[o + 2] = cz - az - bz;
    p[o + 3] = cx + ax - bx; p[o + 4] = cy + ay - by; p[o + 5] = cz + az - bz;
    p[o + 6] = cx + ax + bx; p[o + 7] = cy + ay + by; p[o + 8] = cz + az + bz;
    p[o + 9] = cx - ax + bx; p[o + 10] = cy - ay + by; p[o + 11] = cz - az + bz;
    for (let n = 0; n < 4; n++) { c[k + n * 4] = r; c[k + n * 4 + 1] = g; c[k + n * 4 + 2] = b; c[k + n * 4 + 3] = a; }
    const u0 = (cell & 3) / 4 + 0.004, v1 = 1 - (cell >> 2) / 4 - 0.004, u1 = u0 + 0.242, v0 = v1 - 0.242;
    u[q] = u0; u[q + 1] = v0; u[q + 2] = u1; u[q + 3] = v0; u[q + 4] = u1; u[q + 5] = v1; u[q + 6] = u0; u[q + 7] = v1;
  }
  /** Everything along by that much; unused quads stay collapsed. */
  move(dx: number, dz: number): void { for (let i = 0; i < this.pos.length; i += 3) { this.pos[i] += dx; this.pos[i + 2] += dz; } }
  /** Upload after a frame's worth of puts; quads no longer used collapse to nothing. */
  flush(): void {
    if (this.used === 0 && this.last === 0) { this.mesh.setEnabled(false); return; }
    if (this.last > this.used) this.pos.fill(0, this.used * 12, this.last * 12);
    this.last = this.used;
    this.mesh.setEnabled(true);
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.pos);
    this.mesh.updateVerticesData(VertexBuffer.ColorKind, this.col);
    this.mesh.updateVerticesData(VertexBuffer.UVKind, this.uv);
  }
}

const N = 900;
const DECALS = 200;
const F = () => new Float32Array(N);
const DUST: Record<Mat, [number, number, number]> = {
  sand: [0.82, 0.68, 0.48], mud: [0.72, 0.55, 0.38], plaster: [0.86, 0.78, 0.65], concrete: [0.68, 0.64, 0.58], wood: [0.5, 0.36, 0.24],
  metal: [0.5, 0.48, 0.45], canvas: [0.7, 0.6, 0.45], rubble: [0.62, 0.53, 0.42], dark: [0.25, 0.22, 0.2],
};

export class Effects {
  private readonly soft: Quads;
  private readonly glow: Quads;
  private readonly decals: Quads;
  private decalAt = 0;
  private decalsDirty = false;
  private n = 0;
  private readonly x = F(); private readonly y = F(); private readonly z = F();
  private readonly vx = F(); private readonly vy = F(); private readonly vz = F();
  private readonly size = F(); private readonly grow = F(); private readonly life = F(); private readonly full = F();
  private readonly r = F(); private readonly g = F(); private readonly b = F(); private readonly a = F();
  private readonly spin = F(); private readonly grav = F(); private readonly drag = F(); private readonly streak = F();
  private readonly cell = new Uint8Array(N); private readonly add = new Uint8Array(N);
  private readonly rope: Mesh;
  private readonly ropeV: Float32Array;
  private readonly ropeSegs = 14;
  private readonly stage: Stage;
  /** A fire or a lamp that stays: it borrows the light of the muzzle flash. */
  hearth: { x: number; y: number; z: number; power: number } | null = null;
  /** A light bigger than any lamp, for as long as it is set: it borrows the same one. */
  glare: { x: number; y: number; z: number; c: readonly [number, number, number]; power: number } | null = null;
  private flashT = 0;
  /** Low graphics: fewer particles. */
  low = false;

  constructor(stage: Stage) {
    this.stage = stage;
    const tex = new Texture(`${import.meta.env.BASE_URL}assets/fx/atlas.png`, stage.scene);
    tex.hasAlpha = true;
    this.soft = new Quads(stage, tex, 'dust', 640, false);
    this.glow = new Quads(stage, tex, 'glow', 620, true);
    this.decals = new Quads(stage, tex, 'decals', DECALS, false);
    this.decals.mesh.material!.zOffset = -2;
    this.decals.used = DECALS;
    this.decals.mesh.alphaIndex = 0;
    // Rope: a thin four-sided tube, rebuilt in place each frame. Room for 8 of them.
    const s = this.ropeSegs + 1, I: number[] = [];
    for (let k = 0; k < 8; k++) for (let i = 0; i < this.ropeSegs; i++) for (let e = 0; e < 3; e++) {
      const o = (k * s + i) * 3, f = (e + 1) % 3;
      I.push(o + e, o + 3 + e, o + f, o + f, o + 3 + e, o + 3 + f);
    }
    this.ropeV = new Float32Array(8 * s * 9);
    const v = new VertexData();
    v.positions = this.ropeV; v.indices = I;
    this.rope = new Mesh('rope', stage.scene);
    v.applyToMesh(this.rope, true);
    const m = new StandardMaterial('rope', stage.scene);
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.emissiveColor = new Color3(0.13, 0.11, 0.08);
    m.backFaceCulling = false;
    this.rope.material = m;
    this.rope.isPickable = false;
    this.rope.alwaysSelectAsActiveMesh = true;
  }
  private ropes = 0;

  /** The world's frame was moved. */
  move(dx: number, dz: number): void { for (let i = 0; i < this.n; i++) { this.x[i] += dx; this.z[i] += dz; } this.decals.move(dx, dz); this.decalsDirty = true; }
  /** Forget every particle and mark, for a new level. */
  clear(): void {
    this.n = 0;
    this.decals.pos.fill(0);
    this.decalAt = 0;
    this.decalsDirty = true;
  }

  spawn(cell: number, additive: boolean, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, grow: number, life: number,
    r: number, g: number, b: number, a: number, grav = 0, drag = 0, streak = 0): void {
    if (this.n >= (this.low ? N / 2 : N)) return;
    const i = this.n++;
    this.cell[i] = cell; this.add[i] = additive ? 1 : 0;
    this.x[i] = x; this.y[i] = y; this.z[i] = z; this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.size[i] = size; this.grow[i] = grow; this.life[i] = this.full[i] = life;
    this.r[i] = r; this.g[i] = g; this.b[i] = b; this.a[i] = a;
    this.spin[i] = Math.random() * 6.28; this.grav[i] = grav; this.drag[i] = drag; this.streak[i] = streak;
  }

  muzzle(x: number, y: number, z: number, dx: number, dy: number, dz: number, size: number, scale: number): void {
    const s = size * scale, j = () => (Math.random() - 0.5) * 0.6;
    // The flame points along the barrel as seen on screen, or up when looking straight down it.
    const m = this.stage.camera.getWorldMatrix().m, right = dx * m[0] + dy * m[1] + dz * m[2], up = dx * m[4] + dy * m[5] + dz * m[6], flat = Math.hypot(right, up), o = 0.04 + 0.05 * s * flat, lift = 0.09 * s * (1 - flat);
    this.spawn(Cell.MUZZLE + Math.floor(Math.random() * 3), true, x + dx * o + m[4] * lift, y + dy * o + m[5] * lift, z + dz * o + m[6] * lift, 0, 0, 0, 0.18 * s, 2, 0.05, 1, 0.85, 0.6, 1);
    this.spin[this.n - 1] = flat > 0.35 ? Math.atan2(-right, up) : j() * 0.8;
    this.spawn(Cell.GLOW, true, x, y, z, 0, 0, 0, 0.3 * s, 0, 0.05, 1, 0.6, 0.25, 0.5);
    for (let k = 0; k < 2; k++) this.spawn(Cell.SMOKE + k, false, x + dx * 0.1, y + dy * 0.1, z + dz * 0.1, dx * 2 + j(), dy * 2 + 0.5 + j(), dz * 2 + j(), 0.05 * s, 0.7, 0.4 + Math.random() * 0.25, 0.75, 0.7, 0.62, 0.2, -0.5, 3);
    this.stage.flash.position.set(x, y, z);
    this.flashT = 0.05;
  }

  impact(mat: Mat, x: number, y: number, z: number, nx: number, ny: number, nz: number, small = false): void {
    const [r, g, b] = DUST[mat], k = small ? 0.6 : 1, j = (m: number) => (Math.random() - 0.5) * m;
    const metal = mat === 'metal';
    for (let i = 0; i < (small ? 1 : 3); i++) this.spawn(Cell.SMOKE + (i & 1), false, x + nx * 0.05, y + ny * 0.05, z + nz * 0.05, nx * 1.6 + j(1), ny * 1.6 + 0.4 + j(1), nz * 1.6 + j(1), 0.07 * k, 0.9 * k, 0.5 + Math.random() * 0.4, r, g, b, metal ? 0.2 : 0.5, 0.6, 3.5);
    if (!metal && !small) this.spawn(Cell.DIRT + Math.floor(Math.random() * 3), false, x + nx * 0.06, y + ny * 0.06, z + nz * 0.06, nx * 2.4, ny * 2.4 + 0.8, nz * 2.4, 0.09, 1.1, 0.28, r * 0.8, g * 0.8, b * 0.8, 0.85, -4, 2);
    for (let i = 0; i < (metal ? 7 : small ? 1 : 3); i++) this.spawn(Cell.STREAK, true, x, y, z, nx * 5 + j(7), ny * 5 + j(7), nz * 5 + j(7), 0.012, 0, 0.14 + Math.random() * 0.2, 1, 0.72, 0.35, metal ? 1 : 0.6, -12, 1, 0.03);
    this.decal(x, y, z, nx, ny, nz, Cell.HOLE + (Math.random() > 0.5 ? 1 : 0), metal ? 0.045 : 0.075 * k + 0.015, r * 0.5, g * 0.5, b * 0.5);
  }
  /** Cloth-and-plate dust where a body is hit. Blood and fluid are in gore.ts. */
  bodyHit(x: number, y: number, z: number, dx: number, dy: number, dz: number, plate: boolean): void {
    const j = (m: number) => (Math.random() - 0.5) * m;
    for (let i = 0; i < 3; i++) this.spawn(Cell.SMOKE + (i & 1), false, x, y, z, -dx * 1.4 + j(1.4), 0.5 + j(1), -dz * 1.4 + j(1.4), 0.07, 0.9, 0.35 + Math.random() * 0.25, 0.75, 0.64, 0.48, 0.5, 0, 4);
    if (plate) for (let i = 0; i < 6; i++) this.spawn(Cell.STREAK, true, x, y, z, -dx * 4 + j(6), -dy * 4 + j(6) + 1, -dz * 4 + j(6), 0.012, 0, 0.12 + Math.random() * 0.15, 1, 0.75, 0.4, 1, -12, 1, 0.03);
  }
  puff(x: number, y: number, z: number, size: number, count: number, up = 0.6): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * 6.28, s = 0.6 + Math.random();
      this.spawn(Cell.SMOKE + (i & 1), false, x, y + 0.04, z, Math.cos(a) * s * size * 2, up * Math.random(), Math.sin(a) * s * size * 2, size * 0.5, size * 1.4, 0.5 + Math.random() * 0.5, 0.82, 0.69, 0.5, 0.32, 0.3, 3);
    }
  }
  private decal(x: number, y: number, z: number, nx: number, ny: number, nz: number, cell: number, s: number, r: number, g: number, b: number): void {
    // Two axes in the surface, spun at random.
    let ax = Math.abs(ny) > 0.9 ? 1 : nz, az = Math.abs(ny) > 0.9 ? 0 : -nx;
    const l = Math.hypot(ax, az) || 1; ax /= l; az /= l;
    const bx = ny * az, by = nz * ax - nx * az, bz = -ny * ax, t = Math.random() * 6.28, c = Math.cos(t) * s, q = Math.sin(t) * s;
    const o = 0.006;
    this.decals.put(this.decalAt, x + nx * o, y + ny * o, z + nz * o, ax * c + bx * q, by * q, az * c + bz * q, bx * c - ax * q, by * c, bz * c - az * q, cell, r, g, b, 1);
    this.decalAt = (this.decalAt + 1) % DECALS;
    this.decalsDirty = true;
  }

  /** Bright streak from (x,y,z) back along a direction. Call once per tracer each frame, before update(). */
  tracer(x: number, y: number, z: number, dx: number, dy: number, dz: number, length: number, width: number, alpha: number): void {
    this.streakQuad(this.glow, x, y, z, dx, dy, dz, length, width, Cell.STREAK, 1, 0.78, 0.45, alpha);
  }
  /** The magnet's pull: a cold streak. Call each frame. */
  tow(x: number, y: number, z: number, dx: number, dy: number, dz: number, length: number, width: number, alpha: number): void { this.streakQuad(this.glow, x, y, z, dx, dy, dz, length, width, Cell.STREAK, 0.35, 0.72, 1, alpha); }
  /** A handful of sparks where metal meets metal. */
  spark(x: number, y: number, z: number, n: number): void {
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, v = 0.8 + Math.random() * 2.2; this.spawn(Cell.STREAK, true, x, y, z, Math.sin(a) * v, 0.5 + Math.random() * 2, Math.cos(a) * v, 0.006, 0, 0.12 + Math.random() * 0.18, 1, 0.75, 0.4, 0.9, -9, 0.5, 0.03); }
  }
  private streakQuad(q: Quads, x: number, y: number, z: number, dx: number, dy: number, dz: number, length: number, width: number, cell: number, r: number, g: number, b: number, alpha: number): void {
    const cam = this.stage.camera.position;
    if (q.used >= q.cap) return;
    const mx = x - dx * length * 0.5, my = y - dy * length * 0.5, mz = z - dz * length * 0.5;
    let sx = dy * (cam.z - mz) - dz * (cam.y - my), sy = dz * (cam.x - mx) - dx * (cam.z - mz), sz = dx * (cam.y - my) - dy * (cam.x - mx);
    const l = Math.hypot(sx, sy, sz) || 1; sx *= width / l; sy *= width / l; sz *= width / l;
    q.put(q.used++, mx, my, mz, sx, sy, sz, dx * length * 0.5, dy * length * 0.5, dz * length * 0.5, cell, r, g, b, alpha);
  }

  private readonly beamAt = newTrace();
  /** A laser's thin beam and dot, or a light's cone and pool, from (x,y,z) along a direction. Part of the glow batch, so it costs no draw call. */
  beam(col: Collider, x: number, y: number, z: number, dx: number, dy: number, dz: number, laser: boolean, near: boolean): void {
    const tr = this.beamAt, R = laser ? 60 : 22, q = this.glow, cam = this.stage.camera.position;
    col.sweep(x, y, z, dx * R, dy * R, dz * R, 0, 0, tr);
    const d = R * tr.t;
    if (laser) this.streakQuad(q, x + dx * d, y + dy * d, z + dz * d, dx, dy, dz, d, near ? 0.0016 : 0.004, Cell.GLOW, 1, 0.12, 0.05, near ? 0.35 : 0.5);
    else for (let k = 1; k <= 3; k++) { const l = Math.min(d, k * 1.5); this.streakQuad(q, x + dx * l, y + dy * l, z + dz * l, dx, dy, dz, l, 0.05 + l * 0.11, Cell.GLOW, 1, 0.93, 0.75, near ? 0.03 : 0.09); }
    if (tr.brush < 0 || q.used >= q.cap) return;
    // The mark lies in the surface it falls on; dots keep a readable size far away.
    const { nx, ny, nz } = tr, px = x + dx * d + nx * 0.02, py = y + dy * d + ny * 0.02, pz = z + dz * d + nz * 0.02, far = Math.hypot(px - cam.x, py - cam.y, pz - cam.z);
    let ax = Math.abs(ny) > 0.9 ? 1 : nz, az = Math.abs(ny) > 0.9 ? 0 : -nx;
    const l = Math.hypot(ax, az) || 1, s = laser ? 0.02 + far * 0.0022 : 0.25 + d * 0.16;
    ax /= l; az /= l;
    const a = laser ? 1 : 0.42 * (1 - d / R) + 0.06;
    q.put(q.used++, px, py, pz, ax * s, 0, az * s, ny * az * s, (nz * ax - nx * az) * s, -ny * ax * s, Cell.GLOW, 1, laser ? 0.15 : 0.9, laser ? 0.08 : 0.7, a);
    if (laser && q.used < q.cap) q.put(q.used++, px, py, pz, ax * s * 0.4, 0, az * s * 0.4, ny * az * s * 0.4, (nz * ax - nx * az) * s * 0.4, -ny * ax * s * 0.4, Cell.GLOW, 1, 0.7, 0.6, 1);
  }

  /** One headlamp: a bright glass, a faint cone in the dust and patches of light on the road ahead. Part of the glow batch; `floor` tells how high the ground is. */
  headlamp(x: number, y: number, z: number, dx: number, dy: number, dz: number, k: number, floor: (x: number, y: number, z: number) => number, simple: boolean): void {
    const q = this.glow, l = Math.hypot(dx, dz) || 1, fx = dx / l, fz = dz / l;
    // The glass, turned to the eye, seen from in front only.
    const e = this.stage.camera.position, ex = e.x - x, ey = e.y - y, ez = e.z - z, el = Math.hypot(ex, ey, ez) || 1, eh = Math.hypot(ex, ez) || 1, see = (ex * dx + ey * dy + ez * dz) / el;
    if (see > 0 && q.used + 1 < q.cap) for (const [s, a] of simple ? [[0.34, 1]] : [[0.2, 1], [0.85, 0.35]]) {
      const ax = (ez / eh) * s, az = (-ex / eh) * s;
      q.put(q.used++, x + dx * 0.16 + (ex / el) * 0.2, y + dy * 0.16 + (ey / el) * 0.2, z + dz * 0.16 + (ez / el) * 0.2, ax, 0, az, (-ey * ex / (el * eh)) * s, (eh / el) * s, (-ey * ez / (el * eh)) * s, Cell.GLOW, 1, 0.95, 0.8, Math.min(1, see * 1.6) * a * k);
    }
    if (!simple) for (let i = 1; i <= 2; i++) { const r = i * 5; this.streakQuad(q, x + dx * r, y + dy * r, z + dz * r, dx, dy, dz, r, 0.2 + r * 0.12, Cell.GLOW, 1, 0.92, 0.74, 0.05 * k); }
    for (let i = 0; i < (simple ? 1 : 3) && q.used < q.cap; i++) {
      const r = simple ? 13 : 7 + i * 6.5, w = simple ? 4.5 : 2.6 + i * 1.5, long = simple ? 11 : 6 + i * 3.5, px = x + fx * r, pz = z + fz * r, py = floor(px, y + 1.5, pz);
      if (!(Math.abs(py - y) < 4)) continue;
      const rise = Math.max(-0.5, Math.min(0.5, (floor(px + fx * 2, y + 2, pz + fz * 2) - py) / 2)) || 0;
      q.put(q.used++, px, py + 0.06, pz, fz * w, 0, -fx * w, fx * long, rise * long, fz * long, Cell.GLOW, 1, 0.9, 0.7, (simple ? 0.26 : 0.24 - i * 0.04) * k);
    }
  }

  /** Air rushing past at speed: thin pale streaks around the view, along the direction of travel. */
  rush(vx: number, vy: number, vz: number, amount: number): void {
    const c = this.stage.camera.position, v = Math.hypot(vx, vy, vz) || 1, dx = vx / v, dy = vy / v, dz = vz / v;
    for (let k = amount * 3; k > 0; k--) {
      if (Math.random() > k) continue;
      // A ring around the flight path, so the middle of the view stays clear.
      const a = Math.random() * 6.28, r = 1.6 + Math.random() * 2.6, px = Math.cos(a) * r, py = Math.sin(a) * r, l = Math.hypot(dx, dz) || 1, sx = dz / l, sz = -dx / l;
      const x = c.x + dx * (7 + Math.random() * 9) + sx * px, y = c.y + dy * 9 + py, z = c.z + dz * (7 + Math.random() * 9) + sz * px;
      this.spawn(Cell.STREAK, true, x, y, z, -dx, -dy, -dz, 0.011, 0, 0.16, 1, 0.94, 0.84, 0.4 * amount, 0, 0, 1.6 + amount * 2.4);
    }
  }

  /** A grapple line with a little slack. `taut` 0..1. Call each frame, before update(). */
  line(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, taut: number): void {
    if (this.ropes >= 8) return;
    const s = this.ropeSegs, v = this.ropeV, base = this.ropes++ * (s + 1) * 9, len = Math.hypot(x1 - x0, y1 - y0, z1 - z0), t = performance.now() / 1000, eye = this.stage.camera.position;
    for (let i = 0; i <= s; i++) {
      const u = i / s, e = Math.sin(u * Math.PI), sag = e * len * 0.05 * (1 - taut), w = e * (1 - taut) * 0.12 * Math.sin(u * 22 - t * 40);
      const x = x0 + (x1 - x0) * u + w, y = y0 + (y1 - y0) * u - sag, z = z0 + (z1 - z0) * u + w * 0.6;
      // Thin at the hand, and still a line far away.
      const r = Math.min(0.02, 0.003 + Math.hypot(x - eye.x, y - eye.y, z - eye.z) * 0.0011);
      const o = base + i * 9;
      v[o] = x + r; v[o + 1] = y; v[o + 2] = z; v[o + 3] = x - r * 0.5; v[o + 4] = y + r; v[o + 5] = z + r * 0.5; v[o + 6] = x - r * 0.5; v[o + 7] = y - r * 0.6; v[o + 8] = z - r;
    }
  }

  /** A steel cable with `loose` metres too many: it hangs by them and lies on the ground where it reaches it. `shiver`: metres it trembles sideways. */
  cable(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, loose: number, shiver: number, floor: (x: number, z: number) => number): void {
    if (this.ropes >= 8) return;
    const s = this.ropeSegs, v = this.ropeV, base = this.ropes++ * (s + 1) * 9, dx = x1 - x0, dz = z1 - z0, flat = Math.hypot(dx, dz) || 1, len = Math.hypot(flat, y1 - y0), eye = this.stage.camera.position;
    const sag = Math.sqrt(0.375 * len * (loose + len * 0.002)), sx = dz / flat, sz = -dx / flat;
    for (let i = 0; i <= s; i++) {
      const u = i / s, e = 4 * u * (1 - u), hang = y0 + (y1 - y0) * u - e * sag, at = floor(x0 + dx * u, z0 + dz * u), low = Number.isFinite(at) ? at + 0.035 : hang;
      // What does not hang lies in a lazy curve.
      const lies = hang < low ? Math.min(0.7, (low - hang) * 0.5) : 0, w = lies * Math.sin(u * 9) + shiver * Math.sin(u * 19);
      const x = x0 + dx * u + sx * w, y = Math.max(hang, low), z = z0 + dz * u + sz * w, r = Math.min(0.045, 0.014 + Math.hypot(x - eye.x, y - eye.y, z - eye.z) * 0.0012), o = base + i * 9;
      v[o] = x + r; v[o + 1] = y; v[o + 2] = z; v[o + 3] = x - r * 0.5; v[o + 4] = y + r; v[o + 5] = z + r * 0.5; v[o + 6] = x - r * 0.5; v[o + 7] = y - r * 0.6; v[o + 8] = z - r;
    }
  }

  update(dt: number): void {
    const cam = this.stage.camera, m = cam.getWorldMatrix().m;
    const rx = m[0], ry = m[1], rz = m[2], ux = m[4], uy = m[5], uz = m[6];
    this.soft.used = 0;
    for (let i = this.n - 1; i >= 0; i--) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.kill(i); continue; }
      const d = Math.max(0, 1 - this.drag[i] * dt);
      this.vx[i] *= d; this.vz[i] *= d; this.vy[i] = this.vy[i] * d + this.grav[i] * dt;
      this.x[i] += this.vx[i] * dt; this.y[i] += this.vy[i] * dt; this.z[i] += this.vz[i] * dt;
      this.size[i] += this.grow[i] * dt;
      const q = this.add[i] ? this.glow : this.soft;
      if (q.used >= q.cap) continue;
      const u = this.life[i] / this.full[i], a = this.a[i] * (this.add[i] ? u : Math.min(1, u * 1.6)), s = this.size[i];
      if (this.streak[i] > 0) {
        const v = Math.hypot(this.vx[i], this.vy[i], this.vz[i]) || 1;
        this.streakQuad(q, this.x[i], this.y[i], this.z[i], this.vx[i] / v, this.vy[i] / v, this.vz[i] / v, Math.max(s * 2, v * this.streak[i]), s, this.cell[i], this.r[i], this.g[i], this.b[i], a);
        continue;
      }
      const c = Math.cos(this.spin[i]) * s, n = Math.sin(this.spin[i]) * s;
      q.put(q.used++, this.x[i], this.y[i], this.z[i], rx * c + ux * n, ry * c + uy * n, rz * c + uz * n, ux * c - rx * n, uy * c - ry * n, uz * c - rz * n, this.cell[i], this.r[i], this.g[i], this.b[i], a);
    }
    this.soft.flush();
    this.glow.flush();
    this.glow.used = 0;
    if (this.decalsDirty) { this.decals.flush(); this.decalsDirty = false; }
    this.rope.setEnabled(this.ropes > 0);
    if (this.ropes > 0) {
      this.ropeV.fill(0, this.ropes * (this.ropeSegs + 1) * 9);
      this.rope.updateVerticesData(VertexBuffer.PositionKind, this.ropeV);
    }
    this.ropes = 0;
    this.flashT -= dt;
    const { flash } = this.stage, h = this.hearth;
    flash.intensity = Math.max(0, this.flashT) * 11; flash.range = 6;
    const g = this.glare;
    if (g) { flash.position.set(g.x, g.y, g.z); flash.intensity = Math.min(1.4, g.power * 0.5); flash.range = 14 + g.power * 6; flash.diffuse.set(g.c[0], g.c[1], g.c[2]); return; }
    flash.diffuse.set(1, 0.75, 0.4);
    if (h && this.flashT <= 0) { flash.position.set(h.x, h.y, h.z); flash.intensity = h.power * 1.1; flash.range = 8; }
  }
  private kill(i: number): void {
    const l = --this.n;
    if (i === l) return;
    for (const a of this.floats) a[i] = a[l];
    this.cell[i] = this.cell[l]; this.add[i] = this.add[l];
  }
  private readonly floats = [this.x, this.y, this.z, this.vx, this.vy, this.vz, this.size, this.grow, this.life, this.full, this.r, this.g, this.b, this.a, this.spin, this.grav, this.drag, this.streak];
}
