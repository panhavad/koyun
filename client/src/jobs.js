import * as THREE from 'three';
import { CARGO_TYPES, jobPay, jobTime, TOTAL_CARGO, riel } from '../../shared/economy.js';
import { pathLength } from './city.js';
import { rng } from './physics.js';

const REACH = 11; // metres from the marker that count as "there"

/** Tall light column plus a ring on the road, so the next stop can be seen from streets away. */
class Beacon {
  constructor(scene) {
    this.u = { c: { value: new THREE.Color(1, 0.6, 0.1) }, t: { value: 0 } };
    const mat = (fs, o) => new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, vertexShader: 'varying vec2 u; void main(){ u=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'uniform vec3 c; uniform float t; varying vec2 u; ' + fs, ...o });
    this.o = new THREE.Group();
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.9, 46, 20, 1, true).translate(0, 23, 0), mat('void main(){ float a=pow(1.-u.y,1.6)*.42*(.82+.18*sin(u.y*30.-t*3.)); gl_FragColor=vec4(c*1.7,a); }'));
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).scale(18, 1, 18).translate(0, 0.09, 0), mat('void main(){ vec2 p=u*2.-1.; float r=length(p),a=smoothstep(.93,.96,r)*smoothstep(1.,.97,r)+.35*smoothstep(.5,.9,r)*step(r,.95)*(.6+.4*sin(r*24.-t*5.)); gl_FragColor=vec4(c*1.5,a*.8); }', { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -20 }));
    for (const m of [beam, ring]) { m.renderOrder = 8; m.frustumCulled = false; this.o.add(m); } this.o.visible = false; scene.add(this.o);
  }
  show(p, hex) { this.o.visible = !!p; if (p) { this.o.position.set(p.x, 0, p.z); this.u.c.value.set(hex); this.o.updateMatrixWorld(true); } }
}

/**
 * Deliveries, sightseeing rewards and GPS for the free ride. On a shared tractor the driver's browser runs the
 * delivery and shares every change; riders show the same job, route and clock, and send their choices to the driver.
 */
export class Jobs {
  constructor(game, garage) { this.game = game; this.garage = garage; this.beacon = new Beacon(game.scene); this.stop(); }
  stop() { this.on = false; this.job = null; this.phase = null; this.offers = []; this.path = null; this.way = null; this.beacon.show(null); }

  start(seed) { this.stop(); this.on = true; this.R = rng(seed || Date.now()); this.C = this.game.track; this.hold = 0; this.re = 0; this.look = 0; this.beat = 0; this.stage = null; this.rank = 0; if (this.lead) this.refresh(); }
  place(id) { return this.C.places.find(p => p.id === id); }

  get lead() { return this.game.role === 'driver'; }
  get crew() { return 1 + this.game.mine.def.riders.length; }
  /** Your own share. With a crew the money is split equally. */
  pay(o, kept = TOTAL_CARGO, late = 0) { return jobPay({ metres: o.metres, type: o.type, kept, late, level: this.lead ? this.garage.g.up.deck : this.rank, crew: this.crew }); }
  /** Ropes hold the load well for a lone driver. With riders aboard it is tied loosely: steadying it is their work. */
  rope() { const G = this.game, L = G.mine.t.load; L.k = CARGO_TYPES[this.job.type].wobble * (G.cfg.cargo || 1); L.tie = (this.crew > 1 ? 0 : 0.56) + 0.07 * this.garage.g.up.straps; }

