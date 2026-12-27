// The predicted half of the game: one player's movement, grapple, weapon handling and magnet charge.
// Everything it needs to continue lives in PlayerState, so a client can copy it, rewind and replay.
import { machine, Act, Btn, DARK, Ev, SENTRY_OUT, FULL_BODY_MASK, LimbBit, Move, Op, PARENT_LIMB, Rope, Upgrade, type Cmd } from './contracts.ts';
import { newTrace, type Collider, type Level, type Mat, type Trace } from './collide.ts';
import { approach, clamp, lerp, nextSeed, rand, smooth, wrapAngle } from './math.ts';
import { newAim, solveAim, type Target, type Targets } from './aim.ts';
import { LEAN, eyeX, eyeZ, isLow, legCount, limbPoint, nearLimb } from './poses.ts';
import { Arm, Chest, JUNK, Leg, gait, hands, hasArm, hasChest, hasLeg, kick as kick0 } from './junk.ts';
import { CRADLE, SPOTS, Seat, fires, type Ride } from './truck.ts';
import { TOW, isTowed, towId, towPull, towTruck, type Ring } from './tow.ts';
import { CARRY, AIM, BODY, COMBAT, COVER, DT, GEAR, GRAPPLE, GUN, HEAD, MAGNET, MANTLE, MOVE, POWER, SLIDE, WALL, WEAPONS, type WeaponDef } from './tuning.ts';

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
  /** Which way the body stands while its head is elsewhere. */
  faceYaw: 0,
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
  // Grapple: hook position, where it is flying to, time left to climb the ledge it reached, rope length, cooldown.
  rope: Rope.IDLE as number, rx: 0, ry: 0, rz: 0, rgx: 0, rgy: 0, rgz: 0, rt: 0, rlen: 0, rcd: 0,
  /** Enemy and limb on the hook (-1: scenery), ticks since E went down, whether E was let go early, tear timer, air boost left. */
  rwho: -1, rbit: 0, rticks: 0, rtap: 0, rtear: 0, boost: 0,
  /** R pressed on the rope: reload on letting go. */
  rwait: 0,
  // Weapons.
  weapon: 0, nextWeapon: 0, switchT: 0, ammo0: WEAPONS[0].mag, ammo1: WEAPONS[1].mag, ammo2: WEAPONS[2].mag,
  fireCd: 0, reloadT: 0, ads: 0, sprintT: 0, recP: 0, recY: 0, sinceShot: 99, kickCd: 0,
  /** What the hands do while reloadT runs (Act plus a variation), its full length, a click waiting to fire, place on the recoil path. */
  act: 0, actT: 0, trig: 0, spray: 0,
  /** Barrel heat per gun; guns locked by heat and guns jammed, as bits by slot. */
  heat0: 0, heat1: 0, heat2: 0, hot: 0, jam: 0,
  /** Damage to the arms, 0 to 1; decided by the server. */
  armHurt: 0,
  /** The same for the legs and torso, the fluid left (0 to 1), and the battery (0 to 100). */
  legHurt: 0, torsoHurt: 0, fluid: 1, power: 100,
  /** Cover: 0 none, 1 low (peek over), 2 high (peek round a side). How far out the body is (0 to 1), and its sideways shift, right positive (-1 to 1). */
  cover: 0, peek: 0, lean: 0,
  /** The wall: its outward normal, which way along it the body looks (1 is right when facing it), the camera's shoulder (1 right). */
  cnx: 0, cnz: 0, cside: 1, csh: 1,
  /** How far the camera has risen to look over low cover (0 to 1). */
  cup: 0,
  /** Cover being run to, and the seconds left to get there. */
  cgx: 0, cgz: 0, cgt: 0,
  /** Seconds until the hook can spear again. */
  scd: 0,
  /** Kilograms carried on top of an ordinary body: gear, heads, a teammate. */
  load: 0,
  /** How far a slow use of the interact key has come (0 to 1). */
  useT: 0,
  /** The heavy battery: 0 not carrying, 1 alone, 2 with somebody at the other end. Where they are and how they move, and how well the two pull together (0 to 1). */
  haul: 0, hx: 0, hz: 0, hvx: 0, hvz: 0, hk: 0,
  // Magnet.
  charge: MAGNET.charge, chargeWait: 0, magHeld: -1, recalling: 0,
  // Decided by the server only.
  alive: 1, respawnT: 0,
  /** Slice 9: zombies pinning this body (0..3), struggle bar (0..1), post-release grace (s), limb-sacrifice hold (0..1). */
  pinned: 0, struggle: 0, pinGrace: 0, sacHold: 0,
  /** Slice 10: held ultimate id (0..12), cooldown remaining (s), teammate feed bonus (0..0.5), Titan Frame timer (s), Chain Lightning timer (s). */
  powerId: 0, powerCd: 0, powerFeed: 0, titanT: 0, chainT: 0,
  // Unsigned integers, kept last (see STATE_U32).
  prev: 0, rng: 1, mask: FULL_BODY_MASK,
  /** Two bits per part in LimbBit order: 0 fine, 1 damaged, 2 leaking, 3 destroyed. */
  parts: 0,
  /** `Upgrade` bits, and who carries this body (id + 1, 0 for nobody). */
  gear: 0, on: 0,
  /** What interact would do now (see `Use`); decided by the server. */
  offer: 0,
  /** The seat it sits in (`seatOf`), 0 on foot; decided by the server. */
  seat: 0,
  /** Limbs worn from another body, and whose they are: a byte each, head first, three to a number. */
  foreign: 0, from0: 0, from1: 0,
  /** Junk parts it wears (see junk.ts). */
  junk: 0,
});
export type PlayerState = ReturnType<typeof makeState>;

const KEYS = Object.keys(makeState()) as (keyof PlayerState)[];
/** Fields sent as uint32; everything before them is sent as float32. */
export const STATE_U32 = 12;
export const STATE_KEYS: readonly (keyof PlayerState)[] = KEYS;
/** Every float field holds a fraction once, so the engine settles on one layout now and not in the middle of a fight. */
export function newPlayerState(): PlayerState {
  const s = makeState();
  for (let i = 0; i < KEYS.length - STATE_U32; i++) { const v = s[KEYS[i]]; s[KEYS[i]] = 0.5; s[KEYS[i]] = v; }
  return s;
}

