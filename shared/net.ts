// Multiplayer plumbing, independent of any real network: wire format, server host, client session
// (prediction, reconciliation, interpolation) and an in-process link with fake latency and loss.
import { newRoadView, type RoadView } from './road-types.ts';
import { GIANT, type GiantState } from './long-haul.ts';
import type { HapState, Happenings } from './happenings.ts';
import { Btn, allied, onFoot, placeOf, truckOf, Ev, FULL_BODY_MASK, LimbBit, Move, PREDICTED, PartMode, Rope, originOf, setOrigin, type Cmd, type GameEvent } from './contracts.ts';
import { Targets } from './aim.ts';
import { Collider, type Level, type Mover } from './collide.ts';
import { CHUNK, pack, shiftSpot, shiftState, unpack } from './frame.ts';
import { clamp, lerp, lerpAngle, nextSeed, rand } from './math.ts';
import { STATE_KEYS, STATE_U32, copyState, heatOf, isDown, newPlayerState, quantiseCmd, stepPlayer, type PlayerEnv, type PlayerState, type Rules } from './player.ts';
import { PARTS, newCmd, type Player, type World } from './world.ts';
import { DENTS, TRUCKS, type Dent, type Vehicle } from './fleet.ts';
import { MAX_PILES, ZKind, ZOMBIE_MIN, ZOMBIE_SLOTS, ZState, type Horde } from './horde.ts';
import { POD, arc } from './pods.ts';
import { RING_APART, newRing, ringOf, type Ring } from './tow.ts';
import { Catch, SPEARS, Spear, spearInHand } from './harpoon.ts';
import { LOOT, newLoot, type Loot } from './magnet-loot.ts';
import { flung, layRide, throwOff } from './sling.ts';
import { leakWith } from './socket.ts';
import { hasThumper } from './thumper.ts';
import { DOCK_SEAT, REACH, SHELL, SPOTS, Seat, T, TRUCK, TRUCK_SIZE, TW, W0, WN, axesOf, driveOf, newAxes, newDrive, newRide, newTruck, onTruck, rideOf, rpmOf, shownAt, stepTruck, type Ride, type TruckEnv, type TruckState } from './truck.ts';
import { HABITS, LOOKS, MOUNTS, Mount, habit, tierAt } from './upgrades.ts';
import { CRATES, MINES, type Workshop } from './workshop.ts';
import { BATTERIES } from './battery.ts';
import { MAX_FLARES } from './flares.ts';
import { LOOSE_PARTS } from './loose-parts.ts';
import { newSocket, socket } from './poses.ts';
import { CODE_MAX, STOCK_LOADOUT, loadout, type Loadout } from './gunsmith.ts';
import { BODY, COMBAT, DT, MOVE, NET, TICK_HZ, type WeaponDef } from './tuning.ts';

/** The whole surface between a client and the simulation. A WebSocket version would implement this. */
export interface Transport {
  send(data: Uint8Array): void;
  /** Next packet that has arrived by `now` (seconds), or null. Valid until the next call. */
  receive(now: number): Uint8Array | null;
}

// ---------------------------------------------------------------- bytes

const MAX_PACKET = 8192;
export class Buf {
  readonly bytes = new Uint8Array(MAX_PACKET);
  readonly view = new DataView(this.bytes.buffer);
  at = 0;
  end = 0;
  load(d: Uint8Array): this { this.bytes.set(d); this.at = 0; this.end = d.length; return this; }
  u8(v: number): void { this.view.setUint8(this.at, v); this.at += 1; }
  i8(v: number): void { this.view.setInt8(this.at, clamp(Math.round(v), -127, 127)); this.at += 1; }
  u16(v: number): void { this.view.setUint16(this.at, v & 0xffff); this.at += 2; }
  i16(v: number): void { this.view.setInt16(this.at, clamp(Math.round(v), -32768, 32767)); this.at += 2; }
  u32(v: number): void { this.view.setUint32(this.at, v >>> 0); this.at += 4; }
  f32(v: number): void { this.view.setFloat32(this.at, v); this.at += 4; }
  ru8(): number { return this.view.getUint8(this.at++); }
  ri8(): number { return this.view.getInt8(this.at++); }
  ru16(): number { this.at += 2; return this.view.getUint16(this.at - 2); }
  ri16(): number { this.at += 2; return this.view.getInt16(this.at - 2); }
  ru32(): number { this.at += 4; return this.view.getUint32(this.at - 4); }
  rf32(): number { this.at += 4; return this.view.getFloat32(this.at - 4); }
  /** Places are sent as steps from an anchor in whole metres: whoever the packet is for. */
  ax = 0; ay = 0; az = 0;
  anchor(x: number, y: number, z: number): void {
    this.ax = clamp(Math.round(x), -2048, 2047); this.az = clamp(Math.round(z), -2048, 2047); this.ay = clamp(Math.round(y), -128, 127);
    this.u32(((this.ax + 2048) << 20) | ((this.az + 2048) << 8) | (this.ay + 128));
  }
  ranchor(): void { const v = this.ru32(); this.ax = (v >>> 20) - 2048; this.az = ((v >>> 8) & 4095) - 2048; this.ay = (v & 255) - 128; }
  spot(x: number, y: number, z: number): void { this.i16(pack(x - this.ax)); this.i16(pack(y - this.ay)); this.i16(pack(z - this.az)); }
  rspot(p: { x: number; y: number; z: number }): void { p.x = this.ax + unpack(this.ri16()); p.y = this.ay + unpack(this.ri16()); p.z = this.az + unpack(this.ri16()); }
}
const place = { x: 0, y: 0, z: 0 };
const STAND = MOVE.standHeight;
const VEL = 200, ANG = 10000;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

// ---------------------------------------------------------------- link

/** One direction of an in-process connection. Latency in seconds, loss 0..1. */
class Pipe {
  private readonly q: { at: number; n: number; data: Uint8Array }[] = [];
  private readonly spare: Uint8Array[] = [];
  private last: Uint8Array | null = null;
  private seed = 12345;
  bytes = 0;
  packets = 0;
  push(data: Uint8Array, now: number, latency: number, jitter: number, loss: number): void {
    this.bytes += data.length;
    this.packets++;
    this.seed = nextSeed(this.seed);
    if (rand(this.seed) < loss) return;
    this.seed = nextSeed(this.seed);
    const copy = this.spare.pop() ?? new Uint8Array(MAX_PACKET);
    copy.set(data);
    this.q.push({ at: now + latency + jitter * rand(this.seed), n: data.length, data: copy });
  }
  pull(now: number): Uint8Array | null {
    if (this.last) { this.spare.push(this.last); this.last = null; }
    for (let i = 0; i < this.q.length; i++) {
      const p = this.q[i];
      if (p.at > now) continue;
      this.q.splice(i, 1);
      this.last = p.data;
      return p.data.subarray(0, p.n);
    }
    return null;
  }
}

/** In-process connection: zero delay is the "direct" transport, anything else fakes a real network. */
export class Loopback {
  latency: number;
  jitter = 0;
  loss: number;
  private now = 0;
  readonly up = new Pipe();
  readonly down = new Pipe();
  /** `latency` is one way, in seconds. */
  constructor(latency = 0, loss = 0) { this.latency = latency; this.loss = loss; }
  readonly client: Transport = {
    send: (d) => this.up.push(d, this.now, this.latency, this.jitter, this.loss),
    receive: (now) => { this.now = now; return this.down.pull(now); },
  };
  readonly server: Transport = {
    send: (d) => this.down.push(d, this.now, this.latency, this.jitter, this.loss),
    receive: (now) => { this.now = now; return this.up.pull(now); },
  };
}

// ---------------------------------------------------------------- events on the wire

const shot = (type: number): boolean => type === Ev.FIRE || type === Ev.SHOT;
function writeEvent(b: Buf, e: GameEvent, tick: number): void {
  b.u8(e.type);
  b.u8(Math.min(255, tick - e.tick));
  b.u8(e.who);
  b.u8(e.other < 0 ? 255 : e.other);
  b.spot(e.x, e.y, e.z);
  if (shot(e.type)) { b.u32(e.bits); b.i16(wrap(e.yaw) * ANG); b.i16(e.pitch * ANG); b.i16(e.value * ANG); }
  else if (e.type >= Ev.ZHIT) { b.u8(e.bits); b.i8((wrap(e.yaw) / Math.PI) * 127); b.u8(Math.min(255, e.value * 8)); }
  else if (e.type >= Ev.HIT) { b.u16(e.bits); b.i16(wrap(e.yaw) * ANG); b.i16(e.pitch * ANG); b.i16(e.value * 100); }
  else b.i16(e.value * 100);
}
function readEvent(b: Buf, e: GameEvent, tick: number): void {
  e.type = b.ru8();
  e.tick = tick - b.ru8();
  e.who = b.ru8();
  e.other = b.ru8();
  b.rspot(e);
  e.bits = 0; e.yaw = 0; e.pitch = 0;
  if (shot(e.type)) { e.bits = b.ru32(); e.yaw = b.ri16() / ANG; e.pitch = b.ri16() / ANG; e.value = b.ri16() / ANG; }
  else if (e.type >= Ev.ZHIT) { e.bits = b.ru8(); e.yaw = (b.ri8() / 127) * Math.PI; e.value = b.ru8() / 8; }
  else if (e.type >= Ev.HIT) { e.bits = b.ru16(); e.yaw = b.ri16() / ANG; e.pitch = b.ri16() / ANG; e.value = b.ri16() / 100; }
  else e.value = b.ri16() / 100;
}

// ---------------------------------------------------------------- server

export interface Client {
  player: Player;
  link: Transport;
  queue: Cmd[];
  lastSeq: number;
  /** Ticks of movement the client is allowed to spend, so it cannot run faster than time. */
  budget: number;
  ackEvent: number;
  /** Events already sent once, and a checkpoint that must be confirmed in time or everything unconfirmed goes out again. */
  sentEvent: number;
  lastCount: number;
  dueEvent: number;
  dueTick: number;
  ackTick: number;
  /** Last loadout request dealt with; 0 before the first. */
  asked: number;
  /** Number of the last discrete request applied, so repeats of it are ignored. */
  op: number;
  /** Raised when the client is given another body. */
  epoch: number;
  /** The 32 snapshots before `ackTick`, newest first, as bits: which of them arrived. */
  ackBits: number;
  /** Per body (loadouts) and per loose part: tick it was last sent, and tick of the newest copy known to have arrived. */
  gunSent: Int32Array; gunOk: Int32Array; partSent: Int32Array; partOk: Int32Array; dentSent: Int32Array; dentOk: Int32Array;
  /** Where to start when not everything fits in one packet. */
  turn: number;
}
/** Packets stay under the size that crosses the internet in one piece. */
export const MAX_SNAPSHOT = 1180;
/** Bodies further than this are sent every second snapshot. */
const NEAR = 40;
/** Whether the snapshot of tick `t` is known to have arrived. */
const arrived = (c: Client, t: number): boolean => {
  const back = (c.ackTick - t) / NET.snapshotEvery;
  return back === 0 || (back > 0 && back <= 32 && Number.isInteger(back) && ((c.ackBits >>> (back - 1)) & 1) === 1);
};
/** Send again if it changed since the last copy, or that copy is overdue. */
const due = (changed: number, sent: number, ok: number, now: number): boolean => changed > ok && (changed > sent || now - sent > NET.resendTicks);

/** Runs a World for any number of connected clients. */
export class ServerHost {
  /** Set by the road trip: goes out with every snapshot. */
  road: RoadView | null = null;
  /** Set by the Long Haul: sent while it stands or falls. */
  giant: GiantState | null = null;
  /** What lies between the stops of a trip. */
  happenings: Happenings | null = null;
  readonly world: World;
  readonly clients: Client[] = [];
  /** Packets nobody could read. */
  bad = 0;
  private readonly out = new Buf();
  private readonly in = new Buf();
  constructor(world: World) { this.world = world; }

  join(link: Transport, team: number, spawn: Player['spawn']): Player {
    const player = this.world.add(team, spawn);
    this.attach(link, player);
    return player;
  }

  /** Somebody new at the controls of a body that is already here. */
  attach(link: Transport, player: Player): Client {
    player.brain = null;
    player.cmd.buttons = player.cmd.mx = player.cmd.mz = player.cmd.op = 0;
    const c: Client = { player, link, queue: [], lastSeq: 0, budget: 0, ackEvent: this.world.eventCount, sentEvent: this.world.eventCount, lastCount: this.world.eventCount, dueEvent: 0, dueTick: 0, ackTick: 0, asked: 0, op: 0, epoch: 1, ackBits: 0, gunSent: new Int32Array(64).fill(-1), gunOk: new Int32Array(64).fill(-1), partSent: new Int32Array(PARTS).fill(-1), partOk: new Int32Array(PARTS).fill(-1), dentSent: new Int32Array(TRUCKS * DENTS).fill(-1), dentOk: new Int32Array(TRUCKS * DENTS).fill(-1), turn: 0 };
    this.clients.push(c);
    return c;
  }
  detach(c: Client): void {
    const i = this.clients.indexOf(c);
    if (i >= 0) this.clients.splice(i, 1);
    while (c.queue.length) spareCmds.push(c.queue.pop()!);
  }

  /** Give a client another body to drive. Their old one gets the brain the new one had. */
  possess(c: Client, p: Player): void {
    if (c.player === p) return;
    const old = c.player;
    old.brain = p.brain;
    p.brain = null;
    for (const cmd of [old.cmd, p.cmd]) { cmd.buttons = cmd.mx = cmd.mz = cmd.op = 0; }
    c.player = p;
    while (c.queue.length) spareCmds.push(c.queue.pop()!);
    c.epoch = (c.epoch % 255) + 1;
  }

