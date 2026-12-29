import * as THREE from 'three';
import { Tractor, Bot, AutoRider, Grip, settle, overlap, clamp, damp, lerp, wrapA, TRAIL, CARGO, LOST_MS } from './physics.js';
import { M4 } from './models.js';
import { Traffic } from './city.js';
import { Jobs } from './jobs.js';
import { tuning, cleanLook } from '../../shared/economy.js';
import { U } from './engine.js';

const UP = new THREE.Vector3(0, 1, 0), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _m = new THREE.Matrix4();

/** Soft lit sprites for dust, diesel smoke and splashes. Keeps destination alpha so wet-road reflections survive. */
class Particles {
  constructor(scene, max) {
    this.max = max; this.n = 0; this.l = Array.from({ length: max }, () => ({ life: 0 })); this.pos = new Float32Array(max * 3); this.dat = new Float32Array(max * 2); this.col = new Float32Array(max * 3); const g = (this.g = new THREE.BufferGeometry()); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('d', new THREE.BufferAttribute(this.dat, 2)); g.setAttribute('c', new THREE.BufferAttribute(this.col, 3)); this.uH = { value: 700 };
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, uniforms: { uH: this.uH, uNoise: U.uNoise }, vertexShader: 'attribute vec2 d; attribute vec3 c; uniform float uH; varying vec3 vC; varying float vA,vS; void main(){ vec4 p=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*p; gl_PointSize=min(d.x*uH/max(.5,-p.z),380.); vC=c; vA=d.y*smoothstep(1.2,4.,-p.z); vS=position.x*3.1+position.z; }', fragmentShader: 'uniform sampler2D uNoise; varying vec3 vC; varying float vA,vS; void main(){ vec2 p=gl_PointCoord*2.-1.; float r=dot(p,p); if(r>1.)discard; float n=texture2D(uNoise,gl_PointCoord*.35+vS*.07).r; float a=vA*pow(1.-r,1.5)*smoothstep(.12,.62,n+.22*(1.-r)); gl_FragColor=vec4(vC*(.8+.35*(-p.y)),a); }' });
    this.o = new THREE.Points(g, m); this.o.frustumCulled = false; this.o.renderOrder = 9; scene.add(this.o);
  }
  add(x, y, z, vx, vy, vz, size, grow, life, a, r, g, b) { const p = this.l[this.n]; this.n = (this.n + 1) % this.max; Object.assign(p, { x, y, z, vx, vy, vz, size, grow, life, t: life, a, r, g, b }); }
  update(dt) { let i = 0; for (const p of this.l) { if (p.life <= 0) continue; p.life -= dt; const k = Math.exp(-1.6 * dt); p.vx *= k; p.vz *= k; p.vy *= k; p.x += p.vx * dt; p.y = Math.max(0.05, p.y + p.vy * dt); p.z += p.vz * dt; p.size += p.grow * dt; const f = p.life / p.t; this.pos.set([p.x, p.y, p.z], i * 3); this.dat[i * 2] = p.size; this.dat[i * 2 + 1] = p.a * Math.min(1, (1 - f) * 7) * f; this.col.set([p.r, p.g, p.b], i * 3); i++; } this.g.setDrawRange(0, i); for (const k of ['position', 'd', 'c']) this.g.attributes[k].needsUpdate = true; this.o.visible = i > 0; }
  clear() { for (const p of this.l) p.life = 0; }
}

export class Game {
  constructor(ctx) { Object.assign(this, ctx); this.scene = this.engine.scene; this.fx = new Particles(this.scene, 260); this.ents = []; this.debris = []; this.cam = { p: new THREE.Vector3(), t: new THREE.Vector3(), yaw: 0, mode: 0, shake: 0, fov: 58 }; this.time = 0; this.state = 'idle'; this.hat = () => this.models.part(this.world.kit.hat, this.models.paint); this.jobs = new Jobs(this, this.garage); }

  async load(cfg, progress) {
    this.clear(); this.cfg = cfg; this.free = cfg.settings.mode === 'free'; const def = this.free ? { id: 'free' } : this.world.map.tracks.find(t => t.id === cfg.settings.track); await this.engine.setSky(cfg.settings.sky); const T = (this.track = await this.world.build(def, progress)); T.populate?.(cfg.seed); this.world.dress(T);
    if (this.crowdFor !== this.world.key) { this.crowdFor = this.world.key; if (this.free) this.people.folk(T, this.world, this.engine.q.crowd); else this.world.group.add(this.people.crowd(T, this.world, this.engine.q.crowd)); }
    if (this.free) this.cars(T); else this.traffic = null;
    this.haul = cfg.settings.mode !== 'race'; this.laps = cfg.settings.laps; cfg.entities.forEach((e, i) => this.addEntity(e, i)); this.mine = this.ents.find(e => e.def.driver === cfg.me || e.def.riders.includes(cfg.me)) || this.ents[0]; this.role = this.mine.def.driver === cfg.me ? 'driver' : 'rider'; this.at = Infinity; this.state = 'ready'; this.jobs.stop(); this.grip = new Grip(); this.fin = {}; this.last = 9; this.camSnap = true; this.pose(0.016); this.track_(); return this;
  }
  /** Tells the motion blur which parts move on their own. */
  track_() { this.engine.movers = this.ents.slice(0, 6).flatMap(e => [{ o: e.m.head, y: 0.8, z: 0.1 }, { o: e.m.trailer, y: 1, z: -3.1 }]); }

