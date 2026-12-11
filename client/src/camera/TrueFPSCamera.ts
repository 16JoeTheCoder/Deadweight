import { UniversalCamera, Vector3 } from '@babylonjs/core';
import { LimbBit, PartState, type CameraMode } from '@shared/contracts';
import type { CombatEntity } from '../chassis/CombatEntity';
import type { World } from '../core/World';
import type { Aim } from '../magnetics/MagneticController';

/** Outside the camera's default mask, so meshes on it are not drawn. */
const HIDDEN_LAYER = 0x10000000;
const VISIBLE_LAYER = 0x0fffffff;

/** One rig for all views: anchored to the head (or chest), blended out along a boom for TPS. */
export class TrueFPSCamera {
  readonly camera: UniversalCamera;
  mode: CameraMode;
  private boom: number;
  private readonly firstPersonMode: CameraMode;
  private readonly world: World;
  private readonly owner: CombatEntity;

  constructor(world: World, owner: CombatEntity) {
    this.world = world;
    this.owner = owner;
    this.mode = world.config.cameraMode;
    this.firstPersonMode = this.mode === 'BODYCAM' ? 'BODYCAM' : 'TRUE_FPS';
    this.boom = this.mode === 'TPS' ? 1 : 0;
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
    const { yaw, pitch } = this.owner.intent;
    this.boom += ((this.mode === 'TPS' ? 1 : 0) - this.boom) * Math.min(1, cfg.boomLerp * dt);

    const node = this.owner.node;
    node.computeWorldMatrix(true);
    for (const d of node.getDescendants(false)) d.computeWorldMatrix(true);

    const bodycam = this.firstPersonMode === 'BODYCAM';
    const anchorPart = this.owner.chassis.part(bodycam ? LimbBit.TORSO : LimbBit.HEAD);
    const flat = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const anchor = anchorPart.mesh.getAbsolutePosition().add(flat.scale(bodycam ? 0.3 : 0.08));
    anchor.y += bodycam ? 0.15 : 0.03;

    const right = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const offset = this.forward()
      .scale(-cfg.boomDistance)
      .add(right.scale(cfg.boomShoulder))
      .add(new Vector3(0, cfg.boomHeight, 0));
    let t = this.boom;
    if (t > 0.01) {
      const length = offset.length() * t;
      const hit = this.world.pick(anchor, offset.normalizeToNew(), length, this.owner.id);
      if (hit) t *= Math.max(0, Vector3.Distance(anchor, hit.point) - 0.25) / length;
    }
    this.camera.position.copyFrom(anchor.add(offset.scale(t)));
    this.camera.rotation.set(pitch, yaw, 0);
    this.camera.fov = bodycam && this.mode !== 'TPS' ? cfg.bodycamFov : cfg.fov;

    this.setHidden(LimbBit.HEAD, this.boom < 0.25 && this.owner.alive);
  }
}
