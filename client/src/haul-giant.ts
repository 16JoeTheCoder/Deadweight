// The Giant as drawn: the Landslide's model twelve times over, walking with its long slow stride, fading into the haze
// with distance so that far off it is a shape on the horizon. The server says where it is and what is left of its legs.
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { ClientSession } from '@shared/net';
import { Batch, Poses, deadMaterial, loadModel, type Skinned } from './dead-mesh';
import { STRIDE, bakeAbom, type Range } from './dead-rig';
import { air } from './scenery-material';
import type { Stage } from './stage';

/** Times the size of the model. */
const SIZE = 12;

/** Mixes the finished colour into the haze: the scene's own fog would swallow something a kilometre off altogether. */
class Far extends MaterialPluginBase {
  k = 0;
  constructor(m: StandardMaterial) { super(m, 'Far', 200, {}, true, true); }
  override getClassName(): string { return 'Far'; }
  override getUniforms() { return { externalUniforms: ['farAir'] }; }
  override bindForSubMesh(_u: unknown, _s: Scene, _e: unknown, sub: SubMesh): void { sub.effect?.setFloat4('farAir', air.haze[0] * 0.66, air.haze[1] * 0.66, air.haze[2] * 0.7, this.k); }
  override getCustomCode(shader: string): { [k: string]: string } | null {
    return shader === 'fragment' ? { CUSTOM_FRAGMENT_DEFINITIONS: 'uniform vec4 farAir;', CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: 'color.rgb=mix(color.rgb,farAir.rgb,farAir.a);' } : null;
  }
}

export class HaulGiant {
  private batch: Batch | null = null;
  private poses: Poses | null = null;
  private far: Far | null = null;
  private walkClip: Range | null = null;
  private dieClip: Range | null = null;
  private loading = false;
  private gone = false;
  private readonly stage: Stage;
  /** Where it is drawn, in world metres, and how it stands. */
  private x = 0; private z = 0; private yaw = 0; private phase = 0; private there = false; private unheard = 0;

  constructor(stage: Stage) { this.stage = stage; }

  private async load(): Promise<void> {
    this.loading = true;
    const model = await loadModel('landslide-far.glb');
    if (this.gone) return;
    const baked = bakeAbom(model.skel, 'landslide'), n = model.positions.length / 3, skin: Skinned = { part: new Float32Array(n * 2), stub: new Float32Array(n * 4) };
    for (let i = 0; i < n; i++) { skin.part[i * 2] = 7; skin.part[i * 2 + 1] = -1; }
    const poses = new Poses(this.stage.scene, baked.data, model.skel.names.length, 0), material = deadMaterial(this.stage, poses, 'giant');
    const far = new Far(material), batch = new Batch(this.stage, 'giant', model, skin, material, 1);
    batch.mesh.applyFog = false; batch.mesh.receiveShadows = false;
    await material.forceCompilationAsync(batch.mesh, { useInstances: true });
    if (this.gone) { batch.dispose(); poses.tex.dispose(); return; }
    this.batch = batch; this.poses = poses; this.far = far; this.walkClip = baked.clips.walk; this.dieClip = baked.clips.die;
  }

  update(dt: number, session: ClientSession, ox: number, oz: number, height: (x: number, z: number) => number): void {
    const g = session.giant;
    // A packet may leave it out; only a second of silence means it is gone.
    this.unheard = g ? 0 : this.unheard + dt;
    if (g && !this.batch && !this.loading) void this.load();
    const batch = this.batch;
    if (!batch || !this.walkClip || !this.dieClip) return;
    if (!g) { if (this.unheard > 1) { this.there = false; batch.hide(); } return; }
    if (!this.there || Math.abs(g.z - this.z) > 80) { this.x = g.x; this.z = g.z; this.there = true; this.yaw = 0; }
    const k = Math.min(1, dt * 4), dx = (g.x - this.x) * k, dz = (g.z - this.z) * k;
    this.x += dx; this.z += dz;
    const moved = Math.hypot(dx, dz), falling = g.fall > 0;
    if (!falling) {
      // It faces where it goes, turning no faster than something that size could.
      if (moved > dt * 0.8) { const want = Math.atan2(dx, dz), turn = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw)); this.yaw += Math.max(-dt * 0.5, Math.min(dt * 0.5, turn)); }
      // Feet cover ground at the stride's own rate, and it never quite stands still.
      this.phase = (this.phase + Math.max(dt * 0.12, moved / (STRIDE.landslide * SIZE))) % 1;
    }
    const clip = falling ? this.dieClip : this.walkClip, t = falling ? Math.min(1, g.fall / 4) : this.phase;
    const s = clip.loop ? t * clip.rows : t * (clip.rows - 1), a = Math.min(clip.rows - 1, Math.floor(s)), b = clip.loop ? (a + 1) % clip.rows : Math.min(clip.rows - 1, a + 1);
    const lame = (g.legL <= 0 ? -1 : 0) + (g.legR <= 0 ? 1 : 0);
    const x = this.x - ox, z = this.z - oz, sink = Math.max(0, g.fall - 5) * 4, tip = falling ? Math.min(1, g.fall / 5) : 0;
    const cam = this.stage.camera.position, away = Math.hypot(x - cam.x, z - cam.z);
    // Far off it is drawn larger than it is, or it would be a speck: true size from 150 m in.
    const size = SIZE * (1 + Math.max(0, Math.min(1.6, (away - 150) / 600)));
    batch.add(x, height(this.x, this.z) - 1.5 - sink, z, this.yaw, tip * tip * 0.55, lame * 0.13, size);
    batch.set(0, clip.start + a, clip.start + b, s - a, 63, [0.62, 0.55, 0.52], 0.35);
    batch.flush();
    this.far!.k = Math.max(0, Math.min(0.72, (away - 120) / 800));
  }

  dispose(): void { this.gone = true; this.batch?.dispose(); this.poses?.tex.dispose(); this.batch = null; }
}