  addEntity(def, i) {
    def.look = cleanLook(def.look); const t = new Tractor(this.track, this.cfg.settings.mode, this.cfg.cargo, tuning(def.up)); if (this.free) this.spawn(t, i); else { t.grid(i); this.track.locate(t.x, t.z, t.loc.i, t.loc); const ax = t.axle(); t.aloc = this.track.locate(ax.x, ax.z, t.loc.i, {}); } const m = this.models.tractor(def.look, this.haul), e = { def, t, m, i, riders: [], autos: [], acc: 0, spin: 0, spin2: 0, prev: 0 }; this.scene.add(m.root);
    e.lo = this.engine.q.detail < 1 && def.driver !== this.cfg.me && !def.riders.includes(this.cfg.me); e.driver = this.people.spawn(def.look.a, [0, 1, 3].includes(def.look.a) ? this.hat : null, e.lo); m.deck.add(e.driver.root); e.own = def.owner === this.cfg.me; e.bot = new Bot(t, clamp(this.cfg.botSkill + (((i * 37) % 7) - 3) * 0.018, 0.55, 1.05), this.cfg.seed + i * 17); this.staff(e); this.collect(e); this.ents.push(e); return e;
  }

  /** (Re)builds riders after the crew changes. Haul tractors without human riders get an AI helper. */
  staff(e) {
    for (const r of e.riders) r.root.removeFromParent(); e.riders = []; e.autos = []; if (this.free && !e.def.riders.length) { e.t.riders = []; return; } if (!this.haul) { if (e.i % 2 === 0 && this.engine.q.detail > 0.5) { const p = this.people.spawn(e.def.look.a + 2, null, e.lo); p.pass = true; e.m.deck.add(p.root); e.riders = [p]; } return; }
    const n = Math.max(1, e.def.riders.length); for (let k = 0; k < n; k++) { const p = this.people.spawn(e.def.look.a + 1 + k, k % 2 ? this.hat : null, e.lo); e.m.deck.add(p.root); e.riders.push(p); } if (!e.def.riders.length) e.autos = [new AutoRider(e.def.driver ? 0.74 : 0.62 + this.cfg.botSkill * 0.2, this.cfg.seed + e.i)]; e.t.riders = [];
  }

  collect(e) { const l = []; (e.m?.root || e.o).traverse(o => o.userData.pool !== undefined && l.push(o)); e.parts = l; }

  /** Copies every visible placeholder into its shared instanced mesh. */
  sync() {
    const P = this.models.pools || []; for (const p of P) { p.count = 0; if (!p.parent) { this.scene.add(p); p.updateMatrixWorld(true); } }
    const put = (l, far) => { for (const o of l) { if (!o.visible || !o.parent.visible) continue; const p = P[far && o.userData.far !== undefined ? o.userData.far : o.userData.pool]; if (p && p.count < 160) p.setMatrixAt(p.count++, o.matrixWorld); } };
    for (const e of this.ents) if (e.m.root.visible) put(e.parts, e.away > 26);
    for (const d of this.debris) { d.o.updateMatrixWorld(true); put(d.parts); }
    for (const p of P) { p.visible = p.count > 0; p.instanceMatrix.needsUpdate = true; }
  }

  /** Everyone starts in a loose line on the quay, facing along the street. */
  spawn(t, i) { const C = this.track, p = C.places.find(q => q.id === 'quay'), th = p.th; t.load.fill(false); for (let k = 0; k < 12; k++) { const d = -(i + k) * 9, l = C.locate(p.x + Math.sin(th) * d, p.z + Math.cos(th) * d, -1, {}), a = Math.cos(l.th - th) > 0 ? l.th : l.th + Math.PI, x = l.x - Math.cos(a) * l.hw * 0.45, z = l.z + Math.sin(a) * l.hw * 0.45; if (C.push(x, z, 1.2) && k < 11) continue; t.put(x, z, a); if (this.free1(t) || k === 11) return; } }
  /** No other tractor or parked vehicle here. */
  free1(t) { const H = t.hull(), o = {}; return !this.ents.some(e => e.t !== t && e.t.hull().some(b => H.some(a => overlap(a, b, o)))) && !(this.free && [...this.track.near(t.x, t.z)].some(b => H.some(a => overlap(a, b, o)))); }

