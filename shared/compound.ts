// The desert test compound: one definition used by the simulation and the renderer.
import { box, type BoxOpts, type Brush, type Level, type Mat } from './collide.ts';

const B: Brush[] = [];
const anchors: [number, number, number][] = [];
/** Box standing on `y` rather than centred on it. */
const put = (mat: Mat, x: number, y: number, z: number, w: number, h: number, d: number, o?: BoxOpts) => B.push(box(mat, x, y + h / 2, z, w, h, d, o));
const deco = (mat: Mat, x: number, y: number, z: number, w: number, h: number, d: number, o: BoxOpts = {}) => put(mat, x, y, z, w, h, d, { ...o, solid: false });

interface Hole { at: number; w: number; y0: number; y1: number }
/** Straight wall along X or Z from a to b with door and window holes. */
function wall(mat: Mat, axis: 'x' | 'z', a: number, b: number, across: number, y: number, h: number, t: number, holes: Hole[] = []): void {
  const seg = (s: number, e: number, y0: number, y1: number) => {
    if (e - s < 0.01 || y1 - y0 < 0.01) return;
    const c = (s + e) / 2;
    if (axis === 'x') put(mat, c, y + y0, across, e - s, y1 - y0, t);
    else put(mat, across, y + y0, c, t, y1 - y0, e - s);
  };
  let at = a;
  for (const o of [...holes].sort((p, q) => p.at - q.at)) {
    const s = o.at - o.w / 2, e = o.at + o.w / 2;
    seg(at, s, 0, h);
    seg(s, e, 0, o.y0);
    seg(s, e, o.y1, h);
    // Timber lintel.
    if (axis === 'x') deco('wood', o.at, y + o.y1 - 0.02, across, o.w + 0.5, 0.16, t + 0.06);
    else deco('wood', across, y + o.y1 - 0.02, o.at, t + 0.06, 0.16, o.w + 0.5);
    at = e;
  }
  seg(at, b, 0, h);
}
const door = (at: number): Hole => ({ at, w: 1.5, y0: 0, y1: 2.35 });
const window = (at: number, w = 1.2): Hole => ({ at, w, y0: 1.05, y1: 2.1 });
/** Roof beams poking out of a wall: classic mud-brick detail, and grapple points on the long ones. */
function vigas(axis: 'x' | 'z', a: number, b: number, across: number, y: number, out: number): void {
  for (let p = a + 0.8; p < b - 0.4; p += 1.6) {
    if (axis === 'x') deco('wood', p, y, across + out / 2, 0.16, 0.16, Math.abs(out) + 0.4);
    else deco('wood', across + out / 2, y, p, Math.abs(out) + 0.4, 0.16, 0.16);
  }
}
function parapet(x0: number, x1: number, z0: number, z1: number, y: number, mat: Mat, h = 0.55): void {
  put(mat, (x0 + x1) / 2, y, z0 + 0.15, x1 - x0, h, 0.3);
  put(mat, (x0 + x1) / 2, y, z1 - 0.15, x1 - x0, h, 0.3);
  put(mat, x0 + 0.15, y, (z0 + z1) / 2, 0.3, h, z1 - z0 - 0.6);
  put(mat, x1 - 0.15, y, (z0 + z1) / 2, 0.3, h, z1 - z0 - 0.6);
}
function stairs(x: number, z: number, y: number, dx: number, dz: number, w: number, steps: number, mat: Mat): void {
  const rise = 0.27, run = 0.36;
  for (let i = 0; i < steps; i++) {
    const cx = x + dx * (i + 0.5) * run, cz = z + dz * (i + 0.5) * run;
    put(mat, cx, y, cz, dx ? run : w, rise * (i + 1), dz ? run : w);
  }
}
const crate = (x: number, y: number, z: number, s: number, yaw = 0) => {
  put('wood', x, y, z, s, s, s, { yaw });
  for (const k of [-1, 1]) deco('wood', x, y + s / 2 + k * s * 0.42 - 0.04, z, s + 0.05, 0.08, s + 0.05, { yaw, tint: -0.12 });
};
const barrier = (x: number, z: number, yaw = 0) => {
  put('concrete', x, 0, z, 2.6, 0.35, 0.7, { yaw });
  put('concrete', x, 0.35, z, 2.6, 0.65, 0.34, { yaw });
};
function sandbags(x: number, z: number, n: number, rows: number, axis: 'x' | 'z'): void {
  const L = 0.62;
  const len = n * L;
  if (axis === 'x') B.push(box('canvas', x, rows * 0.11, z, len, rows * 0.22, 0.42, { solid: true, tint: -0.25 }));
  else B.push(box('canvas', x, rows * 0.11, z, 0.42, rows * 0.22, len, { solid: true, tint: -0.25 }));
  for (let r = 0; r < rows; r++) for (let i = 0; i < n - (r & 1); i++) {
    const p = -len / 2 + (i + 0.5 + (r & 1) / 2) * L, t = (((i * 7 + r * 3) % 5) - 2) * 0.03;
    if (axis === 'x') deco('canvas', x + p, r * 0.22, z, L * 0.95, 0.23, 0.5, { yaw: t, tint: t });
    else deco('canvas', x, r * 0.22, z + p, 0.5, 0.23, L * 0.95, { yaw: t, tint: t });
  }
}
function pole(x: number, z: number, h: number): void {
  put('wood', x, 0, z, 0.3, h, 0.3);
  put('wood', x, h - 0.5, z, 2.2, 0.18, 0.18);
  for (const k of [-0.9, 0.9]) deco('metal', x + k, h - 0.32, z, 0.1, 0.22, 0.1);
  anchors.push([x, h - 0.55, z]);
}
function palm(x: number, z: number, h: number, lean: number): void {
  let px = x, y = 0;
  for (let i = 0; i < 6; i++) {
    B.push(box('wood', px, y + h / 12, z, 0.34 - i * 0.03, h / 6 + 0.05, 0.34 - i * 0.03, { solid: i < 3, yaw: i, tint: -0.1 }));
    px += lean * (i / 6) * 0.35;
    y += h / 6;
  }
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2, r = 1.05;
    B.push(box('rubble', px + Math.sin(a) * r, y + 0.12 - (k % 2) * 0.15, z + Math.cos(a) * r, 0.34, 0.05, 2.1, { yaw: a, pitch: 0.38 + (k % 3) * 0.12, solid: false, tint: 0.5 }));
  }
}

