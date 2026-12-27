// Slice 14 Stage 2: Selectable Road Conditions (up to 3 with score multiplier), Weekly Road deterministic seed &
// fallen-crew wrecks, and Crew Progress unlocks (sidegrade frames with perk + drawback, cosmetics, Crew Wall).

export type RoadConditionId =
  | 'heatwave'
  | 'night'
  | 'thick-fog'
  | 'melee-only'
  | 'double-fusions'
  | 'glass-truck'
  | 'one-truck-six';

export interface RoadConditionDef {
  id: RoadConditionId;
  name: string;
  desc: string;
  /** Score multiplier contributed when active (multiplicative). */
  mult: number;
}

export const MAX_CONDITIONS = 3;

export const ROAD_CONDITIONS: readonly RoadConditionDef[] = [
  { id: 'heatwave', name: 'Heatwave', desc: 'Engines heat 50% faster across all regions', mult: 1.2 },
  { id: 'night', name: 'Pitch Night', desc: 'Full darkness — headlights and flares are essential', mult: 1.25 },
  { id: 'thick-fog', name: 'Thick Fog', desc: 'Short sightlines; hordes emerge close', mult: 1.2 },
  { id: 'melee-only', name: 'Scrap & Iron', desc: 'Melee & kicks only — guns jammed tight', mult: 1.5 },
  { id: 'double-fusions', name: 'Double Fusions', desc: 'Abominations unlock twice as fast and fuse in pairs', mult: 1.35 },
  { id: 'glass-truck', name: 'Glass Truck', desc: 'Truck takes 2× crash & body impact damage', mult: 1.3 },
  { id: 'one-truck-six', name: 'One Truck for Six', desc: 'Even a 5–6 player crew shares a single pickup', mult: 1.25 },
];

export const CONDITION_BY_ID: Record<RoadConditionId, RoadConditionDef> = Object.fromEntries(
  ROAD_CONDITIONS.map((c) => [c.id, c]),
) as Record<RoadConditionId, RoadConditionDef>;

/** Sanitize and cap selectable conditions to at most 3 unique valid ids. */
export function cleanConditions(ids: readonly string[] | undefined): RoadConditionId[] {
  if (!Array.isArray(ids)) return [];
  const out: RoadConditionId[] = [];
  for (const id of ids) {
    if (id in CONDITION_BY_ID && !out.includes(id as RoadConditionId)) {
      out.push(id as RoadConditionId);
      if (out.length >= MAX_CONDITIONS) break;
    }
  }
  return out;
}

/** Combined score multiplier from active road conditions (1.0 when none active). */
export function conditionMultiplier(ids: readonly RoadConditionId[]): number {
  let m = 1;
  for (const id of cleanConditions(ids)) m *= CONDITION_BY_ID[id].mult;
  return Math.round(m * 100) / 100;
}

// ---------------------------------------------------------------- Weekly Road

/** ISO-week key (`YYYY-Www`) and deterministic 32-bit global weekly seed. */
export function weeklyInfo(nowMs = Date.now()): { weekKey: string; seed: number; track: 'desert' | 'europe'; conditions: RoadConditionId[] } {
  const d = new Date(nowMs);
  const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((utc.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  const weekKey = `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
  let h = 2166136261;
  for (let i = 0; i < weekKey.length; i++) h = Math.imul(h ^ weekKey.charCodeAt(i), 16777619);
  const seed = (h >>> 0) || 0x1337beef;
  const track: 'desert' | 'europe' = (weekNo & 1) === 0 ? 'europe' : 'desert';
  const condA = ROAD_CONDITIONS[seed % ROAD_CONDITIONS.length].id;
  const condB = ROAD_CONDITIONS[(seed >>> 5) % ROAD_CONDITIONS.length].id;
  const conditions = condA === condB ? [condA] : [condA, condB];
  return { weekKey, seed, track, conditions };
}

/** One fallen crew's wreck persisted on the Weekly Road for other crews to discover and strip. */
export interface FallenWreck {
  crew: string;
  distanceM: number;
  paint: number;
  /** Packed upgrade byte (`packUp(up, tier)`) that another crew can strip off the wreck. */
  part: number;
  at: number;
}

export interface WeeklyScore {
  crew: string;
  distanceM: number;
  score: number;
  at: number;
}

// ---------------------------------------------------------------- Crew Progress (Sidegrades & Cosmetics only)

export interface RobotFrameDef {
  id: string;
  name: string;
  perk: string;
  drawback: string;
  /** Sidegrade modifiers (strictly balanced — never a pure upgrade). */
  speedMult: number;
  hpMult: number;
  batteryMult: number;
  unlockRuns: number;
}

export const ROBOT_FRAMES: readonly RobotFrameDef[] = [
  { id: 'stock', name: 'Mk.I Utility', perk: 'Balanced chassis', drawback: 'None', speedMult: 1.0, hpMult: 1.0, batteryMult: 1.0, unlockRuns: 0 },
  { id: 'courier', name: 'Courier Frame', perk: '+12% sprint speed', drawback: '-15% torso durability', speedMult: 1.12, hpMult: 0.85, batteryMult: 1.0, unlockRuns: 1 },
  { id: 'welder', name: 'Foundry Welder', perk: '+20% limb armour', drawback: '-10% top sprint speed', speedMult: 0.9, hpMult: 1.2, batteryMult: 0.95, unlockRuns: 2 },
  { id: 'capacitor', name: 'Grid Relay', perk: '+25% battery pool', drawback: '-12% limb durability', speedMult: 0.98, hpMult: 0.88, batteryMult: 1.25, unlockRuns: 3 },
];

export const COSMETIC_HORNS = ['Standard Horn', 'Air Brass', 'Freight Train', 'Scrap Kazoo', 'Fog Siren'] as const;
export const COSMETIC_PAINTS = ['Desert Sand', 'Olive Rust', 'Hazard Ochre', 'Baltic Slate', 'Signal Red', 'Primer Grey', 'Salt White', 'Midnight Oil'] as const;

export interface CrewWallEntry {
  crew: string;
  distanceKm: number;
  award: string;
  photoKey?: string;
  at: number;
}
