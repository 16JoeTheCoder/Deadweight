// The twelve ultimates as seen and heard. The server says when one winds up, when it lands and where; everything here is drawn from those two moments.
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Ev, type GameEvent } from '@shared/contracts';
import type { ClientSession } from '@shared/net';
import { AIMED, CHEST, ULT_DEFS, Ult, paint } from '@shared/ultimates';
import type { Sound } from './audio';
import { Cell, type Effects } from './fx';
import type { Stage } from './stage';
import { Bolts, Cloth, shell, tube, type Piece, type Rgb } from './ult-parts';

interface Show {
  id: number; owner: number; mine: boolean;
  x: number; y: number; z: number; yaw: number; pitch: number;
  /** Its size (1 to 1.5), and how far it reaches, metres. */
  scale: number; reach: number;
  /** Seconds since it began, and since it landed (below 0: not yet). */
  t: number; hit: number;
  cloth: Cloth | null; tube: Piece | null; glow: Piece | null; shell: Piece | null;
}
type Body = { x: number; y: number; z: number; yaw: number; height: number };
/** How long each is seen after it lands, seconds. */
const SEEN: Record<number, number> = { [Ult.ARC_BLAST]: 5, [Ult.RAIL_LANCE]: 10, [Ult.REBIRTH]: 1.6 };
const HUE: Record<number, Rgb> = {
  [Ult.ORBITAL_STRIKE]: [1, 0.42, 0.14], [Ult.ARC_BLAST]: [0.35, 0.72, 1], [Ult.MAGNET_STORM]: [0.72, 0.5, 1], [Ult.TITAN_FRAME]: [1, 0.62, 0.22], [Ult.BLACK_HOLE]: [0.62, 0.3, 1], [Ult.CRYO_WAVE]: [0.45, 0.82, 1],
  [Ult.CHAIN_LIGHTNING]: [0.5, 0.66, 1], [Ult.RAIL_LANCE]: [1, 0.72, 0.36], [Ult.FAULT_LINE]: [1, 0.4, 0.1], [Ult.PART_SWARM]: [1, 0.8, 0.4], [Ult.REBIRTH]: [0.4, 1, 0.62], [Ult.STASIS_FIELD]: [0.3, 0.95, 0.9],
};
const RED: Rgb = [1, 0.12, 0.06];
const up = Vector3.Up(), dir = new Vector3(), spot = { x: 0, y: 0, z: 0 };
const ease = (a: number, b: number, v: number): number => { const u = Math.min(1, Math.max(0, (v - a) / (b - a))); return u * u * (3 - 2 * u); };

export class UltFx {
  private readonly fx: Effects;
  private readonly sound: Sound;
  private readonly bolts: Bolts;
  private readonly cloths: Cloth[]; private readonly tubes: Piece[]; private readonly shells: Piece[];
  private readonly aimer: Cloth;
  private readonly shows: Show[] = [];
  /** Seconds the user's own picture still holds its breath; never while driving. */
  hold = 0;
  /** Shake to hand to the camera, once. */
  kick = 0;
  /** A setting: every flash at a third. */
  dim = false;
  /** 0 to 1: how white the screen is. */
  flash = 0; private lit = 0;
  /** Painting a spot now, and whether it can be fired at. */
  aiming = false; good = false;
  floor: (x: number, y: number, z: number) => number = (_x, y) => y;
  body: (id: number) => Body | null = () => null;
  private readonly white = Object.assign(document.createElement('div'), { className: 'blaze' });
  constructor(stage: Stage, fx: Effects, sound: Sound) {
    document.querySelector('#hud')!.after(this.white);
    this.fx = fx; this.sound = sound;
    this.bolts = new Bolts(stage);
    this.cloths = [0, 1, 2, 3].map((i) => new Cloth(stage, i)); this.aimer = new Cloth(stage, 4);
    this.tubes = [0, 1, 2, 3].map((i) => tube(stage, i)); this.shells = [0, 1, 2].map((i) => shell(stage, i));
  }
  /** Build every shader behind the loading screen, so the first strike does not stutter. */
  async warm(): Promise<void> { await Promise.all([this.bolts, this.aimer, ...this.cloths, ...this.tubes, ...this.shells].map((p) => p.warm())); this.primed = 3; }
  /** Frames left in which every piece is drawn once at no strength: the card only truly builds a shader when it first draws with it. */
  private primed = 0;
  private prime(): void {
    this.primed--;
    const { eye } = this.bolts;
    for (const p of [this.aimer, ...this.cloths, ...this.tubes, ...this.shells]) if (!p.busy) { if (this.primed) { p.mesh.position.copyFrom(eye); p.show(eye, RED, 0, 0, 0, 0, 0); } else p.mesh.setEnabled(false); }
    this.bolts.line(eye.x, eye.y - 9, eye.z, eye.x, eye.y - 9, eye.z + 0.01, 0.001, RED, 0);
  }

