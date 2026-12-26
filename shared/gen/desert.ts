// Desert blocks: village, wadi canyon, fuel depot and refinery. Local space is 40 x 40 m around the origin; the road
// runs along z through spine blocks, and side blocks face it with their -z edge. Everything keeps 1.5 m off the edges,
// so there is always a way round between blocks.
import { EAST, NORTH, SOUTH, STEEP, WEST, type Kit } from './kit.ts';
import { bags, bank, boulder, canopy, car, container, corners, crates, flight, jersey, mudHouse, palm, rubble, shell, tank, tent, truck } from './props.ts';

/** Strip of road along z, with wheel ruts or lane marks. */
export function road(k: Kit, a = -20, b = 20, w = 8): void {
  const done = k.tag('road', { z: (a + b) / 2, w, d: b - a, n: k.look.act });
  const [m, t] = k.look.road, c = (a + b) / 2;
  k.deco(m, 0, 0, c, w, 0.05, b - a, { tint: t });
  if (k.look.act === 1) for (const x of [-1.6, 1.6]) k.deco('sand', x + k.r.cm(-0.3, 0.3), 0.04, c, k.r.cm(0.5, 1.1), 0.04, b - a, { tint: -0.25 });
  else for (let z = a + 3; z < b; z += 8) k.deco('plaster', 0, 0.04, z, 0.18, 0.04, 3, { tint: -0.1 });
  done();
}
export function bend(k: Kit): void {
  const [m, t] = k.look.road;
  road(k, -20, 4);
  const done = k.tag('road', { x: 12, w: 8, d: 16, q: 1, n: k.look.act }); k.deco(m, 12, 0, 0, 16, 0.05, 8, { tint: t }); done();
}
const garden = (k: Kit, x: number, z: number, w: number, d: number) => {
  const done = k.tag('garden', { x, z, w, d });
  k.deco('mud', x, 0, z, w, 0.04, d, { tint: -0.3 });
  for (const s of [-1, 1]) k.put('mud', x, 0, z + s * d / 2, w, 1.15, 0.35, { tint: -0.05 });
  k.put('mud', x - w / 2, 0, z, 0.35, 1.15, d - 0.4, { tint: -0.05 });
  done();
};
/** Awning over a stall with goods under it. */
function stall(k: Kit, x: number, z: number, s: number): void {
  const done = k.tag('stall', { x, z, n: s });
  const t = k.r.pick([-0.35, -0.1, 0.15]);
  k.put('wood', x, 0, z, 1, 0.95, 2.6, { tint: -0.05 });
  for (const e of [-1.4, 1.4]) k.put('wood', x + s * 0.7, 0, z + e, 0.12, 2.3, 0.12);
  k.put('canvas', x - s * 0.1, 2.3, z, 2.1, 0.07, 3.2, { tint: t });
  k.deco('canvas', x + s * 0.94, 2.05, z, 0.05, 0.3, 3.2, { tint: t - 0.1 });
  done();
}

export function marketStreet(k: Kit): void {
  const { r } = k;
  road(k);
  const s = r.cm(-3.5, 3.5);
  for (const side of [-1, 1]) {
    const c = k.at(0, 0, 0, side < 0), m = r.cm(-3.5, 3.5);
    const north = c.at(12.4, 10 + m / 2, 1), south = c.at(12.4, -10 + m / 2, 1);
    // Fronts face the road, so the house's own x runs along it.
    mudHouse(north, { w: 13.4 - m, d: 9, two: side > 0, stair: side > 0 || r.chance(0.5) });
    if (r.chance(0.45)) shell(south, 12.5 + m, 9.5);
    else mudHouse(south, { w: 13.4 + m, d: 9, stair: false });
    stall(c, 5.3, s + side * 7, -1);
    c.slot('spawns', 18.6, m, 0, WEST);
  }
  if (r.chance(0.6)) car(k, r.pick([-1.8, 1.8]), r.cm(-14, 14), 'z'); else truck(k, r.pick([-2, 2]), r.cm(-10, 10), 'z');
  jersey(k, r.pick([-2.2, 2.2]), r.cm(-4, 4), 'x');
  // Cables and shade cloth across the street: hooks for a swing.
  for (const z of [-12, r.cm(-3, 3), 13]) { const done = k.tag('shade', { y: 4.25, z, w: 14, d: 1.8 }); k.deco('canvas', 0, 4.25, z, 14, 0.05, 1.8, { tint: r.pick([-0.3, -0.1, 0.1]) }); done(); k.put('wood', 0, 4.3, z, 16, 0.14, 0.14); k.anchor(0, 4.3, z); }
  k.slot('objectives', r.pick([-5.6, 5.6]), s, 0, NORTH);
  k.route([[0, 9, -18], [6, 10, 0], [0, 9, 18], [-6, 10, 0]]);
  k.slot('cameras', 7.4, 1, 3, WEST);
}

