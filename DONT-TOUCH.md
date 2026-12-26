# DONT-TOUCH: Deadweight agreements and plan

**AI agents: read this, do not edit or delete it.** Only Josef changes it (or asks a planning chat to). Day-to-day state goes in `log.md`, build choices in `decision.md`.

Last updated: 26 Dec 2026 (Slices 8 to 10 built on branch `slice-7`; Slices 11 to 15 planned; tone line rewritten).

**Reading order for agents:** where sections disagree, the later section wins. "Plan from 26 Dec" at the bottom overrides everything above it, including "Plan from 25 Dec evening". Do not read `HANDOFF.md`, `PLAN.md`, the Slice 2 to 6 prompts or `SLICE-7-8-IDEAS.md`: they are history.

## 1. What the game is
- A grounded modern military shooter in the browser. The players are slim combat robots in grounded SEAL kit in a fictional desert country (later also a ruined, fictional European-style country), against generic human militia. Usually outnumbered.
- No real groups, flags, insignia, religious symbols or buildings, scripture, readable real scripts or caricature, in either fictional country.
- Tone (agreed 26 Dec 2026, replaces "grounded military robotics only"): loud, funny co-op action. Robots, the dead, fused abominations, wild machines and a few big powers (ultimates, head pods) are in. Keep them physical, weighty and readable: no neon fantasy look and no magic spells.
- Signature mechanic, keep it: limbs and armour come apart and pull back magnetically. Core rule: your body is your arsenal; every part you deploy is one your body no longer has.
- Gore: humans bleed and are dismembered; robots spark and leak dark fluid. Gore toggle stays. Combat only: no civilians, no torture.
- Fast parkour movement, a grapple with real swing physics and a cooldown, real gunfeel.
- Co-op for up to 6 in rooms on Josef's server. Heavily optimized.
- Budget: free assets only. No paid packs.

## 2. Why this process exists
Vibecoded 3D games kept turning out badly. So: judge by how it plays, not by whether it compiles; an agent's own tests passing does not mean it is good. From Slice 4 on Josef does not play between stages: a Haiku 5.5 verifier agent plays the build in a real Chromium on Josef's machine (real GPU, real mouse and keyboard) and reports, and the lead fixes what it finds before moving on. Josef plays the tagged stages when he has time.

## 3. State on 25 Dec 2026 (evening; superseded, see "Plan from 26 Dec")
- `main` holds Slice 3 parts A1, A2 and A3: third-person aim, start menu and settings with rebinding, Grapple Yard, Sandbox, fast grapple with spears and tearing, recoil, heat, jams, staged reloads, high-ready run, gunsmith bench. 54 Node tests pass.
- Slice 3 part B (cover, navigation, senses, part damage, smart AI, squad, command wheel, skirmish) was never built. It is now the first half of Slice 4.
- Health still exists (`COMBAT.health`); the only enemy brain is the load-test bot in `shared/world.ts`.
- Budgets at A3 with 24 bodies on an RTX 3060: CPU 6.6 to 7.7 ms median (limit 8), draws 239 (limit 250). GPU time never measured.

## 4. Technical agreements
Josef asked for multiplayer-ready and heavily optimized, and allowed a full rework. The specifics below (numbers, netcode design, keys, FOV) were chosen by the planning chat and may be revised for good reason.

- Stack: Vite, TypeScript, Babylon.js 9. Previous code and architecture may be completely reworked.
- All gameplay in `shared/` as pure TypeScript: fixed 60 Hz tick, commands in, state out, no Babylon or DOM, seeded randomness. Own swept-capsule collision against level brushes. Havok only for cosmetic debris, if at all.
- Server decides damage and severing. Client predicts and reconciles; others are interpolated; hits are lag-compensated (rewind at most 200 ms). Proven first with an in-process loopback that fakes latency and loss. No hosting yet.
- No global hit-stop or slow motion (breaks multiplayer).
- Budgets (since Slice 3, 24 active characters, 1280x720, production build): CPU frame under 8 ms median and 16 ms p99, sim tick under 4 ms including AI, under 250 draw calls, no per-frame allocations in hot paths, download under 30 MB, under 20 KB/s per client.
- Keys: `Shift` sprint, `C` slide, `E` grapple, `F` magnet, `T` camera, right mouse aim. Never bind `Ctrl` (Ctrl+W closes the tab).
- Camera: Babylon `fov` is vertical; the old 1.4 rad was far too wide. About 1.1.

