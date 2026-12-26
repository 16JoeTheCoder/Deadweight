# Deadweight quality pass A: make Slices 8 to 10 good before Slice 11

Read `DONT-TOUCH.md` first (never edit or delete it), then `PLAYTEST.md`, the Slice 8 to 10 parts of `log.md`, `decision.md` and `QUALITY-PASSES.md`. Where they and this prompt differ, this prompt wins.

**No new features.** Slices 8, 9 and 10 were built in one long run and never played by people. This pass finds and fixes what's broken, awkward or ugly in them. Branch `quality-a` from `main`. Commit after each item; tag `qa-stage1` .. `qa-stage5`. **Resuming:** read "Quality pass A progress" in `log.md` and continue from the first unfinished item. Do not stop to ask; list open questions at the end. Lean code.

## Team
You alone commit; **Sim** (Opus 5.6 Medium) owns `shared/`; **Client** (Sonnet 5.6 Medium) owns `client/src/`; **Verifier** (Haiku 5.5) never edits, plays in real Chromium with two windows, records frame sequences and screenshots, measures, and reports defects with steps.

## Stage 1: find the problems
1. Read `PLAYTEST.md`; every note from Josef or his friends is a defect to fix first.
2. The verifier plays, in two windows at 100 ms and 5% loss: a Short Open Road trip, a Dead Road trip, and 3 km of the Long Haul, using every control in the README. Each defect gets steps, a screenshot or frame sequence, and a severity (breaks the game, feels bad, looks bad).
3. Write the list into `log.md` under "Quality pass A progress", worst first.

## Stage 2: the ultimates, two at a time
Slice 10 built all 12 at once instead of perfecting two first. Do it now:
4. Orbital Strike and Arc Blast first, until each passes Slice 10's Gate 1 exactly (visible in every wind-up frame from 30 m at 1920×1080, at least 5% of the screen at impact, no frame over 14 ms, ragdolls settle within 2 s, no floating parts). Write in `log.md` why you're confident.
5. Then the other ten in pairs, each pair to the same gate. Cut or simplify any ultimate that can't reach it, and say so in `decision.md`.

## Stage 3: feel
6. Driving: the gearbox, clutch, handbrake and automatic toggle feel right at 30 to 120 km/h; no wheel jitter on the 240 Hz suspension; crashes dent and crack glass believably.
7. The dead: runners read as fast and dangerous, pins are escapable and fair, piles look like bodies, shake-offs feel earned.
8. Repairs and overclock: questions readable at a glance, answer keys never clash with the ultimate key, timing fair at 100 ms.
9. Fix every "feels bad" defect from Stage 1.

## Stage 4: looks
10. The fixed screenshot set and frame sequences per mode and region; fix every "looks bad" defect; no sliding feet; no flicker at level-of-detail swaps.

## Stage 5: speed and safety
11. Rerun every test suite one file at a time (two timing tests fail only when files run in parallel on a slow machine; note it, don't loosen them).
12. Measure the worst fight on High and Low (`?perf=1`) and a server room with 60 zombies; write the numbers into `log.md`.
13. In `SETUP.md`, set `ROOMS=2` for the Lighthouse box until Slice 11's stress test runs there.
14. The production build stays under 40 MB; if it doesn't fit, say what to stream later.

## Gate
Every "breaks the game" defect fixed; Orbital Strike and Arc Blast pass Slice 10's Gate 1; the verifier plays all three modes start to finish in two windows with no console errors.

## Finish
Update `log.md`, `decision.md`, `SETUP.md` and `PLAYTEST.md`. Push `quality-a`, open a ready pull request into `main`, do not merge or deploy. End with plain text: what changed, what's still rough, five things for Josef to try, and a ready-to-paste deployment prompt (Cloudflare and Firebase for single player, the Lighthouse room server for friends, with `ROOMS=2`).
