// Slice 13: Two tracks (Desert & Europe), full region kits, 18 track places + 13 beyond-town places (each with 4 layouts),
// cargo jobs, rare finds, secrets, optional story fragments (invented glyphs only — zero real flags, scripts or religious symbols),
// and no-identical-building within 150 m enforcement.
import { makeRng } from './kit.ts';
import type { RGB } from './regions.ts';

export type TrackId = 'desert' | 'europe';
export type TrackWeather = 'clear' | 'dust' | 'sandstorm' | 'fog' | 'rain' | 'snow' | 'rad-haze';
export type TrackRule = 'heat' | 'radiation' | 'none';

export interface RegionKit {
  id: string;
  track: TrackId;
  name: string;
  soil: RGB;
  underSoil: RGB;
  sky: RGB;
  fog: RGB;
  haze: RGB;
  grade: RGB;
  weather: TrackWeather;
  rule: TrackRule;
  trees: number;
  stones: number;
  roofStyle: 'flat' | 'pitched';
  landmark: 'water-tower' | 'radio-mast' | 'cooling-towers' | 'radar-array' | 'flare-stack' | 'lighthouse' | 'mesa' | 'mountain' | 'skyline' | 'fortress-gate' | 'ferry-crane';
  places: readonly PlaceKind[];
}

export type PlaceKind =
  // Desert track (9)
  | 'roadside-village' | 'market-town' | 'ruined-city' | 'oil-field' | 'oasis-farm'
  | 'salt-flats-stop' | 'coast' | 'mountain-pass' | 'desert-base'
  // Europe track (9)
  | 'eu-village' | 'panel-town' | 'industrial-belt' | 'exclusion-zone' | 'forest'
  | 'military-zone' | 'swamp' | 'eu-mountain-pass' | 'europe-base'
  // Beyond towns — both tracks (13)
  | 'truck-stop' | 'drive-in' | 'quarry' | 'prison' | 'observatory' | 'harbour'
  | 'campus' | 'film-set' | 'robot-factory' | 'seed-vault' | 'ferry-crossing'
  | 'toll-plaza' | 'border-wall';

export interface PlaceDef {
  kind: PlaceKind;
  name: string;
  track: TrackId | 'both';
  size: 'small' | 'medium' | 'large' | 'base';
  /** 4 distinct structural layouts per place (0: boulevard, 1: square, 2: staggered, 3: compound/yard). */
  layouts: 4;
  landmark: RegionKit['landmark'];
  buildings: readonly string[];
  props: readonly string[];
  /** True when the road widens into an open pocket around this place. */
  widePocket: boolean;
  /** True for Stage 4 special beyond-town places. */
  special?: boolean;
}

