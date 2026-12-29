import * as THREE from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

export const QUALITY = {
  low: { label: 'Low', dpr: 1.5, px: 0.8e6, start: 0.65, min: 0.5, shadow: 1024, shadowFar: 48, ao: 0, ssr: 0, rays: 0, bloom: 3, tex: '_s', far: 420, detail: 0.35, crowd: 0.3, aniso: 2 },
  medium: { label: 'Medium', dpr: 1.5, px: 1.05e6, start: 0.65, min: 0.5, shadow: 1280, shadowFar: 70, ao: 5, ssr: 0, rays: 1, bloom: 4, tex: '_s', far: 620, detail: 0.65, crowd: 0.6, aniso: 4 },
  high: { label: 'High', dpr: 2, px: 2.4e6, start: 0.8, min: 0.6, bicubic: 1, shadow: 2048, shadowFar: 120, ao: 11, ssr: 1, rays: 1, bloom: 5, tex: '', far: 900, detail: 1, crowd: 1, aniso: 8 },
  ultra: { label: 'Ultra', dpr: 2, px: 6e6, start: 1, min: 0.75, bicubic: 1, shadow: 3072, shadowFar: 170, ao: 18, ssr: 1, rays: 1, bloom: 6, tex: '', far: 1400, detail: 1, crowd: 1, aniso: 16 },
};

/** yaw turns the captured sky so the sun stands over the river to the south-east and lights the quay and its shopfronts. */
const SKY = {
  golden: { yaw: -0.75, sun: 7.2, env: 0.72, hemi: 0.45, exposure: 1.06, rise: 0.44, fog: 0.0015, fogH: 0.022, fogTint: [0.82, 0.76, 0.68], fogSun: [1.3, 1.02, 0.72], wet: 0.12, dust: 1, bg: 0.95 },
  midday: { yaw: 0.6, rise: 0.75, sun: 4.6, env: 0.85, hemi: 0.35, exposure: 0.82, fog: 0.0013, fogH: 0.018, fogTint: [0.72, 0.78, 0.86], fogSun: [1.3, 1.22, 1.05], wet: 0.0, dust: 0.85, bg: 0.9 },
  monsoon: { yaw: 0.45, rise: 0.36, sun: 1.9, env: 0.78, hemi: 0.4, exposure: 1.02, fog: 0.0036, fogH: 0.02, fogTint: [0.62, 0.62, 0.66], fogSun: [1.7, 1.0, 0.5], wet: 1, dust: 0.45, bg: 0.85 },
};

function makeNoise(N = 256) {
  let s = 1337; const R = () => ((s = Math.imul(s ^ (s >>> 13), 1274126177) + 0x9e3779b9 | 0) >>> 0) / 4294967296;
  const lat = {}; const grid = p => (lat[p] ||= Float32Array.from({ length: p * p }, R));
  const val = (x, y, p, g) => { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), a = (i, j) => g[(((j % p) + p) % p) * p + (((i % p) + p) % p)]; return (a(xi, yi) * (1 - u) + a(xi + 1, yi) * u) * (1 - v) + (a(xi, yi + 1) * (1 - u) + a(xi + 1, yi + 1) * u) * v; };
  const d = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let f = 0, h = 0, a = 0.5, r = 0;
    for (let o = 0, p = 4; o < 6; o++, p *= 2) { const v = val(x / N * p, y / N * p, p, grid(p)); f += v * a; r += Math.abs(v - 0.5) * 2 * a; a *= 0.5; }
    a = 0.5; for (let o = 0, p = 32; o < 3; o++, p *= 2) { h += val(x / N * p, y / N * p, p, grid(p)) * a; a *= 0.5; }
    const i = (y * N + x) * 4; d[i] = Math.min(255, Math.max(0, (f - 0.5) * 1.7 + 0.5) * 255); d[i + 1] = Math.min(255, h / 0.875 * 255); d[i + 2] = R() * 255; d[i + 3] = Math.min(255, (1 - r) * 255);
  }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}

/** Uniforms shared by every patched material. */
export const U = {
  uTime: { value: 0 }, uNoise: { value: makeNoise() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uFogCol: { value: new THREE.Color() }, uFogSun: { value: new THREE.Color() },
  uFog: { value: new THREE.Vector2(0.002, 0.02) }, uWet: { value: 0 }, uDust: { value: 1 }, uBias: { value: 0 }, uPh: { value: 0 },
};

// fewer shadow taps, rotated every frame: the temporal pass averages them into a soft edge
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment
  .replace(/float phi = interleavedGradientNoise\( gl_FragCoord\.xy \) \* PI2;/, 'float phi = interleavedGradientNoise( gl_FragCoord.xy + uPh ) * PI2;')
  .replace(/shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0, 5[\s\S]*?\) \* 0\.2;/, 'shadow = texture( shadowMap, vec3( shadowCoord.xy + vec2( cos( phi ), sin( phi ) ) * radius * ( 0.35 + 0.55 * fract( phi * 1.6 ) ), shadowCoord.z ) );');
const HALTON = Array.from({ length: 16 }, (_, i) => { const h = (n, b) => { let f = 1, r = 0; for (; n > 0; n = Math.floor(n / b)) { f /= b; r += f * (n % b); } return r - 0.5; }; return [h(i + 1, 2), h(i + 1, 3)]; });

