// The back of the truck between legs: the road ahead, what is in store, and five machines to put right. Limbs, upgrades and frames are dragged, or picked and placed.
import { LimbBit, Upgrade } from '@shared/contracts';
import * as R from '@shared/run';
import type { ChassisKind, CrewBody, NodeKind, RunState } from '@shared/road-types';
import { icon, safe, type Icon } from './icons';
import { cards, keep } from './runs';
import { settings } from './settings';

export const PLACE: Record<NodeKind, [Icon, string]> = { town: ['town', 'Town'], wadi: ['wadi', 'Dry river'], depot: ['depot', 'Depot'], checkpoint: ['checkpoint', 'Checkpoint'], radio: ['radio', 'Radio call'], ambush: ['ambush', 'Ambush'], finale: ['finale', 'Home'] };
const UP: Record<number, [Icon, string]> = { [Upgrade.SHIELD]: ['shield', 'Arm shield'], [Upgrade.OPTICS]: ['optics', 'Head optics'], [Upgrade.ACTUATORS]: ['actuators', 'Leg actuators'] };
const FRAMES: Record<ChassisKind, string> = { standard: 'Standard frame', heavy: 'Heavy frame', scout: 'Scout frame' };
const LIMBS = ['ARM_L', 'ARM_R', 'LEG_L', 'LEG_R'];
/** What is in hand: a limb of somebody, or something from the shelf. */
type Held = { k: 'limb'; slot: number; limb: number } | { k: 'up'; bit: number } | { k: 'frame'; kind: ChassisKind };

export class Truck {
  readonly root = document.createElement('div');
  private r!: RunState;
  private node = -1; private held: Held | null = null; private news = ''; private listening = false;
  onDrive: (node: number) => void = () => {};
  /** Does one thing to the crew; with friends it asks the server instead. True if it worked, or was asked. */
  act: (op: R.TruckOp, ...args: R.TruckArg[]) => boolean = (op, ...args) => { const ok = R.work(this.r, op, args); if (ok) keep(); return ok; };
  /** Answers a radio call; what came of it, or '' when the server will tell. */
  reply: (node: number, choice: number) => string | null = (node, choice) => { const said = R.answer(this.r, node, choice); if (said) keep(); return said; };
  /** Whose hands are on the wheel: the others look on. */
  drives = true;
  /** People by the machine they drive. */
  names: string[] = [];
  onGuns: () => void = () => {};
  onLeave: () => void = () => {};
  sound: (name: string) => void = () => {};
  /** The robots themselves stand in the page's columns, drawn by the game. */
  onCrew: (crew: CrewBody[], names: string[], boxes: () => (DOMRect | null)[], picked: { slot: number; limb: number } | null) => void = () => {};

  constructor() {
    this.root.className = 'truck'; this.root.hidden = true;
    document.body.append(this.root);
    this.root.addEventListener('click', (e) => this.click(e.target as Element));
    this.root.addEventListener('dragstart', (e) => { const h = this.read(e.target as Element); if (!h) { e.preventDefault(); return; } this.held = h; e.dataTransfer?.setData('text/plain', 'x'); this.root.classList.add('holding'); if (h.k === 'limb') this.onCrew(this.r.crew, this.r.crew.map((c) => this.nameFor(c)), this.boxes, h); });
    this.root.addEventListener('dragover', (e) => { if ((e.target as Element).closest?.('[data-bot]')) e.preventDefault(); });
    this.root.addEventListener('drop', (e) => { e.preventDefault(); const b = (e.target as Element).closest('[data-bot]'); if (b) this.place(Number((b as HTMLElement).dataset.bot)); });
    this.root.addEventListener('dragend', () => { this.held = null; this.draw(); });
  }
  get open(): boolean { return !this.root.hidden; }
  show(r: RunState, news = ''): void { this.r = r; this.node = -1; this.held = null; this.listening = false; this.news = news; this.root.hidden = false; this.draw(); }
  /** Somebody else changed something. */
  refresh(r: RunState, news: string): void { if (r.node !== this.r.node) this.node = -1; if (news !== this.news) this.listening = false; this.r = r; this.news = news; this.draw(); }
  hide(): void { this.root.hidden = true; }

