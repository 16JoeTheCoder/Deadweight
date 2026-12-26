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
