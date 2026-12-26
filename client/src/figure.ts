// A machine as a flat figure of blocks: whole, hurt or missing parts at a glance. The HUD, the truck and the squad list all use it.
import { LIMB_NAMES } from '@shared/contracts';

export const SHAPES: Record<string, string> = {
  HEAD: 'M24 2h10v13H24z', TORSO: 'M19 17h20v32H19z', ARM_L: 'M10 18h7v32h-7z', ARM_R: 'M41 18h7v32h-7z', LEG_L: 'M19 51h9v45h-9z', LEG_R: 'M30 51h9v45h-9z',
  PLATE_SH_L: 'M8 16h10v9H8z', PLATE_SH_R: 'M40 16h10v9H40z', PLATE_CHEST: 'M21 20h16v15H21z', PLATE_BACK: 'M22 37h14v5H22z', PLATE_ARM_L: 'M9 34h9v11H9z', PLATE_ARM_R: 'M40 34h9v11h-9z',
};
export const figure = (cls = ''): string => `<svg class="figure ${cls}" viewBox="4 0 50 98" aria-hidden="true">${LIMB_NAMES.map((n) => `<path data-part="${n}" d="${SHAPES[n]}" fill="${n.startsWith('PLATE') ? '#b08a4e' : '#f0e2c4'}" stroke="#2a1f12"/>`).join('')}</svg>`;

