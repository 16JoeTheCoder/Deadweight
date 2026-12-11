import { Color3, Mesh, MeshBuilder, TransformNode, Vector3 } from '@babylonjs/core';
import { ALL_LIMB_BITS, LimbBit } from '@shared/contracts';
import { flatMaterial } from '../core/Arena';
import type { World } from '../core/World';

type V3 = [number, number, number];
type Tone = 'armor' | 'frame' | 'glow' | 'trim';

interface Deco {
  size: V3;
  at: V3;
  tone: Tone;
  rot?: V3;
}
interface PartBlueprint {
  parent: 'hips' | LimbBit;
  size: V3;
  at: V3;
  tone: Tone;
  deco: Deco[];
}

export const HIP_HEIGHT = 1.0;

const arm = (side: 1 | -1): PartBlueprint => ({
  parent: LimbBit.TORSO, size: [0.16, 0.8, 0.18], at: [0.43 * side, -0.12, 0], tone: 'frame',
  deco: [
    { size: [0.2, 0.34, 0.22], at: [0, -0.2, 0], tone: 'armor' },
    { size: [0.18, 0.14, 0.2], at: [0, -0.45, 0.01], tone: 'trim' },
  ],
});
const leg = (side: 1 | -1): PartBlueprint => ({
  parent: 'hips', size: [0.22, 0.98, 0.24], at: [0.17 * side, -0.5, 0], tone: 'frame',
  deco: [
    { size: [0.27, 0.36, 0.3], at: [0, 0.22, 0], tone: 'armor' },
    { size: [0.28, 0.42, 0.32], at: [0, -0.24, 0], tone: 'armor' },
    { size: [0.28, 0.12, 0.42], at: [0, -0.43, 0.07], tone: 'trim' },
  ],
});
const shoulder = (side: 1 | -1): PartBlueprint => ({
  parent: LimbBit.TORSO, size: [0.32, 0.18, 0.36], at: [0.46 * side, 0.34, 0], tone: 'armor',
  deco: [{ size: [0.14, 0.2, 0.3], at: [0.12 * side, 0.1, 0], tone: 'trim', rot: [0, 0, -0.5 * side] }],
});
const armPlate = (side: 1 | -1): PartBlueprint => ({
  parent: side < 0 ? LimbBit.ARM_L : LimbBit.ARM_R, size: [0.07, 0.34, 0.26], at: [0.14 * side, -0.2, 0], tone: 'trim',
  deco: [],
});

const BLUEPRINT: Record<LimbBit, PartBlueprint> = {
  [LimbBit.TORSO]: {
    parent: 'hips', size: [0.46, 0.66, 0.3], at: [0, 0.36, 0], tone: 'frame',
    deco: [
      { size: [0.66, 0.3, 0.36], at: [0, 0.15, 0], tone: 'armor' },
      { size: [0.38, 0.16, 0.3], at: [0, -0.3, 0], tone: 'trim' },
    ],
  },
  [LimbBit.HEAD]: {
    parent: LimbBit.TORSO, size: [0.27, 0.27, 0.29], at: [0, 0.48, 0], tone: 'armor',
    deco: [
      { size: [0.23, 0.05, 0.03], at: [0, 0.02, 0.15], tone: 'glow' },
      { size: [0.04, 0.2, 0.22], at: [0, 0.19, -0.02], tone: 'trim' },
      { size: [0.03, 0.24, 0.05], at: [0.13, 0.14, 0.06], tone: 'trim', rot: [0, 0, -0.5] },
      { size: [0.03, 0.24, 0.05], at: [-0.13, 0.14, 0.06], tone: 'trim', rot: [0, 0, 0.5] },
    ],
  },
  [LimbBit.ARM_L]: arm(-1),
  [LimbBit.ARM_R]: arm(1),
  [LimbBit.LEG_L]: leg(-1),
  [LimbBit.LEG_R]: leg(1),
  [LimbBit.PLATE_SH_L]: shoulder(-1),
  [LimbBit.PLATE_SH_R]: shoulder(1),
  [LimbBit.PLATE_CHEST]: {
    parent: LimbBit.TORSO, size: [0.52, 0.38, 0.08], at: [0, 0.07, 0.23], tone: 'armor',
    deco: [{ size: [0.13, 0.13, 0.03], at: [0, 0.02, 0.05], tone: 'glow', rot: [0, 0, Math.PI / 4] }],
  },
  [LimbBit.PLATE_BACK]: {
    parent: LimbBit.TORSO, size: [0.5, 0.44, 0.09], at: [0, 0.04, -0.23], tone: 'armor',
    deco: [{ size: [0.1, 0.36, 0.1], at: [0, 0, -0.07], tone: 'trim' }],
  },
  [LimbBit.PLATE_ARM_L]: armPlate(-1),
  [LimbBit.PLATE_ARM_R]: armPlate(1),
};
/** Parents before children. */
const BUILD_ORDER = [LimbBit.TORSO, ...ALL_LIMB_BITS.filter((b) => b !== LimbBit.TORSO)];

export interface RigPart {
  bit: LimbBit;
  mesh: Mesh;
  size: Vector3;
}

export interface RobotRig {
  /** Origin at the feet; yaw is applied here. */
  root: TransformNode;
  hips: TransformNode;
  parts: Map<LimbBit, RigPart>;
  hands: { left: TransformNode; right: TransformNode };
}

/** Low-poly robot knight built from boxes. All scaling stays 1 so parts detach cleanly. */
export function buildRobotRig(world: World, id: string, accent: Color3): RobotRig {
  const tones = {
    armor: flatMaterial(world, `armor-${accent.toHexString()}`, accent),
    frame: flatMaterial(world, 'frame', new Color3(0.14, 0.15, 0.17)),
    trim: flatMaterial(world, 'trim', new Color3(0.72, 0.74, 0.78)),
    glow: flatMaterial(world, 'glow', new Color3(0.3, 0.9, 1), 0.9),
  };
  const box = (name: string, [width, height, depth]: V3, tone: Tone) => {
    const m = MeshBuilder.CreateBox(name, { width, height, depth }, world.scene);
    m.material = tones[tone];
    return m;
  };

  const root = new TransformNode(`${id}-rig`, world.scene);
  const hips = new TransformNode(`${id}-hips`, world.scene);
  hips.parent = root;
  hips.position.y = HIP_HEIGHT;

  const parts = new Map<LimbBit, RigPart>();
  for (const bit of BUILD_ORDER) {
    const bp = BLUEPRINT[bit];
    const mesh = box(`${id}-p${bit}`, bp.size, bp.tone);
    mesh.parent = bp.parent === 'hips' ? hips : parts.get(bp.parent)!.mesh;
    mesh.position.set(...bp.at);
    mesh.metadata = { entityId: id, bit };
    bp.deco.forEach((d, i) => {
      const child = box(`${mesh.name}-d${i}`, d.size, d.tone);
      child.parent = mesh;
      child.position.set(...d.at);
      if (d.rot) child.rotation.set(...d.rot);
      child.metadata = mesh.metadata;
    });
    parts.set(bit, { bit, mesh, size: new Vector3(...bp.size) });
  }

  /** Weapon grip, raised and pulled inward so the gun shows in first person. */
  const hand = (bit: LimbBit, inward: number) => {
    const h = new TransformNode(`${id}-hand${bit}`, world.scene);
    h.parent = parts.get(bit)!.mesh;
    h.position.set(inward, 0.2, 0.7);
    return h;
  };
  return { root, hips, parts, hands: { left: hand(LimbBit.ARM_L, 0.22), right: hand(LimbBit.ARM_R, -0.22) } };
}
