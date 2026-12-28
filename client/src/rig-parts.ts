// Procedural vertex-coloured geometry for all 27 truck upgrades, 4 body kits, bobbleheads and bumper trophies.
// Everything for one truck merges into a single VertexData (1 draw call on top of the base pickup).
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { MODEL_Y, MODEL_Z, TRUCK_SCALE } from '@shared/truck';
import { Body, Look, MOUNTS, MOUNT_AT, Mount, TIERS, Up, type Group } from '@shared/upgrades';
import { BARE, DARK, Forge, mix, mul, type V } from './forge';

const STEEL: V = [0.34, 0.35, 0.37];
const IRON: V = [0.22, 0.21, 0.2];
const RUST: V = [0.38, 0.21, 0.12];
const OLIVE: V = [0.26, 0.3, 0.19];
const RUBBER: V = [0.08, 0.08, 0.09];
const BRASS: V = [0.68, 0.53, 0.22];
const COPPER: V = [0.68, 0.36, 0.18];
const HAZARD: V = [0.85, 0.62, 0.1];
const RED: V = [0.68, 0.14, 0.11];
const GLASS: V = [0.16, 0.22, 0.26];
const SOLAR: V = [0.09, 0.16, 0.34];
const LAMP: V = [1.0, 0.94, 0.72];
const CREAM: V = [0.9, 0.86, 0.76];
const MINT: V = [0.46, 0.72, 0.66];
const PINK: V = [0.82, 0.44, 0.52];
const BONE: V = [0.82, 0.78, 0.68];
const DUCK: V = [0.92, 0.76, 0.14];
const CACTUS: V = [0.22, 0.48, 0.24];
const WOOD: V = [0.4, 0.28, 0.17];

export const GROUP_COLORS: Record<Group, V> = {
  armour: [0.58, 0.6, 0.64],
  weapon: [0.82, 0.29, 0.2],
  utility: [0.3, 0.64, 0.82],
  engine: [0.9, 0.62, 0.16],
};

/** Twelve vehicle paint swatches matching `Look.PAINT` (0..11). */
export const PAINT_SWATCHES: readonly V[] = [
  [0.29, 0.41, 0.4],  // 0: slate teal (default)
  [0.52, 0.42, 0.27], // 1: desert tan
  [0.4, 0.33, 0.27],  // 2: dusty brown
  [0.34, 0.36, 0.33], // 3: field grey
  [0.22, 0.21, 0.19], // 4: charcoal
  [0.46, 0.16, 0.12], // 5: barn red
  [0.24, 0.34, 0.2],  // 6: army green
  [0.72, 0.58, 0.18], // 7: taxi yellow
  [0.2, 0.3, 0.48],   // 8: navy blue
  [0.74, 0.4, 0.16],  // 9: rust orange
  [0.78, 0.76, 0.7],  // 10: bone white
  [0.42, 0.2, 0.34],  // 11: plum
];

export const DECAL_NAMES: readonly string[] = [
  'Plain', 'Racing stripes', 'Hazard chevrons', 'Medic cross', 'Numbered', 'Teeth', 'Flames', 'Sunburst',
];

export const BODY_NAMES: readonly string[] = ['Pickup', 'Cargo Van', 'Shuttle Bus', 'Ice Cream'];
export const HORN_NAMES: readonly string[] = ['Stock', 'Air horn', 'Truck blast', 'Clown honk', 'Chime', 'Siren'];
export const TOY_NAMES: readonly string[] = ['None', 'Bot head', 'Mini skull', 'Duck', 'Oil can', 'Cactus'];
export const TROPHY_NAMES: readonly string[] = ['None', 'Bull horns', 'Skull crest', 'Saw hood'];

/** Current LOD clamped to 0..2. */
const clampLod = (lod: number): 0 | 1 | 2 => (lod <= 0 ? 0 : lod >= 2 ? 2 : 1);
const clampTier = (t: number): 1 | 2 | 3 => (t <= 1 ? 1 : t >= TIERS ? 3 : 2);
const { sin, cos, PI } = Math;

/** Convenience helper: axis-aligned box via Forge.block (12 tris, super lean). */
function box(f: Forge, x: number, y: number, z: number, sx: number, sy: number, sz: number, col: V): void {
  f.block([x, y, z], [sx * 0.5, 0, 0], [0, sy * 0.5, 0], [0, 0, sz * 0.5], col);
}

/** Rotated box: yaw around Y, pitch around X (applied after yaw). */
function rbox(f: Forge, x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw: number, pitch: number, col: V): void {
  const cy = cos(yaw), syw = sin(yaw), cp = cos(pitch), sp = sin(pitch);
  const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
  const ax: V = [cy * hx, 0, -syw * hx];
  const ay: V = [syw * sp * hy, cp * hy, cy * sp * hy];
  const az: V = [syw * cp * hz, -sp * hz, cy * cp * hz];
  f.block([x, y, z], ax, ay, az, col);
}

/** Roll-tilted box around Z (useful for angled side fins, blades, awnings). */
function zbox(f: Forge, x: number, y: number, z: number, sx: number, sy: number, sz: number, roll: number, col: V): void {
  const c = cos(roll), s = sin(roll), hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
  f.block([x, y, z], [c * hx, s * hx, 0], [-s * hy, c * hy, 0], [0, 0, hz], col);
}

/** Local-space helper offset around mount position `(mx, my, mz)`. */
class PartWriter {
  readonly f: Forge;
  ox = 0; oy = 0; oz = 0;
  /** Outward side sign (-1 left, +1 right), or forward/back direction (+1 front, -1 rear). */
  side = 1;
  dir = 1;
  constructor(f: Forge) { this.f = f; }
  at(x: number, y: number, z: number, side = 1, dir = 1): void { this.ox = x; this.oy = y; this.oz = z; this.side = side; this.dir = dir; }
  b(x: number, y: number, z: number, sx: number, sy: number, sz: number, col: V): void {
    box(this.f, this.ox + x, this.oy + y, this.oz + z, sx, sy, sz, col);
  }
  rb(x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw: number, pitch: number, col: V): void {
    rbox(this.f, this.ox + x, this.oy + y, this.oz + z, sx, sy, sz, yaw, pitch, col);
  }
  zb(x: number, y: number, z: number, sx: number, sy: number, sz: number, roll: number, col: V): void {
    zbox(this.f, this.ox + x, this.oy + y, this.oz + z, sx, sy, sz, roll, col);
  }
  t(ax: number, ay: number, az: number, bx: number, by: number, bz: number, ra: number, rb: number, sides: number, col: V, end: V = col): void {
    this.f.tube([this.ox + ax, this.oy + ay, this.oz + az], [this.ox + bx, this.oy + by, this.oz + bz], ra, rb, sides, col, 0, end);
  }
}

