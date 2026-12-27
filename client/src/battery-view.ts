// The heavy battery of a power station: on its cradle, dragged by one, or hanging between two. One draw call for all of them.
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { BATTERIES } from '@shared/battery';
import type { BatteryView } from '@shared/net';
import { Forge, type V } from './forge';
import { breathe } from './scenery-material';
import type { Stage } from './stage';
import { Swarm } from './swarm';

const CASE: V = [0.2, 0.22, 0.24], RIB: V = [0.34, 0.36, 0.38], WARN: V = [0.95, 0.62, 0.12], STEEL: V = [0.6, 0.6, 0.58], GLOW: V = [0.55, 1, 0.82];
/** Half its length, and how high its handles are off its base. */
const HALF = 0.62, GRIP = 0.34;
function build(stage: Stage): Mesh {
  const f = new Forge();
  // Along z: the case, ribs round it, a warning band, four lit cells on top, a bar handle on a bracket at each end.
  f.block([0, 0.22, 0], [0.24, 0, 0], [0, 0.2, 0], [0, 0, 0.52], CASE);
  for (const z of [-0.4, -0.14, 0.14, 0.4]) f.block([0, 0.22, z], [0.255, 0, 0], [0, 0.215, 0], [0, 0, 0.03], RIB);
  f.block([0, 0.23, 0], [0.262, 0, 0], [0, 0.05, 0], [0, 0, 0.1], WARN);
  for (const z of [-0.27, 0.27]) f.block([0, 0.43, z], [0.13, 0, 0], [0, 0.018, 0], [0, 0, 0.075], GLOW);
  f.tube([0, 0.42, 0], [0, 0.5, 0], 0.05, 0.05, 8, STEEL);
  for (const e of [-1, 1]) {
    for (const x of [-0.15, 0.15]) f.block([x, GRIP, e * 0.57], [0.018, 0, 0], [0, 0.03, 0], [0, 0, 0.06], STEEL);
    f.tube([-0.18, GRIP, e * HALF], [0.18, GRIP, e * HALF], 0.022, 0.022, 6, STEEL);
  }
  const m = new Mesh('heavy-battery', stage.scene), vd = new VertexData(), idx = new Uint16Array(f.p.length / 3);
  for (let i = 0; i < idx.length; i++) idx[i] = i;
  vd.positions = new Float32Array(f.p); vd.normals = new Float32Array(f.n); vd.colors = new Float32Array(f.c); vd.indices = idx;
  vd.applyToMesh(m);
  const mat = new StandardMaterial('heavy-battery-mat', stage.scene);
  mat.specularColor = new Color3(0.2, 0.2, 0.2); mat.specularPower = 32;
  breathe(mat, stage.tex);
  m.material = mat; m.hasVertexAlpha = false; m.receiveShadows = true;
  return m;
}

interface At { x: number; y: number; z: number }
interface Body extends At { yaw: number }
/** It hangs at the left of whoever holds it, clear of the legs. */
const BESIDE = 0.42;
export class HeavyBatteries {
  private readonly all: Swarm;
  /** Where the hand of whoever carries one holds it, by id. */
  private readonly grips = new Map<number, At>(); private readonly pool: At[] = Array.from({ length: BATTERIES * 2 }, () => ({ x: 0, y: 0, z: 0 })); private used = 0;
  constructor(stage: Stage) { this.all = new Swarm(build(stage), BATTERIES); }
  grip(id: number): At | null { return this.grips.get(id) ?? null; }
  /** `at`: where that body is drawn this frame, so it never lags behind the hands. */
  update(list: readonly BatteryView[], at: (id: number) => Body | undefined): void {
    this.grips.clear(); this.used = 0;
    for (const c of list) {
      if (!c.live) continue;
      const a = c.a < 0 ? undefined : at(c.a), b = c.b < 0 ? undefined : at(c.b);
      let x = c.x, y = c.y, z = c.z, dx = Math.sin(c.yaw), dy = 0, dz = Math.cos(c.yaw);
      if (a && b) {
        x = (a.x + b.x) / 2; z = (a.z + b.z) / 2; y = (a.y + b.y) / 2 + 0.4;
        dx = b.x - a.x; dy = b.y - a.y; dz = b.z - a.z;
        // Both going the same way have it on the same side; face to face the two sides cancel out.
        x -= (Math.cos(a.yaw) + Math.cos(b.yaw)) * 0.5 * BESIDE; z += (Math.sin(a.yaw) + Math.sin(b.yaw)) * 0.5 * BESIDE;
      } else if (a) {
        // One end up, the other scrapes along.
        dx = a.x - c.x; dz = a.z - c.z; dy = 0.38 * (Math.hypot(dx, dz) || 1); y = c.y + 0.2;
      }
      const l = Math.hypot(dx, dy, dz) || 1, h = Math.hypot(dx, dz) || 1;
      dx /= l; dy /= l; dz /= l;
      const sx = (dz * l) / h, sz = (-dx * l) / h, ux = dy * sz, uy = dz * sx - dx * sz, uz = -dy * sx;
      this.all.add(sx, 0, sz, ux, uy, uz, dx, dy, dz, x, y, z, 1, 1, 1, 1);
      if (a) this.hold(c.a, x, y, z, dx, dy, dz, b ? -HALF : HALF);
      if (b) this.hold(c.b, x, y, z, dx, dy, dz, HALF);
    }
    this.all.flush();
  }
  private hold(id: number, x: number, y: number, z: number, dx: number, dy: number, dz: number, k: number): void {
    const g = this.pool[this.used++]; g.x = x + dx * k; g.y = y + GRIP + dy * k; g.z = z + dz * k; this.grips.set(id, g);
  }
  dispose(): void { this.all.dispose(); }
}
