// The dead coming down: each body is fifteen points joined by sticks (Verlet), started from the very pose it had,
// thrown the way it was hit, and turned back into bone matrices in its own row of the pose texture. A severed head or
// limb is the same with two points. After two seconds it lies still and costs nothing. Only a few tumble like this at
// once: the rest play one of a dozen falls recorded from the same sums at load, and are laid on the ground at the end.
import type { Model, Poses } from './dead-mesh';

/** How steep the ground is under a spot: height there, and its rise per metre in x and z. */
export interface Plane { h: number; gx: number; gz: number }
/** The ground under (x, z) below about `from`, into `out`; h is -1e9 where there is none. */
export type Ground = (x: number, z: number, from: number, out: Plane) => void;

const N = 15, GRAVITY = 16, STEP = 1 / 60;
/** Bodies and pieces there are rows for; recorded falls: rows each and a second, the ways and speeds they were thrown. */
export const SPARE = 64;
const FALL_ROWS = 48, FALL_FPS = 24, WAYS = [Math.PI, 0, Math.PI / 2, -Math.PI / 2], SPEEDS = [2.8, 7, 14];
export const FALLS = WAYS.length * SPEEDS.length * FALL_ROWS;
/** Laying a body on the ground is the dear part: it takes PASSES goes, and a frame pays for only LAND of them. */
const PASSES = 3, LAND = 2;
/** Ages at which a body is laid onto the ground, and stops. */
const SETTLE = 1.45, STILL = 1.7;
export const LIFE = 20;
const P = { PELVIS: 0, CHEST: 1, HEAD: 2, SHL: 3, SHR: 4, ELL: 5, ELR: 6, HAL: 7, HAR: 8, HIL: 9, HIR: 10, KNL: 11, KNR: 12, FTL: 13, FTR: 14 } as const;
const POINT = ['pelvis', 'spine_03', 'Head', 'upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r', 'hand_l', 'hand_r', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'foot_l', 'foot_r'];
/** Half the thickness of the flesh round each point. */
const RADIUS = [0.11, 0.13, 0.1, 0.08, 0.08, 0.05, 0.05, 0.04, 0.04, 0.09, 0.09, 0.07, 0.07, 0.06, 0.06];
/** Sticks [a, b, stiffness], and least distances [a, b, metres] that stop limbs folding into the trunk. */
const STICKS: [number, number, number][] = [
  [0, 9, 1], [0, 10, 1], [9, 10, 1], [0, 1, 1], [1, 3, 1], [1, 4, 1], [3, 4, 1], [9, 1, 0.6], [10, 1, 0.6], [3, 0, 0.6], [4, 0, 0.6], [3, 9, 0.4], [4, 10, 0.4], [3, 10, 0.3], [4, 9, 0.3],
  [1, 2, 1], [3, 2, 0.25], [4, 2, 0.25], [3, 5, 1], [5, 7, 1], [4, 6, 1], [6, 8, 1], [9, 11, 1], [11, 13, 1], [10, 12, 1], [12, 14, 1],
];
const APART: [number, number, number][] = [
  [3, 7, 0.24], [4, 8, 0.24], [7, 0, 0.22], [8, 0, 0.22], [7, 1, 0.22], [8, 1, 0.22], [5, 0, 0.2], [6, 0, 0.2], [9, 13, 0.4], [10, 14, 0.4], [11, 12, 0.18], [13, 14, 0.16], [2, 0, 0.55], [13, 1, 0.6], [14, 1, 0.6], [11, 1, 0.4], [12, 1, 0.4],
];
/** Severed pieces: the joint it starts at, where it ends (a joint, and metres past it), and how thick it is. */
const PIECES: Record<number, { from: string; to: string; past: number; r: number }> = {
  0: { from: 'neck_01', to: 'Head', past: 0.12, r: 0.09 },
  2: { from: 'upperarm_l', to: 'hand_l', past: 0.08, r: 0.05 },
  3: { from: 'upperarm_r', to: 'hand_r', past: 0.08, r: 0.05 },
  4: { from: 'thigh_l', to: 'foot_l', past: 0.02, r: 0.07 },
  5: { from: 'thigh_r', to: 'foot_r', past: 0.02, r: 0.07 },
};

export class Body {
  on = false;
  /** -1 for a whole body, else the limb that came off. */
  limb = -1;
  n = N;
  readonly pos = new Float64Array(N * 3);
  readonly prev = new Float64Array(N * 3);
  /** Per point: x, z of the last look at the ground, and what was found. */
  readonly plane = new Float64Array(N * 5);
  /** The bones it is being blended away from, and where its points were then. */
  readonly start: Float32Array;
  readonly was = new Float64Array(N * 3);
  ox = 0; oy = 0; oz = 0;
  age = 0;
  blend = 0;
  asleep = false;
  settling = false;
  /** Goes spent laying it down. */
  laid = 0;
  /** Above 0 once it has begun to go: seconds of sinking. */
  sink = 0;
  mask = 63;
  tint = 0;
  scale = 1;
  /** Gets its own look at the ground under every point. */
  real = false;
  /** Which recorded fall it is playing, or -1; how that stands, and the pose it came from. */
  canned = -1;
  yaw = 0; pitch = 0; roll = 0; sy = 0; ey = 0; from = 0;
  /** Drawn with the finer mesh, how near that makes it, and whether it has its pool. */
  mid = false;
  away = 0;
  bled = false;
  readonly row: number;
  constructor(row: number, stride: number) { this.row = row; this.start = new Float32Array(stride); }
  get y(): number { return this.oy - this.sink * 0.28; }
}

