// What stands along the open road between one town and the next: poles with their wires, stones, dead trees, wrecks on the shoulder,
// plus seeded stops (towns with no rim so trucks drive right through, fuel stations, traders, roadblocks, raider camps, wrecks,
// home base gate, and out-of-date blocked forks). All solid, deterministic from the seed alone.
import { DESERT, makeKit, makeRng, newOut, type Kit, type Tagged } from './kit.ts';
import { bareTree, boulder, car, crates, jersey, palm, truck } from './props.ts';
import { CHUNK } from '../frame.ts';
import type { Highway } from './highway.ts';
import { networkOf, type RoadFork, type RoadStop } from './network.ts';

/** Metres from the middle of the road to the poles, and between them: three to a chunk, so the row never breaks. */
const POLES = 11, GAP = CHUNK / 3;

/** A simple desert block building seated on the land (no rim/keepIn, open street corridor). */
function building(k: Kit, w: number, h: number, d: number, roofWall = true): void {
  k.put('plaster', 0, 0, 0, w, h, d);
  if (roofWall) {
    k.put('plaster', 0, h, -d / 2 + 0.16, w, 0.9, 0.32);
    k.put('plaster', 0, h, d / 2 - 0.16, w, 0.9, 0.32);
    k.put('plaster', -w / 2 + 0.16, h, 0, 0.32, 0.9, d);
    k.put('plaster', w / 2 - 0.16, h, 0, 0.32, 0.9, d);
  }
}

