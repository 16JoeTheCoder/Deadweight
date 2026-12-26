// Builds client/public/assets/body/{soldiers.glb,clips.bin,clips.json} from the Quaternius
// Universal Animation Library 1 and 2 (CC0). Run once from the repo root: node tools/body/build.mjs
// The raw packs are not in git; the outputs are, so normal builds never need this script.
import fs from 'node:fs';
import { Document, NodeIO } from '@gltf-transform/core';

const io = new NodeIO();
const lib = (n, f) => `Universal Animation Library${n}[Standard]/Universal Animation Library${n}[Standard]/Unreal-Godot/${f}`;
const [d1, d2] = await Promise.all([io.read(lib('', 'UAL1_Standard.glb')), io.read(lib(' 2', 'UAL2_Standard.glb'))]);
const OUT = 'client/public/assets/body/';

// ---------------------------------------------------------------- skeleton
const skin = d1.getRoot().listSkins()[0];
const all = skin.listJoints();
const joints = all.filter((j) => !/leaf/.test(j.getName()));
const names = joints.map((j) => j.getName());
const J = Object.fromEntries(names.map((n, i) => [n, i]));
const parentOf = (j) => { const p = j.getParentNode?.(); return p ? names.indexOf(p.getName()) : -1; };
/** Old joint index to kept index; fingertip leaves fold into their parent. */
const remap = all.map((j) => { let k = j; while (!names.includes(k.getName())) k = k.getParentNode(); return names.indexOf(k.getName()); });

// ---------------------------------------------------------------- clips
const CLIPS = {
  idle: 'Idle_Loop', walk: 'Walk_Loop', jog: 'Jog_Fwd_Loop', sprint: 'Sprint_Loop', crouchIdle: 'Crouch_Idle_Loop', crouchWalk: 'Crouch_Fwd_Loop',
  jumpStart: 'Jump_Start', air: 'Jump_Loop', land: 'Jump_Land', slideStart: 'Slide_Start', slide: 'Slide_Loop', slideExit: 'Slide_Exit',
  hang: 'NinjaJump_Idle_Loop', climb: 'ClimbUp_1m', death: 'Death01', hitChest: 'Hit_Chest', hitHead: 'Hit_Head',
  aim: 'Pistol_Aim_Neutral', pistolIdle: 'Pistol_Idle_Loop', crawl: 'Swim_Fwd_Loop',
};
const FPS = 30;
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qrot = (q, v) => { const [x, y, z, w] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]); return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx]; };
const parents = joints.map(parentOf);
const restT = joints.map((j) => j.getTranslation()), restR = joints.map((j) => j.getRotation());
function sample(anim, node, path, t, fallback) {
  const ch = anim.listChannels().find((c) => c.getTargetNode()?.getName() === node && c.getTargetPath() === path);
  if (!ch) return fallback;
  const inp = ch.getSampler().getInput().getArray(), out = ch.getSampler().getOutput(), n = inp.length;
  let i = 0;
  while (i < n - 2 && inp[i + 1] <= t) i++;
  const a = out.getElement(i, []), b = out.getElement(Math.min(n - 1, i + 1), []);
  const u = n < 2 ? 0 : Math.min(1, Math.max(0, (t - inp[i]) / (inp[Math.min(n - 1, i + 1)] - inp[i] || 1)));
  const s = path === 'rotation' && a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
  const r = a.map((v, k) => v + (b[k] * s - v) * u);
  if (path === 'rotation') { const l = Math.hypot(...r); return r.map((v) => v / l); }
  return r;
}
const meta = { fps: FPS, joints: names, parents, restT, restR, clips: {} };
const chunks = [];
let offset = 0, drift = 0;
for (const [name, src] of Object.entries(CLIPS)) {
  const anim = [d1, d2].flatMap((d) => d.getRoot().listAnimations()).find((a) => a.getName() === src);
  if (!anim) throw new Error(`missing clip ${src}`);
  const dur = Math.max(...anim.listSamplers().map((s) => s.getInput().getMax([])[0]));
  const frames = Math.max(2, Math.round(dur * FPS) + 1);
  // Per frame: pelvis position in millimetres*8, then one int16 quaternion per joint.
  const data = new Int16Array(frames * (4 + names.length * 4));
  const feet = [];
  for (let f = 0; f < frames; f++) {
    const t = (f / (frames - 1)) * dur, o = f * (4 + names.length * 4);
    const W = [];
    const pel = sample(anim, 'pelvis', 'translation', t, restT[J.pelvis]);
    pel.forEach((v, k) => { data[o + k] = Math.round(v * 8000); });
    names.forEach((n, j) => {
      const q = sample(anim, n, 'rotation', t, restR[j]);
      q.forEach((v, k) => { data[o + 4 + j * 4 + k] = Math.round(v * 32767); });
      const T = n === 'pelvis' ? pel : restT[j];
      if (n !== 'pelvis' && n !== 'root') { const s = sample(anim, n, 'translation', t, T); drift = Math.max(drift, Math.hypot(s[0] - T[0], s[1] - T[1], s[2] - T[2])); }
      const P = parents[j] < 0 ? { q: [0, 0, 0, 1], p: [0, 0, 0] } : W[parents[j]];
      const r = qrot(P.q, T);
      W.push({ q: qmul(P.q, q), p: [P.p[0] + r[0], P.p[1] + r[1], P.p[2] + r[2]] });
    });
    feet.push([W[J.ball_l].p, W[J.ball_r].p]);
  }
  // Ground speed the clip was animated for: how fast the planted (lower) foot travels backwards.
  const v = [];
  for (let f = 1; f < frames; f++) {
    const k = feet[f][0][1] < feet[f][1][1] ? 0 : 1;
    if (feet[f][k][1] < 0.06) v.push((feet[f - 1][k][2] - feet[f][k][2]) * ((frames - 1) / dur));
  }
  v.sort((a, b) => a - b);
  meta.clips[name] = { frames, duration: +dur.toFixed(4), offset, speed: +(v.length ? v[v.length >> 1] : 0).toFixed(3) };
  chunks.push(Buffer.from(data.buffer));
  offset += data.length;
}
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(OUT + 'clips.bin', Buffer.concat(chunks));
fs.writeFileSync(OUT + 'clips.json', JSON.stringify(meta));
console.log('clips', offset * 2, 'bytes, joint translation drift ignored', drift.toFixed(4), Object.entries(meta.clips).map(([k, c]) => `${k}:${c.duration}s@${c.speed}`).join(' '));

