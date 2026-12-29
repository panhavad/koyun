import { lerp, wrapA, clamp } from './physics.js';

const SNAP = 1, INPUT = 2, SIZE = 76, DELAY = 110;

/** WebSocket client: JSON for lobby traffic, binary for 15 Hz snapshots. Resumes its seat after a drop. */
export class Net extends EventTarget {
  constructor() { super(); this.offset = 0; this.rtt = 80; this.best = 1e9; this.buf = new Map(); this.inputs = new Map(); this.room = null; this.pid = null; }
  emit(t, d) { this.dispatchEvent(new CustomEvent(t, { detail: d })); }
  now() { return Date.now() + this.offset; }

  connect(profile) {
    this.profile = profile; if (this.ws && this.ws.readyState < 2) return this.ready; this.want = true;
    this.ready = new Promise((ok, no) => {
      const ws = (this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`)); ws.binaryType = 'arraybuffer';
      ws.onopen = () => { let k = null; try { k = sessionStorage.getItem('koyun-seat'); } catch { /* storage blocked */ } ws.send(JSON.stringify({ t: 'hello', ...this.profile, token: k })); this.best = 1e9; this.ping(); clearInterval(this.pi); this.pi = setInterval(() => this.ping(), 2500); };
      ws.onmessage = e => { if (typeof e.data !== 'string') return this.binary(e.data); const m = JSON.parse(e.data); if (m.t === 'pong') { const r = Date.now() - m.c; this.rtt = r; if (r <= this.best + 4) { this.best = Math.min(this.best, r); this.offset = m.s - (m.c + r / 2); } return; } if (m.t === 'welcome') { this.pid = m.pid; try { sessionStorage.setItem('koyun-seat', m.token); } catch { /* storage blocked */ } if (this.room && !m.inRoom) { this.room = null; this.emit('closed', { reason: 'You were away too long and lost your seat.' }); } this.tries = 0; ok(this); } if (m.t === 'room') this.room = m; if (m.t === 'closed') this.room = null; if (m.t === 'err') { no(new Error(m.msg)); } this.emit(m.t, m); };
      ws.onclose = () => { clearInterval(this.pi); no(new Error('Could not reach the server.')); if (this.ws !== ws) return; if (this.want && this.room && (this.tries = (this.tries || 0) + 1) < 9) { this.emit('offline'); setTimeout(() => this.connect(this.profile).then(() => this.emit('online'), () => {}), 500 * this.tries); } else if (this.room) { this.room = null; this.emit('closed', { reason: 'Connection lost.' }); } };
    }); this.ready.catch(() => {}); return this.ready;
  }
  ping() { this.send({ t: 'ping', c: Date.now() }); }
  send(m) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  leave() { this.send({ t: 'leave' }); this.room = null; this.want = false; this.buf.clear(); this.inputs.clear(); const w = this.ws; this.ws = null; try { sessionStorage.removeItem('koyun-seat'); } catch { /* storage blocked */ } setTimeout(() => w?.close(), 100); }

  snapshot(eid, t, riders) {
    if (this.ws?.readyState !== 1) return; const b = new ArrayBuffer(SIZE), v = new DataView(b), f = [t.x, t.z, t.th, t.tt, t.v, t.vl, t.steer, t.phi, t.dist, t.load.x, t.load.z, t.y, t.boost]; v.setUint8(0, SNAP); v.setUint8(1, eid); v.setUint8(2, (t.input.gas > 0 ? 1 : 0) | (t.input.brake > 0 ? 2 : 0) | (t.boosting ? 4 : 0) | (t.horning ? 8 : 0)); v.setFloat64(4, this.now()); f.forEach((x, i) => v.setFloat32(12 + i * 4, x)); v.setUint16(64, t.load.mask); riders.slice(0, 5).forEach((r, i) => { v.setInt8(66 + i * 2, Math.round(clamp(r.x, -1, 1) * 63) * 2 + (r.hold ? 1 : 0)); v.setInt8(67 + i * 2, Math.round(clamp(r.z, -1, 1) * 127)); }); this.ws.send(b);
  }
  lean(eid, x, z, hold) { if (this.ws?.readyState !== 1) return; const b = new Int8Array([INPUT, eid, 0, Math.round(x * 127), Math.round(z * 127), hold ? 1 : 0]); this.ws.send(b); }

  binary(b) {
    const v = new DataView(b), eid = v.getUint8(1); if (v.getUint8(0) === INPUT) { this.inputs.set(eid + ':' + v.getUint8(2), { x: v.getInt8(3) / 127, z: v.getInt8(4) / 127, hold: v.getInt8(5) === 1, at: performance.now() }); return; } if (b.byteLength < SIZE) return;
    const F = i => v.getFloat32(12 + i * 4), s = { t: v.getFloat64(4), fl: v.getUint8(2), x: F(0), z: F(1), th: F(2), tt: F(3), v: F(4), vl: F(5), steer: F(6), phi: F(7), dist: F(8), lx: F(9), lz: F(10), y: F(11), boost: F(12), mask: v.getUint16(64), riders: [0, 1, 2, 3, 4].map(i => { const a = v.getInt8(66 + i * 2); return { x: (a >> 1) / 63, hold: (a & 1) === 1, z: v.getInt8(67 + i * 2) / 127 }; }) };
    let l = this.buf.get(eid); if (!l) this.buf.set(eid, (l = [])); if (l.length && s.t <= l.at(-1).t) return; l.push(s); if (l.length > 24) l.shift();
  }

  /** Interpolated remote state, extrapolating at most 250 ms along the heading. */
  sample(eid) {
    const l = this.buf.get(eid); if (!l?.length) return null; const t = this.now() - DELAY - Math.min(120, this.rtt * 0.5); let i = l.length - 1; while (i > 0 && l[i].t > t) i--; const a = l[i], b = l[i + 1]; if (!b) { const d = clamp((t - a.t) / 1000, 0, 0.25); return { ...a, x: a.x + Math.sin(a.th) * a.v * d, z: a.z + Math.cos(a.th) * a.v * d, stale: t - a.t > 1500 }; } const f = clamp((t - a.t) / (b.t - a.t), 0, 1), o = { ...b }; if (Math.hypot(b.x - a.x, b.z - a.z) > 15) return o; for (const k of ['x', 'z', 'v', 'vl', 'steer', 'dist', 'lx', 'lz', 'y', 'boost']) o[k] = lerp(a[k], b[k], f); for (const k of ['th', 'tt', 'phi']) o[k] = a[k] + wrapA(b[k] - a[k]) * f; return o;
  }
}
