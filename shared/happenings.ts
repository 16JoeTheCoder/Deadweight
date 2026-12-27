// The things a road trip runs into between its stops: a downed plane, a toll chain, a herd crossing. Where and what they are follows
// from the seed (gen/happening-plan.ts); what has happened to the one nearby is four bytes: which, how far on, a level, and some bits.
// Each asks something of the crew and none closes the road. Raiders and the dead come from the trip it belongs to (`HapHost`).
import { Broke, Btn, Ev, Note, placeOf, type Cmd } from './contracts.ts';
import type { Vehicle } from './fleet.ts';
import { CHUNK } from './frame.ts';
import { CONVOY_AT, DECK_H, DROP_AT, DROP_OFF, HapKind as K, MINE_AT, NEST_H, PATH, ROOF_H, happeningsOf, type Happening } from './gen/happening-plan.ts';
import type { Highway } from './gen/highway.ts';
import { ZKind } from './horde.ts';
import type { Land } from './land.ts';
import { clamp, wrapAngle } from './math.ts';
import { NoiseKind, newNoiseOut } from './noise.ts';
import { T, TRUCK_SCALE, TW, W0, WN, fires, truckSpeed } from './truck.ts';
import { DT } from './tuning.ts';
import { Rig } from './workshop.ts';
import type { Extra, Player, World } from './world.ts';

/** How far on a place is. What 1 and 2 mean belongs to its kind; DONE is over, and stays so in a save. */
export const DONE = 3;
/** Hits to break: the turret, the nest, a drone, the winch, the tanker. */
export const HITS = { TURRET: 14, NEST: 4, DRONE: 9, WINCH: 3, TANKER: 4 } as const;
/** Scrap: what the toll costs and what each thing holds. */
export const TOLL = 10;
const PAY = { DROP: 5, SMOKE: 12, TURRET: 18, NEST: 12, SIREN: 18, MINES: 14, CONVOY: 7, BROKEN: 16, SNIPER: 18, ROOFS: 14, BUS: 16, HERD: 8, ALARM: 12, TANKER: 6 } as const;
/** Hull that comes back with every place that is cleaned out. */
const PATCH = 0.15;
/** Seconds a machine at the wheel waits at one, whatever for; then it drives on. */
const PATIENCE = 30;
/** Metres: how near a place is stepped and sent, and where its people are put out. */
export const NEAR = 300;
const WAKE = 185;
/** Seconds a drone stays up, and how the sent level counts them. */
export const DRONE_S = 26, DRONE_STEP = 8;
/** A raider of a place: calm ones take no notice yet, and nobody shoots at them first; `post` stays where it is; `scope` takes its time. */
export interface Guard { p: Player; calm: boolean; post: boolean; scope: boolean; glint: number }
/** The trip it belongs to. */
export interface HapHost {
  scrap: number; readonly friendlyIds: readonly number[];
  /** Raiders only: one on foot, `up` metres above the ground there; a vehicle of theirs, `ahead` metres from the crew. */
  guard?(x: number, z: number, up: number, heavy: boolean): Guard | null;
  hunt?(z: number, off: number): void;
  /** Out of sight for a moment: those behind give up. */
  lose?(): void;
}
export interface HapState { i: number; phase: number; t: number; bits: number }

/** Where drone `n` flies `age` seconds after leaving the nest at (nx, ny, nz), round a truck. The same on server and screen. */
export function droneAt(n: number, age: number, nx: number, ny: number, nz: number, x: number, y: number, z: number, out: { x: number; y: number; z: number }): void {
  const k = clamp(age / 2.6 - n * 0.2, 0, 1), go = k * k * (3 - 2 * k), a = age * 1.1 + n * 2.1, r = 6.5 + n;
  out.x = nx + (x + Math.sin(a) * r - nx) * go; out.y = ny + (y + 5 + Math.sin(age * 1.7 + n) * 0.8 - ny) * go; out.z = nz + (z + Math.cos(a) * r - nz) * go;
}

const spot = { x: 0, y: 0, z: 0 }, heard = newNoiseOut();
interface Aim { x: number; y: number; z: number; r: number; on: boolean; /** Worth a machine's bullets. */ foe: boolean }

export class Happenings implements Extra {
  readonly plan: readonly Happening[];
  readonly phase: Uint8Array; readonly t: Float32Array; readonly bits: Uint8Array;
  /** The one nearby, or -1. */
  near = -1;
  /** For a machine at the wheel: no faster than this (0: wait), and this far right of the middle. */
  limit = Infinity; lane = 0;
  /** What each was worth, for tests: how many were met, finished, and what they paid. */
  readonly count = { met: 0, done: 0, scrap: 0 };
  private readonly put: Uint8Array;
  private readonly aims: Aim[] = Array.from({ length: 10 }, () => ({ x: 0, y: 0, z: 0, r: 0, on: false, foe: false }));
  private readonly hp = new Int16Array(10);
  private readonly guards: Guard[] = [];
  private struckAt = -1; private wait = 0; private held = 0; private still = 0; private stood = 0;
  private readonly w: World; private readonly land: Land; private readonly road: Highway; private readonly host: HapHost;
  constructor(w: World, land: Land, road: Highway, host: HapHost) {
    this.w = w; this.land = land; this.road = road; this.host = host;
    this.plan = happeningsOf(road);
    const n = this.plan.length;
    this.phase = new Uint8Array(n); this.t = new Float32Array(n); this.bits = new Uint8Array(n); this.put = new Uint8Array(n);
    w.extra ??= this;
  }

