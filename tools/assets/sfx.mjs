// Builds client/public/assets/sfx/*.mp3 + sfx.json (mono MP3, 48 kHz). Needs ffmpeg on PATH.
// Run from the repo root: node tools/assets/sfx.mjs, then node tools/late.mjs for the wind.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GUNS = path.join(ROOT, 'Prepared SFX Library');
const KENNEY = path.join(ROOT, 'kenney_impact-sounds/Audio');
const OUT = path.join(ROOT, 'client/public/assets/sfx');
const SR = 48000;
const names = [];

// ---------- I/O ----------
function ffmpeg(args, input) {
  const r = spawnSync('ffmpeg', ['-v', 'error', ...args], { input, maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`ffmpeg ${args.join(' ')}: ${r.stderr}`);
  return r.stdout;
}
const decode = (file, filter) => {
  const b = ffmpeg(['-i', file, ...(filter ? ['-af', filter] : []), '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-']);
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
};
const peak = (a) => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
const db = (d) => 10 ** (d / 20);

// Encode so that the *decoded* MP3 peaks at `target` dBFS (lossy coding overshoots transients).
function save(name, data, target = -1, kbps = 96) {
  const file = path.join(OUT, `${name}.mp3`);
  let gain = db(target) / (peak(data) || 1);
  for (let pass = 0; pass < 4; pass++) {
    const pcm = Float32Array.from(data, (x) => x * gain);
    ffmpeg(['-y', '-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', `${kbps}k`,
      '-map_metadata', '-1', '-fflags', '+bitexact', file], Buffer.from(pcm.buffer));
    const err = db(target) / peak(decode(file));
    if (Math.abs(20 * Math.log10(err)) < 0.3) break;
    gain *= err;
  }
  names.push(name);
}

// ---------- DSP ----------
let seed = 1;
const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 31) - 1; // -1..1
const buf = (sec) => new Float32Array(Math.round(sec * SR));
const noise = (sec) => buf(sec).map(() => rnd());

// RBJ biquad; `f` may be a function of time (s).
function filter(x, type, f, q = 0.707) {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0, b0, b1, b2, a0, a1, a2;
  for (let i = 0; i < x.length; i++) {
    if (i === 0 || (typeof f === 'function' && i % 32 === 0)) {
      const w = (2 * Math.PI * (typeof f === 'function' ? f(i / SR) : f)) / SR;
      const c = Math.cos(w), al = Math.sin(w) / (2 * q);
      if (type === 'lp') [b0, b1, b2] = [(1 - c) / 2, 1 - c, (1 - c) / 2];
      else if (type === 'hp') [b0, b1, b2] = [(1 + c) / 2, -(1 + c), (1 + c) / 2];
      else [b0, b1, b2] = [al, 0, -al]; // bp
      [a0, a1, a2] = [1 + al, -2 * c, 1 - al];
    }
    const o = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = o; y[i] = o;
  }
  return y;
}
const shape = (x, env) => x.map((v, i) => v * env(i / SR));
const perc = (attack, decay) => (t) => (t < attack ? t / attack : Math.exp(-(t - attack) / decay));
const norm = (x) => { const p = peak(x) || 1; return x.map((v) => v / p); };
// mix([[signal, atSeconds, gain], ...])
function mix(layers, sec) {
  const out = buf(sec ?? Math.max(...layers.map(([s, at = 0]) => at + s.length / SR)));
  for (const [s, at = 0, g = 1] of layers) {
    const o = Math.round(at * SR);
    for (let i = 0; i < s.length && o + i < out.length; i++) out[o + i] += s[i] * g;
  }
  return out;
}
const fade = (x, inS, outS) => {
  const a = Math.max(1, Math.round(inS * SR)), b = Math.max(1, Math.round(outS * SR));
  return x.map((v, i) => v * Math.min(1, i / a) * Math.min(1, (x.length - 1 - i) / b) ** 1.5);
};
// Seamless loop: equal-power crossfade of the surplus tail into the head.
function loop(x, sec, xfade) {
  const n = Math.round(sec * SR), m = Math.round(xfade * SR);
  const out = x.slice(0, n);
  for (let i = 0; i < m; i++) {
    const t = (i / m) * (Math.PI / 2);
    out[i] = x[i] * Math.sin(t) + x[n + i] * Math.cos(t);
  }
  return out;
}
const pitch = (x, rate) => {
  const out = new Float32Array(Math.floor((x.length - 1) / rate));
  for (let i = 0; i < out.length; i++) {
    const p = i * rate, k = Math.floor(p);
    out[i] = x[k] + (x[k + 1] - x[k]) * (p - k);
  }
  return out;
};
// Cut leading/trailing silence.
function trim(x, lead = 0.02, tail = 0.003) {
  const p = peak(x);
  const a = x.findIndex((v) => Math.abs(v) > p * lead);
  let b = x.length - 1;
  while (b > a && Math.abs(x[b]) < p * tail) b--;
  return x.slice(Math.max(0, a - Math.round(0.001 * SR)), b + 1);
}
const kenney = (n, filt) => trim(decode(path.join(KENNEY, `${n}.ogg`), filt));

