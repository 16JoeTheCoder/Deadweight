// The dead as drawn: the real models, every one an instance. Runners (living, heaped against walls, or down) share one
// draw call, the nearest few on High a second with the finer mesh, each kind of fused one its own, and one for the soft
// shadows under their feet. Poses come from a texture of skin matrices (dead-rig, dead-mesh); bodies fall in dead-fall.
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Collider, box, newTrace } from '@shared/collide';
import { Ev, LimbBit, type GameEvent } from '@shared/contracts';
import { ABOM_DEFS, CLING_SLOTS, HOWL, ROOF_EDGE, MAX_PILES, TAIL, upFront, ZKind, ZOMBIE_SLOTS, ZState, isAbom } from '@shared/horde';
import type { TrackId } from '@shared/gen/tracks';
import { WildMachines } from './wild-machines';
import { Land } from '@shared/land';
import { wrapAngle } from '@shared/math';
import { Catch, Spear } from '@shared/harpoon';
import { TRUCK_POSE, type ClientSession, type PileView, type ZombieView } from '@shared/net';
import { T, axesOf, newAxes, onTruck } from '@shared/truck';
import type { Sound } from './audio';
import { FALLS, Fallen, LIFE, SPARE, type Body, type Plane } from './dead-fall';
import { Batch, Poses, deadMaterial, fetched, loadModel, place, type Model, type Skinned } from './dead-mesh';
import { type AbomKey, STRIDE, bakeAbom, bakeRunner, type Baked, type ClipFile, type Range } from './dead-rig';
import { EyeShine, type EyeTarget } from './eye-shine';
import { Cell, type Effects } from './fx';
import type { Gore } from './gore';
import type { Stage } from './stage';

/** Sixteen casts of skin and cloth, as multipliers on the models' own colours, so no two in ten look alike. */
const TINTS: [number, number, number][] = [
  [1.06, 1.0, 0.92], [0.9, 1.04, 0.9], [1.18, 0.96, 0.84], [0.84, 0.9, 1.02],
  [1.12, 1.08, 0.86], [1.0, 0.86, 0.86], [0.82, 0.96, 0.96], [1.22, 1.06, 0.94],
  [0.88, 0.84, 0.8], [1.04, 0.98, 1.06], [1.14, 0.9, 0.78], [0.94, 1.0, 0.84],
  [0.78, 0.84, 0.82], [1.16, 1.02, 0.9], [1.02, 0.92, 0.84], [0.86, 0.82, 0.92],
];
/** Who is what: model files, the size that fills its hitboxes, and its weak sacs (mesh range; where it is shot, in the game's metres). */
interface AbomDef { kind: number; key: AbomKey; high: string; low: string; scale: number; cap: number; shadow: number }
const ABOMS: readonly AbomDef[] = [
  { kind: ZKind.YOKE, key: 'yoke', high: 'yoke-mid.glb', low: 'yoke-far.glb', scale: 1.06, cap: 16, shadow: 0.75 },
  { kind: ZKind.TRAWLER, key: 'trawler', high: 'trawler-far.glb', low: 'trawler-far.glb', scale: 1.3, cap: 5, shadow: 1.6 },
  { kind: ZKind.LANDSLIDE, key: 'landslide', high: 'landslide-far.glb', low: 'landslide-far.glb', scale: 1.08, cap: 4, shadow: 1.5 },
  { kind: ZKind.HOWLER, key: 'howler', high: 'howler-mid.glb', low: 'howler-far.glb', scale: ABOM_DEFS[ZKind.HOWLER].scale, cap: 5, shadow: 0.7 },
  { kind: ZKind.TAILGATER, key: 'tailgater', high: 'tailgater-mid.glb', low: 'tailgater-far.glb', scale: ABOM_DEFS[ZKind.TAILGATER].scale, cap: 5, shadow: 0.95 },
];
/** Place in that list, by kind. */
const WHICH = new Int8Array(16).fill(-1);
ABOMS.forEach((a, i) => { WHICH[a.kind] = i; });
/** For each weak sac: where it should sit (game metres ahead of and above the feet) and how big, or null to leave it on its limb. */
const SACS: Record<string, ([number, number, number, number] | null)[]> = {
  yoke: [[0, ABOM_DEFS[ZKind.YOKE].weakY, ABOM_DEFS[ZKind.YOKE].weakZ, 0.19]],
  trawler: [[0, ABOM_DEFS[ZKind.TRAWLER].weakY, ABOM_DEFS[ZKind.TRAWLER].weakZ, 0.2], null, null, null, null],
  landslide: [[-0.57, 0.92, 0.16, 0.18], [0.57, 0.92, 0.16, 0.18], [0, ABOM_DEFS[ZKind.LANDSLIDE].weakY, ABOM_DEFS[ZKind.LANDSLIDE].weakZ, 0.23]],
  howler: [[0, ABOM_DEFS[ZKind.HOWLER].weakY, ABOM_DEFS[ZKind.HOWLER].weakZ, 0.25]],
  tailgater: [[0, ABOM_DEFS[ZKind.TAILGATER].weakY, ABOM_DEFS[ZKind.TAILGATER].weakZ, 0.16]],
};
const MID_NEAR = 13.5, LIVE_MID = 6, DEAD_MID = 4, GROUND_BUDGET = 32, PILE_HIGH = 48, PILE_LOW = 16, FELLS = 8;
/** Deaths at once: how many may tumble at a time and start in one frame, how many recorded falls start in one, and the
 *  sprays (a severed head goes with one) and sounds one frame pays for. */
const TUMBLING = 6, TUMBLE_STARTS = 1, FALL_STARTS = 6, SPRAYS = 2, SOUNDS = 1, DEATHS = 96;
const LIMBS = [LimbBit.HEAD, LimbBit.TORSO, LimbBit.ARM_L, LimbBit.ARM_R, LimbBit.LEG_L, LimbBit.LEG_R];

/** What is kept between frames about one slot. */
interface Walker {
  on: boolean; gone: number; dead: number; kind: number; mask: number; state: number; since: number;
  x: number; y: number; z: number; yaw: number; vx: number; vz: number; speed: number; moving: boolean;
  /** The ground where it was last looked at. */
  gx: number; gz: number; ground: Plane;
  range: Range | null; phase: number; rows: Float32Array; prev: number; fade: number; attack: number;
  /** A flinch from a hit, ahead and sideways, and a weak spot's flare. */
  fp: number; fr: number; hot: number;
  m: Float32Array; mid: boolean; away: number; scale: number; tint: number;
  /** Which truck it hangs on, and which of the eight holds; -1 when it does not. */
  truck: number; hold: number;
}
const walker = (i: number): Walker => ({
  on: false, gone: 0, dead: 0, kind: 0, mask: 63, state: 0, since: 0, x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, speed: 0, moving: false,
  gx: 1e9, gz: 1e9, ground: { h: 0, gx: 0, gz: 0 }, range: null, phase: (i * 0.618) % 1, rows: new Float32Array(3), prev: 0, fade: 0, attack: 0,
  fp: 0, fr: 0, hot: 0, m: new Float32Array(16), mid: false, away: 0, scale: 0.96 + ((i * 7) % 9) * 0.01, tint: (i * 7) % 16, truck: -1, hold: -1,
});
const gripAxes = newAxes(), grip = { x: 0, y: 0, z: 0 };
/** A death told and not yet acted on: how it stood, and the blow. */
interface Death {
  on: boolean; x: number; y: number; z: number; toward: number; value: number; headless: boolean; hadHead: boolean;
  m: Float32Array; rows: Float32Array; mask: number; tint: number; scale: number; vx: number; vz: number; yaw: number; mid: boolean; away: number;
  /** It hung on a truck: which way it is thrown clear of it. */
  off: boolean; ox: number; oz: number;
}
const death = (): Death => ({ on: false, x: 0, y: 0, z: 0, toward: 0, value: 0, headless: false, hadHead: true, m: new Float32Array(16), rows: new Float32Array(3), mask: 63, tint: 0, scale: 1, vx: 0, vz: 0, yaw: 0, mid: false, away: 0, off: false, ox: 0, oz: 0 });
interface Fell { on: boolean; kind: number; x: number; y: number; z: number; yaw: number; pitch: number; roll: number; t: number; scale: number; tint: number }
interface Abom { high: Batch; low: Batch; baked: Baked; poses: Poses; def: AbomDef }
/** Sizes of the near fused one that stands in for the big ones until their own models have come. */
const STAND_IN = [1, 1.7, 2.1, 1, 0.8];
/** What a pile was, so that its bodies can be thrown down when it goes. */
interface Heap { live: boolean; x: number; y: number; z: number; nx: number; nz: number; height: number }

