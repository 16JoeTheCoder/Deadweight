// Models fetched on the way. Nothing here is asked for before a place that needs it comes near; a file once fetched stays in the browser's own store.
// Its corners become one mesh of the shared scenery material a little at a time, never more than the given share of a frame.
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { ArtName } from '@shared/gen/stream-art';
import { Kind, L } from './scenery-material';
import { Shape } from './scenery-shape';
import type { Stage } from './stage';
import { STREAM } from './stream-list';
import { MATS } from './stream-mats';

const STORE = 'deadweight-stream-v1', AT_ONCE = 2, TRIES = 3, AGAIN_MS = 15000;
const PAINT = Object.values(MATS).map((m) => ({ c: m.c, on: L[m.on as keyof typeof L], o: { kind: m.kind ? Kind[m.kind as keyof typeof Kind] : Kind.wall, under: m.under ? L[m.under as keyof typeof L] : undefined, blend: m.blend } }));
const base = `${import.meta.env.BASE_URL}assets/stream/`;

let store: Promise<Cache | null> | null = null;
/** Files of an older build go; what is still in the list stays. */
const open = (): Promise<Cache | null> => store ??= (async () => {
  if (typeof caches === 'undefined') return null;
  try {
    const c = await caches.open(STORE), live = new Set(Object.values(STREAM).map((f) => new URL(base + f.file, location.href).href));
    for (const r of await c.keys()) if (!live.has(r.url) && !r.url.includes('/assets/stream/truck/')) await c.delete(r);
    return c;
  } catch { return null; }
})();
async function load(file: string): Promise<ArrayBuffer> {
  const c = await open(), url = base + file, had = await c?.match(url).catch(() => undefined);
  if (had) return had.arrayBuffer();
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${file}: ${r.status}`);
  const buf = await r.arrayBuffer();
  // A host that answers everything with its start page is not a model.
  if (buf.byteLength < 20 || new DataView(buf).getUint32(0, true) !== 0x46546c67) throw new Error(`${file}: not a model`);
  void c?.put(url, new Response(buf.slice(0), { headers: { 'content-type': 'model/gltf-binary' } })).catch(() => undefined);
  return buf;
}

export interface Part { name: string; mesh: Mesh; to: Float32Array; n: number }
export interface Model { name: ArtName; state: 'wait' | 'fetch' | 'build' | 'ready' | 'lost'; parts: Part[]; tries: number; after: number; job: Generator<void, void> | null; keep: boolean }

export class StreamArt {
  readonly models = new Map<ArtName, Model>();
  /** Goes up whenever a model becomes ready or leaves. */
  version = 0;
  /** Bytes fetched or read back so far, and the longest a frame was kept (ms). */
  bytes = 0; worstMs = 0;
  private readonly stage: Stage;
  private busy = 0; private gone = false;
  constructor(stage: Stage) { this.stage = stage; }
  ready(name: ArtName): boolean { return this.models.get(name)?.state === 'ready'; }
  want(name: ArtName): void { if (!this.models.has(name)) this.models.set(name, { name, state: 'wait', parts: [], tries: 0, after: 0, job: null, keep: false }); }
  drop(name: ArtName): void {
    const m = this.models.get(name); if (!m) return;
    this.models.delete(name); for (const p of m.parts) p.mesh.dispose(); this.version++;
  }
  /** Once a frame: starts what is due and builds for at most `ms`. */
  pump(ms: number): void {
    const t0 = performance.now();
    for (const m of this.models.values()) {
      if (m.state === 'wait' && this.busy < AT_ONCE && t0 >= m.after) {
        m.state = 'fetch'; this.busy++;
        load(STREAM[m.name].file).then((buf) => { this.bytes += buf.byteLength; m.job = this.build(m, buf); m.state = 'build'; }, (e: Error) => {
          m.state = ++m.tries < TRIES ? 'wait' : 'lost'; m.after = performance.now() + AGAIN_MS;
          if (m.state === 'lost') console.info(`streamed model given up: ${e.message}`);
        }).finally(() => { this.busy--; });
      }
      while (m.state === 'build' && m.job && performance.now() - t0 < ms) if (m.job.next().done) { m.job = null; if (this.gone || this.models.get(m.name) !== m) for (const p of m.parts) p.mesh.dispose(); else { m.state = 'ready'; this.version++; } }
      if (performance.now() - t0 >= ms) break;
    }
    this.worstMs = Math.max(this.worstMs, performance.now() - t0);
  }
  private *build(m: Model, buf: ArrayBuffer): Generator<void, void> {
    const dv = new DataView(buf), len = dv.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, len))), bin = 28 + len;
    const at = (i: number): [number, number, number] => { const a = json.accessors[i], v = json.bufferViews[a.bufferView]; return [bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), v.byteStride ?? 0, a.count]; };
    for (const node of json.nodes) {
      const p = json.meshes[node.mesh].primitives[0], [P, ps] = at(p.attributes.POSITION), [N, ns] = at(p.attributes.NORMAL), [C, cs] = at(p.attributes.COLOR_0), [I, , ni] = at(p.indices), wide = json.accessors[p.indices].componentType === 5125;
      const s = new Shape(), count = json.accessors[p.attributes.POSITION].count, had = new Int32Array(count * 3).fill(-1), c = [0, 0, 0];
      let paint = -1;
      for (let k = 0; k < ni; k += 3) {
        if (k % 450 === 0) yield;
        for (let e = 0; e < 3; e++) c[e] = wide ? dv.getUint32(I + (k + e) * 4, true) : dv.getUint16(I + (k + e) * 2, true);
        // The pattern lies on each face from the side it faces most.
        let gx = 0, gy = 0, gz = 0; for (const i of c) { const o = N + i * (ns || 12); gx += dv.getFloat32(o, true); gy += dv.getFloat32(o + 4, true); gz += dv.getFloat32(o + 8, true); }
        gx = Math.abs(gx); gy = Math.abs(gy); gz = Math.abs(gz);
        const side = gy >= gx && gy >= gz ? 1 : gx >= gz ? 0 : 2;
        for (let e = 0; e < 3; e++) {
          const i = c[e], key = i * 3 + side;
          if (had[key] < 0) {
            const o = P + i * (ps || 12), q = N + i * (ns || 12), mat = dv.getUint8(C + i * (cs || 4) + 3), x = -dv.getFloat32(o, true), y = dv.getFloat32(o + 4, true), z = dv.getFloat32(o + 8, true);
            if (mat !== paint) { paint = mat; const w = PAINT[mat] ?? PAINT[0]; s.paint(w.c, w.on, w.o); }
            had[key] = s.v(x, y, z, -dv.getFloat32(q, true), dv.getFloat32(q + 4, true), dv.getFloat32(q + 8, true), side === 0 ? z : x, side === 1 ? z : -y);
          }
          c[e] = had[key];
        }
        s.tri(c[0], c[2], c[1]);
      }
      yield;
      const mesh = s.mesh(`stream:${m.name}:${node.name}`, this.stage.scene)!;
      mesh.unfreezeWorldMatrix(); mesh.position.setAll(0); mesh.material = this.stage.world; mesh.receiveShadows = true; mesh.applyFog = false; mesh.isPickable = false; mesh.doNotSyncBoundingInfo = false; mesh.freezeWorldMatrix(); mesh.setEnabled(false);
      m.parts.push({ name: node.name, mesh, to: new Float32Array(16 * 8), n: 0 });
      yield;
    }
  }
  /** Begin a new list of places; `put` them; `show` it. */
  clear(): void { for (const m of this.models.values()) for (const p of m.parts) p.n = 0; }
  put(name: ArtName, x: number, y: number, z: number, turns: number): void {
    const m = this.models.get(name); if (!m) return;
    Matrix.RotationYToRef((turns * Math.PI) / 2, mat); mat.setTranslationFromFloats(x, y, z);
    for (const p of m.parts) {
      if (p.n * 16 >= p.to.length) { const b = new Float32Array(p.to.length * 2); b.set(p.to); p.to = b; p.mesh.thinInstanceCount = 0; }
      mat.copyToArray(p.to, p.n++ * 16);
    }
  }
  show(): void {
    for (const m of this.models.values()) for (const p of m.parts) {
      p.mesh.setEnabled(p.n > 0);
      if (!p.n) continue;
      p.mesh.thinInstanceSetBuffer('matrix', p.to, 16, false); p.mesh.thinInstanceCount = p.n; p.mesh.thinInstanceRefreshBoundingInfo(true);
    }
  }
  /** Turns a part about its own z, at `at` on the model: a rotor. */
  spin(name: ArtName, part: string, angle: number, at: readonly [number, number, number]): void {
    const m = this.models.get(name), p = m?.parts.find((q) => q.name === part), b = m?.parts.find((q) => q.name === 'body');
    if (!p?.n || !b) return;
    Matrix.RotationZToRef(angle, own); own.setTranslationFromFloats(at[0], at[1], at[2]);
    for (let i = 0; i < p.n; i++) { Matrix.FromArrayToRef(b.to, i * 16, mat); own.multiplyToRef(mat, both); both.copyToArray(p.to, i * 16); }
    p.mesh.thinInstanceBufferUpdated('matrix');
  }
  part(name: ArtName, part: string): Part | undefined { return this.models.get(name)?.parts.find((q) => q.name === part); }
  dispose(): void { this.gone = true; for (const n of [...this.models.keys()]) this.drop(n); }
}
const mat = new Matrix(), own = new Matrix(), both = new Matrix();
