// What robots do with themselves by the fire: a pool of small acts, and a few accidents. Everything is a function of time,
// laid over the standing pose; hands are placed in the body's own space (+Z ahead, +X its right).
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { LimbBit } from '@shared/contracts';
import { clamp, smooth } from '@shared/math';
import type { Game } from './game';
import { DARK, Forge, type V } from './forge';
import { qHand, type Pose } from './pose';
import type { Soldier } from './soldier';

const { sin, cos, PI, abs } = Math, ARMS = LimbBit.ARM_L | LimbBit.ARM_R, LEGS = LimbBit.LEG_L | LimbBit.LEG_R;
const q = [0, 0, 0, 1], STEEL: V = [0.4, 0.41, 0.42];
/** Up over `a` seconds from `from`, down again before `to`. */
const span = (t: number, from: number, to: number, a = 0.35): number => smooth((t - from) / a) * (1 - smooth((t - to + a) / a));

/** One robot busy with something. */
export interface Actor {
  body: Soldier; game: Game;
  /** Seconds into the act, how long it lasts, and how far it has taken over (0 to 1). */
  t: number; long: number; w: number;
  /** The one next to it: how far to its right, how far ahead. */
  pal: { x: number; z: number } | null;
  /** A number of its own, so that two never move alike. */
  own: number;
  prop: Mesh | null; loose: Mesh | null;
}
export interface Act {
  name: string; armed?: boolean;
  /** Parts it takes, and the kind of place. */
  needs?: number; at?: 'seat' | 'wall'; pal?: boolean; long?: number;
  prop?: (g: Game) => Mesh;
  before?: (p: Pose, a: Actor) => void; after?: (p: Pose, a: Actor) => void;
  end?: (a: Actor) => void;
}

function hand(p: Pose, a: Actor, side: number, x: number, y: number, z: number, palm: number[], fingers: number[], w = 1): void {
  const { J, wp } = p, right = side > 0, end = right ? J.hand_r : J.hand_l, e = end * 3, u = w * a.w;
  if (u < 0.002) return;
  qHand(q, side, palm, fingers);
  p.reach(right ? J.upperarm_r : J.upperarm_l, right ? J.lowerarm_r : J.lowerarm_l, end, right ? J.thigh_l : J.clavicle_r, wp[e] + (x - wp[e]) * u, wp[e + 1] + (y - wp[e + 1]) * u, wp[e + 2] + (z - wp[e + 2]) * u, side, -0.7, -0.35, u > 0.4 ? q : null);
}
function foot(p: Pose, a: Actor, side: number, x: number, y: number, z: number): void {
  const { J, wp } = p, right = side > 0, end = right ? J.foot_r : J.foot_l, e = end * 3, u = a.w;
  p.reach(right ? J.thigh_r : J.thigh_l, right ? J.calf_r : J.calf_l, end, right ? p.n : J.thigh_r, wp[e] + (x - wp[e]) * u, wp[e + 1] + (y - wp[e + 1]) * u, wp[e + 2] + (z - wp[e + 2]) * u, side * 0.15, 0.2, 1, null);
}
const spine = (p: Pose, a: Actor, pitch: number, yaw = 0, roll = 0): void => { const { J } = p, w = a.w / 3; for (const j of [J.spine_01, J.spine_02, J.spine_03]) p.turn(j, pitch * w, yaw * w, roll * w); };
const head = (p: Pose, a: Actor, pitch: number, yaw = 0, roll = 0): void => { p.turn(p.J.neck_01, pitch * 0.4 * a.w, yaw * 0.4 * a.w, 0); p.turn(p.J.Head, pitch * 0.6 * a.w, yaw * 0.6 * a.w, roll * a.w); };
/** Set something down in the body's own space. */
function put(m: Mesh, a: Actor, x: number, y: number, z: number, pitch = 0, yaw = 0, roll = 0): void {
  const r = a.body.skin.root, w = r.getWorldMatrix(); r.computeWorldMatrix(true);
  Vector3.TransformCoordinatesFromFloatsToRef(x, y, z, w, m.position);
  Quaternion.RotationYawPitchRollToRef(yaw, pitch, roll, m.rotationQuaternion!); r.rotationQuaternion!.multiplyToRef(m.rotationQuaternion!, m.rotationQuaternion!);
}
const at = (p: Pose, j: string): [number, number, number] => { const i = p.J[j] * 3; return [p.wp[i], p.wp[i + 1], p.wp[i + 2]]; };
const wander = (t: number, k: number): number => sin(t * 0.7 + k * 5) * 0.6 + sin(t * 1.31 + k * 11) * 0.4;
/** Take a part off as a thing of its own. */
function off(a: Actor, bit: number): Mesh { if (!a.loose) { a.loose = a.body.bake(bit, a.game.stage); a.body.shownMask &= ~bit; } return a.loose; }
export function back(a: Actor, bit: number): void { if (!a.loose) return; a.game.stage.shadows.removeShadowCaster(a.loose); a.loose.dispose(); a.loose = null; a.body.shownMask |= bit; }

