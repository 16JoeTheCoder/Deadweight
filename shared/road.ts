// One leg of the road trip as the server runs it: who is out there, who has seen you, what there is to take, and how it ends.
// Extraction is one leg with a thing to steal; Holdout and the finale are waves against a place.
import { isHead, standing } from './arsenal.ts';
import { isDown } from './player.ts';
import { Ev, FULL_BODY_MASK, Kit, LimbBit, Move, Note, PartMode, Rope, allied, isPlate, originOf, setOrigin } from './contracts.ts';
import { newTrace } from './collide.ts';
import type { Leg, Slot } from './gen/leg.ts';
import { PRESETS, STOCK, encode, loadout, type Loadout } from './gunsmith.ts';
import { nextSeed, rand, segSeg } from './math.ts';
import { PARTS as GUN_PARTS } from './parts.ts';
import { Mind, Role } from './ai.ts';
import { Nav } from './nav.ts';
import { DroneState, Loot, RoadPhase, lootKind, newRoadView, type ChassisKind, type CrewBody, type LegResult, type RoadSetup, type RoadView } from './road-types.ts';
import { Squad } from './squad.ts';
import { DT, ROAD, TICK_HZ } from './tuning.ts';
import type { Extra, Player, World } from './world.ts';

const kit = (long: number, other: number): Loadout => loadout([encode(PRESETS[long].build), encode(PRESETS[other].build), encode(STOCK[2])])!;
const KITS = [kit(3, 6), kit(3, 6), kit(4, 6), kit(5, 6)], MARKSMAN = kit(7, 5), HEAVY = kit(8, 6);
const Guest = { NONE: 0, HUNTER: 1, JAMMER: 2, ROCKET: 3, MARKSMAN: 4, CHIEF: 5, HEAVY: 6 } as const;
interface Drone { x: number; y: number; z: number; yaw: number; state: number; route: number; leg: number; hp: number; sure: number; prey: number; t: number; vy: number }
interface Camera { x: number; y: number; z: number; yaw: number; home: number; sure: number; hp: number; seen: number }
interface Beat { mind: Mind; at: Slot; wait: number; watcher: boolean }
const tr = newTrace(), near = { t: 0 };
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const flat = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

export class Road implements Extra {
  readonly w: World; readonly leg: Leg; readonly nav: Nav; readonly setup: RoadSetup;
  /** The crew's bots, then enemy squads. */
  readonly squads: Squad[];
  readonly view: RoadView = newRoadView();
  result: LegResult | null = null;
  readonly crew: Player[] = [];
  private readonly drones: Drone[] = [];
  private readonly cameras: Camera[] = [];
  private readonly beats: Beat[] = [];
  private seed: number;
  private heat: number;
  private step50 = 0;
  /** Seconds since anybody had eyes on the crew. */
  private quiet = 99;
  private owed: number[] = []; private oweTo = 2;
  private readonly found = { scrap: 0, fuel: 0, parts: [] as number[], upgrades: [] as number[], chassis: [] as ChassisKind[] };
  private readonly stats = { kills: 0, limbsLost: 0, limbsLent: 0, headsCarried: 0, spotted: 0, dronesDown: 0 };
  private chief: Player | null = null;
  private readonly counted = new Set<number>(); private readonly bodies = new Set<number>();
  private readonly whole = new Map<number, number>();
  private vx = 0; private vy = 0; private vz = 0;
  private seconds = 0; private alone = 0; private radioAt = -9999; private shotAt = -9999;
  private readonly holding: boolean;

  constructor(w: World, me: Player, leg: Leg, setup: RoadSetup, seed: number, friends = true) {
    this.w = w; this.leg = leg; this.setup = setup; this.seed = nextSeed(seed); this.heat = setup.heat;
    this.nav = new Nav(leg.level, w.col);
    this.holding = setup.mode === 'holdout' || leg.kind === 'finale';
    w.freeGuns = w.autoRespawn = false; w.extra = this;
    this.squads = [new Squad(seed + 1, true)];
    this.board(me, setup.crew[0]);
    if (friends) for (const c of setup.crew.slice(1)) if (c.state !== 'lost') { const p = w.add(0, this.beside(leg.start, this.crew.length)); this.board(p, c); this.squads[0].add(p, this.nav, MATES); }
    if (setup.mode === 'holdout') for (let i = 0; i < 3; i++) { const p = w.add(0, this.beside(leg.start, this.crew.length)); this.crew.push(p); this.squads[0].add(p, this.nav, MATES); }
    this.squads[0].followed = me;
    this.squads[0].doors = leg.doors;
    this.squads[0].things = () => leg.loot.filter((_, i) => this.view.loot & (1 << i));
    for (const m of this.squads[0].minds) { m.role = Role.FOLLOW; m.leash = 9; }
    // Heads that wait for a body ride in the player's bag, as many as fit.
    for (let i = 1; i < this.crew.length; i++) if (setup.crew.find((c) => c.slot === this.slotOf(this.crew[i]))?.state === 'head') { w.arsenal.pop(this.crew[i], this.crew[i].id, 0, 0, 0); w.arsenal.lift(me, this.crew[i]); }
    leg.cameras.forEach((c) => this.cameras.push({ x: c.x, y: c.y, z: c.z, yaw: c.yaw, home: c.yaw, sure: 0, hp: flat(c, leg.start) < 45 ? 0 : 1, seen: -9999 }));
    // The finale has nothing to carry; everywhere else there is one, and Holdout's stays where it is.
    if (setup.mode === 'holdout' || !this.holding) this.view.cell = { x: leg.objective.x, y: leg.objective.y + 0.5, z: leg.objective.z, holder: -1, burn: 0, have: false };
    this.view.loot = leg.loot.length ? (1 << leg.loot.length) - 1 : 0;
    if (this.holding) { this.view.phase = RoadPhase.HOLD; this.view.timer = 20; } else this.people();
    this.fleet();
    this.note(this.holding ? Note.HOLD : setup.mode === 'extract' ? Note.STEAL : Note.GO, 0);
  }
  private readonly slots = new Map<number, number>();
  slotOf(p: Player): number { return this.slots.get(p.id) ?? -1; }
  private rnd(): number { this.seed = nextSeed(this.seed); return rand(this.seed); }
  private pick<T>(l: readonly T[]): T { return l[Math.floor(this.rnd() * l.length)]; }
  private beside(s: Slot, i: number): Slot { const n = this.nav.nearest(s.x + (i % 3) * 1.5 - 1.5, s.y, s.z + Math.floor(i / 3) * 1.6 + 0.4); return n < 0 ? s : { x: this.nav.x[n], y: this.nav.y[n], z: this.nav.z[n], yaw: s.yaw }; }
  /** Whose screen it is: a person if one still has a body or a head. */
  private get lead(): Player { return this.crew.find((p) => !p.brain) ?? this.crew[0]; }
  private note(kind: number, value: number, at: { x: number; y: number; z: number } = this.lead.s, who = this.lead.id): void { this.w.event(Ev.NOTE, who, 0, kind, value, at.x, at.y, at.z, 0, 0); }

