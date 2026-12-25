import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Btn, MOVE_NAMES } from '../contracts.ts';
import { World, newCmd } from '../world.ts';
import { SLICE1 } from './slice1-course.ts';

type Trace = { segs: [number, number, number, number, string][]; pos: [number, number, number, number, string][] };
const traces: Record<string, Trace> = JSON.parse(fs.readFileSync(new URL('./fixtures/slice1-traces.json', import.meta.url), 'utf8'));
/** Allowed drift in metres (horizontal, vertical) from Slice 1's 120 Hz physics engine. */
const LIMIT: Record<string, [number, number]> = {
  walk: [0.1, 0.02], sprint_jump: [0.15, 0.12], air_control: [0.35, 0.12], slide: [0.3, 0.02],
  slide_jump: [0.35, 0.12], ramp_slide: [0.6, 0.35], 
  // Slice 1 dropped you when your centre passed an edge; now the whole footprint has to leave it.
  deck_gap: [0.7, 0.4],
};
for (const [name, limit] of Object.entries(LIMIT)) {
  test(`moves like slice1: ${name}`, () => {
    const { segs, pos } = traces[name];
    const w = new World({ brushes: SLICE1, anchors: [], spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] });
    const p = w.add(0, { x: pos[0][0], y: pos[0][1], z: pos[0][2], yaw: segs[0][3] });
    const c = newCmd();
    let i = 0, h = 0, v = 0, at = '';
    for (const [t, mx, mz, yaw, f] of segs) {
      Object.assign(c, { mx, mz, yaw });
      c.buttons = (f.includes('j') ? Btn.JUMP : 0) | (f.includes('s') ? Btn.SPRINT : 0) | (f.includes('c') ? Btn.SLIDE : 0);
      for (let k = 0; k < Math.round(t * 60); k++) {
        w.stepPlayer(p, c, 0);
        w.step();
        const q = pos[++i], e = Math.hypot(p.s.x - q[0], p.s.z - q[2]), y = Math.abs(p.s.y - q[1]);
        if (e > h) { h = e; at = `tick ${i} ${MOVE_NAMES[p.s.move]} vs ${q[4]}, speed ${Math.hypot(p.s.vx, p.s.vz).toFixed(2)} vs ${q[3]}`; }
        v = Math.max(v, y);
      }
    }
    console.log(`${name}: horizontal ${h.toFixed(3)} m, vertical ${v.toFixed(3)} m (${at})`);
    assert.ok(h <= limit[0] && v <= limit[1], `drift ${h.toFixed(3)} / ${v.toFixed(3)} at ${at}`);
  });
}