  // ---------------------------------------------------------------- saving

  /** The numbers of those that are over, for a checkpoint. */
  saved(): number[] { const out: number[] = []; for (let i = 0; i < this.plan.length; i++) if (this.phase[i] === DONE) out.push(i); return out; }
  /** Back to a checkpoint; a save from before there were any has none. */
  restore(done: readonly number[] = []): void {
    this.phase.fill(0); this.t.fill(0); this.bits.fill(0); this.put.fill(0); this.guards.length = 0; this.leave();
    for (const i of done) if (i >= 0 && i < this.plan.length) { this.phase[i] = DONE; this.bits[i] = 255; this.put[i] = 1; }
  }
  private leave(): void { this.near = -1; this.stood = 0; this.limit = Infinity; this.lane = 0; for (const a of this.aims) a.on = false; }

  // ---------------------------------------------------------------- where

  /** A place `off` metres to its side of the road and `dz` along from its middle, in the world's own frame. */
  private at(h: Happening, off: number, dz: number): typeof spot {
    const z = h.z + dz, s = this.road.slope(z), x = this.road.x(z) + h.side * off * Math.sqrt(1 + s * s);
    spot.x = x - this.w.originX * CHUNK; spot.z = z - this.w.originZ * CHUNK; spot.y = this.road.height(x, z);
    return spot;
  }
  /** How far something is from there, across the road and along it: where the road runs aslant, level with a thing is still beside it. */
  private from(h: Happening, off: number, dz: number, x: number, z: number): number {
    const wz = z + this.w.originZ * CHUNK, s = this.road.slope(wz), across = ((x + this.w.originX * CHUNK - this.road.x(wz)) * h.side) / Math.sqrt(1 + s * s);
    return Math.hypot(across - off, wz - h.z - dz);
  }
  /** One of ours has stopped within `r` metres of there, or stands right by it. */
  private halted(h: Happening, off: number, dz: number, r = 8.5): boolean {
    for (const id of this.host.friendlyIds) { const v = this.w.fleet.list[id]; if (v?.live && !v.s[T.DEAD] && truckSpeed(v.s) < 1.2 && this.from(h, off, dz, v.s[T.X], v.s[T.Z]) < r) return true; }
    for (const p of this.w.players) if (p.team === 0 && p.s.alive && !p.s.seat && this.from(h, off, dz, p.s.x, p.s.z) < 3.4) return true;
    return false;
  }
  /** How loud it is there; `heard` has the rest. */
  private loud(h: Happening): number { const { x, z } = this.at(h, 9, 0); return this.w.noiseField.query(x, z, heard).heard ? heard.loudness : 0; }

  // ---------------------------------------------------------------- what it does

