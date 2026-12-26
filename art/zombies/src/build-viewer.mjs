import fs from 'node:fs';
import zlib from 'node:zlib';
const esbuild = await import(`${process.env.DZ_MODULES ?? new URL("../../../node_modules/", import.meta.url).pathname}esbuild/lib/main.js`);
import { REPO } from './rig.mjs';
const OUT = new URL('..', import.meta.url).pathname.replace(/\/$/, ''), A = `${OUT}/assets`;
const data = {};
const pack = (id, buf) => { data[id] = zlib.gzipSync(buf, { level: 9 }).toString('base64'); };
const info = JSON.parse(fs.readFileSync(`${OUT}/src/info.json`, 'utf8'));
for (const [key, m] of Object.entries(info.models)) {
  const rep = JSON.parse(fs.readFileSync(`${A}/${key}-report.json`, 'utf8'));
  m.tris = {}; m.lods = {};
  for (const l of ['near', 'mid', 'far']) { m.lods[l] = `${key}-${l}`; m.tris[l] = rep[l].tris; pack(`${key}-${l}`, fs.readFileSync(`${A}/${key}-${l}.glb`)); }
  if (rep.height) { m.height = rep.height; m.radius = rep.radius; }
}
pack('vat', fs.readFileSync(`${import.meta.dirname}/zombie-far.vat.bin`));
info.vat = JSON.parse(fs.readFileSync(`${import.meta.dirname}/zombie-far.vat.json`, 'utf8'));
pack('victim', fs.readFileSync(`${A}/victim.glb`));
const app = (await esbuild.build({ entryPoints: [`${OUT}/src/viewer.js`], bundle: true, minify: true, format: 'iife', write: false, nodePaths: [process.env.DZ_MODULES ?? new URL('../../../node_modules/', import.meta.url).pathname] })).outputFiles[0].text;
const blocks = Object.entries(data).map(([k, v]) => `<script type="application/octet-stream" id="${k}">${v}</script>`).join('\n') + `\n<script type="application/json" id="info">${JSON.stringify(info).replace(/</g, '\\u003c')}</script>`;
const html = fs.readFileSync(`${OUT}/src/viewer.html`, 'utf8').replace('<!--DATA-->', () => blocks).replace('/*APP*/', () => app.replace(/<\/script/g, '<\\/script'));
fs.writeFileSync(`${OUT}/viewer/deadweight-dead.html`, html);
console.log('viewer', (html.length / 1e6).toFixed(2), 'MB');
