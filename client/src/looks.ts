// Robots made to look like themselves: paint, wear, a stripe, a number, a face and some kit, all built into the body's own
// mesh. It costs no extra draw call, bends with the bone it sits on, and leaves with the limb when that is torn off.
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { bitIndex, LimbBit } from '@shared/contracts';
import { lookFor, unpack } from '@shared/looks';
import type { MeshData } from './assets';

type V = [number, number, number];
/** Sand, olive, grey, black, navy, khaki, gunmetal, white. Never red or orange: those mean damage and danger. */
const PAINT: V[] = [[0.66, 0.58, 0.42], [0.35, 0.39, 0.23], [0.47, 0.48, 0.48], [0.16, 0.16, 0.17], [0.17, 0.23, 0.36], [0.5, 0.48, 0.32], [0.29, 0.33, 0.37], [0.76, 0.75, 0.71]];
/** Teal, straw, bone, slate blue, sage. */
const ACCENT: V[] = [[0.22, 0.52, 0.52], [0.72, 0.66, 0.34], [0.82, 0.8, 0.74], [0.32, 0.47, 0.64], [0.5, 0.62, 0.44]];
const STEEL: V = [0.36, 0.37, 0.38], DARK: V = [0.11, 0.11, 0.12], BARE: V = [0.52, 0.51, 0.49], DUST: V = [0.52, 0.44, 0.31], GLOW: V = [0.75, 1.5, 1.6], LAMP: V = [1.7, 1.55, 1.2];
const HEAD = 0, TORSO = 1, SHOULDER_R = bitIndex(LimbBit.PLATE_SH_R), SHOULDER_L = bitIndex(LimbBit.PLATE_SH_L), BACK = bitIndex(LimbBit.PLATE_BACK), CHEST = bitIndex(LimbBit.PLATE_CHEST);
const hash = (a: number, b: number, c: number): number => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); };
const mix = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];

