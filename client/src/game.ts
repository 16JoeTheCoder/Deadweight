// Ties a client session to the screen: a local server in a worker, one player, and everything drawn from views.
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { wearCrew } from './looks';
import { lookFor } from '@shared/looks';
import { SquadHud, lookOfBody, nameCrew, nameFriends, nameOf } from './squad';
import { RoadHud } from './roadview';
import { RoadMap } from './roadmap';
import { Lineup } from './lineup';
import type { Online } from './online';
import { icon, safe, ULT_ICONS, type Icon } from './icons';
import type { LegResult, RoadSetup } from '@shared/road-types';
import { newRun } from '@shared/run';
import { Chase, ChaseHud } from './chase';
import { Fault } from '@shared/fault-kinds';
import { Marks } from './marks';
import { Wheel, type Slice } from './wheel';
import { LinkKind, Nav } from '@shared/nav';
import { Phase } from '@shared/skirmish';
import { Land } from '@shared/land';
import { START, type OpenSpec } from '@shared/open';
import { Stream } from '@shared/stream';
import { Bark } from '@shared/ai';
import { Note, Broke, placeOf, truckOf, armed as onDuty } from '@shared/contracts';
import type { Award } from './awards';
import { Chatter } from './chatter';
import { CHUNK } from '@shared/frame';
import { RoadPhase } from '@shared/road-types';
import { isTowed, newRing, ringOf } from '@shared/tow';
import { CRADLE, DOCK_SEAT, Gear, MODEL_Y, MODEL_Z, Pane, PartBit, SEATS, SPOTS, Seat, T, TRUCK, TRUCK_SCALE, TRUCK_SIZE, gearName, onTruck } from '@shared/truck';
import { OVERCLOCK, REBUILD } from '@shared/fleet';
import { Ground } from './ground';
import { HaulView } from './haul-view';
import { Coach } from './first-drive';
import { HappeningsView } from './happenings-view';
import { Crowd } from './crowd';
import { AIMED, ULT_DEFS } from '@shared/ultimates';
import { UltFx } from './ult-fx';
import { Trucks, type Riding } from './trucks';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Matrix } from '@babylonjs/core/Maths/math';
import { SceneInstrumentation } from '@babylonjs/core/Instrumentation/sceneInstrumentation';
import { handOf, lineOfFire, newAim, shoulder, solveAim } from '@shared/aim';
import { Bullets } from '@shared/bullets';
import { Collider, newTrace, type Level, type Mat } from '@shared/collide';
import { legOf, levelOf, type LegSpec, tune, type DummyKind, type Mode } from '@shared/match';
import { Act, Btn, DARK, Ev, Kit, Upgrade, FULL_BODY_MASK, LOW_POWER, LimbBit, MOVE_NAMES, Move, Op, PartMode, Rope, Use, isPlate, type GameEvent, machine, allied } from '@shared/contracts';
import { clamp, lerp, smooth, wrapAngle } from '@shared/math';
import { ClientSession, TRUCK_POSE, newView, type View } from '@shared/net';
import { aimPitch, aimYaw, ammoOf, faint, findCover, findHook, isDown, newHook, newSpot, partState, wallSide } from '@shared/player';
import { eyeX, eyeZ } from '@shared/poses';
import { newCmd } from '@shared/world';
import { HostLink } from './link';
import { COVER, DIFFICULTY, DT, FOES, GRAPPLE, GUN, SENTRY, dayCycle, type WeaponDef } from '@shared/tuning';
import { setEnemyOutlines } from './outline';
import { Ragdoll } from './ragdoll';
import { TURRET_TOP, Tripod, rise, seat } from './turret';
import { loadout } from '@shared/gunsmith';
import type { Assets } from './assets';
import { Sound, surfaceSound } from './audio';
import { Cell, Effects } from './fx';
import { Gore } from './gore';
import { CORE_PINS, type Hud } from './hud';
import { cues } from './takes';
import type { Input } from './input';
import { hasThumper } from '@shared/thumper';
import { LOADER_WHEEL_MS, Loader, ThumperHud } from './thumper-view';
import { keyName, ropeFor, settings, SLING } from './settings';
import { Arms, GunRig, Models, Soldier, looksFrom } from './soldier';
import { CreateLineSystem } from '@babylonjs/core/Meshes/Builders/linesBuilder';
import type { LinesMesh } from '@babylonjs/core/Meshes/linesMesh';
import { propsOf } from './props';
import { RocketsView } from './rockets';
import { PODS } from '@shared/pods';
import { PodsView, junkVeil } from './pods';
import { HeavyBatteries } from './battery-view';
import { emitBackfireFx } from './bonnet-fx';
import { CrateView } from './crate-view';
import { FlareView, type FlareLike } from './flare-view';
import { GarageUI } from './garage';
import { LoosePartView } from './loose-view';
import { SocketView } from './socket-view';
import { LATCH, hasSling } from '@shared/sling';
import { Mount } from '@shared/upgrades';
import { SOCK_IN, SOCK_OUT, SOCK_PICK, seatBlocked, socketAt } from '@shared/socket';
import { LightPriority, movingLights } from './moving-lights';
import { air } from './scenery-material';
import type { ModulePreview } from './truck-modules';
import { loadProfile, recordBlueprint } from './profile';
import { MomentRecorder } from './clips';
import { Spear, spearInHand, spears } from '@shared/harpoon';
import { HarpoonView } from './harpoon-view';
import { LootView } from './loot-view';
import { BOLT_PART, FIT, PARTS_MOUNT, Rig, upName } from '@shared/workshop';
import { Up, power as upPower } from '@shared/upgrades';
import { dials } from '@shared/upgrades';
import { LevelView, useDrawList, type Stage, type Time, type Weather } from './stage';

export interface NetOptions { rttMs: number; lossPct: number; bots: number; wave?: number; leg?: LegSpec; open?: OpenSpec }
/** A leg to play and what drives onto it. */
export interface Trip { leg?: LegSpec; road?: RoadSetup; open?: OpenSpec; online?: Online }
export type { DummyKind, Mode };
interface Loose { id: number; owner: number; bit: number; mesh: Mesh; rot: Quaternion; axis: Vector3; spin: number; x: number; y: number; z: number; dock: number; bled: boolean; gun?: GunRig; stand?: Tripod; /** How far the stand is open, 0 to 1. */ open: number; /** An arm: its hand and shoulder, as seen from its middle. */ hand?: Vector3; root?: Vector3; /** Which way it was built. */ yaw: number }

const floorTrace = newTrace();
const v3 = { x: 0, y: 0, z: 0 }, w3 = { x: 0, y: 0, z: 0 };
/** A muzzle and where it points. */
const w3way = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 1 };
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
/** Headlight warning level: 0 ok, 1 warn (one dead/flickering, or both dead in daytime), 2 bad (both dead at dusk/night). */
function lampTrouble(tr: { lampL: number; lampR: number; glass: ArrayLike<number> }): 0 | 1 | 2 {
  const lDead = tr.lampL <= 0.05 || (tr.glass[Pane.LAMP_L] ?? 0) >= 3;
  const rDead = tr.lampR <= 0.05 || (tr.glass[Pane.LAMP_R] ?? 0) >= 3;
  if (lDead && rDead) return air.night >= 0.25 ? 2 : 1;
  if (lDead || rDead || tr.lampL < 0.75 || tr.lampR < 0.75) return 1;
  return 0;
}
/** Muzzle flash size by kind of gun; a suppressor all but hides it. */
const flashOf = (d: WeaponDef): number => (d.noise < 150 ? 0.25 : d.pellets > 1 ? 1.5 : d.key === 'pistol' ? 0.7 : 1);

export class Game {
  readonly stage: Stage;
  readonly input: Input;
  readonly hud: Hud;
  readonly sound = new Sound();
  readonly fx: Effects;
  readonly gore: Gore;
  readonly arms: Arms;
  readonly soldiers = new Map<number, Soldier>();
  // Everything about the current level; `start` replaces it.
  readonly link = new HostLink();
  session!: ClientSession;
  me!: Soldier;
  mode: Mode | null = null;
  level!: Level;
  private view: LevelView | null = null;
  /** The open road: its ground as the rules know it, what builds it, and how it is drawn. */
  private land: Land | null = null; private stream: Stream | null = null; private ground: Ground | null = null;
  readonly trucks: Trucks;
  readonly crowd: Crowd;
  readonly ultFx: UltFx;
  readonly crates: CrateView;
  readonly harpoons: HarpoonView;
  readonly loot: LootView;
  readonly batteries: HeavyBatteries;
  readonly looseParts: LoosePartView; private readonly socketView: SocketView;
  readonly flareView: FlareView;
  readonly garage: GarageUI;
  private garagePreview: ModulePreview | null = null;
  private flareOrder = 0;
  private lastFlareSeq = 0;
  private bayCam = 0;
  private readonly submitFlare = (x: number, y: number, z: number, radius: number, r: number, g: number, b: number): void => {
    movingLights.addPoint(LightPriority.FLARE, x, y, z, radius, r, g, b, this.flareOrder++);
  };
  readonly recorder = new MomentRecorder();
  private readonly recBuf = { t: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, speed: 0, hull: 1, fuel: 1, hp: 100, seat: 0, event: 0 };
  private recWasAlive = true;
  private recPrevSpeed = 0;
  private lastFound = 0;
  private col!: Collider;
  /** Third person when true. */
  third = false;
  /** The same for the truck: seen from behind it. */
  outside = false;
  private readonly chase = new Chase();
  private readonly chaseHud = new ChaseHud(document.querySelector('#hud')!);
  /** Test camera circling the player: [yaw, pitch, distance]. */
  orbit: [number, number, number] | null = null;
  beside = 0;
  /** A camera on no shoulders: the benchmark and the pictures. */
  fly: { x: number; y: number; z: number; yaw: number; pitch: number } | null = null;
  /** Another hour or weather than the leg has. */
  look: { time: Time; weather: Weather } | null = null;
  /** Set by tests to step frames by hand. */
  paused = false;
  private menuUp = true;
  /** A menu is up: draw, but let no time pass. */
  get held(): boolean { return this.menuUp; }
  set held(on: boolean) { this.menuUp = on; this.hold(); }
  /** The worker's world stands still whenever ours does. */
  hold(): void { this.link.pause(this.menuUp || this.paused || !!this.online); }
  /** Set while playing in a room: the world is elsewhere and waits for nobody. */
  get online(): Online | undefined { return this.trip?.online; }
  dummyKind: DummyKind = 'still';
  now = 0;
  simMs = 0;
  frameMs = 0;
  readonly perf: SceneInstrumentation;
  private readonly net: NetOptions;
  readonly assets: Assets;
  readonly models: Models;
  private readonly hidden = new Set<import('@babylonjs/core/Meshes/abstractMesh').AbstractMesh>();
  private shots = new Bullets();
  /** Muzzle offset per bullet slot, so tracers leave the barrel although shots start at the eye. */
  private readonly off = new Float32Array(256 * 4);
  private readonly loose = new Map<number, Loose>();
  private readonly cmd = newCmd();
  private acc = 0;
  private dead = 0; private roll = 0; private dip = 0; private fov = 1.1; private shake = 0; private stepBob = 0; private pulse = 0;
  private readonly cam = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
  private lastWall = NaN;
  private message = '';
  private messageT = 0;
  private readonly hookAt = newHook();
  private readonly hooks: Mesh[] = [];
  private hooksUsed = 0;
  /** Ropes winding back in: from a point, or with a torn limb on the end. */
  private readonly tails = new Map<number, { x: number; y: number; z: number; t: number; full: number; part: number }>();
  private readonly ropeWas = new Map<number, number>();

  readonly squad: SquadHud;
  readonly marks: Marks;
  readonly rockets: RocketsView;
  readonly pods: PodsView;
  readonly road: RoadHud;
  readonly roadmap: RoadMap;
  readonly lineup = new Lineup(this);
  /** A leg is over; said a moment after it ends. */
  onLeg: (r: LegResult) => void = () => {};
  /** A skirmish played alone is over: held or not, and the last wave. */
  onStand: (won: boolean, wave: number) => void = () => {};
  /** The Long Haul is over: kilometres run, and the best so far. */
  onHaulOver: (km: number, best: number) => void = () => {};
  /** A trip down the open road came to its end, some moments ago. */
  onTripOver: (won: boolean, km: number, seconds: number) => void = () => {};
  readonly chatter = new Chatter(this.sound);
  /** What everybody gets for this run (told at its end). */
  readonly awards: (Award & { id: number })[] = [];
  private ended = 0;
  private haulView: HaulView | null = null;
  /** What lies between the stops of a road trip. */
  private happenings: HappeningsView | null = null;
  trip: Trip | undefined;
  /** Bodies whose head went its own way: they fall and stay for a while. The same few are used again and again. */
  private readonly husks: { body: Soldier; view: View; t: number }[] = [];
  private husk = 0;
  constructor(stage: Stage, assets: Assets, hud: Hud, input: Input, net: NetOptions) {
    this.stage = stage;
    this.hud = hud;
    this.thumpHud = new ThumperHud(document.querySelector('#hud')!);
    this.squad = new SquadHud(document.querySelector('#hud')!);
    this.marks = new Marks(document.querySelector('#hud')!);
    this.input = input;
    this.net = net;
    this.assets = assets;
    looksFrom(lookOfBody);
    this.models = new Models(stage, assets);
    this.fx = new Effects(stage);
    this.gore = new Gore(stage, this.fx);
    this.rockets = new RocketsView(this.fx, this.sound);
    this.pods = new PodsView(this.stage, this.fx, this.sound);
    this.trucks = new Trucks(stage, this.fx, this.sound);
    this.crates = new CrateView(stage); this.harpoons = new HarpoonView(stage); this.loot = new LootView(stage); this.batteries = new HeavyBatteries(stage);
    this.looseParts = new LoosePartView(stage); this.socketView = new SocketView(stage);
    this.flareView = new FlareView(stage, this.fx);
    this.garage = new GarageUI({
      onMove: (from, to) => this.input.op(Op.FIT_MOVE, from | (to << 4)),
      onLook: (kind, val) => this.input.op(Op.LOOK, kind | (val << 3)),
      onPreview: (p) => { this.garagePreview = p; },
      onClose: () => { this.garagePreview = null; this.input.active = true; },
    });
    this.crowd = new Crowd(stage, this.fx, this.gore, this.sound);
    this.ultFx = new UltFx(stage, this.fx, this.sound);
    this.ultFx.floor = (x, y, z) => (this.land ? this.land.height(x, z) : this.floorAt(x, y, z)); this.ultFx.body = (id) => this.viewOf(id) ?? null;
    void this.ultFx.warm();
    this.road = new RoadHud(document.querySelector('#hud')!, this.models, this.fx);
    this.roadmap = new RoadMap(document.querySelector('#hud')!);
    this.link.onResult = (q) => { const { gen } = this; setTimeout(() => { if (gen === this.gen) this.onLeg(q); }, 2600); };
    for (let i = 0; i < 8; i++) { const m = this.models.copy(this.models.hook, `hook${i}`, null); m.rotationQuaternion = Quaternion.Identity(); m.setEnabled(false); this.hooks.push(m); }
    this.arms = new Arms(this.models, 0);
    useDrawList(stage.scene, this.hidden);
    this.perf = new SceneInstrumentation(stage.scene);
    this.perf.captureFrameTime = true;
    const ring = (w: Wheel): void => { input.onMove = (x, y) => w.point(x, y); input.onScroll = (by) => w.cycle(by); };
    input.onAction = (a) => {
      if (a === 'camera') { if (this.session.s.seat && placeOf(this.session.s.seat) < CRADLE) this.outside = !this.outside; else this.third = !this.third; }
      else if (a === 'help') hud.toggleHelp();
      else if (this.squad.open && a.startsWith('weapon')) this.squad.choose(a === 'weapon1' ? 1 : a === 'weapon2' ? 2 : 0);
      else if (a === 'command' && this.squad.on && this.bare) input.op(Op.TAKE_OVER);
      else if (a === 'command') { if (this.squad.on && this.session.self.alive) { this.closeWheels(); this.squad.show(this.now); ring(this.squad.wheel); } }
      else if (a === 'map') { if (this.mode === 'open') this.roadmap.toggle(this.stream?.road ?? null, this.stream?.road.length ?? 'short'); else this.road.showMap(); }
      else if (a === 'power') this.power();
      else if (a === 'interact') {
        if (this.squad.on && !this.session.self.alive) input.op(Op.TAKE_OVER);
        else if (this.session.self.alive && this.session.s.seat && placeOf(this.session.s.seat) < CRADLE && !this.session.job && !this.squad.open) { this.seatAt = performance.now(); this.loader.on = this.loadBeat() > 0; }
      }
      else if (a === 'magnet' && this.session.self.alive && this.session.truck) {
        const seat = placeOf(this.session.s.seat);
        if (seat === Seat.DRIVER || seat === Seat.PASSENGER) {
          const car = this.session.truck;
          if (upPower(car.kit, Up.CAGES) > 0) {
            if (car.shockCd <= 0 && car.charge > 0.12) input.op(Op.SHOCK_CAGE);
            else {
              this.sound.play('dry_fire', 0.4, 0.75);
              this.say(car.shockCd > 0 ? `Shock cage recharging (${Math.ceil(car.shockCd)} s)` : 'Battery too low for shock cage', 2);
            }
          }
        }
      }
      else if (a === 'ping' && this.session.self.alive && !this.squad.open) this.askAt = performance.now();
    };
    input.onLetGo = (a) => {
      if (a === 'interact' && this.seatAt) {
        const up = this.seatMode && this.wheel.open;
        this.seatAt = 0; this.seatMode = false;
        // The loader's key went to the server as it was pressed: a tap is a tap there already.
        if (!up && !this.loader.on) this.tapped = 3;
        if (up) {
          input.onMove = input.onScroll = null;
          this.wheel.close();
          this.seatDo(this.wheel.inner, this.wheel.pick);
        }
      }
      if (a === 'ping' && this.askAt) {
        const up = !this.seatMode && this.wheel.open;
        this.askAt = 0;
        input.onMove = input.onScroll = null;
        if (up) { this.wheel.close(); this.bodyDo(this.wheel.inner, this.wheel.pick); } else input.op(Op.PING);
      }
      if (a !== 'command' || !this.squad.open) return;
      input.onMove = input.onScroll = null;
      const s = this.session.s, m = this.squad.mark, at = solveAim(s, s.yaw, s.pitch, this.col, this.session.see(), newAim()), who = at.who >= 0 ? this.viewOf(at.who) : undefined;
      const o = this.squad.release(this.now, !!who && !allied(who.team, this.session.team));
      if (!o) return;
      input.op(o.op, o.group);
      m.x = at.x; m.y = at.y; m.z = at.z; m.t = 6;
      this.squad.say(o.text, false, o.icon);
    };
    input.onClear = () => this.closeWheels();
    // Something to look at behind the start menu.
    this.start('range');
    this.mode = null;
  }

