// Asset loading. Models are plain GLB read by a few lines here, which is far smaller than a full loader.
import { late } from './late';
import { MIRROR_Q } from './pose';
import { unpackRobots, type RobotLevel } from './robot-mesh';

export interface GlbLink {
  node: string;
  at: [number, number, number];
}
export interface GlbExtras {
  state?: 't2' | 'dmg' | 'fx';
  anim?: unknown;
  link?: GlbLink;
  glow?: number;
  [key: string]: unknown;
}
export interface GlbNode {
  name: string;
  parent: number;
  translation: Float32Array;
  rotation: Float32Array;
  scale: Float32Array;
  mesh: MeshData | null;
  extras: GlbExtras;
}
export interface MeshData {
  name: string;
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  joints: Float32Array | null;
  weights: Float32Array | null;
  indices: Uint16Array | Uint32Array;
  /** Index [start, count] per LimbBit, for bodies. */
  ranges: [number, number][];
}
export interface Clip { frames: number; duration: number; speed: number; data: Int16Array }
export interface Rig { joints: string[]; parents: number[]; restT: Float32Array; restR: Float32Array; clips: Record<string, Clip> }
export interface Assets {
  /** The enemies. */
  human: MeshData;
  /** Our own robots, near, mid and far. */
  robots: RobotLevel[];
  rig: Rig;
  /** Gun parts by model name: every far version and the near ones of the guns everybody starts with. */
  parts: MeshData[];
  /** The other near versions, when they have come (see late.ts). */
  moreParts: Promise<MeshData[]>;
  /** Forearm launcher and hook, pointing along +Z. */
  launcher: MeshData; hook: MeshData;
}

const base = `${import.meta.env?.BASE_URL ?? '/'}assets/`;
const get = async (path: string): Promise<Response> => {
  const r = await fetch(base + path);
  if (!r.ok) throw new Error(`Could not load ${path} (${r.status})`);
  // Read in pieces, so the loading bar can move.
  const all = SIZES[path] ?? 0;
  if (!r.body) return r;
  let got = 0;
  return new Response(r.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ transform(c, out) { got += c.length; done += Math.max(0, Math.min(c.length, all - got + c.length)); onLoad(done / FULL); out.enqueue(c); }, flush() { done += Math.max(0, all - got); } })), { headers: r.headers });
};

/** Bytes of each file at start, near enough for a bar. */
const SIZES: Record<string, number> = { 'guns/parts.glb': 1497172, 'body/soldiers.glb': 422016, 'body/robots.bin': 190289, 'body/clips.bin': 368928, 'grapple/grapple.glb': 48524 };
const FULL = Object.values(SIZES).reduce((a, b) => a + b);
let done = 0, onLoad: (part: number) => void = () => {};

const SIZE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const srgb = (v: number) => Math.pow(v, 1 / 2.2);

