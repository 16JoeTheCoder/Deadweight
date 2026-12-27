# Decisions: Slice 2 (rebuild)

Slice 1's code and notes are kept at the git tag `slice1`. Every number below lives in `shared/tuning.ts`; press `` ` `` in development for live sliders.

## Architecture
- **All gameplay is in `shared/`** (60 Hz, commands in, state out). The client only draws. `PlayerState` is one flat struct of numbers rounded to 32-bit floats, so client and server replay bit for bit and quantising never causes corrections.
- **Direct transport = the loopback with zero delay**, not a second code path. Prediction, reconciliation and interpolation always run, so single player exercises the multiplayer code. `?net=100,5` in the address adds 100 ms round trip and 5% loss.
- Snapshots go out at 30 Hz. Events are resent until acknowledged and play once, by id. Replays never emit events.
- **Lag compensation stops at 200 ms**, as asked. Others are drawn about 67 ms late, so hits are fully compensated to roughly 100 ms round trip. At 200 ms round trip the total delay exceeds the cap and shots at runners must be led.
- **Havok, the Babylon loaders and the GUI package are gone.** Collision is our own swept capsule; the GLB reader is about 60 lines; the HUD is HTML.
- **WebGL2 only.** WebGPU was a second renderer to test for no visible gain.
- `server/` is untouched and not part of the build or typecheck. It never imported `shared/`, but its `tsconfig.json` includes `../shared`, so its own typecheck now also reads the new files and may complain. Fix that when the server is built (Slice 7).

## Movement
- Numbers carried over from Slice 1, checked against recordings of it (`shared/test/parity.test.ts`). Speeds and jump height match. The one loosened case is running off a ledge: the full capsule foot now holds an edge slightly longer, up to 0.63 m of drift at the end of that trace.
- `C` slides when fast and crouches when slow. Ctrl is bound to nothing.
- Wall-runs turn the view with the wall around corners. A wall-jump still works 0.15 s after leaving the wall.
- **Grapple:** hold `E` to stay attached, release to let go with your speed. Any wall within 42 m works; anchors (pole tops, roof corners) pull the aim within 10 degrees and show a diamond. Gravity is 60% on the rope, so swings carry.
- Reeling in to a ledge climbs you onto it by itself for 0.8 s, unless you steer away. (Added after a playtest fell short of the roof.)
- One arm is enough to grapple; none blocks it.

## Body and limbs
- The mannequin is cut offline into head, torso, arms and legs with capped cuts. Clips present cover idle, walk, jog, sprint, crouch, jump, slide, death and more; strafing, wall-run lean, mantle hold, long-gun holds and limping are procedural.
- An intact body is one draw call. A severed part is baked from the current pose on the CPU.
- Hitboxes come from `shared/poses.ts`, never from drawn bones.
- **`F` moves only your own limbs and plates now**: tap throws a loose limb, hold recalls. Slice 1's throwing of crates and dropped rifles is dropped; props and weapon pickup belong to Slice 4.
- Losing both arms puts the gun away until one returns. The gun falls beside the body on death.
- Naming: "reactor" is now "pull charge". `goreProfile` is removed, since there is only one look: clean cuts and dust.

## Guns
- Rifle, shotgun, pistol on `1` `2` `3` or the wheel. Rifle and pistol shots are projectiles (420 and 260 m/s) with drop; the shotgun fires 8 pellets.
- Aiming places the gun's own sight on the screen centre from its geometry, so any new gun needs only its attach points (since Slice 3 A3 these come from the build, see `shared/gunsmith.ts`).
- Reload works at any point, including between shots, and starts by itself when empty.
- An ammo counter stays for now; the magazine check is Slice 4.

## Assets
- Gunshots come from `Prepared SFX Library`, which has no licence file. It appears to be The Free Firearm Sound Library (CC0). Confirm before a public release; the note is in `client/public/assets/sfx/`.
- Reload sounds are built from Kenney impacts, as the library has none.
- `tools/` holds the scripts that made the assets. They need the raw packs, which are deleted after this slice; download them again to rerun. No build step uses them.

## Rendering fix worth knowing
- Babylon's unused contact-hardening shadow code fails to compile on Chrome's OpenGL backend with an NVIDIA card, which left the screen blank. `client/src/stage.ts` cuts it out before any shader is built. If a Babylon upgrade changes that file, test with `--use-angle=gl`.

# Decisions: Slice 3, part A1

## Aim
- Shots are solved from the eye in shared code: the camera ray finds what the crosshair is on, then the gun fires at that point. Both sides run it, so a third-person shot lands on the crosshair without the client reporting a hit. The shoulder camera's ray starts level with the eye, so nothing behind you can be hit.
- When cover blocks the gun but not the camera, a marker shows where the round really stops.
- Rewind was one tick off between what a client drew and what the server checked; both now look at the same moment.

## Menu and test modes
- Start menu with Compound, Grapple Yard and Sandbox. Changing level rebuilds the world in place. The menu pauses the local game.
- `G` back to start, `B` adds a dummy (sandbox), `H` shows controls, `F7` hurts you (testing). Ctrl and Esc cannot be bound. Binding a key that is in use swaps the two.
- The mouse is read by us alone; Babylon's own pointer handling is off, because it stopped the browser sending clicks.

## Grapple
- Hook flies at 220 m/s and reels at 32 m/s. Arrival is capped at 11 m/s so you land on roofs. `A`/`D` swing, `S` holds the rope length, Space jumps off and then gives one air boost.
- Hold `E` on an enemy to fly in; tap (under 0.2 s) to tear a limb off after 0.32 s. A hit on the head or torso takes the nearest arm or leg. The limb flies back to you.
- Only the left arm carries the launcher. Without it there is no grapple. The right hand can still shoot, less accurately; reload waits until you let go.
- Scenery ropes are not cut when something passes between; ropes on enemies are.
- A kick above 9 m/s hurts more, above 20 m/s it takes a limb. Very heavy targets throw you back.

## Gore
- Client only, all from fixed pools: 320 marks, 28 pools of blood, 14 spraying stumps. The oldest is reused. Fewer particles beyond 14 m and 30 m. Small plates cast no shadow, and only the newest 12 loose parts do.
- Humans bleed red and show flesh and bone at the cut; robots spark and leak dark fluid. Turning gore off removes marks at once.
- Robots have dark metal skin, a pale faceplate and the forearm launcher; humans have bare skin.

