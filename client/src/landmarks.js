import * as THREE from 'three';
import { M4 } from './models.js';
import { rng } from './physics.js';

const GOLD = [1.15, 0.72, 0.16], ORANGE = [1.2, 0.56, 0.2], GREEN = [0.16, 0.42, 0.2], CREAM = 0xe6d3a0, WHITE = 0xe9e3d4, TERRA = 0x9a4327, STONE = 0x8f5a42;

/** Khmer roof: stacked steep gables with concave slopes, contrasting borders and upswept finials. */
function khmerRoof(G, m, w, d, y, h, tiers = 3, tint = ORANGE, border = GREEN) {
  const { tiles: t, metal: g } = G; t.m = g.m = m;
  for (let k = 0; k < tiers; k++) {
    const W = w * (1 - k * 0.2) / 2, D = d * (0.62 + 0.38 * (1 - k / tiers)) / 2 * (k ? 0.92 : 1), y0 = y + k * h * 0.2, H = h * (0.72 - k * 0.06), prof = [[W * 1.12, 0], [W * 0.66, H * 0.3], [W * 0.3, H * 0.66], [0, H]];
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
      const [x0, a] = prof[i], [x1, b] = prof[i + 1], q = (z0, z1, c) => { t.color(c); const L = Math.hypot(x1 - x0, b - a), uv = [z0, i * 2, z1, i * 2, z1, i * 2 + L, z0, i * 2 + L]; if (s > 0) t.quad([x0, y0 + a, z1], [x0, y0 + a, z0], [x1, y0 + b, z0], [x1, y0 + b, z1], uv); else t.quad([-x0, y0 + a, z0], [-x0, y0 + a, z1], [-x1, y0 + b, z1], [-x1, y0 + b, z0], uv); };
      const e = Math.min(0.9, D * 0.14); q(-D, -D + e, border); q(-D + e, D - e, tint); q(D - e, D, border);
    }
    for (const s of [-1, 1]) { // gable board, gilded, plus chofa finials
      g.color(0xb98527).ext(0.34, 0.75, 0.25, 0); const z = s * (D - 0.05); for (let i = 0; i < 3; i++) { const [x0, a] = prof[i], [x1, b] = prof[i + 1]; const A = [-x0, y0 + a, z], B = [x0, y0 + a, z], C = [x1, y0 + b, z], E = [-x1, y0 + b, z]; if (s > 0) g.quad(A, B, C, E); else g.quad(B, A, E, C); for (const q of [-1, 1]) g.tube([q * x0, y0 + a, z + s * 0.08], [q * x1, y0 + b, z + s * 0.08], h * 0.018, 5); }
      const f = h * 0.2; g.path([[0, y0 + H, z], [0, y0 + H + f * 0.7, z + s * f * 0.25], [0, y0 + H + f * 1.7, z + s * f * 0.05]], h * 0.012, 5); for (const q of [-1, 1]) g.path([[q * W * 1.12, y0, z], [q * W * 1.25, y0 + f * 0.25, z + s * f * 0.1], [q * W * 1.3, y0 + f * 0.8, z + s * f * 0.1]], h * 0.012, 5);
    }
  } t.m = g.m = null;
}

/** Bell stupa (chedei): stepped base, ringed bell, tapering spire. */
function stupa(geo, x, y, z, h, tone, seg = 20) {
  geo.color(tone); const b = h * 0.24; for (let i = 0; i < 4; i++) geo.box(x, y + h * (0.03 + i * 0.045), z, b * 2 * (1 - i * 0.13), h * 0.05, b * 2 * (1 - i * 0.13));
  const p = [[b * 0.98, 0.19], [b * 0.98, 0.22], [b * 0.86, 0.23], [b * 0.9, 0.26], [b * 0.78, 0.27], [b * 0.8, 0.3], [b * 0.66, 0.34], [b * 0.56, 0.42], [b * 0.44, 0.48], [b * 0.3, 0.51], [b * 0.34, 0.52], [b * 0.34, 0.56], [b * 0.22, 0.57]]; for (let i = 0; i < 9; i++) p.push([b * (0.25 - i * 0.021), 0.585 + i * 0.03], [b * (0.2 - i * 0.019), 0.605 + i * 0.03]); p.push([b * 0.03, 0.9], [0, 1]); geo.lathe(x, y, z, p.map(([r, t]) => [r, t * h]), seg);
}

