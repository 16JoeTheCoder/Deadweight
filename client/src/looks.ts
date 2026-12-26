// Robots made to look like themselves: paint, wear, a number, a face and some kit, all built into the body's own mesh.
// It costs no extra draw call, bends with the bone it sits on, and leaves with the limb when that is torn off.
// The colouring is art/robots/src/dress.js; the finish of each material is left to robot-finish.
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { bitIndex, LimbBit } from '@shared/contracts';
import { lookFor, unpack, type Look } from '@shared/looks';
import type { MeshData } from './assets';
import type { Piece, RobotLevel } from './robot-mesh';

type V = [number, number, number];
/** Sand, olive, grey, black, navy, khaki, gunmetal, white. Never red or orange: those mean damage and danger. */
const PAINT: V[] = [[0.66, 0.58, 0.42], [0.35, 0.39, 0.23], [0.47, 0.48, 0.48], [0.16, 0.16, 0.17], [0.17, 0.23, 0.36], [0.5, 0.48, 0.32], [0.29, 0.33, 0.37], [0.76, 0.75, 0.71]];
/** Teal, straw, bone, slate blue, sage. */
const ACCENT: V[] = [[0.22, 0.52, 0.52], [0.72, 0.66, 0.34], [0.82, 0.8, 0.74], [0.32, 0.47, 0.64], [0.5, 0.62, 0.44]];
const DUST: V = [0.52, 0.44, 0.31];
/** Material codes, as art/robots/src/model.mjs numbers them. */
const PLATE = 7, ACCENTED = 8, PAINTED = 0, BARE = 3, GLOW = 6, LAMP = 9, INK = 10;

const mix = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const hash = (a: number, b: number, c: number): number => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); };
function noise(x: number, y: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), ease = (t: number): number => t * t * (3 - 2 * t), u = ease(x - i), v = ease(y - j), w = ease(z - k);
  const L = (a: number, b: number, t: number): number => a + (b - a) * t, row = (b: number, c: number): number => L(hash(i, j + b, k + c), hash(i + 1, j + b, k + c), u);
  return L(L(row(0, 0), row(1, 0), v), L(row(0, 1), row(1, 1), v), w);
}

/** One colour per material code. */
function palette(look: Look): V[] {
  const paint = PAINT[look.paint];
  // paint, frame, steel, bare, cloth, rubber, glow, plate, accent, lamp, ink
  return [paint, [0.17, 0.17, 0.18], [0.36, 0.37, 0.39], [0.62, 0.62, 0.64], mix([0.27, 0.24, 0.17], paint, 0.28), [0.075, 0.075, 0.08], [0.45, 0.95, 1],
    mix(paint, [0.95, 0.93, 0.88], 0.1), mix(ACCENT[look.accent], paint, 0.08), [1, 0.93, 0.74], (paint[0] + paint[1] + paint[2]) / 3 > 0.42 ? [0.09, 0.09, 0.1] : [0.84, 0.82, 0.76]];
}

/** What wear and dust look up at each corner; the same whoever wears it, so worked out once. */
const grains = new WeakMap<Piece, Float32Array>();
function grain(p: Piece): Float32Array {
  let g = grains.get(p);
  if (!g) {
    g = new Float32Array(p.verts * 4);
    for (let v = 0; v < p.verts; v++) {
      const x = p.positions[v * 3], y = p.positions[v * 3 + 1], z = p.positions[v * 3 + 2];
      g[v * 4] = noise(x * 9, y * 9, z * 9); g[v * 4 + 1] = noise(x * 38, y * 38, z * 38); g[v * 4 + 2] = noise(x * 55, y * 55, z * 55);
      g[v * 4 + 3] = Math.max(0, 1 - y / 0.6) * (0.5 + noise(x * 25, y * 25, z * 25));
    }
    grains.set(p, g);
  }
  return g;
}

/** A body in one look. */
export interface Worn extends MeshData { codes: Uint8Array; grain: Float32Array }