  private pay(n: number, i = -1): void {
    this.host.scrap += n; this.count.scrap += n;
    const p = this.w.players.find((q) => q.team === 0 && q.s.alive);
    if (p && n) this.w.event(Ev.NOTE, p.id, 0, Note.SCRAP, n, p.s.x, p.s.y, p.s.z, 0, 0);
    if (i < 0) return;
    this.finish(i);
    // Among what is found there is always plate to patch the truck with.
    for (const id of this.host.friendlyIds) { const v = this.w.fleet.list[id]; if (v?.live && !v.s[T.DEAD] && v.fire <= 0) { v.hull = Math.min(1, v.hull + PATCH); v.changed = this.w.tick; } }
  }
  private finish(i: number): void { if (this.phase[i] !== DONE) { this.phase[i] = DONE; this.count.done++; } }
  private boom(x: number, y: number, z: number, reach: number, damage: number): void {
    const { w } = this;
    w.event(Ev.RIG, 255, 255, Rig.BOOM, reach, x, y, z, 0, 0); w.noise(x, y, z, 110, -1);
    if (this.road.dead) w.horde?.blast(x, y, z, reach, damage, 255);
    for (const p of w.players) { const d = Math.hypot(p.s.x - x, p.s.z - z); if (p.s.alive && !p.s.seat && d < reach) w.damage(p, p.id, 1, damage * 0.5 * (1 - d / reach), p.s.x, p.s.y + 0.8, p.s.z, 0, 0.3, 0, 3); }
  }
  /** A small hit on a truck, seen and heard where it lands. */
  private sting(v: Vehicle, by: number): void {
    const { w } = this, x = v.s[T.X] + ((w.tick % 7) - 3) * 0.3, z = v.s[T.Z] + ((w.tick % 5) - 2) * 0.5;
    w.fleet.weakenBy(v, by); w.event(Ev.RIG, 255, 255, Rig.GUN, 0, x, v.s[T.Y] + 0.9, z, 0, 0);
  }
  private sleepers(h: Happening, n: number, off: number, dz: number, wide: number, awake = false, kind: number = ZKind.RUNNER): void {
    const { horde } = this.w;
    if (!horde || !this.road.dead) return;
    for (let i = 0; i < n; i++) { const a = i * 2.4, r = wide * Math.sqrt((i + 0.5) / n), p = this.at(h, off + Math.cos(a) * r, dz + Math.sin(a) * r); horde.spawn(p.x, p.y, p.z, i === 0 && n > 4 && kind === ZKind.RUNNER ? ZKind.SHAMBLER : kind, a, false, !awake); }
  }
  private raider(h: Happening, off: number, dz: number, up = 0, heavy = false, post = false): Guard | null {
    const p = this.at(h, off, dz), g = this.host.guard?.(p.x + this.w.originX * CHUNK, p.z + this.w.originZ * CHUNK, up, heavy) ?? null;
    if (g) { g.calm = true; g.post = post; this.guards.push(g); }
    return g;
  }
  private rouse(): void { for (const g of this.guards) g.calm = false; }
  private calm(): boolean { for (const g of this.guards) if (g.calm) return true; return false; }
  private hurt(): boolean { for (const g of this.guards) if (!g.p.s.alive) return true; return false; }
  private down(): boolean { for (const g of this.guards) if (g.p.s.alive && this.w.byId(g.p.id) === g.p) return false; return true; }
  /** Everything within earshot comes. */
  private call(h: Happening): void {
    const { horde } = this.w;
    if (this.road.dead && horde) { horde.intensity = 1; this.sleepers(h, 6, 0, 85, 7, true); this.sleepers(h, 4, -34, -40, 6, true); } else { this.host.hunt?.(h.z - 150, -3.5); this.host.hunt?.(h.z + 190, 3.5); }
  }

  /** People and bodies, put out once the ground there is loaded. */
  private people(h: Happening): boolean {
    const g = this.at(h, 10, 0);
    if (!Number.isFinite(this.land.height(g.x, g.z))) return false;
    this.guards.length = 0; this.hp.fill(0); this.wait = this.held = 0;
    switch (h.kind) {
      case K.PLANE: this.sleepers(h, 4, 19, -4, 5); break;
      case K.SMOKE: this.sleepers(h, 2, 9, 10, 2); break;
      case K.TANKER: this.sleepers(h, 5, 17, 2, 4); this.raider(h, 13, -5); this.raider(h, 13, 5); break;
      case K.CONVOY: this.sleepers(h, 4, 17, -26, 3); this.sleepers(h, 4, -17, 0, 3); this.sleepers(h, 4, 17, 25, 3); break;
      case K.BROKEN: this.raider(h, 8.2, -6.2); this.raider(h, 10.6, -6, 0, true); break;
      case K.SNIPER: { const s = this.raider(h, 17.1, 0.3, DECK_H + 0.35, true, true); if (s) s.scope = true; break; }
      case K.TOLL: this.raider(h, 11, -3); this.raider(h, -11, -3, 0, true); this.raider(h, 11.5, 5); break;
      case K.ROOFS: for (const e of [-1, 1]) for (const d of e > 0 ? [-1.6, 1.6] : [0]) this.raider(h, e * 10.2, e * h.side * 3 + d, ROOF_H + 0.3, d > 0 && e > 0, true); break;
      case K.HERD: break;
    }
    return true;
  }

  /** The crew is in the middle of one. */
  busy = false;

