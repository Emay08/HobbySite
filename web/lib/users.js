const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { getDb } = require('./db');

/**
 * Users and what each one can see.
 *
 * The owner (ADMIN_USERNAME / ADMIN_PASSWORD_HASH in the environment) is always an admin with
 * every sub-site and NFS content, and can't be edited or locked out from the admin page.
 * Everyone else lives in the `users` collection, one doc per user:
 *   { _id: lower-case username, username, passwordHash, role: 'admin' | 'user',
 *     nfs: true | false, sites: ['mtgo', 'showorder', 'swg'],
 *     craftExcluded: [schematic ids hidden from them on the Crafting page], createdAt, updatedAt,
 *     invite: { hash, expiresAt } while a one-time password link is open (only its hash is kept),
 *     sv: random value replaced with every new password; sessions carry it, so the old ones end }
 * passwordHash is null until someone added without a password has used their link.
 * Admins (role 'admin') see every sub-site and NFS content and can open the admin page.
 */
const COLLECTION = 'users';
const ROLES = ['admin', 'user'];
const SITES = [
  { id: 'mtgo', label: 'MTGO Collection Manager', href: '/mtgo' },
  { id: 'showorder', label: 'Dance Recital Scheduler', href: '/showorder' },
  { id: 'swg', label: 'SWG tools (Ship Builder, Ship Loot, Crafting, Loot)', href: '/swg' },
];
const SITE_IDS = SITES.map((s) => s.id);
const INVITE_HOURS = 48;

const newSv = () => crypto.randomBytes(9).toString('base64url');
const tokenHash = (token) => crypto.createHash('sha256').update(token).digest('hex');

const ownerName = () => process.env.ADMIN_USERNAME || '';
const isOwnerName = (name) => !!ownerName() && String(name || '').toLowerCase() === ownerName().toLowerCase();
const userKey = (name) => String(name || '').trim().toLowerCase();

/** 3–40 characters: letters, digits, . _ - */
function cleanUsername(s) {
  const v = String(s || '').trim();
  return /^[A-Za-z0-9._-]{3,40}$/.test(v) ? v : null;
}
const passwordProblem = (p) => (typeof p !== 'string' || p.length < 10 ? 'Passwords need at least 10 characters.' : p.length > 200 ? 'That password is too long.' : null);

/** What the rest of the site needs to know about the signed-in person. */
function accessFor(doc) {
  if (!doc) return null;
  const admin = doc.role === 'admin';
  return {
    username: doc.username,
    role: admin ? 'admin' : 'user',
    isAdmin: admin,
    owner: !!doc.owner,
    nfs: admin || doc.nfs !== false,
    sites: admin ? SITE_IDS.slice() : SITE_IDS.filter((s) => (doc.sites || []).includes(s)),
    craftExcluded: admin ? [] : Array.isArray(doc.craftExcluded) ? doc.craftExcluded : [],
  };
}
const ownerAccess = () => accessFor({ username: ownerName(), role: 'admin', owner: true });

async function findUser(username) {
  if (!username) return null;
  return getDb().collection(COLLECTION).findOne({ _id: userKey(username) });
}

async function listUsers() {
  const docs = await getDb().collection(COLLECTION).find({}).sort({ _id: 1 }).toArray();
  const now = new Date();
  // the hashes stay here; pages only need to know whether there is a password or an open link
  return docs.map(({ passwordHash, invite, sv, ...u }) => ({ ...u, hasPassword: !!passwordHash, inviteUntil: invite && invite.expiresAt > now ? invite.expiresAt : null }));
}

/** settings: { role, nfs, sites } from a form or JSON; anything unknown is dropped. */
function cleanSettings(b) {
  const role = ROLES.includes(b.role) ? b.role : 'user';
  const raw = Array.isArray(b.sites) ? b.sites : b.sites == null ? [] : [b.sites];
  return {
    role,
    nfs: b.nfs === true || b.nfs === 'on' || b.nfs === '1' || b.nfs === 'true',
    sites: SITE_IDS.filter((s) => raw.includes(s)),
  };
}

/** Without a password the user can't sign in until they have used a link from createInvite. */
async function createUser({ username, password, ...settings }) {
  const name = cleanUsername(username);
  if (!name) throw new UserError('Usernames are 3–40 letters, digits, dots, dashes or underscores.');
  if (isOwnerName(name)) throw new UserError('That name belongs to the owner account.');
  const bad = password ? passwordProblem(password) : null;
  if (bad) throw new UserError(bad);
  const now = new Date();
  const doc = { _id: userKey(name), username: name, passwordHash: password ? await bcrypt.hash(password, 12) : null, sv: newSv(), ...cleanSettings(settings), createdAt: now, updatedAt: now };
  try {
    await getDb().collection(COLLECTION).insertOne(doc);
  } catch (err) {
    if (err && err.code === 11000) throw new UserError('There is already a user called ' + name + '.');
    throw err;
  }
  return doc;
}

