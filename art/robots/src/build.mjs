import fs from 'node:fs';
import { build, meta, bind } from './model.mjs';
const OUT = new URL('../assets', import.meta.url).pathname;

/** One GLB: the game's joints, one skinned mesh node per entry, vertex colour with the material code in alpha. */
function write(file, entries) {
  const chunks = [], views = [], accessors = []; let offset = 0;
  const acc = (arr, type, comp, extra = {}) => {
    const buf = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength), pad = (4 - (buf.length % 4)) % 4;
    views.push({ buffer: 0, byteOffset: offset, byteLength: buf.length }); chunks.push(buf, Buffer.alloc(pad)); offset += buf.length + pad;
    accessors.push({ bufferView: views.length - 1, componentType: comp, count: arr.length / { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 }[type], type, ...extra });
    return accessors.length - 1;
  };
  const n = meta.joints.length;
  const nodes = meta.joints.map((name, j) => { const children = meta.parents.map((p, c) => (p === j ? c : -1)).filter((c) => c >= 0); return { name, translation: meta.restT[j], rotation: meta.restR[j], ...(children.length ? { children } : {}) }; });
  const ibm = new Float32Array(n * 16);
  for (let j = 0; j < n; j++) {
    const [x, y, z, w] = bind.wq[j], qi = [-x, -y, -z, w];
    const rot = (q, v) => { const [a, b, c, d] = q, t = [2 * (b * v[2] - c * v[1]), 2 * (c * v[0] - a * v[2]), 2 * (a * v[1] - b * v[0])]; return [v[0] + d * t[0] + b * t[2] - c * t[1], v[1] + d * t[1] + c * t[0] - a * t[2], v[2] + d * t[2] + a * t[1] - b * t[0]]; };
    ibm.set([...rot(qi, [1, 0, 0]), 0, ...rot(qi, [0, 1, 0]), 0, ...rot(qi, [0, 0, 1]), 0, ...rot(qi, bind.wp[j]).map((v) => -v), 1], j * 16);
  }
  const meshes = [];
  for (const e of entries) {
    const m = e.mesh, min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
    m.positions.forEach((v, i) => { min[i % 3] = Math.min(min[i % 3], v); max[i % 3] = Math.max(max[i % 3], v); });
    meshes.push({ name: e.name, extras: { ranges: m.ranges, limb: e.limb }, primitives: [{ attributes: { POSITION: acc(m.positions, 'VEC3', 5126, { min, max }), NORMAL: acc(m.normals, 'VEC3', 5126), COLOR_0: acc(m.colors, 'VEC4', 5126), JOINTS_0: acc(m.joints, 'VEC4', 5123), WEIGHTS_0: acc(m.weights, 'VEC4', 5126) }, indices: acc(m.indices, 'SCALAR', 5125) }] });
    nodes.push({ name: e.name, mesh: meshes.length - 1, skin: 0 });
  }
  const json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0, ...meshes.map((_, i) => n + i)] }], nodes, meshes, skins: [{ joints: meta.joints.map((_, j) => j), inverseBindMatrices: acc(ibm, 'MAT4', 5126) }], accessors, bufferViews: views, buffers: [{ byteLength: offset }] };
  let text = Buffer.from(JSON.stringify(json)); text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)]);
  const bin = Buffer.concat(chunks), head = Buffer.alloc(20), mid = Buffer.alloc(8);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + bin.length, 8); head.writeUInt32LE(text.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
  mid.writeUInt32LE(bin.length, 0); mid.writeUInt32LE(0x004e4942, 4);
  fs.writeFileSync(file, Buffer.concat([head, text, mid, bin]));
}
const report = {};
for (const level of ['near', 'mid', 'far']) {
  const entries = build(level);
  write(`${OUT}/robot-${level}.glb`, entries);
  const tris = Object.fromEntries(entries.map((e) => [e.name, e.mesh.indices.length / 3]));
  const worst = tris.body + Math.max(tris.face0, tris.face1, tris.face2) + Math.max(tris.kit0, tris.kit1, tris.kit2, tris.kit3);
  report[level] = { worst, ...tris, bytes: fs.statSync(`${OUT}/robot-${level}.glb`).size };
}
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1));
console.log(JSON.stringify(report));
