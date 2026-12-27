// Slice 17 Stages 3 & 4: Renders thrown burning road flares in 1 draw call via Swarm,
// emits red-orange flame & smoke particles, and submits at most 4 newest flares (oldest dims first) to the moving lights.
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { FLARE_LIGHT_RADIUS, MAX_FLARE_LIGHTS, MAX_FLARES } from '@shared/flares';
import { Cell, type Effects } from './fx';
import { Forge, type V } from './forge';
import type { Stage } from './stage';
import { Swarm } from './swarm';

export interface FlareLike {
  live: boolean;
  x: number;
  y: number;
  z: number;
  ttl: number;
  seq: number;
}

const BODY: V = [0.78, 0.14, 0.1];
const CAP: V = [0.22, 0.22, 0.24];
const TIP: V = [1.0, 0.85, 0.65];

function buildFlareMesh(stage: Stage): Mesh {
  const f = new Forge();
  // Compact road flare stick lying on the tarmac (26 cm long), brass/dark base cap and bright burning tip.
  f.tube([0, 0.035, -0.13], [0, 0.035, 0.09], 0.024, 0.024, 8, BODY);
  f.tube([0, 0.035, -0.145], [0, 0.035, -0.125], 0.027, 0.027, 8, CAP);
  f.tube([0, 0.035, 0.09], [0, 0.035, 0.13], 0.026, 0.018, 8, TIP);
  const m = new Mesh('road-flare', stage.scene);
  const vd = new VertexData();
  const idx = new Uint16Array(f.p.length / 3);
  for (let i = 0; i < idx.length; i++) idx[i] = i;
  vd.positions = new Float32Array(f.p);
  vd.normals = new Float32Array(f.n);
  vd.colors = new Float32Array(f.c);
  vd.indices = idx;
  vd.applyToMesh(m);
  const mat = new StandardMaterial('road-flare-mat', stage.scene);
  mat.emissiveColor = new Color3(0.45, 0.06, 0.04);
  mat.specularColor = new Color3(0.15, 0.15, 0.15);
  m.material = mat;
  m.hasVertexAlpha = false;
  m.isPickable = false;
  return m;
}

export type SubmitFlareLight = (x: number, y: number, z: number, radius: number, r: number, g: number, b: number) => void;

export class FlareView {
  private readonly all: Swarm;
  private readonly fx: Effects;
  private readonly topIdx = new Int8Array(MAX_FLARE_LIGHTS);
  private readonly topSeq = new Float64Array(MAX_FLARE_LIGHTS);
  private readonly stage: Stage;
  private clock = 0;
  private emitAcc = 0;

  constructor(stage: Stage, fx: Effects) {
    this.all = new Swarm(buildFlareMesh(stage), MAX_FLARES);
    this.fx = fx; this.stage = stage;
  }

  update(list: readonly FlareLike[], dt: number, submitLight?: SubmitFlareLight): void {
    this.clock += dt;
    this.emitAcc += dt;
    const emitNow = this.emitAcc >= 0.06;
    if (emitNow) this.emitAcc = 0;

    let topN = 0;
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      if (!f.live || f.ttl <= 0) continue;
      // Deterministic resting yaw from seq so each flare lies naturally on the road.
      const yaw = ((f.seq * 2.39996) % (Math.PI * 2));
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      this.all.add(cy, 0, -sy, 0, 1, 0, sy, 0, cy, f.x, f.y, f.z, 1, 1, 1, 1);

      const fade = Math.min(1, f.ttl / 5);
      const pulse = 0.86 + 0.14 * Math.sin(this.clock * 29 + f.seq * 3.1);
      if (emitNow) {
        const tx = f.x + sy * 0.12, ty = f.y + 0.07, tz = f.z + cy * 0.12;
        // Bright red-white flare core spark + crimson smoke puff.
        this.fx.spawn(Cell.GLOW, true, tx, ty, tz, Math.sin(this.clock * 17 + i) * 0.35, 1.1 + 0.4 * pulse, Math.cos(this.clock * 19 + i) * 0.35, 0.24 * fade, 0.3, 0.16, 1.0, 0.24, 0.12, 0.9, -0.4, 1.5);
        // From far off a glare that keeps its size on the screen, and a column of smoke lit from below: seen half a kilometre away.
        const eye = this.stage.camera.position, far = Math.hypot(f.x - eye.x, f.z - eye.z);
        if (far > 45) {
          const big = Math.min(12, far / 42) * fade;
          this.fx.spawn(Cell.GLOW, true, tx, ty + big * 0.4, tz, 0, 0, 0, big * (0.8 + 0.4 * pulse), 0, 0.12, 1.0, 0.3, 0.14, 0.85);
          this.fx.spawn(Cell.SMOKE, true, tx, ty + 1.5, tz, 0.5, 4.2, 0.2, 1.4, 2.2, 3, 0.75, 0.2, 0.1, 0.42, 0, 0.2);
        }
        this.fx.spawn(Cell.SMOKE, false, tx, ty + 0.08, tz, Math.sin(this.clock * 5 + i) * 0.25, 0.9, Math.cos(this.clock * 4 + i) * 0.25, 0.35, 0.7, 0.7, 0.92, 0.22, 0.18, 0.42, -0.3, 1.2);
      }

      // Track newest MAX_FLARE_LIGHTS (4) for the moving-lights array (oldest dims first).
      let pos = topN < MAX_FLARE_LIGHTS ? topN++ : -1;
      if (pos < 0) {
        if (f.seq <= this.topSeq[MAX_FLARE_LIGHTS - 1]) continue;
        pos = MAX_FLARE_LIGHTS - 1;
      }
      while (pos > 0 && f.seq > this.topSeq[pos - 1]) {
        this.topIdx[pos] = this.topIdx[pos - 1];
        this.topSeq[pos] = this.topSeq[pos - 1];
        pos--;
      }
      this.topIdx[pos] = i;
      this.topSeq[pos] = f.seq;
    }

    this.all.flush();

    if (submitLight) {
      for (let k = 0; k < topN; k++) {
        const f = list[this.topIdx[k]];
        const fade = Math.min(1, f.ttl / 5);
        const rankDim = topN === MAX_FLARE_LIGHTS && k === MAX_FLARE_LIGHTS - 1 ? 0.72 : 1;
        const flicker = (0.9 + 0.1 * Math.sin(this.clock * 31 + f.seq * 4.7)) * fade * rankDim;
        submitLight(f.x, f.y + 0.35, f.z, FLARE_LIGHT_RADIUS, 1.45 * flicker, 0.18 * flicker, 0.12 * flicker);
      }
    }
  }

  dispose(): void {
    this.all.dispose();
  }
}
