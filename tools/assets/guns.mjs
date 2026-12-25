// Builds client/public/assets/guns/{rifle,pistol,shotgun}.glb + guns.json from the Quaternius OBJ pack.
// Run from the repo root: node tools/assets/guns.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PACK = path.join(ROOT, 'Ultimate Gun Pack by Quaternius');
const OUT = path.join(ROOT, 'client/public/assets/guns');

// Linear RGB (glTF vertex colours are linear).
const BLACK = [0.012, 0.012, 0.013];
const GUNMETAL = [0.028, 0.029, 0.031];
const DARK_GREY = [0.05, 0.052, 0.054];
const FDE = [0.235, 0.163, 0.086];
const FDE_DARK = [0.13, 0.09, 0.05];

// ---------- OBJ ----------
function loadObj(name) {
  const V = [];
  const faces = [];
  let mat = '';
  for (const line of fs.readFileSync(path.join(PACK, 'OBJ', `${name}.obj`), 'utf8').split(/\r?\n/)) {
    const p = line.trim().split(/\s+/);
    if (p[0] === 'v') V.push(p.slice(1, 4).map(Number));
    else if (p[0] === 'usemtl') mat = p[1];
    else if (p[0] === 'f') faces.push({ i: p.slice(1).map((s) => parseInt(s, 10) - 1), mat });
  }
  // Connected components (vertices welded by position).
  const key = new Map();
  const rep = V.map((v) => {
    const k = v.map((c) => c.toFixed(4)).join();
    if (!key.has(k)) key.set(k, key.size);
    return key.get(k);
  });
  const parent = [...Array(key.size).keys()];
  const find = (a) => { while (parent[a] !== a) a = parent[a] = parent[parent[a]]; return a; };
  for (const f of faces) for (const j of f.i.slice(1)) parent[find(rep[j])] = find(rep[f.i[0]]);
  const comps = new Map();
  for (const f of faces) {
    const id = find(rep[f.i[0]]);
    if (!comps.has(id)) comps.set(id, { faces: [], mats: new Set(), min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] });
    const c = comps.get(id);
    c.faces.push(f);
    c.mats.add(f.mat);
    for (const j of f.i) for (let k = 0; k < 3; k++) {
      c.min[k] = Math.min(c.min[k], V[j][k]);
      c.max[k] = Math.max(c.max[k], V[j][k]);
    }
  }
  return { V, comps: [...comps.values()] };
}

// Ear-clipping in the face plane, so concave n-gons triangulate correctly.
function triangulate(pts) {
  const n = [0, 0, 0];
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length];
    n[0] += (a[1] - b[1]) * (a[2] + b[2]);
    n[1] += (a[2] - b[2]) * (a[0] + b[0]);
    n[2] += (a[0] - b[0]) * (a[1] + b[1]);
  });
  const drop = [0, 1, 2].reduce((m, k) => (Math.abs(n[k]) > Math.abs(n[m]) ? k : m), 0);
  const u = (drop + 1) % 3, v = (drop + 2) % 3, s = Math.sign(n[drop]) || 1;
  const cross = (a, b, c) => s * ((b[u] - a[u]) * (c[v] - a[v]) - (b[v] - a[v]) * (c[u] - a[u]));
  const idx = pts.map((_, i) => i);
  const out = [];
  while (idx.length > 3) {
    let found = false;
    for (let i = 0; i < idx.length && !found; i++) {
      const [ia, ib, ic] = [idx[(i + idx.length - 1) % idx.length], idx[i], idx[(i + 1) % idx.length]];
      const a = pts[ia], b = pts[ib], c = pts[ic];
      if (cross(a, b, c) <= 1e-12) continue;
      if (idx.some((j) => j !== ia && j !== ib && j !== ic &&
        cross(a, b, pts[j]) > 1e-12 && cross(b, c, pts[j]) > 1e-12 && cross(c, a, pts[j]) > 1e-12)) continue;
      out.push([a, b, c]);
      idx.splice(i, 1);
      found = true;
    }
    if (!found) break; // degenerate remainder: fan it
  }
  for (let i = 2; i < idx.length; i++) out.push([pts[idx[0]], pts[idx[i - 1]], pts[idx[i]]]);
  return out;
}

// ---------- procedural parts (source units, +X forward, +Y up, +Z right) ----------
const quad = (a, b, c, d) => [[a, b, c], [a, c, d]];

