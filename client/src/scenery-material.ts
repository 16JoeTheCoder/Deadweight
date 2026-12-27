// The one material all scenery shares: every surface is a layer of two texture arrays, so a whole piece of a town is a single draw.
// Colour, wear, dirt, bevels, light from lamps, haze and the sky itself are worked out in the shader from a few numbers per corner.
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Constants } from '@babylonjs/core/Engines/constants';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { movingLights } from './moving-lights';
import type { Textures } from './scenery-textures';

/** Layers, in the order of the files in `SURFACES`. */
export const L = { plaster: 0, paint: 1, bricky: 2, mud: 3, concrete: 4, stained: 5, sand: 6, dirt: 7, asphalt: 8, rusty: 9, sheet: 10, planks: 11, cliff: 12, rock: 13, cloth: 14, debris: 15, brick: 16, cracked: 17 } as const;
export const SURFACES = Object.keys(L);
/** Metres one repeat of each layer covers. */
export const SPAN = [3.2, 2.6, 1.9, 2.4, 3.2, 3.4, 4.2, 2.8, 3.2, 1.7, 1.9, 1.9, 7, 5, 0.55, 2.6, 2.3, 1.7];
/** The colour a layer has by nature, for where it shows through another. */
const NATURE = [[153, 126, 89], [187, 174, 154], [147, 122, 100], [130, 101, 70], [141, 133, 111], [137, 131, 119], [186, 160, 122], [149, 115, 78], [84, 83, 80], [128, 84, 50], [120, 118, 116], [95, 74, 56], [150, 106, 70], [130, 104, 80], [130, 122, 104], [146, 133, 120], [130, 84, 58], [176, 143, 110]];
/** What a corner belongs to. Leaf and cloth sway by the alpha of their colour; glow shines at night; far is painted, with its own share of haze. The land of
 * the open road may carry one cover more, as strong as the corner's `blend`; water knows its depth by its first edge. */
export const Kind = { wall: 0, ground: 1, leaf: 2, glow: 3, glass: 4, rock: 5, gloss: 6, far: 7, plain: 8, land: 9, snow: 10, crops: 11, salt: 12, dunes: 13, ash: 14, wet: 15, needles: 16, strata: 17, water: 30 } as const;

type V3 = [number, number, number];
/** Everything the air is made of at a moment: written by the stage, read by every material here. */
export const air = {
  haze: [0.86, 0.72, 0.54] as V3, zenith: [0.36, 0.53, 0.74] as V3, glow: [0.5, 0.4, 0.25] as V3, sun: [0.62, 0.5, -0.6] as V3, dust: [0.8, 0.66, 0.47] as V3, road: [0.42, 0.385, 0.34] as V3,
  lamp: [0, 0, 0] as V3, cool: [0, 0, 0] as V3, density: 0.005, clouds: 0.5, night: 0, shade: 1, time: 0, wind: 1,
  /** Corner and one over the size of the box the light in the air is known for, and of the map of roads and stains. */
  at: [0, 0, 0] as V3, size: [1, 1, 1] as V3, map: [0, 0, 1] as V3,
  /** Metres the open road's frame has moved, so that patterns stay where they are; 1 where the ground is not at height 0. */
  moved: [0, 0] as [number, number], hills: 0,
};

