# Deadweight Slice 5: Long Way Home, Extraction and Holdout

Read `DONT-TOUCH.md` first (never edit or delete it), then the last two sections of `log.md` and `decision.md`. Where they and this prompt differ, this prompt wins. Do **not** read `HANDOFF.md`, `PLAN.md`, `SLICE-2-PROMPT.md`, `SLICE-3-PROMPT.md` or `server/`.

**Requires Slice 4** (navigation built automatically from brushes, senses, part damage, AI, heads, lending, power, upgrades). Branch `slice-5` from `main` if Slice 4 is merged, otherwise from `slice-4`. If Slice 4 stopped early, build only what its finished stages support and say what is blocked.

## Who you are
Lead engineer for a browser co-op shooter: procedural level generation, game AI, run structure and performance. One long pass in five stages; commit after each numbered item; tag `s5-stage1` .. `s5-stage5`. Lean code. If you cannot finish, stop at the last working item and say what is left. **Resuming:** if branch `slice-5` exists, check it out, read "Slice 5 progress" in `log.md` and continue from the next unfinished item; update that section after every item. If Slice 4 moved items 21 to 26 here, build them first in stage 5.

## Team
Same as Slice 4: you alone commit; at most three long-lived builders, briefed once. **Sim** (Opus 5.6 Medium): `shared/` generator, heat, disguise, run state, world limits. **Client** (Sonnet 5.6 Medium): `client/src/` route map, truck hub, HUD, effects, postcards, menus. **Verifier** (Haiku 5.5): never edits; at every gate runs tests, typecheck and build, plays the production build in real Chromium on this machine with real input, captures frames, measures budgets, reports defects with steps. Fix before the next stage or log them under "Known".

## Read first
`shared/compound.ts`, `shared/yard.ts`, `shared/collide.ts`, `shared/world.ts`, `shared/net.ts`, `shared/contracts.ts`, `shared/tuning.ts`, `shared/math.ts`, Slice 4's navigation and AI files (see `decision.md`); `client/src/game.ts`, `stage.ts`, `menu.ts`, `hud.ts`, `bench.ts`.

## The mode
Wanted robots, disowned mid-operation, cross a fictional desert country and then a ruined, fictional European-style country to reach home base. Up to 5 robots; until Slice 6 the other slots are Slice 4 squad bots. Tone: tense while hidden, chaotic once spotted. Same content rules as ever: no real groups, flags, religious buildings or symbols, scripture or caricature; combat only, no civilians.

## Keep
Everything in Slice 4's "Keep". Every client builds the same level from the **seed alone**: no level data goes over the network.

## Stage 1: bigger worlds
1. **Wire and world limits.** Remote positions, parts and events use 16 bits at 200 steps per metre (`POS` in `shared/net.ts`), which reaches about 163 m from the origin; `BOUNDS` in `shared/world.ts` is a half-width of 140 m. Legs are centred on the origin and at most 300 m by 300 m, so set `BOUNDS` to 158 and keep `POS` at 200. Change `POS` to 100 only if a leg must pass 160 m from the origin. Raise loose parts to 96 if Slice 4 did not (world and the client `parts` array in `net.ts` together). Keep every network test passing and add one at the edge.
2. **Shared builder helpers.** `compound.ts`'s `put`, `deco` and `wall` write into module-level arrays, so they cannot build many legs. Make `shared/build.ts` export `makeBuilder()` returning `{ brushes, anchors, put, deco, wall }`, and rebuild the compound with it; its brush list must stay identical (test by hash).
3. **Big-level rendering.** Merge each block's brushes into one mesh per material, cull per block, drop decoration beyond 120 m on Low. Budget for a 300 m leg: under 250 draws with 24 characters.

Gate 1: compound unchanged by hash; a synthetic 300 m box field plays under `?net=100,5`; budgets logged.

## Stage 2: generated legs
4. **Blocks.** About 20 blocks as code in `shared/gen/blocks/`, each a function of `(rng, origin, rotation)` returning brushes plus metadata: footprint (multiples of 40 m), road sockets, biome, slots (player start, exit, objective, enemy spawn, lookout, camera, drone route, loot, spare chassis, rebuild station), grapple anchors. Biomes: desert village (courtyard, market street, rooftop row), wadi canyon, fuel depot and refinery, checkpoint, highway overpass and bridge; ruined European-style town (apartment block, square, rail yard, factory). Use the shared aim and grapple anchor rules so every block is grappleable.
5. **Assembly.** A leg is a road spine of blocks 200 to 300 m long with side blocks, chosen by seed and route node. **Determinism across browsers:** generation uses only the seeded integer RNG in `shared/math.ts` and positions rounded to centimetres. `box()` uses `Math.cos`/`Math.sin`, which are not guaranteed identical across browser engines, so blocks rotate by swapping coordinates and width/depth with `yaw: 0`; any decorative yaw comes from a fixed table of exact values. Every engine must build bit-identical brushes. Generation under 50 ms, navigation build under 300 ms.
6. **Validation.** After building: a walking path (no grapple needed) from start to exit and to the objective; no enemy spawn in line of sight of the start; everything inside the bounds. On failure retry with the next seed, up to 8 times, and log it.
7. **Rolls per leg:** time of day (day, dusk, night), weather (clear; dust that cuts vision range for both sides; rain that makes leaking robots spark), enemy mix, and one twist: drones only, a hunter squad already waiting, bridge out (grapple across), jammer convoy, scrap-hunter swarm, or blackout.

