// Magnet looting: who may pull, how far and how fast, where it goes, and that both machines agree on it for few bytes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Btn, seatOf } from '../contracts.ts';
import { CHUNK } from '../frame.ts';
import { PULLING, Pull, canPull, inReach, pullsFor, type Loot } from '../magnet-loot.ts';
import { Seat, T, truckSpeed } from '../truck.ts';
import { Up, packUp } from '../upgrades.ts';
import { crew } from './crew-rig.ts';

test('the bed, the roof and the tow rope may pull; the cab, a cradle, the ground and the dead may not', () => {
  const at = (seat: number, rwho = -1, alive = 1) => canPull({ seat, rwho, alive });
  for (const s of [Seat.GUNNER, Seat.LEFT, Seat.RIGHT, Seat.REAR, Seat.ROOF]) { assert.ok(at(seatOf(1, s)), `${s}`); assert.equal(pullsFor({ seat: seatOf(1, s), rwho: -1 }), 1); }
  assert.ok(!at(seatOf(0, Seat.DRIVER)) && !at(seatOf(0, Seat.PASSENGER)) && !at(seatOf(0, 7)) && !at(0) && !at(0, 3));
  assert.ok(at(0, -2) && at(0, -4) && !at(0, -2, 0)); assert.equal(pullsFor({ seat: 0, rwho: -4 }), 2); assert.equal(pullsFor({ seat: 0, rwho: 0 }), -1);
});
test('twelve metres and sixty degrees off the look', () => {
  const see = (deg: number, d: number) => inReach(0, 0, 0, 0, 0, Math.sin((deg * Math.PI) / 180) * d, 0, Math.cos((deg * Math.PI) / 180) * d);
  assert.ok(see(0, 11.9) && see(58, 11) && see(-58, 3)); assert.ok(!see(0, 12.1) && !see(62, 5) && !see(180, 2));
});

/** Something beside the truck, so far to its right. */
const beside = (g: ReturnType<typeof crew>, kind: number, off = 5): Loot => {
  const s = g.truck.s, a = g.truck.axes, { loot } = g.w.workshop!, x = s[T.X] + a[0] * off, z = s[T.Z] + a[2] * off;
  assert.ok(loot.drop(kind, x, z, true)); return loot.list.find((q) => q.live && q.x === x && q.z === z)!;
};
/** Gus looks at it and holds the key. */
const pull = (g: ReturnType<typeof crew>, q: { x: number; y: number; z: number }): void => { const p = g.gus.player.s; g.gus.cmd.yaw = Math.atan2(q.x - p.x, q.z - p.z); g.gus.cmd.pitch = 0.3; g.gus.cmd.buttons = Btn.MAGNET; };