// ---------------------------------------------------------------- mesh
// Parts in LimbBit order. Vertices: {p, n, c, w:[[joint, weight]...]}
const PARTS = ['HEAD', 'TORSO', 'ARM_L', 'ARM_R', 'LEG_L', 'LEG_R', 'PLATE_SH_L', 'PLATE_SH_R', 'PLATE_CHEST', 'PLATE_BACK', 'PLATE_ARM_L', 'PLATE_ARM_R'];
const hex = (h) => [(h >> 16) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const hash = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };

function readBody() {
  const tris = [];
  for (const prim of d1.getRoot().listMeshes()[0].listPrimitives()) {
    const g = (n) => prim.getAttribute(n);
    const pos = g('POSITION'), nor = g('NORMAL'), jo = g('JOINTS_0'), we = g('WEIGHTS_0'), idx = prim.getIndices();
    const ball = prim.getMaterial().getName() === 'M_Joints';
    const vert = (i) => {
      const js = jo.getElement(i, []), ws = we.getElement(i, []), m = new Map();
      js.forEach((j, k) => { if (ws[k] > 0.001) m.set(remap[j], (m.get(remap[j]) ?? 0) + ws[k]); });
      return { p: pos.getElement(i, []), n: nor.getElement(i, []), w: [...m], ball };
    };
    const cache = new Map();
    const get = (i) => { if (!cache.has(i)) cache.set(i, vert(i)); return cache.get(i); };
    for (let i = 0; i < idx.getCount(); i += 3) tris.push([get(idx.getScalar(i)), get(idx.getScalar(i + 1)), get(idx.getScalar(i + 2))]);
  }
  return tris;
}
const mix = (a, b, t) => {
  const m = new Map();
  for (const [j, w] of a.w) m.set(j, w * (1 - t));
  for (const [j, w] of b.w) m.set(j, (m.get(j) ?? 0) + w * t);
  return { p: lerp(a.p, b.p, t), n: lerp(a.n, b.n, t), w: [...m], ball: a.ball };
};
/** Cut triangles by a plane; returns [kept in front, behind], each closed with a flat cap. */
function cut(tris, nx, ny, nz, d, only = () => true) {
  const front = [], back = [], segs = [];
  const side = (v) => v.p[0] * nx + v.p[1] * ny + v.p[2] * nz - d;
  for (const t of tris) {
    if (!only(t)) { back.push(t); continue; }
    const s = t.map(side);
    if (s.every((v) => v >= 0)) { front.push(t); continue; }
    if (s.every((v) => v < 0)) { back.push(t); continue; }
    const f = [], b = [], x = [];
    for (let i = 0; i < 3; i++) {
      const k = (i + 1) % 3;
      (s[i] >= 0 ? f : b).push(t[i]);
      if (s[i] >= 0 !== s[k] >= 0) { const m = mix(t[i], t[k], s[i] / (s[i] - s[k])); f.push(m); b.push(m); x.push(m); }
    }
    for (let i = 2; i < f.length; i++) front.push([f[0], f[i - 1], f[i]]);
    for (let i = 2; i < b.length; i++) back.push([b[0], b[i - 1], b[i]]);
    if (x.length === 2) segs.push(x);
  }
  // Chain cut edges into loops and fan-fill them.
  const key = (v) => v.p.map((c) => Math.round(c * 2000)).join();
  const byEnd = new Map();
  segs.forEach((s) => s.forEach((v) => { const k = key(v); if (!byEnd.has(k)) byEnd.set(k, []); byEnd.get(k).push(s); }));
  const used = new Set();
  for (const s0 of segs) {
    if (used.has(s0)) continue;
    const loop = [s0[0]];
    let at = s0[1], s = s0;
    used.add(s0);
    for (;;) {
      loop.push(at);
      s = byEnd.get(key(at)).find((q) => !used.has(q));
      if (!s) break;
      used.add(s);
      at = key(s[0]) === key(at) ? s[1] : s[0];
    }
    if (loop.length < 4) continue;
    const c = loop.reduce((a, v) => a.map((q, i) => q + v.p[i] / loop.length), [0, 0, 0]);
    const mid = { p: c, w: loop[0].w, cap: true };
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i], b = loop[(i + 1) % loop.length];
      const e = [a.p.map((v, k) => v - c[k]), b.p.map((v, k) => v - c[k])];
      const up = (e[0][1] * e[1][2] - e[0][2] * e[1][1]) * nx + (e[0][2] * e[1][0] - e[0][0] * e[1][2]) * ny + (e[0][0] * e[1][1] - e[0][1] * e[1][0]) * nz;
      const [p, q] = up > 0 ? [a, b] : [b, a];
      const mk = (v, s2) => ({ ...v, n: [nx * s2, ny * s2, nz * s2], cap: true });
      // The front piece shows a face looking back along the normal, and the other way round.
      front.push([mk(mid, -1), mk(q, -1), mk(p, -1)]);
      back.push([mk(mid, 1), mk(p, 1), mk(q, 1)]);
    }
  }
  return [front, back];
}

