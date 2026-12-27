// Slice 19, Stage 3: the Howler, whose scream brings the dead to the truck, and the Tailgater, which hangs on the tailgate and drags.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { box, type Level } from '../collide.ts';
import { Btn, Ev, LimbBit, Rope, placeOf } from '../contracts.ts';
import { CHUNK } from '../frame.ts';
import { ABOM_DEFS, CLING_SLOTS, HOWL, Horde, TAIL, TAILGATE, ZKind, ZOMBIE_CAP, ZState, isAbom, type Zombie } from '../horde.ts';
import { Land } from '../land.ts';
import { Match, levelOf } from '../match.ts';
import { ClientSession, type Transport } from '../net.ts';
import { newNoiseOut } from '../noise.ts';
import { Open } from '../open.ts';
import { Stream } from '../stream.ts';
import { isTowed } from '../tow.ts';
import { Gear, LEDGE, Seat, T, TAILED, truckSpeed } from '../truck.ts';
import { DT } from '../tuning.ts';
import { Rig } from '../workshop.ts';
import { World, newCmd, type Player } from '../world.ts';

const field: Level = { brushes: [box('concrete', 0, -0.5, 900, 400, 1, 2400)], anchors: [], spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] };
/** A truck held at a speed up the field; below 0 it is left to itself. */
function yard(speed: number, seed = 3) {
  const w = new World(field); w.edge = 4000;
  const h = w.horde = new Horde(w, seed); h.directorOn = false;
  const v = w.fleet.add(0, 0, 0, 0), c = newCmd(), at = { speed }, rig: [number, number][] = [], told = w.event.bind(w);
  w.event = ((...a: Parameters<typeof told>) => { if (a[0] === Ev.RIG) rig.push([a[3], a[4]]); return told(...a); }) as typeof w.event;
  const sit = (seat: number): Player => { const p = w.add(0, { x: 4, y: 0, z: 0, yaw: 0 }); assert.ok(w.fleet.enter(p, v, seat)); return p; };
  const step = (n: number, who?: Player, each?: (i: number) => void): void => {
    for (let i = 0; i < n; i++) { if (at.speed >= 0) { v.s[T.VZ] = at.speed; v.s[T.VX] = 0; } each?.(i); if (who) w.stepPlayer(who, c, 0); w.step(); }
  };
  const hang = (): Zombie => { h.hang(v, TAIL); return h.list.find((z) => z.live && z.kind === ZKind.TAILGATER)!; };
  return { w, h, v, c, at, rig, sit, step, hang };
}
/** Up at high turns, down at low ones. */
const gears = (s: ArrayLike<number>): number => 16 | (s[T.GEAR] < Gear.FIRST ? Gear.FIRST : s[T.SHIFT] > 0 ? s[T.GEAR] : s[T.REV] * 9.55 > 3600 ? Math.min(Gear.TOP, s[T.GEAR] + 1) : s[T.REV] * 9.55 < 1700 ? Math.max(Gear.FIRST, s[T.GEAR] - 1) : s[T.GEAR]);

test('the list of the fused, what they cost, and the cap of the dead', () => {
  assert.deepEqual([...Array(16).keys()].filter(isAbom), [ZKind.YOKE, ZKind.TRAWLER, ZKind.LANDSLIDE, ZKind.HOWLER, ZKind.TAILGATER]);
  for (const k of [ZKind.HOWLER, ZKind.TAILGATER]) { const d = ABOM_DEFS[k]; assert.equal(d.slotCost, 4); assert.ok(d.unlockShortS > ABOM_DEFS[ZKind.YOKE].unlockShortS && d.unlockShortS < ABOM_DEFS[ZKind.LANDSLIDE].unlockShortS); assert.ok(d.unlockLongS > ABOM_DEFS[ZKind.YOKE].unlockLongS && d.unlockLongS < ABOM_DEFS[ZKind.LANDSLIDE].unlockLongS); }
  assert.equal(ZOMBIE_CAP, 60);
  const { h } = yard(0); h.spawn(0, 0, 60, ZKind.HOWLER); h.spawn(9, 0, 60, ZKind.TAILGATER); assert.equal(h.weight, 8, 'four places each');
});

