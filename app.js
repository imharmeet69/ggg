// Menus, login, friends, lobbies and the WebSocket connection.
import * as THREE from './three.module.js';
import { BREEDS, BREED_IDS, MAX_PLAYERS, GAME_VERSION, WEATHER, WEATHER_IDS, MODES, MODE_IDS } from './config.js';
import { makeCat, animateCat, makeGun } from './models.js';
import { buildWorld, renderMinimap } from './scene.js';
import { Game } from './game.js';
import { sfx, unlockAudio, startMusic, stopMusic } from './audio.js';
import { settings, buildSettings } from './settings.js';
import { $, $$, el, clear, show, toast } from './dom.js';
import { solveChallenge } from './pow.js';
import { MAPS, MAP_IDS, getWorld } from './world.js';

document.getElementById('version').textContent = `v${GAME_VERSION}`;
import { getControlSetting, setControlSetting, getControlMode, detectTouchDevice, applyBodyClass } from './touch.js';

const state = { user: null, ws: null, lobby: null, friends: { friends: [], incoming: [], outgoing: [] }, game: null, ctx: null, reconnectT: 1000, kicked: false };

// ---------- API ----------
// Relative URLs so the game also works when hosted under a sub-path.
async function api(path, body, method = body ? 'POST' : 'GET') {
  const res = await fetch(`api/${path}`, {
    method, headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin',
  });
  let data = {};
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function showScreen(id) {
  for (const s of $$('.screen')) show(s, s.id === id);
  document.body.classList.toggle('in-game', id === 'game');
}

// ---------- Auth ----------
function passwordIssues(pw, user) {
  const out = [];
  if (pw.length < 10) out.push('10+ characters');
  if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw)) out.push('upper & lower case');
  if (!/[0-9]/.test(pw)) out.push('a number');
  if (!/[^A-Za-z0-9]/.test(pw)) out.push('a symbol');
  if (user && pw.toLowerCase().includes(user.toLowerCase())) out.push('not your username');
  return out;
}

function setupAuth() {
  let mode = 'login';
  const form = $('#auth-form'), err = $('#auth-error');
  const user = $('#auth-user'), pass = $('#auth-pass');
  const meter = $('#pw-meter'), rules = $('#pw-rules');
  const setMode = (m) => {
    mode = m;
    $('#tab-login').classList.toggle('active', m === 'login');
    $('#tab-register').classList.toggle('active', m === 'register');
    show($('#register-extra'), m === 'register');
    $('#auth-submit').textContent = m === 'login' ? 'Log in' : 'Create account';
    pass.autocomplete = m === 'login' ? 'current-password' : 'new-password';
    err.textContent = '';
  };
  $('#tab-login').onclick = () => setMode('login');
  $('#tab-register').onclick = () => setMode('register');
  pass.oninput = () => {
    const issues = passwordIssues(pass.value, user.value);
    const score = Math.max(0, 5 - issues.length) + (pass.value.length >= 14 ? 1 : 0);
    meter.value = score;
    rules.textContent = issues.length ? `Needs: ${issues.join(', ')}` : '✅ Strong password!';
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    err.textContent = '';
    unlockAudio();
    if (mode === 'register') {
      const issues = passwordIssues(pass.value, user.value);
      if (issues.length) { err.textContent = `Password needs: ${issues.join(', ')}`; return; }
    }
    const btn = $('#auth-submit');
    btn.disabled = true;
    try {
      const body = { username: user.value.trim(), password: pass.value };
      if (mode === 'register') {
        // Anti-bot check: the browser solves a small puzzle (a second or two).
        btn.textContent = '🐾 Checking you are a real cat… 0%';
        const ch = await api('challenge');
        body.challenge = ch.id;
        body.nonce = await solveChallenge(ch, (p) => { btn.textContent = `🐾 Checking you are a real cat… ${Math.round(p * 100)}%`; });
        btn.textContent = 'Creating account…';
      }
      const r = await api(mode === 'login' ? 'login' : 'register', body);
      pass.value = '';
      enterMenu(r.user);
    } catch (ex) { err.textContent = ex.message; } finally {
      btn.disabled = false;
      btn.textContent = mode === 'login' ? 'Log in' : 'Create account';
    }
  };
  setMode('login');

  // Play as Guest: same quick anti-bot puzzle, then a random name.
  const guestBtn = $('#btn-guest');
  guestBtn.onclick = async () => {
    err.textContent = '';
    unlockAudio();
    guestBtn.disabled = true;
    try {
      guestBtn.textContent = '🐾 Checking you are a real cat… 0%';
      const ch = await api('challenge');
      const nonce = await solveChallenge(ch, (p) => { guestBtn.textContent = `🐾 Checking you are a real cat… ${Math.round(p * 100)}%`; });
      const r = await api('guest', { challenge: ch.id, nonce });
      enterMenu(r.user);
      toast(`Welcome, ${r.user.username}! 🐱`);
    } catch (ex) { err.textContent = ex.message; } finally {
      guestBtn.disabled = false;
      guestBtn.textContent = '🎮 Play as Guest';
    }
  };
}

