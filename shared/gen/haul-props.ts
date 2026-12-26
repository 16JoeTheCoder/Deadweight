// What a planned Long Haul entry puts beside the road: solid boxes and the usual props, built into the chunks by
// `furnish` like every other roadside thing, on server and screen alike. The tarmac (|off| < 5) is never built on.
import { CHUNK } from '../frame.ts';
import type { Mat } from '../collide.ts';
import { spotOf, type Planned } from './encounters.ts';
import { EAST, LOW, WEST, cm, turn, type Kit } from './kit.ts';
import { apc, bags, bareTree, boulder, car, container, crates, hulk, jersey, lamp, shell, tank, tent, tower, truck } from './props.ts';
import { boxcar, tracks } from './town.ts';

/** Lights and moving things the screen adds to the solid ones. `off` is metres to the entry's side of the road, `y` above the ground there. */
export interface Mark { k: 'fire' | 'smoke' | 'red' | 'beam' | 'blades' | 'march'; off: number; dz: number; y: number; s: number }
const m = (k: Mark['k'], off: number, dz: number, y: number, s = 1): Mark => ({ k, off, dz, y, s });

export const MARKS: Record<string, readonly Mark[]> = {
  'burning-town': [m('fire', 19, -40, 6.6, 3), m('fire', -19, -18, 6.6, 3.5), m('fire', 19, 8, 9.8, 4), m('fire', -20, 32, 6.6, 3), m('fire', 11, 20, 0.2, 1.4), m('smoke', 24, 8, 13, 7), m('smoke', -24, -18, 11, 6)],
  'burning-oil': [m('fire', 24, -30, 18, 4.5), m('fire', 40, 6, 18, 4.5), m('fire', 26, 38, 18, 4.5), m('fire', -30, 18, 0.3, 3), m('smoke', 40, 6, 27, 9), m('smoke', 26, 38, 26, 8)],
  'radio-tower': [m('red', 28, 0, 43, 1.4), m('red', 28, 0, 22, 0.8)],
  lighthouse: [m('beam', 40, 0, 30, 1), m('red', 40, 0, 30, 2.2)],
  'wind-turbines': [m('blades', 34, -55, 30, 1), m('blades', 56, 5, 34, 1), m('blades', 38, 62, 30, 1)],
  'crashed-satellite': [m('smoke', 15, 3, 2, 3.5), m('red', 14, -2, 1.6, 0.8), m('fire', 17, 2, 0.2, 1.2)],
  'supply-flare': [m('red', 13, 2, 0.6, 2.4), m('smoke', 13, 2, 3, 2.5)],
  'ridge-march': [m('march', 62, 0, 9, 1)],
  'jet-wreck': [m('smoke', 24, 2, 3, 4)],
  'mil-checkpoint': [m('red', 13, 0, 8, 0.7)],
};

type At = (off: number, z: number, size: number) => Kit;
/** Builds only what stands in this chunk, at metres along the entry and right of the road. */
type Part = (dz: number, off: number, size: number, make: (k: Kit) => void) => void;

/** Fuel station on one side of the road: canopy, three pumps, a shack and tanks. `z` is its middle within the chunk. */
export function fuelStation(at: At, s: number, z: number): void {
  const base = at(s * 22, z, 8);
  base.put('concrete', 0, 0, 0, 20, 0.3, 32);
  for (const px of [-6.5, 6.5]) for (const pz of [-9, 9]) base.put('metal', px, 0, pz, 0.7, 5.4, 0.7);
  base.put('metal', 0, 5.2, 0, 16, 0.84, 23);
  base.deco('plaster', 0, 5.35, 0, 16.1, 0.3, 23.1, { tint: 0.15 });
  for (const pz of [-5.5, 0, 5.5]) { base.put('concrete', 0, 0, pz, 3.6, 0.5, 1.4); base.put('metal', 0, 0.5, pz, 1, 1.5, 0.8); }
  block(at(s * 36, z - 2, 5), s, 10, 12, 1, 'plaster', 0);
  const tanks = at(s * 34, z + 18, 4);
  tank(tanks, 0, -2.6, 2.2, 0, 3.4, -0.1); tank(tanks, 0, 2.6, 2.2, 0, 3.4, -0.2);
  crates(at(s * 16, z - 16, 1), 0, 0, 3);
  // The tall price board, its numbers long gone.
  const sign = at(s * 10, z - 24, 0.6);
  sign.put('metal', 0, 0, 0, 0.35, 7, 0.35, { tint: -0.2 });
  sign.put('plaster', 0, 5.4, 0, 2.6, 2.4, 0.3);
  for (const y of [5.8, 6.5, 7.2]) sign.deco('dark', 0, y, 0, 1.9, 0.35, 0.36);
}

