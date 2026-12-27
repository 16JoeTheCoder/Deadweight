// The line (rope.ts) and the harpoon that uses it: it breaks where it should, never spikes the driver, and the bots get on with it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collider, box } from '../collide.ts';
import { Btn, Op } from '../contracts.ts';
import { CHUNK } from '../frame.ts';
import { Catch, Spear } from '../harpoon.ts';
import { Horde, ZKind, ZState } from '../horde.ts';
import { Land } from '../land.ts';
import { Match, levelOf } from '../match.ts';
import { ClientSession, type Transport } from '../net.ts';
import { LINES, TOW, feel, haul, newLines, tie, type Body, type LineSpec } from '../rope.ts';
import { Gear, RING, Seat, T, axesOf, newAxes, newDrive, newTruck, speedOf, stepTruck, truckSpeed, type TruckEnv } from '../truck.ts';
import { Stream } from '../stream.ts';
import { DT } from '../tuning.ts';
import { Mount, Up, packUp } from '../upgrades.ts';
import { Workshop } from '../workshop.ts';
import { newCmd } from '../world.ts';

const env: TruckEnv = { col: new Collider([box('concrete', 0, -0.5, 0, 4000, 1, 4000)]), wet: 1, crash() {} };
const SPEC: LineSpec = { spring: 24_000, damp: 1800, give: 20_000, breaks: 45_000, reel: 6, wind: 45, longest: 32 };
/** A truck driven ahead with something on its line for so many seconds; `each` sees every tick. */
function tow(secs: number, mass: number, rub: number, o: { gear?: number; gas?: number; v?: number; side?: number; shift?: number; each?: (s: Float32Array, b: Body, len: number, live: boolean) => void } = {}) {
  const s = newTruck(0, 0.05, 0), a = newAxes(), d = newDrive(), b: Body = { x: o.side ?? 3, y: 0.5, z: -12, vx: 0, vy: 0, vz: 0 }, lines = newLines(), l = lines[0];
  s[T.VZ] = o.v ?? 10; s[T.GEAR] = d.gear = o.gear ?? Gear.FIRST + 1; d.gas = o.gas ?? 0.6;
  tie(l, SPEC, s, axesOf(s, a), RING.x, RING.y, RING.z, b, 7);
  for (let t = 0; t < secs * 60; t++) {
    if (o.shift && t === 60) { s[T.X] += o.shift; b.x += o.shift; }
    stepTruck(s, d, env); axesOf(s, a);
    if (l.live) haul(l, s, a, b, mass);
    const v = Math.hypot(b.vx, b.vz), slow = v > 0 ? Math.max(0, 1 - (rub * 9.8 * DT) / v) : 0;
    b.vx *= slow; b.vz *= slow; b.vy = 0; b.x += b.vx * DT; b.z += b.vz * DT;
    feel(s, lines);
    o.each?.(s, b, l.len, l.live);
  }
  return { s, b, l };
}

