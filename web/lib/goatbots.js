/**
 * GoatBots' live prices, shown as GoatBots draws them.
 *
 * GoatBots' card pages (/card/<name>, allowed by their robots.txt) draw each version's buy
 * and sell price as an SVG shape rather than text, so programs can't read the numbers. This
 * module does not read them either: it copies each version's price shapes, unchanged, so
 * the sell page can show them next to Dojo's and Cardhoarder's prices for you to read.
 * The site never turns them into numbers, compares them or stores them.
 *
 * Their robots.txt asks for 3 seconds between requests, so pages are fetched one at a time
 * at least 3 seconds apart, and each card's page is reused for 10 minutes.
 *
 * The same page shows each version's stock as plain markup (not hidden): a level (high,
 * medium, low, out) and how widely it's stocked ("All Bots", "Most Bots", "Foil Bots"…).
 * Every time a page is fetched, those are recorded in `gb_stock` (spot samples, for finding
 * patterns later), and each version's own card image address is passed on, for versions
 * Scryfall has no image of (MTGO-only printings such as retro frames of modern cards).
 */
const { parseHTML } = require('linkedom');

const CRAWL_DELAY_MS = 3000;
const CACHE_MS = 10 * 60 * 1000;
const UA = 'Mozilla/5.0 (personal MTGO collection tracker; one page per card you own)';
const cache = new Map();
let nextSlot = 0;

const norm = (s) =>
  String(s || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[‘’`]/g, "'")
    .trim()
    .toLowerCase();

function cardUrl(name) {
  const slug = norm(name).replace(/['",.!?:]/g, '').replace(/\s*\/\/\s*/g, '-').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `https://www.goatbots.com/card/${slug}`;
}

const VIEWBOX = /^-?[\d.]+(?:[ ,]+-?[\d.]+){3}$/;
const PATH_D = /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]+$/;

/** Rebuilds a <symbol> as a standalone SVG from its viewBox and path outlines only. */
function copyShape(symbol) {
  if (!symbol) return null;
  const vb = (symbol.getAttribute('viewBox') || '').trim();
  if (!VIEWBOX.test(vb)) return null;
  const paths = Array.from(symbol.querySelectorAll('path'))
    .map((p) => (p.getAttribute('d') || '').trim())
    .filter((d) => d && d.length < 200000 && PATH_D.test(d));
  if (!paths.length) return null;
  return `<svg class="gb-price" viewBox="${vb}" aria-hidden="true" focusable="false">${paths.map((d) => `<path d="${d}" fill="currentColor"/>`).join('')}</svg>`;
}

const LEVELS = ['high', 'medium', 'low', 'out'];
function stockOf(li) {
  const div = li.querySelector('.stock');
  if (!div) return null;
  const level = LEVELS.find((l) => div.classList.contains(l)) || null;
  const bots = (div.getAttribute('data-hover') || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  return level || bots ? { level, bots } : null;
}

/** GoatBots' own image of this exact version: /img/cards/<data-img>.jpg */
function imageOf(li) {
  const el = li.querySelector('.img[data-img]');
  const id = el && el.getAttribute('data-img');
  return id && /^[a-z0-9-]+$/.test(id) ? `https://www.goatbots.com/img/cards/${id}.jpg` : null;
}

/**
 * Stock spot samples: one document per version per fetch, except that an unchanged reading
 * within 6 hours of the last one isn't stored again.
 */
async function recordStock(db, name, rows, now = new Date()) {
  const coll = db.collection('gb_stock');
  const nameLower = norm(name);
  const docs = [];
  for (const r of rows) {
    if (!r.stock) continue;
    const key = { nameLower, set: r.set, foil: r.foil, variant: r.variant };
    const last = await coll.find(key).sort({ at: -1 }).limit(1).next();
    if (last && last.level === r.stock.level && last.bots === r.stock.bots && now - last.at < 6 * 3600000) continue;
    docs.push({ ...key, name, level: r.stock.level, bots: r.stock.bots, at: now });
  }
  if (docs.length) await coll.insertMany(docs);
  return docs.length;
}

/**
 * One entry per version on a GoatBots card page: its label ("Japanese"), set code, foil,
 * and the buy and sell price shapes (or the text GoatBots shows instead, e.g. "-").
 */
function parseCardPage(html) {
  const { document } = parseHTML(html);
  const out = [];
  for (const li of document.querySelectorAll('ul.price-list.card li')) {
    if (li.classList.contains('header')) continue;
    const nameEl = li.querySelector('.name');
    if (!nameEl) continue;
    const label = nameEl.textContent.replace(/\s+/g, ' ').trim();
    const hover = (li.querySelector('.rarity') && li.querySelector('.rarity').getAttribute('data-hover')) || '';
    const cell = (cls) => {
      const div = li.querySelector(`.${cls}`);
      if (!div) return { svg: null, text: '' };
      const use = div.querySelector('use');
      const ref = use ? (use.getAttribute('href') || use.getAttribute('xlink:href') || '').replace(/^#/, '') : '';
      const symbol = ref && /^[\w-]+$/.test(ref) ? document.getElementById(ref) : null;
      return { svg: copyShape(symbol), text: use ? '' : div.textContent.replace(/\s+/g, ' ').trim().slice(0, 20) };
    };
    out.push({
      label,
      variant: label.replace(/\s*\([^)]*\)\s*$/, '').trim(), // "Japanese (SOS Mystical Archive)" → "Japanese"
      setName: (label.match(/\(([^)]*)\)\s*$/) || [])[1] || '',
      set: ((hover.match(/\(([^)]+)\)\s*$/) || [])[1] || '').toUpperCase(),
      foil: li.getAttribute('data-foil') === '1',
      buy: cell('buy'),
      sell: cell('sell'),
      stock: stockOf(li),
      img: imageOf(li),
    });
  }
  return out;
}