  // ---------------------------------------------------------------- the crew

  /** Put a machine of the run into a body here, as it stood in the truck. */
  board(p: Player, c: CrewBody): void {
    const { w } = this, s = p.s;
    this.crew.push(p); this.slots.set(p.id, c.slot);
    p.tough = c.chassis === 'heavy' ? 1.6 : c.chassis === 'scout' ? 0.65 : 1;
    p.mass = c.chassis === 'heavy' ? 140 : c.chassis === 'scout' ? 70 : 90;
    p.frame = c.chassis === 'heavy' ? ROAD.heavy : c.chassis === 'scout' ? ROAD.scout : 0;
    p.due = 0;
    w.restore(p);
    s.mask = FULL_BODY_MASK;
    for (let i = 0; i < 6; i++) {
      const worn = (c.parts >> (i * 2)) & 3, bit = 1 << i;
      p.integrity[i] *= [1, 0.7, 0.45, 0.2][worn];
      if (i > 1 && !(c.mask & bit)) { s.mask &= ~bit; for (let k = 6; k < 12; k++) if (isPlate(1 << k) && ROAD.plates[k - 6] === bit) s.mask &= ~(1 << k); }
    }
    s.gear = c.gear; s.power = Math.max(20, c.power);
    w.wounds(p);
  }
  /** Whose limbs everybody wears is known only once all are aboard. */
  private lent = false;
  private dress(): void {
    this.lent = true;
    for (const p of this.crew) {
      const c = this.setup.crew.find((q) => q.slot === this.slotOf(p));
      c?.limbs.forEach((from, k) => { const o = this.crew.find((q) => this.slotOf(q) === from); if (from !== c.slot && o && p.s.mask & (4 << k)) setOrigin(p.s, 2 + k, o.id, p.id); });
    }
  }
  private report(): CrewBody[] {
    return this.setup.crew.map((c) => {
      const p = this.crew.find((q) => this.slotOf(q) === c.slot);
      if (!p) return c;
      const s = p.s, head = isHead(p);
      if (!s.alive) return { ...c, state: 'lost' };
      const from = (k: number) => { const o = this.w.byId(originOf(s, 2 + k, p.id)); return o ? Math.max(0, this.slotOf(o)) : c.slot; };
      // Loose limbs of a machine that stands are picked up on the way out.
      let mask = s.mask;
      for (const q of this.w.parts) if (q.live && q.mode !== PartMode.HAULED && q.origin === p.id && !(mask & q.bit) && Math.hypot(q.x - this.leg.exit.x, q.z - this.leg.exit.z) < 40) mask |= q.bit;
      return { ...c, state: head ? 'head' : 'body', mask: head ? FULL_BODY_MASK : mask, parts: head ? 0 : s.parts & 0xfff, power: Math.max(0, Math.round(s.power)), gear: s.gear & 7, limbs: [from(0), from(1), from(2), from(3)] };
    });
  }

  // ---------------------------------------------------------------- the other side

