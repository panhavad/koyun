/**
 * Simulation core. No rendering imports, so it runs in the browser and in node tests.
 * Ground plane is (x, z). Heading th: forward = (sin th, cos th), left = (cos th, -sin th). Positive steer = left.
 */
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const G = 9.81;
export const HITCH = 0.62;      // hitch behind the drive axle
export const TRAIL = 4.05;      // hitch to trailer axle
export const TAIL = 1.15;       // trailer axle to tail board
export const CARGO = 12;
export const LOST_MS = 4000;
/** True footprints from the models, as half length and half width. `z` is the centre ahead of the axle (head) or hitch (trailer). */
export const HEAD = { z: 0.22, l: 0.86, w: 0.69 }, DECK = { z: -2.5, l: 2.76, w: 1.02 };

/** Do two turned boxes {x, z, s, c, l, w} overlap? If so, `out` holds the shortest way (nx, nz, p) to move `a` clear of `b`. */
export function overlap(a, b, out = {}) {
  const dx = a.x - b.x, dz = a.z - b.z, R = a.l + a.w + b.l + b.w; if (dx * dx + dz * dz > R * R) return false;
  let best = 1e9;
  for (let k = 0; k < 4; k++) {
    const q = k < 2 ? a : b, ax = k % 2 ? q.c : q.s, az = k % 2 ? -q.s : q.c, d = dx * ax + dz * az;
    const p = a.l * Math.abs(a.s * ax + a.c * az) + a.w * Math.abs(a.c * ax - a.s * az) + b.l * Math.abs(b.s * ax + b.c * az) + b.w * Math.abs(b.c * ax - b.s * az) - Math.abs(d);
    if (p <= 0) return false;
    if (p < best) { best = p; const g = d < 0 ? -1 : 1; out.nx = ax * g; out.nz = az * g; }
  }
  out.p = best; return true;
}
export const boxAt = (x, z, th, l, w, dz = 0, o = {}) => { o.s = Math.sin(th); o.c = Math.cos(th); o.x = x + o.s * dz; o.z = z + o.c * dz; o.l = l; o.w = w; return o; };
const _o = {};

/**
 * No two vehicles may share the same space. Runs after every physics step and repeats until all pairs are apart.
 * `own(t)` says whether this client may move a tractor; against a friend's tractor only yours gives way.
 */
export function settle(list, own = () => true) {
  let busy = true;
  for (let k = 0; k < 5 && busy; k++) {
    busy = false;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j]; if (Math.abs(a.x - b.x) > 14 || Math.abs(a.z - b.z) > 14) continue;
      const A = own(a), B = own(b); if (!A && !B) continue;
      const m = !B ? 1 : !A ? 0 : a.pinned === b.pinned ? 0.5 : a.pinned ? 0 : 1; if (a.shove(b, m, B ? 1 - m : 0)) { busy = true; a.moved = A; b.moved = B; }
    }
    for (const t of list) if (t.moved) { const { x, z } = t; t.walls(0); t.pinned = Math.hypot(t.x - x, t.z - z) > 1e-3; t.moved = false; }
  }
  for (const t of list) t.pinned = false;
}

export const VMAX = { race: 17.2, haul: 13.4, free: 16.4 }, VBOOST = { race: 22.4, haul: 16.4, free: 21 };
export const STOCK = { speed: 1, pull: 1, grip: 1, brake: 1, burn: 1, refill: 1, strap: 1 };

