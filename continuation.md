# Continuation: Slice 8, the truck

Written 2026-12-26 so that a new session can go on at once. Read this file, then `DONT-TOUCH.md`, then only the item you are working on in `SLICE-8-PROMPT.md` (the prompt **and its three amendments at the end**; the later one wins). Do not re-read the code base: the map below says where things are.

Paste to start: *"Read continuation.md and go on with Slice 8 from 'Do next', item 1. No cold start, no recap."*

## Where it stands
- Branch `slice-8`, cut from `slice-7`. Local commits only, **not pushed**. Slice 7 is finished: PR https://github.com/16JoeTheCoder/Deadweight/pull/10, open; do not merge or deploy it.
- No tags set yet. `s8-stage1` to `s8-stage6` each follow a passed gate.
- Works, seen in a browser: `?mode=open&road=7` gives an endless road with poles, hills and scrub; X gets in; W starts and drives; 72 km/h, 60 fps, 93 draws, about 3 ms CPU, no truck corrections; cockpit with working dials, needles, dash screen, hands on the wheel, body in the seat; chase camera.
- Written but **never seen or tested on screen**: passenger, gunner and bed seats; shooting from them; lever hand and pedal feet; reverse; the frame move every 1,024 m on the client (`Game.shift`); going back from the open road to another mode; engine and tyre sounds; dust, smoke, fire; night; Low graphics; two windows.
- Checks: typecheck clean. `truck`, `fleet`, `open`, `driving`, `land` tests: 30 pass, 0 fail, on the final state. The full shared suite last ran just before the client wiring: 200 pass, 3 fail, all three timing tests under load; they pass when run alone. **The full suites have not run since `rideOf`, `net.ts`, `pose.ts` changed.** The server suite has not run since the open mode came in.

## Do next, in this order
1. **Run all suites** (commands below). Expect `net` and `nav` timing tests to need a quiet machine.
2. **Check the hip fix everywhere.** `client/src/pose.ts`: the rig is Z-up, so every `pose.pelvis[1] -= x` in the game used to push hips back instead of down. `pelvis` is now model space (right, up, ahead). This changes landing dips, ducking behind low cover, crawling, the menu line-up idles (`sit`, `lean` in `client/src/idles.ts`) and one-legged hopping. Look at each; fix numbers that were tuned to the old fault.
3. **Prompts in the truck.** "Hold: mend clutch" shows all the time, because any wear above 0 counts. In `shared/fleet.ts` `choices()` (line 443; two loops test `this.state(...) > 0`) offer a part only above about 0.12, but keep the current part down to 0 while it is being mended (`use()`, line 477, compares choices every 6 ticks). Then in `client/src/game.ts` `truckOffer()` (line 1016) and `drawHud`: in a seat, show the prompt low on the screen and fade it after about 4 s without change; `.ask` is in `client/src/style.css` line 207.
4. **HUD for the driver**: hide crosshair and ammo; show a small gear, km/h, fuel and trouble block there instead. `client/src/hud.ts` `update()`, called at the end of `drawHud`. Few words, own icons.
5. **Rock texture repeats** on far dunes (visible grid). `client/src/scenery-material.ts`, in `WORLD`, the `if(k>.01)` line under `if(open)`: layer 13 is sampled once at `vTuv*.8`. Mix in a second, rotated and larger sample, and fade the detail with distance.
6. **Settings page**: driving keys are not shown. `client/src/menu.ts` `settings()` (line 405) and `caught()`: add a "Driving" list with `DRIVE_LIST`, `DRIVE_KEYS`, `settings.drive`, `bindDrive()` (all exist), and a toggle for `settings.autoGears`. Add the open road to the mode cards (`PRACTICE`, line 21, or the Road card).
7. **Look at every seat** in first and third person, with screenshots: `seats` order is driver, passenger, gunner, left, right, rear. Body placing is in `client/src/soldier.ts`, `sitDown`, `feet`, `seat`, `grab` (lines 676 to 703). Check the bullet and muzzle line up for the gunner.
8. Drive over 2 km in the browser and watch the frame move; then `?net=100,5`.
9. Mirrors are blank grey: rear mirror picture on High only (stage 3). The gap beside the passenger's footwell shows sand through the floor edge (`client/src/pickup.ts`).
10. Commit, add items to "Slice 8 progress" in `log.md` (line 295), then the rest below.

