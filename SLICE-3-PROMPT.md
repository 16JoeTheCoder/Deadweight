# Deadweight Slice 3: grapple (A1), guns (A2), then war (B)

Read `DONT-TOUCH.md`, `log.md` and `decision.md` first. Never edit or delete `DONT-TOUCH.md`. Where it and this prompt differ, this prompt wins; everything it says that this prompt does not change still binds. It and this file may be uncommitted: commit them first on your branch.

## Who you are
Lead engineer for a browser tactical shooter: gunfeel, character controllers, damage modelling, game AI, netcode and performance. Lean code; skip anything that costs a lot and barely improves play. Each part gets a new branch (`slice-3-a1`, `-a2`, `-a3`, `-b`), A1 from `slice-2` (it is ahead of `main`), each later one from the part before. Commit after each numbered item. If you cannot finish, stop at the last working one and say exactly what is left.

## The fiction (changed: read carefully)
We are **robots**: humanoid combat androids in grounded SEAL kit. The enemy is **human**: a generic armed militia in a fictional desert country. We are usually outnumbered. Still no real groups, flags, religious symbols, scripture or caricature, and no neon or lasers.
- Robots lose limbs, leak dark fluid, spark, and can pull parts back on.
- Humans bleed, are dismembered, crawl, bleed out and die, with gore. No reattachment. Add a gore toggle (on by default).
Use the existing body assets; tell the two sides apart by material and silhouette, readable at 50 m.

## Builders
Work alone when the task is small. For hard parts you may use Opus 5.6 Medium builders: **at most three, large and long-lived**, split by area (simulation and combat; models and gunsmith; rendering, effects and UI), each owning its files, briefed once and reused. No swarms of small agents. Only the lead commits, and builders work only within the current part.

## Gore (the whole game is very gory)
Heavy and readable: dismemberment with capped cuts, stumps, arterial spray, pools, smears, splatter on walls, ground and bodies, wounded crawling; sparks and dark fluid for robots. Combat only: no civilians, no torture, nothing sexual. Gore toggle stays.
Keep it cheap: precut meshes (no runtime slicing), instanced particles, a pooled decal buffer that recycles the oldest, fixed caps on parts, corpses and pools, far effects reduced. Cosmetic blood stays on the client, never in the sim or network. These caps and budgets apply from A1. Test a worst case of 16 dismemberments in 5 seconds against the budgets.

## Keep
All gameplay in `shared/`, 60 Hz, commands in, state out, deterministic, no per-tick allocations; prediction and loopback stay working for every new feature. AI acts **only by producing the same `Cmd` a player does**, so it moves, grapples, wall-runs, slides, mounts, shoots and reloads under identical rules. `server/` stays untouched.

## Parts
There are four parts, each played by Josef before the next: **A1** (items 1 to 3), **A2** (items 4 and 5), **A3** (item 6), **B** (items 7 to 12). Do only the part he asks for (A1 if he names none), finish as under "Finish", and stop.

## Tone
Slim, fast, efficient robots against ordinary people; later the people bring bulky modular mechs (a nimble hero against an industrial brute). Original designs only: copy nothing from any film or comic. **Mechs are not built in this slice.**

## A1 to A3, in this order

### 1. Third-person aim
Shots must land on the crosshair. Today the shot leaves the eye parallel to the offset shoulder camera (`client/src/game.ts`, `moveCamera`), so it misses sideways. Raycast from the camera centre to find the aim point, then aim from the muzzle/eye to that point, for bullets and grapple, hip and aiming. If something blocks the line from the gun to that point, show a second "blocked" marker where the round will really hit. Test at 3, 10 and 40 m, including against characters: within 5 cm before spread and drop. Solve it in `shared/` from the view state carried in `Cmd` (including camera mode), not only in the client, so server and prediction agree.

### 2. Start menu, settings, calm test modes
- `Esc` menu: rebind every action, FOV slider (show horizontal degrees), mouse sensitivity, gore toggle. Persist locally. `Ctrl` cannot be bound. Controls list always reachable there and on `H`.
- A grapple test yard (from the menu): towers at 10/20/30/40 m, gaps, overhangs, swing bar, reset key, readout of speed, rope length and range, crosshair shows whether a point is grappleable. Live tuning sliders for grapple values, saveable.
- Start menu: Range, Grapple Yard, Sandbox, Settings (Gunsmith arrives in A3, Skirmish in B).
- **Calm by default.** Range and Yard have no one shooting. Sandbox lets you spawn dummies one at a time (still, walking, armoured), toggle whether they shoot, and reset.
- Toggles for jams, overheat, gore and damage to you.

