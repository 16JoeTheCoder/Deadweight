// The grapple test yard: measured towers, gaps, overhangs and a swing bar, with a few still targets to spear.
import { box, type Brush, type Level, type Mat } from './collide.ts';

const B: Brush[] = [];
const anchors: [number, number, number][] = [];
const put = (mat: Mat, x: number, y: number, z: number, w: number, h: number, d: number, tint = 0, solid = true) => B.push(box(mat, x, y + h / 2, z, w, h, d, { tint, solid }));
/** Top rim of a block, as hookable corners. */
const corners = (x: number, y: number, z: number, w: number, d: number) => { for (const i of [-1, 1]) for (const k of [-1, 1]) anchors.push([x + (i * w) / 2, y, z + (k * d) / 2]); };

put('sand', 0, -1, 0, 150, 1, 150);
put('sand', 0, -1.4, 0, 300, 1, 300, -0.03);
for (const s of [-1, 1]) { put('mud', 0, 0, s * 74, 150, 7, 1.4); put('mud', s * 74, 0, 0, 1.4, 7, 147); }

// Towers ahead of the start at 10, 20, 30 and 40 m, each a little taller; stripes on the ground mark the distance.
[[10, 6], [20, 10], [30, 14], [40, 20]].forEach(([d, h], i) => {
  const x = i % 2 ? 7 : -7, z = Math.sqrt(d * d - 49);
  put('concrete', x, 0, z + 2.5, 5, h, 5, i % 2 ? -0.05 : 0.03);
  put('mud', x, h, z + 2.5, 5.5, 0.4, 5.5);
  corners(x, h + 0.35, z + 2.5, 5.5, 5.5);
  put('wood', 0, 0, d, 6, 0.04, 0.25, 0, false);
  for (let k = 0; k <= i; k++) put('wood', -1.2 + k * 0.8, 0.02, d + 0.7, 0.35, 0.04, 0.9, 0.2, false);
});

// Roof gaps to the right: jumps of 6, 10 and 16 m between platforms.
{
  let z = -30;
  for (const gap of [0, 6, 10, 16]) {
    z += gap;
    put('plaster', 30, 0, z + 4, 9, 7, 8);
    corners(30, 7, z + 4, 9, 8);
    z += 8;
  }
}
// Overhangs to the left: a slab on a wall, one lip above another.
put('concrete', -34, 0, 4, 2, 14, 22);
put('concrete', -29.5, 8, 4, 7, 0.6, 22, -0.06);
put('concrete', -31, 14, 4, 8, 0.6, 22, -0.06);
anchors.push([-26, 8.3, -4], [-26, 8.3, 4], [-26, 8.3, 12], [-27, 14.3, 4]);

// Swing bars behind the start.
for (const [z, h] of [[-22, 12], [-40, 15]]) {
  for (const s of [-1, 1]) put('metal', s * 9, 0, z, 0.5, h + 0.6, 0.5);
  put('metal', 0, h, z, 18, 0.35, 0.35);
  anchors.push([0, h, z], [-5, h, z], [5, h, z]);
}
// A ring of poles to orbit.
for (let k = 0; k < 5; k++) {
  const a = (k / 5) * Math.PI * 2, x = -38 + Math.sin(a) * 15, z = -42 + Math.cos(a) * 15;
  put('wood', x, 0, z, 0.6, 13, 0.6);
  anchors.push([x, 12.6, z]);
}
for (const [x, z] of [[16, 6], [22, 14], [-16, -8]]) put('canvas', x, 0, z, 2.4, 1, 1, -0.15);

export const YARD: Level = {
  brushes: B,
  anchors,
  spawn: { x: 0, y: 0, z: 0, yaw: 0 },
  dummies: [
    { x: 14, y: 0, z: 12, yaw: Math.PI + 0.8 }, { x: 18, y: 0, z: 20, yaw: Math.PI + 0.7 }, { x: 13, y: 0, z: 28, yaw: Math.PI + 0.4 },
    { x: 30, y: 7, z: -26, yaw: -1 }, { x: -7, y: 6.4, z: 9.7, yaw: Math.PI },
  ],
};
