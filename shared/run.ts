// The road trip between legs: route map, crew, truck work, radio events, contracts, nicknames, saves and small unlocks.
// Pure functions over `RunState`: the page keeps the state, the server only ever sees the setup of one leg.
import { isLook, lookFor } from './looks.ts';
import { FULL_BODY_MASK, LimbBit, Upgrade, bitIndex } from './contracts.ts';
import { makeRng, type Rng } from './gen/kit.ts';
import type { LegKind } from './gen/leg.ts';
import { PARTS } from './parts.ts';
import { SAVE_VERSION, type ChassisKind, type CrewBody, type LegResult, type NodeKind, type OpenCheckpoint, type RoadSetup, type RouteNode, type RunState, type SavedTruck } from './road-types.ts';
import { HABITS, LOOKS, LOOK_MOST, Look, MOUNTS, soundKit } from './upgrades.ts';

const COLUMNS = 5, NAMES = ['Tin', 'Mortar', 'Hinge', 'Gasket', 'Rook', 'Shim'];
/** Machines in the truck; a sixth climbs in when six people play. */
export const CREW = 5, MOST = NAMES.length;
/** What the names of places are made of. Invented, and meant to sound like nowhere in particular. */
const PLACE: Record<1 | 2, [string[], string[]]> = {
  1: [['Dry', 'Red', 'Long', 'Broken', 'Salt', 'Low', 'Crow', 'Nine'], ['Well', 'Mile', 'Kiln', 'Cut', 'Shelf', 'Ford', 'Ridge', 'Post']],
  2: [['Grey', 'Old', 'Upper', 'Cold', 'Iron', 'Lower', 'North', 'Ash'], ['Works', 'Bridge', 'Lock', 'Yard', 'Mill', 'Crossing', 'Gate', 'Quay']],
};

export function makeRoute(seed: number): RouteNode[] {
  const r = makeRng(seed ^ 0x51ed270b), nodes: RouteNode[] = [], used = new Set<string>();
  const place = (act: 1 | 2): string => { for (let i = 0; ; i++) { const n = `${r.pick(PLACE[act][0])} ${r.pick(PLACE[act][1])}`; if (!used.has(n) || i > 30) { used.add(n); return n; } } };
  const cols: RouteNode[][] = [];
  let radio = false;
  for (let c = 0; c < COLUMNS; c++) {
    const act: 1 | 2 = c < 3 ? 1 : 2, count = c === 0 ? 2 : r.int(2, 3), kinds = r.shuffle<NodeKind>(['town', 'wadi', 'depot', 'checkpoint', 'ambush']);
    // The first choice is gentle, and at least one stop on the way is only talk.
    if (c === 0) kinds.splice(0, 2, 'town', 'wadi');
    if (c > 0 && (r.chance(0.4) || (c === COLUMNS - 1 && !radio))) { kinds[r.int(0, count - 1)] = 'radio'; radio = true; }
    const col = Array.from({ length: count }, (_, row): RouteNode => ({ id: nodes.length + row, column: c, row, kind: kinds[row], act, name: place(act), next: [] }));
    nodes.push(...col); cols.push(col);
  }
  const home: RouteNode = { id: nodes.length, column: COLUMNS, row: 0, kind: 'finale', act: 2, name: 'Home gate', next: [] };
  nodes.push(home); cols.push([home]);
  for (let c = 0; c < COLUMNS; c++) {
    const a = cols[c], b = cols[c + 1];
    // Walk down both columns together, always moving on in one or both: every place gets a road and none can cross. Try again if one place would have three.
    do {
      for (const n of a) n.next = [];
      for (let i = 0, j = 0; ;) {
        a[i].next.push(b[j].id);
        const down = i < a.length - 1, across = j < b.length - 1;
        if (!down && !across) break;
        const step = down && across ? r.int(0, 3) : down ? 0 : 1;
        if (step !== 1) i++;
        if (step !== 0) j++;
      }
    } while (a.some((n) => n.next.length > 2));
  }
  return nodes;
}

