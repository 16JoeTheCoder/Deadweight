// Slice 9: The Dead — light zombie pool (ids 64..254), spatial hash grid, 6-capsule hitboxes with 16-tick rewind history,
// flow fields rebuilt on a spread schedule, leapers & pins (struggle + limb sacrifice), part/head hauling, truck clinging
// (clingLoad + shake-offs + seated shove + broken window reach), horde piles on tagged walls, spawn director, and
// data-driven abomination fusing (Yoke, Trawler, Landslide, and Slice 19's Howler and Tailgater). 60 Hz, seeded, deterministic, zero per-tick allocations.
import { isHead } from './arsenal.ts';
import type { Brush, Collider } from './collide.ts';
import { newTrace } from './collide.ts';
import { Rig } from './workshop.ts';
import { Broke, Ev, LimbBit, Move, Note, PartMode, bitIndex, onFoot } from './contracts.ts';
import { newFlareLureOut } from './flares.ts';
import { NoiseKind, newNoiseOut } from './noise.ts';
import { LOOK_MOST, Look } from './upgrades.ts';
import { clamp, nextSeed, rand, segSeg, wrapAngle } from './math.ts';
import { towId } from './tow.ts';
import { DT } from './tuning.ts';
import { LEDGES, Pane, PartBit, Seat, T, TRUCK, MODEL_Y, MODEL_Z, TRUCK_SCALE, onTruck, push, speedOf } from './truck.ts';
import type { Vehicle } from './fleet.ts';
import type { Part, Player, World } from './world.ts';

export const ZOMBIE_MIN = 64, ZOMBIE_SLOTS = 80, ZOMBIE_CAP = 60, MAX_PILES = 3, MAX_PILE_HEIGHT = 6, MAX_CLING = 11;
/** Ticks between two shoves from a seat. */
const SHOVE_EVERY = 45;
/** Places on the front of a truck: the bonnet, left and right, and the edge of the roof. Only what comes through the air lands there. */
export const BONNET_L = 8, BONNET_R = 9, ROOF_EDGE = 10;
/** The whole tailgate, taken by one Tailgater: `CLING_SLOTS` 0 to 2 are nobody else's while it holds. */
export const TAIL = 11;
const TAIL_PLACES = 0b111;
/** On the bonnet or the edge of the roof. */
export const upFront = (slot: number): boolean => slot >= BONNET_L && slot !== TAIL;
/**
 * The Howler. It stays `near` to `far` metres from the nearest truck or robot; every `every` seconds, with one of them inside `hears`, it swells for `swell`
 * and screams for `scream`. The nearest truck inside `truck` metres (else the nearest robot) then carries that noise for `noise` seconds.
 * A hit in the throat while it swells stops it for `choke` seconds; `first` is how long after it appears the first one comes.
 */
export const HOWL = { near: 18, far: 35, hears: 75, every: 9, first: 3, swell: 0.8, scream: 1.2, truck: 90, noise: 5, choke: 2.4, ram: 240 } as const;
/**
 * The Tailgater. It takes hold of a truck slower than `under` (m/s), of which it drags with `TAILED` (truck.ts), until it has taken `grip` damage since then
 * (the knot on its back counts `knot` times) or until a turn of more than `lat` g has lasted `ticks`; then it leaves the truck alone for `rest` seconds.
 * On foot, without a truck to chase, it only runs `afoot`.
 */
export const TAILGATE = { under: 18, grip: 420, knot: 2, lat: 0.62, ticks: 36, rest: 6, afoot: 10, ram: 240 } as const;
/** Seconds between two big ones the director sends itself, and how far ahead (seconds of driving, then metres on top). */
const BIG_EVERY = 80, BIG_AHEAD = 3.2, BIG_LEAST = 45;
/** What throws one off the bonnet: braking this hard (g) for this many ticks. How long one takes from blow to blow, and how far its grab turns the wheels (rad) and the truck (rad/s). */
export const CLIMBER = { brake: 0.5, ticks: 8, crash: 4, beat: 2.2, wheel: 0.22, swing: 0.16, hurt: 14 };
/** Share of a radiator that one body costs when hit at the truck's top speed (27 m/s); less when slower, by the energy of the blow. */
const BODY_COST = 0.024, BODY_AT = 27;
const ZMASK_FULL = 0x3f; // HEAD | TORSO | ARM_L | ARM_R | LEG_L | LEG_R
const HN = 16, HF = 6; // 16 ticks of rewind history: x, y, z, yaw, state, animT

export const ZKind = {
  RUNNER: 0, LEAPER: 1, YOKE: 2, TRAWLER: 3, LANDSLIDE: 4,
  /** Slice 13 Stage 5 enemies: slow heavy shambler, corrosive gasbag, frontal-armour riot, flying picker drone, pack hound. */
  SHAMBLER: 5, GASBAG: 6, RIOT: 7, PICKER: 8, HOUND: 9,
  /** Slice 19: heads round one throat that calls the dead to the truck; runners in one low body that hangs on the tailgate. */
  HOWLER: 10, TAILGATER: 11,
} as const;
/** The fused ones, by kind (0 to 15: a death tells the kind in four bits). A list, for their numbers do not lie together. */
const FUSED = new Uint8Array(16);
for (const k of [ZKind.YOKE, ZKind.TRAWLER, ZKind.LANDSLIDE, ZKind.HOWLER, ZKind.TAILGATER]) FUSED[k] = 1;
export const isAbom = (kind: number): boolean => FUSED[kind] === 1;
export const slotCostOf = (kind: number): number => (isAbom(kind) ? 4 : kind === ZKind.GASBAG || kind === ZKind.RIOT || kind === ZKind.PICKER ? 2 : 1);

export interface GasCloud {
  live: boolean;
  x: number;
  y: number;
  z: number;
  radius: number;
  ttl: number;
}
export const ZState = {
  RUN: 0, LEAP: 1, PIN: 2, CRAWL: 3, STAGGER: 4, CLIMB: 5, CLING: 6, FUSE: 7, CHARGE: 8, KNEEL: 9, DEAD: 10,
  /** On a harpoon's line, dragged along the ground: harpoon.ts moves it. */
  ROPED: 11,
  /** The Howler takes breath, and screams. */
  SWELL: 12, SCREAM: 13,
} as const;

/** Data-driven fusion & abomination definitions (Slice 9 item 17: future fusions are added here as data). */
export interface AbomDef {
  kind: number;
  name: string;
  bodies: number;
  slotCost: number;
  scale: number;
  hp: number;
  speed: number;
  accel: number;
  turnRate: number;
  weakHp: number;
  weakY: number;
  weakZ: number;
  weakR: number;
  unlockShortS: number;
  unlockLongS: number;
  pushesTruck: boolean;
  unique: boolean;
}
export const ABOM_DEFS: Record<number, AbomDef> = {
  [ZKind.YOKE]: {
    kind: ZKind.YOKE, name: 'Yoke', bodies: 2, slotCost: 4, scale: 1.15, hp: 560, speed: 6.7, accel: 8.5, turnRate: 3.4,
    weakHp: 115, weakY: 1.55, weakZ: -0.32, weakR: 0.34, unlockShortS: 600, unlockLongS: 1080, pushesTruck: false, unique: false,
  },
  [ZKind.TRAWLER]: {
    kind: ZKind.TRAWLER, name: 'Trawler', bodies: 6, slotCost: 4, scale: 1.45, hp: 1350, speed: 7.8, accel: 11.5, turnRate: 2.6,
    weakHp: 240, weakY: 1.35, weakZ: 0.72, weakR: 0.42, unlockShortS: 1140, unlockLongS: 2160, pushesTruck: true, unique: true,
  },
  [ZKind.LANDSLIDE]: {
    kind: ZKind.LANDSLIDE, name: 'Landslide', bodies: 8, slotCost: 4, scale: 1.9, hp: 2300, speed: 5.6, accel: 6.5, turnRate: 2.0,
    weakHp: 340, weakY: 2.15, weakZ: 0.25, weakR: 0.46, unlockShortS: 1500, unlockLongS: 3000, pushesTruck: true, unique: true,
  },
  [ZKind.HOWLER]: {
    kind: ZKind.HOWLER, name: 'Howler', bodies: 5, slotCost: 4, scale: 1.2, hp: 420, speed: 6.7, accel: 9, turnRate: 3.4,
    weakHp: 0, weakY: 1.8, weakZ: 0.54, weakR: 0.32, unlockShortS: 660, unlockLongS: 1200, pushesTruck: false, unique: false,
  },
  [ZKind.TAILGATER]: {
    kind: ZKind.TAILGATER, name: 'Tailgater', bodies: 3, slotCost: 4, scale: 1.1, hp: 640, speed: 19, accel: 17, turnRate: 3.6,
    weakHp: 0, weakY: 1.0, weakZ: -0.33, weakR: 0.24, unlockShortS: 740, unlockLongS: 1380, pushesTruck: false, unique: false,
  },
};
/** Their order on the road: one of the first three by how late it is, and once unlocked the last two in turn with it. */
const LADDER = [ZKind.LANDSLIDE, ZKind.TRAWLER, ZKind.YOKE] as const, EXTRAS = [ZKind.HOWLER, ZKind.TAILGATER] as const;

/** Truck-relative cling positions (tailgate & bed sides + cab side windows for reaching through broken glass). */
export const CLING_SLOTS: readonly (readonly [number, number, number, number])[] = [
  [-0.7 * TRUCK_SCALE, 0.2, -2.85 * TRUCK_SCALE, 0],
  [0.0, 0.2, -2.85 * TRUCK_SCALE, 0],
  [0.7 * TRUCK_SCALE, 0.2, -2.85 * TRUCK_SCALE, 0],
  [-1.08 * TRUCK_SCALE, 0.25, -2.1 * TRUCK_SCALE, 1],
  [1.08 * TRUCK_SCALE, 0.25, -2.1 * TRUCK_SCALE, -1],
  [-1.08 * TRUCK_SCALE, 0.25, -1.2 * TRUCK_SCALE, 1],
  [1.08 * TRUCK_SCALE, 0.25, -1.2 * TRUCK_SCALE, -1],
  [-1.08 * TRUCK_SCALE, 0.45, -0.05 * TRUCK_SCALE, 1], // driver side window reach
  [-0.42 * TRUCK_SCALE, 1.1 * TRUCK_SCALE + MODEL_Y, 1.56 * TRUCK_SCALE + MODEL_Z, 2],
  [0.42 * TRUCK_SCALE, 1.1 * TRUCK_SCALE + MODEL_Y, 1.56 * TRUCK_SCALE + MODEL_Z, 2],
  [0.42 * TRUCK_SCALE, 1.78 * TRUCK_SCALE + MODEL_Y, 0.1 * TRUCK_SCALE + MODEL_Z, 0],
  // The middle of a Tailgater, its hands over the edge of the tailgate and its feet on the road.
  [0, 0.12 + MODEL_Y, -2.62 * TRUCK_SCALE + MODEL_Z - 0.82, 0],
];

/** Tagged vertical wall segment where a horde pile may form (built identically on client & server). */
export interface WallTag {
  id: number;
  x: number; y: number; z: number;
  nx: number; nz: number;
  width: number;
  topY: number;
  dropSide: number;
}

/** Deterministically tag climbable wall segments from level/chunk brushes (identical on client & server). */
export function tagWalls(brushes: readonly Brush[]): WallTag[] {
  const out: WallTag[] = [];
  for (let i = 0; i < brushes.length; i++) {
    const b = brushes[i];
    if (!b.solid) continue;
    const h = b.hy * 2;
    if (h < 2.1 || h > 7.5) continue;
    const wX = b.hx * 2, wZ = b.hz * 2;
    // Pick wide wall faces (>= 3.5 m wide) that aren't thin poles.
    if (wX >= 3.5 && wZ <= 2.4) {
      out.push({ id: out.length, x: b.x, y: b.y - b.hy, z: b.z - b.hz, nx: 0, nz: -1, width: wX, topY: b.y + b.hy, dropSide: 1 });
      out.push({ id: out.length, x: b.x, y: b.y - b.hy, z: b.z + b.hz, nx: 0, nz: 1, width: wX, topY: b.y + b.hy, dropSide: -1 });
    } else if (wZ >= 3.5 && wX <= 2.4) {
      out.push({ id: out.length, x: b.x - b.hx, y: b.y - b.hy, z: b.z, nx: -1, nz: 0, width: wZ, topY: b.y + b.hy, dropSide: 1 });
      out.push({ id: out.length, x: b.x + b.hx, y: b.y - b.hy, z: b.z, nx: 1, nz: 0, width: wZ, topY: b.y + b.hy, dropSide: -1 });
    }
    if (out.length >= 64) break;
  }
  return out;
}

/** One active horde pile ramp against a tagged wall segment. */
export interface Pile {
  id: number;
  live: boolean;
  wallId: number;
  x: number; y: number; z: number;
  nx: number; nz: number;
  topY: number;
  height: number;
  feed: number;
  baseHp: number;
  seed: number;
  topCd: number;
  changed: number;
  /** 16-tick height history for lag-compensated hits. */
  hist: Float32Array;
}

export interface Zombie {
  /** Network id 64..143 (always >= ZOMBIE_MIN). */
  id: number;
  slot: number;
  gen: number;
  live: boolean;
  kind: number;
  state: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  yaw: number;
  mask: number;
  hp: number;
  weakHp: number;
  /** Landslide knees (2 bits) or Trawler shoulders (4 bits). */
  joints: number;
  target: number;
  pinTarget: number;
  clingTruck: number;
  clingSlot: number;
  /** Dragged robot head player id (-1 none) or hauled loose part id (-1 none). */
  haulHead: number;
  haulPart: number;
  animT: number;
  timer: number;
  leapT: number;
  staggerT: number;
  fuseT: number;
  /** Off-road sleeping horde member (wakes on noise, proximity, or gunfire). */
  asleep: boolean;
  /** Asleep on its feet: how fast it walks on, m/s, whichever way it faces. */
  march: number;
  /** Seconds before this runner can be blinded by a searchlight again (6 s immunity), or a Tailgater takes hold again. */
  blindCd: number;
  changed: number;
  /** Rewind ring: HN * HF floats [x, y, z, yaw, state, animT]. */
  hist: Float32Array;
}

/** Something bigger than the crowd that bullets can hit: the Long Haul's Giant. */
export interface Boss {
  /** Metres along the ray to its first hit, or Infinity. */
  struck(ox: number, oy: number, oz: number, nx: number, ny: number, nz: number, max: number, cast: typeof castCapsule): number;
  hurt(damage: number, by: number): void;
  /** Where the leg that was last hit is, for a spear stuck in it; false once there is none. */
  at?(out: { x: number; y: number; z: number }): boolean;
}

export interface ZombieHit {
  z: Zombie | null;
  pile: Pile | null;
  t: number;
  part: number;
  weak: boolean;
  baseZone: boolean;
}

/** Spatial grid for O(1) zombie queries (machine-gun fire, blasts, AI targeting). */
const GRID_SHIFT = 3; // 8 m cells
const GRID_BUCKETS = 256;

const tmpSeg = { t: 0 };
const tmpSpot = { x: 0, y: 0, z: 0 };
const tmpNoise = newNoiseOut();
const tmpLure = newFlareLureOut();

/** Ray segment vs capsule distance check (returns t in 0..maxT or Infinity). */
function castCapsule(
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number,
  ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number,
): number {
  const d2 = segSeg(ox, oy, oz, dx * maxT, dy * maxT, dz * maxT, ax, ay, az, bx, by, bz, tmpSeg);
  if (d2 > r * r) return Infinity;
  return clamp(tmpSeg.t, 0, 1) * maxT;
}

