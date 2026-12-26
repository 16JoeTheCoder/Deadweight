# Deadweight: the dead (models and design notes, 26 Dec 2026)

Feeds the Slice 9 plan. Numbers for timing and damage are proposals, not agreed.

## Stages
| Stage | Bodies | Size | Appears (30 / 60 min run) | Weak point | Behaviour |
|---|---|---|---|---|---|
| Runner | 1 | 1.8 m | from the start | head | lope 6.5 m/s, leap, pin and bite, crawls without legs, bites without arms |
| Yoke | 2 | 2.0 m | ~10 / 18 min | fusion knot on the back: burst to split into two hurt runners | rider slams with both arms |
| Trawler | 6 | 2.4 m tall, 2.6 m wide | ~19 / 36 min | throat while the mouth is open; four leg shoulders cripple | lunges, front legs raised, mouth first |
| Landslide | 8 | 3.4 m | finale | either knee knot drops it, then the heart behind the ribs | stomping walk, overhead arm slam |

Combining (proposal): runners left alive together near a kill for ~8 s start to knit, with a sound and a visible thrash; shooting them during it stops it. So the longer a fight drags, the worse it gets, and players can prevent it.

## Files
- Viewer: not committed (14 MB). `node src/build-viewer.mjs` rebuilds it into `viewer/`, or ask Josef for the copy in the project folder.
- `assets/<name>-{near,mid,far}.glb`: skinned, vertex colours, no textures. Runner ranges follow LimbBit order (HEAD, TORSO, ARM_L, ARM_R, LEG_L, LEG_R; plates empty). Abomination ranges: body, then one per weak sac.
- `assets/zombie-clips.{json,bin}`: the game's clip format for the runner rig (human joints plus `jaw`, longer limbs).
- `assets/zombie-far.vat.{bin,json}`: far crowd vertex positions per frame (lope, idle, crawl).
- `src/`: rebuild with `bash src/run.sh` in an Ubuntu/WSL terminal from `art/zombies/`. Needs Node 22, `npm install` at the repo root (for sculta-3d) and, once: `npm i --no-save three meshoptimizer esbuild` at the repo root (or point `DZ_MODULES` at another `node_modules/`). `victim.glb` is rebuilt by `src/victim.mjs`. `REPO` defaults to this repo's root.
- Not in the game yet: these files are source art. Slice 9 decides what ships under `client/public/assets/` and at what size.

## Before it goes in the game
- Runner needs its own rest pose (restT) in the client: same joint names, longer limbs, one extra `jaw` joint.
- One intact runner should be one draw call; split by range only when torn (as the game does now).
- Abominations carry 48 / 143 / 194 bones. Drop finger, toe and swallowed-body bones for mid and far; only one Trawler or Landslide at a time.
- Near triangles (43k runner, up to 100k Landslide) are above the game's current budget: cap near runners at 8, or lower the budgets in build-zombie.mjs. Performance has not been measured in Babylon.
- Far VAT has no normals and no leap clip.
- Art-shader parity: the viewer adds pores and wetness in a shader; the game would need the same few lines.
- Hit boxes, ragdoll setup and the split-apart state of a burst Yoke are not made.
- Sculta (GPL) is used at build time only, as the guns are.

## Where it lives
Committed 26 Dec 2026 as source art in `art/zombies/` (assets, scripts, this file), so the scripts rebuild in place. Slice 9 copies trimmed versions into `client/public/assets/dead/` with a licence note (skeleton from Quaternius, CC0).

## Open defects
- Never run in the game or Babylon; no performance numbers.
- Motion checked from still frames in software rendering only.
- Runner trouser holes still look blocky close up.
- Landslide is visually busy at rest; some skin still stretches in its attack.
- Runner intact is 6 ranges; merge to one draw call in the game.