test('two runners fuse into them too once it is late enough, one Howler at most; the director sends one ahead of a moving truck', () => {
  const made = (seconds: number): Set<number> => {
    const kinds = new Set<number>();
    for (let seed = 1; seed < 30; seed++) {
      const q = yard(0, seed); q.h.runSeconds = seconds; const a = q.h.spawn(0, 0, -20, ZKind.RUNNER)!, b = q.h.spawn(0.6, 0, -20, ZKind.RUNNER)!;
      a.state = b.state = ZState.FUSE; a.fuseWith = b.slot; b.fuseWith = a.slot; (q.h as unknown as { completeFusion(z: Zombie): void }).completeFusion(a);
      for (const z of q.h.list) if (z.live && isAbom(z.kind)) kinds.add(z.kind);
    }
    return kinds;
  };
  assert.deepEqual([...made(700)], [ZKind.YOKE]); assert.deepEqual([...made(1000)].sort((a, b) => a - b), [ZKind.YOKE, ZKind.HOWLER, ZKind.TAILGATER]);
  const q = yard(16); q.sit(Seat.DRIVER); q.h.directorOn = true; q.h.runSeconds = 1000; const seen = new Set<number>(); let most = 0;
  q.step(60 * 200, undefined, () => { let n = 0; for (const z of q.h.list) if (z.live && z.kind >= ZKind.HOWLER) { n++; seen.add(z.kind); if (Math.hypot(z.x - q.v.s[T.X], z.z - q.v.s[T.Z]) > 160) z.live = false; } most = Math.max(most, n); if (q.v.s[T.Z] > 900) { q.v.s[T.Z] -= 900; for (const z of q.h.list) z.z -= 900; } });
  assert.ok(seen.has(ZKind.HOWLER) && seen.has(ZKind.TAILGATER), `${[...seen]}`); assert.equal(most, 1, 'never two');
});

test('the Howler keeps its distance, swells, screams about every nine seconds, and the dead come to the truck', () => {
  const q = yard(0); q.sit(Seat.DRIVER); const z = q.h.spawn(0, 0, 60, ZKind.HOWLER, 0, true)!; let least = 1e9, swell = 0;
  // One asleep far off, on the other side of the truck: too far to hear the truck itself.
  const far = q.h.spawn(0, 0, -95, ZKind.RUNNER)!; far.asleep = true; const from = Math.abs(far.z);
  q.step(60 * 24, undefined, (i) => { const d = Math.hypot(z.x - q.v.s[T.X], z.z - q.v.s[T.Z]); if (i > 600) least = Math.min(least, d); if (z.state === ZState.SWELL) swell++; });
  const screams = q.rig.filter(([k, v]) => k === Rig.HOWL && v === 1).length;
  assert.ok(screams >= 2 && screams <= 3, `${screams} screams in 24 s`); assert.ok(Math.abs(swell / 60 - HOWL.swell * q.rig.filter(([k, v]) => k === Rig.HOWL && v === 0).length) < 0.15, 'each with its warning');
  assert.ok(least >= HOWL.near - 1, `came to ${least.toFixed(1)} m`); assert.ok(!far.live || Math.hypot(far.x, far.z) < from - 20, `the sleeper is ${Math.hypot(far.x, far.z).toFixed(0)} m off`);
  const near = q.h.spawn(0, 0, 8, ZKind.HOWLER, 0, true)!; near.timer = 0; q.step(60 * 4); assert.ok(near.z > 16, `it backs off: ${near.z.toFixed(1)}`);
});

