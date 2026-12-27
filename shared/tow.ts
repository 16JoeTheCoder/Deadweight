// The tow rope: a robot hooked to the ring under a truck's tailgate, skiing behind it on its feet. Only the numbers and the pull; player.ts moves the body, so the owner's machine works it out alike.
import type { Mat } from './collide.ts';
import type { Cmd } from './contracts.ts';
import type { PlayerState } from './player.ts';
import { clamp } from './math.ts';
import { MODEL_Y, MODEL_Z, TRUCK_SCALE as S, axesOf, newAxes } from './truck.ts';
import { DT, GRAPPLE } from './tuning.ts';

export const TOW = {
  /** From where one can catch the ring, and how near to it one has to look (radians). */
  reach: 25, assist: 0.2,
  /** Longest line one skis on, what it is let out to at first, the shortest, and where one is up at the tailgate. */
  line: 10, start: 7.5, near: 1.2, climb: 2.05,
  /** W and S, metres a second; the winch takes in what is over the longest line this fast. */
  reel: 1.5, out: 3, gather: 7,
  /** Most the line pulls before the winch lets some out (m/s²), and how far it lets out before it tears. */
  yank: 34, tears: 34,
  /** Soles on the road and a back on the road (m/s²), and how much faster ones hold. */
  drag: 2.6, back: 6.5, air: 0.045,
  /** Sideways push of A and D (m/s²) and how it calms down; no further out than this (radians). */
  swing: 9.5, calm: 0.9, wide: Math.PI / 3,
  hop: 5.4,
  /** Losing this much speed at once (m/s) throws one down; the ground does it over `rough` seconds, from this speed on. */
  bump: 7, rough: 1.1, from: 11,
  /** On the back: seconds between two scrapes, and when one is up again: seconds, line, speed of the truck. */
  scrape: 30, up: 1.2, upLine: 4.5, upSpeed: 5,
  /** Below this the truck counts as standing: one walks on a slack line. */
  walk: 2.5, most: 2,
} as const;
/** How soon each ground trips a skier: 1 in `TOW.rough` seconds, 0 never. */
const TRIPS: Partial<Record<Mat, number>> = { rubble: 1, mud: 0.75, sand: 0.28, wood: 0.15 };

/** `rwho` of a robot on the ring of that truck; -1 is no target and 0 upwards somebody. */
export const towId = (truck: number): number => -2 - truck;
export const towTruck = (rwho: number): number => -2 - rwho;
export const isTowed = (rwho: number): boolean => rwho <= -2;

export interface Ring { x: number; y: number; z: number; vx: number; vy: number; vz: number; /** Where the truck points, flat. */ fx: number; fz: number }
export const newRing = (): Ring => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, fx: 0, fz: 1 });
const RY = 0.47 * S + MODEL_Y, RZ = -2.74 * S + MODEL_Z, ax = newAxes();
/** Ticks between the two looks that give the ring its speed: both ends of the wire see the same places, not the same speeds. */
export const RING_APART = 4;
/** The ring from where the truck is and where it was `RING_APART` ticks before. Both are X, Y, Z and the turn. */
export function ringOf(now: ArrayLike<number>, was: ArrayLike<number>, r: Ring): Ring {
  axesOf(was, ax);
  const x = was[0] + ax[3] * RY + ax[6] * RZ, y = was[1] + ax[4] * RY + ax[7] * RZ, z = was[2] + ax[5] * RY + ax[8] * RZ, k = 1 / (RING_APART * DT);
  axesOf(now, ax);
  r.x = now[0] + ax[3] * RY + ax[6] * RZ; r.y = now[1] + ax[4] * RY + ax[7] * RZ; r.z = now[2] + ax[5] * RY + ax[8] * RZ;
  r.vx = clamp((r.x - x) * k, -45, 45); r.vy = clamp((r.y - y) * k, -20, 20); r.vz = clamp((r.z - z) * k, -45, 45);
  const l = Math.hypot(ax[6], ax[8]) || 1; r.fx = ax[6] / l; r.fz = ax[8] / l;
  return r;
}

/** One tick of line, soles and steering on the speeds of a robot in tow. `on`: its feet or back touch the ground, `mat`. */
export function towPull(s: PlayerState, c: Cmd, r: Ring, on: boolean, mat: Mat): void {
  const dx = r.x - s.x, dy = r.y - s.y - s.height * 0.4, dz = r.z - s.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, ux = dx / d, uy = dy / d, uz = dz / d, down = s.rbit === 1;
  const going = Math.hypot(r.vx, r.vz), v = Math.hypot(s.vx, s.vz);
  // The line: W takes it in, S lets it out, and what is too long comes in by itself.
  if (c.mz > 0) s.rlen = Math.max(TOW.near, s.rlen - TOW.reel * c.mz * DT);
  else if (c.mz < 0 && s.rlen < TOW.line) s.rlen = Math.min(TOW.line, Math.max(s.rlen, Math.min(d, TOW.line)) - TOW.out * c.mz * DT);
  if (s.rlen > TOW.line) s.rlen = Math.max(TOW.line, s.rlen - TOW.gather * DT);
  if (on && v > 0.01) { const k = Math.max(0, 1 - ((down ? TOW.back : TOW.drag) + v * TOW.air) * DT / v); s.vx *= k; s.vz *= k; }
  // Out to the side like a pendulum, slower the faster it goes.
  const flat = Math.hypot(ux, uz);
  if (flat > 0.05) {
    const sx = uz / flat, sz = -ux / flat, side = (s.vx - r.vx) * sx + (s.vz - r.vz) * sz, calm = side * (1 - Math.exp(-TOW.calm * DT));
    s.vx -= sx * calm; s.vz -= sz * calm;
    if (c.mx !== 0 && !down) {
      const mine = sx * Math.cos(s.yaw) - sz * Math.sin(s.yaw) < 0 ? -c.mx : c.mx;
      // How far out already: the line against where the truck points.
      const out = Math.atan2(r.fx * uz - r.fz * ux, r.fx * ux + r.fz * uz), further = out * mine > 0 ? clamp((TOW.wide - Math.abs(out)) / 0.25, 0, 1) : 1;
      const push = (mine * TOW.swing * further * (on ? 1 : 0.4)) / (1 + going / 30);
      s.vx += sx * push * DT; s.vz += sz * push * DT;
    }
  }
  // Never further out than the line is long; a hard pull makes the winch slip instead of tearing the arm off.
  const toward = (s.vx - r.vx) * ux + (s.vy - r.vy) * uy + (s.vz - r.vz) * uz;
  if (d >= s.rlen - 0.001) {
    const want = Math.max(0, Math.min(9, (d - s.rlen) * 6) - toward), add = Math.min(want, TOW.yank * DT);
    if (want > add) s.rlen = Math.max(s.rlen, d);
    s.vx += ux * add; s.vy += Math.max(-0.1, uy * add); s.vz += uz * add;
  }
  // As fast as the truck and a swing on top, no more.
  const rx = s.vx - r.vx, rz = s.vz - r.vz, over = Math.hypot(rx, rz), most = Math.max(GRAPPLE.maxSpeed, going);
  if (over > most) { s.vx = r.vx + (rx / over) * most; s.vz = r.vz + (rz / over) * most; }
  // Bad ground shakes the feet loose; a hop over it or tarmac gives them back.
  const bad = on && !down ? (TRIPS[mat] ?? 0) * clamp((v - TOW.from) / 8, 0, 1.4) : 0;
  s.rtear = clamp(s.rtear + (bad > 0 ? bad / TOW.rough : -1.4) * DT, 0, 1);
}
