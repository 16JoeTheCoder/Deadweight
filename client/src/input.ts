// Keyboard and mouse to one command per tick, through the player's own key binds.
// Scripts write to the same command through `script`.
import { Btn, type Cmd } from '@shared/contracts';
import { DRIVE_LIST, Hands } from '@shared/driving';
import type { TruckState } from '@shared/truck';
import { clamp } from '@shared/math';
import { MOVE, WEAPONS } from '@shared/tuning';
import { ACTION_LIST, settings, type Action } from './settings';

const HOLD: Partial<Record<Action, number>> = {
  jump: Btn.JUMP, sprint: Btn.SPRINT, slide: Btn.SLIDE, grapple: Btn.GRAPPLE, magnet: Btn.MAGNET, kick: Btn.KICK, reload: Btn.RELOAD, fire: Btn.FIRE, aim: Btn.ADS, interact: Btn.USE, cover: Btn.COVER,
};
const LOOK = 0.0022;

export class Input {
  yaw = 0;
  pitch = 0;
  slot = 0;
  /** Multiplies mouse speed while aiming. */
  zoom = 1;
  /** False while a menu is up. */
  active = false;
  /** When set, replaces the keyboard for automated tests. */
  script: Partial<Cmd> | null = null;
  /** One-shot actions that are not part of the simulation. */
  onAction: (a: Action) => void = () => {};
  onKey: (code: string) => boolean = () => false;
  /** The browser released the mouse (Esc). */
  onRelease = (): void => {};
  readonly canvas: HTMLCanvasElement;
  /** While set, the mouse moves this instead of the view (the command wheel). */
  onMove: ((dx: number, dy: number) => void) | null = null;
  /** While set, so does the mouse wheel. */
  onScroll: ((by: number) => void) | null = null;
  onLetGo: (a: Action) => void = () => {};
  /** While set, the keys 1 to 4 answer a repair question and do nothing else; the gun stays as it is. */
  answer: ((choice: number) => void) | null = null;
  private readonly down = new Set<Action>();
  /** Buttons tapped since the last tick, so quick presses are never lost. */
  private tapped = 0;
  private dragging = false;
  /** The truck in these hands, while they are on a wheel. */
  private truck: TruckState | null = null;
  readonly hands = new Hands();
  /** Once per tick, before `fill`. */
  drive(s: TruckState | null): void { if (s && !this.truck) { this.hands.take(s); for (const a of this.down) for (const k of DRIVE_LIST) if (settings.drive[k] === settings.binds[a]) this.hands.down.add(k); } this.truck = s; }

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // mousedown also reports extra buttons pressed while one is held, which pointerdown does not.
    canvas.addEventListener('mousedown', (e) => {
      if (!this.active) return;
      e.preventDefault();
      canvas.focus();
      this.dragging = true;
      if (document.pointerLockElement !== canvas) this.lock();
      this.press(`Mouse${e.button}`);
    });
    window.addEventListener('mouseup', (e) => { this.release(`Mouse${e.button}`); this.dragging = false; });
    window.addEventListener('mousemove', (e) => {
      if (!this.active) return;
      if (this.onMove) { this.onMove(e.movementX, e.movementY); return; }
      if (document.pointerLockElement !== canvas && !this.dragging) return;
      const k = LOOK * settings.sensitivity * this.zoom;
      this.yaw += e.movementX * k;
      this.pitch = clamp(this.pitch + e.movementY * k, -MOVE.pitchLimit, MOVE.pitchLimit);
    });
    window.addEventListener('wheel', (e) => { if (this.active && this.onScroll) this.onScroll(Math.sign(e.deltaY)); else if (this.active && !this.answer && e.target === canvas) this.slot = (this.slot + (e.deltaY > 0 ? 1 : WEAPONS.length - 1)) % WEAPONS.length; }, { passive: true });
    window.addEventListener('keydown', (e) => {
      if (!this.active || e.target instanceof HTMLInputElement) return;
      if (['Space', 'Tab', 'AltLeft'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      if (this.onKey(e.code)) { e.preventDefault(); return; }
      this.press(e.code);
    });
    window.addEventListener('keyup', (e) => this.release(e.code));
    window.addEventListener('blur', () => this.clear());
    document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement !== canvas && this.active) this.onRelease(); });
  }
  /** Some embedded pages refuse the lock; dragging still turns the view there. */
  lock(): void { try { void Promise.resolve(this.canvas.requestPointerLock()).catch(() => undefined); } catch { /* not supported */ } }
  holding(a: Action): boolean { return this.down.has(a); }
  /** Everything let go at once, without doing what letting go would do. */
  onClear = (): void => {};
  clear(): void { this.onClear(); this.down.clear(); this.hands.down.clear(); this.tapped = 0; this.ops.length = 0; }

  private press(code: string): void {
    if (this.answer && /^Digit[1-5]$/.test(code)) { this.answer(Number(code[5]) - 1); return; }
    if (this.truck) for (const k of DRIVE_LIST) if (settings.drive[k] === code) { this.hands.press(k); return; }
    for (const a of ACTION_LIST) {
      if (settings.binds[a] !== code) continue;
      this.down.add(a);
      this.tapped |= HOLD[a] ?? 0;
      if (a === 'weapon1' || a === 'weapon2' || a === 'weapon3') { if (this.onMove) this.onAction(a); else this.slot = Number(a[6]) - 1; }
      else if (!HOLD[a] || a === 'interact' || a === 'magnet') this.onAction(a);
    }
  }
  private release(code: string): void { for (const k of DRIVE_LIST) if (settings.drive[k] === code) this.hands.down.delete(k); for (const a of this.down) if (settings.binds[a] === code) { this.down.delete(a); this.onLetGo(a); } }

  private readonly ops: number[] = [];
  /** Ask for something once: sent with the next command. */
  op(op: number, arg = 0): void { this.ops.push(op, arg); }

  fill(c: Cmd): void {
    c.op = this.ops.shift() ?? 0; c.opArg = this.ops.shift() ?? 0;
    const k = (a: Action) => Number(this.down.has(a));
    c.mx = k('right') - k('left');
    c.mz = k('forward') - k('back');
    c.buttons = this.tapped;
    for (const a of this.down) c.buttons |= HOLD[a] ?? 0;
    this.tapped = 0;
    c.slot = this.slot; c.drive = 0;
    if (this.truck && !(this.script && this.script.drive !== undefined)) this.hands.step(this.truck, settings.autoGears, c);
    if (this.script) {
      if (this.script.op) { c.op = this.script.op; c.opArg = this.script.opArg ?? 0; this.script = { ...this.script, op: 0 }; }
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
