import { RoadPhase } from './road-types.ts';
// One running game on the server side: level, world, host and the control messages a menu or a test may send.
// The browser runs it in a worker (client/src/host.worker.ts); Node tests run it directly.
import { standing } from './arsenal.ts';
import type { LegResult, OpenCheckpoint, RoadSetup } from './road-types.ts';
import { Road } from './road.ts';
import { command } from './squad.ts';
import { newRun } from './run.ts';
import { Skirmish } from './skirmish.ts';
import { LIMB_NAMES, LimbBit, Move, Op, isOrder } from './contracts.ts';
import type { Level } from './collide.ts';
import { COMPOUND } from './compound.ts';
import { Mind } from './ai.ts';
import { YARD } from './yard.ts';
import { makeLeg, type Leg, type LegKind } from './gen/leg.ts';
import { Loopback, ServerHost, type Client, type Transport } from './net.ts';
import type { Rules } from './player.ts';
import { Land } from './land.ts';
import { Horde, ZKind } from './horde.ts';
import { Mechanics } from './mechanics.ts';
import { T } from './truck.ts';
import { Ultimates } from './ultimates.ts';
import { Open, openLevel, type OpenSpec } from './open.ts';
import { CHUNK } from './frame.ts';
import { HERO_Z, heroesOf } from './gen/stream-art.ts';
import { DT, TICK_HZ, TUNING, type Difficulty } from './tuning.ts';
import { Brains, World, type Player } from './world.ts';

export type Mode = 'range' | 'yard' | 'sandbox' | 'skirmish' | 'road' | 'open';
export const MODES: readonly Mode[] = ['range', 'yard', 'sandbox', 'skirmish', 'road', 'open'];
/** Names a generated leg: both sides build it from this. */
export interface LegSpec { seed: number; node: number; kind: LegKind; act: 1 | 2 }
export type DummyKind = 'still' | 'walking' | 'armoured' | 'friend';
/** How much of a clear day's range is left to anybody's eyes. */
const SIGHT = { day: 1, dusk: 0.85, night: 0.5, clear: 1, dust: 0.55, rain: 0.8 };
let made: { key: string; leg: Leg } | null = null;
/** The leg for these numbers; the last one is kept. */
export function legOf(s: LegSpec): Leg {
  const key = `${s.seed}/${s.node}/${s.kind}/${s.act}`;
  if (made?.key !== key) {
    const leg = makeLeg(s.seed, s.node, s.kind, s.act);
    leg.level.chassis = leg.chassis; leg.level.cameras = leg.cameras;
    made = { key, leg };
  }
  return made.leg;
}
export const levelOf = (mode: Mode, leg?: LegSpec, open?: OpenSpec): Level => (open ? openLevel(open) : leg ? legOf(leg).level : mode === 'yard' ? YARD : COMPOUND);