  /** What your own body can do, on one key. */
  private readonly wheel = new Wheel(document.querySelector('#hud')!);
  /** When the key went down (0 when it is up): a tap points things out, a hold opens the ring. */
  private askAt = 0;
  /** Car mode hold-X seat picker state. */
  private seatAt = 0;
  /** How often each trouble has come up this run. */
  private readonly known = new Uint8Array(16);
  /** The loader beside the Thumper: the same key loads as long as there is something to load. */
  private readonly loader = new Loader(); private readonly thumpHud: ThumperHud;
  private loadBeat(): number {
    const s = this.session.s, t = this.session.truck, seat = s.seat ? placeOf(s.seat) : -1;
    let gunner = false;
    if (seat === Seat.RIGHT) for (const r of this.session.remotes.values()) if (r.view.present && r.view.seat === s.seat - Seat.RIGHT + Seat.GUNNER) gunner = true;
    return this.loader.beat(t, seat, gunner);
  }
  /** Ticks left of a tap on the use key that is being passed on. */
  private tapped = 0;
  private seatMode = false;
  private seatTargets: { op: number; arg: number; off?: boolean; sub?: { op: number; arg: number }[]; /** Done on this machine alone. */ own?: () => void }[] = [];
  private closeWheels(): void { this.askAt = 0; this.seatAt = 0; this.seatMode = false; this.wheel.close(); this.squad.close(); this.input.onMove = this.input.onScroll = null; }
  /** Car mode hold-X radial menu: seats, road flares, searchlight/plough controls, overclock, or get out. */
  private seatWheel(): void {
    const s = this.session.s, truck = this.session.truck;
    if (!s.seat || !truck || this.session.job) { this.seatAt = 0; return; }
    const cur = placeOf(s.seat);
    const hasRoof = upPower(truck.kit, Up.PLATFORM) > 0;
    const seatIcons: Icon[] = ['road', 'people', 'guns', 'move', 'move', 'move', 'cover'];
    const labels = ['Driver', 'Passenger', 'Gunner', 'Bed left', 'Bed right', 'Bed rear', 'Roof'];
    const slices: Slice[] = [];
    this.seatTargets = [];
    for (let k = 0; k < SEATS; k++) {
      if ((k === Seat.ROOF && !hasRoof) || seatBlocked(truck.kit, k)) continue;
      let takenBy = '';
      for (const r of this.session.remotes.values()) {
        if (r.view.present && r.view.seat === s.seat - cur + k) { takenBy = nameOf(r.view.id, r.view.team); break; }
      }
      const isMe = k === cur;
      slices.push({ icon: seatIcons[k] ?? 'road', text: isMe ? `${labels[k]} (you)` : takenBy ? `${labels[k]} · ${takenBy}` : labels[k], off: isMe });
      this.seatTargets.push({ op: Op.SEAT_PICK, arg: k, off: isMe });
    }
    // The arm socket, from the bed beside it: one's own arm goes in, or comes back.
    if ((cur === Seat.LEFT || cur === Seat.RIGHT || cur === Seat.REAR) && socketAt(truck.kit) >= 0) {
      const out = truck.socketOwner === this.session.id, off = !out && (truck.socketOwner >= 0 || !(s.mask & LimbBit.ARM_R));
      slices.push({ icon: 'arm', text: out ? 'Take arm back' : 'Lend arm to gun', off });
      this.seatTargets.push({ op: Op.SEAT_PICK, arg: SOCK_PICK, off });
    }
    if (cur >= Seat.GUNNER && cur <= Seat.REAR && hasSling(truck.kit)) { slices.push({ icon: 'sling', text: 'Lie in sling', off: truck.docked >= 0 }); this.seatTargets.push({ op: Op.SEAT_PICK, arg: DOCK_SEAT, off: truck.docked >= 0 }); }
    // Stage 4: Road flare from any seat.
    slices.push({ icon: 'flare', text: `Flare (${truck.flares})`, off: truck.flares <= 0 });
    this.seatTargets.push({ op: Op.FLARE, arg: 0, off: truck.flares <= 0 });
    // Stage 4: Passenger searchlight toggle.
    if (cur === Seat.PASSENGER && upPower(truck.kit, Up.LIGHTS) > 0) {
      slices.push({ icon: 'searchlight', text: truck.search ? 'Searchlight off' : 'Searchlight on', off: !truck.search && truck.charge < 0.05 });
      this.seatTargets.push({ op: Op.SEARCHLIGHT, arg: 0, off: !truck.search && truck.charge < 0.05 });
    }
    // Slice 18: the gunner's other weapon, and the line cut by anybody aboard.
    if (cur === Seat.GUNNER && spears(truck.kit) > 0) { const on = this.input.slot === 1; slices.push({ icon: on ? 'guns' : 'harpoon', text: on ? 'Gun' : 'Harpoon' }); this.seatTargets.push({ op: Op.NONE, arg: 0, own: () => { this.input.slot = on ? 0 : 1; } }); }
    if (this.session.reels.some((r) => r.truck === truck.id && r.phase === Spear.HELD)) { slices.push({ icon: 'cut', text: 'Cut line' }); this.seatTargets.push({ op: Op.CUT_LINE, arg: 0 }); }
    if (cur === Seat.DRIVER && !truck.dead) { slices.push({ icon: 'horn', text: 'Horn', off: truck.charge < 0.02 }); this.seatTargets.push({ op: Op.HORN, arg: 0, off: truck.charge < 0.02 }); }
    // Stage 4: Driver ram plough elevation submenu (Low=1, Mid=0, High=2).
    if (cur === Seat.DRIVER && upPower(truck.kit, Up.PLOUGH) > 0) {
      const pName = truck.plough === 1 ? 'Low' : truck.plough === 2 ? 'High' : 'Mid';
      const nextPos = truck.plough === 1 ? 0 : truck.plough === 0 ? 2 : 1;
      slices.push({
        icon: 'plough',
        text: `Plough: ${pName}`,
        more: [
          { icon: 'plough', text: 'Low (scoop)', off: truck.plough === 1 },
          { icon: 'plough', text: 'Mid (travel)', off: truck.plough === 0 },
          { icon: 'plough', text: 'High (shield)', off: truck.plough === 2 },
        ],
      });
      this.seatTargets.push({
        op: Op.PLOUGH_POS,
        arg: nextPos,
        sub: [
          { op: Op.PLOUGH_POS, arg: 1 },
          { op: Op.PLOUGH_POS, arg: 0 },
          { op: Op.PLOUGH_POS, arg: 2 },
        ],
      });
    }
    const fast = Math.hypot(truck.now[TRUCK_POSE.VX], truck.now[TRUCK_POSE.VX + 2]);
    if (cur !== Seat.DRIVER && fast >= 0.8 && !truck.dead) {
      slices.push({ icon: 'power', text: 'Overclock' });
      this.seatTargets.push({ op: Op.OVERCLOCK_JOB, arg: 0 });
    }
    slices.push({ icon: 'exit', text: fast < 15 / 3.6 ? 'Get out' : 'Bail out' });
    this.seatTargets.push({ op: Op.SEAT_PICK, arg: 255 });
    this.seatMode = true;
    this.wheel.show(slices, 'Truck & seats');
    this.input.onMove = (x, y) => this.wheel.point(x, y);
    this.input.onScroll = (by) => this.wheel.cycle(by);
  }
  private seatDo(inner: number, pick: number): void {
    if (pick < 0) return;
    if (inner >= 0) {
      const sub = this.seatTargets[inner]?.sub?.[pick];
      if (sub) this.input.op(sub.op, sub.arg);
      return;
    }
    const t = this.seatTargets[pick];
    if (!t || t.off) return;
    if (t.own) { t.own(); return; }
    this.input.op(t.op, t.arg);
  }
  private bodyWheel(): void {
    const s = this.session.s, d = this.session.guns[s.weapon], riding = !!this.session.truck;
    if (this.bare || !machine(this.session.team)) return;
    const slices: Slice[] = [
      { icon: 'turret', text: s.mask & LimbBit.ARM_R ? 'Plant turret' : 'Turret is out' },
      { icon: 'light', text: riding ? `Radio (${this.session.truck!.radio ? this.session.truck!.radio : 'off'})` : (d.laser || d.light ? 'Light' : 'No light'), off: !riding && !d.laser && !d.light },
      { icon: 'hand', text: 'Gestures', more: [{ icon: 'five', text: 'High five' }, { icon: 'salute', text: 'Salute' }, { icon: 'hand', text: 'Wave' }, { icon: 'shrug', text: 'Shrug' }] },
      { icon: 'head', text: this.session.garageOpen ? 'Garage' : riding ? 'Dock on truck' : s.mask & LimbBit.HEAD ? 'Throw head' : 'Head is out' },
    ];
    if (!riding) {
      let hasFlare = false;
      for (const t of this.session.trucks) if (t.present && !t.dead && t.flares > 0) { hasFlare = true; break; }
      slices.push({ icon: 'flare', text: hasFlare ? 'Throw flare' : 'No flares', off: !hasFlare });
    }
    this.wheel.show(slices, riding ? 'Truck / Body' : 'Body');
    this.input.onMove = (x, y) => this.wheel.point(x, y); this.input.onScroll = (by) => this.wheel.cycle(by);
  }
  /** One slice of that ring, or of the gestures inside it. */
  private bodyDo(inner: number, pick: number): void {
    const { input } = this, s = this.session.s, back = `Hold ${keyName(settings.binds.magnet)} to call it back`, riding = !!this.session.truck;
    if (pick < 0) return;
    if (inner >= 0 || pick === 2) { input.op(Op.EMOTE_1 + (inner >= 0 ? this.emote = pick : this.emote)); this.boomFor = 1.9; }
    else if (pick === 0) { if (s.mask & LimbBit.ARM_R) input.op(Op.SENTRY); else this.say(back); }
    else if (pick === 3) {
      if (this.session.garageOpen) { this.openGarage(); }
      else if (riding) { input.op(Op.DOCK, 0); }
      else if (s.mask & LimbBit.HEAD) input.op(Op.THROW_HEAD); else this.say(back);
    } else if (pick === 4 && !riding) {
      input.op(Op.FLARE);
    } else if (riding) { input.op(Op.RADIO); }
    else { const d = this.session.guns[s.weapon]; if (d.laser || d.light) { input.op(Op.LIGHT); this.sound.play('dry_fire', 0.3, 1.5); } }
  }
  private openGarage(): void {
    const t = this.session.truck ?? this.session.trucks.find((q) => q.present && q.garageOpen);
    if (!t) return;
    this.input.active = false; this.input.clear();
    if (document.pointerLockElement) document.exitPointerLock();
    this.garage.open();
    this.syncGarage(t);
  }
  private readonly dialBuf = new Float32Array(TRUCK_SIZE);
  private syncGarage(t: (typeof this.session.trucks)[number]): void {
    const b = this.dialBuf;
    b[T.TEMP] = t.temp; b[T.FUEL] = t.fuel; b[T.WEAR] = t.wear; b[T.ENGINE] = t.engine; b[T.RADIATOR] = t.radiator; b[T.SUMP] = t.sump; b[T.TANK] = t.tank;
    this.garage.update(t.kit, t.looks, t.habits, this.session.road?.loot ?? 0, dials(b, t.hull));
  }
  /** Only the head is left: holding interact, with nothing to use, ends it. */
  private giveUp = 0;
  /** Back where the level starts; for practice. */
  toStart(): void { this.link.control({ k: 'respawn' }); }

  /** Load a level fresh: new world, new server, new client. */
  private gen = 0;
  start(mode: Mode, trip?: Trip): void {
    this.gen++;
    for (const q of [...this.soldiers.values(), ...(this.me ? [this.me] : [])]) { this.stopCasting(q); q.dispose(); }
    this.soldiers.clear();
    this.hidden.clear(); this.behind.clear();
    for (const l of [...this.loose.values()]) this.dropLoose(l);
    this.shots = new Bullets();
    this.fx.clear();
    this.gore.clear(); Ragdoll.clear();
    this.marks.clear();
    this.rockets.clear();
    for (const h of this.husks) { h.t = 0; h.body.skin.root.setEnabled(false); }
    this.tails.clear();
    this.acc = 0;
    this.message = ''; this.known.fill(0);
    const { net } = this, leg = mode === 'road' ? trip?.leg ?? net.leg ?? { seed: 1, node: 0, kind: 'town' as const, act: 1 as const } : undefined, open = mode === 'open' ? trip?.open ?? net.open ?? { seed: 1 + Math.floor(Math.random() * 1e6), trucks: 1, length: 'short', trip: true } : undefined, level = levelOf(mode, leg, open);
    this.awards.length = 0; this.ended = 0; this.chatter.clear(); this.garage.close(); this.lastFound = 0; this.lastFlareSeq = 0; this.bayCam = 0;
    this.socketView.clear(); this.looseParts.update(EMPTY_LOOSE); this.flareView.update(EMPTY_FLARES, 0);
    this.trucks.clear(); this.crowd.clear(); this.ultFx.clear(); this.coach?.dispose(); this.coach = null; this.haulView?.dispose(); this.haulView = null; this.happenings?.dispose(); this.happenings = null; this.ground?.dispose(); this.ground = null; this.land = null; this.stream = null; this.input.drive(null); this.roadmap.hide();
    if (level !== this.level) {
      this.view?.dispose();
      this.view = open ? null : new LevelView(this.stage, [...level.brushes, ...propsOf(level)]);
    }
    const made = leg && legOf(leg);
    const conds = open?.conditions ?? [];
    const baseMood = this.look ?? made ?? { time: 'day' as const, weather: 'clear' as const };
    const time: Time = conds.includes('night') ? 'night' : baseMood.time;
    const weather: Weather = conds.includes('thick-fog') ? 'dust' : baseMood.weather;
    this.stage.mood(time, weather, open ? 'open' : trip?.leg?.kind ?? this.net.leg?.kind); this.sound.air(weather);
    this.openWeather = weather; this.openNightLock = conds.includes('night'); this.moodAt = 0;
    this.recorder.clear();
    if (open) this.recorder.setSeed(open.seed);
    this.gore.wet = weather === 'rain';
    this.mode = mode;
    this.trip = trip;
    this.squad.reset(mode === 'skirmish' || mode === 'road');
    this.closeWheels();
    this.level = level;
    if (open) {
      const track = open.track ?? 'desert';
      this.crowd.track = track;
      this.land = new Land(); this.stream = new Stream(open.seed, this.land, 3, 2, open.length ?? 'short', open.haul, track, open.dead); this.stream.step(0, START);
      this.ground = new Ground(this.stage, this.stream.road, this.land, settings.graphics === 'low'); this.ground.update(0, 2, START, settings.graphics === 'low', true);
      if (open.haul) { this.haulView = new HaulView(this.stage, this.stream.road, this.land, (t, s) => this.say(t, s)); this.haulView.onOver = (km, best) => this.onHaulOver(km, best); }
      if (!open.haul && !settings.firstDrive) this.coach = new Coach(document.querySelector('#hud')!, this.stream.road);
      if (!open.haul) this.happenings = new HappeningsView(this.stage, this.stream.road, this.land, document.querySelector('#hud')!, this.sound, this.submitFlare);
    }
    this.col = this.gore.col = Ragdoll.col = this.land ?? new Collider(level.brushes);
    const crew = trip?.road?.crew ?? (leg ? newRun(leg.seed, []).crew : []);
    // Bodies are numbered in the order they climb out; those lost for good are not there.
    nameCrew(leg ? [...crew.filter((c, i) => !i || c.state !== 'lost').map((c) => trip?.road?.nicknames[c.slot] ?? c.name)] : []);
    wearCrew(leg ? crew.filter((c, i) => !i || c.state !== 'lost').map((c) => c.look ?? lookFor(c.name)) : []);
    this.road.reset(made ?? null, trip?.road?.mode ?? 'road', this.col);
    nameFriends(new Map());
    ropeFor(!trip?.online && mode === 'yard');
    if (!trip?.online) {
      const openWithBp = open ? { ...open, sling: SLING, blueprints: open.blueprints ?? [loadProfile().blueprints] } : undefined;
      this.link.start({ mode, rttMs: net.rttMs, lossPct: net.lossPct, bots: net.bots, wave: net.wave, leg, open: openWithBp, road: trip?.road, seed: Math.floor(Math.random() * 1e9), difficulty: settings.difficulty, rules: this.rules, tuning: { GRAPPLE: { ...GRAPPLE } } });
    }
    this.session = new ClientSession(level, this.col, trip?.online ?? this.link);
    this.hold();
    this.session.onEvent = (e) => this.event(e);
    this.session.onShift = (dx, dz) => this.shift(dx, dz);
    this.me = new Soldier(this.models, 0, 0, true);
    // Rehearsed now, so that the first limb lost in a fight is not also the first ever made.
    for (let i = 0; i < 6; i++) this.me.bake(i & 1 ? LimbBit.ARM_L : LimbBit.LEG_R, this.stage).dispose();
    this.bodyId = -1;
    this.carry();
    this.input.yaw = level.spawn.yaw;
    this.input.pitch = 0;
    this.applySettings();
  }
  /** The open road's frame was moved: everything that is only drawn goes along. */
  private shift(dx: number, dz: number): void {
    if (!this.land) return;
    this.land.origin(this.session.originX, this.session.originZ); this.ground!.moved(); this.trucks.shift(dx, dz); this.crowd.shift(dx, dz); this.ultFx.shift(dx, dz); this.harpoons.shift(dx, dz);
    this.fx.move(dx, dz); this.gore.move(dx, dz); this.marks.move(dx, dz); this.rockets.move(dx, dz); Ragdoll.move(dx, dz);
    for (const l of this.loose.values()) { l.x += dx; l.z += dz; }
    for (const p of [...this.tails.values(), ...this.lastHook.values(), ...this.husks.map((h) => h.view), this.cam]) { p.x += dx; p.z += dz; }
    const b = this.shots; for (let k = 0; k < b.count; k++) { b.x[b.live[k]] += dx; b.z[b.live[k]] += dz; }
  }
  /** Down to a head, one way or another. */
  private get bare(): boolean { const s = this.session.s; return s.alive === 1 && s.mask === LimbBit.HEAD; }
  private get rules() { return { hurt: settings.hurt, jams: settings.jams, heat: settings.heat }; }
  /** Change a tuning number on both sides. */
  tune(group: string, key: string, value: number): void { tune(group, key, value); this.link.control({ k: 'tune', group, key, value }); }
  applySettings(): void {
    this.chatter.on = settings.voices;
    this.link.control({ k: 'rules', rules: this.rules });
    this.link.control({ k: 'difficulty', difficulty: settings.difficulty });
    this.session.leakScale = DIFFICULTY[settings.difficulty].leak;
    setEnemyOutlines(settings.enemyOutlines);
    const low = settings.graphics === 'low';
    this.stage.preset(low);
    this.fx.low = this.gore.low = low;
    this.gore.on = settings.gore;
    if (!settings.gore) this.gore.clear();
  }

  /** Ask the server for the guns chosen at the bench. */
  carry(): void { const l = loadout(settings.loadout); if (l) this.session.request(l); }

  /** Sandbox: one more dummy, on the ground where the player is looking. */
  addDummy(): void {
    if (this.others > 23) { this.say('That is enough dummies'); return; }
    const s = this.session.s, a = solveAim(s, s.yaw, Math.max(0.02, s.pitch), this.col, this.session.see(), newAim());
    const back = 0.8 / Math.max(1, Math.hypot(a.x - s.x, a.z - s.z)), far = Math.min(1, 25 / Math.max(1, Math.hypot(a.x - s.x, a.z - s.z))) - back;
    const x = s.x + (a.x - s.x) * far, z = s.z + (a.z - s.z) * far, top = Math.max(a.y, s.y) + 1.5;
    const drop = this.col.sweep(x, top, z, 0, -30, 0, 0.35, 0, newTrace()).t * 30;
    this.link.control({ k: 'dummy', kind: this.dummyKind, x, y: top - drop - 0.35, z, yaw: Math.atan2(s.x - x, s.z - z) });
  }
  clearDummies(): void { this.link.control({ k: 'clear' }); }
  /** Other bodies in play. */
  get others(): number { let n = 0; for (const r of this.session.remotes.values()) n += Number(r.view.present); return n; }

  /** Advance our own side one tick, exactly as the frame loop does. The server keeps its own time. */
  tick(): void {
    const t0 = performance.now();
    this.input.drive(this.session.driving ? this.session.own : null);
    this.input.fill(this.cmd);
    // In a seat the server hears of the key only once it is known to be a tap: a hold opens the wheel, and a press cut short by it would read as one and put you out.
    if (this.loader.on && (!this.seatAt || this.seatMode)) this.loader.on = false;
    this.loader.tick(this.loader.on, DT, this.loadBeat());
    if ((this.seatAt || this.seatMode) && !this.loader.on) this.cmd.buttons &= ~Btn.USE;
    else if (this.tapped > 0) { this.tapped--; this.cmd.buttons |= Btn.USE; }
    // Stage 4 item 12: passenger holding the searchlight cannot fire while aiming the beam.
    if (this.session.truck && placeOf(this.session.s.seat) === Seat.PASSENGER && this.session.truck.search) {
      this.cmd.buttons &= ~(Btn.FIRE | Btn.ADS);
    }
    this.stream?.step(this.session.s.z, this.session.s.z);
    // Behind cover one always looks over the shoulder.
    if ((this.third && !this.session.s.seat) || this.session.s.cover || this.session.s.cgt > 0) this.cmd.buttons |= Btn.THIRD;
    if (this.session.s.cover === 2 && (this.cmd.buttons & Btn.FIRE) !== 0 && (this.cmd.buttons & Btn.ADS) === 0 && !this.coverHinted) {
      this.coverHinted = true;
      this.say(`Hold ${keyName(settings.binds.aim)} to peek around high cover`, 3.5);
    }
    this.paint();
    this.session.tick(this.now, this.cmd);
    this.now += DT;
    this.simMs = lerp(this.simMs, performance.now() - t0, 0.05);
    this.flyShots();
    this.followWall();
  }