/** Sides count for cylindrical parts at a given LOD. */
const segs = (lod: 0 | 1 | 2, n0: number, n1: number, n2 = 5): number => (lod === 0 ? n0 : lod === 1 ? n1 : n2);

/** Emit one fitted upgrade at `mount` into `w`. Coordinates are in pickup model metres before TRUCK_SCALE. */
function emitUpgrade(w: PartWriter, up: number, tier: 1 | 2 | 3, mount: number, lod: 0 | 1 | 2): void {
  const p = MOUNT_AT[mount];
  const isLeft = mount === Mount.LEFT || mount === Mount.BED_FL || mount === Mount.BED_RL;
  const side = isLeft ? -1 : 1;
  const isTail = mount === Mount.TAIL || mount === Mount.BED_RL || mount === Mount.BED_RR;
  const dir = isTail ? -1 : 1;
  w.at(p[0], p[1], p[2], side, dir);

  const n = segs(lod, 10, 7, 5);
  const tierCol = tier === 1 ? STEEL : tier === 2 ? mix(STEEL, BARE, 0.3) : mix(STEEL, HAZARD, 0.14);

  switch (up) {
    case Up.PLOUGH: {
      const span = 0.94 + tier * 0.08, h = 0.42 + tier * 0.07;
      // Angled V-blade wings sweeping back from center spine.
      for (const s of [-1, 1]) {
        w.rb(s * span * 0.48, -0.06, 0.24, span * 0.98, h, 0.065, s * -0.34, 0.28, tierCol);
        w.rb(s * span * 0.48, -0.06 - h * 0.44, 0.31, span * 0.98, 0.09, 0.1, s * -0.34, 0.28, RUST);
        if (lod < 2) w.b(s * 0.42, -0.04, 0.02, 0.08, 0.18, 0.36, IRON);
      }
      w.b(0, -0.05, 0.4, 0.12, h * 0.96, 0.12, IRON);
      if (tier >= 2) {
        for (const s of [-1, 1]) w.rb(s * (span * 0.56), h * 0.36, 0.2, span * 0.72, 0.12, 0.05, s * -0.34, 0.16, HAZARD);
      }
      if (tier === 3) {
        w.b(0, h * 0.52, 0.22, span * 1.65, 0.07, 0.07, DARK);
        if (lod === 0) for (let i = -3; i <= 3; i++) w.t(i * 0.24, -h * 0.45, 0.38, i * 0.24, -h * 0.58, 0.44, 0.03, 0.008, 5, BARE);
      }
      break;
    }

    case Up.DOORS: {
      const x = side * 0.03;
      const thick = 0.045 + tier * 0.014;
      // Front door & side flank plates.
      w.b(x, 0.02, 0.22, thick, 0.56, 1.32, tierCol);
      w.b(x, -0.08, -1.35, thick, 0.42, 1.2, mix(tierCol, IRON, 0.25));
      if (tier >= 2) {
        w.b(x + side * 0.03, 0.06, 0.25, 0.035, 0.34, 1.15, mix(IRON, BARE, 0.15));
        w.b(x + side * 0.02, -0.26, -0.05, 0.06, 0.08, 2.2, IRON);
      }
      if (tier === 3) {
        w.b(x + side * 0.05, 0.12, 0.22, 0.03, 0.12, 1.1, HAZARD);
        w.b(x + side * 0.04, 0.02, -1.35, 0.03, 0.28, 0.96, mix(tierCol, BARE, 0.2));
      }
      if (lod === 0) {
        for (const z of [-0.3, 0.05, 0.4, 0.72]) {
          w.b(x + side * (thick * 0.55), 0.24, z, 0.025, 0.035, 0.035, BARE);
          w.b(x + side * (thick * 0.55), -0.18, z, 0.025, 0.035, 0.035, BARE);
        }
      }
      break;
    }

    case Up.CAGES: {
      // Relative to CAB [0, 1.4, 0.2].
      const bar = 0.018 + tier * 0.005;
      const bars = lod === 0 ? 3 + tier * 2 : lod === 1 ? 3 + tier : 3;
      // Windshield cage frame & bars.
      for (const s of [-1, 1]) w.t(s * 0.76, -0.26, 0.77, s * 0.62, 0.34, 0.17, bar * 1.3, bar * 1.3, 5, IRON);
      w.t(-0.62, 0.34, 0.17, 0.62, 0.34, 0.17, bar * 1.3, bar * 1.3, 5, IRON);
      w.t(-0.76, -0.26, 0.77, 0.76, -0.26, 0.77, bar * 1.3, bar * 1.3, 5, IRON);
      for (let i = 1; i < bars; i++) {
        const u = i / bars, bx = -0.74 + u * 1.48, tx = -0.6 + u * 1.2;
        w.t(bx, -0.26, 0.77, tx, 0.34, 0.17, bar, bar, 4, tier >= 3 ? HAZARD : IRON);
      }
      if (lod < 2) {
        w.t(-0.7, 0.04, 0.48, 0.7, 0.04, 0.48, bar, bar, 4, IRON);
        // Side door cages.
        for (const s of [-1, 1]) {
          w.t(s * 0.86, -0.24, 0.62, s * 0.86, -0.24, -0.62, bar, bar, 4, IRON);
          w.t(s * 0.69, 0.32, 0.12, s * 0.69, 0.32, -0.62, bar, bar, 4, IRON);
          const sb = tier >= 2 ? 4 : 2;
          for (let j = 0; j < sb; j++) {
            const z = -0.5 + (j / Math.max(1, sb - 1)) * 0.9;
            w.t(s * 0.86, -0.24, z, s * 0.69, 0.32, z * 0.72, bar * 0.85, bar * 0.85, 4, STEEL);
          }
        }
      }
      if (tier >= 2) {
        // Rear window bars.
        for (let i = -1; i <= 1; i++) w.t(i * 0.36, -0.24, -1.07, i * 0.32, 0.3, -1.04, bar, bar, 4, IRON);
      }
      break;
    }

    case Up.GUARDS: {
      const r = 0.032 + tier * 0.008;
      // Front & rear wheel arch hoops on this side.
      for (const az of [1.7, -1.4]) {
        const arcR = 0.56 + tier * 0.03;
        const pts = lod === 0 ? 6 : lod === 1 ? 4 : 3;
        for (let i = 0; i < pts; i++) {
          const a0 = (i / pts) * PI, a1 = ((i + 1) / pts) * PI;
          w.t(side * 0.07, -0.4 + sin(a0) * arcR, az + cos(a0) * arcR, side * 0.07, -0.4 + sin(a1) * arcR, az + cos(a1) * arcR, r, r, 5, tierCol);
        }
        if (tier >= 2) {
          w.b(side * 0.14, 0.14, az, 0.16, 0.055, 0.92, IRON);
        }
        if (tier === 3 && lod < 2) {
          w.t(side * 0.18, -0.28, az - 0.54, side * 0.18, -0.28, az + 0.54, r * 0.9, r * 0.9, 5, HAZARD);
        }
      }
      break;
    }

    case Up.SPIKES: {
      // Spikes projecting out from front & rear wheel hubs.
      const len = 0.24 + tier * 0.11;
      for (const az of [1.7, -1.4]) {
        w.t(side * -0.02, -0.42, az, side * 0.06, -0.42, az, 0.19, 0.17, n, IRON);
        w.t(side * 0.05, -0.42, az, side * (0.06 + len), -0.42, az, 0.055 + tier * 0.01, 0.008, 5, tier === 3 ? COPPER : BARE);
        if (lod < 2) {
          const ring = tier === 1 ? 4 : tier === 2 ? 6 : 8;
          for (let i = 0; i < ring; i++) {
            const a = (i / ring) * PI * 2;
            const y0 = -0.42 + cos(a) * 0.12, z0 = az + sin(a) * 0.12;
            w.t(side * 0.04, y0, z0, side * (0.04 + len * 0.65), y0 + cos(a) * 0.04, z0 + sin(a) * 0.04, 0.025, 0.006, 4, BARE);
          }
        }
      }
      break;
    }

    case Up.RAM: {
      if (mount === Mount.UNDER) {
        // Heavy underbody twin skid rails & cross braces.
        for (const s of [-1, 1]) w.b(s * 0.42, -0.06, 0.05, 0.14, 0.14, 4.7 + tier * 0.15, tierCol);
        for (let z = -2.0; z <= 2.2; z += 1.05) w.b(0, -0.08, z, 0.92, 0.09, 0.14, IRON);
        if (tier >= 2) w.b(0, -0.14, 1.8, 1.15, 0.05, 1.05, mix(STEEL, HAZARD, 0.15));
      } else {
        // Bumper bull-bar / heavy girder ram.
        const wide = 1.65 + tier * 0.16;
        w.b(0, 0.06, 0.22, wide, 0.24 + tier * 0.04, 0.18, tierCol);
        for (const s of [-1, 1]) {
          w.b(s * 0.52, 0.28, 0.16, 0.11, 0.52 + tier * 0.08, 0.14, IRON);
          if (tier >= 2) w.t(s * 0.52, 0.18, 0.22, s * 0.66, 0.18, 0.52, 0.065, 0.02, 5, BARE);
        }
        w.b(0, 0.48 + tier * 0.05, 0.15, 1.24, 0.09, 0.1, tier === 3 ? HAZARD : IRON);
        if (tier === 3) {
          w.b(0, -0.12, 0.34, wide * 0.92, 0.12, 0.2, RUST);
          for (let i = -2; i <= 2; i++) w.b(i * 0.3, 0.06, 0.36, 0.08, 0.26, 0.12, BARE);
        }
      }
      break;
    }

    case Up.GUN: {
      // Automated roof turret.
      w.t(0, 0, 0, 0, 0.18, 0, 0.28, 0.24, n, IRON);
      w.b(0, 0.28, -0.04, 0.34 + tier * 0.05, 0.22, 0.48, tier === 3 ? OLIVE : STEEL);
      w.b(0.24, 0.28, -0.06, 0.14, 0.18, 0.28, OLIVE);
      if (tier === 1) {
        w.t(0, 0.3, 0.2, 0, 0.3, 0.98, 0.036, 0.028, n, DARK, [0.02, 0.02, 0.02]);
      } else if (tier === 2) {
        for (const s of [-1, 1]) w.t(s * 0.075, 0.3, 0.2, s * 0.075, 0.3, 1.08, 0.034, 0.026, n, DARK, [0.02, 0.02, 0.02]);
        w.b(-0.24, 0.28, -0.06, 0.14, 0.18, 0.28, OLIVE);
      } else {
        // Triple rotary heavy gun + optic pod.
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * PI * 2;
          w.t(sin(a) * 0.065, 0.3 + cos(a) * 0.065, 0.2, sin(a) * 0.065, 0.3 + cos(a) * 0.065, 1.18, 0.032, 0.026, 6, DARK);
        }
        w.t(0, 0.3, 0.56, 0, 0.3, 0.64, 0.095, 0.095, 8, COPPER);
        w.t(0, 0.3, 1.02, 0, 0.3, 1.08, 0.095, 0.095, 8, IRON);
        w.b(0, 0.46, 0.06, 0.16, 0.12, 0.22, DARK);
        w.b(-0.27, 0.28, -0.04, 0.18, 0.22, 0.32, OLIVE);
        w.b(0.27, 0.28, -0.04, 0.18, 0.22, 0.32, OLIVE);
      }
      if (lod < 2) w.b(0, 0.41, 0.02, 0.08, 0.05, 0.12, RED);
      break;
    }

    case Up.FLAMER: {
      // Rear-facing flamethrower pointing -Z.
      const count = tier >= 3 ? 3 : 2;
      for (let i = 0; i < count; i++) {
        const x = (i - (count - 1) * 0.5) * 0.26;
        w.t(x, -0.1, 0.22, x, 0.26, 0.22, 0.09, 0.09, n, RED);
        if (lod < 2) w.t(x, 0.24, 0.22, x, 0.28, 0.22, 0.096, 0.07, 6, HAZARD);
      }
      w.b(0, 0.08, 0.04, 0.58 + tier * 0.1, 0.14, 0.14, IRON);
      const nozzles = tier === 1 ? 1 : 2;
      for (let i = 0; i < nozzles; i++) {
        const nx = nozzles === 1 ? 0 : (i === 0 ? -0.16 : 0.16);
        w.t(nx, 0.08, -0.02, nx, 0.12, -0.62 - tier * 0.08, 0.042, 0.032, n, IRON);
        w.t(nx, 0.12, -0.58 - tier * 0.08, nx, 0.12, -0.72 - tier * 0.08, 0.055, 0.068, 6, COPPER, DARK);
      }
      if (tier >= 2 && lod < 2) w.b(0, 0.22, -0.25, 0.48, 0.04, 0.34, STEEL);
      break;
    }

    case Up.HARPOON: {
      // Faces +Z on bumper, -Z on tail.
      w.b(0, 0.06, 0, 0.46 + tier * 0.06, 0.14, 0.38, IRON);
      // Winch drum with coiled brass/steel cable.
      w.t(-0.18, 0.16, -dir * 0.06, 0.18, 0.16, -dir * 0.06, 0.11 + tier * 0.015, 0.11 + tier * 0.015, n, COPPER);
      // Rail & barbed spear projecting outward.
      w.b(0, 0.26, dir * 0.28, 0.14, 0.1, 0.72 + tier * 0.1, STEEL);
      w.t(0, 0.28, dir * 0.04, 0, 0.28, dir * (0.86 + tier * 0.12), 0.025, 0.018, 6, BARE);
      w.t(0, 0.28, dir * (0.76 + tier * 0.12), 0, 0.28, dir * (1.06 + tier * 0.12), 0.065 + tier * 0.012, 0.008, 5, RED);
      if (tier >= 2) {
        for (const s of [-1, 1]) w.b(s * 0.16, 0.26, dir * 0.22, 0.04, 0.09, 0.62, HAZARD);
      }
      if (tier === 3 && lod < 2) {
        for (const s of [-1, 1]) w.t(s * 0.05, 0.28, dir * 0.88, s * 0.16, 0.28, dir * 0.7, 0.02, 0.006, 4, BARE);
      }
      break;
    }

    case Up.MINES: {
      // Mine chute rack loaded with disc mines.
      const yOff = mount === Mount.UNDER ? -0.14 : -0.18;
      const zOff = mount === Mount.UNDER ? -0.8 : -0.02;
      const wSpan = 0.56 + tier * 0.1;
      w.b(0, yOff, zOff, wSpan, 0.22, 0.48, IRON);
      w.b(0, yOff + 0.13, zOff, wSpan + 0.06, 0.04, 0.52, HAZARD);
      const discs = tier + 1;
      for (let i = 0; i < discs; i++) {
        const y = yOff - 0.06 + i * 0.065;
        w.t(0, y, zOff - 0.06, 0, y + 0.05, zOff - 0.06, 0.18, 0.17, n, OLIVE);
        if (lod === 0) w.t(0, y + 0.05, zOff - 0.06, 0, y + 0.068, zOff - 0.06, 0.05, 0.04, 6, RED);
      }
      break;
    }

    case Up.MORTAR: {
      // Bed-mounted tilted mortar tube(s).
      const tubes = tier;
      w.b(0, 0.04, 0, 0.54 + tier * 0.08, 0.08, 0.58, IRON);
      for (let i = 0; i < tubes; i++) {
        const x = (i - (tubes - 1) * 0.5) * 0.22;
        w.t(x, 0.08, -0.12, x, 0.78 + tier * 0.08, 0.34, 0.085, 0.082, n, OLIVE, DARK);
        if (lod < 2) {
          w.t(x, 0.75 + tier * 0.08, 0.32, x, 0.8 + tier * 0.08, 0.35, 0.098, 0.098, n, HAZARD);
          w.t(x - 0.14, 0.06, 0.22, x, 0.44, 0.12, 0.018, 0.018, 4, STEEL);
          w.t(x + 0.14, 0.06, 0.22, x, 0.44, 0.12, 0.018, 0.018, 4, STEEL);
        }
      }
      if (tier >= 2) w.b(0, 0.34, 0.28, 0.56, 0.38, 0.05, mix(OLIVE, IRON, 0.4));
      break;
    }

    case Up.SAWS: {
      // Outboard arm + circular spinning sawblade disc(s) on side `side`.
      const r = 0.34 + tier * 0.08;
      w.b(side * 0.28, 0.02, 0.05, 0.56, 0.11, 0.16, IRON);
      w.t(side * 0.5, 0.02, 0.05, side * 0.5, 0.12, 0.05, 0.11, 0.11, 8, COPPER);
      const blades = tier >= 3 ? 2 : 1;
      for (let b = 0; b < blades; b++) {
        const y = -0.02 + b * 0.1;
        w.t(side * 0.56, y, 0.05, side * 0.56, y + 0.035, 0.05, r, r, n + 2, BARE);
        if (lod < 2) {
          const teeth = lod === 0 ? 8 : 5;
          for (let i = 0; i < teeth; i++) {
            const a = (i / teeth) * PI * 2;
            w.t(side * 0.56 + cos(a) * (r * 0.85), y + 0.018, 0.05 + sin(a) * (r * 0.85), side * 0.56 + cos(a + 0.12) * (r + 0.09), y + 0.018, 0.05 + sin(a + 0.12) * (r + 0.09), 0.032, 0.008, 4, BARE);
          }
        }
      }
      if (tier >= 2) w.b(side * 0.42, 0.12, -0.08, 0.34, 0.06, 0.36, HAZARD);
      break;
    }

    case Up.LIGHTS: {
      // Bar of forward-facing spotlights.
      const count = tier * 2;
      const span = 0.4 + count * 0.18;
      w.b(0, 0.06, 0, span, 0.06, 0.08, IRON);
      for (const s of [-1, 1]) w.b(s * (span * 0.44), 0, 0, 0.05, 0.12, 0.07, IRON);
      for (let i = 0; i < count; i++) {
        const x = (i - (count - 1) * 0.5) * 0.22;
        w.t(x, 0.14, -0.06, x, 0.14, 0.07, 0.072, 0.086, n, DARK, LAMP);
      }
      if (tier === 3 && lod < 2) w.b(0, 0.24, 0.02, span, 0.035, 0.04, STEEL);
      break;
    }

    case Up.CRANE: {
      // Corner bed jib crane.
      const h = 1.05 + tier * 0.22;
      w.b(0, 0.06, 0, 0.32, 0.12, 0.32, IRON);
      w.t(0, 0.08, 0, 0, h, 0, 0.075, 0.065, n, HAZARD);
      w.t(0, h, 0, -side * 0.22, h + 0.32, -0.78 - tier * 0.14, 0.06, 0.048, 6, HAZARD);
      w.t(0, h * 0.52, 0, -side * 0.14, h + 0.16, -0.4, 0.032, 0.028, 5, BARE);
      if (lod < 2) {
        w.t(-side * 0.22, h + 0.32, -0.78 - tier * 0.14, -side * 0.22, h - 0.18, -0.78 - tier * 0.14, 0.014, 0.014, 4, DARK);
        w.b(-side * 0.22, h - 0.22, -0.78 - tier * 0.14, 0.08, 0.1, 0.08, BARE);
      }
      if (tier >= 2) w.b(0, h * 0.9, 0.2, 0.26, 0.22, 0.22, IRON);
      break;
    }

    case Up.MAGNET: {
      // Industrial scrap electromagnet coil drum.
      const r = 0.24 + tier * 0.06;
      w.b(0, 0.08, 0.08, 0.18, 0.36, 0.28, IRON);
      const out = mount === Mount.TAIL ? -0.18 : 0.18;
      w.t(0, 0.14, out * 0.2, 0, 0.14, out * 1.35, r, r * 0.95, n + 2, IRON, COPPER);
      if (lod < 2) {
        w.t(0, 0.14, out * 0.6, 0, 0.14, out * 1.15, r + 0.025, r + 0.025, n + 2, COPPER);
      }
      if (tier >= 2) w.b(0, 0.4, out * 0.6, r * 1.6, 0.06, 0.18, HAZARD);
      break;
    }

    case Up.RADAR: {
      // Roof mast + parabolic dish.
      const dr = 0.34 + tier * 0.1;
      w.t(0, 0, 0, 0, 0.32, 0, 0.065, 0.055, 6, IRON);
      w.t(0, 0.36, -0.06, 0, 0.46, 0.08, dr, dr * 0.28, n + 2, mix(CREAM, STEEL, 0.35), DARK);
      w.t(0, 0.42, 0.02, 0, 0.56, 0.36, 0.02, 0.014, 5, DARK, RED);
      if (tier >= 2) {
        w.b(0, 0.28, 0, 0.72, 0.05, 0.08, HAZARD);
      }
      if (tier === 3 && lod < 2) {
        w.t(-0.26, 0, -0.18, 0, 0.3, 0, 0.022, 0.022, 4, STEEL);
        w.t(0.26, 0, -0.18, 0, 0.3, 0, 0.022, 0.022, 4, STEEL);
        w.t(0, 0, 0.26, 0, 0.3, 0, 0.022, 0.022, 4, STEEL);
      }
      break;
    }

    case Up.PLATFORM: {
      // Steel roof deck + guardrail posts + rear ladder stub.
      const wSpan = 1.48 + tier * 0.08, dSpan = 1.18 + tier * 0.14;
      w.b(0, 0.08, -0.1, wSpan, 0.06, dSpan, IRON);
      for (const s of [-1, 1]) {
        w.b(s * (wSpan * 0.46), 0.02, -0.1, 0.06, 0.12, dSpan * 0.9, DARK);
        const railH = 0.24 + tier * 0.08;
        w.t(s * (wSpan * 0.48), 0.1, -0.1 - dSpan * 0.48, s * (wSpan * 0.48), 0.1 + railH, -0.1 - dSpan * 0.48, 0.024, 0.024, 5, STEEL);
        w.t(s * (wSpan * 0.48), 0.1, -0.1 + dSpan * 0.48, s * (wSpan * 0.48), 0.1 + railH, -0.1 + dSpan * 0.48, 0.024, 0.024, 5, STEEL);
        w.t(s * (wSpan * 0.48), 0.1 + railH, -0.1 - dSpan * 0.48, s * (wSpan * 0.48), 0.1 + railH, -0.1 + dSpan * 0.48, 0.024, 0.024, 5, tier === 3 ? HAZARD : STEEL);
      }
      if (tier >= 2 && lod < 2) {
        w.b(0, 0.22, -0.1 - dSpan * 0.48, wSpan * 0.8, 0.16, 0.05, OLIVE);
      }
      break;
    }

    case Up.BENCH: {
      // Field workbench with vise & tool chest.
      w.b(0, 0.36, 0, 0.62, 0.05, 0.42 + tier * 0.08, WOOD);
      for (const s of [-1, 1]) for (const k of [-1, 1]) w.b(s * 0.26, 0.18, k * 0.18, 0.05, 0.36, 0.05, IRON);
      w.b(-0.14, 0.48, -0.06, 0.28, 0.22 + tier * 0.05, 0.22, RED);
      w.b(0.2, 0.42, 0.1, 0.12, 0.09, 0.14, STEEL);
      if (tier >= 2 && lod < 2) {
        w.b(0, 0.66, -0.19, 0.6, 0.32, 0.03, IRON);
        w.b(0.18, 0.56, -0.15, 0.06, 0.16, 0.04, BARE);
      }
      if (tier === 3) w.t(0.24, 0.38, -0.18, 0.24, 0.92, -0.02, 0.02, 0.02, 5, LAMP);
      break;
    }

    case Up.BLADDER: {
      // Auxiliary strapped fuel bladder / jerrycan rack.
      const yOff = mount === Mount.UNDER ? -0.12 : 0.22;
      const sx = 0.56 + tier * 0.08, sy = 0.34 + tier * 0.06, sz = 0.58 + tier * 0.1;
      w.b(0, yOff, 0, sx, sy, sz, OLIVE);
      for (const s of [-1, 1]) w.b(s * (sx * 0.3), yOff, 0, 0.06, sy + 0.03, sz + 0.03, RUBBER);
      w.t(0.12, yOff + sy * 0.5, 0.08, 0.12, yOff + sy * 0.5 + 0.07, 0.08, 0.055, 0.048, 6, HAZARD);
      if (tier >= 2 && lod < 2) {
        w.b(0, yOff, -sz * 0.5 - 0.03, sx + 0.06, sy + 0.04, 0.04, IRON);
        w.b(0, yOff, sz * 0.5 + 0.03, sx + 0.06, sy + 0.04, 0.04, IRON);
      }
      break;
    }

    case Up.SMOKE: {
      // Bank of angled smoke grenade discharger tubes.
      const tubes = tier === 1 ? 3 : tier === 2 ? 4 : 6;
      const fDir = mount === Mount.ROOF_F ? 1 : 0;
      w.b(0, 0.06, 0, fDir ? 0.44 : 0.12, 0.08, fDir ? 0.18 : 0.42, IRON);
      for (let i = 0; i < tubes; i++) {
        const u = (i - (tubes - 1) * 0.5) * 0.095;
        const ax = fDir ? u : side * 0.05, az = fDir ? 0.04 : u;
        const bx = fDir ? u * 1.4 : side * 0.24, bz = fDir ? 0.22 : u * 1.3;
        w.t(ax, 0.08, az, bx, 0.28 + (i & 1) * 0.04, bz, 0.032, 0.03, 6, OLIVE, DARK);
      }
      break;
    }

    case Up.DASHCAM: {
      // Rugged camera pod(s).
      const pods = tier;
      for (let i = 0; i < pods; i++) {
        const x = (i - (pods - 1) * 0.5) * 0.18;
        w.t(x, 0, 0, x, 0.14, 0, 0.018, 0.018, 5, DARK);
        w.b(x, 0.16, 0.03, 0.11, 0.08, 0.14, IRON);
        w.t(x, 0.16, 0.09, x, 0.16, 0.13, 0.03, 0.028, 6, GLASS, DARK);
        if (lod === 0) w.b(x + 0.04, 0.185, 0.1, 0.018, 0.018, 0.015, [0.15, 0.9, 0.3]);
      }
      break;
    }

    case Up.TURBO: {
      // Side snail turbo housing, intercooler pipe & vertical exhaust stack(s).
      const x = side * 0.11;
      w.t(x, 0.1, 0.55, x + side * 0.06, 0.1, 0.55, 0.13 + tier * 0.025, 0.12 + tier * 0.02, n, BARE, DARK);
      w.t(x, 0.12, 0.45, x, 0.14, -0.5, 0.055, 0.055, 6, COPPER);
      const stacks = tier >= 3 ? 2 : 1;
      for (let i = 0; i < stacks; i++) {
        const sz = -0.78 - i * 0.2;
        w.t(x, 0.08, sz, x + side * 0.08, 1.18 + tier * 0.12, sz, 0.048 + tier * 0.008, 0.052 + tier * 0.008, n, BARE, DARK);
        if (lod < 2) w.t(x + side * 0.08, 1.18 + tier * 0.12, sz, x + side * 0.15, 1.24 + tier * 0.12, sz - 0.05, 0.052, 0.044, 6, IRON, DARK);
      }
      break;
    }

    case Up.RADIATOR: {
      // Oversized finned radiator core & twin fans.
      const wide = 0.62 + tier * 0.14, tall = 0.44 + tier * 0.08;
      w.b(0, 0.16, 0.08, wide, tall, 0.14, BARE);
      w.b(0, 0.16, 0.14, wide * 0.88, tall * 0.84, 0.04, DARK);
      const fans = tier >= 2 ? 2 : 1;
      for (let i = 0; i < fans; i++) {
        const fx = fans === 1 ? 0 : (i === 0 ? -wide * 0.22 : wide * 0.22);
        w.t(fx, 0.16, 0.14, fx, 0.16, 0.19, 0.14 + tier * 0.015, 0.14 + tier * 0.015, n, IRON, COPPER);
      }
      if (tier === 3 && lod < 2) w.b(0, 0.16 + tall * 0.52, 0.08, wide + 0.08, 0.06, 0.18, HAZARD);
      break;
    }

    case Up.CLUTCH: {
      // Underbody heavy bellhousing armour & cooling fins.
      w.b(0, -0.04, 0.55, 0.58 + tier * 0.1, 0.18, 0.72 + tier * 0.12, tierCol);
      const fins = tier + 2;
      for (let i = 0; i < fins; i++) {
        const x = (i - (fins - 1) * 0.5) * 0.12;
        w.b(x, -0.14, 0.55, 0.03, 0.06, 0.68, COPPER);
      }
      break;
    }

    case Up.TYRES: {
      // Off-road suspension lift shackles, bright coil sleeves & underslung spare mud tyre.
      w.t(0, -0.06, -0.95, 0, -0.22, -0.95, 0.36 + tier * 0.04, 0.36 + tier * 0.04, n + 2, RUBBER);
      w.t(0, -0.05, -0.95, 0, -0.23, -0.95, 0.17, 0.17, 8, IRON);
      for (const s of [-1, 1]) {
        w.b(s * 0.58, 0.08, 1.5, 0.09, 0.24, 0.09, HAZARD);
        w.b(s * 0.58, 0.06, -1.45, 0.09, 0.22, 0.09, HAZARD);
      }
      break;
    }

    case Up.BANK: {
      // High-voltage battery capacitor bank.
      const cells = tier;
      const yOff = mount === Mount.UNDER ? -0.14 : 0.18;
      for (let i = 0; i < cells; i++) {
        const x = (i - (cells - 1) * 0.5) * 0.28;
        w.b(x, yOff, 0, 0.24, 0.34, 0.42, DARK);
        w.b(x, yOff + 0.18, 0, 0.2, 0.04, 0.36, [0.2, 0.72, 0.92]);
        if (lod < 2) w.b(x, yOff + 0.21, 0.1, 0.12, 0.03, 0.08, COPPER);
      }
      break;
    }

    case Up.SOLAR: {
      // Roof-mounted photovoltaic solar panel array.
      const panels = tier;
      for (let i = 0; i < panels; i++) {
        const x = (i - (panels - 1) * 0.5) * 0.58;
        w.b(x, 0.06, 0, 0.52, 0.045, 0.82, BARE);
        w.b(x, 0.088, 0, 0.46, 0.015, 0.76, SOLAR);
        if (lod === 0) {
          for (const g of [-0.22, 0, 0.22]) w.b(x, 0.098, g, 0.46, 0.008, 0.014, BARE);
        }
      }
      w.b(0, 0.02, 0, 0.52 * panels, 0.04, 0.12, IRON);
      break;
    }
  }
}

