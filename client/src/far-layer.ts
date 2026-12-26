// Far horizon layer: 360° haze-tinted ridge ring, 64-bit-anchored industrial/natural landmarks
// placed on a 900–1320 m ring (zero jump on origin rebase), and additive tower beacon dots.
// Strictly <= 3 draw calls total. Generic industrial/military/civil silhouettes only.
import { Constants } from '@babylonjs/core/Engines/constants';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { CHUNK } from '@shared/frame';
import { ART, type HeroKind } from '@shared/gen/stream-art';
import { Forge, mix, type V } from './forge';
import type { Stage } from './stage';
import { Swarm, disc } from './swarm';

export type FarLandmarkKind =
  | 'water-tower'
  | 'radio-mast'
  | 'cooling-towers'
  | 'radar-array'
  | 'flare-stack'
  | 'lighthouse'
  | 'mesa'
  | 'mountain'
  | 'skyline'
  | 'fortress-gate'
  | 'ferry-crane'
  | 'hero';

export interface FarLandmarkSpec {
  kind: FarLandmarkKind;
  worldX: number;
  worldZ: number;
  worldY?: number;
  scale?: number;
  /** For a `hero`: which, whether it is turned round, and whether something nearer draws it now. */
  hero?: HeroKind;
  half?: boolean;
  hide?: () => boolean;
}

interface LandmarkSlice {
  spec: FarLandmarkSpec;
  local: Float32Array;
  start: number; // float offset in merged buffer
  verts: number;
  beaconY: number; // local Y for optional beacon dot (0 if none)
  beaconCol: V;
}

const RING_MIN = 900;
const RING_MAX = 1320;
const HORIZON_R = 1380;
const MAX_DIST = 22000;
const MAX_BEACONS = 64;

const STEEL: V = [0.42, 0.44, 0.48];
const DARK_STEEL: V = [0.24, 0.25, 0.29];
const CONCRETE: V = [0.62, 0.6, 0.56];
const ROCK: V = [0.56, 0.5, 0.44];
const ALPINE: V = [0.48, 0.52, 0.58];
const SNOW: V = [0.84, 0.87, 0.9];
const RUST: V = [0.5, 0.34, 0.26];
const FLARE: V = [1.0, 0.56, 0.18];
const RED_BEACON: V = [1.0, 0.22, 0.18];
const WARM_BEACON: V = [1.0, 0.9, 0.55];

const box = (f: Forge, x: number, y: number, z: number, sx: number, sy: number, sz: number, col: V): void => {
  f.block([x, y, z], [sx * 0.5, 0, 0], [0, sy * 0.5, 0], [0, 0, sz * 0.5], col);
};

