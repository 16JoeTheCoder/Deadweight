import { Part, along, mix, mul, BARE, DARK, STEEL, IRON, RUST, OLIVE, PAINT, RUBBER, BRASS, COPPER, HAZARD, RED, LAMP, GLASS, ARC, FIRE, FIRE2, SOOT } from './kit.js';
const { sin, cos, PI, abs } = Math;
const S = [-1, 1];
/** anim: {prop:'rx'|'ry'|'rz'|'tx'|'ty'|'tz', from, to, shape:'wave'|'kick'|'spin'|'snap'} played by the viewer's "work it" button. */
const A = (prop, from, to, shape = 'wave', delay = 0) => ({ anim: { prop, from, to, shape, delay } });
const L = (node, at) => ({ link: { node, at } });
const child = (parent, extra = {}) => ({ parent, ...extra });

// 1 ─ the two-robot cannon
function thumper(far) {
  const P = (...a) => new Part(far, ...a), out = [];
  const base = P('base'); out.push(base);
  base.rod([0, 0, 0], [0, 0.06, 0], 0.46, IRON, 24).rod([0, 0.06, 0], [0, 0.1, 0], 0.4, STEEL, 24).rod([0, 0.1, 0], [0, 0.8, 0], 0.13, PAINT, 14, 0.1);
  for (let i = 0; i < 4; i++) { const a = PI / 4 + i * PI / 2; base.bar([sin(a) * 0.4, 0.07, cos(a) * 0.4], [sin(a) * 0.1, 0.55, cos(a) * 0.1], 0.05, 0.07, PAINT); base.bolts([[sin(a) * 0.42, 0.06, cos(a) * 0.42]], [0, 1, 0], 0.03); }
  const yaw = P('yaw', [0, 0.8, 0], A('ry', -0.5, 0.5)); out.push(yaw);
  yaw.rod([0, 0.8, 0], [0, 0.9, 0], 0.24, STEEL, 20);
  for (const s of S) { yaw.bx([s * 0.22, 1.09, 0.02], [0.05, 0.4, 0.3], PAINT).rod([s * 0.2, 1.22, 0.02], [s * 0.29, 1.22, 0.02], 0.065, BARE, 12); yaw.bar([s * 0.2, 0.9, 0.02], [0, 0.88, 0.02], 0.1, 0.05, PAINT); }
  // gunner's shoulder yoke and seat-side elevation wheel
  yaw.path([[0.25, 1.02, -0.05], [0.42, 0.98, -0.34], [0.42, 1.2, -0.5]], 0.022, IRON).rod([0.42, 1.2, -0.5], [0.42, 1.33, -0.52], 0.032, RUBBER);
  if (!far) for (let i = 0; i < 14; i++) { const a = i / 14 * PI * 2, b = (i + 1) / 14 * PI * 2; yaw.rod([-0.31, 1.0 + sin(a) * 0.11, cos(a) * 0.11], [-0.31, 1.0 + sin(b) * 0.11, cos(b) * 0.11], 0.012, BARE, 6); }
  for (let i = 0; i < 4; i++) { const a = i * PI / 2; yaw.rod([-0.31, 1.0, 0], [-0.31, 1.0 + sin(a) * 0.11, cos(a) * 0.11], 0.009, BARE, 5); }
  yaw.rod([-0.34, 1.0, 0], [-0.2, 1.0, 0], 0.028, IRON);
  const pitch = P('pitch', [0, 1.22, 0.02], child('yaw', A('rx', 0, -0.22))); out.push(pitch);
  pitch.bx([0, 1.22, -0.18], [0.3, 0.26, 0.62], OLIVE).bx([0, 1.37, -0.2], [0.18, 0.05, 0.4], STEEL).rod([0, 1.22, 0.13], [0, 1.22, 0.55], 0.115, IRON, 18).rod([0, 1.33, 0.05], [0, 1.33, 0.62], 0.035, BARE);
  pitch.bx([-0.14, 1.45, -0.05], [0.04, 0.12, 0.04], IRON).rod([-0.14, 1.53, -0.12], [-0.14, 1.53, 0.1], 0.03, DARK, 10, 0.03, GLASS);
  pitch.bolts(S.flatMap((s) => [[s * 0.15, 1.3, -0.4], [s * 0.15, 1.14, -0.4], [s * 0.15, 1.3, 0.05], [s * 0.15, 1.14, 0.05]]), [0.012, 0, 0]);
  const barrel = P('barrel', [0, 1.22, 0.5], child('pitch', A('tz', 0, -0.24, 'kick'))); out.push(barrel);
  barrel.rod([0, 1.22, 0.3], [0, 1.22, 1.55], 0.078, STEEL, 18, 0.066).rod([0, 1.22, 1.55], [0, 1.22, 1.62], 0.09, IRON, 18, 0.09, SOOT);
  for (const z of [0.72, 0.9]) barrel.rod([0, 1.22, z], [0, 1.22, z + 0.05], 0.092, IRON, 18);
  const lever = P('breech', [0.17, 1.22, -0.42], child('pitch', A('rx', 0, 1.3, 'snap', 0.35))); out.push(lever);
  lever.rod([0.15, 1.22, -0.42], [0.21, 1.22, -0.42], 0.05, BARE, 12).bar([0.21, 1.22, -0.42], [0.22, 1.45, -0.44], 0.035, 0.035, IRON).rod([0.18, 1.45, -0.44], [0.3, 1.45, -0.44], 0.028, RED);
  const shield = P('shield', [0, 1.22, 0.24], child('yaw')); out.push(shield);
  for (const s of S) { shield.bx([s * 0.36, 1.2, 0.26], [0.36, 0.56, 0.035], PAINT).bx([s * 0.6, 1.17, 0.2], [0.14, 0.46, 0.035], PAINT); shield.hazard([s * 0.2, 0.94, 0.285], [s * 0.54, 0.94, 0.285], 0.012, 0.06, 6); shield.bolts([[s * 0.22, 1.44, 0.28], [s * 0.5, 1.44, 0.28], [s * 0.5, 1.05, 0.28]], [0, 0, 1]); }
  shield.bx([0, 1.0, 0.26], [0.36, 0.16, 0.035], PAINT);
  // ready rack: the loader takes these by hand
  const rack = P('rack'); out.push(rack);
  rack.bx([-0.58, 0.2, -0.62], [0.34, 0.4, 0.5], OLIVE).hazard([-0.75, 0.38, -0.36], [-0.41, 0.38, -0.36], 0.02, 0.05, 5);
  for (let i = 0; i < 4; i++) { const x = -0.66 + (i % 2) * 0.16, z = -0.74 + (i >> 1) * 0.24, sh = P(`shell${i}`, [x, 0.4, z]); out.push(sh); sh.rod([x, 0.36, z], [x, 0.66, z], 0.052, BRASS, 12).rod([x, 0.66, z], [x, 0.76, z], 0.05, IRON, 12, 0.012).rod([x, 0.6, z], [x, 0.63, z], 0.056, RED, 12); }
  const brake = P('t2_brake', [0, 1.22, 1.62], child('barrel', { state: 't2' })); out.push(brake);
  brake.rod([0, 1.22, 1.6], [0, 1.22, 1.84], 0.11, IRON, 14, 0.11, SOOT); for (const s of S) for (const z of [1.66, 1.75]) brake.bx([s * 0.105, 1.22, z], [0.04, 0.11, 0.045], SOOT);
  const t2b = P('t2_tray', [0, 1.1, -0.6], child('pitch', { state: 't2' })); out.push(t2b);
  t2b.bx([0, 1.04, -0.66], [0.2, 0.04, 0.4], STEEL).rod([-0.04, 1.1, -0.84], [-0.04, 1.1, -0.52], 0.045, BRASS).rod([0.06, 1.1, -0.84], [0.06, 1.1, -0.52], 0.045, BRASS);
  const dmg = P('dmg_plate', [0, 1.2, 0.3], child('yaw', { state: 'dmg' })); out.push(dmg);
  dmg.bx([0.4, 1.3, 0.29], [0.24, 0.2, 0.02], SOOT, 0.3).bar([-0.55, 1.45, 0.3], [-0.2, 1.05, 0.3], 0.025, 0.01, SOOT).bar([-0.42, 1.3, 0.3], [-0.5, 1.0, 0.3], 0.02, 0.01, SOOT);
  dmg.path([[0.13, 1.33, 0.1], [0.3, 1.55, -0.1], [0.24, 1.25, -0.35]], 0.012, RUBBER);
  return out;
}

