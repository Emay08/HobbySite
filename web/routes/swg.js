const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const express = require('express');
const { getDb } = require('../lib/db');
const { withoutNfs } = require('../lib/swgGround');

/**
 * SWG tools — Ship Builder, Ship Loot (/shiploot), Crafting, Loot (/ground: mobs, containers, quests), Quests.
 *
 * All the math runs in the browser (public/swg-calc.js, public/swg-loot-calc.js). The server
 * renders the pages, serves the chassis list (data/swg-ships.json, scripts/swg-import-ships.js)
 * and the loot data (data/swg-loot.json, scripts/swg-import-loot.js), and keeps saved builds in
 * `swg_builds` and saved components (looted parts and RE projects) in `swg_components`,
 * one doc per name. The Crafting page reads data/swg-crafting.json (scripts/swg-import-crafting.js)
 * and keeps crafted items in `swg_crafted`, one doc per name. The Loot page reads
 * data/swg-ground.json (scripts/swg-import-ground.js) and saves nothing; neither does the Quests
 * page, which reads data/swg-quests.json (scripts/swg-import-quests.js).
 */
const router = express.Router();
const COLLECTION = 'swg_builds';
const COMPONENTS = 'swg_components';
const SHIPS_FILE = path.join(__dirname, '..', 'data', 'swg-ships.json');
const LOOT_FILE = path.join(__dirname, '..', 'data', 'swg-loot.json');
const CRAFTING_FILE = path.join(__dirname, '..', 'data', 'swg-crafting.json');
const GROUND_FILE = path.join(__dirname, '..', 'data', 'swg-ground.json');
const QUESTS_FILE = path.join(__dirname, '..', 'data', 'swg-quests.json');
const CRAFTED = 'swg_crafted';
const COMPONENT_TYPES = ['armor', 'booster', 'droid_interface', 'engine', 'reactor', 'shield_generator', 'weapon', 'weapon_capacitor'];
const COMPONENT_KINDS = ['loot', 're', 'crafted'];

let shipsCache = null;
function ships() {
  if (!shipsCache) shipsCache = JSON.parse(fs.readFileSync(SHIPS_FILE, 'utf8')).ships;
  return shipsCache;
}

let lootCache = null;
function lootJson() {
  if (!lootCache) lootCache = fs.readFileSync(LOOT_FILE, 'utf8');
  return lootCache;
}

let craftingCache = null;
function craftingJson() {
  if (!craftingCache) craftingCache = fs.readFileSync(CRAFTING_FILE, 'utf8');
  return craftingCache;
}
let schematicIds = null;
function schematicTargets() {
  if (!schematicIds) schematicIds = new Map(JSON.parse(craftingJson()).schematics.map((s) => [s.id, s.t]));
  return schematicIds;
}

const page = (view, title, tab) => (req, res) => res.render('swg/' + view, { title, section: 'swg', tab });

router.get('/', (req, res) => res.redirect('/swg/ships'));
router.get('/ships', page('ships', 'Ship builder', 'ships'));
router.get('/shiploot', page('loot', 'Ship loot', 'loot'));
// The page's old address; keeps ?slot=… and ?edit=…
router.get('/loot', (req, res) => res.redirect(301, '/swg/shiploot' + req.originalUrl.slice(req.originalUrl.split('?')[0].length)));
router.get('/ground', page('ground', 'Loot', 'ground'));
// Not in the navigation: linked from the Loot page
router.get('/ground/penalties', (req, res, next) => (nfsOn(req) ? page('penalties', 'NFS loot penalties', 'ground')(req, res, next) : res.redirect('/swg/ground')));
router.get('/quests', page('quests', 'Quests', 'quests'));
router.get('/crafting', page('crafting', 'Crafting', 'crafting'));

// Users an admin has turned NFS content off for don't get NFS-only ships or schematics at all.
const nfsOn = (req) => !req.user || req.user.nfs;

