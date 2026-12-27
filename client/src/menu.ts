// Start menu, pause menu, settings and the test-mode panels. Plain DOM over the canvas; nothing here touches the simulation.
import { legOf } from '@shared/match';
import { DIFFICULTIES, DIFFICULTY, GRAPPLE, type Difficulty } from '@shared/tuning';
import { awardCards } from './awards';
import { Bench } from './bench';
import { Chat } from './chat';
import type { Game, Mode, DummyKind } from './game';
import { icon, logo, safe, type Icon } from './icons';
import * as runs from './runs';
import { Online } from './online';
import { deleteSlot, exportSlotFile, importSlotFile, listSlots, loadProfile, recordAward, saveSlot } from './profile';
import { nameFriends } from './squad';
import { ROOM, cleanCode, type FromRoom, type RoomMode, type RoomState, type Start } from '@shared/lobby';
import type { TripLength } from '@shared/gen/network';
import type { TrackId } from '@shared/gen/tracks';
import {
  MAX_CONDITIONS, ROAD_CONDITIONS, ROBOT_FRAMES,
  conditionMultiplier, weeklyInfo, type RoadConditionId,
} from '@shared/conditions';
import { loadSaveText } from '@shared/saves';
import { EndCard, PLACE, Truck } from './truck';
import { choices, depart, finishLeg, newRun, setupFor } from '@shared/run';
import type { LegResult, RoadMode } from '@shared/road-types';
import { STOCK_LOADOUT, decode, partOf, type Build } from '@shared/gunsmith';
import { PARTS } from '@shared/parts';
import { NAME, ACTIONS, ACTION_LIST, newKeys, toldKeys, GRAPPLE_STOCK, bind, bindDrive, canBind, keyName, resetBinds, save, settings, SLING, type Action } from './settings';
import { DRIVE_KEYS, DRIVE_LIST, type DriveKey } from '@shared/driving';

const HAUL_BEST = 'deadweight.haulBest';

/** What there is to play. The road comes first and largest; the last three are for practice. */
/** Roadsides wide enough for the squad to stand abreast. */
const SCENES = [[11, 'wadi'], [31, 'wadi'], [50, 'checkpoint'], [72, 'town'], [107, 'wadi'], [124, 'town'], [133, 'depot'], [139, 'wadi'], [142, 'checkpoint'], [143, 'wadi'], [144, 'town'], [150, 'checkpoint'], [164, 'town'], [190, 'checkpoint']] as const;
const PRACTICE: [Mode, Icon, string][] = [['range', 'range', 'Range'], ['yard', 'yard', 'Grapple'], ['sandbox', 'sandbox', 'Sandbox']];
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const button = (text: string, on: () => void, cls = ''): HTMLButtonElement => { const b = el('button', cls, text); b.type = 'button'; b.onclick = on; return b; };

/** Grapple values worth tuning by hand: label, lowest, highest. */
const TUNE: Record<string, [string, number, number]> = {
  hookSpeed: ['Hook speed, m/s', 40, 400], reel: ['Reel in, m/s', 4, 45], letOut: ['Let out, m/s', 1, 20], reelAccel: ['Reel pull, m/s²', 20, 400], maxSpeed: ['Top speed, m/s', 10, 45],
  swing: ['A/D push, m/s²', 0, 60], gravityScale: ['Gravity on the rope', 0, 1], boost: ['Air boost, m/s', 0, 25],
  releaseHop: ['Hop on release, m/s', 0, 10], cooldown: ['Cooldown, s', 0, 8], spearCooldown: ['Spear cooldown, s', 0, 5], range: ['Range, m', 10, 80], assist: ['Aim assist, rad', 0, 0.4], windup: ['Spear windup, s', 0, 1],
};

/** Over plain http the browser has no clipboard, so fall back to the old way. */
const copy = async (s: string): Promise<boolean> => {
  try { await navigator.clipboard.writeText(s); return true; } catch {
    const t = Object.assign(document.createElement('textarea'), { value: s }); document.body.append(t); t.select();
    const ok = document.execCommand('copy'); t.remove(); return ok;
  }
};
/** Every part of a build, by number. */
const partsIn = (b: Build): number[] => [PARTS.indexOf(partOf(b)), ...Object.values(b.on).flatMap(partsIn)];

const NO: Record<string, string> = { code: 'No room with that code', full: 'That room is full', busy: 'The server is full', load: 'The server is busy. Try again in a minute', slow: 'Wait a minute', line: 'No connection', old: 'The server is being updated. Try again in a minute' };
/** When this tab was last loaded again for a new build, and the code it was after. */
const AGAIN = 'deadweight.again';
const again = (): { at: number; code: string } => { try { const a = JSON.parse(sessionStorage.getItem(AGAIN) ?? 'null'); return { at: Number(a?.at) || 0, code: String(a?.code ?? '') }; } catch { return { at: 0, code: '' }; } };

export class Menu {
  private readonly root = el('div', 'menu');
  private readonly game: Game;
  readonly bench: Bench;
  private view: 'start' | 'pause' | 'settings' = 'start';
  readonly truck = new Truck();
  readonly end = new EndCard();
  readonly online = new Online();
  /** A line about the room, for the start menu. */
  private say = '';
  private ended: { m: Extract<FromRoom, { t: 'over' }>; image: ReturnType<Game['postcard']> } | null = null;
  private readonly lineOut = el('div', 'line-out');
  /** The node being driven, or -1 outside a run. */
  private leg = -1;
  /** Action waiting for its new key. */
  private catching: { kind: 'foot'; key: Action } | { kind: 'drive'; key: DriveKey } | null = null;

