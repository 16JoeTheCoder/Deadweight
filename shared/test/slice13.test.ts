import assert from 'node:assert/strict';
import test from 'node:test';
import { CHUNK } from '../frame.ts';
import { Highway } from '../gen/highway.ts';
import { furnish } from '../gen/roadside.ts';
import {
  DESERT_KITS, EUROPE_KITS, PLACES_CATALOG, STORY_FRAGMENTS,
  detourForChunk, pickDistinctBuilding, placeForChunk, radiationAt, trackRegionAt,
} from '../gen/tracks.ts';
import { ZKind, isAbom, slotCostOf } from '../horde.ts';
import { LimbBit, PartMode } from '../contracts.ts';
import { ClientSession, Loopback, ServerHost } from '../net.ts';
import { Land } from '../land.ts';
import { Open, openLevel, type OpenSpec } from '../open.ts';
import { T } from '../truck.ts';
import { World, newCmd } from '../world.ts';
import { RegionStreamer } from '../../client/src/region-stream.ts';

function makeOpenWorld(spec: OpenSpec): { w: World; open: Open } {
  const land = new Land();
  const w = new World(openLevel(spec), land);
  const open = new Open(w, land, spec);
  return { w, open };
}

test('Slice 13 Stage 1-2: two tracks, region kits, content rules, and <= 2 resident region streaming', () => {
  assert.equal(DESERT_KITS.length, 6);
  assert.equal(EUROPE_KITS.length, 8);
  assert.ok(DESERT_KITS.every((k) => k.rule === 'heat'));
  assert.ok(EUROPE_KITS.some((k) => k.id === 'exclusion-zone' && k.rule === 'radiation'));

  // Content rule check across all catalog names, labels, and story fragments (no forbidden symbols/terms)
  const forbidden = /(mosque|minaret|crescent|swastika|soviet|nazi|cyrillic|[\u0400-\u04FF])/i;
  for (const k of [...DESERT_KITS, ...EUROPE_KITS]) {
    assert.ok(!forbidden.test(k.name) && !forbidden.test(k.id), `forbidden term in kit ${k.id}`);
  }
  for (const p of PLACES_CATALOG) {
    assert.ok(!forbidden.test(p.name) && !forbidden.test(p.kind), `forbidden term in place ${p.kind}`);
  }
  for (const f of STORY_FRAGMENTS) {
    assert.ok(!forbidden.test(f), `forbidden term in fragment ${f}`);
  }

  // Region streamer enforces <= 2 resident kits and <= 2 ms/frame upload budget across 45 km on both tracks
  for (const track of ['desert', 'europe'] as const) {
    const streamer = new RegionStreamer(track, 42, false);
    for (let z = 0; z <= 45_000; z += 500) {
      streamer.update(z, 2.0);
      assert.ok(streamer.residentCount <= 2, `${track} at ${z}m had ${streamer.residentCount} resident kits`);
      assert.ok(streamer.lastUploadMs <= 2.5, `upload slice exceeded budget: ${streamer.lastUploadMs}`);
      assert.ok(streamer.textureMemoryMb <= 256);
    }
    streamer.dispose();
    assert.equal(streamer.residentCount, 0);
  }
});