export const FOG_GLSL = /* glsl */`
uniform vec3 uSunDir,uFogCol,uFogSun; uniform vec2 uFog;
vec3 airlight(vec3 c, vec3 wp){ vec3 V=wp-cameraPosition; float d=length(V); V/=max(d,1e-3); float hh=exp(-max(wp.y,0.)*uFog.y);
 float f=1.-exp(-pow(d*uFog.x,1.2)*mix(.5,1.,hh)); return mix(c, mix(uFogCol,uFogSun,pow(max(dot(V,uSunDir),0.),9.)*.6), f); }`;

const QUAD_VS = `out vec2 v; void main(){ v=vec2((gl_VertexID<<1)&2, gl_VertexID&2); gl_Position=vec4(v*2.-1.,0.,1.); }`;
const HEAD = `precision highp float; precision highp int; in vec2 v; layout(location=0) out vec4 o; vec3 E(vec3 c){ return sqrt(c/(1.+max(c.r,max(c.g,c.b)))); } vec3 D(vec3 c){ c*=c; return c/max(1e-3,1.-max(c.r,max(c.g,c.b))); }`;
const DEPTH = `uniform highp sampler2D tDepth; uniform vec4 uP; /* 1/P00,1/P11,near,far */
float lin(float d){ return uP.z*uP.w/(uP.w-(uP.w-uP.z)*d); } float Z(vec2 u){ return lin(textureLod(tDepth,u,0.).r); }
vec3 VP(vec2 u){ float z=Z(u); return vec3((u*2.-1.)*uP.xy*z,-z); }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }`;

