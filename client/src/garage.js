import { act, cleanGarage, tuning } from '../../shared/economy.js';
import { VMAX } from './physics.js';

const KEY = 'koyun-garage';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };

/** What an upgrade does at a given level, in numbers a driver understands: [label, value]. Uses the same formulas as the driving. */
export function effects(k, level) {
  const t = tuning({ [k]: level }), n = (v, d = 0) => v.toFixed(d);
  return {
    engine: [['Top speed', n(VMAX.free * t.speed * 3.6) + ' km/h'], ['Pull', n(t.pull * 100) + '%']],
    tyres: [['Grip in corners', n(t.grip * 100) + '%']],
    brakes: [['Stop from 50 km/h', n(13.9 ** 2 / (2 * 8.6 * 0.85 * t.brake), 1) + ' m']],
    boost: [['Boost lasts', n(1 / (0.27 * t.burn), 1) + ' s'], ['Refill takes', n(1 / (0.03 * t.refill)) + ' s']],
    straps: [['Rope strength', n(56 + 7 * level) + '%']],
    deck: [['Delivery pay', n(100 + 12 * level) + '%']],
  }[k];
}

/** The player's money, upgrades and design. Guests keep it on the device; Google players keep it on the server. */
export class Garage extends EventTarget {
  constructor(look) { super(); this.g = cleanGarage(read() || { ...cleanGarage(), look }); this.online = false; }
  get tune() { return tuning(this.g.up); }
  changed() { this.dispatchEvent(new Event('change')); }

  async post(body) {
    const r = await fetch('/api/garage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), j = await r.json().catch(() => ({ error: 'The server did not answer.' }));
    if (j.garage) this.take(j.garage);
    return j;
  }

  /** Replaces the garage with the server's copy. */
  take(g) { this.g = cleanGarage(g); this.changed(); }

  /** Call after sign-in state is known. */
  async sync(user) { this.online = !!user; if (user) { try { await this.post({ guest: read() }); } catch { /* keep the local copy until the server is back */ } } else { this.g = cleanGarage(read() || this.g); this.changed(); } }

  async do(a) {
    if (this.online) { try { return await this.post({ act: a }); } catch { return { error: 'No connection. That was not saved.' }; } }
    const r = act(this.g, a);
    if (r.ok) { try { localStorage.setItem(KEY, JSON.stringify(this.g)); } catch { /* private mode: progress lasts for this visit */ } this.changed(); }
    return r;
  }
}