/** Body kit shell around the pickup bed/roof (`Body.VAN`, `Body.BUS`, `Body.ICE_CREAM`). */
function emitBodyKit(w: PartWriter, body: number, paint: V, lod: 0 | 1 | 2): void {
  if (body === Body.PICKUP) return;
  w.at(0, 0, 0, 1, 1);
  const darkPaint = mul(paint, 0.65);

  if (body === Body.VAN) {
    // Boxy cargo topper enclosing the bed (-2.62 .. -0.88).
    w.b(0, 1.48, -1.76, 1.72, 0.74, 1.72, paint);
    w.b(0, 1.88, -1.76, 1.64, 0.08, 1.68, mix(paint, CREAM, 0.15));
    // Rear double doors seam & handle bar.
    w.b(0, 1.46, -2.63, 0.03, 0.7, 0.03, DARK);
    w.b(-0.1, 1.38, -2.64, 0.05, 0.12, 0.03, BARE);
    w.b(0.1, 1.38, -2.64, 0.05, 0.12, 0.03, BARE);
    if (lod < 2) {
      for (const s of [-1, 1]) {
        w.b(s * 0.87, 1.5, -1.76, 0.025, 0.44, 1.25, darkPaint);
        w.b(s * 0.68, 1.94, -1.76, 0.05, 0.05, 1.45, IRON);
      }
    }
  } else if (body === Body.BUS) {
    // Extended minibus canopy stretching past the cab with side windows & AC pods.
    w.b(0, 1.58, -1.68, 1.76, 0.92, 1.94, paint);
    w.b(0, 2.08, -1.25, 1.62, 0.14, 2.86, mix(paint, CREAM, 0.25));
    // Side window strips.
    for (const s of [-1, 1]) {
      const panes = lod === 0 ? 3 : 2;
      for (let i = 0; i < panes; i++) {
        const z = -1.1 - i * (1.3 / panes);
        w.b(s * 0.89, 1.64, z, 0.03, 0.42, 0.4, GLASS);
      }
      w.b(s * 0.89, 1.28, -1.68, 0.03, 0.07, 1.92, HAZARD);
    }
    w.b(0, 1.64, -2.66, 1.24, 0.44, 0.04, GLASS);
    if (lod < 2) {
      w.b(0, 2.2, -1.2, 0.72, 0.14, 0.56, CREAM);
      w.b(0, 2.2, -2.05, 0.54, 0.12, 0.44, BARE);
    }
  } else if (body === Body.ICE_CREAM) {
    // Pastel cream & mint box body, serving awning, rooftop giant swirled cone.
    w.b(0, 1.56, -1.76, 1.78, 0.94, 1.78, CREAM);
    w.b(0, 1.24, -1.76, 1.82, 0.28, 1.82, MINT);
    w.b(0, 2.06, -1.76, 1.82, 0.12, 1.84, PINK);
    // Serving window & striped awning flap on right side (+X).
    w.b(0.9, 1.62, -1.76, 0.04, 0.52, 1.08, DARK);
    w.zb(1.12, 1.86, -1.76, 0.56, 0.045, 1.18, -0.35, PINK);
    if (lod < 2) {
      for (const z of [-2.12, -1.76, -1.4]) w.zb(1.12, 1.88, z, 0.56, 0.025, 0.18, -0.35, CREAM);
      // Small PA speaker horn.
      w.t(0.56, 2.1, -0.95, 0.68, 2.22, -0.65, 0.04, 0.11, 6, BARE, DARK);
    }
    // Giant rooftop cone sign.
    const coneSegs = segs(lod, 8, 6, 5);
    w.t(0, 2.12, -1.55, 0, 2.66, -1.55, 0.06, 0.26, coneSegs, [0.76, 0.54, 0.28]);
    w.t(0, 2.62, -1.55, 0, 2.94, -1.55, 0.28, 0.18, coneSegs, PINK);
    w.t(0, 2.9, -1.55, 0, 3.12, -1.55, 0.19, 0.05, coneSegs, CREAM);
  }
}

