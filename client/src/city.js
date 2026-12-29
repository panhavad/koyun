import { clamp, rng, wrapA, overlap, boxAt, HITCH, TRAIL } from './physics.js';

const S = 24, key = (x, z) => Math.floor(x / S) * 4096 + Math.floor(z / S);
const PAVE = 2.3; // raised pavement beside each street
const _o = {}, _b = {};
/** Parked and moving things: half length, half width, and how far the model's middle sits ahead of its origin. */
export const SIZE = { car: { l: 2.2, w: 0.9, z: 0 }, remork: { l: 1.95, w: 0.71, z: 0.71 }, moto: { l: 0.91, w: 0.41, z: 0 }, stall: { l: 0.42, w: 0.8, z: 0 }, crate: { l: 0.2, w: 0.41, z: 0 } };

/** The named places of the free ride: delivery addresses and sights. lat/lon are snapped to the nearest street. */
export const PLACES = [
  { id: 'market', name: 'Phsar Thmei', km: 'ផ្សារធំថ្មី', at: [-655, -398], sight: 1 }, { id: 'watphnom', name: 'Wat Phnom', km: 'វត្តភ្នំ', at: [-480, -990], sight: 1 }, { id: 'palace', name: 'Royal Palace', km: 'ព្រះបរមរាជវាំង', at: [450, 90], sight: 1 },
  { id: 'independence', name: 'Independence Monument', km: 'វិមានឯករាជ្យ', at: [66, 1010], sight: 1 }, { id: 'museum', name: 'National Museum', km: 'សារមន្ទីរជាតិ', at: [215, -20], sight: 1 }, { id: 'vattanac', name: 'Vattanac Capital', km: 'វឌ្ឍនៈ', at: [-1030, -838], sight: 1 },
  { id: 'station', name: 'Railway Station', km: 'ស្ថានីយរថភ្លើង', at: [-1130, -680], sight: 1 }, { id: 'night', name: 'Night Market', km: 'ផ្សាររាត្រី', at: [-20, -870], sight: 1 }, { id: 'quay', name: 'Sisowath Quay', km: 'ដងទន្លេ', at: [290, -320], sight: 1 },
  { id: 'post', name: 'Post Office', km: 'ប្រៃសណីយ៍', at: [-275, -985] }, { id: 'raffles', name: 'Hotel Le Royal', km: 'សណ្ឋាគារឡឺរ៉ូយ៉ាល់', at: [-960, -1110] }, { id: 'friend', name: 'Friendship Monument', km: 'វិមានមិត្តភាព', at: [620, 800], sight: 1 },
  { id: 'cambodiana', name: 'Cambodiana Hotel', km: 'សណ្ឋាគារកាំបូឌីយ៉ាណា', at: [850, 760] }, { id: 'sorya', name: 'Sorya Centre', km: 'សូរិយា', at: [-800, -190] }, { id: 'street240', name: 'Street 240', km: 'ផ្លូវ ២៤០', at: [40, 420] }, { id: 'boeng', name: 'Street 51 Garage', km: 'យានដ្ឋាន', at: [-330, 560] },
  { id: 'olympic', name: 'Street 107 Depot', km: 'ឃ្លាំង', at: [-1200, 560] }, { id: 'monivong', name: 'Monivong South', km: 'មុនីវង្ស', at: [-760, 1000] },
];

