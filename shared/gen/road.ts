// Blocks both countries share: checkpoint, elevated highway, bridge over a dry cut, convoy and plain roadside.
import { road, bend } from './desert.ts';
import { EAST, NORTH, SOUTH, WEST, type Kit } from './kit.ts';
import { apc, bags, bank, bareTree, boulder, canopy, car, container, crates, jersey, lamp, mudHouse, palm, rubble, shell, tower, townHouse, truck } from './props.ts';

const tree = (k: Kit, x: number, z: number) => (k.look.act === 1 ? palm : bareTree)(k, x, z);
/** The ordinary building of the country, centred, front on -z. */
export function home(k: Kit, w: number, d: number, floors = 2): void {
  if (k.look.act === 1) mudHouse(k, { w, d: Math.max(d, 8), two: floors > 1 });
  else townHouse(k, { w: Math.max(w, 9), d, floors, roof: k.r.pick(['flat', 'gable'] as const) });
}

export function checkpoint(k: Kit): void {
  const { r } = k;
  road(k, -20, 20, 10);
  // Tall concrete panels funnel the road; both ends stay open for people on foot.
  for (const s of [-1, 1]) for (const [a, b] of [[-17, -10], [-6.5, 0], [4, 16]]) k.put('concrete', s * 7.6, 0, (a + b) / 2, 0.4, 3.2, b - a, { tint: -0.1 });
  for (const s of [-1, 1]) for (const z of [-17, -10, -6.5, 0, 4, 16]) k.put('concrete', s * 7.6, 0, z, 0.9, 3.4, 0.5, { tint: -0.2 });
  canopy(k, 0, 0, 14, 9, 5.4, ['metal', 0.05]);
  k.put('concrete', 0, 0, 0, 1.4, 0.2, 9); booth(k.at(0, 1.4));
  for (const s of [-1, 1]) { const done = k.tag('boom', { x: s * 1.1, z: -4.6, n: s, w: 3.2 }); k.put('metal', s * 1.1, 0, -4.6, 0.35, 1.15, 0.35); k.put('wood', s * 2.9, 0.95, -4.6, 3.2, 0.14, 0.14, { tint: 0.4 }); done(); }
  // Chicane.
  jersey(k, -2.6, -14, 'x', 2); jersey(k, 2.6, -9.5, 'x', 2); jersey(k, 2.4, 9, 'x', 2); jersey(k, -2.6, 13.5, 'x', 2);
  tower(k.at(13.4, 5, 0), 0, 0); if (r.chance(0.6)) tower(k.at(-13.4, -5, 2), 0, 0, 4.2); else container(k, -12.6, -5, 'z');
  home(k.at(-13.2, 11, 3), 11, 8, 1);
  container(k, 13, 14.5, 'x', 0, true); container(k, 12.4, -10.6, 'z'); if (r.chance(0.5)) container(k, 12.4, -10.6, 'z', 2.7);
  bags(k, -5.4, -6, 3, 'x'); bags(k, 5.2, 5.4, 3, 'x'); bags(k, -11.5, -15.5, 5, 'x');
  apc(k, r.pick([-4.9, 4.9]), 0, 'z'); car(k, -2.8, -8.4, 'z', false); truck(k, 3, 15, 'z');
  crates(k, 9.6, -3.6, 3); lamp(k, 6.6, -17.4, -1); lamp(k, -6.6, 17.4);
  k.slot('spawns', 10, 3, 0, SOUTH); k.slot('spawns', -10, -11, 0, EAST); k.slot('spawns', -3, 17.4, 0, SOUTH); k.slot('spawns', 17.4, -4, 0, WEST);
  k.slot('objectives', 2.4, 3.4, 0, SOUTH); k.slot('loot', 13, 14.5, 0.12, SOUTH); k.slot('loot', -9.4, 3, 0, EAST);
  k.slot('cameras', 6.4, -4.2, 5, SOUTH); k.slot('cameras', -6.4, 4.2, 5, NORTH); k.slot('chassis', 17, -15, 0, SOUTH); k.slot('stations', -16.6, 2.4, 0, SOUTH);
  k.route([[-10, 8, -16], [10, 9, -12], [10, 9, 14], [-10, 8, 16]]);
}
/** Guard booth 2.6 m wide with a door on +z. */
function booth(k: Kit): void {
  const done = k.tag('booth');
  k.wall('metal', 'x', -1.3, 1.3, 1.5, 0.2, 2.6, 0.14, [{ at: 0.2, w: 1.4, y0: 0, y1: 2.3 }]);
  for (const s of [-1, 1]) { k.put('metal', s * 1.3, 0.2, 0, 0.14, 1.1, 3); k.deco('dark', s * 1.3, 1.3, 0, 0.05, 1, 3, { tint: 0.3 }); }
  k.put('metal', 0, 0.2, -1.5, 2.6, 1.1, 0.14); k.put('metal', 0, 2.8, 0, 3.2, 0.2, 3.6, { tint: -0.2 });
  for (const x of [-1.25, 1.25]) k.put('metal', x, 0.2, -1.45, 0.16, 2.6, 0.16);
  done();
}

