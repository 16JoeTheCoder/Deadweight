// Lightweight crisp SVG icon generator for all upgrades, 12 mounts, and 6 Look categories.
// Used in HUD crate prompts and the 3D garage view.
import { Look, MOUNTS, Mount, UP, UPS, Up, type Group } from '@shared/upgrades';
import { GROUP_COLORS } from './rig-parts';

export const MOUNT_NAMES: readonly string[] = [
  'Bumper', 'Front Roof', 'Rear Roof', 'Cab',
  'Bed FL', 'Bed FR', 'Bed RL', 'Bed RR',
  'Left Side', 'Right Side', 'Tailgate', 'Underbody',
];

export const LOOK_NAMES: readonly string[] = [
  'Paint', 'Decal', 'Body Kit', 'Horn', 'Bobblehead', 'Trophy',
];

const hex2 = (v: number): string => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0');
export const groupHex = (group: Group): string => {
  const c = GROUP_COLORS[group];
  return `#${hex2(c[0])}${hex2(c[1])}${hex2(c[2])}`;
};

/** Wrap inner SVG paths in a crisp 24x24 viewBox badge. */
const wrap = (body: string, size: number, stroke: string, badge = ''): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}${badge}</svg>`;

/** Encode an SVG string as a safe data URL for `<img>` or CSS `background-image`. */
export const svgDataUrl = (svg: string): string => `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;

