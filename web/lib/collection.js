const { getDb, getClient } = require('./db');
const { recordPendingChanges } = require('./reconcile');
const { BLANK } = require('./browse');

/** Event Tickets (MTGO ID 1) are worth exactly 1 tix each. */
const EVENT_TICKET_ID = '1';

/** Pipeline stage that joins each collection entry to its latest price. */
const PRICE_LOOKUP = [
  {
    $lookup: {
      from: 'prices',
      localField: 'mtgoId',
      foreignField: '_id',
      as: 'p',
    },
  },
  {
    $addFields: {
      price: {
        $cond: [
          { $eq: ['$mtgoId', EVENT_TICKET_ID] },
          1,
          { $ifNull: [{ $arrayElemAt: ['$p.price', 0] }, null] },
        ],
      },
    },
  },
  { $addFields: { value: { $multiply: [{ $ifNull: ['$price', 0] }, '$qty'] } } },
  { $project: { p: 0 } },
];

async function getSummary() {
  const db = getDb();
  const [totals] = await db
    .collection('collection')
    .aggregate([
      ...PRICE_LOOKUP,
      {
        $group: {
          _id: null,
          totalValue: { $sum: '$value' },
          totalCards: { $sum: '$qty' },
          uniqueCards: { $sum: 1 },
          unpriced: { $sum: { $cond: [{ $eq: ['$price', null] }, 1, 0] } },
          foilValue: { $sum: { $cond: ['$foil', '$value', 0] } },
          // for the Browse filters' sliders; $min and $max skip the nulls of unpriced cards
          minQty: { $min: '$qty' },
          maxQty: { $max: '$qty' },
          minPrice: { $min: '$price' },
          maxPrice: { $max: '$price' },
          minValue: { $min: { $cond: [{ $eq: ['$price', null] }, null, '$value'] } },
          maxValue: { $max: '$value' },
        },
      },
    ])
    .toArray();

  const lastUpload = await db.collection('uploads').find().sort({ uploadedAt: -1 }).limit(1).next();
  const priceMeta = await db.collection('meta').findOne({ _id: 'priceSync' });

  return {
    totalValue: totals?.totalValue || 0,
    totalCards: totals?.totalCards || 0,
    uniqueCards: totals?.uniqueCards || 0,
    unpriced: totals?.unpriced || 0,
    foilValue: totals?.foilValue || 0,
    limits: {
      qty: { min: totals?.minQty ?? 0, max: totals?.maxQty ?? 0 },
      price: { min: totals?.minPrice ?? 0, max: totals?.maxPrice ?? 0 },
      value: { min: totals?.minValue ?? 0, max: totals?.maxValue ?? 0 },
    },
    lastUpload,
    pricesUpdatedAt: priceMeta?.updatedAt || null,
  };
}

async function getBreakdown(field) {
  return getDb()
    .collection('collection')
    .aggregate([
      ...PRICE_LOOKUP,
      {
        $group: {
          _id: `$${field}`,
          value: { $sum: '$value' },
          cards: { $sum: '$qty' },
        },
      },
      { $sort: { value: -1 } },
    ])
    .toArray();
}

/** Rarities from lowest to highest, for sorting. Others come after these. */
const RARITY_ORDER = ['basic land', 'land', 'common', 'uncommon', 'rare', 'mythic', 'mythic rare'];

/** Matches the ticked options of a checkbox filter; BLANK is the option for cards without a value. */
function listMatch(values) {
  return { $in: values.flatMap((v) => (v === BLANK ? ['', null] : [v])) };
}