  cars(T) {
    const n = Math.round(16 * Math.max(0.5, this.engine.q.detail)); this.traffic = new Traffic(T, n, this.cfg.seed); const W = this.world, mk = (g, m, cap) => { const o = new THREE.InstancedMesh(g, m, cap); o.count = 0; o.frustumCulled = false; o.castShadow = o.receiveShadow = true; o.userData.keep = true; W.group.add(o); return o; };
    this.carMesh = [mk(W.kit.motoB, W.mat.kit, n), mk(W.kit.remork, W.mat.kit, n), ...this.people.riders().map(r => mk(r.geo, r.mat, n))];
  }
  drawCars() { const M = this.carMesh; for (const m of M) m.count = 0; const put = (m, q, dz = 0) => m.setMatrixAt(m.count++, M4(q.x + Math.sin(q.th) * dz, 0.03, q.z + Math.cos(q.th) * dz, 0, q.th)); for (const q of this.traffic.l) { if (!q.on) continue; put(M[q.kind], q); put(M[2 + (q.i % 4)], q, q.kind ? 1.75 : 0); } for (const m of M) { m.visible = m.count > 0; m.instanceMatrix.needsUpdate = true; } }

  begin(at) { this.at = at; this.state = 'race'; this.net.buf.clear(); if (this.free) { this.last = -1; this.jobs.start(this.cfg.seed + this.mine.i); this.ui.freeStart?.(); } }

  owners(list) { const was = this.role; for (const d of list) { const e = this.ents[d.eid]; if (!e) continue; const crew = e.def.riders.join() !== d.riders.join(); e.def = { ...e.def, ...d }; const own = d.owner === this.cfg.me; if (own && !e.own) { e.t.lastS = e.t.loc.s; e.t.stuck = 0; } e.own = own; if (crew) { this.staff(e); this.collect(e); } } const m = this.mine; if (m) this.role = m.def.driver === this.cfg.me ? 'driver' : 'rider'; this.ui.role?.(this.role); if (was === 'rider' && this.role === 'driver') this.ui.toast('You are driving now', 2600); this.jobs.recrew(was !== this.role); }

  clear() { this.engine.movers = []; for (const e of this.ents) { e.m.root.removeFromParent(); e.m.mat.dispose(); } this.ents = []; for (const d of this.debris) d.o.removeFromParent(); this.debris = []; for (const p of this.models.pools || []) p.count = 0; this.fx.clear(); this.audio.ctx && this.audio.stopEngines(); this.state = 'idle'; this.mine = null; }

  progress(e) { return e.def.eid in this.fin ? 1e7 - this.fin[e.def.eid].total : e.t.dist; }
  order() { return [...this.ents].sort((a, b) => this.progress(b) - this.progress(a)); }

  reset() { const e = this.mine; if (!e?.own || this.role !== 'driver' || this.state !== 'race' || this.net.now() < this.at) return; if (this.free) { const l = this.track.locate(e.t.x, e.t.z, -1, {}), a = Math.cos(l.th - e.t.th) > 0 ? l.th : l.th + Math.PI; for (const d of [0, 4, -4, 8, -8, 12, -12, 18, 0]) { const q = this.track.locate(l.x + Math.sin(a) * d, l.z + Math.cos(a) * d, -1, {}); e.t.put(q.x, q.z, Math.cos(q.th - a) > 0 ? q.th : q.th + Math.PI); if (this.free1(e.t)) break; } e.t.load.vx = e.t.load.vz = 0; this.camSnap = true; return; } const s = e.t.dist; e.t.place(e.t.loc.s, 0); e.t.dist = s; e.t.lastS = e.t.loc.s; e.t.load.vx = e.t.load.vz = 0; this.camSnap = true; }

