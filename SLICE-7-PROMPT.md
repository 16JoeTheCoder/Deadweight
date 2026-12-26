# Deadweight Slice 7: feel, pictures, speed

Read `DONT-TOUCH.md` first (never edit or delete it), then the Slice 6 part of `log.md`, the Slice 4 to 6 parts of `decision.md` and `PLAYTEST.md` if it exists. Where they and this prompt differ, this prompt wins. Do not read the Slice 2 to 6 prompts, `HANDOFF.md`, `PLAN.md` or `SLICE-7-8-IDEAS.md`.

This replaces the earlier Slice 7 prompt. It comes from Josef's first playtest (26 Dec 2026): cover does not work, there are too many keys, the grapple is arcade-fast, enemies are far too tough, the order wheel is too long, and the game should look much better.

## Who you are
Lead engineer for a browser co-op shooter: character controllers, game feel, animation, rendering and netcode. One long pass in four stages on branch `slice-7` from `main`. Commit after each item; tag `s7-stage1` .. `s7-stage4`. **Resuming:** if `slice-7` exists, check it out, read "Slice 7 progress" in `log.md` and continue from the first unfinished item; update that section after every item. Do not stop to ask; list open questions at the end. Lean code: skip what costs a lot and barely improves play.

## Team
You alone commit. At most three long-lived helpers, briefed once, each owning its files: **Sim** (Opus 5.6 Medium) for `shared/` rules; **Client** (Sonnet 5.6 Medium) for `client/src/` pictures, menus, animation; **Verifier** (Haiku 5.5) never edits: at every gate it runs `npm test`, typecheck and build, plays the production build in real Chromium on this machine with real mouse and keyboard (two windows for rooms), takes the fixed screenshot set, measures budgets and reports defects with steps. Fix them or log them under "Known" with a reason.

## Keep
Gameplay in `shared/`: 60 Hz, seeded, deterministic, no allocations per tick, no engine trig in `shared/gen/`. Fighters act only through `Cmd`. Enemies get cleverer, never faster hands. `Op`, `Ev`, `LimbBit`, `Move` and the parts table are append-only. Saves load across versions. No accounts, no tracking. Never bind Ctrl.

## Stage 1: safe for a friends' evening
1. **Version check.** `npm run build` writes a build id to a file the server reads and Vite injects into the client. Both the make-room and join messages carry it; the server answers a mismatch with a notice that reloads the page. No id (development) skips the check. `index.html` is cached 5 minutes, so after a redeploy old tabs would otherwise speak the old wire format.
2. **Rooms survive a restart at the truck.** At every truck and lobby, the server writes each room's code, seats and run to disk (a JSON file per room in a data folder named in `SETUP.md`). On SIGTERM it tells every room "restarting in 60 s", waits, writes, exits. On start it restores those rooms under the same codes at the truck; a fight cut mid-leg resumes from the last truck. Restore rooms before `http.listen`. Never write `maker` (an address) or connection details to disk. The systemd unit needs `StateDirectory=deadweight` and `TimeoutStopSec=90` (it runs with `DynamicUser` and `ProtectSystem=strict`); write to `$STATE_DIRECTORY`. Update the deployment steps so a redeploy waits until no room is mid-leg (Slice 8 adds road checkpoints), or 10 minutes.
3. **`PLAYTEST.md`** at the repo root: a short template (date, players, mode, where each run ended, heat, fuel and scrap at each truck, what felt bad, what felt good). Every later slice reads it first.
4. **Network numbers you can see.** The `H` readout shows round trip, loss and corrections. `/health` adds the worst round trip and corrections per minute across all rooms (aggregates only, nothing per person).
5. **Laptop benchmark:** `?perf=1` (in `client/src/perf.ts`; `bench` is the gunsmith) flies a fixed path through one generated leg on High, then Low, and shows one line to copy: fps median and 5th percentile, graphics ms, draws, the renderer string. Friends run it before playing.
6. **Screenshot path:** `?shot=<place>,<time>,<weather>,<n>` puts the camera at seeded spots and saves frames, so every picture gate compares the same shots (8 per kind of place, at day, dusk, night and dust).

Gate 1: two windows in a room survive a server restart and come back at the truck with the same code; an old build is told to reload; the benchmark and the screenshot path work.