// 2 ─ harpoon reel (extends Harpoon winch), bumper
function harpoon(far) {
  const P = (...a) => new Part(far, ...a), out = [];
  const base = P('base'); out.push(base);
  base.bx([0, 0.3, 0.1], [0.9, 0.07, 0.34], IRON); for (const s of S) { base.bar([s * 0.38, 0.28, 0.02], [s * 0.38, -0.2, 0.06], 0.08, 0.1, IRON); base.bx([s * 0.3, 0.46, 0.05], [0.05, 0.28, 0.24], PAINT); base.bolts([[s * 0.42, 0.34, 0.2], [s * 0.42, 0.34, 0.0]]); }
  base.rod([0.3, 0.46, 0.05], [0.44, 0.46, 0.05], 0.1, OLIVE, 14).rod([0.44, 0.46, 0.05], [0.48, 0.46, 0.05], 0.06, IRON);
  const drum = P('drum', [0, 0.46, 0.05], A('rx', 0, 6.283, 'spin')); out.push(drum);
  drum.rod([-0.27, 0.46, 0.05], [0.27, 0.46, 0.05], 0.085, RUST, 16); for (const s of S) { drum.rod([s * 0.24, 0.46, 0.05], [s * 0.275, 0.46, 0.05], 0.17, STEEL, 20); drum.bolts([[s * 0.28, 0.58, 0.05], [s * 0.28, 0.34, 0.05], [s * 0.28, 0.46, 0.17], [s * 0.28, 0.46, -0.07]], [s, 0, 0], 0.018, IRON); }
  for (let i = 0; i < (far ? 3 : 13); i++) { const x = -0.21 + i * (far ? 0.2 : 0.035); drum.rod([x, 0.46, 0.05], [x + (far ? 0.1 : 0.026), 0.46, 0.05], 0.125, i & 1 ? STEEL : mix(STEEL, DARK, 0.3), 14); }
  const yaw = P('yaw', [0, 0.62, 0.28], A('ry', -0.35, 0.35)); out.push(yaw);
  yaw.rod([0, 0.34, 0.28], [0, 0.66, 0.28], 0.045, IRON).rod([0, 0.63, 0.28], [0, 0.68, 0.28], 0.12, STEEL, 16);
  yaw.bx([0, 0.73, 0.28], [0.12, 0.08, 0.74], PAINT); for (const s of S) yaw.rod([s * 0.075, 0.79, -0.08], [s * 0.075, 0.79, 0.66], 0.022, BARE);
  yaw.rod([0, 0.72, -0.1], [0, 0.72, 0.16], 0.07, OLIVE, 14).bar([0.06, 0.76, -0.06], [0.2, 0.86, -0.16], 0.03, 0.03, IRON).rod([0.2, 0.86, -0.16], [0.2, 0.96, -0.18], 0.028, RUBBER);
  const spear = P('spear', [0, 0.82, 0.4], child('yaw', A('tz', 0, 1.4, 'kick'))); out.push(spear);
  spear.rod([0, 0.82, -0.02], [0, 0.82, 0.86], 0.028, STEEL).rod([0, 0.82, 0.84], [0, 0.82, 1.08], 0.07, IRON, 8, 0.004).rod([0, 0.82, 0.02], [0, 0.82, 0.08], 0.05, RED);
  for (let i = 0; i < 3; i++) { const a = i / 3 * PI * 2; spear.bar([sin(a) * 0.022, 0.82 + cos(a) * 0.022, 0.92], [sin(a) * 0.13, 0.82 + cos(a) * 0.13, 0.76], 0.022, 0.022, BARE); }
  const cable = P('cable', [0.05, 0.585, 0.09], L('spear', [0, 0.82, 0.02])); out.push(cable); cable.rod([0.05, 0.585, 0.09], [0, 0.82, 0.02], 0.012, DARK);
  const t2 = P('t2_barbs', [0, 0.82, 0.8], child('spear', { state: 't2' })); out.push(t2);
  for (let i = 0; i < 3; i++) { const a = i / 3 * PI * 2 + PI / 3; t2.bar([sin(a) * 0.022, 0.82 + cos(a) * 0.022, 0.74], [sin(a) * 0.16, 0.82 + cos(a) * 0.16, 0.56], 0.02, 0.02, RED); }
  const dmg = P('dmg_fray', [0, 0.5, 0.1], { state: 'dmg' }); out.push(dmg);
  for (let i = 0; i < 9; i++) dmg.rod([-0.1 + i * 0.012, 0.58, 0.1], [-0.2 + i * 0.045, 0.66 + (i % 3) * 0.05, 0.2 + (i % 2) * 0.08], 0.014, BARE, 4);
  dmg.bar([0.09, 0.79, 0.3], [0.24, 0.9, 0.62], 0.03, 0.03, RUST).bx([0.3, 0.52, 0.185], [0.06, 0.12, 0.012], SOOT, 0.4);
  return out;
}

