// Rubber on the road: strips laid behind sliding wheels, in one mesh that is only sent when something was added.
import { Constants } from '@babylonjs/core/Engines/constants';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Stage } from './stage';

const CAP = 640, STEP = 0.45;
interface Trail { x: number; y: number; z: number; a: number; on: boolean; lx: number; ly: number; lz: number; rx: number; ry: number; rz: number }

export class Skids {
  private readonly pos = new Float32Array(CAP * 12);
  private readonly col = new Float32Array(CAP * 16);
  private readonly mesh: Mesh;
  private readonly trails = new Map<number, Trail>();
  private at = 0; private dirty = false; private any = false;
  constructor(stage: Stage) {
    const idx = new Uint16Array(CAP * 6), v = new VertexData(), m = new StandardMaterial('skids', stage.scene);
    for (let i = 0; i < CAP; i++) idx.set([0, 1, 2, 2, 1, 3].map((k) => k + i * 4), i * 6);
    v.positions = this.pos; v.colors = this.col; v.indices = idx;
    this.mesh = new Mesh('skids', stage.scene); v.applyToMesh(this.mesh, true);
    m.emissiveColor = Color3.Black(); m.diffuseColor = Color3.Black(); m.specularColor = Color3.Black(); m.disableLighting = true; m.backFaceCulling = false; m.disableDepthWrite = true;
    m.zOffset = -2; m.alphaMode = Constants.ALPHA_COMBINE;
    this.mesh.material = m; this.mesh.hasVertexAlpha = true; this.mesh.isPickable = false; this.mesh.alwaysSelectAsActiveMesh = true; this.mesh.alphaIndex = 0;
    this.mesh.setEnabled(false);
  }
  /** One wheel this frame: where it touches, which way is across the strip, and how dark (0: it rolls). */
  lay(key: number, x: number, y: number, z: number, ax: number, az: number, half: number, dark: number): void {
    let t = this.trails.get(key);
    if (dark < 0.04) { if (t) t.on = false; return; }
    if (!t) this.trails.set(key, (t = { x, y, z, a: 0, on: false, lx: 0, ly: 0, lz: 0, rx: 0, ry: 0, rz: 0 }));
    const go = Math.hypot(x - t.x, z - t.z);
    if (t.on && go < STEP) return;
    const lx = x - ax * half, lz = z - az * half, rx = x + ax * half, rz = z + az * half, h = y + 0.025;
    if (t.on && go < 4) {
      const o = this.at * 12, c = this.at * 16, { pos, col } = this;
      pos[o] = t.lx; pos[o + 1] = t.ly; pos[o + 2] = t.lz; pos[o + 3] = t.rx; pos[o + 4] = t.ry; pos[o + 5] = t.rz;
      pos[o + 6] = lx; pos[o + 7] = h; pos[o + 8] = lz; pos[o + 9] = rx; pos[o + 10] = h; pos[o + 11] = rz;
      for (let k = 0; k < 4; k++) { col[c + k * 4] = col[c + k * 4 + 1] = col[c + k * 4 + 2] = 0; col[c + k * 4 + 3] = k < 2 ? t.a : dark; }
      this.at = (this.at + 1) % CAP; this.dirty = this.any = true;
    }
    t.on = true; t.a = go < 4 ? dark : 0; t.x = x; t.y = y; t.z = z; t.lx = lx; t.ly = h; t.lz = lz; t.rx = rx; t.ry = h; t.rz = rz;
  }
  move(dx: number, dz: number): void {
    for (let i = 0; i < this.pos.length; i += 3) { this.pos[i] += dx; this.pos[i + 2] += dz; }
    for (const t of this.trails.values()) t.on = false;
    this.dirty = true;
  }
  clear(): void { this.pos.fill(0); this.trails.clear(); this.any = false; this.dirty = true; }
  flush(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.mesh.setEnabled(this.any);
    if (!this.any) return;
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.pos); this.mesh.updateVerticesData(VertexBuffer.ColorKind, this.col);
  }
}
