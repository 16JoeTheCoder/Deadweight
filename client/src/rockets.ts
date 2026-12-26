// Rockets as seen: they fly straight and slowly, trailing smoke, until the server says where they burst.
import type { GameEvent } from '@shared/contracts';
import { FOES } from '@shared/tuning';
import { Cell, type Effects } from './fx';
import type { Sound } from './audio';

interface Rocket { t: number; x: number; y: number; z: number; vx: number; vy: number; vz: number }
export class RocketsView {
  private readonly all = new Map<number, Rocket>();
  private readonly fx: Effects;
  private readonly sound: Sound;
  constructor(fx: Effects, sound: Sound) { this.fx = fx; this.sound = sound; }
  move(dx: number, dz: number): void { for (const r of this.all.values()) { r.x += dx; r.z += dz; } }
  clear(): void { this.all.clear(); }
  launch(e: GameEvent): void {
    const cp = Math.cos(e.pitch), v = FOES.rocketSpeed;
    this.all.set(e.other, { t: 0, x: e.x, y: e.y, z: e.z, vx: Math.sin(e.yaw) * cp * v, vy: -Math.sin(e.pitch) * v, vz: Math.cos(e.yaw) * cp * v });
    this.fx.muzzle(e.x, e.y, e.z, Math.sin(e.yaw), 0, Math.cos(e.yaw), 1.6, 1);
    this.sound.play('grapple_fire', 1, 0.45, e, 90);
  }
  blast(e: GameEvent): void {
    this.all.delete(e.other);
    this.fx.puff(e.x, e.y + 0.3, e.z, 1.6, 14, 2.2);
    this.fx.muzzle(e.x, e.y + 0.2, e.z, 0, 1, 0, 5, 1);
    this.fx.impact('mud', e.x, e.y, e.z, 0, 1, 0);
    for (let i = 0; i < 26; i++) { const a = Math.random() * 6.28, u = Math.random(), s = 4 + Math.random() * 9; this.fx.spawn(Cell.SMOKE, i < 12, e.x, e.y + 0.3, e.z, Math.cos(a) * s * (1 - u * 0.5), u * s, Math.sin(a) * s * (1 - u * 0.5), 0.25, 2.2, i < 12 ? 0.25 : 1.6, i < 12 ? 1 : 0.35, i < 12 ? 0.6 : 0.31, i < 12 ? 0.2 : 0.27, i < 12 ? 0.8 : 0.5, 2.5, 0.2); }
    this.sound.play('impact_body', 1, 0.35, e, 120);
    this.sound.play('land', 1, 0.4, e, 120);
  }
  update(dt: number): void {
    for (const [id, r] of this.all) {
      if ((r.t += dt) > 4.5) { this.all.delete(id); continue; }
      r.x += r.vx * dt; r.y += r.vy * dt; r.z += r.vz * dt;
      const l = FOES.rocketSpeed;
      this.fx.tracer(r.x, r.y, r.z, r.vx / l, r.vy / l, r.vz / l, 0.6, 0.09, 1);
      this.fx.spawn(Cell.SMOKE, false, r.x - r.vx * 0.02, r.y - r.vy * 0.02, r.z - r.vz * 0.02, (Math.random() - 0.5) * 0.4, 0.3, (Math.random() - 0.5) * 0.4, 0.09, 0.5, 1.1, 0.8, 0.78, 0.74, 0.5, 1, 0.3);
    }
  }
}