function buildStop(stop: RoadStop, index: number, at: (off: number, z: number, size: number) => Kit, r: ReturnType<typeof makeRng>): void {
  const s = stop.side || 1;
  switch (stop.kind) {
    case 'fuel': {
      // Fuel station on one side of the highway: overhead canopy, 3 pump islands, office shack, storage tanks.
      const base = at(s * 22, 64, 8);
      base.put('concrete', 0, 0, 0, 20, 0.3, 32);
      for (const px of [-6.5, 6.5]) for (const pz of [-9, 9]) base.put('metal', px, 0, pz, 0.7, 5.4, 0.7);
      base.put('metal', 0, 5.2, 0, 16, 0.84, 23);
      for (const pz of [-5.5, 0, 5.5]) {
        base.put('concrete', 0, 0, pz, 3.6, 0.5, 1.4);
        base.put('metal', 0, 0.5, pz, 1.0, 1.5, 0.8);
      }
      building(at(s * 36, 62, 5), 10, 3.6, 12, true);
      const tanks = at(s * 34, 82, 4);
      tanks.put('metal', 0, 0, -2.2, 9.0, 3.2, 2.8);
      tanks.put('metal', 0, 0, 2.2, 9.0, 3.2, 2.8);
      crates(at(s * 16, 48, 1), 0, 0, 3);
      car(at(s * 14, 82, 1.2), 0, 0, 'z', true);
      break;
    }
    case 'trader': {
      // Walled scrapyard & trader post off the shoulder: stall canopy, supply stacks, mast, parked salvage truck.
      const yard = at(s * 25, 64, 8);
      yard.put('sand', 0, 0, 0, 26, 0.2, 36);
      yard.put('plaster', s * 12, 0, 0, 0.7, 3.2, 36);
      yard.put('plaster', 0, 0, -17.5, 24, 3.2, 0.7);
      yard.put('plaster', 0, 0, 17.5, 24, 3.2, 0.7);
      building(at(s * 32, 64, 5), 8, 3.8, 11, true);
      yard.put('wood', -s * 1.5, 3.0, 0, 7.0, 0.36, 16);
      at(s * 20, 48, 0.3).pole(0, 0, 10.5);
      crates(at(s * 21, 56, 1), 0, 0, 3);
      crates(at(s * 21, 72, 1), 0, 0, 2);
      truck(at(s * 16, 86, 1.4), 0, 0, 'z', false);
      break;
    }
    case 'town': {
      // Two-chunk desert town straddling the highway: open central tarmac (>= 13 m clear each side) so trucks drive right through!
      const second = index > stop.chunk;
      for (const side of [-1, 1]) {
        for (let row = 0; row < 3; row++) {
          const z = 20 + row * 40 + r.cm(-4, 4);
          const w = r.cm(9, 14), d = r.cm(11, 17), h = r.cm(3.6, second ? 7.2 : 6.0);
          building(at(side * (21 + w * 0.5), z, Math.max(w, d) * 0.35), w, h, d, true);
          if (r.chance(0.65)) {
            const w2 = r.cm(8, 12), d2 = r.cm(10, 15), h2 = r.cm(4.0, 8.2);
            building(at(side * (42 + w2 * 0.5), z + r.cm(-5, 5), Math.max(w2, d2) * 0.35), w2, h2, d2, true);
          }
          if (r.chance(0.55)) crates(at(side * 13.5, z + 10, 0.8), 0, 0, r.int(1, 3));
          if (r.chance(0.45)) car(at(side * 10.2, z - 8, 1.2), 0, 0, 'z', true);
        }
      }
      if (second) {
        const g = at(0, 114, 1);
        g.put('metal', -9.2, 0, 0, 0.8, 6.4, 0.8);
        g.put('metal', 9.2, 0, 0, 0.8, 6.4, 0.8);
        g.put('metal', 0, 5.8, 0, 19.2, 0.9, 0.7);
      }
      break;
    }
    case 'checkpoint': {
      // Staggered roadblock chokepoint: tight lanes flanked by concrete barriers, guardhouse & watchtower.
      jersey(at(-4.3, 52, 0.4), 0, 0, 'x');
      jersey(at(-7.5, 52, 0.4), 0, 0, 'x');
      jersey(at(4.3, 68, 0.4), 0, 0, 'x');
      jersey(at(7.5, 68, 0.4), 0, 0, 'x');
      building(at(-16, 60, 3), 6, 3.4, 7, true);
      const tow = at(16, 60, 2.5);
      for (const px of [-1.8, 1.8]) for (const pz of [-1.8, 1.8]) tow.put('metal', px, 0, pz, 0.5, 6.0, 0.5);
      tow.put('wood', 0, 5.6, 0, 4.8, 0.4, 4.8);
      tow.put('metal', 0, 6.0, -2.2, 4.8, 1.2, 0.4);
      tow.put('metal', 0, 6.0, 2.2, 4.8, 1.2, 0.4);
      crates(at(-11, 74, 0.8), 0, 0, 3);
      crates(at(11, 46, 0.8), 0, 0, 2);
      break;
    }
    case 'wreck': {
      truck(at(s * 9.5, 58, 1.4), 0, 0, 'z', true);
      car(at(s * 13.5, 70, 1.2), 0, 0, 'x', true);
      car(at(-s * 9.2, 76, 1.2), 0, 0, 'z', true);
      crates(at(s * 15, 62, 0.8), 0, 0, 3);
      break;
    }
    case 'camp': {
      for (let i = 0; i < 3; i++) building(at(s * (24 + (i % 2) * 11), 44 + i * 20, 3.5), 6.5, 3.1, 7.5, false);
      for (let i = 0; i < 4; i++) jersey(at(s * 14, 42 + i * 14, 0.4), 0, 0, 'z');
      crates(at(s * 19, 64, 0.9), 0, 0, 3);
      truck(at(s * 17, 86, 1.4), 0, 0, 'z', false);
      break;
    }
    case 'home': {
      // Home Base Gate finale: fortified wall & heavy gate straddling the highway, side bunkers, approach yard.
      const g = at(0, 74, 3);
      g.put('concrete', -19, 0, 0, 22, 8.4, 3.2);
      g.put('concrete', 19, 0, 0, 22, 8.4, 3.2);
      g.put('metal', 0, 0, 0, 16.4, 6.8, 1.8);
      g.put('concrete', 0, 6.3, 0, 22, 2.2, 3.6);
      building(at(-26, 62, 4), 8, 6.2, 8, true);
      building(at(26, 62, 4), 8, 6.2, 8, true);
      jersey(at(-8, 46, 0.4), 0, 0, 'x');
      jersey(at(8, 46, 0.4), 0, 0, 'x');
      crates(at(-14, 54, 0.9), 0, 0, 3);
      crates(at(14, 54, 0.9), 0, 0, 3);
      break;
    }
  }
}

