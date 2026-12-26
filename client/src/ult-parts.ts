// What the ultimates are drawn with: light laid over the ground, burning tubes, shells of energy, and bolts. A few pooled meshes and four small shaders.
import { Constants } from '@babylonjs/core/Engines/constants';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Stage } from './stage';

export type Rgb = readonly [number, number, number];

const NOISE = `precision highp float;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
float fb(vec2 p){return n(p)*.55+n(p*2.1+3.7)*.3+n(p*4.3+9.1)*.15;}
float cell(vec2 p){vec2 i=floor(p),f=fract(p);float a=9.,b=9.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(x,y),o=vec2(h(i+g),h(i+g+17.3));float d=length(g+o-f);if(d<a){b=a;a=d;}else if(d<b)b=d;}return b-a;}
uniform vec4 tint;uniform vec4 k;varying vec2 vUV;varying vec3 vN;varying vec3 vE;varying vec3 vL;varying vec3 vA;
`;
Effect.ShadersStore.ultVertexShader = `precision highp float;attribute vec3 position;attribute vec3 normal;attribute vec2 uv;uniform mat4 world;uniform mat4 viewProjection;uniform vec3 eye;
varying vec2 vUV;varying vec3 vN;varying vec3 vE;varying vec3 vL;varying vec3 vA;void main(){vA=normalize(mat3(world)*vec3(0.,1.,0.));vec4 w=world*vec4(position,1.);vUV=uv;vN=normalize(mat3(world)*normal);vE=eye-w.xyz;vL=position;gl_Position=viewProjection*w;}`;
/** `k`: how far along (0 to 1), seconds, which look, strength. Colours come out premultiplied, so one pass can both darken and glow. */
Effect.ShadersStore.ultGroundFragmentShader = `${NOISE}
void main(){float u=vUV.x,v=vUV.y,t=k.y,m=k.z,a=0.;vec3 c=vec3(0.);
if(m<.5){ // painted: a ring that closes, ticks turning, a cross in the middle
 vec2 p=vec2(cos(u*6.2832),sin(u*6.2832))*v;float ring=smoothstep(.05,.0,abs(v-.95)),dash=step(.35,fract(u*12.+t*.25))*smoothstep(.03,.0,abs(v-.8)),shut=smoothstep(.045,.0,abs(v-mix(.95,.08,k.x)))*step(.001,k.x),x=(smoothstep(.02,.0,min(abs(p.x),abs(p.y)))*step(v,.22));
 float g=ring+dash*.7+shut*1.4+x+.10*(1.-v)+.12*step(v,.95);c=tint.rgb*g*(.8+.2*sin(t*18.));a=.25*step(v,.95);
}else if(m<1.5){ // crater: burnt earth, cracks that go on glowing
 vec2 p=vec2(cos(u*6.2832),sin(u*6.2832))*v*4.;float e=v+(.16*fb(p*2.)-.08),cr=smoothstep(.16,.0,cell(p*1.1))+smoothstep(.08,.0,cell(p*2.6))*.5,heat=(1.-k.x)*smoothstep(1.,.2,e);
 a=smoothstep(1.,.72,e)*.88*min(1.,(1.-k.x)*5.);c=(tint.rgb*cr*heat*1.9+vec3(1.,.75,.4)*pow(max(0.,1.-e*1.5),2.)*heat*heat*1.6)*(.85+.15*sin(t*7.+p.x*3.));c*=a>0.?1.:0.;
}else if(m<2.5){ // a burning strip: scorch, embers along the middle
 float d=abs(v-.5)*2.,e=d+.35*(fb(vec2(u*tint.a,v*3.)*1.7)-.5),hot=(1.-k.x);a=smoothstep(1.,.45,e)*.8*min(1.,hot*4.)*smoothstep(0.,.02,u)*smoothstep(1.,.96,u);
 c=tint.rgb*smoothstep(.55,.0,e)*hot*(.5+1.1*n(vec2(u*tint.a*2.-t*.4,v*6.+t*.3)))*a*1.6;
}else if(m<3.5){ // the ground torn open: black inside, fire below, bright lips
 float w=.34*(.55+.8*fb(vec2(u*tint.a*.5,2.)))*smoothstep(0.,.06,u)*smoothstep(1.,.9,u)*step(u,k.w*1.02),o=abs(v-.5+.16*(fb(vec2(u*tint.a*.7,7.))-.5)),in_=smoothstep(w,w-.05,o),lip=smoothstep(.13,.0,abs(o-w))*step(.02,w);
 float left=min(1.,(1.-k.x)*5.);a=(in_*.97+lip*.5+smoothstep(w+.2,w,o)*.25*step(.02,w))*left;c=(tint.rgb*(in_*smoothstep(w,0.,w-o)*1.2*n(vec2(u*tint.a,t*.8))+lip*.9)+vec3(1.,.6,.2)*in_*pow(n(vec2(u*tint.a*1.5+t*.2,v*9.-t*.9)),3.)*1.4)*left;
}else if(m<4.5){ // frost: feathers of ice from the middle out
 vec2 p=vec2(cos(u*6.2832),sin(u*6.2832))*v*9.;float e=v+.18*(fb(p*1.3)-.5),on=smoothstep(k.w,k.w-.12,e),fe=smoothstep(.22,.0,cell(p*1.4))+.6*smoothstep(.14,.0,cell(p*3.3)),left=min(1.,(1.-k.x)*4.);
 a=on*(.34+.3*fe)*left;c=(tint.rgb*(.28+.5*fe)*on+vec3(.9,1.,1.)*smoothstep(.1,.0,abs(e-k.w+.06))*step(k.w,.99)*1.5)*left;
}else if(m<5.5){ // rings that run outwards
 float r=fract(v*3.-t*.8),e=smoothstep(.0,.2,v)*smoothstep(1.,.85,v);a=0.;c=tint.rgb*(pow(r,5.)*.5+.07)*e*(1.-k.x)+tint.rgb*smoothstep(.03,.0,abs(v-.97))*(1.-k.x);
}else{ // a disc of light being swallowed
 float s=fb(vec2(u*9.+v*7.-t*1.6,v*5.+t*1.2)),e=smoothstep(.16,.3,v)*smoothstep(1.,.35,v);a=e*.5*k.w;c=mix(vec3(1.,.93,.8),tint.rgb,smoothstep(.2,.55,v))*pow(s,1.6)*e*2.6*k.w;
}
gl_FragColor=vec4(c*k.w*(m>2.5&&m<4.5?1./max(k.w,.001):1.),a);}`;
Effect.ShadersStore.ultTubeFragmentShader = `${NOISE}
void main(){vec3 e=normalize(vE-vA*dot(vE,vA));float f=abs(dot(normalize(vN),e)),t=k.y,u=vUV.x,v=vUV.y,w=abs(fract(u)*2.-1.),s=fb(vec2(w*6.,v*tint.a-t*k.z)),g=fb(vec2(w*13.+5.,v*tint.a*.35-t*k.z*.6)),ends=smoothstep(0.,.015,v)*smoothstep(1.,k.x,v);
// A white heart that wavers, a coloured body, and an edge that thins to nothing.
float body=f*f*(.45+.75*s),core=smoothstep(.8,1.12,f*(.8+.42*g));vec3 c=tint.rgb*body*.62+vec3(1.,.97,.92)*core*.75;gl_FragColor=vec4(c*ends*k.w,min(1.,(body*.5+core*.4)*ends*k.w));}`;
Effect.ShadersStore.ultShellFragmentShader = `${NOISE}
void main(){float f=1.-abs(dot(normalize(vN),normalize(vE))),t=k.y,m=k.z;vec2 p=vec2(atan(vL.x,vL.z)*3.,vL.y*6.);vec3 c;float a=0.;
if(m<.5){float r=pow(f,3.);c=tint.rgb*(r*1.3+.10+.22*pow(fb(p*1.6+vec2(t*.3,-t*.5)),2.)*f);a=.05+r*.25;}
else if(m<1.5){float e=smoothstep(.1,.0,cell(p*1.6))*(.35+.65*n(p*.7+t*.6)),r=pow(f,2.5);c=tint.rgb*(r+.05+e*.45);a=.06+r*.2;}
else{a=1.;c=mix(vec3(0.),mix(tint.rgb,vec3(1.,.9,.75),smoothstep(.75,1.,f)),smoothstep(.62,.95,f))*1.6;}
gl_FragColor=vec4(c*k.w,a*min(1.,k.w));}`;
Effect.ShadersStore.ultBoltVertexShader = `precision highp float;attribute vec3 position;attribute vec4 color;attribute vec2 uv;uniform mat4 viewProjection;varying vec4 vC;varying vec2 vUV;void main(){vC=color;vUV=uv;gl_Position=viewProjection*vec4(position,1.);}`;
Effect.ShadersStore.ultBoltFragmentShader = `precision highp float;varying vec4 vC;varying vec2 vUV;void main(){float d=1.-abs(vUV.x*2.-1.),core=smoothstep(.62,.9,d);gl_FragColor=vec4((vC.rgb*d*d*.75+vec3(core))*vC.a,0.);}`;

