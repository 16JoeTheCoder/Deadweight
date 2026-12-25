import { Vector3, type PhysicsBody, type TransformNode } from '@babylonjs/core';
import type { Debuffs } from '@shared/limbs';
import { IDLE_MOTION, type MotionSnapshot, type MoveState } from '@shared/motion';
import { Layer } from '../core/magneticTarget';
import type { World, WorldHit } from '../core/World';
import type { Intent } from '../chassis/CombatEntity';

export interface MotorHost {
  readonly world: World;
  readonly body: PhysicsBody;
  readonly node: TransformNode;
  readonly intent: Intent;
  readonly debuffs: Debuffs;
  readonly height: number;
  setHeight(height: number): void;
}

const WALKABLE_NORMAL_Y = 0.7;
const WALL_MAX_NORMAL_Y = 0.2;
const WALL_PROBE_ANGLE_SIN = Math.sin(Math.PI / 6);
const WALL_PROBE_ANGLE_COS = Math.cos(Math.PI / 6);
const GROUND_MASK = Layer.WORLD | Layer.PROP;
const WALL_REGRAB_DOT = 0.9;
const JUMP_DETACH_WINDOW = 0.08;

/**
 * Single owner of entity velocity: walk, sprint, coyote/buffered jump,
 * air control, slope-aware momentum slide, wall-run, wall-jump, landing detection.
 */
export class PlayerMotor {
  readonly motion: MotionSnapshot = { ...IDLE_MOTION };

  private readonly host: MotorHost;
  private state: MoveState = 'GROUND';
  private stun = 0;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private prevJump = false;
  private slideCooldown = 0;
  private wallRunTime = 0;
  private wallSide: -1 | 0 | 1 = 0;
  private readonly wallNormal = Vector3.Zero();
  private readonly wallDir = Vector3.Zero();
  private readonly lastWallNormal = Vector3.Zero();
  private wallLockout = 0;
  private peakFallSpeed = 0;
  private wasGrounded = true;

  // Scratch vectors to keep 120 Hz fixed steps allocation-free.
  private readonly rayFrom = Vector3.Zero();
  private readonly rayTo = Vector3.Zero();
  private readonly outVel = Vector3.Zero();
  private readonly groundNormal = new Vector3(0, 1, 0);

  constructor(host: MotorHost) {
    this.host = host;
  }

  get velocity(): Vector3 {
    return this.host.body.getLinearVelocity();
  }

  get grounded(): boolean {
    return this.motion.grounded;
  }

  /** Route all external velocity impulses (knockback, kicks) through the motor. */
  addImpulse(impulse: Vector3, stunSeconds = 0): void {
    if (this.state === 'WALLRUN') this.exitWallRun(false);
    const v = this.velocity;
    this.outVel.set(v.x + impulse.x, v.y + impulse.y, v.z + impulse.z);
    this.host.body.setLinearVelocity(this.outVel);
    if (stunSeconds > this.stun) this.stun = stunSeconds;
  }

  /** Zero velocity and clear all transient movement state (respawn/reset). */
  reset(): void {
    this.host.body.setGravityFactor(1);
    this.host.body.setLinearVelocity(Vector3.Zero());
    this.state = 'GROUND';
    this.stun = 0;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.prevJump = false;
    this.slideCooldown = 0;
    this.wallRunTime = 0;
    this.wallSide = 0;
    this.wallNormal.setAll(0);
    this.wallDir.setAll(0);
    this.lastWallNormal.setAll(0);
    this.wallLockout = 0;
    this.peakFallSpeed = 0;
    this.wasGrounded = true;
    Object.assign(this.motion, IDLE_MOTION);
  }

  /** Keep motion quiescent while dead without interfering with physics ragdoll/respawn. */
  tickDead(dt: number): void {
    if (this.state === 'WALLRUN') this.exitWallRun(false);
    this.motion.sinceLand += dt;
    this.motion.sinceJump += dt;
    this.motion.speed = 0;
    this.motion.vy = 0;
    this.motion.wallSide = 0;
  }

