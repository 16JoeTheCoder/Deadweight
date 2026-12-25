// Parts any platform can wear: muzzles, sights, grips, lights.
import { along, arc, at, bevel, bez, box, cut, hi, lathe, only, pin, post, rail, rod, screws, side } from './lib.mjs';

// ---- muzzles: origin at the barrel's thread shoulder
export const muzzleCage = () => [['steel', cut(lathe([[0, -14], [9.5, -14], [11, -12], [11, 40], [9.8, 43], [0, 43]], 24), rod(5.2, 4, 60, 0, 0, 14), only(`box(28,2.6,30)${at(24, 0, 15)} | radial(5,r=0,axis=x) | rot(18,0,0)`))]];
export const muzzleComp = () => [['steel', cut(along([[-12, -9], [-9, -12], [9, -12], [12, -9], [12, 9], [9, 12], [-9, 12], [-12, 9]], -14, 52) + bevel(1), rod(4.6, 2, 70, 0, 0, 14), only(`box(7,40,13) | array(3,(13,0,0))${at(14, 0, 0)}`), only(`cyl(2,20,segs=10)${at(14, 0, 10)} | array(3,(13,0,0))`))]];
export const muzzleBrake = () => [['steel', cut(lathe([[0, -14], [11, -14], [13.5, -10], [13.5, 58], [12, 61], [0, 61]], 24), rod(5.6, 2, 80, 0, 0, 14), only(`box(10,60,14) | rot(0,0,0) | array(3,(17,0,0))${at(12, 0, 0)}`))]];
const can = (r, len, m) => () => [
  [m, cut(lathe([[0, -14], [r * 0.7, -14], [r * 0.82, -8], [r, -4], [r, len - 6], [r - 2.4, len], [0, len]], 32), rod(4.4, len - 40, len + 5, 0, 0, 14), only(`box(16,2.4,6) | radial(18,r=${r},axis=x)${at(6, 0, 0)}`))],
  ...hi(['steel', lathe([[4.4, len - 0.5], [r - 6, len - 0.5], [r - 7, len + 1.6], [4.4, len + 1.6]], 24)]),
];
export const canRifle = can(19, 168, 'alu'), canShort = can(17.5, 112, 'steel'), canPistol = can(16, 138, 'alu');

// ---- sights: origin on top of the rail
const far = () => !only(true);
const foot = (len, m = 'alu') => far() ? [[m, box(len, 25, 11, 0, 0, 1.5)]] : [[m, along([[-12.6, -4.4], [-12.6, 3], [-9, 7], [9, 7], [12.6, 3], [12.6, -4.4], [10.8, -4.4], [10.8, -1.4], [9, 0], [-9, 0], [-10.8, -1.4], [-10.8, -4.4]], -len / 2, len / 2) + bevel(0.6)], ...hi(['steel', `cyl(4.4,6,segs=6) | rot(90,0,0)${at(0, -14.4, -1)}`])];
export const sightRear = () => far() ? [...foot(26), ['alu', box(8, 14, 36, 0, 0, 24)]] : [...foot(26), ['alu', cut(side([[-9, 6], [9, 6], [6, 18], [3, 46], [-4, 46], [-8, 18]], 15) + bevel(1), box(30, 8, 40, 0, 0, 34))], ['steel', cut(`cyl(7.4,3.4,segs=20) | rot(0,90,0)${at(0, 0, 39)}`, rod(2.3, -9, 9, 0, 39, 14))]];
export const sightFront = () => far() ? [...foot(24), ['alu', box(8, 14, 26, 0, 0, 18)], ['steel', box(4, 4, 14, 0, 0, 34)]] : [...foot(24), ['alu', cut(side([[-9, 6], [9, 6], [5, 20], [4, 30], [-4, 30], [-6, 20]], 14) + bevel(1), box(30, 6.4, 20, 0, 0, 26))], ['alu', cut(`cyl(11.4,8,segs=26) | rot(0,90,0)${at(0, 0, 39)}`, rod(8.6, -9, 9, 0, 39, 24), box(20, 9, 12, 0, 0, 51)) + bevel(0.6)], ['steel', post(1, 14, 0, 0, 32, 8)]];
export const dotTube = () => [...foot(38), ['alu', side([[-16, 6], [16, 6], [12, 24], [-12, 24]], 13) + bevel(1.4)],
  ['alu', cut(lathe([[12.6, -31], [16.4, -31], [17.4, -28], [17.4, -16], [15.4, -13], [15.4, 13], [17.4, 16], [17.4, 28], [16.4, 31], [12.6, 31]], 32) + at(0, 0, 39))],
  ['alu', post(8, 9, 0, 0, 56, 20) + bevel(0.8)], ['alu', pin(8, 9, 0, -17, 39, 20) + bevel(0.8)], ['alu', pin(9.4, 11, 3, 18, 39, 22) + bevel(1)],
  ['lens', rod(13, 24, 25, 0, 39, 24)], ['glass', rod(13, -25, -24, 0, 39, 24)]];
