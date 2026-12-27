// The fused ones: the three stages, the Howler and the Tailgater. Metres, +Y up, +Z forward.
import { V, Q, J, at } from './rig.mjs';
import { cone, egg, ball } from './sdf.mjs';
import { posed } from './anim.mjs';
import { Creature } from './abom-kit.mjs';

const TAU = Math.PI * 2, FY = at('foot_l')[1];
const sm = (t) => t * t * (3 - 2 * t), clamp = (t) => Math.min(1, Math.max(0, t));
/** Rise, hold, strike: 0..1 anticipation then a fast blow and a slow recovery. */
const blow = (t) => ({ up: t < 0.45 ? sm(t / 0.45) : t < 0.55 ? 1 - (t - 0.45) / 0.1 : 0, hit: t < 0.45 ? 0 : t < 0.55 ? sm((t - 0.45) / 0.1) : t < 0.7 ? 1 : 1 - sm((t - 0.7) / 0.3) });
const twitch = (t, n, seed) => { const i = Math.floor(t * n) % n, s = Math.sin((i + seed) * 91.7) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; };
const step = (rest, u, stride, lift) => { u = ((u % 1) + 1) % 1; const st = 0.6; if (u < st) return V.add(rest, [0, 0, stride * (0.5 - u / st)]); const v = (u - st) / (1 - st); return V.add(rest, [0, Math.sin(v * Math.PI) * lift, stride * (-0.5 + sm(v))]); };
const turnY = (a) => Q.axis([0, 1, 0], a), turnX = (a) => Q.axis([1, 0, 0], a), turnZ = (a) => Q.axis([0, 0, 1], a);
/** Turn a body so its spine points along `up` and its chest towards `front`. */
export function orient(up, front) {
  const y = V.norm(up), z = V.norm(V.sub(front, V.mul(y, V.dot(front, y)))), x = V.cross(y, z);
  const m = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]], tr = m[0] + m[4] + m[8];
  if (tr > 0) { const s = 0.5 / Math.sqrt(tr + 1); return [(m[7] - m[5]) * s, (m[2] - m[6]) * s, (m[3] - m[1]) * s, 0.25 / s]; }
  if (m[0] > m[4] && m[0] > m[8]) { const s = 2 * Math.sqrt(1 + m[0] - m[4] - m[8]); return [0.25 * s, (m[1] + m[3]) / s, (m[2] + m[6]) / s, (m[7] - m[5]) / s]; }
  if (m[4] > m[8]) { const s = 2 * Math.sqrt(1 + m[4] - m[0] - m[8]); return [(m[1] + m[3]) / s, 0.25 * s, (m[5] + m[7]) / s, (m[2] - m[6]) / s]; }
  const s = 2 * Math.sqrt(1 + m[8] - m[0] - m[4]); return [(m[2] + m[6]) / s, (m[5] + m[7]) / s, 0.25 * s, (m[3] - m[1]) / s];
}
/** A posed human whose limb goals are given in creature space. */
const contort = (o) => (L) => posed({ ...o, ...Object.fromEntries(['handL', 'handR', 'footL', 'footR'].filter((k) => o[k]).map((k) => [k, L(o[k])])) });

