// Slice 9 client crowd renderer: draws up to 80 zombies + 150 horde pile bodies in <= 8 draw calls via thin instances
// with per-instance tint variation (no two identical in 10), pose-snapping 30 fps lope/crawl/leap/pin/fuse motion,
// distinct silhouettes & glowing weak points for Yoke, Trawler, and Landslide (readable at 20-40 m), and up to 6 hero slots.
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { LimbBit } from '@shared/contracts';
import { ABOM_DEFS, MAX_PILES, ZKind, ZOMBIE_SLOTS, ZState } from '@shared/horde';
import { wrapAngle } from '@shared/math';
import type { ClientSession } from '@shared/net';
import { Cell, type Effects } from './fx';
import type { Stage } from './stage';

const MAX_PILE_INSTANCES = 150;
const HERO_SLOTS = 6;
/** 16 distinct weathered skin/cloth tints so no two zombies look identical in a group of 10. */
const TINTS: [number, number, number][] = [
  [0.44, 0.41, 0.35], [0.38, 0.43, 0.36], [0.49, 0.39, 0.33], [0.35, 0.36, 0.38],
  [0.46, 0.44, 0.34], [0.41, 0.35, 0.34], [0.34, 0.39, 0.37], [0.51, 0.43, 0.37],
  [0.37, 0.34, 0.31], [0.43, 0.40, 0.41], [0.47, 0.37, 0.31], [0.39, 0.41, 0.33],
  [0.33, 0.35, 0.33], [0.48, 0.42, 0.36], [0.42, 0.38, 0.34], [0.36, 0.33, 0.35],
];

const qRot = new Quaternion(), vPos = new Vector3(), vScale = new Vector3(), mat = new Matrix();

interface CollapseBody { x: number; y: number; z: number; vx: number; vy: number; vz: number; yaw: number; t: number }

export class Crowd {
  private readonly fx: Effects;
  /** Thin-instanced meshes: runner crowd, pile crowd, Yoke, Trawler, Landslide, weak-sac glow. (6 draw calls total!) */
  private readonly runnerMesh: Mesh;
  private readonly pileMesh: Mesh;
  private readonly yokeMesh: Mesh;
  private readonly trawlerMesh: Mesh;
  private readonly landslideMesh: Mesh;
  private readonly weakMesh: Mesh;

  private readonly runnerMat = new Float32Array(ZOMBIE_SLOTS * 16);
  private readonly runnerCol = new Float32Array(ZOMBIE_SLOTS * 4);
  private readonly pileMat = new Float32Array(MAX_PILE_INSTANCES * 16);
  private readonly pileCol = new Float32Array(MAX_PILE_INSTANCES * 4);
  private readonly yokeMat = new Float32Array(12 * 16);
  private readonly trawlerMat = new Float32Array(4 * 16);
  private readonly landslideMat = new Float32Array(4 * 16);
  private readonly weakMat = new Float32Array(20 * 16);

  private readonly lastMask = new Uint8Array(ZOMBIE_SLOTS).fill(0x3f);
  private readonly prevPileLive = new Uint8Array(MAX_PILES);
  private readonly falling: CollapseBody[] = [];
  /** Ground height lookup for non-airborne zombies. */
  floorAt: (x: number, z: number) => number = () => 0;
  /** Active hero slots used (capped at 6 by prompt). */
  heroCount = 0;

