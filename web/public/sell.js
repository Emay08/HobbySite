// Sell page: fills in live Dojo and Cardhoarder buy prices, a couple of cards at a time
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
  let total = 0;
  let done = 0;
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
    if (!ch.ok) problems.cardhoarder.add(ch.blocked ? (ch.via === 'home' ? 'refusing hobbymini too' : 'blocks the site’s server; is the home runner on hobbymini running?') : ch.error);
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
      cell(chTd, chRow ? chRow.buy : null, ch);
      const offers = [
        ['dojo', djRow && djRow.buy, djTd],
        ['cardhoarder', chRow && chRow.buy, chTd],
      ].filter((o) => typeof o[1] === 'number' && o[1] > 0);
      const bestTd = tr.querySelector('[data-best]');
      if (offers.length) {
        offers.sort((a, b) => b[1] - a[1]);
        offers[0][2].classList.add('best-offer');
        const value = offers[0][1] * Number(tr.dataset.qty || 1);
        total += value;
        bestTd.textContent = tix(value);
        bestTd.title = `${tr.dataset.qty} × ${tix(offers[0][1])} at ${offers[0][0] === 'dojo' ? 'Dojo' : 'Cardhoarder'}`;
      } else {
        bestTd.textContent = '—';
      }
      const links = tr.querySelector('[data-links]');
      links.textContent = '';
      if (djRow && djRow.url) links.append(link(djRow.url, 'Dojo ↗'), ' ');
      if (chRow) links.append(link('https://www.cardhoarder.com/cards?cardname=' + encodeURIComponent('"' + group.dataset.name + '"'), 'Cardhoarder ↗'));
    }
  }

  function report() {
    const parts = [`Live prices: ${done} of ${groups.length} cards`];
    for (const [v, set] of Object.entries(problems)) if (set.size) parts.push(`${v === 'dojo' ? 'Dojo' : 'Cardhoarder'}: ${[...set].join('; ')}`);
    status.textContent = parts.join(' · ');
    if (totalCell) totalCell.textContent = tix(total);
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
  report();
  Promise.all([worker(), worker()]).then(report);
})();
