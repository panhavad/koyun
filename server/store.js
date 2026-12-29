import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { cleanGarage } from '../shared/economy.js';

const DEFAULTS = {
  googleEnabled: false,
  googleClientId: '',
  adminEmails: [],
  allowGuests: true,
  requireInstall: true,
  maxPlayers: 6,
  maxRooms: 60,
  laps: 1,
  bots: true,
  botSkill: 0.92,
  cargoDifficulty: 1,
  sky: 'golden',
  announcement: '',
};

export const SKIES = ['golden', 'midday', 'monsoon'];
export const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, n);
export const num = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d);

export function cleanConfig(input, base = DEFAULTS) {
  const c = { ...base, ...input };
  const emails = Array.isArray(c.adminEmails) ? c.adminEmails : String(c.adminEmails || '').split(/[\s,;]+/);
  return {
    googleEnabled: !!c.googleEnabled,
    googleClientId: str(c.googleClientId, 200),
    adminEmails: [...new Set(emails.map(e => str(e, 200).toLowerCase()).filter(e => /^[^@\s]+@[^@\s]+$/.test(e)))].slice(0, 50),
    allowGuests: !!c.allowGuests,
    requireInstall: !!c.requireInstall,
    maxPlayers: Math.round(num(c.maxPlayers, 2, 6, 6)),
    maxRooms: Math.round(num(c.maxRooms, 1, 500, 60)),
    laps: Math.round(num(c.laps, 1, 5, 1)),
    bots: !!c.bots,
    botSkill: num(c.botSkill, 0.6, 1.05, 0.92),
    cargoDifficulty: num(c.cargoDifficulty, 0.5, 2, 1),
    sky: SKIES.includes(c.sky) ? c.sky : 'golden',
    announcement: str(c.announcement, 160),
  };
}

export class Store {
  constructor(dir) {
    this.file = path.join(dir, 'koyun.json');
    fs.mkdirSync(dir, { recursive: true });
    const d = fs.existsSync(this.file) ? JSON.parse(fs.readFileSync(this.file, 'utf8')) : {};
    this.data = {
      secret: d.secret || crypto.randomBytes(32).toString('hex'),
      admin: d.admin || null,
      config: cleanConfig(d.config || {}),
      scores: d.scores || {},
      users: d.users || {},
      googleSecret: d.googleSecret || '',
    };
    this.save(true);
  }

  get config() { return this.data.config; }
  /** Kept outside config so no config response can ever include it. */
  get googleSecret() { return this.data.googleSecret; }
  get googleReady() { const c = this.config; return !!(c.googleEnabled && c.googleClientId && this.googleSecret); }

  save(now = false) {
    clearTimeout(this.timer);
    const write = () => {
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data), { mode: 0o600 });
      fs.renameSync(tmp, this.file);
    };
    if (now) write(); else this.timer = setTimeout(write, 400);
  }

  /** A blank secret means "keep the saved one". */
  setConfig(patch) {
    const secret = str(patch.googleClientSecret, 200);
    if (secret) this.data.googleSecret = secret;
    this.data.config = cleanConfig(patch, this.data.config);
    this.save(true);
    return this.config;
  }

  setAdminPassword(pw) {
    const salt = crypto.randomBytes(16);
    this.data.admin = { salt: salt.toString('hex'), hash: crypto.scryptSync(pw, salt, 32).toString('hex'), v: crypto.randomBytes(4).toString('hex') };
    this.save(true);
  }

  checkAdminPassword(pw) {
    const a = this.data.admin;
    if (!a || typeof pw !== 'string' || pw.length > 200) return false;
    return crypto.timingSafeEqual(crypto.scryptSync(pw, Buffer.from(a.salt, 'hex'), 32), Buffer.from(a.hash, 'hex'));
  }

  sign(payload) {
    const b = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return b + '.' + crypto.createHmac('sha256', this.data.secret).update(b).digest('base64url');
  }

  verify(token) {
    const [b, m] = String(token || '').split('.');
    if (!b || !m) return null;
    const want = crypto.createHmac('sha256', this.data.secret).update(b).digest(), got = Buffer.from(m, 'base64url');
    if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
    try {
      const p = JSON.parse(Buffer.from(b, 'base64url'));
      return p.exp > Date.now() ? p : null;
    } catch { return null; }
  }

  touchUser(sub, info) {
    this.data.users[sub] = { races: 0, wins: 0, ...this.data.users[sub], ...info, seen: Date.now() };
    this.save();
  }

  /** A player's garage. The first visit may bring progress earned as a guest on the same device. */
  garage(sub, seed) {
    const u = this.data.users[sub]; if (!u) return null;
    if (!u.garage) { const g = cleanGarage(seed); g.money = Math.min(g.money, 2000000); u.garage = g; this.save(); }
    return u.garage;
  }

  addScore(board, entry) {
    const list = (this.data.scores[board] ||= []);
    const same = list.findIndex(e => e.key === entry.key);
    if (same >= 0) {
      if (list[same].ms <= entry.ms) return;
      list.splice(same, 1);
    }
    list.push(entry);
    list.sort((a, b) => a.ms - b.ms);
    list.length = Math.min(list.length, 50);
    this.save();
  }

  board(board) {
    return (this.data.scores[board] || []).slice(0, 20).map(({ name, ms, lost, at, g }) => ({ name, ms, lost, at, g }));
  }
}
