// What a room and the screens in it say to each other. Text frames carry these as JSON; binary frames carry the game itself.
import type { LegSpec, MatchOptions } from './match.ts';
import type { OpenSpec } from './open.ts';
import type { TrackId } from './gen/tracks.ts';
import type { RoadConditionId } from './conditions.ts';
import type { Difficulty } from './tuning.ts';
import type { LegResult, OpenCheckpoint, RoadSetup, RunState } from './road-types.ts';
import type { SaveEnvelope } from './saves.ts';

export const ROOM = { most: 6, fill: 5, code: 6, name: 14, letters: 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' } as const;
export const ROOM_MODES = ['haul', 'dead', 'dead-long', 'dead-story', 'open', 'open-long', 'open-story', 'weekly', 'road', 'extract', 'holdout', 'skirmish'] as const;
export type RoomMode = (typeof ROOM_MODES)[number];
/** `here`: connected now. An empty seat is null; the number of a seat is the number of the machine in the crew. */
export interface Seat { name: string; ready: boolean; here: boolean }
export interface RoomState { code: string; mode: RoomMode; track?: TrackId; conditions?: RoadConditionId[]; difficulty?: Difficulty; hostMode?: boolean; host: number; seats: (Seat | null)[]; phase: 'lobby' | 'truck' | 'play'; run: RunState | null; /** What just happened, for the truck. */ news: string }
/** Everything a screen needs to build the same place. */
export interface Start { gen: number; mode: 'open' | 'road' | 'skirmish'; seed: number; leg?: LegSpec; road?: RoadSetup; open?: OpenSpec }

export type ToRoom =
  /** `build`: which page is speaking; `dev` for one that was never built. */
  | { t: 'make'; name: string; build?: string; blueprints?: number } | { t: 'join'; name: string; code: string; key?: string; build?: string; blueprints?: number }
  | { t: 'name'; name: string } | { t: 'ready'; on: boolean } | { t: 'mode'; mode: RoomMode } | { t: 'track'; track: TrackId } | { t: 'conditions'; conditions: RoadConditionId[] } | { t: 'difficulty'; difficulty: Difficulty } | { t: 'host-mode'; on: boolean } | { t: 'blueprints'; bits: number }
  | { t: 'start'; save?: string; sling?: boolean; startLeg?: number; runLength?: 'short' | 'long' | 'story' | 'haul'; weekly?: boolean; track?: TrackId; conditions?: RoadConditionId[] }
  | { t: 'host-who'; gen: number; bodies: number[] }
  | { t: 'host-checkpoint'; gen: number; cp: OpenCheckpoint }
  | { t: 'host-over'; gen: number; result: LegResult | null; won: boolean; wave: number; progress: number }
  | { t: 'save-get' }
  | { t: 'truck'; op: string; args: unknown[] } | { t: 'drive'; node: number } | { t: 'answer'; node: number; choice: number }
  | { t: 'lobby' } | { t: 'leave' } | { t: 'say'; text: string } | /** `fixes`: times this screen had to be put right since the last one. */
  { t: 'ping'; at: number; fixes?: number };
export type FromRoom =
  | { t: 'seat'; seat: number; key: string; code: string } | { t: 'room'; room: RoomState } | { t: 'start'; start: Start }
  /** Which body each seat drives, by number; -1 for none. */
  | { t: 'who'; bodies: number[] } | { t: 'say'; seat: number; text: string }
  | { t: 'save'; envelope: SaveEnvelope | null; weekly?: boolean; unverified?: boolean }
  | { t: 'save-status'; verified: boolean; kid: string | null }
  | { t: 'host-start'; gen: number; options: MatchOptions; seats: number[] }
  | { t: 'host-join'; gen: number; seat: number; fresh: boolean }
  | { t: 'host-gone'; gen: number; seat: number }
  | { t: 'host-stop'; gen: number }
  | { t: 'over'; result: LegResult | null; won: boolean; wave: number; progress: number }
  /** The server goes down for a moment, and comes back with the same rooms. */
  | { t: 'restart'; seconds: number }
  /** `old`: the page is of another build and has to be loaded again. */
  | { t: 'no'; why: 'code' | 'full' | 'busy' | 'load' | 'slow' | 'old' } | { t: 'pong'; at: number };

/** Longest typed message; what is left of one after cleaning. */
export const SAY = 80;
export const cleanSay = (s: unknown): string => (typeof s === 'string' ? s.normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, SAY) : '');
/** Letters, digits and a few marks; one line, no longer than fits over a head. */
export const cleanName = (s: unknown): string => (typeof s === 'string' ? s.normalize('NFC').replace(/[^\p{L}\p{N} _.'-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, ROOM.name) : '') || 'Player';
export const cleanCode = (s: unknown): string => (typeof s === 'string' ? s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, ROOM.code) : '');
