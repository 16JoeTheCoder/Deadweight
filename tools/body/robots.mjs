// Builds client/public/assets/body/robots.bin, the game's trimmed copies of art/robots/assets: run from the repo root,
// node tools/body/robots.mjs. It drops what can never be seen, thins the joint balls and quantises what is left.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { NodeIO } from '@gltf-transform/core';

const OUT = 'client/public/assets/body/robots.bin';
/** Units in a metre for positions. */
const SCALE = 12000;

function read(level) {
  const b = fs.readFileSync(`art/robots/assets/robot-${level}.glb`), n = b.readUInt32LE(12), json = JSON.parse(b.subarray(20, 20 + n)), bin = 28 + n;
  const acc = (i) => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView], k = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type];
    const T = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array }[a.componentType], at = b.byteOffset + bin + v.byteOffset;
    return new T(b.buffer.slice(at, at + a.count * k * T.BYTES_PER_ELEMENT));
  };
  return json.meshes.map((m) => {
    const p = m.primitives[0], P = acc(p.attributes.POSITION), N = acc(p.attributes.NORMAL), C = acc(p.attributes.COLOR_0), J = acc(p.attributes.JOINTS_0), I = acc(p.indices);
    const vert = (i) => ({ p: [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], n: [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]], code: Math.round(C[i * 4 + 3] * 255), joint: J[i * 4] });
    const verts = Array.from({ length: P.length / 3 }, (_, i) => vert(i));
    /** Triangles by limb range: the body has twelve, a face or kit one. */
    const ranges = m.extras.ranges.map(([start, count]) => Array.from({ length: count / 3 }, (_, t) => [0, 1, 2].map((k) => verts[I[start + t * 3 + k]])));
    return { name: m.name, limb: m.extras.limb, ranges };
  });
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// ---------------------------------------------------------------- separate solids
/** Triangles that share corners and a bone: the solids the model was built from. */
function solids(tris) {
  const parent = [], ids = new Map(), find = (x) => { while (parent[x] !== x) x = parent[x] = parent[parent[x]]; return x; };
  const id = (v) => { const k = `${v.p.map((c) => Math.round(c * 2e4))}|${v.joint}`; let i = ids.get(k); if (i === undefined) { ids.set(k, i = parent.length); parent.push(i); } return i; };
  for (const t of tris) { const [a, b, c] = t.map(id); parent[find(b)] = find(a); parent[find(c)] = find(a); }
  const out = new Map();
  for (const t of tris) { const r = find(id(t[0])); (out.get(r) ?? out.set(r, []).get(r)).push(t); }
  return [...out.values()];
}
const boundsOf = (tris) => {
  const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
  for (const t of tris) for (const v of t) for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a], v.p[a]); max[a] = Math.max(max[a], v.p[a]); }
  return { min, max };
};

// ---------------------------------------------------------------- joint balls
/** The shoulder and hip balls come with 1280 triangles; 180 look the same at this size. */
function ball(tris) {
  const { min, max } = boundsOf(tris), c = min.map((v, a) => (v + max[a]) / 2), size = sub(max, min);
  if (tris.length !== 1280 || Math.max(...size) > Math.min(...size) * 1.1) return tris;
  const r = Math.max(...size) / 2, { code, joint } = tris[0][0], t = (1 + Math.sqrt(5)) / 2, FREQ = 3;
  const P = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(unit);
  const F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  return F.flatMap(([a, b, d]) => {
    const at = (i, k) => { const n = unit([0, 1, 2].map((x) => P[a][x] * (FREQ - i - k) + P[b][x] * i + P[d][x] * k)); return { p: add(c, n, r), n, code, joint }; };
    const out = [];
    for (let i = 0; i < FREQ; i++) for (let k = 0; i + k < FREQ; k++) {
      out.push([at(i, k), at(i + 1, k), at(i, k + 1)]);
      if (i + k < FREQ - 1) out.push([at(i + 1, k), at(i + 1, k + 1), at(i, k + 1)]);
    }
    return out;
  });
}

// ---------------------------------------------------------------- what can never be seen
const RAYS = Array.from({ length: 128 }, (_, i) => { const z = (i + 0.5) / 128, r = Math.sqrt(1 - z * z), a = i * 2.399963; return [r * Math.cos(a), r * Math.sin(a), z]; });
/** Points spread over a triangle, as weights of its corners. */
const SPOTS = [[1, 1, 1], [8, 1, 1], [1, 8, 1], [1, 1, 8], [5, 5, 1], [1, 5, 5], [5, 1, 5], [3, 2, 1], [1, 3, 2], [2, 1, 3]].map((w) => w.map((v) => v / (w[0] + w[1] + w[2])));
function hitsBox(o, d, { min, max }) {
  let near = 0, far = 1e9;
  for (let a = 0; a < 3; a++) {
    const inv = 1 / d[a], x = (min[a] - o[a]) * inv, y = (max[a] - o[a]) * inv;
    near = Math.max(near, Math.min(x, y)); far = Math.min(far, Math.max(x, y));
  }
  return near <= far;
}
function hitsTriangle(o, d, [a, b, c]) {
  const e1 = sub(b.p, a.p), e2 = sub(c.p, a.p), p = cross(d, e2), det = dot(e1, p);
  if (Math.abs(det) < 1e-14) return false;
  const s = sub(o, a.p), u = dot(s, p) / det;
  if (u < -1e-6 || u > 1 + 1e-6) return false;
  const q = cross(s, e1), v = dot(d, q) / det;
  return v >= -1e-6 && u + v <= 1 + 1e-6 && dot(e2, q) / det > 1e-6;
}
/** True when every way out of every spot on the triangle runs into something that moves with it. */
function buried(tri, walls) {
  const [a, b, c] = tri.map((v) => v.p), cr = cross(sub(b, a), sub(c, a)), n = unit(cr);
  const side = unit(Math.abs(n[0]) < 0.9 ? cross(n, [1, 0, 0]) : cross(n, [0, 1, 0])), up = cross(n, side);
  let last = null;
  return SPOTS.every((w) => {
    const o = [0, 1, 2].map((k) => a[k] * w[0] + b[k] * w[1] + c[k] * w[2] + n[k] * 2e-4);
    return RAYS.every((r) => {
      const d = [0, 1, 2].map((k) => side[k] * r[0] + up[k] * r[1] + n[k] * r[2]);
      if (last && last !== tri && hitsTriangle(o, d, last)) return true;
      for (const s of walls) if (hitsBox(o, d, s.box)) for (const t of s.tris) if (t !== tri && hitsTriangle(o, d, t)) { last = t; return true; }
      return false;
    });
  });
}