// Mechanical building blocks.
const click = (freq, decay, q = 3) => norm(shape(filter(noise(decay * 7), 'bp', freq, q), perc(0.0004, decay)));
const thud = (freq, decay) => norm(shape(filter(noise(decay * 6), 'lp', freq, 0.9), perc(0.002, decay)));
const tone = (sec, f, env) => {
  let ph = 0;
  return buf(sec).map((_, i) => { ph += (2 * Math.PI * f(i / SR)) / SR; return Math.sin(ph) * env(i / SR); });
};
const scrape = (sec, freq, q) => norm(filter(noise(sec), 'bp', freq, q))
  .map((v, i) => v * Math.sin((Math.PI * i) / (sec * SR)) * (0.65 + 0.35 * Math.abs(rnd())));
// Kenney light hits ring like a bell when slowed down, so damp them hard.
const metal = (i, rate) => shape(norm(pitch(kenney(`impactMetal_light_00${i}`), rate)).slice(0, 0.12 * SR), perc(0.0003, 0.018));
const clack = (i, rate, f) => mix([[click(f, 0.006), 0, 1], [click(f * 0.42, 0.014), 0.002, 0.8], [metal(i, rate), 0.001, 0.45]]);

// ---------- gunshots ----------
function shots(file) {
  const x = decode(path.join(GUNS, file));
  const p = peak(x);
  const found = [];
  for (let i = 0; i < x.length; i++) {
    if (Math.abs(x[i]) < p * 0.25) continue;
    let local = 0;
    for (let k = i; k < Math.min(x.length, i + 2400); k++) local = Math.max(local, Math.abs(x[k]));
    let on = Math.max(0, i - 960); // first sample within 20 ms that reaches 6 % of this shot's peak
    while (on < i && Math.abs(x[on]) < local * 0.06) on++;
    found.push(x.slice(Math.max(0, on - 72), on + Math.round(1.35 * SR))); // 1.5 ms pre-roll
    i += Math.round(1.5 * SR);
  }
  return found;
}
function gun(name, file, count, seconds) {
  const takes = shots(file);
  if (!takes.length) throw new Error(`no shot in ${file}`);
  for (let v = 0; v < count; v++) {
    let s = takes[v % takes.length];
    if (v >= takes.length) s = pitch(s, 0.965); // too few takes: detune one
    s = s.slice(0, Math.round(seconds * SR));
    // Gentle saturation: raw shots are nearly all transient and sound thin once peak-normalised.
    const hp = norm(filter(s, 'hp', 35));
    s = fade(hp.map((x) => Math.tanh(2.5 * x) / Math.tanh(2.5)), 0.001, seconds * 0.55);
    save(`${name}_${v + 1}`, s);
  }
}

fs.mkdirSync(OUT, { recursive: true });
for (const f of fs.readdirSync(OUT)) if (f.endsWith('.mp3')) fs.rmSync(path.join(OUT, f));

gun('rifle_near', 'AR-15/D_32P.wav', 3, 1.2);
gun('rifle_mid', 'AR-15/D_24P.wav', 2, 1.3);
gun('pistol_near', 'Walther PPQ/X_39P.wav', 3, 1.0);
gun('pistol_mid', 'Walther PPQ/X_31P.wav', 2, 1.1);
gun('shotgun_near', 'Nova/O_21P.wav', 3, 1.35);
gun('shotgun_mid', 'Nova/O_17P.wav', 2, 1.35);

// ---------- Kenney impacts ----------
const set = (name, sources, filt, target = -1) =>
  sources.forEach((s, i) => save(`${name}_${i + 1}`, fade(kenney(s, filt), 0.001, 0.03), target));