export interface MatchOptions {
  mode: Mode; rttMs: number; lossPct: number;
  /** Load-test bodies, instead of the mode's own. */
  bots: number;
  seed?: number;
  /** Skirmish: begin at this wave. */
  wave?: number;
  /** The generated leg to play on, instead of a fixed level. */
  leg?: LegSpec;
  /** The open road: which one, and how many trucks. */
  open?: OpenSpec;
  /** What drives onto that leg; a fresh crew when left out. */
  road?: RoadSetup;
  /** Played on a server: nobody sits at the controls until `attach`. */
  online?: boolean;
  /** Slice 9: zombie mixer on Holdout / Road legs. */
  zombies?: boolean;
  /** Combat difficulty ('easy' | 'medium' | 'hard'); defaults to 'hard' (1×) when omitted by tests. */
  difficulty?: Difficulty;
  rules: Partial<Rules>;
  /** Numbers of `TUNING` that differ from the shipped ones. */
  tuning: Record<string, Record<string, number>>;
}
/** What the page may ask of a running match, besides sending commands. */
export type Control =
  | { k: 'rules'; rules: Partial<Rules> }
  | { k: 'difficulty'; difficulty: Difficulty }
  | { k: 'respawn' } | { k: 'reset' } | { k: 'clear' }
  | { k: 'dummy'; kind: DummyKind; x: number; y: number; z: number; yaw: number }
  | { k: 'sever'; id: number; bit: number } | { k: 'hurt'; bit: number; amount: number }
  | { k: 'teleport'; x: number; y: number; z: number; /** Bring the crew. */ all?: boolean }
  | { k: 'net'; rttMs: number; lossPct: number }
  /** For tests: an ultimate in hand, a core at our feet, a broken part (0 to 8) on the nearest truck, some of the dead `far` metres ahead (or in a ring of `spread`), no more of them by themselves. */
  | { k: 'give'; /** Trouble for the nearest truck (fault-kinds.ts), after `soon` seconds. */ fault?: number; soon?: number; /** To the first stop of that kind on the road, a little before it. */ stop?: 'power' | 'fuel'; /** To this landmark of the road, `far` metres before it. */ hero?: number; /** To this many metres down the road. */ along?: number; /** To the first happening of this kind (`HapKind`) or, below 0, number -1-n of the road; `far` metres before it. */ happen?: number; ult?: number; core?: number; part?: number; dead?: number; kind?: number; far?: number; spread?: number; calm?: boolean; power?: number; glass?: number; go?: number; giant?: number; /** Junk to wear (junk.ts), who goes down (-1: oneself), scrap. */ junk?: number; /** On the nearest truck: module and tier in this mount (`packUp`), as [mount, pack] pairs, and a full battery and flares. */ kit?: [number, number][]; /** Into this seat of the nearest truck; a machine in it makes room. */ seat?: number; /** Health of its two headlights. */ lamps?: [number, number]; /** The dead at these places on it (`CLING_SLOTS`). */ climb?: number[]; /** To this roadblock, closed even by day; `far` metres before it. */ block?: number; all?: boolean; end?: boolean; down?: number[]; scrap?: number }
  | { k: 'tune'; group: string; key: string; value: number };

const round = (n: number) => +n.toFixed(3);
/** Load-test bodies never run dry or die. */
const endless = (p: Player, w: World): void => { p.s.ammo0 = 30; w.restore(p); Brains.busy(p, w); };

/** How good a body is to step into: standing first, then limbs, then how whole and how charged. */
const fitness = (p: Player): number => {
  let limbs = 0, whole = 0;
  for (let i = 0; i < p.integrity.length; i++) if (p.s.mask & (1 << i)) { limbs++; whole += p.integrity[i]; }
  return (standing(p) ? 1e6 : 0) + limbs * 1e4 + whole + p.s.power;
};

export class Match {
  readonly world: World;
  readonly host: ServerHost;
  /** Fakes delay and loss; with none it is the direct connection. */
  readonly link: Loopback;
  readonly mode: Mode;
  now = 0;
  readonly skirmish: Skirmish | null = null;
  readonly road: Road | null = null;
  readonly open: Open | null = null;

  constructor(o: MatchOptions) {
    this.mode = o.mode;
    for (const [g, values] of Object.entries(o.tuning)) for (const [k, v] of Object.entries(values)) tune(g, k, v);
    const level = levelOf(o.mode, o.leg, o.open), land = o.open ? new Land() : undefined, w = this.world = new World(level, land);
    w.difficulty = o.difficulty ?? 'hard';
    Object.assign(w.rules, o.rules);
    const leg = o.leg && legOf(o.leg);
    this.sight = Mind.sight = leg ? SIGHT[leg.time] * SIGHT[leg.weather] : 1;
    if (land) this.open = new Open(w, land, o.open!);
    this.host = new ServerHost(w);
    if (this.open?.trip) this.host.road = this.open.trip.view;
    else if (this.open?.dead) this.host.road = this.open.dead.view;
    else if (this.open?.haul) { this.host.road = this.open.haul.view; this.host.giant = this.open.haul.giant; }
    else if (o.zombies && !w.horde) w.horde = new Horde(w, o.seed ?? 7);
    this.host.happenings = (this.open?.trip ?? this.open?.dead)?.happenings ?? null;
    this.link = new Loopback(o.rttMs / 2000, o.lossPct / 100);
    const me = o.online ? (this.open && w.players[0]) || w.add(0, level.spawn) : this.host.join(this.link.server, 0, level.spawn);
    if (o.bots) for (let i = 0; i < o.bots; i++) w.add(i % 2 ? 1 : 2, { x: -8 + (i % 8) * 2.6, y: 0, z: -7 + (i % 3) * 3 + (i >> 3) * 5, yaw: 0 }, endless);
    else if (o.mode === 'skirmish') { this.skirmish = new Skirmish(w, me, o.seed ?? 1); this.skirmish.wave = Math.max(0, Math.min(4, (o.wave ?? 1) - 1)); w.onOp = this.orders(w.onOp!); }
    else if (o.mode === 'road' && leg) {
      const setup = o.road ?? { mode: 'road', heat: 0, crew: newRun(o.leg!.seed, []).crew, contract: null, nicknames: {} };
      this.road = new Road(w, me, leg, setup, (o.seed ?? o.leg!.seed) + o.leg!.node * 7919);
      this.host.road = this.road.view;
      w.onOp = this.orders((p, op, arg) => { if (isOrder(op)) command(w, this.road!.squads.slice(0, 1), p, op, arg); });
    } else if (o.mode !== 'sandbox' && o.mode !== 'open') level.dummies.forEach((d, i) => w.add(1, d, Brains.dummy(i === 2), true));
    if (o.online) this.seats();
  }

