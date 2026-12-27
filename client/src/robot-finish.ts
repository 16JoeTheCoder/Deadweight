// How each material of a robot takes the light: its code rides in the alpha of the vertex colour. Paint is satin, the frame
// and bare steel are metal that picks up sky and ground, cloth is dead matt, eyes and lamps shine by themselves. All of it
// in one material, so a robot stays one draw call.
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import type { Scene } from '@babylonjs/core/scene';
import { breathe } from './scenery-material';
import type { Stage } from './stage';

/** Codes: 0 paint, 1 frame, 2 steel, 3 bare, 4 cloth, 5 rubber, 6 glow, 7 plate, 8 accent, 9 lamp, 10 ink. */
const DEFINITIONS = `varying float vBotCode;varying vec3 vBotRest;
float botHash(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float botNoise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(botHash(i),botHash(i+vec3(1,0,0)),f.x),mix(botHash(i+vec3(0,1,0)),botHash(i+vec3(1,1,0)),f.x),f.y),mix(mix(botHash(i+vec3(0,0,1)),botHash(i+vec3(1,0,1)),f.x),mix(botHash(i+vec3(0,1,1)),botHash(i+vec3(1,1,1)),f.x),f.y),f.z);}`;

/** Grain and scratches are finer than a pixel a few steps off; they fade out before they can sparkle. */
const SURFACE = `int bot=int(vBotCode+.5);
bool botPaint=bot==0||bot==7||bot==8,botMetal=bot==2||bot==3;
float botRough=bot==2?.34:bot==3?.24:bot==4?.95:bot==5?.8:bot==1?.48:.55,botMetalness=botMetal?.95:bot==1?.6:botPaint?.25:0.;
{float px=length(fwidth(vBotRest))+1e-6;
float fine=clamp(1.6-px*420.,0.,1.);
if(fine>0.){float g=botNoise(vBotRest*(bot==4?700.:420.));baseColor.rgb*=1.+fine*(bot==4?(g-.5)*.5:(g-.5)*.2);
if(botPaint||bot==1){float s=botNoise(vec3(vBotRest.x*600.,vBotRest.y*90.,vBotRest.z*600.));if(s>.86)baseColor.rgb=mix(baseColor.rgb,vec3(.52),(s-.86)*2.2*fine);}}
botRough+=.18*(botNoise(vBotRest*35.)-.5)*clamp(1.6-px*35.,0.,1.);}
vec3 botAlbedo=baseColor.rgb;
baseColor.rgb*=1.-.45*botMetalness;`;

/** After the sun and sky: what metal and satin paint mirror, a light edge that lifts the shape off the ground behind, and the glow. */
const SHEEN = `{vec3 r=reflect(-viewDirectionW,normalW);
float up=smoothstep(-.35,.45,r.y),band=1.-abs(r.y-.12);
vec3 env=mix(uHaze.rgb*vec3(.46,.4,.3),uHaze.rgb*1.05,up);env=mix(env,uZenith.rgb*1.1+.08,smoothstep(.35,.95,r.y));env+=uHaze.rgb*pow(max(band,0.),8.)*.35;
float facing=clamp(dot(normalW,viewDirectionW),0.,1.),rim=1.-facing;rim*=rim*rim;
vec3 f0=mix(vec3(.04),botAlbedo*1.25+.03,botMetalness);
color.rgb+=env*(.35+.65*airOpen)*(f0*(1.-botRough*.75)*(.35+botMetalness*.75)+rim*(1.-botRough)*.65);
if(bot==6)color.rgb=botAlbedo*1.15+vec3(.12);
if(bot==9)color.rgb=botAlbedo*1.2;}`;

class RobotPlugin extends MaterialPluginBase {
  private readonly fading: boolean;
  constructor(m: StandardMaterial, fading: boolean) {
    super(m, 'Robot', 230, { ROBOTFADE: false }, false);
    this.fading = fading;
    // Fade is set for every mesh drawn, not once per material.
    this.registerForExtraEvents = true;
    this._pluginManager._addPlugin(this); this._enable(true);
  }
  override getClassName(): string { return 'Robot'; }
  override prepareDefines(d: MaterialDefines): void { d.ROBOTFADE = this.fading; }
  override getUniforms() { return { externalUniforms: ['botFade'] }; }
  override hardBindForSubMesh(_u: unknown, _s: Scene, _e: unknown, sub: SubMesh): void {
    if (this.fading) sub.effect?.setFloat('botFade', fades.get(sub.getMesh()) ?? 1);
  }
  override getCustomCode(shader: string): { [k: string]: string } | null {
    if (shader === 'vertex') return {
      CUSTOM_VERTEX_DEFINITIONS: 'varying float vBotCode;varying vec3 vBotRest;',
      CUSTOM_VERTEX_UPDATE_POSITION: 'vBotRest=positionUpdated;',
      CUSTOM_VERTEX_MAIN_END: 'vBotCode=floor(floor(color.a*255.+.5)/16.);',
    };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `${DEFINITIONS}
#ifdef ROBOTFADE
uniform float botFade;
#endif`,
      // Screen-door: the level coming in takes exactly the pixels the one going out gives up.
      CUSTOM_FRAGMENT_MAIN_BEGIN: `
#ifdef ROBOTFADE
{float h=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));if(botFade>=0.?h>=botFade:h<-botFade)discard;}
#endif`,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: SURFACE,
      '!float glossiness=vSpecularColor\\.a;': 'float glossiness=exp2(9.5*(1.-botRough));',
      '!vec3 specularColor=vSpecularColor\\.rgb;': 'vec3 specularColor=mix(vec3(.5),botAlbedo*2.4+.15,botMetalness)*(1.-botRough)*(bot==4?0.:vSpecularColor.r);',
      CUSTOM_FRAGMENT_BEFORE_FOG: SHEEN,
    };
  }
}

/** How far through a change of level each mesh is: 0 to 1 coming in, 0 to -1 going out. */
export const fades = new WeakMap<AbstractMesh, number>();

export interface Finish { dry: StandardMaterial; wet: StandardMaterial; dryFade: StandardMaterial; wetFade: StandardMaterial }
const made = new WeakMap<Stage, Finish>();
export function finishes(stage: Stage): Finish {
  let f = made.get(stage);
  if (!f) {
    const paint = (name: string, tint: number, shine: number, fading: boolean): StandardMaterial => {
      const m = new StandardMaterial(name, stage.scene);
      m.diffuseColor = new Color3(tint, tint, tint * 1.04); m.specularColor = new Color3(shine, shine, shine);
      breathe(m, stage.tex);
      new RobotPlugin(m, fading);
      return m;
    };
    // Wounded, a machine is slick with its own fluid: darker and shinier.
    f = { dry: paint('robot', 1.08, 1, false), wet: paint('robot-wet', 0.8, 1.7, false), dryFade: paint('robot-fade', 1.08, 1, true), wetFade: paint('robot-wet-fade', 0.8, 1.7, true) };
    made.set(stage, f);
  }
  return f;
}
