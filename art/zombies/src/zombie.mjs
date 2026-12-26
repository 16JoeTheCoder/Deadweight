// The base runner: an emaciated militia corpse. Anatomy is primitives bound to bones, so it can be rebuilt in any pose (abominations reuse it).
import { V, Q, J, at, bind } from './rig.mjs';
import { cone, ball, egg, noise, fbm } from './sdf.mjs';

export const PARTS = ['HEAD', 'TORSO', 'ARM_L', 'ARM_R', 'LEG_L', 'LEG_R'];

/** Every primitive of one body in the bind pose. `lite` drops the fine detail (for abomination bodies). */
export function body({ lite = false, seed = 0 } = {}) {
  const out = [];
  const add = (p, bone, part, extra = {}) => { out.push(Object.assign(p, { bone: J[bone], part, k: 0.022 }, extra)); return p; };
  const A = (n, x = 0, y = 0, z = 0) => V.add(at(n), [x, y, z]);
  const seg = (a, b, r1, r2, bone, part, ex) => add(cone(a, b, r1, r2), bone, part, ex);

  // Spine, ribcage, pelvis: narrow waist, deep chest, sunken belly.
  seg(A('pelvis', 0, -0.01, -0.02), A('spine_01', 0, 0, -0.035), 0.085, 0.062, 'pelvis', 'TORSO', { k: 0.05 });
  seg(A('spine_01', 0, 0, -0.035), A('spine_02', 0, 0, -0.04), 0.062, 0.07, 'spine_01', 'TORSO', { k: 0.05 });
  add(egg(A('spine_02', 0, 0.075, -0.005), [0.128, 0.15, 0.1]), 'spine_02', 'TORSO', { k: 0.05 });
  add(egg(A('spine_03', 0, 0.06, -0.02), [0.15, 0.13, 0.095]), 'spine_03', 'TORSO', { k: 0.05 });
  add(egg(A('spine_01', 0, -0.005, 0.085), [0.085, 0.095, 0.055]), 'spine_01', 'TORSO', { sub: true, k: 0.05 });
  for (const s of [1, -1]) {
    add(egg(A('pelvis', 0.075 * s, 0.035, -0.005), [0.048, 0.04, 0.062]), 'pelvis', 'TORSO', { k: 0.03 });
    add(egg(A('pelvis', 0.05 * s, -0.045, -0.055), [0.055, 0.065, 0.055]), 'pelvis', 'TORSO', { k: 0.035 });
    // Shoulder blades jut; collar bones stand proud.
    add(egg(A('spine_03', 0.075 * s, 0.075, -0.09), [0.05, 0.085, 0.022], ), 'spine_03', 'TORSO', { k: 0.018 });
    const c = s > 0 ? 'clavicle_l' : 'clavicle_r', u = s > 0 ? 'upperarm_l' : 'upperarm_r';
    seg(V.add(A('spine_03'), [0.02 * s, 0.135, 0.07]), A(u, -0.02 * s, 0.022, 0.028), 0.014, 0.017, c, 'TORSO', { k: 0.014 });
    seg(A('neck_01', 0.02 * s, -0.01, -0.02), A(u, -0.015 * s, 0.01, -0.02), 0.036, 0.042, c, 'TORSO', { k: 0.045 });
    if (!lite) for (let i = 0; i < 6; i++) {
      // Ribs, sweeping down and round to the front.
      const y = at('spine_03')[1] + 0.055 - i * 0.043, w = 0.142 - Math.abs(i - 2) * 0.009, bone = i < 2 ? 'spine_03' : i < 5 ? 'spine_02' : 'spine_01';
      const pts = [[0.03, y + 0.02, -0.108], [w * 0.82, y + 0.012, -0.066], [w, y - 0.012, 0.0], [w * 0.74, y - 0.035, 0.066], [0.028, y - 0.04, 0.092 - i * 0.004]].map((p) => [p[0] * s, p[1], p[2]]);
      for (let k = 0; k < 4; k++) seg(pts[k], pts[k + 1], 0.0095, 0.0095, bone, 'TORSO', { k: 0.012 });
    }
  }
  if (!lite) for (let i = 0; i < 13; i++) {
    const t = i / 12, p = V.lerp(at('pelvis'), at('neck_01'), t), back = -0.078 - Math.sin(t * Math.PI) * 0.035;
    add(ball([0, p[1] + 0.02, back], 0.0155 + (i % 2) * 0.002), t < 0.2 ? 'pelvis' : t < 0.4 ? 'spine_01' : t < 0.65 ? 'spine_02' : t < 0.95 ? 'spine_03' : 'neck_01', 'TORSO', { k: 0.014, spine: true });
  }
  add(cone(A('spine_03', 0, 0.05, 0.092), A('spine_02', 0, 0, 0.105), 0.012, 0.009), 'spine_02', 'TORSO', { k: 0.02 });

  // Neck and head.
  seg(A('neck_01', 0, -0.03, -0.005), A('Head', 0, 0.015, 0), 0.047, 0.04, 'neck_01', 'HEAD', { k: 0.03 });
  for (const s of [1, -1]) seg(A('Head', 0.05 * s, 0.01, 0), A('neck_01', 0.016 * s, -0.035, 0.045), 0.012, 0.016, 'neck_01', 'HEAD', { k: 0.014 });
  const H = (x, y, z) => A('Head', x, y, z);
  const head = (p, ex) => add(p, 'Head', 'HEAD', ex), jaw = (p, ex) => add(p, 'jaw', 'HEAD', { soft: 0.006, ...ex });
  head(egg(H(0, 0.108, 0.002), [0.078, 0.09, 0.096]), { k: 0.02 });
  head(egg(H(0, 0.06, 0.042), [0.055, 0.05, 0.05]), { k: 0.025 });
  for (const s of [1, -1]) {
    head(cone(H(0.008 * s, 0.108, 0.09), H(0.058 * s, 0.114, 0.062), 0.015, 0.012), { k: 0.012 }); // heavy brow
    head(egg(H(0.052 * s, 0.062, 0.062), [0.022, 0.016, 0.022]), { k: 0.014 }); // cheekbone
    head(egg(H(0.032 * s, 0.086, 0.098), [0.0215, 0.0185, 0.026]), { sub: true, k: 0.008 }); // socket
    head(egg(H(0.056 * s, 0.035, 0.064), [0.02, 0.024, 0.03]), { sub: true, k: 0.018 }); // hollow cheek
    head(egg(H(0.079 * s, 0.085, -0.008), [0.009, 0.022, 0.016]), { k: 0.006 }); // ear
    head(egg(H(0.072 * s, 0.11, 0.035), [0.016, 0.03, 0.03]), { sub: true, k: 0.015 }); // temple
  }
  head(cone(H(0, 0.095, 0.098), H(0, 0.064, 0.108), 0.007, 0.011), { k: 0.01 });
  head(egg(H(0, 0.056, 0.114), [0.005, 0.012, 0.008]), { sub: true, k: 0.004 }); // nose eaten away
  head(egg(H(0, 0.022, 0.09), [0.037, 0.026, 0.05]), { sub: true, k: 0.008 }); // mouth cavity
  if (!lite) for (let i = -4; i < 4; i++) { const g = (k) => H(Math.sin(k * 0.22) * 0.029, 0.046, 0.056 + Math.cos(k * 0.22) * 0.038); head(cone(g(i), g(i + 1), 0.0068, 0.0068), { k: 0.005 }); }
  // Unhinged jaw, hanging low and a little crooked.
  const chin = H(0.008, -0.032, 0.078);
  for (const s of [1, -1]) { jaw(cone(H(0.055 * s, 0.045, 0.012), H(0.046 * s, -0.004, 0.028), 0.012, 0.011), { k: 0.012 }); jaw(cone(H(0.046 * s, -0.004, 0.028), chin, 0.011, 0.012), { k: 0.012 }); }
  jaw(egg(V.add(chin, [-0.004, 0.004, -0.016]), [0.024, 0.009, 0.026]), { k: 0.012 });
  jaw(egg(H(0, -0.012, 0.05), [0.026, 0.006, 0.038]), { k: 0.01, tongue: true });

  // Arms: stringy, with knobbly elbows, long hands.
  for (const [s, side, AP] of [[1, 'l', 'ARM_L'], [-1, 'r', 'ARM_R']]) {
    const n = (x) => `${x}_${side}`, U = at(n('upperarm')), L = at(n('lowerarm')), Hn = at(n('hand'));
    add(ball(V.add(U, [0.012 * s, 0, 0]), 0.047), n('upperarm'), AP, { k: 0.035 });
    seg(U, L, 0.036, 0.024, n('upperarm'), AP);
    seg(V.lerp(U, L, 0.15), V.lerp(U, L, 0.75), 0.034, 0.024, n('upperarm'), AP);
    add(ball(V.add(L, [0, 0, -0.012]), 0.028), n('lowerarm'), AP, { k: 0.014 });
    seg(L, V.lerp(L, Hn, 0.45), 0.031, 0.026, n('lowerarm'), AP);
    seg(V.lerp(L, Hn, 0.3), Hn, 0.024, 0.0165, n('lowerarm'), AP);
    seg(Hn, at(n('middle_01')), 0.02, 0.018, n('hand'), AP);
    for (const f of ['index', 'middle', 'ring', 'pinky', 'thumb']) {
      const p1 = at(n(`${f}_01`)), p2 = at(n(`${f}_02`)), p3 = at(n(`${f}_03`)), tip = V.add(p3, V.mul(V.norm(V.sub(p3, p2)), 0.036));
      seg(Hn, p1, 0.011, 0.0105, n('hand'), AP, { k: 0.012 });
      for (const [a, b, r1, r2, bn] of [[p1, p2, 0.0108, 0.0092, `${f}_01`], [p2, p3, 0.0095, 0.008, `${f}_02`], [p3, tip, 0.0082, 0.0032, `${f}_03`]]) seg(a, b, r1, r2, lite ? n('hand') : n(bn), AP, { k: 0.004, soft: 0.006, finger: true });
    }
  }
  // Legs: thin thighs, big knees, long feet.
  for (const [s, side, LP] of [[1, 'l', 'LEG_L'], [-1, 'r', 'LEG_R']]) {
    const n = (x) => `${x}_${side}`, T = at(n('thigh')), C = at(n('calf')), F = at(n('foot')), B = at(n('ball'));
    seg(V.add(T, [0, 0.02, 0]), C, 0.066, 0.036, n('thigh'), LP, { k: 0.03 });
    seg(V.lerp(T, C, 0.1), V.lerp(T, C, 0.6), 0.064, 0.044, n('thigh'), LP, { k: 0.03 });
    add(ball(V.add(C, [0, -0.005, 0.014]), 0.043), n('calf'), LP, { k: 0.018 });
    seg(C, F, 0.037, 0.024, n('calf'), LP);
    seg(V.add(C, [0, -0.05, -0.022]), V.lerp(C, F, 0.55), 0.042, 0.02, n('calf'), LP, { k: 0.025 });
    seg(V.add(F, [0, -0.015, -0.03]), V.add(B, [0, 0.005, 0]), 0.033, 0.034, n('foot'), LP);
    seg(F, V.add(F, [0, -0.035, -0.02]), 0.028, 0.035, n('foot'), LP);
    for (let i = -2; i <= 2; i++) seg(V.add(B, [i * 0.016 * s, 0, 0]), V.add(B, [i * 0.02 * s, -0.008, 0.058 - Math.abs(i + 1) * 0.007]), 0.0115, 0.007, n('ball'), LP, { k: 0.006 });
  }
  return out;
}

