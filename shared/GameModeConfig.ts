// Single source of truth for gameplay tuning. Units: metres, seconds, kg.
import { LimbBit, type CameraMode, type GoreProfile } from './contracts';

export interface PartTuning {
  integrity: number;
  mass: number;
}

export interface GameModeConfig {
  cameraMode: CameraMode;
  goreProfile: GoreProfile;
  sim: { fixedHz: number; maxStepsPerFrame: number; gravity: number };
  movement: {
    walkSpeed: number;
    sprintSpeed: number;
    crawlSpeed: number;
    jumpSpeed: number;
    acceleration: number;
    standHeight: number;
    proneHeight: number;
    capsuleRadius: number;
    entityMass: number;
    mouseSensitivity: number;
    pitchLimit: number;
    /** Seconds after leaving a ledge during which a jump still counts as grounded. */
    coyoteTime: number;
    /** Seconds a jump press is remembered before landing. */
    jumpBuffer: number;
    airAcceleration: number;
    /** Ground deceleration when no input is held. */
    groundFriction: number;
    slide: {
      /** Horizontal speed needed to start a slide. */
      minSpeed: number;
      /** Multiplier on current speed at slide start. */
      boost: number;
      /** Deceleration while sliding (m/s^2). */
      friction: number;
      /** Slide ends below this speed. */
      endSpeed: number;
      height: number;
      cooldown: number;
      /** Fraction of slope acceleration kept (downhill sliding speeds up). */
      steer: number;
    };
    wall: {
      runSpeed: number;
      runMinSpeed: number;
      /** 0 = no gravity, 1 = full. */
      runGravityScale: number;
      runMaxTime: number;
      /** Ray length from the capsule centre to find a wall. */
      checkDistance: number;
      /** Minimum height of the feet above the ground to start a run. */
      minHeight: number;
      jumpUp: number;
      jumpOut: number;
      /** Time before the same wall can be grabbed again after a wall-jump. */
      regrabLockout: number;
    };
  };
  combat: {
    coreHealth: number;
    /** Fraction of limb damage that also hurts core health. */
    limbCoreFraction: number;
    respawnDelay: number;
    parts: Record<LimbBit, PartTuning>;
    kick: { range: number; damage: number; knockback: number; cooldown: number };
    knockbackStun: number;
    detachImpulse: number;
  };
  rifle: {
    damage: number;
    range: number;
    fireInterval: number;
    magazine: number;
    reloadTime: number;
    hitImpulse: number;
    mass: number;
  };
  debuffs: {
    oneArmReloadMultiplier: number;
    oneLegSpeedMultiplier: number;
  };
  reactor: {
    capacity: number;
    regenPerSecond: number;
    regenDelay: number;
    tapCost: number;
    holdDrainPerSecond: number;
    /** Energy required to start a Tap or Hold. */
    minToActivate: number;
  };
  tap: {
    thresholdMs: number;
    radius: number;
    grabDuration: number;
    grabDistance: number;
    launchSpeed: number;
    flightGravity: number;
    maxFlightTime: number;
    minImpactSpeed: number;
    /** power = mass * energyFraction(0..1) */
    damagePerPower: number;
    knockbackPerPower: number;
    instantKillPower: number;
  };
  hold: {
    springStiffness: number;
    springDamping: number;
    maxAcceleration: number;
    arriveRadius: number;
    /** After this long a returning part ghosts through cover so it cannot get stuck. */
    ghostAfter: number;
    weaponAimRange: number;
    weaponAimConeDeg: number;
    minImpactSpeed: number;
    /** damage = speed * mass * this */
    damagePerMomentum: number;
    knockbackPerMomentum: number;
  };
  limits: { maxDebris: number; maxProps: number; maxDroppedWeapons: number; maxDecals: number };
  camera: {
    fov: number;
    bodycamFov: number;
    boomDistance: number;
    boomShoulder: number;
    boomHeight: number;
    boomLerp: number;
    /** FOV added at full speed, degrees. Never above 8. */
    surgeMaxDeg: number;
    surgeStartSpeed: number;
    surgeFullSpeed: number;
    surgeLerp: number;
    /** Camera roll (degrees) while wall-running, away from the wall. */
    wallRollDeg: number;
    rollLerp: number;
    /** Eye drop (m) while sliding. */
    slideDrop: number;
    /** Eye dip (m) at the hardest landing. */
    landDipMax: number;
    landMinSpeed: number;
    landFullSpeed: number;
    landRecover: number;
  };
}

