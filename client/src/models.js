import * as THREE from 'three';
import { Geo, pbr, paintMaterial, std, split } from './materials.js';
import { rng, slot, HITCH, TRAIL, TAIL, CARGO } from './physics.js';

const M4 = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s));
const HX = Math.PI / 2;
export { M4 };

/** Faded enamel colours seen on real Cambodian tractors: frame colour + hood colour. */
export const PAINTS = [
  { name: 'Kampot blue', frame: 0x1d5f9e, hood: 0xd5391d }, { name: 'Kubota red', frame: 0x8e1f1c, hood: 0xdb4a1e }, { name: 'Field green', frame: 0x2c6a3f, hood: 0xc9a227 }, { name: 'Saffron', frame: 0xc77a14, hood: 0x8b2018 },
  { name: 'Mekong teal', frame: 0x1c6b70, hood: 0xe0d3b4 }, { name: 'Laterite', frame: 0x7d4028, hood: 0x2b5d86 }, { name: 'Rice white', frame: 0xc9c4b2, hood: 0x1f6a4c }, { name: 'Night rice', frame: 0x2a2f36, hood: 0xd8a11c },
  { name: 'Angkor gold', frame: 0xb98527, hood: 0xc8952c, metal: 0.75 }, { name: 'Lotus pink', frame: 0xc4577f, hood: 0xe9b7c6 }, { name: 'Royal purple', frame: 0x4b2a6b, hood: 0xc9a227 }, { name: 'Chrome', frame: 0xb9c0c6, hood: 0xc6ccd1, metal: 0.95 },
];
const RIMS = [0xc4521f, 0xd8d4c8, 0xd9a520, 0x2a8c8c, 0xb98527];

const steel = (g, c = 0x6d6e6c, rough = 0.42, metal = 0.85, wear = 0.5) => g.color(c).ext(rough, metal, wear, 0);
const enamel = (g, c = 0xffffff, wear = 0.55, player = 1) => g.color(c).ext(0.38, 0.05, wear, player);
const rubber = (g, c = 0x17171a) => g.color(c).ext(0.9, 0, 0, 2);

/** Agricultural lug tyre: carcass, chevron cleats, dished rim with bolts. Axis along X, centred on the hub. */
function lugWheel(r, w, seg, rim) {
  const g = new Geo(4), h = w / 2, rr = r * 0.6; g.m = M4(0, 0, 0, 0, 0, -HX);
  rubber(g); const br = r - 0.055; g.lathe(0, 0, 0, [[rr, -h * 0.86], [rr * 1.12, -h], [br * 0.93, -h * 0.98], [br, -h * 0.72], [br + 0.008, 0], [br, h * 0.72], [br * 0.93, h * 0.98], [rr * 1.12, h], [rr, h * 0.86]], seg * 2);
  const base = g.m;
  for (let i = 0; i < seg; i++) for (const sd of [-1, 1]) {
    const a = (i + (sd > 0 ? 0.5 : 0)) / seg * Math.PI * 2; g.m = base.clone().multiply(M4(0, 0, 0, 0, a, 0)).multiply(M4(br + 0.012, sd * h * 0.47, 0, sd * 0.72, 0, 0)); g.box(0, 0, 0, 0.085, h * 1.12, 0.052);
    g.m = base.clone().multiply(M4(0, 0, 0, 0, a + sd * 0.0, 0)).multiply(M4(br * 0.97, sd * h * 0.97, 0.075, 0, 0, 0)); g.box(0, 0, 0, 0.075, 0.035, 0.05);
  }
  g.m = base; enamel(g, rim, 0.72, 0);
  g.lathe(0, 0, 0, [[rr * 1.02, -h * 0.86], [rr * 0.93, -h * 0.8], [rr * 0.9, -h * 0.4], [rr * 0.62, -h * 0.12], [rr * 0.25, -h * 0.1]], seg * 2); g.lathe(0, 0, 0, [[rr * 0.25, h * 0.02], [rr * 0.62, 0], [rr * 0.9, h * 0.4], [rr * 0.93, h * 0.8], [rr * 1.02, h * 0.86]], seg * 2);
  steel(g, 0x55504a, 0.5); g.lathe(0, 0, 0, [[0, -h * 0.55], [0.055, -h * 0.55], [0.06, -h * 0.1], [0.06, h * 0.5], [0.045, h * 0.6], [0, h * 0.6]], 10);
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; g.lathe(Math.cos(a) * rr * 0.42, 0, Math.sin(a) * rr * 0.42, [[0, -h * 0.2], [0.016, -h * 0.2], [0.016, h * 0.12], [0, h * 0.12]], 6); }
  return g.build();
}

/** Second-hand pickup tyre used on the trailer. */
function roadWheel(r, w, rim) {
  const g = new Geo(4), h = w / 2, rr = r * 0.56; g.m = M4(0, 0, 0, 0, 0, -HX); const base = g.m; rubber(g, 0x1a1a1c);
  const P = [[rr, -h * 0.8], [rr * 1.15, -h], [r * 0.92, -h * 0.96], [r * 0.985, -h * 0.78]]; for (const y of [-0.5, 0, 0.5]) P.push([r, h * (y - 0.2)], [r, h * (y + 0.2)], [r - 0.012, h * (y + 0.23)], [r - 0.012, h * (y + 0.27)]); P.push([r * 0.985, h * 0.78], [r * 0.92, h * 0.96], [rr * 1.15, h], [rr, h * 0.8]);
  g.lathe(0, 0, 0, P, 28); enamel(g, rim, 0.85, 0); g.lathe(0, 0, 0, [[rr * 1.02, -h * 0.8], [rr * 0.86, -h * 0.7], [rr * 0.8, -h * 0.2], [rr * 0.5, 0], [rr * 0.2, 0.01]], 24); g.lathe(0, 0, 0, [[rr * 0.2, h * 0.1], [rr * 0.5, h * 0.12], [rr * 0.8, h * 0.34], [rr * 0.86, h * 0.7], [rr * 1.02, h * 0.8]], 24);
  steel(g, 0x46423d, 0.6); g.lathe(0, 0, 0, [[0, -h], [0.05, -h], [0.05, h * 0.7], [0, h * 0.72]], 10); for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; g.m = base; g.lathe(Math.cos(a) * rr * 0.36, 0, Math.sin(a) * rr * 0.36, [[0, 0], [0.013, 0], [0.013, h * 0.24], [0, h * 0.24]], 6); }
  return g.build();
}

