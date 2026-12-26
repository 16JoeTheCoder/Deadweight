// The whole server: hands out the game page, keeps the rooms, runs their fights. No accounts, no tracking; on disk only the rooms themselves.
// Settings by environment: PORT (2567), ROOMS (4, and fewer while the machine is busy: see headroom.ts; HEADROOM=0 never looks), SITE (the built client), PROXY=1 behind Caddy or nginx, HOST (127.0.0.1 behind one), ORIGIN (allow one site only),
// DATA (folder for the rooms; systemd's STATE_DIRECTORY, else server/data), NOTICE (seconds of warning before a restart, 60).
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { createGzip } from 'node:zlib';
import { WebSocketServer, type WebSocket } from 'ws';
import { cleanCode, type FromRoom, type ToRoom } from '../../shared/lobby.ts';
import { Headroom } from './headroom.ts';
import { loadOrCreateKeyring, signSave, verifySave } from './sign.ts';
import { Store } from './store.ts';
import { WeeklyBoard } from './weekly.ts';
import type { FromGame, GameData, ToGame } from './game.ts';
import { Rooms, type Line, type Room, type StartFight } from './room.ts';

const env = process.env, PORT = Number(env.PORT ?? 2567), SITE = resolve(env.SITE ?? fileURLToPath(new URL('../../client/dist', import.meta.url)));
/** The build this server was started with; empty when there is none, and then nobody is checked. */
const BUILD = existsSync(join(SITE, 'build.txt')) ? readFileSync(join(SITE, 'build.txt'), 'utf8').trim() : '';
/** Per address: lines open, and wrong codes in a minute. Per line: words and packets in a second. */
const LINES = 12, WRONG = 12, WORDS = 25, PACKETS = 150;
/** Bytes waiting in a slow line before pictures of the world are skipped rather than queued. */
const BEHIND = 24_000;

const load = { ms: 0, worst: 0 };
/** Corrections on all screens in this minute and the last, and the round trip of every open line. Sums only: nothing says whose. */
const fixes = [0, 0], trips = new Map<WebSocket, number>();
const begin: StartFight = (options, gen, seats, on) => {
  const w = new Worker(new URL('./game.ts', import.meta.url), { workerData: { options, gen, seats } satisfies GameData, resourceLimits: { maxOldGenerationSizeMb: 256 } });
  let done = false;
  const say = (m: ToGame): void => { if (!done) w.postMessage(m); }, broke = (e?: unknown): void => { if (done) return; done = true; console.error('a game broke', e ?? ''); on.crash(); };
  w.on('message', (m: FromGame) => {
    if (done) return;
    if (m.t === 'out') on.out(m.seat, m.data); else if (m.t === 'who') on.who(m.bodies); else if (m.t === 'checkpoint') on.checkpoint?.(m.cp); else if (m.t === 'over') on.over(m.result, m.won, m.wave, m.progress);
    else if (m.t === 'load') { load.ms = m.ms; load.worst = m.worst; }
  });
  w.on('error', broke); w.on('exit', () => broke());
  return { join: (seat, fresh) => say({ t: 'join', seat, fresh }), gone: (seat) => say({ t: 'gone', seat }), input: (seat, data) => say({ t: 'in', seat, data }), stop: () => { done = true; void w.terminate(); } };
};
const head = new Headroom();
head.look(); setInterval(() => head.look(), 5000).unref();
const dataDir = resolve(env.DATA ?? env.STATE_DIRECTORY ?? fileURLToPath(new URL('../data', import.meta.url)));
const stateDir = resolve(env.STATE_DIRECTORY ?? join(dataDir, '..', 'state'));
const keyring = loadOrCreateKeyring(stateDir);
const weekly = new WeeklyBoard(stateDir);
const rooms = new Rooms(begin, Number(env.ROOMS ?? 4), () => env.HEADROOM === '0' || head.enough, { sign: (run) => signSave(run, keyring), verify: (input) => verifySave(input, keyring) }, () => weekly.snapshot().wrecks);
rooms.onWeeklyOver = (crew, distM, score, wreck) => weekly.record(crew, distM, score, wreck);
let store: Store | null = null;
try {
  store = new Store(dataDir);
  const n = store.restore(rooms);
  if (n) console.log(`${n} rooms are back`);
  rooms.onChange = (r) => store!.soon(r); rooms.onGone = (r) => store!.drop(r);
} catch (e) { console.error('rooms will not survive a restart: no folder to write to', e); }

