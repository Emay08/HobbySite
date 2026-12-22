const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const { importCollection } = require('../lib/collectionImport');

/**
 * Collection sync from the MTGO reader on the home PC: the same CSV as the Update page, sent
 * with a key instead of a login. Off unless COLLECTION_SYNC_TOKEN is set. The key can only
 * replace the collection; it can't read anything or sign in.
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

// Errors from reading the body (too large, cut off), as JSON like everything else here.
router.use((err, req, res, _next) => res.status(err.status || 500).json({ error: err.expose ? err.message : 'Something went wrong.' }));

module.exports = { router };
