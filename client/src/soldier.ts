// A dressed, animated body: one skinned mesh, its own pose, and a gun held by IK.
import { Bone } from '@babylonjs/core/Bones/bone';
import { Skeleton } from '@babylonjs/core/Bones/skeleton';
import { Matrix, Quaternion, type Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { originOf, Act, FULL_BODY_MASK, LimbBit, isPlate, Move, Rope, bitIndex, armed as onDuty, placeOf } from '@shared/contracts';
import { BEHIND, MODEL_Y, PLACES, Seat, TRUCK_SCALE } from '@shared/truck';
import { GUN_Y, WHEEL_Z } from './pickup';
import type { Riding } from './trucks';
import { LEAN, bodyYaw } from '@shared/poses';
import { clamp, smooth, wrapAngle } from '@shared/math';
import { legCount } from '@shared/player';
import { COVER, GUN, type WeaponDef } from '@shared/tuning';
import { STOCK_LOADOUT, type GunPoints, type Loadout } from '@shared/gunsmith';
import { lookFor } from '@shared/looks';
import { Armoury, GROUPS, type Group } from './guns';
import type { View } from '@shared/net';
import { GearRig } from './gear';
import { newBeat, playTake } from './takes';
import { CreateCylinderVertexData } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import type { Assets, Clip, MeshData } from './assets';
import { Pose, qBasis, qEuler, qHand, qMul, qRot, type Q } from './pose';
import { dressed, painted, type Worn } from './looks';
import { fades, finishes } from './robot-finish';
import { settings } from './settings';
import { enemyMaterials, outlineState } from './outline';
import { Ragdoll, type Shove } from './ragdoll';
import { toMesh, type Stage } from './stage';

const q4 = [0, 0, 0, 1], tmpQ4 = (q: Quaternion): number[] => { q4[0] = q.x; q4[1] = q.y; q4[2] = q.z; q4[3] = q.w; return q4; };

/** Shared GPU geometry, made once. */
export class Models {
  readonly human: Mesh;
  readonly armoury: Armoury;
  readonly launcher: Mesh;
  readonly hook: Mesh;
  readonly brass: Mesh;
  /** Unit-long tube along +Z, a hair wider than a barrel. */
  readonly barrel: Mesh;
  readonly light: Mesh;
  readonly assets: Assets;
  readonly stage: Stage;
  /** Every body there is, for the level of detail each is drawn at. */
  readonly skins = new Set<Skin>();
  readonly make: (d: MeshData) => Mesh;
  constructor(stage: Stage, assets: Assets) {
    this.stage = stage;
    this.assets = assets;
    const make = this.make = (d: MeshData): Mesh => {
      const v = new VertexData();
      v.positions = d.positions; v.normals = d.normals; v.colors = d.colors; v.indices = d.indices;
      if (d.joints && d.weights) { v.matricesIndices = d.joints; v.matricesWeights = d.weights; }
      const m = new Mesh(d.name, stage.scene);
      v.applyToMesh(m);
      m.setEnabled(false);
      return m;
    };
    this.human = make(assets.human);
    this.launcher = make(assets.launcher);
    this.hook = make(assets.hook);
    const tube = (name: string, r: number, long: number, color: number[]): Mesh => {
      const v = CreateCylinderVertexData({ height: long, diameter: r * 2, tessellation: 10 });
      v.transform(Matrix.RotationX(Math.PI / 2).multiply(Matrix.Translation(0, 0, long / 2)));
      v.uvs = null; v.colors = new Float32Array(v.positions!.length / 3 * 4).map((_, i) => color[i & 3]);
      const m = new Mesh(name, stage.scene); v.applyToMesh(m); m.setEnabled(false); return m;
    };
    this.brass = tube('brass', 0.0055, 0.042, [0.85, 0.62, 0.22, 1]);
    this.barrel = tube('barrel', 0.0125, 1, [1, 0.32, 0.06, 1]);
    this.light = tube('light', 0.0026, 1, [1, 1, 1, 1]);
    this.armoury = new Armoury(stage.scene, assets.parts, assets.moreParts);
    stage.scene.onBeforeRenderObservable.add(() => {
      const dt = Math.min(0.1, stage.engine.getDeltaTime() / 1000), { position, fov } = stage.camera, low = settings.graphics === 'low';
      // A scope brings things closer, and then they need their detail.
      for (const s of this.skins) s.detail(position, fov / 1.1, low, dt);
    });
    // Compile the variants first needed mid-fight now, so nothing hitches or blinks later.
    this.hook.receiveShadows = true;
    const { dry, wet } = finishes(stage), enemy = enemyMaterials(stage);
    for (const m of [stage.solid, stage.bloody, stage.oily, enemy.solid, enemy.bloody, dry, wet]) void m.forceCompilationAsync(this.hook);
    void stage.ember.forceCompilationAsync(this.barrel);
    // A robot that is only ever here: what bodies need, changes of level and wounds included, so that nobody blinks.
    const warm = this.copy(dressed(NOBODY, settings.graphics === 'low' ? 1 : 0, assets.robots, JOINTS(assets.rig.joints), make).mesh, 'warm', null);
    warm.setEnabled(false); warm.numBoneInfluencers = 1; warm.receiveShadows = true; warm.skeleton = bones('warm', this);
    for (const m of Object.values(finishes(stage))) void m.forceCompilationAsync(warm);
  }
  copy(from: Mesh, name: string, parent: TransformNode | null): Mesh {
    const m = new Mesh(name, this.stage.scene);
    from.geometry!.applyToMesh(m);
    m.material = this.stage.solid;
    m.hasVertexAlpha = false;
    m.isPickable = false;
    m.alwaysSelectAsActiveMesh = true;
    m.parent = parent;
    return m;
  }
}

/** Where a gun sits (metres, radians) relative to whatever holds it. */
interface Hold { x: number; y: number; z: number; pitch: number; yaw: number; roll: number }
const hold = (x: number, y: number, z: number, pitch = 0, yaw = 0, roll = 0): Hold => ({ x, y, z, pitch, yaw, roll });
const mixHold = (o: Hold, b: Hold, t: number): void => {
  o.x += (b.x - o.x) * t; o.y += (b.y - o.y) * t; o.z += (b.z - o.z) * t;
  o.pitch += (b.pitch - o.pitch) * t; o.yaw += (b.yaw - o.yaw) * t; o.roll += (b.roll - o.roll) * t;
};

/** The gun plus both hands: used by first and third person alike. */
const LYING = Quaternion.RotationYawPitchRoll(0.7, 0, Math.PI / 2);
interface Carried { def: WeaponDef; at: GunPoints; meshes: Partial<Record<Group, Mesh>> }
export class GunRig {
  readonly node: TransformNode;
  private readonly slots: Carried[] = [];
  private readonly models: Models;
  private readonly group: number;
  private readonly full: boolean;
  private readonly name: string;
  load: Loadout | null = null;
  readonly q = [0, 0, 0, 1];
  readonly p = [0, 0, 0];
  /** Left hand goal in gun space, and how much the magazine is out. */
  private readonly left = [0, 0, 0];
  weapon = -1;
  shot = 9;

  /** `full`: every detail and moving part; otherwise the far version, in two pieces. */
  constructor(models: Models, name: string, parent: TransformNode, group: number, full: boolean) {
    this.models = models; this.group = group; this.full = full; this.name = name;
    this.node = new TransformNode(name, models.stage.scene);
    this.node.parent = parent;
    this.node.rotationQuaternion = Quaternion.Identity();
    this.equip(STOCK_LOADOUT);
  }
  private built = 0;
  /** Better parts have come since these meshes were made. */
  get stale(): boolean { return this.built !== this.models.armoury.version; }
  /** Swap the meshes for another set of guns. */
  equip(l: Loadout): void {
    if (l === this.load && !this.stale) return;
    this.load = l; this.built = this.models.armoury.version;
    for (const c of this.slots) for (const m of Object.values(c.meshes)) m.dispose();
    this.slots.length = 0;
    this.allCache.length = 0;
    this.glassCache.length = 0;
    const { stage, armoury } = this.models;
    l.builds.forEach((b, i) => {
      const shape = armoury.get(b), from = this.full ? shape.full : shape.far, meshes: Partial<Record<Group, Mesh>> = {};
      for (const g of GROUPS) {
        if (!from[g]) continue;
        const m = meshes[g] = this.models.copy(from[g], `${this.name}-${g}`, this.node);
        m.material = g === 'glass' ? stage.glass : stage.gun;
        m.renderingGroupId = this.group;
        if (this.group === 1) m.layerMask = 0x2;
        m.receiveShadows = g !== 'glass' && this.group === 0;
        m.setEnabled(false);
        if (g === 'glass') this.glassCache.push(m); else this.allCache.push(m);
      }
      this.slots.push({ def: l.guns[i], at: shape.at, meshes });
    });
  }
  private get now3(): Carried { return this.slots[Math.max(0, this.weapon)]; }
  get at(): GunPoints { return this.now3.at; }
  get def(): WeaponDef { return this.now3.def; }
  /** Everything that throws a shadow (cached per loadout so hot loops don't allocate). */
  private allCache: Mesh[] = [];
  private glassCache: Mesh[] = [];
  get all(): readonly Mesh[] { return this.allCache; }
  get glass(): readonly Mesh[] { return this.glassCache; }
  get falling(): boolean { return this.fallT >= 0 && this.fallT < 0.7; }

  show(weapon: number, visible: boolean): void {
    this.weapon = weapon; this.visible = visible;
    this.slots.forEach((c, i) => { const on = visible && i === weapon, whole = !!c.meshes.one && !this.split; for (const g of GROUPS) c.meshes[g]?.setEnabled(on && (g === 'one' ? whole : !whole)); });
  }
  private visible = false;
  /** A far gun is one mesh until its magazine or pump moves. */
  private split = false;

  private fallT = -1;
  private readonly from = [0, 0, 0];
  private readonly fromQ = Quaternion.Identity();
  /** Let go of the gun: it drops from the hands and comes to rest flat beside the body. */
  fall(dt: number, weapon: number): void {
    if (this.fallT < 0) {
      this.fallT = 0;
      for (let k = 0; k < 3; k++) this.from[k] = this.p[k];
      this.fromQ.copyFrom(this.node.rotationQuaternion!);
    }
    this.show(weapon, true);
    this.fallT += dt;
    const { from } = this, u = Math.min(1, this.fallT / Math.sqrt(Math.max(0.05, from[1]) / 6));
    this.node.position.set(from[0] + 0.45 * u, from[1] + (0.05 - from[1]) * u * u, from[2] + 0.15 * u);
    Quaternion.SlerpToRef(this.fromQ, LYING, u, this.node.rotationQuaternion!);
  }
  held(): void { this.fallT = -1; }

  /** How far the hands have left the gun for a reload, and where they are in it. */
  work = 0;
  private readonly now = newBeat();
  private readonly want = newBeat();
  /** Play the current reload or clearing. Everything eases, so breaking off never snaps. */
  follow(v: View, dt: number): void {
    const { now, want } = this;
    if (v.act) {
      playTake(this.def, v.act, v.actU, v.actT, this.at, want);
      if (this.work < 0.02) for (let k = 0; k < 3; k++) now.hand[k] = want.hand[k];
      this.work += (1 - this.work) * ease(18, dt);
      const q = ease(40, dt);
      for (let k = 0; k < 6; k++) now.gun[k] += (want.gun[k] - now.gun[k]) * q;
      for (let k = 0; k < 3; k++) { now.hand[k] += (want.hand[k] - now.hand[k]) * q; now.mag[k] = want.mag[k]; }
      now.magOut = want.magOut; now.rack = want.rack; now.over = want.over;
    } else {
      const q = ease(13, dt);
      this.work -= this.work * q;
      for (let k = 0; k < 6; k++) now.gun[k] -= now.gun[k] * q;
      now.mag.fill(0); now.magOut = false; now.rack = 0; now.over -= now.over * q;
    }
  }
  /** Lean the hold by the reload. */
  lean(h: Hold, k = 1): void { const g = this.now.gun; h.x += g[0] * k; h.y += g[1] * k; h.z += g[2] * k; h.pitch += g[3] * k; h.yaw += g[4] * k; h.roll += g[5] * k; }

  private brass: Mesh | null = null;
  private glow: Mesh | null = null;
  /** A stuck case standing in the port, and the glow of a hot barrel; made only when first needed. */
  private dress(v: View): void {
    const { at } = this, m = this.now3.meshes.body!, on = this.visible, hot = on ? clamp((v.heat - 0.5) / 0.5, 0, 1) : 0;
    const stuck = on && v.jam === 1 && !(v.act >= Act.CLEAR && v.actU > 0.6);
    if (stuck && !this.brass) { this.brass = this.models.copy(this.models.brass, 'brass', this.node); this.brass.renderingGroupId = m.renderingGroupId; this.brass.rotationQuaternion = Quaternion.RotationYawPitchRoll(0.5, -1.05, 0); }
    this.brass?.setEnabled(stuck);
    this.brass?.position.set(Math.abs(at.eject[0]) * 0.6, at.eject[1] + 0.012, at.eject[2]);
    if (hot > 0 && !this.glow) { this.glow = this.models.copy(this.models.barrel, 'glow', this.node); this.glow.material = this.models.stage.ember; this.glow.renderingGroupId = m.renderingGroupId; this.glow.receiveShadows = false; }
    this.glow?.setEnabled(hot > 0);
    if (this.glow && hot > 0) {
      const from = Math.min(at.foregrip[2] + 0.06, at.barrel[2] - 0.1), long = this.def.key === 'pistol' ? 0.05 : at.barrel[2] - from - 0.01;
      this.glow.position.set(at.barrel[0], at.barrel[1], at.barrel[2] - long - 0.01);
      this.glow.scaling.set(1, 1, long);
      this.glow.visibility = hot * hot * 0.5;
    }
  }

  /** Put the gun at `h`, turned by `aim` (model space), then bring the hands to it. */
  apply(pose: Pose, h: Hold, aim: Q, ox: number, oy: number, oz: number, v: View, spareLeft: boolean): void {
    qEuler(tmpQ, h.pitch, h.yaw, h.roll);
    qMul(this.q, 0, aim, 0, tmpQ, 0);
    qRot(this.p, 0, aim, 0, h.x, h.y, h.z);
    this.p[0] += ox; this.p[1] += oy; this.p[2] += oz;
    this.node.position.set(this.p[0], this.p[1], this.p[2]);
    this.node.rotationQuaternion!.set(this.q[0], this.q[1], this.q[2], this.q[3]);

    const { at, def } = this, pump = at.pump, { mag, bolt, charge, one } = this.now3.meshes, { now, work } = this, L = this.left, F = at.foregrip;
    const split = v.act > 0 || work > 0.02 || (pump && this.shot < 0.62);
    if (split !== this.split) { this.split = split; this.show(this.weapon, this.visible); }
    if (split || !one) mag!.setEnabled(this.visible && !now.magOut);
    for (let k = 0; k < 3; k++) { L[k] = F[k]; L[k] += (now.hand[k] - L[k]) * work; }
    if (pump) {
      // Rack the fore-end after each shot, or as the reload says.
      const back = Math.max(now.rack * work, v.act ? 0 : Math.sin(clamp((this.shot - 0.22) / 0.4, 0, 1) * Math.PI)) * 0.085;
      mag!.position.set(0, 0, -back);
      if (!v.act) L[2] -= back;
    } else {
      mag!.position.set(now.mag[0], now.mag[1], now.mag[2]);
      // The bolt jumps back with each shot, follows the hand when racked, and stands half open on a stuck case.
      const drawn = now.rack * work, shot = clamp(1 - Math.abs(this.shot / 0.035 - 1), 0, 1), stuck = v.jam && !(v.act >= Act.CLEAR && v.actU > 0.6) ? 0.45 : 0;
      bolt?.position.set(0, 0, -at.throw * Math.max(drawn, shot, stuck));
      charge?.position.set(0, 0, -at.throw * drawn);
    }
    this.dress(v);
    const { J } = pose, right = (v.mask & LimbBit.ARM_R) !== 0, left = (v.mask & LimbBit.ARM_L) !== 0;
    // Pistol grips tilt the hand; the palm sits against the side of the grip.
    if (right) this.hand(pose, 1, J.upperarm_r, J.lowerarm_r, J.hand_r, 0.004, -0.01, 0.0, GRIP_PALM, GRIP_FINGERS);
    if (left && !spareLeft) {
      if (!right) this.hand(pose, -1, J.upperarm_l, J.lowerarm_l, J.hand_l, 0, -0.01, 0, LONE_PALM, GRIP_FINGERS);
      else if (def.key === 'pistol' && work < 0.1) this.hand(pose, -1, J.upperarm_l, J.lowerarm_l, J.hand_l, -0.012, -0.022, 0.03, CUP_PALM, CUP_FINGERS);
      else {
        // Turning over the top goes by way of the side, so the wrist never flips.
        const o = now.over, side = at.upright ? Math.max(1 - Math.abs(o * 2 - 1), 1 - Math.max(work, o)) : 1 - Math.abs(o * 2 - 1);
        for (let k = 0; k < 3; k++) { palm3[k] = FORE_PALM[k] + (OVER_PALM[k] - FORE_PALM[k]) * o + LONE_PALM[k] * side; finger3[k] = FORE_FINGERS[k] + (OVER_FINGERS[k] - FORE_FINGERS[k]) * o; }
        this.hand(pose, -1, J.upperarm_l, J.lowerarm_l, J.hand_l, L[0], L[1], L[2], palm3, finger3);
      }
    }
  }
  /** Bring one hand so its palm centre meets a point on the gun. */
  private hand(pose: Pose, side: number, up: number, low: number, end: number, x: number, y: number, z: number, palm: number[], fingers: number[]): void {
    qRot(a3, 0, this.q, 0, palm[0], palm[1], palm[2]);
    qRot(b3, 0, this.q, 0, fingers[0], fingers[1], fingers[2]);
    const l = Math.hypot(b3[0], b3[1], b3[2]);
    qHand(tmpQ, side, a3, b3);
    qRot(c3, 0, this.q, 0, x, y, z);
    for (let k = 0; k < 3; k++) c3[k] += this.p[k] - (b3[k] / l) * 0.085 - a3[k] * 0.022;
    const last = side > 0 ? pose.J.thigh_l : pose.J.clavicle_r;
    pose.reach(up, low, end, last, c3[0], c3[1], c3[2], side * 0.55, -1, -0.25, tmpQ);
  }
  /** A point on the gun in world space. */
  world(name: 'muzzle' | 'foregrip' | 'eject' | 'side', out: { x: number; y: number; z: number }): void {
    const p = this.at[name] ?? this.at.muzzle, m = this.node.computeWorldMatrix(true).m;
    out.x = p[0] * m[0] + p[1] * m[4] + p[2] * m[8] + m[12];
    out.y = p[0] * m[1] + p[1] * m[5] + p[2] * m[9] + m[13];
    out.z = p[0] * m[2] + p[1] * m[6] + p[2] * m[10] + m[14];
  }
}
const GRIP_PALM = [-1, 0, 0], GRIP_FINGERS = [0, -0.28, 0.96];
const tmpQ = [0, 0, 0, 1], a3 = [0, 0, 0], b3 = [0, 0, 0], c3 = [0, 0, 0], aimQ = [0, 0, 0, 1];
const h0 = hold(0, 0, 0), h1 = hold(0, 0, 0);
/** Same as `hold`, reusing one object: for values used at once in the frame loop. */
function scratch(x: number, y: number, z: number, pitch = 0, yaw = 0, roll = 0): Hold { h1.x = x; h1.y = y; h1.z = z; h1.pitch = pitch; h1.yaw = yaw; h1.roll = roll; return h1; }
const LONE_PALM = [1, 0, 0], CUP_PALM = [0.93, 0.3, -0.1], CUP_FINGERS = [0.32, -0.1, 0.94], FORE_PALM = [0.25, 0.97, 0], FORE_FINGERS = [0.62, 0.1, 0.78];
const OVER_PALM = [0.12, -1, 0.1], OVER_FINGERS = [0.9, -0.05, 0.42], palm3 = [0, 0, 0], finger3 = [0, 0, 0];
const ROPE_PALM = [0.95, 0, 0.3], ROPE_PALM_FP = [0.95, -0.2, 0.2], dir3 = [0, 0, 0];
const setHold = (h: Hold) => Object.assign(h0, h);

/** Metres at which a robot goes to the next coarser level: near, mid, far. Low starts at mid. */
const CUTS = [9, 28], LOW_CUTS = [0, 8];
/** Seconds one level takes to give way to the next. */
const FADE = 0.25;
/** What leaves with a limb: a lent arm comes with its plates. */
const TAKES: number[][] = [[0], [1], [2, 6, 10], [3, 7, 11], [4], [5]];
/** Worn until the game says who this is. */
const NOBODY = lookFor('Tin');

/** Mesh, skeleton and segment visibility, common to the full body and the first-person arms. */
class Skin {
  readonly root: TransformNode;
  readonly mesh: Mesh;
  readonly pose: Pose;
  private readonly skeleton: Skeleton;
  private shown = -1;
  private mask = FULL_BODY_MASK;
  data: MeshData;
  private look = NOBODY;
  private readonly models: Models;
  private readonly robot: boolean;
  private level: number;
  /** The level being left, drawn while the new one dithers in over it. */
  private ghost: Mesh | null = null;
  private ghostData: MeshData | null = null;
  private fade = 1;
  private seen = false;
  private wet = false;

  constructor(models: Models, name: string, kind: number, group: number) {
    const scene = models.stage.scene;
    this.models = models; this.robot = kind === 0; this.level = settings.graphics === 'low' ? 1 : 0;
    this.data = models.assets.human;
    this.root = new TransformNode(name, scene);
    this.root.rotationQuaternion = Quaternion.Identity();
    const first = this.robot ? this.outfit(this.level) : null;
    if (first) this.data = first.data;
    this.mesh = models.copy(first ? first.mesh : models.human, `${name}-body`, this.root);
    this.mesh.renderingGroupId = group;
    // A robot's parts ride one bone each.
    this.mesh.numBoneInfluencers = this.robot ? 1 : 4;
    this.pose = new Pose(models.assets.rig);
    this.skeleton = bones(name, models);
    // Our own solver supplies the matrices; Babylon only uploads them.
    const n = this.pose.n;
    (this.skeleton as unknown as { _computeTransformMatrices(t: Float32Array): void })._computeTransformMatrices = (t) => {
      this.pose.write(t);
      for (let k = 0; k < 16; k++) t[n * 16 + k] = k % 5 === 0 ? 1 : 0;
    };
    this.mesh.skeleton = this.skeleton;
    if (this.robot) {
      this.paintFinish();
      models.skins.add(this);
    }
  }
  upload(): void {
    this.skeleton._markAsDirty();
    this.skeleton.prepare(true);
  }
  private outfit(level: number): { data: Worn; mesh: Mesh } {
    const { assets, make } = this.models;
    return dressed(this.look, level, assets.robots, JOINTS(assets.rig.joints), make);
  }
  /** Draw only the parts in `mask`, using one draw call per unbroken run of parts. */
  setMask(mask: number): void {
    this.mask = mask;
    if (mask === this.shown) return;
    this.shown = mask;
    cut(this.mesh, this.data, mask);
    if (this.fade < 1) cut(this.ghost!, this.ghostData!, mask);
  }
  /** Put on somebody's paint and kit. */
  wear(look: number): void {
    if (look === this.look || !this.robot) return;
    this.look = look;
    this.change();
  }
  /** Take the geometry of the look and level there now are. */
  private change(): void {
    const w = this.outfit(this.level), was = this.mesh.geometry;
    w.mesh.geometry!.applyToMesh(this.mesh);
    if (was && !was.meshes.length) was.dispose();
    this.data = w.data; this.shown = -1;
    this.setMask(this.mask);
    this.recolour();
  }
  /** Which level this distance asks for, with a margin either way so that nothing flickers at an edge. */
  detail(eye: Vector3, scale: number, low: boolean, dt: number): void {
    if (!this.root.isEnabled()) { this.seen = false; return; }
    const p = this.root.position, d = Math.hypot(p.x - eye.x, p.y + 1 - eye.y, p.z - eye.z) * scale, cuts = low ? LOW_CUTS : CUTS, finest = low ? 1 : 0;
    let level = Math.max(finest, this.level);
    while (level < 2 && d > cuts[level] * 1.05) level++;
    while (level > finest && d < cuts[level - 1] * 0.95) level--;
    if (level !== this.level && (this.fade >= 1 || !this.seen)) {
      this.level = level;
      // Out of the picture until now: nothing to fade from.
      if (this.seen) this.leaveGhost();
      else if (this.fade < 1) { this.fade = 1; this.ghost?.setEnabled(false); this.paintFinish(); }
      this.change();
    }
    this.seen = true;
    if (this.fade >= 1) return;
    this.fade = Math.min(1, this.fade + dt / FADE);
    fades.set(this.mesh, this.fade); fades.set(this.ghost!, -this.fade);
    if (this.fade >= 1) { this.ghost!.setEnabled(false); this.paintFinish(); }
  }
  private leaveGhost(): void {
    const g = (this.ghost ??= this.models.copy(this.mesh, `${this.mesh.name}-ghost`, this.root)), was = g.geometry;
    g.setEnabled(true);
    g.renderingGroupId = this.mesh.renderingGroupId; g.layerMask = this.mesh.layerMask; g.numBoneInfluencers = 1; g.skeleton = this.skeleton; g.receiveShadows = this.mesh.receiveShadows;
    this.mesh.geometry!.applyToMesh(g);
    if (was && !was.meshes.length) was.dispose();
    this.ghostData = this.data; this.fade = 0.001;
    cut(g, this.data, this.mask);
    this.paintFinish();
  }
  /** Wounded bodies stay soaked until they respawn. */
  soak(on: boolean): void { this.wet = on; if (this.robot) this.paintFinish(); }
  private paintFinish(): void {
    const f = finishes(this.models.stage), fading = this.fade < 1;
    this.mesh.material = fading ? (this.wet ? f.wetFade : f.dryFade) : this.wet ? f.wet : f.dry;
    if (fading) this.ghost!.material = this.mesh.material;
  }
  /** Damaged parts glow red (on the workshop floor, not in a fight). */
  glow = false;
  /** Parts picked up on the screen, in amber. */
  marked = 0;
  private worn = '';
  private foreign = 0;
  private hurt = 0;
  private picked = 0;
  private readonly owners = [0, 0, 0, 0, 0, 0];
  /** Borrowed limbs keep their owner's paint. */
  paint(v: View): void {
    const hurt = this.glow ? v.parts & 0xfff : 0, key = v.foreign || hurt || this.marked ? `${v.foreign}/${v.from0}/${v.from1}/${hurt}/${this.marked}` : '';
    if (key === this.worn) return;
    this.worn = key; this.foreign = v.foreign; this.hurt = hurt; this.picked = this.marked;
    for (let i = 0; i < 6; i++) this.owners[i] = originOf(v, i, 0);
    // Back to plain: the shared vertices do.
    if (key) this.recolour(); else this.change();
  }
  private recolour(): void {
    if (!this.worn) return;
    // Until now the vertices were shared with everybody.
    this.mesh.makeGeometryUnique();
    this.mesh.setVerticesData('color', this.colours(this.data), true);
  }
  /** The vertex colours of `d` as this body is just now: lent, damaged or picked. */
  private colours(d: MeshData): Float32Array {
    if (!this.worn) return d.colors;
    const c = Float32Array.from(d.colors);
    const each = (part: number, f: (o: number) => void): void => { const [start, count] = d.ranges[part]; for (let k = start; k < start + count; k++) f(d.indices[k] * 4); };
    for (let i = 0; i < 6; i++) if (this.robot && this.foreign & (1 << i)) {
      const theirs = painted(d as Worn, ownerLook(this.owners[i]));
      for (const part of TAKES[i]) each(part, (o) => { c[o] = theirs[o]; c[o + 1] = theirs[o + 1]; c[o + 2] = theirs[o + 2]; });
    }
    // Each corner is met several times over, so tints are worked from the colours before them, or they would deepen.
    const under = this.hurt || this.picked ? Float32Array.from(c) : c;
    for (let i = 0; i < 6; i++) {
      const red = ((this.hurt >> (i * 2)) & 3) * 0.27;
      if (red) each(i, (o) => { c[o] = under[o] * (1 - red) + red * 1.7; for (let a = 1; a < 3; a++) c[o + a] = under[o + a] * (1 - red) + red * 0.06; });
      if (this.picked & (1 << i)) each(i, (o) => { c[o] = under[o] * 0.4 + 0.75; c[o + 1] = under[o + 1] * 0.4 + 0.48; c[o + 2] = under[o + 2] * 0.4 + 0.08; });
    }
    return c;
  }
  /** Geometry and colours to tear a part from: the finest there is, however far off the body stands. */
  finest(): { d: MeshData; colors: Float32Array } {
    const d = this.robot ? this.outfit(settings.graphics === 'low' ? 1 : 0).data : this.data;
    return { d, colors: this.colours(d) };
  }
  dispose(): void { this.models.skins.delete(this); this.skeleton.dispose(); this.mesh.dispose(); this.ghost?.dispose(); this.root.dispose(); }
}
function bones(name: string, { stage, assets }: Models): Skeleton {
  const s = new Skeleton(name, name, stage.scene);
  for (const j of assets.rig.joints) new Bone(j, s, null, Matrix.Identity());
  return s;
}
/** Draw only the parts in `mask`, one submesh per unbroken run of parts. */
function cut(mesh: Mesh, { ranges }: MeshData, mask: number): void {
  const verts = mesh.getTotalVertices();
  mesh.subMeshes = [];
  for (let i = 0; i < ranges.length; i++) {
    if (!(mask & (1 << i))) continue;
    const start = ranges[i][0];
    while (i + 1 < ranges.length && mask & (1 << (i + 1))) i++;
    new SubMesh(0, 0, verts, start, ranges[i][0] + ranges[i][1] - start, mesh);
  }
  mesh.setEnabled(mask !== 0);
}
let jointNames: Record<string, number> | null = null;
const JOINTS = (names: string[]): Record<string, number> => (jointNames ??= Object.fromEntries(names.map((n, i) => [n, i])));
/** Whose limb it was: the game knows who wears what. */
let ownerLook: (id: number) => number = () => 0;
export const looksFrom = (f: (id: number) => number): void => { ownerLook = f; };
/** The grapple launcher strapped to a left forearm. */
class Launcher {
  readonly mesh: Mesh;
  constructor(models: Models, name: string, root: TransformNode, group: number) {
    this.mesh = models.copy(models.launcher, name, root);
    this.mesh.renderingGroupId = group;
    this.mesh.rotationQuaternion = Quaternion.Identity();
    // Made for a thicker arm: drawn in until its straps sit on this one.
    this.mesh.scaling.set(0.86, 0.86, 1);
  }
  /** Lay it along the solved forearm, on the outside. */
  update(pose: Pose, on: boolean): void {
    this.mesh.setEnabled(on);
    if (!on) return;
    const { J, wp } = pose, a = J.lowerarm_l * 3, b = J.hand_l * 3;
    let zx = wp[b] - wp[a], zy = wp[b + 1] - wp[a + 1], zz = wp[b + 2] - wp[a + 2];
    const l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
    // Outwards and up, square to the arm.
    let yx = -0.75, yy = 0.66, yz = 0;
    const k = yx * zx + yy * zy + yz * zz; yx -= zx * k; yy -= zy * k; yz -= zz * k;
    const m = Math.hypot(yx, yy, yz) || 1; yx /= m; yy /= m; yz /= m;
    qBasis(tmpQ, yy * zz - yz * zy, yz * zx - yx * zz, yx * zy - yy * zx, yx, yy, yz);
    this.mesh.position.set(wp[a], wp[a + 1], wp[a + 2]);
    this.mesh.rotationQuaternion!.set(tmpQ[0], tmpQ[1], tmpQ[2], tmpQ[3]);
  }
}

const seatQ: number[] = [0, 0, 0, 1], grip3 = [0, 0, 0];
/** In the space of somebody on a front seat: hips, and the middle of the wheel with its lean. */
const SEAT_AT = { y: 0.96, z: -0.16 }, WHEEL_AT = { y: 0.99 * TRUCK_SCALE, z: WHEEL_Z + 0.15 * TRUCK_SCALE }, TILT = 0.38;
const shareW = new Float32Array(8);
const S = { ground: 0, crouch: 1, air: 2, slide: 3, hang: 4, climb: 5, crawl: 6, dead: 7 } as const;
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export class Soldier {
  readonly skin: Skin;
  readonly gun: GunRig;
  readonly launcher: Launcher | null;
  readonly gear: GearRig;
  readonly human: boolean;
  /** Reload being heard, and how far. */
  readonly take = { act: 0, u: 0 };
  /** Last spot a smear was considered. */
  readonly trail = { x: 0, z: 0 };
  readonly id: number;
  /** Parts drawn as attached; the game clears bits while a returning part docks. */
  shownMask = FULL_BODY_MASK;
  /** Parts left out because these are our own eyes. */
  veil = 0;
  /** The seat this body is in; the game sets it before every update. */
  ride: Riding | null = null;
  private readonly clips: Record<string, Clip>;
  private readonly w = new Float32Array(8);
  private readonly time = new Float32Array(8);
  private state = 0;
  private phase = 0;
  private speed = 0;
  private warp = 0;
  private roll = 0;
  private haul = 0;
  private landDip = 0;
  private tuck = 0;
  private kickT = 9;
  private hx = 0; private hz = 0; private hvx = 0; private hvz = 0;
  private readonly stage: Stage;
  private readonly models: Models;
  private hadGun = false;
  private wasAir = false;
  private fallV = 0;
  private hostile = false;
  private soaked = false;
  private ragFrozen = false;
  private xray: Mesh | null = null;
  private xrayMask = -1;
  private meshCache: Mesh[] | null = null;
  private readonly footGoal = new Float32Array(6);

  /** `own`: the player's body, whose gun keeps every detail. */
  constructor(models: Models, id: number, kind: number, own = false) {
    this.id = id;
    this.models = models;
    this.skin = new Skin(models, `soldier${id}`, kind, 0);
    this.gun = new GunRig(models, `gun${id}`, this.skin.root, 0, own);
    this.human = kind !== 0;
    this.stage = models.stage;
    this.launcher = this.human ? null : new Launcher(models, `launcher${id}`, this.skin.root, 0);
    this.gear = new GearRig(models, `gear${id}`, this.skin.root);
    this.clips = models.assets.rig.clips;
    this.w[S.ground] = 1;
    this.skin.mesh.receiveShadows = true;
    for (const m of [this.skin.mesh, ...this.gun.all]) models.stage.shadows.addShadowCaster(m, false);
  }
  get meshes(): readonly Mesh[] {
    return (this.meshCache ??= [this.skin.mesh, ...this.gun.all, ...this.gun.glass, ...(this.launcher ? [this.launcher.mesh] : []), ...this.gear.all]);
  }
  equip(l: Loadout): void {
    if (l === this.gun.load && !this.gun.stale) return;
    const { shadows } = this.stage;
    for (const m of this.gun.all) shadows.removeShadowCaster(m);
    this.gun.equip(l);
    this.meshCache = null;
    for (const m of this.gun.all) shadows.addShadowCaster(m, false);
  }
  /** Mark a human soldier as hostile for tactical IFF Fresnel rim + occluded-behind-cover contour pass. */
  setHostile(on: boolean): void {
    if (!this.human || this.hostile === on) return;
    this.hostile = on;
    this.applyHumanMat();
    if (on && !this.xray) {
      const xm = this.models.copy(this.models.human, `xray${this.id}`, this.skin.root);
      xm.material = enemyMaterials(this.stage).xray;
      xm.skeleton = this.skin.mesh.skeleton;
      xm.numBoneInfluencers = 4;
      xm.receiveShadows = false;
      xm.renderingGroupId = 0;
      xm.setEnabled(false);
      this.xray = xm;
      this.xrayMask = -1;
    } else if (!on && this.xray) {
      this.xray.setEnabled(false);
    }
  }
  private applyHumanMat(): void {
    if (!this.human) return;
    if (this.hostile) {
      const em = enemyMaterials(this.stage);
      this.skin.mesh.material = this.soaked ? em.bloody : em.solid;
    } else {
      this.skin.mesh.material = this.soaked ? this.stage.bloody : this.stage.solid;
    }
  }
  /** Wounded bodies stay soaked until they respawn. */
  soak(on: boolean): void {
    this.soaked = on;
    if (this.human) this.applyHumanMat();
    else this.skin.soak(on);
  }
  /** Where a missing limb was, and which way it pointed. */
  stump(bit: number, at: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }): void {
    const [a, b] = STUMP[bit] ?? ['spine_03', 'neck_01'];
    this.joint(a, at);
    this.joint(b, dir);
    const x = dir.x - at.x, y = dir.y - at.y, z = dir.z - at.z, l = Math.hypot(x, y, z) || 1;
    dir.x = x / l; dir.y = y / l; dir.z = z / l;
  }
  dispose(): void { this.rag?.stop(); this.xray?.dispose(); this.gun.node.dispose(); this.skin.dispose(); }
  /** Falling, or lying where it fell. */
  rag: Ragdoll | null = null;
  /** Something to do while nobody shoots: bends the pose before it is solved, then places hands and feet. */
  idle: { armed: boolean; before(pose: Pose): void; after(pose: Pose): void } | null = null;
  private living = false;
  private hitT = 0;
  private readonly shove: Shove = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, power: 0 };
  /** Hit just now: if this was the last one, this is the way it falls. */
  struck(x: number, y: number, z: number, dx: number, dy: number, dz: number, power: number): void {
    Object.assign(this.shove, { x, y, z, dx, dy, dz, power }); this.hitT = 0.35;
    if (this.rag) { this.rag.push(this.shove); this.ragFrozen = false; }
  }
  /** Start upright, as the body it takes over from stood. */
  stand(from?: Soldier): void { this.w.fill(0); this.time.fill(0); this.w[from ? from.state : S.ground] = 1; this.state = -1; this.hadGun = false; this.shownMask = FULL_BODY_MASK; this.gun.held(); this.rag?.stop(); this.rag = null; this.ragFrozen = false; this.living = false; }

  kick(): void { this.kickT = 0; }
  /** Flinch away from a hit. The direction is in world space, `yaw` is the body's. */
  flinch(dx: number, dz: number, yaw: number, power: number): void {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    this.hvx += (dx * c - dz * s) * power;
    this.hvz += (dz * c + dx * s) * power;
  }

  /** Back onto a wall: the hips give and the spine rocks. */
  thump(): void { this.landDip = 0.1; this.hvz -= 2.2; this.hvx += 0.8; }
  /** In cover: how much the wall decides where the body faces (0 to 1), which way that is, and the side step's own speed. */
  private hug = 0; private hugYaw = 0; private stepWas = 0;
  /** What the head has to turn to look where the player looks. */
  private glance = 0;
  /** Time not yet drawn, and where the body was drawn last. */
  private owed = 0; private lx = 0; private ly = 0; private lz = 0; private frame = 0;
  /** Like `update`, but limbs move only every `every` frames (0: not at all); the body itself is always where it should be. */
  glide(v: View, dt: number, every: number): void {
    this.owed = Math.min(this.owed + dt, 0.1);
    // Sleeping ragdolls are frozen: skip all animation & bone uploads until revived or pushed.
    if (!v.alive && this.rag?.asleep && this.ragFrozen && !this.gun.falling) {
      if (this.xray?.isEnabled()) this.xray.setEnabled(false);
      this.owed = 0;
      return;
    }
    // What starts or ends here (a fall, a fresh body) is never put off.
    const due = every === 1 || (every > 0 && (++this.frame + this.id) % every === 0) || this.rag !== null || this.living !== (v.alive === 1 && onDuty(v.move));
    if (due) { this.update(v, this.owed); this.owed = 0; }
    else { const p = this.skin.root.position; p.x += v.x - this.lx; p.y += v.y - this.ly; p.z += v.z - this.lz; }
    this.lx = v.x; this.ly = v.y; this.lz = v.z;
  }
  /** Where its left hand holds a heavy battery, in the world. */
  grip: { x: number; y: number; z: number } | null = null;
  update(v: View, dt: number): void {
    // Hidden, a body stands with its back quarter to the wall; the rest of the figure follows from that.
    const { yaw, vx, vz } = v; if (this.ride && v.alive) v.vx = v.vz = 0;
    const tucked = { yaw, cover: v.cover, peek: 0, cnx: v.cnx, cnz: v.cnz, cside: v.cside };
    if (v.cover) { const to = bodyYaw(tucked); this.hugYaw = this.hug < 0.02 ? to : this.hugYaw + wrapAngle(to - this.hugYaw) * ease(9, dt); }
    this.hug += ((v.cover ? 1 : 0) - this.hug) * ease(v.cover ? 13 : 9, dt);
    if (!v.cover && this.hug < 0.01) this.hug = 0;
    const hidden = this.hug * (1 - smooth(v.peek)), step = v.lean * LEAN * 0.45, side = dt > 0 ? clamp((step - this.stepWas) / dt, -3, 3) : 0;
    this.stepWas = step;
    if (hidden > 0 && v.alive) v.yaw = yaw + wrapAngle(this.hugYaw - yaw) * hidden;
    // Stepping out is walked, not slid.
    v.vx -= v.cnz * side; v.vz += v.cnx * side;
    const look = clamp(wrapAngle(yaw - v.yaw), -1.9, 1.9);
    this.glance += (look * hidden - this.glance) * ease(12, dt);
    this.draw(v, dt, hidden);
    v.yaw = yaw; v.vx = vx; v.vz = vz;
  }
  private draw(v: View, dt: number, hidden: number): void {
    const { pose } = this.skin, { J } = pose, c = this.clips;
    this.hitT -= dt;
    if (v.alive) { if (this.rag) { this.rag.stop(); this.rag = null; this.ragFrozen = false; } }
    else if (this.living && Ragdoll.col && onDuty(v.move)) { const r = this.skin.root, q = r.rotationQuaternion!, e = r.position; this.rag = new Ragdoll(pose, [q.x, q.y, q.z, q.w], e.x, e.y, e.z, v.vx, v.vy, v.vz, this.hitT > 0 ? this.shove : null, this.human); this.ragFrozen = false; }
    this.living = v.alive === 1 && onDuty(v.move);
    const sin = Math.sin(v.yaw), cos = Math.cos(v.yaw);
    const lx = v.vx * cos - v.vz * sin, lz = v.vz * cos + v.vx * sin;
    // On skis the ground runs by under feet that stand still.
    const raw = v.tow ? 0 : Math.hypot(v.vx, v.vz);
    this.speed += (raw - this.speed) * ease(16, dt);
    const legs = legCount(v.mask), climbing = v.move === Move.MANTLE;
    const wall = v.move === Move.WALLRUN, roped = v.rope === Rope.ATTACHED && !v.grounded;
    const state = !v.alive ? S.dead : legs === 0 ? S.crawl : v.tow ? (v.tow > 1 ? S.slide : S.crouch) : climbing ? S.climb : v.move === Move.SLIDE ? S.slide : roped ? S.hang
      : wall ? S.ground : !v.grounded ? S.air : v.crouched || (this.ride && placeOf(v.seat) > Seat.GUNNER) ? S.crouch : S.ground;
    if (state !== this.state) { this.state = state; if (this.w[state] < 0.2) this.time[state] = 0; }
    const rate = state === S.climb || state === S.slide ? 16 : state === S.dead ? 14 : 11;
    let sum = 0;
    for (let i = 0; i < 8; i++) { this.w[i] += ((i === state ? 1 : 0) - this.w[i]) * ease(rate, dt); this.time[i] += dt; sum += this.w[i]; }

    // Landing: dip the hips and let leg IK keep the feet planted.
    if (!v.grounded) { this.wasAir = true; this.fallV = Math.max(this.fallV * 0.98, -v.vy); }
    else if (this.wasAir) { this.wasAir = false; this.landDip = clamp((this.fallV - 3) / 14, 0, 1) * 0.3; this.fallV = 0; }
    this.landDip *= Math.exp(-7 * dt);

    // Locomotion phase advances by distance covered, so feet do not slide.
    const dir = Math.atan2(lx, lz), back = Math.abs(dir) > 1.9 && !wall;
    let warp = raw > 0.4 && !wall ? (back ? wrapAngle(dir + Math.PI) : dir) : 0;
    if (wall) warp = wrapAngle(Math.atan2(v.vx, v.vz) - v.yaw) * 0.6;
    this.warp += (clamp(warp, -1.35, 1.35) - this.warp) * ease(12, dt);
    const sp = this.speed, walkW = clamp(1 - (sp - 1) / 3.2, 0, 1), sprintW = clamp((sp - 5.6) / 2.2, 0, 1), jogW = 1 - Math.max(walkW, sprintW);
    const idleW = clamp(1 - sp / 0.9, 0, 1);
    const cycle = walkW * c.walk.speed * c.walk.duration * 1.25 + jogW * c.jog.speed * c.jog.duration + sprintW * c.sprint.speed * c.sprint.duration;
    const crouchCycle = 1.9, k = this.w[S.crouch] / (this.w[S.crouch] + this.w[S.ground] + 1e-5);
    this.phase += (raw * dt * (back ? -1 : 1)) / (cycle + (crouchCycle - cycle) * k);
    this.phase -= Math.floor(this.phase);

    pose.begin();
    const T = this.time, w = this.w;
    for (let i = 0; i < 8; i++) shareW[i] = w[i] / sum;
    const g = shareW[S.ground], cr = shareW[S.crouch], crawlMove = clamp(raw, 0, 1);
    pose.add(c.idle, (T[S.ground] / c.idle.duration) % 1, g * idleW);
    pose.add(c.walk, this.phase, g * (1 - idleW) * walkW);
    pose.add(c.jog, this.phase, g * (1 - idleW) * jogW);
    pose.add(c.sprint, this.phase, g * (1 - idleW) * sprintW);
    pose.add(c.crouchIdle, (T[S.crouch] / c.crouchIdle.duration) % 1, cr * (1 - clamp(raw, 0, 1)));
    pose.add(c.crouchWalk, this.phase, cr * clamp(raw, 0, 1));
    const rise = clamp(1 - T[S.air] / 0.35, 0, 1);
    pose.add(c.jumpStart, 0.35 + T[S.air] * 0.9, shareW[S.air] * rise);
    pose.add(c.air, (T[S.air] / c.air.duration) % 1, shareW[S.air] * (1 - rise * 0.999));
    const into = clamp(T[S.slide] / 0.3, 0, 1);
    pose.add(c.slideStart, 0.35 + into * 0.6, shareW[S.slide] * (1 - into));
    pose.add(c.slide, (T[S.slide] / c.slide.duration) % 1, shareW[S.slide] * into);
    pose.add(c.hang, (T[S.hang] / c.hang.duration) % 1, shareW[S.hang]);
    pose.add(c.climb, clamp(T[S.climb] / 0.5, 0, 1), shareW[S.climb]);
    this.time[S.crawl] += dt * (crawlMove - 1);
    pose.add(c.crawl, (T[S.crawl] / c.crawl.duration) % 1, shareW[S.crawl]);
    pose.add(c.death, clamp(T[S.dead] / c.death.duration, 0, 1), shareW[S.dead]);

    // Flinch spring.
    this.hvx += (-this.hx * 190 - this.hvx * 17) * dt; this.hvz += (-this.hz * 190 - this.hvz * 17) * dt;
    this.hx += this.hvx * dt; this.hz += this.hvz * dt;

    const ride = v.alive ? this.ride : null, place = ride ? placeOf(v.seat) : -1, sits = place === Seat.DRIVER || place === Seat.PASSENGER, held = place === Seat.DRIVER || place === Seat.GUNNER;
    const armed = v.alive === 1 && onDuty(v.move) && !held && state !== S.climb && state !== S.crawl && (v.mask & (LimbBit.ARM_L | LimbBit.ARM_R)) !== 0 && this.idle?.armed !== false;
    const long = v.weapon !== 2, blade = armed ? (long ? 0.42 : 0.12) * (1 - v.sprintT * 0.6) : 0;
    const crawl = shareW[S.crawl], up = armed ? 1 : 0.3;
    const move = g * (1 - idleW) + cr;
    if (armed) { // Neutral arms under the IK, so elbows and fingers start from a sensible hold.
      pose.add(c.aim, 0, 0.9, J.clavicle_l, J.thigh_l);
      pose.add(c.aim, 0, 0.55 * (1 - v.sprintT), J.spine_02, J.clavicle_l);
    }
    pose.turn(J.pelvis, 0, this.warp * move, 0);
    const twist = -this.warp * move + blade;
    const pitch = v.alive ? v.pitch * (sits ? 0.35 : up) : 0;
    if (ride) this.sitDown(v, ride, place, sits);
    pose.turn(J.spine_01, pitch * 0.15 + this.hz * 0.4, twist * 0.34, -this.hx * 0.4);
    pose.turn(J.spine_02, pitch * 0.25 + this.hz * 0.5, twist * 0.33, -this.hx * 0.5);
    pose.turn(J.spine_03, pitch * 0.3 + this.hz * 0.4, twist * 0.33, -this.hx * 0.4);
    pose.turn(J.neck_01, pitch * 0.2, -blade, 0);
    // Out of cover the spine bends over the stepping leg; ducked, everything folds under a metre.
    if (v.lean && v.peek) { const b = -v.lean * 0.2 * v.peek; pose.turn(J.spine_01, 0, 0, b); pose.turn(J.spine_02, 0, 0, b); pose.turn(J.spine_03, 0, 0, b * 0.6); pose.turn(J.neck_01, 0, 0, -b * 1.4); }
    this.tuck += ((v.cover === 1 && v.crouched && !v.peek ? 1 : 0) - this.tuck) * ease(14, dt);
    if (hidden > 0.01) {
      // Weight back on the wall, chest open to the way it will come out, head round to look; at an edge the head cranes out a little.
      const edge = v.cover === 2 ? clamp(-v.lean / COVER.tuck, -1, 1) : 0, turn = this.glance;
      pose.turn(J.spine_01, -0.07 * hidden, turn * 0.1, 0); pose.turn(J.spine_02, -0.05 * hidden, turn * 0.12, 0); pose.turn(J.spine_03, 0, turn * 0.13, 0);
      pose.turn(J.neck_01, 0.05 * hidden, turn * 0.25, -edge * v.cside * 0.05); pose.turn(J.Head, 0, turn * 0.3, -edge * 0.12 * hidden);
    }
    if (this.tuck > 0.01) { pose.turn(J.spine_01, 0.25 * this.tuck, 0, 0); pose.turn(J.neck_01, -0.2 * this.tuck, 0, 0); }
    if (armed && long && v.ads > 0.01) pose.turn(J.Head, 0.06 * v.ads, 0, -0.16 * v.ads);
    if (crawl > 0.01) pose.pelvis[1] += (0.2 - pose.pelvis[1]) * crawl;
    if (legs === 1 && state === S.ground) pose.pelvis[1] += (Math.abs(Math.sin(this.phase * Math.PI * 2)) * 0.07 - 0.02) * clamp(raw, 0, 1);

    this.idle?.before(pose);
    pose.solve();
    // Keep the feet where the clip put them while the hips dip or a kick shifts the weight.
    this.kickT += dt;
    const kicking = this.kickT < 0.5, dip = this.landDip * (state === S.ground ? 1 : state === S.crouch ? 0.35 : 0) + 0.12 * this.tuck;
    if ((dip > 0.004 || kicking) && legs > 0 && v.alive && !ride) this.legs(v, dip, kicking);
    if (ride && sits) this.feet(v, ride, place);

    // Whole-body roll: lean off the wall, or swing under the rope.
    let roll = 0;
    if (wall) { const nx = Math.sin(v.wallYaw), nz = Math.cos(v.wallYaw); roll = -(nx * cos - nz * sin) * 0.34; }
    // Leaning into the swing at the end of the line.
    else if (v.tow === 1) { const x = v.rx - v.x, z = v.rz - v.z, l = Math.hypot(x, z) || 1; roll = clamp(-((x * cos - z * sin) / l) * 0.4, -0.4, 0.4); }
    else if (state === S.ground) roll = -clamp(lx * 0.012, -0.08, 0.08);
    this.roll += (roll - this.roll) * ease(9, dt);
    const root = this.skin.root;
    const step = v.lean * LEAN * 0.45;
    root.position.set(v.x - v.cnz * step, v.y, v.z + v.cnx * step);
    this.haul += ((v.tow === 1 ? 1 : 0) - this.haul) * ease(8, dt);
    qEuler(tmpQ, this.haul > 0.01 ? -0.3 * this.haul : state === S.hang ? clamp(lz * 0.03, -0.35, 0.35) : 0, v.yaw, this.roll);
    root.rotationQuaternion!.set(tmpQ[0], tmpQ[1], tmpQ[2], tmpQ[3]);
    if (ride) this.seat(v, ride, place, sits);

    this.gun.shot += dt;
    const grip = v.alive ? this.grip : null, useLeft = (v.rope !== Rope.IDLE || !!grip) && (v.mask & LimbBit.ARM_L) !== 0;
    if (!v.alive && this.hadGun) this.gun.fall(dt, v.weapon);
    else {
      this.gun.held();
      this.gun.show(v.weapon, armed);
      this.gun.follow(v, dt);
      if (armed) this.holdGun(v, long, useLeft, hidden);
      if (v.alive) this.hadGun = armed;
    }
    if (ride && held) this.grab(v, ride, place, dt);
    if (useLeft && grip) this.reachGrip(v, grip, sin, cos); else if (useLeft && v.alive) this.reachRope(v, sin, cos);
    this.act(v, dt);
    this.idle?.after(pose);
    if (this.rag) {
      this.rag.update(dt, v.x, v.y, v.z);
      this.rag.write(pose, tmpQ4(root.rotationQuaternion!), root.position.x, root.position.y, root.position.z);
      if (this.rag.asleep) this.ragFrozen = true;
    }
    if (v.move === Move.HEAD || v.move === Move.CARRIED || v.mask === LimbBit.HEAD) this.loosely(v, raw, dt);
    this.skin.paint(v);
    const shown = v.mask & this.shownMask & ~this.veil;
    this.launcher?.update(pose, (shown & LimbBit.ARM_L) !== 0);
    this.gear.update(v, pose, shown);
    this.skin.setMask(shown);
    this.skin.upload();
    if (this.xray) {
      const showXray = this.hostile && v.alive === 1 && shown !== 0 && outlineState.on && settings.graphics === 'high';
      if (showXray && this.xrayMask !== shown) { this.xrayMask = shown; cut(this.xray, this.skin.data, shown); }
      if (this.xray.isEnabled() !== showXray) this.xray.setEnabled(showXray);
    }
  }

  /** Where the aim points as seen by a body that leans with its truck. */
  private toBody(v: View): void { const q = this.skin.root.rotationQuaternion!; qEuler(tmpQ, v.pitch, v.yaw, 0); seatQ[0] = -q.x; seatQ[1] = -q.y; seatQ[2] = -q.z; seatQ[3] = q.w; qMul(aimQ, 0, seatQ, 0, tmpQ, 0); }
  /** Before the pose is solved: hips down on the cushion, back against the rest, the chest turned to where the eyes go. */
  private sitDown(v: View, r: Riding, place: number, sits: boolean): void {
    const { pose } = this.skin, { J } = pose;
    if (place === Seat.GUNNER) { pose.turn(J.spine_01, 0.1, 0, 0); pose.turn(J.spine_02, 0.1, 0, 0); return; }
    if (!sits) return;
    const drives = place === Seat.DRIVER, rel = clamp(wrapAngle(v.yaw - r.yaw), -2.2, 2.2), chest = drives ? clamp(rel * 0.12, -0.2, 0.2) : clamp(rel, -1.9, 1.9);
    pose.pelvis[0] = 0; pose.pelvis[1] = SEAT_AT.y; pose.pelvis[2] = SEAT_AT.z;
    pose.turn(J.pelvis, -0.2, drives ? 0 : chest * 0.15, 0);
    pose.turn(J.spine_01, 0.02, chest * 0.27, 0); pose.turn(J.spine_02, 0.04, chest * 0.29, 0); pose.turn(J.spine_03, 0.06, chest * 0.29, 0);
    pose.turn(J.neck_01, 0.05, (rel - chest) * 0.4, 0); pose.turn(J.Head, 0.03 + (drives ? v.pitch * 0.5 : 0), clamp((rel - chest) * 0.6, -1, 1), 0);
  }
  /** On the pedals, or flat on the floor in front of the seat. */
  private feet(v: View, r: Riding, place: number): void {
    const { pose } = this.skin, { J } = pose, drives = place === Seat.DRIVER, down = drives ? smooth(1 - r.lever / 0.35) : 0, right = drives ? r.brake : 0, K = TRUCK_SCALE;
    const lx = (drives ? -0.17 + 0.03 * down : -0.13) * K, lz = (0.58 + 0.02 * down) * K, rx = (drives ? 0.15 - 0.14 * right : 0.13) * K, rz = (drives ? 0.6 + 0.03 * Math.max(r.gas, right) : 0.56) * K;
    if (v.mask & LimbBit.LEG_L) pose.reach(J.thigh_l, J.calf_l, J.foot_l, J.thigh_r, lx, 0.56 * K + 0.03 * down, lz, -0.12, 1, 0.3, null);
    if (v.mask & LimbBit.LEG_R) pose.reach(J.thigh_r, J.calf_r, J.foot_r, pose.n, rx, 0.56 * K, rz, 0.12, 1, 0.3, null);
  }
  /** Stand the body on its seat: it leans and rolls with the truck. */
  private seat(v: View, r: Riding, place: number, sits: boolean): void {
    const root = this.skin.root, a = r.axes, p = PLACES[place], h = sits ? p.y - MODEL_Y : p.eye, q = r.q, y = sits ? 0 : wrapAngle(v.yaw - Math.atan2(a[6], a[8]));
    root.position.set(v.x - a[3] * h, v.y + p.eye - a[4] * h, v.z - a[5] * h);
    qEuler(tmpQ, 0, y, 0); seatQ[0] = q.x; seatQ[1] = q.y; seatQ[2] = q.z; seatQ[3] = q.w; qMul(aimQ, 0, seatQ, 0, tmpQ, 0);
    root.rotationQuaternion!.set(aimQ[0], aimQ[1], aimQ[2], aimQ[3]);
  }
  /** Where on the rim each hand is, clockwise from the top; it lets go and takes hold again as the wheel goes round. */
  private readonly rim = [-1.2, 1.2];
  /** The driver's hands on wheel and lever, the gunner's on the grips. */
  private grab(v: View, r: Riding, place: number, dt: number): void {
    const { pose } = this.skin, { J } = pose, arm = (side: number, x: number, y: number, z: number, palm: number[], fingers: number[], px: number, py: number, pz: number): void => {
      if (!(v.mask & (side > 0 ? LimbBit.ARM_R : LimbBit.ARM_L))) return;
      qHand(tmpQ, side, palm, fingers);
      pose.reach(side > 0 ? J.upperarm_r : J.upperarm_l, side > 0 ? J.lowerarm_r : J.lowerarm_l, side > 0 ? J.hand_r : J.hand_l, side > 0 ? J.thigh_l : J.clavicle_r, x, y, z, px, py, pz, tmpQ);
    };
    if (place === Seat.GUNNER) {
      this.toBody(v);
      for (const side of [-1, 1]) {
        qRot(c3, 0, aimQ, 0, side * 0.062, 0.075, -0.415);
        qRot(dir3, 0, aimQ, 0, side * 0.1, 0.25, 1); qRot(grip3, 0, aimQ, 0, -side, 0, 0);
        arm(side, c3[0], c3[1] + GUN_Y - (PLACES[place].y - MODEL_Y - PLACES[place].eye), c3[2] + BEHIND, [grip3[0], grip3[1], grip3[2]], [dir3[0], dir3[1], dir3[2]], side * 0.9, -0.7, -0.3);
      }
      return;
    }
    const lift = r.lever < 0.55 ? smooth(r.lever / 0.12) * (1 - smooth((r.lever - 0.36) / 0.19)) : 0, sin = Math.sin(TILT), cos = Math.cos(TILT);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1, span = 1.3, slip = ((r.wheel + span / 2) % span + span) % span - span / 2, to = side * 1.2 + (Math.abs(r.wheel) < span / 2 ? r.wheel : slip);
      this.rim[i] += (to - this.rim[i]) * ease(Math.abs(to - this.rim[i]) > 0.35 ? 13 : 40, dt);
      const a = this.rim[i], x = Math.sin(a), y = Math.cos(a), R = 0.2 * TRUCK_SCALE, K = TRUCK_SCALE;
      // The wrist lies behind and outside the rim, the fingers close over it from the front.
      let hx = x * (R + 0.012), hy = WHEEL_AT.y + y * (R + 0.012) * cos + 0.068 * sin, hz = WHEEL_AT.z + y * (R + 0.012) * sin - 0.068 * cos;
      let palm = [-x, -y * cos, -y * sin], fingers = [side * -0.12, 0.35 - sin * 0.9, cos];
      if (i && lift > 0.01) { const k = lift; hx += (0.36 * K - hx) * k; hy += (1.03 * K - hy) * k + Math.sin(k * Math.PI) * 0.04; hz += (0.42 * K - hz) * k; palm = [palm[0] * (1 - k) - 0.2 * k, palm[1] * (1 - k) - k, palm[2] * (1 - k) + 0.2 * k]; fingers = [fingers[0] * (1 - k), fingers[1] * (1 - k) - 0.45 * k, fingers[2]]; }
      arm(side, hx, hy, hz, palm, fingers, side * 0.75, -1, -0.15);
    }
  }

  /** 1 high five, 2 salute, 3 wave, 4 shrug; and how long it has run. */
  private sign = 0; private signT = 9;
  gesture(n: number): void { this.sign = n; this.signT = 0; }
  /** A gesture borrows the arms for a moment. */
  private act(v: View, dt: number): void {
    this.signT += dt;
    if (this.signT > 1.7 || !v.alive) return;
    const { pose } = this.skin, { J, wp } = pose, u = smooth(this.signT / 0.25) * (1 - smooth((this.signT - 1.35) / 0.35)), h = J.Head * 3, w = Math.sin(this.signT * 11) * 0.09;
    const arm = (side: number, x: number, y: number, z: number, palm: number[], fingers: number[]) => {
      if (!(v.mask & (side > 0 ? LimbBit.ARM_R : LimbBit.ARM_L))) return;
      const up = side > 0 ? J.upperarm_r : J.upperarm_l, low = side > 0 ? J.lowerarm_r : J.lowerarm_l, end = side > 0 ? J.hand_r : J.hand_l, e = end * 3;
      qHand(tmpQ, side, palm, fingers);
      pose.reach(up, low, end, side > 0 ? J.thigh_l : J.clavicle_r, wp[e] + (x - wp[e]) * u, wp[e + 1] + (y - wp[e + 1]) * u, wp[e + 2] + (z - wp[e + 2]) * u, side, -0.6, -0.2, tmpQ);
    };
    if (this.sign === 1) arm(1, wp[h] + 0.22, wp[h + 1] + 0.16, wp[h + 2] + 0.34, [0, 0, 1], [0, 1, 0]);
    else if (this.sign === 2) arm(1, wp[h] + 0.13, wp[h + 1] + 0.12, wp[h + 2] + 0.07, [0, -1, 0.3], [-1, 0.35, 0.2]);
    else if (this.sign === 3) arm(-1, wp[h] - 0.36 + w, wp[h + 1] + 0.2, wp[h + 2] + 0.08, [0, 0, 1], [w * 3, 1, 0]);
    else { arm(1, wp[h] + 0.5, wp[h + 1] - 0.4, wp[h + 2] + 0.22, [0, 1, 0], [0.9, 0.1, 0.4]); arm(-1, wp[h] - 0.5, wp[h + 1] - 0.4, wp[h + 2] + 0.22, [0, 1, 0], [-0.9, 0.1, 0.4]); }
  }

  private tumble = 0;
  /** A head rolls about its own middle; a body on somebody's shoulders hangs across them. */
  private loosely(v: View, raw: number, dt: number): void {
    const { pose, root } = this.skin, head = v.mask === LimbBit.HEAD, j = pose.J[head ? 'Head' : 'pelvis'] * 3, q = root.rotationQuaternion!;
    if (head) {
      // Rolling shows; standing still, it rights itself to look where its owner looks.
      this.tumble = raw > 0.3 && v.move === Move.HEAD ? this.tumble + (raw * dt) / 0.13 : wrapAngle(this.tumble) * (1 - ease(6, dt));
      qEuler(tmpQ, this.tumble, raw > 0.3 && v.move === Move.HEAD ? Math.atan2(v.vx, v.vz) : v.yaw, 0);
    } else qEuler(tmpQ, 0.25, v.yaw, 1.5);
    q.set(tmpQ[0], tmpQ[1], tmpQ[2], tmpQ[3]);
    qRot(c3, 0, tmpQ, 0, pose.wp[j], pose.wp[j + 1] + (head ? 0.09 : 0), pose.wp[j + 2]);
    root.position.set(v.x - c3[0], v.y + (head ? 0.14 : 0.16) - c3[1], v.z - c3[2]);
  }

  private legs(v: View, dip: number, kicking: boolean): void {
    const { pose } = this.skin, { J, wp } = pose, f = this.footGoal;
    for (let k = 0; k < 3; k++) { f[k] = wp[J.foot_l * 3 + k]; f[3 + k] = wp[J.foot_r * 3 + k]; }
    pose.pelvis[1] -= dip;
    pose.solve();
    const u = this.kickT / 0.5, out = kicking ? smooth(u / 0.3) - smooth((u - 0.45) / 0.55) : 0;
    const right = (v.mask & LimbBit.LEG_R) !== 0;
    if (kicking) {
      const o = right ? 3 : 0;
      f[o] += (0.02 - f[o]) * out; f[o + 1] += (1.0 - f[o + 1]) * out; f[o + 2] += (0.86 - f[o + 2]) * out;
    }
    pose.reach(J.thigh_l, J.calf_l, J.foot_l, J.thigh_r, f[0], f[1], f[2], -0.1, 0.1, 1, null);
    pose.reach(J.thigh_r, J.calf_r, J.foot_r, pose.n, f[3], f[4], f[5], 0.1, 0.1, 1, null);
  }

  private holdGun(v: View, long: boolean, useLeft: boolean, hidden: number): void {
    const { pose } = this.skin, { J, wp } = pose, at = this.gun.at;
    // Shoulder pocket for long guns, arms out in front of the neck for the pistol.
    const sh = J.upperarm_r * 3, nk = J.neck_01 * 3;
    let ox: number, oy: number, oz: number;
    if (long) { ox = wp[sh] - 0.055; oy = wp[sh + 1] + 0.02 + v.ads * 0.045; oz = wp[sh + 2] + 0.075; setHold(scratch(-at.stock[0], -at.stock[1], -at.stock[2])); }
    else { ox = wp[nk] + 0.03; oy = wp[nk + 1] - 0.02 + v.ads * 0.06; oz = wp[nk + 2]; setHold(scratch(0.02, -0.02, 0.44)); }
    const kick = Math.exp(-this.gun.shot * 16);
    h0.z -= 0.035 * kick; h0.pitch -= 0.05 * kick;
    if (v.sprintT > 0) mixHold(h0, long ? CARRY_LONG : CARRY_PISTOL, smooth(v.sprintT));
    // Behind cover the muzzle points up, close to the chest.
    if (hidden > 0.01 && !v.act) mixHold(h0, long ? READY_LONG : READY_PISTOL, smooth(hidden));
    this.gun.lean(h0);
    h0.y -= 0.07 * this.gun.work;
    if (v.switchT > 0) { const t = 1 - Math.abs(v.switchT / GUN.switchTime - 0.5) * 2; mixHold(h0, scratch(0.02, -0.4, 0.16, 1, -0.4, 0), smooth(t)); }
    if (useLeft) mixHold(h0, scratch(0.02, -0.3, 0.2, 0.5, 0.15, 0), 0.8);
    if (this.ride && v.alive) this.toBody(v); else qEuler(aimQ, v.pitch, 0, 0);
    this.gun.apply(pose, h0, aimQ, ox, oy, oz, v, useLeft);
  }

  /** The arm on the grapple points along the line. */
  /** Holding its end of something heavy, at arm's length by the hip. */
  private reachGrip(v: View, g: { x: number; y: number; z: number }, sin: number, cos: number): void {
    const { pose } = this.skin, { J, wp } = pose, u = J.upperarm_l * 3, wx = g.x - v.x, wz = g.z - v.z;
    let x = wx * cos - wz * sin - wp[u], y = g.y - v.y - wp[u + 1], z = wz * cos + wx * sin - wp[u + 2];
    const l = Math.hypot(x, y, z) || 1, k = Math.min(1, 0.55 / l);
    x *= k; y *= k; z *= k;
    dir3[0] = 0; dir3[1] = -1; dir3[2] = 0.15;
    qHand(tmpQ, -1, ROPE_PALM, dir3);
    pose.reach(J.upperarm_l, J.lowerarm_l, J.hand_l, J.clavicle_r, wp[u] + x, wp[u + 1] + y, wp[u + 2] + z, -1, -0.2, -0.5, tmpQ);
  }
  private reachRope(v: View, sin: number, cos: number): void {
    const { pose } = this.skin, { J, wp } = pose, u = J.upperarm_l * 3;
    const wx = v.rx - v.x, wy = v.ry - v.y - wp[u + 1], wz = v.rz - v.z, l = Math.hypot(wx, wy, wz) || 1;
    const x = (wx * cos - wz * sin) / l, y = wy / l, z = (wz * cos + wx * sin) / l;
    dir3[0] = x; dir3[1] = y; dir3[2] = z;
    qHand(tmpQ, -1, ROPE_PALM, dir3);
    pose.reach(J.upperarm_l, J.lowerarm_l, J.hand_l, J.clavicle_r, wp[u] + x * 0.52, wp[u + 1] + y * 0.52, wp[u + 2] + z * 0.52, -1, -0.4, -0.3, tmpQ);
  }
  /** World position of a joint. */
  joint(name: string, out: { x: number; y: number; z: number }): void {
    const { pose, root } = this.skin, j = pose.J[name] * 3, m = root.computeWorldMatrix(true).m, p = pose.wp;
    out.x = p[j] * m[0] + p[j + 1] * m[4] + p[j + 2] * m[8] + m[12];
    out.y = p[j] * m[1] + p[j + 1] * m[5] + p[j + 2] * m[9] + m[13];
    out.z = p[j] * m[2] + p[j + 1] * m[6] + p[j + 2] * m[10] + m[14];
  }

  /** Bake one part, as it is posed right now, into a free mesh centred on itself. */
  bake(bit: number, stage: Stage): Mesh {
    const { d, colors } = this.skin.finest(), [start, count] = d.ranges[bitIndex(bit)], M = new Float32Array((this.skin.pose.n + 1) * 16);
    this.skin.pose.write(M);
    const root = this.skin.root.computeWorldMatrix(true).m, map = new Map<number, number>();
    const P: number[] = [], N: number[] = [], C: number[] = [], I: number[] = [], c = [0, 0, 0];
    for (let i = start; i < start + count; i++) {
      const s = d.indices[i];
      let t = map.get(s);
      if (t === undefined) {
        t = P.length / 3;
        map.set(s, t);
        const p = [0, 0, 0], n = [0, 0, 0];
        for (let k = 0; k < 4; k++) {
          const w = d.weights![s * 4 + k], m = d.joints![s * 4 + k] * 16;
          if (!w) continue;
          for (let a = 0; a < 3; a++) {
            p[a] += w * (d.positions[s * 3] * M[m + a] + d.positions[s * 3 + 1] * M[m + 4 + a] + d.positions[s * 3 + 2] * M[m + 8 + a] + M[m + 12 + a]);
            n[a] += w * (d.normals[s * 3] * M[m + a] + d.normals[s * 3 + 1] * M[m + 4 + a] + d.normals[s * 3 + 2] * M[m + 8 + a]);
          }
        }
        for (let a = 0; a < 3; a++) {
          const q = p[0] * root[a] + p[1] * root[4 + a] + p[2] * root[8 + a] + root[12 + a];
          P.push(q);
          c[a] += q;
          N.push(n[0] * root[a] + n[1] * root[4 + a] + n[2] * root[8 + a]);
        }
        C.push(colors[s * 4], colors[s * 4 + 1], colors[s * 4 + 2], colors[s * 4 + 3]);
      }
      I.push(t);
    }
    const nv = P.length / 3;
    for (let a = 0; a < 3; a++) c[a] /= nv;
    for (let i = 0; i < P.length; i++) P[i] -= c[i % 3];
    const mesh = toMesh(`loose-${bit}`, stage.scene, P, N, C, I);
    mesh.material = this.human ? stage.bloody : finishes(stage).wet;
    mesh.receiveShadows = true;
    mesh.position.set(c[0], c[1], c[2]);
    mesh.rotationQuaternion = Quaternion.Identity();
    // Every shadow is a second draw: small plates go without.
    if (!isPlate(bit)) stage.shadows.addShadowCaster(mesh, false);
    return mesh;
  }
}
const STUMP: Record<number, [string, string]> = {
  [LimbBit.HEAD]: ['neck_01', 'Head'], [LimbBit.ARM_L]: ['upperarm_l', 'lowerarm_l'], [LimbBit.ARM_R]: ['upperarm_r', 'lowerarm_r'], [LimbBit.LEG_L]: ['thigh_l', 'calf_l'], [LimbBit.LEG_R]: ['thigh_r', 'calf_r'],
};
// High-ready: barrel up, stock low against the chest, muzzle clear of friends.
/** High ready: in cover. */
const READY_LONG = hold(-0.1, -0.2, 0.17, -1.1, 0.25, -0.1), READY_PISTOL = hold(-0.03, -0.1, 0.22, -1.15, 0.1, 0);
const CARRY_LONG = hold(-0.13, -0.14, 0.14, -1.02, 0.12, -0.12), CARRY_PISTOL = hold(-0.02, -0.12, 0.24, -0.95, 0.05, 0);

