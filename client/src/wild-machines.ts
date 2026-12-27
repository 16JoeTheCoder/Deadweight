// Wild machines (PICKER flying claw drone, HOUND quadrupedal scrap dog) and distinct 40 m
// readable silhouettes/overlays for the 3 new dead (SHAMBLER, GASBAG, RIOT).
// Exactly 3 thin-instanced draw calls total via Swarm.
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { Cell, type Effects } from './fx';
import { Forge, type V } from './forge';
import { attachEnemyRim } from './outline';
import { breathe } from './scenery-material';
import type { Stage } from './stage';
import { Swarm } from './swarm';

export const ZKindNew = {
  SHAMBLER: 5,
  GASBAG: 6,
  RIOT: 7,
  PICKER: 8,
  HOUND: 9,
} as const;

export interface EnemySlotView {
  present: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  kind: number;
  state: number;
  mask: number;
}

const MAX_PICKERS = 48;
const MAX_HOUNDS = 64;
const MAX_OVERLAYS = 256;

const WHITE: V = [0.96, 0.96, 0.96];
const MID: V = [0.68, 0.68, 0.7];
const DARK_TINT: V = [0.28, 0.28, 0.3];

const box = (f: Forge, x: number, y: number, z: number, sx: number, sy: number, sz: number, col: V): void => {
  f.block([x, y, z], [sx * 0.5, 0, 0], [0, sy * 0.5, 0], [0, 0, sz * 0.5], col);
};

function forgeSwarmMesh(stage: Stage, name: string, f: Forge): Mesh {
  const m = new Mesh(name, stage.scene);
  const vd = new VertexData();
  const verts = f.p.length / 3;
  const idx = new Uint16Array(verts);
  for (let i = 0; i < verts; i++) idx[i] = i;
  vd.positions = new Float32Array(f.p);
  vd.normals = new Float32Array(f.n);
  vd.colors = new Float32Array(f.c);
  vd.indices = idx;
  vd.applyToMesh(m);
  const mat = new StandardMaterial(`${name}-mat`, stage.scene);
  mat.specularColor = new Color3(0.12, 0.12, 0.12);
  mat.specularPower = 24;
  breathe(mat, stage.tex);
  attachEnemyRim(mat, [1.0, 0.32, 0.12], 0.95);
  m.material = mat;
  m.hasVertexAlpha = false;
  m.receiveShadows = true;
  return m;
}

/** PICKER: hovering quad-rotor salvage drone with hanging pincer claws. */
function buildPickerMesh(stage: Stage): Mesh {
  const f = new Forge();
  // Central armored pod.
  box(f, 0, 0, 0, 0.82, 0.36, 0.92, WHITE);
  // Forward sensor bezel.
  box(f, 0, -0.02, 0.48, 0.38, 0.16, 0.14, DARK_TINT);
  // 4 diagonal outrigger rotor arms + rotor shroud rings.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      f.tube([sx * 0.32, 0.08, sz * 0.32], [sx * 0.92, 0.16, sz * 0.82], 0.07, 0.06, 5, DARK_TINT);
      f.tube([sx * 0.92, 0.12, sz * 0.82], [sx * 0.92, 0.24, sz * 0.82], 0.34, 0.32, 8, MID, 0, DARK_TINT);
    }
  }
  // Articulated hanging claw pincers underneath.
  for (const s of [-1, 1]) {
    f.tube([s * 0.22, -0.18, 0.05], [s * 0.34, -0.62, 0.14], 0.06, 0.05, 5, MID);
    f.tube([s * 0.34, -0.62, 0.14], [s * 0.14, -0.96, 0.22], 0.055, 0.025, 5, WHITE);
  }
  return forgeSwarmMesh(stage, 'wm-pickers', f);
}

