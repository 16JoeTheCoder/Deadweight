// Engine, sun, sky, haze and the level mesh.
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import { shadowsFragmentFunctions } from '@babylonjs/core/Shaders/ShadersInclude/shadowsFragmentFunctions';
import { vertexColorMixing } from '@babylonjs/core/Shaders/ShadersInclude/vertexColorMixing';
import '@babylonjs/core/Engines/AbstractEngine/abstractEngine.timeQuery';
import '@babylonjs/core/Engines/Extensions/engine.query';
import { EngineInstrumentation } from '@babylonjs/core/Instrumentation/engineInstrumentation';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { Constants } from '@babylonjs/core/Engines/constants';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Brush } from '@shared/collide';
import { glassMaterial, gunMaterial } from './guns';
import { build, type Built } from './scenery';
import { air, breathe, sceneryMaterial, skyMaterial, slim, sparkMaterial, SURFACES } from './scenery-material';
import { movingLights, type MovingLights } from './moving-lights';
import { Textures } from './scenery-textures';

export interface Stage {
  engine: Engine;
  scene: Scene;
  camera: FreeCamera;
  shadows: ShadowGenerator;
  flash: PointLight;
  /** Additive glow for hot barrels. */
  ember: StandardMaterial;
  /** Vertex-coloured, lit, shared by bodies, guns and loose parts. */
  solid: StandardMaterial;
  /** The same, soaked in blood or fluid. */
  bloody: StandardMaterial;
  oily: StandardMaterial;
  /** Gun metal, polymer and wood, and sight glass. */
  gun: StandardMaterial;
  glass: StandardMaterial;
  tile: Texture;
  /** Everything built, and the halos, flames and dust over it. */
  world: StandardMaterial;
  spark: StandardMaterial;
  tex: Textures;
  /** Shared fixed-pool moving lights (searchlight, headlights, flares, work light). */
  movingLights: MovingLights;
  /** Keep the shadows around this place. */
  follow(x: number, z: number): void;
  /** Light and air for a time of day and a weather. */
  mood(time: Time, weather: Weather, place?: string): void;
  /** Smoothly blend day/dusk/night lighting for the Open Road day-night cycle (night >2x longer than day). */
  blendMood(dayW: number, duskW: number, nightW: number, weather: Weather, place?: string): void;
  /** Milliseconds the graphics card spends per frame, 0 when the browser will not say. */
  gpuMs(): number;
  /** High is everything; low drops shadows and renders at three quarters of the size. */
  preset(low: boolean): void;
  /** True when `?webgpu=1` was requested and a WebGPU adapter is available (WebGL2 remains default). */
  webgpuFlag: boolean;
}

/** Probe WebGPU availability behind `?webgpu=1`; WebGL2 remains default until verified faster & identical on target GPUs. */
export async function probeWebGpu(): Promise<boolean> {
  if (typeof navigator === 'undefined') return false;
  const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (!gpu) return false;
  try { return Boolean(await gpu.requestAdapter()); } catch { return false; }
}

// Babylon always ships its contact-hardening (PCSS) shadow functions with the shadow code. We never use them, and
// Chrome's OpenGL backend refuses to compile them on some drivers, which leaves the screen blank. Cut them out.
{
  const { name, shader } = shadowsFragmentFunctions, from = shader.indexOf('const vec3 PoissonSamplers32'), to = shader.lastIndexOf('#endif', shader.lastIndexOf('#endif') - 1);
  if (from > 0 && to > from) ShaderStore.IncludesShadersStore[name] = shader.slice(0, from) + shader.slice(to);
  // Babylon 9 vertexColorMixing references `instanceColor` under `#ifdef INSTANCESCOLOR` even when `INSTANCES` is undefined
  // (e.g. during Scene.whenReadyAsync pre-compilation of thin-instanced color meshes), whereas instancesDeclaration only declares it inside `#ifdef INSTANCES`.
  ShaderStore.IncludesShadersStore[vertexColorMixing.name] = vertexColorMixing.shader.replace('#ifdef INSTANCESCOLOR', '#if defined(INSTANCESCOLOR) && defined(INSTANCES)');
}

