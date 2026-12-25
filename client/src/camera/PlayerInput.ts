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
  /** A Space press seen since the last fixed step, so a quick tap is never lost between steps. */
  private jumpLatched = false;
  /** Mouse button held without pointer lock: drag to look. */
  private dragging = false;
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

    canvas.addEventListener('pointerdown', (e) => {
      // Fire even if the browser refuses pointer lock (embedded webviews); lock is a bonus.
      if (document.pointerLockElement !== canvas) {
        try {
          void Promise.resolve(canvas.requestPointerLock()).catch(() => undefined);
        } catch {
          /* lock unsupported: drag-to-look fallback below */
        }
      }
      if (e.button === 0) this.triggerHeld = true;
      this.dragging = true;
      canvas.tabIndex = 0;
      canvas.focus();
    });
    window.addEventListener('pointerup', (e) => {
      if (e.button === 0) {
        this.triggerHeld = false;
        this.dragging = false;
      }
    });
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== canvas && !this.dragging) return;
      player.intent.yaw += e.movementX * cfg.mouseSensitivity;
      const pitch = player.intent.pitch + e.movementY * cfg.mouseSensitivity;
      player.intent.pitch = Math.max(-cfg.pitchLimit, Math.min(cfg.pitchLimit, pitch));
    });
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      this.keys.add(e.code);
      if (e.code === 'Space') {
        e.preventDefault();
        this.jumpLatched = true;
      }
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
    intent.sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    intent.jump = this.keys.has('Space') || this.jumpLatched;
    this.jumpLatched = false;
    intent.slide = this.keys.has('ControlLeft') || this.keys.has('KeyC');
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