const SHADERS = {
  ao: `${DEPTH} uniform vec2 uPx; uniform float uProj;
  void main(){ vec3 p=VP(v); float z=-p.z; if(z>150.){o=vec4(1.,z,0.,1.);return;}
   vec3 r=VP(v+vec2(uPx.x,0.))-p,l=p-VP(v-vec2(uPx.x,0.)),t=VP(v+vec2(0.,uPx.y))-p,b=p-VP(v-vec2(0.,uPx.y));
   vec3 n=normalize(cross(abs(r.z)<abs(l.z)?r:l, abs(t.z)<abs(b.z)?t:b));
   float R=1.15, a=ign(gl_FragCoord.xy)*6.2832, s=0.; float rp=min(R*uProj/z,.22);
   for(int i=0;i<AO_N;i++){ float k=(float(i)+.5)/float(AO_N); float th=float(i)*2.39996+a; vec2 off=vec2(cos(th),sin(th))*rp*mix(k*k,k,.35); off.x*=uPx.x/uPx.y;
    vec3 q=VP(v+off)-p; float dd=dot(q,q); s+=max(0.,dot(q,n)-.012-z*.0014)/(dd+.045)*smoothstep(R*R*1.6,R*R*.2,dd); }
   o=vec4(clamp(1.-s*1.15/float(AO_N),0.,1.),z,0.,1.); }`,
  aoblur: `uniform sampler2D t; uniform vec2 d; void main(){ vec4 c=texture(t,v); float s=c.r*.3,w=.3; for(int i=-3;i<=3;i++){ if(i==0)continue; vec4 q=texture(t,v+d*float(i)); float k=exp(-float(i*i)*.16)*exp(-abs(q.g-c.g)*(6./(1.+c.g*.12))); s+=q.r*k; w+=k; } o=vec4(s/w,c.g,0.,1.); }`,
  ssr: `${DEPTH} uniform sampler2D tMain; uniform vec3 uUp; uniform vec2 uPr; uniform float uCamY;
  void main(){ float m=clamp(1.-textureLod(tMain,v,0.).a,0.,1.); if(m<.04){o=vec4(0.);return;} vec3 p=VP(v); if(uCamY+dot(p,normalize(uUp))>.35){o=vec4(0.);return;} vec3 V=normalize(p),r=reflect(V,normalize(uUp)); if(r.z>.35){o=vec4(0.);return;}
   float j=ign(gl_FragCoord.xy); float st=.12+(-p.z)*.012; vec3 q=p+r*st*(j+.3); vec2 hit=vec2(-1.); float t=0.;
   for(int i=0;i<30;i++){ q+=r*st; t+=st; st*=1.14; if(q.z>-.2)break; vec2 u=vec2(q.x*uPr.x,q.y*uPr.y)/-q.z*.5+.5; if(u.x<0.||u.x>1.||u.y<0.||u.y>1.)break; float z=Z(u),dz=-q.z-z;
    if(dz>0.&&dz<st*1.8+.25){ vec3 a=q-r*st/1.14,b=q; for(int k=0;k<5;k++){ vec3 c=(a+b)*.5; vec2 uc=vec2(c.x*uPr.x,c.y*uPr.y)/-c.z*.5+.5; if(-c.z>Z(uc)) b=c; else a=c; hit=uc; } break; } }
   if(hit.x<0.){o=vec4(0.);return;} vec2 e=smoothstep(vec2(0.),vec2(.12),hit)*smoothstep(vec2(0.),vec2(.12),1.-hit); float F=.03+.97*pow(1.-clamp(-dot(V,normalize(uUp)),0.,1.),4.);
   o=vec4(min(textureLod(tMain,hit,0.).rgb,vec3(6.)), m*e.x*e.y*clamp(F*1.5,0.,.92)); }`,
  pre: `uniform sampler2D tMain; uniform vec2 uPx; void main(){ vec3 s=vec3(0.); float w=0.; for(int i=0;i<4;i++){ vec2 k=vec2(i&1,i>>1)*2.-1.; vec3 c=min(D(textureLod(tMain,v+k*uPx,0.).rgb),vec3(24.)); float l=max(c.r,max(c.g,c.b)); c*=smoothstep(1.7,3.6,l); float q=1./(1.+l); s+=c*q; w+=q; } o=vec4(s/w,1.); }`,
  down: `uniform sampler2D t; uniform vec2 uPx; void main(){ vec3 s=texture(t,v).rgb*4.; for(int i=0;i<4;i++){ vec2 k=vec2(i&1,i>>1)*2.-1.; s+=texture(t,v+k*uPx).rgb; } o=vec4(s/8.,1.); }`,
  up: `uniform sampler2D t; uniform vec2 uPx; void main(){ vec3 s=vec3(0.); for(int i=0;i<4;i++){ vec2 k=vec2(i&1,i>>1)*2.-1.; s+=texture(t,v+k*uPx).rgb*2.; } s+=texture(t,v+vec2(2.*uPx.x,0.)).rgb+texture(t,v-vec2(2.*uPx.x,0.)).rgb+texture(t,v+vec2(0.,2.*uPx.y)).rgb+texture(t,v-vec2(0.,2.*uPx.y)).rgb; o=vec4(s/12.*.9,1.); }`,
  mask: `uniform highp sampler2D tDepth; uniform sampler2D tMain; void main(){ float d=textureLod(tDepth,v,0.).r; vec3 c=min(textureLod(tMain,v,0.).rgb,vec3(5.)); o=vec4(d>=.99999?c:vec3(0.),1.); }`,
  rays: `uniform sampler2D t; uniform vec2 uSun; uniform float uLen; void main(){ vec2 d=(uSun-v)*uLen/16.; float j=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584)))); vec2 p=v+d*j; vec3 s=vec3(0.); float w=1.,W=0.; for(int i=0;i<16;i++){ s+=texture(t,p).rgb*w; W+=w; w*=.95; p+=d; } o=vec4(s/W,1.); }`,
  // resolves AO and reflections at render resolution; alpha carries a "moves with the camera" flag for vehicles
  comp: `uniform sampler2D tMain,tAO,tSSR; uniform vec4 uOn; uniform vec2 uRes; void main(){ vec4 m=textureLod(tMain,v,0.); vec3 c=clamp(m.rgb,vec3(0.),vec3(40.));
   if(uOn.x>.5){ vec4 a=texture(tAO,v); float ao=mix(1.,mix(.2,1.,a.r),exp(-a.g*.009)); c*=pow(vec3(ao),vec3(1.05,1.,.96)); }
   if(uOn.y>.5){ vec2 e=vec2(0.,1.6)/uRes; vec4 s=texture(tSSR,v)*.5+texture(tSSR,v+e*1.6)*.25+texture(tSSR,v-e*1.6)*.25; c=mix(c,s.rgb,clamp(s.a,0.,1.)); }
   o=vec4(E(c),step(1.5,m.a)); }`,
  // temporal upsampling: each frame samples slightly different points; history is re-aligned using depth and camera motion
  taa: `uniform sampler2D tCur,tHist; uniform highp sampler2D tDepth; uniform mat4 uRe,uIR,uMove[12]; uniform vec3 uAt[12]; uniform vec2 uJit,uIn,uOut; uniform float uReset;
  
  void main(){ vec2 s=(v+uJit)*uIn; ivec2 ip=ivec2(floor(s)),mx=ivec2(uIn)-1; vec2 d=s-(vec2(ip)+.5);
   vec4 k0=texelFetch(tCur,clamp(ip,ivec2(0),mx),0); vec3 c0=k0.rgb,m1=c0,m2=c0*c0,mn=c0,mxc=c0; float w0=exp(-2.2*dot(d,d)),ws=w0; vec3 cs=c0*w0; float g0=exp(-.8*dot(d,d)),gs=g0; vec3 gc=c0*g0; float z=texelFetch(tDepth,clamp(ip,ivec2(0),mx),0).r,mv=k0.a;
   for(int i=0;i<TAPS;i++){ ivec2 q= i<4 ? ((i>>1)==0 ? ivec2((i&1)*2-1,0) : ivec2(0,(i&1)*2-1)) : ivec2((i&1)*2-1,((i>>1)&1)*2-1); ivec2 p=clamp(ip+q,ivec2(0),mx); vec4 kc=texelFetch(tCur,p,0); vec3 c=kc.rgb; m1+=c; m2+=c*c; mn=min(mn,c); mxc=max(mxc,c); vec2 e=vec2(q)-d; float w=exp(-2.2*dot(e,e)); cs+=c*w; ws+=w; float g=exp(-.8*dot(e,e)); gc+=c*g; gs+=g; if(i<4){ float zz=texelFetch(tDepth,p,0).r; if(zz<z){z=zz; mv=kc.a;} } }
   float n=float(TAPS+1); vec3 cur=cs/ws,mu=m1/n,sd=sqrt(max(vec3(0.),m2/n-mu*mu));
   vec4 pc=uRe*vec4(v*2.-1.,z*2.-1.,1.); vec2 pv=pc.xy/pc.w*.5+.5; if(mv>.5){ vec4 r=uIR*vec4(v*2.-1.,z*2.-1.,1.); vec3 p=r.xyz/r.w; float b=1e9; int k=0; for(int i=0;i<12;i++){ vec3 e=p-uAt[i]; float q=dot(e,e); if(q<b){b=q;k=i;} } pc=uMove[k]*vec4(v*2.-1.,z*2.-1.,1.); pv=pc.xy/pc.w*.5+.5; } vec2 vel=v-pv;
   vec4 h; 
   #ifdef BICUBIC
   { vec2 sp=pv*uOut,t1=floor(sp-.5)+.5,f=sp-t1,a0=f*(-.5+f*(1.-.5*f)),a1=1.+f*f*(-2.5+1.5*f),a2=f*(.5+f*(2.-1.5*f)),a3=f*f*(-.5+.5*f),a12=a1+a2; vec2 t0=(t1-1.)/uOut,t3=(t1+2.)/uOut,t12=(t1+a2/a12)/uOut; float g=a12.x*a0.y+a0.x*a12.y+a12.x*a12.y+a3.x*a12.y+a12.x*a3.y;
     h=(texture(tHist,vec2(t12.x,t0.y))*a12.x*a0.y+texture(tHist,vec2(t0.x,t12.y))*a0.x*a12.y+texture(tHist,t12)*a12.x*a12.y+texture(tHist,vec2(t3.x,t12.y))*a3.x*a12.y+texture(tHist,vec2(t12.x,t3.y))*a12.x*a3.y)/g; h=max(h,vec4(0.)); }
   #else
   h=texture(tHist,pv);
   #endif
   float px=length(vel*uOut); vec3 hc=h.rgb,lo=max(mn,mu-sd*1.6),hi=min(mxc,mu+sd*1.6); vec3 kept=clamp(hc,lo,hi); float lost=clamp(length(hc-kept)*9.,0.,1.); hc=kept;
   float a=mix(.05,.12,w0)+clamp(px*.002,0.,.06); if(mv>.5) a=max(a,.08); bool gone=uReset>.5||pv.x<0.||pv.y<0.||pv.x>1.||pv.y>1.; if(gone) a=1.; vec3 soft=gc/gs; cur=mix(cur,soft,gone?1.:lost); hc=mix(hc,soft,lost*.7);
   float dn=fract(52.9829189*fract(dot(gl_FragCoord.xy+uJit*9e4,vec2(.06711056,.00583715))))-.5; o=vec4(mix(hc,cur,a)+dn/900.,k0.a); }`,
  final: `uniform sampler2D tHist,tBloom,tRays; uniform vec4 uOn; uniform vec2 uRes; uniform float uExp,uT,uRay,uBlur,uSharp; uniform mat4 uRe; uniform vec3 uLift,uGain; uniform highp sampler2D tDepth;
  vec3 aces(vec3 c){ c*=uExp/.6; c=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*c; c=(c*(c+.0245786)-.000090537)/(c*(.983729*c+.4329510)+.238081); return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*c,0.,1.); }
  float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233))+uT)*43758.5453); }
  void main(){ vec4 c0=textureLod(tHist,v,0.); vec3 c=c0.rgb; vec2 px=1./uRes; float bl=0.;
   if(uBlur>0.&&c0.a<.6){ vec2 g=1.4/vec2(textureSize(tDepth,0)); float zz=min(textureLod(tDepth,v,0.).r,min(min(textureLod(tDepth,v+g,0.).r,textureLod(tDepth,v-g,0.).r),min(textureLod(tDepth,v+vec2(g.x,-g.y),0.).r,textureLod(tDepth,v+vec2(-g.x,g.y),0.).r))); vec4 pc=uRe*vec4(v*2.-1.,zz*2.-1.,1.); vec2 vel=(v-(pc.xy/pc.w*.5+.5))*uBlur; float l=length(vel*vec2(uRes.x/uRes.y,1.)); vel*=min(1.,.055/max(l,1e-5)); l=min(l,.055)*uRes.y;
    if(l>1.5){ float j=(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)*smoothstep(6.,24.,l),w=1.; bl=clamp(l*.12,0.,1.); for(int i=0;i<BLUR;i++){ vec4 q=textureLod(tHist,v+vel*((float(i)+.5+j)/float(BLUR)-.5),0.); float k=1.-smoothstep(.2,.6,q.a); c+=q.rgb*k; w+=k; } c/=w; } }
   if(bl<.9){ vec3 n=textureLod(tHist,v+vec2(0.,px.y),0.).rgb+textureLod(tHist,v-vec2(0.,px.y),0.).rgb+textureLod(tHist,v+vec2(px.x,0.),0.).rgb+textureLod(tHist,v-vec2(px.x,0.),0.).rgb; vec3 a=n*.25; c+=clamp((c0.rgb-a)*uSharp,-a*.35,a*.35)*(1.-bl); c=max(c,vec3(0.)); }
   c=D(min(c,vec3(.995)));
   c+=texture(tBloom,v).rgb*.2; if(uOn.z>.5) c+=texture(tRays,v).rgb*uRay;
   c=c*uGain+uLift*.012; float l=dot(c,vec3(.2126,.7152,.0722)); c=mix(vec3(l),c,1.04);
   c=aces(c); c=mix(c,c*c*(3.-2.*c),.12);
   vec2 q=v-.5; c*=1.-dot(q,q)*(.42+.3*uOn.w); c=pow(c,vec3(1./2.2)); l=dot(c,vec3(.3,.6,.1));
   c+=mix(vec3(-.006,.0,.010),vec3(.010,.004,-.008),l); c+=(h(gl_FragCoord.xy)-.5)*mix(.022,.010,l); o=vec4(c,1.); }`,
};

