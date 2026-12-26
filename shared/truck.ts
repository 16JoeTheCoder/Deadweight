// The pickup as a machine: one rigid body on four sprung wheels, an engine, a clutch and five gears. Stepped 240 times a second
// inside the 60 Hz tick. Server and the driver's own prediction run exactly this; the whole state is one array of 32-bit floats.
import { newTrace, type Collider, type Mat } from './collide.ts';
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
  // Hands on the back (Slice 9); 1 when wrecked.
  'CLING', 'DEAD',
] as const;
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

/** Everything that makes it drive as it does. Metres, kilograms, newtons, seconds, radians. */
export const TRUCK = {
  mass: 1950, inertia: [3700, 4000, 1050], /** Height of the middle of mass over the ground, standing. */ stand: 0.66,
  /** Half the track; axles before and behind the middle of mass. */
  track: 0.78, front: 1.5, rear: -1.6, radius: 0.38, flatRadius: 0.3,
  /** Springs: rate front and rear, travel from hanging to the stop, damping pressed and let go, bar against leaning, last-inch stop. */
  spring: [35000, 36000], travel: 0.27, bump: 2300, rebound: 4300, bar: [16000, 9000], stop: 260000, stopAt: 0.05,
  /** Tyre and wheel: weight that bounces, stiffness and damping of the rubber, spin inertia. */
  unsprung: 38, tyre: 215000, tyreDamp: 900, spin: 1.5,
  /** Slip at which grip peaks, lengthways and sideways; metres a tyre rolls before it has settled; grip left when sliding. */
  slipX: 0.1, slipY: 0.13, settle: 0.32, slide: 0.76, grip: 1.02,
  /** Engine: turning mass, idle, light, limit (revolutions a minute), where it dies and where it breaks. */
  flywheel: 0.3, idle: 780, light: 3850, limit: 4650, dies: 430, breaks: 5000,
  /** R, N, 1 to 5, axle included. */
  ratio: [-15.5, 0, 16.4, 9.2, 5.7, 4.0, 3.05], shift: 0.26, clutch: 520,
  /** Share of the push on the front axle; how hard an axle ties its two wheels together. */
  front4: 0.35, tie: 90,
  brake: [2900, 1900], hand: 3600, /** Steering: most, and sideways pull it allows at speed (m/s²). */ lock: 0.62, pull: 7.6,
  /** Air (½ρCdA) and rolling. */
  air: 0.95, roll: 0.013,
  /** Litres; at full power 1 litre lasts about 90 s, so a tank is about 45 minutes of hard driving. */
  tank: 1,
} as const;
/** Newton metres by revolutions a minute. */
const TORQUE = [[0, 0], [500, 150], [1000, 235], [1600, 325], [2600, 345], [3600, 300], [4300, 232], [4650, 170], [5200, 0]] as const;
function torque(rpm: number): number {
  for (let i = 1; i < TORQUE.length; i++) if (rpm <= TORQUE[i][0]) { const a = TORQUE[i - 1], b = TORQUE[i]; return a[1] + ((b[1] - a[1]) * (rpm - a[0])) / (b[0] - a[0]); }
  return 0;
}
/** Grip, and how much the ground drags at a wheel. */
const GROUND: Record<Mat, readonly [number, number]> = { concrete: [1, 1], plaster: [0.95, 1], wood: [0.8, 1], metal: [0.75, 1], canvas: [0.7, 1], rubble: [0.74, 1.8], sand: [0.64, 3.6], mud: [0.5, 5], dark: [1, 1] };

/** What a driver wants this tick. */
export interface Drive { gas: number; brake: number; steer: number; gear: number; hand: number }
export const newDrive = (): Drive => ({ gas: 0, brake: 0, steer: 0, gear: Gear.N, hand: 0 });
export interface TruckEnv {
  col: Collider;
  /** 1 dry, less in the rain. */
  wet: number;
  /** The body hit something: where on it and from which way (its own axes), and how hard (joules). */
  crash(s: TruckState, x: number, y: number, z: number, nx: number, ny: number, nz: number, energy: number): void;
}
const RPM = 60 / (2 * Math.PI), SUB = 4, H = DT / SUB;
export const rpmOf = (s: TruckState): number => s[T.REV] * RPM;