export function villageBend(k: Kit): void {
  const { r } = k;
  bend(k);
  mudHouse(k.at(12, -12, 1), { w: 12, d: 10, two: true });
  mudHouse(k.at(-11.5, r.cm(-12, -9), 3), { w: 13, d: 9, stair: false });
  mudHouse(k.at(r.cm(7, 10), 13, 0), { w: 13, d: 8, stair: r.chance(0.6) });
  // The outer corner: a low yard with palms, so the bend is a place to be seen from.
  garden(k, -11.5, 10.5, 12, 11);
  palm(k, -14, 13); palm(k, -9, 8);
  car(k, -2, 6.5, 'x');
  jersey(k, 6, 3.2, 'x', 2);
  crates(k, -4.6, -14, 3);
  k.slot('spawns', -8, 17.8, 0, SOUTH);
  k.slot('spawns', 18.3, 17, 0, WEST);
  k.slot('loot', -16, 7, 0, EAST);
  k.slot('cameras', 5.6, -5.7, 3, SOUTH);
}

/** Row of houses whose roofs are joined by boards: one stair at the end serves them all. */
export function rooftopRow(k: Kit): void {
  const { r } = k, a = r.cm(8, 9.5), z = -8.5;
  // Low rails, so the boards over the two alleys are one step up from each roof.
  mudHouse(k.at(12.2, z, 0), { w: 9, d: 11, stair: true, rail: 0.3 });
  mudHouse(k.at(0, z + r.cm(-1, 1), 0), { w: a, d: 10, stair: false, rail: 0.3 });
  mudHouse(k.at(-12, z, 0), { w: 9, d: 11, stair: false, two: true, rail: 0.3 });
  for (const [x0, x1] of [[-8.1, 0.6 - a / 2], [a / 2 - 0.6, 8.3]]) k.put('wood', (x0 + x1) / 2, 3.9, z + 2.6, x1 - x0, 0.1, 1.3, { tint: 0.05 });
  const back = r.int(0, 2);
  if (back === 0) { shell(k.at(-10, 11.5, 2), 13, 10); canopy(k, 9, 12, 9, 7, 3, ['canvas', -0.2]); car(k, 9, 12, 'x', false); }
  else if (back === 1) { garden(k, -9, 11, 15, 11); palm(k, -13, 13); palm(k, -7, 10); palm(k, -11, 7.6); crates(k, 8, 9, 3); bags(k, 12, 13, 4, 'x'); }
  else { mudHouse(k.at(-10, 11, 2), { w: 12, d: 9 }); k.pole(4, 12, 9); rubble(k, 11, 12, 1.2); jersey(k, 8, 7, 'z'); }
  k.slot('spawns', 3, 16.5, 0, SOUTH);
  k.slot('spawns', 17.5, 6, 0, SOUTH);
  k.slot('loot', -16, 17.5, 0, EAST);
  k.slot('chassis', 15.5, 17, 0, SOUTH);
}

/** Walled house: rooms round an open court, a gate to the road and two more ways out. */
export function courtyard(k: Kit): void {
  const { r } = k, p = r.pick(k.look.walls), o = { tint: p[1] }, g = r.cm(-5, 5), H = r.pick([2.8, 3.2]);
  const wall = (x0: number, x1: number, z0: number, z1: number) => k.put(p[0], (x0 + x1) / 2, 0, (z0 + z1) / 2, x1 - x0, H, z1 - z0, o);
  wall(-17, g - 2, -17, -16.5); wall(g + 2, 17, -17, -16.5);
  k.put(p[0], g, 3.4, -16.75, 5, 0.5, 0.7, { tint: p[1] - 0.1 });
  for (const s of [-1, 1]) k.put(p[0], g + s * 2.2, 0, -16.75, 0.8, 3.4, 0.8, { tint: p[1] - 0.1 });
  wall(-17, -16.5, -16.5, -3); wall(-17, -16.5, 0, 6);
  wall(16.5, 17, -16.5, 0); wall(16.5, 17, 3, 6);
  mudHouse(k.at(-8.6, 11, 0, true), { w: 14, d: 10, two: r.chance(0.7), p });
  mudHouse(k.at(9.4, 11, 0), { w: 11, d: 9, stair: false, p });
  // Open shed along one side of the court.
  const s = r.pick([-1, 1]);
  k.put(p[0], s * 14, 2.7, -9, 5, 0.25, 11, { tint: p[1] - 0.12 });
  for (const z of [-14, -9, -4]) k.put('wood', s * 11.7, 0, z, 0.25, 2.7, 0.25);
  k.put(p[0], s * 11.8, 0, -11.5, 0.3, 1.2, 4.4, o);
  // Basin in the middle.
  for (const e of [-1, 1]) { k.put('concrete', 0, 0, -5 + e * 1.8, 4, 0.7, 0.4); k.put('concrete', e * 1.8, 0, -5, 0.4, 0.7, 3.2); }
  k.deco('dark', 0, 0, -5, 3.2, 0.3, 3.2, { tint: 0.15 });
  palm(k, -s * 7, -10);
  crates(k, s * 14, -7, 3);
  bags(k, -s * 12, -5.5, 3.6, 'x');
  if (r.chance(0.5)) car(k, -s * 11, -13.5, 'x', false);
  k.anchor(g, 3.9, -16.75); corners(k, -17, 17, -17, 6, H);
  k.slot('spawns', s * 13.5, -11, 0, SOUTH); k.slot('spawns', 0, 17.7, 0, SOUTH);
  k.slot('objectives', 0, -2, 0, SOUTH);
  k.slot('loot', s * 15.3, -14.5, 0, NORTH);
  k.slot('stations', -s * 14.5, 3, 0, SOUTH);
}