// 3 ─ ram plow with a lifting blade (extends Plough), bumper
function plow(far) {
  const P = (...a) => new Part(far, ...a), out = [];
  const frame = P('frame'); out.push(frame);
  frame.bx([0, -0.16, 0.16], [1.2, 0.13, 0.13], IRON); for (const s of S) { frame.bar([s * 0.45, -0.16, 0.16], [s * 0.45, -0.28, -0.3], 0.1, 0.1, IRON); frame.bx([s * 0.45, 0.1, 0.18], [0.09, 0.4, 0.1], IRON); frame.bolts([[s * 0.45, 0.24, 0.24], [s * 0.45, 0.02, 0.24], [s * 0.3, -0.16, 0.23]], [0, 0, 1], 0.022); }
  const blade = P('blade', [0, -0.22, 0.3], { anim: [{ prop: 'rx', from: 0, to: -0.3, shape: 'wave' }, { prop: 'ty', from: 0, to: 0.45, shape: 'wave' }] }); out.push(blade);
  // a V of curved plate: x sweeps back, the profile curls forward at the top
  const prof = [[-0.34, 0.66], [-0.22, 0.55], [-0.06, 0.5], [0.12, 0.52], [0.28, 0.6]], N = far ? 2 : 6;
  for (const s of S) {
    const at = (k, i, back = 0) => { const x = s * 1.12 * k / N, sweep = 0.34 * k / N; return [x, prof[i][0], prof[i][1] - sweep + 0.04 - back]; };
    for (let k = 0; k < N; k++) for (let i = 0; i < prof.length - 1; i++) {
      blade.quad(at(k, i), at(k + 1, i), at(k + 1, i + 1), at(k, i + 1), i === 0 ? BARE : (k + i) % 5 === 0 ? mix(PAINT, RUST, 0.45) : PAINT, 0, [0, 0, 1]);
      blade.quad(at(k, i, 0.035), at(k + 1, i, 0.035), at(k + 1, i + 1, 0.035), at(k, i + 1, 0.035), IRON, 0, [0, 0, -1]);
    }
    for (let i = 0; i < prof.length - 1; i++) blade.quad(at(N, i), at(N, i + 1), at(N, i + 1, 0.035), at(N, i, 0.035), IRON, 0, [s, 0, 0]);
    blade.hazard(at(0, 4, -0.01), at(N, 4, -0.01), 0.07, 0.06, far ? 4 : 10);
    blade.bar(at(0, 0, 0.0), at(N, 0, 0.0), 0.05, 0.07, STEEL);
    for (let k = 0; k < (far ? 3 : 6); k++) { const p = at((k + 0.5) * N / (far ? 3 : 6), 0); blade.rod(p, [p[0], p[1] - 0.05, p[2] + 0.17], 0.035, BARE, 6, 0.003); }
    for (const k of [0.3, 0.75]) blade.bar(at(k * N, 0, 0.06), at(k * N, 4, 0.06), 0.06, 0.07, IRON);
    blade.bar([s * 0.45, -0.2, 0.3], at(0.4 * N, 1, 0.08), 0.09, 0.09, IRON);
  }
  blade.bar([0, -0.34, 0.71], [0, 0.29, 0.65], 0.09, 0.07, STEEL);
  for (const s of S) { const r = P(`ram${s < 0 ? 'L' : 'R'}`, [s * 0.45, 0.22, 0.22], L('blade', [s * 0.45, -0.04, 0.42])); out.push(r); r.ram([s * 0.45, 0.22, 0.22], [s * 0.45, -0.04, 0.42], 0.045); frame.path([[s * 0.47, 0.22, 0.2], [s * 0.56, 0.1, 0.12], [s * 0.5, -0.1, 0.1]], 0.014, RUBBER); }
  for (const s of S) { const w = P(`t2_wing${s < 0 ? 'L' : 'R'}`, [s * 1.12, 0, 0.56], child('blade', { state: 't2' })); out.push(w); const q = [[s * 1.12, 0.3, 0.3], [s * 1.38, 0.26, 0.0], [s * 1.38, -0.3, 0.06], [s * 1.12, -0.34, 0.36]]; w.quad(...q, PAINT, 0, [s, 0, 1]); w.quad(...q.map((v) => [v[0] - s * 0.03, v[1], v[2] - 0.02]), IRON, 0, [-s, 0, -1]); w.path([...q, q[0]], 0.028, IRON).rod([s * 1.12, -0.36, 0.34], [s * 1.12, 0.33, 0.29], 0.04, BARE); }
  const dmg = P('dmg_gouge', [0, 0, 0.55], child('blade', { state: 'dmg' })); out.push(dmg);
  for (const [a, b] of [[[0.2, 0.15, 0.56], [0.55, -0.12, 0.45]], [[0.34, 0.2, 0.52], [0.7, -0.02, 0.41]], [[-0.75, -0.05, 0.34], [-0.5, 0.16, 0.45]]]) dmg.bar(a, b, 0.035, 0.012, SOOT);
  dmg.rod([-0.62, -0.3, 0.55], [-0.72, -0.4, 0.74], 0.04, RUST, 6, 0.02);
  return out;
}

