# Deadweight Slice 7: light, sharp, worth travelling

## Who you are
Lead engineer. One pass in four stages, on branch `slice-7` from the newest state (`main` if slices 4 to 6 are merged, otherwise `slice-6`). Commit after each item, tag `s7-stage1` .. `s7-stage4`. **Resuming:** read "Slice 7 progress" in `log.md`, continue with the first unfinished item, update it after every item. Do not stop to ask; note open questions for the end.

## Team
Build alone. A helper only where it raises quality, never two at once in the same files:
- Stage 1: one Opus reviewer profiles and reports, does not edit.
- Stage 2 and 3: if both are ready to start, one builder may take stage 3 items 10 and 11 (`shared/run.ts`, `client/src/truck.ts`) in its own worktree while you do stage 2 (`shared/squad.ts`, `shared/ai.ts`, `shared/nav.ts`). `shared/road.ts` is yours only.
- At each gate one Haiku tester plays and measures, never edits.

## Read first
`DONT-TOUCH.md`, this file, the Slice 6 part of `log.md`, "The road trip" and "Friends" in `decision.md`. Nothing else until you need it.

## Rules
Gameplay in `shared/`: 60 Hz, seeded, no allocations per tick, no engine trig in `shared/gen/`. Fighters act only through `Cmd`. Enemies get cleverer, never faster hands. Few words, own icons. No accounts, no tracking, no new dependencies. Never bind Ctrl. Measure before and after every speed change; no gain, no change.

## Stage 1: the picture for less (left over from the last critique)
1. Profile a leg, a Holdout and a Skirmish on High and Low, normal and with the processor slowed four times. Known: 160 to 180 draws, about 4 ms; hot spots are the arm and leg solver (`solve`) and Babylon's checks per mesh.
2. Bodies: solve limbs less often far away, not at all out of view. Share draws between bodies where the picture stays the same.
3. Low has to help a weak **graphics card**: resolution, shadows, scenery distance, particles. Test with a software or limited renderer, since a slowed processor says nothing about it.
4. Look at real screenshots of every kind of place by day, dusk, night, dust and rain. Fix what looks cheap, if it costs nothing.
5. Check what nobody looked at: a run saved with an all-lost crew, a body without a torso, four rooms at once for 20 minutes (memory must stay flat), `keepIn` under loss.
**Gate:** a leg under 110 draws on High and 60 on Low, main thread 30% down, same picture side by side.

## Stage 2: minds
6. One path budget per fight: searches queue, nearest to a player first, a fixed time per tick.
7. Fighters heading for one place share one distance field, and take different ways down it.
8. Beyond 60 m and unseen, think four times less often. Prove with 200 fights that results do not shift.
9. Nerve: losing the leader, an arm or two friends makes some run, some hide, some give ground. It must be readable from how they move. The squad uses its surroundings: power cell, cameras, the truck as cover, doors as chokes, labelled when the map is made.
**Gate:** worst tick halved with 24 bodies; minds beat "stand and shoot" in 75% of fights (now 61 to 71%).

## Stage 3: the road
10. Park the truck: near is a short walk and more patrols, far the other way round. One glance on the route map.
11. Hunters that remember: at high heat one squad follows across legs with its wounds and its leader. A seed and body masks in the save; old saves still load.
12. Objectives for two hands: carry the cell together, one holds the gate while another crosses. Machines can do either half, by themselves and on order.
13. The first two minutes teach shoot, grapple, lost arm, spare arm by what stands in the way. No text boxes.

## Stage 4: balance and ship
14. Use Josef's notes from playing if there are any. Otherwise run 200 legs with machines: act 1 won 45 to 60% loud, act 2 25 to 35%.
15. Two windows through every mode with a reload, a cut line and the host leaving. Read `/health` on the real server if its address is known, and set `ROOMS` from it.

## Finish
Update `log.md` (checked, numbers, known, not checked), `decision.md`, `SETUP.md`. Push, open a ready pull request, do not merge or deploy. End with plain text: what is new, what to try first, a deployment prompt.
