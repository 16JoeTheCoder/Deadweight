// Per-truck visual rig: single merged upgrade/body-kit mesh, pooled mount highlight rings,
// habit marks (cradle mat, turbo glow, ram scars), and weld/weapon FX hooks.
import { Constants } from '@babylonjs/core/Engines/constants';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { MODEL_Y, MODEL_Z, TRUCK_SCALE } from '@shared/truck';
import { HABITS, Habit, LOOKS, MOUNTS, MOUNT_AT, Mount, Up, fits, habit, power, upAt } from '@shared/upgrades';
import { Cell, type Effects } from './fx';
import { BARE, Forge, mix, type V } from './forge';
import { GROUP_COLORS, buildRigGeometry } from './rig-parts';
import { UP } from '@shared/upgrades';
import type { Stage } from './stage';
import { TruckModules, type ModuleSyncParams } from './truck-modules';

export interface TruckRigOptions {
  /** Set true if `parent` is at the truck's physics centre instead of `pickup.root`. */
  physicsSpace?: boolean;
}

const RING_SEGS = 18;
const RING_R_IN = 0.24;
const RING_R_OUT = 0.34;
const RING_MAT_FLOATS = MOUNTS * 16;
const RING_COL_FLOATS = MOUNTS * 4;
const tmpPos = new Vector3();

/** Build a flat glowing mount ring mesh in local XZ plane. */
function makeRingMesh(stage: Stage, parent: TransformNode, mat: StandardMaterial): Mesh {
  const f = new Forge();
  const col: V = [1, 1, 1];
  for (let i = 0; i < RING_SEGS; i++) {
    const a0 = (i / RING_SEGS) * Math.PI * 2;
    const a1 = ((i + 1) / RING_SEGS) * Math.PI * 2;
    const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
    f.quad(
      [c0 * RING_R_IN, 0, s0 * RING_R_IN],
      [c0 * RING_R_OUT, 0, s0 * RING_R_OUT],
      [c1 * RING_R_OUT, 0, s1 * RING_R_OUT],
      [c1 * RING_R_IN, 0, s1 * RING_R_IN],
      col, 0, [0, 1, 0],
    );
  }
  const mesh = new Mesh('rig-rings', stage.scene);
  const vd = new VertexData();
  const idx = new Uint16Array(f.p.length / 3);
  for (let i = 0; i < idx.length; i++) idx[i] = i;
  vd.positions = new Float32Array(f.p);
  vd.normals = new Float32Array(f.n);
  vd.colors = new Float32Array(f.c);
  vd.indices = idx;
  vd.applyToMesh(mesh);
  mesh.material = mat;
  mesh.parent = parent;
  mesh.hasVertexAlpha = false;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.doNotSyncBoundingInfo = true;
  return mesh;
}

/** Build the tiny habit-marks mesh (padded cradle mat, turbo glow collar, bent bumper rebar). */
function buildHabitMesh(stage: Stage, parent: TransformNode, downLv: number, ocLv: number, ramLv: number, physicsSpace: boolean): Mesh | null {
  if (!downLv && !ocLv && !ramLv) return null;
  const f = new Forge();
  const K = TRUCK_SCALE;
  const oy = physicsSpace ? MODEL_Y : 0;
  const oz = physicsSpace ? MODEL_Z : 0;
  const b = (x: number, y: number, z: number, sx: number, sy: number, sz: number, col: V): void => {
    f.block([x * K, y * K + oy, z * K + oz], [sx * 0.5 * K, 0, 0], [0, sy * 0.5 * K, 0], [0, 0, sz * 0.5 * K], col);
  };
  if (downLv > 0) {
    // Padded cradle mat draped across the dashboard shelf.
    const cloth: V = mix([0.46, 0.24, 0.16], [0.72, 0.58, 0.24], (downLv - 1) * 0.4);
    b(0, 1.155, 0.54, 1.24, 0.03 + downLv * 0.012, 0.28, cloth);
    if (downLv >= 2) {
      b(-0.48, 1.18, 0.54, 0.16, 0.03, 0.22, [0.85, 0.82, 0.72]);
      b(0.48, 1.18, 0.54, 0.16, 0.03, 0.22, [0.85, 0.82, 0.72]);
    }
  }
  if (ocLv > 0) {
    // Heat-discoloured glowing collar near the exhaust/turbo flanks.
    const glow: V = [1.0, 0.45 + ocLv * 0.08, 0.12];
    b(0.98, 0.9, -0.78, 0.09, 0.14 + ocLv * 0.04, 0.18, glow);
    b(-0.98, 0.9, -0.78, 0.09, 0.14 + ocLv * 0.04, 0.18, glow);
  }
  if (ramLv > 0) {
    // Welded scrap rebar patches & bent brace across the nose.
    b(-0.22, 0.5, 2.6, 0.58 + ramLv * 0.12, 0.055, 0.06, [0.42, 0.24, 0.14]);
    if (ramLv >= 2) b(0.32, 0.62, 2.58, 0.42, 0.05, 0.05, BARE);
    if (ramLv >= 3) b(-0.56, 0.74, 2.56, 0.28, 0.16, 0.04, [0.35, 0.2, 0.12]);
  }
  return f.mesh(stage, 'rig-habits', parent);
}

