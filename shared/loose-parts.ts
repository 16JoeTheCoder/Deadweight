// Slice 17: truck body bits that fall off (Fault.LOOSE_PART) as physical tumbling loose parts and bolt back on with X (no Spare parts needed).
// Pure deterministic TS, 60 Hz, zero per-tick allocations.
import { standing } from './arsenal.ts';
import { newTrace, type Collider } from './collide.ts';
import { Ev, LimbBit, Use, useOf, placeOf } from './contracts.ts';
import type { Vehicle } from './fleet.ts';
import { wrapAngle } from './math.ts';
import { PART_BITS, PartBit, Seat, T, TRUCK_SCALE, onTruck, speedOf } from './truck.ts';
import { DT, MOVE } from './tuning.ts';
import { Mount, Up, upAt } from './upgrades.ts';
import { BOLT_PART, Rig } from './workshop.ts';
import type { Player, World } from './world.ts';

export const LOOSE_PARTS = 8;
/** Interact offers: pick up loose truck part, drop carried part, bolt part back onto a truck missing it. */
export const LOOSE_PICK = useOf(Use.TAKE, 6);
export const LOOSE_DROP = useOf(Use.TAKE, 7);
export const LOOSE_BOLT = useOf(Use.MEND, BOLT_PART);
/** `p.using` flag while the key that triggered a loose-part action is still down. */
const LOOSE_GRIP = 1 << 23;
const PICK_REACH = 2.4;
const BOLT_REACH = 4.2 * TRUCK_SCALE;

export interface LoosePart {
  id: number;
  live: boolean;
  partBit: number;
  truckId: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  yaw: number;
  /** Carrier player id, or -1 when lying/tumbling free. */
  by: number;
  resting: boolean;
  changed: number;
}

/** Local detach offset (x, y, z) and lateral kick sign on the truck for each `PartBit`. */
const OFFSET: Record<number, readonly [number, number, number, number]> = {
  [PartBit.BUMPER]: [0, -0.1, 2.55, 0],
  [PartBit.MIRROR_L]: [-1.05, 0.55, 0.45, -1],
  [PartBit.MIRROR_R]: [1.05, 0.55, 0.45, 1],
  [PartBit.DOOR_L]: [-1.02, 0.15, -0.05, -1],
  [PartBit.DOOR_R]: [1.02, 0.15, -0.05, 1],
  [PartBit.EXHAUST]: [-0.68, -0.35, -2.35, -1],
  [PartBit.HUBCAP]: [0.95, -0.3, 1.45, 1],
  [PartBit.TAILGATE]: [0, 0.05, -2.72, 0],
};

/** Bitmask of `PartBit`s currently attached to `v` that are allowed to fall off. */
export function eligiblePartBits(v: Vehicle): number {
  let mask = 0xff & ~(v.s[T.LOST] & 0xff);
  // A bumper with the plough or harpoon fitted never falls off.
  const front = upAt(v.kit, Mount.BUMPER);
  if (front === Up.PLOUGH || front === Up.HARPOON) mask &= ~PartBit.BUMPER;
  // A tailgate with anything mounted on Mount.TAIL never falls off (tow ring always stays).
  if (v.kit[Mount.TAIL] !== 0) mask &= ~PartBit.TAILGATE;
  return mask;
}

const TR = newTrace();
const SPOT = { x: 0, y: 0, z: 0 };

export class LooseParts {
  readonly list: LoosePart[] = Array.from({ length: LOOSE_PARTS }, (_, id) => ({
    id, live: false, partBit: 0, truckId: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, by: -1, resting: true, changed: 0,
  }));
  /** Last tick any slot changed (for compact net sync). */
  lastChange = -9999;
  private runnerId = -1;
  private runnerPart = -1;
  private readonly w: World;

  constructor(w: World) { this.w = w; }

  shift(dx: number, dz: number): void {
    for (let i = 0; i < LOOSE_PARTS; i++) {
      const q = this.list[i];
      q.x += dx; q.z += dz;
    }
  }