function energy(stage: Stage, name: string, frag: string, depth = 0): ShaderMaterial {
  const m = new ShaderMaterial(name, stage.scene, { vertex: 'ult', fragment: frag }, { attributes: ['position', 'normal', 'uv'], uniforms: ['world', 'viewProjection', 'eye', 'tint', 'k'], needAlphaBlending: true });
  m.backFaceCulling = false; m.disableDepthWrite = true; m.alphaMode = Constants.ALPHA_PREMULTIPLIED; m.zOffset = depth;
  m.setVector3('eye', Vector3.Zero()); m.setColor4('tint', new Color4(1, 1, 1, 1)); m.setVector4('k', new Vector4());
  return m;
}

/** One drawn piece: a mesh with a shader and the numbers it is told each frame. */
export class Piece {
  readonly mesh: Mesh;
  private readonly mat: ShaderMaterial;
  /** The material keeps these very objects, so every piece needs its own. */
  private readonly k = new Vector4(); private readonly tint = new Color4();
  busy = false;
  constructor(mesh: Mesh, mat: ShaderMaterial) { this.mesh = mesh; this.mat = mat; mesh.material = mat; mesh.isPickable = false; mesh.alwaysSelectAsActiveMesh = true; mesh.applyFog = false; mesh.setEnabled(false); }
  show(eye: Vector3, tint: Rgb, more: number, a: number, b: number, c: number, d: number): void {
    this.mat.setVector3('eye', eye); this.mat.setColor4('tint', this.tint.set(tint[0], tint[1], tint[2], more)); this.mat.setVector4('k', this.k.set(a, b, c, d));
    if (!this.mesh.isEnabled()) this.mesh.setEnabled(true);
  }
  free(): void { this.busy = false; this.mesh.setEnabled(false); }
  warm(): Promise<void> { return this.mat.forceCompilationAsync(this.mesh); }
}

