// The moving frame of a long road. Everything is simulated near the origin; when the crew gets far from it, the whole world is
// moved back by whole chunks. Those steps are exact in 32-bit numbers, and chunks keep coordinates of their own, so nothing wears.
import { Move, Rope } from './contracts.ts';
import type { PlayerState } from './player.ts';

/** Metres: the length of a chunk, and the step the frame moves in. */
export const CHUNK = 128;
/** Metres from the origin at which the world is moved back. */
export const REBASE = 1024;

/** Positions on the wire: 16 bits, 200 steps a metre up to NEAR metres from the anchor, 20 steps beyond, so 558 m at most. */
const FINE = 200, COARSE = 20, NEAR = 120, KNEE = NEAR * FINE;
export const pack = (d: number): number => {
  const a = Math.abs(d), q = a <= NEAR ? Math.round(a * FINE) : Math.min(32767, KNEE + Math.round((a - NEAR) * COARSE));
  return d < 0 ? -q : q;
};
export const unpack = (q: number): number => {
  const a = Math.abs(q), d = a <= KNEE ? a / FINE : NEAR + (a - KNEE) / COARSE;
  return q < 0 ? -d : d;
};

/** Move a body and every place it remembers. Places it is not using now are left as they are. */
export function shiftState(s: PlayerState, dx: number, dz: number): void {
  const f = Math.fround;
  s.x = f(s.x + dx); s.z = f(s.z + dz);
  if (s.rope !== Rope.IDLE) { s.rx = f(s.rx + dx); s.rz = f(s.rz + dz); }
  if (s.rope !== Rope.IDLE || s.rt > 0) { s.rgx = f(s.rgx + dx); s.rgz = f(s.rgz + dz); }
  if (s.move === Move.MANTLE || (s.move === Move.CARRIED && s.on === 63)) { s.m0x = f(s.m0x + dx); s.m0z = f(s.m0z + dz); s.m1x = f(s.m1x + dx); s.m1z = f(s.m1z + dz); }
  if (s.haul) { s.hx = f(s.hx + dx); s.hz = f(s.hz + dz); }
  if (s.cgt > 0) { s.cgx = f(s.cgx + dx); s.cgz = f(s.cgz + dz); }
}
export const shiftSpot = (p: { x: number; z: number }, dx: number, dz: number): void => { p.x += dx; p.z += dz; };