export function newTruck(x = 0, y = 0, z = 0, yaw = 0): TruckState {
  const s = new Float32Array(TRUCK_SIZE);
  s[T.X] = x; s[T.Y] = y + TRUCK.stand; s[T.Z] = z; s[T.QY] = Math.sin(yaw / 2); s[T.QW] = Math.cos(yaw / 2);
  s[T.GEAR] = Gear.N; s[T.REV] = TRUCK.idle / RPM; s[T.TEMP] = 70; s[T.OIL] = 1; s[T.FUEL] = 1; s[T.CLUTCH] = 1;
  for (let i = 0; i < 4; i++) s[W0 + i * WN] = 0.13;
  return s;
}
/** The body's own axes in the frame: right, up, ahead. */
export const newAxes = (): Float64Array => new Float64Array(9);
export function axesOf(s: TruckState, o: Float64Array): Float64Array {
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
export const HANG = TRUCK.radius - TRUCK.stand - 0.13;

/** Where the shell is touched: round feelers side by side, without a gap a pole would fit through. Place in its own axes from the middle of mass, and size. */
const HULL: readonly (readonly [number, number, number, number])[] = (() => {
  const l: [number, number, number, number][] = [], y = (h: number): number => h - TRUCK.stand;
  for (const x of [-0.66, -0.22, 0.22, 0.66]) l.push([x, y(0.7), 2.1, 0.23], [x, y(0.75), -2.58, 0.23]);
  for (const x of [-0.7, 0.7]) for (let k = 0; k < 9; k++) l.push([x, y(0.72), 1.65 - k * 0.47, 0.23]);
  for (const x of [-0.55, 0.55]) for (const z of [0.3, -0.35, -0.9]) l.push([x, y(1.66), z, 0.12]);
  for (const z of [0.9, -0.6]) l.push([0, y(0.4), z, 0.1]);
  return l;
})();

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
  const back = s[T.GEAR] === Gear.BACK, gas = dead ? 0 : back ? d.brake : d.gas, brake = back ? d.gas : d.brake;
  s[T.GAS] += clamp(gas - s[T.GAS], -9 * DT, 6 * DT);
  if (d.gear !== s[T.GEAR]) {
    // Between the gears the clutch is open; reverse only bites when nearly standing.
    if (!((d.gear === Gear.R || d.gear === Gear.BACK) && ahead > 2) && !(d.gear >= Gear.FIRST && d.gear <= Gear.TOP && ahead < -3)) { s[T.GEAR] = d.gear; s[T.SHIFT] = K.shift; s[T.CLUTCH] = 0; }
  }
  s[T.SHIFT] = Math.max(0, s[T.SHIFT] - DT);
  const g = s[T.GEAR] === Gear.BACK ? Gear.R : s[T.GEAR], ratio = K.ratio[g];
  // At speed the wheel gives no more than the tyres can use, and turns into a slide by itself, a little.
  const side = s[T.VX] * A[0] + s[T.VY] * A[1] + s[T.VZ] * A[2], most = Math.min(K.lock, Math.atan(((K.front - K.rear) * K.pull) / Math.max(1, ahead * ahead)) + 0.045);
  const askew = Math.hypot(side, ahead) > 4 ? Math.abs(Math.atan2(side, ahead)) : 0;
  const slip = ahead > 4 ? Math.atan2(side, ahead) : 0, want = clamp(d.steer * most + slip * 0.45, -K.lock, K.lock), quick = (Math.abs(want) < Math.abs(s[T.STEER]) ? 2.6 : 1.5) / (1 + fast * 0.02);
  s[T.STEER] += clamp(want - s[T.STEER], -quick * DT, quick * DT);

  // ---- engine: starting, clutch
  const rpm = rpmOf(s), health = 1 - s[T.ENGINE];
  if (s[T.STALL]) {
    // Hold the pedal and it turns over; a hurt engine takes longer.
    if (gas > 0.3 && !dead && s[T.FUEL] > 0 && s[T.ENGINE] < 1) s[T.CRANK] += DT; else s[T.CRANK] = 0;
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
    GRIP[i] = m[0] * (m[0] > 0.9 ? env.wet : 1); DRAG[i] = m[1];
  }
  for (let i = 0; i < HULL.length; i++) at(s, A, HULL[i], OLD, i * 3);

  const mass = K.mass + 75 * s[T.CLING], soft = (1 + s[T.CLING] * 0.12);
  for (let n = 0; n < SUB; n++) {
    axesOf(s, A);
    let fx = 0, fy = MOVE.gravity * GRAVITY * mass, fz = 0, tx = 0, ty = 0, tz = 0;
    // ---- engine and clutch
    const w = s[T.REV], shaft = ((s[W0 + TW.SPIN] + s[W0 + WN + TW.SPIN]) * 0.5 * K.front4 + (s[W0 + 2 * WN + TW.SPIN] + s[W0 + 3 * WN + TW.SPIN]) * 0.5 * (1 - K.front4)) * ratio;
    let push = 0;
    if (!s[T.STALL]) {
      const r = w * RPM, run = s[T.FUEL] > 0 && !dead && s[T.ENGINE] < 1;
      const feed = run ? Math.max(s[T.SHIFT] > 0 ? 0 : s[T.GAS], clamp((K.idle - r) / 260, 0, 0.55)) : 0;
      push = (r > K.limit ? 0 : torque(r) * feed * (0.35 + 0.65 * health)) - (14 + 0.013 * r) * (run ? 1 : 2.5);
    }
    let through = 0;
    if (ratio && s[T.CLUTCH] > 0) {
      const hold = K.clutch * s[T.CLUTCH] * (1 - 0.72 * s[T.WEAR]), heavy = (K.spin * 4) / (ratio * ratio);
      // As much as would bring both sides to one speed within this step, if the plates can hold it.
      through = clamp((w - shaft) / (H * (1 / K.flywheel + 1 / Math.max(0.02, heavy))), -hold, hold);
      s[T.WEAR] = Math.min(1, s[T.WEAR] + Math.abs(through * (w - shaft)) * H * WEARS);
    }
    if (!s[T.STALL]) {
      s[T.REV] = Math.max(0, w + ((push - through) / K.flywheel) * H);
      if (s[T.REV] * RPM < K.dies) { s[T.STALL] = 1; s[T.CRANK] = 0; }
    }
    const turn = through * ratio;
    drive[0] = drive[1] = turn * K.front4 * 0.5; drive[2] = drive[3] = turn * (1 - K.front4) * 0.5;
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
          load = clamp(K.tyre * (1 - 0.55 * s[o + TW.FLAT]) * Math.min(press, 0.11) + K.tyreDamp * close, 0, 42000);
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
        const mu = K.grip * GRIP[i] * (1 - 0.42 * s[o + TW.FLAT]) * (1.12 - 0.12 * Math.min(2, load / 4800));
        let e = Math.hypot(u / (K.settle * K.slipX), q / (K.settle * K.slipY));
        if (e > 5) { u *= 5 / e; q *= 5 / e; e = 5; }
        s[o + TW.U] = u; s[o + TW.W] = q;
        const curve = (2 * e) / (1 + e * e), hold = mu * load * (e <= 1 ? curve : K.slide + (1 - K.slide) * curve), slow = clamp(1 - Math.abs(roll) / 2, 0, 1) * 2600;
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
      const stop = ((brake * K.brake[i >> 1] + (i > 1 ? d.hand * K.hand : 0) + load * K.roll * DRAG[i] * R * (1 + 5 * s[o + TW.FLAT])) / K.spin) * H;
      spin = spin > stop ? spin - stop : spin < -stop ? spin + stop : 0;
      s[spinAt] = spin;
    }
    // ---- air, and a hand that keeps it off its side on level ground
    const v = Math.hypot(s[T.VX], s[T.VY], s[T.VZ]), drag = K.air * v * soft + 14 * s[T.CLING];
    fx -= s[T.VX] * drag; fy -= s[T.VY] * drag; fz -= s[T.VZ] * drag;
    const bank = A[1], rate = s[T.WX] * A[6] + s[T.WY] * A[7] + s[T.WZ] * A[8];
    if (A[4] > 0.3) { const hold = -(bank * Math.max(0, Math.abs(bank) - 0.12) * 60000) - rate * 700; tx += A[6] * hold; ty += A[7] * hold; tz += A[8] * hold; }

    // Past about 35 degrees of slide it is held back from spinning right round.
    const wide = Math.max(0, askew - 0.6) * (1 - d.hand * 0.5);
    if (wide > 0) { const hold = -(s[T.WX] * A[3] + s[T.WY] * A[4] + s[T.WZ] * A[5]) * Math.min(1, wide * 2) * 26000; tx += A[3] * hold; ty += A[4] * hold; tz += A[5] * hold; }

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
  wearAndTear(s, dead);
}
/** Weight for a truck is real; people here fall at 18 m/s². In between: jumps stay short enough and springs work as built. */
const GRAVITY = 9.81 / 18;
/** Share of the clutch that a joule of slipping costs. */
const WEARS = 1 / 6e6;

