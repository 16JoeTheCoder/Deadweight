# Deadweight Slice 17: the wreck (an unreliable, funny truck, noise that draws the dead, lights and flares, and the first three truck modules)

Read `DONT-TOUCH.md` first (never edit or delete it), then "Plan from 26 Dec afternoon" in it, `PLAYTEST.md`, `art/truck/DESIGN.md`, `art/truck/src/notes.js`, and the Slice 16 parts of `log.md` and `decision.md`. Where they and this prompt differ, this prompt wins.

**Requires Slice 16** (including Stage 2b, the slower truck). Branch `slice-17` from `main` if Slice 16 is merged, otherwise from `slice-16`.

Josef (26 Dec): the truck should be slow, unreliable and comically broken. It always gets you there, but never cleanly: it bangs, stalls, sheds bits and pops its bonnet, and every fault gives the crew a funny, physical job. This slice also makes the night readable (headlights that break, road flares, a searchlight) and brings in the first three of the modelled truck modules.

## Who you are
Lead engineer for a browser co-op horde shooter. One long pass in five stages; commit after each item; tag `s17-stage1` .. `s17-stage5`. **Resuming:** if `slice-17` exists, check it out, read "Slice 17 progress" in `log.md` and continue from the first unfinished item; update it after every item. Do not stop to ask; list open questions at the end. Lean code: skip anything that costs a lot and barely improves the game.

## Team
You (**Opus 5.6**) are the lead and the only one who commits. **Sim** (Opus 5.6) owns `shared/` and `server/`. **Client** (Opus 5.6) owns `client/src/`. **Sonnet 5.6** builders take only menial work: copying and wiring GLBs, fault tables, test boilerplate, renames, docs. **Testers** (Haiku 5.5) never edit code: they run typecheck, tests and build, play the production build in real Chromium with real input and two windows, record frame sequences, measure and report defects with steps to reproduce. A stage is done when its gate passes and the testers' defects are fixed or written in `log.md`.

## Keep
- Everything in Slice 16's "Keep" and Slice 11's single X priority list.
- **Keys:** no new key without removing one. New truck actions go in the hold-`X` seat wheel (Slice 16), the hold-`Q` body wheel or the X priority list; write each placement in `decision.md`.
- No new `Move` value (the field is full). New truck state goes in the existing truck delta.
- The truck's top speed from Slice 16 Stage 2b. Nothing in this slice makes it faster.
- Deterministic `shared/`, zero allocations in hot paths, under 20 KB/s per player, the Slice 15 draw budget (trucks 12 draw calls, 6 each).
- Content rules: no real brands on the truck or modules, no neon look, sparks are welder orange-white.

