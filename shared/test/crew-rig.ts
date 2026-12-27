// A truck with a driver and a gunner, each on a machine of their own with a bad line between, for the tests of the harpoon and the magnet.
import { Btn } from '../contracts.ts';
import { CHUNK } from '../frame.ts';
import { Horde } from '../horde.ts';
import { Land } from '../land.ts';
import { Match, levelOf } from '../match.ts';
import { ClientSession, type Transport } from '../net.ts';
import { Gear, Seat, T, truckSpeed } from '../truck.ts';
import { Stream } from '../stream.ts';
import { DT } from '../tuning.ts';
import { Mount, Up, packUp } from '../upgrades.ts';
import { Workshop } from '../workshop.ts';
import { newCmd } from '../world.ts';

/** Two people in one truck on a line like that: Ann drives down the road, weaving when told, Gus stands at the bed gun. */
export function crew(rtt: number, loss: number, tier = 2) {
  const open = { seed: 5, trucks: 1 }, m = new Match({ mode: 'open', rttMs: 0, lossPct: 0, bots: 0, open, rules: {}, tuning: {} }), w = m.world, truck = w.fleet.list[0], purse = { scrap: 0 };
  let seed = 3, now = 0, bytes = 0;
  const rnd = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pipe = (count = false): Transport => {
    const q: [number, Uint8Array][] = []; let last = 0;
    return { send: (d) => { if (count) bytes += d.length; last = Math.max(last, now + rtt / 2 + rnd() * 0.008 + (rnd() < loss ? 0.04 + rtt : 0)); q.push([last, d.slice()]); }, receive: () => (q.length && q[0][0] <= now ? q.shift()![1] : null) };
  };
  truck.kit[Mount.BUMPER] = packUp(Up.HARPOON, tier); (w.workshop = new Workshop(w, [truck.id], purse, (x, z) => m.open!.land.height(x, z), 5)).fit(truck);
  const horde = w.horde ?? (w.horde = new Horde(w, 7)); horde.directorOn = false; horde.clear();
  const seats = [Seat.DRIVER, Seat.GUNNER].map((seat, i) => {
    const up = pipe(), down = pipe(i === 0), land = new Land(), stream = new Stream(open.seed, land, 3, 2);
    const { player } = m.attach({ send: down.send, receive: up.receive }, -1, null);
    w.fleet.enter(player, truck, seat);
    const c = new ClientSession(levelOf('open', undefined, open), land, { send: up.send, receive: down.receive });
    stream.step(40, 40); c.onShift = () => land.origin(c.originX, c.originZ);
    return { c, stream, player, cmd: newCmd() };
  });
  const [ann, gus] = seats, o = { gas: 1, weave: 0, most: 14 };
  let t = 0;
  const run = (secs: number, each?: () => void): void => {
    for (const to = t + secs * 60; t < to; t++) {
      now = t * DT; m.tick();
      const q = ann.c.own, k = ann.cmd;
      if (q) {
        const a = ann.c.trucks[0].axes, z = q[T.Z] + ann.c.originZ * CHUNK + 9 + Math.hypot(q[T.VX], q[T.VZ]) * 0.7, want = Math.atan2(ann.stream.road.x(z) + o.weave * Math.sin(t / 55) - q[T.X] - ann.c.originX * CHUNK, z - q[T.Z] - ann.c.originZ * CHUNK);
        k.mx = Math.max(-1, Math.min(1, (want - Math.atan2(a[6], a[8])) * 4)); k.mz = o.gas < 0 ? -1 : truckSpeed(q) > o.most ? 0 : o.gas;
        k.drive = 16 | (q[T.GEAR] < Gear.FIRST ? Gear.FIRST : q[T.REV] * 9.55 > 3600 && q[T.SHIFT] <= 0 ? Math.min(Gear.TOP, q[T.GEAR] + 1) : q[T.REV] * 9.55 < 1500 && q[T.GEAR] > Gear.FIRST && q[T.SHIFT] <= 0 ? q[T.GEAR] - 1 : q[T.GEAR]);
      }
      for (const s of seats) { s.c.tick(now, s.cmd); s.c.interpolate(1); s.stream.step(s.c.s.z, s.c.s.z); }
      each?.();
    }
  };
  /** One of the dead so far behind the truck and beside its track. */
  const behind = (kind: number, far: number, off = 0) => { const s = truck.s, a = truck.axes, x = s[T.X] - a[6] * far + a[0] * off, z = s[T.Z] - a[8] * far + a[2] * off; return horde.spawn(x, w.floor(x, s[T.Y] + 5, z), z, kind, 0, true)!; };
  /** Gus takes the spear in hand, looks at it and shoots, through his own machine. */
  const shoot = (z: { x: number; y: number; z: number }, up = 1): void => {
    const p = gus.player.s, dx = z.x - p.x, dy = z.y + up - p.y - p.eye, dz = z.z - p.z;
    gus.cmd.slot = 1; gus.cmd.yaw = Math.atan2(dx, dz); gus.cmd.pitch = -Math.atan2(dy, Math.hypot(dx, dz)); gus.cmd.buttons = Btn.FIRE;
  };
  const reel = w.workshop!.harpoons.of(truck.id)[0];
  return { m, w, purse, truck, horde, ann, gus, o, run, behind, shoot, reel, bytes: () => bytes, clear: () => { bytes = 0; } };
}
