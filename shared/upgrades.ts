// What the squad bolts onto its truck. A part is two small numbers, which it is and how good (tier 1 to 3), in one byte at each of
// twelve places; everything it does follows from this table, the same on the server and in the driver's own prediction.
import { T, TRUCK, type TruckState } from './truck.ts';

/** Places on the truck. */
export const Mount = { BUMPER: 0, ROOF_F: 1, ROOF_R: 2, CAB: 3, BED_FL: 4, BED_FR: 5, BED_RL: 6, BED_RR: 7, LEFT: 8, RIGHT: 9, TAIL: 10, UNDER: 11 } as const;
export const MOUNTS = 12;
const { BUMPER, ROOF_F, ROOF_R, CAB, BED_FL, BED_FR, BED_RL, BED_RR, LEFT, RIGHT, TAIL, UNDER } = Mount;
const ROOF = [ROOF_F, ROOF_R], BED = [BED_FL, BED_FR, BED_RL, BED_RR], SIDES = [LEFT, RIGHT];

/** By number; only ever add at the end (saves and blueprints name them so). */
export const Up = {
  NONE: 0,
  PLOUGH: 1, DOORS: 2, CAGES: 3, GUARDS: 4, SPIKES: 5, RAM: 6,
  GUN: 7, FLAMER: 8, HARPOON: 9, MINES: 10, MORTAR: 11, SAWS: 12,
  LIGHTS: 13, CRANE: 14, MAGNET: 15, RADAR: 16, PLATFORM: 17, BENCH: 18, BLADDER: 19, SMOKE: 20, DASHCAM: 21,
  TURBO: 22, RADIATOR: 23, CLUTCH: 24, TYRES: 25, BANK: 26, SOLAR: 27,
  /** Slice 16: consumable roadside engine/mechanical repair kit carried like a crate. */
  PARTS: 28,
  /** Slice 18: the two-man cannon, a post for a robot's own arm with a gun, and the thing that throws a robot (only behind its flag). */
  THUMPER: 29, ARMSOCKET: 30, SLING: 31,
} as const;
/** Full: blueprints are one bit each in a 32-bit number. */
export const UPS = 32;
export type Group = 'armour' | 'weapon' | 'utility' | 'engine';
export interface UpDef { name: string; group: Group; mounts: readonly number[]; /** Kilograms and scrap at tier 1; each tier more adds 40% and 80%. */ kg: number; cost: number; /** Common enough for a starter pack. */ common?: boolean; /** Mounts it takes as well as its own: nothing else goes there while it is on. */ span?: readonly number[] }
const def = (name: string, group: Group, mounts: readonly number[], kg: number, cost: number, common = false, span?: readonly number[]): UpDef => ({ name, group, mounts, kg, cost, common, ...(span ? { span } : {}) });
export const UP: readonly UpDef[] = [
  def('', 'utility', [], 0, 0),
  def('Plough', 'armour', [BUMPER], 180, 20, true), def('Door plates', 'armour', SIDES, 90, 14, true), def('Window cages', 'armour', [CAB], 60, 12, true), def('Wheel guards', 'armour', SIDES, 70, 14), def('Spiked wheels', 'armour', SIDES, 60, 18), def('Ram frame', 'armour', [BUMPER, UNDER], 220, 24),
  def('Second gun', 'weapon', [ROOF_F], 110, 30), def('Flame thrower', 'weapon', [TAIL], 90, 26), def('Harpoon winch', 'weapon', [BUMPER, TAIL], 130, 26), def('Mine dropper', 'weapon', [TAIL, UNDER], 80, 24), def('Mortar rack', 'weapon', BED, 140, 32), def('Saw blades', 'weapon', SIDES, 100, 24),
  def('Spotlights', 'utility', [...ROOF, BUMPER], 25, 10, true), def('Crane arm', 'utility', [BED_RL, BED_RR], 160, 22), def('Scrap magnet', 'utility', [TAIL, BED_RL, BED_RR], 90, 18), def('Radar dish', 'utility', ROOF, 45, 22), def('Roof platform', 'utility', [ROOF_R], 120, 22), def('Workbench', 'utility', BED, 110, 20, true), def('Fuel bladder', 'utility', [...BED, UNDER], 100, 16, true), def('Smoke launchers', 'utility', [ROOF_F, ...SIDES], 35, 14), def('Dashcams', 'utility', [CAB, ROOF_F], 10, 8, true),
  def('Turbo', 'engine', [LEFT, RIGHT], 40, 24), def('Big radiator', 'engine', [BUMPER, BED_FL, BED_FR], 60, 18, true), def('Hard clutch', 'engine', [UNDER], 20, 16), def('Off-road tyres', 'engine', [UNDER], 80, 20), def('Battery bank', 'engine', [...BED, UNDER], 150, 22), def('Solar panel', 'engine', [ROOF_F, ROOF_R], 30, 16),
  def('Spare engine parts', 'engine', [], 35, 12, true),
  // Its byte lies on the front left of the bed only, so it weighs and counts once.
  def('Thumper', 'weapon', [BED_FL], 260, 40, true, [BED_FR]), def('Arm socket', 'weapon', [BED_RR, BED_RL], 70, 20, true), def('Man-sling', 'utility', [TAIL], 190, 26, false, BED),
];
export const TIERS = 3;

