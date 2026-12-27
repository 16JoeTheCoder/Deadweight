// How the dead reach the graphics card: skinned GLBs read as plain meshes, their frames in a float texture of skin
// matrices, and instanced batches whose instances each name their own frames, tint and missing limbs.
import '@babylonjs/core/Engines/Extensions/engine.rawTexture';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import type { Scene } from '@babylonjs/core/scene';
import { skeleton, type Skel } from './dead-rig';
import { isLate, late } from './late';
import { attachEnemyRim } from './outline';
import { breathe } from './scenery-material';
import type { Stage } from './stage';

export interface Model {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  joints: ArrayLike<number>;
  weights: ArrayLike<number>;
  indices: Uint32Array;
  ranges: [number, number][];
  /** In the file's own right-handed space; the vertices above are already mirrored into ours. */
  skel: Skel;
}

export const fetched = async (path: string): Promise<Response> => {
  if (isLate(`dead/${path}`)) return new Response(await late(`dead/${path}`));
  const r = await fetch(`${import.meta.env.BASE_URL}assets/dead/${path}`);
  if (!r.ok) throw new Error(`Could not load ${path} (${r.status})`);
  return r;
};

/** One skinned mesh with its skeleton, as art/zombies writes it: floats throughout, joints in node order. */
export async function loadModel(path: string): Promise<Model> {
  const buf = await (await fetched(path)).arrayBuffer(), length = new DataView(buf).getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, length))), bin = 28 + length;
  const read = (i: number) => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView], n = a.type === 'SCALAR' ? 1 : a.type === 'VEC3' ? 3 : 4;
    const T = a.componentType === 5126 ? Float32Array : a.componentType === 5123 ? Uint16Array : Uint32Array, at = bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return new T(buf.slice(at, at + a.count * n * T.BYTES_PER_ELEMENT));
  };
  const mesh = json.meshes[0], p = mesh.primitives[0].attributes;
  const positions = read(p.POSITION) as Float32Array, normals = read(p.NORMAL) as Float32Array, rgb = read(p.COLOR_0);
  for (let i = 0; i < positions.length; i += 3) { positions[i] *= -1; normals[i] *= -1; }
  const colors = new Float32Array((rgb.length / 3) * 4);
  for (let i = 0; i < rgb.length / 3; i++) { for (let c = 0; c < 3; c++) colors[i * 4 + c] = Math.pow(rgb[i * 3 + c], 1 / 2.2); colors[i * 4 + 3] = 1; }
  const bones = json.skins[0].joints.length as number, parents = new Array<number>(bones).fill(-1);
  json.nodes.slice(0, bones).forEach((node: { children?: number[] }, i: number) => node.children?.forEach((c) => { parents[c] = i; }));
  const skel = skeleton(json.nodes.slice(0, bones).map((n: { name: string }) => n.name), parents, json.nodes.slice(0, bones).map((n: { translation: number[] }) => n.translation), json.nodes.slice(0, bones).map((n: { rotation: number[] }) => n.rotation));
  return { positions, normals, colors, joints: read(p.JOINTS_0), weights: read(p.WEIGHTS_0), indices: Uint32Array.from(read(mesh.primitives[0].indices)), ranges: mesh.extras.ranges, skel };
}

/** Skin matrices, a row per frame and three texels per bone. The rows past the baked ones are written while playing. */
export class Poses {
  readonly data: Float32Array;
  readonly tex: RawTexture;
  /** Floats in a row. */
  readonly stride: number;
  private readonly rows: number;
  private lo = 1e9;
  private hi = -1;
  private readonly scene: Scene;
  constructor(scene: Scene, baked: Float32Array, bones: number, spare: number) {
    this.scene = scene;
    this.stride = bones * 12;
    this.rows = baked.length / this.stride + spare;
    this.data = new Float32Array(this.rows * this.stride);
    this.data.set(baked);
    this.tex = RawTexture.CreateRGBATexture(this.data, bones * 3, this.rows, scene, false, false, Constants.TEXTURE_NEAREST_SAMPLINGMODE, Constants.TEXTURETYPE_FLOAT);
  }
  touch(row: number): void { if (row < this.lo) this.lo = row; if (row > this.hi) this.hi = row; }
  upload(): void {
    if (this.hi < 0) return;
    const t = this.tex.getInternalTexture()!, w = this.stride / 4;
    (this.scene.getEngine() as Engine).updateTextureData(t, this.data.subarray(this.lo * this.stride, (this.hi + 1) * this.stride), 0, this.lo, w, this.hi - this.lo + 1);
    this.lo = 1e9; this.hi = -1;
  }
}

