import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Rooms } from './rooms.js';
import { Store } from './store.js';
import { jobPay } from '../shared/economy.js';

const tracks = [{ id: 'riverside', length: 2300 }, { id: 'market', length: 1000 }];
function setup() {
  let t = 1e6;
  const r = new Rooms({ config: () => ({ maxPlayers: 6, maxRooms: 5, laps: 1, bots: false, botSkill: 0.9, cargoDifficulty: 1, sky: 'golden' }), tracks, now: () => t });
  return { r, tick: ms => (t += ms) };
}
function player(n) {
  const p = { pid: n, name: n, look: { c: 0, a: 0 }, out: [], bin: [] };
  p.send = s => p.out.push(JSON.parse(s));
  p.sendBin = b => p.bin.push(b);
  return p;
}

test('six friends can join and the seventh is refused', () => {
  const { r } = setup(), room = r.create(player('h'));
  for (let i = 0; i < 5; i++) r.handle(player('p' + i), { t: 'join', code: room.code.toLowerCase() });
  assert.equal(room.players.length, 6);
  assert.throws(() => r.join(player('x'), room.code), /full/);
});

test('haul crews have one driver, and riders can only steer their own load', () => {
  const { r } = setup(), a = player('a'), b = player('b'), c = player('c'), room = r.create(a, { mode: 'haul' });
  r.join(b, room.code); r.join(c, room.code);
  assert.deepEqual(room.players.map(p => p.role), ['driver', 'rider', 'rider']);
  r.handle(c, { t: 'seat', crew: 1, role: 'driver' });
  assert.throws(() => r.handle(b, { t: 'seat', crew: 1, role: 'driver' }), /already has a driver/);
  r.handle(b, { t: 'start' });
  assert.equal(room.state, 'lobby');
  r.handle(a, { t: 'start' });
  for (const p of [a, b, c]) r.handle(p, { t: 'loaded' });
  assert.equal(room.state, 'race');
  r.relay(b, Buffer.from([2, 0, 9, 50, 0, 0]));
  assert.equal(a.bin[0][2], 0);
  assert.equal(c.bin.length, 0);
  r.relay(b, Buffer.from([1, 0, 0, 0]));
  assert.equal(c.bin.length, 0);
  r.close(room);
});

test('a driver leaving mid-race promotes a rider and hands over the host', () => {
  const { r } = setup(), a = player('a'), b = player('b'), room = r.create(a, { mode: 'haul' });
  r.join(b, room.code); r.start(room, a); r.loaded(room, a); r.loaded(room, b); r.leave(a);
  assert.equal(room.host, 'b');
  assert.equal(room.entities[0].driver, 'b');
  assert.equal(room.entities[0].owner, 'b');
  r.close(room);
});

test('impossible finish times are rejected and lost cargo costs time', () => {
  const { r, tick } = setup(), a = player('a'), room = r.create(a, { mode: 'haul' });
  r.start(room, a); r.loaded(room, a);
  tick(5000 + 60000); r.finish(room, a, { eid: 0, ms: 60000, lost: 0 });
  assert.equal(room.finishes[0], undefined);
  tick(100000); r.finish(room, a, { eid: 0, ms: 160000, lost: 3 });
  assert.equal(room.finishes[0].total, 172000);
  r.close(room);
});

test('sessions reject tampering, config is sanitised and survives a restart', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koyun-')), s = new Store(dir), t = s.sign({ sub: '1', exp: Date.now() + 1e4 });
  assert.equal(s.verify(t).sub, '1');
  assert.equal(s.verify(Buffer.from('{"sub":"2","exp":9e15}').toString('base64url') + '.' + t.split('.')[1]), null);
  s.setAdminPassword('correct horse');
  assert.ok(s.checkAdminPassword('correct horse') && !s.checkAdminPassword('nope'));
  const c = s.setConfig({ maxPlayers: 99, adminEmails: 'A@x.com, junk', announcement: '<b>hi</b>' });
  assert.deepEqual([c.maxPlayers, c.adminEmails, c.announcement], [6, ['a@x.com'], 'bhi/b']);
  assert.equal(new Store(dir).config.adminEmails[0], 'a@x.com');
  fs.rmSync(dir, { recursive: true });
});