const body = (slot: number, chassis: ChassisKind): CrewBody => ({ slot, name: NAMES[slot], chassis, mask: FULL_BODY_MASK, parts: 0, power: 100, gear: 0, limbs: [slot, slot, slot, slot], state: 'body', look: lookFor(NAMES[slot]) });
/** Things a finished run may open for the next: small, and never needed. */
export const UNLOCKS: Record<string, { text: string; from: string }> = {
  scrap: { text: 'Start with 20 scrap', from: 'Finish two legs in one run' },
  optics: { text: 'Start with head optics', from: 'Shoot down five drones in one run' },
  scout: { text: 'Start with a spare scout chassis', from: 'Reach the ruined country' },
  paint: { text: 'Sand and rust paint', from: 'Get home' },
};
export function newRun(seed: number, unlocks: readonly string[], many = CREW): RunState {
  const has = (u: string) => unlocks.includes(u);
  return {
    version: SAVE_VERSION as 8, seed, route: makeRoute(seed), node: -1, done: [], heat: 0, scrap: has('scrap') ? 30 : 10, fuel: 2, parts: [], upgrades: has('optics') ? [Upgrade.OPTICS] : [], chassis: has('scout') ? ['standard', 'scout'] : ['standard'],
    crew: NAMES.slice(0, many).map((_, i) => body(i, i === 1 ? 'heavy' : i === 4 ? 'scout' : 'standard')), contract: null,
    stats: { kills: 0, limbsLost: 0, limbsLent: 0, headsCarried: 0, spotted: 0, legs: 0, dronesDown: 0, seconds: 0 }, nicknames: {}, phase: 'truck', won: false,
  };
}
export function earned(r: RunState): string[] {
  return [r.stats.legs >= 2 && 'scrap', r.stats.dronesDown >= 5 && 'optics', r.done.some((n) => r.route[n].act === 2) && 'scout', r.won && 'paint'].filter((x): x is string => !!x);
}

export const choices = (r: RunState): RouteNode[] => (r.phase !== 'truck' ? [] : r.node < 0 ? r.route.filter((n) => n.column === 0) : r.route[r.node].next.map((i) => r.route[i]));

// ---------------------------------------------------------------- contracts and radio

/** Taken before a leg: harder, for more. `heat` is added at the start, `pay` multiplies what is found. */
export const CONTRACTS: Record<string, { name: string; text: string; heat: number; pay: number }> = {
  loud: { name: 'Make some noise', text: 'Start at 30 more heat. Scrap is worth half as much again.', heat: 30, pay: 1.5 },
  hunted: { name: 'Price on your heads', text: 'The hunters are on your trail from the start. Scrap is doubled.', heat: 50, pay: 2 },
};
export interface Choice { text: string; result: string; cost?: number; apply: (r: RunState, g: Rng) => void }
export interface RadioEvent { title: string; text: string; choices: Choice[] }
const cool = (r: RunState, n: number) => { r.heat = Math.max(0, Math.min(100, r.heat + n)); };
const RADIO: RadioEvent[] = [
  { title: 'Crossed wires', text: 'A patrol reads out its route on an open channel, twice, because someone was not listening.', choices: [
    { text: 'Go around them', result: 'You lose an hour and nobody sees you. Heat falls.', apply: (r) => cool(r, -20) },
    { text: 'Rob the fuel stop they just left', result: 'Good scrap. Somebody notices the padlock.', apply: (r) => { r.scrap += 25; cool(r, 12); } }] },
  { title: 'A truck on its side', text: 'Its load is all over the road: pipes, a door, and one complete leg.', choices: [
    { text: 'Search it properly', result: 'A pair of leg actuators, still boxed.', apply: (r) => { r.upgrades.push(Upgrade.ACTUATORS); cool(r, 8); } },
    { text: 'Take what is on the road', result: 'Fifteen scrap, and you are gone in a minute.', apply: (r) => { r.scrap += 15; } }] },
  { title: 'The toll', text: 'A bored voice offers to look the other way for twenty scrap.', choices: [
    { text: 'Pay', cost: 20, result: 'The barrier goes up. The voice wishes you a dull evening.', apply: (r) => cool(r, -35) },
    { text: 'Offer a dance instead', result: 'It was not the right audience. Heat rises, but they did laugh.', apply: (r) => cool(r, 10) }] },
  { title: 'Lost property', text: 'Someone is selling "one robot body, no head, no questions" on the local frequency.', choices: [
    { text: 'Buy it', cost: 15, result: 'It is a bit rusty and entirely yours.', apply: (r, g) => { r.chassis.push(g.pick<ChassisKind>(['standard', 'heavy', 'scout'])); } },
    { text: 'Ask whose it was', result: 'The line goes dead.', apply: () => {} }] },
  { title: 'Your own wanted notice', text: 'The description is unkind but accurate. The drawing looks nothing like you.', choices: [
    { text: 'Correct the drawing', result: 'Mortar insists. It now looks exactly like you.', apply: (r) => { cool(r, 15); r.scrap += 10; } },
    { text: 'Leave it', result: 'They are now looking for a fridge with legs.', apply: (r) => cool(r, -15) }] },
];
export const radioFor = (r: RunState, node: number): RadioEvent => RADIO[makeRng(r.seed + node * 101).int(0, RADIO.length - 1)];
export function answer(r: RunState, node: number, choice: number): string | null {
  const c = radioFor(r, node).choices[choice];
  if (!c || (c.cost ?? 0) > r.scrap || !choices(r).some((n) => n.id === node)) return null;
  r.scrap -= c.cost ?? 0;
  burn(r);
  c.apply(r, makeRng(r.seed + node * 977));
  r.node = node; r.done.push(node);
  return c.result;
}