/** Haze and sky in one place, so that the end of the world always melts into the sky behind it. */
const SKY = `
vec3 skyAt(vec3 d){float s=max(dot(d,uSun),0.),h=max(d.y,0.);vec3 c=mix(uHaze.rgb,uZenith.rgb,1.-exp(-h*3.4));return c+uGlow.rgb*(pow(s,5.)*.3*exp(-h*1.5)+pow(s,40.)*.35);}
vec3 hazed(vec3 c,vec3 p,float share){vec3 v=p-vEyePosition.xyz;float far=length(v);vec3 d=v/max(far,.001);float k=uHaze.w*mix(1.,.55,clamp((p.y+vEyePosition.y)*.02,0.,1.));float f=max(share,1.-exp(-pow(far*k,1.35)));return mix(c,skyAt(normalize(vec3(d.x,max(d.y,0.)*.5,d.z))),f);}
`;
const AIR = `
uniform highp sampler3D airMap;
vec4 airAt(vec3 p,vec3 n){return texture(airMap,(p+n*.6-uAt.xyz)*uSize.xyz);}
`;
/** Set by hand on the effect: these stand outside the block of the material. */
const DECLARE = 'uniform vec4 uHaze;uniform vec4 uZenith;uniform vec4 uGlow;uniform vec3 uSun;uniform vec4 uAt;uniform vec4 uSize;uniform vec4 uLamp;uniform vec4 uCool;uniform vec4 uMap;uniform vec3 uRoad;uniform vec3 uDust;uniform vec4 uTime;';
const DECLARE_ML = `
uniform vec4 uMLPos[8];uniform vec4 uMLDir[8];uniform vec4 uMLCol[8];uniform int uMLCount;
#ifdef SCENERYSLIM
#define ML_MAX 4
#else
#define ML_MAX 8
#endif
`;
const MOVING_LIGHTS = `for(int mlI=0;mlI<ML_MAX;mlI++){if(mlI>=uMLCount)break;vec4 mlP=uMLPos[mlI];vec3 mlTo=mlP.xyz-vPositionW;float mlD2=dot(mlTo,mlTo);float mlU2=mlD2*mlP.w*mlP.w;if(mlU2>=1.)continue;vec3 mlL=mlTo*inversesqrt(max(mlD2,1e-4));float mlAtt=1.-mlU2;mlAtt*=mlAtt;vec4 mlD=uMLDir[mlI],mlC=uMLCol[mlI];float mlCone=1.;if(mlD.w>-1.){float mlCos=dot(-mlL,mlD.xyz);if(mlCos<=mlD.w)continue;mlCone=smoothstep(mlD.w,min(.999,mlD.w+max(mlC.w,.02)),mlCos);}diffuseBase+=mlC.rgb*(mlAtt*mlCone*clamp((dot(normalW,mlL)+.32)/1.32,0.,1.));}`;
/** Under cover the sky no longer lights a surface, and the sun does not reach it where no shadow is drawn. */
const LIT = {
  '!info=computeHemisphericLighting\\((.*?)\\);': 'info=computeHemisphericLighting($1);info.diffuse*=airSky;',
  '!info=computeDirectionalLighting\\((.*?)\\);': 'info=computeDirectionalLighting($1);info.diffuse*=airSun;info.specular*=airSun;',
  '!aggShadow=aggShadow/numLights;': `aggShadow=aggShadow/numLights;diffuseBase+=uLamp.rgb*airHere.b*airHere.b*1.5+uCool.rgb*airHere.a*airHere.a*1.5;${MOVING_LIGHTS}`,
};
const SAMPLE_AIR = 'vec4 airHere=airAt(vPositionW,normalW);float airOpen=mix(.55,1.,airHere.r)*mix(.7,1.,airHere.g);vec3 airSky=vec3(airOpen);float airSun=mix(smoothstep(.25,.7,airHere.g),1.,uSize.w);';

