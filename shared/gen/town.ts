// Ruined town blocks: streets, square, apartments, rail yard, factory. Same conventions as desert.ts.
import { bend, hall, road } from './desert.ts';
import { EAST, NORTH, SOUTH, STEEP, WEST, type Kit } from './kit.ts';
import { FL, apc, bags, bank, bareTree, canopy, car, container, corners, crates, flight, hulk, jersey, lamp, rubble, shell, tank, tower, townHouse, truck } from './props.ts';

const walks = (k: Kit, x: number, a = -20, b = 20) => { for (const s of [-1, 1]) k.put('concrete', s * x, 0, (a + b) / 2, 2.4, 0.15, b - a, { tint: -0.12 }); };

export function townStreet(k: Kit): void {
  const { r } = k;
  road(k); walks(k, 5.2);
  // One tall house, one lower, one shell and one blind block, dealt out over the four corners.
  const lots = r.shuffle([0, 1, 2, 3]);
  lots.forEach((kind, i) => {
    const c = k.at(0, 0, i > 1 ? 2 : 0, i % 2 === 1), m = r.cm(-1, 1.5), lot = c.at(12.2 + r.cm(-0.3, 0.6), 10.2 + m / 2, 1);
    if (kind === 0) townHouse(lot, { w: 13.4 - m, d: 10.4, floors: 3, roof: 'flat' });
    else if (kind === 1) townHouse(lot, { w: 13 - m, d: 9.6, floors: 2, roof: 'gable' });
    else if (kind === 2) shell(lot, 13.6 - m, 10.4);
    else hulk(lot, 12.6 - m, r.pick([8, 11.2, 14.6]), 9.6);
  });
  rubble(k, r.pick([-5.5, 5.5]), r.cm(-3, 3), 1.5);
  car(k, r.pick([-2.2, 2.2]), r.cm(-16, -7), 'z', true); if (r.chance(0.5)) truck(k, r.pick([-2.2, 2.2]), r.cm(4, 14), 'z'); else apc(k, r.pick([-2, 2]), r.cm(5, 14), 'z');
  jersey(k, r.pick([-2, 2]), r.cm(-2, 2), 'x', 2); bags(k, r.pick([-5, 5]), r.pick([-9, 9]), 2.4, 'x');
  for (const s of [-1, 1]) { lamp(k, s * 4.4, s * -5.5, -s); bareTree(k, s * 5.4, s * 2.6); }
  // A tram wire down the street with cross wires to swing from.
  for (const z of [-13, 0, 13]) { k.deco('dark', 0, 6.3, z, 14.4, 0.07, 0.07); k.anchor(0, 6.3, z); }
  k.deco('dark', 0, 6.2, 0, 0.06, 0.06, 40);
  k.slot('spawns', 17.8, 1.6, 0, WEST); k.slot('spawns', -17.8, -1.6, 0, EAST); k.slot('objectives', r.pick([-5.4, 5.4]), 5, 0.15, SOUTH); k.slot('loot', 13, -0.4, 0, WEST); k.slot('cameras', 4.4, -5.1, 5.4, SOUTH);
  k.route([[0, 11, -17], [0, 9, 0], [0, 11, 17]]);
}
export function townBend(k: Kit): void {
  const { r } = k;
  bend(k);
  townHouse(k.at(12.2, -12.2, 1), { w: 12.4, d: 10.4, floors: 3, roof: 'flat' });
  shell(k.at(-11.4, -11, 3), 14, 10);
  hulk(k.at(9.4, 13, 0), 15, r.pick([8, 11.2]), 8.4);
  // The outer corner opens into a small green with benches and a kiosk.
  k.deco('mud', -11, 0, 10.6, 13, 0.04, 14, { tint: -0.45 });
  for (const [x, z] of [[-15, 6], [-8, 15], [-14, 15]]) bareTree(k, x, z);
  k.put('concrete', -11, 0, 4, 11, 1.15, 0.4, { tint: -0.15 }); k.put('concrete', -4.4, 0, 12, 0.4, 1.15, 9, { tint: -0.15 });
  kiosk(k.at(-10.4, 10, r.int(0, 3)));
  car(k, 2, -4, 'x', true); jersey(k, -2, -13, 'x', 2); rubble(k, 3, 6, 1.4); truck(k, 14, 2, 'x'); lamp(k, 5, -4.9, -1); bags(k, 7.6, -2.6, 2.6, 'z');
  k.slot('spawns', -6.4, 17.6, 0, SOUTH); k.slot('spawns', 18.4, 7, 0, WEST); k.slot('loot', -17, 11, 0, EAST); k.slot('chassis', -16.6, 17.4, 0, SOUTH); k.slot('cameras', 5, -5.4, 5.6, SOUTH);
}
function kiosk(k: Kit): void {
  const done = k.tag('kiosk');
  k.wall('wood', 'x', -1.8, 1.8, -1.4, 0, 2.5, 0.16, [{ at: 0, w: 2, y0: 1, y1: 2.1 }]);
  for (const s of [-1, 1]) k.put('wood', s * 1.72, 0, 0, 0.16, 2.5, 2.6);
  k.put('metal', 0, 2.5, 0, 4.4, 0.16, 3.8, { tint: -0.25 });
  done();
}
/** Open square: basin, arcades on two sides, tram stop, and cover enough to cross it. */
export function square(k: Kit): void {
  const { r } = k, s = k.at(0, 0, 0, r.chance(0.5));
  k.deco('concrete', 0, 0, 0, 37, 0.02, 37, { tint: -0.25 });
  // The road passes on one side of the basin.
  road(k);
  arcade(s.at(13, -8.6, 1), 17); arcade(s.at(-13, 8, 3), 18);
  townHouse(s.at(12.4, 11, 1), { w: 13, d: 10, floors: 2, roof: r.pick(['gable', 'flat'] as const) });
  shell(s.at(-12, -11.6, 3), 12, 10);
  // Round basin with a broken column.
  for (const e of [-1, 1]) { s.put('concrete', 0, 0, e * 2.4, 4, 0.75, 0.5, { tint: -0.05 }); s.put('concrete', e * 2.4, 0, 0, 0.5, 0.75, 4, { tint: -0.05 }); for (const f of [-1, 1]) s.put('concrete', e * 1.9, 0, f * 1.9, 0.7, 0.75, 0.7, { tint: -0.05 }); }
  s.put('concrete', 0, 0, 0, 1.5, 1.3, 1.5, { tint: -0.1 }); s.put('concrete', 0, 1.3, 0, 0.9, 3.4, 0.9, { tint: 0 }); s.loose('concrete', 1.6, 1, 3.4, 0.9, 0.9, 3.4, 5, 2, -0.05); s.anchor(0, 4.7, 0);
  k.deco('dark', 0, 0, 0, 4.2, 0.3, 4.2, { tint: 0.2 });
  jersey(s, 5.6, -13, 'x', 2); bags(s, -5.4, -4.5, 3.6, 'x'); bags(s, 5.6, 4.4, 3.6, 'x'); apc(s, -4.8, 13.4, 'x'); car(s, 3, -8.4, 'x', true); car(s, -3, 7.4, 'z', true);
  for (const [x, z] of [[-6.6, 1], [6.6, -2.6], [5, 15.6], [-5.6, -14.6]]) bareTree(s, x, z);
  for (const e of [-1, 1]) lamp(s, e * 6.4, e * -8, -e);
  s.slot('spawns', 17.8, 2.2, 0, WEST); s.slot('spawns', -17.6, -3, 0, EAST); s.slot('spawns', -13, 17.8, 0, SOUTH);
  s.slot('objectives', 3.4, 1.4, 0, SOUTH); s.slot('loot', -16.8, 13, 0, EAST); s.slot('cameras', -8.6, 8, 3.6, EAST); s.slot('stations', 14.6, -9, 0, WEST); s.slot('chassis', -10.6, 1.4, 0, EAST);
  k.route([[-14, 9, -14], [14, 11, -14], [14, 9, 14], [-14, 11, 14]]);
}
/** Covered walk with columns towards -z and rooms' blind wall behind, stairs to its roof at the +x end. */
function arcade(k: Kit, w: number): void {
  const done = k.tag('arcade', { w });
  const p = k.r.pick(k.look.walls), X = w / 2, L = w - 6.4;
  k.put(p[0], -X + L / 2, 0, 3.4, L, FL - 0.3, 0.5, { tint: p[1] });
  for (let i = 0; i <= 3; i++) k.put(p[0], -X + 0.4 + (i * (L - 0.8)) / 3, 0, -3, 0.7, FL - 0.3, 0.7, { tint: p[1] + 0.05 });
  k.put('concrete', -X + L / 2, FL - 0.3, 0.2, L + 0.2, 0.3, 7.2, { tint: -0.15 });
  k.put(p[0], -X + L / 2, FL, -3.25, L, 1, 0.3, { tint: p[1] });
  k.put(p[0], -X + 0.15, FL, 0.3, 0.3, 1, 6.6, { tint: p[1] });
  bank(k, ['rubble', -0.05], X - 1.5, 1.6, WEST, 2.6, FL, STEEP);
  corners(k, -X, -X + L, -3.4, 3.8, FL);
  k.slot('lookouts', -X + 2, -2.2, FL, SOUTH);
  done();
}
/** Long block of flats: the middle is torn open and its floors slope down as a way up. */
export function apartment(k: Kit): void {
  const { r } = k, p = r.pick(k.look.walls), z = -9.6;
  townHouse(k.at(-11, z, 0), { w: 13, d: 10.6, floors: 3, roof: 'flat', p });
  townHouse(k.at(12.6, z, 0, true), { w: 11, d: 10.6, floors: 2, roof: 'flat', p });
  // Torn bay between the two: a fallen floor to walk up, a stump of the one above.
  k.put('concrete', 1.3, FL - 0.3, -13.2, 11.8, 0.3, 3.4, { tint: -0.3 }); k.ramp('concrete', 1.4, 0, -6.6, SOUTH, 4, FL, STEEP, 0.3, -0.2);
  k.put(p[0], -3.2, 0, -13.4, 0.5, FL - 0.3, 2.6, { tint: p[1] }); k.put(p[0], 5.6, 0, -13.4, 0.5, FL - 0.3, 2.6, { tint: p[1] });
  k.put(p[0], -1.6, FL, -14.6, 5, 2.4, 0.4, { tint: p[1] }); k.put(p[0], 3.4, FL, -14.6, 3, 1.1, 0.4, { tint: p[1] });
  rubble(k, 4.8, -6.4, 1.3); rubble(k, -2.4, -9, 1.1);
  // Courtyard behind: sheds, drying frames, a playground wall.
  const back = r.int(0, 1);
  if (back) { shell(k.at(-9.6, 11.4, 2), 14, 9.6); container(k, 6, 9, 'z'); container(k, 9.2, 9.6, 'z', 0, true); }
  else { canopy(k, -9, 11, 13, 7, 2.9, ['metal', -0.2]); car(k, -12, 11, 'z'); car(k, -7, 11.4, 'z', true); hulk(k.at(10.4, 12.6), 11, 4.6, 7); }
  k.put('concrete', 1, 0, 4, 9, 1.2, 0.4, { tint: -0.1 }); k.put('concrete', -14, 0, 1.6, 6, 1.2, 0.4, { tint: -0.1 });
  for (const x of [-3, 13.6]) bareTree(k, x, 5 + r.cm(-1, 1)); lamp(k, 2, 16.4);
  k.slot('spawns', 0.6, 14, 0, SOUTH); k.slot('spawns', 16.6, 6, 0, SOUTH); k.slot('spawns', -17.4, 4.6, 0, SOUTH); k.slot('lookouts', -1, -13, FL, SOUTH);
  k.slot('objectives', 3, 1, 0, SOUTH); k.slot('loot', 1.4, -13.6, 0, NORTH); k.slot('chassis', 17, 17.4, 0, SOUTH); k.slot('stations', -7, 3.4, 0, SOUTH);
}