  share() { if (!this.on || !this.lead || this.crew < 2) return; this.beat = 2; const { job, phase, offers, way } = this; this.game.net.send({ t: 'job', job, phase, offers, way }); }
  /** Rider: follow the driver's delivery. */
  take(m) {
    if (!this.on || this.lead) return; const o = m.job, was = this.stage, first = was === null, same = this.job && o && this.job.id === o.id && Math.abs(this.job.left - o.left) < 1.5, news = first || m.offers.map(q => q.id).join() !== this.offers.map(q => q.id).join();
    this.stage = o ? o.id + (m.phase === 'pickup' ? 'a' : 'b') : m.way ? 'w' + m.way : ''; this.offers = m.offers; this.rank = m.level; this.phase = m.phase; this.way = m.way; this.job = o && { ...o, left: same ? this.job.left : o.left };
    if (this.stage !== was) { const p = o ? this.place(m.phase === 'pickup' ? o.from : o.to) : m.way && this.place(m.way); this.aim(p || null, !o ? '#63c58a' : m.phase === 'pickup' ? '#4fa8e8' : '#f0a02a'); if (p) this.game.ui.toast(!o ? 'Heading to ' + p.name : m.phase === 'pickup' ? `${CARGO_TYPES[o.type].name}: pick up at ${p.name}` : `${CARGO_TYPES[o.type].name} loaded. Hold it steady!`, 2600); if (o) this.game.audio.pickup(); }
    this.game.ui.crewJobs(first, news);
  }
  /** Driver: a rider picked something. */
  asked(m) {
    if (!this.on || !this.lead || this.job) return; if (m.what === 'more') { this.refresh(); this.game.ui.crewJobs(false, true); } else if (m.what === 'way') { const p = this.place(m.id); this.waypoint(p ? p.id : null); if (p) this.game.ui.toast(`${m.by}: go to ${p.name}`, 2600); }
    else if (m.what === 'pick') { const i = this.offers.findIndex(o => o.id === m.id); if (i < 0) return; this.accept(i); this.game.ui.toast(`${m.by} picked a job. Go to ${this.target.name}`, 2600); this.game.ui.crewJobs(false, true); }
  }
  /** The crew changed mid-ride. Whoever drives now carries on with the same delivery. */
  recrew(promoted) { if (!this.on || !this.lead) return; if (promoted) { if (this.phase === 'paying') this.phase = 'drop'; if (!this.offers.length) this.refresh(); } if (this.phase === 'drop') this.rope(); this.share(); }

  /** Three offers: something close, something longer, something well paid. */
  refresh() {
    if (!this.lead) return this.game.net.send({ t: 'ask', what: 'more' });
    const t = this.game.mine.t, types = Object.keys(CARGO_TYPES), out = [], near = id => { const p = this.place(id); return Math.hypot(p.x - t.x, p.z - t.z); };
    for (let n = 0; n < 40 && out.length < 3; n++) {
      const want = out.length, type = types[Math.floor(this.R() * types.length)], from = [...CARGO_TYPES[type].from].sort((a, b) => near(a) - near(b))[want === 2 ? Math.floor(this.R() * 3) : 0], to = this.C.places[Math.floor(this.R() * this.C.places.length)].id; if (to === from || out.some(o => o.type === type || (o.from === from && o.to === to))) continue;
      const A = this.place(from), B = this.place(to), m = pathLength(this.C.route(A.x, A.z, B.x, B.z)); if (m < 450 || (want === 0 && m > 1300) || (want === 1 && m < 900)) continue;
      out.push({ id: 1 + Math.floor(Math.random() * 9e8), type, from, to, metres: Math.round(m), time: jobTime(m, type), away: Math.round(near(from)) });
    }
    this.offers = out; this.share();
  }

  accept(i) { const o = this.offers[i]; if (!o) return; if (!this.lead) return this.game.net.send({ t: 'ask', what: 'pick', id: o.id }); this.job = { ...o, left: o.time }; this.phase = 'pickup'; this.way = null; this.aim(this.place(o.from), '#4fa8e8'); this.game.ui.toast('Go to ' + this.target.name); this.share(); }
  cancel() { if (!this.job || !this.lead) return; this.job = null; this.phase = null; this.game.mine.t.load.fill(false); this.aim(null); this.refresh(); }
  waypoint(id) { if (this.job) return; if (!this.lead) return this.game.net.send({ t: 'ask', what: 'way', id }); this.way = id; this.aim(id ? this.place(id) : null, '#63c58a'); this.share(); }
  aim(p, col) { this.target = p; this.beacon.show(p, col); this.path = null; this.re = 0; this.hold = 0; }