## Network
- 24 bodies went over 20 KB/s. Fields at rest are now left out, and events go out twice instead of until confirmed, with a full repeat only if confirmations stall.

## Assets
- `sculta-3d` 0.5.0 (GPL) is a pinned build-time tool only. The launcher and hook come from `tools/sculta/`; the game loads the finished GLB and never imports it.
- The yard and compound have solid outer ground, and anything beyond 140 m or 12 m below returns to the start.

# Decisions: Slice 3, part A2

Items 4 (reloads, jams, heat) and 5 (recoil, high-ready run) landed in one commit, because they share the same state and animation code.

## Recoil and spread
- Each gun has a fixed recoil path: the same burst climbs and drifts the same way, so it can be learned. The path resets when you let go. A small random part stays on top.
- Machines hold steadier than humans (0.72 of the recoil). A lost arm or a hurt arm makes it worse.

## Heat
- Barrels heat per shot and cool on their own. At full heat the gun locks and frees itself at 62%. Heat widens the spread and raises the jam chance. Hot barrels steam and glow, more so when the shooter is wet with blood or fluid.

## Jams
- A jam blocks firing until you tap `R`. Clearing costs the stuck round. Heat and arm damage make jams likelier. Both jams and overheating can be switched off in the settings.

## Reloads
- Rounds count from the moment the magazine is seated: 62% of the way through a reload with a round chambered, 84% after running dry. Firing, sprinting or switching guns breaks off a reload; after running dry only switching does.
- Rifle and pistol hold one extra round when topped up with one chambered. The shotgun loads shell by shell and can be stopped to fire.
- One arm takes twice as long. Several variations per reload are picked from the shared seed, so everyone sees the same one.

## Running
- The gun is carried barrel up and close to the chest. Firing from a run waits until it is level, and a click made on the way is remembered. Measured at 176 to 188 ms.

## Network
- Other players' look angle up and down is sent more coarsely (under half a degree of error). Their shots still carry exact angles.

# Decisions: Slice 3, part A3

## Builds
- A gun is a tree of parts. `shared/parts.ts` lists every part with its size, mounts and effects; `shared/gunsmith.ts` turns a build into the numbers, the attach points and the reasons for refusal. The simulation, the bench and the drawing all read the same result.
- Refusals come from two checks: the mount itself (an AK handguard does not go on a carbine barrel nut) and the whole gun (a 15 in handguard covers the threads of a 14.5 in barrel).
- The parts table is append-only. Builds are saved and sent as positions in it, so reordering it would change people's saved guns.
- Swapping a part keeps everything on it that still fits.
- You carry two long guns and a sidearm. Changing one takes effect at once, loaded and cold. Part B must decide when that is allowed.
- Noise is only stored. Lasers and lights change the numbers but draw no beam yet.

## Models
- All seven platforms are code (`tools/sculta/guns/`), made with `sculta-3d` 0.5.0 at build time. One carbine was finished and checked in the game before the others were started. No Blender and no Quaternius models are used.
- One file, `parts.glb`, holds every part. A build is merged on loading into at most a few moving groups; other players see a merged version under 2,000 triangles.
- Colour and finish (metal, steel, polymer, wood, rubber, wear) are stored per corner, and a shader adds the grain and worn edges. There are no textures.
- Folding iron sights lie flat when an optic is fitted. Magnified scopes show a sharp circle with a bold crosshair, blur everything around it, and hide the gun and arms.

## Bench
- It has its own scene on the same renderer, and the game is not drawn while it is open.
- Josef's call: few words. Parts show short plus and minus tags, eight numbers are on screen and the rest are behind More, and parts made for other guns are not listed. Only a clash within the gun shows a reason.
- The gun stands on a workbench in a small room. Left drag turns the view; holding the right button looks around and WASD flies, Q and E go down and up, Shift is faster. Shift-drag or middle-drag slides the view.
- A required part can be taken off to look at the gun, but the gun cannot be saved or carried until it is complete.

## Network
- Builds are sent only when they change, and repeated until confirmed.

# Decisions: Slice 4

## Bodies
- There is no health bar in the rules any more. Each part has its own condition; lost limbs drain blood or fluid. People die of it, machines shut down and can be started again.
- A machine whose body is finished goes on as a head. Only the head being destroyed, or giving up, is the end. This replaces "take over a squadmate" while your own head survives.
- The interact key does one thing on a tap and another on a hold, and the screen names the one on offer. That kept eight new actions on one key.
- A machine that beeps can be started by anyone who holds the key beside it, or carried home after a tap.
- The rebuild station at the locker can be used again and again. Its cost is time and half-strength parts.
- Stray friendly fire hurts only a machine's limbs, at a third of the damage. Friends are never killed by it.
- Standing on each other was left out: it needs moving floors in the prediction code.

## Fighters
- Every fighter uses the same controls, senses and physics as a player. They know only what they saw, heard or were told, and forget it.
- Difficulty comes from reaction time, aim that settles slowly and nerves under fire. The evolved networks can only nudge tactical choices within limits; they cannot touch aim or reactions.
- The networks read ratios and distances from the map around them, never coordinates, and are trained and judged on generated maps they have not seen. A result that does not beat the hand-written tactics on unseen maps is thrown away.
- When every way in is watched, a wave comes in at the farthest one after a few seconds. Fair is better than never.
- Enemy marksmen glint before they fire, rockets are slow enough to sidestep, and a jammer carries tall antennas, so each has an answer you can see.

## Performance
- The simulation and all minds run in a web worker, so a slow drawing frame does not slow the fight.
- Sight checks are the main cost of the minds. They are spread over ticks and use a cheaper test than bullets do.
- Far bodies are sent every second snapshot and far guns are drawn as one mesh.

## The road trip
- A leg is named by four numbers. Every browser builds it from those; no level is ever sent.
- Fuel makes the route a choice: it is always marked and always there twice, so running dry is the player's doing.
- Lying low is one rule, not a mode: crouch and hold fire, heat falls, and the squad copies you.
- Nobody drives off without their friends. The exit sign counts who has arrived.
- Teammates shoot better than any enemy (1.35 against 0.42 to 0.7). They are there to help, not to be protected.
- Two rounds of evolved networks did not beat the hand-written tactics on unseen maps, so none ships. The hooks stay.
- Signs over words: one hand-drawn icon set for menus, truck, map and field. A word appears only where the icon alone would be a guess.