// ---- elevated highway along x, deck top at 7.2 m
const DECK = 7.2;
function deck(k: Kit, z0: number, z1: number): void {
  // Written along local z; the road cell turns it.
  k.put('concrete', 0, DECK - 0.8, (z0 + z1) / 2, 12, 0.8, z1 - z0, { tint: -0.18 });
  k.deco(k.look.road[0], 0, DECK, (z0 + z1) / 2, 10, 0.03, z1 - z0, { tint: k.look.road[1] });
}
const guard = (k: Kit, x: number, z0: number, z1: number) => { if (z1 - z0 > 0.4) k.put('concrete', x, DECK, (z0 + z1) / 2, 0.35, 1.05, z1 - z0, { tint: -0.05 }); };
function pier(k: Kit, z: number): void {
  k.put('concrete', 0, 0, z, 7, DECK - 1.6, 1.3, { tint: -0.25 });
  k.put('concrete', 0, DECK - 1.6, z, 11, 0.8, 1.6, { tint: -0.22 });
}
export function overpass(k: Kit): void {
  const { r } = k;
  road(k, -20, 20, 10);
  const c = k.at(0, 0, 1);
  deck(c, -20, 20); pier(c, -8.4); pier(c, 8.4);
  for (const s of [-1, 1]) { const g = r.cm(-6, 6); guard(c, s * 5.8, -20, g - 1.6); guard(c, s * 5.8, g + 1.6, 20); c.anchor(s * 6, DECK, g); c.anchor(s * 6, DECK, -12); c.anchor(s * 6, DECK, 12); }
  car(c.at(0, 0, 0, false, DECK), r.cm(-3, 3), r.cm(-15, -12), 'z'); truck(c.at(0, 0, 0, false, DECK), r.pick([-2.5, 2.5]), r.cm(2, 10), 'z'); jersey(c.at(0, 0, 0, false, DECK), 1.5, -9, 'x', 2);
  // A camp in the shade and wrecks on the road below.
  container(k, -14.5, 0, 'z', 0, true); crates(k, 14, -2, 3); bags(k, 13, 3.5, 4.4, 'x'); bags(k, -3.6, 7.6, 3.4, 'x');
  car(k, 2.6, -12, 'z', true); jersey(k, r.pick([-2.4, 2.4]), 13, 'x', 2); if (r.chance(0.5)) apc(k, -2.6, -2, 'z');
  home(k.at(-12.4, -14, r.pick([1, 3])), 8, 8, 1); rubble(k, 11, -13, 1.6); rubble(k, 15, 12, 1.3); boulder(k, -13, 11.4, 2.2); tree(k, -10, 15); lamp(k, 6.2, 16, -1);
  const up = c.at(0, 0, 0, false, DECK); up.slot('lookouts', 4.4, -3); up.slot('spawns', -3, 15.5); up.slot('loot', -4.6, -17);
  k.slot('spawns', 11.6, 0, 0, WEST); k.slot('spawns', -11.4, 5, 0, EAST); k.slot('objectives', 0, 3, 0, SOUTH); k.slot('chassis', 17, 5.6, 0, WEST); k.slot('cameras', 4, -6.4, 5.4, SOUTH);
  k.route([[0, 11, -16], [15, 12, 0], [0, 11, 16], [-15, 12, 0]]);
}
/** Highway past the road: an earth ramp up to it, or the span that fell and can be walked up. */
export function overpassSide(k: Kit): void {
  const { r } = k, fell = r.chance(0.5), up = k.at(0, 0, 0, false, DECK);
  if (fell) {
    deck(k, -20, -7); pier(k, -9);
    k.ramp('concrete', 0, 0, -7 + 13.5, SOUTH, 11.6, DECK, undefined, 0.8, -0.2);
    k.put('concrete', 0, 0, -4.6, 8, 4.6, 1.4, { tint: -0.3 });
    deck(k, 14, 20); pier(k, 16.6);
    for (const s of [-1, 1]) { guard(k, s * 5.8, -20, -8); guard(k, s * 5.8, 14, 20); }
    rubble(k, -3, 9.4, 1.8); rubble(k, 4.4, 10, 1.3); car(k, 2.4, 11.6, 'x', true);
  } else {
    deck(k, -20, 20); pier(k, -9); pier(k, 9);
    guard(k, -5.8, -20, 20); guard(k, 5.8, -20, 1.2); guard(k, 5.8, 6.8, 20);
    bank(k, k.look.act === 1 ? ['sand', -0.1] : ['rubble', -0.05], 19.5, 4, WEST, 5.4, DECK);
    car(up, 2, 12, 'z');
  }
  jersey(up, -2, -11, 'x', 2); crates(up, 3.2, -14, 2);
  for (const z of [-15, -4]) { k.anchor(-6, DECK, z); k.anchor(6, DECK, z); }
  shell(k.at(-13, r.cm(-9, -6), 1), 12, 9); home(k.at(-13, 11, 1), 9, 8, 1);
  boulder(k, 11, -8, 2.4); boulder(k, 13.5, -13.4, 1.6); tree(k, 16, -6); tree(k, 10, 15);
  bags(k, 8, -16, 4.4, 'x'); container(k, 0, -15, 'x'); crates(k, -3, 2.6, 3);
  up.slot('spawns', 0, -16.4); up.slot('lookouts', -4.6, -9); k.slot('spawns', 14.6, 9.6, 0, SOUTH); k.slot('spawns', -8, -17.8, 0, SOUTH); k.slot('loot', 4, -12.6, 0, SOUTH); k.slot('stations', 16.5, -16.5, 0, NORTH);
}