  update(dt) {
    this.time += dt; if (!this.track || !this.mine) return; if (this.state === 'menu') { this.menu(dt); return; }
    const now = this.net.now(), live = this.state === 'race' && now >= this.at, raw = this.input.read(), inp = this.role === 'rider' ? { ...raw, hold: this.grip.step(dt, raw.hold) } : raw, left = Math.ceil((this.at - now) / 1000); if (this.state === 'race' && left !== this.last && left <= 3 && left >= 0) { this.last = left; this.ui.count(left); this.audio.count(left === 0); }
    const n = Math.max(1, Math.ceil(dt / 0.0125)), h = dt / n; for (const p of this.track.pickups) p.taken -= dt;
    for (const e of this.ents) if (!e.own) this.ghost(e, dt); if (this.traffic) { this.traffic.step(dt, this.mine.t.x, this.mine.t.z, this.ents.map(e => e.t)); for (const e of this.ents) if (!e.own) this.traffic.hit(e.t, false); }
    const all = this.ents.map(e => e.t), own = new Set(this.ents.filter(e => e.own).map(e => e.t));
    for (let k = 0; k < n && this.state === 'race'; k++) { for (const e of this.ents) {
      if (!e.own) continue; const t = e.t, me = e === this.mine, done = e.def.eid in this.fin; let c; if (!live) c = { steer: me && this.role === 'driver' ? inp.x : 0, gas: 0, brake: 1, boost: false }; else if (me && this.role === 'driver' && !done) c = { steer: inp.x, gas: inp.gas, brake: inp.brake, boost: inp.boost }; else { if (this.role === 'driver' && !done && this.mine.own) { const gap = this.mine.t.dist - t.dist; e.bot.t.pace = 0; e.bot.pace = clamp(1 + gap * 0.0011, 0.9, 1.07); } c = e.bot.drive(h, this.ents.map(o => o.t)); if (done) { c.gas = t.v < 5 ? 0.4 : 0; c.boost = false; } }
      if (this.haul) t.riders = e.autos.length ? (e.autos[0].update(h, t.load), e.autos) : e.def.riders.map((pid, i) => (pid === this.cfg.me ? inp : this.remoteLean(e, i)));
      if (!live) { t.v = 0; t.input = c; t.phi = damp(t.phi, c.steer * 0.35, 6, h); t.th = t.tt + t.phi; continue; } t.step(h, c);
      if (t.got) { if (me) { this.audio.pickup(); this.ui.toast(this.haul ? 'Palm juice! +boost' : 'Palm juice! +boost'); } } while (t.drops.length) { const d = t.drops.shift(); this.drop(e, d); if (this.cfg.online) this.net.send({ t: 'drop', eid: e.def.eid, ...d }); }
      if (!this.free && !done && t.dist >= this.laps * this.track.length) { const ms = Math.round(now - this.at), lost = this.haul ? CARGO - t.load.count : 0; if (this.cfg.online) { this.net.send({ t: 'finish', eid: e.def.eid, ms, lost }); this.fin[e.def.eid] = { eid: e.def.eid, ms, lost, total: ms + lost * LOST_MS }; } else this.finish({ eid: e.def.eid, ms, lost, total: ms + lost * LOST_MS }); if (me) { this.audio.win(); this.ui.count('finish'); } }
    } if (live) settle(all, t => own.has(t)); }
    if (this.traffic) { let pushed = false; for (const e of this.ents) if (e.own) pushed = this.traffic.hit(e.t) || pushed; if (pushed) { settle(all, t => own.has(t)); for (const e of this.ents) if (e.own) this.traffic.hit(e.t, false); } }
    if (this.cfg.online && (this.sendT = (this.sendT || 0) - dt) < 0) { this.sendT = 1 / 15; for (const e of this.ents) if (e.own) { e.t.horning = e.horn > 0; this.net.snapshot(e.def.eid, e.t, e.t.riders); } if (!this.mine.own && this.role === 'rider') this.net.lean(this.mine.def.eid, inp.x, inp.z, inp.hold); }
    if (this.mine.t.boost < 0.02) this.input.unlatch(); this.lean = inp; if (this.free && this.role === 'driver' && live) this.unwedge(dt, inp); this.jobs.update(dt); this.pose(dt); if (this.traffic) this.drawCars(); this.camera(dt); this.effects(dt, live); this.fx.update(dt); this.hud(live, now);
  }

  remoteLean(e, i) { const r = this.net.inputs.get(e.def.eid + ':' + i); return r && performance.now() - r.at < 1500 ? r : { x: 0, z: 0, hold: false }; }
  finish(f) { this.fin[f.eid] = f; this.ui.finished?.(f); }

  ghost(e, dt) { const s = this.net.sample(e.def.eid), t = e.t; if (!s) return; Object.assign(t, { x: s.x, z: s.z, th: s.th, tt: s.tt, v: s.v, vl: s.vl, steer: s.steer, phi: s.phi, dist: s.dist, boost: s.boost, boosting: !!(s.fl & 4) }); t.yaw = s.v * Math.sin(s.phi) / TRAIL; t.input = { gas: s.fl & 1, brake: s.fl & 2 ? 1 : 0, steer: s.steer }; t.load.x = s.lx; t.load.z = s.lz; t.load.mask = s.mask; e.rl = s.riders; if (s.fl & 8 && !(e.horn > 0)) { this.audio.horn(e.def.look.h); e.horn = 0.5; } this.track.locate(t.x, t.z, t.loc.i ?? -1, t.loc); const a = t.axle(); this.track.locate(a.x, a.z, t.loc.i, t.aloc); if (dt > 0) t.suspension(dt); }

  /** Trying to drive but going nowhere for a few seconds: put the tractor back on the nearest street, load intact. */
  unwedge(dt, inp) {
    const t = this.mine.t, w = (this.wedge ||= { x: t.x, z: t.z, s: 0 });
    if (!(inp.gas || inp.brake) || Math.hypot(t.x - w.x, t.z - w.z) > 2.5) { if (inp.gas || inp.brake || w.s < 1) Object.assign(w, { x: t.x, z: t.z, s: 0 }); return; }
    if ((w.s += dt) > 4.5) { this.reset(); Object.assign(w, { x: t.x, z: t.z, s: 0 }); this.ui.toast('Back on the road'); }
  }

