// One leg of the journey: a road of blocks with side blocks, closed all round, the same in every browser for a seed.
import { Collider, newTrace, type Brush, type Level } from '../collide.ts';
import { canStand, Walker } from './check.ts';
import * as D from './desert.ts';
import { CUT, DEPTH, bridge, bridgeSide, checkpoint, convoy, openRoad, overpass, overpassSide, roadBend } from './road.ts';
import { DESERT, TOWN, cm, hashBrushes, makeKit, makeRng, newMeta, newOut, turn, type Kit, type Look, type Meta, type Rng, type Slot, type V3 } from './kit.ts';
import { hulk, truck } from './props.ts';
import * as T from './town.ts';

export type { Slot } from './kit.ts';
export type LegKind = 'town' | 'wadi' | 'depot' | 'checkpoint' | 'ambush' | 'finale';
export type Twist = 'none' | 'drones' | 'hunters' | 'bridge-out' | 'convoy' | 'scrappers' | 'blackout';
/** One block as placed: its brushes are `level.brushes[from]` up to but not including `to`, sorted by material. */
export interface Placed { name: string; x: number; z: number; w: number; d: number; q: number; flip: boolean; from: number; to: number; sockets: V3[] }
export interface Leg {
  seed: number; node: number; kind: LegKind; act: 1 | 2; level: Level; biome: string;
  start: Slot; exit: Slot; objective: Slot; spawns: Slot[]; lookouts: Slot[]; cameras: Slot[]; droneRoutes: V3[][]; loot: Slot[]; chassis: Slot[]; station: Slot;
  /** The middle of each doorway a person can walk through into a building, facing in. */
  doors: Slot[];
  time: 'day' | 'dusk' | 'night'; weather: 'clear' | 'dust' | 'rain'; mix: string; twist: Twist; hash: number;
  /** Attempts used, 1 when the first was good. `problems` is empty unless all eight failed. */
  tries: number; problems: string[];
  /** Milliseconds spent building all attempts, and checking them. */
  ms: number; checkMs: number;
  blocks: Placed[];
}

type Side = 'n' | 'e' | 's' | 'w';
export interface Block { name: string; build: (k: Kit) => void; sockets: readonly Side[]; w?: number; d?: number; cost?: number }
const ROAD: readonly Side[] = ['s', 'n'], BEND: readonly Side[] = ['s', 'e'], NONE: readonly Side[] = [];
const def = (name: string, cost: number, build: (k: Kit) => void, sockets = NONE): Block => ({ name, build, sockets, cost });
/** Every block there is, with about how many brushes it takes. Spine blocks carry the road from -z to +z, bends from -z to +x, the rest face a road with -z. */
export const BLOCKS = {
  market: def('market', 205, D.marketStreet, ROAD), villageBend: def('villageBend', 185, D.villageBend, BEND), rooftops: def('rooftops', 170, D.rooftopRow), courtyard: def('courtyard', 140, D.courtyard), grove: def('grove', 100, D.grove),
  canyon: def('canyon', 52, D.canyon, ROAD), canyonBend: def('canyonBend', 55, D.canyonBend, BEND), caves: def('caves', 60, D.caves), wadiCamp: def('wadiCamp', 70, D.wadiCamp),
  fuelStop: def('fuelStop', 135, D.fuelStop, ROAD), pumpStreet: def('pumpStreet', 145, D.pumpStreet, ROAD), tankFarm: def('tankFarm', 98, D.tankFarm), refinery: def('refinery', 128, D.refinery),
  checkpoint: def('checkpoint', 175, checkpoint, ROAD), convoy: def('convoy', 168, convoy, ROAD), openRoad: def('openRoad', 120, openRoad, ROAD), roadBend: def('roadBend', 160, roadBend, BEND),
  overpass: def('overpass', 118, overpass, ROAD), overpassSide: def('overpassSide', 122, overpassSide),
  bridge: def('bridge', 165, (k) => bridge(k, false), ROAD), bridgeOut: def('bridgeOut', 165, (k) => bridge(k, true), ROAD), bridgeSide: def('bridgeSide', 125, bridgeSide),
  townStreet: def('townStreet', 205, T.townStreet, ROAD), townBend: def('townBend', 160, T.townBend, BEND), square: def('square', 160, T.square, ROAD), apartment: def('apartment', 175, T.apartment), lots: def('lots', 104, T.lots),
  railCross: def('railCross', 190, T.railCross, ROAD), railYard: def('railYard', 125, T.railYard), factory: def('factory', 155, T.factory),
  homeYard: { name: 'homeYard', build: T.homeYard, sockets: ['s'], w: 120, d: 80 },
} satisfies Record<string, Block>;
type Name = keyof typeof BLOCKS;