  private enemy(at: Slot, guest: number, squad: Squad, skill: number): Mind {
    const { w } = this, gone = w.players.length > 26 ? w.players.find((p) => p.team === 1 && !p.s.alive && w.tick - p.fell > TICK_HZ * 6) : undefined;
    if (gone) this.forget(gone);
    const p = w.add(1, at);
    w.equip(p, guest === Guest.MARKSMAN ? MARKSMAN : guest === Guest.HEAVY ? HEAVY : this.pick(KITS));
    if (guest === Guest.HEAVY) { p.armour = 3; p.tough = 1.4; w.restore(p); }
    if (guest === Guest.CHIEF) { p.tough = 1.5; w.restore(p); this.chief = p; }
    p.s.gear |= guest === Guest.HUNTER ? Kit.HUNTER : guest === Guest.JAMMER ? Kit.JAMMER : guest === Guest.ROCKET ? Kit.ROCKET : 0;
    const m = squad.add(p, this.nav, skill);
    if (guest === Guest.HUNTER) m.exit = this.leg.exit;
    if (guest === Guest.MARKSMAN) m.far = 40;
    return m;
  }
  private forget(p: Player): void {
    for (const q of this.squads) q.drop(p.id);
    const i = this.beats.findIndex((b) => b.mind.p === p);
    if (i >= 0) this.beats.splice(i, 1);
    this.counted.delete(p.id); this.bodies.delete(p.id);
    this.w.remove(p.id);
  }
  /** Those who are here before you come: small groups on their beats, and lookouts on roofs. */
  private people(): void {
    const { leg } = this, act = leg.act === 2 ? 1 : 0, extract = this.setup.mode === 'extract';
    const guests: number[] = leg.twist === 'scrappers' ? [Guest.HUNTER, Guest.HUNTER, Guest.HUNTER] : leg.twist === 'convoy' ? [Guest.JAMMER, Guest.JAMMER, Guest.HEAVY] : leg.mix === 'armour' ? [Guest.HEAVY, Guest.HEAVY] : [];
    if (act) guests.push(Guest.ROCKET);
    if (leg.node > 5) guests.push(Guest.MARKSMAN);
    const many = leg.twist === 'drones' ? 12 : 15 + (extract ? 1 : 0), skill = SHARP[act] + leg.node * 0.015;
    // Groups of three, well apart, the nearest to the goal first.
    // Not on top of the truck, unless it is an ambush.
    const clear = leg.spawns.filter((q) => flat(q, leg.start) > (leg.kind === 'ambush' ? 35 : 60) && (this.hidden(q) || flat(q, leg.start) > 100)), posts = clear.length > 4 ? clear : [...leg.spawns], groups = Math.ceil(many / 3);
    let n = 0;
    for (let g = 0; g < groups && posts.length; g++) {
      const goal = g === 0 ? leg.objective : g === 1 ? leg.exit : null;
      posts.sort((a, b) => (goal ? flat(a, goal) - flat(b, goal) : 0) || a.x - b.x);
      const at = goal ? posts.shift()! : posts.splice(Math.floor(this.rnd() * posts.length), 1)[0], q = new Squad(this.seed + g * 17);
      this.squads.push(q);
      for (let i = 0; i < 3 && n < many; i++, n++) this.beats.push({ mind: this.enemy(this.beside(at, i), guests.shift() ?? 0, q, skill), at, wait: this.rnd() * 9, watcher: false });
    }
    const watch = new Squad(this.seed + 99);
    this.squads.push(watch);
    for (const l of leg.lookouts.filter((s) => flat(s, leg.start) > 60 && this.hidden(s)).slice(0, leg.twist === 'blackout' ? 2 : 3)) { const m = this.enemy(l, Guest.NONE, watch, skill); m.leash = 3; m.ax = l.x; m.ay = l.y; m.az = l.z; this.beats.push({ mind: m, at: l, wait: 1e9, watcher: true }); }
    if (leg.twist === 'hunters' || this.setup.contract === 'hunted') this.step50 = 1, this.hunters();
  }
  /** Out of sight of the truck and of everybody standing round it. */
  private hidden(q: Slot): boolean {
    const s = this.leg.start;
    for (let i = 0; i < 9; i++) if (this.w.col.clear(q.x, q.y + 1.7, q.z, s.x + ((i % 3) - 1) * 4, s.y + 1.5, s.z + (Math.floor(i / 3) - 1) * 4)) return false;
    return true;
  }
  private spawnFar(least: number): Slot | null {
    let best: Slot | null = null, far = least;
    for (let i = 0; i < 12; i++) {
      const s = this.pick(this.leg.spawns);
      let d = 1e9, seen = false;
      for (const p of this.crew) if (p.s.alive) { d = Math.min(d, flat(s, p.s)); seen ||= this.w.col.clear(p.s.x, p.s.y + 1.7, p.s.z, s.x, s.y + 1.5, s.z); }
      if (d > least && !seen) return s;
      if (d > far) { far = d; best = s; }
    }
    return best;
  }
  private call(guests: number[]): void { this.owed.push(...guests); this.squads.push(new Squad(this.seed + this.squads.length * 31)); this.oweTo = this.squads.length - 1; }
  private hunters(): void { this.call([Guest.CHIEF, Guest.JAMMER, Guest.HUNTER, this.leg.act === 2 ? Guest.ROCKET : Guest.MARKSMAN]); this.note(Note.HUNTERS, 0); }
  private bring(): void {
    if (!this.owed.length || this.w.tick % 15 || this.alive(1) >= this.most) return;
    const at = this.spawnFar(this.holding ? 45 : 35);
    if (!at) return;
    const g = this.owed.shift()!, m = this.enemy(this.beside(at, this.owed.length % 3), g, this.squads[this.oweTo], SHARP[this.leg.act - 1] + this.leg.node * 0.015 + this.view.wave * 0.03 + (g === Guest.CHIEF ? 0.15 : 0));
    const goal = this.holding ? this.leg.objective : this.crew.find((p) => p.s.alive)?.s;
    if (goal) this.send(m, goal, 12);
  }
  private send(m: Mind, to: { x: number; y: number; z: number }, off: number): void { m.ox = to.x + (this.rnd() - 0.5) * off; m.oy = to.y; m.oz = to.z + (this.rnd() - 0.5) * off; m.oddAt = this.w.tick; m.hunt = 5; }
  private alive(team: number): number { let n = 0; for (const p of this.w.players) n += Number(p.team === team && p.s.alive === 1); return n; }

