// Plain DOM heads-up display. Values are written only when they change.
import { figure } from './figure';
import { icon, safe, ULT_ICONS, type Icon } from './icons';
import { JobPanel } from './jobs';
import { WeldPanel } from './weld';
import { ACTIONS, ACTION_LIST, keyName, settings, type Action } from './settings';
import { LOW_POWER } from '@shared/contracts';
import { partState } from '@shared/player';
import { ULT_DEFS } from '@shared/ultimates';
import { MAGNET, type WeaponDef } from '@shared/tuning';

/** Where the key list says more than the settings do. */
const HELP: Partial<Record<Action, string>> = { interact: 'Interact: pick up, lend, plug in; hold to take a core, charge a friend, repair' };
/** Power cores marked at once. */
export const CORE_PINS = 6;

export class Hud {
  private readonly el: Record<string, HTMLElement> = {};
  private readonly limbs: SVGPathElement[];
  private readonly cache = new Map<string, string>();
  private markT = 0; private popT = 0; private killed = false; private hurtT = 0; private fromT = 0;
  /** Seconds the hint to shift up has gone unheeded, and seconds left of the word about the automatic box: said once. */
  private upT = 0; private gearWas = ''; private autoT = 0; private toldAuto = false;
  private readonly pins: HTMLElement[] = [];
  readonly jobs: JobPanel;
  readonly welder: WeldPanel;
  showInfo = false;

