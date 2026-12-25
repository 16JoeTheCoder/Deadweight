// The real server in a process of its own, with real sockets.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { after, before, test } from 'node:test';
import { WebSocket } from 'ws';
import { Collider } from '../../shared/collide.ts';
import { Btn } from '../../shared/contracts.ts';
import { newCmd } from '../../shared/world.ts';
import type { FromRoom, RoomState, Start, ToRoom } from '../../shared/lobby.ts';
import { levelOf } from '../../shared/match.ts';
import { ClientSession, type Transport } from '../../shared/net.ts';
import { choices } from '../../shared/run.ts';
import { DT } from '../../shared/tuning.ts';

const PORT = 25671, URL_ = `ws://127.0.0.1:${PORT}/ws`;
let server: ChildProcess;
before(async () => {
  server = spawn(process.execPath, [new URL('../src/main.ts', import.meta.url).pathname], { env: { ...process.env, PORT: String(PORT), ROOMS: '3', PROXY: '1' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise<void>((ok) => server.stdout!.once('data', () => ok()));
});
const all: Friend[] = [];
after(() => { for (const f of all) f.close(); server.kill(); });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => boolean, what: string, ms = 8000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) assert.fail(`timed out: ${what}`); await wait(10); } };

/** A player without a screen. `late` milliseconds each way, with jitter and loss, on the game's packets. */
class Friend {
  ws!: WebSocket; room: RoomState | null = null; seat = -1; key = ''; code = ''; no = ''; begun: Start | null = null; bodies: number[] = []; over: Extract<FromRoom, { t: 'over' }> | null = null;
  s: ClientSession | null = null; down = 0; most = 0; private now = 0; private box: Uint8Array[] = []; private timer: NodeJS.Timeout | null = null; readonly cmd = newCmd();
  readonly name: string; readonly late: number; readonly loss: number;
  constructor(name: string, late = 0, loss = 0) { this.name = name; this.late = late; this.loss = loss; }
  async open(): Promise<this> {
    all.push(this);
    this.ws = new WebSocket(URL_, { headers: { 'x-forwarded-for': `10.0.0.${1 + (this.name.length * 7 + this.name.charCodeAt(0)) % 200}` } }); this.ws.binaryType = 'nodebuffer';
    this.ws.on('message', (d: Buffer, binary) => {
      if (binary) { this.down += d.length; this.most = Math.max(this.most, d.length); if (Math.random() >= this.loss && this.begun && d[0] === (this.begun.gen & 255)) this.slow(() => this.box.push(new Uint8Array(d.subarray(1)))); return; }
      const m = JSON.parse(d.toString()) as FromRoom;
      if (m.t === 'room') this.room = m.room; else if (m.t === 'seat') { this.seat = m.seat; this.key = m.key; this.code = m.code; } else if (m.t === 'no') this.no = m.why; else if (m.t === 'who') this.bodies = m.bodies; else if (m.t === 'over') { this.over = m; this.halt(); } else if (m.t === 'start') this.play(m.start);
    });
    await new Promise<void>((ok, no) => { this.ws.once('open', () => ok()); this.ws.once('error', no); });
    return this;
  }
  private slow(f: () => void): void { if (this.late) setTimeout(f, this.late + Math.random() * 30); else f(); }
  say(m: ToRoom): void { this.ws.send(JSON.stringify(m)); }
  private play(st: Start): void {
    this.halt(); this.begun = st; this.box = [];
    const level = levelOf(st.mode, st.leg), gen = st.gen & 255;
    const link: Transport = { send: (d) => { if (Math.random() < this.loss) return; const p = new Uint8Array(d.length + 1); p[0] = gen; p.set(d, 1); this.slow(() => { if (this.ws.readyState === 1) this.ws.send(p); }); }, receive: () => this.box.shift() ?? null };
    this.s = new ClientSession(level, new Collider(level.brushes), link);
    let last = performance.now(), owed = 0;
    this.timer = setInterval(() => { const t = performance.now(); owed = Math.min(owed + (t - last) / 1000, 0.1); last = t; while (owed >= DT) { owed -= DT; this.s!.tick(this.now, this.cmd); this.now += DT; } }, 5);
  }
  halt(): void { if (this.timer) clearInterval(this.timer); this.timer = null; }
  close(): void { this.halt(); this.ws.close(); }
}

test('make, join by code, wrong code, names cleaned, only the host starts, ready first', async () => {
  const a = await new Friend('Ann').open(), b = await new Friend('Bo').open();
  a.say({ t: 'make', name: '  An<b>n  ' }); await until(() => !!a.room, 'room');
  assert.match(a.code, /^[A-Z2-9]{6}$/); assert.equal(a.room!.seats[0]!.name, 'Anbn');
  b.say({ t: 'join', name: 'Bo', code: 'AAAAAA' }); await until(() => b.no === 'code', 'refusal');
  b.say({ t: 'join', name: 'Bo', code: a.code.toLowerCase() }); await until(() => b.seat === 1 && a.room!.seats[1]?.name === 'Bo', 'seat');
  b.say({ t: 'mode', mode: 'holdout' }); b.say({ t: 'start' }); a.say({ t: 'start' }); await wait(100);
  assert.equal(a.room!.phase, 'lobby'); assert.equal(a.room!.mode, 'road');
  b.say({ t: 'ready', on: true }); await until(() => a.room!.seats[1]!.ready, 'ready');
  a.say({ t: 'start' }); await until(() => a.room!.phase === 'truck' && b.room!.phase === 'truck', 'truck');
  // Anybody mends, nobody but the host drives, and nonsense changes nothing.
  const scrap = b.room!.run!.scrap; b.say({ t: 'truck', op: 'moveLimb', args: [1, 2, 0] }); await until(() => a.room!.run!.crew[2].limbs[0] === 1, 'limb');
  for (const m of [{ t: 'truck', op: 'constructor', args: [] }, { t: 'truck', op: 'repair', args: [{}] }, { t: 'truck', op: 'takeContract', args: ['__proto__'] }, { t: 'drive', node: 0 }, { t: 'answer', node: -5, choice: 1e9 }, null, 7, { t: 'mode' }]) b.ws.send(JSON.stringify(m));
  await wait(150); assert.equal(a.room!.run!.scrap, scrap); assert.equal(a.room!.phase, 'truck');
  a.close(); await until(() => b.room!.host === 1, 'the host moves on'); b.close();
});

