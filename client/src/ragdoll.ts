// Dead weight: a body as fifteen points and the distances between them. Looks only: the server's body stays where it is,
// and the hips never leave it by more than half a metre. Points live in world space; the skeleton follows them.
import { newTrace, type Collider } from '@shared/collide';
import { qBasis, qMul, qRot, type Pose, type Q } from './pose';

const JOINTS = ['pelvis', 'neck_01', 'Head', 'upperarm_l', 'lowerarm_l', 'hand_l', 'upperarm_r', 'lowerarm_r', 'hand_r', 'thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r'];
const PEL = 0, NECK = 1, HEAD = 2, SL = 3, EL = 4, HL = 5, SR = 6, ER = 7, HR = 8, TL = 9, KL = 10, FL = 11, TR = 12, KR = 13, FR = 14, N = 15;
/** Two points and how firmly they keep their distance. */
const STICKS: [number, number, number][] = [
  [PEL, TL, 1], [PEL, TR, 1], [TL, TR, 1], [NECK, SL, 1], [NECK, SR, 1], [SL, SR, 1], [PEL, NECK, 1], [NECK, HEAD, 1], [HEAD, SL, 0.25], [HEAD, SR, 0.25],
  [SL, TL, 0.4], [SR, TR, 0.4], [SL, TR, 0.3], [SR, TL, 0.3], [SL, EL, 1], [EL, HL, 1], [SR, ER, 1], [ER, HR, 1], [TL, KL, 1], [KL, FL, 1], [TR, KR, 1], [KR, FR, 1],
];
/** Pairs that may not come closer than this. */
const APART: [number, number, number][] = [[HEAD, PEL, 0.42], [KL, KR, 0.15], [FL, FR, 0.14], [EL, PEL, 0.2], [ER, PEL, 0.2], [HL, NECK, 0.2], [HR, NECK, 0.2], [TL, FL, 0.4], [TR, FR, 0.4], [SL, HL, 0.22], [SR, HR, 0.22], [KL, NECK, 0.35], [KR, NECK, 0.35]];
const ROUND = [0.11, 0.1, 0.11, 0.08, 0.05, 0.04, 0.08, 0.05, 0.04, 0.1, 0.065, 0.055, 0.1, 0.065, 0.055];
const HEAVY = [3, 2.4, 1, 1.6, 0.7, 0.5, 1.6, 0.7, 0.5, 2, 1, 0.7, 2, 1, 0.7];
const STEP = 1 / 60, G = -18, REST = 0.45, LONGEST = 5, TURNS = 6, MOST = 8;
/** What each joint hangs on: 0 hips, 1 between, 2 chest, 3 head, then the limbs by the point they start from. */
const groupOf = (name: string, up: (n: string) => string): number => {
  for (let n = name; n; n = up(n)) {
    const k = n === 'spine_01' || n === 'spine_02' ? 1 : n === 'spine_03' || n.startsWith('clavicle') ? 2 : n === 'neck_01' || n === 'Head' ? 3 : n.startsWith('foot') ? 0x10 + (n.endsWith('l') ? KL : KR) : [EL, ER, SL, SR, TL, TR, KL, KR].includes(JOINTS.indexOf(n)) ? 0x10 + JOINTS.indexOf(n) : n === 'pelvis' || n === 'root' ? 0 : -1;
    if (k >= 0) return k;
  }
  return 0;
};
let groups: Int8Array | null = null, points: number[] = [];
const PARENT: Record<string, string> = {};
for (const s of ['l', 'r']) for (const f of ['index', 'middle', 'pinky', 'ring', 'thumb']) for (let k = 1; k < 4; k++) PARENT[`${f}_0${k}_${s}`] = `lowerarm_${s}`;
for (const s of ['l', 'r']) { PARENT[`hand_${s}`] = `lowerarm_${s}`; PARENT[`ball_${s}`] = `calf_${s}`; }