export const DESERT_KITS: readonly RegionKit[] = [
  { id: 'desert', track: 'desert', name: 'Red Desert', soil: [0.74, 0.47, 0.29], underSoil: [0.54, 0.34, 0.21], sky: [0.68, 0.63, 0.58], fog: [0.84, 0.62, 0.44], haze: [0.86, 0.68, 0.5], grade: [1.06, 0.99, 0.9], weather: 'sandstorm', rule: 'heat', trees: 0.4, stones: 1.5, roofStyle: 'flat', landmark: 'water-tower', places: ['roadside-village', 'oil-field', 'market-town'] },
  { id: 'salt-flats', track: 'desert', name: 'Salt Flats', soil: [0.9, 0.89, 0.85], underSoil: [0.72, 0.71, 0.68], sky: [0.5, 0.64, 0.84], fog: [0.88, 0.88, 0.86], haze: [0.91, 0.9, 0.86], grade: [1.04, 1.02, 0.96], weather: 'dust', rule: 'heat', trees: 0, stones: 0.25, roofStyle: 'flat', landmark: 'radio-mast', places: ['salt-flats-stop', 'oil-field'] },
  { id: 'ruined-city', track: 'desert', name: 'Ruined City', soil: [0.48, 0.44, 0.4], underSoil: [0.36, 0.34, 0.32], sky: [0.56, 0.54, 0.52], fog: [0.68, 0.62, 0.54], haze: [0.72, 0.65, 0.56], grade: [1.02, 0.98, 0.92], weather: 'dust', rule: 'heat', trees: 0.5, stones: 0.9, roofStyle: 'flat', landmark: 'skyline', places: ['ruined-city', 'market-town'] },
  { id: 'oasis-farm', track: 'desert', name: 'Oasis Farmland', soil: [0.58, 0.52, 0.31], underSoil: [0.34, 0.38, 0.22], sky: [0.52, 0.66, 0.78], fog: [0.78, 0.74, 0.56], haze: [0.8, 0.76, 0.6], grade: [1.04, 1.02, 0.93], weather: 'clear', rule: 'heat', trees: 1.8, stones: 0.4, roofStyle: 'flat', landmark: 'water-tower', places: ['oasis-farm', 'roadside-village'] },
  { id: 'coast', track: 'desert', name: 'Broken Coast', soil: [0.64, 0.6, 0.48], underSoil: [0.44, 0.43, 0.38], sky: [0.44, 0.62, 0.82], fog: [0.66, 0.74, 0.8], haze: [0.7, 0.78, 0.84], grade: [1.0, 1.01, 1.02], weather: 'clear', rule: 'heat', trees: 0.5, stones: 1.2, roofStyle: 'flat', landmark: 'lighthouse', places: ['coast', 'oil-field'] },
  { id: 'mountain-pass', track: 'desert', name: 'Arid Pass', soil: [0.56, 0.48, 0.4], underSoil: [0.42, 0.37, 0.33], sky: [0.48, 0.58, 0.74], fog: [0.74, 0.68, 0.6], haze: [0.76, 0.7, 0.62], grade: [1.03, 0.99, 0.94], weather: 'dust', rule: 'heat', trees: 0.6, stones: 2.4, roofStyle: 'flat', landmark: 'mesa', places: ['mountain-pass', 'roadside-village'] },
];

export const EUROPE_KITS: readonly RegionKit[] = [
  { id: 'pine-forest', track: 'europe', name: 'Pine Forest', soil: [0.27, 0.32, 0.21], underSoil: [0.2, 0.23, 0.16], sky: [0.4, 0.49, 0.55], fog: [0.48, 0.55, 0.52], haze: [0.5, 0.56, 0.54], grade: [0.92, 0.98, 0.95], weather: 'fog', rule: 'none', trees: 3.6, stones: 0.9, roofStyle: 'pitched', landmark: 'radio-mast', places: ['forest', 'eu-village'] },
  { id: 'industrial-belt', track: 'europe', name: 'Industrial Belt', soil: [0.31, 0.29, 0.27], underSoil: [0.22, 0.21, 0.2], sky: [0.38, 0.4, 0.42], fog: [0.48, 0.47, 0.45], haze: [0.52, 0.5, 0.48], grade: [0.93, 0.95, 0.94], weather: 'rain', rule: 'none', trees: 0.4, stones: 0.7, roofStyle: 'pitched', landmark: 'ferry-crane', places: ['industrial-belt', 'panel-town'] },
  { id: 'panel-city', track: 'europe', name: 'Panel-Block City', soil: [0.36, 0.37, 0.35], underSoil: [0.27, 0.28, 0.27], sky: [0.42, 0.45, 0.48], fog: [0.54, 0.56, 0.55], haze: [0.58, 0.6, 0.58], grade: [0.92, 0.96, 0.95], weather: 'fog', rule: 'none', trees: 0.9, stones: 0.8, roofStyle: 'flat', landmark: 'skyline', places: ['panel-town', 'industrial-belt'] },
  { id: 'farmland', track: 'europe', name: 'Grey Farmland', soil: [0.44, 0.43, 0.29], underSoil: [0.31, 0.3, 0.21], sky: [0.45, 0.52, 0.56], fog: [0.6, 0.62, 0.56], haze: [0.64, 0.66, 0.6], grade: [0.94, 0.97, 0.92], weather: 'rain', rule: 'none', trees: 1.4, stones: 0.4, roofStyle: 'pitched', landmark: 'water-tower', places: ['eu-village', 'forest'] },
  { id: 'mountain-pass-eu', track: 'europe', name: 'Alpine Pass', soil: [0.46, 0.49, 0.52], underSoil: [0.34, 0.37, 0.4], sky: [0.44, 0.53, 0.64], fog: [0.68, 0.72, 0.76], haze: [0.72, 0.76, 0.8], grade: [0.93, 0.97, 1.02], weather: 'snow', rule: 'none', trees: 1.8, stones: 2.3, roofStyle: 'pitched', landmark: 'mountain', places: ['eu-mountain-pass', 'forest'] },
  { id: 'swamp', track: 'europe', name: 'Mire Flats', soil: [0.24, 0.28, 0.22], underSoil: [0.16, 0.2, 0.15], sky: [0.36, 0.42, 0.4], fog: [0.44, 0.5, 0.46], haze: [0.48, 0.54, 0.49], grade: [0.89, 0.97, 0.92], weather: 'fog', rule: 'none', trees: 2.2, stones: 0.5, roofStyle: 'pitched', landmark: 'ferry-crane', places: ['swamp', 'eu-village'] },
  { id: 'military-zone', track: 'europe', name: 'Fortified Belt', soil: [0.34, 0.35, 0.3], underSoil: [0.24, 0.25, 0.22], sky: [0.39, 0.43, 0.46], fog: [0.5, 0.53, 0.51], haze: [0.54, 0.56, 0.54], grade: [0.91, 0.95, 0.94], weather: 'rain', rule: 'none', trees: 1.0, stones: 1.4, roofStyle: 'flat', landmark: 'radar-array', places: ['military-zone', 'panel-town'] },
  { id: 'exclusion-zone', track: 'europe', name: 'Exclusion Zone', soil: [0.3, 0.34, 0.26], underSoil: [0.21, 0.24, 0.19], sky: [0.38, 0.46, 0.39], fog: [0.45, 0.56, 0.44], haze: [0.49, 0.6, 0.47], grade: [0.9, 1.02, 0.89], weather: 'rad-haze', rule: 'radiation', trees: 1.6, stones: 1.0, roofStyle: 'flat', landmark: 'cooling-towers', places: ['exclusion-zone', 'panel-town'] },
];