// ---------------- stage 1: two fused, one riding ----------------
export function yoke() {
  const c = new Creature();
  c.bone('core', 'root', [0, 0.95, 0]);
  const A = c.human('a', { at: [0, 0.86, 0], s: 1.08, parent: 'core', seed: 2, lite: false, pose: contort({ pelvis: 0.4, lean: 0.85, neck: -0.35, head: -0.8, headRoll: 0.3, jaw: 0.6,
    handL: [0.5, 0.45, 0.55], handR: [-0.46, 0.56, 0.42], clawL: 0.3, clawR: 0.5, footL: [0.24, FY, 0.22], footR: [-0.24, FY, -0.2], kneeL: [0.4, 0, 1], kneeR: [-0.4, 0, 1] }) });
  const back = A.place(A.solved.wp[3]);
  c.human('b', { at: V.add(back, [0.02, 0.2, -0.17]), s: 1.02, parent: 'a.spine_02', seed: 9, lite: false, pose: contort({ pelvis: 0.35, lean: 0.55, side: 0.14, neck: -0.2, head: -0.35, headRoll: -0.5, jaw: 0.75,
    handL: [0.55, 1.5, 0.78], handR: [-0.58, 1.86, 0.55], elbowL: [1, 0.3, -0.3], elbowR: [-1, 0.5, -0.3], clawL: 0.15, clawR: 0.1,
    footL: [-0.02, 0.82, 0.34], footR: [0.06, 0.72, 0.3], kneeL: [1, 0, 0.6], kneeR: [-1, 0, 0.6], toeL: 0.8, toeR: 0.8 }) });
  const mid = A.place(A.solved.wp[4]);
  c.lump(V.add(mid, [0, 0.07, -0.11]), [0.15, 0.2, 0.11], 'a.spine_03', { k: 0.07, lump: 0.014 });
  c.lump(V.add(back, [0.03, 0.03, -0.1]), [0.12, 0.13, 0.1], 'a.spine_02', { k: 0.06 });
  c.sinew(V.add(mid, [0.1, 0.16, -0.14]), V.add(back, [0.14, -0.06, -0.14]), 0.05, 0.022, 'a.spine_02');
  c.sinew(V.add(mid, [-0.12, 0.18, -0.12]), V.add(back, [-0.13, -0.1, -0.08]), 0.08, 0.016, 'a.spine_02');
  c.sac(V.add(mid, [-0.13, 0.1, -0.27]), 0.115, 'a.spine_03', 'fusion knot');
  return { key: 'yoke', creature: c, voxel: 0.0068, budget: [40000, 11000, 3000],
    clips: [
      { name: 'move', duration: 0.8, fn(t, r) {
        const feet = ['a.foot_l', 'a.foot_r'].map((n) => r.pos(n));
        r.move('core', [0.05 * Math.sin(t * TAU), 0.06 * Math.cos(t * TAU * 2) - 0.03, 0]).e('core', 0.07 * Math.sin(t * TAU * 2), 0.09 * Math.sin(t * TAU), 0.07 * Math.sin(t * TAU));
        r.reach('a.thigh_l', 'a.calf_l', 'a.foot_l', step(feet[0], t, 0.62, 0.22)).reach('a.thigh_r', 'a.calf_r', 'a.foot_r', step(feet[1], t + 0.5, 0.62, 0.22));
        for (const [s, o] of [['l', 0], ['r', 0.5]]) { r.e(`a.upperarm_${s}`, -0.45 * Math.sin((t + o) * TAU), 0, 0); r.e(`b.upperarm_${s}`, 0.5 * Math.sin((t + o + 0.25) * TAU), 0, 0).e(`b.lowerarm_${s}`, -0.35 * Math.max(0, Math.sin((t + o) * TAU)), 0, 0); }
        r.e('b.spine_02', 0.12 * Math.sin(t * TAU * 2 + 1), 0.15 * Math.sin(t * TAU), 0).e('a.Head', 0.1, 0.3 * twitch(t, 5, 1), 0.3 * twitch(t, 4, 2)).e('b.Head', 0.2 * twitch(t, 4, 5), 0.4 * twitch(t, 5, 6), 0.3 * twitch(t, 3, 7));
      } },
      { name: 'attack', duration: 1.5, fn(t, r) {
        const { up, hit } = blow(t), feet = ['a.foot_l', 'a.foot_r'].map((n) => r.pos(n));
        r.move('core', [0, -0.07 * hit + 0.04 * up, 0.22 * hit - 0.12 * up]).e('core', 0.3 * hit - 0.2 * up, 0, 0).e('a.spine_02', 0.25 * hit - 0.2 * up, 0, 0).e('b.spine_01', 0.5 * hit - 0.45 * up, 0, 0);
        for (const s of ['l', 'r']) { r.e(`a.upperarm_${s}`, 0.5 * up - 0.9 * hit, 0, 0); }
        for (const [s, x] of [['l', 0.28], ['r', -0.28]]) { const h = r.pos(`b.hand_${s}`); r.reach(`b.upperarm_${s}`, `b.lowerarm_${s}`, `b.hand_${s}`, V.lerp(V.lerp(h, [x * 2.4, 2.25, 0.05], up), [x, 0.85, 1.25], hit)); }
        r.e('a.jaw', 0.3 * up, 0, 0).e('b.jaw', 0.35 * up - 0.5 * hit, 0, 0).e('b.Head', -0.4 * up + 0.3 * hit, 0, 0);
        r.reach('a.thigh_l', 'a.calf_l', 'a.foot_l', feet[0]).reach('a.thigh_r', 'a.calf_r', 'a.foot_r', feet[1]);
      } },
    ] };
}

