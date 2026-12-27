// The pickup as a machine: one rigid body on four sprung wheels, an engine, a clutch and five gears. Stepped SUB times a tick (240 a second)
// inside the 60 Hz tick. Server and the driver's own prediction run exactly this; the whole state is one array of 32-bit floats.
import { Collider, MOVER, box, newTrace, type Mat } from './collide.ts';
import type { Cmd } from './contracts.ts';
import { FAULT_ROUGH, FAULT_SECS, Fault } from './fault-kinds.ts';
import { clamp } from './math.ts';
import { DT, MOVE } from './tuning.ts';

const names = [
  // Middle of mass, turn, speeds (all in the frame's axes).
  'X', 'Y', 'Z', 'QX', 'QY', 'QZ', 'QW', 'VX', 'VY', 'VZ', 'WX', 'WY', 'WZ',
  // Controls as the machine has them: wheel angle, pedal, gear (see Gear), seconds left of a shift, how far the clutch bites.
  'STEER', 'GAS', 'GEAR', 'SHIFT', 'CLUTCH',
  // Engine: radians a second, 1 when stalled, seconds of cranking so far, degrees, and what is left (0 to 1).
  'REV', 'STALL', 'CRANK', 'TEMP', 'OIL', 'FUEL', 'WEAR',
  // Damage, 0 whole to 1 ruined.
  'ENGINE', 'RADIATOR', 'SUMP', 'TANK',
  // Hands on the back (Slice 9); 1 when wrecked; overclock charge 0..1 (Slice 10).
  'CLING', 'DEAD', 'OC',
  // What is bolted on (Slice 12, see upgrades.ts): kilograms, more pull, cooling, clutch, tread, overclock store, how the frame pulls, and more fuel.
  'LOAD', 'BOOST', 'COOL', 'PLATE', 'TREAD', 'BANK', 'PULLS', 'SPARE',
  // Seconds of the overclock's burst already used; how much more a raider's engine revs and pulls than ours (Slice 16).
  'BURST', 'TUNE',
  // The battery under the bonnet (1 full): flat, it pulls less and will not overclock.
  'CHARGE',
  // How far it is let go into a drift (0 to 1). What is going wrong (fault-kinds.ts), the seconds until it does, and the seconds it has left.
  'DRIFT', 'FAULT', 'WARN', 'LEFT',
  // Slice 17: missing body-part bitmask (`PartBit`), bonnet state (0 closed, 1 popped, 2 propped for repair), headlight health (0..1),
  // ram plough blade height (0 mid, 1 low, 2 high), searchlight on + aim, shock cage cooldown, cab flares, and live noise (0..100).
  'LOST', 'BONNET', 'LAMP_L', 'LAMP_R', 'PLOUGH', 'SEARCH', 'SYAW', 'SPITCH', 'SHOCK_CD', 'FLARES', 'NOISE',
  // Slice 18: what hangs on the line at the tow ring pulls with, newtons along the frame's x and z. Only the server changes it, and only slowly (rope.ts), so the driver's machine can count on it.
  'TOWX', 'TOWZ',
  // Slice 18, the Thumper: shells in the rack, how far the loader is (0 nothing, 1 shell in hand, 2 rammed), and the shot on its way: seconds
  // until it goes off, and the blow it gives the truck then, N s to the right and forward.
  'SHELLS', 'BREECH', 'KICK', 'KICKX', 'KICKZ',
  // Slice 19: 1 while a Tailgater hangs on the tailgate and drags.
  'TAIL',
] as const;

/** Body parts that can fall off as physical loose parts and be bolted back on (bitmask stored in `T.LOST`). */
export const PartBit = {
  BUMPER: 1,
  MIRROR_L: 2,
  MIRROR_R: 4,
  DOOR_L: 8,
  DOOR_R: 16,
  EXHAUST: 32,
  HUBCAP: 64,
  TAILGATE: 128,
} as const;
export const PART_BITS = [1, 2, 4, 8, 16, 32, 64, 128] as const;
const WHEEL = [
  // How far up the spring is pressed and how fast, spin, how far the tyre is wrung lengthways and sideways.
  'S', 'SV', 'SPIN', 'U', 'W',
  // Flat (0 to 1), bent (radians), broken spring (0 to 1).
  'FLAT', 'BENT', 'SPRUNG',
] as const;
type Name = (typeof names)[number];
/** Places in the array. */
export const T = Object.fromEntries(names.map((n, i) => [n, i])) as Record<Name, number>;
export const W0 = names.length, WN = WHEEL.length;
export const TW = Object.fromEntries(WHEEL.map((n, i) => [n, i])) as Record<(typeof WHEEL)[number], number>;
export const TRUCK_SIZE = W0 + WN * 4;
export type TruckState = Float32Array;

/** The gears as the command carries them. BACK is reverse with the brake pedal as throttle, for whoever just holds S. */
export const Gear = { R: 0, N: 1, FIRST: 2, TOP: 6, BACK: 7 } as const;
export const gearName = (g: number): string => (g === Gear.N ? 'N' : g === Gear.R || g === Gear.BACK ? 'R' : String(g - 1));

/** Heavy-duty scale over the compact pickup proportions, so six robots fit comfortably in one truck. */
export const TRUCK_SCALE = 1.18;
const S = TRUCK_SCALE;
/** Everything that makes it drive as it does. Metres, kilograms, newtons, seconds, radians. */
export const TRUCK = {
  mass: 2650, inertia: [5800, 6400, 1750], /** Height of the middle of mass over the ground, standing. */ stand: 0.66 * S,
  /** Half the track; axles before and behind the middle of mass. */
  track: 0.78 * S, front: 1.5 * S, rear: -1.6 * S, radius: 0.38 * S, flatRadius: 0.3 * S,
  /** Springs: rate front and rear, travel from hanging to the stop, damping pressed and let go, bar against leaning, last-inch stop. */
  spring: [48000, 49000], travel: 0.27 * S, bump: 3300, rebound: 6300, bar: [23000, 13000], stop: 350000, stopAt: 0.05 * S,
  /** Tyre and wheel: weight that bounces, stiffness and damping of the rubber, spin inertia. */
  unsprung: 50, tyre: 290000, tyreDamp: 1450, spin: 2.3,
  /** Slip at which grip peaks, lengthways and sideways; metres a tyre rolls before it has settled; grip left when sliding. */
  slipX: 0.1, slipY: 0.13, settle: 0.32, slide: 0.76, grip: 1.02,
  /** Engine: turning mass, idle, light, limit (revolutions a minute), where it dies and where it breaks. */
  flywheel: 0.42, idle: 780, light: 4500, limit: 5200, dies: 430, breaks: 6400,
  /** R, N, 1 to 5, axle included: an overloaded pickup that runs out of revs at just under 100 km/h in 5th. */
  ratio: [-33 * S, 0, 23 * S, 15.4 * S, 11.4 * S, 9.05 * S, 7.55 * S], shift: 0.34, clutch: 480,
  /** Share of the push on the front axle; how hard an axle ties its two wheels together. */
  front4: 0.35, tie: 145,
  brake: [5800, 3900], hand: 6400, /** Steering: most, and sideways pull it allows at speed (m/s²). */ lock: 0.66, pull: 8.6,
  /** Air (½ρCdA) and rolling. */
  air: 0.54, roll: 0.012,
  /** A tank is about 11 km of hard driving: stations stand 6 to 8 km apart (network.ts). */
  tank: 1,
} as const;
/** Newton metres by revolutions a minute: a tired engine with little to spare. */
const TORQUE = [[0, 0], [500, 60], [900, 205], [1200, 260], [1800, 297], [2800, 312], [3800, 290], [4600, 250], [5200, 210], [5700, 0]] as const;
/** Seconds the overclock lets it rev past its limit, how far, and how much sooner than that the time comes back. */
export const BURST = { secs: 6, over: 1.2, pull: 1.28, back: 1 / 3 } as const;
/** An empty tank does not end a run: on the last fumes it crawls on to the next pumps. */
/** However much is wrong with it at once, an engine that runs revs and pulls this much: enough for any hill of the road, slowly. */
export const LIMP = { limit: 0.42, pull: 0.5 } as const;
/** What a Tailgater does to it: newtons against the way it goes, in full from `full` m/s on (so that any engine can still crawl away), and kilograms. */
export const TAILED = { force: 8600, full: 8, mass: 200 } as const;
export const FUMES = { limit: 0.56, pull: 0.5 } as const;
/**
 * The handbrake with the wheel turned, above `from` m/s, lets the tail go; the throttle keeps it out and the wheel sets how far (`angle`, radians).
 * Loose, the rear holds `grip` less, the push goes to the back, and `carry` (m/s²) makes up for part of what sliding sideways costs, up to `top`.
 */
