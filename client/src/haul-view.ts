// What the screen adds to the Long Haul: the colour of each region's air, the weather round an encounter, its fires,
// beams and blades, the short words, and The Giant. It reads the same plan the server built the road from, so
// nothing is sent for any of it. Never a light added: only the sun's and the sky's strength change.
import { Constants } from '@babylonjs/core/Engines/constants';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import type { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { Ev, Note, type GameEvent } from '@shared/contracts';
import { CHUNK } from '@shared/frame';
import { spotOf, type Air, type Planned } from '@shared/gen/encounters';
import { MARKS } from '@shared/gen/haul-props';
import type { Highway } from '@shared/gen/highway';
import { regionMix } from '@shared/gen/regions';
import type { Land } from '@shared/land';
import type { ClientSession } from '@shared/net';
import { RoadPhase } from '@shared/road-types';
import { HaulGiant } from './haul-giant';
import { air, breathe } from './scenery-material';
import type { Stage } from './stage';

type RGB = [number, number, number];
/** How the air is inside each kind of weather: haze and sky colour, how thick, what is left of sun and sky light. */
const SKIES: Record<Air, { haze: RGB; zenith: RGB; thick: number; sun: number; sky: number; glow: number; clouds: number; dim: number }> = {
  sand: { haze: [0.74, 0.5, 0.29], zenith: [0.55, 0.38, 0.24], thick: 0.017, sun: 0.45, sky: 0.95, glow: 0.3, clouds: 0, dim: 1 },
  fog: { haze: [0.72, 0.74, 0.75], zenith: [0.62, 0.66, 0.7], thick: 0.022, sun: 0.4, sky: 1, glow: 0.2, clouds: 0, dim: 0.97 },
  acid: { haze: [0.47, 0.57, 0.27], zenith: [0.22, 0.3, 0.13], thick: 0.008, sun: 0.35, sky: 0.8, glow: 0.2, clouds: 1, dim: 0.95 },
  heat: { haze: [0.98, 0.86, 0.62], zenith: [0.56, 0.62, 0.74], thick: 0.0042, sun: 1.25, sky: 1.1, glow: 1.8, clouds: 0, dim: 1.16 },
  dark: { haze: [0.055, 0.07, 0.11], zenith: [0.01, 0.015, 0.03], thick: 0.0065, sun: 0.22, sky: 0.5, glow: 0.05, clouds: 1, dim: 0.95 },
  fire: { haze: [0.58, 0.27, 0.13], zenith: [0.17, 0.1, 0.09], thick: 0.006, sun: 0.5, sky: 0.7, glow: 0.7, clouds: 0.8, dim: 0.98 },
  storm: { haze: [0.27, 0.3, 0.37], zenith: [0.08, 0.1, 0.16], thick: 0.0042, sun: 0.35, sky: 0.65, glow: 0.1, clouds: 1, dim: 0.95 },
  nest: { haze: [0.58, 0.24, 0.22], zenith: [0.26, 0.12, 0.14], thick: 0.0085, sun: 0.6, sky: 0.85, glow: 0.3, clouds: 0.6, dim: 0.98 },
};

/** Many copies of one small shape, filled anew every frame. */
class Swarm {
  readonly mesh: Mesh;
  readonly matrix: Float32Array;
  readonly color: Float32Array;
  private n = 0;
  private readonly cap: number;
  constructor(mesh: Mesh, cap: number) {
    this.mesh = mesh; this.cap = cap;
    this.matrix = new Float32Array(cap * 16); this.color = new Float32Array(cap * 4);
    mesh.isPickable = false; mesh.alwaysSelectAsActiveMesh = true; mesh.doNotSyncBoundingInfo = true;
    mesh.thinInstanceSetBuffer('matrix', this.matrix, 16, false);
    mesh.thinInstanceSetBuffer('color', this.color, 4, false);
    // Never none: a material first made for a mesh without instances leaves their colours out for good.
    mesh.thinInstanceCount = 1; mesh.setEnabled(false);
  }
  /** Another one: three axes, a place, a colour. */
  add(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, x: number, y: number, z: number, r: number, g: number, b: number, a: number): void {
    if (this.n >= this.cap) return;
    const m = this.matrix, o = this.n * 16, c = this.color, q = this.n * 4;
    m[o] = ax; m[o + 1] = ay; m[o + 2] = az; m[o + 3] = 0; m[o + 4] = bx; m[o + 5] = by; m[o + 6] = bz; m[o + 7] = 0; m[o + 8] = cx; m[o + 9] = cy; m[o + 10] = cz; m[o + 11] = 0; m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    c[q] = r; c[q + 1] = g; c[q + 2] = b; c[q + 3] = a;
    this.n++;
  }
  flush(): void {
    const { mesh, n } = this;
    mesh.setEnabled(n > 0);
    mesh.thinInstanceCount = Math.max(1, n);
    if (n) { mesh.thinInstanceBufferUpdated('matrix'); mesh.thinInstanceBufferUpdated('color'); }
    this.n = 0;
  }
  dispose(): void { this.mesh.material?.dispose(); this.mesh.dispose(); }
}

/** A soft round spot: opaque in the middle, nothing at the rim. */
function disc(stage: Stage, name: string): Mesh {
  const P = [0, 0, 0], C = [1, 1, 1, 1], I: number[] = [], N = 14;
  for (let i = 0; i < N; i++) { const a = (i / N) * Math.PI * 2; P.push(Math.cos(a), Math.sin(a), 0); C.push(1, 1, 1, 0); I.push(0, 1 + i, 1 + ((i + 1) % N)); }
  return shape(stage, name, P, C, I);
}
function shape(stage: Stage, name: string, positions: number[], colors: number[], indices: number[]): Mesh {
  const mesh = new Mesh(name, stage.scene), d = new VertexData(), normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  d.positions = positions; d.colors = colors; d.indices = indices; d.normals = normals;
  d.applyToMesh(mesh);
  return mesh;
}
/** Boxes as one shape: each [x, y, z, width, height, depth, turn about z]. */
function boxes(stage: Stage, name: string, list: number[][], rgb: RGB): Mesh {
  const P: number[] = [], C: number[] = [], I: number[] = [];
  for (const [x, y, z, w, h, d, roll = 0] of list) {
    const c = Math.cos(roll), s = Math.sin(roll);
    const corner = (i: number): void => { const u = (i & 1 ? 0.5 : -0.5) * w, v = (i & 2 ? 0.5 : -0.5) * h, q = (i & 4 ? 0.5 : -0.5) * d; P.push(x + u * c - v * s, y + u * s + v * c, z + q); C.push(...rgb, 1); };
    // Four corners a face, so that each face is lit flat.
    for (const f of [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]) { const at = P.length / 3; for (const i of f) corner(i); I.push(at, at + 1, at + 2, at, at + 2, at + 3); }
  }
  return shape(stage, name, P, C, I);
}

export class HaulView {
  private readonly stage: Stage;
  private readonly road: Highway;
  private readonly land: Land;
  private readonly say: (text: string, seconds?: number) => void;
  /** Called once, when the run is over, with kilometres run and the best so far. */
  onOver: (km: number, best: number) => void = () => {};
  private readonly glow: Swarm;
  private readonly smoke: Swarm;
  private readonly figures: Swarm;
  private readonly rotors: Swarm;
  private readonly giant: HaulGiant;
  private readonly sun: DirectionalLight | null;
  private readonly sky: HemisphericLight | null;
  /** The day as the stage set it, to build on and to give back. */
  private base: ReturnType<HaulView['read']>;
  private readonly haze: RGB = [0, 0, 0]; private readonly zenith: RGB = [0, 0, 0]; private readonly dust: RGB = [0, 0, 0];
  private readonly mix = regionMix(0, 0);
  private readonly taken = new Set<number>();
  private t = 0; private ending = 0; private region = ''; private told = -1; private flash = 0; private over = false; private pumped = 0; private wz = 0;

  constructor(stage: Stage, road: Highway, land: Land, say: (text: string, seconds?: number) => void) {
    this.stage = stage; this.road = road; this.land = land; this.say = say;
    this.sun = stage.scene.getLightByName('sun') as DirectionalLight | null;
    this.sky = stage.scene.getLightByName('sky') as HemisphericLight | null;
    this.base = this.read();
    const flat = (name: string, mode: number): StandardMaterial => {
      const m = new StandardMaterial(name, stage.scene);
      m.disableLighting = true; m.emissiveColor = Color3.White(); m.backFaceCulling = false; m.fogEnabled = false; m.disableDepthWrite = true; m.alpha = 0.999; m.alphaMode = mode;
      return m;
    };
    const soft = (name: string, mode: number, cap: number): Swarm => { const mesh = disc(stage, name); mesh.material = flat(name, mode); mesh.hasVertexAlpha = true; mesh.applyFog = false; return new Swarm(mesh, cap); };
    this.smoke = soft('haul-smoke', Constants.ALPHA_COMBINE, 96);
    this.glow = soft('haul-glow', Constants.ALPHA_ADD, 640);
    const solid = (mesh: Mesh, cap: number): Swarm => { const m = new StandardMaterial(`${mesh.name}-paint`, stage.scene); m.specularColor = new Color3(0.08, 0.08, 0.08); breathe(m, stage.tex); mesh.material = m; return new Swarm(mesh, cap); };
    // Somebody far off: legs, body, one arm up and a head.
    this.figures = solid(boxes(stage, 'haul-march', [[-0.2, 0.45, 0, 0.22, 0.9, 0.25, 0.08], [0.2, 0.45, 0, 0.22, 0.9, 0.25, -0.1], [0, 1.2, 0, 0.6, 0.75, 0.36, 0.05], [0.42, 1.3, 0, 0.16, 0.8, 0.18, 0.9], [-0.4, 1.05, 0, 0.16, 0.8, 0.18, -0.2], [0.08, 1.75, 0, 0.32, 0.32, 0.3, -0.2]], [0.16, 0.13, 0.12]), 64);
    this.rotors = solid(boxes(stage, 'haul-rotor', [0, 1, 2].map((i) => { const a = (i * Math.PI * 2) / 3; return [Math.cos(a) * 7.5, Math.sin(a) * 7.5, 0, 15, 0.9, 0.18, a]; }).concat([[0, 0, 0, 1.6, 1.6, 1]]), [0.86, 0.86, 0.84]), 8);
    this.giant = new HaulGiant(stage);
  }

  private read() {
    const s = this.stage.scene, ip = s.imageProcessingConfiguration;
    return { haze: air.haze, zenith: air.zenith, glow: air.glow, dust: air.dust, density: air.density, clouds: air.clouds, wind: air.wind, fogDensity: s.fogDensity, exposure: ip.exposure, sun: this.sun?.intensity ?? 1, sky: this.sky?.intensity ?? 1 };
  }

  /** Once a frame. */
  update(dt: number, session: ClientSession): void {
    const cam = this.stage.camera.position, ox = this.land.originX * CHUNK, oz = this.land.originZ * CHUNK, wz = cam.z + oz, road = this.road;
    this.wz = wz;
    this.t += dt;
    // Somebody else set the day anew: build on that.
    if (air.haze !== this.base.haze && air.haze !== this.haze) this.base = this.read();

    this.atmosphere(dt, wz);
    this.words(dt, session, wz);
    this.marks(wz, ox, oz);
    this.giant.update(dt, session, ox, oz, (x, z) => road.height(x, z));
  }

  /** The region's colours, then whatever weather the plan has round here, faded in and out by distance. */
  private atmosphere(dt: number, wz: number): void {
    const { base, road } = this, s = this.stage.scene, ip = s.imageProcessingConfiguration, g = regionMix(road.seed, wz, this.mix);
    const plan = road.haul!, e = plan.list[plan.from(wz - 260)], sky = e.def.air ? SKIES[e.def.air] : null;
    const ramp = (v: number): number => { const u = Math.max(0, Math.min(1, v)); return u * u * (3 - 2 * u); };
    const w = sky ? ramp((wz - (e.z - 330)) / 200) * (1 - ramp((wz - (e.z + e.def.len + 110)) / 150)) : 0;
    // A region seen in the dark or a storm is mostly the weather's colour.
    for (let i = 0; i < 3; i++) {
      const fog = g.a.fog[i] + (g.b.fog[i] - g.a.fog[i]) * g.k, up = g.a.sky[i] + (g.b.sky[i] - g.a.sky[i]) * g.k, soil = g.a.soil[i] + (g.b.soil[i] - g.a.soil[i]) * g.k;
      const haze = base.haze[i] + (fog - base.haze[i]) * 0.8, zenith = base.zenith[i] + (up - base.zenith[i]) * 0.7;
      this.haze[i] = sky ? haze + (sky.haze[i] - haze) * w : haze;
      this.zenith[i] = sky ? zenith + (sky.zenith[i] - zenith) * w : zenith;
      this.dust[i] = base.dust[i] + ((sky && w > 0.3 ? sky.haze[i] : soil) - base.dust[i]) * 0.6;
    }
    // Lightning: rare, short, twice.
    this.flash = Math.max(0, this.flash - dt * 5);
    if (e.def.air === 'storm' && w > 0.5 && Math.random() < dt * 0.35) this.flash = 1;
    const flash = this.flash > 0.45 && this.flash < 0.65 ? 0.2 : this.flash;
    const to = (from: number, v: number): number => from + (v - from) * w;
    air.haze = this.haze; air.zenith = this.zenith; air.dust = this.dust;
    air.density = sky ? to(base.density, sky.thick) : base.density;
    air.clouds = sky ? to(base.clouds, sky.clouds) : base.clouds;
    air.wind = e.def.air === 'sand' || e.def.air === 'storm' ? to(base.wind, 3) : base.wind;
    for (let i = 0; i < 3; i++) { this.haze[i] += flash * 0.5; this.zenith[i] += flash * 0.55; }
    s.fogColor.set(this.haze[0], this.haze[1], this.haze[2]); s.clearColor.set(this.haze[0], this.haze[1], this.haze[2], 1);
    s.fogDensity = air.density * 0.95;
    ip.exposure = (sky ? to(base.exposure, base.exposure * sky.dim) : base.exposure) + flash * 0.5 + (e.def.air === 'heat' ? w * 0.02 * Math.sin(this.t * 7) : 0);
    if (this.sun) this.sun.intensity = sky ? to(base.sun, base.sun * sky.sun) : base.sun;
    if (this.sky) this.sky.intensity = sky ? to(base.sky, base.sky * sky.sky) : base.sky;
    this.falling(e, w);
  }

  /** Rain, blown sand and embers: streaks in a box round the eye, each with its own place in it. */
  private falling(e: Planned, w: number): void {
    const kind = e.def.air;
    if (w < 0.05 || (kind !== 'acid' && kind !== 'sand' && kind !== 'fire' && kind !== 'nest')) return;
    const cam = this.stage.camera.position, m = this.stage.camera.getViewMatrix().m, rx = m[0], rz = m[8];
    const n = Math.floor((kind === 'acid' ? 420 : kind === 'sand' ? 260 : 60) * w), wrap = (v: number, span: number): number => ((v % span) + span) % span - span / 2;
    for (let i = 0; i < n; i++) {
      const a = (i * 0.754877666) % 1, b = (i * 0.569840296) % 1, c = (i * 0.438579) % 1;
      if (kind === 'acid') {
        const x = cam.x + wrap(a * 36 - cam.x, 36), y = cam.y + wrap(c * 18 - this.t * 17 - cam.y, 18), z = cam.z + wrap(b * 36 - cam.z, 36);
        this.glow.add(rx * 0.035, 0, rz * 0.035, 0, 0.75, 0, 0, 0, 1, x, y, z, 0.55, 0.9, 0.35, 0.75 * w);
      } else if (kind === 'sand') {
        const x = cam.x + wrap(a * 34 + this.t * (14 + c * 8) - cam.x, 34), y = cam.y + wrap(c * 9 - cam.y, 9), z = cam.z + wrap(b * 34 - cam.z, 34);
        this.smoke.add(0.9, 0, 0, 0, 0.05, 0, 0, 0, 1, x, y, z, 0.82, 0.6, 0.36, 0.55 * w);
      } else {
        const x = cam.x + wrap(a * 40 + Math.sin(this.t + i) * 2 - cam.x, 40), y = cam.y + wrap(c * 16 + this.t * (kind === 'fire' ? 1.6 : 0.35) - cam.y, 16), z = cam.z + wrap(b * 40 - cam.z, 40);
        const d = kind === 'fire' ? 0.06 : 0.09;
        this.glow.add(rx * d, 0, rz * d, 0, d, 0, 0, 0, 1, x, y, z, 1, kind === 'fire' ? 0.5 : 0.22, kind === 'fire' ? 0.12 : 0.18, 0.9 * w);
      }
    }
  }

  private words(dt: number, session: ClientSession, wz: number): void {
    const road = this.road, plan = road.haul!, view = session.road, name = this.mix.k > 0.5 ? this.mix.b.name : this.mix.a.name;
    if (name !== this.region) { this.region = name; this.say(name, 3); }
    else {
      const e = plan.list[plan.from(wz - 100)];
      if (e.i > this.told && wz > e.z - 190) { this.told = e.i; this.say(e.def.name, 2.5); }
    }
    this.pumped -= dt;
    if (view && view.progress > 0.01 && view.phase < RoadPhase.WON && this.pumped <= 0) { this.pumped = 0.5; this.say(`Fuel ${Math.round(view.progress * 100)}%`, 0.8); }
    // A moment to see how it ended.
    if (view?.phase === RoadPhase.LOST && !this.over && (this.ending += dt) > 2.5) { this.over = true; this.onOver(view.timer / 10, Math.max(view.timer, view.loot) / 10); }
  }

  /** News from the server. */
  event(e: GameEvent): void {
    if (e.type !== Ev.NOTE) return;
    const n = Math.round(e.value);
    if (e.bits === Note.SCRAP || e.bits === Note.CELL || (e.bits === Note.FUEL && n === 1)) {
      const plan = this.road.haul!;
      this.taken.add(plan.list[plan.from(this.wz - 60)].i);
      this.say(e.bits === Note.SCRAP ? `+${n} scrap` : e.bits === Note.CELL ? 'Charged' : 'Tank full', 2.5);
    } else if (e.bits === Note.HUNTERS && e.value < 3) this.say(n === 1 ? 'The Giant' : 'A leg is down', 3);
    else if (e.bits === Note.WON) this.say('The Giant falls', 3);
  }

  /** Fires, smoke, red lamps, the lighthouse beam, turbine blades, the march on the ridge, and a glint on goods. */
  private marks(wz: number, ox: number, oz: number): void {
    const { road, glow, smoke, figures, rotors, t } = this, plan = road.haul!, v = this.stage.camera.getViewMatrix().m;
    // The eye's right and up, for spots that face it.
    const rx = v[0], ry = v[4], rz = v[8], ux = v[1], uy = v[5], uz = v[9];
    const spot = (s: Swarm, x: number, y: number, z: number, w: number, h: number, r: number, g: number, b: number, a: number): void => s.add(rx * w, ry * w, rz * w, ux * h, uy * h, uz * h, 0, 0, 1, x, y, z, r, g, b, a);
    for (let i = plan.from(wz - 500); i < plan.list.length && plan.list[i].z < wz + 1100; i++) {
      const e = plan.list[i], list = MARKS[e.def.id];
      if (e.def.loot && e.def.loot !== 'core' && !this.taken.has(e.i)) {
        const s = spotOf(e), z = e.z + s.dz;
        if (z - wz < 260 && z - wz > -60) {
          const x = road.x(z) + s.off, y = road.height(x, z) + (e.def.loot === 'fuel' ? 3 : 2.6) + Math.sin(t * 2) * 0.2, pulse = 0.55 + 0.25 * Math.sin(t * 4);
          spot(glow, x - ox, y, z - oz, 0.7, 0.7, 1, e.def.loot === 'battery' ? 0.9 : 0.75, e.def.loot === 'battery' ? 1 : 0.25, pulse);
        }
      }
      if (!list) continue;
      for (let j = 0; j < list.length; j++) {
        const m = list[j], z = e.z + m.dz, wx = road.x(z) + m.off * e.side, x = wx - ox, y = road.height(wx, z) + m.y, lz = z - oz, seed = i * 7 + j;
        if (m.k === 'fire') {
          for (let k = 0; k < 14; k++) {
            const u = (t * (0.9 + (k % 3) * 0.3) + k * 0.37 + seed) % 1, s = m.s * (1 - u * 0.7), sway = Math.sin(t * 3 + k * 2 + seed) * m.s * 0.12;
            spot(glow, x + sway + ((k % 5) - 2) * m.s * 0.2, y + u * m.s * 1.7, lz + Math.cos(k * 2.1) * m.s * 0.3, s * 0.42, s * 0.95, 1, 0.6 - u * 0.44, 0.1 - u * 0.07, 0.8 * (1 - u));
          }
          spot(glow, x, y + m.s * 0.5, lz, m.s * 2.2, m.s * 1.7, 1, 0.38, 0.08, 0.2);
        } else if (m.k === 'smoke') {
          for (let k = 0; k < 6; k++) {
            const u = (t * 0.09 + k / 6 + seed * 0.13) % 1, s = m.s * (0.5 + u * 1.6);
            spot(smoke, x + u * m.s * 2.4, y + u * m.s * 5, lz + Math.sin(k + seed) * m.s * 0.3, s, s, 0.09, 0.08, 0.075, 0.72 * (1 - u) * Math.min(1, u * 5));
          }
        } else if (m.k === 'red') {
          const on = (t * 0.8 + seed * 0.3) % 1 < 0.55 ? 1 : 0.15;
          spot(glow, x, y, lz, m.s * 1.6, m.s * 1.6, 1, 0.12, 0.06, on);
          spot(glow, x, y, lz, m.s * 0.5, m.s * 0.5, 1, 0.7, 0.5, on);
        } else if (m.k === 'beam') {
          const a = t * 0.9 + seed, dx = Math.sin(a), dz = Math.cos(a), L = 55;
          glow.add(dx * L, 0, dz * L, 0, 2.6, 0, 0, 0, 1, x + dx * L * 0.85, y, lz + dz * L * 0.85, 1, 0.95, 0.75, 0.6);
        } else if (m.k === 'blades') {
          const a = t * (0.5 + (j % 2) * 0.25) + j * 1.3, c = Math.cos(a), s = Math.sin(a);
          rotors.add(c, s, 0, -s, c, 0, 0, 0, 1, x, y, lz - 2, 1, 1, 1, 1);
        } else {
          // The march along the ridge, one behind another.
          for (let k = 0; k < 44; k++) {
            // The ridge is level in lengths of 18 m, each at the height of the ground under its middle.
            const along = ((k * 3.9 + t * 1.3 + (k % 5) * 0.7) % 162) - 81, pz = e.z + along, mid = e.z + Math.round(along / 18) * 18, px = road.x(pz) + m.off * e.side + ((k * 37) % 7) * 0.5 - 1.5;
            const mx = road.x(mid) + m.off * e.side, low = Math.min(road.height(mx - 6, mid - 6), road.height(mx + 6, mid - 6), road.height(mx - 6, mid + 6), road.height(mx + 6, mid + 6));
            const py = low + m.y + Math.abs(Math.sin(t * 4 + k)) * 0.12, big = 1.25 + ((k * 13) % 5) * 0.08;
            figures.add(0, 0, -big, Math.sin(k) * 0.06, big, 0, big, 0, 0, px - ox, py, pz - oz, 1, 1, 1, 1);
          }
        }
      }
    }
    glow.flush(); smoke.flush(); figures.flush(); rotors.flush();
  }

  dispose(): void {
    const b = this.base, s = this.stage.scene;
    air.haze = b.haze; air.zenith = b.zenith; air.glow = b.glow; air.dust = b.dust; air.density = b.density; air.clouds = b.clouds; air.wind = b.wind;
    s.fogColor.set(...b.haze); s.clearColor.set(...b.haze, 1); s.fogDensity = b.fogDensity; s.imageProcessingConfiguration.exposure = b.exposure;
    if (this.sun) this.sun.intensity = b.sun;
    if (this.sky) this.sky.intensity = b.sky;
    this.glow.dispose(); this.smoke.dispose(); this.figures.dispose(); this.rotors.dispose(); this.giant.dispose();
  }
}
