// The gunsmith's bench: its own scene with the gun in parts, a tree of mounts, what fits, and what it does to the numbers.
import '@babylonjs/core/Culling/ray';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { PRESETS, boltOf, clone, decode, defOf, encode, faults, loadout, misfit, modelOf, partOf, type Build, type WeaponDef } from '@shared/gunsmith';
import { KINDS, PARTS, type Part, type Slot } from '@shared/parts';
import { GUN } from '@shared/tuning';
import type { Game } from './game';
import { Armoury, glassMaterial, gunMaterial } from './guns';
import { save, settings } from './settings';
import { ROOM, buildClamp, buildWorkshop, type Workshop } from './workshop';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const button = (text: string, on: () => void, cls = ''): HTMLButtonElement => { const b = el('button', cls, text); b.type = 'button'; b.onclick = on; return b; };
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** Which way each kind comes off, in receiver space (x muzzle, y left, z up), and how far out it sits when exploded, mm. */
const OFF: Partial<Record<Part['kind'], [number, number, number]>> = {
  barrel: [150, 0, 0], gas: [40, 0, 45], hand: [70, 0, -60], muzzle: [90, 0, 0], buffer: [-70, 0, 0], stock: [-110, 0, 0], grip: [-25, 0, -70], cover: [0, 0, 70], slide: [0, 0, 60],
  fore: [0, 0, -65], mag: [0, 0, -95], optic: [0, 0, 65], rear: [-30, 0, 60], front: [25, 0, 60], mount: [0, 0, 45], side: [0, 65, 0], charge: [-60, 0, 45], trigger: [0, 0, -55], tube: [120, 0, -45], back: [-55, 0, -10],
};
interface Piece { path: string; part: Part; node: TransformNode; meshes: Mesh[]; home: Vector3; off: Vector3; /** 1 while coming on or going away, 0 in place. */ out: number; leaving: boolean; radius: number }

/** The numbers, recoil as a robot feels it: label, value, text, whether more is better, and the value of a full bar. The first eight always show. */
const ROWS: [string, (d: WeaponDef) => number, (v: number) => string, boolean, number][] = [
  ['Recoil', (d) => d.kickP * 1000 * GUN.robotSteady, (v) => v.toFixed(1), false, 22],
  ['Handling', (d) => d.ergo, (v) => v.toFixed(0), true, 100],
  ['Aim time', (d) => d.adsTime * 1000, (v) => `${v.toFixed(0)} ms`, false, 400],
  ['Spread', (d) => d.moa, (v) => `${v.toFixed(v < 10 ? 2 : 0)} MOA`, false, 10],
  ['Weight', (d) => d.kg, (v) => `${v.toFixed(2)} kg`, false, 9],
  ['Fire rate', (d) => 60 / d.interval, (v) => v.toFixed(0), true, 1000],
  ['Magazine', (d) => d.mag, (v) => v.toFixed(0), true, 100],
  ['Reload', (d) => (d.shell || d.reload), (v) => `${v.toFixed(2)} s`, false, 5],
  ['Side recoil', (d) => d.kickY * 1000 * GUN.robotSteady, (v) => v.toFixed(1), false, 11],
  ['Hip spread', (d) => d.hip * 1000, (v) => v.toFixed(1), false, 50],
  ['Velocity', (d) => d.speed, (v) => `${v.toFixed(0)} m/s`, true, 1000],
  ['Heat', (d) => d.heat * 100, (v) => `${v.toFixed(2)} %`, false, 8],
  ['Cooling', (d) => d.cool * 100, (v) => `${v.toFixed(1)} %/s`, true, 25],
  ['Noise', (d) => d.noise, (v) => `${v.toFixed(0)} dB`, false, 180],
  ['Jams', (d) => d.jam * 100, (v) => `${v.toFixed(3)} %`, false, 0.4],
];