  constructor(game: Game) {
    this.game = game;
    this.chat = new Chat(game.input);
    document.body.append(this.root);
    this.bench = new Bench(game);
    this.bench.onClose = () => { this.bench.hide(); if (this.bench.owned) this.toTruck(); else this.show(game.mode ? 'pause' : 'start'); };
    this.lineOut.hidden = true; this.lineOut.setAttribute('role', 'status'); setInterval(() => this.sign(), 1000); document.body.append(this.lineOut);
    this.together();
    this.truck.onDrive = (n) => { if (this.online.room) this.online.say({ t: 'drive', node: n }); else this.drive(n); };
    this.truck.onLeave = () => { this.truck.hide(); this.show('start'); };
    this.truck.onGuns = () => { this.truck.hide(); void game.sound.start(); this.bench.owned = new Set([...STOCK_LOADOUT.builds.flatMap(partsIn), ...settings.loadout.flatMap((c) => { const b = decode(c); return b ? partsIn(b) : []; }), ...((this.online.room?.run ?? runs.run)?.parts ?? [])]); this.bench.show(); };
    this.truck.onCrew = (crew, names, boxes, picked) => { game.lineup.work(crew, names, boxes); game.lineup.picked = picked; };
    this.truck.sound = (n) => { void game.sound.start().then(() => game.sound.play(n as never, 0.5)); };
    game.onLeg = (r) => this.over(r);
    game.onStand = (won, wave) => { this.stop(); this.end.show(won, won ? 'Held' : 'Overrun', [['wave', wave, 'Waves']], [['again', 'Again', () => this.play('skirmish')], ['leave', 'Menu', () => this.show('start')]]); };
    game.onHaulOver = (km, best) => {
      // The furthest this browser has seen. In a room the room says when it is over.
      let far = Math.max(km, best);
      try { far = Math.max(far, Number(localStorage.getItem(HAUL_BEST)) || 0); localStorage.setItem(HAUL_BEST, String(far)); } catch { /* private window */ }
      this.hauled = [['road', `${km.toFixed(1)} km`, 'Distance'], ['finale', `${far.toFixed(1)} km`, 'Best']];
      if (game.online) return;
      void game.postcard().then((image) => {
        const given = this.cards(image);
        this.stop();
        this.end.show(false, 'Run over', this.hauled, [['again', 'Again', () => this.haul()], ['leave', 'Menu', () => this.show('start')]], false, given);
      });
    };
    game.onTripOver = (won, far, seconds) => {
      if (game.online) return;
      void game.postcard().then((image) => {
        const given = this.cards(image);
        this.stop();
        this.end.show(won, won ? 'Home' : 'End of the road', [['road', `${far.toFixed(1)} km`, 'Distance'], ['clock', `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`, 'Time']], [['again', 'Again', () => this.again()], ['leave', 'Menu', () => this.show('start')]], false, given);
      });
    };
    window.addEventListener('keydown', (e) => {
      if (this.catching) { e.preventDefault(); e.stopImmediatePropagation(); this.caught(e.code); return; }
      if (this.truck.open || this.end.open) { if (e.code === 'Escape' && !e.repeat && this.truck.open) this.truck.onLeave(); return; }
      if (this.bench.open) { if (e.code === 'Escape' && !e.repeat) this.bench.onClose(); return; }
      if (e.code === 'Escape' && !e.repeat) { if (this.open) this.back(); else this.show('pause'); }
      else if (this.open && this.view === 'pause' && e.code === settings.binds.help && !(e.target instanceof HTMLInputElement)) this.show('settings');
    }, true);
    this.root.addEventListener('mousedown', (e) => { if (this.catching) { e.preventDefault(); e.stopPropagation(); this.caught(`Mouse${e.button}`); this.swallow = true; } }, true);
    this.root.addEventListener('click', (e) => { if (this.swallow) { this.swallow = false; e.preventDefault(); e.stopPropagation(); } }, true);
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
    game.input.onRelease = () => { if (!this.truck.open && !this.end.open) this.show('pause'); };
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
    this.scene(view === 'start' || (view === 'settings' && !this.game.mode));
    this.render();
  }
  /** Behind the start menu: the crew by the roadside, somewhere new each time. */
  private scene(on: boolean): void {
    const { game } = this;
    document.body.classList.toggle('home-up', on);
    if (!on) { game.orbit = null; game.beside = 0; game.lineup.hide(); return; }
    this.squad();
    if (game.orbit) return;
    // By day, in clear air, with room to stand.
    const [seed, kind] = SCENES[Math.floor(Math.random() * SCENES.length)];
    game.start('road', { leg: { seed, node: 0, kind, act: 1 }, road: { mode: 'road', heat: 0, crew: newRun(seed, []).crew, contract: null, nicknames: {} } });
    game.mode = null;
    // Down the road from the gate, looking back at it, with the sun on their faces.
    const { start: q } = legOf({ seed, node: 0, kind, act: 1 });
    game.lineup.at = { x: q.x + Math.sin(q.yaw) * 7.4, y: q.y, z: q.z + Math.cos(q.yaw) * 7.4, yaw: q.yaw + Math.PI };
    game.stage.mood('dusk', 'clear');
    game.orbit = [q.yaw, 0.02, 6.6]; game.beside = 1.45;
  }
  /** Who stands there: you, and the machines of the run in progress as they are, missing arms and all. */
  private squad(): void {
    const { room, seat } = this.online;
    if (room) {
      const spare = room.run?.crew ?? newRun(1, [], 6).crew, many = Math.max(5, ...room.seats.map((p, i) => (p ? i + 1 : 0)));
      const all = room.seats.slice(0, many).map((p, i) => (p ? { name: i === seat ? settings.name || p.name : p.name, you: i === seat, bot: !p.here, ready: p.ready || i === room.host, i } : { name: spare[i]?.name ?? '', bot: true, i }));
      this.game.lineup.show(all.sort((a, b) => Number(b.i === seat) - Number(a.i === seat) || Number(!!a.bot) - Number(!!b.bot)));
      return;
    }
    const crew = runs.run?.crew ?? newRun(1, []).crew, nick = runs.run?.nicknames ?? {};
    this.game.lineup.show(crew.filter((c) => c.slot === 0 || c.state === 'body').map((c) => (c.slot ? { name: nick[c.slot] ?? c.name, bot: true, mask: c.mask, look: c.look } : { name: settings.name, you: true, mask: c.state === 'body' ? c.mask : undefined, look: c.look })));
  }
  play(mode?: Mode): void {
    this.scene(false);
    if (mode) { this.leg = -1; this.game.start(mode); }
    this.root.hidden = true;
    this.game.held = false;
    this.game.input.active = true;
    this.game.input.canvas.focus();
    this.game.input.lock();
    void this.game.sound.start();
    if (newKeys) { this.game.say(`Some keys are new. ${keyName(settings.binds.cover)}: cover. Hold ${keyName(settings.binds.ping)}: turret, head, light, gestures. ${keyName(settings.binds.help)}: all keys`, 9); toldKeys(); }
  }
  private back(): void {
    if (this.view === 'settings') this.show(this.game.mode ? 'pause' : 'start');
    else if (this.game.mode) this.play();
  }