  /** How far anybody sees here; several matches may share one program. */
  private readonly sight: number;
  private get sides() { return this.skirmish ?? this.road; }
  private seats(): void {
    // Until somebody sits down, a machine drives itself.
    const sk = this.sides, me = this.world.players[0];
    if (sk) sk.squads[0].add(me, sk.nav, 1).leash = 9;
  }
  /** Sit somebody down: in the body they had, or the machine of that crew slot, if nobody else has it; otherwise in the best machine there is, a head at worst, or a new one. */
  attach(link: Transport, slot = -1, own: Player | null = null): Client {
    const sk = this.sides;
    if (!sk) {
      // Open road or sandbox online: one of the crew becomes theirs, or with none left a new machine beside them.
      let p = this.open?.take(own);
      if (!p && slot === 0 && !this.host.clients.some((c) => c.player === this.world.players[0]) && !this.world.players[0]?.brain) p = this.world.players[0];
      if (!p) {
        const ref = this.host.clients.find((c) => c.player.s.alive)?.player.s ?? this.world.level.spawn;
        p = this.world.add(0, { x: ref.x + (slot & 1 ? 1.8 : -1.8), y: ref.y + 0.2, z: ref.z - 2, yaw: ref.yaw });
      }
      return this.host.attach(link, p);
    }
    const q = sk.squads[0], { road } = this;
    const m = (own ? q.minds.find((n) => n.p === own && own.s.alive) : undefined) ?? (road && slot >= 0 ? q.minds.find((n) => n.p.s.alive && road.slotOf(n.p) === slot) : undefined)
      ?? q.minds.filter((n) => n.p.s.alive).sort((a, b) => fitness(b.p) - fitness(a.p))[0];
    let p = m?.p ?? own ?? undefined;
    if (p) q.drop(p.id); // With nobody left to take over, they watch from where they fell.
    else {
      const by = this.host.clients.find((c) => c.player.s.alive)?.player.s ?? this.world.level.spawn;
      p = this.world.add(0, { x: by.x, y: by.y + 0.1, z: by.z, yaw: by.yaw });
      this.road?.crew.push(p);
    }
    const c = this.host.attach(link, p);
    this.follow();
    return c;
  }
  /** They left: the machine carries on by itself. */
  detach(c: Client): void {
    const sk = this.sides;
    this.host.detach(c);
    if (!sk) { if (this.world.byId(c.player.id)) this.open?.give(c.player); return; }
    if (this.world.byId(c.player.id)) sk.squads[0].add(c.player, sk.nav, 1).leash = 9;
    this.follow();
  }
  /** Machines keep to a person, if there is one. */
  private follow(): void {
    const sk = this.sides!, who = this.host.clients.find((c) => c.player.s.alive)?.player;
    if (!who) return;
    for (const q of this.skirmish ? sk.squads.slice(0, 2) : [sk.squads[0]]) if (q.followed?.brain) q.followed = who;
  }