router.get('/api/ships', (req, res) => res.json({ ships: nfsOn(req) ? ships() : ships().filter((s) => !s.nfs) }));
router.get('/api/loot', (req, res) => {
  res.set('Cache-Control', 'private, max-age=3600');
  res.type('json').send(lootJson());
});

// Ground loot and quests, with and without NFS-only content. Big JSON, so it's kept compressed.
const withoutNfsQuests = (d) => { const lines = d.lines.filter((l) => !l.nfs); return { ...d, planets: d.planets.filter((p) => lines.some((l) => l.p === p || (l.ps || []).includes(p))), lines }; };
const bigFiles = new Map();
function bigFile(file, strip, nfs) {
  const key = file + nfs;
  if (!bigFiles.has(key)) {
    const text = fs.readFileSync(file, 'utf8');
    const json = Buffer.from(nfs ? text : JSON.stringify(strip(JSON.parse(text))));
    bigFiles.set(key, { json, gzip: zlib.gzipSync(json) });
  }
  return bigFiles.get(key);
}
const sendBig = (file, strip) => (req, res) => {
  const d = bigFile(file, strip, !!nfsOn(req));
  const gzip = req.acceptsEncodings('gzip') === 'gzip';
  // revalidated every time (ETag), so a new import shows up on the next page load
  res.set({ 'Cache-Control': 'private, no-cache', Vary: 'Accept-Encoding' });
  if (gzip) res.set('Content-Encoding', 'gzip');
  res.type('json').send(gzip ? d.gzip : d.json);
};
router.get('/api/ground', sendBig(GROUND_FILE, withoutNfs));
router.get('/api/quests', sendBig(QUESTS_FILE, withoutNfsQuests));

// What a user gets: without NFS-only schematics when NFS content is off for them, and without
// the schematics an admin excluded for them. A few variants are kept ready.
const craftingVariants = new Map();
function craftingFor(user) {
  const nfs = !user || user.nfs;
  const excluded = (user && user.craftExcluded) || [];
  if (nfs && !excluded.length) return craftingJson();
  const key = (nfs ? 'n|' : 'p|') + require('crypto').createHash('sha1').update(excluded.slice().sort().join('\n')).digest('hex');
  if (!craftingVariants.has(key)) {
    const d = JSON.parse(craftingJson());
    const out = new Set(excluded);
    d.schematics = d.schematics.filter((s) => (nfs || !s.nfs) && !out.has(s.id));
    if (!nfs) for (const t of Object.values(d.targets)) delete t.nfs;
    if (craftingVariants.size > 30) craftingVariants.clear();
    craftingVariants.set(key, JSON.stringify(d));
  }
  return craftingVariants.get(key);
}
const craftAllowed = (req, id) => schematicTargets().has(id) && !((req.user && req.user.craftExcluded) || []).includes(id);

router.get('/api/crafting', (req, res) => {
  // revalidated every time (ETag), so an admin's changes show up on the next page load
  res.set('Cache-Control', 'private, no-cache');
  res.type('json').send(craftingFor(req.user));
});

// ---------- your own schematic list (Crafting page → My schematics) ----------
// One doc per user in swg_prefs: { _id: 'craft' (owner) | 'craft:<user>', hidden: [schematic ids] }
const craftPrefsId = (req) => (ownerOf(req) ? 'craft:' + ownerOf(req) : 'craft');
const bigJson = express.json({ limit: '256kb' });

router.get('/api/craft-prefs', async (req, res, next) => {
  try {
    const doc = await getDb().collection(PREFS).findOne({ _id: craftPrefsId(req) });
    res.json({ hidden: (doc && doc.hidden) || [] });
  } catch (err) {
    next(err);
  }
});

