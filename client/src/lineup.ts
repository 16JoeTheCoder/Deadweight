// The squad when nobody is shooting: round a fire behind the start menu, each busy with something, and shoulder to shoulder
// at the truck, where the screen's columns say who stands where and limbs change hands.
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import { FULL_BODY_MASK, LimbBit, Move, setOrigin } from '@shared/contracts';
import { newView, type View } from '@shared/net';
import { lookFor } from '@shared/looks';
import { clamp, smooth } from '@shared/math';
import type { CrewBody } from '@shared/road-types';
import { BARE, DARK, Forge, mul, type V } from './forge';
import { Cell } from './fx';
import type { Game } from './game';
import { icon, safe } from './icons';
import { CALM, FIVE_MEET, FIVE_THROW, HEADLESS, IDLES, TRIP, type Act, type Actor } from './idles';
import { TRUCK_SCALE } from '@shared/truck';
import { buildPickup, type Pickup } from './pickup';
import { Soldier } from './soldier';

export interface Member { name: string; you?: boolean; bot?: boolean; ready?: boolean; mask?: number; weapon?: number; look?: number }
/** Sideways and ahead of the middle, in the order the places fill up, and what stands there. */
const PLACES: { side: number; on: number; at?: 'seat' | 'wall' }[] = [{ side: 0, on: 0.75 }, { side: -1.02, on: 0.1 }, { side: 0.98, on: 0.15 }, { side: -2.05, on: -0.15, at: 'seat' }, { side: 1.8, on: -0.55, at: 'wall' }, { side: 0.55, on: -1.1 }];
const LIMBS = [LimbBit.ARM_L, LimbBit.ARM_R, LimbBit.LEG_L, LimbBit.LEG_R], LENS = 0.75;
interface Stand { body: Soldier; view: View; tag: HTMLElement; key: string; act: Act | null; actor: Actor; end: boolean; gag: boolean }
interface Flight { mesh: Mesh; from: Stand; to: Stand; bit: number; t: number }

export class Lineup {
  private readonly root = document.createElement('div');
  private readonly bodies: Stand[] = [];
  private readonly game: Game;
  private list: Member[] = [];
  private t = 0; private nextGag = 18;
  on = false;
  at = { x: 0, y: 0, z: 0, yaw: 0 };
  private camp: Mesh[] = []; private tin: Mesh | null = null; private truck: Pickup | null = null; private readonly place = { x: NaN, z: 0 };
  /** At the truck: the crew, and the boxes on the page they stand in. */
  private crew: CrewBody[] | null = null; private boxes: () => (DOMRect | null)[] = () => [];
  private flights: Flight[] = [];
  /** What is in hand on the page: whose limb. */
  picked: { slot: number; limb: number } | null = null;
  constructor(game: Game) { this.game = game; this.root.className = 'lineup'; this.root.hidden = true; document.body.append(this.root); }