/** Open world with the same interface as Track, so tractors, camera and effects work unchanged. */
export class City {
  constructor(data, base) {
    this.free = true; this.id = 'free'; this.length = 1e9; this.bumps = []; this.obstacles = []; this.pickups = []; this.bounds = data.bounds; this.bank = base.bank;
    const N = (this.N = []); for (let i = 0; i < data.nodes.length; i += 2) N.push([data.nodes[i] / 10, data.nodes[i + 1] / 10]);
    this.ways = data.ways.map(([w, n, ...i]) => ({ w: w / 10, n, i }));
    this.segs = []; this.adj = N.map(() => []); const x = [], z = [], th = [], hw = [], s = [];
    for (const w of this.ways) {
      let d = 0;
      for (let k = 1; k < w.i.length; k++) {
        const a = N[w.i[k - 1]], b = N[w.i[k]], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue; const t = Math.atan2(b[0] - a[0], b[1] - a[1]), g = { ax: a[0], az: a[1], bx: b[0], bz: b[1], L, th: t, hw: w.w, s: d, w, a: w.i[k - 1], b: w.i[k] };
        this.segs.push(g); this.adj[g.a].push({ to: g.b, g, d: L }); this.adj[g.b].push({ to: g.a, g, d: L });
        for (let q = 0, m = Math.max(1, Math.round(L / 7)); q < m; q++) { const f = (q + 0.5) / m; x.push(a[0] + (b[0] - a[0]) * f); z.push(a[1] + (b[1] - a[1]) * f); th.push(t); hw.push(w.w); s.push(d + L * f); } d += L;
      }
    }
    Object.assign(this, { x, z, th, hw, s, n: x.length }); this.curv = new Float32Array(x.length);
    this.sg = new Map(); this.eg = new Map(); this.posts = new Map(); this.bg = new Map(); this.edges = [];
    for (const g of this.segs) this.fill(this.sg, g.ax, g.az, g.bx, g.bz, g.hw + 12, g);
    for (const b of data.buildings) { const p = []; for (let i = 1; i < b.length; i += 2) p.push([b[i] / 10, b[i + 1] / 10]); this.wall(p); }
    this.wall(base.palace);
    const M = base.landmarks.market; for (let k = 0; k < 4; k++) { const r = 0.15 + Math.PI / 4 + k * Math.PI / 2, c = Math.cos(r), n = Math.sin(r); this.wall([[-9, 18], [9, 18], [9, 67], [-9, 67]].map(([u, v]) => [M[0] + u * c + v * n, M[1] - u * n + v * c])); }
    this.rounds = [[...M, 27], [...base.landmarks.independence, 15.5], [...base.landmarks.watphnom, 61], [...base.landmarks.vattanac, 19], [...base.landmarks.museum, 41]];
    this.places = PLACES.map(p => { const l = this.locate(p.at[0], p.at[1], -1, {}); return { ...p, x: l.x, z: l.z, th: l.th, hw: l.hw }; });
  }

