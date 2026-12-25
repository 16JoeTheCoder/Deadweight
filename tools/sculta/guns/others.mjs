// SMG, pump shotgun, marksman rifle and light machine gun.
import * as ar from './ar.mjs';
import { along, arc, at, bevel, bez, box, cut, hi, lathe, only, pin, post, rail, rod, screws, side } from './lib.mjs';

// ---- SMG, 9 mm: round receiver over a slim trigger housing
export const smgReceiver = () => [
  ['steel', cut(rod(17, -210, 0, 0, 0, 32) + bevel(1), box(48, 12, 14, -66, -14, 3), rod(12, -220, 5, 0, 0, 24))], ['alu', box(196, 14, 10, -104, 0, 18)], ['alu', rail(-200, -8, 28)],
  ['steel', cut(side([[-2, -8], [-90, -8], [-90, -36], [-80, -62], [-46, -62], [-40, -34], [-2, -26]], 24) + bevel(1.4), box(28, 17, 90, -63, 0, -40))],
  ['poly', cut(side([[-84, -10], [-206, -10], [-208, -30], [-190, -38], [-84, -38]], 26) + bevel(2.4))], ['poly', cut(side([[-84, -34], [-88, -62], [-96, -68], [-138, -68], [-150, -58], [-152, -34]], 12) + bevel(1), side([[-90, -30], [-93, -59], [-99, -63], [-136, -63], [-145, -55], [-146, -30]], 30))],
  ...hi(['steel', pin(7, 28, -166, 0, -24, 18) + bevel(0.8)], ['steel', side([[-168, -20], [-162, -26], [-148, -20], [-150, -16]], 2.4, 14) + bevel(0.8)], ['steel', pin(3, 28, -94, 0, -22, 10)], ['steel', pin(3, 28, -196, 0, -20, 10)], ['steel', side([[-78, -50], [-86, -50], [-90, -66], [-84, -68]], 12) + bevel(1)]),
];
export const smgBolt = () => [['bright', rod(11, -140, -40, 0, 0, 20)]];
export const smgCharge = () => [['steel', rod(5, 0, 92, 0, 0, 14)], ['steel', pin(4.6, 26, 12, 13, 0, 14) + bevel(1)]];
export const smgBarrel = () => [['steel', cut(lathe([[0, -10], [11, -10], [11, 6], [7.4, 10], [7.4, 206], [6.6, 207], [6.6, 220], [0, 220]], 24), rod(4.6, 190, 230, 0, 0, 12))]], smgBarrelShort = () => [['steel', cut(lathe([[0, -10], [11, -10], [11, 6], [7.4, 10], [7.4, 112], [6.6, 113], [6.6, 126], [0, 126]], 24), rod(4.6, 100, 140, 0, 0, 12))]];
const smgGuard = (len) => () => [['poly', cut(along([[-15, -20], [15, -20], [20, -8], [20, 10], [12, 20], [-12, 20], [-20, 10], [-20, -8]], -1, len) + bevel(3, 2), rod(13, -5, len + 5, 0, 0, 20), only(`box(22,60,6) | array(${len > 120 ? 4 : 2},(34,0,0))${at(30, 0, 4)}`))], ['alu', rail(6, len - 4, -24, true)], ['alu', box(len - 12, 13, 6, len / 2, 0, -18)], ['alu', rail(4, len - 2, 28)], ['alu', box(len - 8, 13, 5, len / 2, 0, 21)]];
export const smgHand = smgGuard(168), smgHandShort = smgGuard(94);
const smgMag = (len) => () => [['steel', side([[13, 50], [-13, 50], [-13, 0], [-9, -len], [16, -len], [13, 0]], 16) + bevel(1.4)], ['poly', side([[18, 2 - len], [-12, 2 - len], [-12, -8 - len], [18, -8 - len]], 21) + bevel(1.6)], ...hi(...[0.25, 0.45, 0.65, 0.85].map((t) => ['steel', box(20, 17.4, 2.4, 2 + t * 2, 0, -len * t) + bevel(0.6)])), ['brass', rod(4.6, -12, 10, 0, 50, 12)]];
export const smgMag30 = smgMag(150), smgMag20 = smgMag(84);
export const smgStock = () => [['steel', side([[3, 16], [-14, 16], [-14, -30], [3, -30]], 34) + bevel(1.6)], ...[12.5, -12.5].map((y) => ['steel', rod(4, -196, -8, y, 2, 14)]), ['poly', side([[-192, 18], [-204, 16], [-210, -70], [-198, -76], [-190, -60]], 34) + bevel(4, 2)]];

