// Streamed 3D truck modules (Slice 17 Stage 1 & Stage 4):
// Streams `<id>-near.glb` and `<id>-far.glb` on first fit via Cache Storage (`deadweight-stream-v1`),
// preserves the full node hierarchy & `extras` (`state`, `link`, `glow`), and renders each module in
// 1 merged draw on far and at most 2 draws on near (1 skinned solid mesh + optional 1 skinned FX glow mesh).
import { Bone } from '@babylonjs/core/Bones/bone';
import { Skeleton } from '@babylonjs/core/Bones/skeleton';
import { Constants } from '@babylonjs/core/Engines/constants';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { MODEL_Y, MODEL_Z, TRUCK_SCALE } from '@shared/truck';
import { MOUNTS, MOUNT_AT, Mount, Up, tierAt, upAt } from '@shared/upgrades';
import { readGlbTree, type GlbNode } from './assets';
import { ModuleSolver, solveLink, type LinkSpec } from './module-links';
import { CrewPose, type CrewModuleParams } from './crew-modules';
import type { Stage } from './stage';

export { ModuleSolver, solveLink, type LinkSpec };

export type TruckModuleId = 'searchlight' | 'shockcage' | 'plow' | 'harpoon' | 'thumper' | 'armsocket' | 'sling';
export type Stage4ModuleId = 'searchlight' | 'shockcage' | 'plow' | 'harpoon' | 'thumper' | 'armsocket' | 'sling';

export interface ModuleMountDef {
  id: TruckModuleId;
  /** Corresponding `Up` id in `shared/upgrades.ts`, or -1 for new Slice 18 mounts. */
  up: number;
  /** Corresponding `Mount` id in `shared/upgrades.ts`, or -1 for new Slice 18 mounts (`GUNPOST`). */
  mount: number;
  /** Mount origin in truck model metres (before `TRUCK_SCALE`), matching `art/truck/assets/report.json`. */
  at: readonly [number, number, number];
  /** Additional local offset in truck model metres (before `TRUCK_SCALE`). */
  offset: readonly [number, number, number];
}

/**
 * Mount configuration table for all 7 streamed truck modules (matching `art/truck/assets/report.json`).
 * Note: `searchlight-{near,far}.glb` already bakes its `+0.45` X clearance offset into its `base` & `yaw`
 * node translations (to clear the Slice 18 cannon), so `offset` stays `[0, 0, 0]`.
 */
export const MODULE_MOUNTS: Readonly<Record<TruckModuleId, ModuleMountDef>> = {
  searchlight: { id: 'searchlight', up: Up.LIGHTS, mount: Mount.ROOF_F, at: MOUNT_AT[Mount.ROOF_F], offset: [0, 0, 0] },
  shockcage:   { id: 'shockcage',   up: Up.CAGES,  mount: Mount.CAB,    at: MOUNT_AT[Mount.CAB],    offset: [0, 0, 0] },
  plow:        { id: 'plow',        up: Up.PLOUGH, mount: Mount.BUMPER, at: MOUNT_AT[Mount.BUMPER], offset: [0, 0, 0] },
  // Slice 18: the cannon stands on the gun's post, whatever mount its byte lies on; the arm socket also goes on the left (`turnFor`).
  harpoon:     { id: 'harpoon',     up: Up.HARPOON, mount: Mount.BUMPER, at: MOUNT_AT[Mount.BUMPER], offset: [0, 0, 0] },
  thumper:     { id: 'thumper',     up: Up.THUMPER, mount: Mount.BED_FL, at: [0, 0.74, -1.55],       offset: [0, 0, 0] },
  armsocket:   { id: 'armsocket',   up: Up.ARMSOCKET,       mount: Mount.BED_RR, at: MOUNT_AT[Mount.BED_RR], offset: [0, 0, 0] },
  sling:       { id: 'sling',       up: Up.SLING,       mount: Mount.TAIL,   at: MOUNT_AT[Mount.TAIL],   offset: [0, 0, 0] },
};

export const STAGE4_MODULES: readonly Stage4ModuleId[] = ['searchlight', 'shockcage', 'plow', 'harpoon', 'thumper', 'armsocket', 'sling'];