const series = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}_00${i}`);
set('footstep_sand', series('footstep_snow', 5), 'highpass=f=90,lowpass=f=4200', -3);
set('impact_stone', series('impactMining', 4));
set('impact_metal', series('impactMetal_medium', 4));
set('impact_wood', series('impactWood_medium', 3));
set('impact_body', [...series('impactSoft_heavy', 2), ...series('impactPunch_medium', 2)], 'lowpass=f=6000');
set('impact_plate', series('impactPlate_heavy', 3));
for (let i = 0; i < 2; i++) {
  seed = 100 + i;
  save(`land_${i + 1}`, fade(mix([
    [norm(kenney(`impactSoft_heavy_00${i + 2}`, 'lowpass=f=2500')), 0, 1],
    [norm(kenney(`footstep_snow_00${i}`, 'lowpass=f=3500')), 0.012, 0.8],
    [thud(160, 0.05), 0, 0.7],
  ]), 0.001, 0.05));
  save(`kick_${i + 1}`, fade(mix([
    [norm(kenney(`impactPunch_heavy_00${i}`)), 0, 1],
    [thud(220, 0.04), 0.004, 0.6],
    [scrape(0.09, 1800, 0.8), 0, 0.2],
  ]), 0.001, 0.05));
}

// ---------- synthesised foley ----------
seed = 7;
save('reload_out', fade(mix([
  [click(3200, 0.005), 0, 0.7], [clack(0, 0.75, 2400), 0.03, 0.8], // catch
  [scrape(0.16, 1500, 1.4), 0.07, 0.35], // magazine sliding out
  [clack(1, 0.6, 1300), 0.2, 0.6],
]), 0.0005, 0.03), -3);
seed = 8;
save('reload_in', fade(mix([
  [scrape(0.13, 1900, 1.4), 0, 0.3],
  [clack(2, 0.65, 1700), 0.12, 0.8], [thud(380, 0.03), 0.122, 0.9], // seat
  [clack(3, 0.8, 2800), 0.2, 0.7],
]), 0.002, 0.03), -2);
seed = 9;
save('bolt', fade(mix([
  [clack(0, 0.7, 2100), 0, 0.8], [scrape(0.09, 2600, 2), 0.02, 0.35],
  [clack(4, 0.55, 1500), 0.13, 1], [thud(500, 0.02), 0.132, 0.6],
]), 0.0005, 0.04), -2);
seed = 10;
save('dry_fire', fade(mix([[click(3800, 0.003), 0, 1], [click(1700, 0.007), 0.004, 0.6], [metal(1, 1.1).slice(0, 2400), 0.002, 0.2]]), 0.0005, 0.02), -4);
seed = 11;
save('pump', fade(mix([
  [clack(2, 0.55, 1400), 0, 0.9], [scrape(0.11, 1100, 1.2), 0.015, 0.55],
  [clack(0, 0.6, 1100), 0.12, 0.7],
  [scrape(0.1, 1400, 1.2), 0.24, 0.55], [clack(3, 0.65, 1900), 0.33, 1], [thud(420, 0.025), 0.332, 0.7],
]), 0.0005, 0.05), -2);
seed = 12;
const rustle = (sec, f) => {
  const flutter = filter(noise(sec), 'lp', 30);
  const fp = peak(flutter);
  return norm(filter(filter(noise(sec), 'hp', 500), 'lp', f))
    .map((v, i) => v * Math.sin((Math.PI * i) / (sec * SR)) ** 1.5 * (0.4 + 0.6 * Math.abs(flutter[i] / fp)));
};
save('switch', fade(mix([
  [rustle(0.28, 3500), 0, 0.6], [clack(1, 0.8, 2200), 0.09, 0.45], [rustle(0.18, 5000), 0.16, 0.4], [click(2900, 0.005), 0.29, 0.4],
]), 0.003, 0.04), -6);

// gravel scrape, loopable
seed = 13;
{
  const len = 1.0, x = 0.2, total = len + x;
  const bed = norm(filter(filter(noise(total), 'hp', 250), 'lp', 3200));
  const grains = buf(total);
  for (let k = 0; k < 260; k++) {
    const at = Math.abs(rnd()) * (total - 0.02);
    const g = click(900 + Math.abs(rnd()) * 3000, 0.0015 + Math.abs(rnd()) * 0.002, 2);
    const o = Math.round(at * SR), a = 0.15 + 0.5 * rnd() ** 2;
    for (let i = 0; i < g.length && o + i < grains.length; i++) grains[o + i] += g[i] * a;
  }
  save('slide', loop(mix([[bed, 0, 0.35], [grains, 0, 1]], total), len, x), -5, 80);
}

// spring thunk + line paying out
seed = 14;
{
  const whizz = shape(filter(noise(0.55), 'bp', (t) => 3400 - 2600 * t, 4), (t) => Math.min(1, t / 0.03) * Math.max(0, 1 - t / 0.55));
  const ratchet = whizz.map((v, i) => v * (0.55 + 0.45 * Math.sin(2 * Math.PI * (90 - 40 * (i / SR)) * (i / SR))));
  save('grapple_fire', fade(mix([
    [thud(300, 0.035), 0, 1],
    [tone(0.2, (t) => 190 - 260 * t, perc(0.002, 0.04)), 0, 0.7],
    [clack(2, 0.7, 1600), 0, 0.6],
    [norm(ratchet), 0.03, 0.5],
  ]), 0.0005, 0.05), -2);
}
seed = 15;
save('grapple_hit', fade(mix([
  [norm(pitch(kenney('impactMetal_heavy_000'), 0.95)), 0, 0.9], [thud(350, 0.03), 0, 0.7],
  [metal(2, 0.9), 0.07, 0.45], [metal(3, 1.05), 0.13, 0.22],
]), 0.0005, 0.08), -2);

// rope creak: stick-slip pulse train through two resonances, loopable
seed = 16;
{
  const len = 1.6, x = 0.2;
  const pulses = buf(len + x);
  for (let t = 0; t < len + x;) {
    const swell = Math.sin(2 * Math.PI * (t / len) * 2);
    pulses[Math.round(t * SR)] = (0.6 + 0.4 * Math.abs(rnd())) * (0.45 + 0.55 * Math.abs(swell));
    t += (1 / (55 + 35 * swell)) * (1 + 0.15 * rnd());
  }
  const creak = norm(mix([[filter(pulses, 'bp', 620, 9), 0, 1], [filter(pulses, 'bp', 1450, 12), 0, 0.5]]));
  const strain = norm(filter(noise(len + x), 'bp', 320, 1.5));
  save('rope', loop(mix([[creak, 0, 1], [strain, 0, 0.1]], len + x), len, x), -8, 80);
}

seed = 17;
save('hitmarker', fade(mix([[click(2600, 0.004, 2), 0, 1], [tone(0.03, () => 1900, perc(0.0005, 0.005)), 0, 0.5]]), 0.0003, 0.01), -4);

// wind loops
seed = 18;
{
  const len = 2, x = 0.5;
  const body = filter(noise(len + x), 'bp', (t) => 700 + 180 * Math.sin((2 * Math.PI * t) / len), 0.8);
  const rumble = filter(noise(len + x), 'lp', 250);
  save('whoosh', loop(mix([[norm(body), 0, 1], [norm(rumble), 0, 0.5]], len + x), len, x), -6, 80);
}
seed = 19;
{
  const len = 12, x = 2;
  const gust = (t, k, p) => Math.sin((2 * Math.PI * k * t) / len + p);
  const low = norm(filter(noise(len + x), 'lp', (t) => 320 + 110 * gust(t, 1, 0) + 60 * gust(t, 3, 1)));
  const air = norm(filter(noise(len + x), 'bp', (t) => 800 + 250 * gust(t, 2, 2), 1.2));
  const sand = norm(filter(noise(len + x), 'hp', 4500));
  const wind = mix([
    [shape(low, (t) => 0.75 + 0.25 * gust(t, 2, 0.5)), 0, 1],
    [shape(air, (t) => 0.55 + 0.45 * gust(t, 3, 4)), 0, 0.3],
    [shape(sand, (t) => Math.max(0, gust(t, 2, 4)) ** 2), 0, 0.04],
  ], len + x);
  save('ambience', loop(filter(wind, 'hp', 50), len, x), -15, 64);
}

// ---------- manifest + licence ----------
const groups = {};
for (const n of names) (groups[n.replace(/_\d+$/, '')] ??= []).push(`${n}.mp3`);
fs.writeFileSync(path.join(OUT, 'sfx.json'), JSON.stringify(groups, null, 2) + '\n');

fs.writeFileSync(path.join(OUT, 'LICENSE.txt'), `Sound effects
=============