/** HOUND: low quadrupedal scrap dog with angled snout and four hydraulic legs. */
function buildHoundMesh(stage: Stage): Mesh {
  const f = new Forge();
  // Low armored spine chassis.
  box(f, 0, 0.48, 0, 0.46, 0.34, 1.18, WHITE);
  box(f, 0, 0.68, -0.18, 0.3, 0.12, 0.52, MID);
  // Snout / jaw head angled slightly forward (+Z).
  box(f, 0, 0.58, 0.72, 0.28, 0.24, 0.46, WHITE);
  box(f, 0, 0.46, 0.82, 0.22, 0.08, 0.32, DARK_TINT);
  // Four hydraulic legs reaching down to ground.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const z0 = sz * 0.44;
      f.tube([sx * 0.22, 0.44, z0], [sx * 0.32, 0.24, z0 - 0.1 * sz], 0.075, 0.06, 5, MID);
      f.tube([sx * 0.32, 0.24, z0 - 0.1 * sz], [sx * 0.28, 0, z0 + 0.06 * sz], 0.055, 0.045, 5, DARK_TINT);
    }
  }
  // Stubby whip antenna tail.
  f.tube([0, 0.56, -0.58], [0, 0.86, -0.84], 0.035, 0.015, 4, DARK_TINT);
  return forgeSwarmMesh(stage, 'wm-hounds', f);
}

/** Neutral white unit shape reused for Shambler humps, pulsing Gasbag sacs, and Riot shields/visors. */
function buildOverlayMesh(stage: Stage): Mesh {
  const f = new Forge();
  box(f, 0, 0, 0, 1, 1, 1, WHITE);
  return forgeSwarmMesh(stage, 'wm-overlays', f);
}

/** Emit a billowing corrosive yellow-green cloud burst (for Gasbag death/rupture). */
export function gasCloud(x: number, y: number, z: number, fx: Effects, count = 16): void {
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + Math.random() * 0.5;
    const sp = 0.8 + Math.random() * 2.6;
    fx.spawn(
      Cell.SMOKE + (i & 1), false,
      x + Math.cos(a) * 0.4, y + 0.8 + Math.random() * 0.7, z + Math.sin(a) * 0.4,
      Math.cos(a) * sp, 0.6 + Math.random() * 1.4, Math.sin(a) * sp,
      0.85 + Math.random() * 0.55, 1.9, 1.8 + Math.random() * 1.3,
      0.62, 0.86, 0.16, 0.62, -0.25, 0.9,
    );
  }
}

/** Emit low dust kickup behind a sprinting scrap Hound. */
export function houndDust(x: number, y: number, z: number, fx: Effects): void {
  fx.spawn(
    Cell.SMOKE, false,
    x + (Math.random() - 0.5) * 0.35, y + 0.08, z + (Math.random() - 0.5) * 0.35,
    (Math.random() - 0.5) * 0.8, 0.5 + Math.random() * 0.5, (Math.random() - 0.5) * 0.8,
    0.26 + Math.random() * 0.16, 0.9, 0.55 + Math.random() * 0.35,
    0.72, 0.6, 0.44, 0.32, 0.1, 1.1,
  );
}

export class WildMachines {
  private readonly pickers: Swarm;
  private readonly hounds: Swarm;
  private readonly overlays: Swarm;
  private clock = 0;
  private disposed = false;

  /** Total draw calls owned by this module (always 3). */
  readonly drawCalls = 3;

  constructor(stage: Stage) {
    this.pickers = new Swarm(buildPickerMesh(stage), MAX_PICKERS);
    this.hounds = new Swarm(buildHoundMesh(stage), MAX_HOUNDS);
    this.overlays = new Swarm(buildOverlayMesh(stage), MAX_OVERLAYS);
  }

