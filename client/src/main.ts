import { Color3 } from '@babylonjs/core';
import { DEFAULT_GAME_MODE } from '@shared/GameModeConfig';
import { PlayerInput } from './camera/PlayerInput';
import { TrueFPSCamera } from './camera/TrueFPSCamera';
import { CombatEntity } from './chassis/CombatEntity';
import { DUMMY_SPAWNS, PLAYER_SPAWN, buildArena } from './core/Arena';
import { buildCourse } from './core/Course';
import { bootstrap } from './core/EngineBootstrap';
import { mountTunePanel } from './dev/TunePanel';
import { ArcReactorHud } from './magnetics/ArcReactorHud';
import { MagneticController } from './magnetics/MagneticController';
import { installDebugHarness, resetArena } from './sandbox/DebugHarness';

async function main(): Promise<void> {
  const runtime = await bootstrap(document.getElementById('app')!, DEFAULT_GAME_MODE);
  const { world, canvas } = runtime;
  buildArena(world);
  buildCourse(world);
  if (import.meta.env.DEV) mountTunePanel(world.config);

  const player = new CombatEntity(world, {
    id: 'player', team: 0, spawn: PLAYER_SPAWN, yaw: 0, accent: new Color3(0.2, 0.45, 0.75), armed: true,
  });
  DUMMY_SPAWNS.forEach((spawn, i) => {
    new CombatEntity(world, { id: `dummy${i + 1}`, team: 1, spawn, yaw: Math.PI, accent: new Color3(0.7, 0.22, 0.18) });
  });

  const view = new TrueFPSCamera(world, player);
  const magnet = new MagneticController(world, player, () => view.aim());
  const input = new PlayerInput(canvas, world, player, view, magnet);
  const deps = { runtime, player, view, input, magnet };
  installDebugHarness(deps);
  resetArena(deps);
  const hud = new ArcReactorHud(world.scene);

  runtime.start(
    (dt) => {
      input.fixedUpdate();
      for (const e of world.entities) e.fixedUpdate(dt);
      magnet.fixedUpdate(dt);
    },
    (dt) => {
      view.update(dt);
      const d = player.debuffs;
      const weapon = player.weapon;
      hud.update({
        energy: magnet.energy.fraction,
        canActivate: magnet.energy.canActivate,
        health: player.health,
        status: [
          `${runtime.backend}  ${Math.round(runtime.engine.getFps())} fps  ${view.mode}  debris ${world.debris.size}`,
          `${player.motion.state}  ${player.motion.speed.toFixed(1)} m/s`,
          weapon
            ? `rifle ${weapon.reloadRemaining > 0 ? `reloading ${weapon.reloadRemaining.toFixed(1)}s` : weapon.ammo}`
            : 'no weapon',
          !player.alive ? 'DEAD - respawning' : '',
          d.slowReload ? 'ONE ARM: slow reload' : '',
          d.weaponsDisabled ? 'NO ARMS: weapons disabled' : '',
          d.legCount === 1 ? 'ONE LEG: limping' : '',
          d.forcedProne ? 'NO LEGS: crawling' : '',
          magnet.lastEvent,
        ].filter(Boolean),
      });
    },
  );
}

main().catch((error) => {
  console.error(error);
  const box = document.createElement('pre');
  box.style.cssText = 'color:#ff8a80;font:16px monospace;padding:16px;white-space:pre-wrap';
  box.textContent = `Failed to start: ${error}\n\nIf this mentions WebGL/WebGPU: enable hardware acceleration in chrome://settings/system, then check chrome://gpu.`;
  document.body.replaceChildren(box);
});