const tr = newTrace(), spot = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, climb: false, phase: 0 };
const frac = (v: number) => v - Math.floor(v);

/** Where the two frames around a moment of a clip are, and how far between. */
function rowsAt(r: Range, phase: number, out: Float32Array): void {
  const s = r.loop ? frac(phase) * r.rows : Math.min(1, Math.max(0, phase)) * (r.rows - 1), a = Math.min(r.rows - 1, Math.floor(s));
  out[0] = r.start + a;
  out[1] = r.start + (r.loop ? (a + 1) % r.rows : Math.min(r.rows - 1, a + 1));
  out[2] = s - a;
}

/** Limb of every vertex, whose stump it borders, and where a lost limb's stump sits. Sacs get 6 (glowing) or 8 (faintly). */
function skinned(model: Model, abom: boolean): Skinned {
  const n = model.positions.length / 3, part = new Float32Array(n * 2), stub = new Float32Array(n * 4), J = model.skel.id;
  for (let i = 0; i < n; i++) { part[i * 2] = abom ? 7 : 1; part[i * 2 + 1] = -1; }
  model.ranges.forEach(([start, count], r) => {
    for (let q = start; q < start + count; q++) part[model.indices[q] * 2] = abom ? (r === 0 ? 7 : r === 1 ? 6 : 8) : r;
  });
  if (abom) return { part, stub };
  const roots = ['neck_01', 'pelvis', 'upperarm_l', 'upperarm_r', 'thigh_l', 'thigh_r'].map((name) => { const p = model.skel.bindP[J[name]]; return [-p[0], p[1], p[2], J[name]]; });
  for (let i = 0; i < n; i++) {
    stub.set(roots[part[i * 2]] ?? roots[1], i * 4);
    if (part[i * 2] !== 1) continue;
    for (const limb of [0, 2, 3, 4, 5]) if (Math.hypot(model.positions[i * 3] - roots[limb][0], model.positions[i * 3 + 1] - roots[limb][1], model.positions[i * 3 + 2] - roots[limb][2]) < (limb === 0 ? 0.09 : 0.14)) part[i * 2 + 1] = limb;
  }
  return { part, stub };
}

/** Carry each sac to where the game lets it be shot: solved against the first walking frame, rigid on its own bone. */
function seatSacs(model: Model, baked: Baked, key: string, scale: number): void {
  const bones = model.skel.names.length, walk = baked.clips.walk.start;
  SACS[key].forEach((want, i) => {
    if (!want) return;
    const [start, count] = model.ranges[i + 1], verts = new Set<number>();
    for (let q = start; q < start + count; q++) verts.add(model.indices[q]);
    const c = [0, 0, 0];
    for (const v of verts) for (let k = 0; k < 3; k++) c[k] += model.positions[v * 3 + k] / verts.size;
    let r = 0;
    for (const v of verts) r = Math.max(r, Math.hypot(model.positions[v * 3] - c[0], model.positions[v * 3 + 1] - c[1], model.positions[v * 3 + 2] - c[2]));
    const first = verts.values().next().value!, a = (walk * bones + model.joints[first * 4]) * 12, m = baked.data;
    const off = [0, 1, 2].map((k) => want[k] / scale - (m[a + k * 4] * c[0] + m[a + k * 4 + 1] * c[1] + m[a + k * 4 + 2] * c[2] + m[a + k * 4 + 3]));
    // Back through the bone's turn, then about the sac's own middle.
    const move = [0, 1, 2].map((k) => m[a + k] * off[0] + m[a + 4 + k] * off[1] + m[a + 8 + k] * off[2]), grow = want[3] / scale / r;
    for (const v of verts) for (let k = 0; k < 3; k++) model.positions[v * 3 + k] = c[k] + (model.positions[v * 3 + k] - c[k]) * grow + move[k];
  });
}

export class Crowd {
  /** What the dead stand and fall on. */
  col: Collider | null = null;
  track: TrackId = 'desert';
  private readonly wild: WildMachines;
  private readonly stage: Stage;
  private readonly fx: Effects;
  private readonly gore: Gore;
  private readonly sound: Sound;
  private ready = false;
  private far!: Batch;
  private mid!: Batch;
  private poses!: Poses;
  private clips!: Baked['clips'];
  private fallen!: Fallen;
  private readonly aboms: Abom[] = [];
  private readonly shade: Mesh;
  private readonly shadeAt = new Float32Array(100 * 16);
  private shades = 0;
  private readonly walkers = Array.from({ length: ZOMBIE_SLOTS }, (_, i) => walker(i));
  private readonly fells: Fell[] = Array.from({ length: FELLS }, () => ({ on: false, kind: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, t: 0, scale: 1, tint: 0 }));
  private readonly heaps: Heap[] = Array.from({ length: MAX_PILES }, () => ({ live: false, x: 0, y: 0, z: 0, nx: 0, nz: 1, height: 0 }));
  private readonly near: Walker[] = [];
  private readonly nearDead: Body[] = [];
  private readonly scratch = new Float32Array(3);
  private trucks: ClientSession['trucks'] = [];
  private readonly deaths = Array.from({ length: DEATHS }, death);
  private waiting = 0;
  /** A death has been told since the last frame. */
  private told = false;
  private readonly rest = { yaw: 0, x: 0, z: 0 };
  private readonly plane: Plane = { h: 0, gx: 0, gz: 0 };
  /** Effects spent this frame. */
  private sprays = 0;
  private cries = 0;
  private readonly pileMatrix = new Float32Array(16);
  private time = 0;
  private looks = 0;
  private low = false;
  private readonly eyes: EyeShine;
  private readonly eyeTargets: EyeTarget[] = Array.from({ length: ZOMBIE_SLOTS }, () => ({ x: 0, y: 0, z: 0, yaw: 0, hasHead: true, scale: 1 }));
  private beamX = 0; private beamZ = 0; private beamDX = 0; private beamDZ = 1; private beamCos = 0.7; private beamRange = 75; private beamNight = 0;

  constructor(stage: Stage, fx: Effects, gore: Gore, sound: Sound) {
    this.stage = stage; this.fx = fx; this.gore = gore; this.sound = sound;
    this.wild = new WildMachines(stage);
    this.eyes = new EyeShine(stage);
    this.shade = shadeMesh(stage);
    this.shade.thinInstanceSetBuffer('matrix', this.shadeAt, 16, false);
    this.shade.thinInstanceCount = 0; this.shade.setEnabled(false);
    // The loading screen waits for this, so that the first of them costs nothing when it appears.
    const token = { dead: true };
    stage.scene.addPendingData(token);
    void this.load().finally(() => stage.scene.removePendingData(token));
  }