// 4 ─ hand-aimed searchlight (extends Spotlights), front roof
function searchlight(far) {
  const P = (name, pivot = [0, 0, 0], o) => { const p = new Part(far, name, pivot, o); p.shift = [0.45, 0, 0]; return p; }, out = [];
  const base = P('base'); out.push(base);
  base.bx([0, 0.02, -0.12], [0.5, 0.035, 0.34], IRON).rod([0, 0.03, -0.12], [0, 0.17, -0.12], 0.06, PAINT).bolts([-0.2, 0.2].flatMap((x) => [[x, 0.04, 0], [x, 0.04, -0.24]]));
  base.path([[0.05, 0.05, -0.14], [0.22, 0.04, -0.3], [0.3, 0.02, -0.5]], 0.014, RUBBER);
  const yaw = P('yaw', [0, 0.17, -0.12], A('ry', -1.1, 1.1)); out.push(yaw);
  yaw.rod([0, 0.17, -0.12], [0, 0.22, -0.12], 0.09, STEEL, 16).bx([0, 0.23, -0.12], [0.5, 0.04, 0.09], IRON); for (const s of S) yaw.bx([s * 0.235, 0.37, -0.12], [0.035, 0.3, 0.07], IRON).rod([s * 0.21, 0.45, -0.12], [s * 0.28, 0.45, -0.12], 0.035, BARE);
  const head = P('head', [0, 0.45, -0.12], child('yaw', A('rx', 0.15, -0.3))); out.push(head);
  head.rod([0, 0.45, -0.32], [0, 0.45, -0.24], 0.1, IRON, 20, 0.19).rod([0, 0.45, -0.24], [0, 0.45, 0.03], 0.19, PAINT, 20, 0.2).rod([0, 0.45, 0.03], [0, 0.45, 0.07], 0.215, STEEL, 24).rod([0, 0.45, 0.07], [0, 0.45, 0.078], 0.18, LAMP, 24);
  for (let i = -1; i <= 1; i++) head.bar([i * 0.09, 0.27, 0.1], [i * 0.09, 0.63, 0.1], 0.012, 0.012, IRON); head.bar([-0.2, 0.45, 0.105], [0.2, 0.45, 0.105], 0.012, 0.012, IRON);
  for (let i = 0; i < 5; i++) head.rod([0, 0.45, -0.22 + i * 0.045], [0, 0.45, -0.205 + i * 0.045], 0.205, IRON, 20);
  head.path([[0.1, 0.38, -0.28], [0.12, 0.3, -0.46], [0.12, 0.34, -0.56]], 0.018, IRON).rod([0.06, 0.34, -0.56], [0.2, 0.34, -0.56], 0.028, RUBBER);
  const beam = P('fx_beam', [0, 0.45, 0.08], child('head', { state: 'fx', glow: 0.13 })); out.push(beam); beam.tube([0, 0.45, 0.09], [0, 0.45, 4.2], 0.18, 0.85, far ? 8 : 24, LAMP);
  const t2 = P('t2_twin', [0, 0.45, -0.12], child('head', { state: 't2' })); out.push(t2);
  for (const s of S) t2.rod([s * 0.34, 0.45, -0.2], [s * 0.34, 0.45, 0.0], 0.1, OLIVE, 16).rod([s * 0.34, 0.45, 0.0], [s * 0.34, 0.45, 0.015], 0.085, LAMP, 16).bar([s * 0.19, 0.45, -0.1], [s * 0.34, 0.45, -0.1], 0.04, 0.04, IRON);
  const dmg = P('dmg_lens', [0, 0.45, 0.08], child('head', { state: 'dmg' })); out.push(dmg);
  for (let i = 0; i < 4; i++) { const a = 0.2 + i * 0.4, c = a + 0.4; dmg.tri([0, 0.45, 0.083], [cos(a) * 0.185, 0.45 + sin(a) * 0.185, 0.083], [cos(c) * 0.185, 0.45 + sin(c) * 0.185, 0.083], SOOT, 0, [0, 0, 1]); }
  for (const [x, y] of [[-0.11, 0.13], [-0.14, -0.08], [0.04, -0.17]]) dmg.bar([0.03, 0.47, 0.087], [x, 0.45 + y, 0.087], 0.016, 0.004, DARK);
  return out;
}

