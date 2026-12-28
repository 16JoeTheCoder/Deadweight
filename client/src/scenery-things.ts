// What stands about: vehicles, crates, tanks, trees, lamps, rock. Each is drawn in the frame of its tag and keeps to the boxes the rules know,
// give or take a hand's width where somebody could hide behind it.
import type { Art, Tagged } from '@shared/gen/kit';
import type { Lamp } from './scenery-air';
import { Kind, L } from './scenery-material';
import { Dice, dim, mix, seedOf, type P3, type RGB, type Shape } from './scenery-shape';

/** What a drawing may add besides triangles. */
export interface Place {
  act: 1 | 2;
  /** Big things and small ones; small ones are left out far away. */
  main: Shape; small: Shape;
  /** Seen from far off: a simpler picture will do. */
  far?: boolean;
  lamps: Lamp[]; sparks: Spark[];
  /** Ends for wires, in the world. */
  poles: P3[];
  /** Darkens or tears up the ground: middle, radius, how much. */
  stain(x: number, z: number, r: number, k: number, kind?: 'oil' | 'track'): void;
}
export interface Spark { x: number; y: number; z: number; size: number; kind: 'halo' | 'fire' | 'smoke' | 'plume'; c: RGB; a?: number }
type Draw = (p: Place, a: Art, parts: Tagged[], d: Dice) => void;

const gloss = { kind: Kind.gloss }, leaf = { kind: Kind.leaf };
export const STEEL: RGB = [0.36, 0.35, 0.34], DARK: RGB = [0.12, 0.115, 0.11], TYRE: RGB = [0.13, 0.125, 0.12], RUST: RGB = [0.42, 0.27, 0.18], WOOD: RGB = [0.47, 0.35, 0.24], GREY: RGB = [0.6, 0.57, 0.5], GLASS: RGB = [0.07, 0.085, 0.09], WARM: RGB = [1, 0.72, 0.38], COLD: RGB = [0.75, 0.88, 1];
const ARMY: RGB[] = [[0.44, 0.42, 0.29], [0.5, 0.45, 0.32], [0.36, 0.38, 0.29], [0.55, 0.49, 0.37]], CARS: RGB[] = [[0.72, 0.7, 0.64], [0.32, 0.42, 0.46], [0.52, 0.5, 0.45], [0.58, 0.48, 0.3], [0.36, 0.42, 0.34], [0.46, 0.26, 0.2], [0.24, 0.28, 0.36]];

/** A wheel standing on y = 0 of its frame, axle along x. */
function wheel(s: Shape, x: number, y: number, z: number, r: number, w: number, side: number, hub: RGB, flat = false): void {
  s.push(x - side * w / 2, y, z, 0, 0, -side * Math.PI / 2);
  // The turned shape's y now points outwards.
  s.paint(TYRE, L.asphalt, { kind: Kind.plain, span: 0.8 }).lathe(0, 0, 0, [[r * 0.5, 0], [r * 0.94, 0], [r, w * 0.18], [r, w * 0.82], [r * 0.94, w], [r * 0.62, w * 0.98]], 14, 1);
  s.paint(hub, L.rusty, { kind: Kind.plain }).lathe(0, 0, 0, flat ? [[r * 0.62, w * 0.98], [r * 0.5, w * 0.6], [0, w * 0.55]] : [[r * 0.62, w * 0.98], [r * 0.56, w * 0.8], [r * 0.3, w * 0.72], [r * 0.28, w * 0.98], [0, w]], 14);
  s.pop();
}
/** Windows and lamps. */
const pane = (s: Shape, c: RGB = GLASS) => s.paint(c, L.concrete, { kind: Kind.glass });
const shine = (s: Shape, c: RGB) => s.paint(c, L.concrete, { kind: Kind.glow });
const at = (a: Art, x: number, y: number, z: number): P3 => { let p = a.flip ? -x : x, q = z; for (let i = 0; i < a.q; i++) { const t = p; p = q; q = -t; } return [a.x + p, a.y + y, a.z + q]; };
function beam(p: Place, a: Art, x: number, y: number, z: number, dz: number): void {
  const e = at(a, x, y, z), f = at(a, x, y - 0.35, z + dz * 2.6), g = at(a, x, y - 0.6, z + dz * 6);
  p.sparks.push({ x: e[0], y: e[1], z: e[2], size: 1.3, kind: 'halo', c: [1, 0.92, 0.74] });
  p.lamps.push({ x: f[0], y: f[1], z: f[2], r: 6, power: 0.8 }, { x: g[0], y: g[1], z: g[2], r: 7.5, power: 0.55 });
}

const car: Draw = (p, a, _, d) => {
  const s = p.main, wreck = a.n > 0, c: RGB = wreck ? mix(RUST, DARK, d.in(0.1, 0.6)) : d.pick(CARS), hatch = d.chance(0.4), under = { ...gloss, under: L.rusty, blend: wreck ? 0.75 : d.in(0.12, 0.42) };
  const body = () => s.paint(c, wreck ? L.rusty : L.concrete, under);
  const tail = hatch ? -1.95 : -1.45;
  body().press([[-2.12, 0.36], [2.1, 0.36], [2.2, 0.5], [2.17, 0.78], [2.02, 0.9], [0.85, 1.02], [-1.5, 1.04], [-2.16, 0.98], [-2.2, 0.62]], 1.82, true, (y) => (y > 0.8 ? 0.06 : y < 0.45 ? 0.05 : 0));
  // Glass house: dark inside, pillars and roof over it.
  if (wreck) s.paint(DARK, L.stained, { kind: Kind.plain }); else pane(s);
  s.press([[tail + 0.03, 1], [0.8, 1], [0.24, 1.55], [tail + (hatch ? 0.2 : 0.42), 1.55]], 1.62, true, (y) => (y > 1.3 ? 0.15 : 0));
  body().press([[tail + (hatch ? 0.14 : 0.36), 1.54], [0.3, 1.54], [0.22, 1.61], [tail + (hatch ? 0.24 : 0.5), 1.62]], 1.38);
  for (const e of [-1, 1]) {
    for (const [z0, z1] of [[0.82, 0.26], [-0.28, -0.34], [tail, tail + (hatch ? 0.18 : 0.4)]]) body().rod([e * 0.83, 0.98, z0], [e * 0.68, 1.58, z1], 0.034, 4);
    // Arches, sills, seams and handles.
    s.paint(DARK, L.stained, { kind: Kind.plain });
    for (const z of [-1.4, 1.4]) s.push(e * 0.915, 0.34, z, 0, 0, -e * Math.PI / 2).lathe(0, -0.02, 0, [[0, 0.028], [0.4, 0.028], [0.4, 0]], 14).pop();
    for (const z of [0.72, -0.32, -1.02]) s.box(e * 0.912, 0.44, z, 0.012, 0.54, 0.014);
    s.box(e * 0.915, 0.36, 0, 0.03, 0.07, 2);
    if (!wreck) { s.paint(STEEL, L.concrete, gloss).box(e * 0.92, 0.84, -0.12, 0.03, 0.03, 0.14); s.paint(DARK, L.concrete, gloss).box(e * 0.99, 1.0, 0.62, 0.16, 0.12, 0.07); }
    for (const z of [-1.4, 1.4]) if (!wreck || d.chance(0.55)) wheel(s, e * 0.84, 0.34, z, 0.34, 0.2, e, wreck ? RUST : [0.55, 0.54, 0.5]); else s.paint(RUST, L.rusty).push(e * 0.84, 0.2, z, 0, 0, Math.PI / 2).cyl(0, -0.08, 0, 0.2, 0.16, 10).pop();
    s.paint(mix(c, DARK, 0.6), L.concrete, gloss);
    shine(s, wreck ? [0.2, 0.19, 0.17] : [0.86, 0.84, 0.74]).box(e * 0.62, 0.66, 2.15, 0.34, 0.15, 0.08);
    shine(s, wreck ? [0.16, 0.06, 0.05] : [0.5, 0.07, 0.05]).box(e * 0.7, 0.72, -2.17, 0.24, 0.17, 0.05);
  }
  s.paint(DARK, L.concrete, gloss).box(0, 0.62, 2.17, 0.84, 0.16, 0.05).box(0, 0.38, 2.2, 1.7, 0.16, 0.09).box(0, 0.4, -2.2, 1.7, 0.16, 0.09);
  s.paint([0.62, 0.6, 0.54], L.concrete, gloss).box(0, 0.5, -2.225, 0.42, 0.11, 0.02);
  if (!wreck && d.chance(0.35)) { const q = p.small; q.paint(STEEL, L.rusty); for (const z of [-0.95, -0.1]) q.box(0, 1.64, z, 1.24, 0.03, 0.04); q.paint(d.pick(ARMY), L.cloth).lump(0, 1.67, -0.5, 1, 0.3, 0.9, 0.24, 0.13, () => 0.02); q.paint(WOOD, L.planks).box(0.3, 1.67, -0.5, 0.12, 0.06, 1.9); }
  if (wreck) { p.stain(a.x, a.z, 3.2, 0.75); if (d.chance(0.3)) { const e = at(a, 0.2, 1.1, 1.4); p.sparks.push({ x: e[0], y: e[1], z: e[2], size: 1.5, kind: 'smoke', c: [0.2, 0.19, 0.18], a: 0.42 }, { x: e[0], y: e[1], z: e[2], size: 1.5, kind: 'smoke', c: [0.2, 0.19, 0.18], a: 0.42 }, { x: e[0], y: e[1], z: e[2], size: 1.5, kind: 'smoke', c: [0.2, 0.19, 0.18], a: 0.42 }); } }
  else { p.stain(a.x, a.z, 1.1, 0.5); if (d.chance(0.4)) for (const e of [-1, 1]) beam(p, a, e * 0.62, 0.72, 2.25, 1); }
};