  private take<T extends Piece>(from: T[]): T | null { const p = from.find((q) => !q.busy) ?? null; if (p) p.busy = true; return p; }
  private end(i: number): void { const u = this.shows[i]; for (const p of [u.cloth, u.tube, u.glow, u.shell]) p?.free(); this.shows.splice(i, 1); }
  clear(): void { while (this.shows.length) this.end(0); this.aimer.free(); this.aiming = false; this.hold = this.kick = this.flash = 0; this.fx.glare = null; }
  shift(dx: number, dz: number): void {
    for (const u of this.shows) { u.x += dx; u.z += dz; for (const p of [u.cloth, u.tube, u.glow, u.shell]) if (p) { p.mesh.position.x += dx; p.mesh.position.z += dz; } }
  }

  event(e: GameEvent, self: number, driving: boolean): void {
    if (e.type !== Ev.ULT || !ULT_DEFS[e.other] || e.bits & 4) return;
    if (!(e.bits & 1)) {
      if (this.shows.length > 5) this.end(0);
      this.shows.push({ id: e.other, owner: e.who, mine: e.who === self, x: e.x, y: e.y, z: e.z, yaw: e.yaw, pitch: e.pitch, scale: Math.max(1, e.value), reach: ULT_DEFS[e.other].radius * Math.max(1, e.value), t: 0, hit: -1, cloth: null, tube: null, glow: null, shell: null });
      // Near silence, and a hum that climbs for as long as it winds up.
      this.sound.hush(ULT_DEFS[e.other].windup, e.who === self ? 0.18 : 0.45);
      this.sound.play('ult_hum', 0.9, 1.6 / ULT_DEFS[e.other].windup, e.who === self ? undefined : e, 90);
      return;
    }
    // Its beginning may have been missed; the blow itself is always shown.
    let u = this.shows.find((q) => q.id === e.other && q.owner === e.who && q.hit < 0);
    if (!u) { u = { id: e.other, owner: e.who, mine: e.who === self, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, scale: 1, reach: 0, t: 9, hit: -1, cloth: null, tube: null, glow: null, shell: null }; this.shows.push(u); }
    u.x = e.x; u.y = e.y; u.z = e.z; u.yaw = e.yaw; u.pitch = e.pitch; u.reach = e.value;
    // Already open when the picture holds its breath, or the held picture would show nothing.
    u.hit = 0.06;
    this.land(u, driving);
  }

