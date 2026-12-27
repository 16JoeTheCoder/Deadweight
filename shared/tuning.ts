// Single source of truth for gameplay tuning. Units: metres, seconds, radians, health points.
import { STOCK, defOf, type WeaponDef } from './gunsmith.ts';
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
  hookSpeed: 90,
  /** Half angle of the aim-assist cone on enemies and anchors. */
  assist: 0.12,
  /** The winch: metres per second in (W) and out (S), and how hard it pulls. */
  reel: 14,
  letOut: 7,
  reelAccel: 68,
  /** A/D push sideways, square to the rope. */
  swing: 6,
  gravityScale: 1,
  maxSpeed: 20,
  arrive: 1.7,
  /** Speed kept when you reach the hook, so a ledge catches you instead of launching you. */
  arriveSpeed: 9,
  /** Seconds before the next flight, and after a hook that held nothing. */
  cooldown: 4,
  miss: 0.4,
  /** As it bites, the winch takes you off your feet for this long by itself. */
  tug: 0.85,
  releaseHop: 3,
  /** One extra push in the air per hook. */
  boost: 5.5,
  /** After reeling in to a ledge you climb onto it by yourself for this long. */
  climbTime: 0.8,
  /** Let go within this many ticks of pressing, on an enemy: spear instead of fly. */
  tapTicks: 12,
  /** The victim's time to react between the hook biting and the limb coming off, and seconds before the next spear. */
  windup: 0.55,
  spearCooldown: 1.5,
  hitDamage: 14,
  tearDamage: 30,
  /** Seconds a torn limb takes to reach you. */
  pullTime: 0.45,
};

/** The stock guns: rifle, shotgun, pistol. Their numbers come from their parts (shared/parts.ts). */
export type { WeaponDef } from './gunsmith.ts';
export const WEAPONS: readonly WeaponDef[] = STOCK.map(defOf);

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
  /** Kilograms of an ordinary fighter, robot or human. */
  bodyMass: 90,
  headMultiplier: 3,
  respawn: 3,
  /** Hit points of each part, in LimbBit order. The torso never comes off: at nothing left, the body is finished. */
  integrity: [100, 100, 70, 70, 85, 85, 45, 45, 90, 90, 40, 40],
  /**
   * People are not machines: any rifle round to the head kills, two or three to the body, and one to an arm or leg cripples
   * it for good without taking it off. Only the armoured ones have plates that stop anything.
   */
  human: [40, 60, 26, 26, 28, 28, 45, 45, 70, 70, 40, 40],
  /** This far past nothing left, a head does come off. */
  overkill: 60,
  /** What a hit does to a person besides: metres per second away from it, how far the gun is thrown (rad), seconds before the next shot. */
  flinch: { push: 0.9, gun: 0.07, wait: 0.22 },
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

/** Wounds. Shares of fluid lost per second: from a lost part, a leaking arm, leg or head, a leaking torso. */
export const BODY = {
  robot: { gone: 0.006, limb: 0.004, torso: 0.012 },
  human: { gone: 0.09, limb: 0.018, torso: 0.03 },
  /** Below these shares of its strength a part is damaged, then leaks. */
  damaged: 0.67, leaking: 0.34,
  /** Fluid below this makes the body weak. */
  low: 0.4,
  limp: 0.45, sway: 0.09,
  /** A part shot off goes back on with this share of its strength. */
  mended: 0.4,
  /** Seconds a shut-down machine can wait for help, and seconds at a locker to be made whole. */
  down: 20, repair: 1.5,
};

/** A head on its own: size, strength, speeds, how far it sees and how far its radio reaches a camera. */
export const HEAD = { height: 0.3, eye: 0.24, strength: 45, roll: 1.5, dash: 2.2, hop: 3.2, thrown: 13, sight: 45, radio: 15 };
/** The interact key: reach, seconds for the slow things, heads in a bag. */
export const USE = { reach: 2.2, time: 2, heads: 4 };
/** An arm left on guard. `unfold`: seconds before it can shoot; `fold`: before it leaves the ground when called back. */
export const SENTRY = { unfold: 0.6, fold: 0.3, height: 0.6, range: 38, arc: 0.95, turn: 2.4, wobble: 0.03, spread: 0.012, pause: 0.16, strength: 60 };
/** Upgrades: leaps and sprints with leg actuators, what gets through a forearm shield, kilograms each. */
export const GEAR = { jump: 1.2, sprint: 1.12, shield: 0.3, mass: 4 };
/** Special enemies: rocket speed, seconds between two, blast radius and damage; how far a jammer drowns magnets. */
export const FOES = { rocketSpeed: 26, reload: 8, blast: 4.2, blastDamage: 85, jam: 12 };
/** Battery used per second: calling parts back, a sentry out, a body on the shoulders, open wounds. */
export const POWER = { recall: 1.6, sentry: 0.2, carry: 0.35, leak: 25 };

