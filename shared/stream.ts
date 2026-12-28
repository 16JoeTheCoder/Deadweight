// Keeps the chunks around somebody ready. Server and client each run their own: both build from the seed, so nothing about the
// land is ever sent, and whoever stands somewhere always has the ground they stand on.
import { Highway, Mason, type Chunk } from './gen/highway.ts';
import type { TripLength } from './gen/network.ts';
import type { TrackId } from './gen/tracks.ts';
import { CHUNK } from './frame.ts';
import { Land } from './land.ts';

/** Rows of ground built per tick: a chunk takes 17 ticks, and one is needed every four seconds at most. */
const PACE = 2;
export class Stream {
  readonly road: Highway;
  readonly land: Land;
  private work: Mason | null = null;
  /** Told about every chunk that comes and goes. */
  onChunk: (c: Chunk, here: boolean) => void = () => {};
  private readonly ahead: number; private readonly behind: number;
  // Name the length: where the stops are decides where the land changes, so both sides need the same (`Open` takes 'short' when none is given).
  constructor(seed: number, land: Land, ahead = 2, behind = 2, length: TripLength = 'long', haul = false, track: TrackId = 'desert', dead = false) { this.road = new Highway(seed, length, haul, track, dead); this.land = land; this.ahead = ahead; this.behind = behind; }
  /** Once per tick, with the nearest and farthest place anybody is at, in the frame's own metres. */
  step(from: number, to: number, pace = PACE): void {
    const { land } = this, a = Math.floor(from / CHUNK) + land.originZ, b = Math.floor(to / CHUNK) + land.originZ, lo = a - this.behind, hi = b + this.ahead;
    // One more is kept than is asked for, so that standing on an edge does not build the same chunk again and again.
    while (land.tiles.length && land.tiles[0].chunk.index < lo - 1) this.leave(land.tiles[0].chunk);
    while (land.tiles.length && land.tiles[land.tiles.length - 1].chunk.index > hi + 1) this.leave(land.tiles[land.tiles.length - 1].chunk);
    // From where somebody stands outwards. A row without gaps: a chunk far from the rest starts a new row.
    if (land.tiles.length && (land.tiles[0].chunk.index > b + 1 || land.tiles[land.tiles.length - 1].chunk.index < a - 1)) while (land.tiles.length) this.leave(land.tiles[0].chunk);
    for (;;) {
      const first = land.tiles[0]?.chunk.index ?? a, last = land.tiles[land.tiles.length - 1]?.chunk.index ?? a - 1;
      const want = last < b || first > a ? (last < b ? last + 1 : first - 1) : last < hi ? last + 1 : first > lo ? first - 1 : null;
      if (want === null) return;
      if (this.work?.chunk.index !== want) this.work = new Mason(this.road, want);
      // Underfoot it cannot wait.
      if (!this.work.step(want >= a - 1 && want <= b + 1 ? 99 : pace)) return;
      const c = this.work.chunk;
      this.work = null;
      land.add(c); this.onChunk(c, true);
      if (want < a - 1 || want > b + 1) return;
    }
  }
  private leave(c: Chunk): void { this.land.drop(c.index); this.onChunk(c, false); }
}