/** What a kind of leg is made of. `cross` rows run right across the leg: middle block, side block. */
interface Recipe { biome: string; edge: 'rock' | 'town' | 'wall'; spine: Name[]; once: Name[]; bend: Name; sides: Name[]; cross: [Name, Name][] }
const OVER: [Name, Name] = ['overpass', 'overpassSide'], BRIDGE: [Name, Name] = ['bridge', 'bridgeSide'], RAIL: [Name, Name] = ['railCross', 'railYard'];
const RECIPES: Record<1 | 2, Record<Exclude<LegKind, 'finale'>, Recipe>> = {
  1: {
    town: { biome: 'village', edge: 'rock', spine: ['market', 'openRoad', 'market'], once: ['convoy', 'fuelStop'], bend: 'villageBend', sides: ['rooftops', 'courtyard', 'grove'], cross: [OVER] },
    wadi: { biome: 'wadi', edge: 'rock', spine: ['canyon'], once: ['convoy'], bend: 'canyonBend', sides: ['caves', 'wadiCamp', 'caves', 'grove'], cross: [BRIDGE] },
    depot: { biome: 'depot', edge: 'wall', spine: ['fuelStop', 'pumpStreet', 'openRoad'], once: ['checkpoint'], bend: 'roadBend', sides: ['tankFarm', 'refinery', 'grove', 'courtyard'], cross: [OVER] },
    checkpoint: { biome: 'border post', edge: 'rock', spine: ['openRoad', 'market', 'fuelStop'], once: ['checkpoint'], bend: 'roadBend', sides: ['courtyard', 'grove', 'wadiCamp', 'rooftops'], cross: [OVER, BRIDGE] },
    ambush: { biome: 'highway', edge: 'rock', spine: ['openRoad', 'canyon'], once: ['convoy'], bend: 'roadBend', sides: ['caves', 'grove', 'wadiCamp', 'courtyard'], cross: [OVER, BRIDGE] },
  },
  2: {
    town: { biome: 'ruined town', edge: 'town', spine: ['townStreet', 'openRoad', 'townStreet'], once: ['square', 'square'], bend: 'townBend', sides: ['apartment', 'lots', 'factory', 'apartment'], cross: [RAIL] },
    wadi: { biome: 'river cut', edge: 'rock', spine: ['canyon', 'openRoad'], once: ['townStreet'], bend: 'roadBend', sides: ['caves', 'lots', 'wadiCamp', 'lots'], cross: [BRIDGE] },
    depot: { biome: 'works', edge: 'wall', spine: ['pumpStreet', 'openRoad'], once: ['checkpoint'], bend: 'roadBend', sides: ['factory', 'tankFarm', 'refinery', 'lots'], cross: [RAIL] },
    checkpoint: { biome: 'town gate', edge: 'town', spine: ['townStreet', 'openRoad'], once: ['checkpoint'], bend: 'townBend', sides: ['lots', 'apartment', 'factory'], cross: [OVER, BRIDGE, RAIL] },
    ambush: { biome: 'ring road', edge: 'town', spine: ['openRoad', 'townStreet'], once: ['convoy'], bend: 'roadBend', sides: ['lots', 'factory', 'apartment'], cross: [OVER, BRIDGE] },
  },
};
const FINALE: Record<1 | 2, { lanes: Name[]; bend: Name; sides: Name[]; edge: Recipe['edge'] }> = {
  1: { lanes: ['openRoad', 'fuelStop', 'canyon'], bend: 'roadBend', sides: ['grove', 'wadiCamp', 'caves'], edge: 'rock' },
  2: { lanes: ['openRoad', 'openRoad', 'openRoad', 'convoy'], bend: 'roadBend', sides: ['lots', 'lots', 'lots', 'factory'], edge: 'town' },
};

