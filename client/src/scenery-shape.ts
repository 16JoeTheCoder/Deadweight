// Turns shapes into triangles for the scenery material: boxes that know their own edges, turned and pressed shapes, cloth, cable and rock.
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { L, SPAN } from './scenery-material';

export type RGB = readonly [number, number, number];
export type P3 = readonly [number, number, number];
export const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
export const dim = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];

/** Seeded and small; pictures only, the rules have their own. */
export class Dice {
  private s: number;
  constructor(seed: number) { this.s = (seed ^ 0x9e3779b9) >>> 0 || 1; this.f(); }
  f(): number { let t = (this.s = (this.s + 0x6d2b79f5) >>> 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  in(a: number, b: number): number { return a + (b - a) * this.f(); }
  int(a: number, b: number): number { return a + Math.floor(this.f() * (b - a + 1)); }
  chance(p: number): boolean { return this.f() < p; }
  pick<T>(l: readonly T[]): T { return l[Math.floor(this.f() * l.length)]; }
}
export const seedOf = (x: number, z: number, k = 0): number => (Math.imul(Math.round(x * 20), 73856093) ^ Math.imul(Math.round(z * 20), 19349663) ^ Math.imul(k + 1, 83492791)) >>> 0;

/** Distance that means "no edge here". */
const NONE = 100;

export class Shape {
  private P = new Float32Array(3 * 4096); private N = new Float32Array(3 * 4096); private T = new Float32Array(2 * 4096); private E = new Float32Array(4 * 4096);
  private C = new Uint8Array(4 * 4096); private S = new Uint8Array(4 * 4096); private I = new Uint32Array(3 * 8192);
  count = 0; private ni = 0;
  /** Where the next shape goes: three axes and a place, and whether it is seen in a mirror. */
  private m = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]; private flip = false;
  private readonly stack: { m: number[]; flip: boolean }[] = [];
  private r = 255; private g = 255; private b = 255; private a = 255;
  private la = 0; private lb = 0; private blend = 0; private kind = 0; private span = 1; layer = 0;
  /** Moves the pattern, so that two crates do not carry the same board. */
  ou = 0; ov = 0;

  paint(c: RGB, layer: number = L.concrete, o: { kind?: number; under?: number; blend?: number; a?: number; span?: number } = {}): this {
    this.r = Math.max(0, Math.min(255, c[0] * 255)); this.g = Math.max(0, Math.min(255, c[1] * 255)); this.b = Math.max(0, Math.min(255, c[2] * 255)); this.a = (o.a ?? 1) * 255;
    this.layer = this.la = layer; this.lb = o.under ?? layer; this.blend = Math.max(0, Math.min(1, o.blend ?? 0)) * 255; this.kind = o.kind ?? 0; this.span = 1 / (o.span ?? SPAN[layer]);
    return this;
  }
  /** Corners made since `from` take this share of haze (far things only). */
  share(from: number, k: number): void { for (let i = from; i < this.count; i++) this.E[i * 4] = k; }
  /** Only the alpha: sway of a leaf, dirt on a wall. */
  a_(k: number): this { this.a = k * 255; return this; }
  /** Moves the frame until `pop`: a place, then turned about y, tipped about x, rolled about z. */
  push(x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0, mirror = false): this {
    const m = this.m; this.stack.push({ m, flip: this.flip });
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
    const X = [cy, 0, -sy], Z = [sy * cp, -sp, cy * cp], Y = [sy * sp, cp, cy * sp], s = mirror ? -1 : 1;
    const ax = [(X[0] * cr + Y[0] * sr) * s, (X[1] * cr + Y[1] * sr) * s, (X[2] * cr + Y[2] * sr) * s, Y[0] * cr - X[0] * sr, Y[1] * cr - X[1] * sr, Y[2] * cr - X[2] * sr, ...Z], w = new Array<number>(12);
    for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) w[i * 3 + k] = ax[i * 3] * m[k] + ax[i * 3 + 1] * m[3 + k] + ax[i * 3 + 2] * m[6 + k];
    for (let k = 0; k < 3; k++) w[9 + k] = x * m[k] + y * m[3 + k] + z * m[6 + k] + m[9 + k];
    this.m = w; this.flip = this.flip !== mirror;
    return this;
  }
  /** A frame given by its axes, as a brush has them. */
  pushAxes(x: number, y: number, z: number, a: ArrayLike<number>): this { this.stack.push({ m: this.m, flip: this.flip }); this.m = [a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], a[8], x, y, z]; this.flip = false; return this; }
  pop(): this { const s = this.stack.pop()!; this.m = s.m; this.flip = s.flip; return this; }
  /** Where a point of the frame is in the world. */
  world(x: number, y: number, z: number): P3 { const m = this.m; return [x * m[0] + y * m[3] + z * m[6] + m[9], x * m[1] + y * m[4] + z * m[7] + m[10], x * m[2] + y * m[5] + z * m[8] + m[11]]; }

  private room(nv: number, ni: number): void {
    if (this.count + nv > this.P.length / 3) {
      const n = Math.max(this.P.length / 3 * 2, this.count + nv), f = (a: Float32Array, k: number) => { const b = new Float32Array(n * k); b.set(a.subarray(0, this.count * k)); return b; }, u = (a: Uint8Array) => { const b = new Uint8Array(n * 4); b.set(a.subarray(0, this.count * 4)); return b; };
      this.P = f(this.P, 3); this.N = f(this.N, 3); this.T = f(this.T, 2); this.E = f(this.E, 4); this.C = u(this.C); this.S = u(this.S);
    }
    if (this.ni + ni > this.I.length) { const b = new Uint32Array(Math.max(this.I.length * 2, this.ni + ni)); b.set(this.I.subarray(0, this.ni)); this.I = b; }
  }
  /** One corner; `u` and `v` in metres of pattern. */
  v(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, e0 = NONE, e1 = NONE, e2 = NONE, e3 = NONE): number {
    if (this.count >= this.P.length / 3) this.room(1, 0);
    const i = this.count++, m = this.m, p = i * 3, q = i * 4;
    this.P[p] = x * m[0] + y * m[3] + z * m[6] + m[9]; this.P[p + 1] = x * m[1] + y * m[4] + z * m[7] + m[10]; this.P[p + 2] = x * m[2] + y * m[5] + z * m[8] + m[11];
    this.N[p] = nx * m[0] + ny * m[3] + nz * m[6]; this.N[p + 1] = nx * m[1] + ny * m[4] + nz * m[7]; this.N[p + 2] = nx * m[2] + ny * m[5] + nz * m[8];
    this.T[i * 2] = (u + this.ou) * this.span; this.T[i * 2 + 1] = (v + this.ov) * this.span;
    this.E[q] = e0; this.E[q + 1] = e1; this.E[q + 2] = e2; this.E[q + 3] = e3;
    this.C[q] = this.r; this.C[q + 1] = this.g; this.C[q + 2] = this.b; this.C[q + 3] = this.a;
    this.S[q] = this.la; this.S[q + 1] = this.lb; this.S[q + 2] = this.kind; this.S[q + 3] = this.blend;
    return i;
  }
  /** Three corners, counter-clockwise when looked at from outside (right-handed). */
  tri(a: number, b: number, c: number, both = false): void {
    if (this.ni + 6 > this.I.length) this.room(0, 6);
    const I = this.I;
    const p = this.flip ? b : c, q = this.flip ? c : b;
    I[this.ni++] = a; I[this.ni++] = p; I[this.ni++] = q;
    if (both) { I[this.ni++] = a; I[this.ni++] = q; I[this.ni++] = p; }
  }
  quadI(a: number, b: number, c: number, d: number, both = false): void { this.tri(a, b, c, both); this.tri(a, c, d, both); }

  /** Flat four-cornered face a, b, c, d, counter-clockwise from outside; pattern runs along a-b. */
  face(a: P3, b: P3, c: P3, d: P3, edges = false, both = false): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const U = Math.hypot(ux, uy, uz), V = Math.hypot(vx, vy, vz), e = edges ? 0 : NONE;
    // Upright faces take their height from the frame, so patterns stand upright and meet.
    const i = this.v(a[0], a[1], a[2], nx, ny, nz, 0, 0, e, e + U, e, e + V), j = this.v(b[0], b[1], b[2], nx, ny, nz, U, 0, e + U, e, e, e + V);
    const k = this.v(c[0], c[1], c[2], nx, ny, nz, U, -V, e + U, e, e + V, e), o = this.v(d[0], d[1], d[2], nx, ny, nz, 0, -V, e, e + U, e + V, e);
    this.quadI(i, j, k, o, both);
  }
  /**
   * A box standing on y. `skip` leaves faces out: 1 +x, 2 -x, 4 top, 8 bottom, 16 +z, 32 -z. Boards run the long way.
   * Edges are marked when the box is big enough to show them.
   */
  box(x: number, y: number, z: number, w: number, h: number, d: number, skip = 0): this {
    this.ou += 0.37; this.ov += 0.23;
    const X = w / 2, Z = d / 2, e = Math.min(w, h, d) > 0.03, board = this.la === L.planks, tall = board && h > w && h > d;
    const f = (a: P3, b: P3, c: P3, dd: P3, U: number, V: number, nx: number, ny: number, nz: number, turn: boolean) => {
      const n = e ? 0 : NONE;
      const q = (p: P3, u: number, v: number) => this.v(p[0], p[1], p[2], nx, ny, nz, turn ? v : u, turn ? u : -v, n + u, n + U - u, n + v, n + V - v);
      this.quadI(q(a, 0, 0), q(b, U, 0), q(c, U, V), q(dd, 0, V));
    };
    const t = y + h, x0 = x - X, x1 = x + X, z0 = z - Z, z1 = z + Z;
    if (!(skip & 1)) f([x1, y, z1], [x1, y, z0], [x1, t, z0], [x1, t, z1], d, h, 1, 0, 0, tall);
    if (!(skip & 2)) f([x0, y, z0], [x0, y, z1], [x0, t, z1], [x0, t, z0], d, h, -1, 0, 0, tall);
    if (!(skip & 4)) f([x0, t, z1], [x1, t, z1], [x1, t, z0], [x0, t, z0], w, d, 0, 1, 0, board && d > w);
    if (!(skip & 8)) f([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], w, d, 0, -1, 0, board && d > w);
    if (!(skip & 16)) f([x0, y, z1], [x1, y, z1], [x1, t, z1], [x0, t, z1], w, h, 0, 0, 1, tall);
    if (!(skip & 32)) f([x1, y, z0], [x0, y, z0], [x0, t, z0], [x1, t, z0], w, h, 0, 0, -1, tall);
    return this;
  }
  /** A turned shape around y: points of (radius, height) from bottom to top; a point given twice makes a sharp ring. */
  lathe(x: number, y: number, z: number, line: readonly (readonly [number, number])[], seg = 12, squash = 1): this {
    this.ou += 0.41;
    const rows: number[][] = [];
    let run = 0;
    for (let i = 0; i < line.length; i++) {
      const [r, h] = line[i], p = line[Math.max(0, i - 1)], n = line[Math.min(line.length - 1, i + 1)], hard0 = i > 0 && p[0] === r && p[1] === h, hard1 = n[0] === r && n[1] === h && i < line.length - 1;
      const a = hard0 ? line[i] : p, b = hard1 ? line[i] : n; let nr = b[1] - a[1], nh = a[0] - b[0]; const l = Math.hypot(nr, nh) || 1; nr /= l; nh /= l;
      if (i) run += Math.hypot(r - p[0], h - p[1]);
      const ring: number[] = [];
      for (let s = 0; s <= seg; s++) { const t = (s / seg) * Math.PI * 2, c = Math.cos(t), q = Math.sin(t); ring.push(this.v(x + c * r, y + h, z + q * r * squash, c * nr, nh, q * nr, (s / seg) * Math.PI * 2 * Math.max(0.25, line[Math.floor(line.length / 2)][0]), -run)); }
      rows.push(ring);
    }
    for (let i = 1; i < rows.length; i++) { if (line[i][0] === line[i - 1][0] && line[i][1] === line[i - 1][1]) continue; for (let s = 0; s < seg; s++) this.quadI(rows[i - 1][s + 1], rows[i - 1][s], rows[i][s], rows[i][s + 1]); }
    return this;
  }
  cyl(x: number, y: number, z: number, r: number, h: number, seg = 10, cap = true): this { return this.lathe(x, y, z, cap ? [[0, 0], [r, 0], [r, 0], [r, h], [r, h], [0, h]] : [[r, 0], [r, h]], seg); }
  /** A rod from one point to another. */
  rod(a: P3, b: P3, r: number, seg = 5): this {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = Math.hypot(dx, dy, dz) || 1, ux = dx / l, uy = dy / l, uz = dz / l;
    let px = Math.abs(uy) > 0.9 ? 1 : 0, py = Math.abs(uy) > 0.9 ? 0 : 1, pz = 0; const k = px * ux + py * uy; px -= k * ux; py -= k * uy; pz -= k * uz; const q = Math.hypot(px, py, pz); px /= q; py /= q; pz /= q;
    const sx = uy * pz - uz * py, sy = uz * px - ux * pz, sz = ux * py - uy * px, A: number[] = [], B: number[] = [];
    for (let s = 0; s <= seg; s++) { const t = (s / seg) * Math.PI * 2, c = Math.cos(t), i = Math.sin(t), nx = px * c + sx * i, ny = py * c + sy * i, nz = pz * c + sz * i; A.push(this.v(a[0] + nx * r, a[1] + ny * r, a[2] + nz * r, nx, ny, nz, 0, t * r)); B.push(this.v(b[0] + nx * r, b[1] + ny * r, b[2] + nz * r, nx, ny, nz, l, t * r)); }
    for (let s = 0; s < seg; s++) this.quadI(A[s], A[s + 1], B[s + 1], B[s]);
    return this;
  }
  /** A hanging line. */
  cable(a: P3, b: P3, sag: number, r = 0.018, n = 8): this {
    let p = a;
    for (let i = 1; i <= n; i++) { const t = i / n, q: P3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t]; this.rod(p, q, r, 3); p = q; }
    return this;
  }
  /**
   * An outline pressed out along x, `w` wide around x = 0. Points are (z, y), counter-clockwise with z to the right, convex unless `ends` is off.
   * `inset` narrows the outline's upper points, for cabins that lean in.
   */
  press(line: readonly (readonly [number, number])[], w: number, ends = true, lean: (y: number) => number = () => 0): this {
    const n = line.length, X = w / 2;
    for (let i = 0; i < n; i++) {
      const [z0, y0] = line[i], [z1, y1] = line[(i + 1) % n], a = X - lean(y0), b = X - lean(y1);
      this.face([-a, y0, z0], [a, y0, z0], [b, y1, z1], [-b, y1, z1], true);
    }
    if (ends) for (const s of [1, -1]) {
      const ids = line.map(([z, y]) => this.v(s * (X - lean(y)), y, z, s, 0, 0, z, -y));
      for (let i = 1; i < n - 1; i++) if (s > 0) this.tri(ids[0], ids[i + 1], ids[i]); else this.tri(ids[0], ids[i], ids[i + 1]);
    }
    return this;
  }
  /** Cloth or a leaf over a grid; seen from both sides. `sway` says how much each point moves in the wind. */
  cloth(nu: number, nv: number, f: (u: number, v: number) => P3, U: number, V: number, sway?: (u: number, v: number) => number): this {
    this.ou += 0.31;
    const p: P3[] = [], w = nu + 1, base = this.count, a = this.a;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) p.push(f(i / nu, j / nv));
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const l = p[j * w + Math.max(0, i - 1)], r = p[j * w + Math.min(nu, i + 1)], d = p[Math.max(0, j - 1) * w + i], u = p[Math.min(nv, j + 1) * w + i];
      const ax = r[0] - l[0], ay = r[1] - l[1], az = r[2] - l[2], bx = u[0] - d[0], by = u[1] - d[1], bz = u[2] - d[2];
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, k = Math.hypot(nx, ny, nz) || 1, q = p[j * w + i];
      if (sway) this.a = sway(i / nu, j / nv) * 255;
      this.v(q[0], q[1], q[2], nx / k, ny / k, nz / k, (i / nu) * U, (j / nv) * V);
    }
    this.a = a;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const o = base + j * w + i; this.quadI(o, o + 1, o + w + 1, o + w, true); }
    return this;
  }
  /**
   * A lump: a box standing on y with its corners rounded and its faces pushed about by `push`, which gets a point of the world and says how far out it goes.
   * One skin without seams, so the light runs over it; `facet` turns it towards flat, broken planes.
   */
  lump(x: number, y: number, z: number, w: number, h: number, d: number, cell: number, round: number, push: (x: number, y: number, z: number) => number, bottom = false, facet = 0): this {
    const half = [w / 2, h / 2, d / 2], n = half.map((e) => Math.max(1, Math.min(28, Math.round((e * 2) / cell)))), cy = y + h / 2, ids = new Map<number, number>(), pos: number[] = [];
    const nv = 2 * ((n[0] + 1) * (n[1] + 1) + (n[1] + 1) * (n[2] + 1) + (n[0] + 1) * (n[2] + 1)), acc = new Float32Array(nv * 3);
    // Corners are shared through their place on the grid; each face still needs its own pattern, so a corner is kept once per side it is seen from.
    const point = (i: number, j: number, k: number): number => {
      const key = i + 64 * (j + 64 * k); let o = ids.get(key); if (o !== undefined) return o;
      const p = [(i / n[0]) * 2 - 1, (j / n[1]) * 2 - 1, (k / n[2]) * 2 - 1].map((s, a) => s * half[a]), rr = Math.min(round, half[0], half[1], half[2]);
      const c = p.map((s, a) => Math.max(-half[a] + rr, Math.min(half[a] - rr, s))); let nx = p[0] - c[0], ny = p[1] - c[1], nz = p[2] - c[2], l = Math.hypot(nx, ny, nz);
      if (l < 1e-6) { nx = i === 0 ? -1 : i === n[0] ? 1 : 0; ny = j === 0 ? -1 : j === n[1] ? 1 : 0; nz = k === 0 ? -1 : k === n[2] ? 1 : 0; l = Math.hypot(nx, ny, nz) || 1; }
      nx /= l; ny /= l; nz /= l;
      const q = [c[0] + nx * rr, c[1] + ny * rr, c[2] + nz * rr], g = this.world(x + q[0], cy + q[1], z + q[2]), e = push(g[0], g[1], g[2]);
      o = pos.length / 3; ids.set(key, o); pos.push(x + q[0] + nx * e, cy + q[1] + (j === 0 && !bottom ? 0 : ny * e), z + q[2] + nz * e); return o;
    };
    const faces: [number, number, number, number, number][] = [];
    for (let a = 0; a < 3; a++) for (const s of [1, -1]) {
      if (a === 1 && s < 0 && !bottom) continue;
      const u = (a + 1) % 3, v = (a + 2) % 3, at = [0, 0, 0]; at[a] = s > 0 ? n[a] : 0;
      for (let j = 0; j < n[v]; j++) for (let i = 0; i < n[u]; i++) {
        const c = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([p, q]) => { at[u] = i + p; at[v] = j + q; return point(at[0], at[1], at[2]); });
        faces.push(s > 0 ? [c[0], c[1], c[2], c[3], a] : [c[0], c[3], c[2], c[1], a]);
      }
    }
    for (const [p, q, r, s] of faces) for (const [i, j, k] of [[p, q, r], [p, r, s]]) {
      const ax = pos[j * 3] - pos[i * 3], ay = pos[j * 3 + 1] - pos[i * 3 + 1], az = pos[j * 3 + 2] - pos[i * 3 + 2], bx = pos[k * 3] - pos[i * 3], by = pos[k * 3 + 1] - pos[i * 3 + 1], bz = pos[k * 3 + 2] - pos[i * 3 + 2];
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      for (const t of [i, j, k]) { acc[t * 3] += nx; acc[t * 3 + 1] += ny; acc[t * 3 + 2] += nz; }
    }
    const made = new Map<number, number>();
    const corner = (t: number, a: number): number => {
      const key = t * 3 + a; let o = made.get(key); if (o !== undefined) return o;
      const px = pos[t * 3], py = pos[t * 3 + 1], pz = pos[t * 3 + 2], l = Math.hypot(acc[t * 3], acc[t * 3 + 1], acc[t * 3 + 2]) || 1, g = this.world(px, py, pz);
      o = a === 0 ? this.v(px, py, pz, acc[t * 3] / l, acc[t * 3 + 1] / l, acc[t * 3 + 2] / l, g[2], -g[1]) : a === 1 ? this.v(px, py, pz, acc[t * 3] / l, acc[t * 3 + 1] / l, acc[t * 3 + 2] / l, g[0], g[2]) : this.v(px, py, pz, acc[t * 3] / l, acc[t * 3 + 1] / l, acc[t * 3 + 2] / l, g[0], -g[1]);
      made.set(key, o); return o;
    };
    if (facet) {
      for (const [p, q, r, s, a] of faces) {
        const e = [pos[r * 3] - pos[p * 3], pos[r * 3 + 1] - pos[p * 3 + 1], pos[r * 3 + 2] - pos[p * 3 + 2]], f = [pos[s * 3] - pos[q * 3], pos[s * 3 + 1] - pos[q * 3 + 1], pos[s * 3 + 2] - pos[q * 3 + 2]];
        let nx = e[1] * f[2] - e[2] * f[1], ny = e[2] * f[0] - e[0] * f[2], nz = e[0] * f[1] - e[1] * f[0]; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
        const o = [p, q, r, s].map((t) => { const m = Math.hypot(acc[t * 3], acc[t * 3 + 1], acc[t * 3 + 2]) || 1, x = pos[t * 3], y = pos[t * 3 + 1], z = pos[t * 3 + 2], g = this.world(x, y, z), k = 1 - facet; return this.v(x, y, z, nx * facet + (acc[t * 3] / m) * k, ny * facet + (acc[t * 3 + 1] / m) * k, nz * facet + (acc[t * 3 + 2] / m) * k, a === 0 ? g[2] : g[0], a === 1 ? g[2] : -g[1]); });
        this.quadI(o[0], o[1], o[2], o[3]);
      }
      return this;
    }
    for (const [p, q, r, s, a] of faces) this.quadI(corner(p, a), corner(q, a), corner(r, a), corner(s, a));
    return this;
  }

  mesh(name: string, scene: Scene): Mesh | null {
    if (!this.ni) return null;
    const m = new Mesh(name, scene), e = scene.getEngine(), n = this.count, f = (d: Float32Array, kind: string, k: number) => m.setVerticesBuffer(new VertexBuffer(e, d.subarray(0, n * k), kind, { updatable: false, size: k, stride: k }));
    f(this.P, VertexBuffer.PositionKind, 3); f(this.N, VertexBuffer.NormalKind, 3); f(this.T, 'tuv', 2); f(this.E, 'edge', 4);
    for (const [d, kind] of [[this.C, VertexBuffer.ColorKind], [this.S, 'surf']] as const) m.setVerticesBuffer(new VertexBuffer(e, d.subarray(0, n * 4), kind, { updatable: false, size: 4, stride: 4, type: VertexBuffer.UNSIGNED_BYTE, normalized: true, useBytes: true }));
    m.setIndices(this.I.subarray(0, this.ni), n);
    m.isPickable = false; m.hasVertexAlpha = false; m.freezeWorldMatrix(); m.doNotSyncBoundingInfo = true;
    return m;
  }
}
