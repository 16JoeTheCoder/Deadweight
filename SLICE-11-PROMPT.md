# Deadweight Slice 11: stress test, and nobody sits out

Read `DONT-TOUCH.md` first (never edit or delete it), then `PLAYTEST.md`, the Slice 10 part of `log.md`, `decision.md`, `MAPS.md` and `art/robots/DESIGN.md`. Where they and this prompt differ, this prompt wins. Do not read older slice prompts, `HANDOFF.md`, `PLAN.md` or `SLICE-7-8-IDEAS.md`.

**Requires Slice 10.** Branch `slice-11` from `main` if Slice 10 is merged, otherwise from `slice-10`.

## What this slice adds (agreed with Josef, 26 Dec 2026)
1. **A stress and performance checkpoint** before more content goes in: the worst fight on the real server and on a weak PC, with numbers.
2. **Nobody sits out:** only losing the truck ends a run. A robot that goes down flies home as a head, rides the dashboard, and is rebuilt from junk.
3. **The new robots** from `art/robots/` in the game.
4. **Deadweight awards** at the end of every run, and robots that talk for players (there is no voice chat, on purpose).

## Who you are
Lead engineer for a browser co-op horde shooter. One long pass in four stages; commit after each item; tag `s11-stage1` .. `s11-stage4`. **Resuming:** if `slice-11` exists, check it out, read "Slice 11 progress" in `log.md` and continue from the first unfinished item; update it after every item. Do not stop to ask; list open questions at the end. Lean code.

## Team
As Slice 10: you alone commit; **Sim** (Opus 5.6 Medium) owns `shared/`; **Client** (Sonnet 5.6 Medium) owns `client/src/`; **Verifier** (Haiku 5.5) never edits, plays every gate in real Chromium with two windows, records frame sequences, measures, reports defects with steps.

## Keep
Everything in Slice 10's "Keep", including its single X priority. New X actions go in that list as: get in or out, repair or overclock job, rebuild a head at a cradle, take a core, wake, lend or carry, throw (X again while carrying), plug a head into a socket, feed, swap seats. Slice 12 puts fit a part after rebuild and dock onto a mount after carry. Typed messages open from the ping wheel, not a key. **Keys:** no new key without removing one. No new `Move` value.