const glasses = (g: Game): Mesh => { const f = new Forge(); for (const s of [-1, 1]) { f.tube([s * 0.034, 0, -0.05], [s * 0.034, 0, 0.03], 0.019, 0.024, 10, DARK); f.tube([s * 0.034, 0, 0.03], [s * 0.034, 0, 0.085], 0.03, 0.033, 10, [0.2, 0.22, 0.18], 0, [0.12, 0.2, 0.26]); f.tube([s * 0.034, 0, -0.065], [s * 0.034, 0, -0.05], 0.022, 0.019, 10, DARK); } f.box([0, 0.004, 0], [0.04, 0.02, 0.05], [0.2, 0.22, 0.18]); f.tube([0, 0.014, 0.012], [0, 0.03, 0.012], 0.009, 0.009, 8, STEEL); return f.mesh(g.stage, 'glasses'); };
const spanner = (g: Game): Mesh => { const f = new Forge(); f.box([0, 0, 0], [0.016, 0.007, 0.17], STEEL); for (const s of [-1, 1]) { f.box([0.012, 0, s * 0.098], [0.013, 0.009, 0.04], STEEL); f.box([-0.012, 0, s * 0.098], [0.013, 0.009, 0.04], STEEL); f.box([0, 0, s * 0.08], [0.036, 0.009, 0.014], STEEL); } return f.mesh(g.stage, 'spanner'); };
const cup = (g: Game): Mesh => { const f = new Forge(); f.tube([0, -0.045, 0], [0, 0.045, 0], 0.036, 0.04, 12, [0.24, 0.32, 0.36], 0, [0.06, 0.04, 0.03]); f.box([0.052, 0, 0], [0.008, 0.05, 0.012], [0.24, 0.32, 0.36]); f.box([0.045, 0.024, 0], [0.02, 0.008, 0.012], [0.24, 0.32, 0.36]); f.box([0.045, -0.022, 0], [0.02, 0.008, 0.012], [0.24, 0.32, 0.36]); return f.mesh(g.stage, 'cup'); };

