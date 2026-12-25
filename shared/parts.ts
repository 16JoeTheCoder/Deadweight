// Every gun part: what it mounts to, what it lets you mount, its real dimensions and what it does to the numbers.
// Millimetres, in the part's own space: +x muzzle, +y left, +z up, origin where it mounts. The models in tools/sculta/guns
// are drawn in the same spaces, so a slot position here is where the next part's origin goes.

/** Categories, in the order the bench lists them. */
export const KINDS = {
  receiver: 'Receiver', barrel: 'Barrel', gas: 'Gas block', hand: 'Handguard', muzzle: 'Muzzle', buffer: 'Buffer', stock: 'Stock', grip: 'Grip', cover: 'Top cover', slide: 'Slide',
  fore: 'Foregrip', mag: 'Magazine', optic: 'Sight', rear: 'Rear sight', front: 'Front sight', mount: 'Mount', side: 'Laser or light', charge: 'Charging handle', trigger: 'Trigger', tube: 'Magazine tube', back: 'Backstrap',
} as const;
export type Kind = keyof typeof KINDS;

/** What each fitting is called when something does not match it. */
export const FITS: Record<string, string> = {
  'ar-barrel': '5.56 barrel nut', 'ar-gas': 'carbine gas journal', 'ar-hand': 'carbine barrel nut', 'ar-buffer': 'carbine receiver thread', 'ar-tube': 'carbine buffer tube', 'ar-grip': 'carbine grip screw', 'ar-mag': '5.56 magazine well', 'ar-charge': 'carbine upper', 'ar-trigger': 'carbine trigger pocket',
  'ak-barrel': '7.62x39 trunnion', 'ak-gas': 'long-stroke gas port', 'ak-hand': 'AK handguard retainer', 'ak-stock': 'AK rear trunnion', 'ak-grip': 'AK grip nut', 'ak-mag': 'rock-in 7.62x39 well', 'ak-cover': 'AK cover rails', 'ak-trigger': 'AK trigger pins', 'ak-spring': 'AK recoil spring guide',
  'p-barrel': '9 mm slide', 'p-slide': 'pistol frame', 'p-mag': '9 mm grip well', 'p-sight': 'slide dovetails', 'p-cut': 'optic cut in the slide', 'p-trigger': 'striker trigger housing', 'p-back': 'pistol backstrap', 'p-rail': 'short rail under the frame',
  's-barrel': '9 mm carbine trunnion', 's-hand': 'submachine gun nose cap', 's-mag': '9 mm carbine well', 's-stock': 'submachine gun end plate', 's-charge': 'submachine gun cocking tube',
  'g-barrel': '12 gauge receiver ring', 'g-tube': '12 gauge tube thread', 'g-pump': 'action bars', 'g-stock': '12 gauge stock bolt', 'g-rail': 'drilled receiver top', 'g-choke': '12 gauge choke thread',
  'd-barrel': '7.62x51 barrel nut', 'd-mag': '7.62x51 magazine well',
  'l-barrel': 'quick-change barrel latch', 'l-hand': 'machine gun forend', 'l-mag': 'belt box bracket', 'l-stock': 'machine gun rear block',
  't-556': '5.56 muzzle thread', 't-762': '7.62 muzzle thread', 't-9': '9 mm muzzle thread', rail: 'accessory rail', under: 'slots under the handguard', side: 'slots beside the handguard',
};

export interface Slot { id: string; kind: Kind; takes: readonly string[]; at: readonly [number, number, number]; /** The gun cannot fire without it. */ must?: boolean; /** Half a turn about the bore, for the right side. */ over?: boolean }
/** Changes to the platform's numbers. `kg` and `ergo` add; the rest are percentages, except noise in decibels. */
export interface Mods { kg: number; ergo?: number; up?: number; aside?: number; moa?: number; speed?: number; heat?: number; cool?: number; jam?: number; noise?: number; hip?: number; reload?: number; rate?: number }
export interface Part {
  id: string; name: string; kind: Kind; fits: string; model: string; mods: Mods; slots: readonly Slot[]; note: string;
  /** Length forward of the mount: barrels, muzzles, handguards. */
  len?: number;
  /** Aiming point: x of the eye side, height over the mount, and how much the view narrows. */
  eye?: readonly [number, number, number];
  /** Rounds. */
  holds?: number;
  /** Butt position from the mount, for shouldering. */
  butt?: readonly [number, number];
  /** Where the left hand holds. */
  hold?: readonly [number, number];
  /** Moving group it belongs to: the magazine or fore-end, or the bolt. */
  moves?: 'mag' | 'bolt';
  platform?: Platform;
}
export interface Platform {
  name: string; key: 'rifle' | 'pump' | 'pistol';
  /** Which carry slot it goes in: 0 or 1 long guns, 2 sidearm. */
  sidearm: boolean;
  auto: boolean; damage: number; pellets: number; speed: number; interval: number; hip: number; up: number; aside: number; moa: number; ergo: number; refKg: number;
  heat: number; cool: number; jam: number; clear: number; noise: number; push: number; reload: number; reloadEmpty: number; shell: number; plusOne: boolean; climb: readonly number[]; drift: readonly number[]; loop: number;
  /** Palm of the right hand (the gun's origin in the game), ejection port, charging handle, magazine grab point. */
  palm: readonly [number, number]; eject: readonly [number, number, number]; rack: readonly [number, number, number]; grab: readonly [number, number];
  /** How far the bolt travels. */
  throw: number;
  /** Sound family. */
  sound: 'rifle' | 'shotgun' | 'pistol';
}

