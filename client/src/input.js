import { clamp } from './physics.js';

/** Keyboard, gamepad and touch merged into one control state. x: +1 = left, z: +1 = forward/gas. */
export class Input {
  constructor(root) {
    this.keys = new Set(); this.touch = { x: 0, z: 0, gas: 0, brake: 0, boost: false, hold: false }; this.on = {}; this.tilt = null; this.active = false; this.usingTouch = matchMedia('(pointer:coarse)').matches; this.root = root;
    addEventListener('keydown', e => { if (e.target.closest?.('input,select,textarea')) return; if (this.active && /^(Arrow|Space)/.test(e.code)) e.preventDefault(); if (e.repeat) return; this.keys.add(e.code); const k = { KeyR: 'reset', KeyC: 'camera', KeyH: 'horn', Escape: 'pause', KeyM: 'map', KeyJ: 'jobs', KeyN: 'mute' }[e.code]; if (k && this.active) this.on[k]?.(); });
    addEventListener('keyup', e => this.keys.delete(e.code)); addEventListener('blur', () => { this.keys.clear(); Object.assign(this.touch, { x: 0, z: 0, gas: 0, brake: 0, boost: false, hold: false }); });
    addEventListener('touchstart', () => { if (!this.usingTouch) { this.usingTouch = true; document.documentElement.classList.add('touch'); } }, { passive: true, once: true });
    this.stick(root.querySelector('#stick')); this.button('#t-gas', v => (this.touch.gas = v)); this.button('#t-brake', v => (this.touch.brake = v)); this.boost(root.querySelector('#t-boost')); this.button('#t-hold', v => (this.touch.hold = !!v)); for (const [q, k] of [['#t-horn', 'horn'], ['#t-reset', 'reset']]) root.querySelector(q).addEventListener('pointerdown', e => { e.preventDefault(); this.on[k]?.(); });
  }

  button(sel, set) { const el = this.root.querySelector(sel); const up = () => { set(0); el.classList.remove('on'); }; el.addEventListener('pointerdown', e => { e.preventDefault(); el.setPointerCapture(e.pointerId); set(1); el.classList.add('on'); }); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(n, up); }

  /** Boost sits by the steering thumb, so a quick tap keeps it on: until the next tap, braking, or an empty tank. Holding works too. */
  boost(el) {
    let id = null, at = 0, off = false; const set = v => { this.touch.boost = v; el.classList.toggle('on', v); }; this.unlatch = () => { if (this.latch) { this.latch = false; set(false); } };
    el.addEventListener('pointerdown', e => { e.preventDefault(); id = e.pointerId; el.setPointerCapture(id); off = !!this.latch; this.latch = false; at = performance.now(); set(!off); });
    for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, e => { if (e.pointerId !== id) return; id = null; if (!off && performance.now() - at < 280) this.latch = true; else set(false); });
  }

  stick(el) {
    const nub = el.querySelector('i'); let id = null, ox = 0, oy = 0, R = 40; const mv = e => { const dx = clamp((e.clientX - ox) / R, -1, 1), dy = clamp((e.clientY - oy) / R, -1, 1); this.touch.x = -dx; this.touch.z = -dy; nub.style.transform = `translate(${dx * R}px,${dy * R}px)`; };
    el.addEventListener('pointerdown', e => { e.preventDefault(); id = e.pointerId; el.setPointerCapture(id); const r = el.getBoundingClientRect(); R = r.width * 0.36; ox = r.left + r.width / 2; oy = r.top + r.height / 2; mv(e); el.classList.add('on'); }); el.addEventListener('pointermove', e => e.pointerId === id && mv(e)); for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, e => { if (e.pointerId !== id) return; id = null; this.touch.x = this.touch.z = 0; nub.style.transform = ''; el.classList.remove('on'); });
  }

  async enableTilt(v) { if (!v) { this.tilt = null; removeEventListener('deviceorientation', this.onTilt); return true; } try { if (typeof DeviceOrientationEvent.requestPermission === 'function' && (await DeviceOrientationEvent.requestPermission()) !== 'granted') return false; } catch { return false; } this.onTilt = e => { const o = screen.orientation?.angle ?? window.orientation ?? 0, g = o === 90 ? e.beta : o === 270 || o === -90 ? -e.beta : e.gamma; if (g != null) this.tilt = clamp(-g / 24, -1, 1); }; addEventListener('deviceorientation', this.onTilt); return true; }

  read() {
    const K = this.keys, h = (...k) => k.some(c => K.has(c)), t = this.touch, g = navigator.getGamepads?.()[0]; let x = (h('KeyA', 'ArrowLeft') ? 1 : 0) - (h('KeyD', 'ArrowRight') ? 1 : 0), z = (h('KeyW', 'ArrowUp') ? 1 : 0) - (h('KeyS', 'ArrowDown') ? 1 : 0), gas = z > 0 ? 1 : 0, brake = z < 0 ? 1 : 0, boost = h('ShiftLeft', 'ShiftRight'), hold = h('Space'); if (h('Space')) brake = 1;
    if (t.x) x = t.x * Math.min(1, Math.abs(t.x) * 0.45 + 0.62); else if (this.tilt != null && Math.abs(this.tilt) > 0.06) x = this.tilt; if (t.z) z = t.z; gas = Math.max(gas, t.gas); brake = Math.max(brake, t.brake); if (this.latch && (brake || !gas)) this.unlatch(); boost ||= t.boost; hold ||= t.hold;
    if (g?.connected) { const ax = g.axes[0] || 0, ay = g.axes[1] || 0; if (Math.abs(ax) > 0.12) x = -ax; if (Math.abs(ay) > 0.12) z = -ay; gas = Math.max(gas, g.buttons[7]?.value || 0); brake = Math.max(brake, g.buttons[6]?.value || 0); boost ||= g.buttons[0]?.pressed; hold ||= g.buttons[5]?.pressed; }
    return { x: clamp(x, -1, 1), z: clamp(z, -1, 1), gas, brake, boost, hold };
  }
}
