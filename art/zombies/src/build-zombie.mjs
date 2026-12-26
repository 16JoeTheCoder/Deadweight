import fs from 'node:fs';
import { V, Q, J, at, bind, joints, parents, restT, restR } from './rig.mjs';
import { ball, noise, fbm } from './sdf.mjs';
import { body, PARTS, region, stumpAxis, planeOf, paint, stump, PAL, mix, step } from './zombie.mjs';
import { surface, rigid, rags, merge, simplify, compact } from './build-body.mjs';
import { parts as sc } from './sculta.mjs';
import { CLIPS, sample } from './anim.mjs';
import { writeGlb } from './glb.mjs';

const OUT = new URL('../assets', import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });
const prims = body();
const H = at('Head'), hv = (x, y, z) => V.add(H, [x, y, z]);

/** Place a Sculta shape (grown along +Z) with its root at `p`, pointing along `dir`. */
const place = (tris, p, dir, len, long = 2.4) => { const q = Q.between([0, 0, 1], dir), s = len / long; return tris.map((t) => t.map((v) => V.add(p, Q.rot(q, V.mul(v, s))))); };
const enamel = (root) => (p) => mix(PAL.lin(0x6a4a28), PAL.lin(0xc9bd97), step(0.001, 0.008, V.len(V.sub(p, root))));

function details() {
  const out = { HEAD: [], TORSO: [], ARM_L: [], ARM_R: [], LEG_L: [], LEG_R: [] };
  const tooth = (bone, p, dir, len) => out.HEAD.push(rigid(place(sc.tooth, p, dir, len).map((t) => t.map((v) => { const d = V.sub(v, p), n = V.norm(dir), a = V.mul(n, V.dot(d, n)); return V.add(p, V.add(a, V.mul(V.sub(d, a), 1.35))); })), J[bone], enamel(p)));
  for (let i = -5; i <= 5; i++) {
    if (i === 0) continue;
    const a = (i - Math.sign(i) * 0.5) * 0.25, long = Math.abs(i) === 3 ? 1.55 : 1, wob = noise(i * 3.1, 1, 2) - 0.5;
    tooth('Head', hv(Math.sin(a) * 0.029, 0.041, 0.058 + Math.cos(a) * 0.039), [wob * 0.3, -1, 0.12], (0.014 + wob * 0.006) * long);
    if (i !== 2) tooth('jaw', hv(Math.sin(a) * 0.028 + 0.004, -0.028, 0.05 + Math.cos(a) * 0.035), [-wob * 0.3, 1, 0.08], (0.012 - wob * 0.005) * long);
  }
  // Milky eyes deep in the sockets.
  for (const s of [1, -1]) out.HEAD.push(surface([ball(hv(0.031 * s, 0.085, 0.069), 0.0112, { bone: J.Head })], 0.0022, (p) => (p[2] > H[2] + 0.0785 && Math.hypot(p[0] - H[0] - 0.029 * s, p[1] - H[1] - 0.085) < 0.0038 ? PAL.DARK : mix(PAL.lin(0xb9b49c), PAL.BLOOD, step(0.55, 0.75, fbm(p, 190)))), 160));
  for (const [s, side, AP] of [[1, 'l', 'ARM_L'], [-1, 'r', 'ARM_R']]) {
    for (const f of ['index', 'middle', 'ring', 'pinky', 'thumb']) {
      const p2 = at(`${f}_02_${side}`), p3 = at(`${f}_03_${side}`), d = V.norm(V.sub(p3, p2)), tip = V.add(p3, V.mul(d, 0.032));
      out[AP].push(rigid(place(sc.claw, tip, V.norm(V.add(d, [0, -0.25, 0])), f === 'thumb' ? 0.028 : 0.04, 2.37), J[`${f}_03_${side}`], () => PAL.lin(0x1a1510)));
    }
    // A forearm bone broken out through the skin.
    if (s < 0) { const p = V.add(V.lerp(at(`lowerarm_${side}`), at(`hand_${side}`), 0.32), [0, 0.02, -0.006]); out[AP].push(rigid(place(sc.spur, p, V.norm([s * 0.55, 0.75, -0.35]), 0.022, 2.2), J[`lowerarm_${side}`], (q) => mix(PAL.BLOOD, PAL.BONE, step(0.008, 0.03, V.len(V.sub(q, p)))))); }
  }
  for (const [s, side, LP] of [[1, 'l', 'LEG_L'], [-1, 'r', 'LEG_R']]) for (let i = -2; i <= 2; i++) {
    const p = V.add(at(`ball_${side}`), [i * 0.02 * s, -0.008, 0.058 - Math.abs(i + 1) * 0.007]);
    out[LP].push(rigid(place(sc.claw, p, [0.05 * i * s, -0.3, 1], 0.022, 2.37), J[`ball_${side}`], () => PAL.lin(0x1d1712)));
  }
  // Inside each joint: a bone end and torn strands. Hidden in a whole body, bare once the limb is off.
  for (const [bone, next, r] of [['upperarm_l', 'lowerarm_l', 0.014], ['upperarm_r', 'lowerarm_r', 0.014], ['thigh_l', 'calf_l', 0.022], ['thigh_r', 'calf_r', 0.022], ['neck_01', 'Head', 0.014]]) {
    const A = at(bone), d = V.norm(V.sub(at(next), A)), from = bone === 'neck_01' ? 0.02 : bone.startsWith('thigh') ? 0.11 : 0.05, root = V.add(A, V.mul(d, from));
    out.TORSO.push(rigid(place(sc.spur, V.add(root, V.mul(d, 0.02)), d, r * 2.2, 2.2), J[bone], (q) => mix(PAL.BLOOD, PAL.BONE, step(0.004, 0.028, V.len(V.sub(q, root))))));
    for (let i = 0; i < 4; i++) { const side = V.norm(V.cross(d, [Math.cos(i * 1.7), 0.3, Math.sin(i * 1.7)])), p = V.add(root, V.mul(side, r * 1.1)); out.TORSO.push(rigid(place(sc.tooth, p, V.norm(V.add(d, V.mul(side, 0.2))), 0.045 + 0.02 * (i % 2)), J[bone], () => PAL.lin(i % 2 ? 0x5a1210 : 0x8a241c))); }
  }
  // Broken ribs standing out of the left flank.
  for (let i = 0; i < 2; i++) { const p = V.add(at('spine_02'), [0.118 + i * 0.008, 0.01 - i * 0.047, 0.03]); out.TORSO.push(rigid(place(sc.spur, p, V.norm([0.75, -0.1, 0.65]), 0.02, 2.2), J.spine_02, (q) => mix(PAL.BLOOD, PAL.BONE, step(0.006, 0.024, V.len(V.sub(q, p)))))); }
  return out;
}

