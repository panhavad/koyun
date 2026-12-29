import crypto from 'node:crypto';
import { str, num, SKIES } from './store.js';
import { cleanLook, cleanLevels, jobPay, jobTime, CARGO_TYPES } from '../shared/economy.js';

const CODE = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const GRACE = 15000, LOAD_TIMEOUT = 30000, COUNTDOWN = 5000, FINISH_WINDOW = 75000;
export const MAX_CARGO = 12, LOST_MS = 4000, TOP_SPEED = 28;
const BOT_NAMES = ['Sokha', 'Dara', 'Bopha', 'Vuthy', 'Srey Mom', 'Rithy'];

export const look = cleanLook;
const MODES = ['race', 'haul', 'free'];
const crewed = e => e.driver || e.riders.length;
const place = v => str(v, 16);
/** An entity without the delivery bookkeeping. */
const plain = ({ job, deal, ...e }) => e;

/** A delivery as described by a driver's browser, reduced to known fields. */
function cleanJob(j) {
  if (!j || typeof j !== 'object' || !Object.hasOwn(CARGO_TYPES, j.type)) return null;
  const metres = Math.round(num(j.metres, 0, 5000, 0));
  return { id: Math.round(num(j.id, 0, 1e9, 0)), type: j.type, from: place(j.from), to: place(j.to), metres, time: jobTime(metres, j.type), left: num(j.left, -3600, 3600, 0), away: Math.round(num(j.away, 0, 1e4, 0)) };
}

/**
 * Rooms are deliberately thin: every client simulates its own tractor. The server only
 * relays snapshots, arbitrates membership, roles and start time, and collects finishes.
 */
export class Rooms {
  constructor({ config, tracks, onResult = () => {}, onPay = () => null, now = Date.now }) {
    Object.assign(this, { config, tracks, onResult, onPay, now });
    this.rooms = new Map();
  }

  code() {
    let c;
    do c = Array.from({ length: 5 }, () => CODE[crypto.randomInt(CODE.length)]).join(''); while (this.rooms.has(c));
    return c;
  }

  create(p, o = {}) {
    const c = this.config();
    if (this.rooms.size >= c.maxRooms) throw new Error('The server is full. Try again in a minute.');
    const room = {
      code: this.code(), host: p.pid, state: 'lobby', players: [], entities: [], seed: 1, at: 0, finishes: {}, timers: {},
      settings: { mode: 'race', track: this.tracks[0].id, laps: c.laps, bots: c.bots, sky: c.sky, public: false, tuned: true },
    };
    this.apply(room, o);
    this.rooms.set(room.code, room);
    this.add(room, p);
    return room;
  }

  apply(room, o) {
    const s = room.settings;
    if (MODES.includes(o.mode) && s.mode !== o.mode) { s.mode = o.mode; this.reseat(room); }
    if (this.tracks.some(t => t.id === o.track)) s.track = o.track;
    if (o.laps != null) s.laps = Math.round(num(o.laps, 1, 5, 1));
    if (typeof o.bots === 'boolean') s.bots = o.bots;
    if (typeof o.tuned === 'boolean') s.tuned = o.tuned;
    if (SKIES.includes(o.sky)) s.sky = o.sky;
    if (typeof o.public === 'boolean') s.public = o.public;
  }

  reseat(room) {
    for (const p of room.players.splice(0)) { this.defaultSeat(room, p); room.players.push(p); }
  }

  /** Race and free ride: everyone drives. Haul: fill crew 0 with one driver, then riders. */
  defaultSeat(room, p) {
    if (room.settings.mode !== 'haul') {
      const used = new Set(room.players.map(q => q.crew));
      p.crew = 0;
      while (used.has(p.crew)) p.crew++;
      p.role = 'driver';
      return;
    }
    p.crew = 0;
    p.role = room.players.some(q => q.crew === 0 && q.role === 'driver') ? 'rider' : 'driver';
  }

  join(p, code) {
    const room = this.rooms.get(String(code || '').toUpperCase().trim());
    if (!room) throw new Error('No room with that code.');
    if (room === p.room) return room;
    if (room.state !== 'lobby') throw new Error('That race has already started. Wait for the next one.');
    if (room.players.length >= this.config().maxPlayers) throw new Error('That room is full.');
    this.add(room, p);
    return room;
  }

  add(room, p) {
    if (p.room) this.leave(p);
    p.room = room;
    p.gone = false;
    this.defaultSeat(room, p);
    room.players.push(p);
    this.sync(room);
  }

