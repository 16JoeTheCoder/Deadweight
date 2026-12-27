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