// ---------------------------------------------------------------- the truck

const LIMBS = [LimbBit.ARM_L, LimbBit.ARM_R, LimbBit.LEG_L, LimbBit.LEG_R];
export const LIMB_WORDS = ['left arm', 'right arm', 'left leg', 'right leg'];
export const COST = { limb: 8, repair: 4, power: 5, chassis: 30 } as const;
const damageOf = (c: CrewBody): number => { let n = 0; for (let i = 0; i < 6; i++) n += (c.parts >> (i * 2)) & 3; return n; };
/** Scrap for putting right everything damaged but not missing. */
export const repairCost = (c: CrewBody): number => damageOf(c) * COST.repair;
const pay = (r: RunState, n: number): boolean => { if (r.scrap < n) return false; r.scrap -= n; return true; };
const crewOf = (r: RunState, slot: number): CrewBody | undefined => (r.phase === 'truck' ? r.crew.find((c) => c.slot === slot) : undefined);

export function rebuild(r: RunState, slot: number, chassis: ChassisKind): boolean {
  const c = crewOf(r, slot), i = r.chassis.indexOf(chassis);
  if (c?.state !== 'head' || i < 0) return false;
  r.chassis.splice(i, 1);
  Object.assign(c, body(slot, chassis), { name: c.name, look: c.look, gear: c.gear & Upgrade.OPTICS });
  return true;
}
/** A plain new body from scrap, when no spare is left. */
export const buyChassis = (r: RunState): boolean => { if (r.phase !== 'truck' || !pay(r, COST.chassis)) return false; r.chassis.push('standard'); return true; };
export function repair(r: RunState, slot: number): boolean {
  const c = crewOf(r, slot);
  if (c?.state !== 'body' || !damageOf(c) || !pay(r, repairCost(c))) return false;
  c.parts = 0;
  return true;
}
export function charge(r: RunState, slot: number): boolean { const c = crewOf(r, slot); if (c?.state !== 'body' || c.power >= 100 || !pay(r, COST.power)) return false; c.power = 100; return true; }
export function buyLimb(r: RunState, slot: number, limb: number): boolean {
  const c = crewOf(r, slot), bit = LIMBS[limb];
  if (c?.state !== 'body' || !bit || c.mask & bit || !pay(r, COST.limb)) return false;
  c.mask |= bit; c.limbs[limb] = slot; clearDamage(c, bit);
  return true;
}
const clearDamage = (c: CrewBody, bit: number) => { c.parts &= ~(3 << (bitIndex(bit) * 2)); };
/** Hand a limb over, or swap it for the other's when both have one. Damage and upgrades travel with it. */
export function moveLimb(r: RunState, from: number, to: number, limb: number): boolean {
  const a = crewOf(r, from), b = crewOf(r, to), bit = LIMBS[limb];
  if (!bit || a === b || a?.state !== 'body' || b?.state !== 'body' || !(a.mask & bit)) return false;
  const at = bitIndex(bit) * 2, both = (b.mask & bit) !== 0, hurt = (c: CrewBody) => (c.parts >> at) & 3, set = (c: CrewBody, v: number) => { c.parts = (c.parts & ~(3 << at)) | (v << at); };
  const up = limb === 0 ? Upgrade.SHIELD : limb === 3 ? Upgrade.ACTUATORS : 0, ha = hurt(a), hb = hurt(b), oa = a.limbs[limb], ob = b.limbs[limb], ga = a.gear & up, gb = both ? b.gear & up : 0;
  set(b, ha); set(a, both ? hb : 0);
  b.limbs[limb] = oa; a.limbs[limb] = both ? ob : from;
  a.gear = (a.gear & ~up) | gb; b.gear = (b.gear & ~up) | ga;
  b.mask |= bit; if (!both) a.mask &= ~bit;
  if (oa !== to) r.stats.limbsLent++;
  return true;
}
export function fit(r: RunState, slot: number, upgrade: number): boolean {
  const c = crewOf(r, slot), i = r.upgrades.indexOf(upgrade), on = upgrade === Upgrade.SHIELD ? LimbBit.ARM_L : upgrade === Upgrade.OPTICS ? LimbBit.HEAD : LimbBit.LEG_R;
  if (!c || i < 0 || c.state === 'lost' || c.gear & upgrade || (c.state === 'head' ? upgrade !== Upgrade.OPTICS : !(c.mask & on))) return false;
  r.upgrades.splice(i, 1); c.gear |= upgrade;
  return true;
}

