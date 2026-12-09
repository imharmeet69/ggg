import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { q } from './db.js';

const scrypt = promisify(crypto.scrypt);
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 96 * 1024 * 1024 };
const KEYLEN = 64;
export const SESSION_TTL_MS = 7 * 24 * 3600 * 1000;
export const COOKIE_NAME = 'cr_sid';

// ---------- Passwords ----------
export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password.normalize('NFKC'), salt, KEYLEN, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  const parts = String(stored).split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, N, r, p, saltB64, keyB64] = parts;
  const expected = Buffer.from(keyB64, 'base64');
  const key = await scrypt(password.normalize('NFKC'), Buffer.from(saltB64, 'base64'), expected.length,
    { N: +N, r: +r, p: +p, maxmem: SCRYPT.maxmem });
  return crypto.timingSafeEqual(key, expected);
}

// Used so that a login for an unknown user takes as long as a real one.
let dummyHash = null;
export async function dummyVerify(password) {
  if (!dummyHash) dummyHash = await hashPassword('dummy-password-0');
  await verifyPassword(password, dummyHash);
  return false;
}

const COMMON = new Set(['password', 'password1', '12345678', '123456789', 'qwerty123', 'iloveyou1',
  'abc12345', 'password123', 'letmein1', 'welcome1', 'meow1234', 'kitty123', 'catcat12', 'admin123']);

export function validateUsername(u) {
  if (typeof u !== 'string') return 'Username is required.';
  if (!/^[A-Za-z0-9_]{3,16}$/.test(u)) return 'Username must be 3-16 letters, numbers or _.';
  return null;
}

export function validatePassword(pw, username = '') {
  if (typeof pw !== 'string') return 'Password is required.';
  if (pw.length < 10) return 'Password must be at least 10 characters.';
  if (pw.length > 128) return 'Password must be at most 128 characters.';
  if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw)) return 'Password needs both upper and lower case letters.';
  if (!/[0-9]/.test(pw)) return 'Password needs at least one number.';
  if (!/[^A-Za-z0-9]/.test(pw)) return 'Password needs at least one symbol (like ! ? # @).';
  if (username && pw.toLowerCase().includes(username.toLowerCase())) return 'Password must not contain your username.';
  if (COMMON.has(pw.toLowerCase())) return 'That password is too common.';
  return null;
}

// ---------- Player IDs ----------
const TAG_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function newPlayerTag() {
  for (;;) {
    const bytes = crypto.randomBytes(6);
    let s = '';
    for (const b of bytes) s += TAG_ALPHABET[b % TAG_ALPHABET.length];
    const tag = `CAT-${s}`;
    if (!q.userByTag.get(tag)) return tag;
  }
}

// ---------- Sessions ----------
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function createSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  q.insertSession.run(sha256(token), userId, now, now + SESSION_TTL_MS, now);
  return token;
}

export function getSessionUser(token) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
  const h = sha256(token);
  const s = q.sessionByHash.get(h);
  if (!s) return null;
  const now = Date.now();
  if (s.expires_at < now) { q.deleteSession.run(h); return null; }
  if (now - s.last_seen > 60_000) q.touchSession.run(now, h);
  const user = q.userById.get(s.user_id);
  return user ? { user, tokenHash: h } : null;
}

export const destroySession = (token) => q.deleteSession.run(sha256(token));
export const tokenHash = sha256;

export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    try { out[k] = decodeURIComponent(v); } catch { /* ignore bad cookie */ }
  }
  return out;
}

export function sessionCookie(token, secure, maxAgeMs = SESSION_TTL_MS) {
  return [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/', 'HttpOnly', 'SameSite=Strict',
    `Max-Age=${Math.floor(maxAgeMs / 1000)}`,
    secure ? 'Secure' : '',
  ].filter(Boolean).join('; ');
}

// ---------- Rate limiting ----------
export class RateLimiter {
  constructor(limit, windowMs) { this.limit = limit; this.windowMs = windowMs; this.map = new Map(); }
  hit(key) {
    const now = Date.now();
    let e = this.map.get(key);
    if (!e || e.reset < now) { e = { n: 0, reset: now + this.windowMs }; this.map.set(key, e); }
    e.n++;
    return e.n <= this.limit;
  }
  retryAfter(key) {
    const e = this.map.get(key);
    return e ? Math.max(0, Math.ceil((e.reset - Date.now()) / 1000)) : 0;
  }
  reset(key) { this.map.delete(key); }
  sweep() { const now = Date.now(); for (const [k, e] of this.map) if (e.reset < now) this.map.delete(k); }
}

