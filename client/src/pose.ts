// Skeleton maths on flat arrays: sampling, blending, forward kinematics and two-bone IK, with no allocations.
import type { Clip, Rig } from './assets';

/** Quaternion signs that mirror X (glTF right-handed to our left-handed space). */
export const MIRROR_Q = [1, -1, -1, 1];
export type Q = Float32Array | number[];

export function qMul(o: Q, oi: number, a: Q, ai: number, b: Q, bi: number): void {
  const ax = a[ai], ay = a[ai + 1], az = a[ai + 2], aw = a[ai + 3], bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3];
  o[oi] = aw * bx + ax * bw + ay * bz - az * by;
  o[oi + 1] = aw * by - ax * bz + ay * bw + az * bx;
  o[oi + 2] = aw * bz + ax * by - ay * bx + az * bw;
  o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
}
export function qRot(o: Q, oi: number, q: Q, qi: number, x: number, y: number, z: number): void {
  const qx = q[qi], qy = q[qi + 1], qz = q[qi + 2], w = q[qi + 3];
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  o[oi] = x + w * tx + qy * tz - qz * ty;
  o[oi + 1] = y + w * ty + qz * tx - qx * tz;
  o[oi + 2] = z + w * tz + qx * ty - qy * tx;
}
/** Rotation about X, then Y, then Z of the parent space (pitch, yaw, roll as the camera uses them). */
export function qEuler(o: Q, pitch: number, yaw: number, roll: number): void {
  const cx = Math.cos(pitch / 2), sx = Math.sin(pitch / 2), cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cz = Math.cos(roll / 2), sz = Math.sin(roll / 2);
  // yaw * pitch * roll
  const ax = cy * sx, ay = sy * cx, az = -sy * sx, aw = cy * cx;
  o[0] = ax * cz + ay * sz; o[1] = ay * cz - ax * sz; o[2] = az * cz + aw * sz; o[3] = aw * cz - az * sz;
}
/** Quaternion whose local X, Y, Z axes are the given orthonormal vectors (Z = X x Y). */
export function qBasis(o: Q, xx: number, xy: number, xz: number, yx: number, yy: number, yz: number): void {
  const zx = xy * yz - xz * yy, zy = xz * yx - xx * yz, zz = xx * yy - xy * yx;
  const t = xx + yy + zz;
  if (t > 0) { const s = 0.5 / Math.sqrt(t + 1); o[3] = 0.25 / s; o[0] = (yz - zy) * s; o[1] = (zx - xz) * s; o[2] = (xy - yx) * s; }
  else if (xx > yy && xx > zz) { const s = 2 * Math.sqrt(1 + xx - yy - zz); o[3] = (yz - zy) / s; o[0] = 0.25 * s; o[1] = (yx + xy) / s; o[2] = (zx + xz) / s; }
  else if (yy > zz) { const s = 2 * Math.sqrt(1 + yy - xx - zz); o[3] = (zx - xz) / s; o[0] = (yx + xy) / s; o[1] = 0.25 * s; o[2] = (zy + yz) / s; }
  else { const s = 2 * Math.sqrt(1 + zz - xx - yy); o[3] = (xy - yx) / s; o[0] = (zx + xz) / s; o[1] = (zy + yz) / s; o[2] = 0.25 * s; }
}
/** Hand frame from palm direction and finger direction; `side` is 1 for the right hand, -1 for the left. */
export function qHand(o: Q, side: number, palm: number[], fingers: number[]): void {
  const fl = Math.hypot(fingers[0], fingers[1], fingers[2]), fx = fingers[0] / fl, fy = fingers[1] / fl, fz = fingers[2] / fl;
  const d = palm[0] * fx + palm[1] * fy + palm[2] * fz;
  let px = palm[0] - fx * d, py = palm[1] - fy * d, pz = palm[2] - fz * d;
  const l = Math.hypot(px, py, pz) * side;
  px /= l; py /= l; pz /= l;
  qBasis(o, px, py, pz, fx, fy, fz);
}

