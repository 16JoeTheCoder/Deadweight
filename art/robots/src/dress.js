// Colours a built robot from the game's packed Look (shared/looks.ts): paint, accent, wear and number.
// The model stores a material code and edge wear in COLOR_0.a; this fills RGB (linear). No textures.
const PAINT = [[0.66, 0.58, 0.42], [0.35, 0.39, 0.23], [0.47, 0.48, 0.48], [0.16, 0.16, 0.17], [0.17, 0.23, 0.36], [0.5, 0.48, 0.32], [0.29, 0.33, 0.37], [0.76, 0.75, 0.71]];
const ACCENT = [[0.22, 0.52, 0.52], [0.72, 0.66, 0.34], [0.82, 0.8, 0.74], [0.32, 0.47, 0.64], [0.5, 0.62, 0.44]];
const lin = (c) => c.map((v) => v ** 2.2), mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const hash = (a, b, c) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x, y, z) => { const i = [Math.floor(x), Math.floor(y), Math.floor(z)], f = [x - i[0], y - i[1], z - i[2]].map((t) => t * t * (3 - 2 * t)); const L = (a, b, t) => a + (b - a) * t, h = (a, b, c) => hash(i[0] + a, i[1] + b, i[2] + c); return L(L(L(h(0, 0, 0), h(1, 0, 0), f[0]), L(h(0, 1, 0), h(1, 1, 0), f[0]), f[1]), L(L(h(0, 0, 1), h(1, 0, 1), f[0]), L(h(0, 1, 1), h(1, 1, 1), f[0]), f[1]), f[2]); };
export function palette(look) {
  const paint = PAINT[look.paint];
  // paint, frame, steel, bare, cloth, rubber, glow, plate, accent, lamp, ink
  return [paint, [0.17, 0.17, 0.18], [0.36, 0.37, 0.39], [0.62, 0.62, 0.64], mix([0.27, 0.24, 0.17], paint, 0.28), [0.075, 0.075, 0.08], [0.45, 0.95, 1.0],
    mix(paint, [0.95, 0.93, 0.88], 0.1), mix(ACCENT[look.accent], paint, 0.08), [1.0, 0.93, 0.74], paint.reduce((a, b) => a + b) / 3 > 0.42 ? [0.09, 0.09, 0.1] : [0.84, 0.82, 0.76]];
}
export function dress(positions, colors, look) {
  const pal = palette(look), dust = [0.52, 0.44, 0.31];
  for (let v = 0; v < colors.length / 4; v++) {
    const a = Math.round(colors[v * 4 + 3] * 255), code = a >> 4, edge = (a & 15) / 15, x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];
    let c = pal[code];
    if (code !== 6 && code !== 9 && code !== 10) {
      const big = noise(x * 9, y * 9, z * 9);
      c = c.map((k) => k * (0.9 + 0.2 * big));
      if (code === 0 || code === 7 || code === 8) {
        // Paint rubs off the edges first, then in patches.
        const rub = edge * Math.max(0, noise(x * 38, y * 38, z * 38) - 0.3) * (0.5 + look.wear * 0.4) + (noise(x * 55, y * 55, z * 55) > 0.86 - look.wear * 0.045 ? look.wear * 0.3 : 0);
        c = mix(c, pal[3], Math.min(0.9, rub));
      }
      c = mix(c, dust, Math.max(0, 1 - y / 0.6) * (0.14 + look.wear * 0.1) * (0.5 + noise(x * 25, y * 25, z * 25)));
    }
    const l = lin(c);
    colors[v * 4] = l[0]; colors[v * 4 + 1] = l[1]; colors[v * 4 + 2] = l[2];
  }
}
/** Seven-segment number as flat quads on the back plate and the right pauldron. Returns [{limb, joint, quads}]. */
export function numbers(look, pack = false) {
  const DIGITS = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f], digits = [Math.floor(look.number / 10), look.number % 10];
  const write = (size, place) => digits.flatMap((n, i) => {
    const w = size * 0.56, t = size * 0.15, x0 = (i ? 0.5 : -0.5) * size * 0.78 - w / 2, h = size / 2, s = DIGITS[n], bars = [];
    const bar = (x, y, bw, bh) => bars.push([place(x0 + x, y), place(x0 + x + bw, y), place(x0 + x + bw, y - bh), place(x0 + x, y - bh)]);
    if (s & 1) bar(0, h, w, t); if (s & 64) bar(0, t / 2, w, t); if (s & 8) bar(0, -h + t, w, t);
    if (s & 2) bar(w - t, h, t, h); if (s & 4) bar(w - t, 0, t, h); if (s & 32) bar(0, h, t, h); if (s & 16) bar(0, 0, t, h);
    return bars;
  });
  // Seen from behind, the robot's left (+X) is on the viewer's left.
  return { back: write(0.1, (x, y) => [-x, 1.345 + y, pack ? -0.2515 : -0.1475]) };
}