export class Track {
  constructor(def) {
    const n = (this.n = def.pts.length / 3);
    this.id = def.id;
    this.x = new Float32Array(n); this.z = new Float32Array(n); this.hw = new Float32Array(n);
    this.s = new Float32Array(n + 1); this.th = new Float32Array(n); this.curv = new Float32Array(n);
    for (let i = 0; i < n; i++) { this.x[i] = def.pts[i * 3]; this.z[i] = def.pts[i * 3 + 1]; this.hw[i] = def.pts[i * 3 + 2]; }
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.s[i + 1] = this.s[i] + Math.hypot(this.x[j] - this.x[i], this.z[j] - this.z[i]); }
    this.length = this.s[n];
    for (let i = 0; i < n; i++) { const a = (i - 1 + n) % n, b = (i + 1) % n; this.th[i] = Math.atan2(this.x[b] - this.x[a], this.z[b] - this.z[a]); }
    for (let i = 0; i < n; i++) { const a = (i - 2 + n) % n, b = (i + 2) % n; this.curv[i] = wrapA(this.th[b] - this.th[a]) / 16; }
    this.limL = Float32Array.from(this.hw, h => h + 2.6);
    this.limR = Float32Array.from(this.limL);
    this.bumps = [];
    this.obstacles = [];
    this.pickups = [];
  }

  /** Deterministic hazards and pickups for a race seed: same on every client. */
  populate(seed) {
    const R = rng(seed), L = this.length;
    this.bumps = []; this.obstacles = []; this.pickups = [];
    for (let s = 90; s < L - 40; s += 55 + R() * 75) {
      const c = Math.abs(this.at(s).curv);
      if (R() < 0.3 && c < 0.02) this.bumps.push({ s, lat: 0, r: 0.9, h: 0.085, full: true });
      else this.bumps.push({ s, lat: (R() - 0.5) * 9, r: 0.7 + R() * 0.7, h: -0.1 - R() * 0.05, full: false });
    }
    for (let s = 170; s < L - 60; s += 150 + R() * 170) {
      const a = this.at(s);
      if (Math.abs(a.curv) > 0.025) continue;
      const side = R() < 0.5 ? 1 : -1, k = 2 + Math.floor(R() * 2);
      for (let i = 0; i < k; i++) this.addObstacle(s + i * 1.7, side * (a.hw - 0.7 - i * 0.5), 0.5);
    }
    for (let s = 120; s < L - 40; s += 135 + R() * 60) { const p = this.point(s, (R() - 0.5) * 7); this.pickups.push({ ...p, s, taken: 0 }); }
  }

  addObstacle(s, lat, r) { const p = this.point(s, lat); this.obstacles.push({ x: p.x, z: p.z, s: p.s, lat, r, hit: 0 }); }

  wrap(s) { const L = this.length; return ((s % L) + L) % L; }

  index(s) { s = this.wrap(s); let i = Math.min(this.n - 1, Math.floor(s / this.length * this.n)); while (i > 0 && this.s[i] > s) i--; while (i < this.n - 1 && this.s[i + 1] <= s) i++; return i; }

  at(s) {
    s = this.wrap(s);
    const i = this.index(s), j = (i + 1) % this.n, f = (s - this.s[i]) / (this.s[i + 1] - this.s[i]);
    return { s, i, x: lerp(this.x[i], this.x[j], f), z: lerp(this.z[i], this.z[j], f), th: this.th[i] + wrapA(this.th[j] - this.th[i]) * f, hw: lerp(this.hw[i], this.hw[j], f), curv: lerp(this.curv[i], this.curv[j], f), limL: Math.min(this.limL[i], this.limL[j]), limR: Math.min(this.limR[i], this.limR[j]) };
  }

  point(s, lat) { const a = this.at(s); return { x: a.x + Math.cos(a.th) * lat, z: a.z - Math.sin(a.th) * lat, th: a.th, s: a.s }; }

  /** Nearest centreline position. `hint` keeps the search local so parallel streets never swap. */
  locate(x, z, hint, out = {}) {
    const n = this.n; let bi = 0, bd = Infinity;
    if (hint == null || hint < 0) { for (let i = 0; i < n; i++) { const d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2; if (d < bd) { bd = d; bi = i; } } }
    else for (let k = -9; k <= 9; k++) { const i = (hint + k + n) % n, d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2; if (d < bd) { bd = d; bi = i; } }
    const p = (bi - 1 + n) % n, q = (bi + 1) % n;
    const dp = (this.x[p] - x) ** 2 + (this.z[p] - z) ** 2, dq = (this.x[q] - x) ** 2 + (this.z[q] - z) ** 2;
    const i = dq < dp ? bi : p, j = (i + 1) % n, ex = this.x[j] - this.x[i], ez = this.z[j] - this.z[i];
    const f = clamp(((x - this.x[i]) * ex + (z - this.z[i]) * ez) / (ex * ex + ez * ez), 0, 1);
    const th = this.th[i] + wrapA(this.th[j] - this.th[i]) * f, cx = this.x[i] + ex * f, cz = this.z[i] + ez * f;
    out.i = bi; out.th = th; out.s = this.s[i] + (this.s[i + 1] - this.s[i]) * f; out.x = cx; out.z = cz;
    out.lat = (x - cx) * Math.cos(th) - (z - cz) * Math.sin(th);
    out.hw = lerp(this.hw[i], this.hw[j], f); out.limL = Math.min(this.limL[i], this.limL[j]); out.limR = Math.min(this.limR[i], this.limR[j]);
    return out;
  }

  /** Wheel height: kerbs, speed bumps, potholes and gentle surface noise. */
  height(s, lat, hw) {
    let h = 0.012 * Math.sin(s * 1.9 + lat) + 0.01 * Math.sin(s * 0.83 - lat * 2.1);
    const flat = lat > 0 ? this.flatL : this.flatR;
    if (Math.abs(lat) > hw && !(flat && flat[this.index(s)])) h += 0.13 * smooth(hw, hw + 0.35, Math.abs(lat));
    for (const b of this.bumps) {
      let ds = s - b.s; if (ds > this.length / 2) ds -= this.length; else if (ds < -this.length / 2) ds += this.length;
      if (Math.abs(ds) > 2.2) continue;
      if (b.full) { if (Math.abs(lat) < hw) h += b.h * Math.max(0, Math.cos(clamp(ds / 0.9, -1, 1) * Math.PI / 2)); }
      else { const d = Math.hypot(ds, lat - b.lat); h += b.h * (1 - smooth(b.r * 0.55, b.r, d)); }
    }
    return h;
  }
}

