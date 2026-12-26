// The player robot: a slim combat android in plate-carrier kit, on the game's own 53-joint skeleton. Hard parts are
// Sculta-Pipe lofts; every part is rigid on one bone and belongs to one of the game's 12 limb ranges.
import fs from 'node:fs';
const { loadSculta } = await import(`${process.env.DZ_MODULES ?? new URL("../../../node_modules/", import.meta.url).pathname}sculta-3d/lib/index.mjs`);

export const REPO = process.env.REPO ?? new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
export const meta = JSON.parse(fs.readFileSync(`${REPO}/client/public/assets/body/clips.json`, 'utf8'));
const engine = await loadSculta();

// ---------- skeleton (glTF space: +X the robot's left, +Y up, +Z front) ----------
const V = { add: (a, b) => a.map((v, i) => v + b[i]), sub: (a, b) => a.map((v, i) => v - b[i]), mul: (a, s) => a.map((v) => v * s), dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm: (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); }, lerp: (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), len: (a) => Math.hypot(...a) };
const qm = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const rot = (q, v) => qm(qm(q, [...v, 0]), [-q[0], -q[1], -q[2], q[3]]).slice(0, 3);
export const J = Object.fromEntries(meta.joints.map((n, i) => [n, i]));
const wq = [], wp = [];
meta.joints.forEach((_, i) => { const p = meta.parents[i]; if (p < 0) { wq[i] = meta.restR[i]; wp[i] = meta.restT[i]; } else { wq[i] = qm(wq[p], meta.restR[i]); wp[i] = V.add(wp[p], rot(wq[p], meta.restT[i])); } });
export const bind = { wq, wp };
export const at = (n) => wp[J[n]];

// ---------- limb ranges, materials ----------
export const LIMBS = ['HEAD', 'TORSO', 'ARM_L', 'ARM_R', 'LEG_L', 'LEG_R', 'PLATE_SH_L', 'PLATE_SH_R', 'PLATE_CHEST', 'PLATE_BACK', 'PLATE_ARM_L', 'PLATE_ARM_R'];
export const MAT = { paint: 0, frame: 1, steel: 2, bare: 3, cloth: 4, rubber: 5, glow: 6, plate: 7, accent: 8, lamp: 9, ink: 10 };

// ---------- shapes, all in a local frame: +z along the part, -y its front ----------
const f = (v) => +v.toFixed(5);
/** Superellipse outline: half width, depth to the front and to the back. p 2 is round, higher is boxier. */
const ring = (w, front, back, n, p = 3.2, dy = 0) => Array.from({ length: n }, (_, i) => { const a = ((i + 0.5) / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); return [f(w * Math.sign(c) * Math.abs(c) ** (2 / p)), f(dy + (s < 0 ? front : back) * Math.sign(s) * Math.abs(s) ** (2 / p))]; });
export let detail = 'near';
const sides = (n) => (detail === 'near' ? n : detail === 'mid' ? Math.max(6, Math.round(n * 0.55)) : Math.max(4, Math.round(n * 0.3)));
/** A shell through stations [z, width, front, back, shift], with chamfered ends. */
export function shell(st, { n = 20, p = 3.2, c = 0.006 } = {}) {
  let list = st.map(([z, w, fr, bk = fr, dy = 0]) => ({ z, w, fr, bk, dy }));
  if (detail === 'far') list = list.length > 2 ? [list[0], list[list.length >> 1], list[list.length - 1]] : list;
  else if (c) { const a = list[0], b = list[list.length - 1], cap = (s, z) => ({ ...s, z, w: s.w - c, fr: s.fr - c, bk: s.bk - c }); list = [cap(a, a.z), { ...a, z: a.z + c }, ...list.slice(1, -1), { ...b, z: b.z - c }, cap(b, b.z)]; }
  return `loft([${list.map((s) => `(${f(s.z)}, [${ring(s.w, s.fr, s.bk, sides(n), p, s.dy).map((q) => `(${q})`).join(',')}])`).join(', ')}])`;
}
const cyl = (r, h, at_ = [0, 0, 0], n = 16, axis = 'z') => `cyl(${f(r)}, ${f(h)}, segs=${sides(n)})${axis === 'x' ? ' | rot(0,90,0)' : axis === 'y' ? ' | rot(90,0,0)' : ''} | move(${at_.map(f)})`;
const box = (s, at_ = [0, 0, 0], r = null) => `box(${s.map(f)})${r ? ` | rot(${r})` : ''} | move(${at_.map(f)})`;
export { cyl, box };

/** Local frames. */
const world = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 0, -1], z: [0, 1, 0] };
const along = (a, b, front = [0, 0, 1]) => { const z = V.norm(V.sub(b, a)); let y = V.mul(V.sub(front, V.mul(z, V.dot(front, z))), -1); y = V.norm(y); return { o: a, x: V.cross(y, z), y, z, len: V.len(V.sub(b, a)) }; };
const toWorld = (fr, p) => [0, 1, 2].map((i) => fr.o[i] + fr.x[i] * p[0] + fr.y[i] * p[1] + fr.z[i] * p[2]);

/** Collect parts, then run Sculta once. */
export function collector() {
  const list = [];
  const add = (name, code, mat, bone, limb, frame = world, when = 'far') => {
    const rank = { near: 2, mid: 1, far: 0 };
    if (rank[detail] >= rank[when]) list.push({ name, code, mat, bone, limb, frame });
  };
  return { list, add };
}

