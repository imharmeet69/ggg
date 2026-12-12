import {
  BREEDS, BREED_IDS, WEAPONS, WEAPON_IDS, ITEMS, TREAT_IDS, PLAYER, MAX_PLAYERS,
  MODES, KOTH, zonePlan, BOT_NAMES, BOT_DIFFICULTY, LIVES, respawnDelay, SPAWN_SHIELD, MATCH_TIME,
  WEATHER_IDS, RAIN_REFILL_EVERY, HIDE, TRAPS, TRAP_RESPAWN, TRAP_RADIUS,
} from './config.js';
import { getWorld, mulberry32, MAPS, MAP_IDS, WATER_LEVEL } from './world.js';
import { q } from './db.js';
import { botUpdate, initBot, recordPositions } from './bot.js';

const TICK = 1 / 30;
const GRACE = 6; // seconds before shooting is allowed
const r2 = (n) => Math.round(n * 100) / 100;
const fin = (n) => typeof n === 'number' && Number.isFinite(n);

export class Match {
  constructor({ humans, difficulty, map, weather, mode, onEnd }) {
    this.mode = Object.hasOwn(MODES, mode) ? mode : 'respawn';
    this.lives = MODES[this.mode].lives;
    this.mapId = Object.hasOwn(MAPS, map) ? map : MAP_IDS[Math.floor(Math.random() * MAP_IDS.length)];
    this.W = getWorld(this.mapId);
    this.zonePlan = zonePlan(this.W.MAP_HALF);
    this.onEnd = onEnd;
    this.difficulty = BOT_DIFFICULTY[difficulty] ? difficulty : 'normal';
    this.diff = { ...BOT_DIFFICULTY[this.difficulty] };
    // Weather: the host's choice if this map allows it, otherwise random (sunny most often).
    const allowed = this.W.def.weathers || WEATHER_IDS;
    if (allowed.includes(weather)) this.weather = weather;
    else {
      const pool = allowed.flatMap((w) => (w === 'clear' ? [w, w, w] : [w]));
      this.weather = pool[Math.floor(Math.random() * pool.length)];
    }
    if (this.weather === 'fog') this.diff.sight = Math.min(this.diff.sight, 30);
    if (this.weather === 'night') this.diff.sight *= 0.7;
    this.rainT = 0;
    this.players = new Map();
    this.projectiles = [];
    this.loot = new Map();
    this.nextLootId = 1;
    this.time = 0;
    this.ended = false;
    this.order = []; // eliminated ids, first out first
    this.lootAdds = []; this.lootDels = [];
    this.rnd = mulberry32((Math.random() * 2 ** 31) | 0);

    const spawns = this.pickSpawns(MAX_PLAYERS);
    let id = 1;
    for (const c of humans) this.addPlayer(id++, c.user.username, c.user.breed, false, c, spawns.pop());
    const names = [...BOT_NAMES].sort(() => this.rnd() - 0.5);
    while (this.players.size < MAX_PLAYERS) {
      const breed = BREED_IDS[Math.floor(this.rnd() * BREED_IDS.length)];
      this.addPlayer(id++, `${names.pop()} 🤖`, breed, true, null, spawns.pop());
    }
    this.spawnLoot();
    // Cardboard boxes (cats can climb in and carry them around)
    this.boxes = new Map();
    this.W.BOXES.forEach((b, i) => this.boxes.set(i + 1, { id: i + 1, x: r2(b.x), z: r2(b.z), rot: r2(b.rot), occ: 0 }));
    this.boxChanges = [];
    // Cat traps
    this.traps = new Map(); this.nextTrapId = 1; this.trapAdds = []; this.trapDels = []; this.trapQueue = [];
    for (const kind of Object.keys(TRAPS)) for (let i = 0; i < TRAPS[kind].count; i++) this.placeTrap(kind, true);
    const R0 = this.zonePlan.start;
    this.zone = { cx: 0, cz: 0, r: R0, fcx: 0, fcz: 0, fr: R0, tcx: 0, tcz: 0, tr: R0, phase: -1, stage: 'wait', t0: GRACE, dps: 0.5 };
    this.nextZonePhase();
    this.hill = null;
    if (this.mode === 'koth') { this.zone.r = this.zone.tr = this.zone.fr = this.W.MAP_HALF * 2; this.moveHill(true); }
  }

  addPlayer(id, name, breed, isBot, client, spawn) {
    const b = BREEDS[breed] || BREEDS.tabby;
    const p = {
      id, name, breed, isBot, client, userId: client?.user.id ?? null,
      x: spawn[0], y: this.W.groundY(spawn[0], spawn[1]), z: spawn[1], yaw: this.rnd() * Math.PI * 2, pitch: 0,
      hp: b.hp, maxHp: b.hp, alive: true, connected: !!client,
      slots: [this.starterGun(), null], slot: 0,
      reserve: PLAYER.startReserve, maxReserve: Math.round(PLAYER.maxReserve * b.reserveMul),
      treats: { fish: 1, tuna: 0, catnip: 0 },
      using: null, reloading: null, lastFire: -10, boostUntil: 0,
      kills: 0, deaths: 0, lives: this.lives, pts: 0, respawnAt: 0, shieldUntil: 0, outAt: 0,
      place: 0, moveBudget: 3, moving: false, sprint: false,
      dirty: true, lastHurtBy: null,
      lastShot: -10, revealUntil: 0, hidden: false, box: 0, slowUntil: 0, slipUntil: 0,
    };
    if (isBot) initBot(p, this);
    this.players.set(id, p);
    return p;
  }