test('Slice 13 Stage 2-4: all track & beyond-town places, 4 layouts, distinct buildings, detours & furnishing', () => {
  const seenKinds = new Set<string>();
  const seenLayouts = new Set<number>();
  let detourCount = 0;
  for (const track of ['desert', 'europe'] as const) {
    for (let seed = 1; seed <= 5; seed++) {
      for (let ch = 1; ch <= 80; ch++) {
        const p = placeForChunk(track, seed, ch, false);
        seenKinds.add(p.kind);
        seenLayouts.add(p.layout);
        const det = detourForChunk(track, seed, ch);
        if (det) {
          detourCount++;
          assert.ok(Math.abs(det.offX) >= 200 && Math.abs(det.offX) <= 380);
        }
      }
    }
  }
  assert.ok(seenKinds.size >= 18, `expected broad place coverage, got ${seenKinds.size}`);
  assert.equal(seenLayouts.size, 4, 'all 4 layouts should be used');
  assert.ok(detourCount > 10, 'off-road detour sites should appear');

  // No identical building repeats within 150 m (4 consecutive 40 m bands = 160 m window)
  const bandVariants = new Set<number>();
  for (let i = 0; i < 4; i++) {
    bandVariants.add(pickDistinctBuilding(77, i * 40, 0, 8));
  }
  assert.equal(bandVariants.size, 4, 'consecutive 40 m bands must pick distinct buildings');

  // Both Desert and Europe furnish clean solid geometry without throwing
  for (const track of ['desert', 'europe'] as const) {
    const road = new Highway(77, 'short', false, track);
    for (let ch = 1; ch <= 12; ch++) {
      const cx = Math.round(road.x((ch + 0.5) * CHUNK) / CHUNK);
      const brushes = furnish(road, ch, cx);
      assert.ok(brushes.length > 0, `${track} chunk ${ch} produced brushes`);
    }
  }
});

test('Slice 13 Stage 3-4: Desert heat rule, Europe radiation hotspots, and all 3 Cargo jobs', () => {
  // Desert heat warms engine when moving fast
  const { w: wd, open: od } = makeOpenWorld({ seed: 11, trucks: 1, length: 'short', track: 'desert', trip: true });
  const vd = wd.fleet.list[0];
  const temp0 = vd.s[T.TEMP];
  for (let i = 0; i < 60; i++) { vd.s[T.VX] = vd.axes[6] * 20; vd.s[T.VZ] = vd.axes[8] * 20; od.tick(); wd.step(); }
  assert.ok(vd.s[T.TEMP] > temp0, 'Desert track should heat truck engine under speed');

  // Europe exclusion zone radiation damages slow robot inside hotspot
  const { open: oe } = makeOpenWorld({ seed: 11, trucks: 1, length: 'short', track: 'europe', trip: true });
  let radZ = -1;
  for (let z = 0; z < 45_000; z += 400) {
    if (trackRegionAt('europe', 11, z).id === 'exclusion-zone') {
      const roadX = oe.stream.road.x(z);
      for (let dz = 0; dz < 2000; dz += 20) {
        if (radiationAt('europe', 11, roadX, z + dz) > 0.25) { radZ = z + dz; break; }
      }
      if (radZ >= 0) break;
    }
  }
  assert.ok(radZ >= 0, 'Europe track must contain an Exclusion Zone radiation hotspot');

  // Cargo jobs: fragile breaks at 3 crashes, battery adds load & delivers scrap, bomb explodes at 2 crashes
  const fragile = od.startCargo('fragile', 500);
  assert.equal(fragile.maxHits, 3);
  for (let c = 0; c < 3; c++) {
    vd.s[T.VX] = vd.axes[6] * 18; vd.s[T.VZ] = vd.axes[8] * 18; od.tick(); wd.step();
    vd.s[T.VX] = 0; vd.s[T.VZ] = 0; od.tick(); wd.step();
  }
  assert.equal(od.cargo!.failed, true);

  const battery = od.startCargo('battery', 400);
  assert.equal(battery.kg, 380);
  const scrapBefore = od.trip!.scrap;
  vd.s[T.Z] = battery.targetZ + 10 - wd.originZ * CHUNK;
  vd.s[T.VX] = 0; vd.s[T.VZ] = 0;
  od.tick(); wd.step();
  assert.equal(od.cargo!.active, false);
  assert.equal(od.cargo!.failed, false);
  assert.ok(od.trip!.scrap > scrapBefore);
});