/** Two-axis inverted pendulum with a rope-held stable zone. Riders push against it. */
export class Load {
  constructor(difficulty = 1) { this.k = difficulty; this.tie = 0; this.reset(); }
  reset() { this.x = 0; this.z = 0; this.vx = 0; this.vz = 0; this.mask = (1 << CARGO) - 1; this.shake = 0; this.cool = 0; }
  get count() { let n = 0; for (let i = 0; i < CARGO; i++) n += (this.mask >> i) & 1; return n; }

  /** Loads or clears the deck. `tie` 0..1 is how firmly ropes hold it without a rider. */
  fill(full, k = 1, tie = 0) { this.reset(); this.k = k; this.tie = tie; if (!full) this.mask = 0; }

  /** ax/az: trailer-frame acceleration (left, forward). riders: [{x, z, hold}] with x,z in -1..1. Returns a dropped item or null. */
  step(dt, ax, az, jolt, riders) {
    let px = 0, pz = 0, hold = 0;
    for (const r of riders) { const w = r.hold ? 0.25 : 1; px += clamp(r.x, -1, 1) * w; pz += clamp(r.z, -1, 1) * w; hold += r.hold ? 1 : 0; }
    const tie = 1 - 0.62 * this.tie; const m = Math.min(1.7, 0.75 + 0.25 * riders.length) / Math.max(1, riders.length), grip = tie / (1 + 0.9 * Math.min(hold, 2));
    const t = Math.hypot(this.x, this.z), k = -6 - 5 * this.tie + 8.6 * smooth(0.13, 0.4, t), c = 4.2 + 2.6 * Math.min(hold, 2);
    this.shake = Math.max(0, this.shake - dt * 2.5) + Math.abs(jolt) * 0.5;
    const n1 = Math.sin(this.shake * 37 + this.vx * 9) * jolt, n2 = Math.cos(this.shake * 29) * jolt;
    this.vx += (k * this.x - (ax / G) * 5.4 * this.k * grip + px * m * 3 + n1 * 1.5 * grip - c * this.vx) * dt;
    this.vz += (k * this.z - (az / G) * 3.9 * this.k * grip + pz * m * 3 + n2 * 1.1 * grip - c * this.vz) * dt;
    this.x += this.vx * dt; this.z += this.vz * dt; this.cool -= dt;
    const T = Math.hypot(this.x, this.z);
    if (T > 0.5) { this.x *= 0.5 / T; this.z *= 0.5 / T; }
    if (T > 0.43 && this.cool <= 0 && this.mask) {
      let best = -1, bd = -Infinity;
      for (let i = 0; i < CARGO; i++) if ((this.mask >> i) & 1) { const p = slot(i), d = p.x * this.x + p.z * this.z * 0.5 + p.y * 0.4; if (d > bd) { bd = d; best = i; } }
      this.mask &= ~(1 << best);
      const drop = { i: best, x: this.x / T, z: this.z / T };
      this.x *= 0.35; this.z *= 0.35; this.vx *= -0.15; this.vz *= -0.15; this.cool = 1.3;
      return drop;
    }
    return null;
  }
}

