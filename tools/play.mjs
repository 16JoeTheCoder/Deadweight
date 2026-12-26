// Plays a mode with real keys and takes pictures: import { open } from './play.mjs'. Needs the page served (npx vite --port 5199 --strictPort in client/).
import { createRequire } from 'node:module';
const { chromium } = createRequire('/home/main/.local/share/node/lib/node_modules/x.js')('playwright');
export const PORT = process.env.PORT ?? 5199;
export async function open(q, { width = 1280, height = 720, base = `http://localhost:${PORT}` } = {}) {
  const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') { errors.push(m.text().slice(0, 400)); console.log('[' + m.type() + ']', m.text().slice(0, 400)); } });
  page.on('pageerror', (e) => { errors.push(e.message); console.log('[pageerror]', e.stack.slice(0, 900)); });
  await page.goto(`${base}/?${q}`);
  if (q.includes('mode=')) await page.waitForFunction(() => window.__DW__?.game?.session?.ready, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  const wait = (ms) => page.waitForTimeout(ms);
  const key = async (code, ms = 80) => { await page.evaluate((c) => { __DW__.game.input.active = true; window.dispatchEvent(new KeyboardEvent('keydown', { code: c })); }, code); await wait(ms); await page.evaluate((c) => window.dispatchEvent(new KeyboardEvent('keyup', { code: c })), code); };
  const down = (code) => page.evaluate((c) => { __DW__.game.input.active = true; window.dispatchEvent(new KeyboardEvent('keydown', { code: c })); }, code);
  const up = (code) => page.evaluate((c) => window.dispatchEvent(new KeyboardEvent('keyup', { code: c })), code);
  const shot = (path) => page.screenshot({ path });
  const ev = (f, a) => page.evaluate(f, a);
  return { browser, page, errors, wait, key, down, up, shot, ev };
}