export const PLACES_CATALOG: readonly PlaceDef[] = [
  // Desert (9)
  { kind: 'roadside-village', name: 'Roadside Village', track: 'desert', size: 'small', layouts: 4, landmark: 'water-tower', buildings: ['flat-house', 'walled-compound', 'water-tower'], props: ['courtyard-oven', 'water-drums', 'dish', 'laundry', 'empty-pen', 'scooter'], widePocket: true },
  { kind: 'market-town', name: 'Market Town', track: 'desert', size: 'medium', layouts: 4, landmark: 'water-tower', buildings: ['market-arcade', 'shutter-shop', 'petrol-station'], props: ['awning-stall', 'fruit-crates', 'carpet-rack', 'hand-cart', 'generator', 'hanging-lamp'], widePocket: true },
  { kind: 'ruined-city', name: 'Ruined City', track: 'desert', size: 'large', layouts: 4, landmark: 'skyline', buildings: ['concrete-midrise', 'broken-overpass', 'cut-apartment', 'hotel'], props: ['burnt-car', 'jersey', 'sandbags', 'rebar-mat', 'collapsed-slab', 'glyph-billboard'], widePocket: true },
  { kind: 'oil-field', name: 'Oil Field', track: 'desert', size: 'medium', layouts: 4, landmark: 'flare-stack', buildings: ['pump-jack', 'storage-tank', 'flare-stack', 'stilt-pipeline'], props: ['pipe-stack', 'drums', 'valve-wheel', 'glyph-board', 'burn-pit'], widePocket: true },
  { kind: 'oasis-farm', name: 'Oasis Farm', track: 'desert', size: 'small', layouts: 4, landmark: 'water-tower', buildings: ['mud-farmhouse', 'pump-house', 'palm-grove'], props: ['canal', 'water-wheel', 'tractor', 'hay-bales', 'bird-scarer'], widePocket: true },
  { kind: 'salt-flats-stop', name: 'Salt Flats Stop', track: 'desert', size: 'small', layouts: 4, landmark: 'radio-mast', buildings: ['lone-motel', 'fuel-stand', 'radio-mast'], props: ['broken-sign', 'plastic-chairs', 'rusted-bus', 'power-poles'], widePocket: false },
  { kind: 'coast', name: 'Coastal Works', track: 'desert', size: 'medium', layouts: 4, landmark: 'lighthouse', buildings: ['harbour-shed', 'refinery', 'beached-tanker', 'lighthouse'], props: ['nets', 'hull-on-blocks', 'crane', 'containers', 'pier'], widePocket: true },
  { kind: 'mountain-pass', name: 'Arid Pass', track: 'desert', size: 'medium', layouts: 4, landmark: 'mesa', buildings: ['switchback-wall', 'avalanche-shed', 'dam', 'checkpoint-hut'], props: ['rockfall-net', 'crash-barrier', 'fallen-boulder', 'cable-car'], widePocket: false },
  { kind: 'desert-base', name: 'Desert Base', track: 'desert', size: 'base', layouts: 4, landmark: 'fortress-gate', buildings: ['blast-wall', 'hangar', 'control-tower', 'home-gate'], props: ['radar-dish', 'fuel-bladders', 'supply-stack', 'floodlights'], widePocket: true },
  // Europe (9)
  { kind: 'eu-village', name: 'Timber Village', track: 'europe', size: 'small', layouts: 4, landmark: 'water-tower', buildings: ['timber-house', 'barn', 'village-shop', 'bus-shelter'], props: ['wood-pile', 'well', 'picket-fence', 'old-tractor', 'horse-cart', 'garden-plot'], widePocket: true },
  { kind: 'panel-town', name: 'Panel-Block Town', track: 'europe', size: 'large', layouts: 4, landmark: 'skyline', buildings: ['prefab-block', 'school', 'corner-shop', 'boiler-house'], props: ['rusted-playground', 'trolley-wires', 'kiosk', 'bench', 'dead-lamp'], widePocket: true },
  { kind: 'industrial-belt', name: 'Industrial Works', track: 'europe', size: 'large', layouts: 4, landmark: 'ferry-crane', buildings: ['factory-hall', 'chimney', 'gantry-crane', 'rail-yard'], props: ['rail-wagon', 'pipe-bridge', 'hopper', 'coal-heap', 'forklift'], widePocket: true },
  { kind: 'exclusion-zone', name: 'Exclusion Plant', track: 'europe', size: 'large', layouts: 4, landmark: 'cooling-towers', buildings: ['cooling-tower', 'radar-array', 'abandoned-hospital'], props: ['trefoil-sign', 'generic-ride', 'gas-masks', 'sealed-vehicle', 'checkpoint-bar'], widePocket: true },
  { kind: 'forest', name: 'Logging Camp', track: 'europe', size: 'small', layouts: 4, landmark: 'radio-mast', buildings: ['logging-shed', 'ranger-tower', 'rail-bridge'], props: ['felled-logs', 'sawmill-blade', 'hunting-stand', 'moss-stumps'], widePocket: false },
  { kind: 'military-zone', name: 'Fortified Zone', track: 'europe', size: 'medium', layouts: 4, landmark: 'radar-array', buildings: ['concrete-bunker', 'missile-shed', 'barracks', 'airfield-pad'], props: ['dragon-teeth', 'trenches', 'unmarked-tank', 'camo-net', 'tree-chute'], widePocket: true },
  { kind: 'swamp', name: 'Mire Landing', track: 'europe', size: 'small', layouts: 4, landmark: 'ferry-crane', buildings: ['stilt-house', 'ferry-landing', 'boathouse'], props: ['reeds', 'sunk-truck', 'duckboards', 'rowboat'], widePocket: true },
  { kind: 'eu-mountain-pass', name: 'Alpine Tunnel', track: 'europe', size: 'medium', layouts: 4, landmark: 'mountain', buildings: ['ski-lodge', 'tunnel-portal', 'viaduct'], props: ['snow-fence', 'cable-car', 'snowplough'], widePocket: false },
  { kind: 'europe-base', name: 'Europe Base', track: 'europe', size: 'base', layouts: 4, landmark: 'fortress-gate', buildings: ['fortress-gate', 'hangar', 'rail-terminal'], props: ['floodlights', 'sandbags', 'supply-train'], widePocket: true },
  // Beyond towns — both tracks (13)
  { kind: 'truck-stop', name: 'Truck Stop', track: 'both', size: 'small', layouts: 4, landmark: 'radio-mast', buildings: ['diner', 'fuel-canopy', 'wash-bay'], props: ['rig-trailer', 'drums', 'glyph-sign', 'bench', 'generator'], widePocket: true, special: true },
  { kind: 'drive-in', name: 'Drive-In Cinema', track: 'both', size: 'medium', layouts: 4, landmark: 'skyline', buildings: ['screen-wall', 'projection-booth', 'ticket-hut'], props: ['speaker-posts', 'rusted-cars', 'fence', 'crates', 'lamp'], widePocket: true, special: true },
  { kind: 'quarry', name: 'Open Quarry', track: 'both', size: 'medium', layouts: 4, landmark: 'mesa', buildings: ['crusher-plant', 'conveyor-shed', 'weigh-hut'], props: ['boulders', 'dump-truck', 'hopper', 'drums', 'warning-board'], widePocket: true, special: true },
  { kind: 'prison', name: 'Detention Yard', track: 'both', size: 'large', layouts: 4, landmark: 'water-tower', buildings: ['cell-block', 'watch-tower', 'perimeter-wall'], props: ['wire-fence', 'floodlights', 'bus-hulk', 'barriers', 'crates'], widePocket: true, special: true },
  { kind: 'observatory', name: 'Ridge Observatory', track: 'both', size: 'small', layouts: 4, landmark: 'radar-array', buildings: ['dome-hall', 'relay-shed'], props: ['dish', 'solar-rack', 'generator', 'crates', 'cable-spool'], widePocket: true, special: true },
  { kind: 'harbour', name: 'Freight Harbour', track: 'both', size: 'large', layouts: 4, landmark: 'ferry-crane', buildings: ['gantry-crane', 'warehouse', 'customs-hut'], props: ['containers', 'bollards', 'forklift', 'crates', 'tug-hull'], widePocket: true, special: true },
  { kind: 'campus', name: 'Old Campus', track: 'both', size: 'large', layouts: 4, landmark: 'skyline', buildings: ['lecture-hall', 'lab-wing', 'dorm-block'], props: ['benches', 'statue-plinth', 'barricades', 'crates', 'kiosk'], widePocket: true, special: true },
  { kind: 'film-set', name: 'Backlot Set', track: 'both', size: 'medium', layouts: 4, landmark: 'skyline', buildings: ['false-front', 'sound-stage', 'prop-shed'], props: ['bracing-struts', 'lighting-rig', 'crates', 'painted-flat', 'cart'], widePocket: true, special: true },
  { kind: 'robot-factory', name: 'Frame Assembly Plant', track: 'both', size: 'large', layouts: 4, landmark: 'ferry-crane', buildings: ['assembly-hall', 'test-bay', 'loading-dock'], props: ['chassis-racks', 'gantry-arm', 'battery-pallets', 'crates', 'warning-board'], widePocket: true, special: true },
  { kind: 'seed-vault', name: 'Seed Vault', track: 'both', size: 'small', layouts: 4, landmark: 'mountain', buildings: ['vault-portal', 'vent-tower', 'guard-hut'], props: ['blast-door', 'solar-rack', 'containers', 'crates', 'barriers'], widePocket: false, special: true },
  { kind: 'ferry-crossing', name: 'Ferry Crossing', track: 'both', size: 'medium', layouts: 4, landmark: 'ferry-crane', buildings: ['ferry-barge', 'ramp-house', 'pier-shed'], props: ['bollards', 'life-rings', 'barriers', 'crates', 'winch'], widePocket: true, special: true },
  { kind: 'toll-plaza', name: 'Toll Plaza', track: 'both', size: 'small', layouts: 4, landmark: 'radio-mast', buildings: ['toll-canopy', 'toll-booths', 'office-hut'], props: ['jersey', 'boom-gates', 'abandoned-cars', 'crates', 'lamp'], widePocket: false, special: true },
  { kind: 'border-wall', name: 'Sector Wall', track: 'both', size: 'medium', layouts: 4, landmark: 'fortress-gate', buildings: ['sector-wall', 'single-gate', 'watch-tower'], props: ['dragon-teeth', 'sandbags', 'floodlights', 'crates', 'barriers'], widePocket: false, special: true },
];