/** At least eight that anybody can do; `at` and `pal` need the right place. */
export const IDLES: Act[] = [
  { name: 'gun', armed: true, needs: ARMS, before: (p, a) => { const u = span(a.t % 9, 1, 7.5, 0.8); spine(p, a, 0.08, wander(a.t, a.own) * 0.08); head(p, a, 0.32 * u, -0.25 * u + wander(a.t, a.own) * 0.15 * (1 - u), -0.12 * u); } },
  { name: 'lean', at: 'wall', needs: ARMS | LEGS,
    before: (p, a) => { p.pelvis[2] -= 0.15 * a.w; p.pelvis[1] -= 0.05 * a.w; spine(p, a, -0.1, 0.05); head(p, a, 0.12 + 0.1 * sin(a.t * 0.5), wander(a.t, a.own) * 0.55); },
    after: (p, a) => { foot(p, a, -1, -0.12, 0.09, 0.1); foot(p, a, 1, 0.05, 0.1, 0.24); const [x, y, z] = at(p, 'spine_03'); hand(p, a, -1, x + 0.17, y - 0.06, z + 0.21, [0, -0.2, -1], [1, 0.15, -0.1]); hand(p, a, 1, x - 0.15, y - 0.01, z + 0.25, [0, -0.2, -1], [-1, 0.2, -0.1]); } },
  { name: 'sit', at: 'seat', needs: LEGS, prop: cup,
    before: (p, a) => { p.pelvis[1] += (0.56 - p.pelvis[1]) * a.w; p.pelvis[2] -= 0.12 * a.w; const u = span(a.t % 7, 2, 4.6, 0.6); spine(p, a, 0.42 - 0.2 * u, wander(a.t, a.own) * 0.12); head(p, a, -0.18 - 0.22 * u, wander(a.t, a.own) * 0.5 * (1 - u)); },
    after: (p, a) => { foot(p, a, -1, -0.17, 0.09, 0.36); foot(p, a, 1, 0.16, 0.09, 0.42); const u = span(a.t % 7, 2, 4.6, 0.6), [hx, hy, hz] = at(p, 'Head'), k = at(p, 'calf_l'), n = at(p, 'calf_r'); hand(p, a, -1, k[0] + 0.03, k[1] + 0.09, k[2] - 0.03, [0, -1, 0.1], [0.4, -0.3, 0.8]); hand(p, a, 1, n[0] + (hx + 0.06 - n[0]) * u, n[1] + 0.14 + (hy - n[1] - 0.14) * u, n[2] + (hz + 0.2 - n[2]) * u, [-1, 0, 0.1], [-0.1, 0.25, 1]); const h = at(p, 'hand_r'); put(a.prop!, a, h[0] - 0.05, h[1] + 0.02, h[2] + 0.07, -0.5 * u); } },
  { name: 'stretch', needs: ARMS,
    before: (p, a) => { const u = span(a.t % 8, 0.8, 4.4, 0.9), s = sin(a.t * 1.3) * u; spine(p, a, -0.3 * u, 0, 0.22 * s); head(p, a, -0.35 * u + 0.1, wander(a.t, a.own) * 0.4 * (1 - u), 0.1 * s); },
    after: (p, a) => { const u = span(a.t % 8, 0.8, 4.4, 0.9), [x, y, z] = at(p, 'Head'); hand(p, a, -1, x - 0.08, y + 0.42, z - 0.02, [0, 1, 0], [1, 0.1, 0], u); hand(p, a, 1, x + 0.08, y + 0.42, z - 0.04, [0, 1, 0], [-1, 0.1, 0], u); const r = span(a.t % 8, 5, 7.6, 0.4); if (r > 0) { const [sx, sy, sz] = at(p, 'upperarm_r'); hand(p, a, 1, sx + 0.1 * cos(a.t * 6), sy - 0.42, sz + 0.12 + 0.1 * sin(a.t * 6), [-1, 0, 0], [0, -1, 0.2], r); } } },
  { name: 'toss', needs: ARMS,
    before: (p, a) => { const u = (a.t % 1.5) / 1.5; spine(p, a, 0.05); head(p, a, -0.1 - 0.35 * sin(clamp((u - 0.2) / 0.6, 0, 1) * PI), -0.1); },
    after: (p, a) => {
      // Its own left arm, thrown up spinning and caught by the wrist.
      if (a.t < 0.7 || a.t > a.long - 0.7) { back(a, LimbBit.ARM_L); return; }
      const u = ((a.t - 0.7) % 1.5) / 1.5, fly = clamp((u - 0.2) / 0.6, 0, 1), dip = u < 0.2 ? sin((u / 0.2) * PI) : u > 0.8 ? sin(((u - 0.8) / 0.2) * PI) : 0, m = off(a, LimbBit.ARM_L), y = 1.12 - dip * 0.1;
      hand(p, a, 1, 0.17, y, 0.4, [0, 1, 0], [-0.3, 0, 1]);
      put(m, a, 0.15, y + 0.08 + fly * (1 - fly) * 4 * 0.75, 0.46, fly * PI * 4, 1.4);
    }, end: (a) => back(a, LimbBit.ARM_L) },
  { name: 'fix', needs: ARMS, pal: true, prop: spanner,
    before: (p, a) => { const s = a.pal!.x > 0 ? 1 : -1; spine(p, a, 0.18, s * 0.75); head(p, a, 0.12, s * 0.5); },
    after: (p, a) => { const s = a.pal!.x > 0 ? 1 : -1, r = Math.atan2(a.pal!.x, a.pal!.z), d = 0.56, wrist = 0.5 * sin(a.t * 5) * (a.t % 4 < 2.6 ? 1 : 0), x = sin(r) * d, z = cos(r) * d + 0.06; hand(p, a, s, x, 1.33, z, [0, -0.2, 1], [s, 0, 0.3]); hand(p, a, -s, x * 0.9, 1.22, z + 0.12, [0, 0.3, -1], [s, 0.2, 0]); const h = at(p, s > 0 ? 'hand_r' : 'hand_l'); put(a.prop!, a, h[0] + s * 0.1, h[1], h[2], wrist, s * 1.4); if (a.w > 0.9 && a.t % 4 < 2.6 && Math.random() < 0.05) { const w = a.prop!.position; a.game.fx.spark(w.x, w.y, w.z, 4); } } },
  { name: 'scan', needs: ARMS, prop: glasses,
    before: (p, a) => { const y = sin(a.t * 0.45 + a.own) * 0.75; spine(p, a, -0.04, y * 0.6); head(p, a, -0.03, y * 0.4); },
    after: (p, a) => { const { J, wp } = p, h = J.Head * 3, y = sin(a.t * 0.45 + a.own) * 0.75 * a.w, sx = sin(y), cx = cos(y), X = wp[h] + sx * 0.2, Y = wp[h + 1] + 0.1, Z = wp[h + 2] + cx * 0.2; for (const s of [-1, 1]) hand(p, a, s, X + cx * s * 0.085, Y - 0.05, Z - sx * s * 0.085 + 0.01, [-s * cx, 0.1, s * sx], [sx * 0.5, 0.75, cx * 0.5]); if (a.w > 0.75) put(a.prop!, a, X, Y, Z, 0, y); else { const m = at(p, 'hand_r'); put(a.prop!, a, m[0] - 0.05, m[1], m[2] + 0.06); } } },
  { name: 'plate', needs: ARMS,
    before: (p, a) => { spine(p, a, 0.05, -0.1); head(p, a, 0.3, -0.75, 0.08 * sin(a.t * 2)); },
    after: (p, a) => { const [x, y, z] = at(p, 'upperarm_l'), k = a.t % 3.4, bang = k > 2.2 ? abs(sin((k - 2.2) * 7.8)) : 0; hand(p, a, 1, x - 0.03 + bang * 0.16, y + 0.07 + bang * 0.1 + 0.012 * sin(a.t * 17) * (k < 2 ? 1 : 0), z + 0.1 + bang * 0.05, [-0.3, -1, 0], [-1, 0, -0.3]); } },
  { name: 'groove', needs: ARMS | LEGS,
    before: (p, a) => { const b = a.t * 5.4; p.pelvis[1] -= (0.045 + 0.04 * cos(b * 2)) * a.w; p.pelvis[0] += 0.05 * sin(b) * a.w; spine(p, a, 0.08 + 0.06 * sin(b * 2), 0.2 * sin(b), -0.1 * sin(b)); head(p, a, 0.12 * sin(b * 2), -0.15 * sin(b)); },
    after: (p, a) => { const b = a.t * 5.4; foot(p, a, -1, -0.17, 0.09, 0.03); foot(p, a, 1, 0.17, 0.09 + 0.05 * Math.max(0, sin(b)), 0.06); const [x, y, z] = at(p, 'spine_03'); for (const s of [-1, 1]) hand(p, a, s, x + s * (0.26 + 0.04 * sin(b * 2)), y - 0.16 + 0.1 * sin(b + s), z + 0.27, [-s, 0, 0], [0, 0.3, 1]); } },
  { name: 'wave', needs: LimbBit.ARM_R,
    before: (p, a) => { spine(p, a, 0, wander(a.t, a.own) * 0.15, 0.04); head(p, a, 0.02, wander(a.t * 0.8, a.own) * 0.6); },
    after: (p, a) => { const u = span(a.t % 9, 1.5, 4, 0.4), [x, y, z] = at(p, 'Head'), n = at(p, 'pelvis'), s = sin(a.t * 9) * 0.07; hand(p, a, 1, x + 0.36 + s, y + 0.17, z + 0.12, [0, 0, 1], [s * 4, 1, 0], u); if (p.J.hand_l) hand(p, a, -1, n[0] - 0.2, n[1] + 0.06, n[2] + 0.02, [1, 0, 0], [0.5, -0.4, 0.8]); } },
];
/** At the truck: stand still enough to be worked on. */
export const CALM: Act = { name: 'calm',
  before: (p, a) => { spine(p, a, 0.02 + 0.012 * sin(a.t * 1.4 + a.own), wander(a.t * 0.4, a.own) * 0.05); head(p, a, 0.05, wander(a.t * 0.5, a.own) * 0.45, 0.04 * sin(a.t * 0.6 + a.own)); },
  after: (p, a) => { const n = at(p, 'pelvis'), b = 0.008 * sin(a.t * 1.4 + a.own); for (const s of [-1, 1]) hand(p, a, s, n[0] + s * 0.33, n[1] - 0.03 + b, n[2] + 0.07, [-s, 0, 0.1], [0, -1, 0.12]); } };

