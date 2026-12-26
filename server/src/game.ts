// One room's fight on a thread of its own: building a map here never makes another room stutter, and a crash ends one game only.
import { parentPort, workerData } from 'node:worker_threads';
import { Phase } from '../../shared/skirmish.ts';
import { RoadPhase } from '../../shared/road-types.ts';
import { Match, type MatchOptions } from '../../shared/match.ts';
import type { Client, Transport } from '../../shared/net.ts';
import type { LegResult, OpenCheckpoint } from '../../shared/road-types.ts';
import { DT } from '../../shared/tuning.ts';
import { PACK } from '../../shared/questions.ts';
import { existsSync, readFileSync } from 'node:fs';

export interface GameData { options: MatchOptions; gen: number; seats: number[]; /** The stress test: keeps up the worst fight there can be. */ stress?: boolean }
/** Ten seconds of ticks in ms, and what this room holds in memory. */
export interface RoomLoad { ms: number; p50: number; p99: number; worst: number; heapMb: number; bufferMb: number }
export type ToGame = { t: 'in'; seat: number; data: Uint8Array } | { t: 'join'; seat: number; fresh: boolean } | { t: 'gone'; seat: number };
export type FromGame =
  | { t: 'out'; seat: number; data: Uint8Array } | { t: 'ready' } | { t: 'who'; bodies: number[] } | { t: 'load' } & RoomLoad
  | { t: 'checkpoint'; cp: OpenCheckpoint }
  | { t: 'over'; result: LegResult | null; won: boolean; wave: number; progress: number };

// The same questions as the page has; without them, sums.
for (const dir of ['dist', 'public']) { const f = new URL(`../../client/${dir}/data/questions.json`, import.meta.url); if (!PACK.rows.length && existsSync(f)) PACK.rows = JSON.parse(readFileSync(f, 'utf8')).questions; }

/** The body each seat drove last, for when its owner comes back. */
const had = new Map<number, Client['player']>();
const port = parentPort!, { options, gen, seats, stress } = workerData as GameData;
const match = new Match(options), sat = new Map<number, { client: Client; inbox: Uint8Array[] }>();
const say = (m: FromGame, move: ArrayBuffer[] = []): void => port.postMessage(m, move);
if (match.open?.trip) match.open.trip.onCheckpoint = (cp) => say({ t: 'checkpoint', cp });
if (match.open?.dead) match.open.dead.onCheckpoint = (cp) => say({ t: 'checkpoint', cp });
if (match.open?.haul) match.open.haul.onCheckpoint = (cp) => say({ t: 'checkpoint', cp });

function gone(seat: number): void { const s = sat.get(seat); if (s) { had.set(seat, s.client.player); match.detach(s.client); sat.delete(seat); } }
/** `slot`: at the start everyone gets the machine of their seat; later a newcomer gets the best one and somebody returning their own. */
function join(seat: number, slot = -1, fresh = true): void {
  // A new page counts its commands from the start again, so the old line has to go first.
  gone(seat);
  const inbox: Uint8Array[] = [], link: Transport = {
    // The first byte says which game this belongs to, so nothing old is mixed into the next one.
    send: (d) => { const data = new Uint8Array(d.length + 1); data[0] = gen & 255; data.set(d, 1); say({ t: 'out', seat, data }, [data.buffer]); },
    receive: () => inbox.shift() ?? null,
  };
  sat.set(seat, { client: match.attach(link, slot, fresh ? null : had.get(seat) ?? null), inbox });
}
port.on('message', (m: ToGame) => {
  if (m.t === 'join') join(m.seat, -1, m.fresh);
  else if (m.t === 'gone') gone(m.seat);
  else { const s = sat.get(m.seat); if (s && s.inbox.length < 30) s.inbox.push(m.data); }
});
for (const s of seats) join(s, s);
const more = stress ? (await import('../test/stress/fill.ts')).fill(match) : null;
say({ t: 'ready' });
const LOOK = 600, took = new Float32Array(LOOK);

let last = performance.now(), owed = 0, who = '', over = false, ticks = 0, end = 0;
setInterval(() => {
  const now = performance.now();
  owed = Math.min(owed + (now - last) / 1000, DT * 6); last = now;
  while (owed >= DT) {
    owed -= DT;
    const t0 = performance.now();
    match.tick(); more?.();
    took[ticks % LOOK] = performance.now() - t0;
    if (++ticks % 30 === 0) {
      const bodies = Array.from({ length: 6 }, (_, i) => sat.get(i)?.client.player.id ?? -1), key = bodies.join();
      if (key !== who) { who = key; say({ t: 'who', bodies }); }
    }
    if (ticks % LOOK === 0) {
      const m = process.memoryUsage(), mean = took.reduce((a, b) => a + b, 0) / LOOK; took.sort();
      say({ t: 'load', ms: mean, p50: took[LOOK >> 1], p99: took[Math.floor(LOOK * 0.99)], worst: took[LOOK - 1], heapMb: m.heapUsed / 1e6, bufferMb: m.arrayBuffers / 1e6 });
    }
    const { road, skirmish, open } = match, ov = open?.trip?.view ?? open?.dead?.view ?? open?.haul?.view;
    if (!over && (ov ? ov.phase >= RoadPhase.WON : road ? road.view.phase >= RoadPhase.WON : skirmish && skirmish.phase >= Phase.WON)) { over = true; end = ticks + 150; }
    // A moment to see how it ended.
    if (over && ticks === end) say({ t: 'over', result: road?.result ?? null, won: ov ? ov.phase === RoadPhase.WON : road ? road.view.phase === RoadPhase.WON : skirmish!.phase === Phase.WON, wave: ov?.wave ?? road?.view.wave ?? skirmish?.wave ?? 0, progress: ov?.progress ?? road?.view.progress ?? 0 });
  }
}, 4);
