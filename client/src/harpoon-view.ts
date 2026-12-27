// The harpoon at work: the spear in the air or in a body, and the cable from the truck to it, which lies on the road where it is slack.
// One draw for the spears; the cables share the one mesh of all ropes.
import { MOUNT_AT, Mount, Up, upAt } from '@shared/upgrades';
import { ABOM_DEFS } from '@shared/horde';
import { Catch, HARPOON, SPEARS, Spear } from '@shared/harpoon';
import { RING, TRUCK, TRUCK_SCALE, onTruck } from '@shared/truck';
import { TRUCK_POSE, type ClientSession, type ReelView, type TruckView } from '@shared/net';
import { forgeToMesh } from './crate-view';
import type { Effects } from './fx';
import { Forge, type V } from './forge';
import type { Stage } from './stage';
import { Swarm } from './swarm';

const STEEL: V = [0.42, 0.43, 0.44], DARK: V = [0.2, 0.2, 0.21], RED: V = [0.62, 0.16, 0.1];
/** The spear points along z, its tip at nought: the shaft sticks out behind. */
function spear(stage: Stage) {
  const f = new Forge();
  f.tube([0, 0, -1.05], [0, 0, -0.16], 0.026, 0.026, 6, STEEL);
  f.tube([0, 0, -0.18], [0, 0, 0.1], 0.055, 0.004, 5, STEEL);
  for (let i = 0; i < 3; i++) { const a = (i / 3) * 6.283, x = Math.cos(a), y = Math.sin(a); f.tube([x * 0.04, y * 0.04, -0.08], [x * 0.17, y * 0.17, -0.34], 0.018, 0.006, 4, STEEL); }
  // A red band and the eye the cable runs through.
  f.tube([0, 0, -0.52], [0, 0, -0.42], 0.034, 0.034, 6, RED);
  f.box([0, 0, -1.08], [0.1, 0.1, 0.09], DARK);
  return forgeToMesh(stage, 'spears', f);
}

interface Shot { on: boolean; x: number; y: number; z: number; dx: number; dy: number; dz: number; t: number; /** Seconds the cable still takes to come in after it is over. */ back: number }
const from = { x: 0, y: 0, z: 0 }, to = { x: 0, y: 0, z: 0 };

export class HarpoonView {
  private readonly spears: Swarm;
  private readonly shots: Shot[] = Array.from({ length: 8 * SPEARS }, () => ({ on: false, x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 1, t: 0, back: 0 }));
  private time = 0;
  constructor(stage: Stage) { this.spears = new Swarm(spear(stage), 8); }

  /** A spear goes off: drawn from here at once, without waiting for the next word of the server. */
  fire(truck: number, i: number, x: number, y: number, z: number, yaw: number, pitch: number): void {
    const s = this.shots[truck * SPEARS + i], c = Math.cos(pitch);
    if (!s) return;
    s.on = true; s.x = x; s.y = y; s.z = z; s.dx = Math.sin(yaw) * c; s.dy = -Math.sin(pitch); s.dz = Math.cos(yaw) * c; s.t = 0; s.back = 0;
  }
  shift(dx: number, dz: number): void { for (const s of this.shots) { s.x += dx; s.z += dz; } }