const inv = [0, 0, 0, 1], tq = [0, 0, 0, 1], tv = [0, 0, 0];

export class Pose {
  readonly rig: Rig;
  readonly n: number;
  readonly J: Record<string, number>;
  /** Local rotations and pelvis position. */
  readonly q: Float32Array;
  /** In model space: right, up, ahead. The files keep it in the root's own axes, which lie on their back. */
  readonly pelvis = new Float32Array(3);
  /** Model-space results. */
  readonly wq: Float32Array;
  readonly wp: Float32Array;
  /** Extra model-space rotation applied at a joint (and so to everything below it). */
  readonly extra: Float32Array;
  private readonly hasExtra: Uint8Array;
  private readonly bindQ: Float32Array;
  readonly bindP: Float32Array;
  private total = 0;

  constructor(rig: Rig) {
    this.rig = rig;
    this.n = rig.joints.length;
    this.J = Object.fromEntries(rig.joints.map((n, i) => [n, i]));
    this.q = Float32Array.from(rig.restR);
    this.wq = new Float32Array(this.n * 4);
    this.wp = new Float32Array(this.n * 3);
    this.extra = new Float32Array(this.n * 4);
    this.hasExtra = new Uint8Array(this.n);
    this.rest();
    this.solve();
    this.bindQ = this.wq.slice();
    this.bindP = this.wp.slice();
  }

  rest(): void {
    this.q.set(this.rig.restR);
    const p = this.J.pelvis * 3;
    const r = this.rig.restT; this.pelvis[0] = r[p]; this.pelvis[1] = r[p + 2]; this.pelvis[2] = -r[p + 1];
    this.hasExtra.fill(0);
  }
  /** How far a joint has turned from the rest pose, in model space. */
  bone(j: number, o: Q): void {
    const b = this.bindQ, k = j * 4;
    inv[0] = -b[k]; inv[1] = -b[k + 1]; inv[2] = -b[k + 2]; inv[3] = b[k + 3];
    qMul(o, 0, this.wq, k, inv, 0);
  }
  begin(): void { this.total = 0; this.hasExtra.fill(0); }

  /** Blend in a clip at `phase` (0..1 of its length) with a weight. The first call after begin() sets the pose. */
  add(clip: Clip, phase: number, weight: number, from = 0, to = this.n): void {
    if (weight <= 0.001) return;
    const whole = from === 0 && to === this.n;
    const u = whole ? weight / (this.total + weight) : weight;
    if (whole) this.total += weight;
    const f = Math.min(0.99999, Math.max(0, phase)) * (clip.frames - 1), i = Math.floor(f), t = f - i;
    const st = 4 + this.n * 4, a = i * st, b = a + st, d = clip.data, q = this.q;
    if (whole) for (let k = 0; k < 3; k++) {
      const m = k === 1 ? 2 : k === 2 ? 1 : 0, v = ((d[a + m] + (d[b + m] - d[a + m]) * t) / 8000) * (k === 2 ? -1 : 1);
      this.pelvis[k] = u >= 1 ? v : this.pelvis[k] + (v - this.pelvis[k]) * u;
    }
    for (let j = from; j < to; j++) {
      const o = j * 4, A = a + 4 + o, B = b + 4 + o;
      const s = d[A] * d[B] + d[A + 1] * d[B + 1] + d[A + 2] * d[B + 2] + d[A + 3] * d[B + 3] < 0 ? -1 : 1;
      const x = d[A] + (d[B] * s - d[A]) * t, y = d[A + 1] + (d[B + 1] * s - d[A + 1]) * t, z = d[A + 2] + (d[B + 2] * s - d[A + 2]) * t, w = d[A + 3] + (d[B + 3] * s - d[A + 3]) * t;
      const l = 1 / Math.sqrt(x * x + y * y + z * z + w * w);
      if (u >= 1) { q[o] = x * l; q[o + 1] = y * l; q[o + 2] = z * l; q[o + 3] = w * l; continue; }
      const g = q[o] * x + q[o + 1] * y + q[o + 2] * z + q[o + 3] * w < 0 ? -l : l;
      const rx = q[o] + (x * g - q[o]) * u, ry = q[o + 1] + (y * g - q[o + 1]) * u, rz = q[o + 2] + (z * g - q[o + 2]) * u, rw = q[o + 3] + (w * g - q[o + 3]) * u;
      const m = 1 / Math.sqrt(rx * rx + ry * ry + rz * rz + rw * rw);
      q[o] = rx * m; q[o + 1] = ry * m; q[o + 2] = rz * m; q[o + 3] = rw * m;
    }
  }

