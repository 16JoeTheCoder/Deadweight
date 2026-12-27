// What the magnet can pull: bent scrap and ammunition tins beside the road, a thin line around what can come now, and its flight into the bed.
// One draw for each of the two shapes, and one more for the lines while something is in reach.
import { Constants } from '@babylonjs/core/Engines/constants';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { LOOT, PULLING, Pull, along, canPull, inReach, pullsFor } from '@shared/magnet-loot';
import { TRUCK_POSE, type ClientSession, type View } from '@shared/net';
import { Up } from '@shared/upgrades';
import { forgeToMesh } from './crate-view';
import type { Effects } from './fx';
import { Forge, type V } from './forge';
import type { Stage } from './stage';
import { Swarm } from './swarm';

const STEEL: V = [0.5, 0.5, 0.49], RUST: V = [0.4, 0.23, 0.14], PAINT: V = [0.62, 0.5, 0.2], OLIVE: V = [0.25, 0.29, 0.16], BRASS: V = [0.74, 0.56, 0.24], DARK: V = [0.14, 0.14, 0.14];
/** A gear, a length of pipe and a bent plate: one handful. */
function scrap(f: Forge): void {
  f.tube([-0.1, 0.05, 0.02], [-0.07, 0.13, 0.03], 0.17, 0.17, 9, STEEL); f.tube([-0.075, 0.125, 0.03], [-0.065, 0.15, 0.033], 0.07, 0.06, 7, DARK);
  for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.283; f.box([-0.085 + Math.cos(a) * 0.185, 0.09, 0.025 + Math.sin(a) * 0.185], [0.06, 0.07, 0.06], STEEL); }
  f.tube([0.02, 0.06, -0.26], [0.26, 0.12, 0.2], 0.045, 0.045, 7, RUST); f.tube([0.24, 0.115, 0.16], [0.28, 0.125, 0.24], 0.065, 0.065, 6, STEEL);
  f.box([0.13, 0.17, -0.06], [0.34, 0.025, 0.24], PAINT, 0, 0.35);
}
/** A tin with its lid ajar and the belt looking out. */
function tin(f: Forge): void {
  f.box([0, 0.12, 0], [0.18, 0.24, 0.36], OLIVE); f.box([0, 0.255, 0.02], [0.2, 0.035, 0.38], OLIVE, 0, 0.1); f.box([0, 0.3, 0], [0.03, 0.03, 0.16], DARK);
  f.box([0.093, 0.13, 0], [0.006, 0.08, 0.2], PAINT);
  for (let i = 0; i < 6; i++) f.tube([0.11 + i * 0.012, 0.2 - i * 0.032, -0.1], [0.11 + i * 0.012, 0.2 - i * 0.032, 0.03], 0.013, 0.011, 5, BRASS);
}

export class LootView {
  private readonly shapes: Swarm[]; private readonly rims: Swarm[];
  private readonly stage: Stage;
  private time = 0;
  /** Something can come now. */
  near = false;
  constructor(stage: Stage) {
    this.stage = stage;
    const make = (name: string, build: (f: Forge) => void, white = false): Swarm => { const f = new Forge(); build(f); if (white) f.c.fill(1); return new Swarm(forgeToMesh(stage, name, f), LOOT); };
    const line = (name: string, build: (f: Forge) => void): Swarm => {
      const s = make(name, build, true), m = new StandardMaterial(`${name}-line`, stage.scene);
      // The same shape a little larger and inside out: only its edge shows around the thing itself.
      s.mesh.material?.dispose(); s.mesh.material = m; m.disableLighting = true; m.emissiveColor = new Color3(1, 1, 1); m.sideOrientation = Constants.MATERIAL_ClockWiseSideOrientation;
      s.mesh.receiveShadows = false;
      return s;
    };
    const kit = (f: Forge): void => f.box([0, 0.22, 0], [0.72, 0.46, 0.52], STEEL, 0, 0, 0.1);
    this.shapes = [make('loot-scrap', scrap), make('loot-tin', tin)];
    this.rims = [line('loot-scrap-rim', scrap), line('loot-tin-rim', tin), line('loot-kit-rim', kit)];
  }

