import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { NOTES, IDEAS } from './notes.js';
const D = JSON.parse(document.getElementById('data').textContent), K = D.report.scale;
const view = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ antialias: true }); renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.shadowMap.enabled = true; view.prepend(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x2a261f); scene.fog = new THREE.Fog(0x2a261f, 18, 40);
const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 100), orbit = new OrbitControls(camera, renderer.domElement); orbit.enableDamping = true;
scene.add(new THREE.HemisphereLight(0xdfe4f0, 0x6a563e, 2.3));
const sun = new THREE.DirectionalLight(0xfff0d8, 3.2); sun.position.set(5, 8, 4); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5 }); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02; scene.add(sun);
const rim = new THREE.DirectionalLight(0x8fb4ff, 0.9); rim.position.set(-6, 3, -5); scene.add(rim);
const ground = new THREE.Mesh(new THREE.CircleGeometry(30, 48), new THREE.MeshStandardMaterial({ color: 0x5c503e, roughness: 1 })); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.25, side: THREE.DoubleSide });
/** The game's space is left-handed: everything sits under one mirrored root. */
const world = new THREE.Group(); world.scale.x = -1; scene.add(world);
const lin = (c) => { const o = new Float32Array(c.length / 4 * 3), t = new THREE.Color(); for (let i = 0, j = 0; i < c.length; i += 4, j += 3) { t.setRGB(c[i], c[i + 1], c[i + 2], THREE.SRGBColorSpace); o.set([t.r, t.g, t.b], j); } return o; };
const truck = new THREE.Group(); world.add(truck);
for (const m of D.truck) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(m.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(m.n, 3)); g.setIndex(m.i);
  if (m.c) g.setAttribute('color', new THREE.BufferAttribute(lin(m.c), 3));
  const mesh = new THREE.Mesh(g, m.glass ? new THREE.MeshStandardMaterial({ color: 0x9fc0cc, transparent: true, opacity: 0.22, roughness: 0.1, side: THREE.DoubleSide, depthWrite: false }) : m.c ? solid : new THREE.MeshStandardMaterial({ color: 0x555555, side: THREE.DoubleSide }));
  mesh.name = m.name; mesh.position.set(...m.pos); mesh.quaternion.set(...m.q); mesh.castShadow = mesh.receiveShadow = !m.glass; truck.add(mesh);
}
const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;
const loader = new GLTFLoader(), models = {};
/** A module's GLB stores x mirrored for the game, so mirror it back to sit under the mirrored root. */
async function load(key) {
  const g = await loader.parseAsync(bytes(D.data[key]), ''), root = new THREE.Group(); g.scene.scale.x = -1; root.add(g.scene);
  root.traverse((o) => {
    if (o.isMesh) {
      const c = o.geometry.getAttribute('color'), a = new Float32Array(c.count * 3), t = new THREE.Color();
      for (let i = 0; i < c.count; i++) { t.setRGB(c.getX(i), c.getY(i), c.getZ(i), THREE.SRGBColorSpace); a.set([t.r, t.g, t.b], i * 3); }
      o.geometry.setAttribute('color', new THREE.BufferAttribute(a, 3));
      const glow = o.userData.glow;
      o.material = glow ? new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: glow, depthWrite: false, blending: glow > 0.5 ? THREE.NormalBlending : THREE.AdditiveBlending, side: THREE.DoubleSide }) : solid;
      o.castShadow = !glow; o.receiveShadow = !glow;
    }
    o.userData.home = { p: o.position.clone(), r: o.rotation.clone() };
  });
  return root;
}
const S = { id: 'all', truck: true, dmg: false, t2: false, work: false, far: false };
const ALL = ['thumper', 'plow', 'searchlight', 'shockcage', 'stacks', 'armsocket'];
let shown = [];
const stage = new THREE.Group(); world.add(stage);
function frame(dir = [1, 0.55, 0.9]) {
  const box = new THREE.Box3();
  if (S.truck) box.setFromObject(truck); else for (const s of shown) { s.updateWorldMatrix(true, true); s.traverse((o) => { if (o.isMesh && !o.userData.state) { o.geometry.computeBoundingBox(); box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)); } }); }
  const c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2;
  const dist = r / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.min(1, camera.aspect * 0.9) * (S.truck ? 0.9 : 1.05);
  orbit.target.copy(c); camera.position.copy(c).addScaledVector(new THREE.Vector3(...dir).normalize(), dist); orbit.update();
}
function show() {
  stage.clear(); shown = [];
  const ids = S.id === 'all' ? ALL : [S.id];
  for (const id of ids) {
    const r = D.report.modules.find((m) => m.id === id);
    r.at.forEach((at, i) => {
      if (!S.truck && i) return;
      const src = models[`${id}-${S.far ? 'far' : 'near'}`], m = i ? src.clone() : src;
      const holder = new THREE.Group(); holder.add(m); holder.scale.setScalar(K);
      if (S.truck) { holder.position.set(at[0] * K, at[1] * K, at[2] * K); if (id === 'stacks' && i) holder.scale.x = -K; if (id === 'armsocket' && i) holder.scale.x = -K; }
      else { holder.position.set(0, 0, 0); stage.add(holder); holder.updateWorldMatrix(true, true); const b = new THREE.Box3().setFromObject(holder); holder.position.y = -b.min.y + 0.02; }
      stage.add(holder); shown.push(holder);
    });
  }
  truck.visible = S.truck;
  truck.getObjectByName("gun").visible = !ids.includes("thumper") && !ids.includes("sling");
  visibility();
}
function visibility() {
  for (const h of shown) h.traverse((o) => { const s = o.userData.state; if (s) o.visible = s === 'dmg' ? S.dmg : s === 't2' ? S.t2 : S.work; });
}
const t0 = performance.now();
function play(o, a, t) {
  if (a.shape === 'flicker') { o.visible = Math.sin(t * 47) + Math.sin(t * 31) > -0.4; return; }
  if (a.shape === 'flame') { const k = 0.85 + 0.15 * Math.sin(t * 40) * Math.sin(t * 17); o.scale.set(k, 0.8 + 0.3 * k * k, k); return; }
  const u = ((t - (a.delay || 0)) % 2.4 + 2.4) % 2.4 / 2.4;
  const f = a.shape === 'spin' ? u : a.shape === 'kick' ? (u < 0.07 ? u / 0.07 : Math.max(0, 1 - (u - 0.07) / 0.6) ** 2) : a.shape === 'snap' ? (u > 0.3 && u < 0.6 ? Math.sin((u - 0.3) / 0.3 * Math.PI) : 0) : (1 - Math.cos(u * Math.PI * 2)) / 2;
  const v = a.shape === 'wave' && a.from < 0 && a.to > 0 ? a.to * Math.sin(u * Math.PI * 2) : a.from + (a.to - a.from) * f, axis = a.prop[1];
  // the GLB holds x mirrored: moves along x and turns about y and z run the other way
  if (a.prop[0] === 't') o.position[axis] += axis === 'x' ? -v : v; else o.rotation[axis] += axis === 'x' ? v : -v;
}
/** A linked piece (ram, spring, line) keeps its anchor and stretches to a point that rides on another node. */
function link(h, o) {
  const l = o.userData.link, to = h.getObjectByName(l.node); if (!to) return;
  const home = o.userData.home, end = new THREE.Vector3(-l.at[0], l.at[1], l.at[2]);
  if (!o.userData.local) { const rest = o.parent.worldToLocal(o.parent.localToWorld(end.clone())); o.userData.local = { rest: rest.clone().sub(home.p), on: to.worldToLocal(o.parent.localToWorld(end.clone())) }; }
  const { rest, on } = o.userData.local, now = o.parent.worldToLocal(to.localToWorld(on.clone())).sub(home.p), d = rest.clone().normalize(), k = now.length() / rest.length() - 1;
  const stretch = new THREE.Matrix4().set(1 + k * d.x * d.x, k * d.x * d.y, k * d.x * d.z, 0, k * d.y * d.x, 1 + k * d.y * d.y, k * d.y * d.z, 0, k * d.z * d.x, k * d.z * d.y, 1 + k * d.z * d.z, 0, 0, 0, 0, 1);
  o.matrixAutoUpdate = false;
  o.matrix.makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(d, now.normalize())).multiply(stretch).setPosition(home.p);
  o.matrixWorldNeedsUpdate = true;
}
function animate() {
  const t = (performance.now() - t0) / 1000;
  for (const h of shown) {
    h.traverse((o) => {
      const a = o.userData.anim; if (!a || !o.userData.home) return;
      o.position.copy(o.userData.home.p); o.rotation.copy(o.userData.home.r); o.scale.set(1, 1, 1);
      if (S.work) for (const x of [].concat(a)) play(o, x, t);
    });
    h.updateWorldMatrix(true, true);
    h.traverse((o) => { if (o.userData.link && o.userData.home) link(h, o); });
  }
  orbit.update(); renderer.render(scene, camera); requestAnimationFrame(animate);
}
const bar = document.getElementById('mods'), info = document.getElementById('info');
function btn(label, on, pressed, host = bar) { const b = document.createElement('button'); b.textContent = label; b.onclick = on; b.dataset.label = label; if (pressed !== undefined) b.setAttribute('aria-pressed', pressed); host.append(b); return b; }
function ui() {
  bar.textContent = '';
  for (const [id, name] of [['all', 'Full truck'], ...D.report.modules.map((m) => [m.id, m.name])]) btn(name, () => { S.id = id; if (id === 'all') S.truck = true; ui(); show(); frame(); }, S.id === id);
  const gap = document.createElement('span'); gap.style.width = '14px'; bar.append(gap);
  for (const [k, label] of [['truck', 'On truck'], ['work', 'Work it'], ['t2', 'Upgraded'], ['dmg', 'Damaged'], ['far', 'Far detail']]) btn(label, () => { S[k] = !S[k]; if (k === 'truck' && !S.truck && S.id === 'all') S.id = 'thumper'; ui(); show(); if (k === 'truck') frame(); }, S[k]);
  const r = D.report.modules.find((m) => m.id === S.id), kb = (l) => `${(l.bytes / 1024).toFixed(0)} KB, ${l.tris.toLocaleString()} triangles`;
  if (r) { const n = NOTES[r.id]; info.innerHTML = `<h1>${r.name}</h1><div class="m">${n.kind} · ${r.mount}</div><h2>How it plays</h2><p>${n.play}</p><h2>What it costs you</h2><p>${n.cost}</p><h2>Verdict: ${n.verdict}</h2><p>${n.why}</p><div class="m">near ${kb(r.near)}<br>far ${kb(r.far)}<br>moving: ${r.nodes.filter((x) => !/^(dmg|t2|fx)_/.test(x)).join(', ')}</div>`; }
  else { const total = D.report.modules.reduce((s, m) => s + m.near.bytes + m.far.bytes, 0); info.innerHTML = `<h1>Truck modules</h1><p>Eight crew-worked modules on the game's own pickup. Pick one above. The full truck leaves out two that clash: the harpoon reel (shares the bumper with the plow) and the man-sling (shares the bed with the Thumper).</p><div class="m">all 16 files: ${(total / 1048576).toFixed(2)} MB raw</div>${IDEAS}`; }
}
const views = document.getElementById('views');
for (const [n, d] of [['3/4', [1, 0.55, 0.9]], ['Side', [1, 0.12, 0]], ['Rear', [0.7, 0.6, -1]], ['Top', [0.05, 1, 0.01]]]) btn(n, () => frame(d), undefined, views);
new ResizeObserver(() => { const { clientWidth: w, clientHeight: h } = view; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); frame(); }).observe(view);
(async () => {
  for (const m of D.report.modules) for (const l of ['near', 'far']) models[`${m.id}-${l}`] = await load(`${m.id}-${l}`);
  ui(); show(); frame(); animate(); document.body.dataset.ready = '1';
  window.V = { set(o) { Object.assign(S, o); ui(); show(); }, frame };
})();
