// Builds: a tree of parts, the rules that say what fits, and the numbers it adds up to. The simulation fires exactly these numbers.
import { BOLTS, FITS, FLAT, KINDS, PART, PARTS, PART_INDEX, type Mods, type Part, type Platform, type Slot } from './parts.ts';

export interface Build { part: string; on: Record<string, Build> }

/** Everything a shot, a reload and a recoil path need to know about a gun. */
export interface WeaponDef {
  name: string;
  /** How it is handled: magazine-fed long gun, pump, or pistol. */
  key: Platform['key'];
  auto: boolean;
  damage: number;
  pellets: number;
  speed: number;
  interval: number;
  mag: number;
  /** Seconds to swap the magazine with a round still chambered, and with the gun run dry. */
  reload: number;
  reloadEmpty: number;
  /** Seconds per shell for guns loaded one at a time; 0 for magazines. */
  shell: number;
  /** One more round than the magazine holds, when topped up with one chambered. */
  plusOne: boolean;
  /** Spread in radians from the hip and through the sights. */
  hip: number;
  ads: number;
  kickP: number;
  kickY: number;
  /** Recoil path, learnable: climb and sideways push of each shot in a burst, times kickP and kickY. Past the end it loops from `loop`. */
  climb: readonly number[];
  drift: readonly number[];
  loop: number;
  /** Barrel heat per shot (1 = locks up), and how fast it sheds. */
  heat: number;
  cool: number;
  /** Chance per shot to jam, cold and undamaged, and seconds to clear it. */
  jam: number;
  clear: number;
  adsTime: number;
  /** Camera fov multiplier when aiming. */
  zoom: number;
  push: number;
  // For the bench. Noise takes effect once enemies can hear.
  kg: number; ergo: number; moa: number; noise: number; sound: Platform['sound'];
  /** Fitted with a laser, a light. */
  laser: boolean; light: boolean;
}

export const partOf = (b: Build): Part => PART.get(b.part)!;
/** Visit every part with its position in the receiver's space. `over`: turned half round the bore. */
export function walk(b: Build, visit: (part: Part, x: number, y: number, z: number, over: boolean, node: Build, slot: Slot | null) => void, x = 0, y = 0, z = 0, over = false, slot: Slot | null = null): void {
  const p = partOf(b);
  visit(p, x, y, z, over, b, slot);
  const k = over ? -1 : 1;
  for (const s of p.slots) { const c = b.on[s.id]; if (c) walk(c, visit, x + s.at[0], y + s.at[1] * k, z + s.at[2] * k, over !== !!s.over, s); }
}

/** Why `part` cannot go in `slot`, by its fitting alone; empty when it can. */
export function misfit(part: Part, slot: Slot): string {
  if (part.kind !== slot.kind && !(part.fits === 'p-sight' && slot.takes.includes('p-sight'))) return `That is a ${KINDS[part.kind].toLowerCase()}, not a ${KINDS[slot.kind].toLowerCase()}.`;
  if (slot.takes.includes(part.fits)) return '';
  return `Made for the ${FITS[part.fits] ?? part.fits}. This mount is a ${slot.takes.map((t) => FITS[t] ?? t).join(' or ')}.`;
}

/** Everything wrong with a build, in plain words. Empty: it can be fired. */
export function faults(b: Build): string[] {
  const out: string[] = [], root = partOf(b);
  if (!root?.platform) return ['A build starts with a receiver.'];
  let barrel = 0, gasAt = 0, tower = false, guard = 0, tube = 0;
  walk(b, (p, x, _y, _z, _o, node, slot) => {
    if (slot) { const m = misfit(p, slot); if (m) out.push(`${p.name}: ${m}`); }
    for (const s of p.slots) if (s.must && !node.on[s.id]) out.push(`${KINDS[s.kind]} missing.`);
    if (p.kind === 'barrel') barrel = p.len!;
    if (p.kind === 'gas') { gasAt = x; tower = p.id === 'ar-gs'; }
    if (p.kind === 'hand') { guard = p.len ?? 0; }
    if (p.kind === 'tube') tube = p.len!;
  });
  if (tower && guard > gasAt - 15) out.push('Handguard hits the front sight block.');
  if (barrel && guard > barrel - 14 && root.platform.key === 'rifle') out.push('Handguard is too long for this barrel.');
  if (barrel && tube > barrel + 10) out.push('Tube is longer than the barrel.');
  return out;
}

