// Loaded with `node --import` in front of a TEST room server: words posted on TEST_PORT (JSON {who, m: Control}) reach every running fight as if a test asked.
// The shipped server has no such door; this one exists only in the process it is loaded into.
import { createServer } from 'node:http';
import { BroadcastChannel, isMainThread } from 'node:worker_threads';
const line = new BroadcastChannel('deadweight-test');
if (isMainThread) {
  line.unref();
  createServer((q, a) => {
    let s = ''; q.on('data', (d) => { s += d; }); q.on('end', () => {
      const id = Math.random(), back = new BroadcastChannel('deadweight-test-back'), t = setTimeout(() => { back.close(); a.writeHead(504).end('null'); }, 4000);
      back.onmessage = (e) => { if (e.data.id !== id) return; clearTimeout(t); back.close(); a.end(JSON.stringify(e.data.r ?? null)); };
      line.postMessage({ ...JSON.parse(s || '{}'), id });
    });
  }).listen(Number(process.env.TEST_PORT), '127.0.0.1').unref();
} else {
  line.unref();
  const { Match } = await import('../../shared/match.ts'), { T } = await import('../../shared/truck.ts'), back = new BroadcastChannel('deadweight-test-back'); back.unref();
  const todo = [], tick = Match.prototype.tick; line.onmessage = (e) => todo.push(e.data);
  Match.prototype.tick = function () {
    for (const j of todo.splice(0)) {
      const c = this.host.clients, k = c.findIndex((q) => q.player.id === j.who), w = this.world;
      if (j.m && k >= 0) { [c[0], c[k]] = [c[k], c[0]]; try { this.control(j.m); } finally { [c[0], c[k]] = [c[k], c[0]]; } }
      const v = w.fleet.list[0], s = v?.s;
      back.postMessage({ id: j.id, r: s ? { fault: s[T.FAULT], warn: s[T.WARN], stall: s[T.STALL], bonnet: s[T.BONNET], shockCd: s[T.SHOCK_CD], search: s[T.SEARCH], charge: s[T.CHARGE], speed: Math.hypot(s[T.VX], s[T.VZ]), gear: s[T.GEAR], z: s[T.Z], seats: Array.from(v.seats), kit: Array.from(v.kit), clinging: s[T.CLING], found: k } : null });
    }
    return tick.call(this);
  };
}