/** Flat-shaded pieces, each on one bone, in the rest pose (arms straight out, facing +Z). */
class Extra {
  readonly p: number[] = []; readonly n: number[] = []; readonly c: number[] = []; readonly j: number[] = [];
  tri(a: V, b: V, d: V, col: V, bone: number, out?: V): void {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let x = u[1] * w[2] - u[2] * w[1], y = u[2] * w[0] - u[0] * w[2], z = u[0] * w[1] - u[1] * w[0]; const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
    // `out` is any direction pointing away from the inside; the corners are put in order to match.
    const flip = out !== undefined && x * out[0] + y * out[1] + z * out[2] < 0;
    if (flip) { x = -x; y = -y; z = -z; }
    // Seen from outside the corners run clockwise.
    for (const q of flip ? [a, b, d] : [a, d, b]) { this.p.push(...q); this.n.push(x, y, z); this.c.push(...col, 1); this.j.push(bone); }
  }
  quad(a: V, b: V, c: V, d: V, col: V, bone: number, out: V): void { this.tri(a, b, c, col, bone, out); this.tri(a, c, d, col, bone, out); }
  /** A box with cut edges; `turn` pitches it about X. The cut edges are a shade lighter, as if worn. */
  box(at: V, size: V, col: V, bone: number, turn = 0, cut = 0.18): void {
    const h = size.map((s) => s / 2) as V, e = Math.min(...h) * cut, s = Math.sin(turn), c = Math.cos(turn), edge = mix(col, BARE, 0.35);
    const w = (x: number, y: number, z: number): V => [at[0] + x, at[1] + y * c - z * s, at[2] + y * s + z * c];
    const dir = (x: number, y: number, z: number): V => [x, y * c - z * s, y * s + z * c];
    for (let a = 0; a < 3; a++) for (const f of [-1, 1]) {
      const b = (a + 1) % 3, d = (a + 2) % 3, at4 = (u: number, v: number): V => { const q = [0, 0, 0]; q[a] = f * h[a]; q[b] = u * (h[b] - e); q[d] = v * (h[d] - e); return w(q[0], q[1], q[2]); }, o = [0, 0, 0]; o[a] = f;
      this.quad(at4(-1, -1), at4(1, -1), at4(1, 1), at4(-1, 1), col, bone, dir(o[0], o[1], o[2]));
      // The bevel to the next face round, on both sides.
      for (const g of [-1, 1]) {
        const m = (t: number, on: boolean): V => { const q = [0, 0, 0]; q[a] = f * (h[a] - (on ? 0 : e)); q[b] = g * (h[b] - (on ? e : 0)); q[d] = t * (h[d] - e); return w(q[0], q[1], q[2]); }, k = [0, 0, 0]; k[a] = f; k[b] = g;
        this.quad(m(-1, true), m(1, true), m(1, false), m(-1, false), edge, bone, dir(k[0], k[1], k[2]));
      }
    }
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) this.tri(w(x * h[0], y * (h[1] - e), z * (h[2] - e)), w(x * (h[0] - e), y * h[1], z * (h[2] - e)), w(x * (h[0] - e), y * (h[1] - e), z * h[2]), edge, bone, dir(x, y, z));
  }
  tube(a: V, b: V, ra: number, rb: number, sides: number, col: V, bone: number, end: V = col): void {
    const d: V = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1, k = Math.abs(d[1] / l) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let u: V = [k[1] * d[2] - k[2] * d[1], k[2] * d[0] - k[0] * d[2], k[0] * d[1] - k[1] * d[0]]; const m = Math.hypot(...u); u = mul(u, 1 / m);
    const v: V = [(d[1] * u[2] - d[2] * u[1]) / l, (d[2] * u[0] - d[0] * u[2]) / l, (d[0] * u[1] - d[1] * u[0]) / l];
    const ring = (o: V, r: number, i: number): V => { const q = (i / sides) * Math.PI * 2, x = Math.cos(q) * r, y = Math.sin(q) * r; return [o[0] + u[0] * x + v[0] * y, o[1] + u[1] * x + v[1] * y, o[2] + u[2] * x + v[2] * y]; };
    for (let i = 0; i < sides; i++) {
      const o = ring([0, 0, 0], 1, i + 0.5);
      this.quad(ring(a, ra, i), ring(a, ra, i + 1), ring(b, rb, i + 1), ring(b, rb, i), col, bone, o);
      this.tri(a, ring(a, ra, i), ring(a, ra, i + 1), col, bone, mul(d, -1)); this.tri(b, ring(b, rb, i), ring(b, rb, i + 1), end, bone, d);
    }
  }
  /** Part of a drum around the head: from `a0` to `a1` (0 is straight ahead), leaning in towards the bottom. */
  arc(y0: number, y1: number, r0: number, r1: number, thick: number, a0: number, a1: number, steps: number, col: V, bone: number, cz = 0.005): void {
    const at = (t: number, r: number, y: number): V => { const a = a0 + (a1 - a0) * t; return [Math.sin(a) * r, y, cz + Math.cos(a) * r]; };
    for (let i = 0; i < steps; i++) {
      const s = i / steps, e = (i + 1) / steps, m = (a0 + a1) / 2 + ((s + e) / 2 - 0.5) * (a1 - a0), o: V = [Math.sin(m), 0, Math.cos(m)];
      this.quad(at(s, r0, y0), at(e, r0, y0), at(e, r1, y1), at(s, r1, y1), col, bone, o);
      this.quad(at(s, r1, y1), at(e, r1, y1), at(e, r1 - thick, y1), at(s, r1 - thick, y1), mix(col, BARE, 0.3), bone, [0, 1, 0]);
      this.quad(at(s, r0, y0), at(e, r0, y0), at(e, r0 - thick, y0), at(s, r0 - thick, y0), mix(col, DARK, 0.3), bone, [0, -1, 0]);
    }
    for (const [t, f] of [[0, -1], [1, 1]]) { const a = a0 + (a1 - a0) * t; this.quad(at(t, r0, y0), at(t, r1, y1), at(t, r1 - thick, y1), at(t, r0 - thick, y0), col, bone, [Math.cos(a) * f, 0, -Math.sin(a) * f]); }
  }
}