  constructor(root: HTMLElement) {
    root.innerHTML = `<div class="scope" hidden><svg viewBox="-100 -100 200 200" fill="none"><g stroke="#fffc"><path stroke-width="1.5" d="M-100 0H-8M8 0H100M0 8V100M0 -100V-8M-36 -3V3M-27 -2V2M-18 -3V3M18 -3V3M27 -2V2M36 -3V3M-3 18H3M-2 27H2M-3 36H3"/><path stroke-width="3.6" d="M-100 0H-46M46 0H100M0 46V100M0 -100V-46"/></g><g stroke="#000"><path stroke-width=".8" d="M-100 0H-8M8 0H100M0 8V100M0 -100V-8M-36 -3V3M-27 -2V2M-18 -3V3M18 -3V3M27 -2V2M36 -3V3M-3 18H3M-2 27H2M-3 36H3"/><path stroke-width="2.8" d="M-100 0H-46M46 0H100M0 46V100M0 -100V-46"/></g><path stroke="#fff" stroke-width="1.9" d="M-5 0H5M0 -5V5"/><path stroke="#f0200f" stroke-width="1.2" d="M-4.7 0H4.7M0 -4.7V4.7"/></svg></div><div class="dot" hidden></div><div class="worn"></div><div class="hurt"></div><div class="from"></div><div class="cross"><i></i><i></i><i></i><i></i><i></i></div>
      <svg class="mark" viewBox="-13 -13 26 26" stroke="currentColor" stroke-width="2.4"><path d="M-11-11l6 6M11-11l-6 6M-11 11l6-6M11 11l-6-6"/></svg>
      <div class="hook" hidden></div><div class="spot" hidden>${icon('cover')}</div><div class="blocked" hidden></div><div class="yard" hidden><span>Speed</span><b></b><span>Rope</span><b></b><span>Target</span><b></b></div><div class="ammo"><b></b><br><span></span></div>
      <div class="drive" hidden><div class="auto" hidden><kbd>Esc</kbd> automatic gears</div><div class="lamps"></div><div class="row"><span class="shift"></span><b class="gear"></b><span class="spd"><b>0</b><small>km/h</small></span></div><div class="fuel">${icon('fuel')}<i class="bar"><div></div></i></div><div class="fuel charge">${icon('cell')}<i class="bar"><div></div></i></div></div>
      <div class="vitals">${figure()}
      <div><div class="body"></div><div class="bar pull"><div></div></div></div></div>
      <div class="power" hidden><div class="tile"><span class="pico"></span><i class="wipe"></i><b class="secs"></b><span class="flat">${icon('battery')}</span></div><div class="cap"><kbd></kbd><span></span></div></div>
      <div class="wayback" hidden></div><div class="msg"></div><div class="note"></div><div class="ask"></div><div class="info"></div><div class="help" hidden></div>`;
    for (const c of ['scope', 'dot', 'hurt', 'from', 'cross', 'mark', 'hook', 'spot', 'blocked', 'yard', 'ammo', 'drive', 'lamps', 'gear', 'spd', 'fuel', 'msg', 'note', 'ask', 'info', 'help', 'body', 'worn', 'pull', 'auto', 'shift', 'power', 'tile', 'pico', 'secs', 'cap']) this.el[c] = root.querySelector(`.${c}`)!;
    this.limbs = [...root.querySelectorAll<SVGPathElement>('.vitals path')];
    for (let i = 0; i < CORE_PINS; i++) { const pin = Object.assign(document.createElement('div'), { className: 'core', hidden: true }); root.append(pin); this.pins.push(pin); }
    this.jobs = new JobPanel(root);
    this.welder = new WeldPanel(root);
  }
  private set(key: string, value: string, apply: (v: string) => void): void {
    if (this.cache.get(key) === value) return;
    this.cache.set(key, value);
    apply(value);
  }
  toggleHelp(on: boolean = this.el.help.hidden === true): void {
    this.el.help.hidden = !on;
    this.showInfo = on;
    if (!on) return;
    const d = settings.drive, rows: [string, string][] = [...ACTION_LIST.map((a): [string, string] => [keyName(settings.binds[a]), HELP[a] ?? ACTIONS[a][0]]), ['1 2 3 4', 'Answer while repairing'], [`${keyName(d.down)} ${keyName(d.up)}`, 'Driving: gear down, up']];
    this.el.help.replaceChildren(...rows.flatMap(([k, what]) => [Object.assign(document.createElement('b'), { textContent: k }), Object.assign(document.createElement('span'), { textContent: what })]));
  }
  /** A round of ours landed. Every one kicks the mark; a kill's colour is not painted over by the rounds behind it. */
  hit(kill: boolean): void {
    this.popT = 0.09;
    if (!kill && this.killed && this.markT > 0.15) return;
    this.killed = kill; this.markT = kill ? 0.45 : 0.2; this.el.mark.classList.toggle('kill', kill);
  }
  /** The ultimate in hand: its sign, the wait, what friends poured in (0 to 0.5), and whether the battery will stand it.
   *  `aim`: a spot is being painted (1: the key again fires it, 2: not there). */
  power(id: number, cd: number, feed: number, battery: number, aim = 0): void {
    const def = ULT_DEFS[id], el = this.el.power;
    this.set('powerId', String(def ? id : 0), () => {
      el.hidden = !def;
      if (!def) return;
      this.el.pico.innerHTML = icon(ULT_ICONS[id]);
    });
    if (!def) return;
    this.set('powerName', aim === 1 ? 'Fire' : aim === 2 ? 'Not here' : def.name, (v) => { this.el.cap.lastElementChild!.textContent = v; });
    this.set('powerKey', keyName(settings.binds.power), (v) => { this.el.cap.firstElementChild!.textContent = v; });
    const low = battery - def.cost < LOW_POWER;
    this.set('powerState', cd > 0 ? 'wait' : low ? 'low' : aim === 1 ? 'aim' : aim === 2 ? 'bad' : 'ready', (v) => { el.dataset.state = v; });
    this.set('powerLow', String(low), () => { el.classList.toggle('low', low); });
    this.set('cd', Math.min(1, cd / def.cooldown).toFixed(2), (v) => { this.el.tile.style.setProperty('--cd', v); });
    this.set('secs', cd > 0 ? String(Math.ceil(cd)) : '', (v) => { this.el.secs.textContent = v; });
    this.set('feed', Math.min(1, feed * 2).toFixed(2), (v) => { this.el.tile.style.setProperty('--feed', v); });
  }
  /** Which way the truck is, in radians to the right of where one looks, and how far; 0 metres hides it. */
  home(turn: number, far: number): void {
    const e = this.homeEl ??= document.querySelector<HTMLElement>('#hud .wayback')!;
    if (e.hidden === far > 0) e.hidden = !far;
    if (!far) return;
    this.set('homeFar', String(far), () => { e.innerHTML = `<i></i>${icon('road')}<b>${far} m</b>`; });
    const r = Math.min(innerWidth, innerHeight) * 0.36, x = Math.sin(turn) * r, y = -Math.cos(turn) * r * 0.8;
    this.set('homeAt', `translate(${x.toFixed(0)}px,${y.toFixed(0)}px)`, (v) => { e.style.transform = `${v} translate(-50%,-50%)`; });
    this.set('homeTurn', `${turn.toFixed(2)}rad`, (v) => { e.style.setProperty('--turn', v); });
  }
  private homeEl?: HTMLElement;
  /** A power core lying about, `far` metres off; `on` false hides the pin. */
  core(i: number, on: boolean, x = 0, y = 0, ult = 0, far = 0): void {
    const k = `core${i}`;
    if (this.pins[i].hidden === on) this.pins[i].hidden = !on;
    if (!on) return;
    // Out of the way of whatever is being aimed at.
    const mid = Math.abs(x - innerWidth / 2) < 50 && Math.abs(y - 36 - innerHeight / 2) < 50;
    this.set(`${k}Mid`, String(mid), () => { this.pins[i].classList.toggle('mid', mid); });
    this.set(`${k}Is`, `${ult}/${far}`, () => { this.pins[i].innerHTML = `${icon(ULT_ICONS[ult] ?? 'cell')}<b>${safe(`${far} m`)}</b>`; });
    this.set(k, `translate(${x.toFixed(0)}px,${y.toFixed(0)}px)`, (v) => { this.pins[i].style.transform = v; });
  }
  hurt(angle: number): void { this.hurtT = 0.5; this.fromT = 1; this.el.from.style.transform = `rotate(${angle}rad)`; }
  hook(x: number, y: number, on: boolean, foe: boolean): void { this.pin('hook', x, y, on); if (on) this.set('foe', String(foe), () => this.el.hook.classList.toggle('foe', foe)); }
  /** The cover a press would take. */
  cover(x: number, y: number, on: boolean, near: boolean): void { this.pin('spot', x, y, on); if (on) this.set('near', String(near), () => this.el.spot.classList.toggle('near', near)); }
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
  /** Seen from outside the truck has a dial of its own (chase.ts). */
  outside = false;
  update(dt: number, s: { /** Two bits of damage per part, words for the body's worst trouble, and how far gone it is (0 to 1). */ parts: number; body: string; worn: number; charge: number; mask: number; ammo: number; gun: WeaponDef; /** Looking through a scope, or a red dot. */ scope: boolean; dot: boolean; busy: string; gap: number; aiming: boolean; message: string; note: string; /** What interact would do, as markup made by the game. */ ask: string; askLow?: boolean; askDim?: boolean; drive?: { gear: string; kmh: number; fuel: number; cell: number; stall: boolean; /** Shift now: the revs are near the light, or the engine lugs. */ up: boolean; lug: boolean; hand: boolean; hot: boolean; oil: boolean; worn: boolean; flat: boolean; hurt: boolean; lamp?: 0 | 1 | 2; fault: Icon | null; soon: boolean } | null; info: string }): void {
    this.markT -= dt; this.hurtT -= dt; this.fromT -= dt;
    const op = (k: string, v: number) => this.set(`o${k}`, Math.max(0, v).toFixed(2), (t) => { this.el[k].style.opacity = t; });
    this.popT -= dt;
    this.set('pop', (1 + Math.max(0, this.popT) * (this.killed ? 7 : 4)).toFixed(2), (v) => { this.el.mark.style.scale = v; });
    op('mark', this.markT * 6); op('hurt', this.hurtT * 2); op('from', this.fromT * 1.5);
    op('cross', s.aiming || s.drive ? 0 : 1);
    this.set('scope', String(s.scope && !s.drive), () => { this.el.scope.hidden = !s.scope || !!s.drive; });
    this.set('dot', String(s.dot && !s.drive), () => { this.el.dot.hidden = !s.dot || !!s.drive; });
    this.set('gap', s.gap.toFixed(0), () => {
      const g = s.gap, c = this.el.cross.children as unknown as HTMLElement[];
      c[0].style.left = `${-g - 9}px`; c[1].style.left = `${g}px`; c[2].style.top = `${-g - 9}px`; c[3].style.top = `${g}px`;
    });
    this.set('driving', String(!!s.drive), () => { this.el.ammo.hidden = !!s.drive; this.el.drive.hidden = !s.drive; });
    this.set('outside', String(this.outside), () => this.el.drive.classList.toggle('away', this.outside));
    if (s.drive) {
      const d = s.drive, f = Math.max(0, Math.min(1, d.fuel));
      this.set('gear', `${d.gear}/${d.stall}/${d.up}`, () => { this.el.gear.textContent = d.gear; this.el.gear.className = `gear${d.stall ? ' bad' : d.up ? ' due' : ''}`; });
      const hint = d.up ? 'up' : d.lug ? 'down' : '';
      this.set('shift', hint && `${hint}/${keyName(settings.drive[hint])}`, () => { this.el.shift.innerHTML = hint ? `${icon(hint === 'up' ? 'shiftUp' : 'shiftDown')}<kbd>${safe(keyName(settings.drive[hint]))}</kbd>` : ''; });
      this.upT = d.up ? this.upT + dt : d.gear === this.gearWas ? this.upT : 0;
      this.gearWas = d.gear;
      if (this.upT > 4 && !this.toldAuto) { this.toldAuto = true; this.autoT = 8; }
      this.autoT -= dt;
      this.set('auto', String(this.autoT > 0 && !settings.autoGears), () => { this.el.auto.hidden = !(this.autoT > 0 && !settings.autoGears); });
      this.set('spd', String(d.kmh), (v) => { (this.el.spd.firstChild as HTMLElement).textContent = v; });
      this.set('fuel', `${f.toFixed(2)}/${f < 0.15}`, () => { this.el.fuel.classList.toggle('low', f < 0.15); (this.el.fuel.querySelector('.bar div') as HTMLElement).style.transform = `scaleX(${f.toFixed(2)})`; });
      const q = Math.max(0, Math.min(1, d.cell));
      this.set('cell', q.toFixed(2), () => { const e = this.el.drive.querySelector('.charge') as HTMLElement; e.classList.toggle('low', q < 0.2); (e.querySelector('.bar div') as HTMLElement).style.transform = `scaleX(${q.toFixed(2)})`; });
      const lamps: [boolean, Icon, boolean][] = [[!!d.fault, d.fault ?? 'fault', !d.soon], [d.stall, 'power', true], [d.hot, 'heat', true], [d.oil, 'oil', true], [d.hurt, 'repair', true], [!!d.lamp, 'lamp', d.lamp === 2], [d.worn, 'part', false], [d.flat, 'tyre', false], [d.hand, 'brake', false]];
      const lk = lamps.map(([on]) => Number(on)).join('') + (d.fault ?? '') + d.soon + (d.lamp ?? 0);
      this.set('lamps', lk, () => { this.el.lamps.innerHTML = lamps.filter(([on]) => on).map(([, i, bad], k) => icon(i, bad ? 'bad' : k === 0 && d.fault ? 'warn soon' : 'warn')).join(''); });
    } else this.set('ammo', `${s.ammo}/${s.gun.name}${s.gun.mag}/${s.busy}`, () => {
      const [b, , t] = this.el.ammo.children as unknown as HTMLElement[], w = s.gun;
      b.textContent = String(s.ammo);
      b.className = s.ammo <= w.mag * 0.25 ? 'low' : '';
      t.textContent = s.busy || w.name;
    });
    this.set('body', s.body, (v) => { this.el.body.textContent = v; });
    this.set('worn', s.worn.toFixed(2), (v) => { this.el.worn.style.opacity = v; });
    this.set('parts', String(s.parts), () => this.limbs.forEach((p, i) => { p.dataset.hurt = String(partState(s.parts, i)); }));
    this.set('pull', (s.charge / MAGNET.charge).toFixed(2), (v) => { (this.el.pull.firstChild as HTMLElement).style.transform = `scaleX(${v})`; });
    this.set('mask', String(s.mask), () => this.limbs.forEach((p, i) => p.classList.toggle('off', !(s.mask & (1 << i)))));
    this.set('msg', s.message, (v) => { this.el.msg.textContent = v; });
    this.set('ask', s.ask, (v) => { this.el.ask.innerHTML = v; });
    this.set('askLow', String(!!s.askLow), () => { this.el.ask.classList.toggle('low', !!s.askLow); });
    this.set('askDim', String(!!s.askDim), () => { this.el.ask.classList.toggle('dim', !!s.askDim); });
    this.set('note', s.note, (v) => { this.el.note.textContent = v; });
    this.set('info', this.showInfo ? s.info : '', (v) => { this.el.info.textContent = v; });
  }
}
