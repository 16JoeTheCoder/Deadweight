// Guns put together from parts: loads the part library, merges a build into a few meshes, and the material they share.
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { FAR_SKIPS, boltOf, encode, modelOf, pointsOf, walk, type Build, type GunPoints } from '@shared/gunsmith';
import type { Part } from '@shared/parts';
import type { MeshData } from './assets';
import { toMesh } from './stage';

/** Moving groups. Glass only exists on sights you look through; `one` is a whole far gun in a single mesh, shown while nothing on it moves. */
export const GROUPS = ['body', 'mag', 'bolt', 'charge', 'glass', 'one'] as const;
export type Group = (typeof GROUPS)[number];
export interface GunShape { at: GunPoints; full: Partial<Record<Group, Mesh>>; far: Partial<Record<Group, Mesh>> }
interface Soup { P: number[]; N: number[]; C: number[]; I: number[] }
const soup = (): Soup => ({ P: [], N: [], C: [], I: [] });
const seeThrough = (p: Part): boolean => p.kind === 'optic' && !!p.eye && p.eye[2] >= 0.6;
const isGlass = (alpha: number): boolean => alpha * 255 >= 6 * 32 - 0.5;

export const groupOf = (p: Part): Group => (p.moves === 'bolt' ? (p.kind === 'charge' ? 'charge' : 'bolt') : p.moves === 'mag' ? 'mag' : p.id === 'sm-c' ? 'charge' : 'body');

export class Armoury {
  private readonly lib = new Map<string, MeshData>();
  private readonly made = new Map<string, GunShape>();
  private readonly scene: Scene;
  /** Goes up when more parts have come: whatever was built from stand-ins is then built again. */
  version = 0;
  constructor(scene: Scene, parts: MeshData[], more: Promise<MeshData[]>, onMore?: () => void) {
    this.scene = scene;
    for (const m of parts) this.lib.set(m.name, m);
    void more.then((late) => {
      for (const m of late) this.lib.set(m.name, m);
      for (const s of this.made.values()) for (const m of [...Object.values(s.full), ...Object.values(s.far)]) m.dispose();
      this.made.clear(); this.version++;
      onMore?.();
    });
  }
  /** Add one model to a pile, moved to its mount. `glass`: only the see-through faces, or only the rest; undefined takes all. */
  private add(o: Soup, model: string, x: number, y: number, z: number, over: boolean, glass?: boolean): void {
    // A near part that has not come yet is drawn with its far one.
    const m = this.lib.get(model) ?? this.lib.get(`${model}.far`)!, k = over ? -1 : 1, map = new Map<number, number>();
    for (let i = 0; i < m.indices.length; i += 3) {
      if (glass !== undefined && isGlass(m.colors[m.indices[i] * 4 + 3]) !== glass) continue;
      for (let c = 0; c < 3; c++) {
        const s = m.indices[i + c];
        let t = map.get(s);
        if (t === undefined) {
          t = o.P.length / 3;
          map.set(s, t);
          o.P.push(m.positions[s * 3] * k + x, m.positions[s * 3 + 1] * k + y, m.positions[s * 3 + 2] + z);
          o.N.push(m.normals[s * 3] * k, m.normals[s * 3 + 1] * k, m.normals[s * 3 + 2]);
          o.C.push(m.colors[s * 4], m.colors[s * 4 + 1], m.colors[s * 4 + 2], m.colors[s * 4 + 3]);
        }
        o.I.push(t);
      }
    }
  }
  private mesh(name: string, o: Soup): Mesh | undefined {
    if (!o.I.length) return undefined;
    const m = toMesh(name, this.scene, o.P, o.N, o.C, o.I);
    m.setEnabled(false);
    return m;
  }
  /** One part by itself, around its own mount, for the bench. */
  part(p: Part, glass: boolean): Mesh | undefined {
    const o = soup();
    if (seeThrough(p)) this.add(o, p.model, 0, 0, 0, false, glass); else if (!glass) this.add(o, p.model, 0, 0, 0, false);
    return this.mesh(p.id, o);
  }
  model(name: string): Mesh { const o = soup(); this.add(o, name, 0, 0, 0, false); return this.mesh(name, o)!; }

  /** Merged meshes of a build, made once per build. */
  get(b: Build): GunShape {
    const key = encode(b).join(), old = this.made.get(key);
    if (old) return old;
    const at = pointsOf(b), full: Partial<Record<Group, Soup>> = {}, far: Partial<Record<Group, Soup>> = {}, bolt = boltOf(b);
    const [px, pz] = origin(b), put = (into: Partial<Record<Group, Soup>>, g: Group) => (into[g] ??= soup());
    walk(b, (p, x, y, z, over) => {
      const g = groupOf(p), model = modelOf(p, b), X = -y / 1000, Y = (z - pz) / 1000, Z = (x - px) / 1000;
      if (seeThrough(p)) { this.add(put(full, g), p.model, X, Y, Z, over, false); this.add(put(full, 'glass'), p.model, X, Y, Z, over, true); } else this.add(put(full, g), model, X, Y, Z, over);
      if (!FAR_SKIPS.has(p.kind)) for (const into of [g === 'mag' ? 'mag' : 'body', 'one'] as const) this.add(put(far, into), `${model}.far`, X, Y, Z, over);
    });
    if (bolt) this.add(put(full, 'bolt'), bolt, 0, -pz / 1000, -px / 1000, false);
    const meshes = (s: Partial<Record<Group, Soup>>) => Object.fromEntries(GROUPS.flatMap((g) => { const m = s[g] && this.mesh(`gun-${g}`, s[g]); return m ? [[g, m]] : []; }));
    const shape: GunShape = { at, full: meshes(full), far: meshes(far) };
    this.made.set(key, shape);
    return shape;
  }
}
/** Palm of the right hand in receiver space: the gun's origin in the game. */
export function origin(b: Build): readonly [number, number] { let o: readonly [number, number] = [0, 0]; walk(b, (p) => { if (p.platform) o = p.platform.palm; }); return o; }

