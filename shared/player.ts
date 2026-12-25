// The predicted half of the game: one player's movement, grapple, weapon handling and magnet charge.
// Everything it needs to continue lives in PlayerState, so a client can copy it, rewind and replay.
import { Btn, Ev, FULL_BODY_MASK, LimbBit, Move, Rope, type Cmd } from './contracts.ts';
import { newTrace, type Collider, type Level, type Trace } from './collide.ts';
import { approach, clamp, lerp, nextSeed, rand, smooth, wrapAngle } from './math.ts';
import { newAim, solveAim, type Targets } from './aim.ts';
import { isLow, legCount } from './poses.ts';
import { AIM, COMBAT, DT, GRAPPLE, GUN, MAGNET, MANTLE, MOVE, SLIDE, WALL, WEAPONS } from './tuning.ts';

const makeState = () => ({
  /** Feet position. */
  x: 0, y: 0, z: 0,
  vx: 0, vy: 0, vz: 0,
  yaw: 0, pitch: 0,
  move: Move.GROUND as number,
  height: MOVE.standHeight,
  eye: MOVE.eyeStand,
  grounded: 1,
  gnx: 0, gny: 1, gnz: 0,
  crouched: 0,
  /** Shoulder camera: 0 first person, 1 third. */
  cam: 0,
  stun: 0,
  coyote: 0,
  jumpBuf: 0,
  slideCd: 0,
  fall: 0,
  landSpeed: 0,
  sinceLand: 99,
  sinceJump: 99,
  stride: 0,
  // Wall-run: smoothed normal, the normal it is turning towards, travel side and speed.
  wnx: 0, wnz: 0, wtx: 0, wtz: 0, wsgn: 1,
  wspd: 0, wtime: 0, wturn: 0, wlock: 0, lnx: 0, lnz: 0, wcoyote: 0,
  // Mantle path.
  mt: 0, mdur: 0, m0x: 0, m0y: 0, m0z: 0, m1x: 0, m1y: 0, m1z: 0, mvx: 0, mvz: 0,
  // Grapple: hook point, flight time left (then time left to climb the ledge it reached), rope length.
  rope: Rope.IDLE as number, rx: 0, ry: 0, rz: 0, rt: 0, rlen: 0, rcd: 0,
  // Weapons.
  weapon: 0, nextWeapon: 0, switchT: 0, ammo0: WEAPONS[0].mag, ammo1: WEAPONS[1].mag, ammo2: WEAPONS[2].mag,
  fireCd: 0, reloadT: 0, ads: 0, sprintT: 0, recP: 0, recY: 0, sinceShot: 99, kickCd: 0,
  // Magnet.
  charge: MAGNET.charge, chargeWait: 0, magHeld: -1, recalling: 0,
  // Decided by the server only.
  health: COMBAT.health, alive: 1, respawnT: 0,
  // Unsigned integers, kept last (see STATE_U32).
  prev: 0, rng: 1, mask: FULL_BODY_MASK,
});
export type PlayerState = ReturnType<typeof makeState>;
export const newPlayerState = makeState;

const KEYS = Object.keys(makeState()) as (keyof PlayerState)[];
/** Fields sent as uint32; everything before them is sent as float32. */
export const STATE_U32 = 3;
export const STATE_KEYS: readonly (keyof PlayerState)[] = KEYS;

export function copyState(to: PlayerState, from: PlayerState): void {
  for (let i = 0; i < KEYS.length; i++) to[KEYS[i]] = from[KEYS[i]];
}
/** Round to what the wire carries, so a replay from a received state matches the server bit for bit. */
function roundState(s: PlayerState): void {
  for (let i = 0; i < KEYS.length - STATE_U32; i++) s[KEYS[i]] = Math.fround(s[KEYS[i]]);
}

export interface PlayerEnv {
  col: Collider;
  level: Level;
  emit(type: number, s: PlayerState, value: number, x: number, y: number, z: number): void;
  /** A shot left the barrel. `seed` reproduces every pellet with `pelletDir`. */
  fire(s: PlayerState, seed: number, yaw: number, pitch: number, spread: number): void;
  kick(s: PlayerState): void;
  tap(s: PlayerState): void;
  /** Everyone else, where the acting player sees them. */
  see(): Targets;
  /** Bodies to keep out of: x, feet y, z, height per entry. */
  bodies: Float64Array;
  bodyCount: number;
}

const tr: Trace = newTrace();
const tr2: Trace = newTrace();
const pos = { x: 0, y: 0, z: 0 };
const aim = newAim();

export const armCount = (m: number): number => Number((m & LimbBit.ARM_L) !== 0) + Number((m & LimbBit.ARM_R) !== 0);
export { isLow, legCount };

export const ammoOf = (s: PlayerState): number => (s.weapon === 0 ? s.ammo0 : s.weapon === 1 ? s.ammo1 : s.ammo2);
function setAmmo(s: PlayerState, n: number): void {
  if (s.weapon === 0) s.ammo0 = n;
  else if (s.weapon === 1) s.ammo1 = n;
  else s.ammo2 = n;
}

/** Where shots go, including recoil. */
export const aimYaw = (s: PlayerState): number => s.yaw + s.recY;
export const aimPitch = (s: PlayerState): number => clamp(s.pitch - s.recP, -1.55, 1.55);

export function pelletDir(seed: number, i: number, yaw: number, pitch: number, spread: number, out: { x: number; y: number; z: number }): void {
  const s1 = nextSeed((seed + i * 7919) >>> 0);
  const s2 = nextSeed(s1);
  const r = Math.sqrt(rand(s1)) * spread, a = rand(s2) * Math.PI * 2;
  const u = Math.cos(a) * r, v = Math.sin(a) * r;
  const cp = Math.cos(pitch), sp = Math.sin(pitch), cy = Math.cos(yaw), sy = Math.sin(yaw);
  // forward + u * right + v * up
  const x = sy * cp + u * cy + v * sy * sp;
  const y = -sp + v * cp;
  const z = cy * cp - u * sy + v * cy * sp;
  const n = 1 / Math.sqrt(x * x + y * y + z * z);
  out.x = x * n; out.y = y * n; out.z = z * n;
}