// Password boxes show what you type; the button next to each one hides it.
function setupPasswordToggles() {
  for (const b of $$('.pw-toggle')) {
    const input = document.getElementById(b.dataset.for);
    const set = (visible) => { input.type = visible ? 'text' : 'password'; b.textContent = visible ? '🙈 Hide' : '👁 Show'; };
    set(true);
    b.onclick = () => { set(input.type === 'password'); input.focus(); };
  }
}

// ---------- WebSocket ----------
function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const base = location.pathname.replace(/[^/]*$/, '');
  const ws = new WebSocket(`${proto}://${location.host}${base}ws`);
  state.ws = ws;
  ws.onopen = () => { state.reconnectT = 1000; $('#conn').textContent = '🟢 Online'; };
  ws.onmessage = (ev) => { let m; try { m = JSON.parse(ev.data); } catch { return; } onMessage(m); };
  ws.onclose = () => {
    $('#conn').textContent = '🔴 Reconnecting…';
    if (state.game) { state.game.dispose(); state.game = null; showScreen('menu'); toast('Lost connection to the match.', 'bad'); }
    state.lobby = null; renderLobby();
    if (state.kicked || !state.user) return;
    setTimeout(async () => {
      try { await api('me'); connect(); } catch { logoutLocal('Your session ended. Please log in again.'); }
    }, state.reconnectT);
    state.reconnectT = Math.min(15000, state.reconnectT * 2);
  };
}

export function send(obj) { if (state.ws && state.ws.readyState === 1) state.ws.send(JSON.stringify(obj)); }

function onMessage(m) {
  switch (m.t) {
    case 'hello': break;
    case 'lobby':
      state.lobby = m.lobby;
      if (state.game && state.game.ended) exitGame();
      renderLobby(); renderFriends();
      break;
    case 'invite': showInvite(m); break;
    case 'presence': {
      const f = state.friends.friends.find((x) => x.id === m.userId);
      if (f) { f.online = m.online; f.status = m.status; renderFriends(); }
      break;
    }
    case 'friendsChanged': loadFriends(); if (m.toast) { toast(m.toast); sfx.meow(); } break;
    case 'error': toast(m.msg, 'bad'); break;
    case 'toast': if (state.game) state.game.onMessage(m); else toast(m.msg); break;
    case 'kicked': state.kicked = true; logoutLocal(m.reason); break;
    case 'init': startGame(m); break;
    case 'pong': break;
    default: if (state.game) state.game.onMessage(m);
  }
}

// ---------- Menu ----------
async function enterMenu(user) {
  state.user = user; state.kicked = false;
  showScreen('menu');
  startMusic();
  renderProfile();
  renderBreeds();
  renderLobby();
  await loadFriends();
  if (!state.ws || state.ws.readyState > 1) connect();
  // build the 3D forest in the background so matches start instantly
  setTimeout(() => useMap(MAP_IDS[0]), 300); // warm up the 3D engine while in the menu
}

