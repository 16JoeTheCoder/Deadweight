# Deadweight Slice 10: ultimates, mechanics and the Long Haul

Read `DONT-TOUCH.md` first (never edit or delete it), then `PLAYTEST.md`, the Slice 9 part of `log.md` and `decision.md`. Where they and this prompt differ, this prompt wins. Do not read older slice prompts, `HANDOFF.md`, `PLAN.md` or `SLICE-7-8-IDEAS.md`.

**Requires Slice 9** (the dead, abominations, piles, set pieces, roles, the manual truck). Branch `slice-10` from `main` if Slice 9 is merged, otherwise from `slice-9`.

## What this slice adds (agreed with Josef, 26 Dec 2026)
1. **Ultimates:** key 4 is one power slot. Twelve ultimates exist; each is found at random during a run, so one robot gets theirs before the others and feels overpowered for a moment. Every one needs a moment that makes the squad shout "do it again".
2. **Mechanics:** up to two robots can work on the truck at once; repairs are quick-fire easy questions from a large pack (about 5th-grade level, every subject, one definite answer) where speed is what counts.
3. **Overclock:** the truck gets speed from riders answering questions or from the squad's battery, at a price, so nobody simply outruns everything.
4. **The Long Haul:** a mode scored by distance travelled, with a deep bank of random encounters, many kinds of towns and cities, and a giant you see coming for ten minutes.

## Who you are
Lead engineer for a browser co-op horde shooter: abilities, effects, netcode, procedural encounters. One long pass in five stages; commit after each item; tag `s10-stage1` .. `s10-stage5`. **Resuming:** if `slice-10` exists, check it out, read "Slice 10 progress" in `log.md` and continue from the first unfinished item; update it after every item. Do not stop to ask; list open questions at the end. Lean code.

## Team
As Slice 9: you alone commit; **Sim** (Opus 5.6 Medium) owns `shared/`; **Client** (Sonnet 5.6 Medium) owns `client/src/` (effects, sound, HUD); **Verifier** (Haiku 5.5) never edits, plays every gate in real Chromium with two windows, records frame sequences, measures, reports defects with steps.

## Keep
Everything in Slice 9's "Keep". The server decides every ultimate's effect; clients draw from its events. **One X priority, highest first:** get in or out, start or stop a repair or overclock job, take an ultimate core, wake, lend or carry, feed, swap seats (3 s hold, cab only); the action is named on screen.

**Never boring.** Somewhere on screen there is always something to read, choose or fight: the director checks for dead air and never lets the road go more than about 90 s without a sight, a tell, a choice or a threat. Machine runs log the longest quiet stretch, and over 120 s fails the run. No new `Move` value. Effects never change the 60 Hz simulation's speed: slow motion and hit-stop are camera and sound only, on the user's own screen.

## Stage 1: the power slot, then two ultimates made perfect
Build only these first. **Do not start Stage 2 until Gate 1 passes**: build, test, fix, test again, and write in `log.md` why you are confident before moving on.