  /** Idle groups wander round their post, a few steps at a time. */
  private patrol(): void {
    for (const b of this.beats) {
      const m = b.mind;
      if (!m.p.s.alive || b.watcher || m.target >= 0 || this.w.tick - m.oddAt < TICK_HZ * 12) continue;
      if ((b.wait -= DT * 30) > 0) continue;
      b.wait = 6 + this.rnd() * 9;
      m.goTo(b.at.x + (this.rnd() - 0.5) * 26, b.at.y, b.at.z + (this.rnd() - 0.5) * 26);
    }
  }

  // ---------------------------------------------------------------- being seen

  private warm(n: number): void { this.heat = clamp(this.heat + n, 0, 100); }
  private spotted(p: Player, how: number, x: number, y: number, z: number): void {
    this.quiet = 0;
    if (this.w.tick - this.radioAt < TICK_HZ * 8) return;
    this.radioAt = this.w.tick; this.stats.spotted++;
    this.warm(how);
    this.note(Note.SEEN, how, { x, y, z }, p.id);
  }
  /** What only a machine would do. */
  private odd(p: Player): boolean { const s = p.s; return s.rope !== Rope.IDLE || s.move === Move.WALLRUN || s.sinceShot < 0.3 || this.w.arsenal.cargo(p).length > 0 || (s.mask & 63) !== 63 || s.fluid < 0.98 || s.recalling === 1; }
  private disguises(): void {
    for (const p of this.crew) {
      let sum = 0;
      for (let i = 0; i < 6; i++) sum += p.integrity[i];
      const was = this.whole.get(p.id) ?? sum;
      this.whole.set(p.id, sum);
      if (!p.disguise) continue;
      if (sum < was - 0.5 || p.s.sinceShot < 0.2 || !p.s.alive || p.s.move === Move.HEAD) { this.undress(p); continue; }
      // Seen doing it, or simply looked at for too long, by somebody close enough.
      const act = this.odd(p);
      for (const o of this.w.players) if (o.team === 1 && o.s.alive) {
        const m = this.mindOf(o), k = m?.known[p.id];
        if (k && (k.aware >= 1 || (act && k.aware > 0.02))) { this.undress(p); break; }
      }
    }
  }
  private undress(p: Player): void { p.disguise = 0; this.note(Note.BLOWN, 0, p.s, p.id); }
  private mindOf(p: Player): Mind | undefined { for (const q of this.squads) { const m = q.mind(p.id); if (m) return m; } return undefined; }

  private watchers(): void {
    const v = this.view;
    let top = 0, seen = false;
    const lead = this.lead;
    v.watcher = null;
    for (const q of this.squads.slice(1)) for (const m of q.minds) if (m.p.s.alive) for (const p of this.crew) {
      const k = m.known[p.id];
      if (k.visible) { seen = true; this.spotted(p, ROAD.heat.human, m.p.s.x, m.p.s.y + 1.7, m.p.s.z); }
      if (p === lead && k.aware > top && k.aware < 1.01 && this.w.tick - k.at > 0) { top = k.aware; v.watcher = { x: m.p.s.x, y: m.p.s.y + 1.9, z: m.p.s.z }; }
    }
    v.suspicion = clamp(top, 0, 1);
    if (v.suspicion < 0.04) v.watcher = null;
    // Shots are heard and passed on; a body tells its own story.
    for (const p of this.crew) if (p.s.alive && p.s.sinceShot < 0.1 && this.w.tick - this.shotAt > TICK_HZ * 8 && !p.disguise) {
      const loud = this.w.heard(p.guns[p.s.weapon].noise);
      if (this.w.players.some((o) => o.team === 1 && o.s.alive && flat(o.s, p.s) < loud)) { this.shotAt = this.w.tick; this.warm(ROAD.heat.shot); }
    }
    for (const d of this.w.players) if (d.team === 1 && !d.s.alive) {
      if (!this.counted.has(d.id)) { this.counted.add(d.id); this.stats.kills += Number(allied(this.w.byId(d.hurtBy)?.team ?? 1, 0)); this.found.scrap += ROAD.scrap.body; if (d === this.chief) { this.chief = null; this.warm(-30); this.note(Note.CHIEF, 0, d.s); } }
      if (!this.bodies.has(d.id)) for (const o of this.w.players) if (o.team === 1 && o.s.alive && flat(o.s, d.s) < 16 && Math.sin(o.s.yaw) * (d.s.x - o.s.x) + Math.cos(o.s.yaw) * (d.s.z - o.s.z) > 0 && this.w.col.clear(o.s.x, o.s.y + 1.6, o.s.z, d.s.x, d.s.y + 0.4, d.s.z)) { this.bodies.add(d.id); this.warm(ROAD.heat.body); const m = this.mindOf(o); if (m && m.target < 0) this.send(m, d.s, 4); break; }
    }
    this.quiet = seen ? 0 : this.quiet + DT * LOOK;
    // Lying low: every person who plays is down, still and out of sight.
    const people = this.crew.filter((p) => !p.brain && standing(p));
    v.low = this.quiet > 3 && people.length > 0 && people.every((p) => p.s.height < 1.5 && Math.hypot(p.s.vx, p.s.vz) < 0.5 && p.s.sinceShot > 3);
    if (this.quiet > (v.low ? 3 : 8)) this.heat = Math.max(0, this.heat - ROAD.heat.fall * (v.low ? ROAD.heat.low : 1) * DT * LOOK);
  }
  /** What more heat brings: 25 a patrol, 50 the hunters, 75 everybody else. Never twice in one leg. */
  private answer(): void {
    if (this.w.tick - this.callAt > ROAD.between * TICK_HZ && !this.owed.length) {
      const was = this.called + this.step50 * 4, act = this.leg.act;
      if (!(this.called & 1) && this.heat >= 25) { this.called |= 1; this.call(act === 1 ? [0, 0, 0] : [0, 0, 0, 0]); this.note(Note.REINFORCED, 25); }
      else if (this.step50 < 1 && this.heat >= 50) { this.step50 = 1; this.hunters(); }
      else if (!(this.called & 2) && this.heat >= 75) { this.called |= 2; this.call(act === 1 ? [Guest.HEAVY, 0, 0] : [Guest.HEAVY, 0, 0, Guest.ROCKET, 0]); this.note(Note.REINFORCED, 75); }
      if (this.called + this.step50 * 4 !== was) this.callAt = this.w.tick;
    }
    this.view.phase = this.holding ? RoadPhase.HOLD : this.quiet < 12 ? RoadPhase.ALARM : RoadPhase.SNEAK;
  }
  private called = 0; private callAt = -9999;
  private get most(): number { return ROAD.most[this.leg.act - 1] + (this.holding ? 1 : 0); }

