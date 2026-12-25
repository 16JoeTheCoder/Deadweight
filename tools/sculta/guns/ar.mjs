// AR-style carbine, 5.56: receiver, barrel group, furniture. Lengths follow the common pattern (see shared/parts.ts).
import { along, arc, at, bevel, bez, box, cut, hi, lathe, only, pin, post, rail, rod, screws, side, turn } from './lib.mjs';

export const receiver = () => [
  // Upper: flat-topped tube with the port on the right.
  ['alu', cut(along([[-13, -16], [13, -16], [13, 9], [9.5, 23], [-9.5, 23], [-13, 9]], -192, 0) + bevel(0.9),
    box(64, 8, 15, -62, -11, 2), rod(9.6, -200, 2, 0, 0, 20), box(16, 16, 12, -188, 0, 20))],
  ['alu', rail(-182, -3, 30.5)],
  ['alu', side([[-114, -8], [-98, -8], [-98, 11], [-104, 14], [-114, 3]], 7, -14.5) + bevel(1.2)],
  ...hi(['alu', `cyl(7.2,26,segs=18) | rot(0,-62,0) | rot(0,0,-14)${at(-137, -14, 4)}`], ['steel', `cyl(5.2,9,segs=16) | bevel(outer_rim,1) | rot(0,-62,0) | rot(0,0,-14)${at(-153.5, -16.8, 13)}`]),
  ['steel', box(63, 1.8, 11, -62, -14.4, -11.5) + bevel(0.5)],
  ...hi(['steel', rod(1.9, -95, -29, -14.2, -5.6, 10)]),
  // Lower.
  ['alu', cut(side([[-5, -16.5], [-191, -16.5], [-193, -26], [-184, -40], [-150, -47], [-84, -47], [-82, -60], [-7, -57]], 22.6) + bevel(0.9), box(63, 19, 90, -43, 0, -50))],
  ['alu', cut(side([[-5, -20], [-80, -20], [-83, -46], [-85, -76], [-80, -79], [-8, -73], [-4, -70], [-6, -46]], 27.6) + bevel(1.6), box(63.5, 20.5, 100, -43, 0, -60), only(box(40, 3, 30, -43, 14.5, -42)), only(box(40, 3, 30, -43, -14.5, -42)))],
  ['alu', cut(`cyl(18.2,17,segs=28) | rot(0,90,0)${at(-184.5, 0, 0)}`, rod(14.9, -200, -170, 0, 0, 24)) + bevel(0.8)],
  ['alu', side([[-176, -12], [-193, -12], [-193, -24], [-172, -26]], 20)],
  // Guard, magazine catch, bolt catch, selector, pins.
  ['alu', cut(side([[-82, -46], [-82, -72], [-92, -80], [-138, -80], [-150, -70], [-152, -46]], 11), side([[-88, -40], [-87, -70], [-95, -75.5], [-136, -75.5], [-146, -67], [-147, -40]], 30)) + bevel(0.7)],
  ...hi(
    ['steel', side([[-80, -30], [-88, -30], [-90, -50], [-84, -54], [-79, -46]], 3, 13.2) + bevel(0.8)],
    ['steel', pin(5.2, 3, -88, -12.4, -39) + bevel(0.6)],
    ['steel', pin(5.6, 2.6, -152, 12, -33) + bevel(0.5)], ['steel', side([[-155, -30], [-151, -36], [-132, -31], [-131, -28]], 3, 14.2) + bevel(0.9)],
    ['steel', pin(5.6, 2.6, -152, -12, -33) + bevel(0.5)],
    ['steel', pin(3.4, 25.4, -14, 0, -26)], ['steel', pin(3.4, 24.4, -176, 0, -27)], ['steel', pin(2.1, 23.4, -120, 0, -34)], ['steel', pin(2.1, 23.4, -138, 0, -29)],
  ),
];
/** Bolt carrier: slides back 65 mm with each shot and when the handle is drawn. */
export const bolt = () => [['bright', cut(lathe([[0, -112], [8.6, -112], [9.2, -110], [9.2, -30], [8, -26], [6, -26], [6, -20], [0, -20]], 20), only(box(26, 4, 6, -78, -9, -2)), only(box(6, 5, 10, -40, -9.5, 0)))]];
export const charging = () => [
  ['alu', side([[0, 0], [-56, 0], [-56, 6], [0, 6]], 12) + bevel(0.6)],
  ['alu', cut(`extrude2d([(-56,-20),(-56,20),(-64,21),(-72,16),(-72,-16),(-64,-21)],-1,7)` + bevel(1.2), only(box(3, 60, 3, -69.5, 0, 7)))],
  ['steel', `extrude2d([(-54,12),(-54,25),(-61,28),(-67,24),(-62,12)],0,6)` + bevel(1.2)],
];
export const chargingWide = () => [
  ['alu', side([[0, 0], [-56, 0], [-56, 6], [0, 6]], 12) + bevel(0.6)],
  ['alu', `extrude2d([(-55,-16),(-55,16),(-64,19),(-72,15),(-72,-15),(-64,-19)],-1,7)` + bevel(1.2)],
  ...[1, -1].map((s) => ['steel', cut(`extrude2d([(-52,${12 * s}),(-49,${30 * s}),(-55,${37 * s}),(-66,${34 * s}),(-68,${12 * s})],-0.5,7)` + bevel(1.3), only(`box(1.6,14,3) | array(4,(-3.6,0,0))${at(-53, 28 * s, 7.6)}`))]),
];
const blade = (flat) => side(flat ? [[-3, 4], [5, 4], [4, -6], [3.6, -26], [0, -27], [-1, -8]] : [[-3, 4], [5, 4], ...bez([4, -4], [-2.5, -14], [5, -26], 7), [1.4, -27.5], ...bez([0, -24], [-7, -14], [-2, -4], 7)], 6.6) + bevel(0.8);
export const trigger = () => [['steel', blade(false)]];
export const triggerMatch = () => [['bright', blade(true)], ...hi(['steel', pin(1.2, 7.4, 1.6, 0, -8, 8)])];

