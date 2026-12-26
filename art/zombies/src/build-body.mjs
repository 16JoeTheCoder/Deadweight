// Turns primitives into coloured, skinned, simplified meshes.
const { MeshoptSimplifier } = await import(`${process.env.DZ_MODULES ?? new URL("../../../node_modules/", import.meta.url).pathname}meshoptimizer/index.js`);
import { V } from './rig.mjs';
import { mesh, normalAt, weights, field, near, noise, fbm } from './sdf.mjs';
await MeshoptSimplifier.ready;

/** Simplify to about `tris`, keeping colour seams. */
export function simplify(m, tris) {
  if (m.indices.length / 3 <= tris) return m;
  const [ind] = MeshoptSimplifier.simplifyWithAttributes(m.indices, m.positions, 3, m.colors, 3, [0.08, 0.08, 0.08], null, Math.round(tris) * 3, 1, []);
  return compact({ ...m, indices: ind });
}
/** Drop unused vertices. */
export function compact(m) {
  const map = new Int32Array(m.positions.length / 3).fill(-1); let n = 0; const order = [];
  const indices = Uint32Array.from(m.indices, (i) => { if (map[i] < 0) { map[i] = n++; order.push(i); } return map[i]; });
  const pick = (a, k) => { const o = new a.constructor(n * k); order.forEach((v, i) => { for (let c = 0; c < k; c++) o[i * k + c] = a[v * k + c]; }); return o; };
  return { positions: pick(m.positions, 3), normals: pick(m.normals, 3), colors: pick(m.colors, 3), joints: pick(m.joints, 4), weights: pick(m.weights, 4), indices };
}
export function merge(list) {
  let v = 0, i = 0;
  for (const m of list) { v += m.positions.length / 3; i += m.indices.length; }
  const out = { positions: new Float32Array(v * 3), normals: new Float32Array(v * 3), colors: new Float32Array(v * 3), joints: new Uint16Array(v * 4), weights: new Float32Array(v * 4), indices: new Uint32Array(i) };
  let bv = 0, bi = 0;
  for (const m of list) {
    for (const k of ['positions', 'normals', 'colors']) out[k].set(m[k], bv * 3);
    for (const k of ['joints', 'weights']) out[k].set(m[k], bv * 4);
    m.indices.forEach((x, q) => { out.indices[bi + q] = x + bv; });
    bv += m.positions.length / 3; bi += m.indices.length;
  }
  return out;
}
/**
 * One surface from prims. colour(p, n, cap) returns linear RGB. `cap` marks torn faces.
 * Baked ambient occlusion goes into the colour.
 */
export function surface(list, voxel, colour, tris, clip = null, box = null) {
  const raw = mesh(list, voxel, clip, box);
  const n = raw.positions.length / 3;
  const m = { ...raw, normals: new Float32Array(n * 3), colors: new Float32Array(n * 3), joints: new Uint16Array(n * 4), weights: new Float32Array(n * 4) };
  for (let i = 0; i < n; i++) {
    const p = [m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2]];
    const close = near(list, p, 0.14);
    const nor = normalAt(close, clip, ...p);
    const cap = !!clip && clip(...p) > field(close, ...p) - 0.002;
    let ao = 1;
    if (!cap) for (const [h, w] of [[0.015, 0.3], [0.045, 0.25], [0.11, 0.2]]) { const q = V.add(p, V.mul(nor, h)); ao -= w * Math.min(1, Math.max(0, (h - field(close, ...q)) / h)); }
    const c = colour(p, nor, cap);
    const { j, w } = weights(close, p);
    m.normals.set(nor, i * 3); m.colors.set(V.mul(c, Math.max(0.3, ao)), i * 3); m.joints.set(j, i * 4); m.weights.set(w, i * 4);
  }
  return tris ? simplify(m, tris) : m;
}
/** A hard detail (tooth, claw, bone spur) from triangles, rigid on one bone. */
export function rigid(tris, bone, colour) {
  const pos = [], nor = [], col = [];
  for (const [a, b, c] of tris) {
    const f = V.norm(V.cross(V.sub(b, a), V.sub(c, a)));
    for (const p of [a, b, c]) { pos.push(...p); nor.push(...f); col.push(...colour(p)); }
  }
  const seen = new Map(), P = [], N = [], C = [], I = [];
  for (let i = 0; i < pos.length; i += 3) { const key = `${pos[i].toFixed(5)},${pos[i + 1].toFixed(5)},${pos[i + 2].toFixed(5)}`; let v = seen.get(key); if (v === undefined) { v = P.length / 3; seen.set(key, v); P.push(pos[i], pos[i + 1], pos[i + 2]); N.push(0, 0, 0); C.push(col[i], col[i + 1], col[i + 2]); } for (let k = 0; k < 3; k++) N[v * 3 + k] += nor[i + k]; I.push(v); }
  for (let i = 0; i < N.length; i += 3) N.splice(i, 3, ...V.norm([N[i], N[i + 1], N[i + 2]]));
  const n = P.length / 3;
  return { positions: Float32Array.from(P), normals: Float32Array.from(N), colors: Float32Array.from(C), joints: Uint16Array.from({ length: n * 4 }, (_, i) => (i % 4 === 0 ? bone : 0)), weights: Float32Array.from({ length: n * 4 }, (_, i) => (i % 4 === 0 ? 1 : 0)), indices: Uint32Array.from(I) };
}
/** Torn cloth: the skin's own triangles pushed out, kept where `keep` says, both faces. Inherits the skinning. */
export function rags(m, keep, offset, colour, tris = 0) {
  const n = m.positions.length / 3, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const p = [m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2]], nr = [m.normals[i * 3], m.normals[i * 3 + 1], m.normals[i * 3 + 2]];
    const fold = Math.max(0, fbm([p[0] * 0.8, p[1] * 3.2, p[2] * 0.8], 17) - 0.45) * 1.9;
    const q = V.add(p, V.mul(nr, offset * (0.7 + fold * 1.6)));
    pos.set(q, i * 3); col.set(colour(p), i * 3);
  }
  let ind = [];
  for (let t = 0; t < m.indices.length; t += 3) {
    const a = m.indices[t], b = m.indices[t + 1], c = m.indices[t + 2];
    const mid = [0, 1, 2].map((k) => (m.positions[a * 3 + k] + m.positions[b * 3 + k] + m.positions[c * 3 + k]) / 3);
    if (keep(mid)) ind.push(a, b, c);
  }
  if (!ind.length) return compact({ positions: pos, normals: m.normals, colors: col, joints: m.joints, weights: m.weights, indices: new Uint32Array(0) });
  if (tris && ind.length / 3 > tris) ind = Array.from(MeshoptSimplifier.simplifyWithAttributes(Uint32Array.from(ind), pos, 3, col, 3, [0.05, 0.05, 0.05], null, Math.round(tris) * 3, 1, [])[0]);
  const back = new Uint32Array(ind.length);
  for (let t = 0; t < ind.length; t += 3) { back[t] = ind[t] + n; back[t + 1] = ind[t + 2] + n; back[t + 2] = ind[t + 1] + n; }
  const twice = (a, k, flip) => { const o = new a.constructor(a.length * 2); o.set(a, 0); o.set(flip ? a.map((v) => -v) : a, a.length); return o; };
  const outer = { positions: twice(pos), normals: twice(m.normals, 3, true), colors: twice(col), joints: twice(m.joints), weights: twice(m.weights), indices: Uint32Array.from([...ind, ...back]) };
  return compact(outer);
}
