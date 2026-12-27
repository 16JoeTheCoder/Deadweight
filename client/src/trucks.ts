// Trucks as seen and heard: stands each model where the session says, turns what turns, and gives riders the pose of their seat.
import { Fault } from '@shared/fault-kinds';
import { Skids } from './skids';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Frustum } from '@babylonjs/core/Maths/math.frustum';
import { Matrix, Quaternion, TmpVectors as Tmp, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Move, placeOf, truckOf } from '@shared/contracts';
import { Spear } from '@shared/harpoon';
import { clamp, lerp, wrapAngle } from '@shared/math';
import { TRUCK_POSE as P, type ClientSession, type TruckView, type View } from '@shared/net';
import { CRADLE, DOCK_SEAT, HULK, LEDGE, Gear, HANG, MODEL_Y, MODEL_Z, PLACES, Pane, PartBit, Seat, TRUCK, TRUCK_SCALE, newAxes, onTruck } from '@shared/truck';
import type { Sound } from './audio';
import { emitFaultWarningFx, emitShockCageBurstFx } from './bonnet-fx';
import { CrumpleCage, DebrisPanels } from './crumple';
import { Dash, type Reading } from './dash';
import { Cell, type Effects } from './fx';
import { Hulks } from './hulk';
import { buildPickup, type Pickup } from './pickup';
import { TruckRig } from './rig';
import { LightPriority, movingLights } from './moving-lights';
import { air } from './scenery-material';
import { newCrewParams } from './crew-modules';
import { socketAt, socketSpot } from '@shared/socket';
import { Mount, Up } from '@shared/upgrades';
import { BARREL, PIVOT, hasThumper } from '@shared/thumper';
import type { Stage } from './stage';
import type { ModulePreview, ModuleSyncParams } from './truck-modules';
import { makeRng } from '@shared/gen/kit';

/** How somebody sits: the truck's axes, which way the seat faces, and what the driver's limbs hold on to. */
export interface Riding {
  axes: Float64Array; q: Quaternion; yaw: number; place: number;
  /** The wheel in the hands (radians), pedals (0 to 1), and seconds since the lever was last moved. */
  wheel: number; gas: number; brake: number; lever: number;
}
/** What the wheel in the cab turns for one radian at the road. */
const RATIO = 4.6;
/** Where the gate of the lever is for each gear: sideways and ahead, radians. */
const GATE: Record<number, [number, number]> = { [Gear.R]: [-0.3, 0.24], [Gear.N]: [0, 0], 2: [-0.1, 0.24], 3: [-0.1, -0.24], 4: [0.1, 0.24], 5: [0.1, -0.24], 6: [0.28, 0.24], [Gear.BACK]: [-0.3, 0.24] };
const TINTS: [number, number, number][] = [
  [0.29, 0.41, 0.4], [0.52, 0.42, 0.27], [0.4, 0.33, 0.27], [0.34, 0.36, 0.33],
  [0.22, 0.21, 0.19], [0.36, 0.22, 0.16], [0.46, 0.16, 0.12], [0.18, 0.17, 0.18],
];

/** Procedural spiderweb crack & bullet-hole glass overlays, created once. */
function makeGlassMat(stage: Stage, holed: boolean): StandardMaterial {
  const W = 1024, H = 512, tex = new DynamicTexture(holed ? 'glassHole' : 'glassCrack', { width: W, height: H }, stage.scene, true);
  const g = tex.getContext() as unknown as CanvasRenderingContext2D, rnd = makeRng(holed ? 11 : 5).f;
  g.clearRect(0, 0, W, H);
  g.fillStyle = 'rgba(205,220,226,0.06)'; g.fillRect(0, 0, W, H);
  g.lineJoin = g.lineCap = 'round';
  // One blow: long hairlines that wander and fork, short rings only close in, and glass gone white where it was struck.
  const blow = (cx: number, cy: number, size: number, rays: number): void => {
    const ends: number[][] = [];
    const ray = (x: number, y: number, a: number, len: number, wide: number): void => {
      const pts = [[x, y]]; let far = 0;
      while (far < len) { const st = 8 + rnd() * 26; a += (rnd() - 0.5) * 0.24; x += Math.cos(a) * st; y += Math.sin(a) * st; far += st; pts.push([x, y]); if (wide > 0.7 && rnd() < 0.1) ray(x, y, a + (rnd() < 0.5 ? 1 : -1) * (0.3 + rnd() * 0.5), (len - far) * 0.6, wide * 0.7); }
      for (const [o, w, c] of [[1.2, wide, 'rgba(20,28,32,0.34)'], [0, wide, 'rgba(240,248,250,0.62)']] as [number, number, string][]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); pts.forEach(([px, py], i) => (i ? g.lineTo(px + o, py + o) : g.moveTo(px + o, py + o))); g.stroke(); }
    };
    for (let i = 0; i < rays; i++) { const a = (i / rays) * Math.PI * 2 + (rnd() - 0.5) * 0.5; ends.push([a]); ray(cx + Math.cos(a) * size * 0.1, cy + Math.sin(a) * size * 0.1, a, size * (0.7 + rnd() * rnd() * 3.4), 0.8 + rnd() * 0.8); }
    for (const r of [0.2, 0.34, 0.55]) for (let i = 0; i < rays; i++) { if (rnd() < r) continue; const a = ends[i][0], e = ends[(i + 1) % rays][0] + (i === rays - 1 ? Math.PI * 2 : 0), q = size * r * (0.85 + rnd() * 0.3); g.strokeStyle = 'rgba(235,244,247,0.4)'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); g.lineTo(cx + Math.cos(e) * q * 0.96, cy + Math.sin(e) * q * 0.96); g.stroke(); }
    const f = g.createRadialGradient(cx, cy, 0, cx, cy, size * 0.3); f.addColorStop(0, 'rgba(235,242,245,0.75)'); f.addColorStop(0.4, 'rgba(225,235,240,0.28)'); f.addColorStop(1, 'rgba(225,235,240,0)');
    g.fillStyle = f; g.beginPath(); g.arc(cx, cy, size * 0.3, 0, Math.PI * 2); g.fill();
  };
  blow(W * 0.66, H * 0.42, 95, 15);
  if (holed) {
    blow(W * 0.3, H * 0.72, 80, 13); blow(W * 0.84, H * 0.74, 60, 11);
    // Struck through: a small hole with a ragged edge.
    g.globalCompositeOperation = 'destination-out'; g.beginPath();
    for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2, r = 15 + rnd() * 12; g.lineTo(W * 0.66 + Math.cos(a) * r, H * 0.42 + Math.sin(a) * r); }
    g.fill(); g.globalCompositeOperation = 'source-over';
  }
  tex.hasAlpha = true; tex.anisotropicFilteringLevel = 4; tex.update(false);
  const m = new StandardMaterial(holed ? 'glassHoleMat' : 'glassCrackMat', stage.scene);
  m.diffuseTexture = tex; m.useAlphaFromDiffuseTexture = true; m.backFaceCulling = false;
  m.emissiveColor = new Color3(0.18, 0.2, 0.22); m.specularColor = new Color3(0.5, 0.5, 0.5);
  return m;
}