1. **Ultimate cores** (not the existing power cell). A core drops from abominations (Yoke 15%, Trawler 50%, Landslide always), from the crashed-satellite encounter and from some set pieces. Hold X to take it. It gives a random ultimate from the 12 that nobody in the squad holds (a squad of 6 never repeats; seeded from the run). A robot holds one ultimate for the run. The core stays with the robot's head when it goes down (Slice 11's head pod carries it home). Shown on the robot outline in the HUD. Until Stage 2 is done, cores roll only from the ultimates already built.
2. **Key 4.** The power action defaults to `Digit4` on the on-foot key table. `mergeBinds` in `shared/binds.ts` already gives a new action its default, else the first spare; `Digit4` is in `SPARE`, so an older save may have given it away: then say once on the menu which key the power got. Press 4 to aim or place; press again or click to fire; right click cancels.
3. **Charge and cooldown.** Each ultimate costs battery (`power` in `shared/player.ts`) and has a cooldown of 90 to 180 s. A robot at `power` 0 is down (`isDown`), so an ultimate can't be fired if it would leave the user below `LOW_POWER` (20, `shared/net.ts`), and feeding stops at the feeder's `LOW_POWER`. **Feeding:** a teammate holding X on you pours battery into your next use, up to +50% size; this is how the robots without a power still matter.
4. **Netcode.** Aim, paint, fire and cancel are each one `Op`; the server works the target out from the user's view at the op's tick, never from a position the client sends. the server answers with an event carrying the start tick, the place and the seed, a fixed wind-up before the effect lands, and the result (kills, limb masks, pile collapses) as ordinary zombie-section changes. Craters, trenches and the Fault Line are damage and navigation volumes for the dead, never collider changes, so players' predicted movement is untouched.
5. **The moment, for every ultimate.** About half a second of near silence and a low hum while it winds up; then a hard bass hit, a camera kick, a 0.15 s hit-stop on the user's screen, and bodies flying as real ragdolls (within the cap of 8) within Slice 9's cap of 6 full skeletons, the rest baked tumbles. No hit-stop or camera kick for a player in the driver's seat. Screen shake is capped; a "reduce flashes" setting dims every flash.
6. **Orbital Strike.** Paint a spot with a red laser for 2 s (a teammate covers you while it locks). Sound cuts out; a thin red line drops from the sky; then a white pillar about 8 m wide burns down for 1 s, leaving a glowing crater that hurts anything crossing it for 10 s. Kills everything in it, flings what's at the edge. Can't be painted under roofs or in tunnels.
7. **Arc Blast.** The robot's chest plates open, 1 s of charge with arcs crawling over the body, then a beam about 40 m long and 3 m wide carves a lane through hordes and piles, shoving the user back 5 m and costing 15 torso integrity. A teammate standing behind braces the user: no shove and a longer beam.

Gate 1, each of the two: one press does what it says in two windows at 100 ms and 5% loss; from 30 m at 1920×1080 the effect shows in every wind-up frame and covers at least 5% of the screen at impact; no frame over 14 ms; no ragdoll moves more than 2 cm a frame after 2 s; no part rests more than 5 cm above or below the ground; the verifier's frame sequence of wind-up, hit and aftermath is saved in `PLAYTEST.md`. Then, in `log.md`: what you fixed and why you are confident.

## Stage 2: the other ten
Build in pairs, each pair with its own gate like Gate 1.

8. **Magnet Storm:** every loose part, wreck and severed limb within 25 m rises, spins and slams down on the dead; the squad's own dropped limbs fly back to their owners after.
9. **Titan Frame:** scrap bolts onto you for 15 s and you stand 4 m tall; stomp, and throw a wreck. The size is a predicted `PlayerState` field switched on the event's start tick. Feeding extends it. You can't drive or ride the truck in it.
10. **Black Hole:** throw a singularity charge; for 3 s the dead stretch into a ball, then it bursts. A pile caught in it collapses at once.
11. **Cryo Wave:** a frost ring 20 m out; the dead freeze for 6 s and shatter when shot or rammed (a truck ram on frozen ones does no damage to the truck).
12. **Chain Lightning:** for 8 s each of your shots jumps to 6 more; rain and water spread it further; arcs top up nearby teammates' batteries.
13. **Rail Lance:** 1.5 s charge, then one shot through everything along a line to 300 m, leaving a burning trench; a lookout's mark steers it.
14. **Fault Line:** slam the ground and a crack runs 40 m ahead, swallowing the dead and blocking their paths for 20 s (a damage and navigation volume). Ground only, never on bridges.
15. **Part Swarm:** your spare parts and the limbs around you become 12 drones that orbit the squad and shoot for 20 s.
16. **Rebirth:** every robot within 30 m and the truck snap back whole; heads in bags and heads in the truck's cradles reattach. The longest cooldown.
17. **Stasis Field:** a 15 m dome for 8 s; the dead move at a tenth of their speed and the squad's bullets hang in the air, then all land at once when it ends (at most 96 held bullets, the oldest land first; the bullet pool holds 256; they hit current positions, not rewound ones).