export function copyState(to: PlayerState, from: PlayerState): void {
  to.x = from.x; to.y = from.y; to.z = from.z; to.vx = from.vx; to.vy = from.vy; to.vz = from.vz; to.yaw = from.yaw;
  to.pitch = from.pitch; to.move = from.move; to.height = from.height; to.eye = from.eye; to.grounded = from.grounded; to.gnx = from.gnx; to.gny = from.gny;
  to.gnz = from.gnz; to.crouched = from.crouched; to.cam = from.cam; to.faceYaw = from.faceYaw; to.stun = from.stun; to.coyote = from.coyote; to.jumpBuf = from.jumpBuf; to.slideCd = from.slideCd;
  to.fall = from.fall; to.landSpeed = from.landSpeed; to.sinceLand = from.sinceLand; to.sinceJump = from.sinceJump; to.stride = from.stride; to.wnx = from.wnx; to.wnz = from.wnz;
  to.wtx = from.wtx; to.wtz = from.wtz; to.wsgn = from.wsgn; to.wspd = from.wspd; to.wtime = from.wtime; to.wturn = from.wturn; to.wlock = from.wlock;
  to.lnx = from.lnx; to.lnz = from.lnz; to.wcoyote = from.wcoyote; to.mt = from.mt; to.mdur = from.mdur; to.m0x = from.m0x; to.m0y = from.m0y;
  to.m0z = from.m0z; to.m1x = from.m1x; to.m1y = from.m1y; to.m1z = from.m1z; to.mvx = from.mvx; to.mvz = from.mvz; to.rope = from.rope;
  to.rx = from.rx; to.ry = from.ry; to.rz = from.rz; to.rgx = from.rgx; to.rgy = from.rgy; to.rgz = from.rgz; to.rt = from.rt;
  to.rlen = from.rlen; to.rcd = from.rcd; to.rwho = from.rwho; to.rbit = from.rbit; to.rticks = from.rticks; to.rtap = from.rtap; to.rtear = from.rtear;
  to.boost = from.boost; to.rwait = from.rwait; to.weapon = from.weapon; to.nextWeapon = from.nextWeapon; to.switchT = from.switchT; to.ammo0 = from.ammo0; to.ammo1 = from.ammo1;
  to.ammo2 = from.ammo2; to.fireCd = from.fireCd; to.reloadT = from.reloadT; to.ads = from.ads; to.sprintT = from.sprintT; to.recP = from.recP; to.recY = from.recY;
  to.sinceShot = from.sinceShot; to.kickCd = from.kickCd; to.act = from.act; to.actT = from.actT; to.trig = from.trig; to.spray = from.spray; to.heat0 = from.heat0;
  to.heat1 = from.heat1; to.heat2 = from.heat2; to.hot = from.hot; to.jam = from.jam; to.armHurt = from.armHurt; to.legHurt = from.legHurt; to.torsoHurt = from.torsoHurt;
  to.fluid = from.fluid; to.power = from.power; to.cover = from.cover; to.peek = from.peek; to.lean = from.lean;
  to.cnx = from.cnx; to.cnz = from.cnz; to.cside = from.cside; to.csh = from.csh; to.cup = from.cup; to.cgx = from.cgx; to.cgz = from.cgz; to.cgt = from.cgt; to.scd = from.scd; to.load = from.load; to.useT = from.useT; to.haul = from.haul; to.hx = from.hx; to.hz = from.hz; to.hvx = from.hvx; to.hvz = from.hvz; to.hk = from.hk; to.charge = from.charge;
  to.chargeWait = from.chargeWait; to.magHeld = from.magHeld; to.recalling = from.recalling; to.alive = from.alive; to.respawnT = from.respawnT; to.pinned = from.pinned; to.struggle = from.struggle; to.pinGrace = from.pinGrace; to.sacHold = from.sacHold; to.powerId = from.powerId; to.powerCd = from.powerCd; to.powerFeed = from.powerFeed; to.titanT = from.titanT; to.chainT = from.chainT; to.prev = from.prev; to.rng = from.rng;
  to.mask = from.mask; to.parts = from.parts; to.gear = from.gear; to.on = from.on; to.offer = from.offer; to.seat = from.seat; to.foreign = from.foreign; to.from0 = from.from0; to.from1 = from.from1; to.junk = from.junk;
}
/** Round to what the wire carries, so a replay from a received state matches the server bit for bit. */
export function roundState(s: PlayerState): void {
  // Written out because looking fields up by name was a sixth of all server time. body.test.ts checks that none is missing.
  const f = Math.fround;
  s.x = f(s.x); s.y = f(s.y); s.z = f(s.z); s.vx = f(s.vx); s.vy = f(s.vy); s.vz = f(s.vz); s.yaw = f(s.yaw);
  s.pitch = f(s.pitch); s.move = f(s.move); s.height = f(s.height); s.eye = f(s.eye); s.grounded = f(s.grounded); s.gnx = f(s.gnx); s.gny = f(s.gny);
  s.gnz = f(s.gnz); s.crouched = f(s.crouched); s.cam = f(s.cam); s.faceYaw = f(s.faceYaw); s.stun = f(s.stun); s.coyote = f(s.coyote); s.jumpBuf = f(s.jumpBuf); s.slideCd = f(s.slideCd);
  s.fall = f(s.fall); s.landSpeed = f(s.landSpeed); s.sinceLand = f(s.sinceLand); s.sinceJump = f(s.sinceJump); s.stride = f(s.stride); s.wnx = f(s.wnx); s.wnz = f(s.wnz);
  s.wtx = f(s.wtx); s.wtz = f(s.wtz); s.wsgn = f(s.wsgn); s.wspd = f(s.wspd); s.wtime = f(s.wtime); s.wturn = f(s.wturn); s.wlock = f(s.wlock);
  s.lnx = f(s.lnx); s.lnz = f(s.lnz); s.wcoyote = f(s.wcoyote); s.mt = f(s.mt); s.mdur = f(s.mdur); s.m0x = f(s.m0x); s.m0y = f(s.m0y);
  s.m0z = f(s.m0z); s.m1x = f(s.m1x); s.m1y = f(s.m1y); s.m1z = f(s.m1z); s.mvx = f(s.mvx); s.mvz = f(s.mvz); s.rope = f(s.rope);
  s.rx = f(s.rx); s.ry = f(s.ry); s.rz = f(s.rz); s.rgx = f(s.rgx); s.rgy = f(s.rgy); s.rgz = f(s.rgz); s.rt = f(s.rt);
  s.rlen = f(s.rlen); s.rcd = f(s.rcd); s.rwho = f(s.rwho); s.rbit = f(s.rbit); s.rticks = f(s.rticks); s.rtap = f(s.rtap); s.rtear = f(s.rtear);
  s.boost = f(s.boost); s.rwait = f(s.rwait); s.weapon = f(s.weapon); s.nextWeapon = f(s.nextWeapon); s.switchT = f(s.switchT); s.ammo0 = f(s.ammo0); s.ammo1 = f(s.ammo1);
  s.ammo2 = f(s.ammo2); s.fireCd = f(s.fireCd); s.reloadT = f(s.reloadT); s.ads = f(s.ads); s.sprintT = f(s.sprintT); s.recP = f(s.recP); s.recY = f(s.recY);
  s.sinceShot = f(s.sinceShot); s.kickCd = f(s.kickCd); s.act = f(s.act); s.actT = f(s.actT); s.trig = f(s.trig); s.spray = f(s.spray); s.heat0 = f(s.heat0);
  s.heat1 = f(s.heat1); s.heat2 = f(s.heat2); s.hot = f(s.hot); s.jam = f(s.jam); s.armHurt = f(s.armHurt); s.legHurt = f(s.legHurt); s.torsoHurt = f(s.torsoHurt);
  s.fluid = f(s.fluid); s.power = f(s.power); s.cover = f(s.cover); s.peek = f(s.peek); s.lean = f(s.lean);
  s.cnx = f(s.cnx); s.cnz = f(s.cnz); s.cside = f(s.cside); s.csh = f(s.csh); s.cup = f(s.cup); s.cgx = f(s.cgx); s.cgz = f(s.cgz); s.cgt = f(s.cgt); s.scd = f(s.scd); s.load = f(s.load); s.useT = f(s.useT); s.haul = f(s.haul); s.hx = f(s.hx); s.hz = f(s.hz); s.hvx = f(s.hvx); s.hvz = f(s.hvz); s.hk = f(s.hk); s.charge = f(s.charge);
  s.chargeWait = f(s.chargeWait); s.magHeld = f(s.magHeld); s.recalling = f(s.recalling); s.alive = f(s.alive); s.respawnT = f(s.respawnT); s.pinned = f(s.pinned); s.struggle = f(s.struggle); s.pinGrace = f(s.pinGrace); s.sacHold = f(s.sacHold); s.powerId = f(s.powerId); s.powerCd = f(s.powerCd); s.powerFeed = f(s.powerFeed); s.titanT = f(s.titanT); s.chainT = f(s.chainT);
}

export interface Rules { shoot: boolean; hurt: boolean; jams: boolean; heat: boolean }