  constructor(stage: Stage, fx: Effects) {
    this.fx = fx;
    const sc = stage.scene;

    // Build distinct readable silhouettes for Runner, Yoke, Trawler, Landslide, and weak-point sacs.
    const fleshMat = new StandardMaterial('deadFlesh', sc);
    fleshMat.diffuseColor = new Color3(0.86, 0.84, 0.8);
    fleshMat.specularColor = new Color3(0.28, 0.25, 0.22); // wet sheen
    fleshMat.specularPower = 38;

    const abomMat = new StandardMaterial('deadAbom', sc);
    abomMat.diffuseColor = new Color3(0.46, 0.34, 0.3);
    abomMat.specularColor = new Color3(0.35, 0.26, 0.24);
    abomMat.specularPower = 48;

    const weakMat = new StandardMaterial('deadWeak', sc);
    weakMat.diffuseColor = new Color3(0.95, 0.28, 0.14);
    weakMat.emissiveColor = new Color3(0.72, 0.16, 0.06);

    this.runnerMesh = this.buildRunnerMesh(sc, fleshMat, 'zRunner');
    this.pileMesh = this.buildRunnerMesh(sc, fleshMat, 'zPile');
    this.yokeMesh = this.buildYokeMesh(sc, abomMat);
    this.trawlerMesh = this.buildTrawlerMesh(sc, abomMat);
    this.landslideMesh = this.buildLandslideMesh(sc, abomMat);
    this.weakMesh = CreateSphere('zWeak', { diameter: 0.62, segments: 8 }, sc);
    this.weakMesh.material = weakMat;
    this.weakMesh.isPickable = false;
    this.weakMesh.alwaysSelectAsActiveMesh = true;
    this.weakMesh.setEnabled(false);

    // Pre-fill pile tint variation
    for (let i = 0; i < MAX_PILE_INSTANCES; i++) {
      const t = TINTS[i % TINTS.length];
      this.pileCol[i * 4] = t[0]; this.pileCol[i * 4 + 1] = t[1]; this.pileCol[i * 4 + 2] = t[2]; this.pileCol[i * 4 + 3] = 1;
    }
  }

  private buildRunnerMesh(sc: Stage['scene'], mat: StandardMaterial, name: string): Mesh {
    const parts: Mesh[] = [];
    const add = (w: number, h: number, d: number, x: number, y: number, z: number, rx = 0): void => {
      const m = CreateBox(name + parts.length, { width: w, height: h, depth: d }, sc);
      m.position.set(x, y, z); m.rotation.x = rx;
      parts.push(m);
    };
    // Hunched loping runner silhouette (1.8 m tall, long reaching arms)
    add(0.26, 0.28, 0.28, 0, 1.58, 0.16); // head
    add(0.44, 0.62, 0.28, 0, 1.16, 0.06, 0.22); // torso pitched forward
    add(0.13, 0.72, 0.13, -0.32, 1.05, 0.24, -0.55); // long left arm
    add(0.13, 0.72, 0.13, 0.32, 1.05, 0.24, -0.55); // long right arm
    add(0.16, 0.78, 0.16, -0.16, 0.42, -0.02, 0.1); // left leg
    add(0.16, 0.78, 0.16, 0.16, 0.42, 0.08, -0.15); // right leg
    const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
    merged.name = name; merged.material = mat; merged.isPickable = false; merged.alwaysSelectAsActiveMesh = true;
    merged.setEnabled(false);
    return merged;
  }

  private buildYokeMesh(sc: Stage['scene'], mat: StandardMaterial): Mesh {
    // Tall, top-heavy 2-body silhouette (~2.2 m, wide hunched shoulders & dual slam arms)
    const parts: Mesh[] = [];
    const add = (w: number, h: number, d: number, x: number, y: number, z: number, rx = 0): void => {
      const m = CreateBox('yk' + parts.length, { width: w, height: h, depth: d }, sc);
      m.position.set(x, y, z); m.rotation.x = rx; parts.push(m);
    };
    add(0.78, 0.85, 0.56, 0, 1.48, 0.05, 0.18); // twin fused torso
    add(0.32, 0.34, 0.32, -0.18, 2.02, 0.18); // left head
    add(0.3, 0.32, 0.3, 0.2, 1.96, 0.12); // rider head
    add(0.24, 1.05, 0.24, -0.54, 1.32, 0.28, -0.45); // slam arm L
    add(0.24, 1.05, 0.24, 0.54, 1.32, 0.28, -0.45); // slam arm R
    add(0.24, 0.96, 0.24, -0.24, 0.48, 0); add(0.24, 0.96, 0.24, 0.24, 0.48, 0);
    const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
    merged.name = 'zYoke'; merged.material = mat; merged.isPickable = false; merged.alwaysSelectAsActiveMesh = true;
    merged.setEnabled(false);
    return merged;
  }