/** Power station behind the houses of a town: a yard of transformers, a hut, a flood light, and the cradle its battery stands by (`POWER_OFF`). `z` is the free way in from the road. */
export function powerStation(at: At, s: number, z: number): void {
  const cradle = at(s * 41.6, z, 0.8);
  cradle.put('metal', 0, 0, 0, 0.9, 0.9, 1.5, { tint: -0.1 });
  cradle.deco('dark', -s * 0.46, 0.3, 0, 0.06, 0.4, 0.9);
  for (const dz of [-9, 0, 9]) {
    const k = at(s * 50, z + dz, 1.6);
    k.put('metal', 0, 0, 0, 2.6, 2.7, 2.4, { tint: -0.12 });
    for (const x of [-1.42, 1.42]) k.deco('metal', x, 0.4, 0, 0.18, 1.8, 2.1, { tint: -0.3 });
    for (const q of [-0.7, 0, 0.7]) k.put('metal', q, 2.7, 0, 0.16, 1.1, 0.16, { tint: 0.2 });
  }
  // The bus bar that ties them together.
  at(s * 50, z, 9).put('metal', 0, 3.8, 0, 0.2, 0.16, 21, { tint: 0.1 });
  block(at(s * 46, z + 20, 4), s, 6, 7, 1, 'concrete', -0.05);
  // Fence: back and both ends, open to the road.
  for (const dz of [-15, 26]) at(s * 49, z + dz, 5).put('metal', 0, 0, 0, 14, 2.4, 0.12, { tint: -0.25 });
  at(s * 56, z + 5.5, 1).put('metal', 0, 0, 0, 0.12, 2.4, 41, { tint: -0.25 });
  const light = at(s * 43, z - 13, 0.6);
  light.put('metal', 0, 0, 0, 0.4, 9, 0.4, { tint: -0.2 });
  light.put('metal', 0, 9, 0, 0.7, 0.8, 2.2, { tint: 0.25 });
  // By the road: a tall board with a bolt on it.
  const sign = at(s * 9.4, z - 7, 0.5);
  sign.put('metal', 0, 0, 0, 0.3, 6.6, 0.3, { tint: -0.2 });
  sign.put('plaster', 0, 5, 0, 2.2, 2.6, 0.26, { tint: 0.3 });
  sign.deco('dark', -0.2, 6.35, 0, 0.42, 0.95, 0.32); sign.deco('dark', 0.05, 6.1, 0, 0.9, 0.3, 0.32); sign.deco('dark', 0.25, 5.3, 0, 0.42, 0.95, 0.32);
}

/** A plain building with a parapet, windows and a door on the face towards the road (`s` is which side it stands on). */
function block(k: Kit, s: number, w: number, d: number, floors: number, mat: Mat, tint: number): void {
  const h = floors * 3.2 + 0.4, x = -s * (w / 2 + 0.03);
  k.put(mat, 0, 0, 0, w, h, d, { tint });
  for (const e of [-1, 1]) { k.put(mat, 0, h, e * (d / 2 - 0.16), w, 0.7, 0.32, { tint: tint - 0.08 }); k.put(mat, e * (w / 2 - 0.16), h, 0, 0.32, 0.7, d - 0.6, { tint: tint - 0.08 }); }
  const n = Math.max(2, Math.floor(d / 3.2));
  for (let f = 0; f < floors; f++) for (let i = 0; i < n; i++) {
    const z = -d / 2 + ((i + 0.5) * d) / n;
    if (f === 0 && i === n >> 1) k.deco('dark', x, 0, z, 0.08, 2.4, 1.5);
    else { k.deco('dark', x, f * 3.2 + 1.1, z, 0.08, 1.3, 1.3); k.deco('wood', x - s * 0.06, f * 3.2 + 0.98, z, 0.14, 0.12, 1.6, { tint: -0.2 }); }
  }
}

/** The goods that can be taken: a pallet of crates and drums. */
function cache(k: Kit): void {
  k.put('wood', 0, 0, 0, 2.6, 0.18, 2.6, { tint: -0.2 });
  crates(k, -0.6, -0.5, 3, 0.18);
  k.put('canvas', 0.3, 0.18, 0.75, 1.7, 0.7, 0.9, { tint: -0.25 });
  k.put('metal', -0.9, 0.18, 0.8, 0.6, 0.9, 0.6, { tint: -0.3 });
}

/** A four-legged mast narrowing in three stages. */
function mast(k: Kit, h: number, foot: number): void {
  for (let i = 0; i < 3; i++) {
    const y = (i * h) / 3, w = foot * (1 - i * 0.28);
    for (const x of [-1, 1]) for (const z of [-1, 1]) k.put('metal', (x * w) / 2, y, (z * w) / 2, 0.3, h / 3, 0.3, { tint: -0.2 });
    for (let j = 1; j <= 3; j++) { const by = y + (j * h) / 9 - 0.2; for (const e of [-1, 1]) { k.deco('metal', 0, by, (e * w) / 2, w, 0.14, 0.14, { tint: -0.1 }); k.deco('metal', (e * w) / 2, by, 0, 0.14, 0.14, w, { tint: -0.1 }); } }
  }
}