/** Head unit, origin on the ground under the drive axle, facing +Z. Hand-built after the reference photographs. */
function headGeo(hood, shine = 0) {
  const g = new Geo(4), R = 0.5;
  enamel(g, 0xffffff, 0.6); // gearbox and chain case (player colour)
  g.box(0, R + 0.04, -0.02, 0.24, 0.34, 0.36); g.box(0, R + 0.24, -0.14, 0.2, 0.2, 0.26); g.lathe(0.13, R, 0, [[0, 0]], 3);
  g.m = M4(0, R, 0, 0, 0, -HX); g.lathe(0, 0, 0, [[0.05, -0.42], [0.075, -0.4], [0.075, -0.16], [0.15, -0.13], [0.15, 0.13], [0.075, 0.16], [0.075, 0.4], [0.05, 0.42]], 14); g.m = null;
  g.box(0.16, R + 0.09, 0.26, 0.055, 0.09, 0.98); g.box(-0.16, R + 0.09, 0.26, 0.055, 0.09, 0.98); g.box(0, R + 0.09, 0.74, 0.36, 0.09, 0.05); // engine rails
  g.box(0, R - 0.05, -0.4, 0.1, 0.12, 0.5); g.box(0, R - 0.02, -0.62, 0.16, 0.2, 0.1); // hitch stem
  for (const s of [-1, 1]) { // handlebars: twin tubes sweeping back to the driver
    g.path([[s * 0.1, R + 0.28, -0.16], [s * 0.15, R + 0.4, -0.5], [s * 0.24, R + 0.5, -1.1], [s * 0.32, R + 0.555, -1.62]], 0.021, 8); g.path([[s * 0.1, R + 0.2, -0.2], [s * 0.15, R + 0.32, -0.52], [s * 0.225, R + 0.43, -1.05]], 0.016, 7); g.tube([s * 0.19, R + 0.45, -0.78], [s * 0.19, R + 0.38, -0.78], 0.012, 6);
  }
  g.tube([-0.2, R + 0.46, -0.86], [0.2, R + 0.46, -0.86], 0.016, 7); g.box(0, R + 0.475, -0.92, 0.2, 0.05, 0.22);
  enamel(g, 0xd9a520, 0.5, 0); for (const s of [-1, 1]) { g.box(s * 0.142, R + 0.405, -0.56, 0.012, 0.042, 0.3, -s * 0.13); } enamel(g, 0xb8301c, 0.5, 0); for (const s of [-1, 1]) g.box(s * 0.196, R + 0.09, 0.4, 0.012, 0.05, 0.46); enamel(g, 0xe0b63a, 0.45, 0); for (const s of [-1, 1]) g.box(s * 0.197, R + 0.09, 0.4, 0.013, 0.014, 0.5);
  rubber(g, 0x101012); for (const s of [-1, 1]) g.tube([s * 0.32, R + 0.555, -1.6], [s * 0.345, R + 0.56, -1.78], 0.027, 9);
  steel(g, 0xb9b6ae, 0.3); for (const s of [-1, 1]) g.path([[s * 0.29, R + 0.535, -1.48], [s * 0.31, R + 0.49, -1.6], [s * 0.33, R + 0.485, -1.74]], 0.007, 5);
  steel(g, 0x54524e, 0.55, 0.7, 0.75); // engine block, barrel fins, crankcase, side cover
  g.box(0, R + 0.33, 0.42, 0.3, 0.36, 0.5); g.box(0, R + 0.2, 0.42, 0.34, 0.12, 0.56); for (let i = 0; i < 7; i++) g.box(0.02, R + 0.27 + i * 0.03, 0.7, 0.26, 0.012, 0.14); g.box(0.165, R + 0.3, 0.38, 0.06, 0.24, 0.3); g.box(0.2, R + 0.38, 0.3, 0.05, 0.1, 0.1);
  g.m = M4(0.2, R + 0.28, 0.5, 0, 0, -HX); g.lathe(0, 0, 0, [[0, 0], [0.1, 0], [0.1, 0.025], [0.06, 0.04], [0, 0.04]], 16); g.m = null;
  g.color(0x2b2a29).ext(0.6, 0.4, 0.7, 0); // flywheel, belt guard, fuel and exhaust hardware
  g.m = M4(-0.2, R + 0.3, 0.46, 0, 0, -HX); g.lathe(0, 0, 0, [[0.05, 0.02], [0.05, -0.03], [0.17, -0.02], [0.2, -0.06], [0.225, -0.06], [0.225, 0.04], [0.2, 0.04], [0.17, 0.02]], 26); g.m = null;
  for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2; g.tube([-0.2, R + 0.3 + Math.sin(a) * 0.05, 0.46 + Math.cos(a) * 0.05], [-0.2, R + 0.3 + Math.sin(a) * 0.19, 0.46 + Math.cos(a) * 0.19], 0.016, 6); }
  rubber(g, 0x141414); for (const o of [0, 1]) { const y = o ? 0.2 : -0.21; g.tube([-0.225, R + 0.3 + y, 0.46], [-0.225, R + 0.06 + y * 0.55, -0.02], 0.012, 5); }
  g.color(0x5d2f1c).ext(0.85, 0.3, 0.95, 0); g.path([[0.1, R + 0.5, 0.58], [0.13, R + 0.62, 0.6], [0.13, R + 0.72, 0.56]], 0.026, 9); g.tube([0.13, R + 0.7, 0.57], [0.13, R + 0.98, 0.5], 0.05, 12); g.tube([0.13, R + 0.96, 0.505], [0.13, R + 1.1, 0.44], 0.02, 8);
  // hood: tank + shroud with bevelled shoulders
  const hb = (x, y, z, w, h, d, b) => { const W = w / 2, D = d / 2; const ring = (yy, i) => [[x - W + i, yy, z + D - i], [x + W - i, yy, z + D - i], [x + W - i, yy, z - D + i], [x - W + i, yy, z - D + i]]; const L = [ring(y, 0), ring(y + h - b, 0), ring(y + h - b * 0.3, b * 0.35), ring(y + h, b)]; for (let k = 0; k < 3; k++) for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; g.quad(L[k][i], L[k][j], L[k + 1][j], L[k + 1][i]); } g.quad(...L[3]); };
  g.color(hood).ext(shine ? 0.22 : 0.34, shine || 0.02, shine ? 0.3 : 0.55, 0); hb(0, R + 0.5, 0.36, 0.38, 0.2, 0.5, 0.06); hb(0, R + 0.32, 0.72, 0.36, 0.33, 0.24, 0.07);
  g.color(0x1c1c1c).ext(0.5, 0.2, 0.3, 0); g.lathe(-0.06, R + 0.7, 0.28, [[0, 0], [0.045, 0], [0.045, 0.03], [0, 0.034]], 12); for (let i = 0; i < 5; i++) g.box(0, R + 0.37 + i * 0.022, 0.842, 0.2, 0.01, 0.01);
  steel(g, 0xd8d6cf, 0.16, 1, 0.1); g.box(0, R + 0.565, 0.845, 0.2, 0.12, 0.03); // headlamp bezel
  g.color(0xf5f0e2).ext(0.08, 0, 0, 0); g.box(0, R + 0.565, 0.858, 0.165, 0.09, 0.02);
  g.color(0xe9e4d4).ext(0.45, 0, 0.3, 0); g.box(0.192, R + 0.6, 0.38, 0.006, 0.07, 0.28); g.box(-0.192, R + 0.6, 0.38, 0.006, 0.07, 0.28); g.color(0x1a3f73).ext(0.45, 0, 0.3, 0); g.box(0.194, R + 0.6, 0.38, 0.006, 0.03, 0.24); g.box(-0.194, R + 0.6, 0.38, 0.006, 0.03, 0.24);
  steel(g, 0x6b655d, 0.5); g.path([[-0.16, R + 0.05, 0.78], [-0.16, R - 0.02, 0.98], [0, R, 1.06], [0.16, R - 0.02, 0.98], [0.16, R + 0.05, 0.78]], 0.014, 7); g.path([[0.06, R + 0.36, -0.2], [0.08, R + 0.66, -0.42]], 0.009, 6); g.ball([0.08, R + 0.67, -0.43], 0.022, 8);
  for (const s of [-1, 1]) g.path([[s * 0.31, R + 0.53, -1.5], [s * 0.2, R + 0.42, -0.9], [s * 0.12, R + 0.34, -0.3], [s * 0.1, R + 0.3, 0.3]], 0.005, 4);
  return g.build();
}

