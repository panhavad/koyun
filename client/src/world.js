import * as THREE from 'three';
import { Geo, pbr, paintMaterial, leafMaterial, std, patch, opts } from './materials.js';
import { Track, rng, clamp } from './physics.js';
import { M4, kit, treeGeo, palmGeo } from './models.js';
import { Scatter } from './scatter.js';
import { buildCity } from './citybuild.js';
import { buildLandmarks } from './landmarks.js';

const WALLS = [0xd9cba6, 0xe3dac4, 0xd8c28a, 0xc9b79a, 0xd7b48c, 0xb9c4ae, 0xb7c2c6, 0xcfc8ba, 0xe0d6c8, 0xc8a878, 0xa9a49a, 0xd6c9b4, 0xc2a08a, 0xdcd3ae];
const AWN = [0x2f6b8c, 0x37775a, 0xa33a2a, 0x8f8b80, 0x3a5678, 0xb8862c, 0x6f7f86];
const SIGNS = [['ហាងកាហ្វេ', 'COFFEE'], ['ឱសថស្ថាន', 'PHARMACY'], ['ហាងបាយ', 'RICE & SOUP'], ['ជាងកាត់សក់', 'BARBER'], ['គ្រឿងសំណង់', 'HARDWARE'], ['ហាងមាស', 'GOLD SHOP'], ['ទឹកអំពៅ', 'SUGARCANE JUICE'], ['គុយទាវភ្នំពេញ', 'NOODLE SOUP'], ['ជួសជុលម៉ូតូ', 'MOTO REPAIR'], ['ផ្ទះសំណាក់', 'GUESTHOUSE'], ['បោកអ៊ុត', 'LAUNDRY'], ['គ្លីនិក', 'CLINIC'], ['ហាងទូរស័ព្ទ', 'PHONE SHOP'], ['កាត់ដេរ', 'TAILOR'], ['នំប៉័ង', 'BAKERY'], ['ហាងសៀវភៅ', 'BOOKS']];
const SCOL = [['#1d4f86', '#f4ecd6'], ['#9e2a1e', '#f7e6b8'], ['#e2b93b', '#6d1712'], ['#2c6b4b', '#f3ead0'], ['#e9e2cf', '#1c4a7c'], ['#d9d2bd', '#8f2018'], ['#24343c', '#f0c95a'], ['#b85a22', '#fff3d6']];

