import { clamp } from './physics.js';

/** All sound is synthesised: a single-cylinder diesel thump loop, tyre roar, hits, horn and a small roneat melody. */
export class Audio {
  constructor() { this.on = true; this.music = true; this.eng = new Map(); }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return; const x = (this.ctx = new C()); this.out = x.createDynamicsCompressor(); this.out.threshold.value = -14; this.master = x.createGain(); this.master.gain.value = this.on ? 0.8 : 0; this.out.connect(this.master).connect(x.destination);
    const n = (this.noise = x.createBuffer(1, x.sampleRate * 2, x.sampleRate)), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // eight firing strokes with slight cycle-to-cycle variation; playbackRate maps to rpm
    const sr = x.sampleRate, per = Math.floor(sr / 9), b = (this.diesel = x.createBuffer(1, per * 8, sr)), o = b.getChannelData(0); let lp = 0, l2 = 0;
    for (let k = 0; k < 8; k++) { const g = 0.85 + Math.random() * 0.3, f = 62 + Math.random() * 6; for (let i = 0; i < per; i++) { const t = i / sr; lp += (Math.random() * 2 - 1 - lp) * 0.32; l2 += (lp - l2) * 0.12; const s = Math.sin(6.283 * f * t * (1 - t * 1.6)) * Math.exp(-t * 34) * 0.95 + lp * Math.exp(-t * 95) * 0.8 + l2 * Math.exp(-t * 26) * 0.7 + Math.sin(6.283 * 1180 * t) * Math.exp(-t * 160) * 0.12 + l2 * 0.09 * (1 + Math.sin(6.283 * 27 * t)); o[k * per + i] += s * g; } }
    const roar = x.createBufferSource(); roar.buffer = n; roar.loop = true; const f = x.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 340; this.roar = x.createGain(); this.roar.gain.value = 0; this.roarF = f; roar.connect(f).connect(this.roar).connect(this.out); roar.start();
    this.beat = x.currentTime + 1; this.step = 0;
  }

  setOn(v) { this.on = v; if (this.master) this.master.gain.setTargetAtTime(v ? 0.8 : 0, this.ctx.currentTime, 0.05); }

  engine(id, rpm, load, dist, pan) {
    if (!this.ctx) return; let e = this.eng.get(id);
    if (!e) { const s = this.ctx.createBufferSource(); s.buffer = this.diesel; s.loop = true; const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; const g = this.ctx.createGain(); g.gain.value = 0; const p = this.ctx.createStereoPanner(); s.connect(f).connect(g).connect(p).connect(this.out); s.start(0, Math.random() * 0.5); this.eng.set(id, (e = { s, f, g, p })); }
    const t = this.ctx.currentTime, k = 1 / (1 + dist * dist * 0.011); e.s.playbackRate.setTargetAtTime(0.75 + rpm * 1.75, t, 0.09); e.f.frequency.setTargetAtTime((700 + load * 2600) * (0.35 + 0.65 * k), t, 0.1); e.g.gain.setTargetAtTime((0.2 + load * 0.2) * k, t, 0.08); e.p.pan.setTargetAtTime(clamp(pan, -0.8, 0.8), t, 0.1);
  }
  stopEngines() { for (const e of this.eng.values()) { e.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1); e.s.stop(this.ctx.currentTime + 0.5); } this.eng.clear(); this.roar?.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1); }
  road(speed, dirt) { if (!this.ctx) return; const t = this.ctx.currentTime; this.roar.gain.setTargetAtTime(Math.min(0.16, speed * 0.0062 * (dirt ? 1.9 : 1)), t, 0.1); this.roarF.frequency.setTargetAtTime(dirt ? 620 : 240 + speed * 14, t, 0.1); }

  tone(f, dur, vol = 0.2, type = 'sine', when = 0, slide = 1) { if (!this.ctx) return; const x = this.ctx, t = x.currentTime + when, o = x.createOscillator(), g = x.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (slide !== 1) o.frequency.exponentialRampToValueAtTime(f * slide, t + dur); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g).connect(this.out); o.start(t); o.stop(t + dur + 0.02); }
  burst(freq, dur, vol, q = 0.8, when = 0) { if (!this.ctx) return; const x = this.ctx, t = x.currentTime + when, s = x.createBufferSource(), f = x.createBiquadFilter(), g = x.createGain(); s.buffer = this.noise; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(f).connect(g).connect(this.out); s.start(t, Math.random()); s.stop(t + dur); }
  hit(f) { const v = clamp(f / 9, 0.06, 0.7); this.burst(240, 0.28, v * 1.3); this.tone(88, 0.22, v * 0.6, 'triangle', 0, 0.5); this.burst(2100, 0.1, v * 0.35, 3); }
  drop() { this.tone(150, 0.3, 0.35, 'triangle', 0, 0.45); this.burst(600, 0.35, 0.35); this.tone(118, 0.22, 0.2, 'triangle', 0.24, 0.5); }
  bump(v) { this.burst(150, 0.13, clamp(v, 0, 0.4), 1.2); }
  count(go) { this.tone(go ? 880 : 440, go ? 0.7 : 0.18, 0.22, 'triangle'); if (go) this.tone(1320, 0.7, 0.1, 'triangle'); }
  pickup() { [659, 880, 1175].forEach((f, i) => this.tone(f, 0.3, 0.13, 'triangle', i * 0.06)); }
  horn(kind = 0) {
    if (kind === 1) { for (const f of [185, 233, 277]) this.tone(f, 0.75, 0.12, 'sawtooth'); return; }
    if (kind === 2) { [587, 587, 784, 659, 587, 440].forEach((f, i) => this.tone(f, 0.16, 0.13, 'square', i * 0.12)); return; }
    this.tone(392, 0.38, 0.14, 'sawtooth'); this.tone(494, 0.38, 0.12, 'sawtooth');
  }
  win() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.roneat(f, i * 0.13, 0.2)); }
  click() { this.tone(1250, 0.05, 0.05, 'triangle'); }
  roneat(f, w, v) { this.tone(f, 0.55, v, 'sine', w); this.tone(f * 3.93, 0.09, v * 0.35, 'sine', w); this.burst(2600, 0.02, v * 0.4, 2, w); }

  /** Sparse pentatonic roneat ek phrases with a low drum; scheduled slightly ahead. */
  tick(level) {
    if (!this.ctx || !this.music || !this.on) return; const x = this.ctx, S = [294, 330, 392, 440, 523, 587, 659, 784], bar = 0.24; while (this.beat < x.currentTime + 0.3) { const w = Math.max(0, this.beat - x.currentTime), i = this.step++, ph = Math.floor(i / 32) % 4; this.mel = clamp((this.mel ?? 3) + Math.round((Math.random() - 0.5) * 3.4), 0, 7); if (level > 0.05) { if (i % 2 === 0 || Math.random() < 0.45) this.roneat(S[this.mel] * (ph === 3 ? 1 : 1), w, 0.045 * level); if (i % 8 === 0) this.tone(74, 0.34, 0.16 * level, 'sine', w, 0.7); if (i % 8 === 5) this.burst(420, 0.07, 0.07 * level, 2, w); if (i % 16 === 12) this.tone(110, 0.2, 0.1 * level, 'sine', w, 0.75); if (i % 32 === 0) this.tone(147, 1.7, 0.045 * level, 'triangle', w); } this.beat += bar; }
  }
}