export function quantiseCmd(c: Cmd): void {
  const A = 65536 / (2 * Math.PI);
  c.yaw = (Math.round(wrapAngle(c.yaw) * A) & 0xffff) / A;
  c.pitch = Math.round(clamp(c.pitch, -MOVE.pitchLimit, MOVE.pitchLimit) * 20000) / 20000;
  c.mx = Math.round(clamp(c.mx, -1, 1) * 127) / 127;
  c.mz = Math.round(clamp(c.mz, -1, 1) * 127) / 127;
}

/** Advance one tick. Runs identically on the server and in client prediction. */
export function stepPlayer(s: PlayerState, c: Cmd, env: PlayerEnv): void {
  const pressed = c.buttons & ~s.prev;
  s.prev = c.buttons;
  s.sinceLand = Math.min(99, s.sinceLand + DT);
  s.sinceJump = Math.min(99, s.sinceJump + DT);
  s.sinceShot = Math.min(99, s.sinceShot + DT);
  s.stun = Math.max(0, s.stun - DT);

  if (!s.alive) {
    s.rope = Rope.IDLE;
    s.recalling = 0;
    s.magHeld = -1;
    s.move = s.grounded ? Move.GROUND : Move.AIR;
    if (s.grounded) friction(s, 12 * DT);
    integrate(s, env, 1);
    roundState(s);
    return;
  }
  s.yaw = c.yaw;
  s.pitch = c.pitch;
  const third = c.buttons & Btn.THIRD ? 1 : 0;
  s.cam += (third - s.cam) * (1 - Math.exp(-AIM.rate * DT));
  if (Math.abs(third - s.cam) < 0.004) s.cam = third;

  weapons(s, c, pressed, env);
  grapple(s, c, pressed, env);
  movement(s, c, pressed, env);
  magnet(s, c, pressed, env);

  if (pressed & Btn.KICK && s.kickCd <= 0 && legCount(s.mask) > 0 && s.move !== Move.MANTLE) {
    s.kickCd = COMBAT.kick.cooldown;
    env.emit(Ev.KICK, s, 0, s.x, s.y, s.z);
    env.kick(s);
  }
  s.kickCd = Math.max(0, s.kickCd - DT);

  const legs = legCount(s.mask);
  const eye = legs === 0 ? MOVE.eyeProne : isLow(s) ? MOVE.eyeCrouch : MOVE.eyeStand;
  s.eye += (eye - s.eye) * Math.min(1, MOVE.eyeRate * DT);
  roundState(s);
}

// ---------------------------------------------------------------- movement