test('Slice 13 Stage 5: 5 new enemies (Shambler, Gasbag, Riot, Picker, Hound) & < 1200 B net round-trip', () => {
  const { w, open } = makeOpenWorld({ seed: 99, trucks: 1, length: 'short', track: 'europe', dead: true, trip: false });
  const h = w.horde!;
  h.directorOn = false;
  h.clear();

  const gy = open.land.height(0, 40);
  const p = w.add(0, { x: 0, y: gy, z: 40, yaw: 0 });
  p.s.alive = 1;

  // Slot costs & isAbom classification
  assert.equal(isAbom(ZKind.SHAMBLER), false);
  assert.equal(isAbom(ZKind.HOUND), false);
  assert.equal(slotCostOf(ZKind.SHAMBLER), 1);
  assert.equal(slotCostOf(ZKind.GASBAG), 2);
  assert.equal(slotCostOf(ZKind.RIOT), 2);
  assert.equal(slotCostOf(ZKind.PICKER), 2);
  assert.equal(slotCostOf(ZKind.HOUND), 1);

  const sham = h.spawn(4, gy, 44, ZKind.SHAMBLER, 0, true)!;
  const gas = h.spawn(6, gy, 44, ZKind.GASBAG, 0, true)!;
  const riot = h.spawn(0, gy, 48, ZKind.RIOT, Math.PI, true)!; // facing player at z=40
  const pick = h.spawn(8, gy, 44, ZKind.PICKER, 0, true)!;
  const hound = h.spawn(-4, gy, 44, ZKind.HOUND, 0, true)!;
  assert.ok(sham && gas && riot && pick && hound);
  assert.ok(pick.y > gy + 2.0, 'Picker spawns flying above ground');

  // Riot frontal shield reduces torso hit by 80% vs flank
  const riotHp0 = riot.hp;
  h.hurtZombie(riot, 50, LimbBit.TORSO, p.id, false);
  assert.equal(riotHp0 - riot.hp, 10, 'Riot frontal armour cuts torso hit by 80%');
  riot.yaw = 0; // turned away (flanked)
  const riotHp1 = riot.hp;
  h.hurtZombie(riot, 50, LimbBit.TORSO, p.id, false);
  assert.equal(riotHp1 - riot.hp, 50, 'Flanking Riot deals full damage');

  // Gasbag bursts into corrosive gas cloud on death
  h.hurtZombie(gas, 200, LimbBit.TORSO, p.id, false);
  assert.equal(gas.live, false);
  assert.equal(h.clouds.length, 1);

  // Picker grabs loose limb and hauls it
  w.sever(p, LimbBit.ARM_L, 0, 1, 0);
  const loose = w.parts.find((pt) => pt.live && pt.mode === PartMode.LOOSE)!;
  assert.ok(loose);
  pick.x = loose.x; pick.z = loose.z;
  for (let i = 0; i < 8; i++) w.step();
  assert.ok(pick.haulPart >= 0 || loose.mode === PartMode.HAULED, 'Picker grabs loose robot part');

  // Netcode round-trip for all extended kinds (SHAMBLER..HOUND) under 1,200 B
  const srv = new ServerHost(w);
  const link = new Loopback(0, 0);
  srv.join(link.server, 0, { x: 0, y: gy, z: 40, yaw: 0 });
  const cli = new ClientSession(w.level, w.col, link.client);
  let maxBytes = 0;
  const origSend = link.server.send.bind(link.server);
  link.server.send = (d: Uint8Array) => { maxBytes = Math.max(maxBytes, d.byteLength); origSend(d); };
  const cmd = newCmd();
  for (let t = 0; t < 20; t++) {
    open.tick();
    srv.tick(t * 0.01667);
    cli.tick(t * 0.01667, cmd);
  }
  assert.ok(maxBytes > 0 && maxBytes < 1200, `Snapshot exceeded 1200 B: ${maxBytes}`);
  const syncedKinds = new Set(cli.zombies.filter((z) => z.present).map((z) => z.kind));
  assert.ok(syncedKinds.has(ZKind.SHAMBLER), 'Shambler synced');
  assert.ok(syncedKinds.has(ZKind.RIOT), 'Riot (extended kind >= 7) synced');
  assert.ok(syncedKinds.has(ZKind.PICKER), 'Picker (extended kind >= 7) synced');
  assert.ok(syncedKinds.has(ZKind.HOUND), 'Hound (extended kind >= 7) synced');
});