/** Optional garage preview override: allows previewing any Stage 4 module at T1, T2, and damaged. */
export interface ModulePreview {
  /** Per-module tier override (`0` = hide, `1` = T1, `2` = T2, `undefined` = follow live kit). */
  modules?: Partial<Record<Stage4ModuleId, number>>;
  /** Force damaged (`dmg_*`) nodes visible when true. */
  damaged?: boolean;
  /** Optional plow blade elevation (0 low .. 1 high) in preview. */
  plowPos?: number;
  /** Optional searchlight beam on/off in preview. */
  searchOn?: boolean;
  /** Optional shockcage arc pulse in preview. */
  shockArc?: boolean;
}

export interface ModuleSyncParams {
  searchOn?: boolean;
  searchYaw?: number;
  searchPitch?: number;
  shockArc?: number;
  shockCharge?: number;
  /** Ram plough blade elevation: `0` = low, `0.5` = middle, `1` = high. */
  plowPos?: number;
  /** Slice 18: the harpoon's spear is out of its rail, and how far the drum has turned (radians). */
  spearOut?: boolean;
  drum?: number;
  /** Slice 18: what is worked by hand (crew-modules.ts). */
  crew?: CrewModuleParams;
  dt?: number;
  preview?: ModulePreview | null;
}

// ---------------------------------------------------------------- stream cache

const STORE = 'deadweight-stream-v1';
const GLB_MAGIC = 0x46546c67;
const baseUrl = `${import.meta.env?.BASE_URL ?? '/'}assets/stream/truck/`;

let cachePromise: Promise<Cache | null> | null = null;
const openStore = (): Promise<Cache | null> => (cachePromise ??= (async () => {
  if (typeof caches === 'undefined') return null;
  try { return await caches.open(STORE); } catch { return null; }
})());

const parsedCache = new Map<string, GlbNode[]>();
const inflight = new Set<string>();
const failed = new Set<string>();
let globalStreamVersion = 0;

/** Current global version incremented whenever any module GLB finishes streaming & parsing. */
export function moduleStreamVersion(): number { return globalStreamVersion; }

/** Request streaming of `<id>-<lod>.glb` (idempotent; cached in Cache Storage & memory). */
export function requestModuleGlb(id: TruckModuleId, lod: 'near' | 'far'): GlbNode[] | null {
  const key = `${id}-${lod}`;
  const ready = parsedCache.get(key);
  if (ready) return ready;
  if (inflight.has(key) || failed.has(key)) return null;
  inflight.add(key);
  const url = `${baseUrl}${key}.glb`;
  void (async () => {
    try {
      const store = await openStore();
      let buf: ArrayBuffer | null = null;
      const hit = await store?.match(url).catch(() => undefined);
      if (hit) {
        buf = await hit.arrayBuffer();
      } else {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        buf = await res.arrayBuffer();
        if (buf.byteLength < 20 || new DataView(buf).getUint32(0, true) !== GLB_MAGIC) {
          throw new Error('invalid GLB magic');
        }
        void store?.put(url, new Response(buf.slice(0), { headers: { 'content-type': 'model/gltf-binary' } })).catch(() => undefined);
      }
      if (buf.byteLength < 20 || new DataView(buf).getUint32(0, true) !== GLB_MAGIC) {
        throw new Error('invalid cached GLB');
      }
      parsedCache.set(key, readGlbTree(buf, true));
      globalStreamVersion++;
    } catch {
      failed.add(key);
    } finally {
      inflight.delete(key);
    }
  })();
  return null;
}

// ---------------------------------------------------------------- shared glow materials

interface GlowMats { beam: StandardMaterial; arc: StandardMaterial }
const sceneGlows = new WeakMap<Scene, GlowMats>();

function glowMaterials(scene: Scene): GlowMats {
  let g = sceneGlows.get(scene);
  if (g) return g;
  const make = (name: string, alpha: number, backFaceCulling: boolean): StandardMaterial => {
    const m = new StandardMaterial(name, scene);
    m.disableLighting = true;
    m.emissiveColor = Color3.White();
    m.alpha = alpha;
    m.alphaMode = Constants.ALPHA_ADD;
    m.backFaceCulling = backFaceCulling;
    m.disableDepthWrite = true;
    m.fogEnabled = false;
    return m;
  };
  g = { beam: make('tmod-beam-glow', 0.2, true), arc: make('tmod-arc-glow', 0.95, false) };
  // Added to a blue sky, orange turns white: arcs cover what is behind them.
  g.arc.alphaMode = Constants.ALPHA_COMBINE;
  sceneGlows.set(scene, g);
  return g;
}

