// Models that are fetched on the way: what is solid about each of them, where they stand along a road, and which pack holds them.
// The solid boxes are the rules' truth on server and screen; they also stand in for a model until it has come, and make its shape on the horizon.
import type { Mat } from '../collide.ts';
import { CHUNK } from '../frame.ts';
import type { Highway } from './highway.ts';
import { makeRng, type Kit } from './kit.ts';
import { networkOf } from './network.ts';
import { trackRegionAt, type TrackId } from './tracks.ts';

/** Material, then the middle of its foot, then its size: x away from the road, y up, z along the road. */
export type Block = readonly [Mat, number, number, number, number, number, number];
export type Pack = 'heroes' | 'common' | 'desert' | 'europe';
export type HeroKind = 'overpass' | 'motel-sign' | 'wind-turbine' | 'giant-tank' | 'tall-mast' | 'dock-crane' | 'dry-ferry'
  | 'airship' | 'dam-wall' | 'viaduct' | 'radio-dish';
export type PropKind = 'gas-canopy' | 'price-board' | 'transformer' | 'battery-cradle' | 'flood-tower' | 'bolt-board' | 'yard-fence' | 'bus-bar'
  | 'billboard' | 'pylon' | 'guardrail' | 'gantry' | 'pumpjack' | 'grain-silo' | 'road-shack' | 'dead-pump' | 'bus-shelter' | 'brick-stack' | 'stone-wall' | 'rail-signal'
  | 'bus-wreck' | 'plane-tail' | 'sprinkler' | 'field-pump' | 'hay-cart' | 'bee-hives' | 'boat-trailer' | 'phone-box'
  | HouseKind;
/** Buildings beside the open road. */
export type HouseKind = 'mud-house' | 'shop-row' | 'garage' | 'shell-house' | 'farmhouse' | 'barn' | 'brick-shop' | 'panel-block' | 'cafe' | 'depot' | 'terrace' | 'mill'
  | 'road-inn' | 'compound' | 'tank-house' | 'frame-house' | 'truck-wash' | 'arcade' | 'wind-house' | 'bank-hall'
  | 'log-house' | 'tavern' | 'fire-station' | 'rail-station' | 'school' | 'brick-tower' | 'greenhouses' | 'saw-mill';
export type ArtName = HeroKind | PropKind;
export interface ArtDef {
  pack: Pack;
  solid: readonly Block[];
  /** Seen but not touched: only drawn on the horizon and while the model is on its way. */
  loose?: readonly Block[];
}
const sym = (...b: Block[]): Block[] => b.flatMap((q) => [q, [q[0], -q[1], q[2], q[3], q[4], q[5], q[6]] as Block]);
/** Same on all four corners. */
const quad = (m: Mat, x: number, z: number, y: number, w: number, h: number): Block[] => sym([m, x, y, z, w, h, w], [m, x, y, -z, w, h, w]);

