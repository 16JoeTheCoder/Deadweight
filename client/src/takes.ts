// Reload and jam-clearing choreography as data: where the gun leans, what the left hand is doing, where the
// magazine is, and which sounds land on which moment. First and third person play the same takes.
import { Act } from '@shared/contracts';
import { GUN, type WeaponDef } from '@shared/tuning';
import type { GunPoints } from '@shared/gunsmith';
import { clamp, smooth } from '@shared/math';

/** Left-hand places: fore-end, on the magazine, magazine pulled clear, belt pouch, charging handle, handle drawn back, side of the receiver, under the magazine. */
type Place = 'fore' | 'mag' | 'clear' | 'pouch' | 'bolt' | 'back' | 'side' | 'base' | 'port' | 'belt';
/** Magazine: seated, in the hand, dropping free, or out of sight. */
const IN = 0, HAND = 1, FALL = 2, GONE = 3;
/** u, gun offset (x, y, z, pitch, yaw, roll), hand, magazine from here on. */
type Key = readonly [number, readonly number[], Place, number];
type Cue = readonly [number, string, number, number];
export interface Take { keys: readonly Key[]; cues: readonly Cue[] }

const REST = [0, 0, 0, 0, 0, 0], TILT = [-0.035, 0.05, -0.01, -0.26, -0.12, -0.5], FLAT = [-0.03, 0.045, -0.02, -0.12, -0.2, -0.85], UP = [-0.03, 0.06, -0.03, -0.42, 0.05, -0.18], CANT = [-0.02, 0.03, 0, -0.1, 0.12, 0.55];
const plus = (a: readonly number[], x: number, y: number, z: number, p = 0, w = 0, r = 0) => [a[0] + x, a[1] + y, a[2] + z, a[3] + p, a[4] + w, a[5] + r];

