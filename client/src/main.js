import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { Engine, QUALITY } from './engine.js';
import { opts, pending } from './materials.js';
import { Models } from './models.js';
import { World } from './world.js';
import { People } from './people.js';
import { Audio } from './audio.js';
import { Input } from './input.js';
import { Net } from './net.js';
import { Game } from './game.js';
import { UI, $ } from './ui.js';
import { Garage } from './garage.js';
import * as pwa from './pwa.js';

const BOTS = ['Sokha', 'Dara', 'Bopha', 'Vuthy', 'Srey Mom', 'Rithy'];
const store = { get: () => { try { return JSON.parse(localStorage.getItem('koyun') || '{}'); } catch { return {}; } }, set: v => { try { localStorage.setItem('koyun', JSON.stringify(v)); } catch { /* private mode */ } } };

class App {
  async boot() {
    const q = new URLSearchParams(location.search); this.audio = new Audio(); this.input = new Input(document); this.net = new Net(); this.ui = new UI(this); document.documentElement.classList.toggle('touch', this.input.usingTouch); this.auto = Engine.guess();
    this.set = { mode: 'race', role: 'driver', track: 'riverside', laps: '1', quality: 'auto', sky: '', sound: true, music: true, tilt: false, blur: true, name: '', ...store.get() }; this.garage = new Garage(this.set.look); delete this.set.look; const known = Object.keys(QUALITY); if (known.indexOf(this.set.autoTier) >= 0 && known.indexOf(this.set.autoTier) < known.indexOf(this.auto)) this.auto = this.set.autoTier; if (q.get('q') in QUALITY) this.set.quality = q.get('q'); this.audio.on = this.set.sound; this.audio.music = this.set.music;
    this.ui.boot(0.06, 'Loading Phnom Penh'); const fonts = Promise.all(['46px Moul', '600 26px "Barlow Condensed"', '700 26px "Barlow Condensed"', '500 17px "Barlow Condensed"'].map((f, i) => document.fonts.load(f, i ? 'A' : 'គោ'))).catch(() => {});
    [this.cfg, this.map] = await Promise.all([fetch('/api/config').then(r => r.json()), fetch('/assets/map.json').then(r => r.json())]); await fonts; if (!this.map.tracks.some(t => t.id === this.set.track)) this.set.track = 'riverside';
    await this.garage.sync(this.cfg.user); const invite = this.invite(); if (this.mustInstall()) return this.ui.gate(invite); this.engine = new Engine($('#gl')); this.engine.motion = this.set.blur ? 1 : 0; this.quality(); const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); this.models = new Models(); this.people = new People(); this.ui.boot(0.18, 'Fuelling tractors'); await Promise.all([this.models.init(gl), this.people.init(gl)]); this.ui.boot(0.34, 'Laying the streets'); this.world = new World(this.engine, this.map, this.models);
    this.game = new Game({ engine: this.engine, world: this.world, models: this.models, people: this.people, audio: this.audio, input: this.input, net: this.net, ui: this.ui, garage: this.garage }); await this.stage(); await Promise.all(pending); this.ui.boot(0.92, 'Warming the engine'); await new Promise(r => setTimeout(r, 30)); this.engine.warm();
    this.bind(); this.ui.menu(); this.ui.show('menu'); this.ui.booted(); this.clock = performance.now(); this.engine.renderer.setAnimationLoop(t => { try { this.frame(t); } catch (e) { this.engine.renderer.setAnimationLoop(null); console.error(e); this.ui.note('The game hit an error. Refresh to continue.'); } }); if (invite) { history.replaceState(null, '', '/' + location.search); try { localStorage.removeItem('koyun-invite'); } catch { /* storage blocked */ } this.join(invite); } if (q.has('signin')) { history.replaceState(null, '', '/'); const n = this.signedIn(q.get('signin')); if (n) this.ui.note(n); } if (q.has('solo')) this.solo();
  }

  /** Phones play from the home screen, which is the only full screen every phone allows. Needs HTTPS, as installing does. */
  mustInstall() { return this.cfg.requireInstall && pwa.phone && !pwa.installed && isSecureContext && !(import.meta.env.DEV && new URLSearchParams(location.search).has('nogate')); }
  /** Room code from an invite link. It is kept for a few hours, so it still works after installing the app. */
  invite() { const m = location.pathname.match(/^\/r\/(\w+)/)?.[1]; try { if (m) { if (!pwa.installed) localStorage.setItem('koyun-invite', JSON.stringify({ m, at: Date.now() })); return m; } const k = pwa.installed && JSON.parse(localStorage.getItem('koyun-invite')); return k && Date.now() - k.at < 6 * 36e5 ? k.m : null; } catch { return m || null; } }

  bind() {
    addEventListener('resize', () => (this.engine.dirty = true)); const wake = () => this.audio.start(); addEventListener('pointerdown', wake); addEventListener('keydown', wake, { once: true }); document.addEventListener('visibilitychange', () => { if (this.audio.ctx) document.hidden && !this.game.cfg?.online ? this.audio.ctx.suspend() : this.audio.ctx.resume(); });
    Object.assign(this.input.on, { reset: () => this.game.reset(), camera: () => this.view(), horn: () => this.game.honk(), pause: () => this.pause(), map: () => this.game.free && this.phase === 'race' && !$('#dlg').open && this.ui.bigMap(), jobs: () => this.game.free && this.phase === 'race' && !$('#dlg').open && this.ui.jobs(), mute: () => { this.save({ sound: !this.set.sound }); this.audio.setOn(this.set.sound); } }); $('#b-cam').onclick = () => this.view(); $('#b-pause').onclick = () => this.pause(); $('#b-map').onclick = $('#h-map').onclick = () => this.input.on.map(); $('#h-job').onclick = () => this.input.on.jobs(); this.garage.addEventListener('change', () => this.net.send({ t: 'look', look: this.garage.g.look, up: this.garage.g.up })); document.addEventListener('contextmenu', e => e.target.closest('#touch, #gl') && e.preventDefault());
    const N = this.net, on = (t, f) => N.addEventListener(t, e => f(e.detail)); on('room', r => { if (r.state === 'lobby') { if (this.phase !== 'lobby') this.toLobby(); this.ui.lobby(r, N.pid); } }); on('load', m => this.online(m)); on('go', m => { this.ui.waiting(''); this.game.begin(m.at); }); on('owners', m => this.game.owners(m.entities)); on('drop', m => { const e = this.game.ents[m.eid]; if (e && !e.own) this.game.drop(e, m); }); on('finish', m => { this.game.finish(m.f); const e = this.game.ents[m.f.eid]; if (e && e !== this.game.mine) this.ui.toast(`${e.def.name} finished`); }); on('results', m => this.table(m.table)); on('closed', m => { this.ui.note(m.reason); this.home(true); }); on('err', m => this.ui.note(m.msg)); on('job', m => this.game.jobs.take(m)); on('ask', m => this.game.jobs.asked(m)); on('pay', m => this.game.jobs.paid(m)); on('offline', () => this.ui.note('Connection dropped. Reconnecting.')); on('online', () => this.ui.note('Back online.'));
  }

  save(p) { Object.assign(this.set, p); store.set(this.set); }
  quality() { const k = this.set.quality === 'auto' ? this.auto : this.set.quality, q = QUALITY[k]; opts.suffix = q.tex; opts.aniso = q.aniso; this.engine.setQuality(k); }
  async regrade() { this.quality(); this.engine.skyName = null; await this.engine.setSky(this.sky()); if (this.phase === 'menu') this.restage(true); else this.ui.note('Model detail changes from the next race.'); }
  sky() { return this.set.sky || this.cfg.sky; }
  profile() { return { name: this.cfg.user?.name || this.set.name || 'Guest', look: this.garage.g.look, up: this.garage.g.up }; }

  /** Loads the menu scene. Calls queue up, so quick clicks can never build two worlds at once. */
  stage() {
    this.phase = 'menu';
    return (this.staging = (this.staging || Promise.resolve()).then(async () => {
      const s = this.set, id = s.mode === 'free' ? 'free' : s.track, fresh = this.world.def?.id !== id && !!this.clock; this.busy = true;
      if (fresh) { this.ui.boot(0.05, s.mode === 'free' ? 'Opening the city' : 'Laying the streets'); await new Promise(r => setTimeout(r, 40)); }
      try { await this.game.stage({ mode: s.mode, track: s.track, look: this.garage.g.look, sky: this.sky() }, f => fresh && this.ui.boot(0.05 + f * 0.9)); await Promise.all(pending); if (fresh) this.engine.warm(); } finally { this.busy = false; this.clock = performance.now(); if (fresh) this.ui.booted(); }
    }));
  }
  /** Shows a look on the menu tractor, bought or not. */
  async wear(look = this.garage.g.look) { await this.staging; if (this.phase === 'menu') this.game.wear(look); }
  restage() { clearTimeout(this.rs); this.rs = setTimeout(() => this.phase === 'menu' && this.stage(), 60); }

  async solo() {
    this.phase = 'race'; this.input.active = true; this.audio.start(); const s = this.set, c = this.cfg, haul = s.mode === 'haul', free = s.mode === 'free', G = this.garage.g, lvl = Object.values(G.up).reduce((x, y) => x + y, 0) / 6, rider = haul && s.role === 'rider', n = free ? 1 : c.bots ? (haul ? 3 : 6) : 1; const ents = [{ eid: 0, driver: rider ? null : 'me', riders: rider ? ['me'] : [], owner: 'me', look: G.look, up: G.up, name: this.profile().name === 'Guest' ? 'You' : this.profile().name }]; for (let i = 1; i < n; i++) ents.push({ eid: i, driver: null, riders: [], owner: 'me', look: { c: (G.look.c + i * 3) % 12, a: (G.look.a + i) % 6, r: i % 5, t: [0, 2, 0, 1, 0, 3][i % 6], x: [0, 1, 0, 3, 2, 0][i % 6] }, up: { engine: Math.round(lvl * (0.5 + i * 0.12)), tyres: Math.round(lvl * 0.7) }, name: BOTS[i - 1], bot: true });
    await this.enter({ entities: ents, seed: Math.floor(Math.random() * 1e9), settings: { mode: s.mode, track: s.track, laps: +s.laps, sky: this.sky() }, me: 'me', botSkill: c.botSkill, cargo: c.cargo }); this.net.offset = this.net.room ? this.net.offset : 0; this.game.begin(this.net.now() + (free ? 0 : 3900)); this.soloEnd = false;
  }

  async online(m) { this.phase = 'race'; this.input.active = true; await this.enter({ ...m, me: this.net.pid, online: true }); this.ui.waiting('Waiting for the other tractors'); this.net.send({ t: 'loaded' }); }
  async enter(cfg) { await this.staging; this.busy = true; this.game.leaveMenu(); this.ui.boot(0.1, 'Heading to the start line'); await new Promise(r => setTimeout(r, 30)); await this.game.load(cfg, p => this.ui.boot(0.1 + p * 0.85)); await Promise.all(pending); this.ui.startHud(this.game); this.raceFrom = Date.now(); this.game.update(0.001); this.engine.render(0.001); this.engine.warm(); this.ui.booted(); this.clock = performance.now(); this.busy = false; }

  view() { this.game.cam.mode++; this.game.camSnap = true; }
  pause() { if (this.phase !== 'race' || $('#dlg').open) return; this.paused = !this.game.cfg.online; if (this.paused) { this.pausedAt = this.net.now(); this.audio.ctx?.suspend(); } this.ui.pause(this.game.cfg.online); }
  resume() { if (!this.paused) return; this.paused = false; this.game.at += this.net.now() - this.pausedAt; this.clock = performance.now(); this.audio.ctx?.resume(); }

  async host() { if (await this.link()) this.net.send({ t: 'create', mode: this.set.mode, track: this.set.track, laps: +this.set.laps, sky: this.sky() }); }
  async join(code) { if (await this.link()) this.net.send({ t: 'join', code }); }
  async quick() { if (await this.link()) this.net.send({ t: 'quick' }); }
  async link() { if (!this.cfg.guests && !this.cfg.user) { this.ui.note(this.cfg.google ? 'Sign in with Google to play online.' : 'Online play needs an account, and sign-in is not set up yet.'); return false; } try { await this.net.connect(this.profile()); return true; } catch (e) { this.ui.note(e.message); return false; } }
  async toLobby() { const was = this.phase; this.phase = 'lobby'; this.input.active = false; if ($('#dlg').open) $('#dlg').close(); if (was === 'race' || was === 'results') { await this.stage(); this.phase = 'lobby'; } this.ui.show('lobby'); }
  leave() { this.net.leave(); this.home(true); }
  async home(quiet) { if (!quiet && this.net.room) this.net.leave(); this.paused = false; this.input.active = false; if ($('#dlg').open) $('#dlg').close(); const slow = this.locked > 20 && this.set.quality === 'auto' && this.auto !== 'low'; this.locked = 0; if (slow) this.stepDown(); if (this.phase !== 'menu') await this.stage(); this.phase = 'menu'; this.ui.menu(); this.ui.show('menu'); this.audio.ctx?.resume(); }

  row(e, f) { const R = this.net.room, n = id => R?.players.find(p => p.pid === id)?.name; return { name: e.def.name || 'You', crew: e.def.riders.map(n).filter(Boolean).join(', '), me: e === this.game.mine, ...f }; }
  prize(place) { const g = this.game, d = (Date.now() - this.raceFrom) > 20000; return d ? this.garage.do({ do: 'race', place, metres: Math.round(g.track.length * g.laps), haul: g.haul }).then(r => r.paid || 0) : Promise.resolve(0); }
  async table(t) { if (this.phase !== 'race') return; this.phase = 'results'; this.input.active = false; const g = this.game, place = t.findIndex(f => f.eid === g.mine.def.eid) + 1; if ($('#dlg').open) $('#dlg').close(); const pay = t[place - 1]?.total != null ? await this.prize(place) : 0; this.ui.results(t.map(f => this.row(g.ents[f.eid], f)), { pay, haul: g.haul, online: true, host: this.net.room?.host === this.net.pid, title: title(place, t.length) }); }
  async soloResults() { const g = this.game, o = g.order(), rows = o.map(e => this.row(e, g.fin[e.def.eid] || { ms: null, total: null, lost: 0 })), me = g.fin[g.mine.def.eid], place = o.indexOf(g.mine) + 1, S = g.cfg.settings; this.phase = 'results'; this.input.active = false; rows.forEach((r, i) => { if (r.total == null) { const e = o[i], left = g.laps * g.track.length - e.t.dist; r.total = Math.round(g.net.now() - g.at + left / 13.5 * 1000); r.ms = r.total; r.lost = g.haul ? 12 - e.t.load.count : 0; r.total += r.lost * 4000; } }); rows.sort((a, b) => a.total - b.total); const pay = await this.prize(rows.findIndex(r => r.me) + 1); this.ui.results(rows, { pay, haul: g.haul, title: title(rows.findIndex(r => r.me) + 1, rows.length) }); fetch('/api/score', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: S.mode, track: S.track, laps: S.laps, ms: me.ms, lost: me.lost, place, name: this.set.name || 'Guest' }) }).catch(() => {}); }

  /** Motion uses a smoothed step (raw time is repaid gradually), so one late frame does not become a visible lurch. */
  frame(t) {
    if (!this.engine.due(t)) return;
    const raw = Math.min(0.1, (t - this.clock) / 1000);
    this.clock = t;
    if (this.busy || raw <= 0) return;
    this.owed = Math.min(0.12, Math.max(-0.05, (this.owed || 0) + raw - (this.step ||= raw)));
    this.step += (raw - this.step) * 0.12;
    const dt = Math.max(0.001, Math.min(0.1, this.step + this.owed * 0.12));
    this.owed -= dt - this.step;
    if (!this.paused) this.game.update(dt);
    this.engine.render(this.paused ? 0 : dt);
    this.engine.tune(raw * 1000); if (this.phase === 'race') this.locked = (this.locked || 0) + (this.engine.half ? raw : -raw * 0.5);
    if (this.phase === 'race' && !this.game.cfg.online && !this.soloEnd && this.game.mine && this.game.mine.def.eid in this.game.fin) { this.soloEnd = true; setTimeout(() => this.phase === 'race' && this.soloResults(), 3400); }
    if (this.phase === 'menu' && this.engine.half && this.set.quality === 'auto' && this.auto !== 'low') this.stepDown();
  }

  /** Auto quality: if this device cannot keep up in the menu or during a ride, use the next tier down and remember it. */
  stepDown() { const o = Object.keys(QUALITY); this.auto = o[o.indexOf(this.auto) - 1]; this.save({ autoTier: this.auto }); this.quality(); this.engine.skyName = null; this.restage(); }

  signIn() { location.href = '/api/auth/google?proto=' + location.protocol.slice(0, -1); }
  signedIn(r) { const u = this.cfg.user; return { ok: u && `Welcome, ${u.name}.`, cancelled: 'Google sign-in was cancelled.', expired: 'That sign-in took too long. Try again.', setup: 'Google sign-in is not set up correctly. Check the client ID, client secret and redirect address in the admin page.', failed: 'Google sign-in did not work. Try again.' }[r]; }
  async logout() { await fetch('/api/auth/logout', { method: 'POST' }); this.cfg = await fetch('/api/config').then(r => r.json()); await this.garage.sync(null); this.net.leave(); this.home(true); }
}
const title = (p, n) => (p === 1 ? 'You won.' : p === n && n > 2 ? 'Last across the line.' : `You finished ${p}${['th', 'st', 'nd', 'rd'][p] || 'th'} of ${n}.`);

const app = new App(); if (import.meta.env.DEV) { window.app = app; window.THREE = THREE; }
app.boot().catch(e => { console.error(e); $('#boot-msg').textContent = /WebGL/i.test(e.message) ? 'This browser cannot start WebGL 2. Try a current Chrome, Edge, Safari or Firefox.' : 'Loading failed. Check your connection and refresh.'; });
