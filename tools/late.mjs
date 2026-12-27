// Moves what nobody needs at the first screen out of the first download: node tools/late.mjs, from the repo root,
// after anything that writes these files (guns/build.mjs, voice/build.py, assets/sfx.mjs, art of the dead).
// Writes client/public/assets/stream/late/<name>-<hash>.<ext> and the list of them, client/src/late-list.ts. The game fetches them in late.ts.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { STOCK, walk } from '../shared/gunsmith.ts';
import { BOLTS, FLAT } from '../shared/parts.ts';

const ASSETS = 'client/public/assets', OUT = `${ASSETS}/stream/late`, LIST = 'client/src/late-list.ts';
/** In the order they are fetched. Guns first: the bench and a saved loadout want them soonest. */
const MOVE = ['dead/zombie-mid.glb', 'dead/yoke-mid.glb', 'dead/trawler-far.glb', 'dead/landslide-far.glb', 'dead/howler-mid.glb', 'dead/howler-far.glb', 'dead/tailgater-mid.glb', 'dead/tailgater-far.glb', 'sfx/ambience.mp3',
  ...['0-veteran', '1-rookie', '2-nervous', '3-showoff', '4-polite', '5-mechanic'].map((n) => `voice/${n}.mp3`)];
const was = fs.existsSync(LIST) ? (await import(`../${LIST}`)).LATE : {}, list = {};

function put(key, bytes) {
  const ext = path.extname(key), file = `${key.slice(0, -ext.length)}-${createHash('sha256').update(bytes).digest('hex').slice(0, 8)}${ext}`;
  if (was[key] && was[key].file !== file) fs.rmSync(`${OUT}/${was[key].file}`, { force: true });
  fs.mkdirSync(path.dirname(`${OUT}/${file}`), { recursive: true });
  fs.writeFileSync(`${OUT}/${file}`, bytes);
  list[key] = { file, bytes: bytes.length };
}
/** A new file in its old place is moved; otherwise what was moved before stays. */
function move(key) {
  const from = `${ASSETS}/${key}`;
  if (fs.existsSync(from)) { put(key, fs.readFileSync(from)); fs.rmSync(from); }
  else if (was[key] && fs.existsSync(`${OUT}/${was[key].file}`)) list[key] = was[key];
  else throw new Error(`No ${key}`);
}

/**
 * The gun file is cut in two: every far version and the near ones of the three guns everybody starts with stay, so that a gun
 * whose near parts have not come yet is drawn with its far ones. The other near parts follow.
 */
async function guns() {
  const io = new NodeIO(), whole = `${ASSETS}/guns/parts.glb`, stock = new Set();
  for (const b of STOCK) walk(b, (p) => { stock.add(p.model); if (FLAT[p.model]) stock.add(FLAT[p.model]); });
  for (const b of STOCK) if (BOLTS[b.part]) stock.add(BOLTS[b.part]);
  const keep = async (test) => {
    const doc = await io.read(whole);
    for (const node of doc.getRoot().listNodes()) {
      if (test(node.getName())) continue;
      const mesh = node.getMesh();
      for (const p of mesh.listPrimitives()) { for (const a of [...p.listAttributes(), p.getIndices()]) a.dispose(); p.dispose(); }
      mesh.dispose(); node.dispose();
    }
    return doc;
  };
  const late = await keep((n) => !n.endsWith('.far') && !stock.has(n));
  if (!late.getRoot().listNodes().length) { list['guns/rest.glb'] = was['guns/rest.glb']; return; }
  const first = await io.writeBinary(await keep((n) => n.endsWith('.far') || stock.has(n)));
  put('guns/rest.glb', Buffer.from(await io.writeBinary(late)));
  fs.writeFileSync(whole, first);
}

await guns();
for (const key of MOVE) move(key);
fs.writeFileSync(LIST, `// Written by tools/late.mjs: what is fetched after the menu is up. File names carry a hash of their content, so a cached one is never stale.\nexport const LATE: Record<string, { file: string; bytes: number }> = ${JSON.stringify(list, null, 1)};\n`);
console.log(Object.entries(list).map(([k, v]) => `${k}: ${v.bytes}`).join('\n'));