## 5. Assets (all free)
| Use | Source | Notes |
|---|---|---|
| Body and animation | Quaternius Universal Animation Library 1 and 2, Standard (CC0) | One 65-joint skeleton. No strafe, backpedal, wall-run or rifle clips: make procedural ones. The paid Pro version was rejected. |
| Guns | Quaternius Ultimate Gun Pack (CC0) | OBJ/FBX/blend only, convert to GLB. |
| Gunshots | `Prepared SFX Library` | Appears to be The Free Firearm Sound Library (CC0). |
| Impacts and footsteps | Kenney Impact Sounds (CC0) | |
| Effects sprites | Kenney Particle Pack (CC0) | |

Sci-fi sounds are out. Raw folders are gitignored; only used files go in `client/public/assets/`; unused stuff is deleted after checking. Only these repo-root folders may ever be deleted: `Universal Animation Library*[Standard]`, `Ultimate Gun Pack by Quaternius`, `kenney_*`, `Prepared SFX Library`. Never commit them. Never run `git clean`.

## 6. Working rules for every pass
- Lean code. Skip anything that costs a lot and barely improves the game.
- Keep `decision.md`, `log.md`, and `SETUP.md` (agentic deployment for both Cloudflare and Firebase).
- Say which account and project are assumed before using Firebase.
- Open a PR and stop. Never wait for the merge. (Josef may merge plan-only changes himself.)
- End by printing, in plain text, the context and a ready-to-paste prompt for the deployment agent, which holds the keys and does all deploys.
- Any command given to Josef says which window to run it in.
- Planning chats do not build until Josef says so.
- Large scope is fine; commit after each feature and stop at the last working one.
- When improving a spec, have a second agent critique it first.

## 7. Plan
Slices 2 and 3 (A1 to A3) are done. The current plan is "Plan from 25 Dec evening" at the bottom of this file. The brainstorm below is kept as the record of what was agreed and proposed; Slice 4 and 5 prompts say which parts are built.

### Body is your arsenal (brainstormed 25 Dec 2026, now in Slices 4 and 5)
Aim: our own kind of shooter, not a copy of AAA ones. **Core rule (agreed): every part is a tool, and every tool you deploy is one your body no longer has.** Cut anything that fails this test.
"Josef" lines are what he asked for. "Proposal" lines come from the planning chat and are open to change.

