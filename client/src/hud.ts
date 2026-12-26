// Plain DOM heads-up display. Values are written only when they change.
import { LIMB_NAMES } from '@shared/contracts';
import { ACTIONS, ACTION_LIST, keyName, settings } from './settings';
import { partState } from '@shared/player';
import { MAGNET, type WeaponDef } from '@shared/tuning';

const SHAPES: Record<string, string> = {
  HEAD: 'M24 2h10v13H24z', TORSO: 'M19 17h20v32H19z', ARM_L: 'M10 18h7v32h-7z', ARM_R: 'M41 18h7v32h-7z', LEG_L: 'M19 51h9v45h-9z', LEG_R: 'M30 51h9v45h-9z',
  PLATE_SH_L: 'M8 16h10v9H8z', PLATE_SH_R: 'M40 16h10v9H40z', PLATE_CHEST: 'M21 20h16v15H21z', PLATE_BACK: 'M22 37h14v5H22z', PLATE_ARM_L: 'M9 34h9v11H9z', PLATE_ARM_R: 'M40 34h9v11h-9z',
};
export class Hud {
  private readonly el: Record<string, HTMLElement> = {};
  private readonly limbs: SVGPathElement[];
  private readonly cache = new Map<string, string>();
  private markT = 0; private hurtT = 0; private fromT = 0;
  showInfo = false;

