// Simple but scrappy bot AI for filling empty seats.
import { BREEDS, WEAPONS, ITEMS, PLAYER, HIDE, TRAPS } from './config.js';

const WEAPON_RANK = { pistol: 1, shotgun: 2, rifle: 3, sniper: 3, balloon: 4 };
const PREF_DIST = { pistol: 14, rifle: 18, shotgun: 7, sniper: 38, balloon: 20 };

export function initBot(p, m) {
  p.bot = {
    think: m.rnd() * 0.5, goal: null, mode: 'wander', target: null, threat: null, lastSeen: null,
    strafeDir: 1, strafeT: 0, reactT: 0, stuckT: 0, lastX: p.x, lastZ: p.z, detour: 0, detourDir: [0, 0], lootId: 0,
    trapSense: m.rnd() < 0.55, // only some bots watch where they step
    hillLove: m.rnd() < 0.5, // King of the Hill: most bots go for the hill
  };
}

const dist2d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function bestWeaponRank(p) {
  let r = 0;
  for (const s of p.slots) if (s) r = Math.max(r, WEAPON_RANK[s.type]);
  return r;
}

function canSee(m, p, q) {
  const e1 = p.y + PLAYER.eyeHeight * BREEDS[p.breed].scale;
  const e2 = q.y + 1.0 * BREEDS[q.breed].scale;
  return m.W.lineOfSight(p.x, e1, p.z, q.x, e2, q.z);
}

function think(p, m) {
  const b = p.bot, d = m.diff, z = m.zone;
  // ---- find an enemy ----
  // Early on bots are busy looting and only fight cats that come close.
  const early = m.time < 90 ? 0.38 : m.time < 170 ? 0.65 : 1;
  const engage = d.sight * early;
  let best = null, bd = engage;
  for (const q of m.players.values()) {
    if (!q.alive || q.id === p.id) continue;
    const dd = dist2d(p, q);
    let range = bd;
    if (m.time < 22 && q.id !== b.threat) continue; // settle in and loot first
    if (q.id === b.threat && m.players.get(q.id)?.alive) range = Math.max(bd, d.sight * 1.4);
    // Hidden cats (bush, tree) can't be seen unless very close. A box is only suspicious when it moves.
    if (q.hidden && !q.box && dd > HIDE.seeDist && q.id !== b.threat) continue;
    if (q.box && dd > HIDE.seeDist && !(q.moving && dd < 14)) continue;
    if (dd < range && (dd < 6 || canSee(m, p, q))) { best = q; bd = Math.min(bd, dd); }
  }
  if (best) {
    if (b.target !== best.id) b.reactT = d.reaction * (0.7 + m.rnd() * 0.6);
    b.target = best.id; b.lastSeen = { x: best.x, z: best.z, t: m.time };
  } else {
    b.target = null;
  }

  // ---- heal when hurt and not in close combat ----
  if (p.hp < p.maxHp * 0.55 && !p.using && (!best || bd > 22)) {
    const missing = p.maxHp - p.hp;
    const pick = missing > 40 && p.treats.tuna ? 'tuna' : p.treats.fish ? 'fish' : p.treats.catnip ? 'catnip' : p.treats.tuna ? 'tuna' : null;
    if (pick) m.startUse(p, pick);
  }

  const zoneDist = Math.hypot(p.x - z.cx, p.z - z.cz);
  const tDist = Math.hypot(p.x - z.tcx, p.z - z.tcz);
  const wantZone = zoneDist > z.r - 6 || (z.stage === 'shrink' && tDist > z.tr * 0.9) ||
    (z.stage === 'wait' && m.zoneTimeLeft() < 15 && tDist > z.tr * 0.9);

  if (wantZone && (!best || zoneDist > z.r - 2)) {
    b.mode = 'zone';
    if (!b.goal || b.goalType !== 'zone') {
      const a = m.rnd() * Math.PI * 2, r = z.tr * 0.5 * m.rnd();
      b.goal = { x: z.tcx + Math.cos(a) * r, z: z.tcz + Math.sin(a) * r }; b.goalType = 'zone';
    }
    return;
  }
  if (best) { b.mode = 'fight'; return; }
  if (b.lastSeen && m.time - b.lastSeen.t < 4) { b.mode = 'hunt'; b.goal = { x: b.lastSeen.x, z: b.lastSeen.z }; b.goalType = 'hunt'; return; }

  const w = p.slots[p.slot];
  const lowWater = p.reserve < 20 && (!w || w.tank < WEAPONS[w.type].tank * 0.5);
  if (lowWater || (b.mode === 'water' && m.W.inWater(p.x, p.z) && p.reserve < p.maxReserve * 0.8)) {
    b.mode = 'water';
    if (m.W.inWater(p.x, p.z)) { b.goal = null; if (w && w.tank < WEAPONS[w.type].tank) m.startReload(p); return; }
    let rp = null, rd = 1e9;
    for (const [x, zz] of m.W.RIVER_POINTS) {
      const dd = Math.hypot(x - p.x, zz - p.z);
      if (dd < rd && Math.hypot(x - z.tcx, zz - z.tcz) < z.r) { rd = dd; rp = [x, zz]; }
    }
    if (rp && rd < 120) { b.goal = { x: rp[0], z: rp[1] }; b.goalType = 'water'; return; }
  }

  // King of the Hill: armed bots far from the hill skip loot and run there
  const rushHill = m.hill && b.hillLove && Math.hypot(p.x - m.hill.x, p.z - m.hill.z) > 25 && p.slots.some((s) => s && s.tank > 0);
  // ---- loot ----
  const myRank = bestWeaponRank(p);
  const hasFree = p.slots.some((s) => !s);
  let lootBest = null, lootScore = 0;
  for (const l of m.loot.values()) {
    const dd = Math.hypot(l.x - p.x, l.z - p.z);
    if (dd > 70) continue;
    if (Math.hypot(l.x - z.cx, l.z - z.cz) > z.r - 3) continue;
    let value = 0;
    if (l.kind === 'weapon') {
      const rank = WEAPON_RANK[l.type];
      if (hasFree && !p.slots.some((s) => s && s.type === l.type)) value = 3 + rank;
      else if (rank > myRank) value = 2 + rank;
    } else if (l.type === 'bottle') value = p.reserve < p.maxReserve - 30 ? 2.5 : 0;
    else value = p.treats[l.type] < ITEMS[l.type].max ? (p.hp < p.maxHp ? 3 : 1.5) : 0;
    if (!value) continue;
    const score = value / (8 + dd);
    if (score > lootScore) { lootScore = score; lootBest = l; }
  }
  if (lootBest && !rushHill) {
    b.mode = 'loot'; b.lootId = lootBest.id; b.goal = { x: lootBest.x, z: lootBest.z }; b.goalType = 'loot';
    return;
  }

  // ---- King of the Hill: head for the hill ----
  if (m.hill && b.hillLove) {
    const h = m.hill, dh = Math.hypot(p.x - h.x, p.z - h.z);
    if (dh > h.r * 0.6 || b.goalType !== 'hill') {
      const a = m.rnd() * Math.PI * 2, r = h.r * 0.5 * m.rnd();
      b.goal = { x: h.x + Math.cos(a) * r, z: h.z + Math.sin(a) * r }; b.goalType = 'hill';
    }
    b.mode = 'hill';
    return;
  }

  // ---- wander inside the safe zone ----
  if (!b.goal || b.goalType !== 'wander') {
    const a = m.rnd() * Math.PI * 2, r = Math.min(z.r, m.W.PLAY_HALF) * 0.7 * Math.sqrt(m.rnd());
    b.goal = { x: z.cx + Math.cos(a) * r, z: z.cz + Math.sin(a) * r }; b.goalType = 'wander';
  }
  b.mode = 'wander';
}