  tick(now: number): void {
    for (const c of this.clients) {
      for (let d = c.link.receive(now); d; d = c.link.receive(now)) {
        // A torn or made-up packet reads past its end: that one is dropped, the game goes on.
        try { this.read(c, d); } catch { this.bad++; }
      }
      c.budget = Math.min(NET.maxQueuedCmds, c.budget + 1);
      // Normally one command per tick; a late burst is worked off quickly, within the budget.
      let n = c.queue.length > 3 ? 2 : 1;
      while (n-- > 0 && c.queue.length && c.budget > 0) {
        const cmd = c.queue.shift()!;
        c.budget--;
        c.lastSeq = cmd.seq;
        this.world.stepPlayer(c.player, cmd, cmd.viewTick < 0 ? 0 : this.world.tick - cmd.viewTick + 1);
        spareCmds.push(cmd);
      }
    }
    this.world.step();
    if (this.world.tick % NET.snapshotEvery === 0) for (const c of this.clients) this.write(c);
  }

  private read(c: Client, data: Uint8Array): void {
    const b = this.in.load(data);
    c.ackEvent = Math.max(c.ackEvent, b.ru32());
    const ack = b.ru32(), ackBits = b.ru32();
    if (ack >= c.ackTick) { c.ackTick = ack; c.ackBits = ackBits; }
    const n = b.ru8(), first = b.ru32();
    const newest = c.queue.length ? c.queue[c.queue.length - 1].seq : c.lastSeq;
    for (let i = 0; i < n; i++) {
      // Shorter than it says: what follows would be left over from an earlier packet.
      if (b.at + 9 > b.end) { this.bad++; return; }
      const cmd = spareCmds.pop() ?? newCmd();
      cmd.seq = first + i;
      cmd.mx = (b.ru8() - 127) / 127;
      cmd.mz = (b.ru8() - 127) / 127;
      cmd.yaw = b.ru16() / (65536 / (2 * Math.PI));
      cmd.pitch = b.ri16() / 20000;
      const bits = b.ru16();
      cmd.buttons = bits & 0xfff;
      cmd.slot = (bits >> 12) & 3;
      cmd.op = cmd.opArg = 0;
      let id = 0;
      if (bits & OP_BIT) { id = b.ru8(); cmd.op = b.ru8(); cmd.opArg = b.ru8(); }
      cmd.drive = bits & DRIVE_BIT ? 16 | (b.ru8() & 47) : 0;
      cmd.viewTick = ack + AHEAD - b.ru8();
      if (cmd.seq > newest && c.queue.length < 60) {
        // Repeated until confirmed, applied once.
        if (id && id !== c.op) c.op = id; else cmd.op = 0;
        c.queue.push(cmd);
      } else spareCmds.push(cmd);
    }
    // A request for other guns, repeated until answered. Anything that breaks the bench's rules is ignored.
    if (b.at >= b.end) return;
    const ask = b.ru8();
    if (!ask || ask === c.asked) return;
    c.asked = ask;
    const l = readLoadout(b);
    if (l) this.world.ask(c.player, l);
  }

  private write(c: Client): void {
    const w = this.world, b = this.out, me = c.player.s;
    for (let i = 0; i < 64; i++) if (c.gunSent[i] > c.gunOk[i] && arrived(c, c.gunSent[i])) c.gunOk[i] = c.gunSent[i];
    for (let i = 0; i < PARTS; i++) if (c.partSent[i] > c.partOk[i] && arrived(c, c.partSent[i])) c.partOk[i] = c.partSent[i];
    b.at = 0;
    b.u32(w.tick);
    b.u32(c.lastSeq);
    b.u8(c.player.id);
    b.u8(c.player.team);
    b.u8(c.epoch);
    // Which chunk the origin is at now, and the anchor of every place that follows.
    b.i16(w.originX); b.i16(w.originZ); b.anchor(me.x, me.y, me.z);
    b.u8(c.op);
    const r = w.rules, rules = b.at;
    b.u8((r.shoot ? 1 : 0) | (r.hurt ? 2 : 0) | (r.jams ? 4 : 0) | (r.heat ? 8 : 0));
    b.u8(c.asked);
    writeSelf(b, me);

    // Each event goes out in two packets running. Only if confirmations stall is the whole backlog repeated.
    let from = Math.max(c.ackEvent, c.sentEvent);
    if (w.tick >= c.dueTick) {
      if (c.ackEvent < c.dueEvent) from = c.ackEvent;
      c.dueEvent = w.eventCount; c.dueTick = w.tick + NET.resendTicks;
    }
    if (w.eventCount - from > 240) { from = w.eventCount - 240; b.bytes[rules] |= SKIPPED; }
    b.u32(from);
    const count = b.at;
    b.u8(0);
    let to = from;
    for (; to < w.eventCount && b.at < 640; to++) writeEvent(b, w.events[to % w.events.length], w.tick);
    b.bytes[count] = to - from;
    c.sentEvent = Math.min(c.lastCount, to); c.lastCount = to;

    // Whose guns the client does not know yet; its own first.
    const many = b.at, n = w.players.length;
    b.u8(0);
    for (let i = -1; i < n; i++) {
      const p = i < 0 ? c.player : w.players[i];
      if ((i >= 0 && p === c.player) || b.at > 760 || !due(p.equipped + 1, c.gunSent[p.id], c.gunOk[p.id], w.tick)) continue;
      b.u8(p.id); b.u8(p.equipped & 255); writeLoadout(b, p.loadout); b.bytes[many]++;
      c.gunSent[p.id] = w.tick;
    }

    if (this.road) { b.bytes[rules] |= ROAD_BIT; writeRoad(b, this.road); }
    if (w.fleet.list.length) b.bytes[rules] |= FLEET_BIT | (this.writeFleet(b, c) ? OWN_BIT : 0);

    // Who exists, then those near, then every second time those far. What does not fit goes first next time.
    let lo = 0, hi = 0;
    for (const p of w.players) if (p !== c.player) { if (p.id < 32) lo |= 1 << p.id; else hi |= 1 << (p.id - 32); }
    b.u32(lo); b.u32(hi);
    const bodies = b.at, beat = (w.tick / NET.snapshotEvery) & 1, start = c.turn;
    let cut = -1;
    b.u8(0);
    const NEAR2 = NEAR * NEAR;
    for (let far = 0; far < 2; far++) for (let k = 0; k < n; k++) {
      const i = (start + k) % n, p = w.players[i];
      if (p === c.player) continue;
      const px = p.s.x - me.x, pz = p.s.z - me.z;
      const away = px * px + pz * pz > NEAR2;
      if (away !== (far === 1) || (away && (p.id & 1) !== beat)) continue;
      if (b.at > MAX_SNAPSHOT - 46) { if (cut < 0) cut = i; continue; }
      writeRemote(b, p); b.bytes[bodies]++;
    }
    c.turn = cut < 0 ? start % Math.max(1, n) : cut;

    // Loose parts that changed since the client last had them.
    const at = b.at;
    b.u8(0);
    for (let k = 0; k < PARTS && b.at < MAX_SNAPSHOT - 14; k++) {
      const q = w.parts[(k + w.tick) % PARTS];
      if (!q.changed || !due(q.changed, c.partSent[q.id], c.partOk[q.id], w.tick)) continue;
      b.u8(q.id); b.u8(q.live ? 1 + q.mode : 0);
      if (q.live) { b.u8(q.owner); b.u8(q.origin); b.u16(q.bit); b.spot(q.x, q.y, q.z); if (q.mode === PartMode.SENTRY) b.i16(wrap(q.aimYaw) * ANG); }
      c.partSent[q.id] = w.tick;
      b.bytes[at]++;
    }
    this.writeMore(b, c);
    if (w.horde) this.writeHorde(b, c, w.horde, beat);
    c.link.send(b.bytes.subarray(0, b.at));
  }

  /** Power cores lying about, and the job in this player's hands: a flag byte, then only what there is. */
  private writeMore(b: Buf, c: Client): void {
    const { ultimates: u, mechanics: m, tick } = this.world, job = m?.jobs.get(c.player.id), flags = b.at;
    b.u8(0);
    if (u && (tick / NET.snapshotEvery) % 4 === 0) {
      b.bytes[flags] |= 1;
      const count = b.at;
      b.u8(0);
      for (const k of u.cores) if (b.bytes[count] < 6 && Math.hypot(k.x - c.player.s.x, k.z - c.player.s.z) < 150) { b.u8(k.id & 255); b.u8(k.ultId); b.spot(k.x, k.y, k.z); b.bytes[count]++; }
    }
    if (job) {
      b.bytes[flags] |= 2;
      b.u8(job.part | (job.kind === 'repair' ? 16 : 0)); b.u8(job.truckId); b.u32(job.qIndex); b.u32(job.choiceSeed); b.u32(job.issuedTick);
      b.u8(job.step); b.u8(job.streak); b.u8(job.lockout * 100); b.u8(m!.left(job) * 255);
    }
    // The Giant, 9 bytes: where it walks in world metres, what is left of its legs, and how long it has been falling.
    const g = this.giant;
    if (g && (g.active || g.fall > 0) && b.at < MAX_SNAPSHOT - 40) {
      b.bytes[flags] |= 4;
      b.u32(g.z * 10); b.i16(g.x * 10); b.u8((g.legLHp / GIANT.hp) * 255); b.u8((g.legRHp / GIANT.hp) * 255); b.u8(g.fall * 25);
    }
    const ws = this.world.workshop;
    if (ws && b.at < MAX_SNAPSHOT - 20) {
      b.bytes[flags] |= 8;
      this.writeWorkshop(b, ws);
    }
    // Heavy batteries, 9 bytes each: where they are and who has them.
    const hb = this.world.batteries;
    if (hb && b.at < MAX_SNAPSHOT - 34) {
      b.bytes[flags] |= 16;
      const at = b.at; b.u8(0);
      for (const q of hb.list) {
        if (!q.live) continue;
        b.bytes[at] |= 1 << q.id;
        b.spot(q.x, q.y, q.z); b.i8((wrap(q.yaw) / Math.PI) * 127); b.u8(q.a & 255); b.u8(q.b & 255);
      }
    }
    // Slice 17 loose truck parts (max 8 active, 0 bytes when none active and quiet).
    const lp = this.world.looseParts;
    let anyLoose = tick - lp.lastChange <= 24;
    if (!anyLoose) for (let i = 0; i < LOOSE_PARTS; i++) if (lp.list[i].live) { anyLoose = true; break; }
    if (anyLoose && b.at < MAX_SNAPSHOT - 20) {
      b.bytes[flags] |= 32;
      const at = b.at; b.u8(0);
      for (let i = 0; i < LOOSE_PARTS && b.at < MAX_SNAPSHOT - 12; i++) {
        const q = lp.list[i];
        if (!q.live) continue;
        b.bytes[at] |= 1 << i;
        b.u8(q.partBit & 255); b.u8(q.truckId & 7);
        b.spot(q.x, q.y, q.z); b.i8((wrap(q.yaw) / Math.PI) * 127);
        b.u8(q.by < 0 ? 255 : q.by & 255);
      }
    }
    // Slice 17 road flares (max 8 active, 0 bytes when no flares live or recently expired).
    const fl = this.world.flares;
    let anyFlare = false;
    for (let i = 0; i < MAX_FLARES; i++) {
      const f = fl.list[i];
      if (f.live || (f.changed > 0 && tick - f.changed <= 24)) { anyFlare = true; break; }
    }
    if (anyFlare && b.at < MAX_SNAPSHOT - 18) {
      b.bytes[flags] |= 64;
      const at = b.at; b.u8(0);
      for (let i = 0; i < MAX_FLARES && b.at < MAX_SNAPSHOT - 10; i++) {
        const f = fl.list[i];
        if (!f.live) continue;
        b.bytes[at] |= 1 << i;
        b.spot(f.x, f.y, f.z);
        b.u8(clamp(Math.round(f.ttl * 5), 0, 255));
        b.u16(f.seq & 0xffff);
      }
    }
    // The happening nearby, 4 bytes: which, how far on, its level and its bits.
    const hap = this.happenings, i = hap ? hap.near : -1;
    if (hap && i >= 0 && b.at < MAX_SNAPSHOT - 5) { b.bytes[flags] |= 128; b.u8(i); b.u8(hap.phase[i]); b.u8(hap.t[i]); b.u8(hap.bits[i]); }
  }

  private writeWorkshop(b: Buf, ws: Workshop): void {
    b.u32(ws.found);
    const cMaskAt = b.at;
    b.u16(0);
    let cMask = 0;
    for (let i = 0; i < CRATES; i++) {
      const c = ws.crates[i];
      if (!c.live || b.at > MAX_SNAPSHOT - 18) continue;
      cMask |= 1 << i;
      b.u8(c.up);
      b.spot(c.x, c.y, c.z);
      b.u8(c.by < 0 ? 255 : c.by);
      b.u8(Math.min(255, c.price));
    }
    b.view.setUint16(cMaskAt, cMask);
    const mMaskAt = b.at;
    b.u8(0);
    let mMask = 0;
    for (let i = 0; i < MINES; i++) {
      const m = ws.mines[i];
      if (!m.live || b.at > MAX_SNAPSHOT - 12) continue;
      mMask |= 1 << i;
      b.spot(m.x, m.y, m.z);
      b.u8(Math.min(255, Math.round(m.falls * 50)));
    }
    b.bytes[mMaskAt] = mMask;
    // The harpoons at work, 5 bytes for a catch and 8 for a spear in the air, nothing while they rest.
    const hAt = b.at, hs = ws.harpoons;
    b.u8(0);
    for (const id of hs.ids) for (let i = 0; i < SPEARS; i++) {
      const r = hs.of(id)[i];
      if (r.phase === Spear.READY || b.at > MAX_SNAPSHOT - 14) continue;
      b.bytes[hAt]++;
      b.u8(id | (i << 3) | (r.phase << 4) | (r.what << 6));
      if (r.phase === Spear.FLYING) b.spot(r.x, r.y, r.z);
      else if (r.phase === Spear.HELD) {
        b.u8(r.who < 0 ? 255 : r.who); b.u8(clamp((r.line.pull / r.line.spec.breaks) * 255, 0, 255)); b.u8(Math.min(255, r.line.slack * 10));
        if (r.what === Catch.TRUCK) { b.i8(r.lx * 100); b.i8(r.lz * 30); } else if (r.what === Catch.GIANT) b.spot(r.x, r.y, r.z);
      }
    }
    // What the magnet can pull: two bytes for which there are; a place only when it is new and now and then again, since it lies still. 2 bytes for one on its way.
    const lAt = b.at, { list } = ws.loot, { tick } = this.world;
    b.u16(0); b.u8(0);
    let lMask = 0;
    for (let i = 0; i < LOOT; i++) {
      const q = list[i];
      if (!q.live) continue;
      lMask |= 1 << i;
      const fresh = tick - q.changed < 24;
      if ((q.by < 0 && !fresh && (Math.floor(tick / NET.snapshotEvery) + i * 5) % 20) || b.at > MAX_SNAPSHOT - 12) continue;
      b.bytes[lAt + 2]++;
      b.u8(i | (q.kind << 4) | (q.by >= 0 ? 128 : 0));
      if (q.by >= 0) b.u8(q.by); else b.spot(q.x, q.y, q.z);
    }
    b.view.setUint16(lAt, lMask);
  }