## Friends
- Josef has a small server (2 cores, 2 GB), so rooms run there and the server decides everything. This replaces browsers connecting to each other, and with it the relay and signalling services. At most 6 people in a room; machines fill the rest.
- No accounts. A name and settings live in the browser.
- One Node program does it all: the page, the rooms, the fights. One dependency (`ws`). Every fight runs on a thread of its own, so building a map or a crash in one room is not felt in another, and both cores are used.
- WebSocket, not UDP: it needs no extra ports or services and works everywhere. The price is that a lost packet holds up the ones behind it, so the server skips pictures of the world for a line that is behind instead of queueing them.
- Six letters and digits, without the ones that look alike. A wrong code can be tried 12 times a minute per address. A seat waits 3 minutes for its owner, an empty room 30, a fight without anybody one minute. When the host leaves, the next person is host. An address may hold two rooms.
- A seat number is the number of the machine in the truck, so everyone keeps their own body through a run. Machines carry on with the bodies of people who left.
- Rooms are open: whoever has the code walks in at any time. In a fight a newcomer gets the best machine (standing, most limbs, least damage, most power); somebody returning gets their own body back.
- The host picks the road and answers the radio; everybody may mend, fit and trade limbs. Every action goes through one checked list (`TRUCK` in `shared/run.ts`), also in single player.
- Nothing is stored on the server. Every player's browser keeps the run as of the last truck, and whoever makes the next room brings it along.
- Friends always start with stock guns or their own builds from the bench. Unlocks are not counted in a run with friends.

## Rim of the map
- A swing over the edge used to end in the void. A level now lists its squares and nobody gets further than the top of the rim. It is part of movement, so prediction agrees.

# Decisions: Slice 7

- **Cover** is one rule for people and machines: the same key, the same walls. Third person while in it, since first person shows only the wall.
- **The rope** is a pendulum under full gravity. It costs a rest of 4 s, so a swing is a choice and not a way of walking.
- **People are frail, so there are more of them.** They got better aim, never faster hands. Difficulty per act is one number (`SHARP` in `shared/road.ts`), set by 200 machine legs per act on seeds not used for tuning.
- **Looks** come from the crew name alone, packed in one number, and are built into the body's own mesh, so they cost no draw call.
- **The truck screen is 3D, its rules did not change:** everything still goes through `TRUCK` in `shared/run.ts`.
- **The pickup** is built from a table of sizes in millimetres, with its own pieces for whatever opens, turns or breaks. Slice 8 goes on from it.
- **Path searches share one queue,** nearest to a person first, with a limit per tick. Shared distance fields were measured and left out: they would have saved 6% of the work.
- **Far fighters think four times less often.** 200 legs per act each way showed no difference in who wins.
- **Not drawn is better than drawn cheaply:** what is out of the picture or too far to make out is switched off, sooner on Low.
- **Rooms are kept on the server's disk now** (this replaces "Nothing is stored on the server" from Slice 6), so a restart does not end a run: code, names, the run and a hash of each seat's key, no addresses.

# Decisions: Slice 8

- **Open Road is the main mode** (Short ~15.4 km / ~30 min and Long ~30.7 km / ~60 min); existing Road Trip legs, Extraction, Holdout, and Skirmish stay playable.
- **Floating local frame** rebases every ~1 km in whole 128 m chunks; snapshot carries the origin chunk so clients shift immediately on the same tick with zero drift past 30 km.
- **240 Hz rigid-body suspension** runs inside the 60 Hz tick (4 substeps, 1 ray/wheel/tick, zero allocations) identically on server and driver prediction; passengers shoot from the server's truck pose history at their view tick.
- **Truck scaled to 1.18x** (`6.25 × 2.18 × 2.12 m`, `2650 kg`, `1.94 × 2.03 m` bed) so six robots fit cleanly onto one vehicle when an emergency destroys the second truck, while keeping the mounted gun and robot bodies 1:1.
- **Crash damage split**: server owns authoritative impacts (8-byte dents, max 32, saved in Save v3 and synced to late joiners) and mechanical wear/glass breakage; client runs a ~200-node / ~800-beam crumple cage (54-node on Low, max 1 active) that sleeps after 0.34 s at 0 ms/frame.
- **Old paper map on `M`** is generated from the seed with out-of-date blocked forks still drawn open and **no GPS line**, preserving desert navigation.
- **Trucks per squad**: 1–4 players start with 1 truck, 5–6 with 2 (`?trucks=2` forces 2 for testing). Losing one of two piles the crew into the survivor; losing the last truck or restarting the server resumes at the last checkpoint (Save v3, migrating v1 & v2).
- **Redeploy rule**: `SIGTERM` waits until every occupied room is at a truck, lobby, or checkpoint, or up to 10 minutes (`NOTICE=600`).

# Decisions: Slice 9 (Dead Road)

- **Separate light zombie pool (`shared/horde.ts`)**: ids `64..254` with a generation byte leave player/fighter ids `< 63` untouched and keep event `who` as 1 byte. Spatial hash grid (`8 m` cells) keeps machine-gun fire cheap; lag-compensated shots (`back > 0`) scan live slots (`<= 80`) directly so fast `8.5 m/s` runners never drop a hit across a cell boundary.
- **No new `Move` value**: pinning lives in `PlayerState` (`pinned`, `struggle`, `pinGrace`, `sacHold`). Struggle taps reuse `Btn.JUMP` rising edges in the already-redundant command stream; limb sacrifice reuses holding `F` (`Btn.MAGNET`) to sever an arm and burst free. Grabbed robot heads remain `Move.HEAD` with `on = 0` while the zombie holds `haulHead`.
- **Compact zombie wire format (`shared/net.ts`)**: appended only when `w.horde` is live (0 bytes in non-zombie modes). 10-byte live bitmask + 6 bytes/zombie (13-bit anchor-relative X/Z, 6-bit yaw, 4-bit state, 3-bit kind; optional `dy` only while leaping/climbing/clinging; optional `mask` only when damaged) at 15 Hz near / 5 Hz far keeps 60-zombie snapshots under 1,200 B and `< 25 KB/s`.
- **Thin-instanced crowd (`client/src/crowd.ts`)**: Runners, pile bodies, Yoke, Trawler, Landslide, and weak-point markers render in **6 draw calls** total with 16 weathered tints and 30 fps pose-snapping cadence, plus up to 6 action-selected hero slots.
- **Deterministic set pieces & Save v4**: `planSetPieces()` enforces no duplicates, `>= 3 km` spacing, and `>= 2 km` end margins (dropping rather than squeezing). `BridgeCollapse` announces span drop ticks ahead so client and server switch each span on the exact same tick. Save v4 migrates v1–v3 and records used set pieces, truck upgrades, and nests burned.
- **Adding new fusions later (item 17)**: Every abomination is defined as data in `ABOM_DEFS` (`shared/horde.ts`) and built from `art/zombies/src/abom-kit.mjs` on the shared 3-LOD (`near`/`mid`/`far`) pipeline. Adding a new fusion requires: (1) one `ABOM_DEFS` entry (body count, slot cost = 4, scale, HP, weak-point offset/radius, unlock times, `pushesTruck`, `unique`), (2) one build recipe in `abom-kit.mjs` (~150–300 KB far/mid GLB), and (3) one thin-instanced mesh slot in `client/src/crowd.ts` (+1 draw call, 0 wire changes while `kind <= 7`).