router.put('/api/craft-prefs', bigJson, async (req, res, next) => {
  try {
    const list = (req.body || {}).hidden;
    if (!Array.isArray(list) || list.length > 5000) return res.status(400).json({ error: 'hidden must be a list of schematic ids' });
    const known = schematicTargets();
    const hidden = [...new Set(list.filter((id) => typeof id === 'string' && known.has(id)))];
    await getDb().collection(PREFS).replaceOne({ _id: craftPrefsId(req) }, { hidden, updatedAt: new Date() }, { upsert: true });
    res.json({ ok: true, hidden: hidden.length });
  } catch (err) {
    next(err);
  }
});

router.get('/api/builds', async (req, res, next) => {
  try {
    const list = await getDb()
      .collection(COLLECTION)
      .find(mine(req), { projection: { name: 1, ship: 1, updatedAt: 1 } })
      .sort({ updatedAt: -1 })
      .toArray();
    res.json({ builds: list.map((b) => ({ name: b.name, ship: b.ship, updatedAt: b.updatedAt })) });
  } catch (err) {
    next(err);
  }
});

const cleanName = (s) => String(s || '').trim().replace(/\s+/g, ' ').slice(0, 80);
const nameKey = (s) => cleanName(s).toLowerCase();
const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);

// Saved builds, components, crafted items and layouts belong to whoever saved them. The owner's
// (ADMIN_USERNAME) keep their original ids and have no `owner` field, so nothing saved before
// users existed moves; everyone else's ids are prefixed with their name and carry `owner`.
const ownerOf = (req) => (req.user && !req.user.owner ? req.user.username.toLowerCase() : null);
const docId = (req, name) => (ownerOf(req) ? 'u:' + ownerOf(req) + ':' : '') + nameKey(name);
const mine = (req) => (ownerOf(req) ? { owner: ownerOf(req) } : { owner: { $exists: false } });
const withOwner = (req, doc) => (ownerOf(req) ? { ...doc, owner: ownerOf(req) } : doc);
const prefsId = (req) => (ownerOf(req) ? 'layout:' + ownerOf(req) : 'layout');

router.get('/api/builds/:name', async (req, res, next) => {
  try {
    const doc = await getDb().collection(COLLECTION).findOne({ _id: docId(req, req.params.name) });
    if (!doc) return res.status(404).json({ error: 'No saved build with that name' });
    const { _id, owner, ...build } = doc;
    res.json({ build });
  } catch (err) {
    next(err);
  }
});

router.put('/api/builds/:name', async (req, res, next) => {
  try {
    const name = cleanName(req.params.name);
    if (!name) return res.status(400).json({ error: 'Give the build a name' });
    const b = req.body || {};
    if (!ships().some((s) => s.id === b.ship)) return res.status(400).json({ error: 'Unknown ship' });
    if (!isObj(b.overloads) || !isObj(b.components)) return res.status(400).json({ error: 'overloads and components must be objects' });
    if (Object.keys(b.components).length > 40) return res.status(400).json({ error: 'Too many components' });
    const doc = { name, ship: b.ship, shipName: cleanName(b.shipName), overloads: b.overloads, components: b.components, updatedAt: new Date() };
    await getDb().collection(COLLECTION).replaceOne({ _id: docId(req, name) }, withOwner(req, doc), { upsert: true });
    res.json({ ok: true, name, updatedAt: doc.updatedAt });
  } catch (err) {
    next(err);
  }
});

router.delete('/api/builds/:name', async (req, res, next) => {
  try {
    const r = await getDb().collection(COLLECTION).deleteOne({ _id: docId(req, req.params.name) });
    res.json({ ok: true, deleted: r.deletedCount });
  } catch (err) {
    next(err);
  }
});

// ---------- preferences: tile layout per ship type ----------
const PREFS = 'swg_prefs';

router.get('/api/prefs', async (req, res, next) => {
  try {
    const doc = await getDb().collection(PREFS).findOne({ _id: prefsId(req) });
    res.json({ layouts: (doc && doc.ships) || {} });
  } catch (err) {
    next(err);
  }
});

