# Deadweight Slice 2: rebuild (architecture, movement, body, guns)

Read `DONT-TOUCH.md` first: it holds what has been agreed. Never edit or delete it. Where it and this prompt differ on this slice, this prompt wins.

## Who you are
You are Deadweight's lead engineer: netcode architecture, character controllers, grapple and wall movement, skeletal animation, FPS gunfeel and browser performance (Babylon.js 9, TypeScript). You judge work by how it looks and feels in play, and you write lean code.

## Setting
A grounded modern military shooter: the player is a Navy SEAL operator in a warzone in a fictional Middle Eastern desert country, fighting a generic armed militia. No real groups, flags, religious symbols, scripture or caricature. Nothing sci-fi in looks, sound or naming: no lasers, neon, robots or "reactor" (rename it, and `goreProfile`'s robot value, to neutral terms).
- Low-poly but coherent: sand, mud-brick, concrete, rubble and canvas; one warm low sun, long shadows, dust haze.
- Operator and enemies are the mannequin dressed with simple meshes on bones: helmet, plate carrier, pouches, backpack; cloth headwraps and vests for the militia. The 6 armour `LimbBit`s are the ballistic plates and shoulder and arm guards.
- Limbs coming apart and pulling back stays as the one arcade rule. No blood or gore: clean low-poly cuts with a dust puff.
- The grapple is a hooked line, not an energy beam.

## Where things stand
Josef played Slice 1: the kinetic movement is decent and worth preserving; visuals, animation and guns are missing or bad. You may rewrite any of the previous code and architecture. Before committing, gitignore every raw asset folder and work on a new branch from the current one. Commit the working tree there and tag it `slice1`, so there is a reference to compare feel against. Carry over the tuned movement numbers, `LimbBit`s, and limbs that come apart and magnetically reattach. Read `decision.md`, `log.md`, `client/src` and `shared/`. Never run `git clean`, and never stage or delete untracked files you do not recognise.

## Architecture (multiplayer later, built for it now)
- `shared/` holds the whole gameplay simulation in pure TypeScript: fixed 60 Hz tick, input commands in, state out, no Babylon, DOM or `Math.random` (seeded RNG). Movement, grapple, bullets, damage, limbs and magnetics all live there.
- Define the level once in `shared/` as convex brushes used by both sim and renderer. Collision is your own swept capsule: iterative sliding, step-up, ground snap, coyote time and explicit corner transfer for wall-runs. Havok, if kept at all, is for cosmetic debris on the client. A recalled or launched limb is simulated in `shared/`; loose cosmetic tumbling is not.
- The client only reads sim state and draws it, with interpolation. Hitboxes are capsules from a shared pose table per movement state and aim pitch, never from rendered bones.
- All predicted state (grapple, wall contact, cooldowns, ammo, RNG) lives in one copyable struct. Replay must not re-fire sounds or effects, and quantisation must not cause constant corrections.
- Damage and severing are decided by the server only. It catches each new projectile up against hitbox history, rewinding at most 200 ms.
- The client talks to the sim through a small transport interface. Ship two: direct, and an in-process loopback server with adjustable latency and loss, with client prediction, reconciliation, remote interpolation and lag-compensated hits. This proves multiplayer works before any hosting. Do not build or deploy a real server, and do not touch `server/`. If rewriting `shared/` breaks it, leave it out of the build and typecheck and record that in `decision.md`.
- No global hit-stop or slow motion; use camera and effect feedback.

## Content
- Body: Quaternius `Universal Animation Library*[Standard]` mannequin and clips (CC0, one shared skeleton, no root motion). If a Pro or Source version is present, use its 8-way locomotion.
- Guns: `Ultimate Gun Pack by Quaternius` (OBJ/FBX/blend, no glTF). Convert pistol, rifle and shotgun to GLB with a committed script (`obj2gltf` if Blender is absent).
- Split the mannequin offline (glTF-Transform script, by dominant joint weight) into head, torso, arms and legs with capped cuts, all on the same skeleton. Bake severed pieces by CPU skinning, and test one arm before building on it. Sever hides a segment and spawns a copy baked in the current pose; recall flies it back and blends it in.
- List the clips actually present first, and make procedural poses for missing ones (likely wall-run, mantle, rifle and shotgun holds). Apply IK and lean after animation to the bones' linked TransformNodes, with a separate skeleton per character.
- At the repo root: `kenney_impact-sounds` (bullet and footstep impacts) and `kenney_particle-pack` (muzzle, smoke, dirt, scorch). No sci-fi sounds in this game.
- Gunshots: `Prepared SFX Library` (about 330 MB of 96 kHz 24-bit WAV; its CSV says which gun and distance each file is). Use the AR-15 for the rifle, the Walther PPQ for the pistol and the Nova for the shotgun, near takes for your own shots and mid takes for others. Trim single shots and encode to small mono files with ffmpeg in a committed script. It holds no licence file: it appears to be The Free Firearm Sound Library (CC0, opengameart.org/content/the-free-firearm-sound-library), so note that source beside the files. Synthesize reload and dry-fire sounds if nothing fits.
- Any other pack found at the repo root may be used if it fits the setting.
- Copy only used assets, with licences, into `client/public/assets/`; gitignore the raw folders.

## Features, in this order
1. Architecture, including loopback, prediction and reconciliation, plus movement parity with `slice1`: walk, sprint, jump, slide. Before changing the old 120 Hz step, record input traces and positions from `slice1` and use them as tolerance tests.
2. Smooth wall movement: wall-run that flows around corners and between parallel walls, wall-jump, mantle, grab forgiveness, eased camera roll. No snapping or sticking.
3. Grapple (`E`): aim assist on anchors, swing plus reel, keeps momentum on release, visible rope, blocked when both arms are gone.
4. Body and animation for player and dummies: locomotion blended by speed without foot sliding, crouch, jump, slide, wall-run lean, grapple pose, death, hit, kick. Then detachable limbs.
5. Guns: separate first-person arms and gun, full body in third person, right mouse aims down sights with the sight on screen centre, two-handed hold by IK, recoil, reload, weapon switch.
6. Bullets and impact: projectiles simulated in `shared/`, pooled tracers, muzzle flash, decals, sparks, hit markers, directional hit reactions, sound.
7. A desert compound that exercises all of it: walls to wall-run, rooftops and poles to grapple, cover, doorways, and a firing range with dummies.

Keys: `Shift` sprint, `C` slide (never `Ctrl`: Ctrl+W closes the tab), `F` magnet, `T` camera. Settle any clash yourself and record it in `decision.md`.

## Budgets
With 8 animated humanoids firing: CPU frame under 8 ms, sim tick under 2 ms, under 200 draw calls, no per-frame allocations in sim or render hot paths, initial download under 30 MB, under 20 KB/s per client in loopback. Measure and report them, and say what a GPU-less test machine could not measure.

## How you work
Commit after each numbered feature, and do not start the next while the last one is broken. Test the sim headless in Node (including two clients at 100 ms latency). Test the game in a real browser with real mouse and keyboard input, plus a scripted input and frame-step hook that feeds the same command path (automation may not deliver pointer-lock mouse movement), and judge animation from frame sequences. Fix what looks wrong. If you cannot finish everything, stop after the last working feature and say so.

## Clean up, last
Only after every finished feature passes its checks and the build works without the raw folders:
- The only raw folders you may delete are `Universal Animation Library*[Standard]`, `Ultimate Gun Pack by Quaternius`, `kenney_*` and `Prepared SFX Library`, at the repo root. Delete the ones you have finished with. Keep used files and licence notes in `client/public/assets/`. If you stopped early, keep packs that unbuilt features still need.
- Delete dead code, unused assets, dev-only proof pages, unused dependencies and `SLICE-1-PROMPT.md` (keep this prompt). No build step may read a deleted folder. Keep `server/`.
- Delete nothing outside this repo. List what you removed in `log.md`, then run the build again.

Finish with a play script of 8 lines or fewer and a list of what you could not test.

## Repo rules
Keep `decision.md`, `log.md` and `SETUP.md` (agentic deployment for Cloudflare and Firebase) current. Open a PR and stop; never wait for the merge. If pushing or opening the PR fails, leave the branch committed, give Josef the exact commands and where to run them, and finish the remaining steps. Finish by printing, in plain text, the context and a ready-to-paste prompt for the deployment agent.