export class Bench {
  /** Part numbers in the truck: only those can be fitted on the road. Null: everything. */
  owned: Set<number> | null = null;
  /** Called to leave. */
  onClose = (): void => {};
  private readonly game: Game;
  private readonly root = el('div', 'bench');
  private readonly tree = el('div', 'tree');
  private readonly list = el('div', 'fits');
  private readonly stats = el('div', 'stats');
  private readonly top = el('div', 'top');
  private readonly foot = el('div', 'foot');
  private readonly say = el('div', 'say');
  private scene: Scene | null = null;
  private cam!: FreeCamera;
  private armoury!: Armoury;
  private metal!: StandardMaterial;
  private glass!: StandardMaterial;
  private lit!: StandardMaterial;
  private rig!: TransformNode;
  private shop!: Workshop;
  private clamp!: Mesh;
  private shade!: ShadowGenerator;
  private readonly keys = new Set<string>();
  private more = false;
  private pieces: Piece[] = [];
  private carry = 0;
  private build: Build = clone(PRESETS[0].build);
  /** The gun as carried: what the numbers are compared with. */
  private before: Build = this.build;
  private past: Build[] = [];
  /** Selected mount, as slot ids joined by dots; empty is the receiver. */
  private sel = '';
  private hover: Build | null = null;
  private apart = 0;
  private apartNow = 0;
  private alone = false;
  // View: angles, distance and the point looked at, each eased.
  private yaw = 2.2; private pitch = 0.22; private far = 1.15;
  private readonly at = new Vector3(0, 0, 0);
  private readonly now = { yaw: 2.2, pitch: 0.22, far: 1.6, at: new Vector3() };
  private readonly eye = new Vector3();
  private drag = -1;
  private moved = 0;