export type Time = 'day' | 'dusk' | 'night';
export type Weather = 'clear' | 'dust' | 'rain';
const HAZE = new Color3(0.86, 0.72, 0.54);
const SUN = new Vector3(-0.62, -0.5, 0.6).normalize();

export function createStage(canvas: HTMLCanvasElement): Stage {
  const engine = new Engine(canvas, true, { stencil: false, powerPreference: 'high-performance' }, true);
  const scene = new Scene(engine);
  // We read the mouse ourselves. Babylon would cancel pointerdown, and the browser then never sends mousedown: no firing, no aiming.
  scene.preventDefaultOnPointerDown = scene.preventDefaultOnPointerUp = false;
  scene.detachControl();
  scene.skipPointerMovePicking = true;
  scene.autoClear = true;
  scene.clearColor = Color4.FromColor3(HAZE, 1);
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogDensity = 0.0085;
  scene.fogColor = HAZE;
  const ip = scene.imageProcessingConfiguration;
  ip.toneMappingEnabled = false;
  ip.contrast = 1.08;
  ip.exposure = 1.05;

  const camera = new FreeCamera('eye', Vector3.Zero(), scene);
  camera.inputs.clear();
  camera.minZ = 0.04;
  camera.maxZ = 1700;
  camera.fov = 1.1;

  const sky = new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
  sky.diffuse = new Color3(0.62, 0.66, 0.76);
  sky.groundColor = new Color3(0.56, 0.45, 0.33);
  sky.specular = Color3.Black();
  sky.intensity = 1.05;
  const sun = new DirectionalLight('sun', SUN, scene);
  sun.diffuse = new Color3(1, 0.82, 0.58);
  sun.specular = new Color3(0.35, 0.28, 0.18);
  sun.intensity = 1.15;
  sun.position = SUN.scale(-70);
  sun.autoUpdateExtends = false;
  sun.autoCalcShadowZBounds = false;
  air.sun = [-SUN.x, -SUN.y, -SUN.z];
  sun.orthoLeft = -43; sun.orthoRight = 43; sun.orthoTop = 30; sun.orthoBottom = -30;
  sun.shadowMinZ = 5; sun.shadowMaxZ = 140;
  const at = [0, 0];
  const shadows = new ShadowGenerator(2048, sun);
  shadows.usePercentageCloserFiltering = true;
  shadows.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
  shadows.bias = 0.0012;
  shadows.normalBias = 0.02;
  shadows.darkness = 0.12;

  const flash = new PointLight('flash', Vector3.Zero(), scene);
  flash.diffuse = new Color3(1, 0.75, 0.4);
  flash.specular = Color3.Black();
  flash.range = 6;
  flash.intensity = 0;

  const tex = new Textures(scene), world = sceneryMaterial(scene, tex), spark = sparkMaterial(scene, tex);
  const solid = new StandardMaterial('solid', scene);
  solid.specularColor = new Color3(0.12, 0.12, 0.12);
  solid.specularPower = 24;

  const soaked = (name: string, tint: Color3, shine: number) => { const m = solid.clone(name); m.diffuseColor = tint; m.specularColor = new Color3(shine, shine, shine); m.specularPower = 48; return m; };
  const bloody = soaked('bloody', new Color3(0.92, 0.7, 0.67), 0.22), oily = soaked('oily', new Color3(0.72, 0.72, 0.76), 0.3);

  const ember = new StandardMaterial('ember', scene);
  ember.disableLighting = true; ember.emissiveColor = Color3.White(); ember.alphaMode = Constants.ALPHA_ADD; ember.fogEnabled = false; ember.disableDepthWrite = true;

  const tile = new Texture(`${import.meta.env.BASE_URL}assets/fx/tile.png`, scene);
  tile.anisotropicFilteringLevel = 8;
  buildSky(scene, tex);
  const stars = buildStars(scene), gun = gunMaterial(scene);
  for (const m of [solid, bloody, oily, gun]) breathe(m, tex);
  scene.onBeforeRenderObservable.add(() => {
    air.time = (air.time + Math.min(0.1, engine.getDeltaTime() / 1000)) % 3600;
    movingLights.commit();
  });
  let timer: EngineInstrumentation | null = null;
  if (engine.getCaps().timerQuery) { timer = new EngineInstrumentation(engine); timer.captureGPUFrameTime = true; }
  const webgpuFlag = typeof location !== 'undefined' && new URLSearchParams(location.search).get('webgpu') === '1';
  const TEXEL_STEP = (86 / 2048) * 192; // Exact shadow-map texel multiple (~8.0625 m) prevents shadow-edge swimming.
  return { engine, scene, camera, shadows, flash, ember, solid, bloody, oily, gun, glass: glassMaterial(scene), tile, world, spark, tex, movingLights, webgpuFlag,
    follow: (x, z) => {
      // Snap in exact shadow-texel steps so shadow edges never crawl as the truck moves.
      const nx = Math.round(x / TEXEL_STEP) * TEXEL_STEP, nz = Math.round(z / TEXEL_STEP) * TEXEL_STEP;
      if (nx === at[0] && nz === at[1]) return;
      at[0] = nx; at[1] = nz;
      sun.position.set(nx - SUN.x * 70, -SUN.y * 70, nz - SUN.z * 70);
    },
    mood: (time, weather, place = '') => {
      const m = MOODS[time], w = AIR[weather], l = LAND[place] ?? [1, 1, 1], grey = (c: RGB, k: number): RGB => c.map((v, i) => (v * (1 - k) + m.haze[i] * k) * w.tint[i] * l[i]) as RGB;
      stars.setEnabled(time === 'night' && weather === 'clear');
      sky.intensity = m.sky; sky.diffuse.set(...m.up); sky.groundColor.set(...m.down);
      sun.intensity = m.sun * w.sun; sun.diffuse.set(...m.light);
      air.haze = grey(m.haze, 0); air.zenith = grey(m.zenith, w.veil); air.glow = m.glow.map((v) => v * w.sun) as RGB; air.dust = m.dust; air.night = m.night;
      air.density = Math.max(m.fog, w.fog); air.clouds = w.clouds; air.wind = w.wind;
      air.lamp = [1.5 * m.night, 0.86 * m.night, 0.4 * m.night]; air.cool = [0.62 * (0.35 + m.night), 0.86 * (0.35 + m.night), 1.05 * (0.35 + m.night)];
      scene.fogColor.set(...air.haze); scene.clearColor.set(...air.haze, 1);
      scene.fogDensity = air.density * 0.95;
      ip.exposure = m.exposure; ip.contrast = m.contrast * w.contrast;
    },
    blendMood: (dayW, duskW, nightW, weather, place = '') => {
      const d = MOODS.day, u = MOODS.dusk, n = MOODS.night, w = AIR[weather], l = LAND[place] ?? [1, 1, 1];
      const mix = (a: number, b: number, c: number): number => a * dayW + b * duskW + c * nightW;
      const mix3 = (a: RGB, b: RGB, c: RGB): RGB => [mix(a[0], b[0], c[0]), mix(a[1], b[1], c[1]), mix(a[2], b[2], c[2])];
      const haze = mix3(d.haze, u.haze, n.haze), zenith = mix3(d.zenith, u.zenith, n.zenith);
      const up = mix3(d.up, u.up, n.up), down = mix3(d.down, u.down, n.down), light = mix3(d.light, u.light, n.light);
      const glow = mix3(d.glow, u.glow, n.glow), dust = mix3(d.dust, u.dust, n.dust);
      const nightVal = mix(d.night, u.night, n.night), fogVal = mix(d.fog, u.fog, n.fog);
      const grey = (c: RGB, k: number): RGB => [((c[0] * (1 - k) + haze[0] * k) * w.tint[0] * l[0]), ((c[1] * (1 - k) + haze[1] * k) * w.tint[1] * l[1]), ((c[2] * (1 - k) + haze[2] * k) * w.tint[2] * l[2])];
      stars.setEnabled(nightVal > 0.65 && weather === 'clear');
      sky.intensity = mix(d.sky, u.sky, n.sky); sky.diffuse.set(up[0], up[1], up[2]); sky.groundColor.set(down[0], down[1], down[2]);
      sun.intensity = mix(d.sun, u.sun, n.sun) * w.sun; sun.diffuse.set(light[0], light[1], light[2]);
      air.haze = grey(haze, 0); air.zenith = grey(zenith, w.veil); air.glow = [glow[0] * w.sun, glow[1] * w.sun, glow[2] * w.sun]; air.dust = dust; air.night = nightVal;
      air.density = Math.max(fogVal, w.fog); air.clouds = w.clouds; air.wind = w.wind;
      for (let i = 0; i < 3; i++) { air.haze[i] *= local.haze[i]; air.zenith[i] *= local.zenith[i]; }
      sun.intensity *= local.sun; air.density += local.fog; air.clouds = Math.min(1, Math.max(0, air.clouds + local.clouds)); air.wind += local.wind;
      air.lamp = [1.5 * nightVal, 0.86 * nightVal, 0.4 * nightVal]; air.cool = [0.62 * (0.35 + nightVal), 0.86 * (0.35 + nightVal), 1.05 * (0.35 + nightVal)];
      scene.fogColor.set(air.haze[0], air.haze[1], air.haze[2]); scene.clearColor.set(air.haze[0], air.haze[1], air.haze[2], 1);
      scene.fogDensity = air.density * 0.95;
      ip.exposure = mix(d.exposure, u.exposure, n.exposure); ip.contrast = mix(d.contrast, u.contrast, n.contrast) * w.contrast;
    },
    gpuMs: () => (timer && timer.gpuFrameTimeCounter.count > 0 ? Math.max(0, timer.gpuFrameTimeCounter.lastSecAverage * 1e-6) : 0),
    preset: (low) => {
      scene.shadowsEnabled = !low;
      tex.load(SURFACES, low);
      movingLights.lowQuality = low;
      slim(world, low);
      for (const m of [solid, bloody, oily, gun]) slim(m, low);
      air.shade = low ? 0 : 1;
      engine.setHardwareScalingLevel(low ? 1 / 0.75 : 1);
    },
  };
}