  quick(p) {
    const max = this.config().maxPlayers;
    for (const r of this.rooms.values()) if (r.settings.public && r.state === 'lobby' && r.players.length < max) return this.join(p, r.code);
    return this.create(p, { public: true });
  }

  view(room) {
    return {
      t: 'room', code: room.code, host: room.host, state: room.state, settings: room.settings, max: this.config().maxPlayers,
      players: room.players.map(p => ({ pid: p.pid, name: p.name, look: p.look, crew: p.crew, role: p.role, gone: !!p.gone, g: !!p.sub })),
    };
  }

  send(room, msg, except) {
    const s = JSON.stringify(msg);
    for (const p of room.players) if (p !== except && !p.gone) p.send(s);
  }

  sync(room) { this.send(room, this.view(room)); }

  setSeat(room, p, crew, role) {
    if (room.settings.mode === 'race' || room.state !== 'lobby') return;
    crew = Math.round(num(crew, 0, room.settings.mode === 'free' ? 5 : 2, 0));
    role = role === 'driver' ? 'driver' : 'rider';
    if (role === 'driver') {
      const cur = room.players.find(q => q !== p && q.crew === crew && q.role === 'driver');
      if (cur) throw new Error('That tractor already has a driver.');
    }
    p.crew = crew;
    p.role = role;
    this.sync(room);
  }

  start(room, p) {
    if (room.host !== p.pid || room.state !== 'lobby') return;
    const s = room.settings, cfg = this.config(), ents = [];
    // the AI only knows race tracks, so in the open city the first rider takes an empty driver's seat
    if (s.mode === 'free') for (const q of room.players) if (!room.players.some(o => o.crew === q.crew && o.role === 'driver')) q.role = 'driver';
    for (const c of [...new Set(room.players.map(q => q.crew))].sort()) {
      const crew = room.players.filter(q => q.crew === c), d = crew.find(q => q.role === 'driver'), riders = crew.filter(q => q !== d);
      ents.push({ driver: d?.pid || null, riders: riders.map(r => r.pid), owner: d?.pid || room.host, look: (d || riders[0]).look, up: s.tuned ? (d || riders[0]).up : cleanLevels(), name: d ? d.name : 'AI driver' });
    }
    const want = s.mode === 'free' ? ents.length : s.bots ? (s.mode === 'haul' ? Math.max(3, ents.length) : 6) : ents.length;
    const taken = new Set(ents.map(e => e.name.toLowerCase())), names = BOT_NAMES.filter(n => !taken.has(n.toLowerCase()));
    while (ents.length < want) {
      const i = ents.length;
      ents.push({ driver: null, riders: [], owner: room.host, look: { c: (i + 1) % 8, a: i % 6 }, name: names.shift() || 'AI', bot: true });
    }
    ents.forEach((e, i) => (e.eid = i));
    Object.assign(room, { entities: ents, state: 'loading', seed: crypto.randomInt(1, 1e9), finishes: {}, at: 0 });
    for (const q of room.players) q.loaded = false;
    this.send(room, { t: 'load', entities: ents, seed: room.seed, settings: s, botSkill: cfg.botSkill, cargo: cfg.cargoDifficulty });
    this.sync(room);
    room.timers.load = setTimeout(() => this.go(room), LOAD_TIMEOUT);
    room.timers.load.unref?.();
  }

  loaded(room, p) {
    p.loaded = true;
    if (room.state === 'loading' && room.players.every(q => q.loaded || q.gone)) this.go(room);
  }

  go(room) {
    if (room.state !== 'loading') return;
    clearTimeout(room.timers.load);
    room.state = 'race';
    room.at = this.now() + (room.settings.mode === 'free' ? 0 : COUNTDOWN);
    this.send(room, { t: 'go', at: room.at });
    this.sync(room);
  }

  finish(room, p, m) {
    const e = room.entities[m.eid];
    if (!e || room.state !== 'race' || room.settings.mode === 'free' || e.owner !== p.pid || room.finishes[e.eid]) return;
    const tr = this.tracks.find(t => t.id === room.settings.track), real = this.now() - room.at;
    if (real < (tr.length * room.settings.laps / TOP_SPEED) * 1000) return;
    const ms = Math.round(Math.abs(real - m.ms) < 2500 ? m.ms : real);
    const lost = room.settings.mode === 'haul' ? Math.round(num(m.lost, 0, MAX_CARGO, 0)) : 0;
    const f = (room.finishes[e.eid] = { eid: e.eid, ms, lost, total: ms + lost * LOST_MS });
    this.send(room, { t: 'finish', f });
    if (this.everyoneIn(room)) this.results(room, 2500);
    else if (!room.timers.end && crewed(e)) this.results(room, FINISH_WINDOW);
  }

