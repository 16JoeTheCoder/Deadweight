// Blood for humans, sparks and dark fluid for robots: sprays, wall and floor splatter, smears and growing pools.
// Purely cosmetic and all from fixed pools: marks recycle the oldest, stumps and pools have hard caps.
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import '@babylonjs/core/Engines/Extensions/engine.dynamicTexture';
import { newTrace, type Collider } from '@shared/collide';
import { Cell, Quads, type Effects } from './fx';
import type { Stage } from './stage';

const MARKS = 480, POOLS = 40, STUMPS = 14;
/** Cells of the splatter sheet: 0-7 splats, 8-11 pools, 12-15 streaks. */
const POOL = 8, SMEAR = 12;
const tr = newTrace(), r2 = (m: number) => (Math.random() - 0.5) * 2 * m;

interface Stump { t: number; next: number; drip: number; human: boolean; at: (o: P3, d: P3) => boolean }
interface P3 { x: number; y: number; z: number }
interface Pool { x: number; y: number; z: number; nx: number; ny: number; nz: number; size: number; full: number; human: boolean; cell: number; spin: number }

export class Gore {
  on = true;
  /** Low graphics: fewer drops. */
  low = false;
  col!: Collider;
  private readonly fx: Effects;
  private readonly stage: Stage;
  private readonly marks: Quads;
  private at = 0;
  private dirty = false;
  private readonly pools: Pool[] = [];
  private poolAt = 0;
  private readonly stumps: Stump[] = [];
  /** Rain: cut cables keep shorting out. */
  wet = false;
  private readonly p: P3 = { x: 0, y: 0, z: 0 };
  private readonly d: P3 = { x: 0, y: 0, z: 0 };

  constructor(stage: Stage, fx: Effects) {
    this.stage = stage;
    this.fx = fx;
    this.marks = new Quads(stage, sheet(stage), 'gore', MARKS + POOLS, false);
    this.marks.mesh.material!.zOffset = -3;
    this.marks.used = MARKS + POOLS;
    this.marks.mesh.alphaIndex = 1;
  }
  move(dx: number, dz: number): void { this.marks.move(dx, dz); for (const q of this.pools) { q.x += dx; q.z += dz; } this.dirty = true; }
  clear(): void {
    this.marks.pos.fill(0);
    this.pools.length = this.stumps.length = 0;
    this.at = this.poolAt = 0;
    this.dirty = true;
  }

  /** Fewer particles far away. */
  private share(x: number, z: number): number {
    const c = this.stage.camera.position, d = Math.hypot(x - c.x, z - c.z);
    return (d < 14 ? 1 : d < 30 ? 0.5 : 0.2) * (this.low ? 0.5 : 1);
  }
  private drops(human: boolean, x: number, y: number, z: number, dx: number, dy: number, dz: number, n: number, speed: number, wide: number): void {
    const [r, g, b] = human ? BLOOD : OIL;
    for (let k = Math.ceil(n * this.share(x, z)); k > 0; k--) {
      const s = speed * (0.35 + Math.random() * 0.8);
      this.fx.spawn(Cell.DROP, false, x, y, z, dx * s + r2(wide), dy * s + r2(wide) + 0.6, dz * s + r2(wide), 0.009 + Math.random() * 0.016, 0, 0.35 + Math.random() * 0.45, r, g, b, 0.95, -14, 0.4, 0.028);
    }
  }
  private sparks(x: number, y: number, z: number, n: number): void {
    for (let k = Math.ceil(n * this.share(x, z)); k > 0; k--) this.fx.spawn(Cell.STREAK, true, x, y, z, r2(5), r2(4) + 1.5, r2(5), 0.012, 0, 0.12 + Math.random() * 0.3, 1, 0.78, 0.42, 1, -12, 1, 0.03);
  }
  /** Throw a mark along a direction until it meets something solid. */
  private cast(human: boolean, x: number, y: number, z: number, dx: number, dy: number, dz: number, far: number, size: number, cell = -1): void {
    this.col.sweep(x, y, z, dx * far, dy * far, dz * far, 0, 0, tr);
    if (tr.brush < 0) return;
    // Slanting hits smear along the direction of travel.
    const into = -(dx * tr.nx + dy * tr.ny + dz * tr.nz);
    this.mark(human, x + dx * far * tr.t, y + dy * far * tr.t, z + dz * far * tr.t, tr.nx, tr.ny, tr.nz, size, cell >= 0 ? cell : into < 0.55 ? SMEAR + Math.floor(Math.random() * 4) : Math.floor(Math.random() * 8), dx, dy, dz);
  }
  private mark(human: boolean, x: number, y: number, z: number, nx: number, ny: number, nz: number, size: number, cell: number, dx: number, dy: number, dz: number): void {
    const [r, g, b] = human ? BLOOD : OIL, k = 0.75 + Math.random() * 0.4;
    place(this.marks, this.at, x, y, z, nx, ny, nz, size, cell, r * k, g * k, b * k, cell >= SMEAR ? null : Math.random() * 6.28, dx, dy, dz);
    this.at = (this.at + 1) % MARKS;
    this.dirty = true;
  }
  private pool(human: boolean, x: number, y: number, z: number, full: number): void {
    this.col.sweep(x, y + 0.2, z, 0, -3, 0, 0, 0, tr);
    if (tr.brush < 0) return;
    const q: Pool = { x, y: y + 0.2 - 3 * tr.t, z, nx: tr.nx, ny: tr.ny, nz: tr.nz, size: 0.08, full, human, cell: POOL + Math.floor(Math.random() * 4), spin: Math.random() * 6.28 };
    this.pools[this.poolAt] = q;
    this.poolAt = (this.poolAt + 1) % POOLS;
  }

