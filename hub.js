import crypto from 'node:crypto';
import { q } from './db.js';
import { Match } from './match.js';
import { MAX_PLAYERS, BOT_DIFFICULTY, WEATHER_IDS, MODE_IDS } from './config.js';
import { MAP_IDS } from './world.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const QUICK_COUNTDOWN = 25; // seconds before a quick-play match starts with bots

function newCode() {
  let s = '';
  for (const b of crypto.randomBytes(6)) s += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return s;
}

class Lobby {
  constructor(hub, isPublic) {
    this.hub = hub;
    this.isPublic = isPublic;
    do { this.code = newCode(); } while (hub.lobbies.has(this.code));
    this.members = []; // user ids, in join order
    this.hostId = null;
    this.difficulty = 'normal';
    this.map = 'random'; // a map id from world.js, or 'random'
    this.weather = 'random'; // a WEATHER id from config.js, or 'random'
    this.mode = 'respawn'; // a MODES id from config.js
    this.state = 'waiting';
    this.startAt = isPublic ? Date.now() + QUICK_COUNTDOWN * 1000 : null;
    this.match = null;
    this.ready = new Set();  // private lobbies: members (not the host) who pressed Ready
    this.banned = new Set(); // kicked by the host: can't rejoin this lobby unless invited again
    hub.lobbies.set(this.code, this);
  }
  view() {
    return {
      code: this.code, isPublic: this.isPublic, hostId: this.hostId, difficulty: this.difficulty, map: this.map, weather: this.weather, mode: this.mode, state: this.state,
      startsIn: this.startAt ? Math.max(0, Math.ceil((this.startAt - Date.now()) / 1000)) : null,
      max: MAX_PLAYERS,
      members: this.members.map((id) => {
        const c = this.hub.clients.get(id);
        return { id, username: c?.user.username ?? '?', tag: c?.user.tag ?? '', breed: c?.user.breed ?? 'tabby', ready: id === this.hostId || this.ready.has(id) };
      }),
      notReady: this.notReady().length,
    };
  }
  /** Non-host members who still need to press Ready. */
  notReady() { return this.members.filter((id) => id !== this.hostId && !this.ready.has(id)); }
  broadcast() {
    const v = this.view();
    for (const id of this.members) this.hub.clients.get(id)?.send({ t: 'lobby', lobby: v });
  }
}

export class Hub {
  constructor() {
    this.clients = new Map(); // userId -> client
    this.lobbies = new Map(); // code -> Lobby
    setInterval(() => this.tickLobbies(), 1000).unref();
    setInterval(() => this.heartbeat(), 15000).unref();
  }