/** What the stretch of road around the eye does to light and air: written by the ground, 1 and 0 where it does nothing. */
export const local = { haze: [1, 1, 1] as RGB, zenith: [1, 1, 1] as RGB, fog: 0, sun: 1, clouds: 0, wind: 0 };
type RGB = [number, number, number];
/** The light and the air of a time of day. Night stays readable: moonlight, not blackness. */
const MOODS: Record<Time, { sky: number; up: RGB; down: RGB; sun: number; light: RGB; haze: RGB; zenith: RGB; glow: RGB; dust: RGB; night: number; fog: number; exposure: number; contrast: number }> = {
  day: { sky: 1.12, up: [0.66, 0.7, 0.8], down: [0.56, 0.46, 0.35], sun: 1.75, light: [1, 0.86, 0.66], haze: [0.82, 0.75, 0.64], zenith: [0.25, 0.43, 0.68], glow: [0.6, 0.45, 0.26], dust: [0.78, 0.64, 0.46], night: 0, fog: 0.0019, exposure: 1.02, contrast: 1.1 },
  dusk: { sky: 0.9, up: [0.62, 0.55, 0.7], down: [0.46, 0.34, 0.32], sun: 1.5, light: [1, 0.55, 0.28], haze: [0.86, 0.55, 0.4], zenith: [0.25, 0.27, 0.46], glow: [0.75, 0.36, 0.12], dust: [0.72, 0.55, 0.42], night: 0.7, fog: 0.0026, exposure: 1.02, contrast: 1.12 },
  night: { sky: 1.02, up: [0.4, 0.5, 0.72], down: [0.27, 0.29, 0.36], sun: 0.95, light: [0.58, 0.72, 1], haze: [0.15, 0.2, 0.29], zenith: [0.035, 0.06, 0.125], glow: [0.1, 0.14, 0.22], dust: [0.6, 0.56, 0.5], night: 1, fog: 0.0032, exposure: 1.12, contrast: 1.14 },
};
const AIR: Record<Weather, { sun: number; tint: RGB; fog: number; veil: number; clouds: number; wind: number; contrast: number }> = {
  clear: { sun: 1, tint: [1, 1, 1], fog: 0, veil: 0, clouds: 0.55, wind: 0.8, contrast: 1 },
  dust: { sun: 0.62, tint: [0.97, 0.89, 0.78], fog: 0.0135, veil: 0.78, clouds: 0, wind: 2, contrast: 0.95 },
  rain: { sun: 0.4, tint: [0.68, 0.78, 0.9], fog: 0.0075, veil: 0.7, clouds: 1, wind: 1.3, contrast: 0.97 },
};
/** The air over each kind of place: red dust in the wadi, pale over the checkpoint, grey smoke over the depot, a sick yellow at the end. */
const LAND: Record<string, RGB> = { town: [1, 1, 1], wadi: [1.05, 0.95, 0.88], checkpoint: [1.01, 1.02, 1.02], depot: [0.93, 0.97, 1.03], finale: [1.03, 0.99, 0.84] };