  fill(g, ax, az, bx, bz, pad, v) { const x0 = Math.floor((Math.min(ax, bx) - pad) / S), x1 = Math.floor((Math.max(ax, bx) + pad) / S), z0 = Math.floor((Math.min(az, bz) - pad) / S), z1 = Math.floor((Math.max(az, bz) + pad) / S); for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) { const k = i * 4096 + j; (g.get(k) || g.set(k, []).get(k)).push(v); } }
  wall(p) { for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], e = [a[0], a[1], b[0], b[1]]; this.edges.push(e); this.fill(this.eg, ...e, 1.5, e); } }
  post(x, z, r = 0.28) { const k = key(x, z); (this.posts.get(k) || this.posts.set(k, []).get(k)).push([x, z, r]); }
  /** A solid box, for parked vehicles and stalls. */
  block(x, z, th, k) { const q = SIZE[k], b = boxAt(x, z, th, q.l, q.w, q.z), c = key(b.x, b.z); (this.bg.get(c) || this.bg.set(c, []).get(c)).push(b); return b; }
  *near(x, z) { const c = Math.floor(x / S), d = Math.floor(z / S); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const l = this.bg.get((c + i) * 4096 + d + j); if (l) yield* l; } }
  /** Is there room for this thing here, clear of walls, posts and everything parked? */
  fits(x, z, th, k, pad = 0.1) { const q = SIZE[k], b = boxAt(x, z, th, q.l + pad, q.w + pad, q.z, _b); for (const o of this.near(b.x, b.z)) if (overlap(b, o, _o)) return false; for (let d = -q.l + q.w; d <= q.l - q.w + 0.01; d += Math.max(0.3, Math.min(0.8, q.l - q.w))) if (this.push(b.x + b.s * d, b.z + b.c * d, q.w + pad)) return false; return true; }

  /** Cars and remorks left at the kerb. Depends only on the map, so every player sees the same ones. */
  park() {
    const R = rng(909), out = [], busy = this.N.filter((_, i) => this.adj[i].length > 2), start = this.places.find(p => p.id === 'quay');
    for (const g of this.segs) { if (g.hw <= 5) continue; for (let d = 7 + R() * 40; d < g.L - 7; d += 34 + R() * 55) {
      const k = R() < 0.5 ? 'car' : 'remork', sd = R() < 0.5 ? 1 : -1, lat = sd * (g.hw - SIZE[k].w - 0.2), f = d / g.L, x = g.ax + (g.bx - g.ax) * f + Math.cos(g.th) * lat, z = g.az + (g.bz - g.az) * f - Math.sin(g.th) * lat, th = g.th + (sd > 0 ? 0 : Math.PI);
      if (busy.some(n => Math.hypot(n[0] - x, n[1] - z) < 22) || Math.hypot(start.x - x, start.z - z) < 30 || this.places.some(p => Math.hypot(p.x - x, p.z - z) < 9) || Math.abs(Math.abs(this.locate(x, z, 0, {}).lat) - Math.abs(lat)) > 0.4 || !this.fits(x, z, th, k, 0.4)) continue;
      this.block(x, z, th, k); out.push({ k, x, z, th });
    } }
    return out;
  }

  bankX(z) { const B = this.bank; for (let i = 1; i < B.length; i++) if (z <= B[i][1]) { const f = clamp((z - B[i - 1][1]) / (B[i][1] - B[i - 1][1] || 1), 0, 1); return B[i - 1][0] + (B[i][0] - B[i - 1][0]) * f; } return B.at(-1)[0]; }

  /** Nearest street, measured from its edge. Off the network it reports a large lateral offset. */
  locate(x, z, hint, out = {}) {
    let best = null, bd = 1e9, bt = 0; const l = this.sg.get(key(x, z)), scan = l || (hint === -1 ? this.segs : []);
    for (const g of scan) { const ex = g.bx - g.ax, ez = g.bz - g.az, t = clamp(((x - g.ax) * ex + (z - g.az) * ez) / (g.L * g.L), 0, 1), d = Math.hypot(g.ax + ex * t - x, g.az + ez * t - z) - g.hw; if (d < bd) { bd = d; best = g; bt = t; } }
    out.limL = out.limR = 1e6; if (!best) { out.i = 0; out.th ??= 0; out.s ??= 0; out.lat = 99; out.hw = 4; out.x = x; out.z = z; out.g = null; return out; }
    const px = best.ax + (best.bx - best.ax) * bt, pz = best.az + (best.bz - best.az) * bt, sd = (x - px) * Math.cos(best.th) - (z - pz) * Math.sin(best.th);
    out.i = 1; out.g = best; out.t = bt; out.th = best.th; out.s = best.s + best.L * bt; out.x = px; out.z = pz; out.hw = best.hw; out.lat = (sd < 0 ? -1 : 1) * (bd + best.hw); return out;
  }

  height(s, lat, hw) { const a = Math.abs(lat), up = a > hw && a < hw + PAVE + 0.4 ? clamp((a - hw) / 0.35, 0, 1) * clamp((hw + PAVE + 0.4 - a) / 0.4, 0, 1) : 0; return 0.012 * Math.sin(s * 1.9) + 0.01 * Math.sin(s * 0.83 + lat * 0.4) + (a > hw + 3 ? 0.02 * Math.sin(s * 3.1 + lat) : 0) + 0.13 * up; }
  point(s, lat) { return { x: 0, z: 0, th: 0, s, lat }; }
  index() { return 0; }
  at() { return { curv: 0, hw: 5, th: 0, limL: 1e6, limR: 1e6, s: 0 }; }

  /** Pushes a circle out of walls, posts, parked things, monuments, the river and the edge of the map. Returns the summed push or null. */
  push(x, z, r, parked = true) {
    let px = 0, pz = 0, n = 0; const hit = (cx, cz, rr) => { const dx = x + px - cx, dz = z + pz - cz, d = Math.hypot(dx, dz), p = rr - d; if (p > 0 && d > 1e-4) { px += dx / d * p; pz += dz / d * p; n++; } };
    for (const e of this.eg.get(key(x, z)) || []) { const ex = e[2] - e[0], ez = e[3] - e[1], t = clamp(((x + px - e[0]) * ex + (z + pz - e[1]) * ez) / (ex * ex + ez * ez || 1), 0, 1); hit(e[0] + ex * t, e[1] + ez * t, r); }
    const c = Math.floor(x / S), d = Math.floor(z / S); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const l = this.posts.get((c + i) * 4096 + d + j); if (l) for (const q of l) if (Math.abs(q[0] - x) < 2 && Math.abs(q[1] - z) < 2) hit(q[0], q[1], q[2] + r); }
    for (const q of this.rounds) hit(q[0], q[1], q[2] + r);
    if (parked) for (const b of this.near(x, z)) { const dx = x + px - b.x, dz = z + pz - b.z, u = clamp(dx * b.s + dz * b.c, -b.l, b.l), v = clamp(dx * b.c - dz * b.s, -b.w, b.w); hit(b.x + b.s * u + b.c * v, b.z + b.c * u - b.s * v, r); }
    const bx = this.bankX(z) - 1.2 - r - x - px; if (bx < 0) { px += bx; n++; } const [X0, Z0, Z1] = this.bounds; if (x + px < X0 - 7) { px = X0 - 7 - x; n++; } if (z + pz < Z0 - 7) { pz = Z0 - 7 - z; n++; } if (z + pz > Z1 + 7) { pz = Z1 + 7 - z; n++; }
    return n ? [px, pz] : null;
  }

  /** Collision response for a tractor (called from Tractor.walls). */
  solve(t) {
    this.locate(t.x, t.z, 0, t.loc); const reach = [...this.near(t.x, t.z)].filter(b => Math.hypot(b.x - t.x, b.z - t.z) < 12);
    for (const [dx, r] of [[0.45, 0.7], [-0.5, 0.62]]) { const p = this.push(t.x + Math.sin(t.th) * dx, t.z + Math.cos(t.th) * dx, r, false); if (p) this.stop(t, p[0], p[1]); } // front wheels, then the hitch
    for (const b of reach) if (overlap(t.hull()[0], b, _o)) this.stop(t, _o.nx * _o.p, _o.nz * _o.p);
    for (const d of [0.9, 2.6, 4.3]) { const a = t.axle(d), q = this.push(a.x, a.z, 0.95, false); if (q) this.drag(t, q[0], q[1], d); }
    for (const b of reach) if (overlap(t.hull()[1], b, _o)) { const h = t.hitch(); this.drag(t, _o.nx * _o.p, _o.nz * _o.p, clamp((h.x - b.x) * Math.sin(t.tt) + (h.z - b.z) * Math.cos(t.tt), 0.3, 5.2)); }
    const a = t.axle(); this.locate(a.x, a.z, 0, t.aloc ??= {});
  }
  /** Something solid in front of the tractor head. */
  stop(t, px, pz) {
    const s = Math.sin(t.th), c = Math.cos(t.th), L = Math.hypot(px, pz) || 1, nx = px / L, nz = pz / L, vn = (s * nx + c * nz) * t.v; t.x += px; t.z += pz;
    if (vn < 0) { t.hitForce = Math.max(t.hitForce, -vn); t.v *= 1 - clamp(-vn * 0.055, 0, 0.8); t.tt = wrapA(t.tt + clamp((nx * c - nz * s) * -vn * 0.02, -0.05, 0.05)); t.vl *= 0.4; if (-vn > Math.abs(t.v) * 0.8) t.v *= 0.6; }
  }
  /** Something solid beside the trailer, `d` metres behind the hitch: the tail swings, the front is carried sideways. */
  drag(t, px, pz, d) {
    const f = clamp(d / 4.3, 0, 1); t.tt = wrapA(t.tt - (px * Math.cos(t.tt) - pz * Math.sin(t.tt)) / (d + HITCH) * 0.9 * f); t.x += px * (1 - 0.65 * f); t.z += pz * (1 - 0.65 * f); t.v *= 0.99; if (Math.hypot(px, pz) > 0.03) t.hitForce = Math.max(t.hitForce, Math.abs(t.v) * 0.16);
  }

  /** Shortest drive between two points as a polyline. */
  route(x, z, tx, tz) {
    const A = this.locate(x, z, -1, {}), B = this.locate(tx, tz, -1, {}); if (!A.g || !B.g) return [[x, z], [tx, tz]]; if (A.g === B.g) return [[x, z], [B.x, B.z]];
    const n = this.N.length, D = new Float64Array(n).fill(1e12), P = new Int32Array(n).fill(-1), H = []; const up = (d, i) => { H.push([d, i]); let k = H.length - 1; while (k) { const p = (k - 1) >> 1; if (H[p][0] <= H[k][0]) break; [H[p], H[k]] = [H[k], H[p]]; k = p; } }, pop = () => { const t = H[0], l = H.pop(); if (H.length) { H[0] = l; let k = 0; for (;;) { let c = 2 * k + 1; if (c >= H.length) break; if (c + 1 < H.length && H[c + 1][0] < H[c][0]) c++; if (H[k][0] <= H[c][0]) break; [H[k], H[c]] = [H[c], H[k]]; k = c; } } return t; };
    D[A.g.a] = A.g.L * A.t; D[A.g.b] = A.g.L * (1 - A.t); up(D[A.g.a], A.g.a); up(D[A.g.b], A.g.b); const ends = new Map([[B.g.a, B.g.L * B.t], [B.g.b, B.g.L * (1 - B.t)]]); let best = 1e12, end = -1;
    while (H.length) { const [d, u] = pop(); if (d > D[u] || d > best) continue; if (ends.has(u) && d + ends.get(u) < best) { best = d + ends.get(u); end = u; } for (const e of this.adj[u]) { const q = d + e.d * (e.g.hw < 4.2 ? 1.25 : 1); if (q < D[e.to]) { D[e.to] = q; P[e.to] = u; up(q, e.to); } } }
    const out = [[B.x, B.z]]; for (let u = end; u >= 0; u = P[u]) out.push(this.N[u]); out.push([A.x, A.z]); return out.reverse();
  }
}