  // ---------------------------------------------------------------- drones and cameras

  private fleet(): void {
    // Nothing circles over the truck.
    const { leg } = this, routes = leg.droneRoutes.filter((q) => q.every(([x, , z]) => Math.hypot(x - leg.start.x, z - leg.start.z) > 50)), many = routes.length ? Math.min(ROAD.drones, leg.twist === 'drones' ? 7 : leg.twist === 'blackout' ? 0 : this.holding ? 0 : 2 + (leg.node > 5 ? 1 : 0)) : 0;
    for (let i = 0; i < many; i++) { const n = i % routes.length, r = routes[n], far = r.reduce((b, q, j) => (Math.hypot(q[0] - leg.start.x, q[2] - leg.start.z) > Math.hypot(r[b][0] - leg.start.x, r[b][2] - leg.start.z) ? j : b), 0), k = (far + Math.floor(i / routes.length) * 2) % r.length, [x, y, z] = r[k]; this.drones.push({ x, y, z, yaw: 0, state: DroneState.PATROL, route: leg.droneRoutes.indexOf(r), leg: (k + 1) % r.length, hp: 2, sure: 0, prey: -1, t: 0, vy: 0 }); }
  }
  /** Looks at the crew from a point; true for the first it can make out within the cone. `cone` is the cosine of its half angle. */
  private eye(x: number, y: number, z: number, dx: number, dy: number, dz: number, range: number, cone: number): Player | null {
    for (const p of this.crew) {
      const s = p.s;
      if (!s.alive || p.disguise || s.move === Move.CARRIED || (s.move === Move.HEAD && Math.hypot(s.vx, s.vz) < 0.3)) continue;
      const tx = s.x - x, ty = s.y + s.height * 0.6 - y, tz = s.z - z, d = Math.hypot(tx, ty, tz) || 1;
      if (d < range * Mind.sight && (tx * dx + ty * dy + tz * dz) / d > cone && this.w.col.clear(x, y, z, s.x, s.y + s.height * 0.6, s.z)) return p;
    }
    return null;
  }
  private fly(d: Drone, i: number): void {
    const r = this.leg.droneRoutes[d.route], { w } = this;
    if (d.state === DroneState.FALLING) { d.vy -= 9 * DT; d.y += d.vy * DT; d.yaw += 9 * DT; if (d.y < w.floor(d.x, d.y + 0.5, d.z) + 0.1 || (d.t += DT) > 4) { d.state = DroneState.GONE; w.event(Ev.NOTE, 0, i, Note.DRONE_DOWN, 1, d.x, d.y, d.z, 0, 0); w.noise(d.x, d.y, d.z, 26, -1); } return; }
    if (d.state === DroneState.GONE) return;
    if ((w.tick + i * 3) % 6 === 0) {
      const p = this.eye(d.x, d.y, d.z, Math.sin(d.yaw) * 0.55, -0.83, Math.cos(d.yaw) * 0.55, 30, 0.72);
      d.sure = clamp(d.sure + (p ? 0.12 : -0.03), 0, 1.4);
      if (p) d.prey = p.id;
      const next = d.sure >= 1 ? DroneState.CHASE : d.sure > 0.15 ? DroneState.CURIOUS : DroneState.PATROL;
      if (next === DroneState.CHASE && p) {
        this.spotted(p, ROAD.heat.drone, d.x, d.y, d.z);
        // It has a radio: everyone near learns where you are.
        for (const q of this.squads.slice(1)) for (const m of q.minds) if (m.p.s.alive && flat(m.p.s, p.s) < 60) m.tell(p.id, p.s.x, p.s.y, p.s.z, w.tick, 0.8);
      }
      d.state = next;
    }
    const prey = d.state === DroneState.PATROL ? undefined : w.byId(d.prey), to = r[d.leg];
    let gx = to[0], gy = to[1], gz = to[2];
    if (prey) { const a = w.tick * 0.012 + i; gx = prey.s.x + Math.sin(a) * 7; gz = prey.s.z + Math.cos(a) * 7; gy = Math.max(to[1] - 2, prey.s.y + 9); }
    const dx = gx - d.x, dy = gy - d.y, dz = gz - d.z, l = Math.hypot(dx, dy, dz) || 1, v = Math.min(l, (d.state === DroneState.CHASE ? 8 : d.state === DroneState.CURIOUS ? 2 : 5) * DT);
    if (l < 0.6 && !prey) d.leg = (d.leg + 1) % r.length;
    const mx = (dx / l) * v, my = (dy / l) * v, mz = (dz / l) * v;
    w.col.sweep(d.x, d.y, d.z, mx, my, mz, 0.3, 0.2, tr);
    // Something in the way: climb over it.
    if (tr.t < 1) d.y += 4 * DT; else { d.x += mx; d.y += my; d.z += mz; }
    const face = prey ? Math.atan2(prey.s.x - d.x, prey.s.z - d.z) : Math.atan2(dx, dz);
    let turn = face - d.yaw; turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI;
    d.yaw += clamp(turn, -2 * DT, 2 * DT);
  }
  private sweepCams(): void {
    const { w } = this;
    this.cameras.forEach((c, i) => {
      if (c.hp <= 0) return;
      if (this.crew.some((p) => p.s.on === 256 + i)) { this.view.cameras[i].state = 3; return; }
      c.yaw = c.home + Math.sin(w.tick * 0.008 + i * 2) * 0.8;
      const p = this.eye(c.x, c.y, c.z, Math.sin(c.yaw) * 0.94, -0.34, Math.cos(c.yaw) * 0.94, 24, 0.8);
      c.sure = clamp(c.sure + (p ? 0.07 : -0.03), 0, 1.2);
      if (p && c.sure >= 1) { c.seen = w.tick; this.spotted(p, ROAD.heat.camera, c.x, c.y, c.z); }
    });
  }
  /** Bullets against drones and cameras: how far along the step, or 9. */
  struck(team: number, x: number, y: number, z: number, dx: number, dy: number, dz: number): number {
    let best = 9; this.shot = null;
    if (!allied(team, 0)) return 9;
    const test = (o: Drone | Camera, r: number) => { if (o.hp > 0 && segSeg(x, y, z, dx, dy, dz, o.x, o.y - 0.02, o.z, o.x, o.y + 0.02, o.z, near) < r * r && near.t < best) { best = near.t; this.shot = o; } };
    for (const d of this.drones) if (d.state !== DroneState.GONE && d.state !== DroneState.FALLING) test(d, 0.42);
    for (const c of this.cameras) test(c, 0.22);
    return best;
  }
  private shot: Drone | Camera | null = null;
  works(camera: number): boolean { return (this.cameras[camera]?.hp ?? 1) > 0; }
  hit(by: number): void {
    const o = this.shot;
    if (!o || o.hp <= 0) return;
    const down = --o.hp <= 0;
    this.w.event(Ev.HIT, 255, by, LimbBit.PLATE_ARM_L, down ? 1 : 0, o.x, o.y, o.z, 0, 0);
    if ('route' in o) { o.sure = 1.4; if (down) { o.state = DroneState.FALLING; o.t = 0; o.vy = 1; this.stats.dronesDown++; this.found.scrap += ROAD.scrap.drone; } }
    else if (down) this.w.event(Ev.NOTE, 0, 0, Note.CAMERA_DOWN, 0, o.x, o.y, o.z, 0, 0);
  }