export const DRIFT = { from: 7, angle: 0.6, grip: 0.3, carry: 3.6, top: 25, hold: 52000, calm: 21000, charge: 0.05 } as const;
/** Seconds a charge lasts with the engine running. */
export const CHARGE_S = 12 * 60;
/** Where the engine runs out of revs now: a hurt one sooner, a raider's later, an overclocked one later still. */
export const limitOf = (s: ArrayLike<number>, burst = false): number => TRUCK.limit * Math.max(LIMP.limit, (1 - 0.6 * s[T.ENGINE]) * (s[T.FUEL] > 0 ? 1 : FUMES.limit)) * (1 + s[T.TUNE]) * (burst ? BURST.over : 1);
function torque(rpm: number): number {
  for (let i = 1; i < TORQUE.length; i++) if (rpm <= TORQUE[i][0]) { const a = TORQUE[i - 1], b = TORQUE[i]; return a[1] + ((b[1] - a[1]) * (rpm - a[0])) / (b[0] - a[0]); }
  return 0;
}
/** Grip, and how much the ground drags at a wheel. */
const GROUND: Record<Mat, readonly [number, number]> = { concrete: [1, 1], plaster: [0.95, 1], wood: [0.8, 1], metal: [0.75, 1], canvas: [0.7, 1], rubble: [0.74, 1.8], sand: [0.64, 3.6], mud: [0.5, 5], dark: [1, 1] };

/** What a driver wants this tick. */
export interface Drive { gas: number; brake: number; steer: number; gear: number; hand: number; oc?: number }
/** The command of whoever holds the wheel. Without a word about gears it stays in the one it is in. */
export function driveOf(c: Cmd, s: TruckState, d: Drive): Drive {
  d.gas = Math.max(0, c.mz); d.brake = Math.max(0, -c.mz); d.steer = c.mx;
  d.gear = c.drive & 16 ? c.drive & 7 : s[T.GEAR]; d.hand = c.drive & 8 ? 1 : 0; d.oc = c.drive & 32 ? 1 : 0;
  return d;
}
export const newDrive = (): Drive => ({ gas: 0, brake: 0, steer: 0, gear: Gear.N, hand: 0, oc: 0 });
export interface TruckEnv {
  col: Collider;
  /** 1 dry, less in the rain. */
  wet: number;
  /** The body hit something: where on it and from which way (its own axes), and how hard (joules). */
  /** What a box of `movers` belongs to, if it can be shoved: thrown back with the same force. */
  other?(brush: number): TruckState | null;
  crash(s: TruckState, x: number, y: number, z: number, nx: number, ny: number, nz: number, energy: number): void;
}
const RPM = 60 / (2 * Math.PI), SUB = 4, H = DT / SUB;
export const rpmOf = (s: TruckState): number => s[T.REV] * RPM;

/** A burnt-out truck: in the way, to push, ram or drag, and nothing else. (4 to 7 are the raiders'.) */
export const HULK = 9;
export function newTruck(x = 0, y = 0, z = 0, yaw = 0): TruckState {
  const s = new Float32Array(TRUCK_SIZE);
  s[T.X] = x; s[T.Y] = y + TRUCK.stand; s[T.Z] = z; s[T.QY] = Math.sin(yaw / 2); s[T.QW] = Math.cos(yaw / 2);
  s[T.GEAR] = Gear.N; s[T.REV] = TRUCK.idle / RPM; s[T.TEMP] = 70; s[T.OIL] = 1; s[T.FUEL] = 1; s[T.CLUTCH] = 1; s[T.CHARGE] = 1;
  s[T.LAMP_L] = 1; s[T.LAMP_R] = 1; s[T.FLARES] = 4; s[T.SHELLS] = 4;
  for (let i = 0; i < 4; i++) s[W0 + i * WN] = 0.13 * S;
  return s;
}
/** Metres a second over the ground, whichever way. */
export const truckSpeed = (s: ArrayLike<number>): number => Math.hypot(s[T.VX], s[T.VZ]);
/** The body's own axes in the frame: right, up, ahead. */
export const newAxes = (): Float64Array => new Float64Array(9);
export function axesOf(s: ArrayLike<number>, o: Float64Array): Float64Array {
  const x = s[T.QX], y = s[T.QY], z = s[T.QZ], w = s[T.QW];
  o[0] = 1 - 2 * (y * y + z * z); o[1] = 2 * (x * y + w * z); o[2] = 2 * (x * z - w * y);
  o[3] = 2 * (x * y - w * z); o[4] = 1 - 2 * (x * x + z * z); o[5] = 2 * (y * z + w * x);
  o[6] = 2 * (x * z + w * y); o[7] = 2 * (y * z - w * x); o[8] = 1 - 2 * (x * x + y * y);
  return o;
}
/** Metres a second straight ahead. */
export const speedOf = (s: TruckState): number => { axesOf(s, A); return s[T.VX] * A[6] + s[T.VY] * A[7] + s[T.VZ] * A[8]; };
export const wheelX = (i: number): number => (i & 1 ? TRUCK.track : -TRUCK.track);
export const wheelZ = (i: number): number => (i < 2 ? TRUCK.front : TRUCK.rear);
/** Height of a hub over the middle of mass with the spring hanging free. */
export const HANG = TRUCK.radius - TRUCK.stand - 0.13 * S;

/** Where the shell is touched: round feelers side by side, without a gap a pole would fit through. Place in its own axes from the middle of mass, and size. */
const HULL: readonly (readonly [number, number, number, number])[] = (() => {
  const l: [number, number, number, number][] = [], y = (h: number): number => h * S - TRUCK.stand;
  for (const x of [-0.66, -0.22, 0.22, 0.66]) l.push([x * S, y(0.7), 2.1 * S, 0.23 * S], [x * S, y(0.75), -2.58 * S, 0.23 * S]);
  // Two rows along each flank, so that it can lie on its side.
  for (const x of [-0.7, 0.7]) { for (let k = 0; k < 9; k++) l.push([x * S, y(k > 1 && k < 6 ? 0.52 : 0.64), (1.65 - k * 0.47) * S, 0.23 * S]); for (const z of [1.6, 0.4, -0.8, -2.3]) l.push([(x + Math.sign(x) * 0.02) * S, y(1.0), z * S, 0.2 * S]); }
  for (const x of [-0.55, 0.55]) for (const z of [0.3, -0.35, -0.9]) l.push([x * S, y(1.66), z * S, 0.12 * S]);
  for (const z of [0.9, -0.6]) l.push([0, y(0.4), z * S, 0.1 * S]);
  return l;
})();

/** The tow ring under the tailgate, in the truck's own axes from the middle of mass: every line holds the truck here. `over`: pulled aside the cable rides up on the tailgate, so it leans the truck from there. */
export const RING = { x: 0, y: 0.5 * S - TRUCK.stand, z: -2.72 * S, over: 0.8 } as const;
const A = newAxes(), B = newAxes(), tr = newTrace();
/** Per wheel: ground there or not, a point of it, its normal, grip and drag. */
const HIT = new Uint8Array(4), GP = new Float64Array(12), GN = new Float64Array(12), GRIP = new Float64Array(4), DRAG = new Float64Array(4);
const FSX = new Float64Array(4), drive = new Float64Array(4);
const OLD = new Float64Array(HULL.length * 3);