// ---- ground and perimeter
put('sand', 0, -1, 0, 72, 1, 72);
put('sand', 0, -1.35, 0, 290, 1, 290, { tint: -0.03 });
wall('mud', 'x', -32, 32, 32, 0, 5, 1);
wall('mud', 'x', -32, 32, -32, 0, 5, 1, [{ at: 0, w: 6, y0: 0, y1: 4.2 }]);
wall('mud', 'z', -32, 32, 32, 0, 5, 1);
wall('mud', 'z', -32, 32, -32, 0, 5, 1);
put('metal', -1.55, 0, -32, 3.1, 4.1, 0.2);
put('metal', 1.55, 0, -32, 3.1, 4.1, 0.2);
for (let i = -30; i <= 30; i += 10) for (const s of [-1, 1]) {
  put('mud', i, 0, s * 31.3, 1.1, 5.5, 0.7, { tint: -0.05 });
  put('mud', s * 31.3, 0, i, 0.7, 5.5, 1.1, { tint: -0.05 });
}
// Low hills beyond the wall, for a horizon.
for (let k = 0; k < 22; k++) {
  const a = (k / 22) * Math.PI * 2, r = 88 + (k * 37 % 5) * 6, w = 26 + (k * 13 % 7) * 4;
  deco('sand', Math.sin(a) * r, -6, Math.cos(a) * r, w, 9 + (k * 29 % 6) * 1.6, 16, { yaw: a, pitch: 0.5, tint: -0.06 });
}