function split() {
  let rest = readBody();
  const parts = {};
  const high = (t) => t.every((v) => v.p[1] > 1.2);
  [parts.ARM_L, rest] = cut(rest, 1, 0, 0, 0.17, high);
  [parts.ARM_R, rest] = cut(rest, -1, 0, 0, 0.17, high);
  [parts.HEAD, rest] = cut(rest, 0, 1, 0, 1.505);
  // Hip cuts slope up and out like a trouser leg seam.
  const s = 0.62, l = Math.hypot(1, s), low = (sign) => (t) => t.every((v) => v.p[0] * sign > -0.002) && t.every((v) => v.p[1] < 1.15);
  [parts.LEG_L, rest] = cut(rest, s / l, -1 / l, 0, -0.862 / l, low(1));
  [parts.LEG_R, rest] = cut(rest, -s / l, -1 / l, 0, -0.862 / l, low(-1));
  parts.TORSO = rest;
  return parts;
}

// ---- gear, modelled in the T-pose and bound to one bone
function gear() {
  const list = [];
  const face = (part, joint, color, pts, jitter = 0.05) => {
    const [a, b, c] = pts, u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1;
    const k = 1 - jitter + hash(...a) * jitter * 2, col = color.map((v) => Math.min(1, v * k));
    const vs = pts.map((p) => ({ p, n: n.map((v) => v / l), c: col, w: [[J[joint], 1]] }));
    for (let i = 2; i < vs.length; i++) list.push({ part, tri: [vs[0], vs[i - 1], vs[i]] });
  };
  /** Chamfered slab: octagon outline in local XY, `d` thick along Z, outer face shrunk by `taper`, bent by `curve`. */
  const slab = (part, joint, color, [x, y, z], [w, h, d], { ch = 0.25, taper = 0.9, curve = 0, rx = 0, ry = 0, rz = 0 } = {}) => {
    const c = Math.min(w, h) * ch, a = w / 2, b = h / 2;
    const ring = [[-a + c, -b], [a - c, -b], [a, -b + c], [a, b - c], [a - c, b], [-a + c, b], [-a, b - c], [-a, -b + c]];
    const place = ([px, py, pz]) => {
      pz -= curve * (px / a) ** 2;
      let [X, Y, Z] = [px, py * Math.cos(rx) - pz * Math.sin(rx), py * Math.sin(rx) + pz * Math.cos(rx)];
      [X, Z] = [X * Math.cos(ry) + Z * Math.sin(ry), Z * Math.cos(ry) - X * Math.sin(ry)];
      [X, Y] = [X * Math.cos(rz) - Y * Math.sin(rz), X * Math.sin(rz) + Y * Math.cos(rz)];
      return [X + x, Y + y, Z + z];
    };
    const inn = ring.map(([px, py]) => place([px, py, -d / 2])), out = ring.map(([px, py]) => place([px * taper, py * taper, d / 2]));
    for (let i = 0; i < 8; i++) { const k = (i + 1) % 8; face(part, joint, color, [inn[i], inn[k], out[k], out[i]]); }
    // Outer face as strips so a curved plate stays smooth-ish.
    face(part, joint, color, [out[0], out[1], out[2], out[7]]);
    face(part, joint, color, [out[7], out[2], out[3], out[6]]);
    face(part, joint, color, [out[6], out[3], out[4], out[5]]);
    face(part, joint, color, [...inn].reverse());
  };
  /** Part of an ellipsoid shell. `keep(lat, lon)` trims faces; lon 0 is the front. */
  const dome = (part, joint, color, [x, y, z], [rx, ry, rz], keep, nLat = 7, nLon = 14, lump = 0) => {
    const pt = (i, k) => {
      const la = (i / nLat) * Math.PI - Math.PI / 2, lo = (k / nLon) * 2 * Math.PI, m = 1 + lump * (hash(i, k % nLon, 3) - 0.5);
      return [x + rx * m * Math.cos(la) * Math.sin(lo), y + ry * Math.sin(la), z + rz * m * Math.cos(la) * Math.cos(lo)];
    };
    for (let i = 0; i < nLat; i++) for (let k = 0; k < nLon; k++) {
      const la = ((i + 0.5) / nLat) * 180 - 90, lo = Math.abs((((k + 0.5) / nLon) * 360 + 180) % 360 - 180);
      if (!keep(la, lo)) continue;
      const q = [pt(i, k), pt(i, k + 1), pt(i + 1, k + 1), pt(i + 1, k)];
      if (i === nLat - 1) q.splice(2, 1); else if (i === 0) q.splice(1, 1);
      face(part, joint, color, q);
    }
  };
  /** Half-pipe guard around an arm lying along X. */
  const guard = (part, joint, color, x0, x1, y, z, r, flare = 1.1) => {
    const n = 6, at = (x, k, m) => { const a = (-20 + (220 * k) / n) * (Math.PI / 180); return [x, y + Math.sin(a) * r * m, z - Math.cos(a) * r * m]; };
    const s = Math.sign(x1 - x0), xm = (x0 + x1) / 2;
    for (let k = 0; k < n; k++) for (const [a, b, ma, mb] of [[x0, xm, 1, flare], [xm, x1, flare, 0.96]]) {
      const q = [at(a, k, ma), at(a, k + 1, ma), at(b, k + 1, mb), at(b, k, mb)];
      face(part, joint, color, s > 0 ? q : [...q].reverse());
      const inner = [at(a, k, ma * 0.86), at(a, k + 1, ma * 0.86), at(b, k + 1, mb * 0.86), at(b, k, mb * 0.86)];
      face(part, joint, color.map((v) => v * 0.6), s > 0 ? [...inner].reverse() : inner);
    }
    for (const [x, m, f] of [[x0, 1, -s], [x1, 0.96, s]]) for (let k = 0; k < n; k++) {
      const q = [at(x, k, m), at(x, k + 1, m), at(x, k + 1, m * 0.86), at(x, k, m * 0.86)];
      face(part, joint, color, f > 0 ? q : [...q].reverse());
    }
  };
  return { list, slab, dome, guard };
}

