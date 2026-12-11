import { PhysicsBody, Vector3 } from '@babylonjs/core';
import { PartState } from '@shared/contracts';
import type { CombatEntity } from '../chassis/CombatEntity';
import { ChassisPart } from '../chassis/ModularChassis';
import { Rifle } from '../chassis/Rifle';
import { setFlight, type IMagneticTarget } from '../core/magneticTarget';
import type { World } from '../core/World';
import { ArcReactorEnergy } from './ArcReactorEnergy';

/** Where the owner is aiming. */
export interface Aim {
  origin: Vector3;
  direction: Vector3;
}

interface Shot {
  target: IMagneticTarget;
  body: PhysicsBody;
  phase: 'grab' | 'flight';
  time: number;
  power: number;
  aimPoint: Vector3;
  previous: Vector3;
}

interface Recall {
  target: IMagneticTarget;
  body: PhysicsBody;
  velocity: Vector3;
  time: number;
  previous: Vector3;
  hit: Set<string>;
}

export type HoldMode = 'none' | 'recall' | 'weapon';

/** Tap F launches the nearest loose item; Hold F recalls own parts or pulls an aimed weapon. */
export class MagneticController {
  readonly energy: ArcReactorEnergy;
  holdMode: HoldMode = 'none';
  lastEvent = '';
  private pressedMs = -1;
  private holding = false;
  private shots: Shot[] = [];
  private recalls: Recall[] = [];
  private readonly world: World;
  private readonly owner: CombatEntity;
  private readonly aim: () => Aim;

  constructor(world: World, owner: CombatEntity, aim: () => Aim) {
    this.world = world;
    this.owner = owner;
    this.aim = aim;
    this.energy = new ArcReactorEnergy(world.config.reactor);
    owner.onDamaged = () => {
      if (this.holdMode !== 'none') this.interrupt('recall interrupted by hit');
    };
  }

  press(): void {
    if (this.pressedMs < 0) this.pressedMs = 0;
  }

  release(): void {
    if (this.pressedMs < 0) return;
    if (this.holding) this.endHold();
    else if (this.pressedMs < this.world.config.tap.thresholdMs) this.tap();
    this.pressedMs = -1;
    this.holding = false;
  }

  reset(): void {
    this.endHold();
    for (const s of this.shots) this.restore(s.target, s.body);
    this.shots = [];
    this.pressedMs = -1;
    this.holding = false;
    this.lastEvent = '';
    this.energy.refill();
  }

  /** Cancels the hold; F must be pressed again. */
  private interrupt(reason: string): void {
    this.endHold();
    this.holding = false;
    this.pressedMs = -1;
    this.lastEvent = reason;
  }

  private restore(target: IMagneticTarget, body: PhysicsBody): void {
    if (target.body === body) setFlight(target, false);
  }

  private tap(): void {
    const cfg = this.world.config.tap;
    if (!this.owner.alive) return;
    if (!this.energy.canActivate) {
      this.lastEvent = 'reactor too low';
      return;
    }
    const chest = this.owner.chestPosition();
    let best: IMagneticTarget | null = null;
    let bestDistance = cfg.radius;
    for (const t of this.world.targets) {
      if (!t.body || t.held) continue;
      const d = Vector3.Distance(chest, t.mesh.position);
      if (d <= bestDistance) [best, bestDistance] = [t, d];
    }
    if (!best?.body) {
      this.lastEvent = 'nothing in range';
      return;
    }
    // Power uses the charge at launch, before this tap is paid for.
    const power = best.mass * this.energy.fraction;
    this.energy.spend(this.world.config.reactor.tapCost);
    const { origin, direction } = this.aim();
    const range = this.world.config.rifle.range;
    const aimPoint =
      this.world.pick(origin, direction, range, this.owner.id)?.point ?? origin.add(direction.scale(range));
    setFlight(best, true, 0);
    this.shots.push({
      target: best, body: best.body, phase: 'grab', time: 0, power, aimPoint, previous: best.mesh.position.clone(),
    });
    this.lastEvent = `tap ${best.type} mass ${best.mass} power ${power.toFixed(1)}`;
  }