const at = { h: 0, gx: 0, gz: 0 } as Plane;
/** 3x3 rotations, row by row. */
const M = (): Float64Array => new Float64Array(9);
const low = M(), up = M(), arc = M(), bindLow = M(), bindUp = M(), tmp = M();
function mul(o: Float64Array, oi: number, a: Float64Array, ai: number, b: Float64Array, bi: number): void {
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) tmp[r * 3 + c] = a[ai + r * 3] * b[bi + c] + a[ai + r * 3 + 1] * b[bi + 3 + c] + a[ai + r * 3 + 2] * b[bi + 6 + c];
  for (let k = 0; k < 9; k++) o[oi + k] = tmp[k];
}
/** A frame from a side axis and an up axis: its columns are right, up and ahead. */
function basis(o: Float64Array, xx: number, xy: number, xz: number, yx: number, yy: number, yz: number): void {
  let l = Math.hypot(yx, yy, yz) || 1; yx /= l; yy /= l; yz /= l;
  const k = xx * yx + xy * yy + xz * yz; xx -= yx * k; xy -= yy * k; xz -= yz * k;
  l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
  o[0] = xx; o[1] = yx; o[2] = xy * yz - xz * yy;
  o[3] = xy; o[4] = yy; o[5] = xz * yx - xx * yz;
  o[6] = xz; o[7] = yz; o[8] = xx * yy - xy * yx;
}
/** The shortest turn taking one direction to another. */
function between(o: Float64Array, ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
  const la = Math.hypot(ax, ay, az) || 1, lb = Math.hypot(bx, by, bz) || 1;
  ax /= la; ay /= la; az /= la; bx /= lb; by /= lb; bz /= lb;
  let c = ax * bx + ay * by + az * bz, x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx;
  if (c < -0.999) { x = -ay; y = ax; z = 0; const l = Math.hypot(x, y) || 1; x /= l; y /= l; o[0] = 2 * x * x - 1; o[1] = 2 * x * y; o[2] = 0; o[3] = 2 * x * y; o[4] = 2 * y * y - 1; o[5] = 0; o[6] = 0; o[7] = 0; o[8] = -1; return; }
  const k = 1 / (1 + c);
  o[0] = c + x * x * k; o[1] = x * y * k - z; o[2] = x * z * k + y;
  o[3] = y * x * k + z; o[4] = c + y * y * k; o[5] = y * z * k - x;
  o[6] = z * x * k - y; o[7] = z * y * k + x; o[8] = c + z * z * k;
}

/** The six faces and eight corners of a cube. */
const DIRECTIONS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [1, 1, 1], [1, 1, -1], [1, -1, 1], [1, -1, -1], [-1, 1, 1], [-1, 1, -1], [-1, -1, 1], [-1, -1, -1]];
/** How a joint's matrix is found from the points. */
const Rule = { FOLLOW: 0, LOW: 1, MIX: 2, UP: 3, NECK: 4, SWING: 5 } as const;

export class Fallen {
  readonly bodies: Body[] = [];
  private readonly poses: Poses;
  private ground: Ground;
  private readonly model: Model;
  /** Bind places of every joint, mirrored into our space. */
  private readonly bind: Float32Array;
  private readonly joint: number[];
  private readonly rule: Uint8Array;
  /** For swung joints: which frame it hangs from (a joint, -1 the upper trunk, -2 the lower), and which two points it spans. */
  private readonly hang: Int16Array;
  private readonly span: Int8Array;
  private readonly rot: Float64Array;
  private readonly where: Float64Array;
  private readonly rest = new Float64Array(N * 3);
  private readonly length = STICKS.map(() => 0);
  /** For each vertex: its one main joint, the point it lies round, and its limb. */
  private readonly vJoint: Uint8Array;
  private readonly vPoint: Uint8Array;
  private readonly vLimb: Float32Array;
  /** The vertices that can be the lowest of their joint and point, whichever way up: enough to lay a body by. */
  private readonly few: Uint16Array;
  private readonly gap = new Float64Array(N);
  private owed = 0;
  private landed = 0;
  private readonly fallRow: number;
  /** Where each recorded fall ends: its fifteen points. */
  private readonly ends15 = new Float64Array(WAYS.length * SPEEDS.length * N * 3);
  /** Which way the last wall turned a body, in the horizontal. */
  wall: ((x: number, y: number, z: number, dx: number, dz: number) => boolean) | null = null;