  /** Orders go to the squads; taking over another body goes through the host. */
  private orders(next: NonNullable<World['onOp']>): NonNullable<World['onOp']> {
    return (p, op, arg) => { if (op === Op.TAKE_OVER) this.takeOver(p); else next(p, op, arg); };
  }
  /** The next living machine becomes the player's; the old body gets its mind when it returns. */
  private takeOver(p: Player): void {
    const c = this.host.clients.find((q) => q.player === p), sk = this.skirmish ?? this.road;
    if (!c || !sk || (p.s.alive && p.s.move !== Move.HEAD)) return;
    const q = sk.squads[0], m = q.minds.find((n) => standing(n.p));
    if (!m) return;
    q.drop(m.p.id);
    this.host.possess(c, m.p);
    q.add(p, sk.nav, 0.85).leash = 9;
    q.followed = m.p;
    if (sk === this.skirmish) sk.squads[1].followed = m.p;
  }

  tick(): void {
    Mind.sight = this.sight;
    this.skirmish?.tick();
    this.road?.tick();
    this.open?.tick();
    this.host.tick(this.now);
    this.now += DT;
  }

  control(m: Control): void {
    const w = this.world, me = this.host.clients[0].player;
    switch (m.k) {
      case 'rules': Object.assign(w.rules, m.rules); break;
      case 'difficulty': w.difficulty = m.difficulty; break;
      case 'respawn': if (w.autoRespawn) w.respawn(me); break;
      case 'reset': for (const p of w.players) w.respawn(p); break;
      case 'clear': for (const p of [...w.players]) if (p !== me) w.remove(p.id); break;
      case 'dummy': {
        if (w.players.length > 24) break;
        // A friend: a machine that stands there, to lend to, carry and start again.
        const p = m.kind === 'friend' ? w.add(0, { x: m.x, y: m.y, z: m.z, yaw: m.yaw }, Brains.still) : w.add(1, { x: m.x, y: m.y, z: m.z, yaw: m.yaw }, Brains.dummy(m.kind === 'walking'), true);
        if (m.kind === 'armoured') { p.tough = 2; p.armour = 5; p.mass = 150; w.respawn(p); }
        break;
      }
      case 'sever': { const p = w.byId(m.id < 0 ? me.id : m.id); if (p) w.sever(p, m.bit); break; }
      case 'hurt': w.damage(me, me.id, m.bit, m.amount, me.s.x, me.s.y + 1.3, me.s.z, 0, 0, -1, 0); break;
      case 'teleport': for (const p of m.all ? this.road?.crew ?? [me] : [me]) if (p === me || standing(p)) { Object.assign(p.s, { x: m.x, y: m.y, z: m.z, vx: 0, vy: 0, vz: 0, move: p.s.move >= Move.HEAD ? p.s.move : Move.GROUND, grounded: 0, rope: 0 }); } break;
      case 'net': this.link.latency = m.rttMs / 2000; this.link.loss = m.lossPct / 100; break;
      case 'give': {
        const s = me.s, u = w.ultimates ??= new Ultimates(w, 1), sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
        w.mechanics ??= new Mechanics(w, 1);
        if (m.go !== undefined && this.open?.haul) this.open.haul.skip(m.go, m.giant);
        if (m.ult !== undefined) { s.powerId = m.ult; s.powerCd = 0; s.powerFeed = 0; s.power = m.power ?? 100; }
        if (m.junk !== undefined) for (const p of w.players) if (p === me || (m.all && p.team === 0)) { p.s.junk = m.junk; w.refit(p); }
        const purse = this.open?.haul ?? this.open?.dead ?? this.open?.trip;
        if (m.scrap !== undefined && purse) purse.scrap = m.scrap;
        const trip = this.open?.dead ?? this.open?.trip;
        if (m.stop && trip) { const to = trip.network.stops.find((q) => (m.stop === 'power' ? q.power : q.kind === 'fuel')); if (to) trip.applyCheckpoint({ ...trip.checkpoint, distance: to.z + (m.stop === 'power' ? 144 : -25) }); }
        if (m.along !== undefined && trip) trip.applyCheckpoint({ ...trip.checkpoint, distance: m.along });
        if (m.hero !== undefined && trip) { const h = heroesOf(this.open!.stream.road)[m.hero]; if (h) trip.applyCheckpoint({ ...trip.checkpoint, distance: h.chunk * CHUNK + HERO_Z - (m.far ?? 90) }); }
        if (m.happen !== undefined && trip) { const h = trip.happenings.plan.find((q) => (m.happen! < 0 ? q.i === -1 - m.happen! : q.kind === m.happen)); if (h) trip.applyCheckpoint({ ...trip.checkpoint, happened: [], distance: h.z - (m.far ?? 90) }); }
        if (m.block !== undefined && trip) { const b = trip.roadblocks.plan[m.block]; trip.roadblocks.always = true; if (b) trip.applyCheckpoint({ ...trip.checkpoint, distance: b.z - (m.far ?? 400) }); if (b) trip.roadblocks.state[b.i] = 0; }
        if (m.end && purse) purse.view.phase = RoadPhase.WON;
        for (const id of m.down ?? []) { const p = id < 0 ? me : w.byId(id); if (p) w.kill(p, p.id); }
        if (m.fault && this.open) { const v = w.fleet.of(me) ?? w.fleet.list.find((q) => q.live); if (v) this.open.faults.begin(v, m.fault, m.soon ?? 2); }
        if (m.kit) { const v = w.fleet.of(me) ?? w.fleet.list.find((q) => q.live && q.kind < 4); if (v) { for (const [at, pack] of m.kit) v.kit[at] = pack; v.s[T.CHARGE] = 1; v.s[T.FLARES] = 4; v.changed = v.touched = w.tick; } }
        if (m.lamps) { const v = w.fleet.of(me) ?? w.fleet.list.find((q) => q.live && q.kind < 4); if (v) { v.s[T.LAMP_L] = m.lamps[0]; v.s[T.LAMP_R] = m.lamps[1]; v.changed = v.touched = w.tick; } }
        if (m.seat !== undefined) { const v = w.fleet.of(me) ?? w.fleet.list.find((q) => q.live && q.kind < 4), o = v && v.seats[m.seat] >= 0 ? w.byId(v.seats[m.seat]) : undefined; if (v && o !== me && !(o && !o.brain)) { if (o) w.fleet.leave(o, false, true); if (me.s.seat) w.fleet.leave(me, false, true); w.fleet.enter(me, v, m.seat); } }
        if (m.core !== undefined) u.dropCore(s.x + sy * 2, s.y, s.z + cy * 2, m.core);
        if (m.part !== undefined || m.glass) { const v = w.fleet.list.filter((q) => q.live).sort((a, b) => Math.hypot(a.s[T.X] - s.x, a.s[T.Z] - s.z) - Math.hypot(b.s[T.X] - s.x, b.s[T.Z] - s.z))[0]; if (v && m.part !== undefined) w.fleet.setPart(v, m.part, 1); if (v && m.glass) for (let i = 0; i < 6; i++) w.fleet.breakPane(v, i, m.glass); }
        if (m.climb) { const v = w.fleet.of(me) ?? w.fleet.list.find((q) => q.live && q.kind < 4), h = w.horde ??= new Horde(w, 7); if (v) for (const slot of m.climb) h.hang(v, slot); }
        if (m.dead || m.calm) {
          const h = w.horde ??= new Horde(w, 7), far = m.far ?? 20, wide = m.spread ?? 5;
          if (m.calm) { h.directorOn = false; h.clear(); }
          for (let i = 0; i < (m.dead ?? 0); i++) { const a = i * 2.4, r = wide * Math.sqrt((i + 0.5) / m.dead!), x = s.x + sy * far + Math.cos(a) * r, z = s.z + cy * far + Math.sin(a) * r; h.spawn(x, w.floor(x, s.y + 6, z), z, m.kind ?? ZKind.RUNNER, s.yaw + Math.PI, true); }
        }
        break;
      }
      case 'tune': tune(m.group, m.key, m.value); break;
    }
  }