/** Vertex colours of a body as somebody of another look would have painted it. The alpha keeps the material code. */
export function painted(d: Worn, packed: number): Float32Array {
  const look = unpack(packed), pal = palette(look), out = new Float32Array(d.codes.length * 4), g = d.grain;
  for (let v = 0; v < d.codes.length; v++) {
    const a = d.codes[v], code = a >> 4, edge = (a & 15) / 15;
    let c = pal[code];
    if (code !== GLOW && code !== LAMP && code !== INK) {
      const big = 0.9 + 0.2 * g[v * 4];
      c = [c[0] * big, c[1] * big, c[2] * big];
      if (code === PAINTED || code === PLATE || code === ACCENTED) {
        // Paint rubs off the edges first, then in patches.
        const rub = edge * Math.max(0, g[v * 4 + 1] - 0.3) * (0.5 + look.wear * 0.4) + (g[v * 4 + 2] > 0.86 - look.wear * 0.045 ? look.wear * 0.3 : 0);
        c = mix(c, pal[BARE], Math.min(0.9, rub));
      }
      // The road settles from the feet up.
      c = mix(c, DUST, g[v * 4 + 3] * (0.14 + look.wear * 0.1));
    }
    out[v * 4] = c[0]; out[v * 4 + 1] = c[1]; out[v * 4 + 2] = c[2]; out[v * 4 + 3] = a / 255;
  }
  return out;
}

// ---------------------------------------------------------------- the number
/** Segments lit for each digit: top, upper right, lower right, bottom, lower left, upper left, middle. */
const DIGITS = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f];
/** Two seven-segment digits as bars [x, y of the top left, width, height] in a flat frame: x to the reader's right, y up. */
function bars(number: number, size: number): [number, number, number, number][] {
  return [Math.floor(number / 10), number % 10].flatMap((n, i) => {
    const w = size * 0.56, t = size * 0.15, x = (i ? 0.5 : -0.5) * size * 0.78 - w / 2, h = size / 2, s = DIGITS[n];
    const all: [number, number, number, number][] = [[x, h, w, t], [x + w - t, h, t, h], [x + w - t, 0, t, h], [x, -h + t, w, t], [x, 0, t, h], [x, h, t, h], [x, t / 2, w, t]];
    return all.filter((_, k) => s & (1 << k));
  });
}

/** Height of the topmost surface of one limb range under a point. */
function topAt(p: Piece, limb: number, x: number, z: number): number | null {
  const [start, count] = p.ranges[limb], P = p.positions;
  let top: number | null = null;
  for (let q = start; q < start + count; q += 3) {
    const a = p.indices[q] * 3, b = p.indices[q + 1] * 3, c = p.indices[q + 2] * 3;
    const ux = P[b] - P[a], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vz = P[c + 2] - P[a + 2], det = ux * vz - uz * vx;
    if (Math.abs(det) < 1e-12) continue;
    const s = ((x - P[a]) * vz - (z - P[a + 2]) * vx) / det, t = (ux * (z - P[a + 2]) - uz * (x - P[a])) / det;
    if (s < 0 || t < 0 || s + t > 1) continue;
    const y = P[a + 1] + s * (P[b + 1] - P[a + 1]) + t * (P[c + 1] - P[a + 1]);
    if (top === null || y > top) top = y;
  }
  return top;
}

interface Mark { limb: number; joint: number; normal: V; quads: V[][] }
const BACK = bitIndex(LimbBit.PLATE_BACK), SHOULDER = bitIndex(LimbBit.PLATE_SH_R), TORSO = bitIndex(LimbBit.TORSO);
/** The number on the back (on the pack of one who carries one) and on top of the right shoulder. */
function numbers(look: Look, body: Piece, joints: Record<string, number>): Mark[] {
  const pack = look.kit === 2, z = pack ? -0.2515 : -0.1475;
  const back: Mark = { limb: pack ? TORSO : BACK, joint: joints.spine_03, normal: [0, 0, -1], quads: bars(look.number, 0.1).map(([x, y, w, h]) => [[x, 1.345 + y, z], [x + w, 1.345 + y, z], [x + w, 1.345 + y - h, z], [x, 1.345 + y - h, z]]) };
  // On the rear half of the cap, clear of its stripe, read from behind like the one on the back. Cut in pieces, so that it lies on the curve.
  const shoulder: Mark = { limb: SHOULDER, joint: joints.upperarm_r, normal: [0, 1, 0], quads: [] };
  for (const [x, y, w, h] of bars(look.number, 0.046)) {
    const nu = w > h ? 3 : 1, nv = h > w ? 3 : 1;
    for (let v = 0; v < nv; v++) for (let u = 0; u < nu; u++) {
      const quad = ([[u, v], [u + 1, v], [u + 1, v + 1], [u, v + 1]] as const).map(([i, j]): V | null => {
        const px = 0.232 + x + (w * i) / nu, pz = -0.102 + y - (h * j) / nv, top = topAt(body, SHOULDER, px, pz);
        return top === null ? null : [px, top + 0.0015, pz];
      });
      if (quad.every((p) => p !== null)) shoulder.quads.push(quad as V[]);
    }
  }
  return [back, shoulder];
}