export interface PlayerEnv {
  col: Collider;
  level: Level;
  emit(type: number, s: PlayerState, value: number, x: number, y: number, z: number): void;
  /** A shot left the barrel. `seed` reproduces every pellet with `pelletDir`. */
  fire(s: PlayerState, seed: number, yaw: number, pitch: number, spread: number): void;
  /** The kick landed on a limb: `speed` is how fast it came in, `heavy` that the target does not budge. */
  sling(s: PlayerState, who: number): void;
  kick(s: PlayerState, who: number, bit: number, speed: number, heavy: boolean): void;
  /** The hook bit an enemy, or (tear) pulled the limb off. */
  spear(s: PlayerState, who: number, bit: number, tear: boolean): void;
  tap(s: PlayerState): void;
  /** Everyone else, where the acting player sees them. */
  see(): Targets;
  /** The seat this body sits in, where the acting player sees it; null when there is none any more. */
  ride(s: PlayerState): Ride | null;
  /** The tow ring of that truck, where the acting player sees it; null when there is none to hook. */
  tow?(truck: number): Ring | null;
  /** In tow and up at the tailgate: into the truck. */
  board?(s: PlayerState, truck: number): void;
  /** Dragged over the road or thrown down on it, this hard (1 is a second's worth). */
  scrape?(s: PlayerState, hard: number): void;
  /** This body's three guns, its team (0 is a machine), and the rules in force. */
  readonly guns: readonly WeaponDef[];
  readonly team: number;
  readonly rules: Rules;
  /** Optional difficulty bleed multiplier for friendly machines (default 1). */
  readonly leakScale?: number;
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

export const heatOf = (s: PlayerState): number => (s.weapon === 0 ? s.heat0 : s.weapon === 1 ? s.heat1 : s.heat2);
function setHeat(s: PlayerState, h: number): void {
  if (s.weapon === 0) s.heat0 = h;
  else if (s.weapon === 1) s.heat1 = h;
  else s.heat2 = h;
}
/** Barrels shed heat faster the hotter they are. */
const cooled = (h: number, rate: number): number => Math.max(0, h - rate * (0.35 + h) * DT);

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
  move(s, c, env);
  if (env.level.area && s.move !== Move.CARRIED && s.move !== Move.SEAT) keepIn(s, env.level.area);
}
/** Half a square and most of the rim. */
const REACH = 20 + 9;
/** A swing over the rim ends above it, not in the void behind. */
function keepIn(s: PlayerState, area: [number, number][]): void {
  let best = Infinity, x = 0, z = 0;
  for (const a of area) {
    const dx = s.x - a[0], dz = s.z - a[1];
    if (dx >= -REACH && dx <= REACH && dz >= -REACH && dz <= REACH) return;
    const nx = a[0] + Math.max(-REACH, Math.min(REACH, dx)), nz = a[1] + Math.max(-REACH, Math.min(REACH, dz)), d = (nx - s.x) ** 2 + (nz - s.z) ** 2;
    if (d < best) { best = d; x = nx; z = nz; }
  }
  if ((s.x - x) * s.vx > 0) s.vx = 0;
  if ((s.z - z) * s.vz > 0) s.vz = 0;
  s.x = x; s.z = z;
}
function move(s: PlayerState, c: Cmd, env: PlayerEnv): void {
  let pressed = c.buttons & ~s.prev;
  s.prev = c.buttons;
  s.sinceLand = Math.min(99, s.sinceLand + DT);
  s.sinceJump = Math.min(99, s.sinceJump + DT);
  s.sinceShot = Math.min(99, s.sinceShot + DT);
  s.stun = Math.max(0, s.stun - DT);

  if (!s.alive) {
    s.rope = Rope.IDLE;
    s.recalling = 0;
    s.magHeld = -1;
    s.cover = s.peek = s.lean = s.cgt = 0;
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

  // In a pod the clock of the flight runs here, so that both ends count it (see pods.ts).
  if (s.move === Move.CARRIED) { if (s.on === 63) s.mt += DT; roundState(s); return; }
  if (s.move === Move.HEAD) { rollHead(s, c, pressed, env); return; }
  if (s.move === Move.SEAT) { sit(s, c, pressed, env); return; }
  if (s.pinGrace > 0) s.pinGrace = Math.max(0, s.pinGrace - DT);
  if (s.powerCd > 0) s.powerCd = Math.max(0, s.powerCd - DT);
  if (s.titanT > 0) s.titanT = Math.max(0, s.titanT - DT);
  if (s.chainT > 0) s.chainT = Math.max(0, s.chainT - DT);
  if (s.pinned > 0) {
    // Pinned by zombies: skip movement & jumping; JUMP rising edges fill struggle, holding F (KICK) sacrifices an arm.
    s.vx = s.vy = s.vz = 0;
    s.rope = Rope.IDLE; s.cover = s.peek = s.lean = s.cgt = 0;
    const gain = s.pinned <= 1 ? 0.28 : s.pinned === 2 ? 0.14 : 0.04;
    const decay = 0.08 * s.pinned * DT;
    if (pressed & Btn.JUMP) s.struggle = Math.min(1, s.struggle + gain);
    else s.struggle = Math.max(0, s.struggle - decay);
    if ((c.buttons & (Btn.MAGNET | Btn.KICK)) && (s.mask & (LimbBit.ARM_L | LimbBit.ARM_R))) s.sacHold = Math.min(1, s.sacHold + DT / 0.55);
    else s.sacHold = 0;
    roundState(s);
    return;
  }
  s.struggle = 0; s.sacHold = 0;
  bleed(s, env);
  drain(s, env);
  // The head is off scouting: the body stands and waits, and can only call it back.
  if (machine(env.team) && !(s.mask & LimbBit.HEAD)) {
    const magnet = c.buttons & Btn.MAGNET;
    c = idle(c); c.buttons = magnet; c.yaw = s.yaw = s.faceYaw; c.pitch = s.pitch = 0; pressed &= Btn.MAGNET;
  } else s.faceYaw = s.yaw;
  // Shut down: the machine sits there until somebody helps.
  if (machine(env.team) && isDown(s)) { c = idle(c); pressed = 0; s.recalling = 0; s.magHeld = -1; }
  if (c.op === Op.LIGHT) s.gear ^= DARK;
  // One hand is on the battery and both feet stay on the ground.
  if (s.haul) {
    const b = c.buttons & ~HEAVY, { mx, mz } = c;
    c = idle(c); c.buttons = b; c.mx = mx; c.mz = mz; pressed &= ~HEAVY;
    s.hx += s.hvx * DT; s.hz += s.hvz * DT;
    if (s.cover) leaveCover(s, env);
    s.cgt = 0; s.recalling = 0; s.magHeld = -1;
    if (s.rope !== Rope.IDLE) s.rope = Rope.IDLE;
  }
  weapons(s, c, pressed, env);
  // Jumping off the rope uses up the key press.
  if (grapple(s, c, pressed, env)) pressed &= ~Btn.JUMP;
  movement(s, c, pressed, env);
  settle(s, c, env);
  magnet(s, c, pressed, env);

  if (pressed & Btn.KICK && s.kickCd <= 0 && legCount(s.mask) > 0 && s.move !== Move.MANTLE) {
    s.kickCd = COMBAT.kick.cooldown;
    env.emit(Ev.KICK, s, 0, s.x, s.y, s.z);
    kick(s, env);
  }
  s.kickCd = Math.max(0, s.kickCd - DT);

  const legs = legCount(s.mask);
  const eye = legs === 0 ? MOVE.eyeProne : isLow(s) ? (s.cover === 1 ? COVER.eye : MOVE.eyeCrouch) : MOVE.eyeStand;
  const eyeRate = s.cover === 1 && !isLow(s) ? MOVE.eyeRate * 2.8 : MOVE.eyeRate;
  s.eye += (eye - s.eye) * Math.min(1, eyeRate * DT);
  roundState(s);
}

const still: Cmd = { seq: 0, mx: 0, mz: 0, yaw: 0, pitch: 0, buttons: 0, slot: 0, op: 0, opArg: 0, drive: 0, viewTick: -1 };
function idle(c: Cmd): Cmd { still.buttons = 0; still.seq = c.seq; still.yaw = c.yaw; still.pitch = c.pitch; still.slot = c.slot; return still; }
/** Out of fluid or power. Only machines come back from it. */
export const isDown = (s: PlayerState): boolean => s.fluid <= 0 || s.power <= 0;
export const partState = (parts: number, i: number): number => (parts >>> (i * 2)) & 3;
/** 0 with plenty of fluid, 1 when nearly dry. */
export const faint = (s: PlayerState): number => clamp(1 - s.fluid / BODY.low, 0, 1);
/** How much slower wounds and weight make this body. */
const pace = (s: PlayerState): number => (1 - BODY.limp * s.legHurt) * (1 - 0.2 * s.torsoHurt) * (1 - 0.35 * faint(s)) / (1 + s.load / 150);
const sprintOf = (s: PlayerState): number => MOVE.sprintSpeed * (s.gear & Upgrade.ACTUATORS ? GEAR.sprint : 1);
const sound = (s: PlayerState): boolean => s.legHurt < 0.67;

/** What nobody does with an end of the heavy battery in the hand. */
const HEAVY = Btn.JUMP | Btn.SPRINT | Btn.SLIDE | Btn.GRAPPLE | Btn.MAGNET | Btn.COVER;
/** How fast a carrier may walk that way. Alone hardly at all; two who want the same soon walk briskly, two who do not get nowhere. */
function haulage(s: PlayerState, wx: number, wz: number, moving: boolean): number {
  if (s.haul < 2) { s.hk = 0; return CARRY.alone; }
  const v = Math.hypot(s.hvx, s.hvz), along = moving && v > 0.15 ? (wx * s.hvx + wz * s.hvz) / v : 0, sure = Math.min(1, v / 1.1);
  const want = s.haul > 2 ? CARRY.against : along >= 0 ? lerp(CARRY.start, 1, along * sure) : lerp(CARRY.start, CARRY.against, -along * sure);
  s.hk += clamp(want - s.hk, -CARRY.lapse * DT, CARRY.gather * DT);
  return CARRY.together * s.hk;
}
/** The battery between them: too far apart it pulls them together, too near it keeps them off. */
function tether(s: PlayerState): void {
  if (s.haul < 2) return;
  const dx = s.hx - s.x, dz = s.hz - s.z, d = Math.hypot(dx, dz);
  if (d < 0.05) return;
  const off = d - CARRY.span, over = Math.abs(off) - CARRY.slack;
  if (over <= 0) return;
  const nx = dx / d, nz = dz / d, sign = Math.sign(off), near = ((s.vx - s.hvx) * nx + (s.vz - s.hvz) * nz) * sign, want = Math.min(CARRY.tug, over * 4);
  if (near < want) { const k = (want - near) * 0.4 * sign; s.vx += nx * k; s.vz += nz * k; }
}

/** The battery runs down only through what costs effort, never through moving about. */
function drain(s: PlayerState, env: PlayerEnv): void {
  if (!machine(env.team) || !env.rules.hurt) return;
  let use = (s.recalling ? POWER.recall : 0) + (s.gear & SENTRY_OUT ? POWER.sentry : 0) + (s.load > 50 ? POWER.carry : 0);
  for (let i = 0; i < 6; i++) if (s.mask & (1 << i) && partState(s.parts, i) >= 2) use += BODY.robot.limb * POWER.leak;
  if (use) s.power = Math.max(0, s.power - use * DT);
}

/** In a seat: the truck does the moving, the hands are free unless they hold the wheel. */
function sit(s: PlayerState, c: Cmd, pressed: number, env: PlayerEnv): void {
  bleed(s, env); drain(s, env);
  const r = env.ride(s), off = machine(env.team) && (isDown(s) || !(s.mask & LimbBit.HEAD));
  // Seen from outside or not, a rider shoots from the seat.
  s.cam = 0;
  s.rope = Rope.IDLE; s.recalling = 0; s.magHeld = -1; s.cover = s.peek = s.lean = s.cgt = s.cup = s.crouched = 0; s.grounded = 1; s.faceYaw = s.yaw;
  if (r) {
    const p = SPOTS[r.place];
    s.eye = p.eye; s.height = p.height;
    s.x = r.x; s.y = r.y - p.eye; s.z = r.z; s.vx = r.vx; s.vy = r.vy; s.vz = r.vz;
  }
  if (c.op === Op.LIGHT && !off) s.gear ^= DARK;
  // Hands on the wheel, or the gun would point through the truck.
  if (!r || off || r.place === Seat.DRIVER || r.place >= CRADLE) { c = idle(c); c.slot = s.weapon; pressed = 0; }
  else if (!fires(r.place, aimYaw(s) - r.yaw, aimPitch(s))) { const b = c.buttons & ~(Btn.FIRE | Btn.ADS); c = idle(c); c.buttons = b; pressed &= ~Btn.FIRE; s.trig = 0; }
  if (r?.heavy) { const b = c.buttons & ~(Btn.FIRE | Btn.RELOAD); c = c === still ? c : idle(c); c.buttons = b; pressed &= ~(Btn.FIRE | Btn.RELOAD); s.trig = 0; }
  if (r?.place === Seat.GUNNER && c.slot !== 0) { const b = c.buttons; c = c === still ? c : idle(c); c.buttons = b; c.slot = 0; }
  weapons(s, c, pressed & ~Btn.SPRINT, env);
  // The mount takes most of the kick.
  if (r?.place === Seat.GUNNER) { s.recP *= 0.8; s.recY *= 0.8; }
  s.kickCd = Math.max(0, s.kickCd - DT);
  roundState(s);
}

/** A head on its own rolls slowly, hops a little, and looks about. */
function rollHead(s: PlayerState, c: Cmd, pressed: number, env: PlayerEnv): void {
  s.height = HEAD.height; s.eye = HEAD.eye;
  // Looking through a camera, it lies still.
  if (s.on) { s.vx = s.vz = 0; roundState(s); return; }
  const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw), l = Math.max(1, Math.hypot(c.mx, c.mz)), top = c.buttons & Btn.SPRINT ? HEAD.dash : HEAD.roll;
  const wx = ((c.mx * cos + c.mz * sin) / l) * top, wz = ((c.mz * cos - c.mx * sin) / l) * top, k = 1 - Math.exp(-(s.grounded ? 5 : 0.6) * DT);
  s.vx += (wx - s.vx) * k; s.vz += (wz - s.vz) * k;
  if (pressed & Btn.JUMP && s.grounded) { s.vy = HEAD.hop; s.grounded = 0; s.sinceJump = 0; }
  integrate(s, env, 1);
  s.move = Move.HEAD;
  roundState(s);
}

/** Open wounds and torn hoses drain the body. People run dry far sooner. */
function bleed(s: PlayerState, env: PlayerEnv): void {
  if ((s.parts === 0 && (s.mask & 63) === 63) || (!env.rules.hurt && machine(env.team))) return;
  const k = machine(env.team) ? BODY.robot : BODY.human;
  let rate = 0;
  // A head sent out is not a wound.
  for (let i = machine(env.team) ? 1 : 0; i < 6; i++) rate += !(s.mask & (1 << i)) ? k.gone : partState(s.parts, i) >= 2 ? (i === 1 ? k.torso : k.limb) : 0;
  if (machine(env.team)) rate *= env.leakScale ?? 1;
  s.fluid = Math.max(0, s.fluid - rate * DT);
}

// ---------------------------------------------------------------- cover

/** A place at a wall: where the body stands, and the wall's outward normal. */
export interface Spot { x: number; y: number; z: number; nx: number; nz: number; kind: number; near: boolean }
export const newSpot = (): Spot => ({ x: 0, y: 0, z: 0, nx: 0, nz: 0, kind: 0, near: false });
const spot = newSpot();
const NOBODY: Targets = { list: [], n: 0, find: () => null };
const RAYS = 16, reachOf = new Float64Array(RAYS);