export const ART: Record<ArtName, ArtDef> = {
  // Heroes. Feet go well into the ground, which is never quite flat.
  overpass: { pack: 'heroes', solid: [
    ...sym(['concrete', 13.5, -3, 0, 2.2, 11.6, 7]), ['concrete', -32, -3, 0, 2.2, 11.6, 7], ['concrete', 0, 8.6, 0, 36, 1.5, 11], ['concrete', -31, 8.6, 0, 24, 1.5, 11], ['concrete', 32, -3, 0, 2.2, 7, 7],
    // The fallen end: a slab leaning from the last pier to the ground, in steps.
    ['concrete', 20.5, 6.4, 0, 5, 1.6, 11], ['concrete', 25.5, 3.9, 0, 5, 1.9, 11], ['concrete', 30.5, 1.4, 0, 5, 1.9, 11], ['rubble', 36, -1, 0, 6, 1.9, 9],
  ] },
  'motel-sign': { pack: 'heroes', solid: [...sym(['metal', 1.7, -2, 0, 0.5, 13, 0.5] as Block), ['metal', 0, 7, 0, 7.2, 4.6, 0.7], ['metal', 0.6, 4.4, 0, 5, 1.7, 0.5]], loose: [['metal', 0, 11.6, 0, 4, 2.4, 0.6]] },
  'wind-turbine': { pack: 'heroes', solid: [['concrete', 0, -3, 0, 7, 3.6, 7], ['plaster', 0, 0.6, 0, 3.6, 22, 3.6], ['plaster', 0, 22.6, 0, 2.9, 38, 2.9], ['plaster', 0, 60, 0.8, 3.4, 3.4, 9]],
    loose: [['plaster', 0, 61, -4.6, 1.8, 30, 0.6], ['plaster', -13, 47, -4.6, 26, 1.8, 0.6], ['plaster', 13, 47, -4.6, 26, 1.8, 0.6]] },
  'giant-tank': { pack: 'heroes', solid: [...quad('metal', 7.6, 7.6, -3, 1.1, 27), ['metal', 0, -2, 0, 2.4, 26, 2.4], ['metal', 0, 23, 0, 17, 13, 17], ['metal', 0, 36, 0, 9, 3.4, 9]] },
  'tall-mast': { pack: 'heroes', solid: [['concrete', 0, -3, 0, 5, 3.6, 5], ['metal', 0, 0.6, 0, 1.9, 92, 1.9], ['metal', 6.5, -2, 3, 4.6, 4.8, 3.4]], loose: [['metal', 0, 60, 0, 3.4, 2.4, 3.4], ['metal', 0, 78, 0, 3, 2, 3]] },
  'dock-crane': { pack: 'heroes', solid: [...quad('metal', 8.5, 7, -3, 1.4, 33), ...sym(['metal', 8.5, 9.6, 0, 1.2, 1.3, 14] as Block), ['metal', 0, 29.5, 0, 19, 2.2, 15], ['metal', 0, 32, 0, 5.4, 4.4, 58], ['metal', 0, 36, -3, 4.2, 14, 4.2]] },
  'dry-ferry': { pack: 'heroes', solid: [['metal', 0, -2, 0, 12.5, 7.6, 44], ['metal', 0, -1, -25.5, 8, 7.6, 8], ['plaster', 0, 5.6, 4, 10.4, 3, 28], ['plaster', 0, 8.6, 1, 8.6, 2.8, 17], ['plaster', 0, 11.4, -4, 7.4, 2.7, 5.4], ['metal', 0, 11.4, 6, 3, 6.4, 4.2]] },
  // The airship's ribs are only solid where they come down to the ground.
  airship: { pack: 'heroes', solid: [['metal', 0.4, -0.6, -16, 1.6, 1, 38], ['metal', 1.6, -0.6, 21, 1.6, 1, 26], ['plaster', 0, -0.9, -24, 3.7, 2.9, 9], ...[[-28, 8.4], [-21, 9.6], [-14, 10.2], [-7, 10.5], [0, 11.6], [7, 12.2], [14, 11], [21, 9.4], [28, 7.6]].flatMap(([z, x]) => sym(['metal', x, -0.5, z, 0.7, 6.4, 0.5])), ...sym(['metal', 11.7, -0.5, -9, 1.9, 3.7, 4]), ['metal', -15.5, -0.5, 6, 3, 2, 3.4]],
    loose: [['canvas', 0, 6, -12, 19, 9, 34], ['canvas', 0, 15, -12, 11, 2, 32], ['canvas', 1, 5, 22, 15, 9, 26], ['metal', 0.8, 14, 33, 0.5, 9, 9]] },
  'dam-wall': { pack: 'heroes', solid: [...[-28.6, 28.6].map((z): Block => ['concrete', 0, -3, z, 8.8, 20.9, 36.8]), ['concrete', -5, -3, -28, 10, 9, 34], ['concrete', -5, -3, 28, 10, 9, 34], ['concrete', 0, -3, 0, 8.8, 15.2, 20.4], ['concrete', -6, -3, 0, 7, 8, 21], ['concrete', -12.5, -3, 0, 9, 3.6, 21], ['metal', -1, 12.2, 0, 1, 5.5, 20], ['concrete', 0.2, 18.4, 0, 5, 1.6, 21], ['concrete', -12, -2, 21, 5.2, 6.4, 8.2], ['metal', -11.4, -1.5, 27.5, 11.6, 3.4, 4.6], ...[-46, 46].map((z): Block => ['rubble', -3, -3, z, 14, 13, 9])] },
  viaduct: { pack: 'heroes', solid: [...[-36, -12, 12].map((x): Block => ['rubble', x, -6, 0, 4.4, 14, 7]), ['rubble', 36, -6, 0, 4.4, 15.8, 7], ...[-36, -12, 12].map((x): Block => ['rubble', x, 8, 0, 7, 6, 5.8]), ['rubble', -20.2, 14, 0, 79.6, 3.7, 6.2], ['metal', 21.4, 13.6, 0, 6.4, 5.6, 2.7], ['rubble', 25, -1, 0, 13, 2.4, 8], ['rubble', -62.5, -6, 0, 9, 23, 7]] },
  'radio-dish': { pack: 'heroes', solid: [['concrete', 0, -3, 0, 17, 3.4, 17], ...quad('metal', 5, 5.6, 0.3, 1.8, 6.6), ['plaster', 0.2, 7, 0, 5.4, 3, 5.6], ['metal', 0, 10, 0, 3.4, 6.6, 8], ['plaster', 1.6, 15.6, 0, 8, 4, 15], ['plaster', -10.6, -1.2, 9.4, 4.8, 4.5, 6.2], ['wood', -10.6, -0.2, -1, 1, 1.8, 3]], loose: [['plaster', 8.4, 23, 0, 3.4, 7, 21], ['plaster', 0.5, 20.4, 0, 6.6, 3.4, 23], ['plaster', -8, 12, 0, 4, 5, 19]] },
  // Pumps under a roof. Same boxes the station always had.
  'gas-canopy': { pack: 'common', solid: [['concrete', 0, 0, 0, 20, 0.3, 32], ...sym(['metal', 6.5, 0, -9, 0.7, 5.4, 0.7], ['metal', 6.5, 0, 9, 0.7, 5.4, 0.7]), ['metal', 0, 5.2, 0, 16, 0.84, 23],
    ...[-5.5, 0, 5.5].flatMap((z): Block[] => [['concrete', 0, 0, z, 3.6, 0.5, 1.4], ['metal', 0, 0.5, z, 1, 1.5, 0.8]])] },
  'price-board': { pack: 'common', solid: [['metal', 0, 0, 0, 0.35, 7, 0.35], ['plaster', 0, 5.4, 0, 2.6, 2.4, 0.3]] },
  transformer: { pack: 'common', solid: [['metal', 0, 0, 0, 2.6, 2.7, 2.4], ...[-0.7, 0, 0.7].map((x): Block => ['metal', x, 2.7, 0, 0.16, 1.1, 0.16])], loose: sym(['metal', 1.42, 0.4, 0, 0.18, 1.8, 2.1]) },
  'battery-cradle': { pack: 'common', solid: [['metal', 0, 0, 0, 0.9, 0.9, 1.5]] },
  'flood-tower': { pack: 'common', solid: [['metal', 0, 0, 0, 0.4, 9, 0.4], ['metal', 0, 9, 0, 0.7, 0.8, 2.2]] },
  'bolt-board': { pack: 'common', solid: [['metal', 0, 0, 0, 0.3, 6.6, 0.3], ['plaster', 0, 5, 0, 2.2, 2.6, 0.26]] },
  // One bay of a fence, 7 m along x.
  'yard-fence': { pack: 'common', solid: [['metal', 0, 0, 0, 7, 2.4, 0.12]] },
  'bus-bar': { pack: 'common', solid: [['metal', 0, 3.8, 0, 0.2, 0.16, 21]] },
  billboard: { pack: 'common', solid: [['metal', 0, -1, -3.4, 0.4, 5, 0.4], ['metal', 0, -1, 3.4, 0.4, 5, 0.4], ['wood', 0, 3.6, 0, 0.5, 4, 10]] },
  pylon: { pack: 'common', solid: quad('metal', 2.6, 2.6, -1.5, 0.5, 9), loose: [['metal', 0, 7.5, 0, 2.2, 19, 2.2], ['metal', 0, 18, 0, 13, 0.7, 0.8], ['metal', 0, 22, 0, 9, 0.6, 0.7]] },
  guardrail: { pack: 'common', solid: [['metal', 0, 0, 0, 0.3, 0.85, 12]] },
  gantry: { pack: 'common', solid: [...sym(['metal', 10.4, -1, 0, 0.8, 7.6, 0.8] as Block), ['metal', 0, 6.5, 0, 21.6, 1, 0.9], ['plaster', -4.6, 5.6, 0.5, 6.4, 2.6, 0.24]] },
  pumpjack: { pack: 'desert', solid: [['concrete', 0, -0.8, 0, 2.6, 1.2, 9], ['metal', 0, 0.4, 0.6, 1.8, 5, 2.4], ['metal', 0, 0.4, 3.4, 2, 1.7, 2.2]], loose: [['metal', 0, 5.2, 0.4, 0.5, 0.8, 9]] },
  'grain-silo': { pack: 'desert', solid: [['metal', 0, -1, 0, 5.4, 10, 5.4], ['metal', 0, 9, 0, 3, 1.5, 3], ['metal', 5.4, -1, 0.6, 4, 7.4, 4]] },
  'road-shack': { pack: 'desert', solid: [['wood', 0.4, -0.6, 0, 4.6, 3.6, 6.4], ['metal', -3, 2.5, 0, 2.8, 0.2, 6.6]] },
  'dead-pump': { pack: 'desert', solid: [['metal', 0, -0.4, 0, 0.9, 2.2, 0.6], ['concrete', 0, -0.4, 0, 2, 0.6, 1.4]] },
  'bus-shelter': { pack: 'europe', solid: [['concrete', 1.1, -0.4, 0, 0.25, 3, 4.6], ['concrete', 0, -0.4, 2.2, 2.2, 3, 0.25], ['concrete', 0, -0.4, -2.2, 2.2, 3, 0.25], ['concrete', -0.2, 2.6, 0, 3.2, 0.25, 5.4], ['wood', 0.7, 0.1, 0, 0.45, 0.4, 3.4]] },
  'brick-stack': { pack: 'europe', solid: [['rubble', 0, -1, 0, 4, 9, 4], ['rubble', 0, 8, 0, 2.9, 14, 2.9]] },
  'stone-wall': { pack: 'europe', solid: [['rubble', 0, -0.6, 0, 0.7, 1.7, 9]] },
  'rail-signal': { pack: 'europe', solid: [['metal', 0, -0.4, 0, 0.3, 5, 0.3], ['metal', 0.8, -0.4, 0, 0.8, 1.7, 0.7]] },
  'bus-wreck': { pack: 'desert', solid: [['metal', 0, -0.4, -0.3, 2.6, 3.3, 10.4], ['metal', 0, 2.8, -1.8, 2, 0.6, 4.2]] },
  'plane-tail': { pack: 'desert', solid: [['metal', 0, -0.5, -2.9, 4, 4.4, 5], ['metal', -0.2, 0.6, 1.6, 2.6, 3, 4.4], ['metal', -1, 3.4, 3.4, 0.7, 5, 3.2], ['metal', -0.8, 2.4, 4, 7.6, 1, 1.8], ['wood', -3, -0.2, -1.8, 1.6, 0.9, 2]] },
  sprinkler: { pack: 'desert', solid: [...[-7.4, -3.7, 3.7].map((z): Block => ['metal', 0, -0.1, z, 2.6, 2.8, 0.2]), ['metal', 0, -0.1, 0, 1.3, 1.6, 2.6], ['metal', 0, 1.35, -2, 0.25, 0.3, 13.2]] },
  'field-pump': { pack: 'desert', solid: [['metal', 0, -0.4, 0, 2, 1.8, 3.8], ['plaster', 4.45, -0.6, 0.6, 2.3, 1.95, 4.4], ['metal', 1.9, 1.55, 0.86, 3.2, 0.4, 0.4]] },
  'hay-cart': { pack: 'europe', solid: [['canvas', 0.4, -0.3, -2.4, 3.6, 3, 3.6], ['canvas', 0.4, 2.7, -2.4, 1.8, 1.4, 1.8], ['wood', 0, -0.1, 2.6, 2.2, 2.2, 3.6]] },
  'bee-hives': { pack: 'europe', solid: [['wood', 0, -0.4, 0, 0.9, 1.7, 7], ['wood', 1.2, -0.4, 4.6, 1.2, 2.6, 1.4]] },
  'boat-trailer': { pack: 'europe', solid: [['wood', 0, -0.1, -0.2, 1.7, 1.7, 5]] },
  'phone-box': { pack: 'europe', solid: [['metal', 0.3, -0.4, -1.2, 0.9, 2.3, 1.7], ['metal', 0.25, -0.4, 1.2, 1.1, 3, 1.1], ['wood', 1.3, -0.4, 0, 0.25, 7.2, 0.25]] },
  // Buildings: fronts towards the road (-x), feet deep enough for uneven land. Nobody goes in.
  'mud-house': { pack: 'desert', solid: [['plaster', 0, -1.4, 0, 8.2, 5.8, 10.2], ['plaster', 0, -1.4, 5.5, 6.4, 3.2, 1], ['metal', 1.8, 4.4, -2.4, 1.4, 1.8, 1.4]] },
  'shop-row': { pack: 'desert', solid: [['plaster', 0, -1.4, 0, 8.6, 9, 13], ['plaster', -4.9, 3.5, -1.3, 1.5, 1.2, 3.4], ['plaster', 1.5, 7.6, -3.6, 2.8, 1.6, 3], ['metal', 1.5, 7.6, 3.9, 1.5, 1, 3.3]], loose: [['canvas', -5.1, 2.3, 3.1, 2, 0.5, 4.2]] },
  garage: { pack: 'desert', solid: [['plaster', 0.15, -1.4, 0, 8.6, 5.9, 12], ['metal', 0.15, 4.5, 0, 6, 0.8, 12.6], ['metal', 0.15, 5.3, 0, 2.6, 0.7, 12.6], ['dark', -5.2, 0, 0, 1, 1.4, 1.4]] },
  'shell-house': { pack: 'desert', solid: [['plaster', 0, -1.4, 3, 8.4, 4.9, 4.4], ['plaster', 3, 3.5, 5, 1.8, 1.4, 0.4], ['plaster', -2.4, 3.5, 5, 3.4, 2.4, 0.4], ['rubble', 0, -1.4, -2.2, 8.4, 2.2, 6], ['plaster', 4, 0.6, -1.4, 0.4, 2.2, 5]] },
  farmhouse: { pack: 'europe', solid: [['plaster', 0, -1.4, 0, 8.2, 4.7, 12.2], ['wood', 0, 3.3, 0, 7.6, 1.2, 12.6], ['wood', 0, 4.5, 0, 4.4, 1.1, 12.6], ['wood', 0, 5.6, 0, 1.6, 0.9, 12.6], ['rubble', 1.3, 5, 2.8, 0.9, 3, 0.9], ['wood', -5, 2.7, 0.8, 1.8, 0.5, 3.1]] },
  barn: { pack: 'europe', solid: [['wood', 0, -1.4, 0, 10.4, 6.4, 15], ['metal', 0, 5, 0, 8.6, 1.3, 15.8], ['metal', 0, 6.3, 0, 4.8, 1.2, 15.8], ['metal', 0, 7.5, 0, 1.6, 0.9, 15.8], ['wood', -6.6, -0.4, 6.4, 1.3, 1.6, 4]] },
  'brick-shop': { pack: 'europe', solid: [['rubble', 0, -1.4, 0, 8.4, 7.8, 10.1], ['dark', 0, 6.4, 0, 6.4, 1.2, 10.3], ['dark', 0, 7.6, 0, 2.8, 1.1, 10.3], ...[-4.6, 4.6].map((z): Block => ['rubble', 0.5, 7.6, z, 1.5, 2.6, 0.65])] },
  'panel-block': { pack: 'europe', solid: [['concrete', 0, -1.5, 0, 10, 11, 16.2], ['concrete', 1.5, 9.5, 0, 3.2, 1.6, 3.4], ...[-3.1, 3.1].map((z): Block => ['concrete', -5.65, 3, z, 1.4, 3.9, 2.7])] },
  cafe: { pack: 'desert', solid: [['plaster', 0.35, -1.4, 0, 7, 5.2, 12.8], ['wood', -4.75, 2.7, 0, 3.6, 0.5, 13], ['metal', -2.7, 3.8, 0, 0.3, 1.9, 5.6], ['metal', 1.8, 3.8, -3.2, 1.4, 1.8, 1.4], ...[-5.8, 5.8].map((z): Block => ['wood', -6.4, -0.6, z, 0.3, 3.4, 0.3])] },
  depot: { pack: 'desert', solid: [['metal', 0.6, -1.5, 0, 9.9, 7, 17.8], ['concrete', -5.6, -1.5, 0, 2.6, 2.5, 17], ['metal', 0.6, 5.5, 0, 6.4, 0.8, 18.4], ['metal', 0.6, 6.3, 0, 2.6, 0.7, 18.4]] },
  terrace: { pack: 'europe', solid: [['plaster', 0, -1.4, 0, 8, 7.2, 15], ['dark', 0, 5.8, 0, 6.2, 1.3, 15.2], ['dark', 0, 7.1, 0, 2.8, 1.4, 15.2]] },
  'road-inn': { pack: 'desert', solid: [['plaster', 0.45, -1.4, 0, 6.3, 8.1, 15.3], ['concrete', -3.75, 3.13, 0, 2.3, 0.2, 15.6], ['concrete', -3.7, 6.25, 0, 2.5, 0.22, 16], ...[-7.5, -3.75, 0, 3.75, 7.5].map((z): Block => ['plaster', -4.7, -0.5, z, 0.2, 6.8, 0.2]), ...[0, 1, 2].map((i): Block => ['concrete', -6.8 + i * 1.12, -0.6, 8.6, 1.12, 1.5 + i * 1.09, 1.2]), ['metal', -4.38, 7.4, -5.6, 0.3, 2.3, 4], ['plaster', 1.6, 6.47, 3.7, 1.5, 2.2, 3.3]] },
  compound: { pack: 'desert', solid: [['plaster', -5.6, -1.4, -5.75, 0.7, 4.2, 5.4], ['plaster', -5.6, -1.4, 2.9, 0.7, 4.2, 3.6], ['wood', -5.7, -1.4, -1, 0.6, 5.2, 4.2], ['plaster', 5.6, -1.4, 0, 0.65, 4.1, 16.8], ...[-8.1, 8.1].map((z): Block => ['plaster', 0, -1.4, z, 11, 4.2, 0.65]), ['plaster', -4.5, -1.4, 6.9, 3, 6.9, 3.1], ['plaster', 2.6, -1.4, -3.6, 5, 5.7, 8], ['plaster', 3.2, 4.3, -5.4, 3.2, 1.9, 3.4], ['wood', 2, -0.5, 4.2, 0.35, 6.5, 0.35]], loose: [['wood', -4.5, 7, 6.9, 3.9, 0.2, 4]] },
  'tank-house': { pack: 'desert', solid: [['concrete', 0, -1.4, 0, 7.2, 1.6, 7.2], ['plaster', 0, 0.2, 0, 6.2, 3.3, 6.2], ...quad('concrete', 2.55, 2.55, 3.5, 0.5, 6.4), ['concrete', 0, 9.8, 0, 6.6, 3.9, 6.6], ['concrete', 0, 13.7, 0, 3, 0.8, 3]] },
  'frame-house': { pack: 'desert', solid: [['concrete', 0, -1.4, 0, 9.4, 1.55, 13.4], ...[-4, 0, 4].flatMap((x) => [-6, -2, 2, 6].map((z): Block => ['concrete', x, 0.1, z, 0.42, x === 4 && z < 6 ? 8.6 : 6.4, 0.42])), ['concrete', 0, 2.8, 0, 9.2, 0.54, 13.2], ['concrete', 0, 6, -1.4, 9.2, 0.54, 10.4], ['concrete', 2, 8.8, -4, 4.6, 0.32, 4.7], ['rubble', 3.95, 0.1, -2, 0.3, 2.7, 7.6], ['wood', -5.2, 2.9, -3.2, 0.8, 0.1, 4.9]], loose: [['concrete', 2.2, 0.1, 0, 1.2, 3, 3]] },
  'truck-wash': { pack: 'desert', solid: [['concrete', 0, -1.4, 0, 12.4, 1.52, 14.6], ...[-6.2, -2.1, 2.1, 6.2].flatMap((z): Block[] => [['metal', -4.6, 0, z, 0.4, 5.8, 0.4], ['metal', 1.2, 0, z, 0.4, 5.8, 0.4]]), ['metal', -1.7, 5.35, 0, 7, 0.9, 14.3], ['metal', 1.36, 0.1, -0.7, 0.2, 4.9, 12], ['plaster', 3.7, 0.1, -2.2, 4.5, 3.55, 8], ['metal', 3.9, 5.1, -3.6, 2.6, 2.8, 2.6], ['canvas', -3.8, 0.1, -3.8, 1, 4.9, 1], ['canvas', 0.35, 0.1, -3.8, 1, 4.9, 1]] },
  arcade: { pack: 'desert', solid: [['rubble', -0.7, -1.4, 0, 9.8, 1.52, 18.8], ['plaster', 1.15, 0.1, 0, 4.9, 4.7, 18.2], ...[-9, -5.4, -1.8, 1.8, 5.4, 9].map((z): Block => ['plaster', -4.6, 0, z, 0.8, 3.2, 0.8]), ['plaster', -4.6, 3.1, 0, 0.8, 1.1, 18.9], ['plaster', -2.9, 3.7, -2, 3.8, 0.4, 14.9], ['plaster', 1.2, 4.3, -1, 4.2, 2.7, 4.7], ...[-7.2, -3.6, 3.6].map((z): Block => ['wood', -6.1, -0.2, z, 1, 1.1, 2.7])], loose: [-7.2, -3.6, 3.6].map((z): Block => ['canvas', -6.05, 2.2, z, 2.3, 0.4, 3.4]) },
  'wind-house': { pack: 'desert', solid: [['plaster', 0, -1.4, -1.05, 8.8, 6.2, 9.7], ['plaster', 0.6, -1.4, 4.75, 7, 4.1, 2.2], ['plaster', 1.7, 4.8, -3.4, 4.4, 2.6, 4.1], ['plaster', 2.5, 4.8, 1.9, 2.1, 6.7, 2.1]] },
  'bank-hall': { pack: 'desert', solid: [['rubble', 0.4, -1.4, 0, 11, 1.85, 13.8], ['plaster', -3.6, 0.4, 0, 0.6, 5.1, 12.7], ...[-5.4, -2.7, 0, 2.7].map((z): Block => ['concrete', -4.5, 0.4, z, 0.8, 4.8, 0.8]), ['rubble', -4.2, 5.1, -1.45, 1.8, 1, 10], ['plaster', -3.9, 6.1, -4, 0.7, 1.6, 5.6], ['plaster', 0.2, 0.4, -6.1, 7.2, 3.8, 0.5], ['plaster', -0.6, 0.4, 6.1, 5, 1.5, 0.5], ['plaster', 5.3, 0.4, -2, 0.5, 2.2, 8], ['concrete', 3, 0.4, 3.9, 3, 3.3, 3], ['rubble', 0.6, 0.4, -1.4, 7, 1.3, 7]] },
  'log-house': { pack: 'europe', solid: [['rubble', 0, -1.4, 0, 10.2, 4.3, 9.2], ['wood', 0, 2.9, 0, 9.9, 2.9, 8.9], ['wood', 0, 5.8, 0, 12.2, 0.9, 8.4], ['wood', 0, 6.7, 0, 12.2, 0.9, 4.2], ['wood', -5.6, 2.8, 0, 1.6, 1.2, 9.3], ['rubble', 1.6, 7.2, 1.5, 1.2, 1.7, 1.1]] },
  tavern: { pack: 'europe', solid: [['plaster', 0, -1.4, -0.9, 8.4, 4.6, 10], ['plaster', 1, -1.4, 4.7, 6, 4.6, 2.2], ['wood', -0.15, 3.18, 0, 8.9, 2.9, 12], ['wood', -0.15, 6, 0, 7.6, 1.5, 12.3], ['wood', -0.15, 7.5, 0, 4.6, 1.5, 12.3], ['wood', -0.15, 9, 0, 1.9, 1.3, 12.3], ['rubble', 1.5, 8, 0.4, 1.2, 3.2, 1.6], ['wood', -6, 0, 1.6, 0.9, 0.75, 1.9], ['wood', -6, 0, -2.4, 0.9, 0.75, 1.9]] },
  'fire-station': { pack: 'europe', solid: [['rubble', 0, -1.4, -1.85, 8.5, 9.1, 8.7], ['rubble', -1.9, -1.4, 4.4, 4.3, 15.3, 4.1], ['rubble', 2.1, -1.4, 4.2, 3.9, 4.7, 3.6], ['metal', -1.9, 13.9, 4.4, 0.8, 1.7, 1.4]] },
  'rail-station': { pack: 'europe', solid: [['concrete', 0.2, -1.4, 0, 9.4, 2.4, 18.7], ['plaster', 2.05, 1, 0, 6.2, 3.7, 12], ['dark', 2.05, 4.7, 0, 4.4, 1.2, 12.4], ['plaster', 2.05, 4.7, 0, 6.2, 2.9, 6.1], ['dark', 2, 7.6, 0, 7, 1.1, 4.8], ['dark', 2, 8.7, 0, 7, 1.1, 1.9], ['metal', -2.75, 3.9, 0, 3.6, 0.3, 16.6], ...[-7.4, -3.7, 0, 3.7, 7.4].map((z): Block => ['metal', -3.7, 1, z, 0.25, 3, 0.25]), ['rubble', -6.1, -0.9, 0, 2.6, 1.1, 18.4]] },
  school: { pack: 'europe', solid: [['plaster', 0.6, -1.4, 0, 8, 8.3, 17.6], ['dark', 0.6, 6.9, 0, 6, 1.1, 17.8], ['dark', 0.6, 8, 0, 2.8, 1.1, 17.8], ['rubble', -3.4, -1.4, 0, 2, 9.4, 3.7], ['concrete', -5.1, 3.25, 0, 1.6, 0.2, 3.2], ['metal', -5.4, 1.95, -6, 1.5, 0.12, 1.9]] },
  'brick-tower': { pack: 'europe', solid: [['rubble', 0, -1.4, 0, 6, 12.6, 6], ['rubble', 0, 11.2, 0, 7.3, 5, 7.3], ['dark', 0, 16.2, 0, 6, 1.3, 6], ['dark', 0, 17.5, 0, 2.6, 2.4, 2.6], ['rubble', 1.3, -1.4, 4.2, 4.3, 4.7, 3.7], ['dark', 1.3, 3.3, 4.2, 4.6, 1, 2]] },
  greenhouses: { pack: 'europe', solid: [['concrete', 0.4, -1.4, 0, 11.4, 1.5, 17.6], ...[-5.6, 0, 5.6].flatMap((z): Block[] => [['metal', -0.3, 0.1, z, 9.1, 2.1, 4.9], ['metal', -0.3, 2.2, z, 9.1, 0.8, 2.9]]), ['rubble', 5.3, 0, 0, 2.1, 2.9, 4.8], ['metal', 5.5, 2.9, -1.2, 0.5, 3.7, 0.5]] },
  'saw-mill': { pack: 'europe', solid: [['rubble', 0.8, -1.4, 0, 8.2, 1.5, 16.6], ...[-7.6, -3.8, 0, 3.8, 7.6].map((z): Block => ['wood', -2.6, 0, z, 0.4, 3.9, 0.4]), ['wood', 4.35, 0.1, 0, 0.4, 3.7, 16], ...[-7.85, 7.85].map((z): Block => ['wood', 2.8, 0.1, z, 3.4, 3.6, 0.2]), ['metal', 0.8, 3.8, 0, 8.6, 0.6, 17], ['metal', 0.8, 4.4, 0, 6, 0.8, 17], ['metal', 0.8, 5.2, 0, 2.4, 0.8, 17], ['wood', -4.8, -0.2, -5.1, 3.7, 1.9, 5.6], ['wood', -4.55, -0.3, 4.7, 1.7, 1.7, 4.4], ['wood', -0.5, 0.1, 0.4, 1.2, 1.4, 8], ['metal', 1.4, 0.1, -1, 1.1, 1.2, 1.8]] },
  mill: { pack: 'europe', solid: [['rubble', 0, -1.5, 0, 12.2, 7.3, 18], ['dark', 0, 5.8, 0, 12, 2.1, 17.4], ['rubble', 4, 7.9, -8, 1.8, 7.4, 1.8]] },
};

