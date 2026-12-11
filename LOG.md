# Log

## M1
- Contracts: `shared/{contracts,GameModeConfig,limbs,index}.ts`; `@shared/*` alias in both tsconfigs and Vite configs. `as const` objects, not enums (client `erasableSyntaxOnly`).
- Core: WebGPU with WebGL2 fallback (`?webgl`), 120 Hz fixed loop stepping Havok manually, arena, pooled FX/decals.
- Chassis: one `CombatEntity` + `ModularChassis`; parts detach unparented at unit scale into a 48-slot FIFO; severing an arm also sheds its plate.
- Magnetics: Tap/Hold F, impacts by swept-segment test (magnet-driven items pass through capsules), idle hold costs no energy.
- Interpretations: "enemy-hit interruption" = owner taking damage cancels the hold. Armor plates soak the whole hit. Added V kick, G drop, H take-hit.
- Camera/input/rifle/harness: head-mounted FPS + TPS boom, `window.__DW__`.
- Removed Vite template assets.
- Status: client `tsc` and `build` pass, server `tsc` passes. Smoke-tested via `__DW__` on WebGPU and WebGL2, no console errors. Not tested by hand: mouse look, WASD feel, frame rate. Instant-kill tap and the debris cap (4 chassis peak at 44 parts) not exercised.