// ---------------------------------------------------------------- one mesh out of all of it
/** Body, face, kit and number; every limb's triangles in one unbroken run. */
function build(level: RobotLevel, look: Look, marks: boolean, joints: Record<string, number>, name: string): Worn {
  const pieces = [level.body, level.faces[look.face], level.kits[look.kit]], more = marks ? numbers(look, level.body, joints) : [];
  const corners = more.reduce((n, m) => n + m.quads.length * 4, 0), verts = pieces.reduce((n, p) => n + p.verts, 0) + corners;
  const count = pieces.reduce((n, p) => n + p.indices.length, 0) + (corners / 4) * 6;
  const positions = new Float32Array(verts * 3), normals = new Float32Array(verts * 3), codes = new Uint8Array(verts), grains4 = new Float32Array(verts * 4);
  const js = new Float32Array(verts * 4), ws = new Float32Array(verts * 4), indices = new Uint32Array(count), ranges: [number, number][] = [];
  let v = 0, k = 0;
  const base = pieces.map((p) => {
    const from = v;
    positions.set(p.positions, v * 3); normals.set(p.normals, v * 3); codes.set(p.codes, v); grains4.set(grain(p), v * 4);
    for (let i = 0; i < p.verts; i++) { js[(v + i) * 4] = p.joints[i]; ws[(v + i) * 4] = 1; }
    v += p.verts;
    return from;
  });
  level.body.ranges.forEach((_, limb) => {
    const from = k;
    pieces.forEach((p, n) => {
      if (n && p.limb !== limb) return;
      const [start, long] = p.ranges[n ? 0 : limb];
      for (let i = start; i < start + long; i++) indices[k++] = base[n] + p.indices[i];
    });
    for (const m of more) if (m.limb === limb) for (const q of m.quads) {
      // Wound the way the body is: the cross product of a triangle points into it.
      const [a, b, c] = q, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const out = (u[1] * w[2] - u[2] * w[1]) * m.normal[0] + (u[2] * w[0] - u[0] * w[2]) * m.normal[1] + (u[0] * w[1] - u[1] * w[0]) * m.normal[2] > 0;
      for (let i = 0; i < 4; i++) { positions.set(q[i], (v + i) * 3); normals.set(m.normal, (v + i) * 3); codes[v + i] = INK * 16; js[(v + i) * 4] = m.joint; ws[(v + i) * 4] = 1; }
      for (const i of out ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) indices[k++] = v + i;
      v += 4;
    }
    ranges.push([from, k - from]);
  });
  return { name, positions, normals, colors: new Float32Array(0), joints: js, weights: ws, indices, ranges, codes, grain: grains4 };
}

/** Bodies already dressed, by look and level. */
const wardrobe = new Map<number, { data: Worn; mesh: Mesh }>();
export function dressed(packed: number, level: number, robots: RobotLevel[], joints: Record<string, number>, make: (d: MeshData) => Mesh): { data: Worn; mesh: Mesh } {
  const key = packed * 4 + level;
  let w = wardrobe.get(key);
  if (!w || w.mesh.isDisposed()) {
    const data = build(robots[level], unpack(packed), level < 2, joints, `robot-${packed}-${level}`);
    data.colors = painted(data, packed);
    w = { data, mesh: make(data) }; wardrobe.set(key, w);
  }
  return w;
}

/** Who wears what in this fight, by body; the squad fills it, bodies ask it. */
let crew: number[] = [];
export const wearCrew = (l: number[]): void => { crew = l; };
export const lookOf = (id: number, name: (id: number) => string): number => crew[id] ?? lookFor(name(id));
