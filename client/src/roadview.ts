// The road trip as seen: drones, cameras, what lies about, the signs that say where to go, the heat over your head, and the map.
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { FresnelParameters } from '@babylonjs/core/Materials/fresnelParameters';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Collider } from '@shared/collide';
import { Note, allied, type GameEvent } from '@shared/contracts';
import type { Leg } from '@shared/gen/leg';
import type { View } from '@shared/net';
import { PARTS } from '@shared/parts';
import { DroneState, Loot, RoadPhase, lootKind, type RoadMode, type RoadView } from '@shared/road-types';
import { Cell, type Effects } from './fx';
import { shape } from './gear';
import { ICONS, icon, safe, type Icon } from './icons';
import type { Models } from './soldier';

const STEEL = [0.42, 0.43, 0.44], DARK = [0.1, 0.1, 0.11], RED = [0.72, 0.2, 0.1], SAND = [0.55, 0.45, 0.29], BLUE = [0.3, 1.1, 1.3], AMBER = [1.5, 0.95, 0.25], PAINT = [0.95, 0.9, 0.78];
/** Boxes as [x, y, z, width, height, depth, red, green, blue]. */
const SHAPES: Record<string, number[][]> = {
  drone: [[0, 0, 0, 0.42, 0.14, 0.5, ...DARK], [0, 0.08, -0.04, 0.26, 0.06, 0.3, ...SAND], [0.34, 0.04, 0.3, 0.5, 0.02, 0.05, ...STEEL], [-0.34, 0.04, 0.3, 0.5, 0.02, 0.05, ...STEEL], [0.34, 0.04, -0.3, 0.5, 0.02, 0.05, ...STEEL], [-0.34, 0.04, -0.3, 0.5, 0.02, 0.05, ...STEEL], [0.2, 0, 0, 0.06, 0.06, 0.62, ...DARK], [-0.2, 0, 0, 0.06, 0.06, 0.62, ...DARK], [0, -0.12, 0.16, 0.14, 0.12, 0.14, ...RED]],
  camera: [[0, 0, 0.05, 0.16, 0.15, 0.4, ...SAND], [0, 0.09, 0.08, 0.2, 0.03, 0.46, ...DARK], [0, 0, 0.26, 0.11, 0.11, 0.02, ...RED]],
  cell: [[0, 0, 0, 0.3, 0.42, 0.3, ...DARK], [0, 0.04, 0, 0.32, 0.12, 0.32, ...AMBER], [0, -0.12, 0, 0.32, 0.06, 0.32, ...AMBER], [0, 0.24, 0, 0.14, 0.06, 0.14, ...STEEL]],
  [`loot${Loot.FUEL}`]: [[0, 0.24, 0, 0.36, 0.48, 0.18, ...RED], [0, 0.52, 0, 0.2, 0.05, 0.05, ...DARK], [0.12, 0.5, 0, 0.07, 0.08, 0.07, ...DARK], [0, 0.3, 0, 0.37, 0.05, 0.19, ...PAINT], [0, 0.18, 0, 0.37, 0.05, 0.19, ...PAINT], [0.36, 0.2, 0.12, 0.18, 0.4, 0.34, ...RED], [0.36, 0.43, 0.12, 0.05, 0.05, 0.2, ...DARK]],
  [`loot${Loot.SCRAP}`]: [[0, 0.1, 0, 0.6, 0.2, 0.4, ...STEEL], [0.14, 0.26, 0.04, 0.3, 0.14, 0.2, ...AMBER], [-0.16, 0.24, -0.04, 0.12, 0.3, 0.12, ...DARK], [-0.24, 0.12, 0.2, 0.2, 0.1, 0.3, ...SAND]],
  [`loot${Loot.PART}`]: [[0, 0.12, 0, 0.9, 0.22, 0.34, ...DARK], [0, 0.15, 0, 0.14, 0.24, 0.36, ...AMBER], [0, 0.24, 0, 0.92, 0.02, 0.36, ...SAND], [0.2, 0.14, 0.18, 0.08, 0.08, 0.02, ...STEEL], [-0.2, 0.14, 0.18, 0.08, 0.08, 0.02, ...STEEL]],
  [`loot${Loot.UPGRADE}`]: [[0, 0.17, 0, 0.44, 0.34, 0.34, ...STEEL], [0, 0.36, 0, 0.46, 0.04, 0.36, ...DARK], [0, 0.2, 0.175, 0.16, 0.12, 0.02, ...BLUE]],
  [`loot${Loot.CHASSIS}`]: [[0, 0.06, 0, 0.7, 0.1, 0.5, ...DARK], [0, 0.75, 0, 0.4, 0.55, 0.24, ...SAND], [0.12, 0.3, 0, 0.14, 0.42, 0.16, ...STEEL], [-0.12, 0.3, 0, 0.14, 0.42, 0.16, ...STEEL], [0, 1.06, 0, 0.1, 0.06, 0.1, ...STEEL]],
};
export const LOOT_ICON: Record<number, Icon> = { [Loot.FUEL]: 'fuel', [Loot.SCRAP]: 'scrap', [Loot.PART]: 'part', [Loot.UPGRADE]: 'upgrade', [Loot.CHASSIS]: 'chassis' };
/** From how far each kind of thing is marked: fuel first, everything else when you look around. */
const SEEN_FROM: Record<number, number> = { [Loot.FUEL]: 95, [Loot.SCRAP]: 32, [Loot.PART]: 42, [Loot.UPGRADE]: 55, [Loot.CHASSIS]: 55 };
const NEWS: Record<number, [Icon, string, string?]> = {
  [Note.STEAL]: ['cell', 'Take it'], [Note.HOLD]: ['holdout', 'Hold'], [Note.GO]: ['exit', 'Get through'], [Note.SEEN]: ['eye', 'Spotted', 'bad'], [Note.BLOWN]: ['uniform', 'Cover blown', 'bad'], [Note.DRESSED]: ['uniform', 'Disguised'], [Note.REINFORCED]: ['siren', 'More coming', 'bad'], [Note.HUNTERS]: ['chief', 'Hunters', 'bad'],
  [Note.CHIEF]: ['chief', 'Hunter down'], [Note.WAVE]: ['wave', 'Wave', 'bad'], [Note.GATE]: ['exit', 'Gate open'], [Note.CELL]: ['cell', ''], [Note.CAMERA_DOWN]: ['camera', 'Down'], [Note.DRONE_DOWN]: ['drone', 'Down'], [Note.WON]: ['finale', 'Clear'], [Note.LOST]: ['lost', 'All lost', 'bad'], [Note.FUEL]: ['fuel', '+1'], [Note.CHASSIS]: ['chassis', '+1'],
};
const UPS: Record<number, Icon> = { 1: 'shield', 2: 'optics', 4: 'actuators' };
const SIZE = 640;
type Spot = { x: number; y: number; z: number };