  fixedUpdate(dt: number): void {
    const { world, body, intent, debuffs } = this.host;
    const cfg = world.config.movement;
    const gravity = world.config.sim.gravity;

    this.stun = Math.max(0, this.stun - dt);
    this.slideCooldown = Math.max(0, this.slideCooldown - dt);
    this.wallLockout = Math.max(0, this.wallLockout - dt);
    this.motion.sinceLand += dt;
    this.motion.sinceJump += dt;

    // Jump buffer tracks rising edge so holding Space doesn't endlessly pogo.
    if (intent.jump && !this.prevJump) this.jumpBufferTimer = cfg.jumpBuffer;
    else this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    this.prevJump = intent.jump;

    const v = this.velocity;
    let vx = v.x;
    let vy = v.y;
    let vz = v.z;

    const groundHit = this.probeGround();
    const grounded = groundHit !== null && !(this.motion.sinceJump < JUMP_DETACH_WINDOW && vy > 0.1);
    if (groundHit) this.groundNormal.copyFrom(groundHit.normal);
    else this.groundNormal.set(0, 1, 0);

    // Landing detection (captures peak airborne downward speed before Havok zeroes vy).
    if (grounded && !this.wasGrounded && this.motion.sinceJump >= JUMP_DETACH_WINDOW) {
      this.motion.landSpeed = this.peakFallSpeed;
      this.motion.sinceLand = 0;
      this.peakFallSpeed = 0;
    } else if (!grounded) {
      if (vy < 0 && -vy > this.peakFallSpeed) this.peakFallSpeed = -vy;
    } else {
      this.peakFallSpeed = 0;
    }
    this.wasGrounded = grounded;

    if (grounded) this.coyoteTimer = cfg.coyoteTime;
    else this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);

    // While stunned (knockback), preserve physics velocity and publish motion only.
    if (this.stun > 0) {
      if (this.state === 'WALLRUN') this.exitWallRun(false);
      this.publish(vx, vy, vz, grounded);
      return;
    }

    // Limb loss overrides slide / wall-run immediately.
    if (debuffs.legCount < 2) {
      if (this.state === 'WALLRUN') this.exitWallRun(false);
      if (this.state === 'SLIDE') {
        this.state = grounded ? 'GROUND' : 'AIR';
        if (!debuffs.forcedProne && this.canStand()) this.host.setHeight(cfg.standHeight);
      }
    }

    // Compute world-space wish direction from intent.
    const sin = Math.sin(intent.yaw);
    const cos = Math.cos(intent.yaw);
    let wishX = intent.moveX * cos + intent.moveZ * sin;
    let wishZ = intent.moveZ * cos - intent.moveX * sin;
    const wishLenSq = wishX * wishX + wishZ * wishZ;
    if (wishLenSq > 1) {
      const inv = 1 / Math.sqrt(wishLenSq);
      wishX *= inv;
      wishZ *= inv;
    }
    const hasMove = wishLenSq > 1e-4;
    const hSpeed = Math.hypot(vx, vz);

    // --- State transitions ---
    if (this.state === 'WALLRUN') {
      if (this.jumpBufferTimer > 0 && debuffs.legCount === 2) {
        // Wall-jump: up + away from wall + forward along wall, lockout same wall.
        const alongSpeed = Math.max(vx * this.wallDir.x + vz * this.wallDir.z, cfg.wall.runSpeed * 0.85);
        vx = this.wallDir.x * alongSpeed + this.wallNormal.x * cfg.wall.jumpOut;
        vz = this.wallDir.z * alongSpeed + this.wallNormal.z * cfg.wall.jumpOut;
        vy = cfg.wall.jumpUp;
        this.exitWallRun(true);
        this.jumpBufferTimer = 0;
        this.coyoteTimer = 0;
        this.motion.sinceJump = 0;
        this.wasGrounded = false;
        this.peakFallSpeed = 0;
        this.outVel.set(vx, vy, vz);
        body.setLinearVelocity(this.outVel);
        this.publish(vx, vy, vz, false);
        return;
      }

      this.wallRunTime += dt;
      const stillOnWall = !grounded && intent.moveZ > 0.1 && this.wallRunTime < cfg.wall.runMaxTime && this.checkCurrentWall();
      if (!stillOnWall) {
        this.exitWallRun(this.wallRunTime >= cfg.wall.runMaxTime);
        this.state = grounded ? 'GROUND' : 'AIR';
      } else {
        // Hug wall gently so capsule stays within checkDistance.
        vx = this.wallDir.x * cfg.wall.runSpeed - this.wallNormal.x * 0.5;
        vz = this.wallDir.z * cfg.wall.runSpeed - this.wallNormal.z * 0.5;
        this.outVel.set(vx, vy, vz);
        body.setLinearVelocity(this.outVel);
        this.publish(vx, vy, vz, false);
        return;
      }
    }