// ---- Pump shotgun, 12 gauge
export const shotReceiver = () => [
  ['alu', cut(side([[0, 20], [-168, 20], [-196, 8], [-206, -14], [-200, -34], [-150, -38], [-20, -38], [0, -34]], 33) + bevel(4, 2), box(72, 14, 22, -62, -14, 4), box(80, 22, 14, -70, 0, -36))],
  ['alu', cut(side([[-112, -36], [-114, -60], [-122, -68], [-168, -68], [-182, -56], [-184, -36]], 13) + bevel(1.4), side([[-118, -30], [-119, -58], [-125, -63], [-166, -63], [-176, -53], [-178, -30]], 30))],
  ...hi(['steel', pin(3, 34, -106, 0, -28, 10)], ['steel', pin(3, 34, -160, 0, -26, 10)], ['steel', pin(5, 36, -186, 0, -34, 14)], ['bright', box(68, 3, 18, -62, -11, 3)]),
];
export const shotRail = () => [['alu', rail(-140, -10, 9)], ['alu', box(130, 14, 6, -75, 0, 1)]];
const shotBarrel = (len) => () => [['steel', cut(lathe([[0, -10], [14, -10], [14, 20], [11.6, 60], [11, len], [0, len]], 28), rod(9.3, len - 60, len + 5, 0, 0, 20))], ['steel', cut(side([[len - 50, 8], [len - 20, 8], [len - 24, -30], [len - 46, -30]], 12) + bevel(1.4))], ['brass', `sphere(3,segs=12)${at(len - 12, 0, 25.4)}`], ['steel', side([[len - 26, 9], [len - 2, 9], [len - 9, 23.6], [len - 16, 23.6]], 5) + bevel(0.8)]];
export const shotBarrel18 = shotBarrel(470), shotBarrel22 = shotBarrel(560);
const shotTube = (len) => () => [['steel', lathe([[0, -6], [13, -6], [13, len], [0, len]], 24)], ['steel', cut(lathe([[0, len], [15, len], [15, len + 18], [12, len + 22], [0, len + 22]], 24), only(`box(20,3,4)${at(len + 9, 0, 15)} | radial(12,r=0,axis=x)`))]];
export const shotTube6 = shotTube(392), shotTube8 = shotTube(500);
const pump = (m) => () => [[m, cut(rod(21, 150, 330, 0, 0, 28) + bevel(4, 2), rod(14, 100, 400, 0, 0, 22), box(400, 60, 40, 240, 0, 32.5), only(`torus(21.6,1.8,segs=28,rings=6) | rot(0,90,0) | array(14,(11,0,0))${at(166, 0, 0)}`))], ['steel', side([[-8, 11], [152, 11], [152, 6], [-8, 6]], 27)]];
export const shotPump = pump('poly'), shotPumpWood = pump('wood');
const shotButt = (m) => () => [[m, side([[4, 18], ...bez([-14, 16], [-50, -10], [-90, -10], 6), [-330, -14], [-342, -140], [-328, -146], ...bez([-240, -112], [-120, -74], [-90, -66], 5), ...bez([-60, -70], [-46, -50], [0, -30], 5)], 38) + bevel(9, 3)], ['rubber', side([[-330, -14], [-350, -16], [-362, -140], [-341, -146]], 37) + bevel(4, 2)]];
export const shotStock = shotButt('poly'), shotStockWood = shotButt('wood');
export const shotStockGrip = () => [['alu', side([[4, 16], [-16, 14], [-34, -6], [-34, -28], [4, -28]], 30) + bevel(3, 2)], ['poly', side([[-2, -26], [-34, -26], [-42, -60], [-54, -112], [-24, -118], [-16, -104], [-10, -60]], 28) + bevel(6, 2)], ['alu', rod(14.6, -214, -30, 0, 0, 24)], ['poly', cut(side([[-120, 22], [-226, 22], [-234, -96], [-220, -104], [-160, -40], [-120, -26]], 37) + bevel(4, 2), rod(14.8, -240, -100, 0, 0, 20))], ['rubber', side([[-224, 22], [-236, 20], [-246, -98], [-232, -104]], 36) + bevel(2.4, 2)]];
export const choke = () => [['steel', cut(lathe([[0, -24], [13, -24], [13, 34], [11.6, 36], [0, 36]], 28), rod(9.4, -40, 60, 0, 0, 20), only(`box(18,3,60) | radial(4,r=0,axis=x)${at(16, 0, 0)}`))]];
export const chokeFull = () => [['steel', cut(lathe([[0, -20], [13.4, -20], [13.4, 22], [12, 24], [0, 24]], 28), rod(8, -40, 60, 0, 0, 20), only(`box(12,2,3)${at(10, 0, 13.4)} | radial(20,r=0,axis=x)`))]];

