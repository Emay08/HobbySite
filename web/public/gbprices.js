// GoatBots' live prices, shown exactly as GoatBots draws them (see web/lib/goatbots.js: the
// site copies their price pictures and never reads them). Fills every element with
// data-gb-name, data-gb-set, data-gb-foil and data-gb-field ("buy" or "sell"); an optional
// data-gb-label (e.g. "Japanese") picks between GoatBots' versions in the same set and
// finish. One card's GoatBots page at a time; the server spaces them 3 seconds apart.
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

  /** GoatBots' version(s) for this row: same set and finish, narrowed by the version label. */
  function pick(rows, el) {
    const set = String(el.dataset.gbSet || '').toUpperCase();
    const foil = el.dataset.gbFoil === '1';
    let cands = rows.filter((r) => r.set === set && r.foil === foil);
    // with no version label (Scryfall doesn't know the printing) there's nothing to go on: show each
    if (cands.length > 1 && words(el.dataset.gbLabel).length) {
      const label = new Set(words(el.dataset.gbLabel).map((w) => w.replace(/s$/, '')));
      const has = (w) => label.has(w.replace(/s$/, ''));
      // every one of GoatBots' words is in our label; prefer the one that explains the most of it
      const fits = cands.filter((r) => variantWords(r).every(has)).sort((a, b) => variantWords(b).length - variantWords(a).length);
      if (fits.length && (fits.length === 1 || variantWords(fits[0]).length > variantWords(fits[1]).length)) cands = [fits[0]];
    }
    return cands;
  }

  const LEVEL = { high: 'High', medium: 'Medium', low: 'Low', out: 'Out' };

  function fill(el, data) {
    el.textContent = '';
    if (!data.ok) {
      el.textContent = '!';
      el.title = data.error || 'no answer from GoatBots';
      return;
    }
    const cands = pick(data.rows, el);
    if (!cands.length) {
      el.textContent = '—';
      el.title = 'Not on GoatBots';
      return;
    }
    const field = ['sell', 'stock'].includes(el.dataset.gbField) ? el.dataset.gbField : 'buy';
    // Rows that couldn't be told apart (rare) show each price, with GoatBots' name in the tooltip
    const names = cands.map((c) => c.label).join(' / ');
    for (const c of cands) {
      const line = document.createElement(cands.length > 1 ? 'div' : 'span');
      line.className = 'gb-line';
      if (cands.length > 1) line.title = c.label;
      if (field === 'stock') {
        const st = c.stock || {};
        const span = document.createElement('span');
        span.className = 'gb-stock lvl-' + (st.level || 'none');
        span.textContent = LEVEL[st.level] || '—';
        span.title = `GoatBots stock: ${LEVEL[st.level] || 'unknown'}${st.bots ? ' · ' + st.bots : ''}`;
        line.append(span);
      } else if (c[field] && c[field].svg) line.append(shape(c[field].svg));
      else line.append((c[field] && c[field].text) || '—');
      el.append(line);
    }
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
      for (const el of els) fill(el, data);
    }
  })();
})();
