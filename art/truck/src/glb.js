// Nodes of flat-shaded, vertex-coloured geometry to GLB. X is negated, as the game's readGlb mirrors it back. Colours are sRGB (load raw).
import fs from 'node:fs';
export function writeGlb(file, parts, extras = {}) {
  const views = [], accessors = [], chunks = []; let off = 0;
  const view = (buf, stride) => { const pad = (4 - buf.length % 4) % 4; views.push({ buffer: 0, byteOffset: off, byteLength: buf.length, ...(stride ? { byteStride: stride } : {}) }); chunks.push(buf, Buffer.alloc(pad)); off += buf.length + pad; return views.length - 1; };
  const nodes = [], meshes = []; let tris = 0;
  for (const p of parts) if (p.shift) { for (let i = 0; i < p.p.length; i++) p.p[i] += p.shift[i % 3]; p.pivot = p.pivot.map((x, k) => x + p.shift[k]); }
  const byName = new Map(parts.map((p, i) => [p.name, i]));
  for (const part of parts) {
    const map = new Map(), pos = [], nor = [], col = [], idx = [];
    for (let v = 0; v < part.p.length / 3; v++) {
      const p = [0, 1, 2].map((k) => (part.p[v * 3 + k] - part.pivot[k]) * (k ? 1 : -1));
      const n = [0, 1, 2].map((k) => Math.round(part.n[v * 3 + k] * 127 * (k ? 1 : -1)));
      const c = [0, 1, 2, 3].map((k) => Math.round(Math.min(1, part.c[v * 4 + k]) * 255));
      const key = p.map((x) => x.toFixed(4)) + '|' + n + '|' + c;
      let i = map.get(key);
      if (i === undefined) { i = map.size; map.set(key, i); pos.push(...p); nor.push(...n, 0); col.push(...c); }
      idx.push(i);
    }
    tris += idx.length / 3;
    const parent = part.o.parent ? parts[byName.get(part.o.parent)] : null;
    const t = part.pivot.map((x, k) => (x - (parent ? parent.pivot[k] : 0)) * (k ? 1 : -1));
    const node = { name: part.name, translation: t, extras: { ...part.o } };
    if (part.o.ry) node.rotation = [0, Math.sin(-part.o.ry / 2), 0, Math.cos(-part.o.ry / 2)];
    if (idx.length) {
      const min = [0, 1, 2].map((k) => pos.reduce((m, x, i) => (i % 3 === k ? Math.min(m, x) : m), 1e9)), max = [0, 1, 2].map((k) => pos.reduce((m, x, i) => (i % 3 === k ? Math.max(m, x) : m), -1e9));
      const acc = (o) => { accessors.push(o); return accessors.length - 1; };
      const I = map.size > 65535 ? Uint32Array.from(idx) : Uint16Array.from(idx);
      meshes.push({ name: part.name, primitives: [{ attributes: {
        POSITION: acc({ bufferView: view(Buffer.from(Float32Array.from(pos).buffer)), componentType: 5126, count: map.size, type: 'VEC3', min, max }),
        NORMAL: acc({ bufferView: view(Buffer.from(Int8Array.from(nor).buffer), 4), componentType: 5120, normalized: true, count: map.size, type: 'VEC3' }),
        COLOR_0: acc({ bufferView: view(Buffer.from(Uint8Array.from(col).buffer)), componentType: 5121, normalized: true, count: map.size, type: 'VEC4' }),
      }, indices: acc({ bufferView: view(Buffer.from(I.buffer)), componentType: I.BYTES_PER_ELEMENT === 2 ? 5123 : 5125, count: idx.length, type: 'SCALAR' }) }] });
      node.mesh = meshes.length - 1;
    }
    nodes.push(node);
  }
  parts.forEach((p, i) => { if (p.o.parent) (nodes[byName.get(p.o.parent)].children ??= []).push(i); });
  const json = { asset: { version: '2.0', generator: 'deadweight-truck' }, extensionsUsed: ['KHR_mesh_quantization'], extensionsRequired: ['KHR_mesh_quantization'], scene: 0,
    scenes: [{ nodes: parts.map((p, i) => (p.o.parent ? -1 : i)).filter((i) => i >= 0), extras }], nodes, meshes, accessors, bufferViews: views, buffers: [{ byteLength: off }] };
  let text = Buffer.from(JSON.stringify(json)); text = Buffer.concat([text, Buffer.alloc((4 - text.length % 4) % 4, 32)]);
  const bin = Buffer.concat(chunks), head = Buffer.alloc(20), mid = Buffer.alloc(8);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + bin.length, 8); head.writeUInt32LE(text.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
  mid.writeUInt32LE(bin.length, 0); mid.writeUInt32LE(0x004e4942, 4);
  const buf = Buffer.concat([head, text, mid, bin]); fs.writeFileSync(file, buf); return { tris, bytes: buf.length };
}