function renderProfile() {
  const u = state.user;
  $('#me-name').textContent = u.username;
  $('#me-tag').textContent = u.tag;
  $('#me-stats').textContent = `🏆 ${u.stats.wins} wins · 💦 ${u.stats.kills} soaks · 🎮 ${u.stats.matches} matches`;
  const v = $('#me-verified');
  show($('#upgrade-form'), !!u.guest);
  show($('#pw-form'), !u.guest);
  if (u.guest) {
    v.textContent = '👤 Guest account — save it in ⚙️ Account to keep your stats';
    v.className = 'verify guest';
    v.title = 'Guest accounts are removed when you log out.';
  } else if (u.verified) {
    v.textContent = '✅ Verified';
    v.className = 'verify ok';
    v.title = 'Your account is permanent.';
  } else {
    const days = Math.max(1, Math.ceil((u.expiresAt - Date.now()) / 86400_000));
    v.textContent = `⚠️ Not verified — finish 1 match within ${days} day${days === 1 ? '' : 's'} to keep this account`;
    v.className = 'verify warn';
    v.title = 'New accounts that never play a match are deleted after 7 days.';
  }
}

async function refreshMe() { try { state.user = (await api('me')).user; renderProfile(); } catch { /* ignore */ } }

function statBar(label, v) {
  return el('div', { class: 'stat' }, el('span', { text: label }), el('div', { class: 'bar' }, el('div', { class: `fill w${Math.round(Math.min(1, v) * 10)}` })));
}

function renderBreeds() {
  const list = $('#breed-list');
  clear(list);
  for (const id of BREED_IDS) {
    const b = BREEDS[id];
    const btn = el('button', { class: `breed ${state.user.breed === id ? 'active' : ''}`, onclick: () => chooseBreed(id) },
      el('span', { class: 'swatch', dataset: { breed: id } }), el('span', { text: b.name }));
    list.append(btn);
  }
  const b = BREEDS[state.user.breed];
  const info = $('#breed-info');
  clear(info);
  info.append(el('h3', { text: b.name }), el('p', { text: b.desc }), el('p', { class: 'perk', text: `⭐ ${b.perk}` }),
    statBar('Dry meter', b.hp / 125), statBar('Speed', (b.speed - 0.8) / 0.36), statBar('Size', (b.scale - 0.85) / 0.32));
  preview.setBreed(state.user.breed);
}

async function chooseBreed(id) {
  sfx.meow(id); // every breed has its own meow
  const old = state.user.breed;
  state.user.breed = id;
  renderBreeds();
  try { await api('breed', { breed: id }); } catch (e) { state.user.breed = old; renderBreeds(); toast(e.message, 'bad'); }
}

// rotating 3D preview of the chosen cat
const preview = {
  init() {
    const canvas = $('#preview');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.setSize(260, 260, false);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.1, 50);
    this.camera.position.set(0, 1.3, -4.2);
    this.camera.lookAt(0, 0.85, 0);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x88aa66, 1.6));
    const d = new THREE.DirectionalLight(0xffffff, 2); d.position.set(2, 4, -3); this.scene.add(d);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(1.2, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x7ccf4a }));
    this.scene.add(ground);
    this.last = performance.now();
    const loop = () => {
      requestAnimationFrame(loop);
      if (document.hidden || $('#menu').classList.contains('hidden')) return;
      const now = performance.now(), dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
      if (this.cat) { this.cat.rotation.y += dt * 0.8; animateCat(this.cat, dt, false); }
      this.renderer.render(this.scene, this.camera);
    };
    loop();
  },
  setBreed(id) {
    if (!this.scene) this.init();
    if (this.cat) this.scene.remove(this.cat);
    this.cat = makeCat(id);
    this.cat.rotation.y = Math.PI;
    this.cat.userData.gunSocket.add(makeGun('rifle'));
    this.scene.add(this.cat);
  },
};