  /** The gun every cat starts (and respawns) with. */
  starterGun() { const t = this.mode === 'sniper' ? 'sniper' : 'pistol'; return { type: t, tank: WEAPONS[t].tank }; }

  // ---------- King of the Hill ----------
  /** Moves the hill to a random place (a POI most of the time) away from water. */
  moveHill(silent = false) {
    const W = this.W, prev = this.hill;
    for (let i = 0; i < 60; i++) {
      let x, z;
      if (i < 30 && W.POIS.length) { const p = W.POIS[Math.floor(this.rnd() * W.POIS.length)]; x = p.x; z = p.z; }
      else { x = (this.rnd() * 2 - 1) * (W.PLAY_HALF - 25); z = (this.rnd() * 2 - 1) * (W.PLAY_HALF - 25); }
      if (W.waterDistAt(x, z) < KOTH.radius * 0.5) continue;
      if (prev && Math.hypot(prev.x - x, prev.z - z) < 40) continue;
      this.hill = { x: r2(x), z: r2(z), r: KOTH.radius, until: this.time + KOTH.moveEvery, holder: 0, contested: false };
      if (!silent) this.broadcast({ t: 'hill', x: this.hill.x, z: this.hill.z, r: this.hill.r });
      return;
    }
    if (prev) prev.until = this.time + KOTH.moveEvery;
  }
  updateHill(dt) {
    if (this.time >= this.hill.until) this.moveHill();
    const h = this.hill, inside = [];
    for (const p of this.players.values()) if (p.alive && Math.hypot(p.x - h.x, p.z - h.z) < h.r && Math.abs(p.y - this.W.groundY(h.x, h.z)) < 6) inside.push(p);
    h.contested = inside.length > 1;
    h.holder = inside.length === 1 ? inside[0].id : 0;
    if (inside.length === 1 && this.time > GRACE) {
      const p = inside[0];
      const before = Math.floor(p.pts);
      p.pts += dt;
      if (Math.floor(p.pts) !== before) p.dirty = true;
      if (p.pts >= KOTH.target) this.finish();
    }
  }

  pickSpawns(n) {
    const out = [];
    for (let tries = 0; out.length < n && tries < 5000; tries++) {
      const H = this.W.PLAY_HALF - 8;
      const x = (this.rnd() * 2 - 1) * H, z = (this.rnd() * 2 - 1) * H;
      if (this.W.waterDistAt(x, z) < 3) continue;
      if (this.W.obstaclesNear(x, z, 2).some((o) => Math.hypot(o.x - x, o.z - z) < o.r + 1.5)) continue;
      const minD = tries < 3000 ? 38 : 18;
      if (out.some(([a, b]) => Math.hypot(a - x, b - z) < minD)) continue;
      out.push([x, z]);
    }
    while (out.length < n) out.push([(this.rnd() - 0.5) * 100, (this.rnd() - 0.5) * 100]);
    return out;
  }

  randomLootType() {
    const r = this.rnd();
    if (r < 0.27) return { kind: 'item', type: 'bottle' };
    if (r < 0.45) return { kind: 'item', type: 'fish' };
    if (r < 0.57) return { kind: 'item', type: 'tuna' };
    if (r < 0.63) return { kind: 'item', type: 'catnip' };
    if (this.mode === 'sniper') return { kind: 'weapon', type: 'sniper' };
    const w = this.rnd();
    const type = w < 0.25 ? 'pistol' : w < 0.52 ? 'rifle' : w < 0.76 ? 'shotgun' : w < 0.89 ? 'sniper' : 'balloon';
    return { kind: 'weapon', type };
  }

  makeLoot(x, z, spec) {
    const l = { id: this.nextLootId++, x: r2(x), z: r2(z), y: r2(this.W.groundY(x, z)), ...spec };
    if (l.kind === 'weapon' && l.tank == null) l.tank = WEAPONS[l.type].tank;
    if (l.type === 'bottle' && l.water == null) l.water = ITEMS.bottle.water;
    this.loot.set(l.id, l);
    return l;
  }

  spawnLoot() {
    const okSpot = (x, z) => this.W.waterDistAt(x, z) > 1 && !this.W.obstaclesNear(x, z, 1).some((o) => Math.hypot(o.x - x, o.z - z) < o.r + 0.6);
    for (const p of this.W.POIS) {
      const n = 7 + Math.floor(this.rnd() * 5);
      for (let i = 0; i < n; i++) {
        const a = this.rnd() * Math.PI * 2, d = this.rnd() * p.r;
        const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
        if (okSpot(x, z)) this.makeLoot(x, z, this.randomLootType());
      }
    }
    // Sheds always contain something good.
    for (const s of this.W.SHEDS) this.makeLoot(s.x, s.z, { kind: 'weapon', type: this.mode === 'sniper' ? 'sniper' : this.rnd() < 0.5 ? 'rifle' : this.rnd() < 0.6 ? 'shotgun' : 'sniper' });
    for (let i = 0; i < 60; i++) {
      const x = (this.rnd() * 2 - 1) * (this.W.PLAY_HALF - 4), z = (this.rnd() * 2 - 1) * (this.W.PLAY_HALF - 4);
      if (okSpot(x, z)) this.makeLoot(x, z, this.randomLootType());
    }
    // Bottles near rivers.
    for (let i = 0; i < this.W.RIVER_POINTS.length; i += 4) {
      const [rx, rz] = this.W.RIVER_POINTS[i];
      const x = rx + (this.rnd() - 0.5) * 20, z = rz + (this.rnd() - 0.5) * 20;
      if (okSpot(x, z)) this.makeLoot(x, z, { kind: 'item', type: 'bottle' });
    }
  }

