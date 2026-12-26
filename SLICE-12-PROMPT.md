# Deadweight Slice 12: the truck is home, saves, and progress that travels

Read `DONT-TOUCH.md` first (never edit or delete it), then `PLAYTEST.md`, the Slice 11 part of `log.md` and `decision.md`. Where they and this prompt differ, this prompt wins. Do not read older slice prompts, `HANDOFF.md`, `PLAN.md` or `SLICE-7-8-IDEAS.md`.

**Requires Slice 11.** Branch `slice-12` from `main` if Slice 11 is merged, otherwise from `slice-11`.

## What this slice adds (agreed with Josef, 26 Dec 2026)
1. **The truck is home:** it grows stop by stop into something the squad built, as easy to upgrade as possible.
2. **Saves:** three slots per player; any member can keep a save and host it later with a different group.
3. **Progress that travels:** you don't always play with the same friends, so you never lose progress, and nobody starts overpowered.
4. **How long a run lasts:** clear run lengths, with a cap.

## Who you are, Team, Keep
As Slice 11 (stages `s12-stage1` .. `s12-stage4`; resume from "Slice 12 progress" in `log.md`). Slice 11's Gate 1 numbers must still hold. No new key without removing one.

## Stage 1: the truck is home
1. **Mount points:** front bumper, roof (2), cab, bed (4), each side, tailgate, underneath. Each upgrade fits certain mounts and visibly changes the truck when it snaps on (weld flash, clunk).
2. **Fitting a part:** carry a crate to a glowing mount on the stopped truck and hold X. At a garage, a 3D garage view shows every mount for moving and swapping parts. No menu opens in a fight.
3. **Three dials:** the dashboard shows Fuel, Heat and Hull. Weight, overclock and a hot engine push Heat; clutch wear and part damage fold into Hull. Every part has weight; a heavy truck accelerates slower and runs hotter.
4. **Tiers:** each upgrade has three tiers. No part combinations yet (they wait for playtests).
5. **The catalogue:** Armour (bumper plough, door plates, window cages, wheel guards, spiked wheels, ram frame); Weapons (second roof gun, tailgate flame thrower, harpoon winch, mine dropper, mortar rack, side saw blades); Utility (spotlights, crane arm, scrap magnet, radar dish that shows streams, roof platform with a rail and one more seat, bed workbench for faster repairs, fuel bladder, smoke launchers, dashcams that pick clip angles); Engine (turbo, bigger radiator, hard clutch, off-road tyres, battery bank that stores overclock, solar panel that trickles battery); Show-off (horns, paint, decals, crew name on the door, bobbleheads, body kits that make the same truck look like a van, a bus or an ice-cream truck, trophies like an abomination skull on the bumper with a small bonus).
6. **The radio:** one dashboard knob anyone can grab; louder music draws more of the dead and multiplies scrap and score.
7. **Habits:** how the squad treats the truck leaves marks: overclock a lot and the turbo whistles but runs hot; ram everything and the bent frame pulls left; go down often and the cradle gets a padded mat. Dents, claw marks, trophies and the crew name stay.
8. **Bolt a friend on:** a player (whole or a head) can dock into a truck mount and become part of it: their arm works the crane, their gun arm is a turret, their head is a hood ornament that spots threats, their ultimate fires from the truck.
9. **Build cost:** an upgrade is data (part, mount, tier: about 2 bytes each in the truck state). Every part comes from one modelled kit (`tools/sculta`) in three detail levels, merged per truck so a fully built truck costs at most 6 draw calls. Body kits change looks only; the truck under them is the one Slice 8 built.

## Stage 2: progress that travels
10. **Two kinds of progress, kept apart.**
    - **Yours (travels with you to any squad):** your robot frame and looks, voice, crew patch, award wall, the furthest leg reached per track (kept in the player's browser with their slots, unsigned, since it gives no power), and **blueprints**: every upgrade and junk part you have ever found.
    - **The run's (lives in the save):** the truck and its upgrades, scrap, distance, ultimates, fusion level.
11. **Blueprints never give power by themselves.** A blueprint makes that part appear in garages and crates for any squad you're in, and lets the crew build it once they find its scrap. So a veteran joining new friends widens what the squad can build, but every truck still starts bare and every part is still earned in the run.
12. **Starting a run.** Every new run starts with a bare truck. A squad can start at any leg checkpoint that at least one member has reached, with a fair starter pack sized to that leg (scrap and two common parts), never anyone's old truck.
13. **Difficulty follows distance, never unlocks**, so a new player in a veteran's squad meets the same road as everyone else.
14. **One simple menu:** Continue (your save slots), New road (track, run length, starting leg), Weekly road.

## Stage 3: run lengths and the cap
15. **Four run lengths per track:** Short trip (3 legs, about 30 min), Long trip (6 legs, about 60 min), The Road Home (the story: 12 legs of about 10 minutes, ending at the home gate, played across sessions with saves), and the Long Haul (Slice 10's endless arcade mode).
16. **The cap.** The Long Haul's difficulty climbs until about 60 km and then holds level; at 100 km (about 3 hours) the road ends at the last base, a final holdout, and the run is scored. Nothing runs forever.

## Stage 4: saves
17. **Automatic saves:** at every checkpoint or milestone the game takes a save, and each member is asked whether to keep it in one of their three slots (overwriting asks first).
18. **What a save holds:** seed, track, run length, leg and distance, the truck with upgrades, habits and trophies, scrap, each seat's ultimate and cooldown, fusion level, used set pieces. A few kilobytes. The truck photo is stored beside it, not inside it.
19. **Where it lives:** in each player's browser, with an export to a file. The server keeps its own room checkpoint for restarts, as today.
20. **Signed:** the server signs each save as `{kid, v, payload, mac}`. Keys are generated on first start into the server's state folder (documented in `SETUP.md`); old keys stay for checking. A save that fails the check, or came from host mode, loads with an "unverified" badge instead of being refused.
21. **A new group:** new players take seats in order and inherit those seats' ultimates; spare cores go back to the pool in an order fixed by the seed.
22. **The weekly road takes no saves.**
23. **Versions:** save version 6 (truck upgrades and habits included; versions 1 to 5 migrate). The save version is separate from the key id.

## Gates
Gate 1: the verifier builds a truck with 8 parts in two windows; draw calls for the truck stay at 6 or under; the dials read right. Gate 2: a player with many blueprints joins a fresh player's new run and both start with a bare truck. Gate 3: a Long Haul bot run ends at the last base at 100 km. Gate 4: a save made with one group loads in a different group, with seats and cores reassigned; an edited save loads as unverified.

## Tests (Node)
Upgrade data round trip; weight to Heat; blueprints never alter a new run's starting truck; leg starter packs; Long Haul difficulty plateau and 100 km end; save envelope sign and check with an old key; save version 6 migration from 1 to 5.

## Finish
As Slice 11.
