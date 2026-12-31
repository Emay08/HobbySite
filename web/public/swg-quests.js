/* SWG Quests page: every quest line, filtered, each expandable to its steps.
 * Data: /swg/api/quests (scripts/swg-import-quests.js). */
(function () {
  'use strict';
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
  const planetName = (p) => (p === 'yavin4' ? 'Yavin 4' : cap(p));

  const ANY = 'any'; // lines with no one starting planet
  const REPS = [['yes', 'Yes'], ['partly', 'Partly'], ['no', 'One time only']];
  const REP_TAG = { yes: 'Repeatable', partly: 'Partly repeatable', no: 'One time' };
  const SIDES = [['none', 'Either side'], ['imperial', 'Imperial'], ['rebel', 'Rebel']];
  const TYPES = [['ground', 'Ground quests'], ['space', 'Space'], ['instance', 'Dungeons and raids'], ['event', 'Server events']];
  const REWARDS = [['credits', 'Credits'], ['item', 'Items'], ['schematic', 'Schematics'], ['faction', 'Faction'], ['badge', 'Badges'], ['xp', 'XP and skills']];

  const rewardKind = (r) => (/^[\d,]+ credits|^credits|credits (for|per)|\bcredits and /i.test(r) ? 'credits' : /\bfaction\b/i.test(r) ? 'faction' : /^badge/i.test(r) ? 'badge' : /schematic/i.test(r) ? 'schematic'
    : /\bXP\b|\brank\b|^(After 10: )?(Combat Prowess|Heightened Senses|Enhanced Reflexes|Crafting Mastery),/.test(r) ? 'xp' : /^(opens|entry to)/i.test(r) ? 'other' : 'item');
  const creditsIn = (r) => { const m = /^([\d,]+) credits$/.exec(r); return m ? Number(m[1].replace(/,/g, '')) : 0; };

  let data;
  const open = new Set();
  const STEP = 5; // of the CLVL slider
  let top = 400; // its right-hand end

  // the sort you last picked, in this browser
  const SORT = 'high';
  const SORT_KEY = 'swg.quests.sort';
  const savedSort = () => { try { return localStorage.getItem(SORT_KEY); } catch { return null; } };
  const keepSort = (v) => { try { localStorage.setItem(SORT_KEY, v); } catch { /* storage blocked: the default next time */ } };

  const state = { q: '', types: new Set(), planets: new Set(), reps: new Set(), sides: new Set(), rewards: new Set(), lmin: null, lmax: null, nofight: false, ground: false, free: false, lock: false, reset: false, sort: SORT };
  const SETS = ['types', 'planets', 'reps', 'sides', 'rewards'];
  const FLAGS = ['nofight', 'ground', 'free', 'lock', 'reset'];

  const nfsOn = () => !window.SwgNfs || window.SwgNfs.on();
  const words = (q) => q.toLowerCase().replace(/['’]/g, '’').split(/\s+/).filter(Boolean);

  // ---------- filters ----------

  function lineOk(l) {
    if (l.nfs && !nfsOn()) return false;
    if (state.types.size && !l.types.some((t) => state.types.has(t))) return false;
    if (state.planets.size && !(l.planets.length ? l.planets.some((p) => state.planets.has(p)) : state.planets.has(ANY))) return false;
    if (state.reps.size && !state.reps.has(l.rep)) return false;
    if (state.sides.size && !state.sides.has(l.fac || 'none')) return false;
    if (state.rewards.size && ![...state.rewards].every((k) => l.kinds.has(k))) return false;
    if (state.nofight && (l.l || l.space)) return false;
    if (state.lmin != null && !(l.l >= state.lmin)) return false;
    if (state.lmax != null && l.l > state.lmax) return false;
    if (state.ground && l.space) return false;
    if (state.free && (l.req || l.fac)) return false;
    if (state.lock && !l.lock) return false;
    if (state.reset && !l.reset) return false;
    return words(state.q).every((w) => l.text.includes(w));
  }
  const byName = (a, b) => a.n.localeCompare(b.n);
  const ORDER = {
    name: byName,
    low: (a, b) => (a.l || 0) - (b.l || 0) || byName(a, b),
    high: (a, b) => (b.l || 0) - (a.l || 0) || (b.space || 0) - (a.space || 0) || byName(a, b),
    credits: (a, b) => b.credits - a.credits || byName(a, b),
  };

  // ---------- one quest line ----------

  const rewards = (list, cls) => el('span', { class: cls }, list.join(', '));

  function steps(q) {
    const out = [];
    let was = null;
    q.s.forEach((s) => {
      const same = s.g === was;
      const group = q.s.filter((x) => x.g === s.g).length > 1;
      was = s.g;
      out.push(el('li', { class: 'qs-step' + (same ? ' same' : '') },
        el('span', { class: 'qs-num' }, same ? '' : String(out.filter((x) => !x.classList.contains('same')).length + 1)),
        el('div', null,
          group && !same ? el('span', { class: 'qs-any' }, 'In any order') : null,
          el('span', null, s.t),
          s.rw ? rewards(s.rw, 'qs-rw') : null)));
    });
    return el('ol', { class: 'qs-steps' }, out);
  }

  function body(l) {
    const box = el('div', { class: 'qs-body' });
    const facts = [];
    const fact = (name, value) => { if (value) facts.push(el('div', null, el('dt', null, name), el('dd', null, value))); };
    fact('Starts with', [l.g, l.at, l.pos ? `at ${l.pos[0]}, ${l.pos[1]}` : ''].filter(Boolean).join(', '));
    fact('Starts on', l.planets.length ? l.planets.map(planetName).join(', ') : 'More than one planet');
    fact('Repeatable', l.rep === 'yes' ? 'Yes' : l.rep === 'partly' ? 'Partly: the parts marked below, or as the notes say' : 'No');
    fact('Reset by', l.reset ? `${l.reset}, once per character. It covers all of that keeper’s quests at once, and answering “continue as before” uses it up too` : null);
    fact('Lockout', l.lock);
    fact('Requires', [l.fac ? cap(l.fac) : '', l.req].filter(Boolean).join('; '));
    fact('Toughest opponent', l.l ? `CLVL ${l.l}${l.by ? ', in “' + l.by + '”' : ''}` : l.space ? 'Fights in space only' : 'No fighting');
    fact('Stake', l.wager);
    fact('Final reward', l.rw.join(', ') || 'None');
    box.append(el('dl', { class: 'qs-facts' }, facts));
    if (l.note) box.append(el('p', { class: 'qs-note small' }, l.note));
    let choosing = false;
    for (const q of l.q) {
      if (q.alt && !choosing) box.append(el('p', { class: 'qs-choice small' }, 'Pick one of these:'));
      choosing = !!q.alt;
      const plain = l.q.length === 1 && !q.w;
      box.append(el('section', { class: 'qs-quest' + (q.alt ? ' alt' : '') },
        plain ? null : el('h3', null, q.n, q.w ? el('small', null, ` from ${q.w}`) : null, q.rep && l.rep === 'partly' ? el('span', { class: 'gd-tag' }, 'Repeatable') : null),
        steps(q)));
    }
    return box;
  }

  /** The step or quest name a search hit, when the row itself doesn't show it */
  function hit(l) {
    const ws = words(state.q).filter((w) => !l.head.includes(w));
    if (!ws.length) return null;
    for (const q of l.q) for (const s of q.s) {
      const t = `${s.t}${s.rw ? ' → ' + s.rw.join(', ') : ''}`;
      if (ws.some((w) => t.toLowerCase().includes(w))) return `${l.q.length > 1 ? q.n + ': ' : ''}${t}`;
    }
    return null;
  }

  function row(l) {
    const where = l.planets.length > 3 ? `${l.planets.length} planets` : l.planets.map(planetName).join(', ') || 'More than one planet';
    const found = hit(l);
    const tag = (t, cls, title) => el('span', { class: 'gd-tag' + (cls ? ' ' + cls : ''), title }, t);
    const d = el('details', { class: 'qs-line', id: 'q-' + l.id, open: open.has(l.id) },
      el('summary', null,
        el('span', { class: 'qs-lvl' + (l.l ? '' : ' none'), title: l.l ? 'CLVL of the toughest opponent' : l.space ? 'Fights in space only' : 'No fighting' }, l.l ? String(l.l) : l.space ? 'Space' : '—'),
        el('span', { class: 'qs-main' },
          el('span', { class: 'qs-name' }, l.n),
          el('span', { class: 'qs-meta' }, [where, l.g].join(' · ')),
          found ? el('span', { class: 'qs-hit' }, found) : null),
        el('span', { class: 'qs-tags' },
          tag(REP_TAG[l.rep], l.rep === 'no' ? '' : 'good'),
          l.lock ? tag('Lockout', 'warn', l.lock) : null,
          l.fac ? tag(cap(l.fac)) : null,
          l.types.includes('instance') ? tag('Dungeon') : l.types.includes('event') ? tag('Event') : null,
          l.space && l.l ? tag('Space') : null,
          l.nfs ? tag('NFS', 'nfs') : null),
        el('span', { class: 'qs-final' }, l.rw.join(', ') || 'No final reward')));
    const fill = () => { if (d.open && !d.querySelector('.qs-body')) d.append(body(l)); };
    fill();
    d.addEventListener('toggle', () => {
      if (d.open) open.add(l.id); else open.delete(l.id);
      fill();
      expandLabel();
    });
    return d;
  }

  // ---------- drawing ----------

  let shown = [];
  const expandLabel = () => { $('qs-all').textContent = shown.length && shown.every((l) => open.has(l.id)) ? 'Collapse all' : 'Expand all'; };

  function draw() {
    const all = data.lines.filter((l) => !l.nfs || nfsOn());
    shown = all.filter(lineOk).sort(ORDER[state.sort]);
    $('qs-count').textContent = shown.length === all.length ? `${all.length} quest lines` : `${shown.length} of ${all.length} quest lines`;
    $('qs-list').replaceChildren(...(shown.length ? shown.map(row) : [el('p', { class: 'card muted' }, 'No quest lines match these filters.')]));
    $('qs-all').hidden = !shown.length;
    expandLabel();
    saveUrl();
  }

  function chips(box, options, set) {
    box.replaceChildren(...options.map(([value, text]) => el('button', {
      type: 'button', class: 'gd-chip', 'aria-pressed': String(set.has(value)),
      onclick: (e) => {
        if (set.has(value)) set.delete(value); else set.add(value);
        e.currentTarget.setAttribute('aria-pressed', String(set.has(value)));
        draw();
      },
    }, text)));
  }
  function drawFilters() {
    const live = data.lines.filter((l) => !l.nfs || nfsOn());
    const used = new Set(live.flatMap((l) => l.planets));
    for (const p of [...state.planets]) if (p !== ANY && !used.has(p)) state.planets.delete(p);
    chips($('qs-types'), TYPES, state.types);
    chips($('qs-planets'), [...[...used].sort().map((p) => [p, planetName(p)]), [ANY, 'More than one']], state.planets);
    chips($('qs-reps'), REPS, state.reps);
    chips($('qs-sides'), SIDES, state.sides);
    chips($('qs-rewards'), REWARDS, state.rewards);
    $('qs-q').value = state.q;
    drawSlider();
    for (const k of FLAGS) $('qs-' + k).checked = state[k];
    $('qs-sort').value = state.sort;
  }

  /** Two range inputs on one track; an end left at its stop doesn't filter */
  function drawSlider() {
    const lo = state.lmin == null ? 0 : state.lmin;
    const hi = state.lmax == null ? top : state.lmax;
    for (const [id, v] of [['qs-lmin', lo], ['qs-lmax', hi]]) {
      $(id).max = top;
      $(id).value = v;
      $(id).setAttribute('aria-valuetext', 'CLVL ' + v);
    }
    $('qs-fill').style.left = (100 * lo) / top + '%';
    $('qs-fill').style.right = 100 - (100 * hi) / top + '%';
    $('qs-lmin').style.zIndex = lo > top / 2 ? 3 : 2; // both at the right-hand end: the lower one has to be the one you can grab
    $('qs-lvals').textContent = state.lmin == null && state.lmax == null ? 'Any' : `${lo} to ${hi}`;
  }

  // ---------- the filters live in the address, so a filtered list can be bookmarked ----------

  function saveUrl() {
    const u = new URLSearchParams();
    if (state.q.trim()) u.set('q', state.q.trim());
    for (const k of SETS) if (state[k].size) u.set(k, [...state[k]].join(','));
    for (const k of ['lmin', 'lmax']) if (state[k] != null) u.set(k, state[k]);
    for (const k of FLAGS) if (state[k]) u.set(k, '1');
    if (state.sort !== SORT) u.set('sort', state.sort);
    const s = u.toString();
    history.replaceState(null, '', location.pathname + (s ? '?' + s : '') + location.hash);
  }
  function loadUrl() {
    const u = new URLSearchParams(location.search);
    state.q = u.get('q') || '';
    const known = { types: new Set(TYPES.map((x) => x[0])), planets: new Set([...data.planets, ANY]), reps: new Set(REPS.map((x) => x[0])), sides: new Set(SIDES.map((x) => x[0])), rewards: new Set(REWARDS.map((x) => x[0])) };
    for (const k of SETS) state[k] = new Set((u.get(k) || '').split(',').filter((v) => known[k].has(v)));
    for (const k of ['lmin', 'lmax']) state[k] = /^\d{1,3}$/.test(u.get(k) || '') ? Math.min(top, Math.round(Number(u.get(k)) / STEP) * STEP) : null;
    if (state.lmin === 0) state.lmin = null;
    if (state.lmax === top) state.lmax = null;
    if (state.lmin != null && state.lmax != null && state.lmin > state.lmax) state.lmin = null;
    for (const k of FLAGS) state[k] = u.get(k) === '1';
    state.sort = [u.get('sort'), savedSort()].find((v) => Object.hasOwn(ORDER, v || '')) || SORT;
  }

  function wire() {
    let t;
    $('qs-q').addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { state.q = $('qs-q').value; draw(); }, 120); });
    let frame;
    for (const k of ['lmin', 'lmax']) $('qs-' + k).addEventListener('input', (e) => {
      // the two ends can meet but not cross
      const v = k === 'lmin' ? Math.min(Number(e.target.value), state.lmax == null ? top : state.lmax) : Math.max(Number(e.target.value), state.lmin || 0);
      state[k] = v === (k === 'lmin' ? 0 : top) ? null : v;
      drawSlider();
      clearTimeout(frame);
      frame = setTimeout(draw, 60);
    });
    for (const k of FLAGS) $('qs-' + k).addEventListener('change', (e) => { state[k] = e.target.checked; draw(); });
    $('qs-sort').addEventListener('change', (e) => { state.sort = e.target.value; keepSort(state.sort); draw(); });
    $('qs-clear').addEventListener('click', () => {
      for (const k of SETS) state[k].clear();
      for (const k of FLAGS) state[k] = false;
      Object.assign(state, { q: '', lmin: null, lmax: null });
      drawFilters();
      draw();
    });
    $('qs-all').addEventListener('click', () => {
      const close = shown.every((l) => open.has(l.id));
      for (const l of shown) if (close) open.delete(l.id); else open.add(l.id);
      draw();
    });
    document.addEventListener('swg:nfs', () => { drawFilters(); draw(); });
  }

  function prepare(l) {
    l.types = l.t ? [].concat(l.t) : l.space ? (l.l ? ['ground', 'space'] : ['space']) : ['ground'];
    l.planets = l.ps || (l.p ? [l.p] : []);
    const all = l.q.flatMap((q) => q.s.flatMap((s) => s.rw || []));
    l.kinds = new Set([...all, ...l.rw].map(rewardKind));
    // alternatives: only the best-paid one counts
    const pay = (q) => q.s.reduce((n, s) => n + (s.rw || []).reduce((k, r) => k + creditsIn(r), 0), 0);
    const alts = l.q.filter((q) => q.alt);
    l.credits = l.q.filter((q) => !q.alt).reduce((n, q) => n + pay(q), 0) + (alts.length ? Math.max(...alts.map(pay)) : 0);
    l.head = [l.n, l.g, l.at, ...l.planets.map(planetName), ...l.rw].join(' ').toLowerCase().replace(/'/g, '’');
    l.text = [l.head, l.req, l.note, l.fac, l.lock, l.reset, l.by, ...l.q.flatMap((q) => [q.n, q.w, ...q.s.flatMap((s) => [s.t, ...(s.rw || [])])])].filter(Boolean).join(' ').toLowerCase().replace(/'/g, '’');
  }

  async function start() {
    const res = await fetch('/swg/api/quests');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    data = await res.json();
    data.lines.forEach(prepare);
    top = Math.ceil(Math.max(...data.lines.map((l) => l.l || 0)) / STEP) * STEP || top;
    const when = new Date(data.generatedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    $('qs-source').textContent = `SWGNFS server and game files, read ${when}`;
    loadUrl();
    const target = /^#q-/.test(location.hash) ? location.hash.slice(3) : null;
    if (target) open.add(target);
    drawFilters();
    draw();
    wire();
    if (target && $('q-' + target)) $('q-' + target).scrollIntoView();
  }
  start().catch((e) => {
    $('qs-source').classList.add('warn');
    $('qs-source').textContent = 'Could not load the quests: ' + e.message;
  });
})();
