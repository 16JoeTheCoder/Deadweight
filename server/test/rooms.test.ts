// The real server in a process of its own, with real sockets.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

const PORT = Number(process.env.TEST_PORT ?? 25671), URL_ = `ws://127.0.0.1:${PORT}/ws`;
/** A page of build `one`, and nothing else in the folder. */
const SITE = mkdtempSync(join(tmpdir(), 'deadweight-site-'));
writeFileSync(join(SITE, 'build.txt'), 'one'); writeFileSync(join(SITE, 'index.html'), '<p>page'); writeFileSync(join(SITE, 'big.bin'), Buffer.alloc(8e6));
let server: ChildProcess;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => boolean, what: string, ms = 8000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) assert.fail(`timed out: ${what}`); await wait(10); } };
const DATA = mkdtempSync(join(tmpdir(), 'deadweight-rooms-'));
const servers: ChildProcess[] = [];
async function up(port = PORT, more: NodeJS.ProcessEnv = {}): Promise<ChildProcess> {
  const p = spawn(process.execPath, [new URL('../src/main.ts', import.meta.url).pathname], { env: { ...process.env, PORT: String(port), HEADROOM: '0', ROOMS: '8', PROXY: '1', SITE, DATA: join(DATA, String(port)), NOTICE: '2', ...more }, stdio: ['ignore', 'pipe', 'inherit'] });
  servers.push(p); let said = ''; p.stdout!.on('data', (d) => { said += d; });
  await until(() => said.includes('on port'), 'the server is up'); return p;
}
before(async () => { server = await up(); });
const all: Friend[] = [];
after(() => { for (const f of all) f.close(); for (const p of servers) p.kill('SIGKILL'); });

/** A player without a screen. `late` milliseconds each way, with jitter and loss, on the game's packets. */
class Friend {
  ws!: WebSocket; room: RoomState | null = null; seat = -1; key = ''; code = ''; no = ''; begun: Start | null = null; bodies: number[] = []; over: Extract<FromRoom, { t: 'over' }> | null = null;
  s: ClientSession | null = null; down = 0; most = 0; private now = 0; private box: Uint8Array[] = []; private timer: NodeJS.Timeout | null = null; readonly cmd = newCmd();
  readonly name: string; readonly late: number; readonly loss: number;
  constructor(name: string, late = 0, loss = 0) { this.name = name; this.late = late; this.loss = loss; }
  restart = 0;
  async open(url = URL_): Promise<this> {
    all.push(this);
    this.ws = new WebSocket(url, { headers: { 'x-forwarded-for': `10.0.0.${1 + (this.name.length * 7 + this.name.charCodeAt(0)) % 200}` } }); this.ws.binaryType = 'nodebuffer';
    this.ws.on('message', (d: Buffer, binary) => {
      if (binary) { this.down += d.length; this.most = Math.max(this.most, d.length); if (Math.random() >= this.loss && this.begun && d[0] === (this.begun.gen & 255)) this.slow(() => this.box.push(new Uint8Array(d.subarray(1)))); return; }
      const m = JSON.parse(d.toString()) as FromRoom;
      if (m.t === 'room') this.room = m.room; else if (m.t === 'seat') { this.seat = m.seat; this.key = m.key; this.code = m.code; } else if (m.t === 'no') this.no = m.why; else if (m.t === 'who') this.bodies = m.bodies; else if (m.t === 'over') { this.over = m; this.halt(); } else if (m.t === 'restart') this.restart++; else if (m.t === 'start') this.play(m.start);
    });
    await new Promise<void>((ok, no) => { this.ws.once('open', () => ok()); this.ws.once('error', no); });
    return this;
  }
  private slow(f: () => void): void { if (this.late) setTimeout(f, this.late + Math.random() * 30); else f(); }
  build = 'one';
  say(m: ToRoom): void { this.ws.send(JSON.stringify(m.t === 'make' || m.t === 'join' ? { ...m, build: this.build } : m)); }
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

/** Goes somewhere when told to. Maps are random, so there may be a wall one way, but not on all four sides. */
async function walks(f: Friend, what: string): Promise<void> {
  let most = 0;
  for (let i = 0; i < 4 && most < 2; i++) { const { x, z } = f.s!.s; f.cmd.yaw = (i * Math.PI) / 2; f.cmd.mz = 1; await wait(1000); most = Math.max(most, Math.hypot(f.s!.s.x - x, f.s!.s.z - z)); }
  f.cmd.mz = 0; assert.ok(most > 2, `${what}: ${most.toFixed(1)} m`);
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
  await walks(b, 'walked');
  await wait(500); a.s!.interpolate(1); const seen = a.s!.remotes.get(b.s!.id)!.view; assert.ok(Math.hypot(seen.x - b.s!.s.x, seen.z - b.s!.s.z) < 1.5, 'seen where they are');
  const id = b.s!.id, key = b.key; b.close(); await until(() => a.bodies[1] === -1 && !a.room!.seats[1]!.here, 'gone');
  const c = await new Friend('Dov').open(); c.say({ t: 'join', name: 'Dov', code: a.code, key }); await until(() => !!c.s?.ready, 'back'); assert.equal(c.seat, 1); assert.equal(c.s!.id, id);
  // Made-up packets: the game does not notice.
  for (let i = 0; i < 100; i++) { const d = new Uint8Array(1 + Math.floor(Math.random() * 90)).map(() => Math.random() * 256); d[0] = c.begun!.gen & 255; c.ws.send(d); }
  const t = a.s!.road && a.down; await wait(500); assert.ok(a.down > (t as number) + 1000, 'still going');
  a.close(); c.close();
});