// ---------------------------------------------------------------- first person

/** Eye position in the arms' model space. */
const EYE = [0, 1.64, 0.12];
/** Hip, aimed eye distance from the rear sight, and sprint holds, per kind of gun. */
const FP = {
  rifle: { hip: hold(0.115, -0.2, 0.36, 0, 0, 0), run: hold(0.12, -0.31, 0.3, -0.86, -0.1, 0.12), push: 0.24 },
  pump: { hip: hold(0.115, -0.175, 0.35, 0, 0, 0), run: hold(0.12, -0.3, 0.3, -0.86, -0.1, 0.12), push: 0.32 },
  pistol: { hip: hold(0.09, -0.155, 0.43, 0, -0.03, 0), run: hold(0.07, -0.18, 0.34, -0.85, -0.08, 0.05), push: 0.05 },
};
/** Eye to sight: arms out for a pistol, close behind a scope, otherwise where the stock puts the head. */
const reliefOf = (d: WeaponDef, at: GunPoints): number => (d.key === 'pistol' ? 0.44 : d.zoom < 0.6 ? 0.075 : clamp(at.sight[2] - at.stock[2] - 0.2, 0.17, 0.21));

/** First-person arms and gun, drawn over the world. */
export class Arms {
  readonly skin: Skin;
  readonly gun: GunRig;
  readonly launcher: Launcher;
  /** On the launcher: how far the winch has rested, and the spear. */
  private readonly gauges: { bar: Mesh; tint: StandardMaterial; full: number }[];
  private readonly aimClip: Clip;
  private swayX = 0; private swayY = 0; private bob = 0; private low = 0; private one = 0; private lastYaw = 0; private lastPitch = 0; private fall = 0;
  private kickZ = 0; private kickP = 0; private kickR = 0;