const PEDALS = ['gas', 'brake', 'clutch'] as const;
class Shown {
  readonly look: Pickup; readonly dash: Dash; readonly cage: CrumpleCage; readonly rig: TruckRig;
  private readonly hubs: TransformNode[] = [];
  private readonly spin = [0, 0, 0, 0];
  private stick: [number, number] = [0, 0]; private gear = -1; lever = 9; private hand = 0;
  readonly riding: Riding = { axes: newAxes(), q: new Quaternion(), yaw: 0, place: 0, wheel: 0, gas: 0, brake: 0, lever: 9 };
  /** Metres driven, for the counter on the screen. */
  km = 0; private hood = 0; private tyreAt = 0; private dustAt = 0; private smokeAt = 0; private leakAt = 0;
  private warnFxAt = 0; private knockAt = 0; private prevPlough = -1; private prevShockCd = 0;
  /** How far the harpoon's drum has turned. */
  drum = 0;
  shockArcT = 0; feet = false; readonly crew = newCrewParams();
  private farMode = false;
  kind: number;
  constructor(stage: Stage, kind: number, low: boolean) {
    this.kind = kind; this.look = buildPickup(stage, TINTS[kind % TINTS.length]); this.cage = new CrumpleCage(low);
    const { root, wheels } = this.look;
    this.dash = new Dash(stage, root, -0.38);
    this.rig = new TruckRig(stage, root);
    // The inside is first drawn when somebody comes close: its shaders are built now, not in that moment.
    for (const m of root.getChildMeshes()) void m.material?.forceCompilationAsync(m).catch(() => undefined);
    for (let i = 0; i < 4; i++) { const h = new TransformNode(`hub${i}`, stage.scene); h.parent = root; h.position.copyFrom(wheels[i].position); h.rotationQuaternion = Quaternion.Identity(); wheels[i].parent = h; wheels[i].position.setAll(0); this.hubs.push(h); }
  }
  update(v: TruckView, dt: number, near: number, hand: boolean, glassMats: [StandardMaterial, StandardMaterial, StandardMaterial], debris: DebrisPanels, allowCrumple: boolean, carryingUp = 0, modParams?: ModuleSyncParams): void {
    const { root, parts, wheels, far } = this.look, n = v.now, a = v.axes, q = root.rotationQuaternion!;
    onTruck(n, a, 0, MODEL_Y, MODEL_Z, root.position); q.set(n[P.QX], n[P.QX + 1], n[P.QX + 2], n[P.QX + 3]);
    const ahead = n[P.VX] * a[6] + n[P.VX + 1] * a[7] + n[P.VX + 2] * a[8];
    const isFar = near > 65;
    if (isFar !== this.farMode) {
      this.farMode = isFar;
      far.setEnabled(isFar);
      for (const [k, m] of Object.entries(parts)) if (k !== 'glassL' && k !== 'glassR' && k !== 'screen' && k !== 'rear' && k !== 'mirrorL' && k !== 'mirrorR') m.setEnabled(!isFar && !(k === 'bonnet' && this.cage.torn[0]) && !(k === 'doorL' && (this.cage.torn[1] || (v.lost & PartBit.DOOR_L))) && !(k === 'doorR' && (this.cage.torn[2] || (v.lost & PartBit.DOOR_R))) && !(k === 'tailgate' && (this.cage.torn[3] || (v.lost & PartBit.TAILGATE))));
      for (const w of wheels) w.setEnabled(!isFar);
      if (isFar) { parts.glassL.setEnabled(false); parts.glassR.setEnabled(false); parts.screen.setEnabled(false); parts.rear.setEnabled(false); parts.mirrorL.setEnabled(false); parts.mirrorR.setEnabled(false); this.dash.visible = false; }
    }
    this.look.setLost(v.lost, isFar, this.cage.torn);
    this.rig.update(v.kit, v.looks, v.habits, near, carryingUp, v.garageOpen, dt, v.hull < 0.55, modParams);
    this.rig.setRadio(v.radio);
    this.km += (Math.abs(ahead) * dt) / 1000;
    const r = this.riding;
    r.axes = a; r.q.copyFrom(q); r.yaw = Math.atan2(a[6], a[8]); r.wheel = n[P.STEER] * RATIO; r.gas = n[P.GAS]; r.brake = Number(v.braking); r.lever = this.lever;
    if (v.gear !== this.gear) { if (this.gear >= 0) this.lever = 0; this.gear = v.gear; }
    this.lever += dt;
    if (isFar) return;
    // Sync dents & crumple cage (sleeps after 0.34 s -> 0 ms/frame).
    if (v.dents.length) this.cage.sync(v.dents, parts, (panel, e) => debris.spawn(parts[panel], n[P.VX], n[P.VX + 1], n[P.VX + 2], e));
    if (allowCrumple && this.cage.active) this.cage.step(dt);
    for (let i = 0; i < 4; i++) {
      const front = i < 2, h = this.hubs[i], steer = (front ? n[P.STEER] : 0) + v.bent[i], left = !(i & 1);
      this.spin[i] = (this.spin[i] + ((n[P.SLIP + i] + ahead) / TRUCK.radius) * dt) % (Math.PI * 2);
      h.position.y = HANG + n[P.SPRING + i] - MODEL_Y;
      Quaternion.RotationYawPitchRollToRef(steer, 0, v.bent[i] * 1.5 * (left ? 1 : -1), h.rotationQuaternion!);
      h.scaling.y = 1 - 0.13 * v.flat[i];
      // The left wheels are the same shape turned round, so they roll the other way about their own axle.
      Quaternion.RotationYawPitchRollToRef(left ? Math.PI : 0, left ? -this.spin[i] : this.spin[i], 0, wheels[i].rotationQuaternion!);
    }
    const pane = (m: typeof parts.screen, st: number, lost = false): void => { m.setEnabled(!lost && st < 3); if (!lost && st < 3) m.material = glassMats[st]; };
    pane(parts.glassL, v.glass[Pane.LEFT], Boolean(v.lost & PartBit.DOOR_L) || Boolean(this.cage.torn[1]));
    pane(parts.glassR, v.glass[Pane.RIGHT], Boolean(v.lost & PartBit.DOOR_R) || Boolean(this.cage.torn[2]));
    pane(parts.screen, v.glass[Pane.WIND]);
    pane(parts.rear, v.glass[Pane.BACK]);
    // Hinged bonnet: 0 = closed, 1 = popped open at speed (Fault.BONNET), 2 = propped open for bonnet-up repair.
    const bonnetState = v.bonnet || (v.fault === Fault.BONNET && !v.warn ? 1 : 0);
    const sp = Math.abs(ahead);
    if (bonnetState > 0 || this.hood > 0.002) {
      const target = bonnetState === 2 ? 0.78 : bonnetState === 1 ? 0.86 + 0.12 * clamp(sp / 14, 0, 1) : 0;
      const rate = bonnetState === 2 ? 9 : bonnetState === 1 ? 7 : 16;
      this.hood += (target - this.hood) * (1 - Math.exp(-dt * rate));
      if (bonnetState === 0 && this.hood < 0.008) this.hood = 0;
      const rattle = bonnetState === 1 ? Math.sin(performance.now() * 0.021) * 0.025 * clamp(sp / 20, 0, 1) : 0;
      this.look.setBonnet(this.hood + rattle);
    }
    // The pedals only for whoever has their feet on them, and not at Low.
    if (!isFar) for (const k of PEDALS) if (parts[k].isEnabled(false) !== this.feet) parts[k].setEnabled(this.feet);
    if (near > 18) { this.dash.visible = false; return; }
    this.dash.visible = true;
    Quaternion.RotationYawPitchRollToRef(0, 0.38, -r.wheel, parts.steering.rotationQuaternion!);
    const gate = GATE[v.gear] ?? [0, 0], k = 1 - Math.exp(-dt * 13); this.stick[0] += (gate[0] - this.stick[0]) * k; this.stick[1] += (gate[1] - this.stick[1]) * k;
    Quaternion.RotationYawPitchRollToRef(0, this.stick[1], -this.stick[0], parts.stick.rotationQuaternion!);
    this.hand += (Number(hand) - this.hand) * k; Quaternion.RotationYawPitchRollToRef(0, -0.5 * this.hand, 0, parts.handbrake.rotationQuaternion!);
    const press = (m: string, u: number): void => { Quaternion.RotationYawPitchRollToRef(0, -0.24 * u, 0, parts[m].rotationQuaternion!); };
    press('gas', r.gas); press('brake', r.brake); press('clutch', clamp(1 - this.lever / 0.35, 0, 1));
    const g = reading; g.rpm = n[P.REV]; g.kmh = Math.abs(ahead) * 3.6; g.fuel = v.fuel; g.charge = v.charge; g.temp = v.temp; g.oil = v.oil; g.gear = v.gear; g.wear = v.wear; g.engine = v.engine; g.radiator = v.radiator; g.sump = v.sump; g.tank = v.tank; g.flat = v.flat; g.bent = v.bent; g.stall = v.stall; g.hand = hand; g.hull = v.hull; g.km = this.km; g.radio = v.radio;
    g.noise = v.noise; g.lampL = v.lampL; g.lampR = v.lampR; g.fault = v.fault; g.warn = v.warn ? 1 : 0; g.flares = v.flares;
    this.dash.update(g, dt, v.charge < 0.02 || (v.fault === Fault.ELECTRICS && !v.warn && Math.sin(performance.now() * 0.013) + Math.sin(performance.now() * 0.031) > -0.2) ? 0 : air.night);
  }
  /** What the modules worked by hand have to show: the Thumper follows its gunner, or rests a little up. */
  work(v: TruckView, gunner: View | null, dt: number): void {
    const c = this.crew, k = 1 - Math.exp(-dt * 3);
    c.shot += dt; c.beat += dt; c.sockShot += dt; c.flung += dt;
    c.shells = v.shells; c.breech = v.breech; c.armed = v.kick; c.sockArm = v.socketOwner >= 0;
    if (c.sockShot > 2.5) { c.sockYaw += wrapAngle(Math.PI - c.sockYaw) * k; c.sockPitch += (0.05 - c.sockPitch) * k; }
    if (gunner) { turnedTo(v.axes, gunner.yaw, gunner.pitch, turn); c.gunYaw = turn.yaw; c.gunPitch = turn.pitch; }
    else { c.gunYaw += wrapAngle(-c.gunYaw) * k; c.gunPitch += (-0.12 - c.gunPitch) * k; }
    this.thumper = hasThumper(v.kit) && this.rig.modules.readyFor(Up.THUMPER, Mount.BED_FL);
  }
  private thumper = false;
  /** The gun on the back looks where its gunner looks, or rests. */
  gun(gunner: View | null, dt: number): void {
    // The Thumper stands in its place.
    if (!this.farMode && this.look.parts.gun.isEnabled(false) === this.thumper) this.look.parts.gun.setEnabled(!this.thumper);
    const m = this.look.parts.gun.rotationQuaternion!;
    if (gunner) { Quaternion.RotationYawPitchRollToRef(gunner.yaw, gunner.pitch, 0, aim); Quaternion.InverseToRef(this.riding.q, back); back.multiplyToRef(aim, m); }
    else { Quaternion.RotationYawPitchRollToRef(0, -0.16, 0, aim); Quaternion.SlerpToRef(m, aim, 1 - Math.exp(-dt * 3), m); }
  }
  /** Dust off the wheels, exhaust, steam, smoke, per-fault warning FX, and audio transitions. */
  effects(v: TruckView, fx: Effects, sound: Sound, dt: number, near: number, soft: (x: number, z: number) => number, skids: Skids): void {
    if (near > 130) return;
    const n = v.now, a = v.axes, sp = Math.hypot(n[P.VX], n[P.VX + 2]), rnd = Math.random;
    // Plough height change clank + Shock cage activation crack & arc burst.
    if (this.prevPlough >= 0 && v.plough !== this.prevPlough && near < 45) {
      at.x = n[0]; at.y = n[1]; at.z = n[2];
      sound.play('plough_clank', 0.72, 0.94 + v.plough * 0.08, at, 36);
    }
    this.prevPlough = v.plough;
    if (v.shockCd > this.prevShockCd + 0.5 && near < 75) {
      this.shockArcT = 0.65;
      emitShockCageBurstFx(fx, n, a);
      at.x = n[0]; at.y = n[1] + 1.2; at.z = n[2];
      sound.play('shock_crack', 0.95, 0.98 + rnd() * 0.06, at, 60);
    }
    this.prevShockCd = v.shockCd;
    // Per-fault warning particles (steam, oil smoke, under-dash sparks, soot) & engine knock audio cue.
    if (v.fault > 0 && !v.dead) {
      this.warnFxAt += dt * (v.warn ? 5.5 : 8.5);
      if (this.warnFxAt >= 1) {
        this.warnFxAt -= Math.floor(this.warnFxAt);
        emitFaultWarningFx(fx, n, a, v.fault, v.warn ? 1 : 0, v.warn ? 0 : 1, performance.now() * 0.001);
      }
      if (v.warn && !v.stall && near < 38) {
        this.knockAt -= dt;
        if (this.knockAt <= 0) {
          this.knockAt = 0.8 + rnd() * 0.42;
          onTruck(n, a, 0, 0.85 * TRUCK_SCALE + MODEL_Y, 1.55 * TRUCK_SCALE + MODEL_Z, at);
          sound.play('engine_knock', 0.45, 0.9 + rnd() * 0.2, at, 32);
        }
      }
    } else {
      this.warnFxAt = 0;
      this.knockAt = 0;
    }
    this.dustAt += dt * Math.min(30, sp * 1.6);
    while (this.dustAt > 1) {
      this.dustAt--;
      const i = 2 + Math.floor(rnd() * 2) - (rnd() < 0.3 ? 2 : 0), slip = Math.abs(n[P.SLIP + i]);
      onTruck(n, a, (i & 1 ? 1 : -1) * TRUCK.track, HANG + n[P.SPRING + i] - TRUCK.radius, i < 2 ? TRUCK.front : TRUCK.rear, at);
      const k = soft(at.x, at.z) * clamp(sp / 16 + slip * 0.12, 0, 1);
      if (n[P.SPRING + i] < 0.01 || rnd() > k * 1.6) continue;
      fx.spawn(Cell.SMOKE + (rnd() < 0.5 ? 1 : 0), false, at.x, at.y + 0.1, at.z, n[P.VX] * 0.25 + (rnd() - 0.5) * 1.6, 0.4 + rnd() * 0.9, n[P.VX + 2] * 0.25 + (rnd() - 0.5) * 1.6, 0.35 + 0.35 * k, 2.2 + sp * 0.09, 0.9 + rnd() * 1.1, air.dust[0], air.dust[1], air.dust[2], 0.24 * k + 0.05, 0.12, 1.1);
    }
    // Rubber: smoke off tyres that slide on something hard, dust off the rest, and black strips on the road.
    const side = n[P.VX] * a[0] + n[P.VX + 1] * a[1] + n[P.VX + 2] * a[2], onSand = soft(n[0], n[2]);
    for (let i = 0; i < 4; i++) {
      const down = n[P.SPRING + i] > 0.02, cut = down ? clamp((Math.max(Math.abs(side), Math.abs(n[P.SLIP + i]) * 0.6) - 2.2) / 5, 0, 1) * (i > 1 ? 1 : 0.55) : 0;
      onTruck(n, a, (i & 1 ? 1 : -1) * TRUCK.track, HANG + n[P.SPRING + i] - TRUCK.radius, i < 2 ? TRUCK.front : TRUCK.rear, at);
      skids.lay(v.id * 4 + i, at.x, at.y, at.z, a[0], a[2], 0.13, near < 90 ? cut * (0.62 - 0.4 * onSand) : 0);
      if (i < 2 || !cut) continue;
      this.tyreAt += dt * cut * (fx.low ? 9 : 22);
      while (this.tyreAt > 1) {
        this.tyreAt--;
        const w = onSand > 0.6 ? air.dust : [0.8, 0.8, 0.8];
        fx.spawn(Cell.SMOKE + (rnd() < 0.5 ? 1 : 0), false, at.x + (rnd() - 0.5) * 0.4, at.y + 0.15, at.z + (rnd() - 0.5) * 0.4, n[P.VX] * 0.22 + (rnd() - 0.5), 0.5 + rnd() * 0.8, n[P.VX + 2] * 0.22 + (rnd() - 0.5), 0.5, 3 + rnd() * 1.8, 1 + rnd(), w[0], w[1], w[2], 0.42 * cut + 0.08, -0.12, 1.2);
      }
    }
    this.smokeAt += dt * (14 + 40 * Number(v.fire));
    while (this.smokeAt > 1) {
      this.smokeAt--;
      if (!v.stall && !v.dead && rnd() < 0.25 + n[P.GAS] * 0.6) { onTruck(n, a, 0.68 * TRUCK_SCALE, 0.36 * TRUCK_SCALE + MODEL_Y, -2.6 * TRUCK_SCALE + MODEL_Z, at); const load = n[P.GAS]; fx.spawn(Cell.SMOKE, false, at.x, at.y, at.z, n[P.VX] * 0.6 - a[6] * 1.2, 0.3, n[P.VX + 2] * 0.6 - a[8] * 1.2, 0.07, 0.5, 0.5 + rnd() * 0.4, 0.32, 0.31, 0.3, 0.07 + 0.12 * load, -0.2, 1.5); }
      const hot = clamp((v.temp - 104) / 14, 0, 1), sick = Math.max(v.engine > 0.33 ? v.engine : 0, v.hull < 0.45 ? 1 - v.hull : 0);
      if (rnd() < Math.max(hot, sick) || v.fire || (v.dead && rnd() < 0.5)) {
        onTruck(n, a, (rnd() - 0.5) * 0.8 * TRUCK_SCALE, 1.08 * TRUCK_SCALE + MODEL_Y, (1.9 + rnd() * 0.3) * TRUCK_SCALE + MODEL_Z, at); const c = v.fire || v.dead ? 0.08 : sick > hot ? 0.24 : 0.85;
        fx.spawn(Cell.SMOKE + (rnd() < 0.5 ? 1 : 0), false, at.x, at.y, at.z, n[P.VX] * 0.5, 1.2 + rnd(), n[P.VX + 2] * 0.5, 0.25, 1.4, 1.2 + rnd(), c, c, c, 0.32, -0.6, 0.8);
        if (v.fire) fx.spawn(Cell.GLOW, true, at.x, at.y - 0.05, at.z, n[P.VX], 1.4 + rnd() * 1.5, n[P.VX + 2], 0.28 + rnd() * 0.2, -0.3, 0.3 + rnd() * 0.25, 1, 0.45, 0.12, 0.9, -1, 0.5);
      }
    }
    // Fluid leaks from damaged sump (oil), tank (fuel) or radiator (coolant steam/drops).
    if (v.sump > 0.25 || v.tank > 0.25 || v.radiator > 0.25) {
      this.leakAt += dt * 10;
      while (this.leakAt > 1) {
        this.leakAt--;
        if (v.sump > 0.25 && rnd() < v.sump) { onTruck(n, a, 0, 0.34 * TRUCK_SCALE + MODEL_Y, 1.5 * TRUCK_SCALE + MODEL_Z, at); fx.spawn(Cell.SMOKE, false, at.x, at.y, at.z, n[P.VX] * 0.3, -1.2, n[P.VX + 2] * 0.3, 0.06, 0.05, 0.45, 0.06, 0.05, 0.04, 0.85, -7, 0.2); }
        if (v.tank > 0.25 && rnd() < v.tank) { onTruck(n, a, -0.62 * TRUCK_SCALE, 0.36 * TRUCK_SCALE + MODEL_Y, -0.5 * TRUCK_SCALE + MODEL_Z, at); fx.spawn(Cell.SMOKE, false, at.x, at.y, at.z, n[P.VX] * 0.3, -1.2, n[P.VX + 2] * 0.3, 0.05, 0.04, 0.4, 0.58, 0.44, 0.14, 0.75, -7, 0.2); }
        if (v.radiator > 0.25 && rnd() < v.radiator) { onTruck(n, a, (rnd() - 0.5) * 0.4, 1.05 * TRUCK_SCALE + MODEL_Y, 2.25 * TRUCK_SCALE + MODEL_Z, at); fx.spawn(Cell.SMOKE, false, at.x, at.y, at.z, n[P.VX] * 0.5, 1.5 + rnd(), n[P.VX + 2] * 0.5, 0.16, 0.9, 0.9, 0.88, 0.92, 0.9, 0.35, -0.4, 0.9); }
      }
    }
    this.rig.habitFx(fx, v.kit, v.habits, dt);
  }
  dispose(): void { this.rig.dispose(); this.dash.dispose(); this.look.dispose(); for (const h of this.hubs) h.dispose(); }
}
const turn = { yaw: 0, pitch: 0 };
/** Feet a little behind the hinge, the back on the cradle; the head goes along the arm, the face up. */
const LAY_AT = new Vector3(0, 0.16, -0.12), LAY_TURN = Quaternion.RotationAxis(Vector3.Right(), Math.PI / 2).multiply(Quaternion.RotationAxis(Vector3.Up(), Math.PI));
const layM = new Matrix(), layW = new Matrix(), layQ = new Quaternion(), layP = new Vector3(), laySize = new Vector3();
/** A look in the world as the truck itself sees it: turned from ahead, and down. */
function turnedTo(a: ArrayLike<number>, yaw: number, pitch: number, out: { yaw: number; pitch: number }): void {
  const c = Math.cos(pitch), x = Math.sin(yaw) * c, y = -Math.sin(pitch), z = Math.cos(yaw) * c;
  out.yaw = Math.atan2(x * a[0] + y * a[1] + z * a[2], x * a[6] + y * a[7] + z * a[8]); out.pitch = -Math.asin(clamp(x * a[3] + y * a[4] + z * a[5], -1, 1));
}
const reading: Reading = { rpm: 0, kmh: 0, fuel: 1, temp: 70, oil: 1, gear: 1, wear: 0, engine: 0, radiator: 0, sump: 0, tank: 0, flat: [0, 0, 0, 0], bent: [0, 0, 0, 0], stall: false, hand: false, hull: 1, km: 0 };
const aim = new Quaternion(), back = new Quaternion(), at = { x: 0, y: 0, z: 0 }, rearQ = Quaternion.RotationYawPitchRoll(Math.PI, 0.08, 0), slPos = new Vector3(), slDir = new Vector3();

