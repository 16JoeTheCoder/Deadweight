// A crew of machines and nobody else, all the way down a Short road: driving, fuel, the heavy battery, spare parts. Used by trip-*.test.ts and tools/trip.mjs.
import { Land } from '../land.ts';
import { levelOf } from '../match.ts';
import { Open } from '../open.ts';
import { RoadPhase } from '../road-types.ts';
import { CHUNK } from '../frame.ts';
import type { TrackId } from '../gen/tracks.ts';
import { Ev } from '../contracts.ts';
import { Seat, T, truckSpeed } from '../truck.ts';
import { Mount, Up, packUp } from '../upgrades.ts';
import { Rig } from '../workshop.ts';
import { World } from '../world.ts';

export interface Trip { won: boolean; why: string; km: number; minutes: number; wall: number; fuel: number; power: number; parts: number; /** Beats of the Thumper's loader and its shots; arms lent to the socket and taken back. */ beats: number; shots: number; lent: number; back: number; /** Roadblocks got past, and searched; the dead thrown off the truck. */ blocks: number; searched: number; flung: number; gaveUp: number; resumes: number; idle: number; tick: number; log: string[] }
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
  const crew = { beats: 0, shots: 0, lent: 0, back: 0, blocks: 0, searched: 0, flung: 0 };
  // Closed by day too, so that every trip meets one.
  trip.roadblocks.always = true; let hung = 0; const past = new Set<number>();
  let heard = 0;
  /** The truck carries the two parts that need hands; one of the bed lends an arm for a stretch of the road. */
  const hands = (): void => {
    const q = v(), shop = w.workshop!;
    if (w.tick % 60 === 0 && q.kind < 4 && trip.friendlyIds.includes(q.id)) {
      if ((q.kit[Mount.BED_FL] & 63) !== Up.THUMPER) { shop.set(q, Mount.BED_FL, packUp(Up.THUMPER, 1)); shop.set(q, Mount.BED_RR, packUp(Up.ARMSOCKET, 1)); }
      const at = z() % 2000, own = q.socketOwner >= 0 ? w.byId(q.socketOwner) : undefined;
      if (own ? at > 1400 && own.s.seat : at > 400 && at < 1300) for (const k of [Seat.LEFT, Seat.RIGHT, Seat.REAR]) {
        const p = own ?? (q.seats[k] >= 0 ? w.byId(q.seats[k]) : undefined);
        if (p && w.socket.pick(p, q)) break;
      }
    }
    // Every roadblock met is got past, one way or the other; and now and then one of the dead drops onto the bonnet, for the driver to throw off.
    const rb = trip.roadblocks;
    if (rb.up >= 0 && !past.has(rb.up) && z() > rb.plan[rb.up].z + 15) { past.add(rb.up); if (rb.paid) crew.searched++; crew.blocks++; note(`past roadblock ${rb.up}${rb.paid ? ', searched' : ''}`); }
    if (w.horde && z() > 1500 + hung * 1500 && hung < 4 && truckSpeed(q.s) > 10 && q.seats[Seat.DRIVER] >= 0) { hung++; w.horde.hang(q, 8 + (hung & 1)); }
    for (heard = Math.max(heard, w.eventCount - w.events.length); heard < w.eventCount; heard++) {
      const e = w.events[heard % w.events.length];
      if (e.type !== Ev.RIG) continue;
      if (e.bits === Rig.SHAKEN) crew.flung += e.value; else if (e.bits === Rig.LOADED) crew.beats++; else if (e.bits === Rig.SHOT) crew.shots++; else if (e.bits === Rig.PLUGGED) { if (e.value === 1) crew.lent++; else crew.back++; }
    }
  };
  let idle = 0, still = 0, far = 0, most = 0, resumed = 0, car = v().id, worn = false, why = 'time', was = '', since = 0;
  for (let t = 0; t < end; t++) {
    open.tick(); w.step(); hands();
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
  return { won: !why, why, km: most / 1000, minutes: w.tick / 3600, wall, fuel: c.fuel, power: c.power, parts: c.parts, ...crew, gaveUp: c.gaveUp, resumes: trip.resumes, idle, tick: (wall * 1000) / w.tick, log };
}
