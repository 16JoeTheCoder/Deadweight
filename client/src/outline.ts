// High-quality, toggleable tactical enemy outline HUD (visor IFF).
// Two GPU-efficient shader layers:
//  1) EnemyRimPlugin (0 extra draw calls): grazing-angle Fresnel rim glow injected post-fog onto enemy materials
//     so living hostiles (human terrorists, zombies, wild machines) pop crisply against dust, haze, and shadows
//     without flattening their 3D lighting or drawing ugly 2D boxes.
//  2) Occluded-only holographic contour (depthFunction = GREATER, additive): renders ONLY the portion of a live
//     hostile human hidden behind walls, trucks, or cover, sharing the soldier's existing geometry & skeleton
//     (zero extra skinning CPU, zero overdraw in direct line of sight, disabled immediately on death or toggle off).
import { Constants } from '@babylonjs/core/Engines/constants';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import type { Scene } from '@babylonjs/core/scene';
import { breathe } from './scenery-material';
import type { Stage } from './stage';

export const outlineState = { on: true };
export function setEnemyOutlines(on: boolean): void {
  outlineState.on = on;
}

type RGB = readonly [number, number, number];

/** Crisp grazing-angle Fresnel IFF rim injected post-fog onto enemy materials (0 extra draw calls). */
class EnemyRimPlugin extends MaterialPluginBase {
  private readonly color: RGB;
  private readonly rangeScale: number;
  constructor(m: StandardMaterial, color: RGB, rangeScale = 1) {
    // Priority 245: runs after AirPlugin (220) and RobotPlugin (230) so the tactical rim stays crisp through haze.
    super(m, 'EnemyRim', 245, {}, false);
    this.color = color;
    this.rangeScale = rangeScale;
    this._pluginManager._addPlugin(this);
    this._enable(true);
  }
  override getClassName(): string { return 'EnemyRim'; }
  override getUniforms() {
    return { externalUniforms: ['uRimOn', 'uRimCol'] };
  }
  override bindForSubMesh(_u: unknown, _s: Scene, _e: unknown, sub: SubMesh): void {
    const e = sub.effect;
    if (!e) return;
    e.setFloat('uRimOn', outlineState.on ? this.rangeScale : 0);
    e.setFloat3('uRimCol', this.color[0], this.color[1], this.color[2]);
  }
  override getCustomCode(shader: string): { [k: string]: string } | null {
    if (shader !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'uniform float uRimOn;uniform vec3 uRimCol;',
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `if(uRimOn>.01){
vec3 rimV=normalize(vEyePosition.xyz-vPositionW);
float rimN=clamp(abs(dot(normalize(normalW),rimV)),0.,1.);
float rimD=length(vEyePosition.xyz-vPositionW);
float rimEdge=smoothstep(.26,.86,1.-rimN);
float rimRange=mix(.65,1.3,smoothstep(12.,85.,rimD))*(1.-smoothstep(155.,220.,rimD));
color.rgb+=uRimCol*(rimEdge*rimEdge*1.25+rimEdge*.22)*rimRange*uRimOn;
}`,
    };
  }
}

/** Occluded-only Fresnel contour shader (depthFunction = GREATER) for enemies behind walls/cover. */
class EnemyXrayPlugin extends MaterialPluginBase {
  constructor(m: StandardMaterial) {
    super(m, 'EnemyXray', 246, {}, false);
    this._pluginManager._addPlugin(this);
    this._enable(true);
  }
  override getClassName(): string { return 'EnemyXray'; }
  override getUniforms() {
    return { externalUniforms: ['uXrayOn'] };
  }
  override bindForSubMesh(_u: unknown, _s: Scene, _e: unknown, sub: SubMesh): void {
    sub.effect?.setFloat('uXrayOn', outlineState.on ? 1 : 0);
  }
  override getCustomCode(shader: string): { [k: string]: string } | null {
    if (shader === 'vertex') {
      return {
        CUSTOM_VERTEX_DEFINITIONS: 'varying vec3 vXrayPos;varying vec3 vXrayNorm;',
        // A mesh without normals has no `normalUpdated` either: it glows evenly.
        CUSTOM_VERTEX_MAIN_END: `vXrayPos=worldPos.xyz;
#ifdef NORMAL
vXrayNorm=normalize(mat3(finalWorld)*normalUpdated);
#else
vXrayNorm=vec3(0.,1.,0.);
#endif
`,
      };
    }
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'uniform float uXrayOn;varying vec3 vXrayPos;varying vec3 vXrayNorm;',
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `if(uXrayOn<.5)discard;
vec3 xV=normalize(vEyePosition.xyz-vXrayPos);
float xN=clamp(abs(dot(normalize(vXrayNorm),xV)),0.,1.);
float xD=length(vEyePosition.xyz-vXrayPos);
float xFade=(1.-smoothstep(65.,125.,xD))*smoothstep(2.,5.,xD);
float xRim=pow(1.-xN,2.1);
float xScan=.86+.14*sin(vXrayPos.y*28.);
color=vec4(vec3(1.,.24,.1)*(xRim*.92+.08)*xScan*xFade,1.);`,
    };
  }
}

/** Attach zero-draw-call tactical Fresnel rim to any enemy material (zombies, wild machines, hostile soldiers). */
export function attachEnemyRim(m: StandardMaterial, color: RGB = [1.0, 0.25, 0.11], rangeScale = 1): void {
  new EnemyRimPlugin(m, color, rangeScale);
}

export interface EnemyMaterials {
  solid: StandardMaterial;
  bloody: StandardMaterial;
  xray: StandardMaterial;
}
const cache = new WeakMap<Stage, EnemyMaterials>();

/** Shared materials for hostile human soldiers (fresh instances — never cloned from stage.solid). */
export function enemyMaterials(stage: Stage): EnemyMaterials {
  let out = cache.get(stage);
  if (!out) {
    const solid = new StandardMaterial('enemy-solid', stage.scene);
    solid.specularColor = new Color3(0.12, 0.12, 0.12);
    solid.specularPower = 24;
    breathe(solid, stage.tex);
    attachEnemyRim(solid, [1.0, 0.24, 0.11], 1.0);

    const bloody = new StandardMaterial('enemy-bloody', stage.scene);
    bloody.diffuseColor = new Color3(0.92, 0.7, 0.67);
    bloody.specularColor = new Color3(0.22, 0.22, 0.22);
    bloody.specularPower = 48;
    breathe(bloody, stage.tex);
    attachEnemyRim(bloody, [1.0, 0.24, 0.11], 1.0);

    const xray = new StandardMaterial('enemy-xray', stage.scene);
    xray.disableLighting = true;
    xray.emissiveColor = new Color3(1, 0.24, 0.1);
    xray.fogEnabled = false;
    xray.disableDepthWrite = true;
    xray.depthFunction = Constants.GREATER;
    xray.alphaMode = Constants.ALPHA_ADD;
    xray.alpha = 0.999;
    xray.backFaceCulling = true;
    new EnemyXrayPlugin(xray);

    out = { solid, bloody, xray };
    cache.set(stage, out);
  }
  return out;
}
