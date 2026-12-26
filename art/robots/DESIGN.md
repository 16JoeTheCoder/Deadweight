# Deadweight: player robots (source art, 26 Dec 2026)

Made in the modelling session with Sculta and procedural code, to the same detail as the dead in `art/zombies/`. Source art, not in the game yet.

- `viewer/deadweight-crew.html`: open in a browser to look at the crew.
- `assets/robot-{near,mid,far}.glb`; `assets/report.json` (triangles per level).
- `src/`: rebuild with `node src/build.mjs && node src/build-viewer.mjs` in an Ubuntu/WSL terminal from `art/robots/`. Needs Node 22, `npm install` at the repo root and, once, `npm i --no-save esbuild` there (or point `DZ_MODULES` at another `node_modules/`). `REPO` defaults to this repo's root.
- Worst case per robot: 22.8k near, 9.4k mid, 1.9k far triangles (today's body is about 16k). Far meets the budget; near is over.
- Each GLB: mesh `body` (ranges in LimbBit order, plates included), `face0..2`, `kit0..3`; rigid on the game's unchanged skeleton, so the game's clips play as they are.

## Not drop-in: what the game needs first
1. `client/src/looks.ts` replaced by `src/dress.js` colouring (it matches the old tan colours).
2. A finish shader reading COLOR_0.a as material code*16+wear, with `hasVertexAlpha=false`.
3. Face spliced into the HEAD range and kit into its limb range at load, one run per limb.
4. `numbers()` X mirrored, because `readGlb` mirrors the model.
5. Gear and launcher positions checked against the new forearm and back.

Never run in the game; checked from stills in software rendering only.
