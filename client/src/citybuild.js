import { M4 } from './models.js';
import { City } from './city.js';
import { clamp, rng } from './physics.js';
import { buildLandmarks } from './landmarks.js';

const pause = () => new Promise(r => setTimeout(r));
const PAVE = 2.3;

/** Builds the open city into a World: streets from the OSM graph, kerbs, buildings, trees, wires, stalls and the quay. */
export async function buildCity(W, data, onProgress) {
  const q = W.e.q, D = q.detail, T = (W.track = new City(data, W.map)), R = rng(4242);
  W.pg = new Map(); for (let i = 0; i < T.n; i++) { const k = Math.floor(T.x[i] / 50) + ',' + Math.floor(T.z[i] / 50); (W.pg.get(k) || W.pg.set(k, []).get(k)).push(i); }
  W.near = (x, z, max = 200) => { let b = max * max; const r = Math.ceil(max / 50), cx = Math.floor(x / 50), cz = Math.floor(z / 50); W.ni = -1; for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) { const c = W.pg.get(cx + i + ',' + (cz + j)); if (c) for (const p of c) { const d = (T.x[p] - x) ** 2 + (T.z[p] - z) ** 2; if (d < b) { b = d; W.ni = p; } } } return Math.sqrt(b); };
  W.bank = T.bank; W.bankX = z => T.bankX(z); const loc = {}, gap = (x, z) => { const l = T.locate(x, z, 0, loc); return Math.abs(l.lat) - l.hw; };
  W.onRoad = (x, z, pad = 0) => gap(x, z) < pad; W.roads = []; const parks = W.map.parks; W.map.parks = data.parks; W.ground(T); W.map.parks = parks; onProgress(0.12); await pause();
  streets(W, T); onProgress(0.25); await pause(); buildLandmarks(W, () => true); onProgress(0.32); await pause();
  let n = 0; for (const b of data.buildings) { const p = []; for (let i = 1; i < b.length; i += 2) p.push([b[i] / 10, b[i + 1] / 10]); let A = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) A += p[j][0] * p[i][1] - p[i][0] * p[j][1]; if (A > 0) p.reverse(); W.building({ p, h: b[0] / 10, A: Math.abs(A / 2) }, D); if (++n % 240 === 0) { onProgress(0.32 + 0.4 * n / data.buildings.length); await pause(); } }
  dressing(W, T, R, D, gap); onProgress(0.78); await pause(); return T;
}