/** Stands a model here: its boxes for the rules, under a tag the screen knows it by. `half` turns it round, so that its x always points away from the road. */
export function standArt(k: Kit, name: ArtName, half = false, quarter = false): void {
  const m = k.at(0, 0, (half ? 2 : 0) + (quarter ? 1 : 0)), done = m.tag(`model:${name}`), def = ART[name];
  for (const [mat, x, y, z, w, h, d] of def.solid) m.put(mat, x, y, z, w, h, d);
  for (const [mat, x, y, z, w, h, d] of def.loose ?? []) m.deco(mat, x, y, z, w, h, d);
  done();
}
export const modelOf = (kind: string): ArtName | null => (kind.startsWith('model:') ? (kind.slice(6) as ArtName) : null);

/** The two or three of each country, in the order they turn up. */
const HEROES: Record<string, readonly HeroKind[]> = {
  desert: ['airship', 'motel-sign', 'giant-tank'], 'salt-flats': ['radio-dish', 'dry-ferry', 'airship'], 'ruined-city': ['overpass', 'viaduct', 'giant-tank'], 'oasis-farm': ['dam-wall', 'wind-turbine', 'motel-sign'],
  coast: ['dock-crane', 'dry-ferry', 'radio-dish'], 'mountain-pass': ['viaduct', 'dam-wall', 'tall-mast'],
  'pine-forest': ['radio-dish', 'tall-mast', 'motel-sign'], 'industrial-belt': ['viaduct', 'dock-crane', 'overpass'], 'panel-city': ['overpass', 'giant-tank'], farmland: ['airship', 'wind-turbine', 'giant-tank'],
  'mountain-pass-eu': ['dam-wall', 'viaduct', 'wind-turbine'], swamp: ['airship', 'dry-ferry', 'dock-crane'], 'military-zone': ['radio-dish', 'overpass', 'tall-mast'], 'exclusion-zone': ['giant-tank', 'dam-wall', 'wind-turbine'],
};
export const heroKinds = (region: string): readonly HeroKind[] => HEROES[region] ?? HEROES.desert;
/** Metres from the middle of the road to the middle of each. */
const OFF: Record<HeroKind, number> = { overpass: 0, 'motel-sign': 19, 'wind-turbine': 62, 'giant-tank': 46, 'tall-mast': 54, 'dock-crane': 48, 'dry-ferry': 44, airship: 46, 'dam-wall': 66, viaduct: 0, 'radio-dish': 52 };
export interface Hero { kind: HeroKind; chunk: number; side: -1 | 1; off: number }
/** Metres along its chunk at which a hero stands. */
export const HERO_Z = 64;
const plans = new WeakMap<Highway, readonly Hero[]>();
/** One every 5 to 8 km, never where the road has a stop. */
export function heroesOf(road: Highway): readonly Hero[] {
  let list = plans.get(road);
  if (list) return list;
  const out: Hero[] = [], net = networkOf(road, road.length), r = makeRng((road.seed ^ 0x4e20c1) >>> 0), last = net.totalChunks - 8;
  if (!road.haul) for (let at = r.int(18, 26), n = r.int(0, 2); at < last; n++) {
    const taken = (q: number): boolean => !!(net.stopAt(q) || net.stopAt(q - 1) || net.stopAt(q + 1) || net.forkAt((q + 0.5) * CHUNK) || q % 5 === 3 || road.environIn(q)?.def.shut), prev = out[out.length - 1]?.chunk;
    let c = at;
    while (c < last && taken(c)) c++;
    // A long closed stretch, a tunnel or a town, would push it more than 8 km on: before that stretch, then.
    if (prev !== undefined && c > prev + 64) for (let q = Math.min(at, prev + 64); q >= prev + 40; q--) if (!taken(q)) { c = q; break; }
    if (c >= last) break;
    const kinds = heroKinds(trackRegionAt(road.track, road.seed, (c + 0.5) * CHUNK).id), was = out[out.length - 1]?.kind;
    let kind = kinds[n % kinds.length]; if (kind === was) kind = kinds[(n + 1) % kinds.length];
    // On the flatter side, and with the wide ones a little further out if both rise.
    const z = (c + 0.5) * CHUNK, off = OFF[kind], x = road.x(z), y = road.y(z), rough = (s: number): number => Math.abs(road.height(x + s * off, z) - y) + Math.abs(road.height(x + s * off, z - 20) - road.height(x + s * off, z + 20));
    out.push({ kind, chunk: c, side: rough(1) <= rough(-1) ? 1 : -1, off });
    at = c + r.int(42, 58);
  }
  plans.set(road, out);
  return out;
}