/** One byte: which part, and its tier above it. */
export const packUp = (up: number, tier: number): number => (up ? (up & 63) | (Math.max(1, Math.min(TIERS, tier)) << 6) : 0);
export const upAt = (kit: ArrayLike<number>, mount: number): number => kit[mount] & 63;
export const tierAt = (kit: ArrayLike<number>, mount: number): number => (kit[mount] & 63 ? kit[mount] >> 6 : 0);
export const costOf = (up: number, tier: number): number => Math.round(UP[up].cost * (1 + 0.8 * (tier - 1)));
export const kgOf = (byte: number): number => (byte & 63 ? UP[byte & 63]?.kg ?? 0 : 0) * (1 + 0.4 * ((byte >> 6) - 1));
export const fits = (up: number, mount: number): boolean => !!UP[up]?.mounts.includes(mount);
/** Whether a part here takes that mount: its own, or one it reaches over. */
const takes = (up: number, at: number, m: number): boolean => at === m || !!UP[up]?.span?.includes(m);
/** The mount whose part takes this one (itself, or a wide part's own mount); -1 when free. */
export function heldBy(kit: ArrayLike<number>, m: number): number {
  if (kit[m] & 63) return m;
  for (let o = 0; o < MOUNTS; o++) if (kit[o] & 63 && takes(kit[o] & 63, o, m)) return o;
  return -1;
}
/** The mounts, as bits, whose parts must come off before this one goes on there: what lies under it, what reaches over it, a second arm socket. */
export function clashes(kit: ArrayLike<number>, up: number, at: number): number {
  let bits = 0;
  for (let m = 0; m < MOUNTS; m++) {
    const on = kit[m] & 63;
    if (on && (takes(up, at, m) || takes(on, m, at) || UP[up]?.span?.some((s) => takes(on, m, s)) || (up === on && up === Up.ARMSOCKET))) bits |= 1 << m;
  }
  return bits;
}
/** Whether a part may change places with whatever is there (garage). */
export function canMove(kit: ArrayLike<number>, from: number, to: number): boolean {
  const up = kit[from] & 63, back = kit[to] & 63;
  if (from === to || from >= MOUNTS || to >= MOUNTS || !up || !fits(up, to) || (back && !fits(back, from))) return false;
  const rest = Array.from(kit, (b, m) => (m === from || m === to ? 0 : b));
  if (clashes(rest, up, to)) return false;
  rest[to] = kit[from];
  return !back || !clashes(rest, back, from);
}
/** Kit bytes from outside: only parts that can be there, and no two in the same place (the first one stays). */
export function soundKit(bytes: ArrayLike<unknown>, sling = true): number[] {
  const kit = Array<number>(MOUNTS).fill(0);
  for (let m = 0; m < MOUNTS; m++) { const b = soundUp(bytes[m], m); if (b && (sling || (b & 63) !== Up.SLING) && !clashes(kit, b & 63, m)) kit[m] = b; }
  return kit;
}
/** A byte from outside (a save, the wire): kept only if such a part can be there. */
export const soundUp = (byte: unknown, mount: number): number => (typeof byte === 'number' && Number.isInteger(byte) && byte > 0 && byte < 256 && byte >> 6 >= 1 && fits(byte & 63, mount) ? byte : 0);

/** How strong a part is on this truck: the best tier of it anywhere, plus half for a second one. 0 without. */
export function power(kit: ArrayLike<number>, up: number): number {
  let best = 0, more = 0;
  for (let m = 0; m < MOUNTS; m++) if ((kit[m] & 63) === up) { const t = kit[m] >> 6; if (t > best) { more += best; best = t; } else more += t; }
  return best + more * 0.5;
}
export function weight(kit: ArrayLike<number>): number { let kg = 0; for (let m = 0; m < MOUNTS; m++) kg += kgOf(kit[m]); return kg; }

// ---------------------------------------------------------------- looks and habits

/** Show-off things: no power, only pride. One byte each. */
export const Look = { PAINT: 0, DECAL: 1, BODY: 2, HORN: 3, TOY: 4, TROPHY: 5 } as const;
export const LOOKS = 6;
/** How many of each there are, 0 being plain. */
export const LOOK_MOST: readonly number[] = [12, 8, 4, 6, 6, 4];
export const Body = { PICKUP: 0, VAN: 1, BUS: 2, ICE_CREAM: 3 } as const;

