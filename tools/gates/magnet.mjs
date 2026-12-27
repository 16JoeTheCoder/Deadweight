// Magnet looting in the real game: we stand at the bed gun of a truck a bot drives, scrap and tins lie beside the road, we look at them, hold the key and watch them come.
// node tools/gates/magnet.mjs [--night] [--low] [--port 5402] [--out folder]      Build the client first.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { open } from '../play.mjs';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const port = arg('--port', '5402'), out = arg('--out', '/tmp/dw-magnet'), night = process.argv.includes('--night'), low = process.argv.includes('--low'), tag = `loot-${night ? 'night' : 'day'}-${low ? 'low' : 'high'}`; mkdirSync(out, { recursive: true });
const data = mkdtempSync(join(tmpdir(), 'dw-magnet-'));
const site = spawn('node', ['server/src/main.ts'], { cwd: new URL('../..', import.meta.url).pathname, env: { ...process.env, PORT: port, DATA: join(data, 'data') }, stdio: 'ignore' });
let bad = 0; const check = (name, ok, more) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${tag} ${name} ${JSON.stringify(more ?? '')}`); };
try {
  for (let i = 0; i < 200; i++) { try { if ((await fetch(`http://localhost:${port}/`)).ok) break; } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 100)); }
  const w = await open('', { base: `http://localhost:${port}` });
  await w.ev((g) => localStorage.setItem('deadweight.settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('deadweight.settings') || '{}'), graphics: g, autoGears: true })), low ? 'low' : 'high');
  await w.page.goto(`http://localhost:${port}/?mode=open&road=9&track=desert&dead=1`); await w.page.waitForFunction(() => window.__DW__?.game?.session?.ready, null, { timeout: 30000 }); await w.wait(800);
  await w.ev((n) => { const g = __DW__.game; g.openNightLock = n.night; if (!n.night) { const b = g.stage.blendMood; g.stage.blendMood = () => b(1, 0, 0, 'clear', 'open'); } __DW__.give({ along: n.along, calm: true }); }, { night, along: Number(arg('--along', '1300')) }); await w.wait(1500);
  await w.ev(() => __DW__.give({ seat: 3 })); await w.wait(1500);
  if (process.argv.includes('--scrap')) await w.ev(() => { window.__only = true; });
  // Looks at the nearest that lies there; with `hold` the key is down.
  const look = (hold) => w.ev((h) => {
    const g = __DW__.game, s = g.session.s, near = g.session.loot.filter((q) => q.live && q.by < 0 && (h || !window.__only || q.kind === 0)).map((q) => ({ q, d: Math.hypot(q.x - s.x, q.z - s.z) })).sort((a, b) => a.d - b.d)[0];
    if (near) g.input.script = { buttons: h ? 128 : 0, yaw: Math.atan2(near.q.x - s.x, near.q.z - s.z), pitch: Math.min(0.6, Math.atan2(s.y + s.eye - near.q.y, near.d) * 0.7) };
    const t = g.session.truck; return { d: near ? near.d : 99, n: g.session.loot.filter((q) => q.live).length, fly: g.session.loot.filter((q) => q.live && q.by >= 0).length, kmh: Math.round(Math.hypot(t.now[7], t.now[9]) * 3.6), rims: g.loot.rims.filter((r) => r.mesh.isEnabled()).length, draws: g.draws() };
  }, hold);
  let c, got = false, seen = false;
  for (let i = 0; i < 400 && !seen; i++) { c = await look(false); if (c.d < 10.5 && c.rims) { seen = true; for (let j = 0; j < 4; j++) { await look(false); await w.wait(60); } await w.shot(join(out, `${tag}-1-reach.png`)); c = await look(false); } else await w.wait(30); }
  check('something in reach with its line', seen, c);
  for (let i = 0; i < 300 && !got; i++) { c = await look(true); if (c.fly) { got = true; await w.shot(join(out, `${tag}-2-fly.png`)); } else await w.wait(20); }
  check('it comes', got, c); check('draws', c.draws <= (low ? 95 : 150), c.draws);
  await w.ev(() => { const t = __DW__.game.session.truck; __DW__.orbit(Math.atan2(t.axes[6], t.axes[8]) + 0.5, 0.25, 9); });
  let far = false; for (let i = 0; i < 300 && !far; i++) { c = await look(true); if (c.fly) { far = true; await w.shot(join(out, `${tag}-3-outside.png`)); } else await w.wait(20); }
  check('seen from outside', far, c);
  const errs = w.errors.filter((e) => !/502|favicon/.test(e)); check('no console errors', !errs.length, errs);
  await w.browser.close();
} catch (e) { bad++; console.log('gate broke', e.message); }
site.kill(); await new Promise((r) => setTimeout(r, 400)); rmSync(data, { recursive: true, force: true, maxRetries: 5 }); process.exit(bad ? 1 : 0);