/** Cheap ground between busier blocks: palms, garden walls and a well. */
export function grove(k: Kit): void {
  const { r } = k;
  garden(k, -9, -9, 13, 12); garden(k.at(0, 0, 0, true), -10, r.cm(6, 9), 13, 13);
  for (const [x, z] of r.shuffle([[-13, -12], [-7, -7], [-12, -5], [8, 11], [13, 6], [12, 13], [-4, 14], [7, -12]]).slice(0, 5)) palm(k, x, z);
  k.put('concrete', 3, 0, -8, 2.4, 0.9, 2.4, { tint: -0.1 });
  for (const s of [-1, 1]) k.put('wood', 3 + s, 0.9, -8, 0.16, 2, 0.16);
  k.put('wood', 3, 2.8, -8, 2.6, 0.18, 0.3); k.anchor(3, 2.9, -8);
  if (r.chance(0.6)) mudHouse(k.at(-9, 10, r.pick([0, 1])), { w: 8, d: 8 }); else shell(k.at(-9, 10, 0), 11.5, 9);
  boulder(k, 15, -8, 2.2); boulder(k, 12.6, -15, 1.5);
  k.pole(17, 17, 9);
  k.slot('spawns', 3, 1.5, 0, SOUTH); k.slot('loot', -9, -8, 0, NORTH); k.slot('chassis', 16, -2, 0, SOUTH);
}