// ---------------------------------------------------------------- material

/**
 * Metal, polymer, wood and rubber without textures: vertex alpha carries the finish and where edges rub bright,
 * and noise in the gun's own space does the rest, so nothing swims when it moves.
 */
class Finish extends MaterialPluginBase {
  constructor(m: StandardMaterial) { super(m, 'GunFinish', 200, {}, true, true); }
  override getClassName(): string { return 'GunFinish'; }
  override getCustomCode(type: string): { [point: string]: string } | null {
    if (type === 'vertex') return { CUSTOM_VERTEX_DEFINITIONS: 'varying vec3 vGunP;varying vec3 vGunN;', CUSTOM_VERTEX_UPDATE_POSITION: 'vGunP=position;vGunN=normal;' };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `varying vec3 vGunP;varying vec3 vGunN;
float gHash(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float gNoise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
return mix(mix(mix(gHash(i),gHash(i+vec3(1,0,0)),f.x),mix(gHash(i+vec3(0,1,0)),gHash(i+vec3(1,1,0)),f.x),f.y),mix(mix(gHash(i+vec3(0,0,1)),gHash(i+vec3(1,0,1)),f.x),mix(gHash(i+vec3(0,1,1)),gHash(i+vec3(1,1,1)),f.x),f.y),f.z);}`,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
float gA=floor(vColor.a*255.+.5),gK=floor(gA/32.),gE=(gA-gK*32.)/31.;
vec3 gP=vGunP*1000.;
float gFar=clamp((length(vEyePosition.xyz-vPositionW)-1.2)*.8,0.,1.);
float gBig=gNoise(gP*.045),gMid=gNoise(gP*.21),gFine=mix(gNoise(gP*2.2),.5,gFar),gGloss=40.,gShine=.3,gMirror=.25;
vec3 gTint=vec3(1.),gBare=vec3(.6,.6,.62);float gRub=.75;
if(gK<.5){baseColor.rgb*=.9+.14*gBig+.1*gFine;gGloss=26.;gShine=.26;gMirror=.2;}
else if(gK<1.5){baseColor.rgb*=.82+.26*gBig+.1*gFine;gGloss=44.;gShine=.42;gMirror=.34;gBare=vec3(.52,.51,.5);}
else if(gK<2.5){float s=gNoise(gP*vec3(3.5,3.5,.14));baseColor.rgb*=.8+.3*s;gTint=baseColor.rgb*1.6;gGloss=70.;gShine=.8;gMirror=.75;gRub=.3;}
else if(gK<3.5){baseColor.rgb*=.86+.1*gBig+.2*gFine;gGloss=12.;gShine=.13;gMirror=.07;gRub=.3;gBare=baseColor.rgb*1.7+.04;}
else if(gK<4.5){vec3 q=gP*vec3(.11,.16,.011);float r=fract(length(q.xy+vec2(3.1,1.7))*2.6+gNoise(gP*vec3(.05,.05,.012))*2.4);
float w=smoothstep(0.,.5,r)*smoothstep(1.,.62,r),v=gNoise(gP*vec3(2.6,2.6,.06));baseColor.rgb*=.56+.5*w+.34*v;gGloss=34.;gShine=.26;gMirror=.13;gRub=.45;gBare=baseColor.rgb*.55;}
else if(gK<5.5){baseColor.rgb*=.85+.3*gFine;gGloss=7.;gShine=.06;gMirror=.03;gRub=.2;gBare=baseColor.rgb*1.5;}
else{gGloss=160.;gShine=1.;gMirror=.9;gRub=0.;}
float gWorn=smoothstep(.3,.62,gE*(.34+.85*gMid)+.12*(gFine-.5))*gRub;
baseColor.rgb=mix(baseColor.rgb,gBare,gWorn);gShine=mix(gShine,.7,gWorn*.7);gMirror=mix(gMirror,.4,gWorn*.7);
vec3 gSpec=gTint*gShine;`,
      '!float glossiness=vSpecularColor\\.a;\\s*vec3 specularColor=vSpecularColor\\.rgb;': 'float glossiness=gGloss;vec3 specularColor=gSpec;',
      CUSTOM_FRAGMENT_BEFORE_FOG: `
{vec3 r=reflect(-viewDirectionW,normalW);float f=pow(1.-max(dot(viewDirectionW,normalW),0.),5.);
vec3 e=mix(vec3(.3,.23,.17),mix(vec3(.85,.75,.6),vec3(.44,.47,.52),smoothstep(.05,.6,r.y)),smoothstep(-.12,.1,r.y));
color.rgb+=e*mix(gTint*gMirror*.34,vec3(.8),f*.3*min(1.,gMirror*2.5));}`,
    };
  }
}
export function gunMaterial(scene: Scene, name = 'gun'): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.specularColor = new Color3(0.3, 0.3, 0.3);
  m.specularPower = 32;
  new Finish(m);
  return m;
}
/** Coated lens: barely there, with a sheen towards the edges. */
export function glassMaterial(scene: Scene): StandardMaterial {
  const m = new StandardMaterial('glass', scene);
  m.diffuseColor = new Color3(0.35, 0.5, 0.55);
  m.specularColor = new Color3(0.5, 0.42, 0.35);
  m.specularPower = 90;
  m.alpha = 0.1;
  m.backFaceCulling = false;
  m.disableDepthWrite = true;
  return m;
}