  honk() { if (this.state !== 'race' || this.mine.horn > 0) return; this.mine.horn = 0.5; this.audio.horn(this.mine.def.look.h); }

  drop(e, d) {
    const it = e.m.items[d.i]; if (!it) return; it.updateWorldMatrix(true, true); const o = it.clone(); it.visible = false; it.matrixWorld.decompose(o.position, o.quaternion, o.scale); this.scene.add(o); const s = Math.sin(e.t.tt), c = Math.cos(e.t.tt), v = e.t.v * 0.75; this.debris.push({ o, life: 16, v: new THREE.Vector3(s * v + c * d.x * 2.6, 1.6, c * v - s * d.x * 2.6), w: new THREE.Vector3(d.z * 4 + 1, 1.5, -d.x * 4), r: 0.26 }); this.collect(this.debris.at(-1)); if (this.debris.length > 24) this.debris.shift().o.removeFromParent();
    if (e === this.mine) { this.audio.drop(); this.ui.toast(this.free ? 'Cargo lost! Less pay' : 'Cargo lost! +4 s'); navigator.vibrate?.(120); }
  }

  pose(dt) {
    this.tick = (this.tick || 0) + 1;
    const T = this.time, cam = this.engine.camera.position; for (const e of this.ents) {
      const { t, m } = e, y0 = 0.03, h = t.hitch(), far = Math.hypot(t.x - cam.x, t.z - cam.z); e.acc = damp(e.acc, dt ? (t.v - e.prev) / dt : 0, 6, dt); e.prev = t.v; e.horn = Math.max(0, (e.horn || 0) - dt); const rpm = (e.rpm = damp(e.rpm ?? 0.15, clamp(0.16 + Math.abs(t.v) / 17 + (t.input.gas ? 0.14 : 0) + (t.boosting ? 0.16 : 0), 0, 1.25), 5, dt));
      m.head.position.set(t.x, y0 + t.y, t.z); m.head.rotation.set(-t.pitch, t.th, t.roll, 'YXZ'); m.trailer.position.set(h.x, y0 + lerp(t.y, t.ty ?? 0, 0.15), h.z); m.trailer.rotation.set(-t.tp, t.tt, t.tr, 'YXZ'); m.body.position.y = Math.sin(T * (52 + rpm * 60)) * 0.0022 * (1.4 - rpm * 0.6); m.body.rotation.z = Math.sin(T * (47 + rpm * 55)) * 0.0022;
      e.spin += t.v / 0.5 * dt; e.spin2 += t.v / 0.37 * dt; const df = t.yaw * 0.54 / 0.5 * dt; e.dif = (e.dif || 0) + df; m.wh[0].rotation.x = e.spin - e.dif; m.wh[1].rotation.x = e.spin + e.dif; m.wt[0].rotation.x = m.wt[1].rotation.x = e.spin2; for (const l of m.tail) l.visible = !!t.input.brake;
      if (this.haul) { m.cargo.rotation.set(t.load.z * 0.62, 0, -t.load.x * 0.72); m.items.forEach((o, i) => { o.visible = !!((t.load.mask >> i) & 1); const s = o.userData.s || (o.userData.s = o.position.clone()), k = s.y * 0.55; o.position.x = s.x + t.load.x * k + Math.sin(T * 31 + i) * 0.003 * Math.min(1, Math.abs(t.v) / 8); o.position.z = s.z + t.load.z * k; }); }
      e.away = far; m.root.visible = far < 260; const sh = far < 55; if (sh !== e.sh) { e.sh = sh; m.root.traverse(o => { if (o.isMesh && o.userData.casts !== false) { o.userData.casts ??= o.castShadow; o.castShadow = sh && o.userData.casts; } }); } m.root.updateMatrixWorld(true); if (far > 110 || (far > 32 && (this.tick + e.i) % 3 && e.posed)) continue; e.posed = true; const st = { phi: t.phi, roll: t.tr, acc: clamp(e.acc, -8, 8), lat: t.v * t.yaw }; e.driver.drive(m, st, dt, T); e.riders.forEach((r, i) => { if (r.pass) return r.sit(m, dt, st); const l = e.own ? t.riders[i] || { x: 0, z: 0 } : e === this.mine && e.def.riders[i] === this.cfg.me ? this.lean || { x: 0, z: 0 } : e.rl?.[i] || { x: 0, z: 0 }; r.brace(m, i, l, t.load, dt, T); }); e.driver.root.updateMatrixWorld(true); for (const r of e.riders) r.root.updateMatrixWorld(true);
    }
    const J = this.world.jars; if (J) { this.track.pickups.forEach((p, i) => { const on = p.taken <= 0; J.setMatrixAt(i, on ? M4(p.x, 0.62 + Math.sin(T * 2.2 + i) * 0.09, p.z, 0.16, T * 1.3 + i, 0, 1.25) : _m.makeScale(0, 0, 0)); }); J.instanceMatrix.needsUpdate = true; }
    const O = this.world.obst; this.track.obstacles.forEach((o, i) => { if (!o.hit) return; if (o.hit === 1) { o.hit = 2; o.wob = 1; this.audio.hit(4); } if (o.wob > 0.01) { o.wob *= Math.exp(-3 * dt); O.setMatrixAt(i, M4(o.x, 0.03, o.z, Math.sin(T * 17) * 0.22 * o.wob, i, Math.cos(T * 15) * 0.2 * o.wob)); O.instanceMatrix.needsUpdate = true; } else o.hit = 0; });
    for (const d of this.debris) { d.life -= dt; const o = d.o; if (d.life < 0) { o.removeFromParent(); continue; } d.v.y -= 9.8 * dt; o.position.addScaledVector(d.v, dt); if (o.position.y < d.r * 0.6) { o.position.y = d.r * 0.6; if (d.v.y < -1.2) this.audio.bump(Math.min(0.3, -d.v.y * 0.05)); d.v.y *= -0.32; d.v.x *= 1 - 2.4 * dt; d.v.z *= 1 - 2.4 * dt; d.w.multiplyScalar(Math.exp(-2.4 * dt)); } o.rotateOnWorldAxis(_v.copy(d.w).normalize(), d.w.length() * dt); } this.debris = this.debris.filter(d => d.life > 0); this.sync();
  }

