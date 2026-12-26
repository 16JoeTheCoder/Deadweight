// node build.mjs <Deadweight clone> <node_modules>   (Linux terminal, Node 22)
import fs from 'node:fs';
import path from 'node:path';
const [repo, nm] = [path.resolve(process.argv[2]), path.resolve(process.argv[3])];
const here = import.meta.dirname, out = path.join(here, '..');
const esbuild = await import(`${nm}/esbuild/lib/main.js`);
const stubs = { name: 'stubs', setup(b) {
  b.onResolve({ filter: /^@babylonjs|\/stage(\.ts)?$/ }, () => ({ path: path.join(here, 'stub.js') }));
  b.onResolve({ filter: /^\.\.\/repo\// }, (a) => ({ path: path.join(repo, a.path.slice(8)) }));
  b.onResolve({ filter: /^@shared\// }, (a) => ({ path: path.join(repo, 'shared', a.path.slice(8) + '.ts') }));
} };
const entry = `export { MODULES } from './modules.js'; export { writeGlb } from './glb.js'; export { captured } from './stub.js'; export { buildPickup } from '../repo/client/src/pickup.ts'; export { TRUCK_SCALE } from '@shared/truck';`;
const tmp = `/tmp/truck-bundle-${process.pid}.mjs`;
await esbuild.build({ stdin: { contents: entry, resolveDir: here }, bundle: true, format: 'esm', platform: 'node', outfile: tmp, plugins: [stubs], logLevel: 'warning' });
const { MODULES, writeGlb, captured, buildPickup, TRUCK_SCALE } = await import(tmp);
// the truck, only as a backdrop for the viewer
buildPickup({ scene: {}, solid: {}, glass: {}, shadows: { addShadowCaster() {}, removeShadowCaster() {} } });
const truck = captured.filter((m) => m.data && m.name !== 'pickup-far' && !/mirror/.test(m.name)).map((m) => ({
  name: m.name, pos: [m.position.x, m.position.y, m.position.z], q: m.rotationQuaternion ? [m.rotationQuaternion.x, m.rotationQuaternion.y, m.rotationQuaternion.z, m.rotationQuaternion.w] : [0, 0, 0, 1],
  glass: /glass|screen|rear/.test(m.name), p: Array.from(m.data.positions), n: Array.from(m.data.normals), c: m.data.colors ? Array.from(m.data.colors) : null, i: Array.from(m.data.indices) }));
const report = { scale: TRUCK_SCALE, modules: [] };
for (const m of MODULES) {
  const r = { id: m.id, name: m.name, mount: m.mount, at: m.at };
  for (const lod of ['near', 'far']) {
    const parts = m.build(lod === 'far').filter((p) => lod === 'near' || !p.o.state || p.o.state === 'fx');
    r[lod] = writeGlb(`${out}/assets/${m.id}-${lod}.glb`, parts, { mount: m.mount, at: m.at });
    if (lod === 'near') r.nodes = parts.map((p) => p.name);
  }
  report.modules.push(r);
}
fs.writeFileSync(`${out}/assets/report.json`, JSON.stringify(report, null, 1));
console.table(report.modules.map((r) => ({ id: r.id, nearTris: r.near.tris, nearKB: (r.near.bytes / 1024) | 0, farTris: r.far.tris, farKB: (r.far.bytes / 1024) | 0 })));
// viewer
const app = (await esbuild.build({ entryPoints: [`${here}/viewer.js`], bundle: true, minify: true, format: 'iife', write: false, nodePaths: [nm] })).outputFiles[0].text;
const data = Object.fromEntries(MODULES.flatMap((m) => ['near', 'far'].map((l) => [`${m.id}-${l}`, fs.readFileSync(`${out}/assets/${m.id}-${l}.glb`).toString('base64')])));
const round = (k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);
const blob = JSON.stringify({ report, data, truck }, round).replace(/</g, '\\u003c');
const html = fs.readFileSync(`${here}/viewer.html`, 'utf8').replace('/*DATA*/', () => blob).replace('/*APP*/', () => app.replace(/<\/script/g, '<\\/script'));
fs.writeFileSync(`${out}/viewer/deadweight-truck.html`, html);
console.log('viewer', (html.length / 1e6).toFixed(2), 'MB');
