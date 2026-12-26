# Deadweight quality passes (run one after every slice)

After each slice from 11 on is merged (11 to 14, then 16 to 19), run one quality pass before the next slice starts. Slice 15 was the big optimisation pass; the passes after Slices 16 to 19 also run the headless four-bot Short trip on both tracks and check the first download has not grown. Team for 16 on: Opus 5.6 lead and builders, Sonnet 5.6 for menial work, Haiku 5.5 testers who never edit. Copy this prompt into a build session, with the slice number filled in.

```
Read DONT-TOUCH.md, then QUALITY-PASSES.md, then the Slice N part of log.md and PLAYTEST.md. Run the quality pass for Slice N as QUALITY-PASSES.md describes. Branch quality-N from main. No new features.
```

## What every pass does
**Rules:** no new features; fix what the slice just added and anything it broke; commit after each item; resume from "Quality pass N progress" in `log.md`; same team as the slices (Sim owns `shared/`, Client owns `client/src/`, the Verifier only plays, measures and reports).

1. **Playtest notes first.** Every note in `PLAYTEST.md` since the last pass is a defect.
2. **Play it.** The verifier plays every mode the slice touched, start to finish, in two windows at 100 ms and 5% loss, and lists defects with steps, a picture and a severity.
3. **Feel.** Controls, camera, animation, sound and timing of everything the slice added. Ask: is it clear, is it fair, is it fun to do ten times?
4. **Looks.** The fixed screenshot set and frame sequences for every region and mode touched; compare with the last pass; fix anything worse.
5. **Speed and netcode.** Rerun Slice 11's stress test and the `?perf=1` drives; every number must be equal to or better than the last pass, or the cause is written in `log.md`. Check corrections at 150 ms and 3% loss.
6. **Keys and clarity.** No new key without removing one; every new action is named on screen; settings still save and load.
7. **Tests.** Every test suite passes one file at a time; the production build stays within budget.

## Gate
No "breaks the game" defects; the stress and performance numbers hold; the verifier plays every touched mode start to finish with no console errors.

## Finish
Update `log.md`, `decision.md`, `SETUP.md` and `PLAYTEST.md`. Push the branch, open a ready pull request into `main`, do not merge or deploy. End with plain text: what changed, what's still rough, five things to try, and a ready-to-paste deployment prompt.
