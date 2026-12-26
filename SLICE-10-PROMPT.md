# Deadweight Slice 10: ultimates, mechanics and the Long Haul

Read `DONT-TOUCH.md` first (never edit or delete it), then `PLAYTEST.md`, the Slice 9 part of `log.md` and `decision.md`. Where they and this prompt differ, this prompt wins. Do not read older slice prompts, `HANDOFF.md`, `PLAN.md` or `SLICE-7-8-IDEAS.md`.

**Requires Slice 9** (the dead, abominations, piles, set pieces, roles, the manual truck). Branch `slice-10` from `main` if Slice 9 is merged, otherwise from `slice-9`.

## What this slice adds (agreed with Josef, 26 Dec 2026)
1. **Ultimates:** key 4 is one power slot. Twelve ultimates exist; each is found at random during a run, so one robot gets theirs before the others and feels overpowered for a moment. Every one needs a moment that makes the squad shout "do it again".
2. **Mechanics:** up to two robots can work on the truck at once; repairs are quick-fire easy questions where speed is what counts.
3. **Overclock:** the truck can burn the squad's battery for speed, at a price, so nobody simply outruns everything.
4. **The Long Haul:** a mode scored by distance travelled, with a deep bank of random encounters.

## Who you are
Lead engineer for a browser co-op horde shooter: abilities, effects, netcode, procedural encounters. One long pass in five stages; commit after each item; tag `s10-stage1` .. `s10-stage5`. **Resuming:** if `slice-10` exists, check it out, read "Slice 10 progress" in `log.md` and continue from the first unfinished item; update it after every item. Do not stop to ask; list open questions at the end. Lean code.

## Team
As Slice 9: you alone commit; **Sim** (Opus 5.6 Medium) owns `shared/`; **Client** (Sonnet 5.6 Medium) owns `client/src/` (effects, sound, HUD); **Verifier** (Haiku 5.5) never edits, plays every gate in real Chromium with two windows, records frame sequences, measures, reports defects with steps.

## Keep
Everything in Slice 9's "Keep". The server decides every ultimate's effect; clients draw from its events. No new `Move` value. Effects never change the 60 Hz simulation's speed: slow motion and hit-stop are camera and sound only, on the user's own screen.

## Stage 1: the power slot, then two ultimates made perfect
Build only these first. **Do not start Stage 2 until Gate 1 passes**: build, test, fix, test again, and write in `log.md` why you are confident before moving on.

1. **Power cores.** A core drops from abominations (Yoke 15%, Trawler 50%, Landslide always), from the crashed-satellite encounter and from some set pieces. Hold X to take it. It gives a random ultimate from the 12 that nobody in the squad holds (a squad of 6 never repeats; seeded from the run). A robot holds one ultimate for the run. If its torso is destroyed, the core drops and anyone can take it. Shown on the robot outline in the HUD.
2. **Key 4.** The power action defaults to `Digit4` on the on-foot key table. `Digit4` is in `SPARE` in `shared/binds.ts`, so an existing save may already use it: raise the binds version; if `Digit4` is taken, give the power its first free spare and say so once on the menu. Press 4 to aim or place; press again or click to fire; right click cancels.
3. **Charge and cooldown.** Each ultimate costs battery (`power` in `shared/player.ts`) and has a cooldown of 90 to 180 s. **Feeding:** a teammate holding X on you pours battery into your next use, up to +50% size; this is how the robots without a power still matter.
4. **Netcode.** Firing sends one `Op`; the server answers with an event carrying the start tick, the place and the seed, a fixed wind-up before the effect lands, and the result (kills, limb masks, pile collapses) as ordinary zombie-section changes. Effects that change the ground (craters, trenches) are collider groups announced ahead, like bridge spans in Slice 9.
5. **The moment, for every ultimate.** About half a second of near silence and a low hum while it winds up; then a hard bass hit, a camera kick, a 0.15 s hit-stop on the user's screen, and bodies flying as real ragdolls (within the cap of 8) plus baked tumbles. Screen shake is capped; a "reduce flashes" setting dims every flash.
6. **Orbital Strike.** Paint a spot with a red laser for 2 s (a teammate covers you while it locks). Sound cuts out; a thin red line drops from the sky; then a white pillar about 8 m wide burns down for 1 s, leaving a glowing crater that hurts anything crossing it for 10 s. Kills everything in it, flings what's at the edge. Can't be painted under roofs or in tunnels.
7. **Arc Blast.** The robot's chest plates open, 1 s of charge with arcs crawling over the body, then a beam about 40 m long and 3 m wide carves a lane through hordes and piles, shoving the user back 5 m and costing 15 torso integrity. A teammate standing behind braces the user: no shove and a longer beam.

Gate 1, each of the two: one press does what it says in two windows at 100 ms and 5% loss; it reads on screen from 30 m; the frame sequence of wind-up, hit and aftermath passes the verifier's review; the main thread stays under 8 ms during it; no sliding ragdolls or floating limbs. Then, in `log.md`: what you fixed and why you are confident.

## Stage 2: the other ten
Build in pairs, each pair with its own gate like Gate 1.

