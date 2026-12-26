// Any skeleton: forward kinematics, model-space turns, two-bone IK and clip sampling.
import { V, Q } from './rig.mjs';
export function skeleton(bones) {
  const names = bones.map((b) => b.name), parents = bones.map((b) => b.parent), bind = { wq: bones.map((b) => b.wq), wp: bones.map((b) => b.wp) };
  const restR = bones.map((b) => (b.parent < 0 ? b.wq : Q.mul(Q.inv(bones[b.parent].wq), b.wq)));
  const restT = bones.map((b) => (b.parent < 0 ? b.wp : Q.rot(Q.inv(bones[b.parent].wq), V.sub(b.wp, bones[b.parent].wp))));
  return { names, parents, bind, restR, restT, id: Object.fromEntries(names.map((n, i) => [n, i])) };
}
export class Rigging {
  constructor(sk) { this.sk = sk; this.q = sk.restR.map((q) => [...q]); this.t = sk.restT.map((t) => [...t]); }
  solve() { const { parents } = this.sk, wq = [], wp = []; for (let j = 0; j < parents.length; j++) { const p = parents[j]; if (p < 0) { wq[j] = this.q[j]; wp[j] = this.t[j]; } else { wq[j] = Q.mul(wq[p], this.q[j]); wp[j] = V.add(wp[p], Q.rot(wq[p], this.t[j])); } } return { wq, wp }; }
  turn(name, r) { const j = this.sk.id[name]; if (j === undefined) throw new Error(`No bone ${name}`); const p = this.sk.parents[j], P = p < 0 ? Q.id() : this.sk.bind.wq[p]; this.q[j] = Q.mul(Q.mul(Q.mul(Q.inv(P), r), P), this.q[j]); return this; }
  e(name, p, y, r) { return this.turn(name, Q.euler(p, y, r)); }
  move(name, d) { const j = this.sk.id[name], p = this.sk.parents[j], P = p < 0 ? Q.id() : this.sk.bind.wq[p]; this.t[j] = V.add(this.t[j], Q.rot(Q.inv(P), d)); return this; }
  pos(name) { return this.solve().wp[this.sk.id[name]]; }
  /** Bring `end` to goal by bending upper and lower, elbow towards where it already points (or `pole`). */
  reach(upper, lower, end, goal, pole) {
    const { id, parents } = this.sk, U = id[upper], L = id[lower], E = id[end];
    let s = this.solve();
    const a = V.len(V.sub(s.wp[L], s.wp[U])), b = V.len(V.sub(s.wp[E], s.wp[L])), base = s.wp[U];
    let d = V.sub(goal, base); const dist = Math.max(Math.abs(a - b) * 1.01, Math.min(V.len(d), (a + b) * 0.999)); d = V.norm(d);
    const c = Math.max(-1, Math.min(1, (a * a + dist * dist - b * b) / (2 * a * dist)));
    let side = pole ?? V.sub(s.wp[L], V.lerp(base, s.wp[E], 0.5));
    side = V.norm(V.sub(side, V.mul(d, V.dot(side, d))));
    const elbow = V.add(base, V.add(V.mul(d, c * a), V.mul(side, Math.sqrt(1 - c * c) * a)));
    const aim = (j, from, to) => { const p = parents[j], w = Q.mul(Q.between(from, to), s.wq[j]); this.q[j] = p < 0 ? w : Q.mul(Q.inv(s.wq[p]), w); };
    aim(U, V.sub(s.wp[L], base), V.sub(elbow, base)); s = this.solve();
    aim(L, V.sub(s.wp[E], s.wp[L]), V.sub(V.add(base, V.mul(d, dist)), s.wp[L]));
    return this;
  }
}
export function sampleRig(sk, clip, fps = 24) {
  const frames = Math.round(clip.duration * fps) + 1, poses = [];
  for (let f = 0; f < frames; f++) { const r = new Rigging(sk); clip.fn(f === frames - 1 ? 0 : f / (frames - 1), r); poses.push(r); }
  for (let f = 1; f < frames; f++) poses[f].q = poses[f].q.map((q, j) => (q.reduce((s, v, k) => s + v * poses[f - 1].q[j][k], 0) < 0 ? q.map((v) => -v) : q));
  const tracks = [];
  sk.names.forEach((_, j) => {
    if (poses.some((p) => p.q[j].some((v, k) => Math.abs(v - sk.restR[j][k]) > 1e-5))) tracks.push({ node: j, path: 'rotation', values: Float32Array.from(poses.flatMap((p) => p.q[j])) });
    if (poses.some((p) => p.t[j].some((v, k) => Math.abs(v - sk.restT[j][k]) > 1e-5))) tracks.push({ node: j, path: 'translation', values: Float32Array.from(poses.flatMap((p) => p.t[j])) });
  });
  return { name: clip.name, duration: clip.duration, frames, tracks };
}