/** Distinct 24x24 vector glyph for each upgrade `Up` (1..31). */
const UP_PATHS: readonly string[] = [
  '', // 0: NONE
  // 1: PLOUGH
  '<path d="M4 17l8-9 8 9z" fill="currentColor" fill-opacity="0.22"/><path d="M3 17h18M7 13l5 4 5-4"/>',
  // 2: DOORS
  '<rect x="5" y="6" width="14" height="12" rx="1.5" fill="currentColor" fill-opacity="0.2"/><path d="M12 6v12M8 10h1M15 10h1"/>',
  // 3: CAGES
  '<rect x="4" y="6" width="16" height="12" rx="1"/><path d="M8 6v12M12 6v12M16 6v12M4 12h16"/>',
  // 4: GUARDS
  '<path d="M4 17a8 8 0 0 1 16 0" stroke-width="2.4"/><circle cx="12" cy="17" r="3.5" fill="currentColor" fill-opacity="0.2"/>',
  // 5: SPIKES
  '<circle cx="12" cy="12" r="4.5" fill="currentColor" fill-opacity="0.22"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8"/>',
  // 6: RAM
  '<rect x="3" y="9" width="18" height="6" rx="1" fill="currentColor" fill-opacity="0.22"/><path d="M6 6v12M18 6v12M6 6h12"/>',
  // 7: GUN
  '<path d="M4 15h8v-3h9M8 15l-2 4M12 15l2 4" stroke-width="2"/><rect x="6" y="10" width="5" height="3" fill="currentColor" fill-opacity="0.3"/>',
  // 8: FLAMER
  '<path d="M12 3c2 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.2-4.5 2.5-6 0 2 1.2 3 2.5 3-1.2-2.5-1-5 0-7z" fill="currentColor" fill-opacity="0.3"/>',
  // 9: HARPOON
  '<path d="M4 19L19 4M19 4h-6M19 4v6M12 11l3-1M11 12l-1 3"/>',
  // 10: MINES
  '<circle cx="12" cy="13" r="6" fill="currentColor" fill-opacity="0.22"/><circle cx="12" cy="13" r="2"/><path d="M12 5v2M7 8l1.2 1.2M17 8l-1.2 1.2"/>',
  // 11: MORTAR
  '<path d="M7 18l9-12 3 2-9 12z" fill="currentColor" fill-opacity="0.24"/><path d="M4 19h10M11 13l3 6"/>',
  // 12: SAWS
  '<circle cx="12" cy="12" r="5" fill="currentColor" fill-opacity="0.22"/><circle cx="12" cy="12" r="1.5"/><path d="M12 3l1.5 4M18.4 5.6l-1.8 3.6M21 12l-4 1.5M18.4 18.4l-3.6-1.8M12 21l-1.5-4M5.6 18.4l1.8-3.6M3 12l4-1.5M5.6 5.6l3.6 1.8"/>',
  // 13: LIGHTS
  '<circle cx="8" cy="12" r="3" fill="currentColor" fill-opacity="0.32"/><circle cx="16" cy="12" r="3" fill="currentColor" fill-opacity="0.32"/><path d="M3 16h18"/>',
  // 14: CRANE
  '<path d="M5 19V7l13-2v5"/><path d="M18 10v4a2 2 0 1 1-4 0M3 19h6"/>',
  // 15: MAGNET
  '<path d="M6 6v6a6 6 0 0 0 12 0V6h-3.5v6a2.5 2.5 0 0 1-5 0V6z" fill="currentColor" fill-opacity="0.22"/><path d="M6 9h3.5M14.5 9H18"/>',
  // 16: RADAR
  '<path d="M5 15a8 8 0 0 1 11-11z" fill="currentColor" fill-opacity="0.22"/><path d="M10.5 9.5L15 5M8 19l4-6 4 6M6 19h12"/>',
  // 17: PLATFORM
  '<rect x="3" y="13" width="18" height="3" fill="currentColor" fill-opacity="0.24"/><path d="M5 13V8h14v5M10 8v5M14 8v5"/>',
  // 18: BENCH
  '<path d="M3 10h18v2.5H3z" fill="currentColor" fill-opacity="0.24"/><path d="M5 12.5V19M19 12.5V19M15 7h4v3h-4z"/>',
  // 19: BLADDER
  '<rect x="5" y="7" width="14" height="12" rx="3" fill="currentColor" fill-opacity="0.22"/><path d="M9 7V5h6v2M9 12h6M9 15h6"/>',
  // 20: SMOKE
  '<path d="M7 18a3 3 0 0 1 0-6 4 4 0 0 1 7.5-2A3.5 3.5 0 0 1 17 18z" fill="currentColor" fill-opacity="0.26"/>',
  // 21: DASHCAM
  '<rect x="4" y="8" width="11" height="8" rx="1.5" fill="currentColor" fill-opacity="0.22"/><path d="M15 10l5-2v8l-5-2z"/>',
  // 22: TURBO
  '<circle cx="10" cy="13" r="5" fill="currentColor" fill-opacity="0.22"/><circle cx="10" cy="13" r="1.8"/><path d="M15 13h4a2 2 0 0 0 0-4h-3"/>',
  // 23: RADIATOR
  '<rect x="4" y="6" width="16" height="12" rx="1" fill="currentColor" fill-opacity="0.18"/><path d="M8 6v12M12 6v12M16 6v12M4 10h16M4 14h16"/>',
  // 24: CLUTCH
  '<circle cx="12" cy="12" r="7" fill="currentColor" fill-opacity="0.18"/><circle cx="12" cy="12" r="3"/><path d="M12 5v4M12 15v4M5 12h4M15 12h4"/>',
  // 25: TYRES
  '<circle cx="12" cy="12" r="7" stroke-width="2.6"/><circle cx="12" cy="12" r="2.5" fill="currentColor" fill-opacity="0.3"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2"/>',
  // 26: BANK
  '<rect x="4" y="7" width="14" height="10" rx="1.5" fill="currentColor" fill-opacity="0.2"/><path d="M18 10h2v4h-2M12 9l-2 3h4l-2 3"/>',
  // 27: SOLAR
  '<path d="M4 17l3-10h10l3 10z" fill="currentColor" fill-opacity="0.22"/><path d="M6 12h12M12 7v10M8.5 7L7 17M15.5 7L17 17"/>',
  // 28: PARTS
  '<path d="M4 9h16v10H4z" fill="currentColor" fill-opacity="0.22"/><path d="M9 9V6h6v3M4 13h16M12 11.5v3"/>',
  // 29: THUMPER
  '<path d="M9 13L20 4.5l1.6 2.2L11.5 15z" fill="currentColor" fill-opacity="0.26"/><path d="M4 20h13M7 20l3-6 4 6M5 13v-3.5a1.2 1.2 0 0 1 2.4 0V13z"/>',
  // 30: ARMSOCKET
  '<path d="M7 20V12M4 20h6"/><circle cx="7" cy="9.5" r="2.5" fill="currentColor" fill-opacity="0.26"/><path d="M9.5 9.5l4 2.5 3.5-4M17 8l4-1M16 5.5l1 2.5 2.4 1.6"/>',
  // 31: SLING
  '<path d="M3 19h18M6 19L18 9" stroke-width="2"/><path d="M15 7c1 3 3.6 3.6 5.5 2" fill="currentColor" fill-opacity="0.26"/><circle cx="11" cy="5" r="1.8" fill="currentColor" fill-opacity="0.4"/><path d="M6 19v-4l4 .5"/>',
];

/** Top-down miniature truck coordinate markers for each of the 12 mounts. */
const MOUNT_DOT: readonly (readonly [number, number])[] = [
  [12, 3.2],  // 0: BUMPER
  [12, 9.2],  // 1: ROOF_F
  [12, 12.2], // 2: ROOF_R
  [12, 10.6], // 3: CAB
  [9.2, 14.8],// 4: BED_FL
  [14.8, 14.8],// 5: BED_FR
  [9.2, 18.2],// 6: BED_RL
  [14.8, 18.2],// 7: BED_RR
  [5.4, 12],  // 8: LEFT
  [18.6, 12], // 9: RIGHT
  [12, 20.8], // 10: TAIL
  [12, 14],   // 11: UNDER
];