  private readonly boxes = (): (DOMRect | null)[] => this.r.crew.map((c) => this.root.querySelector(`[data-bot="${c.slot}"] .stand`)?.getBoundingClientRect() ?? null);
  private read(t: Element): Held | null {
    const e = t.closest<HTMLElement | SVGElement>('[data-take]');
    if (!e) return null;
    const [k, a, b] = e.dataset.take!.split(':');
    return k === 'limb' ? { k, slot: Number(a), limb: Number(b) } : k === 'up' ? { k, bit: Number(a) } : { k: 'frame', kind: a as ChassisKind };
  }
  private done(ok: boolean, name = 'reload_in'): void { this.held = null; this.sound(ok ? name : 'dry_fire'); this.draw(); }
  private place(slot: number): void {
    const h = this.held;
    if (!h) return;
    this.done(h.k === 'limb' ? this.act('moveLimb', h.slot, slot, h.limb) : h.k === 'up' ? this.act('fit', slot, h.bit) : this.act('rebuild', slot, h.kind));
  }
  private click(t: Element): void {
    const b = t.closest<HTMLElement>('[data-do]');
    if (b) {
      const [what, a, c] = b.dataset.do!.split(':'), n = Number(a);
      switch (what) {
        case 'node': this.node = n; this.listening = false; this.sound('switch'); this.draw(); return;
        case 'drive': if (this.r.route[this.node].kind === 'radio') { this.listening = true; this.sound('switch'); this.draw(); } else this.onDrive(this.node); return;
        case 'answer': { const said = this.reply(this.node, n); if (said !== null) { if (said) this.news = said; this.node = -1; this.listening = false; } this.done(said !== null, 'switch'); return; }
        case 'repair': this.done(this.act('repair', n)); return;
        case 'charge': this.done(this.act('charge', n), 'bolt'); return;
        case 'limb': this.done(this.act('buyLimb', n, Number(c))); return;
        case 'frame': this.done(this.act('buyChassis')); return;
        case 'contract': this.done(this.act('takeContract', this.r.contract === a ? null : a), 'switch'); return;
        case 'guns': this.onGuns(); return;
        case 'leave': this.onLeave(); return;
      }
    }
    const bot = t.closest<HTMLElement>('[data-bot]');
    if (this.held && bot) { this.place(Number(bot.dataset.bot)); return; }
    const h = this.read(t), slot = Number(bot?.dataset.bot), c = this.r.crew[slot];
    // The body itself, not a limb: put it right.
    if (!h && c && t.closest('.stand') && R.repairCost(c)) { this.done(this.act('repair', slot)); return; }
    this.held = h && JSON.stringify(h) !== JSON.stringify(this.held) ? h : null;
    if (h) this.sound('switch');
    this.draw();
  }

  // ---------------------------------------------------------------- drawing
  private draw(): void {
    const focus = (document.activeElement as HTMLElement | null)?.dataset?.do;
    this.root.className = `truck${this.held ? ' holding' : ''}`;
    this.root.innerHTML = `<header>${this.shelf()}</header><section class="route">${this.map()}${this.side()}</section><section class="crew">${this.r.crew.map((c) => this.bot(c)).join('')}</section>`;
    this.onCrew(this.r.crew, this.r.crew.map((c) => this.nameFor(c)), this.boxes, this.held?.k === 'limb' ? this.held : null);
    if (focus) this.root.querySelector<HTMLElement>(`[data-do="${focus}"]`)?.focus();
  }
  private shelf(): string {
    const { r } = this, num = (i: Icon, n: number | string, title: string, cls = '') => `<span class="num ${cls}" title="${title}">${icon(i)}<b>${n}</b></span>`;
    const things = [...r.upgrades.map((u) => this.thing(`up:${u}`, ...UP[u])), ...r.chassis.map((k) => this.thing(`frame:${k}`, 'chassis', FRAMES[k], k))].join('');
    return `<button data-do="leave" class="sq" title="Menu" aria-label="Menu">${icon('back')}</button>
      ${num('fuel', r.fuel, 'Fuel', r.fuel ? '' : 'bad')}${num('scrap', r.scrap, 'Scrap')}
      <span class="num gauge" title="Heat">${icon('heat')}<i style="--v:${r.heat / 100}"></i></span>
      <span class="shelf" aria-label="Spares">${things}<button data-do="frame" class="buy" title="Build a frame" aria-label="Build a frame" ${r.scrap < R.COST.chassis ? 'disabled' : ''}>${icon('chassis')}<small>${icon('scrap')}${R.COST.chassis}</small></button></span>
      <button data-do="guns" class="wide">${icon('guns')}Guns</button>`;
  }
  private thing(take: string, i: Icon, title: string, cls = ''): string {
    const on = this.held && this.same(take);
    return `<button class="thing ${cls}${on ? ' on' : ''}" draggable="true" data-take="${take}" title="${title}" aria-label="${title}">${icon(i)}</button>`;
  }
  private same(take: string): boolean { const h = this.held!; return take === (h.k === 'limb' ? `limb:${h.slot}:${h.limb}` : h.k === 'up' ? `up:${h.bit}` : `frame:${h.kind}`); }