/** Trailer, origin on the ground under the hitch, facing +Z (deck runs back along -Z). */
const DECK = 0.8, F = -1.15, B = -(TRAIL + TAIL), W = 1.62;
function trailerGeo(haul) {
  const w = new Geo(), g = new Geo(4), R = rng(5), L = F - B;
  const board = (x, y, z, a, b, c, ry = 0) => { const v = 0.62 + R() * 0.55; w.color([v, v * (0.94 + R() * 0.08), v * (0.88 + R() * 0.1)]); w.box(x, y, z, a, b, c, ry); };
  const n = 9; for (let i = 0; i < n; i++) { const bw = W / n; board(-W / 2 + bw * (i + 0.5), DECK - 0.018 + (R() - 0.5) * 0.008, (F + B) / 2 + (R() - 0.5) * 0.05, bw - 0.012 - R() * 0.008, 0.036, L + (R() - 0.5) * 0.12); }
  for (const s of [-1, 1]) { board(s * 0.36, DECK - 0.13, (F + B) / 2 + 0.05, 0.1, 0.17, L + 0.2); board(s * (W / 2 + 0.02), DECK - 0.02, (F + B) / 2, 0.05, 0.11, L); } for (let i = 0; i < 6; i++) board(0, DECK - 0.075, F - 0.18 - i * (L - 0.36) / 5, W + 0.14, 0.07, 0.09);
  board(0, DECK - 0.27, -0.72, 0.13, 0.13, 1.35); board(0, DECK - 0.27, -1.7, 0.16, 0.12, 1.5); board(0, DECK - 0.36, -0.8, 0.62, 0.035, 0.3); board(0, DECK + 0.12, F - 0.22, 0.98, 0.04, 0.36); for (const s of [-1, 1]) board(s * 0.4, DECK + 0.05, F - 0.22, 0.05, 0.11, 0.32);
  g.color(0x4a3a30).ext(0.75, 0.5, 0.9, 0); g.tube([-0.98, 0.36, -TRAIL], [0.98, 0.36, -TRAIL], 0.036, 10); for (const s of [-1, 1]) { g.path([[s * 0.5, DECK - 0.22, -TRAIL - 0.55], [s * 0.5, 0.42, -TRAIL], [s * 0.5, DECK - 0.22, -TRAIL + 0.55]], 0.022, 7); for (let k = 0; k < 3; k++) g.box(s * 0.5, 0.42 + k * 0.022, -TRAIL, 0.06, 0.016, 0.9 - k * 0.24); g.tube([s * 0.5, 0.4, -TRAIL], [0, DECK - 0.3, -TRAIL + 1.1], 0.016, 6); }
  steel(g, 0x5a5550, 0.6, 0.8, 0.8); g.box(0, 0.47, -0.1, 0.1, 0.1, 0.32); g.lathe(0, 0.4, 0, [[0, 0], [0.03, 0], [0.03, 0.2], [0.045, 0.2], [0.045, 0.23], [0, 0.23]], 10);
  enamel(g, 0xffffff, 0.7); const rail = haul ? 0.42 : 0.24, z0 = F - 0.5, z1 = B + 0.04; // painted side rails, open tail
  for (const s of [-1, 1]) { const x = s * (W / 2 - 0.02); for (let i = 0; i <= 5; i++) { const z = z0 + (z1 - z0) * i / 5; g.tube([x, DECK - 0.05, z], [x, DECK + rail, z], 0.015, 6); } for (const h of haul ? [0.2, 0.42] : [0.24]) g.tube([x, DECK + h, z0], [x, DECK + h, z1], 0.015, 6); }
  g.tube([-W / 2, DECK + rail, z0], [W / 2, DECK + rail, z0], 0.015, 6);
  g.color(0xa61d12).ext(0.3, 0, 0.2, 0); for (const s of [-1, 1]) g.box(s * 0.66, DECK - 0.1, B - 0.02, 0.1, 0.06, 0.02);
  return { wood: w.build(1 / 1.7), metal: g.build() };
}

/** HDPE drum like the ones in the photo: two moulded waists, bungs, faded sun-bleached side. */
function drumGeo() { const g = new Geo(4); g.color(0x1f5fa8).ext(0.46, 0, 0.12, 0); const r = 0.285; g.lathe(0, 0, 0, [[0, 0], [r * 0.9, 0], [r * 0.985, 0.03], [r, 0.09], [r, 0.25], [r * 0.95, 0.28], [r * 0.95, 0.31], [r, 0.34], [r, 0.54], [r * 0.95, 0.57], [r * 0.95, 0.6], [r, 0.63], [r, 0.78], [r * 0.97, 0.83], [r * 0.86, 0.865], [r * 0.82, 0.85], [0, 0.845]], 26); g.color(0x12181f).ext(0.6, 0, 0, 0); g.lathe(0.14, 0.845, 0.03, [[0, 0], [0.04, 0], [0.04, 0.03], [0, 0.03]], 10); g.lathe(-0.14, 0.845, -0.03, [[0, 0], [0.025, 0], [0.025, 0.025], [0, 0.025]], 8); return g.build(); }

/** Woven krama-check bundle tied at the top. */
function kramaTex() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'); x.fillStyle = '#e4d9c6'; x.fillRect(0, 0, 256, 256); const n = 16, s = 256 / n; x.fillStyle = 'rgba(150,24,30,.62)'; for (let i = 0; i < n; i += 2) { x.fillRect(i * s, 0, s, 256); x.fillRect(0, i * s, 256, s); }
  x.globalAlpha = 0.16; for (let i = 0; i < 256; i += 2) { x.fillStyle = '#000'; x.fillRect(i, 0, 1, 256); x.fillStyle = '#fff'; x.fillRect(0, i, 256, 1); } const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function bundleGeo() { const g = new Geo(), R = rng(9), seg = 18, prof = [[0.02, 0], [0.3, 0.02], [0.38, 0.12], [0.36, 0.26], [0.22, 0.36], [0.08, 0.41], [0.06, 0.45], [0.13, 0.52]]; g.lathe(0, 0, 0, prof, seg); const b = Array.from({ length: seg }, () => 0.93 + R() * 0.14); for (let i = 0; i < g.p.length; i += 3) { const k = b[(i / 3) % (seg + 1) % seg]; g.p[i] *= k * 1.05; g.p[i + 2] *= k * 0.9; } return g.build(2.2); }