### 3. Grapple: fast, violent, AOT-like
**Groundwork first:** a limb can be severed and detach on command from the spear or a fast kick, on any character (reuse Slice 2's severing), with red blood for humans and sparks and dark fluid for robots. Until item 9, the existing health system stays.
**Input:** pressing `E` fires at once. Released within 12 ticks on an enemy = spear; still held = fly, and letting go later releases with your speed. Tap/hold is decided in the sim. `Space` once = jump off; `Space` again in the air = one short boost per hook. Target priority: limb under the crosshair, then enemy within the assist cone, then anchor, then surface; range 42 m.
**Moving targets:** anchors attach to the enemy limb and follow it; sweep the hook and the body every tick (3.7 m per tick at full speed); release on occlusion, arrival or target death. Check snapshot encoding can carry the new speeds.
**Left arm:** while roped, reload and jam clearing wait until release. With no left arm there is no grapple, and reload and clearing still work but take twice as long.
Fired from the **left arm**; the right hand keeps the gun, which can still shoot (one-handed spread) while roped. Lose the left arm and the grapple is gone.
- Much faster and stronger than now. Starting targets (today in brackets): hook speed 220 m/s (95), reel 32 m/s (13), reel accel 200 (75), max speed 40 (21), cooldown 0.1 s (0.35). Tune by feel; never clip through geometry. Speed lines, FOV kick, rope whip, sound.
- **Hold `E`: lock on and fly** to the point or enemy. `A`/`D` swing and orbit left and right around the hook with real momentum; `Space` boosts or jumps off.
- **Tap `E` on an enemy: spear.** The hook shoots out, grabs the limb under the crosshair, yanks it back and rips it off. A tap on scenery just fires and releases.
- **It does damage**: hit damage on impact, tear damage on the spear.
- **Grapple kick:** `V` while flying at an enemy. Damage and knockback scale with speed; at high speed it severs. Against a heavier target (later mechs) you bounce off and damage one part, so give targets a mass now.
- Short cooldown and a windup on the victim side so the spear is not an instant win.

### 4. Gun handling
- Recoil: a learnable per-gun pattern plus a little seeded randomness, camera kick and visible gun kick, recovery. **Same rules for every shooter**, AI included (it must compensate, with human error). Robot bodies hold steadier than humans; damaged arms worsen it.
- Heat: sustained fire builds heat; hot barrels glow faintly and pour steam, especially after a burst or when wet with fluid; overheating briefly locks the gun.
- Reloads: separate tactical (round chambered) and empty animations per gun, with two or three small variations, visible magazine and left-hand work, sounds in sync, cancellable.
- Jams: occasional, seeded, more likely when hot or damaged; a clear visual and click; tap `R` to clear with its own animation. Toggle in settings.

### 5. Sprint and weapon carry
Sprinting raises the gun to a high-ready hold with the barrel up, first and third person, with smooth blends and a short delay before firing again. Robots and humans both.

### 6. Gunsmith: a slow, Tarkov-style bench (its own part, A3)
For gun enthusiasts: deliberate, dense, precise. Every part is a choice and looks exact.
- A part tree with real mounting rules (what fits what, rails and slot positions): receiver, barrel, gas block, handguard, muzzle, stock, buffer, grip, foregrip, magazine, sights, mounts, lasers/lights, charging handle, trigger. Parts enable sub-slots. Invalid fits are refused with the reason.
- Bench: orbit, zoom, pan, exploded view, inspect a single part, attach and detach with short animations and sounds, compare before/after, save builds. Stats from the parts: weight, ergonomics, aim time, vertical and horizontal recoil, accuracy (MOA), muzzle velocity, heat, noise, jam chance. The sim uses exactly the numbers shown (noise is stored now and takes effect when AI hearing arrives in B).
- Models: author parts as code with `sculta-3d`, at build time only (devDependency, pinned version; it is GPL, so it must never be imported into the shipped game). It is very new: **first prove one complete rifle** (export to GLB, per-part materials, sharp edges, correct attach points, renders in the game). If that fails, say so and use headless Blender or plain code geometry.
- Real dimensions in millimetres from a data table per platform, attach points checked by tests, screenshots from fixed angles reviewed and corrected. Sharp chamfered edges, no melted shapes. Generic names, no real brand marks.
- `sculta-3d` documents no UVs or textures: get metal, polymer, wood and wear from a shader (triplanar or vertex data).
- Detail budget: bench and first-person up to 30k triangles per gun; others use a merged low-detail version under 2k. One draw call per material group after merging.
- Order: one AR-style platform to full quality, then AK-style and pistol, then SMG, shotgun, marksman rifle, LMG. The Quaternius pack at `Ultimate Gun Pack by Quaternius/` (CC0; its `Accessories` folder has scopes, silencers, grips, stock, bipod) is for proportions and placeholders: its low-poly models are below this quality bar. Keep it gitignored and do not delete it until Josef says.

## B, in this order

### 7. Cover mount (automatic)
Standing still or moving slowly against a wall, window sill, crate or vehicle-height object tucks the character behind it automatically: no key. Tucked means the hitboxes really are behind cover. It engages only when facing the cover, within 0.5 m. Hold right mouse to peek (over low cover, round a corner, through a window) and aim; left mouse fires while peeking and does nothing while tucked; release to tuck back. Moving away breaks it at once; it must never trap or snag the player. Third person shows it fully; first person shows the lean.

### 8. Enemies that fight back (navigation and senses)
No cheating: an agent knows only what it sees, hears or is told, with human reaction delay and aim error.
- Navigation: a graph built from the level with walk, mantle, drop, wall-run and grapple links.
- Senses and memory: vision cone with occlusion, hearing, last known position, suppression.
- Basic combat: take cover, peek, shoot, reload safely, reposition.
- Humans do not grapple (deliberate: that is the robots' edge); they use numbers, ladders, windows and crossfire. Friendly robots do everything the player can.
- Debug view (dev key): each agent's intent, target memory, path and cover.

### 9. No health: part damage
Remove the health bar and health value. Every part (and robot subsystem) has its own durability and states: fine, damaged, leaking, destroyed/severed.
- Effects: arms raise sway and recoil and slow reload; legs slow, limp, stop sprint/wall-run; head hits disturb vision; torso damage slows everything.
- Robots: leaks drain a fluid reserve; low reserve weakens movement and aim; empty is shutdown. Destroyed head or torso is death. Permanent damage survives reattaching and clears only at respawn or a resupply point.
- Humans: bleeding drains them; a lost limb disables then kills; head or heavy torso hits kill.
- Feedback without a health bar: body silhouette by part, sound, limp, a light screen filter (fluid streaks, desaturation) that never hides targets.
- More dismemberment and reattachment: all limbs sever from guns by accumulated damage; recall and re-seat with a clear animation and a moment of vulnerability; a squadmate can bring you a part or cover you.
- Looks: robots spray sparks and dark robot fluid; humans are pure red blood. Never mix them up.

### 10. Make them really smart (top priority, give it the most care)
- Individual decisions by utility scoring: take and leave cover, peek, reload safely, reposition, flank, retreat when wounded, use height.
- A squad coordinator: one group suppresses while another flanks, no crowding, focus on exposed targets, call-outs (audible barks), fall back and regroup.

### 11. Squad and command wheel
A squad of 3 robots and a second fireteam of 4, on the same AI. Hold `Tab` for a radial wheel; aim at the ground, cover or an enemy, release to order: move, hold, follow, take cover, suppress, flank, breach, grapple up, regroup, recover parts. Choose squad, fireteam or all (`1`/`2`/`3` while the wheel is open). Time keeps running. Orders show a world marker and a spoken/text acknowledgement; units obey but keep themselves alive. On your death, take over a living squadmate.

### 12. One skirmish to play it all
On the compound: your 8 against waves of humans, never more than 16 alive at once, a resupply point that clears damage, win and lose states, restart. Tune so a competent player using orders wins about half the time.

## Budgets (24 characters active, 1280x720, production)
CPU frame under 8 ms median and 16 ms p99; sim tick under 4 ms (spread AI thinking across ticks); under 250 draw calls; download under 30 MB; under 20 KB/s per client. Cap severed parts, corpses, decals and blood particles. Spread AI work by tick count, never wall-clock time, with seeded randomness.

## Proof, not claims
- Node tests for aim convergence, grapple tunnelling at top speed, spear and kick damage, jam and heat determinism, cover occlusion, damage states, AI never seeing through walls, every nav link traversable.
- B: headless fights over many seeds: for robots and for humans separately, the smart AI beats a "stand and shoot" baseline of the same body at equal numbers at least 75% of the time; no agent stuck over 5 s.
- Drive it in a real browser with real mouse and keyboard, watch the frames, and fix what looks wrong. Report what you did not verify.

## Finish
Update `decision.md`, `log.md` and `SETUP.md` (agentic deployment for both Cloudflare and Firebase). Push the branch, open a PR and stop: never wait for the merge. If push or PR fails, give exact commands and say which window to run them in. End with, in plain text, the context and a ready-to-paste prompt for the deployment agent, then stop (do not start the next part), with the controls list and five things for Josef to try.