export const COVER = {
  /** Metres to a wall that a press takes at once, and to one you point at and run for. */
  near: 1.5, far: 8,
  /** Body middle to wall face; heights that must be solid and, for low cover, open; half the width a body needs upright and ducked. */
  gap: 0.45, top: 1, head: 1.55, width: 0.26, wide: 0.48,
  /** How far back from an edge the hidden body keeps (share of a full lean), seconds to come out, how far out one can shoot. */
  tuck: 0.3, time: 0.18, fire: 0.9,
  eye: 0.8,
  /** Speeds along the wall: ducked, upright, towards the edge when asked to aim. */
  low: 2.6, high: 3.4, seek: 4.2,
  /** Hidden, the body stands with its back quarter to the wall: this far turned off the line of the wall. */
  turn: 0.6,
  /** The shoulder camera rises over low cover and swings out at an edge. */
  lift: 0.75, swing: 0.5,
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
  /** A returning part comes in on an arc: up and out to one side, as shares of the way still to go, and at most this many metres. */
  arcUp: 0.32, arcSide: 0.22, arcMost: 3.5,
};

/** Shoulder camera offsets (hip and aiming) and how far the crosshair looks for a point. */
export const AIM = { back: 2.9, backAds: 1.5, side: 0.6, sideAds: 0.45, up: 0.18, range: 150, rate: 10 };

/** The road trip: extra kilograms of a heavy and a scout frame, what raises heat and how fast it falls, what scrap is found where,
 *  seconds the gate must be held, seconds a power cell can be held and needs to cool, most enemies at once in each country and most drones, seconds alone before all is lost, seconds between two calls for help. */
export const ROAD = {
  heavy: 22, scout: -18, plates: [4, 8, 4, 8, 16, 32],
  heat: { human: 3, drone: 6, camera: 4, shot: 2, body: 5, fall: 0.35, low: 5 }, scrap: { body: 1, drone: 4, cell: 20 },
  gate: 240, cell: 20, cool: 12, most: [14, 15], drones: 8, alone: 12, between: 60,
};

export type Difficulty = 'easy' | 'medium' | 'hard';
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'];
/** Damage & bleed multipliers per difficulty. Medium reinforces friendly robot frames; Hard keeps the raw 1× baseline. */
export const DIFFICULTY: Record<Difficulty, { label: string; desc: string; robotIn: number; foeIn: number; leak: number; hordeIn: number }> = {
  easy:   { label: 'Easy',   desc: 'Heavy frames, lighter hits',    robotIn: 0.45, foeIn: 1.35, leak: 0.5,  hordeIn: 0.55 },
  medium: { label: 'Medium', desc: 'Balanced — reinforced frames',  robotIn: 0.65, foeIn: 1.15, leak: 0.72, hordeIn: 0.75 },
  hard:   { label: 'Hard',   desc: 'Brutal original tuning',        robotIn: 1.0,  foeIn: 1.0,  leak: 1.0,  hordeIn: 1.0  },
};

/** Open Road day/night cycle length (seconds). Night + twilight spans ~70% of each cycle (night is >2x longer than day). */
export const DAY_CYCLE_S = 480;
export function dayCycle(seconds: number): { day: number; dusk: number; night: number; isNight: boolean } {
  // Start slightly into daylight (~8%), dusk at 30..38%, extended night 38..92%, dawn 92..100%.
  const u = (((seconds / DAY_CYCLE_S) + 0.08) % 1 + 1) % 1;
  if (u < 0.30) return { day: 1, dusk: 0, night: 0, isNight: false };
  if (u < 0.34) { const t = (u - 0.30) / 0.04; return { day: 1 - t, dusk: t, night: 0, isNight: false }; }
  if (u < 0.38) { const t = (u - 0.34) / 0.04; return { day: 0, dusk: 1 - t, night: t, isNight: t > 0.5 }; }
  if (u < 0.92) return { day: 0, dusk: 0, night: 1, isNight: true };
  if (u < 0.96) { const t = (u - 0.92) / 0.04; return { day: 0, dusk: t, night: 1 - t, isNight: t < 0.5 }; }
  const t = (u - 0.96) / 0.04;
  return { day: t, dusk: 1 - t, night: 0, isNight: false };
}

export const NET = { snapshotEvery: 2, interpTicks: 4, maxRewindTicks: 12, maxQueuedCmds: 15, resendTicks: 24 };

export const TUNING = { MOVE, SLIDE, WALL, MANTLE, GRAPPLE, GUN, COMBAT, MAGNET };

/** The heavy battery (battery.ts, and `haulage` in player.ts). Metres, metres a second, seconds. */
export const CARRY = {
  /** From where one can take an end; how far apart two stand and how much that may vary; where the hold slips; how far behind one drags it. */
  reach: 2.2, span: 1.9, slack: 0.3, lose: 5, arm: 1.05,
  /** Speeds: alone, two of one mind. */
  alone: 0.7, together: 4.3,
  /** Shares of the full speed: beside somebody who stands still, against somebody. */
  start: 0.34, against: 0.08,
  /** How fast they fall into step and out of it, a second; how hard the battery pulls the two together. */
  gather: 1.6, lapse: 2.4, tug: 1.8,
  /** How near the truck it goes in; what the station throws in. */
  load: 1.9, scrap: 18,
} as const;