  constructor(root: HTMLElement) {
    root.innerHTML = `<div class="scope" hidden><svg viewBox="-100 -100 200 200" fill="none"><g stroke="#fffc"><path stroke-width="1.5" d="M-100 0H-8M8 0H100M0 8V100M0 -100V-8M-36 -3V3M-27 -2V2M-18 -3V3M18 -3V3M27 -2V2M36 -3V3M-3 18H3M-2 27H2M-3 36H3"/><path stroke-width="3.6" d="M-100 0H-46M46 0H100M0 46V100M0 -100V-46"/></g><g stroke="#000"><path stroke-width=".8" d="M-100 0H-8M8 0H100M0 8V100M0 -100V-8M-36 -3V3M-27 -2V2M-18 -3V3M18 -3V3M27 -2V2M36 -3V3M-3 18H3M-2 27H2M-3 36H3"/><path stroke-width="2.8" d="M-100 0H-46M46 0H100M0 46V100M0 -100V-46"/></g><path stroke="#fff" stroke-width="1.9" d="M-5 0H5M0 -5V5"/><path stroke="#f0200f" stroke-width="1.2" d="M-4.7 0H4.7M0 -4.7V4.7"/></svg></div><div class="dot" hidden></div><div class="worn"></div><div class="hurt"></div><div class="from"></div><div class="cross"><i></i><i></i><i></i><i></i><i></i></div>
      <svg class="mark" viewBox="-13 -13 26 26" stroke="currentColor" stroke-width="2.4"><path d="M-11-11l6 6M11-11l-6 6M-11 11l6-6M11 11l-6-6"/></svg>
      <div class="hook" hidden></div><div class="blocked" hidden></div><div class="yard" hidden><span>Speed</span><b></b><span>Rope</span><b></b><span>Target</span><b></b></div><div class="ammo"><b></b><br><span></span></div>
      <div class="vitals"><svg viewBox="4 0 50 98">${LIMB_NAMES.map((n) => `<path d="${SHAPES[n]}" fill="${n.startsWith('PLATE') ? '#b08a4e' : '#f0e2c4'}" stroke="#2a1f12"/>`).join('')}</svg>
      <div><div class="body"></div><div>Pull charge</div><div class="bar pull"><div></div></div></div></div>
      <div class="msg"></div><div class="note"></div><div class="ask"></div><div class="info"></div><div class="help" hidden></div>`;
    for (const c of ['scope', 'dot', 'hurt', 'from', 'cross', 'mark', 'hook', 'blocked', 'yard', 'ammo', 'msg', 'note', 'ask', 'info', 'help', 'body', 'worn', 'pull']) this.el[c] = root.querySelector(`.${c}`)!;
    this.limbs = [...root.querySelectorAll<SVGPathElement>('.vitals path')];
  }
  private set(key: string, value: string, apply: (v: string) => void): void {
    if (this.cache.get(key) === value) return;
    this.cache.set(key, value);
    apply(value);
  }
  toggleHelp(on: boolean = this.el.help.hidden === true): void {
    this.el.help.hidden = !on;
    this.showInfo = on;
    if (on) this.el.help.replaceChildren(...ACTION_LIST.flatMap((a) => [Object.assign(document.createElement('b'), { textContent: keyName(settings.binds[a]) }), Object.assign(document.createElement('span'), { textContent: ACTIONS[a][0] })]));
  }
  hit(kill: boolean): void { this.markT = kill ? 0.45 : 0.2; this.el.mark.classList.toggle('kill', kill); }
  hurt(angle: number): void { this.hurtT = 0.5; this.fromT = 1; this.el.from.style.transform = `rotate(${angle}rad)`; }
  hook(x: number, y: number, on: boolean, foe: boolean): void { this.pin('hook', x, y, on); if (on) this.set('foe', String(foe), () => this.el.hook.classList.toggle('foe', foe)); }
  /** Where a round will really stop when cover is in the way of the gun. */
  blocked(x: number, y: number, on: boolean): void { this.pin('blocked', x, y, on); }
  /** Crosshair brackets: the grapple has something to bite. */
  reach(on: boolean): void { this.set('reach', String(on), () => this.el.cross.classList.toggle('reach', on)); }
  /** Grapple yard numbers; empty strings hide them. */
  yard(speed: string, rope: string, target: string): void {
    this.set('yard', speed + rope + target, () => {
      this.el.yard.hidden = !speed;
      const b = this.el.yard.querySelectorAll('b');
      b[0].textContent = speed; b[1].textContent = rope; b[2].textContent = target;
    });
  }
  private pin(k: string, x: number, y: number, on: boolean): void {
    this.set(`${k}On`, String(on), () => { this.el[k].hidden = !on; });
    if (on) this.set(k, `${x.toFixed(0)}px,${y.toFixed(0)}px`, () => { this.el[k].style.left = `${x}px`; this.el[k].style.top = `${y}px`; });
  }
  update(dt: number, s: { /** Two bits of damage per part, words for the body's worst trouble, and how far gone it is (0 to 1). */ parts: number; body: string; worn: number; charge: number; mask: number; ammo: number; gun: WeaponDef; /** Looking through a scope, or a red dot. */ scope: boolean; dot: boolean; busy: string; gap: number; aiming: boolean; message: string; note: string; /** What interact would do. */ ask: string; info: string }): void {
    this.markT -= dt; this.hurtT -= dt; this.fromT -= dt;
    const op = (k: string, v: number) => this.set(`o${k}`, Math.max(0, v).toFixed(2), (t) => { this.el[k].style.opacity = t; });
    op('mark', this.markT * 6); op('hurt', this.hurtT * 2); op('from', this.fromT * 1.5);
    op('cross', s.aiming ? 0 : 1);
    this.set('scope', String(s.scope), () => { this.el.scope.hidden = !s.scope; });
    this.set('dot', String(s.dot), () => { this.el.dot.hidden = !s.dot; });
    this.set('gap', s.gap.toFixed(0), () => {
      const g = s.gap, c = this.el.cross.children as unknown as HTMLElement[];
      c[0].style.left = `${-g - 9}px`; c[1].style.left = `${g}px`; c[2].style.top = `${-g - 9}px`; c[3].style.top = `${g}px`;
    });
    this.set('ammo', `${s.ammo}/${s.gun.name}${s.gun.mag}/${s.busy}`, () => {
      const [b, , t] = this.el.ammo.children as unknown as HTMLElement[], w = s.gun;
      b.textContent = String(s.ammo);
      b.className = s.ammo <= w.mag * 0.25 ? 'low' : '';
      t.textContent = s.busy || `${w.name}, ${w.mag} rounds`;
    });
    this.set('body', s.body, (v) => { this.el.body.textContent = v; });
    this.set('worn', s.worn.toFixed(2), (v) => { this.el.worn.style.opacity = v; });
    this.set('parts', String(s.parts), () => this.limbs.forEach((p, i) => { p.dataset.hurt = String(partState(s.parts, i)); }));
    this.set('pull', (s.charge / MAGNET.charge).toFixed(2), (v) => { (this.el.pull.firstChild as HTMLElement).style.transform = `scaleX(${v})`; });
    this.set('mask', String(s.mask), () => this.limbs.forEach((p, i) => p.classList.toggle('off', !(s.mask & (1 << i)))));
    this.set('msg', s.message, (v) => { this.el.msg.textContent = v; });
    this.set('ask', s.ask, (v) => { this.el.ask.textContent = v; });
    this.set('note', s.note, (v) => { this.el.note.textContent = v; });
    this.set('info', this.showInfo ? s.info : '', (v) => { this.el.info.textContent = v; });
  }
}
