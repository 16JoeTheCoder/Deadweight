// FROZEN Phase-0 contracts. Pure TS: no Babylon / Colyseus imports.

/** Bitmask. NEVER renumber: it goes on the wire in Milestone 4. */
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
export type LimbBit = (typeof LimbBit)[LimbName];

export const ALL_LIMB_BITS: readonly LimbBit[] = Object.values(LimbBit);
export const FULL_BODY_MASK: number = ALL_LIMB_BITS.reduce<number>((m, b) => m | b, 0);
export const PLATE_BITS: readonly LimbBit[] = ALL_LIMB_BITS.filter((b) => b >= LimbBit.PLATE_SH_L);

export const isPlate = (bit: LimbBit): boolean => bit >= LimbBit.PLATE_SH_L;
export const limbName = (bit: LimbBit): LimbName =>
  (Object.keys(LimbBit) as LimbName[]).find((k) => LimbBit[k] === bit)!;

export const PartState = {
  ATTACHED: 0,
  SEVERED: 1,
  RETURNING: 2,
  DESTROYED: 3,
} as const;
export type PartState = (typeof PartState)[keyof typeof PartState];

export type MagneticTargetType = 'ARMOR_PLATE' | 'LIMB' | 'PROP' | 'WEAPON';
export type CameraMode = 'TRUE_FPS' | 'TPS' | 'BODYCAM';
export type GoreProfile = 'ROBOT_HYDRAULIC' | 'HUMAN_BLOOD';
