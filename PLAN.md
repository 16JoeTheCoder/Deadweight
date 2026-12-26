> **Active Next Plan (Slice 16): See `SLICE-16-PROMPT.md` and `continuation.md`.**
> Core agreements remain in `DONT-TOUCH.md` (never edit).

## Active Roadmap: Slice 16 (Handed Off)
- **Car mode seat picker**: Hold `X` while in a vehicle to open a seat-selection menu (Driver, Passenger, Gunner, Bed, Roof, Exit).
- **Longer nights & stronger zombies**: Night lasts longer than day (~60–65% night); zombies are tougher and scarier (scaling with Easy / Medium / Hard).
- **Breakdowns & friendlier overclock Q&A**: Trucks break down more often (especially at night under zombie pressure); repair/overclock quiz questions are slower, clearer, and less punishing.
- **Realistic 250 km/h truck + engine parts**: Multi-gear physics & high-speed stability up to 250 km/h, plus scavengeable/installable engine parts for field repairs.
- **City pit-stops & 2-person co-op heavy battery carry**: Gas stations for fuel and power stations for heavy recharged batteries that require **two carriers working in the same direction while still shooting** (with AI bot co-carry support for solo play).
- **Rich surroundings with Sculta 3D**: Spawn parallel **Neon 4 High** (`Gemini Neon (High)`) agents using Sculta 3D (`sculta_eval` / `sculta_export`) to populate empty highways, cities, gas stations, power stations, and biomes within our newly freed high-FPS budget.

---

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