/** Limbs and bones that move as one. Only what shares both can hide a triangle for good. */
const groups = (ranges) => {
  const out = new Map();
  ranges.forEach(({ tris, limb }) => { for (const s of solids(tris)) { const k = `${limb}/${s[0][0].joint}`; (out.get(k) ?? out.set(k, []).get(k)).push({ tris: s, box: boundsOf(s) }); } });
  return out;
};
const LIMBS = ['HEAD', 'TORSO', 'ARM_L', 'ARM_R', 'LEG_L', 'LEG_R', 'PLATE_SH_L', 'PLATE_SH_R', 'PLATE_CHEST', 'PLATE_BACK', 'PLATE_ARM_L', 'PLATE_ARM_R'];
/** Faces and kits hide behind the body; a body triangle goes only when the body alone hides it, as the others change. */
function trim(meshes) {
  const [body, ...extras] = meshes;
  body.ranges = body.ranges.map((tris) => solids(tris).flatMap(ball));
  const asBody = body.ranges.map((tris, limb) => ({ tris, limb }));
  const walls = groups(asBody);
  const kept = body.ranges.map((tris, limb) => tris.filter((t) => !buried(t, walls.get(`${limb}/${t[0].joint}`) ?? [])));
  for (const e of extras) {
    const limb = LIMBS.indexOf(e.limb), own = groups([...asBody, { tris: e.ranges[0], limb }]);
    e.ranges = [e.ranges[0].filter((t) => !buried(t, own.get(`${limb}/${t[0].joint}`)))];
  }
  body.ranges = kept;
}

// ---------------------------------------------------------------- packed
/** Vertices welded after rounding; positions by component and both they and the indices as steps, which pack well. */
function pack(mesh) {
  const seen = new Map(), P = [], N = [], C = [], J = [], I = [], ranges = [];
  for (const tris of mesh.ranges) {
    const start = I.length;
    for (const t of tris) for (const v of t) {
      const p = v.p.map((c) => Math.round(c * SCALE)), n = v.n.map((c) => Math.round(c * 127)), k = `${p}|${n}|${v.code}|${v.joint}`;
      let i = seen.get(k);
      if (i === undefined) { seen.set(k, i = C.length); P.push(p); N.push(n); C.push(v.code); J.push(v.joint); }
      I.push(i);
    }
    ranges.push([start, I.length - start]);
  }
  if (C.length > 65535) throw new Error(`${mesh.name}: too many vertices for 16-bit indices`);
  const steps = (l) => l.map((v, i) => v - (i ? l[i - 1] : 0));
  const bytes = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
  const data = Buffer.concat([...[0, 1, 2].map((a) => bytes(Int16Array.from(steps(P.map((p) => p[a]))))), bytes(Int8Array.from(N.flat())), Buffer.from(C), Buffer.from(J), bytes(Uint16Array.from(steps(I)))]);
  return { head: { name: mesh.name, limb: LIMBS.indexOf(mesh.limb), verts: C.length, indices: I.length, ranges }, data };
}

const levels = [], chunks = [];
for (const level of ['near', 'mid', 'far']) {
  const meshes = read(level);
  trim(meshes);
  const packed = meshes.map(pack);
  levels.push(packed.map((m) => m.head));
  chunks.push(...packed.map((m) => m.data));
  const count = (re) => packed.filter((m) => re.test(m.head.name)).map((m) => m.head.indices / 3);
  console.log(level, 'body', count(/body/)[0], 'faces', count(/face/).join('/'), 'kits', count(/kit/).join('/'), 'worst', count(/body/)[0] + Math.max(...count(/face/)) + Math.max(...count(/kit/)));
}
const head = Buffer.from(JSON.stringify({ scale: SCALE, levels })), size = Buffer.alloc(4);
size.writeUInt32LE(head.length);
fs.writeFileSync(OUT, zlib.gzipSync(Buffer.concat([size, head, ...chunks]), { level: 9 }));
console.log(OUT, fs.statSync(OUT).size, 'bytes');

// The first robot, which nothing wears any more, is dropped from the humans' file. The humans' own data is written back as it was.
const HUMANS = 'client/public/assets/body/soldiers.glb', io = new NodeIO(), doc = await io.read(HUMANS);
const old = doc.getRoot().listNodes().find((n) => n.getName() === 'operator');
if (old) {
  const mesh = old.getMesh();
  for (const p of mesh.listPrimitives()) { for (const a of [...p.listAttributes(), p.getIndices()]) a.dispose(); p.dispose(); }
  mesh.dispose(); old.dispose();
  await io.write(HUMANS, doc);
}
console.log(HUMANS, fs.statSync(HUMANS).size, 'bytes');
