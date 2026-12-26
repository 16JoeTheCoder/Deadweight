// The eight regions of the Long Haul: a name and three colours each. They follow one another every few kilometres,
// in an order that comes from the road's seed.
import { makeRng } from './kit.ts';

export type RegionId = 'desert' | 'ruined-city' | 'pine-forest' | 'coast' | 'mountain-pass' | 'industrial-belt' | 'farmland' | 'salt-flats';
export type RGB = [number, number, number];

export interface RegionDef {
  id: RegionId;
  name: string;
  soil: RGB;
  sky: RGB;
  fog: RGB;
  /** Share of the usual dead trees and stones by the road. */
  trees: number; stones: number;
}

export const REGIONS: readonly RegionDef[] = [
  { id: 'desert', name: 'Red Desert', soil: [0.74, 0.47, 0.29], sky: [0.66, 0.62, 0.6], fog: [0.82, 0.6, 0.42], trees: 0.5, stones: 1.4 },
  { id: 'ruined-city', name: 'Ruined City', soil: [0.43, 0.42, 0.42], sky: [0.42, 0.45, 0.52], fog: [0.52, 0.51, 0.51], trees: 0.6, stones: 0.7 },
  { id: 'pine-forest', name: 'Pine Forest', soil: [0.29, 0.34, 0.2], sky: [0.4, 0.54, 0.66], fog: [0.46, 0.56, 0.5], trees: 3.5, stones: 0.8 },
  { id: 'coast', name: 'Broken Coast', soil: [0.6, 0.58, 0.47], sky: [0.4, 0.6, 0.8], fog: [0.62, 0.72, 0.8], trees: 0.4, stones: 1.2 },
  { id: 'mountain-pass', name: 'Mountain Pass', soil: [0.47, 0.47, 0.52], sky: [0.33, 0.48, 0.74], fog: [0.66, 0.71, 0.82], trees: 1, stones: 2.2 },
  { id: 'industrial-belt', name: 'Industrial Belt', soil: [0.33, 0.29, 0.26], sky: [0.42, 0.36, 0.3], fog: [0.54, 0.43, 0.32], trees: 0.3, stones: 0.6 },
  { id: 'farmland', name: 'Silent Farmland', soil: [0.55, 0.49, 0.25], sky: [0.46, 0.6, 0.72], fog: [0.76, 0.73, 0.52], trees: 1.2, stones: 0.3 },
  { id: 'salt-flats', name: 'White Salt Flats', soil: [0.9, 0.89, 0.86], sky: [0.42, 0.58, 0.84], fog: [0.86, 0.87, 0.86], trees: 0, stones: 0.2 },
];

/** Metres a region runs for, and over how many the next one takes its place. */
export const REGION_SPAN_M = 3500, REGION_BLEND_M = 200;

let cached = -1;
let order: readonly RegionDef[] = REGIONS;
/** The regions in the order this road meets them. Kept for the last seed asked about, so asking costs nothing. */
function orderOf(seed: number): readonly RegionDef[] {
  if (seed !== cached) { cached = seed; order = makeRng((seed ^ 0x52454749) >>> 0).shuffle([...REGIONS]); }
  return order;
}

export function regionAt(seed: number, distanceM: number): RegionDef {
  return orderOf(seed)[Math.floor(Math.max(0, distanceM) / REGION_SPAN_M) % REGIONS.length];
}

/** At `z`: the two regions either side of the nearest seam, and how far over to the second one (0 to 1). */
export interface RegionMix { a: RegionDef; b: RegionDef; k: number }
export function regionMix(seed: number, z: number, out: RegionMix = { a: REGIONS[0], b: REGIONS[0], k: 0 }): RegionMix {
  const seam = Math.max(1, Math.round(z / REGION_SPAN_M)), o = orderOf(seed);
  const u = Math.max(0, Math.min(1, (z - seam * REGION_SPAN_M) / REGION_BLEND_M + 0.5));
  out.a = o[(seam - 1) % REGIONS.length]; out.b = o[seam % REGIONS.length]; out.k = u * u * (3 - 2 * u);
  return out;
}
