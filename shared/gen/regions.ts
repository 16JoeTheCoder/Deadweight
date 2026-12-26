// Slice 10 Stage 4: 8 Long Haul regions (palette, sky, weather, ambient) and region-kit towns & cities
// (hamlet, village, market-town, city × 4 layout patterns + city districts + environmental story props).
import { makeRng } from './kit.ts';

export type RegionId = 'desert' | 'ruined-city' | 'pine-forest' | 'coast' | 'mountain-pass' | 'industrial-belt' | 'farmland' | 'salt-flats';
export type PlaceSize = 'hamlet' | 'village' | 'market-town' | 'city';
export type CityDistrict = 'old-town' | 'high-rises' | 'stadium' | 'industrial-port' | 'highway-interchange';

export interface RegionDef {
  id: RegionId;
  name: string;
  soil: [number, number, number];
  sky: [number, number, number];
  fog: [number, number, number];
  weather: 'clear' | 'dust' | 'rain';
  time: 'day' | 'dusk' | 'night';
  landmarks: readonly string[];
  stories: readonly string[];
}

export const REGIONS: readonly RegionDef[] = [
  { id: 'desert', name: 'Red Desert', soil: [0.68, 0.56, 0.39], sky: [0.76, 0.72, 0.62], fog: [0.74, 0.64, 0.49], weather: 'dust', time: 'day', landmarks: ['Water Tower', 'Red Mesa', 'Sun Relay'], stories: ['Overturned convoy', 'Dry well last stand', 'Sandbag roadblock'] },
  { id: 'ruined-city', name: 'Ruined City', soil: [0.46, 0.44, 0.42], sky: [0.52, 0.54, 0.58], fog: [0.48, 0.47, 0.46], weather: 'dust', time: 'dusk', landmarks: ['Clock Tower', 'Collapsed Overpass', 'Broken Dome'], stories: ['Crashed bus barricade', 'Last stand at the school', 'Evacuation checkpoint'] },
  { id: 'pine-forest', name: 'Pine Forest', soil: [0.32, 0.38, 0.25], sky: [0.58, 0.66, 0.72], fog: [0.52, 0.59, 0.56], weather: 'rain', time: 'day', landmarks: ['Fire Lookout', 'Timber Mill', 'Ranger Station'], stories: ['Felled pine roadblock', 'Abandoned logging camp', 'Burned ranger truck'] },
  { id: 'coast', name: 'Broken Coast', soil: [0.56, 0.54, 0.45], sky: [0.62, 0.71, 0.78], fog: [0.64, 0.69, 0.72], weather: 'rain', time: 'dusk', landmarks: ['Turning Lighthouse', 'Beached Freighter', 'Pier Crane'], stories: ['Flooded causeway', 'Lifeboat pileup', 'Sea-wall defence'] },
  { id: 'mountain-pass', name: 'Mountain Pass', soil: [0.48, 0.47, 0.48], sky: [0.64, 0.69, 0.76], fog: [0.66, 0.69, 0.74], weather: 'clear', time: 'day', landmarks: ['Switchback Arch', 'Snow Tunnel', 'Cable Pylon'], stories: ['Rockslide detour', 'Avalanche bunker', 'Frozen convoy'] },
  { id: 'industrial-belt', name: 'Industrial Belt', soil: [0.42, 0.39, 0.36], sky: [0.48, 0.45, 0.42], fog: [0.52, 0.46, 0.40], weather: 'dust', time: 'dusk', landmarks: ['Cooling Towers', 'Refinery Stack', 'Gantry Yard'], stories: ['Spilled tanker line', 'Factory gate breach', 'Welded crane wall'] },
  { id: 'farmland', name: 'Silent Farmland', soil: [0.52, 0.47, 0.31], sky: [0.74, 0.76, 0.68], fog: [0.71, 0.69, 0.58], weather: 'clear', time: 'day', landmarks: ['Grain Silos', 'Windmill Row', 'Red Barn'], stories: ['Harvester barricade', 'Barn roof siege', 'Crop-duster wreck'] },
  { id: 'salt-flats', name: 'White Salt Flats', soil: [0.84, 0.82, 0.78], sky: [0.82, 0.85, 0.88], fog: [0.84, 0.83, 0.79], weather: 'clear', time: 'day', landmarks: ['Radar Dish', 'Speed Marker', 'Salt Dredger'], stories: ['Mirage wreck line', 'Dry-lake runway', 'Solar array ruins'] },
];

export const REGION_SPAN_M = 3500; // Region changes every ~3.5 km along the Long Haul!
const DISTRICTS: readonly CityDistrict[] = ['old-town', 'high-rises', 'stadium', 'industrial-port', 'highway-interchange'];

export function regionAt(seed: number, distanceM: number): RegionDef {
  const idx = Math.floor(Math.max(0, distanceM) / REGION_SPAN_M);
  const r = makeRng((seed ^ 0x52454749) >>> 0);
  const order = r.shuffle([...REGIONS]);
  return order[idx % order.length];
}

export interface RegionPlace {
  name: string;
  region: RegionId;
  size: PlaceSize;
  layoutPattern: 0 | 1 | 2 | 3;
  district: CityDistrict | null;
  landmark: string;
  story: string;
  z: number;
  lengthM: number;
  lootScale: number;
}

/** Generate a seeded town or city from its region kit (4 layout patterns per size, landmark, story, districts for cities). */
export function makeRegionPlace(seed: number, distanceM: number, size: PlaceSize): RegionPlace {
  const reg = regionAt(seed, distanceM);
  const r = makeRng((seed ^ Math.floor(distanceM) ^ 0x504c4143) >>> 0);
  const layoutPattern = r.int(0, 3) as 0 | 1 | 2 | 3;
  const district = size === 'city' ? r.pick(DISTRICTS) : null;
  const lengthM = size === 'city' ? r.int(1600, 2600) : size === 'market-town' ? r.int(420, 680) : size === 'village' ? r.int(240, 380) : r.int(120, 200);
  const lootScale = size === 'city' ? 4 : size === 'market-town' ? 3 : size === 'village' ? 2 : 1;
  return {
    name: `${reg.name.split(' ')[0]} ${size === 'city' ? 'Metro' : size === 'market-town' ? 'Market' : size === 'village' ? 'Crossing' : 'Hamlet'}`,
    region: reg.id,
    size,
    layoutPattern,
    district,
    landmark: r.pick(reg.landmarks),
    story: r.pick(reg.stories),
    z: distanceM,
    lengthM,
    lootScale,
  };
}