/** Cargo layout on the deck: x left, y up from the deck, z forward from the trailer axle. */
export function slot(i) {
  if (i < 6) return { x: (i % 2 ? 1 : -1) * 0.34, y: 0, z: 1.05 - Math.floor(i / 2) * 0.66, k: 0 };
  if (i < 10) return { x: ((i - 6) % 2 ? 1 : -1) * 0.31, y: 0.88, z: 0.72 - Math.floor((i - 6) / 2) * 0.7, k: 1 };
  return { x: 0, y: 1.06, z: 0.62 - (i - 10) * 0.62, k: 2 };
}

export class Tractor {
  constructor(track, mode = 'race', difficulty = 1, tune = STOCK) {
    this.track = track; this.mode = mode; this.haul = mode !== 'race'; this.tune = tune; this.load = new Load(difficulty); this.riders = [];
    this.loc = {}; this.x = this.z = this.th = this.tt = 0; this.v = 0; this.vl = 0; this.steer = 0; this.phi = 0; this.boost = 0.4; this.dist = 0;
    this.y = 0; this.vy = 0; this.pitch = 0; this.roll = 0; this.tp = 0; this.tr = 0; this.yaw = 0; this.jolt = 0; this.hitForce = 0; this.boosting = false; this.stuck = 0;
    this.finished = 0; this.input = { steer: 0, gas: 0, brake: 0, boost: false }; this.drops = []; this.got = 0; this.wrong = 0; this.pinned = this.moved = false; this.boxes = [{}, {}];
  }

  place(s, lat) {
    const p = this.track.point(s, lat); this.x = p.x; this.z = p.z; this.th = this.tt = p.th; this.v = this.vl = 0; this.phi = this.steer = 0;
    this.track.locate(this.x, this.z, this.track.index(s), this.loc);
  }

  /** Free placement for the open world. */
  put(x, z, th) { this.x = x; this.z = z; this.th = this.tt = th; this.v = this.vl = this.phi = this.steer = 0; this.track.locate(x, z, -1, this.loc); const a = this.axle(); this.track.locate(a.x, a.z, -1, this.aloc ??= {}); this.lastS = this.loc.s; }

  grid(i) { const s = -5 - i * 5.2; this.place(s, i % 2 ? -2.3 : 2.3); this.dist = s; this.lastS = this.loc.s; }

  hitch() { return { x: this.x - Math.sin(this.th) * HITCH, z: this.z - Math.cos(this.th) * HITCH }; }
  /** Current boxes: [head, trailer]. */
  hull() { const h = this.hitch(); boxAt(this.x, this.z, this.th, HEAD.l, HEAD.w, HEAD.z, this.boxes[0]); boxAt(h.x, h.z, this.tt, DECK.l, DECK.w, DECK.z, this.boxes[1]); return this.boxes; }
  axle(d = TRAIL) { const h = this.hitch(); return { x: h.x - Math.sin(this.tt) * d, z: h.z - Math.cos(this.tt) * d }; }