export class Models {
  async init(gltf) {
    const load = async (n) => { const g = await gltf.loadAsync(`/assets/models/${n}.glb`); let m; g.scene.updateMatrixWorld(true); g.scene.traverse(o => o.isMesh && (m ||= o)); const geo = m.geometry.clone(); for (const k of Object.keys(geo.attributes)) { const a = geo.attributes[k]; if (k === 'position' || k === 'normal' || k === 'uv') { const f = new Float32Array(a.count * a.itemSize); for (let i = 0; i < a.count; i++) for (let j = 0; j < a.itemSize; j++) f[i * a.itemSize + j] = a.getComponent(i, j); geo.setAttribute(k, new THREE.BufferAttribute(f, a.itemSize)); } else geo.deleteAttribute(k); } geo.applyMatrix4(m.matrixWorld); return { geo, map: m.material.map, nrm: m.material.normalMap, arm: m.material.roughnessMap }; };
    const names = ['chair', 'sack', 'car', 'crate', 'jerry', 'tyre'], r = await Promise.all(names.map(load)); this.props = {};
    names.forEach((n, i) => { const { geo, map, nrm, arm } = r[i]; geo.computeBoundingBox(); const b = geo.boundingBox; geo.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2); this.props[n] = { geo, mat: std({ map, normalMap: nrm, roughnessMap: arm, metalnessMap: arm, aoMap: arm, roughness: 1, metalness: 1 }) }; });
    this.wood = pbr('wood', { vertexColors: true, nrm: 1.3 }, ['dusty'], { mover: true }); this.paint = paintMaterial(0xffffff, true); this.krama = std({ map: kramaTex(), roughness: 0.95 }, ['dusty'], true); for (const k of ['sack', 'tyre']) this.props[k].mat = Object.assign(std({ map: this.props[k].mat.map, normalMap: this.props[k].mat.normalMap, roughnessMap: this.props[k].mat.roughnessMap, metalnessMap: this.props[k].mat.metalnessMap, aoMap: this.props[k].mat.aoMap, roughness: 1, metalness: 1 }, ['dusty'], true));
    this.heads = new Map(); this.trailers = [trailerGeo(false), trailerGeo(true)]; this.drum = drumGeo(); this.bundle = bundleGeo(); Geo.round = 0.4; Geo.least = 6; this.light = { drum: drumGeo(), sack: new Geo().color(0xffffff).box(0, 0.085, 0, 0.42, 0.16, 0.66).build() }; Geo.round = 1; Geo.least = 5;
    this.glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 4.4, 3.2) }); this.brakeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 0.25, 0.1) });
  }

  /** Placeholder for a repeated part. Game.sync() draws every placeholder of one kind in a single call. */
  part(geo, mat, light) {
    this.pools ||= [];
    if (light) { const o = this.part(geo, mat); o.userData.far = light === true ? -1 : this.part(light, mat).userData.pool; return o; }
    let i = this.pools.findIndex(p => p.geometry === geo && p.material === mat);
    if (i < 0) { const m = split(new THREE.InstancedMesh(geo, mat, 160)); m.count = 0; m.frustumCulled = false; m.castShadow = m.receiveShadow = true; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); i = this.pools.push(m) - 1; }
    const o = new THREE.Object3D(); o.userData.pool = i; return o;
  }

  mesh(geo, mat, shadow = true) { const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; m.receiveShadow = true; return m; }

  cargoMesh(i) {
    const s = slot(i), g = new THREE.Group();
    if (s.k === 0) g.add(this.part(this.drum, this.paint, this.light.drum)); else if (s.k === 1) { const m = this.part(this.props.sack.geo, this.props.sack.mat, this.light.sack); m.rotation.y = i % 2 ? 0.12 : -0.1; const n = m.clone(); n.userData = { ...m.userData }; n.position.y = 0.15; n.rotation.y = HX * 0.06 + (i % 3) * 0.2; g.add(m, n); m.scale.setScalar(0.92); n.scale.setScalar(0.9); } else { const m = this.part(this.bundle, this.krama); m.scale.setScalar(0.95); m.rotation.y = i; g.add(m); }
    return g;
  }

  rims(i) { this.rimSets ||= []; if (!this.rimSets[i]) { const a = [lugWheel(0.5, 0.27, 18, RIMS[i]), roadWheel(0.37, 0.2, i ? RIMS[i] : 0x2e5f7a)]; Geo.round = 0.4; Geo.least = 6; const b = [lugWheel(0.5, 0.27, 9, RIMS[i]), roadWheel(0.37, 0.2, i ? RIMS[i] : 0x2e5f7a)]; Geo.round = 1; Geo.least = 5; this.rimSets[i] = [a, b]; } return this.rimSets[i]; }

  tractor(look, haul) {
    const P = PAINTS[look.c % PAINTS.length], mat = paintMaterial(P.frame, true, P.metal), [near, light] = this.rims(look.r || 0), root = new THREE.Group(), head = new THREE.Group(), trailer = new THREE.Group(), body = new THREE.Group();
    if (!this.heads.has(P.hood)) this.heads.set(P.hood, headGeo(P.hood, P.metal)); const hm = this.mesh(this.heads.get(P.hood), mat); body.add(hm); head.add(body);
    const wheel = (g, x, y, z, parent) => { const p = new THREE.Group(), m = this.part(g, this.paint, light[near.indexOf(g)]); p.position.set(x, y, z); if (x < 0) m.rotation.y = Math.PI; p.add(m); parent.add(p); return p; };
    const wh = [wheel(near[0], 0.54, 0.5, 0, head), wheel(near[0], -0.54, 0.5, 0, head)], T = this.trailers[haul ? 1 : 0], deck = new THREE.Group(); deck.add(this.part(T.wood, this.wood), this.mesh(T.metal, mat)); trailer.add(deck);
    const wt = [wheel(near[1], 0.92, 0.37, -TRAIL, trailer), wheel(near[1], -0.92, 0.37, -TRAIL, trailer)];
    const lamp = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.085), this.glow); lamp.position.set(0, 1.065, 0.87); body.add(lamp); const tail = []; for (const s of [-1, 1]) { const t = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.06), this.brakeMat); t.position.set(s * 0.66, DECK - 0.1, B - 0.032); t.rotation.y = Math.PI; t.visible = false; deck.add(t); tail.push(t); }
    const cargo = new THREE.Group(), items = []; cargo.position.set(0, DECK, -TRAIL); if (haul) for (let i = 0; i < CARGO; i++) { const m = this.cargoMesh(i), s = slot(i); m.position.set(s.x, s.y, s.z); cargo.add(m); items.push(m); } else { for (let i = 0; i < 3; i++) { const m = this.cargoMesh(i === 2 ? 10 : 6 + i); m.position.set(i === 2 ? 0.05 : i ? -0.36 : 0.34, 0, i === 2 ? -0.62 : -0.35 - i * 0.3); cargo.add(m); } const t = this.part(this.props.tyre.geo, this.props.tyre.mat, true); t.position.set(-0.3, 0.01, 0.35); cargo.add(t); }
    deck.add(cargo); this.decorate(look, deck, body); root.add(head, trailer); return { root, head, body, trailer, deck, cargo, items, wh, wt, lamp, tail, mat, haul, seat: new THREE.Vector3(0, DECK + 0.14, F - 0.24), P };
  }
}
/** Roofs and extras bought in the garage. */
Models.prototype.decorate = function (look, deck, body) {
  const geo = (k, f) => (this.deco ||= {})[k] || (this.deco[k] = f(new Geo(4)).build()), add = (parent, g, m = this.paint) => { const o = this.part(g, m); parent.add(o); return o; }, z0 = F - 0.15;
  if (look.t === 1) add(deck, geo('umb', g => { g.color(0x4f3b2a).ext(0.8, 0, 0.3, 0); g.tube([0.62, DECK, z0], [0.62, DECK + 1.75, z0], 0.022, 7); g.tube([0.62, DECK + 1.75, z0], [0.2, DECK + 2.0, z0], 0.018, 6); const T = [0.1, DECK + 2.12, z0]; for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283, b = (i + 1) / 8 * 6.283, A = [0.1 + Math.cos(a) * 1.15, DECK + 1.74, z0 + Math.sin(a) * 1.15], B = [0.1 + Math.cos(b) * 1.15, DECK + 1.74, z0 + Math.sin(b) * 1.15]; g.color(i % 2 ? 0xb8301c : 0xe0c25a).ext(0.8, 0, 0.1, 0); g.tri(T, B, A).tri(T, A, B); } return g; }));
  if (look.t === 2) add(deck, geo('canopy', g => { const zA = z0 + 0.45, zB = z0 - 1.5; g.color(0x3b3f42).ext(0.45, 0.6, 0.4, 0); for (const x of [-0.74, 0.74]) for (const z of [zA, zB]) g.tube([x, DECK, z], [x, DECK + 1.62, z], 0.02, 6); const n = 8, y = t => DECK + 1.62 + Math.sin(t * Math.PI) * 0.26, X = t => -0.86 + t * 1.72; for (let i = 0; i < n; i++) { const a = i / n, b = (i + 1) / n; g.color(i % 2 ? 0x1f5f8c : 0xe8e0cc).ext(0.8, 0, 0.12, 0); g.quad([X(a), y(a), zA + 0.12], [X(b), y(b), zA + 0.12], [X(b), y(b), zB - 0.12], [X(a), y(a), zB - 0.12]); g.quad([X(b), y(b) - 0.02, zA + 0.12], [X(a), y(a) - 0.02, zA + 0.12], [X(a), y(a) - 0.02, zB - 0.12], [X(b), y(b) - 0.02, zB - 0.12]); g.quad([X(a), y(a) - 0.16, zA + 0.13], [X(b), y(b) - 0.16, zA + 0.13], [X(b), y(b), zA + 0.12], [X(a), y(a), zA + 0.12]); } return g; }));
  if (look.t === 3) add(deck, geo('pagoda', g => { const zc = z0 - 0.35; g.color(0xb98527).ext(0.32, 0.75, 0.25, 0); for (const x of [-0.72, 0.72]) for (const z of [zc + 0.75, zc - 0.75]) g.tube([x, DECK, z], [x, DECK + 1.6, z], 0.03, 8); for (let k = 0; k < 3; k++) { const w = 0.98 - k * 0.27, y = DECK + 1.58 + k * 0.24, h = 0.36; for (const s of [1, -1]) { g.color(k % 2 ? 0x2c6a3f : 0xc7501f).ext(0.5, 0.05, 0.25, 0); const A = [s * w * 1.12, y, zc + 1.0 - k * 0.2], B = [s * w * 1.12, y, zc - 1.0 + k * 0.2], C = [s * w * 0.35, y + h, zc - 0.85 + k * 0.2], E = [s * w * 0.35, y + h, zc + 0.85 - k * 0.2]; if (s > 0) g.quad(A, B, C, E).quad(B, A, E, C); else g.quad(B, A, E, C).quad(A, B, C, E); g.color(0xc8952c).ext(0.3, 0.8, 0.2, 0); for (const z of [A[2], B[2]]) g.path([[s * w * 1.12, y, z], [s * w * 1.24, y + 0.1, z * 1.0], [s * w * 1.26, y + 0.26, z]], 0.014, 5); } } g.color(0xc8952c).ext(0.28, 0.85, 0.15, 0); g.lathe(0, DECK + 2.36, zc, [[0.16, 0], [0.13, 0.12], [0.07, 0.2], [0.05, 0.4], [0.018, 0.62], [0, 0.8]], 10); return g; }));
  if (look.x === 1) { add(deck, geo('poles', g => { g.color(0x9a9c98).ext(0.4, 0.7, 0.2, 0); for (const x of [-0.8, 0.8]) g.tube([x, DECK, B + 0.1], [x * 1.12, DECK + 1.7, B - 0.12], 0.012, 5); return g; })); add(deck, (this.flagGeo ||= (() => { const g = new Geo(); for (const x of [-0.89, 0.89]) for (const s of [1, -1]) { const q = [[x, DECK + 1.66, B - 0.12], [x, DECK + 1.66, B - 0.72], [x + 0.05, DECK + 1.28, B - 0.7], [x, DECK + 1.28, B - 0.08]]; g.quad(...(s > 0 ? q : [q[1], q[0], q[3], q[2]])); } return g.build(2); })()), this.krama); }
  if (look.x === 2) { const bulbs = [0xff5a2a, 0xffc83a, 0x3ad07a, 0x3a9cff, 0xff4a9a]; this.bulb ||= bulbs.map(c => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(3.2) })); this.bulbGeo ||= new THREE.IcosahedronGeometry(0.03, 0); for (const x of [-0.82, 0.82]) for (let i = 0; i < 12; i++) { const o = add(deck, this.bulbGeo, this.bulb[i % 5]), t = i / 11; o.position.set(x, DECK + 0.36 - Math.sin((t * 4 % 1) * Math.PI) * 0.1, F - 0.5 + (B - F + 0.55) * t); } }
  if (look.x === 3) add(body, geo('garland', g => { const pts = []; for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push([-0.21 + t * 0.42, 1.02 - Math.sin(t * Math.PI) * 0.13, 0.88]); } for (let i = 0; i < pts.length; i++) { g.color(i % 3 === 1 ? 0xd9862a : 0xf3efe2).ext(0.85, 0, 0, 0); g.ball(pts[i], 0.034, 7); } g.color(0xb8301c); g.ball([0, 0.83, 0.885], 0.042, 7); return g; }));
  if (look.x === 4) add(body, geo('stacks', g => { g.color(0xc6ccd1).ext(0.14, 0.98, 0.15, 0); for (const x of [-0.13, 0.13]) { g.tube([x, 1.0, 0.24], [x * 1.25, 1.95, 0.12], 0.036, 10); g.tube([x * 1.25, 1.95, 0.12], [x * 1.35, 2.06, 0.02], 0.04, 10); } return g; }));
};
export const GRIP = s => new THREE.Vector3(s * 0.335, 1.062, -1.69);
export const DECK_Y = DECK;

