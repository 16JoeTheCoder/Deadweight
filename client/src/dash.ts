// The instruments of the truck: five dials with needles, a row of shift lights, warning lamps, and a small screen with the gear and
// a plan of the machine. What never changes is drawn once; the rest only when it changes.
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { T, TRUCK, TRUCK_SCALE, TRUCK_SIZE, gearName } from '@shared/truck';
import { dials } from '@shared/upgrades';
import { DARK, Forge } from './forge';
import { toMesh, type Stage } from './stage';

/** What the instruments show: revolutions a minute, km/h, degrees, shares from 0 to 1, damage from 0 (whole) to 1. */
export interface Reading {
  rpm: number; kmh: number; fuel: number; temp: number; oil: number; gear: number; wear: number;
  engine: number; radiator: number; sump: number; tank: number; flat: ArrayLike<number>; bent: ArrayLike<number>; stall: boolean; hand: boolean; hull: number; km: number;
  /** Optional Slice 12 radio knob level (0=OFF, 1..3). */
  radio?: number;
  /** What its battery holds, 0 to 1. */
  charge?: number;
  /** Slice 17: truck noise 0..100, individual headlight health 0..1, active fault & warning countdown. */
  noise?: number;
  lampL?: number;
  lampR?: number;
  fault?: number;
  warn?: number;
  flares?: number;
}
const LEAN = 0.26, A = 2.3, { sin, cos, PI, max, min } = Math;
const dialState = new Float32Array(TRUCK_SIZE);
let primary = { fuel: 1, heat: 0, hull: 1 };
function readDials(r: Reading): { fuel: number; heat: number; hull: number } {
  dialState[T.FUEL] = r.fuel;
  dialState[T.TEMP] = r.temp;
  dialState[T.ENGINE] = r.engine;
  dialState[T.RADIATOR] = r.radiator;
  dialState[T.SUMP] = r.sump;
  dialState[T.TANK] = r.tank;
  dialState[T.WEAR] = r.wear;
  primary = dials(dialState, r.hull);
  return primary;
}
interface Dial { name: keyof typeof SHOWN; dx: number; y: number; r: number; at: [number, number, number] }
/** Ends of the two big scales: the limit plus a thousand, and what a burst can reach plus a little. */
const REVS = TRUCK.limit + 1000, KMH = 140;
const SHOWN = {
  revs: (r: Reading) => r.rpm / REVS,
  speed: (r: Reading) => r.kmh / KMH,
  fuel: () => primary.fuel,
  heat: () => primary.heat,
  hull: () => primary.hull,
};
/** Place in the cab (sideways from the driver's middle, height), size, and where the face lies in the picture. */
const DIALS: Dial[] = [
  { name: 'revs', dx: -0.127, y: 1.062, r: 0.069, at: [0, 0, 512] }, { name: 'speed', dx: 0.127, y: 1.062, r: 0.069, at: [512, 0, 512] },
  { name: 'fuel', dx: 0, y: 1.1, r: 0.031, at: [0, 512, 256] }, { name: 'heat', dx: -0.033, y: 1.033, r: 0.028, at: [256, 512, 256] }, { name: 'hull', dx: 0.033, y: 1.033, r: 0.028, at: [512, 512, 256] },
];
const INK = '#f0ead8', RED = '#e0402c', AMBER = '#ff9d2e', GREEN = '#6fdc6a';

