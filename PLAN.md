> **Out of date (Milestone 1). History only: do not follow. Current plan: DONT-TOUCH.md.**

# Deadweight plan

## Module ownership
| Path | Owns |
|---|---|
| `shared/` | Frozen contracts, `GameModeConfig`, limb-debuff rules (pure TS) |
| `client/src/core/` | Engine/Havok boot, fixed-step loop, `World` services, arena, magnetic-target interface, FX pools |
| `client/src/chassis/` | `ProceduralRobotRig`, `ModularChassis`, `CombatEntity`, `DebrisPool`, `Rifle` |
| `client/src/magnetics/` | Arc Reactor energy + HUD, Tap/Hold-F controller |
| `client/src/camera/` | Head-mounted FPS/TPS camera, player input |
| `client/src/sandbox/` | `window.__DW__`, debug hotkeys |
| `server/` | Colyseus (untouched until M4) |

## Frozen Phase-0 contracts (`shared/contracts.ts`)
- `LimbBit` bits 0-11: HEAD, TORSO, ARM_L, ARM_R, LEG_L, LEG_R, PLATE_SH_L, PLATE_SH_R, PLATE_CHEST, PLATE_BACK, PLATE_ARM_L, PLATE_ARM_R. Never renumber.
- `PartState`: 0 ATTACHED, 1 SEVERED, 2 RETURNING, 3 DESTROYED
- `MagneticTargetType`: ARMOR_PLATE | LIMB | PROP | WEAPON
- `GameModeConfig`: all tuning; no magic numbers in gameplay classes
- One `CombatEntity` + `ModularChassis` for players, AI SEALs and enemies; drivers only write `intent`

## Milestones
- [ ] M1: offline Babylon 9 + Havok sandbox (built; awaiting playtest)
- [ ] M2: slide, sideways roll, prone polish, 4-weapon arsenal, ultimate airstrikes
- [ ] M3: Utility AI teammates, command wheel, 4-man squad
- [ ] M4: Colyseus room sync