export function stepTruck(s: TruckState, d: Drive, env: TruckEnv): void {
  const K = TRUCK, { col } = env, dead = s[T.DEAD] > 0;
  axesOf(s, A);
  const ahead = s[T.VX] * A[6] + s[T.VY] * A[7] + s[T.VZ] * A[8], fast = Math.abs(ahead);

  // ---- pedals, gears, wheel
  const back = s[T.GEAR] === Gear.BACK, brake = back ? d.gas : d.brake, wrong = s[T.FAULT];
  let gas = dead ? 0 : back ? d.brake : d.gas;
  // Trouble: first it announces itself, then it is there, then it passes.
  if (wrong && s[T.WARN] > 0) {
    s[T.WARN] = Math.max(0, s[T.WARN] - DT);
    if (s[T.WARN] === 0) { s[T.LEFT] = FAULT_SECS[wrong]; if (wrong === Fault.STALL) { s[T.STALL] = 1; s[T.CRANK] = 0; } }
  } else if (wrong) { s[T.LEFT] = Math.max(0, s[T.LEFT] - DT * (wrong === Fault.THROTTLE && brake > 0.1 ? 5 : 1)); if (s[T.LEFT] === 0) s[T.FAULT] = 0; }
  const live = s[T.WARN] > 0 ? 0 : s[T.FAULT], cut = wrong > 0 && (s[T.WARN] > 0 ? FAULT_ROUGH[wrong] > 0 && s[T.WARN] % 1.4 < 0.14 : live === Fault.BACKFIRE && s[T.LEFT] % 1.6 < 0.4);
  // Sync bonnet state: Fault.BONNET pops it open (1) unless propped up for repair (2); moving closes a propped bonnet.
  if (live === Fault.BONNET) { if (s[T.BONNET] !== 2) s[T.BONNET] = 1; }
  else if (s[T.BONNET] === 1) s[T.BONNET] = 0;
  if (s[T.BONNET] === 2 && fast > 1.5) s[T.BONNET] = 0;
  if (s[T.SHOCK_CD] > 0) s[T.SHOCK_CD] = Math.max(0, s[T.SHOCK_CD] - DT);
  // The Thumper goes off on the tick that was stamped: the blow comes at the same moment here and on the driver's own machine.
  if (s[T.KICK] > 0 && --s[T.KICK] === 0) recoil(s);
  // The pedal sticks: a foot on the brake frees it sooner.
  if (live === Fault.THROTTLE && !dead && brake <= 0.1 && s[T.GEAR] >= Gear.FIRST && s[T.GEAR] <= Gear.TOP) gas = Math.max(gas, 0.8);
  s[T.GAS] += clamp(gas - s[T.GAS], -9 * DT, 6 * DT);
  if (d.gear !== s[T.GEAR] && live !== Fault.GEARBOX) {
    // Between the gears the clutch is open; reverse only bites when nearly standing.
    if (!((d.gear === Gear.R || d.gear === Gear.BACK) && ahead > 2) && !(d.gear >= Gear.FIRST && d.gear <= Gear.TOP && ahead < -3)) { s[T.GEAR] = d.gear; s[T.SHIFT] = K.shift; s[T.CLUTCH] = 0; }
  }
  s[T.SHIFT] = Math.max(0, s[T.SHIFT] - DT);
  const g = s[T.GEAR] === Gear.BACK ? Gear.R : s[T.GEAR], ratio = K.ratio[g];
  // At speed the wheel gives no more than the tyres can use, and turns into a slide by itself, a little.
  const side = s[T.VX] * A[0] + s[T.VY] * A[1] + s[T.VZ] * A[2], most = Math.min(K.lock, Math.atan(((K.front - K.rear) * K.pull) / Math.max(1, ahead * ahead)) + 0.045);
  const askew = Math.hypot(side, ahead) > 4 ? Math.abs(Math.atan2(side, ahead)) : 0;
  const slip = ahead > 4 ? Math.atan2(side, ahead) : 0;
  // ---- drift: begun by the handbrake, held by the throttle, over when either the speed, the foot or the angle goes
  let loose = s[T.DRIFT];
  if (d.hand && Math.abs(d.steer) > 0.3 && ahead > DRIFT.from) loose = Math.min(1, loose + 5 * DT);
  else if (loose > 0) loose = Math.max(0, loose - (ahead < DRIFT.from * 0.7 || brake > 0.1 ? 4 : gas > 0.3 && askew > 0.14 ? 0 : 1.6) * DT);
  s[T.DRIFT] = loose;
  if (loose > 0.5 && askew > 0.25 && !d.hand && !dead) s[T.OC] = Math.min(1, s[T.OC] + DRIFT.charge * DT);
  // Loose wheel nuts: the faster, the worse.
  const shimmy = live === Fault.WOBBLE ? Math.sin(s[T.LEFT] * 27) * 0.07 * clamp((fast - 5) / 14, 0, 1) : 0;
  const want = clamp(d.steer * most + slip * (0.48 + 0.35 * loose) + shimmy + s[T.PULLS] * Math.min(1, fast / 8), -K.lock, K.lock), quick = (Math.abs(want) < Math.abs(s[T.STEER]) ? 2.8 : 1.55) / (1 + fast * 0.024);
  s[T.STEER] += clamp(want - s[T.STEER], -quick * DT, quick * DT);

  // ---- engine: starting, clutch
  const rpm = rpmOf(s), health = 1 - s[T.ENGINE];
  if (s[T.STALL]) {
    // Hold the pedal and it turns over; a hurt engine takes longer.
    if (gas > 0.3 && !dead && s[T.ENGINE] < 1) s[T.CRANK] += DT; else s[T.CRANK] = 0;
    s[T.REV] = s[T.CRANK] > 0 ? (190 + 40 * Math.sin(s[T.CRANK] * 22)) / RPM : s[T.REV] * 0.9;
    if (s[T.CRANK] > 0.8 + 2.6 * s[T.ENGINE]) { s[T.STALL] = 0; s[T.CRANK] = 0; s[T.REV] = 1100 / RPM; s[T.CLUTCH] = 0; }
  }
  const turning = (s[W0 + TW.SPIN] + s[W0 + WN + TW.SPIN]) * 0.5 * K.front4 + (s[W0 + 2 * WN + TW.SPIN] + s[W0 + 3 * WN + TW.SPIN]) * 0.5 * (1 - K.front4), geared = turning * ratio * RPM;
  let bite = 0;
  if (ratio && !s[T.STALL] && s[T.SHIFT] === 0) {
    // Low gears are let in gently; a high gear with the foot down is let in whatever the engine says to that.
    const low = g <= Gear.FIRST + 1;
    if (gas < 0.05) bite = geared > 850 ? 1 : 0; else if (low) bite = clamp((rpm - 850) / 800, geared > 1100 ? 1 : 0.12, 1); else bite = 1;
  }
  s[T.CLUTCH] += clamp(bite - s[T.CLUTCH], -12 * DT, 4.5 * DT);

  // ---- the ground under each wheel: one ray a tick, its plane serves all four steps
  for (let i = 0; i < 4; i++) {
    const o = i * 3, lx = wheelX(i), lz = wheelZ(i), top = HANG + K.travel + 0.3, reach = K.travel + 0.3 + K.radius + 0.12;
    const px = s[T.X] + A[0] * lx + A[3] * top + A[6] * lz, py = s[T.Y] + A[1] * lx + A[4] * top + A[7] * lz, pz = s[T.Z] + A[2] * lx + A[5] * top + A[8] * lz;
    col.sweep(px, py, pz, -A[3] * reach, -A[4] * reach, -A[5] * reach, 0, 0, tr);
    HIT[i] = tr.brush >= 0 && tr.nx * A[3] + tr.ny * A[4] + tr.nz * A[5] > 0.35 ? 1 : 0;
    if (!HIT[i]) continue;
    GP[o] = px - A[3] * reach * tr.t; GP[o + 1] = py - A[4] * reach * tr.t; GP[o + 2] = pz - A[5] * reach * tr.t;
    GN[o] = tr.nx; GN[o + 1] = tr.ny; GN[o + 2] = tr.nz;
    const m = GROUND[col.mat(tr.brush, GP[o], GP[o + 2])];
    // A coarse tread takes back part of what soft ground takes away.
    const bites = Math.min(0.7, s[T.TREAD]);
    GRIP[i] = (m[0] > 0.9 ? env.wet : 1) * (m[0] + (1 - m[0]) * bites); DRAG[i] = m[1] - (m[1] - 1) * bites * 0.7;
  }
  for (let i = 0; i < HULL.length; i++) at(s, A, HULL[i], OLD, i * 3);

  const mass = K.mass + s[T.LOAD] + 75 * s[T.CLING] + TAILED.mass * s[T.TAIL], soft = (1 + s[T.CLING] * 0.12);
  const ocOn = Boolean(d.oc) && s[T.OC] > 0 && !dead && !s[T.STALL] && s[T.FUEL] > 0 && s[T.CHARGE] > 0 && live !== Fault.ELECTRICS;
  if (ocOn) s[T.OC] = Math.max(0, s[T.OC] - (0.14 / (1 + s[T.BANK])) * DT);
  // The charge is what it pulls with; past the limit it revs only for a burst, whatever is left in the bank.
  const burst = ocOn && s[T.BURST] < BURST.secs, limit = limitOf(s, burst), wild = (ocOn ? BURST.over : 1) * (1 + s[T.TUNE]), pull = (ocOn ? BURST.pull : 1) * (1 + s[T.TUNE]) * (1 + s[T.BOOST]) * Math.max(LIMP.pull, (0.35 + 0.65 * health) * (s[T.FUEL] > 0 ? 1 : FUMES.pull) * (s[T.CHARGE] > 0 ? 1 : 0.82));
  s[T.BURST] = ocOn ? Math.min(BURST.secs, s[T.BURST] + DT) : Math.max(0, s[T.BURST] - BURST.back * DT);
  const frontShare = K.front4 * (1 - 0.8 * loose), standing = HIT[2] + HIT[3];
  for (let n = 0; n < SUB; n++) {
    axesOf(s, A);
    let fx = 0, fy = MOVE.gravity * GRAVITY * mass, fz = 0, tx = 0, ty = 0, tz = 0;
    // ---- engine and clutch
    const w = s[T.REV], shaft = ((s[W0 + TW.SPIN] + s[W0 + WN + TW.SPIN]) * 0.5 * K.front4 + (s[W0 + 2 * WN + TW.SPIN] + s[W0 + 3 * WN + TW.SPIN]) * 0.5 * (1 - K.front4)) * ratio;
    let push = 0;
    if (!s[T.STALL]) {
      const r = w * RPM, run = !dead && s[T.ENGINE] < 1;
      const feed = run ? Math.max(s[T.SHIFT] > 0 || cut ? 0 : s[T.GAS], clamp((K.idle - r) / 260, 0, 0.55)) : 0;
      push = (r > limit ? 0 : torque(Math.min(r / wild, K.limit)) * pull * feed) - (19 + 0.018 * r) * (run ? 1 : 2.5);
    }
    let through = 0;
    if (ratio && s[T.CLUTCH] > 0) {
      const hold = K.clutch * (1 + s[T.PLATE]) * s[T.CLUTCH] * (1 - 0.82 * s[T.WEAR]), heavy = (K.spin * 4) / (ratio * ratio);
      // As much as would bring both sides to one speed within this step, if the plates can hold it.
      through = clamp((w - shaft) / (H * (1 / K.flywheel + 1 / Math.max(0.004, heavy))), -hold, hold);
      s[T.WEAR] = Math.min(1, s[T.WEAR] + Math.abs(through * (w - shaft)) * H * WEARS / (1 + s[T.PLATE]));
    }
    if (!s[T.STALL]) {
      s[T.REV] = Math.max(0, w + ((push - through) / K.flywheel) * H);
      if (s[T.REV] * RPM < K.dies) { s[T.STALL] = 1; s[T.CRANK] = 0; }
    }
    const turn = through * ratio;
    drive[0] = drive[1] = turn * frontShare * 0.5; drive[2] = drive[3] = turn * (1 - frontShare) * 0.5;
    for (const a of [0, 2]) { const l = W0 + a * WN + TW.SPIN, k = clamp((s[l] - s[l + WN]) * K.tie, -500, 500); drive[a] -= k; drive[a + 1] += k; }

    // ---- springs
    for (let i = 0; i < 4; i++) {
      const o = W0 + i * WN, j = W0 + (i ^ 1) * WN, ax = i >> 1, p = s[o], v = s[o + TW.SV], k = K.spring[ax] * (1 - 0.6 * s[o + TW.SPRUNG]);
      let f = k * p + (v > 0 ? K.bump : K.rebound) * v + K.bar[ax] * (p - s[j]);
      const deep = p - (K.travel - K.stopAt);
      if (deep > 0) f += K.stop * deep * (1 + deep / K.stopAt);
      FSX[i] = Math.max(0, f);
    }
    // ---- wheels
    for (let i = 0; i < 4; i++) {
      const o = W0 + i * WN, c = i * 3, lx = wheelX(i), lz = wheelZ(i), ly = HANG + s[o];
      let rx = A[0] * lx + A[3] * ly + A[6] * lz, ry = A[1] * lx + A[4] * ly + A[7] * lz, rz = A[2] * lx + A[5] * ly + A[8] * lz;
      const R = K.radius - (K.radius - K.flatRadius) * s[o + TW.FLAT], nx = GN[c], ny = GN[c + 1], nz = GN[c + 2];
      let load = 0, lift = 0, fl = 0;
      if (HIT[i]) {
        const gap = (s[T.X] + rx - GP[c]) * nx + (s[T.Y] + ry - GP[c + 1]) * ny + (s[T.Z] + rz - GP[c + 2]) * nz, press = R - gap;
        lift = nx * A[3] + ny * A[4] + nz * A[5];
        if (press > 0) {
          const vx = s[T.VX] + s[T.WY] * rz - s[T.WZ] * ry, vy = s[T.VY] + s[T.WZ] * rx - s[T.WX] * rz, vz = s[T.VZ] + s[T.WX] * ry - s[T.WY] * rx;
          const close = -(vx * nx + vy * ny + vz * nz) - s[o + TW.SV] * lift;
          load = clamp(K.tyre * (1 - 0.55 * s[o + TW.FLAT]) * Math.min(press, 0.13) + K.tyreDamp * close, 0, 58000);
        }
      }
      // The wheel hangs between the spring and the ground.
      let sv = s[o + TW.SV] + ((load * lift - FSX[i]) / K.unsprung) * H, p = s[o] + sv * H, up = FSX[i];
      if (p < 0) { p = 0; if (sv < 0) sv = 0; }
      if (p > K.travel) { p = K.travel; if (sv > 0) sv = 0; up = Math.max(up, load * lift); }
      s[o] = p; s[o + TW.SV] = sv;
      const spinAt = o + TW.SPIN;
      if (load > 0) {
        // Down to the patch that touches, a little higher for what pushes sideways: it leans less than it should.
        const cx = rx - nx * R, cy = ry - ny * R, cz = rz - nz * R;
        const vx = s[T.VX] + s[T.WY] * cz - s[T.WZ] * cy, vy = s[T.VY] + s[T.WZ] * cx - s[T.WX] * cz, vz = s[T.VZ] + s[T.WX] * cy - s[T.WY] * cx;
        const a = (i < 2 ? s[T.STEER] : 0) + s[o + TW.BENT], sa = Math.sin(a), ca = Math.cos(a);
        let hx = A[6] * ca + A[0] * sa, hy = A[7] * ca + A[1] * sa, hz = A[8] * ca + A[2] * sa;
        const into = hx * nx + hy * ny + hz * nz; hx -= nx * into; hy -= ny * into; hz -= nz * into;
        const l = 1 / Math.sqrt(hx * hx + hy * hy + hz * hz); hx *= l; hy *= l; hz *= l;
        const sx = ny * hz - nz * hy, sy = nz * hx - nx * hz, sz = nx * hy - ny * hx;
        const roll = vx * hx + vy * hy + vz * hz, drift = vx * sx + vy * sy + vz * sz, rub = s[spinAt] * R - roll;
        // The tread is wrung by what slips and lets go as it rolls on: at a standstill it simply holds.
        const pace = Math.min(200, Math.max(Math.abs(roll), Math.abs(s[spinAt] * R)) / K.settle);
        let u = (s[o + TW.U] + rub * H) / (1 + pace * H), q = (s[o + TW.W] + drift * H) / (1 + pace * H);
        const mu = K.grip * GRIP[i] * (i > 1 ? 1 - DRIFT.grip * loose : 1) * (1 - 0.42 * s[o + TW.FLAT]) * (1.12 - 0.12 * Math.min(2, load / 6500));
        let e = Math.hypot(u / (K.settle * K.slipX), q / (K.settle * K.slipY));
        if (e > 5) { u *= 5 / e; q *= 5 / e; e = 5; }
        s[o + TW.U] = u; s[o + TW.W] = q;
        const curve = (2 * e) / (1 + e * e), hold = mu * load * (e <= 1 ? curve : K.slide + (1 - K.slide) * curve), slow = clamp(1 - Math.abs(roll) / 2, 0, 1) * 4200;
        fl = e > 1e-6 ? (hold * (u / (K.settle * K.slipX))) / e : 0;
        let fs = (e > 1e-6 ? (-hold * (q / (K.settle * K.slipY))) / e : 0) - drift * slow;
        fl += rub * slow * 0.4;
        const all = Math.hypot(fl, fs), cap = mu * load;
        if (all > cap) { fl *= cap / all; fs *= cap / all; }
        // Weight and pushes on the shell: the spring at its mount, the rest where the tyre stands.
        const wx = hx * fl + sx * fs, wy = hy * fl + sy * fs, wz = hz * fl + sz * fs, my = cy * 0.72, mxx = cx, mzz = cz;
        const ox = (nx - A[3] * lift) * load, oy = (ny - A[4] * lift) * load, oz = (nz - A[5] * lift) * load;
        fx += wx + ox; fy += wy + oy; fz += wz + oz;
        tx += my * (wz + oz) - mzz * (wy + oy); ty += mzz * (wx + ox) - mxx * (wz + oz); tz += mxx * (wy + oy) - my * (wx + ox);
      } else { s[o + TW.U] = s[o + TW.W] = 0; }
      fx += A[3] * up; fy += A[4] * up; fz += A[5] * up;
      rx = A[0] * lx + A[6] * lz; ry = A[1] * lx + A[7] * lz; rz = A[2] * lx + A[8] * lz;
      tx += (ry * A[5] - rz * A[4]) * up; ty += (rz * A[3] - rx * A[5]) * up; tz += (rx * A[4] - ry * A[3]) * up;
      // ---- spin: driven, braked, dragged
      let spin = s[spinAt] + ((drive[i] - fl * R) / K.spin) * H;
      const stop = ((brake * K.brake[i >> 1] + (i > 1 ? d.hand * K.hand : 0) + load * K.roll * DRAG[i] * R * (1 + 3 * s[o + TW.FLAT])) / K.spin) * H;
      spin = spin > stop ? spin - stop : spin < -stop ? spin + stop : 0;
      s[spinAt] = spin;
    }
    // ---- air, and a hand that keeps it off its side on level ground
    const v = Math.hypot(s[T.VX], s[T.VY], s[T.VZ]), drag = K.air * v * soft + 14 * s[T.CLING] + (s[T.TAIL] * TAILED.force) / Math.max(TAILED.full, v);
    fx -= s[T.VX] * drag; fy -= s[T.VY] * drag; fz -= s[T.VZ] * drag;
    const bank = A[1], rate = s[T.WX] * A[6] + s[T.WY] * A[7] + s[T.WZ] * A[8];
    if (A[4] > 0.3) { const hold = -(bank * Math.max(0, Math.abs(bank) - 0.12) * 88000) - rate * (950 + v * 28); tx += A[6] * hold; ty += A[7] * hold; tz += A[8] * hold; }

    // Past about 35 degrees of slide it is held back from spinning right round.
    if (loose > 0 && standing && A[4] > 0.7) {
      // The driver's hands do the rest: the tail goes as far out as the wheel asks and no further.
      const flat = Math.hypot(s[T.VX], s[T.VZ]), off = Math.atan2(s[T.VX] * A[0] + s[T.VZ] * A[2], s[T.VX] * A[6] + s[T.VZ] * A[8]);
      const yaw = s[T.WX] * A[3] + s[T.WY] * A[4] + s[T.WZ] * A[5], aim = d.steer * DRIFT.angle - (d.steer === 0 ? off * 0.4 : 0), hold = loose * (clamp(off + aim, -0.7, 0.7) * DRIFT.hold - (yaw - d.steer * 0.35) * DRIFT.calm);
      tx += A[3] * hold; ty += A[4] * hold; tz += A[5] * hold;
      if (!d.hand && flat > 1 && flat < DRIFT.top) { const push = (loose * s[T.GAS] * Math.min(1, Math.abs(off) * 2.2) * DRIFT.carry * mass * Math.min(1, (DRIFT.top - flat) / 6) * (s[T.STALL] ? 0 : 1)) / flat; fx += s[T.VX] * push; fz += s[T.VZ] * push; }
    }
    const wide = Math.max(0, askew - 0.6 - 0.25 * loose) * (1 - d.hand * 0.5);
    if (wide > 0) { const hold = -(s[T.WX] * A[3] + s[T.WY] * A[4] + s[T.WZ] * A[5]) * Math.min(1, wide * 2) * 26000; tx += A[3] * hold; ty += A[4] * hold; tz += A[5] * hold; }

    // ---- what hangs on the line: it holds back, swings the tail and leans the truck over, but never speeds it up
    if (s[T.TOWX] !== 0 || s[T.TOWZ] !== 0) {
      let px = s[T.TOWX], pz = s[T.TOWZ];
      const rx = A[3] * RING.over + A[6] * RING.z, ry = A[4] * RING.over + A[7] * RING.z, rz = A[5] * RING.over + A[8] * RING.z;
      // Whatever would push along the way the ring already goes is left out: it can only take energy away.
      const vx = s[T.VX] + s[T.WY] * rz - s[T.WZ] * ry, vz = s[T.VZ] + s[T.WX] * ry - s[T.WY] * rx, flat = vx * vx + vz * vz, along = px * vx + pz * vz;
      if (along > 0 && flat > 1e-6) { px -= (vx * along) / flat; pz -= (vz * along) / flat; }
      fx += px; fz += pz; tx += ry * pz; ty += rz * px - rx * pz; tz -= ry * px;
    }
    // ---- move
    s[T.VX] += (fx / mass) * H; s[T.VY] += (fy / mass) * H; s[T.VZ] += (fz / mass) * H;
    twist(s, tx * H, ty * H, tz * H);
    s[T.X] += s[T.VX] * H; s[T.Y] += s[T.VY] * H; s[T.Z] += s[T.VZ] * H;
    const qx = s[T.QX], qy = s[T.QY], qz = s[T.QZ], qw = s[T.QW], hx = s[T.WX] * H * 0.5, hy = s[T.WY] * H * 0.5, hz = s[T.WZ] * H * 0.5;
    let x = qx + hx * qw + hy * qz - hz * qy, y = qy + hy * qw + hz * qx - hx * qz, z = qz + hz * qw + hx * qy - hy * qx, wq = qw - hx * qx - hy * qy - hz * qz;
    const m = 1 / Math.sqrt(x * x + y * y + z * z + wq * wq); x *= m; y *= m; z *= m; wq *= m;
    s[T.QX] = x; s[T.QY] = y; s[T.QZ] = z; s[T.QW] = wq;
  }
  shell(s, env);
  wearAndTear(s, dead, ocOn);
}
/** Weight for a truck is real; people here fall at 18 m/s². In between: jumps stay short enough and springs work as built. */
const GRAVITY = 9.81 / 18;
/** Share of the clutch that a joule of slipping costs. */
const WEARS = 1 / 8.2e6;

