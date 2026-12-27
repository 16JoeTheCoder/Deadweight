// AI drivers and seated gunners: acts strictly through Cmd, zero allocations per tick.
import { seatBlocked } from './socket.ts';
import { Btn, Move, allied, placeOf, type Cmd } from './contracts.ts';
import { MOVER, newTrace } from './collide.ts';
import { gearFor } from './driving.ts';
import type { Vehicle } from './fleet.ts';
import { CHUNK } from './frame.ts';
import type { Highway } from './gen/highway.ts';
import { GROUND } from './land.ts';
import { clamp, wrapAngle } from './math.ts';
import { ammoOf } from './player.ts';
import { eyeX, eyeZ } from './poses.ts';
import { TRUCK_SCALE, Gear, PLACES, Seat, T, axesOf, fires, newAxes, onTruck, rpmOf, speedOf } from './truck.ts';
import { DT } from './tuning.ts';
import type { Player, World } from './world.ts';

export type PilotRole = 'road' | 'convoy' | 'chase' | 'flank' | 'ram' | 'block' | 'stop';
export type DriveRole = PilotRole;

const AX = newAxes();
const SPOT = { x: 0, y: 0, z: 0 };
const TR = newTrace();

/** Sweep a single forward/rear obstacle feeler ray, ignoring terrain and driven vehicles; one left empty is as good as a rock. Returns fraction 0..1 (1 = clear). */
function feelStatic(w: World, skipId: number, px: number, py: number, pz: number, dx: number, dy: number, dz: number, r: number, hh: number): number {
  const prev = w.col.skip;
  w.col.skip = skipId;
  w.col.sweep(px, py, pz, dx, dy, dz, r, hh, TR);
  w.col.skip = prev;
  if (TR.brush < 0 || TR.brush === GROUND) return 1;
  if (TR.brush >= MOVER) { const o = w.fleet.list[(TR.brush - MOVER) >> 8]; if (!o || w.fleet.driver(o)) return 1; }
  if (TR.ny > 0.85) return 1;
  return TR.stuck ? 0.05 : TR.t;
}

/** A crew shoves a truck that has not left a circle of PIN metres in SHOVE_AFTER seconds; each way is (along the road, towards its middle). */
const PIN = 4, SHOVE_AFTER = 20, SHOVE = 1.2, SHOVES = [[0, 1], [1, 1], [-1, 1], [1, 0], [-1, 0], [0, -1]] as const;

/** One AI driver's stateful controller: steers along a road, follows a convoy, or pursues a target truck. */
export class Pilot {
  role: DriveRole = 'road';
  /** Desired cruise speed (m/s) and lateral lane offset from road centre (m). */
  speed = 22;
  lane = 0;
  /** Vehicle id to follow (convoy) or pursue (chase/flank/ram/block), -1 for none. */
  target = -1;
  /** Side (+1 or -1) when flanking a target vehicle. */
  side = 1;
  /** Optional road spline; if null, steers straight towards target or +Z. */
  road: Highway | null = null;
  private stuck = 0;
  /** Tries in a row that did not free it: each backs further. */
  private tries = 0;
  private back = 0;
  private backSpent = 0;
  private backSteer = 0;
  /** Smooth lateral obstacle-avoidance shift (m, positive = truck right). */
  private avoid = 0;
  private avoidHold = 0;
  /** Seconds it has wanted to go and not left a small circle round (pinX, pinZ), in the road's own frame. */
  private pinned = 0;
  private pinX = 0;
  private pinZ = 0;
  private wantGear: number = Gear.FIRST;

  reset(): void { this.stuck = this.tries = 0; this.back = this.backSpent = 0; this.avoid = this.avoidHold = this.pinned = 0; this.wantGear = Gear.FIRST; }

