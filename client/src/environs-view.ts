// How the stretches of `shared/gen/environs.ts` look: the colour and cover of their ground, their trees and rock, what grows between, and their air.
// Trees, rock and water become part of the tile they stand on, so they cost no draw; only what grows by the thousand is drawn as copies.
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Tagged } from '@shared/gen/kit';
import type { Highway } from '@shared/gen/highway';
import { FALL, RISE, strength, type EnvKind, type Stretch } from '@shared/gen/environs';
import { ramp } from '@shared/gen/hills';
import { Kind, L } from './scenery-material';
import { bush, tuft } from './scenery-land';
import { Dice, dim, mix, Shape, type P3, type RGB } from './scenery-shape';
import { crumple, scree, THINGS, type Place } from './scenery-things';
import { local, type Stage } from './stage';

interface Look {
  soil: RGB; cover: number;
  /** Multipliers for haze and sky above, added haze, share of sun, clouds and wind. */
  haze: RGB; zenith: RGB; fog?: number; sun?: number; clouds?: number; wind?: number;
  water?: RGB;
  /** Trees too far off to touch: which, from how far to how far, metres between, share. */
  woods?: { kind: Far; a: number; b: number; step: number; share: number; tall: readonly [number, number]; side?: 1 | -1 };
}
type Far = 'pine' | 'snag' | 'snow-pine' | 'burnt-palm' | 'birch';
export const LOOKS: Record<EnvKind, Look> = {
  canyon: { soil: [0.8, 0.4, 0.23], cover: Kind.strata, haze: [1.08, 0.88, 0.74], zenith: [1, 1, 1.02], sun: 1.05, clouds: -0.3 },
  dunes: { soil: [0.9, 0.68, 0.42], cover: Kind.dunes, haze: [1.08, 0.98, 0.82], zenith: [1.05, 1.02, 0.98], fog: 0.0009, sun: 1.12, clouds: -0.5, wind: 0.8 },
  'dry-river': { soil: [0.72, 0.6, 0.45], cover: Kind.strata, haze: [1.03, 0.99, 0.92], zenith: [1, 1, 1] },
  'salt-pans': { soil: [0.94, 0.93, 0.9], cover: Kind.salt, haze: [1.12, 1.16, 1.24], zenith: [1.05, 1.1, 1.12], sun: 1.15, clouds: -0.5 },
  arches: { soil: [0.84, 0.47, 0.27], cover: Kind.strata, haze: [1.08, 0.92, 0.8], zenith: [0.95, 1, 1.08], sun: 1.1, clouds: -0.1 },
  'burnt-palms': { soil: [0.5, 0.38, 0.27], cover: Kind.ash, haze: [1.02, 0.82, 0.66], zenith: [1.05, 0.92, 0.8], fog: 0.0022, sun: 1 },
  terraces: { soil: [0.52, 0.45, 0.24], cover: Kind.strata, haze: [1, 1.01, 0.94], zenith: [1, 1.04, 1.04], sun: 1.05 },
  'pine-corridor': { soil: [0.24, 0.25, 0.14], cover: Kind.needles, haze: [0.62, 0.76, 0.74], zenith: [0.8, 0.95, 1], fog: 0.0032, sun: 0.7, clouds: 0.4, woods: { kind: 'pine', a: 60, b: 150, step: 8, share: 0.75, tall: [13, 22] } },
  'birch-bog': { soil: [0.36, 0.34, 0.17], cover: Kind.wet, haze: [0.86, 0.93, 0.84], zenith: [0.92, 0.95, 0.9], fog: 0.0034, sun: 0.7, clouds: 0.4, water: [0.13, 0.12, 0.075], woods: { kind: 'birch', a: 60, b: 150, step: 11, share: 0.55, tall: [8, 13] } },
  sunflowers: { soil: [0.42, 0.36, 0.17], cover: Kind.crops, haze: [1.06, 1.02, 0.84], zenith: [1, 1.06, 1.1], sun: 1.15, clouds: 0.1 },
  'snow-pass': { soil: [0.5, 0.51, 0.54], cover: Kind.snow, haze: [0.96, 1.1, 1.32], zenith: [0.95, 1.05, 1.15], fog: 0.0012, sun: 0.95, clouds: 0.3, woods: { kind: 'snow-pine', a: 66, b: 150, step: 11, share: 0.42, tall: [8, 16] } },
  'quarry-edge': { soil: [0.74, 0.68, 0.57], cover: Kind.strata, haze: [1, 0.99, 0.96], zenith: [0.95, 0.97, 1] },
  causeway: { soil: [0.31, 0.3, 0.21], cover: Kind.wet, haze: [0.9, 0.99, 1.08], zenith: [0.92, 1, 1.04], fog: 0.0008, sun: 0.85, clouds: 0.4, water: [0.17, 0.165, 0.13] },
  'burnt-forest': { soil: [0.25, 0.22, 0.19], cover: Kind.ash, haze: [0.84, 0.77, 0.72], zenith: [0.85, 0.82, 0.8], fog: 0.003, sun: 0.7, clouds: 0.3, woods: { kind: 'snag', a: 60, b: 150, step: 9, share: 0.6, tall: [7, 15] } },
  'pylon-line': { soil: [0.44, 0.43, 0.22], cover: Kind.needles, haze: [0.92, 0.95, 0.95], zenith: [0.92, 0.96, 1], sun: 0.95, clouds: 0.3, woods: { kind: 'pine', a: 78, b: 150, step: 8, share: 0.75, tall: [11, 19] } },
  orchard: { soil: [0.36, 0.4, 0.18], cover: Kind.needles, haze: [1, 0.99, 0.9], zenith: [1, 1.02, 1.04], sun: 1 },
  'lake-shore': { soil: [0.36, 0.36, 0.24], cover: Kind.wet, haze: [0.88, 1.02, 1.14], zenith: [0.9, 1.02, 1.1], sun: 1.05, water: [0.07, 0.11, 0.12], woods: { kind: 'pine', a: 60, b: 150, step: 8, share: 0.7, tall: [12, 20], side: -1 } },
};
export const coverOf = (e: Stretch | undefined): number => (e ? LOOKS[e.kind].cover : Kind.land);