// ---------------------------------------------------------------- accidents

/** The head drops off, is caught, is looked at, and goes back on. */
export const HEADLESS: Act = { name: 'headless', needs: ARMS | LimbBit.HEAD, long: 5.4,
  before: (p, a) => { spine(p, a, 0.1 * span(a.t, 0.4, 3.2)); if (a.t < 0.8) head(p, a, 0.5 * smooth(a.t / 0.7), 0, 0.25 * sin(a.t * 14)); else if (a.t > 3.6) head(p, a, 0.1, 0.35 * sin((a.t - 3.6) * 5) * span(a.t, 3.6, 5.2)); },
  after: (p, a) => {
    const { t } = a, n = at(p, 'Head'), up = smooth((t - 2.7) / 0.6), hx = n[0], hy = 1.02 + (n[1] + 0.02 - 1.02) * up, hz = 0.36 + (n[2] + 0.02 - 0.36) * up, w = span(t, 0.55, 3.9, 0.35);
    for (const s of [-1, 1]) hand(p, a, s, hx + s * 0.16, hy + 0.02, hz - 0.02, [-s, 0.2, 0], [0, 0.35, 1], w);
    if (t > 0.8 && t < 3.35) {
      const m = off(a, LimbBit.HEAD), f = clamp((t - 0.8) / 0.42, 0, 1), look = span(t, 1.5, 2.8, 0.4);
      if (f < 1) put(m, a, n[0], n[1] + 0.12 + (1.12 - n[1] - 0.12) * f * f, n[2] + (0.36 - n[2]) * f, f * 2.2, 0, f * 0.6); else put(m, a, hx, hy + 0.1, hz, 0.1 * (1 - up), PI * look, 0.5 * sin(t * 3) * look);
    } else back(a, LimbBit.HEAD);
  }, end: (a) => back(a, LimbBit.HEAD) };
