// Zero-allocation forward kinematics & link-stretching solver for truck module GLB node trees.
// Pure TypeScript (no Babylon/DOM imports) so Node tests verify exact link lengths & 0-alloc hot paths.
import type { GlbNode } from './assets';

/** Multiply two 4x4 row-major matrices: `out = a * b` (aliasing `out === a` or `out === b` is NOT allowed). */
export function matMul4(a: Float32Array, ao: number, b: Float32Array, bo: number, out: Float32Array, oo: number): void {
  for (let r = 0; r < 4; r++) {
    const ro = ao + r * 4, o = oo + r * 4;
    const a0 = a[ro], a1 = a[ro + 1], a2 = a[ro + 2], a3 = a[ro + 3];
    out[o]     = a0 * b[bo]     + a1 * b[bo + 4] + a2 * b[bo + 8]  + a3 * b[bo + 12];
    out[o + 1] = a0 * b[bo + 1] + a1 * b[bo + 5] + a2 * b[bo + 9]  + a3 * b[bo + 13];
    out[o + 2] = a0 * b[bo + 2] + a1 * b[bo + 6] + a2 * b[bo + 10] + a3 * b[bo + 14];
    out[o + 3] = a0 * b[bo + 3] + a1 * b[bo + 7] + a2 * b[bo + 11] + a3 * b[bo + 15];
  }
}

/** Compose TRS (translation, quaternion xyzw, scale) into a 4x4 row-major matrix at `out[o..o+15]`. */
export function trsToMat4(
  tx: number, ty: number, tz: number,
  qx: number, qy: number, qz: number, qw: number,
  sx: number, sy: number, sz: number,
  out: Float32Array, o: number,
): void {
  const m0 = 1 - 2 * (qy * qy + qz * qz), m1 = 2 * (qx * qy + qz * qw), m2 = 2 * (qx * qz - qy * qw);
  const m4 = 2 * (qx * qy - qz * qw),     m5 = 1 - 2 * (qx * qx + qz * qz), m6 = 2 * (qy * qz + qx * qw);
  const m8 = 2 * (qx * qz + qy * qw),     m9 = 2 * (qy * qz - qx * qw),     m10 = 1 - 2 * (qx * qx + qy * qy);
  out[o]     = m0 * sx; out[o + 1]  = m1 * sx; out[o + 2]  = m2 * sx;  out[o + 3]  = 0;
  out[o + 4] = m4 * sy; out[o + 5]  = m5 * sy; out[o + 6]  = m6 * sy;  out[o + 7]  = 0;
  out[o + 8] = m8 * sz; out[o + 9]  = m9 * sz; out[o + 10] = m10 * sz; out[o + 11] = 0;
  out[o + 12] = tx;     out[o + 13] = ty;      out[o + 14] = tz;       out[o + 15] = 1;
}

/**
 * Solve a linked piece's 4x4 row-major matrix (rams, springs, harpoon lines):
 * keeps the piece anchored at `(px, py, pz)` and stretches its rest vector `(rx, ry, rz)`
 * onto `(tx - px, ty - py, tz - pz)` while preserving cross-section radius.
 * Returns the achieved link length. Zero allocations.
 */
