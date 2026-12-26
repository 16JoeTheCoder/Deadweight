// A level as drawn. The rules know boxes; here each box becomes what its tag says it stands for, sorted into chunks that share one material.
// Built once from the brushes with its own seeded dice: nothing here can change where anybody may walk or what stops a bullet.
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Constants } from '@babylonjs/core/Engines/constants';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { Brush } from '@shared/collide';
import type { Art, Tagged } from '@shared/gen/kit';
import { bakeAir, type Lamp } from './scenery-air';
import { blind, cliff, drawBrush, drawOpening, dress, indoors, jagged, razor, talus, skinFor, skinOf, washing, Where } from './scenery-houses';
import { drift, horizon, landmark, Map2, rows, scrub, sign, soil, tale, TALE_COUNT } from './scenery-land';
import { air, Kind, L } from './scenery-material';
import { Dice, seedOf, Shape, type P3 } from './scenery-shape';
import { COLD, DARK, drawThing, THINGS, WARM, type Place, type Spark } from './scenery-things';

/** Metres along the side of a chunk. */
const CHUNK = 52;
export interface Piece { mesh: Mesh; x: number; z: number; r: number; small: boolean; caster: boolean }
export interface Built { pieces: Piece[]; far: Mesh[]; dispose(): void; ms: number }
const SPARK = { halo: 1, fire: 2, smoke: 3, mote: 4, gust: 5, plume: 6 } as const;

function sparkMesh(scene: Scene, list: Spark[], m: StandardMaterial): Mesh {
  // Motes near the eye and veils of sand further off wrap round the camera, wherever it is.
  const extra: { x: number; y: number; z: number; size: number; k: number; c: readonly number[]; a: number }[] = [], d = new Dice(11);
  for (let i = 0; i < 130; i++) extra.push({ x: d.f() * 26, y: d.f() * 9, z: d.f() * 26, size: d.in(0.004, 0.011), k: SPARK.mote, c: [1, 1, 1], a: 1 });
  for (let i = 0; i < 16; i++) extra.push({ x: d.f() * 70, y: d.in(0.4, 1.4), z: d.f() * 70, size: d.in(2.4, 5), k: SPARK.gust, c: [1, 1, 1], a: 1 });
  const all = [...list.map((s) => ({ ...s, k: SPARK[s.kind], a: s.a ?? 1 })).sort((a, b) => Number(a.k !== SPARK.plume) - Number(b.k !== SPARK.plume)), ...extra], n = all.length * 4;
  const P = new Float32Array(n * 3), T = new Float32Array(n * 2), C = new Uint8Array(n * 4), S = new Uint8Array(n * 4), I = new Uint32Array(all.length * 6);
  all.forEach((s, i) => {
    const a = d.f() * 255, b = d.f() * 255;
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([u, v], j) => { const o = i * 4 + j; P.set([s.x, s.y, s.z], o * 3); T.set([u, v], o * 2); C.set([s.c[0] * 255, s.c[1] * 255, s.c[2] * 255, s.a * 255], o * 4); S.set([s.k, Math.min(255, Math.max(1, Math.sqrt(s.size / 36) * 255)), a, b], o * 4); });
    I.set([0, 1, 2, 0, 2, 3].map((j) => i * 4 + j), i * 6);
  });
  const mesh = new Mesh('sparks', scene), e = scene.getEngine(), f = (data: Float32Array, kind: string, k: number) => mesh.setVerticesBuffer(new VertexBuffer(e, data, kind, { updatable: false, size: k, stride: k })), u = (data: Uint8Array, kind: string) => mesh.setVerticesBuffer(new VertexBuffer(e, data, kind, { updatable: false, size: 4, stride: 4, type: VertexBuffer.UNSIGNED_BYTE, normalized: true, useBytes: true }));
  f(P, VertexBuffer.PositionKind, 3); f(T, 'tuv', 2); u(C, VertexBuffer.ColorKind); u(S, 'surf'); mesh.setIndices(I, n);
  mesh.material = m; mesh.isPickable = false; mesh.hasVertexAlpha = false; mesh.alwaysSelectAsActiveMesh = true; mesh.freezeWorldMatrix();
  return mesh;
}

