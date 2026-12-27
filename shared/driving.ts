// From keys to what the wheel, pedals and gear lever do. The gear is always sent as the one that is wanted, so a lost packet loses no shift.
import type { Cmd } from './contracts.ts';
import { Gear, T, TRUCK, limitOf, rpmOf, speedOf, type TruckState } from './truck.ts';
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
  if (g < Gear.FIRST || g > Gear.TOP || s[T.SHIFT] > 0) return g;
  // A hurt engine runs out of revs sooner, so it is shifted sooner.
  const top = limitOf(s);
  if (s[T.CLUTCH] >= 0.9 && rpm > top * (eager ? 0.93 : 0.74 + 0.17 * s[T.GAS]) && g < Gear.TOP && s[T.GAS] > 0.05) return g + 1;
  // Down by what the wheels ask of the engine, as braking to a stop leaves the clutch open; and only if the lower gear will not scream.
  if (g > Gear.FIRST) { const road = (Math.max(0, speedOf(s)) / TRUCK.radius) * TRUCK.ratio[g] * (30 / Math.PI), lower = (road * TRUCK.ratio[g - 1]) / TRUCK.ratio[g]; if (road < top * (0.4 + 0.07 * s[T.GAS]) && lower < top * 0.86) return g - 1; }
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
