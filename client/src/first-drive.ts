// Shows the tips of a player's first road (shared/first-drive.ts), and remembers in this browser that they have had it.
import { Move, placeOf } from '@shared/contracts';
import { CHUNK } from '@shared/frame';
import { Fault } from '@shared/fault-kinds';
import { FirstDrive, type Drive1, type Tip, type TipKey } from '@shared/first-drive';
import { roadblocksOf } from '@shared/gen/roadblock-plan';
import type { Highway } from '@shared/gen/highway';
import { HULK } from '@shared/truck';
import { TRUCK_POSE as P, type ClientSession } from '@shared/net';
import { isTowed } from '@shared/tow';
import { Up, power } from '@shared/upgrades';
import { safe } from './icons';
import { keyName, save, settings } from './settings';

/** Module number of the Thumper. */
const THUMPER = 29;
const key = (k: TipKey): string => (k === 'up' || k === 'down' ? keyName(settings.drive[k]) : k ? keyName(settings.binds[k]) : '');

export class Coach {
  private readonly el = Object.assign(document.createElement('div'), { className: 'tip', hidden: true });
  private readonly drive = new FirstDrive();
  private readonly road: Highway;
  private readonly d: Drive1 = { at: 0, dead: true, seat: -1, speed: 0, gear: 1, autoGears: false, wheel: false, flares: 0, night: false, lights: false, lit: false, thumper: false, warn: false, fault: false, bonnet: false, towed: false, block: -1 };
  private tip: Tip | null = null;
  constructor(root: HTMLElement, road: Highway) { this.road = road; root.append(this.el); }
  get over(): boolean { return this.drive.over; }
  skip(): void { this.drive.over = true; settings.firstDrive = true; save(); this.el.hidden = true; }
  update(s: ClientSession, wheel: boolean, night: number, dt: number): void {
    const { d, drive } = this, me = s.s, t = s.truck ?? s.trucks.find((q) => q.present && q.kind < 4) ?? null;
    if (drive.over || !t) return;
    d.at = t.now[P.X + 2] + s.originZ * CHUNK; d.dead = this.road.dead; d.seat = me.move === Move.SEAT && s.truck ? placeOf(me.seat) : -1;
    d.speed = Math.hypot(t.now[P.VX], t.now[P.VX + 2]); d.gear = t.gear; d.autoGears = settings.autoGears; d.wheel = wheel; d.flares = t.flares; d.night = night > 0.4;
    d.lights = power(t.kit, Up.LIGHTS) > 0; d.lit = t.search; d.thumper = power(t.kit, THUMPER) > 0;
    d.warn = !!t.fault && !!t.warn; d.fault = !!t.fault; d.bonnet = t.fault === Fault.BONNET && !t.warn; d.towed = isTowed(me.rwho);
    d.block = -1;
    // Closed only when the wrecks are really there.
    if (s.trucks.some((q) => q.present && q.kind === HULK)) for (const b of roadblocksOf(this.road)) if (b.z > d.at && b.z - d.at < 460) { d.block = b.z - d.at; break; }
    const tip = drive.step(d, dt);
    if (tip !== this.tip) {
      this.tip = tip; this.el.hidden = !tip;
      if (tip) this.el.innerHTML = `${tip.keys.map((k) => `<kbd>${safe(key(k))}</kbd>`).join('')}<b>${safe(tip.text)}</b>`;
      // Three heard is a first drive had, whether or not they stay for the rest.
      if (drive.told.size >= 3 && !settings.firstDrive) { settings.firstDrive = true; save(); }
    }
    if (drive.over && !settings.firstDrive) { settings.firstDrive = true; save(); }
  }
  dispose(): void { this.el.remove(); }
}