// ---------------------------------------------------------------- geometry builders

/** Merge selected `GlbNode` meshes into ONE skinned `Mesh` (1 bone per node -> 1 draw call). */
function buildSkinnedMesh(
  name: string,
  scene: Scene,
  parent: TransformNode,
  skeleton: Skeleton,
  nodes: readonly GlbNode[],
  include: (n: GlbNode) => boolean,
  material: StandardMaterial,
  castShadow: boolean,
  stage: Stage,
): Mesh | null {
  let totalVerts = 0, totalIdx = 0;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (!n.mesh || !include(n)) continue;
    totalVerts += n.mesh.positions.length / 3;
    totalIdx += n.mesh.indices.length;
  }
  if (!totalVerts || !totalIdx) return null;

  const pos = new Float32Array(totalVerts * 3);
  const nor = new Float32Array(totalVerts * 3);
  const col = new Float32Array(totalVerts * 4);
  const mIdx = new Float32Array(totalVerts * 4);
  const mWgt = new Float32Array(totalVerts * 4);
  const idx = totalVerts > 65535 ? new Uint32Array(totalIdx) : new Uint16Array(totalIdx);

  let vOff = 0, iOff = 0;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (!n.mesh || !include(n)) continue;
    const m = n.mesh;
    const vc = m.positions.length / 3;
    pos.set(m.positions, vOff * 3);
    nor.set(m.normals, vOff * 3);
    col.set(m.colors, vOff * 4);
    // Light added to the picture: a beam thins out to nothing along its length instead of ending in a disc, and arcs are a welder's orange-white.
    const glow = n.extras.glow as number | undefined; let far = 0;
    if (glow && glow < 0.5) for (let v = 0; v < vc; v++) far = Math.max(far, m.positions[v * 3 + 2]);
    for (let v = 0; v < vc; v++) {
      const o = (vOff + v) * 4;
      if (glow && far > 0) { const k = Math.max(0, 1 - m.positions[v * 3 + 2] / far) ** 1.5; col[o] *= k; col[o + 1] *= k; col[o + 2] *= k; }
      else if (glow) { col[o] = 1; col[o + 1] = 0.82; col[o + 2] = 0.52; }
      mIdx[o] = i; mIdx[o + 1] = 0; mIdx[o + 2] = 0; mIdx[o + 3] = 0;
      mWgt[o] = 1; mWgt[o + 1] = 0; mWgt[o + 2] = 0; mWgt[o + 3] = 0;
    }
    const srcI = m.indices;
    for (let k = 0; k < srcI.length; k++) idx[iOff + k] = srcI[k] + vOff;
    vOff += vc;
    iOff += srcI.length;
  }

  const vd = new VertexData();
  vd.positions = pos;
  vd.normals = nor;
  vd.colors = col;
  vd.matricesIndices = mIdx;
  vd.matricesWeights = mWgt;
  vd.indices = idx;

  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh);
  mesh.parent = parent;
  mesh.material = material;
  mesh.skeleton = skeleton;
  mesh.numBoneInfluencers = 1;
  mesh.hasVertexAlpha = false;
  mesh.isPickable = false;
  mesh.receiveShadows = castShadow;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.doNotSyncBoundingInfo = true;
  if (castShadow) stage.shadows.addShadowCaster(mesh);
  return mesh;
}

