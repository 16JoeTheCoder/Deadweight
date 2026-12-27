// Abominations are built from the runner's own anatomy: each sub-body is posed, placed and fused, and keeps its own bones.
import { V, Q, J, at, bind, joints, parents as hParents, Pose, restT as hRestT } from './rig.mjs';
import { cone, egg, ball, noise, fbm, field, mesh, normalAt, weights, near } from './sdf.mjs';
import { body, paint, skin, PAL, mix, step } from './zombie.mjs';

const ALIAS = (n) => (/^(index|middle|ring|pinky|thumb)_/.test(n) ? `hand_${n.slice(-1)}` : n);
export const KEEP = joints.filter((n) => n !== 'root' && ALIAS(n) === n);

export class Creature {
  constructor() { this.bones = []; this.id = {}; this.prims = []; this.details = []; this.bodies = []; this.bone('root', null, [0, 0, 0]); }
  bone(name, parent, wp, wq = [0, 0, 0, 1]) { this.id[name] = this.bones.length; this.bones.push({ name, parent: parent === null ? -1 : this.id[parent], wp, wq }); return name; }
  /**
   * Add a human body. `pose(toLocal)` returns a Pose (goals can be given in creature space through toLocal);
   * the pelvis lands at `at_`, turned by `turn`, scaled by `s`. `parent` is the bone it hangs from.
   * `keep`: the joints that get a bone, for a body of which only a part shows.
   */
  human(tag, { at: where, turn = [0, 0, 0, 1], s = 1, parent = 'root', pose, seed = 1, drop = [], lite = true, bulk = 0, keep = KEEP }) {
    // The pelvis position depends on the pose's shift, so solve once to find it.
    const probe = pose((w) => w);
    const pel = probe.solve().wp[J.pelvis];
    const toLocal = (w) => V.add(pel, V.mul(Q.rot(Q.inv(turn), V.sub(w, where)), 1 / s));
    const p = pose(toLocal), solved = p.solve(), origin = solved.wp[J.pelvis];
    const place = (x) => V.add(where, Q.rot(turn, V.mul(V.sub(x, origin), s)));
    const B = { tag, s, seed, turn, bones: {}, solved, place };
    for (const n of keep) {
      const j = J[n]; let up = hParents[j]; while (up > 0 && !keep.includes(joints[up])) up = hParents[up];
      B.bones[n] = this.bone(`${tag}.${n}`, up > 0 ? `${tag}.${joints[up]}` : parent, place(solved.wp[j]), Q.mul(turn, solved.wq[j]));
    }
    /** Bind-pose point on human joint j to creature space, and back. */
    B.xf = (j) => {
      const R = Q.mul(turn, Q.mul(solved.wq[j], Q.inv(bind.wq[j]))), o = place(solved.wp[j]), h = bind.wp[j], Ri = Q.inv(R);
      return { R, to: (x) => V.add(o, Q.rot(R, V.mul(V.sub(x, h), s))), from: (y) => V.add(h, V.mul(Q.rot(Ri, V.sub(y, o)), 1 / s)) };
    };
    const cache = new Map(), xf = (j) => cache.get(j) ?? cache.set(j, B.xf(j)).get(j);
    for (const q of body({ lite, seed })) {
      if (drop.includes(q.part)) continue;
      const t = xf(q.bone), name = ALIAS(joints[q.bone]);
      this.prims.push({ sub: q.sub, k: (q.k ?? 0.02) * s, soft: (q.soft ?? 0.018) * s, c: t.to(q.c), br: (q.br + bulk) * s, bone: this.id[`${tag}.${name}`], body: B, joint: q.bone,
        d(x, y, z) { const l = t.from([x, y, z]); return (q.d(l[0], l[1], l[2]) - bulk) * s; } });
    }
    B.dropped = drop; this.bodies.push(B);
    return B;
  }
  /** Fused flesh: a lumpy, veined prim on a creature bone. `kind` picks its colour. */
  flesh(prim, bone, { k = 0.08, lump = 0.012, kind = 'flesh', soft = 0.05 } = {}) {
    const d = prim.d, f = kind === 'bone' ? 0 : lump;
    this.prims.push({ c: prim.c, br: prim.br + f, k, soft, kind, bone: this.id[bone], sub: prim.sub,
      d: f ? (x, y, z) => d(x, y, z) + (noise(x * 17, y * 17, z * 17) - 0.5) * f * 2 + (noise(x * 47, y * 47, z * 47) - 0.5) * f * 0.6 : d });
    return this;
  }
  tube(a, b, r1, r2, bone, o) { return this.flesh(cone(a, b, r1, r2), bone, o); }
  lump(c, r, bone, o, q) { return this.flesh(egg(c, r, {}, q), bone, o); }
  /** A rope of sinew sagging between two points. */
  sinew(a, b, sag, r, bone, o = {}) {
    let last = a;
    for (let i = 1; i <= 5; i++) { const t = i / 5, p = V.add(V.lerp(a, b, t), [0, -Math.sin(t * Math.PI) * sag, 0]); this.tube(last, p, r, r, bone, { k: 0.02, lump: 0.004, kind: 'gore', ...o }); last = p; }
    return this;
  }
  /** A swollen sac to shoot: its own mesh range, so the viewer can light it up. */
  sac(c, r, bone, name) {
    (this.sacs ??= []).push({ name, c, r, bone: this.id[bone] });
    // A puckered collar and veins, so it grows out of the body.
    const n = 9, o = this.bones[0].wp, out = V.norm([c[0] - o[0], 0.15, c[2] - o[2]]), u = V.norm(V.cross(out, [0, 1, 0])), w = V.cross(out, u);
    const ring = (i, k, d) => V.add(c, V.add(V.mul(V.add(V.mul(u, Math.cos(i / n * 6.283)), V.mul(w, Math.sin(i / n * 6.283))), r * k), V.mul(out, -r * d)));
    for (let i = 0; i < n; i++) { this.tube(ring(i, 0.95, 0.45), ring(i + 1, 0.95, 0.45), r * 0.2, r * 0.2, bone, { k: r * 0.4, lump: 0.004, kind: 'gore' }); if (i % 2) this.tube(ring(i, 0.9, 0.3), ring(i + 0.6, 2.1, 0.9), r * 0.11, r * 0.04, bone, { k: r * 0.3, lump: 0.003, kind: 'gore' }); }
    return this;
  }
}

