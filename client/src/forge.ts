// Small things made of metal: boxes with cut edges, tubes and curved plates, flat-shaded, coloured by the corner.
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Stage } from './stage';

export type V = [number, number, number];
export const BARE: V = [0.52, 0.51, 0.49], DARK: V = [0.11, 0.11, 0.12];
export const mix = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];

/** Flat-shaded pieces. `bone` matters only to what is built into a body. */
export class Forge {
  readonly p: number[] = []; readonly n: number[] = []; readonly c: number[] = []; readonly j: number[] = [];
  tri(a: V, b: V, d: V, col: V, bone = 0, out?: V): void {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let x = u[1] * w[2] - u[2] * w[1], y = u[2] * w[0] - u[0] * w[2], z = u[0] * w[1] - u[1] * w[0]; const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
    // `out` is any direction pointing away from the inside; the corners are put in order to match.
    const flip = out !== undefined && x * out[0] + y * out[1] + z * out[2] < 0;
    if (flip) { x = -x; y = -y; z = -z; }
    // Seen from outside the corners run clockwise.
    for (const q of flip ? [a, b, d] : [a, d, b]) { this.p.push(...q); this.n.push(x, y, z); this.c.push(...col, 1); this.j.push(bone); }
  }
  quad(a: V, b: V, c: V, d: V, col: V, bone: number, out: V): void { this.tri(a, b, c, col, bone, out); this.tri(a, c, d, col, bone, out); }
  /** A box with cut edges; `turn` pitches it about X. The cut edges are a shade lighter, as if worn. */
  box(at: V, size: V, col: V, bone = 0, turn = 0, cut = 0.18): void {
    const h = size.map((s) => s / 2) as V, e = Math.min(...h) * cut, s = Math.sin(turn), c = Math.cos(turn), edge = mix(col, BARE, 0.35);
    const w = (x: number, y: number, z: number): V => [at[0] + x, at[1] + y * c - z * s, at[2] + y * s + z * c];
    const dir = (x: number, y: number, z: number): V => [x, y * c - z * s, y * s + z * c];
    for (let a = 0; a < 3; a++) for (const f of [-1, 1]) {
      const b = (a + 1) % 3, d = (a + 2) % 3, at4 = (u: number, v: number): V => { const q = [0, 0, 0]; q[a] = f * h[a]; q[b] = u * (h[b] - e); q[d] = v * (h[d] - e); return w(q[0], q[1], q[2]); }, o = [0, 0, 0]; o[a] = f;
      this.quad(at4(-1, -1), at4(1, -1), at4(1, 1), at4(-1, 1), col, bone, dir(o[0], o[1], o[2]));
      // The bevel to the next face round, on both sides.
      for (const g of [-1, 1]) {
        const m = (t: number, on: boolean): V => { const q = [0, 0, 0]; q[a] = f * (h[a] - (on ? 0 : e)); q[b] = g * (h[b] - (on ? e : 0)); q[d] = t * (h[d] - e); return w(q[0], q[1], q[2]); }, k = [0, 0, 0]; k[a] = f; k[b] = g;
        this.quad(m(-1, true), m(1, true), m(1, false), m(-1, false), edge, bone, dir(k[0], k[1], k[2]));
      }
    }
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) this.tri(w(x * h[0], y * (h[1] - e), z * (h[2] - e)), w(x * (h[0] - e), y * h[1], z * (h[2] - e)), w(x * (h[0] - e), y * (h[1] - e), z * h[2]), edge, bone, dir(x, y, z));
  }
  tube(a: V, b: V, ra: number, rb: number, sides: number, col: V, bone = 0, end: V = col): void {
    const d: V = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1, k = Math.abs(d[1] / l) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let u: V = [k[1] * d[2] - k[2] * d[1], k[2] * d[0] - k[0] * d[2], k[0] * d[1] - k[1] * d[0]]; const m = Math.hypot(...u); u = mul(u, 1 / m);
    const v: V = [(d[1] * u[2] - d[2] * u[1]) / l, (d[2] * u[0] - d[0] * u[2]) / l, (d[0] * u[1] - d[1] * u[0]) / l];
    const ring = (o: V, r: number, i: number): V => { const q = (i / sides) * Math.PI * 2, x = Math.cos(q) * r, y = Math.sin(q) * r; return [o[0] + u[0] * x + v[0] * y, o[1] + u[1] * x + v[1] * y, o[2] + u[2] * x + v[2] * y]; };
    for (let i = 0; i < sides; i++) {
      const o = ring([0, 0, 0], 1, i + 0.5);
      this.quad(ring(a, ra, i), ring(a, ra, i + 1), ring(b, rb, i + 1), ring(b, rb, i), col, bone, o);
      this.tri(a, ring(a, ra, i), ring(a, ra, i + 1), col, bone, mul(d, -1)); this.tri(b, ring(b, rb, i), ring(b, rb, i + 1), end, bone, d);
    }
  }
  /** Part of a drum around the head: from `a0` to `a1` (0 is straight ahead), leaning in towards the bottom. */
  arc(y0: number, y1: number, r0: number, r1: number, thick: number, a0: number, a1: number, steps: number, col: V, bone: number, cz = 0.005): void {
    const at = (t: number, r: number, y: number): V => { const a = a0 + (a1 - a0) * t; return [Math.sin(a) * r, y, cz + Math.cos(a) * r]; };
    for (let i = 0; i < steps; i++) {
      const s = i / steps, e = (i + 1) / steps, m = (a0 + a1) / 2 + ((s + e) / 2 - 0.5) * (a1 - a0), o: V = [Math.sin(m), 0, Math.cos(m)];
      this.quad(at(s, r0, y0), at(e, r0, y0), at(e, r1, y1), at(s, r1, y1), col, bone, o);
      this.quad(at(s, r1, y1), at(e, r1, y1), at(e, r1 - thick, y1), at(s, r1 - thick, y1), mix(col, BARE, 0.3), bone, [0, 1, 0]);
      this.quad(at(s, r0, y0), at(e, r0, y0), at(e, r0 - thick, y0), at(s, r0 - thick, y0), mix(col, DARK, 0.3), bone, [0, -1, 0]);
    }
    for (const [t, f] of [[0, -1], [1, 1]]) { const a = a0 + (a1 - a0) * t; this.quad(at(t, r0, y0), at(t, r1, y1), at(t, r1 - thick, y1), at(t, r0 - thick, y0), col, bone, [Math.cos(a) * f, 0, -Math.sin(a) * f]); }
  }
  /** A pressed panel: rows of points with rounded light across them. `col` may change over the panel. */
  sheet(rows: V[][], col: V | ((p: V) => V), out: V): void {
    const h = rows.length, w = rows[0].length, N: V[][] = rows.map((r, i) => r.map((_, j) => {
      const a = rows[Math.max(0, i - 1)][j], b = rows[Math.min(h - 1, i + 1)][j], c = r[Math.max(0, j - 1)], d = r[Math.min(w - 1, j + 1)], u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - c[0], d[1] - c[1], d[2] - c[2]];
      const x = u[1] * v[2] - u[2] * v[1], y = u[2] * v[0] - u[0] * v[2], z = u[0] * v[1] - u[1] * v[0], l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l];
    }));
    let sum = 0; for (const r of N) for (const n of r) sum += n[0] * out[0] + n[1] * out[1] + n[2] * out[2];
    const s = sum < 0 ? -1 : 1;
    for (let i = 0; i < h - 1; i++) for (let j = 0; j < w - 1; j++) for (const t of [[i, j, i + 1, j, i + 1, j + 1], [i, j, i + 1, j + 1, i, j + 1]]) {
      // (row, column) order gives +u×v; the front is the clockwise side.
      const k = s > 0 ? [0, 4, 2] : [0, 2, 4];
      for (const o of k) { const q = rows[t[o]][t[o + 1]], n = N[t[o]][t[o + 1]]; this.p.push(...q); this.n.push(n[0] * s, n[1] * s, n[2] * s); this.c.push(...(typeof col === 'function' ? col(q) : col), 1); this.j.push(0); }
    }
  }
  /** Six plain faces along three axes: cheap, for what is repeated many times. */
  block(at: V, x: V, y: V, z: V, col: V): void {
    const w = (a: number, b: number, c: number): V => [at[0] + x[0] * a + y[0] * b + z[0] * c, at[1] + x[1] * a + y[1] * b + z[1] * c, at[2] + x[2] * a + y[2] * b + z[2] * c];
    for (const s of [-1, 1]) { this.quad(w(s, -1, -1), w(s, 1, -1), w(s, 1, 1), w(s, -1, 1), col, 0, mul(x, s)); this.quad(w(-1, s, -1), w(1, s, -1), w(1, s, 1), w(-1, s, 1), col, 0, mul(y, s)); this.quad(w(-1, -1, s), w(1, -1, s), w(1, 1, s), w(-1, 1, s), col, 0, mul(z, s)); }
  }
  /** One mesh of it all, in the paint everything on two legs wears. */
  mesh(stage: Stage, name: string, parent: TransformNode | null = null): Mesh {
    const v = new VertexData(), m = new Mesh(name, stage.scene);
    v.positions = this.p; v.normals = this.n; v.colors = this.c; v.indices = this.p.filter((_, i) => i % 3 === 0).map((_, i) => i);
    v.applyToMesh(m); m.material = stage.solid; m.hasVertexAlpha = false; m.isPickable = false; m.receiveShadows = true; m.parent = parent; m.rotationQuaternion = Quaternion.Identity();
    stage.shadows.addShadowCaster(m);
    return m;
  }
}