function build(kind) {
  const op = kind === 'operator';
  const C = op
    ? { shirt: hex(0x8a7c5c), trousers: hex(0x857757), skin: hex(0xb98a66), glove: hex(0x34322d), boot: hex(0x5d4a36), plate: hex(0x75694a), strap: hex(0x5c5540), pack: hex(0x6b6147), helmet: hex(0x857a5a), dark: hex(0x26261f) }
    : { shirt: hex(0x6e6657), trousers: hex(0x54493b), skin: hex(0xa87650), glove: hex(0xa87650), boot: hex(0x3a2d22), plate: hex(0x4c5148), strap: hex(0x5e4a30), pack: hex(0x73593a), helmet: hex(0x96846a), dark: hex(0x2a251f) };
  const parts = split();
  const tris = PARTS.map(() => []);
  for (const [name, list] of Object.entries(parts)) {
    for (const t of list) {
      const c = [0, 1, 2].map((k) => (t[0].p[k] + t[1].p[k] + t[2].p[k]) / 3), [x, y, z] = c, ax = Math.abs(x);
      let col;
      if (t[0].cap) col = C.dark;
      else if (name === 'HEAD') col = y > 1.55 ? C.skin : op ? C.skin : C.helmet;
      else if (name.startsWith('ARM')) col = ax > (op ? 0.735 : 0.715) ? C.glove : ax > 0.7 && op ? C.strap : !op && ax > 0.52 ? C.skin : C.shirt;
      else if (name.startsWith('LEG')) col = y < (op ? 0.21 : 0.12) ? C.boot : C.trousers;
      else col = y > 1.0 ? C.shirt : y > 0.955 ? C.strap : C.trousers;
      if (!t[0].cap && col !== C.skin) {
        // Two-tone patches: a coarse woodland-free desert pattern on the operator, wear on the militia.
        const s = op ? 11 : 6, h = hash(Math.floor(x * s + z * 3), Math.floor(y * s + 0.5 * x * s), Math.floor(z * s));
        col = col.map((v) => v * (h > 0.7 ? (op ? 0.8 : 0.9) : h < 0.25 ? 1.12 : 1));
      }
      // Loose clothing: push cloth out along the normal.
      const puff = t[0].cap ? 0 : name.startsWith('LEG') && y > 0.2 ? (op ? 0.012 : 0.022) : name.startsWith('ARM') && ax < 0.68 ? (op ? 0.008 : 0.014) : name === 'TORSO' ? 0.01 : 0;
      tris[PARTS.indexOf(name)].push(t.map((v) => ({ ...v, c: col, puff })));
    }
  }
  const g = gear(), { slab, dome, guard } = g;
  const HC = [0, 1.68, 0.02];
  if (op) {
    dome('HEAD', 'Head', C.helmet, [HC[0], HC[1] + 0.015, HC[2] - 0.005], [0.122, 0.158, 0.143], (la, lo) => la > 18 || (la > -22 && lo > 62));
    slab('HEAD', 'Head', C.dark, [0, 1.79, 0.137], [0.05, 0.045, 0.03], { rx: -0.35 });
    for (const s of [1, -1]) {
      slab('HEAD', 'Head', C.dark, [s * 0.117, 1.66, 0.0], [0.085, 0.09, 0.04], { ry: (s * Math.PI) / 2 });
      slab('HEAD', 'Head', C.strap, [s * 0.121, 1.735, 0.0], [0.12, 0.025, 0.012], { ry: (s * Math.PI) / 2 });
    }
    // Eye protection and chin strap.
    slab('HEAD', 'Head', C.dark, [0, 1.7, 0.118], [0.15, 0.045, 0.03], { curve: 0.045, taper: 0.95 });
  } else {
    // Wrapped headcloth: lumpy crown, face wrap below the eyes, and a tail on the shoulders.
    dome('HEAD', 'Head', C.helmet, [HC[0], HC[1] + 0.02, HC[2] - 0.005], [0.128, 0.155, 0.146], (la, lo) => la > 22 || (la > -40 && lo > 58), 7, 13, 0.09);
    dome('HEAD', 'Head', C.helmet.map((v) => v * 0.9), [0, 1.625, 0.022], [0.104, 0.1, 0.128], (la) => la > -60 && la < 25, 5, 12, 0.08);
    slab('HEAD', 'neck_01', C.helmet.map((v) => v * 0.95), [0.02, 1.53, 0.05], [0.24, 0.1, 0.13], { taper: 0.75 });
  }
  // Carrier: cummerbund, straps, belt, pouches (torso); plates are separate parts.
  for (const s of [1, -1]) {
    slab('TORSO', 'spine_02', C.strap, [s * 0.158, 1.2, -0.005], [0.2, 0.16, 0.035], { ry: (s * Math.PI) / 2 });
    slab('TORSO', 'spine_03', C.strap, [s * 0.105, 1.475, -0.0], [0.055, 0.21, 0.025], { rx: -Math.PI / 2 });
    slab('TORSO', 'pelvis', C.pack, [s * 0.17, 0.95, -0.02], [0.13, 0.13, 0.06], { ry: (s * Math.PI) / 2 });
  }
  slab('TORSO', 'pelvis', C.dark, [0, 1.0, 0.105], [0.27, 0.05, 0.02], { curve: 0.05 });
  slab('PLATE_CHEST', 'spine_03', C.plate, [0, 1.315, 0.142], [0.29, 0.3, 0.045], { ch: 0.24, taper: 0.88, curve: 0.035 });
  slab('PLATE_BACK', 'spine_03', C.plate, [0, 1.32, -0.155], [0.29, 0.31, 0.045], { ch: 0.24, taper: 0.88, curve: 0.03, ry: Math.PI });
  for (const k of [-1, 0, 1]) {
    slab('TORSO', 'spine_01', C.pack, [k * 0.085, 1.095, 0.142 - Math.abs(k) * 0.015], [0.072, 0.13, 0.05], { ch: 0.12, ry: k * 0.25 });
    if (op) slab('TORSO', 'spine_01', C.strap, [k * 0.085, 1.15, 0.147 - Math.abs(k) * 0.015], [0.074, 0.03, 0.056], { ch: 0.12, ry: k * 0.25 });
  }
  if (op) {
    slab('PLATE_CHEST', 'spine_03', C.pack, [0.075, 1.38, 0.17], [0.09, 0.06, 0.03]);
    slab('PLATE_CHEST', 'spine_03', C.dark, [-0.08, 1.395, 0.172], [0.05, 0.1, 0.035]);
    slab('TORSO', 'spine_02', C.pack, [0, 1.13, -0.19], [0.27, 0.24, 0.12], { taper: 0.82, ry: Math.PI, ch: 0.18 });
    slab('TORSO', 'spine_02', C.strap, [0, 1.09, -0.257], [0.19, 0.1, 0.04], { taper: 0.85, ry: Math.PI });
    slab('LEG_R', 'thigh_r', C.dark, [-0.175, 0.72, 0.0], [0.07, 0.17, 0.045], { ry: -Math.PI / 2 });
  } else {
    slab('TORSO', 'spine_02', C.pack, [0, 1.12, -0.165], [0.24, 0.16, 0.06], { ry: Math.PI });
  }
  for (const [S, s] of [['L', 1], ['R', -1]]) {
    const l = S.toLowerCase();
    guard(`PLATE_SH_${S}`, `upperarm_${l}`, C.plate, s * 0.2, s * 0.35, 1.443, -0.065, 0.083, 1.12);
    guard(`PLATE_ARM_${S}`, `lowerarm_${l}`, C.plate, s * 0.5, s * 0.69, 1.441, -0.068, 0.062, 1.06);
    slab(`LEG_${S}`, `calf_${l}`, op ? C.strap : C.pack, [s * 0.089, 0.52, 0.075], [0.115, 0.15, 0.035], { curve: 0.02, taper: 0.8 });
  }
  for (const { part, tri } of g.list) tris[PARTS.indexOf(part)].push(tri);
  return tris;
}

