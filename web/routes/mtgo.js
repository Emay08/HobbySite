const express = require('express');
const multer = require('multer');
const { getDb } = require('../lib/db');
const { importCollection } = require('../lib/collectionImport');
const col = require('../lib/collection');
const browse = require('../lib/browse');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const ok = /\.csv$/i.test(file.originalname) || /csv|text\/plain|excel/.test(file.mimetype);
    cb(ok ? null : Object.assign(new Error('Please upload a .csv file.'), { status: 400, expose: true }), ok);
  },
});

const CATEGORY_LABELS = {
  'treasure-chest': 'Treasure Chest',
  reprint: 'Reprints',
  banlist: 'Banlist',
  'reward-pack': 'Reward packs',
};

// The watchers shown in the Monitors panel, in this order.
const MONITORS = ['treasure-chest', 'reprints', 'banlist', 'reward-packs', 'home-runner'];

// ---- Highlights front page -------------------------------------------------
router.get('/', async (req, res, next) => {
  try {
    const category = CATEGORY_LABELS[req.query.category] ? req.query.category : null;
    const filter = category ? { category } : {};
    const db = getDb();
    const [highlights, monitors, summary, targetsHit, swapsReady] = await Promise.all([
      db.collection('highlights').find(filter).sort({ detectedAt: -1 }).limit(60).toArray(),
      db.collection('monitor_state').find({ _id: { $in: MONITORS } }, { projection: { seen: 0 } }).toArray(),
      col.getSummary(),
      db.collection('targets').countDocuments({ hit: true }),
      db.collection('swaps').countDocuments({ good: true }),
    ]);
    monitors.sort((a, b) => MONITORS.indexOf(a._id) - MONITORS.indexOf(b._id));
    // The home runner on hobbymini counts as down when it hasn't checked in for 3 minutes.
    const home = monitors.find((m) => m._id === 'home-runner');
    if (home) {
      home.lastChecked = home.lastBeat;
      home.away = !home.lastBeat || Date.now() - new Date(home.lastBeat) > 3 * 60000;
    }
    res.render('mtgo/index', {
      targetsHit,
      swapsReady,
      title: 'MTGO',
      highlights,
      monitors,
      summary,
      category,
      categories: CATEGORY_LABELS,
    });
  } catch (err) {
    next(err);
  }
});

// ---- Collection browser ----------------------------------------------------
const BROWSE_PAGE_SIZE = 50;

router.get('/collection', async (req, res, next) => {
  try {
    const query = browse.parseBrowse(req.query);
    const search = async () => {
      let list = await col.searchCards(query, { pageSize: BROWSE_PAGE_SIZE });
      const pages = Math.max(1, Math.ceil(list.total / BROWSE_PAGE_SIZE));
      if (query.page > pages) {
        query.page = pages;
        list = await col.searchCards(query, { pageSize: BROWSE_PAGE_SIZE });
      }
      return { list, pages };
    };

    // browse.js asks for the list alone when a filter, the sort or the page changes.
    if (req.query.partial === '1') {
      res.set('Cache-Control', 'no-store');
      return res.render('mtgo/browse-results', { ...(await search()), query, browse });
    }

    const [summary, bySet, byRarity, history, { list, pages }, recent] = await Promise.all([
      col.getSummary(),
      col.getBreakdown('set'),
      col.getBreakdown('rarity'),
      col.getValueHistory(180),
      search(),
      col.getRecentTrades(),
    ]);
    const options = (rows) => rows.map((r) => ({ value: r._id || browse.BLANK, label: r._id || 'None', cards: r.cards }));

    res.render('mtgo/collection', {
      title: 'Collection',
      summary,
      bySet: bySet.slice(0, 12),
      byRarity,
      history,
      list,
      recent,
      query,
      pages,
      browse,
      filterOptions: {
        set: options(bySet).sort((a, b) => (a.value === browse.BLANK) - (b.value === browse.BLANK) || a.value.localeCompare(b.value)),
        rarity: options(byRarity),
      },
    });
  } catch (err) {
    next(err);
  }
});

// ---- CSV upload --------------------------------------------------------------
router.get('/upload', async (req, res, next) => {
  try {
    const uploads = await getDb().collection('uploads').find().sort({ uploadedAt: -1 }).limit(10).toArray();
    res.render('mtgo/upload', { title: 'Update collection', uploads });
  } catch (err) {
    next(err);
  }
});

router.post('/upload', (req, res, next) => {
  upload.single('file')(req, res, async (err) => {
    if (err) {
      const message = err.code === 'LIMIT_FILE_SIZE' ? 'File is larger than 10 MB.' : err.message;
      return res.status(400).json({ error: message });
    }
    if (!req.file) return res.status(400).json({ error: 'No file received.' });
    try {
      res.json(await importCollection(req.file.buffer, { filename: req.file.originalname, fresh: req.body && req.body.fresh === '1' }));
    } catch (e) {
      if (e.expose) return res.status(e.status || 400).json({ error: e.message });
      console.error('Upload failed:', e);
      res.status(500).json({ error: `Upload failed: ${e.message}` });
    }
  });
});

module.exports = router;