  constructor(models: Models, kind: number) {
    this.skin = new Skin(models, 'arms', kind, 1);
    this.skin.mesh.layerMask = 0x2;
    this.gun = new GunRig(models, 'fpgun', this.skin.root, 1, true);
    this.launcher = new Launcher(models, 'fplauncher', this.skin.root, 1);
    this.launcher.mesh.layerMask = 0x2;
    this.gauges = [0, 1].map((i) => {
      const bar = models.copy(models.light, `gauge${i}`, this.launcher.mesh), tint = models.stage.ember.clone(`gauge${i}`);
      const box = this.launcher.mesh.getBoundingInfo().boundingBox;
      bar.material = tint; bar.renderingGroupId = 1; bar.layerMask = 0x2; bar.receiveShadows = false;
      bar.position.set(i ? -0.012 : 0.004, box.maximum.y + 0.002, box.minimum.z + 0.02);
      return { bar, tint, full: (box.maximum.z - box.minimum.z) * (i ? 0.22 : 0.44) };
    });
    this.aimClip = models.assets.rig.clips.aim;
  }
  get meshes(): Mesh[] { return [this.skin.mesh, ...this.gun.all, ...this.gun.glass, this.launcher.mesh]; }
  setVisible(on: boolean): void { this.skin.root.setEnabled(on); }
  shoot(): void {
    const d = this.gun.def, k = d.kickP * 1000, one = 1 / Math.sqrt(d.pellets);
    this.kickZ += clamp(0.012 + k * 0.0013, 0.015, 0.07); this.kickP += clamp((d.key === 'pistol' ? 0.03 : 0.008) + k * 0.0018, 0.012, 0.1);
    this.kickR += (Math.random() - 0.42) * (0.05 + (1 - one) * 0.1); this.gun.shot = 0;
  }
  equip(l: Loadout): void { this.gun.equip(l); }
  /** One hand is on something heavy. */
  hauls = false;