function body({ add }) {
  const W = world, up = (y, z = 0) => [0, -z, y]; // world (y up, z front) in the sculpting frame
  // ----- torso -----
  const chest = `${shell([[1.17, 0.108, 0.078, 0.07], [1.26, 0.13, 0.108, 0.082], [1.36, 0.166, 0.118, 0.096], [1.44, 0.162, 0.094, 0.094], [1.49, 0.085, 0.055, 0.07]], { n: 24 })}`;
  add('chest', detail === 'near' ? `${chest} | cut(${box([0.5, 0.3, 0.006], up(1.25, 0.1))})` : chest, 'frame', 'spine_03', 'TORSO');
  add('sternum', shell([[1.2, 0.045, 0.012], [1.34, 0.062, 0.014], [1.42, 0.05, 0.012]], { n: 10, p: 5 }) + ` | move(0, -0.106, 0)`, 'paint', 'spine_03', 'TORSO', W, 'mid');
  for (const s of [1, -1]) {
    add(`flank${s}`, shell([[1.19, 0.018, 0.055], [1.31, 0.028, 0.07], [1.42, 0.022, 0.06]], { n: 12 }) + ` | move(${0.14 * s}, 0, 0)`, 'paint', 'spine_02', 'TORSO', W, 'mid');
    for (let i = 0; i < 4; i++) add(`vent${s}${i}`, box([0.045, 0.012, 0.008], [0.145 * s, -0.052, 1.22 + i * 0.022]), 'rubber', 'spine_02', 'TORSO', W, 'near');
    add(`trap${s}`, `${cyl(0.012, 0.16, [0.075 * s, 0.03, 1.49], 10, 'x')}`, 'steel', `clavicle_${s > 0 ? 'l' : 'r'}`, 'TORSO', W, 'mid');
    add(`socket${s}`, `${cyl(0.046, 0.04, [0.176 * s, 0.065, 1.441], 20, 'x')}`, 'steel', `clavicle_${s > 0 ? 'l' : 'r'}`, 'TORSO');
    add(`yoke${s}`, shell([[0, 0.026, 0.026], [0.15, 0.036, 0.03]], { n: 10 }), 'frame', `clavicle_${s > 0 ? 'l' : 'r'}`, 'TORSO', along([0.03 * s, 1.455, -0.01], [0.185 * s, 1.441, -0.065]));
  }
  // Waist: a spine column with discs and two pistons, bare between chest and hips.
  add('column', shell([[1.0, 0.045, 0.045], [1.19, 0.05, 0.05]], { n: 14, p: 2 }), 'rubber', 'spine_01', 'TORSO');
  for (let i = 0; i < 4; i++) add(`disc${i}`, shell([[1.04 + i * 0.038, 0.074 - (i === 1 || i === 2 ? 0.008 : 0), 0.056], [1.064 + i * 0.038, 0.07, 0.054]], { n: 18, c: 0.005 }), i % 2 ? 'frame' : 'steel', i < 2 ? 'spine_01' : 'spine_02', 'TORSO', W, i % 2 ? 'mid' : 'far');
  for (const s of [1, -1]) { add(`piston${s}`, cyl(0.011, 0.14, [0.085 * s, 0.015, 1.11], 10), 'steel', 'spine_01', 'TORSO', W, 'mid'); add(`rod${s}`, cyl(0.0065, 0.2, [0.085 * s, 0.015, 1.13], 8), 'bare', 'spine_01', 'TORSO', W, 'near'); }
  add('pelvis', shell([[0.875, 0.05, 0.06], [0.93, 0.112, 0.092], [1.0, 0.128, 0.09], [1.04, 0.098, 0.07]], { n: 22 }), 'frame', 'pelvis', 'TORSO');
  add('codpiece', shell([[0.87, 0.03, 0.012], [0.93, 0.055, 0.018], [0.98, 0.06, 0.012]], { n: 10, p: 5 }) + ' | move(0, -0.092, 0)', 'paint', 'pelvis', 'TORSO', W, 'mid');
  for (const s of [1, -1]) add(`hipjoint${s}`, cyl(0.052, 0.07, [0.1 * s, 0, 0.93], 20, 'x'), 'steel', 'pelvis', 'TORSO');
  // War belt with pouches.
  add('belt', `${shell([[0.978, 0.137, 0.1], [1.022, 0.134, 0.098]], { n: 28 })}${detail === 'far' ? '' : ` | cut(${shell([[0.95, 0.118, 0.083], [1.05, 0.116, 0.081]], { n: 28, c: 0 })})`}`, 'cloth', 'pelvis', 'TORSO');
  add('buckle', box([0.055, 0.016, 0.034], [0, -0.104, 1.0]), 'steel', 'pelvis', 'TORSO', W, 'mid');
  for (const [i, [x, y, w, d, h]] of [[0.085, -0.108, 0.052, 0.034, 0.075], [-0.082, -0.108, 0.052, 0.034, 0.075], [0.152, -0.01, 0.036, 0.07, 0.085], [-0.152, 0.02, 0.036, 0.075, 0.095], [0.06, 0.112, 0.09, 0.045, 0.07]].entries()) {
    add(`pouch${i}`, shell([[0.93, w / 2 - 0.004, d / 2 - 0.003], [0.93 + h, w / 2, d / 2]], { n: 10, p: 6 }) + ` | move(${x}, ${y}, 0)`, 'cloth', 'pelvis', 'TORSO', W, 'far');
    add(`flap${i}`, box([w + 0.007, d + 0.007, 0.024], [x, y, 0.93 + h - 0.008]), 'cloth', 'pelvis', 'TORSO', W, 'near');
  }
  // ----- neck and head -----
  add('neck', shell([[1.47, 0.038, 0.038], [1.58, 0.033, 0.033]], { n: 14, p: 2 }), 'rubber', 'neck_01', 'HEAD');
  for (let i = 0; i < 3; i++) add(`collar${i}`, cyl(0.046 - i * 0.003, 0.009, [0, 0.008, 1.5 + i * 0.022], 18), 'steel', 'neck_01', 'HEAD', W, i ? 'near' : 'mid');
  for (const s of [1, -1]) add(`tendon${s}`, shell([[0, 0.008, 0.008], [0.11, 0.008, 0.008]], { n: 8, p: 2 }), 'steel', 'neck_01', 'HEAD', along([0.055 * s, 1.48, 0.02], [0.05 * s, 1.585, -0.005]), 'mid');
  // Cranium: a smooth helmet-like dome, open at the front where the face bolts on.
  add('cranium', shell([[1.575, 0.052, 0.04, 0.07, 0.006], [1.62, 0.082, 0.064, 0.098, 0.004], [1.685, 0.09, 0.075, 0.108], [1.735, 0.08, 0.072, 0.095], [1.757, 0.064, 0.06, 0.078], [1.77, 0.038, 0.038, 0.048]], { n: 28, p: 2.4 }), 'paint', 'Head', 'HEAD');
  add('jaw', shell([[1.548, 0.036, 0.062, 0.02, -0.02], [1.575, 0.058, 0.08, 0.03, -0.012], [1.605, 0.07, 0.07, 0.03]], { n: 16, p: 3 }), 'frame', 'Head', 'HEAD');
  for (const s of [1, -1]) {
    add(`ear${s}`, cyl(0.034, 0.028, [0.09 * s, 0.002, 1.655], 18, 'x'), 'frame', 'Head', 'HEAD', W, 'mid');
    add(`earcap${s}`, cyl(0.019, 0.012, [0.108 * s, 0.002, 1.655], 14, 'x'), 'steel', 'Head', 'HEAD', W, 'near');
    add(`cheek${s}`, box([0.012, 0.035, 0.05], [0.07 * s, -0.055, 1.605], [0, 0, -18 * s]), 'steel', 'Head', 'HEAD', W, 'near');
  }
  for (const s of [1, -1]) add(`rail${s}`, box([0.012, 0.085, 0.018], [0.09 * s, 0.01, 1.71]), 'frame', 'Head', 'HEAD', W, 'mid');
  add('shroud', box([0.04, 0.02, 0.03], [0, -0.078, 1.738]), 'frame', 'Head', 'HEAD', W, 'mid');
  add('shroudclip', box([0.018, 0.012, 0.014], [0, -0.09, 1.738]), 'steel', 'Head', 'HEAD', W, 'near');
  // Drop holster on the right thigh.
  { const th = along(at('thigh_r'), at('calf_r'));
    add('holster', shell([[0.09, 0.02, 0.03], [0.2, 0.017, 0.026], [0.25, 0.012, 0.018]], { n: 10, p: 5 }) + ' | move(-0.078, -0.01, 0)', 'cloth', 'thigh_r', 'LEG_R', th, 'mid');
    add('grip', box([0.022, 0.03, 0.05], [-0.082, 0.004, 0.072], '18,0,0'.split(',').map(Number)), 'rubber', 'thigh_r', 'LEG_R', th, 'mid');
    add('legstrap', shell([[0.135, 0.075, 0.08], [0.16, 0.073, 0.078]], { n: 20, p: 3, c: 0.002 }), 'cloth', 'thigh_r', 'LEG_R', th, 'mid'); }

  // ----- arms -----
  for (const [s, side, limb] of [[1, 'l', 'ARM_L'], [-1, 'r', 'ARM_R']]) {
    const n = (x) => `${x}_${side}`, U = at(n('upperarm')), L = at(n('lowerarm')), H = at(n('hand'));
    const up_ = along(U, L), lo = along(L, H), L1 = up_.len, L2 = lo.len;
    add(`ball${side}`, `icosphere(0.043, ${detail === 'near' ? 3 : 1})`, 'rubber', n('upperarm'), limb, { ...up_ });
    add(`bicep${side}`, shell([[0.045, 0.036, 0.037], [0.09, 0.044, 0.046], [0.19, 0.036, 0.038], [0.215, 0.028, 0.03]], { n: 18, p: 3 }), 'paint', n('upperarm'), limb, up_);
    add(`humerus${side}`, shell([[0, 0.022, 0.022], [L1, 0.02, 0.02]], { n: 10, p: 2 }), 'steel', n('upperarm'), limb, up_);
    add(`elbow${side}`, cyl(0.031, 0.078, [0, 0, 0], 18, 'x'), 'steel', n('lowerarm'), limb, lo);
    for (const k of [1, -1]) add(`elbowcap${side}${k}`, cyl(0.016, 0.012, [0.043 * k, 0, 0], 12, 'x'), 'bare', n('lowerarm'), limb, lo, 'near');
    add(`forearm${side}`, shell([[0.028, 0.03, 0.03], [0.07, 0.042, 0.044], [0.15, 0.036, 0.038], [0.235, 0.026, 0.028]], { n: 18, p: 3.6 }), 'frame', n('lowerarm'), limb, lo);
    add(`cable${side}`, shell([[0.02, 0.0075, 0.0075], [L2 - 0.02, 0.0075, 0.0075]], { n: 8, p: 2, c: 0 }) + ' | move(0, 0.042, 0)', 'rubber', n('lowerarm'), limb, lo, 'mid');
    add(`wrist${side}`, shell([[L2 - 0.038, 0.022, 0.022], [L2 + 0.004, 0.022, 0.022]], { n: 14, p: 2 }), 'steel', n('lowerarm'), limb, lo);
    // Hand: a palm block and segmented fingers.
    const M = at(n('middle_01')), palm = along(H, M, [0, 1, 0]);
    add(`palm${side}`, shell([[0.005, 0.03, 0.015], [0.06, 0.042, 0.017], [palm.len - 0.008, 0.043, 0.012]], { n: 14, p: 4 }), 'frame', n('hand'), limb, palm);
    add(`knuckleplate${side}`, shell([[0.045, 0.036, 0.007], [palm.len - 0.01, 0.042, 0.006]], { n: 10, p: 5 }) + ' | move(0, -0.018, 0)', 'paint', n('hand'), limb, palm, 'mid');
    for (const fg of ['index', 'middle', 'ring', 'pinky', 'thumb']) {
      const p = [1, 2, 3].map((i) => at(n(`${fg}_0${i}`))); p.push(V.add(p[2], V.mul(V.norm(V.sub(p[2], p[1])), 0.026)));
      const r = fg === 'thumb' ? 0.0125 : fg === 'pinky' ? 0.0088 : 0.0102;
      if (detail === 'far') { if (fg === 'middle') add(`mitt${side}`, shell([[0, 0.036, 0.01], [0.085, 0.028, 0.008]], { n: 10 }), 'rubber', n('middle_01'), limb, along(p[0], p[3], [0, 1, 0])); if (fg === 'thumb') add(`thumb${side}`, shell([[0, 0.012, 0.012], [0.07, 0.008, 0.008]], { n: 8 }), 'rubber', n('thumb_01'), limb, along(p[0], p[2], [0, 1, 0])); continue; }
      for (let i = 0; i < 3; i++) {
        const fr = along(p[i], p[i + 1], [0, 1, 0]), k = 1 - i * 0.12;
        add(`${fg}${i}${side}`, shell([[0.003, r * k, r * k], [fr.len - 0.003, r * k * 0.86, r * k * 0.86]], { n: 8, p: 3, c: 0.0022 }), i === 2 ? 'rubber' : 'frame', n(`${fg}_0${i + 1}`), limb, fr);
        add(`${fg}k${i}${side}`, cyl(r * k * 0.62, r * k * 2.3, [0, 0, 0], 8, 'x'), 'steel', n(`${fg}_0${i + 1}`), limb, fr, 'near');
      }
    }
  }
  // ----- legs -----
  for (const [s, side, limb] of [[1, 'l', 'LEG_L'], [-1, 'r', 'LEG_R']]) {
    const n = (x) => `${x}_${side}`, T = at(n('thigh')), C = at(n('calf')), F = at(n('foot')), B = at(n('ball'));
    const th = along(T, C), sh = along(C, F), L1 = th.len, L2 = sh.len;
    add(`hipball${side}`, `icosphere(0.05, ${detail === 'near' ? 3 : 1})`, 'rubber', n('thigh'), limb, th);
    add(`thigh${side}`, shell([[0.04, 0.052, 0.056], [0.11, 0.07, 0.074], [0.26, 0.056, 0.06], [0.345, 0.04, 0.044]], { n: 22, p: 3 }), 'paint', n('thigh'), limb, th);
    add(`femur${side}`, shell([[0, 0.028, 0.028], [L1, 0.026, 0.026]], { n: 10, p: 2 }), 'steel', n('thigh'), limb, th);
    add(`ham${side}`, cyl(0.011, 0.2, [0, 0.066, 0.22], 10), 'steel', n('thigh'), limb, th, 'mid');
    for (const [i, z] of [0.125, 0.315].entries()) add(`hamclevis${side}${i}`, box([0.028, 0.05, 0.022], [0, i ? 0.048 : 0.058, z]), 'frame', n('thigh'), limb, th, 'mid');
    add(`garter${side}`, shell([[0.165, 0.071, 0.076], [0.195, 0.068, 0.073]], { n: 22, p: 3, c: 0.003 }), 'accent', n('thigh'), limb, th, 'mid');
    add(`knee${side}`, cyl(0.04, 0.098, [0, 0, 0], 20, 'x'), 'steel', n('calf'), limb, sh);
    for (const k of [1, -1]) add(`kneecap${side}${k}`, cyl(0.019, 0.012, [0.054 * k, 0, 0], 12, 'x'), 'bare', n('calf'), limb, sh, 'near');
    add(`patella${side}`, shell([[-0.045, 0.028, 0.012], [0, 0.043, 0.018], [0.05, 0.03, 0.012]], { n: 14, p: 3 }) + ' | move(0, -0.052, 0)', 'plate', n('calf'), limb, sh);
    add(`shin${side}`, shell([[0.045, 0.038, 0.042], [0.12, 0.05, 0.05, 0.062], [0.27, 0.034, 0.036, 0.042], [0.39, 0.026, 0.028]], { n: 20, p: 3.4 }), 'paint', n('calf'), limb, sh);
    add(`tibia${side}`, shell([[0, 0.022, 0.022], [L2, 0.02, 0.02]], { n: 10, p: 2 }), 'steel', n('calf'), limb, sh);
    add(`achilles${side}`, cyl(0.009, 0.2, [0, 0.05, 0.3], 8), 'steel', n('calf'), limb, sh, 'mid');
    for (const [i, z] of [0.205, 0.395].entries()) add(`achclevis${side}${i}`, box([0.024, 0.04, 0.02], [0, i ? 0.035 : 0.038, z]), 'frame', n('calf'), limb, sh, 'mid');
    add(`ankle${side}`, cyl(0.03, 0.082, [F[0], -F[2], F[1]], 14, 'x'), 'steel', n('foot'), limb);
    // Boot: a heel and midfoot on the foot bone, a toe cap on the ball bone.
    const boot = (name, st, mat, bone, when) => add(`${name}${side}`, shell(st.map(([z, w, fr, bk, dy]) => [z, w, fr, bk, dy]), { n: 16, p: 3.6 }), mat, bone, limb, along([F[0], 0, 0], [F[0], 0, 1], [0, 1, 0]), when);
    boot('sole', [[-0.095, 0.042, 0.022, 0.0, 0], [-0.07, 0.052, 0.028, 0.0, 0], [0.11, 0.055, 0.024, 0.0, 0]], 'rubber', n('foot'));
    boot('upper', [[-0.09, 0.038, 0.085, -0.02, 0], [-0.045, 0.048, 0.112, -0.022, 0], [0.03, 0.05, 0.072, -0.022, 0], [0.11, 0.05, 0.05, -0.022, 0]], 'frame', n('foot'));
    add(`toesole${side}`, shell([[0.112, 0.056, 0.026, 0.0], [0.155, 0.054, 0.024, 0.0], [0.17, 0.046, 0.02, 0.0]], { n: 16 }), 'rubber', n('ball'), limb, along([F[0], 0, 0], [F[0], 0, 1], [0, 1, 0]));
    add(`toecap${side}`, shell([[0.112, 0.051, 0.052, -0.022], [0.146, 0.052, 0.048, -0.022], [0.164, 0.044, 0.04, -0.02]], { n: 16 }), 'steel', n('ball'), limb, along([F[0], 0, 0], [F[0], 0, 1], [0, 1, 0]));

    // ----- plates on the arm of this side -----
    const U = at(n('upperarm')), Lw = at(n('lowerarm')), H = at(n('hand'));
    const lo = along(Lw, H), A = limb === 'LEG_L' ? 'L' : 'R';
    // Pauldron: a flat-topped cap, so the number has somewhere to go.
    add(`pauldron${side}`, shell([[-0.045, 0.052, 0.062], [0, 0.068, 0.074], [0.085, 0.064, 0.07], [0.135, 0.044, 0.052]], { n: 18, p: 3.2 }) + ` | cut(${box([0.24, 0.2, 0.34], [0, 0.128, 0.05])})`, 'plate', n('upperarm'), `PLATE_SH_${A}`, along(V.add(U, [-0.02 * s, 0.01, 0]), V.add(Lw, [-0.02 * s, 0.01, 0]), [0, 1, 0]));
    add(`shcap${side}`, shell([[0, 0.05, 0.016], [0.07, 0.042, 0.012]], { n: 12, p: 4 }), 'frame', n('clavicle'), 'TORSO', along([0.1 * s, 1.497, -0.025], [0.175 * s, 1.497, -0.062], [0, 1, 0]), 'mid');
    add(`shedge${side}`, box([0.015, 0.006, 0.09], [0, -0.072, 0.05]), 'accent', n('upperarm'), `PLATE_SH_${A}`, along(V.add(U, [-0.02 * s, 0.012, 0]), V.add(Lw, [-0.02 * s, 0.012, 0]), [0, 1, 0]), 'mid');
    add(`bracer${side}`, shell([[0.06, 0.03, 0.014], [0.11, 0.038, 0.018], [0.22, 0.028, 0.012]], { n: 12, p: 5 }) + ' | move(0, -0.042, 0)', 'plate', n('lowerarm'), `PLATE_ARM_${A}`, along(Lw, H, [0, 1, 0]));
    for (let i = 0; i < 3; i++) add(`rivet${side}${i}`, cyl(0.005, 0.008, [0, -0.061, 0.085 + i * 0.045], 8, 'y'), 'steel', n('lowerarm'), `PLATE_ARM_${A}`, along(Lw, H, [0, 1, 0]), 'near');
  }
  // ----- what shows when a limb is torn off (buried in the joint until then) -----
  for (const [bone, a, b, r] of [['upperarm_l', 'upperarm_l', 'lowerarm_l', 0.026], ['upperarm_r', 'upperarm_r', 'lowerarm_r', 0.026], ['thigh_l', 'thigh_l', 'calf_l', 0.032], ['thigh_r', 'thigh_r', 'calf_r', 0.032], ['neck_01', 'neck_01', 'Head', 0.022]]) {
    const fr = along(at(a), at(b), [0, 0, 1]), z0 = bone.startsWith('thigh') ? 0.02 : bone === 'neck_01' ? 0.012 : 0.008;
    add(`torn${bone}`, `cyl(${r}, 0.016, segs=${sides(12)}) | cut(cyl(${r * 0.55}, 0.05, segs=8)) | move(0, 0, ${z0 + 0.012})`, 'bare', bone, 'TORSO', fr, 'mid');
    add(`core${bone}`, `cone(${r * 0.45}, ${r * 0.12}, 0.034, segs=${sides(7)}) | move(0, 0, ${z0 + 0.028})`, 'steel', bone, 'TORSO', fr, 'mid');
    for (let i = 0; i < 4; i++) add(`wire${bone}${i}`, `cyl(0.0035, ${0.03 + (i % 3) * 0.008}, segs=5) | rot(${(i - 1.5) * 16}, ${(i % 2 ? 1 : -1) * 18}, 0) | move(${f(Math.cos(i * 1.7) * r * 0.6)}, ${f(Math.sin(i * 1.7) * r * 0.6)}, ${z0 + 0.026})`, i % 2 ? 'accent' : 'rubber', bone, 'TORSO', fr, 'near');
  }
  // ----- chest and back plates -----
  add('plate', shell([[1.2, 0.1, 0.018], [1.3, 0.128, 0.022], [1.39, 0.122, 0.02], [1.445, 0.072, 0.016]], { n: 16, p: 6 }) + ' | move(0, -0.13, 0)', 'plate', 'spine_03', 'PLATE_CHEST');
  for (let i = 0; i < 3; i++) add(`mag${i}`, shell([[1.19, 0.026, 0.017], [1.29, 0.028, 0.019]], { n: 10, p: 6 }) + ` | move(${-0.062 + i * 0.062}, -0.163, 0)`, 'cloth', 'spine_03', 'PLATE_CHEST', W, 'far');
  for (let i = 0; i < 3; i++) add(`magtop${i}`, box([0.034, 0.022, 0.024], [-0.062 + i * 0.062, -0.163, 1.298]), 'rubber', 'spine_03', 'PLATE_CHEST', W, 'near');
  add('admin', box([0.13, 0.022, 0.05], [0, -0.156, 1.36]), 'cloth', 'spine_03', 'PLATE_CHEST', W, 'mid');
  add('optic', cyl(0.014, 0.012, [0.085, -0.155, 1.405], 14, 'y'), 'glow', 'spine_03', 'PLATE_CHEST', W, 'mid');
  add('collarplate', shell([[1.455, 0.11, 0.085, 0.075], [1.495, 0.075, 0.05, 0.062]], { n: 20, p: 3 }), 'frame', 'spine_03', 'TORSO');
  for (const s of [1, -1]) for (const [i, [p, q]] of [[[0.068, 1.42, 0.128], [0.064, 1.497, 0.052]], [[0.064, 1.497, 0.056], [0.064, 1.497, -0.066]], [[0.064, 1.497, -0.062], [0.07, 1.44, -0.135]]].entries()) add(`strap${s}${i}`, shell([[0, 0.019, 0.006], [Math.hypot(q[1] - p[1], q[2] - p[2]) + 0.006, 0.019, 0.006]], { n: 8, p: 6, c: 0.0015 }), 'cloth', 'spine_03', 'PLATE_CHEST', along([p[0] * s, p[1], p[2]], [q[0] * s, q[1], q[2]], [0, 1, 0]), i === 1 ? 'mid' : 'far');
  add('backplate', shell([[1.2, 0.098, 0.022], [1.32, 0.122, 0.028], [1.44, 0.11, 0.026], [1.475, 0.07, 0.016]], { n: 16, p: 8 }) + ' | move(0, 0.118, 0)', 'plate', 'spine_03', 'PLATE_BACK');
}

