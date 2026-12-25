// Shared helpers for building levels out of boxes. Each builder collects its own brushes, so any number can be made.
import { box, type BoxOpts, type Brush, type Mat } from './collide.ts';

export interface Hole { at: number; w: number; y0: number; y1: number }
export const door = (at: number): Hole => ({ at, w: 1.5, y0: 0, y1: 2.35 });
export const window = (at: number, w = 1.2): Hole => ({ at, w, y0: 1.05, y1: 2.1 });
/** Takes a box by centre and full size. */
export type AddBox = (mat: Mat, x: number, y: number, z: number, w: number, h: number, d: number, o?: BoxOpts) => void;

/** `addBox` and `addAnchor` let a caller turn, move or round everything on its way in; without them boxes go straight to `brushes`. */
export function makeBuilder(addBox?: AddBox, addAnchor?: (x: number, y: number, z: number) => void) {
  const brushes: Brush[] = [];
  const anchors: [number, number, number][] = [];
  const add: AddBox = addBox ?? ((mat, x, y, z, w, h, d, o) => { brushes.push(box(mat, x, y, z, w, h, d, o)); });
  const anchor = addAnchor ?? ((x: number, y: number, z: number) => { anchors.push([x, y, z]); });
  /** Box standing on `y` rather than centred on it. */
  const put = (mat: Mat, x: number, y: number, z: number, w: number, h: number, d: number, o?: BoxOpts) => add(mat, x, y + h / 2, z, w, h, d, o);
  const deco = (mat: Mat, x: number, y: number, z: number, w: number, h: number, d: number, o: BoxOpts = {}) => put(mat, x, y, z, w, h, d, { ...o, solid: false });

  /** Straight wall along X or Z from a to b with door and window holes. */
  function wall(mat: Mat, axis: 'x' | 'z', a: number, b: number, across: number, y: number, h: number, t: number, holes: Hole[] = []): void {
    const seg = (s: number, e: number, y0: number, y1: number) => {
      if (e - s < 0.01 || y1 - y0 < 0.01) return;
      const c = (s + e) / 2;
      if (axis === 'x') put(mat, c, y + y0, across, e - s, y1 - y0, t);
      else put(mat, across, y + y0, c, t, y1 - y0, e - s);
    };
    let at = a;
    for (const o of [...holes].sort((p, q) => p.at - q.at)) {
      const s = o.at - o.w / 2, e = o.at + o.w / 2;
      seg(at, s, 0, h);
      seg(s, e, 0, o.y0);
      seg(s, e, o.y1, h);
      // Timber lintel.
      if (axis === 'x') deco('wood', o.at, y + o.y1 - 0.02, across, o.w + 0.5, 0.16, t + 0.06);
      else deco('wood', across, y + o.y1 - 0.02, o.at, t + 0.06, 0.16, o.w + 0.5);
      at = e;
    }
    seg(at, b, 0, h);
  }
  /** Roof beams poking out of a wall: classic mud-brick detail, and grapple points on the long ones. */
  function vigas(axis: 'x' | 'z', a: number, b: number, across: number, y: number, out: number): void {
    for (let p = a + 0.8; p < b - 0.4; p += 1.6) {
      if (axis === 'x') deco('wood', p, y, across + out / 2, 0.16, 0.16, Math.abs(out) + 0.4);
      else deco('wood', across + out / 2, y, p, Math.abs(out) + 0.4, 0.16, 0.16);
    }
  }
  function parapet(x0: number, x1: number, z0: number, z1: number, y: number, mat: Mat, h = 0.55): void {
    put(mat, (x0 + x1) / 2, y, z0 + 0.15, x1 - x0, h, 0.3);
    put(mat, (x0 + x1) / 2, y, z1 - 0.15, x1 - x0, h, 0.3);
    put(mat, x0 + 0.15, y, (z0 + z1) / 2, 0.3, h, z1 - z0 - 0.6);
    put(mat, x1 - 0.15, y, (z0 + z1) / 2, 0.3, h, z1 - z0 - 0.6);
  }
  function stairs(x: number, z: number, y: number, dx: number, dz: number, w: number, steps: number, mat: Mat): void {
    const rise = 0.27, run = 0.36;
    for (let i = 0; i < steps; i++) {
      const cx = x + dx * (i + 0.5) * run, cz = z + dz * (i + 0.5) * run;
      put(mat, cx, y, cz, dx ? run : w, rise * (i + 1), dz ? run : w);
    }
  }
  const crate = (x: number, y: number, z: number, s: number, yaw = 0) => {
    put('wood', x, y, z, s, s, s, { yaw });
    for (const k of [-1, 1]) deco('wood', x, y + s / 2 + k * s * 0.42 - 0.04, z, s + 0.05, 0.08, s + 0.05, { yaw, tint: -0.12 });
  };
  const barrier = (x: number, z: number, yaw = 0) => {
    put('concrete', x, 0, z, 2.6, 0.35, 0.7, { yaw });
    put('concrete', x, 0.35, z, 2.6, 0.65, 0.34, { yaw });
  };
  function sandbags(x: number, z: number, n: number, rows: number, axis: 'x' | 'z'): void {
    const L = 0.62;
    const len = n * L;
    if (axis === 'x') add('canvas', x, rows * 0.11, z, len, rows * 0.22, 0.42, { solid: true, tint: -0.25 });
    else add('canvas', x, rows * 0.11, z, 0.42, rows * 0.22, len, { solid: true, tint: -0.25 });
    for (let r = 0; r < rows; r++) for (let i = 0; i < n - (r & 1); i++) {
      const p = -len / 2 + (i + 0.5 + (r & 1) / 2) * L, t = (((i * 7 + r * 3) % 5) - 2) * 0.03;
      if (axis === 'x') deco('canvas', x + p, r * 0.22, z, L * 0.95, 0.23, 0.5, { yaw: t, tint: t });
      else deco('canvas', x, r * 0.22, z + p, 0.5, 0.23, L * 0.95, { yaw: t, tint: t });
    }
  }
  function pole(x: number, z: number, h: number): void {
    put('wood', x, 0, z, 0.3, h, 0.3);
    put('wood', x, h - 0.5, z, 2.2, 0.18, 0.18);
    for (const k of [-0.9, 0.9]) deco('metal', x + k, h - 0.32, z, 0.1, 0.22, 0.1);
    anchor(x, h - 0.55, z);
  }
  function palm(x: number, z: number, h: number, lean: number): void {
    let px = x, y = 0;
    for (let i = 0; i < 6; i++) {
      add('wood', px, y + h / 12, z, 0.34 - i * 0.03, h / 6 + 0.05, 0.34 - i * 0.03, { solid: i < 3, yaw: i, tint: -0.1 });
      px += lean * (i / 6) * 0.35;
      y += h / 6;
    }
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2, r = 1.05;
      add('rubble', px + Math.sin(a) * r, y + 0.12 - (k % 2) * 0.15, z + Math.cos(a) * r, 0.34, 0.05, 2.1, { yaw: a, pitch: 0.38 + (k % 3) * 0.12, solid: false, tint: 0.5 });
    }
  }
  return { brushes, anchors, add, anchor, put, deco, wall, vigas, parapet, stairs, crate, barrier, sandbags, pole, palm };
}
export type Builder = ReturnType<typeof makeBuilder>;