const BULK: Record<TrackId, readonly [PropKind, number, number][]> = {
  // Kind, then how far from the road it may stand.
  desert: [['billboard', 15, 24], ['pumpjack', 24, 60], ['pylon', 34, 70], ['grain-silo', 26, 55], ['road-shack', 16, 30], ['guardrail', 7.6, 7.6], ['dead-pump', 12, 16], ['gantry', 0, 0], ['billboard', 14, 20]],
  europe: [['guardrail', 7.6, 7.6], ['bus-shelter', 11, 13], ['pylon', 34, 70], ['brick-stack', 30, 60], ['stone-wall', 14, 26], ['rail-signal', 11, 14], ['billboard', 15, 22], ['gantry', 0, 0], ['stone-wall', 13, 20]],
};
/** What is only found in some regions; a name given twice turns up twice as often. */
const LOCAL: Record<string, readonly PropKind[]> = {
  desert: ['bus-wreck', 'plane-tail', 'field-pump'], 'salt-flats': ['plane-tail', 'bus-wreck'], 'ruined-city': ['bus-wreck', 'bus-wreck'], 'oasis-farm': ['sprinkler', 'sprinkler', 'field-pump'], coast: ['bus-wreck', 'field-pump'], 'mountain-pass': ['bus-wreck', 'field-pump'],
  'pine-forest': ['bee-hives', 'hay-cart'], 'industrial-belt': ['phone-box', 'boat-trailer'], 'panel-city': ['phone-box', 'phone-box'], farmland: ['hay-cart', 'hay-cart', 'bee-hives'], 'mountain-pass-eu': ['hay-cart', 'phone-box'], swamp: ['boat-trailer', 'boat-trailer', 'bee-hives'], 'military-zone': ['phone-box'], 'exclusion-zone': ['bee-hives', 'boat-trailer', 'phone-box'],
};
/** How far from the road each of those may stand, how far its foot reaches, and whether it may stand in a yard or out in the fields. */
const LOCAL_AT: Partial<Record<PropKind, readonly [number, number, number, boolean, boolean]>> = { 'bus-wreck': [12, 17, 1.6, false, false], 'plane-tail': [22, 40, 2, false, false], sprinkler: [18, 40, 1.2, false, true], 'field-pump': [15, 28, 1.6, true, true], 'hay-cart': [15, 32, 1.6, true, true], 'bee-hives': [14, 24, 1.4, true, false], 'boat-trailer': [12, 18, 1.4, true, false], 'phone-box': [12, 15, 1, false, false] };
const localsOf = (road: Highway, index: number): readonly PropKind[] => LOCAL[trackRegionAt(road.track, road.seed, (index + 0.5) * CHUNK).id] ?? [];
const FOOT: Partial<Record<ArtName, readonly [number, number]>> = {};
/** Exact conservative half-extents (x, z) of an ArtName from its solid and loose boxes, accounting for off-center parts. */
export function footprintOf(name: ArtName, quarter = false): readonly [number, number] {
  let f = FOOT[name];
  if (!f) {
    let hx = 0.5, hz = 0.5;
    for (const [, x, , z, w, , d] of ART[name].solid) {
      hx = Math.max(hx, Math.abs(x) + w * 0.5);
      hz = Math.max(hz, Math.abs(z) + d * 0.5);
    }
    for (const [, x, , z, w, , d] of ART[name].loose ?? []) {
      hx = Math.max(hx, Math.abs(x) + w * 0.5);
      hz = Math.max(hz, Math.abs(z) + d * 0.5);
    }
    f = FOOT[name] = [hx + 0.8, hz + 0.8];
  }
  return quarter ? [f[1], f[0]] : f;
}

