/**
 * Cardhoarder's sell prices, nightly, from MTGJSON (https://mtgjson.com, an open data
 * project that publishes prices from its partners). Cardhoarder's own site refuses
 * automated lookups, and MTGJSON has their retail (sell) prices for MTGO, though not their
 * buy prices: every Cardhoarder "buylist" in MTGJSON is empty.
 *
 *   AllPricesToday.json.gz        card UUID → { mtgo: { cardhoarder: { retail: { normal, foil } } } }
 *   csv/cardIdentifiers.csv.gz    card UUID → mtgoId (normal) and mtgoFoilId
 *
 * Stored in `ch_prices`: { _id: MTGO id, sell, date } for every MTGO printing with a price.
 */
const zlib = require('zlib');

const BASE = process.env.MTGJSON_BASE || 'https://mtgjson.com/api/v5';
const UA = 'VaultMTGOManager/1.0 (personal collection site)';

async function download(url, fetchImpl = fetch) {
  const res = await fetchImpl(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`MTGJSON: HTTP ${res.status} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  return (buf[0] === 0x1f && buf[1] === 0x8b ? zlib.gunzipSync(buf) : buf).toString('utf8');
}

/** One CSV line → fields (handles quoted fields with commas and "" escapes). */
function csvLine(line) {
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') (cur += '"'), i++;
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') out.push(cur), (cur = '');
    else cur += c;
  }
  out.push(cur);
  return out;
}

/** uuid → { normal: mtgoId, foil: mtgoFoilId } for printings that exist on MTGO. */
function parseIdentifiers(csv) {
  const lines = csv.split(/\r?\n/);
  const head = csvLine(lines[0]);
  const iu = head.indexOf('uuid');
  const io = head.indexOf('mtgoId');
  const iof = head.indexOf('mtgoFoilId');
  if (iu < 0 || io < 0) throw new Error('MTGJSON cardIdentifiers.csv: no uuid/mtgoId columns');
  const map = new Map();
  for (let n = 1; n < lines.length; n++) {
    const line = lines[n];
    if (!line) continue;
    const f = csvLine(line);
    const normal = f[io] || '';
    const foil = iof >= 0 ? f[iof] || '' : '';
    if (normal || foil) map.set(f[iu], { normal, foil });
  }
  return map;
}

const latest = (byDate) => {
  if (!byDate) return null;
  const dates = Object.keys(byDate).sort();
  if (!dates.length) return null;
  const d = dates[dates.length - 1];
  return { date: d, price: Number(byDate[d]) };
};

/** MTGO id → { sell, date } from AllPricesToday + the identifier map. */
function cardhoarderPrices(pricesJson, ids) {
  const data = (typeof pricesJson === 'string' ? JSON.parse(pricesJson) : pricesJson).data || {};
  const out = new Map();
  for (const [uuid, formats] of Object.entries(data)) {
    const ch = formats && formats.mtgo && formats.mtgo.cardhoarder;
    const id = ids.get(uuid);
    if (!ch || !id) continue;
    const retail = ch.retail || {};
    for (const [finish, mtgoId] of [['normal', id.normal], ['foil', id.foil]]) {
      const p = latest(retail[finish]);
      if (mtgoId && p && Number.isFinite(p.price)) out.set(String(mtgoId), { sell: p.price, date: p.date });
    }
  }
  return out;
}

async function runMtgjson(db, { fetchImpl = fetch, log = () => {}, now = new Date() } = {}) {
  const [idsCsv, pricesText] = await Promise.all([
    download(`${BASE}/csv/cardIdentifiers.csv.gz`, fetchImpl),
    download(`${BASE}/AllPricesToday.json.gz`, fetchImpl),
  ]);
  const ids = parseIdentifiers(idsCsv);
  const prices = cardhoarderPrices(pricesText, ids);
  if (!prices.size) throw new Error('MTGJSON: no Cardhoarder MTGO prices found');
  const coll = db.collection('ch_prices');
  const ops = [...prices].map(([id, p]) => ({ updateOne: { filter: { _id: id }, update: { $set: { sell: p.sell, date: p.date, storedAt: now } }, upsert: true } }));
  for (let i = 0; i < ops.length; i += 5000) await coll.bulkWrite(ops.slice(i, i + 5000), { ordered: false });
  await db.collection('meta').updateOne({ _id: 'mtgjson' }, { $set: { updatedAt: now, cardhoarderPrices: prices.size } }, { upsert: true });
  log(`MTGJSON: Cardhoarder sell prices for ${prices.size} MTGO printings`);
  return prices.size;
}

module.exports = { runMtgjson, parseIdentifiers, cardhoarderPrices, csvLine };