  show(list: Member[]): void { if (this.crew) this.empty(); this.list = list; this.on = true; this.root.hidden = false; }
  /** The same robots in the columns of the squad screen. What changed since last time is acted out. */
  work(crew: CrewBody[], names: string[], boxes: () => (DOMRect | null)[]): void {
    const was = this.crew;
    if (!was) this.empty();
    this.crew = crew.map((c) => ({ ...c, limbs: [...c.limbs] as CrewBody['limbs'] })); this.boxes = boxes; this.on = true; this.root.hidden = true;
    this.list = crew.map((c, i) => ({ name: names[i] ?? c.name, look: c.look, mask: c.mask }));
    if (was) crew.forEach((c, i) => { const o = was[i], b = this.bodies[i]; if (o && b) this.changed(o, c, b, was, i); });
  }
  private changed(o: CrewBody, c: CrewBody, b: Stand, was: CrewBody[], slot: number): void {
    const { fx, sound } = this.game, { view: v } = b;
    if (o.state !== c.state) { fx.puff(v.x, v.y + 0.9, v.z, 0.6, 10, 0.6); fx.spark(v.x, v.y + 1.1, v.z, 16); return; }
    LIMBS.forEach((bit, k) => {
      if (!(c.mask & bit) || (o.mask & bit && o.limbs[k] === c.limbs[k])) return;
      const from = was.findIndex((w, i) => i !== slot && w.state === 'body' && w.mask & bit && w.limbs[k] === c.limbs[k]), src = this.bodies[from];
      if (!src) { this.snapOn(b, bit); return; }
      b.body.shownMask &= ~bit;
      this.flights.push({ mesh: src.body.bake(bit, this.game.stage), from: src, to: b, bit, t: 0 });
      sound.play('whoosh', 0.35, 1.3);
    });
    if ((o.parts & 0xfff) && !(c.parts & 0xfff) && o.mask === c.mask) for (let i = 0; i < 6; i++) if ((o.parts >> (i * 2)) & 3) this.snapOn(b, 1 << i);
    if (c.gear & ~o.gear) this.snapOn(b, c.gear & ~o.gear & 1 ? LimbBit.ARM_L : LimbBit.LEG_R);
  }
  private readonly spot = { x: 0, y: 0, z: 0 };
  private snapOn(b: Stand, bit: number): void {
    b.body.joint(bit === LimbBit.HEAD ? 'Head' : bit === LimbBit.TORSO ? 'spine_03' : bit === LimbBit.ARM_L ? 'upperarm_l' : bit === LimbBit.ARM_R ? 'upperarm_r' : bit === LimbBit.LEG_L ? 'thigh_l' : 'thigh_r', this.spot);
    this.game.fx.spark(this.spot.x, this.spot.y, this.spot.z, 14); this.game.fx.puff(this.spot.x, this.spot.y, this.spot.z, 0.12, 2, 0.2);
    const s = bit & (LimbBit.ARM_L | LimbBit.LEG_L) ? 1 : -1; b.body.flinch(s * Math.cos(b.view.yaw), -s * Math.sin(b.view.yaw), b.view.yaw, 1.6);
  }
  hide(): void {
    this.on = false; this.root.hidden = true; this.empty();
    for (const m of [...this.camp, ...(this.tin ? [this.tin] : [])]) { this.game.stage.shadows.removeShadowCaster(m); m.dispose(); }
    this.camp = []; this.tin = null; this.truck?.dispose(); this.truck = null; this.place.x = NaN; this.game.fx.hearth = null; this.game.fly = null;
  }
  /** The truck stands behind them, on the ground as it is. */
  private park(side: number, on: number, turn: number): void {
    const { at, game } = this, t = (this.truck ??= buildPickup(game.stage)), yaw = at.yaw + turn, s = Math.sin(at.yaw), c = Math.cos(at.yaw), x = at.x + c * side + s * on, z = at.z - s * side + c * on, fx = Math.sin(yaw), fz = Math.cos(yaw);
    const K = TRUCK_SCALE, y = (a: number, b: number): number => game.floorAt(x + fx * a + fz * b, at.y, z + fz * a - fx * b), f = (y(1.7 * K, -0.78 * K) + y(1.7 * K, 0.78 * K)) / 2, b = (y(-1.4 * K, -0.78 * K) + y(-1.4 * K, 0.78 * K)) / 2, l = (y(1.7 * K, -0.78 * K) + y(-1.4 * K, -0.78 * K)) / 2, r = (y(1.7 * K, 0.78 * K) + y(-1.4 * K, 0.78 * K)) / 2;
    t.root.position.set(x, b + ((f - b) * 1.4) / 3.1, z);
    Quaternion.RotationYawPitchRollToRef(yaw, -Math.atan2(f - b, 3.1 * K), Math.atan2(r - l, 1.56 * K), t.root.rotationQuaternion!);
  }
  private empty(): void {
    for (const f of this.flights) this.land(f);
    this.flights = []; this.crew = null; this.picked = null; this.game.fly = null;
    for (const b of this.bodies) this.drop(b);
    this.bodies.length = 0;
  }
  private drop(b: Stand): void { this.finish(b); this.game.stopCasting(b.body); b.body.dispose(); b.tag.remove(); }
  private land(f: Flight): void { this.game.stage.shadows.removeShadowCaster(f.mesh); f.mesh.dispose(); f.to.body.shownMask |= f.bit; }