GUNSHOTS (rifle_*, pistol_*, shotgun_*)
Trimmed, faded and normalised from the "Prepared SFX Library" folder
(AR-15, Walther PPQ and Benelli Nova recordings). That folder shipped with NO licence
file. It appears to be The Free Firearm Sound Library, released as CC0:
https://opengameart.org/content/the-free-firearm-sound-library
Confirm the origin before relying on this.

KENNEY IMPACT SOUNDS (CC0), edited
footstep_sand_* (from the snow footsteps, low-passed), impact_*.
land_*, kick_* and grapple_hit layer Kenney samples with synthesised noise.

SYNTHESISED by tools/assets/sfx.mjs (CC0)
Entirely from generated noise/tones: slide, rope, hitmarker, whoosh, ambience.
Generated noise layered with pitched Kenney light metal hits: reload_out, reload_in,
bolt, dry_fire, pump, switch, grapple_fire.

---------------- Kenney licence text ----------------
${fs.readFileSync(path.join(ROOT, 'kenney_impact-sounds/License.txt'), 'utf8').replace(/\r/g, '')}
`);

const total = fs.readdirSync(OUT).reduce((s, f) => s + fs.statSync(path.join(OUT, f)).size, 0);
console.log(`${names.length} sounds, ${(total / 1024).toFixed(0)} KiB`);
