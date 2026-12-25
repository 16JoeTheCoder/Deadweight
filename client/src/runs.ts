// The run in progress, what past runs opened, and the postcards: kept in this browser only.
import { earned, load, newRun, save as pack } from '@shared/run';
import type { RunState } from '@shared/road-types';

const RUN = 'deadweight.run', FRIENDS = 'deadweight.friends', OPEN = 'deadweight.unlocks', MOST = 12;
const read = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null): void => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private window: the run lives as long as the page */ } };

export const unlocks = (): string[] => { try { const l = JSON.parse(read(OPEN) ?? '[]'); return Array.isArray(l) ? l.filter((x) => typeof x === 'string') : []; } catch { return []; } };
/** The run last played with friends: whoever makes the next room brings it. */
export const shared = { get text(): string { return read(FRIENDS) ?? ''; }, set(r: RunState | null): void { write(FRIENDS, r && r.phase === 'truck' ? pack(r) : null); } };
export let run: RunState | null = load(read(RUN) ?? '');
if (run?.phase === 'over') run = null;
export function keep(): void {
  if (!run) { write(RUN, null); return; }
  write(OPEN, JSON.stringify([...new Set([...unlocks(), ...earned(run)])]));
  write(RUN, run.phase === 'over' ? null : pack(run));
}
export function begin(): RunState { run = newRun(Math.floor(Math.random() * 0xffffffff), unlocks()); void cards.clear(); keep(); return run; }
export function forget(): void { run = null; write(RUN, null); }

function db(): Promise<IDBDatabase> {
  return new Promise((ok, no) => { const q = indexedDB.open('deadweight', 1); q.onupgradeneeded = () => q.result.createObjectStore('cards', { autoIncrement: true }); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
}
async function store<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  try { const d = await db(); return await new Promise((ok) => { const q = f(d.transaction('cards', mode).objectStore('cards')); q.onsuccess = () => { ok(q.result); d.close(); }; q.onerror = () => { ok(null); d.close(); }; }); } catch { return null; }
}
export interface Card { name: string; image: Blob }
export const cards = {
  clear: () => store('readwrite', (s) => s.clear()),
  all: async (): Promise<Card[]> => ((await store('readonly', (s) => s.getAll())) as Card[] | null) ?? [],
  add: async (c: Card): Promise<void> => { if ((await cards.all()).length < MOST) await store('readwrite', (s) => s.add(c)); },
};