function crewRide() {
  const { r, tick } = setup(), a = player('a'), b = player('b'), c = player('c'), paid = []; r.onPay = (p, act) => (p === b ? (paid.push(act), { money: 1 }) : null);
  a.up = { deck: 2 }; b.up = { deck: 5 }; const room = r.create(a, { mode: 'free' }); r.join(b, room.code); r.join(c, room.code); r.setSeat(room, b, 0, 'rider');
  r.start(room, a); for (const p of [a, b, c]) r.loaded(room, p); for (const p of [a, b, c]) p.out.length = 0;
  const job = { id: 7, type: 'rice', from: 'market', to: 'quay', metres: 1000, left: 100 }, last = (p, t) => p.out.filter(m => m.t === t).at(-1);
  return { r, tick, a, b, c, room, job, last, paid };
}

test('riders see the driver\'s delivery, other tractors do not, and riders can pick', () => {
  const { r, a, b, c, room, job, last } = crewRide();
  r.handle(a, { t: 'job', phase: null, offers: [job, { type: 'nope' }] }); assert.equal(last(b, 'job').offers.length, 1);
  r.handle(b, { t: 'ask', what: 'pick', id: 7 }); assert.deepEqual([last(a, 'ask').id, last(a, 'ask').by], [7, 'b']);
  r.handle(a, { t: 'job', job, phase: 'pickup', offers: [] }); assert.deepEqual([last(b, 'job').phase, last(b, 'job').job.to], ['pickup', 'quay']); assert.equal(last(c, 'job'), undefined);
  r.handle(b, { t: 'job', job: null }); assert.equal(room.entities[0].job.phase, 'pickup', 'a rider cannot overwrite it');
  r.disconnect(b); b.out.length = 0; r.resume(b); assert.equal(last(b, 'job').job.id, 7, 'a reconnecting rider gets it back');
  assert.ok(!JSON.stringify(b.out).includes('deal')); r.close(room);
});

test('a delivery pays the whole crew once, equally, from the driver\'s trailer level', () => {
  const { r, tick, a, b, c, room, job, last, paid } = crewRide(), go = phase => r.handle(a, { t: 'job', job, phase, offers: [] });
  r.handle(a, { t: 'deliver', id: 7, kept: 12 }); assert.equal(last(a, 'pay'), undefined, 'nothing was picked up');
  go('pickup'); go('drop'); tick(60000); r.disconnect(c); r.handle(b, { t: 'deliver', id: 7, kept: 12 }); assert.equal(last(b, 'pay'), undefined, 'only the driver delivers');
  r.handle(a, { t: 'deliver', id: 7, kept: 12, late: 0 }); r.handle(a, { t: 'deliver', id: 7, kept: 12, late: 0 });
  const solo = jobPay({ metres: 1000, type: 'rice', kept: 12, level: 2 }), want = Math.round(solo * 0.7 / 100) * 100;
  assert.ok(Math.abs(last(a, 'pay').paid - want) <= 100); assert.equal(last(a, 'pay').paid, last(b, 'pay').paid); assert.equal(paid.length, 1); assert.equal(paid[0].level, 2); assert.equal(last(b, 'pay').garage.money, 1);
  job.id = 8; go('pickup'); go('drop'); tick(3000); r.handle(a, { t: 'deliver', id: 8, kept: 12 }); assert.match(last(a, 'pay').error, /too quick/);
  job.id = 9; go('pickup'); go('drop'); tick(60000); r.disconnect(b); b.out.length = 0; r.handle(a, { t: 'deliver', id: 9, kept: 6 }); r.resume(b); assert.equal(last(b, 'pay').act.kept, 6, 'a rider who dropped out for a moment is still paid');
  r.close(room);
});

test('free ride: a tractor with only riders gets a driver, and a new driver keeps the delivery', () => {
  const { r, tick, a, b, room, job, last } = crewRide(); r.handle(a, { t: 'job', job, phase: 'drop', offers: [] }); tick(60000); r.leave(a); assert.equal(room.entities[0].driver, 'b');
  r.handle(b, { t: 'job', job, phase: 'drop', offers: [] }); r.handle(b, { t: 'deliver', id: 7, kept: 12 }); assert.ok(last(b, 'pay').paid > 0); r.close(room);
  const s = setup(), x = player('x'), y = player('y'), q = s.r.create(x, { mode: 'free' }); s.r.join(y, q.code); s.r.setSeat(q, y, 2, 'rider'); s.r.start(q, x); assert.equal(q.entities[1].driver, 'y'); s.r.close(q);
});