// 5 ─ shock cage (extends Window cages), cab
function shockcage(far) {
  const P = (...a) => new Part(far, ...a), out = [];
  const cage = P('cage'); out.push(cage);
  const r = 0.018, W = (s, t) => [s * (0.82 - 0.14 * t), -0.22 + 0.58 * t, 0.8 - 0.6 * t], seg = [];
  const rail = (a, b) => { cage.rod(a, b, r, IRON, 8); seg.push([a, b]); };
  for (const t of [0, 0.5, 1]) rail(W(-1, t), W(1, t));
  for (const x of [-1, -0.34, 0.34, 1]) rail(W(x, 0), W(x, 1));
  for (const s of S) {
    const x0 = s * 0.93, x1 = s * 0.73;
    rail([x0, -0.2, 0.72], [x0, -0.2, -0.66]); rail([x1, 0.36, 0.2], [x1, 0.36, -0.68]);
    for (const [z0, z1] of [[0.72, 0.2], [0.26, 0.08], [-0.24, -0.3], [-0.66, -0.68]]) rail([x0, -0.2, z0], [x1, 0.36, z1]);
    rail([x1, 0.36, 0.2], [x1, 0.45, -0.1]); rail([x1, 0.45, -0.1], [x1, 0.45, -0.6]); rail([x1, 0.45, -0.6], [x1, 0.36, -0.68]);
    // ceramic stand-offs keep the live cage off the body
    for (const [px, py, pz] of [[x0, -0.2, 0.5], [x0, -0.2, -0.5], [x1, 0.45, -0.2], [x1, 0.45, -0.55]]) { const q = [px - s * 0.09, py - 0.02, pz]; cage.rod(q, [px, py, pz], 0.016, IRON, 6); for (const k of [0.3, 0.55, 0.8]) { const c = along(q, [px, py, pz], k); cage.rod(c, along(q, [px, py, pz], k + 0.12), 0.042, [0.8, 0.77, 0.68], 10); } }
  }
  const box = P('pack', [0, 0.15, -1.17]); out.push(box);
  box.bx([0, 0.12, -1.17], [0.62, 0.2, 0.24], OLIVE).hazard([-0.31, 0.12, -1.3], [0.31, 0.12, -1.3], 0.014, 0.08, 7);
  for (const s of S) { box.rod([s * 0.2, 0.22, -1.17], [s * 0.2, 0.36, -1.17], 0.03, IRON); for (let i = 0; i < 4; i++) box.rod([s * 0.2, 0.24 + i * 0.03, -1.17], [s * 0.2, 0.255 + i * 0.03, -1.17], 0.075 - i * 0.008, COPPER, 14); box.rod([s * 0.2, 0.36, -1.17], [s * 0.2, 0.42, -1.17], 0.045, BARE, 12, 0.03); box.path([[s * 0.31, 0.15, -1.15], [s * 0.6, 0.3, -1.0], [s * 0.73, 0.36, -0.68]], 0.016, RED); }
  const lamp = P('charge', [0, 0.24, -1.17]); out.push(lamp); lamp.rod([0, 0.22, -1.17], [0, 0.29, -1.17], 0.035, ARC, 10, 0.02);
  const arc = P('fx_arc', [0, 0, 0], { state: 'fx', glow: 1, anim: { shape: 'flicker' } }); out.push(arc);
  let h = 7; const rnd = () => (h = (h * 48271) % 2147483647) / 2147483647 - 0.5;
  const bolt = (a, b, n) => { let p = a; for (let i = 1; i <= n; i++) { const q = i === n ? b : along(a, b, i / n).map((v) => v + rnd() * 0.14); arc.rod(p, q, 0.007, ARC, 4); p = q; } };
  seg.forEach(([a, b], i) => i % (far ? 5 : 2) === 0 && bolt(a, b, 5)); bolt([-0.2, 0.42, -1.17], [0.2, 0.42, -1.17], 6);
  const t2 = P('t2_spikes', [0, 0, 0], { state: 't2' }); out.push(t2);
  for (const s of S) for (let i = 0; i < 6; i++) { const z = 0.55 - i * 0.22; t2.rod([s * 0.93, -0.2, z], [s * 1.19, -0.27, z], 0.032, BARE, 6, 0.002); }
  const dmg = P('dmg_broken', [0, 0, 0], { state: 'dmg' }); out.push(dmg);
  dmg.path([W(0.34, 0.5), [0.45, 0.2, 0.75], [0.62, -0.05, 0.92]], r, RUST).path([[0.93, -0.2, -0.1], [1.12, -0.34, -0.2], [1.08, -0.5, -0.35]], 0.012, RED);
  return out;
}

