// Downloads CC0 (Poly Haven) and MIT (Microsoft Rocketbox) sources and bakes compact web assets.
import sharp from 'sharp'; import fs from 'fs'; import path from 'path';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'; import { FloatType } from 'three';
const H = { 'User-Agent': 'koyun-game-builder' }, OUT = '../client/public/assets/', RAW = 'raw/dl/'; fs.mkdirSync(RAW, { recursive: true });
export async function dl(url) { const f = RAW + url.split('/').slice(-3).join('_'); if (fs.existsSync(f)) return fs.readFileSync(f); for (let k = 0; ; k++) { try { const r = await fetch(url, { headers: H }); if (!r.ok) throw new Error(r.status + ' ' + url); const b = Buffer.from(await r.arrayBuffer()); fs.writeFileSync(f, b); return b; } catch (e) { if (k > 3) throw e; await new Promise(r => setTimeout(r, 1500)); } } }
const files = id => fetch('https://api.polyhaven.com/files/' + id, { headers: H }).then(r => r.json());
// name -> [id, tintable (normalise albedo to a pale neutral so it can be painted)]
const TEX = { asphalt: ['asphalt_02'], dirt: ['red_laterite_soil_stones'], plaster: ['white_rough_plaster', .82, .42], concrete: ['concrete_wall_008'], paving: ['square_concrete_pavers'], tiles: ['clay_roof_tiles_02'], sheet: ['box_profile_metal_sheet', .8], shutter: ['painted_metal_shutter', .8], wood: ['weathered_brown_planks'], rust: ['rust_coarse_01'], palmbark: ['palm_tree_bark'], bark: ['bark_brown_02'], grass: ['leafy_grass'] };
async function textures() {
  for (const [n, [id, tint, soft]] of Object.entries(TEX)) {
    const f = await files(id); const g = k => dl(f[k]['1k'].jpg.url); const [d, no, arm] = await Promise.all([g('Diffuse'), g('nor_gl'), g('arm')]);
    for (const [suf, s] of [['', 1024], ['_s', 512]]) {
      let a = sharp(d).resize(s, s);
      if (tint) { const st = await sharp(d).greyscale().stats(); a = a.greyscale().linear(tint * 255 / st.channels[0].mean * .92, 0).toColourspace('srgb'); if (soft) a = sharp(await a.png().toBuffer()).linear(soft, tint * 255 * .92 * (1 - soft)); }
      await a.webp({ quality: 76 }).toFile(`${OUT}tex/${n}_d${suf}.webp`);
      await sharp(no).resize(s, s).webp({ quality: 82 }).toFile(`${OUT}tex/${n}_n${suf}.webp`);
      await sharp(arm).resize(s / 2, s / 2).webp({ quality: 74 }).toFile(`${OUT}tex/${n}_m${suf}.webp`);
    } console.log('tex', n);
  }
}
const SKY = { golden: ['qwantani_late_afternoon_puresky', [.30, .24, .18]], midday: ['kloofendal_48d_partly_cloudy_puresky', [.30, .27, .23]], monsoon: ['kloppenheim_06_puresky', [.16, .14, .13]] };
async function skies() {
  const meta = {};
  for (const [n, [id, gnd]] of Object.entries(SKY)) {
    const f = await files(id); const b4 = await dl(f.hdri['4k'].hdr.url); const l = new HDRLoader(); l.setDataType(FloatType); const im = l.parse(b4.buffer.slice(b4.byteOffset, b4.byteOffset + b4.length)); const { width: w, height: h, data } = im;
    let best = 0, sx = 0, sy = 0, sw = 0; for (let y = 0; y < h / 2; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, L = data[i] * .21 + data[i + 1] * .72 + data[i + 2] * .07; if (L > best) best = L; }
    let col = [0, 0, 0]; for (let y = 0; y < h / 2; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, L = data[i] * .21 + data[i + 1] * .72 + data[i + 2] * .07; if (L > best * .5) { sx += x * L; sy += y * L; sw += L; for (let k = 0; k < 3; k++) col[k] += data[i + k]; } }
    const u = sx / sw / w, v = sy / sw / h; const phi = (u - .5) * 2 * Math.PI, th = (.5 - v) * Math.PI; const mx = Math.max(...col);
    const hor = [0, 0, 0]; let hn = 0; for (let y = Math.floor(h * .46); y < h * .495; y += 2) for (let x = 0; x < w; x += 8) { const i = (y * w + x) * 4; hn++; for (let k = 0; k < 3; k++) hor[k] += Math.min(6, data[i + k]); }
    meta[n] = { sun: [Math.cos(th) * Math.cos(phi), Math.sin(th), Math.cos(th) * Math.sin(phi)].map(q => +q.toFixed(4)), color: col.map(c => +(c / mx).toFixed(3)), peak: +best.toFixed(1), horizon: hor.map(c => +(c / hn).toFixed(3)) };
    const rows = Math.round(h * .53), K = 5, ldr = Buffer.alloc(w * rows * 3); for (let i = 0; i < w * rows; i++) for (let k = 0; k < 3; k++) ldr[i * 3 + k] = Math.round(255 * Math.pow(Math.min(1, data[i * 4 + k] / K), 1 / 2.4));
    await sharp(ldr, { raw: { width: w, height: rows, channels: 3 } }).webp({ quality: 94, smartSubsample: true }).toFile(`${OUT}sky/${n}.webp`); await sharp(ldr, { raw: { width: w, height: rows, channels: 3 } }).resize(2048).webp({ quality: 92, smartSubsample: true }).toFile(`${OUT}sky/${n}_s.webp`);
    // IBL: sun removed (it is the analytic key light), lower hemisphere replaced by sun-lit ground bounce
    const W = 256, HH = 128, s = w / W, out = Buffer.alloc(W * HH * 4); const up = [0, 0, 0]; for (let y = 0; y < HH / 2; y++) for (let x = 0; x < W; x++) { const c = [0, 0, 0]; for (let j = 0; j < s; j += 2) for (let i2 = 0; i2 < s; i2 += 2) { const i = ((y * s + j) * w + x * s + i2) * 4; for (let k = 0; k < 3; k++) c[k] += Math.min(9, data[i + k]); } const nn = (s / 2) ** 2; for (let k = 0; k < 3; k++) { c[k] /= nn; up[k] += c[k] * 2 / (W * HH); } put(out, (y * W + x) * 4, c); }
    for (let y = HH / 2; y < HH; y++) for (let x = 0; x < W; x++) put(out, (y * W + x) * 4, gnd.map((g, k) => g * (up[k] * 1.1 + 1.6 * col[k] / mx * Math.max(.15, Math.sin(th)))));
    fs.writeFileSync(`${OUT}sky/${n}.hdr`, Buffer.concat([Buffer.from(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${HH} +X ${W}\n`), rle(out, W, HH)])); console.log('sky', n, JSON.stringify(meta[n]));
  } fs.writeFileSync(OUT + 'sky/sky.json', JSON.stringify(meta));
}
function put(o, i, c) { const m = Math.max(...c); if (m < 1e-32) return; const e = Math.floor(Math.log2(m)) + 1, f = 256 / 2 ** e; for (let k = 0; k < 3; k++) o[i + k] = Math.min(255, c[k] * f); o[i + 3] = e + 128; }
function rle(o, W, HH) { const parts = []; for (let y = 0; y < HH; y++) { parts.push(Buffer.from([2, 2, W >> 8, W & 255])); for (let k = 0; k < 4; k++) for (let x = 0; x < W; x += 128) { const n = Math.min(128, W - x), b = Buffer.alloc(n + 1); b[0] = n; for (let j = 0; j < n; j++) b[1 + j] = o[(y * W + x + j) * 4 + k]; parts.push(b); } } return Buffer.concat(parts); }
let sd = 7; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
async function foliage() {
  const f = await files('island_tree_02'), inc = f.gltf['1k'].gltf.include, url = re => Object.entries(inc).find(([k]) => re.test(k))?.[1].url; const L = await dl(url(/leaves_diff/)); 
  const raw = await sharp(L).resize(1024, 1024).removeAlpha().raw().toBuffer(), rgba = Buffer.alloc(1024 * 1024 * 4); for (let i = 0; i < 1024 * 1024; i++) { const r = raw[i * 3], g = raw[i * 3 + 1], b = raw[i * 3 + 2]; rgba[i * 4] = r; rgba[i * 4 + 1] = g; rgba[i * 4 + 2] = b; rgba[i * 4 + 3] = Math.max(0, Math.min(255, (Math.max(r, g, b) - 26) * 9)); }
  const boxes = [[5, 15, 125, 380], [150, 15, 185, 385], [340, 20, 130, 320], [500, 15, 140, 300], [690, 15, 140, 380], [20, 640, 170, 380], [210, 590, 160, 430], [415, 620, 145, 400]]; const leaves = []; for (const [x, y, w, h] of boxes) leaves.push(await sharp(rgba, { raw: { width: 1024, height: 1024, channels: 4 } }).extract({ left: x, top: y, width: w, height: h }).png().toBuffer());
  const comp = []; const N = 1024; for (let i = 0; i < 210; i++) { const a = R() * 6.283, r = Math.sqrt(R()) * .36 * N, sc = .3 + R() * .2, br = .5 + .62 * (i / 210) + R() * .1; const l = leaves[Math.floor(R() * leaves.length)], m = await sharp(l).metadata(); const b = await sharp(l).resize(Math.round(m.width * sc)).modulate({ brightness: br, saturation: .85 }).rotate(a * 57.3 + 90 + (R() - .5) * 90, { background: { r: 40, g: 60, b: 20, alpha: 0 } }).png().toBuffer(); const q = await sharp(b).metadata(); comp.push({ input: b, left: Math.round(N / 2 + Math.cos(a) * r - q.width / 2), top: Math.round(N / 2 + Math.sin(a) * r - q.height / 2) }); }
  const inb = c => c.left >= 0 && c.top >= 0 && c.left < N - 160 && c.top < N - 160; const png = await sharp({ create: { width: N, height: N, channels: 4, background: { r: 62, g: 84, b: 30, alpha: 0 } } }).composite(comp.filter(inb)).png().toBuffer(); await bleed(png, N, `${OUT}tex/leaf.webp`);
  // coconut / sugar-palm frond: rachis with drooping leaflets, shaded from the scanned leaf colours
  let s = ''; for (let i = 0; i < 84; i++) { const t = i / 84, y = 20 + t * 960, len = (Math.sin(Math.min(1, t * 1.25 + .12) * Math.PI) * .75 + .22) * 235; for (const sg of [-1, 1]) { const j = (R() - .5) * 26, g = 96 + R() * 46, br = R() < .1; const c = br ? `rgb(${150 + R() * 30},${128 + R() * 20},70)` : `rgb(${g * .66},${g},${g * .34})`; s += `<path d="M256 ${y} Q${256 + sg * len * .5} ${y - 6 + j} ${256 + sg * len} ${y - 52 + j} Q${256 + sg * len * .5} ${y + 9 + j} 256 ${y + 9}Z" fill="${c}"/>`; } } s += '<path d="M251 1010 L254 10 L258 10 L262 1010Z" fill="rgb(150,142,84)"/>';
  await bleed(await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="1024">${s}</svg>`)).png().toBuffer(), 512, `${OUT}tex/frond.webp`); console.log('foliage');
}
async function bleed(png, N, out) { const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); const st = await sharp(png).removeAlpha().raw().toBuffer(); let c = [0, 0, 0], n = 0; for (let i = 0; i < info.width * info.height; i++) if (data[i * 4 + 3] > 200) { n++; for (let k = 0; k < 3; k++) c[k] += data[i * 4 + k]; } for (let i = 0; i < info.width * info.height; i++) if (data[i * 4 + 3] < 8) for (let k = 0; k < 3; k++) data[i * 4 + k] = c[k] / n; await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).webp({ quality: 80, alphaQuality: 90, exact: true }).toFile(out); }
const what = process.argv[1].endsWith('assets.mjs') ? process.argv[2] : 'none'; if (!what || what === 'tex') await textures(); if (!what || what === 'sky') await skies(); if (!what || what === 'leaf') await foliage();