  private beginHold(): void {
    this.holding = true;
    if (!this.owner.alive) return;
    if (!this.energy.canActivate) {
      this.lastEvent = 'reactor too low';
      return;
    }
    const weapon = this.aimedWeapon();
    if (weapon) {
      this.holdMode = 'weapon';
      this.addRecall(weapon);
      this.lastEvent = 'pulling weapon';
    } else {
      this.holdMode = 'recall';
      this.lastEvent = 'recalling parts';
    }
  }

  private aimedWeapon(): Rifle | null {
    const cfg = this.world.config.hold;
    if (this.owner.weapon || this.owner.debuffs.weaponsDisabled) return null;
    const { origin, direction } = this.aim();
    let best: Rifle | null = null;
    let bestDot = Math.cos((cfg.weaponAimConeDeg * Math.PI) / 180);
    for (const r of this.world.rifles) {
      if (!r.body || r.held) continue;
      const to = r.mesh.position.subtract(origin);
      if (to.length() > cfg.weaponAimRange) continue;
      const dot = Vector3.Dot(to.normalize(), direction);
      if (dot > bestDot) [best, bestDot] = [r, dot];
    }
    return best;
  }

  private addRecall(target: IMagneticTarget): void {
    const body = target.body!;
    setFlight(target, true, 0);
    this.recalls.push({
      target, body, velocity: body.getLinearVelocity().clone(), time: 0,
      previous: target.mesh.position.clone(), hit: new Set(),
    });
  }

  private endHold(): void {
    for (const r of this.recalls) {
      this.restore(r.target, r.body);
      if (r.target instanceof ChassisPart && r.target.state === PartState.RETURNING) r.target.state = PartState.SEVERED;
    }
    this.recalls = [];
    this.holdMode = 'none';
  }

  fixedUpdate(dt: number): void {
    this.energy.update(dt);
    if (this.pressedMs >= 0) {
      this.pressedMs += dt * 1000;
      if (!this.holding && this.pressedMs >= this.world.config.tap.thresholdMs) this.beginHold();
    }
    if (!this.owner.alive && this.holdMode !== 'none') this.endHold();
    this.updateShots(dt);
    this.updateRecalls(dt);
  }

  private updateShots(dt: number): void {
    const cfg = this.world.config.tap;
    this.shots = this.shots.filter((s) => {
      if (s.target.body !== s.body) return false;
      s.time += dt;
      const position = s.target.mesh.position;
      if (s.phase === 'grab') {
        const remaining = cfg.grabDuration - s.time;
        if (remaining > 0) {
          const grabPoint = this.owner.chestPosition().add(this.aim().direction.scale(cfg.grabDistance));
          s.body.setLinearVelocity(grabPoint.subtract(position).scale(1 / Math.max(remaining, dt)));
        } else {
          s.phase = 'flight';
          s.time = 0;
          s.body.setGravityFactor(cfg.flightGravity);
          s.body.setLinearVelocity(s.aimPoint.subtract(position).normalize().scale(cfg.launchSpeed));
        }
        s.previous.copyFrom(position);
        return true;
      }
      const velocity = s.body.getLinearVelocity();
      const speed = velocity.length();
      const victim = this.sweep(s.previous, position, s.target.radius);
      s.previous.copyFrom(position);
      if (victim && speed >= cfg.minImpactSpeed) {
        const push = velocity.normalizeToNew().scale(s.power * cfg.knockbackPerPower);
        push.y += push.length() * 0.25;
        this.world.effects.gore(this.world.config.goreProfile, position);
        victim.applyDamage({
          amount: s.power * cfg.damagePerPower,
          bit: victim.nearestPart(position),
          point: position.clone(),
          knockback: push,
          instantKill: s.power >= cfg.instantKillPower,
          sourceId: this.owner.id,
        });
        s.body.setLinearVelocity(velocity.scale(-0.15));
        this.lastEvent = `impact on ${victim.id} (power ${s.power.toFixed(1)})`;
      } else if (s.time < cfg.maxFlightTime && speed >= cfg.minImpactSpeed) {
        return true;
      }
      this.restore(s.target, s.body);
      return false;
    });
  }

