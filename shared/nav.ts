// Navigation and cover worked out from any Level. Floors are found exactly: every brush, grown by the standing capsule,
// blocks a span of feet heights in each column, and the tops of those spans are where a body can stand. No sweeps needed.
import { Btn, Move, Rope, type Cmd } from './contracts.ts';
import { newTrace, type Brush, type Collider, type Level } from './collide.ts';
import { clamp } from './math.ts';
import { newPlayerState, stepPlayer, type PlayerEnv, type PlayerState } from './player.ts';
import { Targets } from './aim.ts';
import { GRAPPLE, MANTLE, MOVE, WEAPONS } from './tuning.ts';

declare const performance: { now(): number };

export const LinkKind = { WALK: 0, STEP: 1, DROP: 2, JUMP: 3, MANTLE: 4, WALLRUN: 5, GRAPPLE: 6 } as const;
export interface CoverPoint {
  x: number; y: number; z: number;
  /** Unit direction from the point into the wall. */
  fx: number; fz: number;
  /** 1 low (peek over), 2 high (peek round a side). */
  kind: number;
  /** High only: +1 lean to own right when facing the wall, -1 left; 0 for low. */
  side: number;
  node: number;
}

const R = MOVE.radius, H = MOVE.standHeight, HH = H / 2 - R, STEP = MOVE.stepHeight - 0.01, G = -MOVE.gravity;
/** A node needs this much more than a hair's width of floor under it. */
const LIP = 0.04;
/** Seconds per metre on foot, a little slower than a sprint. */
const PACE = 1 / 6;
const MAX_DROP = 5;
/** Only from places with no other way off. Falls do no damage. */
const DEEP_DROP = 25;
/** Apex of a jump, plus the reach of a mantle, less some margin. */
const MAX_CLIMB = (MOVE.jumpSpeed * MOVE.jumpSpeed) / (2 * G) + MANTLE.maxHeight - 0.12;
/** Feet height at which a rising jump first may mantle. */
const EARLY = (MOVE.jumpSpeed * MOVE.jumpSpeed - 25) / (2 * G);

const DX = [1, 0, 1, -1, -1, 0, -1, 1], DZ = [0, 1, 1, 1, 0, -1, -1, -1];

// Blocked spans of feet heights in the column last asked for.
const LO = new Float64Array(1024), HI = new Float64Array(1024), OK = new Uint8Array(1024);
let spans = 0;
const tr = newTrace();
const NONE = new Targets();

/** Growing list of numbers. */
class Pile {
  a = new Float64Array(4096);
  n = 0;
  push(v: number): void {
    if (this.n === this.a.length) { const b = new Float64Array(this.n * 2); b.set(this.a); this.a = b; }
    this.a[this.n++] = v;
  }
}

export class Nav {
  readonly n: number;
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  /** Links of node i are start[i]..start[i+1]. */
  readonly start: Int32Array;
  readonly to: Int32Array;
  readonly kind: Uint8Array;
  /** About seconds. */
  readonly cost: Float32Array;
  /** Joined by links a human can use, in either direction: different regions can never reach each other on foot. */
  readonly region: Int32Array;
  readonly covers: CoverPoint[] = [];
  readonly buildMs: number;
  /** 1 where someone can get to from the spawn, on foot and with a robot's moves. Lets a hopeless search fail at once. */
  readonly byFoot: Uint8Array;
  readonly byRope: Uint8Array;

  private readonly brushes: Brush[];
  private readonly col: Collider;
  /** Bounds of each brush, min then max. */
  private readonly bb: Float64Array;
  // Tiles 1 m wide, centred on whole metres, listing the brushes that matter there. Columns stand every 0.5 m.
  private ox: number;
  private oz: number;
  private readonly tw: number;
  private readonly td: number;
  private readonly tileStart: Int32Array;
  private readonly tileList: Int32Array;
  /** Every brush in the tile covers all of it, so all its columns are alike. */
  private readonly even: Uint8Array;
  private readonly same: Int32Array;
  private readonly gw: number;
  private readonly gd: number;
  private readonly colStart: Int32Array;
  private readonly colY: Float32Array;
  private readonly colNode: Int32Array;
  private readonly nodeCol: Int32Array;
  private readonly patch: Int32Array;
  private readonly hooks = new Map<number, [number, number, number]>();
  private readonly coverStart: Int32Array;
  private readonly coverList: Int32Array;
  // Links while building.
  private readonly lf = new Pile();
  private readonly lt = new Pile();
  private readonly lk = new Pile();
  private readonly lc = new Pile();

  constructor(level: Level, col: Collider) {
    const t0 = performance.now();
    const B = this.brushes = level.brushes, bb = this.bb = new Float64Array(B.length * 6);
    for (let i = 0; i < B.length; i++) for (let a = 0; a < 3; a++) { bb[i * 6 + a] = B[i].min[a]; bb[i * 6 + 3 + a] = B[i].max[a]; }
    this.col = col;
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    for (const b of B) if (b.solid) { x0 = Math.min(x0, b.min[0]); z0 = Math.min(z0, b.min[2]); x1 = Math.max(x1, b.max[0]); z1 = Math.max(z1, b.max[2]); }
    if (x1 < x0) x0 = z0 = x1 = z1 = 0;
    const ox = this.ox = Math.floor(x0), oz = this.oz = Math.floor(z0);
    const tw = this.tw = Math.ceil(x1) - ox + 1, td = this.td = Math.ceil(z1) - oz + 1;

    this.tileStart = new Int32Array(tw * td + 1);
    this.even = new Uint8Array(tw * td).fill(1);
    this.tileList = this.sortTiles();
    this.same = this.label();
    const gw = this.gw = tw * 2 - 1, gd = this.gd = td * 2 - 1;
    this.colStart = new Int32Array(gw * gd + 1);
    const ys = this.floors();
    this.colY = new Float32Array(ys);
    this.colNode = new Int32Array(ys.length).fill(-1);

    const open = new Uint8Array(tw * td);
    const nc = this.place(open), n = nc.length;
    this.n = n;
    this.nodeCol = new Int32Array(nc);
    this.x = new Float32Array(n); this.y = new Float32Array(n); this.z = new Float32Array(n);
    this.spots();

    this.walkLinks(open);
    this.patch = this.components(false);
    this.ledges(open, tryout(level, col));
    this.jumps(open);
    this.region = this.components(true);
    this.ropes(level);

    const m = this.lf.n;
    this.start = new Int32Array(n + 1);
    this.to = new Int32Array(m); this.kind = new Uint8Array(m); this.cost = new Float32Array(m);
    this.pack(m);
    const at0 = this.nearest(level.spawn.x, level.spawn.y, level.spawn.z), home = at0 < 0 ? 0 : this.patch[at0];
    this.byFoot = this.spread(home, LinkKind.MANTLE);
    this.byRope = this.spread(home, LinkKind.GRAPPLE);

    this.findCovers();
    const cells = Math.ceil(tw / 4) * Math.ceil(td / 4), at = this.coverStart = new Int32Array(cells + 1);
    for (const c of this.covers) at[this.coverCell(c.x, c.z)]++;
    for (let i = 0, sum = 0; i <= cells; i++) { sum += at[i]; at[i] = sum; }
    this.coverList = new Int32Array(this.covers.length);
    for (let i = this.covers.length - 1; i >= 0; i--) this.coverList[--at[this.coverCell(this.covers[i].x, this.covers[i].z)]] = i;
    this.buildMs = performance.now() - t0;
  }