/** Fields to sort by for each column. Cards without a value come last in both directions. */
function sortStages(sort, dir) {
  const d = dir === 'asc' ? 1 : -1;
  const blank = { price: '$price', value: '$price', set: '$set', rarity: '$rarity' }[sort];
  const rarity = { $indexOfArray: [RARITY_ORDER, { $toLower: { $ifNull: ['$rarity', ''] } }] };
  return [
    {
      $addFields: {
        sortBlank: blank ? { $in: [{ $ifNull: [blank, ''] }, ['']] } : false,
        ...(sort === 'rarity' ? { sortRarity: { $cond: [{ $lt: [rarity, 0] }, RARITY_ORDER.length, rarity] } } : {}),
        ...(sort === 'name' ? { sortName: { $toLower: '$name' } } : {}),
      },
    },
    {
      $sort: {
        sortBlank: 1,
        ...(sort === 'rarity' ? { sortRarity: d, rarity: d } : { [sort === 'name' ? 'sortName' : sort]: d }),
        // ties in a fixed order, so no card is repeated or skipped between pages
        ...(sort === 'name' ? {} : { name: 1 }),
        ...(sort === 'set' ? {} : { set: 1 }),
        _id: 1,
      },
    },
    { $project: { sortBlank: 0, sortRarity: 0, sortName: 0 } },
  ];
}

/** One page of the Browse list, for a query from parseBrowse. Filters and sorts the whole collection. */
async function searchCards(query, { pageSize = 50 } = {}) {
  const match = {};
  if (query.q) match.name = { $regex: escapeRegex(query.q), $options: 'i' };
  if (query.set.length) match.set = listMatch(query.set);
  if (query.rarity.length) match.rarity = listMatch(query.rarity);

  // A hair of slack, because totals are floating point (3 × 0.1 is just over 0.3).
  const EPS = 1e-9;
  const inRange = [];
  for (const [key, { min, max }] of Object.entries(query.ranges)) {
    if (min === null && max === null) continue;
    inRange.push({ [key]: { ...(min !== null && { $gte: min - EPS }), ...(max !== null && { $lte: max + EPS }) } });
    if (key === 'value') inRange.push({ price: { $ne: null } }); // unpriced cards have value 0
  }

  const [result] = await getDb()
    .collection('collection')
    .aggregate([
      { $match: match },
      ...PRICE_LOOKUP,
      ...(inRange.length ? [{ $match: { $and: inRange } }] : []),
      {
        $facet: {
          rows: [...sortStages(query.sort, query.dir), { $skip: (query.page - 1) * pageSize }, { $limit: pageSize }],
          count: [{ $count: 'n' }],
        },
      },
    ])
    .toArray();

  return { rows: result.rows, total: result.count[0]?.n || 0 };
}

async function getValueHistory(days = 180) {
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  return getDb()
    .collection('value_history')
    .find({ date: { $gte: since } })
    .sort({ date: 1 })
    .toArray();
}

/**
 * Replaces the stored collection with the uploaded export, inside a
 * transaction when the cluster supports it (Atlas does).
 * Returns a diff summary versus the previous collection.
 */
