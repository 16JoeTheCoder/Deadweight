# Continuation

**Resume here (27 Dec 2026 — Lean Handoff for Opus 5.6 in Claude Code).** Paste this into a new session:

```text
Read DONT-TOUCH.md, then the top section of continuation.md. Slice 17 is finished and waits as a pull request; do not merge or deploy. Go on with the first unfinished step of "Full Remaining Plan". Josef also wants (27 Dec): the best BACKLOG.md ideas built, and way more buildings, environments and things to encounter on the road.
```

---

## Newest state (27 Dec 2026, evening): start here, it overrides what is below

- **Ready pull requests, not merged, in this order:** #28 `slice-17`, #29 `quality-17`, #30 `more-road`. Do not merge or deploy.
- **`slice-18`** (pushed, no pull request yet): tow rope, harpoon, magnet, Thumper, arm socket, man-sling (`?sling=1`) and the finished road. All shared tests (timing ones alone) and 9 server tests pass on merge c21b316. The stress scene (`server/test/stress/fill.ts`) now keeps two robots in tow, a harpoon line and the Thumper going: flat out p50 0.54, p99 1.09 ms, lines there 89% of the time.
- **Left for Slice 18:** `npm run stress -- 1.2 3` (started, result not read); two-window gate with `--tow` on the merged branch, and `tools/gates/harpoon.mjs`, `magnet.mjs`, `night.mjs`; one scene with two in tow, harpoon and Thumper for fps, corrections and KB/s; add "grapple the ring and get back in" to `shared/test/trip.ts`; testers on tow fun at 40, 70, 100 km/h and on the man-sling; tags `s18-stage1..5`; docs; ready pull request. Then Quality Pass 18 (known rough: loading icons drawn over the truck from outside, sling pose).
- **`slice-19`** (pushed at 99cc7ab, no pull request yet): roadblocks, climbers, Howler, Tailgater, first drive, with slice-18 merged in. Typecheck passes; its tests were not rerun after the last merges. Left: tests, `big-seeds` with roadblocks, Stage 5 balance, the gates in `SLICE-19-PROMPT.md`, docs, pull request, then Quality Pass 19.
- All builders are finished. Their worktrees in `.claude/worktrees/` can stay; `m18` holds `slice-18`.
- **Lesson:** test roads with seeds past 2^31; real rooms draw them.

## Exact Current State (27 Dec 2026)

- **Active branch:** `slice-17` (merged `slice-17-towns`; tagged `s17-stage1`, `s17-stage2`, `s17-stage3`, `s17-stage4`, `s17-stage5`; pushed to `origin/slice-17`).
- **Waiting for Josef to merge (do NOT merge/deploy):** PR #25 (`slice-16`), PR #26 (`quality-16`), and soon PR for `slice-17`.
- **Already green on `slice-17`:**
  - `npm run typecheck`: **0 errors** (`shared/`, `client/`, `server/`)
  - `npm run build`: **PASS** (~1 s)
  - `npm run size`: **39.76 MB raw / 32.03 MB gzip (`30.55 MiB` of `30.6` limit)**; streamed art `desert: 5.09 MB`, `europe: 5.11 MB` (all 14 module GLBs excluded from first download)
  - `node tools/test-module-loader.mjs`: **PASS** (14/14 GLBs, link math `< 1e-5 m`, 0 allocations)
  - Slice 17 + core shared tests (`slice17`, `faults`, `horde`, `net`, `open`, `flares`, `noise`, `save-v7`, `houses`, `driving`, `fleet`, `run`, `slice12`, `slice16`, `stream-art`): **ALL PASS** (worst-case fight bandwidth **13.33 KB/s**, max packet **550 B**)
  - `npm run test:server`: **9/9 PASS** (`tickMs: 0.62`, `worstMs: 3.1`, `11.9–12.5 KB/s`)
  - `playTrip` (`OPEN` & `DEAD` on `desert 9`, `europe 3` + 8-seed checks): **PASS** (previously stuck crews fixed)
  - Chromium WebGL2 visual audits ALREADY inspected & passed:
    - Stage 0 Desert & Europe roads/towns: High **132–141 draws / 60 fps**, Low **91–92 draws / 60 fps**, 0 WebGL warnings.
    - Stage 1 Searchlight, Shock Cage, Ram Plough (T1/T2/Damaged/FX/Low-Mid-High/rams), propped bonnet + work light, and lost parts: **1–2 draws near, 1 draw far**, visually clean.

---

## Slice 17 gates: all done (27 Dec 2026)

Results and the faults fixed are at the end of `log.md`. The checks are `tools/gates/*.mjs` and `server/test/stress/bench.ts`.

---

## Pinpointed Slice 17 File Map (Zero Cold-Start Searching!)

