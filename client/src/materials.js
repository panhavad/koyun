import * as THREE from 'three';
import { U, FOG_GLSL } from './engine.js';

const texLoader = new THREE.TextureLoader(), cache = new Map();
export const opts = { suffix: '', aniso: 4, onLoad: null };
export const pending = [];

export function tex(url, srgb = false, repeat = true, flip = true) {
  if (cache.has(url)) return cache.get(url);
  const t = new THREE.Texture(); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = opts.aniso; t.flipY = flip;
  pending.push(texLoader.loadAsync(url).then(i => { t.image = i.image; t.needsUpdate = true; }));
  cache.set(url, t); return t;
}

const VARY = 'varying vec3 vWP; varying vec3 vOP; varying vec3 vWN;';
const NOISE = 'uniform sampler2D uNoise; uniform float uTime,uWet,uDust,uBias,uPh; float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }';
const RELIEF = `vec3 relief(vec3 n, float h, float k){ vec3 sx=dFdx(vWP),sy=dFdy(vWP),wn=inverseTransformDirection(n,viewMatrix); vec3 r1=cross(sy,wn),r2=cross(wn,sx); float det=dot(sx,r1); vec3 g=sign(det)*(dFdx(h)*r1+dFdy(h)*r2)*k; return normalize((viewMatrix*vec4(abs(det)*wn-g,0.)).xyz); }`;