/** Bake a far-LOD `GlbNode[]` into ONE static unskinned `Mesh` (1 draw call, zero skeleton cost). */
function buildStaticFarMesh(
  name: string,
  stage: Stage,
  parent: TransformNode,
  nodes: readonly GlbNode[],
): Mesh | null {
  const solver = new ModuleSolver(nodes);
  const rest = solver.restWorld;

  let totalVerts = 0, totalIdx = 0;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (!n.mesh || n.extras.state) continue;
    totalVerts += n.mesh.positions.length / 3;
    totalIdx += n.mesh.indices.length;
  }
  if (!totalVerts || !totalIdx) return null;

  const pos = new Float32Array(totalVerts * 3);
  const nor = new Float32Array(totalVerts * 3);
  const col = new Float32Array(totalVerts * 4);
  const idx = totalVerts > 65535 ? new Uint32Array(totalIdx) : new Uint16Array(totalIdx);

  let vOff = 0, iOff = 0;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (!n.mesh || n.extras.state) continue;
    const m = n.mesh, mo = i * 16;
    const vc = m.positions.length / 3;
    const m0 = rest[mo], m1 = rest[mo + 1], m2 = rest[mo + 2];
    const m4 = rest[mo + 4], m5 = rest[mo + 5], m6 = rest[mo + 6];
    const m8 = rest[mo + 8], m9 = rest[mo + 9], m10 = rest[mo + 10];
    const tx = rest[mo + 12], ty = rest[mo + 13], tz = rest[mo + 14];
    const sp = m.positions, sn = m.normals;
    for (let v = 0; v < vc; v++) {
      const si = v * 3, di = (vOff + v) * 3;
      const px = sp[si], py = sp[si + 1], pz = sp[si + 2];
      pos[di]     = px * m0 + py * m4 + pz * m8  + tx;
      pos[di + 1] = px * m1 + py * m5 + pz * m9  + ty;
      pos[di + 2] = px * m2 + py * m6 + pz * m10 + tz;
      const nx = sn[si], ny = sn[si + 1], nz = sn[si + 2];
      const rnx = nx * m0 + ny * m4 + nz * m8;
      const rny = nx * m1 + ny * m5 + nz * m9;
      const rnz = nx * m2 + ny * m6 + nz * m10;
      const inv = 1 / (Math.hypot(rnx, rny, rnz) || 1);
      nor[di] = rnx * inv; nor[di + 1] = rny * inv; nor[di + 2] = rnz * inv;
    }
    col.set(m.colors, vOff * 4);
    const srcI = m.indices;
    for (let k = 0; k < srcI.length; k++) idx[iOff + k] = srcI[k] + vOff;
    vOff += vc;
    iOff += srcI.length;
  }

  const vd = new VertexData();
  vd.positions = pos;
  vd.normals = nor;
  vd.colors = col;
  vd.indices = idx;

  const mesh = new Mesh(name, stage.scene);
  vd.applyToMesh(mesh);
  mesh.parent = parent;
  mesh.material = stage.solid;
  mesh.hasVertexAlpha = false;
  mesh.isPickable = false;
  mesh.receiveShadows = true;
  mesh.setEnabled(false);
  return mesh;
}

// ---------------------------------------------------------------- per-module slot

class ModuleSlot {
  readonly def: ModuleMountDef;
  readonly root: TransformNode;
  private readonly stage: Stage;
  solver: ModuleSolver | null = null;
  skeleton: Skeleton | null = null;
  solidMesh: Mesh | null = null;
  fxMesh: Mesh | null = null;
  farMesh: Mesh | null = null;
  private builtNear = false;
  private builtFar = false;
  private active = false;
  private isFar = false;
  // Cached bone indices for fast zero-alloc animation updates.
  private yawIdx = -1;
  private headIdx = -1;
  private bladeIdx = -1;
  private chargeIdx = -1;
  private drumIdx = -1; private spearIdx = -1; private cableIdx = -1; private barbIdx = -1;
  private prevTier = -1;
  private prevDmg = -1;
  private prevFx = -1;
  private prevA = Number.NaN;
  private prevB = Number.NaN;
  private clock = 0;
  private plowCur = 0;
  private crew: CrewPose | null = null;
  /** The arm socket on the left stands the other way round. */
  private turned = 0;

  constructor(stage: Stage, parent: TransformNode, def: ModuleMountDef, physicsSpace: boolean) {
    this.stage = stage;
    this.def = def;
    const r = new TransformNode(`tmod-${def.id}`, stage.scene);
    r.parent = parent;
    const oy = physicsSpace ? MODEL_Y : 0;
    const oz = physicsSpace ? MODEL_Z : 0;
    r.position.set(
      (def.at[0] + def.offset[0]) * TRUCK_SCALE,
      (def.at[1] + def.offset[1]) * TRUCK_SCALE + oy,
      (def.at[2] + def.offset[2]) * TRUCK_SCALE + oz,
    );
    r.scaling.setAll(TRUCK_SCALE);
    this.root = r;
  }

