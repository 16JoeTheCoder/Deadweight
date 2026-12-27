// The seams of the road trip: what the run, the server's leg, the wire, the truck and the screen agree on.
// Only types and small constants.
import type { LegKind } from './gen/leg.ts';

export type RoadMode = 'road' | 'extract' | 'holdout';
export type ChassisKind = 'standard' | 'heavy' | 'scout';

// ---------------------------------------------------------------- the run (shared/run.ts makes and changes it; the page stores it)

/** One machine of the crew between legs. */
export interface CrewBody {
  /** Slot 0 is the player's until friends join; it never changes for a robot. */
  slot: number; name: string; chassis: ChassisKind;
  /** Limb mask, damage per part (0 none to 3 ruined, as `PlayerState.parts`), power 0 to 100, upgrade bits. */
  mask: number; parts: number; power: number; gear: number;
  /** Which slot each of ARM_L, ARM_R, LEG_L, LEG_R came from (its own slot when not borrowed). */
  limbs: [number, number, number, number];
  /** `body` rides, `head` waits in the bag for a chassis, `lost` is gone for this run. */
  state: 'body' | 'head' | 'lost';
  /** Paint, face, kit and number, packed by `looks.ts`. */
  look: number;
}
export type NodeKind = 'town' | 'wadi' | 'depot' | 'checkpoint' | 'radio' | 'ambush' | 'finale';
export interface RouteNode { id: number; column: number; row: number; kind: NodeKind; act: 1 | 2; name: string; next: number[] }
export interface RunStats { kills: number; limbsLost: number; limbsLent: number; headsCarried: number; spotted: number; legs: number; dronesDown: number; seconds: number }
/** Current save format version (Slice 18: shells of the Thumper, whose arm is on the socket). */
export const SAVE_VERSION = 8;
/** One truck saved at a checkpoint (fuel, wear, glass, dents, mounted belt, upgrades, looks, habits, trophies, radio). */
export interface SavedTruck {
  live: boolean; kind: number; fuel: number; hull: number; belt: number; armOwner: number;
  /** Engine, radiator, oil, clutch, tank, 4 tyres (9 values, 0..1). */
  wear: number[];
  /** 6 panes (0 whole .. 3 gone). */
  glass: number[];
  /** Up to 32 dents as [x, y, z, nx, ny, nz, e]. */
  dents: number[][];
  /** Slice 12: 12 mount bytes (part in low 6 bits, tier 1..3 in high 2), 6 look bytes, 3 habit totals, trophy level, radio level (0..3). */
  kit?: number[];
  looks?: number[];
  habits?: number[];
  trophies?: number;
  radio?: number;
  /** Slice 16: what is left in its battery (1 full). */
  charge?: number;
  /** Slice 17 (Save v7): cab flares count, lost body-part bitmask, [left, right] headlight health (0..1), plough blade position (0 mid, 1 low, 2 high). */
  flares?: number;
  lost?: number;
  lamps?: [number, number]; /** The dead at these places on it (`CLING_SLOTS`). */ climb?: number[]; /** To this roadblock (roadblocks.ts), closed even by day. */ block?: number;
  plough?: number;
  /** Slice 18 (Save v8): shells in the Thumper's rack (0..4), the one in hand or in the breech among them; whose arm was on the socket (-1 nobody; on loading everybody has theirs again). */
  shells?: number;
  socketOwner?: number;
}
/** Persisted Open Road / Dead Road / Long Haul trip checkpoint (Save version 6). */
export interface OpenCheckpoint {
  length: 'short' | 'long' | 'story' | 'haul';
  distance: number;
  chunk: number;
  stop: number;
  scrap: number;
  heat: number;
  seconds: number;
  trucks: SavedTruck[];
  /** Slice 9/10: 'open' (raiders), 'dead' (zombies), or 'haul' (Long Haul endless). */
  mode?: 'open' | 'dead' | 'haul';
  setPiecesUsed?: number[];
  truckUpgrades?: number;
  nestsBurned?: number;
  /** Slice 10 (Save v5): Long Haul region, best distance, Giant sighted/beaten, encounter cooldowns, per-robot ultimate & cooldown. */
  region?: string;
  bestDistance?: number;
  giantSeen?: boolean;
  encountersUsed?: [string, number][];
  crewUlts?: [number, number, number][];
  /** Slice 12 (Save v6): track id, explicit run length, leg index, fusion level, seat ultimates, weekly flag (no saves). */
  track?: string;
  runLength?: 'short' | 'long' | 'story' | 'haul';
  leg?: number;
  fusion?: number;
  seats?: [number, number][];
  weekly?: boolean;
  /** Which happenings are over (shared/happenings.ts); older saves have none. */
  happened?: number[];
}
export interface RunState {
  version: 8; seed: number; route: RouteNode[];
  /** Node just finished (-1 before the first), and those finished so far. */
  node: number; done: number[];
  /** 0 to 100; what is carried into the next leg. */
  heat: number; scrap: number;
  /** Cans in the truck. A drive burns one; without any the crew walks, and is noticed. */
  fuel: number;
  /** Indices into `PARTS` of shared/parts.ts. */
  parts: number[];
  /** Part upgrades and spare chassis in the truck, not yet fitted. */
  upgrades: number[]; chassis: ChassisKind[];
  crew: CrewBody[]; contract: string | null; stats: RunStats; nicknames: Record<number, string>;
  phase: 'truck' | 'leg' | 'over'; won: boolean;
  /** Present when an Open Road trip has reached a checkpoint. */
  open?: OpenCheckpoint;
}

