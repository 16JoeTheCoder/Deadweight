import { UniversalCamera, Vector3 } from '@babylonjs/core';
import { LimbBit, PartState, type CameraMode } from '@shared/contracts';
import type { CombatEntity } from '../chassis/CombatEntity';
import type { World } from '../core/World';
import type { Aim } from '../magnetics/MagneticController';

/** Outside the camera's default mask, so meshes on it are not drawn. */
const HIDDEN_LAYER = 0x10000000;
const VISIBLE_LAYER = 0x0fffffff;
const DEG_TO_RAD = Math.PI / 180;
const MAX_SURGE_DEG = 8;
const SLIDE_DROP_LERP = 12;

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function finiteOr(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}

/** One rig for all views: anchored to the head (or chest), blended out along a boom for TPS. */
export class TrueFPSCamera {
  readonly camera: UniversalCamera;
  mode: CameraMode;
  private boom: number;
  private surge = 0;
  private roll = 0;
  private slideDrop = 0;
  private landDip = 0;
  private lastSinceLand: number;
  private readonly firstPersonMode: CameraMode;
  private readonly world: World;
  private readonly owner: CombatEntity;

  constructor(world: World, owner: CombatEntity) {
    this.world = world;
    this.owner = owner;
    this.mode = world.config.cameraMode;
    this.firstPersonMode = this.mode === 'BODYCAM' ? 'BODYCAM' : 'TRUE_FPS';
    this.boom = this.mode === 'TPS' ? 1 : 0;
    this.lastSinceLand = finiteOr(owner.motion.sinceLand, 99);
    this.camera = new UniversalCamera('eye', Vector3.Zero(), world.scene);
    this.camera.inputs.clear();
    this.camera.minZ = 0.05;
    world.scene.activeCamera = this.camera;
  }

  toggle(): void {
    this.mode = this.mode === 'TPS' ? this.firstPersonMode : 'TPS';
  }

  forward(): Vector3 {
    const { yaw, pitch } = this.owner.intent;
    return new Vector3(Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  }

  /** Crosshair ray, starting level with the head so the boom never aims at things behind the player. */
  aim(): Aim {
    const direction = this.forward();
    const skip = this.boom * this.world.config.camera.boomDistance;
    return { origin: this.camera.position.add(direction.scale(skip)), direction };
  }

  private setHidden(bit: LimbBit, hidden: boolean): void {
    const part = this.owner.chassis.part(bit);
    const mask = hidden && part.state === PartState.ATTACHED ? HIDDEN_LAYER : VISIBLE_LAYER;
    part.mesh.layerMask = mask;
    for (const m of part.mesh.getChildMeshes(true)) m.layerMask = mask;
  }

  update(dt: number): void {
    const cfg = this.world.config.camera;
    const motion = this.owner.motion;
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const { yaw, pitch } = this.owner.intent;
    this.boom += ((this.mode === 'TPS' ? 1 : 0) - this.boom) * Math.min(1, Math.max(0, finiteOr(cfg.boomLerp, 0)) * safeDt);

    // Motion feel driven strictly by owner.motion + live config.camera.
    const speed = Math.max(0, finiteOr(motion.speed, 0));
    const surgeStart = finiteOr(cfg.surgeStartSpeed, 0);
    const surgeFull = finiteOr(cfg.surgeFullSpeed, surgeStart);
    const surgeDenom = surgeFull - surgeStart;
    const surgeT = surgeDenom > 1e-4 ? clamp01((speed - surgeStart) / surgeDenom) : speed >= surgeFull ? 1 : 0;
    const surgeMaxRad = Math.max(0, Math.min(finiteOr(cfg.surgeMaxDeg, 0), MAX_SURGE_DEG)) * DEG_TO_RAD;
    const targetSurge = surgeT * surgeMaxRad;
    this.surge += (targetSurge - this.surge) * Math.min(1, Math.max(0, finiteOr(cfg.surgeLerp, 0)) * safeDt);

    // In Babylon LH coords (Z forward, X right, Y up), +rotZ leans top left (away from wallSide=+1).
    const wallSide = motion.state === 'WALLRUN' ? finiteOr(motion.wallSide, 0) : 0;
    const targetRoll = wallSide * finiteOr(cfg.wallRollDeg, 0) * DEG_TO_RAD;
    this.roll += (targetRoll - this.roll) * Math.min(1, Math.max(0, finiteOr(cfg.rollLerp, 0)) * safeDt);

    const targetSlideDrop = motion.state === 'SLIDE' ? Math.max(0, finiteOr(cfg.slideDrop, 0)) : 0;
    this.slideDrop += (targetSlideDrop - this.slideDrop) * Math.min(1, SLIDE_DROP_LERP * safeDt);

    // Detect landing by watching sinceLand drop rather than assuming frame ordering.
    const sinceLand = Math.max(0, finiteOr(motion.sinceLand, this.lastSinceLand));
    if (sinceLand < this.lastSinceLand) {
      const landSpeed = Math.max(0, finiteOr(motion.landSpeed, 0));
      const landMin = finiteOr(cfg.landMinSpeed, 0);
      const landFull = finiteOr(cfg.landFullSpeed, landMin);
      const landDenom = landFull - landMin;
      const impact = landDenom > 1e-4 ? clamp01((landSpeed - landMin) / landDenom) : landSpeed >= landFull ? 1 : 0;
      const dip = impact * Math.max(0, finiteOr(cfg.landDipMax, 0));
      if (dip > this.landDip) this.landDip = dip;
    }
    this.lastSinceLand = sinceLand;
    this.landDip += (0 - this.landDip) * Math.min(1, Math.max(0, finiteOr(cfg.landRecover, 0)) * safeDt);
    if (this.landDip < 1e-4) this.landDip = 0;

    const node = this.owner.node;
    node.computeWorldMatrix(true);
    for (const d of node.getDescendants(false)) d.computeWorldMatrix(true);

    const bodycam = this.firstPersonMode === 'BODYCAM';
    const anchorPart = this.owner.chassis.part(bodycam ? LimbBit.TORSO : LimbBit.HEAD);
    const flat = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const anchor = anchorPart.mesh.getAbsolutePosition().add(flat.scale(bodycam ? 0.3 : 0.08));
    anchor.y += (bodycam ? 0.15 : 0.03) - this.slideDrop - this.landDip;

    const right = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const offset = this.forward()
      .scale(-cfg.boomDistance)
      .add(right.scale(cfg.boomShoulder))
      .add(new Vector3(0, cfg.boomHeight, 0));
    let t = this.boom;
    if (t > 0.01 && offset.lengthSquared() > 1e-6) {
      const length = offset.length() * t;
      const hit = this.world.pick(anchor, offset.normalizeToNew(), length, this.owner.id);
      if (hit) t *= Math.max(0, Vector3.Distance(anchor, hit.point) - 0.25) / length;
    }
    this.camera.position.copyFrom(anchor.add(offset.scale(t)));
    this.camera.rotation.set(pitch, yaw, this.roll * (1 - this.boom));
    const baseFov = bodycam && this.mode !== 'TPS' ? cfg.bodycamFov : cfg.fov;
    this.camera.fov = finiteOr(baseFov, 1.1) + this.surge;

    this.setHidden(LimbBit.HEAD, this.boom < 0.25 && this.owner.alive);
  }
}