  // ---------------------------------------------------------------- things to take

  /** What the interact key would do here besides the usual, as a `Use`: 1 take or 2 throw the cell, 3 put on a uniform. */
  offer(p: Player): number {
    const c = this.view.cell, s = p.s;
    if (!standing(p) || p.s.load > 50) return 0;
    if (c && !this.holding) { if (c.holder === p.id) return 2; if (c.holder < 0 && Math.hypot(c.x - s.x, c.z - s.z) < 1.8 && Math.abs(c.y - s.y) < 1.8) return 1; }
    if (!p.disguise && !this.odd(p) && !this.holding && (this.quiet > 6 || !this.w.players.some((o) => o.team === 1 && o.s.alive && flat(o.s, s) < 30))) for (const o of this.w.players) if (o.team === 1 && !o.s.alive && flat(o.s, s) < 1.8 && Math.abs(o.s.y - s.y) < 1.5) return 3;
    return 0;
  }
  use(p: Player, what: number): void {
    const c = this.view.cell;
    if (what === 1 && c) { c.holder = p.id; c.have = true; this.note(Note.CELL, 1, p.s, p.id); }
    else if (what === 2 && c) { c.holder = -1; c.x = p.s.x + Math.sin(p.s.yaw) * 0.5; c.z = p.s.z + Math.cos(p.s.yaw) * 0.5; c.y = p.s.y + 1.3; this.vx = Math.sin(p.s.yaw) * 9 + p.s.vx * 0.6; this.vz = Math.cos(p.s.yaw) * 9 + p.s.vz * 0.6; this.vy = 3.5; this.thrown = this.w.tick; this.thrower = p.id; }
    else if (what === 3) { p.disguise = 1; this.whole.delete(p.id); this.note(Note.DRESSED, 0, p.s, p.id); for (const q of this.squads.slice(1)) for (const m of q.minds) { const k = m.known[p.id]; if (!k.visible) k.aware = Math.min(k.aware, 0.2); } }
  }
  private thrown = -9999; private thrower = -1;
  private cell(): void {
    const c = this.view.cell, { w } = this;
    if (!c || this.holding) return;
    const p = c.holder >= 0 ? w.byId(c.holder) : undefined;
    if (p && !standing(p)) { c.holder = -1; this.vx = this.vz = 0; this.vy = 2; }
    if (p && c.holder >= 0) {
      c.x = p.s.x - Math.sin(p.s.yaw) * 0.3; c.y = p.s.y + 1.15; c.z = p.s.z - Math.cos(p.s.yaw) * 0.3;
      c.burn = Math.min(1, c.burn + DT / ROAD.cell);
      if (c.burn >= 1) { const arm = p.s.mask & LimbBit.ARM_L ? LimbBit.ARM_L : p.s.mask & LimbBit.ARM_R ? LimbBit.ARM_R : 0; c.holder = -1; c.burn = 0.5; this.vx = this.vz = 0; this.vy = 4; this.thrown = w.tick; this.thrower = p.id; if (arm) w.sever(p, arm, 3, 5, 0); this.note(Note.CELL, 2, p.s, p.id); }
      // A bot passes it on before it burns.
      else if (p.brain && c.burn > 0.8) this.use(p, 2);
      return;
    }
    c.burn = Math.max(0, c.burn - DT / ROAD.cool);
    this.vy -= 16 * DT;
    w.col.sweep(c.x, c.y, c.z, this.vx * DT, this.vy * DT, this.vz * DT, 0.15, 0.15, tr);
    c.x += this.vx * DT * tr.t; c.y += this.vy * DT * tr.t; c.z += this.vz * DT * tr.t;
    if (tr.brush >= 0) { if (tr.ny > 0.5) { this.vy = Math.abs(this.vy) > 3 ? -this.vy * 0.3 : 0; this.vx *= 0.8; this.vz *= 0.8; } else { this.vx *= -0.3; this.vz *= -0.3; } }
    if (!c.have) return;
    // Friends catch it, and pick it up when it lies about and the coast is clear.
    for (const q of this.crew) if (q.brain && standing(q) && q.s.load < 50 && c.burn < 0.55 && !(q.id === this.thrower && w.tick - this.thrown < TICK_HZ * 6) && w.tick - this.thrown > 12 && Math.hypot(c.x - q.s.x, c.z - q.s.z) < 1.5 && Math.abs(c.y - q.s.y - 0.8) < 1.4) { c.holder = q.id; return; }
  }
  private loot(): void {
    const v = this.view;
    this.leg.loot.forEach((l, i) => {
      if (!(v.loot & (1 << i))) return;
      for (const p of this.crew) if (standing(p) && flat(p.s, l) < 1.3 && Math.abs(p.s.y - l.y) < 1.5) {
        v.loot &= ~(1 << i);
        const u = this.rnd();
        switch (lootKind(this.leg.hash, i)) {
          case Loot.FUEL: this.found.fuel++; this.note(Note.FUEL, 1, l, p.id); break;
          case Loot.SCRAP: { const n = 6 + Math.floor(u * 8); this.found.scrap += n; this.note(Note.SCRAP, n, l, p.id); break; }
          case Loot.PART: { const part = Math.floor(u * GUN_PARTS.length); this.found.parts.push(part); this.note(Note.PART, part, l, p.id); break; }
          case Loot.UPGRADE: { const up = [1, 2, 4][Math.floor(u * 3)]; this.found.upgrades.push(up); this.note(Note.UPGRADE, up, l, p.id); break; }
          default: { const k = Math.floor(u * 3); this.found.chassis.push((['standard', 'heavy', 'scout'] as const)[k]); this.note(Note.CHASSIS, k, l, p.id); }
        }
        return;
      }
    });
  }

