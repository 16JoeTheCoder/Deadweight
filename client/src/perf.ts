// Two ways of looking at the game without playing it: `?perf=1` measures this machine, `?shot=place,time,weather,n` takes the same pictures every time.
import type { LegKind } from '@shared/gen/leg';
import { legOf } from '@shared/match';
import type { Game } from './game';
import { settings } from './settings';
import type { Time, Weather } from './stage';

declare const __BUILD__: string;
interface P3 { x: number; y: number; z: number }
const frame = (): Promise<number> => new Promise((r) => requestAnimationFrame(r));
/** The road from the way in to the way out, from block to block. They are chosen before anything is built, so better buildings do not move the camera. */
function road(spec: Parameters<typeof legOf>[0]): P3[] {
  const l = legOf(spec), left = l.blocks.flatMap((b) => b.sockets.length > 1 ? [b.sockets] : []), out: P3[] = [{ x: l.start.x, y: 0, z: l.start.z }];
  const far = (a: P3, b: readonly number[]): number => Math.hypot(a.x - b[0], a.z - b[2]);
  for (;;) {
    const at = out[out.length - 1];
    let best = -1, from = 0, d = 12;
    left.forEach((s, i) => s.forEach((p, k) => { const q = far(at, p as unknown as number[]); if (q < d) { d = q; best = i; from = k; } }));
    if (best < 0) return out;
    const s = left.splice(best, 1)[0], b = s[from ? 0 : 1] as unknown as number[], a = s[from] as unknown as number[];
    out.push({ x: a[0], y: 0, z: a[2] }, { x: b[0], y: 0, z: b[2] });
  }
}
/** Wait until the level is drawn as it will stay. */
async function settled(game: Game): Promise<void> {
  const end = performance.now() + 15_000;
  while (!game.session.ready && performance.now() < end) await frame();
  await Promise.race([game.stage.scene.whenReadyAsync(), new Promise((r) => setTimeout(r, 8000))]);
  for (let i = 0; i < 20; i++) await frame();
}
function open(game: Game, seed: number, kind: LegKind, act: 1 | 2): P3[] {
  const leg = { seed, node: 0, kind, act }, way = road(leg);
  game.start('road', { leg }); game.held = false;
  // At least two points, whatever the leg looks like.
  return way.length > 1 ? way : [...way, { x: way[0].x, y: 0, z: way[0].z + 40 }];
}
const at = (l: number[], q: number): number => l.sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * q))] ?? 0;

/** Flies one leg on High, then on Low, and shows a line to send to a friend. */
export async function benchmark(game: Game, seconds = 20): Promise<string> {
  document.body.classList.add('home-up');
  const was = { graphics: settings.graphics, hurt: settings.hurt }, parts: string[] = [], gl = game.stage.engine.getGlInfo();
  const sign = Object.assign(document.createElement('div'), { className: 'measure' }); document.body.append(sign);
  settings.hurt = false;
  for (const g of ['high', 'low'] as const) {
    settings.graphics = g; sign.textContent = `Measuring ${g}. Keep this tab in front`;
    const way = open(game, 7, 'town', 1), ends = way.map((p, i) => (i ? Math.hypot(p.x - way[i - 1].x, p.z - way[i - 1].z) : 0));
    for (let i = 1; i < ends.length; i++) ends[i] += ends[i - 1];
    const whole = ends[ends.length - 1], put = (d: number): P3 => { let i = 1; while (i < way.length - 1 && ends[i] < d) i++; const a = way[i - 1], b = way[i], k = Math.min(1, (d - ends[i - 1]) / Math.max(0.01, ends[i] - ends[i - 1])); return { x: a.x + (b.x - a.x) * k, y: 0, z: a.z + (b.z - a.z) * k }; };
    let yaw = NaN;
    const look = (u: number): void => {
      const p = put(u * whole), q = put(Math.min(whole, u * whole + 9)), to = Math.hypot(q.x - p.x, q.z - p.z) > 0.5 ? Math.atan2(q.x - p.x, q.z - p.z) : yaw;
      yaw = Number.isNaN(yaw) ? to : yaw + Math.atan2(Math.sin(to - yaw), Math.cos(to - yaw)) * 0.06;
      // Slowly from side to side: a player looks about.
      game.fly = { x: p.x, y: 2.2, z: p.z, yaw: yaw + Math.sin(u * 40) * 0.5, pitch: 0.04 };
    };
    look(0); await settled(game);
    const gaps: number[] = [], gpu: number[] = [], cpu: number[] = [], draws: number[] = [], t0 = await frame();
    for (let last = t0, now = t0; now - t0 < seconds * 1000;) { look((now - t0) / (seconds * 1000)); now = await frame(); gaps.push(now - last); last = now; gpu.push(game.stage.gpuMs()); cpu.push(game.frameMs); draws.push(game.draws()); }
    parts.push(`${g} ${Math.round(1000 / at(gaps, 0.5))} fps (worst 5%: ${Math.round(1000 / at(gaps, 0.95))}), graphics ${at(gpu, 0.5).toFixed(1)} ms, main ${at(cpu, 0.5).toFixed(1)} ms, ${Math.round(at(draws, 0.5))} draws (${Math.round(at(draws, 1))} most)`);
  }
  Object.assign(settings, was); game.applySettings(); game.held = true;
  const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  const heapStr = mem ? ` | heap ${Math.round(mem.usedJSHeapSize / 1e6)} MB` : '';
  const texMb = game.textureMemoryMb();
  const texStr = texMb > 0 ? ` | tex ${texMb} MB` : '';
  const c = game.input.canvas, line = `Deadweight ${__BUILD__} | ${parts.join(' | ')}${heapStr}${texStr} | ${gl.renderer} | ${c.width}x${c.height} | ${navigator.hardwareConcurrency} threads`;
  const text = Object.assign(document.createElement('textarea'), { value: line, readOnly: true, rows: 5 });
  text.setAttribute('aria-label', 'Result');
  const copy = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Copy', onclick: () => { text.select(); document.execCommand('copy'); copy.textContent = 'Copied'; } });
  sign.replaceChildren(text, copy);
  (window as unknown as { __PERF__: string }).__PERF__ = line;
  return line;
}