function spire(G, x, y, z, h, w) { const g = G.metal; g.color(0xc08a26).ext(0.3, 0.8, 0.2, 0); const p = []; for (let i = 0; i < 6; i++) { const r = w * (1 - i / 6.5) / 2; p.push([r, h * i * 0.09], [r * 0.93, h * (i * 0.09 + 0.05)], [r * 0.8, h * (i * 0.09 + 0.055)]); } p.push([w * 0.08, h * 0.56], [w * 0.05, h * 0.75], [0, h]); g.lathe(x, y, z, p, 12); }

function hall(G, x, z, ry, w, d, o = {}) {
  const m = M4(x, o.y || 0, z, 0, ry), { wall: q, metal: g, plain: s } = G, wh = o.wall || 5.2, by = o.base ?? 1.6; s.m = g.m = q.m = m; s.color(o.baseTone || 0xcfc6b2); for (let i = 0; i < 3; i++) s.box(0, by * (i + 0.5) / 3, 0, w + 5.4 - i * 1.3, by / 3, d + 5.4 - i * 1.3);
  s.color(o.tone || CREAM); s.box(0, by + wh / 2, 0, w * 0.7, wh, d * 0.86); g.color(o.door || 0x6d2417).ext(0.5, 0, 0.3, 0); const nd = Math.max(2, Math.round(d / 4.2)); for (let i = 0; i < nd; i++) for (const e of [-1, 1]) { const zz = -d * 0.4 + d * 0.8 * (i + 0.5) / nd; g.color(o.door || 0x6d2417); g.box(e * w * 0.352, by + wh * 0.42, zz, 0.12, wh * 0.68, 1.25); g.color(0xb98527).ext(0.35, 0.7, 0.2, 0); g.box(e * w * 0.352, by + wh * 0.8, zz, 0.16, 0.22, 1.6); g.ext(0.5, 0, 0.3, 0); }
  s.color(o.col || WHITE); const nc = Math.max(3, Math.round(d / 3.6)); for (let i = 0; i <= nc; i++) for (const e of [-1, 1]) s.lathe(e * w * 0.5, by, -d / 2 + d * i / nc, [[0.42, 0], [0.42, 0.2], [0.3, 0.32], [0.26, wh * 0.86], [0.38, wh * 0.93], [0.42, wh]], 9); for (let i = 1; i < 4; i++) for (const e of [-1, 1]) s.lathe(-w / 2 + w * i / 4, by, e * d / 2, [[0.42, 0], [0.42, 0.2], [0.3, 0.32], [0.26, wh * 0.86], [0.38, wh * 0.93], [0.42, wh]], 9); s.box(0, by + wh + 0.2, 0, w + 1.2, 0.4, d + 1.2); s.m = g.m = q.m = null;
  khmerRoof(G, m, w + 2.6, d + 2.4, by + wh + 0.4, o.roof || w * 0.75, o.tiers || 3, o.tint, o.border);
}

