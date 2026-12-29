// Builds client/public/assets/map.json from a raw OpenStreetMap extract (tools/raw/osm.json).
// Map data (c) OpenStreetMap contributors, ODbL.
import fs from 'fs'; import sharp from 'sharp';
const LAT0 = 11.5660, LON0 = 104.9275, KY = 110574, KX = 111320 * Math.cos(LAT0 * Math.PI / 180);
// x = east, z = south (three.js, -z = north)
const P = (lat, lon) => [(lon - LON0) * KX, -(lat - LAT0) * KY];
const QUERY = '[out:json][timeout:90];(way["highway"~"^(trunk|primary|secondary|tertiary|residential|unclassified|living_street|trunk_link|primary_link|secondary_link|pedestrian)$"](11.548,104.912,11.583,104.940);way["building"](11.548,104.912,11.583,104.940);relation["building"](11.548,104.912,11.583,104.940);way["leisure"~"park|garden"](11.548,104.912,11.583,104.940);way["natural"="water"](11.540,104.905,11.590,104.950);relation["natural"="water"](11.540,104.905,11.590,104.950);way["tourism"](11.548,104.912,11.583,104.940);way["amenity"="place_of_worship"](11.548,104.912,11.583,104.940););out body geom;';
if (!fs.existsSync('raw/osm.json')) { fs.mkdirSync('raw', { recursive: true }); fs.writeFileSync('raw/osm.json', await (await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', headers: { 'User-Agent': 'koyun-game-builder' }, body: new URLSearchParams({ data: QUERY }) })).text()); }
const osm = JSON.parse(fs.readFileSync('raw/osm.json', 'utf8'));

const nodes = new Map(), adj = new Map(), roads = [];
const cost = { primary: 1, trunk: 1, secondary: 1, primary_link: 1.2, secondary_link: 1.2, trunk_link: 1.2, tertiary: 1.05, residential: 1.6, unclassified: 1.6, living_street: 2, pedestrian: 9 };
const halfW = { trunk: 7.5, primary: 7, secondary: 7, tertiary: 5.2, primary_link: 4, secondary_link: 4, trunk_link: 4, residential: 3.4, unclassified: 3.2, living_street: 2.6, pedestrian: 2 };
for (const e of osm.elements) {
  const t = e.tags || {};
  if (e.type !== 'way' || !t.highway || !e.nodes) continue;
  const pts = e.geometry.map(g => P(g.lat, g.lon));
  roads.push({ c: t.highway, name: t['name:en'] || t.name || '', hw: halfW[t.highway] || 3, pts, oneway: t.oneway === 'yes' });
  e.nodes.forEach((n, i) => nodes.set(n, pts[i]));
  for (let i = 1; i < e.nodes.length; i++) {
    const a = e.nodes[i - 1], b = e.nodes[i], d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    const rec = { d: d * (cost[t.highway] || 2), hw: halfW[t.highway], name: t['name:en'] || '' };
    (adj.get(a) || adj.set(a, []).get(a)).push({ to: b, ...rec }); (adj.get(b) || adj.set(b, []).get(b)).push({ to: a, ...rec });
  }
}
const nearest = (lat, lon) => { const [x, z] = P(lat, lon); let best, bd = 1e9; for (const [id, p] of nodes) { if (!adj.has(id)) continue; const pd = adj.get(id).some(a => a.hw >= 5) ? 0 : 60; const d = Math.hypot(p[0] - x, p[1] - z) + pd; if (d < bd) { bd = d; best = id; } } return best; };
function path(a, b, used) {
  const dist = new Map([[a, 0]]), prev = new Map(), open = new Set([a]);
  while (open.size) {
    let u, ud = 1e12; for (const o of open) if (dist.get(o) < ud) { ud = dist.get(o); u = o; }
    open.delete(u); if (u === b) break;
    for (const e of adj.get(u) || []) { const nd = ud + e.d * (used.has(e.to) && e.to !== b ? 30 : 1); if (nd < (dist.get(e.to) ?? 1e12)) { dist.set(e.to, nd); prev.set(e.to, { u, hw: e.hw }); open.add(e.to); } }
  }
  const out = []; let c = b; while (c !== a) { const p = prev.get(c); if (!p) throw new Error('no path'); out.push({ id: c, hw: p.hw }); c = p.u; } return out.reverse();
}
const TRACKS = [
  { id: 'riverside', start: 110, name: 'Riverside', km: 'ដងទន្លេ', wp: [[11.5652, 104.9327], [11.5700, 104.9313], [11.5745, 104.9282], [11.5752, 104.9243], [11.5735, 104.9236], [11.5690, 104.9243], [11.5655, 104.9262], [11.5648, 104.9285], [11.5655, 104.9317]] },
  { id: 'capital', start: 110, name: 'Grand Capital', km: 'រាជធានី', wp: [[11.5652, 104.9327], [11.5700, 104.9313], [11.5745, 104.9282], [11.5752, 104.9243], [11.5735, 104.9236], [11.5690, 104.9243], [11.5574, 104.9280], [11.5558, 104.9310], [11.5562, 104.9334], [11.5600, 104.9327], [11.5632, 104.9325]] },
  { id: 'market', start: 70, name: 'Phsar Thmei', km: 'ផ្សារធំថ្មី', wp: [[11.5702, 104.9238], [11.5735, 104.9236], [11.5752, 104.9215], [11.5735, 104.9185], [11.5700, 104.9185], [11.5684, 104.9205], [11.5676, 104.9235]] },
];
const resample = (pts, step, closed) => { const P2 = closed ? [...pts, pts[0]] : pts; const out = []; let carry = 0; for (let i = 1; i < P2.length; i++) { const a = P2[i - 1], b = P2[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1e-6) continue; let s = carry; while (s < L) { const f = s / L; out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]); s += step; } carry = s - L; } return out; };
const smooth = (pts, r) => { const n = pts.length; return pts.map((_, i) => { let x = 0, z = 0, w = 0, W = 0; for (let k = -r; k <= r; k++) { const g = Math.exp(-2.2 * (k / r) ** 2), p = pts[(i + k + n * 4) % n]; x += p[0] * g; z += p[1] * g; w += p[2] * g; W += g; } return [x / W, z / W, w / W]; }); };

const tracks = TRACKS.map(T => {
  const ids = T.wp.map(w => nearest(...w)), used = new Set(); let seq = [];
  for (let i = 0; i < ids.length; i++) { const a = ids[i], b = ids[(i + 1) % ids.length]; if (a === b) continue; const s = path(a, b, used); s.forEach(n => used.add(n.id)); seq.push(...s); }
  // strip out-and-back spurs
  let ch = true; while (ch) { ch = false; for (let i = 0; i < seq.length; i++) { const n = seq.length; if (n > 4 && seq[i].id === seq[(i + 2) % n].id) { const rm = new Set([(i + 1) % n, (i + 2) % n]); seq = seq.filter((_, k) => !rm.has(k)); ch = true; break; } } }
  let pts = seq.map(n => [...nodes.get(n.id), Math.min(7.5, Math.max(5.4, n.hw))]);
  pts = resample(pts, 1.5, true); pts = smooth(pts, 14); pts = smooth(pts, 9); pts = resample(pts, 3, true);
  // enforce a minimum corner radius so the drivable corridor never folds
  for (let it = 0; it < 400; it++) { let bad = 0; const n = pts.length; const q = pts.map(p => [...p]); for (let i = 0; i < n; i++) { const a = pts[(i - 3 + n) % n], b = pts[i], c = pts[(i + 3) % n]; let t = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]); t = Math.atan2(Math.sin(t), Math.cos(t)); const R = 9 / Math.max(1e-4, Math.abs(t)); if (R < 17) { bad++; for (let k = -4; k <= 4; k++) { const j = (i + k + n) % n; const u = pts[(j - 1 + n) % n], v = pts[(j + 1) % n]; q[j][0] = pts[j][0] * .7 + (u[0] + v[0]) * .15; q[j][1] = pts[j][1] * .7 + (u[1] + v[1]) * .15; } } } pts = q; if (!bad) break; if (it === 399) console.log(T.id, 'tight samples', bad); }
  pts = resample(pts, 4, true);
  { const k = Math.round(T.start / 4); pts = [...pts.slice(k), ...pts.slice(0, k)]; }
  let L = 0; pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; L += Math.hypot(q[0] - p[0], q[1] - p[1]); });
  console.log(T.id, 'samples', pts.length, 'length', L.toFixed(0) + 'm');
  return { id: T.id, name: T.name, km: T.km, length: Math.round(L), pts };
});

