/**
 * The Browse list on the collection page: what its address can say (search, filters, sort,
 * page) and how that maps to and from query parameters.
 */

/** Columns in table order. kind: 'text' has no filter icon, 'list' = checkboxes, 'range' = min/max. */
const COLUMNS = [
  { key: 'name', label: 'Card', kind: 'text', firstDir: 'asc' },
  { key: 'set', label: 'Set', kind: 'list', firstDir: 'asc' },
  { key: 'rarity', label: 'Rarity', kind: 'list', firstDir: 'asc' },
  { key: 'qty', label: 'Qty', kind: 'range', firstDir: 'desc' },
  { key: 'price', label: 'Price', kind: 'range', firstDir: 'desc', unit: 'tix' },
  { key: 'value', label: 'Total', kind: 'range', firstDir: 'desc', unit: 'tix' },
];
const LISTS = COLUMNS.filter((c) => c.kind === 'list').map((c) => c.key);
const RANGES = COLUMNS.filter((c) => c.kind === 'range').map((c) => c.key);

/** Stands for "no set" / "no rarity" (Event Tickets, for example) in the address. */
const BLANK = '-';

const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

function parseList(v) {
  const items = text(v, 8000).split(',').map((s) => s.trim()).filter(Boolean);
  return [...new Set(items)].slice(0, 1000);
}

function parseBound(v) {
  const s = text(v, 20).trim();
  const n = Number(s);
  return s && Number.isFinite(n) && n >= 0 ? n : null;
}

/** Reads req.query into { q, set: [], rarity: [], ranges: { qty: {min, max}, … }, sort, dir, page }. */
function parseBrowse(params = {}) {
  const col = COLUMNS.find((c) => c.key === params.sort) || COLUMNS.find((c) => c.key === 'value');
  const ranges = {};
  for (const key of RANGES) ranges[key] = { min: parseBound(params[`${key}Min`]), max: parseBound(params[`${key}Max`]) };
  return {
    q: text(params.q, 100).trim(),
    set: parseList(params.set).map((s) => s.toUpperCase()),
    rarity: parseList(params.rarity),
    ranges,
    sort: col.key,
    dir: ['asc', 'desc'].includes(params.dir) ? params.dir : col.firstDir,
    page: Math.min(100000, Math.max(1, parseInt(params.page, 10) || 1)),
  };
}

/** True when this column narrows the list. */
function isFiltered(query, key) {
  if (LISTS.includes(key)) return query[key].length > 0;
  const r = query.ranges[key];
  return !!r && (r.min !== null || r.max !== null);
}

function hasFilters(query) {
  return !!query.q || COLUMNS.some((c) => isFiltered(query, c.key));
}

/** The address for a query, with changes applied. Leaves out everything that's at its default. */
function browseUrl(query, changes = {}) {
  const next = { ...query, ...changes };
  const p = new URLSearchParams();
  if (next.q) p.set('q', next.q);
  for (const key of LISTS) if (next[key].length) p.set(key, next[key].join(','));
  for (const key of RANGES) {
    const { min, max } = next.ranges[key];
    if (min !== null) p.set(`${key}Min`, min);
    if (max !== null) p.set(`${key}Max`, max);
  }
  if (next.sort !== 'value' || next.dir !== 'desc') {
    p.set('sort', next.sort);
    p.set('dir', next.dir);
  }
  if (next.page > 1) p.set('page', next.page);
  const s = p.toString();
  return `/mtgo/collection${s ? `?${s}` : ''}#browse`;
}

module.exports = { COLUMNS, BLANK, parseBrowse, isFiltered, hasFilters, browseUrl };