/** Build a generic low-poly silhouette in metres (base at y = 0). */
function buildSilhouette(kind: FarLandmarkKind, spec?: FarLandmarkSpec): { f: Forge; beaconY: number; beaconCol: V } {
  const f = new Forge();
  let beaconY = 0;
  let beaconCol: V = RED_BEACON;

  switch (kind) {
    case 'hero': {
      const def = ART[spec!.hero!], s = spec!.half ? -1 : 1;
      for (const [m, x, y, z, w, h, d] of [...def.solid, ...(def.loose ?? [])]) box(f, x * s, y + h / 2, z * s, w, h, d, m === 'concrete' || m === 'plaster' ? CONCRETE : m === 'rubble' ? ROCK : STEEL);
      if (spec!.hero === 'tall-mast') beaconY = 93;
      break;
    }
    case 'water-tower': {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        f.tube([sx * 12, 0, sz * 12], [sx * 7, 46, sz * 7], 1.8, 1.4, 5, DARK_STEEL);
      }
      f.tube([0, 44, 0], [0, 68, 0], 14, 14, 8, STEEL);
      f.tube([0, 68, 0], [0, 78, 0], 15, 2, 8, DARK_STEEL);
      beaconY = 80;
      break;
    }
    case 'radio-mast': {
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        f.tube([Math.cos(a) * 14, 0, Math.sin(a) * 14], [Math.cos(a) * 2.2, 130, Math.sin(a) * 2.2], 1.5, 0.9, 4, DARK_STEEL);
      }
      for (const y of [40, 75, 108]) {
        const w = 16 - (y / 130) * 12;
        box(f, 0, y, 0, w * 2.2, 2.2, 2.2, STEEL);
      }
      f.tube([0, 128, 0], [0, 152, 0], 1.4, 0.5, 5, RUST);
      beaconY = 154;
      break;
    }
    case 'cooling-towers': {
      for (const tx of [-38, 38]) {
        f.tube([tx, 0, 0], [tx, 52, 0], 30, 18, 10, CONCRETE);
        f.tube([tx, 52, 0], [tx, 96, 0], 18, 22, 10, mix(CONCRETE, [0.75, 0.74, 0.72], 0.4));
      }
      box(f, 0, 14, -8, 44, 28, 28, DARK_STEEL);
      break;
    }
    case 'radar-array': {
      box(f, -24, 18, 0, 14, 36, 14, CONCRETE);
      box(f, 24, 18, 0, 14, 36, 14, CONCRETE);
      box(f, 0, 38, 0, 68, 8, 14, STEEL);
      for (const dx of [-20, 20]) {
        f.tube([dx, 42, 0], [dx, 56, 0], 3.5, 3, 6, DARK_STEEL);
        f.tube([dx, 64, -6], [dx, 70, 10], 20, 4, 8, CONCRETE, 0, DARK_STEEL);
      }
      beaconY = 78;
      break;
    }
    case 'flare-stack': {
      f.tube([0, 0, 0], [0, 128, 0], 5.5, 2.8, 7, RUST);
      f.tube([0, 128, 0], [0, 142, 0], 4.2, 1.2, 6, FLARE);
      f.tube([-20, 0, 6], [-20, 24, 6], 11, 11, 7, STEEL);
      f.tube([20, 0, -6], [20, 20, -6], 9, 9, 7, CONCRETE);
      beaconY = 144;
      beaconCol = FLARE;
      break;
    }
    case 'lighthouse': {
      box(f, 0, 6, 0, 34, 12, 34, ROCK);
      f.tube([0, 12, 0], [0, 52, 0], 11, 8, 8, CONCRETE);
      f.tube([0, 52, 0], [0, 68, 0], 8, 6.8, 8, RUST);
      f.tube([0, 68, 0], [0, 82, 0], 6.8, 6, 8, CONCRETE);
      f.tube([0, 82, 0], [0, 92, 0], 6.2, 6.2, 8, WARM_BEACON);
      f.tube([0, 92, 0], [0, 100, 0], 7.5, 1.5, 8, DARK_STEEL);
      beaconY = 88;
      beaconCol = WARM_BEACON;
      break;
    }
    case 'mesa': {
      f.tube([0, 0, 0], [0, 42, 0], 115, 76, 7, ROCK);
      f.tube([0, 42, 0], [0, 82, 0], 76, 62, 7, mix(ROCK, RUST, 0.25));
      f.tube([72, 0, 18], [72, 38, 18], 46, 30, 6, ROCK);
      break;
    }
    case 'mountain': {
      f.tube([0, 0, 0], [0, 130, 0], 150, 22, 7, ALPINE);
      f.tube([0, 130, 0], [0, 195, 0], 48, 4, 6, SNOW);
      f.tube([-95, 0, 24], [-95, 132, 24], 96, 10, 6, mix(ALPINE, DARK_STEEL, 0.18));
      f.tube([102, 0, -16], [102, 118, -16], 88, 12, 6, mix(ALPINE, ROCK, 0.2));
      break;
    }
    case 'skyline': {
      const blocks: [number, number, number, number, number, V][] = [
        [-78, 34, 0, 26, 68, CONCRETE],
        [-44, 56, 8, 28, 112, STEEL],
        [-8, 42, -6, 30, 84, DARK_STEEL],
        [28, 66, 4, 30, 132, STEEL],
        [66, 46, -4, 24, 92, CONCRETE],
        [96, 28, 6, 22, 56, DARK_STEEL],
      ];
      for (const [x, y, z, w, h, c] of blocks) box(f, x, y, z, w, h, w * 0.85, c);
      beaconY = 136;
      break;
    }
    case 'fortress-gate': {
      box(f, -44, 38, 0, 26, 76, 24, CONCRETE);
      box(f, 44, 38, 0, 26, 76, 24, CONCRETE);
      box(f, 0, 62, 0, 118, 22, 22, mix(CONCRETE, DARK_STEEL, 0.25));
      box(f, -44, 80, 0, 18, 10, 18, DARK_STEEL);
      box(f, 44, 80, 0, 18, 10, 18, DARK_STEEL);
      beaconY = 86;
      break;
    }
    case 'ferry-crane': {
      for (const sx of [-1, 1]) {
        f.tube([sx * 16, 0, -14], [sx * 10, 64, 0], 3.2, 2.4, 5, DARK_STEEL);
        f.tube([sx * 16, 0, 14], [sx * 10, 64, 0], 3.2, 2.4, 5, DARK_STEEL);
      }
      box(f, 0, 66, 0, 34, 6, 12, RUST);
      // Horizontal cargo boom extending across water.
      box(f, 24, 72, 0, 96, 6, 8, RUST);
      f.tube([0, 68, 0], [0, 98, 0], 3.2, 2.2, 5, DARK_STEEL);
      f.tube([0, 96, 0], [66, 74, 0], 1.2, 1.2, 4, DARK_STEEL);
      f.tube([0, 96, 0], [-24, 72, 0], 1.2, 1.2, 4, DARK_STEEL);
      beaconY = 100;
      break;
    }
  }
  return { f, beaconY, beaconCol };
}

