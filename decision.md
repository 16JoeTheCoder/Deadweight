# Decisions: Slice 2 (rebuild)

Slice 1's code and notes are kept at the git tag `slice1`. Every number below lives in `shared/tuning.ts`; press `` ` `` in development for live sliders.

## Architecture
- **All gameplay is in `shared/`** (60 Hz, commands in, state out). The client only draws. `PlayerState` is one flat struct of numbers rounded to 32-bit floats, so client and server replay bit for bit and quantising never causes corrections.
- **Direct transport = the loopback with zero delay**, not a second code path. Prediction, reconciliation and interpolation always run, so single player exercises the multiplayer code. `?net=100,5` in the address adds 100 ms round trip and 5% loss.
- Snapshots go out at 30 Hz. Events are resent until acknowledged and play once, by id. Replays never emit events.
- **Lag compensation stops at 200 ms**, as asked. Others are drawn about 67 ms late, so hits are fully compensated to roughly 100 ms round trip. At 200 ms round trip the total delay exceeds the cap and shots at runners must be led.
- **Havok, the Babylon loaders and the GUI package are gone.** Collision is our own swept capsule; the GLB reader is about 60 lines; the HUD is HTML.
- **WebGL2 only.** WebGPU was a second renderer to test for no visible gain.
- `server/` is untouched and not part of the build or typecheck. It never imported `shared/`, but its `tsconfig.json` includes `../shared`, so its own typecheck now also reads the new files and may complain. Fix that when the server is built (Slice 7).

## Movement
- Numbers carried over from Slice 1, checked against recordings of it (`shared/test/parity.test.ts`). Speeds and jump height match. The one loosened case is running off a ledge: the full capsule foot now holds an edge slightly longer, up to 0.63 m of drift at the end of that trace.
- `C` slides when fast and crouches when slow. Ctrl is bound to nothing.
- Wall-runs turn the view with the wall around corners. A wall-jump still works 0.15 s after leaving the wall.
- **Grapple:** hold `E` to stay attached, release to let go with your speed. Any wall within 42 m works; anchors (pole tops, roof corners) pull the aim within 10 degrees and show a diamond. Gravity is 60% on the rope, so swings carry.
- Reeling in to a ledge climbs you onto it by itself for 0.8 s, unless you steer away. (Added after a playtest fell short of the roof.)
- One arm is enough to grapple; none blocks it.

## Body and limbs
- The mannequin is cut offline into head, torso, arms and legs with capped cuts. Clips present cover idle, walk, jog, sprint, crouch, jump, slide, death and more; strafing, wall-run lean, mantle hold, long-gun holds and limping are procedural.
- An intact body is one draw call. A severed part is baked from the current pose on the CPU.
- Hitboxes come from `shared/poses.ts`, never from drawn bones.
- **`F` moves only your own limbs and plates now**: tap throws a loose limb, hold recalls. Slice 1's throwing of crates and dropped rifles is dropped; props and weapon pickup belong to Slice 4.
- Losing both arms puts the gun away until one returns. The gun falls beside the body on death.
- Naming: "reactor" is now "pull charge". `goreProfile` is removed, since there is only one look: clean cuts and dust.

## Guns
- Rifle, shotgun, pistol on `1` `2` `3` or the wheel. Rifle and pistol shots are projectiles (420 and 260 m/s) with drop; the shotgun fires 8 pellets.
- Aiming places the gun's own sight on the screen centre from its geometry, so any new gun needs only its points in `guns.json`.
- Reload works at any point, including between shots, and starts by itself when empty.
- An ammo counter stays for now; the magazine check is Slice 4.

## Assets
- Gunshots come from `Prepared SFX Library`, which has no licence file. It appears to be The Free Firearm Sound Library (CC0). Confirm before a public release; the note is in `client/public/assets/sfx/`.
- Reload sounds are built from Kenney impacts, as the library has none.
- `tools/` holds the scripts that made the assets. They need the raw packs, which are deleted after this slice; download them again to rerun. No build step uses them.

## Rendering fix worth knowing
- Babylon's unused contact-hardening shadow code fails to compile on Chrome's OpenGL backend with an NVIDIA card, which left the screen blank. `client/src/stage.ts` cuts it out before any shader is built. If a Babylon upgrade changes that file, test with `--use-angle=gl`.
