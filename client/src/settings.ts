// Player preferences, kept in this browser only.
import { STOCK_LOADOUT } from '@shared/gunsmith';
import { BINDS, mergeBinds, upgradeBinds } from '@shared/binds';
import { DRIVE_KEYS, DRIVE_LIST, type DriveKey } from '@shared/driving';
import { GRAPPLE, type Difficulty } from '@shared/tuning';

export const ACTIONS = {
  forward: ['Forward', 'KeyW'], back: ['Back', 'KeyS'], left: ['Left', 'KeyA'], right: ['Right', 'KeyD'],
  jump: ['Jump, jump off rope, boost', 'Space'], sprint: ['Sprint', 'ShiftLeft'], slide: ['Slide, crouch', 'KeyC'],
  fire: ['Fire', 'Mouse0'], aim: ['Aim', 'Mouse2'], reload: ['Reload', 'KeyR'],
  weapon1: ['First gun', 'Digit1'], weapon2: ['Second gun', 'Digit2'], weapon3: ['Sidearm', 'Digit3'], power: ['Ultimate power', 'Digit4'],
  grapple: ['Grapple: hold to fly, tap an enemy to spear', 'KeyE'], kick: ['Kick (harder at speed)', 'KeyV'], magnet: ['Limbs: tap to throw, hold to recall', 'KeyF'],
  cover: ['Cover: in and out, run to what you point at', 'KeyT'], interact: ['Interact: pick up, lend, carry, plug in', 'KeyX'],
  map: ['Map', 'KeyM'], ping: ['Ping; hold for turret, head, light, gestures', 'KeyQ'], command: ['Orders: hold to choose, tap to send them', 'Tab'],
  camera: ['Switch camera', 'Mouse1'], help: ['Show controls', 'KeyH'],
} as const;
export type Action = keyof typeof ACTIONS;
export const ACTION_LIST = Object.keys(ACTIONS) as Action[];

const defaults = () => ({
  /** What friends see over your head. */
  name: '',
  binds: Object.fromEntries(ACTION_LIST.map((a) => [a, ACTIONS[a][1]])) as Record<Action, string>,
  /** Which set of default keys the binds were made for. */
  bindsV: BINDS,
  /** The driver's own keys: they hold only behind the wheel, so they may be the same as those on foot. */
  drive: Object.fromEntries(DRIVE_LIST.map((k) => [k, DRIVE_KEYS[k][1]])) as Record<DriveKey, string>,
  /** The gears change by themselves. */
  autoGears: false,
  /** The tips of the first road have been had, or skipped (first-drive.ts). */
  firstDrive: false,
  /** Slice 9 accessibility: show driver fatigue heat on HUD only (no view ghosting). */
  hudOnlyHeat: false,
  /** Slice 10 accessibility: dim bright ultimate impact flashes. */
  reduceFlashes: false,
  /** Vertical field of view in degrees; the menu shows the horizontal angle. */
  fov: 63,
  sensitivity: 1,
  /** Robots speak; typed messages in a room, on Enter. */
  voices: true, chat: false,
  gore: true,
  hurt: true,
  jams: true,
  heat: true,
  graphics: 'high' as 'high' | 'low',
  /** Tactical IFF enemy Fresnel rim + occluded-cover silhouette HUD. */
  enemyOutlines: true,
  /** Combat difficulty: 'easy' | 'medium' | 'hard'. */
  difficulty: 'medium' as Difficulty,
  grapple: {} as Record<string, number>,
  /** The physics those numbers were made for. */
  grappleV: ROPE,
  /** What is carried, and builds saved at the bench: part numbers, see shared/gunsmith.ts. */
  loadout: STOCK_LOADOUT.codes.map((c) => [...c]),
  builds: [] as { name: string; code: number[] }[],
});
export type Settings = ReturnType<typeof defaults>;

/** The longest name. */
export const NAME = 14;
/** 2: smoother upward liftoff & reel while preserving pendulum swing. Numbers saved for an older rope are dropped. */
const ROPE = 2;
const KEY = 'deadweight.settings';
/** The shipped grapple numbers, for the reset button. */
export const GRAPPLE_STOCK: Record<string, number> = { ...GRAPPLE };

/** The keys changed since this player was last here: say so once. */
export let newKeys = false;
export const toldKeys = (): void => { newKeys = false; save(); };

function load(): Settings {
  const d = defaults();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    newKeys = !!saved.binds && saved.bindsV !== BINDS;
    for (const k of Object.keys(d) as (keyof Settings)[]) {
      if (typeof saved[k] !== typeof d[k] || saved[k] === null) continue;
      if (k === 'binds') d.binds = mergeBinds(d.binds, upgradeBinds(saved.binds, Number(saved.bindsV) || 0, d.binds)); else if (k === 'drive') d.drive = mergeBinds(d.drive, saved.drive); else (d as Record<string, unknown>)[k] = saved[k];
    }
  } catch { /* private window or damaged data: use the defaults */ }
  d.bindsV = BINDS;
  try { if (JSON.parse(localStorage.getItem(KEY) ?? '{}').grappleV !== ROPE) d.grapple = {}; } catch { /* as above */ }
  d.grappleV = ROPE;
  d.name = d.name.slice(0, NAME);
  if (d.graphics !== 'low') d.graphics = 'high';
  if (d.difficulty !== 'easy' && d.difficulty !== 'hard') d.difficulty = 'medium';
  return d;
}
export const settings = load();
/** `?sling=1`: the man-sling, a trial part, can turn up in what this page starts. */
export const SLING = typeof location !== 'undefined' && new URLSearchParams(location.search).get('sling') === '1';
/** The player's own rope, in the yard and alone; the shipped one everywhere else, since a server knows no other. */
export function ropeFor(own: boolean): void {
  Object.assign(GRAPPLE, GRAPPLE_STOCK);
  if (own) for (const [k, v] of Object.entries(settings.grapple)) if (k in GRAPPLE && Number.isFinite(v)) (GRAPPLE as Record<string, number>)[k] = v;
}
export function save(): void { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* nothing to do */ } }
export function resetBinds(): void { settings.binds = defaults().binds; settings.drive = defaults().drive; save(); }

/** Ctrl closes tabs together with W, Esc is the menu: neither can be bound. */
export const canBind = (code: string): boolean => !/^(Control|Meta|Escape|F\d|Backquote|ContextMenu)/.test(code) && code !== '';
/** Give `action` a key; whoever had it takes the old one, so nothing is ever unbound. */
export function bind(action: Action, code: string): boolean {
  if (!canBind(code)) return false;
  const old = settings.binds[action], other = ACTION_LIST.find((a) => settings.binds[a] === code);
  if (other) settings.binds[other] = old;
  settings.binds[action] = code;
  save();
  return true;
}
/** The same for the driver's table, which has conflicts only with itself. */
export function bindDrive(key: DriveKey, code: string): boolean {
  if (!canBind(code) || code.startsWith('Mouse')) return false;
  const other = DRIVE_LIST.find((k) => settings.drive[k] === code);
  if (other) settings.drive[other] = settings.drive[key];
  settings.drive[key] = code;
  save();
  return true;
}
const NAMES: Record<string, string> = { Mouse0: 'Left mouse', Mouse1: 'Middle mouse', Mouse2: 'Right mouse', ShiftLeft: 'Shift', ShiftRight: 'Right Shift', AltLeft: 'Alt', Space: 'Space' };
export const keyName = (code: string): string => NAMES[code] ?? (code || 'No key').replace(/^(Key|Digit)/, '').replace(/^Arrow/, 'Arrow ').replace(/^Mouse/, 'Mouse ');
