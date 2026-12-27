# Maps: what is left to make better

## Priority (Slice 16): Dense Surroundings with Sculta 3D (High-FPS Budget)
After the Slice 15 + post-Slice 15 optimization passes (`084373f`), the client comfortably holds max FPS, giving substantial GPU/CPU headroom to cure empty surroundings. Full build spec is in `SLICE-16-PROMPT.md` (Stage 4):
- **Workflow**: Spawn parallel **Neon 4 High** (`Gemini Neon (High)`) builder agents using **Sculta 3D** (`sculta_eval`, `sculta_inspect`, `sculta_export`, `tools/sculta/`) to craft modular, vertex-coloured environment props and merge/thin-instance them into `client/src/scenery-things.ts`, `client/src/ground.ts`, and `shared/gen/roadside.ts` so High stays 60+ fps and Low scales density gracefully.
- **Highway & roadside dressing**: billboards, overhead highway gantries, rusted guardrails, sagging power pylons & utility poles, concrete barriers, roadside shacks, bus stops, streetlamps, wrecked cars/vans/semi-trailers, and debris clusters along empty stretches.
- **City pit-stop set pieces**:
  - **Gas Stations**: overhead canopy, fuel islands & pumps, convenience store shell, signage, oil drums, tire stacks, and refuel interaction zones.
  - **Power Stations / Substations**: transformer banks, ceramic insulators, floodlight towers, fenced yard, battery charging bays, and the **heavy two-person co-op battery prop** (dual side handles).
- **Biome density**: Desert mesas, layered boulders, scrub clusters, dead palms, water towers, pumpjacks, silos; Europe pine/dead-oak groves, stone walls, bus shelters, industrial chimneys, rail crossings, containers, and ruined facades.

---

Sorted by what a player would notice most. Cost is rough: S under an hour, M half a day, L a day or more. The picture is made in `client/src/scenery*.ts` from the finished brushes; `shared/gen/` only says what each brush stands for (`Kit.tag`).

## Seen in every match
1. **Soldiers and guns against the new world** (M, `player.ts`): they are flat shaded beside textured walls. Give them the surface textures or at least the cloth and metal bumps.
2. **Rock seen from above** (M, `scenery-houses.ts` `cliff`): flat tops and right angles still show the boxes. Merge touching boxes into one skin, slope the outer shelves.
3. **Light cone of the drone** (S, not in the scenery files): hard straight edges against the sky. Fade it by angle and depth.
4. **Rooms** (M, `scenery-houses.ts` `indoors`): larger ones are still bare. Beds, shelves and stoves need colliders, so they start in `shared/gen/props.ts`.
5. **Fronts of tall act 2 buildings** (M, `front`, `blind`): the same windows on each floor. Ground floor shops with roller shutters, stairwells, broken corners.
6. **Ground close to the feet** (M, `scenery-material.ts`): one sand and one dirt. A third layer, and real holes in the road with a rim.

## Seen often
7. **Rain** (M, `scenery-material.ts`): darker, glossy ground, puddles from the stain map, drops on the water. Today only sky, haze and light change.
8. **Vehicles** (M, `scenery-things.ts`): inside of cabs, bullet holes, doors that stand open, a bus and a pick-up. Wheels could use more sides close by.
9. **The final base** (M, `shared/gen/town.ts` + `scenery-things.ts`): the least dressed place. Markings on the slab, aerials, a fuel point, stacked supplies.
10. **Palms and dead trees** (S, `scenery-things.ts`): three shapes instead of one, dry skirts under the crown, fallen leaves.
11. **Hills on the horizon** (S, `scenery-land.ts` `horizon`): flat silhouettes. Two shades of rock and gullies.
12. **Broken concrete** (S, `jagged`): a bent rod mat and hanging lumps where a slab ends.

## Seen by those who look
13. **More small stories** (S each, `scenery-land.ts` `TALES`): add a function to the list, it is used at once. Up to 26 a leg are placed.
14. **Things that move** (S, `scenery-material.ts`): fans, a loose shutter, swinging lamps, birds. Only cloth, leaves, fire, smoke and dust move now.
15. **Reflections in glass** (S): the sky only; add a blurred picture of the street.
16. **Signs** (S, `sign`): more shapes without words.

## Cost
17. **Round tanks and wrecks** (S, `shared/gen/props.ts`): the outline of a round tank is off by up to 20 cm at eight places; rotated solid boxes would close that.
18. **Streaming in chunks** (M, `scenery.ts`): `build` works on one list of brushes around any origin, but the light in the air, the road map and `air` in `scenery-material.ts` describe one level at a time. With 128 m pieces each needs its own, picked per mesh.
19. **Build time** (M): about 0.6 to 0.75 s on a desktop in one go. Move the numbers into a worker, or build a chunk per frame.
20. **Download** (S, `tools/textures.mjs`): the bump textures are two thirds of 25 MB. A stronger `rdoQualityLevel` or 512 for cloth, sheet and paint saves about 6 MB.
21. **Thin instances** (M): repeats are merged into the chunks; instances would save memory, not draws.
