// Shared by the model scripts: runs a Sculta-Pipe script and packs its parts the way the game loads them
// (vertex colours, one mesh per group, metres). sculta-3d is GPL and used here at build time only; the game never imports it.
import fs from 'node:fs';
import { Document, NodeIO } from '@gltf-transform/core';
import { loadSculta } from 'sculta-3d';

const engine = await loadSculta();
const io = new NodeIO();

/**
 * Model space in scripts: millimetres, +X forward, +Y left, +Z up. Returns triangles per named part in game
 * glTF space (metres, +Z forward, +Y up, +X left), with the part's material colour.
 */
export async function solids(code) {
  const session = engine.createSession();
  const obs = session.eval(code, { strict: true });
  if (obs.error || obs.ok === false) throw new Error(JSON.stringify(obs.error ?? obs).slice(0, 800));
  const doc = await io.readBinary(session.exportSceneBytes('glb'));
  const out = {};
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const M = node.getWorldMatrix(), tris = [];
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION'), idx = prim.getIndices(), n = idx ? idx.getCount() : pos.getCount();
      const color = prim.getMaterial()?.getBaseColorFactor().slice(0, 3) ?? [0.1, 0.1, 0.1], mat = prim.getMaterial()?.getName() ?? '';
      const at = (k) => {
        const p = pos.getElement(idx ? idx.getScalar(k) : k, []);
        // Undo the exporter's Z-up to Y-up turn, then lay the gun along +Z.
        const x = M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], y = M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], z = M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14];
        return [-z, y, x];
      };
      for (let k = 0; k < n; k += 3) tris.push({ p: [at(k), at(k + 1), at(k + 2)], color, mat });
    }
    out[node.getName()] = tris;
  }
  return out;
}

/** Corner normals that stay sharp across edges steeper than `crease` degrees and smooth on round surfaces. */
export function shade(tris, crease = 32) {
  const key = (p) => p.map((v) => Math.round(v * 2e5)).join(), by = new Map(), cos = Math.cos((crease * Math.PI) / 180);
  const faces = [];
  for (const t of tris) {
    const [a, b, c] = t.p, u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n);
    if (l < 1e-12) continue;
    const f = { t, n: n.map((v) => v / l), area: l };
    faces.push(f);
    for (const p of t.p) { const k = key(p); if (!by.has(k)) by.set(k, []); by.get(k).push(f); }
  }
  return faces.map((f) => ({ ...f.t, n: f.t.p.map((p) => {
    const s = [0, 0, 0];
    for (const g of by.get(key(p))) if (g.n[0] * f.n[0] + g.n[1] * f.n[1] + g.n[2] * f.n[2] > cos) for (let i = 0; i < 3; i++) s[i] += g.n[i] * g.area;
    const l = Math.hypot(...s) || 1;
    return s.map((v) => v / l);
  }) }));
}

/** Write named triangle groups as one GLB, one mesh each. `color(t)` may return [r, g, b, a] per triangle, linear. */
export async function pack(file, groups, color = (t) => [...t.color, 1], crease = 32, bytes = false) {
  const doc = new Document(), buffer = doc.createBuffer(), scene = doc.createScene(), counts = {};
  const material = doc.createMaterial('vertex').setRoughnessFactor(0.6).setMetallicFactor(0.2);
  for (const [name, raw] of Object.entries(groups)) {
    const tris = shade(raw, crease), P = [], N = [], C = [], I = [], seen = new Map();
    for (const t of tris) {
      const c = color(t).map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255));
      t.p.forEach((p, i) => {
        const q = p.map(Math.fround), n = t.n[i].map((v) => Math.round(v * 127)), k = `${q}|${n}|${c}`;
        if (!seen.has(k)) { seen.set(k, P.length / 3); P.push(...q); N.push(...n, 0); C.push(...c); }
        I.push(seen.get(k));
      });
    }
    const acc = (type, array, norm = false) => doc.createAccessor().setType(type).setArray(array).setNormalized(norm).setBuffer(buffer);
    const N3 = new Float32Array(P.length);
    for (let i = 0, k = 0; i < N.length; i += 4) for (let j = 0; j < 3; j++) N3[k++] = N[i + j] / 127;
    scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(doc.createPrimitive()
      .setAttribute('POSITION', acc('VEC3', new Float32Array(P))).setAttribute('NORMAL', bytes ? acc('VEC4', new Int8Array(N), true) : acc('VEC3', N3))
      .setAttribute('COLOR_0', acc('VEC4', new Uint8Array(C), true))
      .setIndices(acc('SCALAR', P.length / 3 > 65535 ? new Uint32Array(I) : new Uint16Array(I))).setMaterial(material))));
    counts[name] = tris.length;
  }
  doc.getRoot().setDefaultScene(scene);
  fs.writeFileSync(file, await io.writeBinary(doc));
  return counts;
}
/**
 * The small form, for what is streamed: places as 16-bit steps of the model's own size (about a millimetre), directions as bytes,
 * and `mat(t)`, one number a corner, in the byte after them. Twelve bytes a corner instead of 28; the node holds the size and the middle.
 */