  // ---------------------------------------------------------------- waves against a place

  private hold(): void {
    const v = this.view, { w } = this, endless = this.setup.mode === 'holdout';
    if (w.tick % (TICK_HZ * 10) === 0) for (const q of this.squads.slice(1)) for (const m of q.minds) if (m.p.s.alive && m.target < 0) this.send(m, this.leg.objective, 10);
    v.left = this.alive(1) + this.owed.length;
    if (v.timer > 0) v.timer = Math.max(0, v.timer - DT);
    if (endless) {
      // Data comes out of the machine while nobody touches it; people beside it pull plugs.
      const c = v.cell!, close = w.players.some((p) => p.team === 1 && p.s.alive && flat(p.s, c) < 5 && Math.abs(p.s.y - c.y) < 3);
      if (close) c.burn = Math.min(1, c.burn + DT / 40); else v.progress += DT / 600;
      if (v.timer <= 0 && v.left <= 2) this.wave();
    } else {
      const whole = ROAD.gate; v.progress = clamp(this.seconds / whole, 0, 1);
      if (this.seconds > 20 && this.seconds < whole - 15 && (this.seconds > this.nextWave || (v.left === 0 && this.seconds > this.nextWave - 25))) this.wave();
      v.timer = Math.max(0, whole - this.seconds);
      if (!this.open && this.seconds >= whole) { this.open = true; this.note(Note.GATE, 0, this.leg.exit); }
    }
  }
  private open = false; private nextWave = 0;
  private wave(): void {
    const v = this.view, n = ++v.wave, endless = this.setup.mode === 'holdout';
    // Probe, then commit: every third wave comes in force, and after it there is time to mend.
    const force = n % 3 === 0, size = Math.min(this.most, (force ? 6 : 3) + Math.floor(n * 0.7)), guests: number[] = Array(size).fill(0);
    if (n > 1) guests[0] = Guest.HUNTER;
    if (force) { guests[1] = Guest.HEAVY; guests[2] = Guest.ROCKET; }
    if (n > 3) guests[3] = this.pick([Guest.JAMMER, Guest.MARKSMAN]);
    this.call(guests);
    this.nextWave = this.seconds + (force ? 70 : 48);
    if (endless) v.timer = force ? 25 : 12;
    this.note(Note.WAVE, n);
  }

