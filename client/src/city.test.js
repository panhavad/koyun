import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { City, Traffic, pathLength } from './city.js';
import { Tractor, settle, overlap, STOCK, clamp, wrapA } from './physics.js';
import { act, cleanGarage, freshGarage, jobPay, upgradePrice, tuning, CARGO_TYPES, DESIGN } from '../../shared/economy.js';

const load = n => JSON.parse(fs.readFileSync(new URL('../public/assets/' + n, import.meta.url)));
const city = new City(load('city.json'), load('map.json')), at = id => city.places.find(p => p.id === id), parked = city.park(), out = {};
const depth = (A, B) => { let d = 0; for (const a of A) for (const b of B) if (overlap(a, b, out)) d = Math.max(d, out.p); return d; };

/** A plain driver that follows the GPS line. */
function drive(from, to, tune = STOCK, tie = 0.56) {
  const t = new Tractor(city, 'free', 1, tune), r = city.route(from.x, from.z, to.x, to.z); let k = 1, time = 0, back = 0;
  t.put(from.x, from.z, Math.atan2(r[1][0] - r[0][0], r[1][1] - r[0][1])); t.load.fill(true, 1, tie);
  while (time < 600 && Math.hypot(to.x - t.x, to.z - t.z) > 9) {
    while (k < r.length - 1 && Math.hypot(r[k][0] - t.x, r[k][1] - t.z) < 7 + t.v * 0.35) k++;
    const g = r[k]; let e = wrapA(Math.atan2(g[0] - t.x, g[1] - t.z) - t.tt - t.phi * 0.5), dodge = 0;
    for (const b of city.near(t.x, t.z)) { const dx = b.x - t.x, dz = b.z - t.z, f = dx * Math.sin(t.th) + dz * Math.cos(t.th), l = dx * Math.cos(t.th) - dz * Math.sin(t.th); if (f > -6 && f < 13 && Math.abs(l) < 2.6) dodge = t.loc.lat > 0 === Math.cos(t.th - t.loc.th) > 0 ? -0.45 : 0.45; } if (dodge) e = dodge; const lim = Math.abs(e) > 0.25 ? 4.5 : Math.min(16, 4.5 + Math.hypot(g[0] - t.x, g[1] - t.z) * 0.16); if (t.stuck > 1) back = 80;
    t.step(1 / 60, back-- > 0 ? { steer: -Math.sign(e), gas: 0, brake: 1 } : { steer: clamp(e * 2.4, -1, 1), gas: t.v < lim ? 1 : 0, brake: t.v > lim + 1.5 ? 0.7 : 0 }); time += 1 / 60;
  }
  return { time, kept: t.load.count, there: time < 600, metres: pathLength(r) };
}

test('free ride: every address can be driven to from the market with most of the load', () => {
  for (const p of city.places) { if (p.id === 'market') continue; const r = drive(at('market'), p); assert.ok(r.there, p.id + ' unreachable'); assert.ok(r.kept >= 7, `${p.id} kept ${r.kept}`); }
});

test('free ride: walls, monuments and the river stop a tractor at full speed', () => {
  for (const [x, z, th] of [[450, 40, -Math.PI / 2], [290, -320, Math.PI / 2], [-480, -880, Math.PI], [66, 960, 0]]) {
    const t = new Tractor(city, 'free', 1, tuning({ engine: 5, boost: 5 })); t.put(x, z, th); t.load.fill(false);
    for (let i = 0; i < 900; i++) t.step(1 / 60, { steer: 0, gas: 1, brake: 0, boost: true });
    const p = city.push(t.x, t.z, 0.3); assert.ok(!p || Math.hypot(...p) < 0.35, `inside something at ${t.x | 0},${t.z | 0}`); assert.ok(t.x < city.bankX(t.z), 'in the river');
  }
});

