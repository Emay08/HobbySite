// Short-term watch list: drag a row by its ⠿ handle to reorder; the new order is saved on drop.
(function () {
  const table = document.querySelector('table.sortable-watch');
  if (!table) return;
  const body = table.tBodies[0];
  let dragging = null;

  body.addEventListener('dragstart', (ev) => {
    const handle = ev.target.closest('.drag-handle');
    if (!handle) return;
    dragging = handle.closest('tr');
    dragging.classList.add('dragging');
    ev.dataTransfer.effectAllowed = 'move';
    ev.dataTransfer.setData('text/plain', dragging.dataset.id || '');
    try {
      ev.dataTransfer.setDragImage(dragging, 20, 20);
    } catch (e) {
      /* some browsers only allow images */
    }
  });

  body.addEventListener('dragover', (ev) => {
    if (!dragging) return;
    ev.preventDefault();
    const over = ev.target.closest('tr');
    if (!over || over === dragging || over.parentNode !== body) return;
    const r = over.getBoundingClientRect();
    body.insertBefore(dragging, ev.clientY > r.top + r.height / 2 ? over.nextSibling : over);
  });

  async function save() {
    const ids = Array.from(body.rows).map((tr) => tr.dataset.id).filter(Boolean);
    table.classList.add('saving');
    try {
      const res = await fetch(table.dataset.orderUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ ids }) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
    } catch (err) {
      alertRow('Couldn’t save the new order (' + err.message + '). Reload to see the saved order.');
    } finally {
      table.classList.remove('saving');
    }
  }

  function alertRow(text) {
    let p = document.getElementById('watch-order-error');
    if (!p) {
      p = document.createElement('p');
      p.id = 'watch-order-error';
      p.className = 'small down';
      table.parentNode.insertBefore(p, table);
    }
    p.textContent = text;
  }

  body.addEventListener('dragend', () => {
    if (!dragging) return;
    dragging.classList.remove('dragging');
    dragging = null;
    save();
  });

  // Keyboard: focus a handle and use Alt+↑ / Alt+↓
  body.addEventListener('keydown', (ev) => {
    const handle = ev.target.closest('.drag-handle');
    if (!handle || !ev.altKey || (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown')) return;
    ev.preventDefault();
    const tr = handle.closest('tr');
    if (ev.key === 'ArrowUp' && tr.previousElementSibling) body.insertBefore(tr, tr.previousElementSibling);
    else if (ev.key === 'ArrowDown' && tr.nextElementSibling) body.insertBefore(tr.nextElementSibling, tr);
    handle.focus();
    save();
  });
  body.querySelectorAll('.drag-handle').forEach((h) => (h.tabIndex = 0));
})();
