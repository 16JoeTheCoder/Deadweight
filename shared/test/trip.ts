// A crew of machines and nobody else, all the way down a Short road: driving, fuel, the heavy battery, spare parts. Used by trip-*.test.ts and tools/trip.mjs.
import { Land } from '../land.ts';
import { levelOf } from '../match.ts';
import { Open } from '../open.ts';
import { RoadPhase } from '../road-types.ts';
import { CHUNK } from '../frame.ts';
import type { TrackId } from '../gen/tracks.ts';
import { T, truckSpeed } from '../truck.ts';
import { World } from '../world.ts';

export interface Trip { won: boolean; why: string; km: number; minutes: number; wall: number; fuel: number; power: number; parts: number; gaveUp: number; resumes: number; idle: number; tick: number; log: string[] }
/** `limit`: minutes of game time; `idle` is the longest it stood still, in seconds, `tick` the mean cost of one in ms. */
/** At Medium, as the game starts; on Hard raiders alone stop about one machine crew in four on the Open Road. */
export function playTrip(dead: boolean, track: TrackId, seed: number, limit = 40, say: (s: string) => void = () => {}): Trip {
  const spec = { seed, trucks: 1, length: 'short' as const, trip: true, dead, track };
  const land = new Land(), w = new World(levelOf('open', undefined, spec), land), open = (w.difficulty = 'medium', new Open(w, land, spec)), trip = (open.trip ?? open.dead)!;
  const log: string[] = [], note = (s: string): void => { const l = `${(w.tick / 3600).toFixed(1)}m ${(z() / 1000).toFixed(2)}km ${s}`; log.push(l); say(l); };
  const z = (): number => v().s[T.Z] + w.originZ * CHUNK, v = () => {
    // The one they are in: a crew that loses its truck goes on in a raider's.
    let best = w.fleet.list[trip.friendlyIds[0]];
    for (const id of trip.friendlyIds) { const q = w.fleet.list[id]; if (q?.live && !q.s[T.DEAD] && (best.s[T.DEAD] || q.s[T.Z] > best.s[T.Z])) best = q; }
    return best;
  };
  const t0 = performance.now(), end = limit * 3600;
  let idle = 0, still = 0, far = 0, most = 0, resumed = 0, car = v().id, worn = false, why = 'time', was = '', since = 0;
  for (let t = 0; t < end; t++) {
    open.tick(); w.step();
    const s = v().s, job = trip.errands.job;
    // Something breaks on the way, and mends only with the box of parts lying ahead.
    if (!worn && z() > 900) { worn = true; s[T.RADIATOR] = Math.max(s[T.RADIATOR], 0.36); s[T.WEAR] = Math.max(s[T.WEAR], 0.4); note('worn'); }
    if (truckSpeed(s) < 0.7) still++; else still = 0;
    if (trip.view.phase < RoadPhase.HOLD) idle = Math.max(idle, still / 60);
    if (trip.resumes !== resumed || v().id !== car) { resumed = trip.resumes; car = v().id; far = z(); since = t; }
    most = Math.max(most, z());
    if (z() > far + 5) { far = z(); since = t; }
    const now = `${job?.kind ?? ''}${trip.resumes}`;
    if (now !== was) { was = now; note(`job ${job?.kind ?? '-'} fuel ${s[T.FUEL].toFixed(2)} charge ${s[T.CHARGE].toFixed(2)} engine ${s[T.ENGINE].toFixed(2)} resumes ${trip.resumes}`); }
    if (trip.view.phase >= RoadPhase.WON) { why = trip.view.phase === RoadPhase.WON ? '' : 'lost'; break; }
    if (trip.view.phase < RoadPhase.HOLD && t - since > 60 * 240) { why = `stuck at ${(z() / 1000).toFixed(2)} km`; break; }
  }
  const wall = (performance.now() - t0) / 1000, c = trip.errands.count;
  return { won: !why, why, km: most / 1000, minutes: w.tick / 3600, wall, fuel: c.fuel, power: c.power, parts: c.parts, gaveUp: c.gaveUp, resumes: trip.resumes, idle, tick: (wall * 1000) / w.tick, log };
}
