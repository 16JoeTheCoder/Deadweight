// Junk parts: what is welded on when there is nothing better. Two bits for each limb and the chest, one each for the head plate and the voice.
// What they do to moving and aiming is worked out here from the number alone, so the player's own machine foresees it; good luck is the server's.
import { LimbBit, bitIndex } from './contracts.ts';

/** Arms, legs and chests; 3 is always the rare good one, off something that fused. */
export const Arm = { PIPE: 1, DOOR: 2, JAW: 3 } as const;
export const Leg = { POST: 1, WHEEL: 2 } as const;
export const Chest = { MICROWAVE: 1, WASHER: 2, SPINE: 3 } as const;
const HEAD_AT = 10, VOICE_AT = 11;
export const TOASTER = 1 << HEAD_AT, SPEAKER = 1 << VOICE_AT;
/** Shift of a limb's two bits; -1 for what has none. Limbs by index: 1 chest, 2 and 3 arms, 4 and 5 legs. */
const at = (i: number): number => (i >= 1 && i <= 5 ? (i - 1) * 2 : -1);
export const junkAt = (junk: number, i: number): number => (i === 0 ? (junk >>> HEAD_AT) & 1 : i <= 5 ? (junk >>> at(i)) & 3 : 0);
export const setJunk = (junk: number, i: number, kind: number): number => (i === 0 ? (junk & ~TOASTER) | (kind ? TOASTER : 0) : i <= 5 ? (junk & ~(3 << at(i))) | (kind << at(i)) : junk) >>> 0;
/** Off something that fused: better than new, and gone at the next checkpoint. */
export const isPrize = (i: number, kind: number): boolean => kind === 3 && i >= 1 && i <= 3;
/** How much of a real part's strength it has. */
export const strength = (junk: number, i: number): number => { const k = junkAt(junk, i); return !k ? 1 : isPrize(i, k) ? 1.4 : 0.6; };
export const JUNK_NAMES: Record<number, readonly string[]> = {
  0: ['', 'Toaster'], 1: ['', 'Microwave', 'Washing machine', 'Yoke spine'], 2: ['', 'Pipe', 'Car door', 'Trawler jaw'], 3: ['', 'Pipe', 'Car door', 'Trawler jaw'], 4: ['', 'Fence post', 'Bicycle wheel'], 5: ['', 'Fence post', 'Bicycle wheel'],
};

/** An arm of this kind is on, and still hangs on the body. */
const arm = (junk: number, mask: number, kind: number): boolean => (junkAt(junk, 2) === kind && (mask & LimbBit.ARM_L) !== 0) || (junkAt(junk, 3) === kind && (mask & LimbBit.ARM_R) !== 0);
const leg = (junk: number, mask: number, kind: number): boolean => (junkAt(junk, 4) === kind && (mask & LimbBit.LEG_L) !== 0) || (junkAt(junk, 5) === kind && (mask & LimbBit.LEG_R) !== 0);
export const hasArm = arm, hasLeg = leg;
export const hasChest = (junk: number, kind: number): boolean => junkAt(junk, 1) === kind;

export const JUNK = {
  /** A pipe handles a gun slowly and kicks; a jaw holds it like a vice. */
  pipeHands: 1.3, pipeKick: 1.35, jawHands: 0.75, jawKick: 0.6,
  /** A post is quick on one beat and slow on the other, and springs. */
  postSlow: 0.62, postFast: 1.12, postBeat: 0.21, postJump: 1.22,
  /** A wheel hardly brakes, and runs away downhill. */
  wheelGrip: 0.16, wheelDown: 1.6,
  washerSway: 0.8,
  spine: 0.7,
};
/** How long the hands take, against sound ones. */
export const hands = (junk: number, mask: number): number => (junk ? (arm(junk, mask, Arm.PIPE) ? JUNK.pipeHands : 1) * (arm(junk, mask, Arm.JAW) ? JUNK.jawHands : 1) : 1);
export const kick = (junk: number, mask: number): number => (junk ? (arm(junk, mask, Arm.PIPE) ? JUNK.pipeKick : 1) * (arm(junk, mask, Arm.JAW) ? JUNK.jawKick : 1) : 1);
/** `beat`: the command's number, so that both ends hop on the same foot. `down`: how steeply the ground falls the way it runs, 0 to 1. */
export function gait(junk: number, mask: number, beat: number, down: number): number {
  let k = 1;
  if (leg(junk, mask, Leg.POST)) k *= Math.sin(beat * JUNK.postBeat) > 0 ? JUNK.postFast : JUNK.postSlow;
  if (leg(junk, mask, Leg.WHEEL)) k *= 1 + Math.max(0, down) * JUNK.wheelDown;
  return k;
}
/** Parts dealt out for a weld: `real` has a bit for each limb index that gets a sound one. */
export function deal(rnd: () => number, real: number): number {
  let junk = 0;
  const has = (i: number): boolean => (real & (1 << i)) !== 0;
  if (!has(1)) junk = setJunk(junk, 1, rnd() < 0.5 ? Chest.MICROWAVE : Chest.WASHER);
  // Never two doors: somebody with no way to aim at all is sitting out after all.
  const one = rnd() < 0.5 ? Arm.PIPE : Arm.DOOR;
  if (!has(2)) junk = setJunk(junk, 2, one);
  if (!has(3)) junk = setJunk(junk, 3, one === Arm.DOOR && !has(2) ? Arm.PIPE : rnd() < 0.7 ? Arm.PIPE : Arm.DOOR);
  for (const i of [4, 5]) if (!has(i)) junk = setJunk(junk, i, rnd() < 0.5 ? Leg.POST : Leg.WHEEL);
  if (junk) { if (rnd() < 0.5) junk |= SPEAKER; if (rnd() < 0.5) junk |= TOASTER; }
  return junk >>> 0;
}
/** The limb indices of `mask` that are junk, not counting prizes. */
export function junkLimbs(junk: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < 6; i++) { const k = junkAt(junk, i); if (k && !isPrize(i, k)) out.push(i); }
  return out;
}
export const LIMB_BY_INDEX = [LimbBit.HEAD, LimbBit.TORSO, LimbBit.ARM_L, LimbBit.ARM_R, LimbBit.LEG_L, LimbBit.LEG_R] as const;
if (LIMB_BY_INDEX.some((b, i) => bitIndex(b) !== i)) throw new Error('limb order');