/** Fragment snippets injected after the albedo/roughness lookups. Each may edit diffuseColor, roughnessFactor, metalnessFactor. */
const LAYERS = {
  // large-scale tone variation plus rain streaks, splash-back dust near the ground and settled dust on ledges
  weather: `{ vec4 n=texture2D(uNoise,vWP.xz*.021+vWP.y*.013), s=texture2D(uNoise,vec2((vWP.x+vWP.z)*.33,vWP.y*.022)), f=texture2D(uNoise,(vWP.xz+vWP.y)*.35);
   diffuseColor.rgb*=mix(.8,1.1,n.r); float wall=1.-abs(vWN.y); float st=smoothstep(.5,.82,s.r)*wall; diffuseColor.rgb*=1.-st*.34; diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.8,.84,.74),st*f.g*.6);
   float g=(1.-smoothstep(.0,1.5+n.r*1.2,vWP.y))*(.4+.6*f.r)*uDust; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.30,.175,.105),g*.55); float top=smoothstep(.55,.95,vWN.y)*uDust*smoothstep(.25,.7,f.r); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.33,.24,.17),top*.35);
   roughnessFactor=clamp(roughnessFactor*mix(.86,1.14,f.g)+g*.2+top*.2,.05,1.); }`,
  ground: `{ vec4 n=texture2D(uNoise,vWP.xz*.011), f=texture2D(uNoise,vWP.xz*.09); vec3 b=texture2D(map,vMapUv*.37+n.rg*.3).rgb; diffuseColor.rgb=mix(diffuseColor.rgb,b*diffuse,.45)*mix(.72,1.16,n.r); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.36,.24,.16),smoothstep(.35,.95,f.r)*.24*uDust);
   float w=smoothstep(.60,.72,n.r*.55+f.r*.45+uWet*.12)*uWet; vWet=w*.8; diffuseColor.rgb*=1.-.5*max(w,uWet*.55); roughnessFactor=mix(roughnessFactor*(1.-uWet*.35),.05,w); }`,
  road: `{ float lat=vR.x,s=vR.y,hw=vR.z,al=abs(lat); vec4 n=texture2D(uNoise,vWP.xz*.013), f=texture2D(uNoise,vWP.xz*.12), g=texture2D(uNoise,vWP.xz*.9);
   vec3 b=texture2D(map,vMapUv*.41+n.rg*.4).rgb; diffuseColor.rgb=mix(diffuseColor.rgb,b,.42)*vec3(1.42,1.37,1.32)*mix(.78,1.2,n.r);
   vec2 pc=vec2(floor(s/7.3),floor((lat+20.)/3.6)); float pr=h21(pc); vec2 pf=vec2(fract(s/7.3),fract((lat+20.)/3.6)); float patchy=step(.86,pr)*smoothstep(.04,.06,pf.x)*smoothstep(.96,.94,pf.x)*smoothstep(.05,.09,pf.y)*smoothstep(.95,.91,pf.y); diffuseColor.rgb*=1.-patchy*.34;
   float tr=exp(-pow((abs(abs(lat)-hw*.42)-.62)*2.4,2.)); diffuseColor.rgb*=1.-tr*.17*(.5+f.r); roughnessFactor*=1.-tr*.12;
   float crack=smoothstep(.93,.975,f.a*(.86+.2*n.g)); diffuseColor.rgb*=1.-crack*.42;
   float worn=smoothstep(.36,.6,f.r*.55+g.g*.45); float px=fwidth(lat)+.004; float dash=step(fract(s/7.5),.42);
   float cl=(1.-smoothstep(.065,.065+px,al))*dash*vR.w; float el=(1.-smoothstep(.055,.055+px,abs(al-(hw-.32))))*vR.w; float mk=max(cl,el)*worn; diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(.62,.60,.55),vec3(.66,.47,.12),step(al,.5)),mk*.82); roughnessFactor=mix(roughnessFactor,.62,mk);
   float d=clamp(smoothstep(hw*.62,hw,al+ (f.r-.5)*2.4)*.72+smoothstep(.62,.86,f.r)*.18,0.,.85)*uDust; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.37,.225,.14)*mix(.8,1.15,g.g),d*.72); roughnessFactor=mix(roughnessFactor,.96,d);
   float w=smoothstep(.545,.665,n.r*.42+f.r*.36+tr*.05+smoothstep(hw*.6,hw,al)*.09+uWet*.11)*smoothstep(0.,.15,uWet); vWet=w; diffuseColor.rgb*=1.-.56*max(w,uWet*.6); roughnessFactor=mix(roughnessFactor*(1.-uWet*.42),.035,w); }`,
  facade: `{ float K=vF.w; if(K>.5){ vec2 cell=floor(vF.xy), f=fract(vF.xy), w=fwidth(vF.xy)*.8+1e-4; float sd=h21(vec2(vF.z,3.7)), sd2=h21(vec2(vF.z,9.1)), r=h21(cell+vF.z*17.3), r2=h21(cell*1.7+vF.z*5.1); float wy=vWP.y;
    #define BX(a,b,c,d) (smoothstep(a-w.x,a+w.x,f.x)*(1.-smoothstep(b-w.x,b+w.x,f.x))*smoothstep(c-w.y,c+w.y,f.y)*(1.-smoothstep(d-w.y,d+w.y,f.y)))
    vec3 fr=mix(vec3(.30,.27,.22),vec3(.62,.60,.56),step(.45,sd2)); if(sd2>.8) fr=vec3(.08,.16,.13);
    if(cell.y<.5&&K<2.5){ float o=BX(.05,.95,-.1,.82); if(r<.62){ vec3 sc=mix(vec3(.30,.36,.40),mix(vec3(.12,.24,.36),vec3(.42,.40,.34),step(.6,r2)),step(.3,r2)); float rg=.5+.5*sin(f.y*170.); rg=mix(rg,.5,smoothstep(.004,.02,w.y)); vec4 q=texture2D(uNoise,vec2(vF.x*.35+vF.z,vF.y*.4)); sc*=mix(.62,1.05,rg)*mix(.7,1.1,q.r); sc=mix(sc,vec3(.20,.10,.055),smoothstep(.62,.8,q.g*.6+q.r*.4)*.75); diffuseColor.rgb=mix(diffuseColor.rgb,sc,o); roughnessFactor=mix(roughnessFactor,.55,o); metalnessFactor=mix(metalnessFactor,.35,o); }
      else { vec4 q=texture2D(uNoise,vec2(vF.x*.9+vF.z*3.,vF.y*1.4)); float shelf=step(.5,fract(f.y*5.))*smoothstep(.45,.75,q.g); vec3 inn=mix(vec3(.016,.014,.013),vec3(.20,.13,.08)*(.4+q.rgb),shelf*.5); diffuseColor.rgb=mix(diffuseColor.rgb,inn,o); fEm+=o*vec3(1.,.93,.78)*(.05+.22*smoothstep(.3,.8,f.y)*q.r)*step(.3,r2); roughnessFactor=mix(roughnessFactor,.85,o); }
      float lt=BX(.02,.98,.80,.86); diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*.5,lt); }
    else if(K<1.5){ float ww=mix(.24,.40,sd), y0=sd2>.55?.05:.30; float ou=BX(.5-ww-.035,.5+ww+.035,y0-.03,.80), inn=BX(.5-ww,.5+ww,y0,.77); float mu=1.-smoothstep(.010,.010+w.x,abs(f.x-.5)); mu=max(mu,1.-smoothstep(.012,.012+w.y,abs(f.y-.60)));
      float lou=.5+.5*sin(f.y*150.); lou=mix(lou,.5,smoothstep(.006,.03,w.y)); vec3 gl=mix(vec3(.020,.026,.030),vec3(.26,.22,.17),step(.72,r)*.55*(1.-f.y*.5)); if(r2>.70){ vec3 sh=mix(vec3(.11,.21,.18),vec3(.26,.17,.10),step(.5,sd)); gl=sh*mix(.45,1.05,lou); fG=max(fG,0.); } else fG=inn*(1.-mu);
      diffuseColor.rgb=mix(diffuseColor.rgb,fr,ou); diffuseColor.rgb=mix(diffuseColor.rgb,mix(gl,fr,mu),inn); diffuseColor.rgb*=1.-.55*inn*smoothstep(.62,.77,f.y); roughnessFactor=mix(roughnessFactor,mix(.6,.10,step(r2,.70)),inn*(1.-mu)); fN=(vec2(r,r2)-.5)*.05;
      float slab=1.-smoothstep(.0,.05,f.y); diffuseColor.rgb*=1.-.22*slab; float un=(1.-smoothstep(y0-.28,y0,f.y))*smoothstep(y0-.45,y0-.2,f.y)*BX(.5-ww,.5+ww,-.1,1.1); diffuseColor.rgb*=1.-.22*un*texture2D(uNoise,vec2(vF.x*3.1,vF.y*.2)).r; }
    else { float ax=1.-smoothstep(.018,.018+w.x,min(f.x,1.-f.x)), ay=1.-smoothstep(.02,.02+w.y,min(f.y,1.-f.y)); float sp=1.-smoothstep(.20,.20+w.y,f.y); vec3 gl=mix(vec3(.03,.055,.07),vec3(.05,.06,.05),sd)*mix(.7,1.4,r); if(K>2.5) gl=mix(gl,vec3(.05,.08,.10),.6); vec3 al=mix(vec3(.45),vec3(.20,.21,.22),step(.5,sd2)); float m=max(ax,ay); vec3 c=mix(gl,mix(diffuseColor.rgb,gl*1.6,step(2.5,K)),sp*.9); diffuseColor.rgb=mix(c,al,m); fG=(1.-m)*(1.-sp*.6); roughnessFactor=mix(.09,.42,max(m,sp*.7)); metalnessFactor=mix(0.,.5,m); fN=(vec2(r,r2)-.5)*.03; } } }`,
  // enamel over primer over steel: chips and scratches expose rust, grease collects low, dust settles on top faces
  paint: `{ vec3 P=vOP; vec3 an=abs(vON); vec2 q=an.x>max(an.y,an.z)?P.zy:an.y>an.z?P.xz:P.xy; vec4 a=texture2D(uNoise,q*1.1+P.x*.1), b=texture2D(uNoise,q*4.3), sc=texture2D(uNoise,vec2(q.x*1.4+q.y*.7,q.y*13.)); float wear=vM.z; bool rub=vM.w>1.5;
   bool pl=vM.w>.5&&!rub; if(pl) diffuseColor.rgb*=uPaint; roughnessFactor=vM.x*mix(.72,1.28,a.r)*(pl?1.-.45*uShine:1.); metalnessFactor=pl?max(vM.y,uShine):vM.y;
   if(rub){ float mud=smoothstep(.46,.86,a.r*.6+b.g*.5)*(.4+.5*uDust); diffuseColor.rgb=mix(diffuseColor.rgb*mix(.7,1.3,b.r),vec3(.20,.125,.08)*mix(.7,1.2,b.g),mud*.72); roughnessFactor=mix(.82,.98,mud); pH=-b.g*.6*mud; }
   else { vec4 e2=texture2D(uNoise,q*9.7); float wm=b.r*.38+e2.g*.3+a.r*.42+(wear-.5)*.2, ch=smoothstep(.735,.765,wm), pr=smoothstep(.70,.73,wm); vec3 rs=texture2D(uRust,q*1.6).rgb; diffuseColor.rgb*=mix(.84,1.08,a.r); diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*.6+.09,(pr-ch)*.8); diffuseColor.rgb=mix(diffuseColor.rgb,rs*vec3(.72,.6,.52),ch); roughnessFactor=mix(roughnessFactor,.88,ch); metalnessFactor=mix(metalnessFactor,.35,ch); pH=-ch*.7;
    float s1=smoothstep(.80,.86,sc.g)*wear; diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*1.35+.03,s1*.35); roughnessFactor=mix(roughnessFactor,.55,s1*.5);
    float gr=smoothstep(.55,.85,a.a*.7+b.r*.35)*(1.-smoothstep(.45,1.1,P.y))*wear; diffuseColor.rgb*=1.-gr*.6; roughnessFactor=mix(roughnessFactor,.38,gr*.5);
    float du=(smoothstep(.25,.95,vWN.y)*.62+.16)*uDust*smoothstep(.28,.74,a.r*.6+b.g*.45); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.40,.275,.185),du*.72); roughnessFactor=mix(roughnessFactor,.94,du); metalnessFactor*=1.-du*.8; } }`,
  dusty: `{ vec4 a=texture2D(uNoise,vWP.xz*.31+vWP.y*.27); diffuseColor.rgb*=mix(.82,1.12,a.r); float du=(smoothstep(.2,.95,vWN.y)*.5+.12)*uDust*smoothstep(.3,.75,a.r*.6+a.g*.45); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.38,.26,.175),du*.6); roughnessFactor=mix(roughnessFactor,.95,du); }`,
  leaf: `{ float n=texture2D(uNoise,vWP.xz*.035+vWP.y*.02).r; diffuseColor.rgb*=mix(vec3(.72,.80,.66),vec3(1.22,1.12,.86),n); }`,
  water: `{ vec2 p=vWP.xz; float t=uTime; vec4 a=texture2D(uNoise,p*.021+vec2(t*.008,t*.004)), b=texture2D(uNoise,p*.067-vec2(t*.011,-t*.009)), c=texture2D(uNoise,p*.24+vec2(t*.03,t*.02)); pH=a.r*2.4+b.r*1.1+c.g*.3; diffuseColor.rgb*=mix(.8,1.2,a.g); vWet=.6; roughnessFactor=.09; }`,
};

