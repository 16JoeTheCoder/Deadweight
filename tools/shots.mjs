// Takes the fixed set of pictures (see `?shot=` in client/src/perf.ts) and saves them: node tools/shots.mjs <address> <folder> [town,wadi,...] [day:clear,dusk:clear,night:clear,day:dust] [n]
// Needs Playwright installed for all projects (npm i -g playwright), nothing in this one.
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const { chromium } = createRequire(join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'x.js'))('playwright');
const [, , url = 'http://localhost:2567', out = 'shots', places = 'town,wadi,depot,checkpoint,ambush,finale', airs = 'day:clear,dusk:clear,night:clear,day:dust', n = '8'] = process.argv;
mkdirSync(out, { recursive: true });
const jobs = places.split(',').flatMap((p) => airs.split(',').map((a) => [p, ...a.split(':')]));
const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
let bad = 0;
await Promise.all([0, 1, 2].map(async () => {
  for (let j = jobs.shift(); j; j = jobs.shift()) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on('console', (m) => { if (m.type() === 'error') { bad++; console.error(j.join(), m.text()); } }); page.on('pageerror', (e) => { bad++; console.error(j.join(), e.message); });
    await page.goto(`${url}/?shot=${j.join(',')},${n}`);
    await page.waitForFunction(() => window.__SHOTS__, null, { timeout: 180_000 });
    (await page.evaluate(() => window.__SHOTS__)).forEach((s, i) => writeFileSync(join(out, `${j.join('-')}-${i + 1}.png`), Buffer.from(s.split(',')[1], 'base64')));
    await page.close();
  }
}));
await browser.close();
console.log(`saved in ${out}, ${bad} errors`); process.exit(bad ? 1 : 0);