function movement(s: PlayerState, c: Cmd, pressed: number, env: PlayerEnv): void {
  const legs = legCount(s.mask);
  s.slideCd = Math.max(0, s.slideCd - DT);
  s.wlock = Math.max(0, s.wlock - DT);
  s.wcoyote = Math.max(0, s.wcoyote - DT);
  if (pressed & Btn.JUMP) s.jumpBuf = MOVE.jumpBuffer;
  else s.jumpBuf = Math.max(0, s.jumpBuf - DT);
  if (s.grounded) s.coyote = MOVE.coyoteTime;
  else s.coyote = Math.max(0, s.coyote - DT);

  if (s.move === Move.MANTLE) { stepMantle(s); return; }

  if (s.stun > 0) {
    if (s.move === Move.WALLRUN) leaveWall(s, false);
    integrate(s, env, 1);
    return;
  }

  // Wish direction in the world.
  const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
  let wx = c.mx * cos + c.mz * sin, wz = c.mz * cos - c.mx * sin;
  let wl = Math.sqrt(wx * wx + wz * wz);
  if (wl > 1) { wx /= wl; wz /= wl; wl = 1; }
  const moving = wl > 0.01;

  if (legs === 0) setHeight(s, MOVE.proneHeight, env);
  if (legs < 2) {
    if (s.move === Move.WALLRUN) leaveWall(s, false);
    if (s.move === Move.SLIDE) s.move = s.grounded ? Move.GROUND : Move.AIR;
  }

  const wantLow = (c.buttons & Btn.SLIDE) !== 0;
  const roped = s.rope === Rope.ATTACHED;

  if (s.move === Move.WALLRUN) {
    if (s.jumpBuf > 0) { wallJump(s, env); integrate(s, env, 1); return; }
    if (roped) leaveWall(s, false);
    else if (runWall(s, wx, wz, moving, env)) return;
  }
  if (s.jumpBuf > 0 && s.wcoyote > 0 && !s.grounded && legs === 2) { wallJump(s, env); integrate(s, env, 1); return; }

  // Jump, from the ground or just after leaving it.
  if (s.jumpBuf > 0 && s.coyote > 0 && legs === 2 && !roped) {
    if (s.move === Move.SLIDE) s.slideCd = SLIDE.cooldown;
    setHeight(s, MOVE.standHeight, env);
    s.vy = MOVE.jumpSpeed;
    beginJump(s);
    env.emit(Ev.JUMP, s, 0, s.x, s.y, s.z);
    integrate(s, env, 1);
    return;
  }

  const speed = Math.hypot(s.vx, s.vz);
  if (s.move === Move.GROUND && s.grounded && wantLow && legs === 2 && s.slideCd <= 0 && speed >= SLIDE.minSpeed) {
    s.move = Move.SLIDE;
    s.vx *= SLIDE.boost;
    s.vz *= SLIDE.boost;
    setHeight(s, MOVE.crouchHeight, env);
    env.emit(Ev.SLIDE, s, speed, s.x, s.y, s.z);
  }
  if (s.move === Move.SLIDE) {
    if (!s.grounded || !wantLow || speed < SLIDE.endSpeed) {
      s.move = s.grounded ? Move.GROUND : Move.AIR;
      s.slideCd = SLIDE.cooldown;
    } else {
      slide(s, wx, wz, moving);
      integrate(s, env, 1);
      return;
    }
  }

  if (s.grounded) {
    s.move = Move.GROUND;
    // Stay low while asked to, or while there is no headroom.
    if (legs > 0) setHeight(s, wantLow ? MOVE.crouchHeight : MOVE.standHeight, env);
    s.crouched = isLow(s) ? 1 : 0;
    const sprint = (c.buttons & Btn.SPRINT) !== 0 && legs === 2 && !s.crouched && s.ads < 0.05;
    let cap = legs === 0 ? MOVE.crawlSpeed : s.crouched ? MOVE.crouchSpeed : sprint ? MOVE.sprintSpeed : lerp(MOVE.walkSpeed, MOVE.adsSpeed, s.ads);
    if (legs === 1) cap *= MOVE.oneLegSpeed;
    if (moving) {
      const dx = wx * cap - s.vx, dz = wz * cap - s.vz, d = Math.hypot(dx, dz);
      const k = Math.min(1, (MOVE.acceleration * DT) / Math.max(d, 1e-6));
      s.vx += dx * k;
      s.vz += dz * k;
    } else friction(s, MOVE.groundFriction * DT);
    integrate(s, env, 1);
    return;
  }

  // Airborne.
  s.move = Move.AIR;
  if (legs > 0) setHeight(s, wantLow ? MOVE.crouchHeight : MOVE.standHeight, env);
  s.crouched = isLow(s) ? 1 : 0;
  // Just reeled in to a ledge: climb it, unless you are steering away.
  if (s.rt > 0 && s.rope === Rope.IDLE) {
    s.rt -= DT;
    const hx = s.rx - s.x, hz = s.rz - s.z, hl = Math.hypot(hx, hz);
    if (legs === 2 && hl > 0.05 && s.ry > s.y && wx * hx + wz * hz >= 0 && tryMantle(s, hx / hl, hz / hl, env, true)) return;
  }
  if (legs === 2 && !roped && moving) {
    if (tryMantle(s, wx / wl, wz / wl, env)) return;
    if (grabWall(s, wx, wz, env)) return;
  }
  if (moving) {
    const cap = ((c.buttons & Btn.SPRINT) !== 0 || roped ? MOVE.sprintSpeed : MOVE.walkSpeed) * (legs < 2 ? MOVE.oneLegSpeed : 1);
    const ux = wx / wl, uz = wz / wl;
    const along = s.vx * ux + s.vz * uz;
    if (along < cap) {
      const add = Math.min(MOVE.airAcceleration * DT, cap - along);
      s.vx += ux * add;
      s.vz += uz * add;
    }
  }
  integrate(s, env, roped ? GRAPPLE.gravityScale : 1);
}

function beginJump(s: PlayerState): void {
  s.move = Move.AIR;
  s.jumpBuf = s.coyote = s.wcoyote = 0;
  s.sinceJump = 0;
  s.grounded = 0;
  s.fall = 0;
}

function friction(s: PlayerState, step: number): void {
  const v = Math.hypot(s.vx, s.vz);
  if (v <= 0) return;
  const k = Math.max(0, v - step) / v;
  s.vx *= k;
  s.vz *= k;
}

function slide(s: PlayerState, wx: number, wz: number, moving: boolean): void {
  // Slice 1 sped slides up twice on slopes (motor plus physics engine); that feel is kept.
  const slope = -MOVE.gravity * s.gny * (1 + SLIDE.steer) * DT;
  s.vx += s.gnx * slope;
  s.vz += s.gnz * slope;
  const v = Math.hypot(s.vx, s.vz);
  if (moving && v > 0.1) {
    const dx = s.vx / v, dz = s.vz / v;
    const carve = (wz * dx - wx * dz) * MOVE.airAcceleration * 0.35 * DT;
    s.vx -= dz * carve;
    s.vz += dx * carve;
  }
  friction(s, SLIDE.friction * DT);
}

/** Change height from the feet up; growing needs headroom. */
function setHeight(s: PlayerState, h: number, env: PlayerEnv): void {
  if (Math.abs(h - s.height) < 0.001) return;
  if (h > s.height) {
    const r = Math.min(MOVE.radius, s.height / 2);
    env.col.sweep(s.x, s.y + s.height / 2, s.z, 0, h - s.height, 0, r - 0.01, s.height / 2 - r, tr);
    if (tr.t < 1) return;
  }
  s.height = h;
}

const PLANES = new Float64Array(15);