/** Colour of a vertex: anatomy colours come through from the body each point belonged to. */
export function colourFor(list) {
  const flesh = (p) => {
    let c = skin([p[0] * 0.8, p[1] * 1.3, p[2] * 0.8], 7);
    const stretch = fbm([p[0] * 2.2 + 5, p[1] * 0.7, p[2] * 2.2], 7);
    c = mix(c, PAL.lin(0x7d3b36), step(0.46, 0.62, stretch) * 0.85);
    c = mix(c, PAL.BLOOD, step(0.6, 0.7, stretch));
    const v = Math.abs(noise(p[0] * 15 + fbm(p, 9) * 4, p[1] * 8, p[2] * 15) - 0.5);
    return mix(c, PAL.lin(0x3b2a45), 1 - step(0.015, 0.06, v));
  };
  return (p) => {
    let best = null, bd = 1e9, second = 1e9;
    for (const q of list) if (!q.sub) { const d = q.d(p[0], p[1], p[2]); if (d < bd) { if (best && best.body !== q.body) second = bd; bd = d; best = q; } else if (d < second && q.body !== best.body) second = d; }
    let c;
    if (!best.body) c = best.kind === 'bone' ? mix(PAL.BONE, PAL.BLOOD, step(0.45, 0.7, fbm(p, 22))) : best.kind === 'gore' ? mix(PAL.BLOOD, PAL.GORE, noise(p[0] * 60, p[1] * 18, p[2] * 60)) : best.kind === 'throat' ? mix(PAL.DARK, PAL.GORE, step(0.55, 0.8, fbm(p, 30)) * 0.7) : flesh(p);
    else {
      const l = best.body.xf(best.joint).from(p);
      c = paint(l, best.body.seed);
      // Seams where one body grows into another, or into the mass.
      const seam = 1 - step(0.004, 0.05, second - bd + (fbm(p, 30) - 0.5) * 0.04);
      c = mix(c, flesh(p), seam * 0.9); c = mix(c, PAL.GORE, seam * step(0.52, 0.7, fbm(p, 24)));
    }
    return c;
  };
}