  /** Which brushes matter in which tile. */
  private sortTiles(): Int32Array {
    const { brushes: B, ox, oz, tw, td, tileStart: count } = this;
    let list = new Int32Array(0);
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < B.length; i++) {
        const b = B[i];
        if (!b.solid) continue;
        const ax = b.min[0] - R - ox, bx = b.max[0] + R - ox, az = b.min[2] - R - oz, bz = b.max[2] + R - oz, flat = b.planes.length === 24;
        const i0 = Math.max(0, Math.ceil(ax - 0.501)), i1 = Math.min(tw - 1, Math.floor(bx + 0.501)), k0 = Math.max(0, Math.ceil(az - 0.501)), k1 = Math.min(td - 1, Math.floor(bz + 0.501));
        for (let k = k0; k <= k1; k++) for (let c = i0; c <= i1; c++) {
          const t = k * tw + c;
          if (pass) { list[--count[t]] = i; continue; }
          count[t]++;
          if (!flat || ax + LIP > c - 0.5 || bx - LIP < c + 0.5 || az + LIP > k - 0.5 || bz - LIP < k + 0.5) this.even[t] = 0;
        }
      }
      if (pass) break;
      let sum = 0;
      for (let t = 0; t <= tw * td; t++) { sum += count[t]; count[t] = sum; }
      list = new Int32Array(sum);
    }
    return list;
  }
  /** Number whole tiles by the brushes they hold, so that equal numbers mean equal floors. 0 for the rest. */
  private label(): Int32Array {
    const { tw, tileStart: st, tileList: tl, even } = this, out = new Int32Array(even.length), ids = new Map<string, number>();
    for (let t = 0; t < out.length; t++) {
      if (!even[t]) continue;
      const a = st[t], n = st[t + 1] - a, b = t % tw ? st[t - 1] : 0;
      let same = t % tw > 0 && out[t - 1] > 0 && st[t] - b === n;
      for (let i = 0; i < n && same; i++) same = tl[a + i] === tl[b + i];
      if (same) { out[t] = out[t - 1]; continue; }
      const key = tl.subarray(a, a + n).join(), id = ids.get(key) ?? ids.size + 1;
      ids.set(key, id);
      out[t] = id;
    }
    return out;
  }
  /** Floors in every column, lowest first. */
  private floors(): Float64Array {
    const { ox, oz, tw, gw, gd, colStart: cs, same } = this;
    let ys = new Float64Array(gw * gd * 2 + 4096), n = 0;
    for (let k = 0, p = 0; k < gd; k++) for (let i = 0, was = 0, from = 0, to = 0; i < gw; i++, p++) {
      cs[p] = n;
      if (n + 1024 > ys.length) { const b = new Float64Array(ys.length * 2); b.set(ys); ys = b; }
      const t = same[((k + 1) >> 1) * tw + ((i + 1) >> 1)];
      if (t && t === was) { for (let q = from; q < to; q++) ys[n++] = ys[q]; continue; }
      this.fill(ox + i / 2, oz + k / 2, LIP);
      for (let a = 0; a < spans; a++) {
        if (!OK[a]) continue;
        const y = HI[a];
        let free = true;
        for (let b = 0; b < spans && free; b++) free = !(LO[b] < y - 0.002 && HI[b] > y + 0.002) && !(b < a && OK[b] && Math.abs(HI[b] - y) <= 0.002);
        if (!free) continue;
        let at = n++;
        while (at > cs[p] && ys[at - 1] > y) { ys[at] = ys[at - 1]; at--; }
        ys[at] = y;
      }
      was = t; from = cs[p]; to = n;
    }
    cs[gw * gd] = n;
    return ys.subarray(0, n);
  }
  /** Keep a node every 2 m in the open, every 1 m near things, every 0.5 m in doorways and other tight spots. */
  private place(open: Uint8Array): number[] {
    const { tw, td, gw, gd, colStart: cs, colY: cy, colNode: cn, same } = this;
    for (let k = 1; k < td - 1; k++) for (let i = 1; i < tw - 1; i++) {
      const t = k * tw + i;
      const v = same[t];
      if (v && same[t - 1] === v && same[t + 1] === v && same[t - tw - 1] === v && same[t - tw] === v && same[t - tw + 1] === v && same[t + tw - 1] === v && same[t + tw] === v && same[t + tw + 1] === v) open[t] = 1;
    }
    const nc: number[] = [];
    let n = 0;
    for (let k = 0, p = 0; k < gd; k++) for (let i = 0; i < gw; i++, p++) {
      if (cs[p] === cs[p + 1]) continue;
      const half = (i | k) & 1, t = (k >> 1) * tw + (i >> 1);
      if (!half && ((i | k) & 2) && open[t]) continue;
      if (half && open[t] && (open[((k + 1) >> 1) * tw + ((i + 1) >> 1)])) continue;
      for (let f = cs[p]; f < cs[p + 1]; f++) {
        if (half) {
          let tight = this.tight(i, k, cy[f]);
          for (let d = 0; d < 8 && !tight; d++) tight = (((i + DX[d]) | (k + DZ[d])) & 1) === 1 && this.hasFloor(i + DX[d], k + DZ[d], cy[f], 0.55) && this.tight(i + DX[d], k + DZ[d], cy[f]);
          if (!tight) continue;
        }
        cn[f] = n++;
        nc.push(p);
      }
    }
    return nc;
  }

  private spots(): void {
    const { x, y, z, nodeCol, gw, colY, colNode } = this;
    for (let i = 0; i < nodeCol.length; i++) { const p = nodeCol[i], c = p % gw; x[i] = this.ox + c / 2; z[i] = this.oz + (p - c) / gw / 2; }
    for (let f = 0; f < colNode.length; f++) if (colNode[f] >= 0) y[colNode[f]] = colY[f];
  }

  // ---------------------------------------------------------------- columns

  /** List the blocked spans of feet heights at x, z. OK marks tops flat enough to stand on, held up by more than `lip`. */
  private fill(x: number, z: number, lip: number): void {
    spans = 0;
    const bb = this.bb, i = Math.round(x - this.ox), k = Math.round(z - this.oz);
    if (i < 0 || k < 0 || i >= this.tw || k >= this.td) return;
    const t = k * this.tw + i;
    for (let q = this.tileStart[t]; q < this.tileStart[t + 1]; q++) {
      const i = this.tileList[q], c = i * 6, e = Math.min(x - bb[c], bb[c + 3] - x, z - bb[c + 2], bb[c + 5] - z) + R;
      if (e <= 0.0005) continue;
      const pl = this.brushes[i].planes;
      if (pl.length === 24) { LO[spans] = bb[c + 1] - H; HI[spans] = bb[c + 4]; OK[spans++] = e > lip ? 1 : 0; continue; }
      let lo = -1e9, hi = 1e9, flat = 0, held = 1, j = 0;
      for (; j < pl.length; j += 4) {
        const ny = pl[j + 1], left = pl[j + 3] + R + HH * Math.abs(ny) - pl[j] * x - pl[j + 2] * z;
        if (ny > 1e-6) { const v = left / ny; if (v < hi) { hi = v; flat = ny; } } else if (ny < -1e-6) lo = Math.max(lo, left / ny);
        else if (left <= 0.0005) break; else if (left <= lip) held = 0;
      }
      if (j < pl.length || lo >= hi) continue;
      LO[spans] = lo - H / 2; HI[spans] = hi - H / 2; OK[spans++] = flat >= 0.7 ? held : 0;
    }
  }
  /** After `fill`: may feet pass every height from y0 to y1? */
  private free(y0: number, y1: number): boolean {
    for (let a = 0; a < spans; a++) if (LO[a] < y1 && HI[a] > y0) return false;
    return true;
  }
  /** After `fill`: the highest floor within a step of y, or NaN. */
  private floor(y: number, down: number): number {
    let best = NaN;
    for (let a = 0; a < spans; a++) {
      const h = HI[a];
      if (OK[a] && h <= y + STEP + 0.005 && h >= y - down && !(h <= best) && this.free(h + 0.003, h + 0.004)) best = h;
    }
    return best;
  }
  /** Highest floor at or below y (plus a step), within `down` metres. NaN if there is none. */
  floorAt(x: number, y: number, z: number, down = 40): number {
    this.fill(x, z, 0);
    return this.floor(y, down);
  }
  private hasFloor(i: number, k: number, y: number, tol: number): boolean {
    if (i < 0 || k < 0 || i >= this.gw || k >= this.gd) return false;
    const p = k * this.gw + i;
    for (let f = this.colStart[p]; f < this.colStart[p + 1]; f++) if (Math.abs(this.colY[f] - y) <= tol) return true;
    return false;
  }
  /** A half-metre column whose whole-metre neighbours all miss this floor: only it can get through here. */
  private tight(i: number, k: number, y: number): boolean {
    const a = i & 1, b = k & 1;
    if (a && b) return !(this.hasFloor(i - 1, k - 1, y, 0.75) || this.hasFloor(i + 1, k - 1, y, 0.75) || this.hasFloor(i - 1, k + 1, y, 0.75) || this.hasFloor(i + 1, k + 1, y, 0.75));
    return !(this.hasFloor(i - a, k - b, y, 0.55) || this.hasFloor(i + a, k + b, y, 0.55));
  }
  private nodeAt(i: number, k: number, y: number, tol: number): number {
    if (i < 0 || k < 0 || i >= this.gw || k >= this.gd) return -1;
    const p = k * this.gw + i;
    for (let f = this.colStart[p]; f < this.colStart[p + 1]; f++) if (this.colNode[f] >= 0 && Math.abs(this.colY[f] - y) <= tol) return this.colNode[f];
    return -1;
  }

  /** Walk a straight line over the floors. Returns the height at the end, or NaN; `rough` tells whether there was a step. */
  private walk(ax: number, ay: number, az: number, bx: number, bz: number): number {
    const d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(d / 0.2));
    let y = ay;
    rough = false;
    for (let i = 1; i <= n; i++) {
      this.fill(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n, 0);
      const f = this.floor(y, STEP);
      if (f !== f) return NaN;
      if (Math.abs(f - y) > 0.205) rough = true;
      y = f;
    }
    return y;
  }
  /** True when a capsule can walk straight between two floor points. */
  corner(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    return Math.abs(this.walk(ax, ay, az, bx, bz) - by) < 0.2;
  }

  // ---------------------------------------------------------------- links

  private link(a: number, b: number, kind: number, cost: number): void {
    this.lf.push(a); this.lt.push(b); this.lk.push(kind); this.lc.push(cost);
  }

  /** Sort the links by node. */
  private pack(m: number): void {
    const { start, to, kind, cost } = this, f = this.lf.a, t = this.lt.a, k = this.lk.a, c = this.lc.a;
    for (let i = 0; i < m; i++) start[f[i]]++;
    for (let i = 0, sum = 0; i < start.length; i++) { sum += start[i]; start[i] = sum; }
    for (let i = m - 1; i >= 0; i--) { const at = --start[f[i]]; to[at] = t[i]; kind[at] = k[i]; cost[at] = c[i]; }
    this.lf.a = this.lt.a = this.lk.a = this.lc.a = new Float64Array(0);
  }

  private walkLinks(open: Uint8Array): void {
    const { gw, tw, same } = this;
    for (let a = 0; a < this.n; a++) {
      const p = this.nodeCol[a], i = p % gw, k = (p - i) / gw, y = this.y[a], ti = (i + 1) >> 1, tk = (k + 1) >> 1;
      for (let d = 0; d < 4; d++) for (let s = 1; s <= 4; s *= 2) {
        const qi = i + DX[d] * s, qk = k + DZ[d] * s, len = (s / 2) * (d > 1 ? Math.SQRT2 : 1);
        if (!this.hasFloor(qi, qk, y, len * 1.05 + STEP)) break;
        const level = this.nodeAt(qi, qk, y, 0.002);
        const mid = s === 4 && !((i | k) & 1) ? open[((k >> 1) + DZ[d]) * tw + (i >> 1) + DX[d]] : 0;
        if (level >= 0 && (mid || (s < 4 && same[tk * tw + ti] > 0 && same[tk * tw + ti] === same[((qk + 1) >> 1) * tw + ((qi + 1) >> 1)]))) {
          this.link(a, level, LinkKind.WALK, len * PACE);
          this.link(level, a, LinkKind.WALK, len * PACE);
          break;
        }
        if (this.nodeAt(qi, qk, y, len * 1.05 + STEP) < 0) continue;
        const flat = level >= 0 && this.plain(tk * tw + ti, ((qk + 1) >> 1) * tw + ((qi + 1) >> 1), this.x[a], this.z[a], this.x[level], this.z[level], y)
          && (s < 4 || this.plain(((k + DZ[d] * 2 + 1) >> 1) * tw + ((i + DX[d] * 2 + 1) >> 1), -1, this.x[a], this.z[a], this.x[level], this.z[level], y));
        rough = false;
        const end = flat ? y : this.walk(this.x[a], y, this.z[a], this.x[a] + DX[d] * s * 0.5, this.z[a] + DZ[d] * s * 0.5);
        const b = end === end ? this.nodeAt(qi, qk, end, 0.06) : -1;
        if (b >= 0) {
          const kind = rough ? LinkKind.STEP : LinkKind.WALK, c = (Math.hypot(len, end - y) + (rough ? 0.3 : 0)) * PACE;
          this.link(a, b, kind, c);
          this.link(b, a, kind, c);
        }
        break;
      }
    }
  }

  /** Quick yes for a walk within one or two tiles: one flat box carries the whole way and nothing there stands in the way. */
  private plain(t: number, u: number, ax: number, az: number, bx: number, bz: number, y: number): boolean {
    const bb = this.bb;
    let held = false;
    for (let pass = 0; pass < 2; pass++) {
      const v = pass ? u : t;
      if (v < 0 || (pass && u === t)) break;
      for (let q = this.tileStart[v]; q < this.tileStart[v + 1]; q++) {
        const i = this.tileList[q], c = i * 6, top = bb[c + 4];
        if (top > y + 0.003) { if (bb[c + 1] - H < y) return false; continue; }
        if (held || top < y - 0.003 || this.brushes[i].planes.length !== 24) continue;
        held = Math.min(ax, bx) > bb[c] - R && Math.max(ax, bx) < bb[c + 3] + R && Math.min(az, bz) > bb[c + 2] - R && Math.max(az, bz) < bb[c + 5] + R;
      }
    }
    return held;
  }

  /** Label connected nodes over the links so far; `all` includes the one-way ones. Labels run from 0 in node order. */
  private components(all: boolean): Int32Array {
    const up = new Int32Array(this.n);
    for (let i = 0; i < this.n; i++) up[i] = i;
    const root = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
    for (let i = 0; i < this.lf.n; i++) {
      if (!all && this.lk.a[i] > LinkKind.STEP) continue;
      const a = root(this.lf.a[i]), b = root(this.lt.a[i]);
      if (a < b) up[b] = a; else up[a] = b;
    }
    // Roots come before their members, so one pass numbers them all.
    const out = new Int32Array(this.n);
    for (let i = 0, c = 0; i < this.n; i++) out[i] = up[i] === i ? c++ : out[root(i)];
    return out;
  }

  /** Nodes that can be reached from anywhere in patch `home`, using links up to `most`. */
  private spread(home: number, most: number): Uint8Array {
    const seen = new Uint8Array(this.n), queue = new Int32Array(this.n);
    let n = 0;
    for (let i = 0; i < this.n; i++) if (this.patch[i] === home) { seen[i] = 1; queue[n++] = i; }
    for (let q = 0; q < n; q++) for (let l = this.start[queue[q]]; l < this.start[queue[q] + 1]; l++) {
      if (this.kind[l] <= most && !seen[this.to[l]]) { seen[this.to[l]] = 1; queue[n++] = this.to[l]; }
    }
    return seen;
  }

  private key(a: number, b: number, cell: number): number {
    return ((this.patch[a] * 65536 + this.patch[b]) * 1024 + Math.floor((this.x[a] - this.ox) / cell)) * 1024 + Math.floor((this.z[a] - this.oz) / cell);
  }

  /** Drops off ledges and climbs onto them, thinned to about one per 2.5 m of edge. */
  private ledges(open: Uint8Array, env: PlayerEnv): void {
    const body = newPlayerState();
    const { gw, tw } = this, ups = new Set<number>(), downs = new Set<number>(), exits = new Uint8Array(this.n), deep: number[] = [];
    const near: number[] = [];
    for (let a = 0; a < this.n; a++) { const p = this.nodeCol[a], i = p % gw, k = (p - i) / gw; if (!open[(k >> 1) * tw + (i >> 1)]) near.push(a); }
    for (let pass = 0; pass < 4; pass++) for (const a of near) {
      const p = this.nodeCol[a], i = p % gw, k = (p - i) / gw, y = this.y[a], s = pass & 1 ? 2 : 1;
      for (let e = 0; e < 4; e++) {
        const d = (pass & 2) + (e & 1) + (e & 2) * 2, qi = i + DX[d] * s, qk = k + DZ[d] * s;
        if (qi < 0 || qk < 0 || qi >= gw || qk >= this.gd) continue;
        const q = qk * gw + qi;
        for (let f = this.colStart[q + 1] - 1; f >= this.colStart[q]; f--) {
          const b = this.colNode[f], h = this.colY[f] - y;
          if (h <= STEP) break;
          if (b < 0 || h > DEEP_DROP) continue;
          const up = h > MAX_CLIMB ? -1 : this.key(a, b, 2.5), down = this.key(b, a, 2.5);
          const wantUp = up >= 0 && !ups.has(up), wantDown = !downs.has(down);
          if ((!wantUp && !wantDown) || !this.beside(a, b)) continue;
          if (wantDown) {
            if (h <= MAX_DROP) { downs.add(down); exits[this.patch[b]] = 1; this.link(b, a, LinkKind.DROP, 0.25 + Math.sqrt((2 * h) / G)); } else { downs.add(down); deep.push(b, a); }
          }
          if (wantUp && this.climbs(a, b, h) && (h < 1.2 || this.fly(a, b, LinkKind.MANTLE, body, env) > 0)) { ups.add(up); this.link(a, b, LinkKind.MANTLE, 0.6 + 0.35 * h); }
          break;
        }
      }
    }
    for (let i = 0; i < deep.length; i += 2) if (!exits[this.patch[deep[i]]]) this.link(deep[i], deep[i + 1], LinkKind.DROP, 0.6 + Math.sqrt((2 * (this.y[deep[i]] - this.y[deep[i + 1]])) / G));
  }
  /** Can a body rise straight up from a and move level onto b? */
  private beside(a: number, b: number): boolean {
    const y = this.y[b], dx = this.x[b] - this.x[a], dz = this.z[b] - this.z[a];
    this.fill(this.x[a], this.z[a], 0);
    if (!this.free(this.y[a] + 0.01, y + 0.1)) return false;
    for (let t = 0.25; t < 1; t += 0.25) { this.fill(this.x[a] + dx * t, this.z[a] + dz * t, 0); if (!this.free(y + 0.01, y + 0.05)) return false; }
    return true;
  }
  /** Would the player's own mantle, after a jump from a, put them on b? */
  private climbs(a: number, b: number, h: number): boolean {
    const dx = this.x[b] - this.x[a], dz = this.z[b] - this.z[a], d = Math.hypot(dx, dz), y = this.y[a];
    // Headroom: the mantle first rises as far as it can, up to 2 m.
    const top = h < 1.2 ? y + 1.42 : Math.max(y + EARLY + MANTLE.maxHeight, this.y[b]) + 0.12;
    this.fill(this.x[a], this.z[a], 0);
    if (!this.free(y + 0.01, top)) return false;
    this.fill(this.x[b], this.z[b], 0);
    if (!this.free(this.y[b] + 0.01, top)) return false;
    if (h < 1.2) return true;
    // A wall square enough to climb, all the way up the part that will be touched.
    for (let up = Math.max(0.05, h - MANTLE.maxHeight); up < h - 0.1; up += 0.6) {
      this.col.sweep(this.x[a], y + up + H / 2, this.z[a], dx, 0, dz, R, HH, tr);
      if (tr.brush < 0 || Math.abs(tr.ny) > 0.28 || (tr.nx * dx + tr.nz * dz) / d > -0.86) return false;
    }
    return true;
  }

  /** Leaps between different floors, one per 2.5 m of edge at most. */
  private jumps(open: Uint8Array): void {
    const { gw, tw } = this, done = new Set<number>();
    for (let i = 0; i < this.lf.n; i++) if (this.lk.a[i] === LinkKind.DROP) done.add(this.patch[this.lf.a[i]] * 65536 + this.patch[this.lt.a[i]]);
    const size = new Int32Array(this.n);
    for (let i = 0; i < this.n; i++) size[this.patch[i]]++;
    const taken = new Set<number>();
    for (let e = 0; e < this.n; e++) {
      const p = this.nodeCol[e], i = p % gw, k = (p - i) / gw, y = this.y[e];
      if ((((i >> 1) + (k >> 1)) & 1) || open[(k >> 1) * tw + (i >> 1)] || size[this.patch[e]] < 6) continue;
      for (let r = 0; r < 16; r++) {
        const sx = Math.sin((r * Math.PI) / 8), sz = Math.cos((r * Math.PI) / 8);
        // Only where the floor ends within a metre, over open air.
        if (this.hasFloor(i + Math.round(sx * 2), k + Math.round(sz * 2), y, 0.8)) continue;
        this.fill(this.x[e] + sx, this.z[e] + sz, 0);
        if (!this.free(y + 0.05, y + 0.1)) continue;
        for (let s = 3; s <= 13; s++) {
          const qi = i + Math.round(sx * s), qk = k + Math.round(sz * s);
          if (qi < 0 || qk < 0 || qi >= gw || qk >= this.gd) break;
          const q = qk * gw + qi;
          let hit = false;
          for (let f = this.colStart[q + 1] - 1; f >= this.colStart[q] && !hit; f--) {
            const b = this.colNode[f], h = this.colY[f] - y;
            if (b < 0 || h > 1.05 || h < -3 || this.patch[b] === this.patch[e] || size[this.patch[b]] < 6 || done.has(this.patch[e] * 65536 + this.patch[b])) continue;
            const key = this.key(e, b, 2.5);
            hit = taken.has(key);
            if (hit) break;
            // Try with a run-up first.
            for (let back = 2; back >= 0; back--) {
              const a = back ? this.nodeAt(i - Math.round(sx * back), k - Math.round(sz * back), y, 0.3) : e;
              if (a < 0 || !this.leaps(a, b)) continue;
              hit = true;
              taken.add(key);
              this.link(a, b, LinkKind.JUMP, 0.3 + Math.hypot(this.x[b] - this.x[a], this.z[b] - this.z[a]) * PACE);
              break;
            }
          }
          if (hit) break;
        }
      }
    }
  }
  /** Follow the arc of a jump from a to b, taken at the edge with the speed the run-up allows. */
  private leaps(a: number, b: number): boolean {
    const dx = this.x[b] - this.x[a], dz = this.z[b] - this.z[a], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
    // Not onto the very lip: leave some room to come down short.
    this.fill(this.x[b] - ux * 0.25, this.z[b] - uz * 0.25, 0);
    if (Number.isNaN(this.floor(this.y[b], STEP))) return false;
    let y = this.y[a], edge = 0;
    for (let step = 0.2; edge < L && step > 0.04; ) {
      this.fill(this.x[a] + ux * (edge + step), this.z[a] + uz * (edge + step), 0);
      const f = this.floor(y, STEP);
      if (f !== f) { step /= 2; continue; }
      y = f;
      edge += step;
    }
    const off = Math.max(0, edge - 0.12), h = this.y[b] - y, T = airTime(MOVE.jumpSpeed, h), v = (L - off) / T;
    if (h > 1.1 || (h > 0.1 && L < 2.2) || v > Math.min(MOVE.sprintSpeed, Math.sqrt(2 * MOVE.acceleration * off)) * 0.955) return false;
    for (let t = 0.05; t < T; t += 0.04) {
      const s = off + v * t, up = y + MOVE.jumpSpeed * t - (G * t * t) / 2;
      this.fill(this.x[a] + ux * s, this.z[a] + uz * s, 0);
      if (!this.free(s > L - 0.2 ? Math.max(up - 0.05, this.y[b] + 0.01) : up - Math.min(0.15, t), up + 0.08)) return false;
    }
    return true;
  }

  /** Grapple hauls up to roofs, for robots. Each is flown once with the real physics, so what is kept works. */
  private ropes(level: Level): void {
    const { gw } = this, env = tryout(level, this.col), s = newPlayerState();
    const size = new Int32Array(this.n);
    for (let i = 0; i < this.n; i++) size[this.patch[i]]++;
    // Places worth hooking: anchors first, then the rims of roofs. Six numbers each: node on top, hook, way out.
    const spots: number[] = [], used: number[] = [];
    for (const [x, y, z] of level.anchors) {
      const i0 = Math.round((x - this.ox) * 2), k0 = Math.round((z - this.oz) * 2);
      let best = -1, near = 9;
      for (let k = k0 - 3; k <= k0 + 3; k++) for (let i = i0 - 3; i <= i0 + 3; i++) {
        const b = this.nodeAt(i, k, y + 0.1, 0.75), d = Math.hypot(i - i0, k - k0);
        if (b >= 0 && d < near) { near = d; best = b; }
      }
      if (best >= 0) spots.push(best, x, y, z, 0, 0);
    }
    for (let b = 0; b < this.n; b++) {
      const p = this.nodeCol[b], i = p % gw, k = (p - i) / gw, y = this.y[b];
      if (size[this.patch[b]] < 9 || (((i >> 1) + (k >> 1)) & 1)) continue;
      for (let e = 0; e < 4; e++) {
        const d = (e & 1) + (e & 2) * 2;
        if (this.hasFloor(i + DX[d] * 2, k + DZ[d] * 2, y, 2.9)) continue;
        this.fill(this.x[b] + DX[d], this.z[b] + DZ[d], 0);
        if (!this.free(y - 2.8, y + 0.2)) continue;
        // The wall face a little under the rim, found by looking back at it.
        this.col.sweep(this.x[b] + DX[d] * 1.2, y - 0.12, this.z[b] + DZ[d] * 1.2, -DX[d] * 1.6, 0, -DZ[d] * 1.6, 0, 0, tr);
        if (tr.brush < 0 || tr.stuck) continue;
        const far = 1.2 - 1.6 * tr.t;
        spots.push(b, this.x[b] + DX[d] * far, y - 0.12, this.z[b] + DZ[d] * far, DX[d], DZ[d]);
        break;
      }
    }
    let flights = 0;
    for (let q = 0; q < spots.length && flights < 60; q += 6) {
      const b = spots[q], hx = spots[q + 1], hy = spots[q + 2], hz = spots[q + 3], ax = spots[q + 4], az = spots[q + 5];
      let close = false;
      for (let u = 0; u < used.length && !close; u++) close = this.patch[used[u]] === this.patch[b] && Math.hypot(this.x[used[u]] - this.x[b], this.z[used[u]] - this.z[b]) < 12;
      if (close) continue;
      for (let g = 0, made = 0, tries = 0; g < 16 && made < 1 && tries < 3; g++) {
        // Stand back 7 to 14 m, straight out from the wall if it has a side.
        const turn = ax || az ? Math.atan2(ax, az) + [0, 0.5, -0.5, 0.9, -0.9][g % 5] : g * 2.4, dist = 7 + (g % 3) * 3.5;
        const i = Math.round((hx + Math.sin(turn) * dist - this.ox) / 2) * 4, k = Math.round((hz + Math.cos(turn) * dist - this.oz) / 2) * 4;
        if (i < 0 || k < 0 || i >= gw || k >= this.gd) continue;
        const p = k * gw + i;
        for (let f = this.colStart[p]; f < this.colStart[p + 1]; f++) {
          const a = this.colNode[f], h = this.y[b] - this.colY[f];
          if (a < 0 || h < 3 || size[this.patch[a]] < 20) continue;
          const ey = this.y[a] + MOVE.eyeStand, far = Math.hypot(hx - this.x[a], hy - ey, hz - this.z[a]);
          if (far > GRAPPLE.range - 2 || !this.col.clear(this.x[a], ey, this.z[a], this.x[a] + (hx - this.x[a]) * 0.98, ey + (hy - ey) * 0.98, this.z[a] + (hz - this.z[a]) * 0.98)) continue;
          tries++; flights++;
          this.hooks.set(a * this.n + b, [hx, hy, hz]);
          const time = this.fly(a, b, LinkKind.GRAPPLE, s, env);
          if (time > 0) { this.link(a, b, LinkKind.GRAPPLE, time + 0.3 + GRAPPLE.cooldown); used.push(b); made++; } else this.hooks.delete(a * this.n + b);
          break;
        }
      }
    }
  }
  /** Seconds the real physics needs for a link, or 0 if it does not get there. */
  private fly(a: number, b: number, kind: number, s: PlayerState, env: PlayerEnv): number {
    Object.assign(s, FRESH, { x: this.x[a], y: this.y[a], z: this.z[a] });
    for (let t = 1; t < (kind === LinkKind.GRAPPLE ? 300 : 150); t++) {
      steer(this, a, b, kind, s, cmd);
      stepPlayer(s, cmd, env);
      if (arrived(this, b, s)) return t / 60;
      if (t > 20 && s.grounded && s.rope === Rope.IDLE && s.y < this.y[b] - 1) return 0;
    }
    return 0;
  }
  /** Where a grapple link hooks on, or null. */
  hookOf(a: number, b: number): readonly [number, number, number] | null { return this.hooks.get(a * this.n + b) ?? null; }

  // ---------------------------------------------------------------- lookups

  /** Standing node near a point that can be walked to from there, -1 if none within about 3 m. */
  /** Keep every node and cover point aligned after a local-frame rebase. */
  shift(dx: number, dz: number): void {
    const { x, z, n, covers } = this;
    for (let i = 0; i < n; i++) { x[i] += dx; z[i] += dz; }
    for (const c of covers) { c.x += dx; c.z += dz; }
    this.ox += dx; this.oz += dz;
  }

  nearest(x: number, y: number, z: number): number {
    const i0 = Math.round((x - this.ox) * 2), k0 = Math.round((z - this.oz) * 2), f = this.floorAt(x, y, z, 4), fy = f === f ? f : y;
    let rest = -1, low = -1;
    // The closest few by distance; the first that can be walked to wins.
    for (let go = 0, w = 3; go < 6; go++) {
      let best = -1, d0 = w === 3 ? 1.5 : 9.5;
      for (let k = Math.max(0, k0 - w); k <= Math.min(this.gd - 1, k0 + w); k++) for (let i = Math.max(0, i0 - w); i <= Math.min(this.gw - 1, i0 + w); i++) {
        const p = k * this.gw + i;
        for (let c = this.colStart[p]; c < this.colStart[p + 1]; c++) {
          const n = this.colNode[c];
          if (n < 0) continue;
          // The node number breaks ties, so no two are alike.
          const d = (this.x[n] - x) ** 2 + (this.z[n] - z) ** 2 + 4 * (this.y[n] - fy) ** 2 + n * 1e-9;
          if (d < d0 && d > low) { d0 = d; best = n; }
        }
      }
      if (best < 0) { if (w === 6) break; w = 6; continue; }
      if (rest < 0) rest = best;
      low = d0;
      if (this.corner(x, fy, z, this.x[best], this.y[best], this.z[best])) return best;
    }
    return rest;
  }

  private coverCell(x: number, z: number): number {
    const w = Math.ceil(this.tw / 4);
    return clamp(Math.floor((z - this.oz) / 4), 0, Math.ceil(this.td / 4) - 1) * w + clamp(Math.floor((x - this.ox) / 4), 0, w - 1);
  }
  /** Every node somebody on foot can get from to `goal`: the links followed backwards. */
  cameFrom(goal: number): Uint8Array {
    const first = new Int32Array(this.n + 1), into = new Int32Array(this.to.length);
    for (let l = 0; l < this.to.length; l++) first[this.to[l] + 1]++;
    for (let i = 0; i < this.n; i++) first[i + 1] += first[i];
    const at = first.slice();
    for (let a = 0; a < this.n; a++) for (let l = this.start[a]; l < this.start[a + 1]; l++) into[at[this.to[l]]++] = l;
    const from = new Int32Array(this.to.length), seen = new Uint8Array(this.n), todo = [goal];
    for (let a = 0; a < this.n; a++) for (let l = this.start[a]; l < this.start[a + 1]; l++) from[l] = a;
    seen[goal] = 1;
    while (todo.length) {
      const b = todo.pop()!;
      for (let q = first[b]; q < first[b + 1]; q++) { const l = into[q], a = from[l]; if (!seen[a] && this.kind[l] !== LinkKind.WALLRUN && this.kind[l] !== LinkKind.GRAPPLE) { seen[a] = 1; todo.push(a); } }
    }
    return seen;
  }
  /** Fills `out` with indices into covers within r, and returns how many. */
  coversNear(x: number, z: number, r: number, out: number[]): number {
    const w = Math.ceil(this.tw / 4), a = this.coverCell(x - r, z - r), b = this.coverCell(x + r, z + r);
    let n = 0;
    for (let k = Math.floor(a / w); k <= Math.floor(b / w); k++) for (let i = a % w; i <= b % w; i++) {
      for (let q = this.coverStart[k * w + i]; q < this.coverStart[k * w + i + 1]; q++) {
        const c = this.covers[this.coverList[q]];
        if ((c.x - x) ** 2 + (c.z - z) ** 2 <= r * r) out[n++] = this.coverList[q];
      }
    }
    return n;
  }

  // ---------------------------------------------------------------- cover

  private findCovers(): void {
    const cells = new Map<number, number[]>();
    for (const b of this.brushes) {
      if (!b.solid || b.max[1] - b.min[1] < 0.1) continue;
      for (let side = 0; side < 4; side++) {
        const a = side & 1 ? 6 : 0, sign = side & 2 ? -1 : 1, nx = b.axes[a] * sign, ny = b.axes[a + 1] * sign, nz = b.axes[a + 2] * sign;
        if (Math.abs(ny) > 0.29) continue;
        const half = side & 1 ? b.hx : b.hz, deep = side & 1 ? b.hz : b.hx, l = Math.hypot(nx, nz), ox = nx / l, oz = nz / l;
        if (half < 0.28) continue;
        const cx = b.x + nx * deep + ox * (R + 0.07), cz = b.z + nz * deep + oz * (R + 0.07), slots = Math.max(1, Math.round((half * 2 - 0.9) / 1.25));
        for (let q = 0; q <= slots; q++) {
          // Ends first at 0.45 m in, where one can lean out, then evenly between.
          const u = half < 0.5 ? 0 : -half + 0.45 + ((half * 2 - 0.9) * q) / slots;
          const x = cx - oz * u, z = cz + ox * u;
          this.fill(x, z, LIP);
          floors = 0;
          for (let s = 0; s < spans && floors < FY.length; s++) if (OK[s] && HI[s] + 1 < b.max[1] && HI[s] + 1 > b.min[1] && this.free(HI[s] + 0.003, HI[s] + 0.004)) FY[floors++] = HI[s];
          for (let f = 0; f < floors; f++) this.tryCover(x, FY[f], z, -ox, -oz, q === 0 || q === slots, b.max[1] - FY[f], cells);
          if (half < 0.5) break;
        }
      }
    }
  }
  private tryCover(x: number, y: number, z: number, fx: number, fz: number, end: boolean, tall: number, cells: Map<number, number[]>): void {
    if (!end && tall > 1.55) return;
    const wall = (shift: number, up: number, far: number) => {
      this.col.sweep(x + fz * shift, y + up, z - fx * shift, fx * far, 0, fz * far, 0, 0, tr);
      return tr.brush >= 0;
    };
    // Wide enough for a body, and square on.
    for (let k = -1; k <= 1; k++) if (!wall(k * 0.27, 1, 0.9) || Math.abs(tr.ny) > 0.29 || tr.nx * fx + tr.nz * fz > -0.92) return;
    if (!wall(0, 1.55, 1.4)) {
      if (!wall(0.2, 1.55, 1.4) && !wall(-0.2, 1.55, 1.4)) this.addCover(x, y, z, fx, fz, 1, 0, cells);
      return;
    }
    if (!end || !wall(0, 1.55, 0.9)) return;
    for (let side = -1; side <= 1; side += 2) {
      if (!wall(0.26 * side, 1.55, 0.9) || wall(0.8 * side, 1.55, 1.4)) continue;
      const e = this.walk(x, y, z, x + fz * 0.8 * side, z - fx * 0.8 * side);
      if (Math.abs(e - y) < 0.2) this.addCover(x, y, z, fx, fz, 2, side, cells);
    }
  }
  private addCover(x: number, y: number, z: number, fx: number, fz: number, kind: number, side: number, cells: Map<number, number[]>): void {
    const cx = Math.floor(x), cz = Math.floor(z);
    for (let k = -1; k <= 1; k++) for (let i = -1; i <= 1; i++) for (const q of cells.get((cz + k) * 4096 + cx + i) ?? []) {
      const c = this.covers[q];
      if (c.kind === kind && c.side === side && Math.abs(c.y - y) < 1 && c.fx * fx + c.fz * fz > 0.7 && Math.hypot(c.x - x, c.z - z) < 0.9) return;
    }
    const node = this.nearest(x, y, z);
    if (node < 0 || !this.corner(x, y, z, this.x[node], this.y[node], this.z[node])) return;
    const key = cz * 4096 + cx, at = cells.get(key);
    if (at) at.push(this.covers.length); else cells.set(key, [this.covers.length]);
    this.covers.push({ x, y, z, fx, fz, kind, side, node });
  }
}
let rough = false;
let floors = 0;
const FY = new Float64Array(16);
/** Time in the air until a body thrown up at vy is h higher (or lower) on its way down. */
const airTime = (vy: number, h: number): number => (vy + Math.sqrt(Math.max(0, vy * vy - 2 * G * h))) / G;

