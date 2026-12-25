// The gunsmith's bench: its own scene with the gun in parts, a tree of mounts, what fits, and what it does to the numbers.
import '@babylonjs/core/Culling/ray';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { PRESETS, boltOf, clone, decode, defOf, encode, faults, loadout, misfit, modelOf, partOf, type Build, type WeaponDef } from '@shared/gunsmith';
import { FITS, KINDS, PARTS, type Part, type Slot } from '@shared/parts';
import type { Game } from './game';
import { Armoury, glassMaterial, gunMaterial } from './guns';
import { save, settings } from './settings';
import { toMesh } from './stage';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const button = (text: string, on: () => void, cls = ''): HTMLButtonElement => { const b = el('button', cls, text); b.type = 'button'; b.onclick = on; return b; };
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** Which way each kind comes off, in receiver space (x muzzle, y left, z up), and how far out it sits when exploded, mm. */
const OFF: Partial<Record<Part['kind'], [number, number, number]>> = {
  barrel: [150, 0, 0], gas: [40, 0, 45], hand: [70, 0, -60], muzzle: [90, 0, 0], buffer: [-70, 0, 0], stock: [-110, 0, 0], grip: [-25, 0, -70], cover: [0, 0, 70], slide: [0, 0, 60],
  fore: [0, 0, -65], mag: [0, 0, -95], optic: [0, 0, 65], rear: [-30, 0, 60], front: [25, 0, 60], mount: [0, 0, 45], side: [0, 65, 0], charge: [-60, 0, 45], trigger: [0, 0, -55], tube: [120, 0, -45], back: [-55, 0, -10],
};
interface Piece { path: string; part: Part; node: TransformNode; meshes: Mesh[]; home: Vector3; off: Vector3; /** 1 while coming on or going away, 0 in place. */ out: number; leaving: boolean; radius: number }

/** What the numbers panel lists: label, value, text, and whether more is better. */
const ROWS: [string, (d: WeaponDef) => number, (v: number) => string, boolean, string][] = [
  ['Weight', (d) => d.kg, (v) => `${v.toFixed(2)} kg`, false, 'Slows aiming, soaks up recoil'],
  ['Ergonomics', (d) => d.ergo, (v) => v.toFixed(0), true, 'Quicker aim, tighter from the hip'],
  ['Aim time', (d) => d.adsTime * 1000, (v) => `${v.toFixed(0)} ms`, false, 'From the hip to the sights'],
  ['Recoil, vertical', (d) => d.kickP * 1000, (v) => `${v.toFixed(1)} mrad`, false, 'Climb per shot'],
  ['Recoil, horizontal', (d) => d.kickY * 1000, (v) => `${v.toFixed(1)} mrad`, false, 'Sideways push per shot'],
  ['Accuracy', (d) => d.moa, (v) => `${v.toFixed(v < 10 ? 2 : 0)} MOA`, false, 'Spread through the sights; 1 MOA is 2.9 cm at 100 m'],
  ['Hip spread', (d) => d.hip * 1000, (v) => `${v.toFixed(1)} mrad`, false, 'Spread without aiming'],
  ['Muzzle velocity', (d) => d.speed, (v) => `${v.toFixed(0)} m/s`, true, ''],
  ['Heat per shot', (d) => d.heat * 100, (v) => `${v.toFixed(2)} %`, false, 'At 100 % the gun locks up'],
  ['Cooling', (d) => d.cool * 100, (v) => `${v.toFixed(1)} %/s`, true, ''],
  ['Noise', (d) => d.noise, (v) => `${v.toFixed(0)} dB`, false, 'Will matter once enemies can hear'],
  ['Jam chance', (d) => d.jam * 100, (v) => `${v.toFixed(3)} %`, false, 'Per shot, cold and undamaged'],
  ['Magazine', (d) => d.mag, (v) => `${v.toFixed(0)} rounds`, true, ''],
  ['Rate of fire', (d) => 60 / d.interval, (v) => `${v.toFixed(0)} /min`, true, ''],
  ['Reload', (d) => (d.shell || d.reload), (v) => `${v.toFixed(2)} s`, false, 'With a round chambered; per shell for the shotgun'],
];

export class Bench {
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
  private pieces: Piece[] = [];
  private carry = 0;
  private build: Build = clone(PRESETS[0].build);
  /** What the numbers are compared with. */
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
  private drag = -1;
  private moved = 0;