const c4: [number, number, number, number] = [0, 0, 0, 0];
const TAR: readonly RGB[] = [[0.5, 0.44, 0.37], [0.37, 0.355, 0.33]];
const FIELDS: readonly RGB[] = [[0.36, 0.43, 0.17], [0.7, 0.56, 0.27], [0.46, 0.31, 0.2], [0.56, 0.52, 0.25]];
/** The colour of the earth at a point and how strong its cover is there; `t` metres from the middle of the road, `h` its height over it, `was` the region's own. */
export function groundOf(e: Stretch, k: number, t: number, sd: number, h: number, road: number, was: RGB): readonly [number, number, number, number] {
  const look = LOOKS[e.kind]; let c = look.soil, a = k;
  switch (e.kind) {
    case 'terraces': { const lvl = Math.round((h - road + 0.2) / (sd === e.side ? RISE : FALL)); const rim = sd === e.side ? 97 : 49; if (t > 13) c = mix(FIELDS[(((lvl * 5 + (sd > 0 ? 1 : 0)) % 4) + 4) % 4], c, ramp(t, rim, rim + 12)); a = k * 0.4; break; }
    case 'sunflowers': a = k * ramp(t, 11, 13.5); if (t > 12) c = mix(c, [0.58, 0.5, 0.12], ramp(t, 50, 110) * 0.8); break;
    case 'dry-river': { const deep = Math.max(0, Math.min(1, (road - 1 - h) / 2.4)); c = mix([0.66, 0.46, 0.31], [0.88, 0.79, 0.64], ramp(deep, 0.45, 0.95)); a = k * 0.6; break; }
    case 'birch-bog': case 'causeway': case 'lake-shore': { const over = h - e.water; a = k * (1 - Math.max(0, Math.min(1, over / 1))); if (over > 0.9 && t > 12) c = mix(c, [0.3, 0.36, 0.14], Math.min(1, (over - 0.9) / 1.5)); break; }
    case 'pylon-line': a = k * (0.15 + 0.85 * ramp(t, 40, 54)); break;
    case 'orchard': a = k * 0.35; break;
    case 'quarry-edge': a = k * 0.8; if (sd !== e.side) c = mix(c, was, 0.5); break;
    default: break;
  }
  // The tarmac turns to plain grey, or to blown sand: a green road looks like a mistake.
  const q = ramp(t, 4.5, 11), tar = e.kind === 'dunes' ? c : e.def.track === 'desert' ? TAR[0] : TAR[1];
  for (let i = 0; i < 3; i++) c4[i] = was[i] + ((tar[i] + (c[i] - tar[i]) * q) - was[i]) * k * (0.75 + 0.25 * q);
  c4[3] = Math.max(0, Math.min(1, a));
  return c4;
}

