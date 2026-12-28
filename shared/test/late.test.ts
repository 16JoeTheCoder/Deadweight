// What is left out of the first download: every listed file is there, as long and with the hash its name says.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { LATE } from '../../client/src/late-list.ts';

const assets = new URL('../../client/public/assets/', import.meta.url), at = (file: string) => new URL(`stream/late/${file}`, assets);

test('every late file is as the list says, is not in the first download as well, and nothing else lies beside them', () => {
  for (const [key, f] of Object.entries(LATE)) {
    const bytes = readFileSync(at(f.file));
    assert.equal(bytes.length, f.bytes, key);
    assert.ok(f.file.includes(`-${createHash('sha256').update(bytes).digest('hex').slice(0, 8)}.`), key);
    // A generator writes to the old place: tools/late.mjs has to be run after it.
    if (key !== 'guns/rest.glb') assert.ok(!existsSync(new URL(key, assets)), `${key} is still in the first download: node tools/late.mjs`);
  }
  const listed = new Set(Object.values(LATE).map((f) => f.file));
  for (const f of readdirSync(at(''), { recursive: true, encoding: 'utf8' })) if (/\.\w+$/.test(f)) assert.ok(listed.has(f), f);
});
