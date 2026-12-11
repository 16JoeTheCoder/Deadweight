import {
  Mesh, PhysicsAggregate, PhysicsBody, PhysicsShapeBox, Quaternion, TransformNode, Vector3,
} from '@babylonjs/core';
import { ALL_LIMB_BITS, LimbBit, PartState, isPlate, type MagneticTargetType } from '@shared/contracts';
import { Layer, looseCollideMask, setFlight, type IMagneticTarget } from '../core/magneticTarget';
import type { World } from '../core/World';
import type { Recyclable } from './DebrisPool';
import type { RigPart, RobotRig } from './ProceduralRobotRig';

export class ChassisPart implements IMagneticTarget, Recyclable {
  readonly id: string;
  readonly bit: LimbBit;
  readonly type: MagneticTargetType;
  readonly mass: number;
  readonly radius: number;
  readonly mesh: Mesh;
  readonly ownerId: string;
  state: PartState = PartState.ATTACHED;
  integrity: number;
  held = false;
  private aggregate: PhysicsAggregate | null = null;
  private shape: PhysicsShapeBox | null = null;
  private readonly restParent: TransformNode;
  private readonly restPosition: Vector3;
  private readonly size: Vector3;
  private readonly world: World;

  constructor(world: World, ownerId: string, rigPart: RigPart) {
    this.world = world;
    this.ownerId = ownerId;
    this.bit = rigPart.bit;
    this.id = `${ownerId}:${rigPart.bit}`;
    this.type = isPlate(rigPart.bit) ? 'ARMOR_PLATE' : 'LIMB';
    this.mass = world.config.combat.parts[rigPart.bit].mass;
    this.integrity = world.config.combat.parts[rigPart.bit].integrity;
    this.mesh = rigPart.mesh;
    this.size = rigPart.size;
    this.radius = rigPart.size.length() / 2;
    this.restParent = rigPart.mesh.parent as TransformNode;
    this.restPosition = rigPart.mesh.position.clone();
  }

  get body(): PhysicsBody | null {
    return this.aggregate?.body ?? null;
  }

  /** Tags this part's own meshes (not plates mounted on it) with its loose-item handle. */
  private tag(target: IMagneticTarget | undefined): void {
    for (const m of [this.mesh, ...this.mesh.getChildMeshes(true)]) {
      if (m.metadata?.bit === this.bit) m.metadata = { entityId: this.ownerId, bit: this.bit, target };
    }
  }

  /** World transform first, unparent, clean scaling, then bind a pooled rigid body. */
  detach(impulse: Vector3): void {
    if (this.state !== PartState.ATTACHED) return;
    this.mesh.computeWorldMatrix(true);
    const position = this.mesh.getAbsolutePosition().clone();
    const rotation = Quaternion.FromRotationMatrix(this.mesh.getWorldMatrix().getRotationMatrix());
    this.mesh.setParent(null);
    this.mesh.scaling.setAll(1);
    this.mesh.position.copyFrom(position);
    this.mesh.rotationQuaternion = rotation;
    this.mesh.computeWorldMatrix(true);

    this.world.debris.add(this);
    this.shape ??= new PhysicsShapeBox(Vector3.Zero(), Quaternion.Identity(), this.size, this.world.scene);
    this.shape.filterMembershipMask = Layer.DEBRIS;
    this.shape.filterCollideMask = looseCollideMask(Layer.DEBRIS);
    this.aggregate = new PhysicsAggregate(this.mesh, this.shape, { mass: this.mass }, this.world.scene);
    this.aggregate.body.applyImpulse(impulse.scale(this.mass), position);
    this.state = PartState.SEVERED;
    this.tag(this);
    this.world.targets.add(this);
  }

  private unbind(): void {
    if (this.held) setFlight(this, false);
    this.world.targets.delete(this);
    this.world.debris.remove(this);
    // The shape is cached on the part, so only the body goes.
    this.aggregate?.body.dispose();
    this.aggregate = null;
  }

  recycle(): void {
    this.unbind();
    this.state = PartState.DESTROYED;
    this.mesh.setEnabled(false);
  }

  reattach(): void {
    if (this.state === PartState.ATTACHED) return;
    this.unbind();
    this.mesh.setEnabled(true);
    this.mesh.parent = this.restParent;
    this.mesh.position.copyFrom(this.restPosition);
    this.mesh.rotationQuaternion = null;
    this.mesh.rotation.setAll(0);
    this.mesh.scaling.setAll(1);
    this.state = PartState.ATTACHED;
    this.tag(undefined);
  }
}

export class ModularChassis {
  readonly rig: RobotRig;
  readonly parts = new Map<LimbBit, ChassisPart>();

  constructor(world: World, ownerId: string, rig: RobotRig) {
    this.rig = rig;
    for (const bit of ALL_LIMB_BITS) this.parts.set(bit, new ChassisPart(world, ownerId, rig.parts.get(bit)!));
  }

  part(bit: LimbBit): ChassisPart {
    return this.parts.get(bit)!;
  }

  get attachedMask(): number {
    let mask = 0;
    for (const [bit, p] of this.parts) if (p.state === PartState.ATTACHED) mask |= bit;
    return mask;
  }

  /** Detach a part; a plate riding on a severed arm breaks off as separate debris first. */
  sever(bit: LimbBit, impulse: Vector3): boolean {
    if (bit === LimbBit.TORSO || this.part(bit).state !== PartState.ATTACHED) return false;
    if (bit === LimbBit.ARM_L) this.part(LimbBit.PLATE_ARM_L).detach(impulse);
    if (bit === LimbBit.ARM_R) this.part(LimbBit.PLATE_ARM_R).detach(impulse);
    this.part(bit).integrity = 0;
    this.part(bit).detach(impulse);
    return true;
  }

  /** A part can only dock if what it mounts on is attached. */
  canReattach(bit: LimbBit): boolean {
    const mount = bit === LimbBit.PLATE_ARM_L ? LimbBit.ARM_L : bit === LimbBit.PLATE_ARM_R ? LimbBit.ARM_R : null;
    return mount === null || this.part(mount).state === PartState.ATTACHED;
  }

  reattach(bit: LimbBit, integrityFloor: number): void {
    const p = this.part(bit);
    p.reattach();
    p.integrity = Math.max(p.integrity, integrityFloor);
  }

  restoreAll(config: World['config']): void {
    // ALL_LIMB_BITS lists limbs before the plates that mount on them.
    for (const bit of ALL_LIMB_BITS) {
      const p = this.part(bit);
      p.reattach();
      p.integrity = config.combat.parts[bit].integrity;
    }
  }
}