const cmd: Cmd = { seq: 0, mx: 0, mz: 0, yaw: 0, pitch: 0, buttons: 0, slot: 0, op: 0, opArg: 0, drive: 0, viewTick: -1 };
const FRESH = newPlayerState();
/** Just enough of a world to fly one body through the level. */
function tryout(level: Level, col: Collider): PlayerEnv {
  const none = () => {};
  return { col, level, emit: none, fire: none, kick: none, spear: none, sling: none, tap: none, see: () => NONE, ride: () => null, guns: WEAPONS, team: 0, rules: { shoot: false, hurt: false, jams: false, heat: false }, bodies: new Float64Array(4), bodyCount: 0 };
}

// ---------------------------------------------------------------- moving along a link

/** Standing on the node, or as good as. */
export const arrived = (nav: Nav, to: number, s: PlayerState): boolean =>
  s.grounded === 1 && s.move !== Move.MANTLE && Math.abs(s.y - nav.y[to]) < 0.3 && Math.hypot(s.x - nav.x[to], s.z - nav.z[to]) < 0.45;

/**
 * One tick of input that takes a body along a link. Sets mx, mz, yaw (pitch too on a grapple) and the jump and grapple
 * buttons. SPRINT is yours on WALK, STEP and is set for the rest; other buttons are left alone. Hold on until `arrived`.
 */
