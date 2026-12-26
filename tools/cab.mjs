// Gets into the truck on the open road, drives off and takes seven pictures: node tools/cab.mjs <folder> [port]. Needs the page served there (npx vite --port 5199 in client/).
import { createRequire } from 'node:module';
const { chromium } = createRequire('/home/main/.local/share/node/lib/node_modules/x.js')('playwright');
async function open(q = 'mode=open&road=7', size = { width: 1280, height: 720 }) {
  const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: size });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[' + m.type() + ']', m.text().slice(0, 1500)); });
  page.on('pageerror', (e) => console.log('[pageerror]', e.stack.slice(0, 900)));
  await page.goto(`http://localhost:${process.argv[3] ?? 5199}/?${q}`);
  await page.waitForFunction(() => window.__DW__?.game?.session?.ready, null, { timeout: 40000 });
  await page.waitForTimeout(1500);
  return { browser, page };
}
const S = process.argv[2] ?? '.'; const { browser, page } = await open();
const shot = async (n) => { await page.waitForTimeout(250); await page.screenshot({ path: `${S}/${n}.png` }); };
const info = () => page.evaluate(() => { const g = __DW__.game, s = g.session, t = s.trucks.find(t => t.present); return { move: s.s.move, seat: s.s.seat, gear: t?.gear, rpm: t?.now[11], kmh: Math.hypot(t.now[7], t.now[9]) * 3.6, stall: t.stall, fixes: s.truckFixes, worst: s.truckWorst, warn: s.s.offer, fps: g.stage.engine.getFps(), draws: g.draws(), cpu: g.frameMs, tris: g.trucks.triangles }; });
await page.evaluate(() => { __DW__.input({ buttons: 0 }); });
const key = (c, down) => page.evaluate(([c, d]) => { const i = __DW__.game.input; i.active = true; window.dispatchEvent(new KeyboardEvent(d ? 'keydown' : 'keyup', { code: c })); }, [c, down]);
await page.evaluate(() => { __DW__.input(null); });
await key('KeyX', true); await page.waitForTimeout(80); await key('KeyX', false); await page.waitForTimeout(900);
console.log('seated', JSON.stringify(await info()));
await shot('c1');
await page.evaluate(() => { __DW__.game.input.pitch = 0.45; }); await shot('c2');
await page.evaluate(() => { __DW__.game.input.pitch = 0.08; });
await key('KeyW', true); await page.waitForTimeout(3300); await key('KeyE', true); await key('KeyE', false); await page.waitForTimeout(2500);
console.log('driving', JSON.stringify(await info())); await shot('c3');
await key('KeyD', true); await page.waitForTimeout(350); await shot('c4'); await key('KeyD', false); 
await page.evaluate(() => { __DW__.orbit(0.9, 0.12, 7); }); await shot('c5');
await page.evaluate(() => { __DW__.orbit(-2.2, 0.15, 3.4); }); await shot('c6');
await page.evaluate(() => { __DW__.orbit(null); __DW__.third(true); }); await shot('c7');
console.log('end', JSON.stringify(await info()));
await browser.close();