  private coverHinted = false;
  private openWeather: Weather = 'clear';
  private openNightLock = false;
  private moodAt = 0;
  /** The power key: paint a spot first if it needs one, and again to fire. */
  private power(): void {
    const s = this.session.s, f = this.ultFx;
    if (!s.alive || !s.powerId) return;
    if (s.powerCd > 0 || s.power - ULT_DEFS[s.powerId].cost < LOW_POWER) { this.sound.play('dry_fire', 0.4, 0.7); return; }
    if (!AIMED.has(s.powerId)) this.input.op(Op.POWER_FIRE);
    else if (!f.aiming) { f.aiming = true; this.sound.play('switch', 0.5, 1.5); }
    else if (f.good) { f.aiming = false; this.input.op(Op.POWER_FIRE); } else this.sound.play('dry_fire', 0.4, 0.7);
  }
  /** While a spot is being painted the trigger fires the ultimate and the sights call it off; neither reaches the gun until let go. */
  private swallow = 0;
  private readonly lastHit = { x: 0, y: 0, z: 0 };
  private paint(): void {
    const c = this.cmd, f = this.ultFx, press = c.buttons & (Btn.FIRE | Btn.ADS);
    if (f.aiming && press && !this.swallow) { this.swallow = press; if (press & Btn.FIRE) this.power(); else f.aiming = false; }
    if (this.swallow) { if (press) c.buttons &= ~(Btn.FIRE | Btn.ADS); else this.swallow = 0; } else if (f.aiming) c.buttons &= ~(Btn.FIRE | Btn.ADS);
  }

  frame(dt: number): void {
    const t0 = performance.now();
    if (!this.paused && (!this.held || this.online)) {
      this.acc = Math.min(this.acc + dt, 0.1);
      while (this.acc >= DT) { this.tick(); this.acc -= DT; }
    } else if (!this.session.ready || this.link.pending) this.session.poll();
    this.draw(dt, this.paused || (this.held && !this.online) ? 1 : this.acc / DT);
    this.stage.scene.render();
    this.frameMs = lerp(this.frameMs, performance.now() - t0, 0.05);
  }

  /** The crew where they stand, small, for the album. */
  async postcard(): Promise<Blob | null> {
    try {
      const { canvas } = this.input, was = this.orbit, out = Object.assign(document.createElement('canvas'), { width: 640, height: 360 });
      // From wherever there is room to stand back.
      const v = this.session.self, y = v.y + 1, room = (a: number, d: number): boolean => this.col.clear(v.x, y, v.z, v.x - Math.sin(a) * d, y + 0.9, v.z - Math.cos(a) * d);
      let yaw = this.input.yaw + 0.5, d = 2.2;
      find: for (const far of [7, 5, 3.4]) for (let i = 0; i < 8; i++) { const a = this.input.yaw + 0.5 + (i * Math.PI) / 4; if (room(a, far + 0.6) && room(a + 0.12, far)) { yaw = a; d = far; break find; } }
      this.orbit = [yaw, 0.14, d]; this.draw(0, 1); this.stage.scene.render();
      const k = Math.min(canvas.width / 640, canvas.height / 360);
      out.getContext('2d')!.drawImage(canvas, (canvas.width - 640 * k) / 2, (canvas.height - 360 * k) / 2, 640 * k, 360 * k, 0, 0, 640, 360);
      this.orbit = was;
      return await new Promise((ok) => out.toBlob(ok, 'image/jpeg', 0.8));
    } catch { return null; }
  }

  /** Between hand-stepped ticks: keep animation and effects moving without rendering. */
  settle(): void { this.draw(DT, 1); }

  /** Turn the view with the wall when a run carries around a corner, so the flow is not broken. */
  private followWall(): void {
    const s = this.session.s;
    if (s.move !== Move.WALLRUN) { this.lastWall = NaN; return; }
    const a = Math.atan2(s.wnx, s.wnz), d = wrapAngle(a - this.lastWall);
    if (Number.isFinite(d) && Math.abs(d) > 0.002 && !this.input.script) this.input.yaw += d * 0.9;
    this.lastWall = a;
  }

  // ---------------------------------------------------------------- drawing