router.put('/api/prefs/layout/:ship', async (req, res, next) => {
  try {
    const id = req.params.ship;
    if (!ships().some((s) => s.id === id)) return res.status(400).json({ error: 'Unknown ship' });
    const order = Array.isArray(req.body && req.body.order) ? req.body.order.filter((k) => typeof k === 'string' && /^[a-z_0-9]{1,40}$/.test(k)).slice(0, 40) : [];
    const update = order.length ? { $set: { ['ships.' + id]: order } } : { $unset: { ['ships.' + id]: '' } };
    await getDb().collection(PREFS).updateOne({ _id: prefsId(req) }, update, { upsert: true });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------- saved components (looted parts, RE projects; crafted later) ----------

const num = (v) => typeof v === 'number' && Number.isFinite(v);
function cleanNumbers(obj, max = 60) {
  const out = {};
  if (!isObj(obj)) return out;
  for (const [k, v] of Object.entries(obj).slice(0, max)) if (/^[A-Za-z0-9_]{1,60}$/.test(k) && num(v)) out[k] = v;
  return out;
}

router.get('/api/components', async (req, res, next) => {
  try {
    const q = mine(req);
    if (COMPONENT_KINDS.includes(req.query.kind)) q.kind = req.query.kind;
    if (COMPONENT_TYPES.includes(req.query.type)) q.type = req.query.type;
    const list = await getDb()
      .collection(COMPONENTS)
      .find(q, { projection: { name: 1, kind: 1, type: 1, tier: 1, launcher: 1, 'ship.mass': 1, updatedAt: 1 } })
      .sort({ updatedAt: -1 })
      .toArray();
    res.json({
      components: list.map((c) => ({ name: c.name, kind: c.kind, type: c.type, tier: c.tier, launcher: c.launcher, mass: c.ship && c.ship.mass, updatedAt: c.updatedAt })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/api/components/:name', async (req, res, next) => {
  try {
    const doc = await getDb().collection(COMPONENTS).findOne({ _id: docId(req, req.params.name) });
    if (!doc) return res.status(404).json({ error: 'No saved component with that name' });
    const { _id, owner, ...component } = doc;
    res.json({ component });
  } catch (err) {
    next(err);
  }
});

router.put('/api/components/:name', async (req, res, next) => {
  try {
    const name = cleanName(req.params.name);
    if (!name) return res.status(400).json({ error: 'Give the component a name' });
    const b = req.body || {};
    if (!COMPONENT_KINDS.includes(b.kind)) return res.status(400).json({ error: 'Unknown component kind' });
    if (!COMPONENT_TYPES.includes(b.type)) return res.status(400).json({ error: 'Unknown component type' });
    const tier = Number(b.tier);
    if (!(Number.isInteger(tier) && tier >= 1 && tier <= 10)) return res.status(400).json({ error: 'Tier must be 1–10' });
    const doc = {
      name,
      kind: b.kind,
      type: b.type,
      tier,
      values: cleanNumbers(b.values),
      ship: cleanNumbers(b.ship),
      itemIds: Array.isArray(b.itemIds) ? b.itemIds.filter((x) => typeof x === 'string').slice(0, 200) : [],
      updatedAt: new Date(),
    };
    // crafted parts (Crafting page) remember which schematic they came from
    if (b.kind === 'crafted' && typeof b.schematicName === 'string') doc.schematicName = b.schematicName.slice(0, 80);
    // weapon launchers (crafted only) fit only launcher slots of the same kind
    if (b.type === 'weapon' && ['missile', 'countermeasure'].includes(b.launcher)) doc.launcher = b.launcher;
    if (b.kind === 're') {
      const comps = Array.isArray(b.components) ? b.components.slice(0, 10) : [];
      doc.components = comps.map((c) => ({
        name: cleanName(c && c.name) || 'Component',
        itemIds: Array.isArray(c && c.itemIds) ? c.itemIds.filter((x) => typeof x === 'string').slice(0, 200) : [],
        values: cleanNumbers(c && c.values),
        typical: cleanNumbers(c && c.typical),
      }));
    }
    await getDb().collection(COMPONENTS).replaceOne({ _id: docId(req, name) }, withOwner(req, doc), { upsert: true });
    res.json({ ok: true, name, updatedAt: doc.updatedAt });
  } catch (err) {
    next(err);
  }
});

router.delete('/api/components/:name', async (req, res, next) => {
  try {
    const r = await getDb().collection(COMPONENTS).deleteOne({ _id: docId(req, req.params.name) });
    res.json({ ok: true, deleted: r.deletedCount });
  } catch (err) {
    next(err);
  }
});

// ---------- crafted items (Crafting page) ----------

const MAX_INPUTS = 15000; // characters of JSON; the body limit is 20 kB

/** [[name, value, precision, group, hidden], …] — the stats a crafted item carries into other schematics */
function cleanProps(list) {
  if (!Array.isArray(list)) return null;
  const out = [];
  for (const p of list.slice(0, 80)) {
    if (!Array.isArray(p) || !/^[A-Za-z0-9_]{1,60}$/.test(String(p[0])) || !num(p[1])) return null;
    const prec = Number.isInteger(p[2]) && p[2] >= 0 && p[2] <= 20 ? p[2] : 0;
    out.push([p[0], p[1], prec, typeof p[3] === 'string' ? p[3].slice(0, 60) : '', !!p[4]]);
  }
  return out;
}

router.get('/api/crafted', async (req, res, next) => {
  try {
    const list = await getDb()
      .collection(CRAFTED)
      .find(mine(req), { projection: { name: 1, schematic: 1, target: 1, updatedAt: 1 } })
      .sort({ updatedAt: -1 })
      .toArray();
    res.json({ items: list.map((c) => ({ name: c.name, schematic: c.schematic, target: c.target, updatedAt: c.updatedAt })) });
  } catch (err) {
    next(err);
  }
});

router.get('/api/crafted/:name', async (req, res, next) => {
  try {
    const doc = await getDb().collection(CRAFTED).findOne({ _id: docId(req, req.params.name) });
    if (!doc) return res.status(404).json({ error: 'No saved item with that name' });
    const { _id, owner, ...item } = doc;
    res.json({ item });
  } catch (err) {
    next(err);
  }
});

router.put('/api/crafted/:name', async (req, res, next) => {
  try {
    const name = cleanName(req.params.name);
    if (!name) return res.status(400).json({ error: 'Give the item a name' });
    const b = req.body || {};
    const target = schematicTargets().get(b.schematic);
    if (!target || !craftAllowed(req, b.schematic)) return res.status(400).json({ error: 'Unknown schematic' });
    const props = cleanProps(b.props);
    if (!props) return res.status(400).json({ error: 'props must be a list of [stat, value, precision, group, hidden]' });
    if (b.inputs != null && (!isObj(b.inputs) || JSON.stringify(b.inputs).length > MAX_INPUTS)) return res.status(400).json({ error: 'inputs must be a small object' });
    const doc = { name, schematic: b.schematic, target, props, inputs: b.inputs || {}, updatedAt: new Date() };
    await getDb().collection(CRAFTED).replaceOne({ _id: docId(req, name) }, withOwner(req, doc), { upsert: true });
    res.json({ ok: true, name, updatedAt: doc.updatedAt });
  } catch (err) {
    next(err);
  }
});

router.delete('/api/crafted/:name', async (req, res, next) => {
  try {
    const r = await getDb().collection(CRAFTED).deleteOne({ _id: docId(req, req.params.name) });
    res.json({ ok: true, deleted: r.deletedCount });
  } catch (err) {
    next(err);
  }
});

module.exports = { router };