  // ---------- cat traps ----------
  trapSpot() {
    for (let i = 0; i < 60; i++) {
      const H = this.W.PLAY_HALF - 6;
      const x = (this.rnd() * 2 - 1) * H, z = (this.rnd() * 2 - 1) * H;
      if (this.W.waterDistAt(x, z) < 1.5) continue;
      if (this.W.obstaclesNear(x, z, 1.5).some((o) => Math.hypot(o.x - x, o.z - z) < o.r + 1)) continue;
      let ok = true;
      for (const p of this.players.values()) if (Math.hypot(p.x - x, p.z - z) < 10) { ok = false; break; }
      for (const t of this.traps.values()) if (Math.hypot(t.x - x, t.z - z) < 8) { ok = false; break; }
      if (ok) return [x, z];
    }
    return null;
  }
  placeTrap(kind, initial = false) {
    const at = this.trapSpot();
    if (!at) { if (!initial) this.trapQueue.push({ kind, at: this.time + 5 }); return; } // try again soon
    const t = { id: this.nextTrapId++, kind, x: r2(at[0]), z: r2(at[1]), y: r2(this.W.groundY(at[0], at[1])) };
    this.traps.set(t.id, t);
    if (!initial) this.trapAdds.push(t);
  }
  checkTraps(p) {
    if (p.box || p.y > this.W.groundY(p.x, p.z) + 0.6) return; // in a box, or jumping/perched
    for (const t of this.traps.values()) {
      if (Math.abs(t.x - p.x) > TRAP_RADIUS || Math.abs(t.z - p.z) > TRAP_RADIUS) continue;
      if (Math.hypot(t.x - p.x, t.z - p.z) > TRAP_RADIUS) continue;
      this.traps.delete(t.id); this.trapDels.push(t.id);
      this.trapQueue.push({ kind: t.kind, at: this.time + TRAP_RESPAWN });
      if (t.kind === 'yarn') p.slowUntil = this.time + TRAPS.yarn.time;
      else { p.slipUntil = this.time + TRAPS.hair.time; p.moveBudget += TRAPS.hair.slipSpeed * TRAPS.hair.time + 1; }
      this.broadcast({ t: 'trapped', id: p.id, kind: t.kind, x: t.x, z: t.z });
      return;
    }
  }

  // ---------- hiding spots ----------
  /** Hidden in a bush (after not shooting for a moment) or sitting up in a tree. */
  isHidden(p) {
    if (!p.alive || p.revealUntil > this.time) return false;
    if (p.box) return true;
    const g = this.W.groundY(p.x, p.z);
    if (p.y > g + 2.2 && this.W.treeAt(p.x, p.z, HIDE.treeReach + 0.6)) return true;
    return this.time - p.lastShot > HIDE.bushQuiet && p.y < g + 1.2 && !!this.W.bushAt(p.x, p.z);
  }
  reveal(p) { p.revealUntil = this.time + HIDE.revealTime; if (p.box) this.leaveBox(p); }
  toggleBox(p) {
    if (!p.alive) return;
    if (p.box) return this.leaveBox(p);
    let best = null, bd = HIDE.boxReach;
    for (const b of this.boxes.values()) {
      if (b.occ) continue;
      const d = Math.hypot(b.x - p.x, b.z - p.z);
      if (d < bd) { bd = d; best = b; }
    }
    if (!best) return;
    best.occ = p.id; p.box = best.id; p.reloading = null; p.using = null; p.dirty = true;
    this.boxChanges.push({ ...best });
  }
  leaveBox(p) {
    const b = this.boxes.get(p.box);
    p.box = 0; p.dirty = true;
    if (!b) return;
    b.occ = 0; b.x = r2(p.x); b.z = r2(p.z); b.rot = r2(p.yaw);
    this.boxChanges.push({ ...b });
  }

  // ---------- lifecycle ----------
  start() {
    const players = [...this.players.values()].map((p) => ({ id: p.id, name: p.name, breed: p.breed, isBot: p.isBot }));
    for (const p of this.players.values()) {
      if (!p.client) continue;
      p.client.send({
        t: 'init', you: p.id, players, difficulty: this.difficulty, map: this.mapId,
        loot: [...this.loot.values()], grace: GRACE, lives: this.lives, mode: this.mode, hill: this.hill || null, kothTarget: KOTH.target, matchTime: MATCH_TIME,
        weather: this.weather, boxes: [...this.boxes.values()], traps: [...this.traps.values()],
        spawn: [p.x, p.y, p.z, p.yaw],
      });
    }
    this.last = performance.now();
    this.acc = 0;
    this.tickN = 0;
    this.timer = setInterval(() => this.loop(), 1000 / 60);
  }

  loop() {
    const now = performance.now();
    this.acc += Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    while (this.acc >= TICK) { this.acc -= TICK; this.tick(TICK); }
  }

  stop() { clearInterval(this.timer); }

  send(p, msg) { if (p.client && p.connected) p.client.send(msg); }
  broadcast(msg, exceptId) {
    const s = JSON.stringify(msg);
    for (const p of this.players.values()) {
      if (p.client && p.connected && p.id !== exceptId && p.client.ws.readyState === 1) p.client.ws.send(s);
    }
  }

