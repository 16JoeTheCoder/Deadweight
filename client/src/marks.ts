// Things pointed out to the whole team: a sign over an enemy, or on a place, for a few seconds.
import type { View } from '@shared/net';

const SECONDS = 5, MOST = 12;
interface Mark { el: HTMLElement; t: number; who: number; x: number; y: number; z: number }

export class Marks {
  private readonly all: Mark[] = [];
  private readonly parent: HTMLElement;
  constructor(parent: HTMLElement) { this.parent = parent; }
  move(dx: number, dz: number): void { for (const m of this.all) { m.x += dx; m.z += dz; } }
  clear(): void { for (const m of this.all) m.el.remove(); this.all.length = 0; }
  /** `who`: an enemy's id, or 255 for a place. */
  add(who: number, x: number, y: number, z: number): void {
    let m = who < 255 ? this.all.find((q) => q.who === who) : undefined;
    if (!m) {
      if (this.all.length >= MOST) this.all.shift()!.el.remove();
      const el = document.createElement('div');
      el.className = who < 255 ? 'sign foe' : 'sign';
      this.parent.append(el);
      this.all.push(m = { el, t: 0, who, x, y, z });
    }
    m.t = SECONDS; m.x = x; m.y = y; m.z = z;
  }
  update(dt: number, view: (id: number) => View | undefined, at: (p: { x: number; y: number; z: number }) => { x: number; y: number } | null): void {
    for (let i = this.all.length - 1; i >= 0; i--) {
      const m = this.all[i], v = m.who < 255 ? view(m.who) : undefined;
      if ((m.t -= dt) <= 0 || (v && (!v.alive || !v.present))) { m.el.remove(); this.all.splice(i, 1); continue; }
      if (v) { m.x = v.x; m.y = v.y + v.height + 0.35; m.z = v.z; }
      const p = at(m);
      m.el.hidden = !p;
      if (p) { m.el.style.transform = `translate(${p.x.toFixed(0)}px,${p.y.toFixed(0)}px) rotate(45deg)`; m.el.style.opacity = String(Math.min(1, m.t)); }
    }
  }
}
