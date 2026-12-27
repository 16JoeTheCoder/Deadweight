// The voices of the Howler and the Tailgater, made of numbers like the engine and the ultimates, so they add nothing to the download.
type Put = (name: string, secs: number, f: (t: number, u: number) => number) => void;
/** `put` makes one sound of `secs` from a function of the time and of how far through it is; `rate` is samples a second. */
export function deadVoices(put: Put, rate: number): void {
  const TAU = Math.PI * 2, saw = (p: number): number => (p % 1) * 2 - 1;
  let low = 0, mid = 0, top = 0;
  const noise = (): number => Math.random() * 2 - 1;
  /** Several throats at once: each a rough saw with its own wobble, let through two vowels. */
  const choir = (tune: number[], a: [number, number], wide: number) => {
    const at = tune.map((_, i) => i * 0.37), y = [0, 0, 0, 0];
    const band = (k: number, x: number, hz: number): number => { const g = 2 * Math.sin((Math.PI * hz) / rate); y[k] += g * y[k + 1]; y[k + 1] += g * (x - y[k] - wide * y[k + 1]); return y[k + 1]; };
    return (t: number, bend: number, open: number): number => {
      let x = 0;
      for (let i = 0; i < tune.length; i++) { at[i] += (tune[i] * bend * (1 + 0.025 * Math.sin(TAU * (5.1 + i * 1.3) * t + i))) / rate; x += saw(at[i]); }
      x = (1.7 * x) / tune.length + 0.14 * noise() * (0.6 + 0.4 * Math.sin(TAU * 61 * t));
      return band(0, x, a[0] * open) + 0.7 * band(2, x, a[1] * open);
    };
  };
  // Air drawn into a wet bag: it climbs for as long as the warning lasts.
  put('howl_swell', 0.8, (t, u) => { low += (0.03 + 0.16 * u) * (noise() - low); mid += 0.4 * (noise() - mid); return Math.tanh((low * 3.4 * (0.75 + 0.25 * Math.sin(TAU * (17 + 20 * u) * t)) + mid * 0.18 * u + 0.3 * Math.sin(TAU * (70 + 90 * u * u) * t)) * (0.25 + 0.9 * u)) * 0.8; });
  // Five voices a little out of tune. It opens over a tenth of a second rather than at once: loud, but no jump.
  const five = choir([196, 233, 294, 349, 415], [820, 1750], 0.5);
  put('howl_scream', 1.7, (t, u) => { const open = Math.min(1, t / 0.12), bend = 0.72 + 0.36 * Math.min(1, t / 0.25) - 0.4 * Math.max(0, u - 0.62); return Math.tanh(five(t, bend, 0.75 + 0.3 * open) * 1.5) * open * (1 - Math.max(0, (u - 0.62) / 0.38)) ** 1.4 * 0.9; });
  // Cut short: the breath goes out of it.
  const cut = choir([170, 214], [600, 1100], 0.7);
  put('howl_choke', 0.7, (t, u) => { low += 0.22 * (noise() - low); return Math.tanh((cut(t, 1 - 0.55 * u, 1 - 0.4 * u) * 1.1 + low * 1.6) * (0.55 + 0.45 * Math.sign(Math.sin(TAU * (23 - 12 * u) * t)))) * (1 - u) ** 1.3 * 0.8; });
  const snarl = choir([88, 104, 131], [520, 1350], 0.6);
  put('tail_snarl', 0.9, (t, u) => Math.tanh(snarl(t, 1 + 0.3 * Math.sin(u * 4), 0.8 + 0.4 * u) * 2 * (0.6 + 0.4 * Math.sin(TAU * 31 * t))) * Math.min(1, t * 18) * (1 - u) ** 0.8 * 0.75);
  // Hands on sheet steel, then the steel taking the weight.
  put('tail_grab', 0.8, (t, u) => { top += 0.3 * (noise() - top); const ring = (f: number, d: number): number => Math.sin(TAU * f * t) * Math.exp(-t * d); return Math.tanh(ring(92, 9) * 1.3 + ring(276, 13) * 0.7 + ring(431, 17) * 0.4 + top * Math.exp(-t * 26) * 1.6 + 0.35 * saw(t * (150 + 40 * Math.sin(t * 21))) * Math.min(1, t * 6) * (1 - u) ** 2) * 0.85; });
}