// ---- railway
export function boxcar(k: Kit, x: number, z: number, open: boolean): void {
  const c = k.at(x, z), t = k.r.pick([-0.4, -0.15, 0.05]), o = { tint: t }, done = c.tag('boxcar', { n: Number(open), tint: t });
  for (const s of [-4, 4]) c.put('dark', 0, 0, s, 2, 0.85, 2.2, { tint: -0.1 });
  c.put('metal', 0, 0.85, 0, 2.9, 0.25, 12, { tint: -0.4 });
  if (open) {
    for (const s of [-1, 1]) for (const e of [-1, 1]) c.put('wood', s * 1.38, 1.1, e * 3.75, 0.14, 2.5, 4.5, o);
    for (const e of [-1, 1]) c.put('wood', 0, 1.1, e * 5.93, 2.62, 2.5, 0.14, o);
    c.put('metal', 0, 3.6, 0, 3, 0.14, 12.1, { tint: -0.3 });
  } else { c.put('wood', 0, 1.1, 0, 2.9, 2.5, 12, o); c.put('metal', 0, 3.6, 0, 2.2, 0.35, 11.8, { tint: -0.3 }); }
  corners(c, -1.4, 1.4, -6, 6, 3.6);
  done();
}
/** Tracks along local z at each x. */
export function tracks(k: Kit, xs: number[]): void {
  for (const x of xs) {
    const done = k.tag('track', { x });
    k.deco('rubble', x, 0, 0, 3.4, 0.03, 40, { tint: -0.35 });
    for (const s of [-0.72, 0.72]) k.deco('metal', x + s, 0.05, 0, 0.09, 0.14, 40, { tint: 0.1 });
    for (let z = -18; z < 20; z += 4) k.deco('wood', x, 0.02, z, 2.5, 0.08, 0.3, { tint: -0.25 });
    done();
  }
}
export function railCross(k: Kit): void {
  const { r } = k, c = k.at(0, 0, 1);
  road(k);
  tracks(c, [-4, 1, 6]);
  boxcar(c, -4, r.cm(-13.6, -12.6), true); boxcar(c, 1, r.cm(12.6, 13.6), r.chance(0.5)); boxcar(c, 6, r.cm(-13.6, -11), r.chance(0.7));
  // Footbridge over the lines beside the road: stairs at both ends.
  const b = k.at(8, 0);
  for (const s of [-1, 1]) {
    const e = b.at(0, 0, s > 0 ? 0 : 2);
    e.put('concrete', 0, 0, 9.6, 2.3, FL + 1.6, 1.9, { tint: -0.2 });
    bank(e, ['concrete', -0.2], 0, 18.2, SOUTH, 2.1, FL + 1.8, STEEP);
  }
  b.put('metal', 0, FL + 1.65, 0, 2.2, 0.15, 22, { tint: -0.3 });
  for (const s of [-1, 1]) b.put('metal', s * 1.05, FL + 1.8, 0, 0.08, 1.05, 21.8, { tint: -0.35 });
  b.anchor(0, FL + 1.65, 0); b.slot('lookouts', 0, 1, FL + 1.8, SOUTH);
  // Signal gantry and crossing keeper's house.
  for (const z of [-8.6, 8.8]) k.put('metal', -8, 0, z, 0.35, 7.4, 0.35, { tint: -0.3 });
  k.put('metal', -8, 7, 0, 0.35, 0.4, 17.8, { tint: -0.3 }); k.anchor(-8, 7, 0); k.anchor(-8, 7, -6);
  for (const z of [-4, 1.6, 5.6]) k.deco('dark', -8, 6.1, z, 0.3, 0.9, 0.5);
  for (const s of [-1, 1]) { k.put('metal', s * 4.8, 0, s * 10, 0.3, 1.2, 0.3); k.put('wood', s * 2.6, 0.95, s * 10, 4, 0.14, 0.14, { tint: 0.4 }); }
  townHouse(k.at(-13, 14, 2), { w: 10, d: 8, floors: 2, roof: 'gable' }); shell(k.at(-12.6, -14, 0), 11.4, 8.4);
  car(k, 1.6, 5.8, 'z', true); jersey(k, -2.2, -14.4, 'x'); crates(k, 14.4, 12.6, 3); bags(k, 14, -11.6, 4, 'x'); rubble(k, 3, -16, 1.1); truck(k, 2, 15.4, 'z');
  c.slot('spawns', 3.4, 16, 0, SOUTH); c.slot('spawns', -1.5, -17, 0, NORTH); k.slot('spawns', 14, 16, 0, SOUTH); k.slot('spawns', -5.6, 17.8, 0, SOUTH);
  k.slot('objectives', -5.6, 0, 0, SOUTH); k.slot('loot', 16.6, -15.6, 0, WEST); k.slot('chassis', -17.6, 9, 0, EAST); k.slot('cameras', -7.7, 8.2, 5, SOUTH);
  k.route([[-17, 9, 0], [0, 11, 0], [17, 9, 0]]);
}
/** Yard beside the crossing: more lines, a platform with a long roof, and a gantry crane. */
export function railYard(k: Kit): void {
  const { r } = k;
  // Lines match the crossing whichever side of it this yard is on.
  tracks(k, [-6, -1, 4]);
  const far = r.shuffle([-6, -1, 4]);
  boxcar(k, far[0], r.cm(-13, -11), true); boxcar(k, far[1], r.cm(-1.6, 1.6), r.chance(0.6)); boxcar(k, far[2], r.cm(10, 13), true); if (r.chance(0.6)) boxcar(k, far[0], 9, false);
  // Platform, one step up, under its roof.
  k.put('concrete', 11.5, 0, 0, 6.4, 0.3, 32, { tint: -0.05 }); k.put('concrete', 11.5, 0.3, 2, 6, 0.3, 27, { tint: -0.08 });
  for (const z of [-9, 0, 9]) k.put('metal', 11.5, 0.6, z, 0.4, 3.2, 0.4, { tint: -0.3 });
  k.put('metal', 11.5, 3.8, 0, 6.6, 0.2, 24, { tint: -0.1 }); corners(k, 8.4, 14.6, -12, 12, 3.9);
  crates(k, 12.8, 4, 3, 0.6); k.put('wood', 12.6, 0.6, -4.6, 0.6, 0.9, 3); bags(k, 9.4, -14.6, 3, 'x');
  k.put('concrete', 16.9, 0, -8, 0.4, 3, 17, { tint: -0.2 }); k.put('concrete', 16.9, 0, 11, 0.4, 3, 13, { tint: -0.2 });
  // Gantry crane over the lines.
  const z = r.cm(-6, 6);
  for (const x of [-9.2, 7]) for (const s of [-1.6, 1.6]) k.put('metal', x, 0, z + s, 0.45, 9, 0.45, { tint: 0.25 });
  for (const s of [-1.6, 1.6]) k.put('metal', -1.1, 9, z + s, 17.6, 0.7, 0.5, { tint: 0.2 });
  k.put('metal', r.cm(-6, 4), 8.6, z, 1.6, 0.5, 3.6, { tint: -0.2 });
  for (const x of [-8, -1, 6]) k.anchor(x, 9, z);
  container(k, -13.6, -6, 'z'); container(k, -13.6, -6, 'z', 2.7); container(k, -13.8, 1.4, 'z', 0, true); container(k, -14.6, 9.4, 'x');
  bank(k, ['rubble', -0.1], -17.05, 14.6, EAST, 1.9, 2.7); k.put('concrete', -11.4, 0, 14.6, 1.6, 2.7, 2.4, { tint: -0.2 }); lamp(k, -10.4, -15);
  k.slot('lookouts', -11.4, 14.4, 2.7, SOUTH);
  k.slot('spawns', -10.6, 5.6, 0, SOUTH); k.slot('spawns', 11, 17.6, 0, SOUTH); k.slot('spawns', 18.4, 2, 0, WEST); k.slot('objectives', 9.8, 1.6, 0.6, WEST);
  k.slot('loot', -13.8, 1.4, 0.12, SOUTH); k.slot('chassis', -17.6, -14, 0, SOUTH); k.slot('stations', 14, -1, 0.6, WEST);
}

