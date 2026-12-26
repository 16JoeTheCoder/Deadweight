// Key binds as plain data, so the rule for adding new actions to old saved settings can be tested without a browser.

/** Free keys offered to a new action whose own default is already in use, in order. */
const SPARE = ['KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP', 'KeyK', 'KeyM', 'Digit4', 'Digit5', 'Digit6', 'Mouse3', 'Mouse4', 'CapsLock'];

/**
 * Merge saved binds with the defaults. Saved keys always win; an action the save does not know takes its default,
 * else the first spare key, else none ('').
 */
export function mergeBinds<A extends string>(defaults: Record<A, string>, saved: Record<string, unknown>): Record<A, string> {
  const out = { ...defaults }, list = Object.keys(defaults) as A[], known = list.filter((a) => typeof saved[a] === 'string');
  const used = new Set<string>();
  for (const a of known) { out[a] = saved[a] as string; used.add(out[a]); }
  for (const a of list) {
    if (known.includes(a)) continue;
    const key = [defaults[a], ...SPARE].find((k) => !used.has(k)) ?? '';
    out[a] = key;
    if (key) used.add(key);
  }
  return out;
}

/** Version of the default keys. 1: cover on T, one key for everything the body can do, fewer keys altogether. */
export const BINDS = 1;
/** Actions whose key moved, and which take it now from whatever else had it. */
const MOVED = ['cover', 'camera', 'ping'];
/** Saved keys from before the current set: those that moved start over, everything else stays as the player had it. */
export function upgradeBinds(saved: Record<string, unknown>, version: number, defaults: Record<string, string>): Record<string, unknown> {
  if (version >= BINDS) return saved;
  const taken = MOVED.map((a) => defaults[a]);
  return { ...Object.fromEntries(Object.entries(saved).filter(([a, k]) => a in defaults && !taken.includes(k as string))), ...Object.fromEntries(MOVED.filter((a) => a in defaults).map((a) => [a, defaults[a]])) };
}