/** Barrel turned from steel: thick at the chamber, stepped for the gas block, thinner to the threads. */
const barrel = (len, gas, thin = 8.1) => () => [['steel', cut(lathe([[0, -14], [12.6, -14], [12.6, 6], [11, 9], [11, 60], [9.6, 66], [9.6, gas - 16], [9.5, gas - 15], [9.5, gas + 14], [thin, gas + 16], [thin, len - 15], [6.3, len - 14], [6.3, len - 1], [5.6, len], [0, len]], 28), rod(2.8, len - 30, len + 2, 0, 0, 12))],
  ['steel', rod(2.4, -4, gas - 6, 0, 16.4, 8)]];
export const barrel11 = barrel(292, 190), barrel14 = barrel(368, 198), barrel18 = barrel(457, 312, 9);
/** Low-profile block; its port meets the gas tube 16.4 mm above the bore. */
export const gasLow = () => [['steel', cut(along([[-11, -10], [11, -10], [11, 6], [6, 21], [-6, 21], [-11, 6]], -13, 13) + bevel(1), rod(9.4, -30, 30, 0, 0, 20))], ...screws([[-6, 0, -9]], 2)];
export const gasSight = () => [
  ['steel', cut(along([[-11, -11], [11, -11], [11, 6], [6, 20], [-6, 20], [-11, 6]], -15, 15) + bevel(1), rod(9.4, -30, 30, 0, 0, 20))],
  ['steel', cut(side([[-14, 14], [14, 14], [5, 56], [-6, 56]], 13) + bevel(0.9), side([[-7, 22], [7, 22], [1.6, 46], [-2.4, 46]], 30))],
  ['steel', cut(side([[-6, 54], [5, 54], [4, 73], [-3, 73]], 17) + bevel(0.8), box(30, 11, 30, 0, 0, 72))], ['steel', post(1.1, 14, 0, 0, 62, 8)],
];