// ---- trees
const BARK: RGB = [0.33, 0.25, 0.19], CHAR: RGB = [0.075, 0.068, 0.064], leaf = { kind: Kind.leaf };
const plain = { kind: Kind.plain };
/** One storey of a conifer: a ragged skirt round the trunk. */
function skirt(s: Shape, y: number, r: number, drop: number, c: RGB, d: Dice, n: number, tip: RGB = c): void {
  const o = d.f() * 6.28; s.paint(dim(c, 0.5), L.cloth, { ...leaf, a: 0.02 }); const top = s.v(0, y, 0, 0, 1, 0, 0, 0), ring: number[] = [];
  for (let i = 0; i < n * 2; i++) { const a = o + (i / (n * 2)) * 6.283, out = i & 1 ? 0.62 : d.in(0.85, 1.12), x = Math.sin(a), z = Math.cos(a); s.paint(dim(i & 1 ? c : tip, i & 1 ? 0.62 : d.in(0.85, 1.2)), L.cloth, { ...leaf, a: 0.1 }); ring.push(s.v(x * r * out, y - drop * (i & 1 ? 0.55 : d.in(0.85, 1.1)), z * r * out, x * 0.75, 0.6, z * 0.75, out, a)); }
  for (let i = 0; i < ring.length; i++) s.tri(top, ring[i], ring[(i + 1) % ring.length], true);
}
function pine(s: Shape, h: number, d: Dice, far: boolean, snow = false): void {
  const c = mix([0.13, 0.21, 0.11], [0.2, 0.26, 0.12], d.f()), tip: RGB = snow ? [0.82, 0.87, 0.94] : dim(c, 1.35), w = h * d.in(0.15, 0.2);
  if (far) { for (const [y, r] of [[1, 0.55], [0.78, 0.85], [0.52, 1]]) skirt(s, h * y, w * r, h * 0.36, c, d, 3, tip); s.paint(BARK, L.planks, plain).rod([0, 0, 0], [0, h * 0.3, 0], 0.17, 3); return; }
  s.paint(dim(BARK, d.in(0.8, 1.1)), L.planks, { ...plain, under: L.dirt, blend: 0.2 }).lathe(0, 0, 0, [[0.013 * h + 0.1, 0], [0.011 * h + 0.03, h * 0.12], [0.03, h * 0.9]], 6);
  const n = Math.round(h / 1.9) + 1, low = snow ? 0.12 : d.in(0.2, 0.34);
  for (let i = 0; i < n; i++) { const t = i / (n - 1), y = h * (low + 0.12 + (0.88 - low) * t); skirt(s, y, w * (1.05 - 0.86 * t), h * (0.17 - 0.06 * t), c, d, 6, tip); }
  // Dead twigs under the green.
  s.paint(dim(BARK, 0.8), L.planks, plain); for (let i = 0; i < 4; i++) { const a = d.f() * 6.28, y = h * d.in(0.08, low + 0.05); s.rod([0, y, 0], [Math.sin(a) * 1.1, y - 0.15, Math.cos(a) * 1.1], 0.018, 3); }
}
function snag(s: Shape, h: number, d: Dice, far: boolean): void {
  const lean = d.in(-0.05, 0.05), c = dim(CHAR, d.in(0.8, 1.5)); s.push(0, 0, 0, 0, lean, d.in(-0.05, 0.05)); s.paint(c, L.planks, { ...plain, under: L.dirt, blend: 0.15 });
  if (far) { s.rod([0, 0, 0], [0, h, 0], 0.13, 3); s.rod([0, h * 0.5, 0], [0.9, h * 0.62, 0.3], 0.05, 3); s.pop(); return; }
  s.lathe(0, 0, 0, [[0.27, 0], [0.18, 0.5], [0.13, h * 0.6], [0.05, h], [0, h + 0.25]], 6);
  for (let i = d.int(5, 11); i > 0; i--) { const a = d.f() * 6.28, y = h * d.in(0.25, 0.95), l = (1.15 - y / h) * d.in(0.7, 2.1); s.rod([0, y, 0], [Math.sin(a) * l, y + d.in(-0.35, 0.3), Math.cos(a) * l], 0.032, 3); }
  s.pop();
}
/** A cloud of leaves round a middle, lit as one body. */
function crown(s: Shape, x: number, y: number, z: number, r: number, tall: number, n: number, c: RGB, d: Dice, size: number): void {
  for (let i = 0; i < n; i++) {
    const a = d.f() * 6.28, v = d.in(-1, 1), q = Math.sqrt(1 - v * v), k = Math.cbrt(d.in(0.25, 1)), nx = Math.sin(a) * q, nz = Math.cos(a) * q, px = x + nx * r * k, py = y + v * tall * k, pz = z + nz * r * k, w = size * d.in(0.7, 1.3), b = d.f() * 6.28, ux = Math.cos(b) * w, uz = Math.sin(b) * w, up = d.in(-0.5, 0.9) * w;
    s.paint(dim(c, d.in(0.72, 1.25) * (0.78 + 0.22 * v)), L.cloth, { ...leaf, a: 0.45 });
    s.quadI(s.v(px - ux, py, pz - uz, nx, v * 0.5 + 0.5, nz, 0, 0), s.v(px - uz * 0.7, py - up * 0.6, pz + ux * 0.7, nx, v * 0.5 + 0.5, nz, 0.3, 0), s.v(px + ux, py + up, pz + uz, nx, v * 0.5 + 0.5, nz, 0.3, 0.3), s.v(px + uz * 0.7, py + up * 0.5, pz - ux * 0.7, nx, v * 0.5 + 0.5, nz, 0, 0.3), true);
  }
}
function birch(s: Shape, h: number, d: Dice, far: boolean): void {
  const c = mix([0.78, 0.5, 0.07], [0.5, 0.44, 0.1], d.f()), white: RGB = [0.82, 0.8, 0.75], top: P3 = [d.in(-0.6, 0.6), h, d.in(-0.6, 0.6)], at = (t: number): P3 => [top[0] * t * t, h * t, top[2] * t * t];
  if (far) { s.paint(white, L.plaster, plain).rod([0, 0, 0], at(0.9), 0.09, 3); crown(s, top[0] * 0.6, h * 0.72, top[2] * 0.6, h * 0.14, h * 0.27, 10, dim(c, 0.85), d, 1); return; }
  const n = 9; for (let i = 0; i < n; i++) { const dark = i === 0 || d.chance(0.35), a = at(i / n), b = at((i + 1) / n), m: P3 = mix(a, b, 0.16); if (dark) { s.paint([0.13, 0.12, 0.11], L.planks, plain).rod(a, m, 0.118 - i * 0.009, 6); } s.paint(dim(white, d.in(0.9, 1.05)), L.plaster, { ...plain, under: L.dirt, blend: i ? 0.12 : 0.5 }).rod(dark ? m : a, b, 0.115 - i * 0.009, 6); }
  for (let i = 0; i < 7; i++) { const t = d.in(0.4, 0.92), a = d.f() * 6.28, o = at(t), l = (1.2 - t) * h * 0.24, e: P3 = [o[0] + Math.sin(a) * l, o[1] + l * 0.9, o[2] + Math.cos(a) * l]; s.paint([0.3, 0.26, 0.22], L.planks, plain).rod(o, e, 0.022, 3); crown(s, e[0], e[1], e[2], l * 0.6 + 0.35, l * 0.6 + 0.4, 15, c, d, 0.25); }
}
function burntPalm(s: Shape, h: number, d: Dice, far: boolean): void {
  const lx = d.in(-1.3, 1.3), lz = d.in(-1.3, 1.3), at = (t: number): P3 => [lx * t * t, h * t, lz * t * t], c = dim(CHAR, d.in(0.9, 1.7));
  s.paint(c, L.planks, { ...plain, under: L.dirt, blend: 0.1 }); const n = far ? 2 : 7; for (let i = 0; i < n; i++) s.rod(at(i / n), at((i + 1.04) / n), 0.2 - 0.07 * (i / n), far ? 3 : 7);
  if (d.chance(0.25)) return;
  const q = at(1), tone: RGB = d.chance(0.5) ? [0.14, 0.1, 0.075] : [0.27, 0.17, 0.095];
  for (let i = 0, m = far ? 4 : d.int(6, 10); i < m; i++) {
    const a = i * 2.4 + d.f(), len = d.in(1.3, 2.5), up = d.in(-0.1, 0.55), x = Math.sin(a), z = Math.cos(a), P = (t: number): P3 => [q[0] + x * len * t * (1 - t * 0.25), q[1] + up * len * t - len * 1.05 * t * t, q[2] + z * len * t * (1 - t * 0.25)];
    s.paint(dim(tone, d.in(0.7, 1.3)), L.cloth, { ...leaf, a: 0.4 }); const N = far ? 2 : 5; let l = s.v(q[0], q[1], q[2], 0, 1, 0, 0, 0), r = l;
    for (let j = 1; j <= N; j++) { const o = P(j / N), w = (j === N ? 0.03 : 0.24) * d.in(0.5, 1.2), a1 = s.v(o[0] + z * w, o[1] - w * 0.8, o[2] - x * w, z * 0.4, 0.8, -x * 0.4, 0, j), b1 = s.v(o[0] - z * w, o[1] - w * 0.8, o[2] + x * w, -z * 0.4, 0.8, x * 0.4, 0.3, j); s.quadI(l, a1, b1, r, true); l = a1; r = b1; }
  }
}
/** Low, forked and crooked, as fruit trees are when nobody cuts them. */
function fruit(s: Shape, h: number, d: Dice, far: boolean, c: RGB, spots: RGB | null): void {
  s.paint([0.27, 0.22, 0.18], L.planks, { ...plain, under: L.dirt, blend: 0.3 }); const f = h * 0.34;
  if (far) { s.rod([0, 0, 0], [0, h * 0.5, 0], 0.16, 3); crown(s, 0, h * 0.68, 0, h * 0.42, h * 0.3, 9, c, d, 0.75); return; }
  s.lathe(0, 0, 0, [[0.24, 0], [0.17, 0.25], [0.15, f]], 7);
  for (let i = 0; i < 4; i++) { const a = i * 1.6 + d.f(), e: P3 = [Math.sin(a) * h * 0.3, h * d.in(0.55, 0.78), Math.cos(a) * h * 0.3], m: P3 = [e[0] * 0.55, f + (e[1] - f) * 0.35, e[2] * 0.55]; s.paint([0.27, 0.22, 0.18], L.planks, plain).rod([0, f - 0.1, 0], m, 0.085, 5).rod(m, e, 0.05, 4); crown(s, e[0] * 1.15, e[1] + 0.25, e[2] * 1.15, h * 0.24, h * 0.18, 15, dim(c, d.in(0.85, 1.15)), d, 0.21); }
  crown(s, 0, h * 0.84, 0, h * 0.24, h * 0.15, 12, c, d, 0.21);
  if (spots) for (let i = 0; i < 12; i++) { const a = d.f() * 6.28, r = h * d.in(0.2, 0.5); s.paint(dim(spots, d.in(0.7, 1.2)), L.plaster, plain).box(Math.sin(a) * r, i < 8 ? h * d.in(0.5, 0.75) : 0.01, Math.cos(a) * r, 0.09, 0.09, 0.09); }
}
const TREES: Record<string, (s: Shape, h: number, d: Dice, far: boolean) => void> = {
  pine, snag, birch, 'burnt-palm': burntPalm, 'snow-pine': (s, h, d, far) => pine(s, h, d, far, true),
  apple: (s, h, d, far) => fruit(s, h, d, far, mix([0.34, 0.36, 0.13], [0.5, 0.36, 0.12], d.f()), [0.62, 0.12, 0.07]),
  olive: (s, h, d, far) => fruit(s, h, d, far, [0.34, 0.38, 0.26], null),
  poplar: (s, h, d, far) => { s.paint(BARK, L.planks, plain).rod([0, 0, 0], [0, h * 0.8, 0], 0.16, far ? 3 : 6); crown(s, 0, h * 0.58, 0, h * 0.085, h * 0.4, far ? 14 : 80, mix([0.3, 0.36, 0.13], [0.5, 0.45, 0.15], d.f()), d, far ? 0.8 : 0.36); },
};
/** Everything tagged `env:` that is drawn as more than its boxes. */
for (const [kind, draw] of Object.entries(TREES)) THINGS[`env:${kind}`] = (p, a, _, d) => { p.main.push(0, 0, 0, a.n * 0.0063); draw(p.main, a.h, d, !!p.far); p.main.pop(); };
THINGS['env:marker'] = (p, a) => { const s = p.main; for (let i = 0; i < 5; i++) s.paint(i & 1 ? [0.9, 0.9, 0.88] : [0.85, 0.3, 0.07], L.paint, plain).cyl(0, i * a.h / 5, 0, 0.045, a.h / 5, p.far ? 3 : 6, i === 4); };
/** One skin over all blocks of an arch: a tube through their middles, worn and layered. */
THINGS['env:arch'] = (p, a, parts, d) => {
  const s = p.main, n = parts.length, SEG = p.far ? 6 : 14, rows: number[][] = [], push = crumple(-99, 1.7), cut = p.far ? 1 : 3; void d;
  s.pop(); s.push(0, 0, 0); s.paint([0.76, 0.42, 0.25], L.rock, { kind: Kind.rock, under: L.cliff, blend: 0.45 });
  for (let i = 0; i <= n * cut; i++) {
    const q = Math.min(n - 1, Math.max(0, i / cut - 0.5)), j = Math.min(n - 2, Math.floor(q)), u = q - j, A = parts[j], B = parts[j + 1], m = (g: (b: Tagged) => number): number => g(A) + (g(B) - g(A)) * u, end = (i === 0 ? -1 : i === n * cut ? 1 : 0) * A.hx;
    const ax = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((o) => m((b) => b.axes[o])), cx = m((b) => b.x) + ax[0] * end, cy = m((b) => b.y) + ax[1] * end, cz = m((b) => b.z) + ax[2] * end, hy = m((b) => b.hy), hz = m((b) => b.hz), ring: number[] = [];
    for (let v = 0; v <= SEG; v++) {
      const t = (v / SEG) * 6.2832, co = Math.cos(t), si = Math.sin(t), f = 1 / Math.max(Math.abs(co), Math.abs(si), 0.001), rr = 1 + (f - 1) * 0.62, y = co * hy * rr, z = si * hz * rr, x0 = cx + ax[3] * y + ax[6] * z, y0 = cy + ax[4] * y + ax[7] * z, z0 = cz + ax[5] * y + ax[8] * z, e = push(x0, y0, z0) * 0.9;
      const nx = ax[3] * co + ax[6] * si, ny = ax[4] * co + ax[7] * si, nz = ax[5] * co + ax[8] * si; ring.push(s.v(x0 + nx * e, y0 + ny * e, z0 + nz * e, nx, ny, nz, Math.abs(nx) > Math.abs(nz) ? z0 : x0, -y0));
    }
    rows.push(ring);
  }
  for (let i = 1; i < rows.length; i++) for (let v = 0; v < SEG; v++) s.quadI(rows[i - 1][v], rows[i - 1][v + 1], rows[i][v + 1], rows[i][v], true);
  if (!p.far) for (const b of [parts[0], parts[n - 1]]) scree(p.small, b.x, b.y - b.hy * 0.2, b.z, a.w * 0.9, 9, [0.7, 0.42, 0.27], new Dice(a.n), L.rock, 0.8);
  s.pop(); s.push(a.x, a.y, a.z);
};

