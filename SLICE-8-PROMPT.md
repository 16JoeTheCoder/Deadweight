# Deadweight Slice 8: the open road

Read `DONT-TOUCH.md` first (never edit or delete it), then `PLAYTEST.md`, the Slice 7 part of `log.md` and `decision.md`. Where they and this prompt differ, this prompt wins. Do not read older slice prompts, `HANDOFF.md`, `PLAN.md` or `SLICE-7-8-IDEAS.md`.

This replaces the earlier Slice 8 prompt. **Requires Slice 7** (cover, the new keys, weaker humans, robot looks, map quality bars). Branch `slice-8` from `main` if Slice 7 is merged, otherwise from `slice-7`.

## The mode (agreed with Josef, 26 Dec 2026)
**Open Road** is the main mode. Five or six robots in two pickup technicals with a mounted machine gun drive a long road home through a fictional desert country, with an old map, towns to cross, raiders, roadblocks and car fights. **Short trip** takes about 30 minutes (about 15 km of road), **long trip** about 60 minutes (about 30 km); a run is defined by its time, and the road length is tuned to it. If one truck is destroyed, everyone piles into the other, which seats six. The existing modes (Long Way Home, Extraction, Holdout, Skirmish) stay as levels.

Agreed cuts from the first idea, and why: the world is the road and a band about 400 m each side, streamed in chunks, not an infinite world; distances fit the time (100 km in 30 minutes would be 200 km/h with no stops); robots ride in seats, never standing on a moving bed, since the prediction code has no moving floors; the truck is a generic pickup with no brand marks.

## Who you are
Lead engineer for a browser co-op driving shooter: vehicle physics, streaming worlds, netcode, procedural generation and AI drivers. One long pass in six stages; commit after each item; tag `s8-stage1` .. `s8-stage6`. **Resuming:** if `slice-8` exists, check it out, read "Slice 8 progress" in `log.md` and continue from the first unfinished item; update it after every item. Do not stop to ask; list open questions at the end. Lean code.

## Team
As Slice 7: you alone commit; **Sim** (Opus 5.6 Medium) owns `shared/` (frame, chunks, vehicles, seats, AI drivers); **Client** (Sonnet 5.6 Medium) owns `client/src/` (rendering, truck model, map, HUD); **Verifier** (Haiku 5.5) never edits, plays every gate in real Chromium with two windows in a room, takes the screenshot set along the road, measures, reports defects with steps.

## Keep
Everything in Slice 7's "Keep". The server decides; clients predict only what they drive. Generation from the seed alone: no level data goes over the network. Map quality bars apply to everything on the road.