export class RoadHud {
  private readonly root = document.createElement('div');
  private readonly heat: HTMLElement; private readonly eye: HTMLElement; private readonly top: HTMLElement; private readonly news: HTMLElement; private readonly chart: HTMLCanvasElement;
  private readonly signs = new Map<string, HTMLElement>();
  private readonly cache = new Map<string, string>();
  private leg: Leg | null = null; private mode: RoadMode = 'road';
  private readonly drones: { mesh: Mesh; cone: Mesh; x: number; y: number; z: number; yaw: number }[] = [];
  private readonly cams: Mesh[] = []; private readonly loot: (Mesh | null)[] = []; private cell: Mesh | null = null;
  private paper: HTMLCanvasElement | null = null; private readonly seen = new Map<number, number>(); private turn = 0;
  private readonly glow: StandardMaterial[] = [];
  private readonly models: Models; private readonly fx: Effects;
  /** What part of the world the map shows: its middle and half its width. */
  private midX = 0; private midZ = 0; private half = 158;
  mapOpen = false; private smoke = 0; private t = 0;

  constructor(parent: HTMLElement, models: Models, fx: Effects) {
    this.models = models; this.fx = fx;
    this.root.className = 'road'; this.root.hidden = true;
    this.root.innerHTML = `<div class="top"><div class="heatbar">${icon('heat')}<i></i></div><div class="eyebox">${icon('eye')}${icon('low', 'isLow')}</div><div class="task"></div></div><div class="newslist"></div><canvas class="chart" width="${SIZE}" height="${SIZE}" hidden></canvas>`;
    parent.append(this.root);
    const q = (c: string) => this.root.querySelector<HTMLElement>(c)!;
    this.heat = q('.heatbar'); this.eye = q('.eyebox'); this.top = q('.task'); this.news = q('.newslist'); this.chart = q('.chart') as HTMLCanvasElement;
  }
  get on(): boolean { return this.leg !== null; }