/** Quake-style iterative slide of velocity `vel` over dt. Returns true if anything was touched. */
function slideMove(s: PlayerState, env: PlayerEnv, vel: { x: number; y: number; z: number }): boolean {
  const r = Math.min(MOVE.radius, s.height / 2), hh = s.height / 2 - r, half = s.height / 2;
  let left = DT, n = 0, touched = false;
  const ox = vel.x, oy = vel.y, oz = vel.z;
  for (let bump = 0; bump < 5; bump++) {
    if (Math.abs(vel.x) + Math.abs(vel.y) + Math.abs(vel.z) < 1e-6) break;
    env.col.sweep(s.x, s.y + half, s.z, vel.x * left, vel.y * left, vel.z * left, r, hh, tr);
    if (tr.stuck) {
      pos.x = s.x; pos.y = s.y + half; pos.z = s.z;
      env.col.unstick(pos, r, hh);
      s.x = pos.x; s.y = pos.y - half; s.z = pos.z;
    }
    s.x += vel.x * left * tr.t;
    s.y += vel.y * left * tr.t;
    s.z += vel.z * left * tr.t;
    if (tr.brush < 0) break;
    touched = true;
    if (tr.ny >= 0.7) { hitGround = true; s.gnx = tr.nx; s.gny = tr.ny; s.gnz = tr.nz; }
    left *= 1 - tr.t;
    if (n >= 5) { vel.x = vel.y = vel.z = 0; break; }
    PLANES[n * 3] = tr.nx; PLANES[n * 3 + 1] = tr.ny; PLANES[n * 3 + 2] = tr.nz;
    n++;
    // Find a velocity that enters none of the planes touched so far.
    let i = 0;
    for (; i < n; i++) {
      clip(vel, i);
      let j = 0;
      for (; j < n; j++) if (j !== i && dotPlane(vel, j) < -1e-6) break;
      if (j === n) break;
    }
    if (i === n) {
      if (n !== 2) { vel.x = vel.y = vel.z = 0; break; }
      // Run along the crease between two planes.
      let cx = PLANES[1] * PLANES[5] - PLANES[2] * PLANES[4];
      let cy = PLANES[2] * PLANES[3] - PLANES[0] * PLANES[5];
      let cz = PLANES[0] * PLANES[4] - PLANES[1] * PLANES[3];
      const l = Math.sqrt(cx * cx + cy * cy + cz * cz) || 1;
      cx /= l; cy /= l; cz /= l;
      const d = cx * vel.x + cy * vel.y + cz * vel.z;
      vel.x = cx * d; vel.y = cy * d; vel.z = cz * d;
    }
    if (vel.x * ox + vel.y * oy + vel.z * oz <= 0) { vel.x = vel.y = vel.z = 0; break; }
  }
  return touched;
}
let hitGround = false;
const dotPlane = (v: { x: number; y: number; z: number }, j: number) => v.x * PLANES[j * 3] + v.y * PLANES[j * 3 + 1] + v.z * PLANES[j * 3 + 2];
function clip(v: { x: number; y: number; z: number }, i: number): void {
  const d = dotPlane(v, i);
  if (d >= 0) return;
  v.x -= PLANES[i * 3] * d; v.y -= PLANES[i * 3 + 1] * d; v.z -= PLANES[i * 3 + 2] * d;
}

const vel = { x: 0, y: 0, z: 0 };

/** Move by the current velocity, handling gravity, steps, ground snap and landings. */
function integrate(s: PlayerState, env: PlayerEnv, gravityScale: number): void {
  hitGround = false;
  const wasGrounded = s.grounded === 1;
  const x0 = s.x, z0 = s.z;
  if (wasGrounded) {
    vel.x = s.vx; vel.z = s.vz;
    vel.y = -(s.vx * s.gnx + s.vz * s.gnz) / s.gny;
    const px = s.x, py = s.y, pz = s.z, vx = vel.x, vy = vel.y, vz = vel.z;
    if (slideMove(s, env, vel) && Math.hypot(vel.x, vel.z) < Math.hypot(vx, vz) * 0.999) {
      // Blocked: try the same move from a step higher, and keep whichever got further.
      const ax = s.x, ay = s.y, az = s.z, bx = vel.x, by = vel.y, bz = vel.z;
      const r = Math.min(MOVE.radius, s.height / 2), hh = s.height / 2 - r, half = s.height / 2;
      s.x = px; s.y = py; s.z = pz;
      env.col.sweep(px, py + half, pz, 0, MOVE.stepHeight, 0, r, hh, tr2);
      const up = MOVE.stepHeight * tr2.t;
      s.y += up;
      vel.x = vx; vel.y = 0; vel.z = vz;
      slideMove(s, env, vel);
      env.col.sweep(s.x, s.y + half, s.z, 0, -up - 0.02, 0, r, hh, tr2);
      const far = (s.x - px) ** 2 + (s.z - pz) ** 2 > (ax - px) ** 2 + (az - pz) ** 2 + 1e-6;
      if (far && tr2.t < 1 && tr2.ny >= 0.7) {
        s.y -= (up + 0.02) * tr2.t;
        s.gnx = tr2.nx; s.gny = tr2.ny; s.gnz = tr2.nz;
      } else {
        s.x = ax; s.y = ay; s.z = az;
        vel.x = bx; vel.y = by; vel.z = bz;
      }
    }
    s.vx = vel.x; s.vz = vel.z;
    s.vy = 0;
    // Stay glued to slopes and steps on the way down.
    if (ground(s, env, MOVE.stepHeight)) {
      s.y -= MOVE.stepHeight * tr.t;
    } else {
      s.grounded = 0;
      s.vy = Math.min(0, vy);
      s.fall = 0;
    }
  } else {
    const v0 = s.vy;
    s.vy += MOVE.gravity * gravityScale * DT;
    vel.x = s.vx; vel.y = (v0 + s.vy) / 2; vel.z = s.vz;
    const vy = vel.y;
    const touched = slideMove(s, env, vel);
    s.vx = vel.x; s.vz = vel.z;
    if (touched && Math.abs(vel.y - vy) > 1e-6) s.vy = vel.y;
    if (s.vy < 0) s.fall = Math.max(s.fall, -s.vy);
    if (hitGround || (s.vy <= 0 && ground(s, env, 0.02))) {
      if (s.sinceJump > 0.05 || s.vy <= 0) {
        s.grounded = 1;
        s.landSpeed = Math.max(s.fall, -v0);
        s.sinceLand = 0;
        s.fall = 0;
        s.vy = 0;
        if (s.landSpeed > 2.5) env.emit(Ev.LAND, s, s.landSpeed, s.x, s.y, s.z);
      }
    }
  }
  separate(s, env);
  if (s.grounded && s.move === Move.GROUND || s.move === Move.WALLRUN) {
    const before = s.stride;
    s.stride += Math.hypot(s.x - x0, s.z - z0);
    const step = s.move === Move.WALLRUN || Math.hypot(s.vx, s.vz) > 6 ? 2 : 1.55;
    if (Math.floor(before / step) !== Math.floor(s.stride / step)) env.emit(Ev.STEP, s, Math.hypot(s.vx, s.vz), s.x, s.y, s.z);
    if (s.stride > 6200) s.stride -= 6200;
  }
}