/** A few hundred small stars, all one mesh; only on clear nights. */
function buildStars(scene: Scene): Mesh {
  const P: number[] = [], C: number[] = [], I: number[] = [];
  for (let i = 0; i < 420; i++) {
    const az = i * 2.39996, y = 0.12 + 0.88 * (Math.abs(Math.sin(i * 78.233) * 43758.5) % 1), r = Math.sqrt(1 - y * y), at = P.length / 3, b = Math.abs(Math.sin(i * 12.99) * 917) % 1, s = 0.16 + 0.34 * b * b, k = 0.45 + 0.55 * b;
    const n = [Math.sin(az) * r, y, Math.cos(az) * r], a = [Math.cos(az), 0, -Math.sin(az)], u = [n[1] * a[2], n[2] * a[0] - n[0] * a[2], -n[1] * a[0]];
    for (const [p, q] of [[-1, 0], [0, 1], [1, 0], [0, -1]]) { for (let c = 0; c < 3; c++) P.push((n[c] * 190 + (a[c] * p + u[c] * q) * s) * 7); C.push(k, k, Math.min(1, k * 1.12), 1); }
    I.push(at, at + 1, at + 2, at, at + 2, at + 3);
  }
  const mesh = toMesh('stars', scene, P, null, C, I), m = new StandardMaterial('stars', scene);
  m.disableLighting = true; m.emissiveColor = Color3.White(); m.backFaceCulling = false; m.fogEnabled = false; m.disableDepthWrite = true; m.alphaMode = Constants.ALPHA_ADD; m.alpha = 0.999;
  mesh.material = m; mesh.infiniteDistance = true; mesh.applyFog = false; mesh.alwaysSelectAsActiveMesh = true; mesh.setEnabled(false);
  return mesh;
}