  reset(leg: Leg | null, mode: RoadMode, col: Collider): void {
    for (const d of this.drones) { d.mesh.dispose(); d.cone.dispose(); }
    for (const m of [...this.cams, ...this.loot, this.cell]) m?.dispose();
    for (const e of this.signs.values()) e.remove();
    this.drones.length = this.cams.length = this.loot.length = 0; this.cell = null; this.signs.clear(); this.cache.clear(); this.seen.clear(); this.news.replaceChildren(); this.paper = null;
    this.leg = leg; this.mode = mode; this.col = col; this.root.hidden = !leg; this.showMap(false);
    if (!leg) return;
    const all = [leg.start, leg.exit, leg.objective, ...leg.loot, ...leg.cameras, ...leg.lookouts, ...leg.spawns], xs = all.map((q) => q.x), zs = all.map((q) => q.z), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    this.midX = (x0 + x1) / 2; this.midZ = (z0 + z1) / 2; this.half = Math.max(x1 - x0, z1 - z0) / 2 + 22;
    leg.cameras.forEach((c) => { const m = this.make('camera'); m.position.set(c.x, c.y, c.z); this.cams.push(m); });
    leg.loot.forEach((l, i) => { const m = this.make(`loot${lootKind(leg.hash, i)}`); m.position.set(l.x, l.y, l.z); m.rotationQuaternion = Quaternion.RotationYawPitchRoll(l.yaw, 0, 0); this.loot.push(m); });
  }
  private col!: Collider;
  private make(name: string): Mesh { const m = this.models.copy(shape(this.models, `road-${name}`, SHAPES[name]), `road-${name}`, null); m.rotationQuaternion = Quaternion.Identity(); m.receiveShadows = true; m.setEnabled(true); return m; }
  /** A cone of light under a drone: pale, amber, red. */
  private light(state: number): StandardMaterial {
    const i = state >= DroneState.CHASE ? 2 : state === DroneState.CURIOUS ? 1 : 0;
    return this.glow[i] ??= (() => { const m = new StandardMaterial(`cone${i}`, this.models.stage.scene); m.disableLighting = true; m.emissiveColor = [new Color3(1, 0.93, 0.75), new Color3(1, 0.65, 0.15), new Color3(1, 0.2, 0.08)][i]; m.alpha = [0.07, 0.12, 0.17][i]; m.backFaceCulling = false; m.disableDepthWrite = true;
      // Seen edge on it is thin air: no hard line against the sky.
      const f = m.opacityFresnelParameters = new FresnelParameters(); f.leftColor = new Color3(-m.alpha * 1.6, 0, 0); f.rightColor = Color3.Black(); f.bias = 0.1; f.power = 1.2;
      return m; })();
  }

  event(e: GameEvent): void {
    if (e.bits === Note.PART) this.tell('part', PARTS[e.value]?.name ?? '+1');
    else if (e.bits === Note.SCRAP) this.tell('scrap', `+${e.value}`);
    else if (e.bits === Note.UPGRADE) this.tell(UPS[e.value] ?? 'upgrade', '+1');
    else if (e.bits === Note.WAVE) this.tell('wave', String(e.value), 'bad');
    else if (e.bits === Note.CELL) this.tell('cell', e.value === 2 ? 'Too hot!' : 'Got it', e.value === 2 ? 'bad' : '');
    else if (NEWS[e.bits]) this.tell(...NEWS[e.bits]);
  }
  private tell(i: Icon, text: string, cls = ''): void {
    const d = document.createElement('div');
    d.className = cls; d.innerHTML = icon(i) + `<b>${safe(text)}</b>`;
    this.news.append(d);
    if (this.news.children.length > 3) this.news.firstChild!.remove();
    setTimeout(() => d.remove(), 2600);
  }