/** Ferris wheel in the plane across the road, so that it faces whoever comes. */
function wheel(k: Kit, R: number): void {
  const y = R + 3;
  for (let i = 0; i < 24; i++) {
    const a = i * 4, [c, s] = turn(a), [c2, s2] = turn(a + 2);
    // Rim: a straight piece between this spoke and the next, turned in the upright plane.
    k.loose('metal', cm(c2 * R), cm(y + s2 * R), 0, 0.45, 0.45, cm(R * 0.27), 24, -(a + 26), -0.1);
    if (i % 2 === 0) k.loose('metal', cm((c * R) / 2), cm(y + (s * R) / 2), 0, 0.2, 0.2, R, 24, -a, -0.25);
    if (i % 3 === 0) { k.deco(i % 6 ? 'canvas' : 'plaster', cm(c * R), cm(y + s * R - 2.2), 0, 2.2, 1.7, 1.9, { tint: -0.15 }); k.deco('dark', cm(c * R), cm(y + s * R - 0.6), 0, 0.12, 0.7, 0.12); }
  }
  k.deco('dark', 0, y - 1, 0, 2, 2, 2.4);
  // A-frames either side of the hub.
  for (const z of [-1.8, 1.8]) for (const e of [-1, 1]) k.loose('metal', e * 5, y / 2, z, 0.7, 0.7, cm(y * 1.12), 24, e * 17, -0.3);
  for (const x of [-10, 10]) for (const z of [-1.8, 1.8]) k.put('concrete', x, 0, z, 2, 0.8, 1.2);
}

/** A tapering tower in bands. */
function shaft(k: Kit, h: number, foot: number, bands: number, a: readonly [Mat, number], b: readonly [Mat, number]): void {
  for (let i = 0; i < bands; i++) { const w = cm(foot * (1 - (0.45 * i) / bands)), p = i & 1 ? b : a; k.put(p[0], 0, cm((i * h) / bands), 0, w, cm(h / bands), w, { tint: p[1] }); }
}

function town(e: Planned, part: Part): void {
  const big = e.def.id === 'city', rows = big ? 3 : e.def.id === 'market-town' ? 2 : 1;
  for (let dz = 0; dz <= e.def.len; dz += 24) for (const s of [-1, 1]) for (let row = 0; row < rows; row++) {
    part(dz, s * (19 + row * 19), 7, (k) => {
      const { r } = k;
      if (row === 2) { if (r.chance(0.8)) hulk(k, r.cm(11, 14), r.pick([18, 22.4, 29.2]), r.cm(14, 18), ['concrete', r.cm(-0.3, -0.05)]); return; }
      const roll = r.f(), w = r.cm(9, 12), d = r.cm(12, 18);
      if (roll < 0.18) shell(k, 12, 10, r.pick(k.look.walls));
      else if (roll < 0.36 && big) hulk(k, w, r.pick([11.2, 14.6, 18]), d, ['concrete', r.cm(-0.3, -0.05)]);
      else if (roll < 0.95) block(k, s, w, d, r.int(1, rows + 1), r.pick(['plaster', 'mud', 'concrete'] as const), r.cm(-0.2, 0.1));
    });
    if (row === 0) part(dz + 12, s * 9.6, 1.2, (k) => {
      const roll = k.r.f();
      if (roll < 0.25) car(k, 0, 0, 'z', true); else if (roll < 0.4) crates(k, 0, 0, 3); else if (roll < 0.55) lamp(k, 0, 0, -s);
    });
  }
  // The way in: two posts and a beam over the road.
  part(-14, 0, 9.4, (k) => { for (const x of [-9.4, 9.4]) k.put('metal', x, 0, 0, 0.6, 7, 0.6, { tint: -0.2 }); k.put('metal', 0, 6.4, 0, 19.4, 0.6, 0.5, { tint: -0.3 }); k.deco('plaster', 0, 6.9, 0, 6, 1.4, 0.2); for (const x of [-1.8, 0, 1.8]) k.deco('dark', x, 7.2, 0, 1.1, 0.8, 0.26); });
}