// ---------------------------------------------------------------- driving on

export function takeContract(r: RunState, id: string | null): boolean { if (r.phase !== 'truck' || (id !== null && !CONTRACTS[id])) return false; r.contract = id; return true; }
const LEGS: Partial<Record<NodeKind, LegKind>> = { town: 'town', wadi: 'wadi', depot: 'depot', checkpoint: 'checkpoint', ambush: 'ambush', finale: 'finale' };
export function setupFor(r: RunState, node: number): { leg: { seed: number; node: number; kind: LegKind; act: 1 | 2 }; road: RoadSetup } | null {
  const n = r.route[node], kind = n && LEGS[n.kind];
  if (!kind || !choices(r).includes(n)) return null;
  return { leg: { seed: r.seed, node, kind, act: n.act }, road: { mode: 'road', heat: Math.min(100, r.heat + (r.fuel ? 0 : ON_FOOT) + (r.contract ? CONTRACTS[r.contract].heat : 0)), crew: copyCrew(r.crew), contract: r.contract, nicknames: { ...r.nicknames } } };
}
const copyCrew = (l: readonly CrewBody[]): CrewBody[] => l.map((c) => ({ ...c, limbs: [...c.limbs] as CrewBody['limbs'] }));
/** Leave the truck. */
export const depart = (r: RunState): void => { r.phase = 'leg'; };
/** Heat for going on foot when the tank is dry. */
export const ON_FOOT = 25;
const burn = (r: RunState): void => { if (r.fuel > 0) r.fuel--; else r.heat = Math.min(100, r.heat + ON_FOOT); };

/** Names earned on the road, from what a robot looks like by the end of a leg. */
const NICK: [(c: CrewBody, r: RunState) => boolean, string[]][] = [
  [(c) => c.state === 'head', ['the Bowling Ball', 'the Head', 'Luggage']],
  [(c) => c.state === 'body' && c.limbs.filter((o, i) => o !== c.slot && c.mask & LIMBS[i]).length >= 2, ['Spare Parts', 'the Patchwork', 'Hand-me-down']],
  [(c) => c.state === 'body' && !(c.mask & LimbBit.LEG_L && c.mask & LimbBit.LEG_R), ['the Hopper', 'Kickstand', 'Half Pace']],
  [(c) => c.state === 'body' && !(c.mask & LimbBit.ARM_L && c.mask & LimbBit.ARM_R), ['Lefty', 'One-Glove', 'the Handshake']],
  [(c) => c.state === 'body' && c.power < 25, ['Flat Battery', 'Sleepy']],
  [(c, r) => c.slot === 0 && r.stats.kills >= 15, ['the Bad Weather', 'Trouble']],
];
export function finishLeg(r: RunState, node: number, l: LegResult): void {
  const gain = r.contract ? CONTRACTS[r.contract].pay : 1, g = makeRng(r.seed + node * 31 + 7);
  r.crew = copyCrew(l.crew);
  for (const k of Object.keys(l.stats) as (keyof typeof l.stats)[]) r.stats[k] += l.stats[k] ?? 0;
  r.stats.seconds += l.seconds;
  r.contract = null;
  // Losing ends the run only when no body is left and no head can have one.
  const alive = r.crew.some((c) => c.state === 'body') || (r.crew.some((c) => c.state === 'head') && r.chassis.length + l.chassis.length > 0);
  if (r.fuel > 0) r.fuel--;
  r.scrap += Math.round(l.scrap * gain); r.fuel = Math.min(9, r.fuel + l.fuel); r.parts.push(...l.parts.filter((p) => p >= 0 && p < PARTS.length && !r.parts.includes(p)));
  r.upgrades.push(...l.upgrades); r.chassis.push(...l.chassis);
  r.heat = Math.round(Math.max(0, Math.min(100, l.heat * 0.6)));
  for (const c of r.crew) { const fits = NICK.filter(([when]) => when(c, r)); if (fits.length) r.nicknames[c.slot] = g.pick(fits[0][1]); }
  if (l.won) { r.node = node; r.done.push(node); r.stats.legs++; }
  if (l.won && r.route[node].kind === 'finale') { r.won = true; r.phase = 'over'; } else r.phase = l.won && alive ? 'truck' : 'over';
}