/** Three faces and four kits, the same choices the game's looks already make. */
const FACES = [
  ({ add }) => { // one long slit
    add('mask', shell([[1.588, 0.06, 0.014], [1.64, 0.084, 0.022], [1.71, 0.08, 0.018], [1.735, 0.06, 0.01]], { n: 20, p: 3.5 }) + ' | move(0, -0.074, 0)', 'steel', 'Head', 'HEAD');
    add('slitframe', box([0.136, 0.02, 0.034], [0, -0.092, 1.668]), 'rubber', 'Head', 'HEAD', world, 'mid');
    add('slit', box([0.108, 0.01, 0.011], [0, -0.101, 1.668]), 'glow', 'Head', 'HEAD');
    for (const s of [1, -1]) add(`bolt${s}`, cyl(0.007, 0.012, [0.062 * s, -0.088, 1.625], 8, 'y'), 'bare', 'Head', 'HEAD', world, 'near');
    add('brow', box([0.15, 0.03, 0.018], [0, -0.087, 1.7]), 'paint', 'Head', 'HEAD', world, 'mid');
  },
  ({ add }) => { // three round eyes
    add('mask', shell([[1.588, 0.062, 0.014], [1.65, 0.084, 0.02], [1.72, 0.07, 0.014]], { n: 20, p: 2.6 }) + ' | move(0, -0.074, 0)', 'steel', 'Head', 'HEAD');
    for (const [i, [x, z, r]] of [[-0.035, 1.672, 0.026], [0.037, 1.678, 0.018], [0.028, 1.632, 0.012]].entries()) { add(`rim${i}`, cyl(r * 1.25, 0.03, [x, -0.095, z], 18, 'y'), 'frame', 'Head', 'HEAD', world, 'mid'); add(`eye${i}`, cyl(r * 0.78, 0.008, [x, -0.112, z], 16, 'y'), 'glow', 'Head', 'HEAD'); }
    add('mouth', box([0.055, 0.014, 0.008], [-0.008, -0.092, 1.608]), 'rubber', 'Head', 'HEAD', world, 'near');
  },
  ({ add }) => { // two narrow eyes over a grille
    add('mask', shell([[1.585, 0.056, 0.016], [1.63, 0.078, 0.022], [1.72, 0.076, 0.016]], { n: 20, p: 4 }) + ' | move(0, -0.072, 0)', 'steel', 'Head', 'HEAD');
    for (const s of [1, -1]) { add(`socket${s}`, box([0.052, 0.018, 0.026], [0.033 * s, -0.09, 1.678]), 'rubber', 'Head', 'HEAD', world, 'mid'); add(`eye${s}`, box([0.036, 0.008, 0.009], [0.033 * s, -0.1, 1.678]), 'glow', 'Head', 'HEAD'); }
    for (let i = -2; i <= 2; i++) add(`bar${i}`, box([0.008, 0.016, 0.042], [i * 0.017, -0.094 + Math.abs(i) * 0.003, 1.622]), 'rubber', 'Head', 'HEAD', world, 'mid');
  },
];
const KITS = [
  { limb: 'TORSO', build: ({ add }) => { // radio and whip antennae
    add('radiomount', box([0.05, 0.06, 0.04], [-0.11, 0.11, 1.26]), 'frame', 'spine_03', 'TORSO');
    add('radio', box([0.055, 0.045, 0.1], [-0.13, 0.145, 1.25]), 'cloth', 'spine_03', 'TORSO');
    for (const [i, [x, h]] of [[-0.142, 0.52], [-0.117, 0.34]].entries()) { add(`base${i}`, cyl(0.009, 0.045, [x, 0.145, 1.32], 8), 'rubber', 'spine_03', 'TORSO', world, 'mid'); add(`whip${i}`, `cone(0.0036, 0.0016, ${h}, segs=${sides(6)}, at=(${x}, 0.145, ${1.34 + h / 2}))`, 'frame', 'spine_03', 'TORSO'); add(`tip${i}`, box([0.01, 0.01, 0.022], [x, 0.145, 1.34 + h]), 'accent', 'spine_03', 'TORSO', world, 'mid'); }
  } },
  { limb: 'HEAD', build: ({ add }) => { // goggles pushed up on the brow
    add('band', `${shell([[1.722, 0.086, 0.079, 0.104], [1.744, 0.081, 0.076, 0.099]], { n: 24, p: 2.4, c: 0.002 })}${detail === 'far' ? '' : ` | cut(${shell([[1.7, 0.076, 0.069, 0.094], [1.77, 0.07, 0.066, 0.089]], { n: 24, p: 2.4, c: 0 })})`}`, 'cloth', 'Head', 'HEAD');
    for (const s of [1, -1]) { add(`cup${s}`, box([0.062, 0.03, 0.038], [0.036 * s, -0.09, 1.74], [-18, 0, 0]), 'frame', 'Head', 'HEAD'); add(`lens${s}`, box([0.047, 0.006, 0.024], [0.036 * s, -0.107, 1.745], [-18, 0, 0]), 'accent', 'Head', 'HEAD', world, 'mid'); }
  } },
  { limb: 'TORSO', build: ({ add }) => { // power pack
    add('rack', box([0.12, 0.05, 0.16], [0, 0.135, 1.31]), 'frame', 'spine_03', 'TORSO');
    add('pack', shell([[1.18, 0.09, 0.044], [1.22, 0.11, 0.054], [1.42, 0.105, 0.05], [1.46, 0.08, 0.035]], { n: 16, p: 5 }) + ' | move(0, 0.195, 0)', 'plate', 'spine_03', 'TORSO');
    add('lid', box([0.17, 0.085, 0.022], [0, 0.195, 1.468]), 'frame', 'spine_03', 'TORSO', world, 'mid');
    for (let i = -1; i <= 1; i++) add(`cell${i}`, cyl(0.016, 0.05, [i * 0.045, 0.195, 1.497], 12), 'bare', 'spine_03', 'TORSO', world, 'mid');
    add('mast', `cone(0.006, 0.0025, 0.34, segs=${sides(6)}, at=(0.095, 0.2, 1.64))`, 'steel', 'spine_03', 'TORSO');
    for (const s of [1, -1]) add(`hose${s}`, shell([[0, 0.01, 0.01], [0.15, 0.01, 0.01]], { n: 8, p: 2 }), 'rubber', 'spine_03', 'TORSO', along([0.1 * s, 1.22, -0.17], [0.075 * s, 1.11, -0.06]), 'near');
  } },
  { limb: 'TORSO', build: ({ add }) => { // shoulder lamp
    add('mount', box([0.05, 0.06, 0.03], [0.13, 0.0, 1.515]), 'cloth', 'clavicle_l', 'TORSO');
    add('lamp', cyl(0.031, 0.09, [0.13, -0.012, 1.557], 18, 'y'), 'frame', 'clavicle_l', 'TORSO');
    add('bezel', cyl(0.034, 0.012, [0.13, -0.058, 1.557], 18, 'y'), 'steel', 'clavicle_l', 'TORSO', world, 'mid');
    add('lens', cyl(0.025, 0.008, [0.13, -0.066, 1.557], 16, 'y'), 'lamp', 'clavicle_l', 'TORSO');
  } },
];