  private render(): void {
    const r = this.root, at = r.scrollTop;
    const f = document.activeElement, typing = f instanceof HTMLInputElement && r.contains(f) && f.dataset.keep ? [f.dataset.keep, f.selectionStart, f.selectionEnd] as const : null;
    r.replaceChildren();
    r.className = `menu ${this.view}`;
    if (this.view === 'settings') this.settings(); else this.home();
    r.scrollTop = at;
    if (typing) { const n = r.querySelector<HTMLInputElement>(`[data-keep=${typing[0]}]`); n?.focus(); n?.setSelectionRange(typing[1], typing[2]); }
  }

  // ---------------------------------------------------------------- with friends
  private together(): void {
    const { online: o, truck } = this, alone = { act: truck.act, reply: truck.reply };
    const lobby = (): boolean => this.open && this.view === 'start';
    o.onNo = (why) => { this.say = NO[why] ?? ''; if (lobby()) { this.squad(); this.render(); } };
    o.onGone = () => { this.say = NO.line; this.home2(); };
    o.onRestart = (n) => { this.back60 = performance.now() + n * 1000; this.sign(); };
    o.onOld = (code) => {
      this.home2();
      // Once only: if the new page is not there yet, loading it again and again helps nobody.
      if (Date.now() - again().at < 60_000) { this.say = NO.old; this.render(); return; }
      try { sessionStorage.setItem(AGAIN, JSON.stringify({ at: Date.now(), code })); } catch { this.say = 'New version. Reload the page'; this.render(); return; }
      this.root.replaceChildren(); this.loading = true; this.sign();
      setTimeout(() => location.reload(), 1800);
    };
    o.fixes = () => (this.game.online ? this.game.session.corrections : 0);
    o.onStart = (s) => this.begin(s);
    this.chat.can = () => !!this.game.online; this.chat.onSend = (text) => o.say({ t: 'say', text });
    o.onSay = (seat, text) => { const who = o.room?.seats[seat]; if (settings.chat && who) this.game.squad.say(`${who.name}: ${text}`); };
    o.onOver = (m) => { this.ended = { m, image: this.game.postcard() }; };
    o.onSave = (envelope, weekly, unverified) => {
      if (weekly || !envelope) return;
      const run = loadSaveText(JSON.stringify(envelope)).run;
      const cp = run?.open;
      const distKm = Math.round((cp?.distance ?? 0) / 100) / 10;
      const leg = cp?.leg ?? run?.stats.legs ?? 0;
      const label = `${cp?.runLength ?? 'road'} · ${distKm} km${unverified ? ' (Unverified)' : ''}`;
      const slots = listSlots();
      const target = slots.findIndex((s) => !s);
      const slot = target >= 0 ? target : 0;
      const savedAt = Date.now();
      const meta = { track: cp?.track ?? 'desert', runLength: cp?.runLength ?? 'short', leg, distance: cp?.distance ?? 0, scrap: run?.scrap ?? 0, kitsCount: cp?.trucks?.[0]?.kit?.filter(Boolean).length ?? 0 };
      const verified = !unverified;
      void this.game.postcard().then((blob) => {
        if (!blob) { saveSlot(slot, { label, savedAt, verified, envelope, meta }); return; }
        const rd = new FileReader();
        rd.onload = () => saveSlot(slot, { label, savedAt, verified, envelope, meta }, typeof rd.result === 'string' ? rd.result : undefined);
        rd.readAsDataURL(blob);
      });
      this.game.say(`Checkpoint saved to Slot ${slot + 1}${unverified ? ' (unverified host save)' : ''}`);
    };
    o.onHostControl = (m) => {
      const link = this.game.link;
      if (m.t === 'host-start') {
        link.onHostEvent = (ev) => {
          if (ev.t === 'seat-snap') o.sendHostBinary(ev.gen, ev.seat, new Uint8Array(ev.data, 0, ev.n));
          else if (ev.t === 'seat-who') o.say({ t: 'host-who', gen: ev.gen, bodies: ev.bodies });
          else if (ev.t === 'seat-checkpoint') o.say({ t: 'host-checkpoint', gen: ev.gen, cp: ev.cp });
          else if (ev.t === 'seat-over') o.say({ t: 'host-over', gen: ev.gen, result: ev.result, won: ev.won, wave: ev.wave, progress: ev.progress });
        };
        link.hostStart(m.gen, m.options, m.seats);
      } else if (m.t === 'host-join') link.hostJoin(m.gen, m.seat, m.fresh);
      else if (m.t === 'host-gone') link.hostGone(m.gen, m.seat);
      else if (m.t === 'host-stop') { link.onHostEvent = null; link.pause(true); }
    };
    o.onHostBinary = (gen, seat, payload) => this.game.link.hostCmd(gen, seat, payload);
    o.onSaveStatus = (verified) => { if (!verified) this.game.say('Unverified save loaded', 5); };
    o.onRoom = () => {
      const { room } = o;
      if (o.lost) this.back60 = 0;
      this.sign();
      if (!room) return;
      this.say = '';
      const names = room.seats.map((p) => (p?.here ? p.name : ''));
      nameFriends(new Map(o.bodies.flatMap((id, i) => (id >= 0 && names[i] ? [[id, names[i]] as [number, string]] : []))));
      if (room.run && room.phase !== 'play') runs.shared.set(room.run);
      truck.names = names; truck.drives = o.first;
      truck.act = (op, ...args) => { o.say({ t: 'truck', op, args }); return true; };
      truck.reply = (node, choice) => { o.say({ t: 'answer', node, choice }); return ''; };
      if (this.ended && room.phase !== 'play') { const e = this.ended; this.ended = null; void e.image.then((image) => this.after(e.m, image, room)); return; }
      if (this.ended || this.end.open) return;
      if (room.phase === 'truck') {
        if (truck.open) truck.refresh(room.run!, room.news);
        else if (!this.aboard) this.toTruck(room.news);
      } else if (room.phase === 'lobby' && (truck.open || this.game.online)) { this.home2(); return; }
      this.aboard = room.phase === 'truck';
      if (lobby()) { this.squad(); this.render(); }
    };
    this.alone = () => { truck.act = alone.act; truck.reply = alone.reply; truck.names = []; truck.drives = true; this.aboard = false; };
    void o.look().then((there) => { if (!there) return; if (o.old) o.join(settings.name, o.old); if (lobby()) this.render(); });
  }
  /** When the server goes down, by our clock; 0 when it does not. */
  private back60 = 0; private loading = false;
  /** The one line at the top about the line to the server. */
  private sign(): void {
    const { online: o } = this, left = Math.ceil((this.back60 - performance.now()) / 1000);
    const text = this.loading ? 'New version, loading it' : o.lost ? 'Reconnecting' : o.room && left > 0 ? `Short restart in ${left} s. Your room stays` : '';
    this.lineOut.hidden = !text;
    if (text && this.lineOut.textContent !== text) this.lineOut.innerHTML = `${icon('again')}${text}`;
  }
  private alone: () => void = () => {};
  /** The truck has been shown since it was reached; after that it opens only when asked. */
  private aboard = false;
  /** Out of whatever was going on, to the start menu. */
  private home2(): void {
    if (!this.online.room) this.alone();
    this.aboard = false; this.leg = -1; this.ended = null;
    this.truck.hide(); if (this.bench.open) this.bench.hide(); this.end.hide();
    this.show('start');
  }
  private begin(s: Start): void {
    this.truck.hide(); if (this.bench.open) this.bench.hide(); this.end.hide(); this.ended = null; this.leg = -1; this.aboard = false;
    this.scene(false);
    this.game.start(s.mode, { leg: s.leg, road: s.road, open: s.open, online: this.online });
    this.play();
  }
  /** The fight is over for everybody. */
  private after(m: Extract<FromRoom, { t: 'over' }>, image: Awaited<ReturnType<Game['postcard']>>, room: RoomState): void {
    // The room as it was at the end; by now it may have moved on.
    const { run } = room, now = this.online.room, given = this.cards(image), lasted = Math.round(this.game.session.serverTick / 60);
    if (!now || now.phase === 'play') return;
    if (room.mode === 'haul' && this.hauled.length) {
      this.stop();
      this.end.show(false, 'Run over', this.hauled, [['people', 'Room', () => { if (this.online.first) this.online.say({ t: 'lobby' }); this.home2(); }]], false, given);
      return;
    }
    if (run && run.node >= 0 && image) void runs.cards.add({ name: run.route[run.node].name, image });
    if (now.phase === 'truck') { this.toTruck(now.news); return; }
    this.stop();
    const t = run?.stats.seconds ?? m.result?.seconds ?? lasted, time = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
    this.end.show(m.won, run ? (m.won ? 'Home' : 'End of the road') : m.won ? 'Got away' : m.wave ? 'Overrun' : 'All lost', [...(run ? [['road', run.stats.legs, 'Legs']] as [Icon, number, string][] : m.wave ? [['wave', m.wave, 'Waves']] as [Icon, number, string][] : []), ['foe', run?.stats.kills ?? m.result?.stats.kills ?? 0, 'Beaten'], ['clock', time, 'Time']], [['people', 'Room', () => this.home2()]], !!run, given);
  }
  /** The room's code; a click copies it. */
  private code(pick: (cls: string, i: Icon, name: string, line: string, on: () => void) => HTMLButtonElement): HTMLButtonElement {
    const text = this.online.room!.code, b = pick('big', 'people', text, '', () => { void copy(text).then((ok) => { if (ok) b.lastElementChild!.outerHTML = icon('ready'); }); });
    b.title = 'Copy the code'; b.insertAdjacentHTML('beforeend', icon('copy'));
    return b;
  }
  /** The start menu in a room: the code, what to play, ready or go. */
  private lobby(modes: HTMLElement, pick: (cls: string, i: Icon, name: string, line: string, on: () => void) => HTMLButtonElement): void {
    const { online: o } = this, room = o.room!, me = room.seats[o.seat], where = el('div', 'where');
    where.append(this.code(pick), pick('', 'leave', 'Leave', '', () => { o.leave(); this.home2(); }));
    modes.append(where);
    const four = el('div', 'modes four');
    for (const [id, i, name] of [['haul', 'road', 'Long Haul'], ['dead', 'foe', 'Dead 30m'], ['dead-long', 'foe', 'Dead 60m'], ['dead-story', 'foe', 'Road Home (Dead)'], ['open', 'road', 'Open 30m'], ['open-long', 'road', 'Open 60m'], ['open-story', 'road', 'Road Home'], ['weekly', 'road', 'Weekly road'], ['road', 'road', 'Road'], ['extract', 'extract', 'Extract'], ['holdout', 'holdout', 'Holdout'], ['skirmish', 'skirmish', 'Skirmish']] as [RoomMode, Icon, string][]) {
      const b = pick(`mode${room.mode === id ? ' on' : ''}`, i, name, '', () => o.say({ t: 'mode', mode: id }));
      b.disabled = !o.first || room.phase !== 'lobby'; b.setAttribute('aria-pressed', String(room.mode === id)); four.append(b);
    }
    modes.append(four);
    if (room.phase === 'lobby' && o.first) {
      const curTrack: TrackId = room.track === 'europe' ? 'europe' : 'desert';
      modes.append(pick('open', 'road', `Track: ${curTrack === 'europe' ? 'Europe' : 'Desert'}`, 'Click to switch Desert / Europe', () => o.say({ t: 'track', track: curTrack === 'europe' ? 'desert' : 'europe' })));
      const curConds = room.conditions ?? [];
      modes.append(pick('open', 'settings', `Conditions (${curConds.length}/${MAX_CONDITIONS}) · ×${conditionMultiplier(curConds)}`, curConds.length ? curConds.join(', ') : 'Click to cycle road conditions', () => {
        const nextIdx = curConds.length ? (ROAD_CONDITIONS.findIndex((c) => c.id === curConds[curConds.length - 1]) + 1) % ROAD_CONDITIONS.length : 0;
        const next = curConds.length >= MAX_CONDITIONS ? [] : [...curConds, ROAD_CONDITIONS[nextIdx].id];
        o.say({ t: 'conditions', conditions: next });
      }));
      const curDiff: Difficulty = room.difficulty ?? 'medium';
      modes.append(pick('open', 'settings', `Difficulty: ${DIFFICULTY[curDiff].label}`, DIFFICULTY[curDiff].desc, () => {
        const next = DIFFICULTIES[(DIFFICULTIES.indexOf(curDiff) + 1) % DIFFICULTIES.length];
        o.say({ t: 'difficulty', difficulty: next });
      }));
    }
    if (room.hostMode) {
      const note = el('div', 'note');
      note.textContent = o.first ? 'Host Mode active: running simulation locally (extra delay for guests; saves unverified)' : 'Host Mode active: hosted by room leader (extra delay for guests; saves unverified)';
      modes.append(note);
    }
    if (room.phase === 'truck') { modes.append(pick('main', 'road', 'To the truck', '', () => this.toTruck(room.news))); if (o.first) modes.append(pick('fresh', 'back', 'End the trip', '', () => o.say({ t: 'lobby' }))); return; }
    if (!o.first) { modes.append(pick(`main${me?.ready ? ' set' : ''}`, me?.ready ? 'ready' : 'play', me?.ready ? 'Ready' : 'Ready up', me?.ready ? `Waiting for ${safe(room.seats[room.host]?.name ?? '')}` : '', () => o.say({ t: 'ready', on: !me?.ready }))); return; }
    const wait = room.seats.filter((p, i) => p?.here && i !== o.seat && !p.ready).map((p) => p!.name), old = room.mode === 'road' && runs.shared.text;
    const go = pick('main', 'play', old ? 'Continue' : 'Start', wait.length ? `Waiting for ${safe(wait.join(', '))}` : '', () => { void this.game.sound.start(); o.say({ t: 'start', save: old || undefined, sling: SLING || undefined }); });
    go.disabled = wait.length > 0; modes.append(go);
    if (old) { const b = pick('fresh', 'fresh', 'New run', '', () => { if (b.classList.contains('sure')) { runs.shared.set(null); this.render(); } else { b.classList.add('sure'); b.querySelector('b')!.textContent = 'Drop this run?'; } }); modes.append(b); }
  }