function faces(g: CanvasRenderingContext2D): void {
  g.fillStyle = '#0b0b0d'; g.fillRect(0, 0, 1024, 768); g.textAlign = 'center'; g.textBaseline = 'middle';
  const face = (d: Dial, marks: number, big: number, red: [number, number], label: (i: number) => string, name: string): void => {
    const [x, y, s] = d.at, r = s / 2, X = x + r, Y = y + r, dir = (k: number): [number, number] => { const a = -A + 2 * A * k; return [sin(a), -cos(a)]; };
    const f = g.createRadialGradient(X, Y, 0, X, Y, r); f.addColorStop(0, '#1d1d20'); f.addColorStop(0.85, '#121214'); f.addColorStop(1, '#060607'); g.fillStyle = f; g.beginPath(); g.arc(X, Y, r, 0, 7); g.fill();
    if (red[1] > red[0]) { g.strokeStyle = RED; g.lineWidth = r * 0.05; g.beginPath(); g.arc(X, Y, r * 0.9, -A + 2 * A * red[0] - PI / 2, -A + 2 * A * red[1] - PI / 2); g.stroke(); }
    for (let i = 0; i <= marks; i++) {
      const k = i / marks, [c, e] = dir(k), main = i % big === 0; g.strokeStyle = k >= red[0] - 1e-6 && k <= red[1] ? RED : INK; g.lineWidth = r * (main ? 0.03 : 0.014);
      g.beginPath(); g.moveTo(X + c * r * 0.93, Y + e * r * 0.93); g.lineTo(X + c * r * (main ? 0.79 : 0.85), Y + e * r * (main ? 0.79 : 0.85)); g.stroke();
      if (main) { g.fillStyle = INK; g.font = `600 ${r * (s > 300 ? 0.17 : 0.3)}px sans-serif`; g.fillText(label(i / big), X + c * r * 0.61, Y + e * r * 0.61); }
    }
    g.fillStyle = '#b9b3a2'; g.font = `500 ${r * (s > 300 ? 0.1 : 0.2)}px sans-serif`; g.fillText(name, X, Y + r * (s > 300 ? 0.36 : 0.62));
  };
  face(DIALS[0], REVS / 200, 5, [TRUCK.limit / REVS, 1], (i) => String(i), 'rpm x1000');
  face(DIALS[1], 14, 2, [(KMH - 20) / KMH, 1], (i) => String(i * 20), 'km/h');
  face(DIALS[2], 8, 4, [0, 0.13], (i) => ['E', '½', 'F'][i], ''); face(DIALS[3], 8, 4, [0.78, 1], (i) => ['C', '', 'H'][i], ''); face(DIALS[4], 8, 4, [0, 0.28], (i) => ['0', '', '1'][i], '');
  // What the three primary small dials stand for: fuel pump, thermometer, hull shield.
  g.strokeStyle = g.fillStyle = INK; g.lineWidth = 6; g.lineJoin = 'round';
  const at = (d: Dial): [number, number] => [d.at[0] + 128, d.at[1] + 196];
  { const [x, y] = at(DIALS[2]); g.strokeRect(x - 15, y - 20, 22, 38); g.fillRect(x - 10, y - 14, 12, 10); g.beginPath(); g.moveTo(x + 8, y - 4); g.lineTo(x + 18, y - 4); g.lineTo(x + 18, y + 14); g.stroke(); }
  { const [x, y] = at(DIALS[3]); g.beginPath(); g.moveTo(x, y - 24); g.lineTo(x, y + 6); g.stroke(); g.beginPath(); g.arc(x, y + 10, 9, 0, 7); g.fill(); for (const q of [-18, -8]) { g.beginPath(); g.moveTo(x + 3, y + q); g.lineTo(x + 13, y + q); g.stroke(); } }
  { const [x, y] = at(DIALS[4]); g.beginPath(); g.moveTo(x, y - 22); g.lineTo(x + 17, y - 14); g.lineTo(x + 14, y + 6); g.lineTo(x, y + 20); g.lineTo(x - 14, y + 6); g.lineTo(x - 17, y - 14); g.closePath(); g.stroke(); }
}