/** The front panes of the streamed houses, where their glass is: x, foot, head, and along the wall. */
const PANES: Record<string, readonly (readonly [number, number, number, number, number])[]> = {
  farmhouse: [[-4.07, 1.06, 2.29, -4.29, -3.31], [-4.07, 1.06, 2.29, -2.09, -1.11], [-4.07, 1.06, 2.29, 3.11, 4.09]], terrace: [[-3.87, 4.11, 5.29, 0.56, 1.44], [-3.87, 4.11, 5.29, 5.56, 6.44], [-3.87, 4.11, 5.29, -6.64, -5.76], [-3.87, 1.21, 2.54, -4.62, -3.39]],
  'brick-shop': [[-4.03, 4.36, 5.74, 2.48, 3.52], [-4.03, 4.36, 5.74, -3.52, -2.48]], 'panel-block': [[-4.93, 3.31, 5.39, -3.79, -2.41], [-4.93, 6.11, 8.19, 2.41, 3.79], [-4.93, 6.96, 8.19, -6.94, -5.66]],
  'mud-house': [[-4.01, 1.16, 2.24, -3.19, -2.21], [-4.01, 1.16, 2.24, 2.41, 3.39]], cafe: [[-3.03, 1.11, 2.24, 3.61, 5.19]], 'shop-row': [[-4.16, 4.66, 5.94, 3.86, 4.94], [-4.16, 4.66, 5.94, -4.94, -3.86]],
};
/** Now and then somebody left a lamp on: one warm pane, dark by day, on the tile's own mesh and without any light of its own. */
export function litPane(s: Shape, kind: string, x: number, y: number, z: number, q: number, seed: number, far: boolean): void {
  const l = PANES[kind], d = new Dice(seed); if (!l || !d.chance(0.16)) return;
  const [px, y0, y1, z0, z1] = d.pick(l), o = px - (far ? 0.14 : 0.012); s.push(x, y, z, (q * Math.PI) / 2);
  s.paint([1, 0.62, 0.27], L.concrete, { kind: Kind.glow, blend: 1 }).face([o, y0, z0], [o, y0, z1], [o, y1, z1], [o, y1, z0]); s.pop();
}

