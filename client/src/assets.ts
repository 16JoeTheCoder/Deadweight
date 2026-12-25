// Asset loading. Models are plain GLB read by a few lines here, which is far smaller than a full loader.
import { MIRROR_Q } from './pose';

export interface MeshData {
  name: string;
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  joints: Float32Array | null;
  weights: Float32Array | null;
  indices: Uint32Array;
  /** Index [start, count] per LimbBit, for bodies. */
  ranges: [number, number][];
}
export interface Clip { frames: number; duration: number; speed: number; data: Int16Array }
export interface Rig { joints: string[]; parents: number[]; restT: Float32Array; restR: Float32Array; clips: Record<string, Clip> }
export type GunPoint = 'muzzle' | 'sight' | 'frontSight' | 'grip' | 'foregrip' | 'mag' | 'eject' | 'stock';
export type GunPoints = Record<GunPoint, [number, number, number]>;
export interface Assets {
  bodies: MeshData[];
  rig: Rig;
  /** In WEAPONS order: rifle, shotgun, pistol. Each holds a body and its moving part. */
  guns: { body: MeshData; mag: MeshData; at: GunPoints }[];
}

const base = `${import.meta.env.BASE_URL}assets/`;
const get = async (path: string): Promise<Response> => {
  const r = await fetch(base + path);
  if (!r.ok) throw new Error(`Could not load ${path} (${r.status})`);
  return r;
};

const SIZE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const srgb = (v: number) => Math.pow(v, 1 / 2.2);

/** glTF is right-handed; the game is left-handed. Flipping X converts between them. */
function readGlb(buf: ArrayBuffer): MeshData[] {
  const dv = new DataView(buf), jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  const bin = 28 + jsonLen;
  const accessor = (i: number, want: number): Float32Array => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView], n = SIZE[a.type];
    const [bytes, scale] = ({ 5120: [1, 127], 5121: [1, 255], 5123: [2, 65535], 5125: [4, 1], 5126: [4, 1] } as Record<number, [number, number]>)[a.componentType];
    const stride = v.byteStride ?? n * bytes, at = bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const out = new Float32Array(a.count * want);
    for (let k = 0; k < a.count; k++) for (let c = 0; c < want; c++) {
      const o = at + k * stride + c * bytes;
      const raw = c >= n ? 1 : a.componentType === 5120 ? dv.getInt8(o) : a.componentType === 5121 ? dv.getUint8(o)
        : a.componentType === 5123 ? dv.getUint16(o, true) : a.componentType === 5125 ? dv.getUint32(o, true) : dv.getFloat32(o, true);
      out[k * want + c] = a.normalized && c < n ? raw / scale : raw;
    }
    return out;
  };
  return json.nodes.filter((n: { mesh?: number }) => n.mesh !== undefined).map((node: { name: string; mesh: number }) => {
    const mesh = json.meshes[node.mesh], p = mesh.primitives[0], at = p.attributes;
    const positions = accessor(at.POSITION, 3), normals = accessor(at.NORMAL, 3), colors = accessor(at.COLOR_0, 4);
    for (let i = 0; i < positions.length; i += 3) { positions[i] *= -1; normals[i] *= -1; }
    for (let i = 0; i < colors.length; i += 4) for (let c = 0; c < 3; c++) colors[i + c] = srgb(colors[i + c]);
    // Mirroring also reverses the winding, which is what Babylon's left-handed default expects.
    const indices = Uint32Array.from(accessor(p.indices, 1));
    return {
      name: node.name, positions, normals, colors, indices,
      joints: at.JOINTS_0 === undefined ? null : accessor(at.JOINTS_0, 4),
      weights: at.WEIGHTS_0 === undefined ? null : accessor(at.WEIGHTS_0, 4),
      ranges: mesh.extras?.ranges ?? [],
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

export async function loadAssets(): Promise<Assets> {
  const glb = (p: string) => get(p).then((r) => r.arrayBuffer()).then(readGlb);
  const [bodies, rig, points, ...guns] = await Promise.all([
    glb('body/soldiers.glb'), loadRig(), get('guns/guns.json').then((r) => r.json()),
    glb('guns/rifle.glb'), glb('guns/shotgun.glb'), glb('guns/pistol.glb'),
  ]);
  const names = ['rifle', 'shotgun', 'pistol'];
  return {
    bodies, rig,
    guns: guns.map((g, i) => {
      const at = points[names[i]] as GunPoints;
      for (const p of Object.values(at)) p[0] *= -1;
      return { body: g.find((m) => m.name === 'body')!, mag: g.find((m) => m.name === 'mag')!, at };
    }),
  };
}