const RAIL = 30.5;
const P = (kind: Kind, id: string, name: string, fits: string, model: string, mods: Mods, note = '', more: Partial<Part> = {}): Part => ({ id, name, kind, fits, model, mods, note, slots: [], ...more });
const S = (id: string, kind: Kind, takes: string | string[], x: number, y: number, z: number, must = false, over = false): Slot => ({ id, kind, takes: typeof takes === 'string' ? [takes] : takes, at: [x, y, z], must, over });
/** What a handguard of this length offers. */
const guardSlots = (len: number, half = 20.5, top: number | null = RAIL): Slot[] => [
  ...(top === null ? [] : [S('front', 'front', 'rail', len - 22, 0, top)]),
  S('under', 'fore', 'under', Math.round(len * 0.62), 0, -half), S('left', 'side', 'side', len - 72, half, 0), S('right', 'side', 'side', len - 72, -half, 0, false, true),
];
const AR_CLIMB = [1.15, 1.2, 1.25, 1.2, 1.1, 1, 0.9, 0.85, 0.8, 0.75, 0.72, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7];
const AR_DRIFT = [0.1, 0.3, 0.45, 0.6, 0.5, 0.1, -0.5, -0.9, -1.1, -1.2, -1.1, -0.8, -0.3, 0.3, 0.8, 1.1, 1.2, 1.1, 0.8, 0.3, -0.2, -0.6, -0.6, -0.2];

