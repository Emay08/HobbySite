// GoatBots' live prices, shown exactly as GoatBots draws them (see web/lib/goatbots.js: the
// site copies their price pictures and never reads them). Fills every element with
// data-gb-name, data-gb-set, data-gb-foil and data-gb-field ("buy" or "sell"); an optional
// data-gb-label (e.g. "Japanese") picks between GoatBots' versions in the same set and
// finish, and data-gb-id (the MTGO ID) tells versions apart. One card's GoatBots page at a time; the server spaces them 3 seconds apart.
(function () {
  const cells = Array.from(document.querySelectorAll('[data-gb-name]'));
  if (!cells.length) return;
  const byName = new Map();
  for (const el of cells) {
    const n = el.dataset.gbName;
    if (!byName.has(n)) byName.set(n, []);
    byName.get(n).push(el);
  }
  const words = (s) => String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

  function shape(svg) {
    const span = document.createElement('span');
    span.className = 'gb-shape';
    span.innerHTML = svg; // rebuilt server-side from path outlines only
    return span;
  }

  // GoatBots' variant words ("Foil Retro", "Japanese", "Borderless") without the finish;
  // none left means their regular version
  const variantWords = (r) => words(r.variant).filter((w) => w !== 'foil' && w !== 'regular');

  const labelSet = (label) => new Set(words(label).map((w) => w.replace(/s$/, '')));
  const fits = (r, label) => variantWords(r).every((w) => label.has(w.replace(/s$/, '')));

  /**
   * Matches GoatBots' rows to every version of one card on the page at once, so two versions
   * in the same set and finish ("Foil Borderless" and "Foil First Place") each get their own
   * row: a version takes the row that explains the most of its label, a row two versions both
   * want stays open, and a single version left with a single row takes it. Returns
   * Map(version key → rows); more than one row means they couldn't be told apart.
   */
  function assign(rows, els) {
    const groups = new Map(); // "SET|foil" → Map(version key → label words)
    const keyOf = (el) => el.dataset.gbId || `${el.dataset.gbSet}|${el.dataset.gbFoil}|${el.dataset.gbLabel || ''}`;
    for (const el of els) {
      const g = `${String(el.dataset.gbSet || '').toUpperCase()}|${el.dataset.gbFoil === '1' ? 1 : 0}`;
      if (!groups.has(g)) groups.set(g, new Map());
      groups.get(g).set(keyOf(el), labelSet(el.dataset.gbLabel));
    }
    const out = new Map();
    for (const [g, versions] of groups) {
      const [set, foil] = g.split('|');
      let free = rows.filter((r) => r.set === set && r.foil === (foil === '1'));
      let open = [...versions.keys()];
      if (free.length <= 1) {
        for (const k of open) out.set(k, free);
        continue;
      }
      for (let progress = true; progress && open.length && free.length; ) {
        progress = false;
        const claims = new Map(); // row → version keys that want it
        for (const k of open) {
          const label = versions.get(k);
          if (!label.size) continue;
          const f = free.filter((r) => fits(r, label)).sort((a, b) => variantWords(b).length - variantWords(a).length);
          if (f.length && (f.length === 1 || variantWords(f[0]).length > variantWords(f[1]).length)) {
            if (!claims.has(f[0])) claims.set(f[0], []);
            claims.get(f[0]).push(k);
          }
        }
        for (const [row, ks] of claims) {
          if (ks.length !== 1) continue;
          out.set(ks[0], [row]);
          open = open.filter((k) => k !== ks[0]);
          free = free.filter((r) => r !== row);
          progress = true;
        }
        if (open.length === 1 && free.length === 1) {
          out.set(open[0], free);
          open = [];
          progress = true;
        }
      }
      // whatever is left: the rows that still fit the label (or all that are left)
      for (const k of open) {
        const label = versions.get(k);
        const f = label.size ? free.filter((r) => fits(r, label)) : [];
        out.set(k, f.length ? f : free);
      }
    }
    return { out, keyOf };
  }

  const LEVEL = { high: 'High', medium: 'Medium', low: 'Low', out: 'Out' };

  function fill(el, data, match) {
    el.textContent = '';
    if (!data.ok) {
      el.textContent = '!';
      el.title = data.error || 'no answer from GoatBots';
      return;
    }
    const cands = match.out.get(match.keyOf(el)) || [];
    if (!cands.length) {
      el.textContent = '—';
      el.title = 'Not on GoatBots';
      return;
    }
    const field = ['sell', 'stock'].includes(el.dataset.gbField) ? el.dataset.gbField : 'buy';
    // Rows that couldn't be told apart (rare) show each price, with GoatBots' name in the tooltip
    const names = cands.map((c) => c.label).join(' / ');
    // (side by side on one line, so they never spill into the row below)
    cands.forEach((c, i) => {
      if (i) el.append(Object.assign(document.createElement('span'), { className: 'gb-or muted', textContent: ' / ' }));
      const line = document.createElement('span');
      line.className = 'gb-line';
      if (cands.length > 1) line.title = c.label;
      if (field === 'stock') {
        const st = c.stock || {};
        const span = document.createElement('span');
        span.className = 'gb-stock lvl-' + (st.level || 'none');
        // GoatBots publishes a level and how many of its bots hold the card, not a count
        const spread = (String(st.bots || '').match(/^(All|Most|Several|Few) Bots$/i) || [])[1];
        span.textContent = (LEVEL[st.level] || '—') + (spread && cands.length === 1 ? ` · ${spread.toLowerCase()} bots` : '');
        span.title = `GoatBots stock: ${LEVEL[st.level] || 'unknown'}${st.bots ? ' · ' + st.bots : ''} (GoatBots doesn't publish a count)`;
        line.append(span);
      } else if (c[field] && c[field].svg) line.append(shape(c[field].svg));
      else line.append((c[field] && c[field].text) || '—');
      el.append(line);
    });
    if (field !== 'stock') el.title = `GoatBots ${field === 'buy' ? 'buys at (what they pay you)' : 'sells at'}, live, as drawn on their site${cands.length > 1 ? ` (couldn't tell apart: ${names})` : ''}`;
    if (cands.length === 1 && cands[0].img) useGoatbotsImage(el.closest('tr'), cands[0].img);
  }

  // Versions Scryfall has no image of (MTGO-only printings): use GoatBots' image of that version.
  const failed = new WeakSet();
  document.addEventListener(
    'error',
    (ev) => {
      const img = ev.target;
      if (img && img.tagName === 'IMG') {
        failed.add(img);
        const tr = img.id === 'card-art' ? document.querySelector('tr.version-row.selected') : img.closest('tr');
        if (tr && tr.dataset.gbImg) {
          if (img.id === 'card-art') {
            img.src = tr.dataset.gbImg;
            img.dataset.preview = tr.dataset.gbImg;
          } else swapImages(tr);
        }
      }
    },
    true
  );
  function useGoatbotsImage(tr, url) {
    if (!tr || tr.dataset.gbImg) return;
    tr.dataset.gbImg = url;
    const thumb = tr.querySelector('img.ver-thumb');
    if (tr.dataset.noScryfall || (thumb && failed.has(thumb)) || tr.querySelector('.ver-thumb-none')) swapImages(tr);
  }
  function swapImages(tr) {
    const url = tr.dataset.gbImg;
    if (!url || tr.dataset.gbSwapped) return;
    tr.dataset.gbSwapped = '1';
    if (tr.dataset.img !== undefined) tr.dataset.img = url;
    if (tr.dataset.large !== undefined) tr.dataset.large = url;
    tr.querySelectorAll('[data-preview]').forEach((el) => (el.dataset.preview = url));
    let thumb = tr.querySelector('.ver-thumb');
    if (thumb && thumb.tagName !== 'IMG') {
      const img = document.createElement('img');
      img.className = 'ver-thumb';
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      img.dataset.preview = url;
      thumb.replaceWith(img);
      thumb = img;
    }
    if (thumb) {
      thumb.src = url;
      thumb.title = "Image from GoatBots (Scryfall doesn't have this printing)";
    }
    // the big image at the top shows this version: refresh it
    const main = document.getElementById('card-art');
    if (main && tr.classList.contains('selected') && (failed.has(main) || tr.dataset.noScryfall)) {
      main.src = url;
      main.dataset.preview = url;
    }
  }

  (async () => {
    for (const [name, els] of byName) {
      let data;
      try {
        const res = await fetch('/mtgo/api/goatbots?name=' + encodeURIComponent(name), { headers: { Accept: 'application/json' }, credentials: 'same-origin' });
        data = res.ok ? await res.json() : { ok: false, error: `HTTP ${res.status}` };
      } catch (err) {
        data = { ok: false, error: 'no answer' };
      }
      const match = data.ok ? assign(data.rows || [], els) : null;
      for (const el of els) fill(el, data, match);
    }
  })();
})();