const RIFLE: Take[] = [
  // Round chambered: swap, look, tap home.
  { keys: [[0, REST, 'fore', IN], [0.14, TILT, 'mag', IN], [0.2, plus(TILT, 0, 0.01, 0), 'mag', HAND], [0.29, TILT, 'clear', HAND], [0.38, TILT, 'pouch', GONE], [0.47, TILT, 'pouch', HAND], [0.57, TILT, 'clear', HAND], [0.62, plus(TILT, 0, 0.018, 0, -0.04), 'mag', IN], [0.7, TILT, 'base', IN], [0.74, plus(TILT, 0, 0.015, 0, -0.05), 'mag', IN], [1, REST, 'fore', IN]], cues: [[0.2, 'reload_out', 0.5, 1], [0.6, 'reload_in', 0.5, 1], [0.74, 'reload_in', 0.25, 1.5]] },
  { keys: [[0, REST, 'fore', IN], [0.15, UP, 'mag', IN], [0.21, UP, 'mag', HAND], [0.3, UP, 'clear', HAND], [0.4, UP, 'pouch', GONE], [0.48, UP, 'pouch', HAND], [0.58, UP, 'clear', HAND], [0.62, plus(UP, 0, 0.02, 0, -0.05), 'mag', IN], [0.76, UP, 'mag', IN], [1, REST, 'fore', IN]], cues: [[0.21, 'reload_out', 0.5, 1.06], [0.6, 'reload_in', 0.55, 0.95]] },
  // Flicked out to the side while the hand is already fetching the next.
  { keys: [[0, REST, 'fore', IN], [0.12, FLAT, 'pouch', IN], [0.2, plus(FLAT, 0.02, 0, 0, 0, 0.05, -0.35), 'pouch', FALL], [0.34, FLAT, 'pouch', HAND], [0.52, FLAT, 'clear', HAND], [0.62, plus(FLAT, 0, 0.018, 0), 'mag', IN], [0.74, FLAT, 'mag', IN], [1, REST, 'fore', IN]], cues: [[0.18, 'reload_out', 0.5, 1.12], [0.6, 'reload_in', 0.55, 1.05]] },
  // Run dry: new magazine, then the action.
  { keys: [[0, REST, 'fore', IN], [0.1, TILT, 'mag', IN], [0.15, TILT, 'mag', HAND], [0.22, TILT, 'clear', HAND], [0.3, TILT, 'pouch', GONE], [0.38, TILT, 'pouch', HAND], [0.47, TILT, 'clear', HAND], [0.53, plus(TILT, 0, 0.02, 0, -0.04), 'mag', IN], [0.66, CANT, 'bolt', IN], [0.74, plus(CANT, 0, 0, -0.03, -0.05), 'back', IN], [0.82, CANT, 'bolt', IN], [1, REST, 'fore', IN]], cues: [[0.15, 'reload_out', 0.5, 1], [0.51, 'reload_in', 0.5, 1], [0.7, 'bolt', 0.55, 1]] },
  { keys: [[0, REST, 'fore', IN], [0.08, FLAT, 'pouch', IN], [0.14, plus(FLAT, 0.02, 0, 0, 0, 0, -0.35), 'pouch', FALL], [0.3, FLAT, 'pouch', HAND], [0.46, FLAT, 'clear', HAND], [0.54, plus(FLAT, 0, 0.02, 0), 'mag', IN], [0.68, FLAT, 'port', IN], [0.76, plus(FLAT, 0.025, 0, 0, 0, 0.04), 'side', IN], [0.84, FLAT, 'port', IN], [1, REST, 'fore', IN]], cues: [[0.12, 'reload_out', 0.5, 1.12], [0.52, 'reload_in', 0.55, 1.05], [0.76, 'bolt', 0.5, 1.2]] },
  { keys: [[0, REST, 'fore', IN], [0.1, UP, 'mag', IN], [0.16, UP, 'mag', HAND], [0.24, UP, 'clear', HAND], [0.32, UP, 'pouch', GONE], [0.4, UP, 'pouch', HAND], [0.48, UP, 'clear', HAND], [0.55, plus(UP, 0, 0.02, 0, -0.05), 'mag', IN], [0.68, CANT, 'bolt', IN], [0.75, plus(CANT, 0, 0.01, -0.04, -0.08), 'back', IN], [0.82, CANT, 'bolt', IN], [1, REST, 'fore', IN]], cues: [[0.16, 'reload_out', 0.5, 0.94], [0.53, 'reload_in', 0.55, 0.95], [0.72, 'bolt', 0.55, 0.94]] },
  // Stuck round: slap the magazine, rack it out. Or roll the port down and rack twice.
  { keys: [[0, REST, 'fore', IN], [0.14, UP, 'clear', IN], [0.22, plus(UP, 0, 0.03, 0, -0.05), 'base', IN], [0.42, CANT, 'bolt', IN], [0.6, plus(CANT, 0.01, 0, -0.045, -0.08, 0, 0.15), 'back', IN], [0.7, CANT, 'bolt', IN], [1, REST, 'fore', IN]], cues: [[0.22, 'reload_in', 0.5, 1.4], [0.55, 'bolt', 0.6, 0.95]] },
  { keys: [[0, REST, 'fore', IN], [0.24, plus(CANT, 0, 0, 0, 0, 0, 0.35), 'bolt', IN], [0.38, plus(CANT, 0, 0, -0.04, -0.05, 0, 0.35), 'back', IN], [0.48, plus(CANT, 0, 0, 0, 0, 0, 0.35), 'bolt', IN], [0.6, plus(CANT, 0, 0.01, -0.05, -0.08, 0, 0.45), 'back', IN], [0.7, CANT, 'bolt', IN], [1, REST, 'fore', IN]], cues: [[0.34, 'bolt', 0.45, 1.1], [0.56, 'bolt', 0.6, 0.95]] },
];
const PT = [-0.03, 0.045, -0.05, -0.32, -0.1, -0.4], PU = [-0.02, 0.05, -0.06, -0.5, 0.05, -0.1], PF = [-0.04, 0.03, -0.05, -0.1, -0.25, -0.8];
const pistolSwap = (g: readonly number[], drop: boolean, rate: number): Take => ({
  keys: [[0, REST, 'fore', IN], [0.12, g, 'pouch', IN], [0.2, g, 'pouch', drop ? FALL : HAND], [0.36, g, 'pouch', HAND], [0.54, g, 'clear', HAND], [0.62, plus(g, 0, 0.02, 0, -0.06), 'mag', IN], [0.74, g, 'mag', IN], [1, REST, 'fore', IN]],
  cues: [[0.18, 'reload_out', 0.45, 1.3 * rate], [0.6, 'reload_in', 0.5, 1.25 * rate]],
});
const pistolEmpty = (g: readonly number[], rack: boolean, rate: number): Take => ({
  keys: [[0, REST, 'fore', IN], [0.08, g, 'pouch', IN], [0.14, g, 'pouch', FALL], [0.3, g, 'pouch', HAND], [0.45, g, 'clear', HAND], [0.53, plus(g, 0, 0.02, 0, -0.06), 'mag', IN], [0.68, PU, rack ? 'bolt' : 'side', IN], [0.76, plus(PU, 0, 0, rack ? -0.03 : 0, -0.08), rack ? 'back' : 'side', IN], [0.84, PU, rack ? 'bolt' : 'side', IN], [1, REST, 'fore', IN]],
  cues: [[0.12, 'reload_out', 0.45, 1.3 * rate], [0.51, 'reload_in', 0.5, 1.25 * rate], [0.75, 'bolt', 0.45, 1.35 * rate]],
});
const pistolClear = (g: readonly number[], twice: boolean): Take => ({
  keys: [[0, REST, 'fore', IN], [0.16, g, twice ? 'bolt' : 'base', IN], [0.28, plus(g, 0, 0.02, 0), twice ? 'back' : 'base', IN], [0.44, PU, 'bolt', IN], [0.6, plus(PU, 0, 0, -0.04, -0.1, 0, 0.3), 'back', IN], [0.7, PU, 'bolt', IN], [1, REST, 'fore', IN]],
  cues: [[0.24, twice ? 'bolt' : 'reload_in', 0.45, 1.4], [0.56, 'bolt', 0.5, 1.3]],
});
const PISTOL: Take[] = [pistolSwap(PT, true, 1), pistolSwap(PU, true, 1.05), pistolSwap(PF, true, 0.95), pistolEmpty(PT, true, 1), pistolEmpty(PU, false, 1.05), pistolEmpty(PF, true, 0.95), pistolClear(PT, false), pistolClear(PF, true)];
/** Belly up for feeding shells: three slightly different leans. */
const FEED = [[-0.07, 0.11, 0.02, -0.3, -0.12, 0.75], [-0.06, 0.12, 0.01, -0.42, 0, 0.5], [-0.085, 0.105, 0.03, -0.2, -0.22, 0.95]];

