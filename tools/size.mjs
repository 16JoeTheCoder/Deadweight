// What a player downloads: the first load (client/dist without assets/stream/**), and what each track adds on the way. Run after `npm run build`.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ART, heroKinds } from '../shared/gen/stream-art.ts';
import { kitsForTrack } from '../shared/gen/tracks.ts';
const DIST = 'client/dist', LIMIT_GZ = 30.6 * 1048576, TRACK_LIMIT = 25e6;
const { STREAM } = await import('../client/src/stream-list.ts');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const gz = (f) => zlib.gzipSync(fs.readFileSync(f), { level: 9 }).length, mb = (n) => `${(n / 1e6).toFixed(2)} MB`;
let raw = 0, small = 0;
for (const f of walk(DIST)) { if (path.relative(DIST, f).startsWith(path.join('assets', 'stream'))) continue; raw += fs.statSync(f).size; small += gz(f); }
console.log(`first download: ${mb(raw)} raw, ${mb(small)} gzipped (${(small / 1048576).toFixed(2)} MiB of 30.6)`);
let bad = small > LIMIT_GZ;
for (const track of ['desert', 'europe']) {
  const heroes = new Set(kitsForTrack(track).flatMap((r) => heroKinds(r.id)));
  const names = Object.keys(ART).filter((n) => ART[n].pack === 'common' || ART[n].pack === track || heroes.has(n));
  const sum = names.reduce((a, n) => a + STREAM[n].bytes, 0), zip = names.reduce((a, n) => a + gz(`${DIST}/assets/stream/${STREAM[n].file}`), 0);
  console.log(`${track}: ${names.length} models, ${mb(sum)} raw, ${mb(zip)} gzipped`); bad ||= sum > TRACK_LIMIT;
}
if (bad) { console.error('over the limit'); process.exit(1); }