  /** The truth about everyone, for tests. */
  report() {
    return {
      minds: (this.skirmish ?? this.road)?.squads.flatMap((q) => q.minds.map((m) => m.plan())) ?? [],
      tick: this.world.tick, seconds: round(this.world.tick / TICK_HZ),
      bodies: this.world.players.map((p) => ({
        id: p.id, team: p.team, pos: [p.s.x, p.s.y, p.s.z].map(round), move: p.s.move, fluid: round(p.s.fluid), parts: p.s.parts, integrity: Array.from(p.integrity, (n) => Math.round(n)), cover: p.s.cover, peek: round(p.s.peek), alive: !!p.s.alive,
        missing: LIMB_NAMES.filter((n) => !(p.s.mask & LimbBit[n])),
      })),
    };
  }
}
export type Report = ReturnType<Match['report']>;

export function tune(group: string, key: string, value: number): void {
  const g = (TUNING as unknown as Record<string, Record<string, number>>)[group];
  if (g && typeof g[key] === 'number' && Number.isFinite(value)) g[key] = value;
}

// ---------------------------------------------------------------- the clock and the wire between page and worker

/** Page to worker. `gen` numbers the matches, so nothing from an old one is mixed into the next. */
export type ToHost =
  | { t: 'start'; gen: number; options: MatchOptions; seats?: number[] }
  | { t: 'cmd'; gen: number; data: ArrayBuffer; n: number; back: ArrayBuffer[] }
  | { t: 'seat-join'; gen: number; seat: number; fresh: boolean }
  | { t: 'seat-gone'; gen: number; seat: number }
  | { t: 'seat-cmd'; gen: number; seat: number; data: ArrayBuffer; n: number }
  | { t: 'control'; m: Control }
  | { t: 'pause'; on: boolean }
  | { t: 'step'; id: number }
  | { t: 'report'; id: number };
