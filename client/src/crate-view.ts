// Ground & carried upgrade crates plus dropped mines / falling mortar shells.
// Total draw-call budget: exactly 2 thin-instanced draw calls (1 for crates + tier stripes, 1 for mines + shells + target discs).
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Viewport } from '@babylonjs/core/Maths/math.viewport';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { UP, type Group } from '@shared/upgrades';
import { Forge, type V } from './forge';
import { GROUP_COLORS } from './rig-parts';
import { breathe } from './scenery-material';
import type { Stage } from './stage';
import { Swarm } from './swarm';

export interface CrateLike {
  live: boolean;
  up: number;
  x: number;
  y: number;
  z: number;
  by: number;
  price?: number;
}

export interface MineLike {
  live: boolean;
  x: number;
  y: number;
  z: number;
  t?: number;
  tier?: number;
  /** Mortar shells fall instead of sitting on the ground: total flight seconds (> 0 when falling). */
  falls: number;
}

export interface CrateLabel {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  name: string;
  group: Group;
  tier: number;
  price: number;
  dist: number;
}

const MAX_CRATES = 16;
const MAX_MINES = 12;
const TIER_GOLD: readonly V[] = [
  [0.82, 0.84, 0.88], // tier 1: silver
  [0.98, 0.78, 0.24], // tier 2: gold
  [1.0, 0.44, 0.16],  // tier 3: ember orange
];

const tmpWorld = new Vector3();
const tmpScreen = new Vector3();
const tmpViewport = new Viewport(0, 0, 1, 1);
const tmpId = Matrix.Identity();

export function forgeToMesh(stage: Stage, name: string, f: Forge): Mesh {
  const m = new Mesh(name, stage.scene);
  const vd = new VertexData();
  const idx = new Uint16Array(f.p.length / 3);
  for (let i = 0; i < idx.length; i++) idx[i] = i;
  vd.positions = new Float32Array(f.p);
  vd.normals = new Float32Array(f.n);
  vd.colors = new Float32Array(f.c);
  vd.indices = idx;
  vd.applyToMesh(m);
  const mat = new StandardMaterial(`${name}-mat`, stage.scene);
  mat.specularColor = new Color3(0.12, 0.12, 0.12);
  mat.specularPower = 24;
  breathe(mat, stage.tex);
  m.material = mat;
  m.hasVertexAlpha = false;
  m.receiveShadows = true;
  return m;
}

/** Build a neutral-white strapped crate base mesh (thin-instance color tints it by Group). */
function buildCrateMesh(stage: Stage): Mesh {
  const f = new Forge();
  const base: V = [0.95, 0.95, 0.95];
  const edge: V = [0.58, 0.58, 0.58];
  const dark: V = [0.32, 0.32, 0.34];
  // Main box (centered at y = 0.22 so base sits cleanly at y = 0).
  f.block([0, 0.22, 0], [0.34, 0, 0], [0, 0.21, 0], [0, 0, 0.24], base);
  // Lid rim.
  f.block([0, 0.43, 0], [0.36, 0, 0], [0, 0.03, 0], [0, 0, 0.26], edge);
  // Corner straps & side handles.
  for (const s of [-1, 1]) {
    f.block([s * 0.24, 0.22, 0], [0.025, 0, 0], [0, 0.225, 0], [0, 0, 0.255], dark);
    f.block([s * 0.355, 0.28, 0], [0.015, 0, 0], [0, 0.035, 0], [0, 0, 0.09], edge);
  }
  return forgeToMesh(stage, 'rig-crates', f);
}

/** Build a neutral-white octagonal disc mesh used for mines, stretched shells, and target rings. */
function buildMineMesh(stage: Stage): Mesh {
  const f = new Forge();
  f.tube([0, 0, 0], [0, 0.14, 0], 0.28, 0.24, 8, [0.95, 0.95, 0.95], 0, [0.75, 0.75, 0.75]);
  f.tube([0, 0.14, 0], [0, 0.18, 0], 0.09, 0.07, 6, [1, 1, 1]);
  return forgeToMesh(stage, 'rig-mines', f);
}

export class CrateView {
  private readonly stage: Stage;
  private readonly crates: Swarm;
  private readonly mines: Swarm;
  private clock = 0;
  private disposed = false;

  /** Draw calls owned by this view (always 2). */
  readonly drawCalls = 2;

  constructor(stage: Stage) {
    this.stage = stage;
    // Cap = 1 body + up to 3 tier stripe instances per crate.
    this.crates = new Swarm(buildCrateMesh(stage), MAX_CRATES * 4);
    // Cap = 1 mine/shell + 1 ground pulse ring per slot.
    this.mines = new Swarm(buildMineMesh(stage), MAX_MINES * 2);
  }

  /** How far crate `i` on the ground is turned round now. */
  readonly turn = (i: number): number => this.clock * 0.4 + i * 0.9;

