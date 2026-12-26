import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const $ = (s) => document.querySelector(s);
const INFO = JSON.parse($('#info').textContent);
const PARTS = ['Head', 'Torso', 'Left arm', 'Right arm', 'Left leg', 'Right leg'];
const renderer = new THREE.WebGLRenderer({ antialias: true, canvas: $('canvas') });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(36, 1, 0.05, 200), orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true; orbit.maxPolarAngle = Math.PI * 0.52;

const LIGHTS = { night: { bg: 0x0b0f16, sky: 0x33415c, ground: 0x0c0a08, hemi: 1.1, sun: 0xaec4ee, sunI: 2.4, rim: 0xc9d6ff, rimI: 3.2, fill: 0xffb066, fillI: 4.5 }, day: { bg: 0x8d7f69, sky: 0xcfd8e6, ground: 0x6b5334, hemi: 1.5, sun: 0xffe6c0, sunI: 3.0, rim: 0xfff2dd, rimI: 1.0, fill: 0xffffff, fillI: 0 } };
const hemi = new THREE.HemisphereLight(), sun = new THREE.DirectionalLight(), rim = new THREE.DirectionalLight(), fill = new THREE.PointLight(0xffb066, 1, 12, 1.6);
sun.position.set(3, 5, 4); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.012;
rim.position.set(-3, 3, -5); fill.position.set(-1.6, 0.9, 1.8);
scene.add(hemi, sun, rim, fill);
const ground = new THREE.Mesh(new THREE.CircleGeometry(30, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ roughness: 1 }));
ground.receiveShadow = true; scene.add(ground);
function light(name) {
  const l = LIGHTS[name]; scene.background = new THREE.Color(l.bg); scene.fog = new THREE.Fog(l.bg, 9, 32);
  ground.material.color.set(name === 'night' ? 0x1b1712 : 0x8c7450);
  hemi.color.set(l.sky); hemi.groundColor.set(l.ground); hemi.intensity = l.hemi; sun.color.set(l.sun); sun.intensity = l.sunI; rim.color.set(l.rim); rim.intensity = l.rimI; fill.intensity = l.fillI;
}

/** Vertex colour flesh with procedural pores, wet patches and fine bumps, fixed to the rest pose so it moves with the skin. */
function flesh(flat = false) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0, wireframe: flat });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vRest;
float h3(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}
float bumpH(vec3 p){return n3(p*90.)*.6+n3(p*260.)*.4;}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb*=.82+.36*n3(vRest*140.);')
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
float redness=clamp((vColor.r-vColor.g*1.9)*9.,0.,1.);
roughnessFactor=mix(roughnessFactor+.2*(n3(vRest*30.)-.5),.24,max(redness,smoothstep(.66,.8,n3(vRest*9.))*.5));`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{float e=.0022;float b=bumpH(vRest);vec3 g=vec3(bumpH(vRest+vec3(e,0,0))-b,bumpH(vRest+vec3(0,e,0))-b,bumpH(vRest+vec3(0,0,e))-b)/e;
vec3 dpx=dFdx(-vViewPosition),dpy=dFdy(-vViewPosition);float hx=dot(g,dFdx(vRest)),hy=dot(g,dFdy(vRest));
vec3 r1=cross(dpy,normal),r2=cross(normal,dpx);float det=dot(dpx,r1);normal=normalize(abs(det)*normal-sign(det)*.0016*(hx*r1+hy*r2));}`);
  };
  return m;
}
const bytes = async (id) => { const b64 = document.getElementById(id).textContent.trim(); const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); };
const loader = new GLTFLoader(), cache = new Map();
const glb = async (id) => { if (!cache.has(id)) cache.set(id, loader.parseAsync(await bytes(id), '')); return cache.get(id); };

const state = { model: 'zombie', lod: 'near', clip: null, speed: 1, paused: false, off: new Set(), light: 'day', wire: false, weak: false };
let current = null, mixer = null, extras = [];