test('its noise stays on the truck for five seconds and then dies away; without a truck it lands on the nearest robot', () => {
  const q = yard(14); q.sit(Seat.DRIVER); const z = q.h.spawn(0, 0, 40, ZKind.HOWLER, 0, true)!; z.state = ZState.SWELL; z.timer = HOWL.swell;
  q.step(1); z.live = false; const loud = (): number => q.w.noiseField.truckLevel[q.v.id], quiet = yard(14); quiet.sit(Seat.DRIVER);
  q.step(60 * 4); quiet.step(60 * 4); const during = loud(), plain = quiet.w.noiseField.truckLevel[quiet.v.id];
  q.step(60 * 6); quiet.step(60 * 6); assert.ok(during > plain + 20, `${during} against ${plain}`); assert.ok(loud() < during - 15, `${loud()} after`);
  const f = new World(field), h = f.horde = new Horde(f, 3); h.directorOn = false; const p = f.add(0, { x: 0, y: 0, z: 0, yaw: 0 }), y = h.spawn(0, 0, 25, ZKind.HOWLER, 0, true)!; y.state = ZState.SWELL; y.timer = HOWL.swell;
  for (let i = 0; i < 30; i++) f.step(); const o = f.noiseField.query(p.s.x + 3, p.s.z, newNoiseOut()); assert.ok(o.heard, 'something is heard'); assert.ok(Math.hypot(o.x - p.s.x, o.z - p.s.z) < 4, 'and it is where the robot is');
});

test('a shot in the swollen throat stops the scream and it reels; a shot in the leg does not', () => {
  for (const throat of [true, false]) {
    const q = yard(0); q.sit(Seat.DRIVER); const z = q.h.spawn(0, 0, 25, ZKind.HOWLER, 0, true)!; z.timer = HOWL.every; q.step(2); assert.equal(z.state, ZState.SWELL);
    q.step(20); q.h.hurtZombie(z, 20, throat ? LimbBit.TORSO : LimbBit.LEG_L, 0, throat); assert.equal(z.state, throat ? ZState.STAGGER : ZState.SWELL);
    q.step(90); assert.equal(q.rig.some(([k, v]) => k === Rig.HOWL && v === 1), !throat); assert.equal(q.rig.some(([k, v]) => k === Rig.HOWL && v === 2), throat);
  }
  const { w, h } = yard(0), z = h.spawn(20, 0, 30, ZKind.HOWLER, Math.PI, true)!; let shots = 0;
  // A real bullet from in front finds the throat; a few in it are the end of it.
  w.step(); const d = ABOM_DEFS[ZKind.HOWLER], hit = (h as unknown as { hit: { z: Zombie | null; weak: boolean } }).hit; assert.ok(h.struck(20, z.y + d.weakY, 10, 0, 0, 30, 0) < 1 && hit.z === z && hit.weak, 'the throat is where the sac is');
  while (z.live && shots < 20) { h.hurtZombie(z, 34, LimbBit.TORSO, 0, true); shots++; } assert.ok(shots <= 8, `${shots} rifle hits in the throat`);
});

test('the Tailgater takes hold below 65 km/h and not above, one to a truck', () => {
  for (const [speed, takes] of [[14, true], [17.5, true], [18.6, false], [24, false]] as const) {
    const q = yard(speed); q.sit(Seat.DRIVER); const z = q.h.spawn(4, 0, 24, ZKind.TAILGATER, 0, true)!, two = q.h.spawn(-4, 0, 26, ZKind.TAILGATER, 0, true)!;
    let held = 0; q.step(60 * 14, undefined, () => { held = Math.max(held, q.h.list.filter((o) => o.live && o.state === ZState.CLING && o.clingSlot === TAIL).length); });
    assert.equal(held, takes ? 1 : 0, `${speed} m/s, ${z.state} ${two.state} at ${(z.z - q.v.s[T.Z]).toFixed(1)}`); assert.equal(q.v.s[T.TAIL], held);
  }
});