  /** Compact zombie & pile section (~6 B per zombie, ~10 B per pile; near at 15 Hz on alternating beats, far at 5 Hz). */
  private writeHorde(b: Buf, c: Client, h: Horde, beat: number): void {
    const { world: w } = this, me = c.player.s;
    let anyLive = h.aliveCount > 0;
    if (!anyLive) for (let i = 0; i < MAX_PILES; i++) { const p = h.piles[i]; if (p.live || w.tick - p.changed <= 20) { anyLive = true; break; } }
    if (!anyLive) return;
    // 10-byte live bitmask (80 slots)
    for (let byte = 0; byte < 10; byte++) {
      let mask = 0;
      const base = byte * 8;
      for (let bit = 0; bit < 8; bit++) if (h.list[base + bit].live) mask |= 1 << bit;
      b.u8(mask);
    }
    const zAt = b.at;
    b.u8(0);
    const farPhase = Math.floor(w.tick / NET.snapshotEvery) % 6;
    const ax = b.ax, ay = b.ay, az = b.az, mx = me.x, mz = me.z;
    for (let i = 0; i < ZOMBIE_SLOTS && b.at < MAX_SNAPSHOT - 26; i++) {
      const z = h.list[i];
      if (!z.live) continue;
      const rx = z.x - mx, rz = z.z - mz, d2 = rx * rx + rz * rz;
      if (d2 > 24964) continue; // 158²
      const near = d2 <= 2304; // 48²
      if (near ? ((i & 1) !== beat && w.tick - z.changed > 4) : ((i % 6) !== farPhase && w.tick - z.changed > 4)) continue;
      const high = z.state === ZState.LEAP || z.state === ZState.CLIMB || z.state === ZState.CLING || z.kind === ZKind.PICKER;
      const maskOff = z.mask !== 0x3f;
      const extKind = z.kind >= 7;
      const dx = clamp(Math.round((z.x - ax) * 25) + 4096, 0, 8191);
      const dz = clamp(Math.round((z.z - az) * 25) + 4096, 0, 8191);
      const y6 = Math.round(((wrap(z.yaw) + Math.PI) / (Math.PI * 2)) * 63) & 63;
      b.u8(i | (high ? 128 : 0));
      b.u32((dx | (dz << 13) | (y6 << 26)) >>> 0);
      b.u8((z.state & 15) | ((extKind ? 7 : z.kind & 7) << 4) | (maskOff ? 128 : 0));
      if (extKind) b.u8(z.kind & 255);
      if (high) b.i8(clamp(Math.round((z.y - ay) * 10), -127, 127));
      if (maskOff) b.u8(z.mask & 63);
      b.bytes[zAt]++;
    }
    // Piles (~10 B each at 10 Hz)
    const pAt = b.at;
    b.u8(0);
    if ((w.tick / NET.snapshotEvery) % 3 === 0) {
      for (let i = 0; i < MAX_PILES && b.at < MAX_SNAPSHOT - 12; i++) {
        const p = h.piles[i];
        if (!p.live && w.tick - p.changed > 20) continue;
        b.u8(i | (p.live ? 128 : 0));
        if (p.live) {
          b.spot(p.x, p.y, p.z);
          b.u8(clamp(Math.round(p.height * 40), 0, 255));
          b.u8(clamp(p.feed, 0, 255));
          b.i8(clamp(Math.round(p.nx * 127), -127, 127));
          b.i8(clamp(Math.round(p.nz * 127), -127, 127));
        }
        b.bytes[pAt]++;
      }
    }
  }

  /** The trucks about, what is wrong with them, new dents, and for a driver the whole machine. */
  private writeFleet(b: Buf, c: Client): boolean {
    const { world: w } = this, { fleet } = w, me = c.player.s;
    b.u8(fleet.wet * 200);
    const count = b.at;
    b.u8(0);
    for (const v of fleet.list) {
      if (!v.live) continue;
      const vx = v.s[T.X] - me.x, vz = v.s[T.Z] - me.z;
      if (vx * vx + vz * vz > 250000) continue; // 500²
      // News of its parts goes out for a while after each change, smoothly while searchlight sweeps, and periodically in any case.
      const wantNews = w.tick - v.changed < 8 || (v.s[T.SEARCH] > 0 && ((w.tick / NET.snapshotEvery) & 1) === 0) || (w.tick / NET.snapshotEvery + v.id * 2) % 12 === 0;
      writeTruck(b, v, wantNews, !!w.workshop?.open.has(v.id), v.owes);
      b.bytes[count]++;
    }
    const dents = b.at;
    b.u8(0);
    for (const v of fleet.list) for (let i = 0; v.live && i < v.dents.length && b.bytes[dents] < 10; i++) {
      const k = v.id * DENTS + i, d = v.dents[i];
      if (c.dentSent[k] > c.dentOk[k] && arrived(c, c.dentSent[k])) c.dentOk[k] = c.dentSent[k];
      if (!due(d.at + 1, c.dentSent[k], c.dentOk[k], w.tick)) continue;
      b.u8(k); writeDent(b, d); b.bytes[dents]++; c.dentSent[k] = w.tick;
    }
    const own = fleet.of(c.player);
    if (!own || placeOf(me.seat) !== Seat.DRIVER || ((w.tick / NET.snapshotEvery) & 1 && w.tick - own.touched > 4)) return false;
    writeOwn(b, own.s);
    return true;
  }
}
/** Rules byte: older events were dropped, do not wait for them. Command bits: an op follows. */
const SKIPPED = 16, ROAD_BIT = 32, FLEET_BIT = 64, OWN_BIT = 128, OP_BIT = 1 << 15, DRIVE_BIT = 1 << 14;
/** While a snapshot is late a client looks a little past the last one it has. */
const AHEAD = 16;
const spareCmds: Cmd[] = [];

/** One zombie as drawn on the client, interpolated from compact snapshots. */
export interface ZombieView {
  id: number; slot: number; present: boolean; kind: number; state: number; mask: number;
  x: number; y: number; z: number; yaw: number;
  tx: number; ty: number; tz: number; tyaw: number;
  high: boolean; animT: number;
}
/** A harpoon as drawn: what it is doing (`Spear`), what hangs on it (`Catch`) and which, how near the line is to snapping (0 to 1), metres of it lying loose. */
export interface ReelView { truck: number; phase: number; what: number; who: number; pull: number; slack: number; lx: number; lz: number; x: number; y: number; z: number }
/** A repair (or an overclock) as its mechanic sees it. `left`: how much of the part is still broken, or of the charge still missing. */
export interface JobView { part: number; repair: boolean; truck: number; qIndex: number; choiceSeed: number; issued: number; step: number; streak: number; lockout: number; left: number }
export interface PileView { id: number; live: boolean; x: number; y: number; z: number; nx: number; nz: number; height: number; feed: number }
const newZombieView = (slot: number): ZombieView => ({ id: ZOMBIE_MIN + slot, slot, present: false, kind: 0, state: 0, mask: 0x3f, x: 0, y: 0, z: 0, yaw: 0, tx: 0, ty: 0, tz: 0, tyaw: 0, high: false, animT: (slot * 0.37) % 1 });
const newPileView = (id: number): PileView => ({ id, live: false, x: 0, y: 0, z: 0, nx: 0, nz: 1, height: 0, feed: 0 });

/** How far behind a truck may have been drawn when its wheel is taken, metres: 28 m/s and 0.4 s. */
const HANDOVER = 12;
/** One truck as others draw it: place, turn, speed, wheel angle, revs, pedal, four springs, how far each tyre's speed is off the road's. */
const POSE = 21;
const P = { X: 0, QX: 3, VX: 7, STEER: 10, REV: 11, GAS: 12, SPRING: 13, SLIP: 17 } as const;
const axes = newAxes(), shown = new Float64Array(7);
/** `late`: riders see it where its own speed has carried it by now, not halting and leaping with its driver's line. */
function writeTruck(b: Buf, v: Vehicle, news: boolean, garageOpen = false, late = 0): void {
  const { s } = v;
  b.u8(v.id | (v.kind << 3) | (news ? 128 : 0));
  b.u8(s[T.GEAR] | (s[T.DEAD] ? 8 : 0) | (v.fire > 0 ? 16 : 0) | (s[T.STALL] ? 32 : 0) | (v.drive.brake > 0.1 || v.drive.hand ? 64 : 0) | (s[T.CRANK] > 0 ? 128 : 0));
  shownAt(s, late, shown);
  b.spot(shown[0], shown[1], shown[2]);
  for (let i = 3; i < 7; i++) b.i16(shown[i] * 32767);
  for (let i = 0; i < 3; i++) b.i16(s[T.VX + i] * VEL);
  b.i8((s[T.STEER] / TRUCK.lock) * 127); b.u8(Math.min(255, rpmOf(s) / 25)); b.u8(s[T.GAS] * 255);
  axesOf(s, axes);
  const ahead = s[T.VX] * axes[6] + s[T.VY] * axes[7] + s[T.VZ] * axes[8];
  for (let i = 0; i < 4; i++) b.u8((s[W0 + i * WN] / TRUCK.travel) * 255);
  for (let i = 0; i < 4; i++) b.i8((s[W0 + i * WN + TW.SPIN] * TRUCK.radius - ahead) * 8);
  if (!news) return;
  b.u8(s[T.TEMP]); b.u8(v.hull * 255); b.u8(v.belt); b.u8(v.dents.length);
  for (const k of SHARES) b.u8(s[k] * 255);
  for (let i = 0; i < 4; i++) { const o = W0 + i * WN; b.u8(s[o + TW.FLAT] * 255); b.i8(s[o + TW.BENT] * 800); b.u8(s[o + TW.SPRUNG] * 255); }
  let glass = 0;
  for (let i = 0; i < 6; i++) glass |= v.glass[i] << (i * 2);
  b.u16(glass);
  for (let i = 0; i < MOUNTS; i++) b.u8(v.kit[i]);
  for (let i = 0; i < LOOKS; i++) b.u8(v.looks[i]);
  for (let i = 0; i < HABITS; i++) b.u8(habit(v.habits, i));
  b.u8(s[T.FAULT] | (s[T.WARN] > 0 ? 16 : 0));
  b.u8((v.radio & 3) | (garageOpen ? 4 : 0) | (v.docked >= 0 ? 8 : 0));
  if (v.docked >= 0) { b.u8(v.docked); b.u8(v.dockMount >= 0 ? v.dockMount : 0); }
  // Slice 17 compact truck state: lost parts, bonnet/plough/search flags, lamps, shock cd, flares, noise (+2 B aim when searchlight on).
  b.u8(s[T.LOST] & 255);
  b.u8((s[T.BONNET] & 3) | ((s[T.PLOUGH] & 3) << 2) | (s[T.SEARCH] > 0 ? 16 : 0) | (s[T.TAIL] > 0 ? 32 : 0));
  b.u8(clamp(Math.round(s[T.LAMP_L] * 255), 0, 255));
  b.u8(clamp(Math.round(s[T.LAMP_R] * 255), 0, 255));
  b.u8(clamp(Math.round(s[T.SHOCK_CD] * 25), 0, 255));
  b.u8(clamp(Math.round(s[T.FLARES]), 0, 255));
  b.u8(clamp(Math.round(s[T.NOISE]), 0, 100));
  if (s[T.SEARCH] > 0) {
    b.i8((wrap(s[T.SYAW]) / Math.PI) * 127);
    b.i8(s[T.SPITCH] * 80);
  }
  // Slice 18: shells, the breech, a shot on its way, and whose arm is on the socket.
  b.u8((s[T.SHELLS] & 7) | ((s[T.BREECH] & 3) << 3) | (s[T.KICK] > 0 ? 32 : 0) | (v.socketOwner >= 0 ? 64 : 0) | (v.fling ? 128 : 0));
  if (v.socketOwner >= 0) b.u8(v.socketOwner);
  if (v.fling) b.u32(v.fling);
}
const SHARES = [T.OIL, T.FUEL, T.WEAR, T.ENGINE, T.RADIATOR, T.SUMP, T.TANK, T.CHARGE] as const;
function writeDent(b: Buf, d: Dent): void { b.i8(d.x * 40); b.i8(d.y * 40); b.i8(d.z * 40); b.i8(d.nx * 127); b.i8(d.ny * 127); b.i8(d.nz * 127); b.u16(d.e * 60); }
function readDent(b: Buf): Dent { return { x: b.ri8() / 40, y: b.ri8() / 40, z: b.ri8() / 40, nx: b.ri8() / 127, ny: b.ri8() / 127, nz: b.ri8() / 127, e: b.ru16() / 60, at: 0 }; }
/** Bit for bit, as `writeSelf`: what sits at zero is left out. */
export function writeOwn(b: Buf, s: TruckState): void {
  const mask = b.at;
  b.at += Math.ceil(TRUCK_SIZE / 8);
  b.bytes.fill(0, mask, b.at);
  for (let i = 0; i < TRUCK_SIZE; i++) if (s[i] !== 0) { b.bytes[mask + (i >> 3)] |= 1 << (i & 7); b.f32(s[i]); }
}
export function readOwn(b: Buf, s: TruckState): void {
  const mask = b.at;
  b.at += Math.ceil(TRUCK_SIZE / 8);
  for (let i = 0; i < TRUCK_SIZE; i++) s[i] = b.bytes[mask + (i >> 3)] & (1 << (i & 7)) ? b.rf32() : 0;
}