  /** Moves a module that fits more than one mount to the one it is on. */
  place(mount: number): void {
    if (this.def.id !== 'armsocket') return;
    const turned = mount === Mount.BED_RL ? Math.PI : 0;
    if (turned === this.turned) return;
    this.turned = turned; this.root.rotation.y = turned; this.root.position.x = MOUNT_AT[mount][0] * TRUCK_SCALE;
  }

  /** True once at least the near (or far) GLB for this slot is built and drawable. */
  get ready(): boolean { return this.builtNear || this.builtFar; }

  /** Ensure streamed GLBs are requested and built once available. */
  ensureBuilt(): void {
    const nearNodes = requestModuleGlb(this.def.id, 'near');
    if (nearNodes && !this.builtNear) {
      this.builtNear = true;
      const solver = new ModuleSolver(nearNodes);
      this.solver = solver;
      this.yawIdx = solver.indexByName.get('yaw') ?? -1;
      this.headIdx = solver.indexByName.get('head') ?? -1;
      this.bladeIdx = solver.indexByName.get('blade') ?? -1;
      this.chargeIdx = solver.indexByName.get('charge') ?? -1;
      this.drumIdx = solver.indexByName.get('drum') ?? -1; this.spearIdx = solver.indexByName.get('spear') ?? -1; this.cableIdx = solver.indexByName.get('cable') ?? -1; this.barbIdx = solver.indexByName.get('t2_barbs') ?? -1;
      if (this.def.id === 'thumper' || this.def.id === 'armsocket' || this.def.id === 'sling') this.crew = new CrewPose(this.def.id, solver);

      const skel = new Skeleton(`tmod-skel-${this.def.id}`, `tmod-skel-${this.def.id}`, this.stage.scene);
      for (let i = 0; i < nearNodes.length; i++) new Bone(nearNodes[i].name, skel, null, Matrix.Identity());
      const n = nearNodes.length;
      (skel as unknown as { _computeTransformMatrices(t: Float32Array): void })._computeTransformMatrices = (t) => {
        t.set(solver.worldMats, 0);
        const tail = n * 16;
        if (t.length >= tail + 16) {
          t.fill(0, tail, tail + 16);
          t[tail] = t[tail + 5] = t[tail + 10] = t[tail + 15] = 1;
        }
      };
      this.skeleton = skel;

      this.solidMesh = buildSkinnedMesh(
        `tmod-${this.def.id}-solid`, this.stage.scene, this.root, skel, nearNodes,
        (nd) => !nd.extras.glow,
        this.stage.solid, true, this.stage,
      );
      if (this.solidMesh) {
        this.solidMesh.setEnabled(false);
        void this.solidMesh.material?.forceCompilationAsync(this.solidMesh).catch(() => undefined);
      }

      // Pick appropriate glow material if the module has glowing fx nodes (`fx_beam` vs `fx_arc`).
      let maxGlow = 0;
      for (let i = 0; i < nearNodes.length; i++) {
        const g = nearNodes[i].extras.glow;
        if (typeof g === 'number' && g > maxGlow) maxGlow = g;
      }
      if (maxGlow > 0) {
        const gm = glowMaterials(this.stage.scene);
        this.fxMesh = buildSkinnedMesh(
          `tmod-${this.def.id}-fx`, this.stage.scene, this.root, skel, nearNodes,
          (nd) => !!nd.extras.glow,
          maxGlow >= 0.5 ? gm.arc : gm.beam, false, this.stage,
        );
        if (this.fxMesh) {
          this.fxMesh.setEnabled(false);
          void this.fxMesh.material?.forceCompilationAsync(this.fxMesh).catch(() => undefined);
        }
      }

      // Force initial pose solve on first sync.
      this.prevTier = -1;
    }

    const farNodes = requestModuleGlb(this.def.id, 'far');
    if (farNodes && !this.builtFar) {
      this.builtFar = true;
      this.farMesh = buildStaticFarMesh(`tmod-${this.def.id}-far`, this.stage, this.root, farNodes);
    }
  }

  hide(): void {
    if (!this.active) return;
    this.active = false;
    if (this.solidMesh?.isEnabled()) this.solidMesh.setEnabled(false);
    if (this.fxMesh?.isEnabled()) this.fxMesh.setEnabled(false);
    if (this.farMesh?.isEnabled()) this.farMesh.setEnabled(false);
  }