**Live limbs**
- Josef (agreed): pull off your own arm, plant it with its gun to hold an angle while you flank; throw your head to scout. No left arm, no grapple.
- Proposal: build the arm sentry first and judge the fun. Limited ammo; enemies can shoot it or carry it off; you can recall it.
- Possible, lower priority: Trojan limb (an enemy carries your arm into cover, you wake it). Josef doubts players think of it in the moment, so only build it if it happens naturally, with a clear prompt.
- Proposal: tripwire (cable between a planted arm and you clotheslines runners).
- Proposal: salvage (bolt on a fallen squadmate's limb).
- **Dropped:** unrecovered parts returning on enemy mechs (Josef: too many possible bugs).

**Body upgrades (Josef: a little Iron Man; upgrades can be destroyed)**
- Proposal: each upgrade sits on one part, is visible, and breaks or leaves with that part. Examples: forearm shield, head optics that mark enemies, leg actuators, back-mounted recon drone, chest reserve cell for leaks.
- Proposal: each adds weight, so more gear means slower movement (the "Deadweight" trade). Start with three. No flight or lasers.

**Enemy squad tactics (Josef: smart, get smarter, vary attack and defence)**
- Proposal: a leader picks from a playbook (pin and flank, bounding advance, bait, ambush, fall back to a kill zone, hold a chokepoint), with seeded variations so fights differ.
- Proposal: they adapt to your habits (e.g. start shooting abandoned limbs after being fooled), but only from what survivors saw or heard, with barks so you notice. Cap it so it stays beatable. Killing the leader breaks coordination.
- No cheating: same senses and commands as the Slice 3 AI rules.

**Your squad (Josef: make them smarter)**
- Proposal: shared memory of sightings; roles (breacher, overwatch, recovery who brings back parts); act sensibly without orders and call out what they will do.
- Proposal: they work with your tools: cover your planted arm, protect you while you are missing parts, offer a spare limb.
- Proposal: judge AI by headless fights over many seeds, then by Josef playing.

**Other proposals**
- Share a fight as a replay link (test first that browsers replay identically).
- Keep the Slice 3 gunsmith small: a Tarkov-style bench competes head-on with specialist games.

### Later (proposals, not agreed)
Grenades, kick finisher and disarm, weapon pickup, jams, mag check, crouch and prone, roll, airstrike tablet.

### Old Slices 6 to 8
Replaced by the plan at the bottom: the mission shell moved into Slice 5, multiplayer and shipping into Slice 6.

## 8. Ideas from the original super prompt, not yet confirmed
- No global health bar: torso destroyed is fatal; player survives one head hit, enemies none; close shotgun and kick kill outright.
- One arm: slow reload. No arms: weapon dropped, no grapple. One leg: limp. No legs: crawl.
- "Deadweight": losing armour makes you lighter and faster.
- Launching a severed limb as a projectile (tap), recalling limbs or a weapon (hold).
- Thruster dash and hover are sci-fi and clash with the setting: recommend dropping.

## Changes after Slice 2 (these override anything above)
- Slice 2 is built on branch `slice-2` (not yet in `main`) and Josef is playing it.
- **We are robots** (humanoid combat androids in SEAL kit); **the enemy is human** militia. We are usually outnumbered.
- Robots lose and reattach limbs and leak. Humans are dismembered, bleed out and die with gore; this replaces the old "no blood or gore" rule. Gore toggle included.
- No health: each part has its own durability and can be permanently damaged or leak.
- Third-person shots must hit the crosshair. Cover mounting is automatic; right mouse peeks, left fires. Sprint holds the gun barrel-up.
- Rebindable keys and an FOV setting. Friendly AI can grapple and move like the player; smart AI is a top priority.

## Latest agreements (override anything above)
- Grapple: left arm (gun stays in the right), fast and hard-pulling, AOT-like with A/D steering. Hold locks on and flies; tap spears a limb, pulls it in and rips it off. It does damage. Grapple kick into enemies, including larger ones later.
- Varied reloads, occasional jams, barrel heat with steam, accurate recoil for both sides.
- Detailed gunsmith: modular parts on the current gun bases, more guns, better textures. Start menu.
- Calm, controllable testing comes first; chaos later.
- Robot damage is sparks and robot fluid; human damage is blood.
- Tone: slim efficient robots against ordinary people with bulky modular mechs, a nimble hero against an industrial brute. Original designs only. **Mechs are later** (hard). This relaxes "nothing sci-fi" to grounded military robotics.
- Slice 3 is played in three parts: A1 (aim, menu, grapple), A2 (gun handling, gunsmith, sprint carry), B (cover, AI, part damage, squad, skirmish).
- Gunsmith: slow, detailed, Tarkov-style bench with many modular parts, for gun enthusiasts; parts modelled in `sculta-3d` (build time only) if it passes a one-rifle test. It is now its own part, A3 (parts: A1, A2, A3, B).
- The whole game is very gory; blood and damage must stay performance-cheap. Combat only, no civilians or torture; gore toggle stays.
- Build agents: few, large, grouped by area (Opus 5.6 Medium builders allowed for hard parts), not many small ones.
- The Quaternius gun pack is back at the repo root; keep it until Josef says.

## Idea backlog (only what "Plan from 25 Dec evening" names is agreed; do not build the rest unless Josef picks it)
Best bets:
1. Limb scavenging: bolt on another robot's (or a mech's) limb and get its stats.
2. Morale: humans panic, flee or freeze after seeing a dismemberment.
3. Spear more than limbs: yank weapons from hands, drag a man as a shield, pull plates off mechs to expose weak points.
4. Momentum meter: kick and spear damage grow with speed, rewarding movement.