  /** Follow the camera transform (position plus yaw, pitch, roll) and pose the hands. */
  update(v: View, cam: { x: number; y: number; z: number; yaw: number; pitch: number; roll: number }, dt: number, winch = 1, spear = 1): void {
    for (let i = 0; i < 2; i++) {
      const k = i ? spear : winch, g = this.gauges[i], busy = k < 1;
      g.bar.scaling.z = Math.max(0.02, k) * g.full;
      g.tint.emissiveColor.copyFromFloats(busy ? 1 : 0.25, busy ? 0.45 : 0.75, busy ? 0.06 : 0.35);
    }
    const { pose } = this.skin, { J } = pose, f = FP[this.gun.load!.guns[v.weapon].key], root = this.skin.root;
    const aim = smooth(v.ads), loose = 1 - aim * 0.9;
    // The gun lags the view a little, bobs with steps, and drops when falling.
    const dy = wrapAngle(cam.yaw - this.lastYaw), dp = cam.pitch - this.lastPitch;
    this.lastYaw = cam.yaw; this.lastPitch = cam.pitch;
    this.swayX += (clamp(-dy * 1.1, -0.06, 0.06) - this.swayX) * ease(12, dt);
    this.swayY += (clamp(dp * 1.1, -0.06, 0.06) - this.swayY) * ease(12, dt);
    const speed = v.grounded || v.move === Move.WALLRUN ? Math.hypot(v.vx, v.vz) : 0;
    if (v.move !== Move.SLIDE) this.bob += speed * dt * 1.55;
    const amp = clamp(speed / 8, 0, 1) * loose, run = smooth(v.sprintT);
    this.fall += (clamp(-v.vy * 0.006, -0.035, 0.05) * (v.grounded ? 0 : 1) - this.fall) * ease(8, dt);
    // One-handed while roped: canted and a little lower, but up and ready to fire.
    const oneHand = (v.rope !== Rope.IDLE || this.hauls) && (v.mask & LimbBit.ARM_R) !== 0;
    const busy = (v.rope !== Rope.IDLE && !oneHand) || v.move === Move.MANTLE || !v.alive ? 1 : 0;
    this.one += ((oneHand ? 1 : 0) - this.one) * ease(16, dt);
    this.low += (busy - this.low) * ease(14, dt);
    this.kickZ *= Math.exp(-17 * dt); this.kickP *= Math.exp(-14 * dt); this.kickR *= Math.exp(-13 * dt);
    this.gun.shot += dt;

    const armed = (v.mask & (LimbBit.ARM_L | LimbBit.ARM_R)) !== 0;
    this.gun.show(v.weapon, armed && v.alive === 1);
    const at = this.gun.at;
    setHold(f.hip);
    mixHold(h0, f.run, run);
    if (v.move === Move.SLIDE) mixHold(h0, scratch(f.hip.x - 0.01, f.hip.y - 0.02, f.hip.z, 0, 0, 0.3), 1 - aim);
    if (v.move === Move.WALLRUN) h0.roll += v.wsgn * -0.12 * loose;
    this.gun.follow(v, dt);
    this.gun.lean(h0);
    if (v.switchT > 0) mixHold(h0, scratch(f.hip.x, f.hip.y - 0.36, f.hip.z - 0.1, 0.9, -0.3, 0), smooth(1 - Math.abs(v.switchT / GUN.switchTime - 0.5) * 2));
    if (this.one > 0.01) mixHold(h0, scratch(f.hip.x + 0.035, f.hip.y - 0.035, f.hip.z - 0.03, 0.02, 0.05, 0.38), this.one);
    if (this.low > 0.01) mixHold(h0, scratch(f.hip.x + 0.05, f.hip.y - 0.2, f.hip.z - 0.04, 0.55, 0.2, 0.2), this.low);
    // Aiming puts the sight line exactly on the view axis.
    mixHold(h0, scratch(-at.sight[0], -at.sight[1], reliefOf(this.gun.def, at) - at.sight[2]), aim);
    const s = Math.sin(this.bob), c2 = Math.cos(this.bob * 2);
    h0.x += this.swayX * 0.5 * loose + s * 0.011 * amp * (1 + run); h0.y += this.swayY * 0.45 * loose + c2 * 0.007 * amp * (1 + run) + this.fall * loose;
    h0.yaw += this.swayX * 0.9 * loose; h0.pitch += -this.swayY * 0.7 * loose + s * 0.02 * amp * run; h0.roll += this.swayX * loose;
    h0.roll += this.kickR * (1 - aim * 0.6); h0.z -= this.kickZ; h0.pitch -= this.kickP * (1 - aim * 0.75); h0.y += this.kickP * 0.05 * (1 - aim);

    pose.rest();
    pose.add(this.aimClip, 0, 1, J.clavicle_l, J.thigh_l);
    pose.turn(J.spine_03, 0, v.weapon === 2 ? 0 : 0.3 * (1 - run * 0.6), 0);
    pose.solve();
    // Bring the shoulders forward so both hands reach; the stumps stay behind the camera.
    for (let j = J.clavicle_l; j < J.thigh_l; j++) { pose.wp[j * 3 + 2] += f.push; pose.wp[j * 3 + 1] -= 0.05; }
    aimQ[0] = aimQ[1] = aimQ[2] = 0; aimQ[3] = 1;
    const spare = v.rope !== Rope.IDLE || this.hauls;
    if (armed) this.gun.apply(pose, h0, aimQ, EYE[0], EYE[1], EYE[2], v, spare);
    if ((spare || v.move === Move.MANTLE) && v.mask & LimbBit.ARM_L) this.offHand(v, cam);

    this.launcher.update(pose, v.alive === 1 && (v.mask & LimbBit.ARM_L) !== 0);
    qEuler(tmpQ, cam.pitch, cam.yaw, cam.roll);
    root.rotationQuaternion!.set(tmpQ[0], tmpQ[1], tmpQ[2], tmpQ[3]);
    qRot(a3, 0, tmpQ, 0, EYE[0], EYE[1], EYE[2]);
    root.position.set(cam.x - a3[0], cam.y - a3[1], cam.z - a3[2]);
    const arms = LimbBit.ARM_L | LimbBit.ARM_R | LimbBit.PLATE_ARM_L | LimbBit.PLATE_ARM_R;
    this.skin.setMask(v.alive ? v.mask & arms : 0);
    this.skin.upload();
  }
  /** Left hand along the rope, or onto the ledge while climbing. */
  private offHand(v: View, cam: { x: number; y: number; z: number; yaw: number; pitch: number; roll: number }): void {
    const { pose } = this.skin, { J, wp } = pose, u = J.upperarm_l * 3;
    let x = -0.1, y = -0.12, z = 0.9;
    if (v.rope !== Rope.IDLE) {
      const wx = v.rx - cam.x, wy = v.ry - cam.y, wz = v.rz - cam.z, l = Math.hypot(wx, wy, wz) || 1;
      qEuler(tmpQ, cam.pitch, cam.yaw, cam.roll);
      tmpQ[0] *= -1; tmpQ[1] *= -1; tmpQ[2] *= -1;
      qRot(a3, 0, tmpQ, 0, wx / l, wy / l, wz / l);
      x = a3[0]; y = a3[1]; z = Math.max(0.25, a3[2]);
    } else if (this.hauls) { x = -0.5; y = -0.95; z = 0.35; }
    dir3[0] = x; dir3[1] = y + 0.15; dir3[2] = z;
    qHand(tmpQ, -1, ROPE_PALM_FP, dir3);
    const gx = EYE[0] - 0.16 + x * 0.42, gy = EYE[1] - 0.2 + y * 0.42, gz = EYE[2] + 0.05 + z * 0.42;
    pose.reach(J.upperarm_l, J.lowerarm_l, J.hand_l, J.clavicle_r, gx, gy, gz, -0.8, -0.8, wp[u] * 0, tmpQ);
  }
}
