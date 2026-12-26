# Deadweight Slice 16: Road Depth, Night Survival, 250 km/h Trucks, Co-op Heavy Battery & Sculta 3D Surroundings

Read `DONT-TOUCH.md` first (never edit or delete it), then `continuation.md`, `MAPS.md`, and the Post-Slice 15 entries in `log.md` and `decision.md`. Where older docs and this prompt differ, this prompt wins.

**Requires Slice 15 (and post-Slice 15 polish commit `084373f`).** Branch `slice-16` from `slice-15` (or `main` once PRs #15–#24 are merged).

Now that post-Slice 15 optimizations comfortably hold max FPS with generous frame headroom, this slice upgrades the driving survival loop, makes night & zombie pressure genuinely intense, makes vehicle controls/repairs feel great, and uses **Sculta 3D** with dedicated **Neon 4 High** builder agents to turn the empty stretches of road and cities into rich, believable environments.

---

## Stage 1: Vehicle Seat Selector, Night Cycle, Zombie Threat & Overclock Tuning

1. **Car Mode: Hold `X` to open seat-selection menu** (`client/src/game.ts`, `client/src/wheel.ts`, `shared/fleet.ts`, `shared/contracts.ts`):
   - While inside a vehicle (`Move.SEAT`), **holding `X` (`Btn.INTERACT`)** opens a clean radial/position picker showing every seat on the current truck (Driver, Front Passenger, Gunner/Turret, Bed Left/Right, Roof Platform, plus occupied/empty status and quick exit).
   - Moving the mouse / pressing a slot key and releasing `X` smoothly switches into the chosen free seat (or exits if exit is picked). Tap `X` retains fast contextual interact/exit behavior so nothing feels sluggish.
   - Predicted cleanly over `Op` / seat-swap wire messages with 0 correction spikes at 100 ms / 5% loss.

2. **Night is longer than day** (`shared/open.ts`, `shared/director.ts`, `client/src/stage.ts`):
   - Rebalance the Open Road / Dead Road / Long Haul day–night cycle so **night lasts noticeably longer than daytime** (e.g., ~60–65% night / dusk-to-dawn vs ~35–40% bright day).
   - Ensure truck headlights, gun lights (`L`), enemy tactical Fresnel outlines, and dark-road mood lighting shine during extended night stretches, and breakdown/horde tension peaks naturally at night.

3. **Zombies are stronger & scarier** (`shared/horde.ts`, `shared/tuning.ts`):
   - Buff zombie durability, stagger resistance, and melee/cling threat (while respecting the Easy / Medium / Hard difficulty multipliers in `shared/tuning.ts` so Easy remains forgiving, Medium is tense and fair, and Hard is relentless).
   - Strengthen Runners, Shamblers, Leapers, Hounds, and Abominations so hordes are a real threat when a truck stalls at night or when the squad stops on foot in a city.

4. **More frequent, meaningful truck breakdowns + fairer Overclock / Repair Q&A** (`shared/truck.ts`, `shared/fleet.ts`, `shared/mechanics.ts`, `shared/questions.ts`, `client/src/hud.ts`):
   - Increase mechanical wear & breakdown frequency (radiator boil-overs, alternator/battery drain, engine stalls, belt/fuel-line/sump failures), especially when pushing high speeds, ramming hordes, or running without maintenance — creating dramatic mid-night breakdowns where hordes close in while the crew defends and repairs.
   - Make **answering repair & overclock questions** noticeably more approachable and less frantic:
     - Longer answer timer window (more time to read and click/press the answer, especially under combat pressure).
     - Simpler, clearer question pool for mid-fight overclock/repair prompts (keep math/trivia crisp and fast to parse rather than overly obscure or punishing).
     - Gentler penalty for a wrong/missed answer (smaller setback instead of brutal reset/damage) while still rewarding fast accurate answers.

---

## Stage 2: Realistic 250 km/h Truck Physics & Engine Parts / Field Fixing

5. **Realistic top speed up to 250 km/h (`~69.4 m/s`)** (`shared/truck.ts`, `shared/fleet.ts`, `shared/driving.ts`, `client/src/trucks.ts`, `client/src/dash.ts`):
   - Rework transmission gearing (e.g. 6-speed gearbox or tuned ratios + overdrive/overclock), torque curve, aerodynamic drag, high-speed suspension stability, steering speed-sensitivity curve, and braking distance so the truck can legitimately reach **up to 250 km/h** on open highways (especially with engine/turbo upgrades or overclock) while still feeling grounded, heavy, and physically believable:
     - Real acceleration ramp (not instant arcade teleporting; high gears pull smoothly up to 250 km/h).
     - Speed-sensitive steering + downforce/roll damping so it stays controllable at 200–250 km/h without spinning out uncontrollably on small inputs, yet crashes and sharp turns at high speed have real momentum and consequences.
     - High-speed heat buildup, fuel consumption curve, and engine strain that tie directly into breakdowns and the need for engine parts.
     - Update dashboard speedometer (`client/src/dash.ts`) and camera FOV/wind rush (`client/src/game.ts`) cleanly up to 250 km/h.
     - Keep 240 Hz substeps deterministic and verify 0 driver/passenger correction spikes and no collision tunneling at 250 km/h (~1.15 m/tick at 60 Hz — check swept bounds and chunk streaming lookahead!).

6. **Engine parts & roadside/city repair loop** (`shared/truck.ts`, `shared/fleet.ts`, `shared/workshop.ts`, `shared/open.ts`, `shared/upgrades.ts`):
   - Add tangible **engine & vehicle spare parts** (e.g., spark plugs/alternator, radiator hose/core, fuel pump, starter/drive belt, spare battery) scavenged from cities, garages, gas stations, wrecks, and supply stops (or kept in the truck bed/trunk).
   - When the truck breaks down in the middle of the night:
     - Specific component fails visibly/audibly (steam, sputtering, dead electrics, engine smoke).
     - Crew must hold off incoming night zombie hordes while diagnosing/installing a replacement part or performing a field patch repair to get rolling again.

---

## Stage 3: City Pit-Stops — Gas Stations, Power Stations & Two-Person Co-op Heavy Battery Carry

7. **Cities with purposeful stops: Gas Stations & Power Stations** (`shared/gen/roadside.ts`, `shared/gen/town.ts`, `shared/open.ts`, `shared/fleet.ts`):
   - Guarantee meaningful highway city/town stops with clearly signed, visually distinct **Gas Stations** (fuel pumps / refueling hoses / jerrycans) and **Power Stations / Substations** (charging bays / heavy truck-grade battery cells).
   - Running low on fuel or truck/squad charge pushes the crew to pull off the highway into a zombie-infested city, clear a route, refuel at the gas station, and fetch a recharged heavy battery from the power station.

8. **Two-Person Co-op Heavy Battery Carry (while still shooting!)** (`shared/player.ts`, `shared/world.ts`, `shared/arsenal.ts`, `shared/fleet.ts`, `shared/net.ts`, `client/src/soldier.ts`, `client/src/game.ts`):
   - The power-station **Heavy Battery** is far too heavy for a single robot to sprint with (solo carry either cannot lift it or barely drags it at a crawl; designed for **two players / robot teammates carrying it together**, one at each handle/end).
   - **Coordinated two-carrier physics**:
     - Both carriers tether to opposite ends of the heavy battery (`batteryId` / shared carry state in `shared/`).
     - **Directional teamwork**: when both carriers move in the **same direction**, they walk briskly and smoothly together; if they pull in opposite directions or drift apart, speed drops sharply and a clear HUD tension/direction indicator shows where your partner is pulling so both players coordinate their route back to the truck.
     - **Active combat while carrying**: both carriers keep **one hand on the battery and their weapon up in the other hand** (one-handed firing/reloading rules already exist in `shared/player.ts`!), so they must cover different firing arcs (e.g. front carrier watches ahead, rear carrier watches flanks/tail) and coordinate movement while fighting off city zombies!
     - **Single-player / bot support**: AI squadmates (`shared/ai.ts`, `shared/squad.ts`) automatically step up to grab the other end of the heavy battery when the player grabs it (and match the player's movement direction while shooting nearby zombies), so solo and small-group runs work seamlessly too.
     - Full client prediction + 100 ms / 5% loss netcode verification so neither carrier rubber-bands while co-carrying.

---

## Stage 4: Rich Surroundings Built with Sculta 3D (Spawn Neon 4 High Builder Agents)

9. **Populate empty surroundings using Sculta 3D (`sculta_eval` / `sculta_export` / `tools/sculta/`)**:
   - **Orchestration instruction**: Spawn dedicated **Gemini Neon (High)** (`Neon 4 High`) parallel builder agents specifically to design, sculpt, inspect (`sculta_inspect`), and export (`sculta_export`) high-craft modular 3D environment props and landmarks via **Sculta 3D**, taking advantage of the huge FPS headroom we now have while keeping draw calls low via thin-instancing and chunk merging!
   - **Target asset & dressing packs** (split cleanly across parallel Neon 4 High agents):
     - **Agent A — Roadside & Highway Infrastructure**: weathered billboards, overhead highway gantries, mileposts, rusted guardrails, broken power pylons & sagging utility poles, road barriers, wrecked sedans/vans/semi-trailers, roadside shacks, bus stops, and streetlamps.
     - **Agent B — City Gas Stations & Power Stations**: detailed canopy gas station (fuel island, pumps, signage, convenience store shells, oil drums, tire stacks) and industrial power station / substation (transformer banks, ceramic insulators, battery charging cradle, heavy co-op battery prop with dual handles, chain-link perimeter, floodlight towers).
     - **Agent C — Biome Flora, Rocks & Terrain Landmarks**: Desert (layered sandstone boulders, canyon mesas, dry scrub clusters, dead palms, water towers, oil pumpjacks, rusted silos) and Europe (pine/dead-oak groves, stone walls, concrete bus shelters, industrial chimneys, rail crossings, ruined facades, shipping containers).
     - **Agent D — Integration, Instancing & Budget Verification**: wire exported GLBs/meshes into `client/src/scenery-things.ts`, `client/src/ground.ts`, `shared/gen/roadside.ts`, and `shared/gen/props.ts` using thin instances / chunk batching so dense surroundings stay smooth at **60+ fps on High** (and gracefully scale density down on Low) without blowing the download or GPU memory budget.

---

## Gates & Verification
- `npm run typecheck`, `npm run build`, `npm run test:server`, and all `shared/test/*.test.ts` pass cleanly (plus new tests for: hold-X seat selection, longer night cycle, tougher zombies, 250 km/h truck physics without tunneling, engine part breakdown/repair, easier overclock quiz timing, and 2-carrier co-op heavy battery movement + shooting at 100 ms / 5% loss).
- Live browser verification on High & Low: smooth high FPS even with dense Sculta 3D surroundings, 0 WebGL/console errors, readable night lighting + enemy outlines, working hold-X seat wheel, working 250 km/h highway drive, and working gas station + power station co-op battery retrieval.

---

## Amendment, 26 Dec 2026 afternoon (planning chat, agreed with Josef; overrides Stages 1 to 4 above where they differ)

Stages 1 and 2 are built (`e32e91b`) and are now on `main`. Branch `slice-16` from `main` (it already holds Stages 1 and 2) and do Stage 2b, then Stages 3 and 4 as amended here. `DONT-TOUCH.md` "Plan from 26 Dec afternoon" is the overall plan; read it.

### Team (Josef's rule for Slices 16 to 19)
You are the lead (**Opus 5.6**) and the only one who commits. Builders for the main work are **Opus 5.6**: **Sim** owns `shared/` and `server/`, **Client** owns `client/src/`. **Sonnet 5.6** builders take only menial work: wiring exported GLBs into tables, test boilerplate, tuning tables, renames, docs. **Haiku 5.5** testers never edit code: they run typecheck, tests and build, play the production build in real Chromium with real input (two windows for co-op), capture frames, measure and report defects with steps. This replaces the Gemini Neon agents named in Stage 4 above; use them only if Josef says so. A stage is done when its gate passes and the testers' defects are fixed or written in `log.md`.

### Stage 2b: slow the truck down (new, do first; tag `s16-stage2b`)
Josef (26 Dec): 250 km/h is far too fast. The truck becomes slow, unreliable and comically broken. Slice 17 builds the unreliable, comic part. This stage only sets the speed, because the stations, landmark spacing and pursuit in Stages 3 and 4 depend on it. The 250 km/h targets in Stage 2 above are overturned.
1. **Targets** (`shared/truck.ts`, loaded with four robots, flat road): healthy engine tops out at **95 to 100 km/h** (26.4 to 27.8 m/s) in 5th; 0 to 60 km/h in about 9 to 11 s; reverse about 20 km/h. Overclock and turbo (`ocBoost`, `T.BOOST`) give a burst to **115 to 120 km/h for at most about 6 s**, then heat. An engine at half health tops out near 70 km/h. Get there with the final drive, the ratios, the rev limit (back to about 5,200) and a lower torque peak, not with extra drag. Things in `shared/truck.ts` that hold today's speed and must change: the hard governor (`capV` 69.5 / 73.5 m/s with drag of 85 times the excess, about line 288) goes or drops to just above the new targets; `ocBoost = 1.35` scales both the rev limit and the torque, so with a 5,200 limit it would let 5th reach about 130 km/h: set it near 1.2; overclock lasts about 7 s at `BANK = 0` (`0.14 / (1 + BANK)` a second) and longer with the Battery bank, so give the burst its own timer of about 6 s. The file header says 240 Hz substeps but `SUB = 5` is 300 Hz: fix the comment. It should feel like an old, overloaded pickup that strains, not a sports car.
2. Remove the high-speed downforce block (it actually starts at 25 m/s, not 140 km/h); keep only the roll damping that is still needed at the new speeds. Keep `SUB = 5` unless 4 keeps every test green and lowers the stress-test tick time; write the choice in `decision.md`.
3. **Dash and camera** (`client/src/dash.ts`, `client/src/game.ts`): speedometer to 140 km/h with the last 20 shaded (the scale divides by 260 today in `dash.ts` lines 38 and 64); tach to the rev limit plus 1,000. FOV rush and wind roar scale to the new top speed (full effect at about 110 km/h, so the burst feels fast).
4. **Re-check everything tuned to speed:** pursuit and raider cars stay a little faster than the truck's top speed, so the truck cannot simply outrun them; Runners (about 7 to 8 m/s) can catch a truck below about 30 km/h; ram damage (`BODY_COST`) and radiator wear rescaled to the new impact speeds; breakdown wear tied to revs and heat, not km/h; chunk prefetch still 2 km (72 s at top speed). Keep the Slice 12 run lengths and the 100 km cap by changing leg lengths and stop spacing, never by making the truck faster; write the new average speed and leg times in `decision.md`.
5. **Tests:** `driving.test.ts` "the automatic box runs through all gears and back without stalling" fails on `main` today (gear 5 after braking, from the 250 km/h retune) and must pass. Add tests: flat-road top speed in [26, 28.5] m/s; burst never above 33.5 m/s; half-health engine at most 20 m/s; update `slice16.test.ts` truck expectations.
**Gate:** every test green (run test files one at a time if two timing tests flake in parallel); a tester drives 5 minutes of Short Open Road and 5 of Dead Road and reports how the speed feels; 0 correction spikes for driver and passenger at 100 ms and 5% loss.

### Stage 3 changes
- **Stop spacing at the new speed:** a gas station about every 6 to 8 km; fuel burn tuned so a Short trip needs 1 or 2 fuel stops and a Long trip 3 or 4. A power station in every city and one in every second town.
- **Callouts while carrying** (agreed 26 Dec): a tap on the existing ping key while carrying the heavy battery sends one of three context callouts ("Left!", "Back to the truck!", "Drop and shoot!"), picked by the look direction; no new key. Build the ground direction arrow only if the testers report that carrying feels bad.
- Build Stage 3 with placeholder station meshes and swap in Stage 4's art when it lands.

### Stage 4 changes
- **Build real streaming first** (the critic found `client/src/region-stream.ts` only opens a cache and fakes its uploads, and everything in `client/public/` ships in `dist`): a small on-demand loader that fetches packs from `client/public/assets/stream/<pack>/` with versioned file names, keeps them in Cache Storage and hands them to the region streamer; nothing under `assets/stream/` is fetched at start. Add `npm run size`, which prints the gzipped `dist` total without `assets/stream/**` (the first download) and the stream total per track. Every later slice puts new art under `assets/stream/` and checks `npm run size`.
- **Hero landmarks** (Josef asked, 26 Dec): 2 or 3 per region kit on both tracks, about one every 5 to 8 km (one every 4 to 7 minutes at the new average speed). They are the near, drive-past versions of the far-layer silhouettes plus new ones: a collapsed overpass you drive under, a buzzing roadside motel sign with a made-up name, a broken wind turbine still slowly turning, a giant water tower, a radio mast, a dockyard crane, a stranded ferry on a dry lake bed. Each is seen first on the far layer (already anchored in 64-bit world coordinates), then streamed in as a near model about 600 m out and cross-faded with its silhouette so nothing pops. At most 2 draw calls and 15,000 triangles each near; one moving part at most (turbine blades, sign flicker). Content rules hold: no real brands, flags, insignia, religious buildings or readable real script.
- **Builders:** Opus 5.6 sculpts the hero landmarks and the gas and power stations in Sculta 3D; Sonnet 5.6 sculpts bulk roadside props and wires every exported GLB in with thin instances.
- **Download budget:** the first download is at the 40 MB limit already, so all new art streams with its region kit (Cache Storage, as Slice 13) and adds nothing to the first download. Write the streamed size per track in `log.md`; keep it under 25 MB per track.

### Gates added
- First download (raw `client/dist` minus streamed region packs) is not bigger than before this slice.
- **Trip harness** (planning-chat addition): build `shared/test/trip.test.ts` (or `tools/trip.mjs` if it is too slow for the test run) that runs a headless four-bot crew through a full Short trip on each track with a wall-time limit, using the bot driver (`driver.ts` Pilot) and crew AI, and a fixed list of bot jobs: drive, refuel at a gas station, carry the heavy battery with a second bot, repair with Spare engine parts. It fails on a softlock, a stuck truck or a lost run. Each later slice adds its new jobs to the bots and to this list.
- `npm run stress` with 2 rooms is no worse than the Slice 15 after table in `log.md`.

### Finish
Update `log.md`, `decision.md` and `SETUP.md` (agentic deployment for Cloudflare and Firebase, plus the Lighthouse room server). Push `slice-16`, open a ready pull request into `main`, do not merge or deploy, and don't wait for the merge. End with plain text: what is new, the controls, five things to try first, and a ready-to-paste prompt for Josef's deployment agent (which holds the Cloudflare and Firebase keys and does all deploys; keep `ROOMS=2` on the Lighthouse box until a stress test on that box says otherwise).