// ---------- Lobby ----------
function renderLobby() {
  const play = $('#play-panel'), lob = $('#lobby-panel');
  const l = state.lobby;
  show(play, !l); show(lob, !!l);
  if (!l) return;
  clear(lob);
  const isHost = l.hostId === state.user?.id;
  const title = l.isPublic ? 'Quick Play' : 'Private Lobby';
  lob.append(el('h2', { text: title }));
  if (!l.isPublic) {
    lob.append(el('div', { class: 'code-row' }, 'Lobby code: ', el('code', { text: l.code }),
      el('button', { class: 'btn small ghost', text: 'Copy', onclick: () => copy(l.code) })),
    el('p', { class: 'muted', text: 'Invite friends from your friend list, or share the code. Everyone fights everyone (solo)!' }));
  } else {
    lob.append(el('p', { class: 'big', text: l.state === 'waiting' ? `Match starts in ${l.startsIn}s…` : 'Match in progress…' }),
      el('p', { class: 'muted', text: 'Waiting for other players. Bots fill the empty spots.' }));
  }
  // Map choice: the host picks for private lobbies; quick play is always a random map.
  if (!l.isPublic) {
    // Game mode (host picks)
    const modes = el('div', { class: 'maps mode-cards' });
    const curMode = l.mode || 'respawn';
    for (const id of MODE_IDS) {
      const md = MODES[id];
      modes.append(el('button', {
        type: 'button', class: `mapcard mode-${id} ${curMode === id ? 'sel' : ''}`, disabled: !isHost && curMode !== id,
        title: md.desc, onclick: () => { if (isHost && curMode !== id) { sfx.click(); send({ t: 'lobby.mode', mode: id }); } },
      }, el('span', { class: 'mapemoji', text: md.emoji }), el('b', { text: md.name }), el('span', { class: 'muted small', text: md.desc })));
    }
    lob.append(el('h3', { text: isHost ? 'Choose a game mode' : 'Game mode' }), modes);
    const maps = el('div', { class: 'maps' });
    const choices = [...MAP_IDS.map((id) => ({ id, ...MAPS[id] })), { id: 'random', emoji: '🎲', name: 'Random', desc: 'Surprise me!' }];
    for (const mp of choices) {
      maps.append(el('button', {
        type: 'button', class: `mapcard map-${mp.id} ${l.map === mp.id ? 'sel' : ''}`, disabled: !isHost && l.map !== mp.id,
        title: mp.desc, onclick: () => { if (isHost && l.map !== mp.id) { sfx.click(); send({ t: 'lobby.map', map: mp.id }); } },
      }, el('span', { class: 'mapemoji', text: mp.emoji }), el('b', { text: mp.name }), el('span', { class: 'muted small', text: mp.desc })));
    }
    lob.append(el('h3', { text: isHost ? 'Choose a map' : 'Map' }), maps);
    // Weather choice (some maps force their own, e.g. the Haunted House is always night)
    const wx = el('div', { class: 'maps wx-cards' });
    const wchoices = [{ id: 'random', emoji: '🎲', name: 'Random', desc: 'Surprise me!' }, ...WEATHER_IDS.map((id) => ({ id, ...WEATHER[id] }))];
    const cur = l.weather || 'random';
    for (const w of wchoices) {
      wx.append(el('button', {
        type: 'button', class: `mapcard wx-${w.id} ${cur === w.id ? 'sel' : ''}`, disabled: !isHost && cur !== w.id,
        title: w.desc || '', onclick: () => { if (isHost && cur !== w.id) { sfx.click(); send({ t: 'lobby.weather', weather: w.id }); } },
      }, el('span', { class: 'mapemoji', text: w.emoji }), el('b', { text: w.name }), el('span', { class: 'muted small', text: w.desc || '' })));
    }
    lob.append(el('h3', { text: isHost ? 'Choose the weather' : 'Weather' }), wx);
    const forced = MAPS[l.map]?.weathers;
    if (forced) lob.append(el('p', { class: 'muted small', text: `${MAPS[l.map].emoji} ${MAPS[l.map].name} only has: ${forced.map((w) => `${WEATHER[w].emoji} ${WEATHER[w].name}`).join(', ')}.` }));
  } else {
    const lvl = { easy: '😺 Easy', normal: '😼 Normal', hard: '😾 Hard' }[l.difficulty] || l.difficulty;
    lob.append(el('p', { class: 'muted', text: `👑 Mode: Cat King · 🎲 Map: random · 🌦️ Weather: random · 🤖 Bots: ${lvl}` }));
  }
  const slots = el('div', { class: 'slots' });
  for (let i = 0; i < MAX_PLAYERS; i++) {
    const m = l.members[i];
    if (m) {
      const isHostSlot = m.id === l.hostId;
      slots.append(el('div', { class: `pslot ${m.id === state.user.id ? 'me' : ''} ${!l.isPublic && !isHostSlot ? (m.ready ? 'is-ready' : 'not-ready') : ''}` },
        el('span', { class: 'swatch', dataset: { breed: m.breed } }),
        el('b', { text: m.username }), isHostSlot && !l.isPublic ? el('span', { class: 'crown', text: '👑 Host' }) : null,
        el('span', { class: 'muted small', text: BREEDS[m.breed]?.name ?? '' }),
        !l.isPublic && !isHostSlot ? el('span', { class: `rtag ${m.ready ? 'ok' : 'wait'}`, text: m.ready ? '✅ Ready' : '⏳ Not ready' }) : null,
        isHost && !l.isPublic && m.id !== state.user.id ? el('button', {
          class: 'kick', title: `Kick ${m.username} out of the lobby`, text: '🚫 Kick',
          onclick: () => { if (confirm(`Kick ${m.username} out of the lobby? They can only come back if you invite them again.`)) send({ t: 'lobby.kick', userId: m.id }); },
        }) : null));
    } else slots.append(el('div', { class: 'pslot bot' }, el('span', { text: '🤖' }), el('span', { class: 'muted', text: 'Bot will fill this spot' })));
  }
  lob.append(slots);
  const row = el('div', { class: 'row' });
  if (!l.isPublic) {
    const sel = el('select', { disabled: !isHost },
      ...['easy', 'normal', 'hard'].map((d) => el('option', { value: d, selected: l.difficulty === d, text: `Bots: ${d}` })));
    sel.onchange = () => send({ t: 'lobby.difficulty', d: sel.value });
    row.append(sel);
    if (isHost) {
      const waiting = l.notReady || 0;
      const text = l.state !== 'waiting' ? 'Match in progress'
        : waiting ? `⏳ Waiting for ${waiting} ${waiting === 1 ? 'player' : 'players'} to get ready…`
          : `▶ Start match (${l.members.length} + ${MAX_PLAYERS - l.members.length} bots)`;
      row.append(el('button', { class: 'btn big', disabled: l.state !== 'waiting' || waiting > 0, text, onclick: () => { sfx.click(); send({ t: 'lobby.start' }); } }));
    } else if (l.state === 'waiting') {
      const meReady = !!l.members.find((x) => x.id === state.user.id)?.ready;
      row.append(el('button', {
        class: `btn big ${meReady ? 'ghost' : 'ready-btn'}`, text: meReady ? '❌ Not ready' : '✅ I\'m ready!',
        onclick: () => { sfx.click(); send({ t: 'lobby.ready', on: !meReady }); },
      }), el('p', { class: 'muted small', text: meReady ? 'Waiting for the others and the host to start…' : 'Press Ready so the host can start the match.' }));
    } else row.append(el('p', { class: 'muted', text: 'Match in progress…' }));
  }
  row.append(el('button', { class: 'btn ghost', text: 'Leave', onclick: () => send({ t: 'lobby.leave' }) }));
  lob.append(row);
}