  /** Once a tick. `lead` is the truck in front, `z` how far down the road it is. */
  tick(lead: Vehicle | null, z: number): void {
    const { plan, w } = this;
    if (w.tick % 15 === 0) {
      let best = -1, d = NEAR;
      for (let i = 0; i < plan.length; i++) { const e = Math.abs(plan[i].z - z); if (e < d) { d = e; best = i; } }
      if (best !== this.near) { this.leave(); this.near = best; if (best >= 0) this.count.met++; }
    }
    this.limit = Infinity; this.lane = 0;
    const i = this.near;
    this.busy = false;
    if (i < 0 || !lead) return;
    const h = plan[i], along = z - h.z;
    this.busy = Math.abs(along) < 170;
    if (!this.put[i] && Math.abs(along) < WAKE && this.people(h)) this.put[i] = 1;
    if (!this.put[i]) return;
    for (const a of this.aims) a.on = false;
    const speed = truckSpeed(lead.s);
    this.still = speed < 1.2 && Math.abs(along) < 60 ? this.still + DT : 0;
    // Raiders of a place mind their own business until it is loud, one of them is hurt, or somebody hangs about.
    if (this.calm()) {
      const near = h.kind === K.SNIPER ? along > -150 : h.kind === K.ROOFS ? along > -62 : h.kind === K.TOLL ? false : this.still > 2.5;
      if (this.hurt() || near || this.loud(h) > 46) this.rouse();
    }
    this.run(h, i, lead, along, speed);
    if (this.limit < 3 && speed < 1.2) this.stood += DT;
    if (lead.s[T.DEAD] || this.stood > PATIENCE) this.limit = Infinity;
  }
  private aim(n: number, x: number, y: number, z: number, r: number, foe = false): void { const a = this.aims[n]; a.x = x; a.y = y; a.z = z; a.r = r; a.on = true; a.foe = foe; }
  /** Fills `t` over `s` seconds of standing there; true when full. */
  private work(i: number, h: Happening, off: number, dz: number, s: number, r = 8.5): boolean {
    if (this.halted(h, off, dz, r)) { this.t[i] = Math.min(255, this.t[i] + (DT / s) * 255); return this.t[i] >= 255; }
    this.t[i] = Math.max(0, this.t[i] - DT * 40);
    return false;
  }
  /** Speed at which one still stops in `d` metres; 0 at the end. */
  private stopIn(d: number): number { return d < 1.5 ? 0 : Math.max(2.5, Math.sqrt(4.4 * d)); }