function at(s: TruckState, a: Float64Array, p: readonly number[], out: Float64Array, o: number): void {
  out[o] = s[T.X] + a[0] * p[0] + a[3] * p[1] + a[6] * p[2]; out[o + 1] = s[T.Y] + a[1] * p[0] + a[4] * p[1] + a[7] * p[2]; out[o + 2] = s[T.Z] + a[2] * p[0] + a[5] * p[1] + a[8] * p[2];
}
/** Turn it by an angular push given in the frame's axes. */
function twist(s: TruckState, tx: number, ty: number, tz: number): void {
  const I = TRUCK.inertia, a = (tx * A[0] + ty * A[1] + tz * A[2]) / I[0], b = (tx * A[3] + ty * A[4] + tz * A[5]) / I[1], c = (tx * A[6] + ty * A[7] + tz * A[8]) / I[2];
  s[T.WX] += A[0] * a + A[3] * b + A[6] * c; s[T.WY] += A[1] * a + A[4] * b + A[7] * c; s[T.WZ] += A[2] * a + A[5] * b + A[8] * c;
}
const P = new Float64Array(3);
/** What the shell touches this tick: which feeler, the place, the way out, how deep, and what it was. */
const TOUCHED = { n: 0, i: new Uint8Array(HULL.length), o: new Float64Array(HULL.length * 7), e: new Float64Array(HULL.length), who: new Array<TruckState | null>(HULL.length).fill(null) };
/** Feelers of the shell against walls, wrecks and, on its side or roof, the ground. */
function shell(s: TruckState, env: TruckEnv): void {
  axesOf(s, A); B.set(A);
  const C = TOUCHED, { o } = C;
  C.n = 0;
  for (let i = 0; i < HULL.length; i++) {
    const k = i * 3, r = HULL[i][3];
    at(s, A, HULL[i], P, 0);
    const dx = P[0] - OLD[k], dy = P[1] - OLD[k + 1], dz = P[2] - OLD[k + 2];
    if (dx * dx + dy * dy + dz * dz < 1e-10) continue;
    env.col.sweep(OLD[k], OLD[k + 1], OLD[k + 2], dx, dy, dz, r, 0, tr);
    if (tr.brush < 0) continue;
    const c = C.n++, q = c * 7;
    C.i[c] = i; C.e[c] = 0; C.who[c] = tr.brush >= MOVER ? env.other?.(tr.brush) ?? null : null;
    o[q] = P[0] - tr.nx * r; o[q + 1] = P[1] - tr.ny * r; o[q + 2] = P[2] - tr.nz * r; o[q + 3] = tr.nx; o[q + 4] = tr.ny; o[q + 5] = tr.nz;
    o[q + 6] = -(dx * tr.nx + dy * tr.ny + dz * tr.nz) * (1 - tr.t);
  }
  if (!C.n) return;
  // All of them share the blow: a little from each, a few times over, from both ends in turn.
  for (let pass = 0; pass < 6; pass++) for (let m = 0; m < C.n; m++) {
    const c = pass & 1 ? C.n - 1 - m : m, q = c * 7, w = C.who[c], x = o[q], y = o[q + 1], z = o[q + 2], nx = o[q + 3], ny = o[q + 4], nz = o[q + 5];
    if (!w) { C.e[c] += strike(s, x - s[T.X], y - s[T.Y], z - s[T.Z], nx, ny, nz, 0, 0, 0, 0, 0.12, 0.4); continue; }
    const qx = x - w[T.X], qy = y - w[T.Y], qz = z - w[T.Z];
    const e = strike(s, x - s[T.X], y - s[T.Y], z - s[T.Z], nx, ny, nz, w[T.VX] + w[T.WY] * qz - w[T.WZ] * qy, w[T.VY] + w[T.WZ] * qx - w[T.WX] * qz, w[T.VZ] + w[T.WX] * qy - w[T.WY] * qx, 1 / TRUCK.mass, 0.12, 0.4);
    C.e[c] += e;
    if (e > 0) { push(w, qx, qy, qz, -hitBack[0], -hitBack[1], -hitBack[2]); axesOf(s, A); }
  }
  let ox = 0, oy = 0, oz = 0, all = 0, worst = 0;
  for (let c = 0; c < C.n; c++) {
    const q = c * 7, deep = o[q + 6] - ox * o[q + 3] - oy * o[q + 4] - oz * o[q + 5];
    if (deep > 0) { ox += o[q + 3] * deep; oy += o[q + 4] * deep; oz += o[q + 5] * deep; }
    all += C.e[c];
    if (C.e[c] > C.e[worst]) worst = c;
  }
  s[T.X] += ox; s[T.Y] += oy; s[T.Z] += oz;
  // Lying still on its metal it comes to rest.
  if (Math.abs(s[T.VX]) + Math.abs(s[T.VY]) + Math.abs(s[T.VZ]) + Math.abs(s[T.WX]) + Math.abs(s[T.WY]) + Math.abs(s[T.WZ]) < 0.6) for (let i = T.VX; i <= T.WZ; i++) s[i] *= 0.85;
  if (all <= 1500) return;
  // Reported where it was hardest, a little towards the others.
  let hx = 0, hy = 0, hz = 0;
  for (let c = 0; c < C.n; c++) { const h = HULL[C.i[c]], k = C.e[c] / all; hx += h[0] * k; hy += h[1] * k; hz += h[2] * k; }
  const h = HULL[C.i[worst]], q = worst * 7, wx = o[q + 3], wy = o[q + 4], wz = o[q + 5];
  env.crash(s, (hx + h[0]) / 2, (hy + h[1]) / 2, (hz + h[2]) / 2, wx * B[0] + wy * B[1] + wz * B[2], wx * B[3] + wy * B[4] + wz * B[5], wx * B[6] + wy * B[7] + wz * B[8], all);
}
/** The last push `strike` gave, for whoever it was hit by. */
const hitBack = new Float64Array(3);
/** A push (kg m/s) at a point, from its middle. */
export function push(s: TruckState, rx: number, ry: number, rz: number, ix: number, iy: number, iz: number): void {
  axesOf(s, A);
  const m = 1 / (TRUCK.mass + s[T.LOAD]);
  s[T.VX] += ix * m; s[T.VY] += iy * m; s[T.VZ] += iz * m;
  twist(s, ry * iz - rz * iy, rz * ix - rx * iz, rx * iy - ry * ix);
}
/** The blow of the Thumper, a little above and behind the middle: it shoves the truck, turns it some and rocks it. */
function recoil(s: TruckState): void {
  axesOf(s, A);
  const x = s[T.KICKX], z = s[T.KICKZ];
  push(s, A[3] * 0.35 - A[6] * 0.8, A[4] * 0.35 - A[7] * 0.8, A[5] * 0.35 - A[8] * 0.8, A[0] * x + A[6] * z, A[1] * x + A[7] * z, A[2] * x + A[8] * z);
  s[T.KICKX] = s[T.KICKZ] = 0;
}
/** Throw the truck back at a point (from its middle) off something moving at (ux, uy, uz) with 1/mass `other`. Returns the energy that went into metal. */
export function strike(s: TruckState, rx: number, ry: number, rz: number, nx: number, ny: number, nz: number, ux: number, uy: number, uz: number, other: number, bounce: number, share = 1): number {
  axesOf(s, A);
  const vx = s[T.VX] + s[T.WY] * rz - s[T.WZ] * ry - ux, vy = s[T.VY] + s[T.WZ] * rx - s[T.WX] * rz - uy, vz = s[T.VZ] + s[T.WX] * ry - s[T.WY] * rx - uz, into = vx * nx + vy * ny + vz * nz;
  if (into >= 0) return 0;
  const m = 1 / (TRUCK.mass + s[T.LOAD]), give = (x: number, y: number, z: number): number => {
    // How easily this point of it moves that way.
    const cx = ry * z - rz * y, cy = rz * x - rx * z, cz = rx * y - ry * x, I = TRUCK.inertia, a = cx * A[0] + cy * A[1] + cz * A[2], b = cx * A[3] + cy * A[4] + cz * A[5], c = cx * A[6] + cy * A[7] + cz * A[8];
    return m + other + (a * a) / I[0] + (b * b) / I[1] + (c * c) / I[2];
  };
  const j = (-share * (1 + bounce) * into) / give(nx, ny, nz);
  let tx = vx - nx * into, ty = vy - ny * into, tz = vz - nz * into;
  const l = Math.hypot(tx, ty, tz);
  let f = 0;
  if (l > 1e-4) { tx /= l; ty /= l; tz /= l; f = Math.min(0.45 * j, (share * l) / give(tx, ty, tz)); }
  const ix = nx * j - tx * f, iy = ny * j - ty * f, iz = nz * j - tz * f;
  hitBack[0] = ix; hitBack[1] = iy; hitBack[2] = iz;
  s[T.VX] += ix * m; s[T.VY] += iy * m; s[T.VZ] += iz * m;
  twist(s, ry * iz - rz * iy, rz * ix - rx * iz, rx * iy - ry * ix);
  // What this push took out of the movement.
  return (into * into * share * (1 - share / 2)) / give(nx, ny, nz);
}