const WORLD = `
int kind=int(vSurf.z*255.+.5),fx=kind-9;bool open=fx>=0&&fx<20;if(open)kind=1;
float la=floor(vSurf.x*255.+.5),lb=floor(vSurf.y*255.+.5);
vec3 P=vPositionW,N0=normalW,tint=vColor.rgb;
vec3 px=dFdx(P),py=dFdy(P),r1=cross(py,N0),r2=cross(N0,px);float det=dot(px,r1);float inv=sign(det)/max(abs(det),1e-12);
#define GRAD(s) ((dFdx(s)*r1+dFdy(s)*r2)*inv)
vec3 U=GRAD(vTuv.x),V=GRAD(vTuv.y);U/=max(length(U),1e-6);V/=max(length(V),1e-6);
// Turned off the grid of the town, or straight edges in the noise would line up with its walls.
vec2 Q=P.xz+uTime.zw;vec2 W1=mat2(.857,.515,-.515,.857)*(Q+P.y*vec2(.73,.41)),W2=mat2(.622,-.783,.783,.622)*(Q+P.y*vec2(.61,-.83));
vec4 n1=texture(noiseMap,W1*.041),n2=texture(noiseMap,W2*.29);
vec3 col=tint;vec3 nm=vec3(0.,0.,.62);vec3 glowing=vec3(0.);float cut=1.,gl2=0.;
if(kind==1){
  vec4 s=vec4(0.);float o=abs(vEdge.x);
  // The open road knows itself: metres from its middle and along it, gravel and rock. No picture could be sharp for thirty kilometres.
  if(open){s.r=clamp(.5+(4.4-o)*.9,0.,1.);s.b=smoothstep(.42,.12,abs(abs(o-2.15)-.78))*step(o,4.6)*(.25+.35*n1.r);s.g=smoothstep(.62,.9,n2.r*.6+n1.g*.4)*step(o,4.4)*.55;}
  else s=texture(splatMap,(P.xz-uMap.xy)*uMap.z);
  float wb=smoothstep(.44,.6,n1.b*.62+n2.b*.38);
  float road=smoothstep(.38,.62,s.r+(n2.a-.5)*.7*(1.-abs(s.r*2.-1.)));
  road*=1.-smoothstep(.55,.7,n1.a*.7+n2.r*.3+(1.-s.r)*.2)*.85*uMap.w;
  vec2 g=vTuv;
  vec3 a=texture(surfMap,vec3(g,la)).rgb*2.318,b=texture(surfMap,vec3(g*1.5,lb)).rgb*2.318;
  a=mix(vec3(1.),mix(a,texture(surfMap,vec3(g.yx*.27+.37,la)).rgb*2.318,.45),.72);
  vec3 na=texture(bumpMap,vec3(g,la)).rgb,nb=texture(bumpMap,vec3(g*1.5,lb)).rgb;
  float dry=smoothstep(.3,.7,n1.r);
  col=mix(tint*a*mix(.93,1.07,n1.g),tint*vec3(.84,.8,.76)*b,wb);
  nm=mix(na,nb,wb);
  if(road>.01){vec3 c=texture(surfMap,vec3(Q*.31,8.)).rgb*2.318,c2=texture(surfMap,vec3(Q.yx*.083+.2,8.)).rgb*2.318;vec3 nr=texture(bumpMap,vec3(Q*.31,8.)).rgb;
    c=mix(vec3(1.),mix(vec3(dot(c,vec3(.333))),c,.35),.8);c2=vec3(dot(c2,vec3(.333)));
    vec3 rc=uRoad*c*mix(vec3(1.),c2,.6)*mix(.85,1.15,n1.b);rc=mix(rc,uDust*.8,smoothstep(.35,.7,n2.b*.5+n1.r*.5)*.5*uMap.w+.3*uMap.w);
    if(open){float w=fwidth(vEdge.x),d=fwidth(vEdge.y),worn=smoothstep(.75,.35,n2.g*.55+n1.b*.45),q=abs(fract(vEdge.y/8.)-.5)*8.;
      float dash=smoothstep(.075+w,.075-w*.3,o)*smoothstep(1.5+d,1.5-d,q),side=smoothstep(.06+w,.06-w*.3,abs(o-3.95));
      rc=mix(rc,vec3(.74,.7,.6)*mix(.8,1.1,c.r),max(dash,side*.8)*worn*clamp(.1/max(w,.001),0.,1.));}
    col=mix(col,rc,road);nm=mix(nm,nr,road);}
  if(open){float g=max(vEdge.z*smoothstep(.2,.65,n2.b*.5+n1.a*.5+vEdge.z*.3),smoothstep(3.9,4.8,o)*smoothstep(8.6,6.2,o)*.85)*(1.-road),k=max(vEdge.w,smoothstep(.87,.74,N0.y+(n2.g-.5)*.12))*(1.-road);
    if(g>.01){vec3 e=texture(surfMap,vec3(vTuv*1.6,15.)).rgb*2.318;col=mix(col,mix(tint,vec3(.5,.45,.38),.6)*e,g);nm=mix(nm,texture(bumpMap,vec3(vTuv*1.6,15.)).rgb,g);}
    if(k>.01){
      // On a steep face the pattern runs along it and up, or it would be drawn out into threads.
      float up=smoothstep(.86,.7,N0.y);vec2 fc=vec2(abs(N0.x)>abs(N0.z)?Q.y:Q.x,P.y)*.2;
      vec2 rk1=vTuv*.8+P.y*.07,rk2=mat2(.8,-.6,.6,.8)*vTuv*.23+vec2(.37,.19)+P.y*.025;if(up>.5){rk1=fc*1.1;rk2=fc*.31+.37;}
      float rf=smoothstep(45.,220.,length(vEyePosition.xyz-P));vec3 e1=texture(surfMap,vec3(rk1,13.)).rgb*2.318,e2=texture(surfMap,vec3(rk2,up>.5?12.:13.)).rgb*2.318,e=mix(mix(e1,e2,.42),mix(e2,vec3(1.),.55),rf);float band=texture(noiseMap,vec2(P.y*.085+n1.r*.12,.4)).b;
      vec3 rc2=tint*vec3(.92,.84,.78)*e*mix(.78,1.18,band);
      // Beds of red and cream, with a dark line where one ends.
      if(fx==8){float y1=P.y*.21+n1.r*.55+n1.g*.25,bed=texture(noiseMap,vec2(floor(y1)*.137+.05,.7)).g,j=abs(fract(y1)-.5)*2.;rc2=mix(rc2,tint*e*mix(vec3(.72,.55,.47),vec3(1.32,1.24,1.1),bed)*mix(1.,.62,smoothstep(.86,.99,j)),vSurf.w);}
      col=mix(col,rc2,k);nm=mix(nm,mix(texture(bumpMap,vec3(rk1,13.)).rgb,texture(bumpMap,vec3(rk2,13.)).rgb,.42),k*(1.-rf*.7));}
    if(fx>0&&vSurf.w>.004){float a=vSurf.w,off=smoothstep(4.1,5.4,o+(n2.g-.5)*.9);
      if(fx==1){float lies=smoothstep(.62,.84,N0.y+(n2.g-.5)*.22),blown=smoothstep(2.6,4.5,o+(n1.g-.5)*3.+(n2.b-.5)*1.6)+smoothstep(.75,.1,abs(o))*smoothstep(.45,.7,n1.b)*.7,c=clamp(a*1.15*lies*mix(1.,min(blown,1.),step(o,5.2)),0.,1.);
        col=mix(col,vec3(.8,.85,.93)*mix(.9,1.05,n1.r)*mix(.93,1.04,n2.b),c);nm=mix(nm,vec3(.5+(n2.r-.5)*.12,.5+(n2.g-.5)*.12,.86),c*.85);}
      else if(fx==2){float w=fwidth(o),q=abs(fract(o/.95)-.5)*2.,see=clamp(.22/max(w,.001),0.,1.),lane=smoothstep(.9+w,.5,abs(mod(o,15.)-7.5));col*=mix(1.,mix(.86,mix(.55,1.12,smoothstep(.2,.8,q)),see)*mix(1.,.72,lane),a*off);}
      else if(fx==3){vec2 c=Q*.52+(n1.rg-.5)*.6,ci=floor(c),cf=fract(c);float d1=9.,d2=9.;for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 g=vec2(i,j),h=fract(sin(vec2(dot(ci+g,vec2(127.1,311.7)),dot(ci+g,vec2(269.5,183.3))))*43758.5);float d=length(g+h-cf);if(d<d1){d2=d1;d1=d;}else d2=min(d2,d);}
        float w=fwidth(d2-d1),rim=smoothstep(.12+w,.02,d2-d1)*clamp(.09/max(w,.001),0.,1.);vec3 pan=mix(vec3(.74,.72,.69),vec3(.95,.945,.93),n1.g)*mix(.93,1.03,n2.b);
        col=mix(col,mix(pan,vec3(1.04),rim*.5),a*off);nm=mix(nm,vec3(.5,.5,.85+rim*.1),a*off*.8);col*=1.-.3*smoothstep(.05,.0,d2-d1)*rim*a*off;
        // Far off the hot air shows the sky on the ground.
        float far=length(vEyePosition.xyz-P),m=a*off*(1.-uZenith.w)*smoothstep(.992,.998,N0.y)*smoothstep(70.,170.,far)*smoothstep(.035,.016,abs(viewDirectionW.y))*smoothstep(.3,.62,n1.b*.75+.25*sin(Q.y*.09+uTime.x*2.3+n1.r*6.));glowing=skyAt(normalize(vec3(-viewDirectionW.x,.07+.02*sin(uTime.x*5.+Q.x*.4),-viewDirectionW.z)))*m*.9;col*=1.-m*.85;}
      else if(fx==4){float r=sin((Q.x*.55+Q.y+n1.r*5.+n1.g*3.)*7.),near=1.-smoothstep(14.,55.,length(vEyePosition.xyz-P));col*=1.+r*.055*near*a*off;nm.xy+=vec2(.3,.55)*r*.12*near*a*off;
        float over=smoothstep(.56,.72,n1.b*.5+n2.r*.22+smoothstep(1.2,5.2,o)*.42-.06)*a*step(o,6.);col=mix(col,tint*mix(.95,1.05,n2.b),over);nm=mix(nm,vec3(.5,.5,.8),over*.7);}
      else if(fx==5){float c=smoothstep(.2,.55,n1.g*.6+n2.b*.4+a*.18);col=mix(col,mix(vec3(.15,.135,.125),vec3(.46,.44,.42),smoothstep(.45,.8,n2.a*.6+n1.r*.4))*mix(.75,1.2,n2.g),a*off*c*.85);glowing=vec3(1.,.3,.05)*smoothstep(.9,.99,n2.r)*smoothstep(.55,.8,n1.a)*(.6+.4*sin(uTime.x*1.7+Q.x))*a*off*(.12+.9*uZenith.w);}
      else if(fx==6){col*=1.-.52*a*off;gl2=a*off;}
      else if(fx==7){col=mix(col,mix(vec3(.3,.19,.11),vec3(.2,.27,.1),smoothstep(.45,.75,n1.b*.7+n2.g*.3))*mix(.7,1.25,n2.b),a*off*.85);}}
    // Slow changes of colour over hundreds of metres.
    float vast=texture(noiseMap,Q*.0021).b,vast2=texture(noiseMap,Q.yx*.0067+.3).g;col*=mix(vec3(.9,.86,.84),vec3(1.1,1.06,.98),vast*.6+vast2*.4);}
  if(s.b>.02&&open)col*=1.-s.b*.5;else if(s.b>.02){vec2 e=vec2(.0,.09);float gx=texture(splatMap,(P.xz+e.yx-uMap.xy)*uMap.z).b-s.b,gz=texture(splatMap,(P.xz+e.xy-uMap.xy)*uMap.z).b-s.b;
    float tread=.5+.5*sin((P.x+P.z)*21.);nm.xy+=vec2(gx,-gz)*1.2*(1.-road*.8);col*=1.-s.b*mix(.2+.1*tread,.42,road);}
  col*=1.-.62*s.g*(.6+.4*n2.g);
  vec2 w=(n1.rg-.5)*.55+(n2.rg-.5)*.28;normalW=normalize(normalW+vec3(w.x,0.,w.y)*(1.-road*.7));
  cut=mix(.72,1.06,nm.b)*vColor.a;gloss=mix(8.,24.,road)+30.*gl2;shine=vec3(.05+.1*road*s.g+.3*gl2);
}else if(kind==30){
  // Shallow, brown and still: mostly the sky, broken by two slow ripples, clear where it runs out.
  vec4 r1=texture(noiseMap,Q*.055+uTime.x*vec2(.004,.007)),r2=texture(noiseMap,Q.yx*.21-uTime.x*vec2(.011,.006));float far=length(vEyePosition.xyz-P),calm=1./(1.+far*.012);
  vec3 wn=normalize(vec3((r1.r-.5)*.1+(r2.g-.5)*.12*calm,1.,(r1.g-.5)*.1+(r2.r-.5)*.12*calm)),rf=reflect(-viewDirectionW,wn);float f=.05+.95*pow(1.-max(dot(viewDirectionW,wn),0.),4.),deep=smoothstep(.02,.55,vEdge.x),edge=smoothstep(.09,.0,vEdge.x);
  col=tint*mix(1.35,.62,deep)*mix(.85,1.1,r1.b)*(1.-f)+vec3(.12)*edge;glowing=skyAt(vec3(rf.x,abs(rf.y),rf.z))*f*mix(.62,.95,deep)*mix(.82,1.08,smoothstep(.3,.7,r1.a));normalW=wn;gloss=120.;shine=vec3(.5);
}else if(kind==7){col=tint*mix(.86,1.14,n1.b);}
else if(kind==3){float dim=vSurf.w>.5?.12:.6;col=tint*dim;glowing=tint*mix(.04,vSurf.w>.5?.8:1.25,uZenith.w);if(vSurf.w>.5)glowing*=.55+.6*n2.b;}
else if(kind==4){float f=pow(1.-max(dot(viewDirectionW,normalW),0.),3.);vec3 r=reflect(-viewDirectionW,normalize(normalW+vec3(n1.r-.5,n2.r-.5,n1.g-.5)*.12));
  glowing=skyAt(vec3(r.x,abs(r.y),r.z))*(.12+.6*f)*mix(.35,1.,airHere.g);col=mix(tint,uDust*.5,smoothstep(.45,.8,n2.b)*.4);shine=vec3(.7);gloss=90.;}
else{
  vec3 ca=mix(vec3(1.),texture(surfMap,vec3(vTuv,la)).rgb*2.318,BITE[int(la)]);
  vec3 na=texture(bumpMap,vec3(vTuv,la)).rgb;if(la==17.||la<1.5)na=mix(vec3(.5,.5,.8),na,.45);nm=na;
  col=tint*ca*mix(.9,1.1,n1.b);
  float upright=1.-abs(N0.y);
  if(vSurf.w>.004){float w=smoothstep(0.,.09,vSurf.w+(n1.r*.55+n2.r*.45)*1.5-1.22+(.5-na.b)*.12);
    if(w>.01){vec3 cb=texture(surfMap,vec3(vTuv,lb)).rgb*2.318,nb=texture(bumpMap,vec3(vTuv,lb)).rgb;col=mix(col,mix(NATURE[int(lb)],tint,.25)*cb,w);nm=mix(nm,nb,w);col*=1.-.35*w*(1.-w)*4.*.5;}}
  if(kind==5){float band=texture(noiseMap,vec2(P.y*.105+n1.r*.09,.31+la*.1)).b;col*=mix(.74,1.24,band);col=mix(col,uDust,smoothstep(.55,.95,N0.y)*.55*smoothstep(.25,.6,n2.b));}
  if(kind==0||kind==5||kind==6){
    float up=vEdge.w;
    float foot=(1.-smoothstep(0.,1.35,mix(P.y,vEdge.w,uAt.w)+(n2.g-.5)*1.3))*upright*.6;
    float run=smoothstep(.5,.78,texture(noiseMap,vec2((Q.x+Q.y)*.55,P.y*.03+n1.g*.1)).g)*upright*(up<90.?exp(-up*.45):.18);
    float top=smoothstep(.6,.95,N0.y)*smoothstep(.3,.75,n2.b*.6+n1.a*.4)*.6;
    float dirty=vColor.a;
    col=mix(col,uDust*mix(.62,.95,n2.a),clamp(foot+top,0.,.8)*dirty);
    col*=1.-run*.5*dirty;
  }
  // Floors and squares: what the roads carry goes over them too, and big slabs are poured in fields.
  if(kind==0&&N0.y>.9&&P.y<.7&&P.y>-.5){vec4 s=texture(splatMap,(P.xz-uMap.xy)*uMap.z);col*=(1.-.62*s.g*(.6+.4*n2.g))*(1.-s.b*.38)*mix(.74,1.12,smoothstep(.2,.8,n1.g*.6+n2.b*.4));
    if(la==17.){vec2 q=abs(fract(P.xz*.25+.125)-.5)*4.,px2=fwidth(P.xz);float j=max(smoothstep(.03+px2.x,.0,2.-q.x),smoothstep(.03+px2.y,.0,2.-q.y));col*=1.-.5*j*clamp(.12/max(px2.x+px2.y,.001),0.,1.);}}
  if(kind!=2){
    float d=min(min(vEdge.x,vEdge.y),min(vEdge.z,vEdge.w));
    if(d<.2){float px1=length(vec2(dFdx(d),dFdy(d)))+1e-5,see=clamp(.035/px1,0.,1.);
      float worn=(1.-smoothstep(.0,.03+.07*n2.r,d+(n2.a-.5)*.05))*see;
      vec3 out1=-GRAD(d);out1/=max(length(out1),1e-6);
      normalW=normalize(normalW+out1*clamp(1.-d/.032,0.,1.)*.75*see);
      col=mix(col,kind==6?mix(vec3(.32,.2,.13),col,.35):min(col*1.28+.035,vec3(1.)),worn*.75);}
  }
  cut=mix(.58,1.1,nm.b);
  if(kind==6){gloss=42.;shine=vec3(.42)*(1.-smoothstep(.3,.9,vSurf.w+n1.r*.3));}
  else if(la==9.||la==10.){gloss=26.;shine=vec3(.24);}
  else{gloss=12.;shine=vec3(.05);}
}
#ifndef SCENERYSLIM
vec2 t=(nm.xy-.5)*2.;
if(kind<3||kind==5||kind==6||kind==8){float flat1=clamp(1.3-length(vEyePosition.xyz-P)*.011,.25,1.);if(kind!=7)normalW=normalize(normalW+(U*t.x-V*t.y)*(kind==6?.45:kind==1?.5:1.05)*flat1);}
#endif
if(kind==2&&dot(normalW,viewDirectionW)<0.)normalW=-normalW;
baseColor.rgb=col*cut;
`;