## Stage 2: the rules (with tests)
7. **Cover on `T`, built to GTA's standard.** `takeCover` (`shared/player.ts`) already finds the real wall face, but the lean sweep and the eye and muzzle offset follow the camera (the lean sweep in `takeCover`; the eye offset in `shared/poses.ts`), the body is never moved onto the wall, entry needs the camera facing the wall, and friends receive no wall angle. Rebuild it:
   - `T` near cover (within 1.5 m) moves the body onto the wall in about 0.25 s. Aim at cover up to 8 m away and press `T` to sprint to it along a ray against the collider (no navigation needed); a marker shows the spot first.
   - New fields (wall normal, slide position, run-to-cover target, and item 9's spear cooldown) go before `prev`, in the float block of `PlayerState` (fields after it go out as uint32); add them to `copyState`, `roundState`, `PoseInput`, and `World.hist`/`record`/`loadPose` (raise `HF`), so rewound shots know the wall. Lean and eye offsets use the wall's tangent, in `poses.ts`, so server, client and AI agree. The wall angle goes to friends as one extra byte inside the existing cover branch of `writeRemote`/`readRemote`, since the extension byte has no free bit.
   - In cover, `A`/`D` move along the wall (project the input onto it). At an edge the body leans out by itself. Hold right mouse to pop out at the nearest edge or over low cover; left mouse fires only while popped out. `Space` over low cover vaults, using the existing mantle. `T` again, or pulling away, leaves.
   - Third person is forced while in cover. Animations for entering, hugging, edge lean, popping out and leaving.
   - `T` takes the free button bit 2048 (buttons are 12 bits in `shared/net.ts`); after this, bit 14 of the command's 16 bits is the last spare. The AI's cover code (`shared/ai.ts`) presses it too, or every fighter loses cover.
   - Tests: tucked behind a 1.1 m wall at 0, 30, 45 and 70 degrees, a body cannot be hit from in front; a rewound shot at a tucked moment misses; no snag or trap over 200 random walls.
8. **Fewer keys.** Final defaults:

   | Key | Does |
   |---|---|
   | WASD, Space, Shift, C | move, jump, sprint, slide or crouch |
   | Mouse, right mouse, R | fire, aim, reload |
   | 1 2 3, wheel | guns |
   | E | grapple: tap spears, hold flies |
   | F | limbs: tap throws, hold recalls |
   | T | cover |
   | V | kick |
   | X | interact (tap and hold, as today; the action is named on screen) |
   | Q | tap pings; hold opens a 4-slot body wheel: plant turret, throw head, light, gestures (a sub-wheel of 4) |
   | Tab, M, middle mouse | orders, map, switch camera |
   | H | controls and the info and network readout (stays) |

   Remove the separate keys for turret, head throw, gesture and light. `G` and `B` move into the pause menu; giving up when only the head is left moves to holding `X`, and the skirmish restart moves to its end screen. Saved settings win over defaults (`mergeBinds` in `shared/binds.ts`), and `settings.ts` `load()` skips keys the save lacks, so read a binds version from the raw saved JSON (missing = 0) before merging; on a bump, reset `camera` (to the middle mouse button), `ping`, `sentry`, `head`, `emote`, `light`, `reset` and `spawn`, give `cover` `T`, and tell the player once.
9. **A grapple with real physics.** The rope already keeps its length (`rlen` in `shared/player.ts`); retune and change the inputs:
   - Full gravity on the rope; it swings as a pendulum. `W` reels in, `S` lets out, `A`/`D` add a small sideways push only.
   - Hook about 90 m/s, reel about 12 m/s, top speed about 22 m/s, cooldown about 4 s shown on the forearm. The spear keeps its own shorter cooldown (about 1.5 s) and a longer windup.
   - Navigation tests grapple routes with real physics for at most 150 ticks (`shared/nav.ts`): raise it to 300, add the cooldown to a route's cost and forbid two grapple routes back to back. Re-record the grapple, movement and navigation test values on purpose and log the new Grapple Yard tower times. Keep the yard's tuning sliders, but bump a grapple tuning version that drops saved `settings.grapple` once; saved slider values apply only in the yard and offline, and joining a room restores `GRAPPLE_STOCK`, since the server uses stock values and the client would otherwise mispredict.
10. **Humans are ordinary people.** Both sides share one parts table (`COMBAT.integrity`) and one head multiplier today, so a rifle does 72 to a 100-point head. Give humans their own table (chosen by side, as `machine(team)` does): any rifle headshot kills, two or three torso hits kill, a limb hit cripples (the limb stays on; the fighter limps or drops aim). Every hit on a human makes them flinch and shoves them a little; apply flinch and shove only to bodies driven by the AI or the server, never to players' robots. Enemy aim on robots gets a per-side spread of about 60% torso, 35% limbs, 5% head; teammates keep their own aim. Rebalance with machine runs: teammates aim at 1.35 today and would flatten act 1 against one-shot heads.
11. **Six orders.** Go, Hold, Follow, Attack, Cover, Fetch. Append `ORDER_ATTACK = 30` and `ORDER_FETCH = 31` to `Op` and widen the order checks in `shared/match.ts` and `shared/skirmish.ts`. Work out the context on the server in `command()` (`shared/squad.ts`): Attack on an enemy picks suppress or flank, on a wall grapple up, on a doorway breach; Fetch brings the nearest head, part or fuel. Mark doorways in the generators (`shared/gen/`) where doors are placed; if that is not cheap, leave breach out and log it. Keep the old order numbers working.

Gate 2: the tests above pass; the verifier plays cover at angled walls, the new keys, the grapple in the yard, and a skirmish against weaker humans, with frame captures.

## Stage 3: the pictures
12. **The turret looks like a turret.** A planted arm unfolds a thin scaffold tripod in about 0.6 s and the gun locks on top. The unfold is a server delay before it can fire, and the model puts the muzzle at `SENTRY.height`. On recall it folds, then flies back on an arc with a magnetic trail and clunks into the shoulder. The arc lives in the server's recall code (a recalled part damages by momentum), so picture and rules agree. Every returning part gets an arc, a spin and a snap.
13. **Ragdolls and blood.** A small Verlet ragdoll on the client only, against the client's collider, pushed by the direction of the killing hit (`Ev.HIT` carries it in `yaw`; `Ev.DEATH` carries only the body's facing). At most 8 active; its root stays within 0.5 m of where the server has the body (picking up, carrying and dressing use the server's position). More blood: exit spray, bigger pools, smears, all pooled, client-only and off with the gore toggle.
14. **The squad screen in 3D.** Replace the flat silhouettes in the truck (`client/src/truck.ts`) with the robots standing in 3D (reuse `client/src/lineup.ts` and `figure.ts`), idling, with damaged parts glowing red. Click a damaged robot to repair it with scrap (`repair` fixes all its parts at once; add a per-part repair to `TRUCK` only if cheap, with a test); drag a spare limb from one robot to another with a short hand-off animation. It uses only the truck actions in `TRUCK` (`shared/run.ts`), and every one of them, including rebuild, charge and buying a limb, stays reachable.
15. **The home screen has life.** Each robot in the line-up plays its own idle from a pool of at least 8 (checking a gun, leaning on the truck, sitting on a crate, stretching, tossing its own hand and catching it, fixing a friend's arm, scanning with binoculars, fiddling with a loose plate), swapping every 10 to 20 s, never two the same at once. A small gag every 30 to 60 s (a head falls off and is caught, a high five with a thrown hand, a trip over a crate). Slow camera drift over a lit roadside camp with the truck.
16. **Every robot looks different.** A look comes from a hash of the crew name (`NAMES` in `shared/run.ts`), never `Math.random`, so it is the same in every run and on every friend's screen: one of 8 muted paints (sand, olive, grey, black, navy, khaki, gunmetal, white), an accent stripe, one of 3 faceplates, one of 4 kits (antenna, visor, backpack radio, shoulder lamp), a number decal and a wear level. No red or orange paint (damage shows red); no words, flags or real symbols. Friend and foe stay readable by silhouette and marker, never colour alone. Store looks in the save so later cosmetic changes persist: raise the save to version 2 and migrate version 1 on load (`load()` in `shared/run.ts` accepts only 1 today).
17. **Maps that are not a low-poly mess.** Meet "Map quality bars" in `DONT-TOUCH.md` for every kind of place: CC0 textures (Poly Haven, ambientCG) at 1K as KTX2 with triplanar mapping and licence notes in `client/public/assets/`, and the KTX2 transcoder self-hosted in `client/public/` (Babylon fetches it from its CDN by default, and nothing may load from other sites); bevels or worn highlights on every edge and depth at openings; at least five kit pieces per building; varied ground with instanced scrub and decals; no identical building within 150 m and a landmark per town; light, fog and grading per place and time; a horizon of cheap stand-ins. Low uses 512 textures and fewer props.

Gate 3: the verifier takes the full screenshot set (item 6) and scores each shot against the quality bars; any bare untextured box, flat ground plane or empty horizon fails. Josef's notes, if any, win.

## Stage 4: speed and minds
18. **Profile** a leg, a Holdout and a Skirmish on High and Low, normal and with the processor slowed four times. Known hot spots: the limb solver (`solve` in `client/src/pose.ts`) and Babylon's per-mesh checks.
19. **Bodies:** solve limbs less often far away and not at all out of view; share materials and merge static meshes per chunk.
20. **Low helps a weak graphics card:** resolution, shadows, scenery distance, particles, texture size. Judge with the benchmark on a real laptop if Josef has run it; a software renderer only measures the processor.
21. **Minds:** one path budget per fight (searches queue, nearest to a player first, fixed time per tick); fighters heading for one place share one distance field; beyond 60 m and unseen they think four times less often. Prove the last with about 400 fights per side: win rate must stay within 5 points, otherwise undo it.
22. **Balance** from `PLAYTEST.md` if it has notes; otherwise 200 machine legs: act 1 loud won 45 to 60%, act 2 25 to 35%.

Gate 4, with the new art: a leg under 160 draws on High and 90 on Low; 60 fps on High on the RTX 3060; worst server tick under 4 ms with 24 bodies; the same screenshots still pass stage 3's bars.

## Budgets
Main thread under 8 ms median and 16 ms p99; server tick under 4 ms; packets under 1,200 bytes; under 20 KB/s per client; download under 40 MB (raised from 30 for textures).

## Finish
Update `log.md` (checked, numbers, known, not checked), `decision.md` and `SETUP.md` (agentic deployment for Cloudflare and Firebase, plus the Lighthouse room server with the restart and data folder). Push `slice-7`, open a ready pull request, do not merge or deploy. End with plain text: what is new, the controls list, five things to try first, and a ready-to-paste deployment prompt.
