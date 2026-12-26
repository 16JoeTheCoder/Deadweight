// Where the crosshair points, solved from the player's own state so client and server agree.
import { LIMB_COUNT, LimbBit } from './contracts.ts';
import { newTrace, type Collider } from './collide.ts';
import { lerp, segSeg } from './math.ts';
import { CAPS, eyeX, eyeZ, newCapsules, poseCapsules } from './poses.ts';
import type { PlayerState } from './player.ts';
import { AIM, COVER } from './tuning.ts';

/** Another living body as the acting player sees it (the server rewinds, the client interpolates). */
export interface Target {
  id: number; foe: boolean; mass: number;
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  yaw: number; pitch: number; move: number; height: number; mask: number;
  cover: number; peek: number; lean: number; cnx: number; cnz: number; cside: number;
}
/** Reused list: only the first `n` entries count. */
export class Targets {
  readonly list: Target[] = Array.from({ length: 64 }, () => ({ id: 0, foe: false, mass: 90, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, move: 0, height: 1.9, mask: 0, cover: 0, peek: 0, lean: 0, cnx: 0, cnz: 0, cside: 1 }));
  n = 0;
  find(id: number): Target | null {
    for (let i = 0; i < this.n; i++) if (this.list[i].id === id) return this.list[i];
    return null;
  }
}

const caps = newCapsules();
const at = { t: 0 };
/** Limb hit by the last `castBody`. */
export const bodyHit = { bit: 0 };

/** First part of a posed body that a segment enters, as a fraction of it (or `limit`). */
export function castBody(q: Parameters<typeof poseCapsules>[0], px: number, py: number, pz: number, dx: number, dy: number, dz: number, limit: number): number {
  if (segSeg(px, py, pz, dx, dy, dz, q.x, q.y, q.z, q.x, q.y + q.height, q.z, at) > 1.5) return limit;
  poseCapsules(q, caps);
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
  // Hits from in front meet the chest plate, from behind the back plate.
  const facing = dx * Math.sin(q.yaw) + dz * Math.cos(q.yaw) < 0;
  let best = limit;
  for (let k = 0; k < LIMB_COUNT; k++) {
    const bit = 1 << k;
    if (!(q.mask & bit) || (bit === LimbBit.PLATE_CHEST && !facing) || (bit === LimbBit.PLATE_BACK && facing)) continue;
    const i = k * CAPS, r = caps[i + 6];
    const d2 = segSeg(px, py, pz, dx, dy, dz, caps[i], caps[i + 1], caps[i + 2], caps[i + 3], caps[i + 4], caps[i + 5], at);
    if (d2 > r * r) continue;
    const t = Math.max(0, at.t - Math.sqrt(r * r - d2) / len);
    if (t < best) { best = t; bodyHit.bit = bit; }
  }
  return best;
}

/** Which shoulder the camera looks over, and how far out: wider while hidden at an edge, to see round it. */
export const handOf = (s: { csh: number; lean: number; peek: number }): number => s.csh * (1 + (Math.max(0, -s.lean * s.csh) / COVER.tuck) * COVER.swing * (1 - s.peek));
export interface CamPose { x: number; y: number; z: number }
const tr = newTrace();
/** Shoulder camera for an eye position and view direction; `boom` 0 is first person. Pulled in by walls. */
export function shoulder(col: Collider, x: number, y: number, z: number, yaw: number, pitch: number, boom: number, ads: number, out: CamPose, hand = 1, lift = 0): void {
  const cp = Math.cos(pitch), fx = Math.sin(yaw) * cp, fy = -Math.sin(pitch), fz = Math.cos(yaw) * cp;
  const back = lerp(AIM.back, AIM.backAds, ads) * boom, side = lerp(AIM.side, AIM.sideAds, ads) * boom * hand;
  const dx = -fx * back + Math.cos(yaw) * side, dy = -fy * back + (AIM.up + lift) * boom, dz = -fz * back - Math.sin(yaw) * side;
  col.sweep(x, y, z, dx, dy, dz, 0.18, 0, tr);
  out.x = x + dx * tr.t; out.y = y + dy * tr.t; out.z = z + dz * tr.t;
}

/** Result of `solveAim`: the point under the crosshair and the shot direction from the eye to it. */
export interface Aim { x: number; y: number; z: number; yaw: number; pitch: number; who: number; bit: number }
export const newAim = (): Aim => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, who: -1, bit: 0 });
const cam: CamPose = { x: 0, y: 0, z: 0 };

export function solveAim(s: PlayerState, yaw: number, pitch: number, col: Collider, seen: Targets, out: Aim): Aim {
  const cp = Math.cos(pitch), fx = Math.sin(yaw) * cp, fy = -Math.sin(pitch), fz = Math.cos(yaw) * cp;
  const ex = eyeX(s), ey = s.y + s.eye, ez = eyeZ(s);
  let ox = ex, oy = ey, oz = ez;
  if (s.cam > 0) {
    shoulder(col, ex, ey, ez, yaw, pitch, s.cam, s.ads, cam, handOf(s), COVER.lift * s.cup);
    // Start level with the eye, so nothing between the camera and the player is picked.
    const lead = (ex - cam.x) * fx + (ey - cam.y) * fy + (ez - cam.z) * fz + 0.3 * s.cam;
    ox = cam.x + fx * lead; oy = cam.y + fy * lead; oz = cam.z + fz * lead;
  }
  const R = AIM.range;
  col.sweep(ox, oy, oz, fx * R, fy * R, fz * R, 0, 0, tr);
  let t = tr.t;
  out.who = -1; out.bit = 0;
  for (let i = 0; i < seen.n; i++) {
    const u = castBody(seen.list[i], ox, oy, oz, fx * R, fy * R, fz * R, t);
    if (u < t) { t = u; out.who = seen.list[i].id; out.bit = bodyHit.bit; }
  }
  out.x = ox + fx * R * t; out.y = oy + fy * R * t; out.z = oz + fz * R * t;
  if (s.cam > 0) {
    const dx = out.x - ex, dy = out.y - ey, dz = out.z - ez;
    out.yaw = Math.atan2(dx, dz);
    out.pitch = -Math.atan2(dy, Math.hypot(dx, dz));
  } else { out.yaw = yaw; out.pitch = pitch; }
  return out;
}

/** What a round from the eye really meets on its way to `aim`: 1 when the line is free. Writes the point to `out`. */
export function lineOfFire(s: PlayerState, aim: Aim, col: Collider, seen: Targets, out: CamPose): number {
  const ex = eyeX(s), ey = s.y + s.eye, ez = eyeZ(s), dx = aim.x - ex, dy = aim.y - ey, dz = aim.z - ez;
  let t = col.sweep(ex, ey, ez, dx, dy, dz, 0, 0, tr).t;
  for (let i = 0; i < seen.n; i++) t = castBody(seen.list[i], ex, ey, ez, dx, dy, dz, t);
  out.x = ex + dx * t; out.y = ey + dy * t; out.z = ez + dz * t;
  return (1 - t) * Math.hypot(dx, dy, dz) < 0.15 ? 1 : t;
}