const tr = newTrace(), a3 = new Float32Array(3), inv = [0, 0, 0, 1], qa = [0, 0, 0, 1], qb = [0, 0, 0, 1], qc = [0, 0, 0, 1];
const conj = (o: Q, q: Q, i = 0): void => { o[0] = -q[i]; o[1] = -q[i + 1]; o[2] = -q[i + 2]; o[3] = q[i + 3]; };
/** The smallest turn from one direction to another. */
function arc(o: Q, ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
  const k = Math.hypot(ax, ay, az) * Math.hypot(bx, by, bz) || 1, w = k + ax * bx + ay * by + az * bz;
  if (w < 1e-5 * k) { const l = Math.hypot(ax, ay) || 1; o[0] = -ay / l; o[1] = ax / l; o[2] = 0; o[3] = 0; return; }
  const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, l = 1 / Math.hypot(x, y, z, w);
  o[0] = x * l; o[1] = y * l; o[2] = z * l; o[3] = w * l;
}
/** A frame from a sideways and an upward line. */
function frame(o: Q, p: Float32Array, l: number, r: number, low: number, high: number): void {
  let x = p[r * 3] - p[l * 3], y = p[r * 3 + 1] - p[l * 3 + 1], z = p[r * 3 + 2] - p[l * 3 + 2]; const n = Math.hypot(x, y, z) || 1; x /= n; y /= n; z /= n;
  let u = p[high * 3] - p[low * 3], v = p[high * 3 + 1] - p[low * 3 + 1], w = p[high * 3 + 2] - p[low * 3 + 2]; const d = u * x + v * y + w * z; u -= x * d; v -= y * d; w -= z * d;
  const m = Math.hypot(u, v, w) || 1; qBasis(o, x, y, z, u / m, v / m, w / m);
}

export interface Shove { x: number; y: number; z: number; dx: number; dy: number; dz: number; power: number }
/** Bodies falling right now, oldest first. */
const falling: Ragdoll[] = [];

export class Ragdoll {
  /** The world it falls in; the game sets it with every map. */
  static col: Collider | null = null;
  /** The world's frame was moved. */
  static move(dx: number, dz: number): void { for (const r of falling) { r.x += dx; r.z += dz; for (const a of [r.p, r.o, r.was, r.p0, r.start]) for (let i = 0; i < a.length; i += 3) { a[i] += dx; a[i + 2] += dz; } } }
  static clear(): void { for (const r of falling) r.asleep = true; falling.length = 0; }
  asleep = false;
  /** Its pool has been laid. */
  bled = false;
  /** Hips in the world, how fast they move over the ground and whether they touch it. */
  x = 0; y = 0; z = 0; speed = 0; low = false; vx = 0; vz = 0;
  private readonly p = new Float32Array(N * 3); private readonly o = new Float32Array(N * 3); private readonly was = new Float32Array(N * 3);
  private readonly long = new Float32Array(STICKS.length);
  /** The pose at death, in world space, and the starting frames of hips and chest. */
  private readonly q0: Float32Array; private readonly p0: Float32Array; private readonly start = new Float32Array(N * 3);
  private readonly hip0 = [0, 0, 0, 1]; private readonly chest0 = [0, 0, 0, 1];
  private readonly turn = new Float32Array(32 * 4);
  private t = 0; private still = 0; private debt = 0;

