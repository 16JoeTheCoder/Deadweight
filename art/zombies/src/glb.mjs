// A small GLB writer: one skinned mesh with limb ranges (the game's format), joints and clips.
import fs from 'node:fs';
import { V, Q } from './rig.mjs';

/** skel: {names, parents, restT, restR, bind:{wq,wp}}; clips: [{name, duration, frames, times?, tracks:[{node, path, values}]}] */
export function writeGlb(file, mesh, skel, clips = [], extras = {}) {
  const chunks = [], views = [], accessors = []; let offset = 0;
  const acc = (arr, type, comp, extra = {}) => {
    const buf = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength), pad = (4 - (buf.length % 4)) % 4;
    views.push({ buffer: 0, byteOffset: offset, byteLength: buf.length }); chunks.push(buf, Buffer.alloc(pad)); offset += buf.length + pad;
    const k = { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
    accessors.push({ bufferView: views.length - 1, componentType: comp, count: arr.length / k, type, ...extra });
    return accessors.length - 1;
  };
  const minmax = (a, k) => { const min = Array(k).fill(1e9), max = Array(k).fill(-1e9); a.forEach((v, i) => { min[i % k] = Math.min(min[i % k], v); max[i % k] = Math.max(max[i % k], v); }); return { min, max }; };
  const n = skel.names.length;
  const nodes = skel.names.map((name, j) => ({ name, translation: skel.restT[j], rotation: skel.restR[j], children: skel.parents.map((p, c) => (p === j ? c : -1)).filter((c) => c >= 0) }));
  nodes.forEach((x) => { if (!x.children.length) delete x.children; });
  const ibm = new Float32Array(n * 16);
  for (let j = 0; j < n; j++) {
    const qi = Q.inv(skel.bind.wq[j]), x = Q.rot(qi, [1, 0, 0]), y = Q.rot(qi, [0, 1, 0]), z = Q.rot(qi, [0, 0, 1]), t = V.mul(Q.rot(qi, skel.bind.wp[j]), -1);
    ibm.set([...x, 0, ...y, 0, ...z, 0, ...t, 1], j * 16);
  }
  const prim = { attributes: {
    POSITION: acc(mesh.positions, 'VEC3', 5126, minmax(mesh.positions, 3)), NORMAL: acc(mesh.normals, 'VEC3', 5126), COLOR_0: acc(mesh.colors, 'VEC3', 5126),
    JOINTS_0: acc(Uint16Array.from(mesh.joints), 'VEC4', 5123), WEIGHTS_0: acc(mesh.weights, 'VEC4', 5126),
  }, indices: acc(mesh.indices, 'SCALAR', 5125), material: 0 };
  nodes.push({ name: extras.name ?? 'body', mesh: 0, skin: 0 });
  const animations = clips.map((c) => {
    const times = Float32Array.from({ length: c.frames }, (_, f) => (f / (c.frames - 1)) * c.duration);
    const input = acc(times, 'SCALAR', 5126, { min: [0], max: [c.duration] }), samplers = [], channels = [];
    for (const t of c.tracks) {
      samplers.push({ input, output: acc(t.values, t.path === 'rotation' ? 'VEC4' : 'VEC3', 5126) });
      channels.push({ sampler: samplers.length - 1, target: { node: t.node, path: t.path } });
    }
    return { name: c.name, samplers, channels };
  });
  const json = { asset: { version: '2.0', generator: 'deadweight-zombies' }, scene: 0, scenes: [{ nodes: [n, ...skel.parents.map((p, j) => (p < 0 ? j : -1)).filter((j) => j >= 0)] }], nodes,
    meshes: [{ name: extras.name ?? 'body', extras: { ranges: mesh.ranges }, primitives: [prim] }], skins: [{ joints: skel.names.map((_, j) => j), inverseBindMatrices: acc(ibm, 'MAT4', 5126) }],
    materials: [{ name: 'flesh', pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.75 } }], ...(animations.length ? { animations } : {}), accessors, bufferViews: views, buffers: [{ byteLength: offset }] };
  let text = Buffer.from(JSON.stringify(json)); text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)]);
  const bin = Buffer.concat(chunks), head = Buffer.alloc(20), mid = Buffer.alloc(8);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + bin.length, 8); head.writeUInt32LE(text.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
  mid.writeUInt32LE(bin.length, 0); mid.writeUInt32LE(0x004e4942, 4);
  fs.writeFileSync(file, Buffer.concat([head, text, mid, bin]));
}
