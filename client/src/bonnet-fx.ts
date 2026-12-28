// Slice 17 Stages 2 & 4: Per-fault warning particles (white cooling steam, black oil smoke,
// under-dash electrical sparks, exhaust backfire flames) and welder orange-white shock cage arcs.
// Zero per-frame allocations; uses existing Effects pool.
import { Fault } from '@shared/fault-kinds';
import { TRUCK_SCALE, onTruck } from '@shared/truck';
import { Cell, type Effects } from './fx';

const pt = { x: 0, y: 0, z: 0 };

/**
 * Emit distinct visual warnings before a fault lands (Stage 2 item 6):
 * - Cooling / hose: billowing white steam from radiator grille
 * - Oil / sump: thick black-grey smoke from under the bonnet
 * - Electrics: sharp orange-white sparks under the cab dash
 * - Engine / backfire / stall: dark soot & exhaust sputter puffs
 */
export function emitFaultWarningFx(
  fx: Effects,
  s: ArrayLike<number>,
  axes: Float64Array,
  fault: number,
  warn: number,
  left: number,
  clock: number,
): void {
  if (!fault) return;
  const K = TRUCK_SCALE;
  const active = warn <= 0 && left > 0;

  if (fault === Fault.HOSE || (fault === Fault.ENGINE && warn > 0)) {
    // White cooling steam rising from the front radiator / bonnet seam.
    onTruck(s, axes, (Math.sin(clock * 13) * 0.4) * K, 0.72 * K, 1.95 * K, pt);
    fx.spawn(
      Cell.SMOKE, false, pt.x, pt.y, pt.z,
      s[7] * 0.25 + Math.sin(clock * 9) * 0.4, 1.8 + Math.random() * 0.8, s[9] * 0.25 + Math.cos(clock * 7) * 0.4,
      active ? 0.85 : 0.58, 1.1, 0.75, 0.92, 0.94, 0.96, 0.45, -0.4, 1.2,
    );
  } else if (fault === Fault.OIL) {
    // Black-grey oil smoke drifting from the engine bay / undercarriage.
    onTruck(s, axes, (Math.cos(clock * 11) * 0.35) * K, 0.58 * K, 1.65 * K, pt);
    fx.spawn(
      Cell.SMOKE, false, pt.x, pt.y, pt.z,
      s[7] * 0.2, 1.35 + Math.random() * 0.6, s[9] * 0.2,
      active ? 0.92 : 0.65, 1.2, 0.88, 0.14, 0.13, 0.12, 0.55, -0.25, 1.2,
    );
  } else if (fault === Fault.ELECTRICS) {
    // Sharp welder-orange/white sparks snapping under the cab dash.
    onTruck(s, axes, -0.3 * K, 0.95 * K, 0.65 * K, pt);
    for (let i = 0; i < (active ? 3 : 2); i++) {
      fx.spawn(
        Cell.STREAK, true, pt.x + (Math.random() - 0.5) * 0.25, pt.y, pt.z + (Math.random() - 0.5) * 0.2,
        (Math.random() - 0.5) * 2.2, 0.6 + Math.random() * 1.4, (Math.random() - 0.5) * 2.2,
        0.12, 0.2, 0.22, 1.0, 0.78, 0.38, 0.95, 5, 1, 1,
      );
    }
  } else if (fault === Fault.BACKFIRE || fault === Fault.STALL || fault === Fault.CLUTCH) {
    // Sooty sputter / exhaust puff from the tailpipe.
    onTruck(s, axes, 0.68 * K, 0.28 * K, -2.55 * K, pt);
    fx.spawn(
      Cell.SMOKE, false, pt.x, pt.y, pt.z,
      -axes[6] * 3.5, 0.45, -axes[8] * 3.5,
      0.38, 0.8, 0.45, 0.26, 0.24, 0.22, 0.5, -0.2, 2.0,
    );
  }
}

/** Emit a welder orange-white exhaust backfire flash & sparks at the tailpipe. */
export function emitBackfireFx(fx: Effects, s: ArrayLike<number>, axes: Float64Array): void {
  const K = TRUCK_SCALE;
  onTruck(s, axes, 0.68 * K, 0.28 * K, -2.62 * K, pt);
  fx.spawn(Cell.GLOW, true, pt.x, pt.y, pt.z, -axes[6] * 5, 0.3, -axes[8] * 5, 0.62, 0.6, 0.16, 1.0, 0.62, 0.2, 0.95);
  for (let i = 0; i < 6; i++) {
    fx.spawn(
      Cell.STREAK, true, pt.x, pt.y, pt.z,
      -axes[6] * (5 + Math.random() * 5) + (Math.random() - 0.5) * 2,
      0.4 + Math.random() * 1.6,
      -axes[8] * (5 + Math.random() * 5) + (Math.random() - 0.5) * 2,
      0.14, 0.2, 0.26, 1.0, 0.76, 0.34, 0.95, 4, 1.5, 1,
    );
  }
}

/**
 * Emit short welder orange-white electric arcs bursting outward from the Shock Cage around the cab
 * when fired (Stage 4 item 13 — no neon blue/purple look, strictly hot welder orange-white).
 */
export function emitShockCageBurstFx(fx: Effects, s: ArrayLike<number>, axes: Float64Array): void {
  const K = TRUCK_SCALE;
  const ring = [
    [-0.95, 1.15, 0.55], [0.95, 1.15, 0.55], [-0.95, 1.15, -0.55], [0.95, 1.15, -0.55],
    [0, 1.48, 0.35], [0, 1.48, -0.45], [-0.95, 0.85, -1.6], [0.95, 0.85, -1.6],
  ];
  for (let i = 0; i < ring.length; i++) {
    const [lx, ly, lz] = ring[i];
    onTruck(s, axes, lx * K, ly * K, lz * K, pt);
    fx.spawn(Cell.GLOW, true, pt.x, pt.y, pt.z, 0, 0.3, 0, 0.52, 0.4, 0.14, 1.0, 0.82, 0.48, 0.95);
    for (let k = 0; k < 3; k++) {
      const ox = lx === 0 ? (Math.random() - 0.5) * 2 : Math.sign(lx);
      const vx = (axes[0] * ox + (Math.random() - 0.5) * 0.6) * (4 + Math.random() * 4);
      const vz = (axes[2] * ox + (Math.random() - 0.5) * 0.6) * (4 + Math.random() * 4);
      fx.spawn(Cell.STREAK, true, pt.x, pt.y, pt.z, vx, 0.8 + Math.random() * 2.2, vz, 0.15, 0.2, 0.25, 1.0, 0.86, 0.52, 0.95, 3, 1.2, 1);
    }
  }
}