  update(tier: number, damaged: boolean, camDist: number, params: ModuleSyncParams | undefined): void {
    this.ensureBuilt();
    if (!this.builtNear && !this.builtFar) { this.hide(); return; }
    this.active = true;
    const dt = params?.dt ?? 1 / 60;
    this.clock += dt;

    // Hysteresis around 42 m (matching robot LOD switch feel).
    if (!this.isFar && camDist > 45) this.isFar = true;
    else if (this.isFar && camDist < 39) this.isFar = false;

    const useFar = (this.isFar && this.builtFar) || !this.builtNear;
    if (useFar) {
      if (this.solidMesh?.isEnabled()) this.solidMesh.setEnabled(false);
      if (this.fxMesh?.isEnabled()) this.fxMesh.setEnabled(false);
      if (this.farMesh && !this.farMesh.isEnabled()) this.farMesh.setEnabled(true);
      return;
    }

    if (this.farMesh?.isEnabled()) this.farMesh.setEnabled(false);
    if (this.solidMesh && !this.solidMesh.isEnabled()) this.solidMesh.setEnabled(true);

    const solver = this.solver!;
    const dmgFlag = damaged ? 1 : 0;
    const t2Flag = tier >= 2 ? 1 : 0;

    // Determine module-specific animation state & FX visibility.
    const pv = params?.preview;
    let fxOn = 0;
    let aVal = 0, bVal = 0;
    if (this.def.id === 'searchlight') {
      fxOn = (pv?.searchOn !== undefined ? pv.searchOn : params?.searchOn) ? 1 : 0;
      aVal = params?.searchYaw ?? 0;
      bVal = params?.searchPitch ?? 0;
    } else if (this.def.id === 'shockcage') {
      const arcT = pv?.shockArc ? 1 : (params?.shockArc ?? 0);
      fxOn = arcT > 0 && (Math.sin(this.clock * 47) + Math.sin(this.clock * 31) > -0.4) ? 1 : 0;
      aVal = params?.shockCharge ?? 1;
    } else if (this.def.id === 'plow') {
      const target = Math.max(0, Math.min(1, pv?.plowPos !== undefined ? pv.plowPos : (params?.plowPos ?? 0)));
      const k = 1 - Math.exp(-dt * 9);
      this.plowCur += (target - this.plowCur) * k;
      if (Math.abs(target - this.plowCur) < 1e-4) this.plowCur = target;
      aVal = this.plowCur;
    } else if (this.def.id === 'harpoon') { aVal = params?.drum ?? 0; bVal = params?.spearOut ? 1 : 0; }

    if (this.fxMesh) {
      const wantFx = fxOn === 1;
      if (this.fxMesh.isEnabled() !== wantFx) this.fxMesh.setEnabled(wantFx);
    }

    const worked = params?.crew && this.crew?.step(params.crew, dt, this.turned);
    const dirty = worked || t2Flag !== this.prevTier
      || dmgFlag !== this.prevDmg
      || fxOn !== this.prevFx
      || Math.abs(aVal - this.prevA) > 1e-4
      || Math.abs(bVal - this.prevB) > 1e-4;

    if (!dirty) return;
    this.prevTier = t2Flag;
    this.prevDmg = dmgFlag;
    this.prevFx = fxOn;
    this.prevA = aVal;
    this.prevB = bVal;

    // Update visibility masks from `extras.state` (`t2` | `dmg` | `fx`).
    const nodes = solver.nodes;
    for (let i = 0; i < nodes.length; i++) {
      const st = nodes[i].extras.state;
      if (st === 't2') solver.visible[i] = t2Flag;
      else if (st === 'dmg') solver.visible[i] = dmgFlag;
      else if (st === 'fx') solver.visible[i] = fxOn;
      else solver.visible[i] = 1;
    }

    // Apply live pose deltas (zero allocations).
    solver.resetPose();
    if (params?.crew) this.crew?.write(params.crew, this.turned);
    if (this.def.id === 'searchlight') {
      if (this.yawIdx >= 0) solver.deltaRot[this.yawIdx * 3 + 1] = aVal;
      if (this.headIdx >= 0) solver.deltaRot[this.headIdx * 3] = bVal;
    } else if (this.def.id === 'plow') {
      if (this.bladeIdx >= 0) {
        // Low (0) scoops near tarmac, Mid (0.5) travels clear, High (1) lifts as a front shield into the lower windscreen.
        solver.deltaPos[this.bladeIdx * 3 + 1] = aVal * 0.56;
        solver.deltaRot[this.bladeIdx * 3] = -aVal * 0.22;
      }
    } else if (this.def.id === 'shockcage' && this.chargeIdx >= 0) {
      solver.visible[this.chargeIdx] = aVal > 0.05 ? 1 : 0;
    } else if (this.def.id === 'harpoon') {
      if (this.drumIdx >= 0) solver.deltaRot[this.drumIdx * 3] = aVal;
      if (bVal) for (const i of [this.spearIdx, this.cableIdx, this.barbIdx]) if (i >= 0) solver.visible[i] = 0;
    }

    solver.updateLinks();
    this.skeleton!._markAsDirty();
    this.skeleton!.prepare(true);
  }