const PLACES: Record<Place, (g: GunPoints, o: number[]) => void> = {
  fore: (g, o) => { o[0] = g.foregrip[0]; o[1] = g.foregrip[1]; o[2] = g.foregrip[2]; },
  mag: (g, o) => { o[0] = g.mag[0]; o[1] = g.mag[1] - 0.03; o[2] = g.mag[2]; },
  base: (g, o) => { o[0] = g.mag[0]; o[1] = g.mag[1] - 0.075; o[2] = g.mag[2]; },
  clear: (g, o) => { o[0] = g.mag[0] - 0.03; o[1] = g.mag[1] - 0.19; o[2] = g.mag[2] - 0.03; },
  pouch: (g, o) => { o[0] = g.mag[0] - 0.12; o[1] = g.mag[1] - 0.36; o[2] = g.mag[2] - 0.16; },
  bolt: (g, o) => { o[0] = g.rack[0] - 0.006; o[1] = g.rack[1] + 0.018; o[2] = g.rack[2]; },
  back: (g, o) => { o[0] = g.rack[0] - 0.006; o[1] = g.rack[1] + 0.018; o[2] = g.rack[2] - g.throw; },
  side: (g, o) => { o[0] = -0.035; o[1] = g.eject[1] - 0.01; o[2] = g.eject[2] - 0.03; },
  port: (g, o) => { o[0] = -0.1; o[1] = g.eject[1] - 0.02; o[2] = g.eject[2] - 0.03; },
  belt: (g, o) => { o[0] = -0.09; o[1] = -0.26; o[2] = g.eject[2] - 0.12; },
};
const A = [0, 0, 0], B = [0, 0, 0];

/** The result of a frame: gun offset, hand and magazine in gun space. */
/** `over`: how far the hand is turned palm down over the top, to rack a handle or slide. */
export interface Beat { gun: number[]; hand: number[]; mag: number[]; magOut: boolean; rack: number; over: number }
export const newBeat = (): Beat => ({ gun: [0, 0, 0, 0, 0, 0], hand: [0, 0, 0], mag: [0, 0, 0], magOut: false, rack: 0, over: 0 });

const takeOf = (w: WeaponDef, act: number): Take => (w.key === 'pistol' ? PISTOL : RIFLE)[clamp(act - 1, 0, 7)];

