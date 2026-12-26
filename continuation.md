# Continuation

**Resume here (26 Dec 2026, evening).** Paste this into a new session:

```text
Read DONT-TOUCH.md, then continuation.md, then "Slice 17 progress" at the end of log.md. Go on with Slice 17 (SLICE-17-PROMPT.md, all of it including the sections at its end) on branch slice-17. First find out why a machine crew gets stuck on the road, then merge slice-17-towns into slice-17, finish Stage 0, "fill the road", and go on with Stage 1. Commit after each step and push often. At the end push, open a ready pull request into main, do not merge or deploy, and go on with the plan. The 3D models must be good quality: look at each in pictures before it goes in. Write ideas you come across in BACKLOG.md, and build none of them unasked.
```

- **Waiting for Josef to merge, in this order:** pull request 25 (Slice 16 and the car), pull request 26 (quality pass 16).
- **`slice-17`**, cut from `quality-16`: twelve new buildings beside the road, tested and pushed. No pull request yet, the slice is not finished.
- **`slice-17-towns`**: the same houses along town streets, pushed, not merged; `log.md` says why.
- **Plan after that:** a quality pass, Slice 18, a pass, Slice 19, a pass.
- Helper scripts of the last session lay in a temporary folder and may be gone after a restart. Worth writing again: trips side by side with `playTrip` from `shared/test/trip.ts`, and two windows through a real room with `tools/lag.mjs` and `tools/play.mjs`. Give test servers a `DATA` folder of their own.

Everything below is history.

Updated 26 Dec 2026. Never edit or delete `DONT-TOUCH.md`.

**26 Dec afternoon (planning chat):** PRs #15 to #24 and branch `slice-16` (Stages 1 and 2) are now all in `main`. The next step is in `DONT-TOUCH.md` "Plan from 26 Dec afternoon": start with Slice 16 Stage 2b in the amendment at the end of `SLICE-16-PROMPT.md` (the truck is slowed to about 100 km/h; the 250 km/h plan below is overturned). The table below is history.

## Completed State (Stacked PRs #15–#24 Open — Do NOT Merge or Deploy)
| Piece | Branch | State |
|---|---|---|
| Quality pass A → Slice 15 | `quality-a` .. `slice-15` | All 10 stacked PRs (#15–#24) built, tagged, pushed, and verified (36/36 `shared/test/*.test.ts`, 9/9 `npm run test:server`, 40 MB raw / 30.6 MB gzip). |
| Startup crash fix | `slice-15` (`aeb3531`) | Fixed Babylon 9 `Scenerybody` clone error in `crate-view.ts` & `wild-machines.ts`, patched `vertexColorMixing` `INSTANCESCOLOR` shader include in `stage.ts`, fixed `ringMesh.thinInstanceCount` in `rig.ts`. |
| Gameplay & perf pass | `slice-15` (`084373f`) | Fixed cover shooting (`muzzleOrigin`, synced lean/eye, low-cover LMB peek), added toggleable high-quality Fresnel + occluded-contour Enemy Outline HUD (`client/src/outline.ts`), added Easy/Medium/Hard difficulty & tougher robot frames, raised ragdoll budget 8→18 with 3.2 m human ragdolls & adaptive solver, restored smooth grapple upward lift, and eliminated hot-loop allocations & sleeping-ragdoll uploads. User reports comfortably hitting max FPS now. |
| Slice 16 Stages 1–2 | `slice-16` | Completed hold-`X` car seat-selection radial (`Op.SEAT_PICK`, `Fleet.pickSeat`, `seatWheel`), longer-night `dayCycle` (~70% night/twilight + `stage.blendMood`), stronger zombies & abominations, more frequent roadside/night breakdowns + gentler/slower Overclock & Repair Q&A (4.5 s base window, 0 arm damage on miss), realistic 250 km/h 5-speed V8 truck physics (`gearFor` clutch-bite fix, 260 km/h dash), and consumable `Spare engine parts` (`Up.PARTS`) roadside repair kits. |

---

## Next Up: Slice 16 Stages 3 & 4 (`SLICE-16-PROMPT.md`) — Handed Off For Next Session

Continue on `slice-16` (Stages 1 & 2 already done & verified). Remaining stages in **`SLICE-16-PROMPT.md`**:

1. **Stage 3 — City pit-stops: Gas Stations & Power Stations + Two-Person Co-op Heavy Battery Carry** — pull into cities to refuel at gas stations and retrieve a heavy recharged battery from a power station; the battery requires **two players (or player + AI bot) carrying it together**, coordinating movement direction while **still able to shoot** with their free hand to fight off hordes back to the truck.
2. **Stage 4 — Dense, rich surroundings via Sculta 3D (spawn `Gemini Neon (High)` / Neon 4 High agents)** — leverage the new FPS budget to spawn parallel **Neon 4 High** builder agents using **Sculta 3D** (`sculta_eval`, `sculta_inspect`, `sculta_export`, `tools/sculta/`) to craft modular highway props, gas stations, power stations, wrecks, biome flora, and landmarks rendered via thin-instancing / chunk batching.

### Suggested Execution Strategy for Next Session
- Read `DONT-TOUCH.md`, `SLICE-16-PROMPT.md`, and `MAPS.md`.
- Run Stage 3 (city gas/power stations + 2-player co-op heavy battery carry with shooting) in parallel with **2–4 `Gemini Neon (High)` builder subagents** dedicated to sculpting & exporting the Sculta 3D environment packs (`tools/sculta/` + instanced integration into `client/src/scenery-things.ts` & `shared/gen/roadside.ts`).
- Keep draw calls batched via thin-instancing/chunking so High graphics maintains 60+ fps, and run full `typecheck`, `shared/test/*.test.ts`, `test:server`, `build`, and live Chromium WebGL verification before pushing.
