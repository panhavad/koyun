/**
 * Money, upgrades and designs. Used by the browser (guests) and by the server (Google players), so the rules
 * are the same everywhere. All amounts are Cambodian riel.
 */
export const UPGRADES = {
  engine: { name: 'Engine', what: 'Top speed and pull', base: 30000 },
  tyres: { name: 'Tyres', what: 'Grip in corners', base: 24000 },
  brakes: { name: 'Brakes', what: 'Shorter stops', base: 18000 },
  boost: { name: 'Fuel tank', what: 'Longer boost, faster refill', base: 26000 },
  straps: { name: 'Straps', what: 'Load wobbles less', base: 20000 },
  deck: { name: 'Trailer', what: '12% more pay per level', base: 34000 },
};
export const MAX_LEVEL = 5;
export const upgradePrice = (k, level) => (UPGRADES[k] && level < MAX_LEVEL ? Math.round(UPGRADES[k].base * 1.75 ** level / 1000) * 1000 : null);

/** Design slots: [name, price]. A price of 0 is free. */
export const DESIGN = {
  c: { name: 'Paint', items: [['Kampot blue', 0], ['Kubota red', 0], ['Field green', 0], ['Saffron', 0], ['Mekong teal', 0], ['Laterite', 0], ['Rice white', 0], ['Night rice', 0], ['Angkor gold', 90000], ['Lotus pink', 60000], ['Royal purple', 60000], ['Chrome', 140000]] },
  r: { name: 'Wheels', items: [['Rust orange', 0], ['White', 15000], ['Yellow', 15000], ['Turquoise', 15000], ['Gold', 45000]] },
  t: { name: 'Roof', items: [['Open', 0], ['Market umbrella', 25000], ['Striped canopy', 40000], ['Pagoda roof', 120000]] },
  x: { name: 'Extras', items: [['None', 0], ['Krama flags', 18000], ['Festival lights', 50000], ['Jasmine garland', 12000], ['Exhaust stacks', 55000]] },
  h: { name: 'Horn', items: [['Tractor', 0], ['Truck', 14000], ['Melody', 30000]] },
};
export const CARGO_TYPES = {
  water: { name: 'Drinking water', rate: 1, wobble: 1, from: ['station', 'market', 'olympic'] },
  rice: { name: 'Rice sacks', rate: 0.95, wobble: 0.7, from: ['market', 'olympic', 'station'] },
  cement: { name: 'Cement', rate: 1.1, wobble: 0.8, from: ['olympic', 'monivong', 'station'] },
  ice: { name: 'Ice blocks', rate: 1.35, wobble: 1, hurry: 0.82, from: ['night', 'quay', 'boeng'] },
  pots: { name: 'Clay pots', rate: 1.6, wobble: 1.35, from: ['market', 'street240', 'museum'] },
  wedding: { name: 'Wedding banquet', rate: 1.9, wobble: 1.2, hurry: 0.9, from: ['raffles', 'cambodiana', 'sorya'] },
};
export const SIGHT_REWARD = 10000, TOTAL_CARGO = 12, CREW_BONUS = 0.4;

const int = (v, lo, hi) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, Math.round(+v))) : lo);
export const freshGarage = () => ({ money: 20000, up: cleanLevels(), own: [], look: cleanLook(), sights: [], stats: { jobs: 0, metres: 0, earned: 0 } });
export function cleanLook(l) { const o = { a: int(l?.a, 0, 5) }; for (const k in DESIGN) o[k] = int(l?.[k], 0, DESIGN[k].items.length - 1); return o; }
export function cleanLevels(u) { return Object.fromEntries(Object.keys(UPGRADES).map(k => [k, int(u?.[k], 0, MAX_LEVEL)])); }
export const owns = (g, k, i) => DESIGN[k]?.items[i]?.[1] === 0 || g.own.includes(k + ':' + i);

/** Rebuilds a garage from untrusted data. */
export function cleanGarage(g) {
  if (!g || typeof g !== 'object') return freshGarage();
  const list = v => (Array.isArray(v) ? [...new Set(v.map(String))] : []);
  const out = {
    money: int(g.money, 0, 1e8), up: cleanLevels(g.up), look: cleanLook(g.look),
    own: list(g.own).filter(o => { const [k, i] = o.split(':'); return Object.hasOwn(DESIGN, k) && !!DESIGN[k].items[+i]; }).slice(0, 60),
    sights: list(g.sights).filter(s => /^[a-z0-9]{2,16}$/.test(s)).slice(0, 40),
    stats: { jobs: int(g.stats?.jobs, 0, 1e7), metres: int(g.stats?.metres, 0, 1e10), earned: int(g.stats?.earned, 0, 1e10) },
  };
  for (const k in DESIGN) if (!owns(out, k, out.look[k])) out.look[k] = 0;
  return out;
}

