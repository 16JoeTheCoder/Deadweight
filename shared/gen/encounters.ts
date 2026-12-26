// The Long Haul's road, planned by place: what stands at which metre, from the seed alone, the same on server and screen.
// An entry every 900 to 1,300 m, a fuel station at least every 5 km, a town now and then, nothing twice within 10 km.
import { makeRng } from './kit.ts';
import { regionAt, type RegionId } from './regions.ts';

/** What the air does round an encounter (seen by the screen, and some of it felt by the truck). */
export type Air = 'sand' | 'fog' | 'acid' | 'heat' | 'dark' | 'fire' | 'storm' | 'nest';
/** How the dead come: up the road, from both sides, streaming over it, out of one spot, along a town, or one big one. */
export type Dead = 'ahead' | 'sides' | 'cross' | 'ring' | 'town' | 'big';
export type Loot = 'scrap' | 'core' | 'fuel' | 'battery';

export interface EncounterDef {
  id: string;
  name: string;
  regions: readonly RegionId[] | 'any';
  minKm: number;
  air?: Air;
  dead?: Dead;
  /** How many, before distance adds to it. */
  n: number;
  loot?: Loot;
  /** Metres it runs on past its own place. */
  len: number;
}

const def = (id: string, name: string, regions: EncounterDef['regions'], minKm: number, o: Partial<EncounterDef> = {}): EncounterDef => ({ id, name, regions, minKm, n: 0, len: 0, ...o });

export const FUEL = def('fuel-station', 'Fuel Station', 'any', 0, { loot: 'fuel' });
/** Towns, smallest first. A city is a long town. */
export const PLACES: readonly EncounterDef[] = [
  def('hamlet', 'Hamlet', 'any', 0, { dead: 'town', n: 8, loot: 'scrap', len: 90 }),
  def('village', 'Village', 'any', 0, { dead: 'town', n: 12, loot: 'scrap', len: 180 }),
  def('market-town', 'Market Town', 'any', 0, { dead: 'town', n: 18, loot: 'scrap', len: 320 }),
  def('city', 'City', 'any', 0, { dead: 'town', n: 30, loot: 'scrap', len: 640 }),
];

export const ENCOUNTERS: readonly EncounterDef[] = [
  FUEL,
  def('ghost-town', 'Ghost Town', 'any', 0, { dead: 'sides', n: 10, loot: 'scrap' }),
  def('scrapyard', 'Scrapyard', ['desert', 'industrial-belt', 'ruined-city', 'farmland'], 0, { dead: 'sides', n: 6, loot: 'scrap' }),
  def('mil-checkpoint', 'Checkpoint', 'any', 2, { dead: 'ahead', n: 10, loot: 'scrap' }),
  def('mall', 'Dead Mall', ['ruined-city', 'farmland', 'industrial-belt'], 5, { dead: 'ring', n: 20, loot: 'scrap' }),
  def('radio-tower', 'Radio Tower', ['desert', 'mountain-pass', 'pine-forest', 'salt-flats'], 2, { dead: 'ring', n: 10, loot: 'scrap' }),
  def('train-yard', 'Train Yard', ['industrial-belt', 'ruined-city', 'farmland', 'desert'], 3, { dead: 'sides', n: 10, loot: 'scrap' }),
  def('theme-park', 'Theme Park', ['coast', 'ruined-city', 'farmland', 'pine-forest'], 4, { dead: 'ring', n: 14, loot: 'scrap' }),
  def('migration', 'Migration', 'any', 2, { dead: 'cross', n: 24 }),
  def('mega-nest', 'Nest', ['ruined-city', 'industrial-belt', 'desert', 'pine-forest'], 6, { air: 'nest', dead: 'ring', n: 18, loot: 'core' }),
  def('landslide-cross', 'Landslide', 'any', 8, { dead: 'big', n: 1, loot: 'core' }),
  def('burning-town', 'Burning Town', ['ruined-city', 'pine-forest', 'farmland', 'industrial-belt'], 5, { air: 'fire', dead: 'sides', n: 12 }),
  def('sandstorm', 'Sandstorm', ['desert', 'salt-flats'], 0, { air: 'sand', dead: 'sides', n: 10 }),
  def('acid-rain', 'Acid Rain', ['industrial-belt', 'ruined-city', 'coast', 'pine-forest'], 3, { air: 'acid', dead: 'ahead', n: 6 }),
  def('blackout', 'Blackout', 'any', 4, { air: 'dark', dead: 'sides', n: 14 }),
  def('heat-wave', 'Heat Wave', ['desert', 'salt-flats', 'farmland'], 2, { air: 'heat', dead: 'ahead', n: 4 }),
  def('thick-fog', 'Thick Fog', ['coast', 'pine-forest', 'mountain-pass'], 0, { air: 'fog', dead: 'ahead', n: 8 }),
  def('jet-wreck', 'Jet Wreck', ['desert', 'salt-flats', 'mountain-pass', 'farmland'], 0, { dead: 'sides', n: 6, loot: 'scrap' }),
  def('burning-oil', 'Burning Oil', ['desert', 'industrial-belt', 'salt-flats'], 3, { air: 'fire', dead: 'ahead', n: 8, loot: 'scrap' }),
  def('lightning-skyline', 'Storm Skyline', ['ruined-city', 'coast', 'mountain-pass', 'industrial-belt'], 4, { air: 'storm', dead: 'sides', n: 6 }),
  def('beached-ship', 'Beached Ship', ['coast', 'salt-flats', 'desert'], 3, { dead: 'sides', n: 16, loot: 'scrap' }),
  def('ridge-march', 'Ridge March', ['mountain-pass', 'desert', 'farmland', 'pine-forest'], 2, { dead: 'sides', n: 14 }),
  def('lighthouse', 'Lighthouse', ['coast'], 0, { dead: 'sides', n: 6, loot: 'scrap' }),
  def('wind-turbines', 'Wind Turbines', ['farmland', 'salt-flats', 'coast', 'mountain-pass'], 0, { dead: 'ring', n: 6, loot: 'battery' }),
  def('crashed-satellite', 'Satellite', 'any', 3, { dead: 'ahead', n: 10, loot: 'core' }),
  def('supply-flare', 'Supply Drop', 'any', 4, { dead: 'sides', n: 12, loot: 'scrap' }),
];