/** Wraps a MeshStandardMaterial with shared fog/weather code. `use` is a list of LAYERS. */
export function patch(m, use = [], extra = {}) {
  const has = k => use.includes(k), uniforms = extra.uniforms || {};
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U, uniforms);
    const vAttr = [has('facade') && 'attribute vec4 aF; varying vec4 vF;', has('road') && 'attribute vec4 aR; varying vec4 vR;', has('paint') && 'attribute vec4 aM; varying vec4 vM; varying vec3 vON;', extra.wind && 'uniform float uTime;'].filter(Boolean).join('\n');
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VARY}\n${vAttr}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n vOP=position; ${has('facade') ? 'vF=aF;' : ''} ${has('road') ? 'vR=aR;' : ''} ${has('paint') ? 'vM=aM; vON=normal;' : ''}
       ${extra.wind ? '{ vec3 o=vec3(0.);\n#ifdef USE_INSTANCING\n o=instanceMatrix[3].xyz;\n#endif\n float k=max(0.,transformed.y-1.5)*' + extra.wind.toFixed(4) + '; float t=uTime*1.3+o.x*.31+o.z*.27; transformed.x+=k*(sin(t)+.5*sin(t*2.7+position.y)); transformed.z+=k*.7*cos(t*.9+position.x*.4); }' : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
       { vec4 w=vec4(transformed,1.); vec3 nn=normal;\n#ifdef USE_INSTANCING\n w=instanceMatrix*w; nn=mat3(instanceMatrix)*nn;\n#endif\n vWP=(modelMatrix*w).xyz; vWN=normalize(mat3(modelMatrix)*nn); }`);
    const decl = `${VARY}\n${NOISE}\n${FOG_GLSL}\n${RELIEF}\n${has('facade') ? 'varying vec4 vF;' : ''}${has('road') ? 'varying vec4 vR;' : ''}${has('paint') ? 'varying vec4 vM; varying vec3 vON; uniform vec3 uPaint; uniform float uShine; uniform sampler2D uRust;' : ''}`;
    let f = s.fragmentShader.replace('#include <common>', `#include <common>\n${decl}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n float vWet=0.,pH=0.,fG=0.; vec2 fN=vec2(0.); vec3 fEm=vec3(0.);\n${use.map(k => LAYERS[k]).join('\n')}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        ${has('paint') ? 'normal=relief(normal,pH,.0016);' : ''}${has('water') ? 'normal=relief(normal,pH,.085/(1.+length(vViewPosition)*.012));' : ''}
        ${has('facade') ? 'if(fG>0.){ vec3 gn=normalize((viewMatrix*vec4(normalize(vWN+vec3(fN.x,fN.y,fN.x)),0.)).xyz); normal=normalize(mix(normal,gn,fG)); }' : ''}
        ${has('road') || has('ground') ? 'if(vWet>0.){ vec3 up=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz); normal=normalize(mix(normal,up,vWet*.96)); }' : ''}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance+=fEm;')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n gl_FragColor.rgb=airlight(gl_FragColor.rgb,vWP); ${has('road') || has('ground') || has('water') ? 'gl_FragColor.a=1.-vWet*.96;' : ''}`);
    if (has('leaf')) f = f.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n #if NUM_SUN_LIGHTS>0\n { vec3 Ld=normalize((viewMatrix*vec4(uSunDir,0.)).xyz); float tr=pow(max(dot(-geometryViewDir,Ld),0.),3.)*.9+.22*max(dot(-normal,Ld),0.); reflectedLight.directDiffuse+=diffuseColor.rgb*vec3(1.1,1.25,.45)*tr*directLight.color*.30; }\n #endif`);
    // one fetch for packed AO/roughness/metalness, and sharper mips to suit temporal upsampling
    const C = THREE.ShaderChunk, bias = t => t.replace(/texture2D\( (\w+), (\w+) \)/g, 'texture2D( $1, $2, uBias )');
    f = f.replace('#include <map_fragment>', bias(C.map_fragment)).replace('#include <normal_fragment_maps>', bias(C.normal_fragment_maps));
    if (m.roughnessMap && m.roughnessMap === m.aoMap) f = f.replace('#include <roughnessmap_fragment>', 'vec4 tARM=texture2D(roughnessMap,vRoughnessMapUv); float roughnessFactor=roughness*tARM.g;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=metalness*tARM.b;').replace('#include <aomap_fragment>', C.aomap_fragment.replace(/texture2D\( aoMap, vAoMapUv \)/, 'tARM'));
    if (extra.mover) f = f.replace('#include <opaque_fragment>', '#include <opaque_fragment>').replace(/gl_FragColor\.rgb=airlight\(gl_FragColor\.rgb,vWP\);/, '$& gl_FragColor.a=2.;');
    s.fragmentShader = f;
  };
  const key = use.join() + '|' + (extra.wind || 0) + '|' + (extra.key || '') + (extra.mover ? 'M' : '') + (m.roughnessMap && m.roughnessMap === m.aoMap ? 'P' : '');
  m.customProgramCacheKey = () => key; return m;
}