/** Is there wall `far` metres into the direction against (nx, nz), `side` metres to the right of a body facing it? */
function wallAt(col: Collider, x: number, y: number, z: number, nx: number, nz: number, side: number, up: number, far: number): boolean {
  return col.sweep(x - nz * side, y + up, z + nx * side, -nx * far, 0, -nz * far, 0, 0, tr2).brush >= 0;
}
/** Make a standing place out of a point on a wall (the last trace in `tr`), if a body fits there and can get there. */
function placeAt(s: PlayerState, col: Collider, px: number, pz: number, out: Spot): boolean {
  if (tr.brush < 0 || Math.abs(tr.ny) > 0.3) return false;
  const l = Math.hypot(tr.nx, tr.nz), nx = tr.nx / l, nz = tr.nz / l, w = COVER.width + 0.03;
  let x = px + nx * COVER.gap, z = pz + nz * COVER.gap;
  // Too near an end: a little further in.
  const right = wallAt(col, x, s.y, z, nx, nz, w, COVER.top, 0.9), left = wallAt(col, x, s.y, z, nx, nz, -w, COVER.top, 0.9);
  if (!right && !left) return false;
  if (!right || !left) {
    const k = right ? w : -w;
    x -= nz * k; z += nx * k;
    if (!wallAt(col, x, s.y, z, nx, nz, w, COVER.top, 0.9) || !wallAt(col, x, s.y, z, nx, nz, -w, COVER.top, 0.9)) return false;
  }
  // The way there is free, a step up or down aside, and it has a floor.
  const r = MOVE.radius - 0.03, h = MOVE.crouchHeight, up = MOVE.stepHeight + 0.02;
  col.sweep(s.x, s.y + up + h / 2, s.z, x - s.x, 0, z - s.z, r, h / 2 - r, tr2);
  if (tr2.t < 0.98) return false;
  col.sweep(x, s.y + up + h / 2, z, 0, -up * 2, 0, r, h / 2 - r, tr2);
  if (tr2.brush < 0 || tr2.ny < 0.7) return false;
  out.x = x; out.y = s.y + up - up * 2 * tr2.t; out.z = z; out.nx = nx; out.nz = nz;
  out.kind = wallAt(col, x, out.y, z, nx, nz, 0, COVER.head, 0.9) ? 2 : 1;
  return true;
}
/** The cover a press would take: a wall close by, best the one you look or walk at, or else the one you point at. */
export function findCover(s: PlayerState, col: Collider, mx: number, mz: number, out: Spot): boolean {
  const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw), y = s.y + COVER.top, R = COVER.near + MOVE.radius;
  // Where the keys push, or else where the eyes look.
  let wx = mx * cos + mz * sin, wz = mz * cos - mx * sin;
  const wl = Math.hypot(wx, wz);
  if (wl > 0.1) { wx /= wl; wz /= wl; } else { wx = sin; wz = cos; }
  for (let i = 0; i < RAYS; i++) {
    const a = (i / RAYS) * Math.PI * 2, dx = Math.sin(a), dz = Math.cos(a);
    col.sweep(s.x, y, s.z, dx * R, 0, dz * R, 0, 0, tr);
    reachOf[i] = tr.brush < 0 ? 99 : tr.t * R - 0.9 * (dx * wx + dz * wz);
  }
  out.near = true;
  for (let n = 0; n < 5; n++) {
    let best = 0;
    for (let i = 1; i < RAYS; i++) if (reachOf[i] < reachOf[best]) best = i;
    if (reachOf[best] > 90) break;
    reachOf[best] = 99;
    const a = (best / RAYS) * Math.PI * 2, dx = Math.sin(a), dz = Math.cos(a);
    col.sweep(s.x, y, s.z, dx * R, 0, dz * R, 0, 0, tr);
    // The nearest point of that face, not the slanted one.
    const l = Math.hypot(tr.nx, tr.nz) || 1, nx = tr.nx / l, nz = tr.nz / l, d = -(dx * nx + dz * nz) * R * tr.t;
    if (d <= 0) continue;
    const hx = s.x + dx * R * tr.t, hz = s.z + dz * R * tr.t;
    col.sweep(s.x, y, s.z, -nx * (d + 0.05), 0, -nz * (d + 0.05), 0, 0, tr);
    if (tr.brush >= 0 && tr.nx * nx + tr.nz * nz > 0.9 && placeAt(s, col, s.x - nx * d, s.z - nz * d, out)) return true;
    col.sweep(s.x, y, s.z, dx * R, 0, dz * R, 0, 0, tr);
    if (placeAt(s, col, hx, hz, out)) return true;
  }
  // Further off: along the ground towards whatever is under the crosshair.
  solveAim(s, s.yaw, s.pitch, col, NOBODY, aim);
  const ax = aim.x - s.x, az = aim.z - s.z, al = Math.hypot(ax, az), fx = al > 1 ? ax / al : sin, fz = al > 1 ? az / al : cos, F = COVER.far + MOVE.radius;
  col.sweep(s.x, y, s.z, fx * F, 0, fz * F, 0, 0, tr);
  out.near = false;
  return placeAt(s, col, s.x + fx * F * tr.t, s.z + fz * F * tr.t, out);
}

function leaveCover(s: PlayerState, env: PlayerEnv): void {
  if (s.cover) env.emit(Ev.COVER, s, 0, s.x, s.y, s.z);
  s.cover = s.cgt = 0;
}

/** Metres to the wall felt by the last `feel`, and the sides one could lean out of: 1 right, 2 left. */
let gap = 0, open = 0;
/** Feel for the wall again: its face, whether it is low or high, and where it ends. False when it is gone. */
function feel(s: PlayerState, col: Collider): boolean {
  col.sweep(s.x, s.y + COVER.top, s.z, -s.cnx * 1.1, 0, -s.cnz * 1.1, 0, 0, tr);
  if (tr.brush < 0 || Math.abs(tr.ny) > 0.3) return false;
  const l = Math.hypot(tr.nx, tr.nz), nx = tr.nx / l, nz = tr.nz / l;
  if (nx * s.cnx + nz * s.cnz < 0.7) return false;
  gap = tr.t * 1.1 * (nx * s.cnx + nz * s.cnz);
  s.cnx = nx; s.cnz = nz;
  s.cover = wallAt(col, s.x, s.y, s.z, nx, nz, 0, COVER.head, 0.95) ? 2 : 1;
  open = 0;
  if (s.cover === 2) for (let k = 1; k >= -1; k -= 2) {
    if (!wallAt(col, s.x, s.y, s.z, nx, nz, k * LEAN, COVER.head, 1.4) && col.clear(s.x, s.y + COVER.head, s.z, s.x - nz * k * LEAN, s.y + COVER.head, s.z + nx * k * LEAN)) open |= k > 0 ? 1 : 2;
  }
  return true;
}

/** Running to cover and moving along it. True when it has moved the body this tick. */
function inCover(s: PlayerState, c: Cmd, pressed: number, env: PlayerEnv): boolean {
  const press = (pressed & Btn.COVER) !== 0;
  if (!s.cover && s.cgt <= 0 && !press) return false;
  const free = s.grounded === 1 && (s.move === Move.GROUND || s.move === Move.SLIDE) && legCount(s.mask) > 0 && s.rope !== Rope.ATTACHED && !(machine(env.team) && isDown(s) && !s.cover);
  if (!free) { leaveCover(s, env); return false; }
  if (press) {
    if (s.cover || s.cgt > 0) { leaveCover(s, env); return false; }
    if (!findCover(s, env.col, c.mx, c.mz, spot)) return false;
    s.cgx = spot.x; s.cgz = spot.z; s.cnx = spot.nx; s.cnz = spot.nz;
    s.cgt = 0.35 + (Math.hypot(spot.x - s.x, spot.z - s.z) / (sprintOf(s) * pace(s) * (legCount(s.mask) < 2 ? MOVE.oneLegSpeed : 1))) * 1.35;
    // Face along the wall the way you came or look.
    const vx = Math.sin(s.yaw) + s.vx * 0.3, vz = Math.cos(s.yaw) + s.vz * 0.3;
    s.cside = vz * s.cnx - vx * s.cnz < 0 ? -1 : 1;
    if (!spot.near) env.emit(Ev.COVER, s, 2, s.x, s.y, s.z);
  }
  const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw), l = Math.max(1, Math.hypot(c.mx, c.mz));
  const wx = (c.mx * cos + c.mz * sin) / l, wz = (c.mz * cos - c.mx * sin) / l, moving = Math.abs(wx) + Math.abs(wz) > 0.01;
  const out = (c.buttons & Btn.ADS) !== 0 || (s.cover === 1 && (c.buttons & Btn.FIRE) !== 0);
  s.move = Move.GROUND;

  if (s.cgt > 0) {
    const dx = s.cgx - s.x, dz = s.cgz - s.z, d = Math.hypot(dx, dz);
    s.cgt -= DT;
    if (pressed & Btn.JUMP || (moving && !press && d > 0.3 && wx * dx + wz * dz < -0.5 * d) || (s.cgt <= 0 && d > 0.3)) { leaveCover(s, env); return false; }
    if (d < 0.05 || s.cgt <= 0) {
      s.cgt = 0;
      if (!feel(s, env.col)) { s.cover = 0; return false; }
      env.emit(Ev.COVER, s, 1, s.x, s.y, s.z);
    } else {
      setHeight(s, MOVE.standHeight, env);
      s.crouched = isLow(s) ? 1 : 0;
      const top = sprintOf(s) * pace(s) * (legCount(s.mask) < 2 ? MOVE.oneLegSpeed : 1), v = Math.min(clamp(d * 14, 1.5, top), d / DT);
      const ax = (dx / d) * v - s.vx, az = (dz / d) * v - s.vz, k = Math.min(1, (110 * DT) / Math.max(1e-6, Math.hypot(ax, az)));
      s.vx += ax * k; s.vz += az * k;
      integrate(s, env, 1);
      return true;
    }
  } else if (!feel(s, env.col)) { leaveCover(s, env); return false; }

  const tx = -s.cnz, tz = s.cnx;
  if (pressed & Btn.JUMP) {
    // Over the top if it is low; otherwise an ordinary jump.
    const low = s.cover === 1;
    leaveCover(s, env);
    if (low && legCount(s.mask) === 2 && tryMantle(s, -s.cnx, -s.cnz, env, true)) { s.jumpBuf = 0; return true; }
    return false;
  }
  if (moving && !out && (wx * s.cnx + wz * s.cnz > 0.6 || (pressed & Btn.SPRINT && wx * s.cnx + wz * s.cnz > -0.6))) { leaveCover(s, env); return false; }

  setHeight(s, (s.cover === 1 && !out) || c.buttons & Btn.SLIDE || (machine(env.team) && isDown(s)) ? MOVE.crouchHeight : MOVE.standHeight, env);
  s.crouched = isLow(s) ? 1 : 0;
  let along = wx * tx + wz * tz, speed: number = s.crouched ? COVER.low : COVER.high;
  if (Math.abs(along) < 0.25) along = 0;
  if (out) {
    along = 0;
    // Nothing to lean out of here: on to the nearest edge.
    if (s.cover === 2 && !open) for (let d = 0.95; d < 2.4 && !along; d += 0.15) for (let n = 0, k = s.cside; n < 2 && !along; n++, k = -k) {
      if (!wallAt(env.col, s.x, s.y, s.z, s.cnx, s.cnz, k * d, COVER.head, 1.4)) { along = k; speed = COVER.seek; }
    }
  }
  // How much wall a body needs beside it; a high edge it keeps back from by leaning.
  const need = s.cover === 1 ? COVER.wide : COVER.width + 0.08, wall = (k: number) => wallAt(env.col, s.x, s.y, s.z, s.cnx, s.cnz, k, COVER.top, 0.95);
  if (along) {
    s.cside = along > 0 ? 1 : -1;
    // Stop where the wall does.
    if (!wall(s.cside * need)) along = 0;
  } else if (open && !(open & (s.cside > 0 ? 1 : 2))) s.cside = -s.cside;
  if (!along && s.cover === 1 && !out) {
    const right = wall(need), left = wall(-need);
    if (right !== left) { along = right ? 1 : -1; speed = 1.5; }
  }
  const want = along * speed * pace(s) * (legCount(s.mask) < 2 ? MOVE.oneLegSpeed : 1), had = s.vx * tx + s.vz * tz, go = had + clamp(want - had, -MOVE.acceleration * DT, MOVE.acceleration * DT);
  const press2 = clamp((COVER.gap - gap) * 12, -3, 3);
  s.vx = tx * go + s.cnx * press2; s.vz = tz * go + s.cnz * press2;
  integrate(s, env, 1);
  return true;
}

