// Single source of truth for gameplay tuning. Units: metres, seconds, radians, health points.
// Numbers in MOVE without a comment were tuned by play in Slice 1.

export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;

export const MOVE = {
  gravity: -18,
  walkSpeed: 5,
  sprintSpeed: 8,
  crouchSpeed: 2.6,
  crawlSpeed: 1.4,
  adsSpeed: 3.2,
  jumpSpeed: 7,
  acceleration: 45,
  groundFriction: 45,
  airAcceleration: 14,
  radius: 0.4,
  standHeight: 1.9,
  crouchHeight: 1.1,
  proneHeight: 0.85,
  coyoteTime: 0.12,
  jumpBuffer: 0.12,
  stepHeight: 0.35,
  oneLegSpeed: 0.5,
  /** Eye height above the feet per stance, and how fast it eases. */
  eyeStand: 1.68,
  eyeCrouch: 0.95,
  eyeProne: 0.45,
  eyeRate: 12,
  pitchLimit: 1.45,
};

export const SLIDE = { minSpeed: 6.5, boost: 1.25, friction: 6, endSpeed: 3, cooldown: 0.5, steer: 1 };

export const WALL = {
  runSpeed: 9,
  minSpeed: 5,
  maxTime: 1.8,
  gravityScale: 0.12,
  /** Gravity scale at the end of the run, so you arc off instead of dropping. */
  gravityEnd: 0.55,
  minHeight: 0.9,
  jumpUp: 7,
  jumpOut: 8,
  regrab: 0.35,
  /** Gap between capsule and wall that still grabs. */
  reach: 0.55,
  /** Fastest the wall may pull you in, so a grab eases rather than snaps. */
  pull: 4,
  /** Turn radius around corners. */
  cornerRadius: 0.75,
  /** A wall-jump still works this long after running off the wall. */
  coyote: 0.15,
  accel: 22,
};

export const MANTLE = { reach: 0.55, minHeight: 0.45, maxHeight: 2, baseTime: 0.2, timePerMetre: 0.15, exitSpeed: 3.5 };

export const GRAPPLE = {
  range: 42,
  hookSpeed: 220,
  /** Half angle of the aim-assist cone on enemies and anchors. */
  assist: 0.12,
  reel: 32,
  reelAccel: 200,
  /** A/D push sideways around the hook, and how much of the reel speed is kept while doing so. */
  swing: 75,
  swingReel: 0.3,
  /** Lighter on the rope, so swings carry instead of dropping. */
  gravityScale: 0.6,
  maxSpeed: 40,
  arrive: 1.7,
  /** Speed kept when you reach the hook, so a ledge catches you instead of launching you. */
  arriveSpeed: 11,
  cooldown: 0.1,
  releaseHop: 3,
  /** One extra push in the air per hook. */
  boost: 9,
  /** After reeling in to a ledge you climb onto it by yourself for this long. */
  climbTime: 0.8,
  /** Let go within this many ticks of pressing, on an enemy: spear instead of fly. */
  tapTicks: 12,
  /** The victim's time to react between the hook biting and the limb coming off. */
  windup: 0.32,
  hitDamage: 14,
  tearDamage: 30,
  /** Seconds a torn limb takes to reach you. */
  pullTime: 0.45,
};

export interface WeaponDef {
  name: string;
  auto: boolean;
  damage: number;
  pellets: number;
  speed: number;
  interval: number;
  mag: number;
  /** Seconds to swap the magazine with a round still chambered, and with the gun run dry. */
  reload: number;
  reloadEmpty: number;
  /** Seconds per shell for guns loaded one at a time; 0 for magazines. */
  shell: number;
  /** One more round than the magazine holds, when topped up with one chambered. */
  plusOne: boolean;
  hip: number;
  ads: number;
  kickP: number;
  kickY: number;
  /** Recoil path, learnable: climb and sideways push of each shot in a burst, times kickP and kickY. Past the end it loops from `loop`. */
  climb: readonly number[];
  drift: readonly number[];
  loop: number;
  /** Barrel heat per shot (1 = locks up), and how fast it sheds. */
  heat: number;
  cool: number;
  /** Chance per shot to jam, cold and undamaged, and seconds to clear it. */
  jam: number;
  clear: number;
  adsTime: number;
  /** Camera fov multiplier when aiming. */
  zoom: number;
  push: number;
}