class DeadPlugin extends MaterialPluginBase {
  private readonly poses: Poses;
  constructor(m: StandardMaterial, poses: Poses) {
    super(m, 'Dead', 100, {}, true, true);
    this.poses = poses;
  }
  override getClassName(): string { return 'Dead'; }
  override getSamplers(s: string[]): void { s.push('deadBones'); }
  override getAttributes(a: string[]): void { a.push('deadJoint', 'deadWeight', 'deadPart', 'deadStub', 'deadAnim', 'deadLook', 'deadFade'); }
  override bindForSubMesh(_u: unknown, _s: Scene, _e: unknown, sub: SubMesh): void { sub.effect?.setTexture('deadBones', this.poses.tex); }
  override getCustomCode(shader: string): { [k: string]: string } | null {
    if (shader === 'fragment') return { CUSTOM_FRAGMENT_DEFINITIONS: 'varying float vDeadGlow;', CUSTOM_FRAGMENT_BEFORE_FOG: 'color.rgb+=vDeadGlow*vec3(1.,.2,.05);' };
    // deadAnim: two rows, how far between them, and which limbs are on (64: a loose part, so the others vanish; 128: no gore).
    // deadFade: the row being left, how much of it remains, and whether nothing may go under the floor.
    return {
      CUSTOM_VERTEX_DEFINITIONS: `attribute vec4 deadJoint;attribute vec4 deadWeight;attribute vec2 deadPart;attribute vec4 deadStub;
attribute vec4 deadAnim;attribute vec4 deadLook;attribute vec4 deadFade;uniform highp sampler2D deadBones;varying float vDeadGlow;
void deadRow(int row,vec4 j,vec4 w,out vec4 a,out vec4 b,out vec4 c){a=vec4(0.);b=vec4(0.);c=vec4(0.);
for(int i=0;i<4;i++){if(w[i]==0.)continue;int x=int(j[i])*3;a+=w[i]*texelFetch(deadBones,ivec2(x,row),0);b+=w[i]*texelFetch(deadBones,ivec2(x+1,row),0);c+=w[i]*texelFetch(deadBones,ivec2(x+2,row),0);}}`,
      CUSTOM_VERTEX_UPDATE_POSITION: `int deadMask=int(deadAnim.w+.5),deadLimb=int(deadPart.x+.5);vec4 dj=deadJoint,dw=deadWeight;float deadRed=0.;
if(deadLimb<6&&(deadMask&(1<<deadLimb))==0){vec3 d=positionUpdated-deadStub.xyz;dj=vec4(deadStub.w);dw=vec4(1.,0.,0.,0.);
positionUpdated=deadStub.xyz+((deadMask&64)!=0?vec3(0.):d*min(1.,.075/max(length(d),1e-4)));deadRed=1.;}
else if(deadPart.y>=0.&&(deadMask&(1<<int(deadPart.y+.5)))==0)deadRed=.85;
vec4 ma,mb,mc,na,nb,nc;deadRow(int(deadAnim.x+.5),dj,dw,ma,mb,mc);
if(deadAnim.z>0.){deadRow(int(deadAnim.y+.5),dj,dw,na,nb,nc);ma=mix(ma,na,deadAnim.z);mb=mix(mb,nb,deadAnim.z);mc=mix(mc,nc,deadAnim.z);}
if(deadFade.y>0.){deadRow(int(deadFade.x+.5),dj,dw,na,nb,nc);ma=mix(ma,na,deadFade.y);mb=mix(mb,nb,deadFade.y);mc=mix(mc,nc,deadFade.y);}
vec4 dp=vec4(positionUpdated,1.);positionUpdated=vec3(dot(ma,dp),dot(mb,dp),dot(mc,dp));
if(deadFade.z>0.)positionUpdated.y=max(positionUpdated.y,.02+.03*fract(dp.x*37.+dp.z*53.));`,
      CUSTOM_VERTEX_UPDATE_NORMAL: 'normalUpdated=vec3(dot(ma.xyz,normalUpdated),dot(mb.xyz,normalUpdated),dot(mc.xyz,normalUpdated));',
      CUSTOM_VERTEX_MAIN_END: 'vColor.rgb*=deadLook.rgb;if((deadMask&128)==0)vColor.rgb=mix(vColor.rgb,vec3(.2,.014,.012),deadRed);vDeadGlow=deadLimb==6?deadLook.a:deadLimb==8?deadLook.a*.3:0.;',
    };
  }
}

export function deadMaterial(stage: Stage, poses: Poses, name: string): StandardMaterial {
  const m = new StandardMaterial(name, stage.scene);
  // A wet sheen, and the same air and lamps the living get.
  m.specularColor = new Color3(0.14, 0.12, 0.11);
  m.specularPower = 28;
  breathe(m, stage.tex);
  new DeadPlugin(m, poses);
  // Crisp tactical crimson-amber Fresnel rim on zombies & abominations (0 extra draw calls, live toggleable).
  attachEnemyRim(m, [1.0, 0.3, 0.1], 0.9);
  return m;
}