  private run(h: Happening, i: number, lead: Vehicle, along: number, speed: number): void {
    const { w, phase, t, bits } = this, s = h.side, over = phase[i] === DONE;
    switch (h.kind) {
      case K.PLANE:
        if (over) return;
        for (let k = 0; k < DROP_AT.length; k++) {
          if (bits[i] & (1 << k)) continue;
          const { x, z } = this.at(h, DROP_OFF, DROP_AT[k]);
          let got = false;
          for (const id of this.host.friendlyIds) { const v = w.fleet.list[id]; if (v?.live && !v.s[T.DEAD] && Math.hypot(v.s[T.X] - x, v.s[T.Z] - z) < 3.3) got = true; }
          for (const p of w.players) if (p.team === 0 && p.s.alive && !p.s.seat && Math.hypot(p.s.x - x, p.s.z - z) < 2) got = true;
          if (!got) continue;
          bits[i] |= 1 << k; this.pay(PAY.DROP);
          if (k === 3) { const o = this.at(h, 13, DROP_AT[k]); w.workshop?.lay(o.x, o.z, 900 + i, 1, 1, false); }
          if (bits[i] === 63) this.pay(0, i);
        }
        if (Math.abs(along) < 105) { this.lane = s * 5; this.limit = 16; }
        return;
      case K.SMOKE: {
        const f = this.at(h, 4.6, 0);
        for (const id of this.host.friendlyIds) { const v = w.fleet.list[id]; if (v?.live && !v.s[T.DEAD] && Math.hypot(v.s[T.X] - f.x, v.s[T.Z] - f.z) < 3.5) w.fleet.weakenBy(v, 0.02 * DT); }
        // Whoever hunted them has lost them on the other side.
        if (!(bits[i] & 1) && along > 12) { bits[i] |= 1; this.host.lose?.(); }
        if (!over && this.work(i, h, 5, 1.5, 3, 11)) this.pay(PAY.SMOKE, i);
        if (Math.abs(along) < 60) { this.lane = -s * 3; this.limit = 13; }
        return;
      }
      case K.TANKER: {
        if (bits[i] & 1) return;
        const c = this.at(h, 9.6, 0), x = c.x, y = c.y, z = c.z;
        this.aim(0, x, y + 1.9, z - 2.4, 1.3); this.aim(1, x, y + 1.9, z, 1.3);
        if (over) return;
        if (this.halted(h, 9.6, 0, 11.5)) {
          // It runs over by itself; the pump is heard.
          let full = true;
          for (const id of this.host.friendlyIds) { const v = w.fleet.list[id]; if (v?.live && !v.s[T.DEAD]) { v.s[T.FUEL] = Math.min(1, v.s[T.FUEL] + (DT * 0.4) / 9); if (v.s[T.FUEL] < 1) full = false; if (w.tick % 30 === 0) v.changed = w.tick; } }
          t[i] = Math.min(255, t[i] + (DT / 9) * 255);
          if (w.tick % 60 === 0) w.noiseField.emit(x, z, NoiseKind.CRANK, 0.55);
          if (full || t[i] >= 255) this.finish(i);
        } else if (lead.s[T.FUEL] < 0.62 && along < 0 && along > -170) this.limit = this.stopIn(-along);
        return;
      }
      case K.TURRET: return this.turret(h, i, lead, along);
      case K.NEST: return this.nest(h, i, lead, along);
      case K.SIREN: {
        if (over) return;
        const c = this.at(h, 9.2, 0), x = c.x, z = c.z;
        if (phase[i] === 0) {
          const was = t[i], full = this.work(i, h, 9.2, 0, 6, 10.5);
          if (t[i] > was && w.tick % 40 === 0) w.noiseField.emit(x, z, NoiseKind.HOWLER, 0.5 + t[i] / 510);
          if (full) { phase[i] = 1; this.held = 0; this.pay(PAY.SIREN); const o = this.at(h, 12, -5); w.workshop?.lay(o.x, o.z, 900 + i, 2, 2, false); this.call(h); }
        } else { if (w.tick % 40 === 0) w.noiseField.emit(x, z, NoiseKind.HOWLER, 1); if ((this.held += DT) > 14) this.finish(i); }
        return;
      }
      case K.MINES: return this.mines(h, i, along);
      case K.CONVOY: {
        if (over) return;
        for (let k = 0; k < 3; k++) {
          if (bits[i] & (1 << k) || !this.halted(h, CONVOY_AT[k][0], CONVOY_AT[k][1], 11)) continue;
          if (!this.work(i, h, CONVOY_AT[k][0], CONVOY_AT[k][1], 3, 11)) return;
          bits[i] |= 1 << k; t[i] = 0; this.pay(PAY.CONVOY);
          // Something wakes with every hatch that is opened.
          const c = this.at(h, CONVOY_AT[k][0], CONVOY_AT[k][1]);
          w.noiseField.emit(c.x, c.z, NoiseKind.CRANK, 0.35 + k * 0.2);
          if ((bits[i] & 7) === 7) { const o = this.at(h, 13, 20); w.workshop?.lay(o.x, o.z, 900 + i, 1, 1, false); this.finish(i); }
          if (!this.road.dead && [3, 5, 6].includes(bits[i])) this.host.hunt?.(h.z - 150, -3.5);
          return;
        }
        t[i] = Math.max(0, t[i] - DT * 40);
        return;
      }
      case K.BROKEN: case K.SNIPER: case K.ROOFS: {
        if (over) return;
        const post = this.guards[0];
        if (h.kind === K.SNIPER) bits[i] = post && post.p.s.alive ? Math.min(255, post.glint) : 0;
        phase[i] = this.down() ? 2 : this.calm() ? 0 : 1;
        if (h.kind !== K.SNIPER) bits[i] = 0;
        // What they kept is there for whoever pulls up once nobody minds any more.
        const off = h.kind === K.BROKEN ? 9 : h.kind === K.SNIPER ? 13 : 10, dz = h.kind === K.ROOFS ? 3 : 0;
        if (phase[i] !== 2) { t[i] = 0; return; }
        if (this.work(i, h, off, dz, 3, 12)) { this.pay(h.kind === K.BROKEN ? PAY.BROKEN : h.kind === K.SNIPER ? PAY.SNIPER : PAY.ROOFS, i); if (h.kind !== K.ROOFS) { const o = this.at(h, 11, 6); w.workshop?.lay(o.x, o.z, 900 + i, 1, 1, false); } }
        return;
      }
      case K.TOLL: return this.toll(h, i, along, speed);
      case K.BUS: return this.bus(h, i, along);
      case K.HERD: return this.herd(h, i, along);
      case K.ALARM: {
        const c = this.at(h, 8.6, 0), x = c.x, y = c.y, z = c.z;
        if (phase[i] !== 1) {
          if (!over && !(bits[i] & 2)) {
            this.aim(0, x, y + 0.9, z - 1.2, 1.2); this.aim(1, x, y + 0.9, z + 1.2, 1.2);
            // A shot close by sets it off, and so does forcing the boot.
            if (this.loud(h) > 46 && heard.kind === NoiseKind.GUNFIRE && Math.hypot(heard.x - x, heard.z - z) < 24) this.alarm(i);
          }
          if (!over && this.work(i, h, 8.6, 0, 3.5)) { this.pay(PAY.ALARM); bits[i] |= 1; if (bits[i] & 2) this.finish(i); else this.alarm(i); }
          return;
        }
        if (w.tick % 24 === 0) w.noiseField.emit(x, z, NoiseKind.STUCK_HORN, 1.25);
        if ((this.held += DT) > 24) { bits[i] |= 2; t[i] = 0; if (bits[i] & 1) this.finish(i); else phase[i] = 0; }
        return;
      }
    }
  }
  private alarm(i: number): void { this.phase[i] = 1; this.held = 0; this.t[i] = 0; }

