// The night on one track, with everything that shines: a broken headlight, four flares, the searchlight, the shock cage, a fault, a crowd. Everything is asked of the real game and checked there.
// `plain`: a frame like most; `draws`: the mean, and the worst, which are the frames that draw the cab mirror too.
// node tools/gates/night.mjs [--track desert] [--low] [--port 5320] [--out folder]      Build the client first.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { open } from '../play.mjs';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const track = arg('--track', 'desert'), port = arg('--port', '5320'), out = arg('--out', '/tmp/dw-night'), low = process.argv.includes('--low'), tag = `${track}-${low ? 'low' : 'high'}`; mkdirSync(out, { recursive: true });
const data = mkdtempSync(join(tmpdir(), 'dw-night-'));
const site = spawn('node', ['server/src/main.ts'], { cwd: new URL('../..', import.meta.url).pathname, env: { ...process.env, PORT: port, DATA: join(data, 'data') }, stdio: 'ignore' });
let bad = 0; const check = (name, ok, more) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${tag} ${name} ${JSON.stringify(more ?? '')}`); };
try {
  for (let i = 0; i < 200; i++) { try { if ((await fetch(`http://localhost:${port}/`)).ok) break; } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 100)); }
  const w = await open('', { base: `http://localhost:${port}` });
  await w.ev((g) => localStorage.setItem('deadweight.settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('deadweight.settings') || '{}'), graphics: g, autoGears: true })), low ? 'low' : 'high');
  await w.page.goto(`http://localhost:${port}/?mode=open&road=9&track=${track}&dead=1&bots=0`); await w.page.waitForFunction(() => window.__DW__?.game?.session?.ready, null, { timeout: 30000 }); await w.wait(800);
  await w.ev(() => { const g = __DW__.game; g.openNightLock = true; g.stage.mood('night', 'clear', 'open'); __DW__.give({ along: 1300, calm: true }); }); await w.wait(1800);
  await w.ev(() => __DW__.give({ kit: [[1, 13 | 128], [3, 3 | 128], [0, 1 | 128]], seat: 1 })); await w.wait(1500);
  const car = () => w.ev(() => { const t = __DW__.game.session.truck; return t ? { search: t.search, shockCd: t.shockCd, flares: t.flares, lampL: t.lampL, lampR: t.lampR, lit: (__DW__.game.session.flares ?? []).filter((f) => f.present ?? f.on ?? f.live).length, ml: __DW__.perf().mlCount, mlFlares: __DW__.perf().mlFlares, place: __DW__.game.session.s.seat } : null; });
  check('aboard as the passenger', !!(await car()), await car());
  for (const d of [-0.3, -0.1, 0.12, 0.3]) { await w.ev((k) => { const t = __DW__.game.session.truck; __DW__.look(Math.atan2(t.axes[6], t.axes[8]) + k, -0.15); __DW__.op(44, 0); }, d); await w.wait(260); }
  await w.wait(900); let c = await car(); check('four flares lit', c.lit === 4 && c.flares === 0 && c.mlFlares <= (low ? 4 : 4) && c.mlFlares > 0, c);
  await w.shot(join(out, `${tag}-1-flares.png`));
  await w.ev(() => { __DW__.give({ dead: 34, far: 38, spread: 12 }); const t = __DW__.game.session.truck; __DW__.look(Math.atan2(t.axes[6], t.axes[8]), 0.03); __DW__.op(45, 0); }); await w.wait(900);
  c = await car(); check('searchlight on', c.search === true && c.ml <= (low ? 4 : 8), c); await w.shot(join(out, `${tag}-2-searchlight.png`));
  await w.ev(() => { __DW__.give({ fault: 6, soon: 1 }); });
  // The worst of it: everything lit, a fault firing, the crowd arriving; each frame counted, mirror frames too.
  const worst = await w.ev(async () => { const g = __DW__.game, d = [], dt = []; let was = performance.now(); for (let i = 0; i < 360; i++) { await new Promise(requestAnimationFrame); const n = performance.now(); dt.push(n - was); was = n; d.push(g.draws()); } d.sort((a, b) => a - b); dt.sort((a, b) => a - b); return { plain: d[180], draws: [Math.round(d.reduce((x, y) => x + y) / d.length), d[356]], fps: Math.round(1000 / (dt.reduce((a, b) => a + b) / dt.length)), slow1pc: Math.round(dt[356]), cpu: __DW__.perf().cpuFrameMs, gpu: __DW__.perf().gpuMs }; });
  check('worst fight', worst.fps >= (low ? 30 : 58) && worst.plain <= (low ? 95 : 150) && worst.draws[1] <= (low ? 105 : 190), worst); await w.shot(join(out, `${tag}-3-fight.png`));
  if (process.argv.includes('--what')) console.log(await w.ev(() => { const g = __DW__.game, s = g.stage.scene, c = {}, a = s.getActiveMeshes(); for (let i = 0; i < a.length; i++) { const m = a.data[i], k = m.name.replace(/\d+/g, '#'); c[k] = (c[k] ?? 0) + (m.subMeshes?.length ?? 1); } return JSON.stringify(Object.entries(c).sort((x, y) => y[1] - x[1])) + ' particles ' + s.particleSystems.filter((p) => p.isStarted()).length + ' mirror ' + g.trucks.mirrorTex?.renderList.map((m) => m.name).join(' '); }));
  await w.ev(() => __DW__.op(47, 0)); await w.wait(130); await w.shot(join(out, `${tag}-4-shock.png`)); await w.wait(300); c = await car(); check('shock cage fired', c.shockCd > 0, c);
  await w.ev(() => { __DW__.give({ glass: 0 }); __DW__.game.outside = true; }); await w.wait(700); await w.shot(join(out, `${tag}-5-outside.png`));
  const errs = w.errors.filter((e) => !/502|favicon/.test(e)); check('no console errors', !errs.length, errs);
  await w.browser.close();
} catch (e) { bad++; console.log('gate broke', e.message); }
site.kill(); await new Promise((r) => setTimeout(r, 400)); rmSync(data, { recursive: true, force: true, maxRetries: 5 }); process.exit(bad ? 1 : 0);