## Stage 1: a world that moves with you
1. **Local frame.** Positions are rounded to 32-bit floats every tick (`roundState` in `shared/player.ts`); past about 8 km they move in steps coarser than the collider's 1 mm margin (`SKIN`, `TOUCH` in `shared/collide.ts`), so bodies would sink and jitter. The simulation runs in a local frame: when the convoy's centre passes 1 km from the frame origin, the server announces a rebase and, on that tick, shifts everything by a whole number of chunk lengths (multiples of 128 m, exact in 32- and 64-bit floats): players, parts, bullets, rockets, vehicles, the lag-compensation history, AI memory, navigation, colliders. Each snapshot carries a frame epoch and the next rebase tick, repeated until that tick passes, so a client that missed one re-syncs. Clients shift on the same tick: their own prediction history and stored commands, every remote's interpolation buffer (never blend across a rebase), parts, ragdolls, gore pools, marks, sound sources and the Babylon scene. Test: a body driven 30 km keeps its error flat, and corrections do not spike at a rebase under 100 ms and 5% loss.
2. **Wire positions.** Remote positions are 16 bits at 200 per metre today (`POS` in `shared/net.ts`, about 163 m). Each snapshot carries an anchor (the receiving player's position, whole metres, as a 32-bit number); every `* POS` write in `shared/net.ts` (bodies, rope hooks, parts, sentries, events and the road section) goes relative to it: within 160 m at 200 per metre, farther at 20 per metre. Keep packets under 1,200 bytes.
3. **Chunks.** The road is a seeded spline; the world along it is chunks about 128 m long with a band about 400 m each side, each built from the seed and its index. Build chunks two ahead off the server tick (a worker or spread over ticks), never inside one. The server announces each chunk 60 ticks before it goes live, so the client's collider has it before the server uses it. The collider takes chunks in and out (its grid is built once today), navigation is built per chunk and stitched at the borders, and chunks unload two behind. Measure memory per room (a fight uses about 100 MB today on a 2 GB server) and set the room limit from it.
4. **Drawing far.** Babylon's floating origin; chunks merged per material; hills and skylines as cheap stand-ins; fog per place and weather.

Gate 1: a body walks and a test vehicle drives 30 km in Node with no drift or sinking; two windows stream the same chunks; memory per room is logged.

## Stage 2: vehicles in the simulation
5. **Vehicle state** in `shared/`: pose, velocity, spin, four raycast wheels with suspension against the collider, steering, throttle, brake, fuel, part damage. Fixed 60 Hz, deterministic, no allocations.
6. **Who predicts what.** The server drives each truck from its driver's commands; only the driver's client predicts it, as a vehicle record next to their own state, replayed on reconciliation. Everyone else draws it interpolated.
7. **Seats.** Add `Move.SEAT = 7` (the last free value) and a seat index. Several places compare `move < Move.HEAD` to mean an armed body on foot (`shared/net.ts`, `world.ts`, `match.ts`, `client/src/soldier.ts`, `game.ts`): replace every such comparison with explicit helpers (`onFoot`, `seated`) and extend `MOVE_NAMES`. When `move === Move.SEAT`, write one seat byte (truck and seat index) after the move byte, the way `Move.WALLRUN` writes its yaw (the flags byte and `X` are full). Say whether trucks are in an on-foot player's own predicted sweeps; if so, client and server use the truck pose at the same tick. A seated robot skips movement; its camera rides the truck as drawn on its own screen. Seats per truck: driver, passenger (fires out of the window in an arc), machine gunner (a turret with yaw and pitch limits, heat and its own ammunition), three bed seats each firing in an arc. Get in and out with `X`; out only below 15 km/h, unless bailing out of a wreck. Drivers cannot shoot.
8. **Shooting from a moving truck.** The server takes a seated shooter's shot origin from the truck's pose at that player's view tick (keep a pose history for vehicles). Test: at 25 m/s, 100 ms and 5% loss, a passenger's shots land within 10 cm of the crosshair.
9. **Moving colliders.** A short list of oriented boxes, moved by the server, included in sweeps, sight checks and bullets, so trucks are cover and block shots. Car against car and car against body is decided on the server only: bodies hit by a truck take damage and a shove.

Gate 2: Node tests for all of the above; two windows drive and shoot from seats with frame captures.

## Stage 3: the truck
10. **A good truck model,** made in code with `sculta-3d` at the guns' standard (real dimensions in millimetres from a data table, chamfered panels, a cab with seats and dashboard, glass, treaded tyres, a bed with seats, the gun mount; colour and wear from the existing finish shader). A generic pickup technical: no brand names, badges or real-model grille. Under 30k triangles near, a merged version under 3k far.
11. **The truck is a body too.** Parts: four wheels, engine, radiator, fuel tank, machine gun, armour plates. Flat tyres pull to one side, a hit engine smokes and stalls, a holed tank leaks fuel. Repair with scrap by holding `X`. In a pinch a robot plugs its own arm into the engine to keep it running, and drives one-armed until it takes it back.
12. **Losing a truck:** it burns out; everyone piles into the other, heads in the glovebox.

## Stage 4: the road
13. **The road network:** a seeded main road with curves, hills, forks and junctions; some ways out of date (a bridge gone, a pass blocked) to force detours.
14. **Towns:** today's generated legs placed along the road (turn off their rim, `keepIn`), driven through or crossed on foot.
15. **Stops:** fuel stations, a trader, wrecks to salvage, checkpoints, raider camps.
16. **The old map** on `M`: drawn from the seed in a paper style, with the out-of-date roads still on it, landmarks and a compass. No GPS line.
17. **Checkpoints.** Every fuel station, trader and town exit is a checkpoint: the server writes the trip (distance, chunk index, both trucks' parts and fuel, crew, heat) through `save()`/`load()` in `shared/run.ts` as save version 3, migrating version 2. A server restart resumes at the last checkpoint, and Slice 7's redeploy rule becomes: wait until every room is at a truck, lobby or checkpoint, or 10 minutes.
18. **Trip lengths:** short about 30 minutes, long about 60, tuned by machine runs; the end is home base, held for a short time until the gate opens (reuse Holdout).

## Stage 5: car fights
19. **Enemy vehicles:** raider technicals and motorbikes with AI drivers that follow the road graph (lane offset, chase, pull alongside, ram, block), and gunners who aim at tyres and robots through the same senses as foot soldiers.
20. **Roadblocks and ambushes** at chokepoints, raider camps by the road.
21. **Pursuit by heat:** high heat sends chasers; losing them lowers it.

## Stage 6: balance and ship
22. Machine runs of both trip lengths: about half of loud short trips reach home with bots alone; use `PLAYTEST.md` first if it has notes.
23. The verifier plays a full short trip in two windows, with a truck lost, a reload, a cut line and the host leaving.

## Budgets
Main thread under 8 ms median on High on the RTX 3060 while driving; server tick under 4 ms with two trucks, 6 robots, 24 enemy bodies and 4 enemy vehicles; chunk build never inside a tick; packets under 1,200 bytes; under 20 KB/s per client; memory per room measured and logged; download under 40 MB.

## Tests (Node)
Rebase under loss; 30 km with no drift; chunk sets identical on client and server; vehicle determinism over 1,000 ticks replayed; driver reconciliation at 100 ms and 5% loss; passenger shot accuracy at speed; moving colliders block bullets; seat in and out rules; old saves still load (versions 1 and 2 migrate to 3); a restart resumes at the last checkpoint.

## Finish
Update `log.md`, `decision.md` and `SETUP.md` (agentic deployment for Cloudflare and Firebase, plus the Lighthouse room server). Push `slice-8`, open a ready pull request, do not merge or deploy. End with plain text: what is new, the controls, five things to try first, and a ready-to-paste deployment prompt.

# Slice 8 amendment: manual truck (overrides SLICE-8-PROMPT.md where they differ)

Save this at the end of SLICE-8-PROMPT.md and track it in log.md. If any of the truck is already built, revise it rather than building a second one.

## Vehicle state (add to item 5)
- Gears R, N, 1-5, engine RPM, engine temperature, oil, clutch wear, stalled flag. Deterministic, in `shared/`, replayed in driver prediction.
- Automatic clutch, no clutch key. Shift near the shift light. Upshifting too early lugs the engine and can stall it. Downshifting too far over-revs and damages it.
- Hard shifts wear the clutch. A worn clutch slips: revs climb, little push.
- After a stall, hold W to crank (longer if the engine is damaged).

## Controls
- Driver only: W throttle, S brake, A/D steer, Q shift down, E shift up, Space handbrake. Reverse: Q down through N to R, or hold S 0.5 s at a standstill.
- Separate driving key table with its own conflict check. Do not merge into the on-foot keys (existing saves would push Q/E onto Y/U).
- The command carries the wanted gear and handbrake in a seat byte, flagged by the last spare command bit, so shifts survive packet loss.

## Damage and repair (add to item 11)
- Parts: engine, radiator, oil, clutch, fuel tank, four tyres. Radiator damage overheats; oil loss damages the engine.
- A rider repairs only what their seat can reach (hold X).

## Cockpit and glass (add to item 10)
- First-person cockpit; the wheel turns with steering; rear mirror (low resolution, High only).
- Dashboard: rev counter with shift light, gear, speed, fuel, temperature, oil, clutch lamp, engine diagram.
- Windows crack, hole and break, decided by the server. A broken side window leaves a real opening (zombies will reach through it in Slice 9).

## Trucks per squad (replaces "two pickups")
- 1-4 players: one truck. 5-6 players: two. Bots fill empty seats.
- If the only truck is destroyed, resume at the last checkpoint.
- Add a test option that forces two trucks, so truck loss can be tested in two windows.

## Tests
Gear, stall and clutch behaviour deterministic on replay; shifting correct at 100 ms and 5% loss; old key saves load without rebinding.

# Slice 8 amendment 2: suspension, handling and crash damage

Josef, 26 Dec 2026: "Also make suspension feel real and driving feel realistic. And car needs to be able to take damage. Beaming level. So how to optimize that" (BeamNG level). This adds to the text above; where numbers differ, the budgets here win.

## Driving (in `shared/`, server and prediction alike)
- The truck is one rigid body with six degrees of freedom, stepped at 240 Hz inside the 60 Hz tick (4 substeps), no allocations.
- Each wheel has its own spring, damper with different bump and rebound, travel with bump stops, and unsprung bounce; anti-roll bars front and rear. The ground under a wheel comes from one ray per wheel per tick and its plane is reused by the substeps.
- Tyres: grip rises with slip, peaks, then falls; sideways and lengthways grip share one circle; load, surface (road, sand, gravel, mud, wet) and tyre state change it. Weight transfer, brake dive, squat, lift-off and handbrake slides come out of this, never from scripted effects.
- Torque curve through gearbox, differential and clutch to the driven wheels; engine braking; rolling and air drag.
- Forgiving on purpose: light steering help at speed, hard to roll over on flat ground, easy to set back on its wheels.

## Crash damage: exact where it matters, detailed where it shows
- The server decides. Every impact becomes a dent: where on the body, direction, energy, 8 bytes, sent once in order; at most 32 kept (near ones merge), saved with the truck, replayed for whoever joins late.
- From dents the server derives what changes driving: bent wheel and pull to one side, broken spring, jammed or lost door, bonnet, bumper, cracked radiator, leaking tank, broken glass and lights. Same parts and repair as in the manual truck amendment.
- The client crumples the metal: a cage of about 200 points and 800 beams with bend limits (they yield, stay bent, and snap), solved for about 0.3 s after a dent, then asleep. Its shape is written into the vertex buffer only while it moves, so a wreck costs nothing per frame. Panels that tear off become pooled loose pieces.
- Looks never feed back into the simulation. Two screens show the same dents, not necessarily the same crease.
- Low graphics: a coarser cage and at most one truck crumpling at a time. Enemy cars far away take the same dents with the far model.

## Budgets
- Server: all vehicles together under 0.6 ms per tick with 6 vehicles. Client crumpling under 2 ms per frame while it happens, zero when asleep. Dent traffic zero between crashes.

## Tests
- Same input, same path and same dents on replay; prediction with 100 ms and 5% loss without visible corrections when driving, braking and landing from a jump; dents survive save, load and late joining; a truck at rest on a slope does not creep or jitter; speed, braking distance and turning circle within set ranges; the budgets above measured.

## Amendment, 26 Dec 2026: the manual truck (overrides the rest of this prompt where they differ)
Track it in `log.md` under "Slice 8 progress". If part of the truck is already built, revise it rather than building a second one. Slice 9 (zombies) builds on all of this.

**Vehicle state (add to item 5).** Gears R, N, 1 to 5, engine rpm, engine temperature, oil, clutch wear, a stalled flag and a `clingLoad` (number of zombies hanging on, set only by the server on a known tick; 0 until Slice 9). All deterministic in `shared/` and replayed in driver prediction. Automatic clutch, no clutch key: shift near the shift light. Upshifting too early lugs the engine and can stall it; downshifting too far over-revs and damages it. Hard shifts wear the clutch; a worn clutch slips (revs climb, little push). After a stall, hold W to crank, longer with a damaged engine. Drag from `clingLoad` is applied in `shared/` from that field only.

**Controls.** Driver seat only: W throttle, S brake, A/D steer, Q shift down, E shift up, Space handbrake. Reverse: Q down through N to R, or hold S for 0.5 s at a standstill. These live in a separate driving key table with its own merge and conflict check; never merge them into the on-foot table (`mergeBinds` in `shared/binds.ts` has one used-key set, so existing saves would push Q and E onto Y and U). The command carries the wanted gear (absolute, 3 bits) and the handbrake in a seat byte after the command, flagged by button bit 14 (the last spare), so shifts survive loss and replay in prediction; never send shifts as an `Op`.

**Damage and repair (add to item 11).** Parts: engine, radiator, oil, clutch, fuel tank, four tyres. Radiator damage overheats the engine; oil loss damages it. A rider repairs only what their seat can reach (hold X). Seat swap inside the cab when stopped: hold X for about 3 s.

**Cockpit and glass (add to item 10).** First-person cockpit; the wheel turns with steering; a low-resolution rear mirror on High only. Dashboard: rev counter with shift light, gear, speed, fuel, temperature, oil, clutch lamp, and an engine diagram (radiator, oil, clutch, tyres, tank). Windows crack, hole and break, decided by the server; a broken side window leaves a real opening that Slice 9 zombies reach through.

**Trucks per squad (replaces "two pickups").** 1 to 4 players: one truck. 5 or 6: two. Bots fill empty seats. If the only truck is destroyed, resume at the last checkpoint. A test option forces two trucks so truck loss can be tested in two windows. A flipped truck is righted with a winch or by the squad pushing together (hold X).

**Tests.** Gear, stall and clutch behaviour deterministic on replay; shifting correct at 100 ms and 5% loss; old key saves load with on-foot keys unchanged and driving keys at their defaults.