// ---------------------------------------------------------------- one leg on the server (shared/road.ts runs it)

export interface RoadSetup {
  mode: RoadMode; heat: number; crew: CrewBody[]; contract: string | null; nicknames: Record<number, string>;
}
/** Sent once when a leg ends; `run.ts` folds it into the run. */
export interface LegResult {
  won: boolean; heat: number; scrap: number; fuel: number; parts: number[]; upgrades: number[]; chassis: ChassisKind[]; crew: CrewBody[]; stats: Partial<RunStats>; seconds: number;
}

// ---------------------------------------------------------------- what the screen sees (net.ts fills `session.road` from the snapshot; null in other modes)

export const DroneState = { GONE: 0, PATROL: 1, CURIOUS: 2, CHASE: 3, FALLING: 4 } as const;
export interface DroneView { id: number; x: number; y: number; z: number; yaw: number; state: number }
/** `yaw` is where a sweeping camera points now. `state`: 0 broken, 1 sweeping, 2 has seen you, 3 yours. Index matches `leg.cameras`. */
export interface CameraView { yaw: number; state: number }
/** What lies at each loot spot. Fixed by the leg, so every screen can mark it without being told. */
export const Loot = { FUEL: 0, SCRAP: 1, PART: 2, UPGRADE: 3, CHASSIS: 4 } as const;
/** Two spots in every leg always hold fuel; the rest follow from the leg's own number. */
export function lootKind(hash: number, i: number): number {
  if (i === 0 || i === 3) return Loot.FUEL;
  const u = (Math.imul(hash ^ (i * 0x9e3779b1), 0x85ebca6b) >>> 8) % 100;
  return u < 48 ? Loot.SCRAP : u < 58 ? Loot.FUEL : u < 82 ? Loot.PART : u < 94 ? Loot.UPGRADE : Loot.CHASSIS;
}
export const RoadPhase = { SNEAK: 0, ALARM: 1, HOLD: 2, WON: 3, LOST: 4 } as const;
export interface RoadView {
  phase: number; heat: number;
  /** Crouched, still and unseen: heat falls much faster. */
  low: boolean;
  /** 0 to 1: how close the nearest watcher is to knowing you, and where they stand. */
  suspicion: number; watcher: { x: number; y: number; z: number } | null;
  /** The thing to steal, hold or defend. `holder` is a player id or -1; `burn` 0 to 1 is how hot the cell is. */
  cell: { x: number; y: number; z: number; holder: number; burn: number; have: boolean } | null;
  /** Loot not yet taken, as a bit mask over `leg.loot`. */
  loot: number;
  /** Finale and holdout: wave, enemies left, seconds until the gate opens or the next wave, data saved 0 to 1. */
  wave: number; left: number; timer: number; progress: number;
  drones: DroneView[]; cameras: CameraView[];
}
export const newRoadView = (): RoadView => ({ phase: 0, heat: 0, low: false, suspicion: 0, watcher: null, cell: null, loot: 0, wave: 0, left: 0, timer: 0, progress: 0, drones: [], cameras: [] });

// ---------------------------------------------------------------- functions each side promises
/** shared/run.ts */
export interface RunApi {
  newRun(seed: number, unlocks: readonly string[]): RunState;
  /** Nodes that may be driven to now. */
  choices(r: RunState): RouteNode[];
  setupFor(r: RunState, node: number): { leg: { seed: number; node: number; kind: LegKind; act: 1 | 2 }; road: RoadSetup } | null;
  finishLeg(r: RunState, node: number, result: LegResult): void;
  save(r: RunState): string;
  /** Null when it is not ours or from another version. */
  load(text: string): RunState | null;
}
