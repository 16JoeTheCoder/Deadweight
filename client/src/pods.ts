// What flies home and what is welded on: the pod round a head, the cradles on the dashboard, the junk robots wear, and the countdown.
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { LimbBit, Move, placeOf } from '@shared/contracts';
import { Chest, SPEAKER, TOASTER, junkAt } from '@shared/junk';
import type { ClientSession, View } from '@shared/net';
import { POD, PODS } from '@shared/pods';
import { CRADLE, LEDGE } from '@shared/truck';
import type { Sound } from './audio';
import { Cell, type Effects } from './fx';
import { breathe } from './scenery-material';
import type { Soldier } from './soldier';
import type { Stage } from './stage';
import { Swarm, boxes } from './swarm';

type P3 = { x: number; y: number; z: number };
const a: P3 = { x: 0, y: 0, z: 0 }, b: P3 = { x: 0, y: 0, z: 0 };
const WHITE: [number, number, number] = [1, 1, 1];
/** Boxes round a circle in the plane across z. */
const ring = (n: number, r: number, w: number, h: number, d: number): number[][] => Array.from({ length: n }, (_, i) => { const t = (i / n) * Math.PI * 2; return [Math.cos(t) * r, Math.sin(t) * r, 0, w, h, d, t]; });
/** Each shape stands along y, its joint at 0 and its end at 1 (a limb), or sits round 0 (a chest, a head piece). */
const SHAPES: Record<string, number[][]> = {
  pod: [...ring(8, 0.19, 0.03, 0.16, 0.34), ...ring(4, 0.24, 0.1, 0.02, 0.12), [0, 0, -0.2, 0.2, 0.2, 0.07, 0], [0, 0, -0.26, 0.12, 0.12, 0.08, 0.78]],
  cradle: [[0, -0.13, 0, 0.26, 0.05, 0.24, 0], [-0.13, -0.05, 0, 0.03, 0.16, 0.2, 0], [0.13, -0.05, 0, 0.03, 0.16, 0.2, 0], [0, -0.04, 0.12, 0.22, 0.14, 0.03, 0]],
  pipe: [[0, 0.5, 0, 0.055, 1, 0.055, 0], [0, 0.5, 0, 0.039, 1.02, 0.07, 0], [0, 0.48, 0, 0.09, 0.05, 0.09, 0], [0, 0.98, 0, 0.09, 0.05, 0.09, 0]],
  door: [[0, 0.5, 0.05, 0.46, 0.86, 0.045, 0], [-0.12, 0.5, 0.085, 0.16, 0.05, 0.03, 0], [0, 0.98, 0.05, 0.4, 0.05, 0.05, 0], [0.2, 1.1, 0.05, 0.04, 0.26, 0.04, 0.35], [-0.18, 1.1, 0.05, 0.04, 0.26, 0.04, 0], [0, 0.5, 0, 0.07, 1, 0.05, 0]],
  jaw: [[0, 0.4, 0, 0.17, 0.8, 0.15, 0], [0.09, 0.95, 0, 0.06, 0.42, 0.1, -0.22], [-0.09, 0.95, 0, 0.06, 0.42, 0.1, 0.22], ...[0, 1, 2].flatMap((i) => [[0.07, 0.85 + i * 0.1, 0, 0.05, 0.03, 0.03, 0.5], [-0.07, 0.85 + i * 0.1, 0, 0.05, 0.03, 0.03, -0.5]])],
  post: [[0, 0.5, 0, 0.09, 1.04, 0.09, 0], [0, 0.3, 0.05, 0.12, 0.02, 0.02, 0], [0, 0.62, 0.05, 0.12, 0.02, 0.02, 0.3], [0, 0.02, 0, 0.14, 0.05, 0.14, 0]],
  wheel: [[0, 0.36, 0, 0.05, 0.72, 0.05, 0], [0.05, 0.75, 0, 0.02, 0.34, 0.04, 0], [-0.05, 0.75, 0, 0.02, 0.34, 0.04, 0]],
  microwave: [[0, 0, 0.02, 0.5, 0.34, 0.36, 0], [-0.06, 0, 0.205, 0.33, 0.24, 0.02, 0], [0.18, 0.05, 0.205, 0.08, 0.05, 0.02, 0], [0.18, -0.05, 0.205, 0.07, 0.08, 0.02, 0]],
  washer: [[0, 0, 0.02, 0.48, 0.5, 0.4, 0], ...ring(12, 0.15, 0.03, 0.08, 0.05).map((q) => [q[0], q[1] - 0.04, 0.22, q[3], q[4], q[5], q[6]]), [0.12, 0.2, 0.22, 0.12, 0.05, 0.03, 0]],
  spine: [...[-2, -1, 0, 1, 2].map((i) => [0, i * 0.11, -0.2, 0.12, 0.07, 0.12, 0]), ...[-2, -1, 0, 1, 2].flatMap((i) => [[0.12, i * 0.11, -0.16, 0.18, 0.025, 0.03, 0.3], [-0.12, i * 0.11, -0.16, 0.18, 0.025, 0.03, -0.3]])],
  toaster: [[0, 0.17, 0, 0.2, 0.13, 0.15, 0], [0, 0.245, 0.03, 0.15, 0.03, 0.025, 0], [0, 0.245, -0.03, 0.15, 0.03, 0.025, 0], [0.11, 0.17, 0, 0.02, 0.03, 0.03, 0]],
  speaker: [[0, 0, 0.16, 0.16, 0.12, 0.06, 0], ...ring(6, 0.07, 0.02, 0.07, 0.06).map((q) => [q[0], q[1], 0.21, q[3], q[4], q[5], q[6]])],
  // The tyre of the wheel leg turns as it rolls.
  tyre: [...ring(14, 0.24, 0.025, 0.115, 0.04), ...[0, 1, 2].map((i) => [0, 0, 0, 0.47, 0.008, 0.01, (i * Math.PI) / 3])],
};
const TINT: Record<string, [number, number, number]> = {
  pod: [0.78, 0.3, 0.12], cradle: [0.2, 0.21, 0.22], pipe: [0.42, 0.36, 0.3], door: [0.35, 0.47, 0.52], jaw: [0.55, 0.36, 0.3], post: [0.44, 0.33, 0.22], wheel: [0.4, 0.42, 0.44], microwave: [0.62, 0.61, 0.57],
  washer: [0.72, 0.73, 0.72], spine: [0.66, 0.55, 0.43], toaster: [0.66, 0.67, 0.68], speaker: [0.16, 0.16, 0.17], tyre: [0.09, 0.09, 0.1],
};
/** Real limbs that junk stands in for: not drawn. The hands stay, for what they hold. */
export function junkVeil(junk: number): number {
  let m = 0;
  if (junkAt(junk, 2)) m |= LimbBit.ARM_L | LimbBit.PLATE_ARM_L | LimbBit.PLATE_SH_L;
  if (junkAt(junk, 3)) m |= LimbBit.ARM_R | LimbBit.PLATE_ARM_R | LimbBit.PLATE_SH_R;
  if (junkAt(junk, 4)) m |= LimbBit.LEG_L;
  if (junkAt(junk, 5)) m |= LimbBit.LEG_R;
  if (junkAt(junk, 1) === Chest.MICROWAVE || junkAt(junk, 1) === Chest.WASHER) m |= LimbBit.PLATE_CHEST;
  return m;
}
const ARM = ['', 'pipe', 'door', 'jaw'], LEG = ['', 'post', 'wheel'], CHEST = ['', 'microwave', 'washer', 'spine'];

