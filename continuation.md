# Continuation: Post-Slice 15 → Slice 16 Handoff

Updated 26 Dec 2026. Never edit or delete `DONT-TOUCH.md`.

## Completed State (Stacked PRs #15–#24 Open — Do NOT Merge or Deploy)
| Piece | Branch | State |
|---|---|---|
| Quality pass A → Slice 15 | `quality-a` .. `slice-15` | All 10 stacked PRs (#15–#24) built, tagged, pushed, and verified (36/36 `shared/test/*.test.ts`, 9/9 `npm run test:server`, 40 MB raw / 30.6 MB gzip). |
| Startup crash fix | `slice-15` (`aeb3531`) | Fixed Babylon 9 `Scenerybody` clone error in `crate-view.ts` & `wild-machines.ts`, patched `vertexColorMixing` `INSTANCESCOLOR` shader include in `stage.ts`, fixed `ringMesh.thinInstanceCount` in `rig.ts`. |
| Gameplay & perf pass | `slice-15` (`084373f`) | Fixed cover shooting (`muzzleOrigin`, synced lean/eye, low-cover LMB peek), added toggleable high-quality Fresnel + occluded-contour Enemy Outline HUD (`client/src/outline.ts`), added Easy/Medium/Hard difficulty & tougher robot frames, raised ragdoll budget 8→18 with 3.2 m human ragdolls & adaptive solver, restored smooth grapple upward lift, and eliminated hot-loop allocations & sleeping-ragdoll uploads. User reports comfortably hitting max FPS now. |

---

## Next Up: Slice 16 (`SLICE-16-PROMPT.md`) — Handed Off For Next Session

Branch `slice-16` from `slice-15`. Full spec lives in **`SLICE-16-PROMPT.md`**. Summary of what to build:

1. **Car mode: Hold `X` opens seat-selection menu** — choose Driver, Passenger, Gunner, Bed, Roof, or Exit from a radial/position menu while riding (predicted cleanly over network).
2. **Night is longer than day** — rebalance day/night cycle so nights are notably longer (~60–65% night) to heighten headlight/breakdown/horde tension.
3. **Stronger zombies** — buff zombie durability & threat across the horde (scaled cleanly by Easy / Medium / Hard difficulty).
4. **More frequent car breakdowns + easier/slower Overclock & Repair questions** — cars break down more often (especially at night or under strain), while answering repair/overclock quiz questions gets a gentler timer and simpler, less punishing prompts.
5. **Realistic 250 km/h truck physics + engine parts & field fixing** — tuned multi-gear curve & high-speed stability up to 250 km/h (`~69.4 m/s`), tangible engine parts to scavenge/install, and dramatic midnight roadside breakdowns where zombie hordes swarm while you repair.
6. **City pit-stops: Gas Stations & Power Stations + Two-Person Co-op Heavy Battery Carry** — pull into cities to refuel at gas stations and retrieve a heavy recharged battery from a power station; the battery requires **two players (or player + AI bot) carrying it together**, coordinating movement direction while **still able to shoot** with their free hand to fight off hordes back to the truck.
7. **Dense, rich surroundings via Sculta 3D (spawn `Gemini Neon (High)` / Neon 4 High agents)** — leverage the new FPS budget to spawn parallel **Neon 4 High** builder agents using **Sculta 3D** (`sculta_eval`, `sculta_inspect`, `sculta_export`, `tools/sculta/`) to craft modular highway props, gas stations, power stations, wrecks, biome flora, and landmarks rendered via thin-instancing / chunk batching.

### Suggested Execution Strategy for Next Session
- Read `DONT-TOUCH.md`, `SLICE-16-PROMPT.md`, and `MAPS.md`.
- Run Stages 1–3 gameplay/sim changes (seat wheel, longer night, stronger zombies, gentler overclock quiz, 250 km/h truck + engine parts, gas/power stations + 2-player co-op heavy battery carry with shooting) in parallel with **2–4 `Gemini Neon (High)` builder subagents** dedicated to sculpting & exporting the Sculta 3D environment packs (`tools/sculta/` + instanced integration into `client/src/scenery-things.ts` & `shared/gen/roadside.ts`).
- Keep draw calls batched via thin-instancing/chunking so High graphics maintains 60+ fps, and run full `typecheck`, `shared/test/*.test.ts`, `test:server`, `build`, and live Chromium WebGL verification before pushing.