/** Heat, oil, fuel, and what neglect does to an engine. */
function wearAndTear(s: TruckState, dead: boolean, ocOn = false): void {
  const r = rpmOf(s), on = !s[T.STALL] && !dead, sp = Math.hypot(s[T.VX], s[T.VZ]), work = on ? s[T.GAS] * (r / 5200) : 0, wind = Math.min(1, sp / 18);
  // Past its limit (a burst, or a gear too low) it strains: heat, fuel and wear.
  const strain = on ? clamp((r / (TRUCK.limit * (1 + s[T.TUNE])) - 1.02) / 0.18, 0, 1.5) : 0;
  // It wants to run at 88; the fan does the rest when slow. A holed radiator loses almost all of that.
  let cool = (0.35 + 0.65 * wind) * (1 - 0.93 * s[T.RADIATOR]) * (1 + s[T.COOL]);
  // Ram plough held high (shield) while driving blocks radiator airflow so the engine runs hotter.
  if (s[T.PLOUGH] === 2 && sp > 5) cool *= 0.55;
  const open = clamp((s[T.TEMP] - 78) / 14, 0.08, 1);
  s[T.TEMP] += ((on ? 0.55 + 3.1 * work * (1 + s[T.LOAD] / 4200) + strain * 1.3 + (ocOn ? 3.4 : 0) : 0) - cool * open * (s[T.TEMP] - 28) * 0.055 - (s[T.TEMP] - 28) * 0.0022) * DT;
  if (on) {
    s[T.FUEL] = Math.max(0, s[T.FUEL] - ((0.0003 + 0.0021 * work + strain * 0.0012) * (ocOn ? 2 : 1) * DT) / (1 + s[T.SPARE]));
    s[T.OIL] = Math.max(0, s[T.OIL] - s[T.SUMP] * 0.015 * DT);
    if (strain > 0.25) s[T.ENGINE] = Math.min(1, s[T.ENGINE] + strain * 0.0012 * DT);
    if (r > TRUCK.breaks) s[T.ENGINE] = Math.min(1, s[T.ENGINE] + (r - TRUCK.breaks) * (ocOn ? 0.00018 : 0.00011) * DT);
    if (s[T.TEMP] > (ocOn ? 112 : 118)) s[T.ENGINE] = Math.min(1, s[T.ENGINE] + (s[T.TEMP] - (ocOn ? 112 : 118)) * 0.0018 * DT);
    if (s[T.OIL] < 0.25) s[T.ENGINE] = Math.min(1, s[T.ENGINE] + (0.25 - s[T.OIL]) * 0.1 * (r / 3000) * DT);
    s[T.CHARGE] = Math.max(0, s[T.CHARGE] - DT / CHARGE_S);
    if (s[T.ENGINE] >= 1) { s[T.STALL] = 1; s[T.CRANK] = 0; }
  }
  // Searchlight drains battery faster (competes with overclock); shuts off at empty battery or wreck.
  if (s[T.SEARCH] > 0) {
    if (dead || s[T.CHARGE] <= 0) { s[T.SEARCH] = 0; }
    else {
      s[T.CHARGE] = Math.max(0, s[T.CHARGE] - DT / 90);
      if (s[T.CHARGE] <= 0) s[T.SEARCH] = 0;
    }
  }
  // Live truck noise level 0..100 for HUD bar and horde awareness (missing exhaust multiplies engine/crank/backfire noise x1.5).
  const live = s[T.WARN] > 0 ? 0 : s[T.FAULT];
  const noExhaust = (s[T.LOST] & PartBit.EXHAUST) !== 0 ? 1.5 : 1;
  const revFrac = r / TRUCK.limit;
  let engineNoise = on ? 10 + clamp(revFrac, 0, 1.2) * 38 + (revFrac > 0.8 ? (revFrac - 0.8) * 55 : 0) : 0;
  if (s[T.CRANK] > 0) engineNoise += 34;
  if (live === Fault.BACKFIRE) engineNoise += 42;
  let noise = engineNoise * noExhaust;
  if (live === Fault.HORN) noise += 45;
  if (live === Fault.WOBBLE && sp > 5) noise += 12;
  if (s[T.SEARCH] > 0) noise += 20;
  noise = clamp(noise, 0, 100);
  s[T.NOISE] += clamp(noise - s[T.NOISE], -35 * DT, 80 * DT);
  s[T.FUEL] = Math.max(0, s[T.FUEL] - (s[T.TANK] * 0.004 * DT) / (1 + s[T.SPARE]));
}