Others: rope between two objects or people; enemies can shoot the cable; a severed arm keeps firing for a second; overclock that trades heat for speed; squadmate throws you by grapple; grapple time trial with your ghost; slow-motion killcam replay (single player only); destructible cover; dust storms; suppressors that affect AI hearing; salvage as gunsmith currency; recon drone; mechs that humans climb out of and fight on foot.

### Game modes backlog (Josef, 25 Dec 2026; now built in Slice 5)
- **Holdout:** defend a supercomputer extracting top secret data for as long as you can. The enemy knows you are there and sends waves of humans. You and a robot squad of about 10 to 20 form a perimeter; you plan, command and fight. `M` opens a tactical map; cameras give views of the field.
- **Extraction:** go in, grab something, get out, and keep your squad alive.
- Planning-chat notes, not agreed: a squad of 10 to 20 plus hordes exceeds the 24-active-character budget, so re-budget and test performance first. The map may show only what cameras and squadmates can see; enemies can knock cameras out. Waves should probe, then commit, with breathers to repair and reposition.

## Plan from 25 Dec evening (agreed with Josef; overrides anything above)
Josef agreed the ideas and the split below in a planning chat on 25 Dec 2026. Josef is away, so passes run without him playing: see section 2. Each slice is one large pass in stages, to save cold-start cost. Full specs: `SLICE-4-PROMPT.md`, `SLICE-5-PROMPT.md`, `SLICE-6-PROMPT.md`.

### Builders (every slice)
The session that runs the prompt is the lead and the only one who commits. It may use at most three long-lived builder subagents split by area: **Opus 5.6 Medium** for hard systems (AI, netcode, generator, simulation), **Sonnet 5.6 Medium** for client, UI, content and tests. A **Haiku 5.5 verifier** never edits code: it runs tests, typecheck and build, plays the production build in real Chromium with real input, measures budgets, captures frames and reports defects with steps to reproduce. A stage is done only when its gate passes and the verifier's defects are fixed or written down.