test('free ride: lanes are clear of walls on the whole street network', () => {
  let n = 0, bad = 0; for (const g of city.segs) for (let d = 1.5; d < g.L; d += 3) for (const k of [-0.45, 0, 0.45]) { const f = d / g.L, l = k * g.hw; n++; if (city.push(g.ax + (g.bx - g.ax) * f + Math.cos(g.th) * l, g.az + (g.bz - g.az) * f - Math.sin(g.th) * l, 0.95)) bad++; }
  assert.ok(bad / n < 0.0005, `${bad} of ${n} lane points blocked`);
});

test('parked vehicles stand clear of walls, junctions and each other', () => {
  assert.ok(parked.length > 100, String(parked.length)); const all = [...city.bg.values()].flat(); for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) if (Math.abs(all[i].x - all[j].x) < 6) assert.equal(depth([all[i]], [all[j]]), 0);
});

test('a parked car stops a tractor head-on and at an angle', () => {
  for (const p of parked.filter(q => q.k === 'car').slice(0, 30)) for (const turn of [0, 0.35]) {
    const t = new Tractor(city, 'free', 1, tuning({ engine: 5 })), th = p.th + turn; t.put(p.x - Math.sin(th) * 14, p.z - Math.cos(th) * 14, th); t.load.fill(false); let worst = 0;
    for (let i = 0; i < 400; i++) { t.step(1 / 80, { steer: i > 200 ? 1 : 0, gas: 1, brake: 0, boost: true }); if (i > 40) worst = Math.max(worst, depth(t.hull(), [...city.near(t.x, t.z)])); } assert.ok(worst < 0.3, `${worst.toFixed(2)} m into a car`);
  }
});

test('two tractors ramming each other never share the same space', () => {
  const p = at('monivong'), mk = d => { const t = new Tractor(city, 'free', 1, tuning({ engine: 5, boost: 5 })), l = city.locate(p.x + Math.sin(p.th) * d, p.z + Math.cos(p.th) * d, -1, {}); t.put(l.x, l.z, d > 0 ? p.th + Math.PI : p.th); t.load.fill(false); return t; };
  for (const steer of [0, 0.4, -1]) for (const mine of [false, true]) { const a = mk(-22), b = mk(22); let worst = 0, met = false; for (let i = 0; i < 900; i++) { a.step(1 / 80, { steer: i > 150 ? steer : 0, gas: 1, brake: 0, boost: true }); b.step(1 / 80, { steer: 0, gas: 1, brake: 0, boost: true }); settle([a, b], mine ? t => t === a : undefined); met ||= Math.hypot(a.x - b.x, a.z - b.z) < 4; worst = Math.max(worst, depth(a.hull(), b.hull())); } assert.ok(met); assert.ok(worst < 0.05, `overlap ${worst.toFixed(2)} m`); }
});

test('traffic never overlaps itself, parked vehicles or a tractor driving through it', () => {
  for (const id of ['market', 'quay', 'monivong']) {
    const T = new Traffic(city, 16, 5), p = at(id), t = new Tractor(city), r = [...city.route(p.x, p.z, at('independence').x, at('independence').z)]; t.put(p.x, p.z, Math.atan2(r[1][0] - r[0][0], r[1][1] - r[0][1])); t.load.fill(false); let k = 1, worst = 0, ram = 0, knocks = 0, moving = 0, seen = 0, far = 0;
    for (let i = 0; i < 60 * 90; i++) {
      T.step(1 / 60, t.x, t.z, [t]); while (k < r.length - 1 && Math.hypot(r[k][0] - t.x, r[k][1] - t.z) < 9) k++; const q = T.l.filter(o => o.on).sort((a, b) => Math.hypot(a.x - t.x, a.z - t.z) - Math.hypot(b.x - t.x, b.z - t.z))[0], g = i % 900 > 500 && q ? [q.x, q.z] : r[k];
      t.step(1 / 60, { steer: clamp(wrapA(Math.atan2(g[0] - t.x, g[1] - t.z) - t.tt - t.phi * 0.5) * 2.4, -1, 1), gas: t.v < 9 ? 1 : 0, brake: 0 }); T.hit(t); if (T.l.some(o => o.push === 1.4)) knocks++;
      const on = T.l.filter(o => o.on); for (let a = 0; a < on.length; a++) { seen++; if (on[a].v > 1) moving++; for (let b = a + 1; b < on.length; b++) worst = Math.max(worst, depth([on[a].b], [on[b].b])); worst = Math.max(worst, depth([on[a].b], [...city.near(on[a].x, on[a].z)])); const d = depth([on[a].b], t.hull()); ram = Math.max(ram, d); }
    }
    console.log(`  ${id}: rider overlap ${(worst * 100).toFixed(1)} cm, against the tractor ${(ram * 100).toFixed(1)} cm, moving ${Math.round(moving / seen * 100)}%, about ${(seen / 5400).toFixed(1)} riders`);
    assert.ok(knocks > 5, 'the test really drives into riders'); assert.ok(worst < 0.02 && ram < 0.12); assert.ok(moving / seen > 0.6, 'traffic keeps flowing');
  }
});

