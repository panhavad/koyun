import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Store, str, num } from './store.js';
import { GoogleLogin, GoogleError, CALLBACK } from './google.js';
import { act, cleanLevels, jobTime } from '../shared/economy.js';
import { Rooms, look, LOST_MS, MAX_CARGO, TOP_SPEED } from './rooms.js';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..');
const dev = process.argv.includes('--dev');
const PORT = +(process.env.PORT || (dev ? 5210 : 80));
const store = new Store(process.env.DATA_DIR || path.join(root, 'data'));
const tracks = JSON.parse(fs.readFileSync(path.join(here, 'tracks.json'), 'utf8'));
const google = new GoogleLogin();

if (!store.data.admin) {
  const pw = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
  store.setAdminPassword(pw);
  if (!process.env.ADMIN_PASSWORD) console.log(`\n  First run. Admin password: ${pw}\n  Sign in at /admin and change it.\n`);
}

const boardKey = (mode, track, laps) => `${mode === 'haul' ? 'haul' : 'race'}:${track}:${laps}`;
const rooms = new Rooms({
  config: () => store.config, tracks,
  /** Google players are paid straight into their saved garage. Guests keep their own books. */
  onPay(p, a) {
    if (!p.sub) return null;
    if (!store.data.users[p.sub]) store.touchUser(p.sub, { name: p.name });
    const g = store.garage(p.sub);
    act(g, a);
    store.data.users[p.sub].paidAt = Date.now();
    store.save();
    return g;
  },
  onResult(room, table) {
    const s = room.settings;
    table.forEach((f, i) => {
      if (f.ms == null) return;
      const e = room.entities[f.eid], crew = [e.driver, ...e.riders].map(id => room.players.find(p => p.pid === id)).filter(Boolean);
      if (!crew.length) return;
      store.addScore(boardKey(s.mode, s.track, s.laps), {
        key: crew.map(p => p.sub || p.name).join('+'), name: crew.map(p => p.name).join(' + ').slice(0, 60),
        ms: f.total, lost: f.lost, at: Date.now(), g: crew.every(p => p.sub),
      });
      for (const p of crew) {
        const u = p.sub && store.data.users[p.sub];
        if (u) { u.races++; if (i === 0) u.wins++; }
      }
    });
    store.save();
  },
});