  leave(client) {
    for (const p of this.players.values()) {
      if (p.client === client) {
        p.connected = false;
        p.client = null;
        if (!this.ended) this.saveStats(p, false); // counts as a played match
        if (p.lives > 0 && !this.ended) { // a bot takes over the cat
          p.isBot = true;
          p.name = `${p.name} 🤖`;
          initBot(p, this);
          this.broadcast({ t: 'rename', id: p.id, name: p.name });
        }
      }
    }
    if (![...this.players.values()].some((p) => p.connected) && !this.ended) {
      this.ended = true; this.stop(); this.onEnd();
    }
  }

  // ---------- helpers ----------
  maxSpeed(p) {
    const b = BREEDS[p.breed];
    return PLAYER.baseSpeed * b.speed * PLAYER.sprintMul * (p.boostUntil > this.time ? ITEMS.catnip.boostMul : 1)
      * (p.box ? HIDE.boxSpeed : 1) * (p.slowUntil > this.time ? TRAPS.yarn.slowMul : 1);
  }
  weapon(p) { return p.slots[p.slot]; }
  aliveCount() { let n = 0; for (const p of this.players.values()) if (p.alive) n++; return n; }
  /** Cats that still have lives (alive now or waiting to respawn). */
  inGameCount() { let n = 0; for (const p of this.players.values()) if (p.lives > 0) n++; return n; }