test('traffic stays on the streets and gives way', () => {
  const T = new Traffic(city, 12), m = at('market'); for (let i = 0; i < 2400; i++) T.step(1 / 60, m.x, m.z, []);
  const on = T.l.filter(q => q.on); assert.ok(on.length > 6); for (const q of on) { const l = city.locate(q.x, q.z, 0, {}); assert.ok(Math.abs(l.lat) < l.hw + 3, 'rider off the road'); }
});

test('upgrades make a real difference on the road', () => {
  const top = u => { const t = new Tractor(city, 'free', 1, tuning(u)), p = at('monivong'); t.put(p.x, p.z, p.th); t.load.fill(false); let v = 0; for (let i = 0; i < 600; i++) { t.step(1 / 60, { steer: clamp(wrapA(p.th - t.tt) * 3, -1, 1), gas: 1, brake: 0 }); v = Math.max(v, t.v); } return v; };
  assert.ok(top({ engine: 5 }) > top({}) * 1.12);
});

test('economy: purchases need money, cannot be repeated for profit, and dirty data is cleaned', () => {
  const g = freshGarage(); assert.equal(act(g, { do: 'upgrade', k: 'engine' }).error !== undefined, true); assert.equal(g.up.engine, 0);
  g.money = 1e6; const p = upgradePrice('engine', 0); assert.ok(act(g, { do: 'upgrade', k: 'engine' }).ok); assert.equal(g.money, 1e6 - p);
  assert.ok(act(g, { do: 'design', k: 'c', i: 8 }).ok); const m = g.money; assert.ok(act(g, { do: 'design', k: 'c', i: 0 }).ok); assert.ok(act(g, { do: 'design', k: 'c', i: 8 }).ok); assert.equal(g.money, m, 'owned designs are free to wear again');
  assert.equal(act(g, { do: 'sight', id: 'palace' }).paid > 0, true); assert.equal(act(g, { do: 'sight', id: 'palace' }).paid, 0);
  for (const bad of [{ do: 'upgrade', k: '__proto__' }, { do: 'design', k: 'c', i: '8' }, { do: 'job', type: 'gold' }, null]) assert.ok(act(g, bad).error);
  const c = cleanGarage({ money: 'lots', up: { engine: 99 }, own: ['c:8', 'x:99', 'zz:1'], look: { c: 11, t: 3 } }); assert.deepEqual([c.money, c.up.engine, c.own, c.look.c, c.look.t], [0, 5, ['c:8'], 0, 0]);
});

test('economy: careful, punctual driving pays best, and nothing pays without cargo', () => {
  const base = { metres: 1200, type: 'rice' }; assert.ok(jobPay({ ...base, kept: 12 }) > jobPay({ ...base, kept: 12, late: 30 })); assert.ok(jobPay({ ...base, kept: 12, late: 60 }) > jobPay({ ...base, kept: 5 })); assert.equal(jobPay({ ...base, kept: 0 }), 0); assert.ok(jobPay({ ...base, kept: 12, level: 5 }) > jobPay({ ...base, kept: 12 }) * 1.5);
  for (const t of Object.values(CARGO_TYPES)) for (const id of t.from) assert.ok(at(id), id); assert.equal(Object.values(DESIGN).every(d => d.items[0][1] === 0), true);
});