const state = (d: number): number => (d > 0.66 ? 3 : d > 0.33 ? 2 : d > 0.05 ? 1 : 0), PAINT = ['#cfe6da', '#ffd36a', '#ff9a3a', '#ff4a36'];
/** Shift lights, lamps, and the screen, on one small picture. */
function live(g: CanvasRenderingContext2D, r: Reading, leds: number, lamps: boolean[]): void {
  g.fillStyle = '#08080a'; g.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 9; i++) { const on = i < leds; g.fillStyle = !on ? '#1b1b1e' : leds > 9 ? '#ff3a2a' : i < 4 ? GREEN : i < 7 ? AMBER : '#ff3a2a'; g.beginPath(); g.arc(34 + i * 55.5, 24, 17, 0, 7); g.fill(); if (on) { g.fillStyle = '#fff8'; g.beginPath(); g.arc(34 + i * 55.5, 21, 7, 0, 7); g.fill(); } }
  // Lamps: battery and stall, oil, heat, clutch, handbrake.
  g.lineWidth = 4; g.lineJoin = g.lineCap = 'round';
  lamps.forEach((on, i) => {
    const x = 51 + i * 102, y = 76; g.strokeStyle = g.fillStyle = on ? (i === 3 ? AMBER : i === 4 ? '#ff5a48' : RED) : '#26262a';
    g.beginPath();
    if (i === 0) { g.rect(x - 18, y - 9, 36, 22); g.moveTo(x - 11, y - 9); g.lineTo(x - 11, y - 14); g.moveTo(x + 11, y - 9); g.lineTo(x + 11, y - 14); g.moveTo(x - 12, y + 2); g.lineTo(x - 5, y + 2); g.moveTo(x + 5, y + 2); g.lineTo(x + 12, y + 2); g.moveTo(x + 8.5, y - 2); g.lineTo(x + 8.5, y + 6); }
    else if (i === 1) { g.rect(x - 17, y - 3, 22, 14); g.moveTo(x + 5, y); g.lineTo(x + 20, y - 10); g.moveTo(x - 6, y - 4); g.lineTo(x - 6, y - 12); g.moveTo(x - 12, y - 12); g.lineTo(x, y - 12); }
    else if (i === 2) { g.moveTo(x, y - 16); g.lineTo(x, y + 4); g.moveTo(x + 5, y - 12); g.lineTo(x + 12, y - 12); g.moveTo(x + 5, y - 4); g.lineTo(x + 12, y - 4); g.moveTo(x + 6, y + 8); g.arc(x, y + 8, 6, 0, 7); }
    else if (i === 3) { g.moveTo(x + 16, y); g.arc(x, y, 16, 0, 7); g.moveTo(x + 5, y); g.arc(x, y, 5, 0, 7); for (let k = 0; k < 4; k++) { const a = k * PI / 2 + 0.78; g.moveTo(x + cos(a) * 8, y + sin(a) * 8); g.lineTo(x + cos(a) * 13, y + sin(a) * 13); } }
    else { g.moveTo(x + 14, y); g.arc(x, y, 14, 0, 7); g.moveTo(x, y - 6); g.lineTo(x, y + 2); g.moveTo(x, y + 7); g.lineTo(x, y + 7.5); g.moveTo(x - 16, y - 12); g.arc(x, y, 20, 3.8, 2.5, true); }
    g.stroke();
  });
  // The screen: gear, km, chassis plan, plus Slice 12 three primary dial bars & radio knob indicator.
  const X = 0, Y = 104, d = readDials(r), radio = Math.max(0, Math.min(3, r.radio ?? 0));
  g.fillStyle = '#0d1614'; g.fillRect(X, Y, 256, 152); g.strokeStyle = '#2f4a44'; g.lineWidth = 2; g.strokeRect(X + 4, Y + 4, 248, 144);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = r.stall ? '#ff4a36' : '#d9fff0'; g.font = '700 82px sans-serif'; g.fillText(gearName(r.gear), X + 52, Y + 56);
  g.font = '600 18px monospace'; g.fillStyle = '#7fae9f'; g.fillText(`${r.km.toFixed(1)}`, X + 52, Y + 104);
  // The battery: how full, on a little one.
  { const q = r.charge ?? 1, col = q < 0.2 ? RED : q < 0.45 ? AMBER : GREEN; g.strokeStyle = col; g.lineWidth = 2.5; g.strokeRect(X + 100, Y + 24, 20, 40); g.fillStyle = col; g.fillRect(X + 106, Y + 18, 8, 5); const h = 33 * max(0, min(1, q)); g.fillRect(X + 103.5, Y + 60.5 - h, 13, h); }
  // Slice 17: Noise bar beside the battery, and warning icon if a fault is brewing or live.
  {
    const nz = max(0, min(1, (r.noise ?? 0) / 100));
    const ncol = nz > 0.7 ? RED : nz > 0.35 ? AMBER : '#6fdc6a';
    g.fillStyle = '#7fae9f'; g.font = '700 9px monospace'; g.textAlign = 'center'; g.fillText('NOISE', X + 110, Y + 74);
    g.fillStyle = '#1b2b27'; g.fillRect(X + 94, Y + 80, 32, 7);
    g.fillStyle = ncol; g.fillRect(X + 94, Y + 80, 32 * nz, 7);
    if ((r.fault ?? 0) > 0) {
      const warn = (r.warn ?? 0) > 0;
      g.fillStyle = warn ? AMBER : RED;
      g.beginPath(); g.moveTo(X + 110, Y + 92); g.lineTo(X + 121, Y + 111); g.lineTo(X + 99, Y + 111); g.closePath(); g.fill();
      g.fillStyle = '#0b0b0d'; g.font = '900 13px sans-serif'; g.fillText('!', X + 110, Y + 105);
    } else if (r.flares !== undefined) {
      g.fillStyle = '#f87171'; g.font = '700 11px monospace'; g.fillText(`FLR ${r.flares}`, X + 110, Y + 103);
    }
  }
  const cx = X + 184, c = (v: number): void => { g.fillStyle = g.strokeStyle = PAINT[state(v)]; };
  g.strokeStyle = '#5d8478'; g.lineWidth = 3; g.beginPath(); g.moveTo(cx - 18, Y + 14); g.quadraticCurveTo(cx, Y + 8, cx + 18, Y + 14); g.lineTo(cx + 22, Y + 48); g.lineTo(cx + 22, Y + 112); g.lineTo(cx - 22, Y + 112); g.lineTo(cx - 22, Y + 48); g.closePath(); g.stroke(); g.beginPath(); g.moveTo(cx - 20, Y + 50); g.lineTo(cx + 20, Y + 50); g.moveTo(cx - 20, Y + 74); g.lineTo(cx + 20, Y + 74); g.stroke();
  // Slice 17: Left & right headlight health on the nose of the chassis diagram.
  const drawLamp = (lx: number, hp: number): void => {
    g.fillStyle = hp <= 0.05 ? '#351818' : hp < 0.45 ? AMBER : '#fff7cc';
    g.fillRect(lx - 4, Y + 8, 8, 5);
    if (hp <= 0.05) { g.strokeStyle = RED; g.lineWidth = 1.5; g.beginPath(); g.moveTo(lx - 4, Y + 8); g.lineTo(lx + 4, Y + 13); g.moveTo(lx + 4, Y + 8); g.lineTo(lx - 4, Y + 13); g.stroke(); }
  };
  drawLamp(cx - 14, r.lampL ?? 1);
  drawLamp(cx + 14, r.lampR ?? 1);
  for (let i = 0; i < 4; i++) { c(max(r.flat[i], min(1, Math.abs(r.bent[i]) * 6) * 0.7)); g.fillRect(cx + (i & 1 ? 26 : -38), Y + (i < 2 ? 22 : 84), 12, 24); }
  c(r.radiator); g.fillRect(cx - 14, Y + 17, 28, 5); c(max(r.engine, 1 - r.hull)); g.fillRect(cx - 10, Y + 25, 20, 15); c(max(r.sump, r.oil < 0.35 ? 0.8 : 0)); g.beginPath(); g.arc(cx, Y + 46, 4, 0, 7); g.fill();
  c(r.wear); g.beginPath(); g.arc(cx, Y + 61, 6.5, 0, 7); g.lineWidth = 3; g.stroke(); c(max(r.tank, r.fuel < 0.13 ? 0.5 : 0)); g.fillRect(cx - 16, Y + 80, 14, 21);
  // Bottom strip: Fuel / Heat / Hull bars and Radio knob pill (OFF / 1 / 2 / 3).
  g.fillStyle = '#09100e'; g.fillRect(X + 6, Y + 120, 244, 26);
  const miniBar = (bx: number, label: string, val: number, col: string): void => {
    g.fillStyle = '#7fae9f'; g.font = '700 10px monospace'; g.textAlign = 'left'; g.fillText(label, bx, Y + 128);
    g.fillStyle = '#1b2b27'; g.fillRect(bx, Y + 135, 48, 6);
    g.fillStyle = col; g.fillRect(bx, Y + 135, 48 * max(0, min(1, val)), 6);
  };
  miniBar(X + 12, 'FUEL', d.fuel, d.fuel < 0.18 ? RED : AMBER);
  miniBar(X + 68, 'HEAT', d.heat, d.heat > 0.78 ? RED : '#f97316');
  miniBar(X + 124, 'HULL', d.hull, d.hull < 0.32 ? RED : GREEN);
  // Radio knob readout.
  const rx = X + 182;
  g.fillStyle = radio ? '#2b1e0a' : '#141c1a'; g.fillRect(rx, Y + 122, 64, 22);
  g.strokeStyle = radio ? AMBER : '#334641'; g.lineWidth = 1.5; g.strokeRect(rx, Y + 122, 64, 22);
  g.fillStyle = radio ? AMBER : '#5d7a72'; g.font = '700 11px monospace'; g.textAlign = 'center';
  g.fillText(radio ? `RAD ${radio}` : 'RAD OFF', rx + 32, Y + 133);
}

