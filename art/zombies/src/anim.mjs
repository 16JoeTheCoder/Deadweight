// Clips authored as keyed parameters on the shared skeleton. Legs run smooth; head and spine hold and snap.
import { V, Q, Pose, J, at, joints, parents, restR, restT } from './rig.mjs';

const TAU = Math.PI * 2;
const sm = (t) => t * t * (3 - 2 * t);
/** Hold, then snap: the jerky style. n poses per loop. */
export const snap = (t, n, hard = 0.72) => { const s = t * n, i = Math.floor(s), f = s - i; return (i + sm(Math.min(1, Math.max(0, (f - hard) / (1 - hard))))) / n; };
const rnd = (i) => { const s = Math.sin(i * 91.7 + 3.3) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; };
const jitter = (t, n, seed) => { const s = t * n, i = Math.floor(s) % n, f = s - Math.floor(s); return rnd(i + seed) + (rnd((i + 1) % n + seed) - rnd(i + seed)) * sm(Math.min(1, Math.max(0, (f - 0.7) / 0.3))); };

/** Build a pose from parameters. Angles in radians, goals in model space. */
export function posed(o) {
  const p = new Pose();
  p.shift(o.x ?? 0, o.y ?? 0, o.z ?? 0);
  p.e('pelvis', o.pelvis ?? 0, o.twist ?? 0, o.sway ?? 0);
  const lean = o.lean ?? 0, side = o.side ?? 0;
  p.e('spine_01', lean * 0.3, -(o.twist ?? 0) * 0.5, side * 0.3).e('spine_02', lean * 0.4, -(o.twist ?? 0) * 0.5, side * 0.4).e('spine_03', lean * 0.3, 0, side * 0.3);
  p.e('neck_01', o.neck ?? 0, (o.headYaw ?? 0) * 0.4, (o.headRoll ?? 0) * 0.4).e('Head', o.head ?? 0, (o.headYaw ?? 0) * 0.6, (o.headRoll ?? 0) * 0.6);
  p.turn('jaw', Q.axis([1, 0, 0], o.jaw ?? 0.1));
  for (const [side_, s] of [['l', 1], ['r', -1]]) {
    const U = side_.toUpperCase();
    if (o[`shrug${U}`]) p.e(`clavicle_${side_}`, 0, 0, s * o[`shrug${U}`]);
    const hand = o[`hand${U}`];
    if (hand) p.reach(`upperarm_${side_}`, `lowerarm_${side_}`, `hand_${side_}`, hand, o[`elbow${U}`] ?? [s * 0.8, 0, -0.6]);
    const dir = o[`palm${U}`];
    if (dir) { const cur = p.solve(), h = J[`hand_${side_}`], m = J[`middle_01_${side_}`], d = V.sub(cur.wp[m], cur.wp[h]); p.aim(h, d, dir, cur); }
    p.curl(s, o[`claw${U}`] ?? 0.45, 0.09);
    const foot = o[`foot${U}`];
    if (foot) { foot[1] < FY + 0.02 && (o.lift = 1); p.reach(`thigh_${side_}`, `calf_${side_}`, `foot_${side_}`, [foot[0], Math.max(foot[1], FY + 0.025 + 0.14 * Math.max(0, Math.sin(o[`toe${U}`] ?? 0))), foot[2]], o[`knee${U}`] ?? [s * 0.2, 0, 1]); p.face(`foot_${side_}`, Q.euler(o[`toe${U}`] ?? 0, s * 0.12, 0)); }
  }
  return p;
}
const lerpO = (a, b, t) => Object.fromEntries(Object.keys({ ...a, ...b }).map((k) => { const x = a[k] ?? b[k], y = b[k] ?? a[k]; return [k, Array.isArray(x) ? V.lerp(x, y, t) : x + (y - x) * t]; }));
/** Keyframes [time 0..1, params]. */
function keyed(keys, t) {
  let i = 0; while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
  const [ta, a] = keys[i], [tb, b] = keys[i + 1];
  return lerpO(a, b, sm(Math.min(1, Math.max(0, (t - ta) / (tb - ta)))));
}