  /** Still on watch: sweeps, follows the truck and fires in bursts; at the dead too, if they come nearer. */
  private turret(h: Happening, i: number, lead: Vehicle, along: number): void {
    const { w, phase, bits } = this;
    if (phase[i] === DONE) return;
    const c = this.at(h, 10.6, 0), x = c.x, y = c.y + 1.7, z = c.z;
    if (phase[i] === 2) { if (this.work(i, h, 13, 5, 3, 13)) this.pay(PAY.TURRET, i); return; }
    this.aim(0, x, y, z, 0.8, along > -75 && along < 50);
    const on = along > -80 && along < 55;
    phase[i] = on ? 1 : 0; bits[i] = 0;
    if (!on) return;
    const beat = w.tick % 170;
    if (beat < 60) return;
    bits[i] = 1;
    if (beat % 11) return;
    const { horde } = w;
    let prey = null;
    if (this.road.dead && horde && beat % 2) { let d = 45; for (const q of horde.list) if (q.live) { const e = Math.hypot(q.x - x, q.z - z); if (e < d) { d = e; prey = q; } } }
    w.event(Ev.RIG, 255, 255, Rig.GUN, 0, x, y, z, 0, 0);
    if (prey) horde!.hurtZombie(prey, 70, 1, -1, false); else if (w.col.clear(x, y + 0.4, z, lead.s[T.X], lead.s[T.Y] + 1.4, lead.s[T.Z])) this.sting(lead, 0.0055);
  }

  /** A box on a mast. Shot down first it is a quiet prize; left alone it lets three drones go. */
  private nest(h: Happening, i: number, lead: Vehicle, along: number): void {
    const { w, phase, t, bits, hp } = this;
    if (phase[i] === DONE) return;
    const c = this.at(h, 11, 0), x = c.x, y = c.y + NEST_H, z = c.z;
    if (phase[i] === 0) { this.aim(9, x, y, z, 1, along < -20 && along > -120); if (along > -70 && along < 70) { phase[i] = 1; bits[i] = 7; t[i] = 0; this.held = 0; for (let k = 0; k < 3; k++) hp[k] = 0; } return; }
    if (phase[i] !== 1) return;
    this.held += DT; t[i] = Math.min(255, this.held * DRONE_STEP);
    for (let k = 0; k < 3; k++) {
      if (!(bits[i] & (1 << k))) continue;
      droneAt(k, this.held, x, y, z, lead.s[T.X], lead.s[T.Y], lead.s[T.Z], spot);
      this.aim(k, spot.x, spot.y, spot.z, 0.75, this.held > 6);
      if (this.held > 4 && (w.tick + k * 60) % 180 === 0) this.sting(lead, 0.008);
    }
    if (this.held > DRONE_S || !(bits[i] & 7)) this.finish(i);
  }

  private mines(h: Happening, i: number, along: number): void {
    const { w, bits } = this;
    // The cleared path runs along the shoulder, between white stakes.
    if (along > -115 && along < 34) { this.lane = h.side * PATH; this.limit = along > -60 ? 9 : 14; }
    for (let k = 0; k < MINE_AT.length; k++) {
      if (bits[i] & (1 << k)) continue;
      const c = this.at(h, MINE_AT[k][0], MINE_AT[k][1]), x = c.x, y = c.y, z = c.z;
      if (along > -90) this.aim(k, x, y + 0.1, z, 0.5);
      for (const v of w.fleet.list) {
        if (!v.live || v.s[T.DEAD]) continue;
        const dx = x - v.s[T.X], dz = z - v.s[T.Z];
        if (Math.abs(dx) + Math.abs(dz) > 6) continue;
        const a = v.axes, lx = dx * a[0] + dz * a[2], lz = dx * a[6] + dz * a[8];
        if (Math.abs(lx) > 1.1 * TRUCK_SCALE || Math.abs(lz) > 2 * TRUCK_SCALE) continue;
        this.blow(i, k);
        const wheel = W0 + ((lz < 0 ? 2 : 0) + (lx > 0 ? 1 : 0)) * WN + TW.FLAT;
        v.s[wheel] = Math.min(1, v.s[wheel] + 0.6); v.s[T.VX] *= 0.75; v.s[T.VZ] *= 0.75; v.s[T.VY] += 1.6;
        w.fleet.dent(v, clamp(lx, -1, 1), -0.3, clamp(lz, -2, 2), 0, 1, 0, 24_000); w.fleet.weakenBy(v, 0.06);
        w.event(Ev.BROKE, 255, v.id, Broke.TYRE + (lz < 0 ? 2 : 0) + (lx > 0 ? 1 : 0), 1, x, y + 0.3, z, 0, 0);
        v.changed = v.touched = v.moved = w.tick;
        break;
      }
    }
    if (this.phase[i] !== DONE && this.work(i, h, 11.6, 24, 3, 9)) this.pay(PAY.MINES, i);
  }
  private blow(i: number, k: number): void {
    if (this.bits[i] & (1 << k)) return;
    this.bits[i] |= 1 << k;
    const c = this.at(this.plan[i], MINE_AT[k][0], MINE_AT[k][1]);
    this.boom(c.x, c.y + 0.3, c.z, 5, 260);
  }