async function updateUser(username, settings) {
  if (isOwnerName(username)) throw new UserError('The owner account can’t be changed here.');
  const r = await getDb()
    .collection(COLLECTION)
    .updateOne({ _id: userKey(username) }, { $set: { ...cleanSettings(settings), updatedAt: new Date() } });
  if (!r.matchedCount) throw new UserError('No user called ' + username + '.');
}

/** Signs the user out everywhere and cancels any open link. */
async function setPassword(username, password) {
  if (isOwnerName(username)) throw new UserError('The owner’s password is set in the app settings (ADMIN_PASSWORD_HASH).');
  const bad = passwordProblem(password);
  if (bad) throw new UserError(bad);
  const r = await getDb()
    .collection(COLLECTION)
    .updateOne({ _id: userKey(username) }, { $set: { passwordHash: await bcrypt.hash(password, 12), sv: newSv(), updatedAt: new Date() }, $unset: { invite: '' } });
  if (!r.matchedCount) throw new UserError('No user called ' + username + '.');
}

/** The user's own change, from the account page. */
async function changePassword(username, current, password) {
  const doc = isOwnerName(username) ? null : await findUser(username);
  if (!doc || !doc.passwordHash) throw new UserError('This password can’t be changed here.');
  if (!(await bcrypt.compare(String(current || ''), doc.passwordHash))) throw new UserError('Your current password isn’t right.');
  await setPassword(username, password);
}

/**
 * A one-time link for choosing a password (new user, or a forgotten one). Making another replaces
 * it. The current password, if any, keeps working until the link is used. Returns the token, which
 * isn't stored and can't be shown again.
 */
async function createInvite(username) {
  if (isOwnerName(username)) throw new UserError('The owner’s password is set in the app settings (ADMIN_PASSWORD_HASH).');
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + INVITE_HOURS * 3600000);
  const r = await getDb()
    .collection(COLLECTION)
    .updateOne({ _id: userKey(username) }, { $set: { invite: { hash: tokenHash(token), expiresAt } } });
  if (!r.matchedCount) throw new UserError('No user called ' + username + '.');
  return { token, expiresAt };
}

const inviteQuery = (token) => ({ 'invite.hash': tokenHash(token), 'invite.expiresAt': { $gt: new Date() } });

/** The user an unused, unexpired link belongs to, or null. */
async function findInvite(token) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(String(token || ''))) return null;
  return getDb().collection(COLLECTION).findOne(inviteQuery(token));
}

/** Uses the link up and sets the password. Returns the updated user, or null if the link is no good. */
async function redeemInvite(token, password) {
  const doc = await findInvite(token);
  if (!doc) return null;
  const bad = passwordProblem(password);
  if (bad) throw new UserError(bad);
  const set = { passwordHash: await bcrypt.hash(password, 12), sv: newSv(), updatedAt: new Date() };
  // matches the link again, so two people submitting it at once can't both win
  const r = await getDb()
    .collection(COLLECTION)
    .updateOne({ _id: doc._id, ...inviteQuery(token) }, { $set: set, $unset: { invite: '' } });
  return r.matchedCount ? { ...doc, ...set } : null;
}

/** Schematics this user doesn't get on the Crafting page (ids from data/swg-crafting.json). */
async function setCraftExcluded(username, ids) {
  if (isOwnerName(username)) throw new UserError('The owner sees every schematic.');
  const r = await getDb()
    .collection(COLLECTION)
    .updateOne({ _id: userKey(username) }, { $set: { craftExcluded: ids, updatedAt: new Date() } });
  if (!r.matchedCount) throw new UserError('No user called ' + username + '.');
}

async function deleteUser(username) {
  if (isOwnerName(username)) throw new UserError('The owner account can’t be deleted.');
  const r = await getDb().collection(COLLECTION).deleteOne({ _id: userKey(username) });
  if (!r.deletedCount) throw new UserError('No user called ' + username + '.');
}

class UserError extends Error {}

module.exports = { ROLES, SITES, SITE_IDS, INVITE_HOURS, ownerName, isOwnerName, cleanUsername, cleanSettings, passwordProblem, accessFor, ownerAccess, findUser, listUsers, createUser, updateUser, setPassword, changePassword, createInvite, findInvite, redeemInvite, setCraftExcluded, deleteUser, UserError, COLLECTION };