const truck: Draw = (p, a, _, d) => {
  const s = p.main, tanker = a.n > 0, c = tanker ? d.pick(CARS) : d.pick(ARMY), under = { ...gloss, under: L.rusty, blend: d.in(0.1, 0.38) }, body = () => s.paint(c, L.concrete, under), black = () => s.paint(DARK, L.rusty, { kind: Kind.plain });
  black().box(0, 0.58, 0, 1.1, 0.34, 8.1);
  for (const e of [-1, 1]) {
    for (const z of [3, -1.8, -3.2]) { wheel(s, e * 1.05, 0.475, z, 0.475, 0.32, e, mix(c, DARK, 0.4)); }
    body(); s.push(0, 0, 0); for (const [z, w] of [[3, 1.24], [-2.5, 2.7]]) s.box(e * 1.05, 0.98, z, 0.4, 0.05, w); s.pop();
    black().box(e * 0.64, 0.5, 1.05, 0.3, 0.46, 1); s.paint(STEEL, L.rusty).box(e * 1.12, 0.44, 2.05, 0.2, 0.05, 0.4);
  }
  // Cab, with a proper windscreen and doors.
  body().press([[2, 0.72], [3.94, 0.72], [4.02, 0.86], [4.0, 1.62], [3.72, 2.5], [3.55, 2.6], [2.02, 2.6]], 2.4, true, (y) => (y > 2 ? 0.1 : 0));
  pane(s).push(0, 1.7, 4.0, 0, -0.33).box(0, 0, -0.02, 2.0, 0.74, 0.05).pop();
  black().push(0, 1.7, 4.0, 0, -0.33).box(0, 0, 0.012, 0.04, 0.74, 0.03).pop();
  for (const e of [-1, 1]) {
    pane(s).push(e * 1.165, 1.72, 2.95, 0, 0, e * 0.09).box(0, 0, 0, 0.05, 0.62, 1.05).pop();
    black().box(e * 1.203, 0.9, 2.36, 0.012, 1.5, 0.016).box(e * 1.203, 0.9, 3.5, 0.012, 0.76, 0.016); s.paint(STEEL, L.concrete, gloss).box(e * 1.21, 1.5, 2.5, 0.03, 0.035, 0.16);
    black().rod([e * 1.2, 2.3, 3.7], [e * 1.42, 2.2, 3.86], 0.018, 4); black().box(e * 1.42, 1.86, 3.86, 0.06, 0.4, 0.2);
    shine(s, [0.86, 0.84, 0.74]).push(e * 0.86, 1.08, 4.0, 0, Math.PI / 2).cyl(0, 0, 0, 0.13, 0.06, 12).pop();
    shine(s, [0.5, 0.07, 0.05]).box(e * 0.9, 0.78, -4.32, 0.2, 0.12, 0.05);
  }
  black(); for (let i = 0; i < 5; i++) s.box(0, 1.0 + i * 0.1, 4.01, 1.24, 0.05, 0.05); s.box(0, 0.62, 4.06, 2.36, 0.24, 0.14); s.box(0, 1.5, 4.0, 1.9, 0.03, 0.06);
  if (tanker) {
    const skin: RGB = d.pick([[0.7, 0.68, 0.62], [0.6, 0.52, 0.34], [0.52, 0.56, 0.54]]);
    s.paint(skin, L.concrete, { ...gloss, under: L.rusty, blend: d.in(0.25, 0.5) }).push(0, 1.95, -4.3, 0, Math.PI / 2, 0).lathe(0, 0, 0, [[0, -0.06], [0.7, -0.03], [1.12, 0.06], [1.19, 0.18], [1.19, 5.82], [1.12, 5.94], [0.7, 6.03], [0, 6.06]], 20, 0.85).pop();
    black(); for (const z of [-3.6, -2, -0.4, 1.2]) s.push(0, 1.95, z - 0.03, 0, Math.PI / 2, 0).lathe(0, 0, 0, [[1.2, 0], [1.215, 0], [1.215, 0.06], [1.2, 0.06]], 20, 0.85).pop();
    s.paint(STEEL, L.rusty).box(0, 2.94, -1.3, 0.5, 0.03, 5.4); for (const z of [-3, -1.3, 0.4]) s.cyl(0, 2.95, z, 0.22, 0.13, 10);
    for (const x of [-0.24, 0.24]) s.rod([x, 1, -4.4], [x, 3, -4.4], 0.02, 4); for (let i = 0; i < 6; i++) s.rod([-0.24, 1.2 + i * 0.3, -4.4], [0.24, 1.2 + i * 0.3, -4.4], 0.014, 4);
  } else {
    s.paint(mix(c, WOOD, 0.5), L.planks).box(0, 1, -1.3, 2.36, 0.12, 6);
    for (const e of [-1, 1]) { s.paint(WOOD, L.planks); for (const y of [1.14, 1.33]) s.box(e * 1.18, y, -1.3, 0.05, 0.16, 5.96); s.paint(STEEL, L.rusty); for (let z = -4.2; z < 1.8; z += 1.2) s.box(e * 1.2, 1, z, 0.05, 0.6, 0.07); }
    s.paint(WOOD, L.planks); for (const z of [-4.27, 1.67]) for (const y of [1.14, 1.33]) s.box(0, y, z, 2.36, 0.16, 0.05);
    // Tilt over hoops: the cloth sinks a little between them.
    const roof = d.pick(ARMY), hoop = (u: number): [number, number] => { const t = u * Math.PI, x = Math.cos(t), y = Math.sin(t); return [Math.sign(x) * Math.abs(x) ** 0.42 * 1.17, 1.5 + Math.abs(y) ** 0.5 * 1.6]; };
    s.paint(roof, L.cloth, { ...leaf, under: L.stained, blend: 0.3 }).cloth(14, 12, (u, v) => { const [x, y] = hoop(u), dip = Math.sin(v * Math.PI * 4) ** 2 * 0.05; return [x * (1 - dip * 0.5), y - dip * (y > 2.4 ? 1 : 0.2), -4.2 + v * 4]; }, 4.6, 4, () => 0.02);
    for (const z of [-4.17, -0.23]) { s.paint(dim(roof, z < -1 ? 0.25 : 0.8), L.cloth, { kind: Kind.plain }); const ids = Array.from({ length: 13 }, (_v, i) => { const [x, y] = hoop(i / 12); return s.v(x * 0.98, y - 0.02, z, 0, 0, z < -1 ? -1 : 1, x, y); }), m = s.v(0, 1.5, z, 0, 0, z < -1 ? -1 : 1, 0, 1.5); for (let i = 0; i < 12; i++) s.tri(m, ids[i], ids[i + 1], true); }
    for (let i = 0; i < 3; i++) s.paint(WOOD, L.planks).box(d.in(-0.6, 0.6), 1.12, 0.25 + i * 0.5, 0.7, 0.36, 0.42);
  }
  p.stain(a.x, a.z, 1.5, 0.5);
  if (d.chance(0.45)) for (const e of [-1, 1]) beam(p, a, e * 0.86, 1.08, 4.1, 1);
};

