// The loader's and the gunner's side of the Thumper on screen: the rack, three pictures for the three beats and the ring that says when to let go;
// and the loader's key, which works the gun as long as there is something to load and opens the seat wheel when held on past it.
import { Seat } from '@shared/truck';
import { THUMPER, beatOf, hasThumper } from '@shared/thumper';
import type { TruckView } from '@shared/net';
import { icon, type Icon } from './icons';

const BEATS: readonly Icon[] = ['shell', 'ram', 'breech'];
/** Milliseconds the loader's key is held before the seat wheel opens after all. */
export const LOADER_WHEEL_MS = (THUMPER.off + 0.08) * 1000;

export class Loader {
  /** Seconds the key is down for this beat; seconds until the hand is free again. */
  held = 0; wait = 0;
  /** The key went down on the gun, not on the seat wheel. */
  on = false;
  private guess = 0; private guessT = 0;
  /** What is next, by what one has just done oneself if the server has not told yet. */
  beat(t: TruckView | null, seat: number, gunner: boolean): number {
    if (!t || t.dead || seat !== Seat.RIGHT || !hasThumper(t.kit)) return 0;
    const b = this.guessT > 0 ? this.guess : beatOf(t.shells, t.breech, Number(t.kick));
    return b === 3 && !gunner ? 0 : b;
  }
  /** One tick with the key down or up. */
  tick(down: boolean, dt: number, beat: number): void {
    if (this.guessT > 0) this.guessT -= dt;
    if (this.wait > 0) { this.wait -= dt; return; }
    if (down && this.on && beat) { this.held += dt; return; }
    const h = this.held;
    this.held = 0;
    if (h < THUMPER.tap || h >= THUMPER.off || !beat) return;
    this.wait = h < THUMPER.from || h > THUMPER.to ? THUMPER.late : THUMPER.gap;
    this.guess = beat === 3 ? 0 : beat + 1; this.guessT = 0.45;
  }
  clear(): void { this.held = this.wait = this.guessT = 0; this.on = false; }
}

export class ThumperHud {
  private readonly el = Object.assign(document.createElement('div'), { className: 'thump', hidden: true });
  private was = ''; private away = '';
  constructor(root: HTMLElement) { root.append(this.el); }
  /** `beat` 1 to 3 is next, 0 for none; `loads`: the ring is one's own. */
  update(t: TruckView | null, seat: number, l: Loader, beat: number, key: string): void {
    const loads = seat === Seat.RIGHT, on = !!t && !t.dead && (loads || seat === Seat.GUNNER) && hasThumper(t.kit);
    if (this.el.hidden === on) this.el.hidden = !on;
    // The gunner's own gun is out of reach: the rack tells what there is to fire.
    const away = on && !loads ? 'hidden' : '';
    if (away !== this.away) { this.away = away; (this.el.parentElement!.querySelector('.ammo') as HTMLElement).style.visibility = away; }
    if (!on) return;
    const now = beat || (loads ? 0 : beatOf(t.shells, t.breech, Number(t.kick))), u = loads ? Math.min(1, l.held / THUMPER.off) : 0, good = l.held >= THUMPER.from && l.held <= THUMPER.to, busy = l.wait > 0.1, hot = t.kick;
    const state = `${t.shells}${now}${loads}${u.toFixed(2)}${good}${busy}${hot}${key}`;
    if (state === this.was) return;
    this.was = state;
    const rack = Array.from({ length: THUMPER.rack }, (_, i) => `<i class="${i < t.shells ? 'full' : ''}">${icon('shell')}</i>`).join('');
    const beats = BEATS.map((b, i) => `<b class="${hot || now > i + 1 || (!now && t.breech > i) ? 'done' : now === i + 1 ? `next${good ? ' good' : ''}${busy ? ' busy' : ''}` : ''}">${now === i + 1 && loads ? `<svg viewBox="0 0 40 40"><circle class="zone" cx="20" cy="20" r="17.5" pathLength="100" stroke-dasharray="0 ${THUMPER.from * 100} ${(THUMPER.to - THUMPER.from) * 100} 100"/><circle class="run" cx="20" cy="20" r="17.5" pathLength="100" stroke-dasharray="${(u * 100).toFixed(0)} 100"/></svg>` : ''}${icon(b)}</b>`).join('');
    this.el.innerHTML = `<div class="beats${hot ? ' hot' : ''}">${loads && now ? `<kbd>${key}</kbd>` : ''}${beats}</div><div class="rack">${rack}</div>`;
  }
}