export const DEFAULT_GAME_MODE: GameModeConfig = {
  cameraMode: 'TRUE_FPS',
  goreProfile: 'ROBOT_HYDRAULIC',
  sim: { fixedHz: 120, maxStepsPerFrame: 8, gravity: -18 },
  movement: {
    walkSpeed: 5,
    sprintSpeed: 8,
    crawlSpeed: 1.4,
    jumpSpeed: 7,
    acceleration: 45,
    standHeight: 2,
    proneHeight: 0.85,
    capsuleRadius: 0.4,
    entityMass: 120,
    mouseSensitivity: 0.0022,
    pitchLimit: 1.45,
    coyoteTime: 0.12,
    jumpBuffer: 0.12,
    airAcceleration: 14,
    groundFriction: 45,
    slide: { minSpeed: 6.5, boost: 1.25, friction: 6, endSpeed: 3, height: 1.1, cooldown: 0.5, steer: 1 },
    wall: {
      runSpeed: 9, runMinSpeed: 5, runGravityScale: 0.12, runMaxTime: 1.8, checkDistance: 0.75,
      minHeight: 0.9, jumpUp: 7, jumpOut: 8, regrabLockout: 0.35,
    },
  },
  combat: {
    coreHealth: 200,
    limbCoreFraction: 0.35,
    respawnDelay: 3,
    parts: {
      [LimbBit.HEAD]: { integrity: 80, mass: 7 },
      [LimbBit.TORSO]: { integrity: 9999, mass: 40 },
      [LimbBit.ARM_L]: { integrity: 120, mass: 12 },
      [LimbBit.ARM_R]: { integrity: 120, mass: 12 },
      [LimbBit.LEG_L]: { integrity: 150, mass: 18 },
      [LimbBit.LEG_R]: { integrity: 150, mass: 18 },
      [LimbBit.PLATE_SH_L]: { integrity: 60, mass: 6 },
      [LimbBit.PLATE_SH_R]: { integrity: 60, mass: 6 },
      [LimbBit.PLATE_CHEST]: { integrity: 100, mass: 10 },
      [LimbBit.PLATE_BACK]: { integrity: 100, mass: 10 },
      [LimbBit.PLATE_ARM_L]: { integrity: 40, mass: 4 },
      [LimbBit.PLATE_ARM_R]: { integrity: 40, mass: 4 },
    },
    kick: { range: 2, damage: 25, knockback: 7, cooldown: 0.7 },
    knockbackStun: 0.35,
    detachImpulse: 3,
  },
  rifle: {
    damage: 18,
    range: 120,
    fireInterval: 0.12,
    magazine: 24,
    reloadTime: 1.6,
    hitImpulse: 6,
    mass: 5,
  },
  debuffs: { oneArmReloadMultiplier: 2, oneLegSpeedMultiplier: 0.5 },
  reactor: {
    capacity: 100,
    regenPerSecond: 18,
    regenDelay: 0.8,
    tapCost: 30,
    holdDrainPerSecond: 20,
    minToActivate: 10,
  },
  tap: {
    thresholdMs: 220,
    radius: 9,
    grabDuration: 0.14,
    grabDistance: 1.3,
    launchSpeed: 34,
    flightGravity: 0.15,
    maxFlightTime: 2,
    minImpactSpeed: 8,
    damagePerPower: 4,
    knockbackPerPower: 0.4,
    instantKillPower: 35,
  },
  hold: {
    springStiffness: 40,
    springDamping: 9,
    maxAcceleration: 90,
    arriveRadius: 0.9,
    ghostAfter: 1.5,
    weaponAimRange: 25,
    weaponAimConeDeg: 8,
    minImpactSpeed: 6,
    damagePerMomentum: 0.35,
    knockbackPerMomentum: 0.05,
  },
  limits: { maxDebris: 48, maxProps: 40, maxDroppedWeapons: 6, maxDecals: 64 },
  camera: {
    fov: 1.1,
    bodycamFov: 1.75,
    boomDistance: 3.6,
    boomShoulder: 0.7,
    boomHeight: 0.35,
    boomLerp: 10,
    surgeMaxDeg: 6,
    surgeStartSpeed: 6,
    surgeFullSpeed: 14,
    surgeLerp: 6,
    wallRollDeg: 7,
    rollLerp: 10,
    slideDrop: 0.55,
    landDipMax: 0.28,
    landMinSpeed: 6,
    landFullSpeed: 20,
    landRecover: 12,
  },
};
