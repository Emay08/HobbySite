// Chest page (your cards in the chest): fills in live GoatBots, Dojo and Cardhoarder buy prices, a couple of cards at a time
// so neither bot gets a burst of requests, and highlights the better offer.
(function () {
  const groups = Array.from(document.querySelectorAll('.sell-group'));
  const status = document.getElementById('sell-status');
  const totalCell = document.getElementById('sell-total');
  if (!status) return;
  if (!groups.length) {
    status.textContent = '';
    return;
  }

  const tix = (n) => (n == null ? '—' : `${Number(n).toFixed(n > 0 && n < 0.1 ? 3 : 2)} tix`);
  const key = (set, foil, n) => `${String(set || '').toUpperCase()}|${foil ? 1 : 0}|${String(n || '').replace(/^0+/, '').toLowerCase()}`;
  let done = 0;
  // The Vault browser extension (extension/) fetches Cardhoarder's live prices from your own
  // browser, since Cardhoarder refuses the site's server. Present → a button; absent → a hint.
  const hasExtension = () => document.documentElement.dataset.vaultCardhoarder === '1';
  let extState = '';
  const problems = { dojo: new Set(), cardhoarder: new Set() };

  function cell(td, price, src) {
    td.textContent = tix(price);
    if (src && !src.ok) {
      td.textContent = src.blocked ? '—' : '!';
      td.title = src.error || '';
    }
  }

  function link(href, text) {
    const a = document.createElement('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = text;
    return a;
  }

  function fill(group, data) {
    const ch = (data.vendors && data.vendors.cardhoarder) || { ok: false, error: data.disabled ? 'live prices are turned off' : 'no data' };
    const dj = (data.vendors && data.vendors.dojo) || { ok: false, error: data.disabled ? 'live prices are turned off' : 'no data' };
    if (!ch.ok && !hasExtension()) problems.cardhoarder.add(ch.blocked ? (ch.via === 'home' ? 'refusing hobbymini too' : 'blocks the site’s server; is the home runner on hobbymini running?') : ch.error);
    if (!dj.ok) problems.dojo.add(dj.error);
    const rows = Array.from(group.querySelectorAll('.sell-version'));
    // Dojo: set + foil + collector number; otherwise set + foil when that's unambiguous on both sides
    const djRows = dj.ok ? dj.rows : [];
    const perSetFoil = (set, foil) => rows.filter((r) => r.dataset.set === set && r.dataset.foil === (foil ? '1' : '0')).length;
    for (const tr of rows) {
      const foil = tr.dataset.foil === '1';
      const chRow = ch.ok ? ch.rows.find((r) => String(r.mtgoId) === tr.dataset.mtgo) : null;
      let djRow = null;
      if (dj.ok) {
        const byNum = tr.dataset.collector ? djRows.filter((r) => r.collector && key(r.set, r.foil, r.collector) === key(tr.dataset.set, foil, tr.dataset.collector)) : [];
        const bySet = djRows.filter((r) => String(r.set).toUpperCase() === tr.dataset.set.toUpperCase() && !!r.foil === foil);
        djRow = byNum.length === 1 ? byNum[0] : bySet.length === 1 && perSetFoil(tr.dataset.set, foil) === 1 ? bySet[0] : null;
      }
      const djTd = tr.querySelector('[data-vendor="dojo"]');
      const chTd = tr.querySelector('[data-vendor="cardhoarder"]');
      cell(djTd, djRow ? djRow.buy : null, dj);
      tr._offers = tr._offers || {};
      tr._offers.dojo = djRow ? djRow.buy : null;
      tr._djUrl = djRow && djRow.url;
      if (!tr._chFromExtension) {
        if (hasExtension() && !ch.ok) chTd.textContent = '…';
        else cell(chTd, chRow ? chRow.buy : null, ch);
        tr._offers.cardhoarder = chRow ? chRow.buy : null;
      }
      settleRow(tr, group.dataset.name);
    }
    recomputeTotal();
  }

  // Best of Dojo / Cardhoarder for one version, and the links
  function settleRow(tr, name) {
    const djTd = tr.querySelector('[data-vendor="dojo"]');
    const chTd = tr.querySelector('[data-vendor="cardhoarder"]');
    djTd.classList.remove('best-offer');
    chTd.classList.remove('best-offer');
    const o = tr._offers || {};
    const offers = [['dojo', o.dojo, djTd], ['cardhoarder', o.cardhoarder, chTd]].filter((x) => typeof x[1] === 'number' && x[1] > 0);
    const bestTd = tr.querySelector('[data-best]');
    tr._best = 0;
    if (offers.length) {
      offers.sort((a, b) => b[1] - a[1]);
      offers[0][2].classList.add('best-offer');
      tr._best = offers[0][1] * Number(tr.dataset.qty || 1);
      bestTd.textContent = tix(tr._best);
      bestTd.title = `${tr.dataset.qty} × ${tix(offers[0][1])} at ${offers[0][0] === 'dojo' ? 'Dojo' : 'Cardhoarder'}`;
    } else {
      bestTd.textContent = '—';
    }
    const links = tr.querySelector('[data-links]');
    if (links) {
      links.textContent = '';
      if (tr._djUrl) links.append(link(tr._djUrl, 'Dojo ↗'), ' ');
      if (o.cardhoarder != null) links.append(link('https://www.cardhoarder.com/cards?cardname=' + encodeURIComponent('"' + name + '"'), 'Cardhoarder ↗'));
    }
  }

  function recomputeTotal() {
    let total = 0;
    for (const tr of document.querySelectorAll('.sell-version')) total += tr._best || 0;
    if (totalCell) totalCell.textContent = tix(total);
  }

  // ---- Cardhoarder through the browser extension
  function fillCardhoarder(name, result) {
    const group = groups.find((g) => g.dataset.name === name);
    if (!group) return;
    for (const tr of group.querySelectorAll('.sell-version')) {
      const td = tr.querySelector('[data-vendor="cardhoarder"]');
      tr._chFromExtension = true;
      tr._offers = tr._offers || {};
      if (!result || !result.ok) {
        td.textContent = '!';
        td.title = (result && result.error) || 'no answer';
        tr._offers.cardhoarder = null;
      } else {
        const row = result.rows.find((r) => String(r.mtgoId) === tr.dataset.mtgo);
        td.textContent = tix(row ? row.buy : null);
        td.title = row ? `Cardhoarder sells at ${tix(row.sell)}${row.stock != null ? ` · ${row.stock} in stock` : ''} (live, via your browser)` : 'Cardhoarder has no buy price for this version';
        tr._offers.cardhoarder = row ? row.buy : null;
      }
      settleRow(tr, name);
    }
    recomputeTotal();
  }

  const extBox = document.getElementById('sell-extension');
  let extDone = 0;
  function showExtension() {
    if (!extBox) return;
    extBox.textContent = '';
    if (!hasExtension()) {
      extBox.append('Cardhoarder: live prices need the Vault browser extension (one-time setup, see extension/README.md in the repo).');
      return;
    }
    const btn = document.createElement('button');
    btn.className = 'btn small';
    btn.type = 'button';
    btn.textContent = extState === 'running' ? 'Loading Cardhoarder prices…' : 'Load Cardhoarder prices';
    btn.disabled = extState === 'running';
    btn.addEventListener('click', () => {
      extState = 'running';
      extDone = 0;
      showExtension();
      window.postMessage({ type: 'vault-cardhoarder-request', names: groups.map((g) => g.dataset.name) }, location.origin);
    });
    extBox.append(btn, ' ');
    const note = document.createElement('span');
    note.className = 'small muted';
    note.textContent =
      extState === 'running'
        ? `${extDone} of ${groups.length} cards, via a Cardhoarder tab in this browser`
        : extState
          ? extState
          : 'Looks each card up in a Cardhoarder tab in this browser, one at a time.';
    extBox.append(note);
  }
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || ev.origin !== location.origin) return;
    const m = ev.data || {};
    if (m.type === 'vault-cardhoarder-ready') showExtension();
    if (m.type === 'vault-cardhoarder-result') {
      extDone++;
      fillCardhoarder(m.name, m.result);
      showExtension();
    }
    if (m.type === 'vault-cardhoarder-done') {
      extState = m.error ? `Stopped: ${m.error}` : `Cardhoarder prices loaded ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`;
      showExtension();
    }
  });
  setTimeout(showExtension, 300);

  function report() {
    const parts = [`Dojo: ${done} of ${groups.length} cards`, `GoatBots: ${gbDone} of ${groups.length}${gbError ? ` (${gbError})` : ''}`];
    for (const [v, set] of Object.entries(problems)) if (set.size) parts.push(`${v === 'dojo' ? 'Dojo' : 'Cardhoarder'}: ${[...set].join('; ')}`);
    status.textContent = parts.join(' · ');
    recomputeTotal();
  }

  const queue = groups.slice();
  async function worker() {
    while (queue.length) {
      const g = queue.shift();
      try {
        const res = await fetch('/mtgo/api/live?name=' + encodeURIComponent(g.dataset.name), { headers: { Accept: 'application/json' }, credentials: 'same-origin' });
        fill(g, res.ok ? await res.json() : { vendors: {} });
      } catch (err) {
        fill(g, { vendors: {} });
      }
      done++;
      report();
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  // GoatBots: the price shapes as GoatBots draws them, one card at a time (the server spaces
  // GoatBots requests 3 seconds apart). Versions are matched by set + foil; when GoatBots
  // has several versions in that set and finish (e.g. English and Japanese), each is shown
  // with its label.
  let gbDone = 0;
  let gbError = '';
  function shape(svg) {
    const span = document.createElement('span');
    span.className = 'gb-shape';
    span.innerHTML = svg; // rebuilt server-side from path outlines only (lib/goatbots.js)
    return span;
  }
  function fillGoatbots(group, data) {
    for (const tr of group.querySelectorAll('.sell-version')) {
      const td = tr.querySelector('[data-vendor="goatbots"]');
      td.textContent = '';
      if (td.dataset.nightly) td.title = `Last night's GoatBots average sell price: ${tix(Number(td.dataset.nightly))}`;
      if (!data.ok) {
        td.textContent = '!';
        td.title = data.error || 'no answer';
        continue;
      }
      const foil = tr.dataset.foil === '1';
      const cands = data.rows.filter((r) => r.set === tr.dataset.set.toUpperCase() && r.foil === foil);
      if (!cands.length) {
        td.textContent = '—';
        td.title = 'GoatBots has no buy price for this version';
        continue;
      }
      for (const c of cands) {
        const line = document.createElement('div');
        line.className = 'gb-line';
        if (cands.length > 1) {
          const lbl = document.createElement('span');
          lbl.className = 'gb-label muted small';
          lbl.textContent = c.variant || c.label;
          line.append(lbl, ' ');
        }
        if (c.buy.svg) line.append(shape(c.buy.svg));
        else line.append(c.buy.text || '—');
        td.append(line);
      }
    }
  }
  async function gbWorker() {
    for (const g of groups) {
      try {
        const res = await fetch('/mtgo/api/goatbots?name=' + encodeURIComponent(g.dataset.name), { headers: { Accept: 'application/json' }, credentials: 'same-origin' });
        const data = res.ok ? await res.json() : { ok: false, error: `HTTP ${res.status}` };
        if (!data.ok) gbError = data.error;
        fillGoatbots(g, data);
      } catch (err) {
        fillGoatbots(g, { ok: false, error: 'no answer' });
      }
      gbDone++;
      report();
    }
  }

  report();
  Promise.all([worker(), worker(), gbWorker()]).then(report);
})();