export function steer(nav: Nav, from: number, to: number, kind: number, s: PlayerState, c: Cmd): void {
  const tx = nav.x[to], ty = nav.y[to], tz = nav.z[to], dx = tx - s.x, dz = tz - s.z, d = Math.hypot(dx, dz);
  const face = Math.atan2(tx - nav.x[from], tz - nav.z[from]);
  c.buttons &= ~(Btn.JUMP | Btn.GRAPPLE);
  c.mx = 0;
  if (kind <= LinkKind.STEP) {
    if (d > 0.02) c.yaw = Math.atan2(dx, dz);
    c.mz = 1;
    return;
  }
  c.buttons &= ~(Btn.SPRINT | Btn.SLIDE);
  c.yaw = face;
  if (s.move === Move.MANTLE) { c.mz = 1; return; }
  const below = s.y < ty - 0.3, sin = Math.sin(face), cos = Math.cos(face);
  if (kind === LinkKind.GRAPPLE) {
    const h = nav.hookOf(from, to);
    if (s.grounded && below && s.rope === Rope.IDLE && d < 2.5) {
      // Came down on something just beside it: hop up.
      c.yaw = Math.atan2(dx, dz); c.mz = 0.8;
      if (!(s.prev & Btn.JUMP)) c.buttons |= Btn.JUMP;
      return;
    }
    if (h && (s.rope !== Rope.IDLE || (s.grounded && below))) {
      c.yaw = Math.atan2(h[0] - s.x, h[2] - s.z);
      c.pitch = -Math.atan2(h[1] - s.y - s.eye, Math.hypot(h[0] - s.x, h[2] - s.z));
      c.mz = s.rope !== Rope.IDLE ? 1 : 0;
      if (s.rope !== Rope.IDLE || (!(s.prev & Btn.GRAPPLE) && s.rcd <= 0)) c.buttons |= Btn.GRAPPLE;
      return;
    }
    if (below) { c.yaw = Math.atan2(dx, dz); c.mz = 1; return; }
  }
  if (kind === LinkKind.MANTLE && below && s.grounded) {
    // Knocked off the line: go back to the start first.
    const ox = s.x - nav.x[from], oz = s.z - nav.z[from];
    if (Math.abs(ox * cos - oz * sin) > 0.5) { c.yaw = Math.atan2(-ox, -oz); c.mz = 0.8; return; }
  }
  let vx: number, vz: number;
  if (s.grounded) {
    // Ease in to the goal; the speed off a ledge is the one that lands there.
    let v = Math.min(5, d * 7);
    if (kind === LinkKind.DROP && s.y > ty + 0.3) v = clamp(d / Math.sqrt((2 * (s.y - ty)) / G), 1.5, 4);
    if (kind === LinkKind.MANTLE && below) {
      // Slow enough not to start a wall-run, and not sliding sideways.
      v = 4;
      if (!(s.prev & Btn.JUMP) && Math.hypot(s.vx, s.vz) < 4.6 && Math.abs(s.vx * cos - s.vz * sin) < 1.2) c.buttons |= Btn.JUMP;
    }
    if (kind === LinkKind.JUMP) {
      const fx = nav.x[from], fz = nav.z[from], L = Math.hypot(tx - fx, tz - fz), gone = ((s.x - fx) * (tx - fx) + (s.z - fz) * (tz - fz)) / L;
      if (gone < L - 1 && s.y > Math.min(nav.y[from], ty) - 0.6) {
        v = Math.min(8, d / airTime(MOVE.jumpSpeed, ty - s.y));
        const look = Math.max(0.05, Math.hypot(s.vx, s.vz) / 60 * 1.05), f = nav.floorAt(s.x + (dx / d) * look, s.y, s.z + (dz / d) * look, STEP);
        if (f !== f && !(s.prev & Btn.JUMP)) c.buttons |= Btn.JUMP;
        if (v > 5) c.buttons |= Btn.SPRINT;
      }
    }
    const cap = c.buttons & Btn.SPRINT ? MOVE.sprintSpeed : MOVE.walkSpeed;
    vx = d > 0.02 ? ((dx / d) * v) / cap : 0; vz = d > 0.02 ? ((dz / d) * v) / cap : 0;
  } else if (kind === LinkKind.MANTLE && below) {
    // Straight at the wall, but never so fast along it that the climb turns into a wall-run.
    const go = s.move === Move.WALLRUN || Math.hypot(s.vx, s.vz) > 4.4 ? 0 : 1;
    vx = sin * go; vz = cos * go;
  } else {
    // Steer the fall so that it ends on the goal.
    const t = Math.max(0.12, airTime(s.vy, ty - s.y));
    vx = dx / t - s.vx; vz = dz / t - s.vz;
    const e = Math.hypot(vx, vz), k = e < 0.25 ? 0 : 1 / e;
    vx *= k; vz *= k;
    if (s.rt > 0 && s.ry > s.y) {
      // Within a moment of a grapple the body climbs back to the hook by itself unless steered away: wriggle, leaning off it.
      const hx = s.rx - s.x, hz = s.rz - s.z, hl = Math.hypot(hx, hz) || 1, side = s.vx * hz - s.vz * hx > 0 ? -1 : 1;
      if (vx * hx + vz * hz >= -0.05 * hl) { vx = (hz * side * 0.98 - hx * 0.2) / hl; vz = (-hx * side * 0.98 - hz * 0.2) / hl; }
    }
    if (kind === LinkKind.JUMP) c.buttons |= Btn.SPRINT;
  }
  c.mx = vx * cos - vz * sin;
  c.mz = vx * sin + vz * cos;
}

