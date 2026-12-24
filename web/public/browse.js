// Collection page, Browse list: the filter panels behind the column icons, and updating the
// list in place. The address always describes the list, so Back and bookmarks keep the filters.
(function () {
  const section = document.getElementById('browse');
  const form = document.getElementById('browse-form');
  const results = document.getElementById('browse-results');
  if (!section || !form || !results) return;

  const panels = Array.from(form.querySelectorAll('.col-filter'));
  const LISTS = ['set', 'rarity'];
  let openPanel = null;

  // ---- range sliders ---------------------------------------------------------
  // Prices run from 0.001 to hundreds of tix, so the slider moves over round numbers that get
  // further apart as they grow; the boxes take any number in between.
  function stopsBetween(min, max, whole) {
    const stops = [min];
    for (let e = whole ? 0 : -3; 10 ** e < max; e++) {
      for (const m of [1, 1.5, 2, 3, 4, 5, 6, 8]) {
        const v = Number((m * 10 ** e).toPrecision(3));
        if (v > min && v < max && (!whole || Number.isInteger(v))) stops.push(v);
      }
    }
    if (max > min) stops.push(max);
    return stops;
  }

  function boxValue(box) {
    const s = box.value.trim().replace(',', '.');
    const n = Number(s);
    const ok = !s || (Number.isFinite(n) && n >= 0);
    box.classList.toggle('invalid', !ok);
    return s && ok ? n : null;
  }

  const sliders = panels.filter((p) => p.querySelector('.range-slider')).map((panel) => {
    const root = panel.querySelector('.range-slider');
    const lo = root.querySelector('.range-min');
    const hi = root.querySelector('.range-max');
    const fill = root.querySelector('.range-fill');
    const key = panel.dataset.column;
    const boxLo = form.elements[key + 'Min'];
    const boxHi = form.elements[key + 'Max'];
    const stops = stopsBetween(Number(root.dataset.min), Number(root.dataset.max), !!root.dataset.whole);
    const last = stops.length - 1;
    lo.max = hi.max = Math.max(1, last);
    lo.disabled = hi.disabled = last < 1;

    // Rounded away from the range, so the limit never cuts off the card it was taken from.
    const text = (n) => String(+n.toFixed(3));
    const lowText = () => text(Math.floor(stops[Math.min(lo.value, last)] * 1000 + 1e-6) / 1000);
    const highText = () => text(Math.ceil(stops[Math.min(hi.value, last)] * 1000 - 1e-6) / 1000);
    function paint() {
      const span = Math.max(1, last);
      fill.style.left = (lo.value / span) * 100 + '%';
      fill.style.right = 100 - (hi.value / span) * 100 + '%';
      // with both handles at the right end, the lower one has to stay on top to be grabbed
      lo.style.zIndex = Number(lo.value) > span / 2 ? 3 : 1;
      lo.setAttribute('aria-valuetext', lowText());
      hi.setAttribute('aria-valuetext', highText());
    }
    function fromBoxes() {
      const min = boxValue(boxLo);
      const max = boxValue(boxHi);
      let i = 0;
      while (min !== null && i < last && stops[i + 1] <= min) i++;
      let j = Math.max(1, last);
      while (max !== null && j > 0 && stops[j - 1] >= max) j--;
      lo.value = i;
      hi.value = j;
      paint();
    }
    // An end of the slider means "no limit", which leaves the box empty.
    lo.addEventListener('input', () => {
      if (Number(lo.value) > Number(hi.value)) lo.value = hi.value;
      boxLo.value = Number(lo.value) === 0 ? '' : lowText();
      boxLo.classList.remove('invalid');
      paint();
      applySoon();
    });
    hi.addEventListener('input', () => {
      if (Number(hi.value) < Number(lo.value)) hi.value = lo.value;
      boxHi.value = Number(hi.value) === last ? '' : highText();
      boxHi.classList.remove('invalid');
      paint();
      applySoon();
    });
    for (const box of [boxLo, boxHi]) {
      box.addEventListener('input', () => {
        fromBoxes();
        applySoon();
      });
    }
    fromBoxes();
    return { fromBoxes, clear: () => { boxLo.value = boxHi.value = ''; fromBoxes(); } };
  });
  const sliderOf = new Map(panels.filter((p) => p.querySelector('.range-slider')).map((p, i) => [p, sliders[i]]));

  // ---- checkbox lists --------------------------------------------------------
  const options = (key) => Array.from(document.querySelectorAll('#filter-' + key + ' [data-option]'));

  function searchOptions(panel) {
    const box = panel.querySelector('.option-search');
    if (!box) return;
    const q = box.value.trim().toLowerCase();
    let shown = 0;
    for (const li of panel.querySelectorAll('.option-list li')) {
      li.hidden = !li.querySelector('.option-label').textContent.toLowerCase().includes(q);
      if (!li.hidden) shown++;
    }
    panel.querySelector('.option-none').hidden = shown > 0;
  }

  // ---- opening and closing panels --------------------------------------------
  const buttonFor = (panel) => results.querySelector('[data-filter="' + panel.dataset.column + '"]');

  function place() {
    if (!openPanel) return;
    const btn = buttonFor(openPanel);
    btn.setAttribute('aria-expanded', 'true');
    const s = section.getBoundingClientRect();
    const b = btn.getBoundingClientRect();
    const left = Math.min(b.left - s.left - 12, s.width - openPanel.offsetWidth - 8);
    openPanel.style.left = Math.max(8, left) + 'px';
    openPanel.style.top = b.bottom - s.top + 8 + 'px';
  }

  function close(refocus) {
    if (!openPanel) return;
    const btn = buttonFor(openPanel);
    openPanel.hidden = true;
    openPanel = null;
    btn.setAttribute('aria-expanded', 'false');
    if (refocus) btn.focus();
  }

  function open(panel) {
    close();
    const box = panel.querySelector('.option-search');
    if (box) {
      box.value = '';
      searchOptions(panel);
    }
    panel.hidden = false;
    openPanel = panel;
    place();
    panel.querySelector('input:not([type=range])').focus({ preventScroll: true });
  }

  document.addEventListener('pointerdown', (ev) => {
    if (openPanel && !openPanel.contains(ev.target) && !ev.target.closest('[data-filter]')) close();
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && openPanel) close(true);
  });
  window.addEventListener('resize', place);

  // ---- the address and the list ----------------------------------------------
  function paramsFromForm() {
    const p = new URLSearchParams();
    const q = form.elements.q.value.trim();
    if (q) p.set('q', q);
    for (const key of LISTS) {
      const on = options(key).filter((o) => o.checked).map((o) => o.value);
      if (on.length) p.set(key, on.join(','));
    }
    for (const box of form.querySelectorAll('.range-boxes input')) {
      const v = boxValue(box);
      if (v !== null) p.set(box.name, v);
    }
    const now = new URLSearchParams(location.search);
    for (const key of ['sort', 'dir']) if (now.get(key)) p.set(key, now.get(key));
    return p;
  }

  function formFromParams(p) {
    form.elements.q.value = p.get('q') || '';
    for (const key of LISTS) {
      const on = new Set((p.get(key) || '').split(','));
      for (const o of options(key)) o.checked = on.has(o.value);
    }
    for (const box of form.querySelectorAll('.range-boxes input')) box.value = p.get(box.name) || '';
    for (const s of sliders) s.fromBoxes();
  }

  const urlFor = (p) => location.pathname + (p.toString() ? '?' + p : '');

  let request = null;
  async function load() {
    clearTimeout(timer);
    if (request) request.abort();
    const mine = (request = new AbortController());
    const p = new URLSearchParams(location.search);
    p.set('partial', '1');
    results.classList.add('busy');
    try {
      const res = await fetch(location.pathname + '?' + p, { credentials: 'same-origin', signal: mine.signal });
      if (res.redirected) return location.reload(); // signed out
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const html = await res.text();
      if (mine !== request) return;
      const focused = results.contains(document.activeElement) ? document.activeElement.id : '';
      results.innerHTML = html;
      if (focused && document.getElementById(focused)) document.getElementById(focused).focus({ preventScroll: true });
      place();
      results.classList.remove('busy');
    } catch (err) {
      if (mine !== request) return;
      results.classList.remove('busy');
      const count = results.querySelector('.browse-count');
      count.textContent = 'Couldn’t update the list (' + err.message + '). Reload the page to try again.';
      count.classList.add('down');
    }
  }

  let timer = null;
  function apply() {
    // Filters replace the current address, so Back leaves the page instead of undoing each step.
    history.replaceState(null, '', urlFor(paramsFromForm()));
    load();
  }
  function applySoon() {
    clearTimeout(timer);
    timer = setTimeout(apply, 250);
  }

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    apply();
  });
  form.elements.q.addEventListener('input', applySoon);
  form.addEventListener('input', (ev) => {
    if (ev.target.matches('.option-search')) searchOptions(ev.target.closest('.col-filter'));
    else if (ev.target.matches('[data-option]')) applySoon();
  });
  form.addEventListener('keydown', (ev) => {
    // Enter in the "Find a set" box shouldn't do anything
    if (ev.key === 'Enter' && ev.target.matches('.option-search')) ev.preventDefault();
  });
  form.addEventListener('click', (ev) => {
    const panel = ev.target.closest('.col-filter');
    if (!panel) return;
    if (ev.target.closest('[data-close]')) close(true);
    else if (ev.target.closest('[data-clear]')) {
      if (sliderOf.has(panel)) sliderOf.get(panel).clear();
      else for (const o of options(panel.dataset.column)) o.checked = false;
      apply();
    }
  });

  results.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-filter]');
    if (btn) {
      const panel = document.getElementById('filter-' + btn.dataset.filter);
      if (panel === openPanel) close();
      else open(panel);
      return;
    }
    const a = ev.target.closest('a[data-browse-link]');
    if (!a || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
    ev.preventDefault();
    const url = new URL(a.href);
    history.pushState(null, '', url.pathname + url.search);
    formFromParams(url.searchParams);
    if (a.hasAttribute('data-pager')) section.scrollIntoView();
    load();
  });

  window.addEventListener('popstate', () => {
    formFromParams(new URLSearchParams(location.search));
    load();
  });
})();