  /**
   * Update all wild machines and distinct overlays for the 3 new dead.
   * Zero per-frame heap allocations.
   */
  update(zombies: readonly EnemySlotView[], track: 'desert' | 'europe', dt: number): void {
    if (this.disposed) return;
    this.clock += dt;
    const t = this.clock;
    const isEurope = track === 'europe';

    // Track-appropriate palettes so machines match their biome while staying sharp at 40 m.
    const pickerR = isEurope ? 0.46 : 0.72;
    const pickerG = isEurope ? 0.5 : 0.44;
    const pickerB = isEurope ? 0.44 : 0.24;

    const houndR = isEurope ? 0.32 : 0.54;
    const houndG = isEurope ? 0.35 : 0.4;
    const houndB = isEurope ? 0.38 : 0.26;

    for (let i = 0; i < zombies.length; i++) {
      const z = zombies[i];
      if (!z.present) continue;
      const k = z.kind;
      if (k < ZKindNew.SHAMBLER || k > ZKindNew.HOUND) continue;

      const c = Math.cos(z.yaw);
      const s = Math.sin(z.yaw);

      if (k === ZKindNew.PICKER) {
        const hover = 2.45 + 0.28 * Math.sin(t * 3.4 + i * 1.1);
        const tilt = 0.08 * Math.sin(t * 2.2 + i);
        const ct = Math.cos(tilt);
        this.pickers.add(
          c, 0, -s,
          s * tilt, ct, c * tilt,
          s, -tilt, c,
          z.x, z.y + hover, z.z,
          pickerR, pickerG, pickerB, 1,
        );
      } else if (k === ZKindNew.HOUND) {
        const bound = Math.abs(Math.sin(t * 9.5 + i * 1.7)) * 0.11;
        this.hounds.add(
          c, 0, -s,
          0, 1, 0,
          s, 0, c,
          z.x, z.y + bound, z.z,
          houndR, houndG, houndB, 1,
        );
      } else if (k === ZKindNew.SHAMBLER) {
        // Bulky hunched shoulder/back hump readable from afar.
        this.overlays.add(
          c * 1.08, 0, -s * 1.08,
          0, 0.72, 0,
          s * 0.76, 0, c * 0.76,
          z.x - s * 0.14, z.y + 1.38, z.z - c * 0.14,
          isEurope ? 0.36 : 0.48, isEurope ? 0.38 : 0.42, isEurope ? 0.35 : 0.32, 1,
        );
      } else if (k === ZKindNew.GASBAG) {
        // Pulsing corrosive green-yellow sac on torso/chest.
        const pulse = 0.92 + 0.16 * Math.sin(t * 4.8 + i * 1.3);
        const sx = 0.86 * pulse;
        const sy = 0.88 * pulse;
        const sz = 0.78 * pulse;
        this.overlays.add(
          c * sx, 0, -s * sx,
          0, sy, 0,
          s * sz, 0, c * sz,
          z.x + s * 0.12, z.y + 1.12, z.z + c * 0.12,
          0.66, 0.92, 0.18, 1,
        );
      } else if (k === ZKindNew.RIOT) {
        // Tall frontal riot shield slab.
        this.overlays.add(
          c * 0.78, 0, -s * 0.78,
          0, 1.32, 0,
          s * 0.09, 0, c * 0.09,
          z.x + s * 0.56, z.y + 0.96, z.z + c * 0.56,
          0.22, 0.27, 0.33, 1,
        );
        // Bright cyan frontal visor bar at head height.
        this.overlays.add(
          c * 0.34, 0, -s * 0.34,
          0, 0.1, 0,
          s * 0.08, 0, c * 0.08,
          z.x + s * 0.18, z.y + 1.62, z.z + c * 0.18,
          0.32, 0.82, 0.98, 1,
        );
      }
    }

    this.pickers.flush();
    this.hounds.flush();
    this.overlays.flush();
  }

  /** FX helper for Gasbag corrosive bursts. */
  gasBurst(x: number, y: number, z: number, fx: Effects): void {
    gasCloud(x, y, z, fx);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.pickers.dispose();
    this.hounds.dispose();
    this.overlays.dispose();
  }
}
