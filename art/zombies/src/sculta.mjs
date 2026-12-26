// Hard details are modelled with Sculta (the same GPL engine the game's guns use, build time only): teeth, claws, broken bone.
const { loadSculta } = await import(`${process.env.DZ_MODULES ?? new URL("../../../node_modules/", import.meta.url).pathname}sculta-3d/lib/index.mjs`);
import fs from 'node:fs';
const engine = await loadSculta();
const SCRIPT = `
tooth = cone(0.5, 0.06, 2.4, segs=6) | move(0, 0, 1.2) | subsurf(1, crease=true)
claw = cone(0.55, 0.36, 1.1, segs=6) | move(0, 0, 0.55) | add(cone(0.36, 0.03, 1.5, segs=6) | rot(28, 0, 0) | move(0, -0.33, 1.7))
spur = cyl(1.0, 2.2, segs=9) | cut(cyl(0.55, 3, segs=9)) | cut(box(3, 3, 1.6, at=(0.3, 0, 1.5)) | rot(0, 34, 0)) | cut(box(3, 3, 1.4, at=(-0.9, 0.5, 1.4)) | rot(30, -28, 0))
`;
const s = engine.createSession();
const obs = s.eval(SCRIPT, { strict: false });
if (obs.error || obs.ok === false) throw new Error(JSON.stringify(obs.error ?? obs).slice(0, 600));
const glb = Buffer.from(s.exportSceneBytes('glb'));
const n = glb.readUInt32LE(12), json = JSON.parse(glb.subarray(20, 20 + n)), bin = 28 + n;
const read = (i) => {
  const a = json.accessors[i], v = json.bufferViews[a.bufferView], at = bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), k = a.type === 'VEC3' ? 3 : 1;
  const size = a.componentType === 5123 ? 2 : 4, stride = v.byteStride ?? k * size;
  return Array.from({ length: a.count }, (_, e) => Array.from({ length: k }, (_, c) => a.componentType === 5126 ? glb.readFloatLE(at + e * stride + c * size) : a.componentType === 5123 ? glb.readUInt16LE(at + e * stride) : glb.readUInt32LE(at + e * stride)));
};
/** Triangles per part, in Sculta's Z-up units (the exporter's Y-up turn undone). */
export const parts = {};
for (const node of json.nodes) if (node.mesh !== undefined) {
  const tris = [];
  for (const p of json.meshes[node.mesh].primitives) {
    const pos = read(p.attributes.POSITION).map(([x, y, z]) => [x, -z, y]), idx = p.indices === undefined ? pos.map((_, i) => i) : read(p.indices).map((e) => e[0]);
    for (let i = 0; i < idx.length; i += 3) tris.push([pos[idx[i]], pos[idx[i + 1]], pos[idx[i + 2]]]);
  }
  parts[node.name.split('/').pop()] = tris;
}
