// Limb-loss rules as a pure function so client and server agree.
import { LimbBit } from './contracts';
import type { GameModeConfig } from './GameModeConfig';

export interface Debuffs {
  armCount: number;
  legCount: number;
  dead: boolean;
  slowReload: boolean;
  reloadMultiplier: number;
  weaponsDisabled: boolean;
  speedMultiplier: number;
  forcedProne: boolean;
  canKick: boolean;
}

export function deriveDebuffs(attachedMask: number, config: GameModeConfig): Debuffs {
  const has = (bit: number) => (attachedMask & bit) !== 0;
  const armCount = Number(has(LimbBit.ARM_L)) + Number(has(LimbBit.ARM_R));
  const legCount = Number(has(LimbBit.LEG_L)) + Number(has(LimbBit.LEG_R));
  return {
    armCount,
    legCount,
    dead: !has(LimbBit.HEAD),
    slowReload: armCount === 1,
    reloadMultiplier: armCount === 1 ? config.debuffs.oneArmReloadMultiplier : 1,
    weaponsDisabled: armCount === 0,
    speedMultiplier: legCount === 1 ? config.debuffs.oneLegSpeedMultiplier : 1,
    forcedProne: legCount === 0,
    canKick: legCount > 0,
  };
}