  // ---------------------------------------------------------------- the road trip
  private road(): void {
    const r = runs.run ?? runs.begin();
    this.toTruck(r.node < 0 ? '' : 'Where next?');
  }
  private toTruck(news = ''): void {
    const { room } = this.online;
    if (!room && !runs.run) runs.begin();
    if (room && !room.run) { this.home2(); return; }
    this.stop(); this.root.hidden = true; this.end.hide(); this.aboard = !!room; this.scene(true);
    this.truck.show(room?.run ?? runs.run!, news);
  }
  /** Freeze the world and give the mouse back. */
  private stop(): void {
    this.game.held = true; this.game.input.active = false; this.game.input.clear();
    if (document.pointerLockElement) document.exitPointerLock();
  }
  private drive(node: number): void {
    const r = runs.run!, s = setupFor(r, node);
    if (!s) return;
    this.leg = node;
    depart(r); runs.keep();
    this.truck.hide();
    this.game.start('road', s); this.play();
  }
  private track: TrackId = 'desert';
  private conditions: RoadConditionId[] = [];
  /** Down the open road, with raiders or the dead. */
  private trip(length: TripLength, dead: boolean, weekly = false): void {
    this.scene(false); this.leg = -1; this.again = () => this.trip(length, dead, weekly);
    const wk = weeklyInfo();
    const seed = weekly ? wk.seed : 1 + Math.floor(Math.random() * 1e6);
    const track = weekly ? wk.track : this.track;
    const conditions = weekly ? wk.conditions : [...this.conditions];
    const maxLeg = loadProfile().furthestLeg[track] ?? 0;
    const startLeg = !weekly && this.startLeg > 0 ? Math.min(this.startLeg, maxLeg) : 0;
    this.game.start('open', { open: { seed, trucks: 1, length, track, trip: true, ...(dead ? { dead } : {}), ...(weekly ? { weekly: true } : {}), ...(startLeg ? { startLeg } : {}), ...(conditions.length ? { conditions } : {}) } });
    this.play();
  }
  private startLeg = 0;
  private again: () => void = () => {};
  private cards(image: Blob | null): HTMLElement | null { const l = [...this.game.awards]; for (const a of l) recordAward(a.name); return l.length ? awardCards(l, image) : null; }
  private haul(): void {
    this.scene(false); this.leg = -1;
    this.game.start('open', { open: { seed: 1 + Math.floor(Math.random() * 1e6), trucks: 1, length: 'long', track: this.track, trip: true, haul: true, ...(this.conditions.length ? { conditions: [...this.conditions] } : {}) } });
    this.play();
  }
  /** Distance and best, from the last Long Haul to end. */
  private readonly chat: Chat;
  private hauled: [Icon, string, string][] = [];
  /** One leg for its own sake. */
  private single(mode: RoadMode): void {
    this.leg = -1;
    const seed = Math.floor(Math.random() * 0xffffffff), kinds = ['town', 'wadi', 'depot', 'checkpoint'] as const, hold = mode === 'holdout', act = hold || seed % 2 ? 2 : 1;
    this.game.start('road', { leg: { seed, node: hold ? 12 : 4, kind: hold ? 'finale' : kinds[seed % 4], act }, road: { mode, heat: 0, crew: newRun(seed, []).crew, contract: null, nicknames: {} } });
    this.play();
  }
  private over(l: LegResult): void {
    const { game, leg: node } = this, r = runs.run, mode = game.trip?.road?.mode ?? 'road', time = `${Math.floor(l.seconds / 60)}:${String(l.seconds % 60).padStart(2, '0')}`;
    if (r && node >= 0) {
      const place = r.route[node].name;
      void game.postcard().then((image) => { if (image) return runs.cards.add({ name: place, image }); }).then(() => {
        finishLeg(r, node, l); runs.keep(); this.leg = -1;
        this.stop();
        if (r.phase === 'truck') { this.toTruck(`${place}, ${time}`); return; }
        const { stats: s } = r;
        this.end.show(r.won, r.won ? 'Home' : 'End of the road', [['road', s.legs, 'Legs'], ['foe', s.kills, 'Beaten'], ['drone', s.dronesDown, 'Drones'], ['arm', s.limbsLost, 'Limbs lost'], ['eye', s.spotted, 'Spotted'], ['clock', `${Math.round(s.seconds / 60)} min`, 'Time']], [['again', 'New run', () => { runs.forget(); this.road(); }], ['leave', 'Menu', () => { runs.forget(); this.show('start'); }]], true);
      });
      return;
    }
    this.stop();
    const wave = game.session.road?.wave ?? 0;
    this.end.show(l.won, l.won ? 'Got away' : mode === 'holdout' ? 'Overrun' : 'All lost', [...(mode === 'holdout' ? [['wave', wave, 'Waves'], ['computer', `${Math.round((game.session.road?.progress ?? 0) * 100)}%`, 'Saved']] as [Icon, string | number, string][] : []), ['foe', l.stats.kills ?? 0, 'Beaten'], ['clock', time, 'Time']], [['again', 'Again', () => this.single(mode)], ['leave', 'Menu', () => this.show('start')]]);
  }

