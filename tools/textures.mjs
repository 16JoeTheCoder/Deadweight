// Makes the surface textures of the maps: node tools/textures.mjs <work folder>
// The work folder needs `npm install --ignore-scripts ktx2-encoder@0.6.0`; pictures come from Poly Haven (CC0). ffmpeg must be on the path.
// Colour is divided by its own average, so the game can paint a surface any colour; the second file holds the normal (red, green) and height with cavity (blue).
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** In the order of `L` in client/src/scenery-material.ts. The number is how much of the large blotches is taken out, so tiling does not show. */
export const SETS = [
  ['plaster', 'rough_plaster_broken', 0.55], ['paint', 'cracked_concrete_wall', 0.3], ['bricky', 'damaged_plaster', 0.2], ['mud', 'clay_block_wall', 0.5],
  ['concrete', 'concrete_wall_008', 0.6], ['stained', 'dirty_concrete', 0.2], ['sand', 'sand_03', 0.8], ['dirt', 'dry_ground_rocks', 0.7], ['asphalt', 'asphalt_02', 0.6],
  ['rusty', 'rusty_metal_02', 0.3], ['sheet', 'worn_corrugated_iron', 0.5], ['planks', 'weathered_brown_planks', 0.4], ['cliff', 'cliff_side', 0.3], ['rock', 'rock_face_03', 0.4],
  ['cloth', 'denim_fabric_03', 0.8], ['debris', 'concrete_debris', 0.6], ['brick', 'broken_brick_wall', 0.4], ['cracked', 'mud_cracked_dry_03', 0.5],
];
/** Eight characters: the server lets browsers keep files with such a name for good, so change it when the pictures change. */
const V = '20261226';
const N = 1024, work = resolve(process.argv[2] ?? '.'), out = fileURLToPath(new URL('../client/public/assets/textures/', import.meta.url));
const raw = (f, blur = 0) => execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-vf', `scale=${N}:${N}${blur ? `,scale=${blur}:${blur}:flags=area,scale=${N}:${N}:flags=bicubic` : ''}`, '-pix_fmt', 'rgba', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 26 });
const byte = (v) => Math.max(0, Math.min(255, Math.round(v)));

async function make([name, id, flat]) {
  const dir = join(work, 'src', id); mkdirSync(dir, { recursive: true });
  for (const m of ['diff', 'nor_gl', 'ao', 'disp']) {
    const f = join(dir, `${m}.jpg`);
    if (!existsSync(f)) execFileSync('curl', ['-sf', '-A', 'Mozilla/5.0 (compatible; texture-fetch)', '-o', f, `https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/${id}/${id}_${m}_1k.jpg`]);
    const [codec, w, h] = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,width,height', '-of', 'csv=p=0', f], { encoding: 'utf8' }).trim().split(',');
    if (codec !== 'mjpeg' || Number(w) !== N || Math.abs(Number(h) - N) > 4) throw new Error(`${f} is not a 1K picture`);
  }
  const { encodeToKTX2 } = await import(pathToFileURL(join(work, 'node_modules/ktx2-encoder/dist/node/index.js')).href);
  const c = raw(join(dir, 'diff.jpg')), low = raw(join(dir, 'diff.jpg'), 8), n = raw(join(dir, 'nor_gl.jpg')), ao = raw(join(dir, 'ao.jpg')), d = raw(join(dir, 'disp.jpg'));
  const mean = [0, 0, 0]; let dm = 0, dv = 0;
  for (let i = 0; i < c.length; i += 4) { for (let k = 0; k < 3; k++) mean[k] += c[i + k]; dm += d[i]; }
  for (let k = 0; k < 3; k++) mean[k] /= N * N;
  dm /= N * N; for (let i = 0; i < c.length; i += 4) dv += (d[i] - dm) ** 2; dv = Math.sqrt(dv / (N * N)) || 1;
  if (name === 'cloth') for (let i = 0; i < c.length; i += 4) for (let k = 1; k < 3; k++) { c[i + k] = c[i] * mean[k] / mean[0]; low[i + k] = low[i] * mean[k] / mean[0]; }
  const a = new Uint8Array(c.length), b = new Uint8Array(c.length);
  for (let i = 0; i < c.length; i += 4) {
    for (let k = 0; k < 3; k++) a[i + k] = byte((c[i + k] / (mean[k] + (low[i + k] - mean[k]) * flat)) * 110);
    b[i] = n[i]; b[i + 1] = n[i + 1]; b[i + 2] = byte((0.5 + (d[i] - dm) / dv * 0.17) * (0.45 + 0.55 * ao[i] / 255) * 255);
    a[i + 3] = b[i + 3] = 255;
  }
  const put = async (data, file, o) => { const k = await encodeToKTX2(new Uint8Array(4), { type: 0, generateMipmap: true, isKTX2File: true, imageDecoder: async () => ({ width: N, height: N, data }), ...o }); writeFileSync(join(out, file), k); return k.length; };
  const x = await put(a, `${name}-${V}.ktx2`, { isUASTC: false, qualityLevel: 200, compressionLevel: 3, isPerceptual: true, isSetKTX2SRGBTransferFunc: false });
  const y = await put(b, `${name}-n-${V}.ktx2`, { isUASTC: true, uastcLDRQualityLevel: 2, enableRDO: true, rdoQualityLevel: 1.6, needSupercompression: true, isPerceptual: false, isSetKTX2SRGBTransferFunc: false });
  console.log(name, id, mean.map((v) => Math.round(v)).join(), `${x >> 10} KB`, `${y >> 10} KB`);
}
if (process.argv[3]) await make(SETS.find((s) => s[0] === process.argv[3]));
else {
  mkdirSync(out, { recursive: true });
  const left = [...SETS];
  await Promise.all([0, 1, 2, 3, 4, 5].map(async () => { for (let s = left.shift(); s; s = left.shift()) await new Promise((ok, no) => spawn(process.execPath, [fileURLToPath(import.meta.url), work, s[0]], { stdio: 'inherit' }).on('exit', (e) => (e ? no(new Error(s[0])) : ok()))); }));
  const size = (n) => ((statSync(join(out, `${n}-${V}.ktx2`)).size + statSync(join(out, `${n}-n-${V}.ktx2`)).size) / 1024).toFixed(0);
  writeFileSync(join(out, 'LICENSE.txt'), `Surface textures. All from Poly Haven, licence CC0 1.0 (https://polyhaven.com/license), made from the 1K pictures by tools/textures.mjs.\n\nfile       KB    source\n${SETS.map(([n, id]) => `${n.padEnd(9)}  ${size(n).padStart(4)}  https://polyhaven.com/a/${id}`).join('\n')}\n`);
}