/** Octagonal free-float tube with slots on seven faces. */
const freeFloat = (len) => () => {
  const r = 20.5, oct = (q) => arc(0, 0, q / Math.cos(Math.PI / 8), 22.5, 337.5, 7), n = Math.floor((len - 45) / 40), slots = [];
  for (let i = 0; i < n; i++) for (const a of [0, 45, 135, 180, 225, 270, 315]) slots.push(`(${40 + i * 40},${a})`);
  const body = cut(along(oct(r), 2, len) + bevel(1.1), along(oct(r - 3), -5, len + 5));
  return [
    ['alu', body + (hi(1).length ? ` | cut([box(32,7.2,9) | move(0,0,19) | rot(d,0,0) | move(x,0,0) for (x,d) in [${slots}]])` : '')],
    ['alu', rail(4, len - 1, 30.5)], ['alu', box(len - 6, 12, 6, len / 2, 0, 21)],
    ['alu', cut(rod(21.5, 0, 14, 0, 0, 28) + bevel(0.8), rod(13, -5, 20, 0, 0, 20))],
    ...screws([[7, 21, 0], [7, -21, 0]]),
  ];
};
export const hand9 = freeFloat(235), hand12 = freeFloat(308), hand15 = freeFloat(382);
/** Two-piece round polymer guard with heat ribs. */
export const handPoly = () => [
  ['poly', cut(lathe([[13, 0], [23.5, 0], [25, 6], [28, 10], [26, 165], [24, 172], [13, 172]], 28), only(`torus(27.6,1.7,segs=28,rings=6) | rot(0,90,0) | array(14,(10,0,0))${at(22, 0, 0)}`), only(`box(110,4,9) | radial(8,r=0,axis=x) `) && null)],
  ['alu', cut(rod(27, -2, 4, 0, 0, 28) + bevel(0.9), rod(13, -9, 9, 0, 0, 16))], ['alu', cut(rod(22.5, 171, 175, 0, 0, 24) + bevel(0.8), rod(11, 160, 190, 0, 0, 16))],
];