function writeLoadout(b: Buf, l: Loadout): void {
  for (const code of l.codes) { b.u8(code.length); for (let i = 0; i < code.length; i++) b.u8(code[i]); }
}
function readLoadout(b: Buf): Loadout | null {
  const codes: number[][] = [];
  for (let i = 0; i < 3; i++) {
    const n = b.ru8();
    if (n > CODE_MAX || b.at + n > b.end) return null;
    codes.push(Array.from(b.bytes.subarray(b.at, b.at + n)));
    b.at += n;
  }
  return loadout(codes);
}

/**
 * The client's own state goes out lossless, so replaying from it is exact. Most fields sit at their
 * resting value, so a bitmask says which ones do not; needing no history, it survives packet loss.
 */
const RESTING = newPlayerState();
const FLOATS = STATE_KEYS.length - STATE_U32;
export function writeSelf(b: Buf, s: PlayerState): void {
  const mask = b.at;
  b.at += Math.ceil(STATE_KEYS.length / 8);
  b.bytes.fill(0, mask, b.at);
  for (let i = 0; i < STATE_KEYS.length; i++) {
    const v = s[STATE_KEYS[i]];
    if (v === Math.fround(RESTING[STATE_KEYS[i]])) continue;
    b.bytes[mask + (i >> 3)] |= 1 << (i & 7);
    if (i < FLOATS) b.f32(v);
    else b.u32(v);
  }
}
export function readSelf(b: Buf, s: PlayerState): void {
  const mask = b.at;
  b.at += Math.ceil(STATE_KEYS.length / 8);
  for (let i = 0; i < STATE_KEYS.length; i++) {
    if (!(b.bytes[mask + (i >> 3)] & (1 << (i & 7)))) s[STATE_KEYS[i]] = Math.fround(RESTING[STATE_KEYS[i]]);
    else s[STATE_KEYS[i]] = i < FLOATS ? b.rf32() : b.ru32();
  }
}

/** Extension byte. DISGUISE is for Slice 5. PARTS: how damaged the head, torso and limbs are. ON: who carries it. */
const X = { MASS: 1, COVER: 2, UPGRADES: 4, WEAK: 8, DISGUISE: 16, FOREIGN: 32, PARTS: 64, ON: 128 } as const;
/** Below this a battery shows as failing. */
export const LOW_POWER = 20;

/** The road's own section, a fixed small size: about 40 bytes and 9 for every drone. */
const at = (b: Buf, p: { x: number; y: number; z: number }): void => { b.spot(p.x, p.y, p.z); };
const byte = (n: number): number => Math.round(clamp(n, 0, 1) * 255);
export function writeRoad(b: Buf, v: RoadView): void {
  b.u8(v.phase | (v.watcher ? 8 : 0) | (v.cell ? 16 : 0) | (v.low ? 32 : 0));
  b.u8(byte(v.heat / 100)); b.u8(byte(v.suspicion)); b.u8(byte(v.progress));
  if (v.watcher) at(b, v.watcher);
  if (v.cell) { at(b, v.cell); b.u8((v.cell.holder + 1) | (v.cell.have ? 128 : 0)); b.u8(byte(v.cell.burn)); }
  b.u32(v.loot);
  b.u8(Math.min(255, v.wave)); b.u8(Math.min(255, v.left)); b.u16(Math.min(6000, Math.ceil(v.timer)));
  b.u8(v.drones.length);
  for (const d of v.drones) { b.u8(d.state); if (d.state) { at(b, d); b.i16(wrap(d.yaw) * ANG); } }
  b.u8(v.cameras.length);
  for (const c of v.cameras) { b.u8(c.state); b.i8((wrap(c.yaw) / Math.PI) * 127); }
}
const spot = (b: Buf): { x: number; y: number; z: number } => { const p = { x: 0, y: 0, z: 0 }; b.rspot(p); return p; };
export function readRoad(b: Buf, v: RoadView): void {
  const f = b.ru8();
  v.phase = f & 7; v.low = !!(f & 32);
  v.heat = (b.ru8() / 255) * 100; v.suspicion = b.ru8() / 255; v.progress = b.ru8() / 255;
  v.watcher = f & 8 ? spot(b) : null;
  if (f & 16) { const p = spot(b), h = b.ru8(); v.cell = { ...p, holder: (h & 127) - 1, have: h > 127, burn: b.ru8() / 255 }; } else v.cell = null;
  v.loot = b.ru32();
  v.wave = b.ru8(); v.left = b.ru8(); v.timer = b.ru16();
  v.drones.length = b.ru8();
  for (let i = 0; i < v.drones.length; i++) {
    const d = v.drones[i] ??= { id: i, x: 0, y: 0, z: 0, yaw: 0, state: 0 };
    d.state = b.ru8();
    if (d.state) { b.rspot(d); d.yaw = b.ri16() / ANG; }
  }
  v.cameras.length = b.ru8();
  for (let i = 0; i < v.cameras.length; i++) { const c = v.cameras[i] ??= { yaw: 0, state: 0 }; c.state = b.ru8(); c.yaw = (b.ri8() / 127) * Math.PI; }
}

function writeRemote(b: Buf, p: Player): void {
  const s = p.s, moving = Math.abs(s.vx) + Math.abs(s.vy) + Math.abs(s.vz) > 0.01, whole = s.mask === FULL_BODY_MASK;
  b.u8(p.id);
  // Which of the fields below are away from rest; most bodies leave out most of them.
  const heat = Math.min(127, Math.round(heatOf(s) * 120));
  const foreign = s.foreign & s.mask;
  const extra = (p.mass !== COMBAT.bodyMass ? X.MASS : 0) | (s.cover || s.lean ? X.COVER : 0) | (s.gear ? X.UPGRADES : 0) | (s.power < LOW_POWER || s.fluid < BODY.low ? X.WEAK : 0) | (foreign ? X.FOREIGN : 0) | (s.parts & 0xfff || s.junk ? X.PARTS : 0) | (s.on > 0 && s.on < 256 ? X.ON : 0) | (p.disguise ? X.DISGUISE : 0);
  const flags = (moving ? 1 : 0) | (s.ads || s.sprintT ? 2 : 0) | (heat > 40 || s.jam & (1 << s.weapon) ? 4 : 0) | (s.reloadT ? 8 : 0) | (s.switchT ? 16 : 0) | (Math.abs(s.height - STAND) > 0.005 ? 32 : 0) | (whole ? 0 : 64) | (extra ? 128 : 0);
  b.u8(flags);
  b.spot(s.x, s.y, s.z);
  // Under half a degree of error in where someone else looks up or down; their shots carry exact angles.
  b.i16(wrap(s.yaw) * ANG); b.i8(s.pitch * 80);
  b.u8(s.move | (s.alive ? 8 : 0) | (s.grounded ? 16 : 0) | (s.crouched ? 32 : 0) | (s.rope << 6));
  // Running speeds fit a byte per axis; only the rope needs more.
  const quick = Math.max(Math.abs(s.vx), Math.abs(s.vy), Math.abs(s.vz)) > 12.6;
  b.u8(s.weapon | ((s.wsgn > 0 ? 1 : 0) << 2) | (s.recalling << 3) | (p.team << 4) | (quick ? 128 : 0));
  if (moving && !quick) { b.i8(s.vx * 10); b.i8(s.vy * 10); b.i8(s.vz * 10); }
  if (quick) { b.i16(s.vx * VEL); b.i16(s.vy * VEL); b.i16(s.vz * VEL); }
  if (flags & 2) b.u8((Math.round(s.ads * 15) << 4) | Math.round(s.sprintT * 15));
  if (flags & 4) b.u8(heat | (s.jam & (1 << s.weapon) ? 128 : 0));
  if (flags & 8) { b.u8((1 - s.reloadT / s.actT) * 255); b.u8(s.act | (Math.min(15, Math.round(s.actT * 2)) << 4)); }
  if (flags & 16) b.u8((s.switchT / 0.5) * 255);
  if (flags & 32) b.u8((s.height / 2.5) * 255);
  if (flags & 64) { b.u16(s.mask); }
  if (extra) {
    b.u8(extra);
    if (extra & X.MASS) b.u8(p.mass / 10);
    if (extra & X.COVER) { b.u8(s.cover | (s.cside > 0 ? 4 : 0) | (Math.round(s.peek * 31) << 3)); b.i8(s.lean * 127); b.u8(Math.round((Math.atan2(s.cnx, s.cnz) / (2 * Math.PI)) * 256) & 255); }
    if (extra & X.UPGRADES) b.u8(s.gear);
    if (extra & X.PARTS) { b.u16((s.parts & 0xfff) | (s.junk ? 0x1000 : 0)); if (s.junk) b.u16(s.junk); }
    if (extra & X.FOREIGN) { b.u8(foreign); for (let i = 0; i < 6; i++) if (foreign & (1 << i)) b.u8(originOf(s, i, p.id)); }
    if (extra & X.ON) b.u8(s.on);
  }
  if (s.move === Move.WALLRUN) b.i16(Math.atan2(s.wnx, s.wnz) * ANG); else if (s.move === Move.SEAT) b.u8(s.seat);
  if (s.rope) b.spot(s.rx, s.ry, s.rz);
}

/** What the renderer needs to know about a body. The local player and remote ones look the same. */
export interface View {
  id: number; team: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  yaw: number; pitch: number;
  move: number; alive: number; grounded: number; crouched: number;
  weapon: number; mask: number; mass: number;
  ads: number; sprintT: number; switchT: number; height: number;
  /** Reload or jam clearing: which one (0 for none), how far along (0 to 1) and how long it takes. */
  act: number; actU: number; actT: number;
  /** The gun in hand: barrel heat, and whether it is jammed. */
  heat: number; jam: number;
  wsgn: number; wallYaw: number; recalling: number;
  rope: number; rx: number; ry: number; rz: number;
  /** In tow behind a truck (worked out where it is drawn): 1 on its feet, 2 on its back. */
  tow: number;
  cover: number; peek: number; lean: number; cnx: number; cnz: number; cside: number;
  gear: number; weak: number; parts: number; disguise: number;
  /** Junk it wears (see junk.ts). */
  junk: number;
  /** Who carries this body: id + 1, and the place in the bag from bit 6. */
  on: number;
  /** Its seat in a truck (`seatOf`). */
  seat: number;
  /** Limbs worn from another body, and whose they are (six bits each, head first, in two numbers). */
  foreign: number; from0: number; from1: number;
  /** False once the server stops sending this body. */
  present: boolean;
}
export const newView = (id: number): View => ({
  id, team: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, move: 0, alive: 1, grounded: 1, crouched: 0,
  weapon: 0, mask: 0xfff, mass: 90, ads: 0, sprintT: 0, act: 0, actU: 0, actT: 1, heat: 0, jam: 0, switchT: 0, height: 1.9, wsgn: 1, wallYaw: 0, recalling: 0,
  rope: Rope.IDLE, rx: 0, ry: 0, rz: 0, tow: 0, cover: 0, peek: 0, lean: 0, cnx: 0, cnz: 0, cside: 1, gear: 0, weak: 0, parts: 0, disguise: 0, junk: 0, on: 0, seat: 0, foreign: 0, from0: 0, from1: 0, present: true,
});
const VIEW_KEYS = Object.keys(newView(0)) as (keyof View)[];
const copyView = (a: View, b: View) => { for (const k of VIEW_KEYS) (a as unknown as Record<string, unknown>)[k] = b[k]; };

function readRemote(b: Buf, v: View): void {
  const flags = b.ru8();
  b.rspot(v);
  v.yaw = b.ri16() / ANG; v.pitch = b.ri8() / 80;
  const f = b.ru8();
  v.move = f & 7; v.alive = (f >> 3) & 1; v.grounded = (f >> 4) & 1; v.crouched = (f >> 5) & 1; v.rope = f >> 6;
  const g = b.ru8();
  v.weapon = g & 3; v.wsgn = g & 4 ? 1 : -1; v.recalling = (g >> 3) & 1; v.team = (g >> 4) & 7;
  v.vx = v.vy = v.vz = 0;
  if (flags & 1 && !(g & 128)) { v.vx = b.ri8() / 10; v.vy = b.ri8() / 10; v.vz = b.ri8() / 10; }
  if (g & 128) { v.vx = b.ri16() / VEL; v.vy = b.ri16() / VEL; v.vz = b.ri16() / VEL; }
  const up = flags & 2 ? b.ru8() : 0;
  v.ads = (up >> 4) / 15; v.sprintT = (up & 15) / 15;
  const hot = flags & 4 ? b.ru8() : 0;
  v.heat = (hot & 127) / 120; v.jam = hot >> 7;
  v.actU = v.act = 0; v.actT = 1;
  if (flags & 8) { v.actU = b.ru8() / 255; const k = b.ru8(); v.act = k & 15; v.actT = Math.max(0.5, (k >> 4) / 2); }
  v.switchT = flags & 16 ? (b.ru8() / 255) * 0.5 : 0;
  v.height = flags & 32 ? (b.ru8() / 255) * 2.5 : STAND;
  v.mask = FULL_BODY_MASK;
  if (flags & 64) { v.mask = b.ru16(); }
  const extra = flags & 128 ? b.ru8() : 0;
  v.mass = extra & X.MASS ? b.ru8() * 10 : COMBAT.bodyMass;
  v.cover = v.peek = v.lean = v.cnx = v.cnz = v.foreign = v.from0 = v.from1 = 0;
  if (extra & X.COVER) { const k = b.ru8(); v.cover = k & 3; v.cside = k & 4 ? 1 : -1; v.peek = (k >> 3) / 31; v.lean = b.ri8() / 127; const a = (b.ru8() / 256) * 2 * Math.PI; v.cnx = Math.sin(a); v.cnz = Math.cos(a); }
  v.gear = extra & X.UPGRADES ? b.ru8() : 0;
  v.weak = extra & X.WEAK ? 1 : 0;
  v.disguise = extra & X.DISGUISE ? 1 : 0;
  v.parts = extra & X.PARTS ? b.ru16() : 0;
  v.junk = v.parts & 0x1000 ? b.ru16() : 0; v.parts &= 0xfff;
  if (extra & X.FOREIGN) { const worn = b.ru8(); for (let i = 0; i < 6; i++) if (worn & (1 << i)) setOrigin(v, i, b.ru8(), -1); }
  v.on = extra & X.ON ? b.ru8() : 0;
  v.seat = 0;
  if (v.move === Move.WALLRUN) v.wallYaw = b.ri16() / ANG; else if (v.move === Move.SEAT) v.seat = b.ru8();
  if (v.rope) { b.rspot(place); v.rx = place.x; v.ry = place.y; v.rz = place.z; }
}