export function build(scene: Scene, input: readonly Brush[], mats: { world: StandardMaterial; spark: StandardMaterial }, level: (splat: DynamicTexture | null, light: ReturnType<typeof bakeAir>) => void): Built {
  const t0 = performance.now(), brushes = input as readonly Tagged[], ground = brushes.filter((b) => b.hx > 60 && b.hz > 60 || (b.hx > 100 && b.y < -1)), first = ground.find((b) => b.max[1] > -0.5), act: 1 | 2 = first?.mat === 'rubble' ? 2 : 1, made = brushes.some((b) => b.art);
  // The box everything within reach lies in.
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
  for (const b of brushes) if (!ground.includes(b) && b.art?.kind !== 'far') { x0 = Math.min(x0, b.min[0]); z0 = Math.min(z0, b.min[2]); x1 = Math.max(x1, b.max[0]); z1 = Math.max(z1, b.max[2]); }
  x0 -= 2; z0 -= 2; x1 += 2; z1 += 2;
  const w = new Where(brushes), lamps: Lamp[] = [], sparks: Spark[] = [], poles: P3[] = [], hooks: P3[] = [], map = new Map2({ x0, z0, x1, z1 }), d = new Dice(seedOf(x0 + x1, z0 + z1, brushes.length));
  const chunks = new Map<string, Place>(), stain: Place['stain'] = (x, z, r, k) => map.stain(x, z, r, k);
  const at = (x: number, z: number): Place => { const key = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`; let c = chunks.get(key); if (!c) chunks.set(key, c = { act, main: new Shape(), small: new Shape(), lamps, sparks, poles, stain }); return c; };
  const things = new Map<Art, Tagged[]>(), arts = new Set<Art>(), roads: Art[] = [], fars: Tagged[] = [];
  for (const b of brushes) {
    const a = b.art; for (let u: Art | null | undefined = a; u; u = u.up) arts.add(u);
    const p = at(b.x, b.z), s = p.main;
    if (ground.includes(b)) {
      // One wide quad for the top; the sides of a cut are earth.
      if (b.max[1] > -0.5) { const cut = b.hz < 149 || b.hx < 149; soil(s, act); s.ou = s.ov = 0; const v = (x: number, z: number) => s.v(x, b.max[1], z, 0, 1, 0, x, z); s.quadI(v(b.min[0], b.max[2]), v(b.max[0], b.max[2]), v(b.max[0], b.min[2]), v(b.min[0], b.min[2])); if (cut && made) for (const z of [b.min[2], b.max[2]]) if (Math.abs(z) < 140) { const e = z === b.max[2] ? 1 : -1; for (let x = x0; x < x1; x += 13) cliff(at(x + 6.5, z).main, { ...b, art: { kind: 'rock' } as Art, x: x + 6.5, y: b.y - 0.1, z: z - e * 1.02, hx: 6.5, hy: b.hy - 0.08, hz: 1, min: [x, b.min[1], z - 1], max: [x + 13, -0.1, z + 1], tint: -0.1 }, act, 0.9); } }
      else { soil(s, act); s.ou = s.ov = 0; const v = (x: number, z: number) => s.v(x, b.max[1], z, 0, 1, 0, x, z); s.quadI(v(b.min[0], b.max[2]), v(b.max[0], b.max[2]), v(b.max[0], b.min[2]), v(b.min[0], b.min[2])); }
      continue;
    }
    const kind = a?.kind ?? '';
    if (THINGS[kind] || kind === 'hulk') { const l = things.get(a!); if (l) l.push(b); else things.set(a!, [b]); continue; }
    if (kind === 'road' && b.min[1] > -0.1 && b.max[1] < 0.3) continue;
    if (kind === 'far') { fars.push(b); continue; }
    const rocky = b.mat === (act === 1 ? 'mud' : 'rubble'), thick = Math.min(b.hx, b.hz) > 0.45;
    if ((kind === 'rock' || kind === 'edge' || (made && !a && b.y < 0)) && rocky && thick) { cliff(s, b, act, kind === 'edge' ? 1.05 : 0.8); if (b.min[1] > 2 && b.axes[4] > 0.99) talus(p.small, b, act, d); continue; }
    if (kind === 'bank' && b.mat !== 'concrete') { cliff(s, b, act, 0.7); continue; }
    if (kind === 'edge' && b.mat === 'dark') { razor(p.small, b); continue; }
    if (kind === 'garden' && b.max[1] < 0.1) continue;
    drawBrush(s, b, skinFor(b, act), w);
    if (kind === 'ruin' && b.solid && b.hy > 0.4 && Math.min(b.hx, b.hz) < 0.3 && b.axes[4] > 0.99) jagged(p, b, skinOf(a!, act), d);
    if (made && b.solid && Math.abs(b.min[1]) < 0.03 && b.hy > 0.45 && b.axes[4] > 0.99 && Math.max(b.hx, b.hz) > 1.2) drift(p.small, b, act, w);
  }
  for (const [a, l] of things) {
    const p = at(a.x, a.z);
    if (a.kind !== 'hulk') { drawThing(p, a, l); if (a.kind === 'car' && a.n && Math.abs(a.y) < 0.1) { const yaw = (a.q * Math.PI) / 2 + (a.flip ? Math.PI : 0), fx = Math.sin(yaw), fz = Math.cos(yaw), b = d.in(-0.09, 0.09); map.tyres(Array.from({ length: 9 }, (_v, i) => { const t = 1.4 - i * 1.7, o = b * t * t * 0.5; return [a.x + fx * t + fz * o, a.z + fz * t - fx * o] as const; }), 0.75); } continue; }
    for (const s of [p.main, p.small]) s.push(a.x, a.y, a.z, (a.q * Math.PI) / 2, 0, 0, a.flip);
    blind(p, a.w, a.h, a.d, skinOf(a, act), new Dice(seedOf(a.x, a.z, 2)), act, a.n > 0);
    for (const s of [p.main, p.small]) s.pop();
  }
  const base = new Shape();
  for (const b of fars) { if (b.mat === 'dark') continue; if (b.mat !== 'concrete' || act === 1) cliff(base, b, act, 1.8); else { const q: Place = { act, main: base, small: base, lamps: [], sparks: [], poles: [], stain }; base.push(b.x, b.min[1], b.z); blind(q, b.hx * 2, b.hy * 2, b.hz * 2, skinOf({ kind: 'hulk', x: b.x, z: b.z } as Art, act), new Dice(seedOf(b.x, b.z)), act, false, true); base.pop(); } }

  // ---- what each building carries
  const doors: P3[] = [], rooms = new Set<string>();
  for (const a of arts) {
    const p = at(a.x, a.z), k = skinOf(a, act), dd = new Dice(seedOf(a.x, a.z, 12)), s = p.main, there = (x: number, y: number, z: number): P3 => { s.push(a.x, a.y, a.z, (a.q * Math.PI) / 2, 0, 0, a.flip); const g = s.world(x, y, z); s.pop(); return g; };
    const bulb = (x: number, y: number, z: number, r: number, power: number, cool = false) => { const g = there(x, y, z); p.small.paint(cool ? COLD : WARM, L.concrete, { kind: Kind.glow }).box(g[0], g[1] - 0.04, g[2], a.q & 1 ? 0.14 : 0.9, 0.06, a.q & 1 ? 0.9 : 0.14); p.small.paint(DARK, L.concrete).box(g[0], g[1] + 0.02, g[2], a.q & 1 ? 0.2 : 1, 0.05, a.q & 1 ? 1 : 0.2); lamps.push({ x: g[0], y: g[1] - 0.5, z: g[2], r, power, cool }); sparks.push({ x: g[0], y: g[1] - 0.1, z: g[2], size: 1, kind: 'halo', c: cool ? COLD : WARM }); };
    if (a.kind === 'road') { roads.push(a); if (Math.abs(a.y) < 0.2) map.road(a); }
    let lit = dd.chance(0.7);
    for (const o of a.holes) { if (o.door) doors.push([o.x, o.y, o.z]); if (o.w <= 2.1 && o.h > 0.9) { drawOpening(p, o, k, dd, w, act, lit && o.door); if (o.door) lit = false; } if (a.kind === 'house' && o.door) indoors(p, o, w, dd, rooms); }
    if (a.kind === 'house') dress(p, a, w, act, hooks);
    else if (a.kind === 'garden') rows(p.small, a, act);
    else if (a.kind === 'canopy') for (const x of a.w > 8 ? [-0.25, 0.25] : [0]) bulb(x * a.w, a.h - 0.08, 0, 9, 1);
    else if (a.kind === 'hall' || a.kind === 'factory') for (const e of [-0.28, 0.28]) bulb(a.w > a.d ? e * a.w : 0, Math.min(a.h - 0.9, 5.6), a.w > a.d ? 0 : e * a.d, 12, 1.1);
    else if (a.kind === 'bunker') for (const [x, z] of [[-7, 1.5], [5, 1.5], [-6, -5.6], [5, -5.6]]) bulb(x, 3.95, z, 9, 1.1, true);
    else if (a.kind === 'mouth') { for (const e of [-1, 1]) { const g = there(e * 4.3, 5.2, -1.15); lamps.push({ x: g[0], y: g[1] - 0.8, z: g[2], r: 9, power: 1 }); sparks.push({ x: g[0], y: g[1], z: g[2], size: 1.6, kind: 'halo', c: WARM }); p.small.paint(WARM, L.concrete, { kind: Kind.glow }).cyl(g[0], g[1], g[2], 0.12, 0.16, 8); } }
    else if (a.kind === 'tower') { const g = there(0, a.h + 2.3, 0); lamps.push({ x: g[0], y: g[1], z: g[2], r: 6, power: 0.9 }); sparks.push({ x: g[0], y: g[1], z: g[2], size: 1.4, kind: 'halo', c: WARM }); p.small.paint(WARM, L.concrete, { kind: Kind.glow }).cyl(g[0], g[1], g[2], 0.07, 0.12, 8); }
    else if (a.kind === 'booth') bulb(0, 2.75, 0, 5, 0.9, true);
  }
  // ---- floodlights high on strong points
  let flood = 0;
  if (made) for (const b of brushes) {
    if (b.art || !b.solid || b.axes[4] < 0.99 || b.min[1] > 0.4 || b.hy < 3 || Math.min(b.hx, b.hz) < 1 || Math.max(b.hx, b.hz) > 7 || flood >= 8) continue;
    for (const [nx, nz] of [[0, -1], [0, 1], [1, 0], [-1, 0]]) {
      const x = b.x + nx * (b.hx + 0.22), z = b.z + nz * (b.hz + 0.22), y = Math.min(b.max[1] - 1.4, 7); if (w.at(x + nx * 0.4, y, z + nz * 0.4) || w.at(x + nx * 2, 1.2, z + nz * 2, (q) => q.solid)) continue;
      const p = at(x, z); p.small.paint(DARK, L.concrete, { kind: Kind.gloss }).push(x, y, z, Math.atan2(nx, nz), 0.5).box(0, -0.14, 0, 0.5, 0.28, 0.16).paint(WARM, L.concrete, { kind: Kind.glow }).box(0, -0.11, 0.075, 0.42, 0.22, 0.02).pop(); lamps.push({ x: x + nx * 1.2, y: y - 2.2, z: z + nz * 2, r: 17, power: 2.2 }); sparks.push({ x: x + nx * 0.15, y, z: z + nz * 0.15, size: 2, kind: 'halo', c: WARM }); flood++; break;
    }
  }
  // ---- roads
  const onRoad = (x: number, z: number, m = 0) => roads.some((a) => Math.abs(a.y) < 0.2 && Math.abs(x - a.x) < (a.q & 1 ? a.d : a.w) / 2 + m && Math.abs(z - a.z) < (a.q & 1 ? a.w : a.d) / 2 + m);
  for (const a of roads) {
    if (Math.abs(a.y) > 0.2) continue;
    const turned = !!(a.q & 1), put = (u: number, v: number): [number, number] => (turned ? [a.x + v, a.z + u] : [a.x + u, a.z + v]);
    for (const e of [-1, 1]) if (d.chance(0.8)) { const o = e * a.w * 0.22 + d.in(-0.4, 0.4), ph = d.f() * 6; map.tyres(Array.from({ length: 12 }, (_v, i) => put(o + Math.sin(i * 0.6 + ph) * 0.35, -a.d / 2 + (i / 11) * a.d)), act === 1 ? 0.55 : 0.2); }
    if (act === 2) {
      for (let v = -a.d / 2 + 1.5; v < a.d / 2 - 2; v += 4) { const [x, z] = put(0, v + 1); if (w.at(x, 0.2, z)) continue; at(x, z).small.paint([0.62, 0.6, 0.54], L.paint, { under: L.asphalt, blend: 0.5 }).box(x, 0, z, turned ? 2 : 0.13, 0.014, turned ? 0.13 : 2, 8); }
      for (const e of [-1, 1]) for (let v = -a.d / 2 + 0.5; v < a.d / 2; v += 1) { const [x, z] = put(e * (a.w / 2 + 0.08), v); if (d.chance(0.06) || onRoad(x, z, -0.05) || w.at(x, 0.1, z, (b) => b.solid)) continue; at(x, z).small.paint([0.6 * d.in(0.85, 1.05), 0.57 * d.in(0.88, 1.02), 0.51], L.concrete, { under: L.stained, blend: 0.4 }).box(x, 0, z, turned ? 0.98 : 0.16, 0.1, turned ? 0.16 : 0.98, 8); }
    }
    for (let i = 0; i < 2; i++) { const [x, z] = put(d.in(-0.35, 0.35) * a.w, d.in(-0.5, 0.5) * a.d); map.stain(x, z, d.in(0.5, 1.7), d.in(0.4, 0.8)); }
    if (d.chance(0.3)) { const e = d.chance(0.5) ? -1 : 1, [x, z] = put(e * (a.w / 2 + 0.9), d.in(-0.4, 0.4) * a.d); if (w.free(x, 0, z, 0.8, 2.6)) sign(at(x, z).main, x, z, turned ? (e > 0 ? Math.PI / 2 : -Math.PI / 2) : e > 0 ? Math.PI : 0, d); }
  }
  // ---- wires and washing
  const wire = (a: P3, b: P3, sag: number) => at((a[0] + b[0]) / 2, (a[2] + b[2]) / 2).small.paint(DARK, L.concrete).cable(a, b, sag, 0.014, 10), gap = (a: P3, b: P3) => Math.hypot(a[0] - b[0], a[2] - b[2]);
  for (let i = 0; i < poles.length; i += 2) {
    const mates = Array.from({ length: poles.length / 2 }, (_v, j) => j * 2).filter((j) => j > i && gap(poles[i], poles[j]) < 48 && gap(poles[i], poles[j]) > 4).sort((p, q) => gap(poles[i], poles[p]) - gap(poles[i], poles[q])).slice(0, 2);
    for (const j of mates) for (const e of [0, 1]) wire(poles[i + e], poles[j + e], gap(poles[i], poles[j]) * 0.03);
    hooks.filter((h) => gap(h, poles[i]) < 26).sort((p, q) => gap(p, poles[i]) - gap(q, poles[i])).slice(0, 2).forEach((h, n) => wire(poles[i + n], h, gap(h, poles[i]) * 0.04));
  }
  let lines = 0; const clear = (a: P3, b: P3) => { for (let i = 1; i < 12; i++) { const t = i / 12; for (const y of [0.1, -0.7, -1.5]) if (w.at(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + y, a[2] + (b[2] - a[2]) * t)) return false; } return true; };
  for (let i = 0; i < hooks.length; i++) for (let j = i + 1; j < hooks.length; j++) {
    const a = hooks[i], b = hooks[j], g = gap(a, b); if (g < 5 || g > 17 || Math.abs(a[1] - b[1]) > 1 || lines > 12 || !clear(a, b)) continue;
    lines++; if (d.chance(0.55)) washing(at((a[0] + b[0]) / 2, (a[2] + b[2]) / 2).small, a, b, d); else { wire(a, b, 0.5); wire([a[0], a[1] - 0.2, a[2]], [b[0], b[1] + 0.1, b[2]], 0.7); }
  }
  // ---- small stories at the foot of walls
  if (made) {
    const spots: [number, number, number, number][] = [], walls = brushes.filter((b) => b.solid && b.axes[4] > 0.999 && Math.abs(b.min[1]) < 0.1 && b.hy > 0.5 && Math.min(b.hx, b.hz) < 0.4 && Math.max(b.hx, b.hz) > 1.1 && /^(house|ruin|garden|arcade|factory|hall)$/.test(b.art?.kind ?? ''));
    for (let i = walls.length - 1; i > 0; i--) { const j = d.int(0, i); [walls[i], walls[j]] = [walls[j], walls[i]]; }
    for (const b of walls) {
      if (spots.length >= 26) break;
      for (const e of [-1, 1]) {
        const alongX = b.hx > b.hz, nx = alongX ? 0 : e, nz = alongX ? e : 0, x = b.x + nx * b.hx, z = b.z + nz * b.hz, mx = x + nx * 0.8, mz = z + nz * 0.8;
        if (onRoad(mx, mz, 0.4) || !w.free(mx, 0.12, mz, 0.62, 1.4) || spots.some((q) => Math.hypot(q[0] - x, q[1] - z) < 9) || doors.some((q) => Math.hypot(q[0] - x, q[2] - z) < 1.9)) continue;
        const under = w.at(mx, 0.06, mz); spots.push([x, z, Math.atan2(nx, nz), under ? under.max[1] : 0]); break;
      }
    }
    let i = d.int(0, TALE_COUNT - 1); for (const [x, z, yaw, y] of spots) tale(at(x, z), x, y, z, yaw, i++);
    const plants = (x: number, z: number) => !onRoad(x, z, 0.1);
    for (let x = Math.floor(x0 / 13) * 13; x < x1; x += 13) for (let z = Math.floor(z0 / 13) * 13; z < z1; z += 13) scrub(at(x + 6.5, z + 6.5).small, x, z, 13, act, w, plants);
    // One tall thing behind the edge, on the side with the longer view.
    const side = d.chance(0.5) ? -1 : 1, lx = side > 0 ? Math.min(140, x1 + 14) : Math.max(-140, x0 - 14), lz = d.in(-0.3, 0.3) * (z1 - z0); landmark({ act, main: base, small: base, lamps: [], sparks, poles: [], stain }, lx, lz, d.int(0, 4), d);
  }
  horizon(base, sparks, act, act === 1 && arts.size && [...arts].some((a) => a.kind === 'rock') ? 'wadi' : '', 0, 0, seedOf(x0, z1, 77));

  // ---- hand it all to the graphics card
  const pieces: Piece[] = [], far: Mesh[] = [];
  for (const c of chunks.values()) for (const [s, small] of [[c.main, false], [c.small, true]] as const) {
    const mesh = s.mesh(small ? 'details' : 'level', scene); if (!mesh) continue;
    mesh.material = mats.world; mesh.receiveShadows = true; mesh.applyFog = false;
    const b = mesh.getBoundingInfo().boundingSphere, wide = b.radiusWorld > 120;
    if (wide) mesh.alwaysSelectAsActiveMesh = true;
    pieces.push({ mesh, x: b.centerWorld.x, z: b.centerWorld.z, r: wide ? 1e6 : b.radiusWorld, small, caster: false });
  }
  const back = base.mesh('horizon', scene)!; back.material = mats.world; back.alwaysSelectAsActiveMesh = true; back.applyFog = false; far.push(back, sparkMesh(scene, sparks, mats.spark));
  const splat = new DynamicTexture('roads', map.canvas, scene, true, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE, Constants.TEXTUREFORMAT_RGBA, false); splat.update(false); splat.wrapU = splat.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE; splat.anisotropicFilteringLevel = 4;
  air.map = [x0, z0, map.k / map.canvas.width];
  const light = bakeAir(scene, brushes, lamps, x0, z0, x1, z1);
  level(splat, light);
  return { pieces, far, ms: performance.now() - t0, dispose: () => { for (const p of pieces) p.mesh.dispose(); for (const m of far) m.dispose(); splat.dispose(); light.dispose(); } };
}
