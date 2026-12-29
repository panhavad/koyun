import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { City, Traffic, pathLength } from './city.js';
import { Tractor, STOCK, clamp, wrapA } from './physics.js';
import { act, cleanGarage, freshGarage, jobPay, upgradePrice, tuning, CARGO_TYPES, DESIGN } from '../../shared/economy.js';

const load = n => JSON.parse(fs.readFileSync(new URL('../public/assets/' + n, import.meta.url)));
const city = new City(load('city.json'), load('map.json')), at = id => city.places.find(p => p.id === id);

/** A plain driver that follows the GPS line. */
function drive(from, to, tune = STOCK, tie = 0.56) {
  const t = new Tractor(city, 'free', 1, tune), r = city.route(from.x, from.z, to.x, to.z); let k = 1, time = 0, back = 0;
  t.put(from.x, from.z, Math.atan2(r[1][0] - r[0][0], r[1][1] - r[0][1])); t.load.fill(true, 1, tie);
  while (time < 600 && Math.hypot(to.x - t.x, to.z - t.z) > 9) {
    while (k < r.length - 1 && Math.hypot(r[k][0] - t.x, r[k][1] - t.z) < 7 + t.v * 0.35) k++;
    const g = r[k], e = wrapA(Math.atan2(g[0] - t.x, g[1] - t.z) - t.tt - t.phi * 0.5), lim = Math.abs(e) > 0.25 ? 4.5 : Math.min(16, 4.5 + Math.hypot(g[0] - t.x, g[1] - t.z) * 0.16); if (t.stuck > 1) back = 80;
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