  // ---------------------------------------------------------------- who does what
  private finish(b: Stand): void { b.act?.end?.(b.actor); if (b.actor.prop) { this.game.stage.shadows.removeShadowCaster(b.actor.prop); b.actor.prop.dispose(); b.actor.prop = null; } b.act = null; b.body.idle = null; b.gag = false; }
  private begin(b: Stand, act: Act, gag = false): void {
    this.finish(b);
    b.act = act; b.gag = gag; b.end = false;
    const a = b.actor; a.t = 0; a.w = 0; a.long = act.long ?? 10 + Math.random() * 10; a.prop = act.prop?.(this.game) ?? null;
    b.body.idle = { armed: !!act.armed, before: (p) => act.before?.(p, a), after: (p) => act.after?.(p, a) };
  }
  private fits(i: number, act: Act): boolean {
    const m = this.list[i].mask ?? FULL_BODY_MASK, n = act.needs ?? 0;
    return (m & n) === n && (!act.at || PLACES[i].at === act.at) && (!act.pal || this.pal(i) >= 0);
  }
  /** The nearest one, close enough to touch. */
  private pal(i: number): number { let best = -1, near = 1.65; this.list.forEach((_, k) => { if (k === i || k >= PLACES.length) return; const d = Math.hypot(PLACES[i].side - PLACES[k].side, PLACES[i].on - PLACES[k].on); if (d < near) { near = d; best = k; } }); return best; }
  private choose(i: number): void {
    const busy = new Set(this.bodies.map((b) => b.act?.name)), last = this.bodies[i].act?.name, able = IDLES.filter((a) => !busy.has(a.name) && a.name !== last && this.fits(i, a)), own = able.filter((a) => a.at);
    const from = own.length && Math.random() < 0.55 ? own : able;
    if (from.length) this.begin(this.bodies[i], from[Math.floor(Math.random() * from.length)]);
  }
  private gag(): boolean {
    const free = this.bodies.map((_, i) => i).filter((i) => !this.bodies[i].gag && this.list[i]), pick = (l: number[]) => l[Math.floor(Math.random() * l.length)], kind = Math.floor(Math.random() * 3);
    if (kind === 0) { const l = free.filter((i) => this.fits(i, HEADLESS)); if (l.length) this.begin(this.bodies[pick(l)], HEADLESS, true); return !!l.length; }
    if (kind === 1) { const l = free.filter((i) => this.fits(i, FIVE_THROW) && free.includes(this.pal(i)) && this.fits(this.pal(i), { name: '', needs: LimbBit.ARM_R })); if (!l.length) return false; const i = pick(l), k = this.pal(i); this.begin(this.bodies[i], FIVE_THROW, true); this.begin(this.bodies[k], FIVE_MEET, true); this.toward(this.bodies[k], k, i); return true; }
    const l = free.filter((i) => i < 3 && this.fits(i, TRIP)); if (l.length) this.begin(this.bodies[pick(l)], TRIP, true); return !!l.length;
  }
  /** Where one sees another, in its own frame. */
  private toward(b: Stand, i: number, k: number): void {
    const v = b.view, o = this.spotOf(k), dx = o.x - v.x, dz = o.z - v.z, s = Math.sin(v.yaw), c = Math.cos(v.yaw); void i;
    b.actor.pal = { x: dx * c - dz * s, z: dz * c + dx * s };
  }
  private readonly where = { x: 0, y: 0, z: 0 };
  private spotOf(i: number): { x: number; y: number; z: number } {
    const { at, where } = this, p = PLACES[i], s = Math.sin(at.yaw), c = Math.cos(at.yaw);
    where.x = at.x + c * p.side + s * p.on; where.z = at.z - s * p.side + c * p.on; where.y = this.game.floorAt(where.x, at.y, where.z);
    return where;
  }

