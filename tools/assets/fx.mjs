// Builds client/public/assets/fx/atlas.png (4x4 cells of 256 px) and tile.png. Needs ffmpeg on PATH.
// Run from the repo root: node tools/assets/fx.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PACK = path.join(ROOT, 'kenney_particle-pack');
const OUT = path.join(ROOT, 'client/public/assets/fx');
const CELL = 256, MARGIN = 2, INNER = CELL - 2 * MARGIN, SIZE = 4 * CELL;

// ---------- PNG ----------
const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (b) => { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
// channels: 1 = greyscale, 2 = greyscale + alpha. Adaptive (min-sum) row filtering keeps files small.
function writePng(file, w, h, ch, data) {
  const chunk = (type, d) => {
    const b = Buffer.alloc(12 + d.length);
    b.writeUInt32BE(d.length, 0);
    b.write(type, 4);
    d.copy(b, 8);
    b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length);
    return b;
  };
  const stride = w * ch;
  const raw = Buffer.alloc((stride + 1) * h);
  const paeth = (a, b, c) => {
    const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  for (let y = 0; y < h; y++) {
    let best, bestSum = Infinity, bestType = 0;
    for (let type = 0; type < 5; type++) {
      const row = Buffer.alloc(stride);
      let sum = 0;
      for (let x = 0; x < stride; x++) {
        const i = y * stride + x;
        const a = x >= ch ? data[i - ch] : 0, b = y ? data[i - stride] : 0, c = x >= ch && y ? data[i - stride - ch] : 0;
        row[x] = data[i] - [0, a, b, (a + b) >> 1, paeth(a, b, c)][type];
        sum += row[x] < 128 ? row[x] : 256 - row[x];
      }
      if (sum < bestSum) [best, bestSum, bestType] = [row, sum, type];
    }
    raw[y * (stride + 1)] = bestType;
    best.copy(raw, y * (stride + 1) + 1);
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  head[9] = ch === 2 ? 4 : 0;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
}

// ---------- cells: { l: luminance 0..1, a: alpha 0..1 }, INNER x INNER ----------
const clamp = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const paint = (fn) => {
  const l = new Float32Array(INNER * INNER), a = new Float32Array(INNER * INNER);
  for (let y = 0; y < INNER; y++) for (let x = 0; x < INNER; x++) {
    [l[y * INNER + x], a[y * INNER + x]] = fn(x + 0.5, y + 0.5);
  }
  return { l, a };
};
function sprite(name, filter = `scale=${INNER}:${INNER}:flags=area`) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', path.join(PACK, 'PNG (Transparent)', `${name}.png`),
    '-vf', `format=rgba,${filter}`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`${name}: ${r.stderr}`);
  return r.stdout;
}
function kenneyCell(name) {
  const p = sprite(name);
  // Fade anything that reaches the inner border so no sprite shows a hard cut.
  return paint((x, y) => {
    const i = (Math.floor(y) * INNER + Math.floor(x)) * 4;
    const edge = smooth(0, 5, Math.min(x, y, INNER - x, INNER - y));
    return [(0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2]) / 255, (p[i + 3] / 255) * edge];
  });
}
// trace_01 cropped to its streak and stretched: runs along V (image vertical) over the whole cell.
function traceCell() {
  const src = sprite('trace_01', 'scale=512:512'), S = 512;
  let x0 = S, x1 = 0, y0 = S, y1 = 0;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (src[(y * S + x) * 4 + 3] > 8) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  // Average the brightest column profile over the middle of the streak for a clean cross-section.
  const vertical = y1 - y0 >= x1 - x0;
  const at = (u, v) => src[((vertical ? v : u) * S + (vertical ? u : v)) * 4 + 3] / 255;
  const [u0, u1, v0, v1] = vertical ? [x0, x1, y0, y1] : [y0, y1, x0, x1];
  const profile = [];
  for (let u = u0; u <= u1; u++) {
    let m = 0;
    for (let v = v0; v <= v1; v++) m = Math.max(m, at(u, v));
    profile.push(m);
  }
  const top = Math.max(...profile);
  const half = 28; // streak half-width in the cell, px
  return paint((x, y) => {
    const t = (x - INNER / 2) / half; // -1..1
    if (Math.abs(t) >= 1) return [1, 0];
    const k = ((t + 1) / 2) * (profile.length - 1), i = Math.floor(k);
    const across = (profile[i] + (profile[Math.min(i + 1, profile.length - 1)] - profile[i]) * (k - i)) / top;
    const glow = Math.exp(-t * t * 5) * (1 - t * t);
    const along = smooth(0, 70, y) * smooth(0, 24, INNER - y);
    return [1, clamp(Math.max(across * 0.9, glow)) * along];
  });
}