function copy(text) {
  navigator.clipboard?.writeText(text).then(() => toast('Copied!'), () => toast(text));
}

function showInvite(m) {
  sfx.meow(1.2);
  const box = $('#invite');
  clear(box);
  box.append(el('div', {}, el('b', { text: m.from }), ' invited you to a match! 🐾'),
    el('div', { class: 'row' },
      el('button', { class: 'btn small', text: 'Join', onclick: () => { send({ t: 'lobby.join', code: m.code }); show(box, false); } }),
      el('button', { class: 'btn small ghost', text: 'Ignore', onclick: () => show(box, false) })));
  show(box, true);
  clearTimeout(showInvite.t);
  showInvite.t = setTimeout(() => show(box, false), 30000);
}

// ---------- Friends ----------
async function loadFriends() {
  try { state.friends = await api('friends'); renderFriends(); } catch { /* offline */ }
}

function renderFriends() {
  const f = state.friends;
  const box = $('#friends-list');
  clear(box);
  if (f.incoming.length) {
    box.append(el('h4', { text: `Friend requests (${f.incoming.length})` }));
    for (const r of f.incoming) {
      box.append(el('div', { class: 'friend req' }, el('div', {}, el('b', { text: r.username }), el('div', { class: 'muted small', text: r.tag })),
        el('div', { class: 'actions' },
          el('button', { class: 'btn small', text: 'Accept', onclick: () => respond(r.id, true) }),
          el('button', { class: 'btn small ghost', text: 'Decline', onclick: () => respond(r.id, false) }))));
    }
  }
  box.append(el('h4', { text: `Friends (${f.friends.length})` }));
  if (!f.friends.length) box.append(el('p', { class: 'muted small', text: 'No friends yet. Share your Player ID so friends can add you!' }));
  const order = { 'in-lobby': 0, online: 1, 'in-game': 2, offline: 3 };
  const canInvite = state.lobby && !state.lobby.isPublic;
  for (const fr of [...f.friends].sort((a, b) => order[a.status] - order[b.status])) {
    const inMyLobby = state.lobby?.members.some((m) => m.id === fr.id);
    box.append(el('div', { class: 'friend' },
      el('span', { class: `dot ${fr.status}` }),
      el('div', { class: 'who' }, el('b', { text: fr.username }), el('div', { class: 'muted small', text: `${fr.status.replace('-', ' ')} · ${fr.tag}` })),
      el('div', { class: 'actions' },
        canInvite && fr.online && !inMyLobby && fr.status !== 'in-game' ? el('button', { class: 'btn small', text: 'Invite', onclick: () => send({ t: 'lobby.invite', userId: fr.id }) }) : null,
        inMyLobby ? el('span', { class: 'small', text: '✅ in lobby' }) : null,
        el('button', { class: 'x', title: 'Remove friend', text: '✕', onclick: () => removeFriend(fr) }))));
  }
  if (f.outgoing.length) {
    box.append(el('h4', { text: 'Sent requests' }));
    for (const r of f.outgoing) {
      box.append(el('div', { class: 'friend' }, el('div', { class: 'who' }, el('b', { text: r.username }), el('div', { class: 'muted small', text: 'pending…' })),
        el('button', { class: 'btn small ghost', text: 'Cancel', onclick: () => respond(r.id, false) })));
    }
  }
}