### Rest of the slice
- **Stage 1**: walking maps per stop with an offset on frame moves (`Nav`, `Mind`, `Squad` listen on `World.onShift`); memory per room measured and a room limit set; far drawing (`MAPS.md` no. 18). Gate 1 includes 30 km by vehicle and two windows with the same chunks.
- **Stage 2**: bots as drivers and riders (`gearFor()` in `shared/driving.ts` is ready for them); crash, seat and engine sounds. Gate 2: two windows drive and shoot from seats, with frame captures.
- **Stage 3**: finish the cockpit; mirror; glass cracks and holes; under 30k triangles near (29,478 now) and under 3k far; leaks; dents and a crumple cage on the client (about 200 points, 800 beams, 0.3 s then asleep, coarser on Low); panels that tear off; arm-in-engine trick; scrap price through `fleet.pay`; losing the truck.
- **Stage 4**: road network with forks and detours, towns from the legs along the road, stops, paper map on `M`, checkpoints with save version 3 (from 1 and 2), dents saved, trips of 30 and 60 minutes, home base finale.
- **Stage 5**: enemy vehicles, roadblocks, pursuit by heat. **Stage 6**: balance (about half of loud short trips get home with bots), full playthrough by a verifier.
- One truck for 1 to 4 players, two for 5 or 6, with a test option that forces two (`?trucks=2` works alone).
- **Not measured yet**: packet size with trucks, six vehicles, memory per room, chunk build time with props.
- **Finish**: `log.md`, `decision.md`, `SETUP.md`; push `slice-8`; open a ready PR, no merge, no deploy; closing report for Slices 7 and 8 (what is new, controls, five things to try, deployment prompt, open questions; mention that sweeps on foot include trucks at the same view tick). Then `SLICE-9-PROMPT.md` and `SLICE-10-PROMPT.md`.

Budgets: vehicles under 0.6 ms a tick with six, whole tick under 4 ms, packets under 1,200 bytes, under 20 KB/s per client, crumple under 2 ms a frame, main thread under 8 ms median on High, download under 40 MB. About 30% may be added while building; optimise at the end.

## Map of the new code
| File | What it is |
|---|---|
| `shared/truck.ts` | The machine: `TRUCK`, state slots `T`, wheels `TW`/`W0`/`WN`, `stepTruck` (240 Hz), `Gear`, `PLACES` (seats), `BEHIND` (gunner stands 0.66 m behind the mount), `rideOf(state, axes, seat, out, yaw)`, `MODEL_Y`/`MODEL_Z` (model to physics), `HANG` |
| `shared/fleet.ts` | Server side: seats, damage, mending, dents, `choices`, `use`, `enter`, `leave`, `swap`, lag history |
| `shared/driving.ts` | Driver's key table, `Hands` (keys to pedals and gear), `gearFor` |
| `shared/net.ts` from line 787 | Client side: `trucks: TruckView[]`, `own`, `driving`, `truck`, `carry()`, `onShift`; `TRUCK_POSE` gives offsets in `now` |
| `shared/open.ts`, `stream.ts`, `land.ts`, `frame.ts` | The open mode, chunks coming and going, the ground collider, `CHUNK` and `REBASE` (1024) |
| `shared/gen/highway.ts`, `gen/roadside.ts` | Road and hills from a seed; poles, stones, trees, wrecks |
| `client/src/trucks.ts` | Every truck on screen: wheels, needles, levers, gun, smoke, sound, `riding(view)`, `muzzle()` |
| `client/src/dash.ts` | Dials, shift lights, lamps, dash screen (`Reading`) |
| `client/src/pickup.ts` | The model; parts by name (`steering`, `stick`, `handbrake`, `gas`, `brake`, `clutch`, `gun`, doors, panes); `GUN_Y`, `WHEEL_Z` |
| `client/src/ground.ts` | Ground, props, wires, scrub, hills of the open road |
| `client/src/game.ts` | `start` 232, `shift` 287, `turnWith` 495, `seatCamera` 507, events `SEAT`/`CRASH`/`GLASS`/`BROKE` from 953, `truckOffer` 1016 |
| `client/src/audio.ts` `motor()` | Engine, load, tyre and skid loops, made from numbers |
| Tests | `shared/test/truck`, `fleet`, `open`, `driving`, `land` |