function streets(W, T) {
  const N = T.N, deg = T.adj.map(l => l.length), wide = new Float32Array(N.length); for (const g of T.segs) { wide[g.a] = Math.max(wide[g.a], g.hw); wide[g.b] = Math.max(wide[g.b], g.hw); }
  const loc = {};
  for (const w of T.ways) {
    const p = w.i.map(i => N[i]), m = p.length; let s = 0; const off = (k, lat) => { // mitred cross-section at vertex k
      const a = p[Math.max(0, k - 1)], b = p[k], c = p[Math.min(m - 1, k + 1)], d0 = [b[0] - a[0], b[1] - a[1]], d1 = [c[0] - b[0], c[1] - b[1]], l0 = Math.hypot(...d0) || 1, l1 = Math.hypot(...d1) || 1; if (k === 0) { d0[0] = d1[0]; d0[1] = d1[1]; } if (k === m - 1) { d1[0] = d0[0]; d1[1] = d0[1]; } const L0 = k ? l0 : l1, L1 = k < m - 1 ? l1 : l0; let tx = d0[0] / L0 + d1[0] / L1, tz = d0[1] / L0 + d1[1] / L1; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l; const cs = Math.max(0.5, tx * d1[0] / L1 + tz * d1[1] / L1); return [b[0] + tz * lat / cs, b[1] - tx * lat / cs]; };
    for (let k = 1; k < m; k++) {
      const a = p[k - 1], b = p[k], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue; const h = w.w, pieces = Math.max(1, Math.ceil(L / 40)), mk = h >= 5 ? 1 : 0, f = [1, 0.5, 0, -0.5, -1];
      for (let q = 0; q < pieces; q++) { const t0 = q / pieces, t1 = (q + 1) / pieces, at = (lat, t) => { const A = off(k - 1, lat), B = off(k, lat); return [A[0] + (B[0] - A[0]) * t, 0.03, A[1] + (B[1] - A[1]) * t]; }, g = W.cell(a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0).road, s0 = s + L * t0, s1 = s + L * t1; for (let e = 0; e < 4; e++) { const u = f[e] * h, v = f[e + 1] * h, Q = [at(u, t0), at(v, t0), at(v, t1), at(u, t1)]; g.quad(...Q, Q.flatMap(c => [c[0], c[2]]), [[u, s0, h, mk], [v, s0, h, mk], [v, s1, h, mk], [u, s1, h, mk]]); } }
      // raised pavement and kerb, left out wherever another street crosses
      const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, n = Math.max(1, Math.round(L / 5)); for (const sd of [1, -1]) for (let q = 0; q < n; q++) {
        const c0 = L * q / n, c1 = L * (q + 1) / n, X = (d, lat) => [a[0] + ux * d + uz * lat * sd, a[1] + uz * d - ux * lat * sd]; let clear = true; for (const d of [c0 + 0.2, c1 - 0.2]) { const [x, z] = X(d, h + 1.2), l = T.locate(x, z, 0, loc); if (Math.abs(l.lat) - l.hw < 1.05) clear = false; } if (!clear) continue; const mid = X((c0 + c1) / 2, h + 1), C = W.cell(...mid), P = (d, lat, y) => { const [x, z] = X(d, lat); return [x, y, z]; }, strip = (geo, l0, l1, y0, y1) => { const Q = sd > 0 ? [P(c0, l1, y1), P(c0, l0, y0), P(c1, l0, y0), P(c1, l1, y1)] : [P(c0, l0, y0), P(c0, l1, y1), P(c1, l1, y1), P(c1, l0, y0)]; geo.quad(...Q, Q.flatMap(v => [v[0] + v[1], v[2]])); };
        const red = h > 6 && (Math.floor((s + c0) / 5) & 1); C.trim.ext(0, 0, 0, 0).color(h > 6 ? (red ? 0xa8392b : 0xd9d2c4) : 0xb0a89a); strip(C.trim, h, h + 0.04, 0.02, 0.16); strip(C.trim, h + 0.04, h + 0.26, 0.16, 0.165); C.paving.color(h > 5 ? [1.05, 0.95, 0.86] : [0.86, 0.82, 0.78]); strip(C.paving, h + 0.26, h + PAVE, 0.165, 0.168);
      }
      s += L;
    }
  }
  // clean asphalt over every junction hides overlapping lane paint
  N.forEach((c, i) => { if (deg[i] < 3) return; const r = wide[i] * 1.06, g = W.cell(c[0], c[1]).junction, n = 22, C = [c[0], 0.032, c[1]]; for (let k = 0; k < n; k++) { const a = k / n * 6.2832, b = (k + 1) / n * 6.2832, A = [c[0] + Math.cos(b) * r, 0.032, c[1] + Math.sin(b) * r], B = [c[0] + Math.cos(a) * r, 0.032, c[1] + Math.sin(a) * r]; const v = [C, A, B].map((q, j) => g.vert(...q, 0, 1, 0, q[0], q[2], [j ? 7.4 : 0, 0, 10, 0])); g.i.push(...v); } });
}