  /** A round, blade or kick lands on a body. */
  hit(human: boolean, x: number, y: number, z: number, dx: number, dy: number, dz: number, heavy: boolean): void {
    if (!human) { this.sparks(x, y, z, heavy ? 14 : 7); }
    if (!this.on) return;
    this.drops(human, x, y, z, -dx * 0.6, 0.25, -dz * 0.6, human ? 9 : 5, 3, 1.1);
    this.drops(human, x, y, z, dx, dy, dz, human ? (heavy ? 20 : 10) : 6, 6, 1.2);
    if (human) {
      const [r, g, b] = BLOOD;
      this.fx.spawn(Cell.SMOKE, false, x, y, z, dx * 1.5, 0.3, dz * 1.5, 0.05, 1.1, 0.28, r * 1.5, g, b, 0.5, 0, 4);
    }
    // Exit spray: on the wall behind and the ground beneath.
    // A fine cone right behind the wound, and a few heavy gouts that carry further and drop.
    const near = this.share(x, z), n = human ? Math.ceil((heavy ? 7 : 3) * near) : 1;
    for (let k = 0; k < n; k++) { const w = 0.12 + 0.3 * (k / n); this.cast(human, x + dx * 0.3, y, z + dz * 0.3, ...unit(dx + r2(w), dy + r2(w) - k * 0.03, dz + r2(w)), human ? 4.5 : 3.5, (k === 0 && heavy ? 0.34 : 0.09) + Math.random() * 0.2); }
    if (human) {
      const [r, g, b] = BLOOD;
      for (let k = Math.ceil((heavy ? 26 : 12) * near); k > 0; k--) this.fx.spawn(Cell.DROP, false, x + dx * 0.15, y, z + dz * 0.15, dx * (5 + Math.random() * 7) + r2(1.5), dy * 6 + r2(1.3) + 0.8, dz * (5 + Math.random() * 7) + r2(1.5), 0.005 + Math.random() * 0.01, 0, 0.2 + Math.random() * 0.3, r, g, b, 0.95, -12, 0.8, 0.035);
      if (heavy) this.fx.spawn(Cell.SMOKE, false, x + dx * 0.3, y, z + dz * 0.3, dx * 2.4, 0.4, dz * 2.4, 0.09, 1.7, 0.4, r * 1.3, g, b, 0.55, 0, 3.5);
    }
    this.cast(human, x, y, z, ...unit(dx * 0.6 + r2(0.4), -1, dz * 0.6 + r2(0.4)), 3, 0.07 + Math.random() * 0.12);
  }
  /** A limb comes off. `at` reports the stump's place and direction for as long as the body is there. */
  sever(human: boolean, x: number, y: number, z: number, at: Stump['at']): void {
    this.sparks(x, y, z, human ? 0 : 26);
    if (!this.on) return;
    this.drops(human, x, y, z, 0, 0.7, 0, human ? 34 : 16, 3.4, 2.6);
    for (let k = 0; k < 6; k++) this.cast(human, x, y, z, ...unit(r2(1), -0.5 - Math.random() * 0.4, r2(1)), 4, 0.14 + Math.random() * 0.26);
    if (this.stumps.length === STUMPS) this.stumps.shift();
    this.stumps.push({ t: 0, next: 0, drip: 0, human, at });
  }
  /** Blood soaking out from under a body or a limb at rest. */
  bleedOut(human: boolean, x: number, y: number, z: number, size: number): void { if (this.on) this.pool(human, x, y, z, size); }
  /** Somebody dies: what lands around him at once; the wide pool comes when the body has settled. */
  death(human: boolean, x: number, y: number, z: number): void {
    if (!this.on) return;
    this.pool(human, x, y, z, human ? 0.55 : 0.4);
    if (human) for (let k = Math.ceil(5 * this.share(x, z)); k > 0; k--) this.cast(true, x, y + 0.9, z, ...unit(r2(0.9), -1, r2(0.9)), 4, 0.08 + Math.random() * 0.16);
  }
  /** Dragged trail behind someone crawling. */
  smear(human: boolean, x: number, y: number, z: number, dx: number, dz: number): void {
    if (this.on) { this.col.sweep(x, y + 0.3, z, 0, -1, 0, 0, 0, tr); if (tr.brush >= 0) this.mark(human, x, y + 0.3 - tr.t, z, tr.nx, tr.ny, tr.nz, 0.34, SMEAR + Math.floor(Math.random() * 4), dx, 0, dz); }
  }

