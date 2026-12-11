import {
  Color3, PhysicsBody, PhysicsMotionType, PhysicsShapeCapsule, TransformNode, Vector3,
} from '@babylonjs/core';
import { LimbBit, PartState, isPlate } from '@shared/contracts';
import { deriveDebuffs, type Debuffs } from '@shared/limbs';
import { Layer } from '../core/magneticTarget';
import type { World } from '../core/World';
import { ModularChassis } from './ModularChassis';
import { HIP_HEIGHT, buildRobotRig } from './ProceduralRobotRig';
import { Rifle } from './Rifle';

/** What a driver (player input now, AI later) asks the body to do. */
export interface Intent {
  moveX: number;
  moveZ: number;
  yaw: number;
  pitch: number;
  jump: boolean;
  sprint: boolean;
}

export interface Damage {
  amount: number;
  /** Part that was struck. */
  bit: LimbBit;
  point: Vector3;
  /** Velocity change applied to the victim. */
  knockback: Vector3;
  instantKill?: boolean;
  sourceId?: string;
}

const PRONE_PITCH = Math.PI / 2 - 0.12;

/** The one combatant type: player, dummy, and later AI SEALs and enemies. */
export class CombatEntity {
  readonly id: string;
  readonly team: number;
  readonly chassis: ModularChassis;
  readonly intent: Intent = { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, jump: false, sprint: false };
  readonly spawn: Vector3;
  readonly spawnYaw: number;
  /** Capsule centre; feet are `height / 2` below. */
  readonly node: TransformNode;
  health: number;
  alive = true;
  weapon: Rifle | null = null;
  debuffs: Debuffs;
  /** Notified on every damaging hit (interrupts magnet recall). */
  onDamaged: ((d: Damage) => void) | null = null;
  private readonly body: PhysicsBody;
  private height: number;
  private stun = 0;
  private kickCooldown = 0;
  private respawnTimer = 0;
  private teleporting = 0;
  private readonly startsArmed: boolean;
  private readonly world: World;

  constructor(world: World, opts: { id: string; team: number; spawn: Vector3; yaw: number; accent: Color3; armed?: boolean }) {
    this.world = world;
    this.id = opts.id;
    this.team = opts.team;
    this.spawn = opts.spawn.clone();
    this.spawnYaw = opts.yaw;
    this.startsArmed = opts.armed ?? false;
    this.health = world.config.combat.coreHealth;
    this.height = world.config.movement.standHeight;

    this.node = new TransformNode(`${this.id}-body`, world.scene);
    this.node.position.copyFrom(this.spawn).y += this.height / 2;
    this.body = new PhysicsBody(this.node, PhysicsMotionType.DYNAMIC, false, world.scene);
    this.body.shape = this.capsule(this.height);
    this.lockRotation();

    this.chassis = new ModularChassis(world, this.id, buildRobotRig(world, this.id, opts.accent));
    this.chassis.rig.root.parent = this.node;
    this.chassis.rig.root.position.y = -this.height / 2;
    this.intent.yaw = opts.yaw;
    this.debuffs = deriveDebuffs(this.chassis.attachedMask, world.config);
    world.entities.push(this);
    if (this.startsArmed) this.give(new Rifle(world));
  }

  private capsule(height: number): PhysicsShapeCapsule {
    const r = Math.min(this.world.config.movement.capsuleRadius, height / 2 - 0.01);
    const shape = new PhysicsShapeCapsule(
      new Vector3(0, -height / 2 + r, 0), new Vector3(0, height / 2 - r, 0), r, this.world.scene,
    );
    shape.material = { friction: 0, restitution: 0 };
    shape.filterMembershipMask = Layer.ENTITY;
    shape.filterCollideMask = Layer.WORLD | Layer.ENTITY | Layer.PROP;
    return shape;
  }

  /** Zero inertia keeps the capsule upright. */
  private lockRotation(): void {
    this.body.setMassProperties({ mass: this.world.config.movement.entityMass, inertia: Vector3.Zero() });
  }

  get position(): Vector3 {
    return this.node.position;
  }

  get feetY(): number {
    return this.node.position.y - this.height / 2;
  }