  /** `at` puts a point on the screen; `cam` is where we look from. */
  update(dt: number, r: RoadView, me: View, cam: { x: number; y: number; z: number; yaw: number }, at: (p: Spot) => { x: number; y: number } | null, bodies: Iterable<View>, team: number, low: boolean): void {
    const { leg } = this;
    if (!leg) return;
    this.t += dt;
    const k = 1 - Math.exp(-12 * dt);
    r.drones.forEach((d, i) => {
      const o = this.drones[i] ??= (() => { const mesh = this.make('drone'), cone = CreateCylinder('cone', { height: 1, diameterTop: 0, diameterBottom: 1.7, tessellation: 28, cap: 0 }, this.models.stage.scene);
        // Brightest under the lamp, gone before the ground.
        const at = cone.getVerticesData(VertexBuffer.PositionKind)!; cone.setVerticesData(VertexBuffer.ColorKind, Array.from(at).filter((_, k) => k % 3 === 1).flatMap((y) => [1, 1, 1, y > 0 ? 1.6 : 0])); cone.hasVertexAlpha = true; cone.isPickable = false; cone.rotationQuaternion = Quaternion.Identity(); return { mesh, cone, x: d.x, y: d.y, z: d.z, yaw: d.yaw }; })();
      const on = d.state !== DroneState.GONE;
      if (o.mesh.isEnabled() !== on) o.mesh.setEnabled(on);
      const lit = on && d.state !== DroneState.FALLING && Math.hypot(d.x - cam.x, d.z - cam.z) < (low ? 60 : 130);
      if (o.cone.isEnabled() !== lit) o.cone.setEnabled(lit);
      if (!on) return;
      o.x += (d.x - o.x) * k; o.y += (d.y - o.y) * k; o.z += (d.z - o.z) * k;
      o.yaw += Math.atan2(Math.sin(d.yaw - o.yaw), Math.cos(d.yaw - o.yaw)) * k;
      o.mesh.position.set(o.x, o.y + Math.sin(this.t * 3 + i) * 0.05, o.z);
      Quaternion.RotationYawPitchRollToRef(o.yaw, d.state === DroneState.CHASE ? 0.2 : 0.06, 0, o.mesh.rotationQuaternion!);
      if (!lit) return;
      // Leaning ahead as the eye does; long enough to touch the ground.
      const h = Math.max(3, Math.min(16, o.y - leg.start.y)), tilt = 0.58;
      o.cone.material = this.light(d.state); o.cone.scaling.set(h, h, h);
      Quaternion.RotationYawPitchRollToRef(o.yaw, -tilt, 0, o.cone.rotationQuaternion!);
      o.cone.position.set(o.x + Math.sin(o.yaw) * Math.sin(tilt) * h / 2, o.y - Math.cos(tilt) * h / 2, o.z + Math.cos(o.yaw) * Math.sin(tilt) * h / 2);
      if (d.state === DroneState.CHASE) this.sign(`drone${i}`, at, { x: o.x, y: o.y + 0.7, z: o.z }, 'drone', 'bad', '');
      else this.drop(`drone${i}`);
    });
    r.cameras.forEach((c, i) => { const m = this.cams[i]; if (!m) return; const near = Math.hypot(m.position.x - cam.x, m.position.z - cam.z) < (low ? 60 : 130); if (m.isEnabled() !== near) m.setEnabled(near); Quaternion.RotationYawPitchRollToRef(c.yaw, c.state ? 0.3 : 0.9, 0, m.rotationQuaternion!); if (c.state === 2) this.sign(`cam${i}`, at, { x: m.position.x, y: m.position.y + 0.4, z: m.position.z }, 'camera', 'bad', ''); else this.drop(`cam${i}`); });
    leg.loot.forEach((l, i) => {
      const there = (r.loot & (1 << i)) !== 0, d = Math.hypot(l.x - me.x, l.z - me.z), m = this.loot[i], kind = lootKind(leg.hash, i), show = there && Math.hypot(l.x - cam.x, l.z - cam.z) < (low ? 50 : 140);
      if (m && m.isEnabled() !== show) m.setEnabled(show);
      if (there && d < SEEN_FROM[kind]) this.sign(`loot${i}`, at, { x: l.x, y: l.y + 0.9, z: l.z }, LOOT_ICON[kind], `loot k${kind}`, d > 8 ? `${Math.round(d)}` : ''); else this.drop(`loot${i}`);
    });

    const c = r.cell, mine = c?.holder === me.id, need = this.mode === 'extract' && !c?.have;
    if (c && this.mode !== 'holdout') {
      this.cell ??= this.make('cell');
      this.cell.setEnabled(!mine);
      if (c.holder >= 0) this.cell.position.set(c.x, c.y, c.z); else { this.cell.position.x += (c.x - this.cell.position.x) * k; this.cell.position.y += (c.y - this.cell.position.y) * k; this.cell.position.z += (c.z - this.cell.position.z) * k; }
      if (c.burn > 0.55 && (this.smoke -= dt) < 0) { this.smoke = 0.1; this.fx.spawn(Cell.SMOKE, false, c.x, c.y + 0.3, c.z, 0, 1.4, 0, 0.1, 0.6, 0.8, 0.4 + c.burn * 0.5, 0.3, 0.2, 0.5, 1, 0.2); }
    }
    if (c && !mine && r.phase < RoadPhase.WON) this.guide('cell', at, cam, me, { x: c.x, y: c.y + 0.7, z: c.z }, this.mode === 'holdout' ? 'computer' : 'cell', need ? 'dest' : ''); else this.drop('cell');
    const open = this.mode !== 'holdout' && !need && (leg.kind !== 'finale' || r.timer === 0);
    if (open && r.phase < RoadPhase.WON) this.guide('exit', at, cam, me, { x: leg.exit.x, y: leg.exit.y + 2.2, z: leg.exit.z }, 'road', 'dest', this.waiting(me, bodies, team)); else this.drop('exit');
    // Whoever is about to know you.
    if (r.watcher && r.suspicion > 0.05) { this.sign('watch', at, r.watcher, 'eye', r.suspicion > 0.6 ? 'watch bad' : 'watch', ''); this.signs.get('watch')?.style.setProperty('--v', r.suspicion.toFixed(2)); } else this.drop('watch');

    const hold = r.phase === RoadPhase.HOLD || leg.kind === 'finale';
    this.put('heat', `${r.heat.toFixed(0)}${hold}${r.low}`, () => { this.heat.hidden = this.eye.hidden = hold; this.heat.style.setProperty('--v', (r.heat / 100).toFixed(3)); this.heat.classList.toggle('falling', r.low); });
    this.put('eye', `${r.suspicion.toFixed(1)}${r.phase}${r.low}`, () => { this.eye.className = `eyebox${r.phase === RoadPhase.ALARM ? ' bad' : ''}${r.low ? ' hid' : ''}`; this.eye.style.setProperty('--v', r.suspicion.toFixed(2)); });
    const secs = Math.ceil(r.timer), clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
    const task = hold && r.phase < RoadPhase.WON ? `${r.wave ? icon('wave') + `<b>${r.wave}</b>` : ''}${r.left ? icon('foe') + `<b>${r.left}</b>` : ''}${this.mode === 'holdout' ? icon('computer') + `<b class="${c && c.burn > 0.5 ? 'bad' : ''}">${Math.round(r.progress * 100)}%</b>` : secs ? icon('clock') + `<b>${clock}</b>` : ''}` : mine ? `${icon('cell')}<i class="burn" style="--v:${c!.burn.toFixed(2)}"></i>` : '';
    this.put('task', task, () => { this.top.innerHTML = task; });
    this.scout(bodies, team);
    if (this.mapOpen) this.drawMap(r, me, cam.yaw, bodies, team);
  }
  private put(key: string, v: string, f: () => void): void { if (this.cache.get(key) !== v) { this.cache.set(key, v); f(); } }

