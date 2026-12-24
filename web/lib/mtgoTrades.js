/**
 * Trades the MTGO reader saw complete in the client (routes/sync.js). They go in the same two
 * places as a GoatBots import: gb_trades (the History table) and trades (the per-card log).
 *
 * MTGO knows which cards and tickets changed hands but not a price per card, and bots keep
 * fractions of a ticket as credit. The reader adds prices and credit when it could read them from
 * the bot's chat; otherwise they stay empty. A GoatBots history has the exact prices, so when one
 * covers the same trade it replaces the reader's record.
 */
const { reconcile, localDate } = require('./reconcile');

const EVENT_TICKET_ID = '1';
const SAME_TRADE_MS = 15 * 60 * 1000;

function badTrade(message) {
  const err = new Error(message);
  err.expose = true;
  err.status = 400;
  return err;
}

/** What changed hands, for recognising the same trade in both sources. Tickets only count alone. */
function signature(items) {
  const cards = items.filter((i) => i.mtgoId !== EVENT_TICKET_ID);
  const qty = new Map();
  for (const i of cards.length ? cards : items) {
    const k = `${i.method}|${i.mtgoId}`;
    qty.set(k, (qty.get(k) || 0) + i.qty);
  }
  return [...qty].map(([k, n]) => `${k}|${n}`).sort().join(',');
}

function parseTrade(body, now) {
  const text = (v, max) => String(v ?? '').trim().slice(0, max);
  const amount = (v) => (Number.isFinite(v) && v >= 0 && v <= 1e6 ? v : null);
  const { token, partner, secondsAgo, items, getValue, giveValue, creditsBefore, creditsAfter } = body || {};
  if (!/^[0-9a-f-]{36}$/i.test(token || '')) throw badTrade('The trade has no valid token.');
  if (!Number.isFinite(secondsAgo) || secondsAgo < 0) throw badTrade('The trade has no valid age.');
  if (!Array.isArray(items) || !items.length || items.length > 1000) throw badTrade('The trade has no items.');
  return {
    _id: `mtgo|${token.toLowerCase()}`,
    // An age rather than a time, so a wrong clock on the PC can't move the trade to the other
    // side of a collection upload.
    at: new Date(now.getTime() - secondsAgo * 1000),
    bot: text(partner, 80),
    getValue: amount(getValue),
    giveValue: amount(giveValue),
    creditsBefore: amount(creditsBefore),
    creditsAfter: amount(creditsAfter),
    items: items.map((i) => {
      if (!['get', 'give'].includes(i.method) || !/^\d{1,10}$/.test(i.mtgoId || '') || !Number.isInteger(i.qty) || i.qty < 1 || !text(i.name, 150)) {
        throw badTrade("One of the trade's items isn't valid.");
      }
      return { method: i.method, mtgoId: i.mtgoId, name: text(i.name, 150), set: text(i.set, 20).toUpperCase(), rarity: text(i.rarity, 30), foil: i.foil === true, qty: i.qty, price: amount(i.price) };
    }),
  };
}

/** Stores one trade. Sending the same one again changes nothing. */
async function recordMtgoTrade(db, body, now = new Date()) {
  const trade = parseTrade(body, now);
  const near = { $gte: new Date(trade.at.getTime() - SAME_TRADE_MS), $lte: new Date(trade.at.getTime() + SAME_TRADE_MS) };
  const known = await db.collection('gb_trades').find({ source: 'goatbots', at: near }).toArray();
  if (known.some((t) => signature(t.items) === signature(trade.items))) return { recorded: false, reason: 'already imported from GoatBots', pendingResolved: 0 };

  const tickets = (method) => trade.items.filter((i) => i.method === method && i.mtgoId === EVENT_TICKET_ID).reduce((n, i) => n + i.qty, 0);
  const paid = [[tickets('give'), 'given'], [tickets('get'), 'received']].filter(([n]) => n).map(([n, how]) => `${n} ${n === 1 ? 'ticket' : 'tickets'} ${how}`);
  const whole = `Recorded from MTGO${paid.length ? `: ${paid.join(', ')} for the whole trade` : ''}`;
  const noteFor = (item) => (item.price == null ? whole : item.price === 0 ? 'Recorded from MTGO, free' : "Recorded from MTGO, price from the bot's chat");
  const date = localDate(trade.at);
  const cards = trade.items.filter((i) => i.mtgoId !== EVENT_TICKET_ID);

  // Cards first: if this stops halfway, the reader sends the trade again and the rest is added.
  if (cards.length) {
    await db.collection('trades').bulkWrite(
      cards.map((i) => ({
        updateOne: {
          filter: { source: 'mtgo', tradeId: trade._id, direction: i.method === 'get' ? 'buy' : 'sell', mtgoId: i.mtgoId },
          update: {
            $setOnInsert: { name: i.name, nameLower: i.name.toLowerCase(), set: i.set, foil: i.foil, qty: i.qty, price: i.price, counterparty: trade.bot, note: noteFor(i), date, at: trade.at, createdAt: now },
          },
          upsert: true,
        },
      }))
    );
  }
  const res = await db.collection('gb_trades').updateOne(
    { _id: trade._id },
    { $setOnInsert: { source: 'mtgo', at: trade.at, date, bot: trade.bot, getValue: trade.getValue, giveValue: trade.giveValue, creditsBefore: trade.creditsBefore, creditsAfter: trade.creditsAfter, items: trade.items, importedAt: now } },
    { upsert: true }
  );
  const rec = await reconcile(db, { mtgoId: { $in: cards.map((i) => i.mtgoId) } });
  return { recorded: res.upsertedCount === 1, pendingResolved: rec.resolved };
}

/** Removes the reader's record of every trade that a GoatBots import also covers. */
async function dropCoveredByGoatbots(db, goatbotsTrades) {
  const mine = await db.collection('gb_trades').find({ source: 'mtgo' }).sort({ at: 1 }).toArray();
  if (!mine.length) return 0;
  const bySignature = new Map();
  for (const t of goatbotsTrades) {
    const s = signature(t.items);
    if (!bySignature.has(s)) bySignature.set(s, []);
    bySignature.get(s).push(t);
  }
  const covered = [];
  const used = new Set();
  for (const t of mine) {
    const distance = (g) => Math.abs(g.at - t.at);
    const [match] = (bySignature.get(signature(t.items)) || [])
      .filter((g) => !used.has(g._id) && distance(g) <= SAME_TRADE_MS)
      .sort((a, b) => distance(a) - distance(b));
    if (!match) continue;
    used.add(match._id);
    covered.push(t._id);
  }
  if (!covered.length) return 0;
  await db.collection('trades').deleteMany({ source: 'mtgo', tradeId: { $in: covered } });
  await db.collection('gb_trades').deleteMany({ _id: { $in: covered } });
  return covered.length;
}

module.exports = { recordMtgoTrade, dropCoveredByGoatbots };
