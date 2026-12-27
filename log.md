# Log

## M1
- Contracts: `shared/{contracts,GameModeConfig,limbs,index}.ts`; `@shared/*` alias in both tsconfigs and Vite configs. `as const` objects, not enums (client `erasableSyntaxOnly`).
- Core: WebGPU with WebGL2 fallback (`?webgl`), 120 Hz fixed loop stepping Havok manually, arena, pooled FX/decals.
- Chassis: one `CombatEntity` + `ModularChassis`; parts detach unparented at unit scale into a 48-slot FIFO; severing an arm also sheds its plate.
- Magnetics: Tap/Hold F, impacts by swept-segment test (magnet-driven items pass through capsules), idle hold costs no energy.
- Interpretations: "enemy-hit interruption" = owner taking damage cancels the hold. Armor plates soak the whole hit. Added V kick, G drop, H take-hit.
- Camera/input/rifle/harness: head-mounted FPS + TPS boom, `window.__DW__`.
- Removed Vite template assets.
- Status: client `tsc` and `build` pass, server `tsc` passes. Smoke-tested via `__DW__` on WebGPU and WebGL2, no console errors. Not tested by hand: mouse look, WASD feel, frame rate. Instant-kill tap and the debris cap (4 chassis peak at 44 parts) not exercised.

## Slice 1 (movement feel — builder A `motor`)
- Added `client/src/movement/PlayerMotor.ts`: single velocity owner per `CombatEntity` (walk, sprint, rising-edge jump buffer, coyote time, momentum-preserving air control, slope-aware momentum slide with 5-ray ceiling check + anti-softlock crawl, 4-ray vertical wall-run with tangent lock + reduced gravity + timeout, wall-jump with same-wall normal lockout, peak-fall landing detection, limb debuff compliance).
- Extended `client/src/core/World.ts` with `WorldHit` and `raycastWorld(from, to, collideWith = Layer.WORLD)`; reused one `PhysicsRaycastResult`.
- Updated `client/src/chassis/CombatEntity.ts` to own `PlayerMotor`, expose live `motion` getter and `height`/`setHeight`, route knockback/stun through `motor.addImpulse` and respawn through `motor.reset`, and preserve slide height in `refresh()`.
- Updated `client/src/camera/PlayerInput.ts` (`slide` on `ControlLeft`/`KeyC`, `ShiftRight` sprint, input-element key guard), `client/src/sandbox/DebugHarness.ts` (`__DW__.motion()`), and `client/src/main.ts` (live `state  speed m/s` HUD line).
- Added `decision.md` documenting mid-build decisions (notably double downhill slide accel from Havok + `slide.steer`).
- Verified: `cd client && npx tsc --noEmit && npm run build` passes (0 errors). Headless Chromium (`?webgl`, SwiftShader, playwright-core in scratch dir outside repo) passed with 0 console/page errors: CPU `0.0633 ms`/fixed step median (`0.055–0.2792 ms`), walk `5.0`, sprint `8.0`, slide `9.7` (Ctrl & C), slide-jump keeps `9.7`, jump apex `+1.35 m` / `landSpeed 6.5`, coyote time `fired: true` (`vy 6.85`), jump buffer `fired: true`, low-bar slide lock & stop/crawl escape, 20° ramp downhill slide `9.75 -> 12.59 m/s`, arena wall-run (`wallSide +1`, `9.01 m/s`, `1.86 s` timeout), parallel course walls cross-wall-jump (`+1 -> -1`, `+1.54 m` climb, `12.04 m/s`), limp `2.5` / crawl `1.4`, kick knockback `+1.4 m`, real-time sprint/slide loop.
- Not tested by hand: human feel/mouse-look playtest, WebGPU runtime in headless Linux, pointer-lock mousemove deltas.

## Slice 2 (rebuild, branch `slice-2`)
The Slice 1 client was replaced. Its last state is the tag `slice1`.

- **Simulation** (`shared/`): movement, wall-run, mantle, grapple, guns, bullets, hitboxes, limbs, pull-back, server, client session and lossy loopback, compound level.
- **Client** (`client/src/`): renderer, animated soldiers with detachable limbs, first-person arms and guns, effects, sound, HUD, input, test hooks.
- **Assets** (`client/public/assets/`, 1.9 MB): made by `tools/body/build.mjs` and `tools/assets/*.mjs`.

### Checked
- 23 Node tests: parity with seven recorded Slice 1 runs, walls, corners, mantle, grapple, limbs, prediction and lag compensation with two clients at 100 ms and 5% loss.
- Two clients, 100 ms, 5% loss, 30 s of constant movement and fire: 1 and 12 corrections in 1800 ticks, largest 8 cm. One client without loss: none.
- Real Chromium on an RTX 3060 with real mouse and keyboard, by three Haiku playtest agents and by hand; animation judged from frame sequences.
- Aimed shots land within 1 cm of the sight at 9 m (rifle and pistol).
- Rendering checked on Chrome's OpenGL, OpenGL-EGL, Vulkan and software backends: same picture. OpenGL was blank until its shader fault was fixed.
- Fixed after playtests: grapple stopping short of roofs, gun vanishing on death, white bullet holes, muzzle light flooding walls, flash pointing the wrong way, reload press lost between shots.

### Budgets (8 bots running and firing plus the player, 100 ms, 1280x720, production build)
| | Limit | Measured |
|---|---|---|
| CPU frame | 8 ms | OpenGL: 1.6 ms median, 3.1 ms p99, 12 ms worst. Vulkan: 1.5 ms median, 7.8 ms p99, 26 ms worst |
| Simulation tick, client and server together | 2 ms | 0.30 to 0.34 ms |
| Draw calls | 200 | 67 at most |
| Download | 30 MB | 4.1 MB |
| Network per client | 20 KB/s | 16 down, 5 up |

The simulation creates no objects per tick; the engine still boxes decimal numbers, about 2.7 MB/s of short-lived memory with 8 bodies in Node. GPU time was not measured.

### Removed
- Raw packs at the repo root, never committed (512 MB): `Universal Animation Library[Standard]`, `Universal Animation Library 2[Standard]`, `Ultimate Gun Pack by Quaternius`, `kenney_impact-sounds`, `kenney_particle-pack`, `Prepared SFX Library`. Used files and licence notes stay in `client/public/assets/`. A fresh clone without the packs installed, tested and built before they were deleted.
- `SLICE-1-PROMPT.md`; the Slice 1 client source, `client/public/favicon.svg`, `shared/{GameModeConfig,motion,limbs,index}.ts` (all in the tag `slice1`).
- Dependencies: `@babylonjs/havok`, `@babylonjs/gui`, `@babylonjs/loaders`, `colyseus.js`, `@vitejs/devtools*`.
- Kept: `HANDOFF.md` and `PLAN.md`. They describe Milestone 1 and are out of date, but nobody asked for their removal.

## Slice 3, part A1 (branch `slice-3-a1`)
Third-person aim, start menu with settings and rebinding, Grapple Yard, Sandbox, fast grapple with spears and tearing, momentum kicks, gore, robot and human looks.

### Checked
- 39 Node tests: aim convergence in both cameras, no tunnelling at top speed, spear, tear and kick damage, events arriving once and in order at 25% loss.
- Real Chromium on an RTX 3060. A Haiku agent measured movement and grapple in the yard: 10, 20, 30 and 40 m towers reached in 0.95, 1.25, 1.82 and 2.01 s, always ending on the roof; walk 5, sprint 8, slide from 9.7 m/s; jump 1.36 m.
- That agent found that mouse clicks never reached the game (Babylon cancelled them). Fixed, then checked with real clicks: 10 of 10 aimed shots at 15 m hit.

### Budgets (24 bodies, 1280x720, production build, 16 limbs severed in 5 s)
| | Limit | Measured |
|---|---|---|
| CPU frame | 8 ms median, 16 ms p99 | 6.0 ms, 7.6 ms |
| Simulation tick, client and server | 4 ms | 0.56 ms median, 1.02 ms p99 |
| Draw calls | 250 | 234 |
| Network, 24 bodies fighting (Node test) | 20 KB/s | 19.9 down, 4.7 up |

### Not checked
- The marker for blocked shots is covered by tests but was not seen on screen. The swing bar and overhangs were not flown by hand. Other graphics cards and browsers.

## Slice 3, part A2 (branch `slice-3-a2`)
Learnable recoil, barrel heat, jams, staged reloads with variations, one-armed handling, high-ready run.

### Checked
- 46 Node tests, 7 of them for recoil paths, heat, jams, reload stages, cancelling and one-armed handling.
- A Haiku agent measured the build in Chromium: rifle climb peaks at 0.074 to 0.079 rad over three magazines; heat locks after 4.5 s of fire and frees 1.25 s later; clearing a jam takes 0.66 s and one round; a lost arm doubles the reload. No console errors.

### Budgets (24 bodies, 1280x720, production build, 16 limbs severed in 5 s)
| | Limit | Measured |
|---|---|---|
| CPU frame | 8 ms median, 16 ms p99 | 6.7 ms, 7.8 ms |
| Simulation tick, client and server | 4 ms | 0.67 ms median, 1.41 ms p99 |
| Draw calls | 250 | 234 |
| Network, 24 bodies fighting (Node test) | 20 KB/s | 18.5 down, 4.7 up |

### Known
- A stuck jam shows mainly as text; the gun itself hardly changes. Part A3 replaces the gun models and shows it on the bolt.
- A fire click made during a reload after running dry is not remembered.

### Not checked
- Reload clipping close up on every gun, jams and heat on shotgun and pistol in the browser, other graphics cards and browsers.

## Slice 3, part A3 (branch `slice-3-a3`)
Gunsmith: guns built from parts, a bench on the start and pause menus, seven platforms modelled in code. The three old gun models and `tools/assets/guns.mjs` are gone (still in git).

Changed at Josef's request during the work: the scope blurs its surroundings and has a bold crosshair, the gunsmith screen has far less text, and the gun stands on a real workbench with a free camera on the right button.

### Checked
- 54 Node tests, among them: every preset is complete and legal, part mounts line up, wrong fits are refused, triangle limits hold, builds survive saving and the network.
- Real Chromium on an RTX 3060 with real mouse and keyboard, by a Haiku playtest agent. Mounting, refusing, undo, saving across a reload and equipping from both menus all work. For all seven platforms bullet speed in the game matches the bench, and magazine sizes match on the three guns compared.
- A second pass covered the workbench and the scope. Its one serious claim, scoped shots landing off centre, was recoil moving the view: measured with the view put back, two marksman holes sat within 2 pixels of the centre. The flying camera was then checked at 240 points against walls, floor and table.
- That agent found the bench showing 1.4 times the recoil the player feels, because robots hold steadier. The bench now shows the felt recoil. Its other findings, the crowded 1024x700 layout and the unexplained disabled button, are fixed, and the sprint pose no longer covers the crosshair.

### Budgets (24 bodies, 1280x720, production build, 16 limbs severed in 5 s)
| | Limit | Measured (three runs) |
|---|---|---|
| CPU frame | 8 ms median, 16 ms p99 | 6.6 to 7.7 ms median, 7.9 to 9.1 ms p99 |
| Simulation tick | 4 ms | 0.67 ms median, 1.6 ms p99 |
| Draw calls | 250 | 239 at most |
| Download | 30 MB | 9.4 MB, before compression |
| Network per client, 24 fighting | 20 KB/s | 18.7 down, 4.8 up |

CPU time and draw calls are close to their limits, so part B has little room there.

### Known
- Lasers and lights change numbers only. A changed gun arrives at once with full ammunition.
- A fire click during an empty reload is not remembered.

### Not checked
- Firefox, Safari, other graphics cards, how the sounds come across, and how it feels to a person.

## Planning, 25 Dec 2026 (evening, docs only)
A planning chat restructured the plan with Josef: Slice 3 part B and the A leftovers fold into Slice 4, the road trip mode and Extraction and Holdout are Slice 5, friends and shipping are Slice 6. Specs: `SLICE-4-PROMPT.md`, `SLICE-5-PROMPT.md`, `SLICE-6-PROMPT.md`; agreements in `DONT-TOUCH.md`. No code changed. A second agent checked the specs against the code; its fixes are in. Each slice writes a "Slice N progress" section here after every item so a later session can resume.