// ---------------------------------------------------------------- client

const RING = 32;
/** A truck as this client knows it. `now` is what is drawn: see `P` for the places in it. */
export interface TruckView {
  id: number; kind: number; present: boolean;
  now: Float64Array; axes: Float64Array;
  gear: number; dead: boolean; fire: boolean; stall: boolean; braking: boolean; cranking: boolean;
  temp: number; hull: number; belt: number; oil: number; fuel: number; wear: number; engine: number; radiator: number; sump: number; tank: number; /** What its battery holds. */ charge: number; /** What is going wrong (fault-kinds.ts), and whether it only announces itself yet. */ fault: number; warn: boolean; /** How far it is let go into a drift; known only of the one driven here. */ drift: number;
  flat: Float64Array; bent: Float64Array; sprung: Float64Array; glass: Uint8Array;
  dents: Dent[]; /** Goes up with every new or changed dent. */ marks: number;
  /** Slice 12: fitted upgrade bytes, show-off looks, habit levels (0..3), radio level (0..3), docked player, garage open. */
  kit: Uint8Array; looks: Uint8Array; habits: Uint8Array; radio: number; docked: number; dockMount: number; garageOpen: boolean; /** The man-sling lets go at this tick (0: not). */ fling: number;
  /** Slice 17: lost body-part mask, bonnet state (0/1/2), headlight health (0..1), plough height (0/1/2), searchlight & aim, shock cd, flares, noise (0..100). */
  lost: number; bonnet: number; lampL: number; lampR: number; plough: number; search: boolean; syaw: number; spitch: number; shockCd: number; flares: number; noise: number;
  /** Slice 18: the Thumper's rack, how far its loader is, a shot on its way; whose arm is on the socket (-1 nobody's). */
  shells: number; breech: number; kick: boolean; socketOwner: number;
  /** A Tailgater hangs on the tailgate. */
  tailed: boolean;
  /** Driven by the player here. */
  own: boolean;
  readonly snaps: Float64Array[]; readonly ticks: Float64Array; head: number;
}
export interface CrateView { id: number; live: boolean; up: number; x: number; y: number; z: number; by: number; price: number }
/** The heavy battery, and the ids at its two ends (-1 nobody). */
export interface BatteryView { id: number; live: boolean; x: number; y: number; z: number; yaw: number; a: number; b: number }
export interface LoosePartView { id: number; live: boolean; partBit: number; truckId: number; x: number; y: number; z: number; yaw: number; by: number }
export interface FlareView { id: number; live: boolean; x: number; y: number; z: number; ttl: number; seq: number }
export interface MineView { live: boolean; x: number; y: number; z: number; falls: number }
export const TRUCK_POSE = P;
const newTruckView = (id: number): TruckView => ({
  id, kind: 0, present: false, now: new Float64Array(POSE), axes: newAxes(), gear: 1, dead: false, fire: false, stall: false, braking: false, cranking: false,
  temp: 70, hull: 1, belt: 0, oil: 1, fuel: 1, wear: 0, engine: 0, radiator: 0, sump: 0, tank: 0, charge: 1, fault: 0, warn: false, drift: 0, flat: new Float64Array(4), bent: new Float64Array(4), sprung: new Float64Array(4), glass: new Uint8Array(6), dents: [], marks: 0,
  kit: new Uint8Array(MOUNTS), looks: new Uint8Array(LOOKS), habits: new Uint8Array(HABITS), radio: 0, docked: -1, dockMount: -1, garageOpen: false, fling: 0,
  lost: 0, bonnet: 0, lampL: 1, lampR: 1, plough: 0, search: false, syaw: 0, spitch: 0, shockCd: 0, flares: 4, noise: 0, shells: 4, breech: 0, kick: false, socketOwner: -1, tailed: false,
  own: false,
  snaps: Array.from({ length: RING }, () => new Float64Array(POSE)), ticks: new Float64Array(RING).fill(-1), head: -1,
});
/** A truck at time `t` between what the server sent; carried on for a moment where that ends. */
function truckAt(v: TruckView, t: number, out: Float64Array): boolean {
  let lo = -1, hi = -1;
  for (let i = 0; i < RING; i++) {
    const k = v.ticks[i];
    if (k < 0) continue;
    if (k <= t && (lo < 0 || k > v.ticks[lo])) lo = i;
    if (k > t && (hi < 0 || k < v.ticks[hi])) hi = i;
  }
  if (lo < 0) lo = hi;
  if (hi < 0) hi = lo;
  if (lo < 0) return false;
  const A = v.snaps[lo], B = v.snaps[hi], span = v.ticks[hi] - v.ticks[lo], u = span > 0 ? (t - v.ticks[lo]) / span : 0;
  if (Math.abs(A[0] - B[0]) + Math.abs(A[2] - B[2]) > Math.max(6, span)) { out.set(u > 0.5 ? B : A); return true; }
  const same = A[3] * B[3] + A[4] * B[4] + A[5] * B[5] + A[6] * B[6] < 0 ? -1 : 1;
  for (let i = 0; i < POSE; i++) out[i] = A[i] + (B[i] * (i >= 3 && i < 7 ? same : 1) - A[i]) * u;
  const n = 1 / Math.sqrt(out[3] * out[3] + out[4] * out[4] + out[5] * out[5] + out[6] * out[6]);
  for (let i = 3; i < 7; i++) out[i] *= n;
  // Between two snapshots a truck speeds up or slows down: the speeds at both ends bend the line.
  if (span > 0) { const w = u * (1 - u) * (span / TICK_HZ); for (let i = 0; i < 3; i++) { const m = ((B[i] - A[i]) / span) * TICK_HZ; out[i] += w * ((A[7 + i] - m) * (1 - u) - (B[7 + i] - m) * u); } }
  if (v.ticks[hi] < t) { const k = Math.min(AHEAD, t - v.ticks[hi]) / TICK_HZ; for (let i = 0; i < 3; i++) out[i] += B[7 + i] * k; }
  return true;
}
interface Remote { view: View; snaps: View[]; ticks: Float64Array; head: number }
export interface PartView { id: number; mode: number; owner: number; origin: number; bit: number; x: number; y: number; z: number; /** Where a sentry points. */ yaw: number }

/** Blend a remote body's snapshots at time `t` (ticks) into `w`. Keeps w.id and w.present. */
function viewAt(r: Remote, t: number, w: View): boolean {
  let lo = -1, hi = -1;
  for (let i = 0; i < RING; i++) {
    const k = r.ticks[i];
    if (k < 0) continue;
    if (k <= t && (lo < 0 || k > r.ticks[lo])) lo = i;
    if (k > t && (hi < 0 || k < r.ticks[hi])) hi = i;
  }
  if (lo < 0) lo = hi;
  if (hi < 0) hi = lo;
  if (lo < 0) return false;
  const A = r.snaps[lo], B = r.snaps[hi], id = w.id, present = w.present;
  const span = r.ticks[hi] - r.ticks[lo], u = span > 0 ? (t - r.ticks[lo]) / span : 0;
  copyView(w, u > 0.5 ? B : A);
  w.id = id;
  w.present = present;
  // Far bodies come half as often: carry them on for a moment instead of stalling.
  if (r.ticks[hi] < t && t - r.ticks[lo] <= 5 && A.alive && A.move !== Move.MANTLE) { const k = (t - r.ticks[lo]) / TICK_HZ; w.x += A.vx * k; w.z += A.vz * k; if (!A.grounded) w.y += A.vy * k; }
  // Do not slide across the map on a respawn.
  if (lo !== hi && Math.abs(A.x - B.x) + Math.abs(A.z - B.z) < Math.max(4, span) && A.alive === B.alive) {
    w.x = lerp(A.x, B.x, u); w.y = lerp(A.y, B.y, u); w.z = lerp(A.z, B.z, u);
    w.vx = lerp(A.vx, B.vx, u); w.vy = lerp(A.vy, B.vy, u); w.vz = lerp(A.vz, B.vz, u);
    w.yaw = lerpAngle(A.yaw, B.yaw, u); w.pitch = lerp(A.pitch, B.pitch, u);
    if (A.act === B.act && B.actU > A.actU) w.actU = lerp(A.actU, B.actU, u);
    w.heat = lerp(A.heat, B.heat, u);
    w.peek = lerp(A.peek, B.peek, u); w.lean = lerp(A.lean, B.lean, u); w.height = lerp(A.height, B.height, u);
    w.ads = lerp(A.ads, B.ads, u); w.sprintT = lerp(A.sprintT, B.sprintT, u);
  }
  return true;
}

/** A client's side of the game: predicts its own player, interpolates everyone else. */
export class ClientSession implements PlayerEnv {
  readonly col: Collider;
  readonly level: Level;
  /** Predicted state now, and one tick ago for render interpolation. */
  readonly s: PlayerState = newPlayerState();
  readonly prev: PlayerState = newPlayerState();
  readonly self: View = newView(0);
  readonly remotes = new Map<number, Remote>();
  /** What the road trip shows, once the first snapshot of one is in. */
  road: RoadView | null = null;
  readonly parts: PartView[] = Array.from({ length: PARTS }, (_, id) => ({ id, mode: -1, owner: 0, origin: 0, bit: 0, x: 0, y: 0, z: 0, yaw: 0 }));
  /** Every event worth showing, once each: own predicted ones at once, others when their moment is drawn. */
  onEvent: (e: GameEvent) => void = () => {};
  id = -1;
  ready = false;
  bodies = new Float64Array(64 * 4);
  bodyCount = 0;
  /** Smoothing offset left over from corrections. */
  ex = 0; ey = 0; ez = 0;
  corrections = 0;
  worst = 0;
  /** Share of the server's pictures that never came, over the last few seconds. */
  loss = 0;
  serverTick = 0;
  /** Server time being drawn, in ticks. */
  renderTick = 0;
  private readonly link: Transport;
  private readonly cmds: Cmd[] = Array.from({ length: 128 }, newCmd);
  private readonly seen = Array.from({ length: 128 }, () => new Float64Array(3));
  private seq = 0;
  private acked = 0;
  private replaying = false;
  private nextEvent = 0;
  private firstSnapshot = true;
  /** The request on its way, from which command on, and those waiting behind it. */
  private opId = 0; private opSeq = -1; private op = 0; private opArg = 0;
  private readonly ops: number[] = [];
  private epoch = 0;
  private ackBits = 0;
  private readonly pending: GameEvent[] = [];
  private readonly spare: GameEvent[] = [];
  private readonly scratch = newEvent();
  private readonly in = new Buf();
  private readonly out = new Buf();
  private readonly before = newPlayerState();

  constructor(level: Level, col: Collider, link: Transport) {
    this.level = level;
    this.col = col;
    this.link = link;
  }

  // PlayerEnv: predicted effects play once, never while replaying.
  emit(type: number, s: PlayerState, value: number, x: number, y: number, z: number): void {
    if (this.replaying) return;
    const e = this.scratch;
    e.type = type; e.tick = this.serverTick; e.who = this.id; e.other = 0; e.bits = 0; e.value = value;
    e.x = x; e.y = y; e.z = z; e.yaw = s.yaw; e.pitch = s.pitch;
    this.onEvent(e);
  }
  fire(s: PlayerState, seed: number, yaw: number, pitch: number, spread: number): void {
    if (this.replaying) return;
    const e = this.scratch;
    e.type = Ev.FIRE; e.tick = this.serverTick; e.who = this.id; e.other = s.weapon; e.bits = seed; e.value = spread;
    e.x = s.x; e.y = s.y + s.eye; e.z = s.z; e.yaw = yaw; e.pitch = pitch;
    this.onEvent(e);
  }
  private readonly others = new Targets();
  private readonly look = newView(0);
  private seeAt = 0;
  private seenAt = -1;
  /** Others as drawn at the tick of the command being run: the server rewinds to the same moment. */
  see(): Targets {
    const out = this.others;
    if (this.seenAt === this.seeAt) return out;
    this.seenAt = this.seeAt;
    out.n = 0;
    const v = this.look;
    for (const r of this.remotes.values()) {
      if (!r.view.present || out.n === out.list.length || !viewAt(r, this.seeAt, v) || !v.alive) continue;
      const t = out.list[out.n++];
      this.sitAt(v);
      t.id = r.view.id; t.foe = !allied(v.team, this.team); t.mass = v.mass;
      t.x = v.x; t.y = v.y; t.z = v.z; t.vx = v.vx; t.vy = v.vy; t.vz = v.vz;
      t.yaw = v.yaw; t.pitch = v.pitch; t.move = v.move; t.height = v.height; t.mask = v.mask; t.cover = v.cover; t.peek = v.peek; t.lean = v.lean; t.cnx = v.cnx; t.cnz = v.cnz; t.cside = v.cside;
    }
    return out;
  }
  // ---- trucks