// ---- main house: two storeys, stairs outside, balcony, rooms inside
{
  const x0 = -22, x1 = -10, z0 = 4, z1 = 16;
  put('concrete', (x0 + x1) / 2, 0, (z0 + z1) / 2, x1 - x0, 0.08, z1 - z0, { tint: -0.1 });
  wall('plaster', 'x', x0, x1, z0, 0, 3.4, 0.4, [door(-14), window(-19)]);
  wall('plaster', 'x', x0, x1, z1, 0, 3.4, 0.4, [window(-13), window(-18.5)]);
  wall('plaster', 'z', z0 + 0.2, z1 - 0.2, x0, 0, 3.4, 0.4, [window(8)]);
  wall('plaster', 'z', z0 + 0.2, z1 - 0.2, x1, 0, 3.4, 0.4, [door(12)]);
  wall('plaster', 'x', x0 + 0.2, x1 - 0.2, 10, 0, 3.4, 0.25, [door(-18)]);
  put('concrete', (x0 + x1) / 2, 3.4, (z0 + z1) / 2, x1 - x0 + 0.3, 0.3, z1 - z0 + 0.3, { tint: -0.05 });
  // Upper storey, set back to leave a terrace on the +x side.
  wall('plaster', 'x', x0, -14.5, z0, 3.7, 3, 0.4, [window(-17), window(-20.2, 0.9)]);
  wall('plaster', 'x', x0, -14.5, z1, 3.7, 3, 0.4, [window(-18.2)]);
  wall('plaster', 'z', z0 + 0.2, z1 - 0.2, x0, 3.7, 3, 0.4, [window(7), window(13)]);
  wall('plaster', 'z', z0 + 0.2, z1 - 0.2, -14.5, 3.7, 3, 0.4, [door(8), window(13)]);
  put('concrete', (x0 - 14.5) / 2, 6.7, (z0 + z1) / 2, 7.8, 0.28, z1 - z0 + 0.3, { tint: -0.05 });
  parapet(x0, -14.5, z0, z1, 6.98, 'plaster');
  put('plaster', x1 - 0.15, 3.7, 8.1, 0.3, 0.8, 7.8);
  put('plaster', (x1 - 14.3) / 2, 3.7, z0 + 0.15, 4.2, 0.8, 0.3);
  vigas('x', x0, -14.5, z0, 6.3, -0.7);
  vigas('z', z0, z1, x1, 3, 0.7);
  stairs(-14.4, z1 + 1, 0, 1, 0, 1.6, 13, 'concrete');
  put('concrete', -8.9, 0, z1 + 0.2, 1.8, 3.6, 3.2);
  put('wood', -16, 6.98, 10, 0.18, 3.6, 0.18);
  deco('canvas', -15.4, 9.6, 10, 1.2, 0.8, 0.03);
  anchors.push([-14.5, 7.4, 4.3], [-14.5, 7.4, 15.7], [-22, 7.4, 4.3], [-10, 4.4, 4.2]);
  // Furniture
  put('wood', -20, 0.08, 14.2, 2, 0.8, 0.9);
  crate(-11.2, 0.08, 5.4, 0.8, 0.2);
  put('canvas', -20.5, 0.08, 5.6, 2, 0.35, 0.9, { tint: -0.1 });
}