export function packSmall(file, groups, mat, crease = 32) {
  const nodes = [], meshes = [], accessors = [], bufferViews = [], bins = [], counts = {}; let at = 0;
  const view = (buf, more) => { bufferViews.push({ buffer: 0, byteOffset: at, byteLength: buf.length, ...more }); const pad = Buffer.alloc((4 - (buf.length % 4)) % 4); bins.push(buf, pad); at += buf.length + pad.length; return bufferViews.length - 1; };
  for (const [name, raw] of Object.entries(groups)) {
    const tris = shade(raw, crease), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], seen = new Map(), V = [], I = [];
    for (const t of tris) for (const p of t.p) p.forEach((v, i) => { lo[i] = Math.min(lo[i], v); hi[i] = Math.max(hi[i], v); });
    const mid = lo.map((v, i) => (v + hi[i]) / 2), size = Math.max(...hi.map((v, i) => v - mid[i])), low = [32767, 32767, 32767], high = [-32767, -32767, -32767];
    for (const t of tris) {
      const c = t.p.map((p, i) => { const q = p.map((v, k) => Math.round(((v - mid[k]) / size) * 32767)), n = t.n[i].map((v) => Math.round(v * 127)), key = `${q}|${n}|${mat(t)}`; if (!seen.has(key)) { seen.set(key, V.length); V.push([q, n, mat(t)]); q.forEach((v, k) => { low[k] = Math.min(low[k], v); high[k] = Math.max(high[k], v); }); } return seen.get(key); });
      // A sliver thinner than a step is nothing.
      if (c[0] !== c[1] && c[1] !== c[2] && c[0] !== c[2]) I.push(...c);
    }
    const v = Buffer.alloc(V.length * 12), wide = V.length > 65535, ix = Buffer.alloc(I.length * (wide ? 4 : 2));
    V.forEach(([q, n, m], i) => { q.forEach((a, k) => v.writeInt16LE(a, i * 12 + k * 2)); n.forEach((a, k) => v.writeInt8(a, i * 12 + 8 + k)); v.writeUInt8(m, i * 12 + 11); });
    I.forEach((a, i) => (wide ? ix.writeUInt32LE(a, i * 4) : ix.writeUInt16LE(a, i * 2)));
    const bv = view(v, { byteStride: 12, target: 34962 }), bi = view(ix, { target: 34963 }), n = accessors.length;
    accessors.push({ bufferView: bv, componentType: 5122, normalized: true, count: V.length, type: 'VEC3', min: low.map((a) => a / 32767), max: high.map((a) => a / 32767) }, { bufferView: bv, byteOffset: 8, componentType: 5120, normalized: true, count: V.length, type: 'VEC3' }, { bufferView: bi, componentType: wide ? 5125 : 5123, count: I.length, type: 'SCALAR' });
    meshes.push({ name, primitives: [{ attributes: { POSITION: n, NORMAL: n + 1 }, indices: n + 2 }] }); nodes.push({ name, mesh: meshes.length - 1, translation: mid.map((a) => +a.toFixed(5)), scale: [size, size, size] }); counts[name] = I.length / 3;
  }
  let json = JSON.stringify({ asset: { version: '2.0' }, extensionsUsed: ['KHR_mesh_quantization'], extensionsRequired: ['KHR_mesh_quantization'], scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes, meshes, accessors, bufferViews, buffers: [{ byteLength: at }] }); json += ' '.repeat((4 - (json.length % 4)) % 4);
  const head = Buffer.alloc(20), mid = Buffer.alloc(8); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + json.length + at, 8); head.writeUInt32LE(json.length, 12); head.writeUInt32LE(0x4e4f534a, 16); mid.writeUInt32LE(at, 0); mid.writeUInt32LE(0x004e4942, 4);
  fs.writeFileSync(file, Buffer.concat([head, Buffer.from(json), mid, ...bins]));
  return counts;
}
/** Preview from Sculta's own renderer. */
export function preview(code, file, view = 'iso', size = 700) {
  const session = engine.createSession();
  session.eval(code, { strict: true });
  fs.writeFileSync(file, session.exportScenePngBytes(size, view));
}
