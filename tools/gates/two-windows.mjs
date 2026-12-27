// Two real windows in one real room over a slow line: Ann drives, Bo rides beside her, and every trouble happens on the way.
// node tools/gates/two-windows.mjs [--mode dead] [--track desert] [--rtt 100] [--loss 5] [--port 2700] [--out folder] [--low]     Build the client first.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { open } from '../play.mjs';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const mode = arg('--mode', 'dead'), track = arg('--track', 'desert'), rtt = +arg('--rtt', 100), loss = +arg('--loss', 5), P = +arg('--port', 2700), low = process.argv.includes('--low');
const data = mkdtempSync(join(tmpdir(), 'dw-gate-')), out = arg('--out', data), tag = `${mode}-${track}${low ? '-low' : ''}`, root = new URL('../..', import.meta.url).pathname; mkdirSync(out, { recursive: true });
const env = { ...process.env, PORT: P, TEST_PORT: P + 2, DATA: join(data, 'data'), STATE_DIRECTORY: '', ROOMS: 2, HEADROOM: 0 }; delete env.STATE_DIRECTORY;
const kids = [spawn('node', ['--import', './tools/gates/inject.mjs', 'server/src/main.ts'], { cwd: root, env, stdio: ['ignore', 'ignore', 'inherit'] }), spawn('node', ['tools/lag.mjs', P + 1, P, rtt, loss], { cwd: root, stdio: 'ignore' })];
const wins = [];
const over = async (n) => { for (const w of wins) await w.browser.close().catch(() => {}); for (const k of kids) k.kill(); await new Promise((r) => setTimeout(r, 600)); rmSync(join(data, 'data'), { recursive: true, force: true, maxRetries: 5 }); process.exit(n); };
setTimeout(() => { console.error('out of time'); void over(2); }, 110_000);
const until = async (f, ms, what) => { const end = Date.now() + ms; for (;;) { const r = await f().catch(() => null); if (r) return r; if (Date.now() > end) throw new Error(`waited for ${what}`); await new Promise((r) => setTimeout(r, 120)); } };
const ask = (who, m) => fetch(`http://127.0.0.1:${P + 2}`, { method: 'POST', body: JSON.stringify({ who, m }) }).then((r) => r.json());
const hook = `(() => { const W = WebSocket; window.WebSocket = class extends W { constructor(...a) { super(...a); if (String(a[0]).endsWith('/ws')) { window.__WS = this; this.addEventListener('message', (e) => { if (typeof e.data === 'string') { const m = JSON.parse(e.data); if (m.t === 'seat') window.__SEAT = m; } }); } } }; })();`;
try {
  await until(() => fetch(`http://localhost:${P + 1}/health`).then((r) => r.ok), 9000, 'the server');
  const base = `http://localhost:${P + 1}`;
  const [a, b] = await Promise.all(['Ann', 'Bo'].map(async (name) => { const w = await open('', { base }); wins.push(w); await w.page.addInitScript(hook + `localStorage.setItem('deadweight.settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('deadweight.settings') || '{}'), name: '${name}', autoGears: true, graphics: '${low ? 'low' : 'high'}' }));`); await w.page.reload(); await w.page.waitForSelector('.friends', { timeout: 30000 }); return w; }));
  const say = (w, m) => w.ev((q) => window.__WS.send(JSON.stringify(q)), m);
  await a.page.click('.friends > button'); const code = await until(() => a.ev(() => window.__SEAT?.code), 6000, 'a room');
  await b.page.fill('.friends input', code); await b.page.click('.friends .code button'); await until(() => b.ev(() => window.__SEAT?.code), 6000, 'Bo in the room');
  await say(a, { t: 'mode', mode }); await say(a, { t: 'track', track }); await say(b, { t: 'ready', on: true }); await a.wait(500);
  await say(a, { t: 'start', track, runLength: 'short' });
  await Promise.all([a, b].map((w) => w.page.waitForFunction(() => window.__DW__?.game?.session?.ready, null, { timeout: 30000 }))); await a.wait(1200);
  const [ida, idb] = await Promise.all([a, b].map((w) => w.ev(() => __DW__.game.session.id)));
  if ((await ask(ida, null)).found < 0 || (await ask(idb, null)).found < 0) throw new Error('a body is missing');
  await ask(ida, { k: 'give', along: 1300, calm: true, scrap: 300 }); await a.wait(1500);
  // Lights, cage and plough at tier 2.
  await ask(ida, { k: 'give', kit: [[1, 13 | 128], [3, 3 | 128], [0, 1 | 128]], seat: 0 }); await ask(idb, { k: 'give', seat: 1 }); await a.wait(900);
  const seats = await ask(ida, null); if (seats.seats[0] !== ida || seats.seats[1] !== idb) throw new Error(`seats ${JSON.stringify(seats)}`);
  // Every frame: how far the truck is drawn from where its own speed would have taken it, and how it was put right.
  for (const w of [a, b]) await w.ev(() => {
    const g = __DW__.game, L = window.__L = { jumps: [], frames: 0, fixes0: g.session.truckFixes, start: g.session.corrections, t: performance.now() }; g.session.truckWorst = 0; g.session.worst = 0;
    let p = null, at = 0; const f = () => { const t = g.session.trucks[0], n = t.now, now = performance.now(), dt = (now - at) / 1000, o = g.session.originZ + g.session.originX * 1000;
      if (p && dt < 0.12 && o === p[6]) { const j = Math.hypot(n[0] - p[0] - p[3] * dt, n[1] - p[1] - p[4] * dt, n[2] - p[2] - p[5] * dt); if (j > 0.12 + Math.hypot(p[3], p[5]) * 0.012) { L.jumps.push(+j.toFixed(2)); if (j > 0.3 && window.__WHY) window.__WHY.push({ j: +j.toFixed(2), dt: Math.round(dt * 1000), rt: +g.session.renderTick.toFixed(1), st: +g.session.serverTick.toFixed(1), newest: Math.max(...t.ticks), was: L.was, v: +Math.hypot(p[3], p[5]).toFixed(1) }); } L.was = [+g.session.renderTick.toFixed(1), Math.max(...t.ticks)]; }
      L.frames++; if (p) { const d = Math.max(0.001, dt); p = [n[0], n[1], n[2], p[3] + ((n[0] - p[0]) / d - p[3]) * 0.3, p[4] + ((n[1] - p[1]) / d - p[4]) * 0.3, p[5] + ((n[2] - p[2]) / d - p[5]) * 0.3, o]; } else p = [n[0], n[1], n[2], 0, 0, 0, o]; at = now; requestAnimationFrame(f); }; requestAnimationFrame(f);
    // Hands on the wheel, along the road.
    window.__DRIVE = () => { const s = g.session; if (!s.driving || !s.own) return; const road = g.stream.road, q = s.trucks[0], x = q.now[0] + s.originX * 128, z = q.now[2] + s.originZ * 128, ax = q.axes, want = Math.atan2(road.x(z + 18) - x, 18), have = Math.atan2(ax[6], ax[8]); let e = want - have; e = Math.atan2(Math.sin(e), Math.cos(e)); for (const [k, on] of [['KeyA', e < -0.03], ['KeyD', e > 0.03], ['KeyW', true]]) { window.__K ??= {}; if (window.__K[k] !== on) { window.__K[k] = on; g.input.active = true; window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code: k })); } } };
  });
  await a.ev(() => { window.__D = setInterval(window.__DRIVE, 50); });
  if (process.argv.includes('--why')) await b.ev(() => { window.__WHY = []; });
  const rows = [], look = async (name, during, checks) => {
    const zero = () => { const s = __DW__.game.session; const o = { f: s.truckFixes, c: s.corrections }; s.truckWorst = 0; s.worst = 0; window.__L.jumps.length = 0; return o; };
    const was = await Promise.all([a.ev(zero), b.ev(zero)]), seen = await during();
    const [ra, rb] = await Promise.all([a, b].map((w) => w.ev(() => { const s = __DW__.game.session, p = __DW__.perf(); return { fixes: s.truckFixes, worst: +s.truckWorst.toFixed(3), body: s.corrections, bodyWorst: +s.worst.toFixed(3), jumps: window.__L.jumps.length, jump: Math.max(0, ...window.__L.jumps), fps: p.fps, draws: p.draws }; })));
    const ok = checks(seen); rows.push({ name, happened: ok, driver: { fixes: ra.fixes - was[0].f, worst: ra.worst, jumps: ra.jumps, jump: ra.jump, fps: ra.fps, draws: ra.draws }, rider: { body: rb.body - was[1].c, bodyWorst: rb.bodyWorst, jumps: rb.jumps, jump: rb.jump, fps: rb.fps, draws: rb.draws } }); console.log(JSON.stringify(rows.at(-1)), JSON.stringify(seen));
  };
  const trouble = (fault, ms, extra) => async () => { await ask(ida, { k: 'give', fault, soon: 1 }); const seen = []; for (let t = 0; t < ms; t += 300) { await a.wait(300); seen.push(await ask(ida, null)); if (extra && t >= extra.at && !extra.done) { extra.done = true; await extra.do(); } } return { faults: [...new Set(seen.map((q) => q.fault))], stalled: seen.some((q) => q.stall > 0), bonnet: seen.map((q) => +q.bonnet.toFixed(1)).filter((v, i, l) => v !== l[i - 1]), gears: [...new Set(seen.map((q) => q.gear))], top: Math.round(Math.max(...seen.map((q) => q.speed)) * 3.6) }; };
  await look('driving', async () => { await a.wait(6000); return ask(ida, null); }, (q) => q.speed > 8);
  await look('stall', trouble(2, 6000), (q) => q.stalled);
  await look('gearbox jam', trouble(5, 6500), (q) => q.faults.includes(5));
  await look('bonnet and slam', trouble(3, 6500, { at: 3000, do: async () => { await a.shot(join(out, `${tag}-bonnet-driver.png`)); for (let i = 0; i < 4; i++) { await b.key('KeyX', 90); await b.wait(350); } } }), (q) => q.bonnet.some((v) => v > 0) && q.bonnet.at(-1) === 0);
  await look('shock cage', async () => { await ask(ida, { k: 'give', dead: 24, far: 16, spread: 6 }); await a.wait(3500); await b.key('KeyF', 90); await b.wait(500); const q = await ask(ida, null); await b.shot(join(out, `${tag}-shock-rider.png`)); await a.wait(1800); return q; }, (q) => q.shockCd > 0);
  await look('searchlight', async () => { await b.ev(() => __DW__.op(45, 0)); await b.wait(700); const q = await ask(ida, null); await b.shot(join(out, `${tag}-search-rider.png`)); await a.wait(1500); return q; }, (q) => q.search > 0);
  await a.shot(join(out, `${tag}-driver.png`));
  if (process.argv.includes('--why')) console.log(JSON.stringify((await b.ev(() => window.__WHY)).slice(0, 14), null, 0).replaceAll('},', '},\n'));
  const errs = [...a.errors, ...b.errors].filter((e) => !/favicon/.test(e));
  const bad = rows.filter((r) => !r.happened || r.driver.worst > 0.12 || r.driver.jump > 0.6 || r.rider.jump > 0.6);
  console.log(`${tag} at ${rtt} ms and ${loss}%: ${bad.length ? 'FAIL ' + bad.map((r) => r.name) : 'pass'}, ${errs.length} console errors${errs.length ? '\n' + [...new Set(errs)].join('\n') : ''}`);
  await over(bad.length || errs.length ? 1 : 0);
} catch (e) { console.error('gate broke:', e.message); for (const [i, w] of wins.entries()) await w.shot(join(out, `broke-${i}.png`)).catch(() => {}); await over(2); }