// ---------------------------------------------------------------- the page

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.bin': 'application/octet-stream', '.glb': 'model/gltf-binary', '.woff2': 'font/woff2' };
const PACK = new Set(['.html', '.js', '.css', '.json', '.svg', '.bin', '.glb']);
const http = createServer((q, a) => {
  let path = '/';
  try { path = decodeURIComponent(new URL(q.url ?? '/', 'http://x').pathname); } catch { a.writeHead(400).end(); return; }
  if (path === '/health') { a.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }).end(JSON.stringify({ rooms: rooms.list.size, playing: [...rooms.list.values()].filter((r) => r.playing && r.people).length, people: [...rooms.list.values()].reduce((n, r) => n + r.people, 0), tickMs: +load.ms.toFixed(2), worstMs: +load.worst.toFixed(1), roundTripMs: Math.round(Math.max(0, ...trips.values())), correctionsPerMin: fixes[1], memoryMb: Math.round(process.memoryUsage().rss / 1e6), cpu: +head.now.cpu.toFixed(2), freeMb: Math.round(head.now.freeMb) })); return; }
  if (path === '/weekly') { a.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }).end(JSON.stringify(weekly.snapshot())); return; }
  if (q.method !== 'GET' && q.method !== 'HEAD') { a.writeHead(405).end(); return; }
  const file = normalize(join(SITE, path.endsWith('/') ? `${path}index.html` : path));
  if (path.includes('\0') || !file.startsWith(SITE + sep) || !existsSync(file) || !statSync(file).isFile()) { a.writeHead(404, { 'content-type': 'text/plain' }).end('Not here'); return; }
  const ext = extname(file), zip = PACK.has(ext) && /\bgzip\b/.test(String(q.headers['accept-encoding'] ?? ''));
  a.writeHead(200, { 'content-type': TYPES[ext] ?? 'application/octet-stream', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': path.startsWith('/assets/') && /-[\w-]{8}\.\w+$/.test(path) ? 'public, max-age=31536000, immutable' : ext === '.html' ? 'no-cache' : 'public, max-age=300', ...(zip ? { 'content-encoding': 'gzip', vary: 'accept-encoding' } : { 'content-length': statSync(file).size }) });
  if (q.method === 'HEAD') { a.end(); return; }
  // A broken download closes the file with it.
  const s = createReadStream(file), end = (): void => {};
  if (zip) pipeline(s, createGzip({ level: 5 }), a, end); else pipeline(s, a, end);
});

// ---------------------------------------------------------------- the lines

const wss = new WebSocketServer({ noServer: true, maxPayload: 24_000, perMessageDeflate: false });
const open = new Map<string, number>(), wrong = new Map<string, number>();
const addressOf = (q: IncomingMessage): string => (env.PROXY ? String(q.headers['x-forwarded-for'] ?? '').split(',').pop()!.trim() : '') || (q.socket.remoteAddress ?? '?');
http.on('upgrade', (q, socket, head) => {
  socket.on('error', () => socket.destroy());
  const from = addressOf(q);
  // Anything may arrive here, so nothing about the address is trusted to be one.
  if ((q.url ?? '').split('?')[0] !== '/ws' || (open.get(from) ?? 0) >= LINES || (env.ORIGIN && q.headers.origin !== env.ORIGIN)) { socket.destroy(); return; }
  wss.handleUpgrade(q, socket, head, (ws) => greet(ws, from));
});

