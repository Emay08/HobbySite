/* Admin page: ask before deleting a user; copy a password link. */
document.addEventListener('submit', (e) => {
  const msg = e.target.dataset && e.target.dataset.confirm;
  if (msg && !confirm(msg)) e.preventDefault();
});
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-copy]');
  if (!btn) return;
  const input = document.getElementById(btn.dataset.copy);
  input.select();
  try {
    await navigator.clipboard.writeText(input.value);
    btn.textContent = 'Copied';
  } catch {
    btn.textContent = 'Press Ctrl+C'; // no clipboard access: the link is selected
  }
});
