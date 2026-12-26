// The pictures scenery is painted with: two stacks of surfaces unpacked by a worker, a noise, the map of roads and stains, and the light in the air.
import { Constants } from '@babylonjs/core/Engines/constants';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { InternalTexture, InternalTextureSource } from '@babylonjs/core/Materials/Textures/internalTexture';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { RawTexture2DArray } from '@babylonjs/core/Materials/Textures/rawTexture2DArray';
import { RawTexture3D } from '@babylonjs/core/Materials/Textures/rawTexture3D';
import type { Scene } from '@babylonjs/core/scene';

/** Changes with the pictures (see tools/textures.mjs): browsers keep files with such a name for good. */
const VERSION = '20261226', SIZE = 1024;
interface Unpacked { i: number; error?: string; format: number; mips: { data: Uint8Array; w: number; h: number }[] }

/** Smooth noise that repeats, spread evenly from 0 to 1 in each channel so that a threshold means a share of the ground. */
function noise(scene: Scene): RawTexture {
  const N = 256, out = new Uint8Array(N * N * 4), f = new Float32Array(N * N);
  let seed = 7; const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let c = 0; c < 4; c++) {
    f.fill(0);
    for (let cells = c === 0 ? 4 : c === 1 ? 6 : 5, amp = 1; cells <= 128; cells *= 2, amp *= 0.52) {
      const g = Float32Array.from({ length: cells * cells }, rnd), s = cells / N;
      for (let y = 0; y < N; y++) {
        const v = y * s, y0 = Math.floor(v), a = v - y0, ty = a * a * (3 - 2 * a), r0 = (y0 % cells) * cells, r1 = ((y0 + 1) % cells) * cells;
        for (let x = 0; x < N; x++) {
          const u = x * s, x0 = Math.floor(u), b = u - x0, tx = b * b * (3 - 2 * b), i0 = x0 % cells, i1 = (x0 + 1) % cells;
          f[y * N + x] += amp * ((g[r0 + i0] * (1 - tx) + g[r0 + i1] * tx) * (1 - ty) + (g[r1 + i0] * (1 - tx) + g[r1 + i1] * tx) * ty);
        }
      }
    }
    let lo = Infinity, hi = -Infinity; for (const v of f) { if (v < lo) lo = v; if (v > hi) hi = v; }
    const bins = new Uint32Array(1025), k = 1023 / (hi - lo);
    for (const v of f) bins[Math.floor((v - lo) * k) + 1]++;
    for (let i = 1; i < 1025; i++) bins[i] += bins[i - 1];
    for (let i = 0; i < f.length; i++) out[i * 4 + c] = (bins[Math.floor((f[i] - lo) * k)] / f.length) * 255;
  }
  const t = RawTexture.CreateRGBATexture(out, N, N, scene, true, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
  t.anisotropicFilteringLevel = 4;
  return t;
}

export class Textures {
  /** Grey until the real ones are in: the place can be seen at once. */
  colour: BaseTexture; bump: BaseTexture;
  splat: BaseTexture; air: RawTexture3D;
  readonly noise: RawTexture;
  private readonly none: BaseTexture; private readonly open: RawTexture3D;
  private readonly scene: Scene;
  /** What is loaded: 0 nothing, 1 half size, 2 full. */
  private have = 0;
  private worker: Worker | null = null;
  constructor(scene: Scene) {
    this.scene = scene; this.noise = noise(scene);
    const flat = (r: number, g: number, b: number) => new RawTexture2DArray(new Uint8Array([r, g, b, 255]), 1, 1, 1, Constants.TEXTUREFORMAT_RGBA, scene, false, false);
    this.colour = flat(110, 110, 110); this.bump = flat(128, 128, 150);
    this.splat = this.none = RawTexture.CreateRGBATexture(new Uint8Array(4), 1, 1, scene, false);
    this.air = this.open = new RawTexture3D(new Uint8Array([255, 255, 0, 0]), 1, 1, 1, Constants.TEXTUREFORMAT_RGBA, scene, false, false);
  }
  /** The two that belong to one level; none of them puts back open air and bare ground. */
  level(splat: BaseTexture | null, air: RawTexture3D | null): void { this.splat = splat ?? this.none; this.air = air ?? this.open; }

  /** Fetches the surfaces: half size on Low. Asking again for what is there costs nothing. */
  load(names: string[], low: boolean): void {
    const want = low ? 1 : 2;
    if (this.have >= want) return;
    this.have = want; this.worker?.terminate();
    const { scene } = this, engine = scene.getEngine() as Engine, gl = engine._gl as WebGL2RenderingContext, caps = engine.getCaps(), base = new URL(import.meta.env.BASE_URL, location.href).href;
    const files = ['', '-n'].flatMap((s) => names.map((n) => `${base}assets/textures/${n}${s}-${VERSION}.ktx2`)), size = low ? SIZE / 2 : SIZE, levels = Math.log2(size) + 1, n = names.length;
    const stacks: (InternalTexture | null)[] = [null, null], pending = {};
    const worker = this.worker = new Worker(`${base}ktx2/decoder.js`), done = () => { worker.terminate(); if (this.worker === worker) this.worker = null; scene.removePendingData(pending); };
    scene.addPendingData(pending);
    let left = files.length, bad = false;
    worker.onerror = (e) => { console.warn('surfaces did not load', e.message); this.have = 0; done(); };
    worker.onmessage = ({ data }: MessageEvent<Unpacked>) => {
      const which = data.i < n ? 0 : 1, raw = data.format === 32856, G = gl.TEXTURE_2D_ARRAY;
      if (data.error) { console.warn('surface', files[data.i], data.error); bad = true; }
      else {
        let t = stacks[which];
        const fresh = !t;
        if (!t) {
          t = stacks[which] = new InternalTexture(engine, InternalTextureSource.Raw2DArray);
          Object.assign(t, { baseWidth: size, baseHeight: size, width: size, height: size, depth: n, baseDepth: n, is2DArray: true, generateMipMaps: true, useMipMaps: true, samplingMode: Constants.TEXTURE_TRILINEAR_SAMPLINGMODE, isReady: true });
        }
        engine._bindTextureDirectly(G, t, true);
        if (fresh) {
          gl.texStorage3D(G, levels, raw ? gl.RGBA8 : data.format, size, size, n);
          gl.texParameteri(G, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(G, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        }
        engine._unpackFlipY(false);
        data.mips.forEach((m, l) => {
          if (raw) gl.texSubImage3D(G, l, 0, 0, data.i % n, m.w, m.h, 1, gl.RGBA, gl.UNSIGNED_BYTE, m.data);
          else gl.compressedTexSubImage3D(G, l, 0, 0, data.i % n, m.w, m.h, 1, data.format, m.data);
        });
        engine._bindTextureDirectly(G, null);
      }
      if (--left) return;
      const wrap = (t: InternalTexture) => { const b = new BaseTexture(scene, t); b.anisotropicFilteringLevel = low ? 2 : 8; return b; };
      if (stacks[0] && stacks[1] && !bad) { this.colour.dispose(); this.bump.dispose(); this.colour = wrap(stacks[0]); this.bump = wrap(stacks[1]); }
      done();
    };
    const etc = !!caps.etc2 && !caps.bptc && !caps.s3tc;
    worker.postMessage({ files, skip: low ? 1 : 0, caps: { astc: !!caps.astc, bptc: !!caps.bptc, s3tc: !!caps.s3tc, etc2: etc, etc1: etc, pvrtc: false } });
  }
}