/** Come out to shoot, over the top or round the open side; hidden, keep a little back from the edge. */
function settle(s: PlayerState, c: Cmd, env: PlayerEnv): void {
  const step = DT / COVER.time;
  if (!s.cover) {
    if (!s.lean && !s.peek && s.csh === 1 && !s.cup) { if (s.cgt <= 0) s.cnx = s.cnz = 0; return; }
    open = 0;
  }
  const side = s.cover === 2 && open & (s.cside > 0 ? 1 : 2) ? s.cside : 0;
  const out = s.cover > 0 && (((c.buttons & Btn.ADS) !== 0 && (s.cover === 1 || side !== 0)) || (s.cover === 1 && (c.buttons & Btn.FIRE) !== 0));
  s.peek = approach(s.peek, out ? 1 : 0, step);
  s.csh = approach(s.csh, s.cover === 2 ? s.cside : 1, step);
  s.cup = approach(s.cup, s.cover === 1 && !out ? 1 : 0, step * 0.6);
  let lean = approach(s.lean, side ? (out ? side : -COVER.tuck * side) : 0, step * (out ? 1 + COVER.tuck : 1));
  if (lean !== 0) {
    const d = lean * LEAN;
    env.col.sweep(s.x, s.y + s.eye, s.z, -s.cnz * d, 0, s.cnx * d, 0.12, 0, tr);
    lean *= tr.t;
  }
  s.lean = Math.abs(lean) < 0.004 ? 0 : lean;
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
    if (Math.hypot(s.vx, s.vz) > 3) leaveCover(s, env);
    if (s.move === Move.WALLRUN) leaveWall(s, false);
    integrate(s, env, 1);
    return;
  }

  if (inCover(s, c, pressed, env)) return;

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

  if (s.rope === Rope.ATTACHED && isTowed(s.rwho) && towed(s, c, pressed, env)) return;

  const wantLow = (c.buttons & Btn.SLIDE) !== 0 || (machine(env.team) && isDown(s)), able = legs === 2 && sound(s);
  const roped = s.rope === Rope.ATTACHED;
  if (s.grounded) s.boost = 0;

  if (s.move === Move.WALLRUN) {
    if (s.jumpBuf > 0) { wallJump(s, env); integrate(s, env, 1); return; }
    if (roped) leaveWall(s, false);
    else if (runWall(s, wx, wz, moving, env)) return;
  }
  if (s.jumpBuf > 0 && s.wcoyote > 0 && !s.grounded && legs === 2) { wallJump(s, env); integrate(s, env, 1); return; }

  // One push in the air per hook, where you steer or else where you look.
  if (pressed & Btn.JUMP && s.boost && !s.grounded && s.coyote <= 0 && s.rope !== Rope.ATTACHED && s.move === Move.AIR) {
    s.boost = 0;
    s.jumpBuf = 0;
    s.vx += (moving ? wx : sin) * GRAPPLE.boost;
    s.vz += (moving ? wz : cos) * GRAPPLE.boost;
    s.vy = Math.max(s.vy, 0) + GRAPPLE.boost * 0.7;
    s.fall = 0;
    env.emit(Ev.JUMP, s, 2, s.x, s.y, s.z);
  }

  // Jump, from the ground or just after leaving it.
  if (s.jumpBuf > 0 && s.coyote > 0 && legs === 2 && !roped) {
    if (s.move === Move.SLIDE) s.slideCd = SLIDE.cooldown;
    setHeight(s, MOVE.standHeight, env);
    s.vy = MOVE.jumpSpeed * (s.gear & Upgrade.ACTUATORS && legs === 2 ? GEAR.jump : 1) * (hasLeg(s.junk, s.mask, Leg.POST) ? JUNK.postJump : 1);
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
    const sprint = (c.buttons & Btn.SPRINT) !== 0 && able && !s.crouched && s.ads < 0.05;
    let cap = legs === 0 ? MOVE.crawlSpeed : s.crouched ? MOVE.crouchSpeed : sprint ? sprintOf(s) : lerp(MOVE.walkSpeed, MOVE.adsSpeed, s.ads);
    if (legs === 1) cap *= MOVE.oneLegSpeed;
    cap *= pace(s);
    if (s.haul) cap = Math.min(cap, haulage(s, wl > 0 ? wx / wl : 0, wl > 0 ? wz / wl : 0, moving));
    const wheel = s.junk !== 0 && hasLeg(s.junk, s.mask, Leg.WHEEL);
    if (s.junk) cap *= gait(s.junk, s.mask, c.seq, moving ? s.gnx * wx + s.gnz * wz : 0);
    if (moving) {
      const dx = wx * cap - s.vx, dz = wz * cap - s.vz, d = Math.hypot(dx, dz);
      const k = Math.min(1, (MOVE.acceleration * DT) / Math.max(d, 1e-6));
      s.vx += dx * k;
      s.vz += dz * k;
    } else friction(s, MOVE.groundFriction * (wheel ? JUNK.wheelGrip : 1) * DT);
    if (s.haul) tether(s);
    // On solid ground: a climb left over from the rope is done.
    if (s.rope === Rope.IDLE) s.rt = 0;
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
    if (hl > 0.05 && s.ry > s.y + s.height * 0.5) {
      // Caught under a narrow eave: swing out around it.
      const r = MOVE.radius, half = s.height / 2, hh = half - r;
      env.col.sweep(s.x, s.y + half, s.z, 0, 0.1, 0, r - 0.02, hh, tr);
      if (tr.brush >= 0) {
        env.col.sweep(s.x, s.y + half, s.z, (hx / hl) * 0.5, 0, (hz / hl) * 0.5, r, hh, tr);
        if (vertical(tr)) {
          const ox = tr.nx * 0.35, oz = tr.nz * 0.35;
          env.col.sweep(s.x, s.y + half, s.z, ox, 0, oz, r, hh, tr);
          s.x += ox * tr.t; s.z += oz * tr.t;
          s.vy = Math.max(s.vy, 7);
        }
      }
    }
    if (legs === 2 && hl > 0.05 && s.ry > s.y && wx * hx + wz * hz >= 0 && tryMantle(s, hx / hl, hz / hl, env, true)) return;
  }
  if (legs === 2 && !roped && moving) {
    if (tryMantle(s, wx / wl, wz / wl, env)) return;
    if (able && grabWall(s, wx, wz, env)) return;
  }
  if (moving && !roped) {
    const cap = ((c.buttons & Btn.SPRINT) !== 0 && able ? sprintOf(s) : MOVE.walkSpeed) * pace(s) * (legs < 2 ? MOVE.oneLegSpeed : 1);
    const ux = wx / wl, uz = wz / wl;
    const along = s.vx * ux + s.vz * uz;
    if (along < cap) {
      const add = Math.min(MOVE.airAcceleration * DT, cap - along);
      s.vx += ux * add;
      s.vz += uz * add;
    }
  }
  const reeling = roped && (s.rt > 0 || c.mz > 0);
  integrate(s, env, reeling ? 0.55 : roped ? GRAPPLE.gravityScale : 1);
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
    // On a tight rope you skim the ground instead of landing on it.
    if ((s.rope !== Rope.ATTACHED || s.rlen > Math.hypot(s.rx - s.x, s.ry - s.y - s.height * 0.7, s.rz - s.z) + 0.05) && (hitGround || (s.vy <= 0 && ground(s, env, 0.02)))) {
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
  const keep = clamp(-(s.vx * nx + s.vz * nz) * 0.9, MANTLE.exitSpeed, MOVE.sprintSpeed);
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

export interface Hook { x: number; y: number; z: number; anchor: boolean; who: number; bit: number }
export const newHook = (): Hook => ({ x: 0, y: 0, z: 0, anchor: false, who: -1, bit: 0 });
const aimed = newAim();
const REST_LIMBS = LimbBit.ARM_L | LimbBit.ARM_R | LimbBit.LEG_L | LimbBit.LEG_R;

/**
 * Best thing to hook: the limb under the crosshair, an enemy near it, an anchor near it, then the surface under it.
 * A plate counts as the limb it covers; head and torso as the nearest arm or leg.
 */
export function findHook(s: PlayerState, col: Collider, level: Level, seen: Targets, out: Hook, tow?: (truck: number) => Ring | null): boolean {
  const ex = eyeX(s), ey = s.y + s.eye, ez = eyeZ(s), R = GRAPPLE.range;
  solveAim(s, s.yaw, s.pitch, col, seen, aimed);
  const cp = Math.cos(aimed.pitch), fx = Math.sin(aimed.yaw) * cp, fy = -Math.sin(aimed.pitch), fz = Math.cos(aimed.yaw) * cp;
  out.anchor = false;
  out.who = -1;
  // The ring of a truck driving off, before anything else near it.
  if (tow) {
    let near = Math.cos(TOW.assist);
    for (let i = 0; i < 8; i++) {
      const r = tow(i);
      if (!r) continue;
      const dx = r.x - ex, dy = r.y - ey, dz = r.z - ez, d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, dot = (dx * fx + dy * fy + dz * fz) / d;
      // From behind it, with nothing but the truck itself in the way.
      if (d > TOW.reach || dot <= near || dx * r.fx + dz * r.fz < 0 || !col.clear(ex, ey, ez, ex + dx * 0.93, ey + dy * 0.93, ez + dz * 0.93)) continue;
      near = dot; out.x = r.x; out.y = r.y; out.z = r.z; out.who = towId(i);
    }
    if (out.who < -1) { out.bit = 0; return true; }
  }
  const t = aimed.who >= 0 ? seen.find(aimed.who) : null;
  // Friends only when you point right at them.
  if (t && Math.hypot(aimed.x - ex, aimed.y - ey, aimed.z - ez) < R && grab(t, aimed.bit, aimed.x, aimed.y, aimed.z, ex, ey, ez, col, out)) return true;
  let best = Math.cos(GRAPPLE.assist), who: Target | null = null;
  for (let i = 0; i < seen.n; i++) {
    const q = seen.list[i];
    if (!q.foe) continue;
    const dx = q.x - ex, dy = q.y + q.height * 0.6 - ey, dz = q.z - ez, d = Math.sqrt(dx * dx + dy * dy + dz * dz), dot = (dx * fx + dy * fy + dz * fz) / d;
    if (d > R || dot <= best || !col.clear(ex, ey, ez, ex + dx, ey + dy, ez + dz)) continue;
    best = dot; who = q;
  }
  if (who) {
    const d = Math.hypot(who.x - ex, who.z - ez);
    if (grab(who, LimbBit.TORSO, ex + fx * d, ey + fy * d, ez + fz * d, ex, ey, ez, col, out)) return true;
  }
  best = Math.cos(GRAPPLE.assist);
  for (const a of level.anchors) {
    const dx = a[0] - ex, dy = a[1] - ey, dz = a[2] - ez, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d > R || d < 2.5) continue;
    const dot = (dx * fx + dy * fy + dz * fz) / d;
    if (dot <= best || !col.clear(ex, ey, ez, ex + dx * 0.98, ey + dy * 0.98, ez + dz * 0.98)) continue;
    best = dot;
    out.x = a[0]; out.y = a[1]; out.z = a[2];
    out.anchor = true;
  }
  if (out.anchor) return true;
  col.sweep(ex, ey, ez, fx * R, fy * R, fz * R, 0, 0, tr);
  // The floor is not worth hooking.
  if (tr.brush < 0 || tr.t * R < 2.5 || (tr.ny > 0.7 && fy < 0)) return false;
  out.x = ex + fx * R * tr.t; out.y = ey + fy * R * tr.t; out.z = ez + fz * R * tr.t;
  return true;
}
function grab(t: Target, bit: number, x: number, y: number, z: number, ex: number, ey: number, ez: number, col: Collider, out: Hook): boolean {
  bit = PARENT_LIMB[bit] ?? bit;
  if (t.move === Move.HEAD) bit = LimbBit.HEAD;
  else if (!(bit & REST_LIMBS & t.mask)) bit = nearLimb(t, x, y, z);
  limbPoint(t, bit, out);
  if (!col.clear(ex, ey, ez, out.x, out.y, out.z)) return false;
  out.who = t.id; out.bit = bit;
  return true;
}
const hook = newHook();
const limb = { x: 0, y: 0, z: 0 };