`offer` in `PlayerState`: low 16 bits are what a tap does, high 16 what a hold does; each is `Use` in 4 bits, then an id from bit 4.
Offers and seats: `s.seat` is 0 for none, else `seatOf(truck, place)`; read it with `truckOf` and `placeOf`.

## Commands
Typecheck (never `npx tsc`; it does not cover `shared/test`):
```bash
npm run -s typecheck
```
Shared tests, then the timing tests on their own:
```bash
node --test $(ls shared/test/*.test.ts | grep -v "net.test\|nav.test")
```
```bash
node --test --test-concurrency=1 shared/test/net.test.ts shared/test/nav.test.ts
```
Server tests:
```bash
npm run test:server
```
Page for tests, on a port of its own (5173 is Josef's; leave it):
```bash
cd client && npx vite --port 5199 --strictPort
```
Seven pictures of getting in and driving, `c1.png` to `c7.png`, in about 15 s (one 502 line is the missing room server, harmless):
```bash
node tools/cab.mjs /tmp 5199
```
In the page, `__DW__` has `input`, `look`, `orbit(yaw, pitch, distance)`, `third`, `pause`, `step`, `teleport`, `perf`; `__DW__.game.session` is the client session. URL options: `mode=open`, `road=<seed>`, `trucks=<n>`, `net=<ms>,<loss>`.

## Traps already paid for
- Front faces run clockwise seen from outside. `Forge` takes an `out` direction; `Shape.tri` (scenery) takes counter-clockwise.
- An emissive texture is **added** to `emissiveColor`: keep the colour black and dim with `texture.level`.
- The gunner's place depends on yaw, so every `rideOf` call needs the rider's yaw.
- `s.cam` is 0 in a seat; the driver's chase camera is only in `seatCamera`.
- `newCmd` comes from `shared/world.ts`. `Move`, `Ev`, `Op`, `LimbBit` and the parts table only grow at the end; `Use` is full.
- The computer restarts now and then and empties the scratch folder: commit after every item.
- Playwright is global: see the top of `tools/cab.mjs`. Wait about 700 ms after a change before a picture.

## Rules in force
- `DONT-TOUCH.md` is Josef's: read, never edit. Prompt files: append only. Do not read `HANDOFF.md`, `PLAN.md`, Slice 2 to 6 prompts, `SLICE-7-8-IDEAS.md`.
- Only the lead commits, after each item; end messages with the co-author line. Do not stop to ask; list open questions at the end.
- Game rules live in `shared/`, 60 Hz, seeded, no allocations per tick, no engine trig in `shared/gen/`. Fighters act only through `Cmd`. Never bind Ctrl. No outside downloads at run time, CC0 assets only, no real groups or brands.
- Never `git clean`; leave the raw asset folders and the worktrees `agent-ac4343ab0910bc570` and `agent-af797563ce3383299` alone.
- Josef wants: the truck to the highest bar (cockpit, gauges, damage, suspension), few words and own icons on screen, Haiku 5.5 for exact play tests, Sonnet 5.6 for harder ones, at most one other Opus.
