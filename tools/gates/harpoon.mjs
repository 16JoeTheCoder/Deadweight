// The harpoon in the real game: a bot drives, we stand at the bed gun, hook one of the dead by hand, look at it from the gun, from outside and from the driver's mirror, and cut it loose.
// node tools/gates/harpoon.mjs [--night] [--low] [--kind 2] [--port 5400] [--out folder]      Build the client first.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { open } from '../play.mjs';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const port = arg('--port', '5400'), out = arg('--out', '/tmp/dw-harpoon'), kind = Number(arg('--kind', '2')), night = process.argv.includes('--night'), low = process.argv.includes('--low'), tag = `${night ? 'night' : 'day'}-${low ? 'low' : 'high'}-${kind}`; mkdirSync(out, { recursive: true });
const data = mkdtempSync(join(tmpdir(), 'dw-harpoon-'));
const site = spawn('node', ['server/src/main.ts'], { cwd: new URL('../..', import.meta.url).pathname, env: { ...process.env, PORT: port, DATA: join(data, 'data') }, stdio: 'ignore' });
let bad = 0; const check = (name, ok, more) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${tag} ${name} ${JSON.stringify(more ?? '')}`); };
try {
  for (let i = 0; i < 200; i++) { try { if ((await fetch(`http://localhost:${port}/`)).ok) break; } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 100)); }
  const w = await open('', { base: `http://localhost:${port}` });
  await w.ev((g) => localStorage.setItem('deadweight.settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('deadweight.settings') || '{}'), graphics: g, autoGears: true })), low ? 'low' : 'high');
  await w.page.goto(`http://localhost:${port}/?mode=open&road=9&track=desert&dead=1`); await w.page.waitForFunction(() => window.__DW__?.game?.session?.ready, null, { timeout: 30000 }); await w.wait(800);
  await w.ev((n) => { const g = __DW__.game; g.openNightLock = n; if (!n) { const b = g.stage.blendMood; g.stage.blendMood = () => b(1, 0, 0, 'clear', 'open'); } __DW__.give({ along: 1300, calm: true }); }, night); await w.wait(1500);
  await w.ev(() => __DW__.give({ kit: [[0, 9 | 128]], seat: 2 })); await w.wait(7000);
  const car = () => w.ev(() => { const g = __DW__.game, t = g.session.truck; return t ? { kmh: Math.round(Math.hypot(t.now[7], t.now[9]) * 3.6), reel: { ...g.session.reels[t.id * 2] }, slot: g.input.slot, draws: g.draws() } : null; });
  check('at the gun of a truck that goes', (await car())?.kmh > 5, await car());
  // One of them beside the road ahead; the spear in hand, aimed at it all the while, off when it is near.
  const aim = (fire) => w.ev((f) => { const g = __DW__.game, s = g.session.s, r = g.session.reels[g.session.truck.id * 2], on = r.phase === 2, z = on ? g.session.zombies[r.who] : g.session.zombies.filter((q) => q.present).sort((a, b) => Math.hypot(a.x - s.x, a.z - s.z) - Math.hypot(b.x - s.x, b.z - s.z))[0]; if (!z) return 99; const dx = z.x - s.x, dz = z.z - s.z; g.input.script = { slot: 1, buttons: f ? 8 : 0, yaw: Math.atan2(dx, dz), pitch: Math.atan2(s.y + s.eye - z.y - (on ? -0.5 : 1.2), Math.hypot(dx, dz)) }; return Math.hypot(dx, dz); }, fire);
  // The crew may shoot it first, or the truck pass it by: three goes.
  for (let go = 0; go < 3 && (await car()).reel.phase !== 2; go++) {
    await w.ev((k) => { const g = __DW__.game, t = g.session.truck; __DW__.look(Math.atan2(t.axes[6], t.axes[8]), 0.05); setTimeout(() => __DW__.give({ dead: 4, kind: k, far: 60, spread: 8 }), 120); }, kind);
    await w.wait(300); for (let i = 0; i < 200 && (await aim(false)) > 17; i++) await w.wait(20);
    await w.shot(join(out, `${tag}-1-aim.png`));
    for (let i = 0; i < 40 && (await car()).reel.phase !== 2; i++) { await aim(i % 4 !== 3); if (i === 2) await w.shot(join(out, `${tag}-2-fly.png`)); await w.wait(50); }
  }
  await w.ev(() => { const c = __DW__.game.session, o = c.onEvent; window.__rig = []; c.onEvent = (e) => { if (e.bits >= 30 && e.bits < 37 && e.value < 50) window.__rig.push([e.type, e.bits, e.who, +e.value.toFixed(1)]); if (e.type >= 1) o.call(c, e); }; });
  let c = await car(); check('hooked by hand', c.reel.phase === 2, c);
  for (let i = 0; i < 40; i++) { await aim(false); await w.wait(50); }
  await w.shot(join(out, `${tag}-3-gunner.png`));
  await w.ev(() => { __DW__.game.input.script = null; const t = __DW__.game.session.truck; __DW__.orbit(Math.atan2(t.axes[6], t.axes[8]) + 0.55, 0.2, 17); }); await w.wait(400);
  await w.shot(join(out, `${tag}-4-outside.png`)); check('draws outside', (await car()).draws <= (low ? 95 : 150), await car());
  await w.ev(() => { const t = __DW__.game.session.truck; __DW__.orbit(Math.atan2(t.axes[6], t.axes[8]) + 1.3, 0.12, 15); }); await w.wait(700); await w.shot(join(out, `${tag}-5-side.png`));
  // The driver's own seat, eyes on the mirror.
  await w.ev(() => { __DW__.orbit(null); __DW__.give({ seat: 0 }); }); await w.wait(900);
  await w.ev(() => { const t = __DW__.game.session.truck; __DW__.game.input.script = { mz: 1 }; __DW__.look(Math.atan2(t.axes[6], t.axes[8]) + 0.25, 0.02); }); await w.wait(900);
  await w.shot(join(out, `${tag}-6-mirror.png`)); c = await car(); const said = await w.ev(() => window.__rig);
  // What it was dragged into on the way may have killed it: then the line came free (35) by itself.
  check('still on the line for the driver, or dead of the ride', c.reel.phase === 2 || said.some((e) => e[1] === 35), [said, c]);
  await w.ev(() => __DW__.op(56, 0)); await w.wait(150); await w.shot(join(out, `${tag}-7-cut.png`)); await w.wait(500); c = await car(); check('cut', c.reel.phase !== 2, c);
  const errs = w.errors.filter((e) => !/502|favicon/.test(e)); check('no console errors', !errs.length, errs);
  await w.browser.close();
} catch (e) { bad++; console.log('gate broke', e.message); }
site.kill(); await new Promise((r) => setTimeout(r, 400)); rmSync(data, { recursive: true, force: true, maxRetries: 5 }); process.exit(bad ? 1 : 0);
