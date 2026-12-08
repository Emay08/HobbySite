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

async function livePriceShapes(name, { fetchImpl = fetch, now = Date.now() } = {}) {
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
  if (data.ok) cache.set(url, { at: now, data });
  return data;
}

module.exports = { livePriceShapes, parseCardPage, copyShape, cardUrl, _cache: cache, _resetQueue: () => (nextSlot = 0) };
