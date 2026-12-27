// What the screen adds to the happenings of a road trip (shared/happenings.ts): whatever moves or shines there, and a small sign with
// an icon, two words and how far along it is. Where they are comes from the seed; how they stand from four bytes of the snapshot.
// Four shapes drawn many times over, so four draws at most, and none where nothing is near.
import { Constants } from '@babylonjs/core/Engines/constants';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { Ev, Note, type GameEvent } from '@shared/contracts';
import { CHUNK } from '@shared/frame';
import { CONVOY_AT, DECK_H, DROP_AT, DROP_OFF, HapKind as K, MINE_AT, NEST_H, PATH, happeningsOf, type Happening } from '@shared/gen/happening-plan';
import type { Highway } from '@shared/gen/highway';
import { DONE, DRONE_S, DRONE_STEP, TOLL, droneAt } from '@shared/happenings';
import type { Land } from '@shared/land';
import { clamp } from '@shared/math';
import { TRUCK_POSE as P, type ClientSession, type TruckView } from '@shared/net';
import type { Sound } from './audio';
import type { SubmitFlareLight } from './flare-view';
import { icon, type Icon } from './icons';
import { air, breathe } from './scenery-material';
import type { Stage } from './stage';
import { Swarm, boxes, disc, shape } from './swarm';

type RGB = readonly [number, number, number];
const SIGNS: readonly (readonly [Icon, string])[] = [['drop', 'Supply plane'], ['eye', 'Blind smoke'], ['fuel', 'Fuel tanker'], ['turret', 'Lone turret'], ['drone', 'Drone nest'], ['siren', 'Hand siren'], ['bang', 'Mines'], ['depot', 'Lost convoy'], ['foe', 'Stuck raiders'], ['eye', 'Sniper'], ['chain', 'Road toll'], ['ambush', 'Roof ambush'], ['people', 'Full bus'], ['people', 'The herd'], ['horn', 'Car alarm']];
const STEEL: RGB = [0.4, 0.41, 0.4], DARK: RGB = [0.1, 0.1, 0.11], WOOD: RGB = [0.52, 0.38, 0.22], CLOTH: RGB = [0.78, 0.36, 0.14], PALE: RGB = [0.86, 0.83, 0.74], OLIVE: RGB = [0.33, 0.34, 0.22], RUST: RGB = [0.45, 0.22, 0.12], OCHRE: RGB = [0.72, 0.52, 0.2], SKIN: RGB = [0.5, 0.52, 0.42];
/** Metres at which one is drawn, and at which its sign comes up. */
const FAR = 420, TOLD = 210;

export class HappeningsView {
  private readonly stage: Stage; private readonly road: Highway; private readonly land: Land; private readonly sound: Sound; private readonly light: SubmitFlareLight;
  private readonly plan: readonly Happening[];
  private readonly glow: Swarm; private readonly smoke: Swarm; private readonly box: Swarm; private readonly drum: Swarm;
  /** As last heard of: how far on, bits, level. */
  private readonly phase: Uint8Array; private readonly bits: Uint8Array; private readonly t: Float32Array;
  private readonly sign = document.createElement('div'); private readonly purse = document.createElement('div');
  private shown = ''; private bar = -1; private gain = 0; private gainT = 0;
  private clock = 0; private beep = 0; private age = 0; private flash = 0;
  /** The frame parts are set in: a place and three axes. */
  private readonly f = new Float64Array(12);
  private readonly p = { x: 0, y: 0, z: 0 }; private readonly eye = new Float64Array(6); private shade = 1;