  camera(dt) {
    const C = this.cam, cam = this.engine.camera, t = this.mine.t, e0 = this.mine, touch = innerWidth < innerHeight; const rider = this.role === 'rider', md = C.mode % 3; let yaw, pos = _v, look = _w; C.shake = Math.max(0, C.shake - dt * 2.4) + Math.min(0.5, t.hitForce * 0.05); const jig = C.shake * 0.12;
    if (md === 1 && !rider) { const h = t.hitch(), s = Math.sin(t.tt), c = Math.cos(t.tt); pos.set(h.x - s * 1.5, 1.95 + t.y, h.z - c * 1.5); look.set(t.x + Math.sin(t.th) * 9, 1.05, t.z + Math.cos(t.th) * 9); C.p.copy(pos); C.t.copy(look); }
    else {
      const base = rider ? t.tt : t.tt + wrapA(t.th - t.tt) * 0.4; if (this.camSnap) C.yaw = base; C.yaw += wrapA(base - C.yaw) * (1 - Math.exp(-(rider ? 6 : 4.4) * dt)); yaw = C.yaw + (md === 2 ? (rider ? 0.8 : 0.42) : rider ? 0.3 : 0); const s = Math.sin(yaw), c = Math.cos(yaw), ax = t.axle(rider ? TRAIL : 1.2), sp = clamp(Math.abs(t.v) / 20, 0, 1.2), D = (rider ? 4.9 : md === 2 ? 9 : 7.5) * (touch ? 1.25 : 1) + (C.pull = damp(C.pull || 0, clamp(e0.acc * 0.16, -0.7, 1.1) + (t.boosting ? 0.8 : 0), 3, dt)), H = rider ? 3.35 : md === 2 ? 3.9 : 2.85 - sp * 0.45;
      pos.set(ax.x - s * D, H, ax.z - c * D); const l = this.track.locate(pos.x, pos.z, t.loc.i, (this.cl ??= {})), mx = l.limL + 0.4, mn = -l.limR - 0.4, e = l.lat > mx ? mx - l.lat : l.lat < mn ? mn - l.lat : 0; if (this.free) { const w = this.track.push(pos.x, pos.z, 0.6), kf = this.camSnap ? 1 : 1 - Math.exp(-6 * dt); C.fx = (C.fx || 0) + ((w ? w[0] : 0) - (C.fx || 0)) * kf; C.fz = (C.fz || 0) + ((w ? w[1] : 0) - (C.fz || 0)) * kf; pos.x += C.fx; pos.z += C.fz; } const ke = this.camSnap ? 1 : 1 - Math.exp(-5 * dt); C.ex = (C.ex || 0) + (Math.cos(l.th) * e - (C.ex || 0)) * ke; C.ez = (C.ez || 0) + (-Math.sin(l.th) * e - (C.ez || 0)) * ke; pos.x += C.ex; pos.z += C.ez; if (rider) look.set(ax.x + s * 3.2, 1.15, ax.z + c * 3.2); else look.set(t.x + Math.sin(C.yaw) * 5, 1.0, t.z + Math.cos(C.yaw) * 5); C.p.copy(pos); C.t.copy(look);
    }
    this.camSnap = false; C.fov = damp(C.fov, Math.min(98, (touch ? 70 : md === 1 ? 72 : 58) + Math.abs(t.v) * 1.05 + (t.boosting ? 7 : 0)), 2.6, dt); cam.fov = C.fov; cam.updateProjectionMatrix(); const T = this.time; cam.position.copy(C.p); const buzz = clamp((Math.abs(t.v) - 7) / 14, 0, 1) * (t.boosting ? 0.012 : 0.006); this.engine.rush = damp(this.engine.rush || 0, clamp((Math.abs(t.v) - 9) / 12, 0, 1), 3, dt); cam.position.y += Math.sin(T * 43) * jig + Math.sin(T * 23) * buzz; cam.position.x += Math.sin(T * 37) * jig * 0.7; cam.up.copy(UP); cam.lookAt(C.t); cam.rotateZ(clamp(t.yaw * -0.035, -0.04, 0.04)); cam.updateMatrixWorld(); this.world.cull(cam);
  }