  // ---------------------------------------------------------------- every frame
  update(dt: number): void {
    this.t += dt;
    while (this.bodies.length > this.list.length) this.drop(this.bodies.pop()!);
    this.list.forEach((_, i) => { this.bodies[i] ??= this.make(i); });
    if (this.crew) { this.atTruck(dt); return; }
    this.pitch();
    if ((this.nextGag -= dt) <= 0) this.nextGag = this.gag() ? 30 + Math.random() * 30 : 3;
    this.list.forEach((m, i) => {
      const b = this.bodies[i], { view: v, actor: a } = b, o = this.spotOf(i);
      const { side } = PLACES[i], x0 = o.x, z0 = o.z;
      a.t += dt;
      const out = a.t > a.long - 0.5; a.w = b.act ? Math.min(1, a.t / 0.5) * (out ? Math.max(0, (a.long - a.t) / 0.5) : 1) : 0; a.w = smooth(a.w);
      if (!b.act || a.t >= a.long || !this.fits(i, b.act)) { this.choose(i); a.t = i && this.t < 1 ? 1 + Math.random() * 4 : 0; }
      if (b.act?.pal) this.toward(b, i, this.pal(i));
      // Only the one who trips goes anywhere: three steps, a stumble, and back to its place as if nothing had happened.
      let go = 0, sp = 0;
      if (b.act === TRIP) { const u = clamp(a.t / 1.0, 0, 1), h = clamp((a.t - 1) / 0.8, 0, 1), r = clamp((a.t - 3.4) / 1.5, 0, 1); go = 0.8 * u + 0.45 * smooth(h) - 1.25 * smooth(r); sp = a.t < 1 ? 0.8 : h < 1 ? 0.7 : r > 0 && r < 1 ? -0.9 : 0; }
      v.yaw = this.at.yaw + 0.3 - side * 0.17; const fs = Math.sin(v.yaw), fc = Math.cos(v.yaw);
      v.x = x0 + fs * go; v.z = z0 + fc * go; v.y = o.y; v.vx = fs * sp; v.vz = fc * sp;
      if (b.act === TRIP) this.kickTin(a.t, x0 + fs * 1.05, o.y, z0 + fc * 1.05, fs, fc);
      v.pitch = 0.5 + Math.sin(this.t * 0.7 + i * 1.9) * 0.02; v.sprintT = 1; v.mask = m.mask ?? FULL_BODY_MASK; v.weapon = m.weapon ?? 0;
      b.body.skin.wear(m.look ?? lookFor(m.name || 'Tin'));
      b.body.update(v, dt * (0.9 + i * 0.05));
      if (b.act === FIVE_MEET && a.t >= 1.8 && a.t - dt < 1.8) { b.body.joint('hand_r', this.spot); this.game.fx.spark(this.spot.x, this.spot.y, this.spot.z, 8); this.game.sound.play('impact_plate', 0.35, 1.3, this.spot, 20); }
      const key = `${m.name}|${m.you}|${m.bot}|${m.ready}`;
      if (key !== b.key) { b.key = key; b.tag.className = m.you ? 'you' : m.bot ? 'bot' : ''; b.tag.innerHTML = `${m.bot ? '' : icon('people')}<b>${safe(m.name || 'You')}</b>${m.ready ? icon('ready', 'ok') : ''}`; }
      const p = this.game.project({ x: v.x, y: v.y + (b.act?.name === 'sit' ? 1.98 - 0.42 * a.w : 1.98), z: v.z }) ? this.game.onScreen : null;
      b.tag.hidden = !p;
      if (p) b.tag.style.transform = `translate(-50%,-100%) translate(${p.x.toFixed(0)}px,${p.y.toFixed(0)}px)`;
    });
  }
  private make(i: number): Stand {
    const tag = document.createElement('div'), body = new Soldier(this.game.models, 220 + i, 0); this.root.append(tag);
    return { body, view: newView(220 + i), tag, key: '', act: null, end: false, gag: false, actor: { body, game: this.game, t: 0, long: 0, w: 0, pal: null, own: i * 1.7 + 0.6, prop: null, loose: null } };
  }