  constructor(game: Game) {
    this.game = game;
    this.root.hidden = true;
    this.root.append(this.top, this.tree, this.list, this.stats, this.foot, this.say);
    document.body.append(this.root);
    const { canvas } = game.input;
    canvas.addEventListener('mousedown', (e) => { if (!this.open) return; e.preventDefault(); this.drag = e.shiftKey ? 1 : e.button; this.moved = 0; if (this.drag === 2) this.near(); });
    window.addEventListener('mousemove', (e) => {
      if (!this.open || this.drag < 0) return;
      this.moved += Math.abs(e.movementX) + Math.abs(e.movementY);
      if (this.drag === 2) this.turn(e.movementX * 0.0035, e.movementY * 0.0035);
      else if (this.drag === 0) { this.yaw -= e.movementX * 0.006; this.pitch = Math.max(-0.5, Math.min(1.45, this.pitch + e.movementY * 0.006)); }
      else { const k = (this.far * 1.05) / innerHeight, m = this.cam.getWorldMatrix().m; for (const [i, a] of (['x', 'y', 'z'] as const).entries()) this.at[a] += (-e.movementX * m[i] + e.movementY * m[4 + i]) * k; }
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.drag = -1; });
    window.addEventListener('mouseup', (e) => { this.keys.clear(); if (this.open && this.drag === 0 && this.moved < 4 && e.target === canvas) this.pick(e.clientX, e.clientY); this.drag = -1; });
    canvas.addEventListener('wheel', (e) => { if (!this.open) return; e.preventDefault(); this.far = Math.max(0.16, Math.min(2.6, this.far * Math.exp(e.deltaY * 0.0011))); }, { passive: false });
    window.addEventListener('keydown', (e) => {
      if (!this.open || (e.target instanceof HTMLInputElement && e.target.type !== 'range')) return;
      if (this.drag === 2) { this.keys.add(e.code); e.preventDefault(); return; }
      if (e.code === 'KeyZ') this.undo(); else if (e.code === 'KeyX') this.explode(this.apart ? 0 : 1); else if (e.code === 'KeyF') this.inspect(!this.alone); else if (e.code === 'Delete' || e.code === 'Backspace') this.remove(); else if (e.code === 'KeyR') this.recentre();
    });
  }
  /** Look around from where the view stands: the point looked at swings, not the eye. */
  private turn(dx: number, dy: number): void {
    const swing = (k: number) => { const c = Math.cos(this.pitch) * this.far * k; this.at.x += Math.sin(this.yaw) * c; this.at.y -= Math.sin(this.pitch) * this.far * k; this.at.z += Math.cos(this.yaw) * c; };
    swing(-1); this.yaw += dx; this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch + dy)); swing(1);
  }
  /** Bring the point looked at close, without moving the eye, so flying is about the eye. */
  private near(): void {
    const { now } = this, e = this.cam.position, d = 0.5, c = Math.cos(now.pitch);
    this.yaw = now.yaw; this.pitch = now.pitch; this.far = now.far = d;
    this.at.set(e.x + Math.sin(now.yaw) * c * d, e.y - Math.sin(now.pitch) * d, e.z + Math.cos(now.yaw) * c * d);
    now.at.copyFrom(this.at);
  }
  /** Right button held: WASD moves the view through the room, Q and E down and up. */
  private fly(dt: number): void {
    const on = (c: string) => (this.keys.has(c) ? 1 : 0), f = on('KeyW') - on('KeyS'), s = on('KeyD') - on('KeyA'), u = on('KeyE') - on('KeyQ'), v = (on('ShiftLeft') ? 2.6 : 1.1) * dt, c = Math.cos(this.pitch);
    this.at.x += (Math.sin(this.yaw) * c * f + Math.cos(this.yaw) * s) * v; this.at.z += (Math.cos(this.yaw) * c * f - Math.sin(this.yaw) * s) * v; this.at.y += (u - Math.sin(this.pitch) * f) * v;
    const d = this.far, e = this.eye.set(this.at.x - Math.sin(this.yaw) * c * d, this.at.y + Math.sin(this.pitch) * d, this.at.z - Math.cos(this.yaw) * c * d), { x, y, z } = e;
    this.stay(e, ROOM - 0.3, this.shop.room.position.y + 0.04);
    this.at.x += e.x - x; this.at.y += e.y - y; this.at.z += e.z - z;
  }
  get open(): boolean { return !this.root.hidden; }

  show(): void {
    this.setup();
    this.root.hidden = false;
    document.getElementById('hud')!.hidden = true;
    this.take(this.carry);
  }
  hide(): void { this.root.hidden = true; document.getElementById('hud')!.hidden = false; this.game.carry(); }

  // ---------------------------------------------------------------- scene

  private setup(): void {
    if (this.scene) return;
    const { engine } = this.game.stage, scene = this.scene = new Scene(engine);
    scene.detachControl();
    scene.skipPointerMovePicking = true;
    scene.clearColor = new Color4(0.25, 0.215, 0.175, 1);
    this.cam = new FreeCamera('bench', Vector3.Zero(), scene);
    this.cam.inputs.clear();
    this.cam.minZ = 0.01; this.cam.maxZ = 30; this.cam.fov = 0.62;
    const sky = new HemisphericLight('fill', new Vector3(0.2, 1, 0.1), scene);
    sky.diffuse = new Color3(0.72, 0.72, 0.76); sky.groundColor = new Color3(0.4, 0.33, 0.26); sky.specular = Color3.Black(); sky.intensity = 0.62;
    const key = new DirectionalLight('key', new Vector3(0.5, -0.8, -0.35), scene);
    key.diffuse = new Color3(1, 0.93, 0.82); key.specular = new Color3(1, 0.93, 0.82); key.intensity = 0.95;
    const rim = new DirectionalLight('rim', new Vector3(-0.7, -0.3, 0.5), scene);
    rim.diffuse = new Color3(0.5, 0.56, 0.68); rim.specular = new Color3(0.7, 0.76, 0.9); rim.intensity = 0.6;
    this.metal = gunMaterial(scene, 'part');
    this.lit = gunMaterial(scene, 'chosen');
    this.lit.emissiveColor = new Color3(0.17, 0.11, 0.035);
    this.glass = glassMaterial(scene);
    this.armoury = new Armoury(scene, this.game.assets.parts, this.game.assets.moreParts, () => { for (const p of [...this.pieces]) this.drop(p); this.sync(false); });
    this.rig = new TransformNode('gun', scene);
    this.shop = buildWorkshop(scene, this.metal);
    this.clamp = buildClamp(scene, this.metal);
    rim.excludedMeshes.push(...this.shop.casts, ...this.shop.room.getChildMeshes());
    this.clamp.parent = this.shop.stand.parent = this.rig;
    this.shade = new ShadowGenerator(2048, key);
    this.shade.usePercentageCloserFiltering = true;
    this.shade.bias = 0.002; this.shade.normalBias = 0.004; this.shade.darkness = 0.05;
    key.autoUpdateExtends = false; key.autoCalcShadowZBounds = false;
    key.position = key.direction.scale(-3); key.orthoLeft = -1.3; key.orthoRight = 1.3; key.orthoTop = 1.3; key.orthoBottom = -1.3; key.shadowMinZ = 0.5; key.shadowMaxZ = 6;
    for (const m of [...this.shop.casts, this.clamp]) this.shade.addShadowCaster(m);
  }

  /** Draw one frame; the game does not draw meanwhile. */
  frame(dt: number): void {
    const { now } = this, k = ease(this.drag === 2 ? 40 : 14, dt);
    if (this.drag === 2) this.fly(dt); else if (this.drag === 1) this.stay(this.at, ROOM - 0.3, this.shop.room.position.y);
    this.apartNow += (this.apart - this.apartNow) * ease(9, dt);
    now.yaw += (this.yaw - now.yaw) * k; now.pitch += (this.pitch - now.pitch) * k; now.far += (this.far - now.far) * k;
    Vector3.LerpToRef(now.at, this.at, k, now.at);
    for (const p of [...this.pieces]) {
      p.out += ((p.leaving ? 1.25 : 0) - p.out) * ease(p.leaving ? 11 : 9, dt);
      if (p.leaving && p.out > 1) { this.drop(p); continue; }
      const o = this.apartNow + Math.max(0, p.out) * 0.8;
      p.node.position.set(p.home.x + p.off.x * o, p.home.y + p.off.y * o, p.home.z + p.off.z * o);
      const chosen = p.path === this.sel, seen = !this.alone || chosen, fade = p.leaving ? 1 - p.out * 0.9 : 1;
      for (const m of p.meshes) { m.setEnabled(seen); m.visibility = fade; if (m.material !== this.glass) m.material = chosen && !this.alone ? this.lit : this.metal; }
    }
    this.settle(ease(9, dt));
    const c = Math.cos(now.pitch);
    this.cam.position.set(now.at.x - Math.sin(now.yaw) * c * now.far, now.at.y + Math.sin(now.pitch) * now.far, now.at.z - Math.cos(now.yaw) * c * now.far);
    this.stay(this.cam.position, ROOM - 0.3, this.shop.room.position.y + 0.04);
    this.cam.rotation.set(now.pitch, now.yaw, 0);
    this.scene!.render();
  }
  /** Keep a point inside the room, and out of the table while over it. */
  private stay(p: Vector3, half: number, top: number): void {
    p.x = Math.max(-half, Math.min(half, p.x)); p.z = Math.max(-half, Math.min(half, p.z));
    p.y = Math.min(1.9, Math.max(top - 0.8, p.y));
    // Into the table: out by the nearest side, so nothing jumps.
    const dx = 0.6 - Math.abs(p.x), dz = 1.15 - Math.abs(p.z), dy = top - p.y;
    if (dx <= 0 || dz <= 0 || dy <= 0) return;
    if (dy <= dx && dy <= dz) p.y = top; else if (dx <= dz) p.x = 0.6 * (Math.sign(p.x) || 1); else p.z = 1.15 * (Math.sign(p.z) || 1);
  }
  /** Bring the table up under the lowest part, and stretch the stand to reach the gun. */
  private settle(k: number): void {
    let low = -0.08;
    for (const p of this.pieces) if (!p.leaving) for (const m of p.meshes) { const b = m.getBoundingInfo().boundingBox; low = Math.min(low, p.home.y + p.off.y * this.apart + Math.min(b.minimum.y, p.node.rotation.z ? -b.maximum.y : 1)); }
    const { room, stand } = this.shop, y = this.rig.position.y + low - 0.035;
    room.position.y += (y - room.position.y) * k;
    stand.position.y = room.position.y - this.rig.position.y;
    stand.scaling.y = this.clamp.position.y - stand.position.y;
    room.position.z = 0;
    this.clamp.setEnabled(!this.alone); stand.setEnabled(!this.alone);
    const foot = this.shop.casts[1]; foot.position.z = this.clamp.position.z + this.rig.position.z; foot.setEnabled(!this.alone);
    stand.position.z = this.clamp.position.z;
  }
  private drop(p: Piece): void { for (const m of p.meshes) { this.shade.removeShadowCaster(m); m.dispose(); } p.node.dispose(); this.pieces.splice(this.pieces.indexOf(p), 1); }

  /** Bring the parts on the table in line with the build. New ones slide on, old ones slide off. */
  private sync(animate: boolean): void {
    const want = new Map<string, { part: Part; model: string; home: Vector3; over: boolean; off: Vector3 }>();
    const visit = (b: Build, path: string, x: number, y: number, z: number, over: boolean, ox: number, oy: number, oz: number) => {
      const p = partOf(b), k = over ? -1 : 1, d = OFF[p.kind] ?? [0, 0, 0];
      ox += d[0]; oy += d[1] * k; oz += d[2] * (p.kind === 'side' ? 1 : k);
      want.set(path, { part: p, model: modelOf(p, this.build), home: new Vector3(-y, z, x).scaleInPlace(0.001), over, off: new Vector3(-oy, oz, ox).scaleInPlace(0.001) });
      for (const s of p.slots) if (b.on[s.id]) visit(b.on[s.id], path ? `${path}.${s.id}` : s.id, x + s.at[0], y + s.at[1] * k, z + s.at[2] * k, over !== !!s.over, ox, oy, oz);
    };
    visit(this.build, '', 0, 0, 0, false, 0, 0, 0);
    for (const p of [...this.pieces]) {
      const w = want.get(p.path);
      if (!p.leaving && w && w.part === p.part && p.meshes[0]?.name === w.model) { p.home.copyFrom(w.home); p.off.copyFrom(w.off); want.delete(p.path); }
      else if (!p.leaving) { if (animate && !(w && w.part === p.part)) { p.leaving = true; p.out = 0.02; p.path = '-'; } else this.drop(p); }
    }
    for (const [path, w] of want) {
      const node = new TransformNode(path || 'receiver', this.scene!), part = w.model === w.part.model ? w.part : { ...w.part, model: w.model };
      node.parent = this.rig;
      if (w.over) node.rotation.z = Math.PI;
      const meshes = [this.armoury.part(part, false), this.armoury.part(part, true)].filter((m): m is Mesh => !!m);
      const bolt = path === '' ? boltOf(this.build) : undefined;
      if (bolt) meshes.push(this.armoury.model(bolt));
      let radius = 0.05;
      meshes.forEach((m, i) => { m.parent = node; m.isPickable = true; m.material = i === 1 && !bolt && meshes.length === 2 ? this.glass : this.metal; m.metadata = path; m.setEnabled(true); radius = Math.max(radius, m.getBoundingInfo().boundingSphere.radius); });
      for (const m of meshes) if (m.material !== this.glass) this.shade.addShadowCaster(m);
      if (meshes[0]) meshes[0].name = w.model;
      if (!path) { const b = meshes[0].getBoundingInfo().boundingBox; this.clamp.position.set(b.maximum.x - 0.016, b.center.y + (b.maximum.y - b.minimum.y) * 0.18, b.center.z); }
      this.pieces.push({ path, part: w.part, node, meshes, home: w.home, off: w.off, out: animate && path ? 1 : 0, leaving: false, radius });
    }
    // Look at the middle of the gun, not at the receiver's front face.
    const [lo, hi] = this.span();
    this.rig.position.set(0, 0.02, -(lo + hi) / 2);
  }
  private span(): [number, number] {
    let lo = 0, hi = 0;
    for (const p of this.pieces) if (!p.leaving && p.meshes[0]) { const b = p.meshes[0].getBoundingInfo().boundingBox; lo = Math.min(lo, p.home.z + b.minimum.z); hi = Math.max(hi, p.home.z + b.maximum.z); }
    return [lo, hi];
  }
  private recentre(): void {
    const [lo, hi] = this.span();
    this.at.set(0, 0, 0); this.far = Math.max(0.5, (hi - lo) * (1.72 + this.apart * 0.7)); this.yaw = 2.2; this.pitch = 0.22;
    if (this.alone) this.focus();
  }
  private focus(): void {
    const p = this.pieces.find((q) => q.path === this.sel && !q.leaving);
    if (!p?.meshes[0]) return;
    const b = p.meshes[0].getBoundingInfo().boundingBox.center;
    this.at.set(p.home.x + p.off.x * this.apart + b.x, p.home.y + p.off.y * this.apart + b.y + 0.02, p.home.z + p.off.z * this.apart + b.z + this.rig.position.z);
    this.far = Math.max(0.16, p.radius * 4.4);
  }
  private pick(x: number, y: number): void {
    const r = this.game.input.canvas.getBoundingClientRect(), hit = this.scene!.pick(x - r.left, y - r.top, (m) => m.isPickable && m.isEnabled());
    if (hit?.pickedMesh) this.choose(hit.pickedMesh.metadata as string);
  }

  // ---------------------------------------------------------------- changes

  private node(path: string, root = this.build): Build | undefined { return path ? path.split('.').reduce<Build | undefined>((b, id) => b?.on[id], root) : root; }
  /** The mount at a path, and the node carrying it. */
  private mount(path: string, root = this.build): { on: Build; slot: Slot } | null {
    if (!path) return null;
    const ids = path.split('.'), id = ids.pop()!, on = this.node(ids.join('.'), root), slot = on && partOf(on).slots.find((s) => s.id === id);
    return on && slot ? { on, slot } : null;
  }
  /** The build with `part` at the selected mount, keeping whatever still fits on it. */
  private withPart(part: Part): Build {
    const b = clone(this.build);
    if (!this.sel) return b;
    const m = this.mount(this.sel, b)!, old = m.on.on[m.slot.id], fresh: Build = { part: part.id, on: {} };
    for (const s of part.slots) { const had = old?.on[s.id]; if (had && !misfit(partOf(had), s)) fresh.on[s.id] = had; else if (s.must) { const first = PARTS.find((q) => !misfit(q, s)); if (first) fresh.on[s.id] = { part: first.id, on: {} }; } }
    m.on.on[m.slot.id] = fresh;
    return b;
  }
  /** Why this part cannot go on, or nothing. */
  private refusal(part: Part): string {
    const m = this.mount(this.sel);
    if (!m) return '';
    const bad = misfit(part, m.slot);
    if (bad) return bad;
    const had = new Set(faults(this.build));
    return faults(this.withPart(part)).filter((f) => !had.has(f) && !f.endsWith('missing.')).join(' ');
  }
  private change(b: Build, sound: 'on' | 'off'): void {
    this.past.push(this.build);
    if (this.past.length > 60) this.past.shift();
    this.build = b;
    this.hover = null;
    this.sync(true);
    const s = this.game.sound;
    if (sound === 'on') { s.play('switch', 0.5, 0.9); setTimeout(() => s.play('reload_in', 0.45, 1.2), 230); } else { s.play('reload_out', 0.45, 1.1); }
    this.render();
  }
  private fit(part: Part): void {
    const why = this.refusal(part);
    if (why) { this.tell(why, true); this.game.sound.play('dry_fire', 0.4, 0.8); return; }
    if (this.node(this.sel)?.part === part.id) return;
    this.change(this.withPart(part), 'on');
    this.tell('');
  }
  private remove(): void {
    const b = clone(this.build), m = this.mount(this.sel, b);
    if (!m || !m.on.on[m.slot.id]) return;
    delete m.on.on[m.slot.id];
    this.change(b, 'off');
    
  }
  private undo(): void { const b = this.past.pop(); if (!b) return; this.build = b; if (this.sel && !this.mount(this.sel)) this.sel = ''; this.say.textContent = ''; this.sync(true); this.game.sound.play('switch', 0.4, 0.8); this.render(); }
  private choose(path: string): void { if (path === '-') return; this.sel = path; if (this.alone) this.focus(); this.render(); this.game.sound.play('switch', 0.15, 1.5); }
  private explode(to: number): void { this.apart = to; if (this.alone) this.focus(); else this.recentre(); this.render(); }
  private inspect(on: boolean): void { this.alone = on && !!this.node(this.sel); if (this.alone) this.focus(); else this.recentre(); this.render(); }
  private load(b: Build): void { this.build = clone(b); this.past = []; this.sel = ''; this.alone = false; this.sync(false); this.recentre(); this.render(); }
  /** Lift one of the three carried guns onto the bench. */
  private take(slot: number): void {
    this.carry = slot;
    const b = decode(settings.loadout[slot]) ?? PRESETS[0].build;
    this.before = clone(b);
    this.load(b);
  }
  private equip(): void {
    const codes = settings.loadout.map((c) => [...c]);
    codes[this.carry] = encode(this.build);
    if (!loadout(codes)) return;
    settings.loadout = codes;
    save();
    this.before = clone(this.build);
    this.game.sound.play('bolt', 0.5);
    this.tell('Equipped');
    this.render();
  }
  private sayT = 0;
  private tell(text: string, bad = false): void { this.say.textContent = text; this.say.className = bad ? 'say bad' : 'say'; clearTimeout(this.sayT); this.sayT = window.setTimeout(() => { this.say.textContent = ''; }, bad ? 7000 : 2600); }

  // ---------------------------------------------------------------- panels

  private render(): void { this.renderTop(); this.renderTree(); this.renderFits(); this.renderStats(); this.renderFoot(); }

  private renderTop(): void {
    const tabs = el('div', 'tabs');
    NAMES.forEach((n, i) => { const d = decode(settings.loadout[i]); const b = button(n, () => this.take(i), i === this.carry ? 'on' : ''); b.append(el('small', '', d ? defOf(d).name : '')); tabs.append(b); });
    const from = el('select'), sidearm = this.carry === 2;
    from.append(new Option('Builds', ''));
    const own = (b: Build | null): b is Build => !!b && !!partOf(b)?.platform && partOf(b).platform!.sidearm === sidearm;
    PRESETS.forEach((p, i) => { if (own(p.build)) from.append(new Option(p.name, `p${i}`)); });
    settings.builds.forEach((s, i) => { if (own(decode(s.code))) from.append(new Option(`★ ${s.name}`, `s${i}`)); });
    from.onchange = () => { const i = Number(from.value.slice(1)), s = from.value[0] === 'p' ? PRESETS[i] : { name: settings.builds[i].name, build: decode(settings.builds[i].code)! }; this.load(s.build); };
    this.top.replaceChildren(el('h1', '', 'Gunsmith'), tabs, from, button('Back', () => this.onClose(), 'back'));
  }

  private renderTree(): void {
    const at = this.tree.scrollTop, rows: HTMLElement[] = [];
    const line = (path: string, depth: number, kind: string, b: Build | undefined, must: boolean) => {
      const r = button('', () => this.choose(path), `node${path === this.sel ? ' on' : ''}${b ? '' : must ? ' missing' : ' empty'}`);
      r.style.paddingLeft = `${8 + depth * 12}px`;
      r.append(el('span', '', kind), el('b', '', b ? partOf(b).name : must ? 'Needed' : '+'));
      if (b) r.title = partOf(b).name;
      rows.push(r);
      if (b) for (const s of partOf(b).slots) line(path ? `${path}.${s.id}` : s.id, depth + 1, s.id === 'left' ? 'Left side' : s.id === 'right' ? 'Right side' : s.kind === 'charge' ? 'Charging' : s.kind === 'side' ? 'Light' : KINDS[s.kind], b.on[s.id], !!s.must);
    };
    line('', 0, 'Receiver', this.build, true);
    this.tree.replaceChildren(...rows);
    this.tree.scrollTop = at;
  }

  private renderFits(): void {
    const m = this.mount(this.sel), here = this.node(this.sel), box: HTMLElement[] = [];
    this.list.hidden = !m;
    if (!m) return;
    box.push(el('h2', '', m.slot.id === 'left' ? 'Left side' : m.slot.id === 'right' ? 'Right side' : KINDS[m.slot.kind]));
    const rank = (p: Part) => (this.refusal(p) ? 1 : 0), base = here ? partOf(here).mods : null;
    const all = PARTS.filter((p, i) => !misfit(p, m.slot) && (!this.owned || this.owned.has(i))).map((p) => ({ p, k: rank(p) })).sort((a, b) => a.k - b.k);
    for (const { p, k } of all) {
      const on = here?.part === p.id, why = k ? this.refusal(p) : '', b = button('', () => this.fit(p), `part${on ? ' on' : ''}${k ? ' no' : ''}`);
      b.append(el('b', '', p.name), why ? el('small', '', why) : chips(p, base));
      b.title = p.note;
      if (!k && !on) { b.onmouseenter = b.onfocus = () => { this.hover = this.withPart(p); this.renderStats(); }; b.onmouseleave = b.onblur = () => { this.hover = null; this.renderStats(); }; }
      box.push(b);
    }
    this.list.replaceChildren(...box);
  }

  private renderStats(): void {
    const shown = this.hover ?? this.build, bad = faults(shown), a = defOf(this.before), b = defOf(shown), box: HTMLElement[] = [];
    for (const [label, get, show, up, top] of this.more ? ROWS : ROWS.slice(0, 8)) {
      const x = get(a), y = get(b), r = el('div', 'stat'), same = show(x) === show(y), tone = same ? '' : y > x === up ? 'good' : 'bad', bar = el('i', tone);
      bar.style.setProperty('--a', `${Math.min(1, x / top) * 100}%`); bar.style.setProperty('--b', `${Math.min(1, y / top) * 100}%`);
      if (!same) r.title = `Was ${show(x)}`;
      r.append(el('span', '', label), el('b', tone, `${same ? '' : y > x ? '▲ ' : '▼ '}${show(y)}`), bar);
      box.push(r);
    }
    box.push(button(this.more ? 'Less' : 'More', () => { this.more = !this.more; this.renderStats(); }, 'more'));
    if (bad.length) box.push(el('p', 'warn', bad.join(' ')));
    this.stats.replaceChildren(...box);
  }

  private renderFoot(): void {
    const bad = faults(this.build), row = el('div', 'row'), name = el('input');
    const carried = encode(this.build).join() === settings.loadout[this.carry].join();
    const eq = button(bad.length ? bad[0].replace(/\.$/, '') : carried ? 'Equipped' : 'Equip', () => this.equip(), 'main');
    eq.disabled = carried || bad.length > 0;
    const off = button('Remove', () => this.remove()); off.disabled = !this.sel || !this.node(this.sel);
    const un = button('Undo', () => this.undo()); un.disabled = !this.past.length;
    const look = button(this.alone ? 'Back to gun' : 'Inspect', () => this.inspect(!this.alone), this.alone ? 'on' : ''); look.disabled = !this.node(this.sel);
    const ex = el('label', 'slide'), r = el('input');
    Object.assign(r, { type: 'range', min: '0', max: '1', step: '0.01' }); r.value = String(this.apart);
    r.oninput = () => { this.apart = Number(r.value); if (!this.alone) this.far = Math.max(this.far, Math.max(0.5, (this.span()[1] - this.span()[0]) * (1.72 + this.apart * 0.7))); };
    ex.append(el('span', '', 'Explode'), r);
    name.placeholder = 'Build name'; name.maxLength = 28; name.ariaLabel = 'Build name';
    const keep = button('Save', () => {
      const n = name.value.trim() || `${defOf(this.build).name} ${settings.builds.length + 1}`, code = encode(this.build), old = settings.builds.find((s) => s.name === n);
      if (old) old.code = code; else settings.builds.push({ name: n, code });
      save(); this.tell('Saved'); this.render();
    });
    keep.disabled = bad.length > 0;
    row.append(off, un, look, ex, name, keep);
    const same = settings.builds.findIndex((s) => s.code.join() === encode(this.build).join());
    if (same >= 0) row.append(button('Delete save', () => { settings.builds.splice(same, 1); save();  this.render(); }));
    row.append(eq);
    this.foot.replaceChildren(row, el('p', '', 'Drag: turn   ·   Hold right click + WASD: move   ·   Wheel: zoom   ·   R: reset view'));
  }
}
const NAMES = ['First gun', 'Second gun', 'Sidearm'];
/** What a part changes against the fitted one, as at most four short tags: green helps, red hurts. */
function chips(p: Part, base: Part['mods'] | null): HTMLElement {
  const out: [string, number, boolean][] = [], add = (k: keyof Part['mods'], text: string, up: boolean, scale = 1) => { const d = (p.mods[k] ?? 0) - (base?.[k] ?? 0); if (Math.abs(d) * scale >= 1) out.push([text, Math.round(d * 100) / 100 * scale, up]); };
  add('up', 'recoil', false); add('ergo', 'handling', true, 2); add('moa', 'spread', false); add('noise', 'noise', false, 3); add('aside', 'side recoil', false); add('speed', 'velocity', true); add('jam', 'jams', false); add('heat', 'heat', false); add('cool', 'cooling', true); add('hip', 'hip spread', false); add('reload', 'reload', false); add('rate', 'fire rate', true);
  const box = el('small', 'chips');
  for (const [text, d, up] of out.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 4)) box.append(el('i', d > 0 === up ? 'good' : 'bad', `${d > 0 ? '+' : '−'} ${text}`));
  if (p.holds) box.prepend(el('i', '', `${p.holds} rounds`));
  return box;
}
