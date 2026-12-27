// One line between the truck's tow ring and anything that is not a robot: a dead one on the harpoon, a wreck, a loose part.
// The truck's end is a place on the truck, so its speed and a moved origin come for free. What the line pulls the truck with only ever
// changes slowly and sits in the truck's own state (T.TOWX, T.TOWZ), so that the driver's machine foresees it.
import { T, onTruck, type TruckState } from './truck.ts';
import { DT } from './tuning.ts';

/** At most so many lines on one truck. */
export const LINES = 4;
/** The most the truck ever feels, newtons, and the least seconds from nothing to that. */
export const TOW = { most: 12_000, rise: 0.5 };
const STEP = (TOW.most / TOW.rise) * DT;

/** What is on the free end. A dead one is this as it stands; others are copied in and out. */
export interface Body { x: number; y: number; z: number; vx: number; vy: number; vz: number }
/** Newtons a metre and newtons a metre a second; `give`: the drum slips above this pull; `breaks`: the line snaps; metres a second in and out; its whole length. */
export interface LineSpec { spring: number; damp: number; give: number; breaks: number; reel: number; wind: number; longest: number }
export interface Line {
  live: boolean; spec: LineSpec;
  /** Where on the truck it is made fast. */
  ax: number; ay: number; az: number;
  /** Metres out now, and to where the drum winds it. */
  len: number; goal: number;
  /** Newtons in it, metres of it lying loose, and the way from the body to the truck. */
  pull: number; slack: number; dx: number; dy: number; dz: number;
}
const NONE: LineSpec = { spring: 0, damp: 0, give: 0, breaks: 0, reel: 0, wind: 0, longest: 0 };
export const newLine = (): Line => ({ live: false, spec: NONE, ax: 0, ay: 0, az: 0, len: 0, goal: 0, pull: 0, slack: 0, dx: 0, dy: 0, dz: 0 });
export const newLines = (): Line[] => Array.from({ length: LINES }, newLine);

const end = { x: 0, y: 0, z: 0 };
/** Make a line fast at a place on the truck, as long as it is far to the body. */
export function tie(l: Line, spec: LineSpec, s: TruckState, axes: ArrayLike<number>, ax: number, ay: number, az: number, b: Body, goal: number): void {
  onTruck(s, axes, ax, ay, az, end);
  l.live = true; l.spec = spec; l.ax = ax; l.ay = ay; l.az = az; l.goal = goal; l.pull = l.slack = l.dx = l.dy = l.dz = 0;
  l.len = Math.min(spec.longest, Math.hypot(end.x - b.x, end.y - b.y, end.z - b.z));
}
/** Cut, broken or come loose. The truck feels it go within half a second. */
export function untie(l: Line): void { l.live = false; l.pull = l.slack = 0; }

/** One tick of a line: the drum turns, the line pulls the body. `mass` Infinity: it will not be moved. False: it has just snapped. */
export function haul(l: Line, s: TruckState, axes: ArrayLike<number>, b: Body, mass: number): boolean {
  const q = l.spec;
  onTruck(s, axes, l.ax, l.ay, l.az, end);
  const rx = end.x - s[T.X], ry = end.y - s[T.Y], rz = end.z - s[T.Z];
  const dx = end.x - b.x, dy = end.y - b.y, dz = end.z - b.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
  l.dx = dx / d; l.dy = dy / d; l.dz = dz / d;
  // In while it can, never faster than the drum turns; not against a pull it would slip at.
  if (l.len > l.goal && l.pull < q.give) l.len = Math.max(l.goal, l.len - q.reel * DT);
  const over = d - l.len;
  l.slack = Math.max(0, -over);
  if (over <= 0) { l.pull = 0; return true; }
  const vx = s[T.VX] + s[T.WY] * rz - s[T.WZ] * ry - b.vx, vy = s[T.VY] + s[T.WZ] * rx - s[T.WX] * rz - b.vy, vz = s[T.VZ] + s[T.WX] * ry - s[T.WY] * rx - b.vz;
  const away = vx * l.dx + vy * l.dy + vz * l.dz, stiff = q.spring + q.damp / DT;
  let f = Math.max(0, q.spring * over + q.damp * away), stretch = over;
  // The drum slips and pays out, until all of the line is out.
  if (f > q.give && l.len < q.longest) {
    const out = Math.min(q.wind * DT, q.longest - l.len, (f - q.give) / stiff);
    l.len += out; f -= out * stiff; stretch -= out;
  }
  if (f > q.breaks || stretch * q.spring > q.breaks) { untie(l); return false; }
  l.pull = f;
  if (mass < Infinity) { const j = (f * DT) / mass; b.vx += l.dx * j; b.vy += l.dy * j; b.vz += l.dz * j; }
  return true;
}

/** Bring what the truck feels a little nearer to what its lines pull with. True while there is anything to feel. */
export function feel(s: TruckState, lines: readonly Line[]): boolean {
  let x = 0, z = 0;
  for (let i = 0; i < lines.length; i++) { const l = lines[i]; if (l.live) { x -= l.dx * l.pull; z -= l.dz * l.pull; } }
  const all = Math.sqrt(x * x + z * z);
  if (all > TOW.most) { x *= TOW.most / all; z *= TOW.most / all; }
  const ex = x - s[T.TOWX], ez = z - s[T.TOWZ], e = Math.sqrt(ex * ex + ez * ez), k = e > STEP ? STEP / e : 1;
  s[T.TOWX] += ex * k; s[T.TOWZ] += ez * k;
  if (all === 0 && Math.abs(s[T.TOWX]) + Math.abs(s[T.TOWZ]) < 1) s[T.TOWX] = s[T.TOWZ] = 0;
  return s[T.TOWX] !== 0 || s[T.TOWZ] !== 0;
}