// 6 ─ exhaust stacks that belch fire at climbers (extends Flame thrower), one per side
function stacks(far) {
  const P = (...a) => new Part(far, ...a), out = [];
  const pipe = P('pipe'); out.push(pipe);
  pipe.path([[-0.62, -0.45, -0.7], [0.0, -0.42, -0.92], [0.06, -0.3, -0.98], [0.06, 0.34, -0.98]], 0.06, RUST, 12);
  pipe.rod([0.06, 0.34, -0.98], [0.06, 1.3, -0.98], 0.085, IRON, 16).rod([0.06, 1.3, -0.98], [0.06, 1.55, -0.98], 0.068, mix(STEEL, RUST, 0.4), 16, 0.068, SOOT);
  // perforated heat shield on the outside
  for (let i = 0; i < 9; i++) { const y = 0.42 + i * 0.095; for (let k = -2; k <= 2; k++) { if (far && (i % 3 || k % 2)) continue; const a = k * 0.42; pipe.bx([0.06 + cos(a) * 0.11, y, -0.98 + sin(a) * 0.11], [0.014, far ? 0.25 : 0.05, 0.03], STEEL); } }
  for (const y of [0.4, 1.22]) pipe.rod([0.06, y, -0.98], [0.06, y + 0.035, -0.98], 0.125, BARE, 16).bar([0.04, y, -0.98], [-0.12, y, -0.98], 0.05, 0.035, IRON);
  pipe.bx([0.06, 0.16, -0.98], [0.2, 0.2, 0.2], OLIVE).path([[0.14, 0.22, -0.9], [0.2, 0.6, -0.87], [0.12, 1.5, -0.93]], 0.012, COPPER).rod([0.12, 1.5, -0.93], [0.08, 1.57, -0.97], 0.018, BRASS);
  const flap = P('flap', [0.06, 1.57, -1.05], A('rx', 0, -1.2)); out.push(flap); flap.rod([0.06, 1.57, -0.98], [0.06, 1.59, -0.98], 0.082, IRON, 16).bar([0.06, 1.57, -1.04], [0.06, 1.57, -1.08], 0.04, 0.03, STEEL);
  const fire = P('fx_fire', [0.06, 1.56, -0.98], { state: 'fx', glow: 0.9, anim: { shape: 'flame' } }); out.push(fire);
  fire.tube([0.06, 1.56, -0.98], [0.06, 1.9, -0.96], 0.07, 0.19, 8, FIRE); fire.tube([0.06, 1.9, -0.96], [0.08, 2.45, -0.9], 0.19, 0.01, 8, FIRE); fire.tube([0.06, 1.57, -0.98], [0.07, 2.1, -0.95], 0.05, 0.01, 6, FIRE2);
  const t2 = P('t2_side', [0.06, 1.0, -0.98], { state: 't2' }); out.push(t2);
  t2.path([[0.1, 0.95, -0.98], [0.24, 1.05, -0.98], [0.3, 1.18, -0.98]], 0.042, IRON, 10).rod([0.3, 1.18, -0.98], [0.33, 1.26, -0.98], 0.055, COPPER, 10, 0.07, SOOT);
  const dmg = P('dmg_split', [0.06, 0.9, -0.87], { state: 'dmg' }); out.push(dmg);
  dmg.bar([0.1, 0.65, -0.89], [0.14, 1.05, -0.9], 0.02, 0.008, SOOT).bx([0.19, 0.88, -0.98], [0.02, 0.14, 0.12], SOOT, 0.35).bar([0.18, 0.5, -0.98], [0.3, 0.36, -1.02], 0.012, 0.06, STEEL);
  return out;
}