  readonly trucks: TruckView[] = Array.from({ length: TRUCKS }, (_, i) => newTruckView(i));
  /** Power cores lying about, and the job in our hands. */
  readonly cores: { id: number; ultId: number; x: number; y: number; z: number }[] = [];
  job: JobView | null = null;
  /** The Giant as last heard of, or null when there is none about. */
  /** The happening nearby; `i` -1: none. */
  readonly happening: HapState = { i: -1, phase: 0, t: 0, bits: 0 };
  giant: { z: number; x: number; legL: number; legR: number; fall: number } | null = null;
  /** Slice 12: upgrade crates, dropped mines / falling mortar shells, and newly found blueprint bitmask. */
  readonly batteries: BatteryView[] = Array.from({ length: BATTERIES }, (_, id) => ({ id, live: false, x: 0, y: 0, z: 0, yaw: 0, a: -1, b: -1 }));
  readonly looseParts: LoosePartView[] = Array.from({ length: LOOSE_PARTS }, (_, id) => ({ id, live: false, partBit: 0, truckId: 0, x: 0, y: 0, z: 0, yaw: 0, by: -1 }));
  private flaresAt = 0;
  readonly flares: FlareView[] = Array.from({ length: MAX_FLARES }, (_, id) => ({ id, live: false, x: 0, y: 0, z: 0, ttl: 0, seq: 0 }));
  readonly crates: CrateView[] = Array.from({ length: CRATES }, (_, id) => ({ id, live: false, up: 0, x: 0, y: 0, z: 0, by: -1, price: 0 }));
  readonly mines: MineView[] = Array.from({ length: MINES }, () => ({ live: false, x: 0, y: 0, z: 0, falls: 0 }));
  found = 0;
  get garageOpen(): boolean { return this.trucks.some((t) => t.present && t.garageOpen); }
  /** Harpoons by truck, two for each. */
  /** Loose scrap and ammunition (magnet-loot.ts); `t` is -1 for one just pulled, whose way nobody has drawn yet. */
  readonly loot: Loot[] = Array.from({ length: LOOT }, newLoot);
  readonly reels: ReelView[] = Array.from({ length: TRUCKS * SPEARS }, (_, i) => ({ truck: Math.floor(i / SPEARS), phase: 0, what: 0, who: 255, pull: 0, slack: 0, lx: 0, lz: 0, x: 0, y: 0, z: 0 }));
  readonly zombies: ZombieView[] = Array.from({ length: ZOMBIE_SLOTS }, (_, i) => newZombieView(i));
  readonly piles: PileView[] = Array.from({ length: MAX_PILES }, (_, i) => newPileView(i));
  /** The machine this player drives, as predicted: now, a tick ago, and after each of the last commands. */
  own: TruckState | null = null;
  readonly ownPrev: TruckState = newTruck();
  private readonly ownBefore: TruckState = newTruck();
  private readonly ownPast = Array.from({ length: 128 }, () => new Float32Array(TRUCK_SIZE));
  /** Left over from corrections: place and turn. */
  private readonly slip = new Float64Array(7);
  /** Corrections of the truck so far, and the worst in metres. */
  truckFixes = 0; truckWorst = 0;
  /** The truck's state came with this packet, so everything after it is worked out again. */
  private redrive = false;
  /** The wheel was taken with this packet. */
  private tookWheel = false;
  /** Seconds left in which what is hidden fades slowly. */
  private handover = 0;
  private someTrucks = false;
  private readonly wheel = newDrive();
  private readonly rideNow = newRide();
  private readonly movers: Mover[] = this.trucks.map(() => ({ on: false, x: 0, y: 0, z: 0, axes: newAxes(), col: SHELL, reach: REACH }));
  private readonly env: TruckEnv = { col: null as unknown as Collider, wet: 1, crash() { /* the server tells what broke */ } };
  private readonly rough = new Float64Array(POSE);
  /** The truck this player sits in, and whether they hold its wheel. */
  get truck(): TruckView | null { return this.s.seat ? this.trucks[truckOf(this.s.seat)] : null; }
  get driving(): boolean { return this.s.move === Move.SEAT && placeOf(this.s.seat) === Seat.DRIVER; }

  /** Stand every truck where it was drawn at that tick. */
  private park(t: number): void {
    this.col.movers = this.movers;
    for (const v of this.trucks) {
      const m = this.movers[v.id];
      m.on = v.present && truckAt(v, t, this.rough);
      if (!m.on) continue;
      m.x = this.rough[0]; m.y = this.rough[1]; m.z = this.rough[2]; axesOf(this.rough, m.axes);
    }
  }
  /** PlayerEnv: the seat of the acting player. */
  ride(s: PlayerState): Ride | null {
    const v = s.seat ? this.trucks[truckOf(s.seat)] : null, place = placeOf(s.seat), r = this.rideNow;
    if (!v) return null;
    if (place === Seat.DRIVER && this.own) { rideOf(this.own, axesOf(this.own, axes), place, r); speedAt(this.own, T.VX, r); return r; }
    if (!truckAt(v, this.seeAt, this.rough)) return null;
    rideOf(this.rough, axesOf(this.rough, axes), place, r, s.yaw); if (place === DOCK_SEAT && v.dockMount === Mount.TAIL) layRide(this.rough, axes, r); speedAt(this.rough, P.VX, r); r.heavy = place === Seat.GUNNER && hasThumper(v.kit);
    return r;
  }
  private readonly ringNow = newRing();
  private readonly ringWas = new Float64Array(POSE);
  /** PlayerEnv: a tow ring, where the acting player sees it. */
  tow(truck: number): Ring | null {
    const v = this.trucks[truck];
    if (!v || !v.present || v.dead || v.tailed || v.kind >= 4 || !truckAt(v, this.seeAt - RING_APART, this.ringWas) || !truckAt(v, this.seeAt, this.rough)) return null;
    return ringOf(this.rough, this.ringWas, this.ringNow);
  }
  /** Somebody in a seat is wherever that seat was at the moment looked at. */
  private sitAt(v: View): void {
    const t = v.move === Move.SEAT && v.seat ? this.trucks[truckOf(v.seat)] : null;
    if (!t || !truckAt(t, this.seeAt, this.rough)) return;
    const k = placeOf(v.seat);
    if (!SPOTS[k]) return;
    const r = rideOf(this.rough, axesOf(this.rough, axes), k, sitting, v.yaw);
    if (k === DOCK_SEAT && t.dockMount === Mount.TAIL) layRide(this.rough, axes, r);
    v.x = r.x; v.y = r.y - SPOTS[k].eye; v.z = r.z;
  }
  private run(c: Cmd): void {
    this.seeAt = c.viewTick;
    this.seenAt = -1;
    const { s, col } = this;
    if (this.someTrucks) this.park(c.viewTick);
    if (s.seat) col.skip = truckOf(s.seat);
    if (this.own && s.alive && placeOf(s.seat) === Seat.DRIVER) {
      const past = this.ownPast[c.seq % 128];
      if (!this.replaying || this.redrive) {
        const off = isDown(s) || !(s.mask & LimbBit.HEAD);
        driveOf(c, this.own, this.wheel);
        if (off) this.wheel.gas = this.wheel.brake = this.wheel.steer = 0;
        this.env.col = col;
        stepTruck(this.own, this.wheel, this.env);
        past.set(this.own);
      } else this.own.set(past);
    }
    // With the harpoon in hand the gun on the bed stays quiet, here as on the server.
    const at = s.seat ? this.trucks[truckOf(s.seat)] : undefined, was = c.buttons;
    if (at?.kit && spearInHand(at.kit, placeOf(s.seat), c.slot)) c.buttons &= ~Btn.FIRE;
    // The man-sling lets go at the moment one sees it do so: here as on the server.
    const on = s.seat && s.alive ? this.trucks[truckOf(s.seat)] : null;
    if (on && on.dockMount === Mount.TAIL && flung(s.seat, on.fling, c.viewTick)) { const r = this.ride(s); if (r) throwOff(s, r, tierAt(on.kit, Mount.TAIL)); }
    stepPlayer(s, c, this);
    c.buttons = was;
    col.skip = -1;
  }
  /** Our own team, sent by the server. */
  team = 0;
  /** The same guns the server has for us, and its rules. */
  guns: readonly WeaponDef[] = STOCK_LOADOUT.guns;
  private readonly loadouts = new Map<number, Loadout>();
  /** What a body carries, as last told by the server. */
  loadoutOf(id: number): Loadout { return this.loadouts.get(id) ?? STOCK_LOADOUT; }
  private want: Loadout | null = null;
  private ask = 0;
  private wished: Loadout | null = null;
  /** Other guns were asked for, but may only be picked up at a locker or a spawn. */
  get waiting(): boolean { return !!this.wished && !this.want && !this.s.seat && this.wished.key !== this.loadoutOf(this.id).key; }
  /** Ask the server for these guns. */
  request(l: Loadout): void { this.want = this.wished = l; this.ask = (this.ask % 255) + 1; }
  readonly rules: Rules = { shoot: false, hurt: true, jams: true, heat: true };
  private leaks = 1;
  set leakScale(v: number) { this.leaks = v; }
  get leakScale(): number { return leakWith(this.leaks, this.s, this.trucks.some((t) => t.present && t.socketOwner === this.id)); }
  kick(): void { /* the server deals the damage */ }
  sling(): void { /* and throws friends about */ }
  spear(): void { /* and tears the limbs */ }
  tap(): void { /* the server picks the part */ }

  /** Take packets without letting time pass: behind a menu. */
  poll(): void { for (let d = this.link.receive(0); d; d = this.link.receive(0)) this.read(d); }

  /** One 60 Hz tick: take packets, predict `input`, send it. `input` is copied. */
  tick(now: number, input: Cmd): void {
    for (let d = this.link.receive(now); d; d = this.link.receive(now)) this.read(d);
    if (!this.ready) { this.sendCmds(0); return; }
    this.serverTick++;
    this.renderTick += 1 + clamp((this.serverTick - NET.interpTicks - this.renderTick) * 0.05, -0.2, 0.2);
    const c = this.cmds[++this.seq % 128];
    c.mx = input.mx; c.mz = input.mz; c.yaw = input.yaw; c.pitch = input.pitch; c.buttons = input.buttons; c.slot = input.slot;
    if (input.op) this.ops.push(input.op, input.opArg);
    c.op = c.opArg = 0; c.drive = input.drive;
    c.seq = this.seq;
    c.viewTick = Math.round(this.renderTick);
    if (this.opSeq < 0 && this.ops.length) {
      this.op = c.op = this.ops.shift()!; this.opArg = c.opArg = this.ops.shift()!;
      this.opId = (this.opId % 255) + 1; this.opSeq = c.seq;
    }
    quantiseCmd(c);
    copyState(this.prev, this.s);
    if (this.own) this.ownPrev.set(this.own);
    this.run(c);
    this.remember(this.seq);
    const k = Math.exp(-10 * DT), soft = this.handover > 0 ? Math.exp(-3.5 * DT) : k;
    if (this.handover > 0) this.handover -= DT;
    for (let i = 0; i < 7; i++) this.slip[i] *= soft;
    this.ex *= k; this.ey *= k; this.ez *= k;
    this.sendCmds(Math.min(24, this.seq - this.acked));
    this.play();
  }

  private remember(seq: number): void {
    const p = this.seen[seq % 128];
    p[0] = this.s.x; p[1] = this.s.y; p[2] = this.s.z;
  }

  private sendCmds(n: number): void {
    const b = this.out;
    b.at = 0;
    b.u32(this.nextEvent);
    b.u32(this.serverTickAck);
    b.u32(this.ackBits);
    b.u8(n);
    b.u32(this.seq - n + 1);
    for (let i = this.seq - n + 1; i <= this.seq; i++) {
      const c = this.cmds[i % 128];
      b.u8(Math.round(c.mx * 127) + 127);
      b.u8(Math.round(c.mz * 127) + 127);
      b.u16(Math.round(c.yaw * (65536 / (2 * Math.PI))));
      b.i16(c.pitch * 20000);
      const asks = this.opSeq >= 0 && i >= this.opSeq;
      b.u16(c.buttons | (c.slot << 12) | (asks ? OP_BIT : 0) | (c.drive ? DRIVE_BIT : 0));
      if (asks) { b.u8(this.opId); b.u8(this.op); b.u8(this.opArg); }
      if (c.drive) b.u8(c.drive);
      b.u8(clamp(this.serverTickAck + AHEAD - c.viewTick, 0, 255));
    }
    b.u8(this.want ? this.ask : 0);
    if (this.want) writeLoadout(b, this.want);
    this.link.send(b.bytes.subarray(0, b.at));
  }
  private serverTickAck = 0;