  private map(): string {
    const { r } = this, to = new Set(R.choices(r).map((n) => n.id)), W = 720, H = 236;
    const at = (id: number): [number, number] => { const n = r.route[id], many = r.route.filter((q) => q.column === n.column).length; return [58 + n.column * 121, H / 2 + (n.row - (many - 1) / 2) * (many > 2 ? 78 : 96) + (n.column === 5 ? 0 : Math.sin(n.id * 2.4) * 9)]; };
    let lines = '';
    for (const n of r.route) for (const m of n.next) {
      const [a, b] = at(n.id), [x, y] = at(m), driven = r.done.includes(n.id) && r.done.includes(m), open = r.node === n.id && to.has(m);
      lines += `<path class="${driven ? 'driven' : open ? 'open' : ''}" d="M${a} ${b}C${a + 50} ${b} ${x - 50} ${y} ${x} ${y}"/>`;
    }
    const spots = r.route.map((n) => {
      const [x, y] = at(n.id), can = to.has(n.id), [i, word] = PLACE[n.kind];
      return `<button class="spot ${can ? 'can' : ''} ${r.done.includes(n.id) ? 'done' : ''} ${r.node === n.id ? 'here' : ''} ${this.node === n.id ? 'on' : ''} act${n.act}" style="left:${(x / W) * 100}%;top:${(y / H) * 100}%" ${can ? `data-do="node:${n.id}"` : 'disabled'} title="${safe(n.name)}" aria-label="${word}, ${safe(n.name)}">${icon(r.node === n.id ? 'road' : i)}</button>`;
    }).join('');
    return `<div class="map"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${lines}</svg>${spots}</div>`;
  }
  private side(): string {
    const { r } = this, n = this.node >= 0 ? r.route[this.node] : null;
    if (!n) return `<aside><p class="news">${safe(this.news || (r.node < 0 ? 'Pick a road.' : 'Where next?'))}</p></aside>`;
    if (this.listening) {
      const e = R.radioFor(r, n.id);
      return `<aside><h2>${icon('radio')}${safe(e.title)}</h2><p>${safe(e.text)}</p>${e.choices.map((c, i) => `<button data-do="answer:${i}" class="wide" ${(c.cost ?? 0) > r.scrap || !this.drives ? 'disabled' : ''}>${safe(c.text)}${c.cost ? `<small>${icon('scrap')}${c.cost}</small>` : ''}</button>`).join('')}</aside>`;
    }
    const fight = n.kind !== 'radio', dry = r.fuel < 1;
    const deals = fight ? `<div class="deals">${Object.entries(R.CONTRACTS).map(([k, c]) => `<button data-do="contract:${k}" class="${r.contract === k ? 'on' : ''}" title="${safe(c.text)}" aria-pressed="${r.contract === k}">${icon(k === 'loud' ? 'siren' : 'chief')}<span>${safe(c.name)}</span><small>${icon('heat')}+${c.heat} ${icon('scrap')}×${c.pay}</small></button>`).join('')}</div>` : '';
    return `<aside><h2>${icon(PLACE[n.kind][0])}${safe(n.name)}</h2>${deals}<button data-do="drive" class="go" ${this.drives ? '' : 'disabled'}>${icon(fight ? 'play' : 'radio')}${fight ? (dry ? 'Walk' : 'Drive') : 'Answer'}<small class="${dry ? 'bad' : ''}">${dry ? `${icon('heat')}+${R.ON_FOOT}` : `${icon('fuel')}−1`}</small></button></aside>`;
  }