// 7 ─ arm socket: a robot plugs its own arm into the gun (new; "your body is your arsenal"), rear bed rail
function armsocket(far) {
  const P = (...a) => new Part(far, ...a), out = [];
  const base = P('base'); out.push(base);
  base.bx([0.38, 0.4, 0], [0.14, 0.05, 0.3], IRON).bar([0.38, 0.0, 0], [0.38, 0.38, 0], 0.07, 0.07, IRON).bar([0.38, 0.06, 0], [0.1, 0.0, 0], 0.06, 0.06, IRON).rod([0.38, 0.42, 0], [0.38, 0.9, 0], 0.045, PAINT).bolts([[0.38, 0.43, 0.11], [0.38, 0.43, -0.11]]);
  const yaw = P('yaw', [0.38, 0.9, 0], { ry: 2.36, ...A('ry', -0.8, 0.8) }); out.push(yaw);
  yaw.rod([0.38, 0.88, 0], [0.38, 0.95, 0], 0.085, STEEL, 16); for (const s of S) yaw.bx([0.38 + s * 0.09, 1.02, 0], [0.025, 0.18, 0.12], IRON);
  const gun = P('gun', [0.38, 1.06, 0], child('yaw', A('rx', 0.05, -0.2))); out.push(gun);
  gun.bx([0.38, 1.08, 0.04], [0.14, 0.16, 0.44], OLIVE).rod([0.38, 1.1, 0.24], [0.38, 1.1, 0.8], 0.028, STEEL).rod([0.38, 1.1, 0.3], [0.38, 1.1, 0.54], 0.048, IRON, 12).rod([0.38, 1.1, 0.78], [0.38, 1.1, 0.86], 0.042, IRON, 12, 0.042, SOOT);
  gun.bx([0.52, 1.06, 0.02], [0.13, 0.18, 0.2], OLIVE).hazard([0.59, 1.0, -0.07], [0.59, 1.0, 0.11], 0.008, 0.04, 4);
  // the socket: a robot's shoulder coupling, empty until someone gives up an arm
  gun.rod([0.38, 1.08, -0.18], [0.38, 1.08, -0.28], 0.085, BARE, 18).rod([0.38, 1.08, -0.28], [0.38, 1.08, -0.3], 0.055, SOOT, 14);
  for (let i = 0; i < 4; i++) { const a = i * PI / 2 + PI / 4; gun.bar([0.38 + sin(a) * 0.08, 1.08 + cos(a) * 0.08, -0.26], [0.38 + sin(a) * 0.11, 1.08 + cos(a) * 0.11, -0.34], 0.025, 0.025, HAZARD); }
  const cable = P('cables', [0.38, 1.0, -0.2], child('gun')); out.push(cable); for (const s of S) cable.path([[0.38 + s * 0.07, 1.04, -0.22], [0.38 + s * 0.13, 0.94, -0.12], [0.38 + s * 0.07, 1.0, 0.1]], 0.012, s < 0 ? RED : RUBBER);
  const arm = P('fx_arm', [0.38, 1.08, -0.3], child('gun', { state: 'fx' })); out.push(arm);
  const skin = [0.5, 0.52, 0.54], a0 = [0.38, 1.08, -0.3], el = [0.56, 0.9, -0.5], hand = [0.44, 0.96, -0.2];
  arm.rod(a0, [0.4, 1.06, -0.36], 0.07, DARK, 12).rod([0.4, 1.06, -0.36], el, 0.055, skin, 10, 0.045).rod(el, along(el, hand, 0.82), 0.048, skin, 10, 0.034).rod([0.53, 0.9, -0.5], [0.59, 0.9, -0.5], 0.052, DARK, 10).bx(hand, [0.07, 0.08, 0.1], DARK);
  const t2 = P('t2_shield', [0.38, 1.1, 0.2], child('gun', { state: 't2' })); out.push(t2);
  for (const s of S) t2.bx([0.38 + s * 0.17, 1.12, 0.26], [0.2, 0.32, 0.025], PAINT).bolts([[0.38 + s * 0.23, 1.23, 0.275], [0.38 + s * 0.23, 1.01, 0.275]], [0, 0, 1]); t2.bx([0.38, 1.24, 0.26], [0.14, 0.08, 0.025], PAINT);
  const dmg = P('dmg_spark', [0.38, 1.1, -0.2], child('gun', { state: 'dmg' })); out.push(dmg);
  dmg.bx([0.3, 1.12, 0.08], [0.02, 0.1, 0.16], SOOT, 0.3); for (let i = 0; i < 7; i++) dmg.rod([0.32, 1.06, -0.2], [0.24 + (i % 3) * 0.02, 0.98 + i * 0.035, -0.3 + (i % 4) * 0.05], 0.004, FIRE2, 4);
  return out;
}