  update(c: ClientSession, fx: Effects, turn: (crate: number) => number, dt: number): void {
    this.time += dt; this.near = false;
    const me = c.self as View, s = c.s, able = canPull(s), v = able ? c.trucks[pullsFor(s)] : undefined;
    const slow = !!v?.present && Math.hypot(v.now[TRUCK_POSE.VX], v.now[TRUCK_POSE.VX + 2]) <= PULLING.fast, ey = me.y + s.eye, cam = this.stage.camera.position;
    for (let i = 0; i < c.loot.length; i++) {
      const q = c.loot[i];
      if (!q.live) continue;
      if (q.by >= 0) {
        const p: View | undefined = q.by === c.id ? me : c.remotes.get(q.by)?.view;
        if (!p) continue;
        const hy = p.y + 1.15;
        if (q.t < 0) { q.t = 0; q.dx = q.x - p.x; q.dy = q.y - hy; q.dz = q.z - p.z; }
        const ox = q.x, oy = q.y, oz = q.z;
        q.t += dt; along(q, p.x, hy, p.z);
        const l = Math.hypot(q.x - ox, q.y - oy, q.z - oz);
        if (l > 0.01) fx.tow(q.x, q.y + 0.1, q.z, (q.x - ox) / l, (q.y - oy) / l, (q.z - oz) / l, Math.min(1.6, l * 5), 0.09, 0.45);
        this.put(this.shapes[q.kind], q.x, q.y, q.z, this.time * 9 + i, 1, 1, 1, 1);
        continue;
      }
      if (Math.hypot(q.x - cam.x, q.z - cam.z) > 90) continue;
      // Now and then a glint runs over it.
      const g = Math.max(0, Math.sin(this.time * 2.1 + i * 1.7) - 0.9) * 10;
      this.put(this.shapes[q.kind], q.x, q.y, q.z, i * 2.4, 1.35, 1 + g * 0.6, 1 + g * 0.55, 1 + g * 0.45);
      if (slow && inReach(me.x, ey, me.z, me.yaw, me.pitch, q.x, q.y, q.z)) this.rim(this.rims[q.kind], q.x, q.y, q.z, i * 2.4, 1.35, q.kind === Pull.AMMO ? 0.13 : 0.16, 0.12);
    }
    if (slow) for (let i = 0; i < c.crates.length; i++) { const q = c.crates[i]; if (q.live && q.by < 0 && !q.price && (q.up & 63) === Up.PARTS && inReach(me.x, ey, me.z, me.yaw, me.pitch, q.x, q.y, q.z)) this.rim(this.rims[2], q.x, q.y, q.z, turn(i), 1, 0.05, 0.2); }
    for (const w of this.shapes) w.flush(); for (const w of this.rims) w.flush();
  }
  private put(w: Swarm, x: number, y: number, z: number, turn: number, k: number, r: number, g: number, b: number): void { const a = Math.cos(turn) * k, o = Math.sin(turn) * k; w.add(a, 0, -o, 0, k, 0, o, 0, a, x, y, z, r, g, b, 1); }
  private rim(w: Swarm, x: number, y: number, z: number, turn: number, k: number, more: number, up: number): void {
    this.near = true;
    // Thick enough to see from afar, warm like a lamp on metal.
    const eye = this.stage.camera.position, far = 1 + Math.min(1, Math.hypot(x - eye.x, z - eye.z) / 14), b = 0.82 + 0.18 * Math.sin(this.time * 4);
    this.put(w, x, y - up * 0.22 * far, z, turn, k * (1 + more * far), 0.95 * b, 0.78 * b, 0.46 * b);
  }
}
