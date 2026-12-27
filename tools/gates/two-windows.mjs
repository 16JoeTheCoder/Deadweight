// Two real windows in one real room over a slow line: Ann drives, Bo rides beside her, and every trouble happens on the way.
// node tools/gates/two-windows.mjs [--mode dead] [--track desert] [--rtt 100] [--loss 5] [--port 2700] [--out folder] [--low] [--tow]     Build the client first.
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
  // Every frame: how far the truck is drawn from where its own speed takes it in the time the game says went by (not the clock on the wall: a slow frame is not a leap).
  for (const w of [a, b]) await w.ev(() => {
    const g = __DW__.game, L = window.__L = { jumps: [] }; let p = null;
    const f = () => { const q = g.session, t = q.trucks[0], n = t.now, u = (q.driving ? q.seq : q.renderTick - 1) + q.alphaNow, o = `${q.originX},${q.originZ},${q.driving}`;
      if (p && o === p.o && u > p.u && u - p.u < 8) { const d = (u - p.u) / 60, j = Math.hypot(...[0, 1, 2].map((i) => n[i] - p.n[i] - (n[7 + i] + p.n[7 + i]) / 2 * d)); if (j > 0.15) L.jumps.push(+j.toFixed(2)); }
      p = { o, u, n: Array.from(n.slice(0, 10)) }; requestAnimationFrame(f); }; requestAnimationFrame(f);
    // Hands on the wheel, along the road.
    window.__DRIVE = () => { const s = g.session; if (!s.driving || !s.own) return; const road = g.stream.road, q = s.trucks[0], x = q.now[0] + s.originX * 128, z = q.now[2] + s.originZ * 128, ax = q.axes, want = Math.atan2(road.x(z + 18) - x, 18), have = Math.atan2(ax[6], ax[8]); let e = want - have; e = Math.atan2(Math.sin(e), Math.cos(e)); for (const [k, on] of [['KeyA', e < -0.03], ['KeyD', e > 0.03], ['KeyW', true]]) { window.__K ??= {}; if (window.__K[k] !== on) { window.__K[k] = on; g.input.active = true; window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code: k })); } } };
  });
  await a.ev(() => { window.__D = setInterval(window.__DRIVE, 50); });
  const rows = [], look = async (name, during, checks) => {
    const zero = () => { const s = __DW__.game.session; const o = { f: s.truckFixes, c: s.corrections }; s.truckWorst = 0; s.worst = 0; window.__L.jumps.length = 0; return o; };
    const was = await Promise.all([a.ev(zero), b.ev(zero)]), seen = await during();
    const [ra, rb] = await Promise.all([a, b].map((w) => w.ev(() => { const s = __DW__.game.session, p = __DW__.perf(); return { fixes: s.truckFixes, worst: +s.truckWorst.toFixed(3), body: s.corrections, bodyWorst: +s.worst.toFixed(3), jumps: window.__L.jumps.length, jump: Math.max(0, ...window.__L.jumps), fps: p.fps, draws: p.draws }; })));
    const ok = checks(seen); rows.push({ name, happened: ok, driver: { fixes: ra.fixes - was[0].f, worst: ra.worst, jumps: ra.jumps, jump: ra.jump, fps: ra.fps, draws: ra.draws }, rider: { body: rb.body - was[1].c, bodyWorst: rb.bodyWorst, jumps: rb.jumps, jump: rb.jump, fps: rb.fps, draws: rb.draws } }); console.log(JSON.stringify(rows.at(-1)), JSON.stringify(seen));
  };
  const trouble = (fault, ms, extra) => async () => { await ask(ida, { k: 'give', fault, soon: 1 }); const seen = []; for (let t = 0; t < ms; t += 300) { await a.wait(300); seen.push(await ask(ida, null)); if (extra && t >= extra.at && !extra.done) { extra.done = true; await extra.do(); } } return { faults: [...new Set(seen.map((q) => q.fault))], stalled: seen.some((q) => q.stall > 0), bonnet: seen.map((q) => +q.bonnet.toFixed(1)).filter((v, i, l) => v !== l[i - 1]), gears: [...new Set(seen.map((q) => q.gear))], top: Math.round(Math.max(...seen.map((q) => q.speed)) * 3.6) }; };
  if (process.argv.includes('--tow')) {
    // Bo hops off, hooks the ring of the truck Ann drives, skis behind it, swings, and reels himself back into the bed.
    const me = () => b.ev(() => { const s = __DW__.game.session; return { rope: s.s.rope, tow: s.s.rwho, down: s.s.rbit, len: +s.s.rlen.toFixed(1), seat: s.s.seat, v: +Math.hypot(s.s.vx, s.s.vz).toFixed(1), view: s.self.tow, off: +(s.self.y - __DW__.game.floorAt(s.self.x, s.self.y, s.self.z)).toFixed(2) }; });
    await b.key('KeyX', 90); await b.wait(500);
    await b.ev(() => { const s = __DW__.game.session, t = s.trucks[0], a = t.axes; __DW__.teleport(t.now[0] - a[6] * 9, t.now[1] + 0.6, t.now[2] - a[8] * 9); }); await b.wait(250);
    const aimAt = () => b.ev(() => { const s = __DW__.game.session, r = s.tow(0); if (!r) return null; const x = r.x - s.s.x, z = r.z - s.s.z, d = Math.hypot(x, z); __DW__.look(Math.atan2(x, z), Math.atan2(s.s.y + s.s.eye - r.y, d)); return d; });
    for (let i = 0; i < 6 && (await me()).tow > -2; i++) { await aimAt(); await b.wait(60); await b.key('KeyE', 90); await b.wait(300); }
    await look('hooked', async () => { await b.wait(1500); await b.shot(join(out, `${tag}-tow-1.png`)); return me(); }, (q) => q.tow <= -2 && q.rope === 3 || q.view > 0);
    await look('in tow', async () => { await b.wait(5000); const q = await me(); await b.shot(join(out, `${tag}-tow-2.png`)); return q; }, (q) => q.view > 0 && q.v > 8);
    await b.ev(() => { __DW__.game.third = true; }); await look('swinging', async () => { await b.down('KeyD'); await b.wait(2200); await b.shot(join(out, `${tag}-tow-3.png`)); await b.up('KeyD'); await b.wait(2500); await b.shot(join(out, `${tag}-tow-4.png`)); return me(); }, (q) => q.tow <= -2);
    await a.ev(() => { const g = __DW__.game; g.outside = true; g.input.yaw += Math.PI; }); await a.wait(500); await a.shot(join(out, `${tag}-tow-driver.png`)); await a.ev(() => { __DW__.game.outside = false; });
    await look('up into the bed', async () => { await b.down('KeyW'); for (let i = 0; i < 60 && !(await me()).seat; i++) await b.wait(200); await b.up('KeyW'); await b.shot(join(out, `${tag}-tow-5.png`)); return me(); }, (q) => q.seat > 0);
  } else {
  await look('driving', async () => { await a.wait(6000); return ask(ida, null); }, (q) => q.speed > 8);
  await look('stall', trouble(2, 6000), (q) => q.stalled);
  await look('gearbox jam', trouble(5, 6500), (q) => q.faults.includes(5));
  await look('bonnet and slam', trouble(3, 6500, { at: 3000, do: async () => { await a.shot(join(out, `${tag}-bonnet-driver.png`)); for (let i = 0; i < 4; i++) { await b.key('KeyX', 90); await b.wait(350); } } }), (q) => q.bonnet.some((v) => v > 0) && q.bonnet.at(-1) === 0);
  await look('shock cage', async () => { await ask(ida, { k: 'give', dead: 24, far: 16, spread: 6 }); await a.wait(3500); await b.key('KeyF', 90); await b.wait(500); const q = await ask(ida, null); await b.shot(join(out, `${tag}-shock-rider.png`)); await a.wait(1800); return q; }, (q) => q.shockCd > 0);
  await look('searchlight', async () => { await b.ev(() => __DW__.op(45, 0)); await b.wait(700); const q = await ask(ida, null); await b.shot(join(out, `${tag}-search-rider.png`)); await a.wait(1500); return q; }, (q) => q.search > 0);
  }
  await a.shot(join(out, `${tag}-driver.png`));
  const errs = [...a.errors, ...b.errors].filter((e) => !/favicon/.test(e));
  // Every body rammed takes 1.5% off the speed, which the driver's window learns one round trip later: through 24 at once that is up to 0.4 m, eased in. What must never happen is a jump on the screen.
  const bad = rows.filter((r) => !r.happened || r.driver.worst > (r.name === 'shock cage' ? 0.4 : 0.12) || r.driver.jump > 0.6 || r.rider.jump > 0.6 || (r.name !== 'hooked' && process.argv.includes('--tow') && r.rider.bodyWorst > 0.5));
  console.log(`${tag} at ${rtt} ms and ${loss}%: ${bad.length ? 'FAIL ' + bad.map((r) => r.name) : 'pass'}, ${errs.length} console errors${errs.length ? '\n' + [...new Set(errs)].join('\n') : ''}`);
  await over(bad.length || errs.length ? 1 : 0);
} catch (e) { console.error('gate broke:', e.message); for (const [i, w] of wins.entries()) await w.shot(join(out, `broke-${i}.png`)).catch(() => {}); await over(2); }
