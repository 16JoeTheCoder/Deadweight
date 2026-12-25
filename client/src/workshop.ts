// The room around the gunsmith's bench: a plank table with a mat and tools on it, a stand, a tool wall. All boxes and rods, one mesh each.
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Scene } from '@babylonjs/core/scene';
import { toMesh } from './stage';

type V3 = readonly [number, number, number];
/** Finish classes of the gun shader: they give the wood its grain and the metal its shine. */
const STEEL = 1, BRASS = 2, POLYMER = 3, WOOD = 4, RUBBER = 5;
class Pile {
  P: number[] = []; N: number[] = []; C: number[] = []; I: number[] = [];
  private quad(a: V3, b: V3, c: V3, d: V3, n: V3, col: V3, alpha: number): void {
    const k = this.P.length / 3;
    this.P.push(...a, ...b, ...c, ...d);
    for (let i = 0; i < 4; i++) { this.N.push(...n); this.C.push(...col, alpha); }
    // Wind each face so it looks outwards, whichever way the corners came.
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const out = (u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2];
    this.I.push(...(out < 0 ? [k, k + 1, k + 2, k, k + 2, k + 3] : [k, k + 2, k + 1, k, k + 3, k + 2]));
  }
  /** Centre, size, colour, finish, and a turn about the upright. */
  box(c: V3, s: V3, col: V3, finish: number, turn = 0): this {
    const [w, h, d] = [s[0] / 2, s[1] / 2, s[2] / 2], cs = Math.cos(turn), sn = Math.sin(turn), alpha = (finish * 32 + 4) / 255;
    const p = (x: number, y: number, z: number): V3 => [c[0] + x * cs + z * sn, c[1] + y, c[2] - x * sn + z * cs], n = (x: number, y: number, z: number): V3 => [x * cs + z * sn, y, -x * sn + z * cs];
    for (const k of [-1, 1]) {
      this.quad(p(k * w, -h, -d), p(k * w, h, -d), p(k * w, h, d), p(k * w, -h, d), n(k, 0, 0), col, alpha);
      this.quad(p(-w, k * h, -d), p(w, k * h, -d), p(w, k * h, d), p(-w, k * h, d), n(0, k, 0), col, alpha);
      this.quad(p(-w, -h, k * d), p(w, -h, k * d), p(w, h, k * d), p(-w, h, k * d), n(0, 0, k), col, alpha);
    }
    return this;
  }
  /** A round bar between two points. */
  rod(a: V3, b: V3, r: number, col: V3, finish: number, sides = 12): this {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d), z: V3 = [d[0] / l, d[1] / l, d[2] / l], t: V3 = Math.abs(z[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const cross = (p: V3, q: V3): V3 => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], x0 = cross(t, z), xl = Math.hypot(...x0), x: V3 = [x0[0] / xl, x0[1] / xl, x0[2] / xl], y = cross(z, x), alpha = (finish * 32 + 4) / 255;
    const at = (o: V3, i: number, s = r): V3 => { const c = Math.cos((i / sides) * 2 * Math.PI) * s, q = Math.sin((i / sides) * 2 * Math.PI) * s; return [o[0] + x[0] * c + y[0] * q, o[1] + x[1] * c + y[1] * q, o[2] + x[2] * c + y[2] * q]; };
    for (let i = 0; i < sides; i++) {
      this.quad(at(a, i), at(b, i), at(b, i + 1), at(a, i + 1), at([0, 0, 0], i + 0.5, 1), col, alpha);
      this.quad(a, at(a, i), at(a, i + 1), a, [-z[0], -z[1], -z[2]], col, alpha);
      this.quad(b, at(b, i), at(b, i + 1), b, z, col, alpha);
    }
    return this;
  }
  mesh(name: string, scene: Scene, m: StandardMaterial): Mesh { const o = toMesh(name, scene, this.P, this.N, this.C, this.I); o.material = m; o.isPickable = false; o.receiveShadows = true; return o; }
}

/** Half sizes of the room, metres. The view stays inside. */
export const ROOM = 2.7;
export interface Workshop { /** Origin on the table top. Moves up and down to suit the gun. */ room: TransformNode; /** The upright of the stand; its top is the clamp. */ stand: TransformNode; casts: Mesh[] }

