// Production bundle, admin flow and race finish: node prod.mjs (URL_=http://localhost/ PW=admin password)
import { chromium } from 'playwright-core';

const U = process.env.URL_ || 'http://localhost/', PW = process.env.PW, D = process.env.DEV_ || 'http://localhost:5210/';
const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const c = await b.newContext({ viewport: { width: 1280, height: 860 } }), p = await c.newPage();
p.on('pageerror', e => console.log('PAGE ERR', e.stack.slice(0, 500)));
p.on('console', m => ['error', 'warning'].includes(m.type()) && console.log(m.type(), m.text().slice(0, 300)));

const api = (m, u, body) => p.evaluate(async ([m, u, body]) => { const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }); return [r.status, await r.json()]; }, [m, u, body]);

await p.goto(U + 'admin');
console.log('admin api without login:', (await api('GET', '/api/admin/config'))[0]);
await p.fill('input[type=password]', 'wrong-password');
await p.click('button:has-text("Sign in")');
await p.waitForTimeout(500);
console.log('wrong password note:', await p.textContent('#note'));
await p.fill('input[type=password]', PW);
await p.click('button:has-text("Sign in")');
await p.waitForSelector('text=Google sign-in');
await p.check('label:has-text("Let players sign in with Google") input');
await p.fill('input[placeholder^="1234567890"]', '000000000000-test.apps.googleusercontent.com');
await p.click('button:has-text("Save changes")');
await p.waitForTimeout(500);
console.log('saving without a secret:', await p.textContent('#note'));
await p.fill('input[placeholder^="GOCSPX"]', 'GOCSPX-not-a-real-secret');
await p.fill('input[placeholder="you@gmail.com"]', 'owner@example.com');
await p.click('button:has-text("Save changes")');
await p.waitForTimeout(700);
await p.screenshot({ path: 'raw/p_admin.jpg', type: 'jpeg', quality: 85, fullPage: true });
const cfg = (await api('GET', '/api/config'))[1];
console.log('public config after save: google =', cfg.google, '| leaks emails:', JSON.stringify(cfg).includes('owner@example.com'));
console.log('secret in admin config:', JSON.stringify(await api('GET', '/api/admin/config')).includes('GOCSPX'), '| in public config:', JSON.stringify(cfg).includes('GOCSPX'), '| hint:', await p.getAttribute('input[type=password]', 'placeholder'));
await p.goto(U + 'api/auth/google/callback?state=forged&code=x');
await p.waitForSelector('#note.on', { timeout: 90000 });
console.log('forged callback:', await p.textContent('#note'));

await p.goto(U);
await p.waitForSelector('#menu:not([hidden])', { timeout: 90000 });
await p.waitForTimeout(3500);
const g = await c.newPage();
await g.goto(U + 'api/auth/google?proto=http');
console.log('sign-in goes to:', new URL(g.url()).host, '| page:', (await g.innerText('body')).replace(/\s+/g, ' ').slice(0, 160));
await g.close();
console.log('google button:', await p.textContent('.gbtn'));
await p.screenshot({ path: 'raw/p_menu.jpg', type: 'jpeg', quality: 88 });
await p.click('text=Play solo');
await p.waitForSelector('#hud:not([hidden])', { timeout: 60000 });
await p.waitForTimeout(4500);
await p.keyboard.down('KeyW');
await p.waitForTimeout(5000);
console.log('driving with W key, km/h:', await p.textContent('#h-kmh'));
await p.keyboard.up('KeyW');
await p.keyboard.press('Escape');
await p.waitForTimeout(400);
console.log('pause dialog:', await p.textContent('#dlg h2'));

const q = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
q.on('pageerror', e => console.log('DEV ERR', e.stack.slice(0, 500)));
await q.goto(D);
await q.waitForFunction(() => window.app?.phase === 'menu' && document.querySelector('#boot').classList.contains('off'), null, { timeout: 90000 });
await q.evaluate(async () => {
  app.set.mode = 'haul'; app.set.track = 'market'; await app.solo();
  const g = app.game; g.at = app.net.now() - 215000;
  g.ents.forEach((e, i) => { const d = g.track.length - 40 - i * 45; e.t.place(d, i ? 2 : -1); e.t.dist = d; e.t.lastS = e.t.loc.s; });
  app.input.read = () => { const c = g.mine.bot.drive(0.016, g.ents.map(o => o.t)); return { x: c.steer, z: 0, gas: c.gas, brake: c.brake, boost: false, hold: false }; };
});
await q.waitForSelector('#results:not([hidden])', { timeout: 60000 });
await q.waitForTimeout(900);
await q.screenshot({ path: 'raw/p_results.jpg', type: 'jpeg', quality: 88 });
console.log('results:', (await q.innerText('#results table')).replace(/\s+/g, ' '));
console.log('saved time:', JSON.stringify(await q.evaluate(() => fetch('/api/leaderboard?mode=haul&track=market&laps=1').then(r => r.json()))));
await b.close();
