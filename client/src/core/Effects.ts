import {
  Color3, Color4, DynamicTexture, Mesh, MeshBuilder, ParticleSystem, Scene, StandardMaterial, Vector3,
} from '@babylonjs/core';
import type { AbstractMesh } from '@babylonjs/core';
import type { GoreProfile } from '@shared/contracts';

type FxKind = 'spark' | 'oil' | 'blood';

const FX: Record<FxKind, { c1: Color4; c2: Color4; count: number; power: number; size: number; life: number; add: boolean }> = {
  spark: { c1: new Color4(1, 0.85, 0.35, 1), c2: new Color4(1, 0.45, 0.1, 1), count: 24, power: 6, size: 0.07, life: 0.35, add: true },
  oil: { c1: new Color4(0.04, 0.05, 0.06, 1), c2: new Color4(0.12, 0.1, 0.05, 1), count: 30, power: 3, size: 0.13, life: 0.8, add: false },
  blood: { c1: new Color4(0.6, 0.02, 0.02, 1), c2: new Color4(0.35, 0, 0, 1), count: 30, power: 3, size: 0.11, life: 0.7, add: false },
};
const EMITTERS_PER_KIND = 8;

/** Pooled particle emitters and impact decals. */
export class Effects {
  private pools = new Map<FxKind, { systems: ParticleSystem[]; next: number }>();
  private decals: Mesh[] = [];
  private nextDecal = 0;
  private decalMaterial: StandardMaterial;
  private readonly scene: Scene;
  private readonly maxDecals: number;

  constructor(scene: Scene, maxDecals: number) {
    this.scene = scene;
    this.maxDecals = maxDecals;
    const dot = new DynamicTexture('fxDot', 32, scene, false);
    const ctx = dot.getContext();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(16, 16, 14, 0, Math.PI * 2);
    ctx.fill();
    dot.update();
    dot.hasAlpha = true;

    for (const kind of Object.keys(FX) as FxKind[]) {
      const def = FX[kind];
      const systems = Array.from({ length: EMITTERS_PER_KIND }, (_, i) => {
        const ps = new ParticleSystem(`fx-${kind}-${i}`, def.count * 3, scene);
        ps.particleTexture = dot;
        ps.emitter = Vector3.Zero();
        ps.color1 = def.c1;
        ps.color2 = def.c2;
        ps.colorDead = new Color4(def.c2.r, def.c2.g, def.c2.b, 0);
        ps.minSize = def.size * 0.4;
        ps.maxSize = def.size;
        ps.minLifeTime = def.life * 0.4;
        ps.maxLifeTime = def.life;
        ps.minEmitPower = def.power * 0.4;
        ps.maxEmitPower = def.power;
        ps.gravity = new Vector3(0, -12, 0);
        ps.direction1 = new Vector3(-1, -0.2, -1);
        ps.direction2 = new Vector3(1, 1, 1);
        ps.blendMode = def.add ? ParticleSystem.BLENDMODE_ADD : ParticleSystem.BLENDMODE_STANDARD;
        ps.manualEmitCount = 0;
        ps.start();
        return ps;
      });
      this.pools.set(kind, { systems, next: 0 });
    }

    this.decalMaterial = new StandardMaterial('decalMat', scene);
    this.decalMaterial.diffuseColor = new Color3(0.03, 0.03, 0.03);
    this.decalMaterial.emissiveColor = new Color3(0.12, 0.07, 0.02);
    this.decalMaterial.zOffset = -2;
  }

  private burst(kind: FxKind, at: Vector3): void {
    const pool = this.pools.get(kind)!;
    const ps = pool.systems[pool.next];
    pool.next = (pool.next + 1) % pool.systems.length;
    (ps.emitter as Vector3).copyFrom(at);
    ps.manualEmitCount = FX[kind].count;
  }

  sparks(at: Vector3): void {
    this.burst('spark', at);
  }

  gore(profile: GoreProfile, at: Vector3): void {
    this.burst(profile === 'HUMAN_BLOOD' ? 'blood' : 'oil', at);
    if (profile === 'ROBOT_HYDRAULIC') this.sparks(at);
  }

  decal(on: AbstractMesh, point: Vector3, normal: Vector3): void {
    let d = this.decals[this.nextDecal];
    // A decal dies with the mesh it was stuck to, so recreate on demand.
    if (!d || d.isDisposed()) {
      d = MeshBuilder.CreateDisc('decal', { radius: 0.05, tessellation: 8, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
      d.material = this.decalMaterial;
      d.isPickable = false;
      this.decals[this.nextDecal] = d;
    }
    this.nextDecal = (this.nextDecal + 1) % this.maxDecals;
    d.setParent(null);
    d.rotationQuaternion = null;
    d.position.copyFrom(point.add(normal.scale(0.006)));
    d.lookAt(d.position.add(normal));
    d.layerMask = on.layerMask;
    d.setParent(on);
  }

  clearDecals(): void {
    for (const d of this.decals) d?.dispose();
    this.decals = [];
    this.nextDecal = 0;
  }
}