export const pathLength = p => { let d = 0; for (let i = 1; i < p.length; i++) d += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return d; };

/**
 * Light street traffic: riders follow the road graph on the right-hand side and are recycled around the player.
 * A rider only moves into space that is free, so riders never overlap each other, tractors or parked vehicles.
 */
export class Traffic {
  constructor(city, n, seed = 7) { this.c = city; this.R = rng(seed); this.l = Array.from({ length: n }, (_, i) => ({ i, on: false, kind: i % 4 === 3 ? 1 : 0, size: SIZE[i % 4 === 3 ? 'remork' : 'moto'], v: 0, x: 0, z: 0, th: 0, wait: 0, b: {} })); this.hulls = []; }
  box(q, pad = 0) { const k = q.size; return boxAt(q.x, q.z, q.th, k.l + pad, k.w + pad, k.z, _b); }
  /** What a box would touch: another rider, a tractor or something parked. */
  touch(b, q, skip) { for (const o of this.l) if (o !== q && o.on && overlap(b, o.b, _o)) return o; for (const h of this.hulls) if (h.t !== skip && overlap(b, h.b, _o)) return h; for (const o of this.c.near(b.x, b.z)) if (overlap(b, o, _o)) return o; return null; }
  lane(q, g, want) { return Math.max(Math.min(1.3, g.hw * 0.5), Math.min(want, g.hw - q.size.w - (g.hw > 5 ? 2.2 : 0.3))); }