test('the same line twice comes out the same, and a moved origin changes nothing', () => {
  const one = tow(8, 400, 0.4), two = tow(8, 400, 0.4), far = tow(8, 400, 0.4, { shift: CHUNK });
  assert.deepEqual(one.b, two.b); assert.deepEqual([...one.s], [...two.s]);
  assert.ok(Math.abs(far.b.x - CHUNK - one.b.x) < 0.02 && Math.abs(far.b.z - one.b.z) < 0.02, `${far.b.x - CHUNK - one.b.x}, ${far.b.z - one.b.z}`);
  // It has been wound in and follows.
  assert.ok(Math.abs(one.l.len - 7) < 0.3 && one.b.vz > 3, `len ${one.l.len}, body at ${one.b.vz}`);
});
test('the drum slips under a hard pull, and with all of the line out it snaps instead of stretching', () => {
  let longest = 0, snapped = false;
  const most = SPEC.longest + SPEC.breaks / SPEC.spring;
  tow(6, Infinity, 0, { gas: 1, v: 25, each: (s, b, _len, live) => { if (live) longest = Math.max(longest, Math.hypot(s[T.X] - b.x, s[T.Z] - b.z)); else snapped = true; } });
  assert.ok(snapped, 'never snapped'); assert.ok(longest > SPEC.longest - 1 && longest < most + 3.5, `${longest} m of ${most}`);
  assert.equal(tow(3, 75, 0.4, { gas: 1, v: 30 }).l.live, true, 'a light one is simply snatched along');
});
test('the truck feels it slowly, turns and leans from it, and is never made faster', () => {
  const s = newTruck(0, 0.05, 0), a = newAxes(), d = newDrive(), lines = newLines(), l = lines[0];
  s[T.VZ] = 15; d.gear = s[T.GEAR] = Gear.N;
  const b: Body = { x: 25, y: 0.5, z: 25, vx: 0, vy: 0, vz: 0 };
  tie(l, { ...SPEC, longest: 5, breaks: 1e9 }, s, axesOf(s, a), RING.x, RING.y, RING.z, b, 5);
  let was = 0, lean = 0, speed = truckSpeed(s), full = 0;
  for (let t = 0; t < 90; t++) {
    // The thing keeps ahead and to the right, as a giant would.
    b.x = s[T.X] + 25; b.z = s[T.Z] + 25;
    haul(l, s, axesOf(s, a), b, Infinity); feel(s, lines);
    const f = Math.hypot(s[T.TOWX], s[T.TOWZ]);
    assert.ok(Math.abs(f - was) <= (TOW.most / TOW.rise) * DT + 0.01); was = f; if (f < TOW.most * 0.99) full = t;
    stepTruck(s, d, env); lean = Math.max(lean, Math.abs(axesOf(s, a)[1]));
    // The spinning wheels give back a little of what a slide took; the line itself never adds.
    assert.ok(truckSpeed(s) < speed + 0.25 && truckSpeed(s) <= 15, `faster: ${speed} to ${truckSpeed(s)}`); speed = Math.min(speed, truckSpeed(s));
  }
  assert.ok(full >= TOW.rise * 60 - 2, `full after ${full} ticks`);
  assert.ok(lean > 0.02 && Math.abs(Math.atan2(a[6], a[8])) > 0.1, `lean ${lean}, yaw ${Math.atan2(a[6], a[8])}`);
  l.live = false; for (let t = 0; t < 40; t++) feel(s, lines);
  assert.equal(s[T.TOWX] + s[T.TOWZ], 0); assert.equal(lines.length, LINES);
});
test('a heavy one holds the truck back', () => {
  const free = tow(14, 75, 0.3, { gas: 1, v: 14, gear: Gear.FIRST + 2 }), heavy = tow(14, 2200, 0.35, { gas: 1, v: 14, gear: Gear.FIRST + 2 });
  assert.ok(speedOf(heavy.s) < speedOf(free.s) - 2 && speedOf(heavy.s) > 3, `${speedOf(heavy.s)} against ${speedOf(free.s)}`);
});

/** Two people in one truck on a line like that: Ann drives down the road, weaving when told, Gus stands at the bed gun. */
function crew(rtt: number, loss: number, tier = 2) {
  const open = { seed: 5, trucks: 1 }, m = new Match({ mode: 'open', rttMs: 0, lossPct: 0, bots: 0, open, rules: {}, tuning: {} }), w = m.world, truck = w.fleet.list[0];
  let seed = 3, now = 0, bytes = 0;
  const rnd = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pipe = (count = false): Transport => {
    const q: [number, Uint8Array][] = []; let last = 0;
    return { send: (d) => { if (count) bytes += d.length; last = Math.max(last, now + rtt / 2 + rnd() * 0.008 + (rnd() < loss ? 0.04 + rtt : 0)); q.push([last, d.slice()]); }, receive: () => (q.length && q[0][0] <= now ? q.shift()![1] : null) };
  };
  truck.kit[Mount.BUMPER] = packUp(Up.HARPOON, tier); (w.workshop = new Workshop(w, [truck.id], { scrap: 0 }, (x, z) => m.open!.land.height(x, z), 5)).fit(truck);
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
  return { m, w, truck, horde, ann, gus, o, run, behind, shoot, reel, bytes: () => bytes, clear: () => { bytes = 0; } };
}