// ---- Marksman rifle, 7.62x51: the carbine's layout, a size up
const up = (f) => () => f().map(([m, c]) => [m, `${c} | scale(1.12,1.06,1.08)`]);
export const dmrReceiver = up(ar.receiver), dmrBolt = up(ar.bolt), dmrBarrel = ar.barrel18;
export const dmrBarrelLong = () => [['steel', cut(lathe([[0, -14], [13, -14], [13, 8], [12, 80], [10.4, 330], [9.6, 332], [9.6, 494], [7.6, 495], [7.6, 508], [0, 508]], 28), rod(3.9, 470, 512, 0, 0, 12), only(`box(150,3,5)${at(410, 0, 11)} | radial(6,r=0,axis=x)`))], ['steel', rod(2.4, -4, 312, 0, 16.4, 8)]];
export const dmrMag20 = () => [['alu', side([[36, 62], [-40, 62], [-40, -64], [40, -72]], 24) + bevel(2)], ['alu', side([[42, -64], [-42, -56], [-43, -68], [43, -78]], 28) + bevel(1.8)], ...hi(...[-6, -24, -42].map((z) => ['alu', side([[30, z], [30, z - 4], [-32, z - 2], [-32, z + 2]], 26) + bevel(0.8)])), ['brass', rod(5.8, -28, 22, 3, 63, 12)]];
export const dmrMag10 = () => [['alu', side([[36, 62], [-40, 62], [-40, -14], [38, -20]], 24) + bevel(2)], ['alu', side([[40, -12], [-42, -7], [-43, -18], [41, -26]], 28) + bevel(1.8)], ['brass', rod(5.8, -28, 22, 3, 63, 12)]];

