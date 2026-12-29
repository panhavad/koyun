// Renders driver portraits from the real models, and checks mid-race reconnects: node faces.mjs
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await (await b.newContext({ viewport: { width: 1000, height: 600 } })).newPage();
p.on('pageerror', e => console.log('ERR', e.stack.slice(0, 400)));
const ready = () => p.waitForFunction(() => window.app?.phase === 'menu' && document.querySelector('#boot').classList.contains('off'), null, { timeout: 90000 });
await p.goto('http://localhost:5210/?q=high');
await ready();
const shots = await p.evaluate(() => {
  const E = app.engine, g = app.game, c = E.camera, out = [];
  app.busy = true;
  c.clearViewOffset();
  E.tune = () => {};
  const t = g.mine.t;
  for (const i of [0, 0, 1, 2, 3, 4, 5]) {
    const m = g.mine.m;
    g.mine.driver.root.removeFromParent();
    const d = app.people.spawn(i, [0, 1, 3].includes(i) ? g.hat : null);
    m.deck.add(d.root);
    g.mine.driver = d;
    g.pose(0.016); g.pose(0.016);
    const H = d.b.Head.getWorldPosition(new THREE.Vector3()), a = t.tt - 0.5;
    H.y += 0.06;
    c.fov = 22; c.updateProjectionMatrix();
    c.position.set(H.x + Math.sin(a) * 1.35, H.y + 0.02, H.z + Math.cos(a) * 1.35);
    c.lookAt(H);
    for (let k = 0; k < 4; k++) E.render(0.016);
    out.push(E.renderer.domElement.toDataURL('image/png'));
  }
  return out.slice(1);
});
for (let i = 0; i < 6; i++) {
  const im = sharp(Buffer.from(shots[i].split(',')[1], 'base64')), { width: w, height: h } = await im.metadata();
  await im.extract({ left: Math.round((w - h) / 2), top: 0, width: h, height: h }).resize(128, 128).modulate({ brightness: 1.15 }).webp({ quality: 86 }).toFile(`../client/public/assets/models/face_${'abcdef'[i]}.webp`);
}
await sharp({ create: { width: 768, height: 128, channels: 3, background: '#000' } }).composite('abcdef'.split('').map((k, i) => ({ input: `../client/public/assets/models/face_${k}.webp`, left: i * 128, top: 0 }))).jpeg().toFile('raw/faces.jpg');

await p.goto('http://localhost:5210/?q=low');
await ready();
await p.click('text=Invite friends');
await p.waitForFunction(() => app.net.room);
await p.click('text=Start race');
await p.waitForFunction(() => app.game.state === 'race' && app.net.now() > app.game.at + 1500, null, { timeout: 60000 });
const pid = await p.evaluate(() => { app.net.ws.close(); return app.net.pid; });
await p.waitForFunction(() => app.net.ws.readyState === 1 && app.net.room?.players.every(q => !q.gone), null, { timeout: 10000 });
await p.waitForTimeout(1000);
console.log('reconnected with same seat:', await p.evaluate(x => app.net.pid === x && app.phase === 'race' && app.game.mine.own, pid));
await b.close();