class Pass {
  constructor(fs, uniforms, defines) {
    this.u = uniforms;
    this.m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: 'precision highp float;' + QUAD_VS, fragmentShader: HEAD + fs, uniforms, ...(defines && { defines }), depthTest: false, depthWrite: false });
  }
}

export class Engine {
  constructor(canvas) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false, depth: false }));
    r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.LinearSRGBColorSpace; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = false; r.setClearColor(0, 1);
    this.scene = new THREE.Scene(); this.scene.matrixAutoUpdate = this.scene.matrixWorldAutoUpdate = false;
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.5, 900);
    this.sun = new SunLight(0xffffff, 4); this.sun.castShadow = true; this.sun.shadow.radius = 2.6; this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.035; this.scene.add(this.sun);
    this.hemi = new THREE.HemisphereLight(0x9db8dc, 0x8a6a4c, 0.35); this.scene.add(this.hemi);
    this.quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3))); this.quad.frustumCulled = false; this.qcam = new THREE.Camera();
    this.black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); this.black.needsUpdate = true;
    this.scale = 1; this.ft = 16; this.targets = []; this.fit = []; this.hist = []; this.movers = []; this.motion = 1; this.prevVP = new THREE.Matrix4(); this.settle(); this.pmrem = new THREE.PMREMGenerator(r);
    this.makeSky(); this.q = QUALITY.medium; this.cheap = false;
  }

  static guess() {
    const mob = matchMedia('(pointer:coarse)').matches, mem = navigator.deviceMemory || 8, cores = navigator.hardwareConcurrency || 4;
    let gpu = ''; try { const g = document.createElement('canvas').getContext('webgl2'), e = g.getExtension('WEBGL_debug_renderer_info'); gpu = g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER) || ''; g.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* fall through to conservative tier */ }
    if (mob) return /Apple|Adreno \(TM\) [78]|Mali-G[67]1[05]|Immortalis/i.test(gpu) && mem >= 4 ? 'medium' : 'low';
    if (/SwiftShader|llvmpipe|Basic Render/i.test(gpu)) return 'low';
    if (/RTX|RX [6-9]\d|Apple M|Arc/i.test(gpu)) return 'high';
    if (/UHD|HD Graphics/i.test(gpu)) return 'low';
    if (/Intel|Iris|Radeon\(TM\) (Vega|Graphics)/i.test(gpu)) return 'medium';
    return cores >= 8 ? 'high' : 'medium';
  }

  setQuality(name) {
    const q = (this.q = QUALITY[name] || QUALITY.medium); this.qName = name; this.camera.far = q.far * 1.6; this.camera.updateProjectionMatrix();
    const s = this.sun.shadow; if (s.mapSize.x !== q.shadow) { s.mapSize.set(q.shadow, q.shadow); s.map?.dispose(); s.map = null; } s.camera.far = q.shadowFar; this.scale = q.start; this.settle(); this.resize(true);
  }

  /** The canvas and the temporal history follow the window. Dynamic resolution only changes what is fed into them, so it is never visible as a jump. */
  resize(force) {
    const c = this.renderer.domElement, w = c.clientWidth || innerWidth, h = c.clientHeight || innerHeight, pr = Math.min(devicePixelRatio || 1, this.q.dpr, Math.sqrt(this.q.px / (w * h)));
    const cw = Math.max(2, Math.round(w * pr)), ch = Math.max(2, Math.round(h * pr)), W = Math.max(2, Math.round(cw * this.scale)), H = Math.max(2, Math.round(ch * this.scale));
    if (force) this.build();
    if (force || cw !== this.cw || ch !== this.ch) { this.cw = cw; this.ch = ch; this.renderer.setPixelRatio(1); this.renderer.setSize(cw, ch, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); for (const t of this.hist) t.setSize(cw, ch); this.reset = 2; this.W = 0; }
    if (W !== this.W || H !== this.H) { this.W = W; this.H = H; this.layout(); U.uBias.value = Math.log2(this.scale) - 0.35; }
  }

  layout() {
    for (const t of this.targets) if (t.shift !== undefined) t.setSize(Math.max(1, this.W >> t.shift), Math.max(1, this.H >> t.shift));
    for (const f of this.fit) f();
  }

  /** Creates render targets and post passes. Runs when the quality tier changes, not when the resolution does. */
  build() {
    for (const t of this.targets) t.dispose();
    for (const p of Object.values(this.p || {})) for (const x of [].concat(p)) x.m.dispose();
    this.targets = []; this.fit = [];
    const { q } = this, F = THREE.HalfFloatType, P = (this.p = {});
    const rt = (shift, o = {}) => { const t = new THREE.WebGLRenderTarget(2, 2, { type: F, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, ...o }); t.shift = shift; this.targets.push(t); return t; };
    const px = (t, x, y) => { const u = { value: new THREE.Vector2() }; this.fit.push(() => u.value.set(x / t.width, y / t.height)); return u; }, tx = t => ({ value: t ? t.texture : this.black });
    const depth = new THREE.DepthTexture(2, 2, THREE.UnsignedIntType);
    this.main = rt(0, { depthBuffer: true, depthTexture: depth });
    const TEN = { type: 'UNSIGNED_INT_2_10_10_10_REV', internalFormat: 'RGB10_A2' }; this.lit = rt(0, TEN); this.hist = [0, 1].map(() => { const t = new THREE.WebGLRenderTarget(2, 2, { ...TEN, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter }); this.targets.push(t); return t; }); this.reset = 2;
    const tMain = tx(this.main), tDepth = { value: depth }, uP = (this.uP = { value: new THREE.Vector4() });
    if (q.ao) {
      this.ao1 = rt(1); this.ao2 = rt(1);
      P.ao = new Pass(SHADERS.ao, { tDepth, uP, uPx: px(this.ao1, 1, 1), uProj: { value: 1 } }, { AO_N: q.ao });
      P.abx = new Pass(SHADERS.aoblur, { t: tx(this.ao1), d: px(this.ao1, 1, 0) }); P.aby = new Pass(SHADERS.aoblur, { t: tx(this.ao2), d: px(this.ao1, 0, 1) });
    }
    if (q.ssr) { this.ssr = rt(1); P.ssr = new Pass(SHADERS.ssr, { tDepth, tMain, uP, uUp: { value: new THREE.Vector3() }, uPr: { value: new THREE.Vector2(1, 1) }, uCamY: { value: 0 } }); }
    if (q.rays) {
      this.r1 = rt(2); this.r2 = rt(2); const uSun = { value: new THREE.Vector2() };
      P.mask = new Pass(SHADERS.mask, { tDepth, tMain }); P.ra = new Pass(SHADERS.rays, { t: tx(this.r1), uSun, uLen: { value: 0.85 } }); P.rb = new Pass(SHADERS.rays, { t: tx(this.r2), uSun, uLen: { value: 0.12 } });
    }
    this.bl = Array.from({ length: q.bloom }, (_, i) => rt(i + 1));
    P.pre = new Pass(SHADERS.pre, { tMain: tx(this.lit), uPx: px(this.main, 1, 1) });
    P.dn = this.bl.slice(1).map((b, i) => new Pass(SHADERS.down, { t: tx(this.bl[i]), uPx: px(b, 0.5, 0.5) }));
    P.up = this.bl.slice(1).map(b => { const p = new Pass(SHADERS.up, { t: tx(b), uPx: px(b, 0.5, 0.5) }); Object.assign(p.m, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation, transparent: true }); return p; });
    const uIn = { value: new THREE.Vector2() }, uOut = { value: new THREE.Vector2() }, uRe = (this.uRe = { value: new THREE.Matrix4() }), uOn = (this.uOn = { value: new THREE.Vector4(q.ao ? 1 : 0, q.ssr ? 1 : 0, q.rays ? 1 : 0, 0) }); this.fit.push(() => { uIn.value.set(this.W, this.H); uOut.value.set(this.cw, this.ch); });
    P.comp = new Pass(SHADERS.comp, { tMain, tAO: tx(q.ao && this.ao1), tSSR: tx(q.ssr && this.ssr), uOn, uRes: uIn });
    P.taa = new Pass(SHADERS.taa, { tCur: tx(this.lit), tHist: tx(this.hist[0]), tDepth, uRe, uJit: { value: new THREE.Vector2() }, uIn, uOut, uReset: { value: 1 }, uIR: { value: new THREE.Matrix4() }, uMove: { value: Array.from({ length: 12 }, () => new THREE.Matrix4()) }, uAt: { value: Array.from({ length: 12 }, () => new THREE.Vector3(1e5, 0, 0)) } }, { TAPS: 8, ...(q.bicubic && { BICUBIC: 1 }) });
    P.fin = new Pass(SHADERS.final, { tHist: tx(this.hist[0]), tDepth, tBloom: tx(this.bl[0]), tRays: tx(q.rays && this.r1), uOn, uRes: uOut, uRe, uExp: { value: 1 }, uT: { value: 0 }, uRay: { value: 0 }, uBlur: { value: 0 }, uSharp: { value: q.bicubic ? 0.35 : 0.6 }, uLift: { value: new THREE.Vector3(0.7, 0.9, 1.35) }, uGain: { value: new THREE.Vector3(1.03, 1, 0.965) } }, { BLUR: q.bicubic ? 12 : 8 });
  }

  /** Compiles every shader and uploads every mesh behind the loading screen, so nothing is prepared mid-race. */
  warm() {
    const undo = [];
    this.scene.traverse(o => { if (!o.isMesh && !o.isPoints) { if (!o.visible) { undo.push([o, false, o.frustumCulled]); o.visible = true; } return; } undo.push([o, o.visible, o.frustumCulled]); o.visible = true; o.frustumCulled = false; });
    this.render(0); this.render(0);
    for (const [o, v, f] of undo) { o.visible = v; o.frustumCulled = f; }
    this.render(0); this.renderer.getContext().finish(); this.settle();
  }

  blit(p, target) { this.quad.material = p.m; this.renderer.setRenderTarget(target); this.renderer.render(this.quad, this.qcam); }

  makeSky() {
    this.skyU = { t: { value: this.black || null }, off: { value: 0 }, bg: { value: 1 }, uDisc: { value: new THREE.Color() }, uSunDir: U.uSunDir, uFogCol: U.uFogCol, uFogSun: U.uFogSun };
    const m = new THREE.ShaderMaterial({
      uniforms: this.skyU, depthWrite: false, side: THREE.BackSide,
      vertexShader: 'varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*vec4(mat3(modelViewMatrix)*position,1.); gl_Position=p.xyww; }',
      fragmentShader: `uniform sampler2D t; uniform float off,bg; uniform vec3 uSunDir,uFogCol,uFogSun,uDisc; varying vec3 d;
       void main(){ vec3 n=normalize(d); float v=asin(clamp(n.y,-1.,1.))/3.14159265; vec2 uv=vec2(atan(n.z,n.x)/6.2831853+.5-off,1.-(.5-v)/.53); vec2 dx=dFdx(uv),dy=dFdy(uv); dx.x-=floor(dx.x+.5); dy.x-=floor(dy.x+.5);
        vec3 c=pow(textureGrad(t,uv,dx,dy).rgb,vec3(2.4))*5.*bg; float s=max(dot(n,uSunDir),0.); c+=uDisc*smoothstep(.99985,.99994,s)*18.; vec3 f=mix(uFogCol,uFogSun,pow(s,7.)*.6); c=mix(c,f,exp(-max(n.y,0.)*17.)*.86); gl_FragColor=vec4(c,1.); }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), m); this.sky.frustumCulled = false; this.sky.renderOrder = 5; this.scene.add(this.sky);
  }

  async setSky(name) {
    if (this.skyName === name + this.q.tex) return; this.skyName = name + this.q.tex;
    const S = SKY[name] || SKY.golden, base = '/assets/sky/', L = new HDRLoader(); L.setDataType(THREE.FloatType);
    this.skyMeta ||= await fetch(base + 'sky.json').then(r => r.json());
    const [hdr, bg] = await Promise.all([L.loadAsync(base + name + '.hdr'), new THREE.TextureLoader().loadAsync(`${base}${name}${this.q.far > 700 ? '' : '_s'}.webp`)]), M = this.skyMeta[name];
    const off = S.yaw / (2 * Math.PI), W = hdr.image.width, H = hdr.image.height, a = hdr.image.data, b = new Float32Array(a.length), sh = Math.round(off * W);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const s = (y * W + ((x - sh + W * 4) % W)) * 4, d = (y * W + x) * 4; for (let k = 0; k < 4; k++) b[d + k] = a[s + k]; }
    hdr.image.data = b; hdr.mapping = THREE.EquirectangularReflectionMapping; hdr.needsUpdate = true;
    const env = this.pmrem.fromEquirectangular(hdr); this.scene.environment?.dispose?.(); this.env?.dispose(); this.env = env; this.scene.environment = env.texture; this.scene.environmentIntensity = S.env; hdr.dispose();
    bg.wrapS = THREE.RepeatWrapping; bg.colorSpace = THREE.NoColorSpace; bg.anisotropy = 4; this.skyU.t.value?.dispose?.(); this.skyU.t.value = bg; this.skyU.off.value = off; this.skyU.bg.value = S.bg;
    const [x, y, z] = M.sun, phi = Math.atan2(z, x) + S.yaw, r = Math.hypot(x, z), yy = S.rise; U.uSunDir.value.set(Math.cos(phi) * r, yy, Math.sin(phi) * r).normalize();
    this.sun.position.copy(U.uSunDir.value).multiplyScalar(100); this.sun.updateMatrixWorld(true); const col = new THREE.Color(...M.color); if (name === 'monsoon') col.lerp(new THREE.Color(1, 0.8, 0.6), 0.6); this.sun.color.copy(col); this.sun.intensity = S.sun; this.hemi.intensity = S.hemi; this.skyU.uDisc.value.copy(col);
    U.uFogCol.value.setRGB(...M.horizon.map((h, i) => Math.min(1.1, h) * S.fogTint[i])); U.uFogSun.value.setRGB(...S.fogSun); U.uFog.value.set(S.fog, S.fogH); U.uWet.value = S.wet; U.uDust.value = S.dust; this.exposure = S.exposure; this.ray = name === 'midday' ? 0.02 : 0.055;
  }

  /** Call at the start of a scene: gives the pacing logic a clean slate. */
  settle() { this.half = false; this.win = []; this.good = 0; this.top = 1; this.reset = 2; this.bad = 0; this.wait = 6; this.last = 0; this.retries = 0; }

  /** Aims for 60 fps. Only devices that cannot reach about 35 are locked to an even 30. */
  due(t) { if (this.last && t - this.last < (this.half ? 26 : 12)) return false; this.last = t; return true; }

  tune(ms) {
    if (ms > 250 || document.hidden) { this.win = []; return; }
    this.ft += (ms - this.ft) * 0.05; if (this.wait > 0) { this.wait--; return; }
    this.win.push(ms); if (this.win.length < (this.half ? 24 : 40)) return;
    const s = this.win.sort((a, b) => a - b), m = s[Math.floor(s.length * 0.6)], tail = s[Math.floor(s.length * 0.88)], goal = this.half ? 33.4 : 16.7; this.win = [];
    const slow = this.half ? m > goal * 1.12 || tail > goal * 1.35 : m > goal * 1.2;
    this.bad = slow ? (this.bad || 0) + 1 : 0;
    if (slow) {
      this.good = 0;
      if (this.scale > this.q.min) { this.top = this.scale; this.scale = Math.max(this.q.min, Math.round(this.scale * Math.min(0.92, Math.max(0.7, Math.sqrt(goal / (this.half ? Math.max(m, tail * 0.8) : m)))) * 20) / 20); this.wait = 6; this.dirty = true; }
      else if (!this.half && m > goal * 1.75 && this.bad >= 3) { this.half = true; this.bad = 0; this.top = 1; this.scale = Math.min(this.q.start, this.q.min + 0.15); this.dirty = true; this.wait = 6; }
    } else if (this.half && this.retries < 3 && this.good >= 9) { this.retries++; this.half = false; this.good = 0; this.scale = this.q.min; this.dirty = true; this.wait = 6; } // try full speed again after a few steady seconds
    else if (++this.good >= 12 && this.scale + 0.05 < this.top) { this.good = 0; this.scale = Math.min(1, this.scale + 0.05); this.dirty = true; this.wait = 6; }
  }

  render(dt) {
    const r = this.renderer, c = this.camera, P = this.p, S = this.scene; if (this.dirty) { this.dirty = false; this.resize(); } U.uTime.value += dt; r.info.reset(); c.updateMatrixWorld();
    // sub-pixel camera offset, applied to the draw matrix only so culling and shadow fitting stay put
    const J = HALTON[(this.frame = (this.frame || 0) + 1) % 16], pm = c.projectionMatrix.elements, jx = J[0] * 2 / this.W, jy = J[1] * 2 / this.H, VP = (this._vp ||= new THREE.Matrix4()).multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse), IV = (this._iv ||= new THREE.Matrix4()).multiplyMatrices(c.matrixWorld, c.projectionMatrixInverse);
    this.uRe.value.multiplyMatrices(this.prevVP, IV);
    // each tractor half (engine unit, trailer) reports its own rigid motion since the last frame
    const TU = P.taa.u, rel = (this._rel ||= new THREE.Matrix4()).copy(c.matrixWorld).setPosition(0, 0, 0); TU.uIR.value.multiplyMatrices(rel, c.projectionMatrixInverse);
    for (let i = 0; i < 12; i++) {
      const v = this.movers[i], at = TU.uAt.value[i], M = TU.uMove.value[i]; if (!v) { at.set(1e5, 0, 0); continue; } const now = v.o.matrixWorld; if (!v.prev) v.prev = now.clone();
      M.copy(now).invert().premultiply(v.prev).premultiply(this.prevVP).multiply(IV); at.set(0, v.y, v.z).applyMatrix4(now).sub(c.position); v.prev.copy(now);
    }
    this.prevVP.copy(VP); U.uPh.value = (this.frame % 16) * 5.588; this.onDraw?.(c);
    pm[8] -= jx; pm[9] -= jy; r.setRenderTarget(this.main); r.clear(); r.render(S, c); pm[8] += jx; pm[9] += jy;
    const e = c.projectionMatrix.elements; this.uP.value.set(1 / e[0], 1 / e[5], c.near, c.far);
    if (P.ao) { P.ao.u.uProj.value = e[5] * 0.5; this.blit(P.ao, this.ao1); this.blit(P.abx, this.ao2); this.blit(P.aby, this.ao1); }
    if (P.ssr) { P.ssr.u.uUp.value.set(0, 1, 0).transformDirection(c.matrixWorldInverse); P.ssr.u.uPr.value.set(e[0], e[5]); P.ssr.u.uCamY.value = c.position.y; this.blit(P.ssr, this.ssr); }
    const F = P.fin.u;
    if (P.mask) {
      const s = (this._s ||= new THREE.Vector3()).copy(U.uSunDir.value).multiplyScalar(500).add(c.position).project(c), f = (this._f ||= new THREE.Vector3()).set(0, 0, -1).applyQuaternion(c.quaternion).dot(U.uSunDir.value);
      const k = THREE.MathUtils.smoothstep(f, 0.2, 0.75) * this.ray; F.uRay.value = k; if (k > 0.002) { P.ra.u.uSun.value.set(s.x * 0.5 + 0.5, s.y * 0.5 + 0.5); this.blit(P.mask, this.r1); this.blit(P.ra, this.r2); this.blit(P.rb, this.r1); }
    }
    this.blit(P.comp, this.lit); const T = P.taa.u, [H0, H1] = this.hist; T.tHist.value = H0.texture; T.uJit.value.set(jx / 2, jy / 2); T.uReset.value = this.reset > 0 ? 1 : 0; const cut = this.reset > 0; if (cut) this.reset--; this.blit(P.taa, H1); this.hist = [H1, H0]; F.tHist.value = H1.texture;
    F.uBlur.value = cut || dt <= 0 ? 0 : this.motion * Math.min(2.2, 0.0165 / Math.max(dt, 0.004)); this.uOn.value.w = this.rush || 0;
    if (this.bl.length) { this.blit(P.pre, this.bl[0]); P.dn.forEach((p, i) => this.blit(p, this.bl[i + 1])); r.autoClear = false; for (let i = P.up.length - 1; i >= 0; i--) this.blit(P.up[i], this.bl[i]); r.autoClear = true; }
    F.uExp.value = this.exposure ?? 1; F.uT.value = (U.uTime.value * 7.13) % 10; this.blit(P.fin, null);
  }
}