  private buildTrawlerMesh(sc: Stage['scene'], mat: StandardMaterial): Mesh {
    // Wide low 6-body charger (~2.4 m tall, 2.6 m wide, gaping front maw & 4 sprawled leg shoulders)
    const parts: Mesh[] = [];
    const add = (w: number, h: number, d: number, x: number, y: number, z: number, rx = 0): void => {
      const m = CreateBox('tr' + parts.length, { width: w, height: h, depth: d }, sc);
      m.position.set(x, y, z); m.rotation.x = rx; parts.push(m);
    };
    add(1.85, 1.15, 2.1, 0, 1.15, 0); // wide hunched body
    add(1.2, 0.42, 0.8, 0, 1.68, 0.82, -0.25); // upper jaw
    add(1.1, 0.32, 0.85, 0, 0.85, 0.9, 0.28); // lower jaw
    for (const sx of [-1.15, 1.15]) for (const sz of [-0.75, 0.72]) add(0.45, 1.05, 0.45, sx, 0.52, sz);
    const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
    merged.name = 'zTrawler'; merged.material = mat; merged.isPickable = false; merged.alwaysSelectAsActiveMesh = true;
    merged.setEnabled(false);
    return merged;
  }

  private buildLandslideMesh(sc: Stage['scene'], mat: StandardMaterial): Mesh {
    // 3.4 m tower with one colossal slamming arm and wide knee pillars
    const parts: Mesh[] = [];
    const add = (w: number, h: number, d: number, x: number, y: number, z: number, rz = 0): void => {
      const m = CreateBox('ls' + parts.length, { width: w, height: h, depth: d }, sc);
      m.position.set(x, y, z); m.rotation.z = rz; parts.push(m);
    };
    add(1.45, 1.65, 1.05, 0, 2.15, 0); // massive rib-cage torso
    add(0.55, 0.55, 0.55, -0.1, 3.18, 0.15); // fused crest head
    add(0.75, 2.35, 0.75, 1.12, 1.75, 0.28, -0.15); // colossal right slam arm
    add(0.32, 1.25, 0.32, -0.95, 1.85, 0.1, 0.2); // small left arm
    add(0.48, 1.35, 0.48, -0.52, 0.68, 0); add(0.48, 1.35, 0.48, 0.52, 0.68, 0); // knee pillars
    const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
    merged.name = 'zLandslide'; merged.material = mat; merged.isPickable = false; merged.alwaysSelectAsActiveMesh = true;
    merged.setEnabled(false);
    return merged;
  }

  shift(dx: number, dz: number): void {
    for (const f of this.falling) { f.x += dx; f.z += dz; }
  }

  clear(): void {
    this.falling.length = 0;
    this.prevPileLive.fill(0);
    this.lastMask.fill(0x3f);
    for (const m of [this.runnerMesh, this.pileMesh, this.yokeMesh, this.trawlerMesh, this.landslideMesh, this.weakMesh]) {
      m.thinInstanceCount = 0; m.setEnabled(false);
    }
  }