export class Dash {
  readonly meshes: Mesh[] = [];
  private readonly needles: { mesh: Mesh; show: (r: Reading) => number; at: number }[] = [];
  private readonly tex: DynamicTexture; private readonly still: DynamicTexture; private readonly mats: StandardMaterial[];
  private key = ''; private blink = 0;
  /** `x` is the driver's middle; the faces lean back like the binnacle they sit in. */
  constructor(stage: Stage, root: TransformNode, x: number) {
    const { scene } = stage, anchor = new TransformNode('dashRoot', scene); anchor.parent = root; anchor.scaling.setAll(TRUCK_SCALE);
    const glow = (t: DynamicTexture, name: string): StandardMaterial => { const m = new StandardMaterial(name, scene); m.disableLighting = true; m.emissiveTexture = t; m.emissiveColor = Color3.Black(); m.diffuseColor = Color3.Black(); m.specularColor = Color3.Black(); m.fogEnabled = false; return m; };
    this.still = new DynamicTexture('dials', { width: 1024, height: 768 }, scene, true); this.tex = new DynamicTexture('dash', { width: 512, height: 256 }, scene, true);
    faces(this.still.getContext() as unknown as CanvasRenderingContext2D); this.still.update(true); this.still.anisotropicFilteringLevel = this.tex.anisotropicFilteringLevel = 8;
    this.mats = [glow(this.still, 'dials'), glow(this.tex, 'dash')];
    const sheet = (name: string, mat: StandardMaterial, W: number, H: number, quads: { x: number; y: number; z: number; w: number; h: number; lean: number; yaw?: number; at: [number, number, number, number]; round?: boolean }[]): void => {
      const P: number[] = [], U: number[] = [], I: number[] = [], N: number[] = [];
      for (const q of quads) {
        const put = (a: number, b: number): number => { const s = sin(q.yaw ?? 0), c = cos(q.yaw ?? 0), u = a * q.w, v = b * q.h, z = v * sin(q.lean); P.push(q.x + u * c + z * s, q.y + v * cos(q.lean), q.z - u * s + z * c); N.push(0, 0, -1); U.push((q.at[0] + (a + 0.5) * q.at[2]) / W, 1 - (q.at[1] + (0.5 - b) * q.at[3]) / H); return P.length / 3 - 1; };
        if (q.round) { const m = put(0, 0), ring = Array.from({ length: 33 }, (_, i) => put(sin((i / 32) * 2 * PI) / 2, cos((i / 32) * 2 * PI) / 2)); for (let i = 0; i < 32; i++) I.push(m, ring[i + 1], ring[i]); }
        else { const a = put(-0.5, -0.5), b = put(-0.5, 0.5), c = put(0.5, 0.5), d = put(0.5, -0.5); I.push(a, c, b, a, d, c); }
      }
      const m = toMesh(name, scene, P, N, null, I, U); m.material = mat; m.parent = anchor; m.applyFog = false; this.meshes.push(m);
    };
    const Z = 0.594;
    sheet('dials', this.mats[0], 1024, 768, DIALS.map((d) => ({ x: x + d.dx, y: d.y, z: Z, w: d.r * 2, h: d.r * 2, lean: LEAN, at: [d.at[0], d.at[1], d.at[2], d.at[2]] as [number, number, number, number], round: true })));
    sheet('dash', this.mats[1], 512, 256, [
      { x: x - 0.127, y: 1.1425, z: 0.612, w: 0.13, h: 0.0125, lean: LEAN, at: [0, 0, 512, 48] }, { x, y: 0.988, z: 0.575, w: 0.13, h: 0.0145, lean: LEAN, at: [0, 48, 512, 56] },
      { x: x + 0.345, y: 1.205, z: 0.62, w: 0.168, h: 0.1, lean: 0.2, yaw: -0.42, at: [0, 104, 256, 152] },
    ]);
    // Rims, needles, and the case of the screen.
    const c = new Forge();
    for (const d of DIALS) for (let i = 0; i < 32; i++) { const a = (i / 32) * 2 * PI, b = ((i + 1) / 32) * 2 * PI, p = (t: number, r: number, o: number): [number, number, number] => [x + d.dx + sin(t) * r, d.y + cos(t) * r * cos(LEAN) + o * sin(LEAN), Z + cos(t) * r * sin(LEAN) - o * cos(LEAN)]; c.quad(p(a, d.r, 0.0005), p(b, d.r, 0.0005), p(b, d.r + 0.003, 0.007), p(a, d.r + 0.003, 0.007), [0.5, 0.5, 0.5], 0, [-sin(a), -cos(a), -1]); c.quad(p(a, d.r + 0.003, 0.007), p(b, d.r + 0.003, 0.007), p(b, d.r + 0.007, 0), p(a, d.r + 0.007, 0), [0.3, 0.3, 0.31], 0, [sin(a), cos(a), -1]); }
    const s2 = new Forge(); s2.box([0, 0, 0.0145], [0.19, 0.12, 0.026], DARK, 0, 0.2, 0.3); for (const e of [-1, 1]) for (const f of [-1, 1]) s2.tube([e * 0.089, f * 0.054, 0.004 + f * 0.011], [e * 0.089, f * 0.054, -0.0005 + f * 0.011], 0.0035, 0.0035, 6, [0.5, 0.5, 0.5]); s2.tube([0, -0.05, 0.03], [0, -0.1, 0.07], 0.012, 0.016, 8, DARK);
    const rim = c.mesh(stage, 'rims', anchor), box = s2.mesh(stage, 'screen-case', anchor); box.position.set(x + 0.345, 1.205, 0.62); box.rotationQuaternion = Quaternion.RotationYawPitchRoll(-0.42, 0, 0); this.meshes.push(rim, box);
    for (const d of DIALS) {
      const n = new Forge(), r = d.r; n.tri([-r * 0.035, -r * 0.18, 0], [r * 0.035, -r * 0.18, 0], [r * 0.012, r * 0.82, 0], [1, 0.45, 0.1], 0, [0, 0, -1]); n.tri([-r * 0.035, -r * 0.18, 0], [r * 0.012, r * 0.82, 0], [-r * 0.012, r * 0.82, 0], [1, 0.45, 0.1], 0, [0, 0, -1]); n.tube([0, 0, 0.002], [0, 0, -0.003], r * 0.13, r * 0.1, 12, DARK);
      const k = n.mesh(stage, `needle-${d.name}`, anchor); k.position.set(x + d.dx, d.y + 0.003 * sin(LEAN), Z - 0.004); this.needles.push({ mesh: k, show: SHOWN[d.name], at: 0 }); this.meshes.push(k);
    }
    for (const k of this.meshes) { stage.shadows.removeShadowCaster(k); k.receiveShadows = k === rim || k === box; }
  }
  set visible(on: boolean) { for (const m of this.meshes) if (m.isEnabled() !== on) m.setEnabled(on); }
  update(r: Reading, dt: number, night: number): void {
    this.blink = (this.blink + dt) % 0.24;
    const d = readDials(r), radio = Math.max(0, Math.min(3, r.radio ?? 0));
    for (const n of this.needles) { n.at += (max(-0.02, min(1.03, n.show(r))) - n.at) * min(1, dt * 14); n.mesh.rotationQuaternion = Quaternion.RotationYawPitchRollToRef(0, LEAN, -(-A + 2 * A * n.at), n.mesh.rotationQuaternion!); }
    const past = (r.rpm - (TRUCK.light - 900)) / 900, leds = r.rpm > TRUCK.light ? (this.blink < 0.12 ? 10 : 0) : max(0, min(9, Math.ceil(past * 9))), lamps = [r.stall, r.oil < 0.3 || r.sump > 0.66, r.temp > 108, r.wear > 0.5, r.hand];
    const key = `${leds}${lamps}${r.gear}${radio}${r.km.toFixed(1)}${Math.round(d.fuel * 20)},${Math.round(d.heat * 20)},${Math.round(d.hull * 20)},${Math.round((r.noise ?? 0) / 5)},${Math.round((r.lampL ?? 1) * 4)},${Math.round((r.lampR ?? 1) * 4)},${r.fault ?? 0},${(r.warn ?? 0) > 0 ? 1 : 0},${r.flares ?? -1}${[r.engine, 1 - r.hull, r.radiator, r.sump, r.wear, r.tank, r.flat[0], r.flat[1], r.flat[2], r.flat[3], r.bent[0] * 4, r.bent[1] * 4].map(state)}`;
    this.still.level = 0.82 - 0.2 * night; this.tex.level = 1 - 0.15 * night;
    if (key === this.key) return;
    this.key = key; live(this.tex.getContext() as unknown as CanvasRenderingContext2D, r, leds, lamps); this.tex.update(true);
  }
  dispose(): void { this.tex.dispose(); this.still.dispose(); for (const m of this.mats) m.dispose(); }
}