  constructor(stage: Stage, road: Highway, land: Land, parent: HTMLElement, sound: Sound, light: SubmitFlareLight) {
    this.stage = stage; this.road = road; this.land = land; this.sound = sound; this.light = light;
    this.plan = happeningsOf(road);
    const n = this.plan.length; this.phase = new Uint8Array(n); this.bits = new Uint8Array(n); this.t = new Float32Array(n);
    const soft = (name: string, mode: number, cap: number): Swarm => {
      const mesh = disc(stage, name), m = new StandardMaterial(name, stage.scene);
      m.disableLighting = true; m.emissiveColor = Color3.White(); m.backFaceCulling = false; m.fogEnabled = false; m.disableDepthWrite = true; m.alpha = 0.999; m.alphaMode = mode;
      mesh.material = m; mesh.hasVertexAlpha = true; mesh.applyFog = false;
      return new Swarm(mesh, cap);
    };
    const solid = (mesh: Mesh, cap: number): Swarm => { const m = new StandardMaterial(`${mesh.name}-paint`, stage.scene); m.specularColor = new Color3(0.08, 0.08, 0.08); breathe(m, stage.tex); mesh.material = m; /* `boxes` winds its faces inwards. */ mesh.flipFaces(true); return new Swarm(mesh, cap); };
    this.smoke = soft('hap-smoke', Constants.ALPHA_COMBINE, 160); this.glow = soft('hap-glow', Constants.ALPHA_ADD, 96);
    this.box = solid(boxes(stage, 'hap-box', [[0, 0, 0, 1, 1, 1]], [1, 1, 1]), 220);
    const at: number[] = [], col: number[] = [], idx: number[] = [], N = 10, put = (a: number, y: number, r = 0.5): void => { at.push(Math.cos(a) * r, y, Math.sin(a) * r); col.push(1, 1, 1, 1); };
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2, b = ((i + 1) / N) * Math.PI * 2, o = at.length / 3;
      put(a, -0.5); put(b, -0.5); put(b, 0.5); put(a, 0.5); idx.push(o, o + 2, o + 1, o, o + 3, o + 2);
      put(a, 0.5); put(b, 0.5); put(0, 0.5, 0); idx.push(o + 4, o + 6, o + 5); put(a, -0.5); put(b, -0.5); put(0, -0.5, 0); idx.push(o + 7, o + 8, o + 9);
    }
    this.drum = solid(shape(stage, 'hap-drum', at, col, idx), 90);
    this.sign.className = 'hapsign'; this.sign.hidden = true; this.purse.className = 'happurse'; this.purse.hidden = true;
    parent.append(this.sign, this.purse);
  }

  // ---------------------------------------------------------------- shapes

  /** `off` metres to its side, `dz` along, in the screen's own frame. */
  private at(h: Happening, off: number, dz: number): { x: number; y: number; z: number } {
    const z = h.z + dz, s = this.road.slope(z), x = this.road.x(z) + h.side * off * Math.sqrt(1 + s * s), { p } = this;
    p.x = x - this.land.originX * CHUNK; p.z = z - this.land.originZ * CHUNK; p.y = this.road.height(x, z);
    return p;
  }
  /** Parts from here on hang off this place, turned so. */
  private frame(x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0): void {
    const { f } = this, cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
    const yx = sy * sp, yy = cp, yz = cy * sp;
    f[0] = x; f[1] = y; f[2] = z;
    f[3] = cy * cr + yx * sr; f[4] = yy * sr; f[5] = -sy * cr + yz * sr;
    f[6] = yx * cr - cy * sr; f[7] = yy * cr; f[8] = yz * cr + sy * sr;
    f[9] = sy * cp; f[10] = -sp; f[11] = cy * cp;
  }
  private part(s: Swarm, x: number, y: number, z: number, w: number, h: number, d: number, c: RGB, k = 1): void {
    const { f } = this;
    s.add(f[3] * w, f[4] * w, f[5] * w, f[6] * h, f[7] * h, f[8] * h, f[9] * d, f[10] * d, f[11] * d, f[0] + f[3] * x + f[6] * y + f[9] * z, f[1] + f[4] * x + f[7] * y + f[10] * z, f[2] + f[5] * x + f[8] * y + f[11] * z, c[0] * k, c[1] * k, c[2] * k, 1);
  }
  private block(x: number, y: number, z: number, w: number, h: number, d: number, c: RGB, k = 1): void { this.part(this.box, x, y, z, w, h, d, c, k); }
  /** A drum standing up. */
  private can(x: number, y: number, z: number, r: number, h: number, c: RGB, k = 1): void { this.part(this.drum, x, y, z, r * 2, h, r * 2, c, k); }
  /** A drum lying along z, or along x. */
  private pipe(x: number, y: number, z: number, r: number, len: number, c: RGB, across = false): void {
    const { f } = this, d = r * 2, u = across ? 6 : 3, v = across ? 9 : 6, w = across ? 3 : 9;
    this.drum.add(f[u] * d, f[u + 1] * d, f[u + 2] * d, f[w] * len, f[w + 1] * len, f[w + 2] * len, f[v] * d, f[v + 1] * d, f[v + 2] * d, f[0] + f[3] * x + f[6] * y + f[9] * z, f[1] + f[4] * x + f[7] * y + f[10] * z, f[2] + f[5] * x + f[8] * y + f[11] * z, c[0], c[1], c[2], 1);
  }
  /** A soft spot that faces the eye. */
  private spot(s: Swarm, x: number, y: number, z: number, w: number, h: number, r: number, g: number, b: number, a: number): void {
    const { eye: e } = this;
    s.add(e[0] * w, e[1] * w, e[2] * w, e[3] * h, e[4] * h, e[5] * h, 0, 0, 1, x, y, z, r, g, b, a);
  }
  /** A column of smoke: `n` puffs rising `high` metres, as dark as `k`. */
  private plume(x: number, y: number, z: number, n: number, high: number, wide: number, k: number, a: number): void {
    for (let i = 0; i < n; i++) {
      const u = (i / n + (this.clock * 2.2) / high) % 1, w = wide * (0.35 + u * 1.5), g = (k + u * 0.12) * this.shade;
      this.spot(this.smoke, x + Math.sin(i * 2.4 + this.clock * 0.3) * w * 0.4 + u * high * 0.18, y + u * high, z + Math.cos(i * 1.7) * w * 0.4, w, w, g, g * 0.97, g * 0.92, a * (1 - u) * Math.min(1, u * 6 + 0.25));
    }
  }
  private fire(x: number, y: number, z: number, size: number): void {
    for (let i = 0; i < 6; i++) { const u = (i / 6 + this.clock * 1.4) % 1, w = size * (0.75 - u * 0.5); this.spot(this.glow, x + Math.sin(i * 2.6 + this.clock * 5) * size * 0.35, y + u * size * 1.7, z + Math.cos(i * 1.9) * size * 0.3, w, w * 1.35, 1, 0.5 - u * 0.25, 0.12, 0.6 * (1 - u)); }
    this.light(x, y + size, z, 16, 1.5 + Math.sin(this.clock * 13) * 0.25, 0.68, 0.24);
  }
  /** Something here is worth pulling up for. */
  private prize(x: number, y: number, z: number): void { const k = 0.5 + 0.25 * Math.sin(this.clock * 4); this.spot(this.glow, x, y + Math.sin(this.clock * 2) * 0.15, z, 0.6, 0.6, 1, 0.75, 0.25, k); }
  private lamp(x: number, y: number, z: number, c: RGB, size: number, a: number): void { this.spot(this.glow, x, y, z, size, size, c[0], c[1], c[2], a); this.spot(this.glow, x, y, z, size * 0.3, size * 0.3, 1, 0.9, 0.8, a); }
  private crate(x: number, y: number, z: number, yaw: number): void {
    this.frame(x, y, z, yaw, 0.06, -0.05);
    this.block(0, 0.42, 0, 1.15, 0.8, 1.15, WOOD); this.block(0, 0.44, 0, 1.19, 0.16, 1.19, PALE); this.block(0, 0.44, 0, 0.2, 0.84, 1.2, OLIVE);
    // Its parachute, spread on the ground beside it.
    this.frame(x + 1.3, y, z + 1.2, yaw + 0.4, 0, 0.1); this.block(0, 0.12, 0, 2, 0.14, 1.7, CLOTH); this.block(0.5, 0.2, 0.5, 1.3, 0.16, 1.1, PALE);
  }

  // ---------------------------------------------------------------- a frame

  update(dt: number, session: ClientSession): void {
    const { plan, stage, phase, bits, t } = this, cam = stage.camera.position, v = stage.camera.getViewMatrix().m, wz = cam.z + this.land.originZ * CHUNK, now = session.happening;
    this.clock += dt; this.beep -= dt; this.flash -= dt;
    this.eye[0] = v[0]; this.eye[1] = v[4]; this.eye[2] = v[8]; this.eye[3] = v[1]; this.eye[4] = v[5]; this.eye[5] = v[9];
    this.shade = clamp((air.haze[0] + air.haze[1] + air.haze[2]) / 1.5, 0.12, 1);
    if (now.i >= 0 && now.i < plan.length) {
      if (now.phase !== phase[now.i]) this.age = 0;
      phase[now.i] = now.phase; bits[now.i] = now.bits; t[now.i] = Math.abs(now.t - t[now.i]) > 40 ? now.t : t[now.i] + (now.t - t[now.i]) * Math.min(1, dt * 8);
    }
    this.age += dt;
    // The truck that leads, which guns and drones are after.
    let lead: TruckView | null = null;
    for (const q of session.trucks) if (q.present && !q.dead && (!lead || q.now[P.X + 2] > lead.now[P.X + 2])) lead = q;
    let best = -1, near = TOLD;
    for (let i = 0; i < plan.length; i++) {
      const d = plan[i].z - wz;
      if (d < -FAR || d > FAR) continue;
      this.show(plan[i], i, lead);
      const ahead = d > 0 ? d : -d * 3;
      if (phase[i] !== DONE && ahead < near) { near = ahead; best = i; }
    }
    for (const s of [this.box, this.drum, this.smoke, this.glow]) s.flush();
    this.words(best, dt);
  }

  private show(h: Happening, i: number, lead: TruckView | null): void {
    const { phase, bits, clock } = this, s = h.side, over = phase[i] === DONE, b = bits[i];
    switch (h.kind) {
      case K.PLANE: {
        for (let k = 0; k < DROP_AT.length; k++) if (!(b & (1 << k))) { const { x, y, z } = this.at(h, DROP_OFF, DROP_AT[k]); this.crate(x, y, z, k * 1.3); this.prize(x, y + 1.7, z); }
        const e = this.at(h, 22, 3); this.plume(e.x, e.y + 1.5, e.z, 12, 22, 1.5, 0.2, 0.55);
        return;
      }
      case K.SMOKE: {
        const f = this.at(h, 3.4, 0), { x, y, z } = f;
        this.fire(x, y + 0.7, z, 1.5); this.fire(x + s * 3.2, y + 0.6, z + 3.4, 1);
        this.plume(x, y + 1.5, z, 26, 34, 3.4, 0.1, 0.85);
        // Low over the whole road, too thick to see through.
        for (let k = 0; k < 46; k++) {
          const a = k * 2.39996, r = 11 * Math.sqrt((k + 0.5) / 46), u = clock * 0.25 + k, g = (0.13 + (k % 5) * 0.018) * this.shade;
          this.spot(this.smoke, x - s * 3 + Math.cos(a) * r * 0.95 + Math.sin(u) * 0.8, y + 1.2 + (k % 4) * 1.1, z + 2 + Math.sin(a) * r * 1.15 + Math.cos(u) * 0.8, 3.3, 2.9, g * 1.06, g, g * 0.94, 0.62);
        }
        if (!over) { const c = this.at(h, 6.7, 3.6); this.prize(c.x, c.y + 2.1, c.z); }
        return;
      }
      case K.TANKER: {
        const { x, y, z } = this.at(h, 9.6, 0);
        if (b & 1) { this.fire(x, y + 1.4, z - 1.6, 2.2); this.plume(x, y + 2, z, 24, 36, 2.8, 0.09, 0.8); return; }
        // A pump and its hose on the road's side.
        this.frame(x - s * 2, y, z - 2, s > 0 ? 0 : Math.PI);
        this.block(0, 0.45, 0, 0.6, 0.9, 0.8, CLOTH); this.pipe(0, 1, 0, 0.2, 0.7, STEEL); this.pipe(0.7, 0.9, 0, 0.05, 1.2, DARK, true);
        if (!over) this.prize(x - s * 2, y + 1.9, z - 2);
        return;
      }
      case K.TURRET: return this.turret(h, i, lead);
      case K.NEST: return this.nest(h, i, lead);
      case K.SIREN: {
        const { x, y, z } = this.at(h, 9.2, 0), on = phase[i] === 1, up = clamp(this.t[i] / 255, 0, 1);
        this.frame(x, y, z, 0); this.can(0, 2.3, 0, 0.14, 4.6, STEEL); this.can(0, 0.15, 0, 0.5, 0.3, DARK);
        // Two horns that turn as it is cranked, and the crank at hand height.
        this.frame(x, y + 4.7, z, clock * (on ? 2.4 : up * 2)); this.block(0, 0, 0, 0.55, 0.5, 0.55, CLOTH);
        for (const e of [-1, 1]) for (let k = 0; k < 3; k++) this.pipe(0, 0.05, e * (0.45 + k * 0.32), 0.16 + k * 0.15, 0.34, k === 2 ? PALE : CLOTH);
        this.frame(x - s * 0.25, y + 1.15, z, 0, up * 30); this.pipe(0, 0, 0, 0.16, 0.3, DARK, true); this.block(-s * 0.2, 0.2, 0, 0.06, 0.5, 0.06, STEEL); this.pipe(-s * 0.32, 0.42, 0, 0.05, 0.24, WOOD, true);
        if (on || up > 0.05) { const k = 0.5 + 0.5 * Math.sin(clock * 7); this.lamp(x, y + 5.3, z, [1, 0.5, 0.15], 0.9, 0.35 + k * 0.5); this.light(x, y + 5.3, z, 18, 1.1 * k, 0.5 * k, 0.15 * k); }
        const g = this.at(h, 9.6, 2.7), big = over || on;
        this.frame(g.x, g.y, g.z);
        this.block(0, 0.85, 0, 2.2, big ? 1.5 : 1.7, 2.2, WOOD); for (const e of [-0.95, 0.95]) this.block(e, 0.85, 0, 0.16, 1.72, 2.26, OLIVE); this.block(0, 0.85, 0, 2.25, 0.18, 2.25, OLIVE);
        if (big) { this.frame(g.x + s * 1.9, g.y + 0.9, g.z, 0, 0, s * 0.9); this.block(0, 0, 0, 2.1, 0.12, 2.1, WOOD); } else this.prize(g.x, g.y + 2.4, g.z);
        if (on && this.beep <= 0) { this.beep = 0.55; this.sound.play('horn', 1, 0.62 + 0.2 * Math.sin(clock * 2), { x, y: y + 4, z }, 160); }
        return;
      }
      case K.MINES: {
        for (let k = 0; k < MINE_AT.length; k++) {
          const { x, y, z } = this.at(h, MINE_AT[k][0], MINE_AT[k][1]);
          this.frame(x, y, z, k * 1.1);
          if (b & (1 << k)) { this.can(0, 0.012, 0, 1.3, 0.02, DARK, 0.6); this.can(0, 0.02, 0, 0.7, 0.03, DARK, 0.3); continue; }
          // Broken tarmac heaped over a plate, three prongs, and a dab of white by whoever got through.
          this.can(0, 0.04, 0, 0.75, 0.08, RUST, 0.8); this.can(0, 0.11, 0, 0.42, 0.1, OLIVE, 1.2); this.can(0, 0.19, 0, 0.14, 0.1, CLOTH);
          for (let q = 0; q < 3; q++) this.block(Math.cos(q * 2.1) * 0.62, 0.1, Math.sin(q * 2.1) * 0.62, 0.32, 0.14, 0.26, DARK, 2);
          this.spot(this.glow, x, y + 0.27, z, 0.16, 0.16, 1, 0.25, 0.1, 0.35 + 0.35 * Math.sin(clock * 3 + k));
        }
        for (let d = -30; d <= 30; d += 7.5) for (const e of [-2.1, 2.1]) {
          const { x, y, z } = this.at(h, PATH + e, d);
          this.frame(x, y, z, 0, 0, 0.04 * e); this.block(0, 0.55, 0, 0.09, 1.1, 0.09, PALE); this.block(0, 0.95, -0.05, 0.34, 0.24, 0.03, e < 0 ? CLOTH : PALE);
          if (this.shade < 0.5) this.spot(this.glow, x, y + 1, z, 0.2, 0.2, 1, 0.9, 0.7, 0.4);
        }
        if (!over) { const c = this.at(h, 11.6, 24); this.prize(c.x, c.y + 1.9, c.z); }
        return;
      }
      case K.CONVOY:
        for (let k = 0; k < 3; k++) {
          const { x, y, z } = this.at(h, CONVOY_AT[k][0], CONVOY_AT[k][1]);
          if (!(b & (1 << k)) && !over) this.prize(x - s * Math.sign(CONVOY_AT[k][0]) * 1.8, y + 2.6, z);
          // Hazard lamps that still have a little charge.
          if ((clock + k * 0.37) % 1.4 < 0.5) this.lamp(x - s * Math.sign(CONVOY_AT[k][0]) * 1.2, y + 1, z - 4.2, [1, 0.5, 0.1], 0.4, 0.7);
        }
        return;
      case K.BROKEN: {
        const { x, y, z } = this.at(h, 9, -4.6);
        this.plume(x, y + 1.6, z, 10, 9, 0.9, 0.75, 0.4);
        const c = this.at(h, 10.8, -6.8); this.fire(c.x, c.y + 0.1, c.z, 0.5); this.frame(c.x, c.y, c.z); this.can(0, 0.12, 0, 0.45, 0.24, DARK);
        if (phase[i] === 2) { const q = this.at(h, 9, 3); this.prize(q.x, q.y + 3, q.z); }
        return;
      }
      case K.SNIPER: {
        const { x, y, z } = this.at(h, 16.5, 0);
        // Rags on the rail, seen from afar.
        this.frame(x, y + DECK_H, z - 1.95); this.block(0.2, 0.55, 0, 2.6, 0.7, 0.05, CLOTH); this.block(-0.4, 0, 0, 0.5, 0.9, 0.04, CLOTH);
        if (b) { const k = b / 180; this.spot(this.glow, x - s * 0.8, y + DECK_H + 1.6, z - 1.6, 0.25 + k * 1.2, 0.25 + k * 1.2, 1, 0.95, 0.8, 0.35 + k * 0.6); this.spot(this.glow, x - s * 0.8, y + DECK_H + 1.6, z - 1.6, k * 3.4, 0.09, 1, 0.95, 0.8, k * 0.8); }
        if (phase[i] === 2) { const q = this.at(h, 13.2, 4); this.prize(q.x, q.y + 1.8, q.z); }
        return;
      }
      case K.TOLL: {
        const down = phase[i] >= 2;
        for (const e of [-1, 1]) {
          const { x, y, z } = this.at(h, e * 7.3, 0);
          this.frame(x, y, z); this.block(0, 0.55, 0, 0.7, 1.1, 0.7, STEEL); this.pipe(0, 1, 0, 0.3, 0.95, e > 0 ? CLOTH : DARK, true); this.can(0, 1.6, 0, 0.06, 1.2, STEEL);
          this.lamp(x, y + 2.3, z, down ? [0.6, 0.8, 0.4] : [1, 0.3, 0.12], 0.55, 0.75); this.light(x, y + 2.3, z, 9, down ? 0.3 : 0.7, 0.3, 0.1);
        }
        // Links, sagging in the middle and hung with rags; on the ground once it is let go.
        const n = 34, m = this.at(h, 0, 0), x = m.x, y = m.y, z = m.z, slack = Math.min(1, this.age * 2.5);
        for (let k = 0; k <= n; k++) {
          const u = (k / n) * 2 - 1, high = 1.05 - 0.28 * (1 - u * u), lie = down ? 1 - slack * 0.95 : 1, bow = down ? Math.sin(k * 0.9) * 0.4 * slack : 0;
          this.frame(x + u * 7, y + 0.04 + high * lie, z + bow, 0, k & 1 ? 0.8 : -0.8, u * 0.12); this.block(0, 0, 0, 0.5, 0.24, 0.12, STEEL, 1.2);
          if (k % 4 === 2 && k < n - 1) { this.frame(x + u * 7, y + 0.04 + high * lie, z + bow - 0.08, 0, Math.sin(this.clock * 2 + k) * 0.12); this.block(0, down ? 0 : -0.38, 0, 0.7, down ? 0.04 : 0.7, 0.03, k % 8 === 2 ? CLOTH : PALE); }
        }
        return;
      }
      case K.ROOFS: if (phase[i] === 2) { const { x, y, z } = this.at(h, 9.6, 0); this.prize(x, y + 1.4, z); } return;
      case K.BUS: return this.bus(h, i);
      case K.HERD: {
        if (over) return;
        // Dust over the crossing, thicker while they are on it.
        const n = phase[i] ? 22 : 10, k = 0.8 * this.shade;
        for (let q = 0; q < n; q++) { const { x, y, z } = this.at(h, phase[i] ? 26 - ((q * 7.3 + clock * 2) % 46) : 20 + (q % 5) * 6, ((q * 5) % 17) - 8); this.spot(this.smoke, x, y + 0.8 + Math.sin(clock + q) * 0.3, z, 2.6, 1.5, k, k * 0.86, k * 0.66, 0.16); }
        return;
      }
      case K.ALARM: {
        const { x, y, z } = this.at(h, 8.6, 0), on = phase[i] === 1, lit = on ? clock % 0.7 < 0.35 : false;
        if (lit) { for (const ex of [-0.8, 0.8]) for (const ez of [-2.25, 2.25]) this.lamp(x + ex, y + 0.75, z + ez, [1, 0.55, 0.12], 0.8, 0.9); this.light(x, y + 1.2, z, 14, 1.3, 0.62, 0.14); }
        // Quiet, a small red light behind the glass says it is armed.
        else if (!on && !(b & 2) && clock % 1.6 < 0.8) this.lamp(x - s * 0.5, y + 1.35, z - 1.3, [1, 0.15, 0.08], 0.3, 0.9);
        if (on && this.beep <= 0) { this.beep = 0.7; this.sound.play('horn', 1, 1.25, { x, y, z }, 120); }
        if (!over && !(b & 1)) this.prize(x, y + 1.7, z + 2.3);
        return;
      }
    }
  }

  private turret(h: Happening, i: number, lead: TruckView | null): void {
    const { x, y, z } = this.at(h, 10.6, 0), ph = this.phase[i], dead = ph >= 2, on = ph === 1 && lead;
    const dx = on ? lead.now[P.X] - x : -h.side * 4, dz = on ? lead.now[P.X + 2] - z : -10, yaw = on ? Math.atan2(dx, dz) : Math.atan2(dx, dz) + Math.sin(this.clock * 0.5) * 0.9;
    this.frame(x, y, z); this.can(0, 0.2, 0, 0.95, 0.4, DARK, 2); this.can(0, 0.75, 0, 0.45, 0.8, STEEL); for (const a of [0.5, 2.6, 4.7]) this.block(Math.cos(a) * 0.6, 0.35, Math.sin(a) * 0.6, 0.24, 0.7, 0.24, OLIVE);
    this.frame(x, y + 1.6, z, yaw, dead ? 0.55 : 0.02, dead ? 0.35 : 0);
    this.block(0, 0, -0.1, 1, 0.8, 1.2, OLIVE); this.block(0, 0.05, 0.55, 1.5, 0.95, 0.1, STEEL); this.block(0.75, -0.1, -0.1, 0.4, 0.55, 0.8, DARK, 2); this.pipe(-0.62, 0.1, -0.1, 0.22, 0.5, DARK);
    for (const e of [-0.25, 0.25]) { this.pipe(e, 0.02, 1.25, 0.07, 1.5, DARK); this.pipe(e, 0.02, 1.95, 0.1, 0.25, STEEL); }
    if (dead) { this.plume(x, y + 2, z, 12, 12, 0.8, 0.14, 0.6); if (ph === 2) { const c = this.at(h, 13.6, 9); this.prize(c.x, c.y + 2, c.z); } return; }
    this.lamp(x, y + 2.25, z, on ? [1, 0.22, 0.1] : [1, 0.6, 0.15], 0.45, on ? 0.95 : 0.5 + 0.3 * Math.sin(this.clock * 3));
    if (!on || !(this.bits[i] & 1)) return;
    // Its rounds: a flash, and a streak on the way over.
    if (this.flash <= 0) this.flash = 0.18;
    const u = 1 - this.flash / 0.18, d = Math.hypot(dx, dz) || 1, y1 = lead.now[P.X + 1] + 1 - y - 1.6;
    if (u < 0.35) { this.spot(this.glow, x + (dx / d) * 2.2, y + 1.65, z + (dz / d) * 2.2, 0.9, 0.9, 1, 0.7, 0.3, 0.9); this.light(x, y + 2, z, 12, 1, 0.6, 0.25); }
    for (let k = 0; k < 5; k++) { const q = Math.min(1, u + k * 0.012); this.spot(this.glow, x + dx * q, y + 1.6 + y1 * q, z + dz * q, 0.2, 0.2, 1, 0.75, 0.35, 0.9); }
  }

  private nest(h: Happening, i: number, lead: TruckView | null): void {
    const { x, y, z } = this.at(h, 11, 0), top = y + NEST_H, ph = this.phase[i], b = this.bits[i], shot = ph === DONE && (b & 128) > 0 && b !== 255;
    this.frame(x, top, z, 0, shot ? 0.5 : 0, shot ? 0.3 : 0);
    this.block(0, 0, 0, 1.7, 1.1, 1.7, shot ? DARK : OLIVE); this.block(0, 0.62, 0, 1.95, 0.14, 1.95, STEEL);
    for (let k = 0; k < 3; k++) this.block(-0.55 + k * 0.55, -0.05, -0.87, 0.42, 0.55, 0.06, DARK);
    if (shot) { this.plume(x, top + 0.5, z, 8, 8, 0.6, 0.2, 0.5); return; }
    if (ph === 0) { this.lamp(x, top + 0.95, z, [1, 0.25, 0.12], 0.7, 0.45 + 0.45 * Math.sin(this.clock * 4)); for (let k = 0; k < 3; k++) this.drone(x - 0.55 + k * 0.55, top + 0.85, z, 0, false); return; }
    if (ph !== 1 || !lead) return;
    // Its age as the server counts it, run on between two snapshots.
    const said = this.t[i] / DRONE_STEP, age = Math.abs(this.age - said) > 0.7 ? (this.age = said) : this.age;
    if (age < DRONE_S) for (let k = 0; k < 3; k++) if (b & (1 << k)) { droneAt(k, age, x, top, z, lead.now[P.X], lead.now[P.X + 1], lead.now[P.X + 2], this.p); this.drone(this.p.x, this.p.y, this.p.z, age * 1.1 + k * 2.1 + Math.PI / 2, true); }
    if (this.beep <= 0) { this.beep = 1.1; this.sound.play('whoosh', 0.35, 2.2, this.p, 30); }
  }
  private drone(x: number, y: number, z: number, yaw: number, up: boolean): void {
    this.frame(x, y, z, yaw, up ? 0.14 : 0);
    this.block(0, 0, 0, 0.5, 0.2, 0.7, OLIVE); this.block(0, -0.2, 0.1, 0.2, 0.22, 0.3, DARK); this.block(0, 0.04, 0, 1.5, 0.06, 0.08, DARK, 2); this.block(0, 0.04, 0, 0.08, 0.06, 1.5, DARK, 2);
    if (!up) return;
    for (const e of [[0.75, 0], [-0.75, 0], [0, 0.75], [0, -0.75]]) this.can(e[0], 0.12, e[1], 0.34, 0.02, STEEL);
    this.lamp(x, y - 0.15, z, [1, 0.22, 0.1], 0.35, 0.9);
  }

  /** Rocks on its springs the angrier they get; hands on the glass. */
  private bus(h: Happening, i: number): void {
    const { x, y, z } = this.at(h, 8.9, 0), { clock } = this, s = h.side, ph = this.phase[i], open = ph === 2 || (ph === DONE && this.t[i] > 250), rage = open ? 0 : clamp(this.t[i] / 255, 0, 1);
    this.frame(x, y, z, 0, Math.sin(clock * 7) * 0.012 * rage, Math.sin(clock * 9) * (0.008 + 0.075 * rage) * (rage > 0.02 ? 1 : 0));
    this.block(0, 1.02, 0, 2.5, 0.95, 10.4, OCHRE); this.block(0, 0.75, 0, 2.54, 0.16, 10.44, RUST); this.block(0, 2.02, 0, 2.3, 1.1, 10.1, DARK); this.block(0, 2.72, 0, 2.5, 0.32, 10.4, PALE);
    for (const e of [-1, 1]) for (let k = 0; k <= 6; k++) this.block(e * 1.2, 2.02, -5.1 + k * 1.7, 0.1, 1.1, 0.24, OCHRE);
    this.block(0, 0.62, -5.25, 2.5, 0.3, 0.2, STEEL); this.block(0, 0.62, 5.25, 2.5, 0.3, 0.2, STEEL); for (const e of [-0.9, 0.9]) this.block(e, 1.05, -5.23, 0.36, 0.28, 0.06, PALE);
    // Bundles on the roof, planks across the door they shut.
    this.block(-0.3, 3.1, -2.5, 1.4, 0.5, 1.8, WOOD); this.block(0.3, 3.05, 1, 1.5, 0.4, 2.2, CLOTH, 0.8); this.block(0, 3.1, 3.2, 1.2, 0.5, 1.1, OLIVE);
    if (!open) for (const q of [1.35, 1.9, 2.4]) this.block(-s * 1.27, q, -2.6, 0.08, 0.2, 2, WOOD);
    else this.block(-s * 1.28, 1.6, -2.6, 0.04, 1.9, 1.2, DARK, 0.3);
    if (!open) for (let k = 0; k < 12; k++) {
      const e = k & 1 ? 1 : -1, w = Math.sin(clock * (3 + rage * 9) + k * 1.9), q = -4.3 + (k >> 1) * 1.7;
      if (w > 0.4 - rage * 1.2) { this.block(e * 1.17, 1.85 + w * 0.15, q, 0.05, 0.42, 0.3, SKIN); this.block(e * 1.18, 2.1 + w * 0.12, q + 0.42, 0.04, 0.24, 0.14, SKIN, 0.8); }
    }
    this.frame(x, y, z); for (const e of [-3.4, 3.2]) for (const q of [-1.14, 1.14]) { this.pipe(q, 0.5, e, 0.5, 0.34, DARK, true); this.pipe(q, 0.5, e, 0.24, 0.38, STEEL, true); };
    if (ph !== DONE) this.prize(x, y + 1.2, z + 5.7);
    if (rage > 0.15 && this.beep <= 0) { this.beep = 0.9 - rage * 0.65; this.sound.play('impact_metal', 0.4 + rage * 0.6, 0.55, { x, y, z }, 50); }
  }

  // ---------------------------------------------------------------- the sign

  /** How full its bar is, 0 when there is none to show. */
  private level(i: number): number {
    const k = this.plan[i].kind, ph = this.phase[i], t = this.t[i] / 255;
    if (k === K.BUS) return this.bits[i] ? this.bits[i] / 255 : t;
    if (k === K.HERD || k === K.PLANE || (k === K.NEST) || (k === K.SIREN && ph === 1) || (k === K.ALARM && ph === 1)) return 0;
    return t;
  }
  private words(i: number, dt: number): void {
    const kind = i < 0 ? -1 : this.plan[i].kind, key = String(kind);
    if (key !== this.shown) {
      this.shown = key; this.bar = -1; this.sign.hidden = i < 0;
      if (i >= 0) { const [ic, name] = SIGNS[kind]; this.sign.innerHTML = `${icon(ic)}<b>${name}</b>${kind === K.TOLL ? `<span>${icon('scrap')}${TOLL}</span>` : ''}<i><u></u></i>`; }
    }
    if (i >= 0) {
      const v = Math.round(this.level(i) * 50) / 50;
      if (v !== this.bar) { this.bar = v; this.sign.classList.toggle('hot', kind === K.BUS && !this.bits[i]); (this.sign.lastElementChild!.firstElementChild as HTMLElement).style.transform = `scaleX(${v})`; }
    }
    if (this.gainT > 0 && (this.gainT -= dt) <= 0) { this.purse.hidden = true; this.gain = 0; }
  }
  /** Scrap found: added up while it keeps coming. */
  event(e: GameEvent): void {
    if (e.type !== Ev.NOTE || e.bits !== Note.SCRAP || e.value <= 0) return;
    this.gain += Math.round(e.value); this.gainT = 2.2; this.purse.hidden = false; this.purse.innerHTML = `${icon('scrap')}<b>+${this.gain}</b>`;
  }
  dispose(): void { for (const s of [this.box, this.drum, this.smoke, this.glow]) s.dispose(); this.sign.remove(); this.purse.remove(); }
}