async function politeFetch(url, fetchImpl) {
  const wait = Math.max(0, nextSlot - Date.now());
  nextSlot = Math.max(Date.now(), nextSlot) + CRAWL_DELAY_MS;
  if (wait) await new Promise((r) => setTimeout(r, wait));
  const res = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`GoatBots answered HTTP ${res.status}`);
  return res.text();
}

async function livePriceShapes(name, { fetchImpl = fetch, now = Date.now(), db = null } = {}) {
  const url = cardUrl(name);
  const hit = cache.get(url);
  if (hit && now - hit.at < CACHE_MS) return { ...hit.data, cached: true };
  let data;
  try {
    const rows = parseCardPage(await politeFetch(url, fetchImpl));
    data = rows.length ? { ok: true, url, fetchedAt: new Date(now).toISOString(), rows } : { ok: false, url, error: 'no versions found on the GoatBots page' };
  } catch (err) {
    data = { ok: false, url, error: err.name === 'TimeoutError' ? 'GoatBots timed out' : err.message };
  }
  if (data.ok) {
    cache.set(url, { at: now, data });
    if (db) await recordStock(db, name, data.rows, new Date(now)).catch(() => {});
  }
  return data;
}

/**
 * GoatBots' image of one MTGO printing, for printings Scryfall has no image of. Looked up on
 * the card's GoatBots page (same set and finish); when GoatBots has several versions there,
 * the one with a variant name (e.g. "Retro") is taken, since printings Scryfall lacks are
 * MTGO-only variants; if that still leaves more than one, no image rather than a wrong one.
 * Answers are kept in `card_images` (a miss is retried after a day).
 */
async function imageFor(db, mtgoId, { fetchImpl = fetch, now = Date.now() } = {}) {
  const id = String(mtgoId);
  const cache = db.collection('card_images');
  const hit = await cache.findOne({ _id: id });
  if (hit && (hit.url || now - new Date(hit.at).getTime() < 86400000)) return hit.url || null;
  const card = await db.collection('cards').findOne({ _id: id }, { projection: { name: 1, set: 1, foil: 1 } });
  if (!card) return null;
  const page = await livePriceShapes(card.name, { fetchImpl, now, db });
  let url = null;
  if (page.ok) {
    let cands = page.rows.filter((r) => r.set === String(card.set || '').toUpperCase() && r.foil === !!card.foil && r.img);
    if (cands.length > 1) {
      const variant = cands.filter((r) => r.variant.toLowerCase().replace(/\bfoil\b|\bregular\b/g, '').trim());
      cands = variant.length ? variant : cands;
    }
    if (cands.length === 1) url = cands[0].img;
  }
  await cache.updateOne({ _id: id }, { $set: { url, at: new Date(now), name: card.name } }, { upsert: true });
  return url;
}

module.exports = { imageFor, livePriceShapes, recordStock, parseCardPage, copyShape, cardUrl, _cache: cache, _resetQueue: () => (nextSlot = 0) };