  /** From the last pose drawn, with `m` its place in the world. */
  constructor(pose: Pose, rootQ: Q, rx: number, ry: number, rz: number, vx: number, vy: number, vz: number, hit: Shove | null) {
    const { n, wp, wq } = pose;
    if (!groups) { const names = pose.rig.joints; groups = Int8Array.from(names, (j) => groupOf(j, (k) => PARENT[k] ?? '')); points = JOINTS.map((j) => pose.J[j]); }
    this.q0 = new Float32Array(n * 4); this.p0 = new Float32Array(n * 3);
    for (let j = 0; j < n; j++) {
      qMul(this.q0, j * 4, rootQ, 0, wq, j * 4); qRot(this.p0, j * 3, rootQ, 0, wp[j * 3], wp[j * 3 + 1], wp[j * 3 + 2]);
      this.p0[j * 3] += rx; this.p0[j * 3 + 1] += ry; this.p0[j * 3 + 2] += rz;
    }
    for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) this.p[i * 3 + k] = this.start[i * 3 + k] = this.was[i * 3 + k] = this.p0[points[i] * 3 + k];
    STICKS.forEach(([a, b], i) => { this.long[i] = Math.hypot(this.p[a * 3] - this.p[b * 3], this.p[a * 3 + 1] - this.p[b * 3 + 1], this.p[a * 3 + 2] - this.p[b * 3 + 2]); });
    frame(this.hip0, this.p, TL, TR, PEL, NECK); frame(this.chest0, this.p, SL, SR, PEL, NECK);
    for (let i = 0; i < N; i++) {
      let x = vx, y = Math.max(-6, vy), z = vz;
      if (hit) {
        // Most of the push goes in where the bullet did; the rest of the body is dragged after it.
        const d = Math.hypot(this.p[i * 3] - hit.x, this.p[i * 3 + 1] - hit.y, this.p[i * 3 + 2] - hit.z), k = hit.power * (0.28 + Math.exp(-d * d * 9)) ;
        x += hit.dx * k; y += hit.dy * k + 0.25 * k * (i === NECK || i === HEAD ? 1 : 0); z += hit.dz * k;
      }
      // Knees go first.
      if (i === KL || i === KR) { qRot(a3, 0, this.hip0, 0, 0, 0, 1); x += a3[0] * 1.3; z += a3[2] * 1.3; }
      this.o[i * 3] = this.p[i * 3] - x * STEP; this.o[i * 3 + 1] = this.p[i * 3 + 1] - y * STEP; this.o[i * 3 + 2] = this.p[i * 3 + 2] - z * STEP;
    }
    if (falling.length >= MOST) falling.shift()!.asleep = true;
    falling.push(this);
  }
  /** Shoved again while down. */
  push(h: Shove): void {
    for (let i = 0; i < N; i++) { const d = Math.hypot(this.p[i * 3] - h.x, this.p[i * 3 + 1] - h.y, this.p[i * 3 + 2] - h.z), k = h.power * 0.7 * Math.exp(-d * d * 12) * STEP; this.o[i * 3] -= h.dx * k; this.o[i * 3 + 1] -= (h.dy + 0.25) * k; this.o[i * 3 + 2] -= h.dz * k; }
    this.wake();
  }
  private wake(): void { this.still = 0; this.t = Math.min(this.t, LONGEST - 1); if (this.asleep) { this.asleep = false; if (falling.length >= MOST) falling.shift()!.asleep = true; falling.push(this); } }
  stop(): void { const i = falling.indexOf(this); if (i >= 0) falling.splice(i, 1); this.asleep = true; }

  /** `sx, sy, sz`: where the server has the body. */
  update(dt: number, sx: number, sy: number, sz: number): void {
    const col = Ragdoll.col, far = Math.hypot(this.p[0] - sx, this.p[2] - sz);
    if (this.asleep && (far > REST + 0.1 || this.p[1] < sy - 0.5 || this.p[1] > sy + 1.4)) this.wake();
    if (this.asleep || !col) return;
    // Moved by somebody, or somewhere else altogether.
    if (far > 3) { const dx = sx - this.p[0], dy = sy + 0.2 - this.p[1], dz = sz - this.p[2]; for (let i = 0; i < N; i++) { for (const a of [this.p, this.o]) { a[i * 3] += dx; a[i * 3 + 1] += dy; a[i * 3 + 2] += dz; } } }
    this.debt = Math.min(this.debt + dt, STEP * 3);
    while (this.debt >= STEP) { this.debt -= STEP; this.tick(col, sx, sy, sz); }
    if (this.still > 0.5 || this.t > LONGEST) this.stop();
  }
  private tick(col: Collider, sx: number, sy: number, sz: number): void {
    const { p, o, was } = this;
    this.t += STEP;
    was.set(p);
    for (let i = 0; i < N * 3; i++) { const v = (p[i] - o[i]) * 0.992; p[i] += Math.max(-0.3, Math.min(0.3, v)) + (i % 3 === 1 ? G * STEP * STEP : 0); }
    for (let n = 0; n < TURNS; n++) {
      for (let i = 0; i < STICKS.length; i++) { const s = STICKS[i]; this.keep(s[0], s[1], this.long[i], s[2], false); }
      for (const s of APART) this.keep(s[0], s[1], s[2], 0.6, true);
      frame(qa, p, TL, TR, PEL, NECK); qRot(a3, 0, qa, 0, 0, 0, 1);
      this.bend(TL, KL, FL, 1); this.bend(TR, KR, FR, 1);
      frame(qa, p, SL, SR, PEL, NECK); qRot(a3, 0, qa, 0, 0, 0, 1);
      this.bend(SL, EL, HL, -1); this.bend(SR, ER, HR, -1);
      // The hips stay with the body the server knows.
      const dx = p[0] - sx, dz = p[2] - sz, d = Math.hypot(dx, dz);
      if (d > REST) { const k = (d - REST) / d; p[0] -= dx * k; p[2] -= dz * k; }
      if (p[1] < sy - 0.3) p[1] = sy - 0.3; else if (p[1] > sy + 1.2) p[1] = sy + 1.2;
    }
    let most = 0; this.low = false;
    for (let i = 0; i < N; i++) {
      const k = i * 3;
      let x = was[k], y = was[k + 1], z = was[k + 2], dx = p[k] - x, dy = p[k + 1] - y, dz = p[k + 2] - z, touch = false;
      for (let n = 0; n < 3; n++) {
        col.sweep(x, y, z, dx, dy, dz, ROUND[i], 0, tr);
        if (tr.stuck) { x += dx; y += dy; z += dz; break; }
        x += dx * tr.t; y += dy * tr.t; z += dz * tr.t;
        if (tr.brush < 0) break;
        touch = true;
        // What is left of the move slides along the surface.
        const left = 1 - tr.t; dx *= left; dy *= left; dz *= left;
        const into = dx * tr.nx + dy * tr.ny + dz * tr.nz; dx -= tr.nx * into; dy -= tr.ny * into; dz -= tr.nz * into;
        x += tr.nx * 0.0005; y += tr.ny * 0.0005; z += tr.nz * 0.0005;
      }
      p[k] = x; p[k + 1] = y; p[k + 2] = z;
      const drag = touch ? 0.55 : 0; if (touch && (i === PEL || i === NECK)) this.low = true;
      o[k] = was[k] + (x - was[k]) * drag; o[k + 1] = was[k + 1] + (touch ? (y - was[k + 1]) * 0.8 : 0); o[k + 2] = was[k + 2] + (z - was[k + 2]) * drag;
      most = Math.max(most, Math.hypot(x - was[k], y - was[k + 1], z - was[k + 2]));
    }
    this.still = most < 0.005 ? this.still + STEP : 0;
    this.vx = (p[0] - this.x) / STEP; this.vz = (p[2] - this.z) / STEP; this.speed = Math.hypot(this.vx, this.vz);
    this.x = p[0]; this.y = p[1]; this.z = p[2];
  }
  private keep(a: number, b: number, long: number, firm: number, only: boolean): void {
    const { p } = this, i = a * 3, j = b * 3, x = p[j] - p[i], y = p[j + 1] - p[i + 1], z = p[j + 2] - p[i + 2], d = Math.hypot(x, y, z) || 1e-4;
    if (only && d >= long) return;
    const k = ((d - long) / d) * firm, w = HEAVY[a] + HEAVY[b], u = k * (HEAVY[b] / w), v = k * (HEAVY[a] / w);
    p[i] += x * u; p[i + 1] += y * u; p[i + 2] += z * u; p[j] -= x * v; p[j + 1] -= y * v; p[j + 2] -= z * v;
  }
  /** Knees fold forwards, elbows backwards: the middle point keeps to its side (`a3` is the way the body faces). */
  private bend(a: number, m: number, b: number, side: number): void {
    const { p } = this, i = a * 3, j = m * 3, k = b * 3, d = ((p[j] - (p[i] + p[k]) / 2) * a3[0] + (p[j + 1] - (p[i + 1] + p[k + 1]) / 2) * a3[1] + (p[j + 2] - (p[i + 2] + p[k + 2]) / 2) * a3[2]) * side - 0.01;
    if (d >= 0) return;
    for (let c = 0; c < 3; c++) { const s = a3[c] * side * d * 0.35; p[j + c] -= s; p[i + c] += s * 0.5; p[k + c] += s * 0.5; }
  }

  /** Lay the skeleton over the points, for a figure standing at (rx, ry, rz) turned by rootQ. */
  write(pose: Pose, rootQ: Q, rx: number, ry: number, rz: number): void {
    const { p, start, turn } = this, { n, wp, wq } = pose, g = groups!;
    frame(qa, p, TL, TR, PEL, NECK); conj(inv, this.hip0); qMul(turn, 0, qa, 0, inv, 0);
    frame(qa, p, SL, SR, PEL, NECK); conj(inv, this.chest0); qMul(turn, 8, qa, 0, inv, 0);
    // The small of the back is halfway between.
    const s = turn[0] * turn[8] + turn[1] * turn[9] + turn[2] * turn[10] + turn[3] * turn[11] < 0 ? -1 : 1; let l = 0;
    for (let k = 0; k < 4; k++) { turn[4 + k] = turn[k] + turn[8 + k] * s; l += turn[4 + k] ** 2; }
    for (let k = 0; k < 4; k++) turn[4 + k] /= Math.sqrt(l) || 1;
    this.along(3, 2, NECK, HEAD);
    for (const [a, b, up] of [[SL, EL, 2], [EL, HL, 0x10 + SL], [SR, ER, 2], [ER, HR, 0x10 + SR], [TL, KL, 0], [KL, FL, 0x10 + TL], [TR, KR, 0], [KR, FR, 0x10 + TR]]) this.along(0x10 + a, up, a, b);
    conj(inv, rootQ);
    for (let j = 0; j < n; j++) {
      const k = g[j], o = k * 4;
      qMul(qa, 0, turn, o, this.q0, j * 4); qMul(wq, j * 4, inv, 0, qa, 0);
      const mid = k === 1, at = k === 0 ? PEL : k === 1 ? PEL : k < 4 ? NECK : k - 0x10, q = at * 3;
      qRot(a3, 0, turn, o, this.p0[j * 3] - start[q], this.p0[j * 3 + 1] - start[q + 1], this.p0[j * 3 + 2] - start[q + 2]);
      let x = a3[0] + p[q], y = a3[1] + p[q + 1], z = a3[2] + p[q + 2];
      if (mid) { const e = NECK * 3; qRot(a3, 0, turn, o, this.p0[j * 3] - start[e], this.p0[j * 3 + 1] - start[e + 1], this.p0[j * 3 + 2] - start[e + 2]); x = (x + a3[0] + p[e]) / 2; y = (y + a3[1] + p[e + 1]) / 2; z = (z + a3[2] + p[e + 2]) / 2; }
      qRot(wp, j * 3, inv, 0, x - rx, y - ry, z - rz);
    }
  }
  /** One bone: turned with what it hangs on, then the shortest way onto its line. */
  private along(to: number, up: number, a: number, b: number): void {
    const { p, start, turn } = this, i = a * 3, j = b * 3;
    qRot(a3, 0, turn, up * 4, start[j] - start[i], start[j + 1] - start[i + 1], start[j + 2] - start[i + 2]);
    arc(qb, a3[0], a3[1], a3[2], p[j] - p[i], p[j + 1] - p[i + 1], p[j + 2] - p[i + 2]);
    qMul(qc, 0, qb, 0, turn, up * 4); for (let k = 0; k < 4; k++) turn[to * 4 + k] = qc[k];
  }
}