// ---------------------------------------------------------------- paths

/** One path asked for: a resumable A* search. It works in tables of its own, or in those of the desk that serves a whole fight. */
export class PathQuery {
  /** 0 idle, 1 waiting or running, 2 found, 3 failed. */
  state = 0;
  /** How far the asker is from the nearest person: the desk serves the closest first. */
  near = 0;
  from = -1; goal = -1; robot = false; danger: Float32Array | null = null;
  /** From start to goal. A longer path is cut off at 256 nodes: walk it, then ask again. */
  readonly nodes = new Int32Array(256);
  /** Kind of the link into nodes[i]. */
  readonly kinds = new Uint8Array(256);
  length = 0;
  private own: Search | null = null;
  readonly nav: Nav;
  constructor(nav: Nav) { this.nav = nav; }

  /** Robots may use WALLRUN and GRAPPLE. `danger` is an extra cost per node, in seconds. */
  begin(from: number, to: number, robot: boolean, danger: Float32Array | null = null): void {
    const nav = this.nav, reach = robot ? nav.byRope : nav.byFoot;
    this.length = 0; this.from = from; this.goal = to; this.robot = robot; this.danger = danger;
    this.state = from < 0 || to < 0 || from >= nav.n || to >= nav.n || (reach[from] && !reach[to]) || (!robot && nav.region[from] !== nav.region[to]) ? 3 : 1;
    if (this.own) this.own.query = null;
  }
  /** Search on without a desk. */
  step(maxExpansions: number): number {
    if (this.state !== 1) return this.state;
    const s = (this.own ??= new Search(this.nav));
    if (s.query !== this) s.begin(this);
    s.step(maxExpansions);
    return this.state;
  }
}

