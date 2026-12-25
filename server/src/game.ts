// One room's fight on a thread of its own: building a map here never makes another room stutter, and a crash ends one game only.
import { parentPort, workerData } from 'node:worker_threads';
import { Phase } from '../../shared/skirmish.ts';
import { RoadPhase } from '../../shared/road-types.ts';
import { Match, type MatchOptions } from '../../shared/match.ts';
import type { Client, Transport } from '../../shared/net.ts';
import type { LegResult } from '../../shared/road-types.ts';
import { DT } from '../../shared/tuning.ts';

export interface GameData { options: MatchOptions; gen: number; seats: number[] }
export type ToGame = { t: 'in'; seat: number; data: Uint8Array } | { t: 'join'; seat: number } | { t: 'gone'; seat: number };
export type FromGame =
  | { t: 'out'; seat: number; data: Uint8Array } | { t: 'ready' } | { t: 'who'; bodies: number[] } | { t: 'load'; ms: number; worst: number }
  | { t: 'over'; result: LegResult | null; won: boolean; wave: number; progress: number };

const port = parentPort!, { options, gen, seats } = workerData as GameData;
const match = new Match(options), sat = new Map<number, { client: Client; inbox: Uint8Array[] }>();
const say = (m: FromGame, move: ArrayBuffer[] = []): void => port.postMessage(m, move);

function join(seat: number): void {
  if (sat.has(seat)) return;
  const inbox: Uint8Array[] = [], link: Transport = {
    // The first byte says which game this belongs to, so nothing old is mixed into the next one.
    send: (d) => { const data = new Uint8Array(d.length + 1); data[0] = gen & 255; data.set(d, 1); say({ t: 'out', seat, data }, [data.buffer]); },
    receive: () => inbox.shift() ?? null,
  };
  sat.set(seat, { client: match.attach(link, seat), inbox });
}
port.on('message', (m: ToGame) => {
  if (m.t === 'join') join(m.seat);
  else if (m.t === 'gone') { const s = sat.get(m.seat); if (s) { match.detach(s.client); sat.delete(m.seat); } }
  else { const s = sat.get(m.seat); if (s && s.inbox.length < 30) s.inbox.push(m.data); }
});
for (const s of seats) join(s);
say({ t: 'ready' });

let last = performance.now(), owed = 0, who = '', over = false, spent = 0, worst = 0, ticks = 0, end = 0;
setInterval(() => {
  const now = performance.now();
  owed = Math.min(owed + (now - last) / 1000, DT * 6); last = now;
  while (owed >= DT) {
    owed -= DT;
    const t0 = performance.now();
    match.tick();
    const ms = performance.now() - t0; spent += ms; worst = Math.max(worst, ms);
    if (++ticks % 30 === 0) {
      const bodies = Array.from({ length: 6 }, (_, i) => sat.get(i)?.client.player.id ?? -1), key = bodies.join();
      if (key !== who) { who = key; say({ t: 'who', bodies }); }
    }
    if (ticks % 600 === 0) { say({ t: 'load', ms: spent / 600, worst }); spent = worst = 0; }
    const { road, skirmish } = match;
    if (!over && (road ? road.view.phase >= RoadPhase.WON : skirmish && skirmish.phase >= Phase.WON)) { over = true; end = ticks + 150; }
    // A moment to see how it ended.
    if (over && ticks === end) say({ t: 'over', result: road?.result ?? null, won: road ? road.view.phase === RoadPhase.WON : skirmish!.phase === Phase.WON, wave: road?.view.wave ?? skirmish!.wave, progress: road?.view.progress ?? 0 });
  }
}, 4);