  /** World-space position & forward direction of the searchlight head (zero allocations). */
  headWorld(outPos: Vector3, outDir: Vector3): boolean {
    if (!this.active || !this.solver || this.headIdx < 0) return false;
    const m = this.solver.worldMats, o = this.headIdx * 16;
    const wm = this.root.computeWorldMatrix(true).m;
    // Local head lamp origin (0, 0, 0.2) transformed by head bone matrix -> module space.
    const lx = m[o + 8] * 0.2 + m[o + 12];
    const ly = m[o + 9] * 0.2 + m[o + 13];
    const lz = m[o + 10] * 0.2 + m[o + 14];
    outPos.set(
      lx * wm[0] + ly * wm[4] + lz * wm[8] + wm[12],
      lx * wm[1] + ly * wm[5] + lz * wm[9] + wm[13],
      lx * wm[2] + ly * wm[6] + lz * wm[10] + wm[14],
    );
    // Forward +Z axis of head bone transformed by root world matrix.
    const dx = m[o + 8], dy = m[o + 9], dz = m[o + 10];
    const wx = dx * wm[0] + dy * wm[4] + dz * wm[8];
    const wy = dx * wm[1] + dy * wm[5] + dz * wm[9];
    const wz = dx * wm[2] + dy * wm[6] + dz * wm[10];
    const inv = 1 / (Math.hypot(wx, wy, wz) || 1);
    outDir.set(wx * inv, wy * inv, wz * inv);
    return true;
  }

  drawCalls(): number {
    if (!this.active) return 0;
    if (this.farMesh?.isEnabled()) return 1;
    return (this.solidMesh?.isEnabled() ? 1 : 0) + (this.fxMesh?.isEnabled() ? 1 : 0);
  }

  dispose(): void {
    if (this.solidMesh) {
      this.stage.shadows.removeShadowCaster(this.solidMesh);
      this.solidMesh.dispose();
      this.solidMesh = null;
    }
    if (this.fxMesh) {
      this.fxMesh.dispose();
      this.fxMesh = null;
    }
    if (this.farMesh) {
      this.farMesh.dispose();
      this.farMesh = null;
    }
    if (this.skeleton) {
      this.skeleton.dispose();
      this.skeleton = null;
    }
    this.root.dispose();
  }
}

// ---------------------------------------------------------------- TruckModules manager

/** Lookup from `(Up, Mount)` to active Slice 17 streamed module id. */
function moduleForMount(up: number, mount: number): Stage4ModuleId | null {
  if (up === Up.LIGHTS && mount === Mount.ROOF_F) return 'searchlight';
  if (up === Up.CAGES && mount === Mount.CAB) return 'shockcage';
  if (up === Up.PLOUGH && mount === Mount.BUMPER) return 'plow';
  if (up === Up.HARPOON && mount === Mount.BUMPER) return 'harpoon';
  if (up === Up.THUMPER) return 'thumper';
  if (up === Up.ARMSOCKET) return 'armsocket';
  if (up === Up.SLING) return 'sling';
  return null;
}

/**
 * Per-truck manager for streamed 3D truck modules.
 * Attached inside `TruckRig` (and usable standalone for previews). Zero per-frame allocations.
 */