  private read(data: Uint8Array): void {
    const b = this.in.load(data);
    const tick = b.ru32();
    const seq = b.ru32();
    if (tick <= this.serverTickAck && !this.firstSnapshot) return;
    const newer = (tick - this.serverTickAck) / NET.snapshotEvery;
    this.ackBits = this.firstSnapshot || newer > 32 ? 0 : (((newer < 32 ? this.ackBits << newer : 0) | (1 << (newer - 1))) >>> 0);
    if (!this.firstSnapshot) for (let i = Math.min(newer, 60); i > 0; i--) this.loss += ((i > 1 ? 1 : 0) - this.loss) * 0.01;
    this.serverTickAck = tick;
    this.id = b.ru8();
    this.self.id = this.id;
    this.team = this.self.team = b.ru8();
    const epoch = b.ru8(), moved = this.epoch !== 0 && epoch !== this.epoch;
    this.epoch = epoch;
    const ox = b.ri16(), oz = b.ri16();
    if (ox !== this.originX || oz !== this.originZ) this.shift(ox, oz);
    b.ranchor();
    if (b.ru8() === this.opId) this.opSeq = -1;
    const r = b.ru8();
    this.rules.shoot = !!(r & 1); this.rules.hurt = !!(r & 2); this.rules.jams = !!(r & 4); this.rules.heat = !!(r & 8);
    if (b.ru8() === this.ask) this.want = null;
    copyState(this.before, this.s);
    const s = this.s;
    readSelf(b, s);
    // Events first: they decide nothing about the state, only what is shown.
    const from = b.ru32();
    const count = b.ru8();
    if (this.firstSnapshot || (r & SKIPPED && from > this.nextEvent)) this.nextEvent = from + (this.firstSnapshot ? count : 0);
    // Events missing before this batch: leave it, the server repeats everything unconfirmed.
    const gap = from > this.nextEvent;
    for (let i = 0; i < count; i++) {
      const e = this.spare.pop() ?? newEvent();
      readEvent(b, e, tick);
      const mine = e.who === this.id && PREDICTED[e.type] === 1;
      if (gap || from + i < this.nextEvent || mine) this.spare.push(e);
      else this.pending.push(e);
    }
    if (!gap) this.nextEvent = Math.max(this.nextEvent, from + count);
    for (let n = b.ru8(); n > 0; n--) {
      const id = b.ru8();
      b.ru8();
      const l = readLoadout(b);
      if (l) this.loadouts.set(id, l);
    }
    this.guns = this.loadoutOf(this.id).guns;
    const est = tick;
    if (this.firstSnapshot || Math.abs(this.serverTick - est) > 30) { this.serverTick = est; this.renderTick = est - NET.interpTicks; }
    else if (est > this.serverTick) this.serverTick = est;
    else this.serverTick += (est - this.serverTick) * 0.02;

    if (r & ROAD_BIT) readRoad(b, this.road ??= newRoadView());
    this.redrive = false;
    if (r & FLEET_BIT) this.readFleet(b, tick, (r & OWN_BIT) !== 0); else if (this.someTrucks) for (const v of this.trucks) v.present = false;
    this.someTrucks = (r & FLEET_BIT) !== 0;
    if (!this.driving) this.own = null;
    const lo = b.ru32(), hi = b.ru32();
    for (const [id, r] of this.remotes) if (!(((id < 32 ? lo : hi) >>> (id & 31)) & 1)) { r.view.present = false; r.ticks.fill(-1); }
    this.bodyCount = 0;
    for (let n = b.ru8(); n > 0; n--) {
      const id = b.ru8();
      let r = this.remotes.get(id);
      if (!r) {
        r = { view: newView(id), snaps: Array.from({ length: RING }, () => newView(id)), ticks: new Float64Array(RING).fill(-1), head: -1 };
        this.remotes.set(id, r);
      }
      r.head = (r.head + 1) % RING;
      r.ticks[r.head] = tick;
      const v = r.snaps[r.head];
      readRemote(b, v);
      r.view.present = true;
      if (v.alive && onFoot(v.move) && this.bodyCount < 64) {
        const o = this.bodyCount++ * 4;
        this.bodies[o] = v.x; this.bodies[o + 1] = v.y; this.bodies[o + 2] = v.z; this.bodies[o + 3] = v.height;
      }
    }
    for (let n = b.ru8(); n > 0; n--) {
      const q = this.parts[b.ru8()];
      q.mode = b.ru8() - 1;
      if (q.mode < 0) continue;
      q.owner = b.ru8(); q.origin = b.ru8(); q.bit = b.ru16();
      b.rspot(q);
      if (q.mode === PartMode.SENTRY) q.yaw = b.ri16() / ANG;
    }
    this.readMore(b);
    if (b.at < data.byteLength) this.readHorde(b);
    else for (const z of this.zombies) z.present = false;
    // Reconcile: replay everything the server has not seen yet on top of its state.
    this.acked = Math.max(this.acked, seq);
    if (this.firstSnapshot || this.seq - seq > 120) {
      this.firstSnapshot = false;
      this.ready = true;
      copyState(this.prev, s);
      return;
    }
    const was = this.seen[seq % 128];
    const off = Math.abs(was[0] - s.x) + Math.abs(was[1] - s.y) + Math.abs(was[2] - s.z);
    this.replaying = true;
    for (let i = seq + 1; i <= this.seq; i++) {
      this.run(this.cmds[i % 128]);
      this.remember(i);
    }
    this.replaying = false;
    if (this.redrive && this.own) this.settle();
    if (moved) { copyState(this.prev, s); this.ex = this.ey = this.ez = 0; } else if (s.move === Move.CARRIED || s.move === Move.SEAT) this.ex = this.ey = this.ez = 0; else if (off > 1e-5 && seq > 0) {
      this.corrections++;
      this.worst = Math.max(this.worst, off);
      const dx = this.before.x - s.x, dy = this.before.y - s.y, dz = this.before.z - s.z;
      if (Math.hypot(dx, dy, dz) < 3) {
        // Hide the jump and let it fade, instead of popping.
        this.ex += dx; this.ey += dy; this.ez += dz;
        this.prev.x -= dx; this.prev.y -= dy; this.prev.z -= dz;
      } else { copyState(this.prev, s); this.ex = this.ey = this.ez = 0; }
    }
  }

  private readMore(b: Buf): void {
    const f = b.ru8();
    if (f & 1) {
      this.cores.length = b.ru8();
      for (let i = 0; i < this.cores.length; i++) { const k = this.cores[i] = { id: b.ru8(), ultId: b.ru8(), x: 0, y: 0, z: 0 }; b.rspot(k); }
    }
    const job = f & 2 ? this.readJob(b) : null;
    this.job = job;
    this.giant = f & 4 ? { z: b.ru32() / 10, x: b.ri16() / 10, legL: b.ru8() / 255, legR: b.ru8() / 255, fall: b.ru8() / 25 } : null;
    if (f & 8) this.readWorkshop(b);
    if (f & 16) {
      const on = b.ru8();
      for (const q of this.batteries) {
        q.live = (on & (1 << q.id)) !== 0;
        if (!q.live) { q.a = q.b = -1; continue; }
        b.rspot(q); q.yaw = (b.ri8() / 127) * Math.PI;
        const a = b.ru8(), c = b.ru8(); q.a = a === 255 ? -1 : a; q.b = c === 255 ? -1 : c;
      }
    }
    if (f & 32) {
      const on = b.ru8();
      for (let i = 0; i < LOOSE_PARTS; i++) {
        const q = this.looseParts[i];
        q.live = (on & (1 << i)) !== 0;
        if (!q.live) { q.by = -1; continue; }
        q.partBit = b.ru8(); q.truckId = b.ru8();
        b.rspot(q); q.yaw = (b.ri8() / 127) * Math.PI;
        const by = b.ru8(); q.by = by === 255 ? -1 : by;
      }
    }
    if (f & 64) {
      this.flaresAt = this.serverTickAck;
      const on = b.ru8();
      for (let i = 0; i < MAX_FLARES; i++) {
        const fl = this.flares[i];
        fl.live = (on & (1 << i)) !== 0;
        if (!fl.live) { fl.ttl = 0; continue; }
        b.rspot(fl);
        fl.ttl = b.ru8() / 5;
        fl.seq = b.ru16();
      }
    } else if (this.serverTickAck - this.flaresAt > 30) for (const q of this.flares) q.live = false; // Cleared away, not burnt out: after a checkpoint.
    if (f & 128) { const h = this.happening; h.i = b.ru8(); h.phase = b.ru8(); h.t = b.ru8(); h.bits = b.ru8(); } else this.happening.i = -1;
  }
  private readWorkshop(b: Buf): void {
    this.found = b.ru32();
    const cMask = b.ru16();
    for (let i = 0; i < CRATES; i++) {
      const c = this.crates[i];
      if (!(cMask & (1 << i))) { c.live = false; c.by = -1; continue; }
      c.live = true;
      c.up = b.ru8();
      b.rspot(c);
      const by = b.ru8();
      c.by = by === 255 ? -1 : by;
      c.price = b.ru8();
    }
    const mMask = b.ru8();
    for (let i = 0; i < MINES; i++) {
      const m = this.mines[i];
      if (!(mMask & (1 << i))) { m.live = false; continue; }
      m.live = true;
      b.rspot(m);
      m.falls = b.ru8() / 50;
    }
    for (let i = 0; i < this.reels.length; i++) this.reels[i].phase = Spear.READY;
    for (let n = b.ru8(); n > 0; n--) {
      const h = b.ru8(), r = this.reels[(h & 7) * SPEARS + ((h >> 3) & 1)];
      r.phase = (h >> 4) & 3; r.what = h >> 6;
      if (r.phase === Spear.FLYING) b.rspot(r);
      else if (r.phase === Spear.HELD) {
        r.who = b.ru8(); r.pull = b.ru8() / 255; r.slack = b.ru8() / 10;
        if (r.what === Catch.TRUCK) { r.lx = b.ri8() / 100; r.lz = b.ri8() / 30; } else if (r.what === Catch.GIANT) b.rspot(r);
      }
    }
    const lMask = b.ru16();
    for (let i = 0; i < LOOT; i++) if (!(lMask & (1 << i))) this.loot[i].live = false;
    for (let n = b.ru8(); n > 0; n--) {
      const h = b.ru8(), q = this.loot[h & 15];
      q.kind = (h >> 4) & 7; q.live = true;
      if (!(h & 128)) { b.rspot(q); q.by = -1; q.t = 0; continue; }
      // On its way: this machine flies it by itself from where it saw it lie.
      const by = b.ru8();
      if (q.by !== by) { q.by = by; q.t = -1; }
    }
  }
  private readJob(b: Buf): JobView {
    const what = b.ru8();
    return { part: what & 15, repair: what > 15, truck: b.ru8(), qIndex: b.ru32() | 0, choiceSeed: b.ru32(), issued: b.ru32(), step: b.ru8(), streak: b.ru8(), lockout: b.ru8() / 100, left: b.ru8() / 255 };
  }
  private readHorde(b: Buf): void {
    const ax = b.ax, ay = b.ay, az = b.az;
    for (let byte = 0; byte < 10; byte++) {
      const mask = b.ru8();
      for (let bit = 0; bit < 8; bit++) {
        const z = this.zombies[byte * 8 + bit];
        if ((mask & (1 << bit)) === 0) z.present = false;
      }
    }
    for (let n = b.ru8(); n > 0; n--) {
      const h0 = b.ru8(), slot = h0 & 127, high = (h0 & 128) !== 0;
      const packed = b.ru32();
      const dx = (packed & 8191) - 4096, dz = ((packed >>> 13) & 8191) - 4096, y6 = (packed >>> 26) & 63;
      const s0 = b.ru8(), state = s0 & 15, rawKind = (s0 >>> 4) & 7, maskOff = (s0 & 128) !== 0;
      const kind = rawKind === 7 ? b.ru8() : rawKind;
      const ty = high ? ay + b.ri8() / 10 : ay;
      const mask = maskOff ? b.ru8() & 63 : 0x3f;
      const z = this.zombies[slot];
      if (!z) continue;
      const tx = ax + dx / 25, tz = az + dz / 25, tyaw = (y6 / 63) * Math.PI * 2 - Math.PI;
      if (!z.present) { z.x = tx; z.y = ty; z.z = tz; z.yaw = tyaw; z.present = true; }
      z.tx = tx; z.ty = ty; z.tz = tz; z.tyaw = tyaw;
      z.state = state; z.kind = kind; z.mask = mask; z.high = high;
    }
    for (let n = b.ru8(); n > 0; n--) {
      const h0 = b.ru8(), id = h0 & 127, live = (h0 & 128) !== 0;
      const p = this.piles[id];
      if (!live) { if (p) { p.live = false; p.height = 0; p.feed = 0; } continue; }
      const spot = { x: 0, y: 0, z: 0 };
      b.rspot(spot);
      const height = b.ru8() / 40, feed = b.ru8(), nx = b.ri8() / 127, nz = b.ri8() / 127;
      if (p) { p.live = true; p.x = spot.x; p.y = spot.y; p.z = spot.z; p.height = height; p.feed = feed; p.nx = nx; p.nz = nz; }
    }
  }

  /** The chunk the origin is at. A server that has moved its world says so in every packet; this side follows at once. */
  originX = 0; originZ = 0;
  onShift: (dx: number, dz: number) => void = () => {};
  private shift(ox: number, oz: number): void {
    const dx = (this.originX - ox) * CHUNK, dz = (this.originZ - oz) * CHUNK;
    this.originX = ox; this.originZ = oz;
    if (this.firstSnapshot) { this.onShift(dx, dz); return; }
    for (const z of this.zombies) if (z.present) { z.x += dx; z.z += dz; z.tx += dx; z.tz += dz; }
    for (const p of this.piles) if (p.live) { p.x += dx; p.z += dz; }
    for (const k of this.cores) shiftSpot(k, dx, dz);
    for (const c of this.crates) if (c.live) shiftSpot(c, dx, dz);
    for (const c of this.batteries) if (c.live) shiftSpot(c, dx, dz);
    for (const q of this.looseParts) if (q.live) shiftSpot(q, dx, dz);
    for (const fl of this.flares) if (fl.live) shiftSpot(fl, dx, dz);
    for (const m of this.mines) if (m.live) shiftSpot(m, dx, dz);
    for (const r of this.reels) shiftSpot(r, dx, dz);
    for (const q of this.loot) shiftSpot(q, dx, dz);
    shiftState(this.s, dx, dz); shiftState(this.prev, dx, dz);
    for (const p of this.seen) { p[0] += dx; p[2] += dz; }
    for (const r of this.remotes.values()) for (const v of [r.view, ...r.snaps]) { shiftSpot(v, dx, dz); v.rx += dx; v.rz += dz; }
    for (const q of this.parts) if (q.mode >= 0) shiftSpot(q, dx, dz);
    for (const e of this.pending) shiftSpot(e, dx, dz);
    for (const v of this.trucks) { v.now[0] += dx; v.now[2] += dz; for (const q of v.snaps) { q[0] += dx; q[2] += dz; } }
    for (const q of [this.ownPrev, ...(this.own ? [this.own] : []), ...this.ownPast]) { q[T.X] += dx; q[T.Z] += dz; }
    this.seenAt = -1;
    this.onShift(dx, dz);
  }