  // ---------------------------------------------------------------- at the truck
  /** The camera is put where every robot fills its own column, whatever the shape of the window. */
  private atTruck(dt: number): void {
    const { game, at } = this, boxes = this.boxes(), first = boxes.find((r) => r && r.height > 20), crew = this.crew!;
    if (!first) return;
    const T = Math.tan(LENS / 2), far = clamp(2.02 / (2 * T * (first.height / innerHeight)), 3, 14), yaw = at.yaw + Math.PI, s = Math.sin(yaw), c = Math.cos(yaw), foot = 1 - (2 * (first.bottom - 4)) / innerHeight;
    game.fly = { x: at.x - s * far, y: at.y - foot * T * far, z: at.z - c * far, yaw, pitch: 0 }; game.stage.camera.fov = LENS;
    game.fx.hearth = { x: at.x + s * 1.1, y: at.y + 2.6, z: at.z + c * 1.1, power: 0.55 };
    for (const m of this.camp) m.setEnabled(false);
    this.park(0, -2.6, Math.PI / 2);
    crew.forEach((m, i) => {
      const b = this.bodies[i], v = b.view, r = boxes[i], shown = !!r && m.state !== 'lost';
      b.body.skin.root.setEnabled(shown);
      if (!shown) return;
      const side = (((r.left + r.right) / innerWidth) - 1) * T * (innerWidth / innerHeight) * far, isHead = m.state === 'head';
      if (!b.act) this.begin(b, CALM); b.actor.t += dt; b.actor.w = 1;
      v.x = at.x + c * side; v.z = at.z - s * side; v.y = isHead ? at.y + 0.62 : at.y; v.vx = v.vz = 0;
      // Everybody faces the lens, also at the ends of the row.
      v.yaw = at.yaw + Math.atan2(side, far) + (isHead ? 0.25 * Math.sin(this.t * 0.8 + i) : 0); v.pitch = 0; v.sprintT = 0;
      v.move = isHead ? Move.HEAD : Move.GROUND; v.mask = isHead ? LimbBit.HEAD : m.mask; v.parts = m.parts; v.gear = m.gear;
      v.foreign = 0; if (!isHead) m.limbs.forEach((o, k) => { if (o !== i) setOrigin(v, k + 2, o, i); });
      b.body.skin.glow = true; b.body.skin.marked = this.picked?.slot === i ? LIMBS[this.picked.limb] : 0;
      b.body.skin.wear(m.look);
      b.body.update(v, dt);
      if (!isHead && m.parts & 0xaaa && Math.random() < dt * 0.9) { b.body.joint(['Head', 'spine_03', 'lowerarm_l', 'lowerarm_r', 'calf_l', 'calf_r'][Math.max(0, [0, 1, 2, 3, 4, 5].find((k) => (m.parts >> (k * 2)) & 2) ?? 1)], this.spot); game.fx.spark(this.spot.x, this.spot.y, this.spot.z, 5); }
    });
    for (let i = this.flights.length - 1; i >= 0; i--) {
      const f = this.flights[i]; f.t += dt / 0.6;
      const a = f.from.view, b = f.to.view, u = clamp(f.t, 0, 1), h = f.bit & (LimbBit.LEG_L | LimbBit.LEG_R) ? 0.75 : 1.25, m = f.mesh.position, k = u * u * (3 - 2 * u);
      m.set(a.x + (b.x - a.x) * k, at.y + h + 1.1 * 4 * u * (1 - u) * 0.6, a.z + (b.z - a.z) * k - c * 0.5 * Math.sin(u * Math.PI)); m.x -= s * 0.5 * Math.sin(u * Math.PI);
      Quaternion.RotationYawPitchRollToRef(0, 0, u * Math.PI * 2 * (b.x * c - b.z * s > a.x * c - a.z * s ? -1 : 1), f.mesh.rotationQuaternion!);
      if (f.t >= 1) { this.flights.splice(i, 1); this.land(f); this.snapOn(f.to, f.bit); game.sound.play('reload_in', 0.7, 0.65); }
    }
  }

