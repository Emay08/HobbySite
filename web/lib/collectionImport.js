const { getDb } = require('./db');
const { parseCollectionCsv, CsvError } = require('./csv');
const col = require('./collection');
const search = require('./search');

/**
 * Replaces the stored collection with a CSV export and returns the summary shown on the
 * Update page. Used by the upload page and by the reader on the home PC (routes/sync.js).
 *
 * guardAgainstLoss: refuse a file holding under half the versions stored now. An unattended
 * sync has nobody to notice a partial read, which would record thousands of bogus sells.
 */
async function importCollection(csv, { filename, fresh = false, guardAgainstLoss = false }) {
  const { cards, warnings, rowCount } = parseCollectionCsv(csv);
  if (cards.length === 0) throw new CsvError('No cards found in that file.');
  if (guardAgainstLoss) {
    const stored = await getDb().collection('collection').countDocuments();
    if (cards.length < stored / 2) {
      const err = new CsvError(`This has ${cards.length} different cards, but ${stored} are stored. Nothing was changed. If it's right, upload the file on the Update page.`);
      err.status = 409;
      throw err;
    }
  }

  const diff = await col.replaceCollection(cards, { filename, fresh });
  search.invalidate();
  const summary = await col.getSummary();
  return {
    ok: true,
    rowCount,
    uniqueCards: cards.length,
    totalCards: cards.reduce((s, c) => s + c.qty, 0),
    totalValue: summary.totalValue,
    unpriced: summary.unpriced,
    warnings: warnings.slice(0, 20),
    diff: {
      added: diff.added.length,
      removed: diff.removed.length,
      changed: diff.changed.length,
      sampleAdded: diff.added.slice(0, 10),
      sampleRemoved: diff.removed.slice(0, 10),
    },
    pending: diff.pending,
    fresh: diff.fresh || null,
  };
}

module.exports = { importCollection };