  update(c: ClientSession, fx: Effects, floor: (x: number, z: number) => number, dt: number): void {
    this.time += dt;
    for (let i = 0; i < c.reels.length; i++) {
      const r = c.reels[i], v = c.trucks[r.truck], s = this.shots[i];
      if (!v?.present) { s.on = false; s.back = 0; continue; }
      if (r.phase === Spear.HELD) {
        if (!this.caught(c, r)) continue;
        s.on = false; s.back = 0.35; s.x = to.x; s.y = to.y; s.z = to.z;
        this.cable(v, i % SPEARS, fx, floor, r.slack, r.pull);
        this.put(to.x, to.y, to.z, to.x - from.x, (to.y - from.y) * 0.4, to.z - from.z, 0.35);
        this.dust(c, r, v, fx, dt);
      } else if (s.on) {
        const l = HARPOON.speed * dt;
        s.t += dt; s.x += s.dx * l; s.y += s.dy * l; s.z += s.dz * l;
        if (s.t > 0.12 && r.phase !== Spear.FLYING || s.t > 0.8) { s.on = false; s.back = 0.35; }
        to.x = s.x; to.y = s.y; to.z = s.z;
        this.cable(v, i % SPEARS, fx, floor, 0.4, 0);
        this.put(s.x, s.y, s.z, s.dx, s.dy, s.dz, 0);
      } else if (s.back > 0) {
        // Cut, snapped or missed: what is left whips in over the ground.
        s.back -= dt;
        const k = Math.max(0, s.back / 0.35);
        this.end(v, i % SPEARS, s.x, s.z);
        to.x = from.x + (s.x - from.x) * k; to.z = from.z + (s.z - from.z) * k; to.y = Math.max(floor(to.x, to.z) + 0.05, from.y + (s.y - from.y) * k);
        fx.cable(from.x, from.y, from.z, to.x, to.y, to.z, 3 * k, 0, floor);
      }
    }
    this.spears.flush();
  }
  /** Where the hook sits, into `to`. */
  private caught(c: ClientSession, r: ReelView): boolean {
    if (r.what === Catch.ZED) {
      const z = c.zombies[r.who];
      if (!z?.present) return false;
      // Lying on its front with the head to the truck: between the shoulders.
      const sc = ABOM_DEFS[z.kind]?.scale ?? 1, l = 1.2 * sc;
      to.x = z.x + Math.sin(z.yaw) * l; to.y = z.y + 0.34 * sc; to.z = z.z + Math.cos(z.yaw) * l;
    } else if (r.what === Catch.TRUCK) {
      const o = c.trucks[r.who];
      if (!o?.present) return false;
      onTruck(o.now, o.axes, r.lx, 0, r.lz, to);
    } else { to.x = r.x; to.y = r.y; to.z = r.z; }
    return true;
  }
  /** The truck's end, into `from`: the drum on the bumper while the hook is ahead of it, else the ring under the tailgate, to which the cable runs beneath the truck. */
  private end(v: TruckView, i: number, x: number, z: number): void {
    const a = v.axes, ahead = (x - v.now[0]) * a[6] + (z - v.now[2]) * a[8], front = i === 0 && upAt(v.kit, Mount.BUMPER) === Up.HARPOON;
    if (front && ahead > 1.8 * TRUCK_SCALE) { const m = MOUNT_AT[Mount.BUMPER]; onTruck(v.now, a, m[0] * TRUCK_SCALE, (m[1] + 0.28) * TRUCK_SCALE - TRUCK.stand, (m[2] + 0.4) * TRUCK_SCALE, from); }
    else onTruck(v.now, a, RING.x, RING.y, RING.z, from);
  }
  private cable(v: TruckView, i: number, fx: Effects, floor: (x: number, z: number) => number, slack: number, pull: number): void {
    this.end(v, i, to.x, to.z);
    // Near its load it sings: a fine shiver.
    fx.cable(from.x, from.y, from.z, to.x, to.y, to.z, slack, pull > 0.45 ? (pull - 0.45) * 0.05 * Math.sin(this.time * 90) : 0, floor);
  }
  private put(x: number, y: number, z: number, dx: number, dy: number, dz: number, into: number): void {
    const l = Math.hypot(dx, dy, dz) || 1, fx = dx / l, fy = dy / l, fz = dz / l, h = Math.hypot(fx, fz) || 1, rx = fz / h, rz = -fx / h;
    // Right, up, ahead; in a body the tip is out of sight.
    this.spears.add(rx, 0, rz, fy * rz, h, -fy * rx, fx, fy, fz, x + fx * into, y + fy * into, z + fz * into, 1, 1, 1, 1);
  }
  /** What is dragged at speed throws up the road. */
  private dust(c: ClientSession, r: ReelView, v: TruckView, fx: Effects, dt: number): void {
    const fast = Math.hypot(v.now[TRUCK_POSE.VX], v.now[TRUCK_POSE.VX + 2]);
    if (r.what !== Catch.ZED || fast < 4 || Math.random() > dt * Math.min(16, fast)) return;
    const z = c.zombies[r.who], sc = ABOM_DEFS[z.kind]?.scale ?? 1, back = Math.random() * 1.6 * sc;
    fx.puff(z.x + Math.sin(z.yaw) * back, z.y, z.z + Math.cos(z.yaw) * back, 0.18 + 0.14 * sc, 1, 0.5);
  }
}