// Closed prism: convex polygon `poly` in (x,y), extruded from z0 to z1.
function prismZ(poly, z0, z1) {
  let area = 0;
  poly.forEach(([x, y], i) => { const [X, Y] = poly[(i + 1) % poly.length]; area += x * Y - X * y; });
  const p = area > 0 ? poly : [...poly].reverse();
  const t = [];
  for (let i = 2; i < p.length; i++) {
    t.push([[...p[0], z1], [...p[i - 1], z1], [...p[i], z1]]);
    t.push([[...p[0], z0], [...p[i], z0], [...p[i - 1], z0]]);
  }
  p.forEach((a, i) => {
    const b = p[(i + 1) % p.length];
    t.push(...quad([...a, z0], [...b, z0], [...b, z1], [...a, z1]));
  });
  return t;
}
const box = (x0, x1, y0, y1, z0, z1) => prismZ([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], z0, z1);

// Rear aperture ring, axis along X, centred at (y, z=0).
function ring(x0, x1, y, rIn, rOut, seg = 12) {
  const t = [];
  const p = (x, r, i) => {
    const a = (i / seg) * Math.PI * 2;
    return [x, y + r * Math.sin(a), r * Math.cos(a)];
  };
  for (let i = 0; i < seg; i++) {
    const j = i + 1;
    t.push(...quad(p(x0, rOut, i), p(x0, rOut, j), p(x1, rOut, j), p(x1, rOut, i))); // outer
    t.push(...quad(p(x0, rIn, i), p(x1, rIn, i), p(x1, rIn, j), p(x0, rIn, j))); // inner
    t.push(...quad(p(x0, rIn, i), p(x0, rIn, j), p(x0, rOut, j), p(x0, rOut, i))); // back
    t.push(...quad(p(x1, rIn, i), p(x1, rOut, i), p(x1, rOut, j), p(x1, rIn, j))); // front
  }
  // Fix winding so every face points away from the ring's solid.
  return t.map((tri) => {
    const [a, b, c] = tri;
    const u = b.map((q, k) => q - a[k]), v = c.map((q, k) => q - a[k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const m = [0, 1, 2].map((k) => (a[k] + b[k] + c[k]) / 3);
    const r = Math.hypot(m[1] - y, m[2]) || 1;
    const rm = (rIn + rOut) / 2;
    const core = [(x0 + x1) / 2, y + ((m[1] - y) / r) * rm, (m[2] / r) * rm];
    const d = n.reduce((s, q, k) => s + q * (m[k] - core[k]), 0);
    return d < 0 ? [a, c, b] : tri;
  });
}

// ---------- gun definitions ----------
const near = (c, x0, x1, y0, y1) =>
  Math.abs(c.min[0] - x0) < 0.02 && Math.abs(c.max[0] - x1) < 0.02 &&
  Math.abs(c.min[1] - y0) < 0.02 && Math.abs(c.max[1] - y1) < 0.02;

const GUNS = {
  rifle: {
    model: 'AssaultRifle2_1',
    length: 0.84,
    origin: [-0.02, 0.01],
    isMag: (c) => near(c, 0.648, 1.197, -0.718, 0.363),
    color(c, mat, m) {
      if (near(c, -1.56, -0.223, -0.051, 0.783)) return mat === 'Main' ? FDE : BLACK; // stock
      if (near(c, -0.317, 0.242, -0.293, 0.328)) return mat === 'Main' ? FDE : FDE_DARK; // pistol grip
      if (c.max[0] > 3.5 && m[0] > 1.15 && m[0] < 2.31) return mat === 'Main' ? FDE : FDE_DARK; // handguard
      if (this.isMag(c)) return mat === 'Main' ? GUNMETAL : BLACK;
      return mat === 'MainLight' ? DARK_GREY : mat === 'Main' ? GUNMETAL : BLACK;
    },
    sightY: 1.07,
    extra: () => ({
      body: [
        { tris: ring(0.07, 0.14, 1.07, 0.065, 0.12), color: BLACK },
        { tris: box(0.04, 0.17, 0.93, 0.965, -0.07, 0.07), color: BLACK },
      ],
    }),
    points: {
      muzzle: [3.609, null, 0], sight: [0.07, 1.07, 0], frontSight: [2.58, 1.07, 0],
      foregrip: [1.75, 0.47, 0], mag: [0.99, -0.6, 0], // centre of the slanted floor plate
      eject: [0.87, 0.61, 0.125], stock: null,
    },
  },
  pistol: {
    model: 'Pistol_1',
    length: 0.19,
    origin: [0.0, 0.0],
    isMag: () => false, // the pack has no separate pistol magazine: one is built below
    color(c, mat) {
      if (near(c, -0.311, 1.457, 0.423, 0.704)) return mat === 'Black' ? GUNMETAL : BLACK; // slide
      if (near(c, -0.34, 1.372, -0.408, 0.429)) return mat === 'DarkMetal' ? FDE : FDE_DARK; // frame
      if (mat === 'DarkWood') return BLACK; // grip panels
      if (mat === 'Metal') return DARK_GREY;
      return BLACK;
    },
    sightY: 0.778,
    // Raise the factory sights so the post tip and notch ears share one level sight line.
    edit(c, v) {
      if (c.max[1] > 0.72 && c.min[1] > 0.68 && v[1] > 0.72) return [v[0], 0.778, v[2]];
      return v;
    },
    extra: () => {
      // Magazine hidden inside the raked grip, with a floor plate showing underneath.
      const cx = (y) => 0.206 * y - 0.015;
      return {
        mag: [
          { tris: prismZ([[cx(-0.39) - 0.11, -0.39], [cx(-0.39) + 0.11, -0.39], [cx(0.3) + 0.1, 0.3], [cx(0.3) - 0.1, 0.3]], -0.07, 0.07), color: GUNMETAL },
          { tris: prismZ([[cx(-0.45) - 0.17, -0.45], [cx(-0.45) + 0.16, -0.45], [cx(-0.39) + 0.17, -0.39], [cx(-0.39) - 0.18, -0.39]], -0.12, 0.12), color: BLACK },
        ],
      };
    },
    points: {
      muzzle: [1.48, 0.58, 0], sight: [-0.13, 0.778, 0], frontSight: [1.29, 0.778, 0],
      foregrip: [0.14, -0.08, 0], mag: [-0.11, -0.45, 0], eject: [0.87, 0.66, 0.15], stock: [-0.34, 0.45, 0],
    },
  },
  shotgun: {
    model: 'Shotgun_1',
    length: 0.95,
    origin: [0.005, -0.025],
    isMag: (c) => near(c, 1.716, 2.749, -0.098, 0.168), // pump fore-end
    // Drop the external hammer and the tiny bead; both are replaced by ghost-ring sights.
    drop: (c) => near(c, 0.18, 0.308, 0.188, 0.419) || near(c, 3.251, 3.353, 0.315, 0.396),
    color(c, mat) {
      if (this.isMag(c)) return FDE;
      if (near(c, -1.414, 0.324, -0.524, 0.281)) return mat === 'LightMetal' ? FDE : FDE_DARK; // stock
      if (mat === 'LightMetal') return DARK_GREY;
      if (mat === 'DarkMetal' && near(c, 0.298, 1.276, -0.089, 0.35)) return BLACK; // ejection port
      if (mat === 'DarkMetal' || mat === 'Metal') return GUNMETAL;
      return BLACK;
    },
    sightY: 0.45,
    extra: () => ({
      body: [
        { tris: ring(0.43, 0.49, 0.45, 0.055, 0.095), color: BLACK },
        { tris: box(0.4, 0.52, 0.335, 0.362, -0.075, 0.075), color: BLACK },
        { tris: box(3.27, 3.33, 0.33, 0.45, -0.014, 0.014), color: BLACK },
        { tris: box(3.22, 3.38, 0.335, 0.362, -0.035, 0.035), color: BLACK },
      ],
    }),
    points: {
      muzzle: [3.801, 0.2545, 0], sight: [0.43, 0.45, 0], frontSight: [3.3, 0.45, 0],
      foregrip: [2.23, -0.098, 0], mag: [2.23, -0.098, 0], // mag = underside of the sliding fore-end
      eject: [0.98, 0.19, 0.12], stock: null,
    },
  },
};

// ---------- build ----------
const mean = (pts) => [0, 1, 2].map((k) => pts.reduce((s, p) => s + p[k], 0) / pts.length);

function build(name, def) {
  const { V, comps } = loadObj(def.model);
  const parts = { body: [], mag: [] }; // {p:[3], c}
  for (const c of comps) {
    if (def.drop?.(c)) continue;
    const dest = def.isMag(c) ? parts.mag : parts.body;
    for (const f of c.faces) {
      const pts = f.i.map((j) => (def.edit ? def.edit(c, V[j]) : V[j]));
      for (const p of triangulate(pts)) dest.push({ p, c: def.color(c, f.mat, mean(p)) });
    }
  }
  for (const [part, list] of Object.entries(def.extra()))
    for (const e of list) for (const p of e.tris) parts[part].push({ p, c: e.color });

  const all = [...parts.body, ...parts.mag].flatMap((t) => t.p);
  const minX = Math.min(...all.map((p) => p[0])), maxX = Math.max(...all.map((p) => p[0]));
  const s = def.length / (maxX - minX);
  const [ox, oy] = def.origin;
  // +X forward / +Y up / +Z right  ->  +Z forward / +Y up / -X right (proper rotation).
  const xf = (p) => [(0 - p[2]) * s, (p[1] - oy) * s, (p[0] - ox) * s];

  const doc = new Document();
  const buffer = doc.createBuffer();
  const material = doc.createMaterial(`${name}_vcol`).setBaseColorFactor([1, 1, 1, 1])
    .setMetallicFactor(0.15).setRoughnessFactor(0.6);
  const scene = doc.createScene(name);
  doc.getRoot().setDefaultScene(scene);
  const bbox = { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] };
  let triCount = 0;
  for (const [part, tris] of Object.entries(parts)) {
    const pos = [], nrm = [], col = [], idx = [], seen = new Map();
    for (const t of tris) {
      const [a, b, c] = t.p.map(xf).map((p) => p.map(Math.fround));
      const u = b.map((q, k) => q - a[k]), v = c.map((q, k) => q - a[k]);
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const len = Math.hypot(...n);
      if (len < 1e-10) continue;
      const nn = n.map((q) => Math.fround(q / len));
      const rgba = [...t.c.map((q) => Math.round(q * 255)), 255];
      triCount++;
      for (const p of [a, b, c]) {
        const k = `${p}|${nn.map((q) => q.toFixed(4))}|${rgba}`;
        if (!seen.has(k)) {
          seen.set(k, pos.length / 3);
          pos.push(...p); nrm.push(...nn); col.push(...rgba);
          for (let i = 0; i < 3; i++) {
            bbox.min[i] = Math.min(bbox.min[i], p[i]);
            bbox.max[i] = Math.max(bbox.max[i], p[i]);
          }
        }
        idx.push(seen.get(k));
      }
    }
    if (pos.length / 3 > 65535) throw new Error('too many vertices for u16');
    const acc = (type, array, normalized = false) =>
      doc.createAccessor().setType(type).setArray(array).setNormalized(normalized).setBuffer(buffer);
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', acc('VEC3', new Float32Array(pos)))
      .setAttribute('NORMAL', acc('VEC3', new Float32Array(nrm)))
      .setAttribute('COLOR_0', acc('VEC4', new Uint8Array(col), true))
      .setIndices(acc('SCALAR', new Uint16Array(idx)))
      .setMaterial(material);
    scene.addChild(doc.createNode(part).setMesh(doc.createMesh(part).addPrimitive(prim)));
  }

  // Attachment points, in source units, then converted.
  const P = { ...def.points };
  const rear = all.filter((p) => p[0] < minX + 0.12);
  P.stock ??= [minX, (Math.min(...rear.map((p) => p[1])) + Math.max(...rear.map((p) => p[1]))) / 2, 0];
  if (P.muzzle[1] === null) {
    const front = all.filter((p) => p[0] > maxX - 0.01);
    P.muzzle = [maxX, (Math.min(...front.map((p) => p[1])) + Math.max(...front.map((p) => p[1]))) / 2, 0];
  }
  const round = (p) => p.map((q) => Math.round(q * 1e4) / 1e4 + 0);
  const info = {};
  for (const k of ['muzzle', 'sight', 'frontSight']) info[k] = round(xf(P[k]));
  info.grip = [0, 0, 0];
  for (const k of ['foregrip', 'mag', 'eject', 'stock']) info[k] = round(xf(P[k]));
  return { doc, info, bbox, triCount };
}

fs.mkdirSync(OUT, { recursive: true });
const io = new NodeIO();
const json = {};
for (const [name, def] of Object.entries(GUNS)) {
  const { doc, info, bbox, triCount } = build(name, def);
  await io.write(path.join(OUT, `${name}.glb`), doc);
  json[name] = info;
  console.log(name, def.model, `${triCount} tris`, 'min', bbox.min.map((q) => q.toFixed(3)).join(' '), 'max', bbox.max.map((q) => q.toFixed(3)).join(' '));
}
fs.writeFileSync(path.join(OUT, 'guns.json'), JSON.stringify(json, null, 2) + '\n');
fs.copyFileSync(path.join(PACK, 'License.txt'), path.join(OUT, 'LICENSE.txt'));