/** What the squad does to its truck leaves marks: seconds overclocked, megajoules of ramming, times somebody went down. Levels 0 to 3. */
export const Habit = { OVERCLOCK: 0, RAM: 1, DOWN: 2 } as const;
export const HABITS = 3;
const HABIT_AT: readonly (readonly number[])[] = [[60, 180, 420], [6, 18, 45], [4, 10, 20]];
export function habit(of: ArrayLike<number>, h: number): number { let l = 0; while (l < 3 && of[h] >= HABIT_AT[h][l]) l++; return l; }

// ---------------------------------------------------------------- what it does to the machine

/** Put weight, engine, cooling and tyres of all that is fitted into the machine's own numbers. */
export function tune(s: TruckState, kit: ArrayLike<number>, habits: ArrayLike<number>): void {
  const f = Math.fround, whistle = habit(habits, Habit.OVERCLOCK), bent = habit(habits, Habit.RAM);
  s[T.LOAD] = f(weight(kit));
  s[T.BOOST] = f(0.09 * power(kit, Up.TURBO) + 0.02 * whistle);
  // A turbo that is always pushed runs hot.
  s[T.COOL] = f(0.35 * power(kit, Up.RADIATOR) - 0.06 * power(kit, Up.TURBO) - 0.06 * whistle);
  s[T.PLATE] = f(0.3 * power(kit, Up.CLUTCH));
  s[T.TREAD] = f(0.3 * power(kit, Up.TYRES));
  s[T.BANK] = f(0.4 * power(kit, Up.BANK));
  s[T.SPARE] = f(0.35 * power(kit, Up.BLADDER));
  // The bent frame pulls to the left, a little.
  s[T.PULLS] = f(bent ? -0.006 - 0.005 * bent : 0);
  if (power(kit, Up.PLOUGH) <= 0) s[T.PLOUGH] = 0;
}

/** The three dials, 0 to 1. Heat: the engine, what it pulls, overclock. Hull: the shell, parts and clutch in one. */
export function dials(s: ArrayLike<number>, hull: number): { fuel: number; heat: number; hull: number } {
  const parts = Math.max(s[T.ENGINE], s[T.RADIATOR], s[T.SUMP], s[T.TANK]) * 0.35 + s[T.WEAR] * 0.15;
  return { fuel: s[T.FUEL], heat: Math.min(1, Math.max(0, (s[T.TEMP] - 60) / 65)), hull: Math.max(0, Math.min(1, hull * (1 - parts))) };
}
/** Weight on the wheels, all told. */
export const massOf = (s: ArrayLike<number>): number => TRUCK.mass + s[T.LOAD];

// ---------------------------------------------------------------- blueprints

/** The parts somebody has ever found, as bits. They widen what garages offer; they never put anything on a truck. */
export const COMMON = UP.reduce((m, d, i) => (d.common ? m | (1 << i) : m), 0) >>> 0;
export const knows = (bits: number, up: number): boolean => ((bits >>> up) & 1) === 1;
/** What a squad may build: the common parts, and whatever any of them has seen. */
export const pool = (seen: readonly number[]): number => seen.reduce((m, b) => m | b, COMMON) >>> 0;
/** The parts on offer at one stop: `n` different ones out of the pool, by the stop's own number, better tiers further on. */
export function offer(bits: number, hash: number, leg: number, n: number): number[] {
  const all: number[] = [], out: number[] = [];
  for (let u = 1; u < UPS; u++) if (knows(bits, u)) all.push(u);
  let h = hash >>> 0;
  while (all.length && out.length < n) {
    h = (Math.imul(h ^ (h >>> 15), 2246822519) + 0x9e3779b9) >>> 0;
    const up = all.splice(h % all.length, 1)[0], luck = ((h >>> 8) % 100) / 100;
    out.push(packUp(up, 1 + Number(luck < 0.12 + leg * 0.06) + Number(luck < leg * 0.03 - 0.06)));
  }
  return out;
}
/** What a new run gets at leg `leg`: scrap, and two common parts lying in the bed. The truck itself is always bare. */
export function starter(leg: number, seed: number): { scrap: number; parts: number[] } {
  if (leg <= 0) return { scrap: 0, parts: [] };
  return { scrap: Math.min(90, 12 * leg), parts: offer(COMMON, seed ^ 0x51a7e, 0, 2).map((b) => packUp(b & 63, 1)) };
}

/** Where each mount is, in the truck model's own metres (before TRUCK_SCALE): x to the right, y up from the ground, z forward. */
export const MOUNT_AT: readonly (readonly [number, number, number])[] = [
  [0, 0.72, 2.5], [0, 1.8, 0.1], [0, 1.8, -0.6], [0, 1.4, 0.2], [-0.45, 0.76, -1.25], [0.45, 0.76, -1.25], [-0.45, 0.76, -2.15], [0.45, 0.76, -2.15], [-0.94, 0.8, 0], [0.94, 0.8, 0], [0, 0.85, -2.64], [0, 0.42, -0.2],
];
