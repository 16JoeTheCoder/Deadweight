// What the other side brings against machines: a man who steals your limbs, a man with rockets, a man who jams your magnets.
import { Ev, Kit, LimbBit, Move, PartMode, allied, machine } from './contracts.ts';
import { newTrace } from './collide.ts';
import { segSeg } from './math.ts';
import { newSocket, socket } from './poses.ts';
import { DT, FOES } from './tuning.ts';
import type { Part, Player, World } from './world.ts';

interface Rocket { live: boolean; id: number; by: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number }
const tr = newTrace(), at = newSocket(), hit = { t: 0 };
const LIMBS = [LimbBit.ARM_L, LimbBit.ARM_R, LimbBit.LEG_L, LimbBit.LEG_R];

export class Foes {
  private readonly w: World;
  readonly rockets: Rocket[] = Array.from({ length: 8 }, (_, id) => ({ live: false, id, by: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: 0 }));
  constructor(w: World) { this.w = w; }

  // ---------------------------------------------------------------- rockets
  launch(p: Player, x: number, y: number, z: number, yaw: number, pitch: number): void {
    const { w } = this, r = this.rockets.find((q) => !q.live);
    if (!r || w.tick - p.launched < FOES.reload * 60) return;
    p.launched = w.tick;
    const cp = Math.cos(pitch), v = FOES.rocketSpeed;
    r.live = true; r.by = p.id; r.t = 0; r.x = x; r.y = y; r.z = z;
    r.vx = Math.sin(yaw) * cp * v; r.vy = -Math.sin(pitch) * v; r.vz = Math.cos(yaw) * cp * v;
    w.event(Ev.ROCKET, p.id, r.id, 0, 0, x, y, z, yaw, pitch);
    w.noise(x, y, z, 80, p.id, r.vx / v, r.vy / v, r.vz / v);
  }
  private blast(r: Rocket, x: number, y: number, z: number): void {
    const { w } = this, team = w.byId(r.by)?.team ?? -1, R = FOES.blast;
    r.live = false;
    w.event(Ev.BLAST, r.by, r.id, 0, 0, x, y, z, 0, 0);
    w.noise(x, y, z, 110, -1);
    for (const p of w.players) {
      const s = p.s, dx = s.x - x, dy = s.y + s.height * 0.5 - y, dz = s.z - z, d = Math.hypot(dx, dy, dz) || 1;
      if (!s.alive || d > R || (allied(p.team, team) && p.id !== r.by) || !w.col.clear(x, y, z, s.x, s.y + s.height * 0.5, s.z)) continue;
      const k = 1 - d / R;
      // Limbs first: a machine loses pieces to a rocket more often than its life.
      if (machine(p.team) && s.move !== Move.HEAD && d < R * 0.65) { const have = LIMBS.filter((b) => s.mask & b), n = have.length ? have[(w.tick + p.id) % have.length] : 0; if (n) w.sever(p, n, (dx / d) * 7, 5, (dz / d) * 7); }
      w.damage(p, r.by, s.mask === LimbBit.HEAD ? LimbBit.HEAD : LimbBit.TORSO, FOES.blastDamage * k, s.x, s.y + s.height * 0.6, s.z, dx / d, 0.3, dz / d, 3 + 7 * k);
    }
    for (const q of w.parts) if (q.live && q.mode === PartMode.SENTRY && Math.hypot(q.x - x, q.y - y, q.z - z) < R * 0.8) w.arsenal.hurt(q, r.by, 200, q.x, q.y, q.z, 0);
  }
  private fly(r: Rocket): void {
    const { w } = this, dx = r.vx * DT, dy = r.vy * DT, dz = r.vz * DT, team = w.byId(r.by)?.team ?? -1;
    w.col.sweep(r.x, r.y, r.z, dx, dy, dz, 0, 0, tr);
    let t = tr.brush >= 0 ? Math.max(0, tr.t - 0.2) : 9;
    for (const p of w.players) {
      const s = p.s;
      if (!s.alive || p.id === r.by || allied(p.team, team)) continue;
      if (segSeg(r.x, r.y, r.z, dx, dy, dz, s.x, s.y + 0.2, s.z, s.x, s.y + s.height - 0.2, s.z, hit) < 0.35 * 0.35) t = Math.min(t, hit.t);
    }
    r.t += DT;
    if (t < 9 || r.t > 4) { const k = Math.min(1, t); this.blast(r, r.x + dx * k, r.y + dy * k, r.z + dz * k); return; }
    r.x += dx; r.y += dy; r.z += dz;
  }

  // ---------------------------------------------------------------- the scrap hunter

  /** A limb or an arm on guard that he could take from here. */
  loot(p: Player, reach: number): Part | null {
    let best = reach, found: Part | null = null;
    for (const q of this.w.parts) {
      if (!q.live || (q.mode !== PartMode.REST && q.mode !== PartMode.SENTRY) || q.bit >= LimbBit.PLATE_SH_L || q.bit === LimbBit.HEAD) continue;
      const o = this.w.byId(q.origin);
      if (!o || !machine(o.team) || allied(o.team, p.team)) continue;
      const d = Math.hypot(q.x - p.s.x, q.y - p.s.y, q.z - p.s.z);
      if (d < best) { best = d; found = q; }
    }
    return found;
  }
  hauled(p: Player): Part | null { for (const q of this.w.parts) if (q.live && q.mode === PartMode.HAULED && q.by === p.id) return q; return null; }
  grab(p: Player): void {
    const q = this.hauled(p) ? null : this.loot(p, 1.9);
    if (!q) return;
    q.mode = PartMode.HAULED; q.by = p.id; q.changed = this.w.tick;
    const o = this.w.byId(q.origin);
    if (o) this.w.arsenal.mark(o, p);
    this.w.event(Ev.HAUL, p.id, q.origin, q.bit, 1, q.x, q.y, q.z, 0, 0);
  }
  /** Out of the yard with it: gone until the locker makes a new one. */
  escape(p: Player): void {
    const q = this.hauled(p);
    if (!q) return;
    q.live = false; q.changed = this.w.tick;
    this.w.event(Ev.HAUL, p.id, q.origin, q.bit, 0, q.x, q.y, q.z, 0, 0);
  }

  /** Is this machine's magnet drowned out? */
  jammed(p: Player): boolean {
    for (const o of this.w.players) if (o.s.alive && o.s.gear & Kit.JAMMER && !allied(o.team, p.team) && Math.hypot(o.s.x - p.s.x, o.s.z - p.s.z) < FOES.jam) return true;
    return false;
  }

  step(): void {
    const { w } = this;
    for (const r of this.rockets) if (r.live) this.fly(r);
    for (const q of w.parts) if (q.live && q.mode === PartMode.HAULED) {
      const p = w.byId(q.by);
      q.changed = w.tick;
      if (!p || !p.s.alive) { q.mode = PartMode.LOOSE; q.by = -1; q.vy = 2; continue; }
      socket(p.s, 0, false, at);
      q.x = at.x; q.y = at.y; q.z = at.z; q.vx = p.s.vx * 0.3; q.vz = p.s.vz * 0.3;
    }
  }
}