/** Receiver extension with castle nut and end plate; the stock rides on it. */
export const buffer = () => [
  ['alu', lathe([[0, 2], [14.6, 2], [14.6, -182], [12.5, -186], [0, -186]], 28)],
  ['alu', cut(side([[-22, -12], [-180, -12], [-180, -19.5], [-22, -19.5]], 11) + bevel(0.8), only(`cyl(3.2,8,segs=12)${at(-52, 0, -18)} | array(6,(-22,0,0))`))],
  ['steel', cut(rod(18.4, -14, -4, 0, 0, 24) + bevel(0.8), only(`box(20,5,5)${at(-9, 0, 18.4)} | radial(8,r=0,axis=x)`))], ['steel', side([[-4, 19], [-1, 19], [-1, -25], [-4, -25]], 30) + bevel(0.6)],
];
export const stockCarbine = () => [
  // Origin on the tube axis, 60 mm behind the receiver end when collapsed.
  ['poly', cut(side([[0, 20], [-8, 23], [-104, 23], [-112, 18], [-117, -76], [-110, -84], [-100, -82], [-62, -34], [-14, -28], [0, -24]], 38) + bevel(4, 2), rod(14.9, -100, 10, 0, 0, 24), box(110, 12, 16, -50, 0, -16), only(side([[-66, -22], [-104, -22], [-107, -62], [-98, -62]], 60)))],
  ['poly', side([[-2, -26], [-46, -31], [-52, -38], [-10, -36]], 15) + bevel(1.6)],
  ['rubber', cut(side([[-112, 22], [-122, 19], [-127, -76], [-117, -83]], 36) + bevel(3, 2), only(`box(20,60,1.8)${at(-128, 0, 8)} | array(9,(0,0,-9.5))`))],
];
export const stockFixed = () => [
  ['poly', cut(side([[4, 19], [-60, 23], [-196, 22], [-206, -88], [-196, -98], [-60, -32], [4, -21]], 40) + bevel(5, 2), rod(14.8, -186, 10, 0, 0, 24), only(box(60, 6, 34, -140, 21, -12)), only(box(60, 6, 34, -140, -21, -12)))],
  ['rubber', cut(side([[-196, 20], [-207, 18], [-217, -88], [-206, -97]], 37) + bevel(2.4, 2), only(`box(20,60,1.8)${at(-216, 0, 6)} | array(10,(-0.9,0,-9.5))`))],
];
export const stockPrecision = () => [
  ['alu', cut(side([[4, 18], [-120, 18], [-120, -18], [4, -18]], 34) + bevel(2), rod(14.9, -130, 10, 0, 0, 24))],
  ['poly', cut(side([[-20, -16], [-120, -16], [-198, 14], [-198, -84], [-180, -92], [-116, -46], [-34, -34]], 32) + bevel(3, 2), only(side([[-122, -22], [-182, 0], [-182, -66], [-168, -70], [-116, -34]], 60)))],
  ['poly', side([[-30, 27], [-36, 36], [-150, 36], [-156, 27]], 30) + bevel(5, 2)], ['steel', post(5, 16, -60, 0, 24)], ['steel', post(5, 16, -126, 0, 24)],
  ['rubber', side([[-200, 26], [-214, 24], [-216, -90], [-202, -96]], 38) + bevel(3, 2)], ['steel', rod(4, -204, -190, 8, -20, 12)], ['steel', rod(4, -204, -190, -8, -50, 12)],
];
const GRIP = [[16, 0], [-22, 0], [-30, 6], [-33, 2], [-34, -10], [-41, -40], [-52, -88], [-46, -97], [-14, -91], [-10, -84], [-2, -48], [8, -30], [16, -14]];
export const gripA2 = () => [['poly', cut(side(GRIP, 27) + bevel(6, 2), only(`box(60,1.6,1.4)${at(-24, 13.8, -26)} | array(12,(-1.6,0,-5))`), only(`box(60,1.6,1.4)${at(-24, -13.8, -26)} | array(12,(-1.6,0,-5))`))], ['poly', side([[-3, -40], [3, -44], [-1, -50], [-7, -48]], 22) + bevel(2)]];
export const gripErgo = () => [['rubber', cut(side([[18, 0], [-24, 0], [-36, 9], [-40, 3], [-37, -12], [-42, -44], [-50, -92], [-44, -100], [-8, -95], [-6, -86], ...bez([0, -66], [-6, -52], [3, -44], 5), ...bez([7, -36], [2, -24], [18, -14], 5)], 30) + bevel(7.5, 3), only(`cyl(1.5,3,segs=6)${at(0, 15, 0)} ` && null))]];

/** Curved magazine; the well holds its top 60 mm. `n` rounds set the length. */
const magazine = (len, bend, tan) => () => {
  const w = 60, path = (off, k = 9) => Array.from({ length: k + 1 }, (_, i) => { const t = i / k, z = 58 - (58 + len) * t, b = Math.max(0, (t - 0.35) / 0.65) ** 1.6 * bend; return [off + b, z - (off / w) * b * 0.55]; });
  const front = path(w / 2), back = path(-w / 2).reverse(), m = tan ? 'tan' : 'poly', low = front[front.length - 1], heel = back[0];
  return [
    [m, side([...front, ...back], 22) + bevel(2)],
    [m, side([[low[0] + 4, low[1] + 5], [low[0] + 5, low[1] - 7], [heel[0] - 3, heel[1] - 7], [heel[0] - 4, heel[1] + 5]], 27) + bevel(1.8)],
    ...hi(...[0.42, 0.52, 0.62, 0.72, 0.82].map((t) => { const i = t * 9, a = path(w / 2 - 6)[Math.floor(i)], b = path(-w / 2 + 6)[Math.floor(i)]; return [m, side([[a[0], a[1]], [a[0], a[1] - 4], [b[0], b[1] - 4], [b[0], b[1]]], 24) + bevel(0.8)]; })),
    ['brass', rod(4.6, -20, 16, 3, 59, 12)], ['brass', lathe([[0, 34], [1, 33], [2.8, 22], [3.4, 16], [0, 16]], 12) + at(0, 3, 59)],
  ];
};
export const mag20 = magazine(48, 3, false), mag30 = magazine(118, 24, false), mag30Tan = magazine(118, 24, true), mag40 = magazine(168, 42, false);