test('it drags with a set force: slower to gather speed and slower at the top, but never held fast', () => {
  const run = (tail: boolean): number[] => {
    const q = yard(-1), d = q.sit(Seat.DRIVER); if (tail) { q.step(1); q.hang(); } const s = q.v.s, out: number[] = []; s[T.FUEL] = 1;
    for (let i = 0; i < 60 * 30; i++) { for (const z of q.h.list) if (z.live) z.weakHp = 1e9; q.c.mz = 1; q.c.drive = gears(s); q.step(1, d); if (i % 300 === 299) out.push(truckSpeed(s)); }
    return out;
  };
  const free = run(false), held = run(true), top = held.at(-1)!;
  assert.ok(top > 4 && top < free.at(-1)! * 0.75, `free ${free.map((v) => v.toFixed(1))}, held ${held.map((v) => v.toFixed(1))}`);
  // Rolling free from one speed, the difference is the force itself.
  const roll = (tail: boolean): number => { const q = yard(14); if (tail) { q.step(1); q.hang(); } q.step(20); q.at.speed = -1; const was = truckSpeed(q.v.s); q.step(30); return (was - truckSpeed(q.v.s)) * 2; };
  const force = (roll(true) - roll(false)) * (2650 + TAILED.mass); assert.ok(Math.abs(force - TAILED.force) < TAILED.force * 0.25, `${force.toFixed(0)} N against ${TAILED.force}`);
});

test('a hard turn shakes it off, a gentle one does not; so do enough bullets; then it rests before it tries again', () => {
  for (const [g, off] of [[0.35, false], [0.9, true]] as const) {
    const q = yard(15), z = q.hang(); q.step(20); const pull = (n: number): void => { for (let i = 0; i < n; i++) { q.v.s[T.VX] = g * 9.81 * DT * (i + 1); q.v.s[T.VZ] = 15; q.w.step(); } };
    pull(50); assert.equal(z.state !== ZState.CLING, off, `${g} g`); assert.equal(q.v.s[T.TAIL], off ? 0 : 1);
  }
  const q = yard(15), z = q.hang(); q.step(5); let n = 0; while (z.state === ZState.CLING && n < 30) { q.h.hurtZombie(z, 34, LimbBit.TORSO, 0, false); n++; }
  assert.ok(n >= 10 && n <= 15 && z.live, `${n} hits, ${z.hp} left`); q.step(1); assert.equal(q.v.s[T.TAIL], 0); q.step(60 * 2); assert.ok(z.blindCd > 4, 'it rests');
  const k = yard(15), y = k.hang(); let m = 0; while (y.state === ZState.CLING && m < 30) { k.h.hurtZombie(y, 34, LimbBit.TORSO, 0, true); m++; } assert.ok(m < n, 'the knot on its back is quicker');
});