/** A grid laid over the ground: `u` round or along, `v` out from the middle or across. */
const RU = 48, RV = 12;
export class Cloth extends Piece {
  private readonly pos = new Float32Array((RU + 1) * (RV + 1) * 3);
  constructor(stage: Stage, i: number) {
    const v = new VertexData(), uv: number[] = [], nor: number[] = [], idx: number[] = [];
    for (let b = 0; b <= RV; b++) for (let a = 0; a <= RU; a++) { uv.push(a / RU, b / RV); nor.push(0, 1, 0); if (a < RU && b < RV) { const o = b * (RU + 1) + a; idx.push(o, o + 1, o + RU + 1, o + 1, o + RU + 2, o + RU + 1); } }
    v.positions = new Float32Array(nor.length); v.normals = nor; v.uvs = uv; v.indices = idx;
    const mesh = new Mesh(`ultCloth${i}`, stage.scene); v.applyToMesh(mesh, true);
    super(mesh, energy(stage, `ultCloth${i}`, 'ultGround', -4));
    mesh.alphaIndex = 5;
  }
  private put(o: number, x: number, y: number, z: number): void { this.pos[o * 3] = x; this.pos[o * 3 + 1] = y; this.pos[o * 3 + 2] = z; }
  /** Round, over the ground or level at `y`. The mesh's own place is the middle. */
  disc(x: number, y: number, z: number, r: number, floor: ((x: number, y: number, z: number) => number) | null): void {
    for (let b = 0; b <= RV; b++) for (let a = 0; a <= RU; a++) {
      const t = (a / RU) * Math.PI * 2, q = (r * b) / RV, dx = Math.cos(t) * q, dz = Math.sin(t) * q;
      this.put(b * (RU + 1) + a, dx, a === RU ? this.pos[b * (RU + 1) * 3 + 1] : floor ? floor(x + dx, y + 1.5, z + dz) - y + 0.06 : 0, dz);
    }
    this.mesh.position.set(x, y, z); this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.pos);
  }
  strip(x: number, y: number, z: number, yaw: number, len: number, wide: number, floor: (x: number, y: number, z: number) => number): void {
    const sx = Math.sin(yaw), cz = Math.cos(yaw);
    let g = y;
    for (let a = 0; a <= RU; a++) {
      const d = (len * a) / RU;
      g = floor(x + sx * d, g + 1.5, z + cz * d);
      for (let b = 0; b <= RV; b++) { const w = wide * (b / RV - 0.5), dx = sx * d + cz * w, dz = cz * d - sx * w; this.put(b * (RU + 1) + a, dx, (b % 3 ? floor(x + dx, g + 1.2, z + dz) : g) - y + 0.06, dz); }
    }
    this.mesh.position.set(x, y, z); this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.pos);
  }
}
export function tube(stage: Stage, i: number): Piece {
  const mesh = CreateCylinder(`ultTube${i}`, { height: 1, diameter: 1, tessellation: 28, cap: Mesh.NO_CAP }, stage.scene);
  mesh.bakeTransformIntoVertices(Matrix.Translation(0, 0.5, 0));
  mesh.alphaIndex = 7;
  return new Piece(mesh, energy(stage, `ultTube${i}`, 'ultTube'));
}
export function shell(stage: Stage, i: number): Piece {
  const mesh = CreateSphere(`ultShell${i}`, { diameter: 2, segments: 20 }, stage.scene);
  mesh.alphaIndex = 6;
  return new Piece(mesh, energy(stage, `ultShell${i}`, 'ultShell'));
}