  /** Free ride: the driver's browser runs the delivery, the server passes it on to the riders of that tractor. */
  shareJob(room, p, m) {
    const e = room.entities.find(q => q.driver === p.pid);
    if (!e || room.state !== 'race' || room.settings.mode !== 'free') return;
    const job = cleanJob(m.job), phase = job && ['pickup', 'drop', 'paying'].includes(m.phase) ? m.phase : null;
    e.job = { t: 'job', job: phase && job, phase, offers: (Array.isArray(m.offers) ? m.offers : []).slice(0, 3).map(cleanJob).filter(Boolean), way: m.way ? place(m.way) : null, level: p.up?.deck || 0 };
    if (!e.job.job) e.deal = null;
    else if (e.deal?.id !== job.id) e.deal = { ...job, at: 0 };
    if (e.deal && phase === 'drop' && !e.deal.at) e.deal.at = this.now();
    this.toCrew(room, e, e.job, p);
  }

  toCrew(room, e, msg, except) {
    const s = JSON.stringify(msg);
    for (const q of room.players) if (q !== except && !q.gone && (e.driver === q.pid || e.riders.includes(q.pid))) q.send(s);
  }

  /** Riders can pick a delivery or a destination; the driver's browser acts on it. */
  ask(room, p, m) {
    const e = room.entities.find(q => q.riders.includes(p.pid)), d = e && room.players.find(q => q.pid === e.driver);
    if (d && !d.gone) d.send(JSON.stringify({ t: 'ask', what: str(m.what, 8), id: typeof m.id === 'number' ? m.id : place(m.id), by: p.name }));
  }

  /** Pays everyone on the tractor the same share. The cargo, distance and start time are the ones seen at pickup. */
  deliver(room, p, m) {
    const e = room.entities.find(q => q.driver === p.pid), D = e?.deal;
    if (!D?.at || D.id !== m.id || room.state !== 'race') return;
    const took = (this.now() - D.at) / 1000;
    if (took < Math.min(60, D.time * 0.28)) { e.deal = null; return p.send(JSON.stringify({ t: 'pay', id: D.id, error: 'That was too quick to be paid.' })); }
    const crew = [e.driver, ...e.riders].map(id => room.players.find(q => q.pid === id)).filter(Boolean);
    const act = { do: 'job', type: D.type, metres: D.metres, kept: Math.round(num(m.kept, 0, MAX_CARGO, 0)), late: Math.max(num(m.late, 0, 3600, 0), took - D.time - 4, 0), level: p.up?.deck || 0, crew: crew.length }, paid = jobPay(act);
    e.deal = null;
    for (const q of crew) {
      const msg = JSON.stringify({ t: 'pay', id: D.id, act, to: D.to, paid, garage: this.onPay(q, act), names: crew.map(o => o.name) });
      if (q.gone) (q.owed ||= []).push(msg); else q.send(msg);
    }
  }

  everyoneIn(room) { return room.settings.mode !== 'free' && room.entities.filter(crewed).every(e => room.finishes[e.eid]); }

  results(room, delay) {
    clearTimeout(room.timers.end);
    room.timers.end = setTimeout(() => {
      room.timers.end = null;
      if (room.state !== 'race') return;
      room.state = 'results';
      const table = room.entities.map(e => room.finishes[e.eid] || { eid: e.eid, ms: null, lost: 0, total: null }).sort((a, b) => (a.total ?? 1e12) - (b.total ?? 1e12));
      this.send(room, { t: 'results', table });
      this.sync(room);
      this.onResult(room, table);
    }, delay);
    room.timers.end.unref?.();
  }

  again(room, p) {
    if (room.host !== p.pid || room.state === 'lobby') return;
    this.clear(room);
    room.state = 'lobby';
    room.entities = [];
    for (const q of [...room.players]) if (q.gone) this.leave(q);
    if (this.rooms.has(room.code)) this.sync(room);
  }

  clear(room) {
    Object.values(room.timers).forEach(clearTimeout);
    room.timers = {};
  }