// ---- bridge over a cut 18 m wide and 4 m deep; the leg leaves the ground open there
export const CUT = 9, DEPTH = 4;
/** Two-sided dressing of the cut along local x, clear of the steps that start at `south` and `north`. */
function bed(k: Kit, south: number, north: number): void {
  const { r } = k, [m, t] = k.look.rock, b = k.at(0, 0, 0, false, -DEPTH);
  b.deco('rubble', 0, 0, 0, 40, 0.05, 5, { tint: -0.4 });
  for (const s of [-1, 1]) for (let x = -16; x <= 16; x += 8) {
    const from = s < 0 ? south : -north - 4.8;
    if (x > from - 4 && x < from + 9) continue;
    if (k.look.act === 2) b.put('concrete', x, 0, s * (CUT - 0.1), 1, DEPTH - 0.15, 0.7, { tint: -0.25 });
    else b.put(m, x + r.cm(-1, 1), 0, s * (CUT - 0.3), r.cm(3, 5), r.cm(1.6, 3.4), 1.5, { tint: t + r.cm(-0.08, 0.05) });
  }
}
export function bridge(k: Kit, out: boolean): void {
  const { r } = k, b = k.at(0, 0, 0, false, -DEPTH), g = 4.6;
  road(k, -20, out ? -g : 20, 8); if (out) road(k, g, 20, 8);
  bed(k, 9, 9);
  const span = (z0: number, z1: number) => {
    k.put('concrete', 0, -0.7, (z0 + z1) / 2, 10.4, 0.7, z1 - z0, { tint: -0.2 });
    for (const s of [-1, 1]) { k.put('metal', s * 5, 0, (z0 + z1) / 2, 0.3, 1.1, z1 - z0, { tint: -0.3 }); }
  };
  // Portal frames at both ends hold hooks high over the gap.
  for (const z of [-CUT, CUT]) { for (const s of [-1, 1]) k.put('metal', s * 5.4, 0, z, 0.6, 7, 0.6, { tint: -0.25 }); k.put('metal', 0, 6.4, z, 11.4, 0.6, 0.6, { tint: -0.25 }); k.anchor(0, 6.4, z); k.anchor(-5, 7, z); k.anchor(5, 7, z); }
  if (out) {
    span(-CUT, -g); span(g, CUT);
    for (const s of [-1, 1]) k.put('metal', s * 5.4, 6.4, s * (CUT - 3), 0.4, 0.5, 6, { tint: -0.3 });
    b.put('concrete', -1, 0, 0.6, 7, 0.9, 4, { tint: -0.25 }); b.loose('concrete', 1.5, 0.9, -1, 6, 0.7, 4.4, 5, 5, -0.2); rubble(b, 3.4, 2.4, 1.6);
    k.anchor(5, 0, -g); k.anchor(-5, 0, g);
  } else {
    span(-CUT, CUT);
    for (const s of [-1, 1]) { k.put('metal', s * 5.4, 6.4, 0, 0.4, 0.5, CUT * 2, { tint: -0.3 }); for (const z of [-4.5, 0, 4.5]) k.put('metal', s * 5.4, 0, z, 0.3, 6.4, 0.3, { tint: -0.3 }); }
    b.put('concrete', 0, 0, 0, 7, DEPTH - 0.7, 1.4, { tint: -0.25 });
    if (r.chance(0.6)) car(k, r.pick([-2.4, 2.4]), r.cm(-4, 4), 'z'); jersey(k, r.pick([-2.4, 2.4]), -6, 'x');
  }
  // Stairs down on both banks, on opposite sides of the road.
  steps(k.at(0, 0, 0), 9); steps(k.at(0, 0, 2), 9);
  crates(b, -11, 2, 3); boulder(b, 14, -3, 2.4); car(b, -14, -3, 'x', true);
  bags(k, -3, -14, 4, 'x'); jersey(k, 2.4, 14, 'x', 2); truck(k, r.pick([-2.4, 2.4]), r.pick([-14.6, 15]), 'z');
  home(k.at(13, -15, r.pick([0, 2])), 9, 8, 1); shell(k.at(-12.4, 14.6, 0), 11.4, 8); tree(k, 14, 15); tree(k, -14, -14); lamp(k, -6.6, -17, 1); bags(k, 11, 11, 4, 'x');
  k.slot('spawns', 9, 16, 0, SOUTH); k.slot('spawns', -10, -11, 0, SOUTH); b.slot('spawns', 9.5, 3, 0, SOUTH); k.slot('spawns', -5.6, 18.2, 0, SOUTH);
  k.slot('objectives', -5.2, 11.4, 0, SOUTH); b.slot('loot', -16, 3, 0, EAST); k.slot('lookouts', 8.2, 12.6, 0, SOUTH); k.slot('chassis', -8, -16.5, 0, NORTH); k.slot('cameras', 5.4, -9.4, 5.6, SOUTH);
  k.route([[-16, 5, 0], [0, 10, 0], [16, 5, 0]]);
}
/** Steps cut into the bank at z = -CUT, starting x metres along and going down towards +x. */
function steps(k: Kit, x: number): void {
  for (let i = 0; i < 14; i++) k.put('concrete', x + (i + 0.5) * 0.34, -DEPTH, -CUT + 0.85, 0.34, DEPTH - (i ? cm3(i) : 0.02), 1.7, { tint: -0.12 });
}
const cm3 = (i: number) => Math.round((i * DEPTH * 100) / 14) / 100;
/** The cut runs along local z here. */
export function bridgeSide(k: Kit): void {
  const { r } = k, c = k.at(0, 0, 1), b = c.at(0, 0, 0, false, -DEPTH);
  const south = r.cm(-6, 2), north = r.cm(-6, 2);
  bed(c, south, north); steps(c, south); steps(c.at(0, 0, 2), north);
  boulder(b, r.cm(-12, -6), -2, 2.6); boulder(b, r.cm(5, 12), 3, 2); crates(b, 1, 1, 3);
  // A pipe over the cut: a narrow second crossing.
  const p = r.cm(-15, -9);
  c.put('metal', p, -0.35, 0, 0.9, 0.7, CUT * 2 + 2, { tint: -0.2 }); c.put('concrete', p, -DEPTH, 0, 1.4, DEPTH - 0.35, 1, { tint: -0.2 });
  home(k.at(-14.2, -3, 3), 11, 8, 1); shell(k.at(14, 6, 1), 12, 8);
  rubble(k, 13.4, -9, 1.4); bags(k, 11.2, -13, 3.4, 'z'); tree(k, -14, 13); crates(k, -13, 8, 2); boulder(k, 14, 16, 1.7);
  k.slot('spawns', -11.6, -16, 0, SOUTH); k.slot('spawns', 11, -3, 0, SOUTH); b.slot('spawns', -14.8, 3, 0, EAST); b.slot('loot', 14, -4, 0, WEST); k.slot('stations', -16.6, 6, 0, SOUTH); k.slot('chassis', 17, -15, 0, WEST);
}