  reset(): void {
    for (let i = 0; i < LOOSE_PARTS; i++) {
      const q = this.list[i];
      q.live = false; q.by = -1; q.resting = true; q.changed = this.w.tick;
    }
    this.runnerId = -1;
    this.runnerPart = -1;
    this.lastChange = this.w.tick;
  }

  private groundY(x: number, y: number, z: number): number {
    const land = this.w.col as Collider & { height?: (x: number, z: number) => number };
    if (typeof land.height === 'function') {
      const h = land.height(x, z);
      if (h > -1e6) return h;
    }
    return this.w.floor(x, y + 1.0, z);
  }

  /** Shed one eligible part from `v` as a tumbling physical loose part. `rngVal` in [0, 1). */
  shed(v: Vehicle, rngVal: number, forceBit = 0): LoosePart | null {
    const avail = eligiblePartBits(v);
    if (!avail) return null;
    let bit = 0;
    if (forceBit && (avail & forceBit)) {
      bit = forceBit;
    } else {
      let count = 0;
      for (let i = 0; i < PART_BITS.length; i++) if (avail & PART_BITS[i]) count++;
      if (!count) return null;
      let pick = Math.floor(Math.max(0, Math.min(0.999999, rngVal)) * count);
      for (let i = 0; i < PART_BITS.length; i++) {
        if (avail & PART_BITS[i]) {
          if (pick-- === 0) { bit = PART_BITS[i]; break; }
        }
      }
    }
    if (!bit) return null;

    // Mark lost on truck state.
    const { w } = this;
    v.s[T.LOST] = (v.s[T.LOST] | bit) & 0xff;
    v.changed = v.touched = w.tick;

    // Pick a free slot, or recycle the oldest uncarried slot.
    let q: LoosePart | null = null;
    for (let i = 0; i < LOOSE_PARTS; i++) if (!this.list[i].live) { q = this.list[i]; break; }
    if (!q) {
      for (let i = 0; i < LOOSE_PARTS; i++) {
        const cand = this.list[i];
        if (cand.by < 0 && (!q || cand.changed < q.changed)) q = cand;
      }
      q ??= this.list[0];
    }

    const off = OFFSET[bit] ?? OFFSET[PartBit.BUMPER];
    const a = v.axes, K = TRUCK_SCALE;
    onTruck(v.s, a, off[0] * K, off[1] * K, off[2] * K, SPOT);
    const kickSide = off[3] !== 0 ? off[3] : (rngVal < 0.5 ? -1 : 1);
    const backKick = bit === PartBit.BUMPER ? 2.5 : bit === PartBit.TAILGATE || bit === PartBit.EXHAUST ? -3.2 : -1.0;

    q.live = true;
    q.partBit = bit;
    q.truckId = v.id;
    q.x = SPOT.x; q.y = Math.max(SPOT.y, this.groundY(SPOT.x, SPOT.y, SPOT.z) + 0.16); q.z = SPOT.z;
    q.vx = v.s[T.VX] * 0.65 + a[0] * kickSide * 2.8 + a[6] * backKick;
    q.vy = Math.max(1.8, v.s[T.VY] * 0.5 + 2.4);
    q.vz = v.s[T.VZ] * 0.65 + a[2] * kickSide * 2.8 + a[8] * backKick;
    q.yaw = Math.atan2(a[6], a[8]);
    q.by = -1;
    q.resting = false;
    q.changed = this.lastChange = w.tick;

    w.event(Ev.RIG, 255, v.id, Rig.SHED, bit, q.x, q.y, q.z, q.yaw, 0);
    w.noise(q.x, q.y, q.z, 26, -1);
    return q;
  }

  held(p: Player): LoosePart | null {
    for (let i = 0; i < LOOSE_PARTS; i++) {
      const q = this.list[i];
      if (q.live && q.by === p.id) return q;
    }
    return null;
  }

  near(p: Player): LoosePart | null {
    let best: LoosePart | null = null, bd = PICK_REACH;
    for (let i = 0; i < LOOSE_PARTS; i++) {
      const q = this.list[i];
      if (!q.live || q.by >= 0 || Math.abs(q.y - p.s.y) > 2.0) continue;
      const d = Math.hypot(q.x - p.s.x, q.z - p.s.z);
      if (d < bd) { bd = d; best = q; }
    }
    return best;
  }