  // ---------------------------------------------------------------- start and pause
  private home(): void {
    const paused = this.view === 'pause', { game } = this, box = el('div', 'home'), r = runs.run;
    const pick = (cls: string, i: Icon, name: string, line: string, on: () => void): HTMLButtonElement => { const b = button('', on, cls); b.innerHTML = `${icon(i)}<span><b>${safe(name)}</b>${line ? `<small>${line}</small>` : ''}</span>`; return b; };
    if (paused) {
      const list = el('div', 'list'), leave = () => { this.leg = -1; this.show('start'); };
      list.append(pick('go', 'play', 'Resume', '', () => this.play()));
      if (game.online && this.online.room) list.append(this.code(pick));
      if (game.online) { if (this.online.first) list.append(pick('', 'back', 'End for all', '', () => this.online.say({ t: 'lobby' }))); }
      else if (this.leg >= 0) list.append(pick('', 'road', 'Back to the truck', '', () => this.toTruck()));
      else list.append(pick('', 'again', 'Restart', '', () => { if (game.trip?.road) this.single(game.trip.road.mode); else this.play(game.mode!); }));
      if (game.mode !== 'road' && game.mode !== 'skirmish' && !game.online) list.append(pick('', 'back', 'Back to start', '', () => { game.toStart(); this.play(); }));
      if (game.coach && !game.coach.over) list.append(pick('', 'play', 'Skip the tips', '', () => { game.coach!.skip(); this.play(); }));
      if (game.mode !== 'road') list.append(pick('', 'guns', 'Guns', '', () => this.smith()));
      list.append(pick('', 'settings', 'Settings', '', () => this.show('settings')), game.online ? pick('', 'leave', 'Leave room', '', () => { this.online.leave(); this.home2(); }) : pick('', 'leave', 'Menu', '', leave));
      box.append(list);
    } else {
      const head = el('div', 'head'), who = el('label', 'name'), field = Object.assign(document.createElement('input'), { value: settings.name, maxLength: NAME, placeholder: 'Your name', spellcheck: false, autocomplete: 'off' });
      field.setAttribute('aria-label', 'Your name'); field.dataset.keep = 'name';
      field.onchange = () => { if (this.online.room) this.online.say({ t: 'name', name: settings.name }); };
      field.oninput = () => { settings.name = field.value.trim(); save(); this.squad(); };
      field.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') box.querySelector<HTMLElement>('.main')?.focus(); };
      who.innerHTML = icon('people'); who.append(field);
      head.innerHTML = logo(); head.append(who); box.append(head);
      if (!settings.name) setTimeout(() => field.focus(), 0);
      const modes = el('div', 'modes'), next = r && r.node >= 0 ? `${r.route[r.node].column + 1}/6` : '';
      if (this.online.room) {
        this.lobby(modes, pick);
        const more = el('div', 'more'); more.append(pick('', 'guns', 'Guns', '', () => this.smith()), pick('', 'settings', 'Settings', '', () => this.show('settings')));
        box.append(modes, more); this.root.append(box);
        return;
      }
      // How far the run has come, as the row of places passed.
      const way = r && r.done.length ? `<span class="way">${r.done.map((n) => icon(PLACE[r.route[n].kind][0])).join('')}${choices(r).length ? icon('road', 'now') : ''}</span>` : 'Get your crew home';
      const main = pick('main', 'road', r ? 'Continue' : 'Road trip', way, () => this.road());
      if (next) main.append(el('em', '', next));
      modes.append(main);
      if (r) { const b = pick('fresh', 'fresh', 'New run', '', () => { if (b.classList.contains('sure')) { runs.begin(); this.road(); } else { b.classList.add('sure'); b.querySelector('b')!.textContent = 'Drop this run?'; } }); modes.append(b); }
      const mult = conditionMultiplier(this.conditions);
      const prof = loadProfile();
      const totalAwards = Object.values(prof.awards).reduce((a, b) => a + b, 0);
      const unlockedFrames = ROBOT_FRAMES.filter((f) => totalAwards >= f.unlockRuns).length;
      const dInfo = DIFFICULTY[settings.difficulty];
      modes.append(
        pick('open', 'settings', `Difficulty: ${dInfo.label}`, `${dInfo.desc} — click to switch`, () => {
          settings.difficulty = DIFFICULTIES[(DIFFICULTIES.indexOf(settings.difficulty) + 1) % DIFFICULTIES.length];
          save();
          this.game.applySettings();
          this.render();
        }),
        pick('open', 'road', `Track: ${this.track === 'europe' ? 'Europe' : 'Desert'}`, this.track === 'europe' ? '8 kits incl. Exclusion Zone — click to switch' : '6 desert kits (heat rule) — click to switch', () => { this.track = this.track === 'europe' ? 'desert' : 'europe'; this.startLeg = 0; this.render(); }),
        pick('open', 'settings', `Conditions (${this.conditions.length}/${MAX_CONDITIONS}) · ×${mult}`, this.conditions.length ? this.conditions.join(', ') : `Crew Wall: ${totalAwards} awards · ${unlockedFrames}/${ROBOT_FRAMES.length} frames`, () => {
          if (this.conditions.length >= MAX_CONDITIONS) { this.conditions = []; }
          else {
            const next = ROAD_CONDITIONS.find((c) => !this.conditions.includes(c.id));
            if (next) this.conditions = [...this.conditions, next.id];
          }
          this.render();
        }),
        pick('open', 'road', 'The Long Haul', '100 km arcade — 8 regions & Giant', () => this.haul()),
        pick('open', 'foe', 'The Road Home (Dead)', '12 legs — saves across sessions', () => this.trip('story', true)),
        pick('open', 'road', 'The Road Home', '12 legs — raiders, saves across sessions', () => this.trip('story', false)),
        pick('open', 'foe', 'Dead road (30m)', 'Hordes, piles & abominations', () => this.trip('short', true)),
        pick('open', 'foe', 'Dead road (60m)', 'Long dead haul — 30 km', () => this.trip('long', true)),
        pick('open', 'road', 'Open road (30m)', 'Raiders — 15 km', () => this.trip('short', false)),
        pick('open', 'road', 'Open road (60m)', 'Raiders — 30 km', () => this.trip('long', false)),
        pick('open', 'road', 'Weekly road', 'One shared seed — no saves', () => this.trip('short', true, true)),
      );
      const maxLeg = loadProfile().furthestLeg.desert ?? 0;
      if (maxLeg > 0) {
        const legRow = el('div', 'row');
        legRow.append(button(`Start leg: ${this.startLeg + 1} / ${maxLeg + 1}`, () => { this.startLeg = (this.startLeg + 1) % (maxLeg + 1); this.render(); }));
        modes.append(legRow);
      }
      const slots = listSlots();
      const hasSlot = slots.some(Boolean);
      const slotWrap = el('div', 'slots');
      if (hasSlot) {
        for (let i = 0; i < slots.length; i++) {
          const sl = slots[i];
          if (!sl) continue;
          const badge = sl.verified ? '' : ' [Unverified]';
          const row = el('div', 'row');
          row.append(
            button(`Slot ${i + 1}: ${sl.label}${badge}`, () => {
              const loaded = loadSaveText(JSON.stringify(sl.envelope)).run;
              const cp = loaded?.open;
              if (!loaded || !cp) return;
              this.scene(false);
              this.game.start('open', { open: { seed: loaded.seed, trucks: 1, length: cp.runLength ?? 'short', trip: true, dead: cp.mode === 'dead', haul: cp.mode === 'haul', checkpoint: cp } });
              this.play();
              if (!sl.verified) this.game.say('Unverified save loaded', 5);
            }),
            button('Export', () => exportSlotFile(i)),
            button('Drop', () => { deleteSlot(i); this.render(); }),
          );
          slotWrap.append(row);
        }
      }
      const imp = button('Import save', () => {
        const inp = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' });
        inp.onchange = () => {
          const f = inp.files?.[0]; if (!f) return;
          void f.text().then((txt) => {
            const parsed = importSlotFile(txt);
            if (!parsed) { this.say = 'Could not read save file'; this.render(); return; }
            const idx = slots.findIndex((s) => !s);
            saveSlot(idx >= 0 ? idx : 0, parsed);
            this.render();
          });
        };
        inp.click();
      });
      slotWrap.append(imp);
      modes.append(slotWrap);
      modes.append(pick('mode', 'extract', 'Extraction', 'Grab it, get out', () => this.single('extract')), pick('mode', 'holdout', 'Holdout', 'Last stand', () => this.single('holdout')), pick('mode', 'skirmish', 'Skirmish', 'Five waves', () => this.play('skirmish')));
      if (this.online.there) {
        const with_ = el('div', 'friends'), code = el('div', 'code'), box2 = Object.assign(document.createElement('input'), { maxLength: 7, placeholder: 'Room code', spellcheck: false, autocomplete: 'off' });
        const join = (): void => { const c = cleanCode(box2.value); if (c.length === ROOM.code) this.online.join(settings.name, c); else box2.focus(); };
        box2.setAttribute('aria-label', 'Room code'); box2.dataset.keep = 'code'; box2.value = this.typed; box2.oninput = () => { this.typed = box2.value; }; box2.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') join(); };
        code.append(box2, pick('', 'play', 'Join', '', join));
        with_.append(pick('', 'people', 'Create room', '', () => this.online.make(settings.name)), code);
        const note = el('p', 'note', this.say); note.setAttribute('role', 'status');
        modes.append(with_, note);
      }
      const more = el('div', 'more');
      for (const [id, i, name] of PRACTICE) more.append(pick('', i, name, '', () => this.play(id)));
      more.append(el('hr'), pick('', 'guns', 'Guns', '', () => this.smith()), pick('', 'settings', 'Settings', '', () => this.show('settings')));
      box.append(modes, more);
    }
    this.root.append(box);
    if (paused && game.mode === 'yard') this.root.append(this.tuning());
    if (paused && game.mode === 'sandbox') this.root.append(this.sandbox());
    if (paused || settings.name) box.querySelector<HTMLElement>('.go, .main')?.focus({ preventScroll: true });
  }
  private typed = Date.now() - again().at < 60_000 ? again().code : '';
  private smith(): void { this.root.hidden = true; void this.game.sound.start(); this.bench.owned = null; this.bench.show(); }

