// Slice 10 Stage 4: Long Haul Encounter Bank (34 encounters across all 7 categories) & Never-Boring Encounter Director.
// Rules: never repeats the same encounter within 10 km; never lets dead air exceed 90 s (strictly < 120 s).
import { makeRng } from './kit.ts';
import { regionAt, type RegionId } from './regions.ts';

export type EncounterGroup = 'places' | 'threats' | 'robots' | 'weather' | 'sights' | 'choices' | 'rare';

export interface EncounterDef {
  id: string;
  group: EncounterGroup;
  name: string;
  regions: readonly RegionId[] | 'any';
  minKm: number;
  weight: number;
  trigger: string;
  tell: string;
  choice: string;
  risk: string;
  reward: string;
}

/** 34 handcrafted encounters covering every group in SLICE-10-PROMPT.md item 27! */
export const ENCOUNTERS: readonly EncounterDef[] = [
  // Places (12)
  { id: 'ghost-town', group: 'places', name: 'Ghost Town', regions: 'any', minKm: 1, weight: 8, trigger: 'Road enters silent main street', tell: 'Swaying shop signs & dust', choice: 'Loot shops or drive through', risk: 'Building ambushes', reward: 'Scrap & ammo' },
  { id: 'flooded-road', group: 'places', name: 'Flooded Road', regions: ['coast', 'farmland', 'pine-forest'], minKm: 2, weight: 7, trigger: 'Low road under murky water', tell: 'Ripples & submerged poles', choice: 'Crawl through or detour bank', risk: 'Slows truck; crawlers hide in water', reward: 'Shortcut & floating crates' },
  { id: 'scrapyard', group: 'places', name: 'Scrapyard', regions: ['desert', 'industrial-belt', 'ruined-city'], minKm: 1, weight: 8, trigger: 'Crane silhouette beside road', tell: 'Stacked cars & magnet crane', choice: 'Stop to grab free parts', risk: 'Noisy yard draws horde', reward: 'Free spare parts & scrap' },
  { id: 'theme-park', group: 'places', name: 'Dead Theme Park', regions: ['coast', 'ruined-city', 'farmland'], minKm: 4, weight: 5, trigger: 'Ferris wheel looms off shoulder', tell: 'Groaning steel & rusted booths', choice: 'Speed past or raid arcade', risk: 'Ferris wheel rolls loose across road', reward: 'Batteries & scrap' },
  { id: 'mil-checkpoint', group: 'places', name: 'Military Checkpoint', regions: 'any', minKm: 2, weight: 7, trigger: 'Concrete chicane & watchtower', tell: 'Sandbags & silent heavy turret', choice: 'Restart turret & hold or weave through', risk: 'Horde swarms noise', reward: 'Ammo, armour & cover fire' },
  { id: 'fuel-station', group: 'places', name: 'Fuel Station', regions: 'any', minKm: 1, weight: 10, trigger: 'Canopy & glowing pumps ahead', tell: 'Tall price sign on shoulder', choice: 'Pump 25 s (loud) or skip', risk: 'Pump roar pulls 3 streams', reward: 'Full tank & checkpoint' },
  { id: 'hospital', group: 'places', name: 'Abandoned Hospital', regions: ['ruined-city', 'industrial-belt'], minKm: 3, weight: 6, trigger: 'Red-cross block on street edge', tell: 'Ambulance pileup at doors', choice: 'Raid bay for repair kits', risk: 'Tight corridors & leapers', reward: 'Full repair kits & fluid' },
  { id: 'mall', group: 'places', name: 'Dead Mall', regions: ['ruined-city', 'farmland'], minKm: 5, weight: 5, trigger: 'Vast parking lot & glass atrium', tell: 'Echoing PA chime inside', choice: 'Breach for huge haul or bypass', risk: 'Massive horde & piles', reward: 'Big scrap, parts & core chance' },
  { id: 'radio-tower', group: 'places', name: 'Radio Tower', regions: ['desert', 'mountain-pass', 'pine-forest'], minKm: 2, weight: 6, trigger: 'Red blinking mast on hill', tell: 'Static burst on cab radio', choice: 'Climb/ping to scan ahead', risk: 'Signal draws runners', reward: 'Reveals upcoming stops on paper map' },
  { id: 'dam', group: 'places', name: 'Hydroelectric Dam', regions: ['mountain-pass', 'pine-forest', 'coast'], minKm: 6, weight: 5, trigger: 'Road crosses narrow concrete crest', tell: 'Roaring spillway & mist', choice: 'Cross fast or trigger floodgate', risk: 'Narrow chute & horde behind', reward: 'Wipes pursuers; Giant trap site' },
  { id: 'runway', group: 'places', name: 'Airport Runway', regions: ['salt-flats', 'desert', 'coast'], minKm: 3, weight: 6, trigger: '3 km arrow-straight tarmac', tell: 'Control tower & windsock', choice: 'Overclock flat-out down runway', risk: 'Wrecks & potholes at overclock speed', reward: 'Huge distance burst & hangar loot' },
  { id: 'train-yard', group: 'places', name: 'Train Yard', regions: ['industrial-belt', 'ruined-city', 'farmland'], minKm: 3, weight: 6, trigger: 'Boxcars straddling crossing', tell: 'Shunting tracks & signal lights', choice: 'Weave boxcars or raid freight', risk: 'Blind corners & hordes', reward: 'Heavy scrap & fuel drums' },

  // Threats (7)
  { id: 'migration', group: 'threats', name: 'Horde Migration', regions: 'any', minKm: 2, weight: 7, trigger: 'Hundreds streaming across highway', tell: 'Dust cloud & distant roar 400 m ahead', choice: 'Wait it out, punch through, or detour', risk: 'Overwhelming cling load', reward: 'Massive kill streak & clear road after' },
  { id: 'mega-nest', group: 'threats', name: 'Town-Sized Nest', regions: ['ruined-city', 'industrial-belt', 'desert'], minKm: 6, weight: 5, trigger: 'Flesh tendrils coat whole block', tell: 'Pulsing red haze & spores', choice: 'Burn core nodes or skirt edge', risk: 'Fast abomination fusing', reward: 'Major fusion slowdown & core drop' },
  { id: 'landslide-cross', group: 'threats', name: 'Landslide Crossing', regions: 'any', minKm: 8, weight: 4, trigger: '3.4 m Landslide steps onto road', tell: 'Ground tremors & dust plumes', choice: 'Kneecap & kill or floor it past', risk: 'Pushes truck & crushes cab', reward: 'Guaranteed Ultimate Core' },
  { id: 'racing-train', group: 'threats', name: 'Runaway Train', regions: ['desert', 'farmland', 'industrial-belt'], minKm: 3, weight: 5, trigger: 'Level crossing bells clang', tell: 'Horn blast & smoke on parallel track', choice: 'Beat train to crossing or brake', risk: 'Catastrophic impact if late', reward: 'Train wipes trailing horde' },
  { id: 'ravine-crumble', group: 'threats', name: 'Crumbling Ravine', regions: ['mountain-pass', 'coast'], minKm: 4, weight: 5, trigger: 'Cliff shoulder cracks under tyres', tell: '3 s rumble & falling stones', choice: 'Hug inner wall at speed', risk: 'Drop into gorge', reward: 'Seals off pursuers behind' },
  { id: 'sandstorm-horde', group: 'threats', name: 'Sandstorm Horde', regions: ['desert', 'salt-flats'], minKm: 4, weight: 6, trigger: 'Wall of orange sand swallows road', tell: 'Brown horizon wall & rising wind', choice: 'Slow crawl with spotlight or push', risk: 'Runners leap from 15 m haze', reward: 'Bonus survival scrap' },
  { id: 'burning-town', group: 'threats', name: 'Burning Town', regions: ['ruined-city', 'pine-forest'], minKm: 5, weight: 5, trigger: 'Flaming roofs line both sides', tell: 'Orange sky glow & falling embers', choice: 'Sprint through heat', risk: 'Engine overheats quickly', reward: 'Weakened burning dead' },

  // Robots (4)
  { id: 'trader-bot', group: 'robots', name: 'Trader Robot', regions: 'any', minKm: 2, weight: 8, trigger: 'Flagged awning & green beacon', tell: 'Friendly chime on open band', choice: 'Trade scrap for upgrades/repairs', risk: 'Stop time draws stragglers', reward: 'Parts, fuel & garage upgrades' },
  { id: 'stranded-bot', group: 'robots', name: 'Stranded Robot', regions: 'any', minKm: 2, weight: 6, trigger: 'Distress flare beside wreck', tell: 'Beeping SOS beacon', choice: 'Stop & rescue (or risk bait)', risk: '30% chance of horde ambush', reward: 'Joins crew as extra fighter/bot' },
  { id: 'rival-convoy', group: 'robots', name: 'Rival Robot Convoy', regions: 'any', minKm: 5, weight: 5, trigger: 'Two dark technicals pull alongside', tell: 'Headlights & engine roar behind', choice: 'Outrace or fight for their loot', risk: 'Heavy fire & ramming', reward: 'Rich scrap & part crate' },
  { id: 'broken-drone', group: 'robots', name: 'Broken Scout Drone', regions: 'any', minKm: 3, weight: 5, trigger: 'Sparking drone on shoulder', tell: 'Blue spark flash near pole', choice: 'Repair with 2 quick questions', risk: 'Brief stop on shoulder', reward: 'Follows truck & marks threats' },

  // Weather & time (5)
  { id: 'sandstorm', group: 'weather', name: 'Sandstorm', regions: ['desert', 'salt-flats'], minKm: 1, weight: 6, trigger: 'Visibility drops & wind howls', tell: 'Dust curtain sweeping east', choice: 'Use spotlight & lower gear', risk: 'Low sight & clogged intake', reward: 'Covers movement from far streams' },
  { id: 'acid-rain', group: 'weather', name: 'Acid Rain', regions: ['industrial-belt', 'ruined-city', 'coast'], minKm: 3, weight: 5, trigger: 'Greenish sizzling downpour', tell: 'Sulfur clouds & sizzling bonnet', choice: 'Push to next canopy or repair', risk: 'Slowly wears hull & spreads lightning', reward: 'Boosts Chain Lightning range!' },
  { id: 'blackout-night', group: 'weather', name: 'Blackout Night', regions: 'any', minKm: 4, weight: 5, trigger: 'Pitch-dark cloud cover', tell: 'Sun drops fast behind storm', choice: 'Rely on headlights & lookout spotlight', risk: 'Short sight & higher intensity', reward: 'Double scrap at stops' },
  { id: 'heat-wave', group: 'weather', name: 'Heat Wave', regions: ['desert', 'salt-flats', 'farmland'], minKm: 2, weight: 6, trigger: 'Air shimmers above tarmac', tell: 'Radiator needle climbs steadily', choice: 'Ease throttle & avoid overclock', risk: 'Fast engine overheating', reward: 'Clear long-range sightlines' },
  { id: 'thick-fog', group: 'weather', name: 'Thick Fog', regions: ['coast', 'pine-forest', 'mountain-pass'], minKm: 2, weight: 6, trigger: 'White wall hugs the ground', tell: 'Mist rolling across tarmac', choice: 'Slow down or trust paper map', risk: 'Late obstacle spotting', reward: 'Quiet passage past camps' },

  // Sights (8)
  { id: 'jet-wreck', group: 'sights', name: 'Jet Wreck Across Road', regions: ['desert', 'salt-flats', 'mountain-pass'], minKm: 1, weight: 6, trigger: 'Broken fuselage spans tarmac', tell: 'Tail fin sticking up ahead', choice: 'Drive under wing or salvage cockpit', risk: 'Tight gap under wing', reward: 'High-grade alloy scrap' },
  { id: 'burning-oil', group: 'sights', name: 'Burning Oil Field', regions: ['desert', 'industrial-belt'], minKm: 3, weight: 5, trigger: 'Flaming wellheads light the night', tell: 'Towering fire plumes on horizon', choice: 'Drive through lit corridor', risk: 'Heat & silhouette visibility', reward: 'Unforgettable vista & fuel cans' },
  { id: 'lightning-skyline', group: 'sights', name: 'Storm-Lit Skyline', regions: ['ruined-city', 'coast'], minKm: 4, weight: 5, trigger: 'Forked lightning illuminates towers', tell: 'Thunder rolls across ruins', choice: 'Push into city or skirt ring road', risk: 'Loud thunder masks screams', reward: 'Sightline flashes of road ahead' },
  { id: 'beached-ship', group: 'sights', name: 'Beached Cargo Ship', regions: ['coast', 'salt-flats', 'desert'], minKm: 3, weight: 5, trigger: 'Colossal hull rests in the sand', tell: 'Rusted bow towering 40 m high', choice: 'Salvage containers at stern', risk: 'Horde pours from cargo hold', reward: 'Huge container loot' },
  { id: 'ridge-march', group: 'sights', name: 'Horde on the Ridge', regions: ['mountain-pass', 'desert', 'farmland'], minKm: 2, weight: 6, trigger: 'Thousands silhouetted on ridgeline', tell: 'Moving dark line along ridge', choice: 'Kill headlights & stay quiet', risk: 'Honk or fire pulls them down', reward: 'Safe quiet passage if disciplined' },
  { id: 'lighthouse', group: 'sights', name: 'Turning Lighthouse', regions: ['coast'], minKm: 2, weight: 5, trigger: 'Sweeping white beam cuts mist', tell: 'Rhythmic light sweep across road', choice: 'Check keeper cottage', risk: 'Beam draws leapers', reward: 'Optics & battery cache' },
  { id: 'wind-turbines', group: 'sights', name: 'Wind Turbine Field', regions: ['farmland', 'salt-flats', 'coast'], minKm: 1, weight: 6, trigger: 'Row of white towers; one still spins', tell: 'Deep rhythmic whoosh of blades', choice: 'Tap live transformer for battery', risk: 'Hum draws nearby runners', reward: 'Free 100% squad battery charge' },
  { id: 'burning-wheel', group: 'sights', name: 'Burning Ferris Wheel', regions: ['ruined-city', 'coast'], minKm: 5, weight: 4, trigger: 'Flaming ring turns slowly off road', tell: 'Sparks showering across park', choice: 'Watch or raid ticket gate', risk: 'Collapsing spokes', reward: 'Scrap & flare cache' },

  // Choices (4)
  { id: 'wrong-map-fork', group: 'choices', name: 'Broken Map Fork', regions: 'any', minKm: 2, weight: 6, trigger: 'Paper map shows clear shortcut', tell: 'Weathered sign & dusty spur', choice: 'Trust old map or stay on main road', risk: 'Washed-out bridge or rockslide', reward: 'Detour wreck loot if passable' },
  { id: 'sealed-bunker', group: 'choices', name: 'Sealed Bunker', regions: ['mountain-pass', 'desert', 'industrial-belt'], minKm: 4, weight: 5, trigger: 'Blast door with twin keypads', tell: 'Amber keypad LEDs in rock face', choice: 'Two robots hit a 3-question streak', risk: 'Alarm rings while solving', reward: 'Heavy guns, scrap & core chance' },
  { id: 'robot-workshop', group: 'choices', name: 'Robot Workshop', regions: ['industrial-belt', 'ruined-city', 'farmland'], minKm: 5, weight: 5, trigger: 'Automated gantry over bay', tell: 'Welding sparks & green sign', choice: 'Trade an Ultimate Core for full rebuild', risk: 'Lose held ultimate', reward: '100% truck & full crew restoration' },
  { id: 'gamble-shrine', group: 'choices', name: 'Scrap Gamble Shrine', regions: 'any', minKm: 3, weight: 5, trigger: 'Humming sorter beside highway', tell: 'Clanking hopper & indicator lights', choice: 'Feed scrap/part for random upgrade', risk: 'Random swap may be quirky', reward: 'Upgraded truck/gun part' },

  // Rare (4)
  { id: 'crashed-satellite', group: 'rare', name: 'Crashed Satellite', regions: 'any', minKm: 3, weight: 4, trigger: 'Smoking crater beside tarmac', tell: 'Meteor streak & glowing beacon', choice: 'Pull Ultimate Core before horde arrives', risk: 'Loud impact pulls fast stream', reward: 'Guaranteed Ultimate Core!' },
  { id: 'armoured-train', group: 'rare', name: 'Armoured Train', regions: ['desert', 'industrial-belt', 'farmland'], minKm: 8, weight: 3, trigger: 'Slow flatbed rolls beside highway', tell: 'Rhythmic steel clatter & searchlight', choice: 'Load truck onto flatbed for 2 km ride', risk: 'Horde leaps onto train cars', reward: 'Free 2 km fuel-free push & ammo' },
  { id: 'supply-flare', group: 'rare', name: 'Supply-Drop Flare', regions: 'any', minKm: 4, weight: 4, trigger: 'Red smoke & drifting parachute', tell: 'Cargo chute descending 200 m ahead', choice: 'Race horde to drop zone', risk: 'High heat & Trawler chance', reward: 'Fuel, scrap, ammo & parts' },
  { id: 'abandoned-tank', group: 'rare', name: 'Abandoned Tank', regions: ['desert', 'ruined-city', 'mountain-pass'], minKm: 7, weight: 3, trigger: 'Tracked hull parked on overpass', tell: 'Intact barrel aimed down highway', choice: 'Fire its ONE live shell down road', risk: 'Massive boom draws everything', reward: 'Obliterates entire horde or Giant leg!' },
];