  spawn(q, x, z, fresh) {
    const C = this.c; for (let k = 0; k < 14; k++) {
      const g = C.segs[Math.floor(this.R() * C.segs.length)], d = Math.hypot((g.ax + g.bx) / 2 - x, (g.az + g.bz) / 2 - z); if (d > 190 || d < (fresh ? 25 : 95) || g.L < 8) continue;
      Object.assign(q, { g, rev: this.R() < 0.5, t: 0.5, goal: 6 + this.R() * 4.5, v: 5, wait: 0, lane: this.lane(q, g, g.hw * (0.36 + this.R() * 0.25)) }); this.pose(q, 1); if (this.touch(this.box(q, 0.8), q)) continue; Object.assign(q.b, this.box(q)); q.on = true; return;
    }
  }
  pose(q, k) { const g = q.g, t = q.rev ? 1 - q.t : q.t, th = g.th + (q.rev ? Math.PI : 0), x = g.ax + (g.bx - g.ax) * t - Math.cos(th) * q.lane, z = g.az + (g.bz - g.az) * t + Math.sin(th) * q.lane; q.x += (x - q.x) * k; q.z += (z - q.z) * k; q.th += wrapA(th - q.th) * Math.min(1, k * 1.2); }
  /** Free metres straight ahead, up to 12. */
  ahead(q) { const { s, c } = q.b; let m = 12; const see = o => { const dx = o.x - q.b.x, dz = o.z - q.b.z, f = dx * s + dz * c; if (f < 0 || f > 20) return; const k = Math.abs(o.s * s + o.c * c), n = Math.abs(o.c * s - o.s * c); if (Math.abs(dx * c - dz * s) < q.b.w + o.l * n + o.w * k + 0.2) m = Math.min(m, f - q.b.l - o.l * k - o.w * n); }; for (const o of this.l) if (o !== q && o.on) see(o.b); for (const h of this.hulls) see(h.b); for (const o of this.c.near(q.x, q.z)) see(o); return m; }

