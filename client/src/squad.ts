// Your squad on screen: the command wheel, who is with you and how they are, what people shout, and how the fight stands.
import { FIRETEAM, LIMB_NAMES, LimbBit, Op, allied, machine, type GameEvent } from '@shared/contracts';
import { Bark } from '@shared/ai';
import { Phase } from '@shared/skirmish';
import type { View } from '@shared/net';
import { figure } from './figure';
import { icon, safe, type Icon } from './icons';

/** Clockwise from the top: going there, fighting there, staying, and coming back. */
const ORDERS: [number, Icon, string][] = [
  [Op.ORDER_MOVE, 'move', 'Go'], [Op.ORDER_BREACH, 'breach', 'Breach'], [Op.ORDER_FLANK, 'flank', 'Flank'], [Op.ORDER_SUPPRESS, 'suppress', 'Suppress'],
  [Op.ORDER_FOLLOW, 'follow', 'Follow'], [Op.ORDER_RECOVER, 'recover', 'Recover'], [Op.ORDER_HOLD, 'hold', 'Hold'], [Op.ORDER_COVER, 'cover', 'Cover'],
];
/** Who an order is for. */
const WHO: Icon[] = ['follow', 'chassis', 'people'];
const MACHINES = ['Rook', 'Tin', 'Mortar', 'Hinge', 'Spare', 'Bolt', 'Shim', 'Washer', 'Cog', 'Rivet', 'Latch', 'Spring'], PEOPLE = ['Vega', 'Moss', 'Ibex', 'Dune', 'Finch', 'Crow'];
/** On the road the crew have names of their own, some of them earned. */
let crew: string[] = [];
export const nameCrew = (names: string[]): void => { crew = names; };
/** People at the controls of a machine, by body. */
let friends = new Map<number, string>();
export const nameFriends = (m: Map<number, string>): void => { friends = m; };
export const nameOf = (id: number, team: number): string => friends.get(id) ?? (machine(team) ? crew[id] ?? MACHINES[id % MACHINES.length] : PEOPLE[id % PEOPLE.length]);
const SHOUTS: Record<number, string> = {
  [Bark.CONTACT]: 'Contact!', [Bark.LOST]: 'Lost them', [Bark.RELOAD]: 'Reloading!', [Bark.HURT]: 'I am hit!', [Bark.MAN_DOWN]: 'Man down!', [Bark.COVER_ME]: 'Moving, cover me!', [Bark.FLANKING]: 'Going around the side!',
  [Bark.PINNING]: 'Keeping their heads down!', [Bark.FALLING_BACK]: 'Fall back!', [Bark.HOLDING]: 'Holding here', [Bark.PUSHING]: 'Push up!', [Bark.BAITING]: 'Let them come', [Bark.NOISE]: 'I heard something', [Bark.LEADER_DOWN]: 'The boss is down!',
  [Bark.ROGER]: 'On it', [Bark.ARRIVED]: 'In position', [Bark.CANNOT]: 'Cannot get there', [Bark.RECOVERING]: 'Getting my parts back', [Bark.GOT_ONE]: 'Got one', [Bark.HELPING]: 'Coming to you',
};
/** Three tempers, by body: sure of itself, never satisfied, and a man of few words. */
const TEMPER: Record<number, [string, string, string]> = {
  [Bark.CONTACT]: ['Oh good, visitors!', 'Of course. More of them', 'Contact'], [Bark.RELOAD]: ['Reloading. Miss me?', 'Empty again. Typical', 'Loading'], [Bark.HURT]: ['Barely felt that!', 'I liked that part', 'Hit'],
  [Bark.ROGER]: ['Easy', 'If I must', 'Yes'], [Bark.PUSHING]: ['Watch and learn!', 'This will end badly', 'Going'], [Bark.FALLING_BACK]: ['Just drawing them in!', 'Told you so', 'Back'], [Bark.RECOVERING]: ['Heads up. Literally', 'Always picking up after you', 'Got it'],
  [Bark.HOLDING]: ['Nobody gets past me', 'Fine, I will wait here', 'Holding'], [Bark.MAN_DOWN]: ['We can still win this!', 'And then there were fewer', 'Man down'], [Bark.NOISE]: ['Something wants to meet me', 'What now', 'Noise'],
};
const el = (cls: string, text = ''): HTMLElement => Object.assign(document.createElement('div'), { className: cls, textContent: text });

export class SquadHud {
  private readonly root = el('squad');
  private readonly wheel = el('wheel'); private readonly items: Element[]; private readonly who = el('who'); private readonly ring: Element[];
  private readonly list = el('mates'); private readonly talk = el('talk'); private readonly wave = el('wave'); private readonly goal = el('goal');
  private readonly rows = new Map<number, HTMLElement>();
  private readonly tags = new Map<number, HTMLElement>();
  private readonly lines: { el: HTMLElement; t: number }[] = [];
  private readonly cache = new Map<string, string>();
  open = false;
  private x = 0; private y = 0; private pick = 0; private group = 0;
  /** Where the last order pointed, and how long its marker still shows. */
  readonly mark = { x: 0, y: 0, z: 0, t: 0 };
  phase = -1; private count = 0; private left = 0; private timer = 0; private waves = 0;

