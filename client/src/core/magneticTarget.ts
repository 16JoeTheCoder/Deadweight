import type { Mesh, PhysicsBody } from '@babylonjs/core';
import type { MagneticTargetType } from '@shared/contracts';

/** Havok collision layers. */
export const Layer = { WORLD: 1, ENTITY: 2, PROP: 4, DEBRIS: 8, FLIGHT: 16 } as const;

/** Anything the magnetics system can grab: plates, limbs, props, dropped weapons. */
export interface IMagneticTarget {
  readonly id: string;
  readonly type: MagneticTargetType;
  readonly mass: number;
  readonly radius: number;
  readonly mesh: Mesh;
  /** Entity the item came from (limbs/plates), else null. */
  readonly ownerId: string | null;
  /** Non-null only while the item is loose in the world. */
  readonly body: PhysicsBody | null;
  /** True while a magnet is driving it. */
  held: boolean;
}

/** Switch between normal loose physics and magnet-driven flight (passes through entities). */
export function setFlight(target: IMagneticTarget, on: boolean, gravity = 1): void {
  const shape = target.body?.shape;
  if (!shape) return;
  const rest = target.type === 'PROP' || target.type === 'WEAPON' ? Layer.PROP : Layer.DEBRIS;
  shape.filterMembershipMask = on ? Layer.FLIGHT : rest;
  shape.filterCollideMask = on ? Layer.WORLD | Layer.PROP : looseCollideMask(rest);
  target.body!.setGravityFactor(on ? gravity : 1);
  target.held = on;
}

export function looseCollideMask(membership: number): number {
  const base = Layer.WORLD | Layer.PROP | Layer.DEBRIS | Layer.FLIGHT;
  // Debris must not shove capsules around; props and weapons are solid.
  return membership === Layer.PROP ? base | Layer.ENTITY : base;
}