const PLACES: LegKind[] = ['town', 'wadi', 'depot', 'checkpoint', 'ambush', 'finale'];
/** Pictures of one kind of place: by turns from the road and from above it, two to a leg, both acts. They end up in `__SHOTS__` and on the page. */
export async function photograph(game: Game, ask: string): Promise<void> {
  const [a, b, c, d] = ask.split(','), kind = PLACES.includes(a as LegKind) ? a as LegKind : 'town', n = Math.min(24, Math.max(1, Number(d) || 8));
  game.look = { time: (['day', 'dusk', 'night'].includes(b) ? b : 'day') as Time, weather: (['clear', 'dust', 'rain'].includes(c) ? c : 'clear') as Weather };
  document.body.classList.add('home-up');
  const shots: string[] = [], hurt = settings.hurt; settings.hurt = false;
  for (let i = 0; i < n; i++) {
    const leg = i >> 1, way = open(game, 101 + leg, kind, leg % 2 ? 2 : 1), high = i % 2;
    // Straight pieces of road only: a bend looks into a wall.
    const straight = way.flatMap((p, k) => { const q = way[k + 1]; return q && k && Math.hypot(q.x - p.x, q.z - p.z) > 20 && Math.min(Math.abs(q.x - p.x), Math.abs(q.z - p.z)) < 1 ? [[p, q]] : []; });
    const [p, q] = straight[(leg + high * 2) % straight.length] ?? [way[0], way[1]];
    const yaw = Math.atan2(q.x - p.x, q.z - p.z);
    // The menu may have put its squad there meanwhile.
    game.orbit = null; game.lineup.hide();
    game.fly = { x: p.x + (high ? 0 : Math.cos(yaw) * 1.5), y: high ? 8.5 : 1.7, z: p.z - (high ? 0 : Math.sin(yaw) * 1.5), yaw: yaw + (high ? 0.35 : 0), pitch: high ? 0.3 : 0 };
    await settled(game);
    game.frame(1 / 60); shots.push(game.input.canvas.toDataURL('image/png'));
  }
  settings.hurt = hurt; game.held = true;
  const box = Object.assign(document.createElement('div'), { className: 'shots' });
  shots.forEach((src, i) => { const l = Object.assign(document.createElement('a'), { href: src, download: `${kind}-${b}-${c}-${i + 1}.png` }); l.append(Object.assign(new Image(), { src, alt: `${kind} ${i + 1}` })); box.append(l); });
  document.body.append(box);
  (window as unknown as { __SHOTS__: string[] }).__SHOTS__ = shots;
}