// ---------------- stage 2: a low wide walker with a ribcage mouth ----------------
export function trawler() {
  const c = new Creature();
  c.bone('core', 'root', [0, 0.92, 0]); c.bone('maw', 'core', [0, 0.95, 0.36]); c.bone('maw_top', 'maw', [0, 1.08, 0.4]); c.bone('maw_bot', 'maw', [0, 0.76, 0.4]);
  const legs = [];
  for (const [tag, sx, sz, seed] of [['fl', 1, 1, 3], ['fr', -1, 1, 4], ['bl', 1, -1, 5], ['br', -1, -1, 6]]) {
    const where = [0.2 * sx, 0.95, 0.24 * sz - 0.05], dir = V.norm([0.82 * sx, -0.1, 0.62 * sz]);
    const hand = (k) => [sx * (1.02 + 0.2 * k), 0.06, sz * (0.92 - 0.3 * k) - 0.05];
    const [left, right] = sx * sz > 0 ? [hand(sx > 0 ? 1 : 0), hand(sx > 0 ? 0 : 1)] : [hand(sx > 0 ? 0 : 1), hand(sx > 0 ? 1 : 0)];
    c.human(tag, { at: where, turn: orient(dir, [0, -1, 0.2 * sz]), s: 1.3, parent: 'core', seed, drop: ['LEG_L', 'LEG_R'], lite: false,
      pose: contort({ neck: -0.5, head: -0.7, headRoll: 0.5 * sx, jaw: 0.6, handL: left, handR: right, elbowL: [1, 0, -1], elbowR: [-1, 0, -1], clawL: 0.15, clawR: 0.15 }) });
    c.lump([0.26 * sx, 0.93, 0.27 * sz - 0.05], [0.19, 0.16, 0.19], 'core', { k: 0.1 });
    legs.push({ tag, phase: sx * sz > 0 ? 0 : 0.5, sx, sz });
  }
  // Two more, half swallowed, still moving on top.
  c.human('top', { at: [0.07, 1.0, -0.14], turn: Q.mul(turnY(0.4), turnX(-0.15)), s: 1.05, parent: 'core', seed: 11, drop: ['LEG_L', 'LEG_R'], lite: false, pose: contort({ lean: -0.2, side: 0.25, head: -0.1, headRoll: -0.6, jaw: 0.8, handL: [0.66, 1.55, 0.06], handR: [-0.3, 1.86, -0.3], clawL: 0.1, clawR: 0.3 }) });
  c.human('rear', { at: [-0.12, 0.98, -0.3], turn: orient([-0.2, 0.55, -0.85], [0, 0.9, 0.5]), s: 0.95, parent: 'core', seed: 13, drop: ['LEG_L', 'LEG_R'], lite: false, pose: contort({ head: 0.3, headRoll: 0.4, jaw: 0.5, handL: [0.35, 0.9, -1.0], handR: [-0.62, 1.4, -0.7] }) });
  c.lump([0, 0.93, -0.04], [0.33, 0.25, 0.43], 'core', { k: 0.12, lump: 0.022 });
  c.lump([0.05, 1.1, -0.2], [0.2, 0.16, 0.24], 'core', { k: 0.1, lump: 0.02 });
  // The mouth: a split chest, ribs for teeth.
  c.flesh(egg([0, 0.91, 0.45], [0.17, 0.11, 0.24], { sub: true }), 'maw', { k: 0.03, lump: 0 });
  c.lump([0, 0.91, 0.27], [0.14, 0.1, 0.07], 'maw', { k: 0.02, lump: 0.006, kind: 'throat' });
  for (const [bone, up] of [['maw_top', 1], ['maw_bot', -1]]) {
    c.lump([0, 0.91 + 0.165 * up, 0.34], [0.22, 0.08, 0.15], bone, { k: 0.05 });
    for (let i = -3; i <= 3; i++) {
      const x = i * 0.062, root = [x, 0.91 + 0.15 * up, 0.38 - Math.abs(i) * 0.012], mid = [x * 1.12, 0.91 + 0.14 * up, 0.6 - Math.abs(i) * 0.022], tip = [x * 0.9, 0.91 + (0.0 + (i & 1) * 0.035) * up, 0.66 - Math.abs(i) * 0.03];
      c.tube(root, mid, 0.027, 0.019, bone, { k: 0.015, kind: 'bone' }); c.tube(mid, tip, 0.019, 0.003, bone, { k: 0.006, kind: 'bone' });
    }
  }
  for (const s of [1, -1]) { c.sinew([0.13 * s, 1.05, 0.44], [0.15 * s, 0.77, 0.42], 0.02, 0.009, 'maw'); c.sinew([0.45 * s, 0.9, 0.35], [0.3 * s, 0.9, -0.45], 0.14, 0.022, 'core'); }
  c.sac([0, 0.91, 0.335], 0.062, 'maw', 'throat');
  for (const [s, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) c.sac([0.42 * s, 1.03, 0.4 * z - 0.05], 0.066, `${z > 0 ? 'f' : 'b'}${s > 0 ? 'l' : 'r'}.spine_03`, 'leg shoulder');
  const planted = (r) => legs.map((l) => ({ ...l, hands: ['l', 'r'].map((s) => r.pos(`${l.tag}.hand_${s}`)) }));
  const stand = (r, feet, fn) => feet.forEach((l) => ['l', 'r'].forEach((s, k) => r.reach(`${l.tag}.upperarm_${s}`, `${l.tag}.lowerarm_${s}`, `${l.tag}.hand_${s}`, fn(l, l.hands[k], k))));
  return { key: 'trawler', creature: c, voxel: 0.0085, budget: [56000, 15000, 4200],
    clips: [
      { name: 'move', duration: 0.9, fn(t, r) {
        const feet = planted(r);
        r.move('core', [0.03 * Math.sin(t * TAU), 0.05 * Math.cos(t * TAU * 2), 0]).e('core', 0.05 * Math.sin(t * TAU * 2), 0.07 * Math.sin(t * TAU), 0.08 * Math.sin(t * TAU));
        stand(r, feet, (l, h, k) => step(h, t + l.phase + k * 0.09, 0.62, 0.26));
        r.e('maw_top', -0.12 - 0.1 * Math.sin(t * TAU * 2), 0, 0).e('maw_bot', 0.12 + 0.1 * Math.sin(t * TAU * 2), 0, 0);
        r.e('top.spine_02', 0.2 * Math.sin(t * TAU), 0.3 * Math.sin(t * TAU + 1), 0).e('top.upperarm_l', 0.4 * Math.sin(t * TAU * 2), 0, 0).e('top.upperarm_r', 0, 0, 0.4 * Math.sin(t * TAU));
        ['fl', 'fr', 'bl', 'br', 'top', 'rear'].forEach((n, i) => r.e(`${n}.Head`, 0.25 * twitch(t, 4, i), 0.4 * twitch(t, 5, i + 9), 0.3 * twitch(t, 3, i + 20)));
      } },
      { name: 'attack', duration: 1.7, fn(t, r) {
        const { up, hit } = blow(t), feet = planted(r);
        r.move('core', [0, -0.22 * up + 0.06 * hit, -0.2 * up + 0.5 * hit]).e('core', -0.3 * up + 0.12 * hit, 0, 0);
        r.e('maw_top', -0.7 * up - 0.45 * clamp(hit * 2) * (t < 0.56 ? 1 : 0), 0, 0).e('maw_bot', 0.6 * up + 0.4 * (t > 0.45 && t < 0.56 ? 1 : 0), 0, 0);
        stand(r, feet, (l, h) => (l.sz > 0 ? V.add(h, [-0.2 * l.sx * hit, 0.75 * Math.sin(clamp((t - 0.3) / 0.35) * Math.PI), 0.5 * hit]) : h));
        r.e('top.upperarm_l', -1.0 * hit, 0, 0).e('top.upperarm_r', -1.2 * hit, 0, 0).e('top.jaw', 0.3 * up, 0, 0);
      } },
    ] };
}

// ---------------- stage 3: the colossus ----------------
export function landslide() {
  const c = new Creature();
  c.bone('core', 'root', [0, 1.75, 0]); c.bone('chest', 'core', [0, 2.15, 0.05]); c.bone('armR0', 'chest', [-0.38, 2.36, -0.02]); c.bone('armR', 'armR0', [-0.56, 2.42, 0]); c.bone('head', 'chest', [0.1, 2.62, 0.12]);
  const legs = [];
  for (const [tag, s, z, seed] of [['legL', 1, 0.16, 21], ['legR', -1, -0.16, 22]]) {
    const hip = [0.24 * s, 1.66, -0.02], knee = [0.5 * s, 1.0, 0.16 + z * 0.5], ankle = [0.54 * s, 0.14, z];
    c.bone(`${tag}.hip`, 'core', hip);
    // One body upside down makes the shin: its arms are the toes, its head hits the ground.
    c.human(tag, { at: [knee[0], knee[1] + 0.02, knee[2]], turn: orient(V.sub(ankle, knee), [0.15 * s, 0, 1]), s: 1.32, parent: `${tag}.hip`, seed, lite: false, bulk: 0.012,
      pose: contort({ lean: -0.1, head: -0.9, jaw: 0.7, headRoll: 0.4 * s, handL: [ankle[0] + 0.36, 0.05, ankle[2] + (s > 0 ? 0.34 : -0.2)], handR: [ankle[0] - 0.36, 0.05, ankle[2] + (s > 0 ? -0.2 : 0.34)], elbowL: [1, -1, 0], elbowR: [-1, -1, 0], clawL: 0.1, clawR: 0.1,
        footL: [hip[0] + 0.2, hip[1] + 0.25, hip[2] - 0.22], footR: [hip[0] - 0.2, hip[1] + 0.3, hip[2] + 0.2], kneeL: [1, 0, -0.4], kneeR: [-1, 0, -0.4] }) });
    c.tube(hip, V.lerp(hip, knee, 0.6), 0.2, 0.16, `${tag}.hip`, { k: 0.11, lump: 0.024 });
    c.tube(V.lerp(hip, knee, 0.55), knee, 0.17, 0.15, `${tag}.hip`, { k: 0.09, lump: 0.02 });
    c.tube(knee, V.lerp(knee, ankle, 0.6), 0.14, 0.12, `${tag}.spine_02`, { k: 0.08 });
    c.lump([ankle[0], 0.13, ankle[2]], [0.19, 0.12, 0.2], `${tag}.spine_03`, { k: 0.09 });
    c.bone(`${tag}.foot`, `${tag}.pelvis`, ankle);
    c.sac([knee[0] + 0.12 * s, knee[1] + 0.02, knee[2] + 0.18], 0.105, `${tag}.pelvis`, 'knee knot');
    legs.push(tag);
  }
  c.lump([0, 1.68, -0.03], [0.34, 0.22, 0.26], 'core', { k: 0.13, lump: 0.025 });
  c.tube([0, 1.68, -0.04], [0, 2.1, -0.02], 0.24, 0.3, 'core', { k: 0.14, lump: 0.025 });
  c.lump([-0.04, 2.24, -0.02], [0.48, 0.34, 0.33], 'chest', { k: 0.14, lump: 0.03 });
  c.lump([-0.3, 2.43, -0.08], [0.28, 0.23, 0.25], 'chest', { k: 0.12, lump: 0.028 });
  // Bodies caught in the trunk, clawing to get out.
  c.human('chestA', { at: [0.3, 1.82, 0.2], turn: orient([-0.55, 0.8, 0.1], [0.2, 0, 1]), s: 1.1, parent: 'chest', seed: 23, drop: ['LEG_L', 'LEG_R'], lite: false, pose: contort({ lean: -0.5, head: -0.5, headRoll: 0.7, jaw: 0.9, handL: [0.72, 1.7, 0.66], handR: [0.14, 1.66, 0.72], clawL: 0.1, clawR: 0.5 }) });
  c.human('backA', { at: [0.05, 1.95, -0.22], turn: orient([0.35, 0.9, -0.3], [0, 0.2, -1]), s: 1.15, parent: 'chest', seed: 24, lite: false, pose: contort({ lean: -0.4, head: -0.4, jaw: 0.6, handL: [-0.45, 2.75, -0.55], handR: [0.7, 2.2, -0.6], footL: [-0.3, 1.45, -0.42], footR: [0.35, 1.4, -0.4], kneeL: [-1, 0, -1], kneeR: [1, 0, -1] }) });
  c.human('crown', { at: [0.1, 2.34, 0.04], turn: orient([0.12, 0.85, 0.5], [0, -0.3, 1]), s: 1.12, parent: 'head', seed: 25, drop: ['LEG_L', 'LEG_R', 'ARM_R'], lite: false, pose: contort({ lean: 0.25, neck: -0.35, head: -0.55, headRoll: -0.25, jaw: 1.0, handL: [0.75, 2.45, 0.5], clawL: 0.2 }) });
  // The great arm: one body hung from the shoulder, a second hung from its chest, whose arms are the fingers.
  const sh = [-0.68, 2.44, 0.02], el = [-1.4, 1.98, 0.2], wr = [-1.56, 1.52, 0.96];
  c.human('armA', { at: sh, turn: orient(V.sub(el, sh), [0.3, 0, 1]), s: 1.4, parent: 'armR', seed: 26, lite: false, bulk: 0.024, pose: contort({ head: 0.5, headRoll: 0.8, jaw: 0.6, handL: [-0.86, 1.9, 0.62], handR: [-1.76, 1.82, 0.34], footL: [-0.3, 2.3, -0.3], footR: [-0.52, 2.12, 0.36], clawL: 0.3, clawR: 0.2 }) });
  c.tube(sh, el, 0.23, 0.18, 'armA.spine_02', { k: 0.1, lump: 0.022 });
  c.human('armB', { at: el, turn: orient(V.sub(wr, el), [0.2, 0.2, 1]), s: 1.5, parent: 'armA.spine_03', seed: 27, lite: false, bulk: 0.03,
    pose: contort({ head: -1.0, jaw: 1.0, neck: -0.3, handL: [-1.14, 0.92, 1.56], handR: [-2.02, 0.98, 1.34], elbowL: [1, 0, 0], elbowR: [-1, 0, 0], clawL: 0.35, clawR: 0.35, footL: [-1.2, 2.34, -0.02], footR: [-1.72, 2.24, 0.34], kneeL: [0, 0, -1], kneeR: [-1, 0, 0] }) });
  c.tube(el, wr, 0.2, 0.24, 'armB.spine_02', { k: 0.1, lump: 0.022 });
  c.lump([-1.58, 1.44, 1.02], [0.3, 0.26, 0.28], 'armB.spine_03', { k: 0.09, lump: 0.02 });
  // The other side: a small grasping cluster.
  c.human('armL', { at: [0.4, 2.3, 0.02], turn: orient([0.85, -0.25, 0.45], [0, -0.6, 0.8]), s: 0.95, parent: 'chest', seed: 28, drop: ['LEG_L', 'LEG_R'], lite: false, pose: contort({ head: -0.3, headRoll: -0.6, jaw: 0.7, handL: [1.25, 1.8, 0.66], handR: [0.95, 1.5, 0.55], clawL: 0.15, clawR: 0.25 }) });
  c.lump([0.4, 2.25, 0], [0.22, 0.2, 0.2], 'chest', { k: 0.11 });
  // Chest wound: ribs like bars over the heart.
  c.flesh(egg([-0.14, 2.14, 0.36], [0.19, 0.22, 0.2], { sub: true }), 'chest', { k: 0.04, lump: 0 });
  c.lump([-0.14, 2.14, 0.17], [0.17, 0.2, 0.07], 'chest', { k: 0.03, lump: 0.008, kind: 'throat' });
  for (let i = 0; i < 4; i++) { const y = 2.27 - i * 0.085; c.tube([-0.36, y + 0.02, 0.24], [-0.18, y - 0.01, 0.4], 0.02, 0.017, 'chest', { k: 0.012, kind: 'bone' }); c.tube([-0.18, y - 0.01, 0.4], [0.05, y - 0.03 + (i % 2) * 0.02, 0.29], 0.017, i % 2 ? 0.004 : 0.014, 'chest', { k: 0.01, kind: 'bone' }); }
  c.sinew([-0.4, 2.4, 0.2], [0.28, 2.34, 0.22], 0.1, 0.024, 'chest'); c.sinew([-0.62, 2.2, 0.15], [-0.25, 1.7, 0.22], 0.1, 0.022, 'chest'); c.sinew([0.5, 2.1, 0.1], [0.3, 1.6, 0.14], 0.1, 0.018, 'chest');
  c.sac([-0.14, 2.13, 0.29], 0.12, 'chest', 'heart');
  c.lump([-0.5, 2.4, 0], [0.26, 0.22, 0.24], 'armR0', { k: 0.14, lump: 0.02, soft: 0.14 });
  const all = ['chestA', 'backA', 'crown', 'armA', 'armB', 'armL', 'legL', 'legR'];
  const heads = (r, t, k = 1) => all.forEach((n, i) => { if (r.sk.id[`${n}.Head`] !== undefined && !/leg/.test(n)) r.e(`${n}.Head`, k * 0.25 * twitch(t, 6, i), k * 0.45 * twitch(t, 7, i + 9), k * 0.3 * twitch(t, 5, i + 20)); });
  const feet = (r) => legs.map((n) => r.pos(`${n}.foot`));
  const plant = (r, goals) => legs.forEach((n, i) => r.reach(`${n}.hip`, `${n}.pelvis`, `${n}.foot`, goals[i]));
  return { key: 'landslide', creature: c, voxel: 0.0105, budget: [80000, 22000, 6000],
    clips: [
      { name: 'move', duration: 2.2, fn(t, r) {
        const f = feet(r), thud = Math.abs(Math.sin(t * TAU)) ** 0.4;
        r.move('core', [0.09 * Math.sin(t * TAU), 0.09 * thud - 0.11, 0]).e('core', 0.06 + 0.04 * Math.sin(t * TAU * 2), 0.1 * Math.sin(t * TAU), 0.06 * Math.sin(t * TAU));
        r.e('chest', 0.05 * Math.sin(t * TAU * 2 + 0.6), -0.14 * Math.sin(t * TAU), 0.03 * Math.sin(t * TAU));
        plant(r, [step(f[0], t, 0.8, 0.34), step(f[1], t + 0.5, 0.8, 0.34)]);
        r.e('armR', 0.32 * Math.sin(t * TAU + 0.5), 0, 0.06 * Math.sin(t * TAU)).e('armB.spine_01', 0.18 * Math.sin(t * TAU), 0, 0);
        r.e('armL.upperarm_l', 0.4 * Math.sin(t * TAU * 2), 0, 0).e('chestA.upperarm_l', 0.3 * Math.sin(t * TAU * 3), 0.2, 0).e('backA.upperarm_r', 0, 0, 0.35 * Math.sin(t * TAU * 2));
        heads(r, t);
      } },
      { name: 'attack', duration: 2.6, fn(t, r) {
        const { up, hit } = blow(t), f = feet(r);
        r.move('core', [0, -0.26 * hit + 0.04 * up, 0.18 * hit - 0.08 * up]).e('core', 0.3 * hit - 0.1 * up, 0.25 * up - 0.3 * hit, 0);
        r.e('chest', 0.3 * hit - 0.18 * up, 0.3 * up - 0.3 * hit, 0.1 * up);
        r.e('armR0', -0.6 * up - 0.3 * hit, 0, -0.1 * up).e('armR', -0.85 * up - 0.4 * hit, 0, -0.14 * up).e('armB.spine_01', -0.6 * up + 0.15 * hit, 0, 0);
        for (const s of ['l', 'r']) r.e(`armB.upperarm_${s}`, -0.4 * up + 0.35 * hit, 0, (s === 'l' ? 0.3 : -0.3) * up);
        r.e('crown.jaw', 0.4 * up, 0, 0).e('crown.spine_02', -0.3 * up + 0.2 * hit, 0, 0);
        plant(r, f); heads(r, t, up);
      } },
    ] };
}

// ---------------- the howler: five heads round one swollen throat (its motion is posed in the game: client/src/dead-rig.ts) ----------------
/** Only a head and its neck, the skull's base at `where`, the face towards `front`. */
function skull(c, tag, where, up, front, s, seed, parent, o = {}) {
  const turn = orient(up, front), low = V.mul(V.sub(at('Head'), at('pelvis')), s);
  return c.human(tag, { at: V.sub(where, Q.rot(turn, low)), turn, s, seed, parent, lite: false, drop: ['TORSO', 'ARM_L', 'ARM_R', 'LEG_L', 'LEG_R'], keep: ['neck_01', 'Head', 'jaw'], pose: contort({ jaw: 0.85, ...o }) });
}
export function howler() {
  const c = new Creature();
  c.bone('core', 'root', [0, 0.95, 0]);
  // One walks, bent back under the weight; a second hangs on its back and holds the bag with both arms.
  const A = c.human('a', { at: [0, 0.9, -0.05], s: 1.1, parent: 'core', seed: 31, lite: false, drop: ['HEAD'], pose: contort({ pelvis: -0.12, lean: -0.1, handL: [0.66, 0.86, -0.02], handR: [-0.6, 0.98, 0.16], elbowL: [1, 0.3, -0.8], elbowR: [-1, 0.3, -0.8], clawL: 0.1, clawR: 0.25,
    footL: [0.24, FY, 0.2], footR: [-0.25, FY, -0.16], kneeL: [0.5, 0, 1], kneeR: [-0.5, 0, 1] }) });
  const chest = A.place(A.solved.wp[J.spine_03]), T = [0, chest[1] + 0.2, chest[2] + 0.27];
  c.bone('ruff', 'a.spine_03', [0, T[1] + 0.12, T[2] - 0.12]); c.bone('crop', 'a.spine_03', T);
  c.human('b', { at: V.add(chest, [-0.03, -0.22, -0.2]), turn: orient([0.05, 1, 0.12], [0, 0, 1]), s: 1.04, parent: 'a.spine_02', seed: 34, lite: false, drop: ['LEG_L', 'LEG_R', 'HEAD'], pose: contort({ lean: 0.2, handL: V.add(T, [0.33, -0.2, 0.12]), handR: V.add(T, [-0.33, -0.1, 0.16]), elbowL: [1, -0.2, 0.2], elbowR: [-1, -0.2, 0.2], clawL: 0.35, clawR: 0.35 }) });
  // The throat: a bag of skin from collar bone to jaws, with folds under it.
  c.lump(T, [0.31, 0.3, 0.28], 'crop', { k: 0.09, lump: 0.016, soft: 0.07 });
  c.lump(V.add(T, [0.13, -0.17, 0.05]), [0.19, 0.17, 0.18], 'crop', { k: 0.05, lump: 0.014 }); c.lump(V.add(T, [-0.14, -0.13, 0.07]), [0.18, 0.18, 0.18], 'crop', { k: 0.05, lump: 0.014 });
  c.lump(V.add(T, [0, 0.17, -0.12]), [0.3, 0.18, 0.2], 'ruff', { k: 0.1, lump: 0.014, soft: 0.08 });
  for (const s of [1, -1]) { c.tube(V.add(chest, [0.2 * s, 0.06, 0]), V.add(T, [0.25 * s, 0.18, -0.1]), 0.075, 0.06, 'a.spine_03', { k: 0.08 }); }
  for (let i = -2; i <= 2; i++) c.tube(V.add(T, [i * 0.075, -0.31, 0.12 - Math.abs(i) * 0.02]), V.add(T, [i * 0.13, 0.1, 0.285 - Math.abs(i) * 0.055]), 0.012, 0.017, 'crop', { k: 0.02, lump: 0.003, kind: 'gore' });
  const faces = [
    ['h1', [0.03, 0.4, -0.02], [0, 0.95, -0.35], [0.05, 0.42, 1], 1.32, 35, 0.2], ['h2', [0.3, 0.3, 0.0], [0.5, 0.9, -0.2], [0.6, 0.25, 0.85], 1.16, 36, -0.3], ['h3', [-0.29, 0.33, -0.02], [-0.45, 0.95, -0.25], [-0.62, 0.36, 0.8], 1.22, 37, 0.25],
    ['h4', [0.4, 0.05, 0.05], [0.95, 0.5, 0], [0.62, -0.05, 0.85], 1.05, 38, 0.3], ['h5', [-0.4, 0.08, 0.02], [-0.95, 0.6, 0], [-0.75, 0.05, 0.75], 1.08, 39, -0.35],
  ];
  // Bigger heads than a runner's: they have to be told apart at 30 m.
  for (const [tag, where, up, front, size, seed, roll] of faces) {
    const d = V.mul(where, 1.14), s = size * 1.24, p = V.add(T, d), n = V.norm(d), root = V.add(T, V.mul(n, 0.2));
    skull(c, tag, p, up, front, s, seed, 'ruff', { headRoll: roll });
    c.tube(root, V.sub(p, V.mul(n, 0.02)), 0.085, 0.058 * s, `${tag}.neck_01`, { k: 0.06, lump: 0.01 });
    for (const k of [1, -1]) c.sinew(V.add(root, [0.07 * k, -0.02, 0.05]), V.add(p, [0.05 * k, 0.02, 0.04]), 0.015, 0.012, `${tag}.neck_01`);
  }
  c.sinew(V.add(T, [0.3, 0.12, 0.08]), V.add(T, [-0.02, 0.3, 0.14]), 0.05, 0.013, 'ruff'); c.sinew(V.add(T, [-0.3, 0.14, 0.08]), V.add(T, [0.04, 0.3, 0.14]), 0.06, 0.012, 'ruff');
  c.sac(V.add(T, [0, -0.02, 0.2]), 0.19, 'crop', 'throat');
  return { key: 'howler', creature: c, voxel: 0.0072, budget: [40000, 9000, 3000], clips: [] };
}

// ---------------- the tailgater: three runners in one long low animal, all of it hands ----------------
export function tailgater() {
  const c = new Creature();
  c.bone('core', 'root', [0, 0.62, -0.1]); c.bone('fore', 'core', [0, 0.64, 0.0]); c.bone('hind', 'core', [0, 0.62, -0.2]);
  // The front one gives the arms it runs on, the rear one the legs, both face down and head to foot.
  c.human('b', { at: [0, 0.62, -0.62], turn: orient([0, 0.04, 1], [0, -1, 0.04]), s: 1.16, parent: 'hind', seed: 42, lite: false, drop: ['HEAD', 'ARM_L', 'ARM_R'], pose: contort({ lean: -0.1, footL: [0.36, 0.13, -0.5], footR: [-0.33, 0.13, -1.02], kneeL: [0.8, 0.9, -0.2], kneeR: [-0.8, 0.9, -0.2] }) });
  c.human('a', { at: [0, 0.6, -0.08], turn: orient([0, 0.13, 1], [0, -1, 0.13]), s: 1.24, parent: 'fore', seed: 41, lite: false, drop: ['LEG_L', 'LEG_R'], pose: contort({ lean: -0.12, neck: -0.55, head: -0.75, headRoll: 0.25, jaw: 0.95, handL: [0.42, 0.07, 0.78], handR: [-0.38, 0.07, 1.12], elbowL: [1, 0, -1], elbowR: [-1, 0, -1], clawL: 0.12, clawR: 0.12 }) });
  // The third lies along the back with its arms out in front: those are what it takes hold with.
  c.human('c', { at: [0.05, 0.75, -0.3], turn: orient([-0.06, 0.32, 1], [0, -0.95, 0.4]), s: 1.08, parent: 'fore', seed: 43, lite: false, drop: ['LEG_L', 'LEG_R'], pose: contort({ lean: -0.25, neck: -0.45, head: -0.7, headRoll: -0.6, jaw: 0.7, handL: [0.5, 0.74, 0.86], handR: [-0.46, 0.9, 0.72], elbowL: [1, 0.2, -0.7], elbowR: [-1, 0.2, -0.7], clawL: 0.3, clawR: 0.2 }) });
  c.lump([0, 0.62, -0.16], [0.16, 0.13, 0.24], 'core', { k: 0.1, lump: 0.016, soft: 0.1 });
  c.lump([0.03, 0.74, -0.34], [0.12, 0.1, 0.2], 'core', { k: 0.08, lump: 0.014, soft: 0.08 });
  for (const s of [1, -1]) {
    // Haunches and shoulders heavier than any one body has, for something this fast.
    c.lump([0.13 * s, 0.63, -0.62], [0.1, 0.13, 0.17], 'hind', { k: 0.07, lump: 0.012 }); c.lump([0.19 * s, 0.66, 0.42], [0.11, 0.11, 0.14], 'fore', { k: 0.07, lump: 0.012 });
    c.sinew([0.12 * s, 0.6, 0.3], [0.13 * s, 0.6, -0.5], 0.07, 0.02, 'core'); c.sinew([0.1 * s, 0.78, 0.18], [0.12 * s, 0.7, -0.6], -0.02, 0.014, 'core');
  }
  // Broken spines laid back along it.
  for (const [y, z, l] of [[0.84, 0.12, 0.13], [0.85, -0.04, 0.17], [0.74, -0.52, 0.19], [0.72, -0.66, 0.15], [0.7, -0.78, 0.11]]) c.tube([0.012, y - 0.05, z], [0.0, y + l * 0.55, z - l * 0.95], 0.022, 0.004, z > -0.3 ? 'fore' : 'hind', { k: 0.014, kind: 'bone' });
  c.sac([0.02, 0.86, -0.3], 0.115, 'core', 'back knot');
  return { key: 'tailgater', creature: c, voxel: 0.0068, budget: [40000, 9000, 3000], clips: [] };
}