/** What stands beside an ordinary stretch: one or two things a chunk, from a seed of their own so that nothing else moves. */
export function dressChunk(road: Highway, index: number, at: (off: number, z: number, size: number) => Kit, free: (off: number) => boolean, clear: (off: number, z: number, hx?: number, hz?: number) => boolean = () => true): void {
  const r = makeRng((Math.imul(road.seed ^ 0x9d17, 40503) + Math.imul(index, 92821)) >>> 0), list = [...BULK[road.track], ...localsOf(road, index).map((k) => [k, LOCAL_AT[k]![0], LOCAL_AT[k]![1]] as const)];
  for (let n = r.int(1, 2), z = r.cm(14, 34); n > 0; n--, z += r.cm(44, 66)) {
    const [kind, a, b] = r.pick(list), s = r.chance(0.5) ? 1 : -1, off = s * r.cm(a, b);
    const [hx, hz] = footprintOf(kind);
    if (off && (!free(off) || !clear(off, z, hx, kind === 'guardrail' || kind === 'stone-wall' ? hz + 12 : hz))) continue;
    if (kind === 'guardrail' || kind === 'stone-wall') { const bay = kind === 'guardrail' ? 12 : 9; for (let i = 0; i < 3 && z + i * bay < CHUNK - 8; i++) if (clear(off, z + i * bay, hx, hz)) standArt(at(off, z + i * bay, 0.4), kind, s < 0); }
    else standArt(at(off, z, kind === 'pylon' ? 2.6 : LOCAL_AT[kind]?.[2] ?? 1.4), kind, s < 0);
  }
}