  /** A dropped phone keeps its seat for a few seconds so it can resume mid-race. */
  disconnect(p) {
    const room = p.room;
    if (!room) return;
    if (room.state === 'lobby') return this.leave(p);
    p.gone = true;
    if (room.host === p.pid) { const h = room.players.find(q => !q.gone); if (h) room.host = h.pid; }
    this.sync(room);
    if (room.state === 'loading' && room.players.some(q => !q.gone) && room.players.every(q => q.loaded || q.gone)) this.go(room);
    p.graceTimer = setTimeout(() => { if (p.gone && p.room === room) this.leave(p); }, GRACE);
    p.graceTimer.unref?.();
  }

  resume(p) {
    clearTimeout(p.graceTimer);
    p.gone = false;
    const r = p.room;
    if (!r) return;
    this.sync(r);
    if (r.state !== 'race') return;
    p.send(JSON.stringify({ t: 'owners', entities: r.entities.map(plain) }));
    const e = r.entities.find(q => q.riders.includes(p.pid));
    if (e?.job) p.send(JSON.stringify(e.job));
    for (const s of p.owed?.splice(0) || []) p.send(s);
  }

  leave(p) {
    const room = p.room;
    if (!room) return;
    clearTimeout(p.graceTimer);
    p.room = null;
    p.gone = false;
    room.players = room.players.filter(q => q !== p);
    if (!room.players.length) return this.close(room);
    if (room.host === p.pid) room.host = (room.players.find(q => !q.gone) || room.players[0]).pid;
    for (const e of room.entities) {
      e.riders = e.riders.filter(r => r !== p.pid);
      if (e.driver === p.pid) {
        e.driver = e.riders.shift() || null;
        const q = room.players.find(x => x.pid === e.driver);
        if (q) q.role = 'driver';
      }
      if (e.owner === p.pid) e.owner = e.driver || room.host;
    }
    if (room.state !== 'lobby') this.send(room, { t: 'owners', entities: room.entities.map(plain) });
    if (room.state === 'race' && this.everyoneIn(room)) this.results(room, 1500);
    this.sync(room);
  }

  close(room, reason) {
    this.clear(room);
    if (reason) this.send(room, { t: 'closed', reason });
    for (const p of room.players) p.room = null;
    room.players = [];
    this.rooms.delete(room.code);
  }

  /** Binary relay. Type 1 = tractor snapshot (owner to all). Type 2 = rider input (rider to owner). */
  relay(p, buf) {
    const room = p.room;
    if (!room || room.state === 'lobby' || buf.length < 3 || buf.length > 128) return;
    const e = room.entities[buf[1]];
    if (!e) return;
    if (buf[0] === 1 && e.owner === p.pid) {
      for (const q of room.players) if (q !== p && !q.gone) q.sendBin(buf);
    } else if (buf[0] === 2) {
      const i = e.riders.indexOf(p.pid);
      if (i < 0) return;
      buf[2] = i;
      const o = room.players.find(q => q.pid === e.owner);
      if (o && !o.gone) o.sendBin(buf);
    }
  }

  handle(p, m) {
    switch (m.t) {
      case 'create': return void this.create(p, m);
      case 'join': return void this.join(p, m.code);
      case 'quick': return void this.quick(p);
      case 'leave': return void this.leave(p);
    }
    const room = p.room;
    if (!room) return;
    switch (m.t) {
      case 'set': if (room.host === p.pid && room.state === 'lobby') { this.apply(room, m); this.sync(room); } break;
      case 'seat': this.setSeat(room, p, m.crew, m.role); break;
      case 'look': if (p.sub) break; p.look = look(m.look); p.up = cleanLevels(m.up); this.sync(room); break;
      case 'start': this.start(room, p); break;
      case 'loaded': this.loaded(room, p); break;
      case 'finish': this.finish(room, p, m); break;
      case 'again': this.again(room, p); break;
      case 'job': this.shareJob(room, p, m); break;
      case 'ask': this.ask(room, p, m); break;
      case 'deliver': this.deliver(room, p, m); break;
      case 'drop': {
        const e = room.entities[m.eid];
        if (e?.owner === p.pid) this.send(room, { t: 'drop', eid: e.eid, i: m.i & 15, x: num(m.x, -1, 1, 0), z: num(m.z, -1, 1, 0) }, p);
        break;
      }
      case 'say': this.send(room, { t: 'say', pid: p.pid, text: str(m.text, 80) }); break;
    }
  }
}
