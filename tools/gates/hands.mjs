// The jobs done by hand, with real keys: a part falls off, is fetched and bolted back on; a flare from the wheel; settings kept over a reload.
// node tools/gates/hands.mjs [--track desert] [--port 5330] [--out folder]      Build the client first.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { open } from '../play.mjs';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const track = arg('--track', 'desert'), port = arg('--port', '5330'), out = arg('--out', '/tmp/dw-hands'); mkdirSync(out, { recursive: true });
const data = mkdtempSync(join(tmpdir(), 'dw-hands-')), base = `http://localhost:${port}`;
const site = spawn('node', ['server/src/main.ts'], { cwd: new URL('../..', import.meta.url).pathname, env: { ...process.env, PORT: port, DATA: join(data, 'data') }, stdio: 'ignore' });
let bad = 0; const check = (name, ok, more) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${track} ${name} ${JSON.stringify(more ?? '')}`); };
setTimeout(() => { console.log('out of time'); site.kill(); process.exit(2); }, 80_000).unref();
try {
  for (let i = 0; i < 200; i++) { try { if ((await fetch(base)).ok) break; } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 100)); }
  const w = await open('', { base });
  const kept = { graphics: 'low', name: 'Rook', autoGears: true };
  await w.ev((k) => localStorage.setItem('deadweight.settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('deadweight.settings') || '{}'), ...k })), kept);
  await w.page.goto(`${base}/?mode=open&road=9&track=${track}&dead=1&bots=0`); await w.page.waitForFunction(() => window.__DW__?.game?.session?.ready, null, { timeout: 30000 }); await w.wait(800);
  const got = await w.ev(() => ({ ...JSON.parse(localStorage.getItem('deadweight.settings')), draws: __DW__.perf().draws }));
  check('settings kept over a reload and used', got.graphics === 'low' && got.name === 'Rook' && got.draws < 110, { graphics: got.graphics, name: got.name, draws: got.draws });
  await w.ev(() => __DW__.give({ along: 1300, calm: true })); await w.wait(1200);
  const at = () => w.ev(() => { const s = __DW__.game.session, t = s.trucks.find((q) => q.present); return { lost: t.lost, parts: s.looseParts.filter((p) => p.live).map((p) => ({ bit: p.partBit, x: p.x, y: p.y, z: p.z, by: p.by })), me: [s.s.x, s.s.y, s.s.z], id: s.id, truck: Array.from(t.now.slice(0, 3)), offer: s.s.offer, seat: s.s.seat }; });
  // The crew would fetch it first: they are put down for this.
  const alone = () => w.ev(() => { const s = __DW__.game.session; __DW__.give({ down: [...s.remotes.keys()].filter((k) => k !== s.id && k < 64) }); });
  await alone(); await w.wait(400);
  const go = async (x, z, fx, fz) => { await w.ev(([a, b, c, d]) => { const s = __DW__.game.session; __DW__.teleport?.(a, s.s.y + 0.4, b); __DW__.look(Math.atan2(c - a, d - b), 0.45); }, [x, z, fx, fz]); await w.wait(900); };
  { const [x, , z] = (await at()).truck; await go(x + 3.2, z, x, z); await w.shot(join(out, `${track}-0-before.png`)); }
  for (let i = 0; i < 6 && (await at()).lost === 0; i++) { await alone(); await w.ev(() => __DW__.give({ fault: 14, soon: 0.3 })); for (let k = 0; k < 12 && (await at()).lost === 0; k++) await w.wait(200); await alone(); await w.wait(900); }
  await alone(); let q = await at(); check('a part falls off', q.lost > 0 && q.parts.length > 0, q); await w.shot(join(out, `${track}-1-fallen.png`));
  if (q.seat) { await w.key('KeyX', 90); await w.wait(700); }
  const p = q.parts[0]; await go(p.x + 1.4, p.z, p.x, p.z); await w.shot(join(out, `${track}-2-offer.png`)); q = await at(); check('offered', q.offer > 0, { offer: q.offer });
  await w.key('KeyX', 90); await w.wait(700); q = await at(); check('in the hands', q.parts[0]?.by === q.id, q.parts); await w.shot(join(out, `${track}-3-carried.png`));
  for (const [dx, dz] of [[3.2, 0], [-3.2, 0], [0, -6.5], [0, 6.5], [3.2, 4], [-3.2, 4]]) { q = await at(); if (!q.lost) break; const [x, , z] = q.truck; await go(x + dx, z + dz, x, z); const o = (await at()).offer; if (dx === 3.2 && !dz) await w.shot(join(out, `${track}-4-bolt.png`)); if (((o >> 0) & 255) > 0) { const b = await at(); await w.key('KeyX', 90); await w.wait(600); if ((await at()).lost === b.lost) await w.key('KeyX', 90); } await w.wait(500); }
  q = await at(); check('bolted back on', q.lost === 0, q); await w.shot(join(out, `${track}-5-whole.png`));
  await w.down('KeyQ'); await w.wait(500); await w.shot(join(out, `${track}-6-wheel.png`)); await w.up('KeyQ'); await w.wait(300);
  // In the driver's seat: holding the key opens the wheel and keeps the seat, the horn is on it, a tap gets out.
  await w.ev(() => __DW__.give({ seat: 0, calm: true })); await w.wait(900); const sat = (await at()).seat;
  await w.down('KeyX'); await w.wait(600); await w.shot(join(out, `${track}-7-seats.png`)); q = await at();
  const horn = await w.ev(() => { const g = __DW__.game, n = g.seatTargets.findIndex((s) => s.op === 48); g.wheel.pick = n; return n; });
  const quiet = await w.ev(() => __DW__.game.session.truck?.noise ?? -1); await w.up('KeyX'); await w.wait(300);
  const loud = await w.ev(() => __DW__.game.session.truck?.noise ?? -1), still = (await at()).seat;
  check('holding the key keeps the seat', sat > 0 && q.seat === sat && still === sat, { sat, held: q.seat, still }); check('horn from the wheel', horn >= 0 && loud > quiet + 15, { horn, quiet, loud });
  await w.key('KeyX', 90); await w.wait(800); check('a tap gets out', (await at()).seat === 0);
  const errs = w.errors.filter((e) => !/502|favicon/.test(e)); check('no console errors', !errs.length, errs);
  await w.browser.close();
} catch (e) { bad++; console.log('gate broke', e.message); }
site.kill(); await new Promise((r) => setTimeout(r, 400)); rmSync(data, { recursive: true, force: true, maxRetries: 5 }); process.exit(bad ? 1 : 0);