  /** First enemy whose capsule the swept segment touches. */
  private sweep(from: Vector3, to: Vector3, radius: number, skip?: Set<string>): CombatEntity | null {
    const reach = radius + this.world.config.movement.capsuleRadius;
    for (const e of this.world.entities) {
      if (!e.alive || e.team === this.owner.team || skip?.has(e.id)) continue;
      const [a, b] = e.hitSegment();
      if (segmentDistance(from, to, a, b) <= reach) return e;
    }
    return null;
  }

  private updateRecalls(dt: number): void {
    if (this.holdMode === 'none') return;
    if (this.holdMode === 'recall') {
      // Also picks up parts that come loose while F is held.
      for (const part of this.owner.chassis.parts.values()) {
        if (part.state === PartState.SEVERED && part.body && !part.held) {
          this.addRecall(part);
          part.state = PartState.RETURNING;
        }
      }
    }
    // An idle hold costs nothing.
    if (!this.recalls.length) {
      if (this.holdMode === 'weapon') this.holdMode = 'none';
      return;
    }
    this.energy.spend(this.world.config.reactor.holdDrainPerSecond * dt);
    if (this.energy.current <= 0) {
      this.interrupt('reactor empty');
      return;
    }
    const cfg = this.world.config.hold;
    const home = this.owner.chestPosition();
    this.recalls = this.recalls.filter((r) => {
      if (r.target.body !== r.body) return false;
      r.time += dt;
      const position = r.target.mesh.position;
      const toHome = home.subtract(position);

      if (toHome.length() <= cfg.arriveRadius) {
        if (r.target instanceof Rifle) {
          if (this.owner.give(r.target)) this.lastEvent = 'weapon caught';
          else this.restore(r.target, r.body);
          return false;
        }
        const part = r.target as ChassisPart;
        // An arm plate waits at the chest until its arm has docked.
        if (this.owner.chassis.canReattach(part.bit)) {
          this.owner.reattach(part.bit);
          this.world.effects.sparks(home);
          this.lastEvent = 'part docked';
          return false;
        }
      }

      const accel = toHome.scale(cfg.springStiffness).subtract(r.velocity.scale(cfg.springDamping));
      if (accel.length() > cfg.maxAcceleration) accel.normalize().scaleInPlace(cfg.maxAcceleration);
      r.velocity.addInPlace(accel.scale(dt));
      r.body.setLinearVelocity(r.velocity);
      if (r.time > cfg.ghostAfter && r.body.shape) r.body.shape.filterCollideMask = 0;

      const speed = r.velocity.length();
      const victim = speed >= cfg.minImpactSpeed ? this.sweep(r.previous, position, r.target.radius, r.hit) : null;
      if (victim) {
        r.hit.add(victim.id);
        const momentum = speed * r.target.mass;
        this.world.effects.sparks(position);
        victim.applyDamage({
          amount: momentum * cfg.damagePerMomentum,
          bit: victim.nearestPart(position),
          point: position.clone(),
          knockback: r.velocity.normalizeToNew().scale(momentum * cfg.knockbackPerMomentum),
          sourceId: this.owner.id,
        });
        this.lastEvent = `recall clipped ${victim.id}`;
      }
      r.previous.copyFrom(position);
      return true;
    });
  }
}

/** Shortest distance between segments p1-q1 and p2-q2. */
function segmentDistance(p1: Vector3, q1: Vector3, p2: Vector3, q2: Vector3): number {
  const d1 = q1.subtract(p1);
  const d2 = q2.subtract(p2);
  const r = p1.subtract(p2);
  const a = d1.lengthSquared();
  const e = d2.lengthSquared();
  const f = Vector3.Dot(d2, r);
  const c = Vector3.Dot(d1, r);
  const b = Vector3.Dot(d1, d2);
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  const denom = a * e - b * b;
  let s = denom > 1e-8 ? clamp((b * f - c * e) / denom) : 0;
  let t = e > 1e-8 ? (b * s + f) / e : 0;
  if (t < 0 || t > 1) {
    t = clamp(t);
    s = a > 1e-8 ? clamp((b * t - c) / a) : 0;
  }
  return Vector3.Distance(p1.add(d1.scale(s)), p2.add(d2.scale(t)));
}