export function pbr(name, o = {}, use = ['weather'], extra) {
  const s = opts.suffix, b = `/assets/tex/${name}`, arm = tex(`${b}_m${s}.webp`), { nrm = 1, ao = 1, ...rest } = o;
  const m = new THREE.MeshStandardMaterial({ map: tex(`${b}_d${s}.webp`, true), normalMap: tex(`${b}_n${s}.webp`), roughnessMap: arm, metalnessMap: arm, aoMap: arm, roughness: 1, metalness: 1, ...rest });
  m.normalScale.set(nrm, nrm); m.aoMapIntensity = ao; return patch(m, use, extra);
}

export function paintMaterial(color = 0xffffff, mover = false, shine = 0) {
  const u = { uPaint: { value: new THREE.Color(color) }, uShine: { value: shine }, uRust: { value: tex(`/assets/tex/rust_d${opts.suffix}.webp`, true) } };
  const m = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0 }), ['paint'], { uniforms: u, mover }); m.userData.paint = u.uPaint; return m;
}

export function leafMaterial(url, wind = 0.012) {
  const m = new THREE.MeshStandardMaterial({ map: tex(url, true, false), alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.82, metalness: 0, color: 0xc4cba6, envMapIntensity: 0.7 });  m.shadowSide = THREE.DoubleSide; return patch(m, ['leaf'], { wind });
}