  private get(key: string, i: Icon, cls: string): HTMLElement {
    let e = this.signs.get(key);
    if (!e) { e = document.createElement('div'); this.root.append(e); this.signs.set(key, e); e.innerHTML = `${icon(i)}<b></b>`; }
    this.put(`c${key}`, cls, () => { e!.className = `spotsign ${cls}`; });
    return e;
  }
  private drop(key: string): void { const e = this.signs.get(key); if (e) { e.remove(); this.signs.delete(key); this.cache.delete(`c${key}`); this.cache.delete(`t${key}`); } }
  private sign(key: string, at: (p: Spot) => { x: number; y: number } | null, p: Spot, i: Icon, cls: string, text: string): void {
    const s = at(p), e = this.get(key, i, cls), on = !!s && s.x > 0 && s.x < innerWidth && s.y > 0 && s.y < innerHeight;
    if (e.hidden === on) e.hidden = !on;
    if (!on) return;
    e.style.transform = `translate(${s!.x.toFixed(0)}px,${s!.y.toFixed(0)}px)`;
    this.put(`t${key}`, text, () => { e.lastElementChild!.textContent = text; });
  }
  /** A sign that never leaves the screen: at its edge when the place is behind you. */
  private guide(key: string, at: (p: Spot) => { x: number; y: number } | null, cam: { x: number; z: number; yaw: number }, me: View, p: Spot, i: Icon, cls: string, instead = ''): void {
    const s = at(p), e = this.get(key, i, cls), m = 46, w = innerWidth, h = innerHeight;
    let x = 0, y = 0;
    if (s && s.x > m && s.x < w - m) { x = s.x; y = Math.max(m + 40, Math.min(h * 0.72, s.y)); }
    else { const a = Math.atan2(p.x - cam.x, p.z - cam.z) - cam.yaw; x = Math.sin(a) > 0 ? w - m : m; y = h * 0.45; }
    e.hidden = false;
    e.style.transform = `translate(${x.toFixed(0)}px,${y.toFixed(0)}px)`;
    const d = instead || `${Math.round(Math.hypot(p.x - me.x, p.z - me.z))} m`;
    this.put(`t${key}`, d, () => { e.lastElementChild!.textContent = d; });
  }