function ground(s: PlayerState, env: PlayerEnv, depth: number): boolean {
  const r = Math.min(MOVE.radius, s.height / 2);
  env.col.sweep(s.x, s.y + s.height / 2, s.z, 0, -depth, 0, r, s.height / 2 - r, tr);
  if (tr.brush < 0 || tr.ny < 0.7) return false;
  s.gnx = tr.nx; s.gny = tr.ny; s.gnz = tr.nz;
  return true;
}

/** Slide out of other bodies without being able to enter a wall. */
function separate(s: PlayerState, env: PlayerEnv): void {
  const b = env.bodies, min = MOVE.radius * 1.8;
  for (let i = 0; i < env.bodyCount * 4; i += 4) {
    if (s.y > b[i + 1] + b[i + 3] || s.y + s.height < b[i + 1]) continue;
    let dx = s.x - b[i], dz = s.z - b[i + 2];
    const d = Math.hypot(dx, dz);
    if (d >= min) continue;
    if (d < 1e-4) { dx = 1; dz = 0; } else { dx /= d; dz /= d; }
    const push = Math.min(min - d, 6 * DT);
    const r = Math.min(MOVE.radius, s.height / 2);
    env.col.sweep(s.x, s.y + s.height / 2, s.z, dx * push, 0, dz * push, r, s.height / 2 - r, tr);
    s.x += dx * push * tr.t;
    s.z += dz * push * tr.t;
    const into = s.vx * dx + s.vz * dz;
    if (into < 0) { s.vx -= dx * into; s.vz -= dz * into; }
  }
}

// ---------------------------------------------------------------- walls

const vertical = (t: Trace) => t.brush >= 0 && Math.abs(t.ny) < 0.2;

function sideSweep(s: PlayerState, env: PlayerEnv, dx: number, dz: number, out: Trace): Trace {
  // A shortened capsule, so kerbs and lintels do not count as walls.
  return env.col.sweep(s.x, s.y + s.height * 0.55, s.z, dx, 0, dz, MOVE.radius, 0.15, out);
}

/** Start a wall-run on the nearest wall beside or ahead of us. */
function grabWall(s: PlayerState, wx: number, wz: number, env: PlayerEnv): boolean {
  const v = Math.hypot(s.vx, s.vz);
  if (v < WALL.minSpeed || s.sinceJump < 0.05) return false;
  const fx = s.vx / v, fz = s.vz / v;
  if (wx * fx + wz * fz < 0.1) return false;
  let best = 9, nx = 0, nz = 0;
  for (let i = 0; i < 4; i++) {
    const side = i & 1 ? 1 : -1, lean = i & 2 ? 0.55 : 0, k = Math.sqrt(1 - lean * lean) * side;
    const dx = fz * k + fx * lean, dz = -fx * k + fz * lean;
    sideSweep(s, env, dx * WALL.reach, dz * WALL.reach, tr);
    if (!vertical(tr) || tr.t >= best) continue;
    if (Math.abs(fx * tr.nx + fz * tr.nz) > 0.85) continue;
    if (s.wlock > 0 && tr.nx * s.lnx + tr.nz * s.lnz > 0.9) continue;
    // Moving clearly away from the wall means the player does not want it.
    if (wx * tr.nx + wz * tr.nz > 0.5) continue;
    best = tr.t; nx = tr.nx; nz = tr.nz;
  }
  if (best > 1) return false;
  env.col.sweep(s.x, s.y + 0.2, s.z, 0, -WALL.minHeight - 0.2, 0, 0, 0, tr);
  if (tr.brush >= 0) return false;
  const l = Math.hypot(nx, nz);
  nx /= l; nz /= l;
  s.wnx = s.wtx = nx;
  s.wnz = s.wtz = nz;
  s.wsgn = s.vx * -nz + s.vz * nx >= 0 ? 1 : -1;
  s.wspd = Math.max(WALL.minSpeed, (s.vx * -nz + s.vz * nx) * s.wsgn);
  s.wtime = 0;
  s.wturn = 0;
  s.move = Move.WALLRUN;
  setHeight(s, MOVE.standHeight, env);
  env.emit(Ev.WALL, s, 0, s.x, s.y, s.z);
  return runWall(s, wx, wz, true, env);
}