const cloth = (base, seed) => (p) => {
  const f = fbm([p[0] + seed, p[1], p[2]], 13);
  let c = mix(base, PAL.lin(0x2b2418), step(0.45, 0.7, f) * 0.8);
  c = mix(c, PAL.BLOOD, step(0.6, 0.72, fbm([p[0], p[1] + seed, p[2]], 7)) * 0.9);
  c = mix(c, PAL.lin(0x17100a), step(0.66, 0.71, fbm([p[0] * 1.3, p[1], p[2] * 1.3], 15)) * 0.85);
  return V.mul(c, 0.85 + 0.3 * noise(p[0] * 420, p[1] * 420, p[2] * 420));
};
const bare = (p) => (p[1] > at('thigh_l')[1] - 0.1 && p[1] < at('thigh_l')[1] - 0.02 && Math.abs(p[0]) > 0.04) ;
const trousers = cloth(PAL.lin(0x6d6144), 3), shirt = cloth(PAL.lin(0x4f5236), 11), belt = cloth(PAL.lin(0x2e2115), 5);
const waist = at('pelvis')[1], knee = at('calf_l')[1];
function dress(part, m, budget) {
  const out = [], hole = (p, k) => fbm([p[0] * 1.3, p[1], p[2] * 1.3], 15) > k + 0.045;
  if (part === 'LEG_L' || part === 'LEG_R' || part === 'TORSO') {
    const hem = part === 'LEG_R' ? knee + 0.09 : knee - 0.2;
    out.push(rags(m, (p) => p[1] < waist + 0.045 && p[1] > hem + (fbm([p[0] * 3, 0, p[2] * 3], 16) - 0.5) * 0.22 && !hole(p, 0.66) && !bare(p), part === 'TORSO' ? 0.013 : 0.016, trousers, budget));
    if (part === 'TORSO') out.push(rags(m, (p) => Math.abs(p[1] - waist - 0.028) < 0.02, 0.015, belt, budget * 0.25));
  }
  // What is left of a shirt: one shoulder, the back and a flapping side.
  const top = at('spine_03')[1];
  if (part === 'TORSO') out.push(rags(m, (p) => p[1] > waist + 0.09 + (fbm([p[0] * 4, 0, p[2] * 4], 13) - 0.5) * 0.25 && p[1] < top + 0.2 && (p[2] < -0.02 || p[0] < -0.06) && !hole(p, 0.6) && !(p[0] > 0.07 && p[1] > top), 0.014, shirt, budget));
  if (part === 'ARM_R') out.push(rags(m, (p) => -p[0] < at('upperarm_l')[0] + 0.17 + (fbm([0, p[1] * 3, p[2] * 3], 18) - 0.5) * 0.17 && !hole(p, 0.62), 0.012, shirt, budget * 0.4));
  return out;
}