export function factory(k: Kit): void {
  const { r } = k, w = 26, d = 19, h = 8.4, z0 = -4, t = r.pick([-0.35, -0.15]), X = w / 2, Z = d / 2, c = k.at(-4.4, z0);
  c.put('concrete', 0, 0, 0, w, 0.06, d, { tint: -0.35 });
  const wide = (at: number) => ({ at, w: 4, y0: 0, y1: 3.6 }), small = (at: number) => ({ at, w: 1.6, y0: 0, y1: 2.4 }), high = (at: number) => ({ at, w: 5, y0: 4.4, y1: 6.8 });
  const done = c.tag('factory', { w, h, d });
  c.wall('mud', 'x', -X, X, -Z + 0.2, 0, h, 0.4, [wide(-7 + r.cm(-1, 1)), high(0.5), small(8)]);
  c.wall('mud', 'x', -X, X, Z - 0.2, 0, h, 0.4, [small(-9), high(-2), wide(7)]);
  c.wall('mud', 'z', -Z + 0.4, Z - 0.4, -X + 0.2, 0, h, 0.4, [wide(r.cm(-1, 3))]);
  c.wall('mud', 'z', -Z + 0.4, Z - 0.4, X - 0.2, 0, h, 0.4, [small(-6.4), high(3)]);
  for (const x of [-X, -4.4, 4.4, X]) for (const s of [-1, 1]) c.put('mud', x, 0, s * Z, 0.9, h + 0.3, 0.5, { tint: t - 0.15 });
  // Saw-tooth roof; one bay has fallen in, which lets light and hooks through.
  const bay = w / 4, gone = r.int(1, 2);
  for (let i = 0; i < 4; i++) {
    const x = -X + i * bay;
    c.put('metal', x + 0.15, h, 0, 0.3, 2.2, d, { tint: 0.1 });
    if (i !== gone) c.ramp('metal', x + bay - 0.05, h + 0.06, 0, WEST, d, 1.85, [7, 24, 25], 0.16, -0.2);
  }
  // Gallery round two sides, machines on the floor.
  flight(c, 'metal', X - 1.5, Z - 6.6, 0, 1, 1.5, 0, -0.35);
  c.put('metal', X - 1.5, FL - 0.15, Z - 1.4, 2.2, 0.15, 2.2, { tint: -0.3 });
  c.put('metal', -1.1, FL - 0.15, Z - 1.4, w - 2.8, 0.15, 2, { tint: -0.3 }); c.put('metal', -X + 1.4, FL - 0.15, -1, 2, 0.15, d - 3.2, { tint: -0.3 });
  c.put('metal', 0.6, FL, Z - 2.36, w - 7.6, 1, 0.08, { tint: -0.4 }); c.put('metal', -X + 2.36, FL, -1.4, 0.08, 1, d - 5.4, { tint: -0.4 });
  for (const x of [-X + 2.3, -4, 4]) c.put('metal', x, 0, Z - 2.3, 0.25, FL - 0.15, 0.25, { tint: -0.4 }); c.put('metal', -X + 2.3, 0, -Z + 1.6, 0.25, FL - 0.15, 0.25, { tint: -0.4 });
  for (const [x, z, a, b, e] of [[-3, -3.5, 5, 1.5, 2.4], [4.2, -3.5, 3.4, 2.6, 2.2], [-4.6, 2.4, 3, 1.2, 3], [3.6, 2.4, 6, 1.1, 1.4]]) { c.put('metal', x, 0.06, z, a, b, e, { tint: r.cm(-0.35, 0.05) }); c.deco('dark', x, 0.06 + b, z, a * 0.6, 0.4, e * 0.6, { tint: 0.2 }); }
  tank(c, 9, -2, 1.3, 0.06, 5, 0.05); crates(c, -10, -6.6, 3);
  c.put('metal', 0, 7.4, 0, 0.4, 0.5, d - 0.8, { tint: 0.2 }); c.anchor(0, 7.4, 0); c.anchor(0, 7.4, -6); c.anchor(0, 7.4, 6);
  corners(c, -X, X, -Z, Z, h + 0.3);
  done();
  // Yard: chimney, boiler house, a tank and scrap.
  k.put('mud', 14.6, 0, 5, 3, 3, 3, { tint: -0.35 }); k.put('mud', 14.6, 3, 5, 2.2, 15, 2.2, { tint: -0.4 }); k.deco('concrete', 14.6, 17.4, 5, 2.6, 0.7, 2.6); k.anchor(14.6, 17.8, 5); k.anchor(14.6, 9, 3.9);
  tank(k, 14.6, -4, 2.4, 0, 6, -0.1); k.put('metal', 14.6, 4, 0.8, 0.6, 0.6, 5.6, { tint: -0.3 });
  if (r.chance(0.5)) shell(k.at(-9, 13, 0), 13, 8.4); else { container(k, -14, 12, 'x'); container(k, -14, 12, 'x', 2.7); container(k, -6.6, 13, 'z', 0, true); rubble(k, -10.4, 15.6, 1.2); }
  truck(k, 5, 12.6, 'x'); jersey(k, 13, 14.6, 'z', 2); crates(k, 14, -12.6, 3); rubble(k, 14.4, -16.4, 1);
  c.slot('spawns', 0.4, 0.6, 0.06, SOUTH); c.slot('spawns', -X + 4, 6, 0.06, SOUTH); k.slot('spawns', 9, 17.4, 0, SOUTH); k.slot('spawns', 17.8, -8.6, 0, WEST);
  c.slot('lookouts', -X + 1.4, -5, FL, EAST); c.slot('objectives', -0.4, -6.6, 0.06, SOUTH); c.slot('loot', X - 1.6, Z - 1.2, FL, WEST); k.slot('chassis', 10.6, 8.4, 0, WEST); k.slot('stations', 12.4, 1.4, 0, WEST); c.slot('cameras', 6.4, Z - 0.6, 5, SOUTH);
}
/** Cleared lots: cheap ground with shells, trees and one stump to climb. */
export function lots(k: Kit): void {
  const { r } = k;
  shell(k.at(-10.6, -11, r.pick([0, 2])), 13, 9.6); shell(k.at(10.6, r.cm(8, 11), r.pick([1, 3])), 12, 10);
  hulk(k.at(-11, 12, 0), 9, 7.4, 8); rubble(k, 5, -13, 2.2); rubble(k, 14, -9, 1.6);
  k.put('concrete', 0.6, 0, -6, 7, 1.2, 0.4, { tint: -0.15 }); k.put('concrete', -2, 0, 6, 0.4, 1.3, 8, { tint: -0.15 });
  for (const [x, z] of [[2, 1], [-15, 1.6], [16, -16], [1.6, 16.6]]) bareTree(k, x + r.cm(-0.8, 0.8), z);
  car(k, 11, -4, r.pick(['x', 'z'] as const), true); crates(k, -5, 2, 3); lamp(k, 4, -17.4);
  k.slot('spawns', 2.6, 11, 0, SOUTH); k.slot('spawns', -17.4, 6, 0, EAST); k.slot('loot', 17.6, 1, 0, WEST); k.slot('chassis', -4.4, 17.4, 0, SOUTH); k.slot('stations', 16.8, -13, 0, WEST);
}