### Simulation (`shared/`)
- **Bot driving / unstuck:** `shared/driver.ts` (stalled steering, 3-ray static feelers + `avoid`, adaptive reverse, off-road return), `shared/crew.ts` (flipped-truck righting + `tryNightFlare`), `shared/fleet.ts` (`Fleet.right`).
- **Stage 0 road density:** `shared/gen/stream-art.ts` (`townHouse`, `houseChunk`, `yardChunk`, `midChunk`, `footprintOf`), `shared/gen/roadside.ts`, `shared/test/houses.test.ts`.
- **Stage 2 truck state, faults, loose parts, bonnet cover:**
  - `shared/truck.ts`: `T.LOST`, `T.BONNET`, `T.LAMP_L`, `T.LAMP_R`, `T.PLOUGH`, `T.SEARCH`, `T.SYAW`, `T.SPITCH`, `T.SHOCK_CD`, `T.FLARES`, `T.NOISE`; `PartBit`, `BONNET_BOX`, `PLOUGH_HIGH_BOX`.
  - `shared/fault-kinds.ts` (`Fault.LOOSE_PART = 14`), `shared/faults.ts` (`faultRateScale`, exhaust 2× backfire, `noiseField` emit, strict 20 s `lastEnd` spacing).
  - `shared/loose-parts.ts` (`LooseParts`, `eligiblePartBits`, `assist` bot refit, tumble/pick/bolt).
  - `shared/mechanics.ts` & `shared/fleet.ts` (`T.BONNET = 2` during stopped engine repairs, `BONNET_BOX` & `PLOUGH_HIGH_BOX` bullet cover, `moduleOffer`/`moduleTap`, `LAMP_SCAVENGE = useOf(Use.TAKE, 8)`).
  - `shared/workshop.ts` (`BOLT_PART = 16`, `Rig.SHED=17..PLOUGH=23`, Spare parts repair headlights, crate flare refill).
- **Stage 3 noise & sleeping hordes:** `shared/noise.ts` (`NoiseField`, `NoiseKind`, `NOISE_TABLE`, `NO_EXHAUST_MULT`), `shared/world.ts` (`noiseField`, `flares`, `stepNoise`, `Op.FLARE..SHOCK_CAGE`, cab `F`, passenger searchlight aim + fire-lock), `shared/horde.ts` (sleeping off-road hordes, noise attraction & 60-cap spawn boost, Runner 25 m flare lures via `steerToward`, quiet hiding, 70 m searchlight blind + 6 s `blindCd`, `shockTruck`, Low plough scoop / High plough front block, missing-door swipes, headlight swipes).
- **Stage 4 flares & netcode:** `shared/flares.ts` (`Flares`, 45 s TTL, 18 m light, max 4 moving lights), `shared/contracts.ts` (`Op.FLARE=44, SEARCHLIGHT=45, PLOUGH_POS=46, SHOCK_CAGE=47`), `shared/net.ts` (`TruckView` Slice 17 fields, `LoosePartView` flag 32, `FlareView` flag 64), `shared/dead-road.ts` & `shared/open-trip.ts` (stop flare refills, `inSetPiece`, checkpoint reset).
- **Stage 5 saves & tests:** `shared/road-types.ts` (`SAVE_VERSION = 7`), `shared/run.ts` (v1–v6 -> v7 migration), `shared/open-trip.ts` (`saveTruck`/`restoreTruck`), `shared/test/slice17.test.ts`, `shared/test/noise.test.ts`, `shared/test/flares.test.ts`, `shared/test/save-v7.test.ts`, `shared/test/faults.test.ts`.

### Client & Art (`client/`, `tools/`)
- **Stage 1 module loader & assets:** `client/src/assets.ts` (`readGlbTree`), `client/src/module-links.ts` (`solveLink`, `ModuleSolver`), `client/src/truck-modules.ts` (1-draw skinned near / 1-draw static far, Cache Storage), `client/public/assets/stream/truck/*.glb` (14 files), `client/src/stream-art.ts`, `client/src/rig.ts`, `client/src/rig-parts.ts`, `client/src/garage.ts` (3D Module Preview), `tools/test-module-loader.mjs`.
- **Stage 2–4 truck visuals, lights, FX, HUD, controls:**
  - `client/src/moving-lights.ts` (`MAX_MOVING_LIGHTS=8`, `LOW=4`, `MAX_FLARE_LIGHTS=4`, priority 0..3) & `client/src/scenery-material.ts` (`uMLPos/Dir/Col/Count` in `world` & `body` shaders) & `client/src/stage.ts`.
  - `client/src/pickup.ts` (`setBonnet` with stamped underside, `setLost` 0-extra-draw subMesh trims) & `client/src/trucks.ts` (all Slice 17 visuals, headlights, searchlight cone, work light, plough blade, shock arc, warning FX, `beamFor`).
  - `client/src/flare-view.ts`, `client/src/loose-view.ts`, `client/src/bonnet-fx.ts`, `client/src/eye-shine.ts` (wired in `client/src/crowd.ts`).
  - `client/src/dash.ts` (noise bar, headlight icons, warning badge, flare count), `client/src/chase.ts` (noise bar + lamp trouble), `client/src/hud.ts`, `client/src/icons.ts`, `client/src/audio.ts` (`shock_crack`, `flare_strike`, `engine_knock`, `part_drop`, `plough_clank`), `client/src/input.ts`, `client/src/debug.ts` (`mlCount`/`mlFlares`), `client/src/game.ts` (seat wheel, body wheel, cab `F`, searchlight fire-lock, bay over-shoulder camera, `X` HUD prompts incl. `Scavenge headlight`).