/** One roadside house placed in a chunk, for placing yard clutter beside/between houses. */
export interface HouseSpot { side: number; off: number; z: number; hx: number; hz: number; kind: HouseKind }

/** Which houses a region has. Two halves: even stretches take from the first, odd ones from the second, and a kind keeps its half in every region of its country, so two neighbours never share one, over borders too. */
type Halves = readonly [readonly HouseKind[], readonly HouseKind[]];
const HOUSES: Record<string, Halves> = {
  desert: [['mud-house', 'road-inn', 'compound', 'depot'], ['cafe', 'truck-wash', 'garage', 'tank-house']],
  'salt-flats': [['depot', 'road-inn', 'frame-house'], ['tank-house', 'cafe', 'truck-wash']],
  'ruined-city': [['shell-house', 'frame-house', 'arcade', 'depot'], ['bank-hall', 'shop-row', 'garage', 'tank-house']],
  'oasis-farm': [['compound', 'mud-house', 'arcade'], ['wind-house', 'tank-house', 'shop-row']],
  coast: [['arcade', 'depot', 'road-inn', 'shell-house'], ['shop-row', 'cafe', 'bank-hall', 'wind-house']],
  'mountain-pass': [['compound', 'shell-house', 'mud-house', 'frame-house'], ['wind-house', 'garage', 'cafe']],
  'pine-forest': [['saw-mill', 'barn', 'tavern'], ['log-house', 'rail-station', 'brick-tower']],
  'industrial-belt': [['mill', 'fire-station', 'school'], ['brick-tower', 'terrace', 'rail-station', 'panel-block']],
  'panel-city': [['school', 'fire-station', 'mill'], ['panel-block', 'brick-shop', 'terrace', 'greenhouses']],
  farmland: [['farmhouse', 'barn', 'tavern', 'school'], ['greenhouses', 'brick-tower', 'brick-shop']],
  'mountain-pass-eu': [['tavern', 'saw-mill', 'farmhouse'], ['log-house', 'rail-station', 'terrace']],
  swamp: [['barn', 'saw-mill', 'farmhouse', 'mill'], ['log-house', 'greenhouses', 'brick-tower']],
  'military-zone': [['fire-station', 'mill', 'barn'], ['panel-block', 'rail-station', 'brick-tower']],
  'exclusion-zone': [['school', 'fire-station', 'farmhouse', 'mill'], ['panel-block', 'greenhouses', 'terrace', 'brick-shop']],
};
export const housesOf = (region: string): Halves => HOUSES[region] ?? HOUSES.desert;
/** The three houses a stretch may show, in the order they are tried. */
function trio(road: Highway, index: number): HouseKind[] {
  const list = housesOf(trackRegionAt(road.track, road.seed, (index + 0.5) * CHUNK).id)[index & 1], first = (index >> 1) + road.seed;
  return [0, 1, 2].map((i) => list[(first + i) % list.length]);
}
/** Half its depth (from the road) and half its length (along it), yard included. */
const ROOM: Record<HouseKind, readonly [number, number]> = { 'mud-house': [6.5, 6.5], 'shop-row': [6, 7], garage: [6.5, 7], 'shell-house': [5.5, 6], farmhouse: [6, 7], barn: [7.5, 8.5], 'brick-shop': [6, 6], 'panel-block': [7, 9], cafe: [7, 7], depot: [7.2, 9.5], terrace: [6.2, 8], mill: [8.6, 9.5],
  'road-inn': [7.7, 9.5], compound: [7.1, 9], 'tank-house': [6.5, 4.4], 'frame-house': [7.2, 7], 'truck-wash': [6.6, 7.5], arcade: [7.4, 9.7], 'wind-house': [6, 6.5], 'bank-hall': [7.2, 7.4],
  'log-house': [6.8, 6.5], tavern: [7.2, 6.6], 'fire-station': [6, 8], 'rail-station': [7.7, 10.5], school: [6.6, 9.3], 'brick-tower': [4.8, 6.6], greenhouses: [7.1, 9], 'saw-mill': [7, 8.8] };
