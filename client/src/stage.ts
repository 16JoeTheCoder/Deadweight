// Engine, sun, sky, haze and the level mesh.
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import { shadowsFragmentFunctions } from '@babylonjs/core/Shaders/ShadersInclude/shadowsFragmentFunctions';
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
import type { Brush, Mat } from '@shared/collide';
import { glassMaterial, gunMaterial } from './guns';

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
  /** Milliseconds the graphics card spends per frame, 0 when the browser will not say. */
  gpuMs(): number;
  /** High is everything; low drops shadows and renders at three quarters of the size. */
  preset(low: boolean): void;
}

// Babylon always ships its contact-hardening (PCSS) shadow functions with the shadow code. We never use them, and
// Chrome's OpenGL backend refuses to compile them on some drivers, which leaves the screen blank. Cut them out.
{
  const { name, shader } = shadowsFragmentFunctions, from = shader.indexOf('const vec3 PoissonSamplers32'), to = shader.lastIndexOf('#endif', shader.lastIndexOf('#endif') - 1);
  if (from > 0 && to > from) ShaderStore.IncludesShadersStore[name] = shader.slice(0, from) + shader.slice(to);
}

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
  camera.maxZ = 260;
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
  sun.orthoLeft = -43; sun.orthoRight = 43; sun.orthoTop = 30; sun.orthoBottom = -30;
  sun.shadowMinZ = 5; sun.shadowMaxZ = 140;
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

  const solid = new StandardMaterial('solid', scene);
  solid.specularColor = new Color3(0.12, 0.12, 0.12);
  solid.specularPower = 24;

  const soaked = (name: string, tint: Color3, shine: number) => { const m = solid.clone(name); m.diffuseColor = tint; m.specularColor = new Color3(shine, shine, shine); m.specularPower = 48; return m; };
  const bloody = soaked('bloody', new Color3(0.92, 0.7, 0.67), 0.22), oily = soaked('oily', new Color3(0.72, 0.72, 0.76), 0.3);

  const ember = new StandardMaterial('ember', scene);
  ember.disableLighting = true; ember.emissiveColor = Color3.White(); ember.alphaMode = Constants.ALPHA_ADD; ember.fogEnabled = false; ember.disableDepthWrite = true;

  const tile = new Texture(`${import.meta.env.BASE_URL}assets/fx/tile.png`, scene);
  tile.anisotropicFilteringLevel = 8;
  buildSky(scene);
  let timer: EngineInstrumentation | null = null;
  if (engine.getCaps().timerQuery) { timer = new EngineInstrumentation(engine); timer.captureGPUFrameTime = true; }
  return { engine, scene, camera, shadows, flash, ember, solid, bloody, oily, gun: gunMaterial(scene), glass: glassMaterial(scene), tile,
    gpuMs: () => (timer && timer.gpuFrameTimeCounter.count > 0 ? Math.max(0, timer.gpuFrameTimeCounter.lastSecAverage * 1e-6) : 0),
    preset: (low) => { scene.shadowsEnabled = !low; engine.setHardwareScalingLevel(low ? 1 / 0.75 : 1); },
  };
}