const apc: Draw = (p, a, _, d) => {
  const s = p.main, c = d.pick(ARMY), hull = () => s.paint(c, L.concrete, { ...gloss, under: L.rusty, blend: d.in(0.1, 0.35) });
  hull().press([[-2.9, 0.5], [2.35, 0.5], [2.98, 0.98], [2.9, 1.12], [1.9, 1.62], [-2.7, 1.65], [-3, 1.5]], 2.68, true, (y) => (y > 1.55 ? 0.2 : y < 0.6 ? 0.42 : 0));
  for (const e of [-1, 1]) {
    for (const z of [-2.15, -0.75, 0.75, 2.05]) wheel(s, e * 1.18, 0.475, z, 0.475, 0.34, e, dim(c, 0.7));
    hull().push(e * 1.3, 1.05, -0.1, 0, 0, e * 0.12).box(0, 0, 0, 0.06, 0.42, 4.9).pop(); s.paint(STEEL, L.rusty).rod([e * 1.2, 1.68, -2.4], [e * 1.2, 1.68, 0.8], 0.02, 4);
    for (let i = 0; i < 2; i++) s.paint(d.pick(ARMY), L.cloth).lump(e * 1.12, 1.62, -1.9 + i * 0.8, 0.34, 0.26, 0.7, 0.18, 0.12, () => 0.02);
    shine(s, [0.8, 0.78, 0.7]).push(e * 1.02, 1.18, 2.72, 0, 1.2).cyl(0, 0, 0, 0.1, 0.05, 10).pop();
  }
  s.paint(dim(c, 0.8), L.rusty, { kind: Kind.plain }).box(-0.55, 1.62, 1.35, 0.6, 0.05, 0.55).box(0.55, 1.62, 1.35, 0.6, 0.05, 0.55); s.paint(DARK, L.concrete, gloss).box(0, 0.72, -2.98, 1.5, 0.75, 0.05);
  hull().push(0, 1.65, -0.5).press([[-1, 0], [0.98, 0], [0.86, 0.36], [0.4, 0.62], [-0.8, 0.64], [-1.02, 0.4]], 1.66, true, (y) => (y > 0.5 ? 0.22 : y > 0.3 ? 0.06 : 0)).pop();
  s.paint(DARK, L.rusty, { kind: Kind.plain }).rod([0.05, 2.0, 0.4], [0.18, 1.9, 3.1], 0.05, 8).rod([0.16, 1.915, 2.75], [0.185, 1.895, 3.2], 0.075, 8).rod([-0.4, 2.28, -1.2], [-0.5, 3.9, -1.5], 0.012, 3); s.cyl(0.35, 2.28, -0.7, 0.28, 0.07, 12);
  p.stain(a.x, a.z, 1.6, 0.45);
};

const container: Draw = (p, a, parts, d) => {
  const s = p.main, open = a.n > 0, c = d.pick([[0.24, 0.36, 0.42], [0.46, 0.24, 0.17], [0.33, 0.38, 0.28], [0.55, 0.5, 0.4], [0.52, 0.4, 0.2]] as RGB[]), skin = { ...gloss, under: L.rusty, blend: d.in(0.25, 0.55) }, W = 1.3, H = 2.7, Z = 3.05;
  void parts;
  s.ou = d.in(0, 9);
  const side = () => s.paint(c, L.sheet, skin), frame = () => s.paint(dim(c, 0.82), L.concrete, skin);
  for (const e of [-1, 1]) { side(); if (open) s.box(e * (W - 0.05), 0.12, 0, 0.07, H - 0.24, 5.9); else s.box(e * (W - 0.09), 0.12, 0, 0.12, H - 0.24, 5.9, 8 | 4 | (e > 0 ? 2 : 1)); }
  frame(); for (const e of [-1, 1]) { for (const z of [-1, 1]) s.box(e * (W - 0.08), 0, z * (Z - 0.08), 0.16, H, 0.16); s.box(e * (W - 0.06), 0, 0, 0.12, 0.16, 5.8); s.box(e * (W - 0.05), H - 0.12, 0, 0.1, 0.12, 5.8); }
  for (const z of [-1, 1]) { s.box(0, H - 0.12, z * (Z - 0.06), 2.3, 0.12, 0.12); if (!open) s.box(0, 0, z * (Z - 0.06), 2.3, 0.16, 0.12); }
  side().box(0, H - 0.09, 0, 2.42, 0.06, 5.9);
  if (open) {
    s.paint(WOOD, L.planks, { under: L.dirt, blend: 0.4 }).box(0, 0, 0, 2.5, 0.12, 6.05);
    const q = p.small; q.paint(d.pick(ARMY), L.cloth).box(0.6, 0.12, -1.6, 0.8, 0.12, 1.8); if (d.chance(0.6)) { const e = at(a, 0, 2.2, 0); p.lamps.push({ x: e[0], y: e[1], z: e[2], r: 5, power: 0.8 }); shine(q, WARM).cyl(0, 2.4, 0, 0.05, 0.1, 8); q.paint(DARK, L.cloth).rod([0, 2.5, 0], [0, 2.6, 0], 0.01, 3); }
    // Doors laid back against the sides.
    for (const e of [-1, 1]) side().box(e * (W + 0.03), 0.16, Z - 0.62, 0.05, H - 0.32, 1.18);
  } else {
    side().box(0, 0.16, -Z + 0.09, 2.3, H - 0.3, 0.08); for (const e of [-1, 1]) side().box(e * 0.57, 0.16, Z - 0.09, 1.12, H - 0.3, 0.07);
    s.paint(STEEL, L.rusty); for (const x of [-0.8, -0.3, 0.3, 0.8]) { s.rod([x, 0.2, Z - 0.02], [x, H - 0.2, Z - 0.02], 0.022, 5); s.box(x + 0.08, 1.05, Z, 0.24, 0.04, 0.03); }
  }
};

const jersey: Draw = (p, _a, _, d) => {
  const s = p.main, c = mix(GREY, [0.7, 0.67, 0.6], d.f());
  s.ou = d.in(0, 9); s.paint(c, L.concrete, { under: L.stained, blend: d.in(0.35, 0.65) });
  s.press([[-0.35, 0], [0.35, 0], [0.35, 0.1], [0.2, 0.36], [0.155, 1.06], [0.13, 1.1], [-0.13, 1.1], [-0.155, 1.06], [-0.2, 0.36], [-0.35, 0.1]], 2.6);
  if (d.chance(0.45)) { s.paint(d.chance(0.5) ? [0.72, 0.55, 0.2] : [0.68, 0.66, 0.6], L.paint, { under: L.concrete, blend: 0.45 }); for (const e of [-1, 1]) for (let i = -2; i <= 2; i++) s.face(...slant(i * 0.52, e)); }
  s.paint(STEEL, L.rusty); for (const x of [-0.7, 0.7]) s.rod([x, 1.08, -0.05], [x, 1.16, 0], 0.012, 4).rod([x, 1.16, 0], [x, 1.08, 0.06], 0.012, 4);
};
const slant = (x: number, e: number): [P3, P3, P3, P3] => { const z = (y: number) => e * (0.206 - (y - 0.36) * 0.0643), l = x - 0.13 * e, r = x + 0.13 * e; return [[l, 0.45, z(0.45)], [r, 0.45, z(0.45)], [r + 0.2, 0.98, z(0.98)], [l + 0.2, 0.98, z(0.98)]]; };

