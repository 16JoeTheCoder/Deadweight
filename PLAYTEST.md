# Playtests

Newest first. Copy the block, fill in what you remember, leave the rest empty. Every slice starts by reading this. First names or nicknames only.

Before playing, everybody opens the game once with `?perf=1` behind the address and sends the line it shows.

## 2026-12-27, Quality pass 17, by script
- **Found & fixed:** riders on a slow line saw the truck leap up to 1.5 m; a machine crew that ran dry stood still for good; the use prompt showed through an open wheel.
- **Josef:** wants way more buildings, environments and things to meet on the road. Built next, before Slice 18.

## 2026-12-26, Quality pass 16, by script
- **Found & fixed:** the truck leapt up to 1.4 m ahead for whoever took the wheel while it rolled; the desert heat rule never did anything.
- **Josef:** the road still feels too empty; more buildings and more types, good models. First thing in Slice 17 (`SLICE-17-PROMPT.md`, Stage 0).

## 2026-12-26, Quality pass 12 (Slice 12 audit)
- **Found & fixed**: `syncGarage()` used raw numeric indices and allocated per frame (switched to reused `Float32Array(TRUCK_SIZE)` with `T.*`); added missing `'Roof platform'` name to `SEAT_NAMES`; exposed starting-leg selector in menu when legs are unlocked.
- **150 ms / 3% loss sync check**: 8-upgrade truck + roof platform rider ran 30 s with 0 corrections on both windows and 8/8 parts synced.

## 2026-12-26, Quality pass 11 (Slice 11 audit)
- **Found & fixed (`client/src/soldier.ts`)**: Robot 3-LOD dithered fade failed to re-enable the outgoing `ghost` mesh on the second and later LOD transitions (causing visible pop/hollow fade), and left stale ghosts if a robot went off-screen mid-fade. Fixed cleanly.
- **150 ms / 3% loss sync check**: Dead Road head pod flight -> cradle -> junk auto-weld -> moving exit -> 4-part junk movement produced 0 corrections for the riding driver and 0 corrections during junk-part walking.

## 2026-12-26, Two-window sync & passenger exit fix (quality pass A)
- **Root cause found for passenger corrections climbing (33 -> 955 in Open Road; 5 -> 94 in Long Haul):** `fleet.leave()` exited moving rear/gunner seats directly behind the tailgate at `pose(0)`, where the next tick's `pose(rewind)` placed the rewound truck hull over the player, trapping them in `Move.AIR` with continuous unstick corrections; roof fallback (`y = 1.3`) also sat inside the cab roof collider (`1.32`); zombie drag-out pinned players while airborne; and boarding an empty raider truck stalled crew bots because it remained in `enemyTrucks`.
- **Fixed:** moving exits clear side doors first (`±1.7 * TRUCK_SCALE`), rear exit widened (`-3.7 * TRUCK_SCALE`), roof fallback lifted above cab roof (`1.88 * TRUCK_SCALE - TRUCK.stand`), zombie drag-out grounds pinned players, and hijacked empty raider trucks promote to `friendlyIds`. Regression test added in `shared/test/fleet.test.ts` (passenger corrections after moving exit at 100 ms / 5% loss: 48 -> 1).

## 2026-12-26, Gate 1 by script (quality pass A)
Orbital Strike and Arc Blast with 24 of the dead, seen from the side at 1920×1080: aim or wind-up, hit, aftermath, 4 s after.
- `art/playtest/orbital-strike.jpg`: the ring is painted on the ground (aim), four thin beams close on it (last 0.4 s), the column falls with a wall of dust (0.1 s after the hit), glowing cracked ground with smoke stays (4 s).
- `art/playtest/arc-blast.jpg`: light gathers in the shooter's chest and a thin line shows the path (wind-up), a 60 m beam with arcs (0.1 s), a burning trench with the dead thrown aside (0.8 s), bodies lying along a black scar (4 s).
- **Two windows at 100 ms and 5% loss:** the shooter and a second player on foot saw the wind-up, the hit and the scar of both strikes at the same moment. No console errors.
- **Felt bad, fixed:** the shooter of Arc Blast was blinded by their own beam for half a second; it now starts 3.5 m ahead of them.

## <date>, <who played>
- **Mode and length:**
- **Machines and lines:** (the `?perf=1` lines; round trip from the `H` readout)
- **Where each run ended, and why:**

| Truck | Place just done | Heat | Fuel | Scrap | Bodies left |
|---|---|---|---|---|---|
| 1 | | | | | |
| 2 | | | | | |
| 3 | | | | | |

- **Felt bad:** (what happened, where, how often)
- **Felt good:**
- **Bugs:** (what you did, what you saw, a picture if there is one)
- **Wished for:**