/** Dashboard bobblehead (`Look.TOY`, 0..5). Skipped at far LOD. */
function emitToy(w: PartWriter, toy: number, lod: 0 | 1 | 2): void {
  if (!toy || lod >= 2) return;
  w.at(0.1, 1.16, 0.72, 1, 1);
  w.t(0, 0, 0, 0, 0.02, 0, 0.045, 0.045, 6, DARK);
  w.t(0, 0.02, 0, 0, 0.065, 0, 0.01, 0.01, 4, BARE);
  switch (toy) {
    case 1: // Bot head
      w.b(0, 0.11, 0, 0.095, 0.095, 0.095, STEEL);
      w.b(0, 0.115, 0.05, 0.065, 0.028, 0.01, [0.25, 0.9, 0.85]);
      break;
    case 2: // Mini skull
      w.b(0, 0.11, 0, 0.085, 0.09, 0.09, BONE);
      w.b(-0.02, 0.115, 0.046, 0.02, 0.02, 0.01, DARK);
      w.b(0.02, 0.115, 0.046, 0.02, 0.02, 0.01, DARK);
      break;
    case 3: // Rubber duck
      w.b(0, 0.085, -0.01, 0.085, 0.065, 0.11, DUCK);
      w.b(0, 0.145, 0.02, 0.065, 0.065, 0.065, DUCK);
      w.b(0, 0.135, 0.065, 0.035, 0.018, 0.035, [0.9, 0.45, 0.1]);
      break;
    case 4: // Oil can
      w.t(0, 0.06, 0, 0, 0.14, 0, 0.042, 0.038, 6, RED);
      w.t(0, 0.14, 0, 0.02, 0.19, 0.02, 0.014, 0.006, 4, BRASS);
      break;
    case 5: // Lucky cactus
      w.t(0, 0.06, 0, 0, 0.11, 0, 0.04, 0.048, 6, RUST);
      w.t(0, 0.11, 0, 0, 0.21, 0, 0.028, 0.024, 6, CACTUS);
      w.t(0.02, 0.15, 0, 0.05, 0.18, 0, 0.014, 0.012, 5, CACTUS);
      break;
  }
}

