// The crew's truck: a plain working pickup with a gun on its back. Origin on the ground under its middle, +Z ahead, +X its right.
// Everything that will move, open, bend or break is a piece of its own; panels are dense enough to be crumpled.
import type { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/instancedMesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { PartBit, TRUCK_SCALE } from '@shared/truck';
import { BARE, DARK, Forge, mix, mul, type V } from './forge';
import { toMesh, type Stage } from './stage';

/** Real sizes, in millimetres. */
export const TRUCK_MM = {
  length: 5300, width: 1850, height: 1800, wheelbase: 3100, front: 1700, track: 1560, tyre: 760, tread: 260, rim: 410,
  sill: 430, belt: 1130, bonnet: 1110, cowl: 950, roof: 1780, cabBack: -860, bedFront: -900, bedFloor: 740, tail: -2620, nose: 2480, arch: 465, seatX: 380, seatY: 780, seatZ: -230,
} as const;
const m = (k: keyof typeof TRUCK_MM): number => TRUCK_MM[k] / 1000;
const FRONT = m('front'), REAR = FRONT - m('wheelbase'), R = m('tyre') / 2, NOSE = m('nose'), TAIL = m('tail'), COWL = m('cowl'), BACK = m('cabBack'), BED = m('bedFront'), FLOOR = m('bedFloor'), BELT = m('belt');
const DUST: V = [0.55, 0.45, 0.33], RUBBER: V = [0.075, 0.075, 0.08], TRIM: V = [0.14, 0.14, 0.145], CLOTH: V = [0.27, 0.23, 0.18], STEEL: V = [0.33, 0.34, 0.35], RUST: V = [0.3, 0.19, 0.13];
const { sin, cos, PI, max, min, abs, sqrt } = Math;
const steps = (a: number, b: number, n: number): number[] => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
/** How far out the side of the body is at a height, and how it draws in at both ends. */
const bulge = (y: number): number => { const k = [[0.4, 0.865], [0.55, 0.9], [0.78, 0.925], [0.95, 0.918], [1.06, 0.9], [1.15, 0.865]]; for (let i = 1; i < k.length; i++) if (y <= k[i][0]) { const t = max(0, (y - k[i - 1][0]) / (k[i][0] - k[i - 1][0])); return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * t; } return 0.865; };
const side = (y: number, z: number): number => bulge(y) - 0.1 * max(0, (z - 1.95) / 0.53) ** 2 - 0.03 * max(0, (-2.2 - z) / 0.42) ** 2;
const top = (z: number): number => (z > COWL ? m('bonnet') - 0.075 * ((z - COWL) / (NOSE - COWL)) ** 1.6 : BELT);
const archY = (z: number): number => { let y = m('sill'); for (const a of [FRONT, REAR]) { const d = m('arch') ** 2 - (z - a) ** 2; if (d > 0) y = max(y, R + sqrt(d)); } return y; };

/** Height of the gun's cradle (scaled bed floor + standing gun ergonomics). */
export const GUN_Y = 2.27;
/** How far ahead the wheel sits (scaled). */
export const WHEEL_Z = 0.36 * TRUCK_SCALE;

export interface Pickup {
  root: TransformNode;
  body: Mesh;
  far: Mesh;
  parts: Record<string, Mesh>;
  wheels: (Mesh | InstancedMesh)[];
  glass: Mesh[];
  mirror: StandardMaterial;
  triangles: number;
  farTriangles: number;
  /** Hinge the bonnet cleanly about the rear cowl seam (`0` = closed, `~0.95` = popped, `~0.78` = propped). */
  setBonnet(angleRad: number): void;
  /** Hide/restore removable body bits (`PartBit` bitmask) with zero extra draw calls in normal play. */
  setLost(mask: number, isFar?: boolean, torn?: ArrayLike<number>): void;
  dispose(): void;
}

function wheel(): { f: Forge; capIdxStart: number } {
  const f = new Forge(), w = m('tread') / 2, n = 26, r = m('rim') / 2;
  const lathe = (prof: [number, number][], col: V | ((p: V) => V), out: V): void => f.sheet(prof.map(([x, q]) => steps(0, PI * 2, n).map((a): V => [x, cos(a) * q, sin(a) * q])), col, out);
  const wall = (p: V): V => mix(RUBBER, DUST, 0.12 + 0.3 * max(0, (Math.hypot(p[1], p[2]) - 0.27) / 0.11));
  // `out` only settles which way round: each piece is wound from its first ring outwards.
  for (const s of [-1, 1]) {
    const face = (prof: [number, number][], col: V | ((p: V) => V)): void => lathe(prof.map(([x, q]) => [x * s, q]), col, [s, 0, 0]);
    face([[w * 0.8, r], [w * 0.97, r + 0.03], [w, r + 0.09], [w * 0.93, R - 0.045], [w * 0.84, R - 0.02]], wall);
  }
  for (let i = 0; i < n; i++) { // The tread's floor, then blocks standing on it, the middle ones staggered.
    const a = (i / n) * PI * 2, b = ((i + 1) / n) * PI * 2, q = R - 0.019, o: V = [0, cos((a + b) / 2), sin((a + b) / 2)];
    f.quad([-w * 0.85, cos(a) * q, sin(a) * q], [w * 0.85, cos(a) * q, sin(a) * q], [w * 0.85, cos(b) * q, sin(b) * q], [-w * 0.85, cos(b) * q, sin(b) * q], mul(RUBBER, 0.7), 0, o);
    for (const [x, hw, off, len] of [[-0.098, 0.027, 0, 0.026], [-0.034, 0.024, 0.5, 0.028], [0.034, 0.024, 0, 0.028], [0.098, 0.027, 0.5, 0.026]]) {
      const c = ((i + off) / n) * PI * 2, y: V = [0, cos(c), sin(c)], t: V = [0, -sin(c), cos(c)], tw = x * 0.12 * Math.sign(x);
      f.block([x, y[1] * (R - 0.01), y[2] * (R - 0.01)], [hw, tw * t[1] * Math.sign(x), tw * t[2] * Math.sign(x)], mul(y, 0.01), mul(t, len), mix(RUBBER, DUST, 0.14 + 0.1 * (i % 3)));
    }
  }
  // A pressed steel rim, dished on the outside (+X), with slots, a hub and six nuts; plain drum behind.
  const rim = mix(STEEL, DUST, 0.18);
  lathe([[w * 0.8, r + 0.002], [w * 0.86, r - 0.012], [w * 0.7, r - 0.024], [w * 0.2, r - 0.04]], rim, [1, 0, 0]);
  lathe([[w * 0.2, r - 0.04], [w * 0.36, 0.12], [w * 0.42, 0.075], [w * 0.4, 0.001]], rim, [1, 0, 0]);
  lathe([[-w * 0.8, r], [-w * 0.5, r - 0.03], [-w * 0.45, 0.001]], mul(TRIM, 0.7), [-1, 0, 0]);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * PI * 2, y: V = [0, cos(a), sin(a)], t: V = [0, -sin(a), cos(a)]; f.block([w * 0.27, y[1] * 0.143, y[2] * 0.143], [0.004, 0, 0], mul(y, 0.011), mul(t, 0.022), [0.03, 0.03, 0.03]); }
  // Center hubcap & chrome lug nuts emitted last so subMesh trim cleanly hides a lost hubcap.
  const capIdxStart = f.p.length / 3;
  f.tube([w * 0.38, 0, 0], [w * 0.66, 0, 0], 0.038, 0.032, 12, BARE);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * PI * 2, y = cos(a) * 0.066, z = sin(a) * 0.066; f.tube([w * 0.4, y, z], [w * 0.53, y, z], 0.0105, 0.0105, 6, BARE); }
  return { f, capIdxStart };
}

