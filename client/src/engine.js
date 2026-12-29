import * as THREE from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

export const QUALITY = {
  low: { label: 'Low', dpr: 1.3, min: 0.5, msaa: 2, shadow: 1024, shadowFar: 60, skip: 2, ao: 0, ssr: 0, rays: 0, bloom: 3, tex: '_s', far: 420, detail: 0.35, crowd: 0.3, aniso: 2 },
  medium: { label: 'Medium', dpr: 1.25, min: 0.55, msaa: 2, shadow: 1536, shadowFar: 80, skip: 2, ao: 7, ssr: 0, rays: 1, bloom: 4, tex: '_s', far: 620, detail: 0.65, crowd: 0.6, aniso: 4 },
  high: { label: 'High', dpr: 1.5, min: 0.7, msaa: 4, shadow: 2048, shadowFar: 120, ao: 11, ssr: 1, rays: 1, bloom: 5, tex: '', far: 900, detail: 1, crowd: 1, aniso: 8 },
  ultra: { label: 'Ultra', dpr: 2, min: 0.85, msaa: 4, shadow: 3072, shadowFar: 170, ao: 18, ssr: 1, rays: 1, bloom: 6, tex: '', far: 1400, detail: 1, crowd: 1, aniso: 16 },
};

/** yaw turns the captured sky so the sun stands over the river to the south-east and lights the quay and its shopfronts. */
const SKY = {
  golden: { yaw: -0.75, sun: 7.2, env: 0.72, hemi: 0.45, exposure: 1.06, rise: 0.44, fog: 0.0015, fogH: 0.022, fogTint: [0.82, 0.76, 0.68], fogSun: [1.75, 1.3, 0.85], wet: 0.12, dust: 1, bg: 0.95 },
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
  uFog: { value: new THREE.Vector2(0.002, 0.02) }, uWet: { value: 0 }, uDust: { value: 1 },
};

export const FOG_GLSL = /* glsl */`
uniform vec3 uSunDir,uFogCol,uFogSun; uniform vec2 uFog;
vec3 airlight(vec3 c, vec3 wp){ vec3 V=wp-cameraPosition; float d=length(V); V/=max(d,1e-3); float hh=exp(-max(wp.y,0.)*uFog.y);
 float f=1.-exp(-pow(d*uFog.x,1.2)*mix(.5,1.,hh)); return mix(c, mix(uFogCol,uFogSun,pow(max(dot(V,uSunDir),0.),9.)*.6), f); }`;

