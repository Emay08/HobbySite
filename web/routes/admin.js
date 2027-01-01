const fs = require('fs');
const path = require('path');
const express = require('express');
const users = require('../lib/users');

/**
 * Admin page (/admin, admins only): the users, their role, whether they see NFS content and
 * which sub-sites are shared with them. Plain forms; each change redirects back with a message.
 */
const router = express.Router();

const back = (req, res, type, message) => {
  req.session.flash = { type, message };
  res.redirect('/admin');
};
const handle = (fn, ok) => async (req, res, next) => {
  try {
    await fn(req);
    back(req, res, 'ok', typeof ok === 'function' ? ok(req) : ok);
  } catch (err) {
    if (err instanceof users.UserError) return back(req, res, 'error', err.message);
    next(err);
  }
};

/** link: { username, url, expiresAt }, a one-time password link that was just made */
async function adminPage(res, flash, link = null) {
  res.set('Cache-Control', 'no-store');
  res.render('admin', { title: 'Admin', list: await users.listUsers(), sites: users.SITES, roles: users.ROLES, owner: users.ownerName(), hours: users.INVITE_HOURS, flash, link });
}

router.get('/', async (req, res, next) => {
  try {
    const flash = req.session.flash || null;
    delete req.session.flash;
    await adminPage(res, flash);
  } catch (err) {
    next(err);
  }
});

// Shown straight away rather than after a redirect, so the link itself is never stored.
async function showLink(req, res, username, message) {
  const { token, expiresAt } = await users.createInvite(username);
  const origin = process.env.PUBLIC_HOST ? `https://${process.env.PUBLIC_HOST}` : `${req.protocol}://${req.get('host')}`;
  await adminPage(res, { type: 'ok', message }, { username, url: `${origin}/invite/${token}`, expiresAt });
}

router.post('/users', async (req, res, next) => {
  try {
    const body = req.body || {};
    const u = await users.createUser(body);
    if (body.password) return back(req, res, 'ok', `Added ${u.username}.`);
    await showLink(req, res, u.username, `Added ${u.username}. Send them the link below.`);
  } catch (err) {
    if (err instanceof users.UserError) return back(req, res, 'error', err.message);
    next(err);
  }
});

router.post('/users/:name/invite', async (req, res, next) => {
  try {
    await showLink(req, res, req.params.name, `New link for ${req.params.name}. Any earlier one has stopped working.`);
  } catch (err) {
    if (err instanceof users.UserError) return back(req, res, 'error', err.message);
    next(err);
  }
});

router.post('/users/:name', handle((req) => users.updateUser(req.params.name, req.body || {}), (req) => `Saved ${req.params.name}.`));

router.post('/users/:name/password', handle((req) => users.setPassword(req.params.name, (req.body || {}).password), (req) => `New password set for ${req.params.name}.`));

router.post(
  '/users/:name/delete',
  handle(async (req) => {
    if (req.user && req.params.name.toLowerCase() === req.user.username.toLowerCase()) throw new users.UserError('You can’t delete yourself.');
    await users.deleteUser(req.params.name);
  }, (req) => `Deleted ${req.params.name}.`),
);

// ---------- which crafting schematics a user gets ----------

let schematicList = null;
/** { professions, schematics: [{ id, n, p, st, nfs }] } from data/swg-crafting.json */
function craftingSchematics() {
  if (!schematicList) {
    const d = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'swg-crafting.json'), 'utf8'));
    schematicList = { professions: d.professions, schematics: d.schematics.map((s) => ({ id: s.id, n: s.n, p: s.p, st: s.st ? 1 : 0, nfs: s.nfs ? 1 : 0 })) };
  }
  return schematicList;
}

router.get('/users/:name/schematics', async (req, res, next) => {
  try {
    const u = await users.findUser(req.params.name);
    if (!u) return res.status(404).render('error', { title: 'Not found', message: 'No user called ' + req.params.name + '.' });
    res.render('admin-schematics', { title: 'Schematics · ' + u.username, u, excludedCount: (u.craftExcluded || []).length });
  } catch (err) {
    next(err);
  }
});

router.get('/api/schematics', (req, res) => res.json(craftingSchematics()));

router.get('/api/users/:name/schematics', async (req, res, next) => {
  try {
    const u = await users.findUser(req.params.name);
    if (!u) return res.status(404).json({ error: 'No such user' });
    res.json({ excluded: u.craftExcluded || [], role: u.role, nfs: u.nfs !== false });
  } catch (err) {
    next(err);
  }
});

router.put('/api/users/:name/schematics', express.json({ limit: '256kb' }), async (req, res, next) => {
  try {
    const list = (req.body || {}).excluded;
    if (!Array.isArray(list) || list.length > 5000) return res.status(400).json({ error: 'excluded must be a list of schematic ids' });
    const known = new Set(craftingSchematics().schematics.map((s) => s.id));
    const ids = [...new Set(list.filter((id) => typeof id === 'string' && known.has(id)))];
    await users.setCraftExcluded(req.params.name, ids);
    res.json({ ok: true, excluded: ids.length });
  } catch (err) {
    if (err instanceof users.UserError) return res.status(400).json({ error: err.message });
    next(err);
  }
});

module.exports = { router };
