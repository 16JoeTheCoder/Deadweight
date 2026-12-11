import {
  Color3, Mesh, MeshBuilder, PhysicsAggregate, PhysicsBody, PhysicsShapeBox, Quaternion, TransformNode, Vector3,
} from '@babylonjs/core';
import { flatMaterial } from '../core/Arena';
import { Layer, looseCollideMask, setFlight, type IMagneticTarget } from '../core/magneticTarget';
import type { World } from '../core/World';

const RIFLE_SIZE = new Vector3(0.1, 0.18, 0.8);
let serial = 0;

/** Temporary hitscan test rifle: held by a hand node, or loose and magnetic. */
export class Rifle implements IMagneticTarget {
  readonly id = `rifle-${++serial}`;
  readonly type = 'WEAPON' as const;
  readonly ownerId = null;
  readonly radius = RIFLE_SIZE.z / 2;
  readonly mass: number;
  readonly mesh: Mesh;
  held = false;
  ammo: number;
  reloadRemaining = 0;
  private cooldown = 0;
  private aggregate: PhysicsAggregate | null = null;
  private readonly shape: PhysicsShapeBox;
  private readonly world: World;

  constructor(world: World) {
    this.world = world;
    this.mass = world.config.rifle.mass;
    this.ammo = world.config.rifle.magazine;
    const { x: width, y: height, z: depth } = RIFLE_SIZE;
    this.mesh = MeshBuilder.CreateBox(this.id, { width, height, depth }, world.scene);
    this.mesh.material = flatMaterial(world, 'gun', new Color3(0.08, 0.09, 0.1));
    const sight = MeshBuilder.CreateBox(`${this.id}-sight`, { width: 0.05, height: 0.07, depth: 0.2 }, world.scene);
    sight.material = flatMaterial(world, 'glow', new Color3(0.3, 0.9, 1), 0.9);
    sight.parent = this.mesh;
    sight.position.y = 0.12;
    sight.isPickable = false;
    this.shape = new PhysicsShapeBox(Vector3.Zero(), Quaternion.Identity(), RIFLE_SIZE, world.scene);
    world.rifles.push(this);
  }

  get body(): PhysicsBody | null {
    return this.aggregate?.body ?? null;
  }

  equip(hand: TransformNode): void {
    if (this.held) setFlight(this, false);
    this.world.targets.delete(this);
    this.aggregate?.body.dispose();
    this.aggregate = null;
    this.mesh.parent = hand;
    this.mesh.position.setAll(0);
    this.mesh.rotationQuaternion = null;
    this.mesh.rotation.setAll(0);
    this.mesh.isPickable = false;
    this.mesh.metadata = null;
  }

  drop(velocity: Vector3, at?: Vector3): void {
    this.mesh.setParent(null);
    this.mesh.scaling.setAll(1);
    if (at) this.mesh.position.copyFrom(at);
    this.mesh.rotationQuaternion ??= Quaternion.FromEulerVector(this.mesh.rotation);
    this.mesh.computeWorldMatrix(true);
    this.mesh.isPickable = true;
    this.mesh.metadata = { target: this };
    this.shape.filterMembershipMask = Layer.PROP;
    this.shape.filterCollideMask = looseCollideMask(Layer.PROP);
    this.aggregate = new PhysicsAggregate(this.mesh, this.shape, { mass: this.mass }, this.world.scene);
    this.aggregate.body.setLinearVelocity(velocity);
    this.world.targets.add(this);
    this.cooldown = this.reloadRemaining = 0;
    this.trim();
  }

  private trim(): void {
    const loose = this.world.rifles.filter((r) => r.body && !r.held);
    if (loose.length > this.world.config.limits.maxDroppedWeapons) loose[0].dispose();
  }

  dispose(): void {
    this.world.targets.delete(this);
    this.world.rifles.splice(this.world.rifles.indexOf(this), 1);
    this.aggregate?.body.dispose();
    this.aggregate = null;
    this.shape.dispose();
    this.mesh.dispose();
  }

  update(dt: number): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.reloadRemaining > 0) {
      this.reloadRemaining -= dt;
      if (this.reloadRemaining <= 0) {
        this.reloadRemaining = 0;
        this.ammo = this.world.config.rifle.magazine;
      }
    }
  }

  startReload(multiplier: number): void {
    if (this.reloadRemaining > 0 || this.ammo === this.world.config.rifle.magazine) return;
    this.reloadRemaining = this.world.config.rifle.reloadTime * multiplier;
  }

  /** Consumes a round if the gun can fire right now. */
  tryFire(reloadMultiplier: number): boolean {
    if (this.cooldown > 0 || this.reloadRemaining > 0) return false;
    if (this.ammo <= 0) {
      this.startReload(reloadMultiplier);
      return false;
    }
    this.ammo--;
    this.cooldown = this.world.config.rifle.fireInterval;
    return true;
  }
}