/** Lightweight flow field rebuilt two rows a tick, so five times a second. */
export class FlowField {
  readonly size = 24;
  readonly cell = 6;
  originX = 0; originZ = 0;
  readonly dirX: Float32Array;
  readonly dirZ: Float32Array;
  private row = 0;
  private tx = 0; private tz = 0;

  constructor() {
    const n = this.size * this.size;
    this.dirX = new Float32Array(n);
    this.dirZ = new Float32Array(n);
  }

  /** Two rows per tick toward target (tx, tz), using collider checks for simple obstacle deflection. */
  step(tx: number, tz: number, col: Collider): void {
    if (this.row === 0) {
      this.tx = tx; this.tz = tz;
      this.originX = Math.floor(tx / this.cell) * this.cell - (this.size * this.cell) * 0.5;
      this.originZ = Math.floor(tz / this.cell) * this.cell - (this.size * this.cell) * 0.5;
    }
    const end = Math.min(this.size, this.row + 2);
    // Waist height above the ground there, or a hill would count as a wall.
    const land = col as Collider & { height?: (x: number, z: number) => number };
    const waist = (x: number, z: number): number => 1.1 + (land.height ? land.height(x, z) : 0);
    for (let j = this.row; j < end; j++) {
      const wz = this.originZ + (j + 0.5) * this.cell;
      for (let i = 0; i < this.size; i++) {
        const wx = this.originX + (i + 0.5) * this.cell;
        let dx = this.tx - wx, dz = this.tz - wz;
        const d = Math.hypot(dx, dz) || 1;
        dx /= d; dz /= d;
        // Quick obstacle deflection if blocked 3 m ahead at waist height.
        const wy = d > 4 ? waist(wx, wz) : 0;
        if (d > 4 && !col.clear(wx, wy, wz, wx + dx * 3.5, waist(wx + dx * 3.5, wz + dz * 3.5), wz + dz * 3.5)) {
          // Rotate 60° toward clearer side.
          const lx = -dz, lz = dx;
          const leftClear = col.clear(wx, wy, wz, wx + lx * 3.5, waist(wx + lx * 3.5, wz + lz * 3.5), wz + lz * 3.5);
          dx = leftClear ? lx : -lx;
          dz = leftClear ? lz : -lz;
        }
        const k = j * this.size + i;
        this.dirX[k] = dx; this.dirZ[k] = dz;
      }
    }
    this.row = end >= this.size ? 0 : end;
  }

  sample(x: number, z: number, out: { x: number; z: number }): boolean {
    const i = Math.floor((x - this.originX) / this.cell), j = Math.floor((z - this.originZ) / this.cell);
    if (i < 0 || i >= this.size || j < 0 || j >= this.size) return false;
    const k = j * this.size + i;
    out.x = this.dirX[k]; out.z = this.dirZ[k];
    return out.x !== 0 || out.z !== 0;
  }

  shift(dx: number, dz: number): void { this.originX += dx; this.originZ += dz; this.tx += dx; this.tz += dz; }
}

export class Horde {
  readonly w: World;
  readonly list: Zombie[] = [];
  readonly piles: Pile[] = [];
  readonly clouds: GasCloud[] = [];
  walls: WallTag[] = [];
  readonly flow = new FlowField();

  /** Spawn director state. */
  enabled = true;
  directorOn = true;
  cap = ZOMBIE_CAP;
  intensity = 0.25;
  phase: 'build' | 'peak' | 'breather' = 'build';
  phaseT = 0;
  runSeconds = 0;
  nestsBurned = 0;
  longTrip = false;
  /** True during forced set pieces / Home Gate holdout (disables sleeping spawns and quiet hiding). */
  inSetPiece = false;
  nestPos = { x: 0, y: 0, z: -60 };

  /** Conservation & telemetry counters (verified by Gate 1 tests). */
  totalSpawned = 0;
  totalKilled = 0;
  totalAbsorbed = 0;
  totalFromPiles = 0;
  totalPins = 0;
  totalFusions = 0;

  private seed: number;
  private readonly buckets: Int16Array[] = Array.from({ length: GRID_BUCKETS }, () => new Int16Array(16));
  private readonly bucketLen = new Uint8Array(GRID_BUCKETS);
  private readonly lastLeapAt = new Float64Array(64).fill(-99);
  private readonly truckLatG = new Float32Array(8);
  private readonly shovedAt = new Int32Array(64).fill(-9999);
  private readonly truckLatTicks = new Uint8Array(8);
  private readonly truckBrakeTicks = new Uint8Array(8);
  private readonly truckPrevVx = new Float32Array(8);
  private readonly truckPrevVz = new Float32Array(8);
  /** Turns in a row hard enough to shake a Tailgater off, by truck. */
  private readonly truckTailTicks = new Uint8Array(8);
  /** Seconds a scream still clings to a truck, and to a robot by its id. */
  private readonly calledTruck = new Float32Array(8); private readonly calledMan = new Float32Array(64);
  private bigCd = BIG_EVERY / 2; private bigTurn = 0;
  private readonly killMarks: { x: number; z: number; t: number }[] = [];
  private streamCd = 6;
  private streamIndex = 0;
  private readonly flowDir = { x: 0, z: 0 };
  readonly hit: ZombieHit = { z: null, pile: null, t: 9, part: 0, weak: false, baseZone: false };
  boss: Boss | null = null;
  private bossHit = false;

  constructor(w: World, seed = 1) {
    this.w = w;
    this.seed = nextSeed(seed ^ 0xdeadbeef);
    for (let i = 0; i < ZOMBIE_SLOTS; i++) {
      this.list.push({
        id: ZOMBIE_MIN + i, slot: i, gen: 0, live: false, kind: ZKind.RUNNER, state: ZState.DEAD,
        x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, mask: ZMASK_FULL, hp: 85, weakHp: 0, joints: 0,
        target: -1, pinTarget: -1, clingTruck: -1, clingSlot: -1, haulHead: -1, haulPart: -1,
        animT: 0, timer: 0, leapT: 0, staggerT: 0, fuseT: 0, asleep: false, march: 0, blindCd: 0, changed: 0, hist: new Float32Array(HN * HF),
      });
    }
    for (let i = 0; i < MAX_PILES; i++) {
      this.piles.push({
        id: i, live: false, wallId: -1, x: 0, y: 0, z: 0, nx: 0, nz: 1, topY: 3, height: 0,
        feed: 0, baseHp: 180, seed: 1 + i * 97, topCd: 0, changed: 0, hist: new Float32Array(HN),
      });
    }
    this.walls = tagWalls(w.level.brushes);
  }

  private rnd(): number { this.seed = nextSeed(this.seed); return rand(this.seed); }

  /** Weighted count of live zombies (abominations count as 4 slots; specials 2; runners/shamblers/hounds 1). */
  get weight(): number {
    let n = 0;
    for (let i = 0; i < ZOMBIE_SLOTS; i++) {
      const z = this.list[i];
      if (!z.live) continue;
      n += slotCostOf(z.kind);
    }
    return n;
  }

  get aliveCount(): number {
    let n = 0;
    for (let i = 0; i < ZOMBIE_SLOTS; i++) if (this.list[i].live) n++;
    return n;
  }

  /** Spawn a zombie or abomination into a free slot (returns null if at cap). */
  spawn(x: number, y: number, zPos: number, kind: number = ZKind.RUNNER, yaw = 0, ignoreCap = false, asleep = false): Zombie | null {
    const cost = slotCostOf(kind);
    if (!ignoreCap && this.weight + cost > this.cap) return null;
    const def = ABOM_DEFS[kind];
    if (def?.unique) {
      for (let i = 0; i < ZOMBIE_SLOTS; i++) {
        const o = this.list[i];
        if (o.live && (o.kind === ZKind.TRAWLER || o.kind === ZKind.LANDSLIDE)) return null;
      }
    }
    let z: Zombie | null = null;
    for (let i = 0; i < ZOMBIE_SLOTS; i++) if (!this.list[i].live) { z = this.list[i]; break; }
    if (!z) return null;
    z.gen = (z.gen + 1) & 255;
    this.prey[z.slot] = this.wheels[z.slot] = undefined;
    z.live = true;
    z.kind = kind;
    z.state = ZState.RUN;
    z.x = x; z.y = kind === ZKind.PICKER ? y + 2.6 : y; z.z = zPos;
    z.vx = z.vy = z.vz = 0;
    z.yaw = yaw;
    z.mask = ZMASK_FULL;
    z.hp = def ? def.hp
      : kind === ZKind.LEAPER ? 110
      : kind === ZKind.SHAMBLER ? 260
      : kind === ZKind.GASBAG ? 140
      : kind === ZKind.RIOT ? 220
      : kind === ZKind.PICKER ? 100
      : kind === ZKind.HOUND ? 90
      : 130;
    z.weakHp = def ? def.weakHp : 0;
    z.joints = kind === ZKind.TRAWLER ? 0xf : kind === ZKind.LANDSLIDE ? 0x3 : 0;
    z.target = -1; z.pinTarget = -1; z.clingTruck = -1; z.clingSlot = -1;
    z.haulHead = -1; z.haulPart = -1;
    z.animT = (z.slot * 0.37) % 1;
    z.timer = kind === ZKind.HOWLER ? HOWL.every - HOWL.first : 0; z.leapT = 0; z.staggerT = 0; z.fuseT = 0;
    z.asleep = asleep && !isAbom(kind) && kind !== ZKind.PICKER;
    z.march = 0;
    z.blindCd = 0;
    z.changed = this.w.tick;
    for (let k = 0; k < HN; k++) this.recordHist(z, k);
    this.totalSpawned++;
    return z;
  }

  /** Shift everything on a floating-origin rebase. */
  shift(dx: number, dz: number): void {
    for (let i = 0; i < ZOMBIE_SLOTS; i++) {
      const z = this.list[i];
      if (!z.live) continue;
      z.x += dx; z.z += dz;
      for (let k = 0; k < HN; k++) { z.hist[k * HF] += dx; z.hist[k * HF + 2] += dz; }
    }
    for (const p of this.piles) if (p.live) { p.x += dx; p.z += dz; }
    for (const c of this.clouds) if (c.live) { c.x += dx; c.z += dz; }
    for (const w of this.walls) { w.x += dx; w.z += dz; }
    for (const m of this.killMarks) { m.x += dx; m.z += dz; }
    this.nestPos.x += dx; this.nestPos.z += dz;
    this.flow.shift(dx, dz);
  }

  /** Clear all live zombies and piles. */
  clear(): void {
    for (const z of this.list) { z.live = false; z.state = ZState.DEAD; z.pinTarget = -1; z.clingTruck = -1; }
    for (const p of this.piles) { p.live = false; p.height = 0; p.feed = 0; }
    this.clouds.length = 0;
    for (const pl of this.w.players) { pl.s.pinned = 0; pl.s.struggle = 0; }
    for (const v of this.w.fleet.list) v.s[T.CLING] = v.s[T.TAIL] = 0;
    this.calledTruck.fill(0); this.calledMan.fill(0);
    this.killMarks.length = 0;
  }

  private recordHist(z: Zombie, k: number): void {
    const o = k * HF;
    z.hist[o] = z.x; z.hist[o + 1] = z.y; z.hist[o + 2] = z.z;
    z.hist[o + 3] = z.yaw; z.hist[o + 4] = z.state; z.hist[o + 5] = z.animT;
  }