  private async load(): Promise<void> {
    const stage = this.stage, scene = stage.scene;
    // Only the far meshes come with the first download: they stand in until the finer and bigger ones are here (upgrade).
    const [far, yoke, file, bin] = await Promise.all([loadModel('zombie-far.glb'), loadModel('yoke-far.glb'),
      fetched('zombie-clips.json').then((r) => r.json() as Promise<ClipFile>), fetched('zombie-clips.bin').then((r) => r.arrayBuffer())]);
    const baked = bakeRunner(far.skel, file, new Int16Array(bin)), skin = skinned(far, false);
    this.clips = baked.clips;
    this.poses = new Poses(scene, baked.data, far.skel.names.length, SPARE + FALLS);
    const flesh = deadMaterial(stage, this.poses, 'deadFlesh');
    this.far = new Batch(stage, 'deadFar', far, skin, flesh, ZOMBIE_SLOTS + MAX_PILES * PILE_HIGH + 64);
    this.mid = new Batch(stage, 'deadMid', far, skin, flesh, LIVE_MID + DEAD_MID);
    this.fallen = new Fallen(far, skin.part, this.poses, baked.rows, this.ground);
    this.fallen.wall = this.wall;
    const stand = new Float32Array(3);
    rowsAt(this.clips.idle, 0, stand);
    await this.fallen.record(stand, () => new Promise((r) => setTimeout(r)));
    for (let i = 0; i < ABOMS.length; i++) {
      await new Promise((r) => setTimeout(r));
      const d = ABOMS[i];
      this.aboms.push(this.abom({ ...d, key: 'yoke', high: 'yoke-far.glb', low: 'yoke-far.glb', scale: ABOMS[0].scale * STAND_IN[i] }, yoke, yoke));
    }
    const all = [this.far, this.mid, ...this.aboms.flatMap((a) => [a.high, a.low])];
    await Promise.all(all.map((b) => b.mesh.material!.forceCompilationAsync(b.mesh, { useInstances: true })));
    await this.shade.material!.forceCompilationAsync(this.shade, { useInstances: true });
    this.ready = true;
    this.warm();
    void this.upgrade(flesh);
  }

  private abom(def: AbomDef, high: Model, low: Model): Abom {
    const stage = this.stage, motion = bakeAbom(high.skel, def.key);
    seatSacs(high, motion, def.key, def.scale);
    if (low !== high) seatSacs(low, motion, def.key, def.scale);
    const poses = new Poses(stage.scene, motion.data, high.skel.names.length, 0), material = deadMaterial(stage, poses, `dead-${def.key}`);
    const batch = new Batch(stage, `dead-${def.key}`, high, skinned(high, true), material, def.cap);
    return { def, baked: motion, poses, high: batch, low: low === high ? batch : new Batch(stage, `dead-${def.key}-low`, low, skinned(low, true), material, def.cap) };
  }

  /** The finer and bigger models, one at a time as they come, each made ready out of sight and then swapped in. */
  private async upgrade(flesh: StandardMaterial): Promise<void> {
    const stage = this.stage, compiled = (b: Batch) => b.mesh.material!.forceCompilationAsync(b.mesh, { useInstances: true });
    void loadModel('zombie-mid.glb').then(async (model) => {
      const batch = new Batch(stage, 'deadMid', model, skinned(model, false), flesh, LIVE_MID + DEAD_MID), was = this.mid;
      await compiled(batch);
      this.mid = batch; was.mesh.dispose();
    });
    for (let i = 0; i < ABOMS.length; i++) {
      const def = ABOMS[i], high = await loadModel(def.high), low = def.low === def.high ? high : await loadModel(def.low);
      await new Promise((r) => setTimeout(r));
      const next = this.abom(def, high, low), was = this.aboms[i];
      await Promise.all([compiled(next.high), compiled(next.low)]);
      this.aboms[i] = next;
      for (const w of this.walkers) if (w.kind === def.kind) { w.range = null; w.fade = 0; }
      was.high.dispose(); was.poses.tex.dispose();
    }
  }

  /**
   * A volley of hits and deaths far under the world, run to rest and then wiped: all that a real one does has been done
   * once, so nothing is built or compiled for the first time in a fight.
   */
  private warm(): void {
    const gore = this.gore, was = gore.col, col = this.col, on = gore.on, at = this.stage.camera.position, deep = -1000;
    gore.col = this.col = new Collider([box('concrete', at.x, deep - 0.5, at.z, 200, 1, 200)]);
    gore.on = true;
    for (let i = 0; i < 16; i++) {
      const e = { who: 0, other: i, value: 3 + i, yaw: i, pitch: 0, x: at.x, y: deep, z: at.z + 2, tick: 0 };
      this.event({ ...e, type: Ev.ZHIT, bits: i & 7 });
      this.event({ ...e, type: Ev.ZDIE, bits: i & 1 });
    }
    for (let f = 0; f < 160; f++) {
      this.sprays = this.cries = 0;
      this.fallen.update(1 / 60);
      this.reap();
      this.drawFallen();
      this.poses.upload();
      this.far.flush();
      this.mid.flush();
    }
    this.clear();
    gore.clear();
    gore.col = was; this.col = col; gore.on = on;
  }

  /** The ground under (x, z), looking down from `from`: its height and slope. */
  private readonly ground = (x: number, z: number, from: number, out: Plane): void => {
    out.gx = out.gz = 0;
    if (!this.col) { out.h = 0; return; }
    // Never from under the hillside itself: a look begun inside it finds nothing above the spot it began.
    if (this.col instanceof Land) { const land = this.col.height(x, z); if (from < land + 0.4) from = land + 0.4; }
    this.col.sweep(x, from, z, 0, -8, 0, 0, 0, tr);
    if (tr.brush < 0) { out.h = -1e9; return; }
    out.h = from - 8 * tr.t;
    if (tr.ny > 0.3) { out.gx = -tr.nx / tr.ny; out.gz = -tr.nz / tr.ny; }
  };
  private readonly wall = (x: number, y: number, z: number, dx: number, dz: number): boolean => {
    if (!this.col) return false;
    this.col.sweep(x, y + 0.15, z, dx, 0, dz, 0.1, 0, tr);
    return tr.brush >= 0 && Math.abs(tr.ny) < 0.5;
  };

  /** Provide the active forward headlight / searchlight beam so sleeping & far dead catch eye-shine at night. */
  setBeam(x: number, z: number, dx: number, dz: number, cosCone: number, range: number, night: number): void {
    this.beamX = x; this.beamZ = z; this.beamDX = dx; this.beamDZ = dz; this.beamCos = cosCone; this.beamRange = range; this.beamNight = night;
  }