export const REPEAT_GAP_M = 10_000, FUEL_GAP_M = 5000;
/** Least and most metres between the end of one entry and the start of the next. */
export const GAP_M = [900, 1300] as const;

export interface Planned {
  /** Its place in the list. */
  i: number;
  /** Metres down the road. */
  z: number;
  def: EncounterDef;
  /** Which side of the road its big things stand on. */
  side: 1 | -1;
  seed: number;
}

/** The list, made as far as somebody has asked and kept. It only ever grows at the end. */
export class HaulPlan {
  readonly list: Planned[] = [];
  private next = 600;
  private readonly seen = new Map<string, number>();
  private fuelAt = 0;
  private placeAt = 2300;
  private places = 0;
  private readonly seed: number;
  constructor(seed: number) { this.seed = seed >>> 0; }

  /** Makes the list up to `z`. */
  upTo(z: number): void { while (this.next <= z) this.add(); }

  /** The index of the first entry that ends at `z` or later. */
  from(z: number): number {
    this.upTo(z + 2 * GAP_M[1]);
    let lo = 0, hi = this.list.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.list[m].z + this.list[m].def.len < z) lo = m + 1; else hi = m; }
    return lo;
  }

  private add(): void {
    const z = this.next, i = this.list.length, r = makeRng((Math.imul(this.seed ^ 0x454e434f, 48271) + Math.imul(i + 1, 69621)) >>> 0);
    let pick: EncounterDef;
    // The step after this one may be long (a city and a wide gap), so fuel comes early enough for the rule to hold.
    if (z - this.fuelAt > FUEL_GAP_M - GAP_M[1] - PLACES[3].len - 60) { pick = FUEL; this.fuelAt = z; }
    else if (z >= this.placeAt) { pick = PLACES[this.places++ % PLACES.length]; this.placeAt = z + r.int(3600, 4400); }
    else {
      const region = regionAt(this.seed, z).id, fresh = (e: EncounterDef) => e !== FUEL && e.minKm * 1000 <= z && z - (this.seen.get(e.id) ?? -1e9) >= REPEAT_GAP_M;
      let pool = ENCOUNTERS.filter((e) => fresh(e) && (e.regions === 'any' || e.regions.includes(region)));
      if (!pool.length) pool = ENCOUNTERS.filter(fresh);
      // What has not been met yet comes first.
      const unmet = pool.filter((e) => !this.seen.has(e.id));
      pick = r.pick(unmet.length ? unmet : pool);
    }
    this.seen.set(pick.id, z);
    this.list.push({ i, z, def: pick, side: r.chance(0.5) ? 1 : -1, seed: r.int(1, 0x7fffffff) });
    this.next = z + pick.len + r.int(GAP_M[0], GAP_M[1]);
  }
}

/** Where its cache, pump or socket lies: metres right of the road, and along it from its place. The one object is reused. */
export function spotOf(e: Planned): { off: number; dz: number } {
  const loot = e.def.loot;
  SPOT.off = e.side * (loot === 'fuel' ? 17 : loot === 'core' ? 12 : 10.5);
  SPOT.dz = loot === 'fuel' || loot === 'core' ? 0 : e.def.len / 2;
  return SPOT;
}
const SPOT = { off: 0, dz: 0 };