function greet(ws: WebSocket, from: string): void {
  open.set(from, (open.get(from) ?? 0) + 1);
  let room: Room | null = null, seat = -1, words = 0, packets = 0, alive = true, sent = 0;
  const say = (m: FromRoom): void => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); };
  const line: Line = {
    say,
    // A late picture of the world is worth nothing: skip it and send the next.
    game: (d) => { if (ws.readyState === ws.OPEN && ws.bufferedAmount < BEHIND) ws.send(d); },
    drop: () => { room = null; ws.close(4000, 'replaced'); },
  };
  const tick = setInterval(() => { words = packets = 0; }, 1000), pulse = setInterval(() => { if (!alive) { ws.terminate(); return; } alive = false; sent = performance.now(); ws.ping(); }, 10_000);
  const part = (kept: boolean): void => { room?.leave(seat, line, kept); room = null; seat = -1; };
  ws.on('pong', () => { alive = true; trips.set(ws, performance.now() - sent); });
  ws.on('error', () => ws.terminate());
  ws.on('close', () => { clearInterval(tick); clearInterval(pulse); trips.delete(ws); part(true); const n = (open.get(from) ?? 1) - 1; if (n > 0) open.set(from, n); else open.delete(from); });
  ws.on('message', (raw, binary) => { try { heard(raw, binary); } catch (e) { console.error('a message was dropped', e); } });
  const heard = (raw: unknown, binary: boolean): void => {
    const data = raw as Buffer;
    if (binary) { if (room && ++packets <= PACKETS && data.length <= 1400) room.input(seat, new Uint8Array(data)); return; }
    if (++words > WORDS) { if (words > WORDS * 8) ws.terminate(); return; }
    let m: ToRoom;
    try { m = JSON.parse(data.toString()) as ToRoom; } catch { return; }
    if (typeof m !== 'object' || m === null) return;
    if (m.t === 'ping') { if (Number.isInteger(m.fixes) && m.fixes! > 0) fixes[0] += Math.min(m.fixes!, 200); say({ t: 'pong', at: Number(m.at) || 0 }); return; }
    if (m.t === 'leave') { part(false); return; }
    if (m.t === 'make' || m.t === 'join') {
      part(false);
      // Another build speaks another language on the wire.
      if (BUILD && m.build !== BUILD && m.build !== 'dev') { say({ t: 'no', why: 'old' }); return; }
      if (m.t === 'join' && (wrong.get(from) ?? 0) >= WRONG) { say({ t: 'no', why: 'slow' }); return; }
      const r = m.t === 'make' ? rooms.make(from) : rooms.list.get(cleanCode(m.code)) ?? null;
      if (!r) { if (m.t === 'join') wrong.set(from, (wrong.get(from) ?? 0) + 1); say({ t: 'no', why: m.t !== 'make' ? 'code' : head.enough ? 'busy' : 'load' }); return; }
      const i = r.enter(line, m.name, m.t === 'join' && typeof m.key === 'string' ? m.key : '');
      if (i < 0) { say({ t: 'no', why: 'full' }); return; }
      room = r; seat = i;
      return;
    }
    room?.hear(seat, m);
  };
}
setInterval(() => { wrong.clear(); fixes[1] = fixes[0]; fixes[0] = 0; }, 60_000).unref();
setInterval(() => rooms.sweep(), 15_000).unref();
http.listen({ port: PORT, host: env.HOST }, () => console.log(`Deadweight on port ${PORT}, ${rooms.most} rooms at most`));
let going = false;
/** The lines just break: every page then knocks until the server is back, and finds its room. */
const quit = (): never => { store?.flush(); process.exit(0); };
process.on('SIGINT', quit);
process.on('SIGTERM', () => {
  const active = (): boolean => [...rooms.list.values()].some((r) => r.people > 0 && !r.atCheckpoint);
  const seconds = Number(env.NOTICE ?? 600);
  if (going || !active()) quit();
  going = true;
  const end = Date.now() + seconds * 1000, tell = (): void => { for (const r of rooms.list.values()) r.all({ t: 'restart', seconds: Math.max(0, Math.round((end - Date.now()) / 1000)) }); };
  tell();
  // Wait until every occupied room is at a truck, lobby or checkpoint, or up to 10 minutes (env.NOTICE).
  setInterval(() => { if (!active() || Date.now() >= end) quit(); }, 250); setInterval(tell, 5000);
});
