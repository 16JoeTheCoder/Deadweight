# Deadweight Slice 13: two tracks and a world worth driving through

Read `DONT-TOUCH.md` first (never edit or delete it), then `PLAYTEST.md`, `MAPS.md`, the Slice 12 part of `log.md` and `decision.md`. Where they and this prompt differ, this prompt wins. Do not read older slice prompts, `HANDOFF.md`, `PLAN.md` or `SLICE-7-8-IDEAS.md`.

**Requires Slice 12.** Branch `slice-13` from `main` if Slice 12 is merged, otherwise from `slice-12`.

## Why this slice matters
Josef: the map makes or breaks the game. Two tracks run home on the same game underneath: the **Desert track** (a fictional desert country with a 2000s war look) and the **Europe track** (a fictional war-torn eastern Europe: an exclusion zone, Cold War ruins, old World War II defences). The world stays a streamed band along the road (Slice 8), but it must feel open: you see landmarks kilometres away, choose routes, and find places worth a detour.

## Who you are, Team, Keep
As Slice 12 (stages `s13-stage1` .. `s13-stage5`; resume from "Slice 13 progress" in `log.md`). Slice 11's Gate 1 numbers must still hold. Slice 7's map quality bars apply to everything: CC0 textures (Poly Haven, ambientCG) at 1K as KTX2, triplanar where it helps, bevels, at least 5 kit pieces per building, ground never flat, no identical building within 150 m, a landmark per town, lighting per place and time, the fixed screenshot set. Fix `MAPS.md` items as you touch their files.

## Content rules (never)
Both countries are fictional. No real flags, insignia, groups, religious symbols or buildings, and no readable real script anywhere (an invented glyph set for signs).
- **Desert:** no mosques, minarets or crescent domes as landmarks or in the skyline; no real camouflage patterns or vehicle markings; the dead wear work or ordinary clothes, never religious or ethnic garments.
- **Europe:** no readable Cyrillic, red stars, hammer and sickle or eagles; no World War II army markings of any kind (bunkers and anti-tank teeth themselves are fine); the fairground uses a generic ride, never a copy of a real one. The radiation trefoil is fine.

## Stage 1: the kit system and streaming
1. **Shared kit, per-track skins.** Share kit structure: walls, floors, openings, stairs, interiors, roads, wrecks, props. Make roofs, facades and trim per track (flat-roof compounds and pitched panel blocks differ in shape). Expect about 55% shared, 45% unique.
2. **Region kit:** palette, sky, ground layers, building kit, props, sounds, weather, music, a colour grade and a gameplay rule.
3. **Place layouts:** at least 4 layouts per place size, filled from the region kit, each with a landmark and a small story told by what's left (extend `TALES`).
4. **Streaming and memory.** At most two region kits loaded (current and next). Start fetching the next about 2 km before the boundary; if it isn't ready, extend the current region instead of showing a loading screen. Upload to the GPU in slices of 2 ms or less per frame. Dispose the old region's meshes and textures and drop CPU copies once uploaded. GPU texture budget 256 MB on High, 128 MB on Low. Versioned file names served `Cache-Control: immutable, max-age=31536000`; prefetch with the Cache Storage API. The first download (menu, truck, robots, first region) stays under 40 MB after compression; say in `decision.md` whether measured raw or after Brotli.
5. **The far layer.** Landmarks, skylines and the giant are drawn in a separate far layer: low-poly silhouettes with `infiniteDistance`, their own haze colour, no scene fog, placed every frame from their absolute track position (64-bit, frame epoch added back) as a direction and a scaled distance from the camera, so they come closer as you drive and a rebase never moves them. Scene fog covers only the playable band (about 250 to 600 m). The giant uses baked animation.
6. **Open feel inside the band:** forks and shortcuts on the paper map, the band widening into open ground around places, farms and ruins 200 to 400 m off the road worth a detour, landmarks visible from kilometres away.

Gate 1: two regions stream back to back with no loading screen and no frame over 30 ms; memory flat over a 30-minute drive; the far landmark stays put across a rebase.

## Stage 2: the Desert track
Regions: desert, salt flats, ruined city, oasis farmland and canals, coast, mountain pass. Look: warm, bleached, hard shadows, slight film grain, heat haze. Weather: sandstorms, dust at dusk. Track rule: heat (engines run hotter; water matters).