export function botUpdate(p, m, dt) {
  const b = p.bot;
  b.think -= dt;
  if (b.think <= 0) { b.think = 0.28 + m.rnd() * 0.15; think(p, m); }

  const target = b.target ? m.players.get(b.target) : null;
  const w = p.slots[p.slot];
  // switch to the better gun in our other slot
  const other = p.slots[1 - p.slot];
  if (other && (!w || (target && w.tank === 0 && other.tank > 0) || (!target && WEAPON_RANK[other.type] > WEAPON_RANK[w.type] && other.tank > 0))) {
    p.slot = 1 - p.slot; p.reloading = null;
  }

  // ---- movement direction ----
  let mx = 0, mz = 0, sprint = false;
  if (b.mode === 'fight' && target && target.alive) {
    const dx = target.x - p.x, dz = target.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    const nx = dx / d, nz = dz / d;
    const pref = PREF_DIST[w?.type || 'pistol'];
    let fwd = d > pref + 5 ? 1 : d < pref - 4 ? -0.8 : 0;
    b.strafeT -= dt;
    if (b.strafeT <= 0) { b.strafeT = 0.6 + m.rnd() * 1.4; b.strafeDir = m.rnd() < 0.5 ? -1 : 1; }
    mx = nx * fwd + -nz * b.strafeDir * 0.8;
    mz = nz * fwd + nx * b.strafeDir * 0.8;
  } else if (b.goal) {
    const dx = b.goal.x - p.x, dz = b.goal.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d > 1.0) { mx = dx / d; mz = dz / d; sprint = d > 12 && b.mode !== 'hunt'; }
    else {
      if (b.goalType === 'loot') m.onPick(p, b.lootId);
      b.goal = null;
    }
  }
  if (b.detour > 0) { b.detour -= dt; mx = b.detourDir[0]; mz = b.detourDir[1]; }
  // walk around cat traps that are just ahead
  if ((mx || mz) && m.traps && b.trapSense) {
    for (const t of m.traps.values()) {
      const tx = t.x - p.x, tz = t.z - p.z;
      const d = Math.hypot(tx, tz);
      if (d > 3 || d < 0.01) continue;
      const ahead = (tx * mx + tz * mz) / (d * (Math.hypot(mx, mz) || 1));
      if (ahead > 0.3) { mx -= (tx / d) * 1.4; mz -= (tz / d) * 1.4; }
    }
  }
  const ml = Math.hypot(mx, mz);
  if (ml > 0) { mx /= ml; mz /= ml; }

  const br = BREEDS[p.breed];
  const water = m.W.inWater(p.x, p.z);
  const speed = PLAYER.baseSpeed * br.speed * (sprint && !p.using ? PLAYER.sprintMul : 1) * (water ? PLAYER.waterSpeedMul : 1) *
    (p.boostUntil > m.time ? ITEMS.catnip.boostMul : 1) * (p.using ? 0.5 : 1) * (p.slowUntil > m.time ? TRAPS.yarn.slowMul : 1);
  if (p.slipUntil > m.time) { // slipped on a hairball: slide forward, no control
    const pos = { x: p.x + Math.sin(p.yaw) * -TRAPS.hair.slipSpeed * dt, y: p.y, z: p.z + Math.cos(p.yaw) * -TRAPS.hair.slipSpeed * dt };
    m.W.resolveCollision(pos, PLAYER.radius * br.scale * 0.8);
    p.x = pos.x; p.z = pos.z; p.y = m.W.groundY(p.x, p.z); p.moving = true;
    return;
  }
  if (ml > 0) {
    const pos = { x: p.x + mx * speed * dt, y: p.y, z: p.z + mz * speed * dt };
    m.W.resolveCollision(pos, PLAYER.radius * br.scale * 0.8);
    p.x = pos.x; p.z = pos.z;
  }
  p.y = m.W.groundY(p.x, p.z);
  p.moving = ml > 0; p.sprint = sprint;

  // stuck detection
  b.stuckT += dt;
  if (b.stuckT > 1.2) {
    if (p.moving && Math.hypot(p.x - b.lastX, p.z - b.lastZ) < 1.0 && b.detour <= 0) {
      const a = m.rnd() * Math.PI * 2;
      b.detour = 0.8 + m.rnd(); b.detourDir = [Math.cos(a), Math.sin(a)];
      if (b.goalType === 'wander') b.goal = null;
    }
    b.stuckT = 0; b.lastX = p.x; b.lastZ = p.z;
  }

  // ---- aiming & shooting ----
  if (target && target.alive && b.mode === 'fight') {
    const def = w ? WEAPONS[w.type] : WEAPONS.pistol;
    const sc = BREEDS[p.breed].scale;
    const ex = p.x, ey = p.y + PLAYER.eyeHeight * sc, ez = p.z;
    let tx = target.x, tz = target.z;
    const ty = target.y + 0.8 * BREEDS[target.breed].scale;
    const d = Math.hypot(tx - ex, tz - ez);
    const tFlight = d / def.speed;
    // lead moving targets a little
    tx += (target.vx || 0) * tFlight * 0.7; tz += (target.vz || 0) * tFlight * 0.7;
    const drop = 0.5 * def.grav * tFlight * tFlight;
    const wantYaw = Math.atan2(-(tx - ex), -(tz - ez));
    const wantPitch = Math.atan2(ty - ey + drop, d);
    let dy = wantYaw - p.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    p.yaw += Math.max(-6 * dt, Math.min(6 * dt, dy));
    p.pitch += (wantPitch - p.pitch) * Math.min(1, 8 * dt);
    b.reactT -= dt;
    if (w && b.reactT <= 0 && Math.abs(dy) < 0.25 && m.time > 6 && !p.reloading && d < m.diff.sight) {
      if (w.tank > 0) {
        if (m.time - p.lastFire >= def.interval * m.diff.fireMul) {
          const savedYaw = p.yaw, savedPitch = p.pitch;
          p.yaw += (m.rnd() - 0.5) * 2 * m.diff.aimError;
          p.pitch += (m.rnd() - 0.5) * 2 * m.diff.aimError * 0.6;
          m.fire(p);
          p.yaw = savedYaw; p.pitch = savedPitch;
        }
      } else m.startReload(p);
    }
  } else if (ml > 0) {
    const wantYaw = Math.atan2(-mx, -mz);
    let dy = Math.atan2(Math.sin(wantYaw - p.yaw), Math.cos(wantYaw - p.yaw));
    p.yaw += Math.max(-5 * dt, Math.min(5 * dt, dy));
    p.pitch *= 0.9;
    if (w && w.tank < WEAPONS[w.type].tank * 0.5 && !p.reloading && !p.using && (p.reserve >= WEAPONS[w.type].cost || water)) m.startReload(p);
  }
}

// Smoothed velocity estimate, used by bots to lead their shots.
export function recordPositions(m, dt) {
  for (const q of m.players.values()) {
    if (q.lastPos) {
      q.vx = (q.vx || 0) * 0.85 + ((q.x - q.lastPos.x) / dt) * 0.15;
      q.vz = (q.vz || 0) * 0.85 + ((q.z - q.lastPos.z) / dt) * 0.15;
    }
    q.lastPos = { x: q.x, z: q.z };
  }
}