test('it has the tailgate to itself: the dead there, whoever is on the ring and on the ledge are thrown off, and nobody hooks on', () => {
  const q = yard(12), crew = [Seat.REAR, Seat.LEFT, Seat.RIGHT, Seat.GUNNER].map(q.sit), p = q.w.add(0, { x: 0, y: 0, z: -4.5, yaw: 0 }), o = q.w.add(0, { x: 0, y: 0, z: -12, yaw: 0 }); q.w.fleet.board(p, q.v.id); assert.equal(placeOf(p.s.seat), LEDGE); q.h.hang(q.v, 0); q.h.hang(q.v, 5); q.step(5);
  const r = q.w.fleet.tow(q.v.id, 0, o)!; q.c.yaw = Math.atan2(r.x - o.s.x, r.z - o.s.z); q.c.pitch = Math.atan2(o.s.y + o.s.eye - r.y, Math.hypot(r.x - o.s.x, r.z - o.s.z)); q.c.buttons = Btn.GRAPPLE; q.step(1, o); q.c.buttons = 0; q.step(40, o);
  assert.ok(isTowed(o.s.rwho) && o.s.rope === Rope.ATTACHED, 'in tow'); assert.ok(p.s.seat);
  const z = q.hang(); q.step(2, o);
  assert.equal(p.s.seat, 0, 'off the ledge'); assert.ok(crew.every((y) => y.s.seat), 'those in the bed stay'); assert.ok(!isTowed(o.s.rwho), 'off the ring'); assert.equal(q.w.fleet.tow(q.v.id, 0, o), null, 'no ring to hook');
  assert.deepEqual(q.h.list.filter((y) => y.live && y.state === ZState.CLING).map((y) => y.clingSlot).sort(), [TAIL, 5].sort(), 'the one on the side stays');
  for (let i = 0; i < 12; i++) { const y = q.h.spawn(q.v.s[T.X], 0, q.v.s[T.Z] - 3.6, ZKind.RUNNER)!; y.asleep = false; } q.at.speed = 3; q.step(60);
  assert.ok(!q.h.list.some((y) => y.live && y.state === ZState.CLING && y.clingSlot < 3), 'nobody beside it');
  z.live = false; q.step(1); assert.ok(q.w.fleet.tow(q.v.id, 0, o), 'the ring is free again'); assert.equal(CLING_SLOTS.length, TAIL + 1);
});

test('a truck runs one over: it is badly hurt and thrown down, not dead', () => {
  for (const kind of [ZKind.HOWLER, ZKind.TAILGATER]) { const q = yard(24); q.sit(Seat.DRIVER); q.step(60); const z = q.h.spawn(0, 0, q.v.s[T.Z] + 8, kind, 0, true)!; const was = z.hp; let down = false; q.step(180, undefined, () => { down ||= z.state === ZState.STAGGER; }); assert.ok(z.live && down && z.hp === was - 240, `${kind}: ${z.hp} of ${was}`); }
});

test('a crew of machines shoots the Howler first and gets rid of a Tailgater without leaving the road', () => {
  const spec = { seed: 9, trucks: 1, length: 'short' as const, trip: true, dead: true, track: 'desert' as const }, land = new Land(), w = new World(levelOf('open', undefined, spec), land), open = new Open(w, land, spec), h = w.horde!, v = w.fleet.list[0]; h.directorOn = false;
  const run = (n: number, each?: (i: number) => boolean): number => { for (let i = 0; i < n; i++) { open.tick(); w.step(); if (each?.(i)) return i / 60; } return n / 60; };
  run(60 * 30); assert.ok(truckSpeed(v.s) > 10, `under way: ${truckSpeed(v.s)}`);
  h.clear(); h.hang(v, TAIL); let off = 0; const road = open.stream.road;
  const free = run(60 * 15, () => { off = Math.max(off, Math.abs(v.s[T.X] + w.originX * CHUNK - road.x(v.s[T.Z] + w.originZ * CHUNK))); return v.s[T.TAIL] === 0; }); assert.ok(free > 0.4 && free < 8, `free after ${free.toFixed(1)} s`); assert.ok(off < 7, `${off.toFixed(1)} m off the middle`);
  h.clear(); const a = v.axes, x = v.s[T.X] + a[6] * 40, z = v.s[T.Z] + a[8] * 40, big = h.spawn(x + a[0] * 14, v.s[T.Y], z + a[2] * 14, ZKind.HOWLER, 0, true)!, was = big.hp, pack: Zombie[] = [];
  for (let k = 0; k < 8; k++) pack.push(h.spawn(x + a[0] * (k * 2 - 8), v.s[T.Y], z + a[2] * (k * 2 - 8), ZKind.RUNNER)!);
  run(60 * 3); assert.ok(!big.live || big.kind !== ZKind.HOWLER || big.hp < was * 0.5, `${big.hp} of ${was} left`);
});