function dropRope(s: PlayerState, env: PlayerEnv): void {
  // Flying costs the winch a rest; a spear costs only the hook one.
  if (s.rope === Rope.ATTACHED) s.rcd = GRAPPLE.cooldown; else s.rcd = Math.max(s.rcd, GRAPPLE.miss);
  if (s.rwho >= 0 && s.rope !== Rope.FLYING) s.scd = GRAPPLE.spearCooldown;
  s.rope = Rope.IDLE;
  s.rwho = -1;
  env.emit(Ev.ROPE_END, s, 0, s.rx, s.ry, s.rz);
}

/** True when it used up this tick's jump press. */
function grapple(s: PlayerState, c: Cmd, pressed: number, env: PlayerEnv): boolean {
  s.rcd = Math.max(0, s.rcd - DT);
  s.scd = Math.max(0, s.scd - DT);
  const held = (c.buttons & Btn.GRAPPLE) !== 0;
  if (s.rope === Rope.IDLE) {
    if (!(pressed & Btn.GRAPPLE) || (s.rcd > 0 && s.scd > 0) || s.load > 50 || !(s.mask & LimbBit.ARM_L) || s.stun > 0 || s.move === Move.MANTLE) return false;
    if (!findHook(s, env.col, env.level, env.see(), hook, env.tow ? (i) => env.tow!(i) : undefined) || (hook.who < 0 ? s.rcd : Math.min(s.rcd, s.scd)) > 0) return false;
    s.rope = Rope.FLYING;
    s.rx = s.x; s.ry = s.y + s.eye - 0.15; s.rz = s.z;
    s.rgx = hook.x; s.rgy = hook.y; s.rgz = hook.z;
    s.rwho = hook.who; s.rbit = hook.bit;
    s.rt = s.rticks = s.rtap = s.rtear = 0;
    env.emit(Ev.ROPE_FIRE, s, Math.hypot(hook.x - s.x, hook.y - s.ry, hook.z - s.z), hook.x, hook.y, hook.z);
  } else s.rticks++;
  if (isTowed(s.rwho)) return hitched(s, pressed, env);
  // With the winch still resting the hook can only spear.
  if ((!held && s.rticks < GRAPPLE.tapTicks) || (s.rwho >= 0 && s.rcd > 0 && s.rope !== Rope.ATTACHED)) s.rtap = 1;

  const gone = !(s.mask & LimbBit.ARM_L) || s.stun > 0 || s.move === Move.MANTLE || (s.rtap > 0 && s.rwho >= 0 && s.scd > 0 && s.rope !== Rope.ATTACHED);
  if (gone || (!held && !(s.rwho >= 0 && s.rtap))) {
    const flying = s.rope === Rope.ATTACHED;
    dropRope(s, env);
    s.rt = 0;
    if (flying && !gone) s.boost = 1;
    return false;
  }

  // A hooked limb moves; follow it, and let go if it dies, comes off or gets behind cover.
  if (s.rwho >= 0) {
    const t = env.see().find(s.rwho);
    if (!t || !(t.mask & s.rbit)) { dropRope(s, env); return false; }
    limbPoint(t, s.rbit, limb);
    s.rgx = limb.x; s.rgy = limb.y; s.rgz = limb.z;
    if (s.rope !== Rope.FLYING) {
      s.rx = limb.x; s.ry = limb.y; s.rz = limb.z;
      const ey = s.y + s.eye;
      if (Math.hypot(limb.x - s.x, limb.y - ey, limb.z - s.z) > GRAPPLE.range * 1.15 || !env.col.clear(s.x, ey, s.z, limb.x, limb.y, limb.z)) { dropRope(s, env); return false; }
    }
  }

  if (s.rope === Rope.FLYING) {
    const dx = s.rgx - s.rx, dy = s.rgy - s.ry, dz = s.rgz - s.rz, d = Math.sqrt(dx * dx + dy * dy + dz * dz), step = GRAPPLE.hookSpeed * DT, k = d > step ? step / d : 1;
    env.col.sweep(s.rx, s.ry, s.rz, dx * k, dy * k, dz * k, 0, 0, tr);
    s.rx += dx * k * tr.t; s.ry += dy * k * tr.t; s.rz += dz * k * tr.t;
    if (tr.brush >= 0) {
      // Something moved into the way: scenery is as good a hold as any, but the enemy got away.
      if (s.rwho >= 0) { dropRope(s, env); return false; }
    } else if (k < 1) return false;
    env.emit(Ev.ROPE_HIT, s, s.rwho >= 0 ? 1 : 0, s.rx, s.ry, s.rz);
    if (s.rwho >= 0) { s.rope = Rope.HOOKED; env.spear(s, s.rwho, s.rbit, false); } else s.rope = Rope.ATTACHED;
    s.rlen = GRAPPLE.range * 2; s.rt = GRAPPLE.tug;
  }

  if (s.rope === Rope.HOOKED) {
    if (s.rtap) {
      s.rtear += DT;
      if (s.rtear < GRAPPLE.windup) return false;
      env.spear(s, s.rwho, s.rbit, true);
      dropRope(s, env);
      return false;
    }
    if (s.rticks < GRAPPLE.tapTicks) return false;
    s.rope = Rope.ATTACHED;
  }

  // Attached and flying.
  const dx = s.rx - s.x, dy = s.ry - s.y - s.height * 0.7, dz = s.rz - s.z;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
  const jumped = (pressed & Btn.JUMP) !== 0;
  if (jumped || dist < GRAPPLE.arrive) {
    if (!jumped) {
      const v = Math.hypot(s.vx, s.vy, s.vz), k = v > GRAPPLE.arriveSpeed ? GRAPPLE.arriveSpeed / v : 1;
      s.vx *= k; s.vy *= k; s.vz *= k;
      if (s.rwho < 0) s.rt = GRAPPLE.climbTime;
    }
    // Jumping off a friend flings them after you.
    if (jumped && s.rwho >= 0) env.sling(s, s.rwho);
    if (jumped || s.rwho < 0) s.vy += GRAPPLE.releaseHop;
    s.jumpBuf = 0;
    s.boost = 1;
    dropRope(s, env);
    return jumped;
  }
  const ux = dx / dist, uy = dy / dist, uz = dz / dist, reel = s.rt > 0 ? Math.max(1, c.mz) : Math.max(0, c.mz);
  s.rt = Math.max(0, s.rt - DT);
  if (s.grounded) {
    // Standing at the end of a slack rope one can walk; the winch lifts you off cleanly.
    if (!reel) { s.rlen = Math.min(GRAPPLE.range, Math.max(s.rlen, dist)); return false; }
    s.vy = Math.max(s.vy, 5.8);
    s.grounded = 0;
    s.sinceJump = 0;
  }
  if (s.move === Move.GROUND || s.move === Move.SLIDE) s.move = Move.AIR;
  // A and D: a small push, square to the rope, towards your own right or left.
  const flat = Math.hypot(ux, uz);
  if (c.mx !== 0 && flat > 0.05) {
    let sx = uz / flat, sz = -ux / flat;
    if (sx * Math.cos(s.yaw) - sz * Math.sin(s.yaw) < 0) { sx = -sx; sz = -sz; }
    s.vx += sx * c.mx * GRAPPLE.swing * DT; s.vz += sz * c.mx * GRAPPLE.swing * DT;
  }
  // A weight on a rope: free to swing, never further out than the rope is long.
  const toward = s.vx * ux + s.vy * uy + s.vz * uz;
  s.rlen = c.mz < 0 && !reel ? Math.min(GRAPPLE.range, Math.max(s.rlen, dist) - c.mz * GRAPPLE.letOut * DT) : Math.min(s.rlen, dist);
  let add = 0;
  if (dist >= s.rlen - 0.001) add = Math.max(0, (dist - s.rlen) * 6 - toward);
  if (reel) add = Math.max(add, Math.min(GRAPPLE.reel * reel - toward, (GRAPPLE.reelAccel - MOVE.gravity * uy) * DT));
  s.vx += ux * add; s.vy += uy * add; s.vz += uz * add;
  const v = Math.sqrt(s.vx * s.vx + s.vy * s.vy + s.vz * s.vz);
  if (v > GRAPPLE.maxSpeed) { const k = GRAPPLE.maxSpeed / v; s.vx *= k; s.vy *= k; s.vz *= k; }
  s.fall = 0;
  return false;
}

