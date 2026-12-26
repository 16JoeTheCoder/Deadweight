# Deadweight Slice 14: every run different

Read `DONT-TOUCH.md` first (never edit or delete it), then `PLAYTEST.md`, the Slice 13 part of `log.md` and `decision.md`. Where they and this prompt differ, this prompt wins. Do not read older slice prompts, `HANDOFF.md`, `PLAN.md` or `SLICE-7-8-IDEAS.md`.

**Requires Slice 13.** Branch `slice-14` from `main` if Slice 13 is merged, otherwise from `slice-13`.

## Who you are, Team, Keep
As Slice 13 (stages `s14-stage1` .. `s14-stage4`; resume from "Slice 14 progress" in `log.md`). Slice 11's Gate 1 numbers must still hold. No new key without removing one.

## Stage 1: the director tells a story
1. **Trips with a home** (Short, Long, The Road Home): the director shapes them like a film in five acts: a calm start that teaches, rising trouble and the first fusions, a city at the midpoint, a crisis (the giant or a dying truck), the home gate. Inside the shape, everything stays random.
2. **The Long Haul** has its own shape: waves that build with each region, a breather at every town, the giant as its peak, the last base at 100 km (Slice 12).
3. **The director reads the squad:** low fuel puts a station sooner; a squad winning easily meets fusions earlier; a squad on its last legs gets a breather and a garage. It never adapts on the weekly road.
4. **Systems that collide:** fire spreads through crops, explosions chain through wrecks, piles fall onto trucks, wind carries gas clouds. Check each pair once in a test scene.

## Stage 2: between runs
5. **Road conditions:** pick up to three before a trip for a bigger score: heatwave, night drive, thick fog, melee only, double fusions, glass truck, one truck for six.
6. **The weekly road:** one seed per week for everyone, a fixed difficulty curve, no saves, and a board of best distances by crew name (a few bytes per crew on the server). Where other crews lost their truck, their wreck appears with their crew name and paint; you can strip one part from it.
7. **Crew progress:** unlocks are looks and sidegrades, never raw power: robot frames with a small perk and a drawback, junk parts, body kits, paints, horns. A crew wall on the menu keeps the best truck photo and the funniest awards.

## Stage 3: clips
8. Each client keeps a decoded record of moments about its own player only (a down, a rescue, a crash, an ultimate): a keyframe plus changes, about 8 moments of 20 seconds, a few MB. At the end screen it rebuilds the place from the seed and records each award's clip at 720p30 with the browser's own recorder (about 5 MB each), falling back to a still card where that isn't supported. Dashcam parts on the truck pick the camera angles.

## Stage 4: host mode (when the box is full)
9. Today the room server runs every fight; `client/src/host.worker.ts` only runs single player. Add a remote fight on the server that implements the room's `Fight` interface (`join`, `gone`, `input`, `stop`) by forwarding to the host's socket, and port the server's seat routing into the browser worker. Switch modes only at the truck or a checkpoint. If the host drops, resume from the last checkpoint (no live hand-over). Saves from host mode are marked unverified. Say in the menu that others get more delay. The server offers host mode when admission (Slice 11) refuses a room.

## Gates
Gate 1: 10 bot trips per track show the five acts in the director log, with no quiet stretch over 120 s. Gate 2: two crews on the same weekly seed get the same road; a wreck from one appears for the other. Gate 3: each player's award clip records in Chromium and falls back to a card when the recorder is missing. Gate 4: a room in host mode plays a full leg in two windows and resumes at the checkpoint when the host closes the tab.

## Finish
As Slice 11. Discord as an Activity is a later step: write in `decision.md` what it would need (developer approval, sign-in), but don't build it.