  update(dt) {
    if (!this.on) return; const G = this.game, t = G.mine.t; this.beacon.u.t.value += dt; if ((this.look -= dt) < 0) { this.look = 0.4; this.sights(t); }
    if (this.phase === 'drop') this.job.left -= dt;
    if ((this.beat -= dt) < 0) this.share();
    if (this.phase === 'paying') { if ((this.wait += dt) > 14) this.paid({ error: 'No answer from the server. That delivery was not paid.' }); else if (this.wait > this.next) { this.next += 2.5; this.game.net.send({ t: 'deliver', ...this.bill }); } return; }
    if (!this.target) return; const d = (this.away = Math.hypot(this.target.x - t.x, this.target.z - t.z));
    if ((this.re -= dt) < 0) { this.re = 0.8; if (!this.path || this.off(t) > 22) this.path = this.C.route(t.x, t.z, this.target.x, this.target.z); this.trim(t); this.road = Math.max(d, pathLength([[t.x, t.z], ...this.path.slice(1)])); }
    if (this.way && d < 25) { if (this.lead) { G.ui.toast(this.target.name); this.waypoint(null); } return; }
    if (!this.job) return; this.hint = ''; if (d > REACH) { this.hold = 0; return; } if (Math.abs(t.v) > 2.6) { this.hint = 'Slow down and stop'; return; }
    this.hint = this.phase === 'pickup' ? 'Loading' : 'Unloading'; if (!this.lead || (this.hold += dt) < 1.3) return; this.hold = 0; this.hint = '';
    if (this.phase === 'pickup') { const o = this.job; o.left = o.time; this.phase = 'drop'; t.load.fill(true); this.rope(); this.aim(this.place(o.to), '#f0a02a'); this.share(); G.audio.pickup(); G.ui.toast(`${CARGO_TYPES[o.type].name} loaded. Deliver to ${this.target.name}`); } else this.deliver();
  }

  async deliver() {
    const G = this.game, o = this.job, kept = G.mine.t.load.count, late = Math.max(0, -o.left), full = this.pay(o);
    if (this.crew > 1) { this.bill = { id: o.id, kept, late }; this.wait = 0; this.next = 0; this.phase = 'paying'; this.share(); return; }
    this.job = null; this.phase = null; this.aim(null); G.mine.t.load.fill(false); G.audio.win();
    const r = await this.garage.do({ do: 'job', type: o.type, metres: o.metres, kept, late }); G.ui.paid({ paid: r.paid || 0, error: r.error, kept, late, name: CARGO_TYPES[o.type].name, to: this.place(o.to).name, full }); this.refresh();
  }

  /** Crew pay from the server: the same amount for everyone aboard. */
  async paid(m) {
    const G = this.game; if (!this.on) return; if (m.garage) this.garage.take(m.garage); else if (m.act) await this.garage.do(m.act);
    if (this.lead) { this.job = null; this.phase = null; this.aim(null); G.mine.t.load.fill(false); this.refresh(); }
    if (m.error) return G.ui.note(m.error); G.audio.win(); G.ui.paid({ paid: m.paid, kept: m.act.kept, late: m.act.late, name: CARGO_TYPES[m.act.type].name, to: this.place(m.to)?.name, names: m.names });
  }

  sights(t) { for (const p of this.C.places) if (p.sight && !this.garage.g.sights.includes(p.id) && Math.hypot(p.x - t.x, p.z - t.z) < 38) { this.garage.do({ do: 'sight', id: p.id }).then(r => r.paid && this.game.ui.toast(`${p.name} discovered. +${riel(r.paid)}`, 2600)); this.game.audio.pickup(); return; } }

  off(t) { let b = 1e9; const p = this.path; for (let i = 1; i < Math.min(p.length, 8); i++) { const [ax, az] = p[i - 1], [bx, bz] = p[i], dx = bx - ax, dz = bz - az, k = Math.max(0, Math.min(1, ((t.x - ax) * dx + (t.z - az) * dz) / (dx * dx + dz * dz || 1))); b = Math.min(b, Math.hypot(ax + dx * k - t.x, az + dz * k - t.z)); } return b; }
  trim(t) { const p = this.path; while (p.length > 2 && Math.hypot(p[1][0] - t.x, p[1][1] - t.z) < 16) p.shift(); }

  /** Next turn relative to the tractor: 'left', 'right', 'back' or 'ahead'. */
  turn(t) { const p = this.path; if (!p || p.length < 2) return 'ahead'; const k = p.length > 2 && Math.hypot(p[1][0] - t.x, p[1][1] - t.z) < 45 ? 2 : 1, a = k === 2 ? p[1] : [t.x, t.z], b = p[k], w = Math.atan2(b[0] - a[0], b[1] - a[1]) - t.tt, e = Math.atan2(Math.sin(w), Math.cos(w)); return Math.abs(e) > 2.3 ? 'back' : e > 0.5 ? 'left' : e < -0.5 ? 'right' : 'ahead'; }
}