const cookies = req => Object.fromEntries((req.headers.cookie || '').split(/;\s*/).filter(Boolean).map(c => { const i = c.indexOf('='); return [c.slice(0, i), c.slice(i + 1)]; }));
const secure = req => (req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
const setCookie = (req, res, name, value, age) => res.appendHeader('Set-Cookie', `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure(req) ? '; Secure' : ''}`);
const adminCookie = (req, res) => setCookie(req, res, 'koyun_a', store.sign({ admin: true, v: store.data.admin.v, exp: Date.now() + 12 * 36e5 }), 12 * 3600);
const userOf = req => { const u = store.verify(cookies(req).koyun_s); return u?.sub ? u : null; };

function isAdmin(req) {
  const a = store.verify(cookies(req).koyun_a);
  if (a?.admin && a.v === store.data.admin.v) return true;
  const u = userOf(req), c = store.config;
  return !!(u?.email && c.googleEnabled && c.adminEmails.includes(u.email));
}

function sameOrigin(req) {
  const o = req.headers.origin;
  if (!o) return true;
  try { return new URL(o).host === req.headers.host; } catch { return false; }
}

const ip = req => (req.headers['cf-connecting-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket.remoteAddress || '').trim();
const hits = new Map();
setInterval(() => { const n = Date.now(); for (const [k, v] of hits) if (v.until < n) hits.delete(k); }, 60000).unref();
function limited(key, max, ms) {
  const n = Date.now(), h = hits.get(key);
  if (!h || h.until < n) { hits.set(key, { n: 1, until: n + ms }); return false; }
  return ++h.n > max;
}

const json = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
const redirect = (res, to) => { res.writeHead(302, { Location: to, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }); res.end(); };
const readBody = req => new Promise((ok, no) => {
  let s = '';
  req.on('data', d => { s += d; if (s.length > 20000) { no(new Error('Request too large')); req.destroy(); } });
  req.on('end', () => { try { ok((s && JSON.parse(s)) || {}); } catch { no(new Error('Bad JSON')); } });
  req.on('error', no);
});

async function api(req, res, url) {
  const c = store.config, M = req.method;
  if (M !== 'GET' && !sameOrigin(req)) return json(res, 403, { error: 'Cross-origin request blocked.' });
  switch (`${M} ${url.pathname}`) {
    case 'GET /api/health': return json(res, 200, { ok: true });
    case 'GET /api/config': {
      const u = userOf(req), rec = u && store.data.users[u.sub];
      return json(res, 200, {
        google: store.googleReady, guests: c.allowGuests, requireInstall: c.requireInstall, maxPlayers: c.maxPlayers,
        laps: c.laps, bots: c.bots, botSkill: c.botSkill, cargo: c.cargoDifficulty, sky: c.sky, announcement: c.announcement,
        tracks, admin: isAdmin(req), user: u ? { name: u.name, picture: u.picture, races: rec?.races || 0, wins: rec?.wins || 0 } : null,
      });
    }
    case 'GET /api/auth/google': {
      if (limited('g' + ip(req), 20, 60000)) return redirect(res, '/?signin=failed');
      if (!store.googleReady) return redirect(res, '/?signin=setup');
      const https = secure(req) || url.searchParams.get('proto') === 'https';
      const { url: to, flow } = google.begin(c.googleClientId, `${https ? 'https' : 'http'}://${req.headers.host}`);
      setCookie(req, res, 'koyun_o', store.sign({ ...flow, exp: Date.now() + 10 * 60000 }), 600);
      return redirect(res, to);
    }
    case `GET ${CALLBACK}`: {
      const flow = store.verify(cookies(req).koyun_o);
      setCookie(req, res, 'koyun_o', '', 0);
      let t;
      try {
        if (!store.googleReady) throw new GoogleError('setup');
        t = await google.finish(url.searchParams, flow, c.googleClientId, store.googleSecret);
      } catch (e) {
        if (!(e instanceof GoogleError)) throw e;
        if (e.code !== 'cancelled') console.warn('Google sign-in:', e.message);
        return redirect(res, '/?signin=' + e.code);
      }
      const u = {
        sub: t.sub, name: str(t.given_name || t.name, 18) || 'Driver', email: t.email_verified ? String(t.email).toLowerCase() : '',
        picture: /^https:\/\/[\w.-]+\.googleusercontent\.com\//.test(t.picture || '') ? t.picture : '', exp: Date.now() + 30 * 864e5,
      };
      store.touchUser(u.sub, { name: u.name });
      setCookie(req, res, 'koyun_s', store.sign(u), 30 * 86400);
      return redirect(res, '/?signin=ok');
    }
    case 'POST /api/auth/logout':
      setCookie(req, res, 'koyun_s', '', 0);
      setCookie(req, res, 'koyun_a', '', 0);
      return json(res, 200, { ok: true });
    case 'GET /api/leaderboard': {
      const q = url.searchParams;
      return json(res, 200, store.board(boardKey(q.get('mode'), str(q.get('track'), 20), Math.round(num(q.get('laps'), 1, 5, 1)))));
    }
    case 'POST /api/score': {
      if (limited('s' + ip(req), 12, 60000)) return json(res, 429, { error: 'Too many scores.' });
      const b = await readBody(req), u = userOf(req), tr = tracks.find(t => t.id === b.track);
      const laps = Math.round(num(b.laps, 1, 5, 1)), ms = Math.round(+b.ms), lost = Math.round(num(b.lost, 0, MAX_CARGO, 0));
      if (!u && !c.allowGuests) return json(res, 401, { error: 'Sign in to save times.' });
      if (!tr || !(ms > (tr.length * laps / TOP_SPEED) * 1000) || ms > 36e5) return json(res, 400, { error: 'That time is not valid.' });
      const name = u ? u.name : str(b.name, 18) || 'Guest';
      store.addScore(boardKey(b.mode, tr.id, laps), { key: u ? u.sub : 'guest:' + name, name, ms: ms + lost * LOST_MS, lost, at: Date.now(), g: !!u });
      const rec = u && store.data.users[u.sub];
      if (rec) { rec.races++; if (b.place === 1) rec.wins++; store.save(); }
      return json(res, 200, { ok: true });
    }
    case 'POST /api/garage': {
      const u = userOf(req), b = await readBody(req);
      if (!u) return json(res, 401, { error: 'Sign in to save your garage online.' });
      if (limited('m' + u.sub, 90, 60000)) return json(res, 429, { error: 'Slow down a little.' });
      if (!store.data.users[u.sub]) store.touchUser(u.sub, { name: u.name });
      const g = store.garage(u.sub, b.guest);
      let r = { ok: true };
      if (b.act) {
        // earnings cannot arrive faster than the driving could have happened
        const earn = ['job', 'race'].includes(b.act.do), rec = store.data.users[u.sub], now = Date.now();
        if (earn && now - (rec.paidAt || 0) < Math.min(60000, b.act.do === 'job' ? jobTime(+b.act.metres || 0, b.act.type) * 280 : 45000)) return json(res, 429, { error: 'That was too quick to be paid.' });
        r = act(g, { ...b.act, crew: undefined, level: undefined }); // crew pay only comes from a room
        if (r.ok) { if (earn) rec.paidAt = now; store.save(); }
      }
      for (const p of sessions.values()) if (p.sub === u.sub) { p.look = look(g.look); p.up = cleanLevels(g.up); if (p.room?.state === 'lobby') rooms.sync(p.room); }
      return json(res, r.ok ? 200 : 400, { ...r, garage: g });
    }
    case 'POST /api/admin/login': {
      if (limited('a' + ip(req), 8, 5 * 60000)) return json(res, 429, { error: 'Too many attempts. Wait five minutes.' });
      if (!store.checkAdminPassword((await readBody(req)).password)) return json(res, 401, { error: 'Wrong password.' });
      adminCookie(req, res);
      return json(res, 200, { ok: true });
    }
  }
  if (!url.pathname.startsWith('/api/admin/')) return json(res, 404, { error: 'Not found' });
  if (!isAdmin(req)) return json(res, 401, { error: 'Sign in as admin first.' });
  switch (`${M} ${url.pathname}`) {
    case 'GET /api/admin/config': return json(res, 200, { ...c, googleSecretSaved: !!store.googleSecret });
    case 'PUT /api/admin/config': {
      const b = await readBody(req);
      if (b.googleEnabled && !(b.googleClientId && (b.googleClientSecret || store.googleSecret))) return json(res, 400, { error: 'Google sign-in needs both a client ID and a client secret.' });
      return json(res, 200, { ...store.setConfig(b), googleSecretSaved: !!store.googleSecret });
    }
    case 'GET /api/admin/status':
      return json(res, 200, {
        online: wss.clients.size, users: Object.keys(store.data.users).length, uptime: Math.round(process.uptime()),
        rooms: [...rooms.rooms.values()].map(r => ({ code: r.code, state: r.state, mode: r.settings.mode, track: r.settings.track, players: r.players.map(q => q.name) })),
      });
    case 'POST /api/admin/close': {
      const r = rooms.rooms.get((await readBody(req)).code);
      if (r) rooms.close(r, 'An admin closed this room.');
      return json(res, 200, { ok: !!r });
    }
    case 'POST /api/admin/password': {
      const { password } = await readBody(req);
      if (typeof password !== 'string' || password.length < 10 || password.length > 200) return json(res, 400, { error: 'Use at least 10 characters.' });
      store.setAdminPassword(password);
      adminCookie(req, res);
      return json(res, 200, { ok: true });
    }
    case 'DELETE /api/admin/scores':
      store.data.scores = {};
      store.save(true);
      return json(res, 200, { ok: true });
  }
  return json(res, 404, { error: 'Not found' });
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.glb': 'model/gltf-binary', '.webmanifest': 'application/manifest+json',
};
const ZIP = new Set(['.html', '.js', '.css', '.json', '.svg', '.glb', '.hdr', '.webmanifest']);
const HEADERS = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Cross-Origin-Opener-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; frame-src 'none'; connect-src 'self' ws: wss: blob: data:; img-src 'self' data: blob: https://*.googleusercontent.com; worker-src 'self' blob:; font-src 'self' data:; base-uri 'none'; object-src 'none'",
};
const dist = path.join(root, 'dist'), cache = new Map();
const pageFor = p => (p === '/' || /^\/r\/\w+$/.test(p) ? '/index.html' : p === '/admin' ? '/admin.html' : null);

/** Static files are read and compressed once, then served from memory. */
function serve(req, res, url) {
  const f = pageFor(url.pathname) || decodeURIComponent(url.pathname), file = path.normalize(path.join(dist, f));
  if (!file.startsWith(dist + path.sep)) { res.writeHead(403); return res.end(); }
  let e = cache.get(file);
  if (!e) {
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    const raw = fs.readFileSync(file), ext = path.extname(file);
    e = { raw, type: TYPES[ext] || 'application/octet-stream', tag: '"' + crypto.createHash('sha1').update(raw).digest('base64url').slice(0, 16) + '"' };
    if (ZIP.has(ext)) { e.br = zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 7 } }); e.gz = zlib.gzipSync(raw); }
    cache.set(file, e);
  }
  const h = { ...HEADERS, 'Content-Type': e.type, ETag: e.tag, Vary: 'Accept-Encoding' };
  h['Cache-Control'] = f.startsWith('/build/') ? 'public, max-age=31536000, immutable' : f.endsWith('.html') || f === '/sw.js' ? 'no-cache' : 'public, max-age=86400, stale-while-revalidate=604800';
  if (req.headers['if-none-match'] === e.tag) { res.writeHead(304, h); return res.end(); }
  const ae = req.headers['accept-encoding'] || '';
  let out = e.raw;
  if (e.br && /\bbr\b/.test(ae)) { out = e.br; h['Content-Encoding'] = 'br'; } else if (e.gz && /gzip/.test(ae)) { out = e.gz; h['Content-Encoding'] = 'gzip'; }
  h['Content-Length'] = out.length;
  res.writeHead(200, h);
  res.end(req.method === 'HEAD' ? undefined : out);
}