/** Too small to matter in a mirror a hand wide. */
const MIRROR_SKIPS = /^(scrub|roadside-small|decals|gore|launcher|far-beacons|dials|screen|deadShade|dust|far-landmarks|frame$|load$|rig-|gun\d|body$|tailgate|tmod-|stars$|gun$)/;

export class Trucks {
  private readonly stage: Stage; private readonly fx: Effects; private readonly sound: Sound;
  private readonly shown = new Map<number, Shown>();
  private readonly debris = new DebrisPanels();
  private readonly hulks: Hulks;
  private readonly glassMats: [StandardMaterial, StandardMaterial, StandardMaterial];
  /** Low-resolution rear mirror (High only, inside a cab). */
  private mirrorTex: RenderTargetTexture | null = null;
  private mirrorCam: FreeCamera | null = null;
  private mirrorOn: Shown | null = null;
  /** 0 on hard ground to 1 on loose sand: how much dust comes up. */
  soft: (x: number, z: number) => number = () => 0.4;
  private readonly skids: Skids;
  private readonly modParams: ModuleSyncParams = {};
  floorAt: (x: number, z: number) => number = () => 0;
  constructor(stage: Stage, fx: Effects, sound: Sound) { this.stage = stage; this.fx = fx; this.sound = sound; this.hulks = new Hulks(stage); this.skids = new Skids(stage); this.glassMats = [stage.glass, makeGlassMat(stage, false), makeGlassMat(stage, true)]; }
  clear(): void { this.hulks.clear(); this.skids.clear(); this.setMirror(null, null); this.debris.clear(); for (const s of this.shown.values()) s.dispose(); this.shown.clear(); this.hush(); }
  shift(dx: number, dz: number): void { this.debris.shift(dx, dz); this.skids.move(dx, dz); }
  private hush(): void { for (const k of ['engine', 'engine_load', 'tyres', 'skid', 'horn_on']) this.sound.loop(k, 0); }
  private setMirror(t: Shown | null, v: TruckView | null): void {
    const { scene } = this.stage;
    if (this.mirrorOn && this.mirrorOn !== t) {
      this.mirrorOn.look.mirror.emissiveTexture = null;
      this.mirrorOn.look.mirror.emissiveColor.set(0.32, 0.36, 0.4);
    }
    this.mirrorOn = t;
    if (!t || !v) {
      if (this.mirrorTex) { const i = scene.customRenderTargets.indexOf(this.mirrorTex); if (i >= 0) scene.customRenderTargets.splice(i, 1); }
      return;
    }
    if (!this.mirrorTex) {
      const cam = new FreeCamera('mirrorCam', Vector3.Zero(), scene);
      cam.inputs.clear(); cam.fov = 0.4; cam.minZ = 0.1; cam.maxZ = 420; cam.layerMask = 0x1; cam.rotationQuaternion = Quaternion.Identity();
      const tex = new RenderTargetTexture('mirrorRTT', { width: 640, height: 160 }, scene, false, true);
      tex.activeCamera = cam; tex.refreshRate = 3; tex.renderParticles = false;
      // Only what lies behind, seen from the mirror: left to itself it draws the main camera's list, everything ahead of the truck too.
      const planes = Frustum.GetPlanes(Matrix.Identity()); let at = -1;
      tex.renderListPredicate = (m) => {
        if (!(m.layerMask & 1) || !m.isVisible || !m.isEnabled() || MIRROR_SKIPS.test(m.name)) return false;
        const f = scene.getFrameId(); if (f !== at) { at = f; Frustum.GetPlanesToRef(cam.getViewMatrix().multiplyToRef(cam.getProjectionMatrix(), Tmp.Matrix[0]), planes); }
        // The crew on the bed sits under the camera, not before it.
        return m.alwaysSelectAsActiveMesh || (m.isInFrustum(planes) && !(m.name.startsWith('soldier') && Vector3.DistanceSquared(m.getBoundingInfo().boundingSphere.centerWorld, cam.position) < 30));
      };
      this.mirrorCam = cam; this.mirrorTex = tex;
    }
    if (!scene.customRenderTargets.includes(this.mirrorTex)) scene.customRenderTargets.push(this.mirrorTex);
    const mat = t.look.mirror;
    if (mat.emissiveTexture !== this.mirrorTex) { mat.emissiveTexture = this.mirrorTex; mat.emissiveColor.set(0, 0, 0); }
    // From above the tailgate, so the people on the bed are not in the way.
    onTruck(v.now, v.axes, 0, 1.5 * TRUCK_SCALE + MODEL_Y, -2.7 * TRUCK_SCALE + MODEL_Z, this.mirrorCam!.position);
    t.riding.q.multiplyToRef(rearQ, this.mirrorCam!.rotationQuaternion!);
  }
  /** Before anybody is drawn. `me` is whose eyes these are. */
  update(s: ClientSession, cam: { x: number; y: number; z: number }, me: View, hand: boolean, dt: number, held: boolean, mirror = false, low = false, carryingUp = 0, preview: ModulePreview | null = null): void {
    let best: TruckView | null = null, nearest = 90, cab: [Shown, TruckView] | null = null, crumpling = 0;
    const mp = this.modParams;
    for (const v of s.trucks) {
      let t = this.shown.get(v.id);
      if (!v.present || v.kind !== HULK) this.hulks.drop(v.id);
      if (!v.present) { if (t) { if (this.mirrorOn === t) this.setMirror(null, null); t.dispose(); this.shown.delete(v.id); } continue; }
      if (v.kind === HULK) { if (t) { t.dispose(); this.shown.delete(v.id); } this.hulks.show(v); continue; }
      if (t && t.kind !== v.kind) { if (this.mirrorOn === t) this.setMirror(null, null); t.dispose(); t = undefined; }
      if (!t) this.shown.set(v.id, (t = new Shown(this.stage, v.kind, low)));
      const d = Math.hypot(v.now[0] - cam.x, v.now[1] - cam.y, v.now[2] - cam.z), mine = me.move === Move.SEAT && truckOf(me.seat) === v.id;
      t.feet = mine && !low && placeOf(me.seat) === Seat.DRIVER;
      const allow = !low || crumpling < 1;
      if (!held && t.shockArcT > 0) t.shockArcT = Math.max(0, t.shockArcT - dt);
      mp.preview = v.garageOpen ? preview : null;
      // T.PLOUGH encoding: 0 = mid, 1 = low (scoop), 2 = high (shield).
      mp.plowPos = v.plough === 1 ? 0 : v.plough === 2 ? 1 : 0.5;
      mp.searchOn = v.search;
      // Aimed in the world's directions, turned in the truck's; whoever holds it sees it follow their own eyes at once.
      const aims = mine && placeOf(me.seat) === Seat.PASSENGER;
      mp.searchYaw = wrapAngle((aims ? me.yaw : v.syaw) - Math.atan2(v.axes[6], v.axes[8]));
      mp.searchPitch = clamp(aims ? me.pitch : v.spitch, -0.7, 0.7) + Math.asin(clamp(v.axes[7], -1, 1));
      mp.shockCharge = v.charge;
      mp.shockArc = t.shockArcT;
      // Slice 18: the spear is gone from its rail while it works; the drum turns as the line runs.
      const reel = s.reels[v.id * 2]; mp.spearOut = !!reel && reel.phase !== Spear.READY;
      if (mp.spearOut && !held) t.drum = (t.drum + dt * (reel.phase === Spear.FLYING ? 40 : reel.phase === Spear.WINDING ? -22 : reel.pull > 0.02 ? -3 : 0)) % 6.2832;
      mp.drum = t.drum;
      let gunner: View | null = null;
      for (const q of [me, ...[...s.remotes.values()].map((r) => r.view)]) if ((q === me || q.present) && q.alive && q.move === Move.SEAT && q.seat && truckOf(q.seat) === v.id && placeOf(q.seat) === Seat.GUNNER) gunner = q;
      t.work(v, gunner, held ? 0 : dt); mp.crew = t.crew;
      t.update(v, held ? 0 : dt, d, v.own && hand, this.glassMats, this.debris, allow, carryingUp, mp);
      if (t.cage.active) crumpling++;
      t.gun(gunner, dt);
      if (!held) t.effects(v, this.fx, this.sound, dt, d, this.soft, this.skids);
      if (mine && mirror && placeOf(me.seat) <= Seat.PASSENGER) cab = [t, v];
      if (mine || d < nearest) { best = v; nearest = mine ? -1 : d; }
    }
    if (!held) this.debris.update(dt, this.floorAt);
    this.skids.flush();
    this.setMirror(cab?.[0] ?? null, cab?.[1] ?? null);
    this.hear(best, Math.max(0, nearest));
  }
  /** Headlamps, searchlight beam, and bonnet-up engine-bay work light submitted to the moving-lights pool. */
  lamps(s: ClientSession, cam: { x: number; y: number; z: number }, low: boolean): void {
    const now = performance.now();
    // Submit priority-0 searchlight and priority-3 bonnet work-light cones (active regardless of time of day).
    for (const v of s.trucks) {
      if (!v.present || v.dead) continue;
      const n = v.now, a = v.axes, d = Math.hypot(n[0] - cam.x, n[2] - cam.z);
      if (d > (low ? 95 : 170)) continue;
      if (v.search && v.charge > 0.02) {
        const shown = this.shown.get(v.id);
        if (shown?.rig.modules.searchlightWorld(slPos, slDir)) {
          movingLights.addSpot(
            LightPriority.SEARCHLIGHT,
            slPos.x, slPos.y, slPos.z, 70,
            slDir.x, slDir.y, slDir.z, 0.93,
            2.35, 2.25, 1.98, 0.05, d,
          );
        }
      }
      if (v.bonnet === 2) {
        // Warm engine-bay work-light cone mounted under the propped bonnet pointing down into the bay.
        onTruck(n, a, 0, 1.56 * TRUCK_SCALE + MODEL_Y, 1.62 * TRUCK_SCALE + MODEL_Z, at);
        movingLights.addSpot(
          LightPriority.WORK,
          at.x, at.y, at.z, 7.5,
          -a[3] * 0.94 + a[6] * 0.34, -a[4] * 0.94 + a[7] * 0.34, -a[5] * 0.94 + a[8] * 0.34,
          0.55, 1.35, 1.18, 0.85, 0.22, d,
        );
      }
    }
    if (air.night < 0.25) return;
    // Pick nearest live truck to feed the moving-lights headlight spotlight pool.
    let nearId = -1, nearDist = low ? 90 : 160;
    for (const v of s.trucks) {
      if (!v.present || v.dead || v.charge < 0.007) continue;
      const d = Math.hypot(v.now[0] - cam.x, v.now[2] - cam.z);
      if (d < nearDist) { nearDist = d; nearId = v.id; }
    }
    let left = low ? 2 : 4;
    for (const v of s.trucks) {
      if (!v.present || v.dead || !left) continue;
      const n = v.now, a = v.axes, d = Math.hypot(n[0] - cam.x, n[2] - cam.z), q = clamp(v.charge / 0.35, 0, 1);
      if (d > (low ? 90 : 160) || q < 0.02) continue;
      left--;
      const elec = v.fault === Fault.ELECTRICS ? (Math.sin(now * 0.013) + Math.sin(now * 0.031) > (v.warn ? 1.2 : -0.2) ? 0.05 : 1) : 1;
      const lowBat = v.charge < 0.1 && Math.sin(now * 0.021 + v.id) > 0.55 ? 0.35 : 1;
      const baseK = clamp((air.night - 0.25) / 0.4, 0, 1) * (0.25 + 0.75 * q) * lowBat * elec;
      const submitLight = v.id === nearId;
      // One lamp left: knocked askew, it lights its own side of the road and leaves the other dark.
      const lit = (i: 0 | 1): boolean => (v.glass[i ? Pane.LAMP_R : Pane.LAMP_L] ?? 0) < 3 && (i ? v.lampR : v.lampL) > 0.01, skew = lit(0) === lit(1) ? 0 : lit(0) ? -0.16 : 0.16;
      const hx = a[6] + a[0] * skew, hy = a[7] + a[1] * skew, hz = a[8] + a[2] * skew;
      for (let i = 0; i < 2; i++) {
        const pane = v.glass[i === 0 ? Pane.LAMP_L : Pane.LAMP_R] ?? 0;
        const hp = i === 0 ? v.lampL : v.lampR;
        if (pane >= 3 || hp <= 0.01) continue;
        const flick = pane === 2 || hp < 0.35 ? (Math.sin(now * 0.037 + i * 7 + v.id) > 0.35 ? 0.22 : 0.72) : 1;
        const paneK = (pane === 1 ? 0.82 : 1) * (0.5 + 0.5 * hp) * flick;
        const k = baseK * paneK;
        if (k < 0.01) continue;
        const side = i === 0 ? -0.62 : 0.62;
        onTruck(n, a, side * TRUCK_SCALE, 0.78 * TRUCK_SCALE + MODEL_Y, 2.3 * TRUCK_SCALE + MODEL_Z, at);
        this.fx.headlamp(at.x, at.y, at.z, hx, hy - 0.05, hz, k, this.floorAt, low || d > 60);
        if (submitLight) {
          movingLights.addSpot(
            LightPriority.HEADLIGHT,
            at.x, at.y, at.z, 52,
            hx, hy - (skew ? 0.1 : 0.07), hz, 0.86,
            1.55 * k, 1.44 * k, 1.18 * k,
            0.1, d + i * 0.01,
          );
        }
      }
    }
  }
  private hear(v: TruckView | null, d: number): void {
    if (!v) { this.hush(); return; }
    const n = v.now, k = 1 / (1 + (d / 9) ** 1.6), rpm = n[P.REV], sp = Math.hypot(n[P.VX], n[P.VX + 2]), on = Number(!v.stall && !v.dead && rpm > 200), gas = n[P.GAS];
    const crank = v.cranking ? 0.35 + 0.1 * Math.sin(performance.now() * 0.02) : 0;
    this.sound.loop('horn_on', (v.fault === Fault.HORN && (!v.warn || Math.sin(performance.now() * 0.004) > 0.97) ? 0.22 : 0) * k);
    this.sound.loop('engine', (on * (0.2 + 0.12 * (rpm / 4000)) + crank) * k, clamp((crank ? 420 : rpm) / 1500, 0.3, 3.4));
    this.sound.loop('engine_load', on * gas * (0.1 + 0.16 * (rpm / 4000)) * k, clamp(rpm / 1500, 0.4, 3.4));
    let slip = 0; for (let i = 0; i < 4; i++) if (n[P.SPRING + i] > 0.02) slip = Math.max(slip, Math.abs(n[P.SLIP + i]));
    const side = Math.abs(n[P.VX] * v.axes[0] + n[P.VX + 1] * v.axes[1] + n[P.VX + 2] * v.axes[2]), hard = 1 - this.soft(n[0], n[2]);
    this.sound.loop('tyres', clamp(sp / 30.5, 0, 1) * lerp(0.42, 0.24, hard) * k, 0.55 + sp * 0.02);
    this.sound.loop('skid', clamp((Math.max(side, slip * 0.7) - 1.6) / 5, 0, 1) * (0.08 + 0.3 * hard) * k, 0.85 + clamp(sp / 60, 0, 0.4));
  }
  /** The axes of the truck somebody rides, as drawn. */
  axesOf(v: View): ArrayLike<number> | null { return this.shown.get(truckOf(v.seat))?.riding.axes ?? null; }
  /** How this body sits, or null. */
  riding(v: View): Riding | null {
    if (v.move !== Move.SEAT || !v.seat) return null;
    const t = this.shown.get(truckOf(v.seat)); if (!t) return null;
    const p = placeOf(v.seat); if (p >= CRADLE && p < LEDGE) return null; t.riding.place = p;
    return Object.assign(poses[v.id & 31], t.riding, { yaw: wrapAngle(t.riding.yaw + (p === Seat.PASSENGER || p === Seat.GUNNER ? 0 : PLACES[p]?.arc ?? 0)) });
  }
  /** Where the end of a truck's gun is. */
  muzzle(seat: number, to: { x: number; y: number; z: number }): boolean {
    const t = this.shown.get(truckOf(seat)); if (!t) return false;
    const m = t.look.parts.gun.computeWorldMatrix(true).m;
    to.x = 0.115 * m[4] + 1.22 * m[8] + m[12]; to.y = 0.115 * m[5] + 1.22 * m[9] + m[13]; to.z = 0.115 * m[6] + 1.22 * m[10] + m[14];
    return true;
  }
  /** Active forward light cone (searchlight preferred, else nearest truck headlights) for crowd night eye-shine. */
  beamFor(s: ClientSession, cam: { x: number; y: number; z: number }, out: { x: number; z: number; dx: number; dz: number; cosCone: number; range: number; night: number }): boolean {
    if (air.night < 0.15) { out.range = 0; out.night = 0; return false; }
    // Prefer an active searchlight beam (75 m narrow cone).
    for (const v of s.trucks) {
      if (!v.present || v.dead || !v.search || v.charge < 0.02) continue;
      const shown = this.shown.get(v.id);
      if (shown?.rig.modules.searchlightWorld(slPos, slDir)) {
        const l = Math.hypot(slDir.x, slDir.z) || 1;
        out.x = slPos.x; out.z = slPos.z; out.dx = slDir.x / l; out.dz = slDir.z / l;
        out.cosCone = 0.92; out.range = 75; out.night = air.night;
        return true;
      }
    }
    // Otherwise fall back to the nearest truck with at least one healthy headlight.
    let best: TruckView | null = null, bestD = 120;
    for (const v of s.trucks) {
      if (!v.present || v.dead || v.charge < 0.02) continue;
      const hasLamp = (v.lampL > 0.01 && (v.glass[Pane.LAMP_L] ?? 0) < 3) || (v.lampR > 0.01 && (v.glass[Pane.LAMP_R] ?? 0) < 3);
      if (!hasLamp) continue;
      const d = Math.hypot(v.now[0] - cam.x, v.now[2] - cam.z);
      if (d < bestD) { bestD = d; best = v; }
    }
    if (!best) { out.range = 0; out.night = 0; return false; }
    const a = best.axes, l = Math.hypot(a[6], a[8]) || 1;
    out.x = best.now[0] + a[6] * 2.2 * TRUCK_SCALE;
    out.z = best.now[2] + a[8] * 2.2 * TRUCK_SCALE;
    out.dx = a[6] / l; out.dz = a[8] / l;
    out.cosCone = 0.78; out.range = 55; out.night = air.night;
    return true;
  }
  node(id: number, module: 'thumper' | 'armsocket' | 'sling', name: string) { return this.shown.get(id)?.rig.modules.node(module, name) ?? null; }
  /** Somebody lies in the cradle of the man-sling: on the back along its arm, feet to the tail. False: not (yet) there to lie in. */
  lay(v: View, root: TransformNode): boolean {
    if (v.move !== Move.SEAT || placeOf(v.seat) !== DOCK_SEAT) return false;
    const n = this.node(truckOf(v.seat), 'sling', 'arm'); if (!n) return false;
    Matrix.FromArrayToRef(n.mats, n.at, layM); layM.multiplyToRef(n.root.computeWorldMatrix(true), layW);
    layW.decompose(laySize, layQ, layP);
    Vector3.TransformCoordinatesToRef(LAY_AT, layW, root.position);
    layQ.multiplyToRef(LAY_TURN, root.rotationQuaternion!);
    return true;
  }
  /** The latch has let go. */
  fling(id: number): void { const t = this.shown.get(id); if (t) t.crew.flung = 0; }
  ownArm(id: number, on: boolean): void { const t = this.shown.get(id); if (t) t.crew.sockOwn = on; }
  /** The arm socket's gun has shot at `e`: it points there. Tells where the muzzle is and which way it points. */
  socketShot(v: TruckView, e: { x: number; y: number; z: number }, to: { x: number; y: number; z: number; dx: number; dy: number; dz: number }): boolean {
    const t = this.shown.get(v.id), m = socketAt(v.kit); if (!t || m < 0) return false;
    socketSpot(v.now, v.axes, m, at);
    const x = e.x - at.x, y = e.y - at.y, z = e.z - at.z, d = Math.hypot(x, y, z) || 1;
    turnedTo(v.axes, Math.atan2(x, z), -Math.asin(y / d), turn);
    t.crew.sockYaw = turn.yaw; t.crew.sockPitch = turn.pitch; t.crew.sockShot = 0;
    to.dx = x / d; to.dy = y / d; to.dz = z / d; to.x = at.x + to.dx; to.y = at.y + to.dy; to.z = at.z + to.dz;
    return true;
  }
  /** The Thumper of truck `id`: a beat of its loader, or the shot. Tells where the muzzle is and which way it points. */
  thump(v: TruckView, shot: boolean, to: { x: number; y: number; z: number; dx: number; dy: number; dz: number }): boolean {
    const t = this.shown.get(v.id); if (!t) return false;
    const c = t.crew, a = v.axes; if (shot) c.shot = 0; else c.beat = 0;
    const cp = Math.cos(c.gunPitch), x = Math.sin(c.gunYaw) * cp, y = -Math.sin(c.gunPitch), z = Math.cos(c.gunYaw) * cp, l = BARREL * TRUCK_SCALE;
    to.dx = a[0] * x + a[3] * y + a[6] * z; to.dy = a[1] * x + a[4] * y + a[7] * z; to.dz = a[2] * x + a[5] * y + a[8] * z;
    onTruck(v.now, a, PIVOT[0], PIVOT[1] * TRUCK_SCALE + MODEL_Y, PIVOT[2] * TRUCK_SCALE + MODEL_Z, at);
    to.x = at.x + to.dx * l; to.y = at.y + to.dy * l; to.z = at.z + to.dz * l;
    return true;
  }
  /** Trigger visible shock-cage 3D arc flicker & particles on truck `id`. */
  triggerShockArc(id: number): void {
    const t = this.shown.get(id);
    if (t) t.shockArcT = 0.65;
  }
  /** Rig for truck `id`, for weld flashes and weapon FX. */
  rigOf(id: number): TruckRig | null { return this.shown.get(id)?.rig ?? null; }
  get triangles(): number { return [...this.shown.values()][0]?.look.triangles ?? 0; }
  get farTriangles(): number { return [...this.shown.values()][0]?.look.farTriangles ?? 0; }
  get crumpleMs(): number { let m = 0; for (const s of this.shown.values()) m += s.cage.lastMs; return m; }
}
const poses: Riding[] = Array.from({ length: 32 }, () => ({ axes: newAxes(), q: new Quaternion(), yaw: 0, place: 0, wheel: 0, gas: 0, brake: 0, lever: 9 }));
