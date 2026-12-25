import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Btn, Ev } from '../contracts.ts';
import { box, type Brush } from '../collide.ts';
import { lineOfFire, newAim, shoulder, solveAim } from '../aim.ts';
import { aimPitch, aimYaw } from '../player.ts';
import { Brains, World, newCmd } from '../world.ts';

const make = (brushes: Brush[]) => {
  const w = new World({ brushes: [box('sand', 0, -0.5, 0, 200, 1, 200), ...brushes], anchors: [], spawn: { x: 0, y: 0, z: 0, yaw: 0 }, dummies: [] });
  const p = w.add(0, { x: 0, y: 0, z: 0, yaw: 0 });
  return { w, p, c: newCmd() };
};
type Rig = ReturnType<typeof make>;
/** The player goes last, so `w.see()` afterwards is their view. */
const run = ({ w, p, c }: Rig, n: number) => { for (let i = 0; i < n; i++) { w.step(); w.stepPlayer(p, c, 0); } };
/** Distance between the crosshair ray and where a spread-free, drop-free round from the eye ends up. */
function miss({ w, p }: Rig): number {
  const s = p.s, yaw = aimYaw(s), pitch = aimPitch(s), cam = { x: 0, y: 0, z: 0 }, hit = { x: 0, y: 0, z: 0 }, a = newAim();
  solveAim(s, yaw, pitch, w.col, w.see(), a);
  // Shoot along the solved angles only, as the gun does.
  const cp = Math.cos(a.pitch), far = newAim();
  Object.assign(far, { x: s.x + Math.sin(a.yaw) * cp * 100, y: s.y + s.eye - Math.sin(a.pitch) * 100, z: s.z + Math.cos(a.yaw) * cp * 100 });
  lineOfFire(s, far, w.col, w.see(), hit);
  shoulder(w.col, s.x, s.y + s.eye, s.z, yaw, pitch, s.cam, s.ads, cam);
  const kp = Math.cos(pitch), f = [Math.sin(yaw) * kp, -Math.sin(pitch), Math.cos(yaw) * kp], d = [hit.x - cam.x, hit.y - cam.y, hit.z - cam.z];
  const t = d[0] * f[0] + d[1] * f[1] + d[2] * f[2];
  return Math.hypot(d[0] - f[0] * t, d[1] - f[1] * t, d[2] - f[2] * t);
}

for (const ads of [0, Btn.ADS]) test(`third person shots land on the crosshair, ${ads ? 'aiming' : 'hip'}`, () => {
  for (const d of [3, 10, 40]) {
    const wall = make([box('mud', 0, 5, d + 0.5, 60, 10, 1)]);
    for (const [yaw, pitch] of [[0, 0], [0.3, -0.05], [-0.4, 0.02]]) {
      Object.assign(wall.c, { yaw, pitch, buttons: Btn.THIRD | ads });
      run(wall, 60);
      assert.ok(miss(wall) < 0.05, `wall at ${d} m: ${miss(wall)}`);
    }
    const man = make([]);
    man.w.add(1, { x: 0, y: 0, z: d, yaw: Math.PI }, Brains.still);
    man.c.buttons = Btn.THIRD | ads;
    // Put the camera ray, not the eye, on the target's chest.
    for (let k = 0; k < 90; k++) {
      const s = man.p.s, cam = { x: 0, y: 0, z: 0 };
      shoulder(man.w.col, s.x, s.y + s.eye, s.z, s.yaw, s.pitch, s.cam, s.ads, cam);
      man.c.yaw = Math.atan2(-cam.x, d - cam.z);
      man.c.pitch = Math.atan2(cam.y - 1.25, d - cam.z);
      run(man, 1);
    }
    const a = solveAim(man.p.s, man.p.s.yaw, man.p.s.pitch, man.w.col, man.w.see(), newAim());
    assert.equal(a.who, man.w.players[1].id, `crosshair is on the body at ${d} m`);
    assert.ok(miss(man) < 0.05, `body at ${d} m: ${miss(man)}`);
    // And a real shot from the real gun does hit it.
    man.c.buttons |= Btn.ADS;
    run(man, 30);
    const from = man.w.eventCount;
    man.c.buttons |= Btn.FIRE;
    run(man, 1);
    man.c.buttons &= ~Btn.FIRE;
    run(man, 20);
    man.w.step();
    let hit = false;
    for (let i = from; i < man.w.eventCount; i++) hit ||= man.w.events[i % man.w.events.length].type === Ev.HIT;
    assert.ok(hit, `shot hits at ${d} m`);
  }
});

test('a wall between the gun and the crosshair is reported where the round stops', () => {
  // Cover in front of the eye that the shoulder camera sees past.
  const r = make([box('concrete', -0.4, 1, 1.5, 1, 4, 0.4), box('mud', 0, 5, 20.5, 60, 10, 1)]);
  r.c.buttons = Btn.THIRD;
  run(r, 60);
  const a = solveAim(r.p.s, 0, 0, r.w.col, r.w.see(), newAim()), hit = { x: 0, y: 0, z: 0 };
  assert.ok(a.z > 19.9);
  assert.ok(lineOfFire(r.p.s, a, r.w.col, r.w.see(), hit) < 1);
  assert.ok(Math.abs(hit.z - 1.3) < 0.02, `stops at ${hit.z}`);
});