  update(dt: number): void {
    for (let i = this.stumps.length - 1; i >= 0; i--) {
      const s = this.stumps[i], { p, d } = this, last = s.human ? 5 : this.wet ? 14 : 3.5;
      s.t += dt;
      if (s.t > last || !s.at(p, d)) { this.stumps.splice(i, 1); continue; }
      const fade = 1 - s.t / last;
      // An artery pumps; a cut hose dribbles and shorts out.
      const beat = s.human ? Math.max(0, Math.sin(s.t * 8.5)) ** 0.6 * fade : 0.25 * fade;
      s.next += dt * (6 + beat * 60);
      const n = Math.floor(s.next);
      s.next -= n;
      if (n) this.drops(s.human, p.x, p.y, p.z, d.x, d.y + 0.25, d.z, n, 1 + beat * 3.6, 0.35);
      if (!s.human && Math.random() < dt * (this.wet ? 16 : 9) * fade) this.sparks(p.x, p.y, p.z, this.wet ? 9 : 5);
      s.drip -= dt;
      if (s.drip <= 0) {
        s.drip = 0.16 + Math.random() * 0.2;
        this.cast(s.human, p.x, p.y, p.z, ...unit(d.x * (0.4 + beat) + r2(0.3), -1, d.z * (0.4 + beat) + r2(0.3)), 4, 0.05 + Math.random() * 0.1 + beat * 0.08);
      }
    }
    for (let i = 0; i < this.pools.length; i++) {
      const q = this.pools[i];
      if (q.size >= q.full - 0.01) continue;
      q.size += (q.full - q.size) * Math.min(1, dt * 0.55);
      const [r, g, b] = q.human ? BLOOD : OIL;
      place(this.marks, MARKS + i, q.x, q.y + i * 0.0002, q.z, q.nx, q.ny, q.nz, q.size, q.cell, r * 0.8, g * 0.8, b * 0.8, q.spin, 0, 0, 0);
      this.dirty = true;
    }
    if (this.dirty) { this.marks.used = MARKS + POOLS; this.marks.flush(); this.dirty = false; }
  }
}
export const BLOOD = [0.42, 0.012, 0.016], OIL = [0.045, 0.042, 0.055];
const U: [number, number, number] = [0, 0, 0];
function unit(x: number, y: number, z: number): [number, number, number] { const l = Math.hypot(x, y, z) || 1; U[0] = x / l; U[1] = y / l; U[2] = z / l; return U; }

/** Lay a quad on a surface: spun by `spin`, or stretched along (dx, dy, dz) when that is null. */
function place(q: Quads, i: number, x: number, y: number, z: number, nx: number, ny: number, nz: number, s: number, cell: number, r: number, g: number, b: number, spin: number | null, dx: number, dy: number, dz: number): void {
  let ax = Math.abs(ny) > 0.9 ? 1 : nz, ay = 0, az = Math.abs(ny) > 0.9 ? 0 : -nx, long = 1;
  if (spin === null) {
    const k = dx * nx + dy * ny + dz * nz, tx = dx - nx * k, ty = dy - ny * k, tz = dz - nz * k;
    if (Math.hypot(tx, ty, tz) > 0.05) { ax = tx; ay = ty; az = tz; long = 1.7; }
  }
  const l = Math.hypot(ax, ay, az) || 1; ax /= l; ay /= l; az /= l;
  const bx = ny * az - nz * ay, by = nz * ax - nx * az, bz = nx * ay - ny * ax, t = spin ?? 0, c = Math.cos(t) * s, n = Math.sin(t) * s, o = 0.008;
  q.put(i, x + nx * o, y + ny * o, z + nz * o, (ax * c + bx * n) * long, (ay * c + by * n) * long, (az * c + bz * n) * long, bx * c - ax * n, by * c - ay * n, bz * c - az * n, cell, r, g, b, 0.94);
}