async function respond(requestId, accept) {
  try { await api('friends/respond', { requestId, accept }); await loadFriends(); } catch (e) { toast(e.message, 'bad'); }
}

async function removeFriend(fr) {
  if (!confirm(`Remove ${fr.username} from your friends?`)) return;
  try { await api('friends/remove', { userId: fr.id }); await loadFriends(); } catch (e) { toast(e.message, 'bad'); }
}

// ---------- Account ----------
function logoutLocal(msg) {
  state.user = null; state.lobby = null;
  if (state.game) { state.game.dispose(); state.game = null; }
  try { state.ws?.close(); } catch { /* ignore */ }
  showScreen('auth');
  if (msg) $('#auth-error').textContent = msg;
}

function setupMenuButtons() {
  // Bot level for Quick Play (remembered on this device).
  const BOT_LEVELS = ['easy', 'normal', 'hard'];
  const getBotLevel = () => { try { const v = localStorage.getItem('cr_botlevel'); return BOT_LEVELS.includes(v) ? v : 'normal'; } catch { return 'normal'; } };
  const showBotLevel = () => { const cur = getBotLevel(); $$('#bot-level button').forEach((b) => b.classList.toggle('active', b.dataset.d === cur)); };
  $$('#bot-level button').forEach((b) => {
    b.onclick = () => {
      sfx.click();
      try { localStorage.setItem('cr_botlevel', b.dataset.d); } catch { /* private mode */ }
      showBotLevel();
    };
  });
  showBotLevel();
  $('#btn-quick').onclick = () => { unlockAudio(); sfx.click(); send({ t: 'lobby.quick', d: getBotLevel() }); };
  $('#btn-create').onclick = () => { unlockAudio(); sfx.click(); send({ t: 'lobby.create' }); };
  $('#join-form').onsubmit = (e) => {
    e.preventDefault(); unlockAudio();
    const code = $('#join-code').value.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) return toast('Lobby codes are 6 letters/numbers.', 'bad');
    send({ t: 'lobby.join', code });
  };
  $('#copy-tag').onclick = () => copy(state.user.tag);
  $('#add-friend').onsubmit = async (e) => {
    e.preventDefault();
    const input = $('#friend-tag');
    try {
      const r = await api('friends/request', { tag: input.value.trim() });
      input.value = '';
      toast(r.accepted ? 'You are now friends! 🐾' : 'Friend request sent!');
      loadFriends();
    } catch (ex) { toast(ex.message, 'bad'); }
  };
  $('#btn-account').onclick = () => show($('#account'), true);
  $('#account-close').onclick = () => show($('#account'), false);
  $('#upgrade-form').onsubmit = async (e) => {
    e.preventDefault();
    const name = $('#up-user'), pw = $('#up-pass'), msg = $('#up-msg');
    const issues = passwordIssues(pw.value, name.value);
    if (issues.length) { msg.textContent = `Password needs: ${issues.join(', ')}`; return; }
    try {
      const r = await api('upgrade', { username: name.value.trim(), password: pw.value });
      pw.value = '';
      state.user = r.user; renderProfile();
      msg.textContent = '';
      toast(`✅ Saved! You can now log in as ${r.user.username}.`);
    } catch (ex) { msg.textContent = ex.message; }
  };
  $('#btn-logout').onclick = async () => {
    if (state.user?.guest && !confirm('You are a guest. If you log out, this guest account and its stats are gone for good. Log out anyway?')) return;
    try { await api('logout', {}); } catch { /* ignore */ } state.kicked = true; logoutLocal(); };
  $('#btn-logout-all').onclick = async () => {
    if (!confirm('Log out on every device?')) return;
    try { await api('logout-all', {}); } catch { /* ignore */ }
    state.kicked = true; logoutLocal('Logged out on all devices.');
  };
  $('#pw-form').onsubmit = async (e) => {
    e.preventDefault();
    const cur = $('#pw-cur'), nw = $('#pw-new'), msg = $('#pw-msg');
    const issues = passwordIssues(nw.value, state.user.username);
    if (issues.length) { msg.textContent = `New password needs: ${issues.join(', ')}`; return; }
    try { await api('password', { current: cur.value, next: nw.value }); cur.value = ''; nw.value = ''; msg.textContent = '✅ Password changed. Other devices were logged out.'; } catch (ex) { msg.textContent = ex.message; }
  };
  for (const b of $$('#controls-mode button')) b.onclick = () => { sfx.click(); setControlSetting(b.dataset.mode); renderControls(); };
  renderControls();
  $('#btn-settings').onclick = () => {
    sfx.click();
    const body = clear($('#settings-body'));
    body.append(buildSettings({ touch: detectTouchDevice() ? 'both' : false }));
    show($('#settings'), true);
  };
  $('#settings-close').onclick = () => show($('#settings'), false);
}