export class PodsView {
  private readonly swarms = new Map<string, Swarm>();
  private readonly stage: Stage; private readonly fx: Effects; private readonly sound: Sound;
  private roll = 0;
  /** Seconds one has been a head, for the words and the bar. */
  private bare = 0; private beep = 0; private last = 0;
  constructor(stage: Stage, fx: Effects, sound: Sound) { this.stage = stage; this.fx = fx; this.sound = sound; }
  private swarm(name: string): Swarm {
    let s = this.swarms.get(name);
    if (!s) {
      const mesh = boxes(this.stage, `junk-${name}`, SHAPES[name], WHITE), m = new StandardMaterial(`junk-${name}`, this.stage.scene);
      m.specularColor = new Color3(0.2, 0.2, 0.2); breathe(m, this.stage.tex);
      mesh.material = m; mesh.receiveShadows = true;
      this.swarms.set(name, (s = new Swarm(mesh, 12)));
    }
    return s;
  }
  private put(name: string, x: P3, y: P3, z: P3, at: P3): void { const [r, g, c] = TINT[name]; this.swarm(name).add(x.x, x.y, x.z, y.x, y.y, y.z, z.x, z.y, z.z, at.x, at.y, at.z, r, g, c, 1); }
  /** Along a limb, from its joint to its end, with the flat of it turned forward. */
  private limb(name: string, from: P3, to: P3, yaw: number, spin = 0): void {
    let x = to.x - from.x, y = to.y - from.y, z = to.z - from.z;
    const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
    let fx = Math.sin(yaw), fy = 0, fz = Math.cos(yaw);
    const k = fx * x + fz * z; fx -= k * x; fy -= k * y; fz -= k * z;
    const m = Math.hypot(fx, fy, fz) || 1; fx /= m; fy /= m; fz /= m;
    if (name === 'wheel') {
      // The rolling end: its axle across the leg.
      const sx = y * fz - z * fy, sy = z * fx - x * fz, sz = x * fy - y * fx, c = Math.cos(spin), s = Math.sin(spin), ux = x * c + fx * s, uy = y * c + fy * s, uz = z * c + fz * s;
      a.x = to.x - x * 0.12; a.y = to.y - y * 0.12; a.z = to.z - z * 0.12;
      this.put('tyre', { x: ux, y: uy, z: uz }, { x: sy * uz - sz * uy, y: sz * ux - sx * uz, z: sx * uy - sy * ux }, { x: sx, y: sy, z: sz }, a);
    }
    this.put(name, { x: y * fz - z * fy, y: z * fx - x * fz, z: x * fy - y * fx }, { x: x * l, y: y * l, z: z * l }, { x: fx, y: fy, z: fz }, from);
  }
  private wear(v: View, q: Soldier): void {
    const { junk, mask } = v, turn = v.yaw;
    const on = (i: number): number => (mask & (1 << i) ? junkAt(junk, i) : 0);
    for (const [i, up, end] of [[2, 'upperarm_l', 'hand_l'], [3, 'upperarm_r', 'hand_r']] as const) if (on(i)) { q.joint(up, a); q.joint(end, b); this.limb(ARM[on(i)], { ...a }, b, turn); }
    for (const [i, up, end] of [[4, 'thigh_l', 'foot_l'], [5, 'thigh_r', 'foot_r']] as const) if (on(i)) { q.joint(up, a); q.joint(end, b); b.y -= 0.08; this.limb(LEG[on(i)], { ...a }, b, turn, this.roll); }
    const s = Math.sin(turn), c = Math.cos(turn), X = { x: c, y: 0, z: -s }, Y = { x: 0, y: 1, z: 0 }, Z = { x: s, y: 0, z: c };
    if (on(1)) { q.joint('spine_03', a); this.put(CHEST[on(1)], X, Y, Z, a); }
    if (junk & (TOASTER | SPEAKER) && mask & 1) { q.joint('Head', a); if (junk & TOASTER) this.put('toaster', X, Y, Z, a); if (junk & SPEAKER) this.put('speaker', X, Y, Z, a); }
  }
  update(session: ClientSession, soldier: (id: number) => Soldier | undefined, first: boolean, axesOf: (v: View) => ArrayLike<number> | null, cam: P3, dt: number): void {
    const me = session.self;
    this.roll += dt * 9;
    const one = (v: View, mine: boolean): void => {
      if (!v.alive || (!mine && !v.present)) return;
      if (v.move === Move.CARRIED && v.on === POD) {
        const l = Math.hypot(v.vx, v.vy, v.vz) || 1, f = { x: v.vx / l, y: v.vy / l, z: v.vz / l }, t = this.roll * 0.7 + v.id;
        // It spins about the way it goes.
        const h = Math.hypot(f.x, f.z) || 1, r = { x: f.z / h, y: 0, z: -f.x / h }, u = { x: f.y * r.z, y: f.z * r.x - f.x * r.z, z: -f.y * r.x }, c = Math.cos(t), s = Math.sin(t);
        a.x = v.x; a.y = v.y + 0.15; a.z = v.z;
        if (!mine || !first) this.put('pod', { x: r.x * c + u.x * s, y: r.y * c + u.y * s, z: r.z * c + u.z * s }, { x: u.x * c - r.x * s, y: u.y * c - r.y * s, z: u.z * c - r.z * s }, f, a);
        if (dt > 0) for (let i = 0; i < 2; i++) this.fx.spawn(Cell.SMOKE, false, a.x - f.x * 0.4, a.y - f.y * 0.4, a.z - f.z * 0.4, (Math.random() - 0.5) * 0.8 - f.x * 2, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8 - f.z * 2, 0.12, 0.9, 1.1, 0.8, 0.77, 0.72, 0.5, 1, 0.4);
        return;
      }
      if (v.move === Move.SEAT && placeOf(v.seat) >= CRADLE && placeOf(v.seat) < LEDGE) {
        const m = mine && first ? null : axesOf(v);
        if (m) { a.x = v.x; a.y = v.y + 0.14; a.z = v.z; this.put('cradle', { x: m[0], y: m[1], z: m[2] }, { x: m[3], y: m[4], z: m[5] }, { x: m[6], y: m[7], z: m[8] }, a); }
        return;
      }
      if (!v.junk || (mine && first) || Math.hypot(v.x - cam.x, v.z - cam.z) > 70) return;
      const q = soldier(v.id); if (q) this.wear(v, q);
    };
    one(me, true);
    for (const r of session.remotes.values()) one(r.view, false);
    for (const s of this.swarms.values()) s.flush();
    // The countdown is heard as well as seen.
    const head = me.alive === 1 && me.mask === LimbBit.HEAD, wait = head ? me.move === Move.HEAD : me.weak > 0 && session.s.respawnT > 0;
    this.bare = head ? this.bare + dt : 0;
    if (wait) { if ((this.beep -= dt) <= 0) { this.last = Math.max(0.12, (this.last || 0.4) * 0.8); this.beep = this.last; this.sound.play('beep', 0.5); } } else { this.last = 0.4; this.beep = 0; }
  }
  /** How far along the wait, the flight or the weld is, 0 to 1. */
  progress(session: ClientSession): number {
    const s = session.s;
    return s.move === Move.CARRIED && s.on === POD ? Math.min(1, s.mt / Math.max(0.1, s.mdur)) : Math.min(1, this.bare / PODS.weld);
  }
  dispose(): void { for (const s of this.swarms.values()) s.dispose(); this.swarms.clear(); }
}