/** Where everything is `u` (0 to 1) of the way through `act`. */
export function playTake(w: WeaponDef, act: number, u: number, seconds: number, at: GunPoints, o: Beat): void {
  o.mag.fill(0); o.magOut = false; o.rack = o.over = 0;
  if (w.shell) { feed(w, act, u, seconds, at, o); return; }
  const { keys } = takeOf(w, act);
  let i = 0;
  while (i < keys.length - 2 && u >= keys[i + 1][0]) i++;
  const a = keys[i], b = keys[i + 1], t = smooth(clamp((u - a[0]) / (b[0] - a[0]), 0, 1));
  for (let k = 0; k < 6; k++) o.gun[k] = a[1][k] + (b[1][k] - a[1][k]) * t;
  PLACES[a[2]](at, A); PLACES[b[2]](at, B);
  for (let k = 0; k < 3; k++) o.hand[k] = A[k] + (B[k] - A[k]) * t;
  const oa = a[2] === 'bolt' || a[2] === 'back' ? 1 : 0, ob = b[2] === 'bolt' || b[2] === 'back' ? 1 : 0;
  o.over = oa + (ob - oa) * t;
  // The handle and bolt follow the hand back, and run home by themselves.
  o.rack = b[2] === 'back' ? t : a[2] === 'back' ? Math.max(0, 1 - t * 4) : 0;
  if (a[3] === HAND) { o.mag[0] = o.hand[0] - at.mag[0]; o.mag[1] = o.hand[1] - at.mag[1] + 0.03; o.mag[2] = o.hand[2] - at.mag[2]; }
  else if (a[3] === FALL) { const s = (u - a[0]) * seconds; o.mag[0] = 0.12 * s; o.mag[1] = -0.35 * s - 4.9 * s * s; o.magOut = o.mag[1] < -0.8; }
  else if (a[3] === GONE) o.magOut = true;
}
/** One shell after another, then the fore-end if the chamber was empty. */
function feed(w: WeaponDef, act: number, u: number, seconds: number, at: GunPoints, o: Beat): void {
  const clear = act >= Act.CLEAR, empty = act >= Act.EMPTY && !clear, lean = FEED[clear ? act - Act.CLEAR : (act - 1) % 3];
  const inn = smooth(u * seconds / 0.22), out = smooth((1 - u) * seconds / 0.3), k = Math.min(inn, out);
  for (let i = 0; i < 6; i++) o.gun[i] = lean[i] * k * (clear ? 0.5 : 1);
  PLACES.fore(at, B);
  if (clear) { o.rack = Math.max(Math.sin(clamp((u - 0.2) / 0.22, 0, 1) * Math.PI) * (act === Act.CLEAR ? 0.4 : 1), Math.sin(clamp((u - 0.5) / 0.26, 0, 1) * Math.PI)); for (let i = 0; i < 3; i++) o.hand[i] = B[i]; o.hand[2] -= o.rack * 0.085; return; }
  const n = shells(w, act, seconds), tail = seconds * (tailOf(w, act) / (tailOf(w, act) + n * w.shell)), each = (seconds - tail) / Math.max(1, n), s = u * seconds, feeding = s < seconds - tail;
  const phase = (s % each) / each;
  // Belt, port, push.
  A[0] = at.eject[0] * 0.4; A[1] = at.foregrip[1] - 0.045; A[2] = at.eject[2] + 0.02 + 0.05 * smooth((phase - 0.65) / 0.3);
  const away = feeding ? 1 - smooth(phase / 0.55) : 0, home = feeding ? smooth(s / 0.15) : 1 - smooth((s - (seconds - tail)) / 0.25);
  PLACES.belt(at, o.hand);
  for (let i = 0; i < 3; i++) { const p = A[i] + (o.hand[i] - A[i]) * away; o.hand[i] = B[i] + (p - B[i]) * home; }
  if (empty && !feeding) { const r = clamp((s - (seconds - tail) - 0.3) / 0.4, 0, 1); o.rack = Math.sin(r * Math.PI); o.hand[2] -= o.rack * 0.085; }
}
const tailOf = (w: WeaponDef, act: number): number => (act >= Act.EMPTY ? w.reloadEmpty : w.reload);
/** How many shells a reload of this length holds (one-armed reloads take twice as long). */
const shells = (w: WeaponDef, act: number, seconds: number): number => {
  const n = (seconds - tailOf(w, act)) / w.shell, slow = seconds / GUN.oneArmReload;
  return n > w.mag + 0.5 ? Math.round((slow - tailOf(w, act)) / w.shell) : Math.max(1, Math.round(n));
};

/** Play the sounds whose moment lies between two points of a take. */
export function cues(w: WeaponDef, act: number, from: number, to: number, seconds: number, play: (name: string, volume: number, rate: number) => void): void {
  if (!w.shell) { for (const [u, name, v, r] of takeOf(w, act).cues) if (u > from && u <= to) play(name, v, r); return; }
  if (act >= Act.CLEAR) { if (from < 0.55 && to >= 0.55) play('pump', 0.55, 1); return; }
  const n = shells(w, act, seconds), tail = seconds * (tailOf(w, act) / (tailOf(w, act) + n * w.shell)), each = (seconds - tail) / n;
  for (let k = 0; k < n; k++) { const u = ((k + 0.72) * each) / seconds; if (u > from && u <= to) play('reload_in', 0.4, 1.25 + (k % 3) * 0.05); }
  if (act >= Act.EMPTY) { const u = (seconds - tail + 0.42) / seconds; if (u > from && u <= to) play('pump', 0.5, 1); }
}