/** A high five with an arm that has been thrown across. Two parts of one act. */
export const FIVE_THROW: Act = { name: 'five', needs: ARMS, pal: true, long: 4.6,
  before: (p, a) => { const s = a.pal!.x > 0 ? 1 : -1; spine(p, a, 0.05, s * 0.5 - s * 0.7 * span(a.t, 0.6, 1.3, 0.3)); head(p, a, -0.08, s * 0.7); },
  after: (p, a) => {
    const { t } = a, s = a.pal!.x > 0 ? 1 : -1, pull = span(t, 0.1, 0.9, 0.3), [x, y, z] = at(p, 'upperarm_l');
    hand(p, a, 1, x - 0.02, y - 0.25, z + 0.12, [-1, 0, 0], [-0.3, -0.6, 0.6], pull);
    const wind = span(t, 0.8, 1.35, 0.25), take = span(t, 2.5, 3.6, 0.3), hx = 0.3, hy = 1.55, hz = 0.12 + (t > 1.15 ? 0.35 : -0.15); hand(p, a, 1, hx, hy, hz, [0, 0, 1], [0, 1, 0.2], Math.max(wind, take));
    if (t > 0.6 && t < 3.3) {
      const m = off(a, LimbBit.ARM_L), out = clamp((t - 1.2) / 0.62, 0, 1), home = clamp((t - 2.0) / 0.62, 0, 1), k = out * (1 - home), h = at(p, 'hand_r');
      if (t < 1.2 || home >= 1) put(m, a, h[0], h[1] + 0.12, h[2] + 0.05, 0, 1.57, 1.57); else put(m, a, h[0] + (a.pal!.x - s * 0.3 - h[0]) * k, h[1] + (1.72 - h[1]) * k + 4 * k * (1 - k) * 0.35, h[2] + (a.pal!.z + 0.3 - h[2]) * k, 0, 1.57, 1.57 + (out < 1 ? out : 1 - home) * PI * 2);
    } else back(a, LimbBit.ARM_L);
  }, end: (a) => back(a, LimbBit.ARM_L) };