// ---------------------------------------------------------------- saving

/** Somebody more to seat: a plain machine joins the truck. */
export function enlist(r: RunState, many: number): void { while (r.crew.length < Math.min(many, MOST)) r.crew.push(body(r.crew.length, 'standard')); }

/** Everything that can be done to the crew at the truck, by name. Used for every click, here or from a friend's screen; nonsense does nothing. */
export const TRUCK = { rebuild, buyChassis, repair, charge, buyLimb, moveLimb, fit, takeContract } as const;
export type TruckOp = keyof typeof TRUCK;
export type TruckArg = number | string | null;
export function work(r: RunState, op: string, args: unknown): boolean {
  if (!Object.hasOwn(TRUCK, op) || !Array.isArray(args) || args.length > 3 || !args.every((a) => a === null || (typeof a === 'number' && Number.isInteger(a)) || (typeof a === 'string' && a.length < 20))) return false;
  if (op === 'takeContract' && args[0] !== null && !Object.hasOwn(CONTRACTS, String(args[0]))) return false;
  return (TRUCK[op as TruckOp] as (r: RunState, ...a: TruckArg[]) => boolean)(r, ...args);
}

export const save = (r: RunState): string => JSON.stringify(r);
const num = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
function cleanTruck(t: unknown): SavedTruck | null {
  if (!t || typeof t !== 'object') return null;
  const o = t as SavedTruck;
  if (typeof o.live !== 'boolean' || !num(o.kind, 0, 7) || !num(o.fuel, 0, 200) || !num(o.hull, 0, 1) || !num(o.belt, 0, 500) || !num(o.armOwner, -1, 255)) return null;
  if (!Array.isArray(o.wear) || o.wear.length !== 9 || !o.wear.every((w) => num(w, 0, 1))) return null;
  if (!Array.isArray(o.glass) || o.glass.length !== 6 || !o.glass.every((g) => num(g, 0, 3) && Number.isInteger(g))) return null;
  if (!Array.isArray(o.dents) || o.dents.length > 32 || !o.dents.every((d) => Array.isArray(d) && d.length === 7 && d.every((n) => num(n, -1e3, 1e4)))) return null;
  const kit = Array.isArray(o.kit) && o.kit.length === MOUNTS ? soundKit(o.kit) : Array<number>(MOUNTS).fill(0);
  const looks = Array.isArray(o.looks) && o.looks.length === LOOKS ? o.looks.map((v, k) => (num(v, 0, LOOK_MOST[k]) ? Math.floor(v) : 0)) : Array<number>(LOOKS).fill(0);
  const habits = Array.isArray(o.habits) && o.habits.length === HABITS ? o.habits.map((h) => (num(h, 0, 1e7) ? h : 0)) : Array<number>(HABITS).fill(0);
  const trophies = num(o.trophies, 0, LOOK_MOST[Look.TROPHY]) ? Math.floor(o.trophies) : looks[Look.TROPHY];
  looks[Look.TROPHY] = trophies;
  const radio = num(o.radio, 0, 3) ? Math.floor(o.radio) : 0;
  const flares = num(o.flares, 0, 20) ? Math.floor(o.flares) : 4;
  const lost = num(o.lost, 0, 255) && Number.isInteger(o.lost) ? o.lost : 0;
  const lamps: [number, number] = Array.isArray(o.lamps) && o.lamps.length === 2 && num(o.lamps[0], 0, 1) && num(o.lamps[1], 0, 1) ? [o.lamps[0], o.lamps[1]] : [1, 1];
  const shells = num(o.shells, 0, 4) ? Math.floor(o.shells) : 4, socketOwner = num(o.socketOwner, -1, 255) && Number.isInteger(o.socketOwner) ? o.socketOwner : -1;
  const plough = num(o.plough, 0, 2) && Number.isInteger(o.plough) ? o.plough : 0;
  return { live: o.live, kind: o.kind, fuel: o.fuel, hull: o.hull, belt: o.belt, armOwner: o.armOwner, wear: [...o.wear], glass: [...o.glass], dents: o.dents.map((d) => [...d]), kit, looks, habits, trophies, radio, flares, lost, lamps, plough, shells, socketOwner, ...(num(o.charge, 0, 1) ? { charge: o.charge } : {}) };
}
const isRunLength = (v: unknown): v is OpenCheckpoint['length'] => v === 'short' || v === 'long' || v === 'story' || v === 'haul';
export function cleanOpen(o: unknown): OpenCheckpoint | undefined {
  if (!o || typeof o !== 'object') return undefined;
  const c = o as OpenCheckpoint;
  if (!isRunLength(c.length) || !num(c.distance, 0, 1e6) || !num(c.chunk, 0, 4000) || !num(c.stop, -1, 1000) || !num(c.scrap, 0, 1e6) || !num(c.heat, 0, 100) || !num(c.seconds, 0, 1e7)) return undefined;
  if (!Array.isArray(c.trucks) || c.trucks.length < 1 || c.trucks.length > 2) return undefined;
  const trucks = c.trucks.map(cleanTruck);
  if (trucks.some((t) => !t)) return undefined;
  const out: OpenCheckpoint = { length: c.length, distance: c.distance, chunk: Math.floor(c.chunk), stop: Math.floor(c.stop), scrap: c.scrap, heat: c.heat, seconds: c.seconds, trucks: trucks as SavedTruck[] };
  if (c.mode === 'open' || c.mode === 'dead' || c.mode === 'haul') out.mode = c.mode;
  if (Array.isArray(c.setPiecesUsed) && c.setPiecesUsed.length <= 16 && c.setPiecesUsed.every((n) => num(n, 0, 64) && Number.isInteger(n))) out.setPiecesUsed = [...c.setPiecesUsed];
  if (Array.isArray(c.happened) && c.happened.length <= 128 && c.happened.every((n) => num(n, 0, 255) && Number.isInteger(n))) out.happened = [...c.happened];
  if (num(c.truckUpgrades, 0, 0xffff) && Number.isInteger(c.truckUpgrades)) out.truckUpgrades = c.truckUpgrades;
  if (num(c.nestsBurned, 0, 200) && Number.isInteger(c.nestsBurned)) out.nestsBurned = c.nestsBurned;
  if (typeof c.region === 'string' && c.region.length <= 24) out.region = c.region;
  if (num(c.bestDistance, 0, 1e7)) out.bestDistance = c.bestDistance;
  if (typeof c.giantSeen === 'boolean') out.giantSeen = c.giantSeen;
  if (Array.isArray(c.encountersUsed) && c.encountersUsed.length <= 64 && c.encountersUsed.every((e) => Array.isArray(e) && typeof e[0] === 'string' && e[0].length <= 32 && num(e[1], 0, 1e7))) out.encountersUsed = c.encountersUsed.map(([id, m]) => [id, m]);
  if (Array.isArray(c.crewUlts) && c.crewUlts.length <= 8 && c.crewUlts.every((u) => Array.isArray(u) && u.length === 3 && num(u[0], 0, 63) && num(u[1], 0, 12) && num(u[2], 0, 600))) out.crewUlts = c.crewUlts.map(([a, b, d]) => [a, b, d]);
  if (typeof c.track === 'string' && c.track.length <= 24) out.track = c.track;
  if (isRunLength(c.runLength)) out.runLength = c.runLength;
  if (num(c.leg, 0, 32) && Number.isInteger(c.leg)) out.leg = c.leg;
  if (num(c.fusion, 0, 200) && Number.isInteger(c.fusion)) out.fusion = c.fusion;
  if (Array.isArray(c.seats) && c.seats.length <= 8 && c.seats.every((u) => Array.isArray(u) && u.length === 2 && num(u[0], 0, 12) && num(u[1], 0, 600))) out.seats = c.seats.map(([a, b]) => [a, b]);
  if (c.weekly === true) out.weekly = true;
  return out;
}
/** Null when it is not ours, damaged or from another version. Migrates versions 1..7 to version 8. */
export function load(text: string): RunState | null {
  try {
    const raw = JSON.parse(text) as Record<string, unknown>, r = raw as unknown as RunState, list = (v: unknown, ok: (x: never) => boolean): boolean => Array.isArray(v) && v.length < 300 && (v as never[]).every(ok);
    const kind = (x: unknown) => x === 'standard' || x === 'heavy' || x === 'scout';
    // Version 1 had no looks: everybody gets the one their name gives.
    if (raw?.version === 1) { raw.version = 2; if (Array.isArray(r.crew)) for (const c of r.crew) c.look = lookFor(String(c.name)); }
    // Version 2 -> 3 -> 4 -> 5 -> 6 -> 7 -> 8 seamless migration.
    if (raw?.version === 2) raw.version = 3;
    if (raw?.version === 3) raw.version = 4;
    if (raw?.version === 4) raw.version = 5;
    if (raw?.version === 5) raw.version = 6;
    if (raw?.version === 6) raw.version = 7;
    // Version 8 adds the Thumper's shells and the arm socket's owner: older trucks have neither, `cleanTruck` fills them in.
    if (raw?.version === 7) raw.version = 8;
    if (raw?.version !== SAVE_VERSION || !num(r.seed, 0, 0xffffffff) || !num(r.heat, 0, 100) || !num(r.scrap, 0, 1e6) || !num(r.fuel, 0, 9)) return null;
    const route = makeRoute(r.seed), node = (n: unknown) => num(n, 0, route.length - 1) && Number.isInteger(n);
    if (!(r.node === -1 || node(r.node)) || !list(r.done, node) || !list(r.parts, (n) => num(n, 0, PARTS.length - 1) && Number.isInteger(n)) || !list(r.upgrades, (n) => n === 1 || n === 2 || n === 4) || !list(r.chassis, kind)) return null;
    if (!Array.isArray(r.crew) || r.crew.length < CREW || r.crew.length > MOST || !r.crew.every((c, i) => c.slot === i && kind(c.chassis) && num(c.mask, 0, FULL_BODY_MASK) && [c.mask, c.parts, c.gear].every(Number.isInteger) && num(c.parts, 0, 0xffffff) && num(c.power, 0, 100) && num(c.gear, 0, 7) && isLook(c.look) && ['body', 'head', 'lost'].includes(c.state) && Array.isArray(c.limbs) && c.limbs.length === 4 && c.limbs.every((o) => num(o, 0, r.crew.length - 1) && Number.isInteger(o)))) return null;
    if (r.open !== undefined && !cleanOpen(r.open)) return null;
    const open = cleanOpen(r.open);
    const fresh = newRun(r.seed, []), stats = { ...fresh.stats };
    for (const k of Object.keys(stats) as (keyof typeof stats)[]) if (num(r.stats?.[k], 0, 1e9)) stats[k] = r.stats[k];
    const nicknames: Record<number, string> = {};
    for (let i = 0; i < r.crew.length; i++) if (typeof r.nicknames?.[i] === 'string') nicknames[i] = r.nicknames[i].slice(0, 24);
    // Quitting in the middle of a leg means starting that leg again.
    const out: RunState = { ...fresh, route, node: r.node, done: r.done, heat: r.heat, scrap: r.scrap, fuel: r.fuel, parts: r.parts, upgrades: r.upgrades, chassis: r.chassis, crew: r.crew.map((c, i) => ({ ...body(i, c.chassis), mask: c.mask, parts: c.parts, power: c.power, gear: c.gear, limbs: c.limbs, state: c.state, look: c.look })), contract: typeof r.contract === 'string' && Object.hasOwn(CONTRACTS, r.contract) ? r.contract : null, stats, nicknames, phase: r.phase === 'over' ? 'over' : 'truck', won: r.won === true };
    if (open) out.open = open;
    return out;
  } catch { return null; }
}