  /** `firstRow` begins SPARE rows for the bodies, then FALLS rows for the recordings. */
  constructor(model: Model, parts: Float32Array, poses: Poses, firstRow: number, ground: Ground) {
    this.model = model; this.poses = poses; this.ground = ground; this.fallRow = firstRow + SPARE;
    const sk = model.skel, bones = sk.names.length, J = sk.id;
    this.bind = Float32Array.from(sk.bindP.flatMap((p) => [-p[0], p[1], p[2]]));
    this.joint = POINT.map((n) => J[n]);
    this.joint.forEach((j, i) => this.rest.set(this.bind.subarray(j * 3, j * 3 + 3), i * 3));
    this.rest[P.HEAD * 3 + 1] += 0.06;
    STICKS.forEach(([a, b], i) => { this.length[i] = this.dist(this.rest, a, b); });
    this.rule = new Uint8Array(bones);
    this.hang = new Int16Array(bones);
    this.span = new Int8Array(bones * 2);
    const rule = (name: string, r: number, hang = 0, a = 0, b = 0) => { const j = J[name]; this.rule[j] = r; this.hang[j] = hang; this.span[j * 2] = a; this.span[j * 2 + 1] = b; };
    rule('root', Rule.LOW); rule('pelvis', Rule.LOW);
    rule('spine_01', Rule.MIX, 35); rule('spine_02', Rule.MIX, 70);
    rule('spine_03', Rule.UP); rule('clavicle_l', Rule.UP); rule('clavicle_r', Rule.UP);
    rule('neck_01', Rule.NECK);
    for (const [s, k] of [['l', 0], ['r', 1]] as const) {
      rule(`upperarm_${s}`, Rule.SWING, -1, P.SHL + k, P.ELL + k);
      rule(`lowerarm_${s}`, Rule.SWING, J[`upperarm_${s}`], P.ELL + k, P.HAL + k);
      rule(`thigh_${s}`, Rule.SWING, -2, P.HIL + k, P.KNL + k);
      rule(`calf_${s}`, Rule.SWING, J[`thigh_${s}`], P.KNL + k, P.FTL + k);
    }
    this.rot = new Float64Array(bones * 9);
    this.where = new Float64Array(bones * 3);
    const r = this.rest;
    basis(bindLow, r[30] - r[27], r[31] - r[28], r[32] - r[29], r[3] - r[0], r[4] - r[1], r[5] - r[2]);
    basis(bindUp, r[12] - r[9], r[13] - r[10], r[14] - r[11], r[3] - r[0], r[4] - r[1], r[5] - r[2]);
    // Which point each vertex lies round: that of its joint, or the nearer end of a limb bone.
    const verts = model.positions.length / 3;
    this.vJoint = new Uint8Array(verts); this.vPoint = new Uint8Array(verts); this.vLimb = new Float32Array(verts);
    for (let v = 0; v < verts; v++) {
      let best = 0;
      for (let k = 1; k < 4; k++) if (model.weights[v * 4 + k] > model.weights[v * 4 + best]) best = k;
      const j = model.joints[v * 4 + best], name = sk.names[j], side = name.endsWith('_r') ? 1 : 0;
      let ends: number[];
      if (name.startsWith('upperarm')) ends = [P.SHL + side, P.ELL + side];
      else if (name.startsWith('lowerarm')) ends = [P.ELL + side, P.HAL + side];
      else if (name.startsWith('thigh')) ends = [P.HIL + side, P.KNL + side];
      else if (name.startsWith('calf')) ends = [P.KNL + side, P.FTL + side];
      else if (name.startsWith('foot') || name.startsWith('ball')) ends = [P.FTL + side];
      else if (/^(hand|index|middle|ring|pinky|thumb)/.test(name)) ends = [P.HAL + side];
      else if (name === 'Head' || name === 'jaw') ends = [P.HEAD];
      else if (name === 'pelvis' || name === 'root' || name === 'spine_01') ends = [P.PELVIS];
      else ends = [P.CHEST];
      const d = (i: number) => Math.hypot(model.positions[v * 3] - r[i * 3], model.positions[v * 3 + 1] - r[i * 3 + 1], model.positions[v * 3 + 2] - r[i * 3 + 2]);
      this.vJoint[v] = j;
      this.vPoint[v] = ends.length > 1 && d(ends[1]) < d(ends[0]) ? ends[1] : ends[0];
      this.vLimb[v] = parts[v * 2];
    }
    const far = new Map<number, number>(), reach = (v: number, d: number) => model.positions[v * 3] * DIRECTIONS[d][0] + model.positions[v * 3 + 1] * DIRECTIONS[d][1] + model.positions[v * 3 + 2] * DIRECTIONS[d][2];
    for (let v = 0; v < verts; v++) for (let d = 0; d < DIRECTIONS.length; d++) {
      const key = ((this.vJoint[v] * N + this.vPoint[v]) * 8 + this.vLimb[v]) * DIRECTIONS.length + d, best = far.get(key);
      if (best === undefined || reach(v, d) > reach(best, d)) far.set(key, v);
    }
    this.few = Uint16Array.from(new Set(far.values()));
    for (let i = 0; i < SPARE; i++) this.bodies.push(new Body(firstRow + i, poses.stride));
  }

