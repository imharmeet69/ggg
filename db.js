import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

// DATA_DIR is where accounts are saved (a disk on Render, /var/lib/cat-royale on Oracle).
// If that folder can't be created (e.g. Render's free plan has no disk), fall back to ./data
// instead of crashing, so the server still starts.
let dir = process.env.DATA_DIR || path.resolve('data');
try {
  fs.mkdirSync(dir, { recursive: true });
  fs.accessSync(dir, fs.constants.W_OK);
} catch (e) {
  console.warn(`⚠️  Can't use DATA_DIR "${dir}" (${e.code}). Saving to ./data instead — accounts are lost when this server restarts.`);
  dir = path.resolve('data');
  fs.mkdirSync(dir, { recursive: true });
}

export const db = new DatabaseSync(path.join(dir, 'cat-royale.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    player_tag TEXT NOT NULL UNIQUE,
    pass_hash TEXT NOT NULL,
    breed TEXT NOT NULL DEFAULT 'tabby',
    wins INTEGER NOT NULL DEFAULT 0,
    kills INTEGER NOT NULL DEFAULT 0,
    matches INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    last_seen INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE TABLE IF NOT EXISTS friendships (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    friend_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, friend_id)
  );
  CREATE TABLE IF NOT EXISTS friend_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    from_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    to_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    UNIQUE (from_id, to_id)
  );
`);

// v2.1: guest accounts. Added with ALTER so old databases keep working.
if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'is_guest')) {
  db.exec('ALTER TABLE users ADD COLUMN is_guest INTEGER NOT NULL DEFAULT 0');
}

export const q = {
  userByName: db.prepare('SELECT * FROM users WHERE username = ?'),
  userById: db.prepare('SELECT * FROM users WHERE id = ?'),
  userByTag: db.prepare('SELECT * FROM users WHERE player_tag = ?'),
  insertUser: db.prepare('INSERT INTO users (username, player_tag, pass_hash, created_at) VALUES (?, ?, ?, ?)'),
  insertGuest: db.prepare("INSERT INTO users (username, player_tag, pass_hash, created_at, is_guest) VALUES (?, ?, 'guest', ?, 1)"),
  upgradeGuest: db.prepare('UPDATE users SET username = ?, pass_hash = ?, is_guest = 0 WHERE id = ? AND is_guest = 1'),
  // A guest who is logged out everywhere (or whose 7-day session ran out) can never come back, so remove them.
  purgeGuests: db.prepare('DELETE FROM users WHERE is_guest = 1 AND created_at < ? AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = users.id)'),
  setPass: db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?'),
  setBreed: db.prepare('UPDATE users SET breed = ? WHERE id = ?'),
  addStats: db.prepare('UPDATE users SET wins = wins + ?, kills = kills + ?, matches = matches + 1 WHERE id = ?'),

  insertSession: db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen) VALUES (?, ?, ?, ?, ?)'),
  sessionByHash: db.prepare('SELECT * FROM sessions WHERE token_hash = ?'),
  touchSession: db.prepare('UPDATE sessions SET last_seen = ? WHERE token_hash = ?'),
  deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
  deleteUserSessions: db.prepare('DELETE FROM sessions WHERE user_id = ?'),
  deleteOtherSessions: db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?'),
  purgeSessions: db.prepare('DELETE FROM sessions WHERE expires_at < ?'),
  // Accounts that never finished a match are removed after a week.
  purgeUnverified: db.prepare('DELETE FROM users WHERE matches = 0 AND created_at < ?'),

  friends: db.prepare(`SELECT u.id, u.username, u.player_tag, u.breed, u.wins FROM friendships f
                       JOIN users u ON u.id = f.friend_id WHERE f.user_id = ? ORDER BY u.username`),
  isFriend: db.prepare('SELECT 1 FROM friendships WHERE user_id = ? AND friend_id = ?'),
  addFriend: db.prepare('INSERT OR IGNORE INTO friendships (user_id, friend_id, created_at) VALUES (?, ?, ?)'),
  removeFriend: db.prepare('DELETE FROM friendships WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)'),
  friendCount: db.prepare('SELECT COUNT(*) AS n FROM friendships WHERE user_id = ?'),

  incoming: db.prepare(`SELECT r.id, u.id AS user_id, u.username, u.player_tag FROM friend_requests r
                        JOIN users u ON u.id = r.from_id WHERE r.to_id = ? ORDER BY r.created_at DESC`),
  outgoing: db.prepare(`SELECT r.id, u.id AS user_id, u.username, u.player_tag FROM friend_requests r
                        JOIN users u ON u.id = r.to_id WHERE r.from_id = ? ORDER BY r.created_at DESC`),
  requestById: db.prepare('SELECT * FROM friend_requests WHERE id = ?'),
  requestBetween: db.prepare('SELECT * FROM friend_requests WHERE from_id = ? AND to_id = ?'),
  insertRequest: db.prepare('INSERT INTO friend_requests (from_id, to_id, created_at) VALUES (?, ?, ?)'),
  deleteRequest: db.prepare('DELETE FROM friend_requests WHERE id = ?'),
  pendingCount: db.prepare('SELECT COUNT(*) AS n FROM friend_requests WHERE from_id = ?'),
};

export function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