  private hashCell(cx: number, cz: number): number {
    return ((Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663)) >>> 0) & (GRID_BUCKETS - 1);
  }

  private rebuildGrid(): void {
    this.bucketLen.fill(0);
    for (let i = 0; i < ZOMBIE_SLOTS; i++) {
      const z = this.list[i];
      if (!z.live) continue;
      const b = this.hashCell(Math.floor(z.x) >> GRID_SHIFT, Math.floor(z.z) >> GRID_SHIFT);
      const len = this.bucketLen[b];
      if (len < 16) { this.buckets[b][len] = i; this.bucketLen[b] = len + 1; }
    }
  }

  // ---------------------------------------------------------------- main 60 Hz step

  tick(): void {
    if (!this.enabled) return;
    const { w } = this;
    this.runSeconds += DT;
    const histIdx = w.tick % HN;

    // 1. Update flow field toward lead player/truck (two rows a tick).
    const lead = this.leadTarget();
    if (lead) this.flow.step(lead.x, lead.z, w.col);

    // 2. Check pinned players for struggle breakout or F-hold limb sacrifice.
    this.tickPinnedPlayers();

    // 3. Measure truck lateral acceleration for shake-offs, reset cling counts, and check seated shoves.
    this.tickTrucks();

    // 3b. What a Howler has called out sounds from the truck or the robot it was screamed at.
    this.tickCalls();

    // 4. Rebuild spatial grid.
    this.rebuildGrid();

    // 5. Step every live zombie (near every tick, far spread every 3 ticks for steering).
    const farBeat = w.tick % 3;
    for (let i = 0; i < ZOMBIE_SLOTS; i++) {
      const z = this.list[i];
      if (!z.live) continue;
      this.stepZombie(z, i % 3 === farBeat);
      this.recordHist(z, histIdx);
    }

    // 6. Step horde piles (top spawning + height history) and corrosive gas clouds.
    this.tickPiles(histIdx);
    this.tickClouds();

    // 7. Spawn director (3–5 staggered streams, intensity cycles, recycling far zombies).
    if (this.directorOn && lead) this.tickDirector(lead.x, lead.z);

    // 8. Prune old kill marks (> 18 s).
    for (let i = this.killMarks.length - 1; i >= 0; i--) {
      if (this.runSeconds - this.killMarks[i].t > 18) this.killMarks.splice(i, 1);
    }
  }

  private leadTarget(): { x: number; y: number; z: number } | null {
    for (const v of this.w.fleet.list) if (v.live && !v.s[T.DEAD] && v.kind < 4) return { x: v.s[T.X], y: v.s[T.Y], z: v.s[T.Z] };
    const p = this.w.players.find((q) => q.team === 0 && q.s.alive);
    return p ? { x: p.s.x, y: p.s.y, z: p.s.z } : null;
  }

  private tickPinnedPlayers(): void {
    const { w } = this;
    for (const p of w.players) {
      if (!p.s.alive || p.team !== 0) { p.s.pinned = 0; continue; }
      let count = 0;
      for (let i = 0; i < ZOMBIE_SLOTS; i++) {
        const z = this.list[i];
        if (z.live && z.state === ZState.PIN && z.pinTarget === p.id) count++;
      }
      p.s.pinned = Math.min(3, count);
      if (count === 0) continue;

      // Struggle bar full -> push all pinning zombies off with 3 s grace!
      if (p.s.struggle >= 1) {
        this.releasePin(p, false);
        continue;
      }
      // Limb sacrifice (holding F / Btn.KICK for 0.55 s while pinned) -> blow off an arm & burst free!
      if (p.s.sacHold >= 1) {
        const arm = (p.s.mask & LimbBit.ARM_L) ? LimbBit.ARM_L : (p.s.mask & LimbBit.ARM_R) ? LimbBit.ARM_R : 0;
        if (arm) {
          w.sever(p, arm, 0, 3, 0);
          this.releasePin(p, true);
        }
      }
    }
  }

  private releasePin(p: Player, blast: boolean): void {
    p.s.pinned = 0;
    p.s.struggle = 0;
    p.s.sacHold = 0;
    p.s.pinGrace = 3.0;
    for (let i = 0; i < ZOMBIE_SLOTS; i++) {
      const z = this.list[i];
      if (!z.live || z.state !== ZState.PIN || z.pinTarget !== p.id) continue;
      z.pinTarget = -1;
      z.state = ZState.STAGGER;
      z.staggerT = blast ? 1.8 : 1.1;
      const a = (i * 2.1) % (Math.PI * 2);
      z.vx = Math.sin(a) * (blast ? 7 : 3.5);
      z.vz = Math.cos(a) * (blast ? 7 : 3.5);
      if (blast) this.hurtZombie(z, 45, LimbBit.TORSO, p.id, false);
      z.changed = this.w.tick;
    }
  }

  private tickTrucks(): void {
    const { w } = this;
    for (const v of w.fleet.list) {
      if (!v.live) continue;
      const id = v.id;
      // Lateral acceleration check (> 0.5 g = 4.9 m/s² for 10 ticks shakes off clinging zombies!).
      const dvx = (v.s[T.VX] - this.truckPrevVx[id]) / DT;
      const dvz = (v.s[T.VZ] - this.truckPrevVz[id]) / DT;
      this.truckPrevVx[id] = v.s[T.VX];
      this.truckPrevVz[id] = v.s[T.VZ];
      // Braking hard, or running into something, throws off whatever kneels on the bonnet.
      const brakeG = -(dvx * v.axes[6] + dvz * v.axes[8]) * Math.sign(speedOf(v.s)) / 9.81;
      this.truckBrakeTicks[id] = brakeG > CLIMBER.crash ? CLIMBER.ticks : brakeG > CLIMBER.brake ? this.truckBrakeTicks[id] + 1 : 0;
      const pitched = this.truckBrakeTicks[id] >= CLIMBER.ticks;
      const latA = Math.abs(dvx * v.axes[0] + dvz * v.axes[2]) + Math.abs(v.s[T.WY]) * Math.abs(speedOf(v.s)) * 0.45;
      this.truckLatG[id] = latA / 9.81;
      if (this.truckLatG[id] > 0.5) this.truckLatTicks[id] = Math.min(30, this.truckLatTicks[id] + 1);
      else this.truckLatTicks[id] = 0;
      this.truckTailTicks[id] = this.truckLatG[id] > TAILGATE.lat ? this.truckTailTicks[id] + 1 : 0;
      const swung = this.truckTailTicks[id] >= TAILGATE.ticks; let tail = 0;

      // Count clinging zombies on this truck and apply shake-off if lateral G held >= 10 ticks.
      let cling = 0;
      const shakeOff = this.truckLatTicks[id] >= 10; let off = 0;
      for (let i = 0; i < ZOMBIE_SLOTS; i++) {
        const z = this.list[i];
        if (!z.live || z.state !== ZState.CLING || z.clingTruck !== id) continue;
        if (z.clingSlot === TAIL) {
          if (swung || v.s[T.DEAD]) { this.unhand(z, v, (dvx * v.axes[0] + dvz * v.axes[2] > 0 ? -1 : 1) * 7); off++; } else tail = 1;
        } else if (shakeOff || v.s[T.DEAD]) {
          z.clingTruck = -1; z.clingSlot = -1;
          z.state = ZState.STAGGER; z.staggerT = 1.4;
          const side = (i & 1 ? 1 : -1);
          z.vx = v.s[T.VX] * 0.5 + v.axes[0] * side * 6;
          z.vz = v.s[T.VZ] * 0.5 + v.axes[2] * side * 6;
          z.changed = w.tick; off++;
        } else if (pitched && upFront(z.clingSlot)) {
          z.clingTruck = -1; z.clingSlot = -1; z.state = ZState.STAGGER; z.staggerT = 1.8;
          z.vx = v.s[T.VX] + v.axes[6] * 7; z.vz = v.s[T.VZ] + v.axes[8] * 7; z.vy = 2.5;
          z.changed = w.tick; off++;
        } else cling++;
      }
      if (shakeOff) this.truckLatTicks[id] = 0;
      if (off && v.kind < 4 && !v.s[T.DEAD]) w.event(Ev.RIG, 255, v.id, Rig.SHAKEN, off, v.s[T.X], v.s[T.Y] + 1, v.s[T.Z], 0, 0);
      // Server sets clingLoad on this tick; shared stepTruck applies drag purely from s[T.CLING]!
      if (v.s[T.CLING] !== cling) { v.s[T.CLING] = cling; v.touched = w.tick; }
      if (v.s[T.TAIL] !== tail) { v.s[T.TAIL] = tail; v.touched = v.changed = w.tick; }

      // Stage 4 item 12: Passenger roof searchlight (70 m cone) blinds Runners for 1.2 s (6 s immunity per runner).
      if (v.s[T.SEARCH] > 0 && !v.s[T.DEAD]) {
        onTruck(v.s, v.axes, 0.45 * TRUCK_SCALE, 1.8 * TRUCK_SCALE - TRUCK.stand, 0.1 * TRUCK_SCALE, tmpSpot);
        const syaw = v.s[T.SYAW], spitch = v.s[T.SPITCH], cp = Math.cos(spitch);
        const bx = Math.sin(syaw) * cp, by = -Math.sin(spitch), bz = Math.cos(syaw) * cp;
        const ox = tmpSpot.x, oy = tmpSpot.y, oz = tmpSpot.z;
        for (let i = 0; i < ZOMBIE_SLOTS; i++) {
          const z = this.list[i];
          if (!z.live || z.kind !== ZKind.RUNNER || z.blindCd > 0) continue;
          if (z.state === ZState.CLING || z.state === ZState.PIN || z.state === ZState.STAGGER || z.state === ZState.DEAD) continue;
          const dx = z.x - ox, dy = (z.y + 1.1) - oy, dz = z.z - oz;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < 0.25 || d2 > 4900) continue; // 70 m max range
          const dot = (dx * bx + dy * by + dz * bz) / Math.sqrt(d2);
          if (dot >= 0.97) { // ~14° half-angle cone
            z.asleep = false;
            z.state = ZState.STAGGER;
            z.staggerT = 1.2;
            z.blindCd = 6.0;
            z.vx *= 0.2; z.vz *= 0.2;
            z.changed = w.tick;
          }
        }
      }
    }
  }

  /** Somebody comes through on a rope: the dead in the way are hurt and thrown aside. 0 nobody met, 1 some, 2 one too big to move. */
  plough(x: number, y: number, z0: number, vx: number, vz: number, damage: number, by: number): number {
    let met = 0;
    for (const z of this.list) {
      if (!z.live || z.state === ZState.DEAD || z.state === ZState.STAGGER || z.state === ZState.CLING || Math.abs(z.y - y) > 1.8) continue;
      const big = z.kind >= ZKind.YOKE, d2 = (z.x - x) ** 2 + (z.z - z0) ** 2;
      if (d2 > (big ? 2.6 : 1.4)) continue;
      if (big) { this.hurtZombie(z, damage * 2, LimbBit.TORSO, by, false); return 2; }
      z.asleep = false; z.state = ZState.STAGGER; z.staggerT = 1.6; z.vx = vx * 0.5; z.vz = vz * 0.5; z.vy = 2.2; z.changed = this.w.tick; met = 1;
      this.hurtZombie(z, damage, LimbBit.TORSO, by, false);
    }
    return met;
  }

  /** Something heavy tumbles through here at this speed: whoever it meets goes down. How many. */
  bowl(x: number, y: number, z0: number, vx: number, vz: number): number {
    let hit = 0;
    for (const z of this.list) {
      if (!z.live || z.kind >= ZKind.YOKE || z.state === ZState.STAGGER || z.state === ZState.ROPED || z.state === ZState.CLING || z.state === ZState.DEAD || Math.abs(z.y - y) > 1.8 || (z.x - x) ** 2 + (z.z - z0) ** 2 > 1.3) continue;
      z.state = ZState.STAGGER; z.staggerT = 1.8; z.asleep = false; z.vx = vx * 0.55; z.vz = vz * 0.55; z.vy = 2; z.changed = this.w.tick; hit++;
    }
    return hit;
  }

  /** Somebody in a seat kicks: the nearest one hanging on within reach lets go. Nobody in the cab can kick through the windscreen. */
  shove(p: Player, v: Vehicle, seat: number): boolean {
    const { w } = this;
    if (w.tick - this.shovedAt[p.id] < SHOVE_EVERY) return false;
    let best = 9, who: Zombie | null = null;
    for (const z of this.list) {
      if (!z.live || z.state !== ZState.CLING || z.clingTruck !== v.id || (seat <= Seat.PASSENGER && upFront(z.clingSlot))) continue;
      const d = (z.x - p.s.x) ** 2 + (z.z - p.s.z) ** 2;
      if (d < best) { best = d; who = z; }
    }
    if (!who) return false;
    this.shovedAt[p.id] = w.tick;
    // Too heavy to be kicked off: it only hurts.
    if (who.clingSlot === TAIL) { this.hurtZombie(who, 40, LimbBit.HEAD, p.id, false); return true; }
    who.clingTruck = who.clingSlot = -1; who.state = ZState.STAGGER; who.staggerT = 1.5; who.changed = w.tick;
    who.vx = v.s[T.VX] * 0.3 + Math.sin(p.s.yaw) * 6; who.vz = v.s[T.VZ] * 0.3 + Math.cos(p.s.yaw) * 6;
    w.event(Ev.RIG, p.id, v.id, Rig.SHAKEN, 1, who.x, who.y + 1, who.z, 0, 0);
    return true;
  }

  /** Stage 4 item 13: Shock cage discharge — throws every zombie clinging to `v` (or pressed against its cab) 3–5 m outward and staggers them. */
  shockTruck(v: Vehicle): number {
    const { w } = this, tx = v.s[T.X], tz = v.s[T.Z], reach = 3.4 * TRUCK_SCALE, reach2 = reach * reach;
    let hit = 0;
    for (let i = 0; i < ZOMBIE_SLOTS; i++) {
      const z = this.list[i];
      if (!z.live || z.state === ZState.DEAD) continue;
      const clinging = z.state === ZState.CLING && z.clingTruck === v.id;
      const dx = z.x - tx, dz = z.z - tz, d2 = dx * dx + dz * dz;
      if (!clinging && d2 > reach2) continue;
      const d = Math.sqrt(d2) || 1;
      const nx = d > 0.05 ? dx / d : (i & 1 ? 1 : -1), nz = d > 0.05 ? dz / d : 0;
      const throwSpeed = 8.5 + (i % 3) * 1.1; // carries ~3.5–5 m while decaying at 0.88/tick
      z.asleep = false;
      z.clingTruck = -1; z.clingSlot = -1;
      if (z.state === ZState.PIN) z.pinTarget = -1;
      z.state = ZState.STAGGER;
      z.staggerT = 1.6;
      z.x += nx * 0.85; z.z += nz * 0.85;
      z.vx = nx * throwSpeed;
      z.vz = nz * throwSpeed;
      z.vy = 2.6;
      z.changed = w.tick;
      hit++;
    }
    if (v.s[T.CLING] !== 0) { v.s[T.CLING] = 0; v.touched = w.tick; }
    if (v.s[T.TAIL] !== 0) { v.s[T.TAIL] = 0; v.touched = v.changed = w.tick; }
    return hit;
  }

  private stepZombie(z: Zombie, fullThink: boolean): void {
    const { w } = this;
    z.animT += DT * (z.state === ZState.RUN ? 1.35 : 1.0);
    if (z.state === ZState.ROPED) return;
    if (z.blindCd > 0) z.blindCd = Math.max(0, z.blindCd - DT);

    // 1. Stagger or Kneel (Landslide weak-point window).
    if (z.state === ZState.STAGGER || z.state === ZState.KNEEL) {
      z.staggerT -= DT;
      z.x += z.vx * DT; z.z += z.vz * DT;
      z.vx *= 0.88; z.vz *= 0.88;
      z.y = this.groundY(z.x, z.z, z.y);
      if (z.staggerT <= 0) {
        z.state = this.hasLegs(z) ? ZState.RUN : ZState.CRAWL;
        if (z.kind === ZKind.LANDSLIDE) z.joints = 0x3;
        // However it was thrown off, it needs a while before it dares again.
        if (z.kind === ZKind.TAILGATER) z.blindCd = TAILGATE.rest;
        z.changed = w.tick;
      }
      return;
    }

    // 2. Pinning a player.
    if (z.state === ZState.PIN) {
      const target = w.byId(z.pinTarget);
      if (!target || !target.s.alive || target.s.move === Move.SEAT) {
        z.pinTarget = -1; z.state = this.hasLegs(z) ? ZState.RUN : ZState.CRAWL; z.changed = w.tick;
        return;
      }
      const a = z.slot * 1.9;
      z.x = target.s.x + Math.cos(a) * 0.45;
      z.z = target.s.z + Math.sin(a) * 0.45;
      z.y = target.s.y;
      z.yaw = Math.atan2(target.s.x - z.x, target.s.z - z.z);
      z.timer += DT;
      // Losing the pin tears off a limb after 6.5 s and grants 3 s pin immunity!
      if (z.timer >= 6.5) {
        const limbs = [LimbBit.ARM_L, LimbBit.ARM_R, LimbBit.LEG_L, LimbBit.LEG_R].filter((b) => (target.s.mask & b) !== 0);
        if (limbs.length) w.sever(target, limbs[z.slot % limbs.length], 0, 2, 0);
        else w.damage(target, z.id, LimbBit.TORSO, 45, target.s.x, target.s.y + 0.9, target.s.z, 0, 1, 0, 0);
        this.releasePin(target, false);
      }
      return;
    }

    // 3. Clinging to a truck.
    if (z.state === ZState.CLING) {
      const v = w.fleet.list[z.clingTruck];
      if (!v || !v.live || v.s[T.DEAD]) {
        z.clingTruck = -1; z.clingSlot = -1; z.state = ZState.RUN; z.changed = w.tick;
        return;
      }
      const slot = CLING_SLOTS[z.clingSlot % CLING_SLOTS.length];
      onTruck(v.s, v.axes, slot[0], slot[1], slot[2], tmpSpot);
      z.x = tmpSpot.x; z.y = tmpSpot.y; z.z = tmpSpot.z;
      z.vx = v.s[T.VX]; z.vy = v.s[T.VY]; z.vz = v.s[T.VZ];
      z.yaw = Math.atan2(v.axes[6], v.axes[8]) + (upFront(z.clingSlot) ? slot[3] * Math.PI / 2 : 0);
      z.timer += DT;
      // It only drags; the truck's own step does that (T.TAIL).
      if (z.clingSlot === TAIL) return;
      if (z.clingSlot === BONNET_L || z.clingSlot === BONNET_R) { this.atScreen(z, v); return; }
      // Over 4 clinging zombies, reaching through a broken side window, OR reaching through a missing cab door hurts riders!
      const windowReach = z.clingSlot === 7 && (v.glass[Pane.LEFT] === 3 || v.glass[Pane.RIGHT] === 3);
      const lost = v.s[T.LOST];
      const doorReachL = (lost & PartBit.DOOR_L) !== 0 && slot[0] < -0.5;
      const doorReachR = (lost & PartBit.DOOR_R) !== 0 && slot[0] > 0.5;
      const doorReach = doorReachL || doorReachR;
      if ((v.s[T.CLING] > 4 || windowReach || doorReach) && z.timer >= 1.6) {
        z.timer = 0;
        // Bonnet/cab clingers also swipe and damage headlights one at a time.
        if (z.clingSlot === 7) this.chipLamp(v, 0.18);
        const speed = Math.abs(speedOf(v.s));
        const onlyDoor = doorReach && v.s[T.CLING] <= 4 && !windowReach;
        // Find nearest seated rider on this truck (missing DOOR_L exposes driver, missing DOOR_R exposes passenger).
        for (let k = 0; k < v.seats.length; k++) {
          const pid = v.seats[k];
          if (pid < 0) continue;
          const rider = w.byId(pid);
          if (!rider || !rider.s.alive) continue;
          if (onlyDoor) {
            if (doorReachL && k !== Seat.DRIVER && !(doorReachR && k === Seat.PASSENGER)) continue;
            if (!doorReachL && doorReachR && k !== Seat.PASSENGER) continue;
          } else if (windowReach && k > Seat.PASSENGER) continue;
          // Drag out of seat ONLY when the truck is stopped!
          if (speed < 1.2 && k !== Seat.GUNNER) {
            w.fleet.leave(rider, true);
            if (this.tryPin(z, rider)) {
              rider.s.y = Math.fround(this.groundY(rider.s.x, rider.s.z, rider.s.y));
              rider.s.move = Move.GROUND; rider.s.grounded = 1; rider.s.vy = 0;
            }
            z.clingTruck = -1; z.clingSlot = -1;
            break;
          }
          const hitLimb = k === Seat.PASSENGER ? LimbBit.ARM_R : LimbBit.ARM_L;
          w.damage(rider, z.id, hitLimb, 26, rider.s.x, rider.s.y + 1, rider.s.z, 0, 0.2, 0, 0);
          break;
        }
      }
      return;
    }

    // 4. Leaping arc (0.35 s wind-up, then ballistic arc resolved on landing).
    if (z.state === ZState.LEAP) {
      z.leapT += DT;
      if (z.leapT < 0.35) {
        // Wind-up crouch before launch
        return;
      }
      z.vy -= 14.5 * DT;
      z.x += z.vx * DT; z.y += z.vy * DT; z.z += z.vz * DT;
      const gy = this.groundY(z.x, z.z, z.y);
      const target = w.byId(z.target);
      if (target && target.s.alive && onFoot(target.s.move) && Math.hypot(target.s.x - z.x, target.s.z - z.z) < 1.35 && Math.abs(target.s.y - z.y) < 1.6) {
        if (this.tryPin(z, target)) return;
      }
      if (z.y <= gy) {
        z.y = gy; z.vx = z.vy = z.vz = 0;
        z.state = this.hasLegs(z) ? ZState.RUN : ZState.CRAWL;
        z.changed = w.tick;
      }
      return;
    }

    // 5. Fusing into an abomination (thrashing for 3.5 s; taking damage interrupts!).
    if (z.state === ZState.FUSE) {
      z.fuseT += DT;
      if (z.fuseT >= 3.5) {
        this.completeFusion(z);
      }
      return;
    }

    // 6. Trawler committed charge (telegraphed 0.9 s roar, then charges straight into trucks/players!).
    if (z.state === ZState.CHARGE) {
      z.timer += DT;
      if (z.timer < 0.9) return; // Telegraph roar & dust
      const sp = 14.5;
      z.vx = Math.sin(z.yaw) * sp; z.vz = Math.cos(z.yaw) * sp;
      z.x += z.vx * DT; z.z += z.vz * DT;
      z.y = this.groundY(z.x, z.z, z.y);
      // Trawler pushes trucks!
      for (const v of w.fleet.list) {
        if (!v.live || v.s[T.DEAD]) continue;
        if (Math.hypot(v.s[T.X] - z.x, v.s[T.Z] - z.z) < 3.4 * TRUCK_SCALE) {
          push(v.s, 0, 0.2, 0, z.vx * 550, 1200, z.vz * 550);
          w.fleet.dent(v, 0, 0.3, 2.0, -Math.sin(z.yaw), 0, -Math.cos(z.yaw), 26_000);
          v.touched = w.tick;
          z.state = ZState.STAGGER; z.staggerT = 1.6; z.vx = -z.vx * 0.2; z.vz = -z.vz * 0.2;
          z.changed = w.tick;
          return;
        }
      }
      if (z.timer > 2.8) { z.state = ZState.RUN; z.timer = 0; z.changed = w.tick; }
      return;
    }

    // 6b. A Howler takes breath, then screams.
    if (z.state === ZState.SWELL || z.state === ZState.SCREAM) { this.howling(z); return; }

    // 7. Hauling a grabbed robot head or loose robot part toward the nest!
    if (z.haulHead >= 0) {
      const head = w.byId(z.haulHead);
      if (!head || !head.s.alive || head.s.move !== Move.HEAD) { z.haulHead = -1; }
      else {
        this.steerToward(z, this.nestPos.x, this.nestPos.z, 5.2);
        // Grabbed robot head stays Move.HEAD with head.s.on === 0, placed at zombie's hand each tick!
        head.s.on = 0;
        head.s.x = z.x + Math.sin(z.yaw) * 0.45;
        head.s.y = z.y + 1.05;
        head.s.z = z.z + Math.cos(z.yaw) * 0.45;
        head.s.vx = z.vx; head.s.vy = 0; head.s.vz = z.vz;
        return;
      }
    }
    if (z.haulPart >= 0) {
      const part = w.parts[z.haulPart];
      if (!part || !part.live || part.mode !== PartMode.HAULED) { z.haulPart = -1; }
      else {
        this.steerToward(z, this.nestPos.x, this.nestPos.z, z.kind === ZKind.PICKER ? 9.5 : 5.6);
        if (z.kind === ZKind.PICKER) z.y = this.groundY(z.x, z.z, z.y) + 2.6;
        part.x = z.x + Math.sin(z.yaw) * 0.4;
        part.y = z.kind === ZKind.PICKER ? z.y - 0.7 : z.y + 1.1;
        part.z = z.z + Math.cos(z.yaw) * 0.4;
        part.changed = w.tick;
        return;
      }
    }

    // 8. Normal pursuit (RUN / CRAWL): pick nearest target, steer, check wall pile / truck cling / leap / melee / fusion.
    const def = ABOM_DEFS[z.kind];
    // Whom to go for is thought over every fourth tick, in turn by number and never by load; a choice that has died or sat down is dropped at once.
    const think = (w.tick + z.slot) % 4 === 0;
    let targetPlayer = this.prey[z.slot], targetTruck = this.wheels[z.slot];
    if (think || targetPlayer === undefined || (targetPlayer && (!targetPlayer.s.alive || targetPlayer.s.move === Move.SEAT))) targetPlayer = this.prey[z.slot] = this.nearestFriendly(z.x, z.z);
    if (think || targetTruck === undefined || (targetTruck && (!targetTruck.live || targetTruck.s[T.DEAD]))) targetTruck = this.wheels[z.slot] = this.nearestFriendlyTruck(z.x, z.z);
    if (w.workshop) {
      if (targetTruck && w.workshop.hidden(z.x, z.z, targetTruck.s[T.X], targetTruck.s[T.Z])) targetTruck = null;
      if (targetPlayer && w.workshop.hidden(z.x, z.z, targetPlayer.s.x, targetPlayer.s.z)) targetPlayer = null;
    }
    const dPlayer = targetPlayer ? Math.hypot(targetPlayer.s.x - z.x, targetPlayer.s.z - z.z) : 1e9;
    const dTruck = targetTruck ? Math.hypot(targetTruck.s[T.X] - z.x, targetTruck.s[T.Z] - z.z) : 1e9;
    const near = Math.min(dPlayer, dTruck) < 42;
    if (z.kind >= ZKind.HOWLER && targetTruck && dTruck < 3.2 * TRUCK_SCALE && this.rammed(z, targetTruck)) return;
    if (z.kind === ZKind.HOWLER) { this.howler(z, targetPlayer, targetTruck, dPlayer, dTruck); return; }
    if (z.kind === ZKind.TAILGATER && targetTruck && dTruck < dPlayer + 25) { this.tailgater(z, targetTruck, dTruck); return; }

    // Stage 3 item 10b: Sleeping off-road hordes stay quiet until noise reaches them, someone approaches within 16 m, or they are shot.
    if (z.asleep) {
      const near = z.march ? 6 : 16;
      if (dPlayer < near || dTruck < near) {
        z.asleep = false; z.changed = w.tick;
      } else if (w.noiseField.wakes(z.x, z.z, z.march ? 45 : 10)) {
        z.asleep = false;
        w.noiseField.query(z.x, z.z, tmpNoise);
        if (tmpNoise.heard) z.yaw = Math.atan2(tmpNoise.x - z.x, tmpNoise.z - z.z);
        z.changed = w.tick;
      } else {
        if (z.march) this.steerDir(z, Math.sin(z.yaw), Math.cos(z.yaw), z.march, 6, 2); else z.vx = z.vz = 0;
        return;
      }
    }

    if ((z.kind === ZKind.PICKER || (think && (near || fullThink))) && (z.mask & (LimbBit.ARM_L | LimbBit.ARM_R))) {
      // Grab loose robot head or part if passing right by one (runners and flying pickers).
      if (z.kind === ZKind.RUNNER || z.kind === ZKind.PICKER) {
        if (this.tryGrabLoose(z)) return;
      }
    }
    if (think && (near || fullThink)) {
      // Check fusion near a recent kill (runners only).
      if (z.kind === ZKind.RUNNER && this.tryStartFusion(z)) return;
    }

    // Decide goal (player vs truck).
    let gx = z.x, gz = z.z;
    if (targetTruck && dTruck < dPlayer + 6) {
      gx = targetTruck.s[T.X]; gz = targetTruck.s[T.Z];
      // Truck interaction: runners hit by moving truck take fatal/heavy damage; slow/close runners cling!
      const ts = targetTruck.s, tv = Math.hypot(ts[T.VX], ts[T.VZ]);
      // Run to where it will be, not to where it is.
      if (tv > 3 && dTruck > 7) { const lead = Math.min(3, dTruck / (tv + 6)); gx += ts[T.VX] * lead; gz += ts[T.VZ] * lead; }
      if (dTruck < 3.2 * TRUCK_SCALE) {
        const a = targetTruck.axes, ox = z.x - ts[T.X], oz = z.z - ts[T.Z], sp = Math.abs(speedOf(ts));
        // Along and across the truck: only what its moving end runs into is hit; from the sides they jump on.
        const along = (ox * a[6] + oz * a[8]) * (speedOf(ts) < 0 ? -1 : 1), across = Math.abs(ox * a[0] + oz * a[2]);
        // Raised bonnet during bonnet-up repair (`T.BONNET === 2`) OR ram plough held high (`T.PLOUGH === 2`) on a stopped truck blocks frontal zombie approach!
        if ((ts[T.BONNET] === 2 || ts[T.PLOUGH] === 2) && sp < 2.0 && ox * a[6] + oz * a[8] > 0.9 * TRUCK_SCALE && across < 1.65 * TRUCK_SCALE) {
          z.state = ZState.STAGGER; z.staggerT = 0.55; z.vx = a[6] * 2.5; z.vz = a[8] * 2.5; z.changed = w.tick;
          return;
        }
        const struck = sp > 6.5 && across < 1.05 * TRUCK_SCALE && along > 1.2 * TRUCK_SCALE && along < 2.75 * TRUCK_SCALE + sp * DT;
        if (!isAbom(z.kind)) {
          // A leaper meets it in the air and may land on it, whatever its speed.
          if (z.kind === ZKind.LEAPER && sp < 30 && struck && targetTruck.s[T.CLING] < MAX_CLING && this.rnd() < 0.4 && this.tryCling(z, targetTruck, true)) { this.crack(targetTruck, 1); return; }
          if (struck && z.kind !== ZKind.PICKER) {
            // Ram plough Low (`T.PLOUGH === 1`) scoops bodies up & over the bonnet and halves radiator damage!
            const ploughLow = ts[T.PLOUGH] === 1;
            this.blow(Math.atan2(ts[T.VX], ts[T.VZ]), Math.min(ploughLow ? 18 : 14, sp * (ploughLow ? 0.9 : 0.7)));
            if (ploughLow) z.vy = Math.max(z.vy, 7.5);
            this.hurtZombie(z, 200, LimbBit.TORSO, -1, false);
            // Every body at speed costs the front of the truck something: driving round a pack is cheaper than through it.
            // Missing front bumper increases frontal ram radiator damage x1.8; low plough halves it.
            if (sp > 10) {
              const noBumper = (ts[T.LOST] & PartBit.BUMPER) !== 0 ? 1.8 : 1;
              const ploughMult = ploughLow ? 0.5 : 1;
              w.fleet.setPart(targetTruck, Broke.RADIATOR, Math.min(1, w.fleet.state(targetTruck, Broke.RADIATOR) + BODY_COST * noBumper * ploughMult * Math.min(1.5, (sp / BODY_AT) ** 2)));
              if (!ploughLow && this.rnd() < 0.14) this.chipLamp(targetTruck, 0.22);
              ts[T.VX] *= ploughLow ? 0.992 : 0.985; ts[T.VZ] *= ploughLow ? 0.992 : 0.985;
              if (!ploughLow && this.rnd() < 0.08) this.crack(targetTruck, 2);
            }
            return;
          }
          // Swiping at the front of a stopped truck chips headlights too.
          if (sp < 2 && ox * a[6] + oz * a[8] > 1.4 * TRUCK_SCALE && across < 1.3 * TRUCK_SCALE && z.timer >= 1.4) {
            z.timer = 0; this.chipLamp(targetTruck, 0.2);
          }
          if (sp < 13 && z.kind <= ZKind.LEAPER && across < 1.5 * TRUCK_SCALE && targetTruck.s[T.CLING] < MAX_CLING && this.tryCling(z, targetTruck)) return;
        } else if (z.kind === ZKind.LANDSLIDE && z.timer > 2.0) {
          // Landslide overhead arm slam pushes the truck!
          z.timer = 0;
          const dx = (targetTruck.s[T.X] - z.x) / (dTruck || 1), dz = (targetTruck.s[T.Z] - z.z) / (dTruck || 1);
          push(targetTruck.s, 0, 0.3, 0, dx * 6800, 2200, dz * 6800);
          w.fleet.dent(targetTruck, 0, 0.4, 0, -dx, 0, -dz, 32_000);
          targetTruck.touched = w.tick;
        }
      }
      // Trawler initiates telegraphed charge at 10..26 m!
      if (z.kind === ZKind.TRAWLER && dTruck > 9 && dTruck < 26 && z.timer > 5) {
        z.yaw = Math.atan2(gx - z.x, gz - z.z);
        z.state = ZState.CHARGE; z.timer = 0; z.changed = w.tick;
        w.event(Ev.NOTE, z.id, 0, Note.HUNTERS, 0, z.x, z.y + 1.5, z.z, 0, 0);
        return;
      }
    } else if (targetPlayer) {
      gx = targetPlayer.s.x; gz = targetPlayer.s.z;
      z.target = targetPlayer.id;
      // Leaper wind-up at 4..9 m when target is on foot and pin-eligible!
      if (z.kind === ZKind.LEAPER && this.hasLegs(z) && onFoot(targetPlayer.s.move) && dPlayer > 3.5 && dPlayer < 9.5 && targetPlayer.s.pinned < 3 && targetPlayer.s.pinGrace <= 0 && this.runSeconds - this.lastLeapAt[targetPlayer.id] >= 1.5) {
        this.lastLeapAt[targetPlayer.id] = this.runSeconds;
        z.yaw = Math.atan2(gx - z.x, gz - z.z);
        z.vx = Math.sin(z.yaw) * 13.5; z.vz = Math.cos(z.yaw) * 13.5; z.vy = 5.2;
        z.state = ZState.LEAP; z.leapT = 0; z.changed = w.tick;
        w.event(Ev.NOTE, z.id, targetPlayer.id, Note.WAVE, 0, z.x, z.y + 1.2, z.z, 0, 0);
        return;
      }
      // Melee bite / slam (armless runners still bite; hounds aim for legs!).
      // Raised bonnet during bonnet-up repair (`T.BONNET === 2`) blocks frontal zombie attacks on mechanics at the engine bay!
      const reach = def ? 2.1 * def.scale : z.kind === ZKind.HOUND ? 1.65 : 1.45;
      if (dPlayer < reach && z.kind !== ZKind.PICKER && z.timer >= (def ? 1.2 : z.kind === ZKind.SHAMBLER ? 1.1 : z.kind === ZKind.HOUND ? 0.6 : 0.78)) {
        z.timer = 0;
        if (this.bonnetBlocked(z, targetPlayer)) {
          z.state = ZState.STAGGER; z.staggerT = 0.55; z.vx = -Math.sin(z.yaw) * 2.5; z.vz = -Math.cos(z.yaw) * 2.5; z.changed = w.tick;
          return;
        }
        const dmg = z.kind === ZKind.LANDSLIDE ? 75 : z.kind === ZKind.TRAWLER ? 58 : z.kind === ZKind.YOKE ? 46 : z.kind === ZKind.TAILGATER ? 34 : z.kind === ZKind.SHAMBLER ? 38 : z.kind === ZKind.HOUND ? 20 : 24;
        const limb = z.kind === ZKind.HOUND ? ((z.slot & 1) ? LimbBit.LEG_L : LimbBit.LEG_R) : LimbBit.TORSO;
        w.damage(targetPlayer, z.id, limb, dmg, targetPlayer.s.x, targetPlayer.s.y + (z.kind === ZKind.HOUND ? 0.4 : 1.0), targetPlayer.s.z, Math.sin(z.yaw), 0.2, Math.cos(z.yaw), def ? 4.5 : 1.1);
      }
    }

    z.timer += DT;
    // Check if runner ran into a tagged wall segment blocking its path -> join horde pile!
    if (z.kind === ZKind.RUNNER && this.hasLegs(z) && this.walls.length > 0 && this.tryJoinPile(z, gx, gz)) return;

    // Picker seeks loose limbs / heads first; hovers at +2.6 m above ground.
    if (z.kind === ZKind.PICKER) {
      let lx = gx, lz = gz, best = 40;
      for (let i = 0; i < w.parts.length; i++) {
        const pt = w.parts[i];
        if (!pt.live || pt.mode !== PartMode.LOOSE) continue;
        const d = Math.hypot(pt.x - z.x, pt.z - z.z);
        if (d < best) { best = d; lx = pt.x; lz = pt.z; }
      }
      this.steerToward(z, lx, lz, 9.5, 12, 4.6);
      // It drops onto the front of a truck that comes past under it.
      if (targetTruck && z.haulPart < 0 && z.haulHead < 0 && dTruck < 3.4 * TRUCK_SCALE && think) {
        const ts = targetTruck.s, a = targetTruck.axes;
        if (speedOf(ts) > 3 && (z.x - ts[T.X]) * a[6] + (z.z - ts[T.Z]) * a[8] > 0 && this.rnd() < 0.35 && this.tryCling(z, targetTruck, true)) return;
      }
      z.y = this.groundY(z.x, z.z, z.y) + 2.6 + Math.sin(z.animT * 3.5) * 0.2;
      return;
    }

    // Hound circles slightly as a pack around target before biting legs.
    if (z.kind === ZKind.HOUND && targetPlayer && dPlayer < 10 && dPlayer > 2.2) {
      const ang = Math.atan2(gx - z.x, gz - z.z) + ((z.slot & 1) ? 0.55 : -0.55);
      this.steerDir(z, Math.sin(ang), Math.cos(ang), 10.2, 13, 5.2);
      return;
    }

    // Steer with flow field when far, direct when close.
    const crippled = z.kind === ZKind.TRAWLER ? (1 - 0.14 * (4 - this.popcount4(z.joints))) : 1;
    const baseSpeed = def ? def.speed * crippled
      : z.kind === ZKind.SHAMBLER ? 3.1
      : z.kind === ZKind.GASBAG ? 4.2
      : z.kind === ZKind.RIOT ? 5.2
      : z.kind === ZKind.HOUND ? 10.2
      : 8.5;
    const maxSpeed = !this.hasLegs(z) ? 2.6 : z.kind === ZKind.TAILGATER ? TAILGATE.afoot : baseSpeed;

    // Stage 3 item 10c: Lit road flares away from the truck lure Runners directly via steerToward (not a second flow field).
    if (z.kind === ZKind.RUNNER) {
      const refTx = targetTruck ? targetTruck.s[T.X] : targetPlayer ? targetPlayer.s.x : 1e9;
      const refTz = targetTruck ? targetTruck.s[T.Z] : targetPlayer ? targetPlayer.s.z : 1e9;
      if (w.flares.nearestLure(z.x, z.z, refTx, refTz, tmpLure).found) {
        if (tmpLure.dist > 1.8) this.steerToward(z, tmpLure.x, tmpLure.z, maxSpeed, 9, 4.2);
        else { const a = z.animT * 1.6 + z.slot; this.steerDir(z, Math.sin(a), Math.cos(a), maxSpeed * 0.35, 6, 3.0); }
        return;
      }
    }

    // Stage 3 item 10d: Quiet hiding — outside set pieces, wandering groups > 18 m away may walk past a silent, stopped, lights-off truck.
    if (!this.inSetPiece && targetTruck && dTruck > 18 && dPlayer > 18) {
      const ts = targetTruck.s;
      const quiet = w.noiseField.isQuiet(targetTruck.id, Math.hypot(ts[T.VX], ts[T.VZ]), !ts[T.STALL] && ts[T.GAS] > 0.05, ts[T.SEARCH] > 0);
      if (quiet && !w.noiseField.query(z.x, z.z, tmpNoise).heard) {
        const wa = (z.slot * 1.17) % (Math.PI * 2);
        this.steerDir(z, Math.sin(wa), Math.cos(wa), maxSpeed * 0.35, 4, 2.0);
        return;
      }
    }

    // Stage 3 item 10b: Noise pulls zombies within its radius straight toward the loud source.
    if (Math.min(dPlayer, dTruck) > 8 && w.noiseField.query(z.x, z.z, tmpNoise).heard && tmpNoise.loudness >= 18) {
      this.steerToward(z, tmpNoise.x, tmpNoise.z, maxSpeed, def ? def.accel : 9, def ? def.turnRate : 4.2);
      return;
    }

    if (!near && this.flow.sample(z.x, z.z, this.flowDir)) {
      this.steerDir(z, this.flowDir.x, this.flowDir.z, maxSpeed, def ? def.accel : 9, def ? def.turnRate : 3.8);
    } else {
      this.steerToward(z, gx, gz, maxSpeed, def ? def.accel : 9, def ? def.turnRate : 3.8);
    }
  }

  private popcount4(n: number): number { return ((n & 1) + ((n >> 1) & 1) + ((n >> 2) & 1) + ((n >> 3) & 1)); }
  private hasLegs(z: Zombie): boolean { return (z.mask & (LimbBit.LEG_L | LimbBit.LEG_R)) !== 0; }

  private steerToward(z: Zombie, gx: number, gz: number, maxSpeed: number, accel = 9, turnRate = 3.8): void {
    const dx = gx - z.x, dz = gz - z.z, d = Math.hypot(dx, dz);
    if (d < 0.2) return;
    this.steerDir(z, dx / d, dz / d, maxSpeed, accel, turnRate);
  }

  private steerDir(z: Zombie, dx: number, dz: number, maxSpeed: number, accel: number, turnRate: number): void {
    const wantYaw = Math.atan2(dx, dz);
    const diff = wrapAngle(wantYaw - z.yaw);
    z.yaw = wrapAngle(z.yaw + clamp(diff, -turnRate * DT, turnRate * DT));
    // Wide turns slow slightly so corners/mantles/slides break contact cleanly.
    const corner = Math.max(0.45, Math.cos(clamp(diff, -1.2, 1.2)));
    const targetVx = Math.sin(z.yaw) * maxSpeed * corner;
    const targetVz = Math.cos(z.yaw) * maxSpeed * corner;
    const step = accel * DT;
    z.vx += clamp(targetVx - z.vx, -step, step);
    z.vz += clamp(targetVz - z.vz, -step, step);
    let mx = z.vx * DT, mz = z.vz * DT;
    // Walls stop them too: looked for every other tick, two ticks ahead, and every tick while against one.
    const slot = z.id - 64;
    if (((this.w.tick + z.id) & 1) === 0 || this.against[slot]) {
      const t = this.w.col.sweep(z.x, z.y + 1.05, z.z, mx * 2, 0, mz * 2, 0.32, 0.4, this.wall);
      this.against[slot] = t.t < 1 ? 1 : 0;
      if (t.t < 1) { const into = z.vx * t.nx + z.vz * t.nz; if (into < 0) { z.vx -= into * t.nx; z.vz -= into * t.nz; } mx = z.vx * DT; mz = z.vz * DT; if (t.stuck) { mx += t.nx * 0.02; mz += t.nz * 0.02; } }
    }
    z.x += mx; z.z += mz;
    z.y = this.groundY(z.x, z.z, z.y);
  }
  private readonly prey: (Player | null | undefined)[] = Array(ZOMBIE_SLOTS).fill(undefined); private readonly wheels: (Vehicle | null | undefined)[] = Array(ZOMBIE_SLOTS).fill(undefined);
  private readonly wall = newTrace(); private readonly against = new Uint8Array(ZOMBIE_SLOTS);

  private groundY(x: number, z: number, curY: number): number {
    const land = this.w.col as Collider & { height?: (x: number, z: number) => number };
    if (typeof land.height === 'function') return land.height(x, z);
    return Math.max(0, curY * 0.85);
  }

  private tryPin(z: Zombie, p: Player): boolean {
    if (p.s.pinned >= 3 || p.s.pinGrace > 0 || p.s.titanT > 0) return false;
    z.state = ZState.PIN;
    z.pinTarget = p.id;
    z.timer = 0;
    z.vx = z.vy = z.vz = 0;
    p.s.pinned = Math.min(3, p.s.pinned + 1);
    p.s.struggle = Math.max(0, p.s.struggle - 0.25);
    z.changed = this.w.tick;
    this.totalPins++;
    return true;
  }

  /** True if a raised steel bonnet (`T.BONNET === 2`) or high ram plough (`T.PLOUGH === 2`, stopped) shields `p` at the engine bay from a frontal attack by `z`. */
  private bonnetBlocked(z: Zombie, p: Player): boolean {
    const list = this.w.fleet.list, K = TRUCK_SCALE;
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      if (!v.live || v.s[T.DEAD]) continue;
      const shield = v.s[T.BONNET] === 2 || (v.s[T.PLOUGH] === 2 && Math.hypot(v.s[T.VX], v.s[T.VZ]) < 2.0);
      if (!shield) continue;
      const a = v.axes, px = p.s.x - v.s[T.X], pz = p.s.z - v.s[T.Z];
      if (px * px + pz * pz > 25 * K * K) continue;
      const pLx = px * a[0] + pz * a[2], pLz = px * a[6] + pz * a[8];
      if (Math.abs(pLx) > 1.75 * K || pLz < 0.35 * K || pLz > 3.5 * K) continue;
      const fromFront = (z.x - p.s.x) * a[6] + (z.z - p.s.z) * a[8];
      if (fromFront > 0.15) return true;
    }
    return false;
  }

  /** Chip one headlight's health (alternating / targeting whichever still works) and break its glass pane at 0. */
  private chipLamp(v: Vehicle, dmg: number): void {
    const s = v.s;
    const left = s[T.LAMP_L] > 0 && (s[T.LAMP_R] <= 0 || (this.w.tick & 1) === 0);
    const slot = left ? T.LAMP_L : T.LAMP_R, pane = left ? Pane.LAMP_L : Pane.LAMP_R;
    if (s[slot] <= 0) return;
    s[slot] = Math.max(0, s[slot] - dmg);
    v.changed = v.touched = this.w.tick;
    if (s[slot] <= 0) this.w.fleet.breakPane(v, pane, 3);
  }

  /** Put one at this place on a truck. For tests. */
  hang(v: Vehicle, slot: number, kind: number = slot === TAIL ? ZKind.TAILGATER : ZKind.LEAPER): void {
    if (slot === TAIL) { const t = this.spawn(v.s[T.X], v.s[T.Y], v.s[T.Z], kind, 0, true); if (t) this.grab(t, v); return; }
    const z = this.spawn(v.s[T.X], v.s[T.Y], v.s[T.Z], kind);
    if (z) { z.asleep = false; z.state = ZState.CLING; z.clingTruck = v.id; z.clingSlot = slot; z.timer = 0; z.hp = 20000; }
  }

  /** How long the oldest one has knelt on this truck's bonnet or beaten on its glass, in seconds; 0 for nobody. */
  onBonnet(v: Vehicle): number {
    let most = 0;
    for (const z of this.list) if (z.live && z.state === ZState.CLING && z.clingTruck === v.id && (z.clingSlot === BONNET_L || z.clingSlot === BONNET_R)) most = Math.max(most, z.timer);
    return most;
  }

  /** One on the bonnet beats on the windscreen until it is out, then reaches in: it hurts whoever sits behind it, and jerks the wheel. */
  private atScreen(z: Zombie, v: Vehicle): void {
    if (z.timer < CLIMBER.beat) return;
    const { w } = this, whole = v.glass[Pane.WIND] < 3;
    z.timer = 0;
    w.event(Ev.RIG, 255, v.id, Rig.CLIMBER, whole ? 2 : 3, z.x, z.y + 0.6, z.z, 0, 0);
    if (whole) { this.crack(v, 3); return; }
    const s = v.s, seat = z.clingSlot === BONNET_L || v.seats[Seat.PASSENGER] < 0 ? Seat.DRIVER : Seat.PASSENGER, rider = v.seats[seat] < 0 ? undefined : w.byId(v.seats[seat]);
    if (rider?.s.alive) w.damage(rider, z.id, z.clingSlot === BONNET_L ? LimbBit.ARM_L : LimbBit.ARM_R, CLIMBER.hurt, rider.s.x, rider.s.y + 1, rider.s.z, 0, 0.2, 0, 0);
    if (seat !== Seat.DRIVER || Math.abs(speedOf(s)) < 3) return;
    const way = this.rnd() < 0.5 ? -1 : 1;
    s[T.STEER] += way * CLIMBER.wheel; s[T.WY] += way * CLIMBER.swing; v.touched = w.tick;
  }

  // ---------------------------------------------------------------- the Howler and the Tailgater

  /** The front of a moving truck runs into a Howler or a Tailgater: that hurts it and throws it down. */
  private rammed(z: Zombie, v: Vehicle): boolean {
    const s = v.s, a = v.axes, sp = speedOf(s), ox = z.x - s[T.X], oz = z.z - s[T.Z], fast = Math.abs(sp);
    const along = (ox * a[6] + oz * a[8]) * (sp < 0 ? -1 : 1), across = Math.abs(ox * a[0] + oz * a[2]);
    if (fast < 6.5 || across > 1.05 * TRUCK_SCALE || along < 1.2 * TRUCK_SCALE || along > 2.75 * TRUCK_SCALE + fast * DT) return false;
    this.blow(Math.atan2(s[T.VX], s[T.VZ]), Math.min(14, fast * 0.7));
    z.state = ZState.STAGGER; z.staggerT = 1.6; z.vx = s[T.VX] * 0.8 + a[0] * (z.slot & 1 ? 5 : -5); z.vz = s[T.VZ] * 0.8 + a[2] * (z.slot & 1 ? 5 : -5); z.changed = this.w.tick;
    this.w.fleet.setPart(v, Broke.RADIATOR, Math.min(1, this.w.fleet.state(v, Broke.RADIATOR) + BODY_COST * 2 * Math.min(1.5, (fast / BODY_AT) ** 2)));
    s[T.VX] *= 0.96; s[T.VZ] *= 0.96; v.touched = this.w.tick;
    this.hurtZombie(z, z.kind === ZKind.HOWLER ? HOWL.ram : TAILGATE.ram, LimbBit.TORSO, -1, false);
    this.blowForce = 0;
    return true;
  }

  /** It keeps its distance, faces whom it has seen, and every so often takes breath. */
  private howler(z: Zombie, p: Player | null, v: Vehicle | null, dPlayer: number, dTruck: number): void {
    const def = ABOM_DEFS[ZKind.HOWLER], d = Math.min(dPlayer, dTruck);
    z.timer += DT;
    if (d > 1e8) { z.vx = z.vz = 0; return; }
    const tx = dTruck < dPlayer ? v!.s[T.X] : p!.s.x, tz = dTruck < dPlayer ? v!.s[T.Z] : p!.s.z;
    // Backing off goes on a little past the line, so that it does not dither on it.
    z.leapT = d < HOWL.near ? 1 : d > HOWL.near + 5 ? 0 : z.leapT;
    if (z.timer >= HOWL.every && d < HOWL.hears) {
      z.state = ZState.SWELL; z.timer = 0; z.vx = z.vz = 0; z.changed = this.w.tick;
      this.w.event(Ev.RIG, 255, 255, Rig.HOWL, 0, z.x, z.y + 1.6, z.z, z.yaw, 0);
      return;
    }
    if (z.leapT) this.steerDir(z, (z.x - tx) / (d || 1), (z.z - tz) / (d || 1), def.speed, def.accel, def.turnRate);
    else if (d > HOWL.far) this.steerToward(z, tx, tz, def.speed, def.accel, def.turnRate);
    else this.face(z, tx, tz, def.turnRate);
  }
  /** Standing still and turning towards a place. */
  private face(z: Zombie, x: number, zPos: number, rate: number): void {
    z.yaw = wrapAngle(z.yaw + clamp(wrapAngle(Math.atan2(x - z.x, zPos - z.z) - z.yaw), -rate * DT, rate * DT));
    z.x += z.vx * DT; z.z += z.vz * DT; z.vx *= 0.86; z.vz *= 0.86;
    z.y = this.groundY(z.x, z.z, z.y);
  }
  private howling(z: Zombie): void {
    const { w } = this, v = this.nearestFriendlyTruck(z.x, z.z), p = this.nearestFriendly(z.x, z.z);
    const dv = v ? Math.hypot(v.s[T.X] - z.x, v.s[T.Z] - z.z) : 1e9, dp = p ? Math.hypot(p.s.x - z.x, p.s.z - z.z) : 1e9;
    z.timer += DT;
    if (Math.min(dv, dp) < 1e8) this.face(z, dv < dp ? v!.s[T.X] : p!.s.x, dv < dp ? v!.s[T.Z] : p!.s.z, 2.4);
    if (z.state === ZState.SCREAM) {
      // The pause is counted from one breath to the next.
      if (z.timer >= HOWL.scream) { z.state = ZState.RUN; z.timer = HOWL.swell + HOWL.scream; z.changed = w.tick; }
      return;
    }
    if (z.timer < HOWL.swell) return;
    z.state = ZState.SCREAM; z.timer = 0; z.changed = w.tick;
    const onto = v && dv < HOWL.truck ? v.id : -1;
    if (onto >= 0) this.calledTruck[onto] = HOWL.noise; else if (p && p.id < 64) this.calledMan[p.id] = HOWL.noise;
    w.event(Ev.RIG, 255, onto < 0 ? 255 : onto, Rig.HOWL, 1, z.x, z.y + 1.6, z.z, z.yaw, 0);
  }
  /** While a call lasts the truck or the robot is as loud as the scream itself, wherever it goes. The last of it dies away by itself. */
  private tickCalls(): void {
    const { w } = this;
    for (const v of w.fleet.list) {
      if (this.calledTruck[v.id] <= 0) continue;
      this.calledTruck[v.id] -= DT;
      if (!v.live || v.s[T.DEAD]) { this.calledTruck[v.id] = 0; continue; }
      w.noiseField.emit(v.s[T.X], v.s[T.Z], NoiseKind.HOWLER, 1, v.id);
    }
    for (const p of w.players) {
      if (p.id >= 64 || this.calledMan[p.id] <= 0) continue;
      this.calledMan[p.id] -= DT;
      if (!p.s.alive) this.calledMan[p.id] = 0; else w.noiseField.emit(p.s.x, p.s.z, NoiseKind.HOWLER, 1, -1);
    }
  }

  /** Beside the truck with it until it can drop in behind, then a leap at the tailgate. */
  private tailgater(z: Zombie, v: Vehicle, d: number): void {
    const def = ABOM_DEFS[ZKind.TAILGATER], s = v.s, a = v.axes, ox = z.x - s[T.X], oz = z.z - s[T.Z], flat = Math.hypot(a[6], a[8]) || 1;
    const fx = a[6] / flat, fz = a[8] / flat, along = ox * fx + oz * fz, across = ox * fz - oz * fx, sp = speedOf(s), hold = CLING_SLOTS[TAIL][2];
    z.timer += DT;
    if (z.blindCd <= 0 && !s[T.TAIL] && Math.abs(sp) < TAILGATE.under && along < hold + 1 && along > hold - 1.6 && Math.abs(across) < 1.3 * TRUCK_SCALE) { this.grab(z, v); return; }
    // Its lane: well clear of the wheels, until it is past the tailgate and closes in behind it.
    const side = Math.abs(across) > 0.3 ? Math.sign(across) : z.slot & 1 ? 1 : -1, free = z.blindCd <= 0 && !s[T.TAIL];
    const lane = along > hold + 0.4 ? side * 2.1 * TRUCK_SCALE : free ? 0 : side * 2.6;
    if (d > 90 || along < -26) { this.steerToward(z, s[T.X] + s[T.VX], s[T.Z] + s[T.VZ], def.speed, def.accel, def.turnRate); return; }
    // Ahead of a truck on the move it runs the same way and lets itself be overtaken; otherwise it goes for the place.
    if (sp > 5 && along > hold) {
      const pace = along > 45 ? 6 : clamp(sp - (along > 6 ? 7 : 3.5), 5, def.speed), ahead = 9;
      this.steerToward(z, z.x + fx * ahead + fz * (lane - across), z.z + fz * ahead - fx * (lane - across), pace, def.accel, def.turnRate);
    } else {
      // Standing or slow: round the corner to the back.
      const to = along > hold + 0.4 ? hold - 1.2 : hold, lead = Math.min(1, d / def.speed), pace = Math.min(def.speed, Math.max(7, Math.abs(sp) + 4 + Math.abs(along - to) * 1.5));
      this.steerToward(z, s[T.X] + fx * to + fz * lane + s[T.VX] * lead, s[T.Z] + fz * to - fx * lane + s[T.VZ] * lead, free ? pace : Math.min(pace, Math.max(4, Math.abs(sp) - 1)), def.accel, def.turnRate * 1.4);
    }
  }
  /** Seconds one has hung on this truck; 0 when none does. */
  tailed(v: Vehicle): number {
    if (v.s[T.TAIL]) for (const z of this.list) if (z.live && z.state === ZState.CLING && z.clingTruck === v.id && z.clingSlot === TAIL) return z.timer;
    return 0;
  }
  /** It has the tailgate: whoever else was there, dead or not, is off it. */
  private grab(z: Zombie, v: Vehicle): void {
    const { w } = this, { s, axes: a } = v;
    z.state = ZState.CLING; z.clingTruck = v.id; z.clingSlot = TAIL; z.timer = 0; z.weakHp = TAILGATE.grip; z.asleep = false; z.changed = w.tick;
    s[T.TAIL] = 1; v.touched = v.changed = w.tick; this.truckTailTicks[v.id] = 0;
    for (const o of this.list) {
      if (!o.live || o === z || o.state !== ZState.CLING || o.clingTruck !== v.id || o.clingSlot > 2) continue;
      o.clingTruck = o.clingSlot = -1; o.state = ZState.STAGGER; o.staggerT = 1.4; o.vx = s[T.VX] * 0.4 - a[6] * 4; o.vz = s[T.VZ] * 0.4 - a[8] * 4; o.changed = w.tick;
    }
    // Those on the ring lose it by themselves: there is none to hold any more (Fleet.tow).
    let thrown = 0;
    for (let k = 0; k < LEDGES; k++) { const p = v.hung[k] >= 0 ? w.byId(v.hung[k]) : undefined; if (p) { w.fleet.leave(p, true); thrown++; } }
    for (const p of w.players) if (p.s.rwho === towId(v.id)) thrown++;
    w.event(Ev.RIG, 255, v.id, Rig.TAILED, thrown, z.x, z.y + 0.8, z.z, 0, 0);
  }
  /** It loses the tailgate and rolls away over the road, `side` m/s to the right of the truck. */
  private unhand(z: Zombie, v: Vehicle, side: number): void {
    const { s, axes: a } = v;
    z.clingTruck = z.clingSlot = -1; z.state = ZState.STAGGER; z.staggerT = 1.8; z.timer = 0;
    z.vx = s[T.VX] * 0.5 + a[0] * side - a[6] * 2; z.vz = s[T.VZ] * 0.5 + a[2] * side - a[8] * 2; z.changed = this.w.tick;
    s[T.TAIL] = 0; v.touched = v.changed = this.w.tick;
    this.w.event(Ev.RIG, 255, v.id, Rig.TAILED, 100, z.x, z.y + 0.8, z.z, 0, 0);
  }

  private crack(v: Vehicle, most: number): void { const g = v.glass[Pane.WIND]; if (g < most) this.w.fleet.breakPane(v, Pane.WIND, g + 1); }
  private tryCling(z: Zombie, v: Vehicle, front = false): boolean {
    if (front && v.kind >= 4) return false;
    // Pick first free cling slot 0..7 on this truck (prefer exposed cab side when DOOR_L or DOOR_R is missing).
    let used = 0;
    for (let i = 0; i < ZOMBIE_SLOTS; i++) {
      const o = this.list[i];
      if (o.live && o.state === ZState.CLING && o.clingTruck === v.id) used |= o.clingSlot === TAIL ? TAIL_PLACES : 1 << o.clingSlot;
    }
    const lost = v.s[T.LOST];
    let pick = -1;
    if (front) {
      const first = this.rnd() < 0.5 ? BONNET_L : BONNET_R, other = BONNET_L + BONNET_R - first;
      pick = !(used & (1 << first)) ? first : !(used & (1 << other)) ? other : !(used & (1 << ROOF_EDGE)) ? ROOF_EDGE : -1;
    } else if ((lost & PartBit.DOOR_L) && !(used & (1 << 7))) pick = 7;
    else if ((lost & PartBit.DOOR_R) && !(used & (1 << 6))) pick = 6;
    else for (let s = 0; s < BONNET_L; s++) if (!(used & (1 << s))) { pick = s; break; }
    if (pick >= 0) {
      z.state = ZState.CLING;
      z.clingTruck = v.id;
      z.clingSlot = pick;
      z.timer = 0;
      z.changed = this.w.tick;
      if (front) this.w.event(Ev.RIG, 255, v.id, Rig.CLIMBER, pick === ROOF_EDGE ? 1 : 0, z.x, z.y + 0.5, z.z, 0, 0);
      return true;
    }
    return false;
  }

  private tryGrabLoose(z: Zombie): boolean {
    const { w } = this;
    // Check live rolling robot heads first (`head.s.on === 0`).
    for (let pi = 0; pi < w.players.length; pi++) {
      const p = w.players[pi];
      if (p.team !== 0 || !p.s.alive || !isHead(p) || p.s.on !== 0) continue;
      const dx = p.s.x - z.x, dz = p.s.z - z.z;
      if (dx * dx + dz * dz >= 4.84) continue;
      let taken = false;
      for (let j = 0; j < ZOMBIE_SLOTS; j++) if (this.list[j].live && this.list[j].haulHead === p.id) { taken = true; break; }
      if (taken) continue;
      z.haulHead = p.id;
      z.changed = w.tick;
      return true;
    }
    // Check loose robot limbs.
    const grabR = z.kind === ZKind.PICKER ? 2.8 : 2.0, grabR2 = grabR * grabR;
    for (let i = 0; i < w.parts.length; i++) {
      const pt: Part = w.parts[i];
      if (!pt.live || pt.mode !== PartMode.LOOSE) continue;
      const dx = pt.x - z.x, dz = pt.z - z.z;
      if (dx * dx + dz * dz < grabR2) {
        pt.mode = PartMode.HAULED;
        pt.by = -1; // `by` stays internal (never sent over network)
        pt.changed = w.tick;
        z.haulPart = pt.id;
        z.changed = w.tick;
        return true;
      }
    }
    return false;
  }

  // ---------------------------------------------------------------- horde piles

  private tryJoinPile(z: Zombie, gx: number, gz: number): boolean {
    for (let i = 0; i < this.walls.length; i++) {
      const wt = this.walls[i];
      const dx = z.x - wt.x, dz = z.z - wt.z;
      const distNormal = dx * wt.nx + dz * wt.nz;
      if (distNormal < -0.4 || distNormal > 1.8) continue;
      // Tangent distance along wall segment
      const tx = -wt.nz, tz = wt.nx;
      if (Math.abs(dx * tx + dz * tz) > wt.width * 0.5) continue;
      // Only pile if the target is actually across/behind the wall!
      const goalSide = (gx - wt.x) * wt.nx + (gz - wt.z) * wt.nz;
      if (goalSide > 0) continue;
      return this.feedPile(z, wt);
    }
    return false;
  }

  /** Absorb a runner into a wall's pile (freeing its zombie slot, raising pile height & feed count). */
  feedPile(z: Zombie, wt: WallTag): boolean {
    let p = this.piles.find((o) => o.live && o.wallId === wt.id);
    if (!p) {
      p = this.piles.find((o) => !o.live);
      if (!p) return false;
      p.live = true; p.wallId = wt.id;
      p.x = wt.x; p.y = wt.y; p.z = wt.z;
      p.nx = wt.nx; p.nz = wt.nz;
      p.topY = wt.topY;
      p.height = 0.5; p.feed = 0; p.baseHp = 180;
      p.topCd = 1.2;
      p.seed = (wt.id * 997 + this.w.tick) >>> 0;
      p.hist.fill(0.5);
    }
    if (p.feed >= 60) return false;
    // Free runner id and add to pile!
    z.live = false; z.state = ZState.DEAD; z.changed = this.w.tick;
    p.feed++;
    p.height = Math.min(MAX_PILE_HEIGHT, p.topY - p.y, 0.45 + p.feed * 0.16);
    p.changed = this.w.tick;
    this.totalAbsorbed++;
    this.w.event(Ev.NOTE, z.id, p.id, Note.WAVE, 1, p.x, p.y, p.z, 0, 0);
    return true;
  }

  private tickPiles(histIdx: number): void {
    for (let i = 0; i < MAX_PILES; i++) {
      const p = this.piles[i];
      if (!p.live) continue;
      p.hist[histIdx] = p.height;
      // When pile reaches top of wall (or >= 2.2 m), spawn real runners over the top edge!
      if (p.feed >= 6 && p.height >= Math.min(2.2, p.topY - p.y - 0.3)) {
        p.topCd -= DT;
        const rate = Math.max(0.55, 1.8 - p.feed * 0.02);
        if (p.topCd <= 0) {
          p.topCd = rate;
          const sx = p.x - p.nx * 1.2, sz = p.z - p.nz * 1.2;
          const spawned = this.spawn(sx, p.topY + 0.1, sz, ZKind.RUNNER, Math.atan2(-p.nx, -p.nz));
          if (spawned) {
            p.feed = Math.max(1, p.feed - 1);
            p.height = Math.min(MAX_PILE_HEIGHT, p.topY - p.y, 0.45 + p.feed * 0.16);
            p.changed = this.w.tick;
            this.totalFromPiles++;
          }
        }
      }
    }
  }

  collapsePile(p: Pile, by: number): void {
    if (!p.live) return;
    const survivors = Math.min(5, Math.floor(p.feed * 0.25));
    const px = p.x + p.nx * 1.4, py = p.y, pz = p.z + p.nz * 1.4;
    p.live = false; p.height = 0; p.feed = 0; p.changed = this.w.tick;
    this.w.event(Ev.BROKE, by < 0 ? 255 : by, p.id, 9, 1, px, py + 1, pz, 0, 0);
    for (let i = 0; i < survivors; i++) {
      const s = this.spawn(px + (i - 2) * 0.9, py + 0.2, pz + (i % 2) * 0.8, ZKind.RUNNER);
      if (s) { s.state = ZState.STAGGER; s.staggerT = 1.3; this.totalFromPiles++; }
    }
  }

  // ---------------------------------------------------------------- fusing & abominations

  private unlockedFusionKind(): number {
    // Nests burned slow the abomination clock by 90 s each!
    for (const kind of LADDER) if (this.unlocked(kind)) return kind;
    return -1;
  }

  /** What two of them turn into now: the latest of the first three, or, once unlocked, as often one of the other two. Never while one of those is about, nor a Tailgater where there is no truck it could catch. */
  private pickFusion(x: number, z: number): number {
    const first = this.unlockedFusionKind();
    if (first < 0) return -1;
    const v = this.nearestFriendlyTruck(x, z), catches = !!v && Math.hypot(v.s[T.X] - x, v.s[T.Z] - z) < 60 && Math.abs(speedOf(v.s)) < TAILGATE.under;
    const none = !this.alive(ZKind.HOWLER) && !this.alive(ZKind.TAILGATER), howler = none && this.unlocked(ZKind.HOWLER), tailgater = none && catches && this.unlocked(ZKind.TAILGATER), n = 1 + (howler ? 1 : 0) + (tailgater ? 1 : 0);
    if (n === 1) return first;
    const k = Math.floor(this.rnd() * n);
    return k === 0 ? first : k === 1 && howler ? ZKind.HOWLER : ZKind.TAILGATER;
  }
  private unlocked(kind: number): boolean {
    const def = ABOM_DEFS[kind];
    return this.runSeconds - this.nestsBurned * 90 >= (this.longTrip ? def.unlockLongS : def.unlockShortS);
  }
  /** Is one of this kind about; without a kind, any of the fused ones. */
  alive(kind = -1): boolean {
    for (let i = 0; i < ZOMBIE_SLOTS; i++) { const z = this.list[i]; if (z.live && (kind < 0 ? isAbom(z.kind) : z.kind === kind)) return true; }
    return false;
  }
  /**
   * A crew on the move leaves its fusions behind, so the director sends a Howler or a Tailgater itself, in turn: ahead and to the side, at most every `BIG_EVERY` seconds,
   * and never while another fused one is about.
   */
  private tickBig(v: Vehicle, fast: number): void {
    this.bigCd -= DT;
    if (this.bigCd > 0 || this.phase === 'breather' || this.inSetPiece || fast < 6 || this.alive()) return;
    const kind = EXTRAS[this.bigTurn & 1];
    if (!this.unlocked(kind)) { if (this.unlocked(EXTRAS[0])) this.bigTurn++; this.bigCd = 5; return; }
    const side = this.rnd() < 0.5 ? 1 : -1, far = Math.min(150, BIG_LEAST + fast * BIG_AHEAD), off = side * (kind === ZKind.HOWLER ? 20 : 9), h = Math.atan2(v.s[T.VX], v.s[T.VZ]);
    const x = v.s[T.X] + Math.sin(h) * far + Math.cos(h) * off, z = v.s[T.Z] + Math.cos(h) * far - Math.sin(h) * off;
    if (this.spawn(x, this.groundY(x, z, 0), z, kind, h + Math.PI)) { this.bigCd = BIG_EVERY; this.bigTurn++; } else this.bigCd = 5;
  }

  private tryStartFusion(z: Zombie): boolean {
    const kind = this.unlockedFusionKind();
    if (kind < 0) return false;
    // Must be near a kill mark that is >= 8 s old AND have another live runner within 3.5 m!
    let hasMark = false;
    for (let i = 0; i < this.killMarks.length; i++) {
      const m = this.killMarks[i];
      if (this.runSeconds - m.t < 8) continue;
      const dx = m.x - z.x, dz = m.z - z.z;
      if (dx * dx + dz * dz < 20.25) { hasMark = true; break; }
    }
    if (!hasMark) return false;
    let mate: Zombie | null = null;
    for (let i = 0; i < ZOMBIE_SLOTS; i++) {
      const o = this.list[i];
      if (!o.live || o === z || o.kind !== ZKind.RUNNER || o.state !== ZState.RUN) continue;
      const dx = o.x - z.x, dz = o.z - z.z;
      if (dx * dx + dz * dz < 12.25) { mate = o; break; }
    }
    if (!mate) return false;
    z.state = ZState.FUSE; z.fuseT = 0; z.vx = z.vz = 0; z.changed = this.w.tick;
    mate.state = ZState.FUSE; mate.fuseT = 0; mate.vx = mate.vz = 0; mate.changed = this.w.tick;
    this.w.event(Ev.NOTE, z.id, 0, Note.HUNTERS, 2, z.x, z.y + 1, z.z, 0, 0);
    return true;
  }

  private completeFusion(z: Zombie): void {
    const kind = this.pickFusion(z.x, z.z);
    if (kind < 0) { z.state = ZState.RUN; z.fuseT = 0; return; }
    // Consume nearby fusing runners into the abomination.
    const x = z.x, y = z.y, zz = z.z, yaw = z.yaw;
    for (const o of this.list) {
      if (o.live && o.state === ZState.FUSE && Math.hypot(o.x - x, o.z - zz) < 5) {
        o.live = false; o.state = ZState.DEAD; o.changed = this.w.tick;
      }
    }
    const abom = this.spawn(x, y, zz, kind, yaw, true);
    if (abom) this.totalFusions++;
  }

  // ---------------------------------------------------------------- spawn director

  private tickDirector(refX: number, refZ: number): void {
    // Cycle: build (35 s) -> peak (22 s) -> breather (18 s).
    this.phaseT += DT;
    if (this.phase === 'build' && this.phaseT >= 35) { this.phase = 'peak'; this.phaseT = 0; }
    else if (this.phase === 'peak' && this.phaseT >= 22) { this.phase = 'breather'; this.phaseT = 0; }
    else if (this.phase === 'breather' && this.phaseT >= 18) { this.phase = 'build'; this.phaseT = 0; }
    const base = this.phase === 'peak' ? 0.95 : this.phase === 'build' ? 0.55 : 0.15;
    this.intensity += (base - this.intensity) * DT * 0.4;

    // Recycle zombies left > 180 m behind or far off.
    if (this.w.tick % 20 === 0) {
      for (let i = 0; i < ZOMBIE_SLOTS; i++) {
        const z = this.list[i];
        if (!z.live || z.state === ZState.CLING || z.state === ZState.PIN || z.state === ZState.ROPED) continue;
        if (Math.hypot(z.x - refX, z.z - refZ) > 195) { z.live = false; z.state = ZState.DEAD; z.changed = this.w.tick; }
      }
    }

    const noiseBoost = this.w.noiseField.spawnBoost();
    const lead = this.nearestFriendlyTruck(refX, refZ);
    if (lead) this.tickBig(lead, Math.hypot(lead.s[T.VX], lead.s[T.VZ]));
    if (this.phase === 'breather' && noiseBoost < 0.25) return;
    this.streamCd -= DT;
    if (this.streamCd > 0) return;
    // Stagger 3–5 streams at least 60° apart every 4..12 s; loud noise raises spawns inside the 60 cap!
    const effIntensity = clamp(this.intensity + noiseBoost, 0, 1);
    this.streamCd = clamp(12 - effIntensity * 7.5, 4.0, 12);
    let bearing = ((this.streamIndex++ * 1.35 + this.rnd() * 0.4) % (Math.PI * 2)), dist = 48 + this.rnd() * 24;
    // Nobody catches a truck from behind: while it moves they come from ahead, left and right in turn, far enough off to be seen coming.
    const v = this.w.fleet.list.find((q) => q.live && !q.s[T.DEAD] && q.kind < 4), fast = v ? Math.hypot(v.s[T.VX], v.s[T.VZ]) : 0;
    if (v && fast > 6) { bearing = Math.atan2(v.s[T.VX], v.s[T.VZ]) + (this.streamIndex & 1 ? 1 : -1) * (0.12 + this.rnd() * 0.45); dist = Math.min(150, 45 + fast * 3.2); }
    const sx = refX + Math.sin(bearing) * dist, sz = refZ + Math.cos(bearing) * dist;
    const sy = this.groundY(sx, sz, 0);
    // A share of off-road roadside groups (>= 22 m off tarmac, outside set pieces) start asleep in the treeline/fields until woken by noise.
    const sleepGroup = !this.inSetPiece && Math.abs(sx - refX) >= 22 && this.streamIndex % 3 === 0;
    // Scream cue from stream bearing (sleeping treeline groups stay silent until woken).
    if (!sleepGroup) this.w.event(Ev.NOTE, 255, 0, Note.WAVE, 0, sx, sy + 1.5, sz, bearing, 0);
    const burst = this.phase === 'peak' || noiseBoost > 0.3 ? 6 : 4;
    for (let i = 0; i < burst; i++) {
      const r = this.rnd();
      const kind = i === 0 && r < 0.14 ? ZKind.LEAPER
        : i === 0 && r < 0.24 ? ZKind.GASBAG
        : i === 0 && r < 0.34 ? ZKind.RIOT
        : i === 1 && r < 0.18 ? ZKind.SHAMBLER
        : i === 1 && r < 0.30 ? ZKind.HOUND
        : i === 2 && r < 0.12 ? ZKind.PICKER
        : ZKind.RUNNER;
      this.spawn(sx + (this.rnd() - 0.5) * 8, sy, sz + (this.rnd() - 0.5) * 8, kind, bearing + Math.PI, false, sleepGroup);
    }
  }

  // ---------------------------------------------------------------- bullets, lag compensation & blasts

  /** Test one bullet segment against rewound zombie 6-capsule hitboxes and active horde piles. Returns t in 0..1 or 9. */
  struck(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, back: number): number {
    const h = this.hit;
    h.z = null; h.pile = null; h.t = 9; h.part = 0; h.weak = false; h.baseZone = false;
    this.bossHit = false;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) return 9;
    const nx = dx / len, ny = dy / len, nz = dz / len;
    const histIdx = (((this.w.tick - Math.min(HN - 1, Math.max(0, back))) % HN) + HN) % HN;

    // 1. Query spatial grid buckets along the ray segment (plus 1-cell margin for moving zombies).
    const minCx = (Math.floor(Math.min(ox, ox + dx)) >> GRID_SHIFT) - 1;
    const maxCx = (Math.floor(Math.max(ox, ox + dx)) >> GRID_SHIFT) + 1;
    const minCz = (Math.floor(Math.min(oz, oz + dz)) >> GRID_SHIFT) - 1;
    const maxCz = (Math.floor(Math.max(oz, oz + dz)) >> GRID_SHIFT) + 1;
    const spanCells = (maxCx - minCx + 1) * (maxCz - minCz + 1);

    const testZombie = (z: Zombie): void => {
      const o = histIdx * HF;
      const zx = back > 0 ? z.hist[o] : z.x;
      const zy = back > 0 ? z.hist[o + 1] : z.y;
      const zz = back > 0 ? z.hist[o + 2] : z.z;
      const zyaw = back > 0 ? z.hist[o + 3] : z.yaw;
      const zst = back > 0 ? z.hist[o + 4] : z.state;
      const sc = ABOM_DEFS[z.kind]?.scale ?? 1;
      const maxD = h.t < 9 ? h.t * len : len;

      // Broadphase sphere check first (fast reject).
      const cx = zx - ox, cy = zy + 0.95 * sc - oy, cz = zz - oz;
      const proj = clamp(cx * nx + cy * ny + cz * nz, 0, maxD);
      const bx = cx - nx * proj, by = cy - ny * proj, bz = cz - nz * proj;
      const rad = (zst === ZState.ROPED ? 2 : 1.45) * sc;
      if (bx * bx + by * by + bz * bz > rad * rad) return;

      const sy = Math.sin(zyaw), cyaw = Math.cos(zyaw), rx = cyaw, rz = -sy;
      const crawl = zst === ZState.CRAWL || (zst === ZState.CLING && upFront(z.clingSlot)) || (zst === ZState.ROPED && sc === 1);

      // A big one on a line lies on its front, head to the truck.
      if (zst === ZState.ROPED && sc > 1) {
        const lt = castCapsule(ox, oy, oz, nx, ny, nz, maxD, zx, zy + 0.4 * sc, zz, zx + sy * 1.55 * sc, zy + 0.4 * sc, zz + cyaw * 1.55 * sc, 0.42 * sc);
        if (lt < maxD) { h.z = z; h.t = lt / len; h.part = LimbBit.TORSO; h.weak = false; }
        return;
      }

      // Abomination weak point check first!
      const def = ABOM_DEFS[z.kind];
      if (def) {
        const wx = zx + sy * def.weakZ, wy = zy + (z.kind === ZKind.LANDSLIDE && zst === ZState.KNEEL ? def.weakY * 0.65 : z.kind === ZKind.TAILGATER && zst === ZState.CLING ? def.weakY + 0.1 : def.weakY), wz = zz + cyaw * def.weakZ;
        const wt = castCapsule(ox, oy, oz, nx, ny, nz, maxD, wx, wy - 0.1, wz, wx, wy + 0.1, wz, def.weakR);
        if (wt < maxD) { h.z = z; h.t = wt / len; h.part = LimbBit.TORSO; h.weak = true; return; }
        // Landslide knee knots drop it to kneeling!
        if (z.kind === ZKind.LANDSLIDE && zst !== ZState.KNEEL) {
          for (const side of [-1, 1]) {
            const kt = castCapsule(ox, oy, oz, nx, ny, nz, maxD, zx + rx * side * 0.55, zy + 0.6, zz + rz * side * 0.55, zx + rx * side * 0.55, zy + 1.0, zz + rz * side * 0.55, 0.36);
            if (kt < maxD) { h.z = z; h.t = kt / len; h.part = side < 0 ? LimbBit.LEG_L : LimbBit.LEG_R; h.weak = true; return; }
          }
        }
      }

      // 6-capsule hitbox (HEAD, TORSO, ARM_L, ARM_R, LEG_L, LEG_R).
      const tryCap = (bit: number, ax: number, ay: number, az: number, ex: number, ey: number, ez: number, r: number): void => {
        if (!(z.mask & bit)) return;
        const t = castCapsule(ox, oy, oz, nx, ny, nz, h.t < 9 ? h.t * len : len, ax, ay, az, ex, ey, ez, r * sc);
        if (t < (h.t < 9 ? h.t * len : len)) { h.z = z; h.t = t / len; h.part = bit; h.weak = false; }
      };
      if (crawl) {
        tryCap(LimbBit.HEAD, zx + sy * 0.65, zy + 0.35, zz + cyaw * 0.65, zx + sy * 0.85, zy + 0.38, zz + cyaw * 0.85, 0.22);
        tryCap(LimbBit.TORSO, zx - sy * 0.2, zy + 0.28, zz - cyaw * 0.2, zx + sy * 0.5, zy + 0.32, zz + cyaw * 0.5, 0.28);
      } else if (z.kind === ZKind.TAILGATER) {
        // Long and low; on the tailgate its front is up and its hind feet are on the road.
        const up = zst === ZState.CLING ? 0.45 : 0;
        tryCap(LimbBit.HEAD, zx + sy * 0.72, zy + 0.78 + up, zz + cyaw * 0.72, zx + sy * 0.98, zy + 0.8 + up, zz + cyaw * 0.98, 0.24);
        tryCap(LimbBit.TORSO, zx - sy * 0.72, zy + 0.6 - up * 0.3, zz - cyaw * 0.72, zx + sy * 0.6, zy + 0.7 + up * 0.8, zz + cyaw * 0.6, 0.3);
        for (let q = -1; q <= 1; q += 2) {
          tryCap(q < 0 ? LimbBit.ARM_L : LimbBit.ARM_R, zx + sy * 0.5 + rx * 0.25 * q, zy + 0.65 + up * 0.8, zz + cyaw * 0.5 + rz * 0.25 * q, zx + sy * 0.85 + rx * 0.4 * q, zy + 0.1 + up * 2, zz + cyaw * 0.85 + rz * 0.4 * q, 0.13);
          tryCap(q < 0 ? LimbBit.LEG_L : LimbBit.LEG_R, zx - sy * 0.6 + rx * 0.15 * q, zy + 0.55, zz - cyaw * 0.6 + rz * 0.15 * q, zx - sy * 0.8 + rx * 0.35 * q, zy + 0.1, zz - cyaw * 0.8 + rz * 0.35 * q, 0.15);
        }
      } else if (z.kind === ZKind.HOUND) {
        // Low quadrupedal hound profile (~0.45..0.75 m tall) so aiming at its body connects cleanly.
        tryCap(LimbBit.HEAD, zx + sy * 0.45, zy + 0.52, zz + cyaw * 0.45, zx + sy * 0.68, zy + 0.58, zz + cyaw * 0.68, 0.22);
        tryCap(LimbBit.TORSO, zx - sy * 0.35, zy + 0.46, zz - cyaw * 0.35, zx + sy * 0.38, zy + 0.5, zz + cyaw * 0.38, 0.3);
      } else {
        // Head (slightly forward in lope)
        tryCap(LimbBit.HEAD, zx + sy * 0.14, zy + 1.54 * sc, zz + cyaw * 0.14, zx + sy * 0.16, zy + 1.82 * sc, zz + cyaw * 0.16, 0.22);
        // Torso
        tryCap(LimbBit.TORSO, zx, zy + 0.88 * sc, zz, zx + sy * 0.1, zy + 1.46 * sc, zz + cyaw * 0.1, 0.27);
        // Arms
        tryCap(LimbBit.ARM_L, zx - rx * 0.34 * sc, zy + 1.38 * sc, zz - rz * 0.34 * sc, zx - rx * 0.42 * sc + sy * 0.35 * sc, zy + 0.9 * sc, zz - rz * 0.42 * sc + cyaw * 0.35 * sc, 0.14);
        tryCap(LimbBit.ARM_R, zx + rx * 0.34 * sc, zy + 1.38 * sc, zz + rz * 0.34 * sc, zx + rx * 0.42 * sc + sy * 0.35 * sc, zy + 0.9 * sc, zz + rz * 0.42 * sc + cyaw * 0.35 * sc, 0.14);
        // Legs
        tryCap(LimbBit.LEG_L, zx - rx * 0.18 * sc, zy + 0.12 * sc, zz - rz * 0.18 * sc, zx - rx * 0.18 * sc, zy + 0.86 * sc, zz - rz * 0.18 * sc, 0.16);
        tryCap(LimbBit.LEG_R, zx + rx * 0.18 * sc, zy + 0.12 * sc, zz + rz * 0.18 * sc, zx + rx * 0.18 * sc, zy + 0.86 * sc, zz + rz * 0.18 * sc, 0.16);
      }
    };

    if (back === 0 && spanCells <= 25) {
      for (let cx = minCx; cx <= maxCx; cx++) for (let cz = minCz; cz <= maxCz; cz++) {
        const b = this.hashCell(cx, cz), bLen = this.bucketLen[b], arr = this.buckets[b];
        for (let k = 0; k < bLen; k++) testZombie(this.list[arr[k]]);
      }
    } else {
      for (let i = 0; i < ZOMBIE_SLOTS; i++) if (this.list[i].live) testZombie(this.list[i]);
    }

    // 2. Test active horde piles (sloped box, rewound height).
    for (let i = 0; i < MAX_PILES; i++) {
      const p = this.piles[i];
      if (!p.live) continue;
      const ph = back > 0 ? p.hist[histIdx] : p.height;
      const maxD = h.t < 9 ? h.t * len : len;
      const pt = castCapsule(ox, oy, oz, nx, ny, nz, maxD, p.x + p.nx * 1.2, p.y + 0.5, p.z + p.nz * 1.2, p.x + p.nx * 0.3, p.y + ph, p.z + p.nz * 0.3, 1.5);
      if (pt < maxD) {
        h.z = null; h.pile = p; h.t = pt / len; h.part = 0; h.weak = false;
        h.baseZone = (oy + ny * pt) < p.y + 1.35;
      }
    }
    if (this.boss) {
      const max = h.t < 9 ? h.t * len : len, bt = this.boss.struck(ox, oy, oz, nx, ny, nz, max, castCapsule);
      if (bt < max) { h.z = null; h.pile = null; h.t = bt / len; h.part = 0; h.weak = false; this.bossHit = true; }
    }
    return h.t;
  }

  /** Apply bullet damage to the hit zombie or pile recorded by `struck()`. */
  /** How the next blow throws whatever it finishes: along `yaw`, m/s. */
  private blowYaw = 0; private blowForce = 0;
  blow(yaw: number, force: number): void { this.blowYaw = yaw; this.blowForce = force; }
  /** The number a hit goes out under: the slot, or a pile's after the last of them. 255 if it hit nothing. */
  get hitId(): number { return this.hit.pile ? ZOMBIE_SLOTS + this.hit.pile.id : this.hit.z ? this.hit.z.id - ZOMBIE_MIN : 255; }
  get hitBoss(): boolean { return this.bossHit; }
  get hitBody(): Zombie | null { return this.hit.pile ? null : this.hit.z; }
  takeHit(damage: number, by: number): void {
    const h = this.hit;
    if (this.bossHit) { this.bossHit = false; this.boss?.hurt(damage, by); return; }
    if (h.pile) {
      if (h.baseZone) {
        h.pile.baseHp -= damage;
        if (h.pile.baseHp <= 0) this.collapsePile(h.pile, by);
      }
      return;
    }
    if (h.z && h.z.live) this.hurtZombie(h.z, damage, h.part, by, h.weak);
  }

  hurtZombie(z: Zombie, damage: number, part: number, by: number, weak: boolean): void {
    if (!z.live) return;
    z.asleep = false;
    this.lastPart = bitIndex(part);
    // Shooting a fusing runner interrupts fusion!
    if (z.state === ZState.FUSE) { z.state = ZState.RUN; z.fuseT = 0; }

    // Abomination weak point mechanics.
    if (weak && isAbom(z.kind)) {
      if (z.kind === ZKind.YOKE) {
        z.weakHp -= damage * 1.5;
        if (z.weakHp <= 0) {
          // Burst Yoke's fusion knot -> splits into 2 hurt runners!
          const x = z.x, y = z.y, zz = z.z, yaw = z.yaw;
          this.killZombie(z, by);
          for (const side of [-0.7, 0.7]) {
            const r = this.spawn(x + side, y, zz, ZKind.RUNNER, yaw, true);
            if (r) { r.hp = 35; r.state = ZState.STAGGER; r.staggerT = 0.8; }
          }
          return;
        }
      } else if (z.kind === ZKind.LANDSLIDE && (part === LimbBit.LEG_L || part === LimbBit.LEG_R)) {
        z.joints &= ~(part === LimbBit.LEG_L ? 1 : 2);
        z.state = ZState.KNEEL; z.staggerT = 5.5; z.changed = this.w.tick;
        return;
      } else if (z.kind === ZKind.LANDSLIDE && z.state === ZState.KNEEL) {
        damage *= 3.0; // Exposed heart behind ribs!
      } else if (z.kind === ZKind.TRAWLER) {
        z.weakHp -= damage * 1.6;
        if (z.weakHp <= 0) damage *= 2.5;
      } else if (z.kind === ZKind.HOWLER) {
        damage *= 1.6;
        // Out of breath: the scream does not come, and the next has to wait its turn.
        if (z.state === ZState.SWELL) {
          z.state = ZState.STAGGER; z.staggerT = HOWL.choke; z.timer = 0; z.vx = -Math.sin(z.yaw) * 2; z.vz = -Math.cos(z.yaw) * 2; z.changed = this.w.tick;
          this.w.event(Ev.RIG, by < 0 ? 255 : by, 255, Rig.HOWL, 2, z.x, z.y + 1.6, z.z, z.yaw, 0);
        }
      } else if (z.kind === ZKind.TAILGATER && z.state !== ZState.CLING) damage *= 1.5;
    }
    // What hurts a Tailgater loosens its grip.
    if (z.state === ZState.CLING && z.clingSlot === TAIL && damage < z.hp) {
      z.weakHp -= damage * (weak ? TAILGATE.knot : 1);
      if (z.weakHp <= 0) { const v = this.w.fleet.list[z.clingTruck]; if (v) this.unhand(z, v, z.slot & 1 ? 3 : -3); }
    }

    // Riot frontal armour: shooting the shield from the front cuts torso/limb damage by 80%; flank or headshot bypasses it!
    if (z.kind === ZKind.RIOT && part !== LimbBit.HEAD) {
      const shooter = by >= 0 ? this.w.byId(by) : null;
      if (shooter) {
        const dx = shooter.s.x - z.x, dz = shooter.s.z - z.z, d = Math.hypot(dx, dz) || 1;
        const frontDot = (dx / d) * Math.sin(z.yaw) + (dz / d) * Math.cos(z.yaw);
        if (frontDot > 0.35) damage *= 0.2;
      }
    }

    // Standard & Slice 13 Stage 5 enemy damage rules.
    if (!isAbom(z.kind)) {
      if (part === LimbBit.HEAD && z.kind !== ZKind.SHAMBLER && z.kind !== ZKind.RIOT) { z.mask &= ~LimbBit.HEAD; this.killZombie(z, by); return; }
      if (part === LimbBit.HEAD) damage *= 2.2;
      if (part >= LimbBit.ARM_L && part <= LimbBit.LEG_R && damage >= 22) {
        z.mask &= ~part;
        if (!this.hasLegs(z) && z.state !== ZState.PIN && z.state !== ZState.CLING && z.state !== ZState.ROPED && z.kind !== ZKind.PICKER) z.state = ZState.CRAWL;
        z.changed = this.w.tick;
      }
      z.hp -= damage;
      if (z.hp <= 0) this.killZombie(z, by);
    } else {
      // Trawler shoulder crippling
      if (z.kind === ZKind.TRAWLER && (part === LimbBit.ARM_L || part === LimbBit.ARM_R || part === LimbBit.LEG_L || part === LimbBit.LEG_R) && damage >= 25) {
        const bit = part === LimbBit.ARM_L ? 1 : part === LimbBit.ARM_R ? 2 : part === LimbBit.LEG_L ? 4 : 8;
        z.joints &= ~bit;
      }
      z.hp -= damage;
      if (z.hp <= 0) this.killZombie(z, by);
    }
  }

  private lastPart = 1;
  private killZombie(z: Zombie, by: number): void {
    if (!z.live) return;
    if (z.haulPart >= 0 && this.w.parts[z.haulPart]?.live) {
      this.w.parts[z.haulPart].mode = PartMode.LOOSE;
      this.w.parts[z.haulPart].changed = this.w.tick;
    }
    z.live = false; z.state = ZState.DEAD; z.pinTarget = -1; z.clingTruck = -1; z.haulHead = -1; z.haulPart = -1;
    z.changed = this.w.tick;
    this.totalKilled++;
    this.w.workshop?.fell(z.x, z.z);
    if (isAbom(z.kind)) {
      if (this.w.pods) { const p = this.w.byId(by); if (p) this.w.pods.prize(p, z.kind); }
      if (this.w.workshop) {
        this.w.workshop.loot.burst(z.x, z.z, 2);
        const trophy = Math.min(LOOK_MOST[Look.TROPHY], z.kind === ZKind.LANDSLIDE ? 3 : z.kind === ZKind.TRAWLER ? 2 : 1);
        for (const id of this.w.workshop.ids) { const v = this.w.fleet.list[id]; if (v?.live && trophy > v.looks[Look.TROPHY]) { v.looks[Look.TROPHY] = trophy; v.changed = this.w.tick; } }
      }
    }
    // Gasbag bursts into a 6 s corrosive cloud on death that rusts robot parts within 5.5 m!
    if (z.kind === ZKind.GASBAG) {
      if (this.clouds.length < 12) this.clouds.push({ live: true, x: z.x, y: z.y, z: z.z, radius: 5.5, ttl: 6.0 });
      else { const c = this.clouds[0]; c.live = true; c.x = z.x; c.y = z.y; c.z = z.z; c.radius = 5.5; c.ttl = 6.0; }
    }
    if (this.killMarks.length < 24) this.killMarks.push({ x: z.x, z: z.z, t: this.runSeconds });
    const back = this.blowForce ? this.blowYaw : z.yaw + Math.PI;
    this.w.event(Ev.ZDIE, by < 0 ? 255 : by, z.id - ZOMBIE_MIN, this.lastPart | (z.kind << 4), this.blowForce, z.x, z.y, z.z, back, 0);
    this.blowForce = 0;
  }

  /** Corrosive gas clouds from dead Gasbags: rust robot limbs inside the cloud radius. */
  private tickClouds(): void {
    const { w } = this;
    for (let i = this.clouds.length - 1; i >= 0; i--) {
      const c = this.clouds[i];
      c.ttl -= DT;
      if (c.ttl <= 0) { this.clouds.splice(i, 1); continue; }
      if (w.tick % 20 !== 0) continue;
      for (const p of w.players) {
        if (p.team !== 0 || !p.s.alive) continue;
        if (Math.hypot(p.s.x - c.x, p.s.z - c.z) <= c.radius) {
          w.damage(p, 255, LimbBit.TORSO, 7, p.s.x, p.s.y + 0.9, p.s.z, 0, 0, 0, 0);
        }
      }
    }
  }

  /** Explosive blast against nearby zombies and horde piles. */
  blast(x: number, y: number, zPos: number, radius: number, damage: number, by: number): void {
    for (let i = 0; i < MAX_PILES; i++) {
      const p = this.piles[i];
      if (p.live && Math.hypot(p.x - x, p.z - zPos) < radius + 2.2) {
        p.baseHp -= damage * 2;
        if (p.baseHp <= 0) this.collapsePile(p, by);
      }
    }
    for (let i = 0; i < ZOMBIE_SLOTS; i++) {
      const z = this.list[i];
      if (!z.live) continue;
      const d = Math.hypot(z.x - x, z.y + 0.9 - y, z.z - zPos);
      if (d < radius) this.hurtZombie(z, damage * (1 - d / radius), LimbBit.TORSO, by, false);
    }
  }

  private nearestFriendly(x: number, z: number): Player | null {
    let best: Player | null = null, bestD2 = Infinity;
    const ps = this.w.players;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      if (p.team !== 0 || !p.s.alive || p.s.move === Move.SEAT) continue;
      const dx = p.s.x - x, dz = p.s.z - z, d2 = dx * dx + dz * dz;
      if (d2 < bestD2) { bestD2 = d2; best = p; }
    }
    return best;
  }

  private nearestFriendlyTruck(x: number, z: number): Vehicle | null {
    let best: Vehicle | null = null, bestD2 = Infinity;
    const fl = this.w.fleet.list;
    for (let i = 0; i < fl.length; i++) {
      const v = fl[i];
      if (!v.live || v.s[T.DEAD] || v.kind >= 4) continue;
      const dx = v.s[T.X] - x, dz = v.s[T.Z] - z, d2 = dx * dx + dz * dz;
      if (d2 < bestD2) { bestD2 = d2; best = v; }
    }
    return best;
  }
}