// ---------------------------------------------------------------- who sits where, and what a shot goes through

/** The model's own measures start on the ground under the middle of the wheels' box; the machine's at its middle of mass. */
export const MODEL_Y = -TRUCK.stand, MODEL_Z = TRUCK.front - 1.7 * S;
export const Seat = { DRIVER: 0, PASSENGER: 1, GUNNER: 2, LEFT: 3, RIGHT: 4, REAR: 5, ROOF: 6 } as const;
export const SEATS = 7;
/** Eye, from the middle of mass; feet to eye and to crown; which way it fires, how far to each side, how far up and down; where one gets in. */
export interface Place { x: number; y: number; z: number; eye: number; height: number; arc: number; half: number; up: number; down: number; doorX: number; doorZ: number }
const place = (x: number, y: number, z: number, arc: number, half: number, down: number, doorX: number, doorZ: number, stands = false): Place =>
  ({ x, y: y + MODEL_Y, z: z + MODEL_Z, eye: stands ? 1.66 : 1.1, height: stands ? 1.9 : 1.35, arc, half, up: 1.1, down, doorX, doorZ: doorZ + MODEL_Z });
export const PLACES: readonly Place[] = [
  place(-0.38 * S, 1.68, -0.15 * S, 0, 0, 0, -1.35 * S, -0.1 * S),
  place(0.38 * S, 1.68, -0.15 * S, 1, 1.6, 0.5, 1.35 * S, -0.1 * S),
  place(0, 2.54, -1.55 * S, 0, 9, 0.34, 0, -3.1 * S, true),
  place(-0.46 * S, 1.97, -2.28 * S, -Math.PI / 2, 1.4, 0.7, -1.35 * S, -2.2 * S),
  place(0.52 * S, 1.97, -1.2 * S, Math.PI / 2, 1.4, 0.7, 1.35 * S, -1.2 * S),
  place(0.46 * S, 1.97, -2.28 * S, Math.PI, 1.3, 0.7, 0.4 * S, -3.1 * S),
];
/** Heads ride in cradles on the dashboard: seats 7 to 12, one for each robot. (6 is the roof platform seat; 13 is docked onto a mount.) */
export const CRADLE = 7, CRADLES = 6, DOCK_SEAT = 13;
const ROOF_PLACE = place(0, 2.58, -0.58 * S, 0, 9, 0.5, 0, -1.9 * S, true);
const DOCK_PLACE = place(0, 2.2, 0.2 * S, 0, 9, 0.9, -1.35 * S, 0.2 * S, true);
const cradle = (x: number): Place => ({ x: x * S, y: 1.42 + MODEL_Y, z: 0.42 * S + MODEL_Z, eye: 0.2, height: 0.3, arc: 0, half: 9, up: 1.2, down: 1.2, doorX: (x < 0 ? -1.35 : 1.35) * S, doorZ: 0.2 * S + MODEL_Z });
/** Two who came up the tow rope hang on the tailgate (seats 14 and 15), feet on the bumper, until a seat in the bed is free. */
export const LEDGE = 14, LEDGES = 2;
const ledge = (x: number): Place => place(x * S, 1.85, -2.95 * S, 0, 9, 0.5, x * S, -3.5 * S);
/** Every seat by its number, roof platform, cradles and docked mount spot. The one on the wheel's side is the last to fill. */
export const SPOTS: readonly Place[] = [...PLACES, ROOF_PLACE, cradle(0.56), cradle(0.34), cradle(0.12), cradle(-0.1), cradle(-0.62), cradle(-0.38), DOCK_PLACE, ledge(-0.45), ledge(0.45)];
export const Pane = { WIND: 0, LEFT: 1, RIGHT: 2, BACK: 3, LAMP_L: 4, LAMP_R: 5 } as const;
/** What a box of the shell is: plain metal, a part (`Broke`), a tyre from 5 on, or a pane from 16 on. */
export const METAL = 15, PANE = 16;
export interface Box { what: number; lo: readonly [number, number, number]; hi: readonly [number, number, number] }
const b = (what: number, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): Box => ({ what, lo: [x0 * S, y0 * S + MODEL_Y, z0 * S + MODEL_Z], hi: [x1 * S, y1 * S + MODEL_Y, z1 * S + MODEL_Z] });
const tyre = (i: number): Box => { const x = wheelX(i) / S, z = (wheelZ(i) - MODEL_Z) / S; return b(5 + i, x - 0.14, x + 0.14, 0, 0.76, z - 0.37, z + 0.37); };
export const BOXES: readonly Box[] = [
  tyre(0), tyre(1), tyre(2), tyre(3),
  b(1, -0.62, 0.62, 0.5, 1.02, 2.12, 2.48), b(2, -0.3, 0.3, 0.3, 0.47, 1.2, 1.8), b(3, -0.2, 0.2, 0.35, 0.6, 0.55, 1.0), b(0, -0.55, 0.55, 0.47, 1.06, 1.1, 2.1), b(4, -0.84, -0.3, 0.4, 0.62, -1, -0.45),
  b(METAL, -0.92, 0.92, 0.43, 1.11, 0.95, 2.48), b(METAL, -0.92, -0.84, 0.43, 1.13, -0.9, 0.95), b(METAL, 0.84, 0.92, 0.43, 1.13, -0.9, 0.95), b(METAL, -0.84, 0.84, 0.43, 0.5, -0.9, 0.95),
  b(METAL, -0.84, 0.84, 0.5, 1.13, -0.92, -0.86), b(METAL, -0.84, 0.84, 0.5, 1.11, 0.88, 0.95), b(METAL, -0.75, 0.75, 1.72, 1.78, -0.86, 0.35),
  b(METAL, -0.9, 0.9, 0.6, 0.74, -2.62, -0.92), b(METAL, -0.92, -0.86, 0.6, 1.11, -2.62, -0.92), b(METAL, 0.86, 0.92, 0.6, 1.11, -2.62, -0.92), b(METAL, -0.9, 0.9, 0.6, 1.11, -2.62, -2.56),
  b(PANE, -0.72, 0.72, 1.12, 1.72, 0.4, 0.75), b(PANE + 1, -0.9, -0.78, 1.13, 1.72, -0.7, 0.55), b(PANE + 2, 0.78, 0.9, 1.13, 1.72, -0.7, 0.55), b(PANE + 3, -0.66, 0.66, 1.16, 1.68, -0.9, -0.84),
  b(PANE + 4, -0.86, -0.6, 0.72, 0.95, 2.4, 2.5), b(PANE + 5, 0.6, 0.86, 0.72, 0.95, 2.4, 2.5),
];
/** Raised steel bonnet hit-box while propped open (`T.BONNET === 2`): blocks frontal shots aimed at the engine bay. */
export const BONNET_BOX: Box = b(METAL, -0.88, 0.88, 1.05, 2.08, 1.05, 2.55);
/** Tall front ram-plough shield hit-box while held high (`T.PLOUGH === 2`) on a stopped/slow truck. */
export const PLOUGH_HIGH_BOX: Box = b(METAL, -1.06, 1.06, 0.35, 1.98, 2.35, 2.82);
/** The same as something to walk against and hide behind. */
export const SHELL = new Collider([
  [-0.92, 0.92, 0.43, 1.11, 0.95, 2.48], [-0.92, 0.92, 0.43, 1.13, -0.9, 0.95], [-0.75, 0.75, 1.72, 1.78, -0.86, 0.35],
  [-0.92, 0.92, 0.6, 0.74, -2.62, -0.9], [-0.92, -0.86, 0.74, 1.11, -2.62, -0.9], [0.86, 0.92, 0.74, 1.11, -2.62, -0.9], [-0.86, 0.86, 0.74, 1.11, -2.62, -2.56],
].map(([x0, x1, y0, y1, z0, z1]) => box('metal', ((x0 + x1) / 2) * S, ((y0 + y1) / 2) * S + MODEL_Y, ((z0 + z1) / 2) * S + MODEL_Z, (x1 - x0) * S, (y1 - y0) * S, (z1 - z0) * S)));
export const REACH = 3.3 * S;
/** Where a segment in the machine's own axes enters a box (0 to 1), or 9. */
export function enters(q: Box, x: number, y: number, z: number, dx: number, dy: number, dz: number): number {
  let lo = 0, hi = 1;
  for (let i = 0; i < 3; i++) {
    const p = i === 0 ? x : i === 1 ? y : z, d = i === 0 ? dx : i === 1 ? dy : dz;
    if (Math.abs(d) < 1e-9) { if (p < q.lo[i] || p > q.hi[i]) return 9; continue; }
    const u = (q.lo[i] - p) / d, v = (q.hi[i] - p) / d;
    lo = Math.max(lo, Math.min(u, v)); hi = Math.min(hi, Math.max(u, v));
    if (lo > hi) return 9;
  }
  return lo;
}

