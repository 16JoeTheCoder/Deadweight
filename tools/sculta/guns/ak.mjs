// AK-style rifle, 7.62x39: stamped receiver, gas tube over the barrel, wood or polymer furniture.
import { along, arc, at, bevel, bez, box, cut, hi, lathe, only, pin, post, rail, rod, screws, side } from './lib.mjs';

export const receiver = () => [
  ['steel', cut(side([[0, 10], [-258, 10], [-262, 4], [-262, -30], [-250, -36], [-86, -36], [-80, -40], [-10, -40], [0, -34]], 32) + bevel(1.2), box(74, 23, 60, -46, 0, -20), box(92, 10, 12, -86, -14, 8))],
  ...hi(...[[-12, -14], [-12, -28], [-92, -30], [-214, -28], [-232, -12], [-250, -24]].flatMap(([x, z]) => [['steel', pin(3, 33.4, x, 0, z, 10)]])),
  ['steel', cut(along([[-16, -20], [16, -20], [16, 14], [8, 24], [-8, 24], [-16, 14]], -16, 14) + bevel(1.2), rod(11.6, -40, 40, 0, 0, 20))],
  // Rear sight block with its leaf.
  ['steel', side([[14, 13], [14, 36], [6, 42], [-26, 34], [-30, 24], [-16, 13]], 20) + bevel(1.4)], ['steel', side([[4, 42], [-34, 45], [-34, 49], [4, 46]], 11) + bevel(0.6)], ['steel', cut(box(5, 15, 7, -33, 0, 50) + bevel(0.6), box(9, 4, 5, -33, 0, 52))],
  // Selector lever along the right side.
  ['steel', side([[-206, -14], [-196, -22], [-96, -7], [-96, 1], [-196, -6]], 2.2, -17.6) + bevel(0.7)], ...hi(['steel', pin(8, 3, -202, -17.4, -14, 18) + bevel(0.8)]),
  ['steel', cut(side([[-86, -36], [-86, -64], [-94, -70], [-150, -70], [-162, -60], [-164, -36]], 12), side([[-90, -30], [-90, -62], [-96, -66.5], [-148, -66.5], [-158, -58], [-160, -30]], 30)) + bevel(0.6)],
  ['steel', side([[-86, -40], [-92, -40], [-96, -62], [-90, -62]], 14) + bevel(0.8)],
];
/** Carrier with the fixed handle on the right. */
export const bolt = () => [['bright', rod(9, -160, -40, 0, 9, 18)], ['steel', cut(box(52, 6, 9, -96, -15.6, 7) + bevel(1))], ['steel', `cyl(4.6,30,segs=14) | rot(90,0,0) | rot(0,0,-14)${at(-62, -31, 9)}` + bevel(1)]];
const lid = [[-14, 6], [14, 6], [14.6, 13], [10.5, 23.5], [-10.5, 23.5], [-14.6, 13]];
export const cover = () => [['steel', cut(along(lid, -258, -32) + bevel(1.2), box(96, 12, 20, -86, -14, 8))], ...hi(...[-70, -106, -142, -178, -214].map((x) => ['steel', along(lid.map(([y, z]) => [y * 1.05, z > 8 ? z + 0.9 : z]), x - 3, x + 3) + bevel(0.7)])), ['steel', box(8, 9, 12, -260, 0, 17) + bevel(1.4)]];
export const coverRail = () => [['alu', cut(along(lid, -258, -32) + bevel(1.2), box(96, 12, 20, -86, -14, 8))], ['alu', rail(-212, -42, 34)], ['alu', box(166, 13, 8, -127, 0, 25)]];
const barrelAk = (len) => () => [
  ['steel', cut(lathe([[0, -16], [11.4, -16], [11.4, 20], [9.6, 30], [8.6, len * 0.55], [7.6, len * 0.57], [7.6, len - 14], [6.6, len - 13], [6.6, len], [0, len]], 24), rod(3.9, len - 30, len + 3, 0, 0, 12))],
  // Front sight tower.
  ['steel', cut(along([[-11, -11], [11, -11], [11, 8], [7, 14], [-7, 14], [-11, 8]], len - 52, len - 16) + bevel(1.2), rod(7.4, 0, len, 0, 0, 16))], ['steel', cut(side([[len - 46, 12], [len - 22, 12], [len - 27, 36], [len - 41, 36]], 12) + bevel(0.9))],
  ['steel', cut(`cyl(10,9,segs=24) | rot(0,90,0)${at(len - 34, 0, 46)}`, `cyl(7.4,20,segs=22) | rot(0,90,0)${at(len - 34, 0, 46)}`, box(20, 9, 10, len - 34, 0, 56))], ['steel', post(1.1, 16, len - 34, 0, 42.4, 8)],
];
export const barrelLong = barrelAk(415), barrelShort = barrelAk(314);
export const gas = () => [['steel', cut(along([[-11, -11], [11, -11], [11, 10], [9, 32], [-9, 32], [-11, 10]], -16, 14) + bevel(1.2), rod(8.4, -40, 40, 0, 0, 18))], ['steel', rod(9.2, -34, -14, 0, 23, 20)], ...hi(['steel', side([[14, 24], [22, 20], [22, 27], [14, 30]], 6) + bevel(0.8)])];
const guard = (m, slots) => () => [
  [m, cut(along([[-20, -8], [-16, -24], [-7, -31], [7, -31], [16, -24], [20, -8], [20, 4], [-20, 4]], 12, 168) + bevel(3, 2), rod(11, 0, 200, 0, 0, 18), slots && only(`box(26,60,7) | array(3,(40,0,0))${at(56, 0, -8)}`))],
  [m, cut(along([[-15, 14], [15, 14], [15, 26], [8, 36], [-8, 36], [-15, 26]], 22, 158) + bevel(3, 2), rod(9.6, 0, 200, 0, 23, 16), slots && only(`box(26,60,5) | array(3,(40,0,0))${at(50, 0, 24)}`))],
  ['steel', cut(along([[-21, -26], [21, -26], [21, 6], [-21, 6]], 164, 172) + bevel(1.4), rod(8.8, 100, 200, 0, 0, 16))], ['steel', rod(8.6, 10, 190, 0, 23, 18)],
];
export const guardWood = guard('wood', false), guardPoly = guard('poly', true);
export const guardRail = () => [
  ['alu', cut(along(arc(0, 2, 23, 22.5, 337.5, 7), 12, 170) + bevel(1.2), rod(11, 0, 200, 0, 0, 18), only(`box(26,60,7) | array(3,(42,0,0))${at(50, 0, 2)}`))], ['steel', rod(8.6, 10, 190, 0, 23, 18)], ['alu', rail(18, 168, 40)], ['alu', cut(box(148, 22, 22, 93, 0, 26), rod(9.6, 0, 200, 0, 23, 16))], ['alu', rail(18, 168, -28, true)], ['alu', box(148, 14, 8, 93, 0, -19)],
];
export const stockWood = () => [['wood', cut(side([[0, 14], [-30, 16], ...bez([-60, 12], [-120, 2], [-232, 0], 6), [-240, -8], [-248, -104], [-236, -110], ...bez([-190, -84], [-90, -46], [-40, -24], 6), [0, -20]], 34) + bevel(7, 3))], ['steel', side([[-240, -2], [-245, -3], [-253, -106], [-246, -110]], 34) + bevel(1)], ['steel', side([[2, 15], [-14, 16], [-14, -21], [2, -21]], 36) + bevel(1)]];
export const stockFold = () => [['steel', side([[2, 12], [-22, 12], [-22, -20], [2, -20]], 28) + bevel(2)], ['steel', side([[-20, 8], [-220, -2], [-220, -12], [-20, -4]], 9) + bevel(1.6)], ['steel', side([[-24, -12], [-214, -78], [-214, -88], [-24, -22]], 9) + bevel(1.6)], ['steel', side([[-214, 4], [-224, 2], [-232, -96], [-222, -102], [-212, -92]], 26) + bevel(2.4)], ['rubber', side([[-222, 4], [-230, 2], [-239, -96], [-230, -102]], 29) + bevel(2)]];
export const stockPoly = () => [['poly', cut(side([[2, 15], [-20, 17], [-232, 8], [-244, -98], [-230, -104], [-96, -40], [2, -22]], 36) + bevel(6, 3), only(side([[-120, -20], [-206, -14], [-212, -76], [-200, -78]], 60)))], ['rubber', side([[-232, 8], [-242, 6], [-254, -98], [-242, -104]], 35) + bevel(2.4, 2)]];
const G = [[14, 0], [-22, 0], [-26, -6], [-42, -80], [-38, -90], [-8, -88], [-6, -78], [4, -30], [14, -12]];
export const gripWood = () => [['wood', side(G, 27) + bevel(6, 2)]], gripPoly = () => [['poly', cut(side(G, 28) + bevel(6, 2), only(`box(60,1.4,1.6)${at(-20, 14.2, -24)} | array(11,(-2,0,-5))`), only(`box(60,1.4,1.6)${at(-20, -14.2, -24)} | array(11,(-2,0,-5))`))]];
const mag = (m, n) => () => {
  const r = 285, k = 9, front = [], back = [], a = n / 100;
  for (let i = 0; i <= k; i++) { const t = (i / k) * a; front.push([28 + r - Math.cos(t) * r + 0, 34 - Math.sin(t) * r * 1.02 - i * 0.2]); back.push([-34 + (r + 62) - Math.cos(t) * (r + 62), 34 - Math.sin(t) * (r + 62)]); }
  const L = front[k], H = back[k];
  return [[m, side([...front, ...back.reverse()], 24) + bevel(2.2)], [m, side([[L[0] + 3, L[1] + 3], [L[0] + 1, L[1] - 5], [H[0] - 5, H[1] - 5], [H[0] - 3, H[1] + 4]], 27.5) + bevel(1.4)],
    ...hi(...[3, 4, 5, 6, 7, 8].map((i) => { const p = front[i], q = [...back].reverse()[i], u = (s, t) => [p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s + t]; return [m, side([u(0.12, 2.4), u(0.12, -2.4), u(0.88, -2.4), u(0.88, 2.4)], 26.4) + bevel(1)]; })), ['brass', rod(5.2, -24, 12, 3, 36, 12)]];
};
export const mag30 = mag('steel', 58), mag30Poly = mag('poly', 58), mag40 = mag('poly', 76);
export const spring = () => [['steel', side([[0, 22], [-7, 20], [-7, 8], [0, 8]], 12) + bevel(1.4)]];
