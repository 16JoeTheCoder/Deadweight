// A room: up to six people, a code to get in, and whatever they are playing. Knows nothing of sockets or threads.
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { ROOM, ROOM_MODES, cleanName, cleanSay, type FromRoom, type RoomMode, type RoomState, type Seat, type Start, type ToRoom } from '../../shared/lobby.ts';
import type { MatchOptions } from '../../shared/match.ts';
import { answer, choices, depart, enlist, finishLeg, load, newRun, save, setupFor, work } from '../../shared/run.ts';
import { isWeeklySave, loadSaveText, reassignGroup, type SaveEnvelope } from '../../shared/saves.ts';
import { trucksFor } from '../../shared/open.ts';
import { cleanConditions, weeklyInfo, type FallenWreck, type RoadConditionId } from '../../shared/conditions.ts';
import { DIFFICULTIES, type Difficulty } from '../../shared/tuning.ts';
import type { TrackId } from '../../shared/gen/tracks.ts';
import type { LegResult, OpenCheckpoint, RunState } from '../../shared/road-types.ts';
import { HOST_BIN_TAG, RemoteFight } from './remote-fight.ts';
import type { VerifyResult } from './sign.ts';

export interface SaveSigner {
  sign(run: RunState): SaveEnvelope | null;
  verify(input: SaveEnvelope | string): VerifyResult;
}

/** Somebody's connection. */
export interface Line { say(m: FromRoom): void; game(data: Uint8Array): void; drop(): void }
/** A fight in progress. */
export interface Fight { join(seat: number, fresh: boolean): void; gone(seat: number): void; input(seat: number, data: Uint8Array): void; stop(): void }
export interface FightEvents { out(seat: number, data: Uint8Array): void; who(bodies: number[]): void; checkpoint?: (cp: OpenCheckpoint) => void; over(result: LegResult | null, won: boolean, wave: number, progress: number): void; crash(): void }
export type StartFight = (options: MatchOptions, gen: number, seats: number[], on: FightEvents) => Fight;

/** `lock`: a hash of the key its owner holds; the key itself is not kept. */
interface Person extends Seat { lock: string; line: Line | null; away: number; blueprints: number }
/** A room as written to disk. A fight is never in it: what is there instead is the truck before it. */
export interface Saved { v: 1; mode: RoomMode; host: number; run: string; news: string; cut: boolean; seats: ({ name: string; lock: string } | null)[] }
const hash = (key: string): string => createHash('sha256').update(key).digest('hex');
/** Rooms one address may have. */
const OWN = 2;
/** Minutes a seat waits for its owner, and an empty room for anybody. */
const KEEP = 3 * 60_000, EMPTY = 30 * 60_000;
const RULES = { hurt: true, jams: true, heat: true };

export class Room {
  readonly code: string;
  readonly seats: (Person | null)[] = Array(ROOM.most).fill(null);
  private host = 0;
  private readonly spoke: number[] = [];
  private mode: RoomMode = 'road';
  private track: TrackId = 'desert';
  private conditions: RoadConditionId[] = [];
  private difficulty: Difficulty = 'medium';
  /** Slice 14 Stage 4: true when the host browser simulates the room (only toggled at lobby/truck/checkpoint). */
  private hostMode = false;
  private phase: RoomState['phase'] = 'lobby';
  private run: RunState | null = null;
  private news = '';
  private node = -1;
  private fight: Fight | null = null;
  private start: Start | null = null;
  private bodies: number[] = [];
  private gen = 0;
  /** The run as it was at the last truck, while a leg is being driven. */
  private before = '';
  /** Something worth writing down has changed. */
  onChange: () => void = () => {};
  emptyAt: number;
  /** Address it was made from. */
  maker = '';
  private readonly begin: StartFight;
  private readonly clock: () => number;
  /** Whether the machine can carry one more fight. */
  private readonly fits: () => boolean;
  private readonly signer: SaveSigner | null;
  private readonly weeklyWrecks: () => readonly FallenWreck[];
  onWeeklyOver?: (crew: string, distanceM: number, score: number, wreck?: { paint: number; part: number }) => void;
  constructor(code: string, begin: StartFight, clock: () => number = Date.now, fits: () => boolean = () => true, signer: SaveSigner | null = null, weeklyWrecks: () => readonly FallenWreck[] = () => []) {
    this.code = code; this.begin = begin; this.clock = clock; this.fits = fits; this.signer = signer; this.weeklyWrecks = weeklyWrecks; this.emptyAt = clock();
  }