export const WEAPONS: WeaponDef[] = [
  {
    name: 'Rifle', auto: true, damage: 24, pellets: 1, speed: 420, interval: 0.085, mag: 30, reload: 1.9, reloadEmpty: 2.5, shell: 0, plusOne: true,
    hip: 0.022, ads: 0.0012, kickP: 0.0125, kickY: 0.0062, adsTime: 0.2, zoom: 0.72, push: 0.5,
    // Up and a touch right, then a long pull left, then back.
    climb: [1.15, 1.2, 1.25, 1.2, 1.1, 1, 0.9, 0.85, 0.8, 0.75, 0.72, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7],
    drift: [0.1, 0.3, 0.45, 0.6, 0.5, 0.1, -0.5, -0.9, -1.1, -1.2, -1.1, -0.8, -0.3, 0.3, 0.8, 1.1, 1.2, 1.1, 0.8, 0.3, -0.2, -0.6, -0.6, -0.2],
    loop: 8, heat: 0.03, cool: 0.15, jam: 0.0011, clear: 1.05,
  },
  {
    name: 'Shotgun', auto: false, damage: 13, pellets: 8, speed: 260, interval: 0.8, mag: 6, reload: 0.55, reloadEmpty: 1.05, shell: 0.42, plusOne: false,
    hip: 0.05, ads: 0.034, kickP: 0.06, kickY: 0.012, adsTime: 0.23, zoom: 0.82, push: 0.9,
    climb: [1, 1.05, 1.1], drift: [0.6, -0.5, 0.4], loop: 0, heat: 0.075, cool: 0.14, jam: 0.003, clear: 0.9,
  },
  {
    name: 'Pistol', auto: false, damage: 27, pellets: 1, speed: 260, interval: 0.13, mag: 15, reload: 1.35, reloadEmpty: 1.75, shell: 0, plusOne: true,
    hip: 0.014, ads: 0.0018, kickP: 0.021, kickY: 0.008, adsTime: 0.14, zoom: 0.84, push: 0.5,
    climb: [1, 1.05, 1.1, 1.05, 1, 0.95], drift: [0.3, 0.5, -0.2, -0.6, -0.3, 0.4], loop: 2, heat: 0.03, cool: 0.17, jam: 0.0014, clear: 0.85,
  },
];

export const GUN = {
  switchTime: 0.5, recoilRecover: 7,
  /** Seeded wobble on top of the recoil path, as a share of the kick. */
  recoilRandom: 0.16,
  /** Recoil by body: machines brace better than people. A ruined arm adds up to `hurtArm`. */
  robotSteady: 0.72, humanSteady: 1, hurtArm: 0.9,
  /** Shots of the recoil path forgotten per second once the trigger rests. */
  settle: 36,
  /** A locked barrel frees up at this heat. Heat widens shots and multiplies the chance to jam. */
  unlock: 0.62, heatSpread: 0.006, heatJam: 7, hurtJam: 2,
  /** Share of a reload after which the rounds count, so the rest can be broken off for free. */
  seated: 0.62, seatedEmpty: 0.84,
  /** Seconds to bring the gun up to, and down from, the high-ready run. */
  raise: 0.2, lower: 0.24, ready: 0.25,
  /** A click this early still fires. */
  buffer: 0.16,
  bulletGravity: -9.8, bulletLife: 1.2, oneArmSpread: 1.7, oneArmReload: 2, airSpread: 0.02, moveSpread: 0.012,
};

export const COMBAT = {
  health: 100,
  /** Kilograms of an ordinary fighter, robot or human. */
  bodyMass: 90,
  /** Fraction of limb damage that also hurts health. */
  limbHealth: 0.35,
  headMultiplier: 3,
  respawn: 3,
  /** Hit points of each part, in LimbBit order. The torso never comes off. */
  integrity: [80, 1e9, 70, 70, 85, 85, 45, 45, 90, 90, 40, 40],
  /** Mass of each part, in LimbBit order (kg). */
  mass: [7, 40, 12, 12, 18, 18, 3, 3, 5, 5, 2, 2],
  kick: {
    range: 2, damage: 25, knockback: 7, cooldown: 0.7,
    /** Above `fast` m/s towards the target a kick adds damage and shove per m/s; above `sever` it takes a limb off. */
    fast: 9, damagePerSpeed: 2.6, pushPerSpeed: 0.35, sever: 20,
    /** Extra reach per m/s, so a flying kick connects before you collide. */
    reach: 0.05,
    /** Targets this many times your mass do not move: you bounce off. */
    heavy: 2.5, bounce: 0.45,
  },
  stun: 0.35,
  detachSpeed: 3,
};

export const MAGNET = {
  charge: 100,
  regen: 18,
  regenDelay: 0.8,
  tapCost: 30,
  holdDrain: 20,
  minCharge: 10,
  tapTime: 0.22,
  radius: 9,
  grabTime: 0.14,
  grabDistance: 1.3,
  launchSpeed: 34,
  flightGravity: 0.15,
  flightTime: 2,
  minImpactSpeed: 8,
  damagePerKg: 6,
  stiffness: 40,
  damping: 9,
  maxAccel: 90,
  arrive: 0.9,
  /** A returning part ghosts through cover after this long, so it cannot get stuck. */
  ghostAfter: 1.2,
  recallDamagePerMomentum: 0.35,
};

/** Shoulder camera offsets (hip and aiming) and how far the crosshair looks for a point. */
export const AIM = { back: 2.9, backAds: 1.5, side: 0.6, sideAds: 0.45, up: 0.18, range: 150, rate: 10 };

export const NET = { snapshotEvery: 2, interpTicks: 4, maxRewindTicks: 12, maxQueuedCmds: 15, resendTicks: 24 };

export const TUNING = { MOVE, SLIDE, WALL, MANTLE, GRAPPLE, GUN, COMBAT, MAGNET };