  constructor(parent: HTMLElement) {
    // A ring of eight slices; the word shows only for the one you are on.
    const n = ORDERS.length, p = (r: number, a: number) => `${(Math.sin(a) * r).toFixed(1)} ${(-Math.cos(a) * r).toFixed(1)}`, wide = Math.PI / n - 0.03;
    this.wheel.innerHTML = `<svg viewBox="-170 -170 340 340">${ORDERS.map((_, i) => { const a = (i / n) * 2 * Math.PI; return `<path d="M${p(74, a - wide)}L${p(160, a - wide)}A160 160 0 0 1 ${p(160, a + wide)}L${p(74, a + wide)}A74 74 0 0 0 ${p(74, a - wide)}z"/>`; }).join('')}</svg>${ORDERS.map(([, i], k) => { const a = (k / n) * 2 * Math.PI; return `<span style="left:${(Math.sin(a) * 117).toFixed(0)}px;top:${(-Math.cos(a) * 117).toFixed(0)}px">${icon(i)}</span>`; }).join('')}`;
    this.ring = [...this.wheel.querySelectorAll('path')].filter((q) => q.parentElement!.parentElement === this.wheel);
    this.items = [...this.wheel.querySelectorAll('span')];
    this.wheel.append(this.who);
    this.wheel.hidden = true; this.goal.hidden = true;
    this.root.append(this.wheel, this.list, this.talk, this.wave, this.goal);
    parent.append(this.root);
  }
  private set(e: HTMLElement, key: string, v: string): void { if (this.cache.get(key) !== v) { this.cache.set(key, v); e.textContent = v; } }

  /** A new match. */
  reset(on: boolean): void {
    this.root.hidden = !on;
    this.close(); this.phase = -1; this.mark.t = 0; this.group = 0;
    for (const m of [this.rows, this.tags]) { for (const e of m.values()) e.remove(); m.clear(); }
    for (const l of this.lines) l.el.remove();
    this.lines.length = 0; this.cache.clear(); this.wave.textContent = ''; this.people = false;
  }
  get on(): boolean { return !this.root.hidden; }

  // ---------------------------------------------------------------- the wheel
  /** `people`: there is a fireteam to tell apart. */
  private people = false; private at = 0; private tapped = -9;
  show(now: number): void { this.open = true; this.at = now; this.x = this.y = 0; this.pick = -1; this.wheel.hidden = false; this.point(0, 0); }
  close(): void { this.open = false; this.wheel.hidden = true; }
  point(dx: number, dy: number): void {
    this.x += dx; this.y += dy;
    const l = Math.hypot(this.x, this.y), n = ORDERS.length;
    if (l > 90) { this.x *= 90 / l; this.y *= 90 / l; }
    if (dx || dy) this.pick = l < 18 ? this.pick : Math.round(((Math.atan2(this.x, -this.y) + 2 * Math.PI) % (2 * Math.PI)) / ((2 * Math.PI) / n)) % n;
    this.paint();
  }
  /** The mouse wheel goes round as well. */
  cycle(by: number): void { const n = ORDERS.length; this.pick = this.pick < 0 ? (by > 0 ? 0 : n - 1) : (this.pick + by + n) % n; this.x = this.y = 0; this.paint(); }
  private paint(): void {
    this.items.forEach((e, i) => e.classList.toggle('on', i === this.pick)); this.ring.forEach((e, i) => e.classList.toggle('on', i === this.pick));
    this.who.innerHTML = `<b>${this.pick < 0 ? 'Orders' : ORDERS[this.pick][2]}</b>${this.people ? `<div>${[1, 2, 0].map((g, i) => `<i class="${this.group === g ? 'on' : ''}">${icon(WHO[g])}<small>${i + 1}</small></i>`).join('')}</div>` : ''}`;
  }
  choose(group: number): void { this.group = group; this.paint(); }
  /** Let go: the order, or null when nothing was chosen. A quick tap sends them where you look (at an enemy: at him), a second one calls them back. */
  release(now: number, foe: boolean): { op: number; group: number; icon: Icon; text: string } | null {
    this.close();
    if (this.pick < 0) {
      if (now - this.at > 0.25) return null;
      const again = now - this.tapped < 0.7, op = again ? Op.ORDER_FOLLOW : foe ? Op.ORDER_SUPPRESS : Op.ORDER_MOVE;
      this.tapped = again ? -9 : now;
      this.pick = ORDERS.findIndex(([o]) => o === op);
    }
    const [op, i, text] = ORDERS[this.pick];
    return { op, group: this.people ? this.group : 0, icon: i, text };
  }