## Slice 4 progress
Resume from the first item not listed here.
- Item 1 done: contract changes, with `shared/test/contract.test.ts`.
- Item 1c done with it: far bodies every second snapshot, packets under 1,200 bytes.
- Item 1b done: the host runs in a web worker (`shared/match.ts`, `client/src/link.ts`); it kept 3,604 ticks in 60 s behind another tab. In headless Chromium that tab still reported itself visible, so the check covers a covered tab, not a throttled one.
- Item 2 done: lasers and lights, key L. New keys never take one already in use (`shared/binds.ts`).
- Item 3 done: guns change at a locker or a spawn once a mode has enemies.
- Item 4 done: a click during an empty reload fires when it ends.
- Item 5 done: graphics time in the H readout, High and Low graphics.
- Item 6 done: a far gun is one mesh while nothing on it moves.
- Item 7 done: automatic cover (`takeCover` in `shared/player.ts`, `shared/test/body.test.ts`). A tucked body behind a 1.1 m wall or a corner cannot be hit from in front.
- Item 10 done (before 8 and 9): part damage replaces health. Lost limbs bleed people out; a machine that runs dry shuts down for 20 s before it is lost.
- Item 8 done: `shared/nav.ts` builds walking, climbing and grapple links and cover points from the brushes; `F9` shows them. No wall-run links.
- Item 9 done: sight, hearing, memory and being pinned down (`shared/ai.ts`). Sight checks are 2 to 3 times faster (`Collider.clear`), and state rounding is written out; the AI went from 0.46 to 0.06 ms a tick in a 4 against 4 fight.
- Items 11 and 12 done: one mind per fighter, `Squad` runs the plays. `shared/tactics.ts` lets a small evolved network nudge tactics within limits, never aim. `shared/train/neat.ts` trains it offline on generated maps and judges it on maps it has never seen.
- Items 13 and 14 done: command wheel on `Tab`, squad list, callouts, taking over a machine with interact, and Skirmish with five waves.
- Items 15 to 20 and most of 22 done together, because they share one file (`shared/arsenal.ts`) and one key (interact, tap or hold): heads outlive the body, roll, hop, mark enemies and use cameras; heads and shut-down or legless friends can be carried; heads can be thrown to scout; the gun arm can stand guard; limbs can be lent and show their owner's paint; a held key starts a dead battery. Squad robots fetch heads by themselves. Sandbox has a friendly machine to practise on.
- Found while testing: a wave could wait for ever when every entrance was watched. It now comes in at the far end after a few seconds.
- Items 21 and 22 done: a grapple tap fetches a friend whole, a jump off one flings them, and two spears on one enemy tear both ways. A machine that shuts down beeps.
- Item 23 done: leg actuators, head optics and a forearm shield, fitted at the locker, one per wave beaten; each stays with its part when the part is lost.
- Item 24 done (`shared/foes.ts`): scrap hunter, jammer, rockets and a marksman whose scope glints. They come with waves 2 to 5. `?mode=skirmish&wave=5` starts at a later wave.
- Item 25 done: four gestures on `Z`, three tempers for squad callouts, and friendly fire that costs a limb at worst.
- Item 26 skipped: standing on each other needs moving floors in the prediction code, which is not cheap.
- The level generator for Slice 5 came in early (`shared/gen`), because training on one map taught habits for one map.

### Slice 4, checked
- 125 tests. The new ones cover a planted arm, a lent leg, a carried friend at 100 ms and 5% loss, stolen limbs, rockets and whole skirmishes. The two timing tests pass alone but can fail when the machine is busy with other work.
- In the browser: cover tucked and peeking, seen from outside; the F9 view of paths, cover points and where each fighter is going; lending with the owner's paint; a friend fetched 11 m by the grapple in one piece; a dry friend carried, put down and started again; a planted arm; a thrown head; a camera; the locker; every special enemy; an order that moved the squad 24 m in 5 s; winning and starting again. No console errors.
- Squads left alone, with no orders, won 5 of 10 skirmishes on the compound. That stands in for "a competent player wins about half"; no person has played it yet.

### Budgets (1280x720, High, RTX 3060)
| | |
|---|---|
| Skirmish wave 5 | 60 fps, main thread 5.3 ms, graphics 3.9 ms, 165 draws |
| Skirmish tick with all minds (22 bodies) | median 0.2 ms, 99 of 100 under 1.7 ms, one start-up tick of 28 ms on a busy machine |
| Network, 24 bodies fighting | 17.9 KB/s down, 5.0 KB/s up |
| Download | 9.7 MB |

### Known
- The minds beat "stand and shoot" in 61 to 71% of compound fights, not the 75% asked for. On unseen maps humans won 65 and lost 59 of 160, the rest undecided. Training is still running.
- The longest a fighter was stuck, added up over a fight, was 6 s against a limit of 5.
- Enemies do not aim at planted arms or thrown heads on purpose.
- The rebuild frame for a head can be used more than once.
- The laser beam is faint in daylight.
- With 5% loss, an active minute gave 26 small corrections; none were seen in the two pictures taken.

### Not checked
- Any slower graphics card or a laptop, and any browser but Chromium.
- Losing a skirmish on screen (the rule is tested without a screen).

## Slice 5 progress
Resume from the first item not listed here.
- Items 1 to 3 done: the world reaches 158 m each way, with a network test at the far corner; the compound is unchanged by hash; big levels are drawn in 50 m chunks, and only near ones cast shadows. Eight generated legs drew at 60 fps with 72 to 85 draws, no other bodies present.
- Items 4 to 6 done (built during Slice 4): 31 blocks, legs that are the same twice over 200 seeds, and checks on foot. A leg has 1,632 to 2,745 brushes. The check takes about 95 ms, on top of about 20 ms to build.
- Items 7 to 11 done: enemy mix and twists, the rules of a leg on the host, route map, truck, saving after every leg, the finale. The `bridge-out` twist is a different set of blocks, not a scripted collapse.
- Items 12 to 15 done: heat, drones, cameras, disguises, lying low (crouch and hold fire, and the squad does the same).
- Items 16 to 24 done: loot with signs, the power cell, contracts, radio calls, nicknames, postcards, unlocks, Extraction, Holdout, the map on `M`.
- Added on request: fuel (each drive burns one can, two cans lie in every leg, without fuel you walk and arrive hot), one icon set, a new start menu with the squad standing in 3D under their names, a player name kept in the browser.
- `?mode=road&leg=7&kind=wadi&act=1` opens one leg.

### Slice 5, checked
- 143 Node tests pass, among them 17 for runs and legs. Typecheck and build are clean.
- In a browser: a run from the first town to the end card, with a radio call, a reload in the middle and postcards. The player was moved to each exit by a test hook and the finale's victory was handed in by the test, so nobody has played a whole run by hand.
- 60 generated legs: none with a problem, 1.03 tries each, 15 ms to build on average. The crew's truck fitted at 53 of 60 starts and exits.
- 576 paths over 144 legs: none failed (before the parked truck was added; every leg is still checked for reach when it is made).

| | |
|---|---|
| Leg in town, 1280 by 720, RTX 3060 | 60 fps, main thread 4.1 ms, graphics 4.5 ms, 160 draws |
| Holdout, up to 18 bodies alive | tick median 0.18 ms, 99 of 100 under 0.65 ms, worst 5.7 ms |
| Load to a drawn menu | 2.7 s including a 1.5 s wait in the test |

### Slice 5, known
- Bots alone, going in loud, win 10 of 40 legs (7 of 20 in act 1) and lose the finale at 57% and 93% of its time. A player adds a lot, and sneaking is meant to be the easier way, but the balance needs hands on it.
- Boxes joined into one mesh showed only their first box since Slice 4 (shields, jammers, hunter packs). Fixed here.
- Postcards need IndexedDB; in a private window there are none.
- Losing your last fuel can and walking adds 25 heat. Whether that stings enough is a matter of taste.

### Slice 5, not checked
- A leg sneaked from end to end under 25 heat, by hand.
- A slow graphics card, a laptop, any browser but Chromium.

## Slice 6 progress
Resume from the first item not listed here.
- Changed by request: rooms on Josef's server instead of browser to browser, at most 6 people. So no signalling, relay or lobby over WebRTC (items 2 to 8 of the prompt became the room server).
- Rooms: create or join by code, names over the squad in 3D, ready ticks, four modes, machines for empty seats, a shared truck, leaving and coming back to the same body, a fight that is joined halfway, a line that mends itself, pause without stopping the others.
- Shipping: loading bar, soft shade at the foot of walls, a sky per place and stars, a sound mix that thins out in big fights, rain.

### Slice 6, checked
- 149 Node tests, and 6 against the real server in its own process with real sockets. Typecheck of all three parts and the build are clean.
- Two Chromium windows on one machine: room, wrong code, ready, truck, a road leg, Skirmish, Holdout, pause, end for all, a page reloaded in the middle (same body again), a cut line, the host leaving. No console errors.
- 4,000 packets of random bytes and a list of nonsense truck actions: the match goes on, nothing changes.
- 100 generated maps with six frantic people each: nobody in a wall, under the ground, off the map or stuck. Before the fix people could swing over the rim and fall for ever.

| | |
|---|---|
| Six people, 24 bodies, 120 to 180 ms there and back, 3% lost | 11 to 14 KB/s per person, largest packet 842 bytes, corrections of 0.3 m at most |
| Server tick in that fight | 0.9 ms (16.7 is the limit) |
| One fight on the server | about 100 MB, 10 to 25% of one core between runs |
| Processor slowed four times, Low and High | 60 fps, a third to a half of the time idle |
| Download | 9.9 MB, nothing from other sites |

### Slice 6, critique at the end
A separate reviewer went through the server. Fixed and tested: a malformed address stopped the whole server; a page taking over its own seat could not move; a line that died silently was never noticed (now about 11 s); broken downloads left files open; a full server threw out every briefly empty room; a made-up save could carry a false contract; short packets read leftover bytes; one address could take all rooms; the end card could lose its numbers. The reviewer did not get to the client's frame cost and graphics: that is stage 1 of `SLICE-7-PROMPT.md`.

### Slice 6, known
- WebSocket keeps order: on a very lossy line (over about 5%) movement of others will hitch.
- The server decides everything about hits and loot, but a changed client can still see through walls. Fine among friends.
- A restart of the server ends the fights in progress.

### Slice 6, not checked
- The real Lighthouse machine and a real internet line. The loss and delay above were made up in the test, on top of TCP, so a real lost packet behaves worse than that.
- A weak graphics card, a phone hotspot, any browser but Chromium.
- A whole run with friends played by hand.

