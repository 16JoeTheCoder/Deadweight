# DONT-TOUCH: Deadweight agreements and plan

**AI agents: read this, do not edit or delete it.** Only Josef changes it (or asks a planning chat to). Day-to-day state goes in `log.md`, build choices in `decision.md`.

Last updated: 25 Dec 2026.

## 1. What the game is
- A grounded modern military shooter in the browser. The player is a Navy SEAL operator in a warzone in a fictional Middle Eastern desert country, against a generic armed militia.
- No real groups, flags, religious symbols, scripture or caricature. No sci-fi looks, sounds or naming. (The first version used robots; that is dropped.)
- Signature mechanic, keep it: limbs and armour come apart and pull back magnetically. It is the one arcade rule. No blood or gore.
- Fast parkour movement, grapple, real gunfeel.
- Multiplayer in the future. Heavily optimized.
- Budget: free assets only. No paid packs.

## 2. Why this process exists
Vibecoded 3D games kept turning out badly. So: judge by how it plays, not by whether it compiles; Josef plays each slice before the next; an agent's own tests passing does not mean it is good.

## 3. State on 25 Dec 2026
- `main` holds Milestone 1 (Babylon.js 9 + Havok sandbox).
- Slice 1 (movement feel) is built but **uncommitted** in the working tree: walk, sprint, jump, slide, wall-run, wall-jump, dev slider panel. **Do not reset, checkout, stash or clean until it is committed and tagged `slice1`.**
- Josef's verdict on Slice 1: kinetic movement is decent; visuals are bad; no animation, gun handling, aim-down-sights or projectiles. Slide exists but has no animation.
- Slice 2 has not been run. Its full prompt is `SLICE-2-PROMPT.md`.
- A planning chat read the code but did not play or run the game.

## 4. Technical agreements
Josef asked for multiplayer-ready and heavily optimized, and allowed a full rework. The specifics below (numbers, netcode design, keys, FOV) were chosen by the planning chat and may be revised for good reason.

- Stack: Vite, TypeScript, Babylon.js 9. Previous code and architecture may be completely reworked.
- All gameplay in `shared/` as pure TypeScript: fixed 60 Hz tick, commands in, state out, no Babylon or DOM, seeded randomness. Own swept-capsule collision against level brushes. Havok only for cosmetic debris, if at all.
- Server decides damage and severing. Client predicts and reconciles; others are interpolated; hits are lag-compensated (rewind at most 200 ms). Proven first with an in-process loopback that fakes latency and loss. No hosting yet.
- No global hit-stop or slow motion (breaks multiplayer).
- Budgets with 8 animated characters firing: CPU frame under 8 ms, sim tick under 2 ms, under 200 draw calls, no per-frame allocations in hot paths, download under 30 MB, under 20 KB/s per client. The 8 is a planning assumption.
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
- Open a PR and stop. Never wait for the merge.
- End by printing, in plain text, the context and a ready-to-paste prompt for the deployment agent, which holds the keys and does all deploys.
- Any command given to Josef says which window to run it in.
- Planning chats do not build until Josef says so.
- Large scope is fine; commit after each feature and stop at the last working one.
- When improving a spec, have a second agent critique it first.

## 7. Plan
Slice 2's features are agreed; details such as the test compound layout are the planning chat's choice. Slices 3 to 8 are a **proposal** by the planning chat: confirm or change each before writing its prompt. A slice starts only after Josef has played the previous one and is happy.

### Slice 2: rebuild (next; full detail in `SLICE-2-PROMPT.md`)
In order: shared-sim architecture with movement parity; smooth wall movement; grapple; animated soldier body with detachable limbs; guns (aim down sights, recoil, reload, switch); projectiles and impacts; desert test compound.
Done when: it moves at least as well as Slice 1, limbs sever and return cleanly, and shooting feels good in Josef's hands.

### Slice 3 (next; full detail in `SLICE-3-PROMPT.md`)
Third-person aim fix, rebinds and FOV, grapple test yard, high-ready sprint, automatic cover mount with peek, part damage instead of health, navigation and smart AI, squad and Tab command wheel, skirmish. It absorbs the old slices 4 and 5 in part.
Done when: a fight while outnumbered is tense, readable and winnable, and orders are obeyed.

### Slice 4: your body is your arsenal (brainstormed 25 Dec 2026)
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

### Slice 6: a real mission and game shell
One mission with objectives on a compound about 90 m across (two-storey breach house with balcony, courtyard with parallel walls, warehouse alley with catwalk and ramp). Menu, pause, settings, minimal HUD with a body silhouette.
Done when: a stranger can start, understand and finish it without help.

### Slice 7: multiplayer for friends
A real server running the same shared sim, co-op for 2 to 4, join by code. Choose hosting then (`server/` is Colyseus and needs an always-on Node server; Cloudflare Durable Objects is the alternative). Aim for free or very cheap.
Done when: two machines on real networks play a mission without rubber-banding.

### Slice 8: polish and ship
Art and lighting pass, audio mix, performance on a weak laptop, loading size, deploy.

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

## Idea backlog (brainstormed, NOT agreed; do not build unless Josef picks one)
Best bets:
1. Limb scavenging: bolt on another robot's (or a mech's) limb and get its stats.
2. Morale: humans panic, flee or freeze after seeing a dismemberment.
3. Spear more than limbs: yank weapons from hands, drag a man as a shield, pull plates off mechs to expose weak points.
4. Momentum meter: kick and spear damage grow with speed, rewarding movement.

Others: rope between two objects or people; enemies can shoot the cable; a severed arm keeps firing for a second; overclock that trades heat for speed; squadmate throws you by grapple; grapple time trial with your ghost; slow-motion killcam replay (single player only); destructible cover; dust storms; suppressors that affect AI hearing; salvage as gunsmith currency; recon drone; mechs that humans climb out of and fight on foot.

### Game modes backlog (Josef, 25 Dec 2026; later, not for Slice 4)
- **Holdout:** defend a supercomputer extracting top secret data for as long as you can. The enemy knows you are there and sends waves of humans. You and a robot squad of about 10 to 20 form a perimeter; you plan, command and fight. `M` opens a tactical map; cameras give views of the field.
- **Extraction:** go in, grab something, get out, and keep your squad alive.
- Planning-chat notes, not agreed: a squad of 10 to 20 plus hordes exceeds the 24-active-character budget, so re-budget and test performance first. The map may show only what cameras and squadmates can see; enemies can knock cameras out. Waves should probe, then commit, with breathers to repair and reposition.

## 9. Starting a new chat
Paste: "Read DONT-TOUCH.md, log.md and decision.md in my Deadweight folder. I played the last slice and here is what I think: ... Plan the next pass. Don't build until I say."
