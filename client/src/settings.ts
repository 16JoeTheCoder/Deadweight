// Player preferences, kept in this browser only.
import { STOCK_LOADOUT } from '@shared/gunsmith';
import { mergeBinds } from '@shared/binds';
import { GRAPPLE } from '@shared/tuning';

export const ACTIONS = {
  forward: ['Forward', 'KeyW'], back: ['Back', 'KeyS'], left: ['Left', 'KeyA'], right: ['Right', 'KeyD'],
  jump: ['Jump, jump off rope, boost', 'Space'], sprint: ['Sprint', 'ShiftLeft'], slide: ['Slide, crouch', 'KeyC'],
  fire: ['Fire', 'Mouse0'], aim: ['Aim', 'Mouse2'], reload: ['Reload', 'KeyR'],
  weapon1: ['First gun', 'Digit1'], weapon2: ['Second gun', 'Digit2'], weapon3: ['Sidearm', 'Digit3'],
  grapple: ['Grapple: hold to fly, tap an enemy to spear', 'KeyE'], kick: ['Kick (harder at speed)', 'KeyV'], magnet: ['Limbs: tap to throw, hold to recall', 'KeyF'],
  interact: ['Interact: pick up, lend, carry, plug in', 'KeyX'], sentry: ['Plant your gun arm, take it back', 'KeyN'], head: ['Throw your head to scout', 'KeyJ'],
  map: ['Map', 'KeyM'], ping: ['Ping', 'KeyQ'], emote: ['Gesture: high five, salute, wave, shrug', 'KeyZ'], command: ['Orders: hold to choose, tap to send them', 'Tab'], light: ['Laser and light', 'KeyL'],
  camera: ['Switch camera', 'KeyT'], reset: ['Back to start', 'KeyG'], spawn: ['Sandbox: add a dummy', 'KeyB'], help: ['Show controls', 'KeyH'],
} as const;
export type Action = keyof typeof ACTIONS;
export const ACTION_LIST = Object.keys(ACTIONS) as Action[];

const defaults = () => ({
  /** What friends see over your head. */
  name: '',
  binds: Object.fromEntries(ACTION_LIST.map((a) => [a, ACTIONS[a][1]])) as Record<Action, string>,
  /** Vertical field of view in degrees; the menu shows the horizontal angle. */
  fov: 63,
  sensitivity: 1,
  gore: true,
  hurt: true,
  jams: true,
  heat: true,
  graphics: 'high' as 'high' | 'low',
  grapple: {} as Record<string, number>,
  /** What is carried, and builds saved at the bench: part numbers, see shared/gunsmith.ts. */
  loadout: STOCK_LOADOUT.codes.map((c) => [...c]),
  builds: [] as { name: string; code: number[] }[],
});
export type Settings = ReturnType<typeof defaults>;

/** The longest name. */
export const NAME = 14;
const KEY = 'deadweight.settings';
/** The shipped grapple numbers, for the reset button. */
export const GRAPPLE_STOCK: Record<string, number> = { ...GRAPPLE };

function load(): Settings {
  const d = defaults();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    for (const k of Object.keys(d) as (keyof Settings)[]) {
      if (typeof saved[k] !== typeof d[k] || saved[k] === null) continue;
      if (k === 'binds') d.binds = mergeBinds(d.binds, saved.binds); else (d as Record<string, unknown>)[k] = saved[k];
    }
  } catch { /* private window or damaged data: use the defaults */ }
  d.name = d.name.slice(0, NAME);
  if (d.graphics !== 'low') d.graphics = 'high';
  for (const [k, v] of Object.entries(d.grapple)) if (k in GRAPPLE && Number.isFinite(v)) (GRAPPLE as Record<string, number>)[k] = v;
  return d;
}
export const settings = load();
export function save(): void { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* nothing to do */ } }
export function resetBinds(): void { settings.binds = defaults().binds; save(); }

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
const NAMES: Record<string, string> = { Mouse0: 'Left mouse', Mouse1: 'Middle mouse', Mouse2: 'Right mouse', ShiftLeft: 'Shift', ShiftRight: 'Right Shift', AltLeft: 'Alt', Space: 'Space' };
export const keyName = (code: string): string => NAMES[code] ?? (code || 'No key').replace(/^(Key|Digit)/, '').replace(/^Arrow/, 'Arrow ').replace(/^Mouse/, 'Mouse ');