let vite;
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (vite) { const p = pageFor(url.pathname); if (p) req.url = p + url.search; return vite.middlewares(req, res); }
    serve(req, res, url);
  } catch (e) {
    if (!res.headersSent) json(res, 400, { error: e.message }); else res.end();
  }
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
server.on('upgrade', (req, sock, head) => {
  if (new URL(req.url, 'http://x').pathname !== '/ws') { if (!vite) sock.destroy(); return; }
  if (!sameOrigin(req) || limited('w' + ip(req), 60, 60000)) return sock.destroy();
  wss.handleUpgrade(req, sock, head, ws => connect(ws, req));
});

const sessions = new Map();
function connect(ws, req) {
  const user = userOf(req), fail = msg => ws.send(JSON.stringify({ t: 'err', msg }));
  let p = null, budget = 200, last = Date.now();
  ws.alive = true;
  ws.on('pong', () => (ws.alive = true));
  ws.on('error', () => {});
  ws.on('message', (data, bin) => {
    const n = Date.now();
    budget = Math.min(300, budget + (n - last) * 0.2);
    last = n;
    if (--budget < 0) return ws.close(1008, 'rate');
    if (bin) { if (p) rooms.relay(p, data); return; }
    let m;
    try { m = JSON.parse(data); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'ping') return ws.send(JSON.stringify({ t: 'pong', c: m.c, s: Date.now() }));
    if (m.t === 'hello') {
      if (p) return;
      if (!user && !store.config.allowGuests) return fail('Sign in with Google to play online.');
      const old = m.token && sessions.get(m.token);
      if (old && old.sub === user?.sub) {
        p = old;
        const prev = p.ws;
        p.ws = ws;
        if (prev !== ws && prev.readyState === 1) prev.close(4001, 'replaced');
      } else {
        p = { pid: crypto.randomBytes(4).toString('hex'), token: crypto.randomBytes(18).toString('base64url'), sub: user?.sub, ws };
        sessions.set(p.token, p);
      }
      p.name = user?.name || str(m.name, 18) || 'Guest';
      const kept = user && store.data.users[user.sub]?.garage;
      p.look = look(kept ? kept.look : m.look);
      p.up = cleanLevels(kept ? kept.up : m.up);
      p.send = s => p.ws.readyState === 1 && p.ws.send(s);
      p.sendBin = b => p.ws.readyState === 1 && p.ws.bufferedAmount < 65536 && p.ws.send(b, { binary: true });
      p.send(JSON.stringify({ t: 'welcome', pid: p.pid, token: p.token, name: p.name, inRoom: !!p.room }));
      if (p.room) rooms.resume(p);
      return;
    }
    if (!p) return;
    try { rooms.handle(p, m); } catch (e) { fail(e.message); }
  });
  ws.on('close', () => {
    if (!p || p.ws !== ws) return;
    rooms.disconnect(p);
    setTimeout(() => { if (p.ws === ws) sessions.delete(p.token); }, 30000).unref();
  });
}
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false;
    ws.ping();
  }
}, 25000).unref();

if (dev) {
  const { createServer } = await import('vite');
  vite = await createServer({ configFile: path.join(root, 'vite.config.js'), server: { middlewareMode: true, hmr: { server }, forwardConsole: false }, appType: 'mpa' });
}
server.listen(PORT, () => console.log(`KOYUN listening on :${PORT}${dev ? ' (dev)' : ''}`));
for (const s of ['SIGTERM', 'SIGINT']) {
  process.on(s, () => {
    store.save(true);
    for (const ws of wss.clients) ws.close(1001);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  });
}