  /** At the truck it says who is still missing: nobody drives off alone. */
  private waiting(me: View, bodies: Iterable<View>, team: number): string {
    const { x, z } = this.leg!.exit;
    if (Math.hypot(me.x - x, me.z - z) > 14) return '';
    let here = 0, all = 0;
    for (const v of bodies) if (v.alive && allied(v.team, team)) { all++; if (Math.hypot(v.x - x, v.z - z) < 22) here++; }
    return `${here}/${all} here`;
  }

  // ---------------------------------------------------------------- the map
  showMap(on = !this.mapOpen): void { this.mapOpen = on && !!this.leg; this.chart.hidden = !this.mapOpen; }
  /** One look a frame: which enemies does one of ours, or a camera of ours, have in sight? */
  private scout(bodies: Iterable<View>, team: number): void {
    const all = [...bodies], foes = all.filter((v) => v.alive && !allied(v.team, team));
    if (!foes.length || !this.mapOpen) return;
    const f = foes[this.turn++ % foes.length];
    for (const o of all) if (o.alive && allied(o.team, team) && Math.hypot(o.x - f.x, o.z - f.z) < 70 && this.col.clear(o.x, o.y + 1.6, o.z, f.x, f.y + 1.2, f.z)) { this.seen.set(f.id, this.t); return; }
    if (this.mode === 'holdout') for (const [i, c] of this.leg!.cameras.entries()) if (this.cache.get(`dead${i}`) !== '1' && Math.hypot(c.x - f.x, c.z - f.z) < 40 && this.col.clear(c.x, c.y, c.z, f.x, f.y + 1.2, f.z)) { this.seen.set(f.id, this.t); return; }
  }
  /** The ground from above, drawn once: lighter is higher. */
  private sheet(): HTMLCanvasElement {
    if (this.paper) return this.paper;
    const c = this.paper = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE }), g = c.getContext('2d')!, k = SIZE / (this.half * 2);
    g.fillStyle = '#2b2116'; g.fillRect(0, 0, SIZE, SIZE);
    for (const b of [...this.leg!.level.brushes].sort((a, q) => a.max[1] - q.max[1])) {
      const h = b.max[1], w = (b.max[0] - b.min[0]) * k, d = (b.max[2] - b.min[2]) * k;
      if (h < 0.4 && w * d > 900) g.fillStyle = '#3a2d1d'; else { const v = Math.min(1, Math.max(0, h) / 11); g.fillStyle = `rgb(${84 + v * 130},${66 + v * 112},${42 + v * 82})`; }
      g.fillRect((b.min[0] - this.midX + this.half) * k, SIZE - (b.max[2] - this.midZ + this.half) * k, Math.max(1, w), Math.max(1, d));
    }
    return c;
  }
  private readonly paths = new Map<Icon, Path2D>();
  private stamp(g: CanvasRenderingContext2D, i: Icon, x: number, z: number, size: number, colour: string): void {
    const k = SIZE / (this.half * 2), p = this.paths.get(i) ?? new Path2D(ICONS[i]);
    this.paths.set(i, p);
    g.save(); g.translate((x - this.midX + this.half) * k - size / 2, SIZE - (z - this.midZ + this.half) * k - size / 2);
    g.fillStyle = '#17110bdd'; g.fillRect(-4, -4, size + 8, size + 8);
    g.scale(size / 24, size / 24); g.fillStyle = colour; g.fill(p, 'evenodd'); g.restore();
  }
  private drawMap(r: RoadView, me: View, yaw: number, bodies: Iterable<View>, team: number): void {
    const leg = this.leg!, g = this.chart.getContext('2d')!, k = SIZE / (this.half * 2), px = (x: number) => (x - this.midX + this.half) * k, pz = (z: number) => SIZE - (z - this.midZ + this.half) * k;
    g.drawImage(this.sheet(), 0, 0);
    r.cameras.forEach((c, i) => { this.cache.set(`dead${i}`, c.state ? '0' : '1'); if (this.mode === 'holdout') { const q = leg.cameras[i]; g.fillStyle = c.state ? '#8fc6c922' : '#0000'; g.beginPath(); g.arc(px(q.x), pz(q.z), 40 * k, 0, 7); g.fill(); this.stamp(g, 'camera', q.x, q.z, 13, c.state ? '#8fc6c9' : '#7a5b3c'); } });
    leg.loot.forEach((l, i) => { if (r.loot & (1 << i)) { const kind = lootKind(leg.hash, i); this.stamp(g, LOOT_ICON[kind], l.x, l.z, kind === Loot.FUEL ? 18 : 13, kind === Loot.FUEL ? '#ff8a5c' : '#ffd894'); } });
    if (this.mode !== 'holdout') this.stamp(g, 'road', leg.exit.x, leg.exit.z, 24, '#f4ead8');
    if (r.cell) this.stamp(g, this.mode === 'holdout' ? 'computer' : 'cell', r.cell.x, r.cell.z, 22, '#ffd894');
    for (const v of bodies) {
      const friend = allied(v.team, team);
      if (!v.alive || v.id === me.id || (!friend && this.t - (this.seen.get(v.id) ?? -9) > 2.5)) continue;
      g.fillStyle = friend ? '#8fc6c9' : '#ff6a3d'; g.beginPath(); g.arc(px(v.x), pz(v.z), 5, 0, 7); g.fill();
    }
    g.save(); g.translate(px(me.x), pz(me.z)); g.rotate(yaw); g.fillStyle = '#fff'; g.strokeStyle = '#17110b'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -11); g.lineTo(7, 8); g.lineTo(0, 4); g.lineTo(-7, 8); g.closePath(); g.stroke(); g.fill(); g.restore();
  }
}