const QUAD_VS = `out vec2 v; void main(){ v=vec2((gl_VertexID<<1)&2, gl_VertexID&2); gl_Position=vec4(v*2.-1.,0.,1.); }`;
const HEAD = `precision highp float; precision highp int; in vec2 v; layout(location=0) out vec4 o;`;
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
  ssr: `${DEPTH} uniform sampler2D tMain; uniform vec3 uUp; uniform vec2 uPr; uniform vec2 uPx;
  void main(){ float m=1.-textureLod(tMain,v,0.).a; if(m<.04){o=vec4(0.);return;} vec3 p=VP(v); vec3 V=normalize(p),r=reflect(V,normalize(uUp)); if(r.z>.35){o=vec4(0.);return;}
   float j=ign(gl_FragCoord.xy); float st=.12+(-p.z)*.012; vec3 q=p+r*st*(j+.3); vec2 hit=vec2(-1.); float t=0.;
   for(int i=0;i<30;i++){ q+=r*st; t+=st; st*=1.14; if(q.z>-.2)break; vec2 u=vec2(q.x*uPr.x,q.y*uPr.y)/-q.z*.5+.5; if(u.x<0.||u.x>1.||u.y<0.||u.y>1.)break; float z=Z(u),dz=-q.z-z;
    if(dz>0.&&dz<st*1.8+.25){ vec3 a=q-r*st/1.14,b=q; for(int k=0;k<5;k++){ vec3 c=(a+b)*.5; vec2 uc=vec2(c.x*uPr.x,c.y*uPr.y)/-c.z*.5+.5; if(-c.z>Z(uc)) b=c; else a=c; hit=uc; } break; } }
   if(hit.x<0.){o=vec4(0.);return;} vec2 e=smoothstep(vec2(0.),vec2(.12),hit)*smoothstep(vec2(0.),vec2(.12),1.-hit); float F=.03+.97*pow(1.-clamp(-dot(V,normalize(uUp)),0.,1.),4.);
   o=vec4(min(textureLod(tMain,hit,0.).rgb,vec3(6.)), m*e.x*e.y*clamp(F*1.5,0.,.92)); }`,
  pre: `uniform sampler2D tMain; uniform vec2 uPx; void main(){ vec3 s=vec3(0.); float w=0.; for(int i=0;i<4;i++){ vec2 k=vec2(i&1,i>>1)*2.-1.; vec3 c=min(textureLod(tMain,v+k*uPx,0.).rgb,vec3(24.)); float l=max(c.r,max(c.g,c.b)); c*=smoothstep(1.7,3.6,l); float q=1./(1.+l); s+=c*q; w+=q; } o=vec4(s/w,1.); }`,
  down: `uniform sampler2D t; uniform vec2 uPx; void main(){ vec3 s=texture(t,v).rgb*4.; for(int i=0;i<4;i++){ vec2 k=vec2(i&1,i>>1)*2.-1.; s+=texture(t,v+k*uPx).rgb; } o=vec4(s/8.,1.); }`,
  up: `uniform sampler2D t; uniform vec2 uPx; void main(){ vec3 s=vec3(0.); for(int i=0;i<4;i++){ vec2 k=vec2(i&1,i>>1)*2.-1.; s+=texture(t,v+k*uPx).rgb*2.; } s+=texture(t,v+vec2(2.*uPx.x,0.)).rgb+texture(t,v-vec2(2.*uPx.x,0.)).rgb+texture(t,v+vec2(0.,2.*uPx.y)).rgb+texture(t,v-vec2(0.,2.*uPx.y)).rgb; o=vec4(s/12.*.9,1.); }`,
  mask: `uniform highp sampler2D tDepth; uniform sampler2D tMain; void main(){ float d=textureLod(tDepth,v,0.).r; vec3 c=min(textureLod(tMain,v,0.).rgb,vec3(5.)); o=vec4(d>=.99999?c:vec3(0.),1.); }`,
  rays: `uniform sampler2D t; uniform vec2 uSun; uniform float uLen; void main(){ vec2 d=(uSun-v)*uLen/16.; float j=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584)))); vec2 p=v+d*j; vec3 s=vec3(0.); float w=1.,W=0.; for(int i=0;i<16;i++){ s+=texture(t,p).rgb*w; W+=w; w*=.95; p+=d; } o=vec4(s/W,1.); }`,
  final: `uniform sampler2D tMain,tAO,tSSR,tBloom,tRays; uniform vec4 uOn; uniform vec4 uP; uniform vec2 uRes; uniform float uExp,uT,uRay; uniform vec3 uLift,uGain; uniform highp sampler2D tDepth;
  vec3 aces(vec3 c){ c*=uExp/.6; c=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*c; c=(c*(c+.0245786)-.000090537)/(c*(.983729*c+.4329510)+.238081); return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*c,0.,1.); }
  float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233))+uT)*43758.5453); }
  void main(){ vec3 c=textureLod(tMain,v,0.).rgb;
   #ifdef SHARP
   vec2 px=1./uRes; vec3 n=textureLod(tMain,v+vec2(0.,px.y),0.).rgb+textureLod(tMain,v-vec2(0.,px.y),0.).rgb+textureLod(tMain,v+vec2(px.x,0.),0.).rgb+textureLod(tMain,v-vec2(px.x,0.),0.).rgb; vec3 sh=c+(c-n*.25)*.35; c=clamp(sh,min(c,n*.25)*.7,max(c,n*.25)*1.35);
   #endif
   if(uOn.x>.5){ vec4 a=texture(tAO,v); float ao=mix(1.,mix(.2,1.,a.r),exp(-a.g*.009)); c*=pow(vec3(ao),vec3(1.05,1.,.96)); }
   if(uOn.y>.5){ vec2 e=vec2(0.,1.6)/uRes; vec4 s=texture(tSSR,v)*.4+texture(tSSR,v+e)*.2+texture(tSSR,v-e)*.2+texture(tSSR,v+e*2.2)*.1+texture(tSSR,v-e*2.2)*.1; c=mix(c,s.rgb,clamp(s.a,0.,1.)); }
   c+=texture(tBloom,v).rgb*.2; if(uOn.z>.5) c+=texture(tRays,v).rgb*uRay;
   c=c*uGain+uLift*.012; float l=dot(c,vec3(.2126,.7152,.0722)); c=mix(vec3(l),c,1.04);
   c=aces(c); c=mix(c,c*c*(3.-2.*c),.12);
   vec2 q=v-.5; c*=1.-dot(q,q)*.42; c=pow(c,vec3(1./2.2)); l=dot(c,vec3(.3,.6,.1));
   c+=mix(vec3(-.006,.0,.010),vec3(.010,.004,-.008),l); c+=(h(gl_FragCoord.xy)-.5)*mix(.034,.012,l); o=vec4(c,1.); }`,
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
    this.scene = new THREE.Scene(); this.scene.matrixAutoUpdate = false;
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.35, 900);
    this.sun = new SunLight(0xffffff, 4); this.sun.castShadow = true; this.sun.shadow.radius = 2.6; this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.035; this.scene.add(this.sun);
    this.hemi = new THREE.HemisphereLight(0x9db8dc, 0x8a6a4c, 0.35); this.scene.add(this.hemi);
    this.quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3))); this.quad.frustumCulled = false; this.qcam = new THREE.Camera();
    this.black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); this.black.needsUpdate = true;
    this.scale = 1; this.ft = 16; this.adapt = 0; this.targets = []; this.pmrem = new THREE.PMREMGenerator(r);
    this.makeSky(); this.q = QUALITY.medium; this.cheap = false;
  }

  static guess() {
    const mob = matchMedia('(pointer:coarse)').matches, mem = navigator.deviceMemory || 8, cores = navigator.hardwareConcurrency || 4;
    let gpu = ''; try { const g = document.createElement('canvas').getContext('webgl2'), e = g.getExtension('WEBGL_debug_renderer_info'); gpu = g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER) || ''; g.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* fall through to conservative tier */ }
    if (mob) return /Apple|Adreno \(TM\) [78]|Mali-G[67]1[05]|Immortalis/i.test(gpu) && mem >= 4 ? 'medium' : 'low';
    if (/SwiftShader|llvmpipe|Basic Render/i.test(gpu)) return 'low';
    if (/RTX|RX [6-9]\d|Apple M|Arc/i.test(gpu)) return 'high';
    if (/Intel|UHD|Iris|Radeon\(TM\) (Vega|Graphics)/i.test(gpu)) return 'medium';
    return cores >= 8 ? 'high' : 'medium';
  }

  setQuality(name) {
    const q = (this.q = QUALITY[name] || QUALITY.medium); this.qName = name; this.camera.far = q.far * 1.6; this.camera.updateProjectionMatrix();
    const s = this.sun.shadow; if (s.mapSize.x !== q.shadow) { s.mapSize.set(q.shadow, q.shadow); s.map?.dispose(); s.map = null; } s.camera.far = q.shadowFar; this.scale = 1; this.resize(true);
  }

  resize(force) {
    const c = this.renderer.domElement, w = c.clientWidth || innerWidth, h = c.clientHeight || innerHeight, pr = Math.min(devicePixelRatio || 1, this.q.dpr) * this.scale;
    const W = Math.max(2, Math.round(w * pr)), H = Math.max(2, Math.round(h * pr)); if (!force && W === this.W && H === this.H) return;
    this.W = W; this.H = H; this.renderer.setPixelRatio(1); this.renderer.setSize(W, H, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.build();
  }

  build() {
    for (const t of this.targets) t.dispose(); this.targets = []; for (const p of Object.values(this.p || {})) for (const x of [].concat(p)) x.m.dispose();
    const { W, H, q } = this, rt = (w, h, type = THREE.HalfFloatType, o = {}) => { const t = new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), { type, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, ...o }); this.targets.push(t); return t; };
    const dt = new THREE.DepthTexture(W, H, THREE.UnsignedIntType); this.main = rt(W, H, THREE.HalfFloatType, { depthBuffer: true, depthTexture: dt, samples: q.msaa });
    const tm = { value: this.main.texture }, td = { value: dt }, uP = (this.uP = { value: new THREE.Vector4() }), v2 = (a, b) => ({ value: new THREE.Vector2(a, b) }), P = (this.p = {});
    if (q.ao) { const w = W >> 1, h = H >> 1; this.ao1 = rt(w, h); this.ao2 = rt(w, h); P.ao = new Pass(SHADERS.ao, { tDepth: td, uP, uPx: v2(1 / w, 1 / h), uProj: { value: 1 } }, { AO_N: q.ao }); P.abx = new Pass(SHADERS.aoblur, { t: { value: this.ao1.texture }, d: v2(1 / w, 0) }); P.aby = new Pass(SHADERS.aoblur, { t: { value: this.ao2.texture }, d: v2(0, 1 / h) }); }
    if (q.ssr) { this.ssr = rt(W >> 1, H >> 1); P.ssr = new Pass(SHADERS.ssr, { tDepth: td, tMain: tm, uP, uPx: v2(1 / W, 1 / H), uUp: { value: new THREE.Vector3() }, uPr: v2(1, 1) }); }
    if (q.rays) { const w = W >> 2, h = H >> 2; this.r1 = rt(w, h); this.r2 = rt(w, h); P.mask = new Pass(SHADERS.mask, { tDepth: td, tMain: tm }); P.ra = new Pass(SHADERS.rays, { t: { value: this.r1.texture }, uSun: v2(0, 0), uLen: { value: 0.85 } }); P.rb = new Pass(SHADERS.rays, { t: { value: this.r2.texture }, uSun: P.ra.u.uSun, uLen: { value: 0.12 } }); }
    this.bl = []; let w = W >> 1, h = H >> 1; for (let i = 0; i < q.bloom && w > 4 && h > 4; i++) { this.bl.push(rt(w, h)); w >>= 1; h >>= 1; }
    P.pre = new Pass(SHADERS.pre, { tMain: tm, uPx: v2(1 / W, 1 / H) }); P.dn = this.bl.slice(1).map((_, i) => new Pass(SHADERS.down, { t: { value: this.bl[i].texture }, uPx: v2(0.5 / this.bl[i + 1].width, 0.5 / this.bl[i + 1].height) }));
    P.up = this.bl.slice(1).map((b, i) => { const p = new Pass(SHADERS.up, { t: { value: b.texture }, uPx: v2(0.5 / b.width, 0.5 / b.height) }); p.m.blending = THREE.CustomBlending; p.m.blendSrc = p.m.blendDst = THREE.OneFactor; p.m.blendEquation = THREE.AddEquation; p.m.transparent = true; return p; });
    P.fin = new Pass(SHADERS.final, { tMain: tm, tDepth: td, tAO: { value: q.ao ? this.ao1.texture : this.black }, tSSR: { value: q.ssr ? this.ssr.texture : this.black }, tBloom: { value: this.bl[0]?.texture || this.black }, tRays: { value: q.rays ? this.r1.texture : this.black }, uOn: { value: new THREE.Vector4(q.ao ? 1 : 0, q.ssr ? 1 : 0, q.rays ? 1 : 0, 0) }, uP, uRes: v2(W, H), uExp: { value: 1 }, uT: { value: 0 }, uRay: { value: 0 }, uLift: { value: new THREE.Vector3(0.7, 0.9, 1.35) }, uGain: { value: new THREE.Vector3(1.03, 1, 0.965) } }, q.msaa || this.scale < 1 ? { SHARP: 1 } : {});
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
    this.sun.position.copy(U.uSunDir.value).multiplyScalar(100); const col = new THREE.Color(...M.color); if (name === 'monsoon') col.lerp(new THREE.Color(1, 0.8, 0.6), 0.6); this.sun.color.copy(col); this.sun.intensity = S.sun; this.hemi.intensity = S.hemi; this.skyU.uDisc.value.copy(col);
    U.uFogCol.value.setRGB(...M.horizon.map((h, i) => Math.min(1.1, h) * S.fogTint[i])); U.uFogSun.value.setRGB(...S.fogSun); U.uFog.value.set(S.fog, S.fogH); U.uWet.value = S.wet; U.uDust.value = S.dust; this.exposure = S.exposure; this.ray = name === 'midday' ? 0.02 : 0.055;
  }

  /** Holds frame time by trimming internal resolution before anything visible is dropped. */
  tune(dt) {
    if (dt > 0.2 || document.hidden) return; this.ft += (dt * 1000 - this.ft) * 0.05; this.adapt += dt; if (this.adapt < 1.2) return;
    if (this.ft > 23 && this.scale > this.q.min) { this.scale = Math.max(this.q.min, this.scale * 0.9); this.adapt = 0; this.resize(); } else if (this.ft < 14.5 && this.scale < 1 && this.adapt > 6) { this.scale = Math.min(1, this.scale * 1.06); this.adapt = 0; this.resize(); }
  }

  render(dt) {
    const r = this.renderer, c = this.camera, P = this.p, S = this.scene; this.n = (this.n || 0) + 1; if (this.q.skip) { this.sun.shadow.autoUpdate = false; this.sun.shadow.needsUpdate = this.n % this.q.skip === 0 || this.n < 4; } else this.sun.shadow.autoUpdate = true; U.uTime.value += dt; r.info.reset(); S.updateMatrixWorld(); c.updateMatrixWorld();
    r.setRenderTarget(this.main); r.clear(); r.render(S, c);
    const e = c.projectionMatrix.elements; this.uP.value.set(1 / e[0], 1 / e[5], c.near, c.far);
    if (P.ao) { P.ao.u.uProj.value = e[5] * 0.5; this.blit(P.ao, this.ao1); this.blit(P.abx, this.ao2); this.blit(P.aby, this.ao1); }
    if (P.ssr) { P.ssr.u.uUp.value.set(0, 1, 0).transformDirection(c.matrixWorldInverse); P.ssr.u.uPr.value.set(e[0], e[5]); this.blit(P.ssr, this.ssr); }
    const F = P.fin.u;
    if (P.mask) {
      const s = (this._s ||= new THREE.Vector3()).copy(U.uSunDir.value).multiplyScalar(500).add(c.position).project(c), f = (this._f ||= new THREE.Vector3()).set(0, 0, -1).applyQuaternion(c.quaternion).dot(U.uSunDir.value);
      const k = THREE.MathUtils.smoothstep(f, 0.2, 0.75) * this.ray; F.uRay.value = k; if (k > 0.002) { P.ra.u.uSun.value.set(s.x * 0.5 + 0.5, s.y * 0.5 + 0.5); this.blit(P.mask, this.r1); this.blit(P.ra, this.r2); this.blit(P.rb, this.r1); }
    }
    if (this.bl.length) { this.blit(P.pre, this.bl[0]); P.dn.forEach((p, i) => this.blit(p, this.bl[i + 1])); r.autoClear = false; for (let i = P.up.length - 1; i >= 0; i--) this.blit(P.up[i], this.bl[i]); r.autoClear = true; }
    F.uExp.value = this.exposure ?? 1; F.uT.value = (U.uTime.value * 7.13) % 10; this.blit(P.fin, null);
  }
}
