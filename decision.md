# Slice 1 Decisions (movement feel)

Decisions made during Slice 1 (`@motor`) that affect how the game feels or behaves. Tune any of the numbers live in the dev panel (`` ` ``).

## Movement & feel
- **Single velocity owner (`PlayerMotor`)**: One `PlayerMotor` instance owned by each `CombatEntity` drives walk, sprint, jump, air control, slide, wall-run, wall-jump, and landing detection at 120 Hz. Knockback (`applyDamage`/`kick`) and respawn zeroing route through `motor.addImpulse(v, stunSeconds)` and `motor.reset()`. `entity.motion` is a getter returning the motor's live `MotionSnapshot`.
- **Jump buffer & coyote time**: `jumpBuffer` triggers on the rising edge of `Space` so holding Space doesn't endlessly pogo. Leaving a ledge grants `movement.coyoteTime` (0.12 s); jumping clears both timers immediately and detaches ground probes for 0.08 s so `AIR` triggers on the very next tick.
- **Air control preserves momentum**: While airborne, steering accelerates along wish direction up to walk/sprint speed only when the velocity component along wish direction is below that cap. Slide-jumps (`~9.7 m/s`) and wall-jumps (`~12.0 m/s`) keep their speed instead of being clamped back down.
- **Slope slide acceleration (note for playtest)**: On the 20° course ramp, Havok's normal force deflects vertical gravity downhill AND `PlayerMotor` adds horizontal slope acceleration scaled by `movement.slide.steer`. Together they accelerate a slide from `9.75` to `12.59 m/s` over the short ramp, which hits near `camera.surgeFullSpeed` (`14`). If downhill slides feel too fast, lower `movement.slide.steer` toward `0`.
- **Low-ceiling slide lock + crawl**: Exiting `SLIDE` checks 5 upward rays across the capsule footprint against `Layer.WORLD`. Under a low ceiling you stay crouched at `slide.height` (`1.1 m`) and `state === 'SLIDE'` even if you release the slide key or slow to `0`. Holding WASD lets you crawl out at `crawlSpeed` (`1.4 m/s`) so you cannot get stuck, and you stand automatically once clear.
- **Wall-run detection & tangent lock**: Four horizontal `Layer.WORLD` rays (perpendicular L/R plus 30° forward-angled L/R) detect vertical walls (`|n.y| <= 0.2`), ignoring head-on impacts (`|dot(fwd, n)| > 0.85`). Wall tangent locks on entry so looking around to aim doesn't flip your run direction. `wallSide` (`-1` left / `+1` right) is relative to facing (`yaw`) for camera roll. A small inward velocity nudge (`0.5 m/s`) keeps the capsule hugging the wall.
- **Wall-jump & lockout**: Jumping during `WALLRUN` pushes up (`wall.jumpUp`), away (`wall.jumpOut`), and keeps at least `0.85 * wall.runSpeed` along the wall, setting a `wall.regrabLockout` (`0.35 s`) keyed by wall normal (`dot > 0.9`). You can immediately grab an opposite parallel wall (`dot ≈ -1`).
- **Landing speed capture**: Because Havok zeroes vertical velocity inside `physics._step(dt)` before the next `fixedUpdate`, `PlayerMotor` tracks peak downward speed while airborne and publishes it as `landSpeed` when touchdown occurs (resetting `sinceLand = 0`).
- **Slope stick**: When already `GROUND` or `SLIDE` on a walkable slope (`n.y >= 0.7`) and moving downhill, `vy` is clamped down to the slope tangent so high-speed slides don't micro-bounce off the ramp.
- **Limb debuffs preserved**: One leg limps (`0.5x` speed, no sprint/jump/slide/wall-run); zero legs forces prone crawl (`crawlSpeed`, `proneHeight`). Armor plate / non-leg `refresh()` calls during a slide do not pop capsule height up while sliding.

## Controls & HUD
- Added `ControlLeft` and `KeyC` for `slide`, and `ShiftRight` alongside `ShiftLeft` for `sprint`. No key conflicts with `F`, `T`, `R`, `V`, `G`, `H`, `F1–F8`, or `Backquote`.
- `PlayerInput` ignores `keydown` events originating from `<input>` or `<textarea>` elements so tuning sliders can't trigger actions.
- Added a `state  speed m/s` line to the HUD status text in `client/src/main.ts` for quick playtest feedback.
- Added `__DW__.motion()` returning a copy of `player.motion`.
- Reused a single `PhysicsRaycastResult` inside `World` for `solidBetween` and the new `raycastWorld(from, to, collideWith)`.

## Deferred / unchanged
- `shared/GameModeConfig.ts` and `shared/motion.ts` already had every required key and type; no contract edits were needed.
- `PLAYER_SPAWN` remains `(0, 0, -2)`; the course at `x in [-28, -14], z in [-26, 26]` is reachable on foot around `cover3` at `(-11, -2)`.
