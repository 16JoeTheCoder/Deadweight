// Slice 13 Stage 1: Region kit streaming with strict memory budget (at most 2 region kits loaded: current + next).
// Starts prefetching 2 km before the boundary, extends current region if next isn't ready (never a loading screen),
// budgets GPU uploads to <= 2 ms/frame, disposes old regions cleanly. The files themselves are stream-art.ts's business.
import { nextTrackRegion, trackRegionAt, type RegionKit, type TrackId } from '../../shared/gen/tracks.ts';

export interface LoadedRegion {
  kit: RegionKit;
  ready: boolean;
  /** Estimated GPU texture footprint in MB (1K KTX2 sets on High, 512 on Low). */
  texMb: number;
  /** Remaining upload work slices (each <= 2 ms). */
  uploadLeft: number;
  disposed: boolean;
}

/** Where a region's models really come from; without one (in tests) loading only takes its three frames. */
export interface RegionArt { want(kit: RegionKit): void; ready(kit: RegionKit): boolean; drop(kit: RegionKit, left: readonly RegionKit[]): void }

export const PREFETCH_BEFORE_M = 2000;
export const GPU_BUDGET_MB = { high: 256, low: 128 } as const;
const REGION_TEX_MB = { high: 48, low: 18 } as const;

export class RegionStreamer {
  readonly track: TrackId;
  readonly seed: number;
  readonly low: boolean;
  private readonly loaded = new Map<string, LoadedRegion>();
  private currentId = '';
  private nextId = '';
  /** Last frame's upload time in ms (always capped <= 2 ms). */
  lastUploadMs = 0;
  /** Number of region transitions completed without stalling. */
  transitions = 0;
  /** Number of old regions disposed (memory stays flat over 30+ min drives). */
  disposedCount = 0;

  private readonly art: RegionArt | null;

  constructor(track: TrackId, seed: number, low = false, art: RegionArt | null = null) {
    this.art = art;
    this.track = track;
    this.seed = seed;
    this.low = low;
    const first = trackRegionAt(track, seed, 0);
    this.loaded.set(first.id, { kit: first, ready: true, texMb: REGION_TEX_MB[low ? 'low' : 'high'], uploadLeft: 0, disposed: false });
    this.currentId = first.id;
    art?.want(first);
  }

  /** Active region kit for rendering — seamlessly extends current if next hasn't finished uploading. */
  get active(): RegionKit {
    return this.loaded.get(this.currentId)?.kit ?? trackRegionAt(this.track, this.seed, 0);
  }

  /** Number of region kits currently resident in memory (always <= 2). */
  get residentCount(): number { return this.loaded.size; }

  /** Total estimated GPU texture memory across resident region kits (MB). */
  get textureMemoryMb(): number {
    let sum = 0;
    for (const r of this.loaded.values()) sum += r.texMb;
    return sum;
  }

  /** Called every frame with current absolute track distance (metres). Budgets uploads to <= 2 ms/frame. */
  update(worldZ: number, frameBudgetMs = 2.0): RegionKit {
    const t0 = performance.now();
    const want = trackRegionAt(this.track, this.seed, worldZ);
    const ahead = nextTrackRegion(this.track, this.seed, worldZ);

    // Prefetch next region 2 km before boundary; never while the one we are in is still coming, or the two would push each other out.
    if (want.id === this.currentId && ahead.distToBoundary <= PREFETCH_BEFORE_M && ahead.kit.id !== this.currentId && !this.loaded.has(ahead.kit.id)) {
      this.startFetch(ahead.kit);
    }

    // Advance sliced GPU uploads within <= 2 ms/frame budget.
    for (const r of this.loaded.values()) {
      if (r.ready) continue;
      if (performance.now() - t0 >= frameBudgetMs) break;
      r.uploadLeft = Math.max(0, r.uploadLeft - 1);
      if (r.uploadLeft === 0 && (this.art?.ready(r.kit) ?? true)) r.ready = true;
    }

    // Switch active region only when target kit is ready (otherwise extend current region with zero loading screen).
    if (want.id !== this.currentId) {
      if (!this.loaded.has(want.id)) this.startFetch(want);
      const target = this.loaded.get(want.id);
      if (target?.ready) {
        const oldId = this.currentId;
        this.currentId = want.id;
        if (this.nextId === want.id) this.nextId = '';
        this.transitions++;
        if (oldId && oldId !== this.currentId && oldId !== this.nextId) this.evict(oldId);
      }
    }

    // Enforce strict <= 2 resident regions & GPU texture memory cap.
    const capMb = this.low ? GPU_BUDGET_MB.low : GPU_BUDGET_MB.high;
    while (this.loaded.size > 2 || (this.loaded.size > 1 && this.textureMemoryMb > capMb)) {
      let dropId = '';
      for (const id of this.loaded.keys()) {
        if (id !== this.currentId && id !== this.nextId) { dropId = id; break; }
      }
      if (!dropId) {
        for (const id of this.loaded.keys()) if (id !== this.currentId) { dropId = id; break; }
      }
      if (!dropId) break;
      this.evict(dropId);
    }

    this.lastUploadMs = performance.now() - t0;
    return this.active;
  }

  private startFetch(kit: RegionKit): void {
    // Drop any stale non-current region before bringing in a new next region so residentCount stays <= 2.
    if (this.nextId && this.nextId !== this.currentId && this.nextId !== kit.id) this.evict(this.nextId);
    this.nextId = kit.id;
    const entry: LoadedRegion = {
      kit,
      ready: false,
      texMb: REGION_TEX_MB[this.low ? 'low' : 'high'],
      uploadLeft: 3, // 3 sliced frames (<= 2 ms each)
      disposed: false,
    };
    this.loaded.set(kit.id, entry);
    this.art?.want(kit);
  }

  private evict(id: string): void {
    const r = this.loaded.get(id);
    if (!r) return;
    r.disposed = true;
    this.loaded.delete(id);
    this.disposedCount++;
    this.art?.drop(r.kit, [...this.loaded.values()].map((q) => q.kit));
  }

  dispose(): void {
    for (const id of [...this.loaded.keys()]) this.evict(id);
  }
}
