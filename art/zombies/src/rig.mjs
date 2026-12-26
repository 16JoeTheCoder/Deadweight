// The game's human skeleton (clips.json), plus a jaw, with longer limbs. glTF space: +Y up, +Z forward, +X = the body's left.
import fs from 'node:fs';
export const REPO = process.env.REPO ?? new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const meta = JSON.parse(fs.readFileSync(`${REPO}/client/public/assets/body/clips.json`, 'utf8'));

export const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]), norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
};
export const Q = {
  id: () => [0, 0, 0, 1],
  mul: (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]],
  inv: (q) => [-q[0], -q[1], -q[2], q[3]],
  rot: (q, v) => { const t = V.mul(V.cross(q, v), 2); return V.add(V.add(v, V.mul(t, q[3])), V.cross(q, t)); },
  axis: (ax, a) => { const n = V.norm(ax), s = Math.sin(a / 2); return [n[0] * s, n[1] * s, n[2] * s, Math.cos(a / 2)]; },
  /** pitch about X, then yaw about Y, then roll about Z (radians). Positive pitch tips +Y towards +Z (leans forward). */
  euler: (p = 0, y = 0, r = 0) => Q.mul(Q.axis([0, 1, 0], y), Q.mul(Q.axis([1, 0, 0], p), Q.axis([0, 0, 1], r))),
  between: (a, b) => { a = V.norm(a); b = V.norm(b); const c = V.cross(a, b), w = 1 + V.dot(a, b); const l = Math.hypot(c[0], c[1], c[2], w) || 1; return [c[0] / l, c[1] / l, c[2] / l, w / l]; },
};

export const joints = [...meta.joints, 'jaw'];
export const J = Object.fromEntries(joints.map((n, i) => [n, i]));
export const parents = [...meta.parents, meta.joints.indexOf('Head')];
export const restR = [...meta.restR.map((q) => [...q]), Q.id()];
const scaleOf = (n) => /^lowerarm/.test(n) ? 1.16 : /^hand/.test(n) ? 1.2 : /^upperarm/.test(n) ? 1 : /_0[23]_/.test(n) ? 1.34 : /^(index|middle|ring|pinky|thumb)_01/.test(n) ? 1.12 : /^calf/.test(n) ? 1.07 : /^foot/.test(n) ? 1.11 : n === 'neck_01' ? 1.1 : n === 'Head' ? 1.2 : 1;
export const restT = [...meta.restT.map((t, i) => V.mul(t, scaleOf(meta.joints[i]))), [0, 0, 0]];
/** Longer shins and feet lift the pelvis by this much. */
export const LIFT = 0.059;
restT[J.pelvis][2] += LIFT; // root is turned -90° about X, so local Z is up

/** Forward kinematics. q: local quats, pelvis: local position. */
export function fk(q, pelvis = restT[J.pelvis]) {
  const wq = [], wp = [];
  for (let j = 0; j < joints.length; j++) {
    const p = parents[j], t = j === J.pelvis ? pelvis : restT[j];
    if (p < 0) { wq[j] = q[j]; wp[j] = [...t]; }
    else { wq[j] = Q.mul(wq[p], q[j]); wp[j] = V.add(wp[p], Q.rot(wq[p], t)); }
  }
  return { wq, wp };
}
// The jaw sits below and behind the mouth, so it can hinge open.
{ const r = fk(restR); const h = J.Head, hw = r.wq[h]; restT[J.jaw] = Q.rot(Q.inv(hw), [0, 0.045, 0.012]); restR[J.jaw] = Q.inv(hw); }
export const bind = fk(restR);
export const at = (name) => bind.wp[J[name]];

/** A pose authored in model space: turns are "as if the parent were at rest", so children follow parents. */
export class Pose {
  constructor() { this.q = restR.map((q) => [...q]); this.move = [0, 0, 0]; }
  /** Add a model-space rotation at a joint. */
  turn(name, r) { const j = J[name], p = parents[j], P = p < 0 ? Q.id() : bind.wq[p]; this.q[j] = Q.mul(Q.mul(Q.mul(Q.inv(P), r), P), this.q[j]); return this; }
  e(name, p, y, r) { return this.turn(name, Q.euler(p, y, r)); }
  /** Move the pelvis (model space metres). */
  shift(x, y, z) { this.move = V.add(this.move, [x, y, z]); return this; }
  get pelvis() { const P = bind.wq[parents[J.pelvis]]; return V.add(restT[J.pelvis], Q.rot(Q.inv(P), this.move)); }
  solve() { return fk(this.q, this.pelvis); }
  /** Two-bone IK: put `end` at `goal`, bending towards `pole` (a direction). */
  reach(upper, lower, end, goal, pole) {
    const U = J[upper], L = J[lower], E = J[end];
    let s = this.solve();
    const a = V.len(restT[L]), b = V.len(restT[E]), base = s.wp[U];
    let d = V.sub(goal, base); const full = V.len(d), dist = Math.min(full, (a + b) * 0.999); d = V.norm(d);
    const c = Math.max(-1, Math.min(1, (a * a + dist * dist - b * b) / (2 * a * dist)));
    let side = V.sub(pole, V.mul(d, V.dot(pole, d))); side = V.norm(side);
    const elbow = V.add(base, V.add(V.mul(d, c * a), V.mul(side, Math.sqrt(1 - c * c) * a)));
    this.aim(U, V.sub(s.wp[L], base), V.sub(elbow, base), s);
    s = this.solve();
    this.aim(L, V.sub(s.wp[E], s.wp[L]), V.sub(V.add(base, V.mul(d, dist)), s.wp[L]), s);
    return this;
  }
  aim(j, from, to, s) { const p = parents[j], w = Q.mul(Q.between(from, to), s.wq[j]); this.q[j] = p < 0 ? w : Q.mul(Q.inv(s.wq[p]), w); }
  /** Set an end joint's model-space turn away from its bind orientation. */
  face(name, r) { const j = J[name], s = this.solve(), p = parents[j]; this.q[j] = Q.mul(Q.inv(s.wq[p]), Q.mul(r, bind.wq[j])); return this; }
  /** Curl the fingers of one hand towards the palm. side: 1 left, -1 right. */
  curl(side, a, spread = 0) {
    const s = side > 0 ? 'l' : 'r';
    ['index', 'middle', 'ring', 'pinky', 'thumb'].forEach((f, k) => {
      for (let i = 1; i <= 3; i++) {
        const n = `${f}_0${i}_${s}`, d = V.norm(V.sub(at(`${f}_0${Math.min(3, i + 1)}_${s}`), at(`${f}_0${Math.max(1, i - (i === 3 ? 1 : 0))}_${s}`)));
        this.turn(n, Q.axis(V.cross(d, [0, -1, 0]), f === 'thumb' ? a * 0.5 : a * (0.7 + i * 0.2)));
        if (i === 1 && spread) this.turn(n, Q.axis([0, 1, 0], side * spread * (k - 1.5)));
      }
    });
    return this;
  }
}