/** One tick of wall-run, including flowing around inner and outer corners. False once we have left the wall. */
function runWall(s: PlayerState, wx: number, wz: number, moving: boolean, env: PlayerEnv): boolean {
  s.wtime += DT;
  s.wturn = Math.max(0, s.wturn - DT);
  let dx = -s.wnz * s.wsgn, dz = s.wnx * s.wsgn;
  // Just after a corner the view has not caught up, so any input keeps the run going.
  const wants = moving && (s.wturn > 0 || wx * dx + wz * dz > 0.1);
  if (s.grounded || !wants || s.wtime > WALL.maxTime) { leaveWall(s, s.wtime > WALL.maxTime); return false; }

  const turning = s.wnx * s.wtx + s.wnz * s.wtz < 0.9995;
  let press = 0;
  if (turning) {
    // Rotate the normal towards the new wall at a rate that traces an arc.
    const max = (s.wspd / WALL.cornerRadius) * DT;
    const a = Math.atan2(s.wnx, s.wnz), b = wrapAngle(Math.atan2(s.wtx, s.wtz) - a);
    const na = a + clamp(b, -max, max);
    s.wnx = Math.sin(na); s.wnz = Math.cos(na);
    dx = -s.wnz * s.wsgn; dz = s.wnx * s.wsgn;
  } else {
    // Inner corner: a wall coming up ahead becomes the new wall.
    const look = 0.12 + s.wspd * 0.05;
    sideSweep(s, env, dx * look, dz * look, tr);
    if (vertical(tr) && tr.nx * dx + tr.nz * dz < -0.35) {
      s.wtx = tr.nx; s.wtz = tr.nz;
      s.wturn = 0.7;
    } else {
      const reach = s.wturn > 0 ? 1.6 : WALL.reach + 0.1;
      sideSweep(s, env, -s.wtx * reach, -s.wtz * reach, tr);
      if (vertical(tr) && tr.nx * s.wtx + tr.nz * s.wtz > 0.6) {
        const l = Math.hypot(tr.nx, tr.nz);
        s.wtx = tr.nx / l; s.wtz = tr.nz / l;
        press = clamp((reach * tr.t - 0.02) * 12, 0, WALL.pull);
      } else {
        // Outer corner: step past the edge, then look back for the next face.
        const out = MOVE.radius * 2 + 0.35;
        const qx = s.x - s.wtx * out, qz = s.z - s.wtz * out, y = s.y + s.height * 0.55;
        env.col.sweep(qx, y, qz, -dx * 2, 0, -dz * 2, 0.05, 0.1, tr);
        if (tr.stuck || !vertical(tr) || tr.nx * dx + tr.nz * dz < 0.35 || !env.col.clear(s.x, y, s.z, qx, y, qz)) {
          leaveWall(s, false);
          s.wcoyote = WALL.coyote;
          return false;
        }
        const l = Math.hypot(tr.nx, tr.nz);
        s.wtx = tr.nx / l; s.wtz = tr.nz / l;
        s.wturn = 0.7;
      }
    }
  }

  s.wspd = s.wspd < WALL.runSpeed ? Math.min(WALL.runSpeed, s.wspd + WALL.accel * DT) : Math.max(WALL.runSpeed, s.wspd - 3 * DT);
  s.vx = dx * s.wspd - s.wnx * press;
  s.vz = dz * s.wspd - s.wnz * press;
  // Ease the arrival speed out instead of cutting it.
  if (s.vy < 0 && s.wtime < 0.3) s.vy *= 1 - Math.min(1, 14 * DT);
  const late = smooth((s.wtime / WALL.maxTime - 0.55) / 0.45);
  const g = s.vy > 2.6 ? 1.6 : lerp(WALL.gravityScale, WALL.gravityEnd, late);
  integrate(s, env, g);
  // Hitting something head on ends the run; a glancing touch does not.
  if (s.vx * dx + s.vz * dz < 2 && !turning) leaveWall(s, false);
  return true;
}

function leaveWall(s: PlayerState, lock: boolean): void {
  s.lnx = s.wnx;
  s.lnz = s.wnz;
  if (lock) s.wlock = WALL.regrab;
  if (s.move === Move.WALLRUN) s.move = s.grounded ? Move.GROUND : Move.AIR;
}

function wallJump(s: PlayerState, env: PlayerEnv): void {
  const dx = -s.wnz * s.wsgn, dz = s.wnx * s.wsgn;
  const along = Math.max(s.vx * dx + s.vz * dz, WALL.runSpeed * 0.85);
  s.vx = dx * along + s.wnx * WALL.jumpOut;
  s.vz = dz * along + s.wnz * WALL.jumpOut;
  s.vy = WALL.jumpUp;
  leaveWall(s, true);
  beginJump(s);
  env.emit(Ev.JUMP, s, 1, s.x, s.y, s.z);
}

/** Wall side relative to where the player faces: -1 left, 1 right, 0 none. */
export const wallSide = (s: PlayerState): number =>
  s.move !== Move.WALLRUN ? 0 : s.wnx * Math.cos(s.yaw) - s.wnz * Math.sin(s.yaw) < 0 ? 1 : -1;

function tryMantle(s: PlayerState, fx: number, fz: number, env: PlayerEnv, reeled = false): boolean {
  // Going up fast? Wait: the ledge may clear by itself.
  if (s.vy > 5 && !reeled) return false;
  const h = s.height, r = MOVE.radius, hh = h / 2 - r;
  env.col.sweep(s.x, s.y + h / 2, s.z, fx * MANTLE.reach, 0, fz * MANTLE.reach, r, hh, tr);
  if (tr.brush < 0 || Math.abs(tr.ny) > 0.3 || fx * tr.nx + fz * tr.nz > -0.6) return false;
  if (!reeled && Math.sin(s.yaw) * tr.nx + Math.cos(s.yaw) * tr.nz > -0.4) return false;
  const l = Math.hypot(tr.nx, tr.nz), nx = tr.nx / l, nz = tr.nz / l;
  const inX = fx * MANTLE.reach * tr.t - nx * 0.5, inZ = fz * MANTLE.reach * tr.t - nz * 0.5;
  // Room to rise beside the wall, then a floor to stand on beyond the edge.
  const rise = MANTLE.maxHeight;
  env.col.sweep(s.x, s.y + h / 2, s.z, 0, rise, 0, r - 0.02, hh, tr);
  const up = rise * tr.t;
  env.col.sweep(s.x, s.y + h / 2 + up, s.z, inX, 0, inZ, r - 0.02, hh, tr);
  if (tr.t < 1 || tr.stuck) return false;
  env.col.sweep(s.x + inX, s.y + h / 2 + up, s.z + inZ, 0, -up, 0, r - 0.02, hh, tr);
  if (tr.brush < 0 || tr.ny < 0.7) return false;
  const height = up * (1 - tr.t);
  if (height < MANTLE.minHeight) return false;
  const keep = Math.max(MANTLE.exitSpeed, -(s.vx * nx + s.vz * nz) * 0.9);
  s.move = Move.MANTLE;
  s.mt = 0;
  s.mdur = MANTLE.baseTime + MANTLE.timePerMetre * height;
  s.m0x = s.x; s.m0y = s.y; s.m0z = s.z;
  s.m1x = s.x + inX; s.m1y = s.y + height + 0.01; s.m1z = s.z + inZ;
  s.mvx = -nx * keep; s.mvz = -nz * keep;
  env.emit(Ev.MANTLE, s, height, s.x, s.y, s.z);
  return true;
}