/** Stump planes. Positive = beyond the cut (belongs to the limb). Jagged, so stumps look torn. */
const jag = (x, y, z) => (noise(x * 46, y * 46, z * 46) - 0.5) * 0.03;
const planes = {
  HEAD: (x, y, z) => y - (at('neck_01')[1] + 0.035 - (z) * 0.15),
  ARM_L: (x, y) => Math.min(x - (at('upperarm_l')[0] + 0.045), y - (at('spine_02')[1])),
  ARM_R: (x, y) => Math.min(-x - (at('upperarm_l')[0] + 0.045), y - (at('spine_02')[1])),
  LEG_L: (x, y) => Math.min(x - 0.004, (at('thigh_l')[1] - 0.085 + (0.09 - x) * 0.9) - y),
  LEG_R: (x, y) => Math.min(-x - 0.004, (at('thigh_l')[1] - 0.085 + (0.09 + x) * 0.9) - y),
};
/** Region of a part, as a clip field (negative inside). Torso overlaps its stumps a little so bent joints never gape. */
export function region(part) {
  if (part !== 'TORSO') return (x, y, z) => -(planes[part](x, y, z) + jag(x, y, z));
  const all = Object.values(planes);
  return (x, y, z) => { let m = -1e9; for (const f of all) m = Math.max(m, f(x, y, z)); return m + jag(x, y, z) - 0.014; };
}
/** Where the bone runs through each cut, for colouring the stump. */
export function stumpAxis(part, neighbour) {
  const n = { HEAD: ['neck_01', 'Head'], ARM_L: ['upperarm_l', 'lowerarm_l'], ARM_R: ['upperarm_r', 'lowerarm_r'], LEG_L: ['thigh_l', 'calf_l'], LEG_R: ['thigh_r', 'calf_r'] }[part === 'TORSO' ? neighbour : part];
  return [at(n[0]), at(n[1])];
}
export const planeOf = planes;