const bags: Draw = (p, a, _, d) => {
  const s = p.main, c = d.pick([[0.6, 0.52, 0.37], [0.53, 0.47, 0.35], [0.5, 0.48, 0.36]] as RGB[]), rows = Math.max(2, Math.round(a.h / 0.2)), h = a.h / rows, n = Math.max(2, Math.round(a.w / 0.56)), w = a.w / n;
  for (let j = 0; j < rows; j++) for (let i = 0; i < n + (j & 1); i++) {
    const half = (j & 1) && (i === 0 || i === n), x = -a.w / 2 + (j & 1 ? (i === 0 ? 0.25 : i === n ? n - 0.25 : i) : i + 0.5) * w;
    if (j === rows - 1 && d.chance(0.12)) continue;
    // Filled unevenly, each lying a little differently.
    const W = (half ? w * 0.52 : w) + 0.03, o = d.f() * 9; s.ou = d.in(0, 9); s.paint(mix(dim(c, d.in(0.72, 1.12)), [0.45, 0.4, 0.33], d.f() * 0.35), L.cloth, { under: L.dirt, blend: d.in(0.3, 0.5) });
    s.push(x, j * h - 0.012, d.in(-0.03, 0.03), d.in(-0.1, 0.1), 0, d.in(-0.05, 0.05)).lump(0, 0, 0, W, h + 0.045, 0.52, 0.13, h * 0.5, (X, Y, Z) => Math.sin(X * 23 + o) * 0.008 + Math.sin(Z * 19 + Y * 31 + o) * 0.012 - 0.012).pop();
  }
};

/** A box of boards: panels set back behind a frame. */
function boards(s: Shape, x: number, y: number, z: number, w: number, h: number, l: number, c: RGB, d: Dice): void {
  s.ou = d.in(0, 9); s.ov = d.in(0, 9);
  s.paint(dim(c, 0.86), L.planks).box(x, y + 0.02, z, w - 0.05, h - 0.04, l - 0.05);
  s.paint(c, L.planks); const b = Math.min(0.11, w * 0.13), X = w / 2 - 0.018, Z = l / 2 - 0.018;
  for (const e of [-1, 1]) for (const f of [-1, 1]) { s.box(x + e * X, y, z + f * (l / 2 - b / 2), 0.036, h, b); s.box(x + e * (w / 2 - b / 2 - 0.036), y, z + f * Z, b, h, 0.036); }
  for (const e of [-1, 1]) for (const t of [0, h - b]) { s.box(x + e * X, y + t, z, 0.034, b, l - b * 2); s.box(x, y + t, z + e * Z, w - b * 2 - 0.07, b, 0.034); }
}
const crate: Draw = (p, a, _, d) => boards(p.main, 0, 0, 0, a.w, a.h, a.d, mix(WOOD, [0.56, 0.45, 0.32], d.f()), d);
export function barrel(s: Shape, x: number, y: number, z: number, c: RGB, d: Dice, h = 0.88, r = 0.285): void {
  s.ou = d.in(0, 9); s.paint(c, L.concrete, { ...gloss, under: L.rusty, blend: d.in(0.2, 0.6) }).lathe(x, y, z, [[0, 0.02], [r - 0.02, 0.02], [r, 0], [r, 0.04], [r - 0.012, 0.05], [r - 0.012, h * 0.32], [r + 0.004, h * 0.335], [r - 0.012, h * 0.35], [r - 0.012, h * 0.64], [r + 0.004, h * 0.655], [r - 0.012, h * 0.67], [r - 0.012, h - 0.05], [r, h - 0.04], [r, h], [r - 0.02, h], [r - 0.02, h - 0.025], [r - 0.02, h - 0.025], [0, h - 0.025]], 14);
}
const DRUM: RGB[] = [[0.26, 0.36, 0.44], [0.48, 0.24, 0.16], [0.34, 0.4, 0.29], [0.6, 0.48, 0.22], [0.5, 0.48, 0.42]];
const goods: Draw = (p, a, _, d) => {
  const s = p.main, kind = a.n ? d.int(1, 3) : d.int(0, 4);
  if (kind === 0) { s.paint(WOOD, L.planks).box(0, 0, 0, a.w, 0.02, a.d); for (const z of [-0.45, 0, 0.45]) s.box(0, 0.02, z, a.w, 0.09, 0.1); s.box(0, 0.11, 0, a.w, 0.025, a.d); for (const x of [-0.25, 0.25]) for (const z of [-0.27, 0.27]) barrel(s, x, 0.13, z, d.pick(DRUM), d, 0.87, 0.25); }
  else if (kind === 1) boards(s, 0, 0, 0, a.w, a.h, a.d, mix(WOOD, [0.38, 0.4, 0.29], d.f()), d);
  else if (kind === 2) { const n = Math.round(a.h / 0.25); for (let j = 0; j < n; j++) for (const e of [-1, 1]) for (const f of [-1, 1]) { s.paint(dim(d.pick(ARMY), d.in(0.85, 1.1)), L.concrete, { ...gloss, under: L.rusty, blend: 0.3 }).box(e * a.w * 0.25, j * a.h / n, f * a.d * 0.25, a.w * 0.485, a.h / n - 0.02, a.d * 0.47); s.paint(DARK, L.rusty).box(e * a.w * 0.25, j * a.h / n + 0.13, f * a.d * 0.488, 0.12, 0.05, 0.03); } }
  else if (kind === 3) { const n = Math.round(a.h / 0.2); for (let j = 0; j < n; j++) for (let i = 0; i < 2; i++) { s.paint(dim([0.62, 0.55, 0.42], d.in(0.85, 1.1)), L.cloth); s.push(0, j * a.h / n, 0, j & 1 ? Math.PI / 2 : 0).lump(0, 0, (i - 0.5) * a.w * 0.5, a.w * 0.99, a.h / n + 0.03, a.w * 0.5, 0.24, 0.09, () => 0).pop(); } }
  else for (const [x, z] of [[-0.24, -0.27], [0.24, 0.27], [-0.24, 0.27], [0.24, -0.27]]) for (let j = 0; j < 4; j++) s.paint(TYRE, L.asphalt, { kind: Kind.plain, span: 0.8 }).lathe(x + d.in(-0.02, 0.02), j * 0.25, z, [[0.15, 0.03], [0.25, 0], [0.275, 0.05], [0.275, 0.2], [0.25, 0.25], [0.15, 0.22]], 14);
};

const tank: Draw = (p, a, _, d) => {
  const s = p.main, R = a.w, h = a.h, c = d.pick([[0.72, 0.69, 0.62], [0.62, 0.6, 0.55], [0.66, 0.58, 0.44], [0.5, 0.55, 0.53]] as RGB[]), seg = R > 2.5 ? 32 : 18;
  s.ou = d.in(0, 9); s.paint(c, L.concrete, { ...gloss, under: L.rusty, blend: d.in(0.3, 0.55) });
  const line: [number, number][] = [[R, 0]]; for (let y = 1.8; y < h - 0.6; y += 1.8) line.push([R, y], [R, y], [R + 0.03, y], [R + 0.03, y + 0.05], [R, y + 0.05], [R, y + 0.05]);
  s.lathe(0, 0, 0, [...line, [R, h - 0.1], [R + 0.06, h - 0.1], [R + 0.06, h], [R + 0.06, h], [0, h + 0.05]], seg);
  s.paint(STEEL, L.rusty);
  const lx = R * 0.97 + 0.1; for (const z of [-0.22, 0.22]) s.rod([lx, 0, z], [lx, h + 0.9, z], 0.022, 5); for (let y = 0.3; y < h; y += 0.32) s.rod([lx, y, -0.22], [lx, y, 0.22], 0.014, 4);
  if (R > 2.5) {
    s.paint(dim(GREY, 0.9), L.concrete, { under: L.stained, blend: 0.5 }).lathe(0, 0, 0, [[R + 0.35, 0], [R + 0.35, 0.09], [R + 0.35, 0.09], [R, 0.09]], seg);
    // A pipe with a hand wheel, flat to the wall.
    s.paint(d.pick(DRUM), L.concrete, { ...gloss, under: L.rusty, blend: 0.4 }).rod([-R * 0.7, 0.45, -R * 0.74], [-R * 0.82, 0.45, -R * 0.86], 0.1, 8).push(-R * 0.84, 0.45, -R * 0.88, 0.76, Math.PI / 2).cyl(0, 0, 0, 0.16, 0.05, 12).pop();
    p.stain(at(a, -R * 0.9, 0, -R * 0.9)[0], at(a, -R * 0.9, 0, -R * 0.9)[2], 1.6, 0.6);
  }
};