function buildSky(scene: Scene): void {
  // A dome with a warm band at the horizon and a soft glow around the sun.
  const P: number[] = [], C: number[] = [], I: number[] = [], rows = 16, cols = 40;
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
    const el = -0.15 + (r / rows) ** 1.6 * (Math.PI / 2 + 0.15), az = (c / cols) * Math.PI * 2;
    const x = Math.cos(el) * Math.sin(az), y = Math.sin(el), z = Math.cos(el) * Math.cos(az);
    P.push(x * 200, y * 200, z * 200);
    const t = Math.min(1, Math.max(0, y) ** 0.55), s = Math.max(0, -(x * SUN.x + y * SUN.y + z * SUN.z));
    const glow = s ** 6 * 0.18 + s ** 60 * 0.5;
    C.push(HAZE.r + (0.36 - HAZE.r) * t + glow, HAZE.g + (0.53 - HAZE.g) * t + glow * 0.85, HAZE.b + (0.74 - HAZE.b) * t + glow * 0.55, 1);
    if (r < rows && c < cols) { const a = r * (cols + 1) + c, b = a + cols + 1; I.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  const dome = toMesh('sky', scene, P, null, C, I);
  const m = new StandardMaterial('sky', scene);
  m.disableLighting = true;
  m.emissiveColor = Color3.White();
  m.backFaceCulling = false;
  m.fogEnabled = false;
  m.disableDepthWrite = true;
  dome.material = m;
  dome.infiniteDistance = true;
  dome.applyFog = false;
  dome.alwaysSelectAsActiveMesh = true;
  dome.freezeNormals();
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

const PALETTE: Record<Mat, [number, number, number]> = {
  sand: [0.84, 0.7, 0.5], mud: [0.76, 0.58, 0.41], plaster: [0.87, 0.78, 0.63], concrete: [0.76, 0.69, 0.59],
  wood: [0.47, 0.33, 0.21], metal: [0.47, 0.44, 0.4], canvas: [0.72, 0.62, 0.45], rubble: [0.58, 0.49, 0.38], dark: [0.17, 0.15, 0.14],
};

/** Every brush in one mesh and one draw call. Colours vary per block; faces darken towards the ground. */
export function buildLevelMesh(stage: Stage, brushes: Brush[]): Mesh {
  const P: number[] = [], N: number[] = [], C: number[] = [], U: number[] = [], I: number[] = [];
  brushes.forEach((b, id) => {
    const base = PALETTE[b.mat], r = Math.sin(id * 91.7) * 0.5 + 0.5, k = 0.95 + r * 0.1 + b.tint * 0.6;
    const ax = b.axes, h = [b.hx, b.hy, b.hz], c = [b.x, b.y, b.z];
    for (let f = 0; f < 6; f++) {
      const a = f >> 1, s = f & 1 ? -1 : 1, u = (a + 1) % 3, v = (a + 2) % 3;
      const n = [ax[a * 3] * s, ax[a * 3 + 1] * s, ax[a * 3 + 2] * s];
      if (n[1] < -0.9 && b.min[1] <= 0.01) continue;
      // Big faces are divided so the gradient and lighting stay local.
      const div = (e: number) => Math.min(24, Math.max(1, Math.round((2 * e) / 3)));
      const nu = div(h[u]), nv = div(h[v]), at = P.length / 3;
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
        const du = ((i / nu) * 2 - 1) * h[u], dv = ((j / nv) * 2 - 1) * h[v];
        const p = [0, 1, 2].map((q) => c[q] + n[q] * h[a] + ax[u * 3 + q] * du + ax[v * 3 + q] * dv);
        P.push(p[0], p[1], p[2]);
        N.push(n[0], n[1], n[2]);
        const low = Math.abs(n[1]) < 0.5 ? 0.8 + 0.2 * Math.min(1, Math.max(0, p[1]) / 1.6) : 1;
        const blot = 1 + 0.045 * (Math.sin(p[0] * 0.61 + p[2] * 0.37) + Math.sin(p[2] * 0.83 - p[1] * 0.9 + p[0] * 0.21));
        const g = k * low * blot;
        C.push(Math.min(1, base[0] * g), Math.min(1, base[1] * g), Math.min(1, base[2] * g), 1);
        const w = Math.abs(n[1]) > 0.6 ? [p[0], p[2]] : Math.abs(n[0]) > Math.abs(n[2]) ? [p[2], p[1]] : [p[0], p[1]];
        U.push(w[0] * 0.33, w[1] * 0.33);
      }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        const q = at + j * (nu + 1) + i, w = q + nu + 1;
        if (s > 0) I.push(q, w, q + 1, q + 1, w, w + 1);
        else I.push(q, q + 1, w, q + 1, w + 1, w);
      }
    }
  });
  const mesh = toMesh('level', stage.scene, P, N, C, I, U);
  const m = new StandardMaterial('level', stage.scene);
  m.diffuseTexture = stage.tile;
  m.specularColor = Color3.Black();
  mesh.material = m;
  mesh.receiveShadows = true;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.freezeWorldMatrix();
  stage.shadows.addShadowCaster(mesh);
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
