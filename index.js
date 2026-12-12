import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { q, tx } from './db.js';
import {
  hashPassword, verifyPassword, dummyVerify, validateUsername, validatePassword, newPlayerTag,
  createSession, getSessionUser, destroySession, parseCookies, sessionCookie, COOKIE_NAME,
  RateLimiter, LoginGuard, SignupChallenges, newGuestName,
} from './auth.js';
import { Hub } from './hub.js';
import { BREEDS, GAME_VERSION } from './config.js';
import { getWorld, MAP_IDS } from './world.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = __dirname; // every file lives in one folder
const PORT = Number(process.env.PORT || 3000);
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const FORCE_SECURE = process.env.COOKIE_SECURE === '1';
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);

for (const id of MAP_IDS) getWorld(id); // build every map once at start-up

const app = express();
app.disable('x-powered-by');
if (TRUST_PROXY) app.set('trust proxy', 1);

// ---------- Security headers ----------
app.use((req, res, next) => {
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'", "script-src 'self'", "style-src 'self'", "img-src 'self' data: blob:",
    "connect-src 'self'", "font-src 'self'", "object-src 'none'", "base-uri 'none'",
    "frame-ancestors 'none'", "form-action 'self'",
  ].join('; '));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});

// All files share one folder, so only these browser files are ever sent.
// Server code, package files and the database are never served.
const CLIENT_FILES = ['index.html', 'style.css', 'app.js', 'audio.js', 'dom.js', 'game.js', 'models.js',
  'scene.js', 'touch.js', 'config.js', 'world.js', 'three.module.js', 'three.core.js', 'pow.js',
  'manifest.json', 'sw.js', 'sw-register.js', 'settings.js', 'extras.js'];
// manifest.json and sw.js must never be cached for long, or the installed app (APK) would miss updates.
const NO_CACHE = new Set(['manifest.json', 'sw.js', 'sw-register.js', 'index.html']);
for (const f of CLIENT_FILES) {
  app.get(`/${f}`, (req, res) => {
    if (NO_CACHE.has(f)) res.setHeader('Cache-Control', 'no-cache');
    if (f === 'manifest.json') res.type('application/manifest+json');
    if (f === 'sw.js') res.setHeader('Service-Worker-Allowed', '/');
    res.sendFile(path.join(ROOT, f));
  });
}
app.get('/', (req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.sendFile(path.join(ROOT, 'index.html')); });

// App icons: only plain PNG names inside the icons folder are served (no other files, no "..").
const ICON_DIR = path.join(ROOT, 'icons');
app.get('/icons/:name', (req, res) => {
  const name = String(req.params.name);
  if (!/^[a-z0-9-]{1,40}\.png$/.test(name) || !fs.existsSync(path.join(ICON_DIR, name))) return res.status(404).end();
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(path.join(ICON_DIR, name));
});

// Digital Asset Links for the Android app (PWABuilder / Trusted Web Activity).
// With this, the APK opens full screen without a browser address bar.
// Either put PWABuilder's assetlinks.json in the project folder, or set
// ANDROID_SHA256 (the key fingerprint(s), comma separated) and optionally ANDROID_PACKAGE.
app.get('/.well-known/assetlinks.json', (req, res) => {
  const file = path.join(ROOT, 'assetlinks.json');
  res.setHeader('Cache-Control', 'no-cache');
  if (fs.existsSync(file)) return res.type('application/json').sendFile(file);
  const prints = (process.env.ANDROID_SHA256 || '').split(',').map((s) => s.trim().toUpperCase())
    .filter((s) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(s));
  const pkg = /^[a-zA-Z][\w]*(\.[a-zA-Z][\w]*)+$/.test(process.env.ANDROID_PACKAGE || '') ? process.env.ANDROID_PACKAGE : 'com.catroyale.game';
  res.json(prints.length ? [{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: { namespace: 'android_app', package_name: pkg, sha256_cert_fingerprints: prints },
  }] : []);
});