  // ---------------------------------------------------------------- news
  say(text: string, foe = false, sign?: Icon): void {
    const e = el(foe ? 'foe' : '', text);
    if (sign) e.innerHTML = icon(sign) + safe(text);
    this.talk.append(e);
    this.lines.push({ el: e, t: 4 });
    if (this.lines.length > 3) this.lines.shift()!.el.remove();
  }
  bark(e: GameEvent, v: View | undefined, team: number, far: number): void {
    const text = SHOUTS[e.bits];
    if (!text || !v) return;
    if (allied(v.team, team)) this.say(`${nameOf(v.id, v.team)}: ${TEMPER[e.bits]?.[v.id % 3] ?? text}`); else if (far < 35) this.say(`Enemy: ${text}`, true);
  }
  mode(e: GameEvent): void { this.phase = e.value; this.count = e.bits; this.left = e.other; this.timer = e.x; this.waves = e.y; }

  update(dt: number, remotes: Iterable<View>, team: number, at: (p: { x: number; y: number; z: number }) => { x: number; y: number } | null, far: (v: View) => number, dead: boolean, takeKey: string, resetKey: string): void {
    if (!this.on) return;
    for (let i = this.lines.length - 1; i >= 0; i--) { const l = this.lines[i]; if ((l.t -= dt) <= 0) { l.el.remove(); this.lines.splice(i, 1); } else if (l.t < 0.6) l.el.style.opacity = String(l.t / 0.6); }
    this.timer = Math.max(0, this.timer - dt);
    this.mark.t -= dt;
    let others = 0;
    for (const v of remotes) {
      if (!allied(v.team, team)) continue;
      let row = this.rows.get(v.id), tag = this.tags.get(v.id);
      const human = v.team === FIRETEAM;
      if (human) this.people = true;
      if (!row) { this.rows.set(v.id, row = el(human ? 'man' : 'bot')); row.innerHTML = `${human ? icon('people', 'figure') : figure()}<b></b>`; this.list.append(row); }
      if (!tag) { this.tags.set(v.id, tag = el(`tag ${human ? 'man' : 'bot'}`)); this.root.append(tag); }
      // How they are, on a little figure of each: no words needed.
      const name = nameOf(v.id, v.team), looks = `${v.mask}/${v.parts}/${v.alive}/${v.weak}/${v.disguise}/${friends.has(v.id)}`;
      if (this.cache.get(`r${v.id}`) !== looks) {
        this.cache.set(`r${v.id}`, looks);
        row.querySelectorAll<SVGElement>('[data-part]').forEach((q) => { const p = q.dataset.part as keyof typeof LimbBit, i = LIMB_NAMES.indexOf(p); q.classList.toggle('off', !(v.mask & LimbBit[p])); if (i < 6) q.dataset.hurt = String((v.parts >> (i * 2)) & 3); });
        row.classList.toggle('dead', !v.alive); row.classList.toggle('friend', friends.has(v.id)); tag.classList.toggle('friend', friends.has(v.id)); row.classList.toggle('weak', !!v.weak); row.classList.toggle('dressed', !!v.disguise);
        row.classList.toggle('hurt', human && Math.max((v.parts >> 2) & 3, v.parts & 3) > 1);
      }
      this.set(row.lastElementChild as HTMLElement, `n${v.id}`, name);
      if (v.alive && machine(v.team)) others++;
      const p = v.alive ? at({ x: v.x, y: v.y + v.height + 0.25, z: v.z }) : null, d = far(v);
      tag.hidden = !p;
      if (p) { this.set(tag, `t${v.id}`, d < 25 || friends.has(v.id) ? name : ''); tag.style.transform = `translate(${p.x.toFixed(0)}px,${p.y.toFixed(0)}px)`; }
    }
    const g = this.mark.t > 0 ? at(this.mark) : null;
    this.goal.hidden = !g;
    if (g) this.goal.style.transform = `translate(${g.x.toFixed(0)}px,${g.y.toFixed(0)}px)`;
    const t = Math.ceil(this.timer);
    const key = (k: string) => `<kbd>${safe(k)}</kbd>`, n = (i: Icon, v: string | number) => `${icon(i)}<b>${v}</b>`;
    const html = dead && this.phase < Phase.WON ? (others ? `${key(takeKey)}${n('chassis', 'Take over')}` : '') : this.phase === Phase.READY ? n('clock', t) : this.phase === Phase.FIGHT ? n('wave', `${this.count}/${this.waves}`) + n('foe', this.left) : this.phase === Phase.PAUSE ? n('wave', `${this.count}/${this.waves}`) + n('repair', t)
      : this.phase === Phase.WON ? `${n('finale', 'Held')}${key(resetKey)}${icon('again')}` : this.phase === Phase.LOST ? `${n('lost', `Wave ${this.count}`)}${key(resetKey)}${icon('again')}` : '';
    if (this.cache.get('wave') !== html) { this.cache.set('wave', html); this.wave.innerHTML = html; }
  }
}