export const dotHolo = () => [['alu', side([[-46, -4], [46, -4], [46, 9], [30, 15], [-34, 15], [-46, 10]], 28) + bevel(1.4)],
  ['alu', cut(side([[-2, 8], [34, 8], [36, 60], [28, 66], [2, 66], [-4, 58]], 46) + bevel(3), box(80, 35, 38, 0, 0, 38))], ['glass', box(1.2, 36, 40, 30, 0, 38)], ['lens', box(1.2, 36, 40, 4, 0, 38)],
  ...hi(['steel', `cyl(6,8,segs=20) | rot(90,0,0)${at(-28, -16, 3)}`], ['rubber', box(9, 14, 3, -44, 0, 11)]), ...screws([[-38, 14, 2], [38, 14, 2]])];
/** Folded flat, when another sight does the work. */
export const sightRearFlat = () => [...foot(26), ['alu', side([[-13, 5], [30, 5], [32, 9], [28, 13], [-9, 14], [-13, 11]], 15) + bevel(1.2)]];
export const sightFrontFlat = () => [...foot(24), ['alu', side([[-32, 6], [12, 5], [12, 11], [8, 14], [-28, 14], [-32, 11]], 15) + bevel(1.2)]];
/** Variable scope in a one-piece mount. */
const scope = (len, tubeR, bell, z) => () => [
  ...foot(64), ['alu', side([[-40, 5], [40, 5], [44, z - tubeR + 2], [-44, z - tubeR + 2]], 16) + bevel(1.4)],
  ...[-36, 36].map((x) => ['alu', cut(rod(tubeR + 4, x - 9, x + 9, 0, z, 28) + bevel(0.9), rod(tubeR - 0.4, x - 20, x + 20, 0, z, 24))]),
  ['alu', lathe([[0, -len * 0.5], [21, -len * 0.5], [22, -len * 0.5 + 3], [22, -len * 0.5 + 34], [21, -len * 0.5 + 40], [tubeR + 3, -len * 0.5 + 58], [tubeR, -len * 0.5 + 60], [tubeR, len * 0.5 - 62], [bell, len * 0.5 - 34], [bell, len * 0.5 - 1], [bell - 1, len * 0.5], [0, len * 0.5]], 36) + at(0, 0, z)],
  ['alu', `box(34,34,32)${at(0, 0, z)}` + bevel(4, 2)], ['alu', cut(post(11, 16, 0, 0, z + 23, 28) + bevel(0.9), only(`box(1.6,1.6,14)${at(11, 0, z + 25)} | radial(24,r=0,axis=z)`))], ['alu', pin(11, 16, 0, -23, z, 28) + bevel(0.9)], ['alu', pin(10, 14, 0, 22, z, 24) + bevel(0.9)],
  ...hi(['rubber', cut(rod(23, -len * 0.5 + 40, -len * 0.5 + 52, 0, z, 28) + bevel(0.8), rod(15, -len, len, 0, z, 20))]),
  ['lens', rod(bell - 3, len * 0.5 - 0.5, len * 0.5 + 0.4, 0, z, 28)], ['glass', rod(18, -len * 0.5 - 0.4, -len * 0.5 + 0.5, 0, z, 28)],
];
export const scopeLow = scope(258, 15, 17, 40), scopeHigh = scope(330, 15, 28, 46);
export const riser = () => [...foot(58), ['alu', cut(side([[-28, 5], [28, 5], [24, 12], [-24, 12]], 16) + bevel(1), only(box(22, 40, 5, 0, 0, 7)))], ['alu', rail(-30, 30, 20)]];
/** Small open dot for slides and offset mounts; origin on the slide top. */
export const dotMini = () => [['alu', cut(side([[-23, 0], [22, 0], [22, 7], [14, 9], [14, 27], [8, 29], [4, 27], [2, 9], [-20, 8]], 26) + bevel(1.2), box(40, 20.5, 16, 8, 0, 17))], ['lens', box(1, 21, 17, 10, 0, 17)], ...hi(['steel', `cyl(3,2,segs=12)${at(-14, 0, 8)}`])];

