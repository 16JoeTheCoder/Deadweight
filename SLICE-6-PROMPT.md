# Deadweight Slice 6: friends and shipping

Read `DONT-TOUCH.md` first (never edit or delete it), then the last two sections of `log.md` and `decision.md`. Where they and this prompt differ, this prompt wins. Do **not** read `HANDOFF.md`, `PLAN.md` or the Slice 2 and 3 prompts.

**Requires Slice 5.** Branch `slice-6` from `main` if Slice 5 is merged, otherwise from `slice-5`.

## Who you are
Lead engineer for browser netcode and shipping. One pass in four stages; commit after each numbered item; tag `s6-stage1` .. `s6-stage4`. Lean code. Stop at the last working item if you cannot finish, and say what is left. **Resuming:** if branch `slice-6` exists, check it out, read "Slice 6 progress" in `log.md` and continue from the next unfinished item; update that section after every item.

## Team
You alone commit. **Net** (Opus 5.6 Medium): worker host, transports, signalling, lobby protocol. **Client** (Sonnet 5.6 Medium): lobby UI, settings, art, audio and performance pass. **Verifier** (Haiku 5.5): never edits; at each gate runs tests, typecheck and build, plays in real Chromium (two tabs, and two browser profiles over WebRTC on this machine), measures, reports defects with steps.

## Read first
`shared/net.ts` (the `Transport` interface, `ServerHost`, `ClientSession`, `Loopback`), `shared/world.ts`, `client/src/game.ts`, `client/src/main.ts`, `client/src/menu.ts`, `SETUP.md`.

## What already works (do not rewrite it)
Commands in, state out; prediction and reconciliation; lag compensation up to 200 ms; events repeated until confirmed; own state sent whole so loss never corrupts it. It was built to survive packet loss, so game traffic goes on an **unreliable, unordered** channel. A real transport only has to implement `Transport`.

## Stage 1: the host leaves the render loop
1. **Server in a Web Worker** was moved into Slice 4 stage 1. Check it is there and holds with friends: with friends connected the menu never pauses the host (solo pause still does), and a hidden host tab keeps ticking. If Slice 4 did not finish it, build it now as Slice 4 item 1b describes.
2. **Malformed packets never crash the host.** Readers in `net.ts` trust lengths; check bounds and drop bad packets. Fuzz test: random bytes never throw.

Gate 1: solo plays the same as before; the host keeps ticking with its tab hidden for 60 s; budgets unchanged.

## Stage 2: two tabs and a lobby
3. **BroadcastChannel transport** so two tabs on one PC play together.
4. **Lobby and session:** host or join; a display name stored locally; ready checks; mode and seed choice; squad bots fill empty slots up to 5. Join mid-run at the truck, or mid-leg as a carried head waiting for a rebuild. A player who leaves becomes a bot; rejoining with the same slot token takes the robot back (both through Slice 4's `ServerHost.possess`).
5. **Reliable control traffic** (lobby, loadouts, run saves) separated from game traffic.

Gate 2: verifier plays a full leg with two tabs, one leaving and rejoining.

## Stage 3: friends over the internet
6. **Signalling:** a small Cloudflare Worker with a Durable Object in `signal/` that only relays connection offers and candidates: 6-character join codes, 30-minute expiry, rate limits, no game data and no accounts. Remove the Colyseus template in `server/` (it was never used).
7. **WebRTC data channels**, star layout to the host: `game` with `ordered: false, maxRetransmits: 0` for commands and snapshots; `ctl` reliable and ordered for the rest. Public STUN servers. TURN is an optional setting for strict networks, **off by default**; if a paid relay is ever used, Josef decides, and SETUP documents it.
8. **Packets under 1,200 bytes.** Slice 4 added snapshot priority; check it holds with 5 players, and with more events split rather than grow.
9. **Host ends:** the run ends if the host leaves; at every truck visit the run save goes to every player, so anyone can host the resume.

Gate 3: verifier connects two browser profiles over WebRTC on this machine with `?net` style fake latency added in the transport (150 ms, 3% loss, 30 ms jitter) and plays a leg. Josef's real two-machine test: write the steps in `SETUP.md`.

## Stage 4: ship
10. **Weak laptop pass:** verifier plays with Chrome CPU throttling at 4x and the Low preset; fix the worst offenders until a leg holds 30 fps.
11. **Art and light, cheap:** vertex-colour ambient occlusion on blocks, sky gradient and distance fog per biome and weather, consistent materials. No new heavy assets.
12. **Audio mix:** levels, distance falloff, radio barks readable over gunfire.
13. **Download under 30 MB**, loading screen with progress.
14. **Deploy:** static client and the signalling Worker on Cloudflare (Firebase static hosting also covered in `SETUP.md`); no accounts, no tracking.

## Tests (Node)
Five clients at 150 ms, 3% loss, 30 ms jitter with 24 bodies fighting: corrections logged, under 20 KB/s down per client, host upload logged (expect about 100 KB/s for 4 friends); join, leave and rejoin; mid-run join as a head; fuzzed packets; worker clock drift under 1 tick per minute; packet size never over 1,200 bytes.

## Budgets
As Slice 5, plus: host CPU (render and worker together) under 12 ms median with 5 players and 24 bodies on the RTX 3060.

## Finish
Update `decision.md`, `log.md` and `SETUP.md` (agentic deployment for Cloudflare, including the Worker and its Durable Object binding, and Firebase). Push `slice-6`, open a PR and stop: never wait for the merge. If push or PR fails, give exact commands and say which window to run them in. End with, in plain text: the context and a ready-to-paste deployment agent prompt (static site plus signalling Worker); how to host and join with friends; five things for Josef to try.