  step(dt, input) {
    const T = this.track, L = this.loc, Q = this.tune; this.input = input;
    const off = Math.abs(L.lat) > L.hw + 0.1, mu = (off ? 0.62 : 0.86) * Q.grip, vm = VMAX[this.mode] * Q.speed, vb = VBOOST[this.mode] * Q.speed, v0 = this.v;
    this.steer = damp(this.steer, clamp(input.steer, -1, 1), Math.abs(input.steer) > 0.05 ? 7 : 10, dt);
    this.boosting = !!input.boost && this.boost > 0.01 && input.gas > 0 && this.v > 2;
    this.boost = clamp(this.boost + (this.boosting ? -0.27 * Q.burn : (T.free ? 0.03 : 0.012) * Q.refill) * dt, 0, 1);
    const top = (this.boosting ? vb : vm) * (off ? 0.8 : 1), mass = (this.haul ? 0.78 + 0.22 * (1 - this.load.count / CARGO) : 1) * Q.pull;
    let a = 0;
    if (input.gas > 0) a += this.v < top ? (this.boosting ? 7.6 : 5.4) * mass * input.gas * Math.max(0.08, 1 - (Math.max(0, this.v) / top) ** 2.2) : -2.2;
    if (input.brake > 0) a -= this.v > 0.4 ? 8.6 * Q.brake * input.brake * (this.haul ? 0.85 : 1) : this.v > -3.6 ? 3 * input.brake : 0;
    a -= this.v * 0.055 + Math.sign(this.v) * (input.gas ? 0.1 : 0.85) + (off ? this.v * 0.05 : 0);
    if (!input.gas && !input.brake && Math.abs(this.v) < 0.25) { this.v = 0; a = 0; }
    this.v += a * dt;

    const grip = mu * G, sv = Math.max(1, Math.abs(this.v)), lim = Math.min(0.95, Math.asin(Math.min(0.95, 1.13 * grip * TRAIL / (sv * sv))));
    this.phi = damp(this.phi, this.steer * lim, 6.5, dt);
    this.yaw = this.v * Math.sin(this.phi) / TRAIL;
    const lat = this.v * this.yaw, over = Math.max(0, Math.abs(lat) - grip);
    this.vl += -Math.sign(lat) * over * 1.6 * dt; this.vl *= Math.exp(-(off ? 2.2 : 3.4) * dt); this.v -= over * 0.35 * dt * Math.sign(this.v);
    this.tt = wrapA(this.tt + this.yaw * dt); this.th = wrapA(this.tt + this.phi);
    const s = Math.sin(this.th), c = Math.cos(this.th);
    this.x += (s * this.v + c * this.vl) * dt; this.z += (c * this.v - s * this.vl) * dt;
    this.hitForce = 0; this.walls(dt); this.suspension(dt);

    if (T.free) { this.dist += this.v * dt; this.wrong = 0; } else {
    const prev = this.lastS ?? L.s; let ds = L.s - prev; if (ds > T.length / 2) ds -= T.length; else if (ds < -T.length / 2) ds += T.length;
    this.dist += ds; this.lastS = L.s; }
    if (!T.free) this.wrong = Math.cos(this.th - L.th) < -0.35 && this.v > 1 ? this.wrong + dt : 0;
    this.stuck = input.gas > 0.5 && Math.abs(this.v) < 0.7 ? this.stuck + dt : 0;
    if (this.haul && this.load.mask) {
      const d = this.load.step(dt, lat, (this.v - v0) / dt, this.jolt, this.riders);
      if (d) this.drops.push(d);
    }
    this.pick();
  }

  walls(dt) {
    if (this.track.free) return this.track.solve(this);
    const T = this.track, L = T.locate(this.x, this.z, this.loc.i ?? -1, this.loc);
    const fix = (loc, r) => (loc.lat > loc.limL - r ? loc.limL - r - loc.lat : loc.lat < -loc.limR + r ? -loc.limR + r - loc.lat : 0);
    const e = fix(L, 0.72);
    if (e) {
      this.x += Math.cos(L.th) * e; this.z -= Math.sin(L.th) * e; L.lat += e;
      const rel = wrapA(this.th - L.th), into = Math.sin(rel) * this.v * -Math.sign(e);
      if (into > 0) { this.hitForce = Math.max(this.hitForce, into); this.v *= 1 - clamp(into * 0.05, 0, 0.5); const back = -rel * clamp(7 * dt, 0, 1) * (Math.cos(rel) > 0 ? 1 : 0); this.tt = wrapA(this.tt + back); this.phi *= 0.9; this.vl *= 0.3; }
    }
    const ax = this.axle(), A = T.locate(ax.x, ax.z, L.i, this.aloc ??= {}), e2 = fix(A, 0.95);
    if (e2) { this.x += Math.cos(A.th) * e2 * 0.5; this.z -= Math.sin(A.th) * e2 * 0.5; this.tt = wrapA(this.tt - Math.atan2(e2, TRAIL) * 0.6 * Math.cos(this.tt - A.th)); this.v *= 1 - 0.5 * dt; }
    for (const o of T.obstacles) {
      if (Math.abs(o.x - this.x) > 8 || Math.abs(o.z - this.z) > 8) continue;
      this.bump(o.x, o.z, o.r, 0.72, this.x, this.z, 0, o); this.bump(o.x, o.z, o.r, 0.9, ax.x, ax.z, 1, o); const f = this.axle(1.1); this.bump(o.x, o.z, o.r, 0.9, f.x, f.z, 1, o);
    }
  }