// ---- small house with a canopy
{
  const x0 = 4, x1 = 13, z0 = 14, z1 = 22;
  put('concrete', 8.5, 0, 18, 9, 0.06, 8, { tint: -0.1 });
  wall('mud', 'x', x0, x1, z0, 0, 3.3, 0.45, [door(6.2), window(10.2)]);
  wall('mud', 'x', x0, x1, z1, 0, 3.3, 0.45, [door(11)]);
  wall('mud', 'z', z0 + 0.22, z1 - 0.22, x0, 0, 3.3, 0.45, [window(18)]);
  wall('mud', 'z', z0 + 0.22, z1 - 0.22, x1, 0, 3.3, 0.45, [window(18)]);
  put('mud', 8.5, 3.3, 18, 9.3, 0.3, 8.3, { tint: -0.04 });
  parapet(x0, x1, z0, z1, 3.6, 'mud', 0.45);
  vigas('x', x0, x1, z0, 2.9, -0.7);
  anchors.push([4, 4.2, 14], [13, 4.2, 14], [8.5, 4.2, 22]);
  for (const x of [5, 12]) put('wood', x, 0, 11.2, 0.14, 2.7, 0.14);
  put('canvas', 8.5, 2.72, 12.5, 7.6, 0.06, 3, { pitch: 0.12 });
  put('wood', 8.5, 0, 11.6, 4.6, 0.95, 0.8);
  crate(12, 0, 12.8, 0.9, 0.4);
}

// ---- wall-run alley: parallel walls 4 m apart, then a block to flow around
wall('concrete', 'z', -22, -2, 12, 0, 6.5, 0.7);
wall('concrete', 'z', -22, -2, 16.7, 0, 6.5, 0.7);
put('concrete', 14.35, 0, -23.6, 3.6, 1.1, 2.4, { tint: -0.08 });
put('concrete', 14.35, 2.6, -1.2, 5.4, 0.3, 2.4, { tint: -0.08 });
put('metal', 14.35, 6.5, -12, 5.4, 0.22, 0.3);
anchors.push([14.35, 6.5, -12]);
put('mud', -4, 0, -14, 7, 6, 7);
parapet(-7.5, -0.5, -17.5, -10.5, 6, 'mud', 0.45);
anchors.push([-0.5, 6.5, -10.5], [-7.5, 6.5, -17.5]);
wall('mud', 'z', -10.5, -2.5, -0.85, 0, 5, 0.7);

// ---- water tower
for (const [x, z] of [[-24, -20], [-20, -20], [-24, -16], [-20, -16]]) put('metal', x, 0, z, 0.28, 7.5, 0.28);
put('metal', -22, 7.5, -18, 5, 0.25, 5);
put('metal', -22, 7.75, -18, 3.4, 2.6, 3.4, { yaw: 0.4, tint: 0.08 });
deco('metal', -22, 7.75, -18, 3.4, 2.6, 3.4, { yaw: 0.4 + Math.PI / 4, tint: 0.08 });
deco('metal', -22, 10.3, -18, 2.6, 0.4, 2.6, { yaw: 0.9 });
for (const y of [2.6, 5]) { deco('metal', -22, y, -20, 4, 0.12, 0.12); deco('metal', -22, y, -16, 4, 0.12, 0.12); deco('metal', -24, y, -18, 0.12, 0.12, 4); deco('metal', -20, y, -18, 0.12, 0.12, 4); }
anchors.push([-22, 7.5, -15.4], [-19.4, 7.5, -18], [-22, 7.5, -20.6]);

// ---- poles across the yard, for swinging
pole(-4, 0, 9);
pole(3.5, 7, 9.5);
pole(-7, 21, 9);
pole(20, 12, 9.5);
pole(8, -8, 9);

