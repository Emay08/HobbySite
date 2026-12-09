/**
 * Live prices from MTGO vendors, fetched on demand for one card name at a time
 * (when you open a card page) and cached briefly. Low volume by design: one request
 * per vendor per card view, the same as searching their site by hand.
 *
 * GoatBots is deliberately not here: its live prices are drawn as obfuscated images
 * to stop automated reading, and it publishes a daily price file for projects like
 * this one instead (used by the daily price sync).
 *
 * Wording from your side of the trade:
 *   sell = the vendor's selling price (what you pay to buy from them)
 *   buy  = the vendor's buying price (what you get if you sell to them)
 */
const { parseHTML } = require('linkedom');

const TTL_MS = 2 * 60 * 1000;
const TIMEOUT_MS = 8000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const cache = new Map();
// Cardhoarder answers server requests from cloud hosts with a Cloudflare block (HTTP 403).
// After a block, stop asking for a while instead of retrying on every card view.
const BLOCK_BACKOFF_MS = 6 * 3600 * 1000;
const blocked = { cardhoarder: 0 };

const num = (v) => {
  const n = parseFloat(String(v ?? '').replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && String(v).trim() !== '-' ? n : null;
};
const norm = (s) =>
  String(s || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[‘’`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

// ------------------------------------------------------------------ Cardhoarder

/** Parses Cardhoarder's /cards/search JSON. Its card id is the MTGO catalog ID. */
function parseCardhoarder(json, name) {
  const rows = (json && json.data && json.data.cards && json.data.cards.data) || [];
  return rows
    .filter((c) => norm(c.name) === norm(name))
    .map((c) => ({
      mtgoId: String(c.id),
      set: c.set_code || (c.set && c.set.code) || '',
      foil: !!c.is_foil,
      sell: num(c.amount),
      buy: c.is_buylisted ? num(c.amount_buy) : null,
      stock: Number.isFinite(c.quantity_for_purchase) ? c.quantity_for_purchase : null,
      label: `${c.set_code}${c.set_number ? ` #${c.set_number}` : ''}`,
    }));
}

async function cardhoarder(name, fetchImpl = fetch, now = Date.now()) {
  if (blocked.cardhoarder > now) throw Object.assign(new Error('blocked by Cardhoarder (HTTP 403)'), { blocked: true });
  const params = new URLSearchParams({
    cardname: `"${name}"`, set_code: '', format: '', price_gte: '', price_lte: '', sort: 'release-date:number-asc',
    is_rentable_only: '', is_buylisted_only: '', in_stock_for_purchase: '', in_stock_for_rent: '', exclude_promos: '',
    finish: '', rarity: '', page: '1',
  });
  const out = [];
  for (let page = 1; page <= 5; page++) {
    params.set('page', String(page));
    const res = await fetchImpl(`https://www.cardhoarder.com/cards/search?${params}`, {
      headers: { Accept: 'application/json', 'User-Agent': UA, 'X-Requested-With': 'XMLHttpRequest' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 403) {
      blocked.cardhoarder = now + BLOCK_BACKOFF_MS;
      throw Object.assign(new Error('blocked by Cardhoarder (HTTP 403)'), { blocked: true });
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    out.push(...parseCardhoarder(json, name));
    const meta = json.data && json.data.cards && json.data.cards.meta;
    if (!meta || meta.current_page >= meta.last_page) break;
  }
  return out;
}

// ------------------------------------------------------------------ Dojo

/**
 * Parses the HTML table Dojo's ajax.php returns. Columns are found by their header text
 * (Rarity, Collector #, Product, Buy TIX, Sell TIX, Stock), so an added or moved column
 * doesn't shift the prices. The set is in the rarity icon's title, "Rare - Masters Edition (MED)".
 * Older pages wrote variants into the product name, e.g. "Force of Will (Retro Frame)".
 */
function parseDojo(html, name) {
  const { document } = parseHTML(`<html><body>${/<table/i.test(html) ? html : `<table>${html}</table>`}</body></html>`);
  const col = {};
  document.querySelectorAll('thead th').forEach((th, i) => {
    const h = th.textContent.replace(/\s+/g, '').toLowerCase();
    if (h.startsWith('rarity')) col.rarity = i;
    else if (h.startsWith('collector')) col.collector = i;
    else if (h.startsWith('product')) col.product = i;
    else if (h.startsWith('buy')) col.buy = i;
    else if (h.startsWith('sell')) col.sell = i;
    else if (h.startsWith('stock')) col.stock = i;
  });
  if (col.buy == null || col.sell == null) throw new Error("Dojo's price table has changed (no Buy/Sell columns found)");
  const out = [];
  for (const tr of document.querySelectorAll('tr')) {
    const a = tr.querySelector('a[href*="mtgoProduct"]');
    if (!a) continue;
    const cells = Array.from(tr.children);
    const text = (i) => (i != null && cells[i] ? cells[i].textContent.replace(/\s+/g, ' ').trim() : '');
    const product = a.textContent.replace(/\s+/g, ' ').trim();
    const m = product.match(/^(.*?)(?:\s+\(([^)]+)\))?$/);
    const base = m ? m[1] : product;
    if (norm(base) !== norm(name)) continue;
    const icon = (col.rarity != null && cells[col.rarity] && cells[col.rarity].querySelector('img')) || tr.querySelector('img.image-rarity');
    const rarityTitle = (icon && icon.getAttribute('title')) || '';
    const stockText = text(col.stock);
    out.push({
      set: ((rarityTitle.match(/\(([^)]+)\)\s*$/) || [])[1] || '').toUpperCase(),
      collector: text(col.collector) || null,
      foil: !!tr.querySelector('img[title="Foil"]'),
      variant: m && m[2] ? m[2] : null,
      buy: num(text(col.buy)),
      sell: num(text(col.sell)),
      stock: /^\d+$/.test(stockText) ? parseInt(stockText, 10) : null,
      url: `https://www.dojotradebots.com${a.getAttribute('href')}`,
      label: product,
    });
  }
  return out;
}