/** Wider than the furthest hills: it is drawn in no set order and must lose to them by depth. */
function buildSky(scene: Scene, tex: Textures): Mesh {
  const dome = CreateSphere('sky', { diameter: 3000, segments: 6 }, scene);
  dome.material = skyMaterial(scene, tex);
  dome.infiniteDistance = true; dome.applyFog = false; dome.isPickable = false; dome.alwaysSelectAsActiveMesh = true;
  return dome;
}

export function toMesh(name: string, scene: Scene, P: ArrayLike<number>, N: ArrayLike<number> | null, C: ArrayLike<number> | null, I: ArrayLike<number>, uv?: ArrayLike<number>): Mesh {
  const v = new VertexData();
  v.positions = P as number[];
  if (N) v.normals = N as number[];
  if (C) v.colors = C as number[];
  if (uv) v.uvs = uv as number[];
  v.indices = I as number[];
  const m = new Mesh(name, scene);
  v.applyToMesh(m);
  m.isPickable = false;
  m.hasVertexAlpha = false;
  return m;
}

/** How far main pieces and small ones are drawn, on High and on Low; how far shadows are thrown. */
const REACH = { high: [1e6, 105], low: [140, 26] }, SHADE = 80;
/** A level as drawn, in chunks that are skipped when out of view or, for small things, far off. */
export class LevelView {
  private readonly stage: Stage;
  private readonly built: Built;
  private readonly contact: Mesh;
  /** Milliseconds it took to build. */
  readonly ms: number;
  constructor(stage: Stage, brushes: Brush[]) {
    this.stage = stage;
    this.built = build(stage.scene, brushes, { world: stage.world, spark: stage.spark }, (splat, light) => stage.tex.level(splat, light));
    this.contact = buildContact(stage, brushes);
    this.ms = this.built.ms;
  }
  update(x: number, z: number, low: boolean): void {
    if (this.contact.isEnabled() === low) this.contact.setEnabled(!low);
    const reach = low ? REACH.low : REACH.high;
    for (const c of this.built.pieces) {
      const d = Math.hypot(c.x - x, c.z - z) - c.r, on = d < reach[Number(c.small)], shade = !low && !c.small && d < SHADE;
      if (c.mesh.isEnabled() !== on) c.mesh.setEnabled(on);
      if (shade !== c.caster) { c.caster = shade; if (shade) this.stage.shadows.addShadowCaster(c.mesh, false); else this.stage.shadows.removeShadowCaster(c.mesh, false); }
    }
  }
  dispose(): void {
    this.contact.material!.dispose(); this.contact.dispose();
    for (const c of this.built.pieces) this.stage.shadows.removeShadowCaster(c.mesh, false);
    this.stage.tex.level(null, null); this.built.dispose();
  }
}