export function solveLink(
  px: number, py: number, pz: number,
  rx: number, ry: number, rz: number,
  tx: number, ty: number, tz: number,
  out: Float32Array, offset = 0,
): number {
  const restLen = Math.sqrt(rx * rx + ry * ry + rz * rz);
  const nx = tx - px, ny = ty - py, nz = tz - pz;
  const nowLen = Math.sqrt(nx * nx + ny * ny + nz * nz);
  if (restLen < 1e-6 || nowLen < 1e-6) {
    out.fill(0, offset, offset + 16);
    out[offset] = 1; out[offset + 5] = 1; out[offset + 10] = 1;
    out[offset + 12] = px; out[offset + 13] = py; out[offset + 14] = pz; out[offset + 15] = 1;
    return nowLen;
  }

  const dx = rx / restLen, dy = ry / restLen, dz = rz / restLen;
  const ux = nx / nowLen, uy = ny / nowLen, uz = nz / nowLen;
  const k = nowLen / restLen - 1;

  // Symmetric axial stretch along rest direction d: S = I + k * (d x d^T).
  const s00 = 1 + k * dx * dx, s01 = k * dx * dy,     s02 = k * dx * dz;
  const s10 = s01,             s11 = 1 + k * dy * dy, s12 = k * dy * dz;
  const s20 = s02,             s21 = s12,             s22 = 1 + k * dz * dz;

  // Shortest-arc rotation R (row-vector: d * R = u).
  const dot = dx * ux + dy * uy + dz * uz;
  let r00 = 1, r01 = 0, r02 = 0;
  let r10 = 0, r11 = 1, r12 = 0;
  let r20 = 0, r21 = 0, r22 = 1;

  if (dot < -0.999999) {
    // 180-degree rotation around an axis perpendicular to d.
    let ax = 0, ay = 0, az = 0;
    if (Math.abs(dx) < 0.9) { ax = 0; ay = dz; az = -dy; }
    else { ax = -dz; ay = 0; az = dx; }
    const al = 1 / (Math.sqrt(ax * ax + ay * ay + az * az) || 1);
    ax *= al; ay *= al; az *= al;
    r00 = 2 * ax * ax - 1; r01 = 2 * ax * ay;     r02 = 2 * ax * az;
    r10 = r01;             r11 = 2 * ay * ay - 1; r12 = 2 * ay * az;
    r20 = r02;             r21 = r12;             r22 = 2 * az * az - 1;
  } else if (dot < 0.999999) {
    const cx = dy * uz - dz * uy;
    const cy = dz * ux - dx * uz;
    const cz = dx * uy - dy * ux;
    const cw = 1 + dot;
    const inv = 1 / Math.sqrt(cx * cx + cy * cy + cz * cz + cw * cw);
    const qx = cx * inv, qy = cy * inv, qz = cz * inv, qw = cw * inv;
    r00 = 1 - 2 * (qy * qy + qz * qz); r01 = 2 * (qx * qy + qz * qw);     r02 = 2 * (qx * qz - qy * qw);
    r10 = 2 * (qx * qy - qz * qw);     r11 = 1 - 2 * (qx * qx + qz * qz); r12 = 2 * (qy * qz + qx * qw);
    r20 = 2 * (qx * qz + qy * qw);     r21 = 2 * (qy * qz - qx * qw);     r22 = 1 - 2 * (qx * qx + qy * qy);
  }

  // Row-vector composition: L = S * R (stretch in rest frame, then rotate to target).
  out[offset]      = s00 * r00 + s01 * r10 + s02 * r20;
  out[offset + 1]  = s00 * r01 + s01 * r11 + s02 * r21;
  out[offset + 2]  = s00 * r02 + s01 * r12 + s02 * r22;
  out[offset + 3]  = 0;
  out[offset + 4]  = s10 * r00 + s11 * r10 + s12 * r20;
  out[offset + 5]  = s10 * r01 + s11 * r11 + s12 * r21;
  out[offset + 6]  = s10 * r02 + s11 * r12 + s12 * r22;
  out[offset + 7]  = 0;
  out[offset + 8]  = s20 * r00 + s21 * r10 + s22 * r20;
  out[offset + 9]  = s20 * r01 + s21 * r11 + s22 * r21;
  out[offset + 10] = s20 * r02 + s21 * r12 + s22 * r22;
  out[offset + 11] = 0;
  out[offset + 12] = px;
  out[offset + 13] = py;
  out[offset + 14] = pz;
  out[offset + 15] = 1;
  return nowLen;
}

