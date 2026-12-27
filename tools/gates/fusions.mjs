// The Howler and the Tailgater in the real game: what each looks like from the truck, by day and by night, and that the page shows, hears and shakes them off. Build the client first.
// node tools/gates/fusions.mjs [--track desert] [--low] [--port 5480] [--out folder]
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { open } from '../play.mjs';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const track = arg('--track', 'desert'), port = arg('--port', '5480'), out = arg('--out', '/tmp/dw-fusions'), low = process.argv.includes('--low'), tag = `${track}-${low ? 'low' : 'high'}`; mkdirSync(out, { recursive: true });
const data = mkdtempSync(join(tmpdir(), 'dw-fusions-'));
const site = spawn('node', ['server/src/main.ts'], { cwd: new URL('../..', import.meta.url).pathname, env: { ...process.env, PORT: port, DATA: join(data, 'data') }, stdio: 'ignore' });
let bad = 0; const check = (name, ok, more) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${tag} ${name} ${JSON.stringify(more ?? '')}`); };
try {
  for (let i = 0; i < 200; i++) { try { if ((await fetch(`http://localhost:${port}/`)).ok) break; } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 100)); }
  const w = await open('', { base: `http://localhost:${port}` });
  await w.ev((g) => localStorage.setItem('deadweight.settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('deadweight.settings') || '{}'), graphics: g, autoGears: true })), low ? 'low' : 'high');
  await w.page.goto(`http://localhost:${port}/?mode=open&road=9&track=${track}&bots=0`); await w.page.waitForFunction(() => window.__DW__?.game?.session?.ready, null, { timeout: 60000 }); await w.wait(1500);
  await w.page.mouse.click(640, 360).catch(() => {}); await w.wait(300);
  // Everything it is told and every sound it starts.
  await w.ev(() => { const g = __DW__.game, s = g.sound, was = s.play.bind(s); window.heard = []; s.play = (n, ...a) => { window.heard.push(n); return was(n, ...a); }; });
  const mood = (time) => w.ev((t) => { const g = __DW__.game; g.openNightLock = t === 'night'; g.stage.mood(t, 'clear', 'open'); }, time);
  const dead = () => w.ev(() => __DW__.game.session.zombies.filter((z) => z.present).map((z) => ({ kind: z.kind, state: z.state, x: z.x, y: z.y, z: z.z })));
  const draws = () => w.ev(async () => { const d = []; for (let i = 0; i < 60; i++) { await new Promise(requestAnimationFrame); d.push(__DW__.game.draws()); } d.sort((a, b) => a - b); return [d[30], d[58]]; });
  const face = (kind, far = 0) => w.ev(([k, up]) => { const g = __DW__.game, z = g.session.zombies.find((q) => q.present && q.kind === k), c = g.stage.camera.position; if (z) __DW__.look(Math.atan2(z.x - c.x, z.z - c.z), Math.atan2(c.y - z.y - up, Math.hypot(z.x - c.x, z.z - c.z))); return !!z; }, [kind, far]);
  // Away from the truck, so that nothing stands in the picture; the crew is not aboard, for it would shoot them at once.
  await w.ev(() => __DW__.give({ calm: true })); await w.wait(1500); const home = await w.ev(() => { const t = __DW__.game.session.trucks[0], a = t.axes; return [t.now[0] - a[0] * 6 + a[6] * 8, t.now[1] + 0.5, t.now[2] - a[2] * 6 + a[8] * 8, Math.atan2(a[6], a[8])]; });
  for (const time of ['day', 'night']) {
    await mood(time); await w.wait(700);
    await w.ev((h) => { __DW__.teleport(h[0], h[1], h[2]); __DW__.look(h[3], 0.02); }, home); await w.wait(500);
    await w.ev(() => __DW__.give({ calm: true, kind: 10, dead: 1, far: 20, spread: 0 })); await w.wait(350); await face(10, 1.2);
    const seen = []; for (let i = 0; i < 80; i++) { const d = await dead(); if (i % 8 === 0) seen.push(d.map((z) => [z.kind, z.state, Math.round(z.z)])); if (d.length && process.argv.includes('--what') && i === 0) console.log(JSON.stringify(seen)); if ((await dead()).some((z) => z.kind === 10 && z.state === 11)) break; await w.wait(60); }
    await w.wait(520); await face(10, 1.2); await w.shot(join(out, `${tag}-${time}-2-swell.png`)); await w.wait(500); await face(10, 1.2); await w.shot(join(out, `${tag}-${time}-3-scream.png`));
    if (time === 'day') check('it swells and screams aloud', await w.ev(() => heard.includes('howl_swell') && heard.includes('howl_scream')), seen);
    // From near, with a runner beside it for size.
    for (const [k, n, up] of [[10, 'howler', 1.2], [11, 'tailgater', 0.6]]) { await w.ev((q) => { __DW__.give({ calm: true, kind: q, dead: 1, far: 5.5, spread: 0 }); __DW__.give({ dead: 1, far: 6.5, spread: 3 }); }, k); await w.wait(260); await face(k, up); await w.wait(60); await w.shot(join(out, `${tag}-${time}-1-${n}-near.png`)); }
    await w.ev((h) => { __DW__.give({ calm: true }); __DW__.teleport(h[0], h[1], h[2]); }, home); await w.wait(300);
    await w.ev(() => __DW__.give({ calm: true, kind: 11, dead: 1, far: 26, spread: 0 })); await w.wait(700); await face(11, 0.6); await w.shot(join(out, `${tag}-${time}-4-tailgater-runs.png`));
    await w.ev(() => { __DW__.give({ calm: true }); __DW__.give({ climb: [11] }); }); await w.wait(900); const at = await w.ev(() => { const t = __DW__.game.session.trucks[0]; return { tailed: t.tailed, x: t.now[0], y: t.now[1], z: t.now[2], a: [...t.axes] }; });
    if (time === 'day') check('one on the tailgate, and the truck says so', at.tailed && (await dead()).some((z) => z.kind === 11 && z.state === 6), (await dead()));
    for (const [n, side, back] of [['side', 5.5, 4.2], ['behind', 2.4, 9.2]]) {
      await w.ev(([p, s, b]) => { const a = p.a; __DW__.teleport(p.x + a[0] * s - a[6] * b, p.y + 0.3, p.z + a[2] * s - a[8] * b); }, [at, side, back]); await w.wait(450); await face(11, 0.7); await w.wait(120); await w.shot(join(out, `${tag}-${time}-5-hangs-${n}.png`));
    }
    if (time === 'day') check('heard taking hold', await w.ev(() => heard.includes('tail_grab')));
  }
  await mood('day'); await w.ev(() => __DW__.give({ calm: true })); await w.wait(400); const plain = await draws();
  await w.ev(() => { __DW__.give({ kind: 10, dead: 1, far: 22, spread: 0 }); __DW__.give({ climb: [11] }); }); await w.wait(500); const both = await draws();
  check('draws', both[0] <= (low ? 95 : 150), { without: plain, with: both });
  const errs = w.errors.filter((e) => !/502|favicon/.test(e)); check('no console errors', !errs.length, errs);
  await w.browser.close();
} catch (e) { bad++; console.log('gate broke', e.message); }
site.kill(); await new Promise((r) => setTimeout(r, 400)); rmSync(data, { recursive: true, force: true, maxRetries: 5 }); process.exit(bad ? 1 : 0);