/** What each vertex needs besides its place: the limb it belongs to, whose stump it borders, and where its own stump is. */
export interface Skinned { part: Float32Array; stub: Float32Array }

export class Batch {
  readonly mesh: Mesh;
  readonly cap: number;
  n = 0;
  readonly matrix: Float32Array;
  readonly anim: Float32Array;
  readonly look: Float32Array;
  readonly fade: Float32Array;

  constructor(stage: Stage, name: string, model: Model, skinned: Skinned, material: StandardMaterial, cap: number) {
    const mesh = this.mesh = new Mesh(name, stage.scene), data = new VertexData();
    data.positions = model.positions; data.normals = model.normals; data.colors = model.colors; data.indices = model.indices;
    data.applyToMesh(mesh);
    mesh.setVerticesData('deadJoint', Float32Array.from(model.joints), false, 4);
    mesh.setVerticesData('deadWeight', Float32Array.from(model.weights), false, 4);
    mesh.setVerticesData('deadPart', skinned.part, false, 2);
    mesh.setVerticesData('deadStub', skinned.stub, false, 4);
    mesh.material = material;
    mesh.isPickable = false; mesh.alwaysSelectAsActiveMesh = true; mesh.doNotSyncBoundingInfo = true; mesh.receiveShadows = true; mesh.hasVertexAlpha = false;
    this.cap = cap;
    this.matrix = new Float32Array(cap * 16); this.anim = new Float32Array(cap * 4); this.look = new Float32Array(cap * 4); this.fade = new Float32Array(cap * 4);
    mesh.thinInstanceSetBuffer('matrix', this.matrix, 16, false);
    mesh.thinInstanceSetBuffer('deadAnim', this.anim, 4, false);
    mesh.thinInstanceSetBuffer('deadLook', this.look, 4, false);
    mesh.thinInstanceSetBuffer('deadFade', this.fade, 4, false);
    mesh.thinInstanceCount = 0;
    mesh.setEnabled(false);
  }

  /** Another instance: turned by yaw, then pitch, then roll, with an even scale. Returns its number, or -1 when full. */
  add(x: number, y: number, z: number, yaw: number, pitch: number, roll: number, scale: number): number {
    if (this.n >= this.cap) return -1;
    const i = this.n++;
    place(this.matrix, i * 16, x, y, z, yaw, pitch, roll, scale);
    return i;
  }
  set(i: number, rowA: number, rowB: number, blend: number, mask: number, tint: ArrayLike<number>, glow: number, prev = 0, left = 0, floor = 0): void {
    if (i < 0) return;
    const o = i * 4, a = this.anim, l = this.look, f = this.fade;
    a[o] = rowA; a[o + 1] = rowB; a[o + 2] = blend; a[o + 3] = mask;
    l[o] = tint[0]; l[o + 1] = tint[1]; l[o + 2] = tint[2]; l[o + 3] = glow;
    f[o] = prev; f[o + 1] = left; f[o + 2] = floor;
  }
  flush(): void {
    const { mesh, n } = this;
    mesh.setEnabled(n > 0);
    mesh.thinInstanceCount = n;
    if (!n) return;
    mesh.thinInstanceBufferUpdated('matrix'); mesh.thinInstanceBufferUpdated('deadAnim'); mesh.thinInstanceBufferUpdated('deadLook'); mesh.thinInstanceBufferUpdated('deadFade');
    this.n = 0;
  }
  hide(): void { this.n = 0; this.mesh.thinInstanceCount = 0; this.mesh.setEnabled(false); }
  dispose(): void { this.mesh.material?.dispose(); this.mesh.dispose(); }
}

/** Write yaw * pitch * roll, a scale and a place into a thin instance buffer. */
export function place(m: Float32Array, o: number, x: number, y: number, z: number, yaw: number, pitch: number, roll: number, scale: number): void {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  m[o] = (cy * cr + sy * sp * sr) * scale; m[o + 1] = cp * sr * scale; m[o + 2] = (cy * sp * sr - sy * cr) * scale;
  m[o + 4] = (sy * sp * cr - cy * sr) * scale; m[o + 5] = cp * cr * scale; m[o + 6] = (sy * sr + cy * sp * cr) * scale;
  m[o + 8] = sy * cp * scale; m[o + 9] = -sp * scale; m[o + 10] = cy * cp * scale;
  m[o + 3] = m[o + 7] = m[o + 11] = 0;
  m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
}