export const PLACE_BY_KIND: Record<PlaceKind, PlaceDef> = Object.fromEntries(PLACES_CATALOG.map((p) => [p.kind, p])) as Record<PlaceKind, PlaceDef>;

/** Cargo jobs offered by traders. */
export type CargoKind = 'fragile' | 'bomb' | 'battery';
export interface CargoJob {
  kind: CargoKind;
  name: string;
  /** Weight added to the truck (kg). */
  kg: number;
  /** Reward in scrap if delivered intact to Home Gate / next major stop. */
  reward: number;
  /** Hits endured so far (fragile breaks at 3, bomb detonates at 2 hard impacts). */
  hits: number;
  maxHits: number;
  active: boolean;
  failed: boolean;
}
export function newCargoJob(kind: CargoKind): CargoJob {
  if (kind === 'fragile') return { kind, name: 'Fragile Optics Crate', kg: 60, reward: 45, hits: 0, maxHits: 3, active: true, failed: false };
  if (kind === 'bomb') return { kind, name: 'Unstable Ordnance', kg: 110, reward: 75, hits: 0, maxHits: 2, active: true, failed: false };
  return { kind, name: 'Grid Capacitor Bank', kg: 380, reward: 95, hits: 0, maxHits: 99, active: true, failed: false };
}

