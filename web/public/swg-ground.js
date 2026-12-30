/* SWG Loot page: every ground loot item next to everything that can give it.
 * Data: /swg/api/ground (scripts/swg-import-ground.js). Math: swg-ground-calc.js. */
(function () {
  'use strict';
  const C = window.SwgGroundCalc;
  const $ = (id) => document.getElementById(id);

  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat(3)) if (c != null && c !== false) n.append(c);
    return n;
  }
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const num = (v, d = 0) => v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: d });

  const CATS = [['weapon', 'Weapons'], ['armor', 'Armor'], ['clothing', 'Clothing'], ['attachment', 'Attachments'], ['component', 'Components'], ['crystal', 'Crystals'], ['schematic', 'Schematics'], ['consumable', 'Consumables'], ['collectible', 'Collectibles'], ['decoration', 'Decoration'], ['deed', 'Deeds'], ['resource', 'Resources'], ['ship', 'Ship parts'], ['quest', 'Quest items'], ['junk', 'Junk'], ['misc', 'Other']];
  const CAT_ONE = { weapon: 'Weapon', armor: 'Armor', clothing: 'Clothing', attachment: 'Attachment', component: 'Component', crystal: 'Crystal', schematic: 'Schematic', consumable: 'Consumable', collectible: 'Collectible', decoration: 'Decoration', deed: 'Deed', resource: 'Resource', ship: 'Ship part', quest: 'Quest item', junk: 'Junk', misc: 'Other' };
  const KINDS = [['mob', 'Mobs'], ['container', 'Containers'], ['quest', 'Quests and scripts'], ['cube', 'Mustafar cube']];
  const KIND_ONE = { mob: 'Mob', container: 'Container', quest: 'Quest reward', cube: 'Combining cube pieces' };
  const TYPES = [['creature', 'Creatures'], ['humanoid', 'Humanoids'], ['mechanical', 'Mechanical']];
  const TIER_LABEL = { normal: 'Normal', yellow: 'Yellow', exceptional: 'Exceptional', legendary: 'Legendary' };
  const AP = ['None', 'Light', 'Medium', 'Heavy'];
  const DOT = ['', 'Poison', 'Disease', 'Fire', 'Bleeding'];
  const HAM = ['Health', 'Strength', 'Constitution', 'Action', 'Quickness', 'Stamina', 'Mind', 'Focus', 'Willpower'];
  const UNKNOWN = -1;

  let data, drops;
  let mixes = []; // per source: Map(item → chance)
  let givers = []; // per item: [source, …]
  const state = {
    item: null, src: null, tier: 'normal',
    planets: new Set(), kinds: new Set(), cats: new Set(), types: new Set(),
    noJunk: false, questOnly: false, type: '', dt: '', ap: '', q: [], sq: [], lmin: null, lmax: null,
  };

  const nfsOn = () => !window.SwgNfs || window.SwgNfs.on();
  const planetName = (p) => (p === 'yavin4' ? 'Yavin 4' : cap(p));
  const planetNames = (s) => s.p.map((p) => planetName(data.planets[p]));

  // ---------- which rows show ----------

  const words = (q) => q.toLowerCase().split(/\s+/).filter(Boolean);
  const hasAll = (text, ws) => ws.every((w) => text.includes(w));

  /** Shared filters: planet, kind of source, NFS content */
  function sourceShared(s) {
    if (s.nfs && !nfsOn()) return false;
    if (state.kinds.size && !state.kinds.has(s.k)) return false;
    if (state.planets.size && !(s.p.length ? s.p.some((p) => state.planets.has(p)) : state.planets.has(UNKNOWN))) return false;
    return true;
  }
  function itemOk(it) {
    if (!it || (it.nfs && !nfsOn())) return false;
    if (state.cats.size && !state.cats.has(it.c)) return false;
    if (state.noJunk && it.c === 'junk') return false;
    if (state.questOnly && !it.questOnly) return false;
    if (state.type && it.t !== state.type) return false;
    if (state.dt && it.dt !== state.dt) return false;
    if (state.ap !== '' && it.ap !== Number(state.ap)) return false;
    return hasAll(it.text, state.q);
  }
  function sourceOk(s) {
    if (state.types.size && !state.types.has(s.ty)) return false;
    if (state.lmin != null && s.l < state.lmin) return false;
    if (state.lmax != null && s.l > state.lmax) return false;
    return hasAll(s.text, state.sq);
  }

  function visibleItems() {
    const out = [];
    if (state.src != null) {
      for (const [i, p] of mixes[state.src]) if (itemOk(data.items[i])) out.push([i, p]);
      return out.sort((a, b) => b[1] - a[1] || data.items[a[0]].n.localeCompare(data.items[b[0]].n));
    }
    data.items.forEach((it, i) => {
      if (itemOk(it) && givers[i].some((s) => sourceShared(data.sources[s]))) out.push([i, null]);
    });
    return out.sort((a, b) => data.items[a[0]].n.localeCompare(data.items[b[0]].n) || data.items[a[0]].id.localeCompare(data.items[b[0]].id));
  }
  // data.sources is already sorted by level, highest first
  function visibleSources() {
    const pool = state.item != null ? givers[state.item] : data.sources.keys();
    const out = [];
    for (const i of pool) if (sourceShared(data.sources[i]) && sourceOk(data.sources[i])) out.push([i, state.item != null ? mixes[i].get(state.item) : null]);
    return out;
  }

  // ---------- lists ----------

  const CHUNK = 150;
  /** Fills a list a chunk at a time as it is scrolled. */
  function makeList(ul, rowOf, onPick) {
    let rows = [];
    let shown = 0;
    const more = () => {
      const frag = document.createDocumentFragment();
      for (const r of rows.slice(shown, shown + CHUNK)) frag.append(rowOf(r));
      shown = Math.min(rows.length, shown + CHUNK);
      ul.append(frag);
    };
    ul.addEventListener('scroll', () => {
      if (shown < rows.length && ul.scrollTop + ul.clientHeight > ul.scrollHeight - 600) more();
    });
    const pick = (e) => {
      const li = e.target.closest('[data-i]');
      if (li) onPick(Number(li.dataset.i));
    };
    ul.addEventListener('click', pick);
    ul.addEventListener('keydown', (e) => {
      const li = e.target.closest('[data-i]');
      if (!li) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const i = li.dataset.i;
        pick(e);
        const again = ul.querySelector(`[data-i="${i}"]`);
        if (again) again.focus();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const to = e.key === 'ArrowDown' ? li.nextElementSibling : li.previousElementSibling;
        if (to && to.dataset.i) { li.tabIndex = -1; to.tabIndex = 0; to.focus(); }
      }
    });
    return (next, empty, keepScroll, selected) => {
      const top = ul.scrollTop;
      const at = next.findIndex((r) => r[0] === selected);
      const want = Math.max(keepScroll ? shown : 0, at + 1);
      rows = next;
      shown = 0;
      ul.replaceChildren();
      if (!rows.length) { ul.append(el('li', { class: 'lt-empty muted small' }, empty)); return; }
      do more(); while (shown < want && shown < rows.length);
      const start = ul.querySelector('.on') || ul.firstElementChild;
      start.tabIndex = 0;
      ul.scrollTop = keepScroll ? top : 0;
      // the list was re-sorted or filtered around the selected row: keep it in sight
      const sel = ul.querySelector('.on');
      if (sel) {
        const y = sel.offsetTop - ul.offsetTop;
        if (y < ul.scrollTop || y + sel.offsetHeight > ul.scrollTop + ul.clientHeight) ul.scrollTop = Math.max(0, y - ul.clientHeight / 2);
      }
    };
  }

  function itemRow([i, p]) {
    const it = data.items[i];
    const on = i === state.item;
    const bits = [it.t && it.t !== CAT_ONE[it.c] ? it.t : CAT_ONE[it.c]];
    if (it.c === 'weapon') bits.push(`${cap(it.dt)}, AP ${AP[it.ap].toLowerCase()}`);
    if (it.questOnly) bits.push('Quest reward');
    if (it.dup) bits.push(it.id.replace(/^obj:.*\//, ''));
    const n = givers[i].length;
    return el('li', { class: 'gd-row' + (on ? ' on' : ''), role: 'option', 'aria-selected': String(on), tabindex: -1, 'data-i': i },
      el('span', { class: 'nm' }, it.n),
      el('span', { class: 'meta' }, bits.join(' · ')),
      el('span', { class: 'end' }, p != null ? C.oneIn(p) : `${num(n)} source${n === 1 ? '' : 's'}`));
  }
  function sourceRow([i, p]) {
    const s = data.sources[i];
    const on = i === state.src;
    const bits = [s.k === 'mob' ? cap(s.ty) : KIND_ONE[s.k], s.p.length > 4 ? `${s.p.length} planets` : planetNames(s).join(', ') || 'Planet unknown'];
    if (s.fa) bits.push(s.fa);
    if (s.dup) bits.push(s.id.replace(/^\w+:/, ''));
    return el('li', { class: 'gd-row gd-srow' + (on ? ' on' : ''), role: 'option', 'aria-selected': String(on), tabindex: -1, 'data-i': i },
      el('span', { class: 'lvl', title: 'CLVL' }, s.l ? String(s.l) : '—'),
      el('span', { class: 'nm' }, s.n),
      el('span', { class: 'meta' }, bits.join(' · ')),
      p != null ? el('span', { class: 'end' }, C.oneIn(p)) : null);
  }

  // ---------- item tile ----------

  /** "87 – 473"; one value when both ends round to the same */
  function span(a, b, d, unit = '') {
    const x = num(a, d), y = num(b, d);
    return x === y ? x + unit : `${x} – ${y}${unit}`;
  }
  const signed = (v) => (v >= 0 ? '+' : '') + num(v);

  const STAT_LABEL = { armor_integrity: 'Condition', armor_health_encumbrance: 'Health encumbrance', armor_action_encumbrance: 'Action encumbrance', armor_mind_encumbrance: 'Mind encumbrance', mindamage: 'Minimum damage', maxdamage: 'Maximum damage', attackspeed: 'Attack speed', woundchance: 'Wound chance', attackhealthcost: 'Health cost', attackactioncost: 'Action cost', attackmindcost: 'Mind cost', hitpoints: 'Condition', usecount: 'Uses', quantity: 'Quantity', power: 'Power', charges: 'Charges', area: 'Area', range: 'Range', potency: 'Potency', duration: 'Duration', armor_effectiveness: 'Base effectiveness', armor_special_effectiveness: 'Special effectiveness', zerorangemod: 'Accuracy, point blank', midrangemod: 'Accuracy, ideal range', maxrangemod: 'Accuracy, maximum range' };
  const HIDE = new Set(['armor_rating', 'armor_special_type', 'armor_special_integrity', 'hit_points', 'roundsused', 'color', 'zerorange', 'midrange', 'maxrange', 'skillmodmin', 'forcecost']);
  const UNIT = { woundchance: '%' };
  const label = (k) => STAT_LABEL[k] || cap(k.replace(/_/g, ' ').replace(/effectiveness$/, ' effectiveness'));

  /** Median of many rolls of this item from this source */
  function typical(it, s) {
    if (!s || !s.l || state.tier === 'normal' || !C.rarityMatters(it)) return null;
    const rng = C.seeded(it.id + '|' + s.id + '|' + state.tier);
    const rolls = [];
    for (let i = 0; i < 1201; i++) rolls.push(C.roll(it, s.l, state.tier, rng));
    return (f) => rolls.map(f).sort((a, b) => a - b)[600];
  }

  function itemTile() {
    const box = $('gd-item');
    if (state.item == null) {
      box.replaceChildren(el('p', { class: 'gd-empty' }, 'Pick a loot item to see its stats and what gives it.'));
      return;
    }
    const it = data.items[state.item];
    const s = state.src != null ? data.sources[state.src] : null;
    const tier = state.tier;
    const typ = typical(it, s);
    const v = {};
    for (const r of it.s || []) v[r[0]] = r;
    const range = (k) => C.statRange(it, v[k], tier);
    const rows = [];
    const row = (name, value, t, up) => rows.push(el('tr', null, el('th', { scope: 'row' }, name), el('td', { class: up ? 'up' : null }, value), typ ? el('td', { class: 'typ' }, t == null ? '' : t) : null));
    const stat = (k, opts = {}) => {
      if (!v[k]) return;
      const [a, b] = range(k);
      const d = opts.d != null ? opts.d : v[k][3];
      const boosted = Math.abs(b - v[k][2]) > 1e-6 && Math.abs(b - v[k][1]) > 1e-6;
      const moves = typ && a !== b;
      row(opts.label || label(k), span(a, b, d, UNIT[k] || ''), moves ? num(typ((x) => x[k]), d) + (UNIT[k] || '') : null, boosted);
    };
    const accuracy = (mod, at, name) => { if (v[mod]) row(name, `${signed(v[mod][1])} at ${num(v[at] ? v[at][1] : 0)}m`); };
    const condition = (k) => {
      if (!v[k]) return;
      const [a, b] = range(k);
      row('Condition', span(a, b, 0), typ && a !== b ? num(typ((x) => x[k])) : null);
    };
    const notes = [];

    if (it.c === 'weapon') {
      row('Damage type', cap(it.dt));
      row('Armor piercing', AP[it.ap]);
      stat('mindamage');
      stat('maxdamage');
      stat('attackspeed', { d: 1 });
      stat('woundchance', { d: 1 });
      accuracy('zerorangemod', 'zerorange', 'Accuracy, point blank');
      accuracy('midrangemod', 'midrange', 'Accuracy, ideal range');
      accuracy('maxrangemod', 'maxrange', 'Accuracy, maximum range');
      stat('attackhealthcost', { d: 0 });
      stat('attackactioncost', { d: 0 });
      stat('attackmindcost', { d: 0 });
      if (it.force) row('Force cost', num(it.force, 1));
      if (it.area) row('Area', num(it.area) + 'm');
      condition('hitpoints');
      if (it.cert) row('Certification', it.cert);
    } else if (it.c === 'armor') {
      row('Armor rating', AP[it.rating || 0]);
      const ends = [0, 1].map((e) => C.protections(it, Object.fromEntries((it.s || []).map((r) => [r[0], range(r[0])[e]]))));
      if (ends[0]) {
        for (const [type, own] of C.RESIST_STATS) {
          const [a, b] = [ends[0][type], ends[1][type]];
          const weak = (it.vuln || []).includes(type);
          if (weak && !a && !b) row(cap(type), 'Vulnerable');
          else row(cap(type) + (weak || v[own] ? ' (special)' : ''), span(a, b, 0, '%'), typ && a !== b ? num(typ((x) => C.protections(it, x)[type])) + '%' : null);
        }
      }
      for (const k of ['armor_health_encumbrance', 'armor_action_encumbrance', 'armor_mind_encumbrance']) stat(k, { d: 0 });
      condition('armor_integrity');
    } else if (it.c === 'attachment') {
      const levels = levelsOf(state.item, s);
      const m = levels.map((l) => C.attachmentMods(l, tier));
      row('Skill mod bonus', span(Math.min(...m.map((x) => x.min)), Math.max(...m.map((x) => x.max)), 0).replace(/^/, '+'));
      row('Number of skill mods', span(1, Math.max(...m.map((x) => x.count)), 0));
      notes.push('Which skills is random. The bonus depends on the level of what drops it' + (s ? '.' : '; pick a source to narrow it down.'));
    } else if (it.c === 'crystal' && data.crystals) {
      const pearl = /pearl/i.test(it.t || '');
      const stats = pearl ? data.crystals.pearl : data.crystals.crystal;
      const power = v.color && v.color[2] >= 31;
      const levels = levelsOf(state.item, s);
      const show = (k, name, d) => {
        if (!stats[k]) return;
        const all = levels.map((l) => C.crystalStat(stats[k], l));
        const down = stats[k][0] > stats[k][1];
        const lo = (down ? Math.max : Math.min)(...all.map((x) => x[0]));
        const hi = (down ? Math.min : Math.max)(...all.map((x) => x[1]));
        row(name, span(lo, hi, d));
      };
      if (power) {
        show('damage', 'Damage', 0);
        show('attackspeed', 'Attack speed', 2);
        show('healthsac', 'Health cost', 0);
        show('actionsac', 'Action cost', 0);
        show('mindsac', 'Mind cost', 0);
        show('forcecost', 'Force cost', 1);
        show('woundchance', 'Wound chance', 0);
      } else row('Kind', 'Color crystal');
      show('hitpoints', 'Condition', 0);
      notes.push('Crystal stats depend on the level of what drops them, not on the quality buttons.');
    } else {
      for (const r of it.s || []) if (!HIDE.has(r[0])) stat(r[0]);
      if (it.re) row('Reverse engineering level', String(it.re));
      if (it.c === 'ship') notes.push(el('span', null, 'Ship part stats are on the ', el('a', { href: '/swg/loot' }, 'Ship Loot'), ' page.'));
    }

    for (const [name, val] of it.m || []) row(name, signed(val));
    if (it.dot) {
      const r = (k) => (it.dot[k] ? span(it.dot[k][0], it.dot[k][1], 0) : '?');
      const pool = it.dot.attribute && it.dot.attribute[0] === it.dot.attribute[1] ? HAM[it.dot.attribute[0]] : 'random pool';
      row(DOT[it.dot.type] + ' (built in)', `${r('strength')} ${pool ? pool.toLowerCase() : ''}, ${r('duration')}s, potency ${r('potency')}`);
    }
    if (it.lv && it.lv[0] >= 1) notes.push('Never drops with plain stats, so Normal doesn’t apply.');
    if (it.fixed) notes.push('Handed over by a script with its stock stats.');
    else if (C.rarityMatters(it)) {
      if (tier === 'normal') notes.push('Normal drops always have these base stats. Pick a quality on the source tile to see how far they can go.');
      else notes.push('From the base stat to the best possible roll; not every stat improves on every drop.' + (typ ? ' Typical is the middle of 1,200 simulated drops.' : ' Pick a source for typical values.'));
      if ((it.c === 'weapon' || it.c === 'armor') && (!s || s.k !== 'quest')) notes.push('Drops arrive with up to a third of their condition worn away.');
    }
    if (it.rdot != null) notes.push(it.rdot === 0 ? 'Always has a random damage over time effect.' : 'Can also roll a random damage over time effect or skill mods.');

    const all = givers[state.item];
    const chance = s ? mixes[state.src].get(state.item) : null;
    const tags = [el('span', { class: 'gd-tag' }, CAT_ONE[it.c])];
    if (it.t && it.t !== CAT_ONE[it.c]) tags.push(el('span', { class: 'gd-tag' }, it.t));
    if (it.questOnly) tags.push(el('span', { class: 'gd-tag quest', title: 'No attackable mob drops this' }, 'Quest reward only'));
    if (it.nfs) tags.push(el('span', { class: 'gd-tag nfs' }, 'NFS'));

    box.replaceChildren(
      head(it.n, tags, () => pickItem(state.item)),
      el('div', { class: 'gd-tile-body' },
        el('p', { class: 'small muted' }, chance ? `${C.oneIn(chance)} from ${s.n}` : `${num(all.length)} known source${all.length === 1 ? '' : 's'}`),
        rows.length
          ? el('table', { class: 'gd-stats' },
            typ ? el('thead', null, el('tr', null, el('th', null, TIER_LABEL[tier]), el('th', null, 'Possible'), el('th', null, 'Typical'))) : null,
            el('tbody', null, rows))
          : el('p', { class: 'muted small' }, 'No stats in the server files.'),
        it.rec ? [el('h3', { class: 'gd-h' }, it.rec.length === 1 ? 'Cube recipe' : 'Cube recipes'), it.rec.map((x) => el('p', { class: 'gd-specials' }, x))] : null,
        notes.map((n) => el('p', { class: 'muted small gd-note' }, n))));
  }
  function levelsOf(i, s) {
    if (s) return [s.l];
    const ls = givers[i].map((x) => data.sources[x].l);
    return [Math.min(...ls), Math.max(...ls)];
  }
  function head(name, tags, clear) {
    return el('div', { class: 'gd-tile-head' },
      el('div', null, el('h2', null, name), el('div', { class: 'gd-tags' }, tags)),
      el('button', { class: 'link small', type: 'button', onclick: clear, 'aria-label': 'Deselect ' + name }, 'Deselect'));
  }

  // ---------- source tile ----------

  const RES_ORDER = ['kinetic', 'energy', 'blast', 'heat', 'cold', 'electricity', 'acid', 'stun', 'lightsaber'];
  function resistCell(name, v) {
    let text, cls = null, title = null;
    if (v < 0) { text = 'Vulnerable'; cls = 'weak'; }
    else if (v > 100) { text = num(v - 100, 1) + '%'; cls = 'special'; title = 'Special protection'; }
    else text = v ? num(v, 1) + '%' : 'None';
    return el('div', { title }, el('span', null, cap(name)), el('span', { class: cls }, text));
  }
  function mixBlock(title, list, s) {
    const mix = C.damageMix(data, list, s.d);
    if (!mix.length) return [];
    return [
      el('h3', { class: 'gd-h' }, title),
      el('div', { class: 'gd-mix' }, mix.map((m) => el('div', { class: 'gd-mix-row' },
        el('span', { class: 'pct' }, num(m.share * 100, m.share < 0.1 ? 1 : 0) + '%'),
        el('span', null, `${cap(m.type)}, AP${m.ap}`),
        el('span', { class: 'dmg' }, span(m.min, m.max, 0)),
        el('span', { class: 'wpns' }, m.weapons.join(', '))))),
    ];
  }

  function sourceTile() {
    const box = $('gd-src');
    const s = state.src != null ? data.sources[state.src] : null;
    const it = state.item != null ? data.items[state.item] : null;
    const odds = s ? C.tierOdds(s.l, !!(it && it.lv && it.lv[0] >= 1)) : null;
    const tiers = el('div', { class: 'gd-tiers', role: 'group', 'aria-label': 'Quality of the drop' }, C.TIERS.map((t) => {
      const none = odds && !odds[t] && t !== 'normal';
      return el('button', { type: 'button', class: 'gd-tier', 'aria-pressed': String(state.tier === t), disabled: none, title: none ? 'Not possible at level 0' : null, onclick: () => { state.tier = t; itemTile(); sourceTile(); } },
        TIER_LABEL[t], el('small', null, odds ? C.oneIn(odds[t]) : ' '));
    }));
    if (!s) {
      box.replaceChildren(el('p', { class: 'gd-empty' }, 'Pick a source to see its stats, what it drops and how likely each quality is.'), tiers);
      return;
    }
    const tags = [el('span', { class: 'gd-tag' + (s.k === 'quest' ? ' quest' : '') }, s.k === 'mob' ? cap(s.ty) : KIND_ONE[s.k])];
    if (s.fa) tags.push(el('span', { class: 'gd-tag' }, s.fa));
    for (const f of s.f || []) tags.push(el('span', { class: 'gd-tag' }, cap(f)));
    if (s.nfs) tags.push(el('span', { class: 'gd-tag nfs' }, 'NFS'));

    const rows = [];
    const row = (k, v) => rows.push(el('tr', null, el('th', { scope: 'row' }, k), el('td', null, v)));
    row('CLVL', s.pl ? `Your level (shown for ${s.l}, the highest)` : s.l ? String(s.l) : 'Not set');
    const extra = [];
    if (s.k === 'mob') {
      row('Health, action and mind', span(s.h[0], s.h[1], 0) + ' each');
      row('Accuracy (chanceHit)', num(s.hit, 2));
      row('Base damage', span(s.d[0], s.d[1], 0));
      if (s.sm) row('Special attack damage', '× ' + num(s.sm, 2));
      row('Armor', AP[s.ar] || String(s.ar));
    }
    row('Planets', (planetNames(s).join(', ') || 'Unknown') + (s.guess ? ' (from its folder; no spawn point found)' : ''));
    row(s.k === 'mob' ? 'Loot rolls' : 'Gives', s.k === 'cube' ? 'One item per recipe' : s.loot.every(([p]) => p === 1) ? 'Always' : s.loot.map(([p]) => num(p * 100, 1) + '%').join(' + '));
    if (s.k === 'mob') {
      if (s.r) extra.push(el('h3', { class: 'gd-h' }, 'Resistances'), el('div', { class: 'gd-res' }, RES_ORDER.map((n, i) => resistCell(n, s.r[i]))));
      const two = s.w[1] >= 0;
      extra.push(...mixBlock(two ? 'Damage, primary weapon' : 'Damage', s.w[0], s));
      if (two) extra.push(...mixBlock('Damage, secondary weapon', s.w[1], s));
      if (s.w[2] >= 0) extra.push(...mixBlock('Damage, thrown', s.w[2], s));
      const sp = [...new Set([...s.a[0], ...s.a[1]])].map((i) => data.attacks[i]);
      extra.push(el('h3', { class: 'gd-h' }, 'Special attacks'), el('p', { class: 'gd-specials' }, [...new Set(sp)].join(', ') || 'None'));
    }
    box.replaceChildren(
      head(s.n, tags, () => pickSource(state.src)),
      el('div', { class: 'gd-tile-body', tabindex: 0, role: 'group', 'aria-label': 'Stats' }, el('table', { class: 'gd-stats' }, el('tbody', null, rows)), extra),
      tiers);
  }

  // ---------- selection and drawing ----------

  let drawItems, drawSources;
  function lists(keepItems, keepSources) {
    const vi = visibleItems();
    const vs = visibleSources();
    drawItems(vi, state.src != null ? 'This source gives nothing that matches the filters.' : 'No loot matches the filters.', keepItems, state.item);
    drawSources(vs, state.item != null ? 'Nothing that gives this item matches the filters.' : 'No sources match the filters.', keepSources, state.src);
    $('gd-items-note').textContent = `${num(vi.length)}${state.src != null ? ' from the selected source' : ''}`;
    $('gd-srcs-note').textContent = `${num(vs.length)}${state.item != null ? ` ${vs.length === 1 ? 'gives' : 'give'} the selected item` : ''}`;
  }
  function usableTier() {
    if (state.src != null && state.tier !== 'normal' && !C.tierOdds(data.sources[state.src].l)[state.tier]) state.tier = 'normal';
  }
  function pickItem(i) {
    state.item = state.item === i ? null : i;
    itemTile();
    sourceTile();
    lists(true, false);
  }
  function pickSource(i) {
    state.src = state.src === i ? null : i;
    usableTier();
    itemTile();
    sourceTile();
    lists(false, true);
  }

  // ---------- filters ----------

  function chips(box, options, set, after) {
    box.replaceChildren(...options.map(([value, text]) => el('button', {
      type: 'button', class: 'gd-chip', 'aria-pressed': String(set.has(value)),
      onclick: (e) => {
        if (set.has(value)) set.delete(value); else set.add(value);
        e.currentTarget.setAttribute('aria-pressed', String(set.has(value)));
        after();
      },
    }, text)));
  }
  /** The type, damage and piercing menus follow the chosen categories */
  function subFilters() {
    const fill = (sel, key, all, opts) => {
      const show = opts.length > 1;
      sel.hidden = !show;
      if (!show || !opts.some(([v]) => String(v) === state[key])) state[key] = '';
      sel.replaceChildren(el('option', { value: '' }, all), ...opts.map(([v, t]) => el('option', { value: v }, t)));
      sel.value = state[key];
    };
    const of = data.items.filter((it) => it && state.cats.has(it.c) && (!it.nfs || nfsOn()));
    const uniq = (f) => [...new Set(of.map(f).filter((x) => x != null && x !== ''))].sort();
    fill($('gd-type'), 'type', 'Every type', uniq((it) => it.t).map((t) => [t, t]));
    fill($('gd-dt'), 'dt', 'Any damage type', uniq((it) => it.dt).map((t) => [t, cap(t)]));
    fill($('gd-ap'), 'ap', 'Any armor piercing', uniq((it) => it.ap).map((a) => [a, 'AP ' + AP[a].toLowerCase()]));
  }
  function drawFilters() {
    const redraw = () => lists(false, false);
    const used = new Set(data.sources.filter((s) => !s.nfs || nfsOn()).flatMap((s) => s.p));
    chips($('gd-planets'), [...data.planets.map((p, i) => [i, planetName(p)]).filter(([i]) => used.has(i)), [UNKNOWN, 'Unknown']], state.planets, redraw);
    chips($('gd-kinds'), KINDS.filter(([k]) => data.sources.some((s) => s.k === k && (!s.nfs || nfsOn()))), state.kinds, redraw);
    chips($('gd-types'), TYPES, state.types, redraw);
    const have = new Set(data.items.filter(Boolean).map((it) => it.c));
    chips($('gd-cats'), CATS.filter(([c]) => have.has(c)), state.cats, () => { subFilters(); redraw(); });
    subFilters();
  }
  function wire() {
    const on = (id, ev, f) => $(id).addEventListener(ev, f);
    const typed = (id, key) => {
      let t;
      on(id, 'input', () => { clearTimeout(t); t = setTimeout(() => { state[key] = words($(id).value); lists(false, false); }, 120); });
    };
    typed('gd-items-q', 'q');
    typed('gd-srcs-q', 'sq');
    on('gd-nojunk', 'change', (e) => { state.noJunk = e.target.checked; lists(false, true); });
    on('gd-questonly', 'change', (e) => { state.questOnly = e.target.checked; lists(false, true); });
    for (const k of ['type', 'dt', 'ap']) on('gd-' + k, 'change', (e) => { state[k] = e.target.value; lists(false, true); });
    for (const k of ['lmin', 'lmax']) on('gd-' + k, 'input', (e) => { state[k] = e.target.value === '' ? null : Number(e.target.value); lists(true, false); });
    on('gd-reset', 'click', () => {
      for (const k of ['planets', 'kinds', 'cats', 'types']) state[k].clear();
      Object.assign(state, { noJunk: false, questOnly: false, type: '', dt: '', ap: '', q: [], sq: [], lmin: null, lmax: null });
      for (const id of ['gd-items-q', 'gd-srcs-q', 'gd-lmin', 'gd-lmax']) $(id).value = '';
      for (const id of ['gd-nojunk', 'gd-questonly']) $(id).checked = false;
      drawFilters();
      lists(false, false);
    });
    document.addEventListener('swg:nfs', () => {
      const s = state.src != null && data.sources[state.src];
      const it = state.item != null && data.items[state.item];
      if (s && s.nfs && !nfsOn()) state.src = null;
      if (it && it.nfs && !nfsOn()) state.item = null;
      index();
      drawFilters();
      itemTile();
      sourceTile();
      lists(false, false);
    });
  }

  /** What gives each item, from the sources that are switched on */
  function index() {
    givers = data.items.map(() => []);
    data.sources.forEach((s, i) => {
      if (s.nfs && !nfsOn()) return;
      for (const item of mixes[i].keys()) givers[item].push(i);
    });
    data.items.forEach((it, i) => {
      if (!it) return;
      const kinds = new Set(givers[i].map((s) => data.sources[s].k));
      it.questOnly = kinds.has('quest') && !kinds.has('mob');
    });
  }

  async function start() {
    const res = await fetch('/swg/api/ground');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    data = await res.json();
    drops = C.makeDrops(data);
    mixes = data.sources.map((s) => drops.sourceMix(s));
    for (const it of data.items) if (it) it.text = [it.n, it.id.replace(/_/g, ' '), it.id, CAT_ONE[it.c], it.t, it.dt, it.ap != null ? 'ap' + it.ap + ' ' + AP[it.ap] : '', ...(it.m || []).map((m) => m[0])].join(' ').toLowerCase();
    for (const s of data.sources) s.text = [s.n, s.id.replace(/_/g, ' '), s.id, KIND_ONE[s.k], s.ty, s.fa, ...planetNames(s), ...(s.f || [])].join(' ').toLowerCase();
    index();
    const when = new Date(data.generatedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    const note = $('gd-source');
    if (data.source === 'SWGNFS') note.textContent = `SWGNFS server files, read ${when}`;
    else {
      note.classList.add('warn');
      note.textContent = `Showing ${data.source} data, not NFS yet. Run scripts/swg-import-ground.js to load the NFS files.`;
    }
    drawItems = makeList($('gd-items'), itemRow, pickItem);
    drawSources = makeList($('gd-srcs'), sourceRow, pickSource);
    wire();
    drawFilters();
    itemTile();
    sourceTile();
    lists(false, false);
  }
  start().catch((e) => {
    $('gd-source').textContent = 'The loot data didn’t load (' + e.message + '). Reload the page to try again.';
  });
})();