  update(session: ClientSession, dt: number, low: boolean): void {
    if (!this.ready) return;
    this.time += dt;
    this.low = low;
    this.looks = 0;
    this.shades = 0;
    this.near.length = 0; this.nearDead.length = 0;
    this.sprays = this.cries = 0;
    const cam = this.stage.camera.position, look = this.stage.camera.getWorldMatrix().m, smooth = 1 - Math.exp(-14 * dt);

    for (let i = 0; i < ZOMBIE_SLOTS; i++) {
      const z = session.zombies[i], w = this.walkers[i];
      if (w.dead > 0) {
        // It was told dead before the slot emptied: what lies there now is drawn as a body.
        w.dead -= dt;
        if (!z.present) w.dead = 0;
        continue;
      }
      if (!z.present) {
        // Gone, but the word of how may still be on its way: hold the pose a moment.
        if (w.on && (w.gone += dt) > 0.22) w.on = false;
      } else this.walk(z, w, dt, smooth, session);
      if (!w.on) { w.mid = false; continue; }
      const dx = w.x - cam.x, dz = w.z - cam.z, d = Math.hypot(dx, w.y + 1 - cam.y, dz);
      w.away = d - (w.mid ? 1.5 : 0);
      w.mid = false;
      if (!low && !isAbom(w.kind) && w.kind !== ZKind.PICKER && w.kind !== ZKind.HOUND && w.away < MID_NEAR && dx * look[8] + dz * look[10] > -2) nearest(this.near, w, LIVE_MID);
    }
    for (const w of this.near) w.mid = true;
    this.fallen.update(dt);
    this.reap();
    // Bodies down close by keep the finer mesh too.
    for (const b of this.fallen.bodies) {
      if (!b.on || b.limb >= 0) continue;
      const dx = b.pos[0] - cam.x, dz = b.pos[2] - cam.z;
      b.away = Math.hypot(dx, b.pos[1] - cam.y, dz) - (b.mid ? 1.5 : 0);
      b.mid = false;
      if (!low && b.away < MID_NEAR && dx * look[8] + dz * look[10] > -2) nearest(this.nearDead, b, DEAD_MID);
    }
    for (const b of this.nearDead) b.mid = true;

    let eyeN = 0;
    for (let i = 0; i < ZOMBIE_SLOTS; i++) {
      const w = this.walkers[i];
      if (!w.on || w.dead > 0) continue;
      if (this.beamNight >= 0.18 && !w.mid && w.kind !== ZKind.PICKER && eyeN < ZOMBIE_SLOTS) {
        const et = this.eyeTargets[eyeN++];
        et.x = w.x; et.y = w.y; et.z = w.z; et.yaw = w.yaw; et.hasHead = (w.mask & LimbBit.HEAD) !== 0; et.scale = w.scale;
      }
      const r = w.rows, mask = w.mask | (this.gore.on ? 0 : 128);
      if (w.kind === ZKind.PICKER || w.kind === ZKind.HOUND) {
        this.blob(w.x, w.z, w.kind === ZKind.PICKER ? w.ground.h : w.y, w.ground, 0.35);
      } else if (!isAbom(w.kind)) {
        const batch = w.mid ? this.mid : this.far, n = batch.n;
        if (n >= batch.cap) continue;
        batch.matrix.set(w.m, n * 16); batch.n++;
        batch.set(n, r[0], r[1], r[2], mask, TINTS[w.tint], 0, w.prev, w.fade);
        this.blob(w.x, w.z, w.y, w.ground, w.state === ZState.LEAP || w.state === ZState.CLIMB || w.state === ZState.CLING ? 0 : 0.45);
      } else {
        const a = this.aboms[WHICH[w.kind]], batch = low ? a.low : a.high, n = batch.n;
        if (n >= batch.cap) continue;
        batch.matrix.set(w.m, n * 16); batch.n++;
        batch.set(n, r[0], r[1], r[2], 63, TINTS[(w.tint * 3) % 16], 0.55 + 0.25 * Math.sin(this.time * 6 + i) + w.hot, w.prev, w.fade);
        this.blob(w.x, w.z, w.y, w.ground, a.def.shadow);
      }
    }
    this.wild.update(session.zombies, this.track, dt);
    this.drawFallen();
    this.drawFells(dt);
    this.drawPiles(session);

    this.poses.upload();
    this.far.flush();
    this.mid.flush();
    for (const a of this.aboms) { (low ? a.low : a.high).flush(); if (a.low !== a.high) (low ? a.high : a.low).hide(); }
    this.shade.setEnabled(this.shades > 0);
    this.shade.thinInstanceCount = this.shades;
    if (this.shades) this.shade.thinInstanceBufferUpdated('matrix');
    this.eyes.update(this.eyeTargets, eyeN, this.beamX, this.beamZ, this.beamDX, this.beamDZ, this.beamCos, this.beamRange, this.beamNight);
  }

  /** Find the hold it has: the nearest of eight on the truck as the server last sent it, and not one already taken. */
  private gripped(z: ZombieView, w: Walker, session: ClientSession): void {
    this.trucks = session.trucks;
    let best = 1.6;
    for (const v of session.trucks) {
      const q = v.snaps[v.head];
      if (!v.present || !q) continue;
      axesOf(q, gripAxes);
      for (let i = 0; i < CLING_SLOTS.length; i++) {
        if ((i === TAIL) !== (z.kind === ZKind.TAILGATER)) continue;
        const h = CLING_SLOTS[i]; onTruck(q, gripAxes, h[0], h[1], h[2], grip);
        const d = Math.hypot(grip.x - z.tx, grip.z - z.tz);
        if (d < best && !this.walkers.some((o) => o !== w && o.on && o.truck === v.id && o.hold === i)) { best = d; w.truck = v.id; w.hold = i; }
      }
    }
  }

  /** A living one for this frame: where it is, which frames it shows, how it leans. */
  private walk(z: ZombieView, w: Walker, dt: number, smooth: number, session: ClientSession): void {
    const fresh = !w.on || w.kind !== z.kind || Math.abs(z.tx - w.x) + Math.abs(z.tz - w.z) > 5;
    if (fresh) { z.x = z.tx; z.z = z.tz; z.yaw = z.tyaw; }
    // One hanging on a truck is part of it: it goes where its hold goes on the truck as drawn, not where the server last saw it.
    if (z.state !== ZState.CLING) w.truck = -1; else if (w.truck < 0 || !session.trucks[w.truck]?.present) this.gripped(z, w, session);
    const held = w.truck >= 0 ? session.trucks[w.truck] : null;
    // Dragged along by a truck it keeps the truck's pace between two words of the server, instead of falling behind.
    if (z.state === ZState.ROPED && !fresh) for (const r of session.reels) if (r.phase === Spear.HELD && r.what === Catch.ZED && r.who === z.slot) {
      const q = session.trucks[r.truck];
      if (q.present && r.pull > 0) { const mx = q.now[TRUCK_POSE.VX] * dt, mz = q.now[TRUCK_POSE.VX + 2] * dt; z.x += mx; z.z += mz; z.tx += mx; z.tz += mz; }
    }
    let ty = z.ty;
    if (held) {
      const h = CLING_SLOTS[w.hold], in4 = 1 - Math.exp(-14 * (w.since + dt));
      onTruck(held.now, held.axes, h[0] * 0.96, h[1], h[2], grip); ty = grip.y;
      z.x += (grip.x - z.x) * in4; z.z += (grip.z - z.z) * in4;
      z.yaw = wrapAngle(z.yaw + wrapAngle(Math.atan2(held.axes[6], held.axes[8]) + h[3] * (Math.PI / 2) - z.yaw) * smooth);
    } else {
      z.x += (z.tx - z.x) * smooth; z.z += (z.tz - z.z) * smooth;
      z.yaw = wrapAngle(z.yaw + wrapAngle(z.tyaw - z.yaw) * smooth);
    }
    // Feet on the ground: a zombie sent without its height is put there here.
    const p = w.ground;
    if (fresh) { w.gx = 1e9; p.h = -1e9; }
    if (!z.high && Math.abs(z.x - w.gx) + Math.abs(z.z - w.gz) > 0.3 && (fresh || this.looks < GROUND_BUDGET)) {
      this.looks++;
      let base = p.h > -1e8 ? p.h : this.col instanceof Land ? this.col.height(z.x, z.z) : z.ty;
      // Further off than the ground that is loaded: no height there yet, and an infinite one would never come right again.
      const bare = !Number.isFinite(base);
      if (bare) base = fresh || !Number.isFinite(z.y) ? z.ty : z.y;
      this.ground(z.x, z.z, base + 1.2, p);
      if (p.h < -1e8) { p.h = base; p.gx = p.gz = 0; }
      if (bare) p.h = -1e9; else { w.gx = z.x; w.gz = z.z; }
    }
    const floor = z.high ? ty : p.h < -1e8 ? (fresh || !Number.isFinite(z.y) ? z.ty : z.y) : p.h + p.gx * (z.x - w.gx) + p.gz * (z.z - w.gz);
    z.y = fresh ? floor : z.y + (floor - z.y) * (held ? 1 - Math.exp(-14 * (w.since + dt)) : smooth);
    if (z.high) { p.h = floor; w.gx = z.x; w.gz = z.z; p.gx = p.gz = 0; }

    const mx = fresh ? 0 : z.x - w.x, mz = fresh ? 0 : z.z - w.z, went = Math.hypot(mx, mz);
    if (fresh) {
      w.kind = z.kind; w.mask = z.mask; w.range = null; w.speed = 0; w.vx = w.vz = 0; w.fade = 0; w.since = 0; w.state = z.state; w.fp = w.fr = w.hot = 0; w.attack = 0;
    } else if (dt > 0) {
      const k = 1 - Math.exp(-10 * dt);
      w.vx += (mx / dt - w.vx) * k; w.vz += (mz / dt - w.vz) * k;
      w.speed = Math.hypot(w.vx, w.vz);
    }
    w.on = true; w.gone = 0; w.x = z.x; w.y = z.y; w.z = z.z; w.yaw = z.yaw;
    w.since = z.state === w.state ? w.since + dt : 0;
    w.state = z.state;
    w.fp *= Math.exp(-9 * dt); w.fr *= Math.exp(-9 * dt); w.hot *= Math.exp(-6 * dt);
    if (z.mask !== w.mask) {
      const lost = w.mask & ~z.mask;
      if (lost && !isAbom(w.kind) && w.kind !== ZKind.PICKER && w.kind !== ZKind.HOUND) for (let l = 0; l < 6; l++) if (lost & LIMBS[l] && l !== 1) this.severed(w, l, Math.sin(w.yaw + Math.PI + (l & 1 ? 1 : -1)) * 3, 2.5, Math.cos(w.yaw + Math.PI + (l & 1 ? 1 : -1)) * 3);
      w.mask = z.mask;
    }
    if (!isAbom(w.kind)) this.runner(w, dt, went);
    else this.fused(w, dt, went, session);
  }

