/*
 * Include / exclude crafting schematics, one checkbox each, filterable by profession.
 * Used on the admin page (what a user may see) and on the Crafting page (what you want to see).
 *
 *   SchematicPicker.mount(el, {
 *     schematics: [{ id, n, p: [professions], st }],   professions: [{ id, label }],
 *     excluded: Set of ids,                             locked: Set of ids shown as excluded and not changeable,
 *     onChange: (excludedSet) => {},
 *   }) → { excluded() }
 */
(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  function mount(root, opts) {
    const excluded = new Set(opts.excluded || []);
    const locked = new Set(opts.locked || []);
    const all = opts.schematics.filter((s) => !locked.has(s.id));
    const profLabel = Object.fromEntries(opts.professions.map((p) => [p.id, p.label]));
    const f = { prof: '', q: '', show: 'all', materials: false };

    root.classList.add('sp');
    root.innerHTML = `
      <div class="sp-profs" role="tablist" aria-label="Profession">
        <button type="button" role="tab" class="cr-prof" data-prof="" aria-selected="true">All</button>
        ${opts.professions.map((p) => `<button type="button" role="tab" class="cr-prof" data-prof="${esc(p.id)}" aria-selected="false">${esc(p.label)}</button>`).join('')}
      </div>
      <div class="sp-bar">
        <input type="search" class="sp-q" placeholder="Search" aria-label="Search schematics" autocomplete="off">
        <select class="sp-show" aria-label="Show">
          <option value="all">All</option><option value="in">Included</option><option value="out">Excluded</option>
        </select>
        <label class="adm-check small"><input type="checkbox" class="sp-mat"> Only material-dependent</label>
      </div>
      <div class="sp-bar">
        <span class="sp-count muted small" aria-live="polite"></span>
        <button type="button" class="link small sp-inc">Include all shown</button>
        <button type="button" class="link small sp-exc">Exclude all shown</button>
      </div>
      <div class="sp-list"></div>`;
    const $ = (s) => root.querySelector(s);

    const shown = () => {
      const q = f.q.trim().toLowerCase();
      return all.filter(
        (s) =>
          (!f.prof || s.p.includes(f.prof)) &&
          (!q || s.n.toLowerCase().includes(q)) &&
          (!f.materials || s.st) &&
          (f.show === 'all' || (f.show === 'in') === !excluded.has(s.id)),
      );
    };

    function render() {
      const list = shown();
      const inCount = all.filter((s) => !excluded.has(s.id)).length;
      $('.sp-count').textContent = `${list.length} shown · ${inCount} of ${all.length} included` + (locked.size ? ` · ${locked.size} not available` : '');
      // a few thousand rows: build the HTML once, sorted by profession then name
      const groups = new Map();
      for (const s of list) {
        const g = f.prof ? profLabel[f.prof] : s.p.map((p) => profLabel[p] || p).join(', ');
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(s);
      }
      $('.sp-list').innerHTML =
        [...groups.keys()]
          .sort((a, b) => a.localeCompare(b))
          .map(
            (g) =>
              `<div class="sp-group"><div class="cr-group-head">${esc(g)}</div>` +
              groups
                .get(g)
                .map((s) => `<label class="sp-row${s.st ? '' : ' cr-statless'}"><input type="checkbox" data-id="${esc(s.id)}"${excluded.has(s.id) ? '' : ' checked'}> ${esc(s.n)}</label>`)
                .join('') +
              '</div>',
          )
          .join('') || '<p class="muted small">Nothing matches.</p>';
    }
    const changed = () => opts.onChange && opts.onChange(new Set(excluded));

    root.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.prof != null) {
        f.prof = b.dataset.prof;
        root.querySelectorAll('.sp-profs .cr-prof').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
        render();
      } else if (b.classList.contains('sp-inc') || b.classList.contains('sp-exc')) {
        const out = b.classList.contains('sp-exc');
        for (const s of shown()) out ? excluded.add(s.id) : excluded.delete(s.id);
        render();
        changed();
      }
    });
    root.addEventListener('change', (e) => {
      const t = e.target;
      if (t.dataset.id) {
        t.checked ? excluded.delete(t.dataset.id) : excluded.add(t.dataset.id);
        $('.sp-count').textContent = $('.sp-count').textContent.replace(/\d+ of/, all.filter((s) => !excluded.has(s.id)).length + ' of');
        changed();
      } else if (t.classList.contains('sp-show')) {
        f.show = t.value;
        render();
      } else if (t.classList.contains('sp-mat')) {
        f.materials = t.checked;
        render();
      }
    });
    $('.sp-q').addEventListener('input', (e) => {
      f.q = e.target.value;
      render();
    });
    render();
    return { excluded: () => new Set(excluded) };
  }

  window.SchematicPicker = { mount };
})();