  get people(): number { return this.seats.filter((p) => p?.here).length; }
  /** For the disk. */
  get saved(): Saved {
    const run = this.phase === 'play' ? this.before : this.run ? save(this.run) : '';
    return { v: 1, mode: this.mode, host: this.host, run, news: this.phase === 'play' ? '' : this.news, cut: this.phase === 'play', seats: this.seats.map((p) => p && { name: p.name, lock: p.lock }) };
  }
  /** True when the room is at a truck, lobby, or recently reached Open Road checkpoint (safe to restart). */
  get atCheckpoint(): boolean { return !this.playing || (this.checkpointAt > 0 && this.clock() - this.checkpointAt < 20_000); }
  private checkpointAt = 0;
  /** Back from the disk: at the truck, checkpoint, or in the lobby, everybody still on their way. False when it makes no sense. */
  restore(s: Saved): boolean {
    if (s?.v !== 1 || !ROOM_MODES.includes(s.mode) || !Array.isArray(s.seats) || s.seats.length !== ROOM.most || typeof s.run !== 'string') return false;
    const now = this.clock(), run = s.run ? load(s.run) : null;
    s.seats.forEach((p, i) => { this.seats[i] = p && typeof p.lock === 'string' && /^[0-9a-f]{64}$/.test(p.lock) ? { name: cleanName(p.name), ready: false, here: false, lock: p.lock, line: null, away: now, blueprints: 0 } : null; });
    this.mode = s.mode; this.host = Number.isInteger(s.host) && this.seats[s.host] ? s.host : 0; this.emptyAt = now;
    if (run && (s.mode === 'haul' || s.mode === 'weekly' || s.mode === 'open' || s.mode === 'open-long' || s.mode === 'open-story' || s.mode === 'dead' || s.mode === 'dead-long' || s.mode === 'dead-story') && run.open) {
      this.run = run; this.before = save(run); this.phase = 'lobby';
      this.news = s.cut ? 'The server was restarted. Ready to resume at the last checkpoint' : String(s.news ?? '').slice(0, 200);
    } else if (run?.phase === 'truck') {
      this.run = run; this.phase = 'truck';
      this.news = s.cut ? 'The server was restarted. Back at the last truck' : String(s.news ?? '').slice(0, 200);
    }
    return true;
  }
  get playing(): boolean { return this.fight !== null; }
  /** Nobody has been here for a while. */
  get stale(): boolean { return this.people === 0 && this.clock() - this.emptyAt > EMPTY; }

  /** Take a seat: your own again if the key fits, else a free one. -1 when full. */
  enter(line: Line, name: string, key = ''): number {
    const lock = key && hash(key);
    let i = lock ? this.seats.findIndex((p) => p?.lock === lock) : -1;
    const fresh = i < 0;
    if (i >= 0) { const p = this.seats[i]!; if (p.line && p.line !== line) p.line.drop(); p.line = line; p.here = true; p.name = cleanName(name); }
    else {
      i = this.seats.indexOf(null);
      if (i < 0) { i = this.seats.findIndex((p) => p && !p.here); if (i < 0) return -1; }
      key = randomBytes(12).toString('hex');
      this.seats[i] = { name: cleanName(name), ready: false, here: true, lock: hash(key), line, away: 0, blueprints: 0 };
    }
    if (!this.seats[this.host]?.here) this.host = i;
    line.say({ t: 'seat', seat: i, key, code: this.code });
    if (this.run && this.phase === 'truck') enlist(this.run, i + 1);
    this.tell();
    if (this.fight && this.start) { line.say({ t: 'start', start: this.start }); this.fight.join(i, fresh); if (this.bodies.length) line.say({ t: 'who', bodies: this.bodies }); }
    return i;
  }
  /** `kept`: the line broke, so the seat waits. */
  leave(i: number, line: Line, kept: boolean): void {
    const p = this.seats[i];
    if (!p || p.line !== line) return;
    p.line = null; p.here = p.ready = false; p.away = this.clock();
    if (!kept) this.seats[i] = null;
    this.fight?.gone(i);
    if (this.host === i) { const next = this.seats.findIndex((q) => q?.here); if (next >= 0) this.host = next; }
    if (!this.people) this.emptyAt = this.clock();
    this.tell();
  }
  /** Now and then: seats nobody came back to are free again. */
  sweep(): void {
    let some = false;
    this.seats.forEach((p, i) => { if (p && !p.here && this.clock() - p.away > KEEP) { this.seats[i] = null; some = true; } });
    // A fight goes on for a minute without anybody, in case it was only the line.
    if (this.fight && !this.people && this.clock() - this.emptyAt > 60_000) { this.stop(); if (this.run) this.run.phase = 'truck'; this.phase = this.run ? 'truck' : 'lobby'; this.onChange(); }
    if (some) this.tell();
  }
  close(): void { this.stop(); for (const p of this.seats) p?.line?.drop(); }

