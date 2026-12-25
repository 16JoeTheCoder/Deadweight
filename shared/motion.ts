// Read-only view of the player's motion, published by PlayerMotor each fixed step.
// Camera, HUD and dev panel read it; only PlayerMotor writes it.
export type MoveState = 'GROUND' | 'AIR' | 'SLIDE' | 'WALLRUN';

export interface MotionSnapshot {
  state: MoveState;
  /** Horizontal speed, m/s. */
  speed: number;
  /** Vertical velocity, m/s (up positive). */
  vy: number;
  grounded: boolean;
  /** Wall side while WALLRUN, relative to facing: -1 left, +1 right, 0 none. */
  wallSide: -1 | 0 | 1;
  /** Seconds since the last landing; reset to 0 on touchdown. */
  sinceLand: number;
  /** Downward speed at the last landing (m/s, positive). */
  landSpeed: number;
  /** Seconds since the last jump or wall-jump. */
  sinceJump: number;
}

export const IDLE_MOTION: MotionSnapshot = {
  state: 'GROUND', speed: 0, vy: 0, grounded: true, wallSide: 0, sinceLand: 99, landSpeed: 0, sinceJump: 99,
};
