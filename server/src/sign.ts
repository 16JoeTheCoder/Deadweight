// Slice 12 Stage 4: HMAC-SHA256 save envelope signing, verification, and key rotation.
// Keys live in `<stateDir>/keys.json` (auto-generated on first start, old keys kept for verification).
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RunState } from '../../shared/road-types.ts';
import { SAVE_VERSION, isWeeklySave, parseEnvelope, type SaveEnvelope } from '../../shared/saves.ts';
import { load, save } from '../../shared/run.ts';

export interface KeyEntry {
  kid: string;
  /** Hex-encoded 256-bit HMAC secret. */
  secret: string;
  created: number;
}

export interface Keyring {
  active: string;
  keys: Record<string, KeyEntry>;
}

export interface VerifyResult {
  /** True if the JSON/schema loaded cleanly (even if unverified). False only if corrupt or disallowed (e.g. weekly). */
  ok: boolean;
  /** True only if the envelope signature verified against a known key in the keyring. */
  verified: boolean;
  payload: RunState | null;
  kid: string | null;
}

const KEYS_FILE = 'keys.json';

function makeKeyEntry(): KeyEntry {
  return {
    kid: `k_${randomBytes(6).toString('hex')}`,
    secret: randomBytes(32).toString('hex'),
    created: Date.now(),
  };
}

function hmacFor(secretHex: string, kid: string, v: number, payload: string): string {
  return createHmac('sha256', Buffer.from(secretHex, 'hex'))
    .update(`${kid}.${v}.${payload}`, 'utf8')
    .digest('hex');
}

/** Persist keyring atomically (mode 0600). */
export function saveKeyring(dir: string, ring: Keyring): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, KEYS_FILE);
  const text = JSON.stringify(ring, null, 2);
  writeFileSync(`${file}.new`, text, { mode: 0o600 });
  renameSync(`${file}.new`, file);
}

/** Load keyring from `<dir>/keys.json`, auto-generating an initial signing key on first start. */
export function loadOrCreateKeyring(dir: string): Keyring {
  const file = join(dir, KEYS_FILE);
  if (existsSync(file)) {
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<Keyring>;
      if (parsed && typeof parsed.active === 'string' && parsed.keys && typeof parsed.keys === 'object' && parsed.keys[parsed.active]) {
        return { active: parsed.active, keys: parsed.keys };
      }
    } catch {
      // Regenerate below if corrupt.
    }
  }
  const entry = makeKeyEntry();
  const ring: Keyring = { active: entry.kid, keys: { [entry.kid]: entry } };
  saveKeyring(dir, ring);
  return ring;
}

/** Rotate active signing key while keeping all previous keys in `ring.keys` so old saves remain verifiable. */
export function rotateKey(ring: Keyring, dir?: string): string {
  const entry = makeKeyEntry();
  while (ring.keys[entry.kid]) entry.kid = `k_${randomBytes(6).toString('hex')}`;
  ring.keys[entry.kid] = entry;
  ring.active = entry.kid;
  if (dir) saveKeyring(dir, ring);
  return entry.kid;
}

/** Sign a RunState into a SaveEnvelope. Returns null for weekly road saves (never saved). */
export function signSave(run: RunState, ring: Keyring): SaveEnvelope | null {
  if (isWeeklySave(run)) return null;
  const entry = ring.keys[ring.active];
  if (!entry) return null;
  const payload = save(run);
  const v = run.version ?? SAVE_VERSION;
  const mac = hmacFor(entry.secret, entry.kid, v, payload);
  return { kid: entry.kid, v, payload, mac };
}

/**
 * Verify a SaveEnvelope (or raw save JSON string) against a keyring.
 * - Tampered MAC or missing key (e.g. host-mode unsigned save) still loads with `ok: true, verified: false`.
 * - Corrupt JSON, invalid schema, or weekly-road saves return `ok: false, verified: false, payload: null`.
 */
export function verifySave(input: SaveEnvelope | string, ring: Keyring): VerifyResult {
  let env: SaveEnvelope | null = null;
  let rawText = '';

  if (typeof input === 'string') {
    rawText = input;
    try {
      const parsed = JSON.parse(input) as unknown;
      env = parseEnvelope(parsed);
    } catch {
      return { ok: false, verified: false, payload: null, kid: null };
    }
  } else {
    env = parseEnvelope(input);
    if (!env) return { ok: false, verified: false, payload: null, kid: null };
  }

  // Raw unsigned save (e.g. host mode): load with verified: false.
  if (!env) {
    const run = load(rawText);
    if (!run || isWeeklySave(run)) return { ok: false, verified: false, payload: null, kid: null };
    return { ok: true, verified: false, payload: run, kid: null };
  }

  const run = load(env.payload);
  if (!run || isWeeklySave(run)) return { ok: false, verified: false, payload: null, kid: env.kid };

  const entry = ring.keys[env.kid];
  if (!entry) {
    return { ok: true, verified: false, payload: run, kid: env.kid };
  }

  const expected = hmacFor(entry.secret, env.kid, env.v, env.payload);
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(env.mac, 'hex');
  const verified = a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
  return { ok: true, verified, payload: run, kid: env.kid };
}