// 8 ─ man-sling: throws a robot onto a giant's weak point (new), tail
function sling(far) {
  const P = (...a) => new Part(far, ...a), out = [];
  const base = P('base'); out.push(base);
  base.bx([0, 0.3, 0.1], [1.5, 0.08, 0.14], IRON); for (const s of S) { base.bar([s * 0.34, 0.3, 0.12], [s * 0.34, -0.14, 0.04], 0.09, 0.09, IRON); base.bx([s * 0.3, 0.45, 0.1], [0.06, 0.32, 0.22], PAINT).rod([s * 0.27, 0.52, 0.1], [s * 0.37, 0.52, 0.1], 0.065, BARE, 14); base.bar([s * 0.68, 0.32, 0.12], [s * 0.68, 0.3, 0.8], 0.07, 0.07, IRON).bolts([[s * 0.68, 0.37, 0.12], [s * 0.45, 0.35, 0.1]], [0, 1, 0], 0.022); }
  base.bx([-0.55, 0.45, 0.1], [0.22, 0.2, 0.22], OLIVE).rod([-0.44, 0.45, 0.1], [-0.32, 0.45, 0.1], 0.05, STEEL).hazard([-0.75, 0.3, 0.02], [0.75, 0.3, 0.02], 0.02, 0.07, 12);
  const arm = P('arm', [0, 0.52, 0.1], A('rx', 0, -0.85, 'kick')); out.push(arm);
  arm.rod([-0.29, 0.52, 0.1], [0.29, 0.52, 0.1], 0.04, IRON, 12);
  for (const s of S) { arm.bar([s * 0.2, 0.52, 0.1], [s * 0.2, 0.62, 1.22], 0.06, 0.09, PAINT); for (let i = 1; i < 6; i++) arm.rod([s * 0.2, 0.52 + i * 0.0167, 0.1 + i * 0.187], [s * 0.235, 0.52 + i * 0.0167, 0.1 + i * 0.187], 0.022, DARK, 8); }
  for (const z of [0.45, 0.85]) arm.bar([-0.2, 0.52 + (z - 0.1) * 0.09, z], [0.2, 0.52 + (z - 0.1) * 0.09, z], 0.05, 0.05, IRON);
  arm.bx([0, 0.66, 1.26], [0.56, 0.05, 0.42], STEEL).bx([0, 0.76, 1.47], [0.56, 0.2, 0.05], STEEL); for (const s of S) { arm.bx([s * 0.3, 0.72, 1.26], [0.045, 0.12, 0.42], PAINT).path([[s * 0.17, 0.7, 1.12], [s * 0.17, 0.82, 1.2], [s * 0.17, 0.7, 1.3]], 0.016, RED); }
  arm.hazard([-0.28, 0.69, 1.06], [0.28, 0.69, 1.06], 0.03, 0.02, 7);
  for (const s of S) { const lo = [s * 0.68, 0.38, 0.78], hi = [s * 0.25, 0.56, 0.52], n = s < 0 ? 'L' : 'R'; base.rod([s * 0.68, 0.3, 0.78], lo, 0.045, IRON);
    const sp = P(`spring${n}`, lo, L('arm', hi)); out.push(sp); sp.spring(lo, hi, 0.055, 0.013, 6, mix(STEEL, RUST, 0.25));
    const hot = P(`t2_spring${n}`, [s * 0.68, 0.38, 0.45], { state: 't2', ...L('arm', [s * 0.25, 0.545, 0.36]) }); out.push(hot); hot.spring([s * 0.68, 0.38, 0.45], [s * 0.25, 0.545, 0.36], 0.05, 0.012, 6, RED); }
  const latch = P('latch', [0.42, 0.45, 0.1], A('rz', 0, -0.9, 'snap')); out.push(latch); latch.bar([0.42, 0.45, 0.1], [0.56, 0.68, 0.1], 0.035, 0.035, IRON).rod([0.53, 0.68, 0.1], [0.63, 0.68, 0.1], 0.03, RED);
  const dmg = P('dmg_bent', [0.2, 0.6, 0.9], child('arm', { state: 'dmg' })); out.push(dmg);
  dmg.bar([0.235, 0.53, 0.3], [0.24, 0.6, 0.9], 0.008, 0.035, SOOT).bx([-0.1, 0.695, 1.3], [0.2, 0.008, 0.16], SOOT, 0.1).path([[0.17, 0.7, 1.12], [0.3, 0.6, 1.0], [0.32, 0.42, 0.95]], 0.012, RED);
  return out;
}

/** at: mount point on the truck (game model metres). `mount` is a shared/upgrades.ts Mount name, or a new one. */
export const MODULES = [
  { id: 'thumper', name: 'Thumper', mount: 'GUNPOST (new)', at: [[0, 0.74, -1.55]], build: thumper },
  { id: 'harpoon', name: 'Harpoon reel', mount: 'BUMPER', at: [[0, 0.72, 2.5]], build: harpoon },
  { id: 'plow', name: 'Ram plow', mount: 'BUMPER', at: [[0, 0.72, 2.5]], build: plow },
  { id: 'searchlight', name: 'Searchlight', mount: 'ROOF_F', at: [[0, 1.8, 0.1]], build: searchlight },
  { id: 'shockcage', name: 'Shock cage', mount: 'CAB', at: [[0, 1.4, 0.2]], build: shockcage },
  { id: 'stacks', name: 'Fire stacks', mount: 'LEFT + RIGHT', at: [[0.94, 0.8, 0], [-0.94, 0.8, 0]], build: stacks },
  { id: 'armsocket', name: 'Arm socket', mount: 'BED_RR (or BED_RL)', at: [[0.45, 0.76, -2.15]], build: armsocket },
  { id: 'sling', name: 'Man-sling', mount: 'TAIL', at: [[0, 0.85, -2.64]], build: sling },
];