  /** Fill driver command `c` for player `p` driving `v`. */
  step(p: Player, v: Vehicle, w: World, c: Cmd): void {
    const s = v.s, a = axesOf(s, AX), vx = s[T.VX], vz = s[T.VZ];
    const fwd = speedOf(s), sp = Math.hypot(vx, vz);
    const have = Math.atan2(a[6], a[8]);
    c.yaw = have; c.pitch = 0; c.buttons = 0; c.op = 0; c.opArg = 0;

    // Wrecked or stopped: brake and hold handbrake.
    if (s[T.DEAD] > 0 || this.role === 'stop') {
      c.mx = 0; c.mz = -1; c.drive = 16 | 8 | Gear.N;
      return;
    }

    const ox = w.originX * CHUNK, oz = w.originZ * CHUNK;
    const wz = s[T.Z] + oz;
    const xOff = this.road ? s[T.X] + ox - this.road.x(wz) : 0;

    // Stalled: keep steering towards the road while coasting and cranking so the truck never wanders off into boulders.
    if (s[T.STALL] > 0) {
      if (this.road) {
        const gz = wz + clamp(10 + sp * 0.5, 10, 22);
        const ax = this.road.x(gz) + this.lane - ox, az = gz - oz;
        c.mx = clamp(wrapAngle(Math.atan2(ax - s[T.X], az - s[T.Z]) - have) * 2.4, -1, 1);
      } else {
        c.mx = 0;
      }
      c.mz = 1; c.drive = 16 | Gear.N;
      this.wantGear = Gear.FIRST; this.stuck = 0;
      return;
    }

    let aimX = s[T.X] + a[6] * 25, aimZ = s[T.Z] + a[8] * 25;
    let wantSpeed = this.speed, stopHere = false, eager = this.role === 'chase' || this.role === 'ram' || this.role === 'flank';
    const other = this.target >= 0 ? w.fleet.list[this.target] : undefined;

    if (this.role === 'convoy' && other?.live) {
      const dz = other.s[T.Z] - s[T.Z], dx = other.s[T.X] - s[T.X], dist = Math.hypot(dx, dz);
      const otherSp = Math.max(0, speedOf(other.s));
      const farOff = this.road && Math.abs(xOff) > 14;
      const look = farOff ? clamp(10 + sp * 0.35, 10, 18) : clamp(12 + sp * 0.75, 12, 34);
      if (this.road) {
        const gz = wz + look;
        aimX = this.road.x(gz) + (farOff ? 0 : this.lane) - ox; aimZ = gz - oz;
      } else { aimX = other.s[T.X]; aimZ = other.s[T.Z]; }
      if (dist < 16 || (dz < 14 && otherSp < 2)) { stopHere = true; wantSpeed = 0; }
      else if (dist < 26) wantSpeed = Math.min(this.speed, otherSp * (0.7 + (dist - 16) * 0.04));
      else wantSpeed = Math.min(34, Math.max(this.speed, otherSp + 6));
      if (farOff) wantSpeed = Math.min(wantSpeed, 14);
    } else if ((this.role === 'chase' || this.role === 'flank' || this.role === 'ram' || this.role === 'block') && other?.live) {
      const tx = other.s[T.X], tz = other.s[T.Z], tvx = other.s[T.VX], tvz = other.s[T.VZ];
      const dist = Math.hypot(tx - s[T.X], tz - s[T.Z]), osp = Math.hypot(tvx, tvz);
      const lead = clamp(dist / Math.max(12, sp + 8), 0.15, 1.4);
      if (this.role === 'ram') {
        aimX = tx + tvx * lead * 0.7; aimZ = tz + tvz * lead * 0.7;
        wantSpeed = Math.max(this.speed, osp + 8);
      } else if (this.role === 'flank') {
        const oa = other.axes, off = this.side * 5.2;
        aimX = tx + oa[0] * off + tvx * lead * 0.6; aimZ = tz + oa[2] * off + tvz * lead * 0.6;
        const ahead = (s[T.Z] - tz) * oa[8] + (s[T.X] - tx) * oa[6];
        wantSpeed = ahead > 4 ? Math.max(4, osp - 4) : ahead < -6 ? Math.min(35, osp + 8) : Math.max(10, osp + 1.5);
      } else if (this.role === 'block') {
        const aheadZ = tz + 48;
        aimX = this.road ? this.road.x(aheadZ + oz) - ox : tx;
        aimZ = aheadZ;
        if (Math.hypot(aimX - s[T.X], aimZ - s[T.Z]) < 9) { stopHere = true; wantSpeed = 0; }
        else wantSpeed = Math.max(this.speed, osp + 10);
      } else {
        // Chase: follow the road until close, then intercept directly.
        if (this.road && dist > 38) {
          const dir = tz >= s[T.Z] ? 1 : -1, look = clamp(14 + sp * 0.7, 14, 34) * dir;
          aimX = this.road.x(wz + look) + this.lane - ox; aimZ = wz + look - oz;
        } else {
          aimX = tx + tvx * lead * 0.5; aimZ = tz + tvz * lead * 0.5;
        }
        wantSpeed = dist < 14 ? Math.max(6, osp) : Math.min(35, Math.max(this.speed, osp + 7));
      }
    } else if (this.road) {
      const farOff = Math.abs(xOff) > 14;
      const look = farOff ? clamp(10 + sp * 0.35, 10, 18) : clamp(12 + sp * 0.75, 12, 36);
      const gz = wz + look;
      aimX = this.road.x(gz) + (farOff ? 0 : this.lane) - ox; aimZ = gz - oz;
      if (farOff) wantSpeed = Math.min(wantSpeed, 14);
      // Slow for sharp road bends ahead.
      const s1 = this.road.slope(wz + 12), s2 = this.road.slope(wz + 48), bend = Math.abs(s2 - s1);
      if (bend > 0.22) wantSpeed = Math.min(wantSpeed, clamp(28 - bend * 28, 12, wantSpeed));
    }

    // Avoid slamming into nearby friendly vehicles when cruising.
    for (const o of w.fleet.list) {
      if (!o.live || o === v) continue;
      const dx = o.s[T.X] - s[T.X], dz = o.s[T.Z] - s[T.Z], d = Math.hypot(dx, dz);
      if (d > 14 || d < 0.1) continue;
      const ahead = (dx * a[6] + dz * a[8]) / d, side = (dx * a[0] + dz * a[2]) / d;
      if (ahead > 0.7 && Math.abs(side) < 0.45 && this.role !== 'ram') {
        const od = w.fleet.driver(o);
        if (!od || allied(od.team, p.team)) { // One with nobody in it will not move on: round it, slowly.
          wantSpeed = Math.min(wantSpeed, od ? Math.max(0, speedOf(o.s) - 3) : 5); aimX -= a[0] * Math.sign(side || 1) * (od ? 3 : 6); aimZ -= od ? 0 : a[2] * Math.sign(side || 1) * 6; }
      }
    }

    // Forward 3-ray static-obstacle feelers when cruising along a road/convoy.
    let hitC = 1, hitL = 1, hitR = 1;
    const feelerOn = (this.role === 'road' || this.role === 'convoy') && !stopHere && this.back <= 0;
    if (feelerOn) {
      const feel = clamp(14 + sp * 0.45, 14, 24), sideFeel = feel * 0.9;
      const baseX = s[T.X] + a[6] * 1.2, baseY = s[T.Y] + 0.35, baseZ = s[T.Z] + a[8] * 1.2;
      hitC = feelStatic(w, v.id, baseX, baseY, baseZ, a[6] * feel, a[7] * feel, a[8] * feel, 0.55, 0.25);
      hitL = feelStatic(w, v.id, baseX - a[0] * 1.05, baseY, baseZ - a[2] * 1.05, (a[6] - a[0] * 0.16) * sideFeel, a[7] * sideFeel, (a[8] - a[2] * 0.16) * sideFeel, 0.35, 0.25);
      hitR = feelStatic(w, v.id, baseX + a[0] * 1.05, baseY, baseZ + a[2] * 1.05, (a[6] + a[0] * 0.16) * sideFeel, a[7] * sideFeel, (a[8] + a[2] * 0.16) * sideFeel, 0.35, 0.25);
      const minT = Math.min(hitC, hitL, hitR);
      if (minT < 1) {
        let dir = 0;
        if (hitL < hitR - 0.06) dir = 1;
        else if (hitR < hitL - 0.06) dir = -1;
        else if (this.road && Math.abs(xOff) > 1.5) dir = xOff > 0 ? -1 : 1;
        else if (Math.abs(this.avoid) > 0.5) dir = this.avoid > 0 ? 1 : -1;
        else dir = this.lane >= 0 ? -1 : 1;
        const u = clamp(1 - minT, 0.15, 1);
        const targetAvoid = dir * clamp(3.5 + u * 4.8, 3.5, 8.3);
        this.avoid += clamp(targetAvoid - this.avoid, -22 * DT, 22 * DT);
        this.avoidHold = Math.max(this.avoidHold, 0.45);
        wantSpeed = Math.min(wantSpeed, clamp(7 + minT * 14, 7, wantSpeed));
      } else if (this.avoidHold > 0) {
        this.avoidHold = Math.max(0, this.avoidHold - DT);
      } else if (Math.abs(this.avoid) > 0.05) {
        this.avoid *= Math.max(0, 1 - 1.8 * DT);
        if (Math.abs(this.avoid) < 0.08) this.avoid = 0;
      }
      if (this.avoid !== 0) {
        aimX += a[0] * this.avoid;
        aimZ += a[2] * this.avoid;
      }
    }

    // Wedged for good: whoever rides gets out and shoves, at walking pace, one way after another. What is solid stays solid.
    if (this.role === 'road' && this.road && !stopHere && wantSpeed > 2) {
      if (Math.hypot(xOff - this.pinX, wz - this.pinZ) > PIN) { this.pinX = xOff; this.pinZ = wz; this.pinned = 0; }
      else if ((this.pinned += DT) > SHOVE_AFTER && s[T.ENGINE] < 0.94) {
        // Each round of ways lasts longer than the one before, so that they do not undo each other.
        let on = this.pinned - SHOVE_AFTER, round = 0;
        while (on >= SHOVES.length * (3 + 3 * round)) { on -= SHOVES.length * (3 + 3 * round); round++; }
        const way = Math.floor(on / (3 + 3 * round)), slope = this.road.slope(wz), home = xOff > 0 ? -1 : 1;
        const along = SHOVES[way][0], over = SHOVES[way][1] * home, n = SHOVE / Math.hypot(along + 1e-3, over);
        s[T.VX] = (over + along * slope) * n; s[T.VZ] = along * n;
        s[T.WY] = clamp(wrapAngle(Math.atan2(slope, 1) - have), -0.35, 0.35);
        // Hung up on something low: lifted at the start of each second, once plain shoving has failed.
        if (round > 0 && on % 1 < DT && s[T.VY] < 0.5) s[T.VY] = 2.4;
        v.touched = w.tick; this.stuck = this.back = 0; this.wantGear = Gear.FIRST;
        c.mx = c.mz = 0; c.drive = 16 | Gear.N;
        return;
      }
    }

    // Stuck detection: if trying to move forward but barely creeping, reverse out briefly with a rear feeler.
    if (this.back > 0) {
      // The clock runs once the gear is in, and a hurt engine gets longer to move the truck.
      if (s[T.SHIFT] <= 0 && s[T.GEAR] === Gear.R) { this.back -= DT; this.backSpent += DT; }
      const rearHit = feelStatic(w, v.id, s[T.X] - a[6] * 1.5, s[T.Y] + 0.35, s[T.Z] - a[8] * 1.5, -a[6] * 4.5, -a[7] * 4.5, -a[8] * 4.5, 0.55, 0.25);
      const rearBlocked = rearHit < 0.35 || (this.backSpent > 1.35 + 1.5 * s[T.ENGINE] && sp < 0.3);
      if (this.back <= 0 || rearBlocked) {
        this.back = 0;
        this.backSpent = 0;
        // Hold lateral avoidance around the side the nose swung toward so we clear the obstacle cleanly.
        const passDir = this.backSteer >= 0 ? -1 : 1;
        this.avoid = passDir * 6.5;
        this.avoidHold = 2.5;
      } else {
        c.mx = this.backSteer; c.mz = 1; c.drive = 16 | Gear.R;
        this.wantGear = Gear.R;
        return;
      }
    }
    if (!stopHere && wantSpeed > 3 && sp < 0.8) {
      // A gear going in is not being stuck, and a dry or hurt engine takes its time to pull away.
      if (s[T.SHIFT] <= 0) this.stuck += DT;
      if (this.stuck > 1.5 + (s[T.FUEL] > 0 ? 0 : 2) + 1.5 * s[T.ENGINE]) {
        this.stuck = 0;
        this.back = Math.min(4.5, 1.8 + 0.3 * this.tries + 1.5 * s[T.ENGINE]);
        this.backSpent = 0;
        if (this.tries === 0) {
          const err = wrapAngle(Math.atan2(aimX - s[T.X], aimZ - s[T.Z]) - have);
          if (this.road && Math.abs(xOff) > 8) this.backSteer = xOff > 0 ? 0.85 : -0.85;
          else if (hitL > hitR + 0.05) this.backSteer = 0.85;
          else if (hitR > hitL + 0.05) this.backSteer = -0.85;
          else this.backSteer = err >= 0 ? -0.85 : 0.85;
        } else {
          this.backSteer = this.backSteer >= 0 ? -0.85 : 0.85;
        }
        this.tries++;
        c.mx = this.backSteer; c.mz = 1; c.drive = 16 | Gear.R;
        return;
      }
    } else { this.stuck = Math.max(0, this.stuck - DT * 2); if (Math.hypot(s[T.VX], s[T.VZ]) > 7) this.tries = 0; }

    if (stopHere) {
      c.mx = 0; c.mz = fwd > 0.5 ? -1 : 0; c.drive = 16 | (sp < 2.5 ? 8 : 0) | Gear.N;
      this.wantGear = Gear.N;
      return;
    }

    const wantYaw = Math.atan2(aimX - s[T.X], aimZ - s[T.Z]);
    const err = wrapAngle(wantYaw - have);
    c.mx = clamp(err * 2.4, -1, 1);

    // Slow when turning hard so the truck never slides wide off the road.
    const turnCap = Math.abs(err) > 0.5 ? 11 : Math.abs(err) > 0.25 ? 18 : wantSpeed;
    wantSpeed = Math.min(wantSpeed, turnCap);

    // Pedals and manual gearbox via shared gearFor().
    const g = s[T.GEAR];
    if (g < Gear.FIRST || g === Gear.BACK) this.wantGear = Gear.FIRST;
    else if (s[T.SHIFT] <= 0) this.wantGear = gearFor(s, eager);
    const diff = wantSpeed - fwd;
    if (diff > 1.2) c.mz = clamp(diff / 3, 0.35, 1);
    else if (diff < -2.2) c.mz = -clamp((-diff - 1.5) / 8, 0.2, 1);
    else c.mz = diff > 0 ? 0.15 : 0;
    // Don't lug in high gear at near-zero speed.
    if (fwd < 1.5 && rpmOf(s) < 1100) this.wantGear = Gear.FIRST;
    c.drive = 16 | this.wantGear;
  }
}