  input(i: number, data: Uint8Array): void {
    if (!this.fight || data.length <= 1) return;
    if (data[0] === HOST_BIN_TAG && i === this.host && this.fight instanceof RemoteFight) {
      this.fight.receiveBinary(data);
      return;
    }
    if (data[0] === (this.gen & 255)) this.fight.input(i, data.subarray(1));
  }

  hear(i: number, m: ToRoom): void {
    const p = this.seats[i], first = i === this.host, { run } = this;
    if (!p) return;
    switch (m.t) {
      case 'name': p.name = cleanName(m.name); break;
      // At most one a second from each; never kept.
      case 'say': { const text = cleanSay(m.text), now = Date.now(); if (text && now - (this.spoke[i] ?? 0) > 1000) { this.spoke[i] = now; this.all({ t: 'say', seat: i, text }); } return; }
      case 'ready': p.ready = m.on === true; break;
      case 'mode': if (!first || this.phase !== 'lobby' || !ROOM_MODES.includes(m.mode)) return; this.mode = m.mode; break;
      case 'track': if (!first || this.phase !== 'lobby' || (m.track !== 'desert' && m.track !== 'europe')) return; this.track = m.track; break;
      case 'conditions': if (!first || this.phase !== 'lobby') return; this.conditions = cleanConditions(m.conditions); break;
      case 'difficulty': if (!first || this.phase !== 'lobby' || !DIFFICULTIES.includes(m.difficulty)) return; this.difficulty = m.difficulty; break;
      case 'host-mode': if (!first || this.playing) return; this.hostMode = Boolean(m.on); this.news = this.hostMode ? 'Host mode enabled — extra delay for guests; saves marked unverified' : ''; break;
      case 'host-who':
      case 'host-checkpoint':
      case 'host-over':
        if (first && this.fight instanceof RemoteFight) this.fight.receiveControl(m);
        return;
      case 'blueprints': if (typeof m.bits === 'number' && Number.isFinite(m.bits)) p.blueprints = m.bits >>> 0; return;
      case 'save-get': {
        const weekly = this.mode === 'weekly' || !!(run && isWeeklySave(run));
        const envelope = !weekly && run && !this.hostMode && this.signer ? this.signer.sign(run) : null;
        p.line?.say({ t: 'save', envelope, weekly, unverified: this.hostMode });
        return;
      }
      case 'start':
        if (!first || this.phase !== 'lobby' || this.seats.some((q, k) => q?.here && k !== i && !q.ready)) return;
        if (!this.fitsIn()) break;
        this.sling = m.sling === true;
        this.go(
          typeof m.save === 'string' && m.save.length < 40_000 ? m.save : '',
          typeof m.startLeg === 'number' && Number.isInteger(m.startLeg) ? Math.max(0, Math.min(11, m.startLeg)) : 0,
          m.runLength,
          Boolean(m.weekly),
          m.track === 'europe' || m.track === 'desert' ? m.track : this.track,
          m.conditions ? cleanConditions(m.conditions) : this.conditions,
        );
        break;
      case 'truck': if (this.phase !== 'truck' || !run || typeof m.op !== 'string' || !work(run, m.op, m.args)) return; break;
      case 'answer': { if (!first || this.phase !== 'truck' || !run || !this.may(m.node, true) || !Number.isInteger(m.choice)) return; const said = answer(run, m.node, m.choice); if (!said) return; this.news = said; break; }
      case 'drive': if (!first || this.phase !== 'truck' || !this.may(m.node, false)) return; if (!this.fitsIn()) break; this.drive(m.node); break;
      case 'lobby': if (!first || this.phase === 'lobby') return; this.stop(); this.phase = 'lobby'; this.run = null; for (const q of this.seats) if (q) q.ready = false; break;
      default: return;
    }
    this.tell();
  }
  /** One fight in place of another costs nothing more. When server admission refuses, automatically offer Host Mode at lobby/truck/checkpoint. */
  private fitsIn(): boolean {
    if (this.fight || this.fits()) return true;
    if (this.seats[this.host]?.here) {
      this.hostMode = true;
      this.news = 'Server busy — Host mode active (extra delay for guests; saves unverified)';
      return true;
    }
    this.news = 'The server is busy. Try again in a minute';
    return false;
  }
  private may(node: unknown, radio: boolean): node is number { return !!this.run && Number.isInteger(node) && choices(this.run).some((n) => n.id === node && (n.kind === 'radio') === radio); }
  /** The highest seat taken, so that everybody has a machine of their own number. */
  private get many(): number { return this.seats.reduce((n, p, i) => (p ? i + 1 : n), 0); }