console.time('mesh');
const extra = details();
const colour = (part) => (p, n, cap) => {
  if (!cap) return paint(p);
  let which = part;
  if (part === 'TORSO') which = Object.entries(planeOf).sort((a, b) => Math.abs(a[1](...p)) - Math.abs(b[1](...p)))[0][0];
  return stump(p, ...stumpAxis(part, which));
};
const full = {};
for (const part of PARTS) {
  const own = prims.filter((q) => q.part === part);
  full[part] = surface(prims, part === 'HEAD' ? 0.0032 : part === 'TORSO' ? 0.0055 : 0.0042, colour(part), 0, region(part), own);
}
// Cloth is cut from a coarser skin, so it hangs smoothly and costs little.
const coarse = {};
for (const v of [0.012, 0.022, 0.042]) coarse[v] = Object.fromEntries(PARTS.map((part) => [part, surface(prims.filter((q) => !q.finger), v, () => [0, 0, 0], 0, region(part), prims.filter((q) => q.part === part))]));
// Far away nothing is ever seen torn open: paint the caps as skin.
const uncut = Object.fromEntries(PARTS.map((part) => [part, surface(prims, 0.008, (p) => paint(p), 0, region(part), prims.filter((q) => q.part === part))]));
console.timeEnd('mesh');

/** One mesh with a range per limb, in the order of the game's LimbBit (plates empty). */
function pack(list) {
  const m = merge(list), ranges = []; let start = 0;
  for (const x of list) { ranges.push([start, x.indices.length]); start += x.indices.length; }
  for (let i = list.length; i < 12; i++) ranges.push([start, 0]);
  m.ranges = ranges; return m;
}
/** A level of detail: flesh triangle budgets per part, cloth budget share, and whether to keep teeth, claws and eyes. */
function lod(budget, voxel, keep) {
  return pack(PARTS.map((p) => {
    const flesh = simplify(voxel > 0.03 ? uncut[p] : full[p], budget[p]);
    const bits = keep === 'all' ? extra[p] : keep === 'some' && p === 'HEAD' ? extra[p].slice(-2).map((e) => simplify(e, 40)) : [];
    return merge([flesh, ...dress(p, coarse[voxel][p], Math.round(budget[p] * 0.55)), ...bits]);
  }));
}
const lods = {
  near: lod({ HEAD: 5200, TORSO: 6800, ARM_L: 2600, ARM_R: 2600, LEG_L: 2000, LEG_R: 2000 }, 0.012, 'all'),
  mid: lod({ HEAD: 1500, TORSO: 2200, ARM_L: 700, ARM_R: 700, LEG_L: 600, LEG_R: 600 }, 0.022, 'some'),
  far: lod({ HEAD: 300, TORSO: 520, ARM_L: 160, ARM_R: 160, LEG_L: 150, LEG_R: 150 }, 0.042, 'none'),
};