export function buildPickup(stage: Stage, tint: V = [0.29, 0.41, 0.4]): Pickup {
  const root = new TransformNode('pickup', stage.scene), parts: Record<string, Mesh> = {}, glass: Mesh[] = [], PRIMER: V = [0.47, 0.46, 0.42];
  root.rotationQuaternion = Quaternion.Identity();
  let tris = 0;
  const K = TRUCK_SCALE;
  const done = (name: string, f: Forge, scale = true): Mesh => { if (scale) for (let i = 0; i < f.p.length; i++) f.p[i] *= K; tris += f.p.length / 9; return (parts[name] = f.mesh(stage, name, root)); };
  /** Sun-bleached above, dust from the road below, worn in patches. */
  const paint = (base: V) => (p: V): V => { const low = max(0, min(1, (0.95 - p[1]) / 0.5)), worn = 0.5 + 0.5 * sin(p[0] * 9 + p[2] * 4.3) * sin(p[2] * 6.1 - p[1] * 7); return mix(mix(base, [0.6, 0.62, 0.58], 0.1 + 0.12 * worn * max(0, p[1] - 0.8)), DUST, 0.1 + 0.55 * low * (0.65 + 0.35 * worn)); };
  const body = paint(tint), inner = mul(tint, 0.62), S = [-1, 1];
  const f = new Forge();
  /** One stretch of the side, from the sill or the wheel arch up to the shoulder. */
  const flank = (g: Forge, s: number, z0: number, z1: number, col = body, inset = 0): void => {
    const n = max(3, Math.round(abs(z1 - z0) / 0.085)), rows = steps(z0, z1, n).map((z) => steps(archY(z), top(z), 7).map((y): V => [s * (side(y, z) - inset), y, z]));
    g.sheet(rows, col, [s, 0, 0]);
    if (col === body) for (const [a, b] of [[0.952, 0.998], [0.928, 0.94]]) g.sheet(steps(z0, z1, n).map((z) => [a, b].map((y): V => [s * (side(y, z) + 0.0025), y, z])), paint([0.8, 0.76, 0.64]), [s, 0, 0]);
  };
  const edge = (g: Forge, s: number, z: number, dir: number): void => { const y0 = archY(z), y1 = top(z); for (const [a, b] of steps(y0, y1, 6).slice(1).map((y, i) => [steps(y0, y1, 6)[i], y])) g.quad([s * side(a, z), a, z], [s * side(b, z), b, z], [s * (side(b, z) - 0.05), b, z], [s * (side(a, z) - 0.05), a, z], inner, 0, [0, 0, dir]); };

  // ------------------------------------------------ fixed body: wings, sills, cab shell, bed
  for (const s of S) {
    flank(f, s, COWL + 0.012, NOSE - 0.02); edge(f, s, COWL + 0.012, -1);
    flank(f, s, BACK, -0.445); edge(f, s, -0.445, 1); edge(f, s, BACK, -1);
    flank(f, s, TAIL + 0.03, BED - 0.012); edge(f, s, BED - 0.012, 1);
    // Wing top: from the shoulder in to the bonnet's edge.
    f.sheet(steps(COWL, NOSE - 0.02, 12).map((z) => [[s * side(top(z), z), top(z), z], [s * (side(top(z), z) - 0.03), top(z) + 0.012, z], [s * (0.79 - 0.09 * max(0, (z - 1.95) / 0.53) ** 2), top(z) + 0.012, z]] as V[]), body, [0, 1, 0]);
    f.box([s * 0.8, 0.44, 0.25], [0.13, 0.09, 1.42], mix(inner, DUST, 0.4)); // sill
    f.tube([s * 0.95, 0.36, 0.86], [s * 0.95, 0.36, -0.72], 0.028, 0.028, 8, TRIM); for (const z of [0.7, 0.05, -0.6]) f.tube([s * 0.72, 0.42, z], [s * 0.95, 0.36, z], 0.018, 0.018, 6, TRIM);
    f.box([s * (side(0.88, 2.24) + 0.004), 0.88, 2.24], [0.02, 0.045, 0.1], [0.75, 0.5, 0.16]);
    if (s < 0) { f.tube([-0.905, 1.03, -0.99], [-0.922, 1.03, -0.99], 0.062, 0.058, 18, TRIM); f.box([-0.927, 1.03, -0.99], [0.012, 0.018, 0.075], BARE); }
    // Arches: a black flare outside, a dark well inside.
    for (const a of [FRONT, REAR]) {
      const turn = steps(-0.08, PI + 0.08, 16), at = (t: number, r: number, x: number): V => [s * x, R + sin(t) * r, a + cos(t) * r], x = (t: number, r: number) => side(R + sin(t) * r, a + cos(t) * r), q = m('arch');
      f.sheet(turn.map((t) => [at(t, q + 0.055, x(t, q + 0.05) + 0.002), at(t, q + 0.045, x(t, q + 0.045) + 0.035), at(t, q + 0.005, x(t, q) + 0.04), at(t, q - 0.012, x(t, q) + 0.01)]), mix(TRIM, DUST, 0.2), [s, 0, 0]);
      for (let i = 0; i < 16; i++) { const t = (turn[i] + turn[i + 1]) / 2; f.quad(at(turn[i], q, 0.48), at(turn[i + 1], q, 0.48), at(turn[i + 1], q, x(t, q)), at(turn[i], q, x(t, q)), [0.07, 0.065, 0.06], 0, [0, -sin(t), -cos(t)]); f.tri(at(turn[i], q, 0.48), at(turn[i + 1], q, 0.48), at(PI / 2, 0, 0.48), [0.06, 0.055, 0.05], 0, [s, 0, 0]); }
      for (let i = 1; i < 16; i += 3) f.block(at(turn[i], q + 0.025, x(turn[i], q) + 0.037), [0.004, 0, 0], [0, 0.007, 0], [0, 0, 0.007], BARE);
    }
    // Pillars and the frame round the door's window.
    const A0: V = [s * 0.8, BELT, 0.97], A1: V = [s * 0.645, 1.735, 0.33], C1: V = [s * 0.655, 1.735, -0.45], C0: V = [s * 0.85, BELT, -0.45];
    f.tube(A0, A1, 0.036, 0.03, 8, tint); f.tube(A1, [s * 0.65, 1.735, -0.8], 0.03, 0.03, 8, tint);
    f.sheet(steps(0, 1, 5).map((k) => [[C0[0] + (C1[0] - C0[0]) * k, BELT + (1.745 - BELT) * k, -0.45], [s * (0.855 + (0.66 - 0.855) * k), BELT + (1.745 - BELT) * k, -0.62], [s * (0.8 + (0.62 - 0.8) * k), BELT + (1.745 - BELT) * k, BACK + 0.05 * k]] as V[]), body, [s, 0, 0]);
    f.sheet([[C0, C1].map((p): V => [p[0] - s * 0.05, p[1], p[2]]), [[s * 0.75, BELT, BACK + 0.03], [s * 0.6, 1.735, BACK + 0.06]]], CLOTH, [-s, 0, 0]);
  }
  // Roof, its lining, and the back of the cab.
  const roofZ = steps(0.36, BACK + 0.03, 9), roofX = steps(-0.665, 0.665, 10), crown = (x: number, z: number): number => 1.785 - 0.045 * (x / 0.665) ** 4 - 0.025 * ((z + 0.25) / 0.6) ** 4 - 0.008 * (sin(x * 28) > 0.55 && abs(z + 0.25) < 0.45 ? 1 : 0);
  f.sheet(roofZ.map((z) => roofX.map((x): V => [x, crown(x, z), z])), body, [0, 1, 0]);
  f.sheet([0.33, BACK + 0.05].map((z) => [-0.63, -0.3, 0.3, 0.63].map((x): V => [x, abs(x) > 0.5 ? 1.71 : 1.735, z])), [0.36, 0.33, 0.27], [0, -1, 0]);
  f.box([0, 1.735, 0.335], [1.3, 0.05, 0.06], tint); f.box([0, 1.72, BACK + 0.05], [1.26, 0.07, 0.05], tint);
  f.sheet([m('sill'), 0.8, BELT].map((y) => steps(-side(y, BACK), side(y, BACK), 8).map((x): V => [x, y, BACK])), body, [0, 0, -1]);
  f.sheet([0.52, 0.8, BELT].map((y) => [-0.84, 0, 0.84].map((x): V => [x, y, BACK + 0.03])), CLOTH, [0, 0, 1]);
  f.box([0, BELT + 0.01, BACK + 0.015], [1.66, 0.05, 0.05], tint);
  // Cab floor, firewall, kick panels, tunnel, scuttle and wipers.
  f.box([0, 0.46, 0.08], [1.74, 0.05, 1.88], [0.13, 0.125, 0.12]); f.box([0, 0.78, COWL + 0.01], [1.74, 0.7, 0.06], [0.12, 0.12, 0.12]); f.box([0, 0.56, 0.12], [0.24, 0.16, 1.5], [0.15, 0.145, 0.14], 0, 0, 0.5);
  for (const s of S) f.box([s * 0.84, 0.78, 0.94], [0.06, 0.66, 0.18], [0.13, 0.125, 0.12]);
  f.box([0, top(COWL) + 0.012, COWL + 0.035], [1.56, 0.03, 0.12], TRIM); for (const x of [-0.42, 0.12]) { f.tube([x, 1.15, 0.965], [x + 0.36, 1.2, 0.915], 0.006, 0.005, 5, RUBBER); f.tube([x, 1.13, 0.98], [x, 1.155, 0.96], 0.012, 0.012, 6, RUBBER); }
  // Nose: radiator behind plain bars and lamps (front steel bumper emitted last for zero-draw PartBit.BUMPER trim).
  f.box([0, 0.8, NOSE - 0.09], [1.3, 0.42, 0.05], [0.05, 0.05, 0.05]); f.box([0, 1.015, NOSE - 0.025], [1.5, 0.05, 0.07], tint); f.box([0, 0.615, NOSE - 0.03], [1.5, 0.05, 0.08], tint);
  for (const y of [0.68, 0.74, 0.8, 0.86, 0.92]) f.box([0, y, NOSE - 0.035], [0.92, 0.022, 0.035], TRIM);
  for (const s of S) {
    f.box([s * 0.6, 0.815, NOSE - 0.045], [0.3, 0.36, 0.07], TRIM); f.tube([s * 0.6, 0.85, NOSE - 0.03], [s * 0.6, 0.85, NOSE + 0.004], 0.1, 0.108, 18, BARE, 0, [0.12, 0.12, 0.12]); f.tube([s * 0.6, 0.85, NOSE + 0.002], [s * 0.6, 0.85, NOSE + 0.014], 0.09, 0.07, 18, [1.15, 1.1, 0.92]);
    f.box([s * 0.6, 0.69, NOSE - 0.008], [0.2, 0.05, 0.02], [0.75, 0.5, 0.16]);
  }
  // Bed: ribbed floor, inner walls, rails, and boxes over the wheels.
  f.box([0, FLOOR - 0.02, (BED + TAIL) / 2], [1.64, 0.035, BED - TAIL - 0.02], mix(TRIM, DUST, 0.45)); for (const x of steps(-0.72, 0.72, 10)) f.block([x, FLOOR + 0.004, (BED + TAIL) / 2], [0.022, 0, 0], [0, 0.007, 0], [0, 0, (BED - TAIL) / 2 - 0.02], mix(STEEL, DUST, 0.5));
  f.sheet([FLOOR, 0.94, BELT].map((y) => [-0.83, 0, 0.83].map((x): V => [x, y, BED - 0.05])), inner, [0, 0, -1]); f.sheet([0.6, 0.9, BELT].map((y) => [-0.86, 0, 0.86].map((x): V => [x, y, BED - 0.012])), body, [0, 0, 1]); f.box([0, BELT + 0.005, BED - 0.03], [1.74, 0.03, 0.05], TRIM);
  for (const s of S) {
    f.sheet(steps(BED - 0.02, TAIL + 0.03, 8).map((z) => [FLOOR, 0.94, BELT].map((y): V => [s * 0.82, y, z])), inner, [-s, 0, 0]); f.box([s * 0.845, BELT + 0.008, (BED + TAIL) / 2], [0.085, 0.03, BED - TAIL - 0.03], TRIM);
    f.box([s * 0.72, FLOOR + 0.08, REAR], [0.21, 0.16, 0.86], mix(inner, DUST, 0.3), 0, 0, 0.5);
    f.box([s * 0.84, 0.92, TAIL + 0.012], [0.1, 0.3, 0.05], TRIM); for (const [y, c] of [[1.01, [0.55, 0.05, 0.05]], [0.92, [0.62, 0.4, 0.12]], [0.83, [0.75, 0.75, 0.72]]] as [number, V][]) f.box([s * 0.84, y, TAIL - 0.01], [0.075, 0.075, 0.02], c);
    // Hoop behind the cab.
    f.tube([s * 0.74, BELT, BED - 0.09], [s * 0.66, 1.84, BED - 0.09], 0.032, 0.032, 10, TRIM); f.tube([s * 0.68, 1.72, BED - 0.1], [s * 0.74, BELT, BED - 0.62], 0.024, 0.024, 8, TRIM);
  }
  f.tube([-0.68, 1.84, BED - 0.09], [0.68, 1.84, BED - 0.09], 0.032, 0.032, 10, TRIM); for (const x of [-0.42, -0.14, 0.14, 0.42]) { f.tube([x, 1.93, BED - 0.13], [x, 1.93, BED - 0.05], 0.06, 0.072, 14, TRIM, 0, [0.95, 0.92, 0.8]); f.box([x, 1.865, BED - 0.09], [0.03, 0.04, 0.03], TRIM); }
  f.box([0, 0.5, TAIL - 0.04], [1.6, 0.14, 0.12], mix(TRIM, DUST, 0.3)); f.box([0, 0.575, TAIL - 0.045], [0.6, 0.012, 0.11], BARE); f.tube([0, 0.47, TAIL - 0.1], [0, 0.47, TAIL - 0.19], 0.022, 0.022, 8, RUST); f.tube([0, 0.47, TAIL - 0.18], [0, 0.53, TAIL - 0.18], 0.026, 0.026, 10, BARE);
  // Removable front steel bumper & bull-bar hoop (subMesh range trimmed when PartBit.BUMPER is lost).
  const bumperIdxStart = f.p.length / 3;
  for (const s of S) {
    f.box([s * 0.43, 0.44, NOSE - 0.1], [0.09, 0.12, 0.4], TRIM); f.tube([s * 0.36, 0.52, NOSE + 0.13], [s * 0.36, 1.0, NOSE + 0.09], 0.026, 0.026, 9, STEEL); f.tube([s * 0.42, 0.42, NOSE + 0.13], [s * 0.42, 0.42, NOSE + 0.2], 0.022, 0.022, 8, RUST);
    f.sheet(steps(0, 1, 4).map((k) => [0.36, 0.48, 0.6].map((y): V => [s * (0.72 + 0.17 * k), y, NOSE + 0.14 - 0.24 * k * k])), mix(TRIM, DUST, 0.25), [s * 0.5, 0, 1]);
  }
  f.box([0, 0.48, NOSE + 0.1], [1.46, 0.24, 0.09], mix(TRIM, DUST, 0.2)); f.tube([-0.36, 1.0, NOSE + 0.09], [0.36, 1.0, NOSE + 0.09], 0.026, 0.026, 9, STEEL); f.tube([-0.36, 0.76, NOSE + 0.11], [0.36, 0.76, NOSE + 0.11], 0.02, 0.02, 8, STEEL);
  const bumperIdxFull = f.p.length / 3;
  done('body', f);

  // ------------------------------------------------ underneath: frame, axles, springs, shaft, tank, exhaust
  const u = new Forge(), IRON = mix(TRIM, RUST, 0.35);
  for (const s of S) {
    u.box([s * 0.43, 0.42, -0.05], [0.07, 0.12, 4.9], IRON);
    for (let i = 0; i < 4; i++) u.box([s * 0.56, 0.35 - i * 0.012, REAR], [0.06, 0.01, 1.15 - i * 0.24], STEEL);
    u.tube([s * 0.56, 0.34, REAR + 0.05], [s * 0.47, 0.72, REAR + 0.16], 0.026, 0.034, 9, mix(tint, DARK, 0.5));
    for (let i = 0; i < 6; i++) u.tube([s * 0.54, 0.4 + i * 0.048, FRONT], [s * 0.54, 0.424 + i * 0.048, FRONT], 0.062, 0.062, 10, i & 1 ? STEEL : DARK); u.tube([s * 0.54, 0.34, FRONT], [s * 0.54, 0.76, FRONT], 0.022, 0.022, 8, BARE);
    u.box([s * 0.55, 0.3, FRONT], [0.4, 0.045, 0.14], IRON); u.tube([s * 0.64, R, FRONT], [s * 0.7, R, FRONT], 0.14, 0.14, 16, BARE); u.tube([s * 0.62, R, REAR], [s * 0.7, R, REAR], 0.13, 0.13, 16, RUST);
  }
  for (const z of [2.2, 1.05, -0.3, -0.95, -2.35]) u.box([0, 0.42, z], [0.84, 0.09, 0.08], IRON);
  u.tube([-0.66, R, REAR], [0.66, R, REAR], 0.045, 0.045, 10, IRON); u.tube([0, R, REAR - 0.13], [0, R, REAR + 0.15], 0.13, 0.09, 14, IRON); u.tube([0, R, REAR + 0.15], [0, 0.45, 0.62], 0.035, 0.035, 9, STEEL);
  u.box([0, 0.5, 0.75], [0.3, 0.26, 0.5], IRON, 0, 0, 0.4); u.box([0, 0.6, 1.5], [0.52, 0.46, 0.75], STEEL, 0, 0, 0.2); u.box([0, 0.88, 1.5], [0.3, 0.12, 0.66], TRIM, 0, 0, 0.4); u.tube([-0.3, 0.9, 1.75], [-0.3, 0.99, 1.75], 0.13, 0.13, 14, TRIM); u.box([0.5, 0.86, 1.15], [0.22, 0.2, 0.18], DARK); for (const x of [0.44, 0.56]) u.tube([x, 0.96, 1.15], [x, 0.985, 1.15], 0.012, 0.012, 6, BARE);
  u.box([-0.62, 0.42, -0.45], [0.3, 0.2, 0.72], IRON, 0, 0, 0.4);
  // Removable exhaust pipe & muffler emitted last for zero-draw PartBit.EXHAUST trim.
  const exhaustIdxStart = u.p.length / 3;
  u.tube([0.3, 0.33, 0.7], [0.3, 0.33, -1.95], 0.032, 0.032, 9, RUST); u.tube([0.3, 0.33, -0.45], [0.3, 0.33, -0.95], 0.085, 0.085, 12, RUST); u.tube([0.3, 0.33, -1.95], [0.62, 0.36, TAIL + 0.02], 0.032, 0.034, 9, RUST, 0, [0.02, 0.02, 0.02]);
  const exhaustIdxFull = u.p.length / 3;
  done('frame', u);

  // ------------------------------------------------ what opens: bonnet, doors, tailgate
  const h = new Forge(), hoodZ = steps(COWL + 0.095, NOSE - 0.005, 13);
  h.sheet(hoodZ.map((z) => steps(-1, 1, 14).map((k): V => { const wide = 0.782 - 0.09 * max(0, (z - 1.95) / 0.53) ** 2, x = k * wide, rib = max(0, 1 - max(0, abs(x) - 0.3) / 0.07); return [x, top(z) + 0.014 + 0.028 * (1 - k * k) + 0.02 * min(1, rib) * min(1, (NOSE - z) / 0.25) - 0.05 * max(0, (z - 2.36) / 0.115) ** 2, z]; })), body, [0, 1, 0]);
  // Dark stamped underside + cross-ribs so a popped or propped bonnet looks solid from cab and engine bay.
  const hoodUnderZ = steps(COWL + 0.105, NOSE - 0.03, 5);
  h.sheet(hoodUnderZ.map((z) => steps(-1, 1, 6).map((k): V => { const wide = 0.76 - 0.09 * max(0, (z - 1.95) / 0.53) ** 2, x = k * wide; return [x, top(z) - 0.004 + 0.02 * (1 - k * k), z]; })), [0.13, 0.13, 0.125], [0, -1, 0]);
  for (const rz of [1.45, 2.05]) h.box([0, top(rz) - 0.012, rz], [1.32, 0.026, 0.05], DARK);
  for (const s of S) for (let i = 0; i < 5; i++) h.block([s * 0.2, top(1.3 + i * 0.05) + 0.066, 1.3 + i * 0.05], [0.07, 0, 0], [0, 0.003, 0], [0, 0, 0.012], [0.04, 0.04, 0.04]);
  done('bonnet', h);
  let mirrorLIdxStart = 0, mirrorLIdxFull = 0, mirrorRIdxStart = 0, mirrorRIdxFull = 0;
  for (const s of S) {
    const d = new Forge(), z0 = -0.432, z1 = COWL; flank(d, s, z0, z1, s < 0 ? body : paint(PRIMER)); edge(d, s, z0, -1); edge(d, s, z1, 1); // One door came off another truck.
    d.sheet([0.5, 0.72, 0.9, BELT].map((y) => [z0 + 0.02, 0.2, z1 - 0.02].map((z): V => [s * (0.83 - 0.02 * (y > 0.8 ? 1 : 0)), y, z])), [0.2, 0.19, 0.17], [-s, 0, 0]); d.box([s * 0.83, BELT + 0.004, (z0 + z1) / 2], [0.09, 0.022, z1 - z0 - 0.02], TRIM);
    d.box([s * 0.79, 0.86, 0.12], [0.07, 0.05, 0.4], TRIM, 0, 0, 0.4); d.tube([s * 0.805, 0.74, 0.45], [s * 0.775, 0.74, 0.45], 0.02, 0.02, 9, TRIM); d.tube([s * 0.775, 0.74, 0.45], [s * 0.77, 0.8, 0.41], 0.008, 0.008, 6, BARE); d.box([s * 0.8, 0.95, 0.6], [0.03, 0.03, 0.11], BARE);
    d.box([s * (side(0.99, -0.3) + 0.012), 0.99, -0.3], [0.03, 0.03, 0.15], TRIM); d.box([s * (side(0.99, -0.3) + 0.002), 0.99, -0.3], [0.014, 0.055, 0.18], mul(TRIM, 0.6));
    const W: V[] = [[s * 0.835, BELT, 0.86], [s * 0.665, 1.715, 0.3], [s * 0.67, 1.715, -0.425], [s * 0.85, BELT, -0.425]]; for (let i = 0; i < 3; i++) d.tube(W[i], W[i + 1], 0.017, 0.017, 7, TRIM);
    // Mirror on two arms (emitted last so PartBit.MIRROR_L/R trims cleanly with zero extra draws).
    const mStart = d.p.length / 3;
    d.tube([s * 0.87, 1.09, 0.8], [s * 1.05, 1.16, 0.83], 0.011, 0.011, 7, TRIM); d.tube([s * 0.85, 1.19, 0.79], [s * 1.05, 1.31, 0.83], 0.011, 0.011, 7, TRIM); d.box([s * 1.07, 1.25, 0.83], [0.17, 0.25, 0.06], TRIM, 0, 0, 0.5); d.box([s * 1.07, 1.25, 0.798], [0.145, 0.22, 0.006], [0.5, 0.56, 0.62]);
    const mFull = d.p.length / 3;
    if (s < 0) { mirrorLIdxStart = mStart; mirrorLIdxFull = mFull; } else { mirrorRIdxStart = mStart; mirrorRIdxFull = mFull; }
    done(s < 0 ? 'doorL' : 'doorR', d);
    const gl = toMesh(s < 0 ? 'glassL' : 'glassR', stage.scene, [W[0][0] * K, W[0][1] * K, W[0][2] * K, W[1][0] * K, W[1][1] * K, W[1][2] * K, W[2][0] * K, W[2][1] * K, W[2][2] * K, W[3][0] * K, W[3][1] * K, W[3][2] * K], [s, 0.3, 0, s, 0.3, 0, s, 0.3, 0, s, 0.3, 0], null, s > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2], [0, 0, 0, 1, 1, 1, 1, 0]);
    gl.parent = root; parts[s < 0 ? 'glassL' : 'glassR'] = gl; tris += 2;
  }
  const t = new Forge(); t.sheet(steps(0.62, BELT, 6).map((y) => steps(-0.785, 0.785, 14).map((x): V => [x, y, TAIL + 0.012 * (abs(y - 0.88) < 0.14 && abs(x) < 0.6 ? 1 : 0)])), body, [0, 0, -1]); t.sheet([FLOOR, BELT].map((y) => [-0.785, 0, 0.785].map((x): V => [x, y, TAIL + 0.05])), inner, [0, 0, 1]); t.box([0, BELT + 0.006, TAIL + 0.025], [1.57, 0.028, 0.06], TRIM); t.box([0, 1.03, TAIL - 0.008], [0.2, 0.05, 0.025], TRIM); done('tailgate', t);
  const pane = (name: string, q: V[], out: V): void => {
    const flip = out[2] < 0;
    const gm = toMesh(name, stage.scene, [...q[0].map((v) => v * K), ...q[1].map((v) => v * K), ...q[2].map((v) => v * K), ...q[3].map((v) => v * K)], [...out, ...out, ...out, ...out], null, flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3], [0, 0, 1, 0, 1, 1, 0, 1]);
    gm.parent = root; parts[name] = gm; tris += 2;
  };
  pane('screen', [[-0.775, BELT + 0.03, 0.945], [0.775, BELT + 0.03, 0.945], [0.625, 1.72, 0.345], [-0.625, 1.72, 0.345]], [0, 0.5, 1]);
  pane('rear', [[-0.72, BELT + 0.03, BACK + 0.012], [0.72, BELT + 0.03, BACK + 0.012], [0.6, 1.69, BACK + 0.045], [-0.6, 1.69, BACK + 0.045]], [0, 0, -1]);
  for (const k of ['glassL', 'glassR', 'screen', 'rear']) { const g = parts[k]; g.material = stage.glass; g.visibility = 2.4; g.receiveShadows = false; stage.shadows.removeShadowCaster(g); glass.push(g); }

  // ------------------------------------------------ inside the cab
  const c = new Forge(), X = -m('seatX');
  for (const x of [X, -X]) {
    c.box([x, 0.66, m('seatZ')], [0.5, 0.16, 0.5], CLOTH, -0.08, 0, 0.5); c.box([x, 0.98, m('seatZ') - 0.29], [0.48, 0.58, 0.13], CLOTH, -0.2, 0, 0.6); c.box([x, 1.37, m('seatZ') - 0.385], [0.25, 0.17, 0.09], CLOTH, -0.14, 0, 0.6);
    for (const e of [-1, 1]) { c.box([x + e * 0.215, 0.7, m('seatZ')], [0.075, 0.15, 0.48], mul(CLOTH, 0.75), -0.08, 0, 0.6); c.box([x + e * 0.2, 0.97, m('seatZ') - 0.27], [0.075, 0.5, 0.15], mul(CLOTH, 0.75), -0.2, 0, 0.6); }
    for (const y of [0.88, 1.0, 1.12]) c.block([x, y, m('seatZ') - 0.222 - (y - 0.98) * 0.2], [0.155, 0, 0], [0, 0.003, 0], [0, 0, 0.003], mul(CLOTH, 0.5)); c.box([x, 0.53, m('seatZ')], [0.4, 0.09, 0.42], TRIM);
  }
  // Dashboard: a deep shelf, a hood over the dials, vents, a radio, a glovebox, and a grab handle.
  c.box([0, 1.06, 0.8], [1.58, 0.13, 0.3], TRIM, 0, 0, 0.6); c.box([0, 0.94, 0.835], [1.56, 0.18, 0.2], [0.18, 0.175, 0.165], 0, 0, 0.4); c.box([X, 1.145, 0.66], [0.5, 0.03, 0.2], mul(TRIM, 0.8), -0.1, 0, 0.6); c.box([X, 1.045, 0.665], [0.46, 0.17, 0.09], mul(TRIM, 0.7), 0.26, 0, 0.3);
  for (const e of [-1, 1]) c.box([X + e * 0.24, 1.06, 0.65], [0.025, 0.16, 0.16], mul(TRIM, 0.8), 0, 0, 0.5);
  c.box([-X, 0.95, 0.73], [0.44, 0.15, 0.02], [0.21, 0.2, 0.19]); c.box([-X, 0.99, 0.717], [0.09, 0.022, 0.014], BARE); c.tube([-X - 0.17, 1.09, 0.63], [-X + 0.17, 1.09, 0.63], 0.013, 0.013, 8, DARK); for (const e of [-1, 1]) c.tube([-X + e * 0.17, 1.09, 0.63], [-X + e * 0.17, 1.075, 0.68], 0.013, 0.013, 7, DARK);
  c.box([0, 0.97, 0.728], [0.2, 0.065, 0.02], DARK); c.box([0, 0.975, 0.716], [0.1, 0.022, 0.006], [0.25, 0.5, 0.42]); for (const e of [-1, 1]) c.tube([e * 0.078, 0.97, 0.722], [e * 0.078, 0.97, 0.7], 0.014, 0.012, 10, BARE); for (let i = 0; i < 5; i++) c.box([-0.06 + i * 0.03, 0.9, 0.726], [0.017, 0.026, 0.02], i === 2 ? [0.6, 0.45, 0.15] : DARK);
  for (const x of [-0.71, -0.06, 0.075, 0.7]) { c.box([x, 1.06, 0.648], [0.11, 0.065, 0.02], DARK); for (const y of [1.042, 1.06, 1.078]) c.block([x, y, 0.636], [0.046, 0, 0], [0, 0.003, 0.002], [0, 0, 0.004], TRIM); }
  // Column, pedals, both levers, the inside mirror, visors.
  c.tube([X, 0.93, 0.76], [X, 0.985, 0.39], 0.032, 0.026, 10, DARK); c.tube([X - 0.03, 0.968, 0.45], [X - 0.17, 0.993, 0.43], 0.006, 0.008, 6, DARK); c.tube([X + 0.03, 0.968, 0.45], [X + 0.17, 0.993, 0.43], 0.006, 0.008, 6, DARK);
  c.tube([0, 0.62, 0.42], [0, 0.665, 0.42], 0.07, 0.045, 12, TRIM); 
  c.box([0, 1.64, 0.4], [0.25, 0.07, 0.025], DARK); c.tube([0, 1.66, 0.41], [0, 1.71, 0.39], 0.008, 0.008, 6, DARK); for (const x of [X, -X]) c.box([x, 1.725, 0.2], [0.4, 0.014, 0.13], [0.33, 0.3, 0.25], 0.05);
  done('cab', c);
  // Inside rear mirror glass: UV-flipped left-to-right so a backwards camera reflects like a real mirror.
  const mirrorMat = new StandardMaterial('mirror', stage.scene);
  mirrorMat.disableLighting = true; mirrorMat.diffuseColor = Color3.Black(); mirrorMat.specularColor = Color3.Black(); mirrorMat.emissiveColor = new Color3(0.32, 0.36, 0.4); mirrorMat.fogEnabled = false;
  const mir = toMesh('mirror', stage.scene, [-0.115 * K, 1.6125 * K, 0.386 * K, -0.115 * K, 1.6675 * K, 0.386 * K, 0.115 * K, 1.6675 * K, 0.386 * K, 0.115 * K, 1.6125 * K, 0.386 * K], [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1], null, [0, 2, 1, 0, 3, 2], [0.75, 0.25, 0.75, 0.75, 0.25, 0.75, 0.25, 0.25]);
  mir.material = mirrorMat; mir.parent = root; mir.applyFog = false; mir.layerMask = 0x2; parts.mirror = mir; tris += 2;
  // The door mirrors look into the same picture, further out to each side, and go with their door.
  for (const s of [-1, 1]) {
    const at = (x: number, y: number): V => [s * x * K, y * K, 0.7935 * K], q = [at(1.139, 1.144), at(1.139, 1.356), at(1.001, 1.356), at(1.001, 1.144)], u = 0.5 - s * 0.31, w = 0.5 - s * 0.145;
    const g = toMesh(s < 0 ? 'mirrorL' : 'mirrorR', stage.scene, q.flat(), [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1], null, s < 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3], [u, 0, u, 1, w, 1, w, 0]);
    g.material = mirrorMat; g.parent = parts[s < 0 ? 'doorL' : 'doorR']; g.applyFog = false; g.layerMask = 0x2; parts[s < 0 ? 'mirrorL' : 'mirrorR'] = g; tris += 2;
  }
  // Pedals, gear lever and handbrake swing about their own feet.
  const lever = (name: string, at: V, f: Forge): void => { done(name, f).position.set(at[0] * K, at[1] * K, at[2] * K); };
  for (const [name, x, w] of [['clutch', X - 0.14, 0.055], ['brake', X, 0.075], ['gas', X + 0.14, 0.05]] as [string, number, number][]) { const g = new Forge(); g.tube([0, 0, 0], [0, -0.24, -0.12], 0.009, 0.009, 6, BARE); g.box([0, -0.25, -0.13], [w, 0.075, 0.018], RUBBER, -0.6); for (const e of [-0.022, 0, 0.022]) g.block([0, -0.25 + e * 0.82 + 0.006, -0.139 - e * 0.55], [w * 0.4, 0, 0], [0, 0.003, 0], [0, 0, 0.003], TRIM); lever(name, [x, 0.86, 0.77], g); }
  const st = new Forge(); st.tube([0, 0, 0], [0, 0.05, 0], 0.052, 0.018, 12, RUBBER); st.tube([0, 0.03, 0], [0, 0.29, -0.06], 0.009, 0.0075, 9, BARE); st.tube([0, 0.275, -0.057], [0, 0.29, -0.06], 0.016, 0.021, 12, DARK); st.tube([0, 0.29, -0.06], [0, 0.318, -0.066], 0.023, 0.021, 14, DARK, 0, [0.7, 0.69, 0.66]); lever('stick', [0, 0.655, 0.42], st);
  const hb = new Forge(); hb.tube([0, 0, 0], [0, 0.045, 0.2], 0.009, 0.009, 8, BARE); hb.tube([0, 0.04, 0.17], [0, 0.066, 0.29], 0.015, 0.014, 10, RUBBER); hb.tube([0, 0.066, 0.29], [0, 0.068, 0.3], 0.007, 0.007, 8, [0.7, 0.2, 0.12]); lever('handbrake', [0.085, 0.645, 0.0], hb);
  const sw = new Forge(), rr = 0.185, ringAt = (a: number, b: number): V => [sin(a) * (rr + cos(b) * 0.015), cos(a) * (rr + cos(b) * 0.015), sin(b) * 0.015];
  for (let i = 0; i < 28; i++) for (let k = 0; k < 7; k++) { const a = (i / 28) * PI * 2, b = ((i + 1) / 28) * PI * 2, p = (k / 7) * PI * 2, q = ((k + 1) / 7) * PI * 2, mid = (p + q) / 2; sw.quad(ringAt(a, p), ringAt(b, p), ringAt(b, q), ringAt(a, q), RUBBER, 0, [sin((a + b) / 2) * cos(mid), cos((a + b) / 2) * cos(mid), sin(mid)]); }
  for (const a of [PI, PI / 2 - 0.12, -PI / 2 + 0.12]) sw.tube([0, 0, 0.012], [sin(a) * rr, cos(a) * rr, 0], 0.013, 0.011, 8, TRIM); sw.tube([0, 0, 0.03], [0, 0, -0.018], 0.05, 0.044, 16, TRIM); sw.tube([0, 0, -0.017], [0, 0, -0.021], 0.022, 0.02, 12, STEEL);
  const wheelIn = done('steering', sw); wheelIn.position.set(X * K, 0.99 * K, WHEEL_Z); wheelIn.rotationQuaternion = Quaternion.RotationYawPitchRoll(0, 0.38, 0);

  // ------------------------------------------------ on the bed: seats, gun, load
  const b = new Forge(), OLIVE: V = [0.27, 0.3, 0.2];
  for (const [x, z] of [[-0.46, -2.28], [0.46, -2.28], [0.52, -1.2]]) { b.box([x, FLOOR + 0.3, z], [0.4, 0.07, 0.38], CLOTH, 0, 0, 0.6); for (const e of [-1, 1]) for (const k of [-1, 1]) b.tube([x + e * 0.16, FLOOR, z + k * 0.15], [x + e * 0.16, FLOOR + 0.27, z + k * 0.15], 0.014, 0.014, 6, STEEL); }
  b.tube([0, FLOOR, -1.55], [0, FLOOR + 0.05, -1.55], 0.25, 0.22, 20, STEEL); b.tube([0, FLOOR + 0.05, -1.55], [0, (GUN_Y - 0.04) / K, -1.55], 0.055, 0.045, 14, TRIM); for (let i = 0; i < 6; i++) { const a = (i / 6) * PI * 2; b.tube([sin(a) * 0.19, FLOOR + 0.05, -1.55 + cos(a) * 0.19], [sin(a) * 0.19, FLOOR + 0.068, -1.55 + cos(a) * 0.19], 0.014, 0.014, 6, BARE); if (i % 2) b.tube([sin(a) * 0.2, FLOOR + 0.04, -1.55 + cos(a) * 0.2], [sin(a) * 0.05, FLOOR + 0.34, -1.55 + cos(a) * 0.05], 0.015, 0.015, 7, TRIM); }
  for (const [x, k] of [[-0.68, 0], [-0.68, 1]]) { const z = -1.02 - k * 0.2; b.box([x, FLOOR + 0.24, z], [0.32, 0.44, 0.16], OLIVE, 0, 0, 0.2); b.box([x, FLOOR + 0.485, z], [0.18, 0.02, 0.03], OLIVE); for (const e of [-1, 1]) b.box([x + e * 0.08, FLOOR + 0.47, z], [0.02, 0.04, 0.03], OLIVE); b.block([x, FLOOR + 0.24, z - 0.081], [0.1, 0.1, 0], [-0.008, 0.008, 0], [0, 0, 0.003], mul(OLIVE, 0.7)); b.block([x, FLOOR + 0.24, z - 0.081], [0.1, -0.1, 0], [0.008, 0.008, 0], [0, 0, 0.003], mul(OLIVE, 0.7)); }
  b.box([0.6, FLOOR + 0.13, -1.78], [0.24, 0.24, 0.42], OLIVE); done('load', b);
  // A belt-fed gun of no make in particular: it turns on the post, behind a plate with a slot.
  const g = new Forge(), GUN: V = [0.16, 0.165, 0.17]; g.box([0, -0.02, 0], [0.14, 0.06, 0.2], TRIM); for (const s of S) g.box([s * 0.075, 0.06, 0], [0.014, 0.16, 0.12], TRIM);
  g.box([0, 0.11, 0.02], [0.105, 0.14, 0.56], GUN); g.box([0, 0.19, 0.06], [0.095, 0.03, 0.34], mul(GUN, 1.2)); g.tube([0, 0.115, 0.3], [0, 0.115, 0.62], 0.038, 0.034, 14, mul(GUN, 0.85)); for (let i = 0; i < 6; i++) for (let k = 0; k < 6; k++) { const a = (k / 6) * PI * 2; g.tube([sin(a) * 0.035, 0.115 + cos(a) * 0.035, 0.34 + i * 0.045], [sin(a) * 0.0385, 0.115 + cos(a) * 0.0385, 0.34 + i * 0.045], 0.009, 0.009, 5, [0.03, 0.03, 0.03]); }
  g.tube([0, 0.115, 0.62], [0, 0.115, 1.16], 0.017, 0.015, 12, GUN); g.tube([0, 0.115, 1.12], [0, 0.115, 1.22], 0.024, 0.024, 12, GUN, 0, [0.02, 0.02, 0.02]); g.box([0, 0.155, 1.1], [0.008, 0.05, 0.012], GUN); g.box([0, 0.204, -0.12], [0.044, 0.012, 0.012], GUN); for (const s of S) g.box([s * 0.019, 0.224, -0.12], [0.008, 0.032, 0.012], GUN);
  for (const s of S) { g.tube([s * 0.055, 0.05, -0.34], [s * 0.055, 0.17, -0.34], 0.017, 0.017, 10, RUBBER); g.sheet([[-0.1, 0.02], [0.38, 0]].map(([y, z]) => [0.065, 0.24, 0.42].map((x, i): V => [s * x, y, 0.34 + z - i * i * 0.022])), paint(OLIVE), [0, 0, 1]); g.sheet([[-0.1, 0.012], [0.38, -0.008]].map(([y, z]) => [0.065, 0.24, 0.42].map((x, i): V => [s * x, y, 0.34 + z - i * i * 0.022])), mul(OLIVE, 0.7), [0, 0, -1]); }
  g.box([0, 0.11, -0.3], [0.13, 0.018, 0.05], GUN); g.box([-0.17, 0.05, 0.05], [0.16, 0.2, 0.27], OLIVE); for (let i = 0; i < 7; i++) g.tube([-0.12 + i * 0.012, 0.152 + 0.012 * sin(i * 0.5), 0.02], [-0.12 + i * 0.012, 0.152 + 0.012 * sin(i * 0.5), 0.1], 0.0065, 0.004, 6, [0.62, 0.48, 0.2]);
  const mg = done('gun', g, false); mg.position.set(0, GUN_Y, -1.55 * K);

  // ------------------------------------------------ wheels: one shape, five times
  const wheels: (Mesh | InstancedMesh)[] = [], { f: w0, capIdxStart } = wheel(); for (let i = 0; i < w0.p.length; i++) w0.p[i] *= K;
  const W0 = w0.mesh(stage, 'wheel', root), half = (m('track') / 2) * K; tris += (w0.p.length / 9) * 5;
  [[-half, R * K, FRONT * K], [half, R * K, FRONT * K], [-half, R * K, REAR * K], [half, R * K, REAR * K], [-0.32 * K, 1.3 * K, (BED - 0.2) * K]].forEach(([x, y, z], i) => {
    const k = i ? W0.createInstance(`wheel${i}`) : W0; if (i) { k.parent = root; stage.shadows.addShadowCaster(k); }
    k.position.set(x, y, z); k.rotationQuaternion = i === 4 ? Quaternion.RotationYawPitchRoll(PI / 2, 0, 0) : Quaternion.RotationYawPitchRoll(x < 0 ? PI : 0, i * 1.1, 0); wheels.push(k);
  });
  // Lazily created bare-hub wheel copy for front-right wheel ONLY when PartBit.HUBCAP is lost (0 extra draws normally).
  let bareWheel: Mesh | null = null;
  let lastLost = -1;
  let lastLostFar = false;

  const setBonnet = (angleRad: number): void => {
    const bm = parts.bonnet;
    const y0 = 1.12 * K, z0 = 1.045 * K;
    const c = cos(angleRad), s = sin(angleRad);
    bm.rotationQuaternion = Quaternion.RotationYawPitchRollToRef(0, -angleRad, 0, bm.rotationQuaternion ?? new Quaternion());
    bm.position.set(0, y0 - (y0 * c + z0 * s), z0 - (z0 * c - y0 * s));
  };

  const setLost = (mask: number, isFar = false, torn?: ArrayLike<number>): void => {
    const clean = mask & 0xff;
    if (clean === lastLost && isFar === lastLostFar) return;
    lastLost = clean;
    lastLostFar = isFar;
    // SubMesh indexCount trims: 0 extra draw calls, immune to CrumpleCage position updates.
    if (parts.body.subMeshes.length) parts.body.subMeshes[0].indexCount = (clean & PartBit.BUMPER) ? bumperIdxStart : bumperIdxFull;
    if (parts.frame.subMeshes.length) parts.frame.subMeshes[0].indexCount = (clean & PartBit.EXHAUST) ? exhaustIdxStart : exhaustIdxFull;
    if (parts.doorL.subMeshes.length) parts.doorL.subMeshes[0].indexCount = (clean & PartBit.MIRROR_L) ? mirrorLIdxStart : mirrorLIdxFull;
    if (parts.doorR.subMeshes.length) parts.doorR.subMeshes[0].indexCount = (clean & PartBit.MIRROR_R) ? mirrorRIdxStart : mirrorRIdxFull;

    const noDoorL = Boolean(clean & PartBit.DOOR_L) || Boolean(torn && torn[1]);
    const noDoorR = Boolean(clean & PartBit.DOOR_R) || Boolean(torn && torn[2]);
    const noTail = Boolean(clean & PartBit.TAILGATE) || Boolean(torn && torn[3]);

    if (!isFar) {
      parts.doorL.setEnabled(!noDoorL);
      parts.doorR.setEnabled(!noDoorR);
      parts.tailgate.setEnabled(!noTail);
      parts.mirrorL.setEnabled(!noDoorL && !(clean & PartBit.MIRROR_L));
      parts.mirrorR.setEnabled(!noDoorR && !(clean & PartBit.MIRROR_R));
    }

    const lostCap = Boolean(clean & PartBit.HUBCAP);
    if (lostCap && !bareWheel && !isFar) {
      bareWheel = W0.clone('wheel1-nocap', wheels[1].parent, true);
      bareWheel.position.setAll(0);
      // Share wheels[1]'s rotationQuaternion reference so in-place spin updates rotate bareWheel automatically.
      bareWheel.rotationQuaternion = wheels[1].rotationQuaternion ?? Quaternion.Identity();
      if (bareWheel.subMeshes.length) bareWheel.subMeshes[0].indexCount = capIdxStart;
      stage.shadows.addShadowCaster(bareWheel);
    }
    if (bareWheel) {
      const showBare = lostCap && !isFar;
      bareWheel.parent = wheels[1].parent;
      bareWheel.setEnabled(showBare);
      if (wheels[1].rotationQuaternion && bareWheel.rotationQuaternion !== wheels[1].rotationQuaternion) {
        bareWheel.rotationQuaternion = wheels[1].rotationQuaternion;
      }
      wheels[1].setEnabled(!isFar && !showBare);
    }
  };
  // ------------------------------------------------ far LOD (< 3k tris, 1 draw call past 65 m)
  const lf = new Forge();
  lf.box([0, 0.78, 0.0], [1.82, 0.68, 5.1], tint);
  lf.box([0, 1.44, -0.18], [1.46, 0.68, 1.38], tint);
  lf.box([0, 1.45, 0.5], [1.36, 0.54, 0.06], [0.28, 0.34, 0.38]);
  lf.box([0, 1.45, -0.86], [1.36, 0.54, 0.06], [0.28, 0.34, 0.38]);
  lf.box([0, 0.48, 2.52], [1.52, 0.24, 0.16], TRIM);
  lf.box([0, 0.5, -2.62], [1.62, 0.18, 0.14], TRIM);
  lf.tube([0, 0.74, -1.55], [0, 2.0, -1.55], 0.05, 0.045, 6, TRIM);
  lf.box([0, 2.05, -1.45], [0.65, 0.38, 0.22], OLIVE);
  lf.tube([0, 2.05, -1.3], [0, 2.05, -0.2], 0.025, 0.02, 6, DARK);
  for (const [wx, wz] of [[-0.78, FRONT], [0.78, FRONT], [-0.78, REAR], [0.78, REAR]]) lf.tube([wx - 0.12, R, wz], [wx + 0.12, R, wz], R, R, 10, RUBBER);
  for (let i = 0; i < lf.p.length; i++) lf.p[i] *= K;
  const farTriangles = lf.p.length / 9, far = lf.mesh(stage, 'pickup-far', root);
  far.setEnabled(false);

  return {
    root, body: parts.body, far, parts, wheels, glass, mirror: mirrorMat, triangles: tris, farTriangles,
    setBonnet, setLost,
    dispose: () => {
      if (bareWheel) { stage.shadows.removeShadowCaster(bareWheel); bareWheel.dispose(); bareWheel = null; }
      for (const k of [...Object.values(parts), ...wheels, far]) stage.shadows.removeShadowCaster(k);
      mirrorMat.dispose(); root.dispose(false, false);
    },
  };
}