  /** The host's page asked for the man-sling. */
  private sling = false;
  private go(saved: string, startLeg = 0, runLength?: 'short' | 'long' | 'story' | 'haul', wantWeekly = false, track: TrackId = this.track, conditions: RoadConditionId[] = this.conditions): void {
    const wk = weeklyInfo();
    const weekly = wantWeekly || this.mode === 'weekly';
    const seed = weekly ? wk.seed : randomInt(1, 0xffffffff), many = Math.max(ROOM.fill, this.many);
    const blueprints = this.seats.filter((p): p is Person => !!p).map((p) => p.blueprints >>> 0);
    const effTrack: TrackId = weekly ? wk.track : track;
    const effConds: RoadConditionId[] = weekly ? wk.conditions : cleanConditions(conditions);
    const isOpen = this.mode === 'haul' || weekly || this.mode === 'open' || this.mode === 'open-long' || this.mode === 'open-story' || this.mode === 'dead' || this.mode === 'dead-long' || this.mode === 'dead-story';
    if (isOpen) {
      let restored: RunState | null = this.run?.open ? this.run : null;
      if (!restored && saved && !weekly) {
        if (this.signer) {
          const res = this.signer.verify(saved);
          if (res.ok && res.payload) { restored = res.payload; this.all({ t: 'save-status', verified: res.verified, kid: res.kid }); }
        } else {
          const res = loadSaveText(saved);
          if (res.run) { restored = res.run; this.all({ t: 'save-status', verified: false, kid: res.envelope?.kid ?? null }); }
        }
      }
      if (restored?.open && isWeeklySave(restored)) restored = null;
      if (restored?.open) reassignGroup(restored, this.people || this.many, restored.seed);
      const haul = this.mode === 'haul' || this.mode === 'weekly' || runLength === 'haul';
      const length = haul ? 'haul' : runLength ?? (this.mode === 'open-story' || this.mode === 'dead-story' ? 'story' : this.mode === 'open-long' || this.mode === 'dead-long' ? 'long' : 'short');
      const dead = this.mode === 'dead' || this.mode === 'dead-long' || this.mode === 'dead-story';
      const run = restored?.open ? restored : newRun(seed, [], many);
      this.run = run; this.before = save(run);
      const trucks = effConds.includes('one-truck-six') ? 1 : trucksFor(this.people || this.many);
      const wrecks = weekly ? [...this.weeklyWrecks()] : undefined;
      this.launch({ mode: 'open', seed: run.seed, open: { seed: run.seed, trucks, length, track: effTrack, trip: true, dead, haul, checkpoint: run.open, blueprints, startLeg: restored?.open ? 0 : startLeg, weekly, conditions: effConds, wrecks, sling: this.sling && !weekly } });
      return;
    }
    if (this.mode === 'road') {
      if (saved) {
        if (this.signer) {
          const res = this.signer.verify(saved);
          this.run = res.ok ? res.payload : null;
          if (res.ok) this.all({ t: 'save-status', verified: res.verified, kid: res.kid });
        } else {
          const res = loadSaveText(saved);
          this.run = res.run;
          if (res.run) this.all({ t: 'save-status', verified: false, kid: res.envelope?.kid ?? null });
        }
      } else this.run = null;
      if (this.run?.phase !== 'truck') this.run = null;
      this.run ??= newRun(seed, []);
      enlist(this.run, this.many);
      this.news = ''; this.phase = 'truck';
      return;
    }
    this.run = null; this.before = '';
    if (this.mode === 'skirmish') { this.launch({ mode: 'skirmish', seed }); return; }
    const hold = this.mode === 'holdout', roadMode = hold ? 'holdout' : 'extract', kinds = ['town', 'wadi', 'depot', 'checkpoint'] as const;
    this.launch({ mode: 'road', seed, leg: { seed, node: hold ? 12 : 4, kind: hold ? 'finale' : kinds[seed % 4], act: hold || seed % 2 ? 2 : 1 }, road: { mode: roadMode, heat: 0, crew: newRun(seed, [], many).crew, contract: null, nicknames: {} } });
  }
  private drive(node: number): void {
    const run = this.run!;
    enlist(run, this.many);
    const s = setupFor(run, node);
    if (!s) return;
    this.node = node; this.before = save(run);
    depart(run);
    this.launch({ mode: 'road', seed: randomInt(1, 1e9), ...s });
  }
  private launch(s: Omit<Start, 'gen'>): void {
    this.stop();
    const gen = ++this.gen, here = this.seats.flatMap((p, i) => (p?.here ? [i] : [])), mine = (f: () => void) => { if (gen === this.gen) f(); };
    this.start = { gen, ...s }; this.phase = 'play'; this.bodies = []; this.checkpointAt = 0;
    for (const p of this.seats) { if (p) p.ready = false; p?.line?.say({ t: 'start', start: this.start }); }
    const opts: MatchOptions = { mode: s.mode, rttMs: 0, lossPct: 0, bots: 0, seed: s.seed, leg: s.leg, road: s.road, open: s.open, online: true, difficulty: this.difficulty, rules: RULES, tuning: {} };
    const events: FightEvents = {
      out: (seat, data) => mine(() => this.seats[seat]?.line?.game(data)),
      who: (bodies) => mine(() => { this.bodies = bodies; this.all({ t: 'who', bodies }); }),
      checkpoint: (cp) => mine(() => {
        if (!this.run || cp.weekly) return;
        this.run.open = cp; this.run.heat = cp.heat; this.run.scrap = cp.scrap;
        this.before = save(this.run); this.checkpointAt = this.clock();
        if (this.hostMode) {
          this.all({ t: 'save', envelope: { kid: 'host', v: 6, payload: save(this.run), mac: '' }, unverified: true });
        } else if (this.signer) {
          const envelope = this.signer.sign(this.run);
          if (envelope) this.all({ t: 'save', envelope });
        }
        this.onChange();
      }),
      over: (result, won, wave, progress) => mine(() => this.over(result, won, wave, progress)),
      crash: () => mine(() => {
        if (this.hostMode) this.news = 'Host disconnected — ready to resume at the last checkpoint';
        this.over(null, false, 0, 0);
      }),
    };
    const hostLine = this.seats[this.host]?.line;
    if (this.hostMode && hostLine) {
      this.fight = new RemoteFight(this.host, { sendControl: (m) => hostLine.say(m), sendBinary: (f) => hostLine.game(f) }, opts, gen, here, events);
    } else {
      this.fight = this.begin(opts, gen, here, events);
    }
  }
  private stop(): void { this.fight?.stop(); this.fight = null; this.start = null; this.gen++; }
  private over(result: LegResult | null, won: boolean, wave: number, progress: number): void {
    this.stop();
    const { run } = this;
    if (this.mode === 'weekly' && this.onWeeklyOver) {
      const crew = this.seats[this.host]?.name ?? 'Crew';
      const distM = Math.round(run?.open?.distance ?? progress * 1000);
      const t0 = run?.open?.trucks?.[0];
      const part = t0?.kit?.find((b) => b > 0) ?? 0;
      const paint = t0?.looks?.[0] ?? 0;
      this.onWeeklyOver(crew, distM, distM, !won && part > 0 ? { paint, part } : undefined);
    }
    if (run && result) { const n = run.route[this.node], t = result.seconds; finishLeg(run, this.node, result); this.news = `${n.name}, ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; }
    // The game broke rather than ended: back to the truck, nothing lost.
    else if (run) run.phase = 'truck';
    this.phase = run?.phase === 'truck' ? 'truck' : 'lobby';
    this.all({ t: 'over', result, won: run ? run.won || (won && run.phase === 'truck') : won, wave, progress });
    this.tell();
    if (this.phase === 'lobby') { this.run = null; this.onChange(); }
  }

  all(m: FromRoom): void { for (const p of this.seats) p?.line?.say(m); }
  private tell(): void {
    this.onChange();
    const seats = this.seats.map((p) => p && { name: p.name, ready: p.ready, here: p.here });
    this.all({ t: 'room', room: { code: this.code, mode: this.mode, track: this.track, conditions: this.conditions, difficulty: this.difficulty, hostMode: this.hostMode, host: this.host, seats, phase: this.phase, run: this.run, news: this.news } });
  }
}

export class Rooms {
  readonly list = new Map<string, Room>();
  private readonly begin: StartFight;
  readonly most: number;
  /** Told of every room that changed, and of every one that is gone. */
  onChange: (r: Room) => void = () => {};
  onGone: (r: Room) => void = () => {};
  onWeeklyOver?: (crew: string, distanceM: number, score: number, wreck?: { paint: number; part: number }) => void;
  private readonly fits: () => boolean;
  private readonly signer: SaveSigner | null;
  private readonly weeklyWrecks: () => readonly FallenWreck[];
  constructor(begin: StartFight, most: number, fits: () => boolean = () => true, signer: SaveSigner | null = null, weeklyWrecks: () => readonly FallenWreck[] = () => []) {
    this.begin = begin; this.most = most; this.fits = fits; this.signer = signer; this.weeklyWrecks = weeklyWrecks;
  }
  private add(code: string): Room { const r = new Room(code, this.begin, Date.now, this.fits, this.signer, this.weeklyWrecks); r.onChange = () => { if (this.list.get(code) === r) this.onChange(r); }; r.onWeeklyOver = (c, d, s, w) => this.onWeeklyOver?.(c, d, s, w); this.list.set(code, r); return r; }
  private drop(r: Room): void { r.close(); this.list.delete(r.code); this.onGone(r); }
  restore(code: string, s: Saved): boolean {
    if (this.list.size >= this.most || this.list.has(code)) return false;
    const ok = this.add(code).restore(s);
    if (!ok) this.list.delete(code);
    return ok;
  }
  make(maker = ''): Room | null {
    const now = Date.now(), empty = (r: Room): boolean => !r.people && now - r.emptyAt > 60_000, drop = (r?: Room): void => { if (r) this.drop(r); }, all = () => [...this.list.values()].sort((a, b) => a.emptyAt - b.emptyAt);
    if (maker && all().filter((r) => r.maker === maker).length >= OWN) drop(all().find((r) => r.maker === maker && !r.people));
    if (maker && all().filter((r) => r.maker === maker).length >= OWN) return null;
    // Full: only the room that has stood empty longest goes, and only if its people had time to come back.
    if (this.list.size >= this.most) drop(all().find(empty));
    if (this.list.size >= this.most || !this.fits()) return null;
    let code = '';
    do code = Array.from({ length: ROOM.code }, () => ROOM.letters[randomInt(ROOM.letters.length)]).join(''); while (this.list.has(code));
    const r = this.add(code);
    r.maker = maker;
    return r;
  }
  sweep(): void { for (const r of this.list.values()) { r.sweep(); if (r.stale) this.drop(r); } }
}
