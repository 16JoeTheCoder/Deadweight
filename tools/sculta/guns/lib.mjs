// Small vocabulary over Sculta-Pipe for gun parts. Millimetres; +X muzzle, +Y left, +Z up; a part's origin is where it mounts.
// `HI` builds the bench and first-person model; without it bevels, slots and screws are left out for the far model.
export const COLORS = {
  alu: [0.115, 0.118, 0.125], steel: [0.075, 0.078, 0.085], bright: [0.42, 0.43, 0.45], poly: [0.05, 0.052, 0.055], tan: [0.33, 0.25, 0.155], olive: [0.13, 0.14, 0.085],
  wood: [0.25, 0.115, 0.045], rubber: [0.028, 0.028, 0.03], brass: [0.62, 0.42, 0.13], glass: [0.02, 0.05, 0.06], lens: [0.05, 0.015, 0.01],
};
let HI = true, SEGS = 1;
export const quality = (hi) => { HI = hi; SEGS = hi ? 1 : 0.28; };
export const hi = (...x) => (HI ? x : []);
export const seg = (n) => Math.max(6, Math.round(n * SEGS / 2) * 2);
const f = (v) => +v.toFixed(3);
const ccw = (p) => { let a = 0; p.forEach(([x, y], i) => { const [u, v] = p[(i + 1) % p.length]; a += x * v - u * y; }); return a > 0 ? p : [...p].reverse(); };
const poly = (p) => `[${ccw(p).map(([x, y]) => `(${f(x)},${f(y)})`).join(',')}]`;
export const bevel = (w, segs = 1) => (HI && w ? ` | bevel(sharp,${w},segs=${segs})` : '');
export const at = (x, y, z) => ` | move(${f(x)},${f(y)},${f(z)})`;
export const turn = (x, y, z) => ` | rot(${x},${y},${z})`;
/** Outline in the side view (x, z), `w` wide, centred on y. */
export const side = (p, w, y = 0) => `extrude2d(${poly(p)},${f(-w / 2)},${f(w / 2)}) | rot(90,0,0)${y ? at(0, y, 0) : ''}`;
/** Outline seen from the muzzle (y, z), from x0 to x1. */
export const along = (p, x0, x1) => `extrude2d(${poly(p)},${f(x0)},${f(x1)}) | rot(90,0,90)`;
export const box = (sx, sy, sz, x = 0, y = 0, z = 0) => `box(${f(sx)},${f(sy)},${f(sz)})${x || y || z ? at(x, y, z) : ''}`;
/** Rod along x from x0 to x1. */
export const rod = (r, x0, x1, y = 0, z = 0, n = 24) => `cyl(${f(r)},${f(x1 - x0)},segs=${seg(n)}) | rot(0,90,0)${at((x0 + x1) / 2, y, z)}`;
export const pin = (r, len, x, y, z, n = 14) => `cyl(${f(r)},${f(len)},segs=${seg(n)}) | rot(90,0,0)${at(x, y, z)}`;
export const post = (r, len, x, y, z, n = 14) => `cyl(${f(r)},${f(len)},segs=${seg(n)})${at(x, y, z)}`;
/** Turned part around the bore: [[radius, x], ...]. */
export const lathe = (p, n = 28) => {
  // The engine caps a ring profile across its hole, so turn it solid and drill it.
  const r0 = Math.min(...p.map(([r]) => r)), xs = p.map(([, x]) => x), lo = Math.min(...xs), hi1 = Math.max(...xs), turned = (q) => `revolve([${q.map(([r, x]) => `(${f(r)},${f(x)})`).join(',')}],segs=${seg(n)}) | rot(0,90,0)`;
  if (r0 <= 0) return turned(p);
  return cut(turned(p.map(([r, x]) => [r === r0 ? 0 : r, x])), rod(r0, lo - 5, hi1 + 5, 0, 0, n));
};
export const cut = (base, ...tools) => base + tools.flat().filter(Boolean).map((t) => ` | cut(${t})`).join('');
export const only = (t) => (HI ? t : null);
/** Accessory rail, top at z, with 5.3 mm slots every 10 mm. `flip` hangs it underneath. */
export function rail(x0, x1, z, flip = false) {
  const s = flip ? -1 : 1, base = along([[-7.8, z - 8 * s], [7.8, z - 8 * s], [7.8, z - 5.4 * s], [10.6, z - 3.6 * s], [10.6, z - 1.8 * s], [8.9, z], [-8.9, z], [-10.6, z - 1.8 * s], [-10.6, z - 3.6 * s], [-7.8, z - 5.4 * s]], x0, x1);
  if (!HI) return base;
  const n = Math.floor((x1 - x0 - 4) / 10), start = x0 + (x1 - x0 - (n - 1) * 10) / 2;
  return `${base} | cut([box(5.3,30,3)${` | move(${f(start)}+10*i,0,${f(z - 1.4 * s)})`} for i in range(${n})])`;
}
/** Hex-socket screw heads. */
export const screws = (list, r = 2.4) => hi(...list.map(([x, y, z]) => ['steel', `cyl(${r},3,segs=12) | cut(cyl(${f(r * 0.5)},4,segs=6)${at(0, 0, 1.5)}) | rot(${y >= 0 ? -90 : 90},0,0)${at(x, y, z)}`]));
/** Points on an arc in degrees, for curved outlines. */
export const arc = (cx, cy, r, a0, a1, n = 8) => Array.from({ length: n + 1 }, (_, i) => { const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; });
export const bez = (a, b, c, n = 8) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [0, 1].map((k) => u * u * a[k] + 2 * u * t * b[k] + t * t * c[k]); });

/** Turn a part's [material, shape] list into a script with one named solid per entry. */
export const script = (list) => `units("mm")\n${list.map(([m, code], i) => `p${i} = ${code} | mat("${m}", color=(${COLORS[m].join(',')}))`).join('\n')}\n`;