// ---------------- colour ----------------
const lin = (hex) => [16, 8, 0].map((s) => Math.pow(((hex >> s) & 255) / 255, 2.2));
const SKIN = lin(0x9a8d76), PALE = lin(0xb3ab98), ROT = lin(0x5b6248), BRUISE = lin(0x54404c), VEIN = lin(0x45485a), GRIME = lin(0x5a4a36), BLOOD = lin(0x4a0c0a), GORE = lin(0x7a1a14), BONE = lin(0xcfc3a2), FAT = lin(0xb08a4a), DARK = lin(0x1c0c0a);
export const PAL = { SKIN, PALE, ROT, BRUISE, VEIN, GRIME, BLOOD, GORE, BONE, FAT, DARK, lin };
const mix = (a, b, t) => V.lerp(a, b, Math.min(1, Math.max(0, t)));
const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export { mix, step };

/** Dead skin at a bind-space point. */
export function skin(p, seed = 0) {
  const q = [p[0] + seed * 3.1, p[1] + seed * 1.7, p[2] + seed * 2.3];
  let c = mix(SKIN, PALE, step(0.45, 0.65, fbm(q, 9)));
  c = mix(c, ROT, step(0.54, 0.68, fbm([q[0] + 9, q[1], q[2]], 6)) * 0.85);
  c = mix(c, BRUISE, step(0.56, 0.7, fbm([q[0], q[1] + 7, q[2]], 7.5)));
  const v = Math.abs(noise(q[0] * 26 + fbm(q, 14) * 3, q[1] * 14, q[2] * 26 + fbm(q, 17) * 3) - 0.5);
  c = mix(c, VEIN, (1 - step(0.012, 0.045, v)) * step(0.42, 0.6, fbm([q[0], q[1], q[2] + 5], 5)) * 0.75);
  c = mix(c, GRIME, step(0.5, 0.75, fbm([q[0] + 2, q[1] + 3, q[2]], 17)) * 0.55);
  // Open wounds with a dark rim.
  const w = fbm([q[0] + 31, q[1] + 17, q[2] + 5], 11);
  c = mix(c, BLOOD, step(0.665, 0.7, w)); c = mix(c, GORE, step(0.715, 0.74, w)); c = mix(c, DARK, step(0.77, 0.8, w));
  return c;
}
/** Skin plus the things tied to anatomy: bloody mouth and hands, dark sockets and mouth. */
export function paint(p, seed = 0) {
  let c = skin(p, seed);
  const H = at('Head'), d = (o, r) => Math.hypot((p[0] - o[0]) / r[0], (p[1] - o[1]) / r[1], (p[2] - o[2]) / r[2]);
  const n = fbm(p, 40);
  c = mix(c, BLOOD, (1 - step(0.7, 1.15, d(V.add(H, [0.005, -0.005, 0.085]), [0.055, 0.07, 0.06]) + n - 0.5)));
  c = mix(c, BLOOD, step(0.6, 0.75, fbm([p[0] * 2.4, p[1] * 0.35, p[2] * 2.4], 16)) * step(H[1] - 0.45, H[1] - 0.1, p[1]) * (p[2] > 0.03 && Math.abs(p[0]) < 0.11 && p[1] < H[1] + 0.02 ? 1 : 0));
  c = mix(c, DARK, 1 - step(0.7, 1.05, d(V.add(H, [0, 0.02, 0.07]), [0.033, 0.022, 0.042])));
  c = mix(c, lin(0x3a1512), (1 - step(0.75, 1.2, d(V.add(H, [0, 0.044, 0.092]), [0.042, 0.016, 0.026]))));
  for (const s of [1, -1]) {
    c = mix(c, DARK, (1 - step(0.8, 1.35, d(V.add(H, [0.032 * s, 0.086, 0.085]), [0.024, 0.02, 0.028]))) * 0.92);
    const hand = at(s > 0 ? 'middle_01_l' : 'middle_01_r');
    c = mix(c, BLOOD, (1 - step(0.09, 0.2, Math.hypot(...V.sub(p, hand)) + (n - 0.5) * 0.14)) * 0.92);
  }
  return c;
}
/** A torn face of meat: bone and marrow in the middle, muscle, a fat rim under the skin. */
export function stump(p, a, b) {
  const ab = V.norm(V.sub(b, a)), ap = V.sub(p, a), r = V.len(V.sub(ap, V.mul(ab, V.dot(ap, ab))));
  const n = noise(p[0] * 190, p[1] * 190, p[2] * 190);
  if (r < 0.008) return DARK;
  if (r < 0.02) return mix(BONE, FAT, n * 0.4);
  if (n > 0.8) return FAT;
  return mix(BLOOD, GORE, noise(p[0] * 70, p[1] * 70, p[2] * 70) * 1.3 - 0.1);
}
