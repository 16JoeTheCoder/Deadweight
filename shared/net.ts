// Multiplayer plumbing, independent of any real network: wire format, server host, client session
// (prediction, reconciliation, interpolation) and an in-process link with fake latency and loss.
import { newRoadView, type RoadView } from './road-types.ts';
import { allied, Ev, FULL_BODY_MASK, LimbBit, Move, PREDICTED, PartMode, Rope, originOf, setOrigin, type Cmd, type GameEvent } from './contracts.ts';
import { Targets } from './aim.ts';
import { Collider, type Level } from './collide.ts';
import { CHUNK, pack, shiftSpot, shiftState, unpack } from './frame.ts';
import { clamp, lerp, lerpAngle, nextSeed, rand } from './math.ts';
import { STATE_KEYS, STATE_U32, copyState, heatOf, newPlayerState, quantiseCmd, stepPlayer, type PlayerEnv, type PlayerState, type Rules } from './player.ts';
import { PARTS, newCmd, type Player, type World } from './world.ts';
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
  private ax = 0; private ay = 0; private az = 0;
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
  gunSent: Int32Array; gunOk: Int32Array; partSent: Int32Array; partOk: Int32Array;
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
    const c: Client = { player, link, queue: [], lastSeq: 0, budget: 0, ackEvent: this.world.eventCount, sentEvent: this.world.eventCount, lastCount: this.world.eventCount, dueEvent: 0, dueTick: 0, ackTick: 0, asked: 0, op: 0, epoch: 1, ackBits: 0, gunSent: new Int32Array(64).fill(-1), gunOk: new Int32Array(64).fill(-1), partSent: new Int32Array(PARTS).fill(-1), partOk: new Int32Array(PARTS).fill(-1), turn: 0 };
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
      const back = b.ru8();
      cmd.viewTick = c.ackTick - back;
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

    // Who exists, then those near, then every second time those far. What does not fit goes first next time.
    let lo = 0, hi = 0;
    for (const p of w.players) if (p !== c.player) { if (p.id < 32) lo |= 1 << p.id; else hi |= 1 << (p.id - 32); }
    b.u32(lo); b.u32(hi);
    const bodies = b.at, beat = (w.tick / NET.snapshotEvery) & 1, start = c.turn;
    let cut = -1;
    b.u8(0);
    for (let far = 0; far < 2; far++) for (let k = 0; k < n; k++) {
      const i = (start + k) % n, p = w.players[i];
      if (p === c.player) continue;
      const away = Math.hypot(p.s.x - me.x, p.s.z - me.z) > NEAR;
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
    c.link.send(b.bytes.subarray(0, b.at));
  }
}
/** Rules byte: older events were dropped, do not wait for them. Command bits: an op follows. */
const SKIPPED = 16, ROAD_BIT = 32, OP_BIT = 1 << 15;
const spareCmds: Cmd[] = [];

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
  const extra = (p.mass !== COMBAT.bodyMass ? X.MASS : 0) | (s.cover || s.lean ? X.COVER : 0) | (s.gear ? X.UPGRADES : 0) | (s.power < LOW_POWER || s.fluid < BODY.low ? X.WEAK : 0) | (foreign ? X.FOREIGN : 0) | (s.parts & 0xfff ? X.PARTS : 0) | (s.on > 0 && s.on < 256 ? X.ON : 0) | (p.disguise ? X.DISGUISE : 0);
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
    if (extra & X.PARTS) b.u16(s.parts & 0xfff);
    if (extra & X.FOREIGN) { b.u8(foreign); for (let i = 0; i < 6; i++) if (foreign & (1 << i)) b.u8(originOf(s, i, p.id)); }
    if (extra & X.ON) b.u8(s.on);
  }
  if (s.move === Move.WALLRUN) b.i16(Math.atan2(s.wnx, s.wnz) * ANG);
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
  cover: number; peek: number; lean: number; cnx: number; cnz: number; cside: number;
  gear: number; weak: number; parts: number; disguise: number;
  /** Who carries this body: id + 1, and the place in the bag from bit 6. */
  on: number;
  /** Limbs worn from another body, and whose they are (six bits each, head first, in two numbers). */
  foreign: number; from0: number; from1: number;
  /** False once the server stops sending this body. */
  present: boolean;
}
export const newView = (id: number): View => ({
  id, team: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, move: 0, alive: 1, grounded: 1, crouched: 0,
  weapon: 0, mask: 0xfff, mass: 90, ads: 0, sprintT: 0, act: 0, actU: 0, actT: 1, heat: 0, jam: 0, switchT: 0, height: 1.9, wsgn: 1, wallYaw: 0, recalling: 0,
  rope: Rope.IDLE, rx: 0, ry: 0, rz: 0, cover: 0, peek: 0, lean: 0, cnx: 0, cnz: 0, cside: 1, gear: 0, weak: 0, parts: 0, disguise: 0, on: 0, foreign: 0, from0: 0, from1: 0, present: true,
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
  if (extra & X.FOREIGN) { const worn = b.ru8(); for (let i = 0; i < 6; i++) if (worn & (1 << i)) setOrigin(v, i, b.ru8(), -1); }
  v.on = extra & X.ON ? b.ru8() : 0;
  if (v.move === Move.WALLRUN) v.wallYaw = b.ri16() / ANG;
  if (v.rope) { b.rspot(place); v.rx = place.x; v.ry = place.y; v.rz = place.z; }
}

// ---------------------------------------------------------------- client

const RING = 32;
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
      t.id = r.view.id; t.foe = !allied(v.team, this.team); t.mass = v.mass;
      t.x = v.x; t.y = v.y; t.z = v.z; t.vx = v.vx; t.vy = v.vy; t.vz = v.vz;
      t.yaw = v.yaw; t.pitch = v.pitch; t.move = v.move; t.height = v.height; t.mask = v.mask; t.cover = v.cover; t.peek = v.peek; t.lean = v.lean; t.cnx = v.cnx; t.cnz = v.cnz; t.cside = v.cside;
    }
    return out;
  }
  private run(c: Cmd): void {
    this.seeAt = c.viewTick;
    this.seenAt = -1;
    stepPlayer(this.s, c, this);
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
  get waiting(): boolean { return !!this.wished && !this.want && this.wished.key !== this.loadoutOf(this.id).key; }
  /** Ask the server for these guns. */
  request(l: Loadout): void { this.want = this.wished = l; this.ask = (this.ask % 255) + 1; }
  readonly rules: Rules = { shoot: false, hurt: true, jams: true, heat: true };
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
    c.op = c.opArg = 0;
    c.seq = this.seq;
    c.viewTick = Math.round(this.renderTick);
    if (this.opSeq < 0 && this.ops.length) {
      this.op = c.op = this.ops.shift()!; this.opArg = c.opArg = this.ops.shift()!;
      this.opId = (this.opId % 255) + 1; this.opSeq = c.seq;
    }
    quantiseCmd(c);
    copyState(this.prev, this.s);
    this.run(c);
    this.remember(this.seq);
    const k = Math.exp(-10 * DT);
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
      b.u16(c.buttons | (c.slot << 12) | (asks ? OP_BIT : 0));
      if (asks) { b.u8(this.opId); b.u8(this.op); b.u8(this.opArg); }
      b.u8(clamp(this.serverTickAck - c.viewTick, 0, 255));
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
      if (v.alive && v.move < Move.HEAD && this.bodyCount < 64) {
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
    if (moved) { copyState(this.prev, s); this.ex = this.ey = this.ez = 0; } else if (s.move === Move.CARRIED) this.ex = this.ey = this.ez = 0; else if (off > 1e-5 && seq > 0) {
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

  /** The chunk the origin is at. A server that has moved its world says so in every packet; this side follows at once. */
  originX = 0; originZ = 0;
  onShift: (dx: number, dz: number) => void = () => {};
  private shift(ox: number, oz: number): void {
    const dx = (this.originX - ox) * CHUNK, dz = (this.originZ - oz) * CHUNK;
    this.originX = ox; this.originZ = oz;
    if (this.firstSnapshot) { this.onShift(dx, dz); return; }
    shiftState(this.s, dx, dz); shiftState(this.prev, dx, dz);
    for (const p of this.seen) { p[0] += dx; p[2] += dz; }
    for (const r of this.remotes.values()) for (const v of [r.view, ...r.snaps]) { shiftSpot(v, dx, dz); v.rx += dx; v.rz += dz; }
    for (const q of this.parts) if (q.mode >= 0) shiftSpot(q, dx, dz);
    for (const e of this.pending) shiftSpot(e, dx, dz);
    this.seenAt = -1;
    this.onShift(dx, dz);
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

  private ride(v: View): void {
    if (!v.on || v.move !== Move.CARRIED) return;
    const id = (v.on & 63) - 1, c = id === this.id ? this.self : this.remotes.get(id)?.view;
    if (!c || c === v || !c.present) return;
    socket(c, v.on >> 6, v.mask === LimbBit.HEAD, this.seat);
    v.x = this.seat.x; v.y = this.seat.y; v.z = this.seat.z; v.vx = c.vx; v.vy = c.vy; v.vz = c.vz;
    if (v !== this.self) v.yaw = c.yaw;
  }
  private readonly seat = newSocket();

  /** Fill `self` and every remote `view` for drawing, `alpha` (0..1) of the way into the current tick. */
  interpolate(alpha: number): void {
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
    v.cover = s.cover; v.peek = lerp(a.peek, s.peek, alpha); v.lean = lerp(a.lean, s.lean, alpha); v.cnx = s.cnx; v.cnz = s.cnz; v.cside = s.cside; v.parts = s.parts; v.gear = s.gear; v.foreign = s.foreign; v.from0 = s.from0; v.from1 = s.from1; v.weak = s.power < LOW_POWER || s.fluid < BODY.low ? 1 : 0;
    v.rope = s.rope; v.rx = s.rx; v.ry = s.ry; v.rz = s.rz;
    const t = this.renderTick - 1 + alpha;
    for (const r of this.remotes.values()) {
      viewAt(r, t, r.view);
    }
    v.on = s.move === Move.CARRIED ? s.on : 0;
    // Whoever is carried is drawn on the body that carries them, wherever that is drawn.
    this.ride(v);
    for (const r of this.remotes.values()) this.ride(r.view);
  }
}
const newEvent = (): GameEvent => ({ type: 0, tick: 0, who: 0, other: 0, bits: 0, value: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0 });
export const TICK_SECONDS = 1 / TICK_HZ;