export const ENCOUNTER_REPEAT_GAP_M = 10_000; // Never repeat same encounter within 10 km!
export const DEAD_AIR_TARGET_S = 75;          // Trigger before 90 s (strictly < 120 s limit!)

export interface ActiveEncounter {
  def: EncounterDef;
  z: number;
  triggeredAtS: number;
}

export class EncounterDirector {
  private seed: number;
  private readonly lastSeenM = new Map<string, number>();
  readonly history: ActiveEncounter[] = [];
  quietS = 0;
  maxQuietS = 0;
  private nextZ = 550;

  constructor(seed: number) {
    this.seed = makeRng(seed ^ 0x454e434f).int(1, 0x7fffffff);
  }

  /** Step once per second (or dt) with current distance (m) and elapsed seconds; returns newly triggered encounter if any. */
  step(distanceM: number, dt: number, elapsedS: number, needFuel = false): ActiveEncounter | null {
    this.quietS += dt;
    if (this.quietS > this.maxQuietS) this.maxQuietS = this.quietS;

    // Trigger when crossing `nextZ` OR when dead-air timer approaches 75 s (guarantees < 120 s quiet stretch!).
    if (distanceM < this.nextZ && this.quietS < DEAD_AIR_TARGET_S) return null;

    const reg = regionAt(this.seed, distanceM).id;
    const km = distanceM / 1000;
    const eligible = ENCOUNTERS.filter((e) => {
      if (e.minKm > km) return false;
      if (e.regions !== 'any' && !e.regions.includes(reg)) return false;
      const prev = this.lastSeenM.get(e.id);
      if (prev !== undefined && distanceM - prev < ENCOUNTER_REPEAT_GAP_M) return false;
      return true;
    });
    // Fallback to any non-recently-seen encounter if region-specific ones are all on cooldown.
    const pool = eligible.length > 0 ? eligible : ENCOUNTERS.filter((e) => {
      const prev = this.lastSeenM.get(e.id);
      return prev === undefined || distanceM - prev >= ENCOUNTER_REPEAT_GAP_M;
    });
    if (!pool.length) return null;

    let totalW = 0;
    const weights = pool.map((e) => {
      let w = e.weight;
      if (needFuel && e.id === 'fuel-station') w *= 3;
      totalW += w;
      return w;
    });
    const r = makeRng((this.seed + Math.floor(distanceM) * 31 + this.history.length * 997) >>> 0);
    let pick = r.f() * totalW, chosen = pool[0];
    for (let i = 0; i < pool.length; i++) {
      if ((pick -= weights[i]) <= 0) { chosen = pool[i]; break; }
    }

    this.lastSeenM.set(chosen.id, distanceM);
    const active: ActiveEncounter = { def: chosen, z: distanceM + 180, triggeredAtS: elapsedS };
    this.history.push(active);
    this.quietS = 0;
    this.nextZ = distanceM + r.int(950, 1750);
    return active;
  }

  /** Restore previously used encounters from Save v5. */
  restore(used: readonly [string, number][]): void {
    this.lastSeenM.clear();
    for (const [id, m] of used) this.lastSeenM.set(id, m);
  }

  exportUsed(): [string, number][] { return [...this.lastSeenM.entries()]; }
}
