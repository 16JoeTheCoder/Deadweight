// Slice 17 Stage 3 item 10b: Cheap retroreflective eye-shine on the far crowd at night.
// When headlights or the searchlight sweep toward sleeping or stalking dead, their eyes catch the light first.
// One single additive draw call via Swarm, zero per-frame allocations.
import { Constants } from '@babylonjs/core/Engines/constants';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { ZOMBIE_SLOTS } from '@shared/horde';
import { Forge, type V } from './forge';
import type { Stage } from './stage';
import { Swarm } from './swarm';

export interface EyeTarget {
  x: number;
  y: number;
  z: number;
  yaw: number;
  hasHead: boolean;
  scale: number;
}

const EYE_COL: V = [1.0, 0.96, 0.72];

function buildEyePairMesh(stage: Stage): Mesh {
  const f = new Forge();
  // Two tiny retroreflective dots spaced 7 cm apart on local +Z face (facing outward).
  const r = 0.024;
  for (const sx of [-0.036, 0.036]) {
    f.quad(
      [sx - r, -r, 0.08],
      [sx + r, -r, 0.08],
      [sx + r, r, 0.08],
      [sx - r, r, 0.08],
      EYE_COL, 0, [0, 0, 1],
    );
  }
  const m = new Mesh('crowd-eyeshine', stage.scene);
  const vd = new VertexData();
  const idx = new Uint16Array(f.p.length / 3);
  for (let i = 0; i < idx.length; i++) idx[i] = i;
  vd.positions = new Float32Array(f.p);
  vd.normals = new Float32Array(f.n);
  vd.colors = new Float32Array(f.c);
  vd.indices = idx;
  vd.applyToMesh(m);
  const mat = new StandardMaterial('crowd-eyeshine-mat', stage.scene);
  mat.disableLighting = true;
  mat.emissiveColor = new Color3(1.0, 0.92, 0.55);
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mat.fogEnabled = false;
  mat.alphaMode = Constants.ALPHA_ADD;
  m.material = mat;
  m.hasVertexAlpha = false;
  m.isPickable = false;
  return m;
}

export class EyeShine {
  private readonly all: Swarm;

  constructor(stage: Stage) {
    this.all = new Swarm(buildEyePairMesh(stage), ZOMBIE_SLOTS);
  }

  /**
   * Draw eye-shine pairs for zombies caught in a forward beam (headlights or searchlight) at dusk/night.
   * `beamX/Y/Z`: beam origin; `dirX/Z`: unit horizontal beam direction; `cosCone`: cosine of half-cone;
   * `maxDist`: reach (e.g. 75 m); `night`: 0 (day) to 1 (night).
   */
  update(
    targets: readonly EyeTarget[],
    count: number,
    beamX: number, beamZ: number,
    dirX: number, dirZ: number,
    cosCone: number,
    maxDist: number,
    night: number,
  ): void {
    if (night < 0.18 || count <= 0) {
      this.all.flush();
      return;
    }
    const maxD2 = maxDist * maxDist;
    const minD2 = 16; // Don't float dots on top of close-up mid-LOD faces (< 4 m).
    for (let i = 0; i < count; i++) {
      const z = targets[i];
      if (!z.hasHead) continue;
      const dx = z.x - beamX, dz = z.z - beamZ;
      const d2 = dx * dx + dz * dz;
      if (d2 > maxD2 || d2 < minD2) continue;
      const d = Math.sqrt(d2);
      const nx = dx / d, nz = dz / d;
      const inBeam = nx * dirX + nz * dirZ;
      if (inBeam < cosCone) continue;
      // Eyes only reflect when looking roughly back toward the light source (within ~110 deg).
      const fx = Math.sin(z.yaw), fz = Math.cos(z.yaw);
      const facing = -(fx * nx + fz * nz);
      if (facing < -0.25) continue;
      const beamFade = Math.min(1, (inBeam - cosCone) / Math.max(0.05, 1 - cosCone));
      const distFade = 1 - d / maxDist;
      const glow = night * beamFade * (0.45 + 0.55 * distFade) * (0.4 + 0.6 * Math.max(0, facing));
      if (glow < 0.08) continue;
      // Face the eye pair directly toward the beam origin so it never clips edge-on.
      const rx = -nz, rz = nx;
      const s = z.scale;
      this.all.add(
        rx * s, 0, rz * s,
        0, s, 0,
        -nx * s, 0, -nz * s,
        z.x, z.y + 1.56 * s, z.z,
        glow * 1.1, glow * 0.95, glow * 0.55, 1,
      );
    }
    this.all.flush();
  }

  dispose(): void {
    this.all.dispose();
  }
}