  // ---------- connections ----------
  connect(ws, user, tokenHash) {
    const old = this.clients.get(user.id);
    if (old) { old.send({ t: 'kicked', reason: 'You signed in somewhere else.' }); this.drop(old); old.ws.close(4000); }
    const client = {
      ws, tokenHash, lobby: null, match: null, alive: true,
      user: { id: user.id, username: user.username, tag: user.player_tag, breed: user.breed },
      msgWindow: Date.now(), msgCount: 0, joinTries: 0, inviteTimes: [],
      send(obj) { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); },
    };
    this.clients.set(user.id, client);
    ws.on('pong', () => { client.alive = true; });
    ws.on('message', (data, isBinary) => {
      client.alive = true;
      if (isBinary) return;
      const now = Date.now();
      if (now - client.msgWindow > 1000) { client.msgWindow = now; client.msgCount = 0; }
      if (++client.msgCount > 90) { ws.close(4008, 'Too many messages'); return; }
      let msg;
      try { msg = JSON.parse(data.toString()); } catch { return; }
      if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;
      try { this.handle(client, msg); } catch (e) { console.error('msg error', e); }
    });
    ws.on('close', () => { if (this.clients.get(user.id) === client) { this.drop(client); this.clients.delete(user.id); this.notifyPresence(user.id); } });
    client.send({ t: 'hello', user: client.user });
    this.notifyPresence(user.id);
  }

  drop(client) {
    if (client.match) client.match.leave(client);
    if (client.lobby) this.leaveLobby(client);
  }

  kickUser(userId, reason, onlyTokenHash) {
    const c = this.clients.get(userId);
    if (!c || (onlyTokenHash && c.tokenHash !== onlyTokenHash)) return;
    c.send({ t: 'kicked', reason });
    c.ws.close(4001);
  }

  presence(userId) {
    const c = this.clients.get(userId);
    if (!c) return { online: false, status: 'offline' };
    return { online: true, status: c.match ? 'in-game' : c.lobby ? 'in-lobby' : 'online' };
  }

  notifyPresence(userId) {
    const p = this.presence(userId);
    for (const f of q.friends.all(userId)) this.clients.get(f.id)?.send({ t: 'presence', userId, ...p });
  }

  notifyFriendsChanged(ids, toast) {
    for (const id of ids) this.clients.get(id)?.send({ t: 'friendsChanged', toast });
  }

  setBreed(userId, breed) {
    const c = this.clients.get(userId);
    if (!c) return;
    c.user.breed = breed;
    c.lobby?.broadcast();
  }

  renameUser(userId, username) {
    const c = this.clients.get(userId);
    if (!c) return;
    c.user.username = username;
    c.lobby?.broadcast();
    this.notifyPresence(userId);
  }

  // ---------- messages ----------
  handle(c, m) {
    if (m.t === 'ping') return c.send({ t: 'pong', n: Number(m.n) || 0 });
    if (c.match) {
      if (m.t === 'match.leave') { c.match.leave(c); c.match = null; this.notifyPresence(c.user.id); c.lobby?.broadcast(); return; }
      return c.match.handle(c, m);
    }
    switch (m.t) {
      case 'lobby.create': {
        if (c.lobby) this.leaveLobby(c);
        const l = new Lobby(this, false);
        this.joinLobby(c, l);
        break;
      }
      case 'lobby.quick': {
        // Bot level is chosen before Quick Play. Each level has its own public queue,
        // so everyone in a quick match gets the bot level they picked.
        const diff = Object.hasOwn(BOT_DIFFICULTY, m.d) ? m.d : 'normal';
        if (c.lobby?.isPublic && c.lobby.state === 'waiting' && c.lobby.difficulty === diff) return;
        if (c.lobby) this.leaveLobby(c);
        let l = [...this.lobbies.values()].find((x) => x.isPublic && x.state === 'waiting' && x.difficulty === diff && x.members.length < MAX_PLAYERS);
        if (!l) { l = new Lobby(this, true); l.difficulty = diff; }
        this.joinLobby(c, l);
        break;
      }
      case 'lobby.join': {
        if (++c.joinTries > 15) return c.send({ t: 'error', msg: 'Too many join attempts. Wait a minute.' });
        setTimeout(() => { c.joinTries = Math.max(0, c.joinTries - 1); }, 60_000).unref();
        const code = String(m.code || '').toUpperCase().trim();
        const l = this.lobbies.get(code);
        if (!l || l.isPublic) return c.send({ t: 'error', msg: 'Lobby not found.' });
        if (l.state !== 'waiting') return c.send({ t: 'error', msg: 'That match already started. Wait for it to end.' });
        if (l.members.length >= MAX_PLAYERS) return c.send({ t: 'error', msg: 'Lobby is full.' });
        if (l.banned.has(c.user.id)) return c.send({ t: 'error', msg: 'The host removed you from that lobby.' });
        if (c.lobby === l) return;
        if (c.lobby) this.leaveLobby(c);
        this.joinLobby(c, l);
        break;
      }
      case 'lobby.leave': if (c.lobby) this.leaveLobby(c); c.send({ t: 'lobby', lobby: null }); break;
      case 'lobby.invite': {
        const l = c.lobby;
        const id = Number(m.userId);
        if (!l || l.isPublic) return c.send({ t: 'error', msg: 'Create a private lobby first.' });
        if (!q.isFriend.get(c.user.id, id)) return c.send({ t: 'error', msg: 'You can only invite friends.' });
        const now = Date.now();
        c.inviteTimes = c.inviteTimes.filter((t) => now - t < 60_000);
        if (c.inviteTimes.length >= 20) return c.send({ t: 'error', msg: 'Too many invites. Slow down.' });
        c.inviteTimes.push(now);
        const target = this.clients.get(id);
        if (!target) return c.send({ t: 'error', msg: 'That friend is offline.' });
        l.banned.delete(id); // inviting someone again lets them back in
        target.send({ t: 'invite', from: c.user.username, code: l.code });
        c.send({ t: 'toast', msg: `Invite sent to ${target.user.username}!` });
        break;
      }
      case 'lobby.difficulty': {
        const l = c.lobby;
        if (!l || l.isPublic || l.hostId !== c.user.id || !Object.hasOwn(BOT_DIFFICULTY, m.d)) return;
        l.difficulty = m.d; l.broadcast();
        break;
      }
      case 'lobby.map': {
        const l = c.lobby;
        if (!l || l.isPublic || l.hostId !== c.user.id || l.state !== 'waiting') return;
        if (m.map !== 'random' && !MAP_IDS.includes(m.map)) return;
        l.map = m.map; l.broadcast();
        break;
      }
      case 'lobby.weather': {
        const l = c.lobby;
        if (!l || l.isPublic || l.hostId !== c.user.id || l.state !== 'waiting') return;
        if (m.weather !== 'random' && !WEATHER_IDS.includes(m.weather)) return;
        l.weather = m.weather; l.broadcast();
        break;
      }
      case 'lobby.mode': {
        const l = c.lobby;
        if (!l || l.isPublic || l.hostId !== c.user.id || l.state !== 'waiting') return;
        if (typeof m.mode !== 'string' || !MODE_IDS.includes(m.mode)) return;
        l.mode = m.mode; l.broadcast();
        break;
      }
      case 'lobby.kick': {
        const l = c.lobby;
        const id = Number(m.userId);
        if (!l || l.isPublic || l.hostId !== c.user.id || id === c.user.id || !l.members.includes(id)) return;
        l.banned.add(id);
        const t = this.clients.get(id);
        if (t && t.lobby === l) { this.leaveLobby(t); t.send({ t: 'lobby', lobby: null }); t.send({ t: 'error', msg: 'The host removed you from the lobby.' }); }
        else { l.members = l.members.filter((x) => x !== id); l.ready.delete(id); l.broadcast(); } // offline: just drop them
        c.send({ t: 'toast', msg: 'Player removed from the lobby.' });
        break;
      }
      case 'lobby.ready': {
        const l = c.lobby;
        if (!l || l.isPublic || l.state !== 'waiting' || l.hostId === c.user.id) return;
        if (m.on) l.ready.add(c.user.id); else l.ready.delete(c.user.id);
        l.broadcast();
        break;
      }
      case 'lobby.start': {
        const l = c.lobby;
        if (!l || l.isPublic || l.hostId !== c.user.id || l.state !== 'waiting') return;
        const waiting = l.notReady();
        if (waiting.length) {
          const names = waiting.map((id) => this.clients.get(id)?.user.username ?? '?').join(', ');
          return c.send({ t: 'error', msg: `Everyone must be ready first. Waiting for: ${names}` });
        }
        this.startMatch(l);
        break;
      }
      default: break;
    }
  }

  joinLobby(c, l) {
    l.members.push(c.user.id);
    l.ready.delete(c.user.id);
    if (!l.hostId) l.hostId = c.user.id;
    c.lobby = l;
    l.broadcast();
    this.notifyPresence(c.user.id);
    if (l.isPublic && l.members.length >= MAX_PLAYERS) this.startMatch(l);
  }

  leaveLobby(c) {
    const l = c.lobby;
    c.lobby = null;
    if (!l) return;
    l.members = l.members.filter((id) => id !== c.user.id);
    l.ready.delete(c.user.id);
    if (l.hostId === c.user.id) { l.hostId = l.members[0] ?? null; l.ready.delete(l.hostId); }
    if (l.members.length === 0 && !l.match) this.lobbies.delete(l.code);
    else l.broadcast();
    this.notifyPresence(c.user.id);
  }

  tickLobbies() {
    const now = Date.now();
    for (const l of this.lobbies.values()) {
      if (l.state !== 'waiting') continue;
      if (l.isPublic && l.members.length > 0 && l.startAt <= now) this.startMatch(l);
      else if (l.isPublic) l.broadcast();
    }
  }

  // Drop dead connections and sessions that were revoked or expired.
  heartbeat() {
    const now = Date.now();
    for (const c of this.clients.values()) {
      if (!c.alive) { c.ws.terminate(); continue; }
      c.alive = false;
      try { c.ws.ping(); } catch { /* ignore */ }
      const s = q.sessionByHash.get(c.tokenHash);
      if (!s || s.expires_at < now) { c.send({ t: 'kicked', reason: 'Session expired. Please log in again.' }); c.ws.close(4001); }
    }
  }

  startMatch(l) {
    const humans = l.members.map((id) => this.clients.get(id)).filter((c) => c && !c.match);
    if (humans.length === 0) return;
    l.state = 'in-game';
    if (l.isPublic) this.lobbies.delete(l.code); // no one else can join a started public match
    const match = new Match({
      humans, difficulty: l.difficulty, map: l.map, weather: l.weather, mode: l.mode,
      onEnd: () => {
        l.match = null;
        for (const c of humans) {
          if (c.match === match) c.match = null;
          if (this.clients.get(c.user.id) === c) this.notifyPresence(c.user.id);
        }
        if (l.isPublic) {
          for (const id of l.members) { const c = this.clients.get(id); if (c && c.lobby === l) { c.lobby = null; c.send({ t: 'lobby', lobby: null }); } }
        } else {
          l.state = 'waiting';
          l.ready.clear(); // everyone readies up again for the next match
          if (l.members.length === 0) this.lobbies.delete(l.code); else l.broadcast();
        }
      },
    });
    l.match = match;
    for (const c of humans) { c.match = match; this.notifyPresence(c.user.id); }
    match.start();
  }
}
