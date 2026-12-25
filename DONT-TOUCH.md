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

### Slice 3: enemies that fight back
Militia AI inside the shared sim: sight and hearing with a reaction delay, use of cover, repositioning, a muzzle glint before firing, visible tracers slow enough to dodge by moving. Damage direction feedback, death, respawn waves.
Done when: a fight against four is tense, readable and winnable.

### Slice 4: combat depth
Frag grenade, kick finisher and disarm, weapon drop and pickup, jams, mag check instead of an ammo counter, crouch and prone, sideways roll, cover mounting.
Done when: each one changes how a fight is played; cut any that does not.

### Slice 5: squad
SEAL teammates on the same AI, a hold-`Tab` command wheel (breach, hold, cover me, focus fire), an airstrike tablet with limited uses.
Done when: orders are obeyed visibly and teammates do not get in the way.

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

## 9. Starting a new chat
Paste: "Read DONT-TOUCH.md, log.md and decision.md in my Deadweight folder. I played the last slice and here is what I think: ... Plan the next pass. Don't build until I say."