  /** Vertical segment used for proximity and projectile hit tests. */
  hitSegment(): [Vector3, Vector3] {
    const half = Math.max(0, this.height / 2 - this.world.config.movement.capsuleRadius);
    return [this.position.add(new Vector3(0, -half, 0)), this.position.add(new Vector3(0, half, 0))];
  }

  chestPosition(): Vector3 {
    return new Vector3(this.position.x, this.feetY + this.height * 0.65, this.position.z);
  }

  velocity(): Vector3 {
    return this.body.getLinearVelocity();
  }

  grounded(): boolean {
    const to = this.position.add(new Vector3(0, -this.height / 2 - 0.12, 0));
    return this.world.solidBetween(this.position.clone(), to);
  }

  private setHeight(height: number): void {
    if (height === this.height) return;
    const feet = this.feetY;
    const old = this.body.shape;
    this.height = height;
    this.body.shape = this.capsule(height);
    old?.dispose();
    this.lockRotation();
    this.moveTo(new Vector3(this.position.x, feet + height / 2 + 0.02, this.position.z));
    this.chassis.rig.root.position.y = -height / 2;
  }

  private moveTo(position: Vector3): void {
    this.body.disablePreStep = false;
    this.node.position.copyFrom(position);
    this.teleporting = 2;
  }

  /** Re-evaluate limb-loss state. Safe to call any time. */
  refresh(): void {
    this.debuffs = deriveDebuffs(this.chassis.attachedMask, this.world.config);
    if (!this.alive) return;
    if (this.debuffs.dead) {
      this.die();
      return;
    }
    const m = this.world.config.movement;
    this.setHeight(this.debuffs.forcedProne ? m.proneHeight : m.standHeight);
    const { hips } = this.chassis.rig;
    if (this.debuffs.forcedProne) {
      hips.position.set(0, 0.28, -0.45);
      hips.rotation.x = PRONE_PITCH;
    } else {
      hips.position.set(0, HIP_HEIGHT, 0);
      hips.rotation.x = 0;
    }
    if (this.weapon) {
      if (this.debuffs.weaponsDisabled) this.dropWeapon();
      else this.weapon.equip(this.weaponHand()!);
    }
  }

  private weaponHand(): TransformNode | null {
    const { left, right } = this.chassis.rig.hands;
    if (this.chassis.part(LimbBit.ARM_R).state === PartState.ATTACHED) return right;
    if (this.chassis.part(LimbBit.ARM_L).state === PartState.ATTACHED) return left;
    return null;
  }

  /** Returns false if this entity has no hand free for it. */
  give(rifle: Rifle): boolean {
    const hand = this.weaponHand();
    if (!hand || this.weapon || !this.alive) return false;
    this.weapon = rifle;
    rifle.equip(hand);
    return true;
  }

  dropWeapon(): void {
    if (!this.weapon) return;
    const forward = new Vector3(Math.sin(this.intent.yaw), 0.4, Math.cos(this.intent.yaw));
    this.weapon.drop(forward.scale(3), this.chestPosition().add(forward.scale(0.7)));
    this.weapon = null;
  }

  sever(bit: LimbBit, impulse?: Vector3): void {
    this.node.computeWorldMatrix(true);
    const at = this.chassis.part(bit).mesh.getAbsolutePosition().clone();
    const out = impulse ?? at.subtract(this.position).normalize().scale(this.world.config.combat.detachImpulse);
    if (!this.chassis.sever(bit, out)) return;
    if (isPlate(bit)) this.world.effects.sparks(at);
    else this.world.effects.gore(this.world.config.goreProfile, at);
    this.refresh();
  }

  reattach(bit: LimbBit): void {
    this.chassis.reattach(bit, this.world.config.combat.parts[bit].integrity / 2);
    this.refresh();
  }

  applyDamage(d: Damage): void {
    if (!this.alive) return;
    const combat = this.world.config.combat;
    this.onDamaged?.(d);
    if (d.knockback.lengthSquared() > 0.01) {
      this.body.setLinearVelocity(this.velocity().add(d.knockback));
      this.stun = combat.knockbackStun;
    }
    if (d.instantKill) {
      this.health = 0;
      this.sever(LimbBit.HEAD, d.knockback.scale(0.5));
      if (this.alive) this.die();
      return;
    }
    const part = this.chassis.part(d.bit);
    part.integrity -= d.amount;
    if (isPlate(d.bit)) {
      // Armor soaks the whole hit.
      if (part.integrity <= 0) this.sever(d.bit);
      return;
    }
    const core = d.bit === LimbBit.TORSO || d.bit === LimbBit.HEAD;
    this.health -= core ? d.amount : d.amount * combat.limbCoreFraction;
    if (part.integrity <= 0) this.sever(d.bit);
    if (this.alive && this.health <= 0) this.die();
  }

