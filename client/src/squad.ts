// Your squad on screen: the command wheel, who is with you and how they are, what people shout, and how the fight stands.
import { FIRETEAM, FULL_BODY_MASK, LIMB_NAMES, LimbBit, Op, allied, machine, type GameEvent } from '@shared/contracts';
import { Bark } from '@shared/ai';
import { Phase } from '@shared/skirmish';
import type { View } from '@shared/net';

/** Clockwise from the top. */
const ORDERS: [number, string, string][] = [
  [Op.ORDER_MOVE, 'Move there', 'Moving'], [Op.ORDER_COVER, 'Take cover there', 'Taking cover'], [Op.ORDER_SUPPRESS, 'Suppress', 'Suppressing'], [Op.ORDER_FLANK, 'Flank', 'Flanking'],
  [Op.ORDER_BREACH, 'Breach', 'Breaching'], [Op.ORDER_GRAPPLE, 'Get up there', 'Going up'], [Op.ORDER_RECOVER, 'Recover parts', 'Recovering parts'], [Op.ORDER_REGROUP, 'Regroup on me', 'Regrouping'],
  [Op.ORDER_FOLLOW, 'Follow me', 'Following'], [Op.ORDER_HOLD, 'Hold', 'Holding'],
];
const GROUPS = ['All', 'Machines', 'Fireteam'];
const MACHINES = ['Rook', 'Tin', 'Mortar', 'Hinge', 'Spare', 'Bolt'], PEOPLE = ['Vega', 'Moss', 'Ibex', 'Dune', 'Finch', 'Crow'];
export const nameOf = (id: number, team: number): string => (machine(team) ? MACHINES : PEOPLE)[id % 6];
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
  private readonly wheel = el('wheel'); private readonly items: HTMLElement[]; private readonly who = el('who');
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
    this.items = ORDERS.map(([, text], i) => { const d = el('', text), a = (i / ORDERS.length) * 2 * Math.PI; d.style.left = `${Math.sin(a) * 210}px`; d.style.top = `${-Math.cos(a) * 150}px`; return d; });
    this.wheel.append(this.who, ...this.items);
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
    this.lines.length = 0; this.cache.clear(); this.wave.textContent = '';
  }
  get on(): boolean { return !this.root.hidden; }

  // ---------------------------------------------------------------- the wheel
  show(): void { this.open = true; this.x = this.y = 0; this.wheel.hidden = false; this.point(0, 0); }
  close(): void { this.open = false; this.wheel.hidden = true; }
  point(dx: number, dy: number): void {
    this.x += dx; this.y += dy;
    const l = Math.hypot(this.x, this.y);
    if (l > 120) { this.x *= 120 / l; this.y *= 120 / l; }
    const n = ORDERS.length, was = this.pick;
    this.pick = l < 24 ? -1 : Math.round(((Math.atan2(this.x, -this.y) + 2 * Math.PI) % (2 * Math.PI)) / ((2 * Math.PI) / n)) % n;
    if (was !== this.pick || dx === 0) this.items.forEach((e, i) => e.classList.toggle('on', i === this.pick));
    this.who.textContent = `${GROUPS[this.group]}\n${this.pick < 0 ? 'Move the mouse to choose' : ORDERS[this.pick][1]}\n1 machines  2 fireteam  3 all`;
  }
  choose(group: number): void { this.group = group; this.point(0, 0); }
  /** Let go: the order, or null when nothing was chosen. */
  release(): { op: number; group: number; text: string } | null {
    this.close();
    if (this.pick < 0) return null;
    const [op, , text] = ORDERS[this.pick];
    return { op, group: this.group, text: `${GROUPS[this.group]}: ${text.toLowerCase()}` };
  }

  // ---------------------------------------------------------------- news
  say(text: string, foe = false): void {
    const e = el(foe ? 'foe' : '', text);
    this.talk.append(e);
    this.lines.push({ el: e, t: 4 });
    if (this.lines.length > 5) this.lines.shift()!.el.remove();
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
      if (!row) { this.rows.set(v.id, row = el(v.team === FIRETEAM ? 'man' : 'bot')); this.list.append(row); }
      if (!tag) { this.tags.set(v.id, tag = el(`tag ${v.team === FIRETEAM ? 'man' : 'bot'}`)); this.root.append(tag); }
      const name = nameOf(v.id, v.team), lost = LIMB_NAMES.filter((n) => !n.startsWith('PLATE') && LimbBit[n] & FULL_BODY_MASK && !(v.mask & LimbBit[n])).length;
      const worst = Math.max((v.parts >> 2) & 3, v.parts & 3);
      this.set(row, `r${v.id}`, v.alive ? `${name}${lost ? `, ${lost} ${lost > 1 ? 'limbs' : 'limb'} off` : worst > 1 ? ', badly hurt' : worst ? ', hurt' : ''}` : `${name}, down`);
      row.classList.toggle('dead', !v.alive);
      if (v.alive && machine(v.team)) others++;
      const p = v.alive ? at({ x: v.x, y: v.y + v.height + 0.25, z: v.z }) : null, d = far(v);
      tag.hidden = !p;
      if (p) { this.set(tag, `t${v.id}`, d < 25 ? name : ''); tag.style.transform = `translate(${p.x.toFixed(0)}px,${p.y.toFixed(0)}px)`; }
    }
    const g = this.mark.t > 0 ? at(this.mark) : null;
    this.goal.hidden = !g;
    if (g) this.goal.style.transform = `translate(${g.x.toFixed(0)}px,${g.y.toFixed(0)}px)`;
    const t = Math.ceil(this.timer);
    const text = this.phase === Phase.READY ? `First wave in ${t}` : this.phase === Phase.FIGHT ? `Wave ${this.count} of ${this.waves}, ${this.left} left` : this.phase === Phase.PAUSE ? `Wave ${this.count} beaten. Next in ${t}\nThe locker repairs you and holds your guns`
      : this.phase === Phase.WON ? `The compound is yours\nPress ${resetKey} to play again` : this.phase === Phase.LOST ? `All machines lost in wave ${this.count}\nPress ${resetKey} to try again` : '';
    this.set(this.wave, 'wave', dead && this.phase < Phase.WON ? `${text}\n${others ? `Press ${takeKey} to take over another machine` : 'No machine left to take over'}` : text);
  }
}
