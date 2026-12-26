// Slice 10 client Ultimate visuals & "The Moment" (0.5 s hum windup -> bass hit, camera kick, 0.15 s hit-stop on user screen,
// NEVER for the driver, capped shake, reduceFlashes option). Driven purely from server ultimate events.
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Ult, ULT_DEFS } from '@shared/ultimates';
import type { Sound } from './audio';
import { Cell, type Effects } from './fx';
import type { Stage } from './stage';

interface VisualUlt {
  ultId: number;
  owner: number;
  x: number; y: number; z: number;
  yaw: number;
  scale: number;
  elapsed: number;
  windup: number;
  duration: number;
  struck: boolean;
  mesh: Mesh;
  mat: StandardMaterial;
}

export class UltFx {
  private readonly stage: Stage;
  private readonly fx: Effects;
  private readonly sound: Sound;
  private readonly list: VisualUlt[] = [];
  /** Remaining user-screen hit-stop seconds (0.15 s at impact; NEVER applied when driving!). */
  hitStop = 0;
  /** Capped camera kick (0..0.4). */
  kick = 0;
  /** Accessibility setting: dim bright impact flashes. */
  reduceFlashes = false;

  constructor(stage: Stage, fx: Effects, sound: Sound) {
    this.stage = stage;
    this.fx = fx;
    this.sound = sound;
  }

  /** Triggered when server broadcasts an ultimate start event (`Ev.NOTE`, `bits === Note.CELL`, `other === ultId`). */
  spawn(ultId: number, owner: number, x: number, y: number, z: number, yaw: number, scale: number): void {
    const def = ULT_DEFS[ultId];
    if (!def) return;
    const sc = this.stage.scene;
    const mat = new StandardMaterial(`ultMat${ultId}_${this.list.length}`, sc);
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    const bright = this.reduceFlashes ? 0.45 : 1.0;

    let mesh: Mesh;
    if (ultId === Ult.ORBITAL_STRIKE) {
      mesh = CreateCylinder('ultOrbital', { height: 70, diameter: 0.4, tessellation: 16 }, sc);
      mat.emissiveColor = new Color3(1 * bright, 0.18 * bright, 0.1 * bright);
      mat.alpha = 0.82;
      mesh.position.set(x, y + 35, z);
    } else if (ultId === Ult.ARC_BLAST || ultId === Ult.RAIL_LANCE || ultId === Ult.FAULT_LINE) {
      const len = ultId === Ult.RAIL_LANCE ? 160 : 40 * scale;
      mesh = CreateCylinder('ultBeam', { height: len, diameter: ultId === Ult.FAULT_LINE ? 3.0 : 2.2, tessellation: 12 }, sc);
      mat.emissiveColor = ultId === Ult.FAULT_LINE ? new Color3(1 * bright, 0.45 * bright, 0.1 * bright) : new Color3(0.45 * bright, 0.85 * bright, 1 * bright);
      mat.alpha = 0.72;
      mesh.rotation.x = Math.PI / 2;
      mesh.rotation.y = yaw;
      mesh.position.set(x + Math.sin(yaw) * len * 0.5, y + (ultId === Ult.FAULT_LINE ? 0.15 : 1.3), z + Math.cos(yaw) * len * 0.5);
    } else {
      const diam = Math.min(34, def.radius * 2 * scale);
      mesh = CreateSphere('ultDome', { diameter: diam, segments: 14 }, sc);
      mat.emissiveColor = ultId === Ult.CRYO_WAVE ? new Color3(0.4 * bright, 0.85 * bright, 1 * bright)
        : ultId === Ult.BLACK_HOLE ? new Color3(0.28 * bright, 0.08 * bright, 0.45 * bright)
        : ultId === Ult.REBIRTH ? new Color3(0.35 * bright, 1 * bright, 0.65 * bright)
        : new Color3(0.8 * bright, 0.7 * bright, 1 * bright);
      mat.alpha = 0.28;
      mesh.position.set(x, y + 1, z);
    }
    mesh.material = mat;
    mesh.isPickable = false;
    this.list.push({ ultId, owner, x, y, z, yaw, scale, elapsed: 0, windup: def.windup, duration: def.duration, struck: false, mesh, mat });
    // Low hum wind-up cue
    this.sound.play('dry_fire', 0.4, 0.45, { x, y, z }, 80);
  }

  shift(dx: number, dz: number): void {
    for (const u of this.list) { u.x += dx; u.z += dz; u.mesh.position.x += dx; u.mesh.position.z += dz; }
  }

  clear(): void {
    for (const u of this.list) { u.mesh.dispose(); u.mat.dispose(); }
    this.list.length = 0;
    this.hitStop = 0;
    this.kick = 0;
  }

  update(dt: number, selfId: number, driving: boolean): void {
    this.hitStop = Math.max(0, this.hitStop - dt);
    this.kick = Math.max(0, this.kick - dt * 1.8);
    const bright = this.reduceFlashes ? 0.45 : 1.0;

    for (let i = this.list.length - 1; i >= 0; i--) {
      const u = this.list[i];
      u.elapsed += dt;
      if (!u.struck && u.elapsed >= u.windup) {
        u.struck = true;
        // "The Moment": bass hit, camera kick, 0.15 s hit-stop on user screen (NEVER for a driver!).
        this.sound.play('dry_fire', 0.85, 0.25, { x: u.x, y: u.y, z: u.z }, 140);
        if (!driving) {
          this.kick = Math.min(0.4, this.kick + 0.28);
          if (u.owner === selfId) this.hitStop = 0.15;
        }
        if (u.ultId === Ult.ORBITAL_STRIKE) {
          // Thin red paint laser widens into 8 m white pillar!
          u.mesh.scaling.set(20 * u.scale, 1, 20 * u.scale);
          u.mat.emissiveColor = new Color3(1 * bright, 0.96 * bright, 0.9 * bright);
        }
        // Impact shockwave dust burst
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          this.fx.spawn(Cell.SMOKE, false, u.x + Math.cos(a) * 3, u.y + 0.5, u.z + Math.sin(a) * 3, Math.cos(a) * 6, 3, Math.sin(a) * 6, 0.5, 2.2, 1.1, 0.9, 0.82, 0.72, 0.6, 1, 0.4);
        }
      }
      if (u.struck) {
        const left = Math.max(0, 1 - (u.elapsed - u.windup) / Math.max(0.2, u.duration));
        u.mat.alpha = (u.ultId === Ult.ORBITAL_STRIKE && u.elapsed - u.windup > 1 ? 0.18 : 0.55) * left;
      }
      if (u.elapsed >= u.windup + u.duration) {
        u.mesh.dispose(); u.mat.dispose();
        this.list.splice(i, 1);
      }
    }
  }

  dispose(): void { this.clear(); }
}