8. **Magnet Storm:** every loose part, wreck and severed limb within 25 m rises, spins and slams down on the dead; the squad's own dropped limbs fly back to their owners after.
9. **Titan Frame:** scrap bolts onto you for 15 s and you stand 4 m tall; stomp, and throw a wreck; a teammate can ride your shoulder as a turret. You can't drive or ride the truck in it.
10. **Black Hole:** throw the core; for 3 s the dead stretch into a ball, then it bursts. A pile caught in it collapses at once.
11. **Cryo Wave:** a frost ring 20 m out; the dead freeze for 6 s and shatter when shot or rammed (a truck ram on frozen ones does no damage to the truck).
12. **Chain Lightning:** for 8 s each of your shots jumps to 6 more; rain and water spread it further; arcs top up nearby teammates' batteries.
13. **Rail Lance:** 1.5 s charge, then one shot through everything along a line to 300 m, leaving a burning trench; a lookout's mark steers it.
14. **Fault Line:** slam the ground and a crack runs 40 m ahead, swallowing the dead and blocking streams for 20 s. Ground only, never on bridges.
15. **Part Swarm:** your spare parts and the limbs around you become 12 drones that orbit the squad and shoot for 20 s.
16. **Rebirth:** every robot within 30 m and the truck snap back whole; heads in bags reattach. The longest cooldown.
17. **Stasis Field:** a 15 m dome for 8 s; the dead move at a tenth of their speed and the squad's bullets hang in the air, then all land at once when it ends.

## Stage 3: mechanics and overclock
18. **Repair jobs.** A mechanic starts a job on a truck part (hold X on it). While a job runs, number keys 1 to 4 answer, not the power slot. Questions come from seeded generators in `shared/`, never a text bank over the network: about 12 kinds (small sums, the bigger number, the odd one out, which gauge is red, type the 3-digit code shown, match the wire colour, which way the bolt turns, count the sparks, and so on), so the bank runs to thousands. The server sends the seed; the answer and its tick come back; the server times it with half the round trip allowed, capped.
19. **Speed is the skill.** Under about 1.5 s is a perfect answer (a full repair step), slower is half a step, wrong is a spark (a little damage to the mechanic's arm and a 1 s lockout). Each step's time shrinks as the job goes on.
20. **Two mechanics.** Each gets their own questions; together they repair about 1.7 times as fast, not twice. Moving, only seat-reachable parts can be worked on; full repairs need a stop; engine work is loud and draws the dead. At high heat, damage comes in faster than two perfect mechanics fix it, so stopping and fighting stays necessary.
21. **Overclock.** The driver holds Shift (on the driving key table) to burn battery from the seated robots evenly: about +35% torque and top speed, fuel use doubled, engine heat rising fast, and a loud whine that raises the director's intensity. Past the red line it damages the engine. The battery it burns is the battery ultimates need. At overclock speeds, wrecks and potholes hurt the truck, and the director starts streams ahead of the truck, not behind it.

Gate 3: two mechanics in two windows fix a radiator at a stop at 100 ms and 5% loss with fair timing; an overclocked short trip still meets the dead at every stop.

## Stage 4: the Long Haul
22. **The mode.** An endless road; the score is distance travelled; difficulty and fusing rise with distance. The world changes every few kilometres (desert, ruined city, forest, coast, mountains, industrial, farmland), each with the map quality bars. A per-room best distance and a trip summary at the end.
23. **The encounter director.** Picks encounters by distance, region, weight and what the squad needs, never the same one within 10 km, always telegraphed far enough ahead to choose: stop, drive past or detour. Each encounter states its trigger, its tell, the choice, the risk and the reward.
24. **The bank.** Build at least 24 from this list (the rest are for later):
    - **Places:** ghost town; flooded road (the truck slows, crawlers hide in the water); scrapyard (free parts); dead theme park (a ferris wheel rolls loose); military checkpoint (supplies and a turret to restart); fuel station; hospital (repair kits); mall (a huge horde and big loot); radio tower (shows the road ahead on the map); dam; airport runway (a straight to overclock down); train yard.
    - **Threats:** a horde migration across the road; a nest the size of a town; a Landslide crossing; a train racing you to a crossing; a road crumbling into a ravine; a sandstorm with a horde inside it; a burning town.
    - **Robots:** a trader robot (parts for scrap); a stranded robot (rescue it and it joins as a bot, or it's bait); a rival robot convoy (race it or fight it); a broken drone that follows you once repaired.
    - **Weather and time:** sandstorm; acid rain (parts rust slowly); blackout night (spotlight only); heat wave (engine heat); thick fog.
    - **Rare:** a crashed satellite (a power core); a giant walking on the horizon that you can see for ten minutes before it comes for you; an armoured train you can ride for a stretch; a supply-drop flare; an abandoned tank with one shell.

Gate 4: a 20 km Long Haul run in two windows meets at least 8 different encounters with no repeats inside 10 km.

## Stage 5: balance and ship
25. Machine runs: each ultimate's kills per use, battery spent and cooldown tuned so none is chosen as "the best" in more than a quarter of bot runs; repair income against damage income at each heat level; overclock never wins a short trip on its own.
26. The verifier plays a Long Haul in two windows until the squad dies or reaches 30 km, using at least four different ultimates.

## Budgets
As Slice 9, during any ultimate: main thread under 8 ms median and under 14 ms worst frame; server tick under 4 ms; under 25 KB/s per player; packets under 1,200 bytes.

## Tests (Node)
Ultimate effects deterministic over 1,000 ticks replayed; core rolls never repeat in a squad; key 4 binds migrate without clashes; repair timing fair at 100 ms with 5% loss; two-mechanic rate about 1.7 times one; overclock drain and heat on replay; encounter spacing and no repeats inside 10 km; Long Haul save and resume.

## Finish
Update `log.md`, `decision.md` and `SETUP.md` (agentic deployment for Cloudflare and Firebase, plus the Lighthouse room server). Push `slice-10`, open a ready pull request, do not merge or deploy. End with plain text: what is new, the controls, five things to try first, and a ready-to-paste deployment prompt.
