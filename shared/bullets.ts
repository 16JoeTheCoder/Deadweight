// Projectiles, stored as arrays so firing never allocates. The server uses them for damage, clients for looks.
import { newTrace, type Collider } from './collide.ts';
import { DT, GUN, WEAPONS } from './tuning.ts';
import { pelletDir } from './player.ts';

const CAPACITY = 256;
const F = () => new Float64Array(CAPACITY);
const dir = { x: 0, y: 0, z: 0 };
const tr = newTrace();

export class Bullets {
  readonly x = F(); readonly y = F(); readonly z = F();
  readonly vx = F(); readonly vy = F(); readonly vz = F();
  readonly life = F();
  readonly owner = new Int16Array(CAPACITY);
  readonly weapon = new Uint8Array(CAPACITY);
  /** Packed list of live slots. */
  readonly live = new Int16Array(CAPACITY);
  count = 0;
  private readonly free = Int16Array.from({ length: CAPACITY }, (_, i) => CAPACITY - 1 - i);
  private freeCount = CAPACITY;

  /** Spawns every pellet of a shot and returns how many. They are the last n entries of `live`. */
  shoot(owner: number, weapon: number, seed: number, x: number, y: number, z: number, yaw: number, pitch: number, spread: number): number {
    const w = WEAPONS[weapon];
    let n = 0;
    for (; n < w.pellets && this.freeCount > 0; n++) {
      const i = this.free[--this.freeCount];
      pelletDir(seed, n, yaw, pitch, spread, dir);
      this.x[i] = x; this.y[i] = y; this.z[i] = z;
      this.vx[i] = dir.x * w.speed; this.vy[i] = dir.y * w.speed; this.vz[i] = dir.z * w.speed;
      this.life[i] = GUN.bulletLife;
      this.owner[i] = owner;
      this.weapon[i] = weapon;
      this.live[this.count++] = i;
    }
    return n;
  }

  /** Remove the k-th live bullet (order is not kept, so iterate backwards). */
  remove(k: number): void {
    this.free[this.freeCount++] = this.live[k];
    this.live[k] = this.live[--this.count];
  }

  clear(): void {
    while (this.count) this.remove(this.count - 1);
  }

  /**
   * One tick of flight for the k-th live bullet. `target` may shorten the step by returning a fraction
   * (or 1 for no hit); `wall` is told about level hits. Returns false when the bullet is spent.
   */
  advance(
    k: number, col: Collider,
    target: (i: number, dx: number, dy: number, dz: number, maxT: number) => boolean,
    wall: ((i: number, x: number, y: number, z: number, nx: number, ny: number, nz: number, brush: number) => void) | null,
  ): boolean {
    const i = this.live[k];
    const dx = this.vx[i] * DT, dy = this.vy[i] * DT, dz = this.vz[i] * DT;
    col.sweep(this.x[i], this.y[i], this.z[i], dx, dy, dz, 0, 0, tr);
    const t = tr.t, brush = tr.brush, nx = tr.nx, ny = tr.ny, nz = tr.nz;
    if (target(i, dx, dy, dz, t)) return false;
    this.x[i] += dx * t; this.y[i] += dy * t; this.z[i] += dz * t;
    if (brush >= 0) {
      wall?.(i, this.x[i], this.y[i], this.z[i], nx, ny, nz, brush);
      return false;
    }
    this.vy[i] += GUN.bulletGravity * DT;
    this.life[i] -= DT;
    return this.life[i] > 0;
  }
}