  private dist(p: ArrayLike<number>, a: number, b: number): number { return Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]); }

  /** A free body, or the one that has been down longest. */
  private take(cap: number, piece: boolean): Body {
    let free: Body | null = null, oldest: Body | null = null, first: Body | null = null, count = 0;
    for (const b of this.bodies) {
      if (!b.on) { free ??= b; continue; }
      if (!first || b.age > first.age) first = b;
      if ((b.limb >= 0) !== piece || b.sink > 0) continue;
      count++;
      if (!oldest || b.age > oldest.age) oldest = b;
    }
    if (count >= cap && oldest) oldest.sink = 1e-3;
    return free ?? first!;
  }

  private reset(b: Body, limb: number, x: number, y: number, z: number, mask: number, tint: number, scale: number): void {
    b.on = true; b.limb = limb; b.n = limb < 0 ? N : 2; b.ox = x; b.oy = y; b.oz = z; b.age = 0; b.blend = limb < 0 ? 1 : 0; b.asleep = false; b.settling = false; b.laid = 0; b.sink = 0; b.real = false; b.mid = false; b.bled = false; b.canned = -1; b.mask = mask; b.tint = tint; b.scale = scale;
    for (let i = 0; i < b.n; i++) b.plane[i * 5] = 1e9;
  }

  /**
   * A body goes down. `m` is a place(…) matrix and `rows` the pose it had (A, B, how far between); (vx, vy, vz) is the
   * throw, felt most up top, and (sx, sz) what it was already running at.
   */
  drop(cap: number, m: Float32Array, rows: Float32Array, mask: number, tint: number, scale: number, vx: number, vy: number, vz: number, sx: number, sz: number): Body {
    const b = this.take(cap, false), x = m[12], y = m[13], z = m[14], { data, stride } = this.poses;
    this.reset(b, -1, x, y, z, mask, tint, scale);
    // The bones as they are drawn now, turned into the world about the body's own feet.
    const a = rows[0] * stride, c = rows[1] * stride, k = rows[2], out = b.start;
    for (let j = 0; j < stride; j += 12) {
      for (let r = 0; r < 3; r++) for (let col = 0; col < 4; col++) {
        const i0 = data[a + j + col] * (1 - k) + data[c + j + col] * k, i1 = data[a + j + 4 + col] * (1 - k) + data[c + j + 4 + col] * k, i2 = data[a + j + 8 + col] * (1 - k) + data[c + j + 8 + col] * k;
        // A thin instance matrix lists the images of the axes: element [row][col] is m[col * 4 + row].
        out[j + r * 4 + col] = (m[r] * i0 + m[4 + r] * i1 + m[8 + r] * i2) / scale;
      }
    }
    for (let i = 0; i < N; i++) {
      const o = this.joint[i] * 12, r = this.rest, px = r[i * 3], py = r[i * 3 + 1], pz = r[i * 3 + 2], i3 = i * 3;
      const wx = x + (out[o] * px + out[o + 1] * py + out[o + 2] * pz + out[o + 3]) * scale;
      const wy = y + (out[o + 4] * px + out[o + 5] * py + out[o + 6] * pz + out[o + 7]) * scale;
      const wz = z + (out[o + 8] * px + out[o + 9] * py + out[o + 10] * pz + out[o + 11]) * scale;
      b.pos[i3] = wx; b.pos[i3 + 1] = wy; b.pos[i3 + 2] = wz;
      // Heads and shoulders go first, feet trail, and no two halves alike, so it turns over.
      const high = Math.min(1.5, Math.max(0.25, (wy - y) / 1.1)), side = 0.85 + Math.random() * 0.3;
      b.prev[i3] = wx - (vx * high * side + sx + (Math.random() - 0.5) * 0.8) * STEP;
      b.prev[i3 + 1] = wy - (vy * (0.6 + 0.4 * high) + (Math.random() - 0.5) * 0.6) * STEP;
      b.prev[i3 + 2] = wz - (vz * high * side + sz + (Math.random() - 0.5) * 0.8) * STEP;
    }
    this.pose(b);
    return b;
  }

  /** A head or a limb on its own, from where it was in that pose. */
  sever(m: Float32Array, rows: Float32Array, limb: number, mask: number, tint: number, scale: number, vx: number, vy: number, vz: number): void {
    const piece = PIECES[limb];
    if (!piece) return;
    const b = this.take(20, true), { data, stride } = this.poses, J = this.model.skel.id;
    this.reset(b, limb, m[12], m[13], m[14], (1 << limb) | 64 | (mask & 128), tint, scale);
    const end = (name: string, past: number, i: number) => {
      const j = J[name], a = rows[0] * stride + j * 12, px = this.bind[j * 3], py = this.bind[j * 3 + 1], pz = this.bind[j * 3 + 2];
      const x = data[a] * px + data[a + 1] * py + data[a + 2] * pz + data[a + 3], y = data[a + 4] * px + data[a + 5] * py + data[a + 6] * pz + data[a + 7], z = data[a + 8] * px + data[a + 9] * py + data[a + 10] * pz + data[a + 11];
      b.pos[i * 3] = m[0] * x + m[4] * y + m[8] * z + m[12];
      b.pos[i * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13] + past;
      b.pos[i * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
    };
    end(piece.from, 0, 0); end(piece.to, piece.past, 1);
    for (let i = 0; i < 6; i++) b.prev[i] = b.pos[i] - (i % 3 === 0 ? vx : i % 3 === 1 ? vy : vz) * STEP - (Math.random() - 0.5) * 0.07;
    this.pose(b);
  }

  /** The two ends of a piece as they are in the bind pose. */
  private ends(b: Body, out: Float64Array): void {
    const piece = PIECES[b.limb], J = this.model.skel.id;
    for (let c = 0; c < 3; c++) { out[c] = this.bind[J[piece.from] * 3 + c]; out[3 + c] = this.bind[J[piece.to] * 3 + c] + (c === 1 ? piece.past : 0); }
  }
  private readonly two = new Float64Array(6);
  private radius(b: Body, i: number): number { return b.limb < 0 ? RADIUS[i] : PIECES[b.limb].r; }

  update(dt: number): void {
    this.owed = Math.min(0.1, this.owed + dt);
    const steps = Math.floor(this.owed / STEP);
    this.owed -= steps * STEP;
    this.landed = 0;
    for (const b of this.bodies) {
      if (!b.on) continue;
      if (b.sink > 0) { b.sink += dt; if (b.sink > 1.8) b.on = false; continue; }
      if (b.asleep) { b.age += dt; if (b.age > LIFE) b.sink = 1e-3; continue; }
      if (b.canned >= 0) {
        // It holds the end of its recording until it has been laid down.
        b.age += dt;
        if (b.age >= STILL && this.landed < LAND) this.settle(b);
        continue;
      }
      if (b.laid && !b.settling) {
        if (this.landed < LAND) this.settle(b);
        continue;
      }
      if (!steps) continue;
      for (let s = 0; s < steps; s++) this.step(b);
      if (b.blend > 0 && !b.settling) b.blend = Math.max(0, b.blend - steps * STEP / 0.14);
      if (b.settling) {
        b.blend = Math.max(0, 1 - (b.age - SETTLE) / (STILL - SETTLE));
        if (b.age >= STILL) { b.asleep = true; b.blend = 0; this.pose(b); }
        else this.write(b);
        continue;
      }
      // Still in the air (off a roof): give it longer before it is laid down.
      this.look(b, 0, b.pos[0], b.pos[1], b.pos[2]);
      if (b.age >= SETTLE && this.landed < LAND && (b.pos[1] - at.h < 0.55 || b.age > 4)) this.settle(b);
      else this.pose(b);
    }
  }

  /** Record the falls, thrown each way at each speed from the standing pose in `rows`, on flat ground. */
  async record(rows: Float32Array, breathe: () => Promise<unknown>): Promise<void> {
    const ground = this.ground, wall = this.wall, m = new Float32Array(16), b = this.bodies[0], { data, stride } = this.poses;
    m[0] = m[5] = m[10] = m[15] = 1;
    for (let v = 0; v < WAYS.length * SPEEDS.length; v++) {
      await breathe();
      const speed = SPEEDS[Math.floor(v / WAYS.length)], way = WAYS[v % WAYS.length];
      this.ground = (_x, _z, _from, out) => { out.h = out.gx = out.gz = 0; };
      this.wall = null;
      this.drop(1, m, rows, 63, 0, 1, Math.sin(way) * speed, 0.7 + speed * 0.24, Math.cos(way) * speed, 0, 0);
      b.real = true;
      for (let f = 0; f < FALL_ROWS; f++) {
        data.copyWithin((this.fallRow + v * FALL_ROWS + f) * stride, b.row * stride, (b.row + 1) * stride);
        this.poses.touch(this.fallRow + v * FALL_ROWS + f);
        this.update(1 / FALL_FPS);
      }
      this.ends15.set(b.pos, v * N * 3);
      // A head, an arm and a recorded fall too, so that nothing is run for the first time in a fight.
      if (v < 2) { this.sever(m, rows, v ? 2 : 0, 0, 0, 1, 1, 3, 1); this.play(40, v, 0, 0, 0, 0, 0, 0, 0, 0, 63, 0, 1); }
      for (let f = 0; f < 130; f++) this.update(STEP);
      this.measure(b, this.gap);
      this.clear();
      this.ground = ground; this.wall = wall;
    }
    // Starting one is run until the engine has compiled it properly.
    for (let i = 0; i < 60; i++) {
      if (i % 15 === 0) await breathe();
      this.drop(40, m, rows, 63, 0, 1, 1, 2, 3, 0, 0);
      this.clear();
    }
  }

  /**
   * The recorded fall that throws it toward `toward` at `speed` while facing nearest to how it stood. Returns which; the
   * way it must then face goes in `out.yaw`, and where it comes to rest, from its feet, in `out.x` and `out.z`.
   */
  choose(toward: number, facing: number, speed: number, out: { yaw: number; x: number; z: number }): number {
    let way = 0, off = 9;
    for (let w = 0; w < WAYS.length; w++) {
      const d = Math.abs(Math.atan2(Math.sin(toward - WAYS[w] - facing), Math.cos(toward - WAYS[w] - facing)));
      if (d < off) { off = d; way = w; }
    }
    const v = (speed < 4.5 ? 0 : speed < 10 ? 1 : 2) * WAYS.length + way, yaw = toward - WAYS[way], c = Math.cos(yaw), s = Math.sin(yaw), x = this.ends15[v * N * 3], z = this.ends15[v * N * 3 + 2];
    out.yaw = yaw; out.x = c * x + s * z; out.z = c * z - s * x;
    return v;
  }

  /** A body that plays a recorded fall: from (x, y, z) facing `yaw`, ending at height `ey`, tilted to the ground there. */
  play(cap: number, v: number, x: number, y: number, z: number, yaw: number, pitch: number, roll: number, ey: number, from: number, mask: number, tint: number, scale: number): Body {
    const b = this.take(cap, false);
    this.reset(b, -1, x, y, z, mask, tint, scale);
    b.canned = v; b.yaw = yaw; b.pitch = pitch; b.roll = roll; b.sy = y; b.ey = ey; b.from = from; b.blend = 0;
    // Its points are put at once where they will be drawn at the end: the same turn as place(), roll, pitch, then yaw.
    const c = Math.cos(yaw), s = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll), end = this.ends15;
    for (let i = 0, o = v * N * 3; i < N * 3; i += 3, o += 3) {
      const ex = end[o] * scale, ey0 = end[o + 1] * scale, ez = end[o + 2] * scale, rx = cr * ex - sr * ey0, ry = sr * ex + cr * ey0, py = cp * ry - sp * ez, pz = sp * ry + cp * ez;
      b.pos[i] = b.prev[i] = x + c * rx + s * pz; b.pos[i + 1] = b.prev[i + 1] = ey + py; b.pos[i + 2] = b.prev[i + 2] = z - s * rx + c * pz;
    }
    return b;
  }

  /** The two rows a recorded fall shows at its age, into `out` as (row, row, how far between). */
  frame(b: Body, out: Float32Array): void {
    const f = Math.min(FALL_ROWS - 1, b.age * FALL_FPS), a = Math.floor(f);
    out[0] = this.fallRow + b.canned * FALL_ROWS + a;
    out[1] = this.fallRow + b.canned * FALL_ROWS + Math.min(FALL_ROWS - 1, a + 1);
    out[2] = f - a;
  }

  /** The ground under a point of a body: looked up again only once the point has moved on. */
  private look(b: Body, i: number, x: number, y: number, z: number): void {
    // A body far off takes the plane under its middle for all of itself.
    const k = (b.real ? i : 0) * 5, p = b.plane, far = b.real ? 0.22 : 0.6;
    if (Math.abs(p[k] - x) + Math.abs(p[k + 1] - z) > far) {
      this.ground(x, z, y + 0.35, at);
      p[k] = x; p[k + 1] = z; p[k + 2] = at.h; p[k + 3] = at.gx; p[k + 4] = at.gz;
    }
    at.gx = p[k + 3]; at.gz = p[k + 4];
    at.h = p[k + 2] + at.gx * (x - p[k]) + at.gz * (z - p[k + 1]);
  }

  private step(b: Body): void {
    b.age += STEP;
    const { pos, prev, n } = b, air = b.age < 1 ? 0.998 : Math.max(0.8, 0.998 - (b.age - 1) * 0.3);
    if (b.settling) return;
    for (let i = 0; i < n * 3; i += 3) {
      const x = pos[i], y = pos[i + 1], z = pos[i + 2];
      pos[i] += (x - prev[i]) * air; pos[i + 1] += (y - prev[i + 1]) * air - GRAVITY * STEP * STEP; pos[i + 2] += (z - prev[i + 2]) * air;
      prev[i] = x; prev[i + 1] = y; prev[i + 2] = z;
    }
    // A body flung at a wall stops against it.
    if (b.real && this.wall) {
      const dx = pos[0] - prev[0], dz = pos[2] - prev[2];
      if (dx * dx + dz * dz > 0.004 && this.wall(prev[0], prev[1], prev[2], dx * 2.5, dz * 2.5)) for (let i = 0; i < n * 3; i += 3) { pos[i] = prev[i] - (pos[i] - prev[i]) * 0.15; pos[i + 2] = prev[i + 2] - (pos[i + 2] - prev[i + 2]) * 0.15; }
    }
    for (let k = 0; k < 4; k++) {
      if (b.limb < 0) {
        for (let s = 0; s < STICKS.length; s++) this.hold(pos, STICKS[s][0], STICKS[s][1], this.length[s] * b.scale, STICKS[s][2], false);
        for (let s = 0; s < APART.length; s++) this.hold(pos, APART[s][0], APART[s][1], APART[s][2] * b.scale, 0.5, true);
      } else { this.ends(b, this.two); this.hold(pos, 0, 1, Math.hypot(this.two[3] - this.two[0], this.two[4] - this.two[1], this.two[5] - this.two[2]), 1, false); }
      for (let i = 0; i < n; i++) {
        const o = i * 3, was = prev[o + 1];
        this.look(b, i, pos[o], Math.max(pos[o + 1], was), pos[o + 2]);
        const rest = at.h + this.radius(b, i) * b.scale;
        if (pos[o + 1] >= rest) continue;
        const fall = was - pos[o + 1];
        pos[o + 1] = rest;
        if (k === 3) {
          // It drags to a stop, and a hard landing comes back up a little.
          const grip = Math.hypot(pos[o] - prev[o], pos[o + 2] - prev[o + 2]) > 0.09 ? 0.16 : 0.42;
          prev[o] += (pos[o] - prev[o]) * grip; prev[o + 2] += (pos[o + 2] - prev[o + 2]) * grip;
          prev[o + 1] = rest + (fall > 3 * STEP ? -Math.min(fall, 0.2) * 0.3 : 0);
        }
      }
    }
  }

  private hold(p: Float64Array, a: number, b: number, length: number, stiff: number, atLeast: boolean): void {
    const i = a * 3, j = b * 3, dx = p[j] - p[i], dy = p[j + 1] - p[i + 1], dz = p[j + 2] - p[i + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < 1e-6 || (atLeast && d >= length)) return;
    const k = ((d - length) / d) * 0.5 * stiff;
    p[i] += dx * k; p[i + 1] += dy * k; p[i + 2] += dz * k;
    p[j] -= dx * k; p[j + 1] -= dy * k; p[j + 2] -= dz * k;
  }

  /**
   * How far the lowest flesh round each point is above the ground it lies on (negative: below). `fresh` looks again,
   * and under every vertex.
   */
  measure(b: Body, out: Float64Array, fresh = false): void {
    const { data, stride } = this.poses, o = b.row * stride, pos = this.model.positions, s = b.scale, y0 = b.y;
    out.fill(1e9);
    const count = fresh ? this.vJoint.length : this.few.length;
    for (let k = 0; k < count; k++) {
      const v = fresh ? k : this.few[k], limb = this.vLimb[v];
      if (limb < 6 && !(b.mask & (1 << limb))) continue;
      const a = o + this.vJoint[v] * 12, x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2], i = b.limb < 0 ? this.vPoint[v] : 0;
      const wx = b.ox + (data[a] * x + data[a + 1] * y + data[a + 2] * z + data[a + 3]) * s;
      const wy = y0 + (data[a + 4] * x + data[a + 5] * y + data[a + 6] * z + data[a + 7]) * s;
      const wz = b.oz + (data[a + 8] * x + data[a + 9] * y + data[a + 10] * z + data[a + 11]) * s;
      if (fresh) this.ground(wx, wz, b.pos[i * 3 + 1] + 0.35, at);
      else this.look(b, i, b.pos[i * 3], b.pos[i * 3 + 1], b.pos[i * 3 + 2]);
      const gap = wy - (fresh ? at.h : at.h + at.gx * (wx - b.pos[i * 3]) + at.gz * (wz - b.pos[i * 3 + 2]));
      if (gap < out[i]) out[i] = gap;
    }
  }

  /**
   * Lay it down, one go at a time: every part of the body goes to meet the ground beneath it. It is drawn as it was until
   * the last go, and then eased over.
   */
  private settle(b: Body): void {
    this.landed++;
    const { data, stride } = this.poses, from = b.row * stride;
    if (!b.laid) {
      // The end of a recording: its points are already where it is drawn.
      if (b.canned >= 0) { b.oy = b.ey; b.blend = 0; }
      this.pose(b);
      for (let i = 0; i < stride; i++) b.start[i] = data[from + i];
      b.was.set(b.pos);
      // Every point now gets its own look, however far the body is.
      b.real = true;
      for (let i = 0; i < b.n; i++) b.plane[i * 5] = 1e9;
    } else this.bones(b);
    this.measure(b, this.gap);
    if (b.limb >= 0) { const g = Math.min(this.gap[0], 0.5); if (g < 1e8) { b.pos[1] -= g; b.pos[4] -= g; } }
    else for (let i = 0; i < N; i++) if (this.gap[i] < 1e8 && Math.abs(this.gap[i]) > 0.01) b.pos[i * 3 + 1] -= Math.max(-0.4, Math.min(0.6, this.gap[i])) * (b.laid ? 0.7 : 1);
    if (++b.laid < PASSES) { data.set(b.start, from); return; }
    this.bones(b);
    b.canned = -1; b.settling = true; b.blend = 1; b.age = SETTLE;
    this.write(b);
  }

  private pose(b: Body): void { this.bones(b); if (b.blend > 0) this.write(b); else this.poses.touch(b.row); }
  /** Cross the fresh bones with the ones being left. */
  private write(b: Body): void {
    const { data, stride } = this.poses, o = b.row * stride, k = b.blend;
    if (b.settling) this.bones(b);
    if (k > 0) for (let i = 0; i < stride; i++) data[o + i] += (b.start[i] - data[o + i]) * k;
    this.poses.touch(b.row);
  }

  /** Bone matrices from the points, about the body's origin and at its scale. */
  private bones(b: Body): void {
    const { data, stride } = this.poses, out = b.row * stride, { pos } = b, { bind, rot, where, rule } = this, parents = this.model.skel.parents, bones = parents.length, s = 1 / b.scale;
    if (b.limb >= 0) {
      this.ends(b, this.two);
      const t = this.two;
      between(arc, t[3] - t[0], t[4] - t[1], t[5] - t[2], pos[3] - pos[0], pos[4] - pos[1], pos[5] - pos[2]);
      const x = (pos[0] - b.ox) * s - (arc[0] * t[0] + arc[1] * t[1] + arc[2] * t[2]), y = (pos[1] - b.oy) * s - (arc[3] * t[0] + arc[4] * t[1] + arc[5] * t[2]), z = (pos[2] - b.oz) * s - (arc[6] * t[0] + arc[7] * t[1] + arc[8] * t[2]);
      for (let j = 0; j < bones; j++) { const o = out + j * 12; data[o] = arc[0]; data[o + 1] = arc[1]; data[o + 2] = arc[2]; data[o + 3] = x; data[o + 4] = arc[3]; data[o + 5] = arc[4]; data[o + 6] = arc[5]; data[o + 7] = y; data[o + 8] = arc[6]; data[o + 9] = arc[7]; data[o + 10] = arc[8]; data[o + 11] = z; }
      return;
    }
    const d = (a: number, c: number, k: number) => pos[c * 3 + k] - pos[a * 3 + k];
    // The frames of hips and shoulders, as turns away from how they are in the bind pose.
    basis(low, d(9, 10, 0), d(9, 10, 1), d(9, 10, 2), d(0, 1, 0), d(0, 1, 1), d(0, 1, 2));
    basis(up, d(3, 4, 0), d(3, 4, 1), d(3, 4, 2), d(0, 1, 0), d(0, 1, 1), d(0, 1, 2));
    unbind(low, bindLow); unbind(up, bindUp);
    for (let j = 0; j < bones; j++) {
      const p = parents[j], q = j * 9, j3 = j * 3;
      // Where it sits: carried by its parent, unless it is one of the points itself.
      if (p >= 0) {
        const x = bind[j3] - bind[p * 3], y = bind[j3 + 1] - bind[p * 3 + 1], z = bind[j3 + 2] - bind[p * 3 + 2], u = p * 9;
        for (let c = 0; c < 3; c++) where[j3 + c] = where[p * 3 + c] + rot[u + c * 3] * x + rot[u + c * 3 + 1] * y + rot[u + c * 3 + 2] * z;
      } else for (let c = 0; c < 3; c++) where[j3 + c] = (pos[c] - (c === 0 ? b.ox : c === 1 ? b.oy : b.oz)) * s;
      if (j === this.joint[P.PELVIS]) for (let c = 0; c < 3; c++) where[j3 + c] = (pos[c] - (c === 0 ? b.ox : c === 1 ? b.oy : b.oz)) * s;
      switch (rule[j]) {
        case Rule.LOW: rot.set(low, q); break;
        case Rule.UP: rot.set(up, q); break;
        case Rule.MIX: {
          const k = this.hang[j] / 100;
          basisFrom(rot, q, low, up, k);
          break;
        }
        case Rule.NECK: {
          const x = this.rest[P.HEAD * 3] - bind[j3], y = this.rest[P.HEAD * 3 + 1] - bind[j3 + 1], z = this.rest[P.HEAD * 3 + 2] - bind[j3 + 2];
          between(arc, up[0] * x + up[1] * y + up[2] * z, up[3] * x + up[4] * y + up[5] * z, up[6] * x + up[7] * y + up[8] * z,
            (pos[P.HEAD * 3] - b.ox) * s - where[j3], (pos[P.HEAD * 3 + 1] - b.oy) * s - where[j3 + 1], (pos[P.HEAD * 3 + 2] - b.oz) * s - where[j3 + 2]);
          mul(rot, q, arc, 0, up, 0);
          break;
        }
        case Rule.SWING: {
          const a = this.span[j * 2], c = this.span[j * 2 + 1], h = this.hang[j], frame = h === -1 ? up : h === -2 ? low : rot, fi = h < 0 ? 0 : h * 9, r = this.rest;
          const x = r[c * 3] - r[a * 3], y = r[c * 3 + 1] - r[a * 3 + 1], z = r[c * 3 + 2] - r[a * 3 + 2];
          between(arc, frame[fi] * x + frame[fi + 1] * y + frame[fi + 2] * z, frame[fi + 3] * x + frame[fi + 4] * y + frame[fi + 5] * z, frame[fi + 6] * x + frame[fi + 7] * y + frame[fi + 8] * z, d(a, c, 0), d(a, c, 1), d(a, c, 2));
          mul(rot, q, arc, 0, frame, fi);
          where[j3] = (pos[a * 3] - b.ox) * s; where[j3 + 1] = (pos[a * 3 + 1] - b.oy) * s; where[j3 + 2] = (pos[a * 3 + 2] - b.oz) * s;
          break;
        }
        default: if (p >= 0) for (let c = 0; c < 9; c++) rot[q + c] = rot[p * 9 + c]; else rot.set(low, q);
      }
      const o = out + j * 12;
      for (let r = 0; r < 3; r++) {
        data[o + r * 4] = rot[q + r * 3]; data[o + r * 4 + 1] = rot[q + r * 3 + 1]; data[o + r * 4 + 2] = rot[q + r * 3 + 2];
        data[o + r * 4 + 3] = where[j3 + r] - (rot[q + r * 3] * bind[j3] + rot[q + r * 3 + 1] * bind[j3 + 1] + rot[q + r * 3 + 2] * bind[j3 + 2]);
      }
    }
  }

  shift(dx: number, dz: number): void {
    for (const b of this.bodies) {
      b.ox += dx; b.oz += dz;
      for (let i = 0; i < b.n; i++) { b.pos[i * 3] += dx; b.pos[i * 3 + 2] += dz; b.prev[i * 3] += dx; b.prev[i * 3 + 2] += dz; b.plane[i * 5] += dx; b.plane[i * 5 + 1] += dz; }
    }
  }
  clear(): void { for (const b of this.bodies) b.on = false; this.owed = 0; }
}

/** frame * bind^T: how far a frame has turned from how it was. */
function unbind(o: Float64Array, bindFrame: Float64Array): void {
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) tmp[r * 3 + c] = o[r * 3] * bindFrame[c * 3] + o[r * 3 + 1] * bindFrame[c * 3 + 1] + o[r * 3 + 2] * bindFrame[c * 3 + 2];
  o.set(tmp);
}
/** Part way from one trunk frame to the other. */
function basisFrom(o: Float64Array, oi: number, a: Float64Array, b: Float64Array, k: number): void {
  basis(tmp2, a[0] + (b[0] - a[0]) * k, a[3] + (b[3] - a[3]) * k, a[6] + (b[6] - a[6]) * k, a[1] + (b[1] - a[1]) * k, a[4] + (b[4] - a[4]) * k, a[7] + (b[7] - a[7]) * k);
  o.set(tmp2, oi);
}
const tmp2 = M();