/** All the searches of a fight, one after another in one set of tables, for a fixed amount of work per tick. */
export class PathDesk {
  private readonly waiting: PathQuery[] = [];
  private search: Search | null = null;
  ask(q: PathQuery): void { if (!this.waiting.includes(q)) this.waiting.push(q); }
  run(most: number): void {
    const { waiting } = this;
    while (most > 0 && waiting.length) {
      let q = this.search?.query ?? null;
      // Asked for something else meanwhile: start over, in its turn.
      if (!q || q.state !== 1 || !this.search!.serves(q)) {
        let best = -1;
        for (let i = waiting.length - 1; i >= 0; i--) {
          if (waiting[i].state !== 1) { waiting.splice(i, 1); if (best > i) best--; } else if (best < 0 || waiting[i].near <= waiting[best].near) best = i;
        }
        if (best < 0) return;
        q = waiting[best];
        if (this.search?.nav !== q.nav) this.search = new Search(q.nav);
        this.search!.begin(q);
      }
      most -= this.search!.step(most);
      if ((q.state as number) !== 1) { waiting.splice(waiting.indexOf(q), 1); this.search!.query = null; }
    }
  }
}

/** The tables a search works in. Nothing is allocated after the constructor. */
class Search {
  query: PathQuery | null = null;
  readonly nav: Nav;
  private readonly g: Float32Array;
  private readonly f: Float32Array;
  private readonly prev: Int32Array;
  private readonly via: Uint8Array;
  /** Search that last touched the node: 2 * pass while open, plus 1 once done. */
  private readonly mark: Int32Array;
  /** Place in the heap. */
  private readonly place: Int32Array;
  private readonly heap: Int32Array;
  private size = 0;
  private pass = 0;
  private from = -1;
  private goal = -1;
  private most = 0;
  private scale = 0;
  private danger: Float32Array | null = null;