  bump(ox, oz, or, r, px, pz, part, o) {
    const dx = px - ox, dz = pz - oz, d = Math.hypot(dx, dz), pen = or + r - d; if (pen <= 0 || d < 1e-4) return;
    const nx = dx / d, nz = dz / d;
    if (part === 0) { this.x += nx * pen; this.z += nz * pen; const vn = Math.sin(this.th) * this.v * nx + Math.cos(this.th) * this.v * nz; if (vn < 0) { this.v += vn * 0.5 * Math.sign(this.v); this.hitForce = Math.max(this.hitForce, -vn); if (o) o.hit = 1; } }
    else { const side = nx * Math.cos(this.tt) - nz * Math.sin(this.tt); this.tt = wrapA(this.tt - (pen * side / TRAIL) * 0.9); this.v *= 0.985; this.hitForce = Math.max(this.hitForce, Math.abs(this.v) * 0.2); }
  }

  /** Moves two overlapping tractors apart, `mine` and `theirs` being the share each one gives way, and trades speed on impact. */
  shove(o, mine, theirs) {
    let hit = false;
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      if (!overlap(this.hull()[i], o.hull()[j], _o)) continue; const { nx, nz } = _o, p = _o.p + 1e-3; hit = true;
      this.x += nx * p * mine; this.z += nz * p * mine; o.x -= nx * p * theirs; o.z -= nz * p * theirs;
      const vn = (Math.sin(this.th) * this.v - Math.sin(o.th) * o.v) * nx + (Math.cos(this.th) * this.v - Math.cos(o.th) * o.v) * nz; if (vn >= 0) continue;
      for (const [t, g, w] of [[this, -vn, mine], [o, vn, theirs]]) { if (!w) continue; const S = Math.sin(t.th), C = Math.cos(t.th); t.v += g * (S * nx + C * nz) * 0.55; t.vl = clamp(t.vl + g * (C * nx - S * nz) * 0.4, -4, 4); t.hitForce = Math.max(t.hitForce, -vn); }
    }
    return hit;
  }

  suspension(dt) {
    const T = this.track, L = this.loc, A = this.aloc, w = 0.52, hs = (l, o) => T.height(l.s, l.lat + o, l.hw);
    const hl = hs(L, w), hr = hs(L, -w), tl = hs(A, 0.78), tr = hs(A, -0.78), mean = (hl + hr) / 2;
    const acc = (mean - this.y) * 420 - this.vy * 22; this.vy += acc * dt; this.y += this.vy * dt;
    this.roll = damp(this.roll, Math.atan2(hl - hr, 2 * w) - clamp(this.v * this.yaw * 0.012, -0.08, 0.08), 16, dt);
    const tm = (tl + tr) / 2, pr = this.tr, py = this.ty ?? 0;
    this.ty = damp(py, tm, 18, dt); this.tp = damp(this.tp, Math.atan2(this.y - this.ty, TRAIL), 14, dt);
    this.tr = damp(this.tr, Math.atan2(tl - tr, 1.56) - clamp(this.v * this.yaw * 0.011, -0.07, 0.07), 14, dt);
    this.pitch = damp(this.pitch, this.tp * 0.4, 8, dt);
    this.jolt = clamp(((this.ty - py) / dt) * 0.9 + ((this.tr - pr) / dt) * 1.1 + this.hitForce * 0.5, -3, 3);
  }

  pick() {
    this.got = 0;
    for (const p of this.track.pickups) if (p.taken <= 0 && Math.abs(p.x - this.x) < 1.7 && Math.abs(p.z - this.z) < 1.7) { p.taken = 12; this.boost = Math.min(1, this.boost + 0.4); this.got = 1; }
  }
}

export class Bot {
  constructor(tr, skill, seed) { this.t = tr; this.skill = skill; this.R = rng(seed); this.lane = (this.R() - 0.5) * 3; this.timer = 0; this.back = 0; }