const palm: Draw = (p, a, parts, d) => {
  const s = p.main, trunk = parts.filter((b) => b.solid), top = Math.max(...trunk.map((b) => b.max[1])) - a.y, lx = trunk[trunk.length - 1].x - a.x, lz = trunk[trunk.length - 1].z - a.z;
  s.pop(); s.push(a.x, a.y, a.z);
  const n = 9; let q: P3 = [0, -0.05, 0];
  for (let i = 1; i <= n; i++) { const t = i / n, r: P3 = [lx * t * t * 1.25, top * t, lz * t * t * 1.25]; s.paint(dim([0.42, 0.34, 0.25], d.in(0.8, 1.1)), L.planks, { kind: Kind.plain }); s.push(q[0], q[1], q[2], 0, Math.atan2(r[2] - q[2], r[1] - q[1]), -Math.atan2(r[0] - q[0], r[1] - q[1])).lathe(0, 0, 0, [[0.19 - t * 0.07, 0], [0.225 - t * 0.075, top / n * 0.8], [0.17 - t * 0.06, top / n]], 9).pop(); q = r; }
  const green: RGB = mix([0.33, 0.38, 0.17], [0.45, 0.42, 0.2], d.f());
  for (let i = 0; i < 17; i++) {
    const old = i > 12, yaw = i * 2.4 + d.in(-0.2, 0.2), len = d.in(2.1, 2.9) * (old ? 0.8 : 1), lift = old ? -0.9 : 0.75 - (i % 5) * 0.27, c = old ? ([0.5, 0.41, 0.26] as RGB) : dim(green, d.in(0.8, 1.15));
    s.push(q[0], q[1] - 0.05, q[2], yaw); s.paint(c, L.cloth, leaf);
    const rib = (t: number): P3 => [0, Math.sin(lift) * len * t - t * t * len * 0.42, Math.cos(lift * 0.7) * len * t * (1 - 0.12 * t)], N = 11;
    s.a_(0.2); s.rod(rib(0), rib(0.5), 0.02, 3);
    for (let k = 1; k <= N; k++) {
      const t = k / N, o = rib(t), b = rib(Math.max(0, t - 0.055)), w = Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.86 + 0.24) * 0.62, u = t * (old ? 0.3 : 1);
      s.a_(0.2 + u * 0.8);
      for (const e of [-1, 1]) { const x = s.v(b[0], b[1], b[2], e * 0.4, 0.9, 0, 0, 0), y = s.v(o[0], o[1], o[2], e * 0.4, 0.9, 0, 0, 0.1), z = s.v(e * w, o[1] - w * (old ? 0.8 : 0.42), o[2] + w * 0.55, e * 0.5, 0.8, 0.2, 0.5, 0); s.tri(x, y, z, true); }
    }
    s.pop();
  }
  s.paint([0.4, 0.25, 0.13], L.concrete); for (let i = 0; i < 5; i++) s.lump(q[0] + Math.sin(i * 1.3) * 0.2, q[1] - 0.42, q[2] + Math.cos(i * 1.3) * 0.2, 0.17, 0.3, 0.17, 0.12, 0.07, () => 0);
  s.pop(); s.push(a.x, a.y, a.z);
};
/** A bare tree that forks a few times. */
const tree: Draw = (p, a, parts, d) => {
  const s = p.main, h = Math.max(...parts.filter((b) => b.solid).map((b) => b.max[1])) - a.y, c: RGB = [0.3, 0.25, 0.2];
  s.paint(c, L.planks, { kind: Kind.plain, under: L.dirt, blend: 0.3 }).lathe(0, 0, 0, [[0.27, 0], [0.19, 0.35], [0.16, h * 0.55]], 8);
  const grow = (o: P3, yaw: number, up: number, len: number, r: number, left: number) => {
    const e: P3 = [o[0] + Math.sin(yaw) * Math.cos(up) * len, o[1] + Math.sin(up) * len, o[2] + Math.cos(yaw) * Math.cos(up) * len];
    s.rod(o, e, r, left > 1 ? 5 : 3); if (!left) return;
    for (let i = 0, n = left > 1 ? 3 : 2; i < n; i++) grow(e, yaw + (i - (n - 1) / 2) * d.in(0.7, 1.3) + d.in(-0.3, 0.3), Math.max(0.1, Math.min(1.45, up + d.in(-0.45, 0.4))), len * d.in(0.55, 0.78), r * 0.58, left - 1);
  };
  for (let i = 0; i < 3; i++) grow([0, h * (0.42 + i * 0.05), 0], i * 2.1 + d.f(), d.in(0.8, 1.35), h * 0.27, 0.085, 3);
};
const lamp: Draw = (p, a, _, d) => {
  const s = p.main, e = a.n || 1;
  s.paint([0.4, 0.41, 0.38], L.concrete, { ...gloss, under: L.rusty, blend: 0.45 }).lathe(0, 0, 0, [[0.17, 0], [0.17, 0.12], [0.11, 0.2], [0.1, 1.1], [0.075, 1.2], [0.055, 5.9], [0, 5.95]], 9);
  s.rod([0, 5.82, 0], [e * 0.7, 6.06, 0], 0.038, 6).rod([e * 0.7, 6.06, 0], [e * 1.35, 6.02, 0], 0.034, 6);
  s.paint([0.42, 0.42, 0.4], L.concrete, gloss).push(e * 1.52, 5.86, 0).press([[-0.15, 0], [0.15, 0], [0.12, 0.14], [-0.12, 0.14]], 0.72).pop(); shine(s, WARM).box(e * 1.54, 5.83, 0, 0.5, 0.03, 0.2);
  if (d.chance(0.25)) return;
  const q = at(a, e * 1.5, 5.6, 0), f = at(a, e * 1.5, 1.6, 0); p.lamps.push({ x: q[0], y: q[1], z: q[2], r: 11, power: 1.15 }, { x: f[0], y: f[1], z: f[2], r: 6, power: 0.4 });
  p.sparks.push({ x: q[0], y: q[1] + 0.2, z: q[2], size: 2.4, kind: 'halo', c: WARM });
};
const pole: Draw = (p, a, _, d) => {
  const s = p.main, h = a.h; s.paint([0.36, 0.28, 0.2], L.planks, { kind: Kind.plain }).lathe(0, 0, 0, [[0.17, 0], [0.12, h], [0.12, h], [0, h + 0.03]], 9); s.paint(WOOD, L.planks).box(0, h - 0.5, 0, 2.2, 0.14, 0.12);
  s.paint([0.3, 0.38, 0.36], L.concrete, gloss); for (const x of [-0.95, -0.5, 0.5, 0.95]) s.lathe(x, h - 0.36, 0, [[0.03, 0], [0.055, 0.03], [0.03, 0.06], [0.055, 0.09], [0, 0.14]], 7);
  if (d.chance(0.4)) { s.paint([0.45, 0.46, 0.43], L.concrete, { ...gloss, under: L.rusty, blend: 0.5 }).cyl(0.32, h - 1.9, 0, 0.24, 0.85, 12); s.paint(STEEL, L.rusty).box(0.12, h - 1.5, 0, 0.2, 0.06, 0.3); }
  for (const x of [-0.95, 0.95]) p.poles.push(at(a, x, h - 0.24, 0));
};