  private nameFor(c: CrewBody): string { return this.names[c.slot] || (!this.names.length && !c.slot && settings.name) || c.name; }
  private bot(c: CrewBody): string {
    const { r } = this, nick = r.nicknames[c.slot], cost = R.repairCost(c), here = `data-bot="${c.slot}"`;
    const name = `<b>${safe(this.nameFor(c))}</b>${nick ? `<small class="nick">${safe(nick)}</small>` : ''}`;
    if (c.state === 'lost') return `<div class="bot lost">${icon('lost', 'big')}${name}</div>`;
    if (c.state === 'head') return `<div class="bot head ${this.held?.k === 'frame' ? 'wants' : ''}" ${here}><div class="stand"></div>${name}<span class="hint">${icon('chassis')}</span></div>`;
    const grips = LIMBS.map((p, k) => (c.mask & LimbBit[p as keyof typeof LimbBit] ? `<button class="grip g${k}" draggable="true" data-take="limb:${c.slot}:${k}" aria-label="${safe(c.name)}, ${R.LIMB_WORDS[k]}" title="${R.LIMB_WORDS[k]}"></button>` : `<button class="grip g${k} empty" data-do="limb:${c.slot}:${k}" ${r.scrap < R.COST.limb ? 'disabled' : ''} aria-label="New ${R.LIMB_WORDS[k]}, ${R.COST.limb} scrap" title="New ${R.LIMB_WORDS[k]}, ${R.COST.limb} scrap">${icon('fresh')}</button>`)).join('');
    const frame = c.chassis === 'standard' ? '' : `<span title="${FRAMES[c.chassis]}">${icon('chassis')}<small>${c.chassis === 'heavy' ? '+' : '−'}</small></span>`, ups = frame + Object.entries(UP).filter(([b]) => c.gear & Number(b)).map(([, [i, t]]) => `<span title="${t}">${icon(i)}</span>`).join('');
    const wants = this.held && ((this.held.k === 'limb' && this.held.slot !== c.slot) || (this.held.k === 'up' && !(c.gear & this.held.bit)));
    return `<div class="bot ${c.chassis} ${wants ? 'wants' : ''}" ${here}><div class="stand" ${cost ? 'title="Repair"' : ''}>${grips}</div><div class="fitted">${ups}</div>${name}
      <div class="acts"><button data-do="repair:${c.slot}" ${!cost || r.scrap < cost ? 'disabled' : ''} title="Repair" aria-label="Repair ${safe(c.name)}, ${cost} scrap">${icon('repair')}${cost || ''}</button><button data-do="charge:${c.slot}" class="charge" ${c.power >= 100 || r.scrap < R.COST.power ? 'disabled' : ''} title="Charge" aria-label="Charge ${safe(c.name)}, ${R.COST.power} scrap"><i style="--v:${c.power / 100}"></i>${icon('power')}</button></div></div>`;
  }
}

/** How it went, in numbers; at the end of a run also the postcards. */
export class EndCard {
  readonly root = document.createElement('div');
  private urls: string[] = [];
  constructor() { this.root.className = 'endcard'; this.root.hidden = true; document.body.append(this.root); }
  get open(): boolean { return !this.root.hidden; }
  hide(): void { this.root.hidden = true; document.body.classList.remove('home-up'); for (const u of this.urls) URL.revokeObjectURL(u); this.urls = []; }
  show(won: boolean, title: string, stats: [Icon, string | number, string][], buttons: [Icon, string, () => void][], album = false, extra: HTMLElement | null = null): void {
    this.root.hidden = false; document.body.classList.add('home-up');
    this.root.innerHTML = `<div class="sheet ${won ? 'won' : 'lost'}"><h1>${icon(won ? 'finale' : 'lost')}${safe(title)}</h1><div class="nums">${stats.map(([i, n, t]) => `<span class="num" title="${t}">${icon(i)}<b>${n}</b><small>${t}</small></span>`).join('')}</div><div class="album"></div><div class="row"></div></div>`;
    const row = this.root.querySelector('.row')!;
    if (extra) row.before(extra);
    buttons.forEach(([i, t, f], k) => { const b = document.createElement('button'); b.className = k ? 'wide' : 'go'; b.innerHTML = icon(i) + safe(t); b.onclick = () => { this.hide(); f(); }; row.append(b); if (!k) b.focus(); });
    if (album) void cards.all().then((l) => { const box = this.root.querySelector('.album'); if (box) for (const c of l) { const u = URL.createObjectURL(c.image); this.urls.push(u); const f = document.createElement('figure'); f.innerHTML = `<img src="${u}" alt="The crew at ${safe(c.name)}"><figcaption>${safe(c.name)}</figcaption>`; box.append(f); } });
  }
}