interface Cell { block: Name; x: number; z: number; q: number; flip: boolean }
interface Plan { cells: Cell[]; edge: Recipe['edge']; biome: string; from: [number, number]; to: [number, number]; cut: number | null }
/** Takes from a shuffled pile and only repeats once it is empty, never twice running if it can be helped. */
function dealer(r: Rng, pool: readonly Name[]): () => Name {
  let pile: Name[] = [], last: Name | null = null;
  return () => {
    if (!pile.length) { pile = r.shuffle([...pool]); if (pile.length > 1 && pile[pile.length - 1] === last) pile.unshift(pile.pop()!); }
    return last = pile.pop()!;
  };
}
/** Brushes a leg should stay under, and about what 40 m of edge takes. */
const BUDGET = 2400, EDGE_COST = { rock: 15, wall: 26, town: 26 };
/** Turn for a side block at the east or west of its road. */
const facing = (east: boolean) => (east ? 1 : 3);

function plan(r: Rng, kind: Exclude<LegKind, 'finale'>, act: 1 | 2, twist: Twist): Plan {
  const c = RECIPES[act][kind], n = r.int(5, 6), cells: Cell[] = [], zOf = (row: number) => (row - (n - 1) / 2) * 40;
  const wantBridge = twist === 'bridge-out', crossing = wantBridge ? BRIDGE : r.chance(0.7) || c.cross[0] === BRIDGE ? r.pick(c.cross) : null;
  const crossRow = r.int(2, n - 3), side = dealer(r, c.sides), spine = dealer(r, c.spine);
  // Rows where the road steps one column over; never next to each other, the ends or the crossing.
  const most = r.pick([1, 2, 2]), jogs = r.shuffle(Array.from({ length: n - 2 }, (_, i) => i + 1).filter((i) => !crossing || i !== crossRow)).reduce<number[]>((l, i) => (l.length < most && !l.some((j) => Math.abs(i - j) < 2) ? [...l, i] : l), []);
  const plain = Array.from({ length: n }, (_, i) => i).filter((i) => !jogs.includes(i) && !(crossing && i === crossRow) && i > 0);
  const special = new Map<number, Name>(), extra: Name[] = twist === 'convoy' && !c.spine.includes('convoy') ? ['convoy', ...c.once.filter((b) => b !== 'convoy')] : c.once;
  r.shuffle(plain);
  extra.forEach((b, i) => { if (i < plain.length - 1 && (i === 0 || r.chance(0.6))) special.set(plain[i], b); });
  let col = r.int(-1, 1);
  const first = col, put = (block: Name, cx: number, row: number, q: number, flip: boolean) => cells.push({ block, x: cx * 40, z: zOf(row), q, flip });
  for (let row = 0; row < n; row++) {
    if (crossing && row === crossRow) {
      put(wantBridge ? 'bridgeOut' : crossing[0], col, row, 0, r.chance(0.5));
      // Mirrored on one side so that rails meet.
      put(crossing[1], col + 1, row, 1, true); put(crossing[1], col - 1, row, 3, false);
    } else if (jogs.includes(row)) {
      const to = col === 0 ? r.pick([-1, 1]) : 0, east = to > col;
      put(c.bend, col, row, 0, !east); put(c.bend, to, row, 2, !east);
      put(side(), Math.max(col, to) + 1, row, 1, r.chance(0.5)); put(side(), Math.min(col, to) - 1, row, 3, r.chance(0.5));
      col = to;
    } else {
      put(special.get(row) ?? spine(), col, row, r.pick([0, 2]), r.chance(0.5));
      for (const s of [1, -1]) put(side(), col + s, row, facing(s > 0), r.chance(0.5));
    }
  }
  // Over budget: bring the edge right up to the road on one side of some rows. It also breaks up the outline.
  const open = (x: number, z: number) => (cells.some((q) => q.x === x && q.z === z) ? 0 : EDGE_COST[c.edge]);
  const cost = () => cells.reduce((sum, q) => sum + (BLOCKS[q.block] as Block).cost! + open(q.x + 40, q.z) + open(q.x - 40, q.z) + open(q.x, q.z + 40) + open(q.x, q.z - 40), 0), thin = new Map<number, number>();
  for (const q of r.shuffle(cells.filter((q) => c.sides.includes(q.block)))) {
    if (cost() <= BUDGET) break;
    // Rows with a bend are two blocks wide already and can lose both sides.
    const gone = thin.get(q.z) ?? 0;
    if (gone >= (cells.some((b) => b.z === q.z && b.block === c.bend) ? 2 : 1)) continue;
    thin.set(q.z, gone + 1);
    cells.splice(cells.indexOf(q), 1);
  }
  // Back to the middle of the map.
  const xs = cells.map((q) => q.x), mid = (Math.min(...xs) + Math.max(...xs)) / 2;
  for (const q of cells) q.x -= mid;
  return { cells, edge: c.edge, biome: c.biome, from: [first * 40 - mid, zOf(0) - 20], to: [col * 40 - mid, zOf(n - 1) + 20], cut: crossing === BRIDGE ? zOf(crossRow) : null };
}
/** Three roads up to the yard in front of the home base. */
function planFinale(r: Rng, act: 1 | 2): Plan {
  const c = FINALE[act], cells: Cell[] = [{ block: 'homeYard', x: 0, z: 40, q: 0, flip: r.chance(0.5) }], lane = dealer(r, c.lanes), side = dealer(r, c.sides);
  const put = (block: Name, cx: number, z: number, q: number, flip: boolean) => cells.push({ block, x: cx * 40, z, q, flip });
  for (const z of [-60, -20]) {
    for (const x of [-2, 0, 2]) put(lane(), x, z, r.pick([0, 2]), r.chance(0.5));
    for (const x of [-1, 1]) put(side(), x, z, r.pick([1, 3]), r.chance(0.5));
  }
  for (const s of [-1, 1]) { put(c.bend, s * 2, 20, 0, s > 0); put(side(), s * 2, 60, r.pick([0, 2]), r.chance(0.5)); }
  return { cells, edge: c.edge, biome: 'home base', from: [0, -80], to: [0, 80], cut: null };
}

