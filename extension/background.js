// Looks cards up on Cardhoarder for the Vault's sell page, inside a Cardhoarder tab in this
// browser, the same search their own site runs when you type a card name. Only when you
// click the button on the page, one card at a time with a short pause.
const PAUSE_MS = 700;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Runs inside the Cardhoarder tab (same site, so it's an ordinary request from your browser).
async function searchInPage(name) {
  const rows = [];
  for (let page = 1; page <= 5; page++) {
    const q = new URLSearchParams({ cardname: `"${name}"`, sort: 'release-date:number-asc', page: String(page) });
    const res = await fetch(`/cards/search?${q}`, { headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' }, credentials: 'include' });
    if (!res.ok) return { ok: false, error: `Cardhoarder answered HTTP ${res.status}` };
    const json = await res.json();
    const cards = (json && json.data && json.data.cards) || {};
    for (const c of cards.data || []) {
      rows.push({ id: c.id, name: c.name, set: c.set_code, number: c.set_number, foil: !!c.is_foil, sell: c.amount, buy: c.is_buylisted ? c.amount_buy : null, stock: c.quantity_for_purchase });
    }
    if (!cards.meta || cards.meta.current_page >= cards.meta.last_page) break;
  }
  return { ok: true, rows };
}

const num = (v) => {
  const n = parseFloat(String(v ?? '').replace(/[^\d.]/g, ''));
  return Number.isFinite(n) ? n : null;
};
const norm = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[‘’`]/g, "'").trim().toLowerCase();

async function cardhoarderTab() {
  const [existing] = await chrome.tabs.query({ url: 'https://www.cardhoarder.com/*' });
  if (existing && existing.status === 'complete') return { tab: existing, created: false };
  const tab = existing || (await chrome.tabs.create({ url: 'https://www.cardhoarder.com/cards', active: false }));
  for (let i = 0; i < 60; i++) {
    const t = await chrome.tabs.get(tab.id);
    if (t.status === 'complete') return { tab: t, created: !existing };
    await sleep(500);
  }
  throw new Error('the Cardhoarder tab did not finish loading');
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'cardhoarder' || !port.sender || !port.sender.tab) return;
  const from = new URL(port.sender.url || 'about:blank');
  if (!/^(www\.)?ericmay\.org$|^localhost$/.test(from.hostname)) return port.disconnect();
  let stopped = false;
  port.onDisconnect.addListener(() => (stopped = true));
  port.onMessage.addListener(async ({ names }) => {
    let created = false;
    let tabId = null;
    try {
      const t = await cardhoarderTab();
      tabId = t.tab.id;
      created = t.created;
      for (const name of names) {
        if (stopped) break;
        let result;
        try {
          const [{ result: r }] = await chrome.scripting.executeScript({ target: { tabId }, func: searchInPage, args: [name] });
          result = r && r.ok
            ? { ok: true, rows: r.rows.filter((c) => norm(c.name) === norm(name)).map((c) => ({ mtgoId: String(c.id), set: c.set, foil: c.foil, sell: num(c.sell), buy: c.buy == null ? null : num(c.buy), stock: Number.isFinite(c.stock) ? c.stock : null })) }
            : r || { ok: false, error: 'no answer' };
        } catch (err) {
          result = { ok: false, error: err.message };
        }
        if (!stopped) port.postMessage({ kind: 'result', name, result });
        if (result.ok === false && /HTTP 403/.test(result.error || '')) {
          if (!stopped) port.postMessage({ kind: 'done', error: 'Cardhoarder refused (HTTP 403). Open cardhoarder.com in this browser once, then try again.' });
          return;
        }
        await sleep(PAUSE_MS);
      }
      if (!stopped) port.postMessage({ kind: 'done' });
    } catch (err) {
      if (!stopped) port.postMessage({ kind: 'done', error: err.message });
    } finally {
      if (created && tabId != null) chrome.tabs.remove(tabId).catch(() => {});
    }
  });
});