  constructor(game: Game) {
    this.game = game;
    this.root.hidden = true;
    this.root.append(this.top, this.tree, this.list, this.stats, this.foot, this.say);
    document.body.append(this.root);
    const { canvas } = game.input;
    canvas.addEventListener('mousedown', (e) => { if (!this.open) return; e.preventDefault(); this.drag = e.shiftKey ? 2 : e.button; this.moved = 0; });
    window.addEventListener('mousemove', (e) => {
      if (!this.open || this.drag < 0) return;
      this.moved += Math.abs(e.movementX) + Math.abs(e.movementY);
      if (this.drag === 0) { this.yaw -= e.movementX * 0.006; this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch + e.movementY * 0.006)); }
      else { const k = (this.far * 1.05) / innerHeight, m = this.cam.getWorldMatrix().m; for (const [i, a] of (['x', 'y', 'z'] as const).entries()) this.at[a] += (-e.movementX * m[i] + e.movementY * m[4 + i]) * k; }
    });
    window.addEventListener('mouseup', (e) => { if (this.open && this.drag === 0 && this.moved < 4 && e.target === canvas) this.pick(e.clientX, e.clientY); this.drag = -1; });
    canvas.addEventListener('wheel', (e) => { if (!this.open) return; e.preventDefault(); this.far = Math.max(0.16, Math.min(2.6, this.far * Math.exp(e.deltaY * 0.0011))); }, { passive: false });
    window.addEventListener('keydown', (e) => {
      if (!this.open || e.target instanceof HTMLInputElement) return;
      if (e.code === 'KeyZ') this.undo(); else if (e.code === 'KeyX') this.explode(this.apart ? 0 : 1); else if (e.code === 'KeyF') this.inspect(!this.alone); else if (e.code === 'Delete' || e.code === 'Backspace') this.remove(); else if (e.code === 'KeyR') this.recentre();
    });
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
    sky.diffuse = new Color3(0.72, 0.72, 0.76); sky.groundColor = new Color3(0.4, 0.33, 0.26); sky.specular = Color3.Black(); sky.intensity = 1.6;
    const key = new DirectionalLight('key', new Vector3(-0.5, -0.8, -0.45), scene);
    key.diffuse = new Color3(1, 0.93, 0.82); key.specular = new Color3(1, 0.93, 0.82); key.intensity = 2;
    const rim = new DirectionalLight('rim', new Vector3(0.7, -0.25, 0.6), scene);
    rim.diffuse = new Color3(0.5, 0.56, 0.68); rim.specular = new Color3(0.7, 0.76, 0.9); rim.intensity = 1.3;
    this.metal = gunMaterial(scene, 'part');
    this.lit = gunMaterial(scene, 'chosen');
    this.lit.emissiveColor = new Color3(0.17, 0.11, 0.035);
    this.glass = glassMaterial(scene);
    this.armoury = new Armoury(scene, this.game.assets.parts);
    this.rig = new TransformNode('gun', scene);
    // A worn table top well below, fading out into the dark.
    const P: number[] = [], C: number[] = [], N: number[] = [], I: number[] = [], n = 28;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const x = (i / n - 0.5) * 7, z = (j / n - 0.5) * 7, f = Math.max(0, 1 - Math.hypot(x, z) / 3.4) ** 1.4;
      P.push(x, -0.36, z); N.push(0, 1, 0); C.push(0.25 + 0.2 * f, 0.215 + 0.15 * f, 0.175 + 0.09 * f, 1);
      if (i < n && j < n) { const q = j * (n + 1) + i; I.push(q, q + n + 1, q + 1, q + 1, q + n + 1, q + n + 2); }
    }
    const table = toMesh('table', scene, P, N, C, I), m = new StandardMaterial('table', scene);
    m.disableLighting = true; m.emissiveColor = Color3.White(); m.backFaceCulling = false;
    table.material = m;
  }

  /** Draw one frame; the game does not draw meanwhile. */
  frame(dt: number): void {
    const { now } = this, k = ease(14, dt);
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
    const c = Math.cos(now.pitch);
    this.cam.position.set(now.at.x - Math.sin(now.yaw) * c * now.far, now.at.y + Math.sin(now.pitch) * now.far, now.at.z - Math.cos(now.yaw) * c * now.far);
    this.cam.rotation.set(now.pitch, now.yaw, 0);
    this.scene!.render();
  }
  private drop(p: Piece): void { for (const m of p.meshes) m.dispose(); p.node.dispose(); this.pieces.splice(this.pieces.indexOf(p), 1); }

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
      if (meshes[0]) meshes[0].name = w.model;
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
    this.tell(`${part.name} fitted.`);
  }
  private remove(): void {
    const b = clone(this.build), m = this.mount(this.sel, b);
    if (!m || !m.on.on[m.slot.id]) return;
    const name = partOf(m.on.on[m.slot.id]).name;
    delete m.on.on[m.slot.id];
    this.change(b, 'off');
    this.tell(`${name} taken off.`);
  }
  private undo(): void { const b = this.past.pop(); if (!b) return; this.build = b; if (this.sel && !this.mount(this.sel)) this.sel = ''; this.sync(true); this.game.sound.play('switch', 0.4, 0.8); this.render(); }
  private choose(path: string): void { if (path === '-') return; this.sel = path; if (this.alone) this.focus(); this.render(); this.game.sound.play('switch', 0.15, 1.5); }
  private explode(to: number): void { this.apart = to; if (this.alone) this.focus(); else this.recentre(); this.render(); }
  private inspect(on: boolean): void { this.alone = on && !!this.node(this.sel); if (this.alone) this.focus(); else this.recentre(); this.render(); }
  private load(b: Build, name = ''): void { this.build = clone(b); this.past = []; this.sel = ''; this.alone = false; this.sync(false); this.recentre(); if (name) this.tell(`${name} on the bench.`); this.render(); }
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
    this.tell(`You carry this as ${NAMES[this.carry].toLowerCase()} now.`);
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
    from.append(new Option('Start from a build', ''));
    const own = (b: Build | null): b is Build => !!b && !!partOf(b)?.platform && partOf(b).platform!.sidearm === sidearm;
    PRESETS.forEach((p, i) => { if (own(p.build)) from.append(new Option(p.name, `p${i}`)); });
    settings.builds.forEach((s, i) => { if (own(decode(s.code))) from.append(new Option(`Saved: ${s.name}`, `s${i}`)); });
    from.onchange = () => { const i = Number(from.value.slice(1)), s = from.value[0] === 'p' ? PRESETS[i] : { name: settings.builds[i].name, build: decode(settings.builds[i].code)! }; this.load(s.build, s.name); };
    this.top.replaceChildren(el('h1', '', 'Gunsmith'), tabs, from, button('Back', () => this.onClose(), 'back'));
  }

  private renderTree(): void {
    const at = this.tree.scrollTop, rows: HTMLElement[] = [el('h2', '', 'Parts')];
    const line = (path: string, depth: number, kind: string, b: Build | undefined, must: boolean) => {
      const r = button('', () => this.choose(path), `node${path === this.sel ? ' on' : ''}${b ? '' : must ? ' missing' : ' empty'}`);
      r.style.paddingLeft = `${8 + depth * 12}px`;
      r.append(el('span', '', kind), el('b', '', b ? partOf(b).name : must ? 'missing' : 'empty'));
      if (b) r.title = partOf(b).name;
      rows.push(r);
      if (b) for (const s of partOf(b).slots) line(path ? `${path}.${s.id}` : s.id, depth + 1, s.id === 'left' ? 'Left side' : s.id === 'right' ? 'Right side' : KINDS[s.kind], b.on[s.id], !!s.must);
    };
    line('', 0, 'Receiver', this.build, true);
    this.tree.replaceChildren(...rows);
    this.tree.scrollTop = at;
  }

  private renderFits(): void {
    const m = this.mount(this.sel), here = this.node(this.sel), box: HTMLElement[] = [];
    if (!m) {
      const p = partOf(this.build);
      box.push(el('h2', '', p.name), el('p', '', p.note), el('p', '', 'Pick a mount in the list, or click a part on the gun.'));
      this.list.replaceChildren(...box);
      return;
    }
    box.push(el('h2', '', m.slot.id === 'left' ? 'Left side' : m.slot.id === 'right' ? 'Right side' : KINDS[m.slot.kind]), el('p', 'mount', `Mount: ${m.slot.takes.map((t) => FITS[t] ?? t).join(' or ')}`));
    const rank = (p: Part) => (misfit(p, m.slot) ? 2 : this.refusal(p) ? 1 : 0);
    const all = PARTS.filter((p) => p.kind === m.slot.kind || !misfit(p, m.slot)).map((p) => ({ p, k: rank(p) })).sort((a, b) => a.k - b.k);
    for (const { p, k } of all) {
      const on = here?.part === p.id, why = k ? this.refusal(p) : '', b = button('', () => this.fit(p), `part${on ? ' on' : ''}${k ? ' no' : ''}`);
      b.append(el('b', '', p.name), el('span', '', `${p.mods.kg.toFixed(2)} kg`), el('small', '', why || [p.note, brief(p)].filter(Boolean).join(' ')));
      if (!k && !on) { b.onmouseenter = b.onfocus = () => { this.hover = this.withPart(p); this.renderStats(); }; b.onmouseleave = b.onblur = () => { this.hover = null; this.renderStats(); }; }
      box.push(b);
    }
    this.list.replaceChildren(...box);
  }

  private renderStats(): void {
    const shown = this.hover ?? this.build, ok = !faults(shown).length, a = defOf(this.before), b = defOf(shown), box: HTMLElement[] = [];
    const head = el('div', 'head');
    head.append(el('span', '', ''), el('span', '', 'Before'), el('span', '', this.hover ? 'With this' : 'Now'));
    box.push(el('h2', '', 'Numbers'), head);
    for (const [label, get, show, up, about] of ROWS) {
      const x = get(a), y = get(b), r = el('div', 'stat'), same = show(x) === show(y), good = y > x === up;
      r.title = about;
      const bar = el('i'), full = Math.max(x, y) || 1;
      bar.style.setProperty('--a', `${(x / full) * 100}%`); bar.style.setProperty('--b', `${(y / full) * 100}%`);
      r.append(el('span', '', label), el('em', '', show(x)), el('b', same ? '' : good ? 'good' : 'bad', show(y)), bar);
      box.push(r);
    }
    if (!ok) box.push(el('p', 'warn', faults(shown).join(' ')));
    this.stats.replaceChildren(...box);
  }

  private renderFoot(): void {
    const bad = faults(this.build), row = el('div', 'row'), name = el('input');
    const carried = encode(this.build).join() === settings.loadout[this.carry].join();
    const eq = button(carried ? 'Carried now' : `Carry as ${NAMES[this.carry].toLowerCase()}`, () => this.equip(), 'main');
    eq.disabled = carried || bad.length > 0;
    const off = button('Take off', () => this.remove()); off.disabled = !this.sel || !this.node(this.sel);
    const un = button('Undo', () => this.undo()); un.disabled = !this.past.length;
    const look = button(this.alone ? 'Whole gun' : 'Inspect part', () => this.inspect(!this.alone), this.alone ? 'on' : ''); look.disabled = !this.node(this.sel);
    const ex = el('label', 'slide'), r = el('input');
    Object.assign(r, { type: 'range', min: '0', max: '1', step: '0.01' }); r.value = String(this.apart);
    r.oninput = () => { this.apart = Number(r.value); if (!this.alone) this.far = Math.max(this.far, Math.max(0.5, (this.span()[1] - this.span()[0]) * (1.72 + this.apart * 0.7))); };
    ex.append(el('span', '', 'Exploded'), r);
    name.placeholder = 'Name this build'; name.maxLength = 28; name.ariaLabel = 'Build name';
    const keep = button('Save', () => {
      const n = name.value.trim() || `${defOf(this.build).name} ${settings.builds.length + 1}`, code = encode(this.build), old = settings.builds.find((s) => s.name === n);
      if (old) old.code = code; else settings.builds.push({ name: n, code });
      save(); this.tell(`Saved as ${n}.`); this.render();
    });
    keep.disabled = bad.length > 0;
    row.append(off, un, look, ex, button('Compare from here', () => { this.before = clone(this.build); this.tell('Changes are measured from this build now.'); this.renderStats(); }), name, keep);
    const same = settings.builds.findIndex((s) => s.code.join() === encode(this.build).join());
    if (same >= 0) row.append(button('Forget saved', () => { const [g] = settings.builds.splice(same, 1); save(); this.tell(`${g.name} forgotten.`); this.render(); }));
    row.append(eq);
    this.foot.replaceChildren(row, el('p', '', 'Drag to turn, right-drag to move, wheel to zoom. X takes it apart, F inspects, Z undoes, Delete takes off, R recentres.'));
  }
}
const NAMES = ['First gun', 'Second gun', 'Sidearm'];
/** The part's own effects in a few words. */
function brief(p: Part): string {
  const m = p.mods, out: string[] = [], add = (v: number | undefined, text: string, unit = ' %') => { if (v) out.push(`${text} ${v > 0 ? '+' : '−'}${Math.abs(v)}${unit}`); };
  add(m.ergo, 'Ergonomics', ''); add(m.up, 'climb'); add(m.aside, 'side push'); add(m.moa, 'spread'); add(m.hip, 'hip spread'); add(m.speed, 'velocity'); add(m.heat, 'heat'); add(m.cool, 'cooling'); add(m.noise, 'noise', ' dB'); add(m.jam, 'jams'); add(m.reload, 'reload'); add(m.rate, 'rate');
  const t = out.join(', ');
  return t ? `${t[0].toUpperCase()}${t.slice(1)}.` : '';
}