  /** Stop and pay, break through, or shoot the winch that holds the chain up. */
  private toll(h: Happening, i: number, along: number, speed: number): void {
    const { w, phase, t, bits } = this;
    if (phase[i] >= 2) { if (along > 60) this.finish(i); return; }
    const c = this.at(h, 7.3, 0);
    this.aim(0, c.x, c.y + 0.9, c.z, 0.7, phase[i] === 1);
    const calm = this.calm();
    phase[i] = calm ? 0 : 1;
    if (calm && this.host.scrap >= TOLL && along < 0 && along > -150) this.limit = this.stopIn(-along - 8);
    if (calm && this.halted(h, 0, -9, 8)) {
      if (this.host.scrap >= TOLL) { t[i] += (DT / 2.5) * 255; if (t[i] >= 255) { this.host.scrap -= TOLL; t[i] = 0; phase[i] = 2; bits[i] = 1; } }
      else if ((this.held += DT) > 6) this.rouse();
    } else t[i] = Math.max(0, t[i] - DT * 60);
    for (const id of this.host.friendlyIds) {
      const v = w.fleet.list[id];
      if (!v?.live || v.s[T.DEAD]) continue;
      const m = this.at(h, 0, 0), dz = v.s[T.Z] + v.axes[8] * 2.6 - m.z, across = Math.abs(v.s[T.X] - m.x);
      if (dz < 0 || dz > 3 || across > 8 || speed < 0.6) continue;
      // Steel across the bumper: it parts, and takes some of the front with it.
      const hard = clamp(speed / 22, 0.25, 1);
      w.fleet.dent(v, 0, 0.1, 2.5, 0, 0, -1, 42_000 * hard); w.fleet.weakenBy(v, 0.06 * hard);
      w.fleet.setPart(v, Broke.RADIATOR, Math.min(1, w.fleet.state(v, Broke.RADIATOR) + 0.14 * hard));
      v.s[T.VX] *= 0.62; v.s[T.VZ] *= 0.62;
      w.event(Ev.CRASH, 255, v.id, 0, 70 * hard, v.s[T.X], v.s[T.Y] + 0.6, v.s[T.Z], 0, 0); w.noise(v.s[T.X], v.s[T.Y], v.s[T.Z], 80, -1);
      phase[i] = 2; bits[i] = 2; t[i] = 0; this.rouse();
    }
  }

  /** The louder it gets the more it rocks; then the door gives. Quiet hands can empty the hold without that. */
  private bus(h: Happening, i: number, along: number): void {
    const { phase, t, bits } = this;
    if (phase[i] === DONE) return;
    const c = this.at(h, 8.9, 0), x = c.x, y = c.y + 1.6, z = c.z;
    if (Math.abs(along) < 40) this.lane = -h.side * 1.6;
    // `held` is how far the hold is emptied, seconds.
    this.held = this.halted(h, 8.9, 0) ? this.held + DT : Math.max(0, this.held - DT);
    bits[i] = Math.min(255, (this.held / 4) * 255);
    if (phase[i] < 2) {
      this.aim(0, x, y, z - 3, 1.5); this.aim(1, x, y, z, 1.5); this.aim(2, x, y, z + 3, 1.5);
      const l = this.loud(h);
      t[i] = clamp(t[i] + (l > 14 ? l * 1.5 : -26) * DT + (this.held > 0 ? 14 * DT : 0), 0, 255);
      phase[i] = t[i] > 40 ? 1 : 0;
      if (t[i] > 250) { phase[i] = 2; this.w.event(Ev.CRASH, 255, 255, 0, 60, x, y, z, 0, 0); this.sleepers(h, 9, 5.4, 0, 4, true); }
    }
    if (this.held >= 4) this.pay(PAY.BUS, i);
  }

  /** A stream of them over the road, going somewhere. They pass who waits and keeps quiet. */
  private herd(h: Happening, i: number, along: number): void {
    const { phase, t } = this, { horde } = this.w;
    if (phase[i] === DONE || !horde) return;
    if (phase[i] === 0) {
      if (along < -165 || along > 20) return;
      phase[i] = 1; this.wait = 0;
      const a = this.at(h, 0, 0), x0 = a.x;
      for (let k = 0; k < 15; k++) {
        const p = this.at(h, 15 + k * 1.9, ((k * 5) % 11) - 5), q = horde.spawn(p.x, p.y, p.z, k % 5 === 0 ? ZKind.SHAMBLER : ZKind.RUNNER, x0 < p.x ? -Math.PI / 2 : Math.PI / 2, false, true);
        if (q) q.march = 1.9 + (k % 3) * 0.12;
      }
    }
    this.wait += DT; t[i] = Math.min(255, this.wait * 8);
    let left = 0;
    const m = this.at(h, 0, 0);
    for (const q of horde.list) if (q.live && q.march > 0) { if ((q.x - m.x) * -h.side < 9) left++; else if ((q.x - m.x) * -h.side > 46) q.march = 0; }
    if (left && along < 0 && this.wait < 26) this.limit = this.stopIn(-along - 34); else if (left && along < 8) this.limit = 9;
    if (along > 10) { if (!left || this.wait > 24) this.pay(PAY.HERD, i); else this.finish(i); }
  }

  // ---------------------------------------------------------------- shot at, and shooting