## Stage 1: stress and performance checkpoint (a gate for everything after)
1. **Server stress test** (`server/test/stress`): a bot-only Dead Road room with 6 bots, 2 trucks, 60 zombies, 3 piles, an abomination and chunk building, run for 20 minutes. Record tick p50/p99/max, process `rss` with 1, 2, 3 and 4 rooms (the step is the cost of one room), plus each room worker's own `heapUsed` and `arrayBuffers` sent up from the worker; check that 4 × the worker heap cap fits under `MemoryMax`, and bytes out per player. Then 2, 3 and 4 rooms at once. Write the table into `log.md` and `SETUP.md`.
2. **On the real box.** `SETUP.md` gets a one-command run of the stress test on the Lighthouse machine (2 cores, 2 GB, shared with Josef's other games). Josef runs it; until then use the desktop numbers and say so.
3. **Admission instead of a fixed `ROOMS`.** The server opens a new room only while it has headroom: CPU under about 70% and at least 300 MB available, read from the cgroup (`memory.current` against `MemoryMax`) or `MemAvailable` in `/proc/meminfo`, never `os.freemem`. Add `CPUQuota` or `CPUWeight` beside the existing `MemoryMax` in the systemd unit, so Deadweight and Josef's other games can't starve each other. A refused room gets a clear message.
4. **Spread chunk building** into fixed slices per tick, so a new stretch of road never spikes a tick (a leg build costs about 100 ms today).
5. **Zombie thinking by rule.** Positions and the rewind history update every tick (Slice 9's replay and lag-compensation tests must still pass); only decisions and paths run less often, chosen by a fixed rotation of zombie id and tick, never by load. Pins and clinging stay every tick. Measure before and after; keep it only if it saves at least 20% of zombie time.
6. **Client worst case.** A fixed `?perf=1` drive through the biggest fight on High (RTX 3060) and Low (a recent laptop with integrated graphics, run by Josef or the verifier): frame times, draw calls, triangles, heap, texture count. Low also gets a cap of about 600k triangles on screen; on Low the mid model is the near one and the near distance is about 8 m.

Gate 1: the tables exist; the server holds at least 2 Dead Road rooms on the desktop within a 4 ms p99 tick; High holds 60 fps and Low 30 fps in the worst fight, or the shortfall is written down with the cause. Nothing after this stage may make these numbers worse without saying so in `log.md`.

## Stage 2: nobody sits out
7. **The rule.** Only losing the last truck ends a run (with two, the crew piles into the other, as in Slice 8); the squad restarts at the last checkpoint (before the first, from the start). A restart brings every robot back whole and resets the rebuild cost; the save stays at version 5 in this slice.
8. **The head pod.** When a robot is down (out of fluid or battery, torso destroyed, torn apart by a pile), a 1.5 s beeping countdown, then the head blows out in a small rocket pod: a server projectile like the returning-limb arcs, computed in the truck's own frame so it lands in the bed although the truck moves (about 75 m in a 3 s flight); smoke, spin, a crunch into a pod cradle. While it flies the player is `Move.CARRIED` by a reserved carrier id. Over about 150 m it flies in two hops; without a truck it lands beside the nearest teammate. If a zombie already holds the head (Slice 9), no pod: the squad recovers it from the nest. A teammate within 3 m of the landing catches it automatically (no key); a caught pod gets one good part free.
9. **The ultimate stays with the head** (overrides Slice 10's "core drops with the torso").
10. **Head on the dashboard.** The cradle is a reserved seat (`Move.SEAT`, seat indices 7 to 12, one per robot, head-only mask; index 6 is kept for Slice 12's roof seat; if Slice 8's seat byte gives the seat index fewer than 4 bits, widen it to 4, with the truck in the top bit), so it rides the truck through the seat code. The head can look, ping, speak, honk and call out streams; if every robot is a head, a head can steer, badly (the wheel jerks, the horn fires by itself).
11. **The rebuild.** In a fight: a teammate holds X on the cradle for 3 s and the best parts in the scrap bin fit themselves. At a stop: the full repair screen (Slice 7's 3D squad screen): head on a stand, six slots, drag parts, weld sparks. If nobody rebuilds you within about 20 s, the cradle's auto-welder does a free junk rebuild, so a squad of heads never stalls. Each rebuild costs squad scrap, rising each time in a run (10, 15, 20 ...); with no scrap it's all junk. Each down raises the director's intensity for a while.
12. **Junk parts** (side effect, sometimes a lucky effect). Side effects that change movement or aim run in the shared predicted code from the part id (aim shake seeded from the tick); lucky effects are rolled by the server only, with no predicted marker. Pipe arm (slower, kicks / sometimes ricochets), microwave chest (hums, draws the dead / sometimes stuns within 4 m), fence-post leg (hop / big jumps), car-door arm (no aiming down sights / blocks bites from the front), washing-machine torso (shaky aim / spins pinning zombies off), loudspeaker voice box (only honks / the honk staggers runners), bicycle-wheel leg (can't stop quickly / fast downhill), toaster head plate (pops toast when hit / a hit sometimes does nothing).
13. **Getting better.** Junk never heals by itself (limbs are the economy): swap it for your own limbs picked up, parts from a garage or a teammate's spare, or a mechanic's repair job turning junk into a real part. Abomination parts (a Trawler jaw arm, a Yoke spine) are stronger than normal until the next checkpoint, kept rare.
14. **Two heads, one body.** With no scrap, a head can plug into a teammate's spare shoulder socket and aim that robot's off-hand gun.
15. **Throw your friend.** Press the carry key again to throw a carried teammate or head up to about 15 m (a server impulse on a known tick, reusing the fling).

Gate 2: in two windows at 100 ms and 5% loss: a pod lands in a moving truck; a squad of heads gets auto-welded; junk side effects predict with no corrections; the ultimate survives a down.

## Stage 3: the new robots
16. Bring in `art/robots/` per its `DESIGN.md` "Not drop-in" list (looks, finish shader, face and kit splicing, mirrored numbers, gear and launcher positions), as trimmed copies in `client/public/assets/body/`. Three detail levels with about 10% hysteresis at each switch and a dithered fade. Gate 1's numbers must still hold.

## Stage 4: awards and talking robots
17. **Awards.** Each player gets one award at the end of every run from about 30 computed from real stats. Funny: Did Nothing, Horn Abuser, Most Rebuilt, Pod Pilot, Worst Driver, Bait, Hoarder, Overclock Addict. Proud: Saviour, Question Genius, Best Driver, Pile Breaker, Giant Slayer. Shown as cards with a "save card" button. Clips come in Slice 14.
18. **Talking robots.** Every ping is spoken by your robot in its own voice ("Trawler, left!"); robots call out what they see first; each robot frame has a personality; junk voice boxes honk. Emotes share the ping wheel (no new key). Voice lines generated at build time with an open-source text-to-speech model whose licence allows it (record each voice's licence in `decision.md`), then a robot filter. Short typed messages exist but are off by default.

## Budgets
Gate 1's numbers, kept. Packets under 1,200 bytes; under 25 KB/s per player.

## Tests (Node)
Pod arc lands in a moving truck frame; auto-weld after 20 s; rebuild costs and junk effects deterministic on replay; the core stays with the head; admission refuses a room when headroom is low; zombie think rotation keeps replay identical.

## Finish
Update `log.md`, `decision.md` and `SETUP.md` (agentic deployment for Cloudflare and Firebase, plus the Lighthouse room server and the stress test). Push `slice-11`, open a ready pull request, do not merge or deploy. End with plain text: what is new, the controls, five things to try first, and a ready-to-paste deployment prompt.