  /** Turn a joint in model space during the next solve; several calls accumulate. */
  turn(joint: number, pitch: number, yaw: number, roll: number): void {
    const o = joint * 4;
    qEuler(tq, pitch, yaw, roll);
    if (this.hasExtra[joint]) qMul(this.extra, o, tq, 0, this.extra, o);
    else { this.hasExtra[joint] = 1; for (let k = 0; k < 4; k++) this.extra[o + k] = tq[k]; }
  }

  /** Forward kinematics for joints [from, to). Parents always come before children. */
  solve(from = 0, to = this.n): void {
    const { parents, restT } = this.rig, { q, wq, wp } = this, pel = this.J.pelvis;
    for (let j = from; j < to; j++) {
      const p = parents[j], o = j * 4, v = j * 3;
      if (p < 0) { for (let k = 0; k < 4; k++) wq[o + k] = q[o + k]; wp[v] = restT[v]; wp[v + 1] = restT[v + 1]; wp[v + 2] = restT[v + 2]; }
      else {
        qMul(wq, o, wq, p * 4, q, o);
        if (j === pel) for (let k = 0; k < 3; k++) tv[k] = this.pelvis[k]; else qRot(tv, 0, wq, p * 4, restT[v], restT[v + 1], restT[v + 2]);
        wp[v] = wp[p * 3] + tv[0]; wp[v + 1] = wp[p * 3 + 1] + tv[1]; wp[v + 2] = wp[p * 3 + 2] + tv[2];
      }
      if (this.hasExtra[j]) qMul(wq, o, this.extra, o, wq, o);
    }
  }

  /** Point a solved joint's bone (its Y axis child) at a new direction, keeping its twist. */
  private swing(j: number, child: number, x: number, y: number, z: number): void {
    const { wp, wq } = this;
    let ax = wp[child * 3] - wp[j * 3], ay = wp[child * 3 + 1] - wp[j * 3 + 1], az = wp[child * 3 + 2] - wp[j * 3 + 2];
    const la = 1 / Math.hypot(ax, ay, az), lb = 1 / Math.hypot(x, y, z);
    ax *= la; ay *= la; az *= la; x *= lb; y *= lb; z *= lb;
    const w = 1 + ax * x + ay * y + az * z;
    if (w < 1e-4) return;
    tq[0] = ay * z - az * y; tq[1] = az * x - ax * z; tq[2] = ax * y - ay * x; tq[3] = w;
    const m = 1 / Math.hypot(tq[0], tq[1], tq[2], tq[3]);
    for (let k = 0; k < 4; k++) tq[k] *= m;
    qMul(wq, j * 4, tq, 0, wq, j * 4);
  }