test('the gunner hooks a Trawler by hand, it is wound in and dragged, and the driver is never put right by half a metre at 100 ms and 5% loss', () => {
  const g = crew(0.1, 0.05), { truck, reel, gus, ann } = g;
  g.run(8);
  const z = g.behind(ZKind.TRAWLER, 12, 2); z.hp = 1e9;
  const belt = gus.player.s.ammo0;
  g.run(0.25, () => { if (reel.phase === Spear.READY) g.shoot(z, 1.4); });
  gus.cmd.buttons = 0; g.run(0.6);
  assert.equal(reel.phase, Spear.HELD); assert.equal(reel.what, Catch.ZED); assert.equal(z.state, ZState.ROPED);
  assert.equal(gus.player.s.ammo0, belt, 'the gun on the bed fired as well'); assert.equal(gus.c.s.ammo0, belt);
  ann.c.truckWorst = 0; g.clear(); g.o.weave = 2.5; g.o.most = 20;
  let far = 0, felt = 0, kicks = 0, brake = 0;
  g.run(60, () => {
    g.o.gas = ++brake % 700 > 610 ? -1 : 1;
    if (ann.c.truckWorst > 0.5) { kicks++; ann.c.truckWorst = 0; }
    if (reel.phase === Spear.HELD) { far = Math.max(far, Math.hypot(z.x - truck.s[T.X], z.z - truck.s[T.Z])); felt = Math.max(felt, Math.hypot(truck.s[T.TOWX], truck.s[T.TOWZ])); }
  });
  const rate = g.bytes() / 60 / 1024;
  console.log(`# trawler: ${kicks} corrections over 0.5 m, worst ${ann.c.truckWorst.toFixed(3)} m, ${rate.toFixed(1)} KB/s, felt ${felt.toFixed(0)} N, body up to ${far.toFixed(1)} m away, truck ${truckSpeed(truck.s).toFixed(1)} m/s`);
  assert.equal(reel.phase, Spear.HELD, 'the line did not last'); assert.equal(kicks, 0); assert.ok(rate < 20); assert.ok(felt > 3000);
  const seen = ann.c.reels[truck.id * 2]; assert.equal(seen.phase, Spear.HELD); assert.equal(seen.who, z.slot);
  // From the seat wheel.
  gus.cmd.op = Op.CUT_LINE; g.run(1 / 60); gus.cmd.op = 0; g.run(0.5);
  assert.notEqual(reel.phase, Spear.HELD); assert.notEqual(z.state, ZState.ROPED); g.run(1); assert.equal(truck.s[T.TOWX], 0);
});