/** Seated AI gunner/passenger combat: picks best visible foe in seat arc, leads truck + target velocity, fires bursts. */
export function rideShoot(
  p: Player, v: Vehicle, w: World, c: Cmd,
  state: { yaw: number; pitch: number; burst: number; rest: number },
  skill: number, targetId: number, known: { x: number; y: number; z: number; vx: number; vz: number; visible: boolean; since: number }[],
): void {
  const s = p.s, seat = placeOf(s.seat), gun = p.guns[s.weapon], ammo = ammoOf(s);
  const a = v.axes, truckYaw = Math.atan2(a[6], a[8]), ex = eyeX(s), ey = s.y + s.eye, ez = eyeZ(s);
  c.mx = 0; c.mz = 0; c.buttons = 0; c.drive = 0;

  // Pick target: prefer Mind's current target if in arc, else nearest visible enemy in arc.
  let best: Player | null = null, bestScore = -1e9;
  const check = (o: Player): void => {
    if (!o.s.alive || allied(o.team, p.team)) return;
    const k = known[o.id];
    if (!k?.visible) return;
    const dx = o.s.x - ex, dz = o.s.z - ez, far = Math.hypot(dx, dz) || 1;
    if (far > 120) return;
    const wy = Math.atan2(dx, dz), wp = -Math.atan2(o.s.y + o.s.height * 0.65 - ey, far);
    if (!fires(seat, wrapAngle(wy - truckYaw), wp)) return;
    const score = (o.id === targetId ? 35 : 0) - far + (o.s.move === Move.SEAT ? 15 : 0);
    if (score > bestScore) { bestScore = score; best = o; }
  };
  for (const o of w.players) check(o);

  const restYaw = wrapAngle(truckYaw + (PLACES[seat]?.arc ?? 0));
  let wantYaw = restYaw, wantPitch = 0, firing = false;
  if (best) {
    const o = best as Player, k = known[o.id];
    let tx = o.s.x, ty = o.s.y + o.s.height * 0.65, tz = o.s.z;
    // Enemy gunners also target tyres of a player truck about a third of the time!
    if (p.team !== 0 && o.s.move === Move.SEAT && ((w.tick >> 6) + p.id) % 3 === 0) {
      const ov = w.fleet.of(o);
      if (ov) { onTruck(ov.s, ov.axes, (p.id & 1 ? 1 : -1) * 0.9, -0.4, (p.id & 2 ? 1.7 : -1.8), SPOT); tx = SPOT.x; ty = SPOT.y; tz = SPOT.z; }
    }
    const far = Math.hypot(tx - ex, tz - ez) || 1, fly = far / Math.max(40, gun.speed);
    const dx = tx - ex + (o.s.vx - s.vx) * fly, dz = tz - ez + (o.s.vz - s.vz) * fly;
    const spread = (0.045 / Math.max(0.4, skill)) * (1 + Math.hypot(s.vx, s.vz) * 0.025);
    const t = w.tick * DT + p.id * 5.1;
    wantYaw = Math.atan2(dx, dz) + spread * Math.sin(t * 2.3);
    wantPitch = -Math.atan2(ty - ey, far) + spread * 0.5 * Math.cos(t * 3.1);
    const err = Math.abs(wrapAngle(wantYaw - state.yaw)) + Math.abs(wantPitch - state.pitch);
    const inArc = fires(seat, wrapAngle(state.yaw - truckYaw), state.pitch);
    if (inArc && err < 0.14 && k.since > 4 && ammo > 0 && s.reloadT === 0 && !s.jam) firing = true;
  }

  const turn = (seat === Seat.GUNNER ? 4.2 : 7.5) * DT;
  state.yaw = wrapAngle(state.yaw + clamp(wrapAngle(wantYaw - state.yaw) * 0.4, -turn, turn));
  state.pitch = clamp(state.pitch + clamp((wantPitch - state.pitch) * 0.4, -turn, turn), -1.0, 0.65);
  c.yaw = state.yaw; c.pitch = state.pitch;

  if (state.rest > 0) state.rest--;
  else if (state.burst <= 0 && firing) state.burst = seat === Seat.GUNNER ? 12 : 6;
  if (state.burst > 0 && state.rest <= 0) {
    if (!firing) { state.burst = 0; state.rest = 8; }
    else { c.buttons |= Btn.FIRE; if (s.fireCd <= DT) state.burst--; if (state.burst <= 0) state.rest = seat === Seat.GUNNER ? 10 : 18; }
  }
  if (s.jam ? w.tick % 20 === 0 : s.reloadT === 0 && ammo === 0 && w.tick % 20 === 0) c.buttons |= Btn.RELOAD;
}

