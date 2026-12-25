// Forearm grapple launcher and its folding hook. Run from the repo root: node tools/sculta/grapple.mjs [preview dir]
import { pack, preview, solids } from './kit.mjs';

// The forearm lies along +X from the elbow at 0; the launcher sits on its outside (+Z).
const LAUNCHER = `
units("mm")
def clamp_ring(x) = cyl(57, 16, segs=24) | cut(cyl(49, 40, segs=24)) | rot(0, 90, 0) | move(x, 0, 0)
clampA = clamp_ring(62) | mat("strap", color=(0.05, 0.05, 0.05))
clampB = clamp_ring(172) | mat("strap", color=(0.05, 0.05, 0.05))
base = box(170, 46, 12, at=(118, 0, 58)) | bevel(vertical, 5, segs=2) | mat("frame", color=(0.2, 0.18, 0.13))
drum = cyl(23, 40, segs=28) | cut(cyl(9, 60, segs=16)) | rot(90, 0, 0) | move(62, 0, 82) | mat("steel", color=(0.13, 0.14, 0.15))
cheeks = box(56, 5, 48, at=[(62, 23, 80), (62, -23, 80)]) | mat("frame2", color=(0.16, 0.145, 0.105))
tube = cyl(14, 118, segs=20) | cut(cyl(9.5, 140, segs=20)) | rot(0, 90, 0) | move(158, 0, 80) | mat("barrel", color=(0.035, 0.036, 0.04))
collar = cyl(18, 12, segs=20) | cut(cyl(12, 30, segs=20)) | rot(0, 90, 0) | move(212, 0, 80) | mat("steel", color=(0.13, 0.14, 0.15))
gas = cyl(8, 84, segs=16) | bevel(outer_rim, 2) | rot(0, 90, 0) | move(140, 27, 74) | mat("bottle", color=(0.24, 0.11, 0.03))
`;
// Hook tip at +X, cable eye at 0.
const HOOK = `
units("mm")
shaft = cyl(7, 96, segs=12) | rot(0, 90, 0) | move(48, 0, 0) | mat("steel", color=(0.16, 0.17, 0.18))
tip = cone(11, 1, 46, segs=8) | rot(0, 90, 0) | move(118, 0, 0) | mat("edge", color=(0.42, 0.43, 0.45))
barbs = [box(58, 5, 13) | rot(0, 32, 0) | move(74, 0, 25) | rot(a, 0, 0) for a in [0, 120, 240]] | mat("barb", color=(0.3, 0.31, 0.33))
eye = cyl(10, 7, segs=16) | cut(cyl(5, 20, segs=12)) | rot(90, 0, 0) | move(-4, 0, 0) | mat("steel", color=(0.16, 0.17, 0.18))
`;
const flat = (o) => Object.values(o).flat();
console.log(await pack('client/public/assets/grapple/grapple.glb', { launcher: flat(await solids(LAUNCHER)), hook: flat(await solids(HOOK)) }));
if (process.argv[2]) { preview(LAUNCHER, `${process.argv[2]}/launcher.png`, 'quad'); preview(HOOK, `${process.argv[2]}/hook.png`, 'quad'); }