## Slice 7 progress
Resume from the first item not listed here.
- 1 done: `npm run build` writes `client/dist/build.txt` (a hash of the sources), both room messages carry it, a page of another build shows "New version" and reloads once. The page itself is no longer cached at all.
- 2 done: `server/src/store.ts` keeps a file per room (`server/data/` here, `$STATE_DIRECTORY` on the server). SIGTERM warns for 60 s, then every room is back under its code at the truck or in the lobby. Tested with a real SIGTERM in the middle of a leg and with SIGKILL. Only a hash of each seat's key is written.
- A server test failed now and then: it walked a newcomer north on a random map, sometimes into a wall. It now tries all four sides; 54 of 54 since.
- 3 done: `PLAYTEST.md` template.
- 4 done: `H` shows round trip, share of lost pictures and corrections; `/health` adds `playing`, `roundTripMs` (worst line) and `correctionsPerMin` (the last full minute, all rooms together).
- 5 done: `?perf=1` flies one leg on High and Low for 20 s each and shows one line to copy (`?perf=8`: 8 s each).
- 6 done: `?shot=town,dusk,clear,8`; `node tools/shots.mjs <address> <folder>` saves the whole set.
- 7 done: cover on `T`: onto a wall within 1.5 m or run to one within 8 m, along it, a lean at its edges, up over low cover; third person while in it. AI uses the same key. A mark shows where a press would take you.
- 8 done: keys as in the table; `Q` held is the body wheel; back to start and dummies in the pause menu; the skirmish ends on a card; saved keys are brought over once (`BINDS` in `shared/binds.ts`).
- 9 done: the rope is a pendulum, `W` reels in, `S` lets out, `A`/`D` push a little. Hook 90 m/s, reel 12, top 22, winch rests 4 s, spear 1.5 s with 0.55 s of warning; two lights on the launcher show both. Grapple Yard towers from the ground: 1.3 s, 1.5 s, 1.9 s and 3.3 s for the four heights. Rope routes now cost the rest too, and never come twice in a row.
- On the way: climbs in the walking map are now proven with the real physics like ropes (no slower to build), and a climb no longer turns into a wall-run. Whole routes walked in the box field: 112 of 120, 108 before.
- `/health` counts only rooms with somebody in them as playing, and `?shot` no longer catches the menu line-up in its first picture.
- 10 done: people have their own strength (`COMBAT.human`): any rifle headshot kills, two or three body hits kill, one hit ruins an arm or leg but leaves it on; blasts, kicks and the hook still take limbs. Only heavies have plates that stop anything. A hit makes a person stagger and throws the gun off; never a machine or a player. Enemies shoot at a machine's body, limbs and head about 60/35/5 (measured on hits: 61/27/12).
- Balance for item 10, measured with two new tools, `shared/test/legs.ts` (machines play whole legs, loud) and `shared/test/waves.ts` (whole skirmishes). Frail people alone made machines win every leg, so there are more of them (15 instead of 8 to 10, waves of 6 to 18) and they aim better, and the squad's aim went from 1.35 to 1. Now act 1: 27 of 48 won (56%), act 2: 16 of 48 (33%), skirmish 11 of 24. Before item 10 the same tool gave 17 of 20, 4 of 20 and 6 of 16.
- 11 done: six orders. Attack looks at what you point at: an enemy (half shoot, half go round), a doorway (line up on both sides, then in), a wall too high to climb (up by rope or stairs), else charge. Fetch sends the nearest free machine for the nearest head, loose part (thrown to your feet) or loot. Doorways come from the generators, so breach works on the road; the hand-made compound of Skirmish has none marked and gets a charge instead. The old order numbers still work.
- 12 done: the arm on guard stands on a tripod (`client/src/turret.ts`): legs out, post up, gun into the cradle, 0.6 s before the server lets it shoot, with the barrel where the server fires from. Called back, it folds for 0.3 s. Every returning part flies a server-side arc (up and to its own side), tumbles, leaves a cold streak and snaps on with a clunk, sparks and a jolt.
- 13 done: `client/src/ragdoll.ts`, fifteen Verlet points a body, 8 falling at most, asleep once still; the last hit decides the fall, blasts throw, hips stay within 0.45 m of the server's body. Exit spray in a cone on the wall behind, bodies smear where they slide and soak where they stop; all pooled and off with the gore toggle. Found on the way: a person's ruined arm kept stopping bullets for ever (18 rounds into one from the side). Rounds now go through a ruined limb into the body.
- 16 done (before 14 and 15, which use it): `shared/looks.ts` makes a look from the crew name, packed in one number and kept in the save (version 2; version 1 is brought over). `client/src/looks.ts` builds paint, wear, stripe, number, face shield, hinges and kit into the body's own mesh: no extra draw calls, and it leaves with the limb. The six of a truck never share a paint or a number. Lent limbs keep their owner's paint. Enemy machines keep the factory's.
- Gate 2 played by the verifier: covers, keys, old keys, reel, cooldown lights, orders and a 60 s soak on three pages pass. Looked into and found right: a 14 m rope from a 6 m anchor ends with the feet on the ground; one low cover in the range is a rock only 1.3 m wide. Its skirmish shot count was spoiled by its own set-up shots; `people.test.ts` counts the same thing exactly.
- 15 done: `client/src/idles.ts`, ten idles (eight anybody can do, plus sitting on a crate and leaning on one) and three gags (a head that falls off and is caught, a high five with a thrown arm, a trip over a tin); `lineup.ts` hands them out, never two the same at once, 10 to 20 s each, a gag every 30 to 60 s. A camp with a fire, crates, tools and the truck, and a slow drift of the camera.
- 14 done: in the truck the crew stands in 3D in the columns of the page, the pickup behind them. Damaged parts glow red; a click on the body repairs all of it; a dragged limb flies across and is snapped on with sparks. Only `TRUCK` actions, all still there. Checked with a real mouse.
- The pickup is built (`client/src/pickup.ts`, sizes in millimetres, 31k triangles, own pieces for doors, bonnet, tailgate, glass, steering wheel, five needles, gun and wheels). Slice 8 item 10 goes on from it; `forge.ts` holds the shapes that robots' kit, camp and truck share.
- 21 done: one queue of searches per fight (`PathDesk` in `shared/nav.ts`), nearest to a person first, 480 places looked at per tick at most, in one set of tables instead of 1 MB for every fighter. Beyond 60 m and with nobody facing them, fighters look and decide four times less often: 200 legs per act each way, act 1 66% against 67%, act 2 38% against 40%, so it stays.
- 21, not built: shared distance fields. Measured first: only 6% of the search work goes to places three or more head for, and one field costs up to 45,000 places against 120 for the median search.
- 19 done: limbs move every frame up to 35 m, every second to 75 m, every third beyond (a scope counts as nearer), and not at all out of the picture; the body itself always moves.
- 17 merged: textured surfaces, baked light, furnished places, horizon; backlog in `MAPS.md`. 60 fps on both settings; 167 draws on High and 94 on Low in the town leg, to trim in stage 4.
- Gate 3: all 192 pictures seen by the verifier on contact sheets, 21 of them at full size. It failed nine; looked at again, eight are a textured lorry or rock a metre from the camera and one a plaza with joints, shadows and scrub, so they stand. A real one was the hard edge of the drone's light, now soft.
- 22 done: enemies aim a little better (`SHARP` 0.78 and 0.71). 200 loud machine legs per act on seeds not used for tuning: act 1 won 57% (wanted 45-60), act 2 28% (wanted 25-35).
- Draws: bodies well out of the picture are not drawn, and beyond 55 m throw no shadow. Town leg, median: High 167 to 106, Low 94 to 73.
- 18 done: High and Low, normal and with the processor four times slower, 60 fps in all of them. Slowed, the main thread takes 8.0 ms (town leg), 6.8 (Holdout) and 8.1 (Skirmish) on High; 6.3, 4.9 and 7.1 on Low.
- 20 done: on Low, far cameras and loot and anybody behind the viewer are not drawn. Most draws in one frame of the town leg: 139 on High (limit 160), 87 on Low (limit 90).
- Gate 4: worst tick 2.8 ms, 99.9% under 1.0 ms (limit 4). All 192 pictures taken again without an error; eight of them looked at. Six people in a room at 150 ms and 3% loss: 12 KB/s each, packets up to 861 bytes. "Some keys are new" shows once to somebody with old keys; `Menu` in the pause menu leads back to the start.
- `?perf` numbers of the same build differ by up to twice from run to run, with the clock speed of the machine. Compare draws, or take turns between builds.

## Slice 8 amendment (26 Dec 2026)
Josef's manual truck amendment stands at the end of `SLICE-8-PROMPT.md` and wins where the two differ. None of the truck was built when it came. To tick off while building Slice 8:
- [x] item 5: gears R N 1-5, revs, temperature, oil, clutch wear, stall; in `shared/`, replayed in the driver's prediction
- [x] controls: Q/E shift, Space handbrake, S held 0.5 s for reverse; a driving key table of its own; wanted gear and handbrake in a seat byte behind the last spare command bit
- [x] item 11: engine, radiator, oil, clutch, tank, four tyres; repair only what the seat reaches
- [x] item 10: cockpit, turning wheel, mirror on High, full dashboard; glass that cracks, holes and breaks on the server, broken side windows really open
- [x] one truck for 1-4 players, two for 5-6, bots in empty seats, back to the last checkpoint when the only one is lost, a test option that forces two
- [x] tests: same on replay; shifts right at 100 ms and 5% loss; old key saves load unchanged
- [x] amendment 2 (suspension, handling, BeamNG-like crash damage): rigid body with real springs and tyres at 240 Hz in `shared/`; dents decided by the server and sent once; metal crumpled by a beam cage on the client that sleeps when done

## Planning, 26 Dec 2026 (night)
- Slice 8 prompt: manual-truck amendment appended (gears, clutch, engine parts, glass, cockpit, `clingLoad`, trucks per squad). Build it as part of Slice 8.
- New prompts: `SLICE-9-PROMPT.md` (Dead Road) and `SLICE-10-PROMPT.md` (ultimates, mechanics, overclock, Long Haul). Plan only; nothing built.
- Zombie and abomination source art committed in `art/zombies/` (models, clips, far-crowd animation, build scripts, `DESIGN.md`). Open defects from the modelling session: never run in the game or Babylon; no performance numbers; near triangle counts above budget (Runner 45k, Landslide up to 100k); Runner trouser holes blocky close up; Landslide visually busy at rest and some skin stretches in its attack; far animation has no normals and no leap. The viewer (14 MB) is not committed.
- Second pass (same night), after a critic read the first commit: battery floors (`LOW_POWER`) for ultimates, feeding and overclock; overclock as a seat-byte bit and an `ocCharge` field the driver predicts; fair repair timing and raw number keys while a job runs; Slice 8 seat byte written after the move byte (flags and `X` are full); zombie-held heads stay `Move.HEAD` (carrier id is 6 bits); save versions 4 (set pieces) and 5 (Long Haul); world-changing ultimates as damage and navigation volumes, not collider edits; one ragdoll cap; no hit-stop for the driver; one X priority; measurable gates. Added from Josef: a written question pack (3,000+, every subject), overclock from questions, region kits for towns and cities, the giant, a "never boring" dead-air rule, more fusions later.
- The manual truck stands twice at the end of `SLICE-8-PROMPT.md`: as it came into the build session, and as reviewed on GitHub. Both kept. They agree; where the second says more (`clingLoad`, gear in 3 bits, seat swap, righting a flipped truck) it holds. Amendment 2 (suspension, crash damage) stands between them and adds to both.