| Place | Buildings to model | Props to model |
|---|---|---|
| Roadside village | flat-roof houses, walled compounds with gates, a water tower | courtyard ovens, water drums, satellite dishes, laundry lines, goats' pens (empty), parked scooters |
| Market town | market arcades, two-storey shops with roller shutters, a petrol station | stalls with awnings, crates of fruit, carpets for sale, hand carts, generator sets, hanging lamps |
| Ruined city | concrete mid-rises, a broken highway overpass, an apartment block cut open, a hotel | burnt cars, concrete barriers, sandbag walls, rebar mats, collapsed slabs, billboard frames (invented glyphs) |
| Oil field | pump jacks, storage tanks, a flare stack, a pipeline on stilts | pipe stacks, drums, valve wheels, warning boards, a burning pit |
| Oasis farm | mud-brick farmhouse, a pump house, a date-palm grove | irrigation channels, a water wheel, tractors, hay bales, bird scarers |
| Salt flats stop | a lone motel, a fuel stand, a radio mast | a broken sign, plastic chairs, a rusted bus, power poles to the horizon |
| Coast | a fishing harbour, a refinery, a beached tanker, a lighthouse | nets, boats on blocks, cranes, containers, a pier |
| Mountain pass | switchback walls, an avalanche shed, a dam, a checkpoint hut | rockfall nets, crash barriers, a fallen boulder, a cable car |
| Desert base (home) | blast walls, hangars, a control tower, a gate | radar dish, fuel bladders, stacked supplies, floodlights |

## Stage 3: the Europe track
Regions: pine forest, industrial belt, ruined city of panel blocks, farmland, mountain pass, swamp, military zone, and the **exclusion zone** (new). Look: cold, desaturated, grey-green, heavier grain and vignette. Weather: fog, rain, snow, a green haze near the plant. Track rule: hot spots in the exclusion zone slowly damage robot parts unless you drive through fast.

| Place | Buildings to model | Props to model |
|---|---|---|
| Village | timber houses, a barn, a village shop, a bus shelter | wood piles, wells, picket fences, an old tractor, a horse cart, garden plots |
| Panel-block town | prefab apartment blocks, a school, a corner shop, a boiler house | rusted playground, trolleybus wires, kiosks, benches, dead street lamps |
| Industrial belt | a factory hall, a chimney, gantry cranes, a rail yard | rail wagons, pipe bridges, hoppers, coal heaps, forklifts |
| Exclusion zone | a cooling-tower power plant, a radar array, an abandoned hospital | radiation signs, a generic fairground ride, gas masks, sealed vehicles, a checkpoint barrier |
| Forest | a logging camp, a ranger tower, a rail bridge | felled logs, a sawmill blade, a hunting stand, mushrooms and moss |
| Military zone | concrete bunkers, a missile shed, a barracks, an airfield | anti-tank teeth, trenches, old tanks (no markings), camouflage nets, a parachute in a tree |
| Swamp | stilt houses, a ferry landing, a boathouse | reeds, a half-sunk truck, duckboards, a rowing boat |
| Mountain pass | a ski lodge, a tunnel portal, a viaduct | snow fences, a cable car, a snowplough |
| Europe base (home) | a fortress gate, hangars, a rail terminal | floodlights, sandbags, a train of supplies |

## Stage 4: places beyond towns, cargo and forks (both tracks)
7. **Places:** truck stop, drive-in cinema, quarry, prison, observatory, harbour, college campus, a film set of fake fronts, the factory where robots like you were built, a seed vault, a ferry crossing (the truck boards), a toll plaza, a wall across the road with one gate. Add these to Slice 10's list; don't repeat its entries.
8. **Cargo jobs** from traders: a fragile crate, a bomb that goes off after hard hits, a huge battery that slows the truck but pays at home.
9. **Forks:** the paper map shows choices (a short road through a city, a long one round it, a bridge that might be out).
10. **Things to find:** loot that fits the place, one or two upgrade crates per town (sometimes guarded), story fragments (short radio logs and notes, dry and optional), secrets (a cellar, a car with keys, a rooftop sniper nest), rare finds (a gold-painted part, a bobblehead, a crew patch).

## Stage 5: new enemies
11. **Three new dead** (the Runner's rig, new behaviour and looks): Shambler (slow, tough, in road-blocking crowds), Gasbag (bursts into a cloud that rusts robot parts), Riot dead (old riot armour, shrugs off frontal rifle fire). Each track dresses them in its own clothes sets.
12. **Two wild machines** (a new kit, simple rigs): Picker drones (grab loose limbs and unbolted things, then fly off) and Scrap hounds (packs that circle and bite legs). Every enemy has a silhouette and a sound you learn, and counts against the zombie cap by its cost.

## Gates
Gate 2 and 3: the verifier drives each track's short trip in two windows and saves the fixed screenshot set per region; every place in the tables appears at least once across 5 seeds; no two identical buildings within 150 m; the content rules hold in every screenshot. Gate 5: each new enemy is told apart from 40 m in screenshots; Slice 11's numbers still hold in the worst fight.

## Finish
As Slice 11.