export const FIVE_MEET: Act = { name: 'five', needs: LimbBit.ARM_R, pal: true, long: 4.6,
  before: (p, a) => { const s = a.pal!.x > 0 ? 1 : -1; spine(p, a, 0, s * 0.35); head(p, a, -0.1, s * 0.6); },
  after: (p, a) => { const u = span(a.t, 0.9, 2.3, 0.35), s = a.pal!.x > 0 ? 1 : -1, hit = a.t > 1.78 && a.t < 2 ? 0.08 : 0; hand(p, a, 1, 0.3 * s + 0.1 - s * hit, 1.74, 0.32 - hit * 0.4, [s, 0, 0.5], [0, 1, 0], u); } };
/** Walks into a tin somebody left lying about. The lineup moves the feet; this is the rest of the body. */
export const TRIP: Act = { name: 'trip', needs: ARMS | LEGS, long: 5.2,
  before: (p, a) => { const f = span(a.t, 1.0, 1.95, 0.22); p.pelvis[1] -= 0.16 * f * a.w; spine(p, a, 0.95 * f, 0, 0.2 * sin(a.t * 9) * f); head(p, a, -0.5 * f + 0.45 * span(a.t, 2.2, 3.6), 0.3 * span(a.t, 2.2, 3.6)); },
  after: (p, a) => { const f = span(a.t, 0.95, 1.95, 0.18), [x, y, z] = at(p, 'spine_03'); for (const s of [-1, 1]) { const b = a.t * 15 * s; hand(p, a, s, x + s * 0.5, y + 0.12 + 0.3 * sin(b), z + 0.18 + 0.3 * cos(b), [0, -1, 0], [s, 0.2, 0.4], f); } } };