const LOOK_PATHS: readonly string[] = [
  // 0: PAINT
  '<path d="M14 4l6 6-8 8H6v-6z" fill="currentColor" fill-opacity="0.25"/><path d="M4 20h16"/>',
  // 1: DECAL
  '<path d="M12 3l2.7 5.5L21 9.4l-4.5 4.4 1.1 6.2L12 17l-5.6 3 1.1-6.2L3 9.4l6.3-.9z" fill="currentColor" fill-opacity="0.22"/>',
  // 2: BODY
  '<path d="M3 15V9l3-3h10l3 4 2 1v4z" fill="currentColor" fill-opacity="0.2"/><circle cx="7.5" cy="16.5" r="2"/><circle cx="16.5" cy="16.5" r="2"/>',
  // 3: HORN
  '<path d="M4 13h4l8-5v10l-8-5H4z" fill="currentColor" fill-opacity="0.22"/><path d="M19 9.5a4 4 0 0 1 0 5"/>',
  // 4: TOY
  '<circle cx="12" cy="8.5" r="4" fill="currentColor" fill-opacity="0.24"/><path d="M12 12.5v3M8.5 19.5h7M10 15.5l4 1.5-4 1.5"/><circle cx="10.5" cy="8" r="0.6" fill="currentColor"/><circle cx="13.5" cy="8" r="0.6" fill="currentColor"/>',
  // 5: TROPHY
  '<path d="M6 5h12v4a6 6 0 0 1-12 0z" fill="currentColor" fill-opacity="0.22"/><path d="M6 7H4a2 2 0 0 0 2 3M18 7h2a2 2 0 0 1-2 3M12 15v4M9 19h6"/>',
];

const upCache = new Map<number, string>();
const mountCache = new Map<number, string>();
const lookCache = new Map<number, string>();

/** Generate an SVG icon for upgrade `up` (1..31), optionally showing tier pips (1..3). */
export function upSvg(up: number, size = 24, tier = 0): string {
  const id = up & 63;
  const key = (id << 16) | (size << 4) | (tier & 7);
  const hit = upCache.get(key);
  if (hit) return hit;

  const def = UP[id];
  const color = def ? groupHex(def.group) : '#9aa4b2';
  const body = UP_PATHS[id] ?? '<rect x="6" y="6" width="12" height="12" rx="2"/>';
  let badge = '';
  if (tier > 0) {
    const t = Math.max(1, Math.min(3, tier));
    const tc = t === 1 ? '#d1d5db' : t === 2 ? '#f59e0b' : '#f97316';
    for (let i = 0; i < t; i++) {
      badge += `<circle cx="${20 - i * 4}" cy="20" r="1.5" fill="${tc}" stroke="none"/>`;
    }
  }
  const svg = wrap(body.replace(/currentColor/g, color), size, color, badge);
  upCache.set(key, svg);
  return svg;
}

/** Generate an SVG icon showing a miniature top-down truck with `mount` (0..11) highlighted. */
export function mountSvg(mount: number, size = 24): string {
  const m = mount >= 0 && mount < MOUNTS ? mount : Mount.BUMPER;
  const key = (m << 12) | size;
  const hit = mountCache.get(key);
  if (hit) return hit;

  const [dx, dy] = MOUNT_DOT[m];
  const isUnder = m === Mount.UNDER;
  const truck =
    '<rect x="7" y="4" width="10" height="16" rx="2" stroke="#64748b" fill="#1e293b" fill-opacity="0.45"/>' +
    '<rect x="8.5" y="8" width="7" height="4.5" rx="0.8" stroke="#64748b" stroke-width="1.1"/>' +
    '<line x1="8.5" y1="14" x2="15.5" y2="14" stroke="#64748b" stroke-width="1"/>';
  const dot = isUnder
    ? `<circle cx="${dx}" cy="${dy}" r="3.4" stroke="#f59e0b" stroke-dasharray="2 1.5" fill="none"/>`
    : `<circle cx="${dx}" cy="${dy}" r="2.8" fill="#38bdf8" stroke="#ffffff" stroke-width="1"/>`;
  const svg = wrap(truck + dot, size, '#94a3b8');
  mountCache.set(key, svg);
  return svg;
}

/** Generate an SVG icon for a `Look` category (0..5). */
export function lookSvg(look: number, size = 24): string {
  const k = look >= 0 && look < LOOK_PATHS.length ? look : Look.PAINT;
  const key = (k << 12) | size;
  const hit = lookCache.get(key);
  if (hit) return hit;

  const color = '#e2e8f0';
  const svg = wrap(LOOK_PATHS[k].replace(/currentColor/g, color), size, color);
  lookCache.set(key, svg);
  return svg;
}

/** Export raw icon tables for quick inspection/tests. */
export const ALL_UP_IDS: readonly number[] = Array.from({ length: UPS - 1 }, (_, i) => i + Up.PLOUGH);
export const ALL_MOUNT_IDS: readonly number[] = Array.from({ length: MOUNTS }, (_, i) => i);
export const ALL_LOOK_IDS: readonly number[] = Array.from({ length: LOOK_PATHS.length }, (_, i) => i);