function signAtlas() {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 1024; const x = c.getContext('2d'), R = rng(21);
  for (let i = 0; i < 32; i++) {
    const X = (i % 4) * 512, Y = Math.floor(i / 4) * 128, [kh, en] = SIGNS[i % 16], [bg, fg] = SCOL[(i * 5 + (i > 15 ? 3 : 0)) % 8]; x.save(); x.beginPath(); x.rect(X, Y, 512, 128); x.clip(); x.fillStyle = bg; x.fillRect(X, Y, 512, 128); x.strokeStyle = fg; x.globalAlpha = 0.7; x.lineWidth = 4; x.strokeRect(X + 7, Y + 7, 498, 114); x.globalAlpha = 1; x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = `${i % 3 ? 48 : 44}px Moul`; const w = x.measureText(kh).width; if (w > 460) x.font = `${Math.floor(46 * 460 / w)}px Moul`; x.fillText(kh, X + 256, Y + 50); x.font = '600 26px "Barlow Condensed"'; x.fillText(en, X + 256, Y + 100);
    for (let k = 0; k < 90; k++) { x.fillStyle = `rgba(${R() < 0.5 ? '60,38,22' : '230,220,200'},${R() * 0.12})`; const a = R() * 512, w2 = 1 + R() * 5; x.fillRect(X + a, Y, w2, 128 * R() + 20); } const g = x.createLinearGradient(0, Y, 0, Y + 128); g.addColorStop(0, 'rgba(255,240,210,.12)'); g.addColorStop(1, 'rgba(50,28,14,.35)'); x.fillStyle = g; x.fillRect(X, Y, 512, 128); x.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function railTex() { const c = document.createElement('canvas'); c.width = 128; c.height = 128; const x = c.getContext('2d'); x.strokeStyle = '#fff'; x.fillStyle = '#fff'; x.fillRect(0, 4, 128, 11); x.fillRect(0, 108, 128, 10); x.lineWidth = 7; for (let i = 0; i < 4; i++) x.fillRect(i * 32 + 12, 8, 7, 106); x.lineWidth = 5; for (let i = 0; i < 4; i++) { x.beginPath(); x.arc(i * 32 + 31, 42, 11, 0, 7); x.stroke(); x.beginPath(); x.arc(i * 32 + 31, 80, 11, 0, 7); x.stroke(); } const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4; return t; }
export function banner(lines, w, h, bg, fg, check) { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, w, h); if (check) { const s = h / 6; x.fillStyle = check; for (const X of [0, w - s * 3]) for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) { x.globalAlpha = i % 2 && j % 2 ? 1 : i % 2 || j % 2 ? 0.55 : 0.08; x.fillRect(X + j * s, i * s, s, s); } x.globalAlpha = 1; } x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle'; for (const [t, f, y] of lines) { x.font = f; x.fillText(t, w / 2, y); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }

const FLAT = new Set(['road', 'junction', 'side', 'dirt', 'paving', 'grass']), FINE = new Set(['trim', 'rail', 'sheet', 'sign', 'metal', 'cable']);
// drawn last and top layer first, so hidden ground layers fail the depth test instead of being shaded
const ORDER = { junction: 0.9, road: 1, side: 2, paving: 3, grass: 3, dirt: 4 };
const NO_SHADOW = { high: ['jerry', 'ac', 'chairs', 'flagcloth'] };
NO_SHADOW.medium = [...NO_SHADOW.high, 'chair', 'crate', 'motoR', 'motoB', 'tank', 'stall', 'balu'];
NO_SHADOW.low = [...NO_SHADOW.medium, 'barrier', 'remork', 'pole'];
const freeArray = function () { this.array = null; };
const yieldUI = () => new Promise(r => setTimeout(r));

export class World {
  constructor(engine, map, models) { this.e = engine; this.map = map; this.models = models; this.kit = kit(); this.geoCache = {}; }

  materials() {
    const f = { vertexColors: true };
    this.mat = {
      wall: pbr('plaster', { ...f, nrm: 0.8 }, ['weather', 'facade']), plain: pbr('plaster', { ...f }, ['weather']), stone: pbr('concrete', { ...f, nrm: 1.4 }, ['weather']), roof: pbr('concrete', { ...f }, ['weather']),
      tiles: pbr('tiles', { ...f, nrm: 1.2, color: new THREE.Color(1.2, 1.15, 1.1) }, ['weather']), sheet: pbr('sheet', { ...f, side: THREE.DoubleSide, metalness: 0.4 }, ['weather']), paving: pbr('paving', { ...f }, ['ground']), side: pbr('asphalt', { ...f, color: 0xc9c2ba }, ['ground']), grass: pbr('grass', { ...f }, ['weather']), dirt: pbr('dirt', { ...f, color: new THREE.Color(1.25, 1.75, 1.95) }, ['ground']),
      road: pbr('asphalt', { nrm: 1.15 }, ['road']), junction: pbr('asphalt', { nrm: 1.15 }, ['road']), metal: paintMaterial(0xffffff), kit: paintMaterial(0xffffff), sign: std({ map: signAtlas(), roughness: 0.55, metalness: 0.05 }, ['weather']), rail: std({ map: railTex(), ...f, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.4 }, ['dusty']), cable: std({ color: 0x0d0d0e, roughness: 0.8, side: THREE.DoubleSide }, []),
      bark: pbr('bark', { ...f }, ['dusty']), palmbark: pbr('palmbark', { ...f }, ['dusty']), leaf: leafMaterial('/assets/tex/leaf.webp', 0.011), frond: leafMaterial('/assets/tex/frond.webp', 0.016),
      water: patch(new THREE.MeshStandardMaterial({ color: 0x3a3222, roughness: 0.1, metalness: 0 }), ['water']),
    };
    for (const [k, u] of [['grass', -2], ['side', -4], ['paving', -4], ['road', -8], ['junction', -12]]) Object.assign(this.mat[k], { polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: u });
    this.scaleUV = { wall: 1 / 3.4, plain: 1 / 3.4, stone: 1 / 3, roof: 1 / 4, tiles: 1 / 2.4, sheet: 1 / 2.4, paving: 1 / 1.9, side: 1 / 4.6, grass: 1 / 3, dirt: 1 / 4.2, road: 1 / 4.6, junction: 1 / 4.6 };
  }

  /**
   * Merged geometry per area. Flat ground uses large areas (cheap, few draws). Shopfront trim goes into small
   * areas that disappear with distance, so a whole city can stay loaded without being drawn.
   */
  cell(x, z) {
    const at = (S, tag) => { const k = tag + Math.floor(x / S) + ',' + Math.floor(z / S); let c = this.cells.get(k); if (!c) this.cells.set(k, (c = { tag })); return c; };
    const near = at(210, 'b'), flat = at(520, 'g'), fine = at(105, 'd');
    return new Proxy(near, { get: (t, m) => { m = { plain: 'wall', roof: 'stone' }[m] || m; const c = FLAT.has(m) ? flat : FINE.has(m) ? fine : near; return (c[m] ||= Object.assign(new Geo(m === 'wall' || m === 'trim' || m === 'metal' || m === 'road' || m === 'junction' ? 4 : 0), { mat: m })); } });
  }
  block(x, z, r) { this.blocks.push([x, z, r]); }
  blocked(x, z, p = 0) { return this.blocks.some(b => (b[0] - x) ** 2 + (b[1] - z) ** 2 < (b[2] + p) ** 2); }

  async build(def, onProgress = () => {}) {
    const q = this.e.q, key = def.id + this.e.qName; if (this.key === key) return this.track; this.dispose(); this.key = key; const round = q.detail < 0.5 ? 0.5 : q.detail < 1 ? 0.7 : 1; if (this.round !== round) { this.round = Geo.round = round; this.kit = kit(); Geo.round = 0.3; Geo.least = 3; this.kitFar = kit(); Geo.round = 1; Geo.least = 5; } if (!this.mat || this.sfx !== opts.suffix) { this.sfx = opts.suffix; this.materials(); }
    const G = (this.group = new THREE.Group()); this.cells = new Map(); this.blocks = []; this.inst = new Map(); this.scatter = new Scatter(G, q.detail < 0.6 ? 0.7 : q.detail < 1 ? 0.85 : 1.15); this.R = rng(def.id.length * 991 + 7); this.hill = null; this.def = def;
    if (def.id === 'free') { this.cityData ||= await fetch('/assets/city.json').then(r => r.json()); this.cityParks = this.cityData.parks; const T = await buildCity(this, this.cityData, onProgress); this.flush(G, q); this.potholes(T, G); this.river(G); onProgress(0.95); this.settle(G); return T; }
    const T = (this.track = new Track(def));
    this.index(T, def); onProgress(0.1); await yieldUI(); this.limits(T); this.ground(T); onProgress(0.2); await yieldUI();
    buildLandmarks(this, (p, r) => this.near(p[0], p[1], r) < r); onProgress(0.3); await yieldUI();
    let n = 0; for (const b of this.bld) { this.building(b, q.detail); if (++n % 260 === 0) { onProgress(0.3 + 0.45 * n / this.bld.length); await yieldUI(); } }
    this.route(T); this.street(T, q); onProgress(0.82); await yieldUI(); this.flush(G, q); this.start(T, G); this.river(G); onProgress(0.95); this.settle(G); return T;
  }

  settle(G) { this.e.scene.add(G); G.traverse(o => { if (o.isMesh) { o.matrixAutoUpdate = false; o.updateMatrix(); } }); G.updateMatrixWorld(true); this.cells = null; }

  dispose() { if (!this.group) return; this.e.scene.remove(this.group); this.group.traverse(o => { if (o.isMesh) { if (!o.userData.keep) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); } }); this.group = null; }

  index(T, def) {
    this.pg = new Map(); for (let i = 0; i < T.n; i++) { const k = Math.floor(T.x[i] / 50) + ',' + Math.floor(T.z[i] / 50); (this.pg.get(k) || this.pg.set(k, []).get(k)).push(i); }
    this.near = (x, z, max = 200) => { let b = max * max; const r = Math.ceil(max / 50), cx = Math.floor(x / 50), cz = Math.floor(z / 50); this.ni = -1; for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) { const c = this.pg.get(cx + i + ',' + (cz + j)); if (c) for (const p of c) { const d = (T.x[p] - x) ** 2 + (T.z[p] - z) ** 2; if (d < b) { b = d; this.ni = p; } } } return Math.sqrt(b); };
    const far = this.e.q.far > 500 ? 165 : 105; this.bld = []; this.eg = new Map(); this.rg = new Map();
    const put = (g, a, b, v) => { const x0 = Math.floor((Math.min(a[0], b[0]) - 1) / 20), x1 = Math.floor((Math.max(a[0], b[0]) + 1) / 20), z0 = Math.floor((Math.min(a[1], b[1]) - 1) / 20), z1 = Math.floor((Math.max(a[1], b[1]) + 1) / 20); for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) { const k = i + ',' + j; (g.get(k) || g.set(k, []).get(k)).push(v); } };
    for (const b of this.map.buildings) { const p = []; for (let i = 1; i < b.length; i += 2) p.push([b[i] / 10, b[i + 1] / 10]); const d = this.near(p[0][0], p[0][1], far + 40); if (d > (b[0] > 350 ? 205 : far)) continue; let A = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) A += p[j][0] * p[i][1] - p[i][0] * p[j][1]; if (A > 0) p.reverse(); this.bld.push({ p, h: b[0] / 10, A: Math.abs(A / 2), d }); if (d < 60) for (let i = 0, j = p.length - 1; i < p.length; j = i++) put(this.eg, p[j], p[i], [p[j], p[i]]); }
    if (def.id !== 'market') { const P = this.map.palace; for (let i = 0; i < P.length; i++) put(this.eg, P[i], P[(i + 1) % P.length], [P[i], P[(i + 1) % P.length]]); }
    this.roads = this.map.roads.map(r => { const p = []; for (let i = 0; i < r.p.length; i += 2) p.push([r.p[i] / 10, r.p[i + 1] / 10]); return { w: r.w, p }; }); for (const r of this.roads) for (let i = 1; i < r.p.length; i++) { const a = r.p[i - 1], b = r.p[i], m = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 60)); for (let k = 0; k < m; k++) put(this.rg, [a[0] + (b[0] - a[0]) * k / m, a[1] + (b[1] - a[1]) * k / m], [a[0] + (b[0] - a[0]) * (k + 1) / m, a[1] + (b[1] - a[1]) * (k + 1) / m], [a, b, r.w]); }
    this.onRoad = (x, z, pad = 0) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [a, b, w] of this.rg.get(Math.floor(x / 20) + i + ',' + (Math.floor(z / 20) + j)) || []) { const dx = b[0] - a[0], dz = b[1] - a[1], t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1), 0, 1); if ((a[0] + dx * t - x) ** 2 + (a[1] + dz * t - z) ** 2 < (w + pad) ** 2) return true; } return false; };
    this.bank = this.map.bank; this.bankX = z => { const B = this.bank; for (let i = 1; i < B.length; i++) if (z <= B[i][1]) { const f = clamp((z - B[i - 1][1]) / (B[i][1] - B[i - 1][1] || 1), 0, 1); return B[i - 1][0] + (B[i][0] - B[i - 1][0]) * f; } return B.at(-1)[0]; };
  }

  limits(T) {
    const n = T.n, clr = [new Float32Array(n), new Float32Array(n)]; this.open = [new Uint8Array(n), new Uint8Array(n)]; this.kind = [new Uint8Array(n), new Uint8Array(n)]; // kind: 0 frontage, 1 junction mouth, 2 river, 3 open ground
    for (let i = 0; i < n; i++) for (const s of [0, 1]) {
      const sg = s ? -1 : 1, ux = Math.cos(T.th[i]) * sg, uz = -Math.sin(T.th[i]) * sg, x = T.x[i], z = T.z[i]; let best = 30;
      for (let r = 0; r <= 30; r += 15) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [p, q] of this.eg.get(Math.floor((x + ux * r) / 20) + a + ',' + (Math.floor((z + uz * r) / 20) + b)) || []) { const ex = q[0] - p[0], ez = q[1] - p[1], D = ux * ez - uz * ex; if (Math.abs(D) < 1e-6) continue; const t = ((p[0] - x) * ez - (p[1] - z) * ex) / D, w = ((p[0] - x) * uz - (p[1] - z) * ux) / D; if (t > 0.5 && t < best && w >= -0.02 && w <= 1.02) best = t; }
      clr[s][i] = best; const lim = T.hw[i] + 2.6, X = x + ux * (lim + 3.5), Z = z + uz * (lim + 3.5); const jr = this.onRoad(X, Z, -0.6) && best > lim + 3; this.kind[s][i] = jr ? 1 : best > lim + 9 ? (this.bankX(Z) - (x + ux * 45) < 0 ? 2 : 3) : 0;
    }
    for (const s of [0, 1]) { const L = s ? T.limR : T.limL, c = clr[s]; for (let i = 0; i < n; i++) { let m = 99; for (let k = -2; k <= 2; k++) m = Math.min(m, c[(i + k + n) % n]); L[i] = Math.max(4.4, Math.min(T.hw[i] + 2.6, m - 0.45)); } } this.clr = clr; T.flatL = this.kind[0].map(k => (k === 1 ? 1 : 0)); T.flatR = this.kind[1].map(k => (k === 1 ? 1 : 0));
  }

  ground(T) {
    const B = this.bank; for (let i = 1; i < B.length; i++) { const [x0, z0] = B[i - 1], [x1, z1] = B[i], g = this.cell(9e4, i * 200 + 9e4), pave = 34, uv = (...p) => p.flatMap(q => [q[0], q[1]]); const Q = (geo, a, b, c, d, y) => geo.quad([a[0], y, a[1]], [b[0], y, b[1]], [c[0], y, c[1]], [d[0], y, d[1]], uv(a, b, c, d));
      g.side.color(0xd8cfc4); g.dirt.color(0xffffff); Q(g.dirt, [-2000, z1], [x1 - pave, z1], [x0 - pave, z0], [-2000, z0], -0.02); g.paving.color([0.92, 0.86, 0.8]); Q(g.paving, [x1 - pave, z1], [x1, z1], [x0, z0], [x0 - pave, z0], 0.0); const L = Math.hypot(x1 - x0, z1 - z0); g.stone.color(0xb5ab99); g.stone.quad([x1 + 6, -3.4, z1], [x0 + 6, -3.4, z0], [x0, 0, z0], [x1, 0, z1], [0, 0, L, 0, L, 7, 0, 7]); }
    for (const p of [...this.map.parks, this.map.palace.flat()]) { const v = []; for (let i = 0; i < p.length; i += 2) v.push(new THREE.Vector2(p[i], p[i + 1])); if (this.near(v[0].x, v[0].y, 190) > 188) continue; if (v[0].equals(v.at(-1))) v.pop(); const g = this.cell(v[0].x, v[0].y).grass; g.color([0.5, 0.84, 0.3]); for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(v, [])) { const P = i => [v[i].x, 0.01, v[i].y]; const area = (v[b].x - v[a].x) * (v[c].y - v[a].y) - (v[c].x - v[a].x) * (v[b].y - v[a].y); if (area < 0) g.tri(P(a), P(b), P(c)); else g.tri(P(a), P(c), P(b)); } }
    for (const r of this.roads) for (let i = 1; i < r.p.length; i++) { const a = r.p[i - 1], b = r.p[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.5) continue; const m = Math.ceil(L / 60); for (let k = 0; k < m; k++) { const A = [a[0] + (b[0] - a[0]) * k / m, a[1] + (b[1] - a[1]) * k / m], C = [a[0] + (b[0] - a[0]) * (k + 1) / m, a[1] + (b[1] - a[1]) * (k + 1) / m]; if (this.near(A[0], A[1], 200) > 198) continue; const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, w = r.w, e = w * 0.35, g = this.cell(A[0], A[1]).side; g.color(0xcfc6bb); const P = (q, s, t) => [q[0] - uz * w * s + ux * e * t, 0.014, q[1] + ux * w * s + uz * e * t], q = [P(A, 1, -1), P(C, 1, 1), P(C, -1, 1), P(A, -1, -1)]; g.quad(...q, q.flatMap(v => [v[0], v[2]])); } }
  }

  route(T) {
    const n = T.n; for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, s0 = T.s[i], s1 = T.s[i + 1], P = (k, lat, y) => { const th = T.th[k]; return [T.x[k] + Math.cos(th) * lat, y, T.z[k] - Math.sin(th) * lat]; }, C = this.cell(T.x[i], T.z[i]), g = C.road, k = Math.abs(T.curv[i]) > 0.02 || this.kind[0][i] === 1 || this.kind[1][i] === 1 ? 0 : 1; const y = 0.03, f = [1, 0.5, 0, -0.5, -1];
      for (let a = 0; a < 4; a++) { const h0 = T.hw[i], h1 = T.hw[j], A = P(i, f[a + 1] * h0, y), B = P(j, f[a + 1] * h1, y), D = P(j, f[a] * h1, y), E = P(i, f[a] * h0, y), q = [E, A, B, D]; g.quad(...q, q.flatMap(v => [v[0], v[2]]), [[f[a] * h0, s0, h0, k], [f[a + 1] * h0, s0, h0, k], [f[a + 1] * h1, s1, h1, k], [f[a] * h1, s1, h1, k]]); }
      for (const sd of [0, 1]) { const sg = sd ? -1 : 1, kd = this.kind[sd][i], o0 = Math.min(this.clr[sd][i], T.hw[i] + 6.5), o1 = Math.min(this.clr[sd][j], T.hw[j] + 6.5), h0 = T.hw[i], h1 = T.hw[j]; const strip = (geo, a0, a1, b0, b1, ya, yb) => { const q = sg > 0 ? [P(i, b0, yb), P(i, a0, ya), P(j, a1, ya), P(j, b1, yb)] : [P(i, a0, ya), P(i, b0, yb), P(j, b1, yb), P(j, a1, ya)]; geo.quad(...q, q.flatMap(v => [v[0] + v[1], v[2]])); };
        if (kd === 1) { C.side.color(0xcfc6bb); strip(C.side, sg * h0, sg * h1, sg * (h0 + 5), sg * (h1 + 5), y, 0.022); } else { C.stone.color(Math.floor(s0 / 4) % 2 ? 0xb9b2a4 : 0xaaa294); strip(C.stone, sg * h0, sg * h1, sg * (h0 + 0.05), sg * (h1 + 0.05), y, 0.16); strip(C.stone, sg * (h0 + 0.05), sg * (h1 + 0.05), sg * (h0 + 0.28), sg * (h1 + 0.28), 0.16, 0.165); C.paving.color([1.05, 0.95, 0.86]); strip(C.paving, sg * (h0 + 0.28), sg * (h1 + 0.28), sg * o0, sg * o1, 0.165, 0.17); if (kd === 3) { const far = Math.min(this.clr[sd][i], this.clr[sd][j]) > 28 ? 24 : 10; C.grass.color([0.5, 0.84, 0.3]); strip(C.grass, sg * o0, sg * o1, sg * (o0 + far), sg * (o1 + far), 0.006, 0.006); } if (kd > 1) { C.stone.color(0xaaa294); strip(C.stone, sg * o0, sg * o1, sg * (o0 + 0.05), sg * (o1 + 0.05), 0.17, 0); } } }
    }
  }

  building(b, detail) {
    const { p, A } = b, n = p.length, c = p.reduce((a, q) => [a[0] + q[0] / n, a[1] + q[1] / n], [0, 0]), sd = Math.abs(Math.sin(c[0] * 7.13 + c[1] * 3.77) * 4391.7) % 1, R = rng(Math.floor(sd * 1e6) + 1), C = this.cell(c[0], c[1]); let h = b.h; if (this.blocked(c[0], c[1])) return;
    const tall = h > 30, kind = tall ? (sd < 0.45 ? 3 : 2) : A > 900 && h > 16 && sd < 0.5 ? 2 : 1, fl = Math.max(1, Math.round(h / 3.4)), fh = h / fl, tone = WALLS[Math.floor(sd * 997) % WALLS.length], v = 0.78 + R() * 0.3; const W = C.wall, dist = this.near(c[0], c[1], 200);
    const hip = n === 4 && !tall && A < 420 && R() < 0.3, para = hip ? 0 : 0.7 + R() * 0.5, seed = sd * 50;
    for (let i = 0; i < n; i++) {
      const a = p[i], q = p[(i + 1) % n], L = Math.hypot(q[0] - a[0], q[1] - a[1]); if (L < 0.3) continue; const bays = L < 1.6 ? 0 : Math.max(1, Math.round(L / (kind > 1 ? 2.6 : 3.7))), k = bays && (kind > 1 || L > 2.2) ? kind : 0; const ux = (q[0] - a[0]) / L, uz = (q[1] - a[1]) / L, nx = -uz, nz = ux; // outward (reversed ring)
      const mx = (a[0] + q[0]) / 2, mz = (a[1] + q[1]) / 2, dm = this.near(mx, mz, 60), t = this.ni, face = dm < 34 && t >= 0 && (this.track.x[t] - mx) * nx + (this.track.z[t] - mz) * nz > dm * 0.6; const party = kind === 1 && !face && L > 9 && R() < 0.6 ? 0 : k;
      W.color(tone, v * (face ? 1 : 0.9)); const w = (y0, y1, f0, f1, K) => W.quad([a[0], y0, a[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [a[0], y1, a[1]], [0, y0, L, y0, L, y1, 0, y1], [[0, f0, seed, K], [bays, f0, seed, K], [bays, f1, seed, K], [0, f1, seed, K]]); w(0, h, 0, fl, party); if (para) { W.color(tone, v * 0.95); w(h, h + para, 0, 0, 0); }
      if (face && bays && kind === 1 && detail > 0.5) this.frontage(C, a, ux, uz, nx, nz, L, bays, fl, fh, h, seed, R, detail, tone);
      else if (face && bays && kind === 1 && detail > 0.3) this.sign(C, a, ux, uz, nx, nz, L, fh, R);
    }
    if (hip) { const mid = (i, j) => [(p[i][0] + p[j][0]) / 2, (p[i][1] + p[j][1]) / 2], L0 = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]), L1 = Math.hypot(p[2][0] - p[1][0], p[2][1] - p[1][1]), s = L0 >= L1 ? 0 : 1, r = h + Math.min(L0, L1) * 0.38, e = R() < 0.45 ? 'tiles' : 'sheet', g = C[e]; g.color(e === 'tiles' ? [0.95, 0.85, 0.8] : AWN[Math.floor(R() * 7)]); const o = 0.5, X = p.map(q => { const dx = q[0] - c[0], dz = q[1] - c[1], l = Math.hypot(dx, dz) || 1; return [q[0] + dx / l * o, h - 0.1, q[1] + dz / l * o]; }), q0 = mid((s + 1) % 4, (s + 2) % 4), q1 = mid((s + 3) % 4, s), k = 0.22, r0 = [q0[0] + (c[0] - q0[0]) * k, r, q0[1] + (c[1] - q0[1]) * k], r1 = [q1[0] + (c[0] - q1[0]) * k, r, q1[1] + (c[1] - q1[1]) * k], I = i => X[(s + i) % 4], S = Math.max(L0, L1), sl = Math.min(L0, L1) * 0.6; g.quad(I(0), I(1), r0, r1, [0, 0, S, 0, S * 0.8, sl, S * 0.2, sl]); g.quad(I(2), I(3), r1, r0, [0, 0, S, 0, S * 0.8, sl, S * 0.2, sl]); g.tri(I(1), I(2), r0); g.tri(I(3), I(0), r1); return; }
    const vs = p.map(q => new THREE.Vector2(q[0], q[1])), g = C.roof; g.color([0.62, 0.58, 0.52]); for (const t of THREE.ShapeUtils.triangulateShape(vs, [])) { const [a, q, r] = t.map(i => p[i]), ar = (q[0] - a[0]) * (r[1] - a[1]) - (r[0] - a[0]) * (q[1] - a[1]), P = v2 => [v2[0], h, v2[1]]; if (ar < 0) g.tri(P(a), P(q), P(r)); else g.tri(P(a), P(r), P(q)); }
    if (detail > 0.3 && dist < 75 && !tall && A > 40) { if (R() < 0.55) this.put('tank', M4(c[0] + R() * 1.5, h, c[1] + R() * 1.5, 0, R() * 6)); if (R() < 0.45 && A < 500) { const a = p[0], q = p[1], L = Math.hypot(q[0] - a[0], q[1] - a[1]), ry = Math.atan2(-(q[1] - a[1]), q[0] - a[0]), sh = C.sheet; sh.color(AWN[Math.floor(R() * 7)], 0.9); const w = Math.min(L, 9) * 0.38, d = 2 + R() * 1.6, y = h + 2.6, cs = Math.cos(ry), sn = Math.sin(ry), Pp = (x, yy, z) => [c[0] + x * cs + z * sn, yy, c[1] - x * sn + z * cs]; sh.quad(Pp(-w, y, d), Pp(w, y, d), Pp(w, y + 0.6, -d), Pp(-w, y + 0.6, -d)); C.metal.color(0x6d6a64).ext(0.6, 0.6, 0.6, 0); for (const x of [-w, w]) for (const z of [-d, d]) C.metal.tube(Pp(x * 0.95, h, z * 0.95), Pp(x * 0.95, y + (z < 0 ? 0.55 : 0), z * 0.95), 0.03, 4); } }
  }

  sign(C, a, ux, uz, nx, nz, L, fh, R, y = 0.86) { const id = Math.floor(R() * 32), w = Math.min(L * 0.86, 5.4), h = w / 4 > fh * 0.32 ? fh * 0.32 : w / 4, m = L / 2, u0 = (id % 4) / 4 + 0.004, v1 = 1 - Math.floor(id / 4) / 8 - 0.008, u1 = u0 + 0.242, v0 = v1 - 0.109, Y = fh * y, o = 0.16, P = (d, yy) => [a[0] + ux * d + nx * o, yy, a[1] + uz * d + nz * o]; C.sign.quad(P(m - w / 2, Y), P(m + w / 2, Y), P(m + w / 2, Y + h), P(m - w / 2, Y + h), [u0, v0, u1, v0, u1, v1, u0, v1]); }

  frontage(C, a, ux, uz, nx, nz, L, bays, fl, fh, h, seed, R, detail, tone) {
    const ry = Math.atan2(-uz, ux), at = (d, o) => [a[0] + ux * d + nx * o, a[1] + uz * d + nz * o], bw = L / bays, W = C.trim; const slab = (d, y, w, hh, dp, o, c) => { const [x, z] = at(d, o); W.ext(0, 0, 0, 0).color(c, 0.92); W.box(x, y, z, w, hh, dp, ry); }; const bal = R() < 0.62 && L > 3, awn = R() < 0.72, rc = [0x2f3a38, 0x6d6457, 0x274b45, 0x8a8f8e][Math.floor(R() * 4)];
    for (let i = 0; i <= bays; i++) if (bays < 9) slab(clamp(i * bw, 0.14, L - 0.14), h / 2, 0.28, h, 0.24, 0.06, tone); for (let f = 1; f <= fl; f++) slab(L / 2, f * fh - 0.09, L + 0.05, 0.2, 0.34, 0.12, tone);
    if (bal) for (let f = 1; f < fl; f++) { const y = f * fh; slab(L / 2, y - 0.02, L * 0.98, 0.14, 1.05, 0.52, tone); const g = C.rail; g.color(rc); const P = (d, o, yy) => { const [x, z] = at(d, o); return [x, yy, z]; }, e = L * 0.01, r = 0.98; g.quad(P(e, r, y + 0.05), P(L - e, r, y + 0.05), P(L - e, r, y + 1), P(e, r, y + 1), [0, 0, L, 0, L, 1, 0, 1]); for (const d of [e, L - e]) g.quad(P(d, 0.05, y + 0.05), P(d, r, y + 0.05), P(d, r, y + 1), P(d, 0.05, y + 1), [0, 0, 1, 0, 1, 1, 0, 1]); if (R() < 0.35 && detail > 0.6) { const [x, z] = at(R() * L * 0.7 + L * 0.15, 0.8); this.put('chairs', M4(x, y + 0.05, z, 0, ry + R())); } }
    if (awn) { const g = C.sheet, c = AWN[Math.floor(R() * 7)], y = fh * 0.86, d = 1.5 + R() * 1.1, m = R() < 0.4 ? 2 : 1; for (let k = 0; k < m; k++) { const x0 = L * k / m + 0.08, x1 = L * (k + 1) / m - 0.08, P = (u, o, yy) => { const [x, z] = at(u, o); return [x, yy, z]; }; g.color(k ? AWN[Math.floor(R() * 7)] : c); g.quad(P(x0, d, y - 0.45), P(x1, d, y - 0.45), P(x1, 0.1, y + 0.05), P(x0, 0.1, y + 0.05)); g.quad(P(x0, d, y - 0.68), P(x1, d, y - 0.68), P(x1, d, y - 0.45), P(x0, d, y - 0.45)); C.metal.color(0x6f6c66).ext(0.6, 0.5, 0.6, 0); for (const u of [x0 + 0.1, x1 - 0.1]) C.metal.tube(P(u, d - 0.1, 0.17), P(u, d - 0.1, y - 0.44), 0.024, 4); } }
    this.sign(C, a, ux, uz, nx * (bal ? 1 : 1), nz, L, fh, R, bal ? 0.99 : 1.02); if (R() < 0.4 && fl > 2) { const id = Math.floor(R() * 32), y = fh * (1.5 + R()), w = 1.9, hh = 0.48, [x, z] = at(L * (R() < 0.5 ? 0.04 : 0.96), 0), u0 = (id % 4) / 4 + 0.004, v1 = 1 - Math.floor(id / 4) / 8 - 0.008, uv = [u0, v1 - 0.109, u0 + 0.242, v1 - 0.109, u0 + 0.242, v1, u0, v1]; const P = (o, yy, e) => [x + nx * o + ux * e, yy, z + nz * o + uz * e]; C.sign.quad(P(0.2, y, 0.05), P(0.2 + w, y, 0.05), P(0.2 + w, y + hh, 0.05), P(0.2, y + hh, 0.05), uv); C.sign.quad(P(0.2 + w, y, -0.05), P(0.2, y, -0.05), P(0.2, y + hh, -0.05), P(0.2 + w, y + hh, -0.05), uv); }
    for (let i = 0; i < bays; i++) if (R() < 0.4 && fl > 1) { const f = 1 + Math.floor(R() * (fl - 1)), [x, z] = at((i + 0.5) * bw + 0.6, 0.02); this.put('ac', M4(x, f * fh + (bal ? 0.1 : 0.12), z, 0, Math.atan2(nx, nz))); }
  }

  put(k, m, tint) { if (this.e.q.detail < 1) { if (k === 'tree2') k = 'tree0'; if (k === 'palm1') k = 'palm0'; } let l = this.inst.get(k); if (!l) this.inst.set(k, (l = [])); l.push([m, tint]); }

  street(T, q) {
    const R = rng(77), D = q.detail, n = T.n, near = (a, b) => Math.abs(a - b) < 7; const place = (s, side, lat, key, dr = 0, sc = 1, y = 0.165) => { const a = T.point(s, side * lat), ry = a.th - side * Math.PI / 2 + dr; this.put(key, M4(a.x, y, a.z, 0, ry, 0, sc)); return a; };
    let wires = [[], []]; const mats = this;
    for (const sd of [0, 1]) {
      const sg = sd ? -1 : 1; let tree = 5, pole = 12, prop = 8, lamp = 20; const last = { k: -1 };
      for (let i = 0; i < n; i++) {
        const s = T.s[i], a = T.at(s), k = this.kind[sd][i], lim = sd ? T.limR[i] : T.limL[i], clr = this.clr[sd][i], room = clr - lim, ds = T.s[i + 1] - s, startZone = s < 26 || s > T.length - 46;
        if (k === 1 && !startZone) { for (const o of [0, 2.05]) { const p = T.point(s + o, sg * (lim + 0.45)); if (this.near(p.x, p.z, 30) > a.hw + 1.2) this.put('barrier', M4(p.x, 0.03, p.z, 0, p.th + Math.PI / 2 + (R() - 0.5) * 0.06)); } last.k = k; continue; }
        if (k > 1) for (const o of [0, 2]) { const p = T.point(s + o, sg * (lim + 0.4)); if (this.near(p.x, p.z, 30) > a.hw + 1.2) this.put('balu', M4(p.x, 0.165, p.z, 0, p.th + Math.PI / 2)); }
        if ((tree -= ds) < 0 && !startZone) { tree = (k === 2 ? 11 : k === 3 ? 13 : 17) + R() * 6; if (k === 2) { place(s, sg, lim + 1.7, 'palm' + Math.floor(R() * 2), R() * 6, 0.85 + R() * 0.35); if (R() < 0.6) place(s + 5, sg, lim + 12, 'palm' + Math.floor(R() * 2), R() * 6, 0.9 + R() * 0.4, 0); } else if (k === 3) { place(s, sg, lim + 2.2 + R() * 1.5, R() < 0.3 ? 'palm0' : 'tree' + Math.floor(R() * 3), R() * 6, 0.8 + R() * 0.45, 0.05); if (R() < 0.5 * D) { const p = T.point(s + 6, sg * (lim + 10 + R() * 8)); if (!this.onRoad(p.x, p.z, 1) && this.near(p.x, p.z, 40) > 13) this.put('tree' + Math.floor(R() * 3), M4(p.x, 0, p.z, 0, R() * 6, 0, 0.9 + R() * 0.5)); } } else if (room > 0.5 && R() < 0.62) place(s, sg, lim + 0.2, R() < 0.12 ? 'palm1' : 'tree' + Math.floor(R() * 3), R() * 6, 0.62 + R() * 0.25); }
        if ((lamp -= ds) < 0) { lamp = 34; if (room > 0.35) place(s, sg, lim + 0.12, 'lamp', 0, 1); }
        if (sd === 0 && (pole -= ds) < 0) { pole = 31; if (k === 0) { const p = place(s, sg, lim + 0.28, 'pole', Math.PI / 2, 1); wires[0].push([p.x, p.z, p.th, s]); } }
        if (k === 0 && (prop -= ds) < 0 && room > 0.7 && D > 0.3) { prop = (6 + R() * 11) / D; const w = R(), lat = lim + 0.55; if (w < 0.34) { for (let j = 0, m = 2 + Math.floor(R() * 4); j < m; j++) place(s + j * 0.95, sg, lat + 0.25, R() < 0.5 ? 'motoR' : 'motoB', Math.PI + 0.25 + R() * 0.15); } else if (w < 0.5 && room > 1.2) { place(s, sg, lat + 0.6, 'remork', Math.PI / 2 + (R() - 0.5) * 0.1); } else if (w < 0.78 && room > 1) { place(s, sg, lat + 0.75, 'umbrella', R()); place(s, sg, lat + 0.6, 'stall', 0); place(s + 1.5, sg, lat + 0.3, 'chair', R() * 2, 1); place(s - 1.5, sg, lat + 0.4, 'chair', R() * 2, 1); } else if (w < 0.86 && room > 1.7) place(s, sg, lat + 0.95, 'car', Math.PI / 2); else { place(s, sg, lat, 'crate', R()); place(s + 0.9, sg, lat, 'jerry', R() * 3); place(s + 1.3, sg, lat, 'jerry', R() * 3); } }
        if (k === 2 && Math.floor(s / 21) !== Math.floor((s - ds) / 21)) { place(s, sg, lim + 3.4, 'flag'); this.put('flagcloth', (() => { const p = T.point(s, sg * (lim + 3.4)); return M4(p.x, 8.2, p.z, 0, 0.9); })(), Math.floor(R() * 9)); }
        last.k = k;
      }
    }
    // tangled cable bundles, the unmistakable Phnom Penh skyline
    const P = wires[0]; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > 48 || L < 5) continue; const g = this.cell(a[0], a[1]).cable, nw = Math.round(6 + 9 * D), ha = [Math.cos(a[2]), -Math.sin(a[2])], hb = [Math.cos(b[2]), -Math.sin(b[2])]; for (let w = 0; w < nw; w++) { const hi = w < 6, o = hi ? [-0.75, -0.3, 0.3, 0.75, -0.75, 0.75][w] : (R() - 0.5) * 0.35, y = hi ? (w < 4 ? 8.6 : 7.9) : 6.9 - R() * 1.0, sag = (hi ? 0.45 : 0.6 + R() * 0.7) * L / 31, r = hi ? 0.014 : 0.012 + R() * 0.018, S = 7; let prev = null; for (let k = 0; k <= S; k++) { const t = k / S, x = a[0] + (b[0] - a[0]) * t + (ha[0] * (1 - t) + hb[0] * t) * o, z = a[1] + (b[1] - a[1]) * t + (ha[1] * (1 - t) + hb[1] * t) * o, yy = y - sag * 4 * t * (1 - t); if (prev) { g.quad([prev[0], prev[1] - r, prev[2]], [x, yy - r, z], [x, yy + r, z], [prev[0], prev[1] + r, prev[2]]); g.quad([prev[0] - ha[0] * r, prev[1], prev[2] - ha[1] * r], [x - ha[0] * r, yy, z - ha[1] * r], [x + ha[0] * r, yy, z + ha[1] * r], [prev[0] + ha[0] * r, prev[1], prev[2] + ha[1] * r]); } prev = [x, yy, z]; } } }
    // parks and the Wat Phnom mound
    for (const p of this.map.parks) { let cx = 0, cz = 0; const m = p.length / 2; for (let i = 0; i < p.length; i += 2) { cx += p[i] / m; cz += p[i + 1] / m; } for (let k = 0; k < 34 * D; k++) { const i = Math.floor(R() * m), f = 0.2 + R() * 0.72, x = cx + (p[i * 2] - cx) * f, z = cz + (p[i * 2 + 1] - cz) * f, d = this.near(x, z, 170); if (d > 15 && d < 165 && !this.onRoad(x, z, 1.5)) this.put(R() < 0.25 ? 'palm1' : 'tree' + Math.floor(R() * 3), M4(x, 0, z, 0, R() * 6, 0, 0.8 + R() * 0.5)); } }
    if (this.hill) for (let k = 0; k < 90 * Math.max(0.5, D); k++) { const a = R() * 6.283, r = 27 + R() * 31; if (Math.cos(a) > 0.93) continue; const H = this.hill.prof; let y = 0; for (let i = 1; i < H.length; i++) if (r <= H[i - 1][0] && r >= H[i][0]) y = H[i - 1][1] + (H[i][1] - H[i - 1][1]) * (H[i - 1][0] - r) / (H[i - 1][0] - H[i][0]); this.put('tree' + Math.floor(R() * 3), M4(this.hill.x + Math.cos(a) * r, y - 0.3, this.hill.z + Math.sin(a) * r, 0, R() * 6, 0, 0.8 + R() * 0.55)); }
    for (let i = 0; i < 90 * D; i++) { const z = -1500 + i * 2600 / (90 * D), x = 555 + Math.max(0, z + 900) * 0.55 + R() * 45; this.put('tree' + (i % 3), M4(x, -1, z, 0, R() * 6, 0, 1.3 + R() * 0.8)); }
  }

  static CLOTH = [0x9c2a22, 0x1d4a86, 0xd8b23a, 0x2f7d4a, 0xe5dfd0, 0xb85a22, 0x27596b, 0x7a2a58, 0xc9c2b2];

  flush(G, q) {
    this.lod = []; const fine = 150 * (q.detail < 0.6 ? 0.75 : q.detail < 1 ? 1 : 1.5);
    for (const c of this.cells.values()) for (const [k, g] of Object.entries(c)) {
      if (k === 'tag' || g.empty) continue;
      const wall = k === 'wall' || k === 'trim', m = new THREE.Mesh(g.build(this.scaleUV[wall ? 'wall' : k] || 1, wall ? 'aF' : k === 'road' || k === 'junction' ? 'aR' : 'aM'), this.mat[wall ? 'wall' : k]);
      m.castShadow = !['road', 'junction', 'side', 'dirt', 'paving', 'cable', 'sign'].includes(k) && (k !== 'grass' || !!this.hill); m.receiveShadow = true; m.renderOrder = ORDER[k] || 0; for (const a of [m.geometry.index, ...Object.values(m.geometry.attributes)]) a.onUpload(freeArray); G.add(m); this.lod.push([m, c.tag === 'd' ? fine : q.far * 1.15]);
    }
    const M = this.models.props, gc = this.geoCache, D = q.detail < 0.5 ? 0.55 : q.detail < 1 ? 0.75 : 1;
    if (gc.v !== D) {
      const all = r => { Geo.round = r; Geo.least = r > 0.5 ? 5 : 3; const near = r > 0.5, o = { tree: [0, 1, 2].map(i => treeGeo(31 + i * 7, 8 + i * 1.4, near ? Math.round(130 * D) : 30, near ? 1 : 2.05)), palm: [0, 1].map(i => palmGeo(5 + i * 3, 8.6 + i * 1.6, near ? 16 : 9)) }; Geo.round = 1; Geo.least = 5; return o; };
      Object.assign(gc, { v: D, near: all(D < 1 ? 0.7 : 1), far: all(0.3) });
    }
    const A = this.mat, P = this.models.props, one = p => [[P[p].geo, P[p].mat]], cloth = (this.cloth ||= new THREE.PlaneGeometry(1.5, 1, 6, 1).translate(0.78, 0, 0)), cm = (this.clothMat ||= patch(new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide }), ['dusty'])); void M;
    const range = { chair: 70, chairs: 60, crate: 80, jerry: 60, ac: 75, tank: 220, motoR: 120, motoB: 120, stall: 120, umbrella: 170, barrier: 230, balu: 165, remork: 150, lamp: 260, pole: 240, car: 160 }, off = NO_SHADOW[q.detail < 0.5 ? 'low' : q.detail < 1 ? 'medium' : 'high'];
    for (const [k, l] of this.inst) {
      const n = +k.at(-1), tree = k.startsWith('tree'), palm = k.startsWith('palm'), set = s => (tree ? [[s.tree[n][0], A.bark], [s.tree[n][1], A.leaf]] : [[s.palm[n][0], A.palmbark], [s.palm[n][1], A.frond]]);
      const near = tree || palm ? set(gc.near) : k === 'flagcloth' ? [[cloth, cm]] : k === 'chairs' ? one('chair') : P[k] ? one(k) : [[this.kit[k], A.kit]], far = tree || palm ? set(gc.far) : this.kit[k] ? [[this.kitFar[k], A.kit]] : null;
      this.scatter.add(l.map(([m, t]) => (k === 'flagcloth' ? [m, World.CLOTH[t]] : [m])), near, far, { range: range[k] || q.far * 1.1, farAt: tree || palm ? 52 : k === 'balu' ? 20 : 30, casts: !off.includes(k) });
    }
    this.inst = null;
  }

  cull(cam) { const p = cam.position; for (const [m, r] of this.lod) { const s = m.geometry.boundingSphere; m.visible = Math.hypot(s.center.x - p.x, s.center.z - p.z) < r + s.radius; } this.scatter.update(cam, this.e.q.shadowFar); }

  start(T, G) {
    const p = T.point(0, 0), g = new THREE.Group(); g.position.set(p.x, 0, p.z); g.rotation.y = p.th; const w = (T.hw[0] + 2.8) / 8.6, m = new THREE.Mesh(this.kit.gate, this.mat.metal); m.scale.set(w, 1, 1); m.castShadow = true; m.userData.keep = true; g.add(m); const tx = banner([['គោយន្តភ្នំពេញ', '92px Moul', 92], ['PHNOM PENH TRACTOR GRAND PRIX', '600 60px "Barlow Condensed"', 190]], 2048, 240, '#efe4cc', '#8d1f18', '#a5241c'); this.bmat ||= std({ map: tx, roughness: 0.85, side: THREE.FrontSide }, ['dusty']); for (const s of [0, 1]) { const b = new THREE.Mesh(new THREE.PlaneGeometry(17 * w, 1.75), this.bmat); b.position.set(0, 5.7, s ? 0.36 : -0.36); b.rotation.y = s ? 0 : Math.PI; b.castShadow = !s; g.add(b); }
    const c = document.createElement('canvas'); c.width = 512; c.height = 64; const x = c.getContext('2d'); for (let i = 0; i < 32; i++) for (let j = 0; j < 4; j++) { x.fillStyle = (i + j) % 2 ? '#1b1a19' : '#d6d0c2'; x.fillRect(i * 16, j * 16, 16, 16); } for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(70,45,30,${Math.random() * 0.3})`; x.fillRect(Math.random() * 512, Math.random() * 64, 3, 2); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; const l = new THREE.Mesh(new THREE.PlaneGeometry(T.hw[0] * 2 - 0.5, 1.6), std({ map: t, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -16 }, ['dusty'])); l.rotation.set(-Math.PI / 2, 0, 0); l.position.y = 0.036; l.receiveShadow = true; g.add(l); G.add(g); g.traverse(o => o.updateMatrix());
    this.potholes(T, G);
  }

  potholes(T, G) { this.holes?.removeFromParent(); this.holeG = new THREE.Group(); G.add(this.holeG); }

  /** Race-specific dressing that depends on the shared seed. */
  dress(T) {
    const G = this.holeG; for (const c of [...G.children]) { c.removeFromParent(); if (!c.userData.keep) c.geometry.dispose(); c.isInstancedMesh && c.dispose(); } if (!this.holeMat) { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), R = rng(4), g = x.createRadialGradient(64, 64, 8, 64, 64, 60); g.addColorStop(0, 'rgba(34,22,15,.95)'); g.addColorStop(0.62, 'rgba(48,32,22,.9)'); g.addColorStop(0.8, 'rgba(74,52,38,.65)'); g.addColorStop(1, 'rgba(90,66,48,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); x.globalCompositeOperation = 'source-atop'; for (let i = 0; i < 500; i++) { x.fillStyle = `rgba(${R() < 0.5 ? '18,12,9' : '128,96,70'},${R() * 0.5})`; x.fillRect(R() * 128, R() * 128, 2 + R() * 4, 2 + R() * 3); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; this.holeMat = std({ map: t, transparent: true, roughness: 0.95, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -14 }, []); this.humpMat = pbr('asphalt', { vertexColors: true, color: 0xffffff }, ['dusty']); }
    const holes = T.bumps.filter(b => !b.full), pl = new THREE.PlaneGeometry(2, 2); pl.rotateX(-Math.PI / 2); const hm = new THREE.InstancedMesh(pl, this.holeMat, holes.length); holes.forEach((b, i) => { const p = T.point(b.s, b.lat); hm.setMatrixAt(i, M4(p.x, 0.037, p.z, 0, i * 1.7, 0, [b.r * 1.15, 1, b.r * (0.85 + (i % 4) * 0.1)])); }); hm.frustumCulled = false; hm.receiveShadow = true; G.add(hm); const hg = new Geo(); for (const b of T.bumps.filter(q => q.full)) { const a = T.at(b.s), N = 10, Z = 6; for (let i = 0; i < N; i++) for (let k = 0; k < Z; k++) { const P = (u, v) => { const p = T.point(b.s + (v / Z - 0.5) * 1.8, a.hw * (1 - 2 * u / N)); return [p.x, 0.032 + b.h * Math.cos((v / Z - 0.5) * Math.PI), p.z]; }; hg.color(i % 2 ? [1.25, 0.86, 0.12] : [0.35, 0.33, 0.31]); hg.quad(P(i, k), P(i + 1, k), P(i + 1, k + 1), P(i, k + 1)); } } if (!hg.empty) { const m = new THREE.Mesh(hg.build(0.4), this.humpMat); m.receiveShadow = true; G.add(m); }
    const ob = (this.obst = new THREE.InstancedMesh(this.kit.barrel, this.mat.kit, Math.max(1, T.obstacles.length))); T.obstacles.forEach((o, i) => ob.setMatrixAt(i, M4(o.x, 0.03, o.z, 0, i))); ob.userData.keep = true; ob.castShadow = ob.receiveShadow = true; ob.frustumCulled = false; G.add(ob); this.jars = new THREE.InstancedMesh(this.kit.jar, this.mat.kit, Math.max(1, T.pickups.length)); this.jars.userData.keep = true; this.jars.castShadow = true; this.jars.frustumCulled = false; G.add(this.jars); G.updateMatrixWorld(true);
  }

  river(G) {
    const g = new THREE.PlaneGeometry(1700, 4200, 1, 1); g.rotateX(-Math.PI / 2); const w = new THREE.Mesh(g, this.mat.water); w.position.set(1090, -1.25, 0); w.receiveShadow = true; w.renderOrder = 4; G.add(w); const s = new THREE.Mesh(new THREE.PlaneGeometry(1200, 4200).rotateX(-Math.PI / 2), this.mat.dirt); s.position.set(1580, -0.9, -289); s.rotation.y = 0.503; s.renderOrder = 4; G.add(s);
    const R = rng(8), hull = new Geo(4); hull.color(0x5b3a24).ext(0.75, 0, 0.7, 0); const L = 13; for (let i = 0; i < 12; i++) { const f = t => { const u = t / 12 * 2 - 1; return [Math.max(0.08, 1.5 * (1 - u ** 4 * 0.92)), u * L / 2, 0.2 + u * u * 1.5]; }, [a, z0, y0] = f(i), [b, z1, y1] = f(i + 1); for (const s2 of [1, -1]) { const q = [[s2 * a * 0.45, -0.5, z0], [s2 * b * 0.45, -0.5, z1], [s2 * b, y1 + 0.5, z1], [s2 * a, y0 + 0.5, z0]]; hull.color(0x5b3a24); hull.quad(...(s2 < 0 ? q : [q[1], q[0], q[3], q[2]])); } hull.color(0x7c5a3c); hull.quad([-a, y0 + 0.42, z0], [-b, y1 + 0.42, z1], [b, y1 + 0.42, z1], [a, y0 + 0.42, z0]); } hull.color(0x2b5f7a).ext(0.6, 0, 0.6, 0); for (const x of [-1.2, 1.2]) for (const z of [-3, 0, 3]) hull.tube([x, 0.7, z], [x, 2.6, z], 0.04, 5); hull.color(0x9c8a5a); hull.box(0, 2.66, 0, 2.9, 0.08, 7); const hg = hull.build(), N = 12, bo = new THREE.InstancedMesh(hg, this.mat.kit, N); for (let i = 0; i < N; i++) { const z = -1050 + i * 125 + R() * 50; bo.setMatrixAt(i, M4(this.bankX(z) + 14 + (i % 3) * 26 + R() * 16, -1.2, z, 0, 0.35 + R() * 0.5, 0, 0.9 + R() * 0.6)); } bo.computeBoundingSphere(); G.add(bo);
  }
}
