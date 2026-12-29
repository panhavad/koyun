// Characters: Microsoft Rocketbox (MIT). Props: Poly Haven (CC0). Output: meshopt-compressed GLB + WebP atlases.
globalThis.self = globalThis; globalThis.window = globalThis;
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(v) {} }) };
globalThis.FileReader = class { readAsArrayBuffer(b) { b.arrayBuffer().then(r => { this.result = r; this.onloadend?.(); }); } readAsDataURL(b) { b.arrayBuffer().then(r => { this.result = 'data:' + b.type + ';base64,' + Buffer.from(r).toString('base64'); this.onloadend?.(); }); } };
import sharp from 'sharp'; import fs from 'fs'; import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js'; import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { NodeIO, PropertyType } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplify, quantize, meshopt, prune, dedup, join, flatten } from '@gltf-transform/functions'; import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import { dl } from './assets.mjs';
await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const OUT = '../client/public/assets/models/', H = { 'User-Agent': 'koyun-game-builder' };
function tga(b) { const w = b.readUInt16LE(12), h = b.readUInt16LE(14), n = b[16] / 8, top = b[17] & 32, o = 18 + b[0]; if (b[2] !== 2) throw new Error('tga type ' + b[2]); const out = Buffer.alloc(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const s = o + ((top ? y : h - 1 - y) * w + x) * n, d = (y * w + x) * 4; out[d] = b[s + 2]; out[d + 1] = b[s + 1]; out[d + 2] = b[s]; out[d + 3] = n > 3 ? b[s + 3] : 255; } return sharp(out, { raw: { width: w, height: h, channels: 4 } }); }
const AV = { a: ['Male_Adult_14', 'm012'], b: ['Male_Adult_09', 'm017'], c: ['Male_Adult_10', 'm024'], d: ['Male_Adult_20', 'm027'], e: ['Female_Adult_12', 'f012'], f: ['Female_Adult_03', 'f003'] };
const base = 'https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/master/Assets/Avatars/Adults/';
for (const [k, [n, p]] of Object.entries(AV)) {
  const get = f => dl(`${base}${n}/${f}`), tex = async f => tga(await get('Textures/' + p + '_' + f + '.tga'));
  const png = (s, w, h) => s.resize(w, h).png().toBuffer(); let op = null; try { op = await tex('opacity_color'); } catch { }
  const comp = async (a, b, c, bg) => sharp({ create: { width: 1536, height: 1024, channels: 4, background: bg } }).composite([{ input: await png(a, 1024, 1024), left: 0, top: 0 }, { input: await png(b, 512, 512), left: 1024, top: 0 }, ...(c ? [{ input: await png(c, 512, 512), left: 1024, top: 512 }] : [])]);
  await (await comp(await tex('body_color'), await tex('head_color'), op, { r: 40, g: 30, b: 25, alpha: 0 })).webp({ quality: 80, exact: true }).toFile(`${OUT}av_${k}_d.webp`);
  await sharp(await (await comp((await tex('body_normal')).removeAlpha(), (await tex('head_normal')).removeAlpha(), null, { r: 128, g: 128, b: 255, alpha: 1 })).png().toBuffer()).removeAlpha().resize(1152, 768).webp({ quality: 80 }).toFile(`${OUT}av_${k}_n.webp`);
  const fb = await get(`Export/${n}.fbx`); const g = new FBXLoader().parse(fb.buffer.slice(fb.byteOffset, fb.byteOffset + fb.length), ''); const meshes = []; g.traverse(o => o.isSkinnedMesh && meshes.push(o)); [...g.children].forEach(c => c.isLight && g.remove(c));
  if (k === 'a') { const bones = []; g.traverse(o => o.isBone && bones.push(o.name));  console.log('meshes', meshes.map(m => m.name + ':' + [].concat(m.material).map(x => x.name)).join(), 'scale', g.scale.x); }
  const m = meshes[0], geo = m.geometry, mats = [].concat(m.material), uv = geo.attributes.uv; const seen = new Uint8Array(uv.count);
  for (const gr of (geo.groups.length ? geo.groups : [{ start: 0, count: uv.count, materialIndex: 0 }])) { const nm = mats[gr.materialIndex].name.toLowerCase(), kind = /opac/.test(nm) ? 2 : /head/.test(nm) ? 1 : 0; for (let i = gr.start; i < gr.start + gr.count; i++) { if (seen[i]) continue; seen[i] = 1; let u = uv.getX(i), v = 1 - uv.getY(i); u -= Math.floor(u); v -= Math.floor(v); if (kind === 0) uv.setXY(i, u * 2 / 3, v); else uv.setXY(i, 2 / 3 + u / 3, v * .5 + (kind === 2 ? .5 : 0)); } }
  geo.clearGroups(); for (const a of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv', 'skinIndex', 'skinWeight'].includes(a)) geo.deleteAttribute(a); geo.morphAttributes = {}; m.material = new THREE.MeshStandardMaterial({ name: 'av' }); g.animations = []; m.name = 'body';
  const glb = await new Promise((res, rej) => new GLTFExporter().parse(g, res, rej, { binary: true })); const doc = await io.readBinary(new Uint8Array(glb));
  await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: .7, error: .002 }), prune({ keepAttributes: true }), meshopt({ encoder: MeshoptEncoder, level: 'medium' })); await io.write(`${OUT}av_${k}.glb`, doc);
  const lo = await io.readBinary(new Uint8Array(glb)); await lo.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: .14, error: .02 }), prune({ keepAttributes: true }), meshopt({ encoder: MeshoptEncoder, level: 'medium' })); await io.write(`${OUT}lo_${k}.glb`, lo);
  const pr = doc.getRoot().listMeshes()[0].listPrimitives()[0]; console.log(k, n, 'tris', pr.getIndices().getCount() / 3, fs.statSync(`${OUT}av_${k}.glb`).size);
}
const PROPS = { chair: ['plastic_monobloc_chair_01', .5, 512], sack: ['cement_bag', 1, 512], car: ['covered_car', .45, 512], crate: ['wooden_crate_01', .3, 512], jerry: ['plastic_jerrycan', .35, 256], tyre: ['old_tyre', .5, 256] };
for (const [k, [id, ratio, ts]] of Object.entries(PROPS)) {
  const f = (await fetch('https://api.polyhaven.com/files/' + id, { headers: H }).then(r => r.json())).gltf['1k'].gltf; const dir = 'raw/ph/' + id + '/'; for (const [p, v] of [[id + '.gltf', f], ...Object.entries(f.include)]) { fs.mkdirSync((dir + p).replace(/[^/]+$/, ''), { recursive: true }); fs.writeFileSync(dir + p, await dl(v.url)); }
  const doc = await io.read(dir + id + '.gltf'); for (const t of doc.getRoot().listTextures()) t.setImage(await sharp(t.getImage()).resize(ts, ts).webp({ quality: 78 }).toBuffer()).setMimeType('image/webp');
  (await import('@gltf-transform/extensions')); doc.createExtension((await import('@gltf-transform/extensions')).EXTTextureWebP).setRequired(true);
  await doc.transform(dedup(), flatten(), join(), weld(), simplify({ simplifier: MeshoptSimplifier, ratio, error: .01 }), prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' })); await io.write(`${OUT}${k}.glb`, doc);
  console.log(k, doc.getRoot().listMeshes().flatMap(m => m.listPrimitives()).map(p => p.getIndices().getCount() / 3).join('+'), fs.statSync(`${OUT}${k}.glb`).size);
}