/** The hook on its way to a tow ring or on it. It holds by itself: pressing the key again lets go. */
function hitched(s: PlayerState, pressed: number, env: PlayerEnv): boolean {
  const r = env.tow?.(towTruck(s.rwho)), far = r ? Math.hypot(r.x - s.x, r.y - s.y - 1, r.z - s.z) : 99;
  if (!r || far > TOW.tears || !(s.mask & LimbBit.ARM_L) || s.stun > 0 || s.move === Move.MANTLE || s.move === Move.CARRIED) { letGo(s, env); return false; }
  s.rgx = r.x; s.rgy = r.y; s.rgz = r.z;
  if (s.rope === Rope.FLYING) {
    const dx = r.x - s.rx, dy = r.y - s.ry, dz = r.z - s.rz, d = Math.sqrt(dx * dx + dy * dy + dz * dz), step = (GRAPPLE.hookSpeed + Math.hypot(r.vx, r.vz)) * DT;
    if (d > step) {
      env.col.sweep(s.rx, s.ry, s.rz, (dx / d) * step, (dy / d) * step, (dz / d) * step, 0, 0, tr);
      // Scenery in the way; the back of the truck itself is near enough.
      if (tr.brush >= 0 && d > 2) { letGo(s, env); return false; }
      s.rx += (dx / d) * step; s.ry += (dy / d) * step; s.rz += (dz / d) * step;
      return false;
    }
    s.rope = Rope.ATTACHED; s.rlen = Math.max(TOW.start, far); s.rbit = s.rtap = s.rtear = s.rt = 0; s.rticks = 0;
    if (s.move === Move.SLIDE || s.move === Move.WALLRUN) s.move = Move.AIR;
    env.emit(Ev.ROPE_HIT, s, 0, r.x, r.y, r.z);
  }
  s.rx = r.x; s.ry = r.y; s.rz = r.z;
  if (pressed & Btn.GRAPPLE && s.rticks > 8) { letGo(s, env); return false; }
  if (far < TOW.climb && s.rticks > 20 && !s.haul) env.board?.(s, towTruck(s.rwho));
  return false;
}
/** Off the line. Fast over the ground one goes head over heels. */
function letGo(s: PlayerState, env: PlayerEnv): void {
  const held = s.rope === Rope.ATTACHED, fast = Math.hypot(s.vx, s.vz);
  s.rbit = s.rtap = s.rtear = 0; s.rwho = -1;
  dropRope(s, env);
  if (held && fast > TOW.from) { s.stun = Math.max(s.stun, Math.min(1.4, fast * 0.05)); s.vy = Math.max(s.vy, 2.5); s.grounded = 0; env.scrape?.(s, fast * 0.04); }
}
/** On the line behind a moving truck: on the feet over the road, hopping, tripping, dragged. */
function towed(s: PlayerState, c: Cmd, pressed: number, env: PlayerEnv): boolean {
  const r = env.tow?.(towTruck(s.rwho));
  if (!r) return false;
  const going = Math.hypot(r.vx, r.vz), far = Math.hypot(r.x - s.x, r.z - s.z), legs = legCount(s.mask);
  if (going < TOW.walk && Math.hypot(s.vx, s.vz) < 5) {
    // The truck stands: walk, and the line only holds one back at its end.
    s.rbit = s.rtear = s.rtap = 0;
    if (far > TOW.line) { const x = (r.x - s.x) / far, z = (r.z - s.z) / far, out = -(s.vx * x + s.vz * z); if (out > 0) { s.vx += x * out; s.vz += z * out; } }
    s.rlen = Math.max(TOW.near, Math.min(Math.max(s.rlen, far), Math.max(TOW.line, s.rlen - TOW.gather * DT)) - Math.max(0, c.mz) * TOW.reel * DT);
    return false;
  }
  const on = s.vy <= 0.5 && ground(s, env, 0.14), mat = on ? env.col.mat(tr.brush, s.x, s.z) : 'concrete';
  if (legs < 2 && !s.rbit) s.rbit = 1;
  s.move = Move.AIR; s.grounded = 0; s.crouched = s.rbit;
  if (legs > 0) setHeight(s, s.rbit ? MOVE.crouchHeight : MOVE.standHeight, env); else setHeight(s, MOVE.proneHeight, env);
  if (pressed & Btn.JUMP && on && !s.rbit) { s.vy = TOW.hop; s.sinceJump = 0; s.jumpBuf = 0; env.emit(Ev.JUMP, s, 0, s.x, s.y, s.z); }
  towPull(s, c, r, on, mat);
  if (s.rbit) {
    s.rtap += DT;
    if (on && s.rticks % TOW.scrape === 0) env.scrape?.(s, Math.min(1, going / 25) * 0.5);
    if (legs === 2 && s.rtap > TOW.up && (far < TOW.upLine || going < TOW.upSpeed || (pressed & Btn.JUMP && !TRIPPY(mat)))) { s.rbit = s.rtap = s.rtear = 0; s.vy = Math.max(s.vy, 2.4); }
  }
  const was = Math.hypot(s.vx, s.vz);
  s.rlen = Math.min(s.rlen, TOW.tears);
  integrate(s, env, 1);
  s.grounded = 0; s.fall = Math.min(s.fall, 4);
  const lost = was - Math.hypot(s.vx, s.vz);
  if (!s.rbit && (lost > TOW.bump || s.rtear >= 1)) { s.rbit = 1; s.rtap = 0; env.scrape?.(s, lost > TOW.bump ? lost * 0.07 : 0.3); env.emit(Ev.LAND, s, 9, s.x, s.y, s.z); }
  return true;
}
const TRIPPY = (m: Mat): boolean => m === 'rubble' || m === 'mud';

// ---------------------------------------------------------------- kick

const foot = { x: 0, y: 0, z: 0 };
/** Kick the nearest enemy in front. Flying in fast adds damage and shove; a target too heavy to move throws you back. */
function kick(s: PlayerState, env: PlayerEnv): void {
  const k = COMBAT.kick, seen = env.see(), flying = !s.grounded, cp = flying ? Math.cos(s.pitch) : 1;
  const fx = Math.sin(s.yaw) * cp, fy = flying ? -Math.sin(s.pitch) : 0, fz = Math.cos(s.yaw) * cp, going = Math.hypot(s.vx, s.vy, s.vz);
  let best: Target | null = null, near = 9e9, speed = 0;
  for (let i = 0; i < seen.n; i++) {
    const t = seen.list[i];
    if (!t.foe) continue;
    const dx = t.x - s.x, dy = t.y - s.y, dz = t.z - s.z, d = Math.hypot(dx, dy, dz) || 1;
    const closing = Math.max(0, ((s.vx - t.vx) * dx + (s.vy - t.vy) * dy + (s.vz - t.vz) * dz) / d);
    if (d > k.range + closing * k.reach || d > near || Math.abs(dy) > (flying ? 2.4 : 1.5)) continue;
    // In front of the view, or straight ahead of a fast flight.
    const ahead = (dx * fx + dy * fy + dz * fz) / d, along = going > k.fast ? closing / going : 0;
    if (d > 0.7 && Math.max(ahead, along) < 0.5) continue;
    if (!env.col.clear(s.x, s.y + 1, s.z, t.x, t.y + 1, t.z)) continue;
    near = d; best = t; speed = closing;
  }
  if (!best) return;
  foot.x = s.x; foot.y = s.y + 0.9; foot.z = s.z;
  const heavy = best.mass > COMBAT.bodyMass * k.heavy;
  env.kick(s, best.id, nearLimb(best, foot.x, foot.y, foot.z), speed, heavy);
  if (s.rope !== Rope.IDLE) { dropRope(s, env); s.boost = 1; }
  if (speed > k.fast) {
    // The hit takes most of your speed; a heavy target sends it back.
    const keep = heavy ? -k.bounce : 0.25;
    s.vx *= keep; s.vz *= keep;
    s.vy = heavy ? 6 : Math.max(s.vy * 0.25, 3);
    s.grounded = 0;
  }
}

// ---------------------------------------------------------------- weapons

