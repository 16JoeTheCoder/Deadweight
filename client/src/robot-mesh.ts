// The robots as tools/body/robots.mjs packed them: three levels of detail, each a body with its twelve limb ranges and
// faces and kits to put on it. Every corner rides one bone.
export interface Piece {
  /** LimbBit number a face or kit belongs to; -1 for the body. */
  limb: number;
  verts: number;
  positions: Float32Array;
  normals: Float32Array;
  /** Material code * 16 + edge wear. */
  codes: Uint8Array;
  joints: Uint8Array;
  indices: Uint16Array;
  ranges: [number, number][];
}
export interface RobotLevel { body: Piece; faces: Piece[]; kits: Piece[] }

interface Head { name: string; limb: number; verts: number; indices: number; ranges: [number, number][] }

export async function unpackRobots(file: ArrayBuffer): Promise<RobotLevel[]> {
  // A server may send the file as it is, or take it for a compressed reply and unpack it on the way.
  const zipped = new Uint8Array(file, 0, 2), buf = zipped[0] === 0x1f && zipped[1] === 0x8b ? await new Response(new Response(file).body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : file;
  const length = new DataView(buf).getUint32(0, true), { scale, levels } = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, length))) as { scale: number; levels: Head[][] };
  let at = 4 + length;
  const take = (bytes: number): ArrayBuffer => buf.slice(at, (at += bytes));
  const piece = ({ limb, verts, indices, ranges }: Head): Piece => {
    const positions = new Float32Array(verts * 3);
    // Stored as steps from one corner to the next. X is mirrored into our left-handed space, as readGlb does.
    for (let a = 0; a < 3; a++) {
      const steps = new Int16Array(take(verts * 2));
      let v = 0;
      for (let i = 0; i < verts; i++) { v += steps[i]; positions[i * 3 + a] = (a ? v : -v) / scale; }
    }
    const n = new Int8Array(take(verts * 3)), normals = new Float32Array(verts * 3);
    for (let i = 0; i < n.length; i++) normals[i] = (i % 3 ? n[i] : -n[i]) / 127;
    const codes = new Uint8Array(take(verts)), joints = new Uint8Array(take(verts)), steps = new Uint16Array(take(indices * 2));
    for (let i = 1; i < indices; i++) steps[i] += steps[i - 1];
    return { limb, verts, positions, normals, codes, joints, indices: steps, ranges };
  };
  return levels.map((l) => {
    const pieces = l.map(piece);
    return { body: pieces[0], faces: pieces.slice(1, 4), kits: pieces.slice(4) };
  });
}
