// Pure TS: no Babylon, DOM or server imports anywhere in shared/.

/** Bitmask. NEVER renumber: it goes on the wire. The PLATE_ bits are ballistic plates and shoulder/arm guards. */
export const LimbBit = {
  HEAD: 1 << 0,
  TORSO: 1 << 1,
  ARM_L: 1 << 2,
  ARM_R: 1 << 3,
  LEG_L: 1 << 4,
  LEG_R: 1 << 5,
  PLATE_SH_L: 1 << 6,
  PLATE_SH_R: 1 << 7,
  PLATE_CHEST: 1 << 8,
  PLATE_BACK: 1 << 9,
  PLATE_ARM_L: 1 << 10,
  PLATE_ARM_R: 1 << 11,
} as const;
export type LimbName = keyof typeof LimbBit;

export const LIMB_NAMES = Object.keys(LimbBit) as LimbName[];
export const LIMB_COUNT = LIMB_NAMES.length;
export const FULL_BODY_MASK = (1 << LIMB_COUNT) - 1;
export const isPlate = (bit: number): boolean => bit >= LimbBit.PLATE_SH_L;
/** Bit to 0..11 index. */
export const bitIndex = (bit: number): number => 31 - Math.clz32(bit);

/** Bits that go with a limb when it comes off, and that must wait for it to come back. */
export const PARENT_LIMB: Record<number, number> = {
  [LimbBit.PLATE_SH_L]: LimbBit.ARM_L,
  [LimbBit.PLATE_ARM_L]: LimbBit.ARM_L,
  [LimbBit.PLATE_SH_R]: LimbBit.ARM_R,
  [LimbBit.PLATE_ARM_R]: LimbBit.ARM_R,
};

/** Teams: 0 the robots, 4 the people who fight beside them, everyone else for themselves. */
export const FIRETEAM = 4;
/** A second crew of machines, hostile to the first. */
export const ROGUES = 5;
export const machine = (team: number): boolean => team === 0 || team === ROGUES;
export const allied = (a: number, b: number): boolean => a === b || (a === 0 && b === FIRETEAM) || (a === FIRETEAM && b === 0);

export const Move = { GROUND: 0, AIR: 1, SLIDE: 2, WALLRUN: 3, MANTLE: 4, /** A live head rolling on its own. */ HEAD: 5, /** On someone's back or in their bag; the server places it. */ CARRIED: 6, /** In a seat of a truck, which places it. The last free value. */ SEAT: 7 } as const;
export const MOVE_NAMES = ['GROUND', 'AIR', 'SLIDE', 'WALLRUN', 'MANTLE', 'HEAD', 'CARRIED', 'SEAT'] as const;
/** A body with its own feet under it: it can be bumped into, and walks. */
export const onFoot = (move: number): boolean => move < Move.HEAD;
export const seated = (move: number): boolean => move === Move.SEAT;
/** A body that shoots and is seen doing so, on foot or in a seat. */
export const armed = (move: number): boolean => move < Move.HEAD || move === Move.SEAT;
/** `PlayerState.seat`, and the byte on the wire: truck and place in it, plus one. */
export const seatOf = (truck: number, place: number): number => 1 + truck * 16 + place;
export const truckOf = (seat: number): number => (seat ? (seat - 1) >> 4 : -1);
export const placeOf = (seat: number): number => (seat ? (seat - 1) & 15 : -1);

export const Btn = {
  JUMP: 1, SPRINT: 2, SLIDE: 4, FIRE: 8, ADS: 16, RELOAD: 32, GRAPPLE: 64, MAGNET: 128, KICK: 256,
  /** View state, not a key: the player is looking through the shoulder camera. */
  THIRD: 512,
  /** Interact: a tap or a hold. */
  USE: 1024,
  /** Into cover, or out of it. The last free button. */
  COVER: 2048,
} as const;

/** HOOKED: biting an enemy, either about to tear a limb off or waiting to see whether E stays held. */
export const Rope = { IDLE: 0, FLYING: 1, ATTACHED: 2, HOOKED: 3 } as const;

/** Part upgrades. Each sits on one part and is lost with it. */
export const Upgrade = { SHIELD: 1, OPTICS: 2, ACTUATORS: 4 } as const;
/** The same number also says that the gun's laser and light are switched off. */
export const DARK = 8;
/** And that the gun arm stands guard somewhere. */
export const SENTRY_OUT = 16;
/** What sets a special enemy apart, in the same number. */
export const Kit = { HUNTER: 32, JAMMER: 64, ROCKET: 128 } as const;
/** The upgrade that sits on a part. */
export const upgradeOn = (bit: number): number => (bit === LimbBit.ARM_L ? Upgrade.SHIELD : bit === LimbBit.HEAD ? Upgrade.OPTICS : bit === LimbBit.LEG_R ? Upgrade.ACTUATORS : 0);

