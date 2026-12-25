// Pure TS: no Babylon, DOM or server imports anywhere in shared/.

/** Bitmask. NEVER renumber: it goes on the wire. The PLATE_ bits are ballistic plates and shoulder/arm guards. */
export const LimbBit = {
  HEAD: 1 << 0,
  TORSO: 1 << 1,
  ARM_L: 1 << 2,
  ARM_R: 1 << 3,
  LEG_L: 1 << 4,
  LEG_R: 1 << 5,
  PLATE_SH_L: 1 << 6,
  PLATE_SH_R: 1 << 7,
  PLATE_CHEST: 1 << 8,
  PLATE_BACK: 1 << 9,
  PLATE_ARM_L: 1 << 10,
  PLATE_ARM_R: 1 << 11,
} as const;
export type LimbName = keyof typeof LimbBit;

export const LIMB_NAMES = Object.keys(LimbBit) as LimbName[];
export const LIMB_COUNT = LIMB_NAMES.length;
export const FULL_BODY_MASK = (1 << LIMB_COUNT) - 1;
export const isPlate = (bit: number): boolean => bit >= LimbBit.PLATE_SH_L;
/** Bit to 0..11 index. */
export const bitIndex = (bit: number): number => 31 - Math.clz32(bit);

/** Bits that go with a limb when it comes off, and that must wait for it to come back. */
export const PARENT_LIMB: Record<number, number> = {
  [LimbBit.PLATE_SH_L]: LimbBit.ARM_L,
  [LimbBit.PLATE_ARM_L]: LimbBit.ARM_L,
  [LimbBit.PLATE_SH_R]: LimbBit.ARM_R,
  [LimbBit.PLATE_ARM_R]: LimbBit.ARM_R,
};

export const Move = { GROUND: 0, AIR: 1, SLIDE: 2, WALLRUN: 3, MANTLE: 4 } as const;
export const MOVE_NAMES = ['GROUND', 'AIR', 'SLIDE', 'WALLRUN', 'MANTLE'] as const;

export const Btn = {
  JUMP: 1, SPRINT: 2, SLIDE: 4, FIRE: 8, ADS: 16, RELOAD: 32, GRAPPLE: 64, MAGNET: 128, KICK: 256,
  /** View state, not a key: the player is looking through the shoulder camera. */
  THIRD: 512,
} as const;

/** HOOKED: biting an enemy, either about to tear a limb off or waiting to see whether E stays held. */
export const Rope = { IDLE: 0, FLYING: 1, ATTACHED: 2, HOOKED: 3 } as const;

/** What the hands are doing while `reloadT` runs. Each kind has small seeded variations, added to these. */
export const Act = { NONE: 0, TACTICAL: 1, EMPTY: 4, CLEAR: 7 } as const;

/** One tick of player intent. Angles are already quantised by `quantiseCmd`, so client and server agree. */
export interface Cmd {
  seq: number;
  mx: number;
  mz: number;
  yaw: number;
  pitch: number;
  buttons: number;
  /** Wanted weapon slot 0..2. */
  slot: number;
  /** Server tick the client was looking at (remote players are drawn in the past). */
  viewTick: number;
}

export const Ev = {
  JUMP: 1, LAND: 2, STEP: 3, SLIDE: 4, WALL: 5, MANTLE: 6,
  ROPE_FIRE: 7, ROPE_HIT: 8, ROPE_END: 9,
  FIRE: 10, DRY: 11, RELOAD: 12, RELOADED: 13, SWITCH: 14, KICK: 15,
  /** A round stuck, the barrel cooked itself shut, a reload or clearing was broken off. */
  JAM: 16, OVERHEAT: 17, CANCEL: 18,
  HIT: 19, SEVER: 20, DOCK: 21, DEATH: 22, SPAWN: 23, TAP: 24, TEAR: 25,
} as const;
/** Events up to this one come from predicted code, so the owning client already played them. */
export const LAST_PREDICTED_EVENT = Ev.CANCEL;

/** Flat so a pool of them never allocates. Meaning of a/b/n/x.. depends on the type. */
export interface GameEvent {
  type: number;
  tick: number;
  /** Player the event is about. */
  who: number;
  /** Second player (attacker for HIT and DEATH), or weapon for FIRE. */
  other: number;
  /** Limb bit, or RNG seed for FIRE. */
  bits: number;
  value: number;
  x: number; y: number; z: number;
  yaw: number; pitch: number;
}