/** Stop whatever the hands are doing. A magazine that was not seated yet goes back as it was. */
function breakOff(s: PlayerState, env: PlayerEnv): void {
  if (s.reloadT > 0) env.emit(Ev.CANCEL, s, s.weapon, s.x, s.y, s.z);
  s.reloadT = s.act = s.actT = 0;
}
/** Shells still to load with `left` seconds of the reload to go. */
const shellsLeft = (left: number, tail: number, each: number): number => Math.max(0, Math.ceil((left - tail) / each - 1e-4));

function weapons(s: PlayerState, c: Cmd, pressed: number, env: PlayerEnv): void {
  const arms = armCount(s.mask) - (s.haul ? 1 : 0), { guns, rules } = env;
  let w = guns[s.weapon], bit = 1 << s.weapon;
  // The left arm is on the rope: the right hand can still shoot, but nothing that takes two hands goes on.
  const roped = s.rope !== Rope.IDLE, busy = roped || s.move === Move.MANTLE, lone = arms === 1 || roped;
  if (!busy) { if (s.rwait) pressed |= Btn.RELOAD; s.rwait = 0; } else if (pressed & Btn.RELOAD) s.rwait = 1;

  // Recoil recovers on its own once you stop shooting, and so does your place on the path.
  const rec = s.sinceShot > 0.1 ? Math.exp(-GUN.recoilRecover * DT) : 0.985;
  s.recP *= rec;
  s.recY *= rec;
  if (s.sinceShot > 0.16) s.spray = Math.max(0, s.spray - GUN.settle * DT);
  // Leftover cooldown carries over so automatic fire keeps its true rate.
  s.fireCd = s.fireCd > 0 ? s.fireCd - DT : 0;
  // A click while loading an empty gun waits for the reload to finish.
  const loading = s.reloadT > 0 && s.act >= Act.EMPTY && s.act < Act.CLEAR;
  s.trig = pressed & Btn.FIRE ? GUN.buffer + (s.sprintT > GUN.ready ? GUN.lower : 0) : loading ? s.trig : Math.max(0, s.trig - DT);

  s.heat0 = cooled(s.heat0, guns[0].cool); s.heat1 = cooled(s.heat1, guns[1].cool); s.heat2 = cooled(s.heat2, guns[2].cool);
  if (s.hot) s.hot &= (s.heat0 > GUN.unlock ? 1 : 0) | (s.heat1 > GUN.unlock ? 2 : 0) | (s.heat2 > GUN.unlock ? 4 : 0);
  if (!rules.heat) s.hot = 0;
  if (!rules.jams) s.jam = 0;

  if (s.switchT > 0) {
    const before = s.switchT;
    s.switchT = Math.max(0, s.switchT - DT);
    if (before > GUN.switchTime / 2 && s.switchT <= GUN.switchTime / 2) { s.weapon = s.nextWeapon; s.spray = 0; w = guns[s.weapon]; bit = 1 << s.weapon; }
  } else if (c.slot !== s.weapon && guns[c.slot] && arms > 0) {
    breakOff(s, env);
    s.nextWeapon = c.slot;
    s.switchT = GUN.switchTime;
    env.emit(Ev.SWITCH, s, c.slot, s.x, s.y, s.z);
  }

  let ammo = ammoOf(s);
  const firing = (c.buttons & Btn.FIRE) !== 0, slow = hands(s.junk, s.mask) * (arms === 1 ? GUN.oneArmReload : 1) * (1 + 0.5 * s.armHurt + 0.25 * s.torsoHurt);
  if (s.reloadT > 0 && !roped) {
    const before = s.reloadT, was = before / s.actT, left = Math.max(0, before - DT), now = left / s.actT;
    s.reloadT = left;
    if (s.act >= Act.CLEAR) {
      // The stuck round flies out halfway.
      if (was > 0.4 && now <= 0.4) { s.jam &= ~bit; if (ammo > 0) setAmmo(s, --ammo); }
    } else if (w.shell) {
      const tail = (s.act >= Act.EMPTY ? w.reloadEmpty : w.reload) * slow, each = w.shell * slow, n = shellsLeft(before, tail, each) - shellsLeft(left, tail, each);
      if (n > 0) setAmmo(s, ammo = Math.min(w.mag, ammo + n));
    } else {
      const empty = s.act >= Act.EMPTY, at = 1 - (empty ? GUN.seatedEmpty : GUN.seated);
      if (was > at && now <= at) setAmmo(s, ammo = w.mag + (w.plusOne && !empty ? 1 : 0));
    }
    if (left === 0) { s.act = s.actT = 0; env.emit(Ev.RELOADED, s, s.weapon, s.x, s.y, s.z); }
    // Pulling the trigger or breaking into a run drops the job, if the gun can fire or the rounds are in.
    else if (ammo > 0 && (s.jam & bit) === 0 && (pressed & Btn.FIRE || (pressed & Btn.SPRINT && s.act < Act.CLEAR))) breakOff(s, env);
  }
  const jammed = (s.jam & bit) !== 0, full = ammo >= w.mag;
  if (s.reloadT === 0 && s.switchT === 0 && arms > 0 && !busy) {
    let act: number = Act.NONE, time = 0;
    if (jammed) { if (pressed & Btn.RELOAD) { act = Act.CLEAR; time = w.clear; } }
    else if (!full && (pressed & Btn.RELOAD || (ammo === 0 && !firing && s.fireCd <= 0))) {
      act = ammo > 0 ? Act.TACTICAL : Act.EMPTY;
      time = (ammo > 0 ? w.reload : w.reloadEmpty) + w.shell * (w.mag - ammo);
    }
    if (act) {
      s.rng = nextSeed(s.rng);
      s.act = act + Math.min(act === Act.CLEAR ? 1 : 2, Math.floor(rand(s.rng) * 3));
      s.reloadT = s.actT = time * slow;
      env.emit(Ev.RELOAD, s, s.act, s.x, s.y, s.z);
    }
  }

  const sprinting = (c.buttons & Btn.SPRINT) !== 0 && s.grounded === 1 && s.move === Move.GROUND && Math.hypot(s.vx, s.vz) > 5.5;
  const aiming = (c.buttons & Btn.ADS) !== 0 && s.reloadT === 0 && s.switchT === 0 && arms > 0 && !busy && !hasArm(s.junk, s.mask, Arm.DOOR);
  const run = sprinting && !firing && s.trig === 0 && !aiming && s.reloadT === 0 && s.switchT === 0;
  s.sprintT = approach(s.sprintT, run ? 1 : 0, DT / (run ? GUN.raise : GUN.lower));
  // The sights only come up once the gun is down from the run.
  s.ads = approach(s.ads, aiming && s.sprintT < 0.5 ? 1 : 0, DT / (w.adsTime * (1 + 0.5 * s.torsoHurt)));
  // A ruined arm or a dry body cannot hold the sights still.
  const shaky = Math.max(s.armHurt, faint(s), hasChest(s.junk, Chest.WASHER) ? JUNK.washerSway : 0);
  if (shaky > 0 && s.ads > 0.5) { s.recY += Math.cos(c.seq * 0.045) * BODY.sway * shaky * DT; s.recP += Math.sin(c.seq * 0.072) * BODY.sway * 0.6 * shaky * DT; }

  const trigger = s.trig > 0 || (w.auto && firing);
  // Behind cover the gun waits until the body has cleared the top lip or corner edge.
  const coverBlocked = s.cover > 0 && (s.peek < COVER.fire || (s.cover === 1 && s.eye < MOVE.eyeStand - 0.04) || (s.cover === 2 && Math.abs(s.lean) < 0.85));
  if (!trigger || coverBlocked || arms === 0 || (roped && !(s.mask & LimbBit.ARM_R)) || s.switchT > 0 || s.reloadT > 0 || s.move === Move.MANTLE || s.fireCd > 0 || s.sprintT > GUN.ready) return;
  if (ammo === 0 || jammed || s.hot & bit) {
    if (pressed & Btn.FIRE) env.emit(Ev.DRY, s, jammed ? 1 : s.hot & bit ? 2 : 0, s.x, s.y, s.z);
    s.trig = 0;
    return;
  }
  s.trig = 0;
  setAmmo(s, ammo - 1);
  s.fireCd += w.interval;
  s.rng = nextSeed(s.rng);
  const seed = s.rng, heat = heatOf(s);
  let spread = lerp(w.hip, w.ads, smooth(s.ads)) + heat * heat * GUN.heatSpread;
  const loose = 1 - s.ads * 0.6;
  if (!s.grounded) spread += GUN.airSpread * loose;
  spread += GUN.moveSpread * loose * clamp(Math.hypot(s.vx, s.vz) / 8, 0, 1);
  spread += 0.008 * faint(s);
  if (lone) spread *= GUN.oneArmSpread;
  solveAim(s, aimYaw(s), aimPitch(s), env.col, env.see(), aim);
  env.fire(s, seed, aim.yaw, aim.pitch, spread);
  recoil(s, w, kick0(s.junk, s.mask) * (lone ? 1.6 : 1) * (s.crouched ? 0.8 : 1) * (machine(env.team) ? GUN.robotSteady : GUN.humanSteady) * (1 + s.armHurt * GUN.hurtArm));
  s.sinceShot = 0;
  if (rules.heat) {
    setHeat(s, Math.min(1.1, heat + w.heat));
    if (heat + w.heat >= 1) { s.hot |= bit; env.emit(Ev.OVERHEAT, s, s.weapon, s.x, s.y, s.z); }
  }
  s.rng = nextSeed(s.rng);
  if (rules.jams && ammo > 1 && rand(s.rng) < w.jam * (1 + heat * heat * GUN.heatJam) * (1 + s.armHurt * GUN.hurtJam)) { s.jam |= bit; env.emit(Ev.JAM, s, s.weapon, s.x, s.y, s.z); }
}
/** One shot's kick: the gun's own path, plus a little seeded wobble. */
function recoil(s: PlayerState, w: WeaponDef, k: number): void {
  let i = Math.floor(s.spray);
  const n = w.climb.length;
  if (i >= n) i = w.loop + ((i - n) % (n - w.loop));
  s.rng = nextSeed(s.rng);
  s.recP = Math.min(0.2, s.recP + w.kickP * k * (w.climb[i] + GUN.recoilRandom * (rand(s.rng) * 2 - 1)));
  s.rng = nextSeed(s.rng);
  s.recY = clamp(s.recY + w.kickY * k * (w.drift[i] + GUN.recoilRandom * 2 * (rand(s.rng) * 2 - 1)), -0.1, 0.1);
  s.spray++;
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