/** What interact would do, as the server sees it: kind, then a body (or camera) at bit 4, then a limb's index at bit 10. */
export const Use = { NONE: 0, HEAD: 1, BODY: 2, WAKE: 3, PLUG: 4, LEND: 5, CAMERA: 6, LEAVE: 7, DROP: 8,
  /** The power cell in and out of hand, and the clothes of somebody who no longer needs them. */
  TAKE: 9, THROW: 10, DRESS: 11,
  /** Into a seat of a truck (`seatOf`), out of it, over to another one, mending what the seat reaches, back onto its wheels. */
  SEAT: 12, MEND: 13, SWAP: 14, RIGHT: 15 } as const;
export const useOf = (kind: number, id: number, limb = 0): number => kind | (id << 4) | (limb << 10);

export const PartMode = {
  REST: 0, LOOSE: 1, RECALL: 2, GRAB: 3, FLIGHT: 4,
  /** A gun arm standing guard; a head bowled out to scout. */
  SENTRY: 5, THROWN: 6,
  /** On a scrap hunter's back. */
  HAULED: 7,
} as const;

/** Whose limb a body wears at LimbBit index `i` (0 to 5). */
export interface Worn { foreign: number; from0: number; from1: number }
export const originOf = (w: Worn, i: number, self: number): number => (w.foreign & (1 << i) ? ((i < 3 ? w.from0 : w.from1) >>> ((i % 3) * 8)) & 255 : self);
export function setOrigin(w: Worn, i: number, id: number, self: number): void {
  const at = (i % 3) * 8, v = id === self ? 0 : id;
  if (i < 3) w.from0 = ((w.from0 & ~(255 << at)) | (v << at)) >>> 0; else w.from1 = ((w.from1 & ~(255 << at)) | (v << at)) >>> 0;
  w.foreign = id === self ? w.foreign & ~(1 << i) : w.foreign | (1 << i);
}

/** What the hands are doing while `reloadT` runs. Each kind has small seeded variations, added to these. */
export const Act = { NONE: 0, TACTICAL: 1, EMPTY: 4, CLEAR: 7 } as const;

/** Discrete requests, applied exactly once. `opArg` picks the unit group for orders. Not `Act`: that is the reload kind. */
export const Op = {
  NONE: 0, INTERACT: 1, DROP: 2, LEND_ARM_L: 3, LEND_ARM_R: 4, LEND_LEG_L: 5, LEND_LEG_R: 6,
  EMOTE_1: 7, EMOTE_2: 8, EMOTE_3: 9, EMOTE_4: 10, PING: 11, REBUILD: 12, THROW_HEAD: 13, SENTRY: 14, TAKE_OVER: 15, LIGHT: 16, GIVE_UP: 17,
  ORDER_MOVE: 20, ORDER_HOLD: 21, ORDER_FOLLOW: 22, ORDER_COVER: 23, ORDER_SUPPRESS: 24, ORDER_FLANK: 25,
  ORDER_BREACH: 26, ORDER_GRAPPLE: 27, ORDER_REGROUP: 28, ORDER_RECOVER: 29,
  /** What these mean depends on what you look at: see `command` in squad.ts. */
  ORDER_ATTACK: 30, ORDER_FETCH: 31,
  /** Slice 10: Ultimates (key 4), battery feeding, repair/overclock quiz answers, and ultimate cores. */
  POWER_AIM: 32, POWER_FIRE: 33, POWER_CANCEL: 34, REPAIR_ANSWER: 35, FEED: 36, OVERCLOCK_JOB: 37, TAKE_CORE: 38,
  /** Slice 12: truck radio knob, garage mount moves, show-off looks, and docking a friend onto a truck mount. */
  RADIO: 39, FIT_MOVE: 40, LOOK: 41, DOCK: 42,
  /** Slice 16: car-mode seat selection menu (0..6 = seat, 255 = exit). */
  SEAT_PICK: 43,
  /** Slice 17: throw road flare, toggle passenger searchlight, set ram plough blade (0=mid,1=low,2=high), fire cab shock cage. */
  FLARE: 44, SEARCHLIGHT: 45, PLOUGH_POS: 46, SHOCK_CAGE: 47,
  /** The driver leans on the horn: every ear within earshot turns to the truck. */
  HORN: 48,
  /** Slice 18: somebody aboard cuts the harpoon's line. */
  CUT_LINE: 56,
} as const;

/** Battery floor below which ultimates, feeding, and overclock drain refuse to go (robot shuts down at 0). */
export const LOW_POWER = 20;

export const isOrder = (op: number): boolean => op >= Op.ORDER_MOVE && op <= Op.ORDER_FETCH;

/** One tick of player intent. Angles are already quantised by `quantiseCmd`, so client and server agree. */
export interface Cmd {
  seq: number;
  mx: number;
  mz: number;
  yaw: number;
  pitch: number;
  buttons: number;
  /** Wanted weapon slot 0..2. */
  slot: number;
  /** One of `Op`, and its argument (0 to 255). Brains must clear it after each step. */
  op: number;
  opArg: number;
  /** From the driver's seat only, else 0: 16 plus the wanted gear (see `Gear` in truck.ts), plus 8 with the handbrake on. */
  drive: number;
  /** Server tick the client was looking at (remote players are drawn in the past). */
  viewTick: number;
}