let seed = 1;
const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
// Periodic value noise in [0,1]; `n` lattice cells across `size` pixels.
function noise(n, size) {
  const g = Array.from({ length: n * n }, rand);
  const at = (i, j) => g[(((j % n) + n) % n) * n + (((i % n) + n) % n)];
  return (x, y) => {
    const u = (x / size) * n, v = (y / size) * n, i = Math.floor(u), j = Math.floor(v);
    const fx = smooth(0, 1, u - i), fy = smooth(0, 1, v - j);
    return (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy;
  };
}

// Bullet hole: dark pit, pale chipped crater with a ragged edge, a few hairline cracks.
function bulletHole(s, pit, rim, cracks) {
  seed = s;
  const rough = noise(9, INNER), fine = noise(40, INNER), chips = noise(18, INNER);
  const rays = Array.from({ length: cracks }, (_, i) => ({
    a: ((i + rand() * 0.7) / cracks) * Math.PI * 2, len: rim * (1.15 + rand() * 0.45), w: 2.2 + rand() * 2,
  }));
  return paint((x, y) => {
    const dx = x - INNER / 2, dy = y - INNER / 2, r = Math.hypot(dx, dy), th = Math.atan2(dy, dx);
    const jag = (rough(x, y) - 0.5) * 2, grit = fine(x, y) - 0.5;
    const rPit = pit * (1 + 0.28 * jag) + 7 * grit;
    const rRim = rim * (1 + 0.55 * jag) + 14 * grit + 16 * (chips(x, y) - 0.5);
    let l = 0, a = 0;
    const layer = (nl, na) => {
      const out = na + a * (1 - na);
      if (out > 0) l = (nl * na + l * a * (1 - na)) / out;
      a = out;
    };
    // faint dust halo
    layer(0.3, 0.28 * smooth(rim * 1.7, rim * 0.8, r) * (0.5 + chips(x, y)) * smooth(INNER / 2, INNER / 2 - 12, r));
    for (const c of rays) {
      let d = Math.atan2(Math.sin(th - c.a - 0.04 * grit), Math.cos(th - c.a - 0.04 * grit));
      const off = Math.abs(d) * r, taper = 1 - r / c.len;
      if (taper > 0) layer(0.14, 0.85 * smooth(c.w * taper + 1, c.w * taper * 0.3, off));
    }
    // chipped crater: lit on the lower lip, shaded on the upper one
    const lit = 0.64 + 0.24 * (dy / rim) + 0.14 * grit + 0.12 * (chips(x, y) - 0.5);
    layer(clamp(lit), 0.95 * smooth(rRim + 2.5, rRim - 2.5, r));
    layer(0.3 + 0.2 * grit, 0.8 * smooth(rPit * 1.55, rPit * 1.1, r));
    layer(clamp(0.05 + 0.1 * grit), smooth(rPit + 2, rPit - 2, r));
    return [l, clamp(a)];
  });
}
const softSquare = () => paint((x, y) => [1, smooth(0, 14, Math.min(x, INNER - x)) * smooth(0, 14, Math.min(y, INNER - y))]);

// ---------- atlas ----------
const cells = [
  ...['muzzle_01', 'muzzle_03', 'muzzle_05', 'smoke_04', 'smoke_07', 'dirt_01', 'dirt_02', 'dirt_03', 'scorch_01', 'spark_05'].map(kenneyCell),
  traceCell(),
  kenneyCell('circle_05'),
  bulletHole(11, 27, 62, 4),
  bulletHole(29, 22, 74, 6),
  kenneyCell('star_06'),
  softSquare(),
];
const atlas = Buffer.alloc(SIZE * SIZE * 2);
for (let i = 0; i < SIZE * SIZE; i++) atlas[i * 2] = 255; // transparent white: no dark fringes when filtered
cells.forEach((c, n) => {
  const ox = (n % 4) * CELL + MARGIN, oy = Math.floor(n / 4) * CELL + MARGIN;
  for (let y = 0; y < INNER; y++) for (let x = 0; x < INNER; x++) {
    const s = y * INNER + x, d = ((oy + y) * SIZE + ox + x) * 2;
    const a = Math.round(c.a[s] * 255);
    atlas[d] = a ? Math.round(c.l[s] * 255) : 255;
    atlas[d + 1] = a;
  }
});

// ---------- seamless plaster / sand grain ----------
function tile() {
  const N = 256;
  seed = 4242;
  const octaves = [[4, 0.3], [8, 0.3], [16, 0.35], [32, 0.45], [64, 0.55], [128, 0.6]].map(([n, w]) => [noise(n, N), w]);
  const v = new Float64Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    v[y * N + x] = octaves.reduce((s, [f, w]) => s + (f(x, y) - 0.5) * w, 0) + (rand() - 0.5) * 0.35;
  }
  for (let k = 0; k < 450; k++) { // pits and pale grains
    const x = Math.floor(rand() * N), y = Math.floor(rand() * N), d = rand() < 0.7 ? -0.45 : 0.3;
    for (const [dx, dy, w] of [[0, 0, 1], [1, 0, 0.6], [0, 1, 0.6], [1, 1, 0.3]]) {
      v[((y + dy) % N) * N + ((x + dx) % N)] += d * w * (0.4 + 0.6 * rand());
    }
  }
  const mean = v.reduce((s, q) => s + q, 0) / v.length;
  const sd = Math.sqrt(v.reduce((s, q) => s + (q - mean) ** 2, 0) / v.length);
  return Buffer.from(Uint8Array.from(v, (q) => Math.round(clamp(0.85 + ((q - mean) / sd) * 0.045) * 255)));
}

fs.mkdirSync(OUT, { recursive: true });
writePng(path.join(OUT, 'atlas.png'), SIZE, SIZE, 2, atlas);
writePng(path.join(OUT, 'tile.png'), 256, 256, 1, tile());
fs.copyFileSync(path.join(PACK, 'License.txt'), path.join(OUT, 'LICENSE.txt'));
for (const f of ['atlas.png', 'tile.png']) console.log(f, `${(fs.statSync(path.join(OUT, f)).size / 1024).toFixed(0)} KiB`);