const RADIANS_PER_MOA = 0.000290888;
const pct = (v: number | undefined): number => 1 + (v ?? 0) / 100;
/** Three significant figures: what the bench shows is what the simulation uses. */
const tidy = (v: number): number => Number(v.toPrecision(3));

export function defOf(b: Build): WeaponDef {
  const root = partOf(b), f = root.platform!, m: Required<Mods> = { kg: 0, ergo: 0, up: 1, aside: 1, moa: 1, speed: 1, heat: 1, cool: 1, jam: 1, noise: 0, hip: 1, reload: 1, rate: 1 };
  let holds = 0, zoom = 0.86, laser = false, light = false;
  walk(b, (p) => {
    const q = p.mods;
    m.kg += q.kg; m.ergo += q.ergo ?? 0; m.noise += q.noise ?? 0;
    m.up *= pct(q.up); m.aside *= pct(q.aside); m.moa *= pct(q.moa); m.speed *= pct(q.speed); m.heat *= pct(q.heat); m.cool *= pct(q.cool); m.jam *= pct(q.jam); m.hip *= pct(q.hip); m.reload *= pct(q.reload); m.rate *= pct(q.rate);
    if (p.holds) holds = p.holds;
    if (p.id === 'x-laser') laser = true; else if (p.kind === 'side') light = true;
    if (p.eye) zoom = Math.min(zoom, p.eye[2]);
  });
  const kg = tidy(m.kg), ergo = Math.round(Math.max(1, Math.min(100, f.ergo + m.ergo - (kg - f.refKg) * 5))), mass = (f.refKg / kg) ** 0.6, moa = tidy(f.moa * m.moa);
  return {
    name: f.name, key: f.key, auto: f.auto, damage: f.damage, pellets: f.pellets, speed: Math.round(f.speed * m.speed), interval: tidy(f.interval / m.rate), mag: holds,
    reload: tidy(f.reload * m.reload), reloadEmpty: tidy(f.reloadEmpty * m.reload), shell: f.shell, plusOne: f.plusOne,
    hip: tidy(f.hip * m.hip * (1 + (55 - ergo) / 400)), ads: (moa * RADIANS_PER_MOA) / 2,
    kickP: tidy(f.up * m.up * mass) / 1000, kickY: tidy(f.aside * m.aside * mass) / 1000, climb: f.climb, drift: f.drift, loop: f.loop,
    heat: tidy(f.heat * m.heat), cool: tidy(f.cool * m.cool), jam: tidy(f.jam * m.jam), clear: f.clear,
    adsTime: tidy(0.07 + 0.025 * kg + (100 - ergo) * 0.0012), zoom, push: f.push, kg, ergo, moa, noise: Math.round(f.noise + m.noise), sound: f.sound, laser, light,
  };
}

// ---------------------------------------------------------------- where things are, in the game's gun space