function dressing(W, T, R, D, gap) {
  const free = (x, z, r) => !T.push(x, z, r), put = (k, x, z, ry, y = 0.165, s = 1, t) => W.put(k, M4(x, y, z, 0, ry, 0, s), t), river = (x, z) => T.bankX(z) - x;
  const wires = [];
  for (const w of T.ways) {
    let tree = 6 + R() * 8, lamp = 14, pole = 10, prop = 5; const big = w.w > 5; let last = null;
    for (let k = 1; k < w.i.length; k++) {
      const a = T.N[w.i[k - 1]], b = T.N[w.i[k]], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1) continue; const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, th = Math.atan2(ux, uz), at = (d, lat) => [a[0] + ux * d + uz * lat, a[1] + uz * d - ux * lat];
      for (let d = 0; d < L; d += 1.5) {
        tree -= 1.5; lamp -= 1.5; pole -= 1.5; prop -= 1.5; const sd = R() < 0.5 ? 1 : -1, open = (lat, r) => { const [x, z] = at(d, lat); return Math.abs(gap(x, z)) > 0.2 && gap(x, z) > Math.abs(lat) - w.w - 0.5 && free(x, z, r) ? [x, z] : null; };
        const [cx, cz] = at(d, 0), quay = river(cx, cz) < 85;
        if (tree < 0) { tree = (big ? 8 : 17) + R() * 7; const p = open(sd * (w.w + 1.35), 0.6); if (p && R() < (big ? 0.9 : 0.45)) { put(quay || R() < 0.14 ? 'palm' + (R() < 0.5 ? 0 : 1) : 'tree' + Math.floor(R() * 3), ...p, R() * 6, 0.1, big ? 0.72 + R() * 0.35 : 0.55 + R() * 0.2); T.post(...p, 0.3); } }
        if (big && lamp < 0) { lamp = 36; for (const e of w.w > 6 ? [1, -1] : [sd]) { const p = open(e * (w.w + 0.55), 0.3); if (p) { put('lamp', ...p, th - e * Math.PI / 2); T.post(...p, 0.14); } } }
        if (!quay && pole < 0) { pole = 31; const p = open(w.w + 0.7, 0.3); if (p) { put('pole', ...p, th + Math.PI / 2); T.post(...p, 0.2); if (last && Math.hypot(last[0] - p[0], last[1] - p[1]) < 46) wires.push([last, [...p, th]]); last = [...p, th]; } else last = null; }
        if (prop < 0 && D > 0.3) {
          prop = (7 + R() * 15) / D; const p = open(sd * (w.w + 1.2), 0.7), face = th - sd * Math.PI / 2, r = R(); if (!p || W.near(p[0], p[1], 40) > 30) continue;
          if (r < 0.42) { for (let j = 0, m = 1 + Math.floor(R() * 4); j < m; j++) { const v = open(sd * (w.w + 1.2), 0.5), [x, z] = at(d + j * 0.75, sd * (w.w + 1.15)); if (v && gap(x, z) > 0.6 && free(x, z, 0.5)) { put(R() < 0.5 ? 'motoR' : 'motoB', x, z, face + Math.PI + 0.3 + R() * 0.2); T.post(x, z, 0.45); } } }
          else if (r < 0.56) { put('umbrella', ...p, R() * 3); put('stall', ...p, face); T.post(...p, 0.8); const c = at(d + 1.7, sd * (w.w + 1.3)); if (free(...c, 0.4) && gap(...c) > 0.6) put('chair', ...c, R() * 6); }
          else if (r < 0.66) { const [x, z] = at(d, sd * (w.w - 1.05)); if (big) { put('remork', x, z, th + (sd > 0 ? 0 : Math.PI), 0.03); T.post(x, z, 0.8); T.post(x + ux * 1.6, z + uz * 1.6, 0.5); } }
          else if (r < 0.76 && big) { const [x, z] = at(d, sd * (w.w - 1.2)); put('car', x, z, th + (sd > 0 ? 0 : Math.PI), 0.03); T.post(x - ux * 1.1, z - uz * 1.1, 1); T.post(x + ux * 1.1, z + uz * 1.1, 1); }
          else { put('crate', ...p, R() * 3); const c = at(d + 0.9, sd * (w.w + 1.4)); if (gap(...c) > 0.6) put('jerry', ...c, R() * 3); }
        }
      }
    }
  }
  const g0 = Math.round(4 + 6 * D); for (const [a, b] of wires) { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), g = W.cell(a[0], a[1]).cable, ha = [Math.cos(a[2] + Math.PI), -Math.sin(a[2] + Math.PI)]; for (let w = 0; w < g0; w++) { const hi = w < 4, o = hi ? [-0.75, -0.3, 0.3, 0.75][w] : (R() - 0.5) * 0.35, y = hi ? 8.6 : 6.9 - R(), sag = (hi ? 0.4 : 0.6 + R() * 0.6) * L / 31, r = hi ? 0.016 : 0.014 + R() * 0.02; let pr = null; for (let k = 0; k <= 5; k++) { const t = k / 5, x = a[0] + (b[0] - a[0]) * t + ha[0] * o, z = a[1] + (b[1] - a[1]) * t + ha[1] * o, yy = y - sag * 4 * t * (1 - t); if (pr) { g.quad([pr[0], pr[1] - r, pr[2]], [x, yy - r, z], [x, yy + r, z], [pr[0], pr[1] + r, pr[2]]); g.quad([pr[0] - ha[0] * r, pr[1], pr[2] - ha[1] * r], [x - ha[0] * r, yy, z - ha[1] * r], [x + ha[0] * r, yy, z + ha[1] * r], [pr[0] + ha[0] * r, pr[1], pr[2] + ha[1] * r]); } pr = [x, yy, z]; } } }
  // the quay: balustrade, palms and flags beside the Tonle Sap
  for (let z = -1190; z < 1180; z += 2) { const x = T.bankX(z) - 0.9, x1 = T.bankX(z + 2) - 0.9; put('balu', (x + x1) / 2, z + 1, Math.atan2(x1 - x, 2) + Math.PI / 2, 0.02); if (z % 14 === 0 && free(x - 5, z, 1)) { put('palm' + (R() < 0.5 ? 0 : 1), x - 5, z, R() * 6, 0, 0.9 + R() * 0.35); T.post(x - 5, z, 0.3); } if (z % 22 === 0 && z > -900 && z < 300) { put('flag', x - 2.2, z, 0, 0.02); W.put('flagcloth', M4(x - 2.2, 8.2, z, 0, 0.9), Math.floor(R() * 9)); T.post(x - 2.2, z, 0.12); } }
  for (const p of W.cityParks) { let cx = 0, cz = 0; const m = p.length / 2; for (let i = 0; i < p.length; i += 2) { cx += p[i] / m; cz += p[i + 1] / m; } const big = Math.hypot(p[0] - cx, p[1] - cz); for (let k = 0; k < clamp(big * 0.35, 5, 34) * Math.max(0.5, D); k++) { const i = Math.floor(R() * m), f = 0.15 + R() * 0.75, x = cx + (p[i * 2] - cx) * f, z = cz + (p[i * 2 + 1] - cz) * f; if (gap(x, z) > 2.5 && free(x, z, 0.7)) { put(R() < 0.25 ? 'palm1' : 'tree' + Math.floor(R() * 3), x, z, R() * 6, 0, 0.75 + R() * 0.5); T.post(x, z, 0.3); } } }
  if (W.hill) for (let k = 0; k < 110 * Math.max(0.5, D); k++) { const a = R() * 6.283, r = 27 + R() * 31; if (Math.cos(a) > 0.93) continue; const H = W.hill.prof; let y = 0; for (let i = 1; i < H.length; i++) if (r <= H[i - 1][0] && r >= H[i][0]) y = H[i - 1][1] + (H[i][1] - H[i - 1][1]) * (H[i - 1][0] - r) / (H[i - 1][0] - H[i][0]); put('tree' + Math.floor(R() * 3), W.hill.x + Math.cos(a) * r, W.hill.z + Math.sin(a) * r, R() * 6, y - 0.3, 0.8 + R() * 0.55); }
  for (let i = 0; i < 90 * D; i++) { const z = -1500 + i * 2600 / (90 * D), x = 555 + Math.max(0, z + 900) * 0.55 + R() * 45; put('tree' + (i % 3), x, z, R() * 6, -1, 1.3 + R() * 0.8); }
  // palm-juice jars to refill the boost
  for (let k = 0; k < 90; k++) { const g = T.segs[Math.floor(R() * T.segs.length)], f = 0.2 + R() * 0.6, lat = (R() - 0.5) * g.hw; if (g.L > 12) T.pickups.push({ x: g.ax + (g.bx - g.ax) * f + Math.cos(g.th) * lat, z: g.az + (g.bz - g.az) * f - Math.sin(g.th) * lat, taken: 0 }); }
}