function prepare(gltf) {
  const root = gltf.scene; let mesh;
  root.traverse((o) => { if (o.isSkinnedMesh) mesh = o; });
  mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
  const ranges = mesh.userData.ranges ?? gltf.parser.json.meshes[0].extras.ranges;
  if (!mesh.geometry.userData.grouped) { mesh.geometry.clearGroups(); ranges.forEach(([s, c], i) => c && mesh.geometry.addGroup(s, c, i)); mesh.geometry.userData.grouped = true; }
  mesh.material = ranges.map(() => flesh());
  return { root, mesh, ranges, json: gltf.parser.json };
}
async function show() {
  const spec = INFO.models[state.model];
  const id = spec.lods[state.lod];
  const gltf = await glb(id), animsFrom = await glb(spec.lods.near);
  if (current) scene.remove(current.root);
  for (const e of extras) scene.remove(e); extras = []; horde = null;
  current = prepare(gltf); scene.add(current.root);
  mixer = new THREE.AnimationMixer(current.root);
  current.clips = animsFrom.animations;
  play(state.clip && current.clips.some((c) => c.name === state.clip) ? state.clip : current.clips[0].name);
  applyParts(); ui(); frame(false);
}
let action = null;
function play(name) {
  state.clip = name; mixer.stopAllAction();
  const clip = current.clips.find((c) => c.name === name);
  action = mixer.clipAction(clip); action.play();
  for (const e of extras) scene.remove(e); extras = [];
  if (name === 'pin_bite') victim();
  ui();
}
/** The game's own robot lying on its back under the pinning zombie. */
async function victim() {
  const g = await glb('victim');
  if (state.clip !== 'pin_bite') return;
  const root = g.scene.clone(); root.traverse((o) => { if (o.isMesh) { o.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.25 }); o.castShadow = o.receiveShadow = true; } });
  root.rotation.set(Math.PI / 2, Math.PI, 0); root.position.set(0, 0.14, -1.12); scene.add(root); extras.push(root);
}
function applyParts() {
  if (!current) return;
  const spec = INFO.models[state.model];
  current.mesh.material.forEach((m, i) => { m.visible = !state.off.has(i); m.wireframe = state.wire; const weak = !spec.parts && i > 0; m.roughness = weak ? 0.3 : 0.72; m.emissive.set(weak && state.weak ? 0xff5a1e : weak ? 0x2a0604 : 0x000000); m.emissiveIntensity = weak && state.weak ? 0.75 : 1; });
}
function frame(reset = true) {
  const spec = INFO.models[state.model];
  if (!reset && frame.last === state.model) return;
  frame.last = state.model;
  const h = spec.height, r = spec.radius, narrow = innerWidth < 760;
  const dist = Math.max(h * 1.35, r * (narrow ? 4.6 : 2.6)) / Math.tan((camera.fov * Math.PI) / 360) * 0.62;
  orbit.target.set(0, h * 0.5, 0); camera.position.set(dist * 0.55, h * 0.62, dist * 0.83); orbit.update();
}

// ---------- the far crowd: one instanced draw, animated from a vertex texture ----------
let horde = null;
async function crowd() {
  const meta = INFO.vat, buf = new Int16Array(await bytes('vat'));
  const gltf = await glb(INFO.models.zombie.lods.far);
  let src; gltf.scene.traverse((o) => { if (o.isSkinnedMesh) src = o; });
  const w = meta.verts, hgt = meta.rows, data = new Float32Array(w * hgt * 4);
  for (let i = 0; i < w * hgt; i++) { data[i * 4] = buf[i * 3] * meta.scale; data[i * 4 + 1] = buf[i * 3 + 1] * meta.scale; data[i * 4 + 2] = buf[i * 3 + 2] * meta.scale; }
  const tex = new THREE.DataTexture(data, w, hgt, THREE.RGBAFormat, THREE.FloatType); tex.needsUpdate = true;
  const geo = new THREE.InstancedBufferGeometry();
  geo.setIndex(src.geometry.index); for (const k of ['position', 'normal', 'color']) geo.setAttribute(k, src.geometry.attributes[k]);
  geo.setAttribute('vid', new THREE.BufferAttribute(Float32Array.from({ length: w }, (_, i) => i), 1));
  const N = 150, off = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) { const stream = i % 4, a = [0.3, 2.0, 3.6, 5.2][stream] + Math.sin(i * 7.3) * 0.42, d = 6 + ((i * 0.618) % 1) * 15; off.set([Math.sin(a) * d, Math.cos(a) * d, a + Math.PI, (i * 0.381) % 1], i * 4); }
  geo.setAttribute('off', new THREE.InstancedBufferAttribute(off, 4)); geo.instanceCount = N;
  const c = meta.clips.lope, uni = { vat: { value: tex }, time: { value: 0 } };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uni);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform sampler2D vat;uniform float time;attribute float vid;attribute vec4 off;')
      .replace('#include <beginnormal_vertex>', `float cy=cos(off.z),sy=sin(off.z);mat3 turn=mat3(cy,0.,-sy,0.,1.,0.,sy,0.,cy);
vec3 objectNormal=turn*normal;`)
      .replace('#include <begin_vertex>', `float f=fract(time/${c.duration.toFixed(3)}+off.w)*${c.frames}.;int f0=int(f),f1=int(mod(float(f0+1),${c.frames}.));
vec3 a=texelFetch(vat,ivec2(int(vid),${c.start}+f0),0).xyz,b=texelFetch(vat,ivec2(int(vid),${c.start}+f1),0).xyz;
vec3 transformed=turn*mix(a,b,fract(f))+vec3(off.x,0.,off.y);`);
  };
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.userData.uni = uni;
  return mesh;
}