export class TruckModules {
  private readonly stage: Stage;
  private readonly parent: TransformNode;
  private readonly physicsSpace: boolean;
  private readonly slots = new Map<TruckModuleId, ModuleSlot>();
  private readonly activeTier = new Uint8Array(STAGE4_MODULES.length);
  private lastStreamVer = -1;
  private disposed = false;

  /** Increments whenever any streamed module becomes ready on this truck (triggers procedural fallback removal). */
  version = 0;

  constructor(stage: Stage, parent: TransformNode, physicsSpace = false) {
    this.stage = stage;
    this.parent = parent;
    this.physicsSpace = physicsSpace;
  }

  private slotOf(id: TruckModuleId): ModuleSlot {
    let s = this.slots.get(id);
    if (!s) {
      s = new ModuleSlot(this.stage, this.parent, MODULE_MOUNTS[id], this.physicsSpace);
      this.slots.set(id, s);
    }
    return s;
  }

  /**
   * True when the streamed GLB module for `(up, mount)` is loaded and ready to render,
   * so `rig-parts.ts` should skip its procedural placeholder geometry for that mount.
   */
  readyFor(up: number, mount: number): boolean {
    const id = moduleForMount(up, mount);
    if (!id) return false;
    return this.slots.get(id)?.ready === true;
  }

  /**
   * Sync mounted modules with live truck `kit`, damage state, camera distance, and optional motion params.
   * Zero per-frame allocations in steady state.
   */
  sync(kit: ArrayLike<number>, damaged: boolean, camDist: number, params?: ModuleSyncParams): void {
    if (this.disposed) return;

    const preview = params?.preview ?? null;
    const isDamaged = preview?.damaged !== undefined ? preview.damaged : damaged;

    // Resolve desired tier (0 = absent, 1..3 = fitted) for each Stage 4 module.
    this.activeTier.fill(0);

    for (let m = 0; m < MOUNTS; m++) {
      const up = upAt(kit, m);
      if (!up) continue;
      const id = moduleForMount(up, m);
      if (!id) continue;
      const idx = STAGE4_MODULES.indexOf(id);
      if (id === 'armsocket') this.slotOf(id).place(m);
      const t = tierAt(kit, m);
      if (t > this.activeTier[idx]) this.activeTier[idx] = t;
    }

    // Apply optional garage preview overrides (never mutating sim kit).
    if (preview?.modules) {
      for (let i = 0; i < STAGE4_MODULES.length; i++) {
        const ov = preview.modules[STAGE4_MODULES[i]];
        if (ov !== undefined) this.activeTier[i] = ov;
      }
    }

    // Detect if any streamed GLB completed since last frame.
    let becameReady = false;
    const sv = globalStreamVersion;
    const checkReady = sv !== this.lastStreamVer;
    if (checkReady) this.lastStreamVer = sv;

    for (let i = 0; i < STAGE4_MODULES.length; i++) {
      const id = STAGE4_MODULES[i];
      const tier = this.activeTier[i];
      if (tier > 0) {
        const slot = this.slotOf(id);
        const wasReady = slot.ready;
        slot.update(tier, isDamaged, camDist, params);
        if (!wasReady && slot.ready) becameReady = true;
      } else {
        this.slots.get(id)?.hide();
      }
    }

    if (becameReady) this.version++;
  }

  /** Where a node of a module is drawn (its matrix in the module, the module's root), or null while it is not there. */
  node(id: TruckModuleId, name: string): { root: TransformNode; mats: Float32Array; at: number } | null {
    const s = this.slots.get(id), i = s?.solver?.indexByName.get(name) ?? -1;
    return s && s.drawCalls() && s.solidMesh?.isEnabled() && i >= 0 ? { root: s.root, mats: s.solver!.worldMats, at: i * 16 } : null;
  }

  /** World-space position & aim direction of the searchlight head (for moving-light cone). */
  searchlightWorld(outPos: Vector3, outDir: Vector3): boolean {
    return this.slots.get('searchlight')?.headWorld(outPos, outDir) ?? false;
  }

  /** Exact live draw calls used by all active streamed modules on this truck. */
  drawCalls(): number {
    let n = 0;
    for (const s of this.slots.values()) n += s.drawCalls();
    return n;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const s of this.slots.values()) s.dispose();
    this.slots.clear();
  }
}