function renderControls() {
  const setting = getControlSetting();
  for (const b of $$('#controls-mode button')) b.classList.toggle('active', b.dataset.mode === setting);
  const detected = detectTouchDevice() ? 'phone/tablet (touch)' : 'computer (keyboard & mouse)';
  const mode = getControlMode();
  $('#controls-hint').textContent = setting === 'auto'
    ? `Detected a ${detected}, so you'll get ${mode === 'mobile' ? 'touch controls 📱' : 'keyboard & mouse controls 🖱️'}.`
    : mode === 'mobile' ? 'On-screen joystick and buttons will be shown in matches.' : 'Keyboard & mouse controls will be used in matches.';
  applyBodyClass();
}

// ---------- Game ----------
function ensureCtx() {
  const quality = settings.quality; // 'high' or 'low' (🎛️ Settings → Graphics)
  if (state.ctx && state.ctx.quality === quality) return state.ctx;
  if (state.ctx) { // graphics setting changed: rebuild the 3D engine
    state.ctx.env?.dispose();
    state.ctx.renderer.dispose();
    state.ctx.renderer.domElement.remove();
    removeEventListener('resize', state.ctx.onResize);
    state.ctx = null;
  }
  const low = quality === 'low';
  const renderer = new THREE.WebGLRenderer({ antialias: !low, powerPreference: low ? 'low-power' : 'high-performance' });
  const lowPower = detectTouchDevice() || low;
  renderer.setPixelRatio(low ? Math.min(1, devicePixelRatio) * (Math.min(innerWidth, innerHeight) < 500 ? 0.8 : 1) : Math.min(lowPower ? 1.25 : 1.5, devicePixelRatio));
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = !low;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.id = 'view';
  $('#game').prepend(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.08, 600);
  scene.add(camera);
  const onResize = () => {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  };
  addEventListener('resize', onResize);
  state.ctx = { renderer, scene, camera, env: null, minimapImg: null, lowPower, quality, onResize };
  return state.ctx;
}