/** Seconds allowed for a drive of `metres`. */
export const jobTime = (metres, type) => Math.round((22 + metres / 8.2) * (CARGO_TYPES[type]?.hurry || 1));

/**
 * One person's pay for a delivery. `late` is seconds over the limit; losing cargo hurts more than being late.
 * A crew shares the money equally, and every rider aboard makes the job itself worth 40% more.
 */
export function jobPay({ metres, type, kept, late = 0, level = 0, crew = 1 }) {
  const c = CARGO_TYPES[type];
  if (!c) return 0;
  const m = Math.min(5000, Math.max(0, metres)), k = Math.min(TOTAL_CARGO, Math.max(0, kept)) / TOTAL_CARGO;
  return Math.max(0, Math.round((9000 + m * 21) * c.rate * (1 + 0.12 * level) * k ** 1.4 * (late <= 0 ? 1.25 : Math.max(0.4, 1 - late / 90)) * (1 + CREW_BONUS * (crew - 1)) / crew / 100) * 100);
}
export const racePay = (place, metres, haul) => Math.round((8000 + metres * 4.5) * ([1.8, 1.35, 1.1, 0.8, 0.65, 0.5][place - 1] ?? 0.5) * (haul ? 1.3 : 1) / 100) * 100;

/** Applies one action to a garage. Changes g only when it succeeds. */
export function act(g, a) {
  const pay = n => { g.money += n; g.stats.earned += n; return { ok: true, paid: n }; };
  switch (a?.do) {
    case 'upgrade': {
      if (!Object.hasOwn(UPGRADES, a.k)) return { error: 'No such upgrade.' };
      const p = upgradePrice(a.k, g.up[a.k]);
      if (p == null) return { error: 'Already at the top level.' };
      if (g.money < p) return { error: 'Not enough money yet.' };
      g.money -= p; g.up[a.k]++;
      return { ok: true };
    }
    case 'design': {
      const it = Object.hasOwn(DESIGN, a.k) && Number.isInteger(a.i) && DESIGN[a.k].items[a.i];
      if (!it) return { error: 'No such item.' };
      if (!owns(g, a.k, a.i)) { if (g.money < it[1]) return { error: 'Not enough money yet.' }; g.money -= it[1]; g.own.push(a.k + ':' + a.i); }
      g.look[a.k] = a.i;
      return { ok: true };
    }
    case 'driver': g.look.a = int(a.i, 0, 5); return { ok: true };
    case 'job': {
      if (!Object.hasOwn(CARGO_TYPES, a.type)) return { error: 'Unknown cargo.' };
      const metres = int(a.metres, 0, 5000), r = pay(jobPay({ metres, type: a.type, kept: int(a.kept, 0, TOTAL_CARGO), late: Math.max(0, +a.late || 0), level: int(a.level ?? g.up.deck, 0, MAX_LEVEL), crew: int(a.crew ?? 1, 1, 6) }));
      g.stats.jobs++; g.stats.metres += metres;
      return r;
    }
    case 'race': return pay(racePay(int(a.place, 1, 6), int(a.metres, 0, 30000), !!a.haul));
    case 'sight': {
      const s = String(a.id || '');
      if (!/^[a-z0-9]{2,16}$/.test(s) || g.sights.length >= 40) return { error: 'Unknown place.' };
      if (g.sights.includes(s)) return { ok: true, paid: 0 };
      g.sights.push(s);
      return pay(SIGHT_REWARD);
    }
  }
  return { error: 'Unknown action.' };
}

/** Driving multipliers for a set of upgrade levels. */
export const tuning = u => ({
  speed: 1 + 0.045 * (u?.engine || 0), pull: 1 + 0.08 * (u?.engine || 0), grip: 1 + 0.05 * (u?.tyres || 0), brake: 1 + 0.09 * (u?.brakes || 0),
  burn: 1 / (1 + 0.16 * (u?.boost || 0)), refill: 1 + 0.5 * (u?.boost || 0), strap: 1 - 0.11 * (u?.straps || 0),
});
export const riel = n => Math.round(n).toLocaleString('en-US') + ' ៛';