export class TruckRig {
  readonly modules: TruckModules;
  private readonly stage: Stage;
  private readonly parent: TransformNode;
  private readonly physicsSpace: boolean;
  private readonly mesh: Mesh;
  private readonly ringMesh: Mesh;
  private readonly ringMat: StandardMaterial;
  private readonly ringMatrices = new Float32Array(RING_MAT_FLOATS);
  private readonly ringColors = new Float32Array(RING_COL_FLOATS);
  private readonly prevKit = new Uint8Array(MOUNTS);
  private readonly prevLooks = new Uint8Array(LOOKS);
  private readonly prevHabits = new Uint8Array(HABITS);
  private readonly skipStreamed = (up: number, mount: number): boolean => this.modules.readyFor(up, mount);
  private habitMesh: Mesh | null = null;
  private hasRig = false;
  private initialized = false;
  private prevModVer = -1;
  private lod = -1;
  private clock = 0;
  private flashMount = -1;
  private flashT = 0;
  private radioLevel = 0;
  private disposed = false;

  /** Current radio knob level (0..3). */
  get radio(): number { return this.radioLevel; }
  /** Active LOD (0 near, 1 mid, 2 far). */
  get currentLod(): number { return this.lod < 0 ? 0 : this.lod; }
  /** Triangle count of the currently built merged upgrade mesh. */
  get triangles(): number { return this.hasRig ? Math.floor(this.mesh.getTotalIndices() / 3) : 0; }
  /** Live draw calls used by streamed 3D truck modules on this rig. */
  get moduleDrawCalls(): number { return this.modules.drawCalls(); }

  constructor(stage: Stage, parent: TransformNode, opts: TruckRigOptions = {}) {
    this.stage = stage;
    this.parent = parent;
    this.physicsSpace = Boolean(opts.physicsSpace);
    this.modules = new TruckModules(stage, parent, this.physicsSpace);

    this.mesh = new Mesh('rig-merged', stage.scene);
    this.mesh.parent = parent;
    this.mesh.material = stage.solid;
    this.mesh.hasVertexAlpha = false;
    this.mesh.isPickable = false;
    this.mesh.receiveShadows = true;
    this.mesh.setEnabled(false);

    const rm = new StandardMaterial('rig-ring-mat', stage.scene);
    rm.disableLighting = true;
    rm.emissiveColor = Color3.White();
    rm.backFaceCulling = false;
    rm.disableDepthWrite = true;
    rm.alphaMode = Constants.ALPHA_ADD;
    rm.alpha = 0.85;
    rm.fogEnabled = false;
    this.ringMat = rm;

    this.ringMesh = makeRingMesh(stage, parent, rm);
    this.ringMesh.thinInstanceSetBuffer('matrix', this.ringMatrices, 16, false);
    this.ringMesh.thinInstanceSetBuffer('color', this.ringColors, 4, false);
    this.ringMesh.thinInstanceCount = 1;
    this.ringMesh.setEnabled(false);
  }

  /** Trigger a bright weld flash & mount pulse on `mount`. */
  flash(mount: number): void {
    if (mount < 0 || mount >= MOUNTS) return;
    this.flashMount = mount;
    this.flashT = 0.55;
  }