const BUILD: Record<string, (e: Planned, s: number, part: Part, at: At, z0: number) => void> = {
  'fuel-station': (e, s, _part, at, z0) => { if (e.z >= z0 && e.z < z0 + CHUNK) fuelStation(at, s, cm(e.z - z0)); },
  'ghost-town': (_e, _s, part) => {
    for (let i = 0; i < 5; i++) for (const s of [-1, 1]) part(i * 24 - 48 + s * 5, s * 20, 7, (k) => {
      const roll = k.r.f();
      if (roll < 0.45) shell(k, 12.4, 10); else if (roll < 0.8) block(k, s, k.r.cm(9, 11), k.r.cm(11, 15), k.r.int(1, 2), 'plaster', k.r.cm(-0.3, -0.05)); else hulk(k, 10, 8, 12);
    });
    for (const [dz, off] of [[-34, -9.8], [6, 9.8], [40, -10]]) part(dz, off, 1.2, (k) => car(k, 0, 0, 'z', true));
    for (const [dz, off] of [[-20, 11], [24, -11.5]]) part(dz, off, 0.4, (k) => bareTree(k, 0, 0));
  },
  scrapyard: (_e, s, part) => {
    for (let i = 0; i < 6; i++) part(i * 14 - 36, s * (17 + (i % 2) * 7), 3, (k) => {
      for (let j = 0, n = k.r.int(2, 4); j < n; j++) car(k.at(k.r.cm(-0.3, 0.3), 0, 0, false, j * 1.5), 0, 0, k.r.chance(0.8) ? 'z' : 'x', true);
    });
    for (let i = 0; i < 5; i++) part(i * 20 - 40, s * 34, 2, (k) => { k.put('metal', 0, 0, 0, 0.5, 3.4, 19, { tint: k.r.cm(-0.4, -0.1) }); });
    part(8, s * 27, 2, (k) => {
      // The crane, a wreck still in its grab.
      k.put('metal', 0, 0, 0, 1.6, 17, 1.6, { tint: 0.3 }); k.deco('metal', -s * 7, 16.4, 0, 16, 0.8, 0.8, { tint: 0.25 }); k.deco('dark', s * 3, 15.2, 0, 2.4, 1.6, 1.6);
      k.deco('dark', -s * 13, 10, 0, 0.12, 6.4, 0.12); k.deco('dark', -s * 13, 9.2, 0, 2.2, 0.8, 2.2);
      car(k.at(-s * 13, 0, 0, false, 7.6), 0, 0, 'x', true);
    });
    part(-18, s * 29, 3, (k) => { container(k, 0, 0, 'z'); container(k, 0.3, 0.5, 'z', 2.7); });
  },
  'mil-checkpoint': (_e, s, part) => {
    for (const [dz, off] of [[-18, -4.6], [-18, -7.4], [18, 4.6], [18, 7.4]]) part(dz, s * off, 0.4, (k) => jersey(k, 0, 0, 'x'));
    part(0, s * 13, 2.5, (k) => tower(k, 0, 0, 5.4));
    part(10, -s * 12, 3, (k) => apc(k, 0, 0, 'z'));
    for (const [dz, off] of [[-8, 8.6], [6, -8.6], [26, 8.8]]) part(dz, s * off, 1.5, (k) => bags(k, 0, 0, 4.2, 'z'));
    for (const dz of [-24, -14]) part(dz, s * 19, 3, (k) => tent(k, 0, 0, 'x', 5));
    part(24, -s * 16, 3, (k) => container(k, 0, 0, 'z'));
  },
  mall: (_e, s, part) => {
    for (const dz of [-20, 0, 20]) part(dz, s * 40, 8, (k) => {
      k.put('concrete', 0, 0, 0, 18, 9, 20, { tint: -0.05 }); k.put('concrete', 0, 9, 0, 18.6, 1, 20.2, { tint: -0.3 });
      k.deco('dark', -s * 9.05, 0, 0, 0.1, dz ? 3 : 6, dz ? 14 : 12);
      for (const z of [-6, -3, 0, 3, 6]) k.deco('metal', -s * 9.15, 0, z, 0.14, dz ? 3 : 6, 0.18, { tint: 0.2 });
      if (!dz) { k.put('plaster', -s * 7, 10, 0, 1, 3.6, 13); for (const z of [-4, 0, 4]) k.deco(z ? 'canvas' : 'dark', -s * 7.55, 11, z, 0.1, 1.8, 2.6); }
    });
    for (let dz = -27; dz <= 27; dz += 9) for (const off of [14, 24]) part(dz, s * off, 2.4, (k) => { k.deco('plaster', -2.2, 0, 4.2, 4.6, 0.04, 0.15, { tint: 0.2 }); if (k.r.chance(0.6)) car(k, 0, 0, 'x', k.r.chance(0.7)); });
    for (const dz of [-30, 30]) part(dz, s * 11, 0.4, (k) => lamp(k, 0, 0, s));
  },
  'radio-tower': (_e, s, part) => {
    part(0, s * 28, 3.5, (k) => { mast(k, 42, 6); k.deco('plaster', 0, 33, 1.6, 2.6, 2.6, 0.4, { tint: 0.2 }); k.deco('dark', 0, 42, 0, 0.2, 5, 0.2); });
    part(14, s * 24, 4, (k) => block(k, s, 6, 8, 1, 'concrete', -0.15));
    for (let dz = -18; dz <= 20; dz += 4.6) part(dz, s * 17, 0.3, (k) => { k.put('metal', 0, 0, 0, 0.12, 2, 0.12); k.deco('metal', 0, 1.7, 2.3, 0.06, 0.06, 4.6); k.deco('metal', 0, 0.9, 2.3, 0.06, 0.06, 4.6); });
    part(-16, s * 22, 1.5, (k) => truck(k, 0, 0, 'z'));
  },
  'train-yard': (_e, s, part) => {
    for (const dz of [-40, 0, 40]) part(dz, s * 17, 4, (k) => tracks(k, [-3.2, 3.2]));
    for (const [dz, lane] of [[-44, -1], [-20, 1], [-6, -1], [17, -1], [33, 1], [48, -1]]) part(dz, s * (17 + lane * 3.2), 3, (k) => boxcar(k, 0, 0, k.r.chance(0.5)));
    part(8, s * 27, 3, (k) => { container(k, 0, 0, 'z'); container(k, 0, 0, 'z', 2.7); container(k, 3, 1, 'z'); });
    part(-30, s * 9.6, 0.3, (k) => { k.put('metal', 0, 0, 0, 0.25, 5.6, 0.25); k.deco('dark', 0, 4.4, 0, 0.5, 1.4, 0.4); k.deco('plaster', 0, 5, -0.22, 0.26, 0.26, 0.06, { tint: 0.5 }); });
  },
  'theme-park': (_e, s, part) => {
    part(14, s * 34, 9, (k) => wheel(k, 17));
    for (let i = 0; i < 5; i++) part(i * 13 - 36, s * 14.5, 2, (k) => {
      const p = i & 1 ? 'canvas' : 'plaster';
      k.put('wood', 0, 0, 0, 3, 1.1, 3.6, { tint: -0.1 }); for (const x of [-1.4, 1.4]) for (const z of [-1.7, 1.7]) k.put('wood', x, 0, z, 0.16, 3, 0.16);
      k.put(p, 0, 3, 0, 3.6, 0.25, 4.2, { tint: -0.2 }); k.deco(p, 0, 3.25, 0, 2.2, 0.7, 2.8, { tint: -0.25 }); k.deco('dark', 0, 3.95, 0, 0.9, 0.6, 1.2);
    });
    for (let dz = -44; dz <= 44; dz += 4) part(dz, s * 10, 0.2, (k) => { if (Math.abs(dz) > 4) { k.put('metal', 0, 0, 0, 0.1, 1.3, 0.1, { tint: -0.2 }); k.deco('metal', 0, 1.15, 2, 0.06, 0.08, 4); } });
    part(2, s * 10, 1, (k) => { for (const z of [-3.4, 3.4]) k.put('plaster', 0, 0, z, 0.7, 4.6, 0.7); k.deco('canvas', 0, 4.4, 0, 0.5, 1.3, 7.6, { tint: -0.1 }); });
  },
  migration: (_e, s, part) => {
    for (let dz = -30; dz <= 30; dz += 6) part(dz, s * 16, 0.3, (k) => { if (k.r.chance(0.55)) { k.put('wood', 0, 0, 0, 0.18, 1.3, 0.18, { tint: -0.3 }); k.deco('wood', 0, 0.9, 2.4, 0.08, 0.14, 5, { tint: -0.3 }); } });
    for (const [dz, off] of [[-16, 9.4], [20, -10]]) part(dz, s * off, 1.6, (k) => car(k, 0, 0, 'z', true));
    part(2, -s * 10, 2, (k) => truck(k, 0, 0, 'z'));
  },
  'mega-nest': (_e, s, part) => {
    part(0, s * 20, 6, (k) => {
      const { r } = k;
      for (let i = 0; i < 26; i++) { const a = r.int(0, 95), [c, sn] = turn(a), d = r.cm(0, 6.5), w = r.cm(1.6, 4.2); k.loose(i % 4 ? 'mud' : 'rubble', cm(c * d), cm(r.cm(0, 6 - d * 0.8)), cm(sn * d), w, cm(w * 0.8), w, r.int(0, 95), r.int(-8, 8), r.cm(-0.55, -0.35)); }
      for (let i = 0; i < 4; i++) k.put('mud', r.cm(-2.4, 2.4), 0, r.cm(-2.4, 2.4), 2.6, r.cm(2, 4.4), 2.6, { tint: -0.45 });
      // Roots of it creeping out over the ground, and three stalks.
      for (let i = 0; i < 14; i++) { const a = i * 7 + r.int(0, 3), [c, sn] = turn(a), len = r.cm(7, 13); k.loose('mud', cm(c * len * 0.55), 0.25, cm(sn * len * 0.55), r.cm(0.4, 0.9), 0.45, len, 24 - a, r.int(-1, 1), -0.5); }
      for (let i = 0; i < 3; i++) { const h = r.cm(6, 10), x = r.cm(-3, 3), z = r.cm(-3, 3); k.loose('mud', x, h / 2, z, 0.8, 0.8, h, r.int(0, 95), 22 + r.int(-2, 4), -0.55); k.deco('rubble', x, h - 0.3, z, 1.7, 1.5, 1.7, { tint: -0.4 }); }
    });
    for (const [dz, off] of [[-22, 14], [24, -13]]) part(dz, s * off, 4, (k) => shell(k, 11, 9, ['mud', -0.45]));
  },
  'landslide-cross': (_e, s, part) => {
    for (let i = 0; i < 12; i++) part((i - 6) * 7, s * (i % 3 === 0 ? -1 : 1) * (10.5 + (i % 4) * 2.6), 2, (k) => { boulder(k, 0, 0, k.r.cm(2, 4.6)); if (k.r.chance(0.6)) boulder(k, 1.6, 2.4, k.r.cm(1, 2)); });
  },
  'burning-town': (_e, _s, part) => {
    for (const [off, dz, floors] of [[19, -40, 2], [-19, -18, 2], [19, 8, 3], [-20, 32, 2], [19, 34, 1], [-19, -44, 1]]) part(dz, off, 7, (k) => block(k, Math.sign(off), 11, 15, floors, 'concrete', -0.55));
    for (const [off, dz] of [[-19, 8], [19, -16]]) part(dz, off, 7, (k) => shell(k, 12, 10, ['concrete', -0.6]));
    for (const [off, dz] of [[11, 20], [-10, -30]]) part(dz, off, 1.6, (k) => car(k, 0, 0, 'z', true));
  },
  sandstorm: (_e, s, part) => {
    for (let i = 0; i < 6; i++) part(i * 22 - 55, (i & 1 ? s : -s) * 13, 4, (k) => { k.ramp('sand', (i & 1 ? s : -s) * -3.4, 0, 0, (i & 1 ? s : -s) > 0 ? EAST : WEST, k.r.cm(7, 11), k.r.cm(1.4, 2.4), LOW, 1, 0.05); });
    part(0, s * 10, 2, (k) => truck(k.at(0, 0, 0, false, -0.7), 0, 0, 'z'));
    part(30, -s * 9.6, 1.6, (k) => car(k.at(0, 0, 0, false, -0.45), 0, 0, 'z', true));
  },
  'acid-rain': (_e, s, part) => {
    for (let i = 0; i < 3; i++) part(i * 34 - 34, s * 20, 4, (k) => { tank(k, 0, 0, 3.2, 0, 5 + i, -0.3); k.put('metal', -s * 4.6, 0.4, 0, 3, 0.5, 0.5, { tint: -0.3 }); });
    for (let i = 0; i < 9; i++) part(i * 13 - 52, (i & 1 ? 1 : -1) * 11, 0.4, (k) => bareTree(k, 0, 0));
    for (const [dz, off] of [[-10, -12], [18, 10], [40, -9]]) part(dz, off, 2, (k) => k.deco('dark', 0, 0.02, 0, 3.4, 0.05, 6, { tint: 0.1 }));
  },
  blackout: (_e, s, part) => {
    for (let dz = -60; dz <= 60; dz += 20) for (const e of [-1, 1]) part(dz + e * 4, e * 8.6, 0.3, (k) => lamp(k, 0, 0, -e));
    for (const [dz, off] of [[-30, 9.6], [4, -9.8], [34, 10.2]]) part(dz, s * off, 1.6, (k) => car(k, 0, 0, 'z', true));
    part(16, s * 11, 3, (k) => { container(k, 0, 0, 'z'); });
  },
  'heat-wave': (_e, s, part) => {
    part(0, s * 9.6, 2, (k) => { truck(k, 0, 0, 'z', true); });
    for (const [dz, off] of [[-22, 9.2], [26, -9.4]]) part(dz, s * off, 1.6, (k) => car(k, 0, 0, 'z', true));
    for (let i = 0; i < 7; i++) part(i * 15 - 45, (i & 1 ? 1 : -1) * 14, 1, (k) => { for (let j = 0; j < 5; j++) k.loose('plaster', k.r.cm(-1.6, 1.6), 0.12, k.r.cm(-1.6, 1.6), 0.14, 0.14, k.r.cm(0.6, 1.6), k.r.int(0, 95), k.r.int(-4, 4), 0.25); });
  },
  'thick-fog': (_e, s, part) => {
    for (const [dz, off] of [[-24, 8.8], [-6, -9], [10, 9.4], [24, -10.4]]) part(dz, s * off, 1.6, (k) => car(k, 0, 0, k.r.chance(0.3) ? 'x' : 'z', true));
    part(40, s * 9.8, 2, (k) => truck(k, 0, 0, 'z'));
    for (let i = 0; i < 8; i++) part(i * 14 - 48, (i & 1 ? 1 : -1) * 13, 0.4, (k) => bareTree(k, 0, 0));
  },
  'jet-wreck': (_e, s, part) => {
    // Across the road's line, nose towards it, so that it is seen side on from the cab.
    part(0, s * 28, 13, (k0) => {
      const k = k0.at(0, 0, s > 0 ? 3 : 1), skin = { tint: 0.35 };
      k.put('metal', 0, 0.5, 0, 3.8, 3.2, 22, skin); k.put('metal', 0, 0.9, 0, 4.4, 2.4, 22, { tint: 0.3 });
      k.put('metal', 0, 0.7, 12.6, 3.2, 2.6, 3.2, skin); k.put('metal', 0, 0.9, 15, 2, 1.8, 1.8, skin); k.deco('dark', 0, 2.6, 13.2, 3.3, 0.7, 1.6);
      for (let z = -8; z <= 9; z += 1.7) k.deco('dark', 0, 2.1, z, 4.45, 0.55, 0.6);
      // One wing has lifted, the other lies broken.
      k.ramp('metal', -1.8, 3.4, 1, WEST, 5.4, 5, LOW, 0.45, 0.25);
      k.put('metal', 8, 0, -3, 11, 0.45, 5, { tint: 0.2 });
      k.put('metal', -4, 0.2, 3, 2.2, 2, 4.4, { tint: -0.25 });
      // The tail stands behind, snapped off.
      k.put('metal', 0, 0, -16.5, 3, 2.8, 8, { tint: 0.3 });
      for (let i = 0; i < 4; i++) k.put('metal', 0, 2.8 + i * 2.1, -17.5 - i * 0.8, 0.5, 2.15, 5 - i * 0.7, { tint: i === 2 ? -0.3 : 0.35 });
      k.put('metal', 0, 3, -18.5, 11, 0.35, 2.6, { tint: 0.25 });
    });
    for (let i = 0; i < 9; i++) part(i * 7 - 30, s * (9.5 + (i % 3) * 3), 1, (k) => k.loose('metal', 0, 0.3, 0, k.r.cm(0.6, 2.4), 0.15, k.r.cm(0.6, 2.2), k.r.int(0, 95), k.r.int(-9, 9), 0.1));
  },
  'burning-oil': (_e, s, part) => {
    for (const [off, dz] of [[24, -30], [40, 6], [26, 38]]) part(dz, s * off, 3, (k) => { mast(k, 17, 4.4); k.put('metal', 0, 0, 0, 0.9, 17, 0.9, { tint: -0.4 }); });
    for (let dz = -48; dz <= 48; dz += 12) part(dz, s * 13, 0.6, (k) => { k.put('metal', 0, 0.3, 0, 0.6, 0.6, 12, { tint: -0.3 }); k.put('concrete', 0, 0, 0, 1, 0.3, 0.8); });
    part(10, s * 20, 3, (k) => { tank(k, 0, 0, 3, 0, 4.4, -0.35); });
    part(-30, -s * 30, 1, (k) => k.deco('dark', 0, 0.02, 0, 9, 0.05, 11));
  },
  'lightning-skyline': (_e, s, part) => {
    for (let i = 0; i < 8; i++) part(i * 24 - 84, (i & 1 ? s : -s) * (55 + (i % 3) * 22), 8, (k) => { const h = k.r.pick([26, 34, 43]); hulk(k, 13, h, 13, ['concrete', -0.45]); k.put('concrete', k.r.cm(-3, 3), h, k.r.cm(-3, 3), 5, k.r.cm(3, 9), 5, { tint: -0.5 }); k.deco('dark', 0, h + 6, 0, 0.3, 8, 0.3); });
    for (const [dz, off] of [[-20, 10], [22, -10]]) part(dz, s * off, 1.6, (k) => car(k, 0, 0, 'z', true));
  },
  'beached-ship': (_e, s, part) => {
    for (let i = 0; i < 4; i++) part(i * 16 - 24, s * 36, 8, (k) => {
      // Red below the old water line, black above it, a rail round the deck.
      k.put('mud', 0, 0, 0, 13, 4.4, 16, { tint: -0.25 }); k.put('metal', 0, 4.4, 0, 14.6, 5.6, 16, { tint: -0.55 }); k.deco('plaster', 0, 9.3, 0, 14.7, 0.35, 16, { tint: 0.1 });
      k.put('metal', 0, 10, 0, 14, 0.3, 16, { tint: -0.2 });
      for (const e of [-1, 1]) k.deco('metal', e * 7.1, 11.2, 0, 0.12, 0.12, 16, { tint: 0.2 });
      // The bridge at the far end: what comes first down the road is the bow.
      if (i === 3) { block(k.at(0, 0, 0, false, 10.3), s, 10, 11, 2, 'plaster', 0.15); k.put('mud', 0, 17.4, 2, 2.6, 4, 2.6, { tint: -0.3 }); k.put('dark', 0, 21.4, 2, 2.7, 0.8, 2.7); }
      else if (i > 0) for (const x of [-3.6, 0.4, 4]) container(k.at(x, k.r.cm(-2, 2), 0, false, 10.3), 0, 0, 'z', k.r.chance(0.3) ? 2.7 : 0);
      for (let z = -5; z <= 5; z += 5) k.deco('dark', -s * 7.35, 6.6, z, 0.08, 0.9, 0.9);
      if (i === 1) k.deco('dark', -s * 7.36, 0, 0, 0.1, 4, 5);
    });
    // The bow, narrowing in steps to a tall stem.
    part(-42, s * 36, 6, (k) => { for (let i = 0; i < 4; i++) { const w = 11 - i * 3; k.put('mud', 0, 0, 7 - i * 4, w, 4.4, 4, { tint: -0.25 }); k.put('metal', 0, 4.4, 7 - i * 4, w + 1.4, 5.6 + i * 0.7, 4, { tint: -0.55 }); k.deco('plaster', 0, 9.3 + i * 0.7, 7 - i * 4, w + 1.5, 0.35, 4, { tint: 0.1 }); } k.put('metal', 0, 11, 2, 0.4, 6, 0.4); });
    for (const [off, dz] of [[20, -30], [17, 4], [23, 22]]) part(dz, s * off, 3, (k) => container(k, 0, 0, k.r.chance(0.5) ? 'x' : 'z', 0, k.r.chance(0.5)));
  },
  'ridge-march': (_e, s, part) => {
    for (let i = -4; i <= 4; i++) part(i * 18, s * 62, 6, (k) => { k.put('mud', 0, 0, 0, k.r.cm(9, 12), 7.5, 18.2, { tint: k.r.cm(-0.3, -0.2) }); k.put('mud', 0, 7.5, 0, 6, 1.5, 18.2, { tint: -0.3 }); k.ramp('mud', -s * 14, 0, 0, s > 0 ? EAST : WEST, 18, 7.5, LOW, 1.2, -0.2); });
  },
  lighthouse: (_e, s, part) => {
    part(0, s * 40, 5, (k) => { shaft(k, 28, 8, 7, ['plaster', 0.1], ['mud', -0.2]); k.put('concrete', 0, 28, 0, 6.4, 0.5, 6.4, { tint: -0.3 }); for (const x of [-1.6, 1.6]) for (const z of [-1.6, 1.6]) k.put('metal', x, 28.5, z, 0.25, 3, 0.25); k.put('metal', 0, 31.5, 0, 5, 0.6, 5, { tint: -0.4 }); k.deco('plaster', 0, 29, 0, 1.6, 1.8, 1.6, { tint: 0.5 }); });
    part(12, s * 36, 4, (k) => block(k, s, 8, 9, 1, 'plaster', -0.1));
    for (let i = 0; i < 8; i++) part(i * 9 - 30, s * (24 + (i % 3) * 7), 2, (k) => boulder(k, 0, 0, k.r.cm(1.6, 3.6)));
  },
  'wind-turbines': (_e, s, part) => {
    for (const [off, dz, h] of [[34, -55, 30], [56, 5, 34], [38, 62, 30]]) part(dz, s * off, 2.5, (k) => { shaft(k, h - 1, 2.6, 5, ['plaster', 0.25], ['plaster', 0.2]); k.put('plaster', 0, h - 1, 0.4, 2, 2, 4, { tint: 0.15 }); });
    part(10, s * 17, 2.5, (k) => { k.put('metal', 0, 0, 0, 3, 2.2, 4, { tint: -0.1 }); for (const z of [-1.2, 0, 1.2]) { k.put('dark', 0, 2.2, z, 0.3, 0.9, 0.3); k.deco('plaster', 0, 3.1, z, 0.45, 0.2, 0.45); } });
  },
  'crashed-satellite': (_e, s, part) => {
    part(0, s * 15, 5, (k) => {
      const { r } = k;
      k.put('metal', 0.6, 0.2, 1.4, 2, 1.6, 2.4, { tint: 0.3 }); k.loose('metal', 0.6, 2, 1.4, 1.2, 1.2, 2.6, 30, -7, 0.4);
      for (const e of [-1, 1]) { k.loose('dark', 0.6 + e * 3.4, 1.1, 1.4 + e * 0.6, 4.4, 0.08, 2, 7 * e, 4 * e, 0.3); k.loose('metal', 0.6 + e * 1.4, 1.2, 1.4, 1.4, 0.12, 0.12, 7 * e, 0, 0.2); }
      for (let i = 0; i < 16; i++) { const [c, sn] = turn(i * 6), d = r.cm(5.4, 6.4); k.loose('rubble', cm(c * d), 0.2, cm(sn * d), r.cm(1.2, 2), r.cm(0.6, 1.2), r.cm(1, 1.8), r.int(0, 95), r.int(-5, 5), -0.35); }
      k.deco('dark', 0, 0.02, 0, 9, 0.04, 9, { tint: -0.2 });
    });
  },
  'supply-flare': (_e, s, part) => {
    part(4, s * 14.5, 2, (k) => {
      // The chute lies where it dropped, its lines still on the load.
      for (let i = 0; i < 5; i++) k.loose(i & 1 ? 'canvas' : 'plaster', (i - 2) * 1.4, 0.35 + (i % 2) * 0.25, 4, 1.5, 0.08, 4.4, (i - 2) * 4, (i % 2) * 4 - 2, i & 1 ? -0.1 : 0.2);
      for (const x of [-2.4, 2.4]) k.loose('dark', x / 2, 0.5, 0.6, 0.06, 0.06, 5.4, x > 0 ? 8 : -8);
    });
    part(-2, s * 14, 1, (k) => container(k, 0, 0, 'x'));
  },
};
for (const id of ['hamlet', 'village', 'market-town', 'city']) BUILD[id] = (e, _s, part) => town(e, part);

/** Everything the plan puts into chunk `index`. */
export function haulFurnish(list: readonly Planned[], from: number, index: number, at: At): void {
  const z0 = index * CHUNK;
  for (let i = Math.max(0, from - 1); i < list.length; i++) {
    const e = list[i];
    if (e.z > z0 + CHUNK + 100) break;
    const part: Part = (dz, off, size, make) => { const z = e.z + dz; if (Math.floor(z / CHUNK) === index) make(at(off, cm(z - z0), size)); };
    BUILD[e.def.id]?.(e, e.side, part, at, z0);
    if (e.def.loot === 'scrap') { const s = spotOf(e); part(s.dz, s.off, 1.4, cache); }
  }
}
