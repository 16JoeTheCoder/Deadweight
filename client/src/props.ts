// Things in a level that only the renderer draws: cameras on their poles, and the frame that holds a spare body.
import { makeBuilder } from '@shared/build';
import type { Brush, Level } from '@shared/collide';

export function propsOf(level: Level): Brush[] {
  const { brushes, deco } = makeBuilder();
  for (const c of level.cameras ?? []) {
    const s = Math.sin(c.yaw), k = Math.cos(c.yaw);
    deco('metal', c.x - s * 0.24, c.y - 0.07, c.z - k * 0.24, 0.16, 0.14, 0.34, { yaw: c.yaw, tint: 0.1 });
    deco('metal', c.x - s * 0.06, c.y - 0.04, c.z - k * 0.06, 0.1, 0.08, 0.06, { yaw: c.yaw, tint: -0.3 });
  }
  for (const c of level.chassis ?? []) {
    const s = Math.sin(c.yaw), k = Math.cos(c.yaw), at = (x: number, y: number, z: number, w: number, h: number, d: number, tint: number) => deco('metal', c.x + x * k + z * s, c.y + y, c.z + z * k - x * s, w, h, d, { yaw: c.yaw, tint });
    at(0, 0, -0.25, 1, 0.08, 0.7, -0.1); at(-0.42, 0, -0.45, 0.08, 2, 0.08, -0.1); at(0.42, 0, -0.45, 0.08, 2, 0.08, -0.1); at(0, 1.92, -0.45, 0.92, 0.08, 0.08, -0.1);
    // The body: legs, chest, arms, and an empty collar.
    at(-0.11, 0.08, -0.25, 0.14, 0.85, 0.16, 0.1); at(0.11, 0.08, -0.25, 0.14, 0.85, 0.16, 0.1); at(0, 0.93, -0.25, 0.4, 0.55, 0.24, 0.15); at(-0.27, 0.75, -0.25, 0.11, 0.68, 0.13, 0.05); at(0.27, 0.75, -0.25, 0.11, 0.68, 0.13, 0.05); at(0, 1.48, -0.25, 0.13, 0.05, 0.13, -0.35);
  }
  return brushes;
}
