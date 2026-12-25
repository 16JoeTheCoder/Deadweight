// Keyboard and mouse to one command per tick. Scripts write to the same command through `script`.
import { Btn, type Cmd } from '@shared/contracts';
import { clamp } from '@shared/math';
import { MOVE, WEAPONS } from '@shared/tuning';

const HOLD: Record<string, number> = {
  Space: Btn.JUMP, ShiftLeft: Btn.SPRINT, ShiftRight: Btn.SPRINT, KeyC: Btn.SLIDE, KeyE: Btn.GRAPPLE, KeyF: Btn.MAGNET, KeyV: Btn.KICK, KeyR: Btn.RELOAD,
};

export class Input {
  yaw = 0;
  pitch = 0;
  slot = 0;
  sensitivity = 0.0022;
  /** Multiplies mouse speed while aiming. */
  zoom = 1;
  /** When set, replaces the keyboard for automated tests. */
  script: Partial<Cmd> | null = null;
  onCamera = (): void => {};
  onFirstClick = (): void => {};
  onKey: (code: string) => boolean = () => false;
  private readonly keys = new Set<string>();
  private mouse = 0;
  /** Buttons tapped since the last tick, so quick presses are never lost. */
  private tapped = 0;
  private dragging = false;

  constructor(canvas: HTMLCanvasElement) {
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', () => {
      canvas.focus();
      this.onFirstClick();
      if (document.pointerLockElement !== canvas) {
        // Some embedded pages refuse the lock; dragging still turns the view there.
        try { void Promise.resolve(canvas.requestPointerLock()).catch(() => undefined); } catch { /* not supported */ }
      }
      this.dragging = true;
    });
    // mousedown also reports extra buttons pressed while one is held, which pointerdown does not.
    canvas.addEventListener('mousedown', (e) => { const b = e.button === 0 ? Btn.FIRE : e.button === 2 ? Btn.ADS : 0; this.mouse |= b; this.tapped |= b; });
    window.addEventListener('mouseup', (e) => { this.mouse &= ~(e.button === 0 ? Btn.FIRE : e.button === 2 ? Btn.ADS : 0); this.dragging = false; });
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== canvas && !this.dragging) return;
      const k = this.sensitivity * this.zoom;
      this.yaw += e.movementX * k;
      this.pitch = clamp(this.pitch + e.movementY * k, -MOVE.pitchLimit, MOVE.pitchLimit);
    });
    window.addEventListener('wheel', (e) => { if (e.target === canvas) this.slot = (this.slot + (e.deltaY > 0 ? 1 : WEAPONS.length - 1)) % WEAPONS.length; }, { passive: true });
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.code === 'Space' || e.code === 'Tab') e.preventDefault();
      if (e.repeat) return;
      if (this.onKey(e.code)) { e.preventDefault(); return; }
      this.keys.add(e.code);
      this.tapped |= HOLD[e.code] ?? 0;
      if (e.code === 'KeyT') this.onCamera();
      const n = Number(e.code.replace('Digit', '')) - 1;
      if (WEAPONS[n]) this.slot = n;
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.mouse = 0; });
  }

  fill(c: Cmd): void {
    const k = (code: string) => Number(this.keys.has(code));
    c.mx = k('KeyD') - k('KeyA');
    c.mz = k('KeyW') - k('KeyS');
    c.buttons = this.mouse | this.tapped;
    for (const code of this.keys) c.buttons |= HOLD[code] ?? 0;
    this.tapped = 0;
    c.slot = this.slot;
    if (this.script) {
      const { yaw, pitch, slot } = this.script;
      if (yaw !== undefined) this.yaw = yaw;
      if (pitch !== undefined) this.pitch = pitch;
      if (slot !== undefined) this.slot = slot;
      Object.assign(c, this.script);
    }
    c.yaw = this.yaw;
    c.pitch = this.pitch;
  }
}