## Planning, 26 Dec 2026 (morning)
- Player robot source art committed in `art/robots/` (models, viewer, build scripts; not drop-in, see its `DESIGN.md`). Never run in the game.
- New prompts: `SLICE-11-PROMPT.md` (stress and performance checkpoint, nobody sits out, robots, awards), `SLICE-12-PROMPT.md` (truck upgrades, progress that travels, run lengths, saves), `SLICE-13-PROMPT.md` (two tracks, maps and props, streaming, new enemies), `SLICE-14-PROMPT.md` (director, weekly road, clips, host mode), `SLICE-15-PROMPT.md` (optimisation and polish). Plan only; nothing built.
- Slice 10 updated: the ultimate core stays with the head, repairs mix hands-on tasks with questions, the question pack gets a language setting, Rebirth reattaches cradle heads, the verifier plays until the truck is lost.
- DONT-TOUCH tone line rewritten with Josef's agreement (big powers and the dead allowed; content rules kept).
## Slice 8 progress
Resume from the first item not listed here. Branch `slice-8`, cut from `slice-7` (its pull request is open).
- 1 done: `shared/frame.ts`, `World.shift`. Simpler than the prompt: every snapshot carries the chunk the origin is at, and a client that sees another one moves its own world on the spot, so nothing is announced and nothing can be missed. Tested: 30 km on foot with a flat error; at 100 ms and 5% loss the largest correction stays under 2 cm.
- 2 done: places go out relative to an anchor (4 bytes a snapshot) in one two-step code: 5 mm up to 120 m, 5 cm up to 558 m, no flag needed.
- 3, ground done: `shared/gen/highway.ts` (road, hills, chunks), `shared/land.ts` (the collider; chunks keep their own coordinates and only an offset changes), `shared/stream.ts` (which chunks are there; built two rows a tick). The road always leads towards +Z, so chunks never overlap. Server and client each keep the chunks around their own bodies, so none is announced.
- Still open in 3: walking maps per stop, and memory per room.
- 5 done: `shared/truck.ts`. One rigid body, 240 steps a second, four sprung wheels on one ray each, tyres with one circle of grip, engine, clutch and gears. 0 to 100 in 13.8 s, 144 km/h, 44 m to stop from 100, 10 m turning circle, about 17 microseconds a tick. It rests on its side or roof until somebody rights it.
- 6 done: the server steps a truck once for each command of its driver; the driver's client runs the same step and keeps its last 128 states, so nothing is worked out again unless the server's answer (every second snapshot) came. At 100 ms and 5% loss over a ramp: one correction, under 1 mm. Others see it curved between snapshots by its speeds at both ends.
- 7 done: `Move.SEAT`, `PlayerState.seat`, a seat byte after the move byte, and a drive byte in the command (gear in 3 bits, handbrake) behind button bit 14. The gun on the bed is a loadout that comes and goes with the seat, so prediction, heat and jams need nothing of their own. Interact near a truck has a tap (in, out) and a hold (mend, change seats, push it upright); both halves are in `offer`.
- 8 done: a rider's shots start at the seat where their screen showed it, within 0.3 cm at 25 m/s, 100 ms, 5% loss. Two faults came out: a client that looks past its newest snapshot was cut off by a tick (now 16 ticks of room), and the 12-tick limit on looking back no longer applies to one's own seat.
- 9 done: `Collider.movers`. Trucks are in the predicted sweeps of people on foot, standing where that player saw them; the server uses the same tick. Bullets meet trucks in `Fleet.struck` with glass, tyres and parts, not in the collider.
- Damage and dents on the server are done with it (item 11's rules); how they look comes with stage 3.
- Open road as a mode and the truck on screen: driving keys, dials, hands, seat camera, sound.
- Continuation pass (items 1–10 + bigger truck): all test suites green; tuned `lean` idle, crouch landing dip and one-legged standing after the `pose.ts` hip fix; raised repair prompt threshold to 0.12 (keeping active repairs to 0), moved seated prompts low with a 4 s idle fade; added driver HUD (gear, km/h, fuel, trouble icons; hides crosshair/ammo); broke up far-dune rock tiling with a rotated larger sample and distance fade; added Driving keybinds, Automatic gears toggle and Open road mode card; aligned all six seats (open U-notch gunner sight, gunner inside bed at all yaws, bed riders on their stools); sealed passenger/driver footwells; added low-res live rear-view mirror on High (256×64, 30 Hz); scaled the truck up by `TRUCK_SCALE = 1.18` (6.25×2.18×2.12 m, 2650 kg, 1.94×2.03 m bed) so six robots fit cleanly in one truck. Browser-verified over > 2 km (two 1,024 m rebases, worst truck fix 0.6 mm) and at `?net=100,5` (0 truck fixes, 60 fps).
- Stage 1 & 2 completion (`s8-stage1`, `s8-stage2`): `shift(dx, dz)` on `Nav`, `Mind`, and `Squad`; `shared/driver.ts` (`Pilot` AI driver + `rideShoot` seated combat + `boardTruck`), wired into `Mind.drive(w)`. Gate 1 & Stage 2 verified: 30 km Pilot AI drive across > 200 chunks with zero drift/sinking, 6 vehicles < 0.6 ms/tick, packets < 1,200 B, identical streamed chunks on two clients, room heap delta ~1.0 MB (~102.5 MB RSS).
- Stage 3 done (`s8-stage3`, items 10–12 + amendment 2 client crumple): `client/src/crumple.ts` (BeamNG-style ~200-node/~800-beam cage on High, 54-node coarser cage on Low capped to 1 active truck, yields/snaps and sleeps after 0.34 s at 0 ms/frame, pooled tumbling torn-off panels); UV-mapped glass panes with procedural spiderweb cracks and bullet holes (state 3 disabled = real opening); merged `< 3k` far LOD truck mesh swapping past 65 m (near ~29.5k < 30k); oil/fuel/coolant leaks and raider paint tints; arm-in-engine trick (`ARM_IN = 10`, `ARM_OUT = 11`) so a robot can plug its right arm into a ruined engine and drive one-armed until removing it.
- Stage 4 done (`s8-stage4`, items 13–18): `shared/gen/network.ts` (`RoadNetwork` for short ~15.4 km / 120 chunks and long ~30.7 km / 240 chunks trips with seeded towns, fuel stations, traders, wrecks, roadblock checkpoints, raider camps, Home Gate finale, landmarks, and secondary forks including out-of-date `bridge-out` / `rockslide` detours); `shared/gen/roadside.ts` & `client/src/ground.ts` generate & draw solid stop buildings (open highway corridor, no rim/`keepIn`), fuel canopies, trader posts, roadblock chicanes, blocked forks, and Home Gate compound deterministically from the seed; `client/src/roadmap.ts` draws the weathered folded paper road map on `M` with out-of-date forks still shown open, compass rose, scale bar, and NO GPS line; Save version 3 (`shared/run.ts` + `shared/road-types.ts`) migrates v1 & v2 and persists Open Road checkpoints including all truck wear, glass, and up to 32 dents; `server/src/room.ts` & `server/src/main.ts` support `'open'` / `'open-long'` rooms, resume at the last checkpoint after restart, and wait up to 10 min (`NOTICE=600`) for every room to reach a truck, lobby, or checkpoint before restarting.
- Stage 5 done (`s8-stage5`, items 19–21): `shared/open-trip.ts` runs crew bots (1 truck for 1–4 players, 2 trucks for 5–6, `?trucks=2` override, convoy driving, gunner/rider combat, pile-in on truck loss or resume at last checkpoint when the last truck is lost), enemy raider technicals (`kind 4..5`) and light raid bikes/buggies (`kind 6..7`) driven by `Pilot` (`chase`, `flank`, `ram`, `block`) with `rideShoot` gunners targeting tyres and robots, stop defenders, heat-driven pursuit (capped at <= 4 enemy vehicles & <= 24 enemy bodies), and the Home Gate Holdout finale.
- Stage 6 done (`s8-stage6`): all shared, net/nav, and server test suites pass; 6-vehicle physics `< 0.6 ms/tick`, full 6-vehicle + combat server tick `< 4 ms`, packets `< 1,200 B`, server load `0.68 ms` avg / `2.1 ms` worst (`11–12 KB/s` per client), client production build verified `< 40 MB`. Ready for PR.

## Slice 9 progress (Dead Road)
- Stage 1 done (`s9-stage1`): light zombie pool (`shared/horde.ts`, ids 64..254 with generation byte, 80 slots, cap 60, abominations = 4 slots), spatial hash grid, 6-capsule hitboxes + 16-tick lag-compensation rewind ring, incremental `FlowField`, Runners (`8.5 m/s`, slow accel, wide turns), Leapers (0.35 s wind-up, ballistic arc), `PlayerState.pinned/struggle/pinGrace/sacHold` (no new `Move`, JUMP rising-edge struggle, F-hold limb sacrifice, 3 s grace, rescue-first shots & bot targeting), part hauling (`PartMode.HAULED`) & grabbed heads (`Move.HEAD`, `on = 0`), horde piles on deterministic `tagWalls()` (max 3 piles, 6 m, 150 fake bodies, base-zone collapse, exact body conservation), spawn director (3–5 staggered streams with screams), compact 6-byte zombie / 10-byte pile snapshot wire format in `shared/net.ts` (15 Hz near on alternating beats, 5 Hz far), trimmed Dead Road art & CC0 licence note in `client/public/assets/dead/`, and thin-instanced `client/src/crowd.ts` (<= 6 draw calls, 16 tints, pose-snapping 30 fps cadence, glowing weak points, up to 6 hero slots).
- Stage 2 done (`s9-stage2`): `shared/dead-road.ts` & `shared/gen/setpieces.ts` — truck clinging (`CLING_SLOTS`, max 8, server sets `v.s[T.CLING]` for zero-spike driver prediction, > 0.5 g lateral shake-offs over 10 ticks, seated shove, broken side window reach, drag-out only when stopped), driver fatigue heat (`360 s` warn + `hudOnlyHeat` accessibility option), loud 25 s fuel pumping, shops, garages with 8 truck upgrades (`TruckUp`), roadside flesh nests (burning slows abomination fusion clock by 90 s), telegraphed set pieces (`bridge-collapse` with exact tick-synced span solidity, `overpass-waterfall`, `field-stampede`, `tanker-chain`, `dark-tunnel`; 3 short / 5 long, never repeat, >= 3 km spacing, >= 2 km end margins), and Save version 4 (`shared/run.ts` migrating v1/v2/v3 -> v4, persisting used set pieces, upgrades & nests burned).
- Stage 3 done (`s9-stage3`): live runner fusing near kills (8 s threshold, 3.5 s thrash interruptible by gunfire) into data-driven `ABOM_DEFS`: **Yoke** (back fusion knot splits into 2 hurt runners), **Trawler** (committed telegraphed truck-pushing charge, open throat + 4 crippling leg shoulders), and **Landslide** (3.4 m Home Gate boss, knee knots drop it to `KNEEL` exposing the heart behind the ribs; max 1 Trawler/Landslide at once).
- Stage 4 done (`s9-stage4`): Dead Road 30m & 60m modes wired into menu, `?dead=1` URL flag, online rooms (`'dead'`, `'dead-long'`), and Holdout/Road zombie mixer (`MatchOptions.zombies`); all 8 Slice 9 Node tests + 11 run/open tests pass (`< 4 ms/tick` with 60 active zombies + 2 trucks + 6 crew, packets `< 1,200 B`, bandwidth `< 25 KB/s`); client production build **39 MB** (< 40 MB budget). Ready for PR.

## Slice 10 progress (Ultimates, Mechanics, Overclock, The Long Haul)
- Stages 1 & 2 done (`s10-stage1`, `s10-stage2`): all 12 ultimates implemented in `shared/ultimates.ts` (`ORBITAL_STRIKE`, `ARC_BLAST` with teammate bracing, `MAGNET_STORM`, `TITAN_FRAME`, `BLACK_HOLE`, `CRYO_WAVE` with zero-damage truck ram shatter, `CHAIN_LIGHTNING` with rain spread & teammate battery top-up, `RAIL_LANCE`, `FAULT_LINE`, `PART_SWARM`, `REBIRTH`, `STASIS_FIELD` holding up to 96 squad bullets and releasing onto current positions), deterministic over 1,000 ticks replayed; `CoreDrop` from abominations (Yoke 15%, Trawler 50%, Landslide 100%), crashed satellite, and torso loss (`rollForSquad()` guarantees zero repeats in a squad of 6 across 50 seeds); `LOW_POWER = 20` floor enforced on firing and feeding (up to +50% radius/size); `Digit4` power keybind migrated cleanly without clashes on old saves (`client/src/settings.ts`); `client/src/ult-fx.ts` renders pillars, beams, domes, rings, fissures, "The Moment" (hum wind-up, bass hit, capped camera kick, 0.15 s user-screen hit-stop NEVER for driver), and `reduceFlashes` accessibility toggle.
- Stage 3 done (`s10-stage3`): `tools/build-questions.mjs` generated and second-pass verified `client/public/data/questions.json` (**3,330 verified questions**, **143 dropped**, **249 KB**) across all 10 subjects (`maths`, `science`, `geography`, `english`, `nature`, `body`, `space`, `measurement`, `logic`, `general`), paired with `shared/questions.ts` (deterministic hash + 4-choice shuffler + unlimited seeded runtime math); `shared/mechanics.ts` runs truck repair and overclock quiz jobs (up to 2 mechanics per truck at `0.85×` each = `1.7×` combined rate, fair RTT + queue timing allowance capped at 15 ticks so 0 ms vs 100 ms & 5% loss stay within 50 ms, shrinking perfect window `1.5 s -> 0.9 s`, streak bonus, wrong-answer spark + 1 s lockout, rider battery drain stops at `LOW_POWER = 20`); truck Overclock (`T.OC` / `ocCharge` + `cmd.drive` bit 5 on `ShiftLeft`) delivers `+35%` torque & top speed, `2×` fuel burn, `+4.4` heat rate, and faster wear past redline, replaying deterministically in driver prediction at 100 ms & 5% loss.
- Stage 4 done (`s10-stage4`): `shared/gen/regions.ts` defines all **8 regions** (`desert`, `ruined-city`, `pine-forest`, `coast`, `mountain-pass`, `industrial-belt`, `farmland`, `salt-flats`, changing every 3.5 km) plus `makeRegionPlace()` (4 sizes × 4 layouts, city districts, landmarks, environmental story props); `shared/gen/encounters.ts` defines **34 encounters** across all 7 categories (`places`, `threats`, `robots`, `weather`, `sights`, `choices`, `rare`) with `EncounterDirector` enforcing `>= 10 km` repeat spacing and `< 90 s` dead-air trigger (`maxQuietS < 120 s`); `shared/long-haul.ts` runs endless **The Long Haul** mode (distance & best-distance scoring, overclock ahead-of-truck spawns, **The Giant** once per run at `>= 15 km` on the horizon for ~10 min, falling when both legs drop at dam/bridge/refinery); Save version 5 (`shared/run.ts` migrating v1–v4 -> v5) persists `mode: 'haul'`, `region`, `bestDistance`, `giantSeen`, `encountersUsed`, and `crewUlts`.
- Stage 5 done (`s10-stage5`): The Long Haul wired into menu, `?haul=1` URL flag, and online rooms (`'haul'`); all 36 Slice 8/9/10 + body/driving/run tests pass (`slice10.test.ts` 7/7, `horde.test.ts` 8/8, `open.test.ts` 5/5, `run.test.ts` 6/6, `body.test.ts` 5/5, `driving.test.ts` 5/5); client production build **39 MB** (< 40 MB budget). Ready for PR.

## Merge and quality passes, 26 Dec 2026
- Slices 8 to 10 merged into `main` from branch `slice-7` (pull requests 11 to 13 had been merged into the stacked branches). Only `log.md` clashed; both halves kept.
- Checked after the merge: typecheck clean; 223 Node tests, 221 pass in one parallel run and the 2 timing tests (nav build time, tick p99) pass when their files run alone; 8 of 8 server tests pass. The game was not run.
- Added `QUALITY-PASS-A.md` (fix Slices 8 to 10 before Slice 11, ultimates two at a time) and `QUALITY-PASSES.md` (one pass after each slice).

## Quality pass A progress
Resume from the first item not listed here. Branch `quality-a`, cut from `main`.

### Defects, worst first
Found by reading the code against what a player can see, by drives in all three modes and by a two-window playtest at 100 ms and 5% loss. How to see each is in brackets. "Fixed" means fixed on this branch.

Breaks the game:
- B1 fixed. In an online open-road room the first person got a crew machine whose own mind kept running, so machine and person fought over every key: firing, braking and steering did nothing [create a room, Open 30m]. Later people got a new body on foot behind the truck, and a leaver's body stood still. Now `Open.take/give`: joining takes a place in the crew, leaving gives it back.
- B2 fixed. The machine at the wheel drove off while a person was still on foot [same room, second window].
- B3 fixed. In Dead Road nobody took an empty wheel while people rode [Dead 30m room, stay at the gun].
- B4 fixed. No ultimate was ever drawn: a second `case Ev.NOTE` could not be reached [any mode, key 4].
- B5 fixed. Cores, feeding, repair answers and overclock could not be reached with any key; the question pack was never loaded in play.
- B6 fixed. Long Haul: encounters, regions, places and the Giant are numbers only, nothing is drawn; bullets cannot hurt the Giant; its place is in the wrong coordinates after 1 km.
- B7 fixed. Long Haul had no crew, and losing the truck did not end the run.
- B8 fixed. Shots at the dead gave no sign of a hit or a kill.
- B9 fixed. A core was lost with the torso and wiped when put back on one's feet.
- B10 walls, garage and nests fixed; the tanker is still only a rule. The dead walk through walls; Dead Road's garage upgrades and tanker cannot be reached; nests burn by driving past.

Looks bad:
- L1 fixed. The dead are boxes, and dead on hills are drawn at the player's height.
- L2 fixed. Side mirrors are blank; the rear mirror shows mostly the crew.
- L3 fixed. A cracked windscreen is a flat white sheet over half the view [Long Haul, hit something at speed].

Feels bad:
- F1 hint added. With gears by hand, holding W stays in first or second at 40 km/h until the engine boils.
- B11 fixed. Whoever died in an open-road mode came back at the start of the road, kilometres behind the truck, and the whole road between was built in one tick (up to 385 ms). Trips stalled for ever. Now they come back at the truck, in a seat if it is moving.
- B12 fixed. On any hill the dead took the ground for a wall and ran sideways, so most of a horde circled 50 to 120 m off.
- B13 fixed. A machine rider whose gun jammed once never fired again; nobody mended a dead truck with no person about; a driver waited for ever behind an empty wreck.
- F4 fixed. 80 km/h through the dead was free. Each body at speed now costs radiator and a little speed, glass cracks, leapers may land on the truck. Without anybody doing anything the Long Haul breaks down first after 11 to 17 minutes and goes on; short trips and Dead Road can still be won.
- F2 fixed. Few of the dead come near a moving truck.
- F3 fixed. A runner within about 4 m of the truck's middle dies, even beside or behind it.

Reported and not so: brakes and handbrake that do nothing, and a Dead Road truck that never starts, were B1 and B3. By key: foot brake 41 to 6.5 km/h in 1.2 s; Dead Road alone starts and drives. The jump of z near 940 m is the origin moving (`shared/frame.ts`), not the picture.
Not yet explained: one Long Haul run where the player on foot lost every limb within 10 s with nobody in view; one truck stuck at 0 km/h near z 329.

### Ultimates, Gate 1
Why Orbital Strike and Arc Blast pass: pictures of every phase from the side and from two windows on a 100 ms, 5% line (`PLAYTEST.md`), and these numbers at 1920×1080 on an RTX 3060:
- Frame work with 24 dead: median 3.4 to 6.9 ms. Orbital worst 11.7 ms, Arc 11.1 to 12.7 ms once warm. The very first Arc of a page took 38 ms because the cab's shaders were built when a truck was first seen close; they and the first lost limb are now prepared while loading (on a quiet machine: 99th 9.5 to 11.2 ms, worst 10.9 to 18; the same scene with no ultimate has a worst of 11.7 to 18.2, so what is left over 14 ms is not the strikes).
- 24 deaths in one tick: 1.0 to 1.4 ms by steps, 0.9 ms for the events (each used to cost 1 to 2 ms).
- Bodies: at most 0.3 cm per frame after 2 s; all 354 points checked within 2.8 cm of the ground, on the road and on a 0.32 slope.
The other ten were caught in the same way from the side; all read at 30 m and none was cut.

### The dead, drawn
Real models, falls recorded at load, at most 6 bodies tumbling at once. Planted feet slip 6 to 7% of the running speed (armless 10%). 60 living, 40 bodies and 3 heaps: 6 draws, 0.2 ms median. Known: crawlers' hands slip; one clinging to a fast truck may trail it a little; a recorded fall can clip a wall.

### Server
Six people and 60 of the dead in one room: 0.31 ms a tick (99th 0.96, worst 2.5), 17.8 KB/s each, largest packet 1,133 bytes, on this machine. `ROOMS=2` in `SETUP.md` for the 2-core box.

### Whole runs, played by machines
`trip` seeds 5, 7, 21 and 33 end after 23 to 26 minutes, Dead Road after 13, and the Long Haul was still going after 32 (27 km). Worst tick 15 ms (before: 385 ms), average 0.2 ms.

### Speed and size
Quiet machine, 1920x1080, RTX 3060, 100 ms and 5% loss, 12 s of driving:

| | median | 99th | worst | draws |
|---|---|---|---|---|
| Open road, High / Low | 4.9 / 6.8 ms | 11.2 / 12.3 | 34.9 / 35.7 | 194 / 194 |
| Dead Road | 4.8 / 6.1 | 11.3 / 15 | 43 / 37.3 | 117 / 202 |
| Long Haul | 6.1 / 5.4 | 15 / 13.8 | 32.9 / 35.9 | 202 / 202 |
| Skirmish | 4.6 / 4.9 | 10.3 / 9 | 29.1 / 26.6 | 66 / 76 |
| Road trip | 6.1 / 6.1 | 10.8 / 10.9 | 13.2 / 12.3 | 125 / 121 |

Low hardly lightens the main thread; Slice 11 item 6 deals with it. The single worst frame falls in the first second of driving. Download 38 MB. All 32 test files pass one at a time.

### Passenger exit sync & hijacked raider truck fix
- Fixed passenger corrections spiking on exit (`shared/fleet.ts` `leave()` now clears side doors first while moving, widens rear exit to `-3.7 * TRUCK_SCALE`, and lifts the roof fallback above the cab roof collider; `shared/horde.ts` grounds players dragged & pinned by clinging zombies; `shared/open-trip.ts` promotes hijacked empty raider trucks to `friendlyIds` so crew bots continue driving if the lead truck wrecks).
- Regression test in `shared/test/fleet.test.ts` passes (`corr` on moving passenger exit at 100 ms, 5% loss: 48 -> 1). Ready for PR into `main`.

## Slice 11 progress (stress test, nobody sits out, new robots, awards & voices)
Branch `slice-11` stacked on `quality-a`.
- **Stage 1 (`s11-stage1`)**: Server stress test (`server/test/stress/run.ts`), dynamic room headroom admission (`server/src/headroom.ts`, CPU < 70% & free mem >= 300 MB from cgroup/`/proc/meminfo`), `CPUWeight=100` & `CPUQuota=160%` in `SETUP.md`, chunk furniture sliced ticking, and tick-rotated zombie thinking (`shared/horde.ts`). Quiet desktop baseline (12 × i5-10400F, 65 MB bare RSS, 0 rooms broke, worker heap cap 256 MB × 4 < 1500 MB `MemoryMax`):
  - 1 room: p50 2.53 ms, p99 4.17 ms, rss 151 MB, heap 22 MB, 14.0 KB/s, max 727 B
  - 2 rooms: p50 1.85 ms, p99 3.58 ms, rss 217 MB, heap 30 MB, 14.1 KB/s, max 741 B
  - 3 rooms: p50 1.81 ms, p99 4.01 ms, rss 275 MB, heap 36 MB, 14.2 KB/s, max 790 B
  - 4 rooms: p50 1.92 ms, p99 3.96 ms, rss 338 MB, heap 31 MB, 14.3 KB/s, max 757 B
- **Stage 2 (`s11-stage2`)**: Nobody sits out (`shared/pods.ts`, `shared/junk.ts`, `shared/fleet.ts`, `shared/arsenal.ts`): 1.5 s countdown -> head pod rocket in truck frame -> dashboard cradle seats 7..12 (4-bit seat index), ultimate stays with head, 3 s friend weld with 1–5 limb picks or 20 s free junk auto-weld, 8 predicted junk parts with lucky server effects, two-heads-one-body shoulder socket, friend throw.
- **Stage 3 (`s11-stage3`)**: New 3-LOD robots (`client/public/assets/body/robots.bin`, `client/src/robot-mesh.ts`, `client/src/robot-finish.ts`, `client/src/soldier.ts`, `client/src/looks.ts`, `client/src/gear.ts`) with finish shader, face/kit splicing, 10% LOD hysteresis, and screen-door dithered fade.
- **Stage 4 (`s11-stage4`)**: 35 awards with saveable card (`shared/tally.ts`), Kokoro-82M Apache-2.0 talking robot voices (`client/public/assets/voice/`, `tools/voice/build.py`) with 6 personalities, optional typed messages (off by default). Production build 40 MB.
- **Verification**: `npm run typecheck` clean; 33/33 Node test files (244/244 tests, `slice11.test.ts` 7/7, `nav.test.ts` 22/22 idle); 9/9 server tests (`headroom.test.ts` + `rooms.test.ts`, 6p/24-body `tickMs: 0.39`, `most: 931 B`, `13–14.6 KB/s`); Playwright High & Low `?mode=open&dead=1&perf=1` 0 console/page/shader errors, 61–132 draws. Ready for PR on `quality-a`.

## Quality pass 11 progress
Branch `quality-11`, cut from `slice-11`. No new features.
- **Defect fixed (`client/src/soldier.ts` `leaveGhost` & `detail`)**: After the first LOD cross-fade completed (`ghost.setEnabled(false)`), subsequent LOD switches never re-enabled `this.ghost`, causing the outgoing mesh to pop away while the incoming mesh dithered in from empty. Also cleared stale fades if a robot left view mid-fade and returned at a different LOD. Now `g.setEnabled(true)` runs on every cross-fade and off-screen mid-fade transitions reset cleanly.
- **150 ms / 3% loss netcode audit**: Verified 2-player Dead Road pod flight, dashboard cradle landing, junk auto-weld, moving exit, and on-foot running with 4 predicted junk parts (`WASHER + PIPE + POST + WHEEL`): P0 riding `corr = 0`, P1 `corr = 2` (1 pod pop, 1 exit) and **0 corrections** during junk-part movement.
- **Keys, settings & clarity**: `voices` (default on) and `chat` (default off; Enter ignored when off) persist via `settings.ts`; no new key added to default controls.
- **Tests & build**: `npm run typecheck` clean, `slice11.test.ts` 7/7 + `fleet.test.ts` 13/13 pass, production build 40 MB. Ready for PR on `slice-11`.

## Slice 12 progress (the truck is home, saves, progress that travels)
Branch `slice-12` stacked on `quality-11`.
- **Stage 1 (`s12-stage1`)**: 12 truck mounts × 1 byte (`shared/upgrades.ts`, `shared/workshop.ts`), 27 parts in 3 tiers, 6 show-off `Look` slots, 3 `Habit` counters, radio knob (`Op.RADIO`), roof platform seat (`Seat.ROOF = 6`), friend docking (`Op.DOCK`), single-draw-call merged 3-LOD rig (`client/src/rig-parts.ts`, `client/src/rig.ts`), 2-draw thin-instanced crates & mines (`client/src/crate-view.ts`), SVG icons (`client/src/rig-icons.ts`), 3D Garage UI at stops (`client/src/garage.ts`), and 3-dial dashboard (`Fuel`, `Heat`, `Hull` + radio badge in `client/src/dash.ts`). No new keys (hold-X bolts crates; hold-Q wheel controls radio/garage/dock).
- **Stage 2 (`s12-stage2`)**: Browser-local personal profile (`client/src/profile.ts`: blueprints, award wall, furthest leg per track) sent on room join (`blueprints` u32) to widen garage/crate offerings while every new run starts with a bare truck and fair `starter(leg, seed)` packs.
- **Stage 3 (`s12-stage3`)**: 4 run lengths (`short` 3 legs, `long` 6 legs, `story` "The Road Home" 12 legs, `haul` plateau at 60 km and Last Base holdout + end at 100 km).
- **Stage 4 (`s12-stage4`)**: Save v6 (`shared/run.ts`, `shared/saves.ts`, migrating v1–v5), HMAC-SHA256 signed envelopes with rotating keys (`server/src/sign.ts`, `$STATE_DIRECTORY/keys.json`), unverified badge on tampered/unsigned saves, 3 browser save slots with separate photo keys and JSON export/import (`client/src/menu.ts`), `reassignGroup()` for new groups, weekly road save refusal. Ready for PR on `quality-11`.

## Quality pass 12 progress
Branch `quality-12`, cut from `slice-12`. No new features.
- **Defects fixed**:
  - `client/src/game.ts` `syncGarage()` replaced hardcoded numeric truck-state indices and per-frame scratch allocation with a reused `Float32Array(TRUCK_SIZE)` populated via `T.*` enum constants.
  - Added `'Roof platform'` to `SEAT_NAMES` (`client/src/game.ts`) so entering/swapping to `Seat.ROOF` (6) displays the seat name on screen.
  - Added starting-leg selector button in `client/src/menu.ts` whenever `furthestLeg` > 0 so unlocked legs can be selected cleanly with starter packs.
- **150 ms / 3% loss netcode check**: 2-player Dead Road drive with 8 mounted upgrades and roof-platform rider (`Seat.ROOF`) held `corr = 0` for both players with all 8 parts synced cleanly.
- **Tests & build**: `npm run typecheck` clean, `npm run build` 40 MB, `slice12.test.ts` + `fleet.test.ts` + `rooms.test.ts` pass. Ready for PR on `slice-12`.

## Slice 13 progress (two tracks, real landmarks, wild places, new enemies)
Branch `slice-13` stacked on `quality-12`.
- **Stage 1 (`s13-stage1`)**: Two-track system (`shared/gen/tracks.ts`) with Desert (6 region kits, heat rule) and Europe (8 region kits incl. Exclusion Zone with radiation rule); `RegionStreamer` (`client/src/region-stream.ts`) keeps <= 2 resident kits, prefetches 2 km ahead via Cache Storage, budgets uploads <= 2 ms/frame, extends current region seamlessly on slow lines (zero loading screens), and caps GPU textures <= 256 MB High / 128 MB Low; `FarLayer` (`client/src/far-layer.ts`) anchors all 11 generic landmark silhouettes at 64-bit world coordinates on the 900–1320 m horizon ring in <= 3 draw calls with zero rebase jump.
- **Stage 2–3 (`s13-stage2`, `s13-stage3`)**: All 18 Desert & Europe track places with 4 structural layouts each, `pickDistinctBuilding()` enforcing no identical building within 150 m, flat desert vs pitched European/panel/bunker architecture in `shared/gen/roadside.ts`, Desert/Europe track toggle in `client/src/menu.ts` and `server/src/room.ts`, strict content compliance (no religious buildings/symbols, real flags, Cyrillic, or WWII markings).
- **Stage 4 (`s13-stage4`)**: All 13 beyond-town special places (toll plaza, border wall, drive-in, quarry, prison, observatory, harbour, campus, film set, robot factory, seed vault, ferry crossing, truck stop), 200–380 m off-road detour sites with driveable terrain pockets (`Highway.lie()`), Cargo jobs (`fragile`, `bomb`, `battery`), story fragments, secrets, and rare finds (`shared/open.ts`).
- **Stage 5 (`s13-stage5`)**: Five new enemies in `shared/horde.ts` (`SHAMBLER`, `GASBAG` with 6 s corrosive cloud, `RIOT` with 80% frontal shield bypassed by headshots/flanking, flying `PICKER` drone that steals loose limbs/crates, and fast leg-biting `HOUND`), escape-7 extended kind wire encoding in `shared/net.ts` (< 1,200 B), and 3-draw-call thin-instanced silhouettes in `client/src/wild-machines.ts`.
- **Verification**: `npm run typecheck` clean; `slice13.test.ts` (4/4), `horde.test.ts` (9/9), `open.test.ts` (6/6) pass; `npm run build` 40 MB raw / **30.6 MB gzipped** (`32,040,247` B). Ready for PR on `quality-12`.

## Quality pass 13 progress
Branch `quality-13`, cut from `slice-13`. No new features.
- **Defects fixed**:
  - `client/src/far-layer.ts`: `update()` previously checked only world-space camera displacement (`moved < 1.5`), so on an origin rebase (where `originX`/`originZ` shifts while `camWX`/`camWZ` stays unchanged) landmark vertices stayed in old local coordinates until the camera moved 1.5 m. Now tracks `lastOriginX`/`lastOriginZ` and forces immediate local-vertex rewrite on rebase.
  - `shared/horde.ts` `struck()`: added a low quadrupedal hitbox branch (`0.46..0.58 m` high) for `ZKind.HOUND` so low shots aimed at hounds connect reliably instead of passing underneath humanoid torso height.
  - `client/src/ground.ts` & `client/src/game.ts`: passed `settings.graphics === 'low'` into `Ground` -> `RegionStreamer` so Low graphics enforces its 128 MB GPU texture budget.
- **150 ms / 3% loss netcode & verification**: 2-player Europe track sync with all 5 new enemies held `p0Corr = 0`, `p1Corr = 0`; low 0.5 m shot connects on Hound; `npm run typecheck` clean; 19/19 tests (`slice13.test.ts`, `horde.test.ts`, `open.test.ts`) pass; `npm run build` 40 MB. Ready for PR on `slice-13`.

## Slice 14 progress (every run different, weekly road, clips & host mode)
Branch `slice-14` stacked on `quality-13`.
- **Stage 1 (`s14-stage1`)**: `StoryDirector` (`shared/director.ts`) implements 5-act story pacing for Short/Long/Story trips, Long Haul region waves + town breathers + Giant peak + 100 km Last Base, adaptive squad reader (disabled on Weekly Road), <= 120 s max quiet stretch across 10 seeds, and all 4 colliding systems (`stepCollidingSystems`: crop fire spread, chain wreck explosions, collapsing horde piles onto trucks, wind-carried corrosive gas clouds).
- **Stage 2 (`s14-stage2`)**: 7 selectable Road Conditions (up to 3 stacked with score multiplier) in `shared/conditions.ts` & `client/src/menu.ts`, deterministic ISO-week Weekly Road with persisted leaderboard & fallen-crew wrecks (`server/src/weekly.ts`, `GET /weekly`, strippable crates in `shared/open.ts`), and sidegrade Robot Frames + Crew Wall.
- **Stage 3 (`s14-stage3`)**: Per-player `MomentRecorder` (12 KB 10 Hz ring buffer, top 8 deduplicated moments) and `recordMomentClip` / `renderFallbackCard` (`client/src/clips.ts`) supporting 720p30 WebM `MediaRecorder` with automatic 1280×720 dashcam PNG card fallback.
- **Stage 4 (`s14-stage4`)**: Host Mode (`server/src/remote-fight.ts`, `HostLoop` multi-seat routing in `shared/match.ts`, `server/src/room.ts`, `client/src/online.ts`, `client/src/link.ts`) when server admission refuses a fight at lobby/truck/checkpoint, checkpoint recovery on host drop, unverified save marking, and guest delay notice. Discord Activity requirements documented in `decision.md`.
- **Verification**: `npm run typecheck` clean; `slice14.test.ts` (5/5) & `npm run test:server` (9/9) pass; `npm run build` 40 MB. Ready for PR on `quality-13`.

## Quality pass 14 progress
Branch `quality-14`, cut from `slice-14`. No new features.
- **Defects fixed**:
  - `client/src/game.ts`: wired per-frame zero-alloc `MomentRecorder.record()` sampling during open-road play and automatic moment tagging (`down`, `rescue`, `crash` on > 9 m/s sudden deceleration) so end-of-run clips always have live telemetry frames rather than an empty buffer.
  - `server/src/room.ts` & `server/src/main.ts`: wired `Room.onWeeklyOver` -> `WeeklyBoard.record()` when a Weekly Road room finishes so completed/fallen weekly runs automatically record leaderboard distances and spawnable fallen-crew wrecks.
- **Verification**: `npm run typecheck` clean; `slice14.test.ts` (5/5) + `slice13.test.ts` (4/4) + `slice12.test.ts` (7/7) pass; `npm run build` 40 MB. Ready for PR on `slice-14`.

## Slice 15 progress (optimisation and polish — no new features)
Branch `slice-15` stacked on `quality-14`.
- **Stage 1 (`s15-stage1`) — Before baseline (`npm run stress -- 0.45 4`, quiet 12 × i5-10400F, 65 MB bare RSS, 0 rooms broke)**:
  - 1 room: p50 2.20 ms, p99 3.80 ms, worst 5.4 ms, rss 156 MB, heap 29 MB, 14.4 KB/s, max 804 B
  - 2 rooms: p50 1.81 ms, p99 3.88 ms, worst 8.2 ms, rss 216 MB, heap 27 MB, 14.5 KB/s, max 791 B
  - 3 rooms: p50 1.87 ms, p99 4.77 ms, p99 worst 10s 7.22 ms, worst 12.1 ms, rss 280 MB, heap 36 MB, 14.9 KB/s, max 853 B
  - 4 rooms: p50 1.85 ms, p99 4.14 ms, worst 8.5 ms, rss 348 MB, heap 31 MB, 14.9 KB/s, max 810 B
- **Stage 2 (`s15-stage2`) — Client optimisation**:
  - `client/src/assets.ts` `readGlb()`: direct `Uint16Array` index decoding when vertex count <= 65,535 (halving index RAM & GPU upload bytes and eliminating temporary `Float32Array` copies) plus tightly-packed `Float32Array` fast path.
  - `client/src/stage.ts`: exact shadow-map texel snapping (`TEXEL_STEP = (86 / 2048) * 192` m) in `follow()` to eliminate shadow-edge crawling; added `probeWebGpu()` behind `?webgpu=1` flag (WebGL2 kept as default).
  - `client/src/ground.ts` & `client/src/game.ts`: behind-viewer chunk culling in `Ground.update(..., lookZ)` on High and Low; added JS heap MB & resident region texture MB to `?perf` (`client/src/perf.ts`) and live `F3` HUD readout.
- **Stage 3 (`s15-stage3`) — Server hot-path optimisation**:
  - `shared/horde.ts`: replaced closure-allocating `.some()`/`.find()` calls in `spawn`, `tryGrabLoose`, and `tryStartFusion` with zero-alloc indexed loops, and switched `nearestFriendly`/`nearestFriendlyTruck` to squared-distance checks.
  - `shared/net.ts`: switched player/truck/zombie culling in `write`, `writeFleet`, and `writeHorde` to squared-distance comparisons and zero-alloc pile loops.
  - `shared/gen/tracks.ts`: removed `Math.hypot` from `radiationAt()` so all `shared/gen/` code stays strictly cross-engine bit-identical (`gen.test.ts` 9/9).
  - **After baseline (`npm run stress -- 0.45 4`, quiet machine, 0 rooms broke)**:
    - 1 room: p50 2.64 ms, p99 4.17 ms, worst 5.7 ms, rss 157 MB, heap 28 MB, 14.4 KB/s, max 804 B
    - 2 rooms: p50 2.04 ms, p99 4.10 ms, worst 9.4 ms, rss 218 MB, heap 34 MB, 14.5 KB/s, max 791 B
    - 3 rooms: p50 1.94 ms, p99 4.28 ms, p99 worst 10s 6.06 ms, worst 8.7 ms (-28%), rss 284 MB, heap 35 MB, 14.9 KB/s, max 853 B
    - 4 rooms: p50 1.89 ms, p99 4.10 ms, worst 8.7 ms, rss 348 MB, heap 35 MB, 14.9 KB/s, max 810 B
- **Stage 4 (`s15-stage4`) — Polish & full sweep**: Verified rebindable keys, `reduceFlashes`, colourblind-readable ping icons, readable 3-dial dashboard, quick reconnect, 40 MB raw / 30.6 MB gzip first-download build, `npm run typecheck` clean, `npm run test:server` (9/9), and `shared/test/*.test.ts`. Ready for PR on `quality-14`.

## Post-Slice 15 Gameplay & Optimization Pass (`slice-15`, `aeb3531` + `084373f`)
- **Dev startup fixes (`aeb3531`)**: Replaced `stage.solid.clone()` in `client/src/crate-view.ts` & `client/src/wild-machines.ts` with fresh `StandardMaterial` + `breathe()` (eliminating Babylon 9 `Scenerybody` plugin lookup crash), patched Babylon 9's `vertexColorMixing` `#ifdef INSTANCESCOLOR` guard in `client/src/stage.ts`, and clamped `ringMesh.thinInstanceCount >= 1` in `client/src/rig.ts`.
- **Gameplay & feel (`084373f`)**:
  - Fixed cover shooting (`muzzleOrigin()` in `shared/aim.ts`, synced `s.lean`/`s.eye` and low-cover `LMB` peek in `shared/player.ts`, 9/9 `cover.test.ts`).
  - Added toggleable two-layer tactical Enemy Outline HUD (`client/src/outline.ts`: 0-draw-call post-fog Fresnel rim + occluded-only `depthFunction = GREATER` contour on living hostile humans).
  - Added `Easy` / `Medium` (default) / `Hard` difficulty selector with tougher robot frames and slower bleed across Start Menu, Settings, and Online Room Lobby.
  - Raised simultaneous ragdoll budget `8 → 18` with 3.2 m human ragdoll freedom, 1.85× knockback, adaptive 4→2 solver iterations, sparse sweeps, sleeping-ragdoll bone-upload freeze, and corpse shadow culling (> 22 m).
  - Restored smooth grapple upward liftoff (`tug = 0.85`, `reel = 14`, `reelAccel = 68`, `maxSpeed = 20`, 0.55× gravity only while reeling; 13/13 `grapple.test.ts`, 10/10 `net.test.ts`).
  - Removed per-frame hot-loop allocations in `client/src/soldier.ts`, `client/src/game.ts`, and `client/src/crowd.ts`. User now comfortably runs max FPS.
- **Verification**: `npm run typecheck`, `npm run build`, `npm run test:server` (9/9), `shared/test/*.test.ts`, and live Chromium WebGL check (`ERRORS: []` on Start Menu, Skirmish, Dead Road).

## Slice 16 planned & handed off (`SLICE-16-PROMPT.md`)
- Captured Josef's next-phase scope across `SLICE-16-PROMPT.md`, `continuation.md`, `PLAN.md`, `HANDOFF.md`, `MAPS.md`, and `decision.md`: hold-`X` car seat selector, night longer than day, stronger zombies, more frequent truck breakdowns, slower/easier overclock quiz questions, realistic 250 km/h truck physics + engine parts/field fixing, city gas stations & power stations with 2-person co-op heavy battery carry (while still shooting), and dense Sculta 3D surroundings built by parallel Neon 4 High agents.

## Slice 16 Stages 1 & 2 (`slice-16`)
- **Stage 1 — Seat picker, long night, stronger zombies, frequent breakdowns & gentler Q&A**:
  - Hold-`X` seat-selection radial (`Op.SEAT_PICK = 43`, `Fleet.pickSeat()` in `shared/fleet.ts`, `seatWheel()` / `seatDo()` in `client/src/game.ts`): choose Driver, Passenger, Gunner, Bed Left/Right/Rear, Roof (when fitted), Overclock (moving non-driver), or Exit/Bail out while riding; tap `X` retains quick exit/interact.
  - Longer night cycle (`DAY_CYCLE_S = 480`, `dayCycle()` in `shared/tuning.ts`: 30% day, 8% dusk, 54% deep night, 8% dawn) wired to smooth lighting/sky/headlight blending (`stage.blendMood()` in `client/src/stage.ts` & `client/src/game.ts`).
  - Buffed zombie & abomination durability, melee/window-cling damage, and ramming radiator wear (`shared/horde.ts`), scaled cleanly by difficulty.
  - Periodic roadside/night mechanical breakdowns (`breakdownT` in `shared/open.ts`) + gentler, slower Repair/Overclock Q&A (`BASE_PERFECT_TICKS = 4.5s`, `MIN_PERFECT_TICKS = 2.8s`, slower step decay, `0.6s` lockout, zero arm damage on wrong answer, easier question weighting in `shared/mechanics.ts`, `shared/questions.ts`, `client/src/jobs.ts`).
- **Stage 2 — Realistic 250 km/h highway physics & Spare Engine Parts**:
  - Upgraded 5-speed V8 torque/gearing (`TORQUE` peaking 625 Nm, `limit 6200`, `clutch 1250`, high-speed aero downforce & roll damping, `SUB = 5` substeps in `shared/truck.ts`), fixed automatic transmission clutch-bite wait in `gearFor()` (`shared/driving.ts`), updated 260 km/h speedo / 7000 RPM tach (`client/src/dash.ts`), and scaled FOV rush + wind audio up to 250 km/h (`client/src/game.ts`).
  - Added consumable `Spare engine parts` (`Up.PARTS = 28`, `PARTS_MOUNT = 15` in `shared/upgrades.ts`, `shared/workshop.ts`, `shared/open.ts`) spawned at run start (leg 0) and highway stops/garages for fast hold-`X` roadside breakdown recovery.
- **Verification**: `npm run typecheck` clean, 58/58 shared tests (including new `shared/test/slice16.test.ts`), `npm run test:server` (9/9), `npm run build`, and live Chromium WebGL smoke test (`?mode=open`, `?mode=open&dead=1`, `ERRORS: []`). Stages 3 & 4 (city Gas/Power stations + 2-person co-op heavy battery carry + Sculta 3D Neon 4 High surroundings) remain ready for next session.



## 26 Dec afternoon: everything merged, the truck slowed, Slices 17 to 19 planned (planning chat, docs and art only)
- `main` fast-forwarded to `slice-16` (`e32e91b`): quality pass A, Slices 11 to 15 with their quality passes, the post-Slice 15 pass and Slice 16 Stages 1 and 2. No clashes.
- Checked on the merged code: typecheck clean; server tests 8 of 8; shared tests all pass except `driving.test.ts` "the automatic box runs through all gears and back without stalling" (gear stays at 5 after braking since the 250 km/h retune). Slice 16 Stage 2b fixes it. The game was not run.
- Josef overturned the 250 km/h truck: about 100 km/h, unreliable and comic. Amendment appended to `SLICE-16-PROMPT.md` (Stage 2b, Stage 3 and 4 changes, team, gates); new `SLICE-17-PROMPT.md`, `SLICE-18-PROMPT.md`, `SLICE-19-PROMPT.md`; `DONT-TOUCH.md` "Plan from 26 Dec afternoon"; `QUALITY-PASSES.md` now covers Slices 16 to 19.
- Truck module source art added in `art/truck/` (8 modules, near and far GLBs, viewer, notes). Not loaded by the game until Slice 17.

## Slice 16 Stages 2b to 4 and the car (`slice-16`, 26 Dec 2026)
Tags: `s16-stage2b`, `s16-stage3`, `s16-stage4`, `s16-car`.

- **Stage 2b, the slow truck:** 98 km/h, a 6 s burst to 116, raiders a little faster than the truck; the failing `driving.test.ts` is fixed. The enemy outline shader works on meshes without normals.
- **Stage 3, pit stops:** fuel stops, power stations, the heavy battery for two with one hand free to shoot, "Left!" and "Right!", limping on fumes, headlamps on battery power; bot crews refuel, fetch and mend by themselves.
- **Stage 4, surroundings:** 27 Sculta models (landmarks, stations, roadside things), streamed per track while driving. `npm run size` prints what a player downloads.
- **The car (asked for by Josef during the slice):**
  - Follow camera on the camera key (middle mouse), in every seat, with one small dial (`client/src/chase.ts`).
  - Drifts: handbrake and wheel start one, throttle holds it; smoke, tyre marks (`client/src/skids.ts`), slide angle on the dial, slow overclock charge.
  - Thirteen troubles that announce themselves 8 to 12 s ahead (`shared/faults.ts`), six of them put right with taps of `X`. They replace the four silent breakdowns. Part of Slice 17 Stage 2; a note at the end of `SLICE-17-PROMPT.md` says what is left.
- **Fixed on the way:** after a restore with two trucks the bot crew sat for ever behind the empty one.

### Checked
- Typecheck and build clean; server tests 9 of 9; every shared test passes except the two timing checks under "Known".
- Browser (RTX 3060, 1280x720): High 118 to 129 draws, Low 80 to 82, 60 fps, no console errors, on both tracks and in both modes, from the seat and from outside.
- 100 ms and 5% loss: no correction of the truck through a drift, a stall, a jammed gearbox and a slammed bonnet. Two minutes at 98 km/h on each track: largest correction 1.4 cm. One of 1.42 m, seen once after an impact earlier in the slice, did not come back, but its cause was not found.
- Download: first 39.67 MB raw, 32.00 MB gzipped (30.52 MiB of 30.6). Streamed: desert 3.65 MB raw, 0.90 gzipped; europe 3.64 and 0.90.
- `npm run stress -- 2 2`: two rooms p50 0.49, p99 0.89, worst 2.7 ms, 245 MB, 12.1 KB/s, largest packet 812 B. `main` on the same day, one room: 0.48, 1.06, 2.1 ms, 172 MB, 826 B, against 0.51, 1.03, 2.1 ms, 182 MB, 800 B now. The older table in `SETUP.md` shows about four times higher tick times for reasons not looked into; compare only runs from the same day.
- Machine crews, whole Short trips. Medium: 5 of 5 finish (Open Road 29 to 33 min, Dead Road 14.5). Hard, Open Road: 6 of 8 (7 of 8 before the car work); the others run out of the 40 minutes because raiders shoot the truck to pieces, not because of troubles.

### Known
- `trip.test.ts` now plays at Medium, the game's default; before, it played at Hard.
- Two tests time themselves and can fail on this machine: `nav` "building is quick" (limit 420 ms, takes 421 to 443, the same before this work) and `open` "Gate 1" when other tests run beside it (passes alone).
- `shared/open.ts` `tickTrackRules`: the desert heat rule compares `T.TEMP`, which is in degrees, with 0.78 and 0.92, so it never does anything. Found, not fixed.

### Not checked
- Nobody has played it by hand yet: how the drift feels, whether the troubles are funny or a nuisance.
- The Lighthouse box: `ROOMS=2` stays until a stress test there says otherwise.

## Quality pass 16 progress (`quality-16`, cut from `slice-16`)
- **Done: desert heat.** The rule compared degrees with a share and never did anything. The sun now adds 1.2 degrees a second at speed up to 101, a heatwave 2.4 up to 107: a healthy engine sits near 95 and 103, below where damage starts. New test in `faults.test.ts`. Medium trips on the desert: 7 of 7 finish with it, 6 of 7 without.
- **Done: ramming at 150 ms and 3% loss.** Ten scripted runs of 150 s, weaving into roadside things: Open Road 0 corrections over 2 cm in 5 runs. Dead Road a few, 3 to 10 cm on average; one of 0.72 m, in a run where the script put a thrown-out driver back in the seat. The 1.42 m jump from Slice 16 was not seen again; its cause is still not known.
- `BACKLOG.md` started: ideas only, Josef picks.
- **Done: the 1.42 m jump.** Two windows in a real room showed it at once: whoever took the wheel of a rolling truck saw it leap ahead by the delay (1.06 and 1.44 m). It now goes on from where it was drawn and the difference fades (`shared/net.ts`, test in `open.test.ts`: 1.34 m in one tick before, under 0.6 now). Same play after the fix: largest correction 2 mm.
- **Two windows in a real room** (Ann drives, Bo at the gun, follow camera, a drift): Open desert at 100 ms and 5%, Dead europe at 150 ms and 3%, about 40 s of driving each, by script. 60 fps in all four windows, no console errors, no corrections of the players; Bo sees Ann's drift, smoke and marks.
- **Speed:** `?perf=8` at 1280x720: High 60 fps, 123 to 129 draws (162 most); Low 60 fps, 55 to 60 (92 most). Stress, one room for 2 min: p50 0.50, p99 1.04, worst 2.5 ms, 173 MB, 13.3 KB/s, largest packet 800 B: as after Slice 16. First download unchanged, 30.52 MiB.
- **Tests:** typecheck clean, server 9 of 9, shared all pass but `nav` "building is quick" (425 ms against 420, see Slice 16); `open` passed on its second run.
- **Keys and settings:** no new key; settings save and come back after a reload.
- **Not done:** no whole trip in two windows, start to finish (machine crews play whole trips in the tests); no picture set against the last pass; the feel is for people to judge.
- **Note:** a test server run from `server/` keeps rooms in `server/data`; with `ROOMS=2` it dropped two old empty saved rooms there. Give test servers their own `DATA` folder.

## Slice 17 progress (`slice-17`, cut from `quality-16`)
- **Stage 0, fill the road: first part done (26 Dec 2026, late).** Twelve streamed Sculta buildings, six a track: mud house, eating house, shelled house, two-shop block, goods depot, tyre workshop; farmhouse, brick corner shop, barn, terrace, mill, panel block. Hamlets of up to three on ordinary stretches (`houseChunk` in `shared/gen/stream-art.ts`), on level ground, off every lane, neighbouring stretches never share a kind. Test: `shared/test/houses.test.ts`.
  - Longest stretch without a building within 80 m, six seeds a track: 640 to 1841 m before, 322 to 700 m now.
  - Speed at 1280x720: High 60 fps, 118 to 125 draws (162 most, as before); Low 55 to 56 (92 most). First download unchanged (30.52 MiB); streamed art 5.09 MB (desert) and 5.11 MB (europe) of the 6 allowed, 1.25 and 1.21 gzipped.
  - Two windows in a real room, 30 s each: 60 fps, no console errors, largest correction 11 cm at 150 ms and 3% loss.
  - Typecheck clean; every shared test passes (`open` on its second run). Server tests not run again: nothing in `server/` changed since the pass.
  - Medium trips, eight seeds, without and with the buildings: 7 and 6 finish. Desert 3 and 13 run out of time with them, and took 38 minutes without; too few trips to tell a difference.
  - Test control `__DW__.game.link.control({ k: 'give', along: 1500, calm: true })` moves the crew that many metres down the road.
- **Left of Stage 0:** the middle distance is still bare; yard clutter between houses; about 0.9 MB of streamed art left a track, so new kinds should reuse parts or replace something. Stress with the buildings, one room for 1 min: p50 0.51, p99 1.04, worst 2.3 ms, 164 MB, 15.0 KB/s, 800 B. The old box towns (`building`, `euroBuilding` in `shared/gen/roadside.ts`) look plain beside the new houses: use the new ones there.
- **Waiting on branch `slice-17-towns`** (one commit on top of the houses): towns get the new houses along their main street, no overlaps (46 before), pictures good, 147 to 151 draws standing in a town at High. Every shared test passes but `nav`'s time limit. Not merged because one of seven Medium trips, Open desert seed 9, got stuck at 8.01 km. No town stands there; the nearest thing is a depot 15 m from the middle of the road. Without the town change that trip finishes in 26 minutes.
- **Found, not fixed:** a machine crew got stuck at 11.07 km on Open europe seed 3 at Medium, before the buildings were added (with them it gets through).
- **Next:** find out why a crew gets stuck (desert 9 on `slice-17-towns`, europe 3 on `quality-16`; perhaps the same cause: `shared/test/trip.ts` plays them again exactly), merge `slice-17-towns`, the rest of Stage 0, then Stage 1.
- **Stage 0 finished & stuck crews fixed (27 Dec 2026):**
  - Root causes of stuck bot crews: (1) `Pilot` zeroed steering (`c.mx = 0`) while stalled & cranking, drifting coasting trucks 70 m off-road into boulders (`desert 9`); (2) `Pilot` had zero static-obstacle awareness, so a shoulder wreck (`europe 3` chunk 50, `z=6413`) trapped it in an endless 4.5 s full-lock reverse figure-8 loop. Fixed in `shared/driver.ts` (keep steering while stalled, zero-alloc 3-ray static obstacle feelers + lateral `avoid`, shorter adaptive reverse with rear feeler + post-reverse `avoid`, off-road return) + `shared/gen/roadside.ts` (wrecked cars `7.6–11.4 m` off centreline) + `shared/crew.ts` (`Fleet.right()` for flipped bot trucks).
  - Merged `slice-17-towns` into `slice-17`. Added `yardChunk` (yard clutter between houses) and `midChunk` (42–125 m middle-distance buildings/props reusing existing streamed GLBs, 0 extra bytes) in `shared/gen/stream-art.ts` & `shared/gen/roadside.ts`.
  - Measured max bare gap without a building within 80 m (6 seeds/track): Desert **307–486 m** (was 640–1841 m), Europe **306–412 m**, with 249–279 middle-distance structures per trip and **0 overlaps**.
  - Chromium WebGL2 Stage 0 audit: Desert Road High **135 draws / 60 fps**, Desert Town High **139 draws / 60 fps**, Low **91 draws / 60 fps**; Europe Road High **132 draws / 60 fps**, Europe Town High **141 draws / 60 fps**, Low **92 draws / 60 fps**; 0 WebGL warnings.
- **Stage 1 done (`s17-stage1`):**
  - Added `readGlbTree(buf, raw = true)` in `client/src/assets.ts` (preserves empty pivot nodes, parent indices, mirrored transforms, `extras`). Copied all 14 module GLBs (`searchlight, shockcage, plow, harpoon, thumper, armsocket, sling` near+far; `stacks` excluded) to `client/public/assets/stream/truck/`.
  - Built `client/src/module-links.ts` (pure zero-alloc FK + `solveLink`) and `client/src/truck-modules.ts` (Cache Storage streaming, 1-draw skinned near / 1-draw static far, `<= 2` draws when `fx_beam`/`fx_arc` active). Wired into `rig.ts`, `rig-parts.ts`, and `garage.ts` (3D Module Preview T1/T2/Damaged/FX). Verified all 14 GLBs + link math in `tools/test-module-loader.mjs` AND visually inspected all 3 modules in Chromium screenshots (caught & fixed `MovingLights` reset, shader warm-up, `fx_beam` alpha, bonnet underside).
- **Stage 2 done (`s17-stage2`):**
  - Added `T.LOST`, `T.BONNET`, `T.LAMP_L`, `T.LAMP_R`, `T.PLOUGH`, `T.SEARCH`, `T.SYAW`, `T.SPITCH`, `T.SHOCK_CD`, `T.FLARES`, `T.NOISE` to `shared/truck.ts` and synced in `shared/net.ts`.
  - Built `shared/loose-parts.ts` + `Fault.LOOSE_PART` + `client/src/loose-view.ts` + `Pickup.setLost()` (all 8 `PartBit`s shed, tumble, pick up, bolt back on with `X`, skip protected mounts; missing door/mirror/bumper/tailgate/exhaust effects implemented).
  - Built bonnet-up repairs (`T.BONNET = 2`, `BONNET_BOX` front bullet/zombie cover, hinged `Pickup.setBonnet()`, engine-bay `LightPriority.WORK` cone, over-shoulder repair camera in `game.ts`), distinct per-fault warning FX (`client/src/bonnet-fx.ts` + `engine_knock` audio), and maintenance/upgrade fault-rate scaling (`faultRateScale`).
- **Stage 3 done (`s17-stage3`):**
  - Built `shared/noise.ts` (`NoiseField`, 12 source kinds, `NO_EXHAUST_MULT = 1.5`, `< 0.3 ms/tick`) + `shared/test/noise.test.ts`; wired into `World`, `Horde` (sleeping off-road hordes, noise attraction, spawn boost within 60 cap, quiet hiding), `Faults`, `Dash`, and `ChaseHud` noise bars.
  - Built `client/src/eye-shine.ts` (1-draw retroreflective far-crowd night eye-shine wired into `crowd.ts` + `trucks.ts` beam).
- **Stage 4 done (`s17-stage4`):**
  - Built `client/src/moving-lights.ts` + `scenery-material.ts` fixed 8-light array (4 on Low; priority: searchlight > headlights > flares <= 4 > work light).
  - Built `shared/flares.ts` + `shared/test/flares.test.ts` + `client/src/flare-view.ts` (45 s burn, 18 m light, max 4 moving lights oldest dims first, 25 m Runner lure via `steerToward`, cab refill at stops/crates).
  - Built individual headlight damage (`T.LAMP_L/R`), Spare parts repair & roadside wreck scavenging (`LAMP_SCAVENGE`), dash & HUD warning lamps.
  - Built **Searchlight** (`Op.SEARCHLIGHT`, passenger aim + fire-lock, 70 m cone, 1.2 s Runner blind / 6 s cd, battery drain), **Shock Cage** (`Op.SHOCK_CAGE` + cab `F`, 0.14 charge, 8 s cd, throws clingers 3–5 m + welder orange-white arcs + `shock_crack`), and **Ram Plough** (`Op.PLOUGH_POS` Low scoop/half dmg, Mid, High front steel shield + radiator overheat).
- **Stage 5 code & unit tests done (final Chromium night/lag/stress gates left for next session):**
  - Save v7 (`shared/road-types.ts`, `shared/run.ts`, `shared/open-trip.ts`, `shared/test/save-v7.test.ts`) persisting `flares`, `lost`, `lamps`, `plough` with v6->v7 migration.
  - Stage 5 bot jobs: `LooseParts.assist()` (refit fallen part) and `Crew.tryNightFlare()` (throw flare at night when lamps out or mending under pressure).
  - Verified: `npm run typecheck` 0 errors, `npm run build` clean, `npm run size` **30.55 MiB of 30.6** (desert 5.09 MB, europe 5.11 MB), `node tools/test-module-loader.mjs` PASS, 55/55 Slice 17 & core shared tests PASS (`shared/test/slice17.test.ts` worst-case fight **13.33 KB/s**, 550 B max packet), `npm run test:server` **9/9 PASS**, 4/4 `playTrip` checks (`desert 9` & `europe 3` Open+Dead) WON.
  - **Remaining before opening PR on `slice-17`:** run `stage4-night-shots.mjs` (inspect night screenshots + High/Low FPS & draws), run two-window 100 ms / 5% loss correction test (`two-window-verify.mjs` through a fault/stall/bonnet/shock burst), run `npm run stress` (2 rooms), run full `shared/test/*.test.ts` one-by-one, update `SETUP.md` if needed, push `slice-17`, and open a ready PR into `main` (do NOT merge or deploy), then continue with Quality Pass 17 -> Slice 18 -> Quality Pass 18 -> Slice 19 -> Quality Pass 19.

### Slice 17 gates (27 Dec 2026)
The two old gate scripts passed without testing anything (one faked modules the garage had refused, the other never opened a second window). New ones live in `tools/gates/`: `two-windows.mjs`, `night.mjs`, and `inject.mjs`, which gives a **test** server a door for test controls that the real one does not have.

- **Night, High and Low, both tracks:** four flares, searchlight, shock cage, one lamp out. High 142 to 154 draws on average, 60 fps; Low 93 to 97, 60 fps. The worst single picture, everything lit at once on High, is 179.
- **Two windows at 100 ms and 5%, both tracks:** stall, gearbox jam, bonnet slam, shock cage, searchlight. No jump on the driver's screen, 0.24 to 0.56 m at worst on the rider's at 90 km/h, 0 console errors. Ramming 24 of the dead at once corrects the driver by up to 0.31 m, eased in: each body takes 1.5% off the speed and the window learns that a round trip later.
- **Stress:** one room p50 2.10, p99 5.25, worst 11.5 ms, 15.1 KB/s, 839 B; two rooms 1.96, 5.08, 15.3 ms, 15.6 KB/s, 876 B; no room broke. That is four times the figures in the entries above, and so is Slice 16 when measured on the same day (p99 4.3 to 4.7): the laptop was saving power. Run flat out (`server/test/stress/bench.ts`, new, not fooled by the clock): Slice 16 p50 0.39, p99 1.01; now 0.41, 1.06.
- **All 47 shared test files**, 9 server tests, typecheck, build, module loader: pass. First download 30.55 MiB of 30.6.
- Ten trips by bots alone (both modes and tracks, nine seeds): ten won.

**Faults found and fixed**
- A crew wedged for good between a pole and an empty raider car (Open europe seed 9): drivers now see empty cars, and those roll aside when leaned on.
- The truck leapt up to 2.9 m on a rider's screen whenever the driver's line was late: riders now see it carried on by its own speed. The server looks back at the same place (`shownAt`), or a passenger's shots would leave from up to 0.4 m away.
- Zombies past the end of the loaded road got an endless height, which broke the sound.
- The searchlight pointed by the compass instead of from the truck. The shock cage's arcs were white. The outside view's speed lay over its bars.
- The cab mirror drew everything a second time; robots behind the camera and unseen pedals were drawn too.

## Quality pass 17 progress (`quality-17`, cut from `slice-17`)
- **Riders at 150 ms and 3%:** the truck still leapt up to 1.49 m. Three causes: a window looked at most 9 ticks past its newest snapshot (now 16), the server carried the truck on for at most 12 ticks (now 24), and a driver who had long run a little behind and then caught up moved it ahead with nothing to hide it (the count may now go below zero). Now 0.27 m at worst at 150 ms and 0.20 m at 100 ms, in real windows. `shared/test/rider.test.ts` plays both lines.
- **A crew with an empty tank stood still for good** (Open europe seed 6, 11.93 km): the driver called it stuck after 1.5 s, gear changes and cranking included, and changed between first and reverse for ever. A dry engine needs longer than that to pull away. Two trips that ran out of time (desert 21, europe 2) now finish too. Twenty Open and Dead trips after the fix or untouched by it: all won.
- **By hand, with real keys, both tracks** (`tools/gates/hands.mjs`, new): a door falls off, is picked up, carried, bolted on; settings survive a reload. With the crew alive a machine fetches it before you can.
- **Looks:** an open wheel no longer has the prompt and the message showing through it.
- **Speed:** flat out p50 0.40, p99 1.07 to 1.16 ms (Slice 16: 0.39, 1.01). Two rooms: 15.2 KB/s, 837 B, none broke. Night fight 60 fps on High and Low, both tracks. First download 30.55 MiB of 30.6.
- **Tests:** all 47 shared files and 9 server tests pass. `trip` was changed: it wanted a box of spare parts fetched on each of its four roads and now wants it on two, because on Open europe 9 the riders mend the truck each time before the box is reached. The trips are all still won. `nav` misses its 420 ms limit now and then while the laptop saves power (430 to 437).
- **Not checked:** nobody has played it by hand; the Lighthouse box.

## A fuller road (`more-road`, cut from `quality-17`, 27 Dec 2026)
Josef asked for many more buildings, landscapes and things to meet. Three builders worked side by side; everything is on this branch.

- [x] **Buildings:** 16 new houses (8 a country), 8 props and 4 landmarks (crashed airship, dam, broken viaduct, radio dish). Every region has its own set and neighbours never share a kind. The streamed art was cut from 5.1 to about 4.6 MB a track, before packing, limit 6.
- [x] **Landscapes** (`shared/gen/environs.ts`): 17 kinds of stretch, 400 to 1200 m each, about 45% of a Short road, with their own ground, plants and air. Trees, rock and water are part of the ground, so they add no draws. One house in six or seven has a lit window.
- [x] **Things to meet** (`shared/happenings.ts`, `shared/gen/happening-plan.ts`): 15 kinds of place, 11 to 14 on a Short road, at least 750 m apart, never two of a kind within 6 km. Bots deal with all of them. Finished ones are saved.
- [x] **Bot crews that stood still for good.** About one Open Road trip in ten ended like that. Four causes: the fuel tanker's hose did not reach the far lane (and no place may hold a machine longer than 30 s now); reversing gave up while the gear was still going in, sooner still with a hurt engine; under fire a crew mended the radiator whole before touching a dead engine; and a truck wedged between wrecks or hung up on a stub had no way out. After 20 s inside a circle of 4 m the crew now shoves it, at walking pace, one way after another, longer each round and with a small lift from the second. What is solid stays solid. Players are not shoved: only a machine at the wheel does this.
- [x] **Half of all real rooms would have crashed at the first town.** The picker of town houses took the road's seed for a signed number, so from 2^31 on it found no house; rooms draw seeds up to 2^32 and every test used small ones. The two-window gate caught it. `shared/test/big-seeds.test.ts` now builds whole roads with huge seeds; 16 of 16 trips with such seeds were won.
- [x] **Checks:** 24 of 24 Open trips won (seeds 1 to 12, both tracks; 16 of 18 on Europe and 17 of 18 on Desert before the new road) and all Dead ones tried. All shared files, the timing ones alone, and 9 server tests pass. Draws on the road: High 116 and 133 with the mirror, Low 87 at most. First download 27.59 MiB of 30.6.
- [ ] Nobody has played it by hand. The road's sounds are the old ones used again and were not listened to.

## Slice 18 progress (`slice-18`, cut from `more-road`)
Three builders at once: the lead does the tow rope, one the harpoon with the rope solver and magnet looting (`slice-18-harpoon`), one the Thumper, arm socket, man-sling and save v8 (`slice-18-modules`).

- [x] **Items 2, 3, 5 to 9, the tow rope** (`shared/tow.ts`, `hitched`, `towed` and `letGo` in `shared/player.ts`, `Fleet.tow`, `board` and `sweep`): press `E` at the ring of a truck you are behind, within 25 m. The hook holds by itself; `E` again lets go. `A` and `D` swing out to 60 degrees, `W` reels in at 1.5 m/s, `S` lets out, `Space` hops. Up at the tailgate one climbs into the bed, or hangs on the tailgate (seats 14 and 15) until a place is free.
- [x] **Falls:** sand, mud and rubble shake the feet loose over a few seconds and the view shakes first; losing 7 m/s at once throws one down too. On the back the legs take the scraping. Up again near the tailgate, when the truck is slow, or with `Space` on firm ground.
- [x] **The dead:** at more than 7 m/s a towed robot knocks Runners aside and hurts them; a fused one throws it down.
- [x] **Checks:** `shared/test/tow.test.ts` (7 tests). 40 s in tow behind a driven truck at 100 ms and 5% loss: worst correction 0.03 m (limit 0.5). `tools/gates/two-windows.mjs --tow`: two real windows pass on desert at 100 ms/5% and Europe at 150 ms/3%, up to 98 km/h, no jumps of the picture.
- [ ] Item 10: whether it is fun at 40, 70 and 100 km/h has not been judged by a person.

## Slice 19 progress (`slice-19`, cut from `slice-18` while its builders were still at work)
- [x] **Stage 2, climbers on the front** (`BONNET_L`, `BONNET_R`, `ROOF_EDGE`, `CLIMBER`, `atScreen` in `shared/horde.ts`): Leapers in the way of a fast truck and Pickers over it land on the bonnet (two at most) or the edge of the roof (one); 11 places in all, 75 kg each. One on the bonnet cracks the windscreen every 2.2 s, and once it is out hurts whoever sits behind it and jerks the wheel.
- [x] **Answers:** brake at half a g or more for 8 ticks, swerve, the passenger's gun through the windscreen (which breaks), the roof seat's kick, the shock cage. A machine at the wheel brakes after a second; the crew shoots only once the glass is nearly out, so a person gets the first go.
- [x] **Fault found:** the shove from a seat (`V`) never worked, for people or machines: the key counted as already held by the time the dead were looked at. It is read with the other seat keys now and throws off the nearest one, once every 0.75 s.
- [x] Bodies shot off a truck fall to their own side with its speed. Before, they could lie down in mid-air in a pool of blood.
- [x] `shared/test/climbers.test.ts` (5 tests), pictures from the cab and outside.