  struck(team: number, x: number, y: number, z: number, dx: number, dy: number, dz: number): number {
    this.struckAt = -1;
    if (this.near < 0 || team !== 0) return 9;
    let best = 9;
    const l2 = dx * dx + dy * dy + dz * dz || 1;
    for (let k = 0; k < this.aims.length; k++) {
      const a = this.aims[k];
      if (!a.on) continue;
      const u = clamp(((a.x - x) * dx + (a.y - y) * dy + (a.z - z) * dz) / l2, 0, 1), ex = x + dx * u - a.x, ey = y + dy * u - a.y, ez = z + dz * u - a.z;
      if (ex * ex + ey * ey + ez * ez < a.r * a.r && u < best) { best = u; this.struckAt = k; }
    }
    return best;
  }
  hit(by = -1): void {
    const i = this.near, k = this.struckAt;
    if (i < 0 || k < 0) return;
    // A machine's stray round never sets off the crew's own fuel, or an alarm: that is for a person to choose.
    if ((this.plan[i].kind === K.TANKER || this.plan[i].kind === K.ALARM) && this.w.byId(by)?.brain) return;
    const h = this.plan[i], a = this.aims[k], { w, hp, phase, bits } = this;
    if (h.kind !== K.MINES) w.event(Ev.RIG, 255, 255, Rig.GUN, 0, a.x, a.y, a.z, 0, 0);
    switch (h.kind) {
      case K.TANKER: if (++hp[0] >= HITS.TANKER && !(bits[i] & 1)) this.burst(h, i); break;
      case K.TURRET: if (++hp[0] >= HITS.TURRET && phase[i] < 2) { phase[i] = 2; bits[i] = 0; this.boom(a.x, a.y, a.z, 2.5, 60); } break;
      case K.NEST:
        if (k === 9) { if (++hp[9] >= HITS.NEST && phase[i] === 0) { bits[i] = 128; this.boom(a.x, a.y, a.z, 2, 0); this.pay(PAY.NEST, i); } }
        else if (++hp[k] >= HITS.DRONE && bits[i] & (1 << k)) { bits[i] &= ~(1 << k); w.event(Ev.RIG, 255, 255, Rig.BOOM, 1.5, a.x, a.y, a.z, 0, 0); this.pay(3); }
        break;
      case K.MINES: this.blow(i, k); break;
      case K.TOLL: if (++hp[0] >= HITS.WINCH && phase[i] < 2) { phase[i] = 2; bits[i] = 4; this.rouse(); } else this.rouse(); break;
      case K.BUS: this.t[i] = Math.min(255, this.t[i] + 60); break;
      case K.ALARM: if (phase[i] === 0) this.alarm(i); break;
    }
  }
  /** The tanker goes up: everything round it does, and a truck that stood too near pays for it. */
  private burst(h: Happening, i: number): void {
    const { w } = this, c = this.at(h, 9.6, 0), x = c.x, y = c.y + 1.5, z = c.z;
    this.bits[i] = 1; this.boom(x, y, z, 24, 420); this.pay(PAY.TANKER, i);
    for (const v of w.fleet.list) { if (!v.live || v.s[T.DEAD]) continue; const d = Math.hypot(v.s[T.X] - x, v.s[T.Z] - z); if (d < 17) { w.fleet.weakenBy(v, 0.35 * (1 - d / 17)); w.fleet.dent(v, 0, 0.3, 0, 0, 0, -1, 40_000 * (1 - d / 17)); v.touched = w.tick; } }
  }

  /** A machine with nobody to shoot at takes on whatever here means harm. True: it does. */
  shoot(p: Player, c: Cmd): boolean {
    if (this.near < 0) return false;
    let best: Aim | null = null, d = 110;
    for (const a of this.aims) if (a.on && a.foe) { const e = Math.hypot(a.x - p.s.x, a.z - p.s.z); if (e < d) { d = e; best = a; } }
    if (!best) return false;
    const dx = best.x - p.s.x, dz = best.z - p.s.z, v = p.s.seat ? this.w.fleet.of(p) : null;
    c.yaw = Math.atan2(dx, dz); c.pitch = clamp(-Math.atan2(best.y - p.s.y - p.s.eye, Math.hypot(dx, dz) || 1), -0.9, 0.8);
    if (v && !fires(placeOf(p.s.seat), wrapAngle(c.yaw - Math.atan2(v.axes[6], v.axes[8])), c.pitch)) return false;
    if ((p.s.jam || p.s.ammo0 === 0) && p.s.reloadT === 0 && this.w.tick % 20 === 0) c.buttons |= Btn.RELOAD;
    else if ((this.w.tick + p.id) % 12 < 5) c.buttons |= Btn.FIRE;
    return true;
  }

  // The rest of what a mode may add: nothing here needs a key.
  offer(): number { return 0; }
  use(): void { /* nothing to press */ }
  works(): boolean { return true; }
  step(): void { /* stepped by its trip */ }
}
