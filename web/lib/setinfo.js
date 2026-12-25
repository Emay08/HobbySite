/**
 * Set codes shown the same way everywhere: coloured by the card's rarity (like GoatBots' set
 * icons) with the set's full name as a hover label.
 *
 *   setTag('CMM', { id: '123' })                    rarity of MTGO ID 123
 *   setTag('CMM', { name: 'Jeweled Lotus' })        rarity of that card in that set
 *   setTag('CMM', { rarity: 'Mythic' })             rarity you already have
 *
 * Rarities come from GoatBots' card list (the `cards` collection, refreshed by the daily
 * job), kept in memory and reloaded every 30 minutes. Set names come from Scryfall's set
 * list (their `mtgo_code`, else the set code), fetched at most once a week and kept in
 * `meta` so a restart doesn't fetch it again.
 */
const RELOAD_MS = 30 * 60 * 1000;
const SETS_MAX_AGE_MS = 7 * 86400000;

const state = { byId: new Map(), byNameSet: new Map(), setNames: new Map(), loadedAt: 0, loading: null, getDb: null };

const norm = (s) =>
  String(s || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[‘’`]/g, "'")
    .trim()
    .toLowerCase();
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function rarityClass(r) {
  r = String(r || '').toLowerCase();
  return r.startsWith('mythic') ? 'mythic' : r.startsWith('rare') ? 'rare' : r.startsWith('uncommon') ? 'uncommon' : r.startsWith('common') ? 'common' : 'other';
}
const RARITY_NAME = { mythic: 'Mythic rare', rare: 'Rare', uncommon: 'Uncommon', common: 'Common' };

async function loadSetNames(db, fetchImpl = fetch, now = Date.now()) {
  const meta = db.collection('meta');
  const cached = await meta.findOne({ _id: 'scryfallSets' });
  if (cached && cached.names && now - new Date(cached.at).getTime() < SETS_MAX_AGE_MS) return cached.names;
  if (process.env.SCRYFALL_DISABLED === '1') return (cached && cached.names) || {};
  try {
    const res = await fetchImpl('https://api.scryfall.com/sets', { headers: { Accept: 'application/json', 'User-Agent': 'VaultMTGOManager/1.0' }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    const names = {};
    for (const s of body.data || []) {
      // MTGO's own code where Scryfall knows it, so e.g. MTGO "DAR" finds Dominaria
      if (s.code) names[String(s.code).toUpperCase()] = names[String(s.code).toUpperCase()] || s.name;
      if (s.mtgo_code) names[String(s.mtgo_code).toUpperCase()] = s.name;
    }
    await meta.updateOne({ _id: 'scryfallSets' }, { $set: { at: new Date(now), names } }, { upsert: true });
    return names;
  } catch (err) {
    return (cached && cached.names) || {};
  }
}

async function reload(db) {
  const [cards, names] = await Promise.all([
    db.collection('cards').find({}, { projection: { name: 1, set: 1, rarity: 1 } }).toArray(),
    loadSetNames(db),
  ]);
  const byId = new Map();
  const byNameSet = new Map();
  for (const c of cards) {
    if (!c.rarity) continue;
    byId.set(String(c._id), c.rarity);
    byNameSet.set(`${norm(c.name)}|${String(c.set || '').toUpperCase()}`, c.rarity);
  }
  state.byId = byId;
  state.byNameSet = byNameSet;
  state.setNames = new Map(Object.entries(names));
  state.loadedAt = Date.now();
}

/** Start loading, and reload in the background whenever the data is older than 30 minutes. */
function refresh() {
  if (!state.getDb || state.loading || Date.now() - state.loadedAt < RELOAD_MS) return state.loading;
  state.loading = reload(state.getDb())
    .catch(() => {})
    .finally(() => (state.loading = null));
  return state.loading;
}

function start(getDb) {
  state.getDb = getDb;
  return refresh();
}

function rarityOf(set, { id, name, rarity } = {}) {
  if (rarity) return rarity;
  if (id != null && state.byId.has(String(id))) return state.byId.get(String(id));
  if (name) return state.byNameSet.get(`${norm(name)}|${String(set || '').toUpperCase()}`) || '';
  return '';
}

function setName(set) {
  return state.setNames.get(String(set || '').toUpperCase()) || '';
}

/** The set code as HTML: coloured by rarity, full set name and rarity on hover. */
function setTag(set, ref = {}) {
  refresh();
  const code = String(set || '?');
  const cls = rarityClass(rarityOf(set, ref));
  const name = setName(set);
  const tip = [name || code, RARITY_NAME[cls]].filter(Boolean).join(' · ');
  return `<span class="setcode rarity-${cls}" data-tip="${esc(tip)}" aria-label="${esc(name || code)}">${esc(code)}</span>`;
}

module.exports = { setTag, setName, rarityOf, rarityClass, start, reload, loadSetNames, _state: state };