# Decisions: Slice 10

- **Ultimates as damage and navigation volumes (`shared/ultimates.ts`)**: All 12 ultimates (`ORBITAL_STRIKE`, `ARC_BLAST`, `MAGNET_STORM`, `TITAN_FRAME`, `BLACK_HOLE`, `CRYO_WAVE`, `CHAIN_LIGHTNING`, `RAIL_LANCE`, `FAULT_LINE`, `PART_SWARM`, `REBIRTH`, `STASIS_FIELD`) operate as deterministic damage/force/navigation volumes rather than editing static world colliders. `FAULT_LINE` is a hazard/slow/nav-barrier strip; `STASIS_FIELD` holds up to 96 squad bullets and releases them onto current positions; `CRYO_WAVE` allows a truck ram to shatter frozen targets with zero truck damage.
- **Battery safety floor (`LOW_POWER = 20`)**: Firing an ultimate, feeding a teammate's ultimate (up to +50% radius/size), and draining riders into truck overclock all refuse to drop any robot below `LOW_POWER = 20` so players are never left stranded in a dead shell.
- **Ultimate keybind (`Digit4`) and accessibility (`reduceFlashes`)**: `power` binds to `Digit4` (migrated once on old key saves without clashing with any existing bind). "The Moment" hit-stop (`0.15 s`) runs only on the caster's screen and NEVER on a driver, and `reduceFlashes` cuts high-contrast screen flash intensity.
- **Written question pack & fair 2-mechanic timing (`tools/build-questions.mjs`, `shared/questions.ts`, `shared/mechanics.ts`)**: `client/public/data/questions.json` is built offline and second-pass verified (`3,330` kept, `143` dropped, `249 KB`) across all 10 subjects with zero politics, religion, real groups, or current events, plus unlimited seeded runtime math questions. Up to 2 mechanics repair one truck at `0.85×` each (`1.7×` combined). Repair windows compensate for RTT + command queue up to `15` ticks (`0.25 s`) so 0 ms and 100 ms / 5% loss stay within 50 ms.
- **Truck Overclock in driver prediction (`shared/truck.ts`, `shared/driving.ts`, `shared/net.ts`)**: Overclock charge lives in `TruckState[T.OC]` (`0..1`), and the driver's boost input (`ShiftLeft`) rides in bit 5 (`32`) of `cmd.drive` (`& 47` in `shared/net.ts`). Because `stepTruck` consumes `T.OC` directly, driver prediction replays overclock boost (`+35%` torque & top speed, `2×` fuel burn, `+4.4` heat rate) with zero correction spikes at 100 ms & 5% loss.
- **The Long Haul, 8 regions, 34 encounters & The Giant (`shared/gen/regions.ts`, `shared/gen/encounters.ts`, `shared/long-haul.ts`)**: Regions rotate every 3.5 km across 8 biomes with region-specific towns/cities (4 sizes × 4 layout patterns). `EncounterDirector` draws from 34 encounters across 7 categories with `>= 10 km` repeat spacing and a `< 90 s` dead-air trigger (`maxQuietS < 120 s`). The Giant appears at most once per run after 15 km on the horizon for ~10 min and falls at a dam/bridge/refinery when both legs drop.
- **Save version 5 (`shared/run.ts`, `shared/road-types.ts`)**: Bumps save format to v5 (migrating v1–v4 cleanly), adding `mode: 'haul'`, `region`, `bestDistance`, `giantSeen`, `encountersUsed`, and `crewUlts`.

# Decisions: Quality pass A

- **New bodies come back at the truck** (in a seat if it is moving), and machines left more than 90 m behind are put back aboard. Walking after a truck is never fun, and one straggler made the server build kilometres of road in one tick.
- **Speed is not free.** Each of the dead hit above 47 km/h costs 1.4% of a radiator and 1.5% of the speed; leapers may land on the truck instead. Machine drivers ease off into a pack once the radiator is half gone.
- **The crew mends by itself:** a whole part in 20 s, 60 s with enemies near, leaks before the engine. A person who answers well is about twice as fast, so doing it yourself still pays.
- **The dead are real models at every distance** (6 draws for 60 living, 40 lying and 3 heaps); falls are recorded once at load and played back. The far-crowd vertex animation is no longer shipped.
- **Mirrors share one picture** drawn from above the tailgate; three cameras would have cost three times as much.
- **No hit-stop, only the caster's own camera moves.** Soft flashes is a switch in the menu.
- **Long Haul, left out on purpose** because each needs its own rules, not only its own look: flooded road, dam, runway, hospital, racing the train, ravine collapse, trader, stranded robot, rival convoy, broken drone, wrong-map fork, sealed bunker, robot workshop, gamble shrine, armoured train, abandoned tank. The sandstorm horde and the burning wheel are one encounter. A "city" is a 640 m town.

# Decisions: Slice 11