  /** Spawn weld sparks at `mount` if an Effects system is available. */
  weldSparks(mount: number, fx: Effects): void {
    if (mount < 0 || mount >= MOUNTS) return;
    this.mountWorld(mount, tmpPos);
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.4 + Math.random() * 2.8;
      fx.spawn(
        Cell.GLOW, true,
        tmpPos.x, tmpPos.y + 0.1, tmpPos.z,
        Math.cos(a) * sp, 1.5 + Math.random() * 2.6, Math.sin(a) * sp,
        0.16 + Math.random() * 0.1, -0.2, 0.25 + Math.random() * 0.2,
        1.0, 0.78, 0.32, 0.95, -9, 0.35,
      );
    }
  }

  /** Set radio dial level (0..3) for visual/audio sync. */
  setRadio(level: number): void { this.radioLevel = level & 3; }

  /** Compute world-space position of mount `m` (zero allocations). */
  mountWorld(m: number, out: Vector3): Vector3 {
    const p = MOUNT_AT[m];
    const lx = p[0] * TRUCK_SCALE;
    const ly = p[1] * TRUCK_SCALE + (this.physicsSpace ? MODEL_Y : 0);
    const lz = p[2] * TRUCK_SCALE + (this.physicsSpace ? MODEL_Z : 0);
    const wm = this.parent.computeWorldMatrix(true).m;
    out.set(
      wm[0] * lx + wm[4] * ly + wm[8] * lz + wm[12],
      wm[1] * lx + wm[5] * ly + wm[9] * lz + wm[13],
      wm[2] * lx + wm[6] * ly + wm[10] * lz + wm[14],
    );
    return out;
  }

  /** World-space position of the automated roof turret muzzle (`Mount.ROOF_F`). */
  gunMuzzle(out: Vector3): Vector3 {
    const p = MOUNT_AT[Mount.ROOF_F];
    const lx = p[0] * TRUCK_SCALE;
    const ly = (p[1] + 0.3) * TRUCK_SCALE + (this.physicsSpace ? MODEL_Y : 0);
    const lz = (p[2] + 1.05) * TRUCK_SCALE + (this.physicsSpace ? MODEL_Z : 0);
    const wm = this.parent.computeWorldMatrix(true).m;
    out.set(
      wm[0] * lx + wm[4] * ly + wm[8] * lz + wm[12],
      wm[1] * lx + wm[5] * ly + wm[9] * lz + wm[13],
      wm[2] * lx + wm[6] * ly + wm[10] * lz + wm[14],
    );
    return out;
  }

  /** Emit a short flame jet behind the tail (`Up.FLAMER`). */
  flameJet(fx: Effects, tier = 1): void {
    this.mountWorld(Mount.TAIL, tmpPos);
    const wm = this.parent.computeWorldMatrix(true).m;
    const bx = -wm[8], by = -wm[9], bz = -wm[10];
    const n = 3 + tier;
    for (let i = 0; i < n; i++) {
      const sp = 7 + Math.random() * 5;
      fx.spawn(
        Cell.GLOW, true,
        tmpPos.x + bx * 0.6, tmpPos.y + 0.14, tmpPos.z + bz * 0.6,
        bx * sp + (Math.random() - 0.5) * 2.2, by * sp + 0.4 + Math.random() * 1.2, bz * sp + (Math.random() - 0.5) * 2.2,
        0.35 + Math.random() * 0.2, 2.2, 0.38 + Math.random() * 0.2,
        1.0, 0.48 + Math.random() * 0.25, 0.1, 0.85, 1.5, 0.6,
      );
    }
  }

  /** Emit thick smoke screen cloud particles around the truck (`Up.SMOKE`). */
  smokeBurst(fx: Effects, count = 14): void {
    this.mountWorld(Mount.ROOF_F, tmpPos);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const r = 1.0 + Math.random() * 2.8;
      fx.spawn(
        Cell.SMOKE + (i & 1), false,
        tmpPos.x + Math.cos(a) * r, tmpPos.y - 0.5 + Math.random() * 1.2, tmpPos.z + Math.sin(a) * r,
        Math.cos(a) * 1.4, 0.5 + Math.random() * 1.1, Math.sin(a) * 1.4,
        1.4 + Math.random() * 0.8, 2.2, 2.6 + Math.random() * 1.4,
        0.72, 0.72, 0.7, 0.52, -0.1, 1.1,
      );
    }
  }

  /** Emit subtle spotlight halo glints when headlights/spotlights are active. */
  spotlightGlint(fx: Effects, kit: ArrayLike<number>): void {
    const wm = this.parent.computeWorldMatrix(true).m;
    const fxv = wm[8], fzv = wm[10];
    for (let m = 0; m < MOUNTS; m++) {
      if (upAt(kit, m) !== Up.LIGHTS) continue;
      this.mountWorld(m, tmpPos);
      fx.spawn(
        Cell.GLOW, true,
        tmpPos.x + fxv * 0.18, tmpPos.y + 0.16, tmpPos.z + fzv * 0.18,
        fxv * 0.5, 0, fzv * 0.5,
        0.75, 0, 0.08,
        1.0, 0.94, 0.72, 0.25, 0, 0.1,
      );
    }
  }

  /** Emit subtle overclock whistle glow particles when `Habit.OVERCLOCK > 0`. */
  habitFx(fx: Effects, kit: ArrayLike<number>, habits: ArrayLike<number>, dt: number): void {
    const oc = habit(habits, Habit.OVERCLOCK);
    if (oc <= 0 && power(kit, Up.TURBO) <= 0) return;
    if (Math.random() > dt * (2 + oc * 2.5)) return;
    const sideMount = upAt(kit, Mount.RIGHT) === Up.TURBO ? Mount.RIGHT : Mount.LEFT;
    this.mountWorld(sideMount, tmpPos);
    fx.spawn(
      Cell.GLOW, true,
      tmpPos.x, tmpPos.y + 0.25, tmpPos.z - 0.8,
      (Math.random() - 0.5) * 0.3, 0.8 + Math.random() * 0.6, (Math.random() - 0.5) * 0.3,
      0.16, 0.4, 0.28,
      1.0, 0.52, 0.14, 0.42, 0, 0.5,
    );
  }

  /**
   * Sync the rig with live truck state. Zero per-frame allocations when unchanged.
   * Rebuilds the merged upgrade mesh only when `kit`, `looks`, or `lod` changes.
   */
  update(
    kit: ArrayLike<number>,
    looks: ArrayLike<number>,
    habits: ArrayLike<number>,
    dist: number,
    carryingUp: number,
    garageOpen: boolean,
    dt: number,
    damaged = false,
    moduleParams?: ModuleSyncParams,
  ): void {
    if (this.disposed) return;
    this.clock += dt;
    if (this.flashT > 0) this.flashT = Math.max(0, this.flashT - dt);

    // Sync streamed 3D modules first so `readyFor` reflects newly loaded GLBs immediately.
    if (moduleParams) moduleParams.dt = dt;
    this.modules.sync(kit, damaged, dist, moduleParams);

    // Hysteresis around LOD thresholds so trucks near a boundary don't rebuild repeatedly.
    let nextLod = this.lod < 0 ? (dist < 22 ? 0 : dist < 58 ? 1 : 2) : this.lod;
    if (nextLod === 0 && dist > 25) nextLod = dist > 61 ? 2 : 1;
    else if (nextLod === 1) { if (dist < 19) nextLod = 0; else if (dist > 61) nextLod = 2; }
    else if (nextLod === 2 && dist < 55) nextLod = dist < 19 ? 0 : 1;

    let dirty = !this.initialized || nextLod !== this.lod || this.modules.version !== this.prevModVer;
    if (!dirty) {
      for (let m = 0; m < MOUNTS; m++) if ((kit[m] ?? 0) !== this.prevKit[m]) { dirty = true; break; }
    }
    if (!dirty) {
      for (let k = 0; k < LOOKS; k++) if ((looks[k] ?? 0) !== this.prevLooks[k]) { dirty = true; break; }
    }

    if (dirty) {
      this.initialized = true;
      this.lod = nextLod;
      this.prevModVer = this.modules.version;
      for (let m = 0; m < MOUNTS; m++) this.prevKit[m] = kit[m] ?? 0;
      for (let k = 0; k < LOOKS; k++) this.prevLooks[k] = looks[k] ?? 0;

      const vd = buildRigGeometry(kit, looks, nextLod, this.physicsSpace, this.skipStreamed);
      const verts = (vd.positions as Float32Array | number[]).length;
      if (verts > 0) {
        if (this.hasRig) this.stage.shadows.removeShadowCaster(this.mesh);
        vd.applyToMesh(this.mesh);
        this.mesh.setEnabled(true);
        this.stage.shadows.addShadowCaster(this.mesh);
        this.hasRig = true;
      } else {
        if (this.hasRig) this.stage.shadows.removeShadowCaster(this.mesh);
        this.mesh.setEnabled(false);
        this.hasRig = false;
      }
    }

    // Habit marks rebuild only when integer habit level 0..3 changes.
    let hDirty = false;
    for (let h = 0; h < HABITS; h++) {
      const lv = habit(habits, h);
      if (lv !== this.prevHabits[h]) { this.prevHabits[h] = lv; hDirty = true; }
    }
    if (hDirty) {
      if (this.habitMesh) {
        this.stage.shadows.removeShadowCaster(this.habitMesh);
        this.habitMesh.dispose();
        this.habitMesh = null;
      }
      this.habitMesh = buildHabitMesh(this.stage, this.parent, this.prevHabits[Habit.DOWN], this.prevHabits[Habit.OVERCLOCK], this.prevHabits[Habit.RAM], this.physicsSpace);
    }

    // Update thin-instanced mount highlight rings when carrying a crate, in garage view, or weld-flashing.
    const carryId = carryingUp & 63;
    const showAny = garageOpen || carryId > 0 || this.flashT > 0;
    if (!showAny) {
      if (this.ringMesh.isEnabled()) this.ringMesh.setEnabled(false);
      return;
    }

    const pulse = 0.88 + 0.16 * Math.sin(this.clock * 6.5);
    const oy = this.physicsSpace ? MODEL_Y : 0;
    const oz = this.physicsSpace ? MODEL_Z : 0;
    let count = 0;

    for (let m = 0; m < MOUNTS; m++) {
      const flashing = m === this.flashMount && this.flashT > 0;
      const compat = carryId > 0 && fits(carryId, m);
      if (!garageOpen && !compat && !flashing) continue;

      const p = MOUNT_AT[m];
      const occupied = (kit[m] ?? 0) & 63;
      const same = carryId > 0 && occupied === carryId;
      const scale = flashing ? 1.1 + (1 - this.flashT / 0.55) * 0.9 : compat ? pulse * 1.12 : 0.82;
      const o = count * 16;
      const mat = this.ringMatrices;
      mat[o] = scale; mat[o + 1] = 0; mat[o + 2] = 0; mat[o + 3] = 0;
      mat[o + 4] = 0; mat[o + 5] = scale; mat[o + 6] = 0; mat[o + 7] = 0;
      mat[o + 8] = 0; mat[o + 9] = 0; mat[o + 10] = scale; mat[o + 11] = 0;
      mat[o + 12] = p[0] * TRUCK_SCALE;
      mat[o + 13] = p[1] * TRUCK_SCALE + oy + 0.04;
      mat[o + 14] = p[2] * TRUCK_SCALE + oz;
      mat[o + 15] = 1;

      const c = count * 4;
      const col = this.ringColors;
      if (flashing) {
        const k = this.flashT / 0.55;
        col[c] = 1.0; col[c + 1] = 0.82; col[c + 2] = 0.3; col[c + 3] = k;
      } else if (compat) {
        if (same) { col[c] = 0.3; col[c + 1] = 1.0; col[c + 2] = 0.45; col[c + 3] = 0.95; }
        else {
          const gc = GROUP_COLORS[UP[carryId].group];
          col[c] = gc[0]; col[c + 1] = gc[1]; col[c + 2] = gc[2]; col[c + 3] = 0.88;
        }
      } else if (occupied) {
        const gc = GROUP_COLORS[UP[occupied].group];
        col[c] = gc[0]; col[c + 1] = gc[1]; col[c + 2] = gc[2]; col[c + 3] = 0.55;
      } else {
        col[c] = 0.72; col[c + 1] = 0.76; col[c + 2] = 0.82; col[c + 3] = 0.28;
      }
      count++;
    }

    if (count > 0) {
      this.ringMesh.setEnabled(true);
      this.ringMesh.thinInstanceCount = Math.max(1, count);
      this.ringMesh.thinInstanceBufferUpdated('matrix');
      this.ringMesh.thinInstanceBufferUpdated('color');
    } else if (this.ringMesh.isEnabled()) {
      this.ringMesh.setEnabled(false);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.modules.dispose();
    if (this.hasRig) this.stage.shadows.removeShadowCaster(this.mesh);
    this.mesh.dispose();
    if (this.habitMesh) {
      this.stage.shadows.removeShadowCaster(this.habitMesh);
      this.habitMesh.dispose();
      this.habitMesh = null;
    }
    this.ringMesh.dispose();
    this.ringMat.dispose();
  }
}