/** Walk an on-foot allied bot towards a free seat door on `v` and tap USE to board. Returns true while boarding. */
export function boardTruck(p: Player, v: Vehicle, w: World, c: Cmd): boolean {
  const s = p.s;
  if (s.move === Move.SEAT || !v.live || v.s[T.DEAD] || v.fire > 0) return false;
  if (Math.hypot(v.s[T.VX], v.s[T.VZ]) > 4.2) return false;
  let seat = -1, best = Infinity, gx = 0, gz = 0;
  for (let k = 0; k < PLACES.length; k++) {
    if (v.seats[k] >= 0 || seatBlocked(v.kit, k)) continue;
    onTruck(v.s, v.axes, PLACES[k].doorX, 0, PLACES[k].doorZ, SPOT);
    const d = Math.hypot(SPOT.x - s.x, SPOT.z - s.z);
    if (d < best) { best = d; seat = k; gx = SPOT.x; gz = SPOT.z; }
  }
  if (seat < 0) return false;
  c.yaw = Math.atan2(gx - s.x, gz - s.z); c.pitch = 0;
  // A door on the far side: round the nose or the tail, whichever is nearer, not into the flank.
  const dx = s.x - v.s[T.X], dz = s.z - v.s[T.Z], a = v.axes, lx = dx * a[0] + dz * a[2], lz = dx * a[6] + dz * a[8], door = PLACES[seat].doorX;
  if (best >= 1.8 && lx * door < 0 && Math.abs(lx) > 0.5) {
    const end = 3.3 * TRUCK_SCALE, side = 1.5 * TRUCK_SCALE, z = lz + PLACES[seat].doorZ > 0 ? end : -end, past = Math.abs(lz) > end - 0.5;
    onTruck(v.s, a, past ? Math.sign(door) * side : Math.sign(lx) * side, 0, past ? Math.sign(lz) * end : z, SPOT);
    c.yaw = Math.atan2(SPOT.x - s.x, SPOT.z - s.z); c.mx = 0; c.mz = 1; c.buttons = 0;
    return true;
  }
  if (best < 1.8) { c.mx = 0; c.mz = 0; c.buttons = w.tick % 8 === 0 ? Btn.USE : 0; return true; }
  c.mx = 0; c.mz = 1; c.buttons = best > 4 ? Btn.SPRINT : 0;
  return true;
}