/** Invert a rigid/uniform-scale 4x4 row-major affine matrix (only called once at module init). */
function invertAffine4(m: Float32Array, mo: number): Float32Array {
  const a00 = m[mo], a01 = m[mo + 1], a02 = m[mo + 2];
  const a10 = m[mo + 4], a11 = m[mo + 5], a12 = m[mo + 6];
  const a20 = m[mo + 8], a21 = m[mo + 9], a22 = m[mo + 10];
  const c00 = a11 * a22 - a12 * a21, c01 = a12 * a20 - a10 * a22, c02 = a10 * a21 - a11 * a20;
  const c10 = a02 * a21 - a01 * a22, c11 = a00 * a22 - a02 * a20, c12 = a01 * a20 - a00 * a21;
  const c20 = a01 * a12 - a02 * a11, c21 = a02 * a10 - a00 * a12, c22 = a00 * a11 - a01 * a10;
  const det = a00 * c00 + a01 * c01 + a02 * c02;
  const inv = det ? 1 / det : 1;
  const out = new Float32Array(16);
  out[0] = c00 * inv; out[1] = c10 * inv; out[2]  = c20 * inv;
  out[4] = c01 * inv; out[5] = c11 * inv; out[6]  = c21 * inv;
  out[8] = c02 * inv; out[9] = c12 * inv; out[10] = c22 * inv;
  const tx = m[mo + 12], ty = m[mo + 13], tz = m[mo + 14];
  out[12] = -(tx * out[0] + ty * out[4] + tz * out[8]);
  out[13] = -(tx * out[1] + ty * out[5] + tz * out[9]);
  out[14] = -(tx * out[2] + ty * out[6] + tz * out[10]);
  out[15] = 1;
  return out;
}

export interface LinkSpec {
  nodeIdx: number;
  targetIdx: number;
  /** Rest vector from linked node's pivot to attachment point (in module space). */
  rx: number; ry: number; rz: number;
  /** Attachment point in `targetIdx`'s local space. */
  lx: number; ly: number; lz: number;
}

/**
 * Reusable zero-allocation FK + link + visibility solver for a `GlbNode[]` module tree.
 * Writes `n * 16` row-major bone matrices directly into `worldMats` ready for Babylon `Skeleton`.
 */
export class ModuleSolver {
  readonly nodes: readonly GlbNode[];
  readonly n: number;
  readonly indexByName: ReadonlyMap<string, number>;
  /** Topological traversal order (parents always before children). */
  readonly order: Int16Array;
  /** Local additive Euler (pitch, yaw, roll) & translation offsets per node (3 floats each). */
  readonly deltaPos: Float32Array;
  readonly deltaRot: Float32Array;
  /** 1 = visible, 0 = collapsed (degenerate zero scale) per node. */
  readonly visible: Uint8Array;
  private readonly effVis: Uint8Array;
  /** Preallocated local & world (module-space) 4x4 matrices. */
  readonly localMats: Float32Array;
  readonly worldMats: Float32Array;
  /** Rest-pose world matrices (for baking far LOD or computing link attachments). */
  readonly restWorld: Float32Array;
  readonly links: readonly LinkSpec[];

  constructor(nodes: readonly GlbNode[]) {
    this.nodes = nodes;
    this.n = nodes.length;
    const byName = new Map<string, number>();
    for (let i = 0; i < this.n; i++) byName.set(nodes[i].name, i);
    this.indexByName = byName;

    // Topological sort so parents always precede children.
    const order = new Int16Array(this.n);
    const done = new Uint8Array(this.n);
    let cursor = 0;
    const visit = (i: number): void => {
      if (done[i]) return;
      const p = nodes[i].parent;
      if (p >= 0 && !done[p]) visit(p);
      done[i] = 1;
      order[cursor++] = i;
    };
    for (let i = 0; i < this.n; i++) visit(i);
    this.order = order;

    this.deltaPos = new Float32Array(this.n * 3);
    this.deltaRot = new Float32Array(this.n * 3);
    this.visible = new Uint8Array(this.n).fill(1);
    this.effVis = new Uint8Array(this.n).fill(1);
    this.localMats = new Float32Array(this.n * 16);
    this.worldMats = new Float32Array(this.n * 16);

    // Solve rest pose once to precompute link attachments.
    this.solveFk();
    this.restWorld = this.worldMats.slice();

    const links: LinkSpec[] = [];
    for (let i = 0; i < this.n; i++) {
      const l = nodes[i].extras.link;
      if (!l) continue;
      const targetIdx = byName.get(l.node);
      if (targetIdx === undefined) continue;
      const mo = i * 16;
      const px = this.restWorld[mo + 12], py = this.restWorld[mo + 13], pz = this.restWorld[mo + 14];
      const [ex, ey, ez] = l.at;
      const invT = invertAffine4(this.restWorld, targetIdx * 16);
      const lx = ex * invT[0] + ey * invT[4] + ez * invT[8] + invT[12];
      const ly = ex * invT[1] + ey * invT[5] + ez * invT[9] + invT[13];
      const lz = ex * invT[2] + ey * invT[6] + ez * invT[10] + invT[14];
      links.push({ nodeIdx: i, targetIdx, rx: ex - px, ry: ey - py, rz: ez - pz, lx, ly, lz });
    }
    this.links = links;
  }