// ---- write GLB
const doc = new Document();
const buf = doc.createBuffer();
const scene = doc.createScene('soldiers');
const toLin = (v) => Math.pow(Math.min(1, v), 2.2);
// Our own robots come from art/robots (tools/body/robots.mjs); only the enemy humans are built here.
for (const kind of ['militia']) {
  const parts = build(kind);
  const map = new Map(), P = [], N = [], C = [], JO = [], W = [], idx = [], ranges = [];
  for (const list of parts) {
    const start = idx.length;
    for (const t of list) for (const v of t) {
      const w = [...v.w].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = w.reduce((s, q) => s + q[1], 0);
      const p = v.p.map((c, i) => c + v.n[i] * (v.puff ?? 0));
      const nl = Math.hypot(...v.n) || 1, n = v.n.map((c) => Math.round((c / nl) * 127) / 127);
      const c = v.c.map((q) => Math.round(toLin(q) * 255));
      const key = [...p.map((q) => Math.round(q * 1e4)), ...n.map((q) => Math.round(q * 40)), ...c, w[0][0]].join();
      let i = map.get(key);
      if (i === undefined) {
        i = P.length / 3;
        map.set(key, i);
        P.push(...p); N.push(...n); C.push(...c, 255);
        let left = 255;
        for (let k = 0; k < 4; k++) { const b = k < w.length ? (k === w.length - 1 || k === 3 ? left : Math.round((w[k][1] / sum) * 255)) : 0; left -= b; JO.push(w[k]?.[0] ?? 0); W.push(b); }
      }
      idx.push(i);
    }
    ranges.push([start, idx.length - start]);
  }
  const acc = (type, arr, norm = false) => doc.createAccessor().setType(type).setArray(arr).setNormalized(norm).setBuffer(buf);
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', acc('VEC3', new Float32Array(P)))
    .setAttribute('NORMAL', acc('VEC4', new Int8Array(N.flatMap((v, i) => (i % 3 === 2 ? [Math.round(v * 127), 0] : [Math.round(v * 127)]))), true))
    .setAttribute('COLOR_0', acc('VEC4', new Uint8Array(C), true))
    .setAttribute('JOINTS_0', acc('VEC4', new Uint8Array(JO)))
    .setAttribute('WEIGHTS_0', acc('VEC4', new Uint8Array(W), true))
    .setIndices(acc('SCALAR', new Uint16Array(idx)));
  scene.addChild(doc.createNode(kind).setMesh(doc.createMesh(kind).addPrimitive(prim).setExtras({ ranges })));
  console.log(kind, P.length / 3, 'vertices', idx.length / 3, 'triangles', PARTS.map((n, i) => `${n}:${ranges[i][1] / 3}`).join(' '));
  if (P.length / 3 > 65535) throw new Error('too many vertices for 16-bit indices');
}
await io.write(OUT + 'soldiers.glb', doc);
fs.copyFileSync('Universal Animation Library[Standard]/Universal Animation Library[Standard]/License.txt', OUT + 'LICENSE.txt');
console.log('soldiers.glb', fs.statSync(OUT + 'soldiers.glb').size);
