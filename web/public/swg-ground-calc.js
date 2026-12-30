/* SWG Loot page: the server's loot math, ported from LootManagerImplementation.cpp, LootValues.cpp,
 * LootAttributeType.h, AttachmentImplementation.cpp and LightsaberCrystalComponentImplementation.cpp.
 * Used by the page and by the tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SwgGroundCalc = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LEVELMAX = 350;
  const DISTMIN = 0.15;
  const DISTMAX = 0.95;
  const EPS = 5e-7;
  const TIERS = ['normal', 'yellow', 'exceptional', 'legendary'];
  // the highest modifier each tier can roll (getRandomModifier: up to 2, 8, 9 — plus 1)
  const TOP = { normal: 0, yellow: 3, exceptional: 9, legendary: 10 };

  const clamp = (lo, v, hi) => Math.min(hi, Math.max(lo, v));
  const rank = (level, a, b) => a + (b - a) * clamp(0, level / LEVELMAX, 1);

  // ---------- odds ----------

  /** System::random(n) <= x, where random gives 0…n */
  const under = (n, x) => clamp(0, (Math.floor(x) + 1) / (n + 1), 1);

  /**
   * How likely each tier is for one item dropped at this level. `alwaysYellow`: items with a
   * minimum level of 1 or more never drop with plain stats.
   */
  function tierOdds(level, alwaysYellow) {
    const chance = rank(Math.max(level - 50, 0), 0, 0.35) * 100;
    const legendary = under(1000000, chance);
    const exceptional = (1 - legendary) * under(100000, chance);
    const rest = 1 - legendary - exceptional;
    if (level <= 0) return { normal: 1, yellow: 0, exceptional: 0, legendary: 0 };
    const c = rank(level, 0.2, 0.9) * 100;
    const plain = alwaysYellow ? 0 : (1 - under(1000, c)) * (1 - under(100, c));
    return { normal: rest * plain, yellow: rest * (1 - plain), exceptional, legendary };
  }

  // ---------- which stats are rolled ----------

  const WEAPON = new Set(['mindamage', 'maxdamage', 'attackspeed', 'woundchance', 'attackhealthcost', 'attackactioncost', 'attackmindcost']);
  const ARMOR = new Set(['armor_effectiveness', 'armor_integrity', 'armor_health_encumbrance', 'armor_action_encumbrance', 'armor_mind_encumbrance', 'armor_special_effectiveness', 'kineticeffectiveness', 'energyeffectiveness', 'electricaleffectiveness', 'stuneffectiveness', 'blasteffectiveness', 'heateffectiveness', 'coldeffectiveness', 'acideffectiveness', 'restraineffectiveness']);
  const CHEM = new Set(['power', 'charges', 'area', 'range', 'potency', 'duration']);
  const WEAPON_PART = new Set([...WEAPON, 'hitpoints', 'zerorangemod', 'midrangemod', 'maxrangemod']);

  /** 'static' (always the first value), 'dynamic' (improved by the tier) or 'uniform' (anywhere between) */
  function rollType(item, stat) {
    if (item.fixed) return 'static';
    if (stat === 'usecount' && (item.c === 'component' || item.t === 'Medicine')) return 'uniform';
    if (stat === 'quantity') return 'uniform';
    const set = item.c === 'weapon' ? WEAPON : item.c === 'armor' ? ARMOR
      : item.c === 'component' ? (item.t === 'Weapon' || item.t === 'Munition' ? WEAPON_PART : item.t === 'Armor' ? ARMOR : item.t === 'Chemistry' ? CHEM : null)
      : item.t === 'Medicine' ? CHEM : null;
    return set && set.has(stat) ? 'dynamic' : 'static';
  }
  const isDynamic = (item, r) => rollType(item, r[0]) === 'dynamic' && Math.abs(r[1] - r[2]) > EPS;
  const rarityMatters = (item) => (item.s || []).some((r) => isDynamic(item, r)) && !(item.lv && item.lv[1] === 0 && item.lv[0] === 0);

  /** LootValues::getModifierValue: a stat pushed past its listed maximum */
  function modifierValue(min, max, p) {
    if (Math.abs(max - min) < EPS || p <= 1) return min + (max - min) * clamp(0, p, 1);
    const inverted = min >= max;
    const positive = max >= 0;
    const value = Math.min(Math.abs(min), Math.abs(max)) * (positive ? 1 : -1);
    return inverted !== positive ? value * (p - 1) + max : value / p;
  }

  /** [worst, best] a stat can be in this tier */
  function statRange(item, r, tier) {
    const [name, min, max] = r;
    const type = rollType(item, name);
    if (type === 'uniform') return [min, max];
    if (!isDynamic(item, r) || !rarityMatters(item) || tier === 'normal') return [min, min];
    if (Math.abs(min) < EPS || Math.abs(max) < EPS) return [min, max]; // the bonus can't push these further
    return [min, modifierValue(min, max, TOP[tier])];
  }

  // ---------- one roll ----------

  const ri = (rng, n) => (n <= 0 ? 0 : Math.floor(rng() * (n + 1))); // System::random(n): 0…n
  function distributed(min, max, level, int, rng) {
    if (Math.abs(max - min) < EPS) return min;
    const rk = clamp(-1, rank(level, DISTMIN, DISTMAX), 2);
    const inv = max < min;
    const vMin = min, vMax = max;
    if (inv) { min = vMax; max = vMin; }
    const mid = int ? Math.round((max - min) * rk + min) : (max - min) * rk + min;
    const between = (a, b) => { const lo = Math.min(a, b), hi = Math.max(a, b); return int ? lo + ri(rng, hi - lo) : lo + rng() * (hi - lo); };
    let v = between(between(min, mid), between(mid, max));
    if (inv) v = vMax - v + vMin;
    return clamp(min, v, max);
  }

  function rollModifier(tier, level, rng) {
    let lo, hi;
    if (tier === 'legendary') [lo, hi] = [8, 9];
    else if (tier === 'exceptional') [lo, hi] = [2, 8];
    else if (tier === 'yellow') {
      const c = rank(level, 0.2, 0.9) * 100;
      const y = under(1000, c);
      const b = (1 - y) * under(100, c);
      [lo, hi] = rng() < y / (y + b) ? [1, 2] : [0, 1];
    } else return 0;
    return distributed(lo, hi, level, true, rng) + 1;
  }

  /** Level used for the rolls: the drop's level squeezed into the item's own level range */
  function itemLevel(item, level) {
    let [lo, hi] = item.lv || [0, -1];
    if (!lo && !hi) return 0;
    if (hi === -1 || hi > LEVELMAX) hi = LEVELMAX;
    return Math.round(lo + (hi - lo) * clamp(0, level / LEVELMAX, 1));
  }

  /** One dropped item: { stat: value } */
  function roll(item, level, tier, rng) {
    const out = {};
    const dyn = [];
    for (const r of item.s || []) {
      out[r[0]] = r[1];
      if (rollType(item, r[0]) === 'uniform') out[r[0]] = r[3] ? r[1] + rng() * (r[2] - r[1]) : Math.min(r[1], r[2]) + ri(rng, Math.abs(r[2] - r[1]));
      else if (isDynamic(item, r)) dyn.push(r);
    }
    const lv = itemLevel(item, level);
    const m = level > 0 && rarityMatters(item) ? rollModifier(tier, level, rng) : 0;
    if (m <= 0 || lv <= 0 || !dyn.length) return out;
    let n = dyn.length;
    if (m <= 2) n = Math.min(n, distributed(1, n, lv, true, rng) * m);
    let bonus = Math.max(1, m);
    const got = {};
    const left = dyn.slice();
    for (let i = n; i > 0; i--) {
      const r = left.splice(ri(rng, left.length - 1), 1)[0];
      const [name, min, max, prec] = r;
      const v = distributed(min, max, lv, !prec, rng);
      const pct = clamp(0, (v - min) / (max - min), 1);
      got[name] = { r, pct, p: bonus, v };
      if (Math.abs(min) > EPS && Math.abs(max) > EPS) bonus = distributed(1, m, lv, true, rng);
    }
    const settle = (g) => {
      const [, min, max] = g.r;
      if (Math.abs(min) < EPS || Math.abs(max) < EPS) return g.v;
      const a = modifierValue(min, max, g.p - 1);
      const b = modifierValue(min, max, g.p);
      return a + (b - a) * g.pct;
    };
    // a weapon's minimum and maximum damage share the average of their two rolls
    if (item.c === 'weapon' && (got.mindamage || got.maxdamage)) {
      const both = ['mindamage', 'maxdamage'].map((k) => ({ k, r: item.s.find((x) => x[0] === k) }));
      if (both.every((x) => x.r)) {
        const avg = (f) => both.reduce((s, x) => s + (got[x.k] ? got[x.k][f] : 0), 0) / 2;
        const pct = clamp(0, avg('pct'), 1);
        const p = Math.max(avg('p'), 1);
        for (const x of both) got[x.k] = { r: x.r, pct, p, v: x.r[1] + (x.r[2] - x.r[1]) * pct };
      }
    }
    for (const [k, g] of Object.entries(got)) out[k] = settle(g);
    return out;
  }

  /** Small seeded generator, so the same pick always shows the same typical values */
  function seeded(seed) {
    let a = 2166136261;
    for (let i = 0; i < seed.length; i++) a = Math.imul(a ^ seed.charCodeAt(i), 16777619);
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- armour ----------

  const RESIST_STATS = [['kinetic', 'kineticeffectiveness', 1], ['energy', 'energyeffectiveness', 2], ['blast', 'blasteffectiveness', 4], ['stun', 'stuneffectiveness', 8], ['lightsaber', 'restraineffectiveness', 16], ['heat', 'heateffectiveness', 32], ['cold', 'coldeffectiveness', 64], ['acid', 'acideffectiveness', 128], ['electricity', 'electricaleffectiveness', 256]];

  /** { kinetic: %, … } from one set of stats (ArmorObjectImplementation::getTypeValue); null = nothing to show */
  function protections(item, v) {
    if (v.armor_effectiveness === undefined) return null;
    const spread = (item.s || []).find((r) => r[0] === 'armor_special_effectiveness');
    const special = spread && spread[1] !== spread[2] ? v.armor_special_effectiveness : v.armor_effectiveness;
    const mask = Math.trunc(v.armor_special_type || 0);
    const out = {};
    for (const [type, stat, bit] of RESIST_STATS) {
      const own = v[stat] || 0;
      if ((item.vuln || []).includes(type)) out[type] = Math.trunc(own);
      else if (v[stat] !== undefined || mask & bit) out[type] = Math.min(80, Math.trunc(special + own));
      else out[type] = Math.min(80, Math.trunc(v.armor_effectiveness));
    }
    return out;
  }

  // ---------- things rolled by level alone ----------

  /** [lowest, highest] bonus of an attachment's first skill mod, and how many mods it can have */
  function attachmentMods(level, tier) {
    const lo = Math.trunc(clamp(-1, Math.round(0.075 * level) - 1, 25));
    const hi = Math.trunc(clamp(-1, Math.round(0.125 * level) + 1, 25));
    const chance = Math.trunc(rank(level, 0.2, 0.9) * (level > 0 ? TOP[tier] : 0) * 100);
    return { min: Math.max(1, lo), max: Math.max(1, hi), count: chance < 40 ? 1 : chance < 70 ? 2 : 3 };
  }

  /** [from, to] of a power crystal's or krayt pearl's stat at a level */
  function crystalStat([from, to], level) {
    let lo = Math.min(from, to), hi = Math.max(from, to);
    const mid = lo + (hi - lo) * ((level - 60) / 220);
    if (mid < lo) hi = Math.max(lo, hi + (mid - lo));
    else if (mid > hi) lo = Math.min(hi, lo + (mid - hi));
    return from <= to ? [lo, hi] : [from + to - lo, from + to - hi];
  }

  // ---------- drops ----------

  /** Probabilities of every item in the data, by group and by source */
  function makeDrops(data) {
    const cache = new Map();
    function groupMix(g, depth) {
      if (cache.has(g)) return cache.get(g);
      const out = new Map();
      cache.set(g, out);
      const add = (i, p) => { if (data.items[i]) out.set(i, (out.get(i) || 0) + p); };
      const G = data.groups[g];
      for (let x = 0; x < G.i.length; x += 2) add(G.i[x], G.i[x + 1]);
      if (depth < 32) for (let x = 0; x < G.g.length; x += 2) for (const [i, p] of groupMix(G.g[x], depth + 1)) add(i, p * G.g[x + 1]);
      return out;
    }
    /** Map(item → chance of at least one per kill / opening / reward) */
    function sourceMix(s) {
      const miss = new Map();
      for (const [chance, g] of s.loot) {
        const one = new Map();
        for (let x = 0; x < g.length; x += 2) for (const [i, p] of groupMix(g[x], 0)) one.set(i, (one.get(i) || 0) + p * g[x + 1]);
        for (const [i, p] of one) miss.set(i, (miss.has(i) ? miss.get(i) : 1) * (1 - Math.min(1, p) * chance));
      }
      const out = new Map();
      for (const [i, q] of miss) if (q < 1) out.set(i, 1 - q);
      for (const i of s.dir || []) if (data.items[i]) out.set(i, 1);
      return out;
    }
    return { groupMix: (g) => groupMix(g, 0), sourceMix };
  }

  // ---------- what a mob hits with ----------

  /** [{ type, ap, share, min, max, weapons }] for one weapon list, most likely first */
  function damageMix(data, list, d) {
    if (list < 0 || !data.lists[list]) return [];
    const l = data.lists[list];
    const by = new Map();
    for (const i of l) {
      const w = data.weapons[i];
      const k = w.dt + '|' + w.ap;
      if (!by.has(k)) by.set(k, { type: w.dt, ap: w.ap, share: 0, min: Math.trunc(d[0] * (1 - 0.1 * w.ap)), max: Math.trunc(d[1] * (1 - 0.1 * w.ap)), weapons: [] });
      const e = by.get(k);
      e.share += 1 / l.length;
      if (!e.weapons.includes(w.n)) e.weapons.push(w.n);
    }
    return [...by.values()].sort((a, b) => b.share - a.share || b.ap - a.ap || a.type.localeCompare(b.type));
  }

  /** "1 in 34,483" */
  function oneIn(p) {
    if (!(p > 0)) return '—';
    const n = 1 / p;
    return '1 in ' + (n < 9.95 ? String(Math.round(n * 10) / 10) : Math.round(n).toLocaleString('en-US'));
  }

  return { TIERS, tierOdds, rollType, rarityMatters, modifierValue, statRange, roll, seeded, protections, RESIST_STATS, attachmentMods, crystalStat, makeDrops, damageMix, oneIn, itemLevel };
});