// ---------------------------------------------------------------- street kit

function tube(g, a, b, r, s) { g.tube(a, b, r, s); }
export function treeGeo(seed, h = 8.5, cards = 120, big = 1) {
  const R = rng(seed), t = new Geo(), l = new Geo(), cl = []; t.color(0xffffff);
  const trunkH = h * 0.36, bend = [(R() - 0.5) * 0.7, (R() - 0.5) * 0.7]; t.tube([0, -0.2, 0], [bend[0] * 0.4, trunkH * 0.55, bend[1] * 0.4], 0.24, 9, 0.18, true); t.tube([bend[0] * 0.4, trunkH * 0.55, bend[1] * 0.4], [bend[0], trunkH, bend[1]], 0.18, 9, 0.15, true);
  const nb = 5 + Math.floor(R() * 2); for (let i = 0; i < nb; i++) { const a = i / nb * 6.283 + R() * 0.7, r = h * (0.2 + R() * 0.14), y = h * (0.58 + R() * 0.24), e = [bend[0] + Math.cos(a) * r, y, bend[1] + Math.sin(a) * r], m = [bend[0] + Math.cos(a) * r * 0.45, trunkH + (y - trunkH) * 0.55, bend[1] + Math.sin(a) * r * 0.45]; t.tube([bend[0], trunkH - 0.1, bend[1]], m, 0.1, 6, 0.065, true); t.tube(m, e, 0.065, 5, 0.025, true); cl.push([...e, h * (0.17 + R() * 0.05)]); } cl.push([bend[0], h * 0.84, bend[1], h * 0.2]);
  const cx = bend[0], cy = h * 0.66, cz = bend[1];
  for (let i = 0; i < cards; i++) { const c = cl[i % cl.length], a = R() * 6.283, b = Math.acos(2 * R() - 1), q = c[3] * Math.cbrt(0.25 + R() * 0.75), p = new THREE.Vector3(c[0] + Math.sin(b) * Math.cos(a) * q, c[1] + Math.cos(b) * q * 0.72, c[2] + Math.sin(b) * Math.sin(a) * q); const n = new THREE.Vector3(p.x - cx, (p.y - cy) * 1.2 + 0.7, p.z - cz).normalize(); const s = h * (0.105 + R() * 0.06) * big, o = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(R() * 6, R() * 6, R() * 6)), X = new THREE.Vector3().setFromMatrixColumn(o, 0).multiplyScalar(s), Y = new THREE.Vector3().setFromMatrixColumn(o, 1).multiplyScalar(s), depth = Math.min(1, p.distanceTo(new THREE.Vector3(cx, cy, cz)) / (h * 0.36)); l.color([0.5 + depth * 0.55, 0.52 + depth * 0.53, 0.5 + depth * 0.5]); const id = [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]].map(([u, v, U, V]) => l.vert(p.x + X.x * u + Y.x * v, p.y + X.y * u + Y.y * v, p.z + X.z * u + Y.z * v, n.x, n.y, n.z, U, V)); l.i.push(id[0], id[1], id[2], id[0], id[2], id[3]); }
  return [t.build(0.7), l.build()];
}
export function palmGeo(seed, h = 9, fronds = 15) {
  const R = rng(seed), t = new Geo(), l = new Geo(); let p = [0, -0.1, 0], dx = (R() - 0.5) * 0.9; for (let i = 0; i < 6; i++) { const f = (i + 1) / 6, q = [dx * f * f, h * f, dx * 0.4 * f * f]; t.tube(p, q, 0.19 - i * 0.012 + (i ? 0 : 0.07), 9, 0.18 - i * 0.012, true); p = q; }
  for (let i = 0; i < fronds; i++) { const a = i * 2.4 + R() * 0.3, up = 1.05 - (i / fronds) * 1.75, L = 2.9 + R() * 0.7, c = Math.cos(a), s = Math.sin(a), v = 0.68 + R() * 0.42; l.color([v, v, v * 0.95]); let r = 0.05, y = p[1] + 0.05, an = up, prev = null; for (let k = 0; k <= 5; k++) { const w = 0.62, dn = 0.24, P = [p[0] + c * r, y, p[2] + s * r], A = [P[0] - s * w, y - dn, P[2] + c * w], Bq = [P[0] + s * w, y - dn, P[2] - c * w], V = 1 - k / 5, ny = Math.cos(an), nr = -Math.sin(an); const row = [l.vert(...A, -s * 0.4 + c * nr, ny + 0.4, c * 0.4 + s * nr, 0, V), l.vert(...P, c * nr, ny + 0.4, s * nr, 0.5, V), l.vert(...Bq, s * 0.4 + c * nr, ny + 0.4, -c * 0.4 + s * nr, 1, V)]; if (prev) for (const j of [0, 1]) l.i.push(prev[j], prev[j + 1], row[j + 1], prev[j], row[j + 1], row[j]); prev = row; r += Math.cos(an) * L / 5; y += Math.sin(an) * L / 5; an -= 0.42; } }
  t.color(0x7d8a3a); for (let i = 0; i < 6; i++) t.ball([p[0] + Math.cos(i) * 0.2, p[1] - 0.22, p[2] + Math.sin(i) * 0.2], 0.12, 7); return [t.build(0.5), l.build()];
}