  private draw(real: number, alpha: number): void {
    // The blow of one's own ultimate: the picture holds its breath, the view does not.
    const { ultFx } = this, dt = ultFx.hold > 0 ? real * 0.04 : real;
    ultFx.hold = Math.max(0, ultFx.hold - real);
    const s = this.session, v = s.self;
    if (!s.ready) return;
    s.interpolate(alpha);
    // Looking is drawn straight from the mouse, not from the last tick.
    const away = v.alive === 1 && machine(s.team) && !(v.mask & LimbBit.HEAD);
    v.yaw = away ? s.s.faceYaw : this.input.yaw;
    v.pitch = away ? 0 : this.input.pitch;
    this.trucks.floorAt = (x, z) => (this.land ? this.land.height(x, z) : 0);
    this.crowd.col = this.col;
    const heldCrate = s.crates.find((c) => c.live && c.by === s.id);
    movingLights.beginFrame(settings.graphics === 'low');
    this.trucks.update(s, this.cam, v, (this.cmd.drive & 8) !== 0, dt, this.held && !this.online, settings.graphics === 'high' && !this.third && this.chase.k < 0.3 && !this.orbit && !this.fly, settings.graphics === 'low', heldCrate?.up ?? 0, this.garage.isOpen ? this.garagePreview : null);
    this.crates.update(s.crates, s.mines, this.held && !this.online ? 0 : dt);
    this.batteries.update(s.batteries, this.bodyAt);
    this.looseParts.update(s.looseParts, this.bodyAt);
    const flares = (s as unknown as { flares?: readonly FlareLike[] }).flares ?? EMPTY_FLARES;
    if (!this.held && flares.length) {
      for (let i = 0; i < flares.length; i++) {
        const fl = flares[i];
        if (fl.live && fl.seq > this.lastFlareSeq) {
          this.lastFlareSeq = fl.seq;
          this.sound.play('flare_strike', 0.78, 0.96 + Math.random() * 0.08, fl, 38);
        }
      }
    }
    this.flareOrder = 0;
    this.flareView.update(flares, this.held && !this.online ? 0 : dt, this.submitFlare);
    this.me.grip = this.batteries.grip(s.id); this.arms.hauls = s.s.haul > 0;
    if (s.found !== this.lastFound) { this.lastFound = s.found; if (s.found) recordBlueprint(s.found); }
    if (this.garage.isOpen) {
      const gt = s.truck ?? s.trucks.find((q) => q.present && q.garageOpen);
      if (!s.garageOpen || !gt) { this.garage.close(); this.input.active = true; }
      else this.syncGarage(gt);
    }
    this.trucks.beamFor(s, this.cam, beamBuf);
    this.crowd.setBeam(beamBuf.x, beamBuf.z, beamBuf.dx, beamBuf.dz, beamBuf.cosCone, beamBuf.range, beamBuf.night);
    this.crowd.update(s, dt, settings.graphics === 'low');
    this.loot.update(s, this.fx, this.crates.turn, this.held && !this.online ? 0 : dt);
    this.harpoons.update(s, this.fx, this.trucks.floorAt, this.held && !this.online ? 0 : dt);
    const ride = this.trucks.riding(v);
    this.hitch(v, dt);
    // The feet are about to go: hop, or steer back onto the tarmac.
    if (v.tow === 1 && s.s.rtear > 0.35) this.shake = Math.max(this.shake, (s.s.rtear - 0.35) * 0.5);
    this.turnWith(v, ride, real);
    this.moveCamera(v, alpha, real, ride);
    if (this.fly) { const c = this.cam, { camera } = this.stage; Object.assign(c, this.fly); c.roll = 0; camera.position.set(c.x, c.y, c.z); camera.rotation.set(c.pitch, c.yaw, 0); camera.computeWorldMatrix(); }
    else if (!this.orbit) this.elsewhere(away);
    ultFx.dim = settings.reduceFlashes; ultFx.update(dt, real, s, this.cam); this.shake += ultFx.kick * (s.driving ? 0 : 1); ultFx.kick = 0;

    const first = this.boom < 0.35 && v.alive === 1 && !this.orbit && !this.fly && !away && s.s.on < 256;
    if (s.id !== this.bodyId) {
      // Another body is ours now: it stops being somebody else.
      const q = this.soldiers.get(s.id);
      if (q) { this.forget(q); q.dispose(); this.soldiers.delete(s.id); }
      if (this.bodyId >= 0) { this.stopCasting(this.me); this.me.dispose(); this.me = new Soldier(this.models, s.id, machine(s.team) ? 0 : 1, true); this.input.yaw = s.s.yaw; this.input.pitch = 0; this.message = ''; }
      this.bodyId = s.id;
    }
    if (s.team === 0) { const look = lookOfBody(s.id); this.me.skin.wear(look); this.arms.skin.wear(look); }
    // In a front seat or at the mount one sees one's own body, without the head it is seen from.
    const place = ride ? placeOf(v.seat) : -1, own = first && (place === Seat.DRIVER || place === Seat.GUNNER || place === Seat.PASSENGER), holds = place === Seat.DRIVER || place === Seat.GUNNER;
    this.me.ride = ride; this.me.veil = !own ? junkVeil(v.junk) : LimbBit.HEAD | (holds ? 0 : LimbBit.ARM_L | LimbBit.ARM_R | LimbBit.PLATE_ARM_L | LimbBit.PLATE_ARM_R | LimbBit.PLATE_SH_L | LimbBit.PLATE_SH_R);
    this.me.update(v, dt);
    this.me.skin.root.scaling.setAll(ultFx.size(s.id)); this.trucks.lay(v, this.me.skin.root);
    for (const m of this.me.meshes) if (first && !own) this.hidden.add(m); else this.hidden.delete(m);
    if (own) {
      for (const m of this.me.gun.all) this.hidden.add(m);
      for (const m of this.me.gun.glass) this.hidden.add(m);
    }
    const mine = s.loadoutOf(s.id);
    this.me.equip(mine); this.arms.equip(mine);
    this.arms.setVisible(first && !this.bare && !holds && onDuty(v.move) && !(v.ads > 0.86 && s.guns[v.weapon].zoom < 0.6));
    if (first && onDuty(v.move) && !holds) this.arms.update(ride || v.tow ? Object.assign(still, v, { vx: 0, vy: 0, vz: 0 }) : v, this.cam, dt, 1 - Math.min(1, s.s.rcd / GRAPPLE.cooldown), 1 - Math.min(1, s.s.scd / GRAPPLE.spearCooldown));
    for (const h of this.husks) if (h.t > 0) { if ((h.t -= dt) <= 0) h.body.skin.root.setEnabled(false); else if (h.t > HUSK - 4) h.body.update(h.view, dt); }

    for (const [id, r] of s.remotes) {
      let q = this.soldiers.get(id);
      if (!r.view.present) { if (q) { this.forget(q); q.dispose(); this.soldiers.delete(id); } continue; }
      if (!q) { q = new Soldier(this.models, id, machine(r.view.team) ? 0 : 1); this.soldiers.set(id, q); }
      this.hitch(r.view, dt);
      q.setHostile(!allied(r.view.team, s.team));
      q.equip(s.loadoutOf(id)); if (r.view.team === 0) q.skin.wear(lookOfBody(id));
      q.veil = junkVeil(r.view.junk); q.grip = this.batteries.grip(id);
      const every = this.paceOf(r.view); q.ride = this.trucks.riding(r.view); q.glide(r.view, dt, every); q.skin.root.scaling.setAll(ultFx.size(id)); this.trucks.lay(r.view, q.skin.root);
      this.offstage(q, r.view, every);
      this.drawRope(q, r.view, false, dt);
    }
    if (this.lineup.on) {
      // On the menu the squad stands in for whoever is really there.
      this.me.skin.root.setEnabled(false);
      for (const q of this.soldiers.values()) q.skin.root.setEnabled(false);
      this.lineup.update(dt);
    }
    this.drawRope(this.me, v, first, dt);
    for (let i = this.hooksUsed; i < 8; i++) this.hooks[i].setEnabled(false);
    this.hooksUsed = 0;
    this.drawLoose(dt);
    this.socketView.update(this.session.trucks, this.trucks, (id) => this.soldierOf(id));
    this.drawTracers(alpha);
    this.rockets.update(this.held ? 0 : dt);
    if (!this.lineup.on) this.pods.update(s, (id) => this.soldierOf(id), first, (q) => this.trucks.axesOf(q), this.cam, this.held ? 0 : dt);
    this.warn(dt);
    this.stage.follow(this.cam.x, this.cam.z);
    if (this.mode === 'open' && !this.orbit && (this.moodAt -= dt) <= 0) {
      this.moodAt = 0.25;
      if (this.openNightLock) this.stage.blendMood(0, 0, 1, this.openWeather, 'open');
      else { const cyc = dayCycle(this.session.serverTick * DT); this.stage.blendMood(cyc.day, cyc.dusk, cyc.night, this.openWeather, 'open'); }
    }
    this.view?.update(this.cam.x, this.cam.z, settings.graphics === 'low');
    this.ground?.update(this.stage.camera.position.x, this.stage.camera.position.y, this.stage.camera.position.z, settings.graphics === 'low', false, Math.cos(this.cam.yaw));
    this.sound.loop('buzz', this.ground ? this.ground.buzz * this.ground.buzz * 0.25 : 0);
    this.haulView?.update(dt, this.session); this.happenings?.update(dt, this.session);
    if (this.mode === 'open' && !this.haulView && (this.session.road?.phase ?? 0) >= RoadPhase.WON && this.ended < 3 && (this.ended += dt) >= 3) this.onTripOver(this.session.road!.phase === RoadPhase.WON, (this.session.s.z + this.session.originZ * CHUNK) / 1000, this.session.serverTick / 60);
    this.drawBeams(first);
    this.trucks.lamps(this.session, this.cam, settings.graphics === 'low');
    if (this.navShown) this.showNav(); else if (this.navLines.length) this.hideNav();
    if (v.alive && !this.held && !ride) { const go = Math.hypot(v.vx, v.vy, v.vz); if (go > 15) this.fx.rush(v.vx, v.vy, v.vz, clamp((go - 15) / 18, 0, 1)); }
    this.trails();
    this.working(dt);
    this.gore.update(dt);
    this.fx.update(dt);
    this.drawHud(v, dt);

    const sp = Math.hypot(v.vx, v.vy, v.vz);
    if (!this.held && this.mode === 'open' && this.session.ready) {
      const tr = this.session.truck ?? this.session.trucks.find((q) => q.present);
      const rb = this.recBuf;
      rb.t = this.now; rb.x = v.x; rb.y = v.y; rb.z = v.z; rb.vx = v.vx; rb.vy = v.vy; rb.vz = v.vz;
      rb.yaw = v.yaw; rb.pitch = v.pitch; rb.speed = sp; rb.hull = tr ? tr.hull : 1; rb.fuel = tr ? tr.fuel : 1;
      rb.hp = this.session.s.alive ? 100 : 0; rb.seat = this.session.s.seat; rb.event = 0;
      this.recorder.record(rb, dt);
      if (this.recWasAlive && !this.session.s.alive) this.recorder.tag('down', 85, 'Robot down!', 'chase');
      else if (!this.recWasAlive && this.session.s.alive) this.recorder.tag('rescue', 80, 'Back in the fight!', 'side');
      if (ride && this.recPrevSpeed - sp > 9) this.recorder.tag('crash', 75, 'Heavy truck impact', 'dash');
      this.recWasAlive = !!this.session.s.alive;
      this.recPrevSpeed = sp;
    }
    this.sound.listen(this.cam.x, this.cam.y, this.cam.z, this.cam.yaw); if (!this.held && this.mode) this.chatter.update(dt, this.session, this.cam);
    this.sound.loop('whoosh', clamp((sp - 10) / (ride ? 56 : 12), 0, 1) * (ride && !(place >= Seat.GUNNER) ? 0.24 : 0.35), 0.8 + sp * (ride ? 0.007 : 0.02));
    this.sound.loop('slide', v.move === Move.SLIDE ? 0.4 : v.tow ? clamp(sp / 40, 0.15, 0.5) : 0);
    this.sound.loop('rope', v.rope === Rope.ATTACHED ? 0.25 : 0, 0.8 + sp * 0.02);
  }
  private beep = 0;
  private readonly glints = new Map<number, number>();
  /** Where a body is drawn this frame. */
  private readonly bodyAt = (id: number): View | undefined => (id === this.session.id ? this.session.self : this.session.remotes.get(id)?.view);
  /** Signs worth a second look: a scope glinting before it fires, and a machine beeping for help. */
  private warn(dt: number): void {
    const c = this.cam, me = this.session.self;
    this.beep -= dt;
    for (const [id, r] of this.session.remotes) {
      const v = r.view;
      if (!v.present || !v.alive) continue;
      if (v.weak && machine(v.team) && allied(v.team, this.session.team) && v.vx === 0 && this.beep <= 0) { this.beep = 1.1; this.sound.play('dry_fire', 0.5, 2.2, v, 30); }
      if (allied(v.team, this.session.team) || v.ads < 0.7 || this.session.loadoutOf(id).guns[v.weapon].zoom > 0.45) continue;
      const dx = c.x - v.x, dy = c.y - v.y - v.height + 0.15, dz = c.z - v.z, d = Math.hypot(dx, dy, dz) || 1;
      if ((dx * Math.sin(v.yaw) + dz * Math.cos(v.yaw)) / d < 0.985 || d < 12) continue;
      const last = this.glints.get(id) ?? 0;
      if (this.now - last < 0.22 || !this.col.clear(v.x, v.y + v.height - 0.15, v.z, c.x, c.y, c.z)) continue;
      this.glints.set(id, this.now);
      this.fx.spawn(Cell.SMOKE, true, v.x + (dx / d) * 0.6, v.y + v.height - 0.14, v.z + (dz / d) * 0.6, 0, 0, 0, 0.12 + d * 0.006, 0.4, 0.26, 1, 0.95, 0.8, 1, 0, 0);
    }
    if (me.alive && isDown(this.session.s) && this.beep <= 0) { this.beep = 1.1; this.sound.play('dry_fire', 0.4, 2.2); }
  }
  /** Every how many frames somebody's limbs are worth moving, seen from here; 0 is not at all. */
  private paceOf(v: View): number {
    if (this.orbit && !this.fly) return 1;
    const c = this.cam, { camera } = this.stage, dx = v.x - c.x, dy = v.y + 1 - c.y, dz = v.z - c.z, d = Math.hypot(dx, dy, dz), seen = d * (camera.fov / 1.1);
    // Out of the picture; close by, the shadow may still be in it.
    if (d > 14) { const cp = Math.cos(c.pitch), ahead = dx * Math.sin(c.yaw) * cp - dy * Math.sin(c.pitch) + dz * Math.cos(c.yaw) * cp, t = Math.tan(camera.fov / 2), half = Math.atan(t * Math.hypot(1, this.stage.engine.getAspectRatio(camera))); if (ahead < d * Math.cos(Math.min(3, half + 3 / d + 0.05))) return 0; }
    return seen > 75 ? 3 : seen > 35 ? 2 : 1;
  }
  private readonly shadeless = new Set<Soldier>();
  /** Not drawn at all when well out of the picture, and no shadow from where nobody could make it out. */
  private readonly behind = new Set<Soldier>();
  private offstage(q: Soldier, v: View, every: number): void {
    const c = this.cam, dx = v.x - c.x, dz = v.z - c.z, d2 = dx * dx + dz * dz;
    const show = every > 0 || (d2 < 24 * 24 && this.stage.scene.shadowsEnabled);
    const dark = d2 > 55 * 55 || (!v.alive && !!q.rag?.asleep && d2 > 22 * 22);
    if (q.skin.root.isEnabled() !== show) q.skin.root.setEnabled(show);
    // Wholly behind the camera, such as the crew on the bed seen from the cab: not drawn, though its shadow may still fall ahead.
    const cp = Math.cos(c.pitch), back = (dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw)) * cp - (v.y + 0.9 - c.y) * Math.sin(c.pitch) < -1.5;
    if (back !== this.behind.has(q)) { if (back) { this.behind.add(q); for (const m of q.meshes) this.hidden.add(m); } else { this.behind.delete(q); for (const m of q.meshes) this.hidden.delete(m); } }
    if (dark === this.shadeless.has(q)) return;
    if (dark) { this.shadeless.add(q); this.stopCasting(q); } else { this.shadeless.delete(q); for (const m of q.meshes) this.stage.shadows.addShadowCaster(m); }
  }
  /** Out of the lists, before it is thrown away. */
  private forget(q: Soldier): void { this.stopCasting(q); this.shadeless.delete(q); if (this.behind.delete(q)) for (const m of q.meshes) this.hidden.delete(m); }
  stopCasting(q: Soldier): void { for (const m of q.meshes) this.stage.shadows.removeShadowCaster(m); }

  /** How far the shoulder camera is out: the simulation's own value, or fully out when dead. */
  private boom = 0;
  private boomFor = 0; private aside = 0;
  /** Short widening of the view when the rope bites or a boost fires. */
  private pop = 0;
  /** Sitting, the view turns with the truck, and a driver cannot look through their own back. */
  private turned = NaN;
  private turnWith(v: View, r: Riding | null, dt: number): void {
    if (!r) { this.turned = NaN; return; }
    const yaw = Math.atan2(r.axes[6], r.axes[8]), { input } = this;
    if (Number.isFinite(this.turned) && input.script?.yaw === undefined) input.yaw += wrapAngle(yaw - this.turned);
    this.turned = yaw;
    if (r.place === Seat.DRIVER) {
      const off = wrapAngle(input.yaw - yaw), far = this.outside ? 3.2 : 2.3;
      input.yaw += clamp(off, -far, far) - off; input.pitch = clamp(input.pitch, -1.1, 1.05);
      // From outside nobody has to steer the view: it comes back behind the truck by itself.
      if (this.outside && !input.script) {
        const back = this.chase.looked(wrapAngle(input.yaw - yaw), input.pitch, dt) > 1.3 && Math.hypot(v.vx, v.vz) > 3 ? 1 - Math.exp(-dt * 2.6) : 0;
        input.yaw -= wrapAngle(input.yaw - yaw) * back; input.pitch += (0.06 - input.pitch) * back;
        this.chase.left(wrapAngle(input.yaw - yaw), input.pitch);
      }
    }
    v.yaw = input.yaw; v.pitch = input.pitch;
    this.session.carry(v);
  }
  /** The head gives way as the truck pushes and brakes; metres sideways, up and ahead, and how fast. */
  private readonly nod = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, lx: 0, ly: 0, lz: 0 };
  /** Eyes in a seat. A driver's lean with the truck; whoever shoots keeps a level aim and only rolls along a little. */
  private seatCamera(v: View, r: Riding, dt: number): void {
    const c = this.cam, a = r.axes, n = this.nod, h = Math.min(dt, 0.05);
    if (h > 0) {
      const lim = (q: number) => clamp(q / h, -14, 14), ax = lim(v.vx - n.lx), ay = lim(v.vy - n.ly), az = lim(v.vz - n.lz);
      n.lx = v.vx; n.ly = v.vy; n.lz = v.vz;
      const go = (p: 'x' | 'y' | 'z', w: 'vx' | 'vy' | 'vz', push: number): void => { n[w] += (-push * 0.55 - n[p] * 130 - n[w] * 15) * h; n[p] = clamp(n[p] + n[w] * h, -0.07, 0.07); };
      go('x', 'vx', ax * a[0] + ay * a[1] + az * a[2]); go('y', 'vy', (ax * a[3] + ay * a[4] + az * a[5]) * 0.6); go('z', 'vz', ax * a[6] + ay * a[7] + az * a[8]);
    }
    c.x += a[0] * n.x + a[3] * n.y + a[6] * n.z; c.y += a[1] * n.x + a[4] * n.y + a[7] * n.z; c.z += a[2] * n.x + a[5] * n.y + a[8] * n.z;
    const rel = wrapAngle(v.yaw - Math.atan2(a[6], a[8]));
    if (r.place === Seat.DRIVER) {
      // Looking round, the head comes along: over the shoulder for reversing, down to the dials.
      const side = Math.sin(rel) * 0.09, down = clamp(v.pitch - 0.2, 0, 0.8) * 0.05;
      c.x += a[0] * side + a[6] * down; c.y += a[1] * side + a[7] * down; c.z += a[2] * side + a[8] * down;
      Quaternion.RotationYawPitchRollToRef(rel, v.pitch, 0, lookQ); r.q.multiplyToRef(lookQ, lookQ); lookQ.toEulerAnglesToRef(lookE);
      c.pitch = lookE.x; c.yaw = lookE.y; c.roll = lookE.z;
    } else if (r.place === Seat.GUNNER && this.session.truck && hasThumper(this.session.truck.kit)) {
      // Over the breech and past its lever, where one sees between the shields.
      const cr = Math.cos(rel), sr = Math.sin(rel), x = cr * 0.13, z = -sr * 0.13;
      c.x += a[0] * x + a[3] * 0.27 + a[6] * z; c.y += a[1] * x + a[4] * 0.27 + a[7] * z; c.z += a[2] * x + a[5] * 0.27 + a[8] * z;
      c.roll = Math.atan2(a[1] * cr - a[7] * sr, 1) * 0.55;
    } else c.roll = Math.atan2(a[1] * Math.cos(rel) - a[7] * Math.sin(rel), 1) * 0.55;
  }
  private moveCamera(v: View, alpha: number, dt: number, ride: Riding | null): void {
    const s = this.session.s, was = this.session.prev, c = this.cam, cam = this.stage.camera;
    this.dead = v.alive ? 0 : this.dead + (1 - this.dead) * ease(10, dt);
    // A gesture is no fun unseen: step back for a moment.
    this.boomFor -= dt;
    this.aside += ((this.boomFor > 0 ? 1 : 0) - this.aside) * ease(9, dt);
    this.boom = Math.max(this.dead, this.aside > 0.02 ? this.aside : 0, lerp(was.cam, s.cam, alpha));
    const eye = lerp(was.eye, s.eye, alpha), own = 1 - this.boom;
    this.dip *= Math.exp(-9 * dt);
    this.shake *= Math.exp(-10 * dt);
    const side = wallSide(s), speed = Math.hypot(v.vx, v.vz);
    const lean = v.move === Move.WALLRUN ? side * 0.15 : v.move === Move.SLIDE ? 0.05 : v.rope === Rope.ATTACHED ? clamp((v.vx * Math.cos(v.yaw) - v.vz * Math.sin(v.yaw)) * -0.006, -0.08, 0.08) : 0;
    this.roll += (lean - this.roll) * ease(7, dt);
    if (v.grounded && v.move === Move.GROUND) this.stepBob += speed * dt * 1.55;
    const bob = ride ? 0 : Math.cos(this.stepBob * 2) * 0.014 * clamp(speed / 8, 0, 1) * (1 - v.ads);

    c.yaw = v.yaw + s.recY;
    c.pitch = aimPitch(s) - s.pitch + v.pitch;
    c.roll = this.roll - v.lean * 0.14 * own + Math.sin(this.now * 60) * this.shake * 0.02;
    c.x = eyeX(v);
    c.y = v.y + eye;
    c.z = eyeZ(v);
    const t = ride && this.session.truck;
    if (ride) this.seatCamera(v, ride, dt);
    // With the spear in hand the gunner looks over the gun: what is on the line is low behind the truck, just where the gun would hide it.
    this.overGun += (Number(!!t && spearInHand(t.kit, placeOf(v.seat), this.input.slot)) - this.overGun) * ease(8, dt); c.y += 0.42 * this.overGun;
    // Whoever takes aim looks along the barrel again.
    const out = t ? this.chase.update(this.outside && v.alive === 1 && v.ads < 0.3 && !this.session.job, dt, t.now[0], t.now[1], t.now[2], t.now[TRUCK_POSE.VX], t.now[TRUCK_POSE.VX + 2], ride.axes, v.yaw, v.pitch, c, this.col, truckOf(v.seat), (x, z) => (this.land ? this.land.height(x, z) : -1e9)) : (this.chase.k = 0);
    if (ride) this.boom = Math.max(this.boom, out);
    if (!ride && this.boom > 0.01) {
      shoulder(this.col, c.x, c.y, c.z, c.yaw, c.pitch, this.boom, v.ads, c, lerp(handOf(was), handOf(s), alpha), COVER.lift * lerp(was.cup, s.cup, alpha));
    }
    // Stage 2 item 9: over-the-shoulder engine-bay camera when repairing a stopped truck with propped bonnet.
    let bayTarget: (typeof this.session.trucks)[number] | null = null;
    if (!ride && v.alive === 1 && v.ads < 0.2) {
      const holdWhat = (s.offer >>> 16) & 15;
      const holdPart = (s.offer >>> 20) & 63;
      const repairingBay = (this.session.job !== null && (this.session.job.part <= 2 || this.session.job.part === PARTS_MOUNT))
        || (s.useT > 0.02 && holdWhat === Use.MEND && (holdPart <= 2 || (holdPart === FIT && (s.offer >>> 26) === PARTS_MOUNT)));
      for (let i = 0; i < this.session.trucks.length; i++) {
        const tr = this.session.trucks[i];
        if (!tr.present || tr.dead || tr.bonnet !== 2) continue;
        onTruck(tr.now, tr.axes, 0, 0.85 * TRUCK_SCALE + MODEL_Y, 1.65 * TRUCK_SCALE + MODEL_Z, bayPt);
        if (Math.hypot(bayPt.x - v.x, bayPt.z - v.z) < 4.5 && (repairingBay || Math.hypot(bayPt.x - v.x, bayPt.z - v.z) < 2.6)) {
          bayTarget = tr;
          break;
        }
      }
    }
    this.bayCam += ((bayTarget ? 1 : 0) - this.bayCam) * ease(7, dt);
    if (this.bayCam > 0.005 && bayTarget) {
      const k = this.bayCam * this.bayCam * (3 - 2 * this.bayCam);
      const sy = Math.sin(c.yaw), cy = Math.cos(c.yaw);
      // Offset smoothly over the robot's right shoulder looking into the lit engine bay (never locking input).
      const ox = c.x + cy * 0.48 - sy * 0.45;
      const oy = c.y + 0.22;
      const oz = c.z - sy * 0.48 - cy * 0.45;
      c.x += (ox - c.x) * k;
      c.y += (oy - c.y) * k;
      c.z += (oz - c.z) * k;
      const bdx = bayPt.x - c.x, bdy = bayPt.y - c.y, bdz = bayPt.z - c.z;
      const lookYaw = Math.atan2(bdx, bdz);
      const lookPitch = -Math.atan2(bdy, Math.hypot(bdx, bdz) || 1);
      c.yaw += wrapAngle(lookYaw - c.yaw) * k * 0.45;
      c.pitch += (lookPitch - c.pitch) * k * 0.45;
    }
    // Bob and landing dip belong to the head; from the shoulder they would pull the crosshair off the shot.
    c.y += (bob - this.dip) * own + (this.ultFx.size(this.session.id) - 1) * v.height * (own + (1 - own) * 0.6); if (ride) c.y += Math.sin(this.now * 47) * this.shake * 0.006;
    cam.position.set(c.x, c.y, c.z);
    cam.rotation.set(c.pitch, c.yaw, c.roll);
    const zoom = lerp(1, this.session.guns[v.weapon].zoom, smooth(v.ads)), going = Math.hypot(v.vx, v.vy, v.vz), rush = ride ? clamp((going - 10) / 20.5, 0, 1) * 0.15 : clamp((going - 7) / 9, 0, 1) * 0.1 + clamp((going - 16) / 20, 0, 1) * 0.16 + this.pop;
    this.pop *= Math.exp(-7 * dt);
    this.fov += ((settings.fov * Math.PI) / 180 * zoom + rush * (1 - v.ads) - this.fov) * ease(18, dt);
    cam.fov = this.fov;
    this.input.zoom = zoom ** 1.3;
    if (this.orbit) {
      let [yaw, pitch, d] = this.orbit; const v = this.lineup.on ? this.lineup.at : this.session.self;
      if (this.beside) { yaw += Math.sin(this.now * 0.11) * 0.035; pitch += Math.sin(this.now * 0.083 + 1) * 0.008; d += Math.sin(this.now * 0.07) * 0.25; }
      cam.position.set(v.x - Math.sin(yaw) * Math.cos(pitch) * d, v.y + 1 + Math.sin(pitch) * d, v.z - Math.cos(yaw) * Math.cos(pitch) * d);
      cam.rotation.set(pitch, yaw, 0);
      // Behind the menu the squad stands to the right of it, seen through a longer lens.
      if (this.beside) { cam.fov = this.fov = 0.6; cam.position.x -= Math.cos(yaw) * this.beside; cam.position.z += Math.sin(yaw) * this.beside; }
    }
    cam.computeWorldMatrix();
  }

  /** The eyes are not on the shoulders: in a head rolling over the yard, or behind a camera on a pole. */
  private elsewhere(away: boolean): void {
    const s = this.session.s, cam = this.stage.camera, c = this.cam;
    const eye = s.on >= 256 ? this.level.cameras?.[s.on - 256] : undefined;
    const out = away ? this.session.parts.find((p) => p.mode >= 0 && p.bit === LimbBit.HEAD && p.origin === this.session.id) : undefined;
    const l = out && this.loose.get(out.id);
    if (!eye && !out) return;
    const p = eye ?? l ?? out!;
    c.x = p.x; c.y = p.y + (eye ? 0 : 0.1); c.z = p.z; c.yaw = this.input.yaw; c.pitch = this.input.pitch; c.roll = 0;
    cam.position.set(c.x, c.y, c.z); cam.rotation.set(c.pitch, c.yaw, 0);
    cam.computeWorldMatrix();
  }
  /** A body without its head: it drops where it stood. */
  private leave(e: GameEvent, from: Soldier | undefined): void {
    const v = this.viewOf(e.who);
    if (!v) return;
    let h = this.husks[this.husk];
    if (!h) this.husks[this.husk] = h = { body: new Soldier(this.models, 200 + this.husk, 0), view: newView(200), t: 0 };
    this.husk = (this.husk + 1) % 4;
    Object.assign(h.view, v, { id: 200, x: e.x, y: e.y, z: e.z, yaw: e.yaw, mask: e.bits, alive: 0, move: Move.GROUND, rope: 0, cover: 0, peek: 0, lean: 0, act: 0, vx: 0, vz: 0, vy: 0, grounded: 1, on: 0, present: true });
    h.body.equip(this.session.loadoutOf(e.who)); if (v.team === 0) h.body.skin.wear(lookOfBody(e.who));
    h.body.stand(from);
    h.body.soak(this.gore.on);
    h.t = HUSK;
    h.body.skin.root.setEnabled(true);
  }

  /** Whose body `me` shows; -1 before the first snapshot. */
  private bodyId = -1;
  private readonly tearing = { who: -1, by: -1 };
  /** Whoever's hook sits on a tow ring: the line ends on the truck as it is drawn, and their soles throw sparks or dust. */
  private hitch(v: View, dt: number): void {
    v.tow = 0;
    if (v.rope !== Rope.ATTACHED || !v.alive || v.move !== Move.AIR) return;
    for (const t of this.session.trucks) {
      if (!t.present || t.dead || t.kind >= 4) continue;
      ringOf(t.now, t.now, ringAt);
      if (Math.hypot(ringAt.x - v.rx, ringAt.y - v.ry, ringAt.z - v.rz) > 1.6) continue;
      const fast = Math.hypot(v.vx, v.vz);
      v.rx = ringAt.x; v.ry = ringAt.y; v.rz = ringAt.z;
      if (fast < 3) return;
      v.tow = v.crouched ? 2 : 1;
      const floor = this.floorAt(v.x, v.y, v.z);
      if (v.y - floor > 0.25 || Math.random() > dt * (v.tow > 1 ? 34 : 24)) return;
      const hard = floorTrace.brush >= 0 && /concrete|metal/.test(this.col.mat(floorTrace.brush, v.x, v.z)), side = (Math.random() - 0.5) * 0.5;
      if (hard) this.fx.spark(v.x + Math.cos(v.yaw) * side, floor + 0.05, v.z - Math.sin(v.yaw) * side, v.tow > 1 ? 4 : 2); else for (let i = 0; i < v.tow + 1; i++) this.fx.spawn(Cell.SMOKE + (i & 1), false, v.x + side, floor + 0.08, v.z, v.vx * 0.62 + (Math.random() - 0.5) * 2.4, 0.5 + Math.random() * 1.6, v.vz * 0.62 + (Math.random() - 0.5) * 2.4, 0.3, 1.8 + fast * 0.05, 0.6 + Math.random() * 0.5, 1, 0.9, 0.74, 0.7, 0.3, 2);
      return;
    }
  }
  private readonly towAt = (truck: number) => this.session.tow(truck);
  private drawRope(q: Soldier, v: View, first: boolean, dt: number): void {
    const was = this.ropeWas.get(v.id) ?? 0;
    let tail = this.tails.get(v.id);
    if (v.rope !== Rope.IDLE) { this.ropeWas.set(v.id, v.rope); if (tail) this.tails.delete(v.id); this.lastHook.set(v.id, { x: v.rx, y: v.ry, z: v.rz }); }
    else {
      if (was && !tail) { const h = this.lastHook.get(v.id)!; tail = { ...h, t: 0.16, full: 0.16, part: -1 }; this.tails.set(v.id, tail); }
      this.ropeWas.set(v.id, 0);
      if (!tail) return;
      tail.t -= dt;
      if (tail.t <= 0 || !(v.mask & LimbBit.ARM_L)) { this.tails.delete(v.id); return; }
    }
    let hx = v.rx, hy = v.ry, hz = v.rz;
    if (first) {
      // From the launcher on the left forearm in view.
      const c = this.cam;
      if (tail && v.rope === Rope.IDLE) { hx = tail.x; hy = tail.y; hz = tail.z; }
      const l = 0.42, dx = hx - c.x, dy = hy - c.y, dz = hz - c.z, d = Math.hypot(dx, dy, dz) || 1;
      w3.x = c.x - Math.cos(c.yaw) * 0.16 + (dx / d) * l; w3.y = c.y - 0.17 + (dy / d) * l; w3.z = c.z + Math.sin(c.yaw) * 0.16 + (dz / d) * l;
    } else q.joint('hand_l', w3);
    if (tail && v.rope === Rope.IDLE) {
      const p = tail.part >= 0 ? this.loose.get(tail.part) : undefined;
      if (p) { hx = p.x; hy = p.y; hz = p.z; }
      else { const u = tail.t / tail.full; hx = lerp(w3.x, tail.x, u); hy = lerp(w3.y, tail.y, u); hz = lerp(w3.z, tail.z, u); }
    }
    this.fx.line(w3.x, w3.y, w3.z, hx, hy, hz, v.rope === Rope.ATTACHED || v.rope === Rope.HOOKED ? 1 : 0);
    const m = this.hooks[this.hooksUsed];
    if (!m) return;
    this.hooksUsed++;
    const dx = hx - w3.x, dy = hy - w3.y, dz = hz - w3.z, d = Math.hypot(dx, dy, dz) || 1;
    m.setEnabled(true);
    m.position.set(hx - (dx / d) * 0.1, hy - (dy / d) * 0.1, hz - (dz / d) * 0.1);
    Quaternion.RotationYawPitchRollToRef(Math.atan2(dx, dz), -Math.asin(clamp(dy / d, -1, 1)), 0, m.rotationQuaternion!);
  }
  private readonly lastHook = new Map<number, { x: number; y: number; z: number }>();

  /** Lasers and lights of everyone within sight. */
  private drawBeams(first: boolean): void {
    const c = this.cam;
    for (const [id, q] of this.soldiers) {
      const v = this.session.remotes.get(id)!.view, dx = v.x - c.x, dz = v.z - c.z;
      if (dx * dx + dz * dz < 3600) this.beam(q.gun, v, v.yaw, v.pitch, false);
    }
    const v = this.session.self;
    this.beam(first ? this.arms.gun : this.me.gun, v, c.yaw, c.pitch, first);
  }
  private beam(rig: Soldier['gun'], v: View, yaw: number, pitch: number, first: boolean): void {
    const def = this.session.loadoutOf(v.id).guns[v.weapon];
    if (!(def.laser || def.light) || v.gear & DARK || !v.alive || rig.weapon < 0 || v.act || v.switchT > 0 || v.sprintT > 0.3 || !(v.mask & (LimbBit.ARM_L | LimbBit.ARM_R))) return;
    rig.world('side', w3);
    const cp = Math.cos(pitch);
    let dx = Math.sin(yaw) * cp, dy = -Math.sin(pitch), dz = Math.cos(yaw) * cp;
    if (first) { const f = 30, x = this.cam.x + dx * f - w3.x, y = this.cam.y + dy * f - w3.y, z = this.cam.z + dz * f - w3.z, l = Math.hypot(x, y, z); dx = x / l; dy = y / l; dz = z / l; }
    this.fx.beam(this.col, w3.x, w3.y, w3.z, dx, dy, dz, def.laser, first);
  }

  /** Sounds of hands at work, and steam off hot barrels. */
  private working(dt: number): void {
    for (const [id, q] of this.soldiers) this.work(q, this.session.remotes.get(id)!.view, q.gun, false, dt);
    const first = this.boom < 0.35 && !this.orbit;
    this.work(this.me, this.session.self, first ? this.arms.gun : this.me.gun, true, dt);
  }
  private work(q: Soldier, v: View, rig: Soldier['gun'], mine: boolean, dt: number): void {
    const t = q.take;
    if (v.act && v.present) {
      const from = t.act === v.act && v.actU >= t.u ? t.u : 0;
      cues(this.session.loadoutOf(v.id).guns[v.weapon], v.act, from, v.actU, v.actT, (name, volume, rate) => this.sound.play(name, volume, rate, mine ? undefined : v, 10));
    }
    t.act = v.act; t.u = v.actU;
    // Fluid or blood on the barrel boils off, so a wounded shooter steams far more.
    if (v.heat < 0.4 || rig.weapon < 0 || !v.alive) return;
    const wet = v.parts & 0xaaa ? 2.2 : 1, burst = rig.shot < 0.12 ? 0.35 : 1;
    if (Math.random() > dt * 26 * (v.heat - 0.3) * wet * burst) return;
    rig.world('muzzle', w3); rig.world('foregrip', v3);
    const u = Math.random() * 0.6, z = v.heat * 0.34;
    this.fx.spawn(Cell.SMOKE, false, lerp(w3.x, v3.x, u), lerp(w3.y, v3.y, u) + 0.015, lerp(w3.z, v3.z, u), v.vx * 0.5 + (Math.random() - 0.5) * 0.12, 0.35 + Math.random() * 0.3, v.vz * 0.5 + (Math.random() - 0.5) * 0.12, 0.012, 0.16 * wet, 0.7 + Math.random() * 0.5, 0.86, 0.86, 0.88, Math.min(0.4, z), 0.25, 1);
  }

  /** Smears behind the legless, and pools under limbs that have come to rest. */
  private trails(): void {
    for (const [id, q] of this.soldiers) this.trail(q, this.session.remotes.get(id)!.view);
    this.trail(this.me, this.session.self);
    for (const l of this.loose.values()) if (!l.bled && !isPlate(l.bit) && this.session.parts[l.id].mode === 0) { l.bled = true; this.gore.bleedOut(this.soldierOf(l.owner)?.human ?? false, l.x, l.y, l.z, 0.24); }
  }
  private trail(q: Soldier, v: View): void {
    const r = q.rag;
    if (r && !v.alive) {
      // A body that slides paints the ground; where it stops, it soaks.
      const last = q.trail, d = Math.hypot(r.x - last.x, r.z - last.z);
      if (d > 3) { last.x = r.x; last.z = r.z; }
      else if (d > 0.3 && r.low && !r.asleep) { this.gore.smear(q.human, r.x, r.y, r.z, (r.x - last.x) / d, (r.z - last.z) / d); last.x = r.x; last.z = r.z; }
      if (r.asleep && !r.bled) { r.bled = true; this.gore.bleedOut(q.human, r.x, r.y + 0.1, r.z, q.human ? 1.05 : 0.6); }
      return;
    }
    const last = q.trail, d = Math.hypot(v.x - last.x, v.z - last.z);
    if (d < 0.45) return;
    if (d < 2 && v.alive && v.grounded && (v.mask & (LimbBit.LEG_L | LimbBit.LEG_R)) === 0) this.gore.smear(q.human, v.x, v.y, v.z, (v.x - last.x) / d, (v.z - last.z) / d);
    last.x = v.x; last.z = v.z;
  }

  private drawLoose(dt: number): void {
    const parts = this.session.parts;
    for (const [id, l] of this.loose) {
      const p = parts[id], m = l.mesh, body = this.soldierOf(l.owner);
      if (l.dock > 0) {
        // Last stretch home: glide onto the joint, then hand over to the attached part.
        l.dock -= dt;
        if (body) { body.joint(JOINT[l.bit] ?? 'spine_03', v3); const k = ease(22, dt); m.position.x += (v3.x - m.position.x) * k; m.position.y += (v3.y - m.position.y) * k; m.position.z += (v3.z - m.position.z) * k; }
        Quaternion.SlerpToRef(l.rot, Quaternion.Identity(), ease(20, dt), l.rot);
        if (l.dock <= 0) { if (body) body.shownMask |= l.bit; this.dropLoose(l); }
      } else {
        if (p.mode < 0 || p.owner !== l.owner || p.bit !== l.bit) { this.dropLoose(l); continue; }
        if (p.mode === PartMode.SENTRY) { this.stand(l, p, dt); continue; }
        if (l.stand && !this.fold(l, dt)) continue;
        const k = ease(p.mode >= 2 ? 30 : 22, dt), moved = Math.hypot(p.x - l.x, p.y - l.y, p.z - l.z);
        l.x += (p.x - l.x) * k; l.y += (p.y - l.y) * k; l.z += (p.z - l.z) * k;
        m.position.set(l.x, l.y, l.z);
        l.spin += ((p.mode === 0 ? 0 : clamp(moved * 60, 0, 11)) - l.spin) * ease(p.mode === 0 ? 14 : 6, dt);
        if (p.mode === PartMode.RECALL) {
          // Tumbling on the way, straight for the last stretch.
          const to = this.viewOf(p.owner), far = to ? Math.hypot(to.x - l.x, to.y + 1.2 - l.y, to.z - l.z) : 0;
          if (far > 2.6) { Quaternion.RotationAxisToRef(l.axis, 10 * dt, spinQ); spinQ.multiplyToRef(l.rot, l.rot); } else Quaternion.SlerpToRef(l.rot, Quaternion.Identity(), ease(14, dt), l.rot);
          this.pull(l, p, dt);
        }
        else if (l.spin > 0.05) { Quaternion.RotationAxisToRef(l.axis, l.spin * dt, spinQ); spinQ.multiplyToRef(l.rot, l.rot); }
      }
      m.rotationQuaternion!.copyFrom(l.rot);
    }
  }
  /** What the magnet leaves in the air behind a part. */
  private pull(l: Loose, p: { x: number; y: number; z: number }, dt: number): void {
    const dx = p.x - l.x, dy = p.y - l.y, dz = p.z - l.z, d = Math.hypot(dx, dy, dz);
    if (d < 0.02) return;
    this.fx.tow(l.x, l.y, l.z, dx / d, dy / d, dz / d, Math.min(1.6, d * 5), 0.03, 0.5);
    if (Math.random() < dt * 45) this.fx.spawn(Cell.GLOW, true, l.x, l.y, l.z, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8, 0.022, -0.02, 0.45, 0.35, 0.7, 1, 0.7, 0, 1.5);
  }
  /** An arm on guard: the stand shoots out its legs and lifts, then the arm lays its gun in the cradle. */
  private stand(l: Loose, p: { x: number; y: number; z: number; yaw: number; origin: number }, dt: number): void {
    if (!l.stand) {
      l.stand = new Tripod(this.stage, `stand${l.id}`);
      l.x = p.x; l.y = p.y; l.z = p.z; l.open = 0; l.yaw = wrapAngle(l.yaw);
      const g = l.gun = new GunRig(this.models, `sentry${l.id}`, l.mesh, 0, false);
      g.equip(this.session.loadoutOf(p.origin));
      g.show(this.viewOf(p.origin)?.weapon ?? 0, true);
      g.node.setParent(null);
      l.stand.mesh.position.set(p.x, p.y - SENTRY.height, p.z); l.stand.mesh.rotation.y = p.yaw;
      this.sound.play('whoosh', 0.35, 1.7, p, 18);
    }
    const was = l.open;
    l.open = Math.min(1, l.open + dt / SENTRY.unfold);
    // Feet down, then the catch.
    if (was < 0.42 && l.open >= 0.42) { this.fx.puff(p.x, p.y - SENTRY.height + 0.03, p.z, 0.22, 5, 0.3); this.sound.play('footstep_sand', 0.6, 0.8, p, 18); }
    if (was < 0.96 && l.open >= 0.96) { this.sound.play('reload_in', 0.75, 1.15, p, 22); this.fx.spark(p.x, p.y - 0.06, p.z, 5); }
    this.settleGun(l, p.yaw, dt);
  }
  private settleGun(l: Loose, yaw: number, dt: number): void {
    const u = l.open, g = l.gun!, ground = l.stand!.mesh.position.y, m = l.mesh, sin = Math.sin(yaw), cos = Math.cos(yaw), s = seat(u);
    l.stand!.pose(u);
    // The barrel ends up exactly where the server fires from.
    const y = ground + rise(u) + (SENTRY.height - TURRET_TOP) + (1 - s) * 0.16, at = g.at.muzzle;
    Quaternion.RotationYawPitchRollToRef(yaw, (1 - s) * -0.5, 0, g.node.rotationQuaternion!);
    g.node.position.set(l.x - sin * 0.06, y - at[1], l.z - cos * 0.06);
    // The arm hangs from the grip by its own hand, shoulder down and back.
    if (!l.hand || !l.root) return;
    g.node.computeWorldMatrix(true);
    sgIn.set(g.at.grip[0], g.at.grip[1], g.at.grip[2]);
    Vector3.TransformCoordinatesToRef(sgIn, g.node.getWorldMatrix(), sgGrip);
    l.hand.subtractToRef(l.root, sgWay).normalize();
    sgGoal.set(sin * 0.6 + cos * 0.12, 0.79, cos * 0.6 - sin * 0.12).normalize();
    Quaternion.FromUnitVectorsToRef(sgWay, sgGoal, sgTurn);
    Quaternion.SlerpToRef(l.rot, sgTurn, ease(20, dt), l.rot);
    m.rotationQuaternion!.copyFrom(l.rot);
    l.hand.rotateByQuaternionToRef(l.rot, m.position);
    m.position.subtractInPlace(sgGrip).scaleInPlace(-1);
  }
  /** Called back: the legs close and the gun comes along. True once it is off the ground. */
  private fold(l: Loose, dt: number): boolean {
    l.open -= dt / SENTRY.fold;
    if (l.open > 0) { const e = l.gun!.node.rotationQuaternion!.toEulerAngles(); this.settleGun(l, e.y, dt); return false; }
    this.fx.puff(l.x, l.stand!.mesh.position.y + 0.05, l.z, 0.2, 4, 0.4); this.sound.play('whoosh', 0.45, 1.2, l, 22);
    l.gun!.node.dispose(); l.stand!.dispose(); l.gun = undefined; l.stand = undefined;
    return true;
  }
  private dropLoose(l: Loose): void {
    l.gun?.node.dispose(); l.stand?.dispose();
    this.stage.shadows.removeShadowCaster(l.mesh);
    l.mesh.dispose();
    this.loose.delete(l.id);
  }
  private soldierOf(id: number): Soldier | undefined { return id === this.session.id ? this.me : this.soldiers.get(id); }
  private viewOf(id: number): View | undefined { return id === this.session.id ? this.session.self : this.session.remotes.get(id)?.view; }

  private drawTracers(alpha: number): void {
    const b = this.shots;
    for (let k = 0; k < b.count; k++) {
      const i = b.live[k], v = Math.hypot(b.vx[i], b.vy[i], b.vz[i]), dx = b.vx[i] / v, dy = b.vy[i] / v, dz = b.vz[i] / v;
      const back = (1 - alpha) * DT * v, far = 1.2 - b.life[i], gone = far * v - back, fade = Math.max(0, 1 - gone / 22), o = i * 4;
      const len = Math.min(this.off[o + 3] < 0.5 ? 2.2 : 5, Math.max(0, gone));
      if (len < 0.3) continue;
      this.fx.tracer(b.x[i] - dx * back + this.off[o] * fade, b.y[i] - dy * back + this.off[o + 1] * fade, b.z[i] - dz * back + this.off[o + 2] * fade, dx, dy, dz, len, 0.022, this.off[o + 3]);
    }
  }

  /** Cosmetic flight of every visible shot. Damage is the server's business. */
  private flyShots(): void {
    const b = this.shots;
    for (let k = b.count - 1; k >= 0; k--) if (!b.advance(k, this.col, this.meets, this.hitWall)) b.remove(k);
  }
  private readonly meets = (i: number, dx: number, dy: number, dz: number, maxT: number): boolean => {
    // Stop the streak at a body so it does not mark the wall behind.
    const b = this.shots, own = b.owner[i];
    for (const r of this.session.remotes.values()) {
      const v = r.view;
      if (!v.alive || v.id === own || !v.present) continue;
      const px = v.x - b.x[i], pz = v.z - b.z[i], l = dx * dx + dz * dz || 1e-9, t = clamp((px * dx + pz * dz) / l, 0, 1), y = b.y[i] + dy * t - v.y;
      if (t <= maxT && y > 0 && y < v.height && (px - dx * t) ** 2 + (pz - dz * t) ** 2 < 0.055) return true;
    }
    for (const v of this.session.zombies) {
      if (!v.present) continue;
      const px = v.x - b.x[i], pz = v.z - b.z[i], l = dx * dx + dz * dz || 1e-9, t = clamp((px * dx + pz * dz) / l, 0, 1), y = b.y[i] + dy * t - (this.land ? this.land.height(v.x, v.z) : v.y);
      if (t <= maxT && y > 0 && y < 1.8 && (px - dx * t) ** 2 + (pz - dz * t) ** 2 < 0.09) return true;
    }
    return false;
  };
  private readonly hitWall = (i: number, x: number, y: number, z: number, nx: number, ny: number, nz: number, brush: number): void => {
    const mat: Mat = this.col.mat(brush, x, z), small = this.off[i * 4 + 3] < 0.5;
    this.fx.impact(mat, x, y, z, nx, ny, nz, small);
    v3.x = x; v3.y = y; v3.z = z;
    if (!small || Math.random() < 0.3) this.sound.play(surfaceSound(mat), 0.45, 1, v3, 22);
  };

  // ---------------------------------------------------------------- events

  private event(e: GameEvent): void {
    const mine = e.who === this.session.id, at = mine ? undefined : e, body = this.soldierOf(e.who), snd = this.sound, view = this.viewOf(e.who);
    this.crowd.event(e); this.chatter.event(e, this.session, view);
    switch (e.type) {
      case Ev.SHOT: {
        const def = this.session.loadoutOf(e.who).guns[e.other], cp = Math.cos(e.pitch), dx = Math.sin(e.yaw) * cp, dy = -Math.sin(e.pitch), dz = Math.cos(e.yaw) * cp;
        const n = this.shots.shoot(e.who, e.other, def, e.bits, e.x, e.y, e.z, e.yaw, e.pitch, e.value);
        for (let k = this.shots.count - n; k < this.shots.count; k++) { const o = this.shots.live[k] * 4; this.off[o] = this.off[o + 1] = this.off[o + 2] = 0; this.off[o + 3] = 0.85; }
        this.fx.muzzle(e.x + dx * 0.55, e.y + dy * 0.55 + 0.05, e.z + dz * 0.55, dx, dy, dz, flashOf(def), 1);
        snd.play(`${def.sound}_mid`, 0.7, 1.05, e, 55);
        break;
      }
      case Ev.ROCKET: this.rockets.launch(e); break;
      case Ev.NOTE: if ((e.bits & 255) === Note.AWARD) { if (!this.awards.some((a) => a.id === e.who)) this.awards.push({ id: e.who, name: mine ? settings.name || 'You' : nameOf(e.who, 0), award: e.bits >> 8, n: e.value * (e.other || 1), mine }); break; }
        this.road.event(e); this.haulView?.event(e); this.happenings?.event(e); snd.play(e.bits === 3 || e.bits === 4 || e.bits === 7 ? 'hitmarker' : 'switch', 0.6, e.bits === 3 || e.bits === 4 || e.bits === 7 ? 0.5 : 1.2, undefined); break;
      case Ev.BLAST: { this.rockets.blast(e); const d = Math.hypot(e.x - this.cam.x, e.y - this.cam.y, e.z - this.cam.z); this.shake += clamp(1.6 - d / 12, 0, 1.4);
        for (const q of [this.me, ...this.soldiers.values()]) { const b = q.skin.root.position, x = b.x - e.x, y = b.y + 0.9 - e.y, z = b.z - e.z, l = Math.hypot(x, y, z) || 1; if (l < 6) q.struck(e.x, e.y, e.z, x / l * 0.8, y / l * 0.6 + 0.5, z / l * 0.8, 26 * (1 - l / 6)); }
        break; }
      case Ev.HAUL: if (e.other === this.session.id) this.say(e.value ? `Your ${limbName(e.bits)}! Stop him` : `${limbName(e.bits)} gone`); snd.play('switch', 0.6, 0.6, e, 20); break;
      case Ev.EMOTE:
        if (e.bits === 5) { snd.play('horn', e.value ? 1 : 0.8, e.value ? 0.72 : body ? 1.5 : 1, e, e.value ? 110 : 60); break; }
        if (e.bits === 6) { snd.play('reload_out', 0.8, 1.6, at, 20); this.fx.puff(e.x, e.y + 0.1, e.z, 0.15, 3); break; }
        body?.gesture(e.bits); if (mine) this.boomFor = 1.7; break;
      case Ev.UPGRADE: snd.play('reload_in', 0.8, 0.8, at, 20); if (mine) this.say(`Fitted: ${[[Upgrade.ACTUATORS, 'leg actuators'], [Upgrade.OPTICS, 'head optics'], [Upgrade.SHIELD, 'forearm shield']].filter(([b]) => e.bits & Number(b)).map(([, n]) => n).join(', ')}`); break;
      case Ev.POP:
        // The second time it is the pod leaving.
        if (e.pitch === 1) { this.fx.puff(e.x, e.y, e.z, 0.7, 12, 1.6); this.fx.muzzle(e.x, e.y, e.z, 0, 1, 0, 2, 1); snd.play('grapple_fire', 1, 0.6, at, 80); if (mine) { this.message = ''; this.input.pitch = 0.5; this.shake += 0.8; } break; }
        this.leave(e, body); this.gore.bleedOut(false, e.x, e.y, e.z, 0.7); if (mine) this.input.pitch = 0; break;
      case Ev.MARK: if (view && allied(view.team, this.session.team) || mine) { this.marks.add(e.other, e.x, e.y, e.z); if (e.bits === 0 || mine) snd.play('switch', 0.4, 1.6); } break;
      case Ev.CARRY: if (e.bits === 3) { snd.play('impact_plate', 0.7, 1.3, at, 25); if (mine) this.say('Caught: one good part'); break; } snd.play('switch', 0.5, e.value ? 1.1 : 0.8, e, 18); if (e.other === this.session.id) this.say(e.value ? `${nameOf(e.who, view?.team ?? 0)} has you` : 'Put down'); break;
      case Ev.LEND: { if (body) body.shownMask |= e.bits; snd.play('reload_in', 0.8, 0.7, e, 20); if (mine) this.say(`${nameOf(e.other, 0)} lent you a ${limbName(e.bits)}`); else if (e.other === this.session.id) this.say(`${nameOf(e.who, view?.team ?? 0)} wears your ${limbName(e.bits)}`); break; }
      case Ev.WAKE: snd.play('bolt', 0.8, 0.7, e, 25); this.fx.puff(e.x, e.y, e.z, 0.2, 2); if (mine) this.say('Running again'); break;
      case Ev.FIRE: {
        const s = this.session.s, def = this.session.loadoutOf(e.who).guns[e.other], n = this.shots.shoot(e.who, e.other, def, e.bits, e.x, e.y, e.z, e.yaw, e.pitch, e.value);
        const cp = Math.cos(e.pitch), dx = Math.sin(e.yaw) * cp, dy = -Math.sin(e.pitch), dz = Math.cos(e.yaw) * cp;
        const first = mine && this.boom < 0.35 && !this.orbit;
        const rig = first ? this.arms.gun : body?.gun;
        if (view?.move === Move.SEAT && placeOf(view.seat) === Seat.GUNNER && this.trucks.muzzle(view.seat, w3)) { /* the gun on the mount */ }
        else if (rig && rig.weapon >= 0) rig.world('muzzle', w3); else { w3.x = e.x + dx * 0.5; w3.y = e.y + dy * 0.5; w3.z = e.z + dz * 0.5; }
        for (let k = this.shots.count - n; k < this.shots.count; k++) {
          const o = this.shots.live[k] * 4;
          this.off[o] = w3.x - e.x - dx * 0.6; this.off[o + 1] = w3.y - e.y - dy * 0.6; this.off[o + 2] = w3.z - e.z - dz * 0.6;
          this.off[o + 3] = def.pellets > 1 ? 0.35 : 0.85;
        }
        this.fx.muzzle(w3.x, w3.y, w3.z, dx, dy, dz, flashOf(def), first ? 1 - s.ads * 0.55 : 1);
        if (body) body.gun.shot = 0;
        // Loudness follows the build: a suppressor takes the crack off and carries less far.
        const quiet = clamp((150 - def.noise) / 25, 0, 1);
        snd.play(`${def.sound}_${mine && !quiet ? 'near' : 'mid'}`, (mine ? 0.55 : 0.8) * (1 - quiet * 0.55) * clamp(1 + (def.noise - 164) * 0.03, 0.7, 1.3), 1 + quiet * 0.25, at, 60 - quiet * 38);
        if (mine) { this.arms.shoot(); this.shake += clamp(def.kickP * 14, 0.12, 0.8); if (def.key === 'pump') setTimeout(() => snd.play('pump', 0.5), 260); if (ammoOf(s) === 0) snd.play('dry_fire', 0.3); }
        break;
      }
      case Ev.HIT: {
        const cp = Math.cos(e.pitch), dx = Math.sin(e.yaw) * cp, dy = -Math.sin(e.pitch), dz = Math.cos(e.yaw) * cp, plate = isPlate(e.bits);
        if (plate || !this.gore.on) this.fx.bodyHit(e.x, e.y, e.z, dx, dy, dz, plate);
        if (!plate) { this.gore.hit(body?.human ?? false, e.x, e.y, e.z, dx, dy, dz, e.bits === LimbBit.HEAD || e.value > 0); if (this.gore.on) body?.soak(true); }
        if (view) body?.flinch(dx, dz, view.yaw, e.bits === LimbBit.HEAD ? 5 : 3);
        body?.struck(e.x, e.y, e.z, dx, dy, dz, plate ? 2 : e.bits === LimbBit.HEAD ? 5.5 : 4.2);
        snd.play(plate ? 'impact_plate' : 'impact_body', 0.6, 1, mine ? undefined : e, 25);
        if (e.other === this.session.id && !mine) { this.hud.hit(e.value > 0); snd.play('hitmarker', e.value > 0 ? 0.7 : 0.4, e.value > 0 ? 0.75 : 1); }
        if (mine) { this.hud.hurt(wrapAngle(Math.atan2(-dx, -dz) - this.input.yaw)); this.shake += 0.5; }
        break;
      }
      case Ev.SEVER: {
        const gently = e.value > 0;
        if (!gently && (isPlate(e.bits) || !this.gore.on)) this.fx.puff(e.x, e.y, e.z, 0.5, isPlate(e.bits) ? 2 : 6, 1.2);
        snd.play('impact_plate', 0.6, isPlate(e.bits) ? 1 : 0.7, e, 25);
        if (!body) break;
        const old = this.loose.get(e.other);
        if (old) this.dropLoose(old);
        if (!isPlate(e.bits) && !gently) {
          body.stump(e.bits, v3, w3);
          const live = body.id, bit = e.bits;
          this.gore.sever(body.human, v3.x, v3.y, v3.z, (p, d) => { const b = this.soldierOf(live), w = this.viewOf(live); if (!b || !w || w.mask & bit) return false; b.stump(bit, p, d); return true; });
          if (this.gore.on) body.soak(true);
          snd.play('impact_body', 0.9, 0.55, e, 30);
          if (this.tearing.who === e.who) { this.tails.set(this.tearing.by, { x: e.x, y: e.y, z: e.z, t: 0.45, full: 0.45, part: e.other }); this.tearing.who = -1; }
        }
        const mesh = body.bake(e.bits, this.stage), a = Math.random() * 6.28;
        const arm = e.bits === LimbBit.ARM_R, from = (j: string) => { body.joint(j, v3); return new Vector3(v3.x - mesh.position.x, v3.y - mesh.position.y, v3.z - mesh.position.z); }, hand = arm ? from('hand_r') : undefined, root = arm ? from('upperarm_r') : undefined;
        body.shownMask |= e.bits;
        this.loose.set(e.other, { id: e.other, owner: e.who, bit: e.bits, mesh, rot: Quaternion.Identity(), axis: new Vector3(Math.sin(a), 0.4, Math.cos(a)).normalize(), spin: 8, x: mesh.position.x, y: mesh.position.y, z: mesh.position.z, dock: 0, bled: false, open: 0, hand, root, yaw: view?.yaw ?? 0 });
        // Under a heap of parts only the newest few keep their shadows.
        if (this.loose.size > 12) { let n = this.loose.size - 12; for (const l of this.loose.values()) { if (n-- <= 0) break; this.stage.shadows.removeShadowCaster(l.mesh); } }
        // The sim has already moved it by the time the event is drawn; start from the body.
        const p = this.session.parts[e.other];
        p.mode = Math.max(1, p.mode); p.owner = e.who; p.bit = e.bits;
        if (mine && gently) this.say(e.bits === LimbBit.HEAD ? `Your body waits. Hold ${keyName(settings.binds.magnet)} to call your head back` : e.bits === LimbBit.ARM_R ? `The arm stands guard. Hold ${keyName(settings.binds.magnet)} to call it back` : '');
        else if (mine && !isPlate(e.bits)) this.say(LOST[e.bits] ?? '');
        break;
      }
      case Ev.DOCK: {
        const l = this.loose.get(e.other);
        if (l) { l.dock = 0.14; if (body) body.shownMask &= ~e.bits; }
        this.fx.puff(e.x, e.y, e.z, 0.2, 2); this.fx.spark(e.x, e.y, e.z, isPlate(e.bits) ? 4 : 9);
        snd.play('reload_in', 0.8, 0.62, e, 24); if (!isPlate(e.bits)) snd.play('impact_plate', 0.5, 0.6, e, 22);
        if (view) body?.flinch((e.bits & (LimbBit.ARM_L | LimbBit.LEG_L) ? 1 : -1) * Math.cos(view.yaw), (e.bits & (LimbBit.ARM_L | LimbBit.LEG_L) ? -1 : 1) * Math.sin(view.yaw), view.yaw, isPlate(e.bits) ? 0.8 : 2.2);
        if (mine && !isPlate(e.bits)) { this.shake += 0.35; this.dip = Math.max(this.dip, 0.05); }
        break;
      }
      case Ev.TEAR: {
        this.tearing.who = e.who; this.tearing.by = e.other;
        snd.play('kick', 0.8, 0.6, e, 30);
        if (e.other === this.session.id) { this.shake += 0.9; this.pop += 0.05; }
        break;
      }
      case Ev.TAP: snd.play('switch', 0.6, 0.8, at, 20); break;
      case Ev.STEP: snd.play('footstep_sand', clamp(e.value / 8, 0.2, 1) * (mine ? 0.3 : 0.5), 1, at, 16); if (e.value > 7) this.fx.puff(e.x, e.y, e.z, 0.1, 1, 0.3); break;
      case Ev.JUMP: snd.play('footstep_sand', 0.4, 1.2, at, 16); if (e.value === 2) { snd.play('grapple_fire', 0.5, 0.6, at, 20); if (mine) this.pop += 0.09; this.fx.puff(e.x, e.y + 0.9, e.z, 0.4, 4, -1); } break;
      case Ev.LAND: if (mine) { this.dip = clamp((e.value - 4) / 14, 0, 1) * 0.3; this.pulse = 1; } snd.play('land', clamp(e.value / 14, 0.15, 1), 1, at, 20); if (e.value > 6) this.fx.puff(e.x, e.y, e.z, 0.35, 5); break;
      case Ev.SLIDE: this.fx.puff(e.x, e.y, e.z, 0.3, 5); break;
      case Ev.WALL: snd.play('footstep_sand', 0.5, 0.9, at, 16); break;
      case Ev.MANTLE: snd.play('switch', 0.5, 0.7, at, 16); break;
      case Ev.ROPE_FIRE: snd.play('grapple_fire', 0.6, 1, at, 25); break;
      case Ev.ROPE_HIT: snd.play('grapple_hit', 0.7, 1, mine ? undefined : e, 25); if (e.value === 0) this.fx.impact('metal', e.x, e.y, e.z, 0, 0.5, 0, true); if (mine) { this.pop += 0.07; this.shake += 0.3; } break;
      case Ev.DRY: snd.play('dry_fire', 0.5, 1, at, 10); break;
      case Ev.JAM: snd.play('dry_fire', 0.7, 0.8, at, 14); snd.play('bolt', 0.25, 1.6, at, 12); if (mine) this.say(`Jammed. Tap ${keyName(settings.binds.reload)} to clear`); break;
      case Ev.OVERHEAT: snd.play('whoosh', 0.5, 0.5, at, 14); if (mine) this.say('Barrel too hot, let it cool'); break;
      case Ev.COVER:
        if (e.value === 1) { body?.thump(); snd.play('land', 0.45, 1.25, at, 14); this.fx.puff(e.x, e.y + 0.7, e.z, 0.22, 4, 0.2); if (mine) this.shake += 0.25; }
        else snd.play('footstep_sand', 0.4, e.value ? 0.8 : 1.1, at, 12);
        break;
      case Ev.SWITCH: snd.play('switch', 0.4, 1, at, 10); break;
      case Ev.KICK: body?.kick(); snd.play('kick', 0.5, 1, at, 15); if (mine) this.shake += 0.4; break;
      case Ev.DEATH: this.gore.death(body?.human ?? false, e.x, e.y, e.z); if (mine) this.say('You are down'); break;
      case Ev.DOWN: snd.play('switch', 0.7, 0.4, at, 25); if (mine) this.say('Shut down. A teammate can start you again'); break;
      case Ev.REPAIR: snd.play('reload_in', 0.8, 0.8, at, 20); if (body) body.soak(false); this.clearLimbs(e.who, body); if (mine) this.say('Repaired'); break;
      case Ev.BARK: { if (e.who === this.session.id) { if (e.bits >= Bark.LEFT && e.bits <= Bark.DROP_IT) this.squad.own(e.bits); break; } const far = Math.hypot(e.x - this.cam.x, e.z - this.cam.z); this.squad.bark(e, view, this.session.team, far); if (view && allied(view.team, this.session.team)) snd.play('switch', 0.25, 1.9); break; }
      case Ev.MODE: this.squad.mode(e); if (e.value >= Phase.WON && this.mode === 'skirmish' && !this.online) { const { gen } = this, won = e.value === Phase.WON, wave = e.bits; setTimeout(() => { if (gen === this.gen && this.mode) this.onStand(won, wave); }, 2600); } if (e.value === Phase.FIGHT && e.other > 0 && this.waveSeen !== e.bits) { this.waveSeen = e.bits; this.say(`Wave ${e.bits}`); } break;
      case Ev.SEAT:
        snd.play('bolt', 0.7, e.value ? 0.55 : 0.5, at, 20); snd.play('land', 0.35, 0.8, at, 16);
        if (mine && e.bits) { const t = this.session.trucks[e.other]; this.input.pitch = 0; if (t && e.bits - 1 === Seat.DRIVER) this.input.yaw = Math.atan2(t.axes[6], t.axes[8]); if (e.bits - 1 === Seat.GUNNER) this.input.slot = 0; }
        break;
      case Ev.CRASH: {
        const hard = clamp(e.value / 90, 0.15, 1), inside = this.session.truck?.id === e.other; snd.play('impact_metal', hard, 0.45, e, 70); snd.play('kick', hard, 0.5, e, 60); snd.play('impact_plate', hard * 0.8, 0.5, e, 60);
        this.fx.spark(e.x, e.y, e.z, Math.round(4 + hard * 14)); this.fx.puff(e.x, e.y, e.z, 0.4 + hard * 0.5, 4); if (inside) this.shake += hard * 2.2;
        break;
      }
      case Ev.GLASS: snd.play('impact_plate', 0.7, 1.9, e, 40); snd.play('impact_stone', 0.4, 2.2, e, 40); for (let i = 0; i < 10; i++) this.fx.spawn(Cell.STREAK, false, e.x, e.y, e.z, (Math.random() - 0.5) * 4, Math.random() * 2.5, (Math.random() - 0.5) * 4, 0.012 + Math.random() * 0.014, 0, 0.8, 0.75, 0.9, 0.9, 0.8, -12, 0.4); break;
      case Ev.BROKE: {
        const what = e.bits & 15, inside = this.session.truck?.id === e.other;
        if (e.bits & Broke.MENDED) { snd.play('reload_in', 0.8, 0.7, e, 20); if (mine) this.say(`${PARTS[what]} mended`); break; }
        if (what === Broke.WRECK) { if (e.value) { this.fx.puff(e.x, e.y + 1, e.z, 2.4, 14, 3); snd.play('kick', 1, 0.3, e, 120); snd.play('shotgun_mid', 1, 0.4, e, 120); } if (inside) this.say(e.value ? 'The truck is gone' : 'On fire. Get out'); break; }
        snd.play(what >= Broke.TYRE ? 'shotgun_mid' : 'impact_plate', 0.7, what >= Broke.TYRE ? 1.7 : 0.7, e, 50);
        if (inside && e.value >= 1) this.say(what >= Broke.TYRE ? 'Tyre burst' : `${PARTS[what]} broken`);
        break;
      }
      case Ev.SPAWN:
        this.clearLimbs(e.who, body);
        body?.soak(false);
        if (mine) { this.input.yaw = e.yaw; this.input.pitch = 0; this.message = ''; }
        break;
      case Ev.ULT:
        if (e.bits & 4) { snd.play('ult_ice', 0.6, 1.4, at, 25); this.fx.spark(e.x, e.y, e.z, 14); if (mine) this.say(ULT_DEFS[e.other]?.name ?? ''); }
        else { this.ultFx.event(e, this.session.id, this.session.driving); if (mine && !(e.bits & 1)) this.ultFx.aiming = false; }
        break;
      case Ev.ZHIT: if (e.value) this.ultFx.arc(this.lastHit.x, this.lastHit.y, this.lastHit.z, e.x, e.y, e.z); else { this.lastHit.x = e.x; this.lastHit.y = e.y; this.lastHit.z = e.z; } break;
      case Ev.RIG: {
        const rig = this.trucks.rigOf(e.other);
        if (e.bits === Rig.FITTED) { rig?.flash(e.value); rig?.weldSparks(e.value, this.fx); snd.play('impact_metal', 0.85, 0.7, e, 35); snd.play('reload_in', 0.7, 0.8, e, 25); if (mine) this.say('Part bolted on'); }
        else if (e.bits === Rig.TAKEN) { snd.play('switch', 0.6, 0.9, e, 18); if (mine) { recordBlueprint(1 << (e.value & 63)); this.say(`Carrying ${upName(e.value)}`); } }
        else if (e.bits === Rig.BANG) {
          const q = this.session.trucks.find((o) => o.id === e.other && o.present);
          snd.play('shotgun_mid', 0.8, 1.35, e, 60); this.fx.puff(e.x, e.y, e.z, 0.7, 5, 1.2);
          if (q) {
            emitBackfireFx(this.fx, q.now, q.axes);
            for (let i = 0; i < 9; i++) this.fx.spawn(Cell.GLOW, true, e.x, e.y, e.z, q.now[TRUCK_POSE.VX] * 0.8 + (Math.random() - 0.5) * 2, 0.4 + Math.random(), q.now[TRUCK_POSE.VX + 2] * 0.8 + (Math.random() - 0.5) * 2, 0.3 + Math.random() * 0.25, -0.4, 0.12 + Math.random() * 0.16, 1, 0.5, 0.14, 0.9, -1, 0.5);
          }
          if (this.session.truck?.id === e.other) this.shake += 0.35;
        }
        else if (e.bits === Rig.SHED) {
          snd.play('part_drop', 0.88, 0.92 + Math.random() * 0.16, e, 45);
          if (this.session.truck?.id === e.other) { this.shake += 0.2; this.say(`Lost ${partBitName(e.value)}`); }
        }
        else if (e.bits === Rig.BLOCK) {
          if (this.session.truck?.id === e.other) { this.say(e.value ? `+${e.value} scrap, flares` : 'Roadblock'); snd.play(e.value ? 'switch' : 'hitmarker', 0.6, e.value ? 1 : 0.6); }
        }
        else if (e.bits === Rig.CLIMBER) {
          const ours = this.session.truck?.id === e.other;
          if (e.value < 2) { snd.play('land', 1, 0.75, e, 40); if (ours) { this.shake += 0.3; this.say(e.value ? 'On the roof' : 'On the bonnet'); } }
          else { snd.play('impact_body', 1, 0.8, e, 35); if (ours) this.shake += e.value > 2 ? 0.4 : 0.15; }
        }
        else if (e.bits === Rig.HOWL) {
          if (e.value === 0) snd.play('howl_swell', 1, 1, e, 90);
          else if (e.value === 1) { snd.play('howl_scream', 1, 0.97 + Math.random() * 0.06, e, 170); for (let i = 0; i < 6; i++) this.fx.puff(e.x + Math.sin(e.yaw) * (0.8 + i * 0.5), e.y + 0.1, e.z + Math.cos(e.yaw) * (0.8 + i * 0.5), 0.25 + i * 0.09, 1, 0.5); if (this.session.truck?.id === e.other) this.say('It called them'); }
          else { snd.play('howl_choke', 1, 1, e, 70); if (mine) this.say('Choked'); }
        }
        else if (e.bits === Rig.TAILED) {
          const ours = this.session.truck?.id === e.other;
          if (e.value < 100) { snd.play('tail_grab', 1, 1, e, 60); snd.play('tail_snarl', 0.9, 0.95, e, 60); if (ours) { this.shake += 0.45; this.say('On the tailgate'); } }
          else { snd.play('tail_snarl', 0.8, 1.35, e, 50); snd.play('kick', 0.7, 0.6, e, 40); if (ours) this.say('Off the tailgate'); }
        }
        else if (e.bits === Rig.SHAKEN) {
          snd.play('kick', 0.7, 0.7, e, 40);
          if (this.session.truck?.id === e.other) this.say(`${e.value} shaken off`);
        }
        else if (e.bits === Rig.BOWLED) { snd.play('kick', 0.9, 0.55, e, 45); this.fx.puff(e.x, e.y, e.z, 0.5, 5, 1.2); if (this.session.truck?.id === e.other) this.say(`${e.value} knocked down`); }
        else if (e.bits === Rig.BOLT) {
          snd.play('impact_metal', 0.85, 0.75, e, 30); snd.play('reload_in', 0.75, 0.85, e, 25);
          if (mine) this.say(`Bolted ${partBitName(e.value)} back on`);
        }
        else if (e.bits === Rig.THUMP) { snd.play((e.value & 15) === Fault.BONNET ? 'kick' : 'impact_plate', 0.8, (e.value & 15) === Fault.BONNET ? 0.6 : 0.9, e, 30); if (e.value & 16) snd.play('reload_in', 0.6, 0.8, e, 20); if (this.session.truck?.id === e.other) this.shake += 0.25; }
        else if (e.bits === Rig.FAULT) { if (this.session.truck?.id === e.other && ++this.known[e.value] === 3 && HABITS[e.value]) this.say(`${HABITS[e.value]}, this truck`, 3); if (e.value === Fault.BONNET) snd.play('kick', 0.9, 0.5, e, 40); else if (e.value === Fault.GEARBOX || e.value === Fault.WOBBLE) snd.play('impact_metal', 0.9, 0.5, e, 40); else if (e.value === Fault.ELECTRICS) snd.play('ult_zap', 0.35, 1.5, e, 25); }
        else if (e.bits === Rig.LIFTED) { snd.play(e.value ? 'reload_in' : 'impact_metal', 0.7, e.value ? 0.55 : 0.5, e, 24); }
        else if (e.bits === Rig.POWERED) { snd.play('reload_in', 1, 0.5, e, 40); snd.play('ult_ice', 0.5, 0.7, e, 40); this.fx.spark(e.x, e.y + 0.6, e.z, 22); this.say(`Battery in  +${e.value}`); }
        else if (e.bits === Rig.BOOM) { this.fx.puff(e.x, e.y + 0.5, e.z, Math.max(1.2, e.value * 0.35), 14, 2.5); this.fx.spark(e.x, e.y + 0.5, e.z, 18); snd.play('shotgun_mid', 1, 0.38, e, 90); snd.play('kick', 0.9, 0.4, e, 90); }
        else if (e.bits === Rig.LOADED) {
          const car = this.session.trucks.find((o) => o.id === e.other && o.present), n = e.value & 3, off = (e.value & 4) !== 0;
          if (car) this.trucks.thump(car, false, w3way);
          snd.play(n === 1 ? 'reload_out' : n === 2 ? 'reload_in' : 'bolt', 0.9, n === 1 ? 0.6 : n === 2 ? 0.5 : 0.55, e, 30);
          if (n === 3) snd.play('impact_metal', 0.8, 0.55, e, 35);
          if (off) snd.play('impact_plate', 0.5, 0.7, e, 20);
        }
        else if (e.bits === Rig.SHOT) {
          const car = this.session.trucks.find((o) => o.id === e.other && o.present), m = w3way;
          if (car && this.trucks.thump(car, true, m)) {
            this.shot(m, e, car.now);
            const near = Math.hypot(m.x - this.cam.x, m.z - this.cam.z);
            this.shake += this.session.truck?.id === e.other ? 1.1 : clamp(0.6 - near / 60, 0, 0.5);
          }
        }
        else if (e.bits === Rig.SOCKET) {
          const car = this.session.trucks.find((o) => o.id === e.other && o.present), m = w3way;
          if (car && this.trucks.socketShot(car, e, m)) {
            this.fx.muzzle(m.x, m.y, m.z, m.dx, m.dy, m.dz, 1, 1);
            const d = Math.hypot(e.x - m.x, e.y - m.y, e.z - m.z);
            if (d > 3) this.fx.spawn(Cell.STREAK, true, m.x, m.y, m.z, m.dx * 320, m.dy * 320, m.dz * 320, 0.02, 0, d / 320, 1, 0.78, 0.45, 0.8, 0, 0, 0.012);
            if (!e.value && d < 80) this.fx.puff(e.x, e.y, e.z, 0.16, 2, 0.5);
            snd.play('rifle_mid', 0.5, 1.06, m, 70);
          }
        }
        else if (e.bits === Rig.PLUGGED) {
          snd.play(e.value === 1 ? 'reload_in' : 'reload_out', 0.9, 0.7, e, 25); snd.play('impact_metal', 0.6, e.value === 2 ? 0.6 : 1.2, e, 25);
          this.fx.spark(e.x, e.y, e.z, e.value === 2 ? 20 : 8);
          if (body && e.who !== 255) body.shownMask |= LimbBit.ARM_R;
        }
        else if (e.bits === Rig.SLUNG) {
          if (e.value === 0) { snd.play('bolt', 0.9, 0.5, e, 30); snd.play('impact_metal', 0.6, 0.8, e, 30); }
          else if (e.value === 1) { this.trucks.fling(e.other); snd.play('whoosh', 1, 0.7, e, 50); snd.play('kick', 0.9, 0.5, e, 50); if (mine) this.shake += 0.6; }
          else { snd.play('kick', 1, 0.45, e, 60); snd.play('impact_plate', 0.8, 0.5, e, 50); this.fx.puff(e.x, e.y, e.z, 1.1, 8, 1.4); this.fx.spark(e.x, e.y, e.z, 10); if (mine) this.shake += 0.8; }
        }
        else if (e.bits === Rig.DUD) { snd.play('impact_metal', 0.9, 0.5, e, 40); this.fx.puff(e.x, e.y, e.z, 0.4, 4, 0.8); }
        else if (e.bits === Rig.FLAME) { rig?.flameJet(this.fx, e.value); snd.play('whoosh', 0.5, 0.65, e, 35); }
        else if (e.bits === Rig.SMOKE) { rig?.smokeBurst(this.fx, 14); snd.play('whoosh', 0.7, 0.5, e, 40); }
        else if (e.bits === Rig.GUN) { snd.play('rifle_mid', 0.55, 0.95, e, 55); this.fx.spark(e.x, e.y, e.z, 4); }
        else if (e.bits === Rig.SPEAR) { this.harpoons.fire(e.other, e.value, e.x, e.y, e.z, e.yaw, e.pitch); snd.play('grapple_fire', 1, 0.6, e, 55); snd.play('shotgun_mid', 0.35, 0.7, e, 45); if (mine) this.shake += 0.5; }
        else if (e.bits === Rig.HOOKED) { snd.play(e.value === 2 ? 'impact_metal' : 'impact_body', 1, 0.6, e, 50); snd.play('impact_plate', 0.6, 0.6, e, 40); this.fx.puff(e.x, e.y, e.z, 0.3, 4); if (this.session.truck?.id === e.other) this.shake += 0.4; }
        else if (e.bits === Rig.SMACK) { const hard = clamp(e.value / 20, 0.2, 1); snd.play('impact_body', hard, 0.55, e, 50); snd.play('kick', hard, 0.5, e, 45); this.fx.puff(e.x, e.y, e.z, 0.3 + hard * 0.5, 5, 1); }
        else if (e.bits === Rig.SNAP) { snd.play('shotgun_mid', 0.7, 1.7, e, 70); snd.play('grapple_fire', 0.8, 1.3, e, 45); this.fx.spark(e.x, e.y, e.z, 10); if (this.session.truck?.id === e.other) { this.shake += 0.7; this.say('Line snapped'); } }
        else if (e.bits === Rig.PULLED) { snd.play('impact_metal', 0.4, 1.5 + 0.2 * e.value, e, 25); if (this.session.truck?.id === e.other) { snd.play('switch', 0.35, 1.5, e, 20); this.fx.spark(e.x, e.y, e.z, 3); } }
        else if (e.bits === Rig.CUT || e.bits === Rig.LOOSE) snd.play('switch', 0.8, 0.7, e, 30);
        else if (e.bits === Rig.MISS) { snd.play('impact_metal', 0.6, 1.1, e, 40); this.fx.spark(e.x, e.y, e.z, 6); }
        else if (e.bits === Rig.MINE) { snd.play('impact_plate', 0.5, 1.3, e, 25); }
        else if (e.bits === Rig.RADIO) { snd.play('switch', 0.5, 1.1 + e.value * 0.15, e, 18); if (mine) this.say(e.value ? `Radio volume ${e.value}` : 'Radio off'); }
        break;
      }
        if (mine) { this.hud.hit(false); snd.play('hitmarker', e.bits & 8 ? 0.6 : 0.35, e.bits & 8 ? 0.8 : 1); } break;
      case Ev.ZDIE: if (mine) { this.hud.hit(true); snd.play('hitmarker', 0.6, 0.75); } break;
    }
  }
  /** The Thumper goes off: a flash as wide as the cab, smoke along the barrel, dust off the ground, and the shell a streak on its way to `to`. */
  private shot(m: { x: number; y: number; z: number; dx: number; dy: number; dz: number }, to: { x: number; y: number; z: number }, truck: ArrayLike<number>): void {
    // The flash and the smoke go along with the truck, or a fast one would leave them behind.
    const { fx, sound: snd } = this, r = (k: number): number => (Math.random() - 0.5) * k, ux = truck[TRUCK_POSE.VX], uz = truck[TRUCK_POSE.VX + 2];
    fx.spawn(Cell.MUZZLE, true, m.x + m.dx * 0.5, m.y + m.dy * 0.5, m.z + m.dz * 0.5, ux, 0, uz, 0.75, 4, 0.09, 1, 0.8, 0.5, 1);
    fx.spawn(Cell.GLOW, true, m.x + m.dx * 0.4, m.y, m.z + m.dz * 0.4, ux, 0, uz, 1.5, 3, 0.11, 1, 0.55, 0.2, 0.55);
    for (let i = 0; i < 16; i++) { const v = 3 + Math.random() * 11; fx.spawn(Cell.SMOKE + (i & 1), false, m.x, m.y, m.z, ux + m.dx * v + r(2.4), m.dy * v + r(2) + 0.3, uz + m.dz * v + r(2.4), 0.22, 1.8, 0.7 + Math.random() * 0.8, 0.7, 0.66, 0.6, 0.4, -0.3, 2.6); }
    for (let i = 0; i < 10; i++) fx.spawn(Cell.STREAK, true, m.x, m.y, m.z, ux + m.dx * 22 + r(12), m.dy * 22 + r(9), uz + m.dz * 22 + r(12), 0.02, 0, 0.16 + Math.random() * 0.2, 1, 0.72, 0.35, 1, -9, 1, 0.03);
    const ground = this.land ? this.land.height(m.x, m.z) : 0;
    if (m.y - ground < 4) fx.puff(m.x + m.dx * 2, ground + 0.1, m.z + m.dz * 2, 1.4, 9, 0.9);
    const d = Math.hypot(to.x - m.x, to.y - m.y, to.z - m.z) || 1, k = 140 / d;
    fx.spawn(Cell.GLOW, true, m.x, m.y, m.z, (to.x - m.x) * k, (to.y - m.y) * k, (to.z - m.z) * k, 0.16, 0, 0.5, 1, 0.75, 0.4, 1, -9.8, 0);
    snd.play('shotgun_mid', 1, 0.34, m, 160); snd.play('kick', 1, 0.35, m, 120); snd.play('impact_metal', 0.6, 0.4, m, 50);
  }
  private clearLimbs(who: number, body?: Soldier): void {
    for (const l of this.loose.values()) if (l.owner === who) this.dropLoose(l);
    if (body) body.shownMask = FULL_BODY_MASK;
  }
  /** The body in words: only what the silhouette cannot show. */
  private condition(v: View): string {
    const s = this.session.s, lines: string[] = [];
    if (!v.alive) return '';
    if (this.bare && this.level.open) {
      if (v.move === Move.CARRIED) return s.on === 63 ? '' : 'Fire: shoot from the empty shoulder';
      return v.move === Move.SEAT ? `New body in ${Math.max(1, Math.ceil(PODS.weld * (1 - this.pods.progress(this.session))))} s. Hold ${keyName(settings.binds.interact)}: junk body now` : '';
    }
    if (this.bare) return s.on >= 256 ? 'Looking through a camera' : v.move === Move.CARRIED ? 'In the bag' : `Only your head is left. A friend can carry it to the locker\n${this.squad.on ? `${keyName(settings.binds.command)}: take over another machine, ` : ''}hold ${keyName(settings.binds.interact)}: give up`;
    if (s.power < 40) lines.push(`Battery ${Math.ceil(s.power)}%`);
    if (s.load > 50) lines.push('Carrying a body: slow, no grapple'); else for (const r of this.session.remotes.values()) if (r.view.move === Move.CARRIED && (r.view.on & 63) - 1 === this.session.id) { lines.push('Carrying heads'); break; }
    if (isDown(s)) lines.push(s.fluid <= 0 ? 'Out of fluid: shut down' : 'Out of power: shut down');
    else if (s.fluid < 0.995) lines.push(`Fluid ${Math.ceil(s.fluid * 100)}%`);
    if (s.recalling && this.drowned) lines.push('Your magnet is jammed. Find the man with the antennas');
    if (s.legHurt >= 0.67) lines.push('Leg damaged: no sprint');
    if (this.session.truck && placeOf(s.seat) === Seat.PASSENGER && this.session.truck.search) {
      lines.push('Searchlight ON — aim with mouse');
    }
    return lines.join('\n');
  }
  /** What interact would do, in words. */
  private offer(): string {
    if (this.session.s.rope === Rope.ATTACHED && isTowed(this.session.s.rwho)) return `<span><kbd>${safe(keyName(settings.binds.grapple))}</kbd>${icon('exit')}<b>Let go</b></span><span><kbd>${safe(keyName(settings.binds.forward))}</kbd>${icon('road')}<b>Reel in</b></span><span><kbd>${safe(keyName(settings.binds.left))} ${safe(keyName(settings.binds.right))}</kbd>${icon('swing')}<b>Swing</b></span>`;
    const s = this.session.s, kind0 = s.offer & 15, truckish = s.offer >>> 16 || kind0 === Use.SEAT || kind0 === Use.MEND; if (truckish) return this.truckOffer();
    const kind = kind0, id = (s.offer >> 4) & 63, key = `<kbd>${safe(keyName(settings.binds.interact))}</kbd>`, v = this.viewOf(id), who = id === this.session.id ? '' : nameOf(id, v?.team ?? 0);
    const line = (i: Icon, text: string, hold = false): string => `<span>${key}${icon(i)}<b>${safe(text)}</b>${hold ? `<i class="hold" style="--v:${s.useT.toFixed(2)}"></i>` : ''}</span>`;
    switch (kind) {
      case Use.HEAD: return line('head', who);
      case Use.BODY: return line('people', `Carry ${who}`);
      case Use.WAKE: return line('power', s.offer >> 10 === 1 ? `Charge ${who}` : `Wake ${who}`, true);
      case Use.PLUG: return line('chassis', `Rebuild ${who}`.trim(), true);
      case Use.LEND: return line(1 << (s.offer >> 10) & (LimbBit.ARM_L | LimbBit.ARM_R) ? 'arm' : 'leg', `Lend ${who}`);
      case Use.CAMERA: return line('camera', 'Look');
      case Use.LEAVE: return s.seat ? line('exit', 'Get out') : line('camera', 'Leave');
      case Use.DROP: return line('drop', this.level.open ? 'Throw' : 'Put down');
      case Use.TAKE: {
        if (id === 2) return line('repair', 'Take crate', true);
        if (id === 6) {
          const lp = this.session.looseParts.find((q) => q.live && q.by < 0 && Math.hypot(q.x - s.x, q.z - s.z) < 3.2);
          return line('repair', `Pick up ${partBitName(lp?.partBit ?? 0)}`);
        }
        if (id === 7) {
          const lp = this.session.looseParts.find((q) => q.live && q.by === this.session.id);
          return line('drop', `Drop ${partBitName(lp?.partBit ?? 0)}`);
        }
        if (id === 8) return line('lamp', 'Scavenge headlight');
        if (s.haul) return `${line(id === 5 ? 'power' : 'drop', id === 5 ? 'Load' : 'Let go')}${this.teamwork()}`;
        if (id === 3) return line('cell', 'Lift');
        if (id !== 1) return line('cell', 'Take');
        const core = this.session.cores.find((k) => Math.hypot(k.x - s.x, k.z - s.z) < 3);
        return line(ULT_ICONS[core?.ultId ?? 0] ?? 'cell', 'Take core', true);
      }
      case Use.DROP: return line('repair', 'Drop crate');
      case Use.THROW: return line('cell', 'Throw');
      case Use.DRESS: return line('uniform', 'Wear');
      default: return '';
    }
  }
  /** Over the heavy battery: how well the two of them pull together, and which way the other one goes. */
  private teamwork(): string {
    const s = this.session.s;
    if (s.haul < 2) return `<span class="team">${icon('people')}<b>1/2</b></span>`;
    const v = Math.hypot(s.hvx, s.hvz), turn = Math.round((Math.atan2(s.hvx, s.hvz) - this.input.yaw) / 0.4) * 0.4, k = Math.round(s.hk * 10) / 10;
    return `<span class="team${s.haul > 2 ? ' bad' : ''}">${icon('people')}${v > 0.4 ? `<i class="way" style="transform:rotate(${turn.toFixed(1)}rad)"></i>` : ''}<i class="hold" style="--v:${k}"></i></span>`;
  }
  /** A tap and a hold on the same key, both told. */
  private truckOffer(): string {
    const s = this.session.s, key = `<kbd>${safe(keyName(settings.binds.interact))}</kbd>`, tap = s.offer & 0x7fff, hold = s.offer >>> 16, what = hold & 15, id = (hold >> 4) & 63, tapId = (tap >> 4) & 63, seat = (tap >> 4) & 15;
    const line = (i: Icon, text: string, u = -1): string => `<span>${key}${icon(i)}<b>${safe(text)}</b>${u >= 0 ? `<i class="hold" style="--v:${u.toFixed(2)}"></i>` : ''}</span>`;
    const out: string[] = [];
    if (tap && (tap & 15) === Use.MEND) {
      if (tapId === LATCH) out.push(line('sling', 'Tap: throw'));
      else if (tapId === BOLT_PART) {
        const lp = this.session.looseParts.find((q) => q.live && q.by === this.session.id);
        out.push(line('repair', `Bolt ${partBitName(lp?.partBit ?? 0)} on`));
      } else {
        const fault = this.session.trucks.find((q) => q.present && (s.seat ? q.id === truckOf(s.seat) : q.fault && Math.hypot(q.now[0] - s.x, q.now[2] - s.z) < 9))?.fault ?? 0;
        const jobLabel = FISTS[fault] ?? 'Hit it';
        out.push(line('hand', s.seat ? `Tap: ${jobLabel}` : jobLabel));
      }
    } else if (tap && (tap & 15) === Use.SEAT) out.push(s.seat ? line('exit', 'Tap: Get out') : seat === DOCK_SEAT ? line('sling', 'Lie in sling') : line('road', SEAT_NAMES[seat] ?? 'Get in'));
    if (s.seat && placeOf(s.seat) === DOCK_SEAT && this.session.truck?.dockMount === Mount.TAIL) out.push(`<span><kbd>${safe(keyName(settings.binds.fire))}</kbd>${icon('sling')}<b>Go</b></span>`);
    if (this.loadBeat()) out.length = 0;
    if (this.loot.near) out.unshift(`<span><kbd>${safe(keyName(settings.binds.magnet))}</kbd>${icon('magnet')}<b>Pull</b></span>`);
    if (s.seat && placeOf(s.seat) < CRADLE && !this.session.job) out.push(this.loadBeat() ? line('shell', 'Hold: load') : line('move', 'Hold: choose seat'), `<span><kbd>${safe(keyName(settings.binds.camera))}</kbd>${icon('camera')}<b>${this.outside ? 'Inside' : 'Outside'}</b></span>`);
    else if (hold) out.push(what === Use.MEND ? (id === 10 ? line('arm', 'Hold: plug arm in engine', s.useT) : id === 11 || id === SOCK_OUT ? line('arm', 'Hold: take arm back', s.useT) : id === SOCK_IN ? line('arm', 'Hold: plug in arm', s.useT) : id === OVERCLOCK ? line('power', 'Hold: overclock') : id === REBUILD ? line('head', hold >> 15 ? 'Hold: junk body' : `Hold: rebuild, ${(hold >> 10) * 5} scrap`, s.useT) : id === FIT ? line('repair', (hold >> 10) === PARTS_MOUNT ? 'Hold: install spare parts' : 'Hold: bolt part onto truck', s.useT) : line('repair', `Hold: repair ${(PARTS[id] ?? 'part').toLowerCase()}`)) : what === Use.SWAP ? line('move', `Hold: ${(SEAT_NAMES[id] ?? 'move over').toLowerCase()}`, s.useT) : line('road', 'Hold: heave it over'));
    return out.join('');
  }
  private emote = 0; private overGun = 0;
  private readonly spot = newSpot(); private spotted = false; private spotAt = 0;
  private get drowned(): boolean { const v = this.session.self; for (const r of this.session.remotes.values()) if (r.view.present && r.view.alive && r.view.gear & Kit.JAMMER && !allied(r.view.team, this.session.team) && Math.hypot(r.view.x - v.x, r.view.z - v.z) < FOES.jam) return true; return false; }
  private waveSeen = 0;
  private askKey = ''; private askT = 0;
  say(text: string, seconds = 3): void { this.message = text; this.messageT = seconds; }

  /** The tips of somebody's first road; null for whoever has had them. */
  coach: Coach | null = null;
  private drawHud(v: View, dt: number): void {
    const s = this.session.s, c = this.session, cam = this.stage.camera, e = this.stage.engine;
    this.messageT -= dt;
    this.pulse *= Math.exp(-6 * dt);
    const w = c.guns[v.weapon], spread = lerp(w.hip, w.ads, smooth(v.ads)) + (v.grounded ? 0 : 0.02) + (v.move === Move.SEAT ? 0 : 0.012 * clamp(Math.hypot(v.vx, v.vz) / 8, 0, 1)) + s.recP * 0.4 + v.heat * v.heat * GUN.heatSpread;
    const px = innerHeight / 2 / Math.tan(cam.fov / 2), first = this.boom < 0.35 && !this.orbit;
    // Show where the grapple would bite, but only if it would.
    let hook = v.alive === 1 && v.move !== Move.SEAT && v.rope === Rope.IDLE && v.ads < 0.1 && (v.mask & LimbBit.ARM_L) !== 0 && findHook(s, this.col, this.level, c.see(), this.hookAt, this.towAt), x = 0, y = 0;
    this.hud.reach(hook);
    if (this.mode === 'yard') {
      const far = v.rope !== Rope.IDLE ? Math.hypot(v.rx - v.x, v.ry - v.y - 1.3, v.rz - v.z) : 0, to = hook ? Math.hypot(this.hookAt.x - v.x, this.hookAt.y - v.y - 1.7, this.hookAt.z - v.z) : 0;
      this.hud.yard(`${Math.hypot(v.vx, v.vy, v.vz).toFixed(1)} m/s`, far ? `${far.toFixed(1)} m` : 'none', `${to ? to.toFixed(1) : 'nothing'}${to ? ' of ' : ' within '}${GRAPPLE.range.toFixed(0)} m`);
    } else this.hud.yard('', '', '');
    if (hook) {
      hook = (this.hookAt.anchor || this.hookAt.who !== -1) && this.project(this.hookAt);
      x = this.onScreen.x; y = this.onScreen.y;
    }
    this.hud.hook(x, y, hook, this.hookAt.who !== -1);
    // In third person the gun may be behind cover the camera sees past: mark where the round really stops.
    let stop = false;
    if (v.alive && s.cam > 0.5 && !(s.cover && s.peek < COVER.fire)) {
      const seen = c.see();
      solveAim(s, aimYaw(s), aimPitch(s), this.col, seen, this.aimAt);
      stop = lineOfFire(s, this.aimAt, this.col, seen, this.stopAt) < 1 && this.project(this.stopAt);
    }
    // Where a press would take you: only looked for a few times a second.
    if ((this.spotAt -= dt) <= 0) { this.spotAt = 0.1; this.spotted = v.alive === 1 && !s.cover && s.cgt <= 0 && s.grounded === 1 && v.move === Move.GROUND && v.ads < 0.1 && (v.mask & (LimbBit.LEG_L | LimbBit.LEG_R)) !== 0 && findCover(s, this.col, this.cmd.mx, this.cmd.mz, this.spot); }
    const here = this.spotted && this.project({ x: this.spot.x - this.spot.nx * COVER.gap, y: this.spot.y + (this.spot.kind === 1 ? 1 : 1.3), z: this.spot.z - this.spot.nz * COVER.gap });
    this.hud.cover(this.onScreen.x, this.onScreen.y, here, this.spot.near);
    if (this.seatAt && !this.wheel.open && performance.now() - this.seatAt > (this.loader.on ? LOADER_WHEEL_MS : 180)) this.seatWheel();
    this.thumpHud.update(v.alive === 1 && s.seat ? c.truck : null, s.seat ? placeOf(s.seat) : -1, this.loader, this.loadBeat(), safe(keyName(settings.binds.interact)));
    if (this.askAt && !this.wheel.open && performance.now() - this.askAt > 200) this.bodyWheel();
    this.wheel.update(dt); this.squad.wheel.update(dt);
    if (this.bare && this.input.active && this.input.holding('interact') && !(s.offer & 15)) { if (this.giveUp < 1 && (this.giveUp += dt / 1.5) >= 1) this.input.op(Op.GIVE_UP); } else this.giveUp = 0;
    this.marks.update(dt, (id) => this.viewOf(id), (p) => (this.project(p) ? this.onScreen : null));
    this.hud.blocked(this.onScreen.x, this.onScreen.y, stop);
    this.wayHome(s, v);
    let pins = 0;
    for (const k of c.cores) {
      const far = Math.hypot(k.x - v.x, k.z - v.z);
      if (far < 60 && pins < CORE_PINS) { const on = this.project(k); this.hud.core(pins++, on, this.onScreen.x, this.onScreen.y, k.ultId, Math.round(far)); }
    }
    while (pins < CORE_PINS) this.hud.core(pins++, false);
    this.hud.power(s.powerId, s.powerCd, s.powerFeed, s.power, this.ultFx.aiming ? (this.ultFx.good ? 1 : 2) : 0);
    this.hud.jobs.update(c.job, c.serverTick, this.input);
    const weld = s.offer >>> 16, welds = (weld & 15) === Use.MEND && ((weld >> 4) & 63) === REBUILD && s.useT > 0;
    this.hud.welder.update(welds && !c.job, weld >> 15 ? 0 : PODS.parts, s.useT, this.input);
    if (welds && c.truck && Math.random() < dt * 14) { onTruck(c.truck.now, c.truck.axes, (Math.random() - 0.3) * 0.9, SPOTS[CRADLE].y - 0.1, SPOTS[CRADLE].z, w3); this.fx.impact('metal', w3.x, w3.y, w3.z, 0, 1, 0, true); if (Math.random() < 0.4) this.sound.play('impact_metal', 0.25, 1.7); }
    if (this.squad.on) {
      const at = (p: { x: number; y: number; z: number }) => (this.project(p) ? this.onScreen : null);
      if (c.road && this.road.on) this.road.update(dt, c.road, v, this.cam, at, this.views(), c.team, settings.graphics === 'low');
      this.squad.update(dt, this.views(), c.team, (p) => (this.project(p) ? this.onScreen : null), (o) => Math.hypot(o.x - v.x, o.z - v.z), !v.alive, keyName(settings.binds.interact));
    }
    const ak = `${s.seat ? 1 : 0}:${s.offer}`;
    if (ak !== this.askKey || s.useT > 0) { this.askKey = ak; this.askT = 0; }
    else if (s.seat) this.askT += dt;
    const t = c.driving && v.alive === 1 ? c.truck : null;
    const rev = t ? t.now[TRUCK_POSE.REV] : 0, stick = !!t && !settings.autoGears && !t.stall && t.gear >= Gear.FIRST && this.cmd.mz > 0;
    const drive = t ? {
      gear: gearName(t.gear), kmh: Math.round(Math.hypot(t.now[TRUCK_POSE.VX], t.now[TRUCK_POSE.VX + 2]) * 3.6), fuel: t.fuel, cell: t.charge,
      stall: t.stall, up: stick && t.gear < Gear.TOP && rev > TRUCK.light - 350, lug: stick && t.gear > Gear.FIRST && rev < 1400, hand: (this.cmd.drive & 8) !== 0,
      hot: t.temp > 108 || t.radiator > 0.33, oil: t.oil < 0.3 || t.sump > 0.33, worn: t.wear > 0.5, flat: t.flat.some((f) => f > 0.33), hurt: t.engine > 0.33 || t.hull < 0.45,
      lamp: lampTrouble(t),
      fault: t.fault ? SIGNS[t.fault] : null, soon: t.warn,
    } : null;
    const car = this.chase.k > 0.5 && v.alive === 1 ? c.truck : null, slid = car && Math.hypot(car.now[TRUCK_POSE.VX], car.now[TRUCK_POSE.VX + 2]) > 4 ? wrapAngle(Math.atan2(car.now[TRUCK_POSE.VX], car.now[TRUCK_POSE.VX + 2]) - Math.atan2(car.axes[6], car.axes[8])) * 57.3 : 0;
    const trouble = c.truck?.fault ? [[SIGNS[c.truck.fault], c.truck.warn ? 'warn soon' : 'bad']] as [Icon, string][] : [];
    const carLamp = car ? lampTrouble(car) : 0;
    this.chaseHud.update(car ? {
      gear: gearName(car.gear), kmh: Math.round(Math.hypot(car.now[TRUCK_POSE.VX], car.now[TRUCK_POSE.VX + 2]) * 3.6), rev: car.now[TRUCK_POSE.REV] / TRUCK.limit, due: !!drive?.up, fuel: car.fuel, cell: car.charge, stall: car.stall,
      drift: Math.abs(slid) > 11 && Math.abs(slid) < 90 ? Math.round(slid / 2) * 2 : 0, driver: !!drive,
      noise: car.noise,
      lamps: [...trouble, ...(car.temp > 108 || car.radiator > 0.33 ? [['heat', 'bad']] : []), ...(car.oil < 0.3 || car.sump > 0.33 ? [['oil', 'bad']] : []), ...(car.engine > 0.33 || car.hull < 0.45 ? [['repair', 'bad']] : []), ...(carLamp ? [['lamp', carLamp === 2 ? 'bad' : 'warn']] : []), ...(car.flat.some((f) => f > 0.33) ? [['tyre', 'warn']] : [])] as [Icon, string][],
    } : null);
    this.hud.outside = !!car;
    this.coach?.update(c, this.wheel.open, air.night, dt);
    // The spear in hand: 2 ready, 1 out.
    const spear = c.truck && spearInHand(c.truck.kit, placeOf(s.seat), this.input.slot) ? 1 + Number(c.reels.filter((r) => r.truck === c.truck!.id && r.phase !== Spear.READY).length < spears(c.truck.kit)) : 0;
    this.hud.update(dt, {
      parts: v.parts, body: this.condition(v), worn: v.alive ? Math.min(1, Math.max(faint(s), s.torsoHurt * 0.7, partState(v.parts, 0) / 3)) : 0, charge: s.charge, mask: v.mask, ammo: spear ? Number(spear > 1) : ammoOf(s), gun: spear ? { ...w, name: 'Harpoon', mag: 1 } : w, scope: first && w.zoom < 0.6 && v.ads > 0.86, dot: first && w.zoom >= 0.6 && v.ads > 0.8 && this.arms.gun.glass.some((m) => m.isEnabled()), busy: v.act ? (v.act >= Act.CLEAR ? 'Clearing jam' : 'Reloading') : v.jam ? 'Jammed' : s.hot & (1 << v.weapon) ? 'Overheated' : v.heat > 0.7 ? 'Barrel hot' : '', gap: clamp(spread * px * 0.75, 3, 80),
      aiming: (v.ads > 0.6 && this.boom < 0.35) || !v.alive || !!drive, message: this.messageT > 0 ? this.message : '',
      note: c.waiting ? 'Guns at the locker' : '', ask: s.pinned > 0 ? `<span><kbd>${safe(keyName(settings.binds.jump))}</kbd>${icon('lost')}<b>Tap: struggle (${s.pinned})</b><i class="hold" style="--v:${s.struggle.toFixed(2)}"></i></span><span><kbd>${safe(keyName(settings.binds.magnet))}</kbd>${icon('arm')}<b>Hold: sacrifice arm</b><i class="hold" style="--v:${s.sacHold.toFixed(2)}"></i></span>` : this.giveUp > 0 ? `<span><kbd>${safe(keyName(settings.binds.interact))}</kbd>${icon('lost')}<b>Give up</b><i class="hold" style="--v:${this.giveUp.toFixed(2)}"></i></span>` : v.alive ? this.offer() : '',
      askLow: s.seat !== 0, askDim: s.seat !== 0 && this.askT > 4, drive,
      info: this.hud.showInfo ? `${Math.round(e.getFps())} fps  cpu ${this.frameMs.toFixed(1)} ms  gpu ${this.stage.gpuMs().toFixed(1)} ms  sim ${this.link.tickMs.toFixed(2)} ms (${this.link.tickWorst.toFixed(1)})${this.online ? `  round trip ${this.online.ping} ms` : ''}  draws ${this.draws()}  tex ${this.textureMemoryMb()} MB\n${MOVE_NAMES[v.move]}  ${Math.hypot(v.vx, v.vz).toFixed(1)} m/s\nlost ${(c.loss * 100).toFixed(1)}%  corrections ${c.corrections} (worst ${c.worst.toFixed(2)} m)` : '',
    });
  }
  private *views(): Iterable<View> { for (const r of this.session.remotes.values()) if (r.view.present) yield r.view; }
  /** F9: where the AI can walk (near you), and the cover it knows. */
  navShown = false;
  private nav: Nav | null = null;
  private navFor: Level | null = null;
  private navLines: LinesMesh[] = [];
  private navAsked = false;
  /** The whole graph once (walking pale, drops and jumps orange, the grapple blue), cover points (low green, high white), and where every fighter is going. */
  private showNav(): void {
    if (this.navFor !== this.level) { this.nav = new Nav(this.level, this.col); this.navFor = this.level; this.hideNav(); }
    const n = this.nav!, { scene } = this.stage;
    if (!this.navLines.length) {
      const sets: Vector3[][][] = [[], [], [], [], []];
      for (let i = 0; i < n.n; i++) for (let l = n.start[i]; l < n.start[i + 1]; l++) {
        const k = n.kind[l], j = n.to[l];
        if (k <= LinkKind.STEP && j < i) continue;
        sets[k <= LinkKind.STEP ? 0 : k === LinkKind.GRAPPLE ? 2 : 1].push([new Vector3(n.x[i], n.y[i] + 0.1, n.z[i]), new Vector3(n.x[j], n.y[j] + 0.1, n.z[j])]);
      }
      for (const c of n.covers) sets[c.kind === 1 ? 3 : 4].push([new Vector3(c.x, c.y + 0.1, c.z), new Vector3(c.x, c.y + (c.kind === 1 ? 1 : 1.8), c.z)]);
      const colours = [[1, 0.95, 0.7], [1, 0.5, 0.1], [0.3, 0.7, 1], [0.3, 1, 0.4], [1, 1, 1]];
      sets.forEach((lines, i) => { if (!lines.length) return; const m = CreateLineSystem(`nav${i}`, { lines }, scene); m.color = new Color3(...(colours[i] as [number, number, number])); m.isPickable = false; m.applyFog = false; this.navLines.push(m); });
    }
    if (this.navAsked) return;
    this.navAsked = true;
    void this.link.report().then((r) => {
      this.navAsked = false;
      this.ways?.dispose(); this.ways = null;
      if (!this.navShown) return;
      const lines: Vector3[][] = [];
      for (const m of r.minds) {
        const b = r.bodies.find((q) => q.id === m.id);
        if (!b?.alive) continue;
        const pts = [new Vector3(b.pos[0], b.pos[1] + 1, b.pos[2])];
        for (let i = 0; i < m.way.length; i += 3) pts.push(new Vector3(m.way[i], m.way[i + 1] + 0.3, m.way[i + 2]));
        if (pts.length > 1) lines.push(pts);
        // A second line to whoever they are after.
        const foe = r.bodies.find((q) => q.id === m.target);
        if (foe) lines.push([pts[0], new Vector3(foe.pos[0], foe.pos[1] + 1, foe.pos[2])]);
      }
      if (lines.length) { this.ways = CreateLineSystem('ways', { lines }, scene); this.ways.color = new Color3(1, 0.15, 0.6); this.ways.isPickable = false; this.ways.applyFog = false; }
    });
  }
  private ways: LinesMesh | null = null;
  private hideNav(): void { for (const m of this.navLines) m.dispose(); this.navLines = []; this.ways?.dispose(); this.ways = null; }
  private readonly aimAt = newAim();
  private readonly stopAt = { x: 0, y: 0, z: 0 };
  readonly onScreen = { x: 0, y: 0 };
  /** On foot with the truck out of sight: a small arrow on the way back to it. */
  private wayHome(s: { seat: number; alive: number }, v: { x: number; y: number; z: number }): void {
    let far = 1e9, home: { now: ArrayLike<number> } | null = null;
    if (!s.seat && s.alive && !this.bare) for (const t of this.session.trucks) if (t.present && !t.dead && t.kind < 4) { const d = Math.hypot(t.now[0] - v.x, t.now[2] - v.z); if (d < far) { far = d; home = t; } }
    if (home && far > 14) {
      homeAt.x = home.now[0]; homeAt.y = home.now[1] + 1; homeAt.z = home.now[2];
      const seen = this.project(homeAt) && this.onScreen.x > 0 && this.onScreen.x < innerWidth && this.onScreen.y > 0 && this.onScreen.y < innerHeight;
      if (!seen) { this.hud.home(Math.atan2(homeAt.x - this.cam.x, homeAt.z - this.cam.z) - aimYaw(this.session.s), Math.round(far)); return; }
    }
    this.hud.home(0, 0);
  }
  /** World point to CSS pixels in `onScreen`; false when behind the camera. */
  /** The ground under a point near height y. */
  floorAt(x: number, y: number, z: number): number { this.col.sweep(x, y + 1.2, z, 0, -3, 0, 0, 0, floorTrace); return floorTrace.brush < 0 ? y : y + 1.2 - 3 * floorTrace.t; }
  project(p: { x: number; y: number; z: number }): boolean {
    const cam = this.stage.camera;
    hookV.set(p.x, p.y, p.z);
    cam.getViewMatrix().multiplyToRef(cam.getProjectionMatrix(), hookM);
    Vector3.TransformCoordinatesToRef(hookV, hookM, hookV);
    this.onScreen.x = (hookV.x * 0.5 + 0.5) * innerWidth; this.onScreen.y = (0.5 - hookV.y * 0.5) * innerHeight;
    return hookV.z > 0 && hookV.z < 1;
  }
  textureMemoryMb(): number { return this.ground?.streamer.textureMemoryMb ?? 0; }
  draws(): number { return this.perf.drawCallsCounter.current; }
  aim(): { yaw: number; pitch: number } { return { yaw: aimYaw(this.session.s), pitch: aimPitch(this.session.s) }; }
}
const lookQ = new Quaternion(), lookE = new Vector3(), still = newView(0);
const EMPTY_FLARES: readonly FlareLike[] = [];
const ringAt = newRing();
const homeAt = { x: 0, y: 0, z: 0 };
const EMPTY_LOOSE: readonly never[] = [];
const beamBuf = { x: 0, z: 0, dx: 0, dz: 1, cosCone: 1, range: 0, night: 0 };
const bayPt = { x: 0, y: 0, z: 0 };
const PART_BIT_NAMES: Record<number, string> = {
  [PartBit.BUMPER]: 'bumper',
  [PartBit.MIRROR_L]: 'left mirror',
  [PartBit.MIRROR_R]: 'right mirror',
  [PartBit.DOOR_L]: 'left door',
  [PartBit.DOOR_R]: 'right door',
  [PartBit.EXHAUST]: 'exhaust',
  [PartBit.HUBCAP]: 'hubcap',
  [PartBit.TAILGATE]: 'tailgate',
};
const partBitName = (bit: number): string => PART_BIT_NAMES[bit] ?? 'part';
/** What a fist does about each trouble, and its sign on the dash. */
/** Said when the same trouble comes a third time in a run: by then one knows the truck. */
const HABITS: readonly string[] = ['', 'Always backfiring', 'Always stalling', 'Always the bonnet', 'Always the horn', 'Always the gearbox', 'Always the electrics', 'Always the throttle', 'Always the wheels'];
const FISTS: Record<number, string> = { [Fault.BONNET]: 'Slam bonnet', [Fault.HORN]: 'Thump horn', [Fault.GEARBOX]: 'Clear gearbox', [Fault.ELECTRICS]: 'Fix under dash', [Fault.THROTTLE]: 'Free pedal', [Fault.WOBBLE]: 'Tighten nuts' };
const SIGNS: readonly Icon[] = ['fault', 'bang', 'power', 'bonnet', 'horn', 'gearbox', 'light', 'pedal', 'nut', 'engine', 'heat', 'oil', 'clutch', 'tyre'];
const PARTS = ['Engine', 'Radiator', 'Oil sump', 'Clutch', 'Fuel tank', 'Front left wheel', 'Front right wheel', 'Rear left wheel', 'Rear right wheel', 'Truck'], SEAT_NAMES = ['Drive', 'Ride in front', 'Man the gun', 'Ride left', 'Ride right', 'Ride at the back', 'Roof platform'];
const spinQ = Quaternion.Identity(), hookV = Vector3.Zero(), hookM = Matrix.Identity();
const sgIn = Vector3.Zero(), sgGrip = Vector3.Zero(), sgWay = Vector3.Zero(), sgGoal = Vector3.Zero(), sgTurn = Quaternion.Identity();
const JOINT: Record<number, string> = {
  [LimbBit.HEAD]: 'Head', [LimbBit.ARM_L]: 'lowerarm_l', [LimbBit.ARM_R]: 'lowerarm_r', [LimbBit.LEG_L]: 'calf_l', [LimbBit.LEG_R]: 'calf_r',
  [LimbBit.PLATE_SH_L]: 'upperarm_l', [LimbBit.PLATE_SH_R]: 'upperarm_r', [LimbBit.PLATE_ARM_L]: 'lowerarm_l', [LimbBit.PLATE_ARM_R]: 'lowerarm_r',
};
/** Seconds a fallen body stays. */
const HUSK = 60;
const limbName = (bit: number): string => ({ [LimbBit.ARM_L]: 'left arm', [LimbBit.ARM_R]: 'right arm', [LimbBit.LEG_L]: 'left leg', [LimbBit.LEG_R]: 'right leg' } as Record<number, string>)[bit] ?? 'part';
const LOST: Record<number, string> = {
  [LimbBit.ARM_L]: 'Left arm off. Hold F to pull it back', [LimbBit.ARM_R]: 'Right arm off. Hold F to pull it back',
  [LimbBit.LEG_L]: 'Left leg off. Hold F to pull it back', [LimbBit.LEG_R]: 'Right leg off. Hold F to pull it back',
};