  /** Nearest attached part to a world point, for impacts that struck no mesh. */
  nearestPart(point: Vector3): LimbBit {
    let best: LimbBit = LimbBit.TORSO;
    let bestDistance = Infinity;
    for (const [bit, part] of this.chassis.parts) {
      if (part.state !== PartState.ATTACHED) continue;
      const distance = Vector3.DistanceSquared(part.mesh.getAbsolutePosition(), point);
      if (distance < bestDistance) [best, bestDistance] = [bit, distance];
    }
    return best;
  }

  kick(): void {
    const kick = this.world.config.combat.kick;
    if (!this.alive || !this.debuffs.canKick || this.kickCooldown > 0) return;
    this.kickCooldown = kick.cooldown;
    const forward = new Vector3(Math.sin(this.intent.yaw), 0, Math.cos(this.intent.yaw));
    for (const other of this.world.entities) {
      if (other === this || !other.alive) continue;
      const to = other.position.subtract(this.position);
      if (to.length() > kick.range || Vector3.Dot(to.normalize(), forward) < 0.5) continue;
      const point = other.position.subtract(forward.scale(0.4));
      this.world.effects.sparks(point);
      other.applyDamage({
        amount: kick.damage, bit: LimbBit.TORSO, point, sourceId: this.id,
        knockback: forward.scale(kick.knockback).add(new Vector3(0, 2, 0)),
      });
    }
  }

  private die(): void {
    this.alive = false;
    this.health = 0;
    this.dropWeapon();
    this.respawnTimer = this.world.config.combat.respawnDelay;
  }

  respawn(): void {
    this.chassis.restoreAll(this.world.config);
    this.alive = true;
    this.health = this.world.config.combat.coreHealth;
    this.stun = this.respawnTimer = 0;
    this.intent.yaw = this.spawnYaw;
    this.intent.pitch = 0;
    this.refresh();
    this.moveTo(this.spawn.add(new Vector3(0, this.height / 2 + 0.05, 0)));
    this.body.setLinearVelocity(Vector3.Zero());
    if (this.startsArmed) {
      if (this.weapon) this.weapon.ammo = this.world.config.rifle.magazine;
      else this.give(new Rifle(this.world));
    }
  }

  fixedUpdate(dt: number): void {
    const cfg = this.world.config.movement;
    if (this.teleporting > 0 && --this.teleporting === 0) this.body.disablePreStep = true;
    this.stun = Math.max(0, this.stun - dt);
    this.kickCooldown = Math.max(0, this.kickCooldown - dt);
    this.weapon?.update(dt);
    this.chassis.rig.root.rotation.y = this.intent.yaw;

    if (!this.alive) {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) this.respawn();
      return;
    }
    if (this.feetY < -10) this.respawn();
    if (this.stun > 0) return;

    const base = this.debuffs.forcedProne
      ? cfg.crawlSpeed
      : this.intent.sprint && this.debuffs.legCount === 2 ? cfg.sprintSpeed : cfg.walkSpeed;
    const sin = Math.sin(this.intent.yaw);
    const cos = Math.cos(this.intent.yaw);
    const { moveX, moveZ } = this.intent;
    const want = new Vector3(moveX * cos + moveZ * sin, 0, moveZ * cos - moveX * sin);
    if (want.lengthSquared() > 1) want.normalize();
    want.scaleInPlace(base * this.debuffs.speedMultiplier);

    const v = this.velocity();
    const delta = want.subtract(new Vector3(v.x, 0, v.z));
    const step = cfg.acceleration * dt;
    if (delta.length() > step) delta.normalize().scaleInPlace(step);
    let vy = v.y;
    if (this.intent.jump && this.debuffs.legCount === 2 && this.grounded()) vy = cfg.jumpSpeed;
    this.body.setLinearVelocity(new Vector3(v.x + delta.x, vy, v.z + delta.z));
  }
}