/** A place on the truck in the frame, given its axes. */
export function onTruck(s: ArrayLike<number>, a: ArrayLike<number>, x: number, y: number, z: number, to: { x: number; y: number; z: number }): void {
  to.x = s[0] + a[0] * x + a[3] * y + a[6] * z; to.y = s[1] + a[1] * x + a[4] * y + a[7] * z; to.z = s[2] + a[2] * x + a[5] * y + a[8] * z;
}

/** What the body of a rider needs to know of the seat: the eye, how fast it goes, which way the truck points, and the place. */
export interface Ride { x: number; y: number; z: number; vx: number; vy: number; vz: number; yaw: number; place: number; /** The gunner holds the Thumper: the trigger is not that of a gun. */ heavy?: boolean }
export const newRide = (): Ride => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, place: 0 });
/** Metres the gunner stands behind the mount, on whichever side of it. */
export const BEHIND = 0.54;
/** Where a seat is; `yaw` is where its rider looks, since the gunner walks round the mount. */
export function rideOf(s: ArrayLike<number>, a: ArrayLike<number>, seat: number, r: Ride, yaw = 0): Ride {
  const p = SPOTS[seat];
  onTruck(s, a, p.x, p.y, p.z, r);
  if (seat === Seat.GUNNER) { r.x -= Math.sin(yaw) * BEHIND; r.z -= Math.cos(yaw) * BEHIND; }
  r.yaw = Math.atan2(a[6], a[8]); r.place = seat;
  return r;
}
/** Whether this seat can point a gun that way: turned from ahead, and down. */
export function fires(seat: number, turn: number, pitch: number): boolean {
  const p = SPOTS[seat];
  if (!p) return false;
  const d = turn - p.arc;
  return seat !== Seat.DRIVER && (seat < CRADLE || seat === DOCK_SEAT) && Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) <= p.half && pitch <= p.down && pitch >= -p.up;
}

/** Where a truck is shown to everybody but its driver: its own speed carries it on for the ticks its driver's line is late. X, Y, Z and the turn go into `out`. The snapshot and the server's look into the past must both use this, or shots leave from somewhere else than the screen showed. */
export function shownAt(s: ArrayLike<number>, late: number, out: Float64Array | number[]): void {
  for (let i = 0; i < 7; i++) out[i] = s[i];
  if (!late) return;
  const on = late * DT, h = on / 2, wx = s[T.WX] * h, wy = s[T.WY] * h, wz = s[T.WZ] * h, x = s[T.QX], y = s[T.QY], z = s[T.QZ], w = s[T.QW];
  out[0] += s[T.VX] * on; out[1] += s[T.VY] * on; out[2] += s[T.VZ] * on;
  const qx = x + wx * w + wy * z - wz * y, qy = y + wy * w + wz * x - wx * z, qz = z + wz * w + wx * y - wy * x, qw = w - wx * x - wy * y - wz * z, k = 1 / Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw);
  out[3] = qx * k; out[4] = qy * k; out[5] = qz * k; out[6] = qw * k;
}