  private show(w: Walker, range: Range, phase: number, dt: number): void {
    if (w.range !== range) {
      if (w.range) { w.prev = w.rows[0]; w.fade = 1; }
      w.range = range;
    } else if (w.fade > 0) w.fade = Math.max(0, w.fade - dt / 0.18);
    rowsAt(range, phase, w.rows);
  }

  private runner(w: Walker, dt: number, went: number): void {
    const c = this.clips, s = w.state, t = w.since, size = w.scale * (w.kind === ZKind.LEAPER ? 0.97 : 1);
    let pitch = w.fp, roll = w.fr, up = 0, range: Range, phase: number;
    const legless = !(w.mask & LimbBit.LEG_L) && !(w.mask & LimbBit.LEG_R);
    w.moving = w.speed > (w.moving ? 0.5 : 0.9);
    if (s === ZState.LEAP) { range = c.leap; phase = Math.min(0.8, 0.34 + t * 0.6); }
    else if (s === ZState.PIN) { range = c.leap; phase = 0.6 + 0.07 * Math.sin(t * 11 + w.tint); up = -0.3; pitch += 0.08 * Math.sin(t * 7); }
    else if (s === ZState.CLING && w.truck >= 0 && upFront(w.hold)) {
      // It crawls up the bonnet at the glass; on the roof it lies flat and holds on.
      range = c.crawl;
      if (w.hold === ROOF_EDGE) phase = (w.phase += dt * 0.35);
      else { phase = (w.phase += dt * 0.9); up = 0.05; pitch -= 0.2 + 0.08 * Math.max(0, Math.sin(t * 5 + w.tint)); }
    }
    else if (s === ZState.CLING) { range = c.pin_bite; phase = (w.phase += dt / c.pin_bite.duration); up = 0.15; pitch -= 0.55; }
    else if (s === ZState.CLIMB) { range = c.crawl; phase = (w.phase += dt * 1.8); up = 0.9; pitch -= 1.3; }
    else if (s === ZState.ROPED) { range = c.crawl; phase = (w.phase += dt * 1.3); roll += 0.22 * Math.sin(this.time * 8 + w.tint); }
    else if (s === ZState.CRAWL || legless) { range = c.crawl; phase = (w.phase += w.moving ? went / (1.26 * size) : dt * 0.12); }
    else if (s === ZState.FUSE) { range = c.lope; phase = (w.phase += dt * 3.4); roll += 0.28 * Math.sin(this.time * 23 + w.tint); pitch += 0.18 * Math.sin(this.time * 17); }
    else if (s === ZState.STAGGER) { range = c.idle; phase = (w.phase += dt * 0.8); pitch -= 0.45 * Math.max(0, 1 - t / 0.7); }
    else if (w.moving) {
      // The stride follows the ground really covered, so feet do not slide.
      const armless = !(w.mask & (LimbBit.ARM_L | LimbBit.ARM_R));
      range = armless ? c.biter : c.lope;
      phase = (w.phase += went / ((armless ? 2.8 : 3.25) * size));
    } else { range = c.idle; phase = (w.phase += dt / c.idle.duration); }
    this.show(w, range, phase, dt);
    place(w.m, 0, w.x, w.y + up, w.z, w.yaw, pitch, roll, size);
  }

  private fused(w: Walker, dt: number, went: number, session: ClientSession): void {
    const a = this.aboms[WHICH[w.kind]], c = a.baked.clips, def = ABOM_DEFS[w.kind], s = w.state, t = w.since;
    let range = c.walk, phase = (w.phase += w.speed > 0.4 ? went / (STRIDE[a.def.key] * a.def.scale) : dt * 0.03), pitch = w.fp * 0.3;
    // Somebody within reach is slammed at.
    if (w.attack <= 0 && s === ZState.RUN) {
      const reach = 2.1 * def.scale + 0.5, reach2 = reach * reach, me = session.self;
      let close = me.alive === 1 && (me.x - w.x) ** 2 + (me.z - w.z) ** 2 < reach2;
      if (!close) for (const r of session.remotes.values()) {
        if (r.view.present && r.view.team === 0 && (r.view.x - w.x) ** 2 + (r.view.z - w.z) ** 2 < reach2) { close = true; break; }
      }
      if (close) w.attack = 1e-3;
    }
    if (s === ZState.ROPED) {
      // Down on its front behind the truck, kicking.
      range = c.walk; phase = (w.phase += dt * 0.7); w.attack = 0;
      const down = Math.min(1, t / 0.35);
      this.show(w, range, phase, dt);
      place(w.m, 0, w.x, w.y + 0.36 * def.scale * down, w.z, w.yaw, 1.42 * down + 0.05 * Math.sin(this.time * 9), 0.14 * Math.sin(this.time * 5 + w.tint), a.def.scale);
      return;
    }
    // The Howler stands and looks at you; its throat lights up as it fills.
    if (s === ZState.RUN && c.stand && w.speed < 0.6) { range = c.stand; phase = (this.time / c.stand.duration + w.tint * 0.13) % 1; w.attack = 0; }
    if (s === ZState.SWELL && c.swell) { range = c.swell; phase = t / HOWL.swell; w.hot = Math.max(w.hot, 1.5 * Math.min(1, t / HOWL.swell)); w.attack = 0; }
    else if (s === ZState.SCREAM) { range = c.attack; phase = t / HOWL.scream; w.attack = 0; }
    else if (s === ZState.CLING && c.hang) { range = c.hang; phase = (w.phase = this.time / c.hang.duration % 1); w.attack = 0; }
    else if (s === ZState.KNEEL && c.kneel) { range = c.kneel; phase = t / c.kneel.duration; w.attack = 0; }
    else if (s === ZState.CHARGE && t < 0.9) { range = c.attack; phase = (t / 0.9) * 0.45; }
    else if (s === ZState.CHARGE) pitch += 0.14;
    else if (s === ZState.STAGGER) { pitch -= 0.16 * Math.max(0, 1 - t); w.attack = 0; }
    else if (w.attack > 0) {
      range = c.attack; phase = w.attack / c.attack.duration;
      w.attack += dt;
      // A breath before the next one.
      if (w.attack > c.attack.duration) w.attack = -0.35;
    } else if (w.attack < 0) w.attack = Math.min(0, w.attack + dt);
    this.show(w, range, phase, dt);
    place(w.m, 0, w.x, w.y, w.z, w.yaw, pitch, w.fr * 0.3, a.def.scale);
  }

