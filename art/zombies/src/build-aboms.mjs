import fs from 'node:fs';
import { V, Q, J, at, joints } from './rig.mjs';
import { ball, noise, fbm, near } from './sdf.mjs';
import { surface, rigid, merge, simplify } from './build-body.mjs';
import { colourFor } from './abom-kit.mjs';
import { PAL, mix, step } from './zombie.mjs';
import { yoke, trawler, landslide, howler, tailgater } from './aboms.mjs';
import { skeleton, sampleRig, Rigging } from './skel.mjs';
import { parts as sc } from './sculta.mjs';
import { writeGlb } from './glb.mjs';

const OUT = new URL('../assets', import.meta.url).pathname;
const place = (tris, p, dir, len, long = 2.4) => { const q = Q.between([0, 0, 1], dir), s = len / long; return tris.map((t) => t.map((v) => V.add(p, Q.rot(q, V.mul(v, s))))); };

/** Teeth, claws and eyes for every body in the creature, in creature space. */
function details(c, full) {
  const out = [];
  for (const B of c.bodies) {
    const H = at('Head'), hv = (x, y, z) => V.add(H, [x, y, z]);
    const add = (tris, joint, bone, colour) => { const t = B.xf(J[joint]); out.push(rigid(tris.map((tri) => tri.map(t.to)), c.id[`${B.tag}.${bone}`], colour)); };
    if (!B.dropped.includes('HEAD')) {
      for (let i = -5; i <= 5; i += full ? 1 : 2) {
        if (!i) continue;
        const a = (i - Math.sign(i) * 0.5) * 0.25, long = Math.abs(i) === 3 ? 1.55 : 1, wob = noise(i * 3.1, B.seed, 2) - 0.5;
        add(place(sc.tooth, hv(Math.sin(a) * 0.029, 0.041, 0.058 + Math.cos(a) * 0.039), [wob * 0.3, -1, 0.12], (0.017 + wob * 0.008) * long), 'Head', 'Head', () => PAL.lin(0xb5a67e));
        if (i !== 2) add(place(sc.tooth, hv(Math.sin(a) * 0.028 + 0.004, -0.028, 0.05 + Math.cos(a) * 0.035), [-wob * 0.3, 1, 0.08], 0.013), 'jaw', 'jaw', () => PAL.lin(0xa89670));
      }
      for (const s of [1, -1]) {
        const t = B.xf(J.Head), eye = t.to(hv(0.031 * s, 0.085, 0.069));
        out.push(surface([ball(eye, 0.0112 * B.s, { bone: c.id[`${B.tag}.Head`] })], 0.0032 * B.s, (p) => mix(PAL.lin(0xb9b49c), PAL.BLOOD, step(0.5, 0.75, fbm(p, 170))), full ? 110 : 40));
      }
    }
    for (const [s, side] of [[1, 'l'], [-1, 'r']]) {
      if (B.dropped.includes(side === 'l' ? 'ARM_L' : 'ARM_R')) continue;
      for (const f of ['index', 'middle', 'ring', 'pinky', 'thumb']) {
        if (!full && f !== 'index' && f !== 'middle') continue;
        // Fingers follow the posed hand, curl included.
        const j2 = J[`${f}_02_${side}`], j3 = J[`${f}_03_${side}`], d = V.norm(V.sub(at(`${f}_03_${side}`), at(`${f}_02_${side}`)));
        add(place(sc.claw, V.add(at(`${f}_03_${side}`), V.mul(d, 0.032)), V.norm(V.add(d, [0, -0.25, 0])), f === 'thumb' ? 0.03 : 0.046, 2.37), `${f}_03_${side}`, `hand_${side}`, () => PAL.lin(0x1a1510));
      }
    }
  }
  return out;
}

// All of them, or only those named: node build-aboms.mjs howler
const named = process.argv.slice(2);
for (const make of [yoke, trawler, landslide, howler, tailgater]) {
  if (named.length && !named.includes(make.name)) continue;
  const def = make(), c = def.creature, t0 = Date.now();
  const colour = colourFor(c.prims);
  // Colour needs only what is close by.
  const paintNear = (p) => colourFor(near(c.prims, p, 0.14))(p);
  const skin = surface(c.prims, def.voxel, paintNear, 0);
  const sacs = c.sacs.map((s) => surface([{ ...ball(s.c, s.r), bone: s.bone, d: (x, y, z) => Math.hypot(x - s.c[0], y - s.c[1], z - s.c[2]) - s.r + (noise(x * 34, y * 34, z * 34) - 0.5) * s.r * 0.24 }], Math.max(0.006, s.r / 13), (p) => {
    const v = Math.abs(noise(p[0] * 46 + fbm(p, 20) * 3, p[1] * 30, p[2] * 46) - 0.5);
    return mix(mix(PAL.lin(0xb8564a), PAL.lin(0xd9a08a), step(0.45, 0.7, fbm(p, 24))), PAL.lin(0x4a0d14), 1 - step(0.02, 0.07, v));
  }, 700));
  const report = {}, lods = {};
  ['near', 'mid', 'far'].forEach((name, i) => {
    const flesh = simplify(skin, def.budget[i]);
    const extra = name === 'far' ? [] : details(c, name === 'near');
    const sc_ = sacs.map((s) => simplify(s, [700, 240, 80][i]));
    const all = [merge([flesh, ...extra]), ...sc_], m = merge(all);
    let start = 0; m.ranges = all.map((x) => { const r = [start, x.indices.length]; start += x.indices.length; return r; });
    lods[name] = m;
    report[name] = { tris: m.indices.length / 3, verts: m.positions.length / 3 };
  });
  const sk = skeleton(c.bones), clips = def.clips.map((cl) => sampleRig(sk, cl));
  for (const [name, m] of Object.entries(lods)) writeGlb(`${OUT}/${def.key}-${name}.glb`, m, sk, name === 'near' ? clips : [], { name: def.key });
  const b = lods.near.positions, ext = [0, 1, 2].map((a) => { let lo = 1e9, hi = -1e9; for (let i = a; i < b.length; i += 3) { lo = Math.min(lo, b[i]); hi = Math.max(hi, b[i]); } return [lo, hi]; });
  report.height = +(ext[1][1] - ext[1][0]).toFixed(2); report.radius = +(Math.max(ext[0][1] - ext[0][0], ext[2][1] - ext[2][0]) / 2).toFixed(2);
  report.bones = sk.names.length; report.bodies = c.bodies.length; report.weak = c.sacs.map((s) => s.name);
  fs.writeFileSync(`${OUT}/${def.key}-report.json`, JSON.stringify(report, null, 1));
  console.log(def.key, JSON.stringify(report), `${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
