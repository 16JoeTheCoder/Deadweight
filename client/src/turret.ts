// The stand under an arm on guard: a hub, a cradle and three legs that shoot out in two stages. One mesh, rebuilt only
// while it moves.
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { SENTRY } from '@shared/tuning';
import type { Stage } from './stage';

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (v: number) => { v = clamp(v); return v * v * (3 - 2 * v); };
/** Goes a little past the end and settles, like a catch snapping in. */
const snap = (v: number) => { v = clamp(v); return 1 + 2.2 * (v - 1) ** 3 + 1.2 * (v - 1) ** 2; };
type V = [number, number, number];
const STEEL: V = [0.2, 0.21, 0.22], DARK: V = [0.07, 0.075, 0.08], WORN: V = [0.42, 0.41, 0.38], RUBBER: V = [0.03, 0.03, 0.03];

class Builder {
  readonly pos: number[] = []; readonly nor: number[] = []; readonly col: number[] = []; readonly idx: number[] = [];
  /** A closed tube of `n` sides from a to b. */
  tube(a: V, b: V, ra: number, rb: number, n: number, c: V): void {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(d[0], d[1], d[2]) || 1e-6; d[0] /= l; d[1] /= l; d[2] /= l;
    const h: V = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let ux = h[1] * d[2] - h[2] * d[1], uy = h[2] * d[0] - h[0] * d[2], uz = h[0] * d[1] - h[1] * d[0]; const m = Math.hypot(ux, uy, uz); ux /= m; uy /= m; uz /= m;
    const vx = d[1] * uz - d[2] * uy, vy = d[2] * ux - d[0] * uz, vz = d[0] * uy - d[1] * ux;
    for (let i = 0; i < n; i++) {
      // Flat sides: every face has its own corners.
      const base = this.pos.length / 3, mid = ((i + 0.5) / n) * Math.PI * 2, nx = ux * Math.cos(mid) + vx * Math.sin(mid), ny = uy * Math.cos(mid) + vy * Math.sin(mid), nz = uz * Math.cos(mid) + vz * Math.sin(mid);
      for (const [at, r, k] of [[a, ra, i], [a, ra, i + 1], [b, rb, i + 1], [b, rb, i]] as [V, number, number][]) {
        const q = (k / n) * Math.PI * 2, cx = Math.cos(q) * r, sx = Math.sin(q) * r;
        this.put(at[0] + ux * cx + vx * sx, at[1] + uy * cx + vy * sx, at[2] + uz * cx + vz * sx, nx, ny, nz, c);
      }
      this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    for (const [at, r, s] of [[a, ra, -1], [b, rb, 1]] as [V, number, number][]) {
      const base = this.pos.length / 3;
      for (let i = 0; i < n; i++) { const q = (i / n) * Math.PI * 2, cx = Math.cos(q) * r, sx = Math.sin(q) * r; this.put(at[0] + ux * cx + vx * sx, at[1] + uy * cx + vy * sx, at[2] + uz * cx + vz * sx, d[0] * s, d[1] * s, d[2] * s, c); }
      for (let i = 1; i < n - 1; i++) this.idx.push(base, s < 0 ? base + i + 1 : base + i, s < 0 ? base + i : base + i + 1);
    }
  }
  private put(x: number, y: number, z: number, nx: number, ny: number, nz: number, c: V): void { this.pos.push(x, y, z); this.nor.push(nx, ny, nz); this.col.push(c[0], c[1], c[2], 1); }
}
const mix = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Everything is measured from the ground under the hub, +Z the way it was planted. `top` is where the cradle holds the gun. */
export const TURRET_TOP = SENTRY.height - 0.09;
/** How high the hub stands and how far the gun has dropped into the cradle, at 0 (folded) to 1 (locked). */
export const rise = (u: number): number => 0.16 + (TURRET_TOP - 0.16) * snap((u - 0.28) / 0.5);
export const seat = (u: number): number => smooth((u - 0.68) / 0.3);

export class Tripod {
  readonly mesh: Mesh;
  private shown = -1;
  constructor(stage: Stage, name: string, parent: TransformNode | null = null) {
    const m = this.mesh = new Mesh(name, stage.scene);
    m.parent = parent; m.material = stage.solid; m.hasVertexAlpha = false; m.isPickable = false; m.receiveShadows = true;
    this.pose(0);
    stage.shadows.addShadowCaster(m);
  }
  /** `u`: 0 folded along the arm, 1 standing. */
  pose(u: number): void {
    u = clamp(u);
    if (Math.abs(u - this.shown) < 0.001) return;
    const first = this.shown < 0; this.shown = u;
    const b = new Builder(), y = rise(u), open = snap(u / 0.42), out = smooth((u - 0.2) / 0.5);
    // The post, its collar and the plate the cradle turns on.
    b.tube([0, y - 0.15, 0], [0, y, 0], 0.016, 0.016, 8, WORN); b.tube([0, y - 0.1, 0], [0, y - 0.055, 0], 0.034, 0.03, 8, STEEL); b.tube([0, y - 0.022, 0], [0, y - 0.008, 0], 0.042, 0.042, 10, DARK);
    // The cradle: a yoke that closes round the gun.
    const grip = 0.034 + 0.02 * (1 - seat(u));
    for (const s of [-1, 1]) { b.tube([s * 0.012, y, 0], [s * grip, y + 0.018, 0], 0.008, 0.008, 6, STEEL); b.tube([s * grip, y + 0.012, 0], [s * grip, y + 0.062, 0], 0.0085, 0.007, 6, STEEL); b.tube([s * (grip - 0.004), y + 0.05, 0], [s * (grip + 0.012), y + 0.05, 0], 0.011, 0.011, 6, WORN); }
    // Battery box and the lamp's housing on the back of the post.
    b.tube([0, y - 0.09, -0.05], [0, y - 0.03, -0.05], 0.022, 0.022, 4, DARK);
    for (let i = 0; i < 3; i++) {
      // One leg straight ahead, two behind to take the recoil.
      const a = [0, 2.25, -2.25][i], sx = Math.sin(a), sz = Math.cos(a), top: V = [sx * 0.032, y - 0.075, sz * 0.032];
      const wide = 0.06 + 0.3 * open, foot: V = [sx * wide, 0.012 * open + (y - 0.16) * (1 - out) * 0.4, sz * wide], knee = mix(top, foot, 0.52);
      b.tube(top, knee, 0.0115, 0.0105, 6, STEEL); b.tube(mix(top, foot, 0.5), mix(top, foot, 0.56), 0.0155, 0.0155, 6, DARK); b.tube(mix(knee, foot, -0.25 * (1 - out)), foot, 0.0068, 0.0068, 6, WORN);
      b.tube([foot[0], foot[1] - 0.011, foot[2]], [foot[0], foot[1] + 0.006, foot[2]], 0.024, 0.014, 8, RUBBER);
      // Thin braces from the collar to the legs keep it a scaffold, not a spider.
      const low: V = [0, y - 0.15, 0]; b.tube(low, mix(top, foot, 0.42), 0.0042, 0.0042, 5, WORN);
      const next = [2.25, -2.25, 0][i], w2 = wide, o: V = [Math.sin(next) * w2, foot[1], Math.cos(next) * w2], t2: V = [Math.sin(next) * 0.032, top[1], Math.cos(next) * 0.032];
      if (open > 0.5) b.tube(mix(top, foot, 0.7), mix(t2, o, 0.7), 0.003, 0.003, 4, DARK);
    }
    if (first || b.pos.length !== this.mesh.getTotalVertices() * 3) { const v = new VertexData(); v.positions = b.pos; v.normals = b.nor; v.colors = b.col; v.indices = b.idx; v.applyToMesh(this.mesh, true); }
    else { this.mesh.updateVerticesData(VertexBuffer.PositionKind, b.pos); this.mesh.updateVerticesData(VertexBuffer.NormalKind, b.nor); }
  }
  dispose(): void { this.mesh.dispose(); }
}