  private readFleet(b: Buf, tick: number, mine: boolean): void {
    this.env.wet = b.ru8() / 200;
    let here = 0;
    for (let n = b.ru8(); n > 0; n--) {
      const k = b.ru8(), f = b.ru8(), v = this.trucks[k & 7];
      here |= 1 << v.id;
      if (!v.present) { v.ticks.fill(-1); v.present = true; }
      v.kind = (k >> 3) & 15; v.gear = f & 7; v.dead = !!(f & 8); v.fire = !!(f & 16); v.stall = !!(f & 32); v.braking = !!(f & 64); v.cranking = !!(f & 128);
      v.head = (v.head + 1) % RING; v.ticks[v.head] = tick;
      const q = v.snaps[v.head];
      b.rspot(place); q[0] = place.x; q[1] = place.y; q[2] = place.z;
      for (let i = 0; i < 4; i++) q[P.QX + i] = b.ri16() / 32767;
      for (let i = 0; i < 3; i++) q[P.VX + i] = b.ri16() / VEL;
      q[P.STEER] = (b.ri8() / 127) * TRUCK.lock; q[P.REV] = b.ru8() * 25; q[P.GAS] = b.ru8() / 255;
      for (let i = 0; i < 4; i++) q[P.SPRING + i] = (b.ru8() / 255) * TRUCK.travel;
      for (let i = 0; i < 4; i++) q[P.SLIP + i] = b.ri8() / 8;
      if (!(k & 128)) continue;
      v.temp = b.ru8(); v.hull = b.ru8() / 255; v.belt = b.ru8();
      const dents = b.ru8();
      if (dents < v.dents.length) { v.dents.length = dents; v.marks++; }
      v.oil = b.ru8() / 255; v.fuel = b.ru8() / 255; v.wear = b.ru8() / 255; v.engine = b.ru8() / 255; v.radiator = b.ru8() / 255; v.sump = b.ru8() / 255; v.tank = b.ru8() / 255; v.charge = b.ru8() / 255;
      for (let i = 0; i < 4; i++) { v.flat[i] = b.ru8() / 255; v.bent[i] = b.ri8() / 800; v.sprung[i] = b.ru8() / 255; }
      const glass = b.ru16();
      for (let i = 0; i < 6; i++) v.glass[i] = (glass >> (i * 2)) & 3;
      for (let i = 0; i < MOUNTS; i++) v.kit[i] = b.ru8();
      for (let i = 0; i < LOOKS; i++) v.looks[i] = b.ru8();
      for (let i = 0; i < HABITS; i++) v.habits[i] = b.ru8();
      const fk = b.ru8(); v.fault = fk & 15; v.warn = (fk & 16) !== 0;
      const rf = b.ru8();
      v.radio = rf & 3;
      v.garageOpen = !!(rf & 4);
      if (rf & 8) { v.docked = b.ru8(); v.dockMount = b.ru8(); } else { v.docked = -1; v.dockMount = -1; }
      v.lost = b.ru8();
      const s17 = b.ru8();
      v.bonnet = s17 & 3; v.plough = (s17 >> 2) & 3; v.search = (s17 & 16) !== 0; v.tailed = (s17 & 32) !== 0;
      v.lampL = b.ru8() / 255; v.lampR = b.ru8() / 255;
      v.shockCd = b.ru8() / 25; v.flares = b.ru8(); v.noise = b.ru8();
      if (v.search) { v.syaw = (b.ri8() / 127) * Math.PI; v.spitch = b.ri8() / 80; }
      const s18 = b.ru8();
      v.shells = s18 & 7; v.breech = (s18 >> 3) & 3; v.kick = (s18 & 32) !== 0; v.socketOwner = s18 & 64 ? b.ru8() : -1; v.fling = s18 & 128 ? b.ru32() : 0;
    }
    for (const v of this.trucks) if (!((here >> v.id) & 1)) { v.present = false; v.dents.length = 0; }
    for (let n = b.ru8(); n > 0; n--) { const k = b.ru8(), v = this.trucks[k >> 5]; v.dents[k & 31] = readDent(b); v.marks++; }
    if (!mine) return;
    if (this.own) this.ownBefore.set(this.own);
    const fresh = !this.own;
    readOwn(b, (this.own ??= newTruck()));
    if (fresh) {
      // Taking the wheel of a rolling truck: it was drawn where it was a moment ago, and goes on from there instead of jumping ahead.
      const o = this.own, n = this.trucks[truckOf(this.s.seat)]?.now;
      this.ownBefore.set(o); this.slip.fill(0); this.tookWheel = true; this.handover = 1;
      if (n && Math.hypot(n[0] - o[0], n[1] - o[1], n[2] - o[2]) < HANDOVER) for (let i = 0; i < 7; i++) this.ownBefore[i] = n[i];
      this.ownPrev.set(this.ownBefore);
    }
    this.redrive = true;
  }
  /** What the new answer differs by is hidden and fades. */
  private settle(): void {
    const s = this.own!, was = this.ownBefore, d = Math.hypot(was[0] - s[0], was[1] - s[1], was[2] - s[2]), took = this.tookWheel;
    this.tookWheel = false;
    if (d > 1e-4 && !took) { this.truckFixes++; this.truckWorst = Math.max(this.truckWorst, d); }
    if (d > (took ? HANDOVER * 1.5 : 6)) { this.slip.fill(0); this.ownPrev.set(s); return; }
    const same = was[3] * s[3] + was[4] * s[4] + was[5] * s[5] + was[6] * s[6] < 0 ? -1 : 1;
    for (let i = 0; i < 7; i++) { const e = was[i] * (i > 2 ? same : 1) - s[i]; this.slip[i] += e; this.ownPrev[i] -= e; }
  }
  /** Every truck as drawn now; the one driven here from its own prediction. */
  private drawTrucks(t: number, alpha: number): void {
    const o = this.own, mine = o ? truckOf(this.s.seat) : -1;
    for (const v of this.trucks) {
      if (!v.present) continue;
      v.own = v.id === mine;
      const n = v.now;
      if (v.own && o) {
        const a = this.ownPrev, same = a[3] * o[3] + a[4] * o[4] + a[5] * o[5] + a[6] * o[6] < 0 ? -1 : 1;
        for (let i = 0; i < 7; i++) n[i] = a[i] * (i > 2 ? same : 1) * (1 - alpha) + o[i] * alpha + this.slip[i];
        const k = 1 / Math.sqrt(n[3] * n[3] + n[4] * n[4] + n[5] * n[5] + n[6] * n[6]);
        for (let i = 3; i < 7; i++) n[i] *= k;
        for (let i = 0; i < 3; i++) n[P.VX + i] = o[T.VX + i];
        n[P.STEER] = lerp(a[T.STEER], o[T.STEER], alpha); n[P.REV] = lerp(rpmOf(a), rpmOf(o), alpha); n[P.GAS] = o[T.GAS];
        axesOf(n, v.axes);
        const ahead = o[T.VX] * v.axes[6] + o[T.VY] * v.axes[7] + o[T.VZ] * v.axes[8];
        for (let i = 0; i < 4; i++) { const w = W0 + i * WN; n[P.SPRING + i] = lerp(a[w], o[w], alpha); n[P.SLIP + i] = o[w + TW.SPIN] * TRUCK.radius - ahead; v.flat[i] = o[w + TW.FLAT]; }
        v.gear = o[T.GEAR]; v.stall = o[T.STALL] > 0; v.cranking = o[T.CRANK] > 0; v.temp = o[T.TEMP]; v.oil = o[T.OIL]; v.fuel = o[T.FUEL]; v.charge = o[T.CHARGE]; v.fault = o[T.FAULT]; v.warn = o[T.WARN] > 0; v.drift = o[T.DRIFT]; v.wear = o[T.WEAR];
        v.lost = o[T.LOST]; v.bonnet = o[T.BONNET]; v.lampL = o[T.LAMP_L]; v.lampR = o[T.LAMP_R]; v.plough = o[T.PLOUGH]; v.search = o[T.SEARCH] > 0; v.syaw = o[T.SYAW]; v.spitch = o[T.SPITCH]; v.shockCd = o[T.SHOCK_CD]; v.flares = o[T.FLARES]; v.noise = o[T.NOISE]; v.shells = o[T.SHELLS]; v.breech = o[T.BREECH]; v.kick = o[T.KICK] > 0; v.tailed = o[T.TAIL] > 0;
      } else if (truckAt(v, t, n)) axesOf(n, v.axes);
    }
  }

  /** Release remote events when the world being drawn reaches them; hits by or on us show at once. */
  private play(): void {
    for (let i = 0; i < this.pending.length; i++) {
      const e = this.pending[i];
      const own = e.who === this.id || (e.type === Ev.HIT && e.other === this.id);
      if (!own && e.tick > this.renderTick) continue;
      this.pending.splice(i--, 1);
      this.onEvent(e);
      this.spare.push(e);
    }
  }

  /** Put a drawn body where its seat or its carrier is drawn. */
  carry(v: View): void {
    if (v.move === Move.SEAT && v.seat) {
      const t = this.trucks[truckOf(v.seat)], k = placeOf(v.seat);
      if (!t?.present || !SPOTS[k]) return;
      const r = rideOf(t.now, t.axes, k, sitting, v.yaw);
      if (k === DOCK_SEAT && t.dockMount === Mount.TAIL) layRide(t.now, t.axes, r);
      v.x = r.x; v.y = r.y - SPOTS[k].eye; v.z = r.z; v.vx = t.now[P.VX]; v.vy = t.now[P.VX + 1]; v.vz = t.now[P.VX + 2];
      return;
    }
    if (!v.on || v.move !== Move.CARRIED) return;
    if (v.on === POD) { if (v === this.self) this.fly(v); return; }
    const id = (v.on & 63) - 1, c = id === this.id ? this.self : this.remotes.get(id)?.view;
    if (!c || c === v || !c.present) return;
    socket(c, v.on >> 6, v.mask === LimbBit.HEAD, this.seat);
    v.x = this.seat.x; v.y = this.seat.y; v.z = this.seat.z; v.vx = c.vx; v.vy = c.vy; v.vz = c.vz;
    if (v !== this.self) v.yaw = c.yaw;
  }
  private readonly seat = newSocket();
  /** One's own pod flies to the truck as it is drawn here, on the clock both ends count (see pods.ts). */
  private fly(v: View): void {
    const s = this.s, t = s.mvx ? this.trucks[truckOf(s.mvx)] : null, u = clamp(lerp(this.prev.mt, s.mt, this.alphaNow) / s.mdur, 0, 1);
    this.seat.x = s.m1x; this.seat.y = s.m1y; this.seat.z = s.m1z;
    if (t?.present) { const q = SPOTS[placeOf(s.mvx)]; onTruck(t.now, t.axes, q.x, q.y - q.eye, q.z, this.seat); }
    arc(s, this.seat.x, this.seat.y, this.seat.z, u, v);
  }
  private alphaNow = 0;

  /** Fill `self` and every remote `view` for drawing, `alpha` (0..1) of the way into the current tick. */
  interpolate(alpha: number): void {
    this.alphaNow = alpha;
    const a = this.prev, s = this.s, v = this.self;
    v.x = lerp(a.x, s.x, alpha) + this.ex; v.y = lerp(a.y, s.y, alpha) + this.ey; v.z = lerp(a.z, s.z, alpha) + this.ez;
    v.vx = s.vx; v.vy = s.vy; v.vz = s.vz;
    v.yaw = s.yaw; v.pitch = s.pitch;
    v.move = s.move; v.alive = s.alive; v.grounded = s.grounded; v.crouched = s.crouched;
    v.weapon = s.weapon; v.mask = s.mask;
    v.ads = lerp(a.ads, s.ads, alpha); v.sprintT = lerp(a.sprintT, s.sprintT, alpha);
    v.act = s.reloadT > 0 ? s.act : 0; v.actU = s.reloadT > 0 ? 1 - s.reloadT / s.actT : 0; v.actT = s.actT || 1;
    v.heat = heatOf(s); v.jam = (s.jam >> s.weapon) & 1;
    v.switchT = s.switchT; v.height = s.height;
    v.wsgn = s.wsgn; v.wallYaw = Math.atan2(s.wnx, s.wnz); v.recalling = s.recalling;
    v.cover = s.cover; v.peek = lerp(a.peek, s.peek, alpha); v.lean = lerp(a.lean, s.lean, alpha); v.cnx = s.cnx; v.cnz = s.cnz; v.cside = s.cside; v.parts = s.parts; v.junk = s.junk; v.gear = s.gear; v.foreign = s.foreign; v.from0 = s.from0; v.from1 = s.from1; v.weak = s.power < LOW_POWER || s.fluid < BODY.low ? 1 : 0;
    v.rope = s.rope; v.rx = s.rx; v.ry = s.ry; v.rz = s.rz;
    const t = this.renderTick - 1 + alpha;
    for (const r of this.remotes.values()) {
      viewAt(r, t, r.view);
    }
    v.on = s.move === Move.CARRIED ? s.on : 0; v.seat = s.move === Move.SEAT ? s.seat : 0;
    if (this.someTrucks) this.drawTrucks(t, alpha);
    // Whoever is carried is drawn on the body that carries them, wherever that is drawn.
    this.carry(v);
    for (const r of this.remotes.values()) this.carry(r.view);
  }
}
const sitting = newRide();
/** Speed at a place on something that moves; how it turns is left out. */
function speedAt(s: ArrayLike<number>, at: number, r: Ride): void { r.vx = s[at]; r.vy = s[at + 1]; r.vz = s[at + 2]; }
const newEvent = (): GameEvent => ({ type: 0, tick: 0, who: 0, other: 0, bits: 0, value: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0 });
export const TICK_SECONDS = 1 / TICK_HZ;
