import {
  AbstractMesh, HavokPlugin, PhysicsRaycastResult, Ray, Scene, Vector3,
} from '@babylonjs/core';
import type { PhysicsEngine } from '@babylonjs/core/Physics/v2/physicsEngine';
import type { GameModeConfig } from '@shared/GameModeConfig';
import { DebrisPool } from '../chassis/DebrisPool';
import type { CombatEntity } from '../chassis/CombatEntity';
import type { Rifle } from '../chassis/Rifle';
import { Effects } from './Effects';
import { Layer, type IMagneticTarget } from './magneticTarget';

/** Metadata stamped on every pickable gameplay mesh. */
export interface HitTag {
  entityId?: string;
  bit?: number;
  target?: IMagneticTarget;
}

export interface Pick {
  mesh: AbstractMesh;
  point: Vector3;
  normal: Vector3;
  tag: HitTag;
}

export interface WorldHit {
  point: Vector3;
  normal: Vector3;
  distance: number;
}

/** Shared services and registries every gameplay system receives. */
export class World {
  readonly scene: Scene;
  readonly config: GameModeConfig;
  readonly plugin: HavokPlugin;
  readonly effects: Effects;
  readonly debris: DebrisPool;
  readonly entities: CombatEntity[] = [];
  readonly targets = new Set<IMagneticTarget>();
  readonly props: IMagneticTarget[] = [];
  readonly rifles: Rifle[] = [];
  private readonly rayResult = new PhysicsRaycastResult();

  constructor(scene: Scene, config: GameModeConfig, plugin: HavokPlugin) {
    this.scene = scene;
    this.config = config;
    this.plugin = plugin;
    this.effects = new Effects(scene, config.limits.maxDecals);
    this.debris = new DebrisPool(config.limits.maxDebris);
  }

  entity(id: string): CombatEntity | undefined {
    return this.entities.find((e) => e.id === id);
  }

  /** Visual-mesh raycast (hitscan and crosshair), ignoring one entity's own attached parts. */
  pick(origin: Vector3, direction: Vector3, length: number, ignoreEntityId?: string): Pick | null {
    const hit = this.scene.pickWithRay(new Ray(origin, direction, length), (m) => {
      if (!m.isPickable || !m.isEnabled() || !m.isVisible) return false;
      const tag = m.metadata as HitTag | null;
      return !(ignoreEntityId && tag?.entityId === ignoreEntityId && !tag.target?.body);
    });
    if (!hit?.pickedMesh || !hit.pickedPoint) return null;
    return {
      mesh: hit.pickedMesh,
      point: hit.pickedPoint,
      normal: hit.getNormal(true) ?? direction.scale(-1),
      tag: (hit.pickedMesh.metadata as HitTag) ?? {},
    };
  }

  /** Physics ray against static world geometry (default Layer.WORLD), returning hit info. */
  raycastWorld(from: Vector3, to: Vector3, collideWith: number = Layer.WORLD): WorldHit | null {
    const result = this.rayResult;
    result.reset();
    (this.scene.getPhysicsEngine() as PhysicsEngine).raycastToRef(from, to, result, { collideWith });
    if (!result.hasHit) return null;
    return {
      point: result.hitPointWorld.clone(),
      normal: result.hitNormalWorld.clone(),
      distance: result.hitDistance,
    };
  }

  /** Physics ray against static geometry and props. */
  solidBetween(from: Vector3, to: Vector3): boolean {
    const result = this.rayResult;
    result.reset();
    (this.scene.getPhysicsEngine() as PhysicsEngine).raycastToRef(from, to, result, {
      collideWith: Layer.WORLD | Layer.PROP,
    });
    return result.hasHit;
  }
}
