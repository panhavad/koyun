// Dev helper: node shot.mjs out.jpg "<async js run in page>" [w] [h] [query] [waitMs] [mobile]
import { chromium } from 'playwright-core';
const [out, js = '', w = 1280, h = 720, query = '', wait = 2500, mobile] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--autoplay-policy=no-user-gesture-required'] });
const c = await b.newContext({ viewport: { width: +w, height: +h }, ...(mobile ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {}) }), p = await c.newPage(), seen = new Set();
const log = m => { m = String(m).slice(0, 900); if (!seen.has(m)) { seen.add(m); if (seen.size < 9) console.log('!', m); } };
p.on('console', m => ['error', 'warning'].includes(m.type()) && log(m.text())); p.on('pageerror', e => log(e.stack));
const t = Date.now(); await p.goto((process.env.URL_ || 'http://localhost:5210/') + query, { waitUntil: 'commit' });
await p.waitForFunction(() => window.app?.phase && document.querySelector('#boot').classList.contains('off'), null, { timeout: 90000 }).catch(() => log('boot timeout'));
console.log('booted', Date.now() - t, 'ms'); await p.waitForTimeout(800);
if (js) console.log(JSON.stringify(await p.evaluate(`(async()=>{${js}})()`)));
await p.waitForTimeout(+wait); await p.screenshot({ path: out, type: 'jpeg', quality: 88 });
console.log(JSON.stringify(await p.evaluate(() => ({ phase: app.phase, q: app.engine.qName, ms: +app.engine.ft.toFixed(1), scale: +app.engine.scale.toFixed(2), calls: app.engine.renderer.info.render.calls, tris: app.engine.renderer.info.render.triangles })))); await b.close();
