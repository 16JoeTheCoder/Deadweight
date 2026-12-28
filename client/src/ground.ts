// The open road as drawn: chunks of ground from the same seed the rules use, fine near by and coarse far off, what stands on them, and
// scrub that is only there around the eye.
import { Quaternion, Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { CHUNK } from '@shared/frame';
import { MAST, strength } from '@shared/gen/environs';
import { CELL, Highway } from '@shared/gen/highway';
import { furnish } from '@shared/gen/roadside';
import { regionMix } from '@shared/gen/regions';
import { PLACE_BY_KIND, placeForChunk, trackRegionMix } from '@shared/gen/tracks';
import type { Art } from '@shared/gen/kit';
import { ART, HERO_Z, heroKinds, heroesOf, modelOf, type ArtName } from '@shared/gen/stream-art';
import type { Land } from '@shared/land';
import { breatheHere, coverOf, groundOf, Growth, litPane, LOOKS, SCRUB_LEFT, woods } from './environs-view';
import { FarLayer, type FarLandmarkSpec } from './far-layer';
import { RegionStreamer } from './region-stream';
import { bush, horizon, SOIL, tuft } from './scenery-land';
import { air, Kind, L, SPAN } from './scenery-material';
import { Dice, dim, mix, seedOf, Shape, type P3, type RGB } from './scenery-shape';
import { DARK, drawThing, scree, THINGS, type Place } from './scenery-things';
import type { Stage } from './stage';
import { StreamArt } from './stream-art';

/** Chunks behind and ahead that are drawn: fine ones, coarse ones on High, on Low. */
const FINE = [-1, 2], FAR = { high: [-4, 10], low: [-2, 5] };
/** Metres to each side of the road that are drawn. */
const WIDE = 520, COARSE = 16;
/** Size of a patch of scrub, and how far patches reach. */
const PATCH = 8, SCRUB = { high: 96, low: 34 };
interface Tile { index: number; cx: number; fine: boolean; meshes: Mesh[]; small: Mesh[]; caster: boolean;
  /** Streamed models on it: which, where on the tile, quarter turns; `stand` is drawn in their place until all of `wait` have come. */
  models: { name: ArtName; x: number; y: number; z: number; q: number }[]; wait: ArtName[]; stand: Mesh | null }
/** Where the turbine's hub is on its model. */
const HUB = [0, 61.75, -3.6] as const;

export class Ground {
  private readonly stage: Stage;
  private readonly road: Highway;
  private readonly land: Land;
  private readonly tiles = new Map<string, Tile>();
  private job: Generator<void, Tile> | null = null; private jobKey = '';
  private readonly hills: Mesh;
  readonly far: FarLayer;
  readonly streamer: RegionStreamer;
  readonly art: StreamArt;
  /** What grows in the stretch around the eye. */
  private readonly growth: Growth;
  /** What the models were last laid out for. */
  private laid = -1; private dirty = true;
  /** How loud the motel sign buzzes here, 0 to 1. */
  buzz = 0;
  private shadeT = 0; private readonly shading = new Set<Mesh>();
  private landmarkChunk = -9999;
  private readonly patches: { mesh: Mesh; to: Float32Array }[] = [];
  private px = NaN; private pz = NaN; private wasLow = false;
  constructor(stage: Stage, road: Highway, land: Land, low = false) {
    this.stage = stage; this.road = road; this.land = land;
    const s = new Shape(); horizon(s, [], 1, 'open', 0, 0, road.seed);
    this.hills = s.mesh('hills', stage.scene)!; this.hills.material = stage.world; this.hills.unfreezeWorldMatrix(); this.hills.alwaysSelectAsActiveMesh = true; this.hills.applyFog = false;
    this.far = new FarLayer(stage);
    this.art = new StreamArt(stage); this.growth = new Growth(stage);
    // A country's own landmarks come and go with it; everything else is asked for by the tile it stands on.
    const kinds = (id: string): ArtName[] => { const all = heroKinds(id); return heroesOf(road).map((h) => h.kind).filter((k, i, l) => all.includes(k) && l.indexOf(k) === i); };
    this.streamer = new RegionStreamer(road.track, road.seed, low, {
      want: (kit) => { for (const k of kinds(kit.id)) this.art.want(k); },
      ready: (kit) => kinds(kit.id).every((k) => { const s = this.art.models.get(k)?.state; return s === 'ready' || s === 'lost'; }),
      drop: (kit, left) => { const still = new Set(left.flatMap((q) => kinds(q.id))); for (const k of kinds(kit.id)) if (!still.has(k) && ![...this.tiles.values()].some((t) => t.models.some((m) => m.name === k))) this.art.drop(k); },
    });
    for (let i = 0; i < 7; i++) this.patches.push({ mesh: this.patch(i), to: new Float32Array(16 * 640) });
    stage.tex.level(null, null);
    this.moved();
  }
  /** The frame was moved: everything drawn goes along. */
  moved(): void {
    air.moved = [this.land.originX * CHUNK, this.land.originZ * CHUNK]; air.hills = 1;
    for (const t of this.tiles.values()) this.place(t);
    this.dirty = true;
    this.px = NaN;
  }
  private place(t: Tile): void {
    for (const m of t.meshes) { m.unfreezeWorldMatrix(); m.position.set((t.cx - this.land.originX) * CHUNK, 0, (t.index - this.land.originZ) * CHUNK); m.freezeWorldMatrix(); }
  }
  /** Once a frame. `all` builds everything at once, behind a loading screen. `lookZ` culls chunks completely behind the viewer. */
  update(x: number, y: number, z: number, low: boolean, all = false, lookZ = 0): void {
    const { land } = this, here = Math.floor(z / CHUNK) + land.originZ, far = low ? FAR.low : FAR.high;
    this.hills.position.set(x, y * 0.6, z);
    const wz = z + land.originZ * CHUNK;
    this.streamer.update(wz, 2.0); breatheHere(this.road, wz);
    if (!all) this.art.pump(1.6);
    const tm = trackRegionMix(this.road.track, this.road.seed, wz);
    const hz = mix(tm.a.haze, tm.b.haze, tm.k);
    // A region's haze is its colour by day; in the dark everything far away takes that of the air.
    const dark = Math.min(1, air.night), h = air.haze;
    this.far.setHaze(hz[0] + (h[0] - hz[0]) * dark, hz[1] + (h[1] - hz[1]) * dark, hz[2] + (h[2] - hz[2]) * dark);
    if (Math.abs(here - this.landmarkChunk) >= 8) {
      this.landmarkChunk = here;
      this.refreshLandmarks(here);
    }
    this.far.update(x, y, z, land.originX, land.originZ);
    for (const [k, t] of this.tiles) {
      const d = t.index - here, gone = t.fine ? d < FINE[0] - 1 || d > FINE[1] + 1 : d < far[0] - 1 || d > far[1] + 1;
      if (gone) { this.drop(t); this.tiles.delete(k); this.dirty = true; continue; }
      const behind = (lookZ > 0.35 && d < -1) || (lookZ < -0.35 && d > 1);
      const covered = behind || (!t.fine && this.tiles.has(`${t.index}f`)), near = Math.max(0, t.index * CHUNK - (z + land.originZ * CHUNK), z + land.originZ * CHUNK - (t.index + 1) * CHUNK);
      for (const m of t.meshes) { const on = !covered && (m !== t.stand || t.wait.length > 0) && (!t.small.includes(m) || near < (low ? 60 : 190)); if (m.isEnabled() !== on) m.setEnabled(on); }
      const cast = t.fine && !low && !behind && near < 60;
      if (cast !== t.caster) { t.caster = cast; for (const m of t.meshes.slice(1)) if (cast) this.stage.shadows.addShadowCaster(m, false); else this.stage.shadows.removeShadowCaster(m, false); }
    }
    for (;;) {
      if (!this.job) {
        const want = this.next(here, far);
        if (!want) break;
        this.jobKey = want.key; this.job = this.build(want.index, want.fine);
      }
      const r = this.job.next();
      if (r.done) { this.job = null; this.tiles.set(this.jobKey, r.value); this.place(r.value); this.dirty = true; }
      if (!all) break;
    }
    if (this.dirty || this.laid !== this.art.version) this.layOut();
    this.live(x, y, z);
    if (Math.hypot(x - this.px, z - this.pz) > PATCH / 2 || Number.isNaN(this.px) || low !== this.wasLow) { this.px = x; this.pz = z; this.wasLow = low; this.scatter(x, z, low ? SCRUB.low : SCRUB.high); this.growth.scatter(this.road, x, z, land.originX * CHUNK, land.originZ * CHUNK, low); }
  }
  /** Every streamed model where the drawn tiles have it. */
  private layOut(): void {
    const { art, land } = this;
    this.dirty = false; this.laid = art.version; this.far.touch();
    art.clear();
    for (const t of this.tiles.values()) {
      if (t.wait.length) t.wait = t.wait.filter((n) => !art.ready(n));
      if (t.wait.length || (!t.fine && this.tiles.has(`${t.index}f`))) continue;
      const x = (t.cx - land.originX) * CHUNK, z = (t.index - land.originZ) * CHUNK;
      for (const m of t.models) art.put(m.name, x + m.x, m.y, z + m.z, m.q);
    }
    art.show();
  }
  /** What moves or hums on them. */
  private live(x: number, y: number, z: number): void {
    const { art } = this, now = air.time;
    art.spin('wind-turbine', 'rotor', now * 0.32, HUB);
    // Shadows only from what stands close, and only on High.
    if ((this.shadeT = (this.shadeT + 1) % 20) === 0) for (const m of art.models.values()) for (const p of m.parts) {
      let near = false;
      if (!this.wasLow) for (let i = 0; i < p.n && !near; i++) near = Math.hypot(p.to[i * 16 + 12] - x, p.to[i * 16 + 14] - z) < 70;
      if (near === this.shading.has(p.mesh)) continue;
      if (near) { this.shading.add(p.mesh); this.stage.shadows.addShadowCaster(p.mesh, false); } else { this.shading.delete(p.mesh); this.stage.shadows.removeShadowCaster(p.mesh, false); }
    }
    this.buzz = 0;
    const lit = art.part('motel-sign', 'lit');
    if (!lit?.n) return;
    // A tube that will not quite hold: mostly on, with a stutter every few seconds.
    const u = (now * 0.37) % 1, on = u > 0.12 || Math.sin(now * 61) + Math.sin(now * 37) > 0.4;
    if (lit.mesh.isEnabled() !== on) lit.mesh.setEnabled(on);
    for (let i = 0; i < lit.n; i++) this.buzz = Math.max(this.buzz, 1 - Math.hypot(lit.to[i * 16 + 12] - x, lit.to[i * 16 + 13] + 8 - y, lit.to[i * 16 + 14] - z) / 55);
    if (!on) this.buzz *= 0.25;
  }
  /** What is missing most: ground underfoot, then ahead. */
  private next(here: number, far: number[]): { index: number; fine: boolean; key: string } | null {
    for (const d of [0, 1, -1, 2]) if (!this.tiles.has(`${here + d}f`)) return { index: here + d, fine: true, key: `${here + d}f` };
    for (let d = 0; d <= far[1]; d++) for (const e of [d, -d]) if (e >= far[0] && !this.tiles.has(`${here + e}c`)) return { index: here + e, fine: false, key: `${here + e}c` };
    return null;
  }
  private drop(t: Tile): void { for (const m of t.meshes) { this.stage.shadows.removeShadowCaster(m, false); m.dispose(); } }

  /** One chunk, a few rows of points at a time, in coordinates of its own. */
  private *build(index: number, fine: boolean): Generator<void, Tile> {
    const { road, stage } = this, z0 = index * CHUNK, cx = Math.round(road.x((index + 0.5) * CHUNK) / CHUNK), x0 = cx * CHUNK, step = fine ? CELL : COARSE, rows = CHUNK / step;
    const xs: number[] = [], mid0 = Math.round((road.x(z0 + CHUNK / 2) - x0) / COARSE) * COARSE;
    // Exactly the points the rules use where they have ground; coarse beyond.
    // Where the land has a shape of its own, more points near the road keep it from afar.
    const env = road.environIn(index), dense = fine ? 320 : env ? 96 : 0;
    for (let x = mid0 - WIDE; x <= mid0 + WIDE; x += Math.abs(x + 0.1) < dense ? (fine ? CELL : COARSE / 2) : COARSE) xs.push(x);
    const n = xs.length, w = n, H = new Float32Array((rows + 3) * n), s = new Shape();
    const soil = SOIL[1], cover = coverOf(env), earth = { kind: cover, under: L.dirt, blend: 0 }; s.paint(soil, L.sand, earth);
    const u0 = (x0 / SPAN[L.sand]) % 1 * SPAN[L.sand], v0 = (z0 / SPAN[L.sand]) % 1 * SPAN[L.sand];
    for (let j = 0; j < rows + 3; j++) {
      const z = z0 + (j - 1) * step, mid = road.x(z), sl = road.slope(z), k = 1 / Math.sqrt(1 + sl * sl), y = road.y(z);
      for (let i = 0; i < n; i++) { const x = x0 + xs[i]; H[j * w + i] = road.lie(x, z, Math.abs(x - mid) * k, y); }
      if (fine && j % 5 === 4) yield;
    }
    const base = s.count, row = (j: number, drop: number): void => {
      const z = z0 + j * step, mid = road.x(z), sl = road.slope(z), k = 1 / Math.sqrt(1 + sl * sl), o = (j + 1) * w;
      // Long Haul regions or Slice 13 track region kits colour the earth smoothly across boundaries.
      if (road.haul) { const g = regionMix(road.seed, z, region); own = mix(g.a.soil, g.b.soil, g.k); }
      else { const g = trackRegionMix(road.track, road.seed, z); own = mix(g.a.soil, g.b.soil, g.k); }
      earth.blend = 0; s.paint(own, L.sand, earth);
      const here = road.environAt(z), ek = here ? strength(here, z) : 0, ry = ek ? road.y(z) : 0;
      for (let i = 0; i < n; i++) {
        const x = x0 + xs[i], l = Math.max(0, i - 1), r = Math.min(n - 1, i + 1), gx = (H[o + r] - H[o + l]) / (xs[r] - xs[l]), gz = (H[o + w + i] - H[o - w + i]) / (2 * step), q = 1 / Math.sqrt(1 + gx * gx + gz * gz), off = (x - mid) * k, wild = road.wild(x, z) * (1 - ek * 0.75);
        if (ek > 0) { const g = groundOf(here!, ek, Math.abs(off), off > 0 ? 1 : -1, H[o + i], ry, own); earth.blend = g[3]; s.paint([g[0], g[1], g[2]], L.sand, earth); }
        s.v(xs[i], H[o + i] - drop, j * step, -gx * q, q, -gz * q, xs[i] + u0, j * step + v0, off, j * step, Math.max(0, Math.min(1, (wild - 0.3) * 4)), Math.max(0, Math.min(1, (-wild - 0.5) * 5)));
      }
    };
    let own: RGB = soil;
    // A skirt at both ends hides the seam between fine and coarse.
    row(0, 4); for (let j = 0; j <= rows; j++) { row(j, 0); if (fine && j % 8 === 7) yield; } row(rows, 4);
    for (let j = 0; j < rows + 2; j++) for (let i = 0; i < n - 1; i++) { const a = base + j * n + i, b = a + 1, c = a + n, d = c + 1; s.tri(a, d, b); s.tri(a, c, d); }
    // Water lies on the same points, only where the land is under it: no draw of its own, no seam.
    if (env?.def.wet) {
      const wet = env.water, ids = new Int32Array(n * (rows + 1)).fill(-1), look = LOOKS[env.kind].water!; s.paint(look, L.sand, { kind: Kind.water });
      const at = (j: number, i: number): number => { const o = j * n + i; if (ids[o] < 0) ids[o] = s.v(xs[i], wet, j * step, 0, 1, 0, xs[i], j * step, wet - H[(j + 1) * w + i]); return ids[o]; };
      for (let j = 0; j < rows; j++) { if (strength(env, z0 + j * step) < 0.38 || strength(env, z0 + (j + 1) * step) < 0.38) continue; for (let i = 0; i < n - 1; i++) { const o = (j + 1) * w + i; if (Math.min(H[o], H[o + 1], H[o + w], H[o + w + 1]) > wet) continue; const a = at(j, i), b = at(j, i + 1), c = at(j + 1, i), d = at(j + 1, i + 1); s.tri(a, d, b); s.tri(a, c, d); } }
    }
    yield;
    const meshes: Mesh[] = [], small: Mesh[] = [], add = (shape: Shape, name: string): Mesh | null => {
      const m = shape.mesh(name, stage.scene); if (!m) return null;
      m.doNotSyncBoundingInfo = false; m.material = stage.world; m.receiveShadows = fine; m.applyFog = false; meshes.push(m); return m;
    };
    add(s, 'land');
    yield;
    const stand = new Shape(), models: Tile['models'] = [], wait: ArtName[] = [], seen = new Set<Art>(), lamps = new Set<Art>();
    const main = new Shape(), little = new Shape(), p: Place = { act: 1, main, small: little, lamps: [], sparks: [], poles: [], stain: () => {}, far: !fine }, things = new Map<Art, ReturnType<typeof furnish>>();
    for (const b of furnish(road, index, cx)) {
      // Drawn by the hand that moves it (happenings-view.ts).
      if (b.art?.kind === 'moving') continue;
      // What has no picture of its own is drawn as the boxes it is made of, turned as they are.
      if (b.art && THINGS[b.art.kind]) { const l = things.get(b.art); if (l) l.push(b); else things.set(b.art, [b]); continue; }
      const model = b.art && modelOf(b.art.kind);
      // Far off, only landmarks are worth their model; the rest is a few boxes.
      const come = model && (fine || ART[model].pack === 'heroes');
      if (model && !lamps.has(b.art!)) { lamps.add(b.art!); const a = b.art!; litPane(main, model, a.x, a.y, a.z, a.q, seedOf(cx * CHUNK + a.x, index * CHUNK + a.z, 3), !fine); }
      if (come && !seen.has(b.art!)) { const a = b.art!; seen.add(a); models.push({ name: model, x: a.x, y: a.y, z: a.z, q: a.q }); if (!this.art.ready(model)) { this.art.want(model); if (!wait.includes(model)) wait.push(model); } }
      const to = come ? stand : main;
      const [c, lay] = matStyle[b.mat] ?? matStyle.concrete;
      to.paint(dim(c, 1 + b.tint), lay);
      if (b.axes[0] > 0.999 && b.axes[4] > 0.999) to.box(b.x, b.y - b.hy, b.z, b.hx * 2, b.hy * 2, b.hz * 2);
      else to.pushAxes(b.x, b.y, b.z, b.axes).box(0, -b.hy, 0, b.hx * 2, b.hy * 2, b.hz * 2).pop();
    }
    let grown = 0;
    for (const [a, l] of things) { const grows = a.kind.startsWith('env:'); if (fine || grows || a.kind === 'pole' || a.kind === 'boulder' || a.kind === 'truck') drawThing(p, a, l); if (grows ? ++grown % (fine ? 10 : 60) === 0 : fine) yield; }
    if (env) {
      yield* woods(main, road, env, index, x0, CHUNK);
      // The wires of a line of masts, on to the next chunk.
      if (env.kind === 'pylon-line' && fine) { main.paint(DARK, L.concrete); const mast = (c: number, sd: number): P3 | null => { const z = c * CHUNK + 64, e = road.environAt(z); if (!e || strength(e, z) <= 0.12) return null; const q = road.slope(z), x = road.x(z) + sd * MAST * Math.sqrt(1 + q * q); return [x - x0, road.height(x, z) - 0.06, z - z0]; };
        for (const sd of [-1, 1]) { const a = mast(index, sd), b = mast(index + 1, sd); if (a && b) for (const [o, y] of [[-6.2, 18], [6.2, 18], [-4.2, 22], [4.2, 22]]) main.cable([a[0] + o, a[1] + y, a[2]], [b[0] + o, b[1] + y, b[2]], 4.5, 0.035, 12); } }
    }
    // Wires run on into the next chunk, whose first pole follows from the seed as well.
    if (fine) {
      const next = Math.round(road.x((index + 1.5) * CHUNK) / CHUNK), more: Place = { ...p, main: new Shape(), small: new Shape(), poles: [] };
      const first = furnish(road, index + 1, next).filter((b) => b.art?.kind === 'pole'), a = first[0]?.art;
      if (a) { drawThing(more, a, first.filter((b) => b.art === a)); for (const q of more.poles) p.poles.push([q[0] + (next - cx) * CHUNK, q[1], q[2] + CHUNK]); }
      little.paint(DARK, L.concrete);
      for (let i = 0; i + 3 < p.poles.length; i += 2) for (const e of [0, 1]) { const q: P3 = p.poles[i + e], r: P3 = p.poles[i + 2 + e]; little.cable(q, r, 0.9, 0.016, 10); }
    }
    add(main, 'roadside');
    const m = add(little, 'roadside-small'); if (m) small.push(m);
    return { index, cx, fine, meshes, small, caster: false, models, wait, stand: wait.length ? add(stand, 'stand-ins') : null };
  }

  /** A clump of dry things, about six metres across, on flat ground around 0. */
  private patch(i: number): Mesh {
    const d = new Dice(900 + i), s = new Shape(), dry: RGB = [0.62, 0.51, 0.29], green: RGB = [0.42, 0.43, 0.24], at = (): [number, number] => { const a = d.f() * 6.28, r = 3 * Math.sqrt(d.f()); return [Math.sin(a) * r, Math.cos(a) * r]; };
    for (let k = [9, 6, 3, 12, 2, 1, 0][i]; k > 0; k--) { const [x, z] = at(); tuft(s, x, -0.03, z, d.in(0.2, 0.55), mix(dry, green, d.f() * (i % 3 === 0 ? 0.8 : 0.3)), d, d.int(6, 11)); }
    for (let k = [0, 1, 2, 0, 1, 0, 0][i]; k > 0; k--) { const [x, z] = at(); bush(s, x, -0.05, z, d.in(0.45, 0.9), mix([0.4, 0.38, 0.24], green, d.f()), d); }
    for (let k = [1, 0, 1, 0, 3, 4, 2][i]; k > 0; k--) { const [x, z] = at(); scree(s, x, -0.02, z, 0.5, d.int(2, 5), dim(SOIL[1], d.in(0.8, 1)), d, L.rock, 0.2); }
    const m = s.mesh(`scrub${i}`, this.stage.scene)!;
    m.unfreezeWorldMatrix(); m.position.setAll(0); m.material = this.stage.world; m.receiveShadows = true; m.applyFog = false; m.alwaysSelectAsActiveMesh = true; m.freezeWorldMatrix();
    return m;
  }
  /** Which clump stands where follows from the place alone, so nothing changes when somebody comes back. */
  private scatter(x: number, z: number, reach: number): void {
    const { land, road } = this, ax = land.originX * CHUNK, az = land.originZ * CHUNK, i0 = Math.floor((x + ax - reach) / PATCH), i1 = Math.ceil((x + ax + reach) / PATCH), j0 = Math.floor((z + az - reach) / PATCH), j1 = Math.ceil((z + az + reach) / PATCH), used = this.patches.map(() => 0);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      let h = Math.imul(i, 73856093) ^ Math.imul(j, 19349663); h = Math.imul(h ^ (h >>> 13), 0x5bd1e995); h = (h ^ (h >>> 15)) >>> 0;
      const wx = (i + 0.2 + 0.6 * ((h & 255) / 255)) * PATCH, wz = (j + 0.2 + 0.6 * (((h >> 8) & 255) / 255)) * PATCH, far = Math.hypot(wx - ax - x, wz - az - z);
      if (far > reach) continue;
      const off = road.off(wx, wz), wild = road.wild(wx, wz), e = road.environAt(wz), dice = ((h >> 16) & 255) / 255;
      if (e) { const k = strength(e, wz); if (((h >>> 5) & 255) / 255 > 1 - k * (1 - SCRUB_LEFT[e.kind]) || (e.def.wet && k > 0.4 && road.height(wx, wz) < e.water)) continue; }
      // Thick along the ditch, where water runs off the tarmac; thin on gravel, stones on rock.
      if (off < 9.6 || dice > (off < 17 ? 0.85 : wild < -0.4 ? 0.7 : 0.5 - wild * 0.35)) continue;
      const kind = wild < -0.5 ? 4 + (h % 3) : wild > 0.45 ? [1, 5, 6, 2][h % 4] : [0, 1, 2, 3, 0, 4][h % 6], p = this.patches[kind];
      if (used[kind] >= 640) continue;
      const lx = wx - ax, lz = wz - az, y = road.height(wx, wz), gx = (road.height(wx + 1.5, wz) - road.height(wx - 1.5, wz)) / 3, gz = (road.height(wx, wz + 1.5) - road.height(wx, wz - 1.5)) / 3;
      const size = (0.75 + 0.6 * (((h >> 24) & 255) / 255)) * Math.min(1, (reach - far) / 12);
      up.set(-gx, 1, -gz).normalize(); Quaternion.FromUnitVectorsToRef(Vector3.UpReadOnly, up, tilt); Quaternion.RotationAxisToRef(Vector3.UpReadOnly, (h & 1023) * 0.00614, turn); tilt.multiplyToRef(turn, turn);
      scale.setAll(size); spot.set(lx, y, lz); Matrix.ComposeToRef(scale, turn, spot, mat); mat.copyToArray(p.to, used[kind]++ * 16);
    }
    this.patches.forEach((p, k) => {
      p.mesh.setEnabled(used[k] > 0);
      if (!used[k]) return;
      if (p.mesh.thinInstanceCount === 0) p.mesh.thinInstanceSetBuffer('matrix', p.to, 16, false); else p.mesh.thinInstanceBufferUpdated('matrix');
      p.mesh.thinInstanceCount = used[k];
    });
  }
  private refreshLandmarks(here: number): void {
    const list: FarLandmarkSpec[] = [];
    const { road } = this;
    for (let ch = here + 4; ch <= here + 28; ch += 4) {
      const p = placeForChunk(road.track, road.seed, ch, false);
      const spec = PLACE_BY_KIND[p.kind];
      const wz = (ch + 0.5) * CHUNK;
      const side = (ch & 4) ? 1 : -1;
      const wx = road.x(wz) + side * (280 + ((ch * 37) & 255));
      list.push({
        kind: spec.landmark,
        worldX: wx,
        worldY: road.y(wz),
        worldZ: wz,
        scale: 1.0 + ((ch * 13) % 5) * 0.12,
      });
    }
    // The road's own landmarks, seen from afar as the boxes they are made of, until their tile is there to draw them.
    for (const h of heroesOf(road)) {
      if (h.chunk < here - 24 || h.chunk > here + 48) continue;
      const wz = h.chunk * CHUNK + HERO_Z, wx = road.x(wz) + h.side * h.off;
      list.push({ kind: 'hero', hero: h.kind, half: h.side < 0, worldX: wx, worldY: road.height(wx, wz), worldZ: wz, hide: () => this.tiles.has(`${h.chunk}c`) || this.tiles.has(`${h.chunk}f`) });
    }
    this.far.setLandmarks(list);
  }
  dispose(): void {
    for (const t of this.tiles.values()) this.drop(t);
    this.tiles.clear();
    this.hills.dispose();
    this.far.dispose();
    this.streamer.dispose();
    for (const m of this.shading) this.stage.shadows.removeShadowCaster(m, false);
    this.art.dispose(); this.growth.dispose();
    for (const p of this.patches) p.mesh.dispose();
    air.moved = [0, 0]; air.hills = 0;
  }
}
const matStyle: Record<string, [RGB, number]> = { plaster: [[0.76, 0.67, 0.54], L.plaster], concrete: [[0.58, 0.56, 0.52], L.concrete], metal: [[0.42, 0.4, 0.37], L.rusty], wood: [[0.48, 0.36, 0.25], L.planks], sand: [[0.64, 0.54, 0.38], L.sand], mud: [[0.6, 0.4, 0.3], L.mud], rubble: [[0.5, 0.46, 0.41], L.debris], canvas: [[0.58, 0.5, 0.34], L.cloth], dark: [[0.17, 0.16, 0.15], L.concrete] };
const region = regionMix(0, 0);
const up = new Vector3(), tilt = new Quaternion(), turn = new Quaternion(), scale = new Vector3(), spot = new Vector3(), mat = new Matrix();
