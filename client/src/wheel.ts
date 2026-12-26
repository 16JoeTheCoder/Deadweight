// A ring of choices under the mouse: orders on Tab, your own body on Q. Hold, point, let go.
import { icon, safe, type Icon } from './icons';

export interface Slice { icon: Icon; text: string; /** Cannot be chosen now. */ off?: boolean; /** Opens another ring when pointed at for a moment. */ more?: Slice[] }

const el = (cls: string): HTMLElement => Object.assign(document.createElement('div'), { className: cls });
/** Seconds of pointing at a slice before its own ring opens. */
const DWELL = 0.22;

export class Wheel {
  private readonly root = el('wheel'); private readonly who = el('who');
  private items: Element[] = []; private ring: Element[] = [];
  private slices: Slice[] = []; private title = ''; private foot = '';
  private x = 0; private y = 0; private dwell = 0;
  open = false;
  pick = -1;
  /** The slice whose ring is up, or -1. */
  inner = -1;

  constructor(parent: HTMLElement) { this.root.hidden = true; parent.append(this.root); }

  show(slices: Slice[], title: string): void { this.open = true; this.root.hidden = false; this.inner = -1; this.fill(slices, title); }
  close(): void { this.open = false; this.root.hidden = true; }
  private fill(slices: Slice[], title: string): void {
    this.slices = slices; this.title = title; this.pick = -1; this.x = this.y = this.dwell = 0;
    const n = slices.length, p = (r: number, a: number) => `${(Math.sin(a) * r).toFixed(1)} ${(-Math.cos(a) * r).toFixed(1)}`, wide = Math.PI / n - 0.03;
    this.root.innerHTML = `<svg viewBox="-170 -170 340 340">${slices.map((_, i) => { const a = (i / n) * 2 * Math.PI, big = wide > Math.PI / 2 ? 1 : 0; return `<path d="M${p(74, a - wide)}L${p(160, a - wide)}A160 160 0 ${big} 1 ${p(160, a + wide)}L${p(74, a + wide)}A74 74 0 ${big} 0 ${p(74, a - wide)}z"/>`; }).join('')}</svg>${slices.map((s, k) => { const a = (k / n) * 2 * Math.PI; return `<span style="left:${(Math.sin(a) * 117).toFixed(0)}px;top:${(-Math.cos(a) * 117).toFixed(0)}px">${icon(s.icon)}</span>`; }).join('')}`;
    this.ring = [...this.root.querySelectorAll(':scope > svg > path')]; this.items = [...this.root.querySelectorAll('span')];
    slices.forEach((s, i) => { this.items[i].classList.toggle('off', !!s.off); this.ring[i].classList.toggle('off', !!s.off); });
    this.root.append(this.who);
    this.paint();
  }
  /** Something extra under the name of the choice. */
  note(html: string): void { if (html !== this.foot) { this.foot = html; this.paint(); } }
  point(dx: number, dy: number): void {
    this.x += dx; this.y += dy;
    const l = Math.hypot(this.x, this.y), n = this.slices.length;
    if (l > 90) { this.x *= 90 / l; this.y *= 90 / l; }
    if (l >= 18) this.choose(Math.round(((Math.atan2(this.x, -this.y) + 2 * Math.PI) % (2 * Math.PI)) / ((2 * Math.PI) / n)) % n);
  }
  /** The mouse wheel goes round as well. */
  cycle(by: number): void { const n = this.slices.length; this.x = this.y = 0; this.choose(this.pick < 0 ? (by > 0 ? 0 : n - 1) : (this.pick + by + n) % n); }
  private choose(i: number): void { if (i !== this.pick) { this.pick = i; this.dwell = 0; this.paint(); } }
  update(dt: number): void {
    const s = this.slices[this.pick];
    if (!this.open || !s?.more || (this.dwell += dt) < DWELL) return;
    this.inner = this.pick; this.fill(s.more, s.text);
  }
  private paint(): void {
    this.items.forEach((e, i) => e.classList.toggle('on', i === this.pick)); this.ring.forEach((e, i) => e.classList.toggle('on', i === this.pick));
    this.who.innerHTML = `<b>${safe(this.pick < 0 ? this.title : this.slices[this.pick].text)}</b>${this.foot}`;
  }
}