// ---- under and beside the handguard: origin on the face they clamp to, hanging down (-Z)
export const gripVertical = () => [['poly', box(46, 21, 9, 0, 0, -4.5) + bevel(1.4)], ['poly', cut(lathe([[0, 6], [14.5, 6], [13, 26], [14, 52], [15.6, 84], [13, 90], [0, 90]], 24) + ' | rot(0,90,0)', only(`torus(14.6,1.1,segs=24,rings=6)${at(0, 0, -26)} | array(9,(0,0,-6))`))]];
export const gripAngled = () => [['poly', cut(side([[46, 0], [-52, 0], [-54, -8], [-40, -34], [-30, -36], ...bez([-22, -30], [0, -8], [44, -7], 6)], 26) + bevel(4, 2), only(`box(3,40,1.6)${at(-34, 0, -35)} | array(6,(5,0,3.4))`))]];
export const bipod = () => [['steel', box(40, 26, 14, 0, 0, -7) + bevel(1.6)], ...[1, -1].flatMap((s) => [['steel', `cyl(5.4,120,segs=16)${at(0, 0, -66)} | rot(${20 * s},0,0)${at(0, 9 * s, -8)}`], ...hi(['alu', `cyl(7.4,26,segs=16)${at(0, 0, -52)} | rot(${20 * s},0,0)${at(0, 9 * s, -8)}`]), ['rubber', `cyl(8,16,segs=14)${at(0, 0, -130)} | rot(${20 * s},0,0)${at(0, 9 * s, -8)}`]])];
/** Side device: origin on the face it clamps to, body towards +Y. */
export const laser = () => [['tan', cut(box(92, 30, 28, 0, 17, 0) + bevel(2.4), only(box(30, 40, 3, -12, 17, 14.4)))], ['alu', box(50, 5, 20, 0, 1.5, 0) + bevel(1)], ['alu', rod(7.6, 42, 52, 10, 5, 20)], ['alu', rod(7.6, 42, 52, 25, 5, 20)], ['lens', rod(5.4, 51.4, 52.6, 10, 5, 16)], ['glass', rod(5.4, 51.4, 52.6, 25, 5, 16)], ...hi(['rubber', box(16, 12, 3, -30, 17, 14.6) + bevel(1)], ['steel', post(5, 4, 10, 17, 14.6, 16)])];
export const light = () => [['alu', box(40, 6, 18, 0, 2, 0) + bevel(1)], ['alu', cut(lathe([[0, -56], [11, -56], [12, -53], [12, 20], [16.5, 32], [16.5, 60], [15.5, 62], [0, 62]], 28), only(`box(4,3,3)${at(-10, 0, 12)} | radial(12,r=0,axis=x)`)) + at(0, 18, 0)], ['glass', rod(13.6, 61.4, 62.6, 18, 0, 24)], ['rubber', rod(9, -62, -55, 18, 0, 20)]];
/** Compact light for a pistol's short rail: origin on the rail, hanging down. */
export const lightSmall = () => [['alu', box(46, 21, 7, -2, 0, -3.5) + bevel(1.2)], ['alu', cut(box(44, 25, 22, 0, 0, -17) + bevel(3, 2))], ['alu', cut(lathe([[0, 20], [11.6, 20], [12.6, 24], [12.6, 38], [0, 38]], 24) + at(0, 0, -17))], ['glass', rod(10.4, 37.4, 38.6, 0, -17, 20)], ...hi(['rubber', box(6, 27, 9, -23, 0, -15) + bevel(1.4)])];
