// Hitboxes: capsules from a pose table per movement state and aim pitch. Never taken from rendered bones.
import { LIMB_COUNT, LimbBit, Move, bitIndex } from './contracts.ts';
import { lerpAngle } from './math.ts';
import { COVER, MOVE } from './tuning.ts';
import type { PlayerState } from './player.ts';

export const legCount = (m: number): number => Number((m & LimbBit.LEG_L) !== 0) + Number((m & LimbBit.LEG_R) !== 0);
/** Not standing at full height. State is float32, so never compare heights exactly. */
export const isLow = (s: { height: number }): boolean => s.height < MOVE.standHeight - 0.01;

/** Joints in body space: x right, y up from the feet, z forward. */
interface Pose {
  head: number[]; neck: number[]; hip: number[];
  shoulder: number[]; elbow: number[]; hand: number[];
  thigh: number[]; knee: number[]; foot: number[];
}
// shoulder/elbow/hand/thigh/knee/foot are for the right side; the left mirrors x (hands meet on the gun).
const STAND: Pose = {
  head: [0, 1.68, 0.06], neck: [0, 1.46, 0.02], hip: [0, 0.95, 0],
  shoulder: [0.2, 1.42, 0], elbow: [0.27, 1.17, 0.12], hand: [0.08, 1.32, 0.38],
  thigh: [0.1, 0.92, 0], knee: [0.13, 0.5, 0.05], foot: [0.14, 0.06, 0.02],
};
const CROUCH: Pose = {
  head: [0, 1.1, 0.22], neck: [0, 0.9, 0.14], hip: [0, 0.48, -0.08],
  shoulder: [0.2, 0.87, 0.12], elbow: [0.27, 0.66, 0.26], hand: [0.08, 0.8, 0.5],
  thigh: [0.11, 0.46, -0.04], knee: [0.17, 0.42, 0.36], foot: [0.15, 0.06, 0.05],
};
const SLIDING: Pose = {
  head: [0, 0.92, -0.3], neck: [0, 0.74, -0.24], hip: [0, 0.24, 0],
  shoulder: [0.2, 0.7, -0.22], elbow: [0.28, 0.5, -0.1], hand: [0.1, 0.68, 0.16],
  thigh: [0.1, 0.24, 0.04], knee: [0.14, 0.34, 0.44], foot: [0.14, 0.1, 0.82],
};
/** In a seat, feet on the floor in front of it. */
const SEATED: Pose = {
  head: [0, 1.12, 0.02], neck: [0, 0.9, -0.02], hip: [0, 0.3, -0.04],
  shoulder: [0.2, 0.86, -0.02], elbow: [0.27, 0.66, 0.14], hand: [0.08, 0.78, 0.38],
  thigh: [0.11, 0.3, 0.02], knee: [0.14, 0.42, 0.36], foot: [0.14, 0.04, 0.5],
};
const PRONE: Pose = {
  head: [0, 0.38, 0.6], neck: [0, 0.28, 0.4], hip: [0, 0.16, -0.15],
  shoulder: [0.2, 0.26, 0.36], elbow: [0.3, 0.1, 0.55], hand: [0.12, 0.22, 0.8],
  thigh: [0.1, 0.14, -0.2], knee: [0.12, 0.1, -0.6], foot: [0.12, 0.08, -1],
};

/** Ducked behind something chest high: all of it stays under a metre. */
const TUCK: Pose = {
  head: [0, 0.84, 0.1], neck: [0, 0.66, -0.02], hip: [0, 0.36, -0.12],
  shoulder: [0.2, 0.63, -0.02], elbow: [0.26, 0.42, 0.1], hand: [0.08, 0.56, 0.26],
  thigh: [0.11, 0.36, -0.08], knee: [0.17, 0.42, 0.26], foot: [0.15, 0.06, -0.02],
};
const BALL: Pose = { ...PRONE, neck: [0, 0.13, 0], head: [0, 0.15, 0], hip: [0, 0.1, 0] };
/** How far the head and shoulders move sideways at a full lean, metres. */
export const LEAN = 0.8;
/** Where the eye is on the ground plan: beside the body while leaning out of cover. */
export const eyeX = (s: { x: number; cnz: number; lean: number }): number => s.x - s.cnz * s.lean * LEAN;
export const eyeZ = (s: { z: number; cnx: number; lean: number }): number => s.z + s.cnx * s.lean * LEAN;
/** Which way the body stands: with its back quarter to the wall while hidden, where it looks once out. */
export function bodyYaw(p: { yaw: number; cover: number; peek: number; cnx: number; cnz: number; cside: number }): number {
  if (!p.cover || p.peek >= 1) return p.yaw;
  const along = Math.cos(COVER.turn) * p.cside, away = Math.sin(COVER.turn);
  return lerpAngle(Math.atan2(p.cnx * away - p.cnz * along, p.cnz * away + p.cnx * along), p.yaw, p.peek);
}

/** Where a carrier holds a head (four places round the hips) or a whole body (across the shoulders). */
export const newSocket = (): { x: number; y: number; z: number } => ({ x: 0, y: 0, z: 0 });
export function socket(c: { x: number; y: number; z: number; yaw: number; height: number }, slot: number, head: boolean, to: { x: number; y: number; z: number }): void {
  const side = head ? (slot - 1.5) * 0.17 : 0.05, back = head ? 0.27 - Math.abs(slot - 1.5) * 0.05 : 0.12, sin = Math.sin(c.yaw), cos = Math.cos(c.yaw);
  to.x = c.x + cos * side - sin * back; to.y = c.y + c.height * (head ? 0.48 : 0.74); to.z = c.z - sin * side - cos * back;
}