  private severed(w: Walker, limb: number, vx: number, vy: number, vz: number): void {
    this.fallen.sever(w.m, w.rows, limb, this.gore.on ? 0 : 128, w.tint, w.scale, vx + w.vx * 0.5, vy, vz + w.vz * 0.5);
    if (this.gore.on) this.gore.hit(true, w.x, w.y + (limb === 0 ? 1.6 : limb > 3 ? 0.7 : 1.3), w.z, vx / 4, 0.3, vz / 4, true);
  }

  private blob(x: number, z: number, y: number, p: Plane, r: number): void {
    if (r <= 0 || this.shades >= 100) return;
    place(this.shadeAt, this.shades++ * 16, x, y + 0.025, z, 0, -Math.atan(p.gz), Math.atan(p.gx), r);
    // Flat: only its radius is scaled, not its height.
    this.shadeAt[(this.shades - 1) * 16 + 5] = 1;
  }

  private drawFallen(): void {
    let pools = 0;
    const red = this.gore.on ? 0 : 128;
    for (const b of this.fallen.bodies) {
      if (!b.on) continue;
      if (b.asleep && !b.bled && b.limb < 0 && pools < 2) { pools++; b.bled = true; this.gore.bleedOut(true, b.pos[0], b.pos[1] + 0.1, b.pos[2], 0.75); }
      const batch = b.mid ? this.mid : this.far;
      if (b.canned >= 0) {
        // Falling by the recording, leaning over to the ground it will land on.
        const f = Math.min(1, b.age / 0.6), ease = f * f * (3 - 2 * f), r = this.scratch;
        this.fallen.frame(b, r);
        const n = batch.add(b.ox, b.sy + (b.ey - b.sy) * ease - b.sink * 0.28, b.oz, b.yaw, b.pitch * ease, b.roll * ease, b.scale);
        if (n >= 0) batch.set(n, r[0], r[1], r[2], b.mask | red, TINTS[b.tint], 0, b.from, Math.max(0, 1 - b.age / 0.14));
      } else {
        const n = batch.add(b.ox, b.y, b.oz, 0, 0, 0, b.scale);
        if (n >= 0) batch.set(n, b.row, b.row, 0, b.mask | red, TINTS[b.tint], 0);
      }
    }
    // Those still waiting to fall stand as they were.
    if (this.waiting) for (const d of this.deaths) {
      if (!d.on) continue;
      const batch = d.mid ? this.mid : this.far, n = batch.n;
      if (n >= batch.cap) continue;
      batch.matrix.set(d.m, n * 16); batch.n++;
      batch.set(n, d.rows[0], d.rows[1], d.rows[2], d.mask | red, TINTS[d.tint], 0);
    }
  }

  /** Act on the deaths told: the nearest few tumble, a couple starting each frame; the rest fall by the recordings. */
  private reap(): void {
    if (!this.waiting) return;
    // The frame a volley arrives in is dear already: it only sets the far ones falling.
    const volley = this.told && this.waiting > 3;
    this.told = false;
    if (volley) { this.sprays = SPRAYS; this.cries = SOUNDS; }
    const cam = this.stage.camera.position;
    let room = TUMBLING, starts = 0, falls = 0;
    for (const b of this.fallen.bodies) if (b.on && b.limb < 0 && b.canned < 0 && !b.asleep && !b.settling) room--;
    for (const d of this.deaths) if (d.on) d.away = Math.hypot(d.x - cam.x, d.z - cam.z);
    // Nearest first; those a tumble is owed wait their turn, the others need not.
    let ahead = -1;
    for (;;) {
      let d: Death | null = null;
      for (const o of this.deaths) if (o.on && o.away > ahead && (!d || o.away < d.away)) d = o;
      if (!d) break;
      ahead = d.away;
      if (room > 0 && d.away < 35) {
        room--;
        if (starts < (volley ? 0 : TUMBLE_STARTS)) { starts++; this.die(d, true); }
      } else if (falls < FALL_STARTS) { falls++; this.die(d, false); }
    }
  }

  private die(d: Death, tumble: boolean): void {
    d.on = false; this.waiting--;
    const speed = Math.max(2.2, Math.min(18, d.value)), dx = Math.sin(d.toward), dz = Math.cos(d.toward), cap = this.low ? 15 : 40;
    let mask = d.mask;
    if (d.headless) mask &= ~LimbBit.HEAD;
    const spray = this.sprays < SPRAYS;
    if (spray) { this.sprays++; if (!d.off) this.gore.death(true, d.x, d.y, d.z); }
    if (d.headless && d.hadHead && spray) {
      this.fallen.sever(d.m, d.rows, 0, this.gore.on ? 0 : 128, d.tint, d.scale, dx * Math.min(speed, 8) * 1.1 + d.vx * 0.5, 2.5 + Math.random() * 2, dz * Math.min(speed, 8) * 1.1 + d.vz * 0.5);
      if (this.gore.on) this.gore.hit(true, d.x, d.y + 1.6, d.z, dx / 2, 0.3, dz / 2, true);
    } else if (spray && this.gore.on) this.gore.hit(true, d.x, d.y + 1.1, d.z, dx, 0.1, dz, true);
    if (this.cries < SOUNDS) { this.cries++; this.sound.play('impact_body', 0.9, 0.7, d, 32); if (this.waiting < 3) this.sound.play('land', 0.3, 0.8, d, 24); }
    let body: Body;
    if (d.off) {
      body = this.fallen.drop(cap, d.m, d.rows, mask, d.tint, d.scale, 0, 4, 0, d.vx * 0.7 + d.ox, d.vz * 0.7 + d.oz);
      body.real = true;
    } else if (tumble) {
      body = this.fallen.drop(cap, d.m, d.rows, mask, d.tint, d.scale, dx * speed, 0.7 + speed * 0.24, dz * speed, d.vx * 0.55, d.vz * 0.55);
      body.real = true;
    } else {
      const r = this.rest, p = this.plane;
      let v = this.fallen.choose(d.toward, d.yaw, speed, r);
      // Not through a wall: what would fly past one only drops where it stands.
      if (speed >= 4.5 && this.wall(d.x, d.y + 0.6, d.z, r.x, r.z)) v = this.fallen.choose(d.toward, d.yaw, 0, r);
      this.ground(d.x + r.x, d.z + r.z, d.y + 1.2, p);
      if (p.h < -1e8) { p.h = d.y; p.gx = p.gz = 0; }
      const c = Math.cos(r.yaw), s = Math.sin(r.yaw);
      body = this.fallen.play(cap, v, d.x, d.y, d.z, r.yaw, -Math.atan(p.gx * s + p.gz * c), Math.atan(p.gx * c - p.gz * s), p.h - p.gx * r.x - p.gz * r.z, d.rows[0], mask, d.tint, d.scale);
    }
    body.mid = d.mid;
  }