const all = tracks.flatMap(t => t.pts);
const grid = new Map(); const gk = (x, z) => Math.floor(x / 60) + ',' + Math.floor(z / 60);
all.forEach(p => { const k = gk(p[0], p[1]); (grid.get(k) || grid.set(k, []).get(k)).push(p); });
const routeDist = (x, z) => { let b = 1e9; const cx = Math.floor(x / 60), cz = Math.floor(z / 60); for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) for (const p of grid.get((cx + i) + ',' + (cz + j)) || []) b = Math.min(b, Math.hypot(p[0] - x, p[1] - z)); return b; };

const LM = { palace: [11.5636, 104.9308], museum: [11.5657, 104.9291], independence: [11.5564, 104.9281], watphnom: [11.5761, 104.9231], market: [11.5696, 104.9210], vattanac: [11.573579, 104.918468], station: [11.5723, 104.9167], sokha: [11.5683, 104.9368] };
const landmarks = Object.fromEntries(Object.entries(LM).map(([k, v]) => [k, P(...v).map(n => +n.toFixed(1))]));
const inPoly = (x, z, poly) => { let r = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) r = !r; } return r; };
const named = n => osm.elements.find(e => (e.tags?.['name:en'] === n || e.tags?.name === n) && !e.tags.building && e.geometry);
const poly = e => e.geometry.map(g => P(g.lat, g.lon).map(v => +v.toFixed(1)));
const palacePoly = poly(named('Royal Palace'));
const marketB = osm.elements.filter(e => e.tags?.building && e.bounds && (() => { const [x, z] = P((e.bounds.minlat + e.bounds.maxlat) / 2, (e.bounds.minlon + e.bounds.maxlon) / 2); return Math.hypot(x - landmarks.market[0], z - landmarks.market[1]) < 75; })());
console.log('market area buildings', marketB.map(e => (e.tags['name:en'] || e.tags.name || '-') + ':' + (e.bounds ? P(e.bounds.minlat, e.bounds.minlon).concat(P(e.bounds.maxlat, e.bounds.maxlon)).map(Math.round).join('/') : '')).join('  '));

