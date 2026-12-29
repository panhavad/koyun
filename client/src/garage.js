import { act, cleanGarage, tuning } from '../../shared/economy.js';

const KEY = 'koyun-garage';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };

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