/** Build a continuous 360° stepped silhouette ring around the horizon (1 draw call). */
function buildHorizonRing(stage: Stage, mat: StandardMaterial): Mesh {
  const segs = 72;
  const P: number[] = [];
  const C: number[] = [];
  const I: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const x = Math.cos(a) * HORIZON_R;
    const z = Math.sin(a) * HORIZON_R;
    const h = 38 + 34 * Math.abs(Math.sin(a * 3.0 + 0.4)) + 20 * Math.abs(Math.sin(a * 7.0 + 1.7)) + 10 * Math.sin(a * 13.0);
    P.push(x, -40, z, x, h, z);
    // Darker at base, slightly lighter misty crest.
    C.push(0.46, 0.46, 0.48, 1, 0.72, 0.72, 0.75, 1);
    if (i < segs) {
      const k = i * 2;
      I.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const mesh = new Mesh('far-horizon', stage.scene);
  const vd = new VertexData();
  const N: number[] = [];
  VertexData.ComputeNormals(P, I, N);
  vd.positions = new Float32Array(P);
  vd.normals = new Float32Array(N);
  vd.colors = new Float32Array(C);
  vd.indices = new Uint16Array(I);
  vd.applyToMesh(mesh);
  mesh.material = mat;
  mesh.hasVertexAlpha = false;
  mesh.applyFog = false;
  mesh.infiniteDistance = false;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.doNotSyncBoundingInfo = true;
  return mesh;
}

export class FarLayer {
  private readonly horizonMesh: Mesh;
  private readonly horizonMat: StandardMaterial;
  private readonly landmarkMesh: Mesh;
  private readonly landmarkMat: StandardMaterial;
  private readonly beacons: Swarm;
  private slices: LandmarkSlice[] = [];
  private posBuf = new Float32Array(0);
  private lastCamWX = Infinity;
  private lastCamWZ = Infinity;
  private lastCamY = Infinity;
  private lastOriginX = NaN;
  private lastOriginZ = NaN;
  private dirty = false;
  private disposed = false;

  /** Total draw calls owned by this layer (max 3: horizon + landmarks + beacons). */
  readonly maxDrawCalls = 3;

  constructor(stage: Stage) {
    const hm = new StandardMaterial('far-horizon-mat', stage.scene);
    hm.disableLighting = true;
    hm.emissiveColor = new Color3(0.75, 0.68, 0.58);
    hm.diffuseColor = Color3.Black();
    hm.specularColor = Color3.Black();
    hm.backFaceCulling = false;
    hm.fogEnabled = false;
    this.horizonMat = hm;
    this.horizonMesh = buildHorizonRing(stage, hm);

    const lm = new StandardMaterial('far-landmark-mat', stage.scene);
    lm.disableLighting = true;
    lm.emissiveColor = new Color3(0.86, 0.8, 0.72);
    lm.diffuseColor = Color3.Black();
    lm.specularColor = Color3.Black();
    lm.fogEnabled = false;
    this.landmarkMat = lm;

    const mesh = new Mesh('far-landmarks', stage.scene);
    mesh.material = lm;
    mesh.hasVertexAlpha = false;
    mesh.applyFog = false;
    mesh.infiniteDistance = false;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.doNotSyncBoundingInfo = true;
    mesh.setEnabled(false);
    this.landmarkMesh = mesh;

    const bm = new StandardMaterial('far-beacon-mat', stage.scene);
    bm.disableLighting = true;
    bm.emissiveColor = Color3.White();
    bm.backFaceCulling = false;
    bm.fogEnabled = false;
    bm.disableDepthWrite = true;
    bm.alphaMode = Constants.ALPHA_ADD;
    const bMesh = disc(stage, 'far-beacons');
    bMesh.material = bm;
    bMesh.hasVertexAlpha = true;
    bMesh.applyFog = false;
    this.beacons = new Swarm(bMesh, MAX_BEACONS);
  }

  /** Replace the active landmark list and merge all silhouettes into 1 single vertex buffer. */
  setLandmarks(list: readonly FarLandmarkSpec[]): void {
    if (this.disposed) return;
    const slices: LandmarkSlice[] = [];
    let totalFloats = 0;

    const built = list.map((spec) => {
      const { f, beaconY, beaconCol } = buildSilhouette(spec.kind, spec);
      const local = new Float32Array(f.p);
      const slice: LandmarkSlice = {
        spec,
        local,
        start: totalFloats,
        verts: f.p.length / 3,
        beaconY,
        beaconCol,
      };
      slices.push(slice);
      totalFloats += local.length;
      return f;
    });

    this.slices = slices;
    this.dirty = true;
    this.lastCamWX = Infinity;

    if (!totalFloats) {
      this.posBuf = new Float32Array(0);
      this.landmarkMesh.setEnabled(false);
      this.beacons.flush();
      return;
    }

    const verts = totalFloats / 3;
    const pos = new Float32Array(totalFloats);
    const norm = new Float32Array(totalFloats);
    const col = new Float32Array(verts * 4);
    const idx = verts > 65535 ? new Uint32Array(verts) : new Uint16Array(verts);
    let po = 0;
    let co = 0;
    for (const f of built) {
      pos.set(f.p, po);
      norm.set(f.n, po);
      col.set(f.c, co);
      po += f.p.length;
      co += f.c.length;
    }
    for (let i = 0; i < verts; i++) idx[i] = i;

    const vd = new VertexData();
    vd.positions = pos;
    vd.normals = norm;
    vd.colors = col;
    vd.indices = idx;
    vd.applyToMesh(this.landmarkMesh, true);
    this.posBuf = pos;
    this.landmarkMesh.setEnabled(true);
  }

  /** What is drawn nearer by changed: look again at who hides. */
  touch(): void { this.dirty = true; }

  /** Tint the horizon ring and atmospheric blend on landmarks to match current region haze. */
  setHaze(r: number, g: number, b: number): void {
    this.horizonMat.emissiveColor.set(r, g, b);
    // By night they sink into it as well: nothing far away glows.
    const day = Math.min(1, Math.max(0, (r + g + b) / 3 - 0.18) / 0.35);
    // Keep landmarks slightly darker than sky haze so silhouettes stay crisp and readable.
    this.landmarkMat.emissiveColor.set(
      0.35 * day + r * 0.55,
      0.35 * day + g * 0.55,
      0.38 * day + b * 0.52,
    );
  }

  /**
   * Reposition horizon ring, landmarks, and beacons from the exact 64-bit camera world position.
   * Zero per-frame heap allocations; skips vertex rewrite when camera has moved < 1.5 m.
   */
  update(camX: number, camY: number, camZ: number, originX: number, originZ: number): void {
    if (this.disposed) return;

    this.horizonMesh.position.set(camX, camY - 22, camZ);

    if (!this.slices.length) return;

    const camWX = camX + originX * CHUNK;
    const camWZ = camZ + originZ * CHUNK;
    const rebased = originX !== this.lastOriginX || originZ !== this.lastOriginZ;
    const moved = Math.hypot(camWX - this.lastCamWX, camWZ - this.lastCamWZ, camY - this.lastCamY);
    if (!this.dirty && !rebased && moved < 1.5) return;

    this.dirty = false;
    this.lastCamWX = camWX;
    this.lastCamWZ = camWZ;
    this.lastCamY = camY;
    this.lastOriginX = originX;
    this.lastOriginZ = originZ;

    const pos = this.posBuf;
    let activeBeacons = 0;

    for (let i = 0; i < this.slices.length; i++) {
      const s = this.slices[i];
      const spec = s.spec;
      const dx = spec.worldX - camWX;
      const dz = spec.worldZ - camWZ;
      const rawDist = Math.hypot(dx, dz);

      if (rawDist > MAX_DIST || rawDist < 85 || spec.hide?.()) {
        // Collapse slice behind clip plane when out of band.
        pos.fill(0, s.start, s.start + s.local.length);
        continue;
      }

      const dist = Math.max(120, rawDist);
      const ringDist = Math.min(RING_MAX, Math.max(RING_MIN, dist));
      const inv = 1 / rawDist;
      const dirX = dx * inv;
      const dirZ = dz * inv;
      const ratio = ringDist / dist;
      const k = (spec.scale ?? 1) * ratio;

      // Exact frame-relative placement anchored to 64-bit direction: immune to origin rebase jumps.
      const cx = camX + dirX * ringDist;
      const cz = camZ + dirZ * ringDist;
      const cy = camY + ((spec.worldY ?? 0) - camY) * ratio;

      // Face silhouette broadly toward the camera while keeping deterministic orientation.
      const local = s.local;
      const o = s.start;
      for (let j = 0; j < local.length; j += 3) {
        pos[o + j] = cx + local[j] * k;
        pos[o + j + 1] = cy + local[j + 1] * k;
        pos[o + j + 2] = cz + local[j + 2] * k;
      }

      if (s.beaconY > 0 && activeBeacons < MAX_BEACONS) {
        // Billboard disc toward camera.
        const bx = -dirZ;
        const bz = dirX;
        const r = Math.max(3.2, 6.5 * ratio);
        const c = s.beaconCol;
        this.beacons.add(
          bx * r, 0, bz * r,
          0, r, 0,
          dirX, 0, dirZ,
          cx, cy + s.beaconY * k, cz,
          c[0], c[1], c[2], 0.9,
        );
        activeBeacons++;
      }
    }

    this.landmarkMesh.updateVerticesData('position', pos);
    this.beacons.flush();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.horizonMesh.dispose();
    this.horizonMat.dispose();
    this.landmarkMesh.dispose();
    this.landmarkMat.dispose();
    this.beacons.dispose();
  }
}