function buildForkBlock(fork: RoadFork, road: Highway, z0: number, at: (off: number, z: number, size: number) => Kit): void {
  const f = networkOf(road, road.length).forkAt(z0 + 64);
  const off = f ? f.offset : fork.side * fork.swing * 0.85;
  if (fork.blocked === 'rockslide') {
    for (let i = -3; i <= 3; i++) boulder(at(off + i * 2.8, 64 + ((i * 7) % 5), 1.8), 0, 0, 2.8 + (Math.abs(i) % 2) * 1.1);
  } else if (fork.blocked === 'bridge-out') {
    const b = at(off, 54, 2);
    b.put('concrete', 0, 0, 0, 12.4, 2.8, 3.6);
    jersey(at(off - 2.5, 44, 0.4), 0, 0, 'x');
    jersey(at(off + 2.5, 44, 0.4), 0, 0, 'x');
    const b2 = at(off, 78, 2);
    b2.put('concrete', 0, 0, 0, 12.4, 2.8, 3.6);
  }
}

export function furnish(road: Highway, index: number, cx: number): Tagged[] {
  const out = newOut(), r = makeRng((Math.imul(road.seed ^ 0x51ab, 48271) + Math.imul(index, 69621)) >>> 0), k = makeKit(out, r, DESERT, { x: 0, y: 0, z: 0, q: 0, flip: false }), z0 = index * CHUNK, x0 = cx * CHUNK;
  /** A kit standing on the land, `off` metres to the right of the road; `size` is how far its foot reaches, so that it never hangs in the air. */
  const at = (off: number, z: number, size: number): Kit => {
    const s = road.slope(z0 + z), x = road.x(z0 + z) + off * Math.sqrt(1 + s * s), h = (a: number, b: number): number => road.height(x + a, z0 + z + b);
    return k.at(Math.round((x - x0) * 100) / 100, z, 0, false, Math.min(h(-size, -size), h(size, -size), h(-size, size), h(size, size)) - 0.06);
  };
  for (let i = 0; i < 3; i++) at(POLES, Math.round((i + 0.5) * GAP * 100) / 100, 0.2).pole(0, 0, 7.4);
  // The first stretch stays clear: the crew starts there.
  if (index < 1) return out.brushes;

  const net = networkOf(road, road.length);
  const stop = net.stopAt(index);
  if (stop) buildStop(stop, index, at, r);
  const bfork = net.blockedForkAt(index);
  if (bfork) buildForkBlock(bfork, road, z0, at);

  const side = (): number => (r.chance(0.5) ? 1 : -1);
  const minOff = stop ? 55 : 17;
  for (let n = r.int(2, stop ? 3 : 5); n > 0; n--) {
    const off = side() * r.cm(minOff, 170), z = r.cm(6, CHUNK - 6), big = r.cm(1.2, 3.4);
    for (let i = r.int(1, 4), s = big, a = 0, b = 0; i > 0; i--, s *= r.cm(0.45, 0.7), a += side() * r.cm(1, 1.8) * big, b += side() * r.cm(0.4, 1.4) * big) if (s > 0.5 && z + b > 3 && z + b < CHUNK - 3 && Math.abs(off + a) > (stop ? 50 : 13)) boulder(at(off + a, z + b, s * 0.4), 0, 0, s);
  }
  for (let n = r.int(1, stop ? 3 : 5); n > 0; n--) { const t = at(side() * r.cm(stop ? 48 : 14, 130), r.cm(3, CHUNK - 3), 0.2); if (r.chance(0.2)) palm(t, 0, 0); else bareTree(t, 0, 0); }
  if (!stop) {
    if (r.chance(0.3)) { const s = side(); car(at(s * r.cm(6.4, 10), r.cm(12, CHUNK - 12), 1.2), 0, 0, r.chance(0.7) ? 'z' : 'x', true); }
    else if (r.chance(0.12)) truck(at(side() * r.cm(8, 14), r.cm(16, CHUNK - 16), 1.4), 0, 0, 'z', r.chance(0.5));
    if (r.chance(0.14)) { const s = side(), z = r.cm(20, CHUNK - 20); for (let i = 0; i < 3; i++) if (r.chance(0.8)) jersey(at(s * (5.6 + i * 0.35), z + i * 3.1, 0.4), 0, 0, 'z'); }
    if (r.chance(0.12)) crates(at(side() * r.cm(8, 20), r.cm(10, CHUNK - 10), 0.8), 0, 0, r.int(1, 3));
  }
  return out.brushes;
}
