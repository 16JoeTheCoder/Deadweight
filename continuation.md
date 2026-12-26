# Continuation: quality pass A, Slices 11 and 12

Written 26 Dec 2026, when the usage limit stopped the work. The order is: quality pass A, Slice 11, pass 11, Slice 12, pass, 13, pass, 14, pass, 15; stacked branches, a ready PR each, no merge, no deploy. Read `DONT-TOUCH.md`, then the prompt of the piece in hand.

## State
| Piece | Branch | State |
|---|---|---|
| Quality pass A | `quality-a` (443f0f4) | Built, tagged `qa-stage1..5`. Not pushed, no PR |
| Slice 11 | `slice-11` | Stages 1, 2, 4 built; Stage 3 (new robots) half done, **uncommitted in the main checkout**. No `s11-` tags, no PR |
| Slice 12 | `slice-12` | Two commits. The last is a draft that does not typecheck |
| 12 passes, 13, 14, 15 | none | Not started |

## Quality pass A: what is left
- Two-window runs at 100 ms and 5% loss: **Dead Road ended at 13.0 min, no console errors.** Open Road and Long Haul were stopped before they ended, so the gate is still open.
  - Open Road: first truck wrecked at z 4653. The log only follows truck 0, so whether the squad moved on in the other is unknown.
  - Long Haul: at 11.4 km after 10 min; window B's corrections went from 5 to 94 in its last samples. Not looked into.
  - An earlier scripted Open Road run (100 ms, 5%) also never ended: its browser closed at 21 min. The passenger's corrections rose from 33 to 955 in 10 min while the driver's stayed near 125, and the passenger's distance once rose about 1,250 m in a minute. With Long Haul's jump above, look at **passenger corrections** first.
- Then `PLAYTEST.md` entry, `log.md`, `SETUP.md` check, push, PR into `main`.

## Slice 11: what is left
- Stage 3, uncommitted: `client/src/{assets,looks,soldier,gear,robot-finish,robot-mesh}.ts`, `client/public/assets/body/{robots.bin,soldiers.glb}`, `tools/body/{build,robots}.mjs`. Typecheck is clean; I have not looked at the robots on screen. `assets.ts` needs all of them together. Check against `art/robots/DESIGN.md`: three detail levels, 10% hysteresis, dithered fade.
- Voices are Kokoro clips (`tools/voice/README.md`). Check the licences of the model and voices and write them into `decision.md`.
- On a quiet machine: `npm run stress -- [minutes per step] [rooms]` for 1 to 4 rooms, table into `log.md` and `SETUP.md`; `?perf=1` on High and Low. Numbers so far were taken under load.
- Gate 2 in two windows; "Slice 11 progress" in `log.md`; `SETUP.md` (one-command stress run, `CPUWeight` and `CPUQuota` beside `MemoryMax`, clone line still says `slice-7`); all tests one file at a time (`nav.test` "building is quick" failed under load); tags; PR on `quality-a`.

## Slice 12: how it is meant to work
- `shared/upgrades.ts` (done): 12 mounts, one byte each (part in 6 bits, tier in 2), 27 parts, looks, habits, `tune()`, dials, blueprints, starter packs. `shared/truck.ts` has eight new state fields (`LOAD` to `SPARE`). `SPARE` is set but fuel use does not read it yet.
- `shared/workshop.ts` (draft): crates, bolting on, garage moves, radio, automatic weapons (nearest target, or what was pinged, so no new key), habits. Two of a kind make the next tier.
- To wire in: on `Vehicle`: `kit`, `looks`, `habits`, `radio`; `Fleet.weakenBy`; `Ev.RIG`; `Op.RADIO`, `FIT_MOVE`, `LOOK`; `World.workshop` with tick, shift and `pointed()` from pings; `FIT` in `Fleet.choices` and `use`; `armour()` in `blow`, `harm`, `take`; crates at stops in the three modes; `tune()` after every `newTruck`; kit, crates and mines in `net.ts`; `SavedTruck` and save version 6.
- The models (`client/src/rig-parts.ts`, `rig.ts`, `crate-view.ts`, `rig-icons.ts`) were handed to a builder that was stopped before it wrote a file.
- Not started: docking a friend, roof seat (6), dashboard dials, garage view, Stages 2 to 4.

## Scratch
Worktrees under `/tmp/claude-1000/s/763632212816/scratchpad/`: `s12` (slice-12), `mine` (quality-a, with a test-only edit in `server/src/game.ts` that must not be committed), `base`. `v/whole.mjs '<menu label>' <tag> <minutes>` plays two windows start to finish. A reboot may clear all of it; the branches are safe in the repository.