function stepMantle(s: PlayerState): void {
  s.mt += DT;
  const u = Math.min(1, s.mt / s.mdur);
  const v = smooth(u * 1.35), h = smooth((u - 0.4) / 0.6);
  const x = lerp(s.m0x, s.m1x, h), y = lerp(s.m0y, s.m1y, v), z = lerp(s.m0z, s.m1z, h);
  s.vx = (x - s.x) / DT; s.vy = (y - s.y) / DT; s.vz = (z - s.z) / DT;
  s.x = x; s.y = y; s.z = z;
  if (u < 1) return;
  s.vx = s.mvx; s.vz = s.mvz; s.vy = 0;
  s.move = Move.GROUND;
  s.grounded = 1;
  s.gnx = 0; s.gny = 1; s.gnz = 0;
  s.fall = 0;
}

// ---------------------------------------------------------------- grapple

/** Best thing to hook along the view: an anchor near the crosshair, else the surface under it. Null if nothing. */
export function findHook(s: PlayerState, col: Collider, level: Level, out: { x: number; y: number; z: number; anchor: boolean }): boolean {
  const cp = Math.cos(s.pitch), fx = Math.sin(s.yaw) * cp, fy = -Math.sin(s.pitch), fz = Math.cos(s.yaw) * cp;
  const ex = s.x, ey = s.y + s.eye, ez = s.z;
  let best = Math.cos(GRAPPLE.assist), found = false;
  for (const a of level.anchors) {
    const dx = a[0] - ex, dy = a[1] - ey, dz = a[2] - ez, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d > GRAPPLE.range || d < 2.5) continue;
    const dot = (dx * fx + dy * fy + dz * fz) / d;
    if (dot <= best || !col.clear(ex, ey, ez, ex + dx * 0.98, ey + dy * 0.98, ez + dz * 0.98)) continue;
    best = dot;
    out.x = a[0]; out.y = a[1]; out.z = a[2];
    found = true;
  }
  out.anchor = found;
  if (found) return true;
  col.sweep(ex, ey, ez, fx * GRAPPLE.range, fy * GRAPPLE.range, fz * GRAPPLE.range, 0, 0, tr);
  // The floor is not worth hooking.
  if (tr.brush < 0 || tr.t * GRAPPLE.range < 2.5 || (tr.ny > 0.7 && fy < 0)) return false;
  out.x = ex + fx * GRAPPLE.range * tr.t; out.y = ey + fy * GRAPPLE.range * tr.t; out.z = ez + fz * GRAPPLE.range * tr.t;
  return true;
}
const hook = { x: 0, y: 0, z: 0, anchor: false };

function grapple(s: PlayerState, c: Cmd, pressed: number, env: PlayerEnv): void {
  s.rcd = Math.max(0, s.rcd - DT);
  if (s.rope === Rope.IDLE) {
    if (!(pressed & Btn.GRAPPLE) || s.rcd > 0 || armCount(s.mask) === 0 || s.stun > 0 || s.move === Move.MANTLE) return;
    if (!findHook(s, env.col, env.level, hook)) return;
    s.rx = hook.x; s.ry = hook.y; s.rz = hook.z;
    s.rlen = Math.hypot(s.rx - s.x, s.ry - s.y - s.eye, s.rz - s.z);
    s.rt = s.rlen / GRAPPLE.hookSpeed;
    s.rope = Rope.FLYING;
    s.reloadT = 0;
    env.emit(Ev.ROPE_FIRE, s, s.rlen, s.rx, s.ry, s.rz);
    return;
  }
  const chest = s.y + s.height * 0.7;
  const dx = s.rx - s.x, dy = s.ry - chest, dz = s.rz - s.z;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
  const jumped = (pressed & Btn.JUMP) !== 0 && s.rope === Rope.ATTACHED;
  if (!(c.buttons & Btn.GRAPPLE) || jumped || armCount(s.mask) === 0 || s.stun > 0 || dist < GRAPPLE.arrive || s.move === Move.MANTLE) {
    // Speed carries over; a jump or arriving at the hook adds a hop to clear the edge.
    if (s.rope === Rope.ATTACHED && (jumped || dist < GRAPPLE.arrive)) { s.vy += GRAPPLE.releaseHop; s.jumpBuf = 0; }
    s.rt = s.rope === Rope.ATTACHED && dist < GRAPPLE.arrive ? GRAPPLE.climbTime : 0;
    s.rope = Rope.IDLE;
    s.rcd = GRAPPLE.cooldown;
    env.emit(Ev.ROPE_END, s, 0, s.rx, s.ry, s.rz);
    return;
  }
  if (s.rope === Rope.FLYING) {
    s.rt -= DT;
    if (s.rt > 0) return;
    s.rope = Rope.ATTACHED;
    s.rlen = dist;
    env.emit(Ev.ROPE_HIT, s, 0, s.rx, s.ry, s.rz);
    if (s.grounded) {
      s.vy = Math.max(s.vy, 4.5);
      s.grounded = 0;
      s.sinceJump = 0;
      s.move = Move.AIR;
    }
  }
  // Reel in smoothly, and let the rope hold: no speed away from the hook once it is taut.
  const ux = dx / dist, uy = dy / dist, uz = dz / dist;
  const toward = s.vx * ux + s.vy * uy + s.vz * uz;
  s.rlen = Math.min(s.rlen, dist);
  let add = 0;
  if (toward < 0 && dist >= s.rlen) add = -toward * 0.35;
  if (toward + add < GRAPPLE.reel) add += Math.min(GRAPPLE.reelAccel * DT, GRAPPLE.reel - toward - add);
  s.vx += ux * add; s.vy += uy * add; s.vz += uz * add;
  const v = Math.sqrt(s.vx * s.vx + s.vy * s.vy + s.vz * s.vz);
  if (v > GRAPPLE.maxSpeed) { const k = GRAPPLE.maxSpeed / v; s.vx *= k; s.vy *= k; s.vz *= k; }
  s.fall = 0;
}