// ---------- Origin check (CSRF defence in depth; cookie is also SameSite=Strict) ----------
function originOk(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // same-origin GET/fetch from older browsers
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

const apiLimiter = new RateLimiter(240, 60_000);
const loginIpLimiter = new RateLimiter(15, 15 * 60_000);
const challengeLimiter = new RateLimiter(60, 60 * 60_000); // challenge requests, not accounts
const signup = new SignupChallenges();
const UNVERIFIED_TTL_MS = 7 * 24 * 3600_000;
const purgeUnverified = () => {
  q.purgeUnverified.run(Date.now() - UNVERIFIED_TTL_MS);
  q.purgeGuests.run(Date.now() - 3600_000);
};
purgeUnverified();
const friendLimiter = new RateLimiter(30, 60_000);
const loginGuard = new LoginGuard();
setInterval(purgeUnverified, 60 * 60_000).unref();
setInterval(() => { apiLimiter.sweep(); loginIpLimiter.sweep(); challengeLimiter.sweep(); signup.sweep(); friendLimiter.sweep(); q.purgeSessions.run(Date.now()); }, 5 * 60_000).unref();

app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!apiLimiter.hit(req.ip)) return res.status(429).json({ error: 'Too many requests. Slow down.' });
  if (req.method !== 'GET') {
    if (!originOk(req)) return res.status(403).json({ error: 'Bad origin.' });
    if (!req.is('application/json')) return res.status(415).json({ error: 'JSON required.' });
  }
  next();
});
app.use('/api', express.json({ limit: '4kb' }));

const isSecure = (req) => FORCE_SECURE || req.secure;

function auth(req, res, next) {
  const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
  const s = token && getSessionUser(token);
  if (!s) return res.status(401).json({ error: 'Not logged in.' });
  req.user = s.user; req.token = token; req.tokenHash = s.tokenHash;
  next();
}

const publicUser = (u) => ({
  id: u.id, username: u.username, tag: u.player_tag, breed: u.breed,
  stats: { wins: u.wins, kills: u.kills, matches: u.matches },
  guest: !!u.is_guest,
  verified: u.matches > 0,
  // Unverified accounts are removed 7 days after sign-up.
  expiresAt: u.matches > 0 ? null : u.created_at + UNVERIFIED_TTL_MS,
});

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ---------- Auth routes ----------
app.get('/api/challenge', (req, res) => {
  if (!challengeLimiter.hit(req.ip)) return res.status(429).json({ error: 'Too many sign-up attempts. Try again later.' });
  const c = signup.issue(req.ip);
  if (!c) return res.status(503).json({ error: 'Server busy. Try again in a minute.' });
  res.json(c);
});

app.post('/api/register', wrap(async (req, res) => {
  const { username, password, challenge, nonce } = req.body || {};
  const ue = validateUsername(username); if (ue) return res.status(400).json({ error: ue });
  const pe = validatePassword(password, username); if (pe) return res.status(400).json({ error: pe });
  if (q.userByName.get(username)) return res.status(409).json({ error: 'That username is taken.' });
  if (!signup.verify(challenge, nonce)) return res.status(400).json({ error: 'Verification failed. Please try again.' });
  signup.recordSignup(req.ip);
  const hash = await hashPassword(password);
  let user;
  try {
    const r = q.insertUser.run(username, newPlayerTag(), hash, Date.now());
    user = q.userById.get(r.lastInsertRowid);
  } catch {
    return res.status(409).json({ error: 'That username is taken.' });
  }
  const token = createSession(user.id);
  res.setHeader('Set-Cookie', sessionCookie(token, isSecure(req)));
  res.json({ user: publicUser(user) });
}));

// Play without signing up: a random name, same anti-bot puzzle as sign-up.
app.post('/api/guest', wrap(async (req, res) => {
  const { challenge, nonce } = req.body || {};
  if (!signup.verify(challenge, nonce)) return res.status(400).json({ error: 'Verification failed. Please try again.' });
  signup.recordSignup(req.ip);
  let user = null;
  for (let i = 0; i < 8 && !user; i++) {
    const name = newGuestName();
    if (q.userByName.get(name)) continue;
    try { user = q.userById.get(q.insertGuest.run(name, newPlayerTag(), Date.now()).lastInsertRowid); } catch { /* name taken, retry */ }
  }
  if (!user) return res.status(503).json({ error: 'Could not create a guest right now. Try again.' });
  const token = createSession(user.id);
  res.setHeader('Set-Cookie', sessionCookie(token, isSecure(req)));
  res.json({ user: publicUser(user) });
}));