export type FromHost =
  | { t: 'snap'; gen: number; data: ArrayBuffer; n: number; back: ArrayBuffer[] }
  | { t: 'seat-snap'; gen: number; seat: number; data: ArrayBuffer; n: number }
  | { t: 'seat-who'; gen: number; bodies: number[] }
  | { t: 'seat-checkpoint'; gen: number; cp: OpenCheckpoint }
  | { t: 'seat-over'; gen: number; result: LegResult | null; won: boolean; wave: number; progress: number }
  | { t: 'reply'; id: number; report: Report }
  | { t: 'result'; gen: number; result: LegResult }
  | { t: 'perf'; ms: number; worst: number };

export const WIRE = 2048;
/** Drives a match at a fixed 60 Hz from any clock, and carries packets through `post`. Needs no browser. */
export class HostLoop {
  match: Match | null = null;
  paused = true;
  private gen = 0;
  private last = -1;
  private owed = 0;
  private told = false;
  private readonly spare: ArrayBuffer[] = [];
  private readonly post: (m: FromHost, transfer: ArrayBuffer[]) => void;
  private readonly clock: () => number;
  private readonly times = new Float64Array(120);
  private timed = 0;
  /** Slice 14 Stage 4: multi-seat Host Mode clients keyed by seat index. */
  private readonly seats = new Map<number, { client: Client; queue: Uint8Array[] }>();
  private readonly bodies: number[] = [];
  private hosted = false;
  /** `clock` in milliseconds. */
  constructor(post: (m: FromHost, transfer: ArrayBuffer[]) => void, clock: () => number) { this.post = post; this.clock = clock; }

  private attachSeat(seat: number, fresh: boolean, slot = -1): void {
    const m = this.match;
    if (!m) return;
    const prev = this.seats.get(seat);
    if (prev) { m.detach(prev.client); this.seats.delete(seat); }
    const queue: Uint8Array[] = [];
    const link = {
      send: (d: Uint8Array) => {
        const copy = new Uint8Array(d.byteLength);
        copy.set(d);
        this.post({ t: 'seat-snap', gen: this.gen, seat, data: copy.buffer, n: copy.byteLength }, [copy.buffer]);
      },
      receive: () => queue.shift() ?? null,
    };
    const own = !fresh && this.bodies[seat] !== undefined ? m.world.byId(this.bodies[seat]) ?? null : null;
    const client = m.attach(link, slot, own);
    this.seats.set(seat, { client, queue });
    this.bodies[seat] = client.player.id;
    this.post({ t: 'seat-who', gen: this.gen, bodies: [...this.bodies] }, []);
  }