export function buildLandmarks(W, near) {
  const L = W.map.landmarks, g = (x, z) => W.cell(x, z, true);
  if (near(L.independence, 260)) { // Independence Monument: 37 m sandstone lotus tower with tiered naga antefixes
    const [x, z] = L.independence, G = g(x, z), s = G.stone; s.color(0xb9a88c); s.box(x, 0.3, z, 30, 0.6, 30); s.box(x, 0.85, z, 24, 0.5, 24); s.color(STONE);
    for (let i = 0; i < 3; i++) s.box(x, 1.4 + i * 0.6, z, 17 - i * 1.6, 0.6, 17 - i * 1.6); const by = 2.9;
    for (const a of [0, 1, 2, 3]) { const ry = a * Math.PI / 2, c = Math.cos(ry), n = Math.sin(ry), at = (u, y, v) => [x + u * c + v * n, y, z - u * n + v * c]; for (const e of [-1, 1]) s.box(...at(e * 3.4, by + 4.4, 5.2), 2.4, 8.8, 2.2, ry); s.box(...at(0, by + 8.4, 5.2), 4.8, 1.6, 2, ry); s.box(...at(0, by + 0.9, 7.2), 3.4, 1.8, 2.4, ry); }
    s.box(x, by + 5, z, 7.4, 10, 7.4); s.color(0x231a15); for (const a of [0, 1]) s.box(x, by + 3.6, z, a ? 10.8 : 3, 7, a ? 3 : 10.8); s.color(STONE); let y = by + 9.4;
    for (let i = 0; i < 5; i++) { const w = 11.6 * Math.pow(0.79, i), h = 4.7 * Math.pow(0.9, i); s.color(i % 2 ? 0x9a664c : STONE); s.box(x, y + 0.35, z, w + 1.1, 0.7, w + 1.1); s.box(x, y + 0.95, z, w + 0.4, 0.5, w + 0.4); s.box(x, y + h / 2 + 0.6, z, w * 0.8, h, w * 0.8); s.box(x, y + h / 2 + 0.4, z, w * 0.92, h * 0.86, w * 0.45); s.box(x, y + h / 2 + 0.4, z, w * 0.45, h * 0.86, w * 0.92); for (let k = 0; k < 4; k++) for (const o of [0.5, 0.27, -0.03]) { const a = k * Math.PI / 2, pts = [[w * 0.5, w * o], [w * 0.57, w * o * 1.08], [w * 0.52, w * o * 1.04]].map(([p, q], j) => [x + Math.cos(a) * p - Math.sin(a) * q, y + 0.6 + j * h * 0.42, z + Math.sin(a) * p + Math.cos(a) * q]); s.tube(pts[0], pts[1], w * 0.06, 6, w * 0.035); s.tube(pts[1], pts[2], w * 0.035, 6, 0.02); } y += h; }
    s.lathe(x, y, z, [[2, 0], [2.3, 0.6], [1.7, 1.5], [1.9, 2], [1.1, 3.2], [0.5, 4.6], [0, 6]], 14); W.block(x, z, 14);
  }
  if (near(L.watphnom, 300)) { // Wat Phnom: wooded mound, processional stair, vihara and great white stupa
    const [x, z] = L.watphnom, G = g(x, z), gr = G.grass; gr.color([0.5, 0.84, 0.3]); const prof = [[60, 0], [52, 2.6], [44, 7], [34, 13], [26, 17.5], [20, 19.5], [0, 20]]; gr.lathe(x, -0.1, z, prof, 40); const T = 19.8; G.plain.color(0xcfc7b4); G.plain.box(x, T + 0.3, z, 30, 0.7, 24); stupa(G.plain, x - 8, T, z, 31, 0xd9d3c4, 26);
    hall(G, x + 8, z, Math.PI / 2, 10, 15, { y: T, roof: 8.5, wall: 4.6, base: 1, tint: ORANGE, border: GREEN, tiers: 3 });
    G.plain.color(0xb8ad98); for (let i = 0; i < 40; i++) { const t = i / 40, r = 62 - t * 41, y = t * T; G.plain.box(x + r, y + 0.25, z, 1.1, 0.5, 7.5); } for (const e of [-1, 1]) for (let i = 0; i < 20; i++) { const t = i / 20; G.plain.box(x + 62 - t * 41, t * T + 0.9, z + e * 4.1, 2.3, 1.5, 0.5); } W.hill = { x, z, r: 60, prof }; W.block(x, z, 60);
  }
  if (near(L.palace, 420)) { // Royal Palace: crenellated yellow wall, Throne Hall, Moonlight Pavilion, Silver Pagoda, royal stupas
    const P = W.map.palace, n = P.length; let A = 0; for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % n]; A += a[0] * b[1] - b[0] * a[1]; } W.palace = P;
    for (let i = 0; i < n; i++) { let a = P[i], b = P[(i + 1) % n]; const len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < 2) continue; const ry = Math.atan2(-(b[1] - a[1]), b[0] - a[0]), m = Math.max(1, Math.round(len / 3.2)); for (let k = 0; k < m; k++) { const f = (k + 0.5) / m, x = a[0] + (b[0] - a[0]) * f, z = a[1] + (b[1] - a[1]) * f, s = g(x, z).plain, w = len / m; s.color(CREAM); s.box(x, 1.9, z, w + 0.02, 3.8, 0.5, ry); s.color(WHITE); s.box(x, 0.3, z, w + 0.02, 0.6, 0.72, ry); s.box(x, 3.85, z, w + 0.02, 0.22, 0.78, ry); s.color(CREAM); const c = Math.cos(ry), q = -Math.sin(ry); for (const e of [-0.27, 0.27]) { const X = x + c * e * w, Z = z + q * e * w; s.box(X, 4.35, Z, w * 0.34, 0.8, 0.36, ry); s.box(X, 4.95, Z, w * 0.2, 0.42, 0.3, ry); s.box(X, 5.3, Z, w * 0.09, 0.34, 0.24, ry); } if (k % 3 === 0) { s.color(WHITE); s.box(x - c * w / 2, 2.2, z - q * w / 2, 0.62, 4.4, 0.74, ry); } } }
    const mid = L.palace, ax = 0.46; const at = (u, v) => [mid[0] + Math.cos(ax) * u + Math.sin(ax) * v, mid[1] - Math.sin(ax) * u + Math.cos(ax) * v]; const place = (u, v, f) => { const [x, z] = at(u, v); f(x, z, g(x, z)); };
    place(-8, 10, (x, z, G) => { hall(G, x, z, ax, 22, 46, { roof: 17, wall: 8, tiers: 4, tint: GOLD, border: GREEN }); hall(G, x, z, ax + Math.PI / 2, 14, 40, { roof: 13, wall: 8, tiers: 3, tint: GOLD, border: GREEN }); spire(G, x, 22, z, 34, 8); }); // Throne Hall
    place(58, -58, (x, z, G) => { hall(G, x, z, ax, 13, 34, { roof: 11, wall: 6, base: 4.5, tiers: 4, tint: GOLD, border: GREEN, tone: WHITE }); spire(G, x, 16, z, 20, 5); }); // Chan Chhaya
    place(20, 86, (x, z, G) => { hall(G, x, z, ax + Math.PI / 2, 18, 34, { roof: 14, wall: 7, tiers: 3, tint: GOLD, border: GREEN, tone: 0xc9c3b6 }); }); for (const [u, v, h] of [[-14, 70, 24], [-14, 104, 24], [50, 66, 21], [50, 106, 21]]) place(u, v, (x, z, G) => stupa(G.plain, x, 0, z, h, 0xc3bba8)); for (const [u, v, r] of [[-60, -20, 0], [-55, 40, 1], [34, -20, 0], [30, 30, 1]]) place(u, v, (x, z, G) => hall(G, x, z, ax + r * Math.PI / 2, 9, 20, { roof: 7, wall: 4.4, tiers: 2, tint: ORANGE, border: GREEN }));
  }
  if (near(L.museum, 260)) { // National Museum: terracotta courtyard galleries
    const [x, z] = L.museum, G = g(x, z), a = 0.46, at = (u, v) => [x + Math.cos(a) * u + Math.sin(a) * v, z - Math.sin(a) * u + Math.cos(a) * v], o = { tone: TERRA, col: TERRA, baseTone: 0x8f4a32, tint: [0.8, 0.36, 0.2], border: [0.7, 0.3, 0.17], door: 0x2c1a12, wall: 5.4, tiers: 2 }; hall(G, ...at(24, 0), a, 13, 58, { ...o, roof: 9 }); hall(G, ...at(-24, 0), a, 10, 56, { ...o, roof: 7 }); for (const v of [-27, 27]) hall(G, ...at(0, v), a + Math.PI / 2, 10, 38, { ...o, roof: 7 }); hall(G, ...at(27, 0), a + Math.PI / 2, 12, 20, { ...o, roof: 12, tiers: 4 }); spire(G, ...[at(26, 0)[0], 17, at(26, 0)[1]], 11, 3);
  }
  if (near(L.market, 330)) { // Phsar Thmei: art-deco ziggurat dome with four market wings
    const [x, z] = L.market, G = g(x, z), s = G.plain, a = 0.15, Y = 0xe0b95e, tier = (r, y, h, n = 8) => { s.color(Y); s.lathe(x, y, z, [[r, 0], [r, h * 0.86], [r * 1.025, h * 0.88], [r * 1.025, h], [r * 0.86, h]], n * 2, 1); };
    tier(26, 0, 7.5); tier(22.4, 7.5, 3.6); tier(19.2, 11.1, 3.6); tier(16, 14.7, 3.4); tier(12.8, 18.1, 3.1); s.color(0xe8cf8d); s.lathe(x, 21.2, z, [[11, 0], [9.6, 2.2], [6.6, 4], [3, 5], [1.2, 5.3], [1.1, 7], [0, 9]], 24); G.metal.color(0x20272a).ext(0.3, 0.1, 0.2, 0); for (let i = 0; i < 32; i++) { const t = i / 32 * 6.283; for (const [r, y] of [[21.4, 9.4], [18.3, 13], [15.2, 16.4]]) G.metal.box(x + Math.cos(t) * r * 1.04, y, z + Math.sin(t) * r * 1.04, 0.16, 1.9, 1.5, -t); }
    for (let k = 0; k < 4; k++) { const ry = a + Math.PI / 4 + k * Math.PI / 2, c = Math.cos(ry), n = Math.sin(ry), at = (u, y, v) => [x + u * c + v * n, y, z - u * n + v * c]; s.color(Y); s.box(...at(0, 3.2, 44), 17, 6.4, 42, ry); s.color(0xe8cf8d); s.box(...at(0, 6.7, 44), 18.6, 0.6, 43, ry); s.color(Y); s.box(...at(0, 8.2, 43), 9, 2.6, 39, ry); s.color(0xe8cf8d); s.box(...at(0, 9.7, 43), 10, 0.5, 40, ry); s.color(Y); s.box(...at(0, 5, 65.5), 7.5, 10, 3, ry); G.metal.color(0x17191a).ext(0.7, 0, 0.1, 0); G.metal.box(...at(0, 2.7, 67.05), 5, 5.2, 0.1, ry); for (let i = 0; i < 9; i++) for (const e of [-1, 1]) G.metal.box(...at(e * 8.53, 2.4, 28 + i * 4), 0.12, 3.4, 2.5, ry); }
    W.block(x, z, 70);
  }
  if (near(L.vattanac, 900)) { // Vattanac Capital: the 188 m dragon-back tower
    const [x, z] = L.vattanac, G = W.cell(x, z, true), w = G.wall, ry = 0.15, c = Math.cos(ry), n = Math.sin(ry), N = 24, H = 184, at = (u, y, v) => [x + u * c + v * n, y, z - u * n + v * c]; const sec = i => { const t = i / N, bow = Math.sin(t * Math.PI * 0.9) * 7; return [-15, 15, -14 - bow * 0.35, 9 + bow - (t > 0.82 ? (t - 0.82) * 70 : 0)]; }; w.color(0x4d5c66);
    for (let i = 0; i < N; i++) { const [a0, b0, c0, d0] = sec(i), [a1, b1, c1, d1] = sec(i + 1), y0 = H * i / N, y1 = H * (i + 1) / N, f0 = i * 2, f1 = i * 2 + 2, q = (A, B, C, D, bays, k) => w.quad(A, B, C, D, null, [[0, f0, k, 3], [bays, f0, k, 3], [bays, f1, k, 3], [0, f1, k, 3]]); q(at(a0, y0, d0), at(b0, y0, d0), at(b1, y1, d1), at(a1, y1, d1), 12, 5); q(at(b0, y0, c0), at(a0, y0, c0), at(a1, y1, c1), at(b1, y1, c1), 12, 6); q(at(b0, y0, d0), at(b0, y0, c0), at(b1, y1, c1), at(b1, y1, d1), 10, 7); q(at(a0, y0, c0), at(a0, y0, d0), at(a1, y1, d1), at(a1, y1, c1), 10, 8); }
    const [a, b, e, d] = sec(N); w.ext(0, 0, 0, 0); w.quad(at(a, H, d), at(b, H, d), at(b, H, e), at(a, H, e)); G.metal.color(0x9aa3a8).ext(0.3, 0.8, 0.1, 0); G.metal.tube(at(0, H, -6), at(0, H + 14, -6), 0.4, 6);
  }
  { // far bank: Chroy Changvar treeline and the Sokha hotel
    const [x, z] = L.sokha, G = W.cell(x, z, true), w = G.wall; w.color(0xcdbf9c); for (let i = 0; i < 3; i++) { const X = x + (i - 1) * 34, h = 62 - Math.abs(i - 1) * 14, D = 20, q = (A, B, C, E, bays) => w.quad(A, B, C, E, null, [[0, 0, i, 2], [bays, 0, i, 2], [bays, 18, i, 2], [0, 18, i, 2]]); q([X - 17, 0, z + D], [X + 17, 0, z + D], [X + 17, h, z + D], [X - 17, h, z + D], 10); q([X - 17, 0, z - D], [X - 17, 0, z + D], [X - 17, h, z + D], [X - 17, h, z - D], 11); q([X + 17, 0, z - D], [X - 17, 0, z - D], [X - 17, h, z - D], [X + 17, h, z - D], 10); w.ext(0, 0, 0, 0); w.quad([X - 17, h, z + D], [X + 17, h, z + D], [X + 17, h, z - D], [X - 17, h, z - D]); }
    const R = rng(3); for (let i = 0; i < 26; i++) { const Z = -1500 + i * 95, X = 575 + Math.max(0, Z + 900) * 0.55 + R() * 60, s = g(X, Z).wall; s.color([0.5 + R() * 0.2, 0.46 + R() * 0.15, 0.38]); const hh = 6 + R() * 14, a = 12 + R() * 22; s.ext(0, 0, 0, 0); s.quad([X, 0, Z - a], [X, 0, Z + a], [X, hh, Z + a], [X, hh, Z - a], null, [[0, 0, i, 1], [a / 2, 0, i, 1], [a / 2, hh / 3.4, i, 1], [0, hh / 3.4, i, 1]]); }
  }
}
