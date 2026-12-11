import { Vector3 } from '@babylonjs/core';
import { LimbBit, PartState, isPlate } from '@shared/contracts';
import type { CombatEntity } from '../chassis/CombatEntity';
import type { World } from '../core/World';
import type { MagneticController } from '../magnetics/MagneticController';
import type { TrueFPSCamera } from './TrueFPSCamera';

/** Keyboard/mouse driver: writes the entity's intent and fires the test rifle. */
export class PlayerInput {
  private keys = new Set<string>();
  private triggerHeld = false;
  private readonly world: World;
  private readonly player: CombatEntity;
  private readonly view: TrueFPSCamera;

  constructor(
    canvas: HTMLCanvasElement, world: World, player: CombatEntity, view: TrueFPSCamera, magnet: MagneticController,
  ) {
    this.world = world;
    this.player = player;
    this.view = view;
    const cfg = world.config.movement;

    canvas.addEventListener('mousedown', (e) => {
      if (document.pointerLockElement !== canvas) canvas.requestPointerLock();
      else if (e.button === 0) this.triggerHeld = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.triggerHeld = false;
    });
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== canvas) return;
      player.intent.yaw += e.movementX * cfg.mouseSensitivity;
      const pitch = player.intent.pitch + e.movementY * cfg.mouseSensitivity;
      player.intent.pitch = Math.max(-cfg.pitchLimit, Math.min(cfg.pitchLimit, pitch));
    });
    window.addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (e.code === 'Space') e.preventDefault();
      if (e.repeat) return;
      if (e.code === 'KeyF') magnet.press();
      if (e.code === 'KeyT') view.toggle();
      if (e.code === 'KeyR') player.weapon?.startReload(player.debuffs.reloadMultiplier);
      if (e.code === 'KeyV') player.kick();
      if (e.code === 'KeyG') player.dropWeapon();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'KeyF') magnet.release();
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.triggerHeld = false;
      magnet.release();
    });
  }

  fixedUpdate(): void {
    const axis = (pos: string, neg: string) => Number(this.keys.has(pos)) - Number(this.keys.has(neg));
    const intent = this.player.intent;
    intent.moveX = axis('KeyD', 'KeyA');
    intent.moveZ = axis('KeyW', 'KeyS');
    intent.sprint = this.keys.has('ShiftLeft');
    intent.jump = this.keys.has('Space');
    if (this.triggerHeld) this.fire();
  }

  fire(): void {
    const { player, world } = this;
    const rifle = player.weapon;
    if (!player.alive || !rifle || player.debuffs.weaponsDisabled) return;
    if (!rifle.tryFire(player.debuffs.reloadMultiplier)) return;
    const cfg = world.config.rifle;
    const { origin, direction } = this.view.aim();
    const hit = world.pick(origin, direction, cfg.range, player.id);
    if (!hit) return;
    world.effects.sparks(hit.point);
    world.effects.decal(hit.mesh, hit.point, hit.normal);

    const target = hit.tag.target;
    if (target?.body) {
      target.body.applyImpulse(direction.scale(cfg.hitImpulse), hit.point);
      return;
    }
    const victim = hit.tag.entityId ? world.entity(hit.tag.entityId) : undefined;
    const bit = hit.tag.bit as LimbBit | undefined;
    if (!victim?.alive || !bit || victim.chassis.part(bit).state !== PartState.ATTACHED) return;
    if (!isPlate(bit)) world.effects.gore(world.config.goreProfile, hit.point);
    victim.applyDamage({ amount: cfg.damage, bit, point: hit.point, knockback: Vector3.Zero(), sourceId: player.id });
  }
}