/** The wood behind the trees that can be touched, and the far shore of a lake: simple ones, on the tile's own mesh. */
export function* woods(s: Shape, road: Highway, e: Stretch, index: number, x0: number, chunk: number): Generator<void, void> {
  const w = LOOKS[e.kind].woods, d = new Dice(e.seed ^ Math.imul(index, 6151)), z0 = index * chunk; let made = 0;
  const one = function* (kind: Far, off: number, z: number, h: number): Generator<void, void> {
    const sl = road.slope(z0 + z), x = road.x(z0 + z) + off * Math.sqrt(1 + sl * sl), y = road.height(x, z0 + z);
    if (e.def.wet && y < e.water + 0.1) return;
    s.push(x - x0, y - 0.15, z, d.f() * 6.28); TREES[kind](s, h, d, true); s.pop(); if (++made % 60 === 0) yield;
  };
  if (w) for (const sd of w.side ? [w.side * e.side] : [-1, 1]) for (let off = w.a; off < w.b; off += w.step) for (let z = 0; z < chunk; z += w.step) { const p = d.f(), a = off + d.f() * w.step, b = Math.min(chunk - 0.5, z + d.f() * w.step), h = d.in(w.tall[0], w.tall[1]); if (p < w.share * strength(e, z0 + b)) yield* one(w.kind, sd * a, b, h); }
  if (e.kind === 'lake-shore' || e.kind === 'causeway') for (let z = 0; z < chunk; z += 5) for (const sd of e.kind === 'causeway' ? [-1, 1] : [e.side]) if (d.chance(0.8) && strength(e, z0 + z) > 0.2) yield* one('pine', sd * d.in(318, 362), z, d.in(12, 21));
}