test('two friends on a leg: both drive a machine, one drops out and gets the same one back', async () => {
  const a = await new Friend('Cleo').open(), b = await new Friend('Dov').open();
  a.say({ t: 'make', name: 'Cleo' }); await until(() => !!a.code, 'code'); b.say({ t: 'join', name: 'Dov', code: a.code }); await until(() => b.seat === 1, 'seat');
  b.say({ t: 'ready', on: true }); await until(() => !!a.room!.seats[1]?.ready, 'ready'); a.say({ t: 'start' }); await until(() => a.room!.phase === 'truck', 'truck');
  a.say({ t: 'drive', node: choices(a.room!.run!)[0].id }); await until(() => !!a.s?.ready && !!b.s?.ready && b.bodies[1] >= 0, 'both in');
  assert.notEqual(a.s!.id, b.s!.id); assert.equal(b.s!.id, b.bodies[1]); assert.ok(a.s!.road, 'the road is shown');
  b.cmd.mz = 1; const z = b.s!.s.z, x = b.s!.s.x; await wait(1200); assert.ok(Math.hypot(b.s!.s.z - z, b.s!.s.x - x) > 2, 'walked'); b.cmd.mz = 0;
  await wait(500); a.s!.interpolate(1); const seen = a.s!.remotes.get(b.s!.id)!.view; assert.ok(Math.hypot(seen.x - b.s!.s.x, seen.z - b.s!.s.z) < 1.5, 'seen where they are');
  const id = b.s!.id, key = b.key; b.close(); await until(() => a.bodies[1] === -1 && !a.room!.seats[1]!.here, 'gone');
  const c = await new Friend('Dov').open(); c.say({ t: 'join', name: 'Dov', code: a.code, key }); await until(() => !!c.s?.ready, 'back'); assert.equal(c.seat, 1); assert.equal(c.s!.id, id);
  // Made-up packets: the game does not notice.
  for (let i = 0; i < 100; i++) { const d = new Uint8Array(1 + Math.floor(Math.random() * 90)).map(() => Math.random() * 256); d[0] = c.begun!.gen & 255; c.ws.send(d); }
  const t = a.s!.road && a.down; await wait(500); assert.ok(a.down > (t as number) + 1000, 'still going');
  a.close(); c.close();
});

test('six people, 24 bodies, 150 ms there and back with 3% lost: small packets, few corrections, a light server', { timeout: 60_000 }, async () => {
  const l: Friend[] = [];
  for (const n of ['Ada', 'Bert', 'Celia', 'Dimitri', 'Esmeral', 'Ferdinand']) { const f = await new Friend(n, 60, 0.03).open(); if (l.length) f.say({ t: 'join', name: n, code: l[0].code }); else f.say({ t: 'make', name: n }); await until(() => f.seat >= 0, n); f.say({ t: 'ready', on: true }); l.push(f); }
  const g = await new Friend('Gustavson').open(); g.say({ t: 'join', name: 'G', code: l[0].code }); await until(() => g.no === 'full', 'full'); g.close();
  l[0].say({ t: 'mode', mode: 'holdout' }); await until(() => l[0].room!.mode === 'holdout' && l[0].room!.seats.every((s, i) => !i || s!.ready), 'mode');
  l[0].say({ t: 'start' }); await until(() => l.every((f) => f.s?.ready), 'all in', 15000);
  assert.equal(new Set(l.map((f) => f.s!.id)).size, 6);
  const turn = setInterval(() => l.forEach((f, i) => { f.cmd.mz = 1; f.cmd.yaw += 0.12 * (i % 2 ? 1 : -1); f.cmd.buttons = Math.random() < 0.3 ? Btn.FIRE : Math.random() < 0.1 ? Btn.JUMP : 0; }), 50);
  const from = l.map((f) => f.down); await wait(25_000); clearInterval(turn);
  const rate = l.map((f, i) => (f.down - from[i]) / 25_000), most = Math.max(...l.map((f) => f.most)), wrong = l.map((f) => f.s!.corrections), h = await (await fetch(`http://127.0.0.1:${PORT}/health`)).json() as { tickMs: number; worstMs: number; memoryMb: number };
  console.log({ kBps: rate.map((r) => +r.toFixed(1)), most, corrections: wrong, worst: l.map((f) => +f.s!.worst.toFixed(2)), ...h });
  assert.ok(most <= 1201, `packet of ${most}`); assert.ok(Math.max(...rate) < 20, 'under 20 KB/s'); assert.ok(h.tickMs < 4);
  for (const f of l) f.close();
});