export function kit() {
  const K = {}, mk = f => { const g = new Geo(4); f(g); return g.build(); };
  K.lamp = mk(g => { g.color(0x3b4644).ext(0.5, 0.6, 0.45, 0); g.lathe(0, 0, 0, [[0.17, 0], [0.17, 0.12], [0.12, 0.2], [0.095, 0.7], [0.075, 0.75], [0.06, 4], [0.045, 6.6]], 10); g.path([[0, 6.5, 0], [0, 7.05, 0.35], [0, 7.2, 1.0], [0, 7.16, 1.6]], 0.035, 7); g.color(0x9a9c98).ext(0.4, 0.6, 0.2, 0); g.box(0, 7.13, 1.75, 0.22, 0.09, 0.6); g.color(0xf3ecd8).ext(0.3, 0, 0, 0); g.box(0, 7.08, 1.78, 0.17, 0.02, 0.46); });
  K.pole = mk(g => { g.color(0x8f8c84).ext(0.92, 0, 0.35, 0); g.lathe(0, 0, 0, [[0.17, 0], [0.14, 4.5], [0.1, 9]], 8); g.color(0x5b4a3c).ext(0.8, 0.2, 0.7, 0); for (const y of [8.4, 7.7]) g.box(0, y, 0, 1.7, 0.09, 0.09); g.color(0x3b2a22).ext(0.25, 0, 0, 0); for (const x of [-0.75, -0.3, 0.3, 0.75]) for (const y of [8.52, 7.82]) g.lathe(x, y, 0, [[0, 0], [0.04, 0], [0.05, 0.05], [0.03, 0.09], [0, 0.1]], 7); g.color(0x767c7c).ext(0.6, 0.3, 0.5, 0); g.lathe(0.36, 6.1, 0, [[0, 0], [0.2, 0], [0.2, 0.6], [0.12, 0.68], [0, 0.68]], 12); g.box(-0.2, 1.7, 0.02, 0.26, 0.42, 0.2); g.color(0x101010).ext(0.7, 0, 0, 0); for (let i = 0; i < 5; i++) { const pts = []; for (let k = 0; k <= 9; k++) { const a = k / 9 * 6.283; pts.push([0.12 + Math.cos(a) * (0.2 + i * 0.025), 6.9 - i * 0.12 + Math.sin(a) * (0.24 + i * 0.02), 0.14 + i * 0.02]); } g.path(pts, 0.011, 4); } });
  K.barrier = mk(g => { for (let i = 0; i < 4; i++) { g.color(i % 2 ? 0xe3ded2 : 0xb3271d).ext(0.62, 0, 0.55, 0); const x0 = -1 + i * 0.5, x1 = x0 + 0.5, P = [[0.29, 0], [0.29, 0.1], [0.14, 0.34], [0.085, 0.84]]; for (let k = 0; k < 3; k++) for (const s of [1, -1]) { const a = [s > 0 ? x0 : x1, P[k][1], s * P[k][0]], b = [s > 0 ? x1 : x0, P[k][1], s * P[k][0]], c = [b[0], P[k + 1][1], s * P[k + 1][0]], d = [a[0], P[k + 1][1], s * P[k + 1][0]]; g.quad(a, b, c, d); } g.quad([x0, 0.84, 0.085], [x1, 0.84, 0.085], [x1, 0.84, -0.085], [x0, 0.84, -0.085]); } for (const s of [-1, 1]) g.box(s * 0.995, 0.42, 0, 0.01, 0.84, 0.17); });
  K.balu = mk(g => { g.color(0xd9d0b8).ext(0.85, 0, 0.35, 0); g.box(0, 0.1, 0, 2, 0.2, 0.24); g.box(0, 0.79, 0, 2, 0.1, 0.24); g.box(-0.94, 0.48, 0, 0.24, 0.96, 0.27); for (let i = 0; i < 6; i++) g.lathe(-0.68 + i * 0.28, 0.2, 0, [[0.05, 0], [0.075, 0.08], [0.085, 0.18], [0.045, 0.32], [0.05, 0.42], [0.06, 0.54]], 7); g.ball([-0.94, 1.03, 0], 0.11, 9); });
  K.umbrella = mk(g => { g.color(0x4f3b2a).ext(0.8, 0, 0.3, 0); g.lathe(0, 0, 0, [[0.03, 0], [0.025, 2.5]], 7); const n = 8, Rr = 1.55; for (let i = 0; i < n; i++) { const a = i / n * 6.283, b = (i + 1) / n * 6.283; g.color(i % 2 ? 0x1f7a56 : 0x2a8c63).ext(0.8, 0, 0.12, 0); const T = [0, 2.62, 0], A = [Math.cos(a) * Rr, 2.12, Math.sin(a) * Rr], Bb = [Math.cos(b) * Rr, 2.12, Math.sin(b) * Rr], m = [Math.cos((a + b) / 2) * Rr * 0.95, 2.13, Math.sin((a + b) / 2) * Rr * 0.95], A2 = [A[0], 1.94, A[2]], B2 = [Bb[0], 1.94, Bb[2]], m2 = [m[0], 1.95, m[2]]; g.tri(T, m, A).tri(T, Bb, m); g.tri(T, A, m).tri(T, m, Bb); g.quad(m, Bb, B2, m2).quad(Bb, m, m2, B2).quad(A, m, m2, A2).quad(m, A, A2, m2); } });
  K.stall = mk(g => { g.color(0xa4501f).ext(0.7, 0, 0.6, 0); g.box(0, 0.62, 0, 1.5, 0.5, 0.75); g.color(0xb9b7ae).ext(0.35, 0.8, 0.3, 0); g.box(0, 0.89, 0, 1.6, 0.04, 0.84); for (const x of [-0.68, 0.68]) for (const z of [-0.32, 0.32]) g.tube([x, 0, z], [x, 0.4, z], 0.02, 6); g.color(0x9fb7b0).ext(0.06, 0, 0, 0); g.box(-0.25, 1.12, -0.05, 0.8, 0.42, 0.5); g.color(0xc9a23a).ext(0.5, 0, 0, 0); for (let i = 0; i < 5; i++) g.ball([0.36 + (i % 3) * 0.13, 0.98 + (i > 2 ? 0.1 : 0), 0.05 + (i % 2) * 0.14], 0.075, 7); g.color(0x3f8f3f).ext(0.5, 0, 0, 0); for (let i = 0; i < 4; i++) g.ball([0.35 + i * 0.1, 0.97, -0.22], 0.09, 7); g.color(0xb7b4aa).ext(0.3, 0.8, 0.2, 0); g.lathe(-0.5, 0.91, 0.26, [[0, 0], [0.12, 0], [0.13, 0.18], [0.1, 0.2], [0, 0.22]], 12); });
  const wheel = (g, x, y, z, r, w) => { const o = g.m; g.m = (o ? o.clone() : new THREE.Matrix4()).multiply(M4(x, y, z, 0, 0, -HX)); g.color(0x18181a).ext(0.9, 0, 0, 2); g.lathe(0, 0, 0, [[r * 0.8, -w * 0.4], [r * 0.93, -w * 0.5], [r, 0], [r * 0.93, w * 0.5], [r * 0.8, w * 0.4], [r * 0.8, -w * 0.4]], 18); g.color(0xaaa9a4).ext(0.35, 0.9, 0.3, 0); g.lathe(0, 0, 0, [[r * 0.8, -w * 0.35], [r * 0.74, 0], [r * 0.8, w * 0.35]], 18); g.lathe(0, 0, 0, [[0, -w * 0.7], [r * 0.14, -w * 0.6], [r * 0.14, w * 0.6], [0, w * 0.7]], 8); for (let i = 0; i < 7; i++) { const a = i / 7 * 6.283; g.tube([Math.cos(a) * r * 0.1, 0, Math.sin(a) * r * 0.1], [Math.cos(a) * r * 0.78, 0, Math.sin(a) * r * 0.78], 0.009, 4); } g.m = o; };
  const moto = (g, col) => { wheel(g, 0, 0.29, 0.62, 0.29, 0.09); wheel(g, 0, 0.29, -0.6, 0.29, 0.1); g.color(col).ext(0.25, 0.05, 0.3, 0); const o = g.m, at = (...a) => (g.m = (o ? o.clone() : new THREE.Matrix4()).multiply(M4(...a))); at(0, 0.68, 0.34, -0.35); g.box(0, 0, 0, 0.2, 0.52, 0.09); at(0, 0.62, -0.42, 0.14); g.box(0, 0, 0, 0.19, 0.17, 0.62); at(0, 0.93, 0.44, 0.2); g.box(0, 0, 0, 0.2, 0.15, 0.17); at(0, 0.6, 0.66, 0.1); g.box(0, 0, 0, 0.11, 0.03, 0.42); g.color(0x151414).ext(0.7, 0, 0.1, 0); at(0, 0.77, -0.28, 0.06); g.box(0, 0, 0, 0.23, 0.08, 0.72); g.m = o; g.color(0x4c4b48).ext(0.45, 0.8, 0.5, 0); g.box(0, 0.36, 0.05, 0.2, 0.24, 0.34); g.tube([0.13, 0.28, 0.1], [0.15, 0.34, -0.75], 0.04, 8); for (const s of [-1, 1]) { g.tube([s * 0.075, 0.29, 0.62], [s * 0.075, 0.9, 0.42], 0.02, 6); g.tube([s * 0.09, 0.3, -0.6], [s * 0.09, 0.66, -0.5], 0.02, 6); g.tube([0, 0.99, 0.38], [s * 0.32, 1.04, 0.3], 0.013, 6); g.tube([s * 0.3, 1.05, 0.32], [s * 0.34, 1.2, 0.36], 0.007, 4); g.box(s * 0.35, 1.22, 0.36, 0.1, 0.065, 0.02); } g.color(0xf2ecd8).ext(0.08, 0, 0, 0); g.box(0, 0.94, 0.535, 0.13, 0.09, 0.02); g.color(0xa61d12).ext(0.2, 0, 0, 0); g.box(0, 0.68, -0.745, 0.12, 0.06, 0.02); };
  K.motoR = mk(g => moto(g, 0x9c1c1a)); K.motoB = mk(g => moto(g, 0x1c2d4a));
  K.remork = mk(g => { g.m = M4(0, 0, 1.75); moto(g, 0x20201f); g.m = null; wheel(g, 0.62, 0.3, -0.35, 0.3, 0.11); wheel(g, -0.62, 0.3, -0.35, 0.3, 0.11); g.color(0x6e1f1a).ext(0.35, 0.05, 0.4, 0); g.box(0, 0.5, -0.25, 1.14, 0.1, 1.75); for (const s of [-1, 1]) { g.box(s * 0.56, 0.72, -0.25, 0.05, 0.36, 1.7); g.color(0xb9964a).ext(0.3, 0.7, 0.3, 0); g.box(s * 0.59, 0.82, -0.25, 0.015, 0.05, 1.6); g.color(0x6e1f1a).ext(0.35, 0.05, 0.4, 0); } g.box(0, 0.95, -1.1, 1.14, 0.8, 0.05); g.color(0x7b2a22).ext(0.75, 0, 0.2, 0); g.box(0, 0.72, -0.85, 1.02, 0.14, 0.44); g.box(0, 1.02, -1.02, 1.02, 0.5, 0.1); g.box(0, 0.72, 0.4, 1.02, 0.14, 0.34); g.color(0x2b2b2b).ext(0.4, 0.7, 0.3, 0); for (const x of [-0.54, 0.54]) for (const z of [-1.08, 0.6]) g.tube([x, 0.55, z], [x, 1.88, z], 0.018, 6); g.tube([0, 0.5, 0.6], [0, 0.72, 1.25], 0.03, 7); g.color(0x26333f).ext(0.75, 0, 0.15, 0); const n = 7; for (let i = 0; i < n; i++) { const a = i / n, b = (i + 1) / n, y = t => 1.86 + Math.sin(t * Math.PI) * 0.22, x = t => -0.66 + t * 1.32; g.quad([x(a), y(a), 0.78], [x(b), y(b), 0.78], [x(b), y(b), -1.24], [x(a), y(a), -1.24]); g.quad([x(b), y(b) - 0.02, 0.78], [x(a), y(a) - 0.02, 0.78], [x(a), y(a) - 0.02, -1.24], [x(b), y(b) - 0.02, -1.24]); } });
  K.barrel = mk(g => { g.color(0xc8461c).ext(0.5, 0, 0.5, 0); g.lathe(0, 0, 0, [[0.27, 0], [0.28, 0.05], [0.28, 0.28]], 18); g.color(0xe8e4d8).ext(0.4, 0, 0.45, 0); g.lathe(0, 0, 0, [[0.283, 0.28], [0.283, 0.5]], 18); g.color(0xc8461c).ext(0.5, 0, 0.5, 0); g.lathe(0, 0, 0, [[0.28, 0.5], [0.28, 0.72], [0.283, 0.72], [0.283, 0.73], [0.26, 0.86], [0, 0.88]], 18); });
  K.tank = mk(g => { g.color(0xb9bdbc).ext(0.24, 0.95, 0.22, 0); g.m = M4(0, 1.15, 0, HX); g.lathe(0, -0.95, 0, [[0, 0], [0.4, 0.03], [0.55, 0.14], [0.56, 0.3], [0.575, 0.32], [0.56, 0.34], [0.56, 0.9], [0.575, 0.92], [0.56, 0.94], [0.56, 1.55], [0.55, 1.74], [0.4, 1.86], [0, 1.9]], 18); g.m = null; g.color(0x5b5f60).ext(0.5, 0.7, 0.6, 0); for (const z of [-0.6, 0.6]) for (const x of [-0.45, 0.45]) g.tube([x, 0, z], [x * 0.8, 0.9, z], 0.025, 5); });
  K.ac = mk(g => { g.color(0xcfcbbd).ext(0.5, 0.1, 0.5, 0); g.box(0, 0.28, 0.17, 0.82, 0.56, 0.3); g.color(0x23262a).ext(0.6, 0.2, 0.2, 0); g.m = M4(-0.12, 0.28, 0.322, HX); g.lathe(0, 0, 0, [[0, 0], [0.22, 0], [0.225, 0.006], [0, 0.008]], 16); g.m = null; });
  K.jar = mk(g => { g.color(0xc58a3c).ext(0.18, 0, 0.05, 0); g.lathe(0, 0, 0, [[0, 0], [0.17, 0], [0.21, 0.08], [0.23, 0.24], [0.19, 0.38], [0.1, 0.45], [0.085, 0.5], [0.12, 0.54]], 18); g.color(0x3f6f34).ext(0.7, 0, 0, 0); g.lathe(0, 0.5, 0, [[0.12, 0.03], [0.1, 0.1], [0.03, 0.16], [0, 0.17]], 10); g.color(0xe8dfc8).ext(0.8, 0, 0, 0); g.lathe(0, 0.44, 0, [[0.105, 0], [0.118, 0.02], [0.105, 0.045]], 14); });
  K.hat = mk(g => { g.color(0xc7a96a).ext(0.95, 0, 0.1, 0); g.lathe(0, 0, 0, [[0.215, -0.012], [0.2, 0], [0.118, 0.018], [0.112, 0.085], [0.09, 0.118], [0, 0.128]], 22); g.lathe(0, 0, 0, [[0.112, 0.012], [0.2, -0.006], [0.215, -0.012]], 22); g.color(0x7a2b20).ext(0.9, 0, 0, 0); g.lathe(0, 0, 0, [[0.121, 0.016], [0.119, 0.045]], 22); });
  K.gate = mk(g => { g.color(0xa82a1c).ext(0.55, 0.1, 0.5, 0); for (const x of [-1, 1]) for (const z of [-0.3, 0.3]) g.tube([x * 8.6, 0, z], [x * 8.6, 6.4, z], 0.05, 7); for (const x of [-1, 1]) for (let i = 0; i < 8; i++) g.tube([x * 8.6, i * 0.8, i % 2 ? 0.3 : -0.3], [x * 8.6, (i + 1) * 0.8, i % 2 ? -0.3 : 0.3], 0.025, 5); for (const y of [5, 6.4]) for (const z of [-0.3, 0.3]) g.tube([-8.6, y, z], [8.6, y, z], 0.045, 7); });
  K.flag = mk(g => { g.color(0xcfcac0).ext(0.35, 0.7, 0.2, 0); g.lathe(0, 0, 0, [[0.09, 0], [0.06, 0.4], [0.035, 9]], 8); g.ball([0, 9.05, 0], 0.08, 8); });
  return K;
}