  drive(dt, others) {
    const t = this.t, T = t.track, L = t.loc, haul = t.haul, v = Math.max(2, t.v);
    if ((this.timer -= dt) < 0) { this.timer = 2.5 + this.R() * 4; this.lane = (this.R() - 0.5) * (L.hw * 0.9); this.spice = 0.96 + this.R() * 0.06; }
    let lane = this.lane, vmax = 99;
    const A = T.at(L.s + 6 + v * 1.0), B = T.at(L.s + 14 + v * 1.2);
    lane = lerp(lane, Math.sign(B.curv) * (B.hw - 2.2), smooth(0.008, 0.035, Math.abs(B.curv)));
    for (const o of others) {
      if (o === t) continue;
      const dx = o.x - t.x, dz = o.z - t.z, f = dx * Math.sin(t.th) + dz * Math.cos(t.th), s = dx * Math.cos(t.th) - dz * Math.sin(t.th);
      if (f > -1 && f < 9 + v * 0.7 && Math.abs(s) < 2.3) { lane += s > 0 ? -2.6 : 2.6; if (f < 8 && Math.abs(s) < 1.4) vmax = Math.max(3, (o.v || 0) - 0.4); }
    }
    for (const o of T.obstacles) { let ds = o.s - L.s; if (ds < -T.length / 2) ds += T.length; if (ds > -1 && ds < 26 && Math.abs(o.lat - lane) < 2.4) lane = o.lat - Math.sign(o.lat) * 2.8; }
    lane = clamp(lane, -A.hw + 1.4, A.hw - 1.4);
    const mu = haul ? 0.3 : 0.74;
    for (let d = 2; d < 8 + v * v / (haul ? 7 : 11); d += 4) {
      const k = Math.max(0.0012, Math.abs(T.at(L.s + d).curv)), vc = Math.sqrt(mu * G / k) * this.skill * (this.spice || 1);
      vmax = Math.min(vmax, Math.sqrt(vc * vc + 2 * (haul ? 2.6 : 5) * d));
    }
    vmax = Math.min(vmax, (haul ? 11.4 : 15.8) * (0.55 + 0.45 * this.skill) * (this.pace || 1));
    const p = T.point(A.s, lane), want = Math.atan2(p.x - t.x, p.z - t.z), err = wrapA(want - t.tt - t.phi * 0.55);
    if (t.stuck > 1.6 || this.back > 0) {
      this.back = this.back > 0 ? this.back - dt : 1.3;
      if (t.stuck > 4) { t.place(t.dist, 0); t.stuck = 0; this.back = 0; }
      return { steer: -clamp(err * 2, -1, 1), gas: 0, brake: 1, boost: false };
    }
    const dv = vmax - t.v;
    return { steer: clamp(err * 2.6, -1, 1), gas: dv > 0 ? clamp(0.35 + dv * 0.5, 0, 1) : 0, brake: dv < -0.7 ? clamp(-dv * 0.3, 0, 1) : 0, boost: !haul && t.boost > 0.35 && Math.abs(B.curv) < 0.006 && Math.abs(A.curv) < 0.006 && this.skill > 0.8 };
  }
}

/**
 * A rider's brace. It works for a short spell, then the arms need a rest. Each brace needs a fresh press,
 * so keeping the button down does nothing: riders have to save it for the next bump.
 */
export const BRACE = 1.4, REST = 2.6;
export class Grip {
  constructor() { this.t = 0; this.rest = 0; this.on = false; this.was = false; }
  /** 0 = just used, 1 = ready. While bracing it shows the strength left. */
  get ready() { return this.on ? 1 - this.t / BRACE : 1 - this.rest / REST; }
  step(dt, want) {
    if (this.on) { this.t += dt; if (!want || this.t >= BRACE) { this.on = false; this.rest = REST * lerp(0.5, 1, Math.min(1, this.t / BRACE)); } }
    else { this.rest = Math.max(0, this.rest - dt); if (want && !this.was && !this.rest) { this.on = true; this.t = 0; } }
    this.was = want;
    return this.on;
  }
}

/** AI rider: a delayed, imperfect PD controller. */
export class AutoRider {
  constructor(skill = 0.85, seed = 1) { this.skill = skill; this.R = rng(seed); this.x = 0; this.z = 0; this.hold = false; this.q = 0; this.grip = new Grip(); }
  update(dt, load) {
    if ((this.q -= dt) < 0) { this.q = 0.16; this.nx = (this.R() - 0.5) * 0.3; this.tx = -(load.x * 5.2 + load.vx * 1.5) * this.skill + this.nx; this.tz = -(load.z * 5.2 + load.vz * 1.5) * this.skill; this.want = Math.hypot(load.x, load.z) < 0.09 && Math.hypot(load.vx, load.vz) > 0.25; } this.hold = this.grip.step(dt, !!this.want);
    this.x = damp(this.x, clamp(this.tx || 0, -1, 1), 7, dt); this.z = damp(this.z, clamp(this.tz || 0, -1, 1), 7, dt);
  }
}