  /** The fused ones that are down: they drop in a heap and in time sink away. */
  private drawFells(dt: number): void {
    for (const f of this.fells) {
      if (!f.on) continue;
      f.t += dt;
      const sink = Math.max(0, f.t - LIFE);
      if (sink > 4) { f.on = false; continue; }
      const a = this.aboms[WHICH[f.kind]], batch = this.low ? a.low : a.high;
      rowsAt(a.baked.clips.die, f.t / a.baked.clips.die.duration, this.scratch);
      const n = batch.add(f.x, f.y - sink * 0.4, f.z, f.yaw, f.pitch, f.roll, f.scale);
      batch.set(n, this.scratch[0], this.scratch[1], this.scratch[2], 63, TINTS[f.tint], Math.max(0, 0.6 - f.t * 0.5), 0, 0, 1);
    }
  }

  /**
   * The place of one body in a heap: rows laid up the slope like tiles, each over the feet of the row below, with more bodies
   * packed beneath so that nothing shows through. A few scramble on top and three go over the edge.
   */
  private heaped(p: Heap, id: number, b: number, n: number): void {
    const u = frac(b * 0.618034 + id * 0.37), v = frac(b * 0.754878 + 0.13), s = frac(b * 0.56984 + 0.71), H = p.height, deep = Math.min(2.5, 1.1 + H * 0.45);
    const top = b >= n - 3, slope = Math.atan2(H, deep), long = Math.hypot(H, deep), per = this.low ? 5 : 8, rows = Math.max(1, (n - 3) / per);
    const row = Math.floor(b / per), k = b % per, under = k >= 5, up = Math.min(0.97, (row + 0.35 + (under ? 0.4 : 0) + u * 0.3) / rows);
    const wide = (3.4 - 1.7 * up) * (under ? 0.7 : 1), in3 = under ? 0.42 : 0.1 + v * 0.08;
    const across = top ? (b - n + 2) * 0.55 + (v - 0.5) * 0.2 : ((under ? (k - 5) / 2 : k / 4) - 0.5) * wide + (v - 0.5) * 0.25;
    // Along the slope, then in from its face; the outer ones hang back so that the heap is round.
    const round = Math.abs(across) * 0.22, out = top ? 0.34 + u * 0.2 : Math.max(0.3, deep * (1 - up) - Math.sin(slope) * (in3 + round) + 0.25);
    spot.climb = !top && !under && s > 0.84 && row > 0;
    spot.x = p.x + p.nx * out - p.nz * across; spot.z = p.z + p.nz * out + p.nx * across;
    const cross = !top && !spot.climb && s < 0.22, turn = cross ? (v < 0.5 ? 1.3 : -1.3) : (frac(v * 7) - 0.5) * 0.9;
    spot.yaw = Math.atan2(-p.nx, -p.nz) + (top ? (u - 0.5) * 0.4 : turn);
    const y = Math.max(-0.05, up * long * Math.sin(slope) - Math.cos(slope) * (in3 + round));
    if (top) { spot.pitch = -1.2; spot.y = p.y + Math.max(0.2, H - 0.85); }
    else if (spot.climb) { spot.pitch = 0.3 + u * 0.3; spot.y = p.y + Math.max(0, y - 0.35); }
    else { spot.pitch = -slope * Math.cos(turn) * (row ? 0.9 + u * 0.2 : 0.35); spot.y = p.y + y; }
    spot.roll = top ? (v - 0.5) * 0.3 : cross ? Math.sin(turn) * slope * 0.8 : (s - 0.5) * 0.5;
    spot.phase = u * 3 + this.time * (0.12 + 0.28 * v);
  }

  private drawPiles(session: ClientSession): void {
    for (let i = 0; i < session.piles.length; i++) {
      const p: PileView = session.piles[i], h = this.heaps[i];
      if (!p.live || p.height <= 0) {
        if (h.live) this.topple(h, i);
        h.live = false;
        continue;
      }
      h.live = true; h.x = p.x; h.y = p.y; h.z = p.z; h.nx = p.nx; h.nz = p.nz;
      // It grows, it does not jump.
      h.height = h.height > 0 && Math.abs(h.height - p.height) < 1 ? h.height + (p.height - h.height) * 0.1 : p.height;
      const n = this.count(h);
      for (let b = 0; b < n; b++) {
        this.heaped(h, i, b, n);
        rowsAt(spot.climb ? this.clips.lope : this.clips.crawl, spot.phase, this.scratch);
        const at = this.far.add(spot.x, spot.y, spot.z, spot.yaw, spot.pitch, spot.roll + 0.05 * Math.sin(this.time * 2.3 + b), 0.95);
        this.far.set(at, this.scratch[0], this.scratch[1], this.scratch[2], 63, TINTS[(b * 5 + i) & 15], 0);
      }
    }
  }
  private count(h: Heap): number { return Math.min(this.low ? PILE_LOW : PILE_HIGH, Math.round((this.low ? 5 : 8) * Math.max(1, Math.hypot(h.height, Math.min(2.5, 1.1 + h.height * 0.45)) / (this.low ? 1.35 : 0.95))) + 3); }

  /** A heap gives way: its bodies are thrown out from the wall. */
  private topple(h: Heap, id: number): void {
    const n = this.count(h), m = this.pileMatrix;
    for (let k = 0; k < Math.min(n, 14); k++) {
      const b = n - 1 - Math.floor((k * n) / 14);
      this.heaped(h, id, b, n);
      rowsAt(spot.climb ? this.clips.lope : this.clips.crawl, spot.phase, this.scratch);
      place(m, 0, spot.x, spot.y, spot.z, spot.yaw, spot.pitch, spot.roll, 0.95);
      // The top few tumble; the rest are deaths like any other.
      const d = this.deaths.find((o) => !o.on);
      if (!d) break;
      d.on = true; this.waiting++;
      d.x = spot.x; d.y = spot.y; d.z = spot.z; d.yaw = spot.yaw; d.toward = Math.atan2(h.nx, h.nz) + (Math.random() - 0.5); d.value = 2 + Math.random() * 4;
      d.headless = false; d.hadHead = true; d.m.set(m); d.rows.set(this.scratch); d.mask = 63; d.tint = (b * 5 + id) & 15; d.scale = 0.95; d.vx = d.vz = 0; d.mid = false;
    }
    this.sound.play('impact_body', 1, 0.55, h, 45);
  }