  truckFor(p: Player, q: LoosePart): Vehicle | null {
    let best: Vehicle | null = null, bd = BOLT_REACH;
    for (const v of this.w.fleet.list) {
      if (!v.live || v.s[T.DEAD]) continue;
      if ((v.s[T.LOST] & q.partBit) === 0) continue;
      if (Math.hypot(v.s[T.VX], v.s[T.VZ]) > 4.5) continue;
      const d = Math.hypot(v.s[T.X] - p.s.x, v.s[T.Z] - p.s.z);
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }

  take(p: Player): boolean {
    const q = this.near(p);
    if (!q || !standing(p) || p.s.seat || p.s.haul || this.held(p) || this.w.workshop?.held(p)) return false;
    q.by = p.id;
    q.resting = false;
    q.vx = q.vy = q.vz = 0;
    q.changed = this.lastChange = this.w.tick;
    return true;
  }

  letGo(p: Player): void {
    const q = this.held(p);
    if (!q) return;
    q.by = -1;
    q.x = p.s.x + Math.sin(p.s.yaw) * 0.75;
    q.z = p.s.z + Math.cos(p.s.yaw) * 0.75;
    q.y = this.groundY(q.x, p.s.y, q.z) + 0.14;
    q.vx = q.vy = q.vz = 0;
    q.resting = true;
    q.changed = this.lastChange = this.w.tick;
  }

  bolt(p: Player, v: Vehicle, q: LoosePart): boolean {
    if (!q.live || !v.live || v.s[T.DEAD]) return false;
    if ((v.s[T.LOST] & q.partBit) === 0) return false;
    const bit = q.partBit;
    v.s[T.LOST] = (v.s[T.LOST] & ~bit) & 0xff;
    v.changed = v.touched = this.w.tick;
    q.live = false;
    q.by = -1;
    q.resting = true;
    q.changed = this.lastChange = this.w.tick;
    this.w.event(Ev.RIG, p.id, v.id, Rig.BOLT, bit, v.s[T.X], v.s[T.Y] + 0.6, v.s[T.Z], 0, 0);
    this.w.noise(v.s[T.X], v.s[T.Y], v.s[T.Z], 18, p.id);
    return true;
  }

  /** True if this player is currently holding a loose part or finishing a loose-part interact press. */
  active(p: Player): boolean { return p.using === LOOSE_GRIP || !!this.held(p); }

  private walkBotTo(p: Player, tx: number, tz: number): void {
    if (this.w.batteries) { this.w.batteries.walkTo(p, tx, tz); return; }
    const dx = tx - p.s.x, dz = tz - p.s.z;
    p.cmd.yaw = Math.atan2(dx, dz);
    p.cmd.pitch = 0;
    p.cmd.mz = Math.hypot(dx, dz) > 0.6 ? 1 : 0;
  }

  /** Bot job: when a truck is stopped and a fallen body part lies within 25 m, one free crew bot fetches and bolts it back on. */
  assist(p: Player, v: Vehicle | null, bots: readonly { p: Player }[]): boolean {
    const { w } = this;
    const carried = this.held(p);
    if (carried) {
      let target: Vehicle | null = v && v.live && !v.s[T.DEAD] && (v.s[T.LOST] & carried.partBit) ? v : null;
      if (!target) target = this.truckFor(p, carried);
      if (!target || speedOf(target.s) > 4.5) {
        this.letGo(p);
        if (this.runnerId === p.id) { this.runnerId = -1; this.runnerPart = -1; }
        return false;
      }
      if (Math.hypot(target.s[T.X] - p.s.x, target.s[T.Z] - p.s.z) < 3.6 * TRUCK_SCALE) {
        this.bolt(p, target, carried);
        if (this.runnerId === p.id) { this.runnerId = -1; this.runnerPart = -1; }
        return true;
      }
      this.walkBotTo(p, target.s[T.X], target.s[T.Z]);
      return true;
    }

    if (!v || !v.live || v.s[T.DEAD] || (v.s[T.LOST] & 0xff) === 0 || speedOf(v.s) > 1.5) {
      if (this.runnerId === p.id) { this.runnerId = -1; this.runnerPart = -1; }
      return false;
    }

    // Find a resting uncarried loose part belonging to this truck within 25 m.
    let q: LoosePart | null = this.runnerPart >= 0 ? this.list[this.runnerPart] : null;
    if (!q || !q.live || q.by >= 0 || !q.resting || (v.s[T.LOST] & q.partBit) === 0 || Math.hypot(q.x - v.s[T.X], q.z - v.s[T.Z]) > 25) {
      q = null;
      let bd = 25;
      for (let i = 0; i < LOOSE_PARTS; i++) {
        const c = this.list[i];
        if (!c.live || c.by >= 0 || !c.resting || (v.s[T.LOST] & c.partBit) === 0) continue;
        const d = Math.hypot(c.x - v.s[T.X], c.z - v.s[T.Z]);
        if (d < bd) { bd = d; q = c; }
      }
      this.runnerPart = q ? q.id : -1;
    }
    if (!q) { this.runnerId = -1; return false; }

    // Keep or choose a single non-driver bot to fetch `q`.
    const validRunner = (b: Player): boolean =>
      b.s.alive === 1 && b.s.pinned <= 0 && !b.s.haul && (b.s.mask & LimbBit.ARM_R) !== 0
      && (!b.s.seat || placeOf(b.s.seat) !== Seat.DRIVER)
      && !w.batteries?.busy(b) && !w.workshop?.held(b)
      && Math.hypot(b.s.x - v.s[T.X], b.s.z - v.s[T.Z]) < 30;

    let runnerOk = false;
    if (this.runnerId >= 0) {
      for (let i = 0; i < bots.length; i++) {
        if (bots[i].p.id === this.runnerId && validRunner(bots[i].p)) { runnerOk = true; break; }
      }
    }
    if (!runnerOk) {
      this.runnerId = -1;
      let bestScore = 1e9;
      for (let i = 0; i < bots.length; i++) {
        const bp = bots[i].p;
        if (!validRunner(bp)) continue;
        const score = bp.id + (bp.s.seat ? 10 : 0);
        if (score < bestScore) { bestScore = score; this.runnerId = bp.id; }
      }
    }
    if (p.id !== this.runnerId) return false;

    if (p.s.seat) {
      const o = w.fleet.of(p);
      if (o && speedOf(o.s) < 1.5) w.fleet.leave(p);
      return true;
    }
    if (Math.hypot(q.x - p.s.x, q.z - p.s.z) < PICK_REACH && Math.abs(q.y - p.s.y) <= 2.0) {
      this.take(p);
      return true;
    }
    this.walkBotTo(p, q.x, q.z);
    return true;
  }

  /** Interact key handler: bolt carried loose part onto matching truck, pick up nearby loose part, or drop carried part. */
  use(p: Player, held: boolean): boolean {
    const { s } = p;
    if (p.using === LOOSE_GRIP) {
      if (!held) p.using = 0;
      s.offer = 0; s.useT = 0;
      return true;
    }
    if (p.using !== 0 || s.seat || !s.alive || !standing(p)) return false;
    const carried = this.held(p);
    let what = 0;
    let targetTruck: Vehicle | null = null;
    if (carried) {
      targetTruck = this.truckFor(p, carried);
      what = targetTruck ? LOOSE_BOLT : LOOSE_DROP;
    } else if (!s.haul && !this.w.workshop?.held(p) && this.near(p)) {
      what = LOOSE_PICK;
    }
    if (!what) return false;
    if (!held) {
      if (!p.brain) s.offer = what;
      s.useT = 0;
      return true;
    }
    p.using = LOOSE_GRIP;
    s.offer = 0; s.useT = 0;
    if (what === LOOSE_PICK) this.take(p);
    else if (what === LOOSE_BOLT && carried && targetTruck) this.bolt(p, targetTruck, carried);
    else this.letGo(p);
    return true;
  }

  /** Step tumbling physics, carrier tracking, and missing-tailgate bed slide-out (zero allocations). */
  tick(): void {
    const { w } = this;
    for (let i = 0; i < LOOSE_PARTS; i++) {
      const q = this.list[i];
      if (!q.live) continue;

      if (q.by >= 0) {
        const p = w.byId(q.by);
        if (!p || !p.s.alive || p.s.seat || !standing(p) || p.s.pinned > 0) {
          q.by = -1;
          q.y = this.groundY(q.x, q.y, q.z) + 0.14;
          q.vx = q.vy = q.vz = 0;
          q.resting = true;
          q.changed = this.lastChange = w.tick;
          continue;
        }
        q.x = p.s.x + Math.sin(p.s.yaw) * 0.72;
        q.z = p.s.z + Math.cos(p.s.yaw) * 0.72;
        q.y = p.s.y + 0.85;
        q.yaw = p.s.yaw;
        q.changed = this.lastChange = w.tick;
        continue;
      }

      // Missing tailgate: uncarried loose parts sitting in a truck bed slide out under acceleration.
      for (let ti = 0; ti < w.fleet.list.length; ti++) {
        const v = w.fleet.list[ti];
        if (!v.live || v.s[T.DEAD] || (v.s[T.LOST] & PartBit.TAILGATE) === 0) continue;
        if (v.s[T.GAS] <= 0.55 || speedOf(v.s) <= 3.5) continue;
        const a = v.axes, K = TRUCK_SCALE;
        const dx = q.x - v.s[T.X], dz = q.z - v.s[T.Z];
        const lx = dx * a[0] + dz * a[2], lz = dx * a[6] + dz * a[8];
        if (Math.abs(lx) < 1.15 * K && lz > -2.85 * K && lz < -0.75 * K) {
          q.resting = false;
          q.vx -= a[6] * 5.5 * DT;
          q.vz -= a[8] * 5.5 * DT;
        }
      }

      if (q.resting) continue;

      q.vy += MOVE.gravity * DT;
      const horiz = Math.hypot(q.vx, q.vz);
      // Off a moving truck it goes through whoever runs behind.
      if (horiz > 5 && w.horde) { const n = w.horde.bowl(q.x, q.y, q.z, q.vx, q.vz); if (n) { q.vx *= 0.85 ** n; q.vz *= 0.85 ** n; w.event(Ev.RIG, 255, q.truckId, Rig.BOWLED, n, q.x, q.y + 0.4, q.z, 0, 0); } }
      q.yaw = wrapAngle(q.yaw + 4.5 * DT * Math.min(1, horiz * 0.2));

      let dx = q.vx * DT, dy = q.vy * DT, dz = q.vz * DT;
      const prevSkip = w.col.skip;
      w.col.skip = -2;
      for (let b = 0; b < 2; b++) {
        w.col.sweep(q.x, q.y, q.z, dx, dy, dz, 0.16, 0, TR);
        q.x += dx * TR.t; q.y += dy * TR.t; q.z += dz * TR.t;
        if (TR.brush < 0) break;
        const into = q.vx * TR.nx + q.vy * TR.ny + q.vz * TR.nz;
        if (into < 0) {
          q.vx -= TR.nx * into * 1.32;
          q.vy -= TR.ny * into * 1.32;
          q.vz -= TR.nz * into * 1.32;
        }
        if (TR.ny > 0.6) {
          q.vx *= 0.78;
          q.vz *= 0.78;
          if (Math.hypot(q.vx, q.vy, q.vz) < 0.45) {
            q.vx = q.vy = q.vz = 0;
            q.resting = true;
            break;
          }
        }
        const left = 1 - TR.t;
        dx = q.vx * DT * left; dy = q.vy * DT * left; dz = q.vz * DT * left;
      }
      w.col.skip = prevSkip;

      const gy = this.groundY(q.x, q.y, q.z) + 0.14;
      if (q.y < gy) {
        q.y = gy;
        if (q.vy < 0) q.vy = -q.vy * 0.25;
        q.vx *= 0.78; q.vz *= 0.78;
        if (Math.hypot(q.vx, q.vy, q.vz) < 0.45) { q.vx = q.vy = q.vz = 0; q.resting = true; }
      }
      q.changed = this.lastChange = w.tick;
      if (q.y < w.depth - 8) { q.live = false; q.changed = this.lastChange = w.tick; }
    }
  }
}