/** Segments lit for each digit: top, upper right, lower right, bottom, lower left, upper left, middle. */
const DIGITS = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f];

function build(d: MeshData, joints: Record<string, number>, packed: number): MeshData {
  const look = unpack(packed), paint = PAINT[look.paint], accent = mix(ACCENT[look.accent], paint, 0.12), { positions: P } = d;
  const colors = Float32Array.from(d.colors);
  // ---- paint: cloth and camouflage become one coat, lighter on the plates; boots, gloves and joints go dark.
  d.ranges.forEach(([start, count], part) => {
    for (let q = start; q < start + count; q += 3) {
      const vs = [d.indices[q], d.indices[q + 1], d.indices[q + 2]], x = (P[vs[0] * 3] + P[vs[1] * 3] + P[vs[2] * 3]) / 3, y = (P[vs[0] * 3 + 1] + P[vs[1] * 3 + 1] + P[vs[2] * 3 + 1]) / 3, z = (P[vs[0] * 3 + 2] + P[vs[1] * 3 + 2] + P[vs[2] * 3 + 2]) / 3, h = hash(x, y, z);
      for (const v of vs) {
        const o = v * 4, r = d.colors[o], g = d.colors[o + 1], b = d.colors[o + 2], lum = (r + g + b) / 3, tan = r - b > 0.075 && lum > 0.19;
        if (!tan) continue;
        let c: V;
        if (part > 5) c = mul(paint, 0.62 + lum * 1.15);
        // Undersuit below, shell above: calves, forearms and chest carry paint, the soft parts between them stay dark.
        else if ((part === 4 || part === 5) && y < 0.13) c = mul(DARK, 1 + h * 0.5);
        else { const soft = (part > 3 && y > 0.5 && y < 0.62) || (part === 1 && y > 1.02 && y < 1.13) || ((part === 2 || part === 3) && Math.abs(x) > 0.42 && Math.abs(x) < 0.5); c = soft ? mul(DARK, 1.2 + h * 0.6) : mul(paint, 0.5 + lum * 0.72); }
        if (h < look.wear * 0.035 * (part > 5 || part === 0 ? 1.5 : 1)) c = mul(BARE, 0.75 + h);
        // The road settles from the feet up.
        c = mix(c, DUST, Math.max(0, 1 - y / 0.55) * (0.12 + look.wear * 0.1) + (hash(z, x, y) < 0.2 ? look.wear * 0.05 : 0));
        colors[o] = c[0]; colors[o + 1] = c[1]; colors[o + 2] = c[2];
      }
    }
  });
  const more = d.ranges.map(() => new Extra()), J = (n: string) => joints[n], at = (n: string): V => REST[n];
  /** Nearest hit of a ray against one part of the body as it was modelled, or its extras. */
  const cast = (part: number, o: V, way: V): V | null => {
    let best = 1;
    const e1: V = [0, 0, 0], e2: V = [0, 0, 0], x = more[part].p, [s, n] = d.ranges[part];
    const test = (a: ArrayLike<number>, i: number, b: number, c: number) => {
      for (let k = 0; k < 3; k++) { e1[k] = a[b + k] - a[i + k]; e2[k] = a[c + k] - a[i + k]; }
      const px = way[1] * e2[2] - way[2] * e2[1], py = way[2] * e2[0] - way[0] * e2[2], pz = way[0] * e2[1] - way[1] * e2[0], det = e1[0] * px + e1[1] * py + e1[2] * pz;
      if (Math.abs(det) < 1e-12) return;
      const tx = o[0] - a[i], ty = o[1] - a[i + 1], tz = o[2] - a[i + 2], u = (tx * px + ty * py + tz * pz) / det; if (u < 0 || u > 1) return;
      const qx = ty * e1[2] - tz * e1[1], qy = tz * e1[0] - tx * e1[2], qz = tx * e1[1] - ty * e1[0], v = (way[0] * qx + way[1] * qy + way[2] * qz) / det; if (v < 0 || u + v > 1) return;
      const t = (e2[0] * qx + e2[1] * qy + e2[2] * qz) / det; if (t > 0 && t < best) best = t;
    };
    for (let q = s; q < s + n; q += 3) test(P, d.indices[q] * 3, d.indices[q + 1] * 3, d.indices[q + 2] * 3);
    for (let q = 0; q < x.length; q += 9) test(x, q, q + 3, q + 6);
    if (best === 1) return null;
    const t = best - 0.0035 / Math.hypot(...way);
    return [o[0] + way[0] * t, o[1] + way[1] * t, o[2] + way[2] * t];
  };
  /** Paint laid on a surface: a grid of rays, and a skin over every cell whose corners all landed. */
  const lay = (part: number, bone: number, nu: number, nv: number, ray: (u: number, v: number) => [V, V], col: V, chips = 0): void => {
    const pts: (V | null)[] = [], out: V[] = [];
    for (let v = 0; v <= nv; v++) for (let u = 0; u <= nu; u++) { const [o, w] = ray(u / nu, v / nv); pts.push(cast(part, o, w)); out.push(mul(w, -1)); }
    for (let v = 0; v < nv; v++) for (let u = 0; u < nu; u++) {
      const i = v * (nu + 1) + u, [a, b, c, e] = [pts[i], pts[i + 1], pts[i + nu + 2], pts[i + nu + 1]];
      if (!a || !b || !c || !e || hash(u * 3.1, v * 1.7, part) < chips || Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]) > 0.09) continue;
      more[part].quad(a, b, c, e, col, bone, out[i]);
    }
  };
  const chips = look.wear * 0.07;
  // ---- the same on every machine: hinges at knee and elbow, a collar ring, ear caps. Limbs come first, so borrowed ones can swap paint.
  for (const [s, part, up, low] of [[-1, 2, 'upperarm_l', 'lowerarm_l'], [1, 3, 'upperarm_r', 'lowerarm_r']] as const) {
    const e = at(low), x = more[part];
    x.tube([e[0], e[1] - 0.052, e[2]], [e[0], e[1] + 0.052, e[2]], 0.034, 0.034, 10, STEEL, J(low), DARK);
    x.tube([e[0], e[1] + 0.05, e[2]], [e[0], e[1] + 0.058, e[2]], 0.015, 0.012, 6, BARE, J(low));
    // A piston along the upper arm.
    const a = at(up); x.tube([a[0] + s * 0.13, a[1] + 0.005, a[2] - 0.052], [e[0] - s * 0.05, e[1], e[2] - 0.05], 0.009, 0.009, 6, BARE, J(up)); x.tube([a[0] + s * 0.11, a[1] + 0.005, a[2] - 0.053], [a[0] + s * 0.19, a[1] + 0.003, a[2] - 0.052], 0.015, 0.015, 6, DARK, J(up));
  }
  for (const [s, part, up, low] of [[-1, 4, 'thigh_l', 'calf_l'], [1, 5, 'thigh_r', 'calf_r']] as const) {
    const k = at(low), x = more[part];
    x.tube([k[0] - 0.066, k[1], k[2]], [k[0] + 0.066, k[1], k[2]], 0.046, 0.046, 10, STEEL, J(low), DARK);
    for (const q of [-1, 1]) x.tube([k[0] + q * 0.064, k[1], k[2]], [k[0] + q * 0.073, k[1], k[2]], 0.02, 0.016, 6, BARE, J(low));
    x.tube([k[0], k[1] - 0.06, k[2] - 0.075], [k[0], k[1] - 0.25, k[2] - 0.06], 0.011, 0.011, 6, BARE, J(low)); x.tube([k[0], k[1] - 0.19, k[2] - 0.066], [k[0], k[1] - 0.33, k[2] - 0.055], 0.018, 0.018, 6, DARK, J(low));
    // Accent garter on the thigh, all the way round.
    const y = at(up)[1] - 0.17; lay(part, J(up), 16, 1, (u, v) => { const a = u * Math.PI * 2; return [[k[0] + Math.sin(a) * 0.3, y - v * 0.028, k[2] + Math.cos(a) * 0.3], [-Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3]]; }, s > 0 ? accent : mul(paint, 0.7));
  }
  const head = more[HEAD], h = J('Head'), chest = more[TORSO], b3 = J('spine_03');
  head.arc(1.505, 1.535, 0.082, 0.078, 0.02, -Math.PI, Math.PI, 14, STEEL, J('neck_01'));
  // ---- the face: a shield bolted over jaw and eyes, in the machine's own metal.
  const metal = mix(STEEL, paint, 0.35), plate = mix(metal, BARE, 0.25);
  if (look.face === 0) {
    // One long slit.
    head.arc(1.552, 1.64, 0.104, 0.132, 0.02, -1.25, 1.25, 10, plate, h); head.arc(1.64, 1.672, 0.126, 0.127, 0.02, -1.2, 1.2, 10, DARK, h); head.arc(1.65, 1.663, 0.129, 0.129, 0.004, -0.75, 0.75, 8, GLOW, h); head.arc(1.672, 1.722, 0.135, 0.138, 0.02, -1.25, 1.25, 10, plate, h);
    for (const x of [-0.05, 0.05]) head.box([x, 1.592, 0.108], [0.012, 0.03, 0.016], DARK, h, -0.28);
  } else if (look.face === 1) {
    // Three round eyes of different sizes in a flat mask.
    head.arc(1.552, 1.722, 0.106, 0.138, 0.02, -1.25, 1.25, 10, plate, h);
    for (const [x, y, r] of [[-0.047, 1.655, 0.03], [0.05, 1.662, 0.021], [0.038, 1.612, 0.014]]) { const z = 0.112; head.tube([x, y, z], [x, y, z + 0.034], r * 1.22, r * 1.12, 10, DARK, h); head.tube([x, y, z + 0.034], [x, y, z + 0.037], r * 0.82, r * 0.7, 10, GLOW, h); }
    head.box([0, 1.575, 0.113], [0.06, 0.01, 0.014], DARK, h, -0.2);
  } else {
    // A grille below two narrow eyes.
    head.arc(1.552, 1.722, 0.104, 0.138, 0.02, -1.25, 1.25, 10, plate, h);
    for (let i = -2; i <= 2; i++) head.box([i * 0.019, 1.594, 0.115 - Math.abs(i) * 0.004], [0.009, 0.056, 0.016], DARK, h, -0.2);
    for (const s of [-1, 1]) { head.box([s * 0.045, 1.668, 0.123], [0.058, 0.028, 0.022], DARK, h, -0.15); head.box([s * 0.045, 1.668, 0.1345], [0.04, 0.01, 0.004], GLOW, h, -0.15, 0.3); }
  }
  // ---- kit
  if (look.kit === 0) {
    for (const [x, long] of [[-0.11, 0.52], [-0.075, 0.33]]) { chest.tube([x, 1.44, -0.17], [x, 1.49, -0.175], 0.013, 0.009, 6, DARK, b3); chest.tube([x, 1.49, -0.175], [x * 1.25, 1.49 + long, -0.23], 0.0045, 0.0025, 5, STEEL, b3, accent); }
    chest.box([-0.092, 1.42, -0.165], [0.08, 0.06, 0.05], mul(paint, 0.8), b3);
  } else if (look.kit === 1) {
    // Goggles pushed up on the brow, with a strap.
    lay(HEAD, h, 24, 1, (u, v) => { const a = u * Math.PI * 2; return [[Math.sin(a) * 0.4, 1.742 + v * 0.024, Math.cos(a) * 0.4], [-Math.sin(a) * 0.4, 0, -Math.cos(a) * 0.4]]; }, DARK);
    for (const s of [-1, 1]) { head.box([s * 0.048, 1.752, 0.158], [0.078, 0.05, 0.034], mix(DARK, paint, 0.25), h, 0.3); head.box([s * 0.048, 1.7555, 0.174], [0.056, 0.03, 0.008], mix(ACCENT[look.accent], [0.1, 0.16, 0.2], 0.55), h, 0.3); }
  } else if (look.kit === 2) {
    chest.box([0.012, 1.33, -0.235], [0.27, 0.27, 0.12], mul(paint, 0.85), b3, 0, 0.16); chest.box([0.012, 1.478, -0.235], [0.24, 0.028, 0.1], DARK, b3);
    for (const x of [-0.06, -0.02, 0.02]) chest.tube([x, 1.49, -0.23], [x, 1.508, -0.23], 0.012, 0.01, 7, BARE, b3);
    chest.tube([0.115, 1.485, -0.25], [0.15, 1.84, -0.27], 0.0065, 0.003, 5, STEEL, b3, accent); chest.box([-0.145, 1.36, -0.235], [0.036, 0.15, 0.045], DARK, b3); chest.tube([-0.145, 1.29, -0.235], [-0.12, 1.19, -0.2], 0.006, 0.006, 5, DARK, b3);
  } else {
    const c = J('clavicle_l'); chest.box([-0.128, 1.525, 0.012], [0.05, 0.026, 0.06], DARK, c); chest.tube([-0.128, 1.562, -0.03], [-0.128, 1.562, 0.058], 0.026, 0.032, 10, mul(paint, 0.75), c, DARK); chest.tube([-0.128, 1.562, 0.058], [-0.128, 1.562, 0.062], 0.026, 0.024, 10, LAMP, c);
  }
  // ---- stripe over the crown and down the left shoulder, numbers on the back and the right shoulder
  const top: V = [0, 1.7, 0.005];
  lay(HEAD, h, 2, 18, (u, v) => { const a = -0.62 - v * 2.35 + Math.PI / 2 + 0.35, x = 0.012 + u * 0.034; return [[x, top[1] + Math.cos(a - 0.35) * 0.4, top[2] + Math.sin(a - 0.35) * 0.4], [0, -Math.cos(a - 0.35) * 0.4, -Math.sin(a - 0.35) * 0.4]]; }, accent, chips);
  lay(SHOULDER_L, J('upperarm_l'), 14, 3, (u, v) => [[-0.36 + u * 0.17, 1.75, -0.1 + v * 0.03], [0, -0.4, 0]], accent, chips);
  lay(CHEST, b3, 3, 12, (u, v) => [[0.05 + u * 0.028 - v * 0.02, 1.47 - v * 0.3, 0.5], [0, 0, -0.45]], accent, chips);
  const digits = [Math.floor(look.number / 10), look.number % 10], ink: V = lumOf(paint) > 0.42 ? [0.09, 0.09, 0.1] : [0.84, 0.82, 0.76];
  const write = (part: number, bone: number, place: (x: number, y: number) => [V, V], size: number): void => digits.forEach((n, i) => {
    const w = size * 0.56, t = size * 0.15, x0 = (i ? 0.5 : -0.5) * size * 0.78 - w / 2;
    const bar = (x: number, y: number, bw: number, bh: number) => lay(part, bone, bw > bh ? 4 : 1, bh > bw ? 4 : 1, (u, v) => place(x0 + x + u * bw, y - v * bh), ink, chips * 0.6);
    const s = DIGITS[n], half = size / 2, m = t / 2;
    if (s & 1) bar(0, half, w, t); if (s & 64) bar(0, m, w, t); if (s & 8) bar(0, -half + t, w, t);
    if (s & 2) bar(w - t, half - (s & 1 ? t : 0), t, half - m - (s & 1 ? t : 0)); if (s & 4) bar(w - t, -(s & 64 ? m : -m), t, half - m - (s & 8 ? t : 0) + (s & 64 ? 0 : t));
    if (s & 32) bar(0, half - (s & 1 ? t : 0), t, half - m - (s & 1 ? t : 0)); if (s & 16) bar(0, -m, t, half - m - (s & 8 ? t : 0));
  });
  // Seen from behind, right is +X; on a shoulder that hangs, up is towards the neck.
  const pack = look.kit === 2, by = pack ? 1.33 : 1.415;
  write(pack ? TORSO : BACK, b3, (x, y) => [[x + (pack ? 0.012 : 0), by + y, -0.6], [0, 0, 0.55]], pack ? 0.13 : 0.1);
  write(SHOULDER_R, J('upperarm_r'), (x, y) => [[0.272 - y, 1.75, -0.066 + x], [0, -0.4, 0]], 0.075);

  // ---- one mesh out of all of it, every part's own triangles still in one unbroken run
  const base = P.length / 3, extra = more.reduce((n, e) => n + e.p.length / 3, 0), all = base + extra, grow = (a: Float32Array, k: number) => { const o = new Float32Array(all * k); o.set(a); return o; };
  const positions = grow(P, 3), normals = grow(d.normals, 3), col = grow(colors, 4), js = grow(d.joints!, 4), ws = grow(d.weights!, 4), indices = new Uint32Array(d.indices.length + extra), ranges: [number, number][] = [];
  let v = base, k = 0;
  d.ranges.forEach(([s, n], part) => {
    const e = more[part], many = e.p.length / 3, from = k;
    indices.set(d.indices.subarray(s, s + n), k); k += n;
    positions.set(e.p, v * 3); normals.set(e.n, v * 3); col.set(e.c, v * 4);
    for (let i = 0; i < many; i++) { js[(v + i) * 4] = e.j[i]; ws[(v + i) * 4] = 1; indices[k++] = v + i; }
    v += many; ranges.push([from, k - from]);
  });
  return { name: `${d.name}-${packed}`, positions, normals, colors: col, joints: js, weights: ws, indices, ranges };
}
const lumOf = (c: V): number => (c[0] + c[1] + c[2]) / 3;
let REST: Record<string, V> = {};

/** Bodies already dressed, by look. */
const wardrobe = new Map<number, { data: MeshData; mesh: Mesh }>();
export function dressed(packed: number, plain: MeshData, joints: Record<string, number>, bind: Float32Array, make: (d: MeshData) => Mesh): { data: MeshData; mesh: Mesh } {
  let w = wardrobe.get(packed);
  if (!w || w.mesh.isDisposed()) {
    REST = Object.fromEntries(Object.entries(joints).map(([n, i]) => [n, [bind[i * 3], bind[i * 3 + 1], bind[i * 3 + 2]]]));
    const data = build(plain, joints, packed); w = { data, mesh: make(data) }; wardrobe.set(packed, w);
  }
  return w;
}
/** The paint a borrowed limb came with. Arms and legs have the same corners in every look. */
export const paintOf = (packed: number): Float32Array | null => wardrobe.get(packed)?.data.colors ?? null;

/** Who wears what in this fight, by body; the squad fills it, bodies ask it. */
let crew: number[] = [];
export const wearCrew = (l: number[]): void => { crew = l; };
export const lookOf = (id: number, name: (id: number) => string): number => crew[id] ?? lookFor(name(id));