test('the host leaves mid-fight and in the truck: the room goes on, and somebody new walks straight in', async () => {
  const a = await new Friend('Host').open(), b = await new Friend('Stays').open();
  a.say({ t: 'make', name: 'Host' }); await until(() => !!a.code, 'code'); const { code } = a; b.say({ t: 'join', name: 'Stays', code }); await until(() => b.seat === 1, 'seat');
  b.say({ t: 'ready', on: true }); await until(() => !!a.room!.seats[1]?.ready, 'ready'); a.say({ t: 'start' }); await until(() => b.room!.phase === 'truck', 'truck');
  a.say({ t: 'leave' }); await until(() => b.room!.host === 1 && !b.room!.seats[0], 'new host in the truck'); assert.equal(b.room!.phase, 'truck');
  b.say({ t: 'drive', node: choices(b.room!.run!)[0].id }); await until(() => !!b.s?.ready, 'the new host drives');
  const c = await new Friend('Newcomer').open(); c.say({ t: 'join', name: 'New', code }); await until(() => !!c.s?.ready && b.bodies[c.seat] >= 0, 'in the fight');
  assert.notEqual(c.s!.id, b.s!.id); await walks(c, 'walks');
  b.say({ t: 'leave' }); await until(() => c.room!.host === c.seat, 'host again'); const d = c.down; await wait(500); assert.ok(c.down > d + 1000, 'the fight goes on');
  // Everybody gone: the code still works.
  c.close(); await wait(300); const e = await new Friend('Late').open(); e.say({ t: 'join', name: 'Late', code }); await until(() => !!e.s?.ready, 'still there'); e.close();
});
test('a second page takes over a seat while the old line is still open, and can walk', async () => {
  const a = await new Friend('Twice').open(); a.say({ t: 'make', name: 'T' }); await until(() => !!a.code, 'code'); a.say({ t: 'mode', mode: 'holdout' }); a.say({ t: 'start' }); await until(() => !!a.s?.ready, 'in'); await wait(2500);
  const id = a.s!.id, b = await new Friend('Twice').open(); b.say({ t: 'join', name: 'T', code: a.code, key: a.key }); await until(() => !!b.s?.ready, 'taken over'); assert.equal(b.s!.id, id);
  await wait(300); await walks(b, 'the server listens'); b.close();
});
test('broken requests and downloads do no harm', async () => {
  const raw = (text: string) => new Promise<void>((ok) => { const s = connect(PORT, '127.0.0.1', () => s.write(text)); s.on('error', () => ok()); s.on('close', () => ok()); setTimeout(() => { s.destroy(); ok(); }, 150); });
  for (const p of ['//', 'http://[', '/ws/../..', '/%', '*']) for (const up of ['', 'Connection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n']) await raw(`GET ${p} HTTP/1.1\r\nHost: x\r\n${up}\r\n`);
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/health`)).status, 200);
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/..%2f..%2fpackage.json`)).status, 404);
  if (process.platform === 'linux' && existsSync('/proc')) {
    const files = () => readdirSync(`/proc/${server.pid}/fd`).length, before = files();
    for (let i = 0; i < 30; i++) await raw('GET /big.bin HTTP/1.1\r\nHost: x\r\n\r\n');
    await wait(300); assert.ok(files() < before + 8, `${before} files open, then ${files()}`);
  }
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

