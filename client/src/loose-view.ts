// Slice 17 Stage 2: Renders fallen-off truck body parts (bumper, mirror, door, exhaust, hubcap, tailgate)
// tumbling on the road or carried back to bolt on. 1 draw call via Swarm, zero per-frame allocations.
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Forge, type V } from './forge';
import { breathe } from './scenery-material';
import type { Stage } from './stage';
import { Swarm } from './swarm';

export interface LoosePartLike {
  live: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Bitmask value from PartBit (1=bumper, 2/4=mirror, 8/16=door, 32=exhaust, 64=hubcap, 128=tailgate). */
  part?: number;
  partBit?: number;
  by: number;
}

const MAX_LOOSE = 12;
const METAL: V = [0.46, 0.44, 0.4];
const RUST: V = [0.48, 0.3, 0.2];
const DARK: V = [0.18, 0.19, 0.2];

function buildPartMesh(stage: Stage): Mesh {
  const f = new Forge();
  // Base bevelled stamped metal panel with welded ribs & bolt tabs — scaled per part kind via instance matrix.
  f.block([0, 0.12, 0], [0.5, 0, 0], [0, 0.08, 0], [0, 0, 0.5], METAL);
  f.block([0, 0.2, 0], [0.44, 0, 0], [0, 0.03, 0], [0, 0, 0.44], RUST);
  f.block([-0.38, 0.12, 0], [0.06, 0, 0], [0, 0.1, 0], [0, 0, 0.38], DARK);
  f.block([0.38, 0.12, 0], [0.06, 0, 0], [0, 0.1, 0], [0, 0, 0.38], DARK);
  const m = new Mesh('loose-truck-part', stage.scene);
  const vd = new VertexData();
  const idx = new Uint16Array(f.p.length / 3);
  for (let i = 0; i < idx.length; i++) idx[i] = i;
  vd.positions = new Float32Array(f.p);
  vd.normals = new Float32Array(f.n);
  vd.colors = new Float32Array(f.c);
  vd.indices = idx;
  vd.applyToMesh(m);
  const mat = new StandardMaterial('loose-truck-part-mat', stage.scene);
  mat.specularColor = new Color3(0.22, 0.22, 0.22);
  mat.specularPower = 28;
  breathe(mat, stage.tex);
  m.material = mat;
  m.hasVertexAlpha = false;
  m.receiveShadows = true;
  m.isPickable = false;
  return m;
}

/** Per-PartBit visual scale [sx, sy, sz] and tint [r, g, b] so every fallen bit reads distinctly on the asphalt. */
function shapeFor(bit: number, out: Float32Array): void {
  if (bit === 1) { // BUMPER: wide steel bar
    out[0] = 1.9; out[1] = 0.7; out[2] = 0.32; out[3] = 0.55; out[4] = 0.54; out[5] = 0.52;
  } else if (bit === 2 || bit === 4) { // MIRROR_L / MIRROR_R
    out[0] = 0.32; out[1] = 0.42; out[2] = 0.24; out[3] = 0.35; out[4] = 0.38; out[5] = 0.42;
  } else if (bit === 8 || bit === 16) { // DOOR_L / DOOR_R: broad painted cab door
    out[0] = 0.95; out[1] = 0.38; out[2] = 1.15; out[3] = 0.76; out[4] = 0.7; out[5] = 0.54;
  } else if (bit === 32) { // EXHAUST: long narrow dark pipe
    out[0] = 0.22; out[1] = 0.48; out[2] = 1.45; out[3] = 0.4; out[4] = 0.32; out[5] = 0.26;
  } else if (bit === 64) { // HUBCAP: compact bright disc
    out[0] = 0.45; out[1] = 0.3; out[2] = 0.45; out[3] = 0.82; out[4] = 0.84; out[5] = 0.86;
  } else { // TAILGATE (128): wide flat tailgate panel
    out[0] = 1.7; out[1] = 0.35; out[2] = 0.65; out[3] = 0.72; out[4] = 0.66; out[5] = 0.5;
  }
}

export class LoosePartView {
  private readonly all: Swarm;
  private readonly scratch = new Float32Array(6);

  constructor(stage: Stage) {
    this.all = new Swarm(buildPartMesh(stage), MAX_LOOSE);
  }

  update(list: readonly LoosePartLike[], at?: (id: number) => { x: number; y: number; z: number; yaw: number } | undefined): void {
    const sc = this.scratch;
    for (let i = 0; i < list.length; i++) {
      const lp = list[i];
      if (!lp.live) continue;
      let x = lp.x, y = lp.y, z = lp.z, yaw = lp.yaw;
      if (lp.by >= 0 && at) {
        const carrier = at(lp.by);
        if (carrier) {
          const cy = Math.cos(carrier.yaw), sy = Math.sin(carrier.yaw);
          x = carrier.x + sy * 0.55;
          y = carrier.y + 0.95;
          z = carrier.z + cy * 0.55;
          yaw = carrier.yaw;
        }
      }
      shapeFor(lp.partBit ?? lp.part ?? 1, sc);
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      this.all.add(
        cy * sc[0], 0, -sy * sc[0],
        0, sc[1], 0,
        sy * sc[2], 0, cy * sc[2],
        x, y, z,
        sc[3], sc[4], sc[5], 1,
      );
    }
    this.all.flush();
  }

  dispose(): void {
    this.all.dispose();
  }
}