export function convoy(k: Kit): void {
  const { r } = k, x = r.pick([-2, 2]);
  road(k, -20, 20, 9);
  apc(k, x, -14.6, 'z'); truck(k, x + 0.3, -4.6, 'z'); truck(k, x - 0.2, 6, 'z', r.chance(0.4)); car(k, x, 15, 'z', true);
  car(k, -x * 1.4, r.cm(-9, 0), 'z', true);
  // Low ruined walls and holes for the ambushers on both sides.
  for (const s of [-1, 1]) {
    const c = k.at(0, 0, 0, s < 0), z = r.cm(-3, 3);
    c.put('mud', 7.6, 0, z - 9, 0.45, 1.2, 8, { tint: -0.1 }); c.put('mud', 7.8, 0, z + 5, 0.45, 1.35, 7, { tint: -0.05 });
    if ((s > 0) === (x > 0)) { shell(c.at(13.4, 9.8, 1), 13, 9); home(c.at(13.2, -10.6, 1), 11, 8.4, 1); c.slot('spawns', 10.4, -1, 0, WEST); }
    else { rubble(c, 11, z - 4, 1.7); boulder(c, 14.5, z + 4, 3); boulder(c, 11.6, z + 8.6, 2); tree(c, 13, -15); home(c.at(12.6, 14, r.pick([1, 3])), 8, 8, 1); c.slot('spawns', 16.5, z - 1.5, 0, WEST); c.slot('spawns', 10.4, -12, 0, WEST); }
    rubble(c, 6.2, z, 1);
  }
  k.pole(6.4, -18, 9); k.pole(-6.4, 18, 9);
  for (let i = 0; i < 4; i++) k.loose('dark', x + r.cm(-1, 1), 0.03, -10 + i * 7, 3, 0.03, 2.4, r.int(4, 20));
  k.slot('objectives', -x * 1.2, 6, 0, SOUTH); k.slot('loot', x, 11, 0, SOUTH); k.slot('chassis', x + 2.6, -9.6, 0, WEST); k.slot('cameras', 6.4, -17.7, 5, SOUTH);
  k.route([[0, 8, -17], [9, 10, 0], [0, 8, 17], [-9, 10, 0]]);
}
/** Open road with long sight lines: wrecks, broken field walls and holes to cross it by. */
export function openRoad(k: Kit): void {
  const { r } = k;
  road(k, -20, 20, 9);
  for (const s of [-1, 1]) {
    const c = k.at(0, 0, 0, s < 0), z = r.cm(-3, 3), h = r.pick([1.15, 1.35]);
    c.put('mud', 6.8, 0, z - 9, 0.45, h, 8, { tint: -0.1 }); c.put('mud', 6.6, 0, z + 5.4, 0.45, h, 7, { tint: -0.05 }); c.put('mud', 12.4, 0, z + 1.6, 7, 1.2, 0.45, { tint: -0.08 });
    if (r.chance(0.5)) shell(c.at(13, z - 9.6, r.pick([1, 3])), 11.6, 9); else home(c.at(13, 10.5, 1), 9, 8, 1);
    boulder(c, 15, r.cm(-2, 0), 2.4); rubble(c, 6.4, z - 1.6, 1); tree(c, 10, z + 4.6);
    c.slot('spawns', 10, z - 1.4, 0, WEST);
  }
  car(k, r.pick([-2.4, 2.4]), r.cm(-15, -8), 'z', true); if (r.chance(0.5)) truck(k, r.pick([-2.4, 2.4]), r.cm(4, 13), 'z'); else apc(k, r.pick([-2.4, 2.4]), r.cm(4, 13), 'z');
  bags(k, r.pick([-2.6, 2.6]), r.cm(-3, 1), 4, 'x'); jersey(k, r.pick([-2.4, 2.4]), 17, 'x', 2); k.pole(5.6, -17, 9); k.pole(-5.6, 3, 9);
  k.slot('objectives', 5.4, 9, 0, SOUTH); k.slot('loot', -17.6, 1, 0, EAST); k.slot('cameras', 5.6, -16.7, 5, SOUTH); k.route([[0, 8, -17], [0, 8, 17]]);
}
/** Plain bend with roadside buildings; suits either country. */
export function roadBend(k: Kit): void {
  bend(k);
  home(k.at(12.4, -12.4, 1), 11, 9, k.look.act === 1 ? 2 : 1);
  shell(k.at(-12, -9, 3), 12.6, 9);
  home(k.at(8.4, 12.8, 0), 12, 8.4, 1);
  rubble(k, -10, 10, 2); boulder(k, -14, 14, 2.6); tree(k, -12.6, 5); tree(k, -5, 16); jersey(k, -6, 3.6, 'z', 2);
  car(k, 1.6, -2.4, 'x', true); truck(k, 13, 1.8, 'x'); bags(k, -2.4, -13, 3.6, 'x'); lamp(k, 5, -5, -1);
  k.slot('spawns', -7.6, 14, 0, SOUTH); k.slot('spawns', 18, 7.4, 0, WEST); k.slot('loot', -16.8, 9, 0, EAST); k.slot('chassis', 18, -5.2, 0, WEST); k.slot('stations', 5.6, 6.9, 0, SOUTH);
}