/** Broken rock: blocks of uneven size, each standing out or back a little, with swells over them. */
const cellAt = (i: number, j: number, k: number): number => { const h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 1440662683), q = Math.imul(h ^ (h >>> 13), 1274126177); return ((q ^ (q >>> 16)) >>> 0) / 4294967296; };
/** How far rock is pushed out at a point. Within a hand's width where one can be touched from the ground, by `bold` times more above. */
export function crumple(ground: number, bold: number): (x: number, y: number, z: number) => number {
  return (x, y, z) => {
    const t = Math.min(1, Math.max(0, (y - ground - 2.3) / 1.8)), wx = x + Math.sin(z * 0.7 + y * 0.5) * 0.5, wz = z + Math.sin(x * 0.8 - y * 0.6) * 0.5, wy = y + Math.sin(x * 0.35 + z * 0.4) * 0.7;
    const big = cellAt(Math.floor(wx / 2.7), Math.floor(wy / 1.9), Math.floor(wz / 2.7)), fine = cellAt(Math.floor(wx / 1.1), Math.floor(wy / 0.75), Math.floor(wz / 1.1)), swell = Math.sin(x * 0.43 + Math.sin(z * 0.31) * 2) * Math.cos(z * 0.37 + y * 0.2);
    return (big - 0.5) * (0.14 + t * bold * 0.6) + (fine - 0.5) * (0.1 + t * bold * 0.16) + swell * (0.03 + t * bold * 0.3) - t * bold * 0.1;
  };
}
export const stone = (act: 1 | 2): RGB => (act === 1 ? [0.67, 0.5, 0.35] : [0.47, 0.43, 0.38]);
/** Loose stones around a foot, too low to hide behind. */
export function scree(s: Shape, x: number, y: number, z: number, r: number, n: number, c: RGB, d: Dice, layer: number = L.rock, big = 0.3): void {
  for (let i = 0; i < n; i++) { const a = d.f() * 6.28, k = r * d.in(0.75, 1.25), w = d.in(0.06, big) * d.in(0.5, 1); s.paint(dim(c, d.in(0.75, 1.12)), layer, { kind: Kind.plain }).push(x + Math.sin(a) * k, y - w * 0.22, z + Math.cos(a) * k, d.f() * 6, d.in(-0.3, 0.3)).lump(0, 0, 0, w * 1.5, w * 0.9, w * 1.2, w * 0.8, w * 0.35, () => 0).pop(); }
}
const boulder: Draw = (p, a, parts, d) => {
  const s = p.main, w = a.w, c = dim(stone(p.act), d.in(0.88, 1.08)), k = crumple(99, 0); void parts;
  s.paint(c, L.rock, { kind: Kind.plain, under: L.cliff, blend: p.act === 1 ? 0.42 : 0.1, span: 3.4 }).lump(0, -0.05, 0, w + 0.06, w * 0.78 + 0.05, w * 0.85 + 0.06, w / 7, w * 0.24, (x, y, z) => k(x * 1.6, y * 1.6, z * 1.6) * 0.95 + 0.04, false, 0.6);
  // A second stone leaning in breaks the outline.
  s.push(w * 0.32 * (d.chance(0.5) ? 1 : -1), -0.06, w * 0.24, d.in(0, 3), 0.12).lump(0, 0, 0, w * 0.6, w * d.in(0.3, 0.52), w * 0.55, w / 6, w * 0.17, (x, y, z) => k(x * 2, y * 2, z * 2) * 0.6).pop();
  scree(p.small, 0, 0, 0, w * 0.72, 7, c, d);
};
const rubble: Draw = (p, a, parts, d) => {
  const s = p.main, w = a.w, solid = parts.filter((b) => b.solid), c: RGB = p.act === 1 ? [0.64, 0.53, 0.39] : [0.52, 0.48, 0.43];
  s.pop(); s.push(0, 0, 0);
  // One heap over both boxes, with slabs, bricks and iron stuck in it.
  for (const b of solid) s.paint(c, L.debris, { kind: Kind.rock, under: L.dirt, blend: 0.45 }).lump(b.x, a.y - 0.03, b.z, b.hx * 2 + 0.16, b.hy * 2 + 0.05, b.hz * 2 + 0.16, 0.3 + w * 0.08, Math.min(b.hy * 1.3, 0.35 * w), (x, y, z) => (Math.sin(x * 5.1 + z * 2.2) * Math.cos(z * 4.7 - y * 3)) * 0.07);
  const top = Math.max(...solid.map((b) => b.max[1])) - a.y;
  for (let i = 0; i < 9 * w; i++) {
    const t = d.f() * 6.28, r = d.f() ** 0.7 * w * 1.15, h = top * Math.max(0, 1 - r / (w * 1.02)) * d.in(0.7, 1), k = d.f(), x = a.x + Math.sin(t) * r, z = a.z + Math.cos(t) * r * 0.85;
    s.push(x, a.y + h - 0.05, z, d.f() * 6, d.in(-0.5, 0.5), d.in(-0.4, 0.4));
    if (k < 0.35) s.paint(dim(GREY, d.in(0.8, 1.1)), L.concrete, { under: L.debris, blend: 0.5 }).box(0, 0, 0, d.in(0.35, 0.85), d.in(0.09, 0.16), d.in(0.3, 0.6)); else if (k < 0.8) for (let q = 0; q < 3; q++) s.paint(dim([0.55, 0.32, 0.23], d.in(0.8, 1.15)), L.concrete).box(q * 0.2 - 0.2, q * 0.03, d.in(-0.15, 0.15), 0.24, 0.07, 0.115); else s.paint(WOOD, L.planks).box(0, 0, 0, 0.12, 0.05, d.in(0.7, 1.4));
    s.pop();
  }
  s.paint(RUST, L.rusty); for (let i = 0; i < 4; i++) { const x = a.x + d.in(-0.5, 0.5) * w, z = a.z + d.in(-0.4, 0.4) * w, t = d.f() * 6, q: P3 = [x + Math.sin(t) * 0.12, a.y + top + d.in(0.05, 0.25), z + Math.cos(t) * 0.12]; s.rod([x, a.y + top * 0.5, z], q, 0.011, 4).rod(q, [q[0] + Math.sin(t) * 0.25, q[1] + d.in(-0.1, 0.12), q[2] + Math.cos(t) * 0.25], 0.011, 4); }
  scree(p.small, a.x, a.y, a.z, w * 1.35, Math.round(10 * w), c, d, L.debris, 0.22);
  s.pop(); s.push(a.x, a.y, a.z);
};

const tent: Draw = (p, a, _, d) => {
  const s = p.main, Z = a.d / 2, c = d.pick(ARMY), q = p.small;
  // The two sheets of the rules, 2.7 m up over 2.6 m out, with a little sag between the ropes.
  s.paint(c, L.cloth, { ...leaf, under: L.stained, blend: 0.35 }).cloth(14, 8, (u, v) => { const x = (u * 2 - 1) * 2.68, k = 1 - Math.abs(x) / 2.68; return [x, 0.02 + k * 2.7 - Math.sin(k * Math.PI) * 0.05 - Math.sin(v * Math.PI * 3) ** 2 * 0.05 * k, (v * 2 - 1) * Z]; }, 7.5, a.d, (_u, v) => (Math.abs(v - 0.5) > 0.4 ? 0.16 : 0.03));
  s.paint(WOOD, L.planks); for (const z of [-Z + 0.05, Z - 0.05]) s.rod([0, 0, z], [0, 2.78, z], 0.035, 6); s.rod([0, 2.66, -Z], [0, 2.66, Z], 0.03, 6);
  q.paint([0.6, 0.55, 0.42], L.cloth); for (const e of [-1, 1]) for (const z of [-Z, 0, Z]) { q.rod([e * 2.1, 0.55, z], [e * 3.3, 0.02, z * 1.06], 0.009, 3); q.rod([e * 3.3, -0.02, z * 1.06], [e * 3.36, 0.14, z * 1.06], 0.016, 4); }
  s.paint(d.pick(ARMY), L.cloth, { under: L.dirt, blend: 0.3 }).lump(1.1, 0, 0, 0.8, 0.38, 2, 0.3, 0.09, () => 0); s.paint([0.6, 0.57, 0.48], L.cloth).lump(1.1, 0.32, -0.75, 0.5, 0.16, 0.34, 0.14, 0.07, () => 0);
  q.paint([0.45, 0.3, 0.22], L.cloth).box(-0.7, 0.002, 0, 1.4, 0.015, 2.4); barrel(q, -1.5, 0, 0.7, d.pick(DRUM), d, 0.42, 0.16);
  const e = at(a, 0, 2.2, 0); shine(q, WARM).lathe(0, 2.05, 0, [[0.03, 0], [0.07, 0.05], [0.07, 0.16], [0.02, 0.22]], 8); q.paint(DARK, L.cloth).rod([0, 2.27, 0], [0, 2.62, 0], 0.007, 3);
  p.lamps.push({ x: e[0], y: e[1] - 0.3, z: e[2], r: 6.5, power: 0.95 }); p.sparks.push({ x: e[0], y: e[1] - 0.05, z: e[2], size: 0.8, kind: 'halo', c: WARM });
};

