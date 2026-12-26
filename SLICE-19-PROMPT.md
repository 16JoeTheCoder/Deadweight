# Deadweight Slice 19: the road fights back (flare roadblocks, climbers on the windscreen, two new fusions, the first drive)

Read `DONT-TOUCH.md` first (never edit or delete it), then "Plan from 26 Dec afternoon" in it, `PLAYTEST.md`, and the Slice 16 to 18 parts of `log.md` and `decision.md`. Where they and this prompt differ, this prompt wins.

**Requires Slice 18.** Branch `slice-19` from `main` if Slice 18 is merged, otherwise from `slice-18`.

Slices 17 and 18 gave the crew loud machines, lights and ropes, and Slice 17 made noise draw the dead. This slice makes the road answer back: roadblocks force a choice at night, the dead land on the windscreen, two new fusions join the abominations, and a guided first drive teaches all of it.

## Who you are
Lead engineer for a browser co-op horde shooter. One long pass in five stages; commit after each item; tag `s19-stage1` .. `s19-stage5`. **Resuming:** if `slice-19` exists, check it out, read "Slice 19 progress" in `log.md` and continue from the first unfinished item; update it after every item. Do not stop to ask; list open questions at the end. Lean code.

## Team
As Slice 17: you (**Opus 5.6**) lead and alone commit; **Sim** (Opus 5.6) owns `shared/` and `server/` (noise, director, horde); **Client** (Opus 5.6) owns `client/src/`; **Sonnet 5.6** builders take only menial work (roadblock layouts from the existing props, the noise source table, test boilerplate, docs); **Testers** (Haiku 5.5) never edit, play with two windows, and report.

## Keep
Everything in Slice 18's "Keep", and Slice 17's noise field. The zombie cap stays at 60 live (80 slots) and abominations keep their slot costs. Loud, chaotic action, not horror: no jumpscares (those belong to Josef's horror game).

## Stage 1: flare roadblocks (Josef asked, 26 Dec)
6. **What they are:** at dusk and night only, about one every 8 to 12 km, a barricade of wrecks across the road with burning flares, seen about 400 m out (about 15 s at top speed). Variants built from existing props: a wreck pile, an abandoned convoy (no living people), a fallen toll gate, overpass rubble. Deterministic from the leg seed; the director counts it as an encounter and never stacks it with a set piece or the giant (Slice 10).
7. **The choice:** ram straight through (heavy radiator, tyre and headlight damage and flying debris; the truck can leave the ground; a low plough halves the damage; a fault warning may follow), or stop, clear the road (push wrecks aside at walking pace, or drag them with the harpoon reel) and loot it (Spare engine parts, flares, a chance at an upgrade crate). Stopping is noisy, because the fires and the work draw the dead, so it turns into a short defence.

## Stage 2: climbers on the windscreen
8. **New cling spots** on the bonnet, left and right, and on the roof edge, at most 2 on the bonnet at once. `MAX_CLING = 8` matches the 8-bit mask over `CLING_SLOTS` in `tryCling` (`shared/horde.ts`), so widen the mask to 11 and count each new clinger's 75 kg in `T.CLING`. Leapers and Pickers can land there at speed.
9. **What it does:** one on the bonnet blocks part of the driver's view; with the windscreen broken (the existing breakable glass) it reaches in, hurts the driver and jerks the steering. **Answers:** swerve hard or brake hard to fling it (from the truck's sideways and forward pull); the passenger shoots through the windscreen (which breaks it); a robot on the roof seat kicks it off; the Slice 17 shock cage throws it clear.

## Stage 3: two new fusions (planning-chat addition, from Josef's earlier ask for more merges)
10. Two new abominations built from the same body kit and rigs as Yoke, Trawler and Landslide, so they stay cheap and look as good: at most slot cost 4 (`isAbom` is the range Yoke to Landslide today, so turn it into a list or the new kinds cost 1), no new skeleton, inside the crowd draw budget, with near, mid and far versions. Planning-chat picks; change them if a better one comes from the kit:
    - **Howler:** several heads fused into one swollen throat. It stands back and screams, and each scream raises the truck's own noise in Slice 17's noise field for a few seconds (so the dead come to the truck, not to the Howler). Kill it first.
    - **Tailgater:** runners fused into a low, four-limbed thing that runs at 18 to 20 m/s, spawns ahead of or beside the truck (it can't catch a truck at top speed from behind), grabs the tailgate below about 65 km/h, and drags the speed down with a set force until it is shot or shaken off by a turn past a set sideways pull. It fights the tow rope for the same spot. Write its numbers in `decision.md`.
11. Each enters the Slice 9 fusion rules (what fuses into it, when in the run it can appear) and has its own sound.

## Stage 4: the first drive
12a. **First drive** (planning-chat addition, moved from Slice 17 so it is written once): the first time a browser starts Open Road, the first 4 km are a guided leg with short prompts in the world, in text only: gears on `Q` and `E`, the hold-`X` seat wheel, a warning before a fault and the fix, slam the bonnet, throw a flare, aim the searchlight, the tow rope, loading the Thumper, a roadblock choice. It can be skipped and never shows again. Prompts appear only for modules the truck has.

## Stage 5: balance the whole road
12. With Slices 16 to 19 together: encounter density at the new speed, the 120 s longest quiet stretch (Slice 14 director) still holds over 10 seeds, faults plus noise plus roadblocks never pile into a wipe the crew couldn't see coming, and Easy, Medium and Hard each feel right. The testers play a Short trip on both tracks and a Long trip at Hard and report; tune from that.

## Gates
- Typecheck, build, `npm run test:server` and every `shared/test/*.test.ts` pass (one file at a time if timing tests flake).
- The worst fight on each track (horn stuck, a Howler screaming, a roadblock defence, 60 dead): High 60 fps, Low 30 fps, 0 correction spikes at 100 ms and 5% loss, under 20 KB/s per player.
- `npm run stress` with 2 and 3 rooms in that worst fight, written into `log.md` against Slice 18; the 2-room line is no worse.
- The headless four-bot Short trip finishes on both tracks; its job list gains: ram or clear a roadblock, fling a bonnet climber.
- First download no bigger than after Slice 18; the new fusions stream with the region packs.

## Finish
Update `log.md`, `decision.md` and `SETUP.md` (agentic deployment for Cloudflare and Firebase, plus the Lighthouse room server). Push `slice-19`, open a ready pull request into `main`, do not merge or deploy, and don't wait for the merge. End with plain text: what is new, the controls, five things to try first, and a ready-to-paste prompt for Josef's deployment agent (which holds the Cloudflare and Firebase keys and does all deploys; keep `ROOMS=2` on the Lighthouse box until a stress test on that box says otherwise).