  /**
   * Update all ground/carried crates and dropped mines / falling mortar shells.
   * Zero per-frame heap allocations.
   */
  update(crates: readonly CrateLike[], mines: readonly MineLike[], dt: number): void {
    if (this.disposed) return;
    this.clock += dt;
    const t = this.clock;

    for (let i = 0; i < crates.length; i++) {
      const c = crates[i];
      if (!c.live) continue;
      const up = c.up & 63;
      const def = UP[up];
      if (!def) continue;
      const tier = Math.max(1, Math.min(3, c.up >> 6));
      const carried = c.by >= 0;
      const bob = carried ? 0 : 0.03 * Math.sin(t * 2.8 + i * 1.3);
      const yaw = carried ? 0 : this.turn(i);
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const s = carried ? 0.78 : 1.0;
      const gc = GROUP_COLORS[def.group];
      const yBase = c.y + bob;

      // Main crate instance tinted by Group.
      this.crates.add(
        cy * s, 0, -sy * s,
        0, s, 0,
        sy * s, 0, cy * s,
        c.x, yBase, c.z,
        gc[0], gc[1], gc[2], 1,
      );

      // Tier stripes across the lid (reuses same thin-instance mesh -> still 1 draw call).
      const stripeCol = TIER_GOLD[tier - 1];
      for (let k = 0; k < tier; k++) {
        const off = (k - (tier - 1) * 0.5) * 0.14 * s;
        const sx = cy * off;
        const sz = -sy * off;
        this.crates.add(
          cy * 0.085 * s, 0, -sy * 0.085 * s,
          0, 0.09 * s, 0,
          sy * 0.56 * s, 0, cy * 0.56 * s,
          c.x + sx, yBase + 0.45 * s, c.z + sz,
          stripeCol[0], stripeCol[1], stripeCol[2], 1,
        );
      }
    }
    this.crates.flush();

    for (let i = 0; i < mines.length; i++) {
      const m = mines[i];
      if (!m.live) continue;

      if (m.falls > 0) {
        // Falling mortar shell arc + pulsing ground warning disc.
        const u = Math.min(1, Math.max(0, (m.t ?? 0) / m.falls));
        const arcY = m.y + (1 - u) * (1 - u) * 34;
        const pulse = 0.8 + 0.35 * Math.sin(t * 14 + i);
        // Shell body (stretched vertically).
        this.mines.add(
          0.42, 0, 0,
          0, 2.8, 0,
          0, 0, 0.42,
          m.x, arcY, m.z,
          1.0, 0.52, 0.16, 1,
        );
        // Impact zone ring on the ground.
        const r = (1.6 + u * 2.2) * pulse;
        this.mines.add(
          r, 0, 0,
          0, 0.08, 0,
          0, 0, r,
          m.x, m.y + 0.03, m.z,
          1.0, 0.25 + u * 0.2, 0.12, 1,
        );
      } else {
        // Armed ground mine: amber while arming (0..0.6s), blinking red once armed.
        const arming = (m.t ?? 1) < 0.6;
        const blink = Math.sin(t * (arming ? 18 : 7) + i) > 0;
        const r = arming ? 0.95 : blink ? 1.0 : 0.24;
        const g = arming ? 0.68 : blink ? 0.16 : 0.22;
        const b = arming ? 0.14 : blink ? 0.12 : 0.2;
        const scale = 0.92 + ((m.tier ?? 1) - 1) * 0.12;
        this.mines.add(
          scale, 0, 0,
          0, scale, 0,
          0, 0, scale,
          m.x, m.y + 0.01, m.z,
          r, g, b, 1,
        );
        // Subtle warning halo under armed mine.
        const hr = 1.45 + 0.15 * Math.sin(t * 6 + i);
        this.mines.add(
          hr, 0, 0,
          0, 0.04, 0,
          0, 0, hr,
          m.x, m.y + 0.015, m.z,
          r * 0.45, g * 0.25, b * 0.15, 1,
        );
      }
    }
    this.mines.flush();
  }

  /**
   * Project floating crate labels into screen space for crisp HUD overlays (0 extra GPU draw calls).
   * Reuses entries inside `out` to avoid GC pressure. Returns active label count.
   */
  projectLabels(
    crates: readonly CrateLike[],
    width: number,
    height: number,
    maxDist: number,
    out: CrateLabel[],
  ): number {
    const cam = this.stage.camera;
    const vp = cam.getTransformationMatrix();
    const cx = cam.position.x, cy = cam.position.y, cz = cam.position.z;
    tmpViewport.width = width;
    tmpViewport.height = height;
    let n = 0;

    for (let i = 0; i < crates.length; i++) {
      const c = crates[i];
      if (!c.live || c.by >= 0) continue;
      const dist = Math.hypot(c.x - cx, c.y - cy, c.z - cz);
      if (dist > maxDist) continue;
      const up = c.up & 63;
      const def = UP[up];
      if (!def) continue;

      tmpWorld.set(c.x, c.y + 0.92, c.z);
      Vector3.ProjectToRef(tmpWorld, tmpId, vp, tmpViewport, tmpScreen);
      if (tmpScreen.z < 0 || tmpScreen.z > 1) continue;

      let slot = out[n];
      if (!slot) {
        slot = { x: 0, y: 0, z: 0, sx: 0, sy: 0, name: '', group: 'utility', tier: 1, price: 0, dist: 0 };
        out.push(slot);
      }
      slot.x = c.x; slot.y = c.y + 0.92; slot.z = c.z;
      slot.sx = tmpScreen.x; slot.sy = tmpScreen.y;
      slot.name = def.name;
      slot.group = def.group;
      slot.tier = Math.max(1, Math.min(3, c.up >> 6));
      slot.price = c.price ?? 0;
      slot.dist = dist;
      n++;
    }
    return n;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.crates.dispose();
    this.mines.dispose();
  }
}