/** Metres from the right palm: +x right, +y up, +z muzzle. */
export type V3 = [number, number, number];
export interface GunPoints { muzzle: V3; sight: V3; grip: V3; foregrip: V3; /** The left hand wraps an upright grip. */ upright: boolean; barrel: V3; mag: V3; eject: V3; stock: V3; rack: V3; throw: number; pump: boolean; /** Front of the laser or light, if there is one. */ side: V3 | null }
export function pointsOf(b: Build): GunPoints {
  const f = partOf(b).platform!, [px, pz] = f.palm, v = (x: number, y: number, z: number): V3 => [-y / 1000, (z - pz) / 1000, (x - px) / 1000];
  let muzzle = 0, barrel = 0, upright = false, sight: V3 = v(px, 0, 60), best = 9, butt: V3 = v(px - 60, 0, -10), hand: V3 | null = null, grip: V3 | null = null, side: V3 | null = null;
  walk(b, (p, x, y, z) => {
    if (p.kind === 'barrel' || p.kind === 'muzzle') { muzzle = Math.max(muzzle, x + p.len!); if (p.kind === 'barrel') barrel = muzzle; }
    if (p.eye && p.eye[2] < best) { best = p.eye[2]; sight = v(x + p.eye[0], y, z + p.eye[1]); }
    if (p.kind === 'side') side = v(x + 45, y, z);
    if (p.butt) butt = v(x + p.butt[0], 0, z + p.butt[1]);
    if (p.kind === 'hand' && p.hold) hand = v(x + p.hold[0], 0, z + p.hold[1]);
    if (p.kind === 'fore' && p.hold) { grip = v(x + p.hold[0], 0, z + p.hold[1]); upright = p.id === 'f-vert'; }
  });
  if (f.key === 'pistol') hand = v(-140, 0, -62);
  return { muzzle: v(muzzle, 0, 0), sight, grip: [0, 0, 0], foregrip: grip ?? hand ?? v(100, 0, -30), upright, barrel: v(barrel, 0, 0), mag: v(f.grab[0], 0, f.grab[1]), eject: v(...f.eject), stock: butt, rack: v(...f.rack), throw: f.throw / 1000, pump: f.key === 'pump', side };
}
/** Too small to see on somebody else's gun: left out of the far version. */
export const FAR_SKIPS: ReadonlySet<string> = new Set(['trigger', 'charge', 'gas']);
/** The model a part shows in this build. */
export function modelOf(p: Part, b: Build): string {
  if (!FLAT[p.model]) return p.model;
  let optic = false;
  walk(b, (q) => { if (q.kind === 'optic' && q.eye) optic = true; });
  return optic ? FLAT[p.model] : p.model;
}
export const boltOf = (b: Build): string | undefined => BOLTS[b.part];

// ---------------------------------------------------------------- short codes, for the wire and for saving

/** Depth first, one number per slot: 0 for empty, else the part's place in the table plus one. */
export function encode(b: Build, out: number[] = []): number[] {
  out.push(PART_INDEX.get(b.part)! + 1);
  for (const s of partOf(b).slots) { const c = b.on[s.id]; if (c) encode(c, out); else out.push(0); }
  return out;
}
/** Back to a tree; null if it is damaged. It may still break the fitting rules: ask `faults`. */
export function decode(code: ArrayLike<number>): Build | null {
  let i = 0;
  const read = (depth: number): Build | null => {
    const p = PARTS[code[i++] - 1];
    if (!p || depth > 6) return null;
    const b: Build = { part: p.id, on: {} };
    for (const s of p.slots) { if (i >= code.length) return null; if (code[i] === 0) { i++; continue; } const c = read(depth + 1); if (!c) return null; b.on[s.id] = c; }
    return b;
  };
  const b = read(0);
  return b && i === code.length ? b : null;
}
/** Good enough to carry in this slot? */
export const legal = (b: Build | null, slot: number): b is Build => !!b && !!partOf(b)?.platform && partOf(b).platform!.sidearm === (slot === 2) && faults(b).length === 0;
export const clone = (b: Build): Build => ({ part: b.part, on: Object.fromEntries(Object.entries(b.on).map(([k, v]) => [k, clone(v)])) });

// ---------------------------------------------------------------- stock builds

