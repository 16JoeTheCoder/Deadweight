// What a robot looks like, from nothing but its name: the same in every run and on every screen. Packed into one number, so it travels and saves for free.

export interface Look { /** One of 8 paints, 5 accents, 3 faceplates, 4 kits. */ paint: number; accent: number; face: number; kit: number; /** 0 to 99 on the back and shoulder. */ number: number; /** 0 new to 3 battered. */ wear: number }
/** Chosen so that the crew of a truck share neither paint nor number. */
const SALT = 680;
export function lookFor(name: string): number {
  let h = 0x811c9dc5 ^ SALT;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193);
  const take = (n: number): number => { h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h ^= h >>> 13; return (h >>> 0) % n; };
  return pack({ paint: take(8), accent: take(5), face: take(3), kit: take(4), number: take(100), wear: take(4) });
}
export const pack = (l: Look): number => l.paint | (l.accent << 3) | (l.face << 6) | (l.kit << 8) | (l.wear << 10) | (l.number << 12);
export const unpack = (n: number): Look => ({ paint: n & 7, accent: (n >> 3) & 7, face: (n >> 6) & 3, kit: (n >> 8) & 3, wear: (n >> 10) & 3, number: (n >> 12) & 127 });
export const isLook = (n: unknown): n is number => { if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n >= 1 << 19) return false; const l = unpack(n); return l.accent < 5 && l.face < 3 && l.number < 100; };