type Mode = 'world' | 'body' | 'sky' | 'spark';
class AirPlugin extends MaterialPluginBase {
  private readonly tex: Textures;
  private readonly mode: Mode;
  slim = false;
  constructor(m: StandardMaterial, tex: Textures, mode: Mode) {
    super(m, 'Scenery', 220, { SCENERYSLIM: false }, false);
    // Registered by hand once `mode` is known: that is when the places for code are looked up.
    this.tex = tex; this.mode = mode;
    this._pluginManager._addPlugin(this); this._enable(true);
  }
  override getClassName(): string { return `Scenery${this.mode}`; }
  override prepareDefines(d: MaterialDefines): void { d.SCENERYSLIM = this.slim; }
  override getSamplers(s: string[]): void { s.push('airMap'); if (this.mode !== 'body') s.push('noiseMap'); if (this.mode === 'world') s.push('surfMap', 'bumpMap', 'splatMap'); }
  override getAttributes(a: string[]): void { if (this.mode === 'world' || this.mode === 'spark') a.push('surf', 'tuv'); if (this.mode === 'world') a.push('edge'); }
  override getActiveTextures(l: BaseTexture[]): void { const t = this.tex; l.push(t.air, t.noise); }
  override getUniforms() {
    const names = ['uHaze', 'uZenith', 'uGlow', 'uSun', 'uAt', 'uSize', 'uLamp', 'uCool', 'uMap', 'uRoad', 'uDust', 'uTime'];
    if (this.mode === 'world' || this.mode === 'body') names.push('uMLPos', 'uMLDir', 'uMLCol', 'uMLCount');
    return { externalUniforms: names };
  }
  override bindForSubMesh(_u: unknown, _s: Scene, _e: unknown, sub: SubMesh): void {
    const e = sub.effect, t = this.tex; if (!e) return;
    const four = (n: string, v: V3, w: number) => { e.setFloat4(n, v[0], v[1], v[2], w); };
    four('uHaze', air.haze, air.density); four('uZenith', air.zenith, air.night); four('uGlow', air.glow, air.clouds); e.setFloat3('uSun', air.sun[0], air.sun[1], air.sun[2]);
    four('uAt', air.at, air.hills); four('uSize', air.size, air.shade); four('uLamp', air.lamp, 0); four('uCool', air.cool, 0); e.setFloat4('uTime', air.time, air.wind, air.moved[0], air.moved[1]);
    e.setTexture('airMap', t.air);
    if (this.mode === 'world' || this.mode === 'body') {
      e.setInt('uMLCount', movingLights.count);
      if (movingLights.count > 0) {
        e.setArray4('uMLPos', movingLights.posRad as unknown as number[]);
        e.setArray4('uMLDir', movingLights.dirCone as unknown as number[]);
        e.setArray4('uMLCol', movingLights.colPow as unknown as number[]);
      }
    }
    if (this.mode !== 'body') { e.setTexture('noiseMap', t.noise); e.setFloat3('uDust', air.dust[0], air.dust[1], air.dust[2]); }
    if (this.mode === 'world') { four('uMap', air.map, air.wind); e.setFloat3('uRoad', air.road[0], air.road[1], air.road[2]); e.setTexture('surfMap', t.colour); e.setTexture('bumpMap', t.bump); e.setTexture('splatMap', t.splat); }
  }
  override getCustomCode(shader: string): { [k: string]: string } | null {
    if (shader === 'vertex') {
      if (this.mode === 'world') return {
        CUSTOM_VERTEX_DEFINITIONS: 'uniform vec4 uTime;attribute vec4 surf;attribute vec4 edge;attribute vec2 tuv;varying vec4 vSurf;varying vec4 vEdge;varying vec2 vTuv;',
        CUSTOM_VERTEX_UPDATE_WORLDPOS: 'vSurf=surf;vEdge=edge;vTuv=tuv;if(int(surf.z*255.+.5)==2){float g=uTime.x*1.6+worldPos.x*.45+worldPos.z*.6;worldPos.xyz+=vec3(sin(g)+.4*sin(g*2.7),.25*sin(g*1.3),cos(g*.8))*color.a*.09*uTime.y;}',
      };
      // Sparks are single points that turn to the eye: a halo, a flame, a puff of smoke or a mote that wraps round the camera.
      if (this.mode === 'spark') return {
        CUSTOM_VERTEX_DEFINITIONS: 'uniform vec4 uTime;attribute vec4 surf;attribute vec2 tuv;varying vec4 vSurf;varying vec2 vTuv;varying float vFade;',
        CUSTOM_VERTEX_UPDATE_WORLDPOS: `vSurf=surf;vTuv=tuv;vFade=1.;int k=int(surf.x*255.+.5);float big=surf.y*surf.y*36.,seed=surf.z*6.283,T=uTime.x;vec3 eye=vEyePosition.xyz;vec2 q=tuv;
vec3 right=vec3(view[0][0],view[1][0],view[2][0]),up=vec3(view[0][1],view[1][1],view[2][1]);
if(k==2){big*=.85+.15*sin(T*9.+seed);up=vec3(0.,1.,0.);worldPos.x+=q.y*.1*sin(T*7.+seed*3.);}
if(k==3){float a=fract(T*(.05+.03*surf.z)+surf.w);worldPos.xyz+=vec3(uTime.y*a*a*7.,a*9.,a*a*2.);big*=.4+a*1.6;vFade=(1.-a)*smoothstep(0.,.12,a);}
if(k==4){vec3 b=vec3(26.,9.,26.);worldPos.xyz+=vec3(T*uTime.y*(1.1+surf.z),sin(T*.5+seed)*.6,T*uTime.y*(.35+surf.w*.5));worldPos.xyz=mod(worldPos.xyz-eye+b*.5,b)-b*.5+eye;float d=length(worldPos.xyz-eye);vFade=smoothstep(.6,2.5,d)*(1.-smoothstep(8.,12.5,d));}
if(k==5){vec3 b=vec3(70.,5.,70.);worldPos.xyz+=vec3(T*uTime.y*4.,sin(T*.4+seed)*.5,T*uTime.y*1.3);worldPos.xz=mod(worldPos.xz-eye.xz+b.xz*.5,b.xz)-b.xz*.5+eye.xz;float d=length(worldPos.xz-eye.xz);vFade=smoothstep(4.,12.,d)*(1.-smoothstep(24.,34.,d));}
worldPos.xyz+=(right*q.x+up*q.y)*big;`,
      };
      return null;
    }
    if (this.mode === 'body') return { CUSTOM_FRAGMENT_DEFINITIONS: DECLARE + DECLARE_ML + AIR, CUSTOM_FRAGMENT_BEFORE_LIGHTS: SAMPLE_AIR, ...LIT };
    if (this.mode === 'sky') return {
      CUSTOM_FRAGMENT_DEFINITIONS: `${DECLARE}uniform sampler2D noiseMap;${SKY}`,
      CUSTOM_FRAGMENT_BEFORE_FOG: `vec3 d=normalize(vPositionW-vEyePosition.xyz);vec3 c=skyAt(d);float s=max(dot(d,uSun),0.);
if(d.y>.005){vec2 q=d.xz/(d.y+.16);float a=texture(noiseMap,q*vec2(.11,.045)+uTime.x*.0006).b,b=texture(noiseMap,q*vec2(.33,.12)-uTime.x*.0009+a*.08).r,e=texture(noiseMap,q*.9+a*.2).g;
float cl=smoothstep(.5,.86,a*.6+b*.3+e*.12+uGlow.w*.16)*uGlow.w*smoothstep(.02,.3,d.y);vec3 lit=mix(uHaze.rgb*1.04+.04,vec3(1.),.35*(1.-uZenith.w))*mix(.5,1.,1.-uZenith.w)+uGlow.rgb*pow(s,6.)*.5;c=mix(c,lit,cl*.55);}
c+=uGlow.rgb*(smoothstep(.99955,.9998,s)*2.2+pow(s,900.)*.8);c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5)-.5)/160.;color=vec4(c,1.);`,
    };
    if (this.mode === 'spark') return {
      CUSTOM_FRAGMENT_DEFINITIONS: DECLARE + 'uniform sampler2D noiseMap;varying vec4 vSurf;varying vec2 vTuv;varying float vFade;',
      // Premultiplied: alpha 0 adds light, alpha above 0 covers.
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `int k=int(vSurf.x*255.+.5);float r=length(vTuv),night=uZenith.w;
if(k==1){float g=max(0.,1.-r);color=vec4(vColor.rgb*(g*g*.55+pow(g,8.)*.9)*night,0.);}
else if(k==2){float n=texture(noiseMap,vec2(vTuv.x*.16+vSurf.z,vTuv.y*.14-uTime.x*.55)).b;float f=smoothstep(.0,.5,(1.-abs(vTuv.x)*(1.3+vTuv.y))*(1.-max(vTuv.y,0.))*(1.+vTuv.y*.9)+n-.85);color=vec4(mix(vec3(1.,.32,.06),vec3(1.,.82,.4),f)*f*mix(.75,1.,night),f*.2);}
else if(k==3||k==6){float n=texture(noiseMap,vTuv*.13+vSurf.zw).b;float a=smoothstep(1.,.2,r+(n-.5)*.9)*smoothstep(1.,.7,r)*vFade*vColor.a;vec3 c=mix(vColor.rgb,uHaze.rgb*.8,k==6?.3:.35)*mix(.22,1.,1.-night);if(k==6)a*=smoothstep(1.1,.2,r)*mix(.12,1.,exp(-length(vPositionW-vEyePosition.xyz)*max(0.,uHaze.w-.0055)*1.2));color=vec4(c*a,a);}
else if(k==4){float a=smoothstep(1.,.1,r)*vFade*.5;color=vec4(uDust*a*mix(.25,1.,1.-night),a*.6);}
else{float n=texture(noiseMap,vTuv*vec2(.22,.1)+vSurf.zw-uTime.x*.02).b;float a=smoothstep(1.,.1,r+(n-.5)*.8)*vFade*.16;color=vec4(uHaze.rgb*a,a);}`,
    };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `${DECLARE}${DECLARE_ML}uniform highp sampler2DArray surfMap;uniform highp sampler2DArray bumpMap;uniform sampler2D noiseMap;uniform sampler2D splatMap;varying vec4 vSurf;varying vec4 vEdge;varying vec2 vTuv;
const float BITE[18]=float[18](.32,.27,.75,.9,.8,.75,.75,.9,.85,.9,.8,1.,.85,.9,.9,.85,.9,.38);
const vec3 NATURE[18]=vec3[18](${NATURE.map((c) => `vec3(${c.map((v) => (v / 255).toFixed(3)).join()})`).join()});${AIR}${SKY}`,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `float gloss=10.;vec3 shine=vec3(0.);${SAMPLE_AIR}${WORLD}`,
      '!float glossiness=vSpecularColor\\.a;': 'float glossiness=gloss;', '!vec3 specularColor=vSpecularColor\\.rgb;': 'vec3 specularColor=shine;',
      ...LIT,
      CUSTOM_FRAGMENT_BEFORE_FOG: 'if(kind==2)color.rgb+=col*uGlow.rgb*airSun*.25*max(dot(-viewDirectionW,uSun),0.);color.rgb+=glowing;color.rgb=hazed(color.rgb,vPositionW,kind==7?vEdge.x:-1.);',
    };
  }
}