// ---- what grows between: copies of a few clumps
type Clump = 'sun' | 'sunFar' | 'wheat' | 'wheatFar' | 'reeds' | 'fern' | 'stubs' | 'drift' | 'grass';
const MAKE: Record<Clump, (s: Shape, d: Dice) => void> = {
  // Plants in rows a metre apart, six by six metres; the same field from afar is ragged ribbons.
  sun: (s, d) => { for (let r = 0; r < 6; r++) for (let i = 0; i < 8; i++) {
    const x = r - 2.5 + d.in(-0.12, 0.12), z = i * 0.75 - 2.6 + d.in(-0.16, 0.16), h = d.in(1.35, 1.85), dead = d.chance(0.22), g: RGB = dead ? [0.33, 0.25, 0.13] : [0.27, 0.36, 0.11], nod = d.in(0.12, 0.3);
    s.paint(g, L.cloth, { ...leaf, a: 0 }); const a = s.v(x - 0.022, 0, z, 0, 0.7, -0.7, 0, 0), b = s.v(x + 0.022, 0, z, 0, 0.7, -0.7, 0, 0); s.a_(0.5); const t = s.v(x, h, z - nod * 0.4, 0, 0.7, -0.7, 0, 0); s.tri(a, b, t, true);
    for (let k = 0; k < 3; k++) { const q = d.f() * 6.28, y = h * d.in(0.35, 0.8), lx = Math.sin(q) * 0.36, lz = Math.cos(q) * 0.36; s.paint(dim(g, d.in(0.8, 1.35)), L.cloth, { ...leaf, a: 0.5 }); s.quadI(s.v(x, y, z, 0, 1, 0, 0, 0), s.v(x + lx * 0.6 + lz * 0.4, y + 0.06, z + lz * 0.6 - lx * 0.4, 0, 1, 0, 0.1, 0), s.v(x + lx, y - 0.1, z + lz, 0, 1, 0, 0.2, 0), s.v(x + lx * 0.6 - lz * 0.4, y + 0.06, z + lz * 0.6 + lx * 0.4, 0, 1, 0, 0.1, 0.1), true); }
    // The heads all look the same way, towards the driver.
    const R = d.in(0.15, 0.21), hy = h, hz = z - nod * 0.45, N = 7; s.paint(dead ? [0.35, 0.25, 0.12] : [0.96, 0.68, 0.06], L.cloth, { ...leaf, a: 0.5 }); const rim: number[] = []; for (let k = 0; k < N; k++) { const q = (k / N) * 6.283; rim.push(s.v(x + Math.cos(q) * R, hy + Math.sin(q) * R * 0.92, hz + Math.sin(q) * R * 0.3, 0, 0.35, -0.93, 0, 0)); }
    s.paint(dead ? [0.16, 0.11, 0.06] : [0.25, 0.14, 0.05], L.cloth, { ...leaf, a: 0.5 }); const m = s.v(x, hy, hz - 0.03, 0, 0.35, -0.93, 0, 0); for (let k = 0; k < N; k++) s.tri(m, rim[k], rim[(k + 1) % N], true);
  } },
  sunFar: (s, d) => ribbons(s, d, 1.62, [0.24, 0.31, 0.1], [0.86, 0.62, 0.08]),
  wheat: (s, d) => { for (let i = 0; i < 34; i++) tuft(s, d.in(-3, 3), 0, d.in(-3, 3), d.in(0.6, 0.85), mix([0.74, 0.58, 0.26], [0.5, 0.5, 0.2], d.f()), d, 7); },
  wheatFar: (s, d) => ribbons(s, d, 0.72, [0.5, 0.42, 0.18], [0.78, 0.63, 0.3]),
  reeds: (s, d) => { for (let i = 0; i < 46; i++) { const a = d.f() * 6.28, r = 2.1 * Math.sqrt(d.f()), x = Math.sin(a) * r, z = Math.cos(a) * r, h = d.in(1.2, 2.2), q = d.f() * 6.28, wx = Math.cos(q) * 0.025, wz = Math.sin(q) * 0.025, lx = d.in(-0.3, 0.3), lz = d.in(-0.3, 0.3); s.paint(mix([0.42, 0.42, 0.18], [0.66, 0.55, 0.3], d.f()), L.cloth, { ...leaf, a: 0 }); const b0 = s.v(x - wx, -0.7, z - wz, 0, 0.9, 0.2, 0, 0), b1 = s.v(x + wx, -0.7, z + wz, 0, 0.9, 0.2, 0, 0); s.a_(1); s.tri(b0, b1, s.v(x + lx, h, z + lz, 0, 0.9, 0.2, 0, 0), true); if (i % 3 === 0) s.paint([0.3, 0.19, 0.1], L.cloth, { ...leaf, a: 1 }).rod([x + lx * 0.8, h * 0.86, z + lz * 0.8], [x + lx, h, z + lz], 0.035, 4); } },
  fern: (s, d) => { for (let k = 0; k < 5; k++) { const cx = d.in(-2.4, 2.4), cz = d.in(-2.4, 2.4), c = mix([0.24, 0.33, 0.1], [0.42, 0.3, 0.11], d.f() ** 2); for (let i = 0; i < 9; i++) { const a = i * 0.7 + d.f() * 0.4, l = d.in(0.55, 0.95), x = Math.sin(a), z = Math.cos(a), w = 0.13; s.paint(dim(c, d.in(0.75, 1.2)), L.cloth, { ...leaf, a: 0.1 }); const o = s.v(cx, 0, cz, 0, 1, 0, 0, 0), p = s.v(cx + x * l * 0.5 + z * w, l * 0.62, cz + z * l * 0.5 - x * w, 0, 1, 0, 0, 0), q = s.v(cx + x * l * 0.5 - z * w, l * 0.62, cz + z * l * 0.5 + x * w, 0, 1, 0, 0.1, 0); s.a_(0.5); const t = s.v(cx + x * l, l * 0.38, cz + z * l, 0, 1, 0, 0, 0.1); s.tri(o, p, q, true); s.tri(p, t, q, true); } }
    s.paint([0.36, 0.3, 0.22], L.planks, { ...plain, under: L.dirt, blend: 0.3 }).lathe(d.in(-2, 2), -0.05, d.in(-2, 2), [[0.3, 0], [0.24, 0.2], [0.23, 0.42], [0.23, 0.42], [0, 0.4]], 7); },
  stubs: (s, d) => { for (let i = 0; i < 4; i++) { const x = d.in(-2.8, 2.8), z = d.in(-2.8, 2.8), h = d.in(0.2, 0.8); s.paint(dim(CHAR, d.in(0.8, 1.6)), L.planks, plain).lathe(x, -0.05, z, [[0.16, 0], [0.12, h * 0.6], [0.04, h], [0, h]], 5); } for (let i = 0; i < 3; i++) { const x = d.in(-2.4, 2.4), z = d.in(-2.4, 2.4), a = d.f() * 6.28, l = d.in(0.8, 2.2); s.paint(dim(CHAR, d.in(0.8, 1.5)), L.planks, plain).rod([x, 0.09, z], [x + Math.sin(a) * l, 0.12, z + Math.cos(a) * l], 0.1, 5); } for (let i = 0; i < 4; i++) tuft(s, d.in(-3, 3), 0, d.in(-3, 3), d.in(0.15, 0.4), [0.12, 0.1, 0.085], d, 7); },
  drift: (s, d) => { for (let i = 0; i < 3; i++) s.paint([0.84, 0.88, 0.95], L.plaster, { ...plain }).push(d.in(-2.2, 2.2), -0.14, d.in(-2.2, 2.2), d.f() * 6).lump(0, 0, 0, d.in(1.6, 3.2), d.in(0.3, 0.62), d.in(1, 1.8), 0.5, 0.3, (x, y, z) => Math.sin(x * 2 + z) * 0.05 + y * 0).pop(); for (let i = 0; i < 3; i++) tuft(s, d.in(-3, 3), 0, d.in(-3, 3), d.in(0.25, 0.5), [0.5, 0.43, 0.28], d, 5); bush(s, d.in(-2, 2), 0, d.in(-2, 2), 0.55, [0.42, 0.36, 0.26], d); },
  grass: (s, d) => { for (let i = 0; i < 26; i++) tuft(s, d.in(-3, 3), 0, d.in(-3, 3), d.in(0.35, 0.8), mix([0.55, 0.5, 0.22], [0.33, 0.42, 0.15], d.f()), d, 6); for (let i = 0; i < 9; i++) { const x = d.in(-3, 3), z = d.in(-3, 3), h = d.in(0.4, 0.75), c: RGB = d.chance(0.6) ? [0.86, 0.84, 0.74] : [0.62, 0.36, 0.55]; s.paint(c, L.cloth, { ...leaf, a: 0.6 }).lathe(x, h, z, [[0, 0], [0.05, 0.03], [0, 0.07]], 4); } },
};
function ribbons(s: Shape, d: Dice, h: number, low: RGB, top: RGB): void {
  for (let r = 0; r < 6; r++) { let was: number[] | null = null; for (let i = 0; i <= 12; i++) { const x = r - 2.5 + d.in(-0.12, 0.12), z = i * 0.5 - 3, y = h * d.in(0.78, 1.12); s.paint(dim(low, d.in(0.55, 0.8)), L.cloth, { ...leaf, a: 0 }); const a = s.v(x, 0, z, 0, 0.8, -0.5, 0, i * 0.2); s.paint(dim(low, d.in(0.9, 1.2)), L.cloth, { ...leaf, a: 0.4 }); const b = s.v(x, y * 0.8, z, 0, 0.8, -0.5, 0.2, i * 0.2); s.paint(dim(i & 1 ? top : mix(low, top, 0.35), d.in(0.8, 1.15)), L.cloth, { ...leaf, a: 0.5 }); const c = s.v(x + d.in(-0.14, 0.14), y, z, 0, 0.8, -0.5, 0.3, i * 0.2); if (was) { s.quadI(was[0], a, b, was[1], true); s.quadI(was[1], b, c, was[2], true); } was = [a, b, c]; } }
}
/** What grows where: a clump, its share of the places, from and to how many metres from the road. `rows` keeps it in line with the road. */
interface Grow { near: Clump; far?: Clump; rows?: boolean; share: number; a: number; b: number }
const GROWS: Partial<Record<EnvKind, Grow>> = {
  sunflowers: { near: 'sun', far: 'sunFar', rows: true, share: 0.97, a: 12, b: 150 }, terraces: { near: 'wheat', far: 'wheatFar', rows: true, share: 0.9, a: 15, b: 100 },
  'pine-corridor': { near: 'fern', share: 0.55, a: 11, b: 70 }, 'birch-bog': { near: 'reeds', share: 0.75, a: 10, b: 120 }, causeway: { near: 'reeds', share: 0.4, a: 10, b: 120 }, 'lake-shore': { near: 'reeds', share: 0.7, a: 12, b: 80 },
  'burnt-forest': { near: 'stubs', share: 0.6, a: 10, b: 90 }, 'burnt-palms': { near: 'stubs', share: 0.55, a: 11, b: 90 }, 'snow-pass': { near: 'drift', share: 0.4, a: 9, b: 90 }, orchard: { near: 'grass', share: 0.95, a: 10, b: 90 }, 'pylon-line': { near: 'grass', share: 0.9, a: 10, b: 60 },
};
/** Share of the ordinary scrub that is left. */
export const SCRUB_LEFT: Record<EnvKind, number> = { canyon: 0.6, dunes: 0.1, 'dry-river': 1, 'salt-pans': 0, arches: 0.7, 'burnt-palms': 0.1, terraces: 0.12, 'pine-corridor': 0.25, 'birch-bog': 0.4, sunflowers: 0, 'snow-pass': 0.06, 'quarry-edge': 0.5, causeway: 0.3, 'burnt-forest': 0.1, 'pylon-line': 0.3, orchard: 0, 'lake-shore': 0.6 };
const MOST = 900;
export class Growth {
  private readonly made = new Map<Clump, { mesh: Mesh; to: Float32Array; n: number }>();
  private readonly stage: Stage;
  constructor(stage: Stage) { this.stage = stage; }
  private clump(k: Clump): { mesh: Mesh; to: Float32Array; n: number } {
    let c = this.made.get(k); if (c) return c;
    const s = new Shape(); MAKE[k](s, new Dice(77 + k.length));
    const mesh = s.mesh(`grow-${k}`, this.stage.scene)!; mesh.unfreezeWorldMatrix(); mesh.position.setAll(0); mesh.material = this.stage.world; mesh.receiveShadows = true; mesh.applyFog = false; mesh.alwaysSelectAsActiveMesh = true; mesh.freezeWorldMatrix(); mesh.setEnabled(false);
    this.made.set(k, c = { mesh, to: new Float32Array(16 * MOST), n: 0 }); return c;
  }
  /** Lays the clumps out around the eye; `ax`, `az` are how far the frame has moved. `taken` says where something stands. */
  scatter(road: Highway, x: number, z: number, ax: number, az: number, low: boolean): void {
    for (const c of this.made.values()) c.n = 0;
    const wz = z + az, e = road.environAt(wz) ?? road.environAt(wz + 60) ?? road.environAt(wz - 60), g = e && GROWS[e.kind];
    if (e && g) {
      const cell = g.rows ? 6 : 5.2, reach = low ? (g.far ? 62 : 34) : g.far ? 118 : 84, close = low ? 13 : 30, eye = x + ax;
      const near = this.clump(g.near), far = g.far ? this.clump(g.far) : near, sun = g.near === 'sun';
      for (let j = Math.floor((wz - reach) / cell); j <= (wz + reach) / cell; j++) {
        let vz = (j + 0.5) * cell; const k = strength(e, vz); if (k < 0.04) continue;
        const mid = road.x(vz), sl = road.slope(vz), q = Math.sqrt(1 + sl * sl), at = (eye - mid) / q, lo = Math.floor(Math.max(-g.b, at - reach) / cell), hi = Math.ceil(Math.min(g.b, at + reach) / cell);
        for (let i = lo; i <= hi; i++) {
          let h = Math.imul(i, 73856093) ^ Math.imul(j, 83492791) ^ e.seed; h = Math.imul(h ^ (h >>> 13), 0x5bd1e995); h = (h ^ (h >>> 15)) >>> 0;
          const loose = g.rows ? 0 : 0.8, off = (i + 0.5 + loose * ((h & 255) / 255 - 0.5)) * cell, t = Math.abs(off); if (t < g.a + (g.rows ? 3 : 0.8) || t > g.b || ((h >>> 8) & 255) / 255 > g.share * k) continue;
          vz = (j + 0.5 + loose * (((h >>> 16) & 255) / 255 - 0.5)) * cell;
          const wx = road.x(vz) + off * q, d = Math.hypot(wx - eye, vz - wz); if (d > reach || road.forkOff(wx, vz) < 8) continue;
          const y = road.height(wx, vz); let size = Math.min(1, (reach - d) / 14, 0.3 + k) * (g.rows ? 1 : 0.75 + 0.5 * (((h >>> 24) & 255) / 255));
          if (g.near === 'reeds') { const deep = e.water - y; if (deep > 0.75 || deep < -0.35) continue; }
          if (g.near === 'wheat') { const slope = Math.abs(road.height(wx + 2, vz) - road.height(wx - 2, vz)); if (slope > 0.9 || (Math.round((y - road.y(vz) + 0.2) / (Math.sign(off) === e.side ? RISE : FALL)) * 5 + (off > 0 ? 1 : 0) + 400) % 4 === 2) continue; }
          const c = d < close ? near : far; if (c.n >= MOST || size < 0.05) continue;
          // Rows follow the road; the heads of the flowers look back along it.
          const yaw = g.rows ? 0 : (h & 1023) * 0.00614, cs = g.rows ? 1 / q : Math.cos(yaw), sn = g.rows ? sl / q : Math.sin(yaw), o = c.n++ * 16, m = c.to; if (!sun) size *= 1;
          m[o] = cs * (g.rows ? 1 : size); m[o + 1] = 0; m[o + 2] = -sn * (g.rows ? 1 : size); m[o + 3] = 0; m[o + 4] = 0; m[o + 5] = size; m[o + 6] = 0; m[o + 7] = 0; m[o + 8] = sn * (g.rows ? 1 : size); m[o + 9] = 0; m[o + 10] = cs * (g.rows ? 1 : size); m[o + 11] = 0; m[o + 12] = wx - ax; m[o + 13] = y; m[o + 14] = vz - az; m[o + 15] = 1;
        }
      }
    }
    for (const c of this.made.values()) {
      if (c.mesh.isEnabled() !== c.n > 0) c.mesh.setEnabled(c.n > 0);
      if (!c.n) continue;
      if (c.mesh.thinInstanceCount === 0) c.mesh.thinInstanceSetBuffer('matrix', c.to, 16, false); else c.mesh.thinInstanceBufferUpdated('matrix');
      c.mesh.thinInstanceCount = c.n;
    }
  }
  dispose(): void { for (const c of this.made.values()) c.mesh.dispose(); this.made.clear(); still(); }
}

/** The air around the eye, eased by how far into a stretch it is. */
export function breatheHere(road: Highway, z: number): void {
  const e = road.environAt(z); if (!e) { still(); return; }
  const k = strength(e, z), l = LOOKS[e.kind];
  for (let i = 0; i < 3; i++) { local.haze[i] = 1 + (l.haze[i] - 1) * k; local.zenith[i] = 1 + (l.zenith[i] - 1) * k; }
  local.fog = (l.fog ?? 0) * k; local.sun = 1 + ((l.sun ?? 1) - 1) * k; local.clouds = (l.clouds ?? 0) * k; local.wind = (l.wind ?? 0) * k;
}
function still(): void { local.haze.fill(1); local.zenith.fill(1); local.fog = local.clouds = local.wind = 0; local.sun = 1; }
export type { Place };
