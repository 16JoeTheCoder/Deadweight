import {
  AbstractEngine, Color4, Engine, HavokPlugin, Scene, Vector3, WebGPUEngine,
} from '@babylonjs/core';
import type { PhysicsEngine } from '@babylonjs/core/Physics/v2/physicsEngine';
import HavokPhysics from '@babylonjs/havok';
import type { GameModeConfig } from '@shared/GameModeConfig';
import { World } from './World';

export interface Runtime {
  engine: AbstractEngine;
  backend: 'webgpu' | 'webgl2';
  canvas: HTMLCanvasElement;
  world: World;
  /** Advance the simulation by whole fixed steps (used by the loop and by debug tooling). */
  step(count: number): void;
  start(onFixed: (dt: number) => void, onFrame: (dt: number) => void): void;
}

function makeCanvas(host: HTMLElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  host.replaceChildren(canvas);
  return canvas;
}

/** WebGPU when it works, otherwise WebGL2. `?webgl` forces the fallback. */
async function createEngine(host: HTMLElement) {
  const forceWebGL = new URLSearchParams(location.search).has('webgl');
  if (!forceWebGL && (await WebGPUEngine.IsSupportedAsync.catch(() => false))) {
    try {
      const canvas = makeCanvas(host);
      const engine = new WebGPUEngine(canvas, { antialias: true, adaptToDeviceRatio: true });
      await engine.initAsync();
      return { canvas, engine: engine as AbstractEngine, backend: 'webgpu' as const };
    } catch (error) {
      console.warn('WebGPU init failed, falling back to WebGL2', error);
    }
  }
  // A canvas that already handed out a WebGPU context cannot give a GL one, so make a new one.
  const canvas = makeCanvas(host);
  const engine = new Engine(canvas, true, { stencil: true }, true);
  return { canvas, engine: engine as AbstractEngine, backend: 'webgl2' as const };
}

export async function bootstrap(host: HTMLElement, config: GameModeConfig): Promise<Runtime> {
  const { canvas, engine, backend } = await createEngine(host);
  const havok = await HavokPhysics();

  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.07, 0.09, 0.13, 1);
  const plugin = new HavokPlugin(true, havok);
  scene.enablePhysics(new Vector3(0, config.sim.gravity, 0), plugin);
  // Physics is stepped by our fixed loop, not by scene.render().
  scene.physicsEnabled = false;
  const physics = scene.getPhysicsEngine() as PhysicsEngine;
  const world = new World(scene, config, plugin);

  const dt = 1 / config.sim.fixedHz;
  let onFixed: (dt: number) => void = () => {};
  const step = (count: number) => {
    for (let i = 0; i < count; i++) {
      onFixed(dt);
      physics._step(dt);
    }
  };

  window.addEventListener('resize', () => engine.resize());

  return {
    canvas, engine, backend, world, step,
    start(fixed, frame) {
      onFixed = fixed;
      let accumulator = 0;
      engine.runRenderLoop(() => {
        const elapsed = engine.getDeltaTime() / 1000;
        accumulator = Math.min(accumulator + elapsed, dt * config.sim.maxStepsPerFrame);
        while (accumulator >= dt) {
          step(1);
          accumulator -= dt;
        }
        frame(elapsed);
        scene.render();
      });
    },
  };
}