// ---------------------------------------------------------------- weapons

function weapons(s: PlayerState, c: Cmd, pressed: number, env: PlayerEnv): void {
  const arms = armCount(s.mask);
  const w = WEAPONS[s.weapon];
  const busy = s.rope !== Rope.IDLE || s.move === Move.MANTLE;

  // Recoil recovers on its own once you stop shooting.
  const rec = s.sinceShot > 0.06 ? Math.exp(-GUN.recoilRecover * DT) : 0.985;
  s.recP *= rec;
  s.recY *= rec;
  // Leftover cooldown carries over so automatic fire keeps its true rate.
  s.fireCd = s.fireCd > 0 ? s.fireCd - DT : 0;

  if (s.switchT > 0) {
    const before = s.switchT;
    s.switchT = Math.max(0, s.switchT - DT);
    if (before > GUN.switchTime / 2 && s.switchT <= GUN.switchTime / 2) s.weapon = s.nextWeapon;
  } else if (c.slot !== s.weapon && WEAPONS[c.slot] && arms > 0) {
    s.nextWeapon = c.slot;
    s.switchT = GUN.switchTime;
    s.reloadT = 0;
    env.emit(Ev.SWITCH, s, c.slot, s.x, s.y, s.z);
  }

  if (s.reloadT > 0) {
    s.reloadT = Math.max(0, s.reloadT - DT);
    if (s.reloadT === 0) { setAmmo(s, w.mag); env.emit(Ev.RELOADED, s, s.weapon, s.x, s.y, s.z); }
  }
  const ammo = ammoOf(s);
  const firing = (c.buttons & Btn.FIRE) !== 0;
  if ((pressed & Btn.RELOAD || (ammo === 0 && !firing && s.fireCd <= 0)) && s.reloadT === 0 && ammo < w.mag && s.switchT === 0 && arms > 0 && !busy) {
    s.reloadT = w.reload * (arms === 1 ? GUN.oneArmReload : 1);
    env.emit(Ev.RELOAD, s, s.weapon, s.x, s.y, s.z);
  }

  const sprinting = (c.buttons & Btn.SPRINT) !== 0 && s.grounded === 1 && s.move === Move.GROUND && Math.hypot(s.vx, s.vz) > 5.5;
  const aiming = (c.buttons & Btn.ADS) !== 0 && s.reloadT === 0 && s.switchT === 0 && arms > 0 && !busy;
  s.ads = approach(s.ads, aiming ? 1 : 0, DT / w.adsTime);
  s.sprintT = approach(s.sprintT, sprinting && !firing && !aiming && s.reloadT === 0 ? 1 : 0, DT / 0.16);

  const trigger = w.auto ? firing : (pressed & Btn.FIRE) !== 0;
  if (!trigger || arms === 0 || s.switchT > 0 || s.reloadT > 0 || s.move === Move.MANTLE || s.fireCd > 0 || s.sprintT > 0.6) return;
  if (ammo === 0) {
    if (pressed & Btn.FIRE) env.emit(Ev.DRY, s, s.weapon, s.x, s.y, s.z);
    return;
  }
  setAmmo(s, ammo - 1);
  s.fireCd += w.interval;
  s.rng = nextSeed(s.rng);
  const seed = s.rng;
  let spread = lerp(w.hip, w.ads, smooth(s.ads));
  const loose = 1 - s.ads * 0.6;
  if (!s.grounded) spread += GUN.airSpread * loose;
  spread += GUN.moveSpread * loose * clamp(Math.hypot(s.vx, s.vz) / 8, 0, 1);
  if (arms === 1) spread *= GUN.oneArmSpread;
  solveAim(s, aimYaw(s), aimPitch(s), env.col, env.see(), aim);
  env.fire(s, seed, aim.yaw, aim.pitch, spread);
  s.rng = nextSeed(s.rng);
  const k = (arms === 1 ? 1.6 : 1) * (s.crouched ? 0.8 : 1);
  s.recP = Math.min(0.2, s.recP + w.kickP * k * (0.85 + 0.3 * rand(s.rng)));
  s.rng = nextSeed(s.rng);
  s.recY = clamp(s.recY + w.kickY * k * (rand(s.rng) * 2 - 1), -0.06, 0.06);
  s.sinceShot = 0;
}

// ---------------------------------------------------------------- magnet

function magnet(s: PlayerState, c: Cmd, pressed: number, env: PlayerEnv): void {
  s.chargeWait = Math.max(0, s.chargeWait - DT);
  if (s.chargeWait === 0) s.charge = Math.min(MAGNET.charge, s.charge + MAGNET.regen * DT);
  if (pressed & Btn.MAGNET) s.magHeld = 0;
  if (s.magHeld < 0) return;
  if (c.buttons & Btn.MAGNET) {
    s.magHeld += DT;
    if (s.magHeld >= MAGNET.tapTime && s.magHeld - DT < MAGNET.tapTime && s.charge >= MAGNET.minCharge) s.recalling = 1;
    return;
  }
  if (s.magHeld < MAGNET.tapTime && s.charge >= MAGNET.minCharge) env.tap(s);
  s.magHeld = -1;
  s.recalling = 0;
}