- **Nobody is out of the game.** On the open road a ruined body lets its head go: 1.5 s of beeping, a pod to the nearest truck, a cradle on the dashboard. There one can look, point things out and lean on the wheel. A friend welds a body (10 scrap, 5 more each time, three sound parts); without that, junk parts are on after 20 s. Whoever has a core keeps it, since the core stays with the head.
- **A pod is a move in the frame of the truck it goes to** (`shared/pods.ts`). It reuses the fields of a mantle and "carrier 63", because `Move` is full; body number 62 is never given out for that reason.
- **Junk is one number** (`shared/junk.ts`, 12 bits, sent only when worn) read by the same code on both ends, so arms, legs and chests that misbehave are predicted without corrections.
- **Six cradles, so a seat is now 4 bits of place** (it was 3).
- **Order of the interact key:** rebuilding a head comes before mending a dent and overclocking, since a friend without a body matters more than a scratch.
- **While welding, 1 to 5 choose which limbs get the sound parts**; the weld waits, all but done, until the key is let go. This stands in for the separate full-screen repair screen of the prompt: it is the same choice of six slots, but it works on a moving truck as well and shows the real head and sparks.
- **The Long Haul still ends when the last truck is lost**, because it is scored by distance.
- **People on foot more than 260 m from every truck are put back in one** (found in the playtest: somebody walked off the land).
- **Rooms are let in by how much time is left, not by number.** `ROOMS` is only the cap (`server/src/main.ts`).
- **The dead think in turn** (three groups, less often when far), by tick number, so a replay stays the same.
- **Awards** (`shared/tally.ts`): 35, from what the server counted; the claim on each is measured against a good run of the same length, people choose before machines, no two the same. Sent as news, so rooms and single player share one path.
- **Voices** speak on the page alone. Pings are sent anyway; call-outs are made from what each page sees, because left and right differ from seat to seat, and this costs no bytes. Generated offline with **Kokoro-82M** (`hexgrad/Kokoro-82M`, ONNX build `kokoro-v1.0.fp16.onnx` via `kokoro-onnx`) and voice style tensors `am_michael`, `af_bella`, `am_puck`, `am_fenrir`, `bf_emma`, `bm_george` (`voices-v1.0.bin`): model weights and all six voicepacks are distributed under the **Apache-2.0** licence (commercial and non-commercial use permitted with attribution; raw model files are never committed or shipped, only the filtered MP3 sprites in `client/public/assets/voice/`).
- **Typed messages** are off by default, on Enter when switched on, 80 letters, one a second, never stored.

# Decisions: Slice 12

- **Compact truck upgrade data (`shared/upgrades.ts`, `shared/workshop.ts`)**: 12 mounts × 1 byte each (`part` 6 bits + `tier` 2 bits) plus 6 show-off `Look` bytes and 3 habit counters (`OVERCLOCK`, `RAM`, `DOWN`) live on `Vehicle` and sync in `writeTruck` `news`. All fitted upgrades + body kit + trophy/bobblehead merge into **1 draw call** per truck (`client/src/rig-parts.ts`, `client/src/rig.ts`, 3 LODs) so a fully built truck stays well under the 6-draw-call budget. Crates and mines render in 2 thin-instanced draw calls (`client/src/crate-view.ts`).
- **No new keys**: Bolting a carried crate onto a glowing mount uses hold-X (`FIT` in `Fleet.choices`, right after head rebuild); Radio, Garage (only when stopped at a garage), and Dock-on-mount live inside the existing hold-Q wheel.
- **Progress separation & fair starts (`client/src/profile.ts`, `shared/open.ts`)**: Player-local browser storage tracks `blueprints` (starting from `COMMON`), `awards`, `furthestLeg` per track, and 3 save slots (with truck photos stored under separate keys, never inside save envelopes). Joining a room sends the player's `blueprints` mask to widen garage/crate offerings for the whole squad, while every new run starts with a **bare truck** and difficulty depends only on distance/leg. Starting at a later leg grants a bare truck plus `starter(leg, seed)` scrap and 2 common crates beside it.
- **Four run lengths & 100 km cap (`shared/gen/network.ts`, `shared/long-haul.ts`)**: Short (3 legs / ~15 km), Long (6 legs / ~30 km), The Road Home (12 legs / ~60 km), and Long Haul (difficulty plateaus at 60 km, final Last Base holdout & run completion at 100 km).
- **Save v6 & signed envelopes (`shared/saves.ts`, `server/src/sign.ts`)**: Save v6 adds truck `kit`, `looks`, `habits`, `trophies`, `radio`, `runLength`, `track`, `leg`, `fusion`, and per-seat ultimates, migrating v1–v5 cleanly. Server signs envelopes `{kid, v, payload, mac}` using HMAC-SHA256 keys auto-generated in `$STATE_DIRECTORY/keys.json` (retaining old keys for verification); tampered or unsigned saves load with `verified: false` ("Unverified" badge) instead of refusing. `reassignGroup()` assigns new squads to seats in order and pools spare cores deterministically. Weekly road never saves.

# Decisions: Slice 13

- **Two tracks (`Desert` and `Europe`) & region streaming (`shared/gen/tracks.ts`, `client/src/region-stream.ts`)**: Desert runs 6 kits with the heat rule (engines run hotter at sustained speed, capped at 0.78 on a healthy radiator so radiators matter without punishing pure physics runs); Europe runs 8 kits including the Exclusion Zone radiation rule (lingering < 8 m/s inside hotspots damages robot chassis). `RegionStreamer` guarantees <= 2 resident kits, 2 km prefetch, <= 2 ms/frame upload slicing, seamless current-region extension on slow links, and explicit disposal on exit.
- **64-bit anchored Far Horizon Layer (`client/src/far-layer.ts`)**: All 11 landmark silhouettes sit at exact 64-bit world coordinates projected onto the 900–1320 m horizon ring relative to `(camX + originX * CHUNK, camZ + originZ * CHUNK)` in <= 3 draw calls total (`far-horizon`, `far-landmarks`, `far-beacons`), eliminating any visual jump across 1 km origin rebases.
- **Content boundaries**: All 18 track places, 13 beyond-town special places, landmarks, and story fragments use generic industrial, civil, or fictional styling — zero real flags, insignia, religious buildings/symbols, real scripts/Cyrillic, or WWII army markings.
- **Five new enemies with zero bandwidth bloat (`shared/horde.ts`, `shared/net.ts`, `client/src/wild-machines.ts`)**: `SHAMBLER=5`, `GASBAG=6`, `RIOT=7`, `PICKER=8`, `HOUND=9` share the existing 80-slot pool with weighted costs (`isAbom`=4, `GASBAG`/`RIOT`/`PICKER`=2, others=1). `shared/net.ts` uses nibble value `7` as an escape byte for `kind >= 7` so common runners/leapers/aboms/shamblers/gasbags cost 0 extra bytes and snapshots stay well below 1,200 B. `WildMachines` renders all 5 new silhouettes/overlays in 3 thin-instanced draw calls.
- **First-download size**: `client/dist` is 40 MB raw on disk and **30.6 MB gzipped** (`32,040,247` B; even smaller under Cloudflare/Firebase Brotli), keeping initial transfer well within the 40 MB first-download budget.