test('a page of another build is told to load again; one that was never built is let in', async () => {
  const a = await new Friend('Olga').open(); a.build = 'zero'; a.say({ t: 'make', name: 'O' }); await until(() => a.no === 'old', 'turned away'); assert.equal(a.code, '');
  a.no = ''; a.ws.send(JSON.stringify({ t: 'join', name: 'O', code: 'AAAAAA' })); await until(() => a.no === 'old', 'no build at all is the oldest');
  a.build = 'dev'; a.say({ t: 'make', name: 'O' }); await until(() => !!a.code, 'let in'); a.close();
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/`)).headers.get('cache-control'), 'no-cache');
});

test('a restart: warned first, then the same rooms, seats and trucks; a leg cut short starts again from the truck', async () => {
  const port = PORT + 200, url = `ws://127.0.0.1:${port}/ws`, dir = join(DATA, String(port));
  let p = await up(port);
  const a = await new Friend('Rita').open(url), b = await new Friend('Sam').open(url), c = await new Friend('Tom').open(url);
  try {
    a.say({ t: 'make', name: 'Rita' }); await until(() => !!a.code, 'code'); b.say({ t: 'join', name: 'Sam', code: a.code }); await until(() => b.seat === 1, 'seat');
    b.say({ t: 'ready', on: true }); await until(() => !!a.room!.seats[1]?.ready, 'ready'); a.say({ t: 'start' }); await until(() => b.room!.phase === 'truck', 'truck');
    b.say({ t: 'truck', op: 'moveLimb', args: [1, 2, 0] }); await until(() => a.room!.run!.crew[2].limbs[0] === 1, 'limb');
    c.say({ t: 'make', name: 'Tom' }); await until(() => !!c.code, 'another room');
    const run = JSON.stringify(a.room!.run);
    // In the middle of a leg.
    a.say({ t: 'drive', node: choices(a.room!.run!)[0].id }); await until(() => !!a.s?.ready && !!b.s?.ready, 'driving');
    assert.equal(((await (await fetch(`http://127.0.0.1:${port}/health`)).json()) as { playing: number }).playing, 1);
    const t = Date.now(); p.kill('SIGTERM'); await until(() => a.restart > 0 && b.restart > 0 && c.restart > 0, 'told');
    await once(p, 'exit'); assert.ok(Date.now() - t > 1500, 'time to read it');
    assert.equal(readdirSync(dir).length, 2);
    for (const f of readdirSync(dir)) { const text = readFileSync(join(dir, f), 'utf8'); for (const secret of [a.key, b.key, c.key, '10.0.0.', '127.0.0.1', 'maker']) assert.ok(!text.includes(secret), `${secret} on disk`); }
    writeFileSync(join(dir, 'BROKEN.json'), '{"v":1'); writeFileSync(join(dir, 'BADDER.json'), '{"v":1,"mode":"road","seats":[1,2,3],"run":"{}"}');
    p = await up(port);
    const a2 = await new Friend('Rita').open(url), b2 = await new Friend('Sam').open(url), c2 = await new Friend('Tom').open(url);
    b2.say({ t: 'join', name: 'Sam', code: a.code, key: b.key }); await until(() => b2.seat >= 0, 'back'); assert.equal(b2.seat, 1);
    a2.say({ t: 'join', name: 'Rita', code: a.code, key: a.key }); await until(() => a2.seat === 0 && !!b2.room!.seats[0]?.here, 'both back');
    assert.equal(a2.room!.phase, 'truck'); assert.equal(JSON.stringify(a2.room!.run), run); assert.match(a2.room!.news, /last truck/);
    c2.say({ t: 'join', name: 'Tom', code: c.code, key: c.key }); await until(() => c2.seat === 0, 'the lobby too'); assert.equal(c2.room!.phase, 'lobby');
    assert.equal(readdirSync(dir).filter((f) => f.startsWith('B') && [a.code, c.code].every((k) => !f.startsWith(k))).length, 0, 'damaged files are gone');
    b2.say({ t: 'drive', node: choices(b2.room!.run!)[0].id }); await until(() => !!a2.s?.ready && !!b2.s?.ready, 'and it drives on');
    // Pulled out of the wall: no warning, still nothing lost.
    p.kill('SIGKILL'); await once(p, 'exit'); p = await up(port);
    const a3 = await new Friend('Rita').open(url); a3.say({ t: 'join', name: 'Rita', code: a.code, key: a.key }); await until(() => a3.seat === 0, 'again'); assert.equal(JSON.stringify(a3.room!.run), run);
    a3.say({ t: 'leave' }); a3.close();
    // Nobody there: no waiting.
    await wait(100); const t2 = Date.now(); p.kill('SIGTERM'); await once(p, 'exit'); assert.ok(Date.now() - t2 < 1000);
  } finally { p.kill('SIGKILL'); }
});