export const Ev = {
  JUMP: 1, LAND: 2, STEP: 3, SLIDE: 4, WALL: 5, MANTLE: 6,
  ROPE_FIRE: 7, ROPE_HIT: 8, ROPE_END: 9,
  FIRE: 10, DRY: 11, RELOAD: 12, RELOADED: 13, SWITCH: 14, KICK: 15,
  /** A round stuck, the barrel cooked itself shut, a reload or clearing was broken off. */
  JAM: 16, OVERHEAT: 17, CANCEL: 18,
  HIT: 19, SEVER: 20, DOCK: 21, DEATH: 22, SPAWN: 23, TAP: 24, TEAR: 25,
  /** Made whole at a locker; a machine ran dry and stopped. */
  REPAIR: 26, DOWN: 27,
  /** Someone calls out (`bits` is a `Bark`); the state of the mode changed (see shared/skirmish.ts). */
  BARK: 28, MODE: 29,
  /** A head left its ruined body; somebody or some place was pointed out; picked up or put down; a limb changed hands; started again; a sentry fired (as FIRE). */
  POP: 30, MARK: 31, CARRY: 32, LEND: 33, WAKE: 34, SHOT: 35,
  /** A rocket leaves (`other` is its number) and bursts; a limb is stolen (`value` 1) or gone for good (0); a gesture; new gear. */
  ROCKET: 36, BLAST: 37, HAUL: 38, EMOTE: 39, UPGRADE: 40,
  /** News of the road: `bits` is a `Note`, `value` its number. */
  NOTE: 41,
  /** Cover: 1 back against it, 2 running for it, 0 off again. */
  COVER: 42,
  /** Trucks, whose number is `other`: somebody got in (`bits` is the seat) or out (0); it hit something (`value` is the energy in kJ); a part broke or was mended (`bits` is a `Broke`, `value` how bad); glass (`bits` is the pane, `value` its state). */
  SEAT: 43, CRASH: 44, BROKE: 45, GLASS: 46,
  /** An ultimate (`other` is which): `bits` 0 as it winds up (`value` its size), 1 as it lands (`value` its reach in metres), plus 2 with somebody bracing. The place and the look are where it is and where it points. */
  ULT: 47,
  /** The dead, sent small: a round went in (`other` is the slot, 80 and up a pile; `bits` the limb's index, plus 8 for a weak point); one fell (`bits` the limb's index, plus its kind from bit 4; `value` how hard it is thrown, m/s, along `yaw`). `who` did it, 255 for nobody. */
  ZHIT: 48, ZDIE: 49,
  /** Slice 12: truck upgrades & workshop (`other` is truck or crate, `bits` is `Rig`, `value` is mount/tier/level). */
  RIG: 50,
} as const;
export const Broke = { ENGINE: 0, RADIATOR: 1, SUMP: 2, CLUTCH: 3, TANK: 4, TYRE: 5, WRECK: 9, MENDED: 16 } as const;
export const Note = {
  GO: 0, STEAL: 1, HOLD: 2, SEEN: 3, BLOWN: 4, DRESSED: 5, REINFORCED: 6, HUNTERS: 7, CHIEF: 8, WAVE: 9, GATE: 10, CELL: 11, SCRAP: 12, PART: 13, UPGRADE: 14, CHASSIS: 15,
  DRONE_DOWN: 16, CAMERA_DOWN: 17, WON: 18, LOST: 19, FUEL: 20,
  /** At the end: `bits` has the award from bit 8 (see tally.ts); the number shown is `value` times `other`. */
  AWARD: 21,
} as const;
/** Event types raised by predicted code: the owning client has already played them. */
export const PREDICTED = new Uint8Array(256);
for (const t of [Ev.JUMP, Ev.LAND, Ev.STEP, Ev.SLIDE, Ev.WALL, Ev.MANTLE, Ev.ROPE_FIRE, Ev.ROPE_HIT, Ev.ROPE_END, Ev.FIRE, Ev.DRY, Ev.RELOAD, Ev.RELOADED, Ev.SWITCH, Ev.KICK, Ev.JAM, Ev.OVERHEAT, Ev.CANCEL, Ev.COVER]) PREDICTED[t] = 1;

/** Flat so a pool of them never allocates. Meaning of a/b/n/x.. depends on the type. */
export interface GameEvent {
  type: number;
  tick: number;
  /** Player the event is about. */
  who: number;
  /** Second player (attacker for HIT and DEATH), or weapon for FIRE. */
  other: number;
  /** Limb bit, or RNG seed for FIRE. */
  bits: number;
  value: number;
  x: number; y: number; z: number;
  yaw: number; pitch: number;
}
