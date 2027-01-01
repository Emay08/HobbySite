const express = require('express');
const rateLimit = require('express-rate-limit');
const users = require('../lib/users');
const { verifyCredentials, sessionUser, requireLogin } = require('../lib/auth');

const router = express.Router();

const TOO_MANY = 'Too many attempts. Try again in 15 minutes.';

const limiter = (handler) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    // behind the Cloudflare Worker every request comes from Cloudflare; count per real visitor
    keyGenerator: (req) => req.clientIp || req.ip,
    handler,
  });

const loginLimiter = limiter((req, res) =>
  res.status(429).render('login', {
    title: 'Sign in',
    error: TOO_MANY,
    username: '',
  }),
);

/** Starts a fresh session for this user, then redirects. */
function signIn(req, res, next, user, dest) {
  req.session.regenerate((err) => {
    if (err) return next(err);
    req.session.user = user;
    req.session.save(() => res.redirect(dest));
  });
}

router.get('/', (req, res) => {
  if (req.user) return res.redirect('/home');
  res.render('login', { title: 'Sign in', error: null, username: '' });
});

router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const { username, password } = req.body;
    const found = await verifyCredentials(username, password);
    if (!found) {
      return res.status(401).render('login', {
        title: 'Sign in',
        error: 'Wrong username or password.',
        username: username || '',
      });
    }
    const returnTo = req.session.returnTo;
    const dest = typeof returnTo === 'string' && returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/home';
    signIn(req, res, next, found, dest);
  } catch (err) {
    next(err);
  }
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('sid');
    res.redirect('/');
  });
});

// ---------- one-time link: choose a password (made on the admin page) ----------

router.use('/invite', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  // drawn as a signed-out page, even if the admin opens the link to check it
  res.locals.user = null;
  next();
});
const deadLink = (res) => res.status(410).render('error', { title: 'This link doesn’t work', message: 'It has expired, been replaced or already been used. Ask for a new one.' });

router.get('/invite/:token', async (req, res, next) => {
  try {
    const u = await users.findInvite(req.params.token);
    if (!u) return deadLink(res);
    res.render('invite', { title: 'Choose a password', username: u.username, error: null });
  } catch (err) {
    next(err);
  }
});

const inviteLimiter = limiter((req, res) => res.status(429).render('error', { title: 'Slow down', message: TOO_MANY }));

router.post('/invite/:token', inviteLimiter, async (req, res, next) => {
  try {
    const u = await users.findInvite(req.params.token);
    if (!u) return deadLink(res);
    const { password, confirm } = req.body || {};
    try {
      if (password !== confirm) throw new users.UserError('The two passwords don’t match.');
      const done = await users.redeemInvite(req.params.token, password);
      if (!done) return deadLink(res);
      signIn(req, res, next, sessionUser(done), '/home');
    } catch (err) {
      if (!(err instanceof users.UserError)) throw err;
      res.status(400).render('invite', { title: 'Choose a password', username: u.username, error: err.message });
    }
  } catch (err) {
    next(err);
  }
});

// ---------- account page: change your own password ----------

const accountPage = (res, flash) => res.render('account', { title: 'Account', flash });
const accountLimiter = limiter((req, res) => accountPage(res.status(429), { type: 'error', message: TOO_MANY }));

router.get('/account', requireLogin, (req, res) => {
  const flash = req.session.flash || null;
  delete req.session.flash;
  accountPage(res, flash);
});

router.post('/account/password', requireLogin, accountLimiter, async (req, res, next) => {
  try {
    const { current, password, confirm } = req.body || {};
    if (password !== confirm) throw new users.UserError('The two new passwords don’t match.');
    await users.changePassword(req.user.username, current, password);
    // the change ended every session, this one included: start a new one here
    const fresh = sessionUser(await users.findUser(req.user.username));
    req.session.regenerate((err) => {
      if (err) return next(err);
      req.session.user = fresh;
      req.session.flash = { type: 'ok', message: 'Password changed. Any other devices have been signed out.' };
      res.redirect('/account');
    });
  } catch (err) {
    if (err instanceof users.UserError) return accountPage(res.status(400), { type: 'error', message: err.message });
    next(err);
  }
});

module.exports = router;
