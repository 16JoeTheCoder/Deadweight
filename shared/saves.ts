// Slice 12 Stage 4: Save envelopes (pure TS, no Node/DOM imports), weekly save refusal, and new-group seat/ultimate/core reassignment.
import { makeRng } from './gen/kit.ts';
import { SAVE_VERSION, type RunState } from './road-types.ts';
import { load, save } from './run.ts';

export { SAVE_VERSION };

/** Server-signed save envelope: key id, save version, serialized JSON payload, and HMAC-SHA256 hex digest. */
export interface SaveEnvelope {
  kid: string;
  v: number;
  payload: string;
  mac: string;
}

export interface GroupAssignment {
  /** Assigned `[ultId, cooldownS]` per seat in order `0 .. seatCount - 1`. */
  seats: [number, number][];
  /** Spare ultimate core ids returned to the pool in deterministic seed-fixed order. */
  spareCores: number[];
}

/** True when a run is a Weekly Road run (saves are never produced or accepted). */
export const isWeeklySave = (run: RunState): boolean => Boolean(run.open?.weekly);
export const canSave = (run: RunState): boolean => !isWeeklySave(run);

/** Serialize a saveable run to JSON. Returns null for weekly road runs. */
export function exportSave(run: RunState): string | null {
  if (isWeeklySave(run)) return null;
  return save(run);
}

/** Validate the structural shape of a SaveEnvelope without checking its cryptographic MAC. */
export function parseEnvelope(raw: unknown): SaveEnvelope | null {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw as Record<string, unknown>;
  if (typeof e.kid !== 'string' || !e.kid || e.kid.length > 64) return null;
  if (typeof e.v !== 'number' || !Number.isInteger(e.v) || e.v < 1 || e.v > 64) return null;
  if (typeof e.payload !== 'string' || e.payload.length < 2 || e.payload.length > 60_000) return null;
  if (typeof e.mac !== 'string' || e.mac.length > 128) return null;
  return { kid: e.kid, v: e.v, payload: e.payload, mac: e.mac };
}

/** Parse either a SaveEnvelope JSON string or a raw RunState JSON string. */
export function loadSaveText(text: string): { run: RunState | null; envelope: SaveEnvelope | null } {
  if (!text) return { run: null, envelope: null };
  try {
    const parsed = JSON.parse(text) as unknown;
    const env = parseEnvelope(parsed);
    if (env) {
      const run = load(env.payload);
      if (!run || isWeeklySave(run)) return { run: null, envelope: env };
      return { run, envelope: env };
    }
  } catch {
    return { run: null, envelope: null };
  }
  const run = load(text);
  if (!run || isWeeklySave(run)) return { run: null, envelope: null };
  return { run, envelope: null };
}

/**
 * Reassign seats when a new group loads a save:
 * - Players take seats `0 .. seatCount - 1` in order and inherit those seats' ultimates and cooldowns.
 * - Any spare cores from seats beyond `seatCount` return to the pool in a deterministic order fixed by `seed`.
 */
export function reassignGroup(run: RunState, seatCount: number, seed = run.seed): GroupAssignment {
  const n = Math.max(0, Math.min(6, Math.floor(seatCount)));
  const cp = run.open;
  const savedSeats: [number, number][] = cp?.seats
    ? cp.seats.map(([u, cd]) => [u, cd])
    : cp?.crewUlts
      ? cp.crewUlts.map(([, u, cd]) => [u, cd])
      : [];

  const assigned: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const s = savedSeats[i];
    assigned.push(s ? [s[0], s[1]] : [0, 0]);
  }

  const spare: number[] = [];
  for (let i = n; i < savedSeats.length; i++) {
    if (savedSeats[i][0] > 0) spare.push(savedSeats[i][0]);
  }
  // Deterministic shuffle by run seed so spare cores return to the pool in a fixed order.
  const r = makeRng((seed ^ 0x53454154) >>> 0);
  const spareCores = spare.length > 1 ? r.shuffle(spare) : spare;

  if (cp) {
    cp.seats = assigned.map(([u, cd]) => [u, cd]);
  }
  return { seats: assigned, spareCores };
}
