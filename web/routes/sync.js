const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const { importCollection } = require('../lib/collectionImport');
const { recordMtgoTrade } = require('../lib/mtgoTrades');
const { getDb } = require('../lib/db');

/**
 * For the MTGO reader on the home PC, with a key instead of a login. Off unless
 * COLLECTION_SYNC_TOKEN is set. The key can replace the collection (the same CSV as the Update
 * page), add completed trades, and read the stored quantities and GoatBots prices. It can't
 * read anything else or sign in.
 */
const router = express.Router();
const digest = (s) => crypto.createHash('sha256').update(String(s)).digest();

const failedAttempts = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => req.clientIp || req.ip,
  handler: (req, res) => res.status(429).json({ error: 'Too many failed attempts. Try again in 15 minutes.' }),
});

function requireSyncToken(req, res, next) {
  const want = process.env.COLLECTION_SYNC_TOKEN || '';
  if (want.length < 32) return res.status(404).json({ error: 'Collection sync is not set up on this site (COLLECTION_SYNC_TOKEN).' });
  const given = /^Bearer (\S+)$/.exec(req.get('authorization') || '');
  if (!given || !crypto.timingSafeEqual(digest(given[1]), digest(want))) return res.status(401).json({ error: 'Wrong sync key.' });
  next();
}

router.post('/collection', failedAttempts, requireSyncToken, express.text({ type: 'text/csv', limit: '10mb' }), async (req, res) => {
  if (typeof req.body !== 'string' || !req.body) return res.status(400).json({ error: 'Send the collection as text/csv.' });
  try {
    res.json(await importCollection(req.body, { filename: 'MTGO reader', guardAgainstLoss: true }));
  } catch (e) {
    if (e.expose) return res.status(e.status || 400).json({ error: e.message });
    console.error('Collection sync failed:', e);
    res.status(500).json({ error: 'The site could not store the collection. See its log.' });
  }
});

// What is stored now, so the reader only sends the collection when it changed:
// { cards: { MTGO ID: quantity } }
router.get('/collection', failedAttempts, requireSyncToken, async (req, res) => {
  try {
    const docs = await getDb().collection('collection').find({ mtgoId: { $ne: null } }, { projection: { mtgoId: 1, qty: 1 } }).toArray();
    res.json({ cards: Object.fromEntries(docs.map((d) => [d.mtgoId, d.qty])) });
  } catch (e) {
    console.error('Reading the collection for the MTGO reader failed:', e);
    res.status(500).json({ error: 'The site could not read its collection. See its log.' });
  }
});

// One completed trade: { token, partner, secondsAgo, items: [{ method, mtgoId, name, set, rarity, foil, qty, price }],
// getValue, giveValue, creditsBefore, creditsAfter }. The amounts are null when the bot's chat didn't give them.
router.post('/trades', failedAttempts, requireSyncToken, express.json({ limit: '500kb' }), async (req, res) => {
  try {
    res.json(await recordMtgoTrade(getDb(), req.body));
  } catch (e) {
    if (e.expose) return res.status(e.status || 400).json({ error: e.message });
    console.error('Recording a trade from the MTGO reader failed:', e);
    res.status(500).json({ error: 'The site could not store the trade. See its log.' });
  }
});

// Last night's prices, for pricing the trade window: { updatedAt, prices: { MTGO ID: tix } }
router.get('/prices', failedAttempts, requireSyncToken, async (req, res) => {
  try {
    const db = getDb();
    const [docs, meta] = await Promise.all([
      db.collection('prices').find({}, { projection: { price: 1 } }).toArray(),
      db.collection('meta').findOne({ _id: 'priceSync' }),
    ]);
    res.json({ updatedAt: (meta && meta.updatedAt) || null, prices: Object.fromEntries(docs.map((d) => [d._id, d.price])) });
  } catch (e) {
    console.error('Reading prices for the MTGO reader failed:', e);
    res.status(500).json({ error: 'The site could not read its prices. See its log.' });
  }
});

// Errors from reading the body (too large, cut off), as JSON like everything else here.
router.use((err, req, res, _next) => res.status(err.status || 500).json({ error: err.expose ? err.message : 'Something went wrong.' }));

module.exports = { router };
