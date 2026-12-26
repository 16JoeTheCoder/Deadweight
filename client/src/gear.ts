// Things strapped to a body: upgrades on machines, and what marks out the special enemies from afar.
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import { Matrix } from '@babylonjs/core/Maths/math';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { CreateBoxVertexData } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { Kit, LimbBit, Upgrade } from '@shared/contracts';
import type { View } from '@shared/net';
import { qBasis, type Pose } from './pose';
import type { Models } from './soldier';

/** Boxes as [x, y, z, width, height, depth, red, green, blue, pitch]. */
type Boxes = number[][];
const STEEL = [0.33, 0.34, 0.35], DARK = [0.12, 0.12, 0.13], RED = [0.75, 0.16, 0.1], SAND = [0.5, 0.42, 0.28], LENS = [0.25, 0.75, 0.9];
const ITEMS: Record<string, { bit: number; on: string; limb: number; boxes: Boxes }> = {
  // Along the forearm (+Z to the hand), outside (+Y).
  shield: { bit: Upgrade.SHIELD, on: 'arm', limb: LimbBit.ARM_L, boxes: [[0, 0.082, 0.1, 0.26, 0.02, 0.5, ...STEEL], [0, 0.097, 0.1, 0.05, 0.02, 0.5, ...SAND], [0.125, 0.067, 0.1, 0.04, 0.02, 0.5, ...DARK], [-0.125, 0.067, 0.1, 0.04, 0.02, 0.5, ...DARK]] },
  optics: { bit: Upgrade.OPTICS, on: 'Head', limb: LimbBit.HEAD, boxes: [[0.048, 0.11, 0.118, 0.056, 0.046, 0.06, ...DARK], [0.048, 0.11, 0.152, 0.04, 0.032, 0.01, ...LENS], [-0.1, 0.2, 0, 0.012, 0.16, 0.012, ...DARK]] },
  legL: { bit: Upgrade.ACTUATORS, on: 'calf_l', limb: LimbBit.LEG_L, boxes: [[-0.052, -0.16, -0.045, 0.028, 0.32, 0.045, ...STEEL], [-0.058, -0.06, -0.04, 0.036, 0.09, 0.062, ...SAND]] },
  legR: { bit: Upgrade.ACTUATORS, on: 'calf_r', limb: LimbBit.LEG_R, boxes: [[0.052, -0.16, -0.045, 0.028, 0.32, 0.045, ...STEEL], [0.058, -0.06, -0.04, 0.036, 0.09, 0.062, ...SAND]] },
  jammer: { bit: Kit.JAMMER, on: 'spine_03', limb: LimbBit.TORSO, boxes: [[0, 0.02, -0.24, 0.34, 0.44, 0.18, ...DARK], [0, 0.16, -0.335, 0.2, 0.06, 0.01, ...RED], [0.12, 0.6, -0.24, 0.018, 0.8, 0.018, ...STEEL], [-0.12, 0.5, -0.24, 0.018, 0.6, 0.018, ...STEEL], [0, 0.75, -0.24, 0.3, 0.015, 0.015, ...STEEL]] },
  rockets: { bit: Kit.ROCKET, on: 'spine_03', limb: LimbBit.TORSO, boxes: [[0.1, 0.1, -0.22, 0.11, 0.95, 0.11, ...SAND], [0.1, 0.62, -0.22, 0.13, 0.12, 0.13, ...RED], [-0.1, 0.05, -0.21, 0.09, 0.6, 0.09, ...DARK], [-0.1, 0.4, -0.21, 0.07, 0.14, 0.07, ...RED]] },
  hunter: { bit: Kit.HUNTER, on: 'spine_03', limb: LimbBit.TORSO, boxes: [[0, -0.02, -0.25, 0.42, 0.5, 0.22, ...SAND], [0, 0.24, -0.25, 0.46, 0.05, 0.26, ...DARK], [0.17, 0.32, -0.25, 0.05, 0.3, 0.05, ...STEEL, 0.4], [-0.12, 0.3, -0.25, 0.05, 0.22, 0.05, ...STEEL, -0.3]] },
};
const made = new Map<string, Mesh>();
export function shape(models: Models, name: string, boxes: Boxes): Mesh {
  let m = made.get(name);
  if (m && !m.isDisposed()) return m;
  const all = boxes.map(([x, y, z, width, height, depth, r, g, b, pitch]) => {
    const v = CreateBoxVertexData({ width, height, depth });
    v.uvs = null; v.colors = new Float32Array(v.positions!.length / 3 * 4).map((_, i) => [r, g, b, 1][i & 3]);
    v.transform(Matrix.RotationX(pitch ?? 0).multiply(Matrix.Translation(x, y, z)));
    return v;
  });
  // Joined by hand: VertexData.merge kept the corners of the first box only.
  const v = new VertexData(), join = (f: (d: VertexData) => ArrayLike<number>): number[] => all.flatMap((d) => Array.from(f(d)));
  v.positions = join((d) => d.positions!); v.normals = join((d) => d.normals!); v.colors = join((d) => d.colors!);
  v.indices = all.flatMap((d, i) => Array.from(d.indices!, (n) => n + i * 24));
  m = new Mesh(`gear-${name}`, models.stage.scene);
  v.applyToMesh(m); m.setEnabled(false);
  made.set(name, m);
  return m;
}
const q = [0, 0, 0, 1];

export class GearRig {
  private readonly meshes = new Map<string, Mesh>();
  private readonly models: Models;
  private readonly name: string;
  private readonly root: TransformNode;
  private readonly group: number;
  private any = false;
  constructor(models: Models, name: string, root: TransformNode, group = 0) { this.models = models; this.name = name; this.root = root; this.group = group; }
  get all(): Mesh[] { return [...this.meshes.values()]; }

  /** Most bodies carry nothing, and then this costs one comparison. */
  update(v: View, pose: Pose, mask: number): void {
    const gear = v.gear & ~24;
    if (!gear && !this.any) return;
    this.any = gear !== 0;
    for (const key in ITEMS) {
      const it = ITEMS[key], on = (gear & it.bit) !== 0 && (mask & it.limb) !== 0;
      let m = this.meshes.get(key);
      if (!m) { if (!on) continue; m = this.models.copy(shape(this.models, key, it.boxes), `${this.name}-${key}`, this.root); m.renderingGroupId = this.group; m.receiveShadows = this.group === 0; m.rotationQuaternion = Quaternion.Identity(); this.meshes.set(key, m); }
      m.setEnabled(on);
      if (!on) continue;
      const { J, wp } = pose;
      if (it.on === 'arm') {
        const a = J.lowerarm_l * 3, b = J.hand_l * 3;
        let zx = wp[b] - wp[a], zy = wp[b + 1] - wp[a + 1], zz = wp[b + 2] - wp[a + 2]; const l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
        // Facing forward, square to the forearm.
        let yx = -0.35, yy = 0, yz = 0.94; const k = yx * zx + yy * zy + yz * zz; yx -= zx * k; yy -= zy * k; yz -= zz * k; const n = Math.hypot(yx, yy, yz) || 1; yx /= n; yy /= n; yz /= n;
        qBasis(q, yy * zz - yz * zy, yz * zx - yx * zz, yx * zy - yy * zx, yx, yy, yz);
        m.position.set(wp[a], wp[a + 1], wp[a + 2]);
      } else { const j = J[it.on]; pose.bone(j, q); m.position.set(wp[j * 3], wp[j * 3 + 1], wp[j * 3 + 2]); }
      m.rotationQuaternion!.set(q[0], q[1], q[2], q[3]);
    }
  }
}