const simplify = (pts, tol) => { const out = []; for (const p of pts) { const n = out.length; if (n > 1) { const a = out[n - 2], b = out[n - 1]; const L = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1; if (Math.abs((p[0] - a[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (p[1] - a[1])) / L < tol) out.pop(); } if (!out.length || Math.hypot(p[0] - out.at(-1)[0], p[1] - out.at(-1)[1]) > .4) out.push(p); } return out; };
const area = p => { let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] + p[i][0]) * (p[j][1] - p[i][1]); return a / 2; };
const buildings = []; let cut = 0;
for (const e of osm.elements) {
  const t = e.tags || {}; if (!t.building) continue;
  const g = e.geometry || e.members?.find(m => m.role === 'outer')?.geometry; if (!g || g.length < 4) continue;
  let p = simplify(g.map(q => P(q.lat, q.lon)).slice(0, -1), .35); if (p.length < 3) continue; if (area(p) < 0) p.reverse();
  const cx = p.reduce((a, q) => a + q[0], 0) / p.length, cz = p.reduce((a, q) => a + q[1], 0) / p.length, A = Math.abs(area(p));
  if (A < 14) continue;
  const d = Math.min(...p.map(q => routeDist(q[0], q[1])), routeDist(cx, cz)); if (d > 170 && !(A > 900 && d < 230)) continue;
  if (inPoly(cx, cz, palacePoly)) continue;
  const near = (k, r) => Math.hypot(cx - landmarks[k][0], cz - landmarks[k][1]) < r;
  if (near('market', 78) || near('independence', 30) || near('watphnom', 62) || near('vattanac', 45)) continue;
  if (near('museum', 48)) continue;
  if (d < 9.2) { cut++; continue; }
  let h = parseFloat(t.height) || (parseFloat(t['building:levels']) || 0) * 3.4 + (t['building:levels'] ? 1 : 0); const seed = Math.abs(Math.sin(cx * 12.9 + cz * 78.2) * 43758.5) % 1;
  if (!h) h = A < 60 ? 6.5 + seed * 7 : A < 260 ? 8 + seed * 11 : A < 900 ? 9 + seed * 12 : 10 + seed * 9;
  buildings.push([Math.round(h * 10), ...p.flatMap(q => [Math.round(q[0] * 10), Math.round(q[1] * 10)])]);
}
const outRoads = []; for (const r of roads) { const near = r.pts.some(p => routeDist(p[0], p[1]) < 200); if (!near) continue; outRoads.push({ w: r.hw, n: r.name, p: simplify(r.pts, .2).flatMap(q => [Math.round(q[0] * 10), Math.round(q[1] * 10)]) }); }
const parks = osm.elements.filter(e => (e.tags?.leisure === 'park' || e.tags?.leisure === 'garden') && e.geometry).map(poly).filter(p => p.some(q => routeDist(...q) < 150));
// west bank of the Tonle Sap: outline points of the water polygons near the route
const bank = []; for (const e of osm.elements) if (e.tags?.natural === 'water') for (const g of (e.members ? e.members.filter(m => m.role === 'outer').map(m => m.geometry) : [e.geometry])) if (g) for (const q of g) if (q) { const [x, z] = P(q.lat, q.lon); if (z > -1900 && z < 1500 && x > -200 && x < 1700) bank.push([Math.round(x), Math.round(z)]); }
const bins = new Map(); for (const b of bank) { if (b[1] < -1200 || b[1] > 340 || routeDist(b[0], b[1]) > 260 || inPoly(b[0], b[1], palacePoly) || b[0] < 660 + b[1] * .62) continue; const k = Math.round(b[1] / 50); if (!bins.has(k) || bins.get(k)[0] < b[0]) bins.set(k, b); }
const west = [[-420, -1700], ...[...bins.values()].sort((a, b) => a[1] - b[1]), [905, 420], [1010, 640], [1080, 900], [1250, 1200], [1300, 1700]];
console.log('buildings', buildings.length, 'cut', cut, 'roads', outRoads.length, 'parks', parks.length, 'bank', west.length);
const f = v => +v.toFixed(2);
fs.writeFileSync('../client/public/assets/map.json', JSON.stringify({ attribution: '© OpenStreetMap contributors (ODbL)', landmarks, palace: palacePoly, tracks: tracks.map(t => ({ ...t, pts: t.pts.flatMap(p => p.map(f)) })), roads: outRoads, parks: parks.map(p => p.flat()), buildings, bank: west }));
fs.mkdirSync('../server', { recursive: true }); fs.writeFileSync('../server/tracks.json', JSON.stringify(tracks.map(({ id, name, km, length }) => ({ id, name, km, length })), null, 1));
console.log('map.json', fs.statSync('../client/public/assets/map.json').size);
const S = .55, W = 1500, Hh = 1500, tx = x => ((x + 1300) * S).toFixed(1), tz = z => ((z + 1400) * S).toFixed(1);
const col = ['#e33', '#26c', '#1a4'];
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${Hh}"><rect width="100%" height="100%" fill="#eee"/>${parks.map(p => `<polygon fill="#bd9" points="${p.map(q => tx(q[0]) + ',' + tz(q[1])).join(' ')}"/>`).join('')}<polygon fill="#fd8" points="${palacePoly.map(q => tx(q[0]) + ',' + tz(q[1])).join(' ')}"/>${outRoads.map(r => { const s = []; for (let i = 0; i < r.p.length; i += 2) s.push(tx(r.p[i] / 10) + ',' + tz(r.p[i + 1] / 10)); return `<polyline fill="none" stroke="#bbb" stroke-width="${r.w * 2 * S}" points="${s.join(' ')}"/>`; }).join('')}${buildings.map(b => { const s = []; for (let i = 1; i < b.length; i += 2) s.push(tx(b[i] / 10) + ',' + tz(b[i + 1] / 10)); return `<polygon fill="#a98" points="${s.join(' ')}"/>`; }).join('')}${tracks.map((t, i) => `<polygon fill="none" stroke="${col[i]}" stroke-width="${i == 1 ? 7 : 4}" stroke-opacity=".7" points="${t.pts.map(p => tx(p[0]) + ',' + tz(p[1])).join(' ')}"/>`).join('')}${west.map(b => `<circle cx="${tx(b[0])}" cy="${tz(b[1])}" r="4" fill="#09f"/>`).join('')}${Object.entries(landmarks).map(([k, v]) => `<circle cx="${tx(v[0])}" cy="${tz(v[1])}" r="6" fill="#c0c"/><text x="${tx(v[0])}" y="${tz(v[1])}" font-size="16">${k}</text>`).join('')}</svg>`;
await sharp(Buffer.from(svg)).png().toFile('raw/map.png');