## Stage 3: mechanics and overclock
18. **The question pack.** A large bank of quick questions at about a 5th-grade level, each with one definite answer and four choices: maths, science, geography, English (spelling, opposites, grammar), nature, the human body, space, measurement, logic and general knowledge. Nothing on politics, religion, real groups or current events (`DONT-TOUCH.md`). Write the questions yourself; copy none from published banks. At least 3,000, tagged by subject and difficulty, in `client/public/data/questions.json`; seeded generators in `shared/` add maths variants without limit. The pack has a language setting (English first, then Indonesian), each language checked the same way. A second agent checks every question for one clear right answer and fixes or drops the rest; log the count dropped. The server and client hold the same pack (its hash joins the version check), so the network carries only the question's index and a choice-order seed.
19. **Repair jobs.** A mechanic starts a job on a truck part (hold X on it). Repairs rotate quick hands-on tasks (match the wires, time a valve, hit a hammer rhythm) with questions, all scored by the same speed rules and timing, so repairs never feel like homework; overclock and turret hacking stay questions. While a job runs, the raw `Digit1` to `Digit4` keys answer whatever the binds, the client holds `cmd.slot`, and no power op is sent. The answer is an `Op` (`REPAIR_ANSWER`, the choice in `opArg`). The server times it as the tick of the answering command, minus the question's tick, minus the client's measured round trip and command queue in ticks, allowing at most 15 ticks of allowance.
20. **Speed is the skill.** Under about 1.5 s is a perfect answer (a full repair step), slower is half a step, wrong is a spark (a little damage to the mechanic's arm and a 1 s lockout). Each step's time shrinks as the job goes on. A streak of perfect answers shows on screen and gives a short bonus.
21. **Two mechanics.** Each gets their own questions; together they repair about 1.7 times as fast, not twice. Moving, only seat-reachable parts can be worked on; full repairs need a stop; engine work is loud and draws the dead. At high heat, damage comes in faster than two perfect mechanics fix it, so stopping and fighting stays necessary.
22. **Overclock.** The truck keeps an `ocCharge` field, filled by the server on a known tick (as with `clingLoad`) from two sources: any seated rider answering overclock questions (hold X on the dashboard or the engine from a seat, same rules and timing as repairs, one correct fast answer adds a burst), or the riders' batteries, drained evenly and never below `LOW_POWER`. Overclock is one bit in the Slice 8 seat byte, after gear and handbrake (driver holds Shift on the driving key table); the shared vehicle code drains only `ocCharge`, so the driver's prediction replays it. It gives about +35% torque and top speed, doubles fuel use, heats the engine fast and makes a loud whine that raises the director's intensity; past the red line it damages the engine. At overclock speeds, wrecks and potholes hurt the truck, and the director starts streams ahead of the truck, not behind it, so nobody simply outruns everything.

Gate 3: two mechanics in two windows fix a radiator at a stop; the same answer speed scores within 50 ms at 0 ms and at 100 ms with 5% loss; a sample of 200 questions passes a second check with no wrong answers; an overclocked short trip still meets the dead at every stop.

## Stage 4: the Long Haul
23. **The mode.** An endless road; the score is distance travelled; difficulty and fusing rise with distance. The land changes every few kilometres through at least 8 regions (desert, ruined city, pine forest, coast, mountain pass, industrial belt, farmland, salt flats), each with its own palette, sky, sound and map quality bars. A per-room best distance and a trip summary at the end.
24. **Towns and cities.** Places come from region kits so no two feel alike: hamlets (a few houses and a well), villages (a square and a landmark), market towns (a main street, shops, a garage), and cities you drive through (districts: old town, high-rises, a stadium, an industrial port, a highway interchange). Each place is generated from the seed with at least 4 layout patterns per size, one landmark, a story told by what is left (barricades, a crashed bus, a last stand at the school), and loot that fits it. A city takes 2 to 4 minutes to cross and is the loudest stretch of the trip.
25. **The giant.** The signature encounter: a walking giant made of thousands of fused dead, seen on the horizon for about ten minutes before it turns toward the road. Far away it is a cheap stand-in (one mesh, baked walk); close, its legs and the bodies falling off it are real. It steps over towns, sheds runners, and is beaten by bringing down its legs at a set piece the road leads to (a dam, a bridge, a refinery). At most once per Long Haul run, never before 15 km.
26. **The encounter director.** Picks encounters by distance, region, weight and what the squad needs, never the same one within 10 km, always telegraphed far enough ahead to choose: stop, drive past or detour. Each encounter states its trigger, its tell, the choice, the risk and the reward.
27. **The bank.** Build at least 30 from this list, at least one from each group (the rest are for later):
    - **Places:** ghost town; flooded road (the truck slows, crawlers hide in the water); scrapyard (free parts); dead theme park (a ferris wheel rolls loose); military checkpoint (supplies and a turret to restart); fuel station; hospital (repair kits); mall (a huge horde and big loot); radio tower (shows the road ahead on the map); dam; airport runway (a straight to overclock down); train yard.
    - **Threats:** a horde migration across the road; a nest the size of a town; a Landslide crossing; a train racing you to a crossing; a road crumbling into a ravine; a sandstorm with a horde inside it; a burning town.
    - **Robots:** a trader robot (parts for scrap); a stranded robot (rescue it and it joins as a bot, or it's bait); a rival robot convoy (race it or fight it); a broken drone that follows you once repaired.
    - **Weather and time:** sandstorm; acid rain (parts rust slowly); blackout night (spotlight only); heat wave (engine heat); thick fog.
    - **Sights:** a jet wreck across the road; a burning oil field at night; a dead city's skyline lit by lightning; a cargo ship beached in the sand; a horde marching in formation on a ridge; a lighthouse still turning; a field of wind turbines, one still spinning; a ferris wheel on fire.
    - **Choices:** a fork where the map is wrong; a sealed bunker that needs two robots and a question streak to open; a robot workshop that trades an ultimate core for a full repair; a gamble shrine of scrap where a random part is swapped for a random better one.
    - **Rare:** a crashed satellite (a power core); an armoured train you can ride for a stretch; a supply-drop flare; an abandoned tank with one shell.

Gate 4: a 20 km Long Haul run in two windows crosses at least 3 regions and one city, and meets at least 8 different encounters with no repeats inside 10 km and no quiet stretch over 120 s.

## Stage 5: balance and ship
28. Machine runs: each ultimate's kills per battery point within 30% of the median of the 12; repair income against damage income at each heat level; overclock never wins a short trip on its own.
29. The verifier plays a Long Haul in two windows until the truck is lost or it reaches 30 km, using at least four different ultimates.

## Budgets
As Slice 9, during any ultimate: main thread under 8 ms median and under 14 ms worst frame; server tick under 4 ms; under 25 KB/s per player; packets under 1,200 bytes.

## Tests (Node)
Ultimate effects deterministic over 1,000 ticks replayed; core rolls never repeat in a squad; key 4 binds migrate without clashes; repair timing fair at 100 ms with 5% loss; two-mechanic rate about 1.7 times one; overclock drain and heat on replay; encounter spacing and no repeats inside 10 km; save version 5 (distance, region, each robot's ultimate and cooldown) round trip, with versions 1 to 4 migrating.

## Finish
Update `log.md`, `decision.md` and `SETUP.md` (agentic deployment for Cloudflare and Firebase, plus the Lighthouse room server). Push `slice-10`, open a ready pull request, do not merge or deploy. End with plain text: what is new, the controls, five things to try first, and a ready-to-paste deployment prompt.