// ---- cover in the yard
barrier(3, 1, 0.3);
barrier(-7.5, -3, 1.4);
barrier(6, -14, 0.1);
barrier(-2, 12, 1.2);
sandbags(0, -22, 6, 4, 'x');
sandbags(-12, -8, 5, 4, 'z');
sandbags(17, 6, 5, 4, 'x');
crate(-9, 0, -24, 1.2, 0.3); crate(-7.6, 0, -24.4, 1.2, -0.1); crate(-8.4, 1.2, -24.2, 1, 0.5);
crate(7, 0, 4, 1.1, 0.2); crate(-3.2, 0, 25, 1.3, 0.1); crate(-1.8, 0, 25.4, 1.1, 0.6); crate(-2.6, 1.3, 25.2, 0.9, 0.2);
put('rubble', -26, 0, 24, 3.4, 0.9, 2.6, { yaw: 0.5 });
put('rubble', -24.4, 0, 25.4, 2, 1.5, 1.8, { yaw: 1.1, roll: 0.15 });
put('rubble', -27.5, 0, 22.4, 1.4, 0.6, 1.8, { yaw: 0.2 });
for (let i = 0; i < 26; i++) {
  const a = i * 2.4, r = 1 + (i % 7) * 0.45;
  deco('rubble', -26 + Math.sin(a) * r * 1.3, -0.05, 24.2 + Math.cos(a) * r, 0.2 + (i % 4) * 0.12, 0.14 + (i % 3) * 0.1, 0.25 + (i % 5) * 0.08, { yaw: a, roll: 0.3 });
}
// Burnt-out pickup
{
  const x = 2, z = -27, o = { yaw: 0.25 };
  put('dark', x, 0.45, z, 1.8, 0.55, 4.6, o);
  put('dark', x + 0.1, 1, z + 0.4, 1.65, 0.75, 1.7, o);
  for (const [dx, dz] of [[-0.85, 1.5], [0.85, 1.5], [-0.85, -1.5], [0.85, -1.5]]) {
    const c = Math.cos(0.25), s = Math.sin(0.25);
    deco('dark', x + dx * c + dz * s, 0, z + dz * c - dx * s, 0.25, 0.72, 0.72, { yaw: 0.25, tint: -0.2 });
  }
}
palm(-28, -4, 6.5, 1);
palm(-27, 1, 5.4, -0.8);
palm(25, 26, 6.2, -1);
palm(28, 23, 5.2, 0.7);

// ---- firing range along the east wall
wall('concrete', 'z', -26, 4, 20.2, 0, 2.2, 0.35);
put('sand', 25.9, 0, 5.4, 11, 2.6, 1.6, { tint: 0.02 });
put('sand', 25.9, 0, 4.2, 11, 1.4, 1.6, { tint: 0.02 });
put('wood', 26, 0, -25, 9, 0.95, 0.6);
for (const x of [21.6, 26, 30.4]) put('wood', x, 0, -27, 0.16, 2.9, 0.16);
put('canvas', 26, 2.92, -26.6, 9.6, 0.06, 3.4, { pitch: -0.06 });
for (const z of [-15, -5]) deco('wood', 26, 0, z, 10.5, 0.06, 0.12);

// ---- resupply lockers by the gate
put('metal', 5.2, 0, -21.2, 1.7, 1.9, 0.7, { tint: -0.12 });
put('metal', 6.6, 0, -21.2, 0.9, 1.1, 0.7, { tint: 0.05 });
deco('canvas', 5.2, 1.9, -21.2, 1.9, 0.06, 0.9, { tint: -0.1 });

export const COMPOUND: Level = {
  resupply: [{ x: 5.4, y: 0, z: -19.9 }],
  brushes: B,
  anchors,
  spawn: { x: 0, y: 0, z: -19, yaw: 0 },
  dummies: [
    { x: 23.5, y: 0, z: -15, yaw: Math.PI }, { x: 28.5, y: 0, z: -15, yaw: Math.PI },
    { x: 26, y: 0, z: -5, yaw: Math.PI }, { x: 23, y: 0, z: 1.5, yaw: Math.PI }, { x: 29, y: 0, z: 1.5, yaw: Math.PI },
    { x: 3, y: 0, z: 3.5, yaw: Math.PI }, { x: -16, y: 0.08, z: 7, yaw: Math.PI },
  ],
};
/** Other players join here in order; the last spots are used by load tests. */
export const SPAWNS = [COMPOUND.spawn, { x: -3, y: 0, z: 4, yaw: Math.PI }, { x: -14, y: 0, z: -24, yaw: 0.4 }, { x: 20, y: 0, z: 20, yaw: -2 }];