// ---------- run Sculta, place, shade ----------
export function solids(list) {
  if (!list.length) return [];
  const s = engine.createSession();
  const obs = s.eval(`units("m")\n${list.map((p, i) => `p${i} = ${p.code}`).join('\n')}\n`, { strict: false });
  if (obs.error || obs.ok === false) throw new Error(JSON.stringify(obs.error ?? obs).slice(0, 900));
  const glb = Buffer.from(s.exportSceneBytes('glb'));
  const n = glb.readUInt32LE(12), json = JSON.parse(glb.subarray(20, 20 + n)), bin = 28 + n;
  const read = (i) => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView], o = bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), k = a.type === 'VEC3' ? 3 : 1, size = a.componentType === 5123 ? 2 : 4, stride = v.byteStride ?? k * size;
    return Array.from({ length: a.count }, (_, e) => Array.from({ length: k }, (_, c) => (a.componentType === 5126 ? glb.readFloatLE(o + e * stride + c * size) : a.componentType === 5123 ? glb.readUInt16LE(o + e * stride) : glb.readUInt32LE(o + e * stride))));
  };
  const out = list.map(() => []);
  for (const node of json.nodes) if (node.mesh !== undefined) {
    const i = +node.name.split('/').pop().slice(1);
    for (const p of json.meshes[node.mesh].primitives) {
      // Sculta stores repeated shapes once and places them with the node's transform.
      const q = node.rotation ?? [0, 0, 0, 1], sc = node.scale ?? [1, 1, 1], t = node.translation ?? [0, 0, 0], M = node.matrix;
      const place = (v) => (M ? [0, 1, 2].map((r) => M[r] * v[0] + M[4 + r] * v[1] + M[8 + r] * v[2] + M[12 + r]) : V.add(rot(q, v.map((c, i) => c * sc[i])), t));
      const pos = read(p.attributes.POSITION).map(place).map(([x, y, z]) => [x, -z, y]), idx = p.indices === undefined ? pos.map((_, k) => k) : read(p.indices).map((e) => e[0]);
      for (let k = 0; k < idx.length; k += 3) out[i].push([pos[idx[k]], pos[idx[k + 1]], pos[idx[k + 2]]].map((q) => toWorld(list[i].frame, q)));
    }
  }
  list.forEach((p, i) => { if (!out[i].length) throw new Error(`Part ${p.name} made nothing`); });
  return out;
}
/** Triangles of one part into vertices: smooth below the crease angle, alpha = material * 16 + edge wear. */
function shade(tris, mat, out) {
  const key = (p) => p.map((v) => Math.round(v * 2e4)).join(), by = new Map(), cos = Math.cos((38 * Math.PI) / 180), faces = [];
  for (const t of tris) {
    const c = V.cross(V.sub(t[1], t[0]), V.sub(t[2], t[0])), l = Math.hypot(...c);
    if (l < 1e-12) continue;
    const longest = Math.max(V.len(V.sub(t[1], t[0])), V.len(V.sub(t[2], t[1])), V.len(V.sub(t[0], t[2]))), thin = l / longest;
    const face = { t, n: c.map((v) => v / l), area: l, edge: thin < 0.0085 && longest > 0.008 && longest < 0.034 ? Math.round(15 * (1 - thin / 0.0085 * 0.5)) : 0 };
    faces.push(face); for (const p of t) { const k = key(p); (by.get(k) ?? by.set(k, []).get(k)).push(face); }
  }
  const seen = new Map();
  for (const face of faces) for (const p of face.t) {
    const s = [0, 0, 0];
    for (const g of by.get(key(p))) if (V.dot(g.n, face.n) > cos) for (let i = 0; i < 3; i++) s[i] += g.n[i] * g.area;
    const n = V.norm(s), id = `${key(p)}|${n.map((v) => Math.round(v * 60))}|${face.edge > 0}`;
    let v = seen.get(id);
    if (v === undefined) { v = out.P.length / 3; seen.set(id, v); out.P.push(...p); out.N.push(...n); out.C.push(0.2, 0.2, 0.2, (MAT[mat] * 16 + face.edge) / 255); }
    out.I.push(v);
  }
}
function meshOf(list, byLimb) {
  const made = solids(list), out = { P: [], N: [], C: [], I: [], J: [] }, ranges = [];
  const order = byLimb ? LIMBS : [null];
  for (const limb of order) {
    const start = out.I.length;
    list.forEach((p, i) => { if (limb && p.limb !== limb) return; const from = out.P.length / 3; shade(made[i], p.mat, out); for (let v = from; v < out.P.length / 3; v++) out.J.push(J[p.bone]); });
    ranges.push([start, out.I.length - start]);
  }
  const n = out.P.length / 3;
  return { positions: Float32Array.from(out.P), normals: Float32Array.from(out.N), colors: Float32Array.from(out.C), joints: Uint16Array.from({ length: n * 4 }, (_, i) => (i % 4 ? 0 : out.J[i >> 2])), weights: Float32Array.from({ length: n * 4 }, (_, i) => (i % 4 ? 0 : 1)), indices: Uint32Array.from(out.I), ranges };
}
/** All meshes of one level of detail: the body with its 12 limb ranges, then each face and kit on its own. */
export function build(level) {
  detail = level;
  const run = (fn, byLimb) => { const c = collector(); fn(c); return meshOf(c.list, byLimb); };
  return [
    { name: 'body', limb: null, mesh: run(body, true) },
    ...FACES.map((fn, i) => ({ name: `face${i}`, limb: 'HEAD', mesh: run(fn) })),
    ...KITS.map((k, i) => ({ name: `kit${i}`, limb: k.limb, mesh: run(k.build) })),
  ];
}
/** Parts whose geometry sits far from the bone they ride: for finding misplaced pieces. */
export function stray() {
  detail = 'near';
  const out = [];
  for (const fn of [body, ...FACES, ...KITS.map((k) => k.build)]) {
    const c = collector(); fn(c); const made = solids(c.list);
    c.list.forEach((p, i) => { const pts = made[i].flat(), mid = [0, 1, 2].map((a) => (Math.min(...pts.map((q) => q[a])) + Math.max(...pts.map((q) => q[a]))) / 2), d = Math.hypot(...V.sub(mid, at(p.bone))); if (d > 0.3) out.push([p.name, p.bone, mid.map((v) => v.toFixed(2)).join(' ')]); });
  }
  return out;
}