/** `b('ar', { barrel: b('ar-b14') })`; a bare id is a part with nothing on it. */
type Tree = { [slot: string]: string | [string, Tree] };
const b = (part: string, on: Tree = {}): Build => ({ part, on: Object.fromEntries(Object.entries(on).map(([k, v]) => [k, typeof v === 'string' ? b(v) : b(v[0], v[1])])) });
const arBase: Tree = { buffer: ['ar-bc', { stock: 'ar-sc' }], grip: 'ar-g1', mag: 'ar-m30', charge: 'ar-c1', trigger: 'ar-t1' };
export const PRESETS: readonly { name: string; build: Build }[] = [
  { name: 'Carbine', build: b('ar', { ...arBase, barrel: ['ar-b14', { gas: 'ar-gl', muzzle: 'mz-cage' }], hand: ['ar-h12', { front: 'i-front', under: 'f-vert' }], optic: 'o-dot', rear: 'i-rear' }) },
  { name: 'Short suppressed carbine', build: b('ar', { ...arBase, barrel: ['ar-b11', { gas: 'ar-gl', muzzle: 'mz-cans' }], hand: ['ar-h9', { under: 'f-ang', left: 'x-laser', right: 'x-light' }], grip: 'ar-g2', charge: 'ar-c2', optic: 'o-holo' }) },
  { name: 'Classic carbine', build: b('ar', { ...arBase, barrel: ['ar-b14', { gas: 'ar-gs', muzzle: 'mz-cage' }], hand: 'ar-hp', buffer: ['ar-bc', { stock: 'ar-sf' }], mag: 'ar-m20', rear: 'i-rear' }) },
  { name: 'AK, wood', build: b('ak', { barrel: ['ak-b16', { gas: 'ak-g', muzzle: 'mz7-brake' }], hand: 'ak-hw', cover: 'ak-c1', buffer: 'ak-s', stock: 'ak-sw', grip: 'ak-g1', mag: 'ak-m30', trigger: 'ak-t' }) },
  { name: 'AK, modern', build: b('ak', { barrel: ['ak-b16', { gas: 'ak-g', muzzle: 'mz7-brake' }], hand: ['ak-hr', { under: 'f-ang', left: 'x-light' }], cover: ['ak-c2', { optic: 'o-dot' }], buffer: 'ak-s', stock: 'ak-sp', grip: 'ak-g2', mag: 'ak-m30p', trigger: 'ak-t' }) },
  { name: 'Submachine gun', build: b('sm', { barrel: 'sm-b9', hand: ['sm-h1', { front: 'i-front', under: 'f-ang' }], stock: 'sm-s1', grip: 'ar-g1', mag: 'sm-m30', charge: 'sm-c', trigger: 'ar-t1', optic: 'o-holo' }) },
  { name: 'Pump shotgun', build: b('sg', { barrel: 'sg-b18', tube: 'sg-t6', hand: 'sg-p1', stock: 'sg-s1', trigger: 'ar-t1' }) },
  { name: 'Marksman rifle', build: b('dm', { barrel: ['dm-b20', { gas: 'ar-gl', muzzle: 'mz7-brake' }], hand: ['ar-h15', { under: 'f-bi' }], buffer: ['ar-bh', { stock: 'ar-sp' }], grip: 'ar-g2', mag: 'dm-m20', charge: 'ar-c2', trigger: 'ar-t2', optic: 'o-hi' }) },
  { name: 'Machine gun', build: b('lm', { barrel: ['lm-b18', { muzzle: 'mz-cage' }], hand: ['lm-h', { under: 'f-bi' }], stock: 'lm-s', grip: 'ar-g1', mag: 'lm-m100', trigger: 'ar-t1', optic: 'o-dot' }) },
  { name: 'Service pistol', build: b('pi', { slide: ['pi-s1', { sights: 'pi-i1' }], barrel: 'pi-b1', mag: 'pi-m15', trigger: 'pi-t1', back: 'pi-k1' }) },
  { name: 'Pistol, dot and suppressor', build: b('pi', { slide: ['pi-s2', { dot: 'pi-d', sights: 'pi-i2' }], barrel: ['pi-b2', { muzzle: 'mz9-can' }], mag: 'pi-m21', trigger: 'pi-t2', back: 'pi-k2', under: 'x-plight' }) },
];
/** What everyone carries unless they build something else. */
export const STOCK: readonly Build[] = [PRESETS[0].build, PRESETS[6].build, PRESETS[9].build];

// ---------------------------------------------------------------- loadouts

/** Three guns as carried: two long, one sidearm. Same codes, same object, so changes are easy to spot. */
export interface Loadout { readonly key: string; readonly codes: readonly (readonly number[])[]; readonly builds: readonly Build[]; readonly guns: readonly WeaponDef[] }
const known = new Map<string, Loadout>();
/** Null when any of the three breaks a rule. */
export function loadout(codes: readonly ArrayLike<number>[]): Loadout | null {
  if (codes.length !== 3) return null;
  const list = codes.map((c) => Array.from(c)), key = list.map((c) => c.join()).join('|');
  let l = known.get(key);
  if (l) return l;
  const builds = list.map(decode);
  if (!builds.every((b, i) => legal(b, i))) return null;
  l = { key, codes: list, builds: builds as Build[], guns: (builds as Build[]).map(defOf) };
  if (known.size > 200) known.clear();
  known.set(key, l);
  return l;
}
export const STOCK_LOADOUT: Loadout = loadout(STOCK.map((x) => encode(x)))!;
/** Longest code accepted from the network. */
export const CODE_MAX = 40;