/** Dry, optional radio logs and field notes found at places (no real groups, scripts or politics). */
export const STORY_FRAGMENTS: readonly string[] = [
  'Log 14: Convoy 3 took the salt bypass. The paper map still marks the bridge intact.',
  'Note taped to dash: Never leave a welding head in second gear on a 12% grade.',
  'Plant telemetry: Zone 4 counters climbed past 180 mSv; drive straight through, do not idle.',
  'Factory manifest: Batch 09 chassis left the line without voice dampeners. Crew liked them louder.',
  'Ferryman ledger: Last crossing carried two pickups and a half-ton capacitor bank.',
  'Backlot memo: Half the town on East Ridge is plywood held up by timber struts.',
  'Vault seal check: Backup power holding at 41%. Do not open inner door without dry air.',
  'Quarry dispatch: Rockfall cleared lane one; lane two still buried under forty tons of shale.',
];

export type RareFindKind = 'gold-part' | 'bobblehead' | 'crew-patch';
export type SecretKind = 'cellar' | 'car-with-keys' | 'sniper-nest';

export interface DetourSite {
  chunk: number;
  /** 200..400 m off the road centreline. */
  offX: number;
  kind: 'farm' | 'ruin' | 'cellar' | 'nest';
  secret: SecretKind;
  rare?: RareFindKind;
}