test('the same seed gives the same fight', () => {
  const run = (): string => { const q = yard(15, 9); q.sit(Seat.DRIVER); q.h.directorOn = true; q.h.runSeconds = 1200; q.step(60 * 40, undefined, (i) => { if (i === 60) { q.h.spawn(5, 0, q.v.s[T.Z] + 40, ZKind.HOWLER, 0, true); q.h.spawn(-5, 0, q.v.s[T.Z] + 30, ZKind.TAILGATER, 0, true); } }); return q.h.list.filter((z) => z.live).map((z) => `${z.kind} ${z.state} ${z.x.toFixed(5)} ${z.z.toFixed(5)} ${z.hp}`).join('|') + q.v.s[T.TAIL]; };
  const a = run(); assert.ok(a.length > 40); assert.equal(run(), a);
});

test('driving with one on the tailgate at 100 ms and 5% loss: the truck never jumps', (t) => {
  const open = { seed: 5, trucks: 1 }, rtt = 0.1, loss = 0.05, m = new Match({ mode: 'open', rttMs: 0, lossPct: 0, bots: 0, open, rules: {}, tuning: {} }), truck = m.world.fleet.list[0]; let seed = 3, now = 0;
  const h = m.world.horde ??= new Horde(m.world, 7); h.directorOn = false;
  const rnd = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pipe = (): Transport => { const q: [number, Uint8Array][] = []; let last = 0; return { send: (d) => { last = Math.max(last, now + rtt / 2 + rnd() * 0.008 + (rnd() < loss ? 0.04 + rtt : 0)); q.push([last, d.slice()]); }, receive: () => (q.length && q[0][0] <= now ? q.shift()![1] : null) }; };
  const up = pipe(), down = pipe(), land = new Land(), stream = new Stream(open.seed, land, 3, 2), who = m.attach({ send: down.send, receive: up.receive }, -1, null).player; m.world.fleet.enter(who, truck, 0);
  const c = new ClientSession(levelOf('open', undefined, open), land, { send: up.send, receive: down.receive }), k = newCmd(); stream.step(40, 40); c.onShift = () => land.origin(c.originX, c.originZ);
  let worst = 0, held = 0, agree = 0, grabs = 0, was = 0;
  for (let i = 0; i < 60 * 40; i++) {
    now = i * DT; m.tick(); const o = c.own;
    // On, a good while of dragging, off, and on again.
    if (i > 500 && i % 420 === 80) h.hang(truck, TAIL); if (i > 500 && i % 420 === 380) for (const z of h.list) if (z.live) { z.live = false; } else if (z.live) z.weakHp = 1e9;
    if (o && i > 330) {
      const a = c.trucks[0].axes, z = o[T.Z] + c.originZ * CHUNK + 9 + Math.hypot(o[T.VX], o[T.VZ]) * 0.7, want = Math.atan2(stream.road.x(z) - o[T.X] - c.originX * CHUNK, z - o[T.Z] - c.originZ * CHUNK);
      k.mx = Math.max(-1, Math.min(1, (want - Math.atan2(a[6], a[8])) * 4)); k.mz = 1; k.drive = gears(o);
    }
    c.tick(now, k); c.interpolate(1); stream.step(c.s.z, c.s.z);
    if (truck.s[T.TAIL]) { held++; if (c.trucks[0].tailed) agree++; if (!was) grabs++; } was = truck.s[T.TAIL];
    if (i > 420) worst = Math.max(worst, c.truckWorst); c.truckWorst = 0;
  }
  t.diagnostic(`held ${(held / 60).toFixed(0)} s in ${grabs} grabs, worst correction ${worst.toFixed(3)} m, ${truckSpeed(truck.s).toFixed(1)} m/s`);
  assert.ok(held > 60 * 12 && grabs >= 3, `held ${held}`); assert.ok(agree > held * 0.9, `the driver's machine knew ${agree} of ${held}`); assert.ok(worst < 0.5, `${worst.toFixed(2)} m`);
});