// Per-account lockout with growing lock time after repeated failures.
export class LoginGuard {
  constructor() { this.map = new Map(); }
  locked(name) {
    const e = this.map.get(name.toLowerCase());
    return e && e.until > Date.now() ? Math.ceil((e.until - Date.now()) / 1000) : 0;
  }
  fail(name) {
    const k = name.toLowerCase();
    const e = this.map.get(k) || { fails: 0, until: 0, locks: 0 };
    e.fails++;
    if (e.fails >= 5) { e.locks++; e.until = Date.now() + Math.min(15, 2 ** e.locks) * 60_000; e.fails = 0; }
    this.map.set(k, e);
  }
  success(name) { this.map.delete(name.toLowerCase()); }
}

// ---------- Sign-up proof-of-work ----------
// Replaces a hard "N accounts per hour" cap: anyone can make as many accounts as
// they like, but each one costs a little CPU in the browser. The cost grows for an
// IP that keeps signing up quickly, so mass account farming gets very slow while a
// family sharing one Wi-Fi barely notices.
export class SignupChallenges {
  constructor({ baseBits = 16, maxBits = 24, ttlMs = 5 * 60_000 } = {}) {
    this.baseBits = baseBits; this.maxBits = maxBits; this.ttlMs = ttlMs;
    this.pending = new Map(); // id -> { salt, bits, exp }
    this.recent = new Map();  // ip -> [timestamps of successful sign-ups]
  }
  bitsFor(ip) {
    const now = Date.now();
    const list = (this.recent.get(ip) || []).filter((t) => now - t < 3600_000);
    const extra = Math.max(0, list.length - 2); // 3rd+ account in an hour costs 2x, 4x, …
    return Math.min(this.maxBits, this.baseBits + extra);
  }
  issue(ip) {
    if (this.pending.size > 20000) this.sweep();
    if (this.pending.size > 20000) return null;
    const id = crypto.randomBytes(12).toString('hex');
    const salt = crypto.randomBytes(16).toString('hex');
    const bits = this.bitsFor(ip);
    this.pending.set(id, { salt, bits, exp: Date.now() + this.ttlMs });
    return { id, salt, bits };
  }
  /** Single use: the challenge is consumed whether or not the answer is right. */
  verify(id, nonce) {
    if (typeof id !== 'string' || !Number.isSafeInteger(nonce) || nonce < 0) return false;
    const c = this.pending.get(id);
    if (!c) return false;
    this.pending.delete(id);
    if (c.exp < Date.now()) return false;
    const h = crypto.createHash('sha256').update(`${c.salt}:${nonce}`).digest();
    let zeros = 0;
    for (const byte of h) {
      if (byte === 0) { zeros += 8; continue; }
      zeros += Math.clz32(byte) - 24; break;
    }
    return zeros >= c.bits;
  }
  recordSignup(ip) {
    const now = Date.now();
    const list = (this.recent.get(ip) || []).filter((t) => now - t < 3600_000);
    list.push(now); this.recent.set(ip, list);
  }
  sweep() {
    const now = Date.now();
    for (const [k, c] of this.pending) if (c.exp < now) this.pending.delete(k);
    for (const [ip, list] of this.recent) {
      const keep = list.filter((t) => now - t < 3600_000);
      if (keep.length) this.recent.set(ip, keep); else this.recent.delete(ip);
    }
  }
}

// ---------- Guest names ----------
const GUEST_WORDS = ['Mittens', 'Whisker', 'Paws', 'Pounce', 'Nibbles', 'Socks', 'Fuzzy', 'Tiger', 'Biscuit',
  'Pudding', 'Mochi', 'Noodle', 'Pepper', 'Sprinkle', 'Toffee', 'Waffle', 'Purrcy', 'Snickers', 'Bean', 'Ziggy'];
/** A random name like "Guest_Mochi4821" (always valid: letters, digits and _ , max 16 chars). */
export function newGuestName() {
  const w = GUEST_WORDS[crypto.randomInt(GUEST_WORDS.length)];
  return `Guest_${w}`.slice(0, 12) + String(crypto.randomInt(1000, 10000));
}
