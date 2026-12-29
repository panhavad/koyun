// Smoothness trace: node smooth.mjs [quality] [seconds] [track]
// Reports frame pacing, what coincided with each hitch, and frame-to-frame flicker with a frozen scene.
import { chromium } from 'playwright-core';

const [quality = 'medium', secs = '30', track = 'riverside'] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await (await b.newContext({ viewport: { width: 1440, height: 810 } })).newPage();
p.on('pageerror', e => console.log('ERR', e.stack.slice(0, 400)));
await p.goto(`${process.env.URL_ || 'http://localhost:5210/'}?q=${quality}`, { waitUntil: 'commit' });
await p.waitForFunction(() => window.app?.phase === 'menu' && document.querySelector('#boot').classList.contains('off'), null, { timeout: 90000 });

const r = await p.evaluate(async ([secs, track]) => {
  app.set.track = track;
  await app.solo();
  const late = [], g = app.game, E = app.engine, R = E.renderer, ev = [], fr = [];
  g.at = app.net.now() - 1;
  app.input.read = () => { const c = g.mine.bot.drive(0.016, g.ents.map(o => o.t)); return { x: c.steer, z: 0, gas: c.gas, brake: c.brake, boost: false, hold: false }; };
  const wrap = (o, k, n) => { const f = o[k].bind(o); o[k] = (...a) => { const t = performance.now(), v = f(...a); ev.push([n, performance.now() - t, fr.length]); return v; }; };
  wrap(E, 'build', 'rebuild-targets');
  let programs = R.info.programs.length, last = performance.now(), cam = E.camera.position.clone(), textures = R.info.memory.textures, geos = R.info.memory.geometries;
  const up = g.update.bind(g), rd = E.render.bind(E);
  let cu = 0, cr = 0, drew = 0, n0 = 0;
  g.update = d => { const t = performance.now(); up(d); cu = performance.now() - t; };
  E.render = d => { const t = performance.now(); drew = t; rd(d); cr = performance.now() - t; };
  const end = performance.now() + secs * 1000;
  await new Promise(done => {
    const f = () => {
      if (!drew) { n0 = performance.now(); return n0 < end ? requestAnimationFrame(f) : done(); }
      const n = drew, dt = n - last; last = n; drew = 0;
      if (R.info.programs.length !== programs) { ev.push(['new-shader x' + (R.info.programs.length - programs), 0, fr.length]); late.push(...R.info.programs.slice(programs).map(p => [fr.length, p.name, p.cacheKey.length, p.usedTimes])); programs = R.info.programs.length; }
      if (R.info.memory.textures !== textures) { ev.push(['texture-upload', 0, fr.length]); textures = R.info.memory.textures; }
      if (R.info.memory.geometries !== geos) { ev.push(['geometry-upload', 0, fr.length]); geos = R.info.memory.geometries; }
      const c = E.camera.position; fr.push([dt, cu, cr, c.distanceTo(cam), g.mine.t.v, R.info.render.calls]); cam.copy(c);
      n < end ? requestAnimationFrame(f) : done();
    };
    requestAnimationFrame(f);
  });
  const s = fr.slice(5).map(x => x[0]).sort((a, b) => a - b), q = k => +s[Math.floor(s.length * k)].toFixed(1), med = q(0.5);
  const hitches = fr.map((x, i) => [i, ...x]).filter(x => x[0] > 5 && x[1] > med * 1.9).map(([i, dt, u, rr]) => ({ frame: i, ms: Math.round(dt), update: +u.toFixed(1), render: +rr.toFixed(1), why: [...new Set(ev.filter(e => Math.abs(e[2] - i) <= 1).map(e => e[0]))].join(', ') }));
  const count = {}; for (const e of ev) count[e[0]] = (count[e[0]] || 0) + 1;
  const avg = k => +(fr.reduce((a, x) => a + x[k], 0) / fr.length).toFixed(1);
  // camera travel per second of frame time vs. vehicle speed: spread shows visible stutter
  const jit = fr.slice(60).filter(x => x[4] > 8).map(x => x[3] / (x[0] / 1000) / x[4]).sort((a, b) => a - b);

  // flicker: freeze the simulation, keep rendering, compare successive frames
  E.renderer.setAnimationLoop(null);
  const cv = document.createElement('canvas'); cv.width = 480; cv.height = 270; const x = cv.getContext('2d', { willReadFrequently: true });
  const grab = () => { rd(0.0001); x.drawImage(R.domElement, 0, 0, 480, 270); return x.getImageData(0, 0, 480, 270).data; };
  const diff = (a, c) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - c[i]) + Math.abs(a[i + 1] - c[i + 1]) + Math.abs(a[i + 2] - c[i + 2]) > 60) n++; return +(n / (a.length / 4) * 100).toFixed(2); };
  grab(); grab(); const st = []; let prev = grab(); for (let i = 0; i < 8; i++) { const c = grab(); st.push(diff(prev, c)); prev = c; }
  const mv = []; for (let i = 0; i < 12; i++) { E.camera.position.y += 0.004; const c = grab(); mv.push(diff(prev, c)); prev = c; }
  const even = fr.slice(60).filter(x => Math.abs(x[0] - med) < 5).length / (fr.length - 60);
  return { lateShaders: late, evenFrames: Math.round(even * 100) + '%', locked30: E.half, frames: fr.length, fps: +(1000 / med).toFixed(0), p50: med, p95: q(0.95), p99: q(0.99), max: q(0.9999), updateAvg: avg(1), renderAvg: avg(2), calls: avg(5), count, hitchCount: hitches.length, hitches: hitches.slice(0, 14), camJitter: [0.02, 0.5, 0.98].map(k => +jit[Math.floor(jit.length * k)]?.toFixed(2)), flickerStatic: st, flickerCreep: mv, scale: E.scale, tier: E.qName };
}, [+secs, track]);
for (const [k, v] of Object.entries(r)) console.log(k.padEnd(14), JSON.stringify(v));
await b.close();