// A guest picks a username and password to keep their stats and friends.
app.post('/api/upgrade', auth, wrap(async (req, res) => {
  if (!req.user.is_guest) return res.status(400).json({ error: 'This account already has a password.' });
  const { username, password } = req.body || {};
  const ue = validateUsername(username); if (ue) return res.status(400).json({ error: ue });
  if (/^guest_/i.test(username)) return res.status(400).json({ error: 'Pick a name that does not start with "Guest_".' });
  const pe = validatePassword(password, username); if (pe) return res.status(400).json({ error: pe });
  const other = q.userByName.get(username);
  if (other && other.id !== req.user.id) return res.status(409).json({ error: 'That username is taken.' });
  try { q.upgradeGuest.run(username, await hashPassword(password), req.user.id); } catch { return res.status(409).json({ error: 'That username is taken.' }); }
  const user = q.userById.get(req.user.id);
  hub.renameUser(user.id, user.username);
  res.json({ user: publicUser(user) });
}));

app.post('/api/login', wrap(async (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string' || username.length > 32 || password.length > 128) {
    return res.status(400).json({ error: 'Invalid username or password.' });
  }
  if (!loginIpLimiter.hit(req.ip)) {
    return res.status(429).json({ error: `Too many login attempts. Try again in ${loginIpLimiter.retryAfter(req.ip)}s.` });
  }
  const lock = loginGuard.locked(username);
  if (lock) return res.status(429).json({ error: `Account temporarily locked. Try again in ${Math.ceil(lock / 60)} min.` });
  const user = q.userByName.get(username);
  // Guests have no password, so they can't log in by name (same timing as an unknown user).
  const ok = user && !user.is_guest ? await verifyPassword(password, user.pass_hash) : await dummyVerify(password);
  if (!ok) {
    loginGuard.fail(username);
    return res.status(401).json({ error: 'Invalid username or password.' });
  }
  loginGuard.success(username);
  loginIpLimiter.reset(req.ip);
  const token = createSession(user.id);
  res.setHeader('Set-Cookie', sessionCookie(token, isSecure(req)));
  res.json({ user: publicUser(user) });
}));

app.post('/api/logout', auth, (req, res) => {
  destroySession(req.token);
  hub.kickUser(req.user.id, 'Logged out.', req.tokenHash);
  res.setHeader('Set-Cookie', sessionCookie('', isSecure(req), 0));
  res.json({ ok: true });
});

app.post('/api/logout-all', auth, (req, res) => {
  q.deleteUserSessions.run(req.user.id);
  hub.kickUser(req.user.id, 'Logged out everywhere.');
  res.setHeader('Set-Cookie', sessionCookie('', isSecure(req), 0));
  res.json({ ok: true });
});

app.post('/api/password', auth, wrap(async (req, res) => {
  if (req.user.is_guest) return res.status(400).json({ error: 'Guests have no password yet. Save your account first.' });
  const { current, next } = req.body || {};
  if (typeof current !== 'string' || !(await verifyPassword(current, req.user.pass_hash))) {
    return res.status(401).json({ error: 'Current password is wrong.' });
  }
  const pe = validatePassword(next, req.user.username); if (pe) return res.status(400).json({ error: pe });
  q.setPass.run(await hashPassword(next), req.user.id);
  q.deleteOtherSessions.run(req.user.id, req.tokenHash);
  res.json({ ok: true });
}));