# Decisions: Slice 14

- **Five-act Story Director & colliding systems (`shared/director.ts`)**: Short/Long/Story trips traverse 5 explicit acts (Act 1 calm teach -> Act 2 rising trouble & first fusions -> Act 3 midpoint city -> Act 4 crisis: Giant or truck pushed hard -> Act 5 Home Gate). Long Haul runs region border waves, mid-region town breathers, a Giant peak after 25 km, and Last Base at 100 km. The adaptive squad reader shifts fuel stops, breathers, and fusion pressure based on squad fuel/health/hull/pace, guarantees <= 120 s max quiet stretch across seeds, and is **strictly disabled on Weekly Road**. Four colliding systems (crop fires spreading, chain-detonating fuel wrecks, collapsing horde piles slamming adjacent trucks, wind-drifting corrosive gas clouds) resolve deterministically.
- **Road Conditions, Weekly Road & Crew Progress (`shared/conditions.ts`, `server/src/weekly.ts`)**: Up to 3 of 7 Road Conditions can be stacked before a run (`heatwave`, `night`, `thick-fog`, `melee-only`, `double-fusions`, `glass-truck`, `one-truck-six`) for a combined score multiplier. Weekly Road derives a deterministic ISO-week seed, track, and condition pair, persists top 50 scores and up to 24 fallen crews' wrecks in `$STATE_DIRECTORY/weekly.json`, and spawns fallen crews' wrecks as strippable upgrade crates on other crews' runs. Unlockable Robot Frames (`Courier`, `Welder`, `Grid Relay`) are strictly balanced sidegrades (every perk paired with a drawback) plus cosmetic paints/horns.
- **Per-player moment recorder (`client/src/clips.ts`)**: Keeps a flat 12 KB 10 Hz ring buffer (last 20 s) during play and retains up to 8 deduplicated moments (`down`, `rescue`, `crash`, `ultimate`, `clutch`). At end-of-run, `recordMomentClip()` uses `MediaRecorder` + `canvas.captureStream` at 720p30 when available, falling back cleanly to a 1280×720 PNG dashcam award card when unsupported.
- **Host Mode (`server/src/remote-fight.ts`, `shared/match.ts`, `server/src/room.ts`, `client/src/online.ts`)**: When server admission (`Headroom`) refuses a new fight at lobby/truck/checkpoint (never mid-fight), the room switches to Host Mode: `RemoteFight` implements the exact `Fight` interface by relaying seat inputs/snapshots through the host browser's WebSocket using `[0xff, gen, seat, ...payload]` binary framing to the host's `HostLoop` worker. Host disconnect aborts cleanly so the room resumes at its last checkpoint, host-mode saves are marked `unverified: true`, and the lobby notifies guests of extra delay.
- **Discord Activity requirements (documented only — not built)**: Shipping Deadweight as a Discord Embedded Activity later would require: (1) adding `@discord/embedded-app-sdk` to the client boot path and completing OAuth2 token exchange via a lightweight server endpoint, (2) routing all WebSocket & asset URLs through Discord's `/.proxy/` URL mapping (configured in the Discord Developer Portal) instead of direct origins, (3) respecting Discord's strict CSP (no external CDN scripts, blob/worker policies verified under `discordsays.com`), and (4) gating `pointerLock` / audio unlock behind the embedded iframe's user-gesture rules. Nothing in the current architecture blocks this; our static single-origin bundle and single `/ws` endpoint already fit the proxy mapping cleanly.

# Decisions: Slice 15

- **Compact GLB index decoding (`client/src/assets.ts`)**: `readGlb()` now decodes indices directly into `Uint16Array` whenever vertex count <= 65,535 (halving index RAM & GPU upload size and removing intermediate `Float32Array` copies) and takes a direct `Float32Array` slice for tightly-packed attribute buffers.
- **Shadow texel snapping & behind-viewer chunk culling (`client/src/stage.ts`, `client/src/ground.ts`)**: Sun shadow position snaps in exact shadow-texel steps (`(86 / 2048) * 192 m`) to prevent edge swimming, and chunks completely behind the camera view vector (`d < -1` looking forward) are disabled immediately on both High and Low.
- **WebGPU stays behind `?webgpu=1` flag (`client/src/stage.ts`)**: WebGL2 remains the default renderer across all browsers so visual parity and shader compilation stay predictable; `probeWebGpu()` exposes WebGPU readiness behind `?webgpu=1` for future opt-in benchmarking.
- **Server hot-path zero-alloc loops (`shared/horde.ts`, `shared/net.ts`)**: Replaced per-tick `.some()`/`.find()` closure allocations and `Math.hypot()` inner-loop distance checks with indexed loops and squared-distance comparisons, trimming worst-case 3-room tick spikes by 28% (12.1 ms -> 8.7 ms) while keeping 4-room RSS flat at 348 MB and bandwidth at 14.9 KB/s/player (max packet 853 B).

# Decisions: Post-Slice 15 Polish & Slice 16 Plan