// Builds (or swaps to) the scenery for one map. Only one map is kept in memory.
function useMap(mapId) {
  const ctx = ensureCtx();
  const id = Object.hasOwn(MAPS, mapId) ? mapId : MAP_IDS[0];
  if (ctx.env && ctx.env.mapId === id) return ctx;
  if (ctx.env) ctx.env.dispose();
  const W = getWorld(id);
  ctx.env = buildWorld(ctx.scene, W, { low: ctx.quality === 'low' });
  if (ctx.lowPower) ctx.env.sun.shadow.mapSize.set(1024, 1024);
  ctx.minimapImg = renderMinimap(W, 320);
  ctx.world = W;
  return ctx;
}

function startGame(init) {
  stopMusic();
  const ctx = useMap(init.map);
  if (state.game) state.game.dispose();
  applyBodyClass();
  showScreen('game');
  state.game = new Game(ctx, init, send, () => exitGame());
}

function exitGame() {
  if (state.game) { state.game.dispose(); state.game = null; }
  show($('#hud'), false);
  showScreen('menu');
  startMusic();
  renderLobby(); loadFriends(); refreshMe();
}

// ---------- boot ----------
async function boot() {
  addEventListener('pointerdown', () => unlockAudio(), { capture: true });
  addEventListener('keydown', () => unlockAudio(), { capture: true });
  setupAuth();
  setupPasswordToggles();
  setupMenuButtons();
  setInterval(() => send({ t: 'ping', n: Date.now() }), 20000);
  let r;
  try { r = await api('session'); } catch { r = null; }
  if (r && 'user' in r) { if (r.user) enterMenu(r.user); else showScreen('auth'); return; }
  // No game server answered (for example on GitHub Pages, which only hosts static files).
  showScreen('auth');
  show($('#no-server'), true);
  $('#auth-submit').disabled = true;
}
boot();