app.get('/api/version', (req, res) => res.json({ version: GAME_VERSION }));
app.get('/api/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));
// Like /api/me but answers 200 when logged out (used on page load).
app.get('/api/session', (req, res) => {
  const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
  const s = token && getSessionUser(token);
  res.json({ user: s ? publicUser(s.user) : null });
});

app.post('/api/breed', auth, (req, res) => {
  const { breed } = req.body || {};
  if (!Object.hasOwn(BREEDS, breed)) return res.status(400).json({ error: 'Unknown breed.' });
  q.setBreed.run(breed, req.user.id);
  hub.setBreed(req.user.id, breed);
  res.json({ ok: true });
});

// ---------- Friends ----------
function friendsPayload(userId) {
  return {
    friends: q.friends.all(userId).map((f) => ({
      id: f.id, username: f.username, tag: f.player_tag, breed: f.breed, wins: f.wins, ...hub.presence(f.id),
    })),
    incoming: q.incoming.all(userId).map((r) => ({ id: r.id, userId: r.user_id, username: r.username, tag: r.player_tag })),
    outgoing: q.outgoing.all(userId).map((r) => ({ id: r.id, userId: r.user_id, username: r.username, tag: r.player_tag })),
  };
}

app.get('/api/friends', auth, (req, res) => res.json(friendsPayload(req.user.id)));

app.post('/api/friends/request', auth, (req, res) => {
  if (!friendLimiter.hit(`f${req.user.id}`)) return res.status(429).json({ error: 'Slow down.' });
  const tag = String((req.body || {}).tag || '').trim().toUpperCase();
  if (!/^CAT-[A-Z0-9]{6}$/.test(tag)) return res.status(400).json({ error: 'Player IDs look like CAT-XXXXXX.' });
  const other = q.userByTag.get(tag);
  if (!other) return res.status(404).json({ error: 'No player with that ID.' });
  if (other.id === req.user.id) return res.status(400).json({ error: "That's your own ID!" });
  if (q.isFriend.get(req.user.id, other.id)) return res.status(409).json({ error: 'Already friends.' });
  if (q.friendCount.get(req.user.id).n >= 200) return res.status(400).json({ error: 'Friend list is full.' });
  if (q.pendingCount.get(req.user.id).n >= 50) return res.status(400).json({ error: 'Too many pending requests.' });
  // If they already asked us, accept right away.
  const reverse = q.requestBetween.get(other.id, req.user.id);
  if (reverse) {
    tx(() => {
      q.deleteRequest.run(reverse.id);
      q.addFriend.run(req.user.id, other.id, Date.now());
      q.addFriend.run(other.id, req.user.id, Date.now());
    });
    hub.notifyFriendsChanged([req.user.id, other.id]);
    return res.json({ ok: true, accepted: true });
  }
  if (q.requestBetween.get(req.user.id, other.id)) return res.status(409).json({ error: 'Request already sent.' });
  q.insertRequest.run(req.user.id, other.id, Date.now());
  hub.notifyFriendsChanged([other.id], `${req.user.username} sent you a friend request!`);
  res.json({ ok: true });
});

app.post('/api/friends/respond', auth, (req, res) => {
  const { requestId, accept } = req.body || {};
  const r = q.requestById.get(Number(requestId));
  if (!r || (r.to_id !== req.user.id && r.from_id !== req.user.id)) return res.status(404).json({ error: 'Request not found.' });
  tx(() => {
    q.deleteRequest.run(r.id);
    if (accept === true && r.to_id === req.user.id) {
      q.addFriend.run(r.from_id, r.to_id, Date.now());
      q.addFriend.run(r.to_id, r.from_id, Date.now());
    }
  });
  hub.notifyFriendsChanged([r.from_id, r.to_id]);
  res.json({ ok: true });
});

app.post('/api/friends/remove', auth, (req, res) => {
  const id = Number((req.body || {}).userId);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Bad user.' });
  q.removeFriend.run(req.user.id, id, id, req.user.id);
  hub.notifyFriendsChanged([req.user.id, id]);
  res.json({ ok: true });
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
app.use((err, req, res, _next) => {
  if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') return res.status(400).json({ error: 'Bad request.' });
  console.error(err);
  res.status(500).json({ error: 'Server error.' });
});

// ---------- WebSocket ----------
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
const hub = new Hub();
const wsConnLimiter = new RateLimiter(30, 60_000);

server.on('upgrade', (req, socket, head) => {
  const reject = (code, msg) => { socket.write(`HTTP/1.1 ${code} ${msg}\r\n\r\n`); socket.destroy(); };
  if (req.url !== '/ws') return reject(404, 'Not Found');
  const ip = TRUST_PROXY ? (String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress) : req.socket.remoteAddress;
  if (!wsConnLimiter.hit(ip)) return reject(429, 'Too Many Requests');
  if (!req.headers.origin || !originOk(req)) return reject(403, 'Forbidden');
  const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
  const s = token && getSessionUser(token);
  if (!s) return reject(401, 'Unauthorized');
  wss.handleUpgrade(req, socket, head, (ws) => hub.connect(ws, s.user, s.tokenHash));
});

server.listen(PORT, () => console.log(`🐱 Cat Royale v${GAME_VERSION} running on http://localhost:${PORT}`));