/** Front grille/bumper trophy (`Look.TROPHY`, 0..3). */
function emitTrophy(w: PartWriter, trophy: number, lod: 0 | 1 | 2): void {
  if (!trophy) return;
  w.at(0, 0.96, 2.54, 1, 1);
  const n = segs(lod, 6, 5, 4);
  switch (trophy) {
    case 1: // Bull horns
      w.b(0, 0.02, 0, 0.16, 0.12, 0.12, BONE);
      for (const s of [-1, 1]) {
        w.t(s * 0.07, 0.04, 0, s * 0.32, 0.12, 0.04, 0.045, 0.03, n, BONE);
        w.t(s * 0.32, 0.12, 0.04, s * 0.52, 0.32, 0.16, 0.03, 0.009, n, BONE);
      }
      break;
    case 2: // Skull crest
      w.b(0, 0.06, 0.04, 0.26, 0.28, 0.24, BONE);
      w.b(0, 0.18, 0.02, 0.3, 0.12, 0.26, OLIVE);
      if (lod < 2) {
        w.b(-0.06, 0.06, 0.16, 0.06, 0.06, 0.03, DARK);
        w.b(0.06, 0.06, 0.16, 0.06, 0.06, 0.03, DARK);
      }
      break;
    case 3: // Saw/cog hood ornament
      w.t(-0.02, 0.14, 0.02, 0.02, 0.14, 0.02, 0.2, 0.2, n + 2, BARE);
      if (lod < 2) {
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * PI * 2;
          w.b(0, 0.14 + sin(a) * 0.21, 0.02 + cos(a) * 0.21, 0.04, 0.055, 0.055, RUST);
        }
      }
      break;
  }
}

