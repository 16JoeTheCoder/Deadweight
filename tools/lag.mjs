// Puts a slow line in front of the room server: node tools/lag.mjs [port 2568] [target 2567] [round trip ms 100] [loss % 5]. Open the game on `port`.
// The game's line is TCP: a lost packet is never lost, it holds everything behind it until it is sent again. That is what loss does here.
import { createRequire } from 'node:module';
import { createServer, request } from 'node:http';
const { WebSocket, WebSocketServer } = createRequire(new URL('../server/package.json', import.meta.url))('ws');
const [port = 2568, target = 2567, rtt = 100, loss = 5] = process.argv.slice(2).map(Number);
const http = createServer((q, a) => { const r = request({ port: target, path: q.url, method: q.method, headers: { ...q.headers, host: `localhost:${target}` } }, (b) => { a.writeHead(b.statusCode, b.headers); b.pipe(a); }); r.on('error', () => a.writeHead(502).end()); q.pipe(r); });
const pipe = (to) => { let last = 0; return (data, binary) => { const now = performance.now(); last = Math.max(last, now + rtt / 2 + Math.random() * 8 + (Math.random() * 100 < loss ? 40 + rtt : 0)); setTimeout(() => { if (to.readyState === 1) to.send(data, { binary }); }, last - now); }; };
new WebSocketServer({ server: http }).on('connection', (a, q) => {
  const b = new WebSocket(`ws://localhost:${target}${q.url}`), wait = [], up = pipe(b), down = pipe(a);
  a.on('message', (d, bin) => { if (b.readyState === 1) up(d, bin); else wait.push([d, bin]); });
  b.on('open', () => { for (const m of wait.splice(0)) up(...m); }); b.on('message', down);
  a.on('close', () => b.close()); b.on('close', (c) => a.close(c >= 3000 && c < 5000 ? c : 1000)); a.on('error', () => {}); b.on('error', () => a.close());
});
http.listen(port, () => console.log(`slow line on ${port}: ${rtt} ms there and back, ${loss}% lost`));