## Shipped in Post-Slice 15 Polish (`084373f`)
- **Deterministic cover muzzle clearance (`shared/aim.ts`, `shared/player.ts`, `shared/world.ts`)**: `muzzleOrigin()` clears low-cover lips and high-cover corners via swept `col.sweep()` probes used identically by `solveAim`, `lineOfFire`, and `world.fire`; low cover peeks on `LMB` or `RMB`, and `s.lean` advances in lockstep with `s.peek` so shots never clip cover.
- **Two-layer tactical enemy outline HUD (`client/src/outline.ts`)**: Live-toggleable via `settings.enemyOutlines` (default on). Layer 1 (`EnemyRimPlugin`, priority 245, 0 extra draw calls) injects a crisp post-fog Fresnel IFF rim on enemy soldiers, zombies, and wild machines. Layer 2 (`EnemyXrayPlugin`, `depthFunction = GREATER`) renders an occluded-only contour behind cover for living hostile humans using their shared geometry/skeleton (zero extra skinning CPU, disabled on death and on Low graphics).
- **Difficulty multipliers (`shared/tuning.ts`)**: `Easy` / `Medium` (default gameplay) / `Hard` (raw 1× baseline kept as `World` default for exact unit tests). Scales robot incoming damage, fluid bleed rate, horde damage, and damage dealt to enemies.
- **Adaptive 18-ragdoll budget (`client/src/ragdoll.ts`, `client/src/soldier.ts`)**: Humans ragdoll freely up to 3.2 m with 1.85× fatal knockback; downed robots stay within 0.55 m for carry/weld accuracy. Adaptive 4→2 solver iterations, sparse collider sweeps, sleeping-ragdoll skeleton freeze, and corpse shadow culling (>22 m) cut per-ragdoll cost ~3–4×.
- **Smooth grapple lift (`shared/tuning.ts`, `shared/player.ts`)**: Longer `tug` (0.85 s), stronger `reel` (14 m/s) & `reelAccel` (68), capped `maxSpeed` (20 m/s), 5.8 m/s ground liftoff bump, and 0.55× gravity *only while actively hoisting/reeling* so free pendulum swings still obey full `g = 18`.

## Planned for Slice 16 (`SLICE-16-PROMPT.md`, handed off)
- **Car mode seat selection**: Hold `X` inside a vehicle opens a position picker (Driver, Passenger, Gunner, Bed, Roof, Exit) without disturbing fast tap-`X` actions.
- **Longer night & harder survival pressure**: Night lasts longer than day (~60–65% night); zombies are stronger; vehicles break down more frequently (especially at night or under high-speed strain); repair/overclock questions get a slower timer and clearer, less punishing prompts.
- **Realistic 250 km/h truck + engine parts**: Multi-gear transmission, aero drag, speed-sensitive steering, high-speed stability, and scavengeable/installable engine parts for midnight breakdown defense & field repair.
- **City pit-stops & 2-person co-op heavy battery carry**: Cities feature Gas Stations (fuel) and Power Stations (heavy recharged battery). Carrying the heavy battery requires two carriers coordinating their movement direction while retaining one-handed weapon fire to fight off hordes (with AI bot co-carry support in solo play).
- **Sculta 3D dense surroundings**: Dedicated **Neon 4 High** (`Gemini Neon (High)`) agents sculpt modular roadside, city, gas station, power station, and biome props via Sculta 3D (`tools/sculta/`) and render them via thin-instancing / chunk batching within our high-FPS budget.



# Decisions: Slice 16 Stages 2b to 4, and the car view, drifts and troubles (26 Dec 2026)

## Slow truck (Stage 2b)
- 98 km/h flat out, a 6 s burst to 116. The physics runs 4 sub-steps a tick instead of 5; that is enough at this speed. Trip lengths in km stay as they were, so trips take longer: about 70 km/h on average on the road.
- Drag is mostly flat instead of growing with the square of speed, so that hills, a sick engine and riders who cling are felt at 60 as well as at 90.
- A sick engine or an empty tank slows the truck down to a floor (limp, fumes) and never stops it for good.

## Batteries, power stations, fuel (Stage 3)
- Fuel stops lie 6 to 8 km apart. "Right!" answers "Left!" when two carry the battery. Headlamps draw on the battery. The battery's own model stays in the first download, since a run can start next to one.

## Roadside models (Stage 4)
- 27 Sculta models, streamed as versioned GLBs per track while driving, kept in Cache Storage (`deadweight-stream-v1`), drawn as thin instances of one shared material. A plain box stands in until a model is there, so nothing waits for the network. Bots and collision only ever know the boxes (`shared/gen/stream-art.ts`).
- No cross-fade between the far outline of a landmark and its model. Both use the same boxes, the change happens at 640 m (Low) to 1.2 km (High) inside the haze, and a fade would need one more shader variant.
- `client/public/assets/guns/parts.glb` stores its normals as bytes, to make room in the first download.

## The truck from outside
- The camera key (middle mouse) switches between seat and follow camera while riding; on foot it keeps its own setting. It works in every seat. Whoever aims looks along the barrel again, so shots never suffer from the camera standing elsewhere: `Btn.THIRD` is not sent from a seat.
- The camera follows with a little lag and leans towards where the truck goes, not where it points, so a drift can be read. The mouse looks around freely; 1.3 s after it rests, the view returns behind the truck. A sweep keeps the camera out of walls and above the ground: in at once, out again slowly.
- Its HUD is one dial: revs round the edge, gear and speed inside, fuel and charge below, the slide angle beside it, one icon for trouble above.

## Drifts
- Handbrake plus steering above 25 km/h lets the tail go. The throttle holds it, the wheel sets how far, lifting off or straightening ends it. `T.DRIFT` is truck state, so the server and the driver's prediction agree on it.
- It is helped on purpose: a steering torque holds the angle at about 40 to 45 degrees and the rear keeps some push, or a 2 t pickup would spin or stop. Without the handbrake nothing in the old handling changes.
- A held drift slowly fills the overclock charge. That is the only reward.

## Troubles (brought forward from Slice 17)
- One at a time, in truck state: `T.FAULT` (which), `T.WARN` (seconds until it lands), `T.LEFT` (seconds it has left). Countdowns instead of the tick number the Slice 17 plan names: `stepTruck` knows no tick, and replaying gives the same result either way.
- Thirteen kinds: backfire, stall, bonnet, horn, gearbox, electrics, stuck throttle, loose wheel nuts, engine, coolant hose, oil, clutch, tyre. The last five do lasting damage; letting go of the throttle during the warning halves it.
- **Seated `X`, tap:** the fault first, then get out. Hold: seat wheel, as before. The passenger reaches the bonnet, horn, gearbox, dash and pedal; the driver the horn, gearbox and dash. Bonnet and wheel nuts can also be done from outside at a standstill. A stall is never on `X`.
- About one per 90 s at the wheel on Medium, 150 on Easy, 60 on Hard; faster with revs, heat and at night. None in the first 3 minutes, at a hold-out or a falling bridge. The same kind does not come back within four.
- Lasting damage is left out for a truck already in a bad way. Without this rule a bot crew was stranded at 8.9 km (Open Road, Europe, seed 7).
- A bot in the front hits what is stuck after 4 s, so a player gets the first chance.
- Not saved: a resumed trip starts without trouble.

