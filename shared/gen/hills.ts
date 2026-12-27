// Smooth seeded noise the open land is made of. No engine trigonometry and nothing allocated: the same numbers in every browser, any number of times a tick.
export const mix = (a: number, b: number): number => {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return (h ^ (h >>> 15)) >>> 0;
};
/** -1 to 1. */
const at1 = (seed: number, i: number): number => mix(seed, i) / 2147483648 - 1;
export const at2 = (seed: number, i: number, j: number): number => mix(mix(seed, i), j) / 2147483648 - 1;
const fade = (u: number): number => u * u * u * (u * (u * 6 - 15) + 10);
/** 0 at `lo`, 1 at `hi`, without a kink. */
export const ramp = (v: number, lo: number, hi: number): number => { const u = (v - lo) / (hi - lo); return u <= 0 ? 0 : u >= 1 ? 1 : fade(u); };
export function line(seed: number, v: number): number { const i = Math.floor(v), u = fade(v - i), a = at1(seed, i); return a + (at1(seed, i + 1) - a) * u; }
export function sheet(seed: number, x: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(z), u = fade(x - i), v = fade(z - j), a = at2(seed, i, j), b = at2(seed, i + 1, j), c = at2(seed, i, j + 1), d = at2(seed, i + 1, j + 1);
  const p = a + (b - a) * u, q = c + (d - c) * u;
  return p + (q - p) * v;
}