test('from the bed in passing: scrap to the purse, rounds to the belt, at 100 ms and 5% loss, and his own machine sees it lie, fly and go', () => {
  const g = crew(0.1, 0.05), { truck, gus, w } = g, { loot } = w.workshop!;
  g.run(8); assert.ok(truckSpeed(truck.s) > 8);
  gus.player.s.ammo0 = 10;
  const q = beside(g, Pull.SCRAP), purse = g.purse.scrap, id = loot.list.indexOf(q);
  g.run(0.3); let flew = false, saw = false;
  g.run(1.6, () => { if (q.live) pull(g, q); else gus.cmd.buttons = 0; const c = gus.c.loot[id]; saw ||= c.live && c.by < 0; flew ||= c.live && c.by === gus.player.id; });
  assert.ok(!q.live, 'it never came'); assert.equal(g.purse.scrap, purse + PULLING.scrap); assert.ok(saw && flew, `saw ${saw}, flew ${flew}`); assert.ok(!gus.c.loot[id].live);
  const r = beside(g, Pull.AMMO); g.run(1.6, () => { if (r.live) pull(g, r); });
  assert.ok(!r.live, 'the tin never came'); assert.equal(gus.player.s.ammo0, 10 + PULLING.ammo);
  // The driver has the cage on that key and pulls nothing.
  gus.cmd.buttons = 0; g.run(0.4); const n = beside(g, Pull.SCRAP); g.ann.cmd.yaw = Math.atan2(n.x - g.ann.player.s.x, n.z - g.ann.player.s.z); g.ann.cmd.buttons |= Btn.MAGNET; g.run(0.7);
  assert.ok(n.live && n.by < 0);
});
test('over 60 km/h nothing comes, and what is let go of falls down', () => {
  const g = crew(0, 0), { truck, gus } = g;
  g.o.most = 24; g.run(14); assert.ok(truckSpeed(truck.s) > PULLING.fast, `${truckSpeed(truck.s)}`);
  const q = beside(g, Pull.SCRAP); g.run(0.4, () => pull(g, q)); assert.ok(q.live && q.by < 0);
  g.o.most = 9; g.run(6); gus.cmd.buttons = 0;
  const r = beside(g, Pull.SCRAP, 9); g.run(1, () => { if (r.by < 0) pull(g, r); else { g.w.fleet.leave(gus.player, false, true); } });
  assert.ok(r.live && r.by < 0, 'it hangs in the air');
});
test('a kit of engine parts goes into free hands aboard', () => {
  const g = crew(0, 0), { truck, w, gus } = g, ws = w.workshop!;
  g.run(7); const s = truck.s, a = truck.axes, c = ws.drop(packUp(Up.PARTS, 1), s[T.X] + a[0] * 5, s[T.Z] + a[2] * 5), shop = ws.drop(packUp(Up.PARTS, 1), s[T.X] + a[0] * 4, s[T.Z] + a[2] * 4, 30);
  g.run(0.6, () => pull(g, c)); assert.equal(c.by, gus.player.id); assert.equal(shop.by, -1, 'one with a price came too'); assert.equal(ws.held(gus.player), c);
});
test('beside the road there is something every so often, the same for the same road, off the tarmac, and an origin shift moves nothing', () => {
  const lay = () => { const g = crew(0, 0), seen = new Map<string, number>(); g.o.most = 32; const road = g.ann.stream.road, { loot } = g.w.workshop!; loot.road = (z) => road.x(z);
    g.run(55, () => { for (const q of loot.list) if (q.live && q.by < 0) { const x = q.x + g.w.originX * CHUNK, z = q.z + g.w.originZ * CHUNK; seen.set(`${x.toFixed(1)} ${z.toFixed(1)} ${q.kind}`, road.off(x, z)); } });
    return { seen, z: g.truck.s[T.Z] + g.w.originZ * CHUNK, moved: g.w.originZ }; };
  const one = lay(), two = lay();
  assert.deepEqual([...one.seen.keys()], [...two.seen.keys()]); assert.ok(one.moved > 0, 'the origin never moved');
  console.log(`# ${one.seen.size} pieces in ${one.z.toFixed(0)} m`);
  assert.ok(one.seen.size > one.z / 120 && one.seen.size < one.z / 25, `${one.seen.size} in ${one.z} m`);
  for (const [k, off] of one.seen) assert.ok(off > 5 && off < 12, `${k} lies ${off} m from the middle`);
});
test('few bytes: what lies still costs next to nothing', () => {
  const g = crew(0.1, 0.05); g.run(6); g.clear(); g.run(8); const bare = g.bytes();
  for (let i = 0; i < 12; i++) beside(g, i % 3 ? Pull.SCRAP : Pull.AMMO, 6 + i); g.run(1); g.clear(); g.run(8); const full = g.bytes();
  console.log(`# ${((full - bare) / 8 / 1024).toFixed(2)} KB/s more with 12 lying about, ${(full / 8 / 1024).toFixed(1)} in all`);
  assert.ok(full - bare < 8 * 700, `${(full - bare) / 8} bytes a second`);
});
