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

  function pick(rows, el) {
    const set = String(el.dataset.gbSet || '').toUpperCase();
    const foil = el.dataset.gbFoil === '1';
    let cands = rows.filter((r) => r.set === set && r.foil === foil);
    if (cands.length > 1 && el.dataset.gbLabel) {
      const label = new Set(words(el.dataset.gbLabel));
      const fits = cands.filter((r) => words(r.variant).filter((w) => w !== 'foil').every((w) => label.has(w)));
      if (fits.length === 1) cands = fits;
    }
    return cands;
  }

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
    const field = el.dataset.gbField === 'sell' ? 'sell' : 'buy';
    for (const c of cands) {
      const line = document.createElement('div');
      line.className = 'gb-line';
      if (cands.length > 1) {
        const lbl = document.createElement('span');
        lbl.className = 'gb-label muted small';
        lbl.textContent = c.variant || c.label;
        line.append(lbl, ' ');
      }
      if (c[field] && c[field].svg) line.append(shape(c[field].svg));
      else line.append((c[field] && c[field].text) || '—');
      el.append(line);
    }
    el.title = `GoatBots ${field === 'buy' ? 'buys at (what they pay you)' : 'sells at'}, live, as drawn on their site`;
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