// ---- Light machine gun, 5.56: long receiver, top cover, box underneath
export const lmgReceiver = () => [
  ['steel', cut(side([[0, 14], [-262, 14], [-268, 4], [-268, -28], [-250, -40], [-8, -40], [0, -30]], 40) + bevel(1.6), box(62, 16, 14, -92, -20, -14), rod(12, -10, 10, 0, 0, 20))],
  ['steel', cut(side([[-20, 13], [-232, 13], [-232, 32], [-222, 38], [-40, 38], [-20, 26]], 44) + bevel(2.4), only(`box(6,60,3) | array(9,(-18,0,0))${at(-60, 0, 39)}`))], ['alu', rail(-226, -46, 44)], ['alu', box(176, 14, 6, -136, 0, 37)],
  ['steel', side([[-40, 12], [-104, 12], [-104, -2], [-40, -2]], 66) + bevel(1.6)], ...hi(['steel', pin(4, 46, -238, 0, 20, 12)], ['steel', pin(4, 46, -246, 0, -26, 12)], ['steel', pin(4, 46, -20, 0, -26, 12)], ['steel', box(170, 2.4, 9, -140, -21, 2) + bevel(0.6)]),
  ['steel', cut(side([[-150, -38], [-152, -64], [-160, -72], [-206, -72], [-220, -60], [-222, -38]], 13) + bevel(1.2), side([[-156, -32], [-157, -62], [-163, -67], [-204, -67], [-214, -57], [-216, -32]], 30))],
];
export const lmgBolt = () => [['bright', rod(9, -170, -60, -9, -8, 16)], ['steel', `cyl(5,30,segs=14) | rot(90,0,0)${at(-120, -34, 3)}` + bevel(1)]];
const lmgBarrel = (len) => () => [
  ['steel', cut(lathe([[0, -14], [13, -14], [13, 30], [11.4, 40], [11.4, 250], [10, 254], [9.4, len - 15], [6.3, len - 14], [6.3, len], [0, len]], 28), rod(2.8, len - 40, len + 4, 0, 0, 12), only(`box(150,3.4,5)${at(150, 0, 12)} | radial(6,r=0,axis=x)`))],
  ['steel', rod(8, 10, 250, 0, -23, 18)], ['steel', side([[232, 10], [262, 10], [262, -33], [232, -33]], 22) + bevel(1.6)],
  ['steel', side([[20, 12], [30, 12], [30, 50], [20, 50]], 8) + bevel(1.2)], ['poly', side([[8, 50], [96, 56], [96, 72], [8, 66]], 18) + bevel(4, 2)],
];
export const lmgBarrel16 = lmgBarrel(410), lmgBarrel18 = lmgBarrel(475);
export const lmgHand = () => [['poly', cut(along([[-24, -10], [-20, -36], [20, -36], [24, -10], [24, 8], [-24, 8]], -1, 228) + bevel(3, 2), rod(14, -5, 260, 0, 0, 20), rod(9, -5, 260, 0, -23, 16), box(300, 28, 20, 116, 0, 10), only(`box(24,70,7) | array(5,(38,0,0))${at(40, 0, -8)}`))], ['alu', rail(14, 222, -44, true)], ['alu', box(206, 14, 8, 118, 0, -37)], ['alu', box(196, 5, 14, 116, 25, -14) + bevel(1)]];
export const lmgBox100 = () => [['olive', side([[52, 0], [-58, 0], [-58, -112], [-48, -122], [44, -122], [52, -112]], 82, -4) + bevel(5, 2)], ['olive', side([[54, -4], [-60, -4], [-60, -12], [54, -12]], 86, -4) + bevel(1.6)], ...hi(...[-36, -58, -80].map((z) => ['olive', box(98, 86, 5, -3, -4, z) + bevel(1.4)]), ...[0, 1, 2, 3].map((i) => ['brass', rod(3, -26, 20, 30 + i * 0.5, 8 + i * 9, 10)]))];
export const lmgBag200 = () => [['tan', side([[62, 0], [-66, 0], [-72, -118], [-54, -150], [50, -150], [68, -118]], 96, -4) + bevel(14, 3)], ['tan', side([[64, 2], [-68, 2], [-68, -16], [64, -16]], 92, -4) + bevel(3)], ...hi(...[0, 1, 2, 3].map((i) => ['brass', rod(3, -26, 20, 30 + i * 0.5, 8 + i * 9, 10)]))];
export const lmgStock = () => [['poly', cut(side([[2, 12], [-60, 14], [-224, 10], [-238, -98], [-224, -106], [-120, -60], [2, -34]], 40) + bevel(6, 3), only(side([[-120, -24], [-196, -12], [-204, -72]], 60)))], ['rubber', side([[-224, 11], [-236, 9], [-250, -98], [-236, -105]], 39) + bevel(3, 2)]];