export const std = (o, use = ['dusty'], mover = false) => patch(new THREE.MeshStandardMaterial(o), use, { mover });

/** three.js re-derives a program whenever one material alternates between instanced, skinned and plain meshes. These keep them apart. */
const depth = () => new THREE.MeshDepthMaterial();
export const DEPTH = { instanced: depth(), skinned: depth() };
export function split(mesh) { if (!mesh.material.alphaTest) mesh.customDepthMaterial = mesh.isInstancedMesh ? DEPTH.instanced : DEPTH.skinned; return mesh; }

/** Growable merged geometry. All positions in metres; `uvs` in metres are scaled by the material's tile size. */
export class Geo {
  constructor(extra = 0) { this.p = []; this.n = []; this.u = []; this.c = []; this.x = []; this.i = []; this.k = extra; this.m = null; this.col = [1, 1, 1]; this.e = [0, 0, 0, 0]; }
  get empty() { return !this.i.length; }
  color(c, v = 1) { if (typeof c === 'number') { const q = Geo.tmp.setHex(c); this.col = [q.r * v, q.g * v, q.b * v]; } else this.col = c.map(x => x * v); return this; }
  ext(a, b, c, d) { this.e = [a, b, c, d]; return this; }
  vert(x, y, z, nx, ny, nz, u, v, e) {
    if (this.m) { const q = this.m.elements, X = q[0] * x + q[4] * y + q[8] * z + q[12], Y = q[1] * x + q[5] * y + q[9] * z + q[13], Z = q[2] * x + q[6] * y + q[10] * z + q[14], A = q[0] * nx + q[4] * ny + q[8] * nz, B = q[1] * nx + q[5] * ny + q[9] * nz, C = q[2] * nx + q[6] * ny + q[10] * nz, l = Math.hypot(A, B, C) || 1; x = X; y = Y; z = Z; nx = A / l; ny = B / l; nz = C / l; }
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.u.push(u, v); this.c.push(...this.col); if (this.k) this.x.push(...(e || this.e)); return this.p.length / 3 - 1;
  }
  quad(a, b, c, d, uv, ex) {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]]; let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; const l = Math.hypot(...n) || 1; n = n.map(v => v / l);
    const U2 = uv || [0, 0, Math.hypot(...e1), 0, Math.hypot(...e1), Math.hypot(...e2), 0, Math.hypot(...e2)], q = [a, b, c, d].map((P, i) => this.vert(...P, ...n, U2[i * 2], U2[i * 2 + 1], ex && ex[i])); this.i.push(q[0], q[1], q[2], q[0], q[2], q[3]); return this;
  }
  tri(a, b, c, s = 1) { const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], l = Math.hypot(...n) || 1; const q = [a, b, c].map(P => this.vert(...P, n[0] / l, n[1] / l, n[2] / l, (P[0] + P[1] * 0.3) * s, (P[2] + P[1] * 0.7) * s)); this.i.push(...q); return this; }
  box(cx, cy, cz, w, h, d, ry = 0, skip = '') {
    const c = Math.cos(ry), s = Math.sin(ry), P = (x, y, z) => [cx + x * c + z * s, cy + y, cz - x * s + z * c]; w /= 2; h /= 2; d /= 2;
    this.quad(P(-w, -h, d), P(w, -h, d), P(w, h, d), P(-w, h, d)); this.quad(P(w, -h, -d), P(-w, -h, -d), P(-w, h, -d), P(w, h, -d)); this.quad(P(w, -h, d), P(w, -h, -d), P(w, h, -d), P(w, h, d)); this.quad(P(-w, -h, -d), P(-w, -h, d), P(-w, h, d), P(-w, h, -d)); this.quad(P(-w, h, d), P(w, h, d), P(w, h, -d), P(-w, h, -d));
    if (!skip.includes('b')) this.quad(P(-w, -h, -d), P(w, -h, -d), P(w, -h, d), P(-w, -h, d)); return this;
  }
  /** Surface of revolution around Y: prof = [[r, y], ...] bottom to top. */
  lathe(cx, cy, cz, prof, seg = 12, sq = 0) {
    seg = Math.max(Math.min(seg, Geo.least), Math.round(seg * Geo.round)); let v = 0; const base = this.p.length / 3, ring = seg + 1;
    prof.forEach(([r, y], j) => { const a = prof[Math.max(0, j - 1)], b = prof[Math.min(prof.length - 1, j + 1)]; let nr = b[1] - a[1], ny = -(b[0] - a[0]); const l = Math.hypot(nr, ny) || 1; nr /= l; ny /= l; if (j) v += Math.hypot(r - prof[j - 1][0], y - prof[j - 1][1]); for (let i = 0; i <= seg; i++) { const t = i / seg * 6.28318531 + (sq ? Math.PI / seg : 0), x = Math.cos(t), z = Math.sin(t); this.vert(cx + x * r, cy + y, cz + z * r, x * nr, ny, z * nr, i / seg * 6.283 * Math.max(0.15, prof[0][0]), v); } });
    for (let j = 0; j < prof.length - 1; j++) { const [r0, y0] = prof[j], [r1, y1] = prof[j + 1]; if (Math.abs(r0 - r1) + Math.abs(y0 - y1) < 1e-6) continue; for (let i = 0; i < seg; i++) { const a = base + j * ring + i, b = a + ring; if (r0 > 1e-6) this.i.push(a, b, a + 1); if (r1 > 1e-6) this.i.push(b, b + 1, a + 1); } } return this;
  }
  tube(a, b, r, seg = 8, r2 = r, open = false) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), L = d.length(); if (L < 1e-5) return this; const m = new THREE.Matrix4().compose(A, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(1, 1, 1)), old = this.m; this.m = old ? old.clone().multiply(m) : m; this.lathe(0, 0, 0, open ? [[r, 0], [r2, L]] : [[0, 0], [r, 0], [r, 0], [r2, L], [r2, L], [0, L]], seg); this.m = old; return this;
  }
  path(pts, r, seg = 8) { for (let i = 1; i < pts.length; i++) { this.tube(pts[i - 1], pts[i], r, seg); if (i < pts.length - 1 && r > 0.012) this.ball(pts[i], r, Math.min(seg, 6)); } return this; }
  ball(c, r, seg = 8, sy = 1) { const n = Math.max(4, seg >> 1); return this.lathe(c[0], c[1], c[2], Array.from({ length: n + 1 }, (_, i) => { const t = -Math.PI / 2 + Math.PI * i / n; return [Math.cos(t) * r, Math.sin(t) * r * sy]; }), seg); }
  add(geo, m) { const P = geo.attributes.position, N = geo.attributes.normal, V = geo.attributes.uv, b = this.p.length / 3, o = this.m; this.m = o && m ? o.clone().multiply(m) : m || o; for (let i = 0; i < P.count; i++) this.vert(P.getX(i), P.getY(i), P.getZ(i), N.getX(i), N.getY(i), N.getZ(i), V ? V.getX(i) : 0, V ? V.getY(i) : 0); if (geo.index) for (const i of geo.index.array) this.i.push(b + i); else for (let i = 0; i < P.count; i++) this.i.push(b + i); this.m = o; return this; }
  build(scale = 1, name = 'aM') {
    const g = new THREE.BufferGeometry(), n = this.p.length / 3; g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(Int8Array.from(this.n, v => Math.round(v * 127)), 3, true)); g.setAttribute('uv', new THREE.Float32BufferAttribute(scale === 1 ? this.u : this.u.map(v => v * scale), 2));
    g.setAttribute('color', new THREE.BufferAttribute(Uint8Array.from(this.c, v => Math.max(0, Math.min(255, Math.round(Math.sqrt(v) * 255)))), 3, true)); if (this.k) g.setAttribute(name, new THREE.Float32BufferAttribute(this.x, 4)); g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1)); g.computeBoundingSphere(); return g;
  }
}
Geo.tmp = new THREE.Color();
Geo.round = 1; Geo.least = 5;

// vertex colours are stored gamma-ish (sqrt) in 8 bits to avoid banding in dark tones
THREE.ShaderChunk.color_vertex = THREE.ShaderChunk.color_vertex.replace(/vColor\.rgb \*= color;|vColor \*= vec4\( color, 1\.0 \);|vColor \*= color;/g, m => (m.includes('rgb') ? 'vColor.rgb *= color*color;' : m.includes('vec4') ? 'vColor *= vec4( color*color, 1.0 );' : 'vColor *= color;'));