// ---- the closed edge: written with the level at z < 0 and the outside at z > 0, 40 m long, under 9.6 m deep
function edgeRun(k: Kit, style: Recipe['edge'], tall: boolean): void {
  const done = k.tag('edge', { h: Number(tall) });
  const { r } = k, [m, t] = k.look.rock;
  if (style === 'rock') {
    for (let x = -20; x < 19;) {
      const w = Math.min(20 - x, r.cm(8, 15)), W = 20 - x - w < 5 ? 20 - x : w, h = r.cm(tall ? 10.5 : 6.5, 12), d = r.cm(5, 7), f = r.cm(-0.5, 0.3);
      k.put(m, x + W / 2, 0, f + d / 2, W, h, d, { tint: t + r.cm(-0.08, 0.05) });
      k.put(m, x + W / 2 + r.cm(-1, 1), h, 6, W - r.cm(2, 4), r.cm(1.5, 4), 5, { tint: t + 0.08 });
      k.put(m, x + r.cm(2, W - 2), 0, f - 0.3, r.cm(2, 4), r.cm(2, h * 0.7), 1.4, { tint: t - 0.08 });
      k.anchor(x + W / 2, h, f);
      x += W;
    }
    for (let i = 0; i < 2; i++) { const s = r.cm(1.6, 3); k.loose(m, r.cm(-17, 17), s * 0.2, 0.2, s, s, s, r.int(4, 20), r.int(-4, 4), t - 0.05); }
  } else if (style === 'town') {
    // Blind house fronts shoulder to shoulder.
    for (let x = -20; x < 19;) {
      const W = 20 - x < 26 ? 20 - x : Math.min(r.cm(13, 26), 10 - x), h = r.pick(tall ? [11.2, 14.6] : [8, 11.2, 14.6]);
      hulk(k.at(x + W / 2, 4.9 + r.cm(-0.5, 0.2)), W - 0.1, h, 9, undefined, true);
      x += W;
    }
  } else {
    k.put('concrete', 0, 0, 0.3, 40, tall ? 10.5 : 6.5, 0.6, { tint: -0.12 });
    for (let x = -17.5; x < 20; x += 7) k.put('concrete', x, 0, 0, 0.9, tall ? 10.8 : 6.8, 1, { tint: -0.2 });
    k.deco('dark', 0, tall ? 10.5 : 6.5, 0.3, 40, 0.3, 0.3); k.anchor(-10, 6.5, 0.2); k.anchor(10, 6.5, 0.2);
    // Works and stacks behind the wall give a skyline.
    for (const x of [-11, 9]) if (r.chance(0.75)) hulk(k.at(x + r.cm(-2, 2), 5.6), r.cm(8, 14), r.pick([8, 11.2]), 7, ['concrete', -0.25], true);
  }
  done();
}
/** The road goes into a shut tunnel or gate. */
function mouth(k: Kit): void {
  const done = k.tag('mouth');
  for (const s of [-1, 1]) k.put('concrete', s * 5.8, 0, 0, 2, 7, 2.2, { tint: -0.2 });
  k.put('concrete', 0, 5.4, 0, 9.8, 1.6, 2, { tint: -0.25 });
  k.put('metal', 0, 0, 0.1, 9.8, 5.4, 0.8, { tint: -0.35 });
  for (const x of [-3.4, 0, 3.4]) k.deco('metal', x, 0, -0.36, 0.4, 5.3, 0.2, { tint: -0.55 });
  k.anchor(0, 7, -0.9);
  done();
}