// ---------- interface ----------
function buttons(el, list, on, click) {
  el.replaceChildren(...list.map(([value, label]) => { const b = document.createElement('button'); b.textContent = label; b.setAttribute('aria-pressed', on(value)); b.onclick = () => click(value); return b; }));
}
function ui() {
  const spec = INFO.models[state.model];
  buttons($('#models'), Object.entries(INFO.models).map(([k, v]) => [k, v.label]), (v) => v === state.model, (v) => { state.model = v; state.off.clear(); state.clip = null; state.lod = 'near'; show(); });
  buttons($('#clips'), (current?.clips ?? []).map((c) => [c.name, c.name.replace('_', ' and ')]), (v) => v === state.clip, play);
  buttons($('#lods'), [...Object.keys(spec.lods).map((k) => [k, `${k} · ${(spec.tris[k] / 1000).toFixed(1)}k`]), ...(state.model === 'zombie' ? [['crowd', 'far crowd ×150']] : [])], (v) => (v === 'crowd' ? !!horde : !horde && v === state.lod), async (v) => {
    if (v === 'crowd') { if (horde) return; const m = await crowd(); horde = m; scene.add(m); extras.push(m); current.root.visible = false; camera.position.set(9, 7, 13); orbit.target.set(0, 0.6, 0); orbit.update(); ui(); }
    else { const was = !!horde; state.lod = v; await show(); if (was) { frame.last = null; frame(false); } }
  });
  buttons($('#parts'), spec.parts ? PARTS.map((p, i) => [i, p]) : [], (i) => !state.off.has(i), (i) => { state.off.has(i) ? state.off.delete(i) : state.off.add(i); if (i >= 4 && state.off.has(4) && state.off.has(5) && state.clips) state.clip = 'crawl'; applyParts(); const want = state.off.has(4) || state.off.has(5) ? 'crawl' : state.off.has(2) && state.off.has(3) ? 'biter' : null; if (want && state.clip !== want) play(want); else ui(); });
  $('#partsBox').hidden = !spec.parts;
  buttons($('#view'), [['night', 'night'], ['day', 'day'], ...(spec.parts ? [] : [['weak', 'show weak points']]), ['wire', 'wireframe'], ['pause', state.paused ? 'play' : 'pause'], ['slow', 'slow motion']], (v) => v === state.light || (v === 'wire' && state.wire) || (v === 'weak' && state.weak) || (v === 'slow' && state.speed < 1), (v) => {
    if (v === 'wire') state.wire = !state.wire; else if (v === 'weak') state.weak = !state.weak; else if (v === 'pause') state.paused = !state.paused; else if (v === 'slow') state.speed = state.speed < 1 ? 1 : 0.25; else { state.light = v; light(v); }
    applyParts(); ui();
  });
  $('#title').textContent = spec.title; $('#notes').replaceChildren(...spec.notes.map(([k, v]) => { const p = document.createElement('p'), b = document.createElement('b'); b.textContent = k + ': '; p.append(b, v); return p; }));
}
function resize() { const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight; if (renderer.domElement.width !== Math.floor(w * renderer.getPixelRatio()) || renderer.domElement.height !== Math.floor(h * renderer.getPixelRatio())) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); } }
const clock = new THREE.Timer();
let t = 0;
renderer.setAnimationLoop(() => {
  clock.update(); const dt = Math.min(0.05, clock.getDelta()) * (state.paused ? 0 : state.speed); t += dt;
  resize(); mixer?.update(dt); if (horde) horde.userData.uni.time.value = t; orbit.update(); renderer.render(scene, camera);
});
light('day');
show().then(() => { document.body.dataset.ready = '1'; });
window.viewer = { state, show, play, camera, orbit, seek(x) { state.paused = true; action.time = x * action.getClip().duration; mixer.update(0); }, ui };