/** Middle-distance streamed props (42-125 m off road): kind, halfX, halfZ, footing size. */
const MID_PROPS: Record<TrackId, readonly (readonly [PropKind, number, number, number])[]> = {
  desert: [['grain-silo', 5.2, 4.0, 2.6], ['pumpjack', 2.4, 5.2, 2.2], ['road-shack', 4.4, 4.0, 2.0], ['pylon', 3.4, 3.4, 2.6], ['yard-fence', 4.0, 1.2, 1.0]],
  europe: [['brick-stack', 2.8, 2.8, 2.0], ['pylon', 3.4, 3.4, 2.6], ['stone-wall', 1.2, 5.0, 1.0], ['yard-fence', 4.0, 1.2, 1.0], ['bus-shelter', 2.2, 3.2, 1.4]],
};
const FARM_PAIR: Record<TrackId, readonly (readonly [PropKind, number, number, number])[]> = {
  desert: [['grain-silo', 5.2, 4.0, 2.6], ['road-shack', 4.4, 4.0, 2.0], ['yard-fence', 4.0, 1.2, 1.0], ['dead-pump', 1.6, 1.4, 0.8]],
  europe: [['brick-stack', 2.8, 2.8, 2.0], ['stone-wall', 1.2, 5.0, 1.0], ['yard-fence', 4.0, 1.2, 1.0]],
};
/** The `n`-th house in turn, its front `front` metres from the middle of the road: for the main street of a town. */
export function townHouse(road: Highway, index: number, n: number, side: number, front: number, z: number, at: (off: number, z: number, size: number) => Kit, room: (off: number, z: number, halfX: number, halfZ: number) => boolean): void {
  const [a, b] = housesOf(trackRegionAt(road.track, road.seed, index * CHUNK).id), kind = n & 1 ? b[(n >>> 1) % 3] : a[(n >>> 1) % 3], [hx, hz] = ROOM[kind];
  if (!room(side * (front + hx), z, hx - 1, hz - 1)) return;
  standArt(at(side * (front + ROOM[kind][0]), z, 4.4), kind, side < 0);
}
/** Buildings beside an ordinary stretch: a hamlet, a pair or one alone, fronts to the road. `clear` says whether a place is free, level and off every road. */
export function houseChunk(road: Highway, index: number, at: (off: number, z: number, size: number) => Kit, clear: (off: number, z: number, halfX: number, halfZ: number, maxSlope?: number) => boolean): HouseSpot[] {
  const r = makeRng((Math.imul(road.seed ^ 0x3b0d, 52361) + Math.imul(index, 74797)) >>> 0), list = trio(road, index), roll = r.cm(0, 1), n = roll < 0.4 ? 3 : roll < 0.75 ? 2 : roll < 0.95 ? 1 : 0;
  const placed: HouseSpot[] = [];
  // Kinds go round in turn along the road, so that neighbours always differ.
  for (let i = 0, s = r.chance(0.5) ? 1 : -1; i < n; i++, s = -s) {
    const kind = list[i], [hx, hz] = ROOM[kind];
    for (let t = 0; t < 5; t++) {
      // A front row by the road; the third stands back.
      const side = t > 2 ? -s : s, off = side * (hx + (i === 2 ? r.cm(26, 40) : r.cm(12.5, 18))), z = r.cm(hz + 2, CHUNK - hz - 2);
      if (!clear(off, z, hx, hz)) continue;
      standArt(at(off, z, 4.4), kind, side < 0);
      placed.push({ side, off, z, hx, hz, kind });
      break;
    }
  }
  return placed;
}