const now = (): number => (globalThis as { performance?: { now(): number } }).performance?.now() ?? 0;
const dist2 = (a: Slot, b: Slot) => (a.x - b.x) * (a.x - b.x) + (a.z - b.z) * (a.z - b.z);
const EYE = 1.68;
const sees = (c: Collider, a: Slot, b: Slot) => c.clear(a.x, a.y + EYE, a.z, b.x, b.y + EYE, b.z);

/** The same place, facing the way with the longest view. */
function lookAbout(c: Collider, s: Slot): Slot {
  let best = -1, at = 0;
  for (let n = 0; n < 96; n += 6) {
    const [cos, sin] = turn(n), t = c.sweep(s.x, s.y + EYE, s.z, sin * 90, -2, cos * 90, 0, 0, ray).t;
    if (t > best + 0.02) { best = t; at = n; }
  }
  return { ...s, yaw: Math.round((at > 48 ? at - 96 : at) * (Math.PI / 48) * 1000) / 1000 };
}
const ray = newTrace();

function attempt(seed: number, node: number, kind: LegKind, act: 1 | 2): { leg: Leg; col: Collider } {
  const r = makeRng(seed), look: Look = act === 1 ? DESERT : TOWN, finale = kind === 'finale';
  const twist: Twist = finale ? r.pick(['none', 'drones', 'scrappers', 'blackout'] as const) : r.pick(['drones', 'hunters', 'bridge-out', 'convoy', 'scrappers', 'blackout'] as const);
  const p = finale ? planFinale(r, act) : plan(r, kind, act, twist);
  const out = newOut(), brushes: Brush[] = out.brushes, blocks: Placed[] = [], meta: Meta = newMeta(), byMat = (a: Brush, b: Brush) => (a.mat < b.mat ? -1 : a.mat > b.mat ? 1 : 0);
  /** Build one piece with its own list, then add it sorted by material. */
  const piece = (x: number, y: number, z: number, q: number, flip: boolean, build: (k: Kit) => void): number => {
    const o = newOut();
    build(makeKit(o, r, look, { x, y, z, q, flip }));
    brushes.push(...o.brushes.sort(byMat));
    out.anchors.push(...o.anchors);
    for (const key of Object.keys(meta) as (keyof Meta)[]) (meta[key] as unknown[]).push(...o.meta[key]);
    return brushes.length;
  };
  // Ground: one slab, or two with the cut between them and a bed below.
  piece(0, 0, 0, 0, false, (k) => {
    const [m, t] = look.ground, slab = (a: number, b: number) => k.put(m, 0, -DEPTH, (a + b) / 2, 300, DEPTH, b - a, { tint: t });
    if (p.cut === null) slab(-150, 150); else { slab(-150, p.cut - CUT); slab(p.cut + CUT, 150); k.put(m, 0, -DEPTH - 1, p.cut, 300, 1, CUT * 2 + 4, { tint: t - 0.1 }); }
  });
  const taken = new Set<string>(), at = (x: number, z: number) => `${x},${z}`;
  for (const c of p.cells) {
    const b: Block = BLOCKS[c.block], from = brushes.length, w = b.w ?? 40, d = b.d ?? 40;
    const to = piece(c.x, 0, c.z, c.q, c.flip, b.build), sockets: V3[] = [], probe = makeKit({ brushes: [], anchors: sockets, meta: newMeta() }, r, look, { x: c.x, y: 0, z: c.z, q: c.q, flip: c.flip });
    for (const s of b.sockets) probe.anchor(s === 'e' ? w / 2 : s === 'w' ? -w / 2 : 0, 0, s === 'n' ? d / 2 : s === 's' ? -d / 2 : 0);
    if (c.block === 'homeYard') { probe.anchor(-60, 0, -20); probe.anchor(60, 0, -20); }
    blocks.push({ name: c.block, x: c.x, z: c.z, w, d, q: c.q, flip: c.flip, from, to, sockets });
    // Cells it covers, by middle.
    for (let x = c.x - w / 2 + 20; x < c.x + w / 2; x += 40) for (let z = c.z - d / 2 + 20; z < c.z + d / 2; z += 40) taken.add(at(x, z));
  }
  for (const key of taken) {
    const [x, z] = key.split(',').map(Number), side = (dx: number, dz: number) => !taken.has(at(x + dx * 40, z + dz * 40));
    for (const [dx, dz, q] of [[0, 1, 0], [1, 0, 1], [0, -1, 2], [-1, 0, 3]] as const) {
      if (!side(dx, dz)) continue;
      const low = p.cut === z && dx !== 0, ex = x + dx * 20, ez = z + dz * 20;
      piece(ex, 0, ez, q, false, (k) => {
        edgeRun(k, p.edge, blocks.some((b) => b.name === 'overpassSide' && b.z === z) && dx !== 0);
        // The cut is stopped by rock or masonry below ground level too.
        if (low) { const done = k.tag('edge'); k.put(look.rock[0], 0, -DEPTH, 3, CUT * 2 + 1, DEPTH - 0.02, 6, { tint: look.rock[1] - 0.1 }); done(); }
      });
    }
    // Posts where two edges meet at an outer corner.
    for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) if (side(dx, 0) && side(0, dz) && side(dx, dz)) piece(x + dx * 24.6, 0, z + dz * 24.6, 0, false, (k) => {
      if (p.edge === 'town') hulk(k, 9.4, r.pick([8, 11.2, 14.6]), 9.4, undefined, true); else { const done = k.tag('edge'); k.put(p.edge === 'wall' ? 'concrete' : look.rock[0], 0, 0, 0, 9.4, r.cm(8, 12), 9.4, { tint: p.edge === 'wall' ? -0.25 : look.rock[1] - 0.03 }); done(); }
    });
  }
  // Something on the ground outside, for those who look over the edge from a roof.
  const [ox, oz] = [...taken][0].split(',').map(Number), first = (o: number) => ((o % 40) + 40) % 40 - 120;
  piece(0, 0, 0, 0, false, (k) => {
    const done = k.tag('far');
    for (let x = first(ox); x <= 122; x += 40) for (let z = first(oz); z <= 122; z += 40) {
      if (taken.has(at(x, z)) || r.chance(0.35)) continue;
      if (p.edge === 'rock') k.loose(look.rock[0], x + r.cm(-4, 4), 0, z + r.cm(-4, 4), r.cm(12, 17), r.cm(7, 12), r.cm(9, 14), r.int(0, 24), r.int(-3, 3), look.rock[1] + r.cm(-0.05, 0.08));
      else { const w = r.cm(12, 17), h = r.cm(5, 10); k.deco('concrete', x, 0, z, w, h, 13, { tint: r.cm(-0.35, -0.1) }); k.deco('dark', x, h - 2.6, z, w + 0.1, 1.4, 13.1, { tint: 0.1 }); }
    }
    done();
  });
  piece(p.from[0], 0, p.from[1], 2, false, mouth);
  if (!finale) piece(p.to[0], 0, p.to[1], 0, false, mouth);
  for (const x of finale ? [-80, 80] : []) piece(x, 0, p.from[1], 2, false, mouth);

  // ---- slots
  let col = new Collider(brushes);
  const near = (x: number, z: number, dz: number, yaw: number): Slot => {
    for (const a of [4, 5.5, 7, 9, 11, 13]) for (const s of [0, 1.5, -1.5, 3, -3]) { const c = { x: x + s, y: 0, z: z + dz * a, yaw }; if (canStand(col, c) && canStand(col, { ...c, x: c.x + 0.6 }) && canStand(col, { ...c, x: c.x - 0.6 })) return c; }
    return { x, y: 0, z: z + dz * 4, yaw };
  };
  const half = cm(Math.PI * 1000) / 1000, start = finale ? meta.starts[0] : near(p.from[0], p.from[1], 1, 0), exit = finale ? meta.exits[0] : near(p.to[0], p.to[1], -1, half);
  const good = (l: Slot[]) => l.filter((s) => canStand(col, s));
  /** Up to n of them, spread out. */
  const spread = (l: Slot[], n: number, gap: number): Slot[] => {
    const res: Slot[] = [];
    for (const s of r.shuffle([...l])) if (res.length < n && res.every((q) => dist2(q, s) > gap * gap)) res.push(s);
    return res;
  };
  const objectives = good(meta.objectives), inside = objectives.filter((s) => Math.abs(s.x) < 60 && s.z > 20);
  const objective = finale ? inside[0] : objectives.sort((a, b) => Math.abs(a.z - exit.z * 0.45) - Math.abs(b.z - exit.z * 0.45) || a.x - b.x)[0];
  // The crew's own truck: where they climbed out, and where they are picked up. Wherever a lorry fits by the road.
  for (const at of [start, exit]) {
    const q = ((Math.round(at.yaw / (Math.PI / 2)) % 4) + 4) % 4, along = q % 2, slots = [...meta.objectives, ...meta.loot, ...meta.stations, ...meta.spawns, ...meta.lookouts, ...meta.chassis, start, exit];
    fit: for (const side of [4.2, -4.2, 5.6, -5.6, 7, -7]) for (const on of [2, 5, -1, 8]) {
      const [fx, fz] = [[0, 1], [1, 0], [0, -1], [-1, 0]][q], x = at.x + fx * on + fz * side, z = at.z + fz * on - fx * side, hx = along ? 4.6 : 1.6, hz = along ? 1.6 : 4.6;
      if (brushes.some((b) => b.max[1] > at.y + 0.2 && b.min[1] < at.y + 3.2 && b.max[0] > x - hx && b.min[0] < x + hx && b.max[2] > z - hz && b.min[2] < z + hz)) continue;
      if (!brushes.some((b) => Math.abs(b.max[1] - at.y) < 0.12 && b.min[0] <= x && b.max[0] >= x && b.min[2] <= z && b.max[2] >= z)) continue;
      if (slots.some((o) => Math.abs(o.x - x) < hx + 0.6 && Math.abs(o.z - z) < hz + 0.6)) continue;
      piece(x, at.y, z, q, false, (k) => truck(k, 0, 0, 'z'));
      break fit;
    }
  }
  col = new Collider(brushes);
  const station = good(meta.stations).filter((s) => dist2(s, objective ?? exit) > 100).sort((a, b) => (finale ? dist2(a, start) - dist2(b, start) : Math.abs(a.z + 20) - Math.abs(b.z + 20)) || a.x - b.x)[0];
  if (station) {
    // The locker stands behind whoever uses it.
    const q = ((Math.round(station.yaw / (Math.PI / 2)) % 4) + 4) % 4;
    piece(station.x, station.y, station.z, q, false, (k) => { const done = k.tag('locker', { z: -0.95 }); k.put('metal', 0, 0, -0.95, 1.7, 1.9, 0.6, { tint: -0.12 }); k.deco('canvas', 0, 1.9, -0.95, 1.9, 0.06, 0.8, { tint: -0.1 }); done(); });
    col = new Collider(brushes);
  }
  const far = finale ? 62 : 26;
  const spawns = spread(good(meta.spawns).filter((s) => { const d = dist2(s, start); return d > far * far && (d > 3600 || !sees(col, s, start)); }), 24, 9);
  const nowhere: Slot = { x: 0, y: -50, z: 0, yaw: 0 };
  const leg: Leg = {
    seed, node, kind, act, biome: p.biome, blocks, start, exit, objective: objective ?? nowhere, station: station ?? nowhere, spawns: spawns.map((s) => lookAbout(col, s)),
    level: { brushes, anchors: out.anchors, area: [...taken].map((q) => q.split(',').map(Number) as [number, number]), spawn: start, dummies: [], resupply: station ? [{ x: station.x, y: station.y, z: station.z }] : [] },
    lookouts: spread(good(meta.lookouts), 16, 8).map((s) => lookAbout(col, s)), cameras: spread(meta.cameras, 12, 10), droneRoutes: r.shuffle(meta.droneRoutes).slice(0, 5), loot: spread(good(meta.loot), 14, 6), chassis: spread(good(meta.chassis), 4, 25), doors: good(meta.doors),
    time: twist === 'blackout' ? 'night' : r.pick(['day', 'day', 'dusk', 'night'] as const), weather: r.chance(0.6) ? 'clear' : act === 1 ? 'dust' : 'rain',
    mix: twist === 'drones' ? 'drones' : twist === 'hunters' ? 'hunters' : twist === 'scrappers' ? 'scrappers' : kind === 'checkpoint' || finale ? r.pick(['guards', 'armour']) : r.pick(['patrol', 'guards', 'armour']),
    twist, hash: 0, tries: 1, problems: [], ms: 0, checkMs: 0,
  };
  leg.hash = hashBrushes(brushes);
  return { leg, col };
}

