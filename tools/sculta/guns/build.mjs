// Builds every gun part into client/public/assets/guns/parts.glb, full and far versions. From the repo root: node tools/sculta/guns/build.mjs
// Then node tools/late.mjs, which cuts the file in two.
import { BOLTS, FLAT, PARTS } from '../../../shared/parts.ts';
import { pack, solids } from '../kit.mjs';
import * as ak from './ak.mjs';
import * as ar from './ar.mjs';
import { quality, script } from './lib.mjs';
import * as ot from './others.mjs';
import * as pi from './pistol.mjs';
import * as sh from './shared.mjs';

const books = { ar, ak, pi, ot, sh };
/** Finish classes the shader knows, by material name. Steps of 32 in the vertex alpha, the low bits hold edge wear. */
const FINISH = { alu: 0, steel: 1, bright: 2, brass: 2, poly: 3, tan: 3, olive: 0, wood: 4, rubber: 5, glass: 6, lens: 7 };

/** Narrow faces between two broad ones are the chamfers: that is where finish rubs off. */
function wear(tris) {
  for (const t of tris) {
    const [a, b, c] = t.p, d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), e = [d(a, b), d(b, c), d(c, a)], s = (e[0] + e[1] + e[2]) / 2, area = Math.sqrt(Math.max(0, s * (s - e[0]) * (s - e[1]) * (s - e[2]))), thin = (2 * area) / Math.max(...e);
    t.edge = Math.max(...e) > 0.004 && thin < 0.0019 ? 1 - thin / 0.0019 * 0.5 : 0;
  }
  return tris;
}
const groups = {}, models = [...new Set([...PARTS.map((p) => p.model), ...Object.values(BOLTS), ...Object.values(FLAT)])];
for (const model of models) {
  const [book, name] = model.split('.'), make = books[book]?.[name];
  if (!make) throw new Error(`No model ${model}`);
  for (const full of [true, false]) {
    quality(full);
    const tris = Object.values(await solids(script(make()))).flat();
    for (const t of tris) t.finish = FINISH[t.mat] ?? 0;
    groups[full ? model : `${model}.far`] = full ? wear(tris) : tris;
  }
}
const n = await pack('client/public/assets/guns/parts.glb', groups, (t) => [...t.color.map((v) => Math.sqrt(v)), (t.finish * 32 + Math.round((t.edge ?? 0) * 31)) / 255], 28, true);
const sum = (f) => Object.entries(n).filter(([k]) => k.endsWith('.far') === f).reduce((a, [, v]) => a + v, 0);
console.log(`${models.length} models, ${sum(false)} triangles full, ${sum(true)} far`);