/** Straight and crooked lines of light, one mesh, laid afresh every frame. */
const BOLTS = 700;
export class Bolts {
  private readonly mesh: Mesh;
  private readonly mat: ShaderMaterial;
  private readonly pos = new Float32Array(BOLTS * 12);
  private readonly col = new Float32Array(BOLTS * 16);
  private n = 0; private last = 0;
  readonly eye = new Vector3();
  constructor(stage: Stage) {
    const v = new VertexData(), uv: number[] = [], idx: number[] = [];
    for (let i = 0; i < BOLTS; i++) { uv.push(0, 0, 1, 0, 1, 1, 0, 1); const o = i * 4; idx.push(o, o + 1, o + 2, o, o + 2, o + 3); }
    v.positions = this.pos; v.colors = this.col; v.uvs = uv; v.indices = idx;
    this.mesh = new Mesh('ultBolts', stage.scene); v.applyToMesh(this.mesh, true);
    const m = this.mat = new ShaderMaterial('ultBolts', stage.scene, { vertex: 'ultBolt', fragment: 'ultBolt' }, { attributes: ['position', 'color', 'uv'], uniforms: ['viewProjection'], needAlphaBlending: true });
    m.backFaceCulling = false; m.disableDepthWrite = true; m.alphaMode = Constants.ALPHA_PREMULTIPLIED;
    this.mesh.material = m; this.mesh.isPickable = false; this.mesh.alwaysSelectAsActiveMesh = true; this.mesh.alphaIndex = 8; this.mesh.setEnabled(false);
  }
  warm(): Promise<void> { return this.mat.forceCompilationAsync(this.mesh); }
  line(ax: number, ay: number, az: number, bx: number, by: number, bz: number, wide: number, c: Rgb, bright: number): void {
    if (this.n >= BOLTS) return;
    // Across the line and across the view, so it always shows its broad side; never thinner than it takes to be seen from afar.
    const { eye, pos: p, col } = this, dx = bx - ax, dy = by - ay, dz = bz - az, ex = eye.x - ax, ey = eye.y - ay, ez = eye.z - az;
    let sx = dy * ez - dz * ey, sy = dz * ex - dx * ez, sz = dx * ey - dy * ex;
    const l = Math.hypot(sx, sy, sz) || 1, w = Math.max(wide, Math.hypot(ex, ey, ez) * 0.0022) / 2 / l;
    sx *= w; sy *= w; sz *= w;
    const o = this.n * 12, q = this.n++ * 16;
    p[o] = ax - sx; p[o + 1] = ay - sy; p[o + 2] = az - sz; p[o + 3] = ax + sx; p[o + 4] = ay + sy; p[o + 5] = az + sz;
    p[o + 6] = bx + sx; p[o + 7] = by + sy; p[o + 8] = bz + sz; p[o + 9] = bx - sx; p[o + 10] = by - sy; p[o + 11] = bz - sz;
    for (let i = 0; i < 4; i++) { col[q + i * 4] = c[0]; col[q + i * 4 + 1] = c[1]; col[q + i * 4 + 2] = c[2]; col[q + i * 4 + 3] = bright; }
  }
  /** Lightning: `wild` is how far it strays, as a share of its length. */
  jag(ax: number, ay: number, az: number, bx: number, by: number, bz: number, wild: number, wide: number, c: Rgb, bright: number, steps = 7): void {
    const s = Math.hypot(bx - ax, by - ay, bz - az) * wild;
    let x = ax, y = ay, z = az;
    for (let i = 1; i <= steps; i++) {
      const u = i / steps, e = i === steps ? 0 : s, nx = ax + (bx - ax) * u + (Math.random() - 0.5) * e, ny = ay + (by - ay) * u + (Math.random() - 0.5) * e, nz = az + (bz - az) * u + (Math.random() - 0.5) * e;
      this.line(x, y, z, nx, ny, nz, wide, c, bright);
      if (i < steps && Math.random() < 0.22) this.line(nx, ny, nz, nx + (Math.random() - 0.5) * s * 2, ny + (Math.random() - 0.5) * s * 2, nz + (Math.random() - 0.5) * s * 2, wide * 0.6, c, bright * 0.6);
      x = nx; y = ny; z = nz;
    }
  }
  flush(): void {
    if (!this.n && !this.last) { if (this.mesh.isEnabled()) this.mesh.setEnabled(false); return; }
    if (this.last > this.n) this.pos.fill(0, this.n * 12, this.last * 12);
    this.last = this.n; this.n = 0;
    this.mesh.setEnabled(true);
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.pos); this.mesh.updateVerticesData(VertexBuffer.ColorKind, this.col);
  }
}