  /** Reset all runtime pose deltas to rest. */
  resetPose(): void {
    this.deltaPos.fill(0);
    this.deltaRot.fill(0);
  }

  /** Solve FK for all nodes (ignoring link stretching). Zero allocations. */
  private solveFk(): void {
    const { nodes, order, deltaPos, deltaRot, localMats, worldMats } = this;
    for (let k = 0; k < order.length; k++) {
      const i = order[k];
      const node = nodes[i];
      const v3 = i * 3, mo = i * 16;
      const tx = node.translation[0] + deltaPos[v3];
      const ty = node.translation[1] + deltaPos[v3 + 1];
      const tz = node.translation[2] + deltaPos[v3 + 2];

      const rx = deltaRot[v3], ry = deltaRot[v3 + 1], rz = deltaRot[v3 + 2];
      let qx = node.rotation[0], qy = node.rotation[1], qz = node.rotation[2], qw = node.rotation[3];
      if (rx !== 0 || ry !== 0 || rz !== 0) {
        // Compose delta yaw * pitch * roll with rest rotation: q = qRest * qDelta.
        const cx = Math.cos(rx * 0.5), sx = Math.sin(rx * 0.5);
        const cy = Math.cos(ry * 0.5), sy = Math.sin(ry * 0.5);
        const cz = Math.cos(rz * 0.5), sz = Math.sin(rz * 0.5);
        const ax = cy * sx, ay = sy * cx, az = -sy * sx, aw = cy * cx;
        const bx = ax * cz + ay * sz, by = ay * cz - ax * sz, bz = az * cz + aw * sz, bw = aw * cz - az * sz;
        const nx = qw * bx + qx * bw + qy * bz - qz * by;
        const ny = qw * by - qx * bz + qy * bw + qz * bx;
        const nz = qw * bz + qx * by - qy * bx + qz * bw;
        const nw = qw * bw - qx * bx - qy * by - qz * bz;
        qx = nx; qy = ny; qz = nz; qw = nw;
      }
      trsToMat4(tx, ty, tz, qx, qy, qz, qw, node.scale[0], node.scale[1], node.scale[2], localMats, mo);
      const p = node.parent;
      if (p < 0) {
        for (let j = 0; j < 16; j++) worldMats[mo + j] = localMats[mo + j];
      } else {
        matMul4(localMats, mo, worldMats, p * 16, worldMats, mo);
      }
    }
  }

  /**
   * Solve full FK, then update all `extras.link` nodes, then collapse hidden nodes to zero scale.
   * Zero per-frame allocations.
   */
  updateLinks(): void {
    this.solveFk();
    const { worldMats, links, visible } = this;
    for (let i = 0; i < links.length; i++) {
      const l = links[i];
      const no = l.nodeIdx * 16;
      const to = l.targetIdx * 16;
      const px = worldMats[no + 12], py = worldMats[no + 13], pz = worldMats[no + 14];
      const tx = l.lx * worldMats[to] + l.ly * worldMats[to + 4] + l.lz * worldMats[to + 8] + worldMats[to + 12];
      const ty = l.lx * worldMats[to + 1] + l.ly * worldMats[to + 5] + l.lz * worldMats[to + 9] + worldMats[to + 13];
      const tz = l.lx * worldMats[to + 2] + l.ly * worldMats[to + 6] + l.lz * worldMats[to + 10] + worldMats[to + 14];
      solveLink(px, py, pz, l.rx, l.ry, l.rz, tx, ty, tz, worldMats, no);
    }
    // Collapse hidden nodes (and descendants) to degenerate zero-scale points in 1 draw.
    const { order, nodes, effVis } = this;
    for (let k = 0; k < order.length; k++) {
      const i = order[k];
      const p = nodes[i].parent;
      const v = visible[i] && (p < 0 || effVis[p]) ? 1 : 0;
      effVis[i] = v;
      if (!v) {
        const mo = i * 16;
        for (let j = 0; j < 15; j++) worldMats[mo + j] = 0;
        worldMats[mo + 15] = 1;
      }
    }
  }
}