  receive(m: ToHost): void {
    switch (m.t) {
      case 'start':
        this.seats.clear();
        this.bodies.length = 0;
        this.hosted = Array.isArray(m.seats) && m.seats.length > 0;
        this.match = new Match(this.hosted ? { ...m.options, online: true } : m.options);
        this.gen = m.gen;
        this.owed = 0; this.told = false;
        if (this.hosted && m.seats) {
          const onCp = (cp: OpenCheckpoint) => this.post({ t: 'seat-checkpoint', gen: this.gen, cp }, []);
          if (this.match.open?.trip) this.match.open.trip.onCheckpoint = onCp;
          if (this.match.open?.dead) this.match.open.dead.onCheckpoint = onCp;
          if (this.match.open?.haul) this.match.open.haul.onCheckpoint = onCp;
          for (const seat of m.seats) this.attachSeat(seat, true, seat);
          this.paused = false;
        }
        // So there is something to draw behind a menu.
        for (let i = 0; i < 4; i++) this.tick();
        break;
      case 'seat-join':
        if (m.gen === this.gen && this.hosted) this.attachSeat(m.seat, m.fresh);
        break;
      case 'seat-gone':
        if (m.gen === this.gen && this.hosted) {
          const s = this.seats.get(m.seat);
          if (s && this.match) { this.match.detach(s.client); this.seats.delete(m.seat); }
        }
        break;
      case 'seat-cmd':
        if (m.gen === this.gen && this.hosted) {
          const s = this.seats.get(m.seat);
          if (s) s.queue.push(new Uint8Array(m.data, 0, m.n));
        }
        break;
      case 'cmd':
        if (m.gen === this.gen) this.match?.link.client.send(new Uint8Array(m.data, 0, m.n));
        this.spare.push(m.data, ...m.back);
        break;
      case 'control': this.match?.control(m.m); break;
      case 'pause': this.paused = m.on; this.last = -1; break;
      case 'step': this.tick(); this.post({ t: 'reply', id: m.id, report: this.match!.report() }, []); break;
      case 'report': if (this.match) this.post({ t: 'reply', id: m.id, report: this.match.report() }, []); break;
    }
  }

  /** Call often. Runs however many ticks are due, at most five at once. */
  wake(): void {
    const now = this.clock();
    if (this.paused || !this.match || this.last < 0) { this.last = now; return; }
    this.owed = Math.min(this.owed + (now - this.last) / 1000, DT * 5);
    this.last = now;
    while (this.owed >= DT) { this.owed -= DT; this.tick(); }
  }

  private tick(): void {
    const m = this.match!, t0 = this.clock();
    m.tick();
    this.times[this.timed++ % 120] = this.clock() - t0;
    for (let d = m.link.client.receive(m.now); d; d = m.link.client.receive(m.now)) {
      const data = this.spare.pop() ?? new ArrayBuffer(WIRE);
      new Uint8Array(data).set(d);
      // The page sends twice as often as it hears back, so its buffers go home in pairs.
      const back = this.spare.length > 4 ? this.spare.splice(0, 2) : [];
      this.post({ t: 'snap', gen: this.gen, data, n: d.length, back }, [data, ...back]);
    }
    if (this.hosted) {
      const trip = m.open?.trip ?? m.open?.dead ?? m.open?.haul;
      if (trip && !this.told && trip.view.phase >= RoadPhase.WON) {
        this.told = true;
        this.post({ t: 'seat-over', gen: this.gen, result: null, won: trip.view.phase === RoadPhase.WON, wave: trip.view.wave, progress: trip.view.progress }, []);
      }
      if (m.road?.result && !this.told) {
        this.told = true;
        this.post({ t: 'seat-over', gen: this.gen, result: m.road.result, won: m.road.result.won, wave: m.road.view.wave, progress: m.road.view.progress }, []);
      }
    } else if (m.road?.result && !this.told) { this.told = true; this.post({ t: 'result', gen: this.gen, result: m.road.result }, []); }
    if (this.timed % 60 === 0) { const s = Array.from(this.times).sort((a, b) => a - b); this.post({ t: 'perf', ms: s[60], worst: s[118] }, []); }
  }
}