  // ---------------------------------------------------------------- the end

  private finish(won: boolean): void {
    const v = this.view;
    v.phase = won ? RoadPhase.WON : RoadPhase.LOST;
    if (v.cell?.have && won && this.setup.mode === 'road') this.found.scrap += ROAD.scrap.cell;
    for (const p of this.crew) this.stats.limbsLost += [4, 8, 16, 32].filter((b) => !(p.s.mask & b)).length;
    this.result = { won, heat: this.heat, ...this.found, crew: this.report(), stats: this.stats, seconds: Math.round(this.seconds) };
    this.note(won ? Note.WON : Note.LOST, 0);
  }
  private ends(): void {
    const { crew, leg } = this, v = this.view, up = crew.filter(standing);
    // Nobody on their feet for a while: heads alone do not get far.
    this.alone = up.length || crew.some((p) => p.s.alive && isDown(p.s) && this.seconds < 5) ? 0 : this.alone + DT * LOOK;
    if (!crew.some((p) => p.s.alive) || this.alone > ROAD.alone || (this.setup.mode === 'holdout' && v.cell!.burn >= 1)) { this.finish(false); return; }
    if (this.setup.mode === 'holdout' || (this.holding && !this.open)) return;
    const c = v.cell, need = this.setup.mode === 'extract';
    if (need && !(c?.holder !== undefined && c.holder >= 0 && c.have)) return;
    // Whoever still stands has to be there: nobody drives off without their friends. Those who cannot walk are fetched.
    const at = (p: Player, r: number) => flat(p.s, leg.exit) < r && Math.abs(p.s.y - leg.exit.y) < 4, people = up.filter((p) => !p.brain);
    if (up.length && (people.length ? people.every((p) => at(p, 7)) : up.some((p) => at(p, 7))) && up.filter((p) => at(p, 22)).length * 2 >= up.length) this.finish(true);
  }

  // ---------------------------------------------------------------- the clock

  /** Before the world steps. */
  tick(): void { for (const q of this.squads) q.update(this.w); this.squads[0].keepUp(this.w); }
  /** After everybody has moved. */
  step(): void {
    if (!this.lent) this.dress();
    this.drones.forEach((d, i) => this.fly(d, i));
    this.cell();
    if (this.result) return;
    this.seconds += DT;
    const { tick } = this.w;
    this.disguises();
    this.bring();
    if (this.holding) this.hold();
    if (tick % LOOK === 0) { if (!this.holding) this.watchers(); else this.counts(); this.sweepCams(); this.loot(); this.ends(); if (!this.result && !this.holding) this.answer(); }
    if (tick % 30 === 0) this.patrol();
    this.show();
  }
  /** Kills still count when nobody is hiding. */
  private counts(): void { for (const d of this.w.players) if (d.team === 1 && !d.s.alive && !this.counted.has(d.id)) { this.counted.add(d.id); this.stats.kills++; this.found.scrap += ROAD.scrap.body; } }
  private show(): void {
    const v = this.view;
    v.heat = this.heat;
    this.drones.forEach((d, i) => { const o = v.drones[i] ??= { id: i, x: 0, y: 0, z: 0, yaw: 0, state: 0 }; o.x = d.x; o.y = d.y; o.z = d.z; o.yaw = d.yaw; o.state = d.state; });
    this.cameras.forEach((c, i) => { const o = v.cameras[i] ??= { yaw: 0, state: 1 }; o.yaw = c.yaw; o.state = c.hp <= 0 ? 0 : this.crew.some((p) => p.s.on === 256 + i) ? 3 : c.sure > 0.3 ? 2 : 1; });
  }
}
/** How sharp the player's own machines are, and people in each act: many, and they fall fast. Found with shared/test/legs.ts. */
const MATES = 1, SHARP = [0.78, 0.71];
/** Ticks between looks round, and the role of those who follow (see ai.ts). */
const LOOK = 6;
