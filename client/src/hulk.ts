// A burnt-out truck (shared/roadblocks.ts): the real one's parts baked into one sooty shape without glass, one draw for all that stand about.
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TRUCK_POSE as P, type TruckView } from '@shared/net';
import { MODEL_Y, MODEL_Z, onTruck } from '@shared/truck';
import { Forge } from './forge';
import { buildPickup } from './pickup';
import type { Stage } from './stage';

/** Glass is gone, and what has no paint of its own stays out. */
const SKIP = /glass|screen|rear$|mirror|far/i;

function bake(stage: Stage): Mesh {
  const look = buildPickup(stage, [0.3, 0.24, 0.2]), f = new Forge(), at = new Vector3(), n = new Vector3();
  look.root.position.setAll(0); look.root.computeWorldMatrix(true);
  const all = [...Object.entries(look.parts).filter(([k]) => !SKIP.test(k)).map(([, m]) => m as Mesh | InstancedMesh), ...look.wheels];
  for (const m of all) {
    const p = m.getVerticesData(VertexBuffer.PositionKind), q = m.getVerticesData(VertexBuffer.NormalKind), c = m.getVerticesData(VertexBuffer.ColorKind), idx = m.getIndices();
    if (!p || !q || !c || !idx || !m.isEnabled(false)) continue;
    const w = m.computeWorldMatrix(true), per = c.length / (p.length / 3);
    for (const i of idx) {
      Vector3.TransformCoordinatesFromFloatsToRef(p[i * 3], p[i * 3 + 1], p[i * 3 + 2], w, at); Vector3.TransformNormalFromFloatsToRef(q[i * 3], q[i * 3 + 1], q[i * 3 + 2], w, n);
      // Rust in blotches where the paint burnt off, soot thickest on top; the roof has sagged a little in the heat.
      const spot = 0.5 + 0.5 * Math.sin(at.x * 3.1 + Math.sin(at.z * 2.3) * 1.7) * Math.sin(at.z * 2.7 + at.y * 3.9), soot = 0.34 + 0.2 * Math.sin(at.z * 1.3 + at.x * 5);
      const grey = (c[i * per] + c[i * per + 1] + c[i * per + 2]) / 3 * soot + 0.02, rust = 0.16 * spot * spot;
      if (at.y > 1.5) at.y -= (at.y - 1.5) * (0.16 + 0.12 * Math.sin(at.x * 2 + at.z * 1.4));
      f.p.push(at.x, at.y, at.z); f.n.push(n.x, n.y, n.z);
      f.c.push(grey + rust, grey + rust * 0.45, grey + rust * 0.2, 1);
    }
  }
  look.dispose();
  const m = f.mesh(stage, 'hulk'); m.setEnabled(false); stage.shadows.removeShadowCaster(m);
  return m;
}

export class Hulks {
  private readonly stage: Stage;
  private shape: Mesh | null = null;
  private readonly about = new Map<number, InstancedMesh>();
  constructor(stage: Stage) { this.stage = stage; }
  show(v: TruckView): void {
    let m = this.about.get(v.id);
    if (!m) {
      m = (this.shape ??= bake(this.stage)).createInstance(`hulk${v.id}`); m.isPickable = false; m.setEnabled(true);
      this.stage.shadows.addShadowCaster(m); this.about.set(v.id, m);
    }
    const n = v.now; onTruck(n, v.axes, 0, MODEL_Y, MODEL_Z, m.position); m.rotationQuaternion!.set(n[P.QX], n[P.QX + 1], n[P.QX + 2], n[P.QX + 3]);
  }
  drop(id: number): void { const m = this.about.get(id); if (m) { this.stage.shadows.removeShadowCaster(m); m.dispose(); this.about.delete(id); } }
  clear(): void { for (const id of [...this.about.keys()]) this.drop(id); }
}