Gate 2: 200 seeds generate, validate and hash identically twice; verifier plays three seeds per biome and reports anything stuck, floating, unreachable or ugly.

## Stage 3: the run
8. **Route map:** five columns of 2 or 3 nodes, then the finale; each node links to 1 or 2 in the next column. Node kinds: town leg, wadi leg, depot (more loot, more guards), checkpoint (good for disguises), radio event (text only), hunter ambush. The run seed makes the map.
9. **Truck hub** between legs: a small static scene where you rebuild bodies from carried heads, lend and swap limbs, fit upgrades, use the field gunsmith (the bench, limited to parts you own), recharge power, and see the route map. No combat.
10. **Run state:** seed, node, heat, scrap, owned gun parts (as indices into `shared/parts.ts`, which is append-only), upgrades, each robot's chassis, limbs, permanent damage and power, heads in the bag. Saved as versioned JSON in local storage at every truck visit; resume from the menu.
11. **Finale:** home base gate under attack; hold until it opens (about 5 minutes); waves probe, then commit, with breathers to repair.
12. **Losing:** the run ends when no robot body is left alive and no head can be rebuilt. End screen with stats.

Gate 3: verifier completes a short run (3 legs plus finale) end to end, saves, quits and resumes.

## Stage 4: heat, stealth and disguises (road trip only)
13. **Heat** (0 to 100): rises when a drone, camera or lookout confirms a robot, when a human hears gunfire and radios it, when bodies or a leak trail are found; falls slowly while unseen. At 25, 50 and 75: reinforcements, the hunter squad joins, roadblocks on the next legs. Part of it carries to the next leg. Killing the hunter leader drops it.
14. **Drones:** a pool of up to 8 flying non-character entities on fixed patrol paths from the leg's drone slots (no flying navigation), a downward vision cone, shot down in 2 hits; sent in a small new snapshot section. **Cameras:** static, sweeping, shootable; a robot head can take one over (Slice 4). **Lookouts:** humans with binoculars on roofs.
15. **Disguises:** interact on a downed human to take the uniform; the robot is drawn with human materials and a helmet. Each human observer builds suspicion, faster up close and in light; any robot-only act blows it at once (grapple, wall-run, sparks or a leak, a missing limb, carrying heads). Once blown, every observer who saw it knows. Damage tears the disguise off. Teammates see a marker on disguised friends.

Gate 4: verifier sneaks one leg without raising heat past 25, then plays it loud; both read clearly.

## Stage 5: the loop and the other modes
16. **Loot:** scrap from enemy gear and depots; crates with gun parts and part upgrades by rarity; spare chassis props in three types (standard; heavy: tougher and slower, no wall-run; scout: lighter and fragile). Any head fits any chassis.
17. **Hot potato objective:** a stolen power cell that overheats if one robot holds it over 20 s; drop, throw or hand it over.
18. **Heat contracts:** before a leg, accept a harder twist for more loot.
19. **Radio events** between nodes: text choices (an intercepted message, a broken-down truck, paying scrap at a checkpoint) that change heat, scrap or parts.
20. **Radio nicknames:** enemy barks name robots from what they did this run (a fixed template table driven by run stats, seeded).
21. **Postcards:** at each leg's end, capture the squad from a fixed camera into a small JPEG in IndexedDB (at most 12 per run); an album on the end screen.
22. **Small unlocks across runs** (new starting parts, paint), stored locally. Keep them minor so every run starts fresh.
23. **Extraction mode** (menu): one generated leg with a grab objective and an exit; keep the squad alive.
24. **Holdout mode** (menu): the finale map, endless; defend a supercomputer extracting data; a robot squad under your orders; `M` opens a top-down tactical map that shows only what cameras and squadmates see; enemies can knock cameras out. Respect the 24 active character budget (for example 8 robots and 16 humans); raise it only if Low preset budgets hold, and log the numbers.

Gate 5: verifier plays a full 5-leg run, an extraction and 10 minutes of holdout.

## Tests (Node)
Compound hash unchanged; generator deterministic over 200 seeds; block sockets align; validation catches a broken leg; network tests at the new position scale and the 300 m edge; heat rules; suspicion deterministic for a seed; run save round trip and version check; drone snapshot section under loss; 24 bodies on a 300 m leg within the sim budget.

## Budgets
As Slice 4, on a generated 300 m leg: CPU frame under 8 ms median and 16 ms p99; sim tick under 4 ms; under 250 draws; download under 30 MB; under 20 KB/s per client with 24 bodies. Plus generation under 50 ms and navigation build under 300 ms.

## Finish
Update `decision.md`, `log.md` and `SETUP.md` (agentic deployment for both Cloudflare and Firebase). Push `slice-5`, open a PR and stop: never wait for the merge. If push or PR fails, give exact commands and say which window to run them in. End with, in plain text: the context and a ready-to-paste deployment agent prompt; the controls list; five things for Josef to try; which stage tags to play first.