/** Top-down picture of the whole city for the minimap and the big map. */
export function drawMap(T, base, parks, scale = 0.5) {
  const [X0, Z0, Z1] = T.bounds, w = Math.round(2420 * scale), h = Math.round((Z1 - Z0 + 40) * scale), c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), X = x => (x - X0 + 20) * scale, Z = z => (z - Z0 + 20) * scale; g.fillStyle = '#12385c'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#2f7fae'; g.beginPath(); g.moveTo(w, 0); for (let z = Z0 - 20; z <= Z1 + 20; z += 40) g.lineTo(X(T.bankX(z)), Z(z)); g.lineTo(w, h); g.fill(); const poly = (p, col) => { g.fillStyle = col; g.beginPath(); for (let i = 0; i < p.length; i += 2) g[i ? 'lineTo' : 'moveTo'](X(p[i]), Z(p[i + 1])); g.fill(); }; for (const p of parks) poly(p, '#2f6b4a'); poly(base.palace.flat(), '#b98a2a');
  g.strokeStyle = '#0b2540'; g.lineWidth = 1; g.beginPath(); for (const e of T.edges) { g.moveTo(X(e[0]), Z(e[1])); g.lineTo(X(e[2]), Z(e[3])); } g.stroke(); g.lineCap = 'round'; g.lineJoin = 'round'; for (const [lo, col] of [[0, '#7f9cb8'], [5, '#d5e2ee']]) for (const k of T.ways) { if ((k.w >= 5) !== (lo === 5)) continue; g.strokeStyle = col; g.lineWidth = k.w * 1.7 * scale; g.beginPath(); k.i.forEach((i, q) => g[q ? 'lineTo' : 'moveTo'](X(T.N[i][0]), Z(T.N[i][1]))); g.stroke(); }
  return { canvas: c, X, Z, scale };
}
