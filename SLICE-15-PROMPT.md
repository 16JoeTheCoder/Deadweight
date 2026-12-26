# Deadweight Slice 15: optimisation and polish

Read `DONT-TOUCH.md` first (never edit or delete it), then `PLAYTEST.md`, the Slice 11 to 14 parts of `log.md` and `decision.md`. Where they and this prompt differ, this prompt wins.

**Requires Slice 14.** Branch `slice-15` from `main` if Slice 14 is merged, otherwise from `slice-14`.

This slice adds no features. It makes everything fast, smooth and polished, measured against Slice 11's stress and performance tables. Quality is never cut to get speed; if a budget can only be met by making something look worse, say so in `log.md` and leave it for Josef.

## Who you are, Team, Keep
As Slice 14 (stages `s15-stage1` .. `s15-stage4`; resume from "Slice 15 progress" in `log.md`).

## Stage 1: measure again
1. Rerun Slice 11's server stress test and the `?perf=1` drives on High and Low for every region of both tracks. Write the before table into `log.md`.

## Stage 2: the client
2. **Draw budget per system** (adds up to the Slice 7 gates). High: scenery 90, crowd 12 and piles 3, full-skeleton bodies 13 plus 13 shadow passes, trucks 12 (6 each), far layer 3, effects 10 (158, under Slice 7's 160). Low: scenery 55, crowd 8, bodies 13 with no body shadows, the rest scaled down. A system over its line merges or instances something before anything else changes.
3. **Models:** extend `readGlb` (`client/src/assets.ts`) with a self-hosted meshopt decoder and the quantisation transform; keep int16 and int8 attributes as normalised vertex buffers instead of expanding to Float32; colour as uint8 RGBA; uint16 indices where meshes allow. Recompress all models.
4. **Mid-range crowd:** bake the mid Runner as half-float baked animation with normals, or draw the mid band with the far mesh, whichever measures better.
5. **Shadows:** two cascades or a frustum snapped to whole texels so shadows don't shimmer at 20 m/s; static chunk shadows refreshed rarely; only bodies and the truck live.
6. **Culling:** cull whole chunks per street and drop chunks behind the viewer on every preset.
7. **WebGPU (experiment, behind a flag):** Babylon 9's snapshot rendering and render bundles to cut the cost per draw. Self-host the shader converter (no CDN) and check the custom shaders. Ship only if it is faster and identical on screen.
8. **Memory:** a 2-hour session keeps the heap and texture memory flat; `?perf` reports both.

## Stage 3: the server
9. Profile the worst room and fix the top three costs. Recheck admission thresholds against the new numbers. Re-measure bytes per player in the worst fight.

## Stage 4: polish
10. Walk the quality bar: no sliding feet, ragdolls that settle, every shot with kick, sound and impact, engine notes per gear, the horde heard before it's seen, a readable dashboard, every key rebindable, colourblind-readable pings, the reduce-flashes setting, the truck in under 15 s from a link, a dropped connection rejoining in seconds.

## Gates
After: every number in the before table is equal or better; High holds 60 fps and Low 30 fps in the worst fight of every region; the server holds at least as many rooms as before; no crash or memory growth over a 2-hour bot session.

## Finish
As Slice 11.
