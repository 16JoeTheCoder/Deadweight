import { Vector3 } from '@babylonjs/core';
import { LimbBit, PLATE_BITS, PartState, limbName, type LimbName } from '@shared/contracts';
import type { PlayerInput } from '../camera/PlayerInput';
import type { TrueFPSCamera } from '../camera/TrueFPSCamera';
import type { CombatEntity } from '../chassis/CombatEntity';
import { Rifle } from '../chassis/Rifle';
import { RIFLE_SPAWNS, resetProps, spawnProp } from '../core/Arena';
import type { Runtime } from '../core/EngineBootstrap';
import type { MagneticController } from '../magnetics/MagneticController';

interface Deps {
  runtime: Runtime;
  player: CombatEntity;
  view: TrueFPSCamera;
  input: PlayerInput;
  magnet: MagneticController;
}

export function resetArena({ runtime, magnet }: Deps): void {
  const { world } = runtime;
  magnet.reset();
  for (const e of world.entities) e.respawn();
  for (const r of [...world.rifles]) if (r.body) r.dispose();
  world.effects.clearDecals();
  resetProps(world);
  for (const at of RIFLE_SPAWNS) new Rifle(world).drop(Vector3.Zero(), at);
}

export function installDebugHarness(deps: Deps): void {
  const { runtime, player, view, input, magnet } = deps;
  const { world } = runtime;

  const spawnCluster = () => {
    const forward = new Vector3(Math.sin(player.intent.yaw), 0, Math.cos(player.intent.yaw));
    const center = player.position.add(forward.scale(4));
    [0.4, 0.5, 0.6, 0.8, 1.0, 0.45].forEach((size, i) => {
      const at = center.add(new Vector3(((i % 3) - 1) * 1.1, 1 + Math.floor(i / 3) * 1.2, 0));
      spawnProp(world, at, size, Math.round(size ** 3 * 60));
    });
  };

  const severNextPlate = () => {
    const bit = PLATE_BITS.find((b) => player.chassis.part(b).state === PartState.ATTACHED);
    if (bit) player.sever(bit);
  };

  const takeHit = () =>
    player.applyDamage({ amount: 5, bit: LimbBit.TORSO, point: player.position.clone(), knockback: Vector3.Zero() });

  const keys: Record<string, () => void> = {
    F1: () => player.sever(LimbBit.ARM_L),
    F2: () => player.sever(LimbBit.ARM_R),
    F3: () => player.sever(LimbBit.LEG_L),
    F4: () => player.sever(LimbBit.LEG_R),
    F5: () => player.sever(LimbBit.HEAD),
    F6: severNextPlate,
    F7: spawnCluster,
    F8: () => resetArena(deps),
    KeyH: takeHit,
  };
  window.addEventListener('keydown', (e) => {
    const action = keys[e.code];
    if (!action) return;
    e.preventDefault();
    if (!e.repeat) action();
  });

  const entitySnapshot = (e: CombatEntity) => ({
    id: e.id,
    alive: e.alive,
    health: Math.round(e.health),
    attachedMask: e.chassis.attachedMask,
    missing: [...e.chassis.parts.values()]
      .filter((p) => p.state !== PartState.ATTACHED)
      .map((p) => `${limbName(p.bit)}:${p.state}`),
    position: e.position.asArray().map((n) => +n.toFixed(2)),
    weapon: e.weapon ? { ammo: e.weapon.ammo, reloading: +e.weapon.reloadRemaining.toFixed(2) } : null,
    debuffs: { ...e.debuffs },
  });

  const api = {
    snapshot: () => ({
      backend: runtime.backend,
      fps: Math.round(runtime.engine.getFps()),
      camera: view.mode,
      energy: +magnet.energy.current.toFixed(1),
      holdMode: magnet.holdMode,
      lastEvent: magnet.lastEvent,
      debris: world.debris.size,
      props: world.props.length,
      looseWeapons: world.rifles.filter((r) => r.body).map((r) => r.mesh.position.asArray().map((n) => +n.toFixed(2))),
      targets: world.targets.size,
      player: entitySnapshot(player),
      dummies: world.entities.filter((e) => e !== player).map(entitySnapshot),
    }),
    /** Live motion snapshot from PlayerMotor. */
    motion: () => ({ ...player.motion }),
    /** What the crosshair is on. */
    probe: () => {
      const { origin, direction } = view.aim();
      const hit = world.pick(origin, direction, world.config.rifle.range, player.id);
      return { origin: origin.asArray(), direction: direction.asArray(), mesh: hit?.mesh.name, point: hit?.point.asArray() };
    },
    sever: (name: LimbName, entityId = player.id) => world.entity(entityId)?.sever(LimbBit[name]),
    press: () => magnet.press(),
    release: () => magnet.release(),
    fire: () => input.fire(),
    kick: () => player.kick(),
    takeHit,
    spawnCluster,
    reset: () => resetArena(deps),
    look: (yaw: number, pitch = 0) => {
      Object.assign(player.intent, { yaw, pitch });
      view.update(0);
    },
    /** Run the sim forward without waiting for frames. */
    step: (seconds: number) => {
      runtime.step(Math.round(seconds * world.config.sim.fixedHz));
      view.update(seconds);
    },
  };
  (window as unknown as { __DW__: typeof api }).__DW__ = api;
}