const clips = CLIPS.map((c) => sample(c));
const skel = { names: joints, parents, restT, restR, bind };
const tracks = (c) => [
  ...joints.map((_, j) => ({ node: j, path: 'rotation', values: Float32Array.from(c.poses.flatMap((p) => p.q[j])) })),
  { node: J.pelvis, path: 'translation', values: Float32Array.from(c.poses.flatMap((p) => p.pelvis)) },
];
const gltfClips = clips.map((c) => ({ name: c.name, duration: c.duration, frames: c.frames, tracks: tracks(c) }));
const report = {};
for (const [k, m] of Object.entries(lods)) {
  writeGlb(`${OUT}/zombie-${k}.glb`, m, skel, k === 'near' ? gltfClips : [], { name: 'zombie' });
  report[k] = { tris: m.indices.length / 3, verts: m.positions.length / 3, parts: Object.fromEntries(PARTS.map((p, i) => [p, m.ranges[i][1] / 3])) };
}
// Clips in the game's own format (client/public/assets/body), for this rig.
let off = 0; const bins = [], meta = {};
for (const c of clips) {
  const stride = 4 + joints.length * 4, a = new Int16Array(c.frames * stride);
  c.poses.forEach((p, f) => { for (let k = 0; k < 3; k++) a[f * stride + k] = Math.round(p.pelvis[k] * 8000); p.q.forEach((q, j) => q.forEach((v, k) => { a[f * stride + 4 + j * 4 + k] = Math.round(v * 32767); })); });
  meta[c.name] = { frames: c.frames, duration: c.duration, speed: c.speed, offset: off }; off += a.length; bins.push(Buffer.from(a.buffer));
}
fs.writeFileSync(`${OUT}/zombie-clips.bin`, Buffer.concat(bins));
fs.writeFileSync(`${OUT}/zombie-clips.json`, JSON.stringify({ fps: 30, joints, parents, restT, restR, clips: meta }));

// Far crowd: vertex positions per frame, baked by skinning on the CPU (a vertex animation texture).
const far = lods.far, nv = far.positions.length / 3, baked = [], vat = {};
let row = 0;
for (const c of clips.filter((c) => ['lope', 'crawl', 'idle'].includes(c.name))) {
  const every = c.name === 'idle' ? 4 : 1; let count = 0;
  for (let f = 0; f < c.frames - 1; f += every) {
    const s = poseFk(c.poses[f]), a = new Int16Array(nv * 3);
    const M = joints.map((_, j) => Q.mul(s.wq[j], Q.inv(bind.wq[j])));
    for (let i = 0; i < nv; i++) {
      let o = [0, 0, 0]; const p = [far.positions[i * 3], far.positions[i * 3 + 1], far.positions[i * 3 + 2]];
      for (let k = 0; k < 4; k++) { const w = far.weights[i * 4 + k]; if (!w) continue; const j = far.joints[i * 4 + k]; o = V.add(o, V.mul(V.add(Q.rot(M[j], V.sub(p, bind.wp[j])), s.wp[j]), w)); }
      for (let k = 0; k < 3; k++) a[i * 3 + k] = Math.max(-32767, Math.min(32767, Math.round(o[k] * 8192)));
    }
    baked.push(Buffer.from(a.buffer)); count++;
  }
  vat[c.name] = { start: row, frames: count, duration: c.duration }; row += count;
}
function poseFk(p) { const wq = [], wp = []; joints.forEach((_, j) => { const pa = parents[j], t = j === J.pelvis ? p.pelvis : restT[j]; if (pa < 0) { wq[j] = p.q[j]; wp[j] = t; } else { wq[j] = Q.mul(wq[pa], p.q[j]); wp[j] = V.add(wp[pa], Q.rot(wq[pa], t)); } }); return { wq, wp }; }
fs.writeFileSync(`${import.meta.dirname}/zombie-far.vat.bin`, Buffer.concat(baked));
fs.writeFileSync(`${import.meta.dirname}/zombie-far.vat.json`, JSON.stringify({ verts: nv, rows: row, scale: 1 / 8192, format: 'int16 xyz, row-major', clips: vat }));
report.vat = { verts: nv, frames: row, bytes: row * nv * 6 };
report.clips = clips.map((c) => [c.name, c.frames, c.duration]);
fs.writeFileSync(`${OUT}/zombie-report.json`, JSON.stringify(report, null, 1));
console.log(JSON.stringify(report));
