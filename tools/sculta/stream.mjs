// Models that are streamed on the way: landmarks, stations and roadside things. Run from the repo root:
//   node tools/sculta/stream.mjs [names,separated] [--preview dir]
// Writes client/public/assets/stream/<pack>/<name>.<hash>.glb and the list of them, client/src/stream-list.ts.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { packSmall, preview, solids } from './kit.mjs';
import { ART } from '../../shared/gen/stream-art.ts';
import { MODELS, code } from './stream/models.mjs';
import { DESERT } from './stream/desert.mjs';
import { EUROPE } from './stream/europe.mjs';
import { FAR } from './stream/far.mjs';
import { MATS } from '../../client/src/stream-mats.ts';

const args = process.argv.slice(2), dir = args.includes('--preview') ? args[args.indexOf('--preview') + 1] : '', only = args[0] && !args[0].startsWith('--') ? args[0].split(',') : null;
const OUT = 'client/public/assets/stream', LIST = 'client/src/stream-list.ts', names = Object.keys(MATS);
const was = fs.existsSync(LIST) ? JSON.parse(/= (\{[\s\S]*\}) as/.exec(fs.readFileSync(LIST, 'utf8'))[1]) : {};
for (const [name, make] of Object.entries({ ...MODELS, ...DESERT, ...EUROPE, ...FAR })) {
  if (only && !only.includes(name)) continue;
  const groups = make(), out = {};
  for (const [part, shapes] of Object.entries(groups)) {
    const script = code(shapes);
    // Turned so that the game's own reader ends with x away from the road, y up, z along it.
    out[part] = Object.values(await solids(script)).flat().map((t) => ({ ...t, p: t.p.map(([a, b, c]) => [-c, b, a]) }));
    if (dir) preview(script, path.join(dir, `${name}-${part}.png`), 'iso', 900);
  }
  const tmp = `${OUT}/${name}.tmp`; fs.mkdirSync(`${OUT}/${ART[name].pack}`, { recursive: true });
  // A corner carries the number of its material; what that looks like is the game's to know.
  const counts = packSmall(tmp, out, (t) => { const i = names.indexOf(t.mat); if (i < 0) throw new Error(`${name}: no material ${t.mat}`); return i; });
  const bytes = fs.readFileSync(tmp), hash = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 8), file = `${ART[name].pack}/${name}.${hash}.glb`;
  fs.renameSync(tmp, `${OUT}/${file}`);
  if (was[name] && was[name].file !== file && fs.existsSync(`${OUT}/${was[name].file}`)) fs.unlinkSync(`${OUT}/${was[name].file}`);
  was[name] = { file, bytes: bytes.length };
  console.log(name.padEnd(16), JSON.stringify(counts), `${(bytes.length / 1024).toFixed(0)} KB`);
}
fs.writeFileSync(LIST, `// Written by tools/sculta/stream.mjs. File names carry a hash of their content, so a cached one is never stale.\nexport const STREAM = ${JSON.stringify(was, null, 1)} as Record<string, { file: string; bytes: number }>;\n`);