  constructor(nav: Nav) {
    this.nav = nav;
    this.g = new Float32Array(nav.n); this.f = new Float32Array(nav.n);
    this.prev = new Int32Array(nav.n); this.via = new Uint8Array(nav.n);
    this.mark = new Int32Array(nav.n); this.place = new Int32Array(nav.n); this.heap = new Int32Array(nav.n + 1);
  }

  serves(q: PathQuery): boolean { return q.from === this.from && q.goal === this.goal; }
  begin(q: PathQuery): void {
    const { from, goal: to, robot, danger } = q;
    this.query = q; this.from = from; this.size = 0;
    this.pass++;
    this.goal = to;
    this.most = robot ? LinkKind.GRAPPLE : LinkKind.MANTLE;
    // A little greedy: far fewer nodes looked at, for paths a few percent longer at worst.
    this.scale = PACE * 1.08;
    this.danger = danger;
    this.g[from] = 0;
    this.f[from] = 0;
    this.prev[from] = -1;
    this.via[from] = 0;
    this.mark[from] = this.pass * 2;
    this.place[from] = 0;
    this.heap[this.size++] = from;
  }

  /** Look at up to so many nodes; returns how many it was. */
  step(maxExpansions: number): number {
    const q = this.query!;
    const { nav, g, f, mark, prev, via, goal, danger, scale, most } = this, { start, to, kind, cost, x, y, z } = nav;
    const open = this.pass * 2, gx = x[goal], gy = y[goal], gz = z[goal];
    for (let left = maxExpansions; left > 0; left--) {
      if (!this.size) { q.state = 3; return maxExpansions - left + 1; }
      const a = this.pop();
      mark[a] = open + 1;
      if (a === goal) { this.trace(q); q.state = 2; return maxExpansions - left + 1; }
      for (let l = start[a], end = start[a + 1]; l < end; l++) {
        const b = to[l];
        // The winch needs its rest: never one flight straight after another.
        if (mark[b] === open + 1 || kind[l] > most || (kind[l] === LinkKind.GRAPPLE && via[a] === LinkKind.GRAPPLE)) continue;
        const v = g[a] + cost[l] + (danger ? danger[b] : 0), fresh = mark[b] !== open;
        if (!fresh && v >= g[b]) continue;
        g[b] = v; prev[b] = a; via[b] = kind[l];
        const dx = Math.abs(x[b] - gx), dz = Math.abs(z[b] - gz), dy = Math.abs(y[b] - gy);
        f[b] = v + ((dx > dz ? dx + 0.4142 * dz : dz + 0.4142 * dx) + dy * 0.5) * scale;
        if (fresh) { mark[b] = open; this.place[b] = this.size; this.heap[this.size++] = b; }
        this.rise(this.place[b]);
      }
    }
    return maxExpansions;
  }

  private rise(i: number): void {
    const { heap, f, place } = this, n = heap[i], v = f[n];
    while (i > 0) {
      const p = (i - 1) >> 1, m = heap[p];
      if (f[m] <= v) break;
      heap[i] = m; place[m] = i;
      i = p;
    }
    heap[i] = n; place[n] = i;
  }
  private pop(): number {
    const { heap, f, place } = this, top = heap[0], n = heap[--this.size], v = f[n], size = this.size;
    let i = 0;
    for (;;) {
      let c = i * 2 + 1;
      if (c >= size) break;
      if (c + 1 < size && f[heap[c + 1]] < f[heap[c]]) c++;
      if (f[heap[c]] >= v) break;
      heap[i] = heap[c]; place[heap[i]] = i;
      i = c;
    }
    heap[i] = n; place[n] = i;
    return top;
  }
  private trace(q: PathQuery): void {
    let n = 0;
    for (let a = this.goal; a >= 0; a = this.prev[a]) n++;
    q.length = Math.min(n, q.nodes.length);
    for (let a = this.goal, i = n - 1; a >= 0; a = this.prev[a], i--) if (i < q.length) { q.nodes[i] = a; q.kinds[i] = this.via[a]; }
  }
}
