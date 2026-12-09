// Fills the live vendor columns on a card page.
(function () {
  const status = document.getElementById('live-status');
  if (!status || status.dataset.enabled !== '1') {
    document.querySelectorAll('td.live').forEach((td) => (td.textContent = '—'));
    return;
  }
  const name = status.dataset.name;

  const money = (n) => (n == null ? '—' : n < 0.1 ? n.toFixed(3) : n.toFixed(2));
  const key = (set, foil) => `${String(set || '').toUpperCase()}|${foil ? 1 : 0}`;

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  fetch('/mtgo/api/live?name=' + encodeURIComponent(name), { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
    .then(render)
    .catch((err) => {
      status.textContent = 'Live prices unavailable: ' + err.message;
      document.querySelectorAll('td.live').forEach((td) => (td.textContent = '—'));
    });

  function render(data) {
    const rows = Array.from(document.querySelectorAll('tr[data-version]'));
    const versionsPerKey = {};
    document.querySelectorAll('table.versions tr[data-version]').forEach((tr) => {
      const k = key(tr.dataset.set, tr.dataset.foil === '1');
      versionsPerKey[k] = (versionsPerKey[k] || 0) + 1;
    });

    // Cardhoarder: matched by MTGO ID (their card id is the MTGO catalog ID)
    const ch = data.vendors.cardhoarder || { ok: false, error: 'no data' };
    const chById = {};
    if (ch.ok) ch.rows.forEach((r) => (chById[r.mtgoId] = r));

    // Dojo: matched by set + collector number + foil; without a collector number, by set + foil
    // when that's unambiguous on both sides
    const dj = data.vendors.dojo || { ok: false, error: 'no data' };
    const djByKey = {};
    const djByNum = {};
    const numKey = (set, foil, n) => key(set, foil) + '|' + String(n || '').replace(/^0+/, '').toLowerCase();
    if (dj.ok)
      dj.rows.forEach((r) => {
        (djByKey[key(r.set, r.foil)] = djByKey[key(r.set, r.foil)] || []).push(r);
        if (r.collector) (djByNum[numKey(r.set, r.foil, r.collector)] = djByNum[numKey(r.set, r.foil, r.collector)] || []).push(r);
      });
    const usedDojo = new Set();

    for (const tr of rows) {
      const id = tr.dataset.version;
      const k = key(tr.dataset.set, tr.dataset.foil === '1');
      const chRow = chById[id] || null;
      const djCandidates = djByKey[k] || [];
      const byNum = tr.dataset.collector ? djByNum[numKey(tr.dataset.set, tr.dataset.foil === '1', tr.dataset.collector)] || [] : [];
      const djRow = byNum.length === 1 ? byNum[0] : djCandidates.length === 1 && versionsPerKey[k] === 1 ? djCandidates[0] : null;
      if (djRow) usedDojo.add(djRow);

      tr.querySelectorAll('td.live').forEach((td) => {
        const vendor = td.dataset.vendor;
        const field = td.dataset.field;
        const src = vendor === 'cardhoarder' ? ch : dj;
        const row = vendor === 'cardhoarder' ? chRow : djRow;
        td.classList.remove('best');
        // Cardhoarder's live lookup is refused: last night's sell price from MTGJSON instead
        const nightly = data.cardhoarderNightly;
        if (vendor === 'cardhoarder' && !src.ok && field === 'sell' && nightly && nightly.byId[id] != null) {
          td.textContent = money(nightly.byId[id]);
          td.title = `Cardhoarder's sell price on ${nightly.date} (MTGJSON, nightly); their live prices aren't available`;
          td.classList.add('nightly');
          return;
        }
        if (!src.ok && src.blocked) {
          td.textContent = '—';
          td.title = src.error;
          td.classList.add('muted');
          return;
        }
        if (!src.ok) {
          td.textContent = '!';
          td.title = src.error;
          td.classList.add('muted');
          return;
        }
        if (!row) {
          td.textContent = '—';
          return;
        }
        const v = row[field];
        td.textContent = field === 'stock' ? (v == null ? '—' : String(v)) : money(v);
        if (field === 'stock' && v === 0) td.classList.add('muted');
        td.dataset.value = v == null ? '' : v;
      });

      // Best offers: lowest sell (cheapest to buy), highest buy (best to sell to)
      const pick = (field, better) => {
        const cells = Array.from(tr.querySelectorAll(`td.live[data-field="${field}"]`)).filter((td) => td.dataset.value !== '' && td.dataset.value != null);
        if (cells.length < 2) return;
        const best = cells.reduce((a, b) => (better(+b.dataset.value, +a.dataset.value) ? b : a));
        best.classList.add('best');
      };
      pick('sell', (a, b) => a < b);
      pick('buy', (a, b) => a > b);
    }

    // Dojo rows we couldn't place
    if (dj.ok) {
      const left = dj.rows.filter((r) => !usedDojo.has(r));
      const box = document.getElementById('unmatched'); // not shown: only GoatBots' versions count
      if (left.length && box) {
        const tbody = box.querySelector('tbody');
        for (const r of left) {
          const tr = el('tr');
          const a = el('a', null, r.label);
          a.href = r.url;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          const td0 = el('td');
          td0.append(a, r.foil ? el('span', 'foil', ' ✦') : '');
          tr.append(td0, el('td', null, r.set), el('td', 'num', money(r.sell)), el('td', 'num', money(r.buy)), el('td', 'num small', r.stock == null ? '—' : String(r.stock)));
          tbody.append(tr);
        }
        box.classList.remove('hidden');
      }
    }

    const time = new Date(data.fetchedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const problems = [];
    if (!ch.ok && !ch.blocked) problems.push('Cardhoarder: ' + ch.error);
    if (!dj.ok) problems.push('Dojo: ' + dj.error);
    status.textContent = `Live prices from ${time}${data.cached ? ' (cached)' : ''}.` + (problems.length ? ' ' + problems.join(' · ') : '') + ' Best offers are highlighted.';
    if (!ch.ok && data.cardhoarderNightly) status.append(` Cardhoarder ☾ = their sell price on ${data.cardhoarderNightly.date}, from MTGJSON.`);
    if (ch.blocked && status.dataset.cardhoarder) {
      const a = el('a', null, 'see their site ↗');
      a.href = status.dataset.cardhoarder;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      status.append(
        ch.via === 'home'
          ? ' Cardhoarder is refusing lookups from hobbymini too — '
          : ' Cardhoarder blocks lookups from this site’s server, and the home runner on hobbymini isn’t checking in (Highlights → Monitors) — ',
        a,
        '.'
      );
    }
  }
})();

// Clicking a version shows its image at the top of the page.
(function () {
  const art = document.getElementById('card-art');
  if (!art) return;
  document.querySelectorAll('tr.version-row').forEach((tr) => {
    tr.addEventListener('click', (e) => {
      if (e.target.closest('form, button, a, input')) return; // watch buttons etc. keep working
      art.src = tr.dataset.img;
      art.dataset.preview = tr.dataset.large;
      document.querySelectorAll('tr.version-row.selected').forEach((r) => r.classList.remove('selected'));
      tr.classList.add('selected');
    });
  });
})();

// Trade history: "edit" opens the row's edit form underneath it (and "cancel" closes it).
document.addEventListener('click', (ev) => {
  const btn = ev.target.closest('[data-edit-trade]');
  if (!btn) return;
  const row = document.getElementById('edit-' + btn.dataset.editTrade);
  if (!row) return;
  row.hidden = !row.hidden;
  if (!row.hidden) {
    const first = row.querySelector('select[name="mtgoId"]');
    if (first) first.focus();
  }
});