  /** Ranking: most soaks, then fewest deaths, then most lives left, then who stayed in longest. */
  ranking() {
    const all = [...this.players.values()];
    if (this.mode === 'koth') return all.sort((a, b) => b.pts - a.pts || b.kills - a.kills || a.deaths - b.deaths || a.id - b.id);
    if (this.mode === 'lastcat') { // still in the game first, then whoever lasted longest
      return all.sort((a, b) => (b.lives > 0) - (a.lives > 0) || (b.outAt || Infinity) - (a.outAt || Infinity) || b.kills - a.kills || a.id - b.id);
    }
    return all.sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || b.lives - a.lives
      || (b.outAt || Infinity) - (a.outAt || Infinity) || a.id - b.id);
  }

  /** A spot inside the storm circle, as far as possible from other cats. */
  respawnSpot() {
    const z = this.zone;
    const R = Math.max(4, Math.min(z.r * 0.85, this.W.PLAY_HALF - 8));
    let best = null, bestD = -1;
    for (let i = 0; i < 40; i++) {
      const a = this.rnd() * Math.PI * 2, d = Math.sqrt(this.rnd()) * R;
      const x = Math.max(-this.W.PLAY_HALF + 6, Math.min(this.W.PLAY_HALF - 6, z.cx + Math.cos(a) * d));
      const zz = Math.max(-this.W.PLAY_HALF + 6, Math.min(this.W.PLAY_HALF - 6, z.cz + Math.sin(a) * d));
      if (this.W.waterDistAt(x, zz) < 2) continue;
      if (this.W.obstaclesNear(x, zz, 2).some((o) => Math.hypot(o.x - x, o.z - zz) < o.r + 1.5)) continue;
      let near = Infinity;
      for (const q of this.players.values()) if (q.alive) near = Math.min(near, Math.hypot(q.x - x, q.z - zz));
      if (near > bestD) { bestD = near; best = [x, zz]; }
      if (near > 45) break;
    }
    return best || [z.cx, z.cz];
  }

  respawn(p) {
    const [x, z] = this.respawnSpot();
    p.x = x; p.z = z; p.y = this.W.groundY(x, z);
    p.yaw = Math.atan2(x - this.zone.cx, z - this.zone.cz); // face the middle of the circle
    p.pitch = 0;
    p.hp = p.maxHp; p.alive = true; p.dirty = true;
    p.slots = [this.starterGun(), null]; p.slot = 0;
    p.reserve = PLAYER.startReserve; p.treats = { fish: 1, tuna: 0, catnip: 0 };
    p.using = null; p.reloading = null; p.boostUntil = 0; p.zoneAcc = 0;
    p.moveBudget = 3; p.lastHurtBy = null;
    p.slowUntil = 0; p.slipUntil = 0; p.box = 0; p.revealUntil = 0;
    p.shieldUntil = this.time + SPAWN_SHIELD;
    if (p.isBot) initBot(p, this);
    this.send(p, { t: 'respawn', x: r2(p.x), y: r2(p.y), z: r2(p.z), yaw: r2(p.yaw), lives: p.lives, shield: SPAWN_SHIELD });
  }

  // ---------- client messages ----------
  handle(c, m) {
    let p = null;
    for (const pl of this.players.values()) if (pl.client === c) p = pl;
    if (!p || this.ended) return;
    switch (m.t) {
      case 'in': return this.onInput(p, m);
      case 'fire': return this.onFire(p, m);
      case 'reload': return this.startReload(p);
      case 'slot': if ((m.i === 0 || m.i === 1) && p.alive) { p.slot = m.i; p.reloading = null; p.using = null; p.dirty = true; } return;
      case 'pick': return this.onPick(p, Number(m.id));
      case 'box': return this.toggleBox(p);
      case 'use': return this.startUse(p, m.item);
      case 'drop': return this.onDrop(p);
      default: return;
    }
  }

  onInput(p, m) {
    if (!p.alive) return;
    const { x, y, z, yaw, pitch } = m;
    if (!fin(x) || !fin(y) || !fin(z) || !fin(yaw) || !fin(pitch)) return;
    p.yaw = yaw % (Math.PI * 2);
    p.pitch = Math.max(-1.5, Math.min(1.5, pitch));
    p.sprint = !!m.sp; p.moving = !!m.mv;
    let dx = x - p.x, dz = z - p.z;
    const dist = Math.hypot(dx, dz);
    let corrected = false;
    if (dist > p.moveBudget) {
      const s = p.moveBudget / dist; dx *= s; dz *= s; corrected = true;
    }
    p.moveBudget = Math.max(0, p.moveBudget - Math.hypot(dx, dz));
    const pos = { x: p.x + dx, y, z: p.z + dz };
    this.W.resolveCollision(pos, PLAYER.radius * BREEDS[p.breed].scale * 0.8);
    const g = this.W.groundY(pos.x, pos.z);
    if (pos.y < g - 0.25) { pos.y = g; }
    if (pos.y > g + 6) { pos.y = g + 6; corrected = true; }
    if (Math.abs(pos.x - x) > 0.6 || Math.abs(pos.z - z) > 0.6) corrected = true;
    p.x = pos.x; p.y = pos.y; p.z = pos.z;
    if (corrected) this.send(p, { t: 'corr', x: r2(p.x), y: r2(p.y), z: r2(p.z) });
  }

  onFire(p, m) {
    if (!p.alive || this.time < GRACE) return;
    if (!fin(m.yaw) || !fin(m.pitch)) return;
    const w = this.weapon(p);
    if (!w || p.reloading || w.tank <= 0) return;
    if (p.box) { this.leaveBox(p); } // shooting pops you out of your box
    p.lastShot = this.time; p.revealUntil = this.time + HIDE.revealTime;
    const def = WEAPONS[w.type];
    if (this.time - p.lastFire < def.interval * 0.85) return;
    p.yaw = m.yaw; p.pitch = Math.max(-1.5, Math.min(1.5, m.pitch));
    this.fire(p);
  }

  fire(p, spreadExtra = 0) {
    const w = this.weapon(p);
    p.shieldUntil = 0; // shooting ends the spawn shield
    const def = WEAPONS[w.type];
    p.lastFire = this.time;
    p.using = null;
    w.tank--;
    p.dirty = true;
    const scale = BREEDS[p.breed].scale;
    const cp = Math.cos(p.pitch);
    const fx = -Math.sin(p.yaw) * cp, fy = Math.sin(p.pitch), fz = -Math.cos(p.yaw) * cp;
    const ox = p.x + fx * 0.5, oy = p.y + PLAYER.eyeHeight * scale - 0.12 + fy * 0.5, oz = p.z + fz * 0.5;
    const dirs = [];
    for (let i = 0; i < def.pellets; i++) {
      const s = def.spread + spreadExtra;
      let dx = fx + (this.rnd() - 0.5) * 2 * s, dy = fy + (this.rnd() - 0.5) * 2 * s, dz = fz + (this.rnd() - 0.5) * 2 * s;
      const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
      dirs.push([r2(dx * 1000) / 1000, r2(dy * 1000) / 1000, r2(dz * 1000) / 1000]);
      this.projectiles.push({
        owner: p.id, type: w.type, x: ox, y: oy, z: oz,
        vx: dx * def.speed, vy: dy * def.speed, vz: dz * def.speed, life: def.life,
      });
    }
    this.broadcast({ t: 'shot', o: p.id, w: w.type, p: [r2(ox), r2(oy), r2(oz)], d: dirs }, p.id);
  }

  startReload(p) {
    const w = this.weapon(p);
    if (!p.alive || !w || p.reloading) return;
    const def = WEAPONS[w.type];
    if (w.tank >= def.tank) return;
    const river = this.W.inWater(p.x, p.z);
    if (!river && p.reserve < def.cost) { this.send(p, { t: 'toast', msg: 'No water! Find a river or water bottle 💧' }); return; }
    p.using = null;
    const time = def.reload * BREEDS[p.breed].reloadMul * (river ? 0.6 : 1);
    p.reloading = { t: 0, total: time, river };
    p.dirty = true;
  }

  finishReload(p) {
    const w = this.weapon(p);
    p.reloading = null; p.dirty = true;
    if (!w) return;
    const def = WEAPONS[w.type];
    if (this.W.inWater(p.x, p.z)) { w.tank = def.tank; return; }
    const need = def.tank - w.tank;
    const shots = Math.min(need, Math.floor(p.reserve / def.cost));
    w.tank += shots;
    p.reserve -= shots * def.cost;
  }

  startUse(p, item) {
    if (!p.alive || !TREAT_IDS.includes(item) || p.using || (p.treats[item] || 0) <= 0) return;
    if (p.hp >= p.maxHp && item !== 'catnip') { this.send(p, { t: 'toast', msg: 'You are already totally dry!' }); return; }
    p.reloading = null;
    p.using = { item, t: 0, total: ITEMS[item].time };
    p.dirty = true;
  }

  finishUse(p) {
    const it = ITEMS[p.using.item];
    p.treats[p.using.item]--;
    p.hp = Math.min(p.maxHp, p.hp + it.heal * BREEDS[p.breed].healMul);
    if (it.boost) p.boostUntil = this.time + it.boost;
    p.using = null; p.dirty = true;
  }

  onPick(p, id) {
    const l = this.loot.get(id);
    if (!p.alive || !l || l.kind !== 'weapon') return;
    if (Math.hypot(l.x - p.x, l.z - p.z) > 3.2) return;
    this.removeLoot(id);
    const taken = { type: l.type, tank: l.tank };
    let idx = p.slots[p.slot] == null ? p.slot : p.slots.findIndex((s) => s == null);
    if (idx < 0) {
      idx = p.slot;
      const old = p.slots[idx];
      this.addLoot(this.makeLoot(p.x, p.z, { kind: 'weapon', type: old.type, tank: old.tank }));
    }
    p.slots[idx] = taken;
    p.slot = idx;
    p.reloading = null;
    p.dirty = true;
  }

  onDrop(p) {
    const w = this.weapon(p);
    if (!p.alive || !w) return;
    p.slots[p.slot] = null; p.reloading = null; p.dirty = true;
    const a = p.yaw;
    this.addLoot(this.makeLoot(p.x - Math.sin(a) * 1.5, p.z - Math.cos(a) * 1.5, { kind: 'weapon', type: w.type, tank: w.tank }));
  }

  addLoot(l) { this.lootAdds.push(l); }
  removeLoot(id) { this.loot.delete(id); this.lootDels.push(id); }

  autoPickup(p) {
    for (const l of this.loot.values()) {
      if (l.kind !== 'item') continue;
      if (Math.abs(l.x - p.x) > 1.7 || Math.abs(l.z - p.z) > 1.7) continue;
      if (Math.hypot(l.x - p.x, l.z - p.z) > 1.7) continue;
      if (l.type === 'bottle') {
        if (p.reserve >= p.maxReserve) continue;
        p.reserve = Math.min(p.maxReserve, p.reserve + l.water);
      } else {
        if (p.treats[l.type] >= ITEMS[l.type].max) continue;
        p.treats[l.type]++;
      }
      this.removeLoot(l.id);
      p.dirty = true;
      this.send(p, { t: 'pickup', type: l.type });
    }
  }

  // ---------- damage ----------
  damage(victim, amount, attacker, weapon, head = false, at = null) {
    if (!victim.alive || this.ended) return;
    if (victim.shieldUntil > this.time) return; // just respawned
    // Bots go easier on each other so human players still have cats to find.
    if (attacker && attacker.isBot && victim.isBot) amount *= 0.5;
    victim.hp -= amount;
    victim.dirty = true;
    victim.using = null;
    this.reveal(victim); // getting soaked shows where you are
    if (attacker) {
      victim.lastHurtBy = attacker.id;
      this.send(attacker, { t: 'hit', v: victim.id, d: Math.round(amount), h: head, k: victim.hp <= 0, p: at });
      this.send(victim, { t: 'hurt', x: r2(attacker.x), z: r2(attacker.z), d: Math.round(amount) });
      if (victim.isBot && victim.bot) victim.bot.threat = attacker.id;
    } else {
      this.send(victim, { t: 'hurt', zone: true, d: Math.round(amount) });
    }
    if (victim.hp <= 0) this.eliminate(victim, attacker, weapon);
  }

  eliminate(v, killer, weapon) {
    if (v.box) this.leaveBox(v); // the box stays where the cat got soaked
    v.alive = false; v.hp = 0; v.dirty = true; v.hidden = false;
    v.using = null; v.reloading = null;
    v.deaths++; v.lives--;
    if (killer && killer !== v) killer.kills++, killer.dirty = true;
    // drop loot
    const drop = (spec, i) => {
      const a = (i / 6) * Math.PI * 2;
      this.addLoot(this.makeLoot(v.x + Math.cos(a) * 1.2, v.z + Math.sin(a) * 1.2, spec));
    };
    let i = 0;
    for (const s of v.slots) if (s) drop({ kind: 'weapon', type: s.type, tank: s.tank }, i++);
    for (const t of TREAT_IDS) for (let k = 0; k < v.treats[t]; k++) drop({ kind: 'item', type: t }, i++);
    if (v.reserve >= 10) drop({ kind: 'item', type: 'bottle', water: Math.min(60, Math.round(v.reserve)) }, i++);
    v.slots = [null, null];
    const final = v.lives <= 0;
    if (final) { v.outAt = this.time; this.order.push(v.id); } else v.respawnAt = this.time + respawnDelay(v.deaths);
    this.broadcast({ t: 'kill', k: killer ? killer.id : 0, v: v.id, w: weapon, left: this.inGameCount(), out: final });
    this.send(v, { t: 'dead', killer: killer ? killer.id : 0, lives: v.lives, final, respawnIn: final ? 0 : respawnDelay(v.deaths) });
    if (this.mode !== 'koth' && this.inGameCount() <= 1) this.finish();
  }

  saveStats(p, won) {
    if (p.statsSaved || !p.userId) return;
    p.statsSaved = true;
    try { q.addStats.run(won ? 1 : 0, p.kills, p.userId); } catch (e) { console.error(e); }
  }

  finish() {
    if (this.ended) return;
    this.ended = true;
    const ranked = this.ranking();
    ranked.forEach((p, i) => { p.place = i + 1; });
    const king = ranked[0];
    for (const p of this.players.values()) if (p.userId) this.saveStats(p, p === king);
    const standings = ranked.map((p) => ({
      id: p.id, name: p.name, breed: p.breed, place: p.place, kills: p.kills, deaths: p.deaths, lives: p.lives, pts: Math.floor(p.pts), isBot: p.isBot,
    }));
    this.broadcast({ t: 'end', winner: king ? king.id : 0, mode: this.mode, standings });
    setTimeout(() => { this.stop(); this.onEnd(); }, 12000);
  }

  // ---------- zone ----------
  nextZonePhase() {
    const z = this.zone;
    z.phase++;
    const ph = this.zonePlan.phases[z.phase];
    if (!ph) { z.stage = 'final'; return; }
    z.fcx = z.cx; z.fcz = z.cz; z.fr = z.r;
    const maxOff = Math.max(0, z.r - ph.r) * 0.85;
    const a = this.rnd() * Math.PI * 2, d = this.rnd() * maxOff;
    let tcx = z.cx + Math.cos(a) * d, tcz = z.cz + Math.sin(a) * d;
    const lim = this.W.MAP_HALF * 0.72 - ph.r * 0.5;
    tcx = Math.max(-lim, Math.min(lim, tcx)); tcz = Math.max(-lim, Math.min(lim, tcz));
    z.tcx = tcx; z.tcz = tcz; z.tr = ph.r;
    z.stage = 'wait'; z.t0 = Math.max(this.time, GRACE);
    z.wait = ph.wait; z.shrink = ph.shrink;
  }

  updateZone() {
    const z = this.zone;
    if (z.stage === 'final') return;
    const ph = this.zonePlan.phases[z.phase];
    const el = this.time - z.t0;
    if (z.stage === 'wait') {
      if (el >= z.wait) { z.stage = 'shrink'; z.t0 = this.time; z.dps = ph.dps; }
    } else if (z.stage === 'shrink') {
      const t = Math.min(1, el / z.shrink);
      z.cx = z.fcx + (z.tcx - z.fcx) * t; z.cz = z.fcz + (z.tcz - z.fcz) * t; z.r = z.fr + (z.tr - z.fr) * t;
      if (t >= 1) this.nextZonePhase();
    }
  }

  zoneTimeLeft() {
    const z = this.zone;
    if (z.stage === 'final') return 0;
    return Math.max(0, (z.stage === 'wait' ? z.wait : z.shrink) - (this.time - z.t0));
  }

  // ---------- projectiles ----------
  stepProjectiles(dt) {
    const keep = [];
    const alive = [...this.players.values()].filter((p) => p.alive);
    for (const pr of this.projectiles) {
      const def = WEAPONS[pr.type];
      const speed = Math.hypot(pr.vx, pr.vy, pr.vz);
      const n = Math.max(1, Math.ceil((speed * dt) / 0.45));
      const sdt = dt / n;
      let hit = false;
      for (let s = 0; s < n && !hit; s++) {
        pr.vy -= def.grav * sdt;
        pr.x += pr.vx * sdt; pr.y += pr.vy * sdt; pr.z += pr.vz * sdt;
        for (const p of alive) {
          if (p.id === pr.owner) continue;
          const sc = BREEDS[p.breed].scale;
          const rad = 0.5 * sc + def.size;
          if (Math.abs(pr.x - p.x) > rad || Math.abs(pr.z - p.z) > rad) continue;
          const yb = p.y + 0.15, yt = p.y + 1.45 * sc;
          if (pr.y < yb - def.size || pr.y > yt + def.size) continue;
          if ((pr.x - p.x) ** 2 + (pr.z - p.z) ** 2 > rad * rad) continue;
          hit = true;
          const head = pr.y > p.y + 1.08 * sc;
          if (def.splash) this.splash(pr);
          else this.damage(p, def.dmg * (head ? 1.5 : 1), this.players.get(pr.owner), pr.type, head, [r2(pr.x), r2(pr.y), r2(pr.z)]);
          break;
        }
        if (hit) break;
        if (this.W.pointBlocked(pr.x, pr.y, pr.z) || (pr.y < WATER_LEVEL && this.W.inWater(pr.x, pr.z))) {
          hit = true;
          if (def.splash) this.splash(pr);
        }
      }
      pr.life -= dt;
      if (!hit && pr.life > 0 && pr.y > -5) keep.push(pr);
    }
    this.projectiles = keep;
  }

  splash(pr) {
    const def = WEAPONS[pr.type];
    const owner = this.players.get(pr.owner);
    this.broadcast({ t: 'boom', p: [r2(pr.x), r2(pr.y), r2(pr.z)], r: def.splash });
    for (const p of this.players.values()) {
      if (!p.alive || p.id === pr.owner) continue;
      const d = Math.hypot(p.x - pr.x, p.y + 0.7 - pr.y, p.z - pr.z);
      if (d > def.splash) continue;
      const f = 1 - (d / def.splash) * 0.6;
      this.damage(p, def.dmg * f, owner, pr.type, false, [r2(p.x), r2(p.y + 1), r2(p.z)]);
    }
  }

  // ---------- main tick ----------
  tick(dt) {
    this.time += dt;
    this.tickN++;
    if (!this.ended && this.mode !== 'koth') this.updateZone(); // no Bath Storm in King of the Hill
    if (!this.ended && this.hill) this.updateHill(dt);
    const z = this.zone;

    if (!this.ended && this.time >= MATCH_TIME) this.finish();
    for (const p of this.players.values()) {
      if (!p.alive) {
        if (!this.ended && p.lives > 0 && p.respawnAt && this.time >= p.respawnAt) { p.respawnAt = 0; this.respawn(p); }
        continue;
      }
      p.moveBudget = Math.min(this.maxSpeed(p) * 1.3, p.moveBudget + this.maxSpeed(p) * 1.15 * dt);
      if (p.isBot && !this.ended) botUpdate(p, this, dt);
      if (p.reloading) { p.reloading.t += dt; if (p.reloading.t >= p.reloading.total) this.finishReload(p); }
      if (p.using) { p.using.t += dt; if (p.using.t >= p.using.total) this.finishUse(p); }
      if (this.W.inWater(p.x, p.z) && p.reserve < p.maxReserve) {
        p.reserve = Math.min(p.maxReserve, p.reserve + 30 * dt);
        if (this.tickN % 6 === 0) p.dirty = true;
      }
      this.autoPickup(p);
      this.checkTraps(p);
      const hid = this.isHidden(p);
      if (hid !== p.hidden) { p.hidden = hid; p.dirty = true; }
      // Bath storm damage
      if (!this.ended && this.time > GRACE && Math.hypot(p.x - z.cx, p.z - z.cz) > z.r) {
        p.zoneAcc = (p.zoneAcc || 0) + dt * Math.max(0.5, z.dps || 0.5);
        if (p.zoneAcc >= 1) {
          const dmg = Math.floor(p.zoneAcc); p.zoneAcc -= dmg;
          this.damage(p, dmg, null, 'zone');
        }
      }
    }
    if (!this.ended) this.stepProjectiles(dt);
    // Rain slowly refills the gun every cat is holding.
    if (this.weather === 'rain' && !this.ended) {
      this.rainT += dt;
      if (this.rainT >= RAIN_REFILL_EVERY) {
        this.rainT -= RAIN_REFILL_EVERY;
        for (const p of this.players.values()) {
          const w = p.alive && p.slots[p.slot];
          if (w && w.tank < WEAPONS[w.type].tank) { w.tank++; p.dirty = true; }
        }
      }
    }
    // Used traps come back somewhere else.
    if (this.trapQueue.length && this.trapQueue[0].at <= this.time) this.placeTrap(this.trapQueue.shift().kind);
    recordPositions(this, dt);
    if (this.trapAdds.length || this.trapDels.length) {
      this.broadcast({ t: 'traps', add: this.trapAdds, del: this.trapDels });
      this.trapAdds = []; this.trapDels = [];
    }
    if (this.boxChanges.length) { this.broadcast({ t: 'boxes', b: this.boxChanges }); this.boxChanges = []; }

    if (this.lootAdds.length || this.lootDels.length) {
      this.broadcast({ t: 'loot', add: this.lootAdds, del: this.lootDels });
      this.lootAdds = []; this.lootDels = [];
    }
    if (this.tickN % 2 === 0) this.snapshot();
    if (this.tickN % 3 === 0) for (const p of this.players.values()) if (p.dirty && p.client) this.sendMe(p);
  }

  snapshot() {
    const z = this.zone;
    const pl = [], hidden = [];
    for (const p of this.players.values()) {
      const w = p.slots[p.slot];
      const flags = (p.alive ? 1 : 0) | (p.moving ? 2 : 0) | (p.using ? 4 : 0) | (this.W.inWater(p.x, p.z) ? 8 : 0) | (p.reloading ? 16 : 0)
        | (p.shieldUntil > this.time ? 32 : 0) | (p.hidden ? 64 : 0) | (p.box ? 128 : 0) | (p.slowUntil > this.time ? 256 : 0);
      const row = [p.id, r2(p.x), r2(p.y), r2(p.z), r2(p.yaw), r2(p.pitch), Math.ceil(p.hp), p.maxHp, flags, w ? WEAPON_IDS.indexOf(w.type) : -1, p.kills, p.lives];
      pl.push(row);
      // Hidden in a bush or a tree: far-away cats are not even told where you are.
      // (A cat in a box is still sent: everyone sees a box… that sometimes moves.)
      if (p.hidden && !p.box) hidden.push(p);
    }
    const base = {
      t: 's', tm: r2(this.time),
      z: [r2(z.cx), r2(z.cz), r2(z.r), r2(z.tcx), r2(z.tcz), r2(z.tr), Math.ceil(this.zoneTimeLeft()), z.stage, z.phase],
      left: this.inGameCount(), tl: Math.max(0, Math.ceil(MATCH_TIME - this.time)),
    };
    if (this.hill) { // hill state + the top 3 scores
      const top = [...this.players.values()].filter((p) => p.pts >= 1).sort((a, b) => b.pts - a.pts).slice(0, 3).map((p) => [p.id, Math.floor(p.pts)]);
      base.kh = [this.hill.holder, this.hill.contested ? 1 : 0, Math.ceil(this.hill.until - this.time), top];
    }
    if (!hidden.length) { this.broadcast({ ...base, pl }); return; }
    for (const v of this.players.values()) {
      if (!v.client || !v.connected) continue;
      const skip = new Set();
      for (const h of hidden) if (h !== v && Math.hypot(h.x - v.x, h.z - v.z) > HIDE.seeDist) skip.add(h.id);
      this.send(v, { ...base, pl: skip.size ? pl.filter((r) => !skip.has(r[0])) : pl });
    }
  }

  sendMe(p) {
    p.dirty = false;
    this.send(p, {
      t: 'me', hp: Math.ceil(p.hp), maxHp: p.maxHp, alive: p.alive, slots: p.slots, slot: p.slot,
      reserve: Math.floor(p.reserve), maxReserve: p.maxReserve, treats: p.treats, kills: p.kills, lives: p.lives, deaths: p.deaths, pts: Math.floor(p.pts),
      using: p.using ? { item: p.using.item, p: r2(p.using.t / p.using.total), total: p.using.total } : null,
      reloading: p.reloading ? { p: r2(p.reloading.t / p.reloading.total), total: p.reloading.total } : null,
      boost: Math.max(0, r2(p.boostUntil - this.time)),
      hidden: p.hidden, box: p.box, slow: Math.max(0, r2(p.slowUntil - this.time)),
    });
  }
}
