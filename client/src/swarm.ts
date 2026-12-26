// Small shapes drawn many times over: what they are made of, and the copies.
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Stage } from './stage';

type RGB = [number, number, number];
/** Many copies of one small shape, filled anew every frame. */
export class Swarm {
  readonly mesh: Mesh;
  readonly matrix: Float32Array;
  readonly color: Float32Array;
  private n = 0;
  private readonly cap: number;
  constructor(mesh: Mesh, cap: number) {
    this.mesh = mesh; this.cap = cap;
    this.matrix = new Float32Array(cap * 16); this.color = new Float32Array(cap * 4);
    mesh.isPickable = false; mesh.alwaysSelectAsActiveMesh = true; mesh.doNotSyncBoundingInfo = true;
    mesh.thinInstanceSetBuffer('matrix', this.matrix, 16, false);
    mesh.thinInstanceSetBuffer('color', this.color, 4, false);
    // Never none: a material first made for a mesh without instances leaves their colours out for good.
    mesh.thinInstanceCount = 1; mesh.setEnabled(false);
  }
  /** Another one: three axes, a place, a colour. */
  add(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, x: number, y: number, z: number, r: number, g: number, b: number, a: number): void {
    if (this.n >= this.cap) return;
    const m = this.matrix, o = this.n * 16, c = this.color, q = this.n * 4;
    m[o] = ax; m[o + 1] = ay; m[o + 2] = az; m[o + 3] = 0; m[o + 4] = bx; m[o + 5] = by; m[o + 6] = bz; m[o + 7] = 0; m[o + 8] = cx; m[o + 9] = cy; m[o + 10] = cz; m[o + 11] = 0; m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    c[q] = r; c[q + 1] = g; c[q + 2] = b; c[q + 3] = a;
    this.n++;
  }
  flush(): void {
    const { mesh, n } = this;
    mesh.setEnabled(n > 0);
    mesh.thinInstanceCount = Math.max(1, n);
    if (n) { mesh.thinInstanceBufferUpdated('matrix'); mesh.thinInstanceBufferUpdated('color'); }
    this.n = 0;
  }
  dispose(): void { this.mesh.material?.dispose(); this.mesh.dispose(); }
}

/** A soft round spot: opaque in the middle, nothing at the rim. */
export function disc(stage: Stage, name: string): Mesh {
  const P = [0, 0, 0], C = [1, 1, 1, 1], I: number[] = [], N = 14;
  for (let i = 0; i < N; i++) { const a = (i / N) * Math.PI * 2; P.push(Math.cos(a), Math.sin(a), 0); C.push(1, 1, 1, 0); I.push(0, 1 + i, 1 + ((i + 1) % N)); }
  return shape(stage, name, P, C, I);
}
export function shape(stage: Stage, name: string, positions: number[], colors: number[], indices: number[]): Mesh {
  const mesh = new Mesh(name, stage.scene), d = new VertexData(), normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  d.positions = positions; d.colors = colors; d.indices = indices; d.normals = normals;
  d.applyToMesh(mesh);
  return mesh;
}
/** Boxes as one shape: each [x, y, z, width, height, depth, turn about z]. */
export function boxes(stage: Stage, name: string, list: number[][], rgb: RGB): Mesh {
  const P: number[] = [], C: number[] = [], I: number[] = [];
  for (const [x, y, z, w, h, d, roll = 0] of list) {
    const c = Math.cos(roll), s = Math.sin(roll);
    const corner = (i: number): void => { const u = (i & 1 ? 0.5 : -0.5) * w, v = (i & 2 ? 0.5 : -0.5) * h, q = (i & 4 ? 0.5 : -0.5) * d; P.push(x + u * c - v * s, y + u * s + v * c, z + q); C.push(...rgb, 1); };
    // Four corners a face, so that each face is lit flat.
    for (const f of [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]) { const at = P.length / 3; for (const i of f) corner(i); I.push(at, at + 1, at + 2, at, at + 2, at + 3); }
  }
  return shape(stage, name, P, C, I);
}