  // ---------------------------------------------------------------- the camp
  private kickTin(t: number, x: number, y: number, z: number, fx: number, fz: number): void {
    this.tin ??= (() => { const f = new Forge(), c: V = [0.42, 0.43, 0.4]; f.tube([0, -0.09, 0], [0, 0.09, 0], 0.075, 0.075, 12, c, 0, BARE); for (const h of [-0.04, 0.04]) f.tube([0, h - 0.006, 0], [0, h + 0.006, 0], 0.079, 0.079, 12, mul(c, 0.8)); return f.mesh(this.game.stage, 'tin'); })();
    const u = Math.max(0, t - 1), hop = Math.min(1, u / 0.9), far = 1.5 * (1 - (1 - hop) ** 2), m = this.tin;
    m.setEnabled(t < 4.9); m.position.set(x + fx * far + fz * far * 0.4, y + 0.09 + 0.5 * 4 * hop * (1 - hop) * (hop < 1 ? 1 : 0), z + fz * far - fx * far * 0.4);
    Quaternion.RotationYawPitchRollToRef(0.4, hop * 7.85, 0, m.rotationQuaternion!);
    if (t >= 1 && t < 1.02) this.game.sound.play('impact_plate', 0.4, 1.7, m.position, 20);
  }
  /** Crates to sit on and lean against, a fire, tools: put up once for every place the camp is at. */
  private pitch(): void {
    const { at, game } = this, s = Math.sin(at.yaw), c = Math.cos(at.yaw), to = (side: number, on: number): [number, number, number] => { const x = at.x + c * side + s * on, z = at.z - s * side + c * on; return [x, game.floorAt(x, at.y, z), z]; };
    const fire = to(-0.62, 2.25);
    if (this.place.x !== at.x || this.place.z !== at.z) {
      this.park(0.2, -4.1, 0.95);
      this.place.x = at.x; this.place.z = at.z;
      for (const m of this.camp) { game.stage.shadows.removeShadowCaster(m); m.dispose(); }
      const WOOD: V = [0.4, 0.31, 0.2], OLIVE: V = [0.3, 0.33, 0.22], ASH: V = [0.17, 0.16, 0.15];
      const crate = (f: Forge, x: number, y: number, z: number, w: number, h: number, d: number, col: V): void => {
        f.box([x, y + h / 2, z], [w - 0.03, h - 0.03, d - 0.03], mul(col, 0.72)); const e = 0.045;
        for (const a of [-1, 1]) for (const b of [-1, 1]) { f.box([x + a * (w - e) / 2, y + h / 2, z + b * (d - e) / 2], [e, h, e], col); f.box([x, y + h / 2 + a * (h - e) / 2, z + b * (d - e) / 2], [w, e, e], col); f.box([x + a * (w - e) / 2, y + h / 2 + b * (h - e) / 2, z], [e, e, d], col); }
        for (const k of [-0.22, 0, 0.22]) f.box([x, y + h / 2 + k * h, z + d / 2 - 0.012], [w - 0.08, h * 0.17, 0.018], mul(col, 0.9));
        for (const a of [-1, 1]) f.box([x + a * (w / 2 + 0.004), y + h * 0.62, z], [0.02, 0.03, 0.15], DARK);
      };
      const set = (side: number, on: number, turn: number, draw: (f: Forge) => void): void => { const f = new Forge(), p = to(side, on); draw(f); const m = f.mesh(game.stage, 'camp'); m.position.set(...p); Quaternion.RotationYawPitchRollToRef(at.yaw + turn, 0, 0, m.rotationQuaternion!); this.camp.push(m); };
      const seat = PLACES[3], wall = PLACES[4];
      set(seat.side - 0.1, seat.on - 0.16, 0.65, (f) => { crate(f, 0, 0, 0, 0.86, 0.47, 0.5, WOOD); });
      set(wall.side + 0.08, wall.on - 0.62, -0.08, (f) => { crate(f, 0, 0, 0, 1.15, 0.72, 0.62, OLIVE); crate(f, 0.06, 0.72, 0, 0.98, 0.6, 0.55, WOOD); f.tube([0.3, 1.32, 0], [0.3, 1.36, 0], 0.075, 0.07, 10, DARK); f.tube([0.3, 1.36, 0], [0.3, 1.5, 0], 0.05, 0.05, 10, [1.7, 1.35, 0.75]); f.tube([0.3, 1.5, 0], [0.3, 1.55, 0], 0.07, 0.03, 10, DARK); for (const a of [0, 1.57, 3.14, 4.71]) f.tube([0.3 + Math.cos(a) * 0.062, 1.36, Math.sin(a) * 0.062], [0.3 + Math.cos(a) * 0.062, 1.5, Math.sin(a) * 0.062], 0.004, 0.004, 4, BARE); });
      set(-0.62, 2.25, 0, (f) => { for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2, r = 0.31 + (i % 3) * 0.015; f.box([Math.sin(a) * r, 0.05, Math.cos(a) * r], [0.13 + (i % 2) * 0.03, 0.11 + (i % 4) * 0.012, 0.12], [0.36 - (i % 3) * 0.03, 0.33 - (i % 3) * 0.03, 0.29 - (i % 3) * 0.02], 0, i * 0.3, 0.45); } for (let i = 0; i < 5; i++) { const a = i * 1.26 + 0.4; f.tube([Math.sin(a) * 0.23, 0.035, Math.cos(a) * 0.23], [-Math.sin(a) * 0.05, 0.2, -Math.cos(a) * 0.05], 0.032, 0.022, 7, i & 1 ? ASH : mul(WOOD, 0.6), 0, [1.6, 0.55, 0.12]); } f.tube([0, 0.005, 0], [0, 0.03, 0], 0.22, 0.15, 10, [0.9, 0.26, 0.05]); });
      set(-2.9, 0.75, 0.5, (f) => { const c2: V = [0.28, 0.31, 0.24]; for (const x of [0, 0.21]) { f.box([x, 0.22, 0], [0.17, 0.42, 0.33], c2, 0, 0, 0.14); f.box([x, 0.46, 0], [0.03, 0.025, 0.2], c2); f.box([x, 0.445, 0.08], [0.03, 0.05, 0.02], c2); f.box([x, 0.445, -0.08], [0.03, 0.05, 0.02], c2); f.tube([x, 0.43, 0.13], [x, 0.47, 0.145], 0.026, 0.026, 8, DARK); f.box([x + 0.087, 0.22, 0], [0.006, 0.24, 0.05], mul(c2, 0.8)); } });
      set(1.55, 1.2, -0.4, (f) => { const c3: V = [0.2, 0.28, 0.34]; f.box([0, 0.1, 0], [0.46, 0.18, 0.21], c3); f.box([0, 0.205, 0], [0.47, 0.03, 0.22], mul(c3, 0.8)); f.tube([-0.12, 0.27, 0], [0.12, 0.27, 0], 0.011, 0.011, 7, DARK); for (const x of [-0.12, 0.12]) f.box([x, 0.245, 0], [0.016, 0.06, 0.016], BARE); f.box([0.34, 0.012, 0.12], [0.02, 0.014, 0.26], BARE, 0, 0, 0.3); f.tube([-0.33, 0.02, 0.1], [-0.33, 0.02, 0.3], 0.013, 0.013, 7, [0.6, 0.5, 0.2]); });
    }
    // Flames, embers, smoke, and the light they throw.
    const { fx } = game, flick = 0.85 + 0.1 * Math.sin(this.t * 13) + 0.08 * Math.sin(this.t * 29 + 1);
    fx.hearth = { x: fire[0], y: fire[1] + 0.75, z: fire[2], power: flick };
    const r = () => Math.random() - 0.5;
    if (Math.random() < 0.55) fx.spawn(Cell.SMOKE, true, fire[0] + r() * 0.2, fire[1] + 0.1, fire[2] + r() * 0.2, r() * 0.15, 0.7 + Math.random() * 0.6, r() * 0.15, 0.09, -0.03, 0.4 + Math.random() * 0.25, 1, 0.42, 0.1, 0.75);
    if (Math.random() < 0.07) fx.spawn(Cell.GLOW, true, fire[0] + r() * 0.2, fire[1] + 0.25, fire[2] + r() * 0.2, r() * 0.5, 0.9 + Math.random(), r() * 0.5, 0.008, 0, 1.1 + Math.random(), 1, 0.6, 0.2, 1, 0, 0.3);
    if (Math.random() < 0.06) fx.spawn(Cell.SMOKE, false, fire[0], fire[1] + 0.6, fire[2], r() * 0.15 + 0.1, 0.55, r() * 0.15, 0.1, 0.28, 2.6, 0.5, 0.48, 0.46, 0.12, 0, 0.1);
  }
}