// ---- wadi
/** Rock island of `tiers` boxes. `bulges` are the x sides that may stick out. Returns the top of the first ledge. */
export function crag(k: Kit, x0: number, x1: number, z0: number, z1: number, h: number, tiers = 3, bulges = [-1, 1], ledge = 0): number {
  const done = k.tag('rock');
  const { r } = k, [m, t] = k.look.rock;
  let a = x0, b = x1, c = z0, d = z1, y = 0, first = 0;
  for (let i = 0; i < tiers; i++) {
    const e = i ? r.cm(h * 0.4, h * 0.65) : h;
    k.put(m, (a + b) / 2, y, (c + d) / 2, b - a, e, d - c, { tint: t + (i % 2 ? 0.1 : -0.02) + r.cm(-0.04, 0.04) });
    // Bulges break the straight foot of the cliff.
    if (i === 0) for (const s of bulges) {
      const w = r.cm(0.25, 0.45) * (d - c), at = r.cm(c + w / 2, d - w / 2);
      k.put(m, s < 0 ? a : b, 0, at, 1.6, r.cm(h * 0.45, h * 0.8), w, { tint: t - 0.06 });
    }
    y += e;
    if (!i) first = y;
    // Each side is either sheer or stepped back, so no two rocks are the same stack. The `ledge` side always steps back.
    const back = (keep: boolean) => (keep || r.chance(0.55) ? r.cm(1.6, 3.4) : r.cm(0.15, 0.5));
    a += back(ledge < 0); b -= back(ledge > 0); c += back(false); d -= back(false);
    if (b - a < 2.5 || d - c < 2.5) break;
  }
  corners(k, x0, x1, z0, z1, first);
  k.anchor((a + b) / 2, y, (c + d) / 2);
  for (let i = 0; i < 3; i++) { const s = r.cm(1.4, 2.6); k.loose(m, r.pick([x0, x1]), s * 0.2, r.cm(z0 + 1, z1 - 1), s, s, s * 0.9, r.int(4, 20), r.int(-4, 4), t - 0.03); }
  done();
  return first;
}
export function canyon(k: Kit): void {
  const { r } = k, cut = r.cm(-3, 3), L = r.cm(6, 8), R = r.cm(6, 8);
  road(k, -20, 20, 6);
  const h: number[] = [];
  for (const [x0, x1] of [[-18.2, -L], [R, 18.2]]) for (const [z0, z1] of [[-18.4, cut - 2.4], [cut + 2.4, 18.4]]) h.push(crag(k, x0, x1, z0, z1, r.pick([4.2, 4.8, 5.4]), r.int(2, 3), x0 < 0 ? [-1] : [1, -1], x0 < 0 ? 1 : -1));
  // Rubble slopes from the side cleft up to two of the ledges.
  const south = r.chance(0.5), i = south ? 0 : 1;
  const run = (h[i] * 15) / 8;
  bank(k, [k.look.rock[0], k.look.rock[1] + 0.1], -L + 0.9, cut + (south ? -2.4 - run : 2.4 + run), south ? NORTH : SOUTH, 1.8, h[i]);
  k.slot('lookouts', -L - 0.7, south ? cut - 3.2 : cut + 3.2, h[i], EAST);
  // Natural arch over the road.
  if (r.chance(0.65)) {
    const z = r.pick([-11, 11]), [m, t] = k.look.rock, n = z < 0 ? [h[0], h[2]] : [h[1], h[3]], y = Math.min(n[0], n[1]);
    const done = k.tag('rock');
    k.put(m, (R - L) / 2, y, z, L + R + 3.4, 1.5, r.cm(3, 5), { tint: t + 0.04 });
    k.loose(m, (R - L) / 2, y + 0.7, z, L + R + 1, 1.7, 2.6, 1, 0, t - 0.04);
    done();
    k.anchor(0, y, z); k.anchor(0, y + 1.5, z);
  }
  boulder(k, r.cm(-2.9, -2.2), r.cm(-16, -6), r.cm(1.6, 2.3)); boulder(k, r.cm(3.4, 4.6), r.cm(5, 16), r.cm(1.6, 2.3)); boulder(k, r.cm(-1, 1), r.cm(-4, 4), 1.7);
  if (r.chance(0.5)) car(k, r.pick([-2, 2]), r.cm(-14, 14), 'z', true); else crates(k, r.pick([-2.6, 3]), cut + 5, 2);
  bags(k, r.pick([-2, 3.4]), cut + r.pick([-4, 4]), 3.4, 'x');
  k.slot('spawns', -14, cut, 0, EAST); k.slot('spawns', 14, cut, 0, WEST);
  k.slot('loot', 17, cut + 0.6, 0, WEST); k.slot('cameras', R - 0.1, cut - 2.6, 3.4, WEST);
  k.slot('objectives', 0, cut + r.pick([-6, 6]), 0, SOUTH);
  k.route([[0, 9, -17], [0, 13, 0], [0, 9, 17]]);
}
export function canyonBend(k: Kit): void {
  const { r } = k;
  bend(k);
  const a = crag(k, -18.2, -7.4, -18.4, 3, r.pick([4.8, 5.4]), 3, [-1], 1);
  crag(k, 7.4, 18.2, -18.4, -7, 4.8, 2);
  crag(k, -14, 1.2, 8.2, 18.2, 4.8, 3); crag(k, 4.6, 18.2, 8.2, 18.2, 4.2, 2);
  bank(k, [k.look.rock[0], k.look.rock[1] + 0.1], -6.4, -a * 15 / 8 + 2, NORTH, 2, a);
  k.slot('lookouts', -8.2, 1.6, a, EAST);
  boulder(k, 4.5, -5, 2.2); boulder(k, -4.4, 5.4, 2.4); boulder(k, 12, 5.6, 1.6);
  truck(k, 11, -2, 'x'); crates(k, -5, -14.5, 2);
  k.slot('spawns', -16.5, 6, 0, EAST); k.slot('spawns', 2.9, 17, 0, SOUTH); k.slot('loot', -16.6, 17, 0, SOUTH);
}
/** Cliff with a passage cut through it and rooms inside, and a stair to the shelf on top. */
export function caves(k: Kit): void {
  const done = k.tag('rock');
  const { r } = k, [m, t] = k.look.rock, o = { tint: t }, H = 3.6;
  // Four rock masses leave a cross of passages; one lid makes them tunnels.
  const w = r.cm(3, 3.8), c = r.cm(-3, 3);
  for (const [x0, x1] of [[-15, c - w / 2], [c + w / 2, 15]]) for (const [z0, z1] of [[-9, -1.6], [1.6, 11]]) {
    const inner = x1 === 15 && z1 === 11;
    if (!inner) { k.put(m, (x0 + x1) / 2, 0, (z0 + z1) / 2, x1 - x0, H - 0.4, z1 - z0, { tint: t + r.cm(-0.05, 0.05) }); continue; }
    // The fourth is hollow: a store room with two doors.
    k.wall(m, 'x', x0, x1, z0 + 0.3, 0, H - 0.4, 0.6, [{ at: x0 + 2.4, w: 1.7, y0: 0, y1: 2.4 }], -1);
    k.wall(m, 'z', z0 + 0.6, z1, x0 + 0.3, 0, H - 0.4, 0.6, [{ at: z1 - 2.4, w: 1.7, y0: 0, y1: 2.4 }], -1);
    k.put(m, (x0 + x1) / 2, 0, z1 - 0.3, x1 - x0, H - 0.4, 0.6, o); k.put(m, x1 - 0.3, 0, (z0 + z1) / 2, 0.6, H - 0.4, z1 - z0, o);
    crates(k, x1 - 3.4, z1 - 2, 3); k.slot('loot', x1 - 1.6, z0 + 2, 0, WEST); k.slot('stations', x1 - 4.5, z0 + 3.6, 0, WEST);
  }
  k.put(m, 0, H - 0.4, 1, 31, 0.4, 21, { tint: t + 0.06 });
  // A broken rim hides the straight edge and gives cover on top.
  for (const [x, z, w, l] of [[-9.5, -9, 8, 1.2], [8, -9.1, 11, 1], [-15.2, 1, 1.3, 13], [-3, 11.2, 14, 1.1], [15.3, 6.6, 1.2, 8]]) k.put(m, x + r.cm(-0.6, 0.6), H - 0.9 - r.cm(0, 1.2), z, w, r.cm(2.1, 3.2), l, { tint: t + r.cm(-0.08, 0.06) });
  // Shelf on top with a second storey of rock.
  crag(k.at(0, 0, 0, false, H), -11, -1.5, 3, 10.4, 3.2, 2);
  k.put(m, 8, H, -7.6, 8, 1.2, 1.2, { tint: t + 0.1 }); k.put(m, -7, H, -8, 6, 1.1, 1.2, { tint: t - 0.04 });
  flight(k, m, 16.4, -6, 0, 1, 1.7, 1.6, t - 0.1);
  k.slot('lookouts', 5, -5.5, H, SOUTH); k.slot('lookouts', 12, 6, H, SOUTH);
  k.pole(4, 16.5, 8);
  for (const [x, z] of [[-12, -14], [9, -13.5], [-6, 15.5]]) boulder(k, x + r.cm(-1, 1), z, r.cm(1.6, 2.8));
  tent(k, -1, -15, 'x', 4.4); bags(k, 4.5, -11.4, 4, 'x');
  corners(k, -15.5, 15.5, -9.5, 11.5, H);
  k.slot('spawns', c, 0, 0, SOUTH); k.slot('spawns', -17.2, 10, 0, SOUTH); k.slot('chassis', 12, 16, 0, SOUTH);
  done();
}
export function wadiCamp(k: Kit): void {
  const { r } = k;
  crag(k, -18.2, -4, 9, 18.2, 4.5, 3); crag(k, 5, 18.2, 10.5, 18.2, 3.6, 2);
  tent(k, -11, -6, 'z'); tent(k, -4, r.cm(-8, -5), 'z'); tent(k, -11, 3.2, 'x');
  k.put('metal', 9, 0, 1, 0.4, 13, 0.4, { tint: -0.2 });
  for (const y of [5, 9, 12.4]) k.deco('metal', 9, y, 1, 1.4, 0.14, 1.4, { tint: -0.1 });
  k.anchor(9, 12.8, 1); k.anchor(9, 6, 1);
  container(k, 13, -3, 'z', 0, true); container(k, 9.4, -13, 'x');
  bank(k, ['sand', -0.1], 17.5, -13, WEST, 2.2, 2.7);
  k.slot('lookouts', 8.4, -13, 2.7, SOUTH);
  bags(k, -8, -15, 5, 'x'); bags(k, 1.6, -13, 4, 'z'); crates(k, 4, 3, 3); boulder(k, 1.5, 7.5, 2);
  car(k, r.cm(-1, 3), -3, 'z', false);
  k.slot('spawns', -1, 4.5, 0, SOUTH); k.slot('spawns', 16.4, 6, 0, SOUTH); k.slot('spawns', 0, 16, 0, SOUTH);
  k.slot('objectives', 7, -4, 0, SOUTH); k.slot('loot', 13, -3, 0.12, SOUTH); k.slot('stations', -15.5, -1, 0, EAST);
}

