// What can go wrong with the truck by itself. Only numbers: the machine (truck.ts), its rules (faults.ts) and the screen all read them.
export const Fault = { NONE: 0, BACKFIRE: 1, STALL: 2, BONNET: 3, HORN: 4, GEARBOX: 5, ELECTRICS: 6, THROTTLE: 7, WOBBLE: 8, ENGINE: 9, HOSE: 10, OIL: 11, CLUTCH: 12, TYRE: 13, LOOSE_PART: 14 } as const;
export const FAULTS = 15;
/** Seconds each lasts if nobody does anything about it. */
export const FAULT_SECS = [0, 5, 1.5, 90, 45, 8, 14, 7, 40, 1.5, 1.5, 1.5, 1.5, 1.5, 1.5] as const;
/** Blows it takes to put right (0: nothing a hand can do; it passes, or the damage is mended as any other). */
export const FAULT_BLOWS = [0, 0, 0, 1, 2, 3, 2, 1, 1, 0, 0, 0, 0, 0, 0] as const;
/** The engine stutters while these announce themselves. */
export const FAULT_ROUGH = [0, 1, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0] as const;