---

## Full Remaining Plan After Slice 17 PR (Already Read & Mapped)

1. **Quality Pass 17 (`quality-17`, cut from `slice-17` — read `QUALITY-PASSES.md`):**
   - No new features; fix anything found in Slice 17 gates/playtests; verify 2-window 150 ms / 3% loss corrections, stress, `?perf=1` High/Low, keys/settings, `npm run size <= 30.6 MiB`; push & PR into `main`.
2. **Slice 18: Hanging On (`slice-18`, cut from `quality-17` — read `SLICE-18-PROMPT.md`):**
   - **Stage 1:** `shared/rope.ts` (deterministic zero-alloc rope solver, max 4 lines/truck, truck pull in `T.TOWX`/`T.TOWZ` for driver prediction) + extend grapple in `shared/player.ts` (`rwho <= -2` truck tow-ring anchor, `GRAPPLE.maxSpeed` relative to truck velocity, 0 force on truck).
   - **Stage 2:** Tow rope water-skiing behind tailgate (`A`/`D` swing, `W`/`S` reel, `Space` hop, hazards/trips, seats 14 & 15 tailgate hang after `DOCK_SEAT`).
   - **Stage 3:** Harpoon reel (`Up.HARPOON` manual aim + drag abomination/wreck via `T.TOWX`/`T.TOWZ`, cut line from seat wheel) + Magnet looting (`F` from bed/roof/tow rope within 12 m / 60° up to 60 km/h).
   - **Stage 4:** Add `Up.THUMPER`, `Up.ARMSOCKET`, `Up.SLING` (`UPS=32`, `span` field, update `client/src/rig-icons.ts` hard-coded `27`, **Save v8**); Thumper two-robot cannon (`Seat.GUNNER` + `Seat.RIGHT` 3-beat `X` reload + bot loader + stamped sideways kick); Arm socket (`BED_RR`/`BED_RL` blocking seat, `socketOwner`, robot's own arm mesh in owner paint).
   - **Stage 5:** Man-sling prototype behind `?sling=1` (on `TAIL`, throws robot 25–40 m back, grapple back to tow ring); test & judge in `decision.md`.
   - Note: All Slice 18 GLBs (`harpoon`, `thumper`, `armsocket`, `sling` near+far) are **ALREADY copied into `client/public/assets/stream/truck/` and verified by `tools/test-module-loader.mjs`!**
3. **Quality Pass 18 (`quality-18`, cut from `slice-18`)**: no new features, full gate + PR.
4. **Slice 19: The Road Fights Back (`slice-19`, cut from `quality-18` — read `SLICE-19-PROMPT.md`):**
   - **Stage 1:** Dusk/night flare roadblocks every 8–12 km (ram vs stop/clear/loot, low plough halves damage).
   - **Stage 2:** Windscreen/bonnet climbers (`MAX_CLING` widened 8 -> 11, view block, steering jerk through broken glass, swerve/brake/shoot/kick/shock-cage answers).
   - **Stage 3:** Two new fusions from existing zombie kit/rigs (no new skeleton, slot cost <= 4, stream with region packs): **Howler** (screams boost truck noise in `shared/noise.ts`) & **Tailgater** (18–20 m/s runner grabbing tailgate below 65 km/h).
   - **Stage 4:** Guided first drive (`4 km` world text prompts, skippable, one-time per browser, only for fitted modules).
   - **Stage 5:** Whole-road balance pass (Easy/Medium/Hard, 120 s max quiet stretch over 10 seeds, full gates + PR).
5. **Quality Pass 19 (`quality-19`, cut from `slice-19`)**: final polish, stress & full gate + PR.

---

### Note on `BACKLOG.md`
Four new Slice 17 ideas were recorded in `BACKLOG.md` (do NOT build unasked): road flare chain-lure, stuck horn decoy, one-headlight dark turns, loose-part bowling.
