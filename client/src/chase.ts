// The view from behind the truck, and the one small dial that goes with it.
import type { Collider } from '@shared/collide';
import { clamp, wrapAngle } from '@shared/math';
import { newTrace } from '@shared/collide';
import { icon, type Icon } from './icons';

const tr = newTrace(), ease = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
/** How far behind, how high above, and how much further back at full speed; metres. */
const BACK = 6.9, UP = 2.15, MORE = 1.5, NEAR = 2.2;

/** Follows with a little lag: in a corner one sees the flank, in a drift where the truck goes and not where it points. */
export class Chase {
  /** 0 in the seat, 1 outside. */
  k = 0;
  private yaw = 0; private y = 0; private back = BACK; private rel = 0; private pitchWas = 0; private still = 0; private on = false;
  /** Seconds since the mouse last looked elsewhere. */
  looked(yaw: number, pitch: number, dt: number): number {
    if (Math.abs(wrapAngle(yaw - this.rel)) > 0.002 || Math.abs(pitch - this.pitchWas) > 0.002) this.still = 0; else this.still += dt;
    return this.still;
  }
  /** What the view was left at, so that only the mouse counts as looking. */
  left(yaw: number, pitch: number): void { this.rel = yaw; this.pitchWas = pitch; }
  /**
   * `n`: place and speed of the truck, `a` its axes, `yaw`/`pitch` where one looks. Moves `c`, which holds the eye in the seat, outwards by `k`.
   */
  update(want: boolean, dt: number, x: number, y: number, z: number, vx: number, vz: number, a: ArrayLike<number>, yaw: number, pitch: number, c: { x: number; y: number; z: number; yaw: number; pitch: number; roll: number }, col: Collider, skip: number, floor: (x: number, z: number) => number): number {
    this.k += ((want ? 1 : 0) - this.k) * ease(9, dt);
    if (this.k < 0.004 && !want) { this.k = 0; this.on = false; return 0; }
    if (want && this.k > 0.996) this.k = 1;
    const sp = Math.hypot(vx, vz), nose = Math.atan2(a[6], a[8]), slip = sp > 5 && vx * a[6] + vz * a[8] > 0 ? wrapAngle(Math.atan2(vx, vz) - nose) : 0;
    const to = yaw + clamp(slip, -0.8, 0.8) * 0.6 * clamp(1 - Math.abs(wrapAngle(yaw - nose)), 0, 1);
    if (!this.on) { this.on = true; this.yaw = to; this.y = y; this.back = BACK; }
    this.yaw += wrapAngle(to - this.yaw) * ease(7, dt);
    // Bumps shake the truck, not the one who watches it; but never let it out of the picture.
    this.y += (y - this.y) * ease(11, dt); this.y = clamp(this.y, y - 0.7, y + 0.7);
    const p = clamp(pitch * 0.75 + 0.14, -0.22, 1.15), cp = Math.cos(p), far = BACK + MORE * clamp(sp / 27, 0, 1), fy = this.y + UP * 0.62;
    const dx = -Math.sin(this.yaw) * cp * far, dy = Math.sin(p) * far + UP * 0.38, dz = -Math.cos(this.yaw) * cp * far, was = col.skip;
    col.skip = skip; col.sweep(x, fy, z, dx, dy, dz, 0.28, 0, tr); col.skip = was;
    // Something in the way: in at once, out again slowly.
    const free = tr.stuck ? NEAR / far : Math.max(NEAR / far, tr.t);
    this.back = free < this.back ? free : this.back + (free - this.back) * ease(3, dt);
    if (this.back > 1) this.back = free;
    const q = this.back, ox = x + dx * q, oz = z + dz * q, oy = Math.max(fy + dy * q, floor(ox, oz) + 0.55), k = this.k * this.k * (3 - 2 * this.k);
    c.x += (ox - c.x) * k; c.y += (oy - c.y) * k; c.z += (oz - c.z) * k;
    // Aim a little above the roof, wherever the camera had to go.
    const look = Math.atan2(oy - (fy + 0.35), Math.max(1.5, Math.hypot(ox - x, oz - z)));
    c.yaw += wrapAngle(this.yaw - c.yaw) * k; c.pitch += (look * 0.72 - c.pitch) * k; c.roll *= 1 - k;
    return this.k;
  }
}