function at(s: TruckState, a: Float64Array, p: readonly number[], out: Float64Array, o: number): void {
  out[o] = s[T.X] + a[0] * p[0] + a[3] * p[1] + a[6] * p[2]; out[o + 1] = s[T.Y] + a[1] * p[0] + a[4] * p[1] + a[7] * p[2]; out[o + 2] = s[T.Z] + a[2] * p[0] + a[5] * p[1] + a[8] * p[2];
}
/** Turn it by an angular push given in the frame's axes. */
function twist(s: TruckState, tx: number, ty: number, tz: number): void {
  const I = TRUCK.inertia, a = (tx * A[0] + ty * A[1] + tz * A[2]) / I[0], b = (tx * A[3] + ty * A[4] + tz * A[5]) / I[1], c = (tx * A[6] + ty * A[7] + tz * A[8]) / I[2];
  s[T.WX] += A[0] * a + A[3] * b + A[6] * c; s[T.WY] += A[1] * a + A[4] * b + A[7] * c; s[T.WZ] += A[2] * a + A[5] * b + A[8] * c;
}
const P = new Float64Array(3);
/** Points of the shell against walls, wrecks and, on its side or roof, the ground. */
function shell(s: TruckState, env: TruckEnv): void {
  axesOf(s, A); B.set(A);
  let worst = 0, wi = -1, wx = 0, wy = 0, wz = 0;
  for (let i = 0; i < HULL.length; i++) {
    const o = i * 3;
    at(s, A, HULL[i], P, 0);
    const dx = P[0] - OLD[o], dy = P[1] - OLD[o + 1], dz = P[2] - OLD[o + 2];
    if (dx * dx + dy * dy + dz * dz < 1e-10) continue;
    const r = HULL[i][3];
    env.col.sweep(OLD[o], OLD[o + 1], OLD[o + 2], dx, dy, dz, r, 0, tr);
    if (tr.brush < 0) continue;
    const { nx, ny, nz } = tr, deep = -(dx * nx + dy * ny + dz * nz) * (1 - tr.t);
    const e = strike(s, P[0] - nx * r - s[T.X], P[1] - ny * r - s[T.Y], P[2] - nz * r - s[T.Z], nx, ny, nz, 0, 0, 0, 0, 0.12);
    if (e > worst) { worst = e; wi = i; wx = nx; wy = ny; wz = nz; }
    if (deep > 0) { s[T.X] += nx * deep; s[T.Y] += ny * deep; s[T.Z] += nz * deep; }
  }
  if (worst > 1500) { const h = HULL[wi]; env.crash(s, h[0], h[1], h[2], wx * B[0] + wy * B[1] + wz * B[2], wx * B[3] + wy * B[4] + wz * B[5], wx * B[6] + wy * B[7] + wz * B[8], worst); }
}
/** Throw the truck back at a point (from its middle) off something moving at (ux, uy, uz) with 1/mass `other`. Returns the energy that went into metal. */
export function strike(s: TruckState, rx: number, ry: number, rz: number, nx: number, ny: number, nz: number, ux: number, uy: number, uz: number, other: number, bounce: number): number {
  axesOf(s, A);
  const vx = s[T.VX] + s[T.WY] * rz - s[T.WZ] * ry - ux, vy = s[T.VY] + s[T.WZ] * rx - s[T.WX] * rz - uy, vz = s[T.VZ] + s[T.WX] * ry - s[T.WY] * rx - uz, into = vx * nx + vy * ny + vz * nz;
  if (into >= 0) return 0;
  const m = 1 / TRUCK.mass, give = (x: number, y: number, z: number): number => {
    // How easily this point of it moves that way.
    const cx = ry * z - rz * y, cy = rz * x - rx * z, cz = rx * y - ry * x, I = TRUCK.inertia, a = cx * A[0] + cy * A[1] + cz * A[2], b = cx * A[3] + cy * A[4] + cz * A[5], c = cx * A[6] + cy * A[7] + cz * A[8];
    return m + other + (a * a) / I[0] + (b * b) / I[1] + (c * c) / I[2];
  };
  const j = (-(1 + bounce) * into) / give(nx, ny, nz);
  let tx = vx - nx * into, ty = vy - ny * into, tz = vz - nz * into;
  const l = Math.hypot(tx, ty, tz);
  let f = 0;
  if (l > 1e-4) { tx /= l; ty /= l; tz /= l; f = Math.min(0.45 * j, l / give(tx, ty, tz)); }
  const ix = nx * j - tx * f, iy = ny * j - ty * f, iz = nz * j - tz * f;
  s[T.VX] += ix * m; s[T.VY] += iy * m; s[T.VZ] += iz * m;
  twist(s, ry * iz - rz * iy, rz * ix - rx * iz, rx * iy - ry * ix);
  return (0.5 * into * into) / give(nx, ny, nz);
}