async function dojo(name, fetchImpl = fetch) {
  const body = new FormData();
  for (const [k, v] of [
    ['referrer', '/mtgoPrices'], ['function', 'drawPageTableOutputAjax'], ['pageName', 'mtgoPrices'], ['subPageName', ''],
    ['table-sort-column', ''], ['table-sort-direction', 'asc'], ['filter-search-product-name', name],
    ['table-sort-column-select', 'mtgoProductName'], ['table-filter-pagination-limit', '100'], ['table-filter-pagination-page', '1'],
  ]) body.append(k, v);
  const res = await fetchImpl('https://www.dojotradebots.com/ajax.php', {
    method: 'POST',
    body,
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return parseDojo((json.callbackData && json.callbackData.html) || '', name);
}

// ------------------------------------------------------------------ via the home runner

const HOME_STALE_MS = 3 * 60000;
const HOME_WAIT_MS = 9000;

/**
 * Cardhoarder refuses Azure's addresses, so while the home runner on hobbymini is checking in
 * (functions/src/lib/homeRunner.js), the lookup is queued in `vendor_requests` and the runner
 * answers it from the home connection, usually within a couple of seconds.
 */
async function homeActive(db, now) {
  const s = await db.collection('monitor_state').findOne({ _id: 'home-runner' }, { projection: { lastBeat: 1 } });
  return !!(s && s.lastBeat && now - new Date(s.lastBeat) < HOME_STALE_MS);
}

async function cardhoarderViaHome(db, name, { now = Date.now(), waitMs = HOME_WAIT_MS, pollMs = 300 } = {}) {
  const coll = db.collection('vendor_requests');
  const _id = `cardhoarder|${norm(name)}`;
  await coll.updateOne(
    { _id },
    { $set: { vendor: 'cardhoarder', name, status: 'pending', requestedAt: new Date(now) }, $unset: { result: '', doneAt: '' } },
    { upsert: true }
  );
  const until = Date.now() + waitMs;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, pollMs));
    const d = await coll.findOne({ _id }, { projection: { status: 1, result: 1 } });
    if (d && d.status === 'done' && d.result) {
      if (!d.result.ok) throw Object.assign(new Error(d.result.error), { blocked: !!d.result.blocked });
      return d.result.rows;
    }
  }
  throw new Error('no answer from the home runner yet — reload in a moment');
}

// ------------------------------------------------------------------ combined

async function settle(fn) {
  try {
    return { ok: true, rows: await fn() };
  } catch (err) {
    return { ok: false, error: err.name === 'TimeoutError' ? 'timed out' : err.message, ...(err.blocked ? { blocked: true } : {}) };
  }
}

/** Live prices for one card name from all vendors, cached for TTL_MS. */
/**
 * Cardhoarder's sell prices from last night (MTGJSON, stored by the daily job in
 * `ch_prices`), for every version of the card: shown when the live lookup isn't available.
 */
async function cardhoarderNightly(db, name) {
  const ids = (await db.collection('cards').find({ name }, { projection: { _id: 1 } }).toArray()).map((c) => String(c._id));
  if (!ids.length) return null;
  const rows = await db.collection('ch_prices').find({ _id: { $in: ids } }, { projection: { sell: 1, date: 1 } }).toArray();
  if (!rows.length) return null;
  const byId = {};
  for (const r of rows) byId[r._id] = r.sell;
  return { date: rows.map((r) => r.date).sort().pop(), byId };
}

async function livePrices(name, { fetchImpl = fetch, now = Date.now(), db = null } = {}) {
  if (process.env.VENDOR_LIVE_DISABLED === '1') {
    return { fetchedAt: new Date(now).toISOString(), vendors: {}, disabled: true };
  }
  const key = norm(name);
  const hit = cache.get(key);
  const nightly = db ? await cardhoarderNightly(db, name).catch(() => null) : null;
  if (hit && now - hit.at < TTL_MS) return { ...hit.data, cached: true, ...(nightly ? { cardhoarderNightly: nightly } : {}) };
  const viaHome = db ? await homeActive(db, now).catch(() => false) : false;
  const [ch, dj] = await Promise.all([
    settle(() => (viaHome ? cardhoarderViaHome(db, name, { now }) : cardhoarder(name, fetchImpl, now))),
    settle(() => dojo(name, fetchImpl)),
  ]);
  if (viaHome) ch.via = 'home';
  const data = { fetchedAt: new Date(now).toISOString(), vendors: { cardhoarder: ch, dojo: dj } };
  if (ch.ok || ch.blocked) cache.set(key, { at: now, data }); // don't cache "no answer yet"
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return nightly ? { ...data, cardhoarderNightly: nightly } : data;
}

/** GoatBots card page URL (their slugs: lower case, punctuation dropped, spaces → dashes). */
function goatbotsUrl(name) {
  const slug = norm(name).replace(/['",.!?:]/g, '').replace(/\s*\/\/\s*/g, '-').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `https://www.goatbots.com/card/${slug}`;
}

module.exports = { cardhoarderNightly, cardhoarderViaHome, livePrices, parseCardhoarder, parseDojo, goatbotsUrl, cardhoarder, dojo, _cache: cache, _blocked: blocked };