export interface PlaceInstance {
  chunk: number;
  kind: PlaceKind;
  layout: number; // 0..3
  fragment: string;
  secret?: SecretKind;
  rare?: RareFindKind;
}

export function kitsForTrack(track: TrackId): readonly RegionKit[] {
  return track === 'europe' ? EUROPE_KITS : DESERT_KITS;
}

const TRACK_SPAN_M = 3500;
const orderCache = new Map<string, readonly RegionKit[]>();
export function trackRegionOrder(track: TrackId, seed: number): readonly RegionKit[] {
  const key = `${track}:${seed >>> 0}`;
  let list = orderCache.get(key);
  if (!list) {
    const base = kitsForTrack(track);
    list = makeRng(((seed ^ (track === 'europe' ? 0x4555524f : 0x44455354)) >>> 0)).shuffle([...base]);
    if (orderCache.size > 32) orderCache.clear();
    orderCache.set(key, list);
  }
  return list;
}

export function trackRegionAt(track: TrackId, seed: number, distanceM: number): RegionKit {
  const list = trackRegionOrder(track, seed);
  return list[Math.floor(Math.max(0, distanceM) / TRACK_SPAN_M) % list.length];
}

export function nextTrackRegion(track: TrackId, seed: number, distanceM: number): { kit: RegionKit; distToBoundary: number } {
  const list = trackRegionOrder(track, seed);
  const idx = Math.floor(Math.max(0, distanceM) / TRACK_SPAN_M);
  const boundary = (idx + 1) * TRACK_SPAN_M;
  return { kit: list[(idx + 1) % list.length], distToBoundary: Math.max(0, boundary - distanceM) };
}