/** glTF is right-handed; the game is left-handed. Flipping X converts between them. */
function readGlb(buf: ArrayBuffer, raw = false): MeshData[] {
  const dv = new DataView(buf), jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  const bin = 28 + jsonLen;
  const accessor = (i: number, want: number): Float32Array => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView], n = SIZE[a.type];
    const [bytes, scale] = ({ 5120: [1, 127], 5121: [1, 255], 5123: [2, 65535], 5125: [4, 1], 5126: [4, 1] } as Record<number, [number, number]>)[a.componentType];
    const stride = v.byteStride ?? n * bytes, at = bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    // Tightly-packed Float32 fast path avoids per-component DataView overhead.
    if (a.componentType === 5126 && stride === n * 4 && n === want && (at & 3) === 0) {
      return new Float32Array(buf.slice(at, at + a.count * want * 4));
    }
    const out = new Float32Array(a.count * want);
    for (let k = 0; k < a.count; k++) for (let c = 0; c < want; c++) {
      const o = at + k * stride + c * bytes;
      const val = c >= n ? 1 : a.componentType === 5120 ? dv.getInt8(o) : a.componentType === 5121 ? dv.getUint8(o)
        : a.componentType === 5123 ? dv.getUint16(o, true) : a.componentType === 5125 ? dv.getUint32(o, true) : dv.getFloat32(o, true);
      out[k * want + c] = a.normalized && c < n ? val / scale : val;
    }
    return out;
  };
  /** Read indices directly into compact Uint16Array whenever vertex count fits (halves GPU/RAM footprint). */
  const readIndices = (i: number, vertCount: number): Uint16Array | Uint32Array => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView];
    const bytes = a.componentType === 5121 ? 1 : a.componentType === 5123 ? 2 : 4;
    const stride = v.byteStride ?? bytes, at = bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const out = vertCount <= 65535 ? new Uint16Array(a.count) : new Uint32Array(a.count);
    for (let k = 0; k < a.count; k++) {
      const o = at + k * stride;
      out[k] = bytes === 1 ? dv.getUint8(o) : bytes === 2 ? dv.getUint16(o, true) : dv.getUint32(o, true);
    }
    return out;
  };
  return json.nodes.filter((n: { mesh?: number }) => n.mesh !== undefined).map((node: { name: string; mesh: number }) => {
    const mesh = json.meshes[node.mesh], p = mesh.primitives[0], at = p.attributes;
    const positions = accessor(at.POSITION, 3), normals = accessor(at.NORMAL, 3), colors = accessor(at.COLOR_0, 4);
    for (let i = 0; i < positions.length; i += 3) { positions[i] *= -1; normals[i] *= -1; }
    if (!raw) for (let i = 0; i < colors.length; i += 4) for (let c = 0; c < 3; c++) colors[i + c] = srgb(colors[i + c]);
    // Mirroring also reverses the winding, which is what Babylon's left-handed default expects.
    const indices = readIndices(p.indices, positions.length / 3);
    return {
      name: node.name, positions, normals, colors, indices,
      joints: at.JOINTS_0 === undefined ? null : accessor(at.JOINTS_0, 4),
      weights: at.WEIGHTS_0 === undefined ? null : accessor(at.WEIGHTS_0, 4),
      ranges: mesh.extras?.ranges ?? [],
    };
  });
}

const COMP_INFO: Record<number, [number, number, boolean]> = {
  5120: [1, 127, true],
  5121: [1, 255, false],
  5122: [2, 32767, true],
  5123: [2, 65535, false],
  5125: [4, 1, false],
  5126: [4, 1, false],
};

/**
 * Read a GLB preserving every node in `json.nodes` (including empty pivots with `mesh: null`),
 * parent links, local transforms, and `extras` (`state`, `anim`, `link`, `glow`).
 * Converts right-handed glTF transforms & geometry into our left-handed game space by mirroring X:
 * negates vertex X, normal X, `translation[0]`, and multiplies `rotation` by `MIRROR_Q`.
 * Note: `art/truck/src/glb.js` writes `extras.link.at` directly in game coordinates (not X-negated),
 * so `extras.link.at` is preserved as-is.
 */
