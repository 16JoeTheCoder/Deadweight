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

## Slice 1 (movement feel — builder A `motor`)
- Added `client/src/movement/PlayerMotor.ts`: single velocity owner per `CombatEntity` (walk, sprint, rising-edge jump buffer, coyote time, momentum-preserving air control, slope-aware momentum slide with 5-ray ceiling check + anti-softlock crawl, 4-ray vertical wall-run with tangent lock + reduced gravity + timeout, wall-jump with same-wall normal lockout, peak-fall landing detection, limb debuff compliance).
- Extended `client/src/core/World.ts` with `WorldHit` and `raycastWorld(from, to, collideWith = Layer.WORLD)`; reused one `PhysicsRaycastResult`.
- Updated `client/src/chassis/CombatEntity.ts` to own `PlayerMotor`, expose live `motion` getter and `height`/`setHeight`, route knockback/stun through `motor.addImpulse` and respawn through `motor.reset`, and preserve slide height in `refresh()`.
- Updated `client/src/camera/PlayerInput.ts` (`slide` on `ControlLeft`/`KeyC`, `ShiftRight` sprint, input-element key guard), `client/src/sandbox/DebugHarness.ts` (`__DW__.motion()`), and `client/src/main.ts` (live `state  speed m/s` HUD line).
- Added `decision.md` documenting mid-build decisions (notably double downhill slide accel from Havok + `slide.steer`).
- Verified: `cd client && npx tsc --noEmit && npm run build` passes (0 errors). Headless Chromium (`?webgl`, SwiftShader, playwright-core in scratch dir outside repo) passed with 0 console/page errors: CPU `0.0633 ms`/fixed step median (`0.055–0.2792 ms`), walk `5.0`, sprint `8.0`, slide `9.7` (Ctrl & C), slide-jump keeps `9.7`, jump apex `+1.35 m` / `landSpeed 6.5`, coyote time `fired: true` (`vy 6.85`), jump buffer `fired: true`, low-bar slide lock & stop/crawl escape, 20° ramp downhill slide `9.75 -> 12.59 m/s`, arena wall-run (`wallSide +1`, `9.01 m/s`, `1.86 s` timeout), parallel course walls cross-wall-jump (`+1 -> -1`, `+1.54 m` climb, `12.04 m/s`), limp `2.5` / crawl `1.4`, kick knockback `+1.4 m`, real-time sprint/slide loop.
- Not tested by hand: human feel/mouse-look playtest, WebGPU runtime in headless Linux, pointer-lock mousemove deltas.