  effects(dt, live) {
    const F = this.fx, sun = U.uFogSun.value, k = U.uDust.value, wet = U.uWet.value > 0.5, cam = this.engine.camera.position; F.uH.value = this.engine.H * 1.1; const S = [0.34 + sun.r * 0.12, 0.25 + sun.g * 0.1, 0.17 + sun.b * 0.08]; for (const e of this.ents) {
      const t = e.t, dx = t.x - cam.x, dz = t.z - cam.z, far = Math.hypot(dx, dz), me = e === this.mine; if (this.audio.ctx && far < 90) { const q = this.engine.camera, r = _v.set(1, 0, 0).applyQuaternion(q.quaternion); this.audio.engine(e.i, e.rpm, t.input.gas ? 1 : 0.35, me ? 1.5 : far, me ? 0 : (dx * r.x + dz * r.z) / Math.max(8, far)); } if (far > 80) continue;
      const v = Math.abs(t.v), off = Math.abs(t.loc.lat) > t.loc.hw - 0.6, rate = v * (off ? 2.6 : 0.9) * k + Math.abs(t.vl) * 9; e.du = (e.du || 0) + rate * dt; while (e.du > 1) { e.du -= 1; const sd = Math.random() < 0.5 ? 0.54 : -0.54, rear = Math.random() < 0.5, a = rear ? t.axle() : t, th = rear ? t.tt : t.th; const x = a.x + Math.cos(th) * sd * (rear ? 1.6 : 1) - Math.sin(th) * 0.4, z = a.z - Math.sin(th) * sd * (rear ? 1.6 : 1) - Math.cos(th) * 0.4; if (wet) F.add(x, 0.15, z, Math.random() - 0.5, 1.2, Math.random() - 0.5, 0.35, 1.3, 0.5, 0.16, 0.5, 0.48, 0.46); else F.add(x, 0.18, z, (Math.random() - 0.5) * 1.3 + Math.sin(th) * v * 0.16, 0.5 + Math.random() * 0.6, (Math.random() - 0.5) * 1.3 + Math.cos(th) * v * 0.16, 0.5, 1.7, 1.1 + Math.random() * 0.9, off ? 0.34 : 0.15, ...S); }
      e.sm = (e.sm || 0) + (t.input.gas ? 9 + (t.boosting ? 22 : 0) + clamp(5 - v, 0, 5) * 3 : 3) * dt; while (e.sm > 1) { e.sm -= 1; const s = Math.sin(t.th), c = Math.cos(t.th), dk = t.boosting ? 0.035 : t.input.gas ? 0.08 : 0.2; F.add(t.x + s * 0.44 + c * 0.13, 1.64, t.z + c * 0.44 - s * 0.13, s * v * 0.55 + (Math.random() - 0.5) * 0.4, 1.5 + Math.random(), c * v * 0.55 + (Math.random() - 0.5) * 0.4, 0.16, 0.9, 0.7 + Math.random() * 0.6, t.boosting ? 0.5 : 0.26, dk, dk, dk * 1.05); }
      if (me && t.hitForce > 1.4 && !(e.hit > 0)) { e.hit = 0.35; this.audio.hit(t.hitForce); navigator.vibrate?.(Math.min(80, t.hitForce * 12)); } e.hit = (e.hit || 0) - dt; if (me && Math.abs(t.jolt) > 0.75 && !(e.jb > 0) && v > 3) { e.jb = 0.22; this.audio.bump(Math.abs(t.jolt) * 0.12); } e.jb = (e.jb || 0) - dt;
    } const m = this.mine.t; const fast = Math.abs(m.v) - 9; if (fast > 0) { this.wd = (this.wd || 0) + fast * 1.5 * dt; while (this.wd > 1) { this.wd--; const a = m.th + (Math.random() - 0.5) * 1.1, r = 16 + Math.random() * 16; F.add(m.x + Math.sin(a) * r, 0.4 + Math.random() * 2.4, m.z + Math.cos(a) * r, (Math.random() - 0.5) * 2, 0.2, (Math.random() - 0.5) * 2, 0.05, 0.02, 1.4, 0.75, 0.75, 0.62, 0.42); } } this.audio.road(Math.abs(m.v), Math.abs(m.loc.lat) > m.loc.hw); this.audio.tick(live ? 0.55 : 1);
  }

