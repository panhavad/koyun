import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Track, Tractor, Bot, AutoRider, Grip, settle, overlap, BRACE, REST, CARGO } from './physics.js';

const map = JSON.parse(fs.readFileSync(new URL('../public/assets/map.json', import.meta.url)));
const DT = 1 / 60;

function race(def, mode, { skill = 0.92, rider = true, n = 1 } = {}) {
  const T = new Track(def); T.populate(1234);
  const cars = Array.from({ length: n }, (_, i) => { const t = new Tractor(T, mode); t.grid(i); t.bot = new Bot(t, skill, i + 1); const r = new AutoRider(0.85, i + 1); if (mode === 'haul' && rider) t.riders = [r]; t.auto = r; return t; });
  let time = 0, resets = 0, deepest = 0; const hit = {};
  while (time < 900 && cars.some(c => !c.finished)) {
    time += DT;
    for (const c of cars) {
      if (c.finished) continue;
      const before = c.stuck; c.auto.update(DT, c.load); c.step(DT, c.bot.drive(DT, cars.filter(o => !o.finished))); if (before > 3.9 && c.stuck === 0) resets++;
      assert.ok(Number.isFinite(c.x + c.z + c.v + c.th), 'state stays finite');
      if (c.dist >= T.length) c.finished = time;
    }
    const on = cars.filter(c => !c.finished); settle(on); for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) for (const a of on[i].hull()) for (const b of on[j].hull()) if (overlap(a, b, hit)) deepest = Math.max(deepest, hit.p);
  }
  return { T, cars, resets, deepest };
}

for (const def of map.tracks) {
  test(`${def.id}: a full field of six finishes cleanly`, () => {
    const { T, cars, resets, deepest } = race(def, 'race', { n: 6 });
    const times = cars.map(c => c.finished);
    console.log(`  ${def.id} ${T.length.toFixed(0)}m  ${times.map(t => t.toFixed(0)).join('s ')}s  avg ${(T.length / times[0] * 3.6).toFixed(0)} km/h  resets ${resets}  deepest overlap ${(deepest * 100).toFixed(1)} cm`);
    assert.ok(times.every(t => t > 0), 'everyone finishes');
    assert.ok(deepest < 0.05, 'tractors never share the same space');
    assert.ok(resets <= 2, 'the corridor does not trap tractors');
    assert.ok(Math.min(...times) * 1000 > (def.length / 23) * 1000, 'bots stay under the server speed gate');
  });
}

test('haul: a rider saves cargo that would otherwise fall', () => {
  const def = map.tracks[0], kept = r => race(def, 'haul', { rider: r }).cars[0].load.count;
  const withRider = kept(true), without = kept(false);
  console.log(`  cargo kept with rider ${withRider}/${CARGO}, without ${without}/${CARGO}`);
  assert.ok(withRider >= 8 && withRider > without + 2);
});

test('haul: keyboard-style input with 250 ms reactions delivers most of the load', () => {
  const T = new Track(map.tracks[0]), t = new Tractor(T, 'haul'), bot = new Bot(t, 0.92, 3), seen = [];
  T.populate(9); t.grid(0);
  const push = v => (Math.abs(v) > 0.07 ? -Math.sign(v) : 0);
  for (let i = 0; i < 60 * 260 && t.dist < 2800; i++) {
    seen.push([t.load.x, t.load.z]);
    const [x, z] = seen.length > 15 ? seen.shift() : [0, 0];
    t.riders = [{ x: push(x), z: push(z), hold: false }];
    t.step(DT, bot.drive(DT, [t]));
  }
  assert.ok(t.load.count >= 7, `kept ${t.load.count}`);
});

test('the corridor holds a tractor driven straight at a wall', () => {
  const T = new Track(map.tracks[0]), t = new Tractor(T); t.grid(0);
  for (let i = 0; i < 1200; i++) t.step(DT, { steer: 1, gas: 1, brake: 0, boost: true });
  assert.ok(t.loc.lat <= t.loc.limL && t.loc.lat >= -t.loc.limR);
});

test('a brace runs out, needs a rest, and only starts on a fresh press', () => {
  const g = new Grip(), run = (sec, want) => { let on = 0; for (let i = 0; i < Math.round(sec / DT); i++) on += g.step(DT, want) ? DT : 0; return on; };
  assert.ok(Math.abs(run(10, true) - BRACE) < 0.05, 'holding the button gives one brace, not an endless one');
  run(0.1, false); assert.ok(run(0.5, true) > 0.4, 'a new press after the rest works');
  run(DT, false); assert.equal(run(0.5, true), 0, 'pressing during the rest does nothing');
  run(REST, false); assert.ok(run(DT, true) > 0);
});