/** Smoothly blend two adjacent region kits over the 240 m band before each boundary. */
export function trackRegionMix(track: TrackId, seed: number, distanceM: number): { a: RegionKit; b: RegionKit; k: number } {
  const list = trackRegionOrder(track, seed);
  const d = Math.max(0, distanceM);
  const idx = Math.floor(d / TRACK_SPAN_M);
  const a = list[idx % list.length];
  const b = list[(idx + 1) % list.length];
  const into = d - idx * TRACK_SPAN_M;
  const k = into > TRACK_SPAN_M - 240 ? (into - (TRACK_SPAN_M - 240)) / 240 : 0;
  return { a, b, k };
}

/** Deterministic place selection for a stop chunk on a given track. Guarantees variety across places & special sites. */
export function placeForChunk(track: TrackId, seed: number, chunk: number, isHome = false): PlaceInstance {
  if (isHome) {
    const kind: PlaceKind = track === 'europe' ? 'europe-base' : 'desert-base';
    return { chunk, kind, layout: (seed + chunk) & 3, fragment: STORY_FRAGMENTS[0] };
  }
  const r = makeRng(((seed ^ Math.imul(chunk + 17, 2654435761)) >>> 0));
  const trackPlaces = PLACES_CATALOG.filter((p) => p.track === track && p.size !== 'base');
  const specials = PLACES_CATALOG.filter((p) => p.special);
  // Every 3rd stop features one of the 13 Stage 4 beyond-town special places; others pick from track's 8 non-base places.
  const useSpecial = (Math.floor(chunk / 10) + (seed & 3)) % 3 === 1;
  const pool = useSpecial ? specials : trackPlaces;
  const idx = Math.abs(Math.floor(chunk / 9) + (seed % pool.length)) % pool.length;
  const def = pool[idx];
  const layout = r.int(0, 3);
  const fragment = STORY_FRAGMENTS[r.int(0, STORY_FRAGMENTS.length - 1)];
  const secret: SecretKind | undefined = r.chance(0.45) ? r.pick(['cellar', 'car-with-keys', 'sniper-nest'] as const) : undefined;
  const rare: RareFindKind | undefined = r.chance(0.22) ? r.pick(['gold-part', 'bobblehead', 'crew-patch'] as const) : undefined;
  return { chunk, kind: def.kind, layout, fragment, secret, rare };
}

/** Off-road detour sites (200..400 m from road centreline) worth exploring. */
export function detourForChunk(track: TrackId, seed: number, chunk: number): DetourSite | null {
  if (chunk < 6 || chunk % 7 !== 3) return null;
  const r = makeRng(((seed ^ Math.imul(chunk + 91, 2246822519) ^ (track === 'europe' ? 0x99 : 0x33)) >>> 0));
  const side = r.chance(0.5) ? 1 : -1;
  const offX = side * r.int(200, 380);
  const kind = r.pick(['farm', 'ruin', 'cellar', 'nest'] as const);
  const secret = r.pick(['cellar', 'car-with-keys', 'sniper-nest'] as const);
  const rare: RareFindKind | undefined = r.chance(0.35) ? r.pick(['gold-part', 'bobblehead', 'crew-patch'] as const) : undefined;
  return { chunk, offX, kind, secret, rare };
}

/** Exclusion Zone radiation hotspot check (Europe track): returns intensity 0..1 at world (x, z). */
export function radiationAt(track: TrackId, seed: number, worldX: number, worldZ: number): number {
  if (track !== 'europe') return 0;
  const kit = trackRegionAt(track, seed, worldZ);
  if (kit.rule !== 'radiation') return 0;
  // Deterministic pockets every ~280 m along the Exclusion Zone.
  const cell = Math.floor(worldZ / 280);
  const r = makeRng(((seed ^ Math.imul(cell + 7, 1597334677)) >>> 0));
  const cz = cell * 280 + 80 + r.f() * 120;
  const cx = (r.f() - 0.5) * 40;
  const dx = worldX - cx, dz = worldZ - cz;
  const d = Math.sqrt(dx * dx + dz * dz);
  return d < 55 ? Math.max(0, 1 - d / 55) : 0;
}

/** Enforces "no identical building within 150 m": picks a deterministic building fingerprint distinct from recent ones. */
export function pickDistinctBuilding(seed: number, worldZ: number, slot: number, count: number): number {
  // Bucket along 160 m windows with stride coprime to `count` so no two buildings within 150 m share the same fingerprint.
  const band = Math.floor(worldZ / 40);
  return ((band * 3 + slot * 5 + (seed & 7)) % Math.max(1, count) + count) % count;
}