export interface ChaseState {
  gear: string; kmh: number; /** Revs over their limit; past this it is time to shift. */ rev: number; due: boolean; fuel: number; cell: number; stall: boolean;
  /** Degrees the truck slides, signed, while it drifts; else 0. */ drift: number; lamps: readonly [Icon, string][]; driver: boolean;
  /** Optional Slice 17 truck noise level 0..100 for follow-camera HUD bar. */ noise?: number;
}
const R = 52, ARC = 0.72;
const ring = (r: number, k: string): string => `<circle class="${k}" cx="64" cy="64" r="${r}" transform="rotate(140 64 64)" pathLength="100" stroke-dasharray="0 100"/>`;
const part = (k: number): string => `${(clamp(k, 0, 1) * ARC * 100).toFixed(1)} 100`;

/** Revs round the outside, fuel and battery inside, gear and speed in the middle, the slide below, trouble above. */
export class ChaseHud {
  private readonly root = document.createElement('div');
  private readonly cache = new Map<string, string>();
  private readonly el: Record<string, SVGElement | HTMLElement> = {};
  constructor(parent: HTMLElement) {
    this.root.className = 'chase'; this.root.hidden = true;
    this.root.innerHTML = `<div class="lamps"></div><svg viewBox="0 0 128 128">${ring(R, 'back')}${ring(R, 'rev')}</svg><b class="gear"></b><span class="spd"></span><div class="skew" hidden><i></i><b></b></div><div class="cells">${icon('fuel')}<i class="bar f"><div></div></i>${icon('cell')}<i class="bar c"><div></div></i>${icon('horn')}<i class="bar n" title="Noise"><div></div></i></div>`;
    parent.append(this.root);
    for (const k of ['lamps', 'back', 'rev', 'gear', 'spd', 'skew', 'f', 'c', 'n']) this.el[k] = this.root.querySelector(`.${k}`)!;
    this.el.back.setAttribute('stroke-dasharray', part(1));
  }
  private set(k: string, v: string, f: () => void): void { if (this.cache.get(k) !== v) { this.cache.set(k, v); f(); } }
  update(s: ChaseState | null): void {
    this.set('on', String(!!s), () => { this.root.hidden = !s; });
    if (!s) return;
    const { el } = this;
    this.set('seat', String(s.driver), () => this.root.classList.toggle('mate', !s.driver));
    this.set('rev', `${part(s.rev)}/${s.due}`, () => { el.rev.setAttribute('stroke-dasharray', part(s.rev)); el.rev.classList.toggle('due', s.due); });
    this.set('gear', `${s.gear}/${s.stall}`, () => { el.gear.textContent = s.gear; el.gear.classList.toggle('bad', s.stall); });
    this.set('spd', String(s.kmh), () => { el.spd.textContent = String(s.kmh); });
    for (const [k, v] of [['f', s.fuel], ['c', s.cell]] as const) this.set(k, v.toFixed(2), () => { (el[k].firstElementChild as HTMLElement).style.transform = `scaleX(${clamp(v, 0, 1).toFixed(2)})`; el[k].classList.toggle('low', v < 0.18); });
    const nz = clamp((s.noise ?? 0) / 100, 0, 1);
    this.set('n', nz.toFixed(2), () => { (el.n.firstElementChild as HTMLElement).style.transform = `scaleX(${nz.toFixed(2)})`; el.n.classList.toggle('low', nz > 0.72); });
    this.set('slide', s.drift.toFixed(0), () => { (el.skew as HTMLElement).hidden = !s.drift; (el.skew.firstElementChild as HTMLElement).style.transform = `rotate(${s.drift.toFixed(0)}deg)`; el.skew.lastElementChild!.textContent = `${Math.abs(s.drift).toFixed(0)}°`; });
    this.set('lamps', s.lamps.join('|'), () => { el.lamps.innerHTML = s.lamps.map(([i, how]) => icon(i, how)).join(''); });
  }
}
