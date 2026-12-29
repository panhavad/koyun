// Two-player end-to-end check through real browsers: node mp.mjs
import { chromium } from 'playwright-core';

const U = process.env.URL_ || 'http://localhost:5210/';
const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });

async function open(n, path = '') {
  const c = await b.newContext({ viewport: { width: 900, height: 520 } }), p = await c.newPage();
  p.on('pageerror', e => console.log(n, 'ERR', e.stack.slice(0, 400)));
  p.on('console', m => m.type() === 'error' && console.log(n, m.text().slice(0, 300)));
  await p.addInitScript(x => localStorage.getItem('koyun') || localStorage.setItem('koyun', JSON.stringify({ name: x.n, quality: 'low', mode: 'haul', track: 'market', look: { c: x.c, a: x.c } })), { n, c: n.length });
  await p.goto(U + path, { waitUntil: 'commit' });
  await p.waitForFunction(() => window.app?.phase && document.querySelector('#boot').classList.contains('off'), null, { timeout: 90000 });
  return p;
}
const st = p => p.evaluate(() => {
  const g = app.game, t = g.mine.t;
  return { role: g.role, own: g.mine.own, dist: +t.dist.toFixed(1), cargo: t.load.count, tilt: +Math.hypot(t.load.x, t.load.z).toFixed(3), others: g.ents.slice(1).map(e => +e.t.dist.toFixed(0)), lean: +g.remoteLean(g.ents[0], 0).x.toFixed(2), rtt: app.net.rtt, ms: +app.engine.ft.toFixed(0) };
});

const A = await open('Dara');
await A.click('text=Invite friends');
await A.waitForFunction(() => app.net.room);
const code = await A.evaluate(() => app.net.room.code);
const B = await open('Bopha', 'r/' + code);
await B.waitForFunction(() => app.net.room?.players.length === 2);
await A.waitForTimeout(500);
await A.screenshot({ path: 'raw/m_lobby.jpg', type: 'jpeg', quality: 85 });
console.log('room', code, 'roles', await B.evaluate(() => app.net.room.players.map(p => p.name + ':' + p.role).join()));

await A.click('text=Start race');
for (const p of [A, B]) await p.waitForFunction(() => app.game.state === 'race' && app.net.now() > app.game.at, null, { timeout: 60000 });
await A.evaluate(() => { const g = app.game; app.input.read = () => { const c = g.mine.bot.drive(0.016, g.ents.map(o => o.t)); return { x: c.steer, z: 0, gas: c.gas, brake: c.brake, boost: false, hold: false }; }; });
await B.evaluate(() => { const g = app.game; app.input.read = () => ({ x: -g.mine.t.load.x * 4.5, z: -g.mine.t.load.z * 4.5, gas: 0, brake: 0, boost: false, hold: false }); });
for (let i = 0; i < 3; i++) { await A.waitForTimeout(5000); console.log('A', JSON.stringify(await st(A))); console.log('B', JSON.stringify(await st(B))); }
await A.screenshot({ path: 'raw/m_a.jpg', type: 'jpeg', quality: 85 });
await B.screenshot({ path: 'raw/m_b.jpg', type: 'jpeg', quality: 85 });

// jump next to the line: the server must refuse an impossibly fast finish
await A.evaluate(() => { const t = app.game.mine.t, d = app.game.track.length - 60; t.place(d, 0); t.dist = d; t.lastS = t.loc.s; });
await A.waitForFunction(() => 0 in app.game.fin, null, { timeout: 40000 });
await A.waitForTimeout(1500);
console.log('cheated finish relayed to B:', await B.evaluate(() => 0 in app.game.fin));

await A.evaluate(() => app.net.leave());
await B.waitForFunction(() => app.game.role === 'driver', null, { timeout: 8000 });
console.log('driver left, B is now', JSON.stringify(await st(B)), 'host:', await B.evaluate(() => app.net.room.host === app.net.pid));
await b.close();