  private tuning(): HTMLElement {
    const p = el('div', 'panel'), g = GRAPPLE as Record<string, number>;
    p.append(el('h2', '', 'Grapple tuning'), el('p', '', 'Save keeps them for this yard. The fights use the shipped ones.'));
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
    p.append(el('h2', '', 'Sandbox'), el('p', '', `Dummies appear where you are looking. `.trim()));
    // The world stands still behind the menu, so let it take one step to show the change.
    const later = () => void g.link.step().then(() => { g.session.poll(); if (this.open) this.render(); });
    const kinds: [DummyKind, string][] = [['still', 'Still'], ['walking', 'Walking'], ['armoured', 'Armoured'], ['friend', 'Friendly machine']];
    for (const [k, name] of kinds) {
      const row = el('div', 'row');
      row.append(button(`Add ${name.toLowerCase()}`, () => { g.dummyKind = k; g.addDummy(); later(); }));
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
    const diffRow = el('div', 'row');
    const diffBtn = button(`${DIFFICULTY[settings.difficulty].label} — ${DIFFICULTY[settings.difficulty].desc}`, () => {
      settings.difficulty = DIFFICULTIES[(DIFFICULTIES.indexOf(settings.difficulty) + 1) % DIFFICULTIES.length];
      save();
      this.game.applySettings();
      this.render();
    });
    diffRow.append(el('span', '', 'Difficulty'), diffBtn);
    col.append(
      diffRow,
      slider('Field of view', settings.fov, 45, 85, 1, (v) => { settings.fov = v; save(); }, wide),
      slider('Mouse sensitivity', settings.sensitivity, 0.1, 4, 0.05, (v) => { settings.sensitivity = v; save(); }, (v) => v.toFixed(2)),
      toggle('High graphics', settings.graphics === 'high', (v) => { settings.graphics = v ? 'high' : 'low'; save(); this.game.applySettings(); }),
      toggle('Enemy outlines (HUD)', settings.enemyOutlines, (v) => { settings.enemyOutlines = v; save(); this.game.applySettings(); }),
      toggle('Gore', settings.gore, (v) => { settings.gore = v; save(); this.game.applySettings(); }),
      toggle('Robot voices', settings.voices, (v) => { settings.voices = v; save(); this.game.applySettings(); }),
      toggle('Typed messages (Enter)', settings.chat, (v) => { settings.chat = v; save(); }),
      toggle('Soft flashes', settings.reduceFlashes, (v) => { settings.reduceFlashes = v; save(); }),
      toggle('Damage to you', settings.hurt, (v) => { settings.hurt = v; save(); this.game.applySettings(); }),
      toggle('Gun jams', settings.jams, (v) => { settings.jams = v; save(); this.game.applySettings(); }),
      toggle('Barrel overheating', settings.heat, (v) => { settings.heat = v; save(); this.game.applySettings(); }),
      toggle('Tips on the next road', !settings.firstDrive, (v) => { settings.firstDrive = !v; save(); }),
      toggle('Automatic gears', settings.autoGears, (v) => { settings.autoGears = v; save(); }),
      button('Back', () => this.back(), 'big'),
    );
    keys.append(el('h2', '', 'Controls'), el('p', '', 'Click, then press a key.'));
    const lost = ACTION_LIST.filter((a) => !settings.binds[a]);
    if (lost.length) keys.append(el('p', 'note', `No key yet: ${lost.map((a) => ACTIONS[a][0]).join('; ')}.`));
    for (const a of ACTION_LIST) {
      const row = el('div', 'row'), wait = this.catching?.kind === 'foot' && this.catching.key === a;
      const b = button(wait ? 'Press a key' : keyName(settings.binds[a]), () => { this.catching = { kind: 'foot', key: a }; this.word = ''; this.render(); }, wait ? 'key wait' : 'key');
      row.append(el('span', '', ACTIONS[a][0]), b);
      keys.append(row);
    }
    keys.append(el('h2', '', 'Driving'), el('p', '', 'Behind the wheel. May match keys on foot.'));
    for (const k of DRIVE_LIST) {
      const row = el('div', 'row'), wait = this.catching?.kind === 'drive' && this.catching.key === k;
      const b = button(wait ? 'Press a key' : keyName(settings.drive[k]), () => { this.catching = { kind: 'drive', key: k }; this.word = ''; this.render(); }, wait ? 'key wait' : 'key');
      row.append(el('span', '', DRIVE_KEYS[k][0]), b);
      keys.append(row);
    }
    keys.append(el('p', 'note', this.word), button('Restore default keys', () => { resetBinds(); this.render(); }));
    this.root.append(col, keys);
  }
  private word = '';
  private caught(code: string): void {
    const c = this.catching!;
    this.catching = null;
    if (code !== 'Escape') {
      const ok = canBind(code) && (c.kind === 'drive' ? bindDrive(c.key, code) : bind(c.key, code));
      this.word = ok ? '' : `${code.startsWith('Control') ? 'Ctrl' : keyName(code)} cannot be used${c.kind === 'drive' && code.startsWith('Mouse') ? ' for driving' : ''}.`;
    }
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