// ---- depot
export function fuelStop(k: Kit): void {
  const { r } = k;
  road(k);
  const s = k.at(0, 0, 0, r.chance(0.5));
  s.deco('concrete', 11, 0, -4, 13, 0.04, 26, { tint: -0.3 });
  canopy(s, 10, -6, 10, 14, 4.8, ['metal', 0.15]);
  for (const z of [-10, -2]) { s.put('concrete', 10, 0, z, 1.6, 0.2, 5, { tint: 0.1 }); for (const e of [-1.2, 1.2]) s.put('metal', 10, 0.2, z + e, 0.7, 1.7, 1.1, { tint: 0.1 }); }
  mudHouse(s.at(11.6, 11.6, 1), { w: 13, d: 9, stair: true });
  s.put('metal', 5.6, 0, -17, 0.35, 7, 0.35); s.put('metal', 5.6, 5.2, -17, 0.3, 1.8, 3, { tint: 0.2 }); s.anchor(5.6, 7, -17);
  shell(s.at(-12, -11, 3), 13, 10);
  container(s, -7.6, 3.5, 'z'); container(s, -11.6, 4.2, 'z', 0, true); container(s, -9.4, 13.4, 'x'); container(s, -9.4, 13.4, 'x', 2.7);
  truck(k, r.pick([-2, 2]), r.cm(6, 13), 'z', true); car(s, 7.2, -10, 'z'); jersey(k, r.pick([-2.4, 2.4]), r.cm(-14, -4), 'x');
  crates(s, -15.5, 9, 3);
  s.slot('spawns', 17.6, -13, 0, WEST); s.slot('spawns', -16.6, 0.6, 0, EAST); s.slot('spawns', -13.6, 17.4, 0, EAST);
  s.slot('objectives', 7.2, 0.8, 0.04, WEST); s.slot('loot', -11.6, 4.2, 0.12, SOUTH); s.slot('cameras', 5.3, 0.8, 4.6, WEST); s.slot('chassis', 17, 2.4, 0, WEST);
  k.route([[0, 8, -17], [14, 10, 0], [0, 8, 17], [-14, 10, 0]]);
}
/** Road between warehouses with a pipe bridge overhead. */
export function pumpStreet(k: Kit): void {
  const { r } = k;
  road(k);
  const s = k.at(0, 0, 0, r.chance(0.5)), t = r.pick([-0.35, -0.1, 0.1]);
  // Warehouse: big doors at both ends, a gallery inside.
  hall(s.at(12.5, r.cm(-5, 5)), 11, 22, 6, t);
  for (const x of [-6.4, 6]) s.put('metal', x, 0, -15.5, 0.6, 6, 0.6, { tint: -0.3 });
  for (const [x, z] of [[-6.4, 1.5]]) s.put('metal', x, 0, z, 0.6, 6, 0.6, { tint: -0.3 });
  for (let i = 0; i < 3; i++) s.put('metal', 0, 6, -16.2 + i * 0.7, 36, 0.5, 0.5, { tint: r.pick([-0.3, 0.05, 0.2]) });
  s.anchor(0, 6, -15.5); s.anchor(-12, 6, -15.5);
  tank(s, -13, -8, 3.2, 0, 5.2, 0.05); tank(s, -13, 0.5, 3.2, 0, 5.2, -0.05);
  s.put('metal', -13, 5.2, -3.8, 1.4, 0.14, 5.4, { tint: -0.3 });
  flight(s, 'metal', -8.9, -4.2 - 5.5, 0, 1, 1.4, 0, -0.35); s.put('metal', -9.2, 3.45, -4.4, 2.6, 0.15, 2.6, { tint: -0.3 });
  s.put('metal', -8.2, 0, -3.4, 0.3, 3.45, 0.3, { tint: -0.3 }); s.put('metal', -10.2, 0, -3.4, 0.3, 3.45, 0.3, { tint: -0.3 });
  s.slot('lookouts', -9.2, -4, 3.6, EAST);
  s.put('concrete', -7.2, 0, 7, 0.4, 1.2, 9, { tint: -0.1 }); s.put('concrete', -13, 0, 6.6, 7, 1.2, 0.4, { tint: -0.1 });
  mudHouse(s.at(-12.4, 13.6, 2), { w: 10, d: 7.4, stair: false });
  truck(k, r.pick([-2, 2]), r.cm(-9, 9), 'z', r.chance(0.7)); jersey(k, r.pick([-2, 2]), r.pick([-12, 12]), 'x'); crates(s, -5, 13, 2);
  s.slot('spawns', -17.4, -14, 0, EAST); s.slot('spawns', -9.5, 8.8, 0, EAST); s.slot('objectives', -5.4, 2.8, 0, EAST); s.slot('cameras', -6.4, 1, 4, EAST);
  k.route([[0, 9, 18], [0, 9, -18]]);
}
/** Large shed centred on the origin, `w` by `d`, doors at both z ends and one on the -x side, with a gallery and stairs. */
export function hall(k: Kit, w: number, d: number, h: number, tint: number): void {
  const done = k.tag('hall', { w, h, d });
  const X = w / 2, Z = d / 2, o = { tint };
  k.put('concrete', 0, 0, 0, w, 0.06, d, { tint: -0.3 });
  for (const z of [-Z + 0.15, Z - 0.15]) k.wall('metal', 'x', -X, X, z, 0, h, 0.3, [{ at: k.r.cm(-1.5, 0.5), w: 4, y0: 0, y1: 3.6 }]);
  k.wall('metal', 'z', -Z + 0.3, Z - 0.3, -X + 0.15, 0, h, 0.3, [{ at: k.r.cm(-3, 3), w: 1.6, y0: 0, y1: 2.4 }, { at: -Z + 4, w: 3, y0: 3.9, y1: 5 }, { at: Z - 4, w: 3, y0: 3.9, y1: 5 }]);
  k.put('metal', X - 0.15, 0, 0, 0.3, h, d - 0.6, o);
  k.put('metal', 0, h, 0, w + 0.4, 0.3, d + 0.4, { tint: tint - 0.15 });
  for (let z = -Z + 3; z < Z - 1; z += 5) k.deco('metal', 0, h - 0.4, z, w - 0.5, 0.35, 0.25, { tint: -0.4 });
  for (let z = -Z + 2; z < Z; z += 4) k.deco('metal', -X - 0.02, 0, z, 0.16, h, 0.3, { tint: tint - 0.2 });
  // Gallery along the closed side.
  flight(k, 'metal', X - 1.1, -Z + 1.6, 0, 1, 1.4, 0, -0.35);
  const g = -Z + 1.6 + 4.08;
  k.put('metal', X - 1.35, FLOOR, (g + Z - 0.3) / 2, 2.1, 0.15, Z - 0.3 - g, { tint: -0.3 });
  k.put('metal', X - 2.35, 3.6, (g + Z + 1.2) / 2, 0.08, 1, Z - 1.8 - g, { tint: -0.35 });
  for (const z of [g + 1, Z - 1]) k.put('metal', X - 2.3, 0, z, 0.2, FLOOR, 0.2, { tint: -0.35 });
  crates(k, -X + 1.8, 4, 3); container(k, -X + 2.2, -Z + 6.6, 'z');
  k.slot('loot', X - 1.2, Z - 1.2, 3.6, SOUTH); k.slot('loot', -X + 1.4, Z - 1.4, 0.06, SOUTH); k.slot('spawns', 0, 1, 0.06, SOUTH);
  corners(k, -X, X, -Z, Z, h + 0.3);
  done();
}
const FLOOR = 3.45;
export function tankFarm(k: Kit): void {
  const { r } = k, R = r.cm(5, 5.8), H = r.pick([6, 6.6, 7.2]), t = r.cm(-0.1, 0.2);
  tank(k, -10.5, -9, R, 0, H, t); tank(k, 10.5, -9 + r.cm(-1, 1), R, 0, H, t - 0.05);
  tank(k, r.cm(-10, -6), 10, R + 0.5, 0, H, t + 0.05);
  // Low bund wall with gaps on every side.
  for (const [x, z, l, a] of [[-11.5, -17.6, 12, 'x'], [11, -17.6, 13, 'x'], [-17.8, 0, 16, 'z'], [17.8, -4, 18, 'z'], [-6, 1, 8, 'x'], [2, 17.4, 14, 'x']] as const)
    k.put('concrete', x, 0, z, a === 'x' ? l : 0.45, 1.2, a === 'x' ? 0.45 : l, { tint: -0.15 });
  // Stair tower between the front tanks and a walkway over both.
  const z = 3.4 - (H * 4) / 3 - 0.9;
  k.ramp('metal', -0.1, 0, 3.4, SOUTH, 1.5, H, STEEP, 0.16, -0.35);
  k.put('metal', 0, H - 0.15, z, 21 - 1.5 * R, 0.15, 1.8, { tint: -0.3 });
  k.put('metal', 0, H, z - 0.86, 21 - 1.6 * R, 1.05, 0.08, { tint: -0.4 });
  for (const s of [-1.2, 1.2]) { k.put('metal', s, 0, z, 0.25, H - 0.15, 0.25, { tint: -0.4 }); k.put('metal', s * 0.55 - 0.1, 0, 3.4 - (H * 2) / 3, 0.16, H / 2 - 0.2, 0.16, { tint: -0.4 }); }
  k.slot('lookouts', -1.5, z, H, SOUTH);
  // Pipes along the ground: low cover that leads to the pump house.
  for (const x of [3.4, 4.2]) k.put('metal', x, 0.35, 8, 0.45, 0.45, 15, { tint: x > 4 ? 0.1 : -0.3 });
  for (const q of [2, 8, 14]) k.put('concrete', 3.8, 0, q, 1.6, 0.4, 0.5);
  mudHouse(k.at(12.4, 10, 1), { w: 9, d: 8, stair: true, p: ['concrete', -0.05] });
  crates(k, 14, 2, 3); bags(k, -3, -15, 4, 'x');
  k.slot('spawns', 1.5, 12, 0, SOUTH); k.slot('spawns', -16, 3, 0, EAST); k.slot('spawns', 8, 1, 0, SOUTH);
  k.slot('objectives', 0.4, -14.4, 0, SOUTH); k.slot('loot', -15.6, 16.4, 0, SOUTH); k.slot('stations', 16.4, 16.4, 0, WEST);
  k.slot('cameras', 6.8, 5.6, 3.4, SOUTH);
}
export function refinery(k: Kit): void {
  const { r } = k, steel = { tint: -0.3 };
  // Pipe rack across the front.
  for (const x of [-15, -5, 5, 15]) for (const z of [-15, -12]) k.put('metal', x, 0, z, 0.4, 5.6, 0.4, steel);
  for (const x of [-15, -5, 5, 15]) k.put('metal', x, 5.2, -13.5, 0.4, 0.4, 3.6, steel);
  for (let i = 0; i < 4; i++) k.put('metal', 0, 5.6, -14.8 + i * 0.85, 33, r.pick([0.4, 0.55]), 0.5, { tint: r.pick([-0.35, -0.1, 0.15, 0.25]) });
  for (const x of [-10, 0, 10]) k.anchor(x, 5.6, -13.5);
  // Two-level steel frame with stairs, open on all sides.
  const side = r.pick([-1, 1]), c = k.at(side * 9, 2);
  for (const x of [-6, 0, 6]) for (const z of [-5, 5]) c.put('metal', x, 0, z, 0.45, 9.4, 0.45, steel);
  c.put('metal', 0.9, 3.45, 0, 11.2, 0.15, 11, { tint: -0.2 });
  c.put('metal', -0.9, 7.05, 0, 11.2, 0.15, 11, { tint: -0.25 });
  flight(c, 'metal', -5.5, -4, 0, 1, 1.3, 1.2, -0.4);
  c.ramp('metal', 5.5, 3.6, 4.7, SOUTH, 1.3, 3.6, STEEP, 0.16, -0.4);
  c.put('metal', 5.5, 7.05, -0.9, 1.4, 0.15, 1.7, { tint: -0.3 });
  for (const s of [-1, 1]) { c.put('metal', 0.9, 3.6, s * 5.45, 11, 1, 0.08, steel); c.put('metal', -0.9, 7.2, s * 5.45, 11, 1, 0.08, steel); }
  tank(c, -0.8, 1.6, 1.5, 0.05, 3.3, 0.1); c.put('metal', 1, 3.6, -2.6, 3, 1.3, 1.4, { tint: 0.1 }); c.put('metal', -3, 7.2, 2, 2.4, 1.6, 2, { tint: 0 });
  c.slot('lookouts', -4, -4, 7.2, SOUTH); c.slot('loot', 3, 3.6, 3.6, SOUTH);
  corners(c, -6, 6, -5, 5, 9.4);
  // Tall columns and a furnace with its chimney.
  const o = k.at(0, 0, 0, r.chance(0.5));
  tank(o, r.cm(-1, 1), 14, 1.7, 0, 15, 0.1); tank(o, 4.6, 14, 1.3, 0, 11, -0.1);
  o.put('concrete', 13, 0, 13.5, 7, 5, 6, { tint: -0.2 }); o.put('mud', 14.5, 5, 14, 2, 11, 2, { tint: -0.35 }); o.deco('concrete', 14.5, 15.4, 14, 2.3, 0.5, 2.3); o.anchor(14.5, 15.8, 14);
  o.put('metal', 7.5, 3.4, 14, 5, 0.5, 0.5, { tint: 0.15 });
  mudHouse(o.at(-11.5, 14, 2), { w: 9, d: 7, stair: false, p: ['concrete', -0.12] });
  container(k, -side * 14, r.cm(-4, 2), 'z', 0, r.chance(0.5)); if (r.chance(0.7)) container(k, -side * 7, r.cm(0, 3), 'x');
  bags(k, 0, -9.6, 4, 'x'); crates(k, -2.2, -6.6, 2); jersey(k, r.pick([-10, 10]), -9.4, 'x', 2);
  k.slot('spawns', 0.4, 9.4, 0, SOUTH); k.slot('spawns', -17.6, 9.4, 0, EAST); k.slot('spawns', 17.4, 9, 0, WEST); k.slot('objectives', 0, -5, 0, SOUTH);
  k.slot('cameras', 0, -15.2, 5, SOUTH);
}