/** Straight onto the line, without the shot. */
const hang = (g: ReturnType<typeof crew>, z: { x: number; y: number; z: number }): void => {
  const p = g.gus.player, up = 0.9, ex = p.s.x, ey = p.s.y + p.s.eye, ez = p.s.z, dx = z.x - ex, dz = z.z - ez;
  assert.ok(g.w.workshop!.harpoons.fire(g.truck, p, Math.atan2(dx, dz), -Math.atan2(z.y + up - ey, Math.hypot(dx, dz))));
  g.run(0.4);
};
test('what is dragged mows down the others and pays for posts and wrecks', () => {
  const g = crew(0, 0), { truck, reel, horde, w } = g;
  g.run(9); const z = g.behind(ZKind.YOKE, 9); hang(g, z); assert.equal(reel.phase, Spear.HELD);
  g.run(2);
  // A row of them where it will come past.
  const a = truck.axes, s = truck.s, crowd = [0, 1, 2, 3, 4].map((i) => horde.spawn(z.x + a[6] * (4 + i * 3), z.y, z.z + a[8] * (4 + i * 3), ZKind.RUNNER, 0, true)!), had = z.hp;
  g.run(1.5);
  const down = crowd.filter((o) => !o.live).length;
  assert.ok(down >= 2, `${down} down`); assert.ok(z.hp < had && z.hp > had - 200, `${had} to ${z.hp}`);
  // A raider's truck, empty, stands beside the track: the body goes into its side.
  const o = w.fleet.add(z.x + a[6] * 16, z.y + 0.1, z.z + a[8] * 16, 1.5, 4), whole = z.hp, hull = o.hull;
  g.run(2);
  assert.ok(!z.live || z.hp < whole - 60, `${whole} to ${z.hp}`); assert.ok(o.hull < hull && truckSpeed(o.s) >= 0);
  void s;
});
test('a wreck comes along on the line, a dead catch comes free, and an origin shift moves neither', () => {
  const g = crew(0, 0), { truck, reel, w } = g;
  g.run(6);
  const s = truck.s, a = truck.axes, x = s[T.X] - a[6] * 11, z = s[T.Z] - a[8] * 11, o = w.fleet.add(x, w.floor(x, s[T.Y] + 5, z) + 0.05, z, 0.3, 4);
  o.s[T.VX] = s[T.VX]; o.s[T.VZ] = s[T.VZ];
  hang(g, { x: o.s[T.X], y: o.s[T.Y] - 1, z: o.s[T.Z] });
  assert.equal(reel.what, Catch.TRUCK); const from = o.s[T.Z] + w.originZ * CHUNK, chunk = w.originZ;
  let gap = 0, n = 0; g.run(25, () => {
    if (++n === 700) { const before = o.s[T.Z] - s[T.Z], tow = s[T.TOWZ]; w.shift(w.originX, w.originZ + 4); g.m.open!.land.origin(w.originX, w.originZ); assert.ok(Math.abs(o.s[T.Z] - s[T.Z] - before) < 1e-3 && s[T.TOWZ] === tow); }
    gap = Math.max(gap, Math.hypot(o.s[T.X] - s[T.X], o.s[T.Z] - s[T.Z])); });
  assert.ok(w.originZ > chunk, 'the origin never moved'); assert.equal(reel.phase, Spear.HELD);
  assert.ok(o.s[T.Z] + w.originZ * CHUNK - from > 60 && gap < 36, `came ${o.s[T.Z] + w.originZ * CHUNK - from} m, ${gap} m behind`);
  w.fleet.remove(o); g.run(0.1); assert.notEqual(reel.phase, Spear.HELD);
});
test('a bot at the gun hooks a fused one by itself, and cuts it loose when the truck cannot get away', () => {
  const g = crew(0, 0), { truck, reel, gus } = g;
  gus.player.brain = () => {}; g.run(6); g.o.most = 8; g.run(3);
  const z = g.behind(ZKind.YOKE, 12); g.run(1.5);
  assert.equal(reel.phase, Spear.HELD); z.hp = 1e9;
  // It cannot get away: nailed to the ground.
  const { x, z: at } = z; let t = 0;
  g.o.most = 30; g.run(12, () => { if (reel.phase === Spear.HELD) { t++; truck.s[T.VX] *= 0.9; truck.s[T.VZ] *= 0.9; } });
  assert.ok(t > 30 && t < 600, `held for ${t} ticks`); void x; void at;
});
test('a giant on the line pulls until the line goes, and only slows the truck', () => {
  const g = crew(0, 0), { truck, reel, horde } = g; let hurt = 0;
  g.run(8);
  const leg = { x: 0, y: 0, z: 0 }, s = truck.s, a = truck.axes, place = (): void => { leg.x = s[T.X] - a[6] * 4 + a[0] * 12; leg.y = s[T.Y]; leg.z = s[T.Z] - a[8] * 4 + a[2] * 12; };
  place();
  horde.boss = { struck: (ox, oy, oz, nx, ny, nz, max, cast) => cast(ox, oy, oz, nx, ny, nz, max, leg.x, leg.y - 2, leg.z, leg.x, leg.y + 8, leg.z, 2), hurt: (d) => { hurt += d; }, at: (o) => { Object.assign(o, leg); return true; } };
  hang(g, leg); assert.equal(reel.what, Catch.GIANT);
  let lean = 0, v = truckSpeed(s) + 1; g.o.most = 40;
  g.run(8, () => { lean = Math.max(lean, Math.abs(a[1])); if (reel.phase === Spear.HELD) assert.ok(truckSpeed(s) < v + 3); });
  assert.notEqual(reel.phase, Spear.HELD); assert.ok(hurt > 0 && lean > 0.03, `hurt ${hurt}, lean ${lean}`);
});