  update(session: ClientSession, dt: number): void {
    const smooth = 1 - Math.exp(-14 * dt);
    let rCount = 0, yCount = 0, tCount = 0, lCount = 0, wCount = 0, heroes = 0;

    // 1. Update zombies (thin instances + cosmetic limb-loss bursts + pose-snapping 30 fps feel).
    for (let i = 0; i < session.zombies.length; i++) {
      const z = session.zombies[i];
      if (!z.present) { this.lastMask[i] = 0x3f; continue; }

      // Cosmetic severed limb blood burst when mask drops a bit.
      if (z.mask !== this.lastMask[i]) {
        const lost = this.lastMask[i] & ~z.mask;
        this.lastMask[i] = z.mask;
        if (lost) {
          this.fx.spawn(Cell.DROP, false, z.x, z.y + (lost & LimbBit.HEAD ? 1.65 : 1.0), z.z, (Math.random() - 0.5) * 4, 2.5, (Math.random() - 0.5) * 4, 0.14, 0.4, 0.35, 0.72, 0.08, 0.06, 0.9, 1, 0.3);
        }
      }

      z.x += (z.tx - z.x) * smooth;
      z.z += (z.tz - z.z) * smooth;
      const gy = z.high ? z.ty : this.floorAt(z.x, z.z);
      z.y += (gy - z.y) * smooth;
      z.yaw = wrapAngle(z.yaw + wrapAngle(z.tyaw - z.yaw) * smooth);
      z.animT += dt * (z.state === ZState.RUN ? 2.4 : z.state === ZState.FUSE ? 4.5 : 1.4);

      // Pose-snapping cadence (hold ~2-3 frames @ 30 fps)
      const snapped = Math.floor(z.animT * 12) / 12;
      const bob = z.state === ZState.RUN ? Math.abs(Math.sin(snapped * Math.PI * 2)) * 0.12 : 0;
      const pitch = z.state === ZState.CRAWL ? 1.25 : z.state === ZState.LEAP ? 0.55 : z.state === ZState.PIN ? 0.95 : z.state === ZState.KNEEL ? 0.32 : 0;
      const roll = z.state === ZState.FUSE ? Math.sin(snapped * 18) * 0.35 : z.state === ZState.STAGGER ? -0.28 : Math.sin(snapped * Math.PI * 2) * 0.08;

      if (heroes < HERO_SLOTS && (z.state === ZState.PIN || z.state === ZState.LEAP || z.state === ZState.FUSE || z.mask !== 0x3f)) heroes++;

      if (z.kind <= ZKind.LEAPER) {
        const scY = z.state === ZState.CRAWL ? 0.65 : (z.mask & LimbBit.HEAD ? 1.0 : 0.82);
        const scX = z.kind === ZKind.LEAPER ? 0.92 : 1.0;
        vScale.set(scX, scY, 1);
        Quaternion.RotationYawPitchRollToRef(z.yaw, pitch, roll, qRot);
        vPos.set(z.x, z.y + bob, z.z);
        Matrix.ComposeToRef(vScale, qRot, vPos, mat);
        mat.copyToArray(this.runnerMat, rCount * 16);
        const tint = TINTS[(i * 7 + z.kind * 3) % TINTS.length];
        // Slight fuse/leaper visual cue
        const hot = z.state === ZState.FUSE ? 0.25 : z.kind === ZKind.LEAPER ? 0.1 : 0;
        this.runnerCol[rCount * 4] = Math.min(1, tint[0] + hot);
        this.runnerCol[rCount * 4 + 1] = tint[1];
        this.runnerCol[rCount * 4 + 2] = tint[2];
        this.runnerCol[rCount * 4 + 3] = 1;
        rCount++;
      } else {
        const def = ABOM_DEFS[z.kind];
        vScale.set(1, z.state === ZState.KNEEL ? 0.7 : 1, 1);
        Quaternion.RotationYawPitchRollToRef(z.yaw, pitch, roll, qRot);
        vPos.set(z.x, z.y + bob * 1.4, z.z);
        Matrix.ComposeToRef(vScale, qRot, vPos, mat);
        if (z.kind === ZKind.YOKE && yCount < 12) mat.copyToArray(this.yokeMat, yCount++ * 16);
        else if (z.kind === ZKind.TRAWLER && tCount < 4) mat.copyToArray(this.trawlerMat, tCount++ * 16);
        else if (z.kind === ZKind.LANDSLIDE && lCount < 4) mat.copyToArray(this.landslideMat, lCount++ * 16);

        // Glowing weak-point marker readable from 20–40 m!
        if (def && wCount < 20) {
          const sy = Math.sin(z.yaw), cy = Math.cos(z.yaw);
          const wy = z.y + (z.kind === ZKind.LANDSLIDE && z.state === ZState.KNEEL ? def.weakY * 0.65 : def.weakY);
          vScale.setAll(def.weakR * 2.1 * (0.9 + 0.15 * Math.sin(z.animT * 6)));
          vPos.set(z.x + sy * def.weakZ, wy, z.z + cy * def.weakZ);
          Matrix.ComposeToRef(vScale, Quaternion.Identity(), vPos, mat);
          mat.copyToArray(this.weakMat, wCount++ * 16);
        }
      }
    }
    this.heroCount = heroes;

    // 2. Update horde piles (deterministic body ramp from seed/height/feed + falling bodies on collapse).
    let pCount = 0;
    for (let i = 0; i < session.piles.length; i++) {
      const p = session.piles[i];
      if (this.prevPileLive[i] && !p.live) {
        // Pile collapsed: spawn tumbling baked fall bodies!
        for (let k = 0; k < 18 && this.falling.length < 48; k++) {
          const a = (k * 0.7) % (Math.PI * 2);
          this.falling.push({ x: p.x + p.nx * (0.6 + (k % 4) * 0.4), y: p.y + 0.5 + (k % 5) * 0.6, z: p.z + p.nz * (0.6 + (k % 4) * 0.4), vx: p.nx * 3.5 + Math.cos(a) * 2.4, vy: 2.5 + (k % 3), vz: p.nz * 3.5 + Math.sin(a) * 2.4, yaw: a, t: 2.2 });
        }
      }
      this.prevPileLive[i] = p.live ? 1 : 0;
      if (!p.live || p.feed <= 0) continue;
      const bodies = Math.min(60, Math.max(4, p.feed), MAX_PILE_INSTANCES - pCount);
      const tx = -p.nz, tz = p.nx;
      for (let b = 0; b < bodies; b++) {
        // Deterministic ramp placement from (p.id, b, p.height)
        const u = (b + 0.5) / bodies;
        const h = u * p.height;
        const depth = (1 - u * 0.72) * (1.2 + p.height * 0.45);
        const across = (((b * 37 + p.id * 13) % 100) / 100 - 0.5) * (2.6 * (1 - u * 0.35));
        const bx = p.x + p.nx * depth + tx * across;
        const bz = p.z + p.nz * depth + tz * across;
        const by = p.y + h;
        const yaw = Math.atan2(-p.nx, -p.nz) + ((b % 5) - 2) * 0.16;
        Quaternion.RotationYawPitchRollToRef(yaw, 0.75, ((b % 3) - 1) * 0.25, qRot);
        vScale.set(0.95, 0.85, 0.95);
        vPos.set(bx, by, bz);
        Matrix.ComposeToRef(vScale, qRot, vPos, mat);
        mat.copyToArray(this.pileMat, pCount++ * 16);
      }
    }
    // Step falling collapsed bodies
    for (let i = this.falling.length - 1; i >= 0; i--) {
      const f = this.falling[i];
      f.t -= dt;
      if (f.t <= 0) { this.falling.splice(i, 1); continue; }
      f.vy -= 14 * dt;
      f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt;
      const gy = this.floorAt(f.x, f.z);
      if (f.y < gy) { f.y = gy; f.vx *= 0.6; f.vz *= 0.6; f.vy = 0; }
      if (pCount < MAX_PILE_INSTANCES) {
        Quaternion.RotationYawPitchRollToRef(f.yaw, 1.4, f.t * 3, qRot);
        vScale.set(0.9, 0.75, 0.9); vPos.set(f.x, f.y + 0.2, f.z);
        Matrix.ComposeToRef(vScale, qRot, vPos, mat);
        mat.copyToArray(this.pileMat, pCount++ * 16);
      }
    }

    this.upload(this.runnerMesh, this.runnerMat, rCount, this.runnerCol);
    this.upload(this.pileMesh, this.pileMat, pCount, this.pileCol);
    this.upload(this.yokeMesh, this.yokeMat, yCount);
    this.upload(this.trawlerMesh, this.trawlerMat, tCount);
    this.upload(this.landslideMesh, this.landslideMat, lCount);
    this.upload(this.weakMesh, this.weakMat, wCount);
  }

  private upload(mesh: Mesh, buf: Float32Array, count: number, col?: Float32Array): void {
    mesh.setEnabled(count > 0);
    if (!count) { mesh.thinInstanceCount = 0; return; }
    if (mesh.thinInstanceCount === 0) {
      mesh.thinInstanceSetBuffer('matrix', buf, 16, false);
      if (col) mesh.thinInstanceSetBuffer('color', col, 4, false);
    } else {
      mesh.thinInstanceBufferUpdated('matrix');
      if (col) mesh.thinInstanceBufferUpdated('color');
    }
    mesh.thinInstanceCount = count;
  }

  dispose(): void {
    for (const m of [this.runnerMesh, this.pileMesh, this.yokeMesh, this.trawlerMesh, this.landslideMesh, this.weakMesh]) m.dispose();
  }
}