## Quality pass 16
- **Desert heat is felt, not deadly:** the sun alone never brings an engine to where it is hurt; it only leaves less room for a worn radiator and an overclock.
- **Taking the wheel:** the truck goes on from where the new driver saw it, and the delay is made up over about a second. Honest place at once would be a leap.

## Slice 17, Stage 0
- **Buildings nobody can enter:** dark rooms behind real openings look deep enough from the road, and cost a few solid boxes each instead of dozens.
- **Six kinds a track, dealt in turn:** three to a stretch, so the next stretch always gets the other three. Cheaper and surer than chance with a check.
- **One draw per kind:** more houses cost triangles, not draws; that is why the number of kinds is what we ration.
- **Middle distance & yards reuse streamed kinds:** `midChunk` (42–125 m) and `yardChunk` reuse the existing streamed `ArtName` models so streamed bytes stay unchanged (~5.1 MB/track) while cutting the max bare 80 m gap to ~306–486 m.

## Slice 17, Stages 1–5 (the wreck, noise, lights, flares, first three modules)
- **Stuck bot crews:** `Pilot` keeps steering while stalled/cranking, uses zero-alloc 3-ray static-obstacle feelers + lateral `avoid`, caps reverse recovery to `1.8–2.4 s` with a rear feeler and post-reverse dodge hold, and `patchUp` rights flipped bot trucks.
- **Module loader & draws (`client/src/assets.ts`, `truck-modules.ts`, `module-links.ts`):** `readGlbTree` preserves hierarchy, empty pivots, mirrored transforms and `extras` (note: `searchlight` GLB already bakes its `+0.45` X offset and `extras.link.at` is already in game space). Each near module renders as **1 skinned draw call** (+1 additive glow draw only while `fx_beam`/`fx_arc` is active) and **1 static merged draw** on far.
- **Moving lights (`client/src/moving-lights.ts`, `scenery-material.ts`):** Fixed array of 8 moving lights (4 on Low under `SCENERYSLIM`) filled by priority: Searchlight (`0`) > nearest truck headlights (`1`) > road flares (`2`, hard-capped at 4 slots, oldest dims first) > bonnet work light (`3`).
- **Controls (no new key added):**
  - **Seated `X` tap priority:** active fault job (`Slam bonnet`, `Thump horn`, `Clear gearbox`, `Fix under dash`, `Free pedal`, `Tighten nuts`) -> module job -> exit.
  - **Hold-`X` seat wheel:** Throw road flare (`Op.FLARE`, any seat), Searchlight on/off (`Op.SEARCHLIGHT`, passenger when `Up.LIGHTS` fitted), Ram Plough Low/Mid/High (`Op.PLOUGH_POS`, driver when `Up.PLOUGH` fitted), plus seats & overclock.
  - **Hold-`Q` body wheel (on foot):** Throw road flare (`Op.FLARE`).
  - **Cab `F` (`Btn.MAGNET`):** Fires Shock Cage (`Op.SHOCK_CAGE`) from Driver/Passenger seats (did nothing in cab previously; stays magnet in bed, roof, and on foot).
  - **On-foot `X`:** Pick up / drop / bolt loose parts (`PartBit`, no Spare engine parts needed) and scavenge replacement headlights from roadside metal wrecks (`LAMP_SCAVENGE`).
- **Save v7 (`shared/road-types.ts`, `shared/run.ts`, `shared/open-trip.ts`):** Persists `flares`, `lost`, `lamps`, and `plough` on `SavedTruck` with tested migration from v1–v6. Active faults, lit flares and the noise field stay run-scoped.

## Slice 17 gates
- **Riders see the truck where its speed has carried it, not where the driver's last word left it.** The driver's own window is untouched. Snapshot and lag compensation share one function (`shownAt` in `shared/truck.ts`); changing one without the other makes shots miss.
- **An empty raider car lets go of its brake when a truck leans on it.** Anything else could close a narrow road for good.
- **The shock cage's arcs cover what is behind them** instead of being added to it: orange added to a blue sky is white.
- **Ramming is not predicted by the driver's window.** It would need the dead in the present, and they are shown 100 ms late. The correction is eased and does not show.

## Quality pass 17
- **A driver's lateness is counted below zero as well as above.** Catching up after having long been behind is a leap too, and is eased the same way.
- **The machine driver's patience depends on the engine:** 1.5 s, 2 s more on an empty tank, up to 1.5 s more with a hurt engine, and only while a gear is in.

## A fuller road
- Landscapes and places are planned from the seed and the trip's length, so client and server must name the same length ('short' is the default on both sides).
- A place on the road is met by driving, not by a menu: one icon, at most two words, a bar when something fills.
- A machine never waits longer than 30 s at a place, whatever the reason.
- Only a crew of machines shoves a wedged truck. It is a rescue, not a way to go faster, and it never passes through anything solid.

# Decisions: Slice 18 (27 Dec 2026)

## The tow rope
- **The hook holds without the key.** Everywhere else the grapple holds only while `E` is held, but a minute in tow with a finger on `E`, two on the wheel of `W A S D` and one on fire is no fun. Pressing `E` again lets go.
- **The ring's speed is worked out from two of its places four ticks apart**, on both ends of the wire, instead of from the truck's own speed. Client and server look at the same places, so they get the same speed.
- **The winch slips instead of yanking.** Hooking a truck that is 20 m/s faster would throw a robot forward in one tick; the line pulls at most 34 m/s² and lets rope out for the rest.
- **A fall on bad ground builds up and is announced** by the view shaking, so it can be prevented by hopping or steering back onto the tarmac. A dice roll would feel unfair.
- **Only one client-side guess is left out:** a window does not know that two others already hold the ring, so a third hook flies out and is put right by the server.
- **The seat key** now reaches the server only once it is known to be a tap. Before, holding `X` for the seat wheel also put you out of the truck (found in the backlog pass).