export function buildWorkshop(scene: Scene, m: StandardMaterial): Workshop {
  const room = new TransformNode('workshop', scene), t = new Pile(), r = new Pile();
  const oak = (k: number): V3 => [0.36 * k, 0.215 * k, 0.115 * k], steel: V3 = [0.16, 0.165, 0.18], dark: V3 = [0.055, 0.055, 0.06];
  // Table: six planks, a frame, legs and a shelf.
  for (let i = 0; i < 6; i++) t.box([-0.4 + i * 0.16, -0.025, 0], [0.156, 0.05, 2.1], oak(0.9 + ((i * 7) % 5) * 0.06), WOOD);
  for (const x of [-0.41, 0.41]) { t.box([x, -0.1, 0], [0.04, 0.1, 1.9], oak(0.7), WOOD); for (const z of [-0.93, 0.93]) t.box([x, -0.475, z], [0.09, 0.85, 0.09], oak(0.75), WOOD); }
  t.box([0, -0.7, 0], [0.84, 0.03, 1.84], oak(0.6), WOOD);
  // Mat with a stitched edge.
  t.box([-0.06, 0.003, 0], [0.56, 0.006, 1.3], [0.075, 0.085, 0.08], RUBBER);
  for (const k of [-1, 1]) { t.box([-0.06 + k * 0.265, 0.0065, 0], [0.004, 0.002, 1.27], [0.4, 0.3, 0.14], RUBBER); t.box([-0.06, 0.0065, k * 0.633], [0.53, 0.002, 0.004], [0.4, 0.3, 0.14], RUBBER); }
  // Tools: drivers, a hammer, a punch set, a parts tray with rounds, an ammunition tin, a rag, a cleaning rod.
  for (let i = 0; i < 3; i++) { const z = 0.44 + i * 0.05; t.rod([-0.3, 0.016, z], [-0.2, 0.016, z + 0.01], 0.011, [[0.42, 0.09, 0.05], [0.42, 0.28, 0.05], [0.07, 0.07, 0.08]][i] as unknown as V3, POLYMER); t.rod([-0.2, 0.016, z + 0.01], [-0.1 + i * 0.01, 0.016, z + 0.02], 0.0032, [0.5, 0.5, 0.52], BRASS); }
  t.rod([-0.28, 0.018, -0.36], [-0.08, 0.018, -0.5], 0.012, oak(1.1), WOOD).box([-0.07, 0.022, -0.507], [0.034, 0.034, 0.09], steel, STEEL, 0.6);
  t.box([0.32, 0.012, 0.5], [0.2, 0.006, 0.3], steel, STEEL);
  for (const [x, z, w, d] of [[0.22, 0.5, 0.005, 0.3], [0.42, 0.5, 0.005, 0.3], [0.32, 0.35, 0.2, 0.005], [0.32, 0.65, 0.2, 0.005]]) t.box([x, 0.02, z], [w, 0.03, d], steel, STEEL);
  for (let i = 0; i < 9; i++) { const x = 0.26 + (i % 3) * 0.045, z = 0.42 + Math.floor(i / 3) * 0.06 + (i % 2) * 0.012; t.rod([x, 0.021, z], [x + 0.012, 0.021, z + 0.042], 0.0048, [0.55, 0.36, 0.12], BRASS, 8); }
  t.box([0.3, 0.09, -0.78], [0.15, 0.18, 0.29], [0.13, 0.15, 0.085], STEEL).box([0.3, 0.185, -0.78], [0.158, 0.014, 0.298], [0.11, 0.13, 0.075], STEEL).box([0.3, 0.2, -0.78], [0.02, 0.012, 0.13], dark, STEEL);
  t.box([-0.26, 0.012, -0.8], [0.18, 0.016, 0.14], [0.3, 0.27, 0.22], RUBBER, 0.35).box([-0.24, 0.024, -0.79], [0.13, 0.012, 0.1], [0.34, 0.31, 0.25], RUBBER, 0.7);
  t.rod([0.4, 0.008, -0.5], [0.4, 0.008, 0.28], 0.0035, [0.5, 0.36, 0.14], BRASS, 8);
  // Room: floor, four walls, a tool board and a shelf.
  r.box([0, -0.93, 0], [ROOM * 2.2, 0.06, ROOM * 2.2], [0.15, 0.14, 0.13], RUBBER);
  for (const k of [-1, 1]) { r.box([k * (ROOM + 0.1), 0.6, 0], [0.1, 3.2, ROOM * 2.2], [0.36, 0.315, 0.255], RUBBER); r.box([0, 0.6, k * (ROOM + 0.1)], [ROOM * 2.2, 3.2, 0.1], [0.36, 0.315, 0.255], RUBBER); }
  const wall = ROOM + 0.04;
  for (let i = 0; i < 7; i++) r.box([wall - 0.01, 0.12 + i * 0.16, 0], [0.03, 0.152, 3], oak(0.62 + ((i * 3) % 4) * 0.05), WOOD);
  for (let i = 0; i < 6; i++) { const z = -1.25 + i * 0.22, l = 0.36 - i * 0.035; r.rod([wall - 0.05, 1 - l, z], [wall - 0.05, 1, z], 0.012, steel, STEEL).box([wall - 0.05, 1.01, z], [0.02, 0.05, 0.055], steel, STEEL); }
  r.box([wall - 0.12, 0.42, 0.85], [0.24, 0.025, 1.1], oak(0.8), WOOD);
  for (let i = 0; i < 4; i++) r.box([wall - 0.13, 0.42 + 0.012 + 0.07 + (i % 2) * 0.015, 0.46 + i * 0.25], [0.15, 0.14 + (i % 2) * 0.03, 0.2], [[0.13, 0.15, 0.085], [0.3, 0.2, 0.09], [0.1, 0.11, 0.12], [0.26, 0.09, 0.05]][i] as unknown as V3, STEEL);
  const table = t.mesh('table', scene, m), shell = r.mesh('room', scene, m);
  table.parent = shell.parent = room;
  // Stand: a foot on the table, an upright one metre tall that is squashed to fit, and a clamp arm at the gun.
  const foot = new Pile().box([0.12, 0.012, 0], [0.14, 0.024, 0.2], dark, STEEL).mesh('foot', scene, m); foot.parent = room;
  const stand = new TransformNode('stand', scene), post = new Pile().rod([0.12, 0, 0], [0.12, 1, 0], 0.013, steel, STEEL, 16).mesh('post', scene, m); post.parent = stand;
  return { room, stand, casts: [table, foot, post] };
}
/** The arm from the upright to the side of the receiver. */
export function buildClamp(scene: Scene, m: StandardMaterial): Mesh { return new Pile().rod([0.12, 0, 0], [0.022, 0, 0], 0.009, [0.16, 0.165, 0.18], STEEL, 16).box([0.12, 0, 0], [0.036, 0.04, 0.036], [0.055, 0.055, 0.06], STEEL).box([0.02, 0, 0], [0.008, 0.026, 0.05], [0.055, 0.055, 0.06], RUBBER).mesh('clamp', scene, m); }