    // Ground/slide/coyote jump.
    if (this.jumpBufferTimer > 0 && debuffs.legCount === 2 && (grounded || this.coyoteTimer > 0)) {
      if (this.state === 'SLIDE') {
        if (this.canStand()) this.host.setHeight(cfg.standHeight);
        this.slideCooldown = cfg.slide.cooldown;
      }
      this.state = 'AIR';
      vy = cfg.jumpSpeed;
      this.jumpBufferTimer = 0;
      this.coyoteTimer = 0;
      this.motion.sinceJump = 0;
      this.wasGrounded = false;
      this.peakFallSpeed = 0;
      this.outVel.set(vx, vy, vz);
      body.setLinearVelocity(this.outVel);
      this.publish(vx, vy, vz, false);
      return;
    }

    // Enter / update SLIDE.
    if (
      this.state === 'GROUND' &&
      grounded &&
      intent.slide &&
      debuffs.legCount === 2 &&
      this.slideCooldown <= 0 &&
      hSpeed >= cfg.slide.minSpeed
    ) {
      this.state = 'SLIDE';
      const boost = cfg.slide.boost;
      vx *= boost;
      vz *= boost;
      this.host.setHeight(cfg.slide.height);
    }

    if (this.state === 'SLIDE') {
      if (!grounded) {
        this.state = 'AIR';
        if (this.canStand()) this.host.setHeight(cfg.standHeight);
        this.slideCooldown = cfg.slide.cooldown;
      } else {
        const curSpeed = Math.hypot(vx, vz);
        const wantsExit = !intent.slide || curSpeed < cfg.slide.endSpeed;
        if (wantsExit && this.canStand()) {
          this.state = 'GROUND';
          this.host.setHeight(cfg.standHeight);
          this.slideCooldown = cfg.slide.cooldown;
        } else {
          // Slope-aware slide acceleration: g_parallel_horiz = -gravity * n.y * n_horiz * steer.
          const slopeFactor = -gravity * this.groundNormal.y * cfg.slide.steer;
          vx += this.groundNormal.x * slopeFactor * dt;
          vz += this.groundNormal.z * slopeFactor * dt;

          // Subtle lateral carving while sliding.
          if (hasMove && curSpeed > 0.1) {
            const dirX = vx / curSpeed;
            const dirZ = vz / curSpeed;
            const lateral = wishX * -dirZ + wishZ * dirX;
            const carve = lateral * cfg.airAcceleration * 0.35 * dt;
            vx += -dirZ * carve;
            vz += dirX * carve;
          }

          // Slide friction.
          const postSpeed = Math.hypot(vx, vz);
          if (postSpeed > 0) {
            const nextSpeed = Math.max(0, postSpeed - cfg.slide.friction * dt);
            const scale = nextSpeed / postSpeed;
            vx *= scale;
            vz *= scale;
          }

          // Prevent soft-locking under a low ceiling if slide slowed to a stop.
          if (wantsExit && hasMove && Math.hypot(vx, vz) < cfg.crawlSpeed) {
            const step = cfg.acceleration * dt;
            const targetX = wishX * cfg.crawlSpeed;
            const targetZ = wishZ * cfg.crawlSpeed;
            const dx = targetX - vx;
            const dz = targetZ - vz;
            const dLen = Math.hypot(dx, dz);
            if (dLen > step) {
              vx += (dx / dLen) * step;
              vz += (dz / dLen) * step;
            } else {
              vx = targetX;
              vz = targetZ;
            }
          }

          vy = this.stickToSlope(vx, vy, vz);
          this.outVel.set(vx, vy, vz);
          body.setLinearVelocity(this.outVel);
          this.publish(vx, vy, vz, grounded);
          return;
        }
      }
    }

    // Standard GROUND / AIR state sync.
    if (grounded) {
      this.state = 'GROUND';
      // Stand up automatically if we previously jumped out of slide under a low ceiling.
      if (!debuffs.forcedProne && this.host.height < cfg.standHeight && this.canStand()) {
        this.host.setHeight(cfg.standHeight);
      }
      const base = debuffs.forcedProne
        ? cfg.crawlSpeed
        : intent.sprint && debuffs.legCount === 2 ? cfg.sprintSpeed : cfg.walkSpeed;
      const speedCap = base * debuffs.speedMultiplier;

      if (hasMove) {
        const targetX = wishX * speedCap;
        const targetZ = wishZ * speedCap;
        const dx = targetX - vx;
        const dz = targetZ - vz;
        const dLen = Math.hypot(dx, dz);
        const step = cfg.acceleration * dt;
        if (dLen > step) {
          vx += (dx / dLen) * step;
          vz += (dz / dLen) * step;
        } else {
          vx = targetX;
          vz = targetZ;
        }
      } else {
        const curSpeed = Math.hypot(vx, vz);
        if (curSpeed > 0) {
          const nextSpeed = Math.max(0, curSpeed - cfg.groundFriction * dt);
          const scale = nextSpeed / curSpeed;
          vx *= scale;
          vz *= scale;
        }
      }

      vy = this.stickToSlope(vx, vy, vz);
      this.outVel.set(vx, vy, vz);
      body.setLinearVelocity(this.outVel);
      this.publish(vx, vy, vz, true);
      return;
    }