/** Build a single standalone upgrade part VertexData (useful for previews/icons). */
export function buildPartGeometry(up: number, tier: number, mount: number, lod: number, physicsSpace = false): VertexData {
  const f = new Forge();
  if (up > 0 && mount >= 0 && mount < MOUNTS) {
    emitUpgrade(new PartWriter(f), up, clampTier(tier), mount, clampLod(lod));
  }
  return finishForge(f, physicsSpace);
}

/**
 * Merge all fitted upgrades, body kit shell, bobblehead and bumper trophy into ONE VertexData.
 * Vertices are scaled by `TRUCK_SCALE`. When `physicsSpace` is true, `MODEL_Y` and `MODEL_Z`
 * offsets are baked in; when false (default), coordinates match `pickup.ts` (`pickup.root` space,
 * since `pickup.root` already sits at `(0, MODEL_Y, MODEL_Z)`).
 */
export function buildRigGeometry(
  kit: ArrayLike<number>,
  looks: ArrayLike<number>,
  lod: number,
  physicsSpace = false,
  skip?: (up: number, mount: number) => boolean,
): VertexData {
  const f = new Forge();
  const w = new PartWriter(f);
  const L = clampLod(lod);

  for (let m = 0; m < MOUNTS; m++) {
    const byte = kit[m] ?? 0;
    const up = byte & 63;
    if (!up) continue;
    if (skip && skip(up, m)) continue;
    emitUpgrade(w, up, clampTier(byte >> 6), m, L);
  }

  const paintIdx = (looks[Look.PAINT] ?? 0) % PAINT_SWATCHES.length;
  const body = looks[Look.BODY] ?? Body.PICKUP;
  emitBodyKit(w, body, PAINT_SWATCHES[paintIdx], L);
  emitToy(w, looks[Look.TOY] ?? 0, L);
  emitTrophy(w, looks[Look.TROPHY] ?? 0, L);

  return finishForge(f, physicsSpace);
}

function finishForge(f: Forge, physicsSpace: boolean): VertexData {
  const v = new VertexData();
  const verts = f.p.length / 3;
  if (!verts) {
    v.positions = []; v.normals = []; v.colors = []; v.indices = [];
    return v;
  }
  const K = TRUCK_SCALE;
  const oy = physicsSpace ? MODEL_Y : 0;
  const oz = physicsSpace ? MODEL_Z : 0;
  const pos = new Float32Array(f.p.length);
  for (let i = 0; i < f.p.length; i += 3) {
    pos[i] = f.p[i] * K;
    pos[i + 1] = f.p[i + 1] * K + oy;
    pos[i + 2] = f.p[i + 2] * K + oz;
  }
  const idx = verts > 65535 ? new Uint32Array(verts) : new Uint16Array(verts);
  for (let i = 0; i < verts; i++) idx[i] = i;
  v.positions = pos;
  v.normals = new Float32Array(f.n);
  v.colors = new Float32Array(f.c);
  v.indices = idx;
  return v;
}