// ---- finale
/**
 * Yard in front of the home base, 120 by 80 m around the origin. The gate is in the +z wall; roads come in through gaps at
 * -z (middle), and at both x ends 20 m south of the middle. The computer room is a bunker inside.
 */
export function homeYard(k: Kit): void {
  const { r } = k, wall = (x: number, z: number, w: number, d: number, h = 4) => k.put('concrete', x, 0, z, w, h, d, { tint: -0.15 });
  k.deco('concrete', 0, 0, 0, 112, 0.02, 76, { tint: -0.35 });
  road(k, -40, 27, 10); { const c = k.at(0, -20, 1), done = c.tag('road', { w: 8, d: 120, n: k.look.act }); c.deco(k.look.road[0], 0, 0.02, 0, 8, 0.05, 120, { tint: k.look.road[1] }); done(); }
  // Base front: a thick wall with towers and the shut gate.
  for (const s of [-1, 1]) {
    k.put('concrete', s * 33, 0, 33, 54, 11, 11, { tint: -0.22 }); k.deco('concrete', s * 33, 8.4, 27.4, 54, 0.5, 0.3, { tint: -0.4 });
    k.put('concrete', s * 9, 0, 31, 6, 15, 12, { tint: -0.12 }); k.deco('dark', s * 9, 12, 24.96, 4, 1, 0.1); k.put('concrete', s * 9, 15, 31, 6.8, 0.5, 12.8, { tint: -0.3 });
    for (let x = 16; x < 58; x += 7) k.put('concrete', s * x, 0, 27.2, 1.2, 9.6, 0.8, { tint: -0.3 });
    corners(k, s * 6, s * 12, 25, 37, 15.4); for (const x of [16, 30, 44, 58]) k.anchor(s * x, 11, 27.6);
  }
  k.put('metal', 0, 0, 33, 12, 8.4, 0.9, { tint: -0.3 }); k.put('concrete', 0, 8.4, 32, 12, 5, 8, { tint: -0.2 });
  for (const x of [-4.5, -1.5, 1.5, 4.5]) k.deco('metal', x, 0, 32.45, 0.5, 8.3, 0.3, { tint: -0.5 });
  for (const y of [1.6, 4.4, 7]) k.deco('metal', 0, y, 32.45, 12, 0.35, 0.24, { tint: -0.45 });
  // Outer wall with three roads in and two breaches.
  for (const [a, b] of [[-54, -38], [-32, -7], [7, 24], [30, 54]]) wall((a + b) / 2, -36, b - a, 0.8);
  for (const s of [-1, 1]) { wall(s * 54, -31, 0.8, 9.2); wall(s * 54, -3.5, 0.8, 21); wall(s * 54, 21, 0.8, 14); for (const z of [-26, -14.2]) wall(s * 54, z, 1.4, 1.2, 5); }
  for (const x of [-7, 7]) wall(x, -36, 1.4, 1.6, 5.4);
  for (const x of [-35, 27]) rubble(k, x, -36.5, 1);
  // Firing step behind the front wall.
  for (const [a, b] of [[-29, -10], [10, 22]]) { k.put('concrete', (a + b) / 2, 0, -34.4, b - a, 2.7, 2.4, { tint: -0.25 }); bank(k, ['rubble', -0.1], a < 0 ? b + 5.1 : a - 5.1, -34.4, a < 0 ? WEST : EAST, 2.2, 2.7); k.slot('lookouts', (a + b) / 2, -34.3, 2.7, SOUTH); }
  computerRoom(k.at(-30, 8, 0));
  // Barracks, garage and stores on the other side.
  townHouse(k.at(36, 12, 1), { w: 16, d: 11, floors: 3, roof: 'flat', p: ['concrete', -0.2] });
  hall(k.at(20, 9, 0), 11, 20, 6, -0.25);
  tower(k.at(-12, -21, 0), 0, 0, 5.4); tower(k.at(46, -8, 0), 0, 0, 5.4); tower(k.at(-48, -6, 0), 0, 0, 4.8);
  canopy(k, -46, 14, 9, 14, 4.4, ['canvas', -0.2]); truck(k, -46, 14, 'z');
  // Rings of cover from the wall back to the gate.
  for (const [x, z, a] of [[-9, -14, 'x'], [9, -14, 'x'], [-4, 6, 'x'], [5, 16, 'x'], [-22, -14, 'x'], [24, -22, 'x'], [38, -20, 'z'], [-40, -20, 'z'], [-12, 18, 'z'], [11, -2, 'x']] as const) bags(k, x, z, 5, a);
  for (const [x, z, a] of [[-3, -27, 'x'], [3, -20, 'x'], [-3, -8, 'x'], [0, 22, 'x'], [-46, -20, 'z'], [42.6, -21, 'z'], [30, -10, 'x'], [-32, -13, 'x']] as const) jersey(k, x, z, a, 2);
  for (const [x, z, a] of [[-18, -28, 'x'], [34, -28, 'x'], [-42, -30, 'x'], [46, 6, 'z'], [48, -30, 'z'], [-14, 6, 'z']] as const) container(k, x, z, a, 0, r.chance(0.3));
  container(k, -18, -28, 'x', 2.7); apc(k, 6, -7, 'z'); apc(k, -8, 13, 'x'); car(k, 28, -4, 'x'); car(k, -24, -24, 'z', true); truck(k, 18, -26, 'x');
  for (const [x, z] of [[-6, 0], [42, -14], [-36, -6], [12, -18], [-50, 2], [50, 18]]) crates(k, x, z, 3);
  for (const x of [-20, 12, 44, -44]) lamp(k, x, 3 - Math.abs(x) / 4);
  k.slot('starts', 0, 2, 0, SOUTH); k.slot('exits', 0, 28, 0, SOUTH); k.slot('chassis', -8, 21, 0, SOUTH); k.slot('chassis', 13, 23, 0, SOUTH); k.slot('loot', 26, -31, 0, SOUTH); k.slot('loot', -50, -33, 0, EAST); k.slot('loot', 51, 8, 0, WEST);
  k.slot('stations', 7.6, 22.4, 0, SOUTH); k.slot('cameras', -5.8, 24.8, 7, SOUTH); k.slot('cameras', 5.8, 24.8, 7, SOUTH);
  k.route([[-45, 12, -25], [0, 14, -30], [45, 12, -25], [0, 16, 5]]);
}
/** Bunker 24 by 16 m with three doors, a lobby, and racks round the machine. */
export function computerRoom(k: Kit): void {
  const done = k.tag('bunker', { w: 24, h: 4, d: 16 });
  const X = 12, Z = 8, H = 4, dr = (at: number, w = 1.8) => ({ at, w, y0: 0, y1: 2.5 }), slit = (at: number) => ({ at, w: 2.4, y0: 1.2, y1: 1.9 });
  k.put('concrete', 0, 0, 0, 24, 0.1, 16, { tint: -0.45 });
  k.wall('concrete', 'x', -X, X, -Z + 0.3, 0, H, 0.6, [slit(-8), dr(-2, 2.4), slit(4.5), slit(9)]);
  k.wall('concrete', 'x', -X, X, Z - 0.3, 0, H, 0.6, [dr(8)]);
  k.wall('concrete', 'z', -Z + 0.6, Z - 0.6, X - 0.3, 0, H, 0.6, [dr(-4)]);
  k.wall('concrete', 'z', -Z + 0.6, Z - 0.6, -X + 0.3, 0, H, 0.6, [dr(4.6)]);
  k.put('concrete', 0, H, 0, 24.8, 0.6, 16.8, { tint: -0.3 });
  k.wall('concrete', 'x', -X + 0.6, X - 0.6, -3.4, 0, H, 0.3, [dr(-8), dr(6)], 0);
  // The machine: a core, a ring of cabinets with gaps, cable trays and status strips.
  k.put('dark', -1, 0.1, 2.2, 3, 2.9, 3, { tint: 0.15 }); k.put('metal', -1, 3, 2.2, 1.6, 1, 1.6, { tint: -0.3 });
  for (const y of [0.7, 1.4, 2.1]) k.deco('plaster', -1, y, 2.2, 3.06, 0.08, 3.06, { tint: 0.6 });
  for (const x of [-9, -6.4, 4.4, 7]) for (const z of [-0.6, 4]) { k.put('dark', x, 0.1, z, 1, 2.3, 3.2, { tint: 0.05 }); k.deco('plaster', x, 1.7, z, 1.04, 0.07, 2.8, { tint: 0.5 }); }
  for (const z of [-0.6, 4]) k.put('metal', -1, 3.3, z, 20, 0.15, 0.7, { tint: -0.25 });
  k.put('wood', 2.4, 0.1, -5.4, 3.4, 0.9, 0.9); k.put('metal', -10.2, 0.1, -5, 0.8, 1.9, 2.4, { tint: -0.2 });
  bags(k, -2, -10.4, 5, 'x'); bags(k, 14.4, -4, 3.4, 'z');
  flight(k, 'concrete', -X - 1.4, -6.6, 0, 1, 1.5, 0, -0.2); for (let i = 0; i < 4; i++) k.put('concrete', -X - 1.4, 0, -2.35 + i * 0.34 + (i === 3 ? 0.5 : 0), 1.5, i === 3 ? 4.6 : 3.9 + i * 0.3, i === 3 ? 1.34 : 0.34, { tint: -0.2 });
  k.put('metal', 6, H + 0.6, 3, 3, 1.4, 2.4, { tint: -0.1 }); k.put('metal', -7, H + 0.6, 3, 0.3, 7, 0.3, { tint: -0.2 }); k.anchor(-7, H + 7.4, 3); corners(k, -X, X, -Z, Z, H + 0.6);
  k.put('concrete', 1, H + 0.6, -8, 22, 0.9, 0.4, { tint: -0.25 });
  k.slot('objectives', 1.6, 2.2, 0.1, WEST); k.slot('loot', 10, 6, 0.1, SOUTH); k.slot('lookouts', 3, -6.8, H + 0.6, SOUTH);
  done();
}