/** Heat, oil, fuel, and what neglect does to an engine. */
function wearAndTear(s: TruckState, dead: boolean): void {
  const r = rpmOf(s), on = !s[T.STALL] && !dead, work = on ? s[T.GAS] * (r / 4000) : 0, wind = Math.min(1, Math.hypot(s[T.VX], s[T.VZ]) / 18);
  // It wants to run at 88; the fan does the rest when slow. A holed radiator loses almost all of that.
  const cool = (0.35 + 0.65 * wind) * (1 - 0.93 * s[T.RADIATOR]), open = clamp((s[T.TEMP] - 78) / 14, 0.08, 1);
  s[T.TEMP] += ((on ? 0.55 + 3.1 * work : 0) - cool * open * (s[T.TEMP] - 28) * 0.055 - (s[T.TEMP] - 28) * 0.0022) * DT;
  if (on) {
    s[T.FUEL] = Math.max(0, s[T.FUEL] - (0.00006 + 0.00038 * work) * DT);
    s[T.OIL] = Math.max(0, s[T.OIL] - s[T.SUMP] * 0.012 * DT);
    if (r > TRUCK.breaks) s[T.ENGINE] = Math.min(1, s[T.ENGINE] + (r - TRUCK.breaks) * 0.00011 * DT);
    if (s[T.TEMP] > 122) s[T.ENGINE] = Math.min(1, s[T.ENGINE] + (s[T.TEMP] - 122) * 0.0012 * DT);
    if (s[T.OIL] < 0.25) s[T.ENGINE] = Math.min(1, s[T.ENGINE] + (0.25 - s[T.OIL]) * 0.09 * (r / 3000) * DT);
    if (s[T.ENGINE] >= 1 || s[T.FUEL] <= 0) { s[T.STALL] = 1; s[T.CRANK] = 0; }
  }
  s[T.FUEL] = Math.max(0, s[T.FUEL] - s[T.TANK] * 0.004 * DT);
}
