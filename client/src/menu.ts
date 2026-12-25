// Start menu, pause menu, settings and the test-mode panels. Plain DOM over the canvas; nothing here touches the simulation.
import { GRAPPLE } from '@shared/tuning';
import { Bench } from './bench';
import type { Game, Mode, DummyKind } from './game';
import { ACTIONS, ACTION_LIST, GRAPPLE_STOCK, bind, canBind, keyName, resetBinds, save, settings, type Action } from './settings';

const MODES: [Mode, string, string][] = [
  ['skirmish', 'Skirmish', 'Your machines and a fireteam against five waves.'],
  ['road', 'Road, one leg', 'A stretch of generated country. Nobody shoots yet.'],
  ['range', 'Range', 'The desert compound with still targets. Nobody shoots.'],
  ['yard', 'Grapple Yard', 'Towers, gaps, overhangs and swing bars, with live tuning.'],
  ['sandbox', 'Sandbox', 'An empty compound. Add dummies one at a time.'],
];
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const button = (text: string, on: () => void, cls = ''): HTMLButtonElement => { const b = el('button', cls, text); b.type = 'button'; b.onclick = on; return b; };

/** Grapple values worth tuning by hand: label, lowest, highest. */
const TUNE: Record<string, [string, number, number]> = {
  hookSpeed: ['Hook speed, m/s', 40, 400], reel: ['Reel speed, m/s', 5, 45], reelAccel: ['Reel pull, m/s²', 20, 400], maxSpeed: ['Top speed, m/s', 10, 45],
  swing: ['A/D swing, m/s²', 0, 160], swingReel: ['Reel while swinging', 0, 1], gravityScale: ['Gravity on the rope', 0, 1], boost: ['Air boost, m/s', 0, 25],
  releaseHop: ['Hop on release, m/s', 0, 10], cooldown: ['Cooldown, s', 0, 1], range: ['Range, m', 10, 80], assist: ['Aim assist, rad', 0, 0.4], windup: ['Spear windup, s', 0, 1],
};

export class Menu {
  private readonly root = el('div', 'menu');
  private readonly game: Game;
  readonly bench: Bench;
  private view: 'start' | 'pause' | 'settings' = 'start';
  /** Action waiting for its new key. */
  private catching: Action | null = null;

  constructor(game: Game) {
    this.game = game;
    document.body.append(this.root);
    this.bench = new Bench(game);
    this.bench.onClose = () => { this.bench.hide(); this.show(game.mode ? 'pause' : 'start'); };
    window.addEventListener('keydown', (e) => {
      if (this.catching) { e.preventDefault(); e.stopImmediatePropagation(); this.caught(e.code); return; }
      if (this.bench.open) { if (e.code === 'Escape' && !e.repeat) this.bench.onClose(); return; }
      if (e.code === 'Escape' && !e.repeat) { if (this.open) this.back(); else this.show('pause'); }
      else if (this.open && this.view === 'pause' && e.code === settings.binds.help && !(e.target instanceof HTMLInputElement)) this.show('settings');
    }, true);
    this.root.addEventListener('mousedown', (e) => { if (this.catching) { e.preventDefault(); e.stopPropagation(); this.caught(`Mouse${e.button}`); this.swallow = true; } }, true);
    this.root.addEventListener('click', (e) => { if (this.swallow) { this.swallow = false; e.preventDefault(); e.stopPropagation(); } }, true);
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
    game.input.onRelease = () => this.show('pause');
  }
  private swallow = false;
  get open(): boolean { return !this.root.hidden; }

  show(view: 'start' | 'pause' | 'settings'): void {
    this.view = view;
    this.catching = null;
    this.game.held = true;
    this.game.input.active = false;
    this.game.input.clear();
    if (document.pointerLockElement) document.exitPointerLock();
    this.root.hidden = false;
    this.render();
  }
  play(mode?: Mode): void {
    if (mode) this.game.start(mode);
    this.root.hidden = true;
    this.game.held = false;
    this.game.input.active = true;
    this.game.input.canvas.focus();
    this.game.input.lock();
    void this.game.sound.start();
  }
  private back(): void {
    if (this.view === 'settings') this.show(this.game.mode ? 'pause' : 'start');
    else if (this.game.mode) this.play();
  }

  private render(): void {
    const r = this.root, at = r.scrollTop;
    r.replaceChildren();
    r.className = `menu ${this.view}`;
    if (this.view === 'settings') this.settings(); else this.home();
    r.scrollTop = at;
  }

  private home(): void {
    const paused = this.view === 'pause', col = el('div', 'col');
    col.append(el('h1', '', paused ? 'Paused' : 'Deadweight'));
    if (paused) col.append(button('Resume', () => this.play(), 'big'));
    for (const [id, name, about] of MODES) {
      const b = button(name, () => this.play(id), 'big');
      b.append(el('small', '', about));
      if (paused && id === this.game.mode) { b.firstChild!.textContent = `Restart ${name}`; }
      col.append(b);
    }
    const smith = button('Gunsmith', () => { this.root.hidden = true; void this.game.sound.start(); this.bench.show(); }, 'big');
    smith.append(el('small', '', 'Build your three guns from parts.'));
    col.append(smith, button('Settings and controls', () => this.show('settings'), 'big'));
    this.root.append(col);
    if (paused && this.game.mode === 'yard') this.root.append(this.tuning());
    if (paused && this.game.mode === 'sandbox') this.root.append(this.sandbox());
  }