## Stage 1: the module loader and art pipeline
1. **Loader** (`client/src/assets.ts`): `readGlb` today returns mesh nodes flat, filters out nodes with no mesh and drops transforms, parents and extras. The module GLBs store each part's vertices relative to its pivot, so the flat path would draw every part at the origin. Add a second entry point (existing callers keep the flat path) that returns the node tree: name, parent, local translation, rotation and scale, mesh (or none, for pivots such as `yaw` and `pitch`), and `extras`. Mirror node transforms the way vertices are mirrored today: negate translation x and the quaternion's y and z (`MIRROR_Q` in `client/src/pose.ts`). The vertex formats (float32 positions, normalised int8 normals, uint8 colours, read with `raw=true`) are ones `readGlb` already reads.
2. **Extras** (written by the art pipeline, see `art/truck/DESIGN.md`): `state` = `t2` (shown at upgrade tier 2 and up), `dmg` (shown when the module is damaged), `fx` (hidden by default, shown by effects); `anim` (the viewer's demo motion: ignore in game); `link: {node, at}` = stretch this node from its pivot to a point riding on another node (rams, springs, lines). Links update on the client only (cosmetic), with no allocation per frame.
3. **Assets:** copy `art/truck/assets/{searchlight,shockcage,plow,harpoon,thumper,armsocket,sling}-{near,far}.glb` into `client/public/assets/stream/truck/` (not `stacks`, which stays out). They stream on first fit through Slice 16's streaming loader and never count in the first download (`npm run size`). Near and far swap by distance like the robots (Slice 11); scale by `TRUCK_SCALE` (1.18). Each module is one merged draw on far and at most 2 on near.
4. **Mount points** from `art/truck/assets/report.json`: searchlight on `ROOF_F` offset to x +0.45 (clears the Slice 18 cannon); shock cage on `CAB`; plough and harpoon both on `BUMPER` (a truck carries one or the other). Write the rest down for Slice 18.
5. **Tests:** the loader reads all 14 GLBs with the right node count, parents and extras; a link stays the right length as its target node moves; no allocation in the per-frame link update.
**Gate:** in the garage (Slice 12) each of the three Stage 4 modules can be fitted, shows at tiers 1 and 2 and in a damaged state, and costs no more draws than its line in the budget.

## Stage 2: the wreck
0. **Faults live in truck state** (the critic found the problem): today `breakdownT` is a private `Float32Array(8)` inside `OpenRoad` (`shared/open.ts`) that counts up speed-weighted driving time, its top rate needs more than 40 m/s, which the slower truck never reaches, and it is not in truck state, saves or the wire, so the driver's prediction can't know about a power cut or a jammed gearbox. Replace it: when a warning starts, the server writes `T.FAULT` (which fault) and `T.FAULT_AT` (the tick it lands) into truck state and the truck delta, so the 8 to 12 s warning is also the network's lead time and the driver predicts the fault exactly. Fold the four existing picks (engine, radiator, sump, tyre) and clutch wear (`T.WEAR`) into the table below. Remove the ad-hoc noise and `horde.intensity` bump in `open.ts` once Stage 3's noise field is in.
6. **Warnings before every fault** (do this first; it is what makes the faults fair). 8 to 12 s before a fault lands the truck tells you: a knock or misfire in the engine sound, white steam (cooling), black oil smoke (oil), sparks under the dash (electrics), needles that flicker, and short dips in power. A good driver can coast onto the shoulder, pick a spot that is easy to defend, or swap seats before it hits. The warning also shows as one icon on the dash.
7. **Faults** (chosen on the server from the leg seed and how the truck is driven, then fixed in truck state as in item 0). Each one has a warning, an effect, a fix and a funny beat. Sonnet 5.6 builds the table; Sim owns the rules.

| Fault | What happens | Fix |
|---|---|---|
| Backfire | A bang and a flame out of the exhaust at high revs, a 0.4 s cut in power; anything clinging to the tailgate is singed and may drop off. Emits a loud noise event (Slice 19 makes the dead hear it). | None; it happens more with the exhaust missing. |
| Stall | The engine dies at idle or over a hard bump (stalls exist; make them happen this way too). | The driver cranks with the throttle as today (`gas > 0.3` while stalled in `shared/truck.ts`): 1 to 3 tries, each a sputter and a noise event. Never on `X`, which can throw the driver out. |
| Bonnet pops open | At speed the bonnet flies up and the driver sees the road only through a gap under it. | The passenger reaches out of the window and slams it (`X`), or the truck stops and anyone slams it. |
| Bits fall off | A bumper, mirror, door, exhaust pipe, hubcap or tailgate comes loose and tumbles down the road as a loose part. | Pick it up and bolt it back on (an X job, Spare engine parts not needed), or leave it. |
| Horn sticks | The horn blares until someone in the cab thumps the dash (`X`). | As said. |
| Gearbox jams | `Q` and `E` are refused for 5 to 10 s with a grinding sound. | It clears by itself, or a mechanic's X job clears it at once. |
| Overheat, flat tyre, oil sump | As today, now with their warnings. | As today. |
| Electrics flicker | The headlights and dash flicker, worst at night. | An X job under the dash, or it passes. |

A part with a module on it (a bumper with the plough or harpoon, a tailgate with the man-sling) never falls off, and the tow ring under the tailgate always stays. Each lost part has a small, readable effect while missing: no door lets clingers reach that seat; no mirror loses that side's view; no bumper means more radiator damage from rams; no tailgate lets loose things slide out of the bed; no exhaust makes the truck louder (noise times 1.5) and backfire twice as often.
7b. **Seated `X` order** (tap `X` in a seat already means interact or exit since Slice 16): the active fault job first (bonnet slam, horn thump, gearbox job, electrics), then the module job, then exit. Write the final order in `decision.md` and show the action `X` will do on the HUD.
8. **Limits, so it stays funny and never unfair:** no fault in the first 3 minutes of a run, during a forced set piece or within 20 s of another; at most one of stall, bonnet and gearbox jam at a time; on Medium about one fault every 90 s of driving, on Easy every 150 s, on Hard every 60 s. Maintenance and reliability upgrades lower the odds. A run is never lost to faults alone: they slow you down and bring the dead to you, they never strand you for good.
9. **Bonnet-up repairs:** any engine repair at a stopped truck (Spare engine parts or a job) lifts the bonnet as a real hinged part, lights the engine bay with one work-light cone (no shadow), and the raised bonnet blocks shots and the dead from the front, so it is cover. The repairing robot's camera moves over its shoulder into the bay.

## Stage 3: noise draws the dead (moved here from Slice 19, so the backfires and cranks above are heard)
10a. **One noise field per room.** Today the horde ignores `w.noise` (which the human AI uses) and its one `FlowField` is aimed at the lead truck. Keep that field on the truck; noise does three other things. Each source has a loudness, a radius and a decay: engine revs above about 80% of the limit, the horn and the stuck horn, backfires, cranking, unsuppressed gunfire (the existing world noises), the searchlight beam (light counts as noise for the dead) and a missing exhaust times 1.5. Slices 18 and 19 add the Thumper and the Howler. Sonnet 5.6 fills the table; Sim owns the rules.
10b. **What noise does:** the dead within a source's radius turn toward the truck at once instead of wandering; off the road, a sleeping horde in a treeline or a field wakes when the truck's noise reaches it, and its eyes catch the headlights first (cheap eye-shine on the far crowd); the spawn director raises spawns with the truck's noise, still inside the 60 cap. A small noise bar on the dash shows how loud the truck is.
10c. **Flares as lures:** a lit flare (item 11) away from the truck pulls Runners within about 25 m to it by direct steering (`steerToward`, not a second flow field) for its 45 s, which is how a crew buys time for a bonnet-up repair.
10d. **Quiet hiding** (keep it only if the testers find it fun): with the engine and lights off, a stopped truck in a town makes almost no noise and a wandering group may walk past. Never during a set piece.
10e. **Tests:** same seed and input log, same noise; the cap holds with every source on; noise costs at most 0.3 ms a tick in the stress test.

## Stage 4: lights, flares and the first three modules
0. **Moving lights** (the critic found none exist: world shading reads a baked lamp volume, `uLamp` and `airMap` in `scenery-material.ts`; headlights are glow particles, `spotlightGlint` in `rig.ts`; the only Babylon light is the muzzle flash). Add a fixed array of up to 8 moving lights (position, radius, direction, cone angle) to the shared material plugin, filled each frame by priority: the searchlight, the nearest truck's headlights, flares, the work light. Set a GPU cost limit and a smaller count for Low. Everything below that gives light uses it.
10. **Headlights break one at a time:** each headlight has its own health; hard frontal hits and swipes from the dead on the bonnet damage it; it flickers before it dies; a dead one loses its beam. The dash shows each. Fix with an X job using Spare engine parts, or take a lamp off a wreck.
11. **Road flares:** a consumable in the cab (start with 4; found at stops, wrecks and crates). Throw from any seat through the seat wheel, or on foot through the body wheel. A flare burns red for 45 s and lights about 18 m. Flares take at most 4 of the 8 moving lights (the oldest dims first). Flares are how a crew that has lost its headlights sees wrecks ahead at night, and in Slice 19 they also lure the dead.
12. **Searchlight** (extends Spotlights; build first of the three): the passenger turns it on from the seat wheel, and the passenger's look then aims it (they cannot fire while holding the beam). A 70 m cone; Runners caught in it are blinded and stagger for 1.2 s, at most once per 6 s each; it shows the road ahead before the headlights do. Costs: it drains the battery (it competes with overclock) and in Slice 19 the beam draws the dead.
13. **Shock cage** (extends Window cages): anyone seated in the cab fires it with `F` (in the cab `F` does nothing today; in the bed and on the roof `F` stays the magnet, as Slice 18 uses it). Every one of the dead clinging anywhere on the truck is thrown 3 to 5 m at once and staggers (Smoke launchers already clear clingers slowly as a consumable; the cage is instant and costs battery); short orange-white arcs, a crack and a smell of hot metal in the sound. Costs a slice of the battery and has an 8 s cooldown, so it competes with overclock.
14. **Ram plough** (extends Plough): the driver sets the blade low, middle or high from the seat wheel. Low scoops bodies up and over the bonnet and lowers ram damage; high is a shield that stops shots and the dead at the front while the crew works behind a stopped truck, but while driving it hides the road just ahead and cuts air to the radiator (it overheats faster). The hinge is the module's own node.

## Stage 5: saves, bots, balance
15. **Bots:** add to the trip harness's job list: crank a stall, slam the bonnet, thump the horn, refit a lost part, throw a flare at night.
16. **Saves:** faults, lit flares and the noise field belong to the run. Flare count, lost parts, headlight health and plough position go into the truck save: bump it to **v7** with a tested migration from v6, and keep v6 saves loading.
17. **Netcode:** headlight health, the current fault, bonnet state, plough position and the lost-part mask go in the existing truck delta. Measure bytes per player in the worst fight; stay under 20 KB/s.
18. **Balance:** the testers play a Short trip on both tracks at Medium and a Long trip at Hard, and report how often faults land, whether each one is funny or just annoying, and whether the night is readable with one headlight and flares. Tune the fault odds and the warning times from that.
19. **Tests:** the fault schedule is the same for the same seed and the same input log; the driver's prediction applies each fault on the tick the server does; the limits in item 8 hold over 50 seeds; every lost part can be picked up and refitted; flares never take more than 4 moving lights; v6 to v7 migration.

## Gates
- Typecheck, build, `npm run test:server` and every `shared/test/*.test.ts` pass (one file at a time if timing tests flake in parallel).
- High holds 60 fps and Low 30 fps with the searchlight on, 4 flares lit and a fault firing in the worst fight on each track; draws stay under the Slice 15 lines.
- 0 correction spikes for driver and passengers at 100 ms and 5% loss through a stall, a gearbox jam, a bonnet slam and a shock-cage burst.
- The headless four-bot Short trip finishes on both tracks; `npm run stress` with 2 rooms is no worse than Slice 16.
- First download no bigger than after Slice 16.

## Finish
Update `log.md`, `decision.md` and `SETUP.md` (agentic deployment for Cloudflare and Firebase, plus the Lighthouse room server). Push `slice-17`, open a ready pull request into `main`, do not merge or deploy, and don't wait for the merge. End with plain text: what is new, the controls, five things to try first, and a ready-to-paste prompt for Josef's deployment agent (which holds the Cloudflare and Firebase keys and does all deploys; keep `ROOMS=2` on the Lighthouse box until a stress test on that box says otherwise).

## Note from 26 Dec, after Slice 16 (read before Stage 2)
Josef asked for more troubles, drifts and a view from outside with the Slice 16 work, so part of Stage 2 exists already. Check `log.md` ("Slice 16 Stages 2b to 4 and the car") and `decision.md`, and build on it:
- **Done:** items 0, 6 and 8, and of item 7 the backfire, stall, bonnet, horn, gearbox, electrics, coolant hose, oil, engine, clutch and tyre, plus a stuck throttle and loose wheel nuts (`shared/fault-kinds.ts`, `shared/faults.ts`, `T.FAULT`, `T.WARN`, `T.LEFT`). Seconds left are stored instead of `T.FAULT_AT`. Also item 7b without the module job, which goes between the fault and getting out.
- **Still to do:** bits that fall off and are bolted back on; an electrics job under the dash; bonnet-up repairs (item 9); the extra backfires without an exhaust; sparks and smoke of their own for each warning (now: stutter, flicker, a horn chirp and the blinking icon); maintenance that lowers the odds; faults in saves.
- **Drifts and the follow camera** are done (`T.DRIFT`, `client/src/chase.ts`, `client/src/skids.ts`). New modules must look right from outside as well.

## Stage 0, asked for by Josef on 26 Dec at night: fill the road (do this first)
Josef: the road still feels too empty. He wants more buildings and more types of them, as **good quality** models, with the speed kept.
- **More types** on both tracks: homes, shops, workshops, farm and industry buildings, roadside clutter. No two neighbours alike: vary parts, colours, damage and turn. No brands, real script, flags or religious buildings (`DONT-TOUCH.md`).
- **Fuller road:** clusters with a street front, yards and lone houses between them, a middle distance that is never bare. Measure it: the longest stretch without a building within 80 m of the road, before and after, on 6 seeds of each track.
- **Quality bar:** modelled in Sculta like the Stage 4 models: real wall thickness, window and door openings, roofs with edges, worn paint, baked shade, and a far version. Judge each from the driver's seat and up close in pictures before it goes in.
- **Speed:** stream them (`tools/sculta/stream/models.mjs`), instance them, share materials. The first download must not grow, streamed art stays under 6 MB a track, High stays at 60 fps and under 150 draws, Low under 95, and server tick times no worse. Everything solid is the same on server and client.
