// Browser-local persistent player profile and 3 save slots (separate from live run state).
// Truck photo JPEG data URLs are stored under their own key beside each save, never inside the save envelope.
import { COMMON } from '@shared/upgrades';

export const PROFILE_KEY = 'deadweight.profile';
export const SLOT_COUNT = 3;
const slotKey = (slot: number): string => `deadweight.slot.${slot}`;
const photoKeyOf = (slot: number): string => `deadweight.slot.photo.${slot}`;

export interface Profile {
  /** Bitmask (u32) of every upgrade ever found; always includes COMMON. */
  blueprints: number;
  junkFound: number;
  awards: Record<string, number>;
  furthestLeg: Record<string, number>;
  voice: number;
  patch: number;
}

export interface SlotMeta {
  track: string;
  runLength: string | number;
  leg: number;
  distance: number;
  scrap: number;
  kitsCount: number;
}

export interface SaveSlot {
  slot: number;
  label: string;
  savedAt: number;
  verified: boolean;
  envelope: Record<string, unknown>;
  meta: SlotMeta;
  photoKey?: string;
}

export type SaveSlotInput = Omit<SaveSlot, 'slot' | 'photoKey'>;

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);

function readStorage(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function writeStorage(key: string, value: string): boolean {
  try { localStorage.setItem(key, value); return true; } catch { return false; }
}
function removeStorage(key: string): void {
  try { localStorage.removeItem(key); } catch { /* private window */ }
}

function cleanNumMap(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isRec(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[k] = v;
  }
  return out;
}

function defaultProfile(): Profile {
  return {
    blueprints: COMMON >>> 0,
    junkFound: 0,
    awards: {},
    furthestLeg: {},
    voice: 0,
    patch: 0,
  };
}

let cached: Profile | null = null;

/** Load the player's persistent profile from localStorage (defaults cleanly if missing or corrupt). */
export function loadProfile(): Profile {
  const raw = readStorage(PROFILE_KEY);
  if (!raw) { cached = defaultProfile(); return cached; }
  try {
    const p = JSON.parse(raw) as unknown;
    if (!isRec(p)) { cached = defaultProfile(); return cached; }
    cached = {
      blueprints: ((num(p.blueprints, 0) >>> 0) | COMMON) >>> 0,
      junkFound: Math.max(0, Math.floor(num(p.junkFound, 0))),
      awards: cleanNumMap(p.awards),
      furthestLeg: cleanNumMap(p.furthestLeg),
      voice: Math.max(0, Math.floor(num(p.voice, 0))),
      patch: Math.max(0, Math.floor(num(p.patch, 0))),
    };
    return cached;
  } catch {
    cached = defaultProfile();
    return cached;
  }
}

/** Save profile (defaults to cached profile if omitted). */
export function saveProfile(p?: Profile): void {
  const target = p ?? cached ?? loadProfile();
  target.blueprints = ((target.blueprints >>> 0) | COMMON) >>> 0;
  cached = target;
  writeStorage(PROFILE_KEY, JSON.stringify(target));
}

/** Merge newly discovered blueprint bits into the profile and persist. */
export function recordBlueprint(bits: number): number {
  const p = cached ?? loadProfile();
  const next = ((p.blueprints | (bits >>> 0) | COMMON) >>> 0);
  if (next !== p.blueprints) {
    p.blueprints = next;
    saveProfile(p);
  }
  return p.blueprints;
}

/** Record the furthest leg reached on a track (e.g. 'desert', 'europe'). */
export function recordLeg(track: string, leg: number): number {
  const p = cached ?? loadProfile();
  const key = track || 'desert';
  const prev = p.furthestLeg[key] ?? 0;
  const clean = Math.max(0, Math.floor(leg));
  if (clean > prev) {
    p.furthestLeg[key] = clean;
    saveProfile(p);
  }
  return p.furthestLeg[key] ?? 0;
}

/** Increment an award wall counter and persist. */
export function recordAward(id: string): number {
  const p = cached ?? loadProfile();
  const next = (p.awards[id] ?? 0) + 1;
  p.awards[id] = next;
  saveProfile(p);
  return next;
}

function cleanMeta(raw: unknown): SlotMeta {
  const r = isRec(raw) ? raw : {};
  return {
    track: str(r.track, 'desert'),
    runLength: Math.max(1, Math.floor(num(r.runLength, 1))),
    leg: Math.max(0, Math.floor(num(r.leg, 0))),
    distance: Math.max(0, num(r.distance, 0)),
    scrap: Math.max(0, Math.floor(num(r.scrap, 0))),
    kitsCount: Math.max(0, Math.floor(num(r.kitsCount, 0))),
  };
}

function cleanSlot(slot: number, raw: unknown): SaveSlot | null {
  if (!isRec(raw) || !isRec(raw.envelope)) return null;
  const photoKey = typeof raw.photoKey === 'string' && raw.photoKey ? raw.photoKey : undefined;
  return {
    slot,
    label: str(raw.label, `Slot ${slot + 1}`).slice(0, 64),
    savedAt: Math.max(0, Math.floor(num(raw.savedAt, Date.now()))),
    verified: Boolean(raw.verified),
    envelope: raw.envelope,
    meta: cleanMeta(raw.meta),
    ...(photoKey ? { photoKey } : {}),
  };
}

/** Read all 3 save slots (missing/corrupt slots return null). */
export function listSlots(): (SaveSlot | null)[] {
  const out: (SaveSlot | null)[] = [];
  for (let i = 0; i < SLOT_COUNT; i++) {
    const raw = readStorage(slotKey(i));
    if (!raw) { out.push(null); continue; }
    try { out.push(cleanSlot(i, JSON.parse(raw))); } catch { out.push(null); }
  }
  return out;
}

/** Read the optional truck photo JPEG data URL stored beside a slot. */
export function getSlotPhoto(slot: number): string | null {
  if (slot < 0 || slot >= SLOT_COUNT) return null;
  return readStorage(photoKeyOf(slot));
}

/** Save a run envelope to slot `0..2`. Photo data URL is stored separately, never inside `envelope`. */
export function saveSlot(slot: number, entry: SaveSlotInput, photoDataUrl?: string): SaveSlot {
  if (slot < 0 || slot >= SLOT_COUNT) throw new RangeError(`Invalid save slot ${slot}`);
  const envCopy: Record<string, unknown> = { ...entry.envelope };
  // Never allow photo data URLs inside the save envelope.
  if ('photo' in envCopy) delete envCopy.photo;
  if ('photoDataUrl' in envCopy) delete envCopy.photoDataUrl;

  let photoKey: string | undefined;
  if (photoDataUrl && photoDataUrl.startsWith('data:image/')) {
    const pk = photoKeyOf(slot);
    if (writeStorage(pk, photoDataUrl)) photoKey = pk;
  } else if (photoDataUrl === '') {
    removeStorage(photoKeyOf(slot));
  } else {
    const existing = readStorage(photoKeyOf(slot));
    if (existing) photoKey = photoKeyOf(slot);
  }

  const saved: SaveSlot = {
    slot,
    label: str(entry.label, `Slot ${slot + 1}`).slice(0, 64),
    savedAt: Math.max(0, Math.floor(num(entry.savedAt, Date.now()))),
    verified: Boolean(entry.verified),
    envelope: envCopy,
    meta: cleanMeta(entry.meta),
    ...(photoKey ? { photoKey } : {}),
  };
  writeStorage(slotKey(slot), JSON.stringify(saved));
  return saved;
}

/** Delete a save slot and its associated truck photo. */
export function deleteSlot(slot: number): void {
  if (slot < 0 || slot >= SLOT_COUNT) return;
  removeStorage(slotKey(slot));
  removeStorage(photoKeyOf(slot));
}

/** Download a save slot as a `.json` file (excludes separate local photo blob). */
export function exportSlotFile(slot: number): boolean {
  if (slot < 0 || slot >= SLOT_COUNT) return false;
  const raw = readStorage(slotKey(slot));
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw) as unknown;
    const cleaned = cleanSlot(slot, parsed);
    if (!cleaned) return false;
    const payload = {
      label: cleaned.label,
      savedAt: cleaned.savedAt,
      verified: cleaned.verified,
      envelope: cleaned.envelope,
      meta: cleaned.meta,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = cleaned.label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `slot-${slot + 1}`;
    a.download = `deadweight-${slug}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}

/**
 * Validate an imported JSON save string. Accepts either a full slot wrapper (`{ label, meta, envelope }`)
 * or a bare envelope (`{ version, data, sig? }`). Unsigned imports are always marked `verified: false`.
 */
export function importSlotFile(jsonText: string): SaveSlotInput | null {
  if (typeof jsonText !== 'string' || jsonText.length < 2 || jsonText.length > 512_000) return null;
  let parsed: unknown;
  try { parsed = JSON.parse(jsonText); } catch { return null; }
  if (!isRec(parsed)) return null;

  let envelope: Record<string, unknown>;
  let label = 'Imported save';
  let savedAt = Date.now();
  let metaRaw: unknown = parsed.meta;
  let hasSig = false;

  if (isRec(parsed.envelope)) {
    envelope = { ...parsed.envelope };
    label = str(parsed.label, label).slice(0, 64);
    savedAt = Math.max(0, Math.floor(num(parsed.savedAt, savedAt)));
    hasSig = typeof parsed.envelope.sig === 'string' && parsed.envelope.sig.length > 0;
  } else if ('data' in parsed || 'version' in parsed || 'kit' in parsed || 'run' in parsed) {
    envelope = { ...parsed };
    hasSig = typeof parsed.sig === 'string' && parsed.sig.length > 0;
  } else {
    return null;
  }

  // Strip embedded photos so envelopes stay clean and small.
  delete envelope.photo;
  delete envelope.photoDataUrl;

  return {
    label,
    savedAt,
    // Client cannot verify HMAC signatures offline — unsigned imports are always false;
    // signed imports stay false until server verifies them on load.
    verified: false && hasSig,
    envelope,
    meta: cleanMeta(metaRaw),
  };
}
