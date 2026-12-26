// From keys to what the wheel, pedals and gear lever do. The gear is always sent as the one that is wanted, so a lost packet loses no shift.
import type { Cmd } from './contracts.ts';
import { Gear, T, TRUCK, rpmOf, speedOf, type TruckState } from './truck.ts';
import { DT } from './tuning.ts';

/** Keys of the driver's own table: they hold only behind the wheel and know nothing of the keys on foot. */
export const DRIVE_KEYS = {
  gas: ['Throttle; start the engine', 'KeyW'], brake: ['Brake; hold to reverse', 'KeyS'], left: ['Steer left', 'KeyA'], right: ['Steer right', 'KeyD'],
  down: ['Gear down', 'KeyQ'], up: ['Gear up', 'KeyE'], hand: ['Handbrake', 'Space'], overclock: ['Overclock boost', 'ShiftLeft'],
} as const;
export type DriveKey = keyof typeof DRIVE_KEYS;
export const DRIVE_LIST = Object.keys(DRIVE_KEYS) as DriveKey[];

/** Seconds of brake at a standstill until it means backwards, and until a gear the box refused is given up. */
const BACK_AFTER = 0.5, GIVE_UP = 0.35;
/** The gear a careful driver would be in now: up near the light, down before the engine lugs. */
export function gearFor(s: TruckState, eager = false): number {
  const g = s[T.GEAR], rpm = rpmOf(s);
  if (g < Gear.FIRST || g > Gear.TOP || s[T.SHIFT] > 0 || s[T.CLUTCH] < 0.9) return g;
  if (rpm > (eager ? 5500 : 4400 + 850 * s[T.GAS]) && g < Gear.TOP && s[T.GAS] > 0.05) return g + 1;
  // Down only if the lower gear will not scream.
  if (g > Gear.FIRST) { const lower = (rpm * TRUCK.ratio[g - 1]) / TRUCK.ratio[g]; if (rpm < 1900 + 600 * s[T.GAS] && lower < 4700) return g - 1; }
  return g;
}

export class Hands {
  readonly down = new Set<DriveKey>();
  /** The gear asked for. */
  want: number = Gear.N;
  private held = 0; private waited = 0;
  private up = 0;
  /** A new truck: whatever gear it is in. */
  take(s: TruckState): void { this.want = s[T.GEAR]; this.held = this.waited = this.up = 0; this.down.clear(); }
  press(k: DriveKey): void { this.down.add(k); if (k === 'up') this.up++; else if (k === 'down') this.up--; }
  /** Fills the command of one tick. */
  step(s: TruckState, auto: boolean, c: Cmd): void {
    const { down } = this, on = (k: DriveKey): number => Number(down.has(k)), slow = Math.abs(speedOf(s)) < 0.6, gas = on('gas'), brake = on('brake');
    c.mx = on('right') - on('left'); c.mz = gas - brake;
    if (this.want !== s[T.GEAR]) { if ((this.waited += DT) > GIVE_UP) this.want = s[T.GEAR]; } else this.waited = 0;
    if (this.up) { const g = this.want === Gear.BACK ? Gear.R : this.want; this.want = Math.max(Gear.R, Math.min(Gear.TOP, g + this.up)); this.up = this.waited = 0; }
    else if (gas && !brake && slow && (this.want === Gear.N || this.want === Gear.BACK)) this.want = Gear.FIRST;
    else if (auto && this.waited === 0) this.want = gearFor(s);
    // Standing with a foot on the brake means backwards after a moment; reverse chosen by hand stays as it is.
    this.held = brake && !gas && slow && this.want !== Gear.R && this.want !== Gear.BACK ? this.held + DT : 0;
    if (this.held > BACK_AFTER) { this.want = Gear.BACK; this.waited = this.held = 0; }
    c.drive = 16 | (on('hand') ? 8 : 0) | (on('overclock') ? 32 : 0) | this.want;
  }
}