/** Splat shapes painted once at start, so there is nothing to download. */
function sheet(stage: Stage): Texture {
  const N = 1024, S = N / 4, t = new DynamicTexture('gore', { width: N, height: N }, stage.scene, true), g = t.getContext() as CanvasRenderingContext2D;
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  g.clearRect(0, 0, N, N);
  for (let c = 0; c < 16; c++) {
    const cx = (c & 3) * S + S / 2, cy = (c >> 2) * S + S / 2;
    g.save();
    g.beginPath(); g.rect(cx - S / 2 + 3, cy - S / 2 + 3, S - 6, S - 6); g.clip();
    const dot = (x: number, y: number, r: number, v: number, a = 1) => { g.fillStyle = `rgba(${v},${v},${v},${a})`; g.beginPath(); g.ellipse(cx + x, cy + y, r, r * (0.75 + rnd() * 0.4), rnd() * 3, 0, 7); g.fill(); };
    if (c < POOL) {
      // A lumpy core, then beads thrown outwards that shrink with distance; a few drag a tapered tail.
      const lean = rnd() * 6.28, blobs = 9 + Math.floor(rnd() * 6);
      for (let k = 0; k < blobs; k++) { const a = rnd() * 6.28, d = rnd() * S * 0.13; dot(Math.cos(a) * d, Math.sin(a) * d, S * (0.05 + rnd() * 0.07), 205); }
      for (let k = 0; k < 60; k++) {
        const a = k % 3 ? lean + (rnd() - 0.5) * 2 : rnd() * 6.28, u = rnd() ** 1.4, far = S * (0.13 + u * 0.32), w = S * (0.004 + rnd() * 0.022 * (1.15 - u));
        const ex = Math.cos(a) * far, ey = Math.sin(a) * far;
        if (k % 7 === 0) {
          const back = far - w * 7, px = -Math.sin(a) * w, py = Math.cos(a) * w;
          g.fillStyle = 'rgb(200,200,200)'; g.beginPath(); g.moveTo(cx + ex + px, cy + ey + py); g.lineTo(cx + ex - px, cy + ey - py); g.lineTo(cx + Math.cos(a) * back, cy + Math.sin(a) * back); g.fill();
        }
        dot(ex, ey, w, 200);
      }
    } else if (c < SMEAR) {
      g.fillStyle = 'rgb(200,200,200)';
      g.beginPath();
      const k1 = rnd() * 6, k2 = rnd() * 6;
      for (let a = 0; a <= 6.3; a += 0.1) { const r = S * (0.36 + 0.045 * Math.sin(a * 3 + k1) + 0.035 * Math.sin(a * 5 + k2) + 0.015 * Math.sin(a * 11)); g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
      g.fill();
      // A wet highlight inside the rim.
      const h = g.createRadialGradient(cx - S * 0.1, cy - S * 0.1, 2, cx, cy, S * 0.36);
      h.addColorStop(0, 'rgba(255,255,255,0.55)'); h.addColorStop(0.6, 'rgba(255,255,255,0)');
      g.fillStyle = h; g.fill();
    } else {
      for (let k = 0; k < 22; k++) {
        const y = (rnd() - 0.5) * S * 0.36, x0 = -S * (0.2 + rnd() * 0.26), x1 = S * (0.05 + rnd() * 0.42), w = S * (0.006 + rnd() * 0.028);
        g.strokeStyle = `rgba(205,205,205,${0.55 + rnd() * 0.45})`; g.lineWidth = w; g.lineCap = 'round';
        g.beginPath(); g.moveTo(cx + x0, cy + y); g.lineTo(cx + x1, cy + y + (rnd() - 0.5) * 8); g.stroke();
      }
    }
    g.restore();
  }
  t.update();
  t.hasAlpha = true;
  return t;
}