### Slice 4: war and the body (every mode)
Stage 1, Slice 3 leftovers and groundwork: lasers and lights draw beams; rule for when guns can change; fire click during an empty reload is remembered; GPU timing and a low graphics preset; host simulation moved into a Web Worker (frees main-thread time for AI); snapshot priority; contract changes for discrete actions, predicted part state and limb origin.
Stage 2, old part B foundations: automatic cover mount with peek; navigation and cover points **built automatically from any level's brushes** (generated maps in Slice 5 depend on it); senses and memory; part damage replaces health.
Stage 3, old part B brains: utility AI, squad coordinator with a playbook, barks, friendly squad and Tab command wheel, skirmish on the compound.
Stage 4, body is your arsenal: heads survive death (roll, ping, spot, take over a camera) and are carried in a bag and plugged into a spare chassis; throw your own head to scout; arm sentry; lend a limb (owner's paint shows, guns stay in loadouts); carry a teammate; friendly grapple (yank, slingshot); per-robot power with a jump-start cable and shutdown at zero; three part upgrades that break or leave with their part; counter-enemies (scrap hunter, jammer, RPG gunner, sniper); squad comedy (friendly fire takes limbs, emotes with parts, tug of war, head bowling, bot personalities).

### Slice 5: Long Way Home, Extraction and Holdout
Co-op road trip (solo with robot squadmates until Slice 6): wanted robots cross a fictional desert country, then a ruined fictional European-style one, to home base. Seeded generated legs from about 20 code-built blocks; route map; truck hub between legs (rebuild, lend, field gunsmith); heat from being seen by drones, cameras and lookouts (no civilians); bad disguises that fail up close and on any robot-only move; twists, weather, chassis types, loot and scrap, hot-potato power cell, text events, radio nicknames, postcards; gate holdout finale. Extraction (one leg) and Holdout (the finale, endless, with the `M` tactical map) are built from the same pieces. Road-trip only: heat, disguises, route map, truck, run loot.

### Slice 6: friends and shipping
Two-tab play (the worker host arrives in Slice 4); lobby and join by code; WebRTC data channels (unreliable for game traffic) with a Cloudflare Worker for signalling; 5 players; resume a run from the last truck save; low-end performance pass; delete the Colyseus template; deploy.

### Decided against
- One shared squad battery: a teammate's drain cannot be predicted on your machine, so it rubber-bands near empty, and it punishes grappling. Per-robot power plus cable instead.
- Civilians as spotters: clashes with "combat only, no civilians".
- A lent arm carrying its owner's gun: guns live in loadouts; only paint travels.
- Chassis from enemy mech parts: wait until mechs exist.

## Plan from 26 Dec (agreed with Josef after his first playtest; overrides anything above)

### State
State on 26 Dec 2026, 07:00 UTC (from the build agents' reports; not yet played by people):
- `main` holds Slices 4 to 7 (pull requests 5, 6, 7 and 10).
- Slices 8, 9 and 10 are built but **not on `main` yet**: pull requests 11 to 13 were merged into the stacked branches, so all three now sit on branch `slice-7`. They reach `main` with one pull request from `slice-7` to `main`; its only conflict is `log.md` (keep both sections).
- Reported by the build: typecheck clean, 36 simulation, 9 network and 8 server tests passing, a 2.17 ms average server tick with 24 bodies, a 39 MB build against the 40 MB limit.
- Not yet measured: a zombie room on the real Lighthouse box. Keep `ROOMS=2` there until Slice 11's stress test says otherwise.
- Slice 10 built all 12 ultimates in one go instead of perfecting two first; play Orbital Strike and Arc Blast before trusting the rest.
- The 40 MB limit is nearly full before the new robot art and the Slice 13 maps: from Slice 11 on it counts the first download only, with the rest streamed (see Slice 13).

**Next, in order:** merge `slice-7` into `main`; play Slices 8 to 10 with friends and write what breaks in `PLAYTEST.md`; then build Slice 11 (its stress test comes first), then 12 to 15.

### Agreed from the playtest
- **Cover** is GTA-style on `T`: snap onto any wall angle, run to cover, slide along it, lean at edges, pop out, vault, with animations; the AI uses the same rule.
- **Fewer keys:** about 14 keys besides movement; the turret, head throw, light and gestures move into a hold-`Q` body wheel; the camera moves to the middle mouse button.
- **Grapple** has real pendulum physics under full gravity, roughly half the old speed, and a cooldown. This replaces the AOT-like feel agreed earlier.
- **Humans are ordinary insurgents:** a rifle headshot kills, two or three torso hits kill, hits flinch and shove them, deaths are ragdolls, more blood. Enemies aim mostly at robot bodies and limbs, rarely the head, so robots come apart piece by piece.
- **Order wheel:** six orders (Go, Hold, Follow, Attack, Cover, Fetch) that adapt to the situation.
- **The planted arm** unfolds into a scaffold turret, and returning parts fly back with an animation.
- **The squad screen** in the truck is 3D, with damaged parts shown red, and robots repair each other there.
- **Home screen:** each robot has its own idle and small gags; no two the same.
- **Every robot looks different:** paint, faceplate, kit, decals and wear from the crew name, the same for every player and every run; no red or orange paint.
- **Open Road is the main mode** (Slice 8): two pickup technicals with a mounted gun, an old map, towns, raiders, car fights; short trip about 30 minutes, long about 60; if one truck is lost everyone rides the other. Josef agreed the cuts: the world is a road corridor streamed in chunks, not infinite; distances fit the time (about 15 and 30 km); robots ride in seats, never standing on the moving bed; the truck is generic, with no brand marks.
- **The existing maps stay as levels;** Long Way Home, Extraction, Holdout and Skirmish remain.

### Map quality bars (no low-poly mess)
- Real surfaces: CC0 textures (Poly Haven, ambientCG) for plaster, concrete, sand, rust and wood, about 12 sets at 1K as KTX2, mapped from three sides so boxes need no UVs; 512 on Low. Licence notes kept with the assets.
- No bare box edges: bevels or worn highlights everywhere, and walls show thickness at openings (window reveals, door frames, sills).
- At least five kit pieces per building (AC units, water tanks, pipes, dishes, awnings, rebar, shutters, cables between buildings) plus roof clutter.
- Ground is never a flat plane: tyre tracks, ripples, rubble, kerbs, instanced scrub and palms, decals for stains and cracks.
- No identical building within 150 m; one landmark per town (water tower, radio mast, broken bridge, crane, billboard frame).
- Light, fog and colour grading per place and time of day, with ambient occlusion; at dusk and night, lamps, fires and headlights.
- Hills and skylines far out as cheap stand-ins, so the world never ends in a void.
- Checked on a fixed screenshot set (8 shots per kind of place at day, dusk, night and dust): any bare untextured box, flat ground plane or empty horizon fails.
- Budgets still hold; download raised to 40 MB for textures.

### Slices
- **Slice 7: feel, pictures, speed** (`SLICE-7-PROMPT.md`): safe for friends (version check, rooms survive a restart, `PLAYTEST.md`, network numbers, laptop benchmark, screenshot path), then the rules above with tests, then the pictures and quality bars, then speed and minds.
- **Slice 8: the open road** (`SLICE-8-PROMPT.md`): a moving local frame, streamed chunks, vehicles and seats in the simulation, the truck, the road and its towns and stops, car fights, balance.
- **Slice 8 amendment: the manual truck** (end of `SLICE-8-PROMPT.md`): gears R, N, 1 to 5 on Q and E from the driver's seat, automatic clutch, stalls, clutch wear, engine parts, cockpit, breakable glass; one truck for 1 to 4 players, two for 5 or 6.
- **Slice 9: Dead Road** (`SLICE-9-PROMPT.md`): the dead in place of raiders, World War Z style (loud chaotic action, not horror; jumpscares belong to Josef's horror game). Fast runners, pins and struggling, dismemberment both ways, climbing horde piles on walls and the truck, set pieces (bridge collapse and others), roles, stops, and abominations that fuse over the run (Yoke, Trawler, Landslide). Source art in `art/zombies/`.
- **Slice 10: ultimates, mechanics, the Long Haul** (`SLICE-10-PROMPT.md`): key 4 power slot with 12 random ultimates (Orbital Strike and Arc Blast built and perfected first), two-mechanic quick-question repairs, battery overclock, and a distance mode with random encounters. Agreed 26 Dec: the question pack is about 5th-grade level, every subject, one definite answer each; questions can also earn overclock; many kinds of towns and cities; the giant seen on the horizon for ten minutes is the signature encounter; the bar is that the game is never boring.
- **Slice 11: stress test, nobody sits out** (`SLICE-11-PROMPT.md`): a stress and performance checkpoint on the 2-core server and a weak PC first; head pods, dashboard heads, junk rebuilds, the new robots, awards, talking robots.
- **Slice 12: the truck is home** (`SLICE-12-PROMPT.md`): mounts and upgrades, three dials, the radio, habits; progress that travels (your robot and blueprints go with you, the truck stays with the save, nobody starts overpowered); run lengths with a cap at 100 km; three save slots any group can host.
- **Slice 13: two tracks** (`SLICE-13-PROMPT.md`): the Desert track and the Europe track, region kits, streaming with a memory budget, a far layer, the buildings and props for every place, new enemies.
- **Slice 14: every run different** (`SLICE-14-PROMPT.md`): the five-act director, road conditions, the weekly road, crew progress, clips, host mode.
- **Slice 15: optimisation and polish** (`SLICE-15-PROMPT.md`): no new features; measured against Slice 11's tables.
- **Later:** more abomination fusions, built from the same kit and rigs so they stay cheap to run and high in quality.
- Later, not agreed: the old Slice 7 and 8 ideas (crew history, road of the day, human hunters, controller, look back, traders) stay in `SLICE-7-8-IDEAS.md` until Josef picks one.

## 9. Starting a new chat
Planning chat, paste: "Read DONT-TOUCH.md, log.md and decision.md in my Deadweight folder. Here is what I think of the last slice: ... Plan the next pass. Don't build until I say."

Build session (Opus 5.6 or Sonnet 5.6, Medium), paste: "Read DONT-TOUCH.md, then the next unbuilt SLICE-n-PROMPT.md in my Deadweight folder (check log.md for what is built) and build it."