    // Airborne.
    this.state = 'AIR';
    if (!debuffs.forcedProne && this.host.height < cfg.standHeight && this.canStand()) {
      this.host.setHeight(cfg.standHeight);
    }

    // Try to enter WALLRUN.
    if (
      debuffs.legCount === 2 &&
      intent.moveZ > 0.1 &&
      hSpeed >= cfg.wall.runMinSpeed &&
      this.isHighEnoughForWallRun()
    ) {
      const hit = this.findWall(vx, vz, cos, -sin);
      if (hit) {
        this.enterWallRun(hit.hit, hit.side, vx, vz, vy);
        vy = Math.max(0, vy * 0.6);
        vx = this.wallDir.x * cfg.wall.runSpeed - this.wallNormal.x * 0.5;
        vz = this.wallDir.z * cfg.wall.runSpeed - this.wallNormal.z * 0.5;
        this.outVel.set(vx, vy, vz);
        body.setLinearVelocity(this.outVel);
        this.publish(vx, vy, vz, false);
        return;
      }
    }

    // Air control: accelerate toward wish direction without bleeding excess speed.
    if (hasMove) {
      const wishMag = Math.hypot(wishX, wishZ);
      const dirX = wishX / wishMag;
      const dirZ = wishZ / wishMag;
      const maxAirSpeed = (intent.sprint && debuffs.legCount === 2 ? cfg.sprintSpeed : cfg.walkSpeed) * debuffs.speedMultiplier;
      const currentInWish = vx * dirX + vz * dirZ;
      if (currentInWish < maxAirSpeed) {
        const add = Math.min(cfg.airAcceleration * dt, maxAirSpeed - currentInWish);
        vx += dirX * add;
        vz += dirZ * add;
      }
    }