export interface PoseInput { x: number; y: number; z: number; yaw: number; pitch: number; move: number; height: number; mask: number; cover: number; peek: number; lean: number; cnx: number; cnz: number; cside: number }

/** Stride of the capsule table: ax ay az bx by bz radius, one row per LimbBit index. */
export const CAPS = 7;
export const newCapsules = (): Float64Array => new Float64Array(LIMB_COUNT * CAPS);

let out: Float64Array;
let ox = 0, oy = 0, oz = 0, sy = 0, cy = 1, sp = 0, cp = 1, waist = 1, shiftX = 0, shiftZ = 0;

/** Upper body points swing about the waist with the aim. */
function put(i: number, x: number, y: number, z: number, upper: number): void {
  if (upper > 0) {
    const dy = y - waist, k = upper;
    const ny = waist + dy * (1 + (cp - 1) * k) - z * sp * k;
    z = z * (1 + (cp - 1) * k) + dy * sp * k;
    y = ny;
  }
  // The feet follow a lean halfway, as a side step.
  const k = 0.45 + 0.55 * upper;
  out[i] = ox + shiftX * k + x * cy + z * sy;
  out[i + 1] = oy + y;
  out[i + 2] = oz + shiftZ * k + z * cy - x * sy;
}
function cap(bit: number, a: number[], b: number[], side: number, r: number, upper: number, ta = 0, tb = 1): void {
  const i = bitIndex(bit) * CAPS;
  put(i, (a[0] + (b[0] - a[0]) * ta) * side, a[1] + (b[1] - a[1]) * ta, a[2] + (b[2] - a[2]) * ta, upper);
  put(i + 3, (a[0] + (b[0] - a[0]) * tb) * side, a[1] + (b[1] - a[1]) * tb, a[2] + (b[2] - a[2]) * tb, upper);
  out[i + 6] = r;
}

/** Middle of one limb of a posed body. */
const mid = newCapsules();
export function limbPoint(p: PoseInput, bit: number, to: { x: number; y: number; z: number }): void {
  poseCapsules(p, mid);
  const i = bitIndex(bit) * CAPS;
  to.x = (mid[i] + mid[i + 3]) / 2; to.y = (mid[i + 1] + mid[i + 4]) / 2; to.z = (mid[i + 2] + mid[i + 5]) / 2;
}
/** Attached arm or leg nearest to a point, or the torso when none is left. */
export function nearLimb(p: PoseInput, x: number, y: number, z: number): number {
  poseCapsules(p, mid);
  let best = 9e9, bit: number = LimbBit.TORSO;
  for (let b: number = LimbBit.ARM_L; b <= LimbBit.LEG_R; b <<= 1) {
    if (!(p.mask & b)) continue;
    const i = bitIndex(b) * CAPS, d = (Math.hypot(mid[i] - x, mid[i + 1] - y, mid[i + 2] - z) + Math.hypot(mid[i + 3] - x, mid[i + 4] - y, mid[i + 5] - z)) / 2;
    if (d < best) { best = d; bit = b; }
  }
  return bit;
}

export function poseCapsules(p: PoseInput | PlayerState, to: Float64Array): void {
  const ball = p.move === Move.HEAD || (p.move === Move.CARRIED && p.mask === LimbBit.HEAD), low = legCount(p.mask) === 0 || p.move === Move.CARRIED;
  const q = ball ? BALL : low ? PRONE : p.move === Move.SLIDE ? SLIDING : p.move === Move.SEAT && isLow(p) ? SEATED : isLow(p) ? (p.cover === 1 ? TUCK : CROUCH) : STAND;
  out = to;
  ox = p.x; oy = p.y; oz = p.z;
  const yaw = bodyYaw(p);
  sy = Math.sin(yaw); cy = Math.cos(yaw);
  shiftX = -p.cnz * p.lean * LEAN; shiftZ = p.cnx * p.lean * LEAN;
  const aim = low ? 0 : p.pitch * 0.8 * (p.cover ? p.peek : 1);
  sp = Math.sin(aim); cp = Math.cos(aim);
  waist = q.hip[1];
  cap(LimbBit.HEAD, q.neck, q.head, 1, 0.13, 1, 0.55, 1);
  cap(LimbBit.TORSO, q.hip, q.neck, 1, 0.19, 0.8, 0, 0.88);
  // Two-bone limbs are one capsule each, from the root to the far joint, wide enough to cover the bend.
  cap(LimbBit.ARM_L, q.shoulder, q.elbow, -1, 0.085, 1);
  cap(LimbBit.ARM_R, q.shoulder, q.elbow, 1, 0.085, 1);
  cap(LimbBit.LEG_L, q.thigh, q.foot, -1, 0.12, 0);
  cap(LimbBit.LEG_R, q.thigh, q.foot, 1, 0.12, 0);
  cap(LimbBit.PLATE_SH_L, q.shoulder, q.elbow, -1, 0.115, 1, -0.1, 0.4);
  cap(LimbBit.PLATE_SH_R, q.shoulder, q.elbow, 1, 0.115, 1, -0.1, 0.4);
  // Chest and back plates share the torso capsule; which one is hit depends on the side (see World).
  cap(LimbBit.PLATE_CHEST, q.hip, q.neck, 1, 0.21, 0.8, 0.4, 0.88);
  cap(LimbBit.PLATE_BACK, q.hip, q.neck, 1, 0.21, 0.8, 0.4, 0.88);
  cap(LimbBit.PLATE_ARM_L, q.elbow, q.hand, -1, 0.085, 1);
  cap(LimbBit.PLATE_ARM_R, q.elbow, q.hand, 1, 0.085, 1);
}