async function replaceCollection(cards, meta) {
  const db = getDb();
  const coll = db.collection('collection');

  const previous = await coll.find({}, { projection: { qty: 1, name: 1, mtgoId: 1, set: 1, foil: 1 } }).toArray();
  const prevMap = new Map(previous.map((c) => [c._id, c]));
  const nextMap = new Map(cards.map((c) => [c._id, c]));

  const diff = { added: [], removed: [], changed: [] };
  for (const c of cards) {
    const p = prevMap.get(c._id);
    if (!p) diff.added.push({ name: c.name, qty: c.qty });
    else if (p.qty !== c.qty) diff.changed.push({ name: c.name, from: p.qty, to: c.qty });
  }
  for (const p of previous) {
    if (!nextMap.has(p._id)) diff.removed.push({ name: p.name, qty: p.qty });
  }

  const now = new Date();
  const docs = cards.map((c) => ({ ...c, updatedAt: now }));

  const session = getClient().startSession();
  try {
    await session.withTransaction(async () => {
      await coll.deleteMany({}, { session });
      if (docs.length) await coll.insertMany(docs, { session });
    });
  } catch (err) {
    // Standalone servers don't support transactions; fall back to non-atomic replace.
    if (/Transaction numbers are only allowed|replica set/i.test(err.message)) {
      await coll.deleteMany({});
      if (docs.length) await coll.insertMany(docs);
    } else {
      throw err;
    }
  } finally {
    await session.endSession();
  }

  // Per-card quantity changes, shown on each card's page and turned into unconfirmed
  // buys/sells. Skipped for the very first upload (everything would show as "added").
  let pending = null;
  const lastUpload = await db.collection('uploads').find().sort({ uploadedAt: -1 }).limit(1).next();
  if (meta.fresh) {
    // "Start fresh": the stored collection was wrong, so changes measured against it are
    // meaningless. Clear them; this upload becomes the new starting point.
    const [cc, pc] = await Promise.all([
      db.collection('collection_changes').deleteMany({}),
      db.collection('pending_changes').updateMany({ status: 'open' }, { $set: { status: 'dismissed', reason: 'fresh start', resolvedAt: now } }),
    ]);
    diff.fresh = { changesCleared: cc.deletedCount, pendingDismissed: pc.modifiedCount };
  } else if (previous.length) {
    const changes = [];
    const rec = (c, from, to) =>
      changes.push({ at: now, mtgoId: c.mtgoId || null, name: c.name, nameLower: c.name.toLowerCase(), set: c.set || '', foil: !!c.foil, from, to, change: to - from });
    for (const c of cards) {
      const p = prevMap.get(c._id);
      if (!p) rec(c, 0, c.qty);
      else if (p.qty !== c.qty) rec(c, p.qty, c.qty);
    }
    for (const p of previous) if (!nextMap.has(p._id)) rec(p, p.qty, 0);
    if (changes.length) {
      await db.collection('collection_changes').createIndex({ nameLower: 1, at: -1 });
      await db.collection('collection_changes').insertMany(changes);
      pending = await recordPendingChanges(db, changes, { windowStart: lastUpload ? lastUpload.uploadedAt : null, windowEnd: now });
    }
  }
  diff.pending = pending;

  await db.collection('uploads').insertOne({
    uploadedAt: now,
    filename: meta.filename,
    uniqueCards: cards.length,
    totalCards: cards.reduce((s, c) => s + c.qty, 0),
    added: diff.added.length,
    removed: diff.removed.length,
    changed: diff.changed.length,
    fresh: !!meta.fresh,
  });

  await recordTodayValue();
  return diff;
}

/** Upserts today's total collection value into value_history. */
async function recordTodayValue() {
  const { totalValue, totalCards } = await getSummary();
  const date = new Date().toISOString().slice(0, 10);
  await getDb()
    .collection('value_history')
    .updateOne({ date }, { $set: { date, totalValue, totalCards, at: new Date() } }, { upsert: true });
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Trades for the bottom of the collection page: everything dated in the last `days` days,
 * or the latest `min` if that's fewer. Spreadsheet entries without a date are left out.
 */
async function getRecentTrades({ days = 28, min = 10, max = 300, now = new Date() } = {}) {
  const coll = getDb().collection('trades');
  const tz = process.env.DISPLAY_TIMEZONE || 'America/Vancouver';
  const cutoff = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(now.getTime() - days * 86400000));
  const sort = { date: -1, at: -1, createdAt: -1 };
  const projection = { name: 1, set: 1, foil: 1, mtgoId: 1, direction: 1, qty: 1, price: 1, counterparty: 1, date: 1, at: 1, source: 1 };
  let rows = await coll.find({ date: { $gte: cutoff } }, { projection }).sort(sort).limit(max).toArray();
  const inWindow = rows.length;
  if (rows.length < min) rows = await coll.find({ date: { $type: 'string', $ne: '' } }, { projection }).sort(sort).limit(min).toArray();
  return { rows, days, inWindow, cutoff };
}

module.exports = {
  getRecentTrades,
  getSummary,
  getBreakdown,
  searchCards,
  getValueHistory,
  replaceCollection,
  recordTodayValue,
};