export function readGlbTree(buf: ArrayBuffer, raw = true): GlbNode[] {
  const dv = new DataView(buf), jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  const bin = 28 + jsonLen;

  const readAttr = (i: number, want: number): Float32Array => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView], n = SIZE[a.type];
    const [bytes, scale, signed] = COMP_INFO[a.componentType];
    const stride = v.byteStride ?? n * bytes, at = bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    if (a.componentType === 5126 && stride === n * 4 && n === want && (at & 3) === 0) {
      return new Float32Array(buf.slice(at, at + a.count * want * 4));
    }
    const out = new Float32Array(a.count * want);
    for (let k = 0; k < a.count; k++) {
      for (let c = 0; c < want; c++) {
        if (c >= n) { out[k * want + c] = 1; continue; }
        const o = at + k * stride + c * bytes;
        let val = 0;
        switch (a.componentType) {
          case 5120: val = dv.getInt8(o); break;
          case 5121: val = dv.getUint8(o); break;
          case 5122: val = dv.getInt16(o, true); break;
          case 5123: val = dv.getUint16(o, true); break;
          case 5125: val = dv.getUint32(o, true); break;
          default: val = dv.getFloat32(o, true); break;
        }
        if (a.normalized) {
          val /= scale;
          if (signed && val < -1) val = -1;
        }
        out[k * want + c] = val;
      }
    }
    return out;
  };

  const readIdx = (i: number | undefined, vertCount: number): Uint16Array | Uint32Array => {
    if (i === undefined) {
      const out = vertCount <= 65535 ? new Uint16Array(vertCount) : new Uint32Array(vertCount);
      for (let k = 0; k < vertCount; k++) out[k] = k;
      return out;
    }
    const a = json.accessors[i], v = json.bufferViews[a.bufferView];
    const bytes = a.componentType === 5121 ? 1 : a.componentType === 5123 ? 2 : 4;
    const stride = v.byteStride ?? bytes, at = bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const out = vertCount <= 65535 ? new Uint16Array(a.count) : new Uint32Array(a.count);
    for (let k = 0; k < a.count; k++) {
      const o = at + k * stride;
      out[k] = bytes === 1 ? dv.getUint8(o) : bytes === 2 ? dv.getUint16(o, true) : dv.getUint32(o, true);
    }
    return out;
  };

  const rawNodes: Array<{
    name?: string;
    mesh?: number;
    children?: number[];
    translation?: number[];
    rotation?: number[];
    scale?: number[];
    extras?: Record<string, unknown>;
  }> = json.nodes ?? [];
  const parents = new Int32Array(rawNodes.length).fill(-1);
  for (let i = 0; i < rawNodes.length; i++) {
    const ch = rawNodes[i].children;
    if (ch) for (let c = 0; c < ch.length; c++) parents[ch[c]] = i;
  }

  return rawNodes.map((node, idx): GlbNode => {
    const translation = new Float32Array(3);
    if (node.translation) {
      translation[0] = -node.translation[0];
      translation[1] = node.translation[1];
      translation[2] = node.translation[2];
    }
    const rotation = new Float32Array([0, 0, 0, 1]);
    if (node.rotation) {
      rotation[0] = node.rotation[0] * MIRROR_Q[0];
      rotation[1] = node.rotation[1] * MIRROR_Q[1];
      rotation[2] = node.rotation[2] * MIRROR_Q[2];
      rotation[3] = node.rotation[3] * MIRROR_Q[3];
    }
    const scale = new Float32Array([1, 1, 1]);
    if (node.scale) {
      scale[0] = node.scale[0];
      scale[1] = node.scale[1];
      scale[2] = node.scale[2];
    }

    let meshData: MeshData | null = null;
    if (node.mesh !== undefined) {
      const mesh = json.meshes[node.mesh], p = mesh.primitives[0], at = p.attributes;
      const positions = readAttr(at.POSITION, 3);
      const vertCount = positions.length / 3;
      const normals = at.NORMAL !== undefined ? readAttr(at.NORMAL, 3) : (() => {
        const n = new Float32Array(vertCount * 3);
        for (let k = 1; k < n.length; k += 3) n[k] = 1;
        return n;
      })();
      const colors = at.COLOR_0 !== undefined ? readAttr(at.COLOR_0, 4) : new Float32Array(vertCount * 4).fill(1);
      for (let i = 0; i < positions.length; i += 3) { positions[i] *= -1; normals[i] *= -1; }
      if (!raw) for (let i = 0; i < colors.length; i += 4) for (let c = 0; c < 3; c++) colors[i + c] = srgb(colors[i + c]);
      const indices = readIdx(p.indices, vertCount);
      meshData = {
        name: node.name ?? `node_${idx}`,
        positions, normals, colors, indices,
        joints: at.JOINTS_0 === undefined ? null : readAttr(at.JOINTS_0, 4),
        weights: at.WEIGHTS_0 === undefined ? null : readAttr(at.WEIGHTS_0, 4),
        ranges: mesh.extras?.ranges ?? [],
      };
    }

    const extras: GlbExtras = {};
    if (node.extras) {
      for (const [k, v] of Object.entries(node.extras)) {
        if (k === 'link' && v && typeof v === 'object') {
          const l = v as { node: string; at: number[] };
          extras.link = { node: l.node, at: [l.at[0], l.at[1], l.at[2]] };
        } else {
          extras[k] = v;
        }
      }
    }

    return {
      name: node.name ?? `node_${idx}`,
      parent: parents[idx],
      translation, rotation, scale,
      mesh: meshData,
      extras,
    };
  });
}

