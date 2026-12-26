import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { lookFor, unpack } from 'looks';
import { dress, numbers } from './dress.js';

const $ = (s) => document.querySelector(s);
const renderer = new THREE.WebGLRenderer({ antialias: true, canvas: $('canvas') });
renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.shadowMap.enabled = true; renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(34, 1, 0.05, 100), orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true; orbit.maxPolarAngle = Math.PI * 0.53;
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.45;
const hemi = new THREE.HemisphereLight(), sun = new THREE.DirectionalLight(), rim = new THREE.DirectionalLight(0xd5e0ff, 2);
sun.position.set(3, 5, 4); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.01; rim.position.set(-3, 3, -5);
const ground = new THREE.Mesh(new THREE.CircleGeometry(30, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ roughness: 1 })); ground.receiveShadow = true;
scene.add(hemi, sun, rim, ground);
const LIGHT = { day: { bg: 0x8d7f69, floor: 0x8c7450, sky: 0xcfd8e6, gnd: 0x6b5334, hemi: 0.9, sun: 0xffe6c0, sunI: 2.6 }, night: { bg: 0x0b0f16, floor: 0x1b1712, sky: 0x33415c, gnd: 0x0c0a08, hemi: 0.8, sun: 0xaec4ee, sunI: 1.7 } };
function light(name) { const l = LIGHT[name]; scene.background = new THREE.Color(l.bg); scene.fog = new THREE.Fog(l.bg, 10, 30); ground.material.color.set(l.floor); hemi.color.set(l.sky); hemi.groundColor.set(l.gnd); hemi.intensity = l.hemi; sun.color.set(l.sun); sun.intensity = l.sunI; scene.environmentIntensity = name === 'night' ? 0.2 : 0.45; }