const boom: Draw = (p, a, _, d) => {
  const s = p.main, e = a.n; void d;
  s.paint([0.5, 0.5, 0.46], L.concrete, { ...gloss, under: L.rusty, blend: 0.4 }).box(0, 0, 0, 0.34, 1.12, 0.34);
  for (let i = 0; i < 8; i++) s.paint(i & 1 ? [0.74, 0.71, 0.64] : [0.55, 0.17, 0.12], L.paint, { ...gloss, under: L.rusty, blend: 0.3 }).box(e * (0.4 + i * 0.4), 0.96, 0, 0.4, 0.12, 0.09);
  s.paint(DARK, L.concrete).box(-e * 0.36, 0.86, 0, 0.36, 0.32, 0.26);
  const q = at(a, 0, 1.25, 0); shine(s, [1, 0.45, 0.12]).cyl(0, 1.12, 0, 0.07, 0.13, 8); p.sparks.push({ x: q[0], y: q[1], z: q[2], size: 0.9, kind: 'halo', c: [1, 0.45, 0.12] });
};
const boxcar: Draw = (p, a, parts, d) => {
  const s = p.main, c: RGB = d.pick([[0.42, 0.24, 0.18], [0.36, 0.36, 0.3], [0.45, 0.38, 0.27]] as RGB[]), open = a.n > 0; void parts;
  const wall = () => s.paint(c, L.planks, { under: L.rusty, blend: 0.2 }), iron = () => s.paint(dim(c, 0.65), L.rusty, { kind: Kind.plain });
  for (const e of [-1, 1]) {
    if (open) for (const f of [-1, 1]) wall().box(e * 1.38, 1.1, f * 3.75, 0.14, 2.5, 4.5); else wall().box(e * 1.38, 1.1, 0, 0.14, 2.5, 12);
    wall().box(0, 1.1, e * 5.93, 2.62, 2.5, 0.14);
    iron(); for (const z of [-5.9, -4.6, -3.2, -1.62, 1.62, 3.2, 4.6, 5.9]) s.box(e * 1.47, 1.1, z, 0.06, 2.5, 0.1); s.box(e * 1.47, 3.5, 0, 0.07, 0.1, 12); s.box(e * 1.47, 1.08, 0, 0.07, 0.12, 12);
    // Sliding door: open ones stand slid to the side.
    s.paint(dim(c, 0.86), L.planks, { under: L.rusty, blend: 0.3 }).box(e * 1.52, 1.16, open ? 3.05 : 0, 0.05, 2.34, 2.9); iron().rod([e * 1.56, 3.54, -1.6], [e * 1.56, 3.54, 4.6], 0.025, 5);
    for (const z of [-4, 4]) { for (const w of [-0.75, 0.75]) s.paint(STEEL, L.rusty).push(e * 0.72, 0.45, z + w, 0, 0, -e * Math.PI / 2).lathe(0, 0, 0, [[0, -0.05], [0.45, -0.05], [0.45, 0.03], [0.4, 0.05], [0.4, 0.05], [0.14, 0.02], [0.12, 0.12], [0, 0.12]], 16).pop(); iron().box(e * 0.95, 0.3, z, 0.12, 0.36, 2.1); }
    for (const x of [-0.85, 0.85]) iron().push(x, 0.98, e * 6, 0, e * Math.PI / 2).cyl(0, 0, 0, 0.07, 0.42, 8).lathe(0, 0.42, 0, [[0.2, 0], [0.2, 0.05], [0, 0.07]], 12).pop();
  }
  iron().box(0, 0.85, 0, 2.9, 0.25, 12); for (const z of [-4, 4]) iron().box(0, 0.2, z, 1.3, 0.65, 2.1); iron().box(0, 0.55, 0, 0.5, 0.3, 4);
  s.paint(mix(c, STEEL, 0.6), L.sheet, { ...gloss, under: L.rusty, blend: 0.5 }); const r = 3.6; s.push(0, 0, 0, 0).press([[-6.03, r], [6.03, r], [6.03, r + 0.07], [-6.03, r + 0.07]], 3); s.pop(); s.press([[-6, r + 0.07], [6, r + 0.07], [6, r + 0.2], [-6, r + 0.2]], 1.9);
};
const track: Draw = (p, _a, _b, d) => {
  const s = p.main;
  s.paint([0.42, 0.38, 0.33], L.debris, { kind: Kind.wall, under: L.dirt, blend: 0.35 }).press([[-20, -0.02], [20, -0.02], [20, 0.045], [-20, 0.045]], 3.3, false, (y) => (y > 0 ? 0.35 : 0));
  for (let z = -19.7; z < 20; z += 0.66) s.paint(dim([0.33, 0.27, 0.21], d.in(0.8, 1.15)), L.planks).push(0, 0, z, d.in(-0.03, 0.03)).box(0, 0.0, 0, 2.5, 0.09, 0.24, 8).pop();
  for (const e of [-0.72, 0.72]) { s.paint([0.4, 0.33, 0.27], L.rusty, { kind: Kind.gloss }).box(e, 0.09, 0, 0.13, 0.025, 40, 8); s.box(e, 0.1, 0, 0.03, 0.08, 40, 8); s.paint([0.58, 0.56, 0.53], L.concrete, gloss).box(e, 0.17, 0, 0.075, 0.035, 40, 8); }
};
const cistern: Draw = (p, _a, _b, d) => {
  const s = p.main, c = d.pick([[0.14, 0.15, 0.16], [0.24, 0.34, 0.42], [0.66, 0.64, 0.58]] as RGB[]);
  s.paint(c, L.concrete, { ...gloss, under: L.dirt, blend: 0.25 }).lathe(0, 0, 0, [[0.58, 0], [0.58, 0.28], [0.56, 0.31], [0.58, 0.34], [0.58, 0.6], [0.56, 0.63], [0.58, 0.66], [0.58, 0.9], [0.42, 1.05], [0.2, 1.08], [0.2, 1.08], [0.2, 1.15], [0, 1.16]], 18); s.paint(STEEL, L.rusty).rod([0.56, 0.1, 0], [0.75, 0.1, 0], 0.025, 5).rod([0.75, 0.1, 0], [0.75, 0.0, 0], 0.025, 5);
};
const table: Draw = (p, a, _, d) => {
  const s = p.main, q = p.small, c = mix(WOOD, [0.34, 0.42, 0.4], d.chance(0.35) ? 0.8 : 0);
  // A chest with doors: it stops a bullet and looks it.
  s.ou = d.in(0, 9); s.paint(c, L.planks).box(0, 0.06, 0, a.w - 0.04, a.h - 0.1, a.d - 0.04); s.paint(dim(c, 0.8), L.planks).box(0, a.h - 0.05, 0, a.w + 0.04, 0.05, a.d + 0.04).box(0, 0, 0, a.w - 0.1, 0.06, a.d - 0.1);
  for (const e of [-1, 1]) { s.paint(dim(c, 1.12), L.planks).box(e * (a.w / 2 - 0.015), 0.12, -a.d / 4, 0.03, a.h - 0.24, a.d / 2 - 0.08).box(e * (a.w / 2 - 0.015), 0.12, a.d / 4, 0.03, a.h - 0.24, a.d / 2 - 0.08); s.paint(DARK, L.concrete, gloss).box(e * a.w / 2, 0.42, -0.06, 0.03, 0.1, 0.02).box(e * a.w / 2, 0.42, 0.06, 0.03, 0.1, 0.02); }
  setting(q, 0, a.h, 0, d);
};
/** Tea things, a radio, a game somebody left. */
export function setting(q: Shape, x: number, y: number, z: number, d: Dice): void {
  q.push(x, y, z);
  q.paint([0.6, 0.58, 0.52], L.concrete, gloss).lathe(-0.1, 0, 0.1, [[0.17, 0], [0.19, 0.015], [0.19, 0.02], [0, 0.012]], 14).lathe(-0.1, 0.012, 0.1, [[0.05, 0], [0.085, 0.05], [0.075, 0.1], [0.03, 0.13], [0.012, 0.16], [0, 0.17]], 10).rod([-0.03, 0.06, 0.1], [0.05, 0.12, 0.1], 0.012, 5);
  for (let i = 0; i < 3; i++) q.paint([0.45, 0.24, 0.1], L.concrete, gloss).cyl(0.1 + d.in(-0.05, 0.05), 0, 0.28 - i * 0.12, 0.028, 0.07, 8);
  if (d.chance(0.6)) { q.paint([0.28, 0.27, 0.24], L.concrete, gloss).box(0.05, 0, -0.5, 0.12, 0.2, 0.34); q.paint([0.62, 0.55, 0.38], L.cloth).box(-0.02, 0.04, -0.57, 0.03, 0.12, 0.15); q.paint(STEEL, L.concrete, gloss).rod([0.05, 0.2, -0.36], [0.12, 0.62, -0.28], 0.004, 3); }
  if (d.chance(0.35)) board(q, 0.02, 0, 0.62);
  q.pop();
}
/** A chess board with bottle caps for men. */
export function board(q: Shape, x: number, y: number, z: number): void {
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) q.paint((i + j) & 1 ? [0.66, 0.56, 0.4] : [0.27, 0.19, 0.13], L.concrete).box(x + (i - 3.5) * 0.045, y, z + (j - 3.5) * 0.045, 0.045, 0.012, 0.045, 8);
  [[0, 1, 0], [1, 1, 0], [3, 2, 0], [5, 0, 0], [6, 1, 0], [2, 5, 1], [4, 4, 1], [5, 6, 1], [7, 7, 1], [1, 6, 1], [3, 7, 1]].forEach(([i, j, k]) => q.paint(k ? [0.6, 0.16, 0.12] : [0.68, 0.66, 0.58], L.concrete, gloss).lathe(x + (i - 3.5) * 0.045, y + 0.012, z + (j - 3.5) * 0.045, [[0.016, 0], [0.013, 0.009], [0, 0.01]], 8));
}
const stall: Draw = (p, a, parts, d) => {
  const s = p.main, q = p.small, e = a.n, c = d.pick([[0.58, 0.28, 0.18], [0.3, 0.42, 0.44], [0.66, 0.56, 0.36], [0.4, 0.44, 0.28]] as RGB[]); void parts;
  boards(s, 0, 0, 0, 1, 0.95, 2.6, WOOD, d); s.paint(WOOD, L.planks); for (const z of [-1.4, 1.4]) s.rod([e * 0.7, 0, z], [e * 0.7, 2.34, z], 0.05, 6);
  // Striped awning, dipping between its poles, with a hem that moves.
  const X = (u: number) => -e * 0.1 + (u * 2 - 1) * 1.05;
  for (let i = 0; i < 8; i++) { s.paint(i & 1 ? [0.74, 0.69, 0.58] : c, L.cloth, { ...leaf, under: L.stained, blend: 0.2 }).cloth(5, 1, (u, v) => [X(u), 2.36 - Math.sin(u * Math.PI) * 0.06, -1.6 + (i + v) * 0.4], 2.1, 0.4, (u) => 0.1 + 0.1 * Math.sin(u * 3.1)); s.cloth(1, 2, (u, v) => [-e * 0.1 + e * 1.05, 2.35 - v * (0.24 + 0.05 * Math.sin(u * Math.PI)), -1.6 + (i + u) * 0.4], 0.4, 0.3, (_u, v) => v * 0.7); }
  const FRUIT: RGB[] = [[0.72, 0.42, 0.12], [0.55, 0.16, 0.1], [0.46, 0.5, 0.18], [0.7, 0.58, 0.24], [0.4, 0.24, 0.16]];
  for (let i = 0; i < 4; i++) { const z = -0.95 + i * 0.63, f = d.pick(FRUIT); q.paint([0.55, 0.42, 0.27], L.cloth).lathe(0, 0.95, z, [[0.2, 0], [0.27, 0.13], [0.285, 0.13], [0.24, 0.05]], 10); q.paint(dim(f, 0.8), L.concrete); for (let k = 0; k < 11; k++) { const t = k * 2.4, r = 0.055 * Math.sqrt(k); q.paint(dim(f, d.in(0.8, 1.15)), L.concrete, gloss).lump(Math.sin(t) * r, 1.02 + 0.09 * (1 - r / 0.2), z + Math.cos(t) * r, 0.1, 0.095, 0.1, 0.07, 0.045, () => 0); } }
  for (let i = 0; i < 2; i++) q.paint([0.62, 0.54, 0.4], L.cloth).lump(-e * 0.05 + i * 0.05, 0, (i ? 1.62 : -1.68), 0.46, 0.42, 0.42, 0.16, 0.15, () => 0.01);
  const o = at(a, 0, 2.05, 0); shine(q, WARM).lathe(0, 2.0, 0, [[0.02, 0], [0.05, 0.04], [0.045, 0.09], [0.02, 0.12]], 8); q.paint(DARK, L.cloth).rod([0, 2.1, 0], [0, 2.32, 0], 0.006, 3);
  if (d.chance(0.6)) { p.lamps.push({ x: o[0], y: o[1], z: o[2], r: 5.5, power: 0.9 }); p.sparks.push({ x: o[0], y: o[1], z: o[2], size: 0.8, kind: 'halo', c: WARM }); }
};
const shade: Draw = (p, a, _, d) => {
  const s = p.main, c = d.pick([[0.64, 0.55, 0.4], [0.52, 0.3, 0.2], [0.36, 0.42, 0.4], [0.68, 0.62, 0.5]] as RGB[]);
  s.paint(c, L.cloth, { ...leaf, under: L.stained, blend: 0.3 }).cloth(16, 4, (u, v) => [(u - 0.5) * a.w, 0.1 - Math.sin(u * Math.PI) * 0.34 - Math.sin(v * Math.PI) * 0.1 + Math.sin(u * 19) * 0.02, (v - 0.5) * a.d * (0.94 + 0.06 * Math.cos(u * 12))], a.w, a.d, (u) => Math.sin(u * Math.PI) * 0.9);
  s.paint([0.4, 0.34, 0.26], L.cloth); for (const e of [-1, 1]) s.cable([-8, 0.12, e * a.d * 0.48], [8, 0.12, e * a.d * 0.48], 0.32, 0.01, 10);
};
const locker: Draw = (p, a, _, d) => {
  const s = p.main, c: RGB = [0.33, 0.4, 0.33]; void d;
  s.paint(c, L.concrete, { ...gloss, under: L.rusty, blend: 0.28 }).box(0, 0.06, 0, 1.68, 1.84, 0.56).box(0, 0, 0, 1.6, 0.06, 0.5); s.paint(DARK, L.concrete).box(0, 0.12, 0.28, 0.02, 1.7, 0.012);
  for (const e of [-1, 1]) { s.paint(dim(c, 1.15), L.concrete, { ...gloss, under: L.rusty, blend: 0.2 }).box(e * 0.41, 0.14, 0.285, 0.74, 1.68, 0.02); s.paint(DARK, L.concrete); for (let i = 0; i < 4; i++) s.box(e * 0.41, 1.5 + i * 0.06, 0.298, 0.44, 0.022, 0.01); s.paint(STEEL, L.concrete, gloss).box(e * 0.12, 0.9, 0.31, 0.03, 0.18, 0.04); s.paint([0.74, 0.7, 0.58], L.paint).box(e * 0.41, 0.32, 0.3, 0.66, 0.1, 0.006); }
  boards(p.small, -0.35, 1.9, 0, 0.6, 0.26, 0.4, WOOD, d); shine(s, [0.4, 1, 0.55]).box(0.6, 1.92, 0.1, 0.12, 0.08, 0.12); const q = at(a, 0.6, 2.0, 0.15); p.sparks.push({ x: q[0], y: q[1], z: q[2], size: 0.7, kind: 'halo', c: [0.35, 1, 0.5] }); p.lamps.push({ x: q[0], y: q[1] - 0.1, z: q[2], r: 3.5, power: 0.35, cool: true });
};

/** Kinds whose boxes are replaced by a drawing. */
export const THINGS: Record<string, Draw> = { car, truck, apc, container, jersey, bags, crate, goods, tank, palm, tree, lamp, pole, boulder, rubble, tent, boom, boxcar, track, cistern, table, stall, shade, locker };
export function drawThing(p: Place, a: Art, parts: Tagged[]): boolean {
  const f = THINGS[a.kind]; if (!f) return false;
  const d = new Dice(seedOf(a.x, a.z, a.kind.length + Math.round(a.y)));
  for (const s of [p.main, p.small]) s.push(a.x, a.y, a.z, a.q * Math.PI / 2, 0, 0, a.flip);
  f(p, a, parts, d);
  for (const s of [p.main, p.small]) s.pop();
  return true;
}