  hud(live, now) {
    if (this.state !== 'race' && this.state !== 'ready') return; const t = this.mine.t, base = { kmh: Math.abs(t.v) * 3.6, boost: t.boost, boosting: t.boosting, haul: this.haul && (!this.free || t.load.mask > 0), role: this.role, lx: t.load.x, lz: t.load.z, count: t.load.count, stuck: t.stuck > 1.5, ents: this.ents, mine: this.mine, lean: this.lean, grip: this.grip };
    if (this.free) return this.ui.hudFree({ ...base, jobs: this.jobs, t });
    const o = this.order(), L = this.track.length; this.ui.hud({ ...base, place: o.indexOf(this.mine) + 1, of: this.ents.length, lap: clamp(Math.floor(t.dist / L) + 1, 1, this.laps), laps: this.laps, ms: live ? (this.fin[this.mine.def.eid]?.ms ?? now - this.at) : 0, wrong: t.wrong > 0.8, order: o, frac: clamp(t.dist / (L * this.laps), 0, 1) });
  }

  // ------------------------------------------------------------- menu stage
  async stage(cfg, progress) {
    const free = cfg.mode === 'free'; await this.load({ entities: [{ eid: 0, driver: 'me', riders: [], owner: 'me', look: cfg.look, name: '' }], seed: 5, settings: { mode: cfg.mode, track: cfg.track, laps: 1, sky: cfg.sky }, me: 'me', botSkill: 0.9, cargo: 1 }, progress);
    const t = this.mine.t; if (free) { t.th = t.tt + 0.22; t.load.fill(true); } else t.place(34, 1.4); t.phi = 0.22; t.th = t.tt + 0.22; this.state = 'menu'; this.orbit = 0; this.audio.ctx && this.audio.stopEngines();
  }
  menu(dt) {
    const e = this.mine, t = e.t, cam = this.engine.camera, wide = innerWidth > innerHeight; this.orbit += dt * 0.055; t.input = { gas: 0, brake: 0, steer: 0 }; t.load.x = Math.sin(this.time * 0.6) * 0.03; this.track.locate(t.x, t.z, t.loc.i, t.loc); const S = U.uSunDir.value, lit = q => -(Math.sin(q) * S.x + Math.cos(q) * S.z), sd = lit(t.tt - 0.72) <= lit(t.tt + 0.72) ? -1 : 1, a = t.tt + sd * (0.72 + Math.sin(this.orbit) * 0.42), cover = wide ? (innerHeight <= 520 ? Math.min(390, innerWidth * 0.54) + 8 : 452) / innerWidth : 0, r = wide ? 6.6 * Math.max(1, 0.66 / (1 - cover)) : 10.4, h = t.hitch(), cx = h.x - Math.sin(t.tt) * 0.9, cz = h.z - Math.cos(t.tt) * 0.9; this.lean = { x: Math.sin(this.time * 0.6) * 0.1, z: 0 }; t.riders = [this.lean]; if (this.traffic) { this.traffic.step(dt, t.x, t.z, [t]); this.drawCars(); } this.pose(dt); cam.fov = wide ? 40 : 48; cam.updateProjectionMatrix(); cam.position.set(cx + Math.sin(a) * r, 1.75 + Math.sin(this.orbit * 0.7) * 0.35, cz + Math.cos(a) * r); cam.up.copy(UP); _w.set(cx, 1.12, cz); cam.lookAt(_w); if (wide && innerWidth > 560) { const w = innerWidth, hh = innerHeight; cam.setViewOffset(w, hh, -w * cover * (sd < 0 ? 0.5 : 0.4), 0, w, hh); } else if (!wide) cam.setViewOffset(innerWidth, innerHeight, 0, innerHeight * 0.32, innerWidth, innerHeight); else cam.clearViewOffset(); cam.updateMatrixWorld(); this.world.cull(cam);
    e.sm = (e.sm || 0) + 4 * dt; while (e.sm > 1) { e.sm -= 1; const s = Math.sin(t.th), c = Math.cos(t.th); this.fx.add(t.x + s * 0.44 + c * 0.13, 1.64, t.z + c * 0.44 - s * 0.13, 0.2, 1.2, 0.1, 0.14, 0.7, 1, 0.16, 0.2, 0.2, 0.2); } this.fx.uH.value = this.engine.H * 1.4; this.fx.update(dt); this.audio.tick(0.8);
  }
  /** Changes how the tractor on show looks, without rebuilding the scene. */
  wear(look) {
    const e = this.mine; if (this.state !== 'menu' || !e) return; const { x, z, th, tt, phi } = e.t, mask = e.t.load.mask; e.m.root.removeFromParent(); e.m.mat.dispose(); this.ents = []; const n = (this.mine = this.addEntity({ ...e.def, look: { ...look } }, 0)); n.t.put(x, z, th); Object.assign(n.t, { th, tt, phi }); n.t.load.mask = mask; this.track_(); this.pose(0.016);
  }
  leaveMenu() { this.engine.camera.clearViewOffset(); }
}