/** What is wrong with a leg; empty when it can be played. */
export function checkLeg(leg: Leg, col = new Collider(leg.level.brushes)): string[] {
  const bad: string[] = [], say = (s: string) => { bad.push(s); }, name = (s: Slot) => `${s.x},${s.y},${s.z}`;
  for (const b of leg.level.brushes) for (const i of [0, 2]) if (b.min[i] < -150.001 || b.max[i] > 150.001) { say(`brush outside at ${b.x},${b.z}`); return bad; }
  const walkable: [string, Slot[]][] = [['exit', [leg.exit]], ['objective', [leg.objective]], ['station', [leg.station]], ['spawn', leg.spawns], ['lookout', leg.lookouts], ['loot', leg.loot], ['chassis', leg.chassis]];
  for (const [kind, l] of [['start', [leg.start]], ...walkable] as [string, Slot[]][]) for (const s of l) if (!canStand(col, s)) say(`${kind} has no footing at ${name(s)}`);
  for (const s of leg.spawns) if (dist2(s, leg.start) <= 3600 && sees(col, s, leg.start)) say(`spawn in sight of the start at ${name(s)}`);
  if (leg.spawns.length < 8) say('too few spawns');
  if (bad.length) return bad;
  const w = new Walker(col, leg.start);
  for (const [kind, l] of walkable) for (const s of l) if (!w.reach(s)) { say(`${kind} cannot be reached at ${name(s)}`); return bad; }
  return bad;
}

const KINDS: readonly LegKind[] = ['town', 'wadi', 'depot', 'checkpoint', 'ambush', 'finale'];
/** The same leg for the same arguments, in every browser. */
export function makeLeg(seed: number, node: number, kind: LegKind, act: 1 | 2): Leg {
  let ms = 0, checkMs = 0, s = (Math.imul(seed ^ 0x5bd1e995, 0x9e3779b1) + Math.imul(node + 1, 0x85ebca6b) + Math.imul(KINDS.indexOf(kind) * 2 + act, 0xc2b2ae35)) >>> 0;
  for (let tries = 1; ; tries++) {
    const t0 = now(), { leg, col } = attempt(s, node, kind, act), t1 = now(), problems = checkLeg(leg, col);
    ms += t1 - t0; checkMs += now() - t1;
    if (!problems.length || tries === 8) return Object.assign(leg, { seed, tries, problems, ms, checkMs });
    s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) >>> 0;
  }
}