/** Yard clutter beside and between roadside houses: fences, stone walls, shacks, dead pumps, crates, wrecks, boulders/scrub. */
export function yardChunk(
  road: Highway,
  index: number,
  placed: readonly HouseSpot[],
  at: (off: number, z: number, size: number) => Kit,
  clear: (off: number, z: number, halfX: number, halfZ: number, maxSlope?: number) => boolean,
  props: {
    crates: (off: number, z: number, n: number) => void;
    car: (off: number, z: number, axis: 'x' | 'z') => void;
    truck: (off: number, z: number) => void;
    boulder: (off: number, z: number, size: number) => void;
    scrub: (off: number, z: number) => void;
  },
): void {
  if (!placed.length) return;
  const r = makeRng((Math.imul(road.seed ^ 0x2a8f, 45823) + Math.imul(index, 77213)) >>> 0);
  const desert = road.track === 'desert', yardThings = localsOf(road, index).filter((k) => LOCAL_AT[k]![3]);
  const tryYardItem = (side: number, off: number, z: number, kindIdx: number): boolean => {
    if (kindIdx === 0) {
      // Fence or stone wall edging the yard.
      const art: PropKind = desert ? 'yard-fence' : r.chance(0.65) ? 'stone-wall' : 'yard-fence';
      const q = art === 'yard-fence' && r.chance(0.45);
      const [hx, hz] = footprintOf(art, q);
      if (!clear(off, z, hx, hz, 1.5)) return false;
      standArt(at(off, z, 0.9), art, side < 0, q);
      return true;
    }
    if (kindIdx === 1) {
      // Small shed, dead pump, or brick stack in the yard.
      const art: PropKind = desert ? r.pick(['road-shack', 'dead-pump', ...yardThings]) : r.pick(['brick-stack', ...yardThings]);
      const [hx, hz] = footprintOf(art);
      if (!clear(off, z, hx, hz, 1.5)) return false;
      standArt(at(off, z, 1.5), art, side < 0);
      return true;
    }
    if (kindIdx === 2) {
      if (!clear(off, z, 2.0, 2.0, 1.6)) return false;
      props.crates(off, z, r.int(1, 3));
      return true;
    }
    if (kindIdx === 3) {
      const big = r.chance(0.3);
      const hx = big ? 2.2 : 1.8, hz = big ? 3.8 : 2.8;
      if (!clear(off, z, hx, hz, 1.5)) return false;
      if (big) props.truck(off, z); else props.car(off, z, r.chance(0.65) ? 'z' : 'x');
      return true;
    }
    // Boulder or dry scrub beside the yard.
    if (!clear(off, z, 1.8, 1.8, 1.8)) return false;
    if (r.chance(0.55)) props.boulder(off, z, r.cm(0.9, 1.8)); else props.scrub(off, z);
    return true;
  };

  for (const h of placed) {
    const count = r.int(1, 2);
    for (let k = 0; k < count; k++) {
      const dzSign = k === 0 ? (r.chance(0.5) ? 1 : -1) : -1;
      const pick = r.int(0, 4);
      for (let t = 0; t < 4; t++) {
        const dz = (t & 1 ? -dzSign : dzSign) * (h.hz + r.cm(3.2, 8.2));
        const off = h.off + h.side * r.cm(-3.5, 4.5);
        if (Math.abs(off) < 12.5) continue;
        if (tryYardItem(h.side, off, h.z + dz, pick)) break;
      }
    }
  }
  // Connecting clutter between two roadside houses on the same side.
  for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) {
    const a = placed[i], b = placed[j];
    if (a.side !== b.side) continue;
    const gap = Math.abs(a.z - b.z);
    if (gap < 14 || gap > 46) continue;
    const mz = (a.z + b.z) * 0.5, mOff = (a.off + b.off) * 0.5;
    if (!tryYardItem(a.side, mOff, mz, r.int(0, 3))) tryYardItem(a.side, mOff, mz, 2);
  }
}

/** Fill the middle distance (42-125 m off road) on ordinary stretches: lone farmsteads/barns/depots, silos, pumpjacks, sheds, brick stacks, pylons. */
export function midChunk(
  road: Highway,
  index: number,
  at: (off: number, z: number, size: number) => Kit,
  clear: (off: number, z: number, halfX: number, halfZ: number, maxSlope?: number) => boolean,
  usedKinds: readonly HouseKind[] = [],
  propsOnly = false,
): void {
  const r = makeRng((Math.imul(road.seed ^ 0x6c4b, 61909) + Math.imul(index, 85363)) >>> 0);
  // 1. Optional farmstead / lone house in the 42-92 m band, strictly drawing from this chunk's 3-kind pool so neighbours never repeat.
  if (!propsOnly) {
    let pick: HouseKind | null = null;
    for (const cand of trio(road, index)) if (!usedKinds.includes(cand)) { pick = cand; break; }
    if (pick && r.chance(0.82)) {
      const [hx, hz] = ROOM[pick];
      for (let t = 0; t < 6; t++) {
        const side = (t + index) & 1 ? 1 : -1;
        const off = side * r.cm(42 + hx, 92);
        const z = r.cm(hz + 4, CHUNK - hz - 4);
        if (!clear(off, z, hx, hz, 1.7)) continue;
        standArt(at(off, z, 4.4), pick, side < 0);
        // Companion farm/yard structure beside the farmstead (silo, shed, stack, fence/wall).
        const [cKind, , , cSize] = r.pick(FARM_PAIR[road.track]);
        const [chx, chz] = footprintOf(cKind);
        const cOff = off + side * r.cm(-2, hx + chx + 4);
        const cZ = z + (r.chance(0.5) ? 1 : -1) * (hz + chz + r.cm(2.5, 6));
        if (clear(cOff, cZ, chx, chz, 1.8)) standArt(at(cOff, cZ, cSize), cKind, side < 0);
        break;
      }
    }
  }
  // 2. One or two industrial/farm structures further out (44-125 m) so neither side looks bare.
  const midList = [...MID_PROPS[road.track], ...localsOf(road, index).filter((k) => LOCAL_AT[k]![4]).map((k) => [k, 0, 0, LOCAL_AT[k]![2]] as const)];
  const count = r.int(1, 2);
  for (let n = 0; n < count; n++) {
    const [pKind, , , pSize] = r.pick(midList);
    const q = pKind === 'yard-fence' && r.chance(0.5);
    const [phx, phz] = footprintOf(pKind, q);
    const s0 = ((index + n) & 1 ? 1 : -1) * (r.chance(0.5) ? 1 : -1);
    for (let t = 0; t < 5; t++) {
      const side = t > 2 ? -s0 : s0;
      const off = side * r.cm(propsOnly ? 68 : 44, 125);
      const z = r.cm(phz + 4, CHUNK - phz - 4);
      if (!clear(off, z, phx, phz, 2.0)) continue;
      standArt(at(off, z, pSize), pKind, side < 0, q);
      break;
    }
  }
}