const plugins: WeakMap<StandardMaterial, AirPlugin> = new WeakMap();
/** Lets a material of a body or a gun darken under a roof and take the light of lamps. */
export function breathe(m: StandardMaterial, tex: Textures): void { plugins.set(m, new AirPlugin(m, tex, 'body')); }
export function sceneryMaterial(scene: Scene, tex: Textures): StandardMaterial {
  const m = new StandardMaterial('scenery', scene);
  m.specularColor = new Color3(0.3, 0.3, 0.3); m.fogEnabled = false; m.backFaceCulling = true;
  plugins.set(m, new AirPlugin(m, tex, 'world'));
  return m;
}
export function skyMaterial(scene: Scene, tex: Textures): StandardMaterial {
  const m = new StandardMaterial('sky', scene);
  m.disableLighting = true; m.emissiveColor = Color3.White(); m.backFaceCulling = false; m.fogEnabled = false; m.disableDepthWrite = true;
  plugins.set(m, new AirPlugin(m, tex, 'sky'));
  return m;
}
export function sparkMaterial(scene: Scene, tex: Textures): StandardMaterial {
  const m = new StandardMaterial('sparks', scene);
  m.disableLighting = true; m.emissiveColor = Color3.White(); m.backFaceCulling = false; m.fogEnabled = false; m.disableDepthWrite = true; m.alpha = 0.999; m.alphaMode = Constants.ALPHA_PREMULTIPLIED;
  plugins.set(m, new AirPlugin(m, tex, 'spark'));
  return m;
}
/** Low leaves the bumps out. */
export function slim(m: StandardMaterial, on: boolean): void { const p = plugins.get(m); if (p && p.slim !== on) { p.slim = on; p.markAllDefinesAsDirty(); } }
