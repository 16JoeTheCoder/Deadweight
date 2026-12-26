# Deadweight truck modules (26 Dec 2026)
Eight upgrade modules as GLBs, source art for Slices 17 and 18 (not loaded by the game yet). Fire stacks stay out (top-tier flame thrower look only).

Viewer: `viewer/deadweight-truck.html`. Verdicts and play notes: `src/notes.js`.
Rebuild (Linux terminal, Node 22, npm: three esbuild playwright-core @sparticuz/chromium):
`node art/truck/src/build.mjs . node_modules` from the repo root (writes into `art/truck/`).

## Format, for whoever builds it
- `assets/<id>-{near,far}.glb`, origin at the mount point, game model metres before TRUCK_SCALE. X mirrored as `readGlb` expects. Load with `raw=true` (colours are display values). Uses KHR_mesh_quantization.
- `readGlb` returns mesh nodes flat and drops transforms, parents and extras: the loader needs to keep them for moving parts.
- Node extras: `state` = `t2` | `dmg` | `fx` (hidden by default); `anim` (demo motion); `link: {node, at}` = stretch this node from its pivot to a point riding on another node (rams, springs, harpoon line).
- New mount needed: GUNPOST at [0, 0.74, -1.55] (Thumper replaces the bed gun). Man-sling also takes the bed. Searchlight sits at x +0.45 to clear the cannon.
- Extends existing parts: harpoon (HARPOON), ram plow (PLOUGH), searchlight (LIGHTS), shock cage (CAGES), fire stacks (FLAMER). New: thumper, arm socket, man-sling.
- The existing weapons fire by themselves; crew-operated versions need new seat interactions, which is most of the build cost.

## Open
- Arm socket robot arm is a placeholder, not the game robot's arm mesh.
- No collision hulls, no sounds, no upgrade tier 3 look. Checked in software rendering only.