  step(dt, x, z, movers) {
    this.tick = (this.tick || 0) + 1; this.hulls = movers.flatMap(t => t.hull().map(b => ({ t, b })));
    for (const q of this.l) {
      const far = Math.hypot(q.x - x, q.z - z); if (!q.on || far > 210 || q.wait > (far > 45 ? 4 : 14)) { q.on = false; if ((this.tick + q.i) % 7 === 0) this.spawn(q, x, z, this.tick < 40); continue; }
      let goal = Math.min(q.goal, Math.max(0, (this.ahead(q) - 0.9) * 1.3)); if (q.push > 0) { q.push -= dt; goal = 0; } q.v += (goal - q.v) * Math.min(1, dt * (goal < q.v ? 5 : 1.8)); if (goal < 0.05 && q.v < 0.15) q.v = 0;
      const { g, rev, t, lane, x: X, z: Z, th } = q; q.t += q.v * dt / q.g.L;
      if (q.t >= 1) { const at = q.rev ? q.g.a : q.g.b, opt = this.c.adj[at].filter(e => e.g !== q.g); if (!opt.length) { q.rev = !q.rev; q.t = 0; } else { const w = opt.map(e => e.g.hw * (e.g.w === q.g.w ? 3 : 1)), sum = w.reduce((a, b) => a + b, 0); let r = this.R() * sum, k = 0; while ((r -= w[k]) > 0 && k < opt.length - 1) k++; q.t = (q.t - 1) * q.g.L / opt[k].g.L; q.g = opt[k].g; q.rev = q.g.b === at; q.t = clamp(q.t, 0, 0.9); } q.lane = this.lane(q, q.g, q.lane); }
      this.pose(q, Math.min(1, dt * 5)); const b = this.box(q); if (this.touch(b, q)) { Object.assign(q, { g, rev, t, lane, x: X, z: Z, th, v: 0 }); q.wait += dt; } else { Object.assign(q.b, b); q.wait = q.v < 0.2 ? q.wait + dt : 0; }
    }
  }

  /** A tractor touching riders. They are knocked aside if there is room; otherwise your tractor is stopped, and the answer is true. */
  hit(t, own = true) {
    let pushed = false;
    for (const q of this.l) {
      if (!q.on || Math.abs(q.x - t.x) > 11 || Math.abs(q.z - t.z) > 11) continue;
      for (let i = 0; i < 2; i++) {
        if (!q.on || !overlap(q.b, t.hull()[i], _o)) continue; const { nx, nz } = _o, p = _o.p + 0.01, x = q.x, z = q.z; q.push = 1.4; q.v = 0; if (own && !i) { t.hitForce = Math.max(t.hitForce, Math.abs(t.v) * 0.3); t.v *= 0.965; }
        q.x += nx * p; q.z += nz * p; const b = this.box(q); if (!this.touch(b, q, t) && !this.c.push(b.x, b.z, q.size.w)) { Object.assign(q.b, b); continue; }
        q.x = x; q.z = z; if (own) { t.x -= nx * p; t.z -= nz * p; t.v *= 0.9; pushed = true; } else q.on = false;
      }
    }
    return pushed;
  }
}