  /**
   * Two-bone IK on an already solved chain: bring `end` to (x,y,z), bending towards the pole direction,
   * optionally forcing the end joint's rotation. `last` is one past the chain's final descendant.
   */
  reach(upper: number, lower: number, end: number, last: number, x: number, y: number, z: number, px: number, py: number, pz: number, rot: Q | null): void {
    const { wp, rig } = this, U = upper * 3, r = rig.restT;
    const l1 = Math.hypot(r[lower * 3], r[lower * 3 + 1], r[lower * 3 + 2]), l2 = Math.hypot(r[end * 3], r[end * 3 + 1], r[end * 3 + 2]);
    let dx = x - wp[U], dy = y - wp[U + 1], dz = z - wp[U + 2];
    const full = Math.hypot(dx, dy, dz) || 1e-5, d = Math.min(full, (l1 + l2) * 0.999);
    dx /= full; dy /= full; dz /= full;
    const a = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))), h = Math.sqrt(1 - a * a) * l1;
    const k = px * dx + py * dy + pz * dz;
    px -= dx * k; py -= dy * k; pz -= dz * k;
    const pl = Math.hypot(px, py, pz) || 1;
    const ex = dx * a * l1 + (px / pl) * h, ey = dy * a * l1 + (py / pl) * h, ez = dz * a * l1 + (pz / pl) * h;
    this.swing(upper, lower, ex, ey, ez);
    this.solveChild(lower, upper);
    this.place(end, lower);
    this.swing(lower, end, dx * d - ex, dy * d - ey, dz * d - ez);
    this.place(end, lower);
    if (rot) for (let c = 0; c < 4; c++) this.wq[end * 4 + c] = rot[c];
    else qMul(this.wq, end * 4, this.wq, lower * 4, this.q, end * 4);
    this.solve(end + 1, last);
  }
  /** Recompute a joint's rotation and position from its parent. */
  private solveChild(j: number, p: number): void { qMul(this.wq, j * 4, this.wq, p * 4, this.q, j * 4); this.place(j, p); }
  private place(j: number, p: number): void {
    const r = this.rig.restT, w = this.wp;
    qRot(tv, 0, this.wq, p * 4, r[j * 3], r[j * 3 + 1], r[j * 3 + 2]);
    for (let k = 0; k < 3; k++) w[j * 3 + k] = w[p * 3 + k] + tv[k];
  }

  /** Skinning matrices for Babylon (row vectors, 16 floats per joint). */
  write(out: Float32Array): void {
    const { wq, wp, bindQ, bindP } = this;
    for (let j = 0; j < this.n; j++) {
      const o = j * 4, v = j * 3, m = j * 16;
      const cx = -bindQ[o], cy = -bindQ[o + 1], cz = -bindQ[o + 2], cw = bindQ[o + 3];
      const ax = wq[o], ay = wq[o + 1], az = wq[o + 2], aw = wq[o + 3];
      const x = aw * cx + ax * cw + ay * cz - az * cy, y = aw * cy - ax * cz + ay * cw + az * cx;
      const z = aw * cz + ax * cy - ay * cx + az * cw, w = aw * cw - ax * cx - ay * cy - az * cz;
      const m0 = 1 - 2 * (y * y + z * z), m1 = 2 * (x * y + z * w), m2 = 2 * (x * z - y * w);
      const m4 = 2 * (x * y - z * w), m5 = 1 - 2 * (x * x + z * z), m6 = 2 * (y * z + x * w);
      const m8 = 2 * (x * z + y * w), m9 = 2 * (y * z - x * w), m10 = 1 - 2 * (x * x + y * y);
      const bx = bindP[v], by = bindP[v + 1], bz = bindP[v + 2];
      out[m] = m0; out[m + 1] = m1; out[m + 2] = m2; out[m + 3] = 0;
      out[m + 4] = m4; out[m + 5] = m5; out[m + 6] = m6; out[m + 7] = 0;
      out[m + 8] = m8; out[m + 9] = m9; out[m + 10] = m10; out[m + 11] = 0;
      out[m + 12] = wp[v] - (bx * m0 + by * m4 + bz * m8);
      out[m + 13] = wp[v + 1] - (bx * m1 + by * m5 + bz * m9);
      out[m + 14] = wp[v + 2] - (bx * m2 + by * m6 + bz * m10);
      out[m + 15] = 1;
    }
  }
}
