// How slow this machine is just now: 1 or more. A fixed job is timed first and time limits are stretched by it, so a laptop saving power fails nothing and real slowness still does.
let s = 1;
function job(): number {
  const a = new Float64Array(4096), t = performance.now(); let x = 0;
  for (let k = 0; k < 900; k++) for (let i = 0; i < 4096; i++) { s = (Math.imul(s, 48271) + k) >>> 0; a[s & 4095] += Math.sqrt(i + x); x = (a[i] * 0.5) % 97; }
  return performance.now() - t + x * 0;
}
/** Milliseconds the job takes on the desktop the limits were made for. */
const USUAL = 42;
export function slowness(): number { let best = 1e9; for (let i = 0; i < 5; i++) best = Math.min(best, job()); return Math.max(1, Math.min(3, best / USUAL)); }