  private tuning(): HTMLElement {
    const p = el('div', 'panel'), g = GRAPPLE as Record<string, number>;
    p.append(el('h2', '', 'Grapple tuning'), el('p', '', 'Changes apply at once. Save keeps them for every mode on this computer.'));
    for (const [k, [label, lo, hi]] of Object.entries(TUNE)) if (k in g) p.append(slider(label, g[k], lo, hi, (hi - lo) / 200, (v) => { this.game.tune('GRAPPLE', k, v); }, (v) => +v.toFixed(2) + ''));
    const row = el('div', 'row');
    const saveB = button('Save', () => {
      settings.grapple = Object.fromEntries(Object.keys(TUNE).filter((k) => g[k] !== GRAPPLE_STOCK[k]).map((k) => [k, g[k]]));
      save();
      saveB.textContent = 'Saved';
    });
    row.append(saveB, button('Back to the shipped values', () => { for (const [k, v] of Object.entries(GRAPPLE_STOCK)) this.game.tune('GRAPPLE', k, v); settings.grapple = {}; save(); this.render(); }));
    p.append(row);
    return p;
  }

  private sandbox(): HTMLElement {
    const p = el('div', 'panel'), g = this.game;
    p.append(el('h2', '', 'Sandbox'), el('p', '', `Dummies appear where you are looking. ${keyName(settings.binds.spawn)} adds one of the chosen kind while playing.`));
    // The world stands still behind the menu, so let it take one step to show the change.
    const later = () => void g.link.step().then(() => { g.session.poll(); if (this.open) this.render(); });
    const kinds: [DummyKind, string][] = [['still', 'Still'], ['walking', 'Walking'], ['armoured', 'Armoured'], ['friend', 'Friendly machine']];
    for (const [k, name] of kinds) {
      const row = el('div', 'row');
      row.append(button(`Add ${name.toLowerCase()}`, () => { g.dummyKind = k; g.addDummy(); later(); }), el('span', '', g.dummyKind === k ? `chosen for ${keyName(settings.binds.spawn)}` : ''));
      p.append(row);
    }
    p.append(toggle('Dummies shoot', g.session.rules.shoot, (v) => { g.session.rules.shoot = v; g.link.control({ k: 'rules', rules: { shoot: v } }); }));
    const row = el('div', 'row');
    row.append(el('span', '', `${g.others} in play`), button('Remove all', () => { g.clearDummies(); later(); }));
    p.append(row);
    return p;
  }

  private settings(): void {
    const col = el('div', 'col'), keys = el('div', 'panel keys');
    col.append(el('h1', '', 'Settings'));
    const wide = (v: number) => `${Math.round((2 * Math.atan(Math.tan((v * Math.PI) / 360) * (innerWidth / innerHeight)) * 180) / Math.PI)}° across`;
    col.append(
      slider('Field of view', settings.fov, 45, 85, 1, (v) => { settings.fov = v; save(); }, wide),
      slider('Mouse sensitivity', settings.sensitivity, 0.1, 4, 0.05, (v) => { settings.sensitivity = v; save(); }, (v) => v.toFixed(2)),
      toggle('High graphics (off: faster, no shadows)', settings.graphics === 'high', (v) => { settings.graphics = v ? 'high' : 'low'; save(); this.game.applySettings(); }),
      toggle('Gore', settings.gore, (v) => { settings.gore = v; save(); this.game.applySettings(); }),
      toggle('Damage to you', settings.hurt, (v) => { settings.hurt = v; save(); this.game.applySettings(); }),
      toggle('Gun jams', settings.jams, (v) => { settings.jams = v; save(); this.game.applySettings(); }),
      toggle('Barrel overheating', settings.heat, (v) => { settings.heat = v; save(); this.game.applySettings(); }),
      button('Back', () => this.back(), 'big'),
    );
    keys.append(el('h2', '', 'Controls'), el('p', '', 'Click a key, then press the new one. Ctrl and Esc cannot be used.'));
    const lost = ACTION_LIST.filter((a) => !settings.binds[a]);
    if (lost.length) keys.append(el('p', 'note', `No key yet: ${lost.map((a) => ACTIONS[a][0]).join('; ')}.`));
    for (const a of ACTION_LIST) {
      const row = el('div', 'row');
      const b = button(this.catching === a ? 'Press a key' : keyName(settings.binds[a]), () => { this.catching = a; this.note = ''; this.render(); }, this.catching === a ? 'key wait' : 'key');
      row.append(el('span', '', ACTIONS[a][0]), b);
      keys.append(row);
    }
    keys.append(el('p', 'note', this.note), button('Restore default keys', () => { resetBinds(); this.render(); }));
    this.root.append(col, keys);
  }
  private note = '';
  private caught(code: string): void {
    const a = this.catching!;
    this.catching = null;
    if (code !== 'Escape') this.note = canBind(code) && bind(a, code) ? '' : `${code.startsWith('Control') ? 'Ctrl' : keyName(code)} cannot be used.`;
    this.render();
  }
}

function slider(label: string, value: number, min: number, max: number, step: number, on: (v: number) => void, show: (v: number) => string): HTMLElement {
  const row = el('label', 'slide'), r = el('input'), out = el('output', '', show(value));
  Object.assign(r, { type: 'range', min: String(min), max: String(max), step: String(step) });
  r.value = String(value);
  r.oninput = () => { on(Number(r.value)); out.textContent = show(Number(r.value)); };
  row.append(el('span', '', label), r, out);
  return row;
}
function toggle(label: string, value: boolean, on: (v: boolean) => void): HTMLElement {
  const row = el('label', 'tick'), c = el('input');
  c.type = 'checkbox';
  c.checked = value;
  c.onchange = () => on(c.checked);
  row.append(c, el('span', '', label));
  return row;
}
