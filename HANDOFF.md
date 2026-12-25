> **Out of date (Milestone 1). History only: do not follow. Current plan: DONT-TOUCH.md.**

# Handoff (M1 done, awaiting playtest)

## Run
`cd client; npm run dev` -> http://localhost:5173 (`?webgl` forces WebGL2)

## Exports
- `@shared`: `LimbBit`, `PartState`, `MagneticTargetType`, `CameraMode`, `GoreProfile`, `GameModeConfig`, `DEFAULT_GAME_MODE`, `deriveDebuffs`
- core: `bootstrap`/`Runtime`, `World`, `IMagneticTarget`, `Layer`, `Effects`, `buildArena`, `spawnProp`
- chassis: `CombatEntity` (drive via `intent`; `sever`, `applyDamage`, `give`, `kick`, `respawn`), `ModularChassis`, `ChassisPart`, `buildRobotRig`, `DebrisPool`, `Rifle`
- magnetics: `MagneticController`, `ArcReactorEnergy`, `ArcReactorHud`
- camera: `TrueFPSCamera`, `PlayerInput`
- sandbox: `installDebugHarness`, `resetArena`

## Debug hooks
Keys: F1/F2 arms, F3/F4 legs, F5 head, F6 next plate, F7 props, F8 reset, H take hit.
`__DW__`: `snapshot, probe, sever(name,id?), press, release, fire, kick, takeHit, spawnCluster, reset, look(yaw,pitch), step(seconds)`

## Verify (60 s)
1. Click canvas; WASD, mouse, LMB on a dummy: sparks/decals, plates break after several hits.
2. F1: "slow reload" (R). F2: weapon drops, V still kicks.
3. F3: limp. F4: crawl.
4. Hold F: parts return. H while holding interrupts.
5. Aim at a loose rifle, hold F: pulled to hand.
6. F7, tap F: launches nearest item; heavy crate at full energy kills.
7. F5: death, respawn in 3 s. T: TPS. F8.

## M2 notes
- Tuning only in `shared/GameModeConfig.ts`.
- M4: client lists `colyseus.js` 0.16; server is 0.18 (use `@colyseus/sdk`).