    this.outVel.set(vx, vy, vz);
    body.setLinearVelocity(this.outVel);
    this.publish(vx, vy, vz, false);
  }

  private enterWallRun(hit: WorldHit, side: -1 | 1, vx: number, vz: number, _vy: number): void {
    const cfg = this.host.world.config.movement.wall;
    this.state = 'WALLRUN';
    this.wallSide = side;
    this.wallRunTime = 0;
    this.wallNormal.copyFrom(hit.normal);
    this.wallNormal.y = 0;
    if (this.wallNormal.lengthSquared() > 1e-6) this.wallNormal.normalize();

    // Tangent along wall matching current horizontal travel direction.
    const tx = -this.wallNormal.z;
    const tz = this.wallNormal.x;
    const sign = vx * tx + vz * tz >= 0 ? 1 : -1;
    this.wallDir.set(tx * sign, 0, tz * sign);

    this.host.body.setGravityFactor(cfg.runGravityScale);
  }

  private exitWallRun(applyLockout: boolean): void {
    if (applyLockout) {
      this.lastWallNormal.copyFrom(this.wallNormal);
      this.wallLockout = this.host.world.config.movement.wall.regrabLockout;
    }
    this.wallSide = 0;
    this.wallRunTime = 0;
    this.host.body.setGravityFactor(1);
    if (this.state === 'WALLRUN') this.state = 'AIR';
  }

  private isHighEnoughForWallRun(): boolean {
    const { world, node, height } = this.host;
    const minHeight = world.config.movement.wall.minHeight;
    this.rayFrom.copyFrom(node.position);
    this.rayTo.set(node.position.x, node.position.y - height / 2 - minHeight, node.position.z);
    return !world.raycastWorld(this.rayFrom, this.rayTo, GROUND_MASK);
  }

  private findWall(vx: number, vz: number, rightX: number, rightZ: number): { hit: WorldHit; side: -1 | 1 } | null {
    const { world, node } = this.host;
    const dist = world.config.movement.wall.checkDistance;
    const speed = Math.hypot(vx, vz);
    if (speed < 1e-4) return null;
    const fwdX = vx / speed;
    const fwdZ = vz / speed;
    const perpRightX = fwdZ;
    const perpRightZ = -fwdX;

    // Perpendicular left/right first, then 30-degree forward-angled left/right.
    const candidates: [number, number][] = [
      [perpRightX, perpRightZ],
      [-perpRightX, -perpRightZ],
      [perpRightX * WALL_PROBE_ANGLE_COS + fwdX * WALL_PROBE_ANGLE_SIN, perpRightZ * WALL_PROBE_ANGLE_COS + fwdZ * WALL_PROBE_ANGLE_SIN],
      [-perpRightX * WALL_PROBE_ANGLE_COS + fwdX * WALL_PROBE_ANGLE_SIN, -perpRightZ * WALL_PROBE_ANGLE_COS + fwdZ * WALL_PROBE_ANGLE_SIN],
    ];

    this.rayFrom.copyFrom(node.position);
    let bestHit: WorldHit | null = null;
    let bestDist = Infinity;

    for (const [dx, dz] of candidates) {
      this.rayTo.set(node.position.x + dx * dist, node.position.y, node.position.z + dz * dist);
      const hit = world.raycastWorld(this.rayFrom, this.rayTo, Layer.WORLD);
      if (!hit || Math.abs(hit.normal.y) > WALL_MAX_NORMAL_Y) continue;
      // Ignore head-on collisions; must have meaningful travel component along wall.
      const travelDot = Math.abs(fwdX * hit.normal.x + fwdZ * hit.normal.z);
      if (travelDot > 0.85) continue;
      // Respect same-wall regrab lockout after wall-jump.
      if (this.wallLockout > 0 && Vector3.Dot(hit.normal, this.lastWallNormal) > WALL_REGRAB_DOT) continue;
      if (hit.distance < bestDist) {
        bestDist = hit.distance;
        bestHit = hit;
      }
    }

    if (!bestHit) return null;
    // Wall side relative to player facing: normal pointing left (<0 dot right) means wall is on the right (+1).
    const sideDot = bestHit.normal.x * rightX + bestHit.normal.z * rightZ;
    return { hit: bestHit, side: sideDot < 0 ? 1 : -1 };
  }

  private checkCurrentWall(): boolean {
    const { world, node } = this.host;
    const dist = world.config.movement.wall.checkDistance + 0.15;
    this.rayFrom.copyFrom(node.position);
    this.rayTo.set(
      node.position.x - this.wallNormal.x * dist,
      node.position.y,
      node.position.z - this.wallNormal.z * dist,
    );
    const hit = world.raycastWorld(this.rayFrom, this.rayTo, Layer.WORLD);
    return hit !== null && Math.abs(hit.normal.y) <= WALL_MAX_NORMAL_Y && Vector3.Dot(hit.normal, this.wallNormal) > 0.8;
  }

  private probeGround(): WorldHit | null {
    const { world, node, height } = this.host;
    const extra = this.state === 'GROUND' || this.state === 'SLIDE' ? 0.22 : 0.12;
    this.rayFrom.copyFrom(node.position);
    this.rayTo.set(node.position.x, node.position.y - height / 2 - extra, node.position.z);
    const hit = world.raycastWorld(this.rayFrom, this.rayTo, GROUND_MASK);
    if (!hit || hit.normal.y < WALKABLE_NORMAL_Y) return null;
    return hit;
  }

  private stickToSlope(vx: number, vy: number, vz: number): number {
    if (this.motion.sinceJump < JUMP_DETACH_WINDOW) return vy;
    const ny = this.groundNormal.y;
    if (ny >= 0.999) return vy;
    const tanY = -(vx * this.groundNormal.x + vz * this.groundNormal.z) / ny;
    if (tanY < 0 && vy > tanY) return Math.max(tanY, -20);
    return vy;
  }

  /** Check 5 upward rays across the capsule footprint before standing up from crouch/slide. */
  private canStand(): boolean {
    const { world, node, height } = this.host;
    const standHeight = world.config.movement.standHeight;
    const feetY = node.position.y - height / 2;
    const startY = feetY + Math.min(height * 0.5, 0.5);
    const endY = feetY + standHeight + 0.05;
    const r = world.config.movement.capsuleRadius * 0.6;
    const offsets: [number, number][] = [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]];
    for (const [ox, oz] of offsets) {
      this.rayFrom.set(node.position.x + ox, startY, node.position.z + oz);
      this.rayTo.set(node.position.x + ox, endY, node.position.z + oz);
      if (world.raycastWorld(this.rayFrom, this.rayTo, Layer.WORLD)) return false;
    }
    return true;
  }

  private publish(vx: number, vy: number, vz: number, grounded: boolean): void {
    this.motion.state = this.state;
    this.motion.speed = Math.hypot(vx, vz);
    this.motion.vy = vy;
    this.motion.grounded = grounded;
    this.motion.wallSide = this.state === 'WALLRUN' ? this.wallSide : 0;
  }
}