/** The soft dark where walls, crates and wrecks meet the ground: rings around their feet, all in one mesh, no cost per frame beyond one draw. */
function buildContact(stage: Stage, brushes: Brush[]): Mesh {
  const P: number[] = [], N: number[] = [], C: number[] = [], I: number[] = [], RING = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  // Slabs people walk on: the ring lies on top of them.
  const floors = brushes.filter((b) => b.solid && b.axes[4] > 0.99 && b.max[1] < 0.6 && b.hx * b.hz > 9);
  for (const b of brushes) {
    const tall = b.max[1] - Math.max(0, b.min[1]);
    if (!b.solid || b.axes[4] < 0.99 || b.min[1] > 0.6 || b.max[1] < 0.5 || tall < 0.35 || Math.min(b.hx, b.hz) < 0.12) continue;
    let y = 0;
    for (const f of floors) if (f !== b && f.max[1] > y && f.max[1] <= b.min[1] + 0.06 && Math.abs(f.x - b.x) < f.hx + b.hx && Math.abs(f.z - b.z) < f.hz + b.hz) y = f.max[1];
    if (b.min[1] > y + 0.08) continue;
    const wide = Math.min(1.3, 0.3 + tall * 0.4), dark = Math.min(0.5, 0.22 + tall * 0.12), at = P.length / 3, a = b.axes;
    for (const [out, alpha] of [[0, dark], [wide * 0.4, dark * 0.36], [wide, 0]]) for (const [p, q] of RING) {
      const u = p * (b.hx + out), v = q * (b.hz + out);
      P.push(b.x + a[0] * u + a[6] * v, y + 0.02, b.z + a[2] * u + a[8] * v); N.push(0, 1, 0); C.push(0.1, 0.07, 0.05, alpha);
    }
    for (let r = 0; r < 2; r++) for (let k = 0; k < 4; k++) { const q = at + r * 4 + k, w = at + r * 4 + ((k + 1) & 3); I.push(q, w, q + 4, w, w + 4, q + 4); }
  }
  if (!I.length) { P.push(0, -9, 0, 0, -9, 0, 0, -9, 0); N.push(0, 1, 0, 0, 1, 0, 0, 1, 0); C.push(...Array<number>(12).fill(0)); I.push(0, 1, 2); }
  const mesh = toMesh('contact', stage.scene, P, N, C, I), m = new StandardMaterial('contact', stage.scene);
  m.disableLighting = true; m.emissiveColor = Color3.White(); m.backFaceCulling = false; m.disableDepthWrite = true; m.zOffset = -2;
  mesh.material = m; mesh.hasVertexAlpha = true; mesh.alwaysSelectAsActiveMesh = true; mesh.freezeWorldMatrix();
  return mesh;
}

/** Only meshes the main camera should consider; hidden ones may still cast shadows. */
export function useDrawList(scene: Scene, hidden: Set<AbstractMesh>): void {
  const list: { data: AbstractMesh[]; length: number } = { data: [], length: 0 };
  scene.getActiveMeshCandidates = () => {
    list.length = 0;
    for (const m of scene.meshes) if (m.isEnabled() && !hidden.has(m)) list.data[list.length++] = m;
    return list;
  };
}