  /** The blow: once. */
  private land(u: Show, driving: boolean): void {
    const { eye } = this.bolts, far = Math.hypot(u.x - eye.x, u.z - eye.z), near = Math.max(0, 1 - far / 70), big = u.id === Ult.ORBITAL_STRIKE || u.id === Ult.RAIL_LANCE || u.id === Ult.ARC_BLAST || u.id === Ult.FAULT_LINE;
    this.sound.hush(0, 1);
    this.sound.play('ult_boom', big ? 1 : 0.7, u.id === Ult.ORBITAL_STRIKE ? 0.8 : 1, u.mine ? undefined : u, 160);
    this.sound.play(({ [Ult.ARC_BLAST]: 'ult_beam', [Ult.RAIL_LANCE]: 'ult_beam', [Ult.CHAIN_LIGHTNING]: 'ult_zap', [Ult.MAGNET_STORM]: 'ult_zap', [Ult.CRYO_WAVE]: 'ult_ice', [Ult.STASIS_FIELD]: 'ult_ice', [Ult.REBIRTH]: 'ult_ice' } as Record<number, string>)[u.id] ?? 'ult_fire', 0.8, 1, u, 120);
    this.flash = Math.max(this.flash, (this.dim ? 0.12 : 0.4) * near * (big ? 1 : 0.5));
    if (!driving) { this.kick += (big ? 1.8 : 1) * (0.25 + near); if (u.mine) this.hold = 0.15; }
    const floor = this.floor, c = HUE[u.id], sx = Math.sin(u.yaw), cz = Math.cos(u.yaw);
    const dust = (n: number, r: number, v: number, rise: number, size: number): void => { for (let i = 0; i < n; i++) { const a = (i / n) * 6.283 + Math.random() * 0.4, s = v * (0.6 + Math.random() * 0.8); this.fx.spawn(Cell.SMOKE + (i & 1), false, u.x + Math.cos(a) * r, u.y + 0.4, u.z + Math.sin(a) * r, Math.cos(a) * s, rise * Math.random(), Math.sin(a) * s, size * (0.7 + Math.random() * 0.6), size * 1.6, 1 + Math.random() * 1.4, 0.74, 0.62, 0.46, 0.5, 0.3, 1.8); } };
    const sparks = (n: number, r: number, v: number): void => { for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, s = v * (0.3 + Math.random()); this.fx.spawn(Cell.STREAK, true, u.x + Math.cos(a) * r, u.y + 0.4, u.z + Math.sin(a) * r, Math.cos(a) * s, v * (0.3 + Math.random() * 0.9), Math.sin(a) * s, 0.035, 0, 0.5 + Math.random() * 0.7, c[0], c[1] * 0.8 + 0.2, c[2] * 0.8 + 0.2, 1, -14, 0.6, 0.05); } };
    switch (u.id) {
      case Ult.ORBITAL_STRIKE: (u.cloth ??= this.take(this.cloths))?.disc(u.x, u.y, u.z, u.reach * 1.35, floor); u.tube = this.take(this.tubes); u.glow = this.take(this.tubes); dust(34, u.reach, 13, 4, 1.7); sparks(50, u.reach * 0.7, 13); break;
      case Ult.ARC_BLAST: case Ult.RAIL_LANCE: {
        const cp = Math.cos(u.pitch); u.tube = this.take(this.tubes); u.glow = this.take(this.tubes);
        (u.cloth = this.take(this.cloths))?.strip(u.x + sx * 1.5, u.y, u.z + cz * 1.5, u.yaw, Math.min(u.reach, u.id === Ult.RAIL_LANCE ? 120 : 60) * cp, (u.id === Ult.RAIL_LANCE ? 4 : 3.6) * u.scale, floor);
        for (let e = 2; e < Math.min(60, u.reach); e += 1.6) for (const side of [-1, 1]) { const d = e + Math.random() * 2.4, x = u.x + sx * cp * d + cz * side, z = u.z + cz * cp * d - sx * side; this.fx.spawn(Cell.SMOKE, false, x, u.y - Math.sin(u.pitch) * d + 0.3, z, cz * side * (3 + Math.random() * 5), 0.6 + Math.random() * 2, -sx * side * (3 + Math.random() * 5), 0.4 + Math.random() * 0.5, 2.2, 0.9 + Math.random(), 0.72, 0.62, 0.5, 0.3, 0.3, 2); }
        const x = u.x + sx * cp * u.reach, y = u.y + CHEST - Math.sin(u.pitch) * u.reach, z = u.z + cz * cp * u.reach; this.fx.spark(x, y, z, 24); this.fx.puff(x, y - 0.5, z, 1.4, 10, 2);
        break; }
      case Ult.FAULT_LINE: (u.cloth = this.take(this.cloths))?.strip(u.x + sx * 2, u.y, u.z + cz * 2, u.yaw, 40 * u.scale, 5.5 * u.scale, floor); dust(16, 2, 6, 5, 1.3); break;
      case Ult.CRYO_WAVE: (u.cloth = this.take(this.cloths))?.disc(u.x, u.y, u.z, u.reach, floor); u.shell = this.take(this.shells); dust(20, 3, 16, 1.5, 1.2); break;
      case Ult.BLACK_HOLE: (u.cloth ??= this.take(this.cloths))?.disc(u.x, u.y + 2.4, u.z, 7 * u.scale, null); u.shell = this.take(this.shells); break;
      case Ult.TITAN_FRAME: (u.cloth = this.take(this.cloths))?.disc(u.x, u.y, u.z, 8 * u.scale, floor); dust(26, 2, 12, 3, 1.5); sparks(40, 1, 9); break;
      case Ult.CHAIN_LIGHTNING: case Ult.PART_SWARM: sparks(30, 1, 8); break;
      default: (u.cloth ??= this.take(this.cloths))?.disc(u.x, u.y, u.z, u.reach, floor); u.shell = this.take(this.shells); dust(24, 3, 14, 2, 1.2);
    }
  }

  /** How big a body is drawn: a Titan stands twice as tall, growing and shrinking in half a second. */
  size(id: number): number { for (const u of this.shows) if (u.id === Ult.TITAN_FRAME && u.owner === id && u.hit >= 0) { const whole = ULT_DEFS[u.id].duration * u.scale; return 1 + 1.2 * ease(0, 0.5, u.hit) * (1 - ease(whole - 0.5, whole, u.hit)); } return 1; }
  /** Point a tube from a place along the look. */
  private aimTube(p: Piece, x: number, y: number, z: number, yaw: number, pitch: number, len: number, wide: number): void {
    const cp = Math.cos(pitch); dir.set(Math.sin(yaw) * cp, -Math.sin(pitch), Math.cos(yaw) * cp);
    p.mesh.rotationQuaternion ??= new Quaternion(); Quaternion.FromUnitVectorsToRef(up, dir, p.mesh.rotationQuaternion);
    p.mesh.position.set(x, y, z); p.mesh.scaling.set(wide, len, wide);
  }

  /** Every frame. `dt` already stands still while the picture holds. */
  update(dt: number, real: number, s: ClientSession, eye: { x: number; y: number; z: number }): void {
    const b = this.bolts, id = s.s.powerId;
    b.eye.set(eye.x, eye.y, eye.z);
    this.flash *= Math.exp(-9 * real); if (this.flash < 0.004) this.flash = 0;
    if (this.lit !== this.flash) { this.lit = this.flash; this.white.style.opacity = this.flash.toFixed(3); }
    if (this.primed) this.prime();
    let glare: Rgb | null = null, gx = 0, gy = 0, gz = 0, power = 0;
    const shine = (c: Rgb, x: number, y: number, z: number, p: number): void => { if (p > power) { glare = c; gx = x; gy = y; gz = z; power = p; } };
    if (this.aiming && AIMED.has(id) && s.s.alive) {
      this.good = paint(s.s, s.col, id === Ult.ORBITAL_STRIKE, spot);
      const r = ULT_DEFS[id].radius * (1 + s.s.powerFeed), v = s.self;
      this.aimer.disc(spot.x, spot.y, spot.z, r, this.floor);
      this.aimer.show(b.eye, this.good ? HUE[id] : RED, 0, 0, s.renderTick / 60, 0, this.good ? 0.9 : 0.35);
      b.line(v.x + Math.cos(v.yaw) * 0.2, v.y + v.height * 0.7, v.z - Math.sin(v.yaw) * 0.2, spot.x, spot.y, spot.z, 0.02, this.good ? HUE[id] : RED, 0.5);
    } else { this.aiming = false; if (this.aimer.mesh.isEnabled()) this.aimer.free(); }

    for (let i = this.shows.length - 1; i >= 0; i--) {
      const u = this.shows[i], def = ULT_DEFS[u.id], c = HUE[u.id], me = this.body(u.owner), t = u.t += dt, w = Math.min(1, t / def.windup), chest = me ? me.y + me.height * 0.68 : 0;
      if (u.hit < 0) {
        // Never landed, as far as we know: the word of it was lost.
        if (t > def.windup + 1.5) { this.end(i); continue; }
        if (AIMED.has(u.id)) {
          u.cloth ??= this.take(this.cloths);
          if (u.cloth && !u.cloth.mesh.isEnabled()) u.cloth.disc(u.x, u.y, u.z, u.reach, this.floor);
          u.cloth?.show(b.eye, u.id === Ult.ORBITAL_STRIKE ? RED : c, 0, w, t, 0, 1);
          if (me) b.line(me.x + Math.sin(me.yaw) * 0.4, chest, me.z + Math.cos(me.yaw) * 0.4, u.x, u.y + 0.1, u.z, 0.05, u.id === Ult.ORBITAL_STRIKE ? RED : c, 0.75 + 0.25 * Math.sin(t * 40));
          if (u.id === Ult.ORBITAL_STRIKE) {
            // The line from the sky thickens, then goes white in the last instant.
            const last = ease(0.82, 1, w), wide = 0.12 + 0.3 * w + last * 0.5;
            b.line(u.x, u.y, u.z, u.x, u.y + 260, u.z, wide, RED, 0.55 + 0.45 * w);
            for (let k = 0; k < 3; k++) { const a = t * 1.8 + k * 2.094, r = u.reach * (1 - w * 0.94); b.line(u.x + Math.cos(a) * r, u.y + 0.1, u.z + Math.sin(a) * r, u.x + Math.cos(a) * r, u.y + 200, u.z + Math.sin(a) * r, 0.06 + 0.1 * w, RED, 0.35 + 0.5 * w); }
            shine(RED, u.x, u.y + 1.5, u.z, 0.5 + w);
          }
        } else if (me) {
          // Light gathers in the chest while arcs run over the body.
          const p = 0.35 + w * 0.9, x = me.x + Math.sin(me.yaw) * 0.18, z = me.z + Math.cos(me.yaw) * 0.18;
          this.fx.spawn(Cell.GLOW, true, x, chest, z, 0, 0, 0, 0.9 + p * 2, 0, 0.03, c[0], c[1], c[2], 0.9);
          this.fx.spawn(Cell.GLOW, true, x, chest, z, 0, 0, 0, 0.25 + p * 0.6, 0, 0.03, 1, 1, 1, 1);
          const n = u.id === Ult.ARC_BLAST || u.id === Ult.CHAIN_LIGHTNING ? 6 : 3;
          for (let k = 0; k < n; k++) { const a = Math.random() * 6.283, h = Math.random() * me.height; b.jag(x, chest, z, me.x + Math.cos(a) * (0.35 + p * 0.5), me.y + h, me.z + Math.sin(a) * (0.35 + p * 0.5), 0.22, 0.03 + 0.03 * w, c, 0.9, 5); }
          for (let k = 0; k < 2; k++) { const a = Math.random() * 6.283, r = 1.6 + Math.random() * 1.6; this.fx.spawn(Cell.STREAK, true, x + Math.cos(a) * r, chest + (Math.random() - 0.4) * 1.5, z + Math.sin(a) * r, -Math.cos(a) * r * 4, 0, -Math.sin(a) * r * 4, 0.02, 0, 0.22, c[0], c[1], c[2], 0.9, 0, 0, 0.05); }
          if (u.id === Ult.ARC_BLAST || u.id === Ult.RAIL_LANCE) b.line(x, chest, z, x + Math.sin(me.yaw) * 14 * w, chest, z + Math.cos(me.yaw) * 14 * w, 0.03, c, 0.35 * w);
          // Loose arcs feel for the ground around, further out as it nears.
          for (let k = 0; k < 2 + 3 * w; k++) { const a = Math.random() * 6.283, r = 0.8 + 2.2 * w * Math.random(), gx2 = me.x + Math.cos(a) * r, gz2 = me.z + Math.sin(a) * r; b.jag(x, chest, z, gx2, this.floor(gx2, me.y, gz2) + 0.05, gz2, 0.2, 0.05 + 0.04 * w, c, 1, 6); }
          shine(c, x, chest, z, p);
        }
        continue;
      }
      const h = u.hit += dt, whole = SEEN[u.id] ?? def.duration * (u.id === Ult.TITAN_FRAME ? u.scale : 1), old = Math.min(1, h / whole);
      if (h >= whole) { this.end(i); continue; }
      switch (u.id) {
        case Ult.ORBITAL_STRIKE: {
          const burn = 1, open = ease(0, 0.07, h) * (1 - ease(burn - 0.18, burn, h)), r = u.reach * 2 * (0.86 + 0.14 * open) * (1 + 0.03 * Math.sin(h * 90)), g = this.dim ? 0.55 : 1;
          u.cloth?.show(b.eye, c, 0, Math.max(0, (h - 0.6) / (whole - 0.6)), t, 1, 1);
          if (h < burn) {
            if (u.tube) { u.tube.mesh.position.set(u.x, u.y - 2, u.z); u.tube.mesh.scaling.set(r * open, 260, r * open); u.tube.show(b.eye, [1, 0.8, 0.5], 60, 0.4, h, 9, 1.5 * g * open); }
            if (u.glow) { u.glow.mesh.position.set(u.x, u.y - 2, u.z); u.glow.mesh.scaling.set(r * 1.7 * open, 200, r * 1.7 * open); u.glow.show(b.eye, c, 40, 0.3, h, 6, 0.6 * g * open); }
            for (let k = 0; k < 4; k++) { const a = Math.random() * 6.283; this.fx.spawn(Cell.SMOKE, false, u.x + Math.cos(a) * u.reach, u.y + 0.3, u.z + Math.sin(a) * u.reach, Math.cos(a) * 11, 2 + Math.random() * 4, Math.sin(a) * 11, 0.9, 2.2, 1.4, 0.72, 0.6, 0.45, 0.42, 0.5, 1.6); }
            shine([1, 0.86, 0.62], u.x, u.y + 5, u.z, 5 * open * g);
          } else {
            u.tube?.mesh.setEnabled(false); u.glow?.mesh.setEnabled(false);
            if (Math.random() < dt * 14 * (1 - old)) { const a = Math.random() * 6.283, q = Math.random() * u.reach; this.fx.spawn(Cell.SMOKE, false, u.x + Math.cos(a) * q, u.y + 0.2, u.z + Math.sin(a) * q, 0.3, 1.2, 0, 0.5, 0.9, 2.2, 0.2, 0.18, 0.17, 0.35, 0.4, 0.6); }
            shine(c, u.x, u.y + 1, u.z, 0.9 * (1 - old));
          }
          break; }
        case Ult.ARC_BLAST: case Ult.RAIL_LANCE: {
          const lance = u.id === Ult.RAIL_LANCE, burn = lance ? 0.35 : 0.55, open = ease(0, 0.05, h) * (1 - ease(burn * 0.55, burn, h)), g = this.dim ? 0.55 : 1, wide = (lance ? 1.5 : 3) * u.scale, cp = Math.cos(u.pitch), sx = Math.sin(u.yaw) * cp, sy = -Math.sin(u.pitch), sz = Math.cos(u.yaw) * cp, y = u.y + CHEST, own = u.mine && Math.hypot(u.x - eye.x, u.z - eye.z) < 2, from = own ? 3.5 : 0, soft = own ? 0.6 : 1;
          u.cloth?.show(b.eye, c, 30, old, t, 2, 1);
          if (h >= burn) { u.tube?.mesh.setEnabled(false); u.glow?.mesh.setEnabled(false); break; }
          if (u.tube) { this.aimTube(u.tube, u.x + sx * from, y + sy * from, u.z + sz * from, u.yaw, u.pitch, u.reach - from, wide * open); u.tube.show(b.eye, c, u.reach * 0.6, 0.94, h, 26, 1.25 * g * open * soft); }
          if (u.glow) { this.aimTube(u.glow, u.x + sx * from, y + sy * from, u.z + sz * from, u.yaw, u.pitch, u.reach - from, wide * (own ? 1.35 : 1.9) * open); u.glow.show(b.eye, c, u.reach * 0.3, 0.9, h, 14, 0.55 * g * open * soft); }
          // Arcs wound round the beam, and down into the ground.
          for (let k = 0; k < (lance ? 6 : 14); k++) { const d = Math.random() * u.reach * 0.92, a = Math.random() * 6.283, r = wide * 0.62, e = Math.min(u.reach, d + 3 + Math.random() * 4), x = u.x + sx * d, z = u.z + sz * d; b.jag(x + Math.cos(a) * r * cp, y + sy * d + Math.sin(a) * r, z - Math.sin(u.yaw) * Math.cos(a) * r, u.x + sx * e, k & 1 ? u.y + sy * e : y + sy * e + r, u.z + sz * e, 0.16, 0.07, c, 1); }
          shine(c, u.x + sx * 8, y + 1 + sy * 8, u.z + sz * 8, 4 * open * g * soft);
          break; }
        case Ult.FAULT_LINE: u.cloth?.show(b.eye, c, 40, old, t, 3, ease(0, 0.6, h)); if (Math.random() < dt * 30 * (1 - old)) { const d = Math.random() * 40 * u.scale; this.fx.spawn(Cell.STREAK, true, u.x + Math.sin(u.yaw) * d, u.y + 0.2, u.z + Math.cos(u.yaw) * d, 0.4, 2.5 + Math.random() * 2, 0, 0.03, 0, 0.9, 1, 0.5, 0.15, 0.9, -1, 0.3, 0.02); } shine(c, u.x + Math.sin(u.yaw) * 10, u.y + 1, u.z + Math.cos(u.yaw) * 10, 1.6 * (1 - old)); break;
        case Ult.CRYO_WAVE: {
          const go = ease(0, 0.55, h);
          u.cloth?.show(b.eye, c, 0, old, t, 4, go);
          if (u.shell) { if (h < 0.75) { const r = Math.max(0.5, u.reach * go); u.shell.mesh.position.set(u.x, u.y, u.z); u.shell.mesh.scaling.set(r, r * 0.45, r); u.shell.show(b.eye, c, 0, 0, t, 0, 1.4 * (1 - ease(0.45, 0.75, h))); } else u.shell.mesh.setEnabled(false); }
          shine(c, u.x, u.y + 3, u.z, 2 * (1 - ease(0, 1, h)));
          break; }
        case Ult.BLACK_HOLE: {
          const on = ease(0, 0.25, h) * (1 - ease(whole - 0.12, whole, h)), r = (1.2 + 0.5 * old) * u.scale * on;
          if (u.shell) { u.shell.mesh.position.set(u.x, u.y + 2.4, u.z); u.shell.mesh.scaling.setAll(Math.max(0.01, r)); u.shell.show(b.eye, c, 0, 0, t, 2, 1.2); }
          u.cloth?.show(b.eye, c, 0, old, t * 1.4, 6, on);
          for (let k = 0; k < 3; k++) { const a = Math.random() * 6.283, q = 6 + Math.random() * 10; this.fx.spawn(k ? Cell.STREAK : Cell.SMOKE, k > 0, u.x + Math.cos(a) * q, u.y + 0.3 + Math.random() * 3, u.z + Math.sin(a) * q, -Math.cos(a) * q * 2.2 - Math.sin(a) * 5, 1, -Math.sin(a) * q * 2.2 + Math.cos(a) * 5, k ? 0.03 : 0.5, 0, 0.42, k ? c[0] : 0.6, k ? c[1] : 0.5, k ? c[2] : 0.4, k ? 0.9 : 0.3, 0, 0, k ? 0.05 : 0); }
          shine(c, u.x, u.y + 2.4, u.z, 2 * on);
          if (h + dt >= whole) { this.kick += 1.4; this.flash = Math.max(this.flash, this.dim ? 0.08 : 0.25); this.sound.play('ult_boom', 1, 1.15, u, 160); this.fx.puff(u.x, u.y + 1, u.z, 2.4, 20, 4); this.fx.spark(u.x, u.y + 2, u.z, 40); }
          break; }
        case Ult.MAGNET_STORM: case Ult.STASIS_FIELD: case Ult.REBIRTH: {
          const stay = u.id !== Ult.REBIRTH, go = ease(0, stay ? 0.35 : 1.2, h), left = 1 - ease(whole - (stay ? 0.5 : 0.8), whole, h), r = Math.max(0.5, u.reach * go);
          u.cloth?.show(b.eye, c, 0, 1 - left, t, 5, go);
          if (u.shell) { u.shell.mesh.position.set(u.x, u.y, u.z); u.shell.mesh.scaling.set(r, r * (stay ? 0.75 : 0.6), r); u.shell.show(b.eye, c, 0, 0, t, u.id === Ult.STASIS_FIELD ? 1 : 0, (u.id === Ult.MAGNET_STORM ? 0.26 : 0.6) * left); }
          if (u.id === Ult.MAGNET_STORM) for (let k = 0; k < 3; k++) { const a = Math.random() * 6.283, q = r * (0.2 + Math.random() * 0.75); b.jag(u.x + Math.cos(a) * q, u.y + 7 + Math.random() * 6, u.z + Math.sin(a) * q, u.x + Math.cos(a) * q * 0.9, u.y, u.z + Math.sin(a) * q * 0.9, 0.12, 0.08, c, left, 8); }
          shine(c, u.x, u.y + 3, u.z, 1.6 * left);
          break; }
        case Ult.TITAN_FRAME: case Ult.CHAIN_LIGHTNING: case Ult.PART_SWARM: {
          if (u.cloth) { if (h < 1.2) u.cloth.show(b.eye, c, 0, h / 1.2, t, 5, 1.5); else { u.cloth.free(); u.cloth = null; } }
          if (!me) break;
          const mine = u.mine && Math.hypot(me.x - eye.x, me.z - eye.z) < 1;
          if (u.id === Ult.CHAIN_LIGHTNING && !mine && Math.random() < 0.5) { const a = Math.random() * 6.283; b.jag(me.x, chest, me.z, me.x + Math.cos(a) * 0.6, me.y + Math.random() * me.height, me.z + Math.sin(a) * 0.6, 0.3, 0.03, c, 0.9, 5); }
          if (u.id === Ult.PART_SWARM) for (let k = 0; k < 12; k++) {
            const a = t * 2.2 + k * 0.5236, r = 2 + 0.35 * Math.sin(t * 3 + k * 1.7), x = me.x + Math.cos(a) * r, y = me.y + 1.9 + 0.35 * Math.sin(t * 2.3 + k * 2.1), z = me.z + Math.sin(a) * r;
            b.line(x, y, z, x + Math.sin(a) * 0.32, y + 0.03, z - Math.cos(a) * 0.32, 0.12, c, 0.8);
            for (const q of s.zombies) if (q.present && (k + Math.floor(t * 3)) % 12 < 1 && Math.hypot(q.x - me.x, q.z - me.z) < 18 * u.scale) { b.line(x, y, z, q.x, q.y + 1.1, q.z, 0.05, c, 1); break; }
          }
          if (u.id !== Ult.TITAN_FRAME) shine(c, me.x, chest, me.z, 0.7);
        }
      }
    }
    b.flush();
    this.fx.glare = glare ? { x: gx, y: gy, z: gz, c: glare, power } : null;
  }
  /** Chain Lightning jumping from one of the dead to the next. */
  arc(ax: number, ay: number, az: number, bx: number, by: number, bz: number): void { this.bolts.jag(ax, ay, az, bx, by, bz, 0.14, 0.09, HUE[Ult.CHAIN_LIGHTNING], 1, 8); }
}
