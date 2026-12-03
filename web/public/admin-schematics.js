/* Admin › user › Crafting schematics: the include / exclude list for one user. */
(async function () {
  'use strict';
  const root = document.getElementById('sp-root');
  const user = root.dataset.user;
  const msg = document.getElementById('sp-msg');
  const save = document.getElementById('sp-save');
  const api = async (p, opts) => {
    const res = await fetch('/admin/api' + p, { ...opts, headers: { accept: 'application/json', 'content-type': 'application/json' } });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'Request failed (' + res.status + ')');
    return body;
  };
  let picker;
  try {
    const [data, cur] = await Promise.all([api('/schematics'), api('/users/' + encodeURIComponent(user) + '/schematics')]);
    picker = window.SchematicPicker.mount(root, {
      schematics: data.schematics,
      professions: data.professions,
      excluded: new Set(cur.excluded),
      onChange: () => {
        save.disabled = false;
        msg.textContent = 'Unsaved changes';
      },
    });
  } catch (e) {
    root.innerHTML = '';
    msg.textContent = e.message;
    return;
  }
  save.addEventListener('click', async () => {
    save.disabled = true;
    try {
      const r = await api('/users/' + encodeURIComponent(user) + '/schematics', { method: 'PUT', body: JSON.stringify({ excluded: [...picker.excluded()] }) });
      msg.textContent = 'Saved · ' + r.excluded + ' excluded';
    } catch (e) {
      msg.textContent = e.message;
      save.disabled = false;
    }
  });
  window.addEventListener('beforeunload', (e) => {
    if (!save.disabled) e.preventDefault();
  });
})();