  /** Hits and deaths as the server tells them. */
  event(e: GameEvent): void {
    if (!this.ready || (e.type !== Ev.ZHIT && e.type !== Ev.ZDIE)) return;
    const dx = Math.sin(e.yaw), dz = Math.cos(e.yaw), limb = e.bits & 7;
    if (e.type === Ev.ZHIT) {
      const weak = (e.bits & 8) !== 0, w = this.walkers[e.other];
      // A blast marks many at once: only the first few of a frame are heard and seen to bleed.
      if (this.sprays < SPRAYS * 2) {
        this.sprays++;
        if (this.gore.on) this.gore.hit(true, e.x, e.y, e.z, dx, 0.05, dz, weak || limb === 0);
        else this.fx.bodyHit(e.x, e.y, e.z, dx, 0, dz, false);
        if (weak && this.gore.on) for (let k = 0; k < 8; k++) this.fx.spawn(Cell.DROP, false, e.x, e.y, e.z, -dx * 3 + (Math.random() - 0.5) * 4, 1 + Math.random() * 3, -dz * 3 + (Math.random() - 0.5) * 4, 0.03, 0, 0.6, 0.55, 0.03, 0.02, 1, -13, 0.4, 0.03);
        this.sound.play('impact_body', weak ? 0.85 : 0.6, weak ? 0.65 : 0.85, e, 28);
      }
      if (!w?.on) return;
      // It leans away from the blow.
      const power = !isAbom(w.kind) ? 0.32 : 0.12, c = Math.cos(w.yaw), s = Math.sin(w.yaw);
      w.fp = Math.max(-0.5, Math.min(0.5, w.fp + (dx * s + dz * c) * power));
      w.fr = Math.max(-0.4, Math.min(0.4, w.fr - (dx * c - dz * s) * power));
      if (weak) w.hot = 1.1;
      return;
    }
    const w = this.walkers[e.other], kind = (e.bits >> 4) & 15;
    if (!w) return;
    const known = w.on && w.kind === kind && Math.hypot(w.x - e.x, w.z - e.z) < 3;
    if (!known) {
      // Never drawn: it stood facing whoever shot it.
      w.on = false; w.mask = 63; w.vx = w.vz = 0;
      w.x = e.x; w.y = e.y; w.z = e.z; w.yaw = wrapAngle(e.yaw + Math.PI);
      if (!isAbom(kind) && kind !== ZKind.PICKER && kind !== ZKind.HOUND) { rowsAt(this.clips.lope, w.phase, w.rows); place(w.m, 0, e.x, e.y, e.z, w.yaw, 0, 0, w.scale); }
    }
    w.on = false; w.dead = 0.6;
    if (kind === ZKind.GASBAG) this.wild.gasBurst(w.x, w.y, w.z, this.fx);
    if (kind === ZKind.PICKER || kind === ZKind.HOUND) {
      this.fx.bodyHit(w.x, w.y + 0.5, w.z, dx, 0.2, dz, true);
      this.sound.play('impact_body', 0.85, 0.9, e, 28);
      return;
    }
    if (isAbom(kind)) {
      this.gore.death(true, w.x, w.y, w.z);
      this.sound.play('impact_body', 0.9, 0.7, e, 32);
      this.sound.play('land', 0.3, 0.8, e, 24);
      this.fell(w, kind);
      return;
    }
    // Only noted here: a blast kills two dozen in one tick, and they are seen to a few to a frame.
    const d = this.deaths.find((o) => !o.on);
    if (!d) return;
    d.on = true; this.waiting++; this.told = true;
    d.x = w.x; d.y = w.y; d.z = w.z; d.yaw = w.yaw; d.toward = e.yaw; d.value = e.value;
    d.headless = limb === 0; d.hadHead = (w.mask & LimbBit.HEAD) !== 0;
    d.m.set(w.m); d.rows.set(w.rows); d.mask = w.mask; d.tint = w.tint; d.scale = w.scale; d.vx = w.vx; d.vz = w.vz; d.mid = w.mid;
    const held = known && w.truck >= 0 ? this.trucks[w.truck] : null;
    d.off = !!held;
    if (held) {
      // Off to its own side, or backwards from the middle of the tailgate.
      const a = held.axes, x = CLING_SLOTS[w.hold][0], side = Math.sign(x) * 4.5, back = w.hold < 3 ? -3 : 0;
      d.ox = a[0] * side + a[6] * back; d.oz = a[2] * side + a[8] * back; d.vx = held.now[T.VX]; d.vz = held.now[T.VZ];
    }
  }

  private fell(w: Walker, kind: number): void {
    let f = this.fells.find((o) => !o.on);
    if (!f) { f = this.fells[0]; for (const o of this.fells) if (o.t > f.t) f = o; }
    const p = w.ground, s = Math.sin(w.yaw), c = Math.cos(w.yaw);
    if (Math.abs(w.gx - w.x) > 1) this.ground(w.x, w.z, w.y + 1, p);
    f.on = true; f.kind = kind; f.t = 0; f.x = w.x; f.y = p.h > -1e8 ? p.h : w.y; f.z = w.z; f.yaw = w.yaw;
    f.pitch = -Math.atan(p.gx * s + p.gz * c); f.roll = Math.atan(p.gx * c - p.gz * s);
    f.scale = ABOMS[WHICH[kind]].scale; f.tint = (w.tint * 3) % 16;
  }

  /** How a slot is drawn right now, or null. For tests. */
  pose(slot: number): { x: number; y: number; z: number; yaw: number; row: number; phase: number; speed: number; mid: boolean } | null {
    const w = this.walkers[slot];
    return w?.on ? { x: w.x, y: w.y, z: w.z, yaw: w.yaw, row: w.rows[0], phase: w.phase, speed: w.speed, mid: w.mid } : null;
  }
  /** The bodies that are down: where, how old, and how far each part's lowest flesh is above the ground (measured on asking). For tests. */
  get corpses(): { x: number; y: number; z: number; age: number; asleep: boolean; sinking: boolean; limb: number; points: number[]; gaps: number[] }[] {
    const gaps = new Float64Array(15);
    return (this.fallen?.bodies ?? []).filter((b) => b.on).map((b) => {
      if (b.canned < 0) this.fallen.measure(b, gaps, true); else gaps.fill(0);
      return { x: b.pos[0], y: b.pos[1], z: b.pos[2], age: b.age, asleep: b.asleep, sinking: b.sink > 0, limb: b.limb, points: Array.from(b.pos.subarray(0, b.n * 3), (v, i) => b.laid && !b.asleep ? v + (b.was[i] - v) * (b.settling ? b.blend : 1) : v), gaps: Array.from(gaps.subarray(0, b.limb < 0 ? 15 : 1)) };
    });
  }

  shift(dx: number, dz: number): void {
    for (const w of this.walkers) { w.x += dx; w.z += dz; w.gx += dx; w.gz += dz; w.m[12] += dx; w.m[14] += dz; }
    for (const f of this.fells) { f.x += dx; f.z += dz; }
    for (const h of this.heaps) { h.x += dx; h.z += dz; }
    for (const d of this.deaths) { d.x += dx; d.z += dz; d.m[12] += dx; d.m[14] += dz; }
    this.fallen?.shift(dx, dz);
  }

  clear(): void {
    for (const w of this.walkers) { w.on = false; w.dead = 0; w.mid = false; }
    for (const f of this.fells) f.on = false;
    for (const d of this.deaths) d.on = false;
    this.waiting = 0;
    for (const h of this.heaps) { h.live = false; h.height = 0; }
    this.fallen?.clear();
    this.shade.thinInstanceCount = 0; this.shade.setEnabled(false);
    if (this.ready) for (const b of [this.far, this.mid, ...this.aboms.flatMap((a) => [a.high, a.low])]) b.hide();
  }

  dispose(): void {
    if (this.ready) for (const b of [this.far, this.mid, ...this.aboms.flatMap((a) => [a.high, a.low])]) b.dispose();
    this.wild.dispose();
    this.eyes.dispose();
    this.shade.material?.dispose(); this.shade.dispose();
  }
}

/** Keep the few closest, without allocating. */
function nearest<T extends { away: number }>(list: T[], item: T, cap: number): void {
  if (list.length < cap) { list.push(item); return; }
  let worst = 0;
  for (let i = 1; i < cap; i++) if (list[i].away > list[worst].away) worst = i;
  if (item.away < list[worst].away) list[worst] = item;
}

/** A soft dark round under the feet. */
function shadeMesh(stage: Stage): Mesh {
  const P = [0, 0, 0], C = [0, 0, 0, 0.42], I: number[] = [], sides = 14;
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    P.push(Math.sin(a), 0, Math.cos(a)); C.push(0, 0, 0, 0);
    I.push(0, 1 + i, 1 + ((i + 1) % sides));
  }
  const mesh = new Mesh('deadShade', stage.scene), data = new VertexData();
  data.positions = P; data.colors = C; data.indices = I;
  data.applyToMesh(mesh);
  const m = new StandardMaterial('deadShade', stage.scene);
  m.disableLighting = true; m.emissiveColor = Color3.White(); m.backFaceCulling = false; m.disableDepthWrite = true; m.zOffset = -3;
  mesh.material = m; mesh.hasVertexAlpha = true; mesh.isPickable = false; mesh.alwaysSelectAsActiveMesh = true; mesh.doNotSyncBoundingInfo = true;
  return mesh;
}
