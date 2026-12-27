import type { LegKind } from '@shared/gen/leg';
import { MODES, type Mode } from '@shared/match';
import { loadAssets } from './assets';
import { installDebug } from './debug';
import { Game } from './game';
import { Hud } from './hud';
import { logo } from './icons';
import { fetchLate } from './late';
import { Menu } from './menu';
import { Input } from './input';
import { benchmark, photograph } from './perf';
import { createStage } from './stage';

/** URL options: ?mode=range|yard|sandbox skips the menu, ?net=100,5 (round trip ms, loss %) ?bots=8 (load test, replaces the range dummies), ?perf=1 (measures this machine), ?shot=town,dusk,clear,8 (the same pictures every time), and ?mode=road&leg=7&kind=town&act=1 for one generated leg. */
async function main(): Promise<void> {
  const q = new URLSearchParams(location.search), [rttMs, lossPct] = (q.get('net') ?? '0,0').split(',').map(Number);
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const load = document.getElementById('load')!, bar = (p: number) => load.style.setProperty('--p', `${Math.round(p * 100)}%`);
  load.firstElementChild!.outerHTML = logo();
  const stage = createStage(canvas);
  const assets = await loadAssets((p) => bar(p * 0.8));
  const game = new Game(stage, assets, new Hud(document.getElementById('hud')!), new Input(canvas), {
    rttMs: rttMs || 0, lossPct: lossPct || 0, bots: Number(q.get('bots') ?? 0), wave: Number(q.get('wave') ?? 1),
    leg: q.has('leg') ? { seed: Number(q.get('leg')), node: 0, kind: (q.get('kind') ?? 'town') as LegKind, act: q.get('act') === '2' ? 2 : 1 } : undefined,
    open: q.has('road') || q.has('trucks') || q.has('trip') || q.has('dead') || q.has('haul') ? {
      seed: Number(q.get('road') ?? 7),
      trucks: Number(q.get('trucks') ?? 1),
      length: q.get('trip') === 'long' || q.get('length') === 'long' || q.has('haul') ? 'long' : 'short',
      trip: q.get('trip') !== '0',
      track: q.get('track') === 'europe' ? 'europe' : 'desert',
      dead: q.get('dead') === '1' || q.get('dead') === 'true',
      haul: q.get('haul') === '1' || q.get('haul') === 'true',
    } : undefined,
  });
  installDebug(game);
  const menu = new Menu(game), mode = q.get('mode');
  // Tests and links can skip the menu with ?mode=range, yard or sandbox.
  const perf = q.has('perf'), shot = q.get('shot');
  if (perf || shot !== null) { /* nobody plays */ } else if (MODES.includes(mode as Mode)) menu.play(mode as Mode); else menu.show('start');
  window.addEventListener('resize', () => stage.engine.resize());
  bar(0.9);
  // Compile shaders first, so play does not start on a blank screen. Start anyway if one never gets ready.
  await Promise.race([stage.scene.whenReadyAsync(), new Promise((r) => setTimeout(r, 6000))]);
  bar(1); load.classList.add('off'); setTimeout(() => load.remove(), 400);
  // Now, not sooner: what was left out of the first download.
  requestIdleCallback(fetchLate, { timeout: 500 });
  stage.engine.runRenderLoop(() => {
    const dt = Math.min(0.1, stage.engine.getDeltaTime() / 1000);
    if (menu.bench.open) menu.bench.frame(dt); else if (!game.paused) game.frame(dt);
  });
  if (perf) await benchmark(game, Number(q.get('perf')) > 1 ? Number(q.get('perf')) : 20); else if (shot !== null) await photograph(game, shot);
}

main().catch((error) => {
  console.error(error);
  const box = document.createElement('pre');
  box.className = 'fail';
  box.textContent = `The game could not start: ${error}\n\nIf this mentions WebGL, turn on hardware acceleration in your browser settings and reload.`;
  document.body.replaceChildren(box);
});
