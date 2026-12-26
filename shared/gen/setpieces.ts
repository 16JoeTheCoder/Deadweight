// Slice 9 Stage 2: Seeded Dead Road set pieces — big telegraphed events with strict placement rules:
// 3 on a short trip (~15 km), 5 on a long trip (~30 km), never the same one twice, never within 3 km of each other,
// none in the first or last 2 km (drop rather than squeeze!). Includes deterministic bridge-collapse span switching.
import { CHUNK } from '../frame.ts';
import type { Highway } from './highway.ts';
import { makeRng } from './kit.ts';
import { TRIP_CHUNKS, type TripLength } from './network.ts';

export type SetPieceKind = 'bridge-collapse' | 'overpass-waterfall' | 'field-stampede' | 'tanker-chain' | 'dark-tunnel';
const ALL_KINDS: readonly SetPieceKind[] = ['bridge-collapse', 'overpass-waterfall', 'field-stampede', 'tanker-chain', 'dark-tunnel'];

export const SETPIECE_MIN_GAP_M = 3000;
export const SETPIECE_END_MARGIN_M = 2000;
/** Telegraphed lead in ticks (3.0 s @ 60 Hz) before a set piece triggers. */
export const TELEGRAPH_TICKS = 180;
/** Bridge span failure step interval in ticks (1.2 s per span behind the rear truck). */
export const BRIDGE_SPAN_TICKS = 72;
export const BRIDGE_SPANS = 6;

export interface SetPiece {
  id: number;
  kind: SetPieceKind;
  chunk: number;
  z: number;
  x: number;
  /** True once triggered or destroyed (saved in Save v4). */
  used: boolean;
}

/** Deterministic bridge collapse schedule announced ahead so client and server drop each span on the exact same tick! */
export interface BridgeCollapse {
  setPieceId: number;
  startZ: number;
  spanLength: number;
  /** Tick the first span begins cracking (telegraph), and tick each span 0..BRIDGE_SPANS-1 drops. */
  announceTick: number;
  dropTicks: number[];
}

export function planBridgeCollapse(setPieceId: number, startZ: number, announceTick: number): BridgeCollapse {
  const dropTicks: number[] = [];
  for (let i = 0; i < BRIDGE_SPANS; i++) {
    dropTicks.push(announceTick + TELEGRAPH_TICKS + i * BRIDGE_SPAN_TICKS);
  }
  return { setPieceId, startZ, spanLength: 18, announceTick, dropTicks };
}

/** Exact deterministic span solidity check run identically on client and server at `tick`. */
export function bridgeSpanSolid(b: BridgeCollapse, span: number, tick: number): boolean {
  if (span < 0 || span >= b.dropTicks.length) return true;
  return tick < b.dropTicks[span];
}

/** Plan non-repeating set pieces along a Dead Road trip, respecting 3 km spacing & 2 km end margins. */
export function planSetPieces(road: Highway, length: TripLength): SetPiece[] {
  const totalM = TRIP_CHUNKS[length] * CHUNK;
  const r = makeRng((road.seed ^ 0x53455450 ^ (length === 'story' ? 199 : length === 'long' ? 99 : 33)) >>> 0);
  const want = length === 'story' || length === 'long' ? 5 : 3;
  const pool = r.shuffle([...ALL_KINDS]);
  // Guarantee bridge-collapse is included in every Dead Road trip (Gate 2 requirement!).
  if (!pool.slice(0, want).includes('bridge-collapse')) {
    const idx = pool.indexOf('bridge-collapse');
    pool[idx] = pool[0];
    pool[0] = 'bridge-collapse';
  }

  const usableStart = SETPIECE_END_MARGIN_M;
  const usableEnd = totalM - SETPIECE_END_MARGIN_M;
  const usableSpan = usableEnd - usableStart;
  if (usableSpan < 0) return [];

  const out: SetPiece[] = [];
  let cursor = usableStart + r.int(150, 650);
  for (let i = 0; i < want && i < pool.length; i++) {
    if (cursor > usableEnd) break; // Drop rather than squeeze!
    const chunk = Math.floor(cursor / CHUNK);
    const z = (chunk + 0.5) * CHUNK;
    if (z < usableStart || z > usableEnd) break;
    if (out.length > 0 && z - out[out.length - 1].z < SETPIECE_MIN_GAP_M) break;
    out.push({
      id: out.length,
      kind: pool[i],
      chunk,
      z,
      x: Math.round(road.x(z) * 10) / 10,
      used: false,
    });
    cursor = z + SETPIECE_MIN_GAP_M + r.int(200, length === 'long' ? 2200 : 850);
  }
  return out;
}