/** Finish per material code: roughness, metalness, glow. Scratches and grain from noise in the rest pose. */
const material = new THREE.MeshStandardMaterial({ vertexColors: true });
material.onBeforeCompile = (s) => {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float code;varying float vCode;varying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCode=code;vRest=position;');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying float vCode;varying vec3 vRest;
float h3(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}
bool is(float k){return abs(vCode-k)<.5;}`)
    .replace('#include <color_fragment>', `#include <color_fragment>
float grain=n3(vRest*420.), scratch=n3(vec3(vRest.x*900.,vRest.y*60.,vRest.z*900.));
diffuseColor.rgb*=is(4.)?.75+.5*n3(vRest*700.):.9+.2*grain;
if((is(0.)||is(7.)||is(1.))&&scratch>.83)diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.3),(scratch-.83)*2.5);`)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=(is(2.)?.34:is(3.)?.24:is(4.)?.95:is(5.)?.8:is(1.)?.48:.55)+.18*(n3(vRest*35.)-.5);')
    .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=is(2.)||is(3.)?.95:is(1.)?.6:is(0.)||is(7.)||is(8.)?.25:0.;')
    .replace('#include <emissivemap_fragment>', 'if(is(6.))totalEmissiveRadiance=diffuseColor.rgb*2.6;if(is(9.))totalEmissiveRadiance=diffuseColor.rgb*1.8;');
};

const bytes = async (id) => { const raw = Uint8Array.from(atob(document.getElementById(id).textContent.trim()), (c) => c.charCodeAt(0)); return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); };
const loader = new GLTFLoader(), sources = {};
const source = (level) => (sources[level] ??= bytes(`robot-${level}`).then((b) => loader.parseAsync(b, '')));
const CLIPS = JSON.parse($('#clipmeta').textContent);
let clips;
async function loadClips() {
  const data = new Int16Array(await bytes('clipdata')), n = CLIPS.joints.length, stride = 4 + n * 4;
  const gltf = await source('near'); const names = CLIPS.joints;
  clips = Object.fromEntries(Object.entries(CLIPS.clips).map(([name, c]) => {
    const times = Float32Array.from({ length: c.frames }, (_, f) => (f / (c.frames - 1)) * c.duration);
    const tracks = names.map((jn, j) => { const q = new Float32Array(c.frames * 4); for (let f = 0; f < c.frames; f++) { const o = c.offset + f * stride + 4 + j * 4, l = Math.hypot(data[o], data[o + 1], data[o + 2], data[o + 3]); for (let k = 0; k < 4; k++) q[f * 4 + k] = data[o + k] / l; } return new THREE.QuaternionKeyframeTrack(`${THREE.PropertyBinding.sanitizeNodeName(jn)}.quaternion`, times, q); });
    const p = new Float32Array(c.frames * 3); for (let f = 0; f < c.frames; f++) for (let k = 0; k < 3; k++) p[f * 3 + k] = data[c.offset + f * stride + k] / 8000;
    if (name === 'crawl') for (let f = 0; f < c.frames; f++) p[f * 3 + 2] += 0.2;
    tracks.push(new THREE.VectorKeyframeTrack('pelvis.position', times, p));
    return [name, new THREE.AnimationClip(name, c.duration, tracks)];
  }));
  return gltf;
}

const state = { name: 'Josef', level: 'near', clip: 'idle', light: 'day', squad: false, off: new Set(), face: null, kit: null, paused: false };
const PARTS = ['head', 'torso', 'left arm', 'right arm', 'left leg', 'right leg', 'left shoulder', 'right shoulder', 'chest plate', 'back plate', 'left bracer', 'right bracer'];
/** What leaves with what: a torn arm takes its shoulder and bracer. */
const TAKES = { 2: [6, 10], 3: [7, 11] };
let crew = [], info = null;

async function robot(name, slot) {
  const gltf = await source(state.level), look = unpack(lookFor(name));
  // No two in the lineup share paint or kit.
  if (slot > 0) { const lead = unpack(lookFor(state.name)); look.paint = (lead.paint + slot) % 8; look.kit = (lead.kit + slot) % 4; look.face = (lead.face + slot) % 3; }
  if (state.face !== null) look.face = state.face; if (state.kit !== null) look.kit = state.kit;
  const root = clone(gltf.scene);
  const meshes = []; root.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); });
  let tris = 0, draws = 0;
  for (const m of meshes) {
    const keep = m.name === 'body' || m.name === `face${look.face}` || m.name === `kit${look.kit}`;
    if (!keep) { m.removeFromParent(); continue; }
    const g = m.geometry.clone(), pos = g.attributes.position, col = g.attributes.color;
    g.setAttribute('code', new THREE.BufferAttribute(Float32Array.from({ length: col.count }, (_, i) => Math.floor(Math.round(col.getW(i) * 255) / 16)), 1));
    const arr = Float32Array.from({ length: col.count * 4 }, (_, i) => col.array[i]);
    dress(pos.array, arr, look);
    g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: col.count * 3 }, (_, i) => arr[((i / 3) | 0) * 4 + (i % 3)]), 3));
    const ranges = m.userData.ranges, limb = m.userData.limb;
    g.clearGroups();
    ranges.forEach(([s, c], i) => { const id = limb ? PARTS.length && (limb === 'HEAD' ? 0 : 1) : i; if (c && !state.off.has(id)) g.addGroup(s, c, 0); });
    m.geometry = g; m.material = [material]; m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
    tris += g.groups.reduce((a, b) => a + b.count, 0) / 3; draws++;
  }
  // The number: flat bars on the back plate, riding the upper spine.
  if (!state.off.has(9) && !state.off.has(1)) addNumber(root, meshes.find((m) => m.name === 'body'), look);
  const mixer = new THREE.AnimationMixer(root), action = mixer.clipAction(clips[state.clip]);
  action.play();
  if (state.clip === 'death') { action.setLoop(THREE.LoopRepeat); }
  return { root, mixer, action, look, tris, draws };
}
function addNumber(root, body, look) {
  const quads = numbers(look, look.kit === 2).back, P = [], I = [], si = [], sw = [], bone = body.skeleton.bones.findIndex((b) => b.name === 'spine_03');
  quads.forEach((q, i) => { for (const p of q) { P.push(...p); si.push(bone, 0, 0, 0); sw.push(1, 0, 0, 0); } const o = i * 4; I.push(o, o + 1, o + 2, o, o + 2, o + 3, o, o + 2, o + 1, o, o + 3, o + 2); });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4)); g.setIndex(I); g.computeVertexNormals();
  const light_ = [0, 1, 2, 3, 4, 5, 6, 7].includes(look.paint) && [0, 7].includes(look.paint);
  const m = new THREE.SkinnedMesh(g, new THREE.MeshStandardMaterial({ color: light_ ? 0x17171a : 0xd6d2c4, roughness: 0.6, side: THREE.DoubleSide }));
  m.frustumCulled = false; body.parent.add(m); m.bind(body.skeleton, body.bindMatrix);
}
const PLACES = [[0, 0.3, 0], [-0.95, -0.1, 0.18], [0.95, -0.1, -0.18], [-1.85, -0.55, 0.32], [1.85, -0.55, -0.32], [0, -1.1, 0]];
const BOTS = ['Mira', 'Dex', 'Nova', 'Raf', 'Juno'];
let token = 0;
async function show() {
  const mine = ++token;
  const names = state.squad ? [state.name, ...BOTS] : [state.name];
  const next = await Promise.all(names.map((n, i) => robot(n, i)));
  if (mine !== token) return;
  for (const r of crew) scene.remove(r.root);
  crew = next;
  crew.forEach((r, i) => { if (state.squad) { const [x, z, a] = PLACES[i]; r.root.position.set(x, 0, z); r.root.rotation.y = a; r.mixer.update(i * 0.37); } scene.add(r.root); });
  ui();
  document.body.dataset.ready = '1';
}
function frame() {
  const narrow = innerWidth < 760;
  if (state.squad) { orbit.target.set(0, 0.85, -0.2); camera.position.set(1.2, 1.7, narrow ? 12 : 6); } else { orbit.target.set(0, 0.92, 0); camera.position.set(1.35, 1.35, narrow ? 4.2 : 3.1); }
  orbit.update();
}
function buttons(el, list, on, click) { el.replaceChildren(...list.map(([v, label]) => { const b = document.createElement('button'); b.textContent = label; b.setAttribute('aria-pressed', on(v)); b.onclick = () => click(v); return b; })); }
function ui() {
  const lead = crew[0], report = JSON.parse($('#report').textContent);
  $('#stats').textContent = `Shown: ${(lead.tris / 1000).toFixed(1)}k triangles, ${lead.draws} meshes (the game would merge them into one draw). Far level ${(report.far.worst / 1000).toFixed(1)}k.`;
  buttons($('#clips'), Object.keys(clips).map((c) => [c, c.replace(/([A-Z])/g, ' $1').toLowerCase()]), (v) => v === state.clip, (v) => { state.clip = v; show(); });
  buttons($('#faces'), [[null, 'from name'], [0, 'slit'], [1, 'three eyes'], [2, 'grille']], (v) => v === state.face, (v) => { state.face = v; show(); });
  buttons($('#kits'), [[null, 'from name'], [0, 'radio'], [1, 'goggles'], [2, 'power pack'], [3, 'lamp']], (v) => v === state.kit, (v) => { state.kit = v; show(); });
  buttons($('#lods'), ['near', 'mid', 'far'].map((l) => [l, `${l} · ${(report[l].worst / 1000).toFixed(1)}k`]), (v) => v === state.level, (v) => { state.level = v; show(); });
  buttons($('#parts'), PARTS.map((p, i) => [i, p]), (i) => !state.off.has(i), (i) => { const off = !state.off.has(i); for (const k of [i, ...(TAKES[i] ?? [])]) off ? state.off.add(k) : state.off.delete(k); show(); });
  buttons($('#view'), [['squad', 'squad of six'], ['day', 'day'], ['night', 'night'], ['pause', state.paused ? 'play' : 'pause']], (v) => v === state.light || (v === 'squad' && state.squad), (v) => {
    if (v === 'squad') { state.squad = !state.squad; frame(); show(); return; }
    if (v === 'pause') state.paused = !state.paused; else { state.light = v; light(v); }
    ui();
  });
}
$('#name').value = state.name; $('#name').oninput = (e) => { state.name = e.target.value.slice(0, 16) || 'Josef'; show(); };
const timer = new THREE.Timer();
renderer.setAnimationLoop(() => {
  timer.update(); const dt = Math.min(0.05, timer.getDelta()) * (state.paused ? 0 : 1);
  const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight;
  if (renderer.domElement.width !== Math.floor(w * renderer.getPixelRatio()) || renderer.domElement.height !== Math.floor(h * renderer.getPixelRatio())) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  for (const r of crew) r.mixer.update(dt);
  orbit.update(); renderer.render(scene, camera);
});
light('day'); frame();
loadClips().then(show);
window.viewer = { state, show, camera, orbit, frame, light, seek(x) { state.paused = true; for (const r of crew) { r.action.time = x * r.action.getClip().duration; r.mixer.update(0); } } };