const FY = at('foot_l')[1];
const foot = (s, ph, stride, lift, width = 0.11) => {
  // Stance for the first 45%, then a high whipping recovery.
  const u = ((ph % 1) + 1) % 1, st = 0.28;
  if (u < st) return { p: [s * width, FY + 0.03 + 0.15 * Math.sin(0.1 + 0.5 * (u / st)), stride * (0.55 - 1.1 * (u / st))], toe: 0.1 + 0.5 * (u / st) };
  const v = (u - st) / (1 - st);
  return { p: [s * (width + 0.03), FY + lift * Math.sin(v * Math.PI) ** 0.8 + 0.12 * Math.sin(v * TAU) * (v < 0.5 ? 1 : 0), stride * (-0.55 + 1.1 * sm(v))], toe: 1.2 * (1 - v) - 0.3 * v };
};

export function lope(t) {
  const j = snap(t, 4, 0.55), fl = foot(1, t, 0.82, 0.34), fr = foot(-1, t + 0.44, 0.82, 0.3);
  const reach = (ph, s) => { const a = ph * TAU; return [s * (0.27 + 0.07 * Math.sin(a)), 0.82 + 0.26 * Math.cos(a) + 0.05 * s, 0.2 + 0.46 * Math.cos(a - 0.5)]; };
  return posed({ y: -0.17 + 0.055 * Math.cos(t * TAU * 2), z: -0.06, pelvis: 0.34, twist: 0.2 * Math.sin(t * TAU), sway: 0.06 * Math.cos(t * TAU),
    lean: 0.62 + 0.09 * Math.sin(t * TAU * 2), side: 0.1 * Math.sin(t * TAU + 1), neck: -0.3, head: -0.62 + 0.14 * jitter(t, 4, 2), headRoll: 0.34 * jitter(t, 4, 7), headYaw: 0.2 * jitter(j, 4, 11), jaw: 0.3 + 0.18 * jitter(t, 4, 5),
    handL: reach(t + 0.5, 1), handR: reach(t + 0.06, -1), elbowL: [0.9, 0.1, -0.5], elbowR: [-0.9, 0.1, -0.5], clawL: 0.3, clawR: 0.55, shrugL: 0.15 * Math.sin(t * TAU), shrugR: -0.2,
    footL: fl.p, toeL: fl.toe, footR: fr.p, toeR: fr.toe });
}
export function idle(t) {
  const j = snap(t, 7, 0.86), s = Math.sin(t * TAU);
  return posed({ y: -0.09 + 0.012 * s, pelvis: 0.1, lean: 0.34 + 0.05 * s, side: 0.14 * jitter(j, 7, 1), neck: 0.15, head: -0.2 + 0.25 * jitter(t, 7, 3), headRoll: 0.55 * jitter(t, 7, 9), headYaw: 0.5 * jitter(t, 7, 4), jaw: 0.14 + 0.2 * Math.max(0, jitter(t, 7, 6)),
    handL: [0.27, 0.72 + 0.04 * jitter(t, 7, 8), 0.2], handR: [-0.3, 0.66, 0.12 + 0.08 * jitter(t, 7, 12)], clawL: 0.5 + 0.4 * jitter(t, 7, 13), clawR: 0.35, shrugL: 0.2 * jitter(t, 7, 14), shrugR: -0.15,
    footL: [0.14, FY, 0.09], footR: [-0.16, FY, -0.1], kneeL: [-0.15, 0, 1], kneeR: [0.2, 0, 1] });
}
const stand = { y: -0.12, z: 0, pelvis: 0.2, lean: 0.5, neck: -0.1, head: -0.4, jaw: 0.2, handL: [0.3, 0.8, 0.3], handR: [-0.3, 0.75, 0.2], elbowL: [0.8, 0, -0.6], elbowR: [-0.8, 0, -0.6], footL: [0.13, FY, 0.14], footR: [-0.13, FY, -0.14], toeL: 0, toeR: 0.2, clawL: 0.3, clawR: 0.3, headRoll: 0 };
export const leapKeys = [
  [0, stand],
  [0.22, { y: -0.46, z: -0.12, pelvis: 0.55, lean: 0.85, neck: -0.4, head: -0.75, jaw: 0.15, handL: [0.42, 0.45, -0.25], handR: [-0.42, 0.45, -0.25], footL: [0.15, FY, 0.16], footR: [-0.15, FY, -0.2], toeL: 0, toeR: 0.5, clawL: 0.6, clawR: 0.6, headRoll: 0.1 }],
  [0.36, { y: 0.06, z: 0.14, pelvis: 0.8, lean: 0.45, neck: -0.45, head: -0.65, jaw: 0.6, handL: [0.3, 1.35, 0.8], handR: [-0.3, 1.2, 0.75], footL: [0.12, 0.3, -0.35], footR: [-0.14, FY + 0.06, -0.55], toeL: 0.9, toeR: 1.2, clawL: 0.05, clawR: 0.05, headRoll: -0.2 }],
  [0.6, { y: 0.34, z: 0.1, pelvis: 1.05, lean: 0.32, neck: -0.55, head: -0.8, jaw: 0.75, handL: [0.42, 1.56, 0.82], handR: [-0.34, 1.34, 0.93], elbowL: [1, 0.4, -0.2], elbowR: [-1, 0.4, -0.2], footL: [0.22, 1.0, -0.45], footR: [-0.2, 0.74, -0.66], toeL: 1.3, toeR: 1.4, clawL: 0.0, clawR: 0.0, headRoll: 0.25 }],
  [0.8, { y: -0.02, z: 0.18, pelvis: 0.95, lean: 0.55, neck: -0.45, head: -0.6, jaw: 0.55, handL: [0.24, 0.7, 0.92], handR: [-0.22, 0.66, 0.9], footL: [0.22, 0.42, 0.14], footR: [-0.24, FY + 0.1, -0.35], toeL: 0.2, toeR: 1, clawL: 0.6, clawR: 0.6, headRoll: -0.1 }],
  [1, { y: -0.4, z: 0.12, pelvis: 0.7, lean: 0.7, neck: -0.4, head: -0.7, jaw: 0.3, handL: [0.24, 0.34, 0.66], handR: [-0.26, 0.34, 0.6], footL: [0.22, FY, 0.2], footR: [-0.22, FY, -0.2], toeL: 0, toeR: 0.4, clawL: 0.8, clawR: 0.8, headRoll: 0 }],
];
export const leap = (t) => posed(keyed(leapKeys, t));
/** Straddling a victim lying on its back, head towards +Z. */
export function pin(t) {
  const strike = (a) => Math.max(0, Math.sin((t * 2 + a) * TAU)) ** 3, b = strike(0), sh = jitter(t, 12, 20);
  return posed({ y: -0.5 - 0.09 * b, z: -0.16 + 0.11 * b, pelvis: 0.55 + 0.25 * b, twist: 0.1 * Math.sin(t * TAU), lean: 0.66 + 0.62 * b, side: 0.14 * sh, neck: -0.25 - 0.05 * b, head: -0.6 + 0.12 * b, headRoll: 0.5 * sh, headYaw: 0.35 * jitter(t, 6, 31) * b, jaw: 0.75 - 0.6 * b,
    handL: [0.25, 0.34 + 0.05 * strike(0.3), 0.4 + 0.03 * sh], handR: [-0.24, 0.34 + 0.16 * strike(0.55), 0.34], elbowL: [1, 0.3, -0.2], elbowR: [-1, 0.3, -0.2], palmL: [-0.2, -0.3, 1], palmR: [0.2, -0.3, 1], clawL: 0.75, clawR: 0.5 + 0.4 * strike(0.55),
    footL: [0.34, 0.1, -0.52], footR: [-0.34, 0.1, -0.5], kneeL: [0.55, -0.6, 0.6], kneeR: [-0.55, -0.6, 0.6], toeL: 1.4, toeR: 1.4 });
}
/** Legless: hauling on its hands. */
export function crawl(t) {
  const hand = (ph, s) => { const u = ((ph % 1) + 1) % 1; if (u < 0.6) return [s * 0.3, 0.05, 0.82 - 0.75 * sm(u / 0.6)]; const v = (u - 0.6) / 0.4; return [s * (0.3 + 0.12 * Math.sin(v * Math.PI)), 0.05 + 0.2 * Math.sin(v * Math.PI), 0.07 + 0.75 * sm(v)]; };
  return posed({ y: -0.74 + 0.03 * Math.cos(t * TAU * 2), z: -0.12, pelvis: 1.45, twist: 0.22 * Math.sin(t * TAU), sway: 0.12 * Math.sin(t * TAU), lean: -0.14, side: 0.12 * Math.cos(t * TAU), neck: -0.55, head: -0.75 + 0.2 * jitter(t, 5, 40), headRoll: 0.4 * jitter(t, 5, 41), jaw: 0.35 + 0.25 * jitter(t, 5, 42),
    handL: hand(t, 1), handR: hand(t + 0.5, -1), elbowL: [1, 0.5, 0], elbowR: [-1, 0.5, 0], palmL: [0, -0.15, 1], palmR: [0, -0.15, 1], clawL: 0.6, clawR: 0.6, footL: [0.16, 0.13, -1.05], footR: [-0.16, 0.13, -1.0], toeL: 1.45, toeR: 1.45 });
}
/** Armless: runs head first and snaps. */
export function biter(t) {
  const fl = foot(1, t, 0.72, 0.3), fr = foot(-1, t + 0.5, 0.72, 0.3), b = Math.max(0, Math.sin(t * TAU * 2)) ** 2;
  return posed({ y: -0.2 + 0.05 * Math.cos(t * TAU * 2), pelvis: 0.42, twist: 0.26 * Math.sin(t * TAU), lean: 0.72, side: 0.12 * Math.sin(t * TAU), neck: -0.1 + 0.2 * b, head: -0.7 + 0.2 * b, headRoll: 0.35 * jitter(t, 4, 50), jaw: 0.75 - 0.6 * b,
    handL: [0.26, 0.85, -0.2], handR: [-0.26, 0.85, -0.2], footL: fl.p, toeL: fl.toe, footR: fr.p, toeR: fr.toe });
}

export const CLIPS = [
  { name: 'lope', fn: lope, duration: 0.5, loop: true, speed: 6.5 },
  { name: 'idle', fn: idle, duration: 3.2, loop: true, speed: 0 },
  { name: 'leap', fn: leap, duration: 1.1, loop: false, speed: 0 },
  { name: 'pin_bite', fn: pin, duration: 1.6, loop: true, speed: 0 },
  { name: 'crawl', fn: crawl, duration: 1.2, loop: true, speed: 1.05 },
  { name: 'biter', fn: biter, duration: 0.56, loop: true, speed: 5 },
];
export function sample(clip, fps = 30) {
  const frames = Math.max(2, Math.round(clip.duration * fps) + 1), out = [];
  for (let f = 0; f < frames; f++) { const p = clip.fn(clip.loop && f === frames - 1 ? 0 : f / (frames - 1)); out.push({ q: p.q, pelvis: p.pelvis }); }
  // Keep quaternion signs continuous, so interpolation takes the short way.
  for (let f = 1; f < frames; f++) out[f].q = out[f].q.map((q, j) => (q.reduce((s, v, k) => s + v * out[f - 1].q[j][k], 0) < 0 ? q.map((v) => -v) : q));
  return { ...clip, frames, poses: out };
}