export const PARTS: readonly Part[] = [
  // ---------------------------------------------------------------- carbine, 5.56
  P('receiver', 'ar', 'Carbine receiver set', '', 'ar.receiver', { kg: 1.02 }, 'Direct gas, 5.56x45. The benchmark.', {
    platform: { name: 'Carbine', key: 'rifle', sidearm: false, auto: true, damage: 24, pellets: 1, speed: 880, interval: 0.085, hip: 0.022, up: 16, aside: 7.6, moa: 3, ergo: 52, refKg: 3.2, heat: 0.03, cool: 0.15, jam: 0.0011, clear: 1.05, noise: 164, push: 0.5, reload: 1.9, reloadEmpty: 2.5, shell: 0, plusOne: true, climb: AR_CLIMB, drift: AR_DRIFT, loop: 8, palm: [-172, -88], eject: [-62, -14, 2], rack: [-184, 0, 17], grab: [-43, -120], throw: 62, sound: 'rifle' },
    slots: [S('barrel', 'barrel', 'ar-barrel', 0, 0, 0, true), S('hand', 'hand', 'ar-hand', 0, 0, 0), S('buffer', 'buffer', 'ar-buffer', -193, 0, 0, true), S('grip', 'grip', 'ar-grip', -152, 0, -46, true), S('mag', 'mag', 'ar-mag', -43, 0, -62, true), S('charge', 'charge', 'ar-charge', -120, 0, 14.5, true), S('trigger', 'trigger', 'ar-trigger', -118, 0, -46, true), S('optic', 'optic', 'rail', -95, 0, RAIL), S('rear', 'rear', 'rail', -166, 0, RAIL)],
  }),
  P('barrel', 'ar-b11', '11.5 in barrel', 'ar-barrel', 'ar.barrel11', { kg: 0.62, ergo: 7, speed: -9, moa: 18, up: 8, aside: 8, heat: 12, noise: 3 }, 'Short and quick, loud and slow.', { len: 292, slots: [S('gas', 'gas', 'ar-gas', 190, 0, 0, true), S('muzzle', 'muzzle', 't-556', 292, 0, 0)] }),
  P('barrel', 'ar-b14', '14.5 in barrel', 'ar-barrel', 'ar.barrel14', { kg: 0.78 }, 'Does everything well.', { len: 368, slots: [S('gas', 'gas', 'ar-gas', 198, 0, 0, true), S('muzzle', 'muzzle', 't-556', 368, 0, 0)] }),
  P('barrel', 'ar-b18', '18 in heavy barrel', 'ar-barrel', 'ar.barrel18', { kg: 1.15, ergo: -7, speed: 6, moa: -32, up: -10, aside: -8, heat: -18, cool: 6 }, 'Rifle-length gas, soft and exact.', { len: 457, slots: [S('gas', 'gas', 'ar-gas', 312, 0, 0, true), S('muzzle', 'muzzle', 't-556', 457, 0, 0)] }),
  P('gas', 'ar-gl', 'Low-profile gas block', 'ar-gas', 'ar.gasLow', { kg: 0.04 }, 'Hides under any handguard.'),
  P('gas', 'ar-gs', 'Gas block with front sight', 'ar-gas', 'ar.gasSight', { kg: 0.14, ergo: -1, jam: -8 }, 'Pinned and solid. Needs a guard that ends before it.', { slots: [] }),
  P('hand', 'ar-h9', '9 in slotted handguard', 'ar-hand', 'ar.hand9', { kg: 0.27, ergo: 4, cool: 8 }, '', { len: 235, hold: [165, -22], slots: guardSlots(235) }),
  P('hand', 'ar-h12', '12 in slotted handguard', 'ar-hand', 'ar.hand12', { kg: 0.34, ergo: 3, moa: -6, cool: 10 }, 'Free-floated, so your grip never moves the barrel.', { len: 308, hold: [205, -22], slots: guardSlots(308) }),
  P('hand', 'ar-h15', '15 in slotted handguard', 'ar-hand', 'ar.hand15', { kg: 0.41, ergo: 1, moa: -10, up: -3, cool: 10 }, 'Room for a long reach.', { len: 382, hold: [245, -22], slots: guardSlots(382) }),
  P('hand', 'ar-hp', 'Ribbed polymer handguard', 'ar-hand', 'ar.handPoly', { kg: 0.22, ergo: 6, cool: -10 }, 'Light and comfortable. No slots.', { len: 175, hold: [110, -27] }),
  P('buffer', 'ar-bc', 'Carbine buffer', 'ar-buffer', 'ar.buffer', { kg: 0.27 }, '', { slots: [S('stock', 'stock', 'ar-tube', -69, 0, 0)] }),
  P('buffer', 'ar-bh', 'Heavy buffer', 'ar-buffer', 'ar.buffer', { kg: 0.36, up: -8, rate: -5, jam: 12 }, 'Slower and softer, a little less forgiving of dirt.', { slots: [S('stock', 'stock', 'ar-tube', -69, 0, 0)] }),
  P('stock', 'ar-sc', 'Collapsible stock', 'ar-tube', 'ar.stockCarbine', { kg: 0.24, ergo: 6, up: -8, aside: -6 }, '', { butt: [-124, -26] }),
  P('stock', 'ar-sf', 'Fixed rifle stock', 'ar-tube', 'ar.stockFixed', { kg: 0.42, ergo: 1, up: -14, aside: -10, moa: -4 }, 'Long and steady.', { butt: [-212, -34] }),
  P('stock', 'ar-sp', 'Precision stock', 'ar-tube', 'ar.stockPrecision', { kg: 0.72, ergo: -4, up: -20, aside: -16, moa: -9 }, 'Adjustable cheek and length.', { butt: [-215, -34] }),
  P('grip', 'ar-g1', 'Ribbed pistol grip', 'ar-grip', 'ar.gripA2', { kg: 0.07, ergo: 3 }),
  P('grip', 'ar-g2', 'Rubber hand-filling grip', 'ar-grip', 'ar.gripErgo', { kg: 0.1, ergo: 8, aside: -4 }),
  P('mag', 'ar-m20', '20-round magazine', 'ar-mag', 'ar.mag20', { kg: 0.32, ergo: 4, jam: -20, reload: -8 }, '', { holds: 20, moves: 'mag' }),
  P('mag', 'ar-m30', '30-round magazine', 'ar-mag', 'ar.mag30', { kg: 0.48 }, '', { holds: 30, moves: 'mag' }),
  P('mag', 'ar-m30t', '30-round magazine, tan', 'ar-mag', 'ar.mag30Tan', { kg: 0.48 }, '', { holds: 30, moves: 'mag' }),
  P('mag', 'ar-m40', '40-round magazine', 'ar-mag', 'ar.mag40', { kg: 0.66, ergo: -5, jam: 45, reload: 10 }, 'Long spring, more stoppages.', { holds: 40, moves: 'mag' }),
  P('charge', 'ar-c1', 'Charging handle', 'ar-charge', 'ar.charging', { kg: 0.04 }, '', { moves: 'bolt' }),
  P('charge', 'ar-c2', 'Wide charging handle', 'ar-charge', 'ar.chargingWide', { kg: 0.06, ergo: 2, reload: -3 }, 'Easy to catch from either side.', { moves: 'bolt' }),
  P('trigger', 'ar-t1', 'Curved trigger', 'ar-trigger', 'ar.trigger', { kg: 0.05 }),
  P('trigger', 'ar-t2', 'Flat match trigger', 'ar-trigger', 'ar.triggerMatch', { kg: 0.05, ergo: 2, moa: -8 }, 'Short, clean break.'),

  // ---------------------------------------------------------------- AK, 7.62x39
  P('receiver', 'ak', 'AK receiver', '', 'ak.receiver', { kg: 1.3 }, 'Long-stroke gas, 7.62x39. Hits hard and shrugs off dirt.', { eye: [-36, 50.5, 0.8],
    platform: { name: 'AK rifle', key: 'rifle', sidearm: false, auto: true, damage: 30, pellets: 1, speed: 715, interval: 0.1, hip: 0.024, up: 21, aside: 9.6, moa: 4.6, ergo: 45, refKg: 3.7, heat: 0.029, cool: 0.13, jam: 0.0004, clear: 1.1, noise: 165, push: 0.7, reload: 2.15, reloadEmpty: 2.8, shell: 0, plusOne: true,
      climb: [1.2, 1.25, 1.2, 1.1, 1, 0.95, 0.9, 0.85, 0.8, 0.78, 0.76, 0.75, 0.75, 0.75, 0.75, 0.75, 0.75, 0.75], drift: [0.3, 0.6, 0.8, 0.9, 0.7, 0.4, 0, -0.5, -0.9, -1.1, -1, -0.6, 0, 0.6, 1, 0.9, 0.4, -0.2], loop: 6, palm: [-220, -84], eject: [-84, -15, 9], rack: [-62, -30, 9], grab: [-34, -110], throw: 78, sound: 'rifle' },
    slots: [S('barrel', 'barrel', 'ak-barrel', 0, 0, 0, true), S('hand', 'hand', 'ak-hand', 0, 0, 0, true), S('cover', 'cover', 'ak-cover', 0, 0, 0, true), S('buffer', 'buffer', 'ak-spring', -262, 0, 0, true), S('stock', 'stock', 'ak-stock', -260, 0, -8), S('grip', 'grip', 'ak-grip', -200, 0, -38, true), S('mag', 'mag', 'ak-mag', -46, 0, -44, true), S('trigger', 'trigger', 'ak-trigger', -122, 0, -38, true)],
  }),
  P('barrel', 'ak-b16', '16.3 in barrel', 'ak-barrel', 'ak.barrelLong', { kg: 0.98 }, 'Front sight tower built in.', { len: 415, slots: [S('gas', 'gas', 'ak-gas', 222, 0, 0, true), S('muzzle', 'muzzle', 't-762', 415, 0, 0)] }),
  P('barrel', 'ak-b12', '12.4 in barrel', 'ak-barrel', 'ak.barrelShort', { kg: 0.78, ergo: 7, speed: -7, moa: 14, up: 9, aside: 6, heat: 10, noise: 3 }, '', { len: 314, slots: [S('gas', 'gas', 'ak-gas', 222, 0, 0, true), S('muzzle', 'muzzle', 't-762', 314, 0, 0)] }),
  P('gas', 'ak-g', 'Gas block', 'ak-gas', 'ak.gas', { kg: 0.15 }),
  P('hand', 'ak-hw', 'Wood handguard', 'ak-hand', 'ak.guardWood', { kg: 0.3, ergo: 1, cool: -5 }, 'Laminated birch.', { len: 190, hold: [96, -31] }),
  P('hand', 'ak-hp', 'Vented polymer handguard', 'ak-hand', 'ak.guardPoly', { kg: 0.24, ergo: 4, cool: 4 }, '', { len: 190, hold: [96, -31] }),
  P('hand', 'ak-hr', 'Railed handguard', 'ak-hand', 'ak.guardRail', { kg: 0.46, ergo: 2, cool: 10 }, 'Rails above and below, slots beside.', { len: 190, hold: [96, -28], slots: [S('under', 'fore', 'under', 104, 0, -28), S('left', 'side', 'side', 100, 23, 2), S('right', 'side', 'side', 100, -23, 2, false, true)] }),
  P('cover', 'ak-c1', 'Ribbed top cover', 'ak-cover', 'ak.cover', { kg: 0.14 }),
  P('cover', 'ak-c2', 'Railed top cover', 'ak-cover', 'ak.coverRail', { kg: 0.32, ergo: -1 }, 'Takes modern sights.', { slots: [S('optic', 'optic', 'rail', -120, 0, 34)] }),
  P('buffer', 'ak-s', 'Recoil spring', 'ak-spring', 'ak.spring', { kg: 0.1 }),
  P('stock', 'ak-sw', 'Wood stock', 'ak-stock', 'ak.stockWood', { kg: 0.42, ergo: 2, up: -12, aside: -8 }, '', { butt: [-248, -56] }),
  P('stock', 'ak-sf', 'Side-folding stock', 'ak-stock', 'ak.stockFold', { kg: 0.36, ergo: 5, up: -4, aside: -3 }, '', { butt: [-234, -48] }),
  P('stock', 'ak-sp', 'Polymer stock', 'ak-stock', 'ak.stockPoly', { kg: 0.38, ergo: 4, up: -10, aside: -9 }, '', { butt: [-248, -48] }),
  P('grip', 'ak-g1', 'Wood grip', 'ak-grip', 'ak.gripWood', { kg: 0.08, ergo: 1 }),
  P('grip', 'ak-g2', 'Ribbed polymer grip', 'ak-grip', 'ak.gripPoly', { kg: 0.09, ergo: 5 }),
  P('mag', 'ak-m30', '30-round steel magazine', 'ak-mag', 'ak.mag30', { kg: 0.82 }, '', { holds: 30, moves: 'mag' }),
  P('mag', 'ak-m30p', '30-round polymer magazine', 'ak-mag', 'ak.mag30Poly', { kg: 0.7, ergo: 1, jam: 10 }, '', { holds: 30, moves: 'mag' }),
  P('mag', 'ak-m40', '40-round magazine', 'ak-mag', 'ak.mag40', { kg: 1.05, ergo: -5, jam: 25, reload: 8 }, '', { holds: 40, moves: 'mag' }),
  P('trigger', 'ak-t', 'Curved trigger', 'ak-trigger', 'ar.trigger', { kg: 0.06 }),

  // ---------------------------------------------------------------- pistol, 9 mm
  P('receiver', 'pi', 'Service pistol frame', '', 'pi.receiver', { kg: 0.2 }, 'Striker fired, 9x19.', {
    platform: { name: 'Pistol', key: 'pistol', sidearm: true, auto: false, damage: 27, pellets: 1, speed: 370, interval: 0.13, hip: 0.014, up: 21, aside: 8, moa: 6, ergo: 80, refKg: 0.95, heat: 0.03, cool: 0.17, jam: 0.0014, clear: 0.85, noise: 159, push: 0.5, reload: 1.35, reloadEmpty: 1.75, shell: 0, plusOne: true, climb: [1, 1.05, 1.1, 1.05, 1, 0.95], drift: [0.3, 0.5, -0.2, -0.6, -0.3, 0.4], loop: 2, palm: [-166, -62], eject: [-82, -10, 8], rack: [-150, 0, 6], grab: [-168, -122], throw: 40, sound: 'pistol' },
    slots: [S('slide', 'slide', 'p-slide', 0, 0, 0, true), S('barrel', 'barrel', 'p-barrel', 0, 0, 0, true), S('mag', 'mag', 'p-mag', -145, 0, -122, true), S('trigger', 'trigger', 'p-trigger', -92, 0, -31, true), S('back', 'back', 'p-back', 0, 0, 0), S('under', 'side', 'p-rail', -34, 0, -31)],
  }),
  P('slide', 'pi-s1', 'Steel slide', 'p-slide', 'pi.slide', { kg: 0.36 }, '', { moves: 'bolt', slots: [S('sights', 'optic', 'p-sight', 0, 0, 12.5)] }),
  P('slide', 'pi-s2', 'Optic-cut slide', 'p-slide', 'pi.slideCut', { kg: 0.34, up: 3 }, 'Milled flat for a small red dot.', { moves: 'bolt', slots: [S('dot', 'optic', 'p-cut', -146, 0, 9.4), S('sights', 'rear', 'p-sight', 0, 0, 12.5)] }),
  P('barrel', 'pi-b1', '4 in barrel', 'p-barrel', 'pi.barrel', { kg: 0.1 }, '', { len: 1.5 }),
  P('barrel', 'pi-b2', 'Threaded barrel', 'p-barrel', 'pi.barrelThread', { kg: 0.12, speed: 2 }, '', { len: 17, slots: [S('muzzle', 'muzzle', 't-9', 17, 0, 0)] }),
  P('barrel', 'pi-b3', 'Ported long barrel', 'p-barrel', 'pi.barrelLong', { kg: 0.14, speed: 3, up: -14, moa: -10, noise: 3 }, 'Vents gas upwards.', { len: 24 }),
  P('mag', 'pi-m15', '15-round magazine', 'p-mag', 'pi.mag15', { kg: 0.27 }, '', { holds: 15, moves: 'mag' }),
  P('mag', 'pi-m21', '21-round magazine', 'p-mag', 'pi.mag21', { kg: 0.36, ergo: -4, jam: 25 }, '', { holds: 21, moves: 'mag' }),
  P('optic', 'pi-i1', 'Pistol sights', 'p-sight', 'pi.sights', { kg: 0.02 }, '', { moves: 'bolt', eye: [-170, 5, 0.84] }),
  P('rear', 'pi-i2', 'Tall pistol sights', 'p-sight', 'pi.sightsTall', { kg: 0.03, ergo: 1 }, 'High enough to see through a dot or over a suppressor.', { moves: 'bolt', eye: [-170, 9.4, 0.84] }),
  P('optic', 'pi-d', 'Small open red dot', 'p-cut', 'sh.dotMini', { kg: 0.04, ergo: -1, moa: -10, hip: -6 }, 'Also sits on a riser.', { moves: 'bolt', eye: [-12, 17, 0.8] }),
  P('trigger', 'pi-t1', 'Safety-blade trigger', 'p-trigger', 'pi.trigger', { kg: 0.02 }),
  P('trigger', 'pi-t2', 'Flat trigger', 'p-trigger', 'pi.triggerFlat', { kg: 0.02, ergo: 2, moa: -8 }),
  P('back', 'pi-k1', 'Slim backstrap', 'p-back', 'pi.backS', { kg: 0.01, ergo: 2 }),
  P('back', 'pi-k2', 'Rubber backstrap', 'p-back', 'pi.backL', { kg: 0.02, ergo: 1, up: -6 }),

  // ---------------------------------------------------------------- submachine gun, 9 mm
  P('receiver', 'sm', 'Submachine gun receiver', '', 'ot.smgReceiver', { kg: 1.25 }, 'Roller-delayed, 9x19. Barely moves.', {
    platform: { name: 'Submachine gun', key: 'rifle', sidearm: false, auto: true, damage: 21, pellets: 1, speed: 400, interval: 0.072, hip: 0.018, up: 9.6, aside: 5.4, moa: 5, ergo: 64, refKg: 2.7, heat: 0.021, cool: 0.15, jam: 0.0009, clear: 0.95, noise: 158, push: 0.4, reload: 1.75, reloadEmpty: 2.3, shell: 0, plusOne: true,
      climb: [1, 1.1, 1.1, 1, 0.95, 0.9, 0.85, 0.85, 0.85, 0.85, 0.85, 0.85], drift: [-0.2, -0.4, -0.3, 0.2, 0.6, 0.8, 0.6, 0.1, -0.5, -0.8, -0.6, -0.1], loop: 4, palm: [-182, -70], eject: [-66, -16, 3], rack: [12, 24, 22], grab: [-61, -120], throw: 48, sound: 'pistol' },
    slots: [S('barrel', 'barrel', 's-barrel', 0, 0, 0, true), S('hand', 'hand', 's-hand', 0, 0, 0, true), S('stock', 'stock', 's-stock', -208, 0, 0), S('grip', 'grip', 'ar-grip', -164, 0, -37, true), S('mag', 'mag', 's-mag', -63, 0, -60, true), S('charge', 'charge', 's-charge', 0, 0, 23, true), S('trigger', 'trigger', 'ar-trigger', -118, 0, -36, true), S('optic', 'optic', 'rail', -98, 0, 28), S('rear', 'rear', 'rail', -178, 0, 28)],
  }),
  P('barrel', 'sm-b9', '8.7 in barrel', 's-barrel', 'ot.smgBarrel', { kg: 0.42 }, '', { len: 220, slots: [S('muzzle', 'muzzle', 't-9', 220, 0, 0)] }),
  P('barrel', 'sm-b5', '4.9 in barrel', 's-barrel', 'ot.smgBarrelShort', { kg: 0.28, ergo: 9, speed: -8, moa: 20, up: 10, noise: 2 }, '', { len: 126, slots: [S('muzzle', 'muzzle', 't-9', 126, 0, 0)] }),
  P('hand', 'sm-h1', 'Railed handguard', 's-hand', 'ot.smgHand', { kg: 0.26, ergo: 2, cool: 6 }, '', { len: 168, hold: [100, -24], slots: guardSlots(168, 24, 28).map((s) => (s.id === 'left' || s.id === 'right' ? { ...s, at: [s.at[0], Math.sign(s.at[1]) * 20, 0] as const } : s)) }),
  P('hand', 'sm-h2', 'Short handguard', 's-hand', 'ot.smgHandShort', { kg: 0.17, ergo: 4 }, 'For the short barrel.', { len: 94, hold: [56, -24], slots: [S('front', 'front', 'rail', 76, 0, 28), S('under', 'fore', 'under', 58, 0, -24)] }),
  P('stock', 'sm-s1', 'Sliding stock', 's-stock', 'ot.smgStock', { kg: 0.34, ergo: 3, up: -14, aside: -12 }, '', { butt: [-206, -28] }),
  P('mag', 'sm-m30', '30-round magazine', 's-mag', 'ot.smgMag30', { kg: 0.5 }, '', { holds: 30, moves: 'mag' }),
  P('mag', 'sm-m20', '20-round magazine', 's-mag', 'ot.smgMag20', { kg: 0.35, ergo: 4, jam: -15, reload: -6 }, '', { holds: 20, moves: 'mag' }),
  P('charge', 'sm-c', 'Cocking handle', 's-charge', 'ot.smgCharge', { kg: 0.07 }),

  // ---------------------------------------------------------------- shotgun, 12 gauge
  P('receiver', 'sg', 'Pump shotgun receiver', '', 'ot.shotReceiver', { kg: 0.95 }, 'Twin action bars, 12 gauge.', {
    platform: { name: 'Shotgun', key: 'pump', sidearm: false, auto: false, damage: 13, pellets: 8, speed: 400, interval: 0.8, hip: 0.05, up: 60, aside: 12, moa: 210, ergo: 48, refKg: 3.4, heat: 0.075, cool: 0.14, jam: 0.003, clear: 0.9, noise: 162, push: 0.9, reload: 0.55, reloadEmpty: 1.05, shell: 0.42, plusOne: false, climb: [1, 1.05, 1.1], drift: [0.6, -0.5, 0.4], loop: 0, palm: [-214, -58], eject: [-62, -15, 4], rack: [240, 0, -48], grab: [240, -48], throw: 85, sound: 'shotgun' },
    slots: [S('barrel', 'barrel', 'g-barrel', 0, 0, 0, true), S('tube', 'tube', 'g-tube', 0, 0, -26, true), S('hand', 'hand', 'g-pump', 0, 0, -26, true), S('stock', 'stock', 'g-stock', -200, 0, -12, true), S('trigger', 'trigger', 'ar-trigger', -146, 0, -37, true), S('mount', 'mount', 'g-rail', 0, 0, 20)],
  }),
  P('barrel', 'sg-b18', '18.5 in barrel', 'g-barrel', 'ot.shotBarrel18', { kg: 0.98 }, 'Brass bead.', { len: 470, eye: [-60, 27, 0.86], slots: [S('muzzle', 'muzzle', 'g-choke', 470, 0, 0)] }),
  P('barrel', 'sg-b22', '22 in barrel', 'g-barrel', 'ot.shotBarrel22', { kg: 1.15, ergo: -5, speed: 4, moa: -14, up: -5 }, '', { len: 560, eye: [-60, 27, 0.86], slots: [S('muzzle', 'muzzle', 'g-choke', 560, 0, 0)] }),
  P('tube', 'sg-t6', '6-shell tube', 'g-tube', 'ot.shotTube6', { kg: 0.28 }, '', { holds: 6, len: 414 }),
  P('tube', 'sg-t8', '8-shell tube', 'g-tube', 'ot.shotTube8', { kg: 0.4, ergo: -4, up: -4 }, '', { holds: 8, len: 522 }),
  P('hand', 'sg-p1', 'Ribbed polymer fore-end', 'g-pump', 'ot.shotPump', { kg: 0.22, ergo: 2 }, '', { hold: [240, -22], moves: 'mag' }),
  P('hand', 'sg-p2', 'Walnut fore-end', 'g-pump', 'ot.shotPumpWood', { kg: 0.26, up: -2 }, '', { hold: [240, -22], moves: 'mag' }),
  P('stock', 'sg-s1', 'Polymer stock', 'g-stock', 'ot.shotStock', { kg: 0.56, ergo: 2, up: -6 }, '', { butt: [-352, -78] }),
  P('stock', 'sg-s2', 'Walnut stock', 'g-stock', 'ot.shotStockWood', { kg: 0.72, up: -10 }, '', { butt: [-352, -78] }),
  P('stock', 'sg-s3', 'Pistol-grip stock', 'g-stock', 'ot.shotStockGrip', { kg: 0.62, ergo: 6, up: -9, aside: -8 }, '', { butt: [-236, -40] }),
  P('mount', 'sg-r', 'Receiver rail', 'g-rail', 'ot.shotRail', { kg: 0.08 }, 'Bolts to the drilled top.', { slots: [S('optic', 'optic', 'rail', -76, 0, 9)] }),

  // ---------------------------------------------------------------- marksman rifle, 7.62x51
  P('receiver', 'dm', 'Marksman receiver set', '', 'ot.dmrReceiver', { kg: 1.55 }, 'The carbine layout a size up, 7.62x51. One shot at a time.', {
    platform: { name: 'Marksman rifle', key: 'rifle', sidearm: false, auto: false, damage: 52, pellets: 1, speed: 800, interval: 0.16, hip: 0.032, up: 48, aside: 13, moa: 1.6, ergo: 40, refKg: 5, heat: 0.045, cool: 0.13, jam: 0.0012, clear: 1.15, noise: 168, push: 1.1, reload: 2.2, reloadEmpty: 2.9, shell: 0, plusOne: true, climb: [1, 1, 1.05, 1.05], drift: [0.4, -0.3, 0.5, -0.5], loop: 0, palm: [-190, -92], eject: [-69, -15, 2], rack: [-204, 0, 18], grab: [-48, -110], throw: 72, sound: 'rifle' },
    slots: [S('barrel', 'barrel', 'd-barrel', 0, 0, 0, true), S('hand', 'hand', 'ar-hand', 0, 0, 0), S('buffer', 'buffer', 'ar-buffer', -216, 0, 0, true), S('grip', 'grip', 'ar-grip', -170, 0, -50, true), S('mag', 'mag', 'd-mag', -48, 0, -67, true), S('charge', 'charge', 'ar-charge', -134, 0, 15.6, true), S('trigger', 'trigger', 'ar-trigger', -132, 0, -50, true), S('optic', 'optic', 'rail', -104, 0, 32.9), S('rear', 'rear', 'rail', -186, 0, 32.9)],
  }),
  P('barrel', 'dm-b18', '18 in barrel', 'd-barrel', 'ot.dmrBarrel', { kg: 1.2, ergo: 4, speed: -3, up: 5 }, '', { len: 457, slots: [S('gas', 'gas', 'ar-gas', 312, 0, 0, true), S('muzzle', 'muzzle', 't-762', 457, 0, 0)] }),
  P('barrel', 'dm-b20', '20 in fluted barrel', 'd-barrel', 'ot.dmrBarrelLong', { kg: 1.45, moa: -25, cool: 10 }, 'Heavy, fluted, exact.', { len: 508, slots: [S('gas', 'gas', 'ar-gas', 312, 0, 0, true), S('muzzle', 'muzzle', 't-762', 508, 0, 0)] }),
  P('mag', 'dm-m20', '20-round magazine', 'd-mag', 'ot.dmrMag20', { kg: 0.75 }, '', { holds: 20, moves: 'mag' }),
  P('mag', 'dm-m10', '10-round magazine', 'd-mag', 'ot.dmrMag10', { kg: 0.42, ergo: 5, reload: -8, jam: -15 }, '', { holds: 10, moves: 'mag' }),

  // ---------------------------------------------------------------- light machine gun, 5.56 belt
  P('receiver', 'lm', 'Machine gun receiver', '', 'ot.lmgReceiver', { kg: 3.1 }, 'Open bolt, belt fed, 5.56x45.', {
    platform: { name: 'Machine gun', key: 'rifle', sidearm: false, auto: true, damage: 24, pellets: 1, speed: 900, interval: 0.078, hip: 0.034, up: 17, aside: 11, moa: 5.5, ergo: 26, refKg: 7.6, heat: 0.0135, cool: 0.12, jam: 0.0008, clear: 1.6, noise: 165, push: 0.5, reload: 4.4, reloadEmpty: 5.2, shell: 0, plusOne: false,
      climb: [1.2, 1.15, 1.05, 0.95, 0.85, 0.8, 0.75, 0.75, 0.75, 0.75, 0.75, 0.75, 0.75, 0.75], drift: [0.4, 0.6, 0.2, -0.5, -0.9, -0.7, 0, 0.7, 1, 0.8, 0.1, -0.7, -1, -0.6], loop: 6, palm: [-232, -82], eject: [-92, -22, -14], rack: [-120, -40, 3], grab: [-74, -120], throw: 80, sound: 'rifle' },
    slots: [S('barrel', 'barrel', 'l-barrel', 0, 0, 0, true), S('hand', 'hand', 'l-hand', 0, 0, 0, true), S('stock', 'stock', 'l-stock', -266, 0, -4), S('grip', 'grip', 'ar-grip', -214, 0, -40, true), S('mag', 'mag', 'l-mag', -72, 0, -41, true), S('trigger', 'trigger', 'ar-trigger', -186, 0, -38, true), S('optic', 'optic', 'rail', -130, 0, 44), S('rear', 'rear', 'rail', -204, 0, 44)],
  }),
  P('barrel', 'lm-b16', '16 in heavy barrel', 'l-barrel', 'ot.lmgBarrel16', { kg: 1.7 }, 'Carry handle for quick changes.', { len: 410, slots: [S('muzzle', 'muzzle', 't-556', 410, 0, 0)] }),
  P('barrel', 'lm-b18', '18.7 in heavy barrel', 'l-barrel', 'ot.lmgBarrel18', { kg: 1.95, ergo: -4, speed: 3, moa: -14, heat: -8 }, '', { len: 475, slots: [S('muzzle', 'muzzle', 't-556', 475, 0, 0)] }),
  P('hand', 'lm-h', 'Machine gun forend', 'l-hand', 'ot.lmgHand', { kg: 0.5, cool: 6 }, '', { len: 228, hold: [120, -44], slots: [S('under', 'fore', 'under', 196, 0, -44), S('left', 'side', 'side', 150, 27.5, -14)] }),
  P('mag', 'lm-m100', '100-round box', 'l-mag', 'ot.lmgBox100', { kg: 1.6 }, '', { holds: 100, moves: 'mag' }),
  P('mag', 'lm-m200', '200-round soft bag', 'l-mag', 'ot.lmgBag200', { kg: 2.9, ergo: -8, reload: 12, jam: 15 }, '', { holds: 200, moves: 'mag' }),
  P('stock', 'lm-s', 'Skeleton stock', 'l-stock', 'ot.lmgStock', { kg: 0.6, up: -12, aside: -10 }, '', { butt: [-242, -46] }),

  // ---------------------------------------------------------------- fits many guns
  P('muzzle', 'mz-cage', 'Birdcage flash hider', 't-556', 'sh.muzzleCage', { kg: 0.06, up: -3 }, '', { len: 43 }),
  P('muzzle', 'mz-comp', 'Compensator', 't-556', 'sh.muzzleComp', { kg: 0.09, up: -17, aside: -4, noise: 3 }, 'Pushes the muzzle down. Rude to neighbours.', { len: 52 }),
  P('muzzle', 'mz-can', 'Rifle suppressor', 't-556', 'sh.canRifle', { kg: 0.46, ergo: -9, up: -11, aside: -6, speed: 1, heat: 22, noise: -30, jam: 15 }, '', { len: 168 }),
  P('muzzle', 'mz-cans', 'Short suppressor', 't-556', 'sh.canShort', { kg: 0.32, ergo: -5, up: -8, aside: -4, heat: 15, noise: -23, jam: 10 }, '', { len: 112 }),
  P('muzzle', 'mz7-brake', 'Three-port brake', 't-762', 'sh.muzzleBrake', { kg: 0.14, up: -12, aside: -14, noise: 5 }, '', { len: 61 }),
  P('muzzle', 'mz7-cage', 'Birdcage flash hider', 't-762', 'sh.muzzleCage', { kg: 0.07, up: -3 }, '', { len: 43 }),
  P('muzzle', 'mz7-can', '7.62 suppressor', 't-762', 'sh.canRifle', { kg: 0.52, ergo: -10, up: -12, aside: -6, heat: 24, noise: -29, jam: 15 }, '', { len: 168 }),
  P('muzzle', 'mz9-can', '9 mm suppressor', 't-9', 'sh.canPistol', { kg: 0.24, ergo: -7, up: -10, aside: -4, heat: 14, noise: -32, jam: 12 }, '', { len: 138 }),
  P('muzzle', 'mz9-comp', 'Compact compensator', 't-9', 'sh.muzzleComp', { kg: 0.08, up: -18, noise: 3 }, '', { len: 52 }),
  P('muzzle', 'mzg-b', 'Breaching choke', 'g-choke', 'ot.choke', { kg: 0.1, moa: 14, up: -5 }, 'Wide and toothy.', { len: 36 }),
  P('muzzle', 'mzg-f', 'Full choke', 'g-choke', 'ot.chokeFull', { kg: 0.08, moa: -28 }, 'Tightens the pattern.', { len: 24 }),
  P('optic', 'o-dot', 'Tube red dot', 'rail', 'sh.dotTube', { kg: 0.2, ergo: -1, moa: -5, hip: -4 }, '', { eye: [-31, 39, 0.74] }),
  P('optic', 'o-holo', 'Holographic sight', 'rail', 'sh.dotHolo', { kg: 0.32, ergo: -2, moa: -6, hip: -6 }, 'Wide window, fast to find.', { eye: [-46, 38, 0.74] }),
  P('optic', 'o-lo', '1-6x scope', 'rail', 'sh.scopeLow', { kg: 0.62, ergo: -6, moa: -16 }, '', { eye: [-129, 40, 0.42] }),
  P('optic', 'o-hi', '3-12x scope', 'rail', 'sh.scopeHigh', { kg: 0.86, ergo: -11, moa: -24 }, 'For long, slow shots.', { eye: [-165, 46, 0.26] }),
  P('optic', 'o-riser', 'Riser block', 'rail', 'sh.riser', { kg: 0.09 }, 'Lifts a small dot to eye height.', { slots: [S('dot', 'optic', 'p-cut', 0, 0, 20)] }),
  P('rear', 'i-rear', 'Folding rear sight', 'rail', 'sh.sightRear', { kg: 0.06 }, '', { eye: [0, 39, 0.76] }),
  P('front', 'i-front', 'Folding front sight', 'rail', 'sh.sightFront', { kg: 0.06 }),
  P('fore', 'f-vert', 'Vertical grip', 'under', 'sh.gripVertical', { kg: 0.1, ergo: 4, up: -9, aside: -3 }, '', { hold: [0, -50] }),
  P('fore', 'f-ang', 'Angled grip', 'under', 'sh.gripAngled', { kg: 0.08, ergo: 6, up: -4, aside: -9 }, '', { hold: [0, -20] }),
  P('fore', 'f-bi', 'Bipod', 'under', 'sh.bipod', { kg: 0.42, ergo: -8, up: -13, aside: -13, moa: -6 }, '', { hold: [-60, 0] }),
  P('side', 'x-laser', 'Laser module', 'side', 'sh.laser', { kg: 0.19, ergo: -1, hip: -24 }, 'Tightens shots from the hip.'),
  P('side', 'x-light', 'Weapon light', 'side', 'sh.light', { kg: 0.15, ergo: -1, hip: -8 }),
  P('side', 'x-plight', 'Pistol light', 'p-rail', 'sh.lightSmall', { kg: 0.12, ergo: -3, up: -5, hip: -8 }),
];
export const PART = new Map(PARTS.map((p) => [p.id, p]));
/** Where a part sits in the table: its number on the wire. Append only. */
export const PART_INDEX = new Map(PARTS.map((p, i) => [p.id, i]));
/** Parts that move with the bolt but belong to the receiver. */
export const BOLTS: Record<string, string> = { ar: 'ar.bolt', ak: 'ak.bolt', sm: 'ot.smgBolt', dm: 'ot.dmrBolt', lm: 'ot.lmgBolt' };
/** Flip-up sights lie flat when something else is aimed through. */
export const FLAT: Record<string, string> = { 'sh.sightRear': 'sh.sightRearFlat', 'sh.sightFront': 'sh.sightFrontFlat' };