async function loadRig(): Promise<Rig> {
  const [meta, bin] = await Promise.all([get('body/clips.json').then((r) => r.json()), get('body/clips.bin').then((r) => r.arrayBuffer())]);
  const n = meta.joints.length, stride = 4 + n * 4, all = new Int16Array(bin);
  const clips: Record<string, Clip> = {};
  for (const [name, c] of Object.entries(meta.clips as Record<string, Clip & { offset: number }>)) {
    const data = all.slice(c.offset, c.offset + c.frames * stride);
    for (let f = 0; f < c.frames; f++) {
      const o = f * stride;
      data[o] *= -1;
      for (let j = 0; j < n; j++) for (let k = 0; k < 4; k++) data[o + 4 + j * 4 + k] *= MIRROR_Q[k];
    }
    clips[name] = { frames: c.frames, duration: c.duration, speed: c.speed, data };
  }
  const restT = Float32Array.from(meta.restT.flatMap((t: number[]) => [-t[0], t[1], t[2]]));
  const restR = Float32Array.from(meta.restR.flatMap((q: number[]) => q.map((v, k) => v * MIRROR_Q[k])));
  return { joints: meta.joints, parents: meta.parents, restT, restR, clips };
}

const near = (c: Float32Array, i: number, r: number, g: number, b: number) => Math.abs(c[i] - r) + Math.abs(c[i + 1] - g) + Math.abs(c[i + 2] - b);
/**
 * Tell the sides apart by material: bare skin on our androids becomes brushed dark metal with a pale faceplate,
 * and the cut faces inside every body show flesh and bone, or machinery.
 */
function dress(m: MeshData, kind: number): void {
  const robot = kind === 0, { positions: p, normals: n, colors: c } = m, k = 1 / 255;
  const skin = robot ? [0xb9 * k, 0x8a * k, 0x66 * k] : [0xa8 * k, 0x76 * k, 0x50 * k], dark = robot ? [0x26 * k, 0x26 * k, 0x1f * k] : [0x2a * k, 0x25 * k, 0x1f * k];
  // Cut planes per limb: which way the cap faces, and where it can be. Bits follow LimbBit.
  const cap = (part: number, x: number, y: number, nx: number, ny: number) => part === 0 ? ny < -0.9 && y < 1.62 : part === 2 || part === 3 ? Math.abs(nx) > 0.8 && Math.abs(x) < 0.3 : part === 4 || part === 5 ? ny > 0.7 && y > 0.75
    : part === 1 && ((ny > 0.9 && y > 1.42) || (Math.abs(nx) > 0.8 && Math.abs(x) > 0.12 && y > 1.25) || (ny < -0.7 && y < 1));
  m.ranges.forEach(([start, count], part) => {
    for (let q = start; q < start + count; q++) {
      const v = m.indices[q], o = v * 4, i = v * 3;
      if (near(c, o, dark[0], dark[1], dark[2]) < 0.06 && cap(part, p[i], p[i + 1], n[i], n[i + 1])) {
        const h = Math.abs(Math.sin(p[i] * 517 + p[i + 1] * 911 + p[i + 2] * 733));
        const w = robot ? [0.1 + h * 0.2, 0.1 + h * 0.18, 0.12 + h * 0.14] : h > 0.86 ? [0.85, 0.74, 0.6] : [0.42 + h * 0.16, 0.03 + h * 0.05, 0.035 + h * 0.04];
        c[o] = w[0]; c[o + 1] = w[1]; c[o + 2] = w[2];
      } else if (robot && near(c, o, skin[0], skin[1], skin[2]) < 0.12) {
        const face = part === 0 && n[i + 2] > 0.35 ? 0.5 : 0.24;
        c[o] = face * 0.96; c[o + 1] = face; c[o + 2] = face * 1.05;
      }
    }
  });
}

export async function loadAssets(on: (part: number) => void = () => {}): Promise<Assets> {
  onLoad = on;
  const glb = (p: string) => get(p).then((r) => r.arrayBuffer()).then((b) => readGlb(b));
  const [grapple, bodies, rig, parts, robots] = await Promise.all([
    glb('grapple/grapple.glb'), glb('body/soldiers.glb'), loadRig(),
    // Part colours are stored ready to show, with finish and wear in the alpha.
    get('guns/parts.glb').then((r) => r.arrayBuffer()).then((b) => readGlb(b, true)),
    get('body/robots.bin').then((r) => r.arrayBuffer()).then(unpackRobots),
  ]);
  bodies.forEach(dress);
  const moreParts = late('guns/rest.glb').then((b) => readGlb(b, true));
  return {
    human: bodies.find((m) => m.name === 'militia')!, robots, rig, launcher: grapple.find((m) => m.name === 'launcher')!, hook: grapple.find((m) => m.name === 'hook')!,
    parts, moreParts,
  };
}
