// Files left out of the first download (see tools/late.mjs): fetched once the menu is up, or when first asked for after that,
// and kept in the browser's own store. A fetch that fails is tried again for as long as it takes; whoever waits draws a stand-in.
import { LATE } from './late-list';

const STORE = 'deadweight-late-v1', AGAIN_MS = 2000, SLOWEST_MS = 60000;
const base = `${import.meta.env?.BASE_URL ?? '/'}assets/stream/late/`;
const got = new Map<string, Promise<ArrayBuffer>>();
let start!: () => void;
/** Nothing is asked for before the first screen is there, so as not to hold it up. */
const started = new Promise<void>((r) => { start = r; });

export const isLate = (key: string): boolean => key in LATE;

let store: Promise<Cache | null> | null = null;
/** Files of an older build go. */
const open = (): Promise<Cache | null> => store ??= (async () => {
  if (typeof caches === 'undefined') return null;
  try {
    const c = await caches.open(STORE), live = new Set(Object.values(LATE).map((f) => new URL(base + f.file, location.href).href));
    for (const r of await c.keys()) if (!live.has(r.url)) await c.delete(r);
    return c;
  } catch { return null; }
})();

async function load(key: string): Promise<ArrayBuffer> {
  const { file, bytes } = LATE[key], url = base + file;
  for (let wait = AGAIN_MS; ; wait = Math.min(SLOWEST_MS, wait * 2)) {
    try {
      const c = await open(), had = await (await c?.match(url).catch(() => undefined))?.arrayBuffer();
      if (had?.byteLength === bytes) return had;
      const r = await fetch(url);
      if (!r.ok) throw new Error(`${r.status}`);
      const buf = await r.arrayBuffer();
      if (buf.byteLength !== bytes) throw new Error(`${buf.byteLength} of ${bytes} bytes`);
      void c?.put(url, new Response(buf.slice(0))).catch(() => {});
      return buf;
    } catch (e) {
      console.warn(`${file} did not come, trying again`, e);
      // Sooner if the line comes back.
      await new Promise<void>((done) => { const go = (): void => { clearTimeout(t); removeEventListener('online', go); done(); }, t = setTimeout(go, wait); addEventListener('online', go); });
    }
  }
}

/** The bytes of one file, a copy each time. Never fails: it waits until it has them. */
export function late(key: string): Promise<ArrayBuffer> {
  let p = got.get(key);
  if (!p) got.set(key, p = started.then(() => load(key)));
  return p.then((b) => b.slice(0));
}

/** The menu is up: fetch everything that was left behind, in the list's order. */
export function fetchLate(): void {
  start();
  for (const key of Object.keys(LATE)) void late(key);
}
