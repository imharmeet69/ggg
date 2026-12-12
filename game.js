// In-match client: movement, shooting, rendering other cats, HUD.
import * as THREE from './three.module.js';
import { BREEDS, WEAPONS, WEAPON_IDS, ITEMS, PLAYER, RARITY_COLORS, TREAT_IDS, WEATHER, HIDE, TRAPS, MODES, KOTH, FIGHT } from './config.js';
import { makeCat, animateCat, makeGun, makeLootMesh, toon } from './models.js';
import { sfx, startAmbient, stopAmbient } from './audio.js';
import { MatchProps, makeBoxMesh } from './extras.js';
import { $, el, clear, show } from './dom.js';
import { settings, applyCrosshair, buildSettings, RADAR_VIEW } from './settings.js';
import { TouchControls, getControlMode, goFullscreenLandscape } from './touch.js';

const SEND_RATE = 1 / 20;
const INTERP_DELAY = 0.12;
const TREAT_EMOJI = { fish: '🐟', tuna: '🥫', catnip: '🍪' };
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const lerpAngle = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

export class Game {
  constructor(ctx, init, send, onExit) {
    this.ctx = ctx; this.send = send; this.onExit = onExit;
    this.W = ctx.world; // the map this match is played on
    this.hurtMarks = [];
    const { renderer, scene, camera } = ctx;
    this.renderer = renderer; this.scene = scene; this.camera = camera;
    this.dyn = new THREE.Group();
    scene.add(this.dyn);
    this.myId = init.you;
    this.playersInfo = new Map(init.players.map((p) => [p.id, p]));
    this.myBreed = this.playersInfo.get(this.myId).breed;
    this.scale = BREEDS[this.myBreed].scale;
    this.pos = { x: init.spawn[0], y: init.spawn[1], z: init.spawn[2] };
    this.vy = 0; this.onGround = true;
    this.yaw = init.spawn[3]; this.pitch = 0;
    this.me = { hp: 100, maxHp: 100, alive: true, slots: [{ type: 'pistol', tank: 14 }, null], slot: 0, reserve: 30, maxReserve: 120, treats: { fish: 1, tuna: 0, catnip: 0 }, kills: 0, using: null, reloading: null, boost: 0 };
    this.keys = {};
    this.mouseDown = false; this.mouseClicked = false; this.aiming = false;
    this.lastFire = -10; this.sendT = 0; this.time = 0;
    this.graceEnd = init.grace;
    this.matchTime = 0;
    this.snaps = [];
    this.lastSnapRecv = 0; this.lastSnapTm = 0;
    this.zone = null; this.left = init.players.length;
    this.maxLives = init.lives || 5; this.lives = this.maxLives;
    this.mode = MODES[init.mode] ? init.mode : 'respawn';
    this.koth = this.mode === 'koth'; this.kothTarget = init.kothTarget || KOTH.target;
    this.hillState = { holder: 0, contested: false, moveIn: 0, top: [] };
    this.fights = new Map(); // far-away gunfire & soaks: key -> { x, z, t, life, kind, el }
    this.fightKey = 0; this.bigMapT = 0;
    this.timeLeft = init.matchTime || 0; this.kingId = 0; this.respawnAt = 0;
    this.remotes = new Map();
    this.loot = new Map();
    this.projectiles = [];
    this.particles = [];
    this.recoil = 0; this.bob = 0; this.hurtFlash = 0; this.stormFlash = 0;
    this.dead = false; this.ended = false; this.spectate = null;
    this.paused = false;
    this.sens = settings.sens;
    this.baseFov = settings.fov;
    this.stepT = 0;

    for (const p of init.players) if (p.id !== this.myId) this.addRemote(p);
    for (const l of init.loot) this.addLoot(l);

    // weather, cardboard boxes and cat traps
    this.weather = WEATHER[init.weather] ? init.weather : 'clear';
    ctx.env.setWeather?.(this.weather);
    startAmbient(this.weather);
    this.props = new MatchProps(scene, this.W, init);
    this.perch = null;          // the tree we're sitting in
    this.slowUntil = 0; this.slipUntil = 0; this.slipDir = [0, 0];
    this.interactKind = null; this.interactText = '';

    // shared geometries for water blobs
    this.dropGeo = new THREE.SphereGeometry(1, 8, 6);
    this.dropMat = toon(0x5fd0ff, { transparent: true, opacity: 0.9 });
    this.balloonMat = toon(0xff3d6e);
    this.splashMat = new THREE.MeshBasicMaterial({ color: 0xb8ecff, transparent: true, opacity: 0.9 });

    // viewmodel
    this.vm = new THREE.Group();
    camera.add(this.vm);
    this.vmGunType = null;
    this.paw = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), toon(BREEDS[this.myBreed].colors.belly));
    this.treatHeld = null;
    this.buildViewmodel();

    camera.rotation.order = 'YXZ';
    camera.fov = this.baseFov; camera.updateProjectionMatrix();

    this.touchMode = getControlMode() === 'mobile';
    this.setupHud();
    this.bindInput();
    if (this.touchMode) this.touch = new TouchControls(this, $('#game'));
    const wx = WEATHER[this.weather], md = MODES[this.mode];
    const goal = { respawn: `${this.maxLives} lives each. Most soaks = 👑 Cat King!`, lastcat: 'ONE life each. Be the last dry cat!',
      sniper: `Snipers only! ${this.maxLives} lives each. Most soaks wins.`, koth: `Stand ALONE in the golden hill to score. First to ${this.kothTarget}!` }[this.mode];
    this.centerMsg(`${md.emoji} ${md.name} · ${this.W.def.emoji} ${this.W.name} · ${wx.emoji} ${wx.name} — ${goal}`, 4500);
    if (this.koth) this.makeHill(init.hill);
    this.lastFrame = performance.now();
    this.raf = requestAnimationFrame(() => this.frame());
  }

  // ---------- setup ----------
  addRemote(info) {
    const cat = makeCat(info.breed);
    this.dyn.add(cat);
    const tag = this.makeTag(info.name, info.isBot);
    tag.position.y = 1.95 * BREEDS[info.breed].scale;
    cat.add(tag);
    this.remotes.set(info.id, { info, cat, tag, gunType: null, gun: null, hp: 100, maxHp: 100, alive: true, deadT: 0, x: 0, y: -100, z: 0, yaw: 0, pitch: 0, flags: 0, lastStep: 0 });
  }

  makeTag(name, isBot) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: true, transparent: true }));
    spr.scale.set(1.6, 0.4, 1);
    spr.userData = { c, tex, name, isBot, hp: -1 };
    this.drawTag(spr, 1, 1);
    return spr;
  }

  drawTag(spr, hp, maxHp) {
    const u = spr.userData;
    const g = u.c.getContext('2d');
    g.clearRect(0, 0, 256, 64);
    g.font = 'bold 24px system-ui, sans-serif';
    g.textAlign = 'center';
    g.lineWidth = 5; g.strokeStyle = 'rgba(20,15,40,0.85)';
    const label = u.king ? `👑 ${u.name}` : u.name;
    g.strokeText(label, 128, 26);
    g.fillStyle = u.king ? '#ffd23f' : u.isBot ? '#ffe9a8' : '#ffffff';
    g.fillText(label, 128, 26);
    g.fillStyle = 'rgba(20,15,40,0.8)'; g.fillRect(48, 38, 160, 14);
    const f = Math.max(0, hp / maxHp);
    g.fillStyle = f > 0.5 ? '#ffcf3a' : f > 0.25 ? '#ff9a3a' : '#ff4d6d';
    g.fillRect(51, 41, 154 * f, 8);
    u.tex.needsUpdate = true;
  }

  buildViewmodel() {
    const w = this.me.slots[this.me.slot];
    const type = w ? w.type : null;
    if (type === this.vmGunType && this.vmGun) return;
    if (this.vmGun) this.vm.remove(this.vmGun);
    this.vmGun = null;
    this.vmGunType = type;
    if (type) {
      this.vmGun = makeGun(type);
      this.vmGun.scale.setScalar(0.55);
      this.vm.add(this.vmGun);
    }
    this.vm.add(this.paw);
    this.paw.position.set(0, -0.08, 0.06);
    this.paw.scale.setScalar(0.7);
  }

  setupHud() {
    applyCrosshair($('#crosshair'));
    this.hud = {
      root: $('#hud'), alive: $('#alive'), kills: $('#mykills'), zone: $('#zoneinfo'), poi: $('#poi'),
      hpfill: $('#hpfill'), hptext: $('#hptext'), reserve: $('#reserve'), slots: $('#slots'), treats: $('#treats'),
      prompt: $('#prompt'), progress: $('#progress'), center: $('#center-msg'), killfeed: $('#killfeed'),
      hit: $('#hitmarker'), dmgdir: $('#dmgdir'), firedir: $('#firedir'), edgeL: $('#hurtedge-l'), edgeR: $('#hurtedge-r'), edgeB: $('#hurtedge-b'), floaters: $('#floaters'), scope: $('#scope'), cross: $('#crosshair'),
      watertint: $('#watertint'), stormtint: $('#stormtint'), minimap: $('#minimap'), bigmap: $('#bigmap'),
      pause: $('#pause'), death: $('#deathscreen'), end: $('#endscreen'), click: $('#clicktoplay'),
      hide: $('#hidebadge'), yarn: $('#yarnedge'),
      lives: $('#lives'), king: $('#king'), mtime: $('#matchtime'), respawn: $('#respawnbar'),
    };
    show(this.hud.respawn, false);
    clear(this.hud.killfeed); clear(this.hud.floaters);
    for (const k of ['death', 'end', 'pause', 'bigmap']) show(this.hud[k], false);
    show(this.hud.click, true);
    show(this.hud.root, true);
    this.mm = this.hud.minimap.getContext('2d');
    if (getControlMode() === 'mobile') {
      clear(this.hud.click).append(el('div', { class: 'panel' },
        el('h1', { text: 'Tap to play!' }),
        el('p', { class: 'muted', text: 'Left thumb: drag to move (push far up to sprint). Right thumb: drag to look around.' }),
        el('p', { class: 'muted', text: '💦 shoot (hold) · 🎯 zoom · ⤒ jump · R refill at rivers · 🐟🥫🍪 eat treats · tap a gun slot to switch' }),
        el('p', { class: 'muted small', text: 'Tip: turn your phone sideways for the best view.' })));
      this.hud.click.onclick = () => this.lock();
      return this.afterHudSetup();
    }
    clear(this.hud.click).append(el('div', { class: 'panel' },
      el('h1', { text: 'Click to play!' }),
      el('p', { class: 'muted', text: 'WASD move · Shift sprint · Space jump · Mouse aim/shoot · Right-click zoom' }),
      el('p', { class: 'muted', text: 'R reload (fill at rivers!) · E pick up · 1/2 guns · 3/4/5 treats · G drop · M map · Esc pause' })));
    this.hud.click.onclick = () => this.lock();
    this.afterHudSetup();
  }

  afterHudSetup() {
    this.hud.bigmap.onclick = () => show(this.hud.bigmap, false);
    this.renderHudSlots();
  }

  bindInput() {
    const canvas = this.renderer.domElement;
    this.handlers = {
      keydown: (e) => this.onKey(e, true),
      keyup: (e) => this.onKey(e, false),
      mousemove: (e) => {
        if (document.pointerLockElement !== canvas) return;
        const z = this.zoomFactor();
        this.yaw -= e.movementX * this.sens * z;
        this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - e.movementY * this.sens * z));
      },
      mousedown: (e) => {
        if (document.pointerLockElement !== canvas) return;
        if (e.button === 0) {
          this.mouseDown = true; this.mouseClicked = true;
          if (this.dead) this.cycleSpectate(); else this.tryFire();
        }
        if (e.button === 2) this.aiming = true;
      },
      mouseup: (e) => { if (e.button === 0) this.mouseDown = false; if (e.button === 2) this.aiming = false; },
      wheel: (e) => { if (document.pointerLockElement === canvas && !this.dead) this.switchSlot(this.me.slot === 0 ? 1 : 0); e.preventDefault?.(); },
      contextmenu: (e) => e.preventDefault(),
      lockchange: () => {
        const locked = document.pointerLockElement === canvas;
        if (!locked) { this.mouseDown = false; this.aiming = false; this.keys = {}; }
        this.paused = !locked;
        if (locked) { show(this.hud.click, false); show(this.hud.pause, false); }
        else if (!this.ended && this.hud.death.classList.contains('hidden')) this.showPause();
      },
      blur: () => { this.keys = {}; this.mouseDown = false; },
    };
    document.addEventListener('keydown', this.handlers.keydown);
    document.addEventListener('keyup', this.handlers.keyup);
    document.addEventListener('mousemove', this.handlers.mousemove);
    document.addEventListener('mousedown', this.handlers.mousedown);
    document.addEventListener('mouseup', this.handlers.mouseup);
    document.addEventListener('wheel', this.handlers.wheel, { passive: true });
    document.addEventListener('contextmenu', this.handlers.contextmenu);
    document.addEventListener('pointerlockchange', this.handlers.lockchange);
    window.addEventListener('blur', this.handlers.blur);
  }

  showPause() {
    const p = this.hud.pause;
    clear(p);
    const onChange = () => {
      this.sens = settings.sens; this.baseFov = settings.fov;
      if (this.touch) this.touch.sens = settings.tsens;
      applyCrosshair(this.hud.cross);
    };
    p.append(el('div', { class: 'panel' },
      el('h1', { text: 'Paused' }),
      el('p', { class: 'muted', text: 'The match keeps going while you are paused!' }),
      buildSettings({ inGame: true, touch: !!this.touch, onChange }),
      el('div', { class: 'actions' },
        el('button', { class: 'btn', text: 'Resume', onclick: () => this.lock() }),
        el('button', { class: 'btn ghost', text: 'Leave match', onclick: () => this.leave() }))));
    show(p, true);
  }

  lock() {
    if (this.touchMode) {
      show(this.hud.click, false); show(this.hud.pause, false);
      this.paused = false;
      goFullscreenLandscape();
      return;
    }
    this.renderer.domElement.requestPointerLock?.()?.catch?.(() => {});
  }

  toggleBigMap() {
    const open = this.hud.bigmap.classList.contains('hidden');
    if (open) this.drawBigMap();
    show(this.hud.bigmap, open);
  }

  onKey(e, down) {
    if (e.target && (e.target.tagName === 'INPUT')) return;
    this.keys[e.code] = down;
    if (!down) { if (e.code === 'KeyM') show(this.hud.bigmap, false); return; }
    if (e.repeat) return;
    if (this.dead) { if (e.code === 'Space') this.cycleSpectate(); return; }
    switch (e.code) {
      case 'KeyR': this.send({ t: 'reload' }); break;
      case 'KeyE': this.interact(); break;
      case 'KeyG': this.send({ t: 'drop' }); break;
      case 'Digit1': this.switchSlot(0); break;
      case 'Digit2': this.switchSlot(1); break;
      case 'Digit3': this.useTreat('fish'); break;
      case 'Digit4': this.useTreat('tuna'); break;
      case 'Digit5': this.useTreat('catnip'); break;
      case 'KeyM': this.drawBigMap(); show(this.hud.bigmap, true); break;
      default: break;
    }
    if (['Space', 'Tab'].includes(e.code)) e.preventDefault();
  }

  switchSlot(i) {
    if (i === this.me.slot) return;
    this.me.slot = i;
    this.me.reloading = null; this.me.using = null;
    this.send({ t: 'slot', i });
    this.buildViewmodel(); this.renderHudSlots();
  }

  useTreat(item) {
    if (!this.me.treats[item]) { this.centerMsg(`No ${ITEMS[item].name}s!`, 1200); return; }
    this.send({ t: 'use', item });
  }

  zoomFactor() {
    const w = this.me.slots[this.me.slot];
    if (!this.aiming) return 1;
    return w && WEAPONS[w.type].scope ? 0.3 : 0.75;
  }

  // ---------- King of the Hill ----------
  makeHill(h) {
    const g = new THREE.Group();
    const R = KOTH.radius;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 16, 40, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false, fog: false }));
    ring.position.y = 6;
    const disc = new THREE.Mesh(new THREE.RingGeometry(R - 0.6, R, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }));
    const flag = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 4, 6), toon(0xeeeeee)); pole.position.y = 2;
    const cloth = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.9, 0.05), toon(0xffd23f)); cloth.position.set(0.7, 3.5, 0);
    flag.add(pole, cloth);
    g.add(ring, disc, flag);
    this.hill = { g, ring, disc, cloth, x: 0, z: 0, r: R };
    this.dyn.add(g);
    if (h) this.setHill(h);
  }
  setHill(h) {
    if (!this.hill) return;
    this.hill.x = h.x; this.hill.z = h.z;
    const y = this.W.groundY(h.x, h.z);
    this.hill.g.position.set(h.x, y + 0.05, h.z);
  }
  updateHill() {
    if (!this.hill) return;
    const hs = this.hillState, c = hs.contested ? 0xff5a5a : hs.holder === this.myId ? 0x5aff7a : hs.holder ? 0xff9f1c : 0xffd23f;
    this.hill.ring.material.color.setHex(c); this.hill.disc.material.color.setHex(c); this.hill.cloth.material.color?.setHex?.(c);
    this.hill.ring.material.opacity = 0.18 + Math.sin(this.time * 3) * 0.06;
  }

  // ---------- hiding spots & traps ----------
  /** E / ✋ button: pick up a gun, get in or out of a box, climb a tree or jump down. */
  interact() {
    if (this.dead || this.paused) return;
    switch (this.interactKind) {
      case 'weapon': this.send({ t: 'pick', id: this.nearWeapon.id }); break;
      case 'box': case 'unbox': this.send({ t: 'box' }); sfx.click(); break;
      case 'climb': this.climb(this.interactTree); break;
      case 'down': this.leavePerch(true); break;
      default: break;
    }
  }
  climb(tree) {
    if (!tree) return;
    const dx = this.pos.x - tree.x, dz = this.pos.z - tree.z, d = Math.hypot(dx, dz) || 1;
    const R = tree.r + 0.55;
    this.pos.x = tree.x + (dx / d) * R; this.pos.z = tree.z + (dz / d) * R;
    const g = this.W.groundY(this.pos.x, this.pos.z);
    this.perch = { tree, y: Math.min(g + 5.5, tree.y0 + 1 + HIDE.perchHeight * (tree.scale || 1)) };
    this.pos.y = this.perch.y; this.vy = 0;
    sfx.pickup();
    this.centerMsg(this.W.climbName === 'table' ? '🍽️ Up the table leg! Hidden under the table top. Jump to get down.' : `🌳 Up the ${this.W.climbName}! You are hidden. Jump to get down.`, 2200);
  }
  leavePerch(jump) {
    if (!this.perch) return;
    this.perch = null;
    this.vy = jump ? PLAYER.jumpVel * 0.5 : 0; this.onGround = false;
  }
  onTrapped(m) {
    if (m.id !== this.myId) {
      if (Math.hypot(m.x - this.pos.x, m.z - this.pos.z) < 25) sfx.splash(0.25);
      return;
    }
    if (m.kind === 'yarn') {
      this.slowUntil = performance.now() + TRAPS.yarn.time * 1000;
      this.centerMsg('🧶 Tangled in yarn! You are slow for a moment.', 1800);
      sfx.hurt();
    } else {
      this.slipUntil = performance.now() + TRAPS.hair.time * 1000;
      this.slipDir = [-Math.sin(this.yaw), -Math.cos(this.yaw)];
      this.centerMsg('🤢 Eww! Slipped on a hairball!', 1500);
      sfx.meow(1.5, 0.8);
    }
  }
  /** Works out what E / ✋ would do right now (shown as a prompt and on the touch button). */
  updateInteract() {
    this.interactKind = null; this.interactText = ''; this.interactTree = null;
    if (this.dead) return;
    if (this.me.box) { this.interactKind = 'unbox'; this.interactText = '📦 Get out of the box'; return; }
    if (this.perch) { this.interactKind = 'down'; this.interactText = '🌳 Jump down'; return; }
    if (this.nearWeapon) { this.interactKind = 'weapon'; this.interactText = `Pick up ${WEAPONS[this.nearWeapon.type].name}`; return; }
    if (this.onGround && this.props.freeBoxNear(this.pos.x, this.pos.z, HIDE.boxReach)) { this.interactKind = 'box'; this.interactText = '📦 Hide in the box'; return; }
    const tree = this.onGround && this.W.treeAt(this.pos.x, this.pos.z, HIDE.treeReach);
    if (tree) { this.interactKind = 'climb'; this.interactTree = tree; this.interactText = `🌳 Climb the ${this.W.climbName}`; }
  }

  // ---------- network ----------
  onMessage(m) {
    switch (m.t) {
      case 's': this.onSnap(m); break;
      case 'me': this.onMe(m); break;
      case 'shot': this.onShot(m); break;
      case 'boom': this.splashFx(new THREE.Vector3(...m.p), 40, 1.6, m.r); sfx.boom(); this.markFight(`b${++this.fightKey}`, m.p[0], m.p[2], 'boom'); break;
      case 'hit': this.onHit(m); break;
      case 'hurt': this.onHurt(m); break;
      case 'kill': this.onKill(m); break;
      case 'dead': this.onDead(m); break;
      case 'respawn': this.onRespawn(m); break;
      case 'end': this.onEnd(m); break;
      case 'loot': for (const id of m.del) this.removeLoot(id); for (const l of m.add) this.addLoot(l); break;
      case 'hill': this.setHill(m); if (!this.ended) { this.centerMsg('⛰️ The hill moved! Check your map.', 1800); sfx.click(); } break;
      case 'boxes': for (const b of m.b) this.props.setBox(b); break;
      case 'traps': for (const id of m.del) this.props.removeTrap(id); for (const t of m.add) this.props.addTrap(t); break;
      case 'trapped': this.onTrapped(m); break;
      case 'corr': this.pos.x = m.x; this.pos.y = m.y; this.pos.z = m.z; this.vy = 0; break;
      case 'pickup': sfx.pickup(); this.centerMsg(`+ ${ITEMS[m.type].name}`, 1000); break;
      case 'toast': this.centerMsg(m.msg, 2000); break;
      case 'rename': { const r = this.remotes.get(m.id); if (r) { r.info.name = m.name; r.tag.userData.name = m.name; this.drawTag(r.tag, r.hp, r.maxHp); } break; }
      default: break;
    }
  }

  onSnap(m) {
    const now = performance.now();
    this.lastSnapRecv = now; this.lastSnapTm = m.tm; this.matchTime = m.tm;
    const map = new Map();
    for (const a of m.pl) map.set(a[0], a);
    this.snaps.push({ tm: m.tm, map });
    if (this.snaps.length > 30) this.snaps.shift();
    const z = m.z;
    this.zone = { cx: z[0], cz: z[1], r: z[2], tcx: z[3], tcz: z[4], tr: z[5], left: z[6], stage: z[7], phase: z[8] };
    if (m.kh) {
      const prev = this.hillState.holder;
      this.hillState = { holder: m.kh[0], contested: !!m.kh[1], moveIn: m.kh[2], top: m.kh[3] || [] };
      if (prev !== m.kh[0] && m.kh[0] === this.myId && !this.ended) { this.centerMsg('⛰️ You hold the hill! Keep it!', 1500); sfx.pickup(); }
    }
    this.left = m.left;
    if (typeof m.tl === 'number') this.timeLeft = m.tl;
    for (const a of m.pl) {
      const r = this.remotes.get(a[0]);
      if (!r) continue;
      if (r.hp !== a[6] || r.maxHp !== a[7]) { r.hp = a[6]; r.maxHp = a[7]; this.drawTag(r.tag, r.hp, r.maxHp); }
      const alive = !!(a[8] & 1);
      if (r.alive && !alive) r.deadT = 0.001;
      if (!r.alive && alive) { r.respawnHide = 0.35; r.deadT = 0; } // came back: don't slide from the old spot
      r.alive = alive; r.flags = a[8];
      r.kills = a[10] || 0; r.lives = a[11] ?? 0;
      const wt = a[9] >= 0 ? WEAPON_IDS[a[9]] : null;
      if (wt !== r.gunType) {
        if (r.gun) r.cat.userData.gunSocket.remove(r.gun);
        r.gun = wt ? makeGun(wt) : null;
        if (r.gun) r.cat.userData.gunSocket.add(r.gun);
        r.gunType = wt;
      }
    }
    this.updateKing();
  }

  // The Cat King is whoever has the most soaks right now.
  updateKing() {
    if (this.koth) { // the leader is whoever has the most hill points
      const top = this.hillState.top[0];
      const myPts = this.me.pts || 0;
      let id = top ? top[0] : 0, pts = top ? top[1] : 0;
      if (myPts > pts) { id = this.myId; pts = myPts; }
      if (id !== this.kingId) {
        this.kingId = id;
        for (const r of this.remotes.values()) {
          const k = r.info.id === id;
          if (r.tag.userData.king !== k) { r.tag.userData.king = k; this.drawTag(r.tag, r.hp, r.maxHp); }
        }
      }
      this.kingKills = pts;
      return;
    }
    let bestId = 0, best = 0;
    const consider = (id, kills) => { if (kills > best || (kills === best && kills > 0 && id === this.kingId)) { best = kills; bestId = id; } };
    consider(this.myId, this.me.kills || 0);
    for (const r of this.remotes.values()) consider(r.info.id, r.kills || 0);
    if (best === 0) bestId = 0;
    if (bestId !== this.kingId) {
      const old = this.kingId;
      this.kingId = bestId;
      for (const r of this.remotes.values()) {
        const k = r.info.id === bestId;
        if (r.tag.userData.king !== k) { r.tag.userData.king = k; this.drawTag(r.tag, r.hp, r.maxHp); }
      }
      if (bestId && old !== bestId && !this.ended) {
        if (bestId === this.myId) { this.centerMsg('👑 YOU are the Cat King! 👑', 2200); sfx.meow(1.3); }
        else this.centerMsg(`👑 ${this.nameOf(bestId)} is the new Cat King!`, 2000);
      }
    }
    this.kingKills = best;
  }

  onMe(m) {
    const prevType = this.me.slots[this.me.slot]?.type;
    const wasUsing = this.me.using, wasReloading = this.me.reloading;
    Object.assign(this.me, m);
    if (typeof m.lives === 'number') this.lives = m.lives;
    if (this.me.slots[this.me.slot]?.type !== prevType) this.buildViewmodel();
    if (m.reloading && !wasReloading) sfx.reload();
    if (m.using && !wasUsing) sfx.eat();
    this.renderHudSlots();
  }

  onShot(m) {
    const def = WEAPONS[m.w];
    const origin = new THREE.Vector3(...m.p);
    for (const d of m.d) this.spawnProjectile(origin, new THREE.Vector3(...d).multiplyScalar(def.speed), m.w, m.o);
    const dist = Math.hypot(origin.x - this.pos.x, origin.z - this.pos.z);
    if (dist < 80) sfx.squirt(m.w, Math.max(0.05, 1 - dist / 80) * 0.7);
    this.markFight(`s${m.o}`, origin.x, origin.z, 'shot'); // one marker per shooter
  }

  // ---------- far-away fights (radar, big map, crosshair ring) ----------
  /** Where we are looking from: our cat, or the cat we spectate. */
  viewPos() {
    if (this.dead && this.spectate) { const r = this.remotes.get(this.spectate); if (r) return { x: r.x, z: r.z, yaw: r.yaw ?? this.yaw }; }
    return { x: this.pos.x, z: this.pos.z, yaw: this.yaw };
  }
  markFight(key, x, z, kind) {
    if (!settings.fightMarks || this.ended) return;
    const v = this.viewPos();
    if (Math.hypot(x - v.x, z - v.z) < FIGHT.near) return; // close by: you can see it yourself
    const life = kind === 'kill' ? FIGHT.skull : FIGHT.life;
    const f = this.fights.get(key);
    if (f) { f.x = x; f.z = z; f.t = life; f.life = life; f.kind = kind; return; }
    this.fights.set(key, { x, z, t: life, life, kind, el: null });
  }
  updateFights(dt) {
    const on = settings.fightMarks;
    for (const [k, f] of this.fights) {
      f.t -= dt;
      if (f.t <= 0 || !on || this.ended) { f.el?.remove(); this.fights.delete(k); }
    }
    // crosshair ring: the newest few, pointing towards each fight
    const v = this.viewPos();
    const list = [...this.fights.values()].sort((a, b) => b.t / b.life - a.t / a.life);
    list.forEach((f, i) => {
      if (i >= FIGHT.maxArcs) { if (f.el) f.el.style.opacity = 0; return; }
      if (!f.el) {
        f.el = el('div', { class: `firearc ${f.kind === 'kill' ? 'kill' : ''}` }, el('i', { class: 'arc' }), el('span', { class: 'lbl' }));
        this.hud.firedir.append(f.el);
      }
      const rel = Math.atan2(-(f.x - v.x), -(f.z - v.z)) - v.yaw;
      const d = Math.round(Math.hypot(f.x - v.x, f.z - v.z));
      f.el.style.transform = `rotate(${-rel}rad)`;
      f.el.style.opacity = Math.min(1, f.t / 0.8);
      const lbl = f.el.lastChild, txt = `${f.kind === 'kill' ? '💀' : '💥'} ${d}m`;
      if (lbl.textContent !== txt) lbl.textContent = txt;
      lbl.style.transform = `translateX(-50%) rotate(${rel}rad)`; // keep the text upright
    });
  }

  onHit(m) {
    sfx.hit(m.h);
    const h = this.hud.hit;
    h.className = m.k ? 'show kill' : m.h ? 'show head' : 'show';
    clearTimeout(this.hitT);
    this.hitT = setTimeout(() => { h.className = ''; }, 160);
    if (m.p) this.floater(new THREE.Vector3(m.p[0], m.p[1] + 0.4, m.p[2]), `${m.d}${m.h ? '!' : ''}`, m.h ? 'head' : '');
  }

  onHurt(m) {
    if (m.zone) { this.stormFlash = 0.6; return; }
    this.hurtFlash = 0.7;
    sfx.hurt();
    if (typeof m.x !== 'number' || typeof m.z !== 'number') return;
    // An arrow around the crosshair keeps pointing at the shooter for a moment,
    // and the left / right / bottom edge of the screen glows on that side.
    const el = document.createElement('div');
    el.className = 'dmgarrow';
    this.hud.dmgdir.appendChild(el);
    this.hurtMarks.push({ x: m.x, z: m.z, t: 1.6, el });
    while (this.hurtMarks.length > 4) this.hurtMarks.shift().el.remove();
    this.updateHurtMarks(0);
  }

  updateHurtMarks(dt) {
    let l = 0, r = 0, b = 0;
    this.hurtMarks = this.hurtMarks.filter((mk) => {
      mk.t -= dt;
      if (mk.t <= 0 || this.dead) { mk.el.remove(); return false; }
      const rel = Math.atan2(-(mk.x - this.pos.x), -(mk.z - this.pos.z)) - this.yaw;
      const a = Math.min(1, mk.t / 0.6);
      mk.el.style.transform = `rotate(${-rel}rad)`;
      mk.el.style.opacity = a;
      const sn = Math.sin(rel), cs = Math.cos(rel);
      if (sn > 0.3) l = Math.max(l, a);       // shooter is to your left
      if (sn < -0.3) r = Math.max(r, a);      // to your right
      if (cs < -0.3) b = Math.max(b, a);      // behind you
      return true;
    });
    const h = this.hud;
    h.edgeL.style.opacity = l; h.edgeR.style.opacity = r; h.edgeB.style.opacity = b;
  }

  nameOf(id) {
    if (id === this.myId) return 'You';
    return this.playersInfo.get(id)?.name ?? (this.remotes.get(id)?.info.name || '???');
  }

  onKill(m) {
    this.left = m.left;
    const vr = this.remotes.get(m.v);
    if (vr && m.v !== this.myId) this.markFight(`k${m.v}`, vr.x, vr.z, 'kill');
    const killer = m.k ? this.nameOf(m.k) : null;
    const victim = this.nameOf(m.v);
    const how = m.w === 'zone' ? 'the Bath Storm 🛁' : WEAPONS[m.w]?.name ?? 'water';
    const row = el('div', { class: `feed ${m.k === this.myId ? 'mine' : ''} ${m.v === this.myId ? 'me-dead' : ''}` },
      killer ? el('b', { text: killer }) : null, killer ? ' 💦 soaked ' : '', el('b', { text: victim }),
      el('span', { class: 'how', text: killer ? ` · ${how}` : ` got caught in ${how}` }),
      m.out ? el('span', { class: 'out', text: ' ❌ OUT' }) : null);
    this.hud.killfeed.prepend(row);
    while (this.hud.killfeed.children.length > 6) this.hud.killfeed.lastChild.remove();
    setTimeout(() => row.remove(), 8000);
    if (m.k === this.myId && m.v !== this.myId) {
      sfx.kill();
      setTimeout(() => sfx.meow(this.myBreed), 150); // your cat's own meow
    } else if (m.k && m.k !== this.myId) {
      // hear the winner's meow, quieter the farther away it is
      const r = this.remotes.get(m.k);
      if (r) { const d = Math.hypot(r.x - this.pos.x, r.z - this.pos.z); if (d < 45) setTimeout(() => sfx.meow(r.info.breed, 0.7 * (1 - d / 45)), 150); }
    }
    if (m.k === this.myId && m.v !== this.myId) {
      this.centerMsg(`You soaked ${victim}! 💦`, 1800);
    }
    if (this.spectate === m.v) setTimeout(() => this.cycleSpectate(), 1500);
  }

  onDead(m) {
    this.dead = true;
    this.perch = null;
    this.me.alive = false;
    this.mouseDown = false;
    this.aiming = false;
    this.lives = m.lives;
    if (this.vmGun) this.vm.visible = false;
    sfx.meow(0.7, 0.8); // a sad, low meow
    const by = m.killer ? `Soaked by ${this.nameOf(m.killer)}` : 'The Bath Storm got you.';
    // Watch the cat that got you while you wait.
    this.spectate = m.killer && m.killer !== this.myId ? m.killer : null;
    if (!this.spectate || !this.remotes.get(this.spectate)?.alive) this.cycleSpectate();
    if (!m.final) {
      // Not out yet: a small banner with a countdown, no menu in the way.
      this.respawnAt = performance.now() + m.respawnIn * 1000;
      this.respawnBy = by;
      show(this.hud.respawn, true);
      this.updateRespawnBar();
      return;
    }
    show(this.hud.respawn, false);
    show(this.hud.click, false); show(this.hud.pause, false);
    document.exitPointerLock?.();
    this.showOutPanel(by);
  }

  showOutPanel(by) {
    const d = this.hud.death;
    clear(d);
    d.append(
      el('div', { class: 'panel' },
        el('h1', { text: this.mode === 'lastcat' ? 'Soaked! You are out 💦' : 'Out of lives! 💦' }),
        el('p', { text: by }),
        el('p', { class: 'big', text: `💦 ${this.me.kills || 0} soaks` }),
        el('p', { class: 'muted', text: this.mode === 'lastcat' ? 'Watch who becomes the Last Cat Standing!' : 'You can still win 👑 Cat King if nobody beats your soaks!' }),
        el('div', { class: 'actions' },
          el('button', { class: 'btn', text: '👀 Watch', onclick: () => { show(d, false); this.lock(); } }),
          el('button', { class: 'btn ghost', text: '🏠 Back to lobby', onclick: () => this.leave() }))));
    show(d, true);
  }

  updateRespawnBar() {
    const left = Math.max(0, Math.ceil((this.respawnAt - performance.now()) / 1000));
    const txt = `${this.respawnBy} · Back in ${left}s · ${this.livesText()}`;
    if (this.hud.respawn.textContent !== txt) this.hud.respawn.textContent = txt;
  }

  livesText() {
    if (this.koth) return '♾️ lives';
    return `${'❤️'.repeat(Math.max(0, this.lives))}${'🤍'.repeat(Math.max(0, this.maxLives - this.lives))}`;
  }

  onRespawn(m) {
    this.dead = false;
    this.spectate = null;
    this.perch = null; this.slowUntil = 0; this.slipUntil = 0;
    this.lives = m.lives;
    this.me.alive = true;
    this.pos.x = m.x; this.pos.y = m.y; this.pos.z = m.z; this.vy = 0;
    this.yaw = m.yaw; this.pitch = 0;
    this.vm.visible = true;
    show(this.hud.respawn, false);
    show(this.hud.death, false);
    this.shieldUntil = performance.now() + (m.shield || 0) * 1000;
    this.centerMsg(`Back in the fight! ${this.livesText()}  🛡️ ${m.shield}s shield`, 2200);
    sfx.meow(this.myBreed);
  }

  cycleSpectate() {
    const alive = [...this.remotes.values()].filter((r) => r.alive).map((r) => r.info.id);
    if (!alive.length) return;
    const i = alive.indexOf(this.spectate);
    this.spectate = alive[(i + 1) % alive.length];
  }

  onEnd(m) {
    this.ended = true;
    document.exitPointerLock?.();
    show(this.hud.death, false); show(this.hud.pause, false); show(this.hud.click, false); show(this.hud.respawn, false);
    const won = m.winner === this.myId;
    if (won) sfx.win();
    const king = m.standings[0];
    const e = this.hud.end;
    clear(e);
    const koth = m.mode === 'koth', last = m.mode === 'lastcat';
    const rows = m.standings.map((s) => el('tr', { class: s.id === this.myId ? 'me' : '' },
      el('td', { text: s.place === 1 ? '👑' : `#${s.place}` }), el('td', { text: s.id === this.myId ? `${s.name} (you)` : s.name }),
      el('td', { text: BREEDS[s.breed]?.name ?? '' }), ...(koth ? [el('td', { text: String(s.pts ?? 0) })] : []),
      el('td', { text: String(s.kills) }), el('td', { text: String(s.deaths) })));
    const label = koth ? 'KING OF THE HILL' : last ? 'LAST CAT STANDING' : m.mode === 'sniper' ? 'SNIPER KING' : 'CAT KING';
    const crown = koth ? '⛰️' : last ? '🐾' : m.mode === 'sniper' ? '🎯' : '👑';
    const stat = !king ? '' : koth ? `⭐ ${king.pts ?? 0} hill points` : last ? (king.lives > 0 ? '🏆 Stayed dry to the end!' : `💦 ${king.kills} soaks`) : `💦 ${king.kills} soaks`;
    const sub = won ? (koth ? 'You ruled the hill! 🐾' : last ? 'The last dry cat. Purrfect! 🐾' : 'The most soaks in the whole match. Long live the king! 🐾')
      : (koth ? 'Most hill points wins. Better luck next time, kitty.' : last ? 'Only one cat can stay dry. Better luck next time!' : 'Most soaks wins the crown. Better luck next time, kitty.');
    e.append(el('div', { class: 'panel wide king-panel' },
      el('div', { class: 'king-crown', text: crown }),
      el('div', { class: 'king-label', text: label }),
      el('h1', { class: 'gold', text: won ? 'YOU!' : (king ? king.name : '—') }),
      el('p', { class: 'big', text: stat }),
      el('p', { class: 'muted', text: sub }),
      el('table', { class: 'standings' },
        el('tr', {}, el('th', { text: 'Rank' }), el('th', { text: 'Cat' }), el('th', { text: 'Breed' }), ...(koth ? [el('th', { text: 'Points' })] : []),
          el('th', { text: 'Soaks' }), el('th', { text: 'Soaked' })), rows),
      el('div', { class: 'actions' },
        el('span', { class: 'muted small', text: 'Back to the lobby in a few seconds…' }),
        el('button', { class: 'btn', text: '🏠 Back to lobby now', onclick: () => this.leave() }))));
    show(e, true);
  }

  leave() {
    if (!this.ended) this.send({ t: 'match.leave' });
    this.dispose();
    this.onExit();
  }

  // ---------- loot ----------
  addLoot(l) {
    const mesh = makeLootMesh(l);
    mesh.position.set(l.x, l.y + 0.55, l.z);
    this.dyn.add(mesh);
    this.loot.set(l.id, { ...l, mesh, phase: Math.random() * 6 });
  }

  removeLoot(id) {
    const l = this.loot.get(id);
    if (!l) return;
    this.dyn.remove(l.mesh);
    this.loot.delete(id);
  }

  // ---------- projectiles & particles ----------
  spawnProjectile(origin, vel, type, owner) {
    const def = WEAPONS[type];
    const mesh = new THREE.Mesh(this.dropGeo, type === 'balloon' ? this.balloonMat : this.dropMat);
    mesh.scale.setScalar(def.size);
    mesh.position.copy(origin);
    this.dyn.add(mesh);
    this.projectiles.push({ mesh, vel: vel.clone(), grav: def.grav, life: def.life, type, owner, size: def.size });
  }

  splashFx(p, n = 8, power = 1, radius = 0) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(this.dropGeo, this.splashMat);
      const s = (0.04 + Math.random() * 0.07) * (radius ? 2.2 : 1);
      m.scale.setScalar(s);
      m.position.copy(p);
      this.dyn.add(m);
      const a = Math.random() * Math.PI * 2, up = 2 + Math.random() * 4;
      const sp = (1 + Math.random() * 3) * power * (radius ? radius / 2 : 1);
      this.particles.push({ mesh: m, vel: new THREE.Vector3(Math.cos(a) * sp, up * power, Math.sin(a) * sp), life: 0.5 + Math.random() * 0.3 });
    }
  }

  updateProjectiles(dt) {
    const keep = [];
    for (const pr of this.projectiles) {
      const steps = Math.max(1, Math.ceil(pr.vel.length() * dt / 0.5));
      const sdt = dt / steps;
      let hit = false;
      for (let s = 0; s < steps && !hit; s++) {
        pr.vel.y -= pr.grav * sdt;
        pr.mesh.position.addScaledVector(pr.vel, sdt);
        const p = pr.mesh.position;
        if (this.W.pointBlocked(p.x, p.y, p.z) || (p.y < this.W.WATER_LEVEL && this.W.inWater(p.x, p.z))) hit = true;
        else {
          for (const r of this.remotes.values()) {
            if (!r.alive || r.info.id === pr.owner) continue;
            const sc = BREEDS[r.info.breed].scale;
            if ((p.x - r.x) ** 2 + (p.z - r.z) ** 2 < (0.5 * sc + pr.size) ** 2 && p.y > r.y && p.y < r.y + 1.5 * sc) { hit = true; break; }
          }
          if (!hit && pr.owner !== this.myId && !this.dead) {
            if ((p.x - this.pos.x) ** 2 + (p.z - this.pos.z) ** 2 < 0.36 && p.y > this.pos.y && p.y < this.pos.y + 1.5 * this.scale) hit = true;
          }
        }
      }
      pr.life -= dt;
      if (hit && pr.type !== 'balloon') {
        this.splashFx(pr.mesh.position, pr.type === 'sniper' ? 14 : 6, 1);
        const d = pr.mesh.position.distanceTo(this.camera.position);
        if (d < 25 && Math.random() < 0.5) sfx.splash(Math.max(0.05, 0.4 - d / 60));
      }
      if (hit || pr.life <= 0) { this.dyn.remove(pr.mesh); continue; }
      // stretch droplet along its motion
      if (pr.type !== 'balloon') {
        pr.mesh.lookAt(pr.mesh.position.x + pr.vel.x, pr.mesh.position.y + pr.vel.y, pr.mesh.position.z + pr.vel.z);
        pr.mesh.scale.set(pr.size, pr.size, pr.size * 2.4);
      } else pr.mesh.rotation.x += dt * 6;
      keep.push(pr);
    }
    this.projectiles = keep;
    const pk = [];
    for (const p of this.particles) {
      p.life -= dt;
      p.vel.y -= 18 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.scale.multiplyScalar(0.97);
      if (p.life <= 0) { this.dyn.remove(p.mesh); continue; }
      pk.push(p);
    }
    this.particles = pk;
  }

  // ---------- shooting ----------
  tryFire() {
    const w = this.me.slots[this.me.slot];
    if (!w || this.dead || this.me.reloading) return;
    const def = WEAPONS[w.type];
    if (!def.auto && !this.mouseClicked) return;
    this.mouseClicked = false;
    if (this.matchTime < this.graceEnd) { this.centerMsg('Wait for the countdown!', 800); return; }
    const nowS = performance.now() / 1000;
    if (nowS - this.lastFire < def.interval) return;
    if (w.tank <= 0) {
      if (nowS - (this.lastEmpty || 0) > 0.6) {
        this.lastEmpty = nowS;
        this.send({ t: 'reload' });
        sfx.click();
      }
      return;
    }
    this.lastFire = nowS;
    w.tank--;
    this.me.using = null;
    this.send({ t: 'fire', yaw: this.yaw, pitch: this.pitch });
    // local visual projectiles
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const muzzle = new THREE.Vector3();
    if (this.vmGun && this.vm.visible) { this.vmGun.getWorldPosition(muzzle); muzzle.addScaledVector(fwd, 0.4); }
    else muzzle.copy(this.camera.position).addScaledVector(fwd, 0.5);
    const aimPt = this.camera.position.clone().addScaledVector(fwd, 35);
    for (let i = 0; i < def.pellets; i++) {
      const d = aimPt.clone().sub(muzzle).normalize();
      d.x += (Math.random() - 0.5) * 2 * def.spread; d.y += (Math.random() - 0.5) * 2 * def.spread; d.z += (Math.random() - 0.5) * 2 * def.spread;
      d.normalize().multiplyScalar(def.speed);
      this.spawnProjectile(muzzle, d, w.type, this.myId);
    }
    this.recoil = Math.min(1, this.recoil + (w.type === 'sniper' || w.type === 'shotgun' || w.type === 'balloon' ? 0.9 : 0.35));
    sfx.squirt(w.type, 0.8);
    this.renderHudSlots();
  }

  // ---------- main loop ----------
  frame() {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(() => this.frame());
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.time += dt;
    // smooth match clock between snapshots
    if (this.lastSnapRecv) this.matchTime = this.lastSnapTm + (now - this.lastSnapRecv) / 1000;
    this.update(dt, now);
    this.renderer.render(this.scene, this.camera);
  }

  update(dt, now) {
    if (!this.dead) this.updateMovement(dt);
    if (this.mouseDown && !this.dead && !this.paused) this.tryFire();
    this.sendT += dt;
    if (this.sendT >= SEND_RATE && !this.dead) {
      this.sendT = 0;
      this.send({ t: 'in', x: +this.pos.x.toFixed(3), y: +this.pos.y.toFixed(3), z: +this.pos.z.toFixed(3), yaw: +this.yaw.toFixed(4), pitch: +this.pitch.toFixed(4), sp: !!this.sprinting, mv: !!this.movingNow });
    }
    this.updateRemotes(dt, now);
    this.updateProjectiles(dt);
    this.updateLoot(dt);
    this.updateInteract();
    this.updateHill();
    this.props.update(dt, this.camera.position);
    this.updateCamera(dt);
    this.updateZoneVisual();
    this.ctx.env.update(dt, this.camera.position, this.time);
    this.updateHurtMarks(dt);
    this.updateFights(dt);
    if (!this.hud.bigmap.classList.contains('hidden') && (this.bigMapT += dt) > 0.1) { this.bigMapT = 0; this.drawBigMap(); } // live overview
    this.updateHud(dt);
    this.touch?.update();
  }

  updateMovement(dt) {
    const k = this.keys;
    const b = BREEDS[this.myBreed];
    let fwd = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0);
    let str = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
    let analog = 1;
    const t = this.touch;
    if (t && t.axis.mag > 0.12) { fwd = -t.axis.y; str = t.axis.x; analog = Math.min(1, t.axis.mag * 1.15); }
    const water = this.W.inWater(this.pos.x, this.pos.z);
    this.inWater = water;
    this.sprinting = (!!(k.ShiftLeft || k.ShiftRight) || !!t?.sprint) && fwd > 0 && !this.me.using && !this.aiming;
    let speed = PLAYER.baseSpeed * b.speed;
    if (this.sprinting) speed *= PLAYER.sprintMul;
    if (water) speed *= PLAYER.waterSpeedMul;
    if (this.me.boost > 0) speed *= ITEMS.catnip.boostMul;
    if (this.me.using) speed *= 0.5;
    if (this.aiming) speed *= 0.7;
    if (this.me.box) speed *= HIDE.boxSpeed;
    const nowMs = performance.now();
    if (this.slowUntil > nowMs) speed *= TRAPS.yarn.slowMul;
    speed *= analog;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    let mx = -sy * fwd + cy * str, mz = -cy * fwd - sy * str;
    if (this.slipUntil > nowMs) { mx = this.slipDir[0]; mz = this.slipDir[1]; speed = TRAPS.hair.slipSpeed; } // sliding, no control
    if (this.perch) { // sitting in a tree: you can look around and shoot, but not walk
      mx = 0; mz = 0;
      if (k.Space && !this.paused) { this.leavePerch(true); }
      else { this.pos.y = this.perch.y; this.vy = 0; this.movingNow = false; this.onGround = false; return; }
    }
    const l = Math.hypot(mx, mz);
    this.movingNow = l > 0;
    if (l > 0) { mx /= l; mz /= l; }
    this.pos.x += mx * speed * dt;
    this.pos.z += mz * speed * dt;
    if ((k.Space) && this.onGround && !this.paused && !this.me.box) { this.vy = water ? PLAYER.jumpVel * 0.7 : PLAYER.jumpVel; this.onGround = false; }
    this.vy -= PLAYER.gravity * dt;
    this.pos.y += this.vy * dt;
    this.W.resolveCollision(this.pos, PLAYER.radius * this.scale * 0.8);
    const g = this.W.groundY(this.pos.x, this.pos.z);
    if (this.pos.y <= g) { this.pos.y = g; this.vy = 0; this.onGround = true; }
    else if (this.onGround && this.vy <= 0 && this.pos.y - g < 0.6) { this.pos.y = g; this.vy = 0; } // walk down slopes
    else this.onGround = false;
    if (this.movingNow && this.onGround) {
      this.bob += dt * speed * 1.4;
      this.stepT += dt * speed;
      if (this.stepT > 2.6) { this.stepT = 0; sfx.step(water); }
    }
  }

  renderStateAt(renderTm, id) {
    const s = this.snaps;
    if (!s.length) return null;
    let a = null, b = null;
    for (let i = s.length - 1; i >= 0; i--) {
      if (s[i].tm <= renderTm) { a = s[i]; b = s[i + 1] || null; break; }
    }
    if (!a) a = s[0];
    const pa = a.map.get(id);
    if (!pa) return null;
    if (!b) return { x: pa[1], y: pa[2], z: pa[3], yaw: pa[4], pitch: pa[5] };
    const pb = b.map.get(id);
    if (!pb) return { x: pa[1], y: pa[2], z: pa[3], yaw: pa[4], pitch: pa[5] };
    const t = Math.max(0, Math.min(1, (renderTm - a.tm) / (b.tm - a.tm)));
    return { x: pa[1] + (pb[1] - pa[1]) * t, y: pa[2] + (pb[2] - pa[2]) * t, z: pa[3] + (pb[3] - pa[3]) * t, yaw: lerpAngle(pa[4], pb[4], t), pitch: pa[5] + (pb[5] - pa[5]) * t };
  }

  updateRemotes(dt, now) {
    const renderTm = this.lastSnapTm + (now - this.lastSnapRecv) / 1000 - INTERP_DELAY;
    for (const r of this.remotes.values()) {
      const st = this.renderStateAt(renderTm, r.info.id);
      if (!st) { r.cat.visible = false; continue; }
      const moved = Math.hypot(st.x - r.x, st.z - r.z);
      r.x = st.x; r.y = st.y; r.z = st.z; r.yaw = st.yaw; r.pitch = st.pitch;
      r.cat.position.set(st.x, st.y, st.z);
      r.cat.rotation.y = st.yaw;
      if (r.alive && r.respawnHide > 0) { r.respawnHide -= dt; r.cat.visible = false; r.tag.visible = false; continue; }
      // In a box: everyone sees a cardboard box (that sometimes walks around…)
      const boxed = r.alive && !!(r.flags & 128);
      if (boxed && !r.boxMesh) { r.boxMesh = makeBoxMesh(); this.dyn.add(r.boxMesh); }
      if (r.boxMesh) {
        r.boxMesh.visible = boxed;
        if (boxed) { r.boxMesh.position.set(st.x, st.y, st.z); r.boxMesh.rotation.y = st.yaw; }
      }
      if (boxed) { r.cat.visible = false; r.tag.visible = false; continue; }
      if (r.alive) {
        r.cat.visible = true;
        r.cat.userData.rig.rotation.z = 0;
        animateCat(r.cat, dt, moved > 0.005 || !!(r.flags & 2), 1, { pitch: st.pitch, using: !!(r.flags & 4) });
        r.tag.visible = !(r.flags & 64) && Math.hypot(st.x - this.camera.position.x, st.z - this.camera.position.z) < 45; // no name tag while hidden
      } else if (r.deadT > 0) {
        r.deadT += dt;
        r.tag.visible = false;
        r.cat.userData.rig.rotation.z = Math.min(Math.PI / 2, r.deadT * 4);
        if (r.deadT > 3) { r.cat.visible = false; r.deadT = 0; }
      } else r.cat.visible = false;
    }
  }

  updateLoot(dt) {
    this.nearWeapon = null;
    let bd = 3.0;
    for (const l of this.loot.values()) {
      l.phase += dt;
      const dx = l.x - this.pos.x, dz = l.z - this.pos.z;
      if (Math.abs(dx) > 70 || Math.abs(dz) > 70) { l.mesh.visible = false; continue; }
      l.mesh.visible = true;
      l.mesh.rotation.y += dt * 1.2;
      l.mesh.position.y = l.y + 0.55 + Math.sin(l.phase * 2.5) * 0.12;
      if (l.kind === 'weapon' && !this.dead) {
        const d = Math.hypot(dx, dz);
        if (d < bd) { bd = d; this.nearWeapon = l; }
      }
    }
  }

  updateCamera(dt) {
    const cam = this.camera;
    if (this.dead && this.spectate) {
      const r = this.remotes.get(this.spectate);
      if (r) {
        const back = 3.6, upY = 1.9;
        const tx = r.x + Math.sin(r.yaw) * back, tz = r.z + Math.cos(r.yaw) * back;
        const ty = Math.max(this.W.groundY(tx, tz) + 1, r.y + upY);
        cam.position.lerp(new THREE.Vector3(tx, ty, tz), Math.min(1, dt * 6));
        cam.lookAt(r.x, r.y + 1.2, r.z);
      }
      this.vm.visible = false;
      return;
    }
    if (this.dead) { cam.position.y += dt * 0.5; return; }
    cam.position.set(this.pos.x, this.pos.y + PLAYER.eyeHeight * this.scale + (this.inWater ? Math.sin(this.time * 2) * 0.05 : 0), this.pos.z);
    this.recoil = Math.max(0, this.recoil - dt * 5);
    cam.rotation.set(this.pitch + this.recoil * 0.04, this.yaw, 0, 'YXZ');
    // FOV for aiming / scope
    const w = this.me.slots[this.me.slot];
    const scope = this.aiming && w && WEAPONS[w.type].scope;
    const F = this.baseFov; // 🎛️ Settings → FOV (75 by default)
    const targetFov = scope ? 20 : this.aiming ? F * 0.77 : this.sprinting ? F + 7 : F;
    if (Math.abs(cam.fov - targetFov) > 0.1) { cam.fov += (targetFov - cam.fov) * Math.min(1, dt * 12); cam.updateProjectionMatrix(); }
    show(this.hud.scope, !!scope);
    this.hud.cross.classList.toggle('hidden', !!scope);
    this.vm.visible = !scope;
    // viewmodel pose
    const bobX = Math.sin(this.bob) * 0.02, bobY = Math.abs(Math.cos(this.bob)) * 0.02;
    const base = this.aiming ? new THREE.Vector3(0, -0.16, -0.42) : new THREE.Vector3(0.24, -0.24, -0.55);
    this.vm.position.lerp(new THREE.Vector3(base.x + bobX, base.y - bobY, base.z + this.recoil * 0.12), Math.min(1, dt * 14));
    let rotX = this.recoil * 0.25;
    if (this.me.reloading) rotX -= Math.sin(Math.min(1, this.me.reloading.p + 0.1) * Math.PI) * 0.9;
    if (this.me.using) rotX -= 0.9;
    this.vm.rotation.x += (rotX - this.vm.rotation.x) * Math.min(1, dt * 10);
    if (this.vmGun) {
      const ww = this.me.slots[this.me.slot];
      if (ww) this.vmGun.userData.tank.scale.y = Math.max(0.02, ww.tank / WEAPONS[ww.type].tank);
    }
  }

  updateZoneVisual() {
    const z = this.zone;
    const wall = this.ctx.env.zoneWall;
    if (!z || this.koth) { wall.visible = false; return; } // no Bath Storm in King of the Hill
    wall.visible = true;
    wall.position.set(z.cx, 30, z.cz);
    wall.scale.set(Math.max(0.1, z.r), 1, Math.max(0.1, z.r));
  }

  // ---------- HUD ----------
  centerMsg(text, ms = 1500) {
    const c = this.hud.center;
    c.textContent = text;
    c.classList.add('show');
    clearTimeout(this.centerT);
    this.centerT = setTimeout(() => c.classList.remove('show'), ms);
  }

  floater(pos, text, cls) {
    const d = el('div', { class: `floater ${cls}`, text });
    this.hud.floaters.append(d);
    this.floaters = this.floaters || [];
    this.floaters.push({ d, pos: pos.clone(), t: 0 });
  }

  renderHudSlots() {
    const s = this.hud.slots;
    clear(s);
    this.me.slots.forEach((w, i) => {
      const def = w && WEAPONS[w.type];
      s.append(el('div', { class: `slot ${i === this.me.slot ? 'active' : ''} ${def ? def.rarity : 'empty'}`, onpointerdown: (e) => { e.stopPropagation(); this.switchSlot(i); } },
        el('span', { class: 'key', text: String(i + 1) }),
        el('div', { class: 'name', text: def ? def.name : 'Empty paw' }),
        def ? el('div', { class: 'ammo' }, el('b', { text: String(w.tank) }), ` / ${def.tank} 💧`) : null));
    });
    const t = this.hud.treats;
    clear(t);
    for (const id of TREAT_IDS) {
      t.append(el('div', { class: `treat ${this.me.treats[id] ? '' : 'none'}`, title: ITEMS[id].name },
        el('span', { class: 'key', text: ITEMS[id].key }), `${TREAT_EMOJI[id]} ×${this.me.treats[id] || 0}`));
    }
    this.hud.reserve.textContent = `🧴 Water reserve ${Math.floor(this.me.reserve)} / ${this.me.maxReserve}`;
  }

  updateHud(dt) {
    const h = this.hud;
    const hpF = Math.max(0, this.me.hp / this.me.maxHp);
    h.hpfill.style.width = `${hpF * 100}%`;
    h.hpfill.className = hpF > 0.5 ? '' : hpF > 0.25 ? 'mid' : 'low';
    h.hptext.textContent = `${Math.max(0, Math.ceil(this.me.hp))} / ${this.me.maxHp}`;
    h.alive.textContent = `🐱 ${this.left} ${this.left === 1 ? 'cat' : 'cats'} left`;
    h.kills.textContent = `💦 ${this.me.kills || 0} soaks`;
    h.lives.textContent = this.livesText();
    show(h.lives, !this.koth && this.maxLives > 1);
    h.mtime.textContent = `⏱️ ${fmtTime(this.timeLeft)} left`;
    h.mtime.classList.toggle('warn', this.timeLeft <= 30);
    if (this.koth) {
      const hs = this.hillState, who = hs.holder === this.myId ? 'YOU hold it!' : hs.contested ? '⚔️ Contested!' : hs.holder ? `${this.nameOf(hs.holder)} holds it` : 'free';
      h.king.textContent = `⛰️ Hill: ${who} · ⭐ ${this.me.pts || 0}/${this.kothTarget}` + (this.kingId && this.kingId !== this.myId ? ` · Leader: ${this.nameOf(this.kingId)} ${this.kingKills}` : '');
    } else if (this.mode === 'lastcat') h.king.textContent = `🐾 Last Cat Standing · ${this.kingId ? `most soaks: ${this.kingId === this.myId ? 'YOU' : this.nameOf(this.kingId)} (${this.kingKills})` : 'stay dry!'}`;
    else h.king.textContent = this.kingId ? `👑 King: ${this.kingId === this.myId ? 'YOU' : this.nameOf(this.kingId)} (${this.kingKills})` : '👑 King: nobody yet';
    if (this.dead && this.respawnAt && !this.ended && this.lives > 0) this.updateRespawnBar();
    if (this.zone) {
      const z = this.zone;
      const outside = Math.hypot(this.pos.x - z.cx, this.pos.z - z.cz) > z.r;
      let txt;
      if (this.matchTime < this.graceEnd) txt = `Get ready… ${Math.ceil(this.graceEnd - this.matchTime)}`;
      else if (z.stage === 'wait') txt = `🛁 Bath Storm closes in ${fmtTime(z.left)}`;
      else if (z.stage === 'shrink') txt = `🛁 Bath Storm closing! ${fmtTime(z.left)}`;
      else txt = '🛁 Final circle!';
      if (this.koth) { h.zone.textContent = `⛰️ Hill moves in ${this.hillState.moveIn}s · no Bath Storm`; } else
      h.zone.textContent = txt + (outside && !this.dead ? '  ⚠️ YOU ARE IN THE STORM' : '');
      h.zone.classList.toggle('warn', outside && !this.dead);
    }
    h.poi.textContent = `📍 ${this.W.poiNameAt(this.pos.x, this.pos.z)} · ${WEATHER[this.weather].emoji}`;
    // prompts
    let prompt = '';
    if (!this.dead) {
      if (this.nearWeapon) {
        const def = WEAPONS[this.nearWeapon.type];
        prompt = `[E] Pick up ${def.name} (${this.nearWeapon.tank}/${def.tank})`;
      } else if (this.interactKind) {
        prompt = `[E] ${this.interactText}`;
      } else if (this.inWater) {
        const w = this.me.slots[this.me.slot];
        prompt = w && w.tank < WEAPONS[w.type].tank ? '💧 In the river! Press [R] to fill your water gun' : this.me.reserve < this.me.maxReserve ? '💧 Refilling your water reserve…' : '💧 All full of water!';
      } else {
        const w = this.me.slots[this.me.slot];
        if (w && w.tank === 0) prompt = this.me.reserve > 0 ? 'Out of water! Press [R] to reload' : 'Out of water! Find a river 🏞️ or a water bottle 🧴';
      }
    }
    if (this.touchMode) prompt = prompt.replace('[E] ', '✋ ').replace('Press [R]', 'Tap R 💧').replace('press [R]', 'tap R 💧');
    h.prompt.textContent = prompt;
    // hiding badge
    const hideTxt = this.dead ? '' : this.me.box ? '📦 In a box — shooting pops you out' : this.perch && this.me.hidden ? `🌳 Hidden up the ${this.W.climbName}` : this.me.hidden ? (this.W.def.bushKind === 'pumpkin' ? '🎃 Hidden behind a pumpkin' : this.W.def.bushKind === 'grass' ? '🌾 Hidden in the tall grass' : this.W.def.bushKind ? '🪴 Hidden in a plant' : '🌿 Hidden in a bush') : '';
    if (h.hide.textContent !== hideTxt) { h.hide.textContent = hideTxt; show(h.hide, !!hideTxt); }
    show(h.yarn, this.slowUntil > performance.now());
    h.prompt.classList.toggle('hidden', !prompt);
    // progress bar for reload / eating
    const prog = this.me.reloading || this.me.using;
    if (prog && !this.dead) {
      // advance locally between server updates
      prog.p = Math.min(1, (prog.p || 0) + dt / (prog.total || 1));
      show(h.progress, true);
      h.progress.querySelector('.fill').style.width = `${prog.p * 100}%`;
      h.progress.querySelector('span').textContent = this.me.reloading ? 'Filling tank…' : `Eating ${ITEMS[this.me.using.item].name}…`;
    } else show(h.progress, false);
    // tints
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 1.5);
    const outside = this.zone && Math.hypot(this.pos.x - this.zone.cx, this.pos.z - this.zone.cz) > this.zone.r && !this.dead;
    this.stormFlash = Math.max(outside ? 0.35 : 0, this.stormFlash - dt);
    h.watertint.style.opacity = String(this.hurtFlash * 0.8 + (this.inWater ? 0.12 : 0));
    h.stormtint.style.opacity = String(this.stormFlash);
    // floaters
    if (this.floaters) {
      const v = new THREE.Vector3();
      this.floaters = this.floaters.filter((f) => {
        f.t += dt;
        if (f.t > 0.9) { f.d.remove(); return false; }
        v.copy(f.pos); v.y += f.t * 1.2;
        v.project(this.camera);
        if (v.z > 1) { f.d.style.opacity = '0'; return true; }
        f.d.style.left = `${(v.x * 0.5 + 0.5) * innerWidth}px`;
        f.d.style.top = `${(-v.y * 0.5 + 0.5) * innerHeight}px`;
        f.d.style.opacity = String(1 - f.t / 0.9);
        return true;
      });
    }
    this.mmT = (this.mmT || 0) + dt;
    if (this.mmT > 0.1) { this.mmT = 0; this.drawMinimap(); }
  }

  drawMinimap() {
    // CS:GO-style radar: turns with you (your view is always up) or stays north-up (🎛️ Settings).
    const g = this.mm, S = 200, C = S / 2, VIEW = RADAR_VIEW[settings.radarZoom] || 110;
    const img = this.ctx.minimapImg, IS = img.width;
    const v = this.viewPos(), cx = v.x, cz = v.z;
    const rot = settings.radarRotate ? v.yaw : 0, cs = Math.cos(rot), sn = Math.sin(rot);
    const k = S / VIEW;
    const toPx = (wx, wz) => { const dx = wx - cx, dz = wz - cz; return [C + (dx * cs - dz * sn) * k, C + (dx * sn + dz * cs) * k]; };
    g.save();
    g.clearRect(0, 0, S, S);
    g.beginPath(); g.arc(C, C, C - 2, 0, Math.PI * 2); g.clip();
    g.fillStyle = '#6a5acd'; g.fillRect(0, 0, S, S);
    // the map picture, rotated around you (drawn a bit larger so the corners stay filled)
    const H = this.W.MAP_HALF, SZ = H * 2, BIG = VIEW * 1.5;
    g.save(); g.translate(C, C); g.rotate(rot);
    g.drawImage(img, ((cx - BIG / 2 + H) / SZ) * IS, ((cz - BIG / 2 + H) / SZ) * IS, (BIG / SZ) * IS, (BIG / SZ) * IS, -BIG / 2 * k, -BIG / 2 * k, BIG * k, BIG * k);
    g.restore();
    if (this.zone && !this.koth) this.drawZone(g, toPx, k);
    if (this.hill) this.drawHill(g, toPx, k, true);
    // N on the rim (north = -z)
    if (settings.radarRotate) {
      const [nx, ny] = toPx(cx, cz - 1000), d = Math.hypot(nx - C, ny - C) || 1;
      const px = C + ((nx - C) / d) * (C - 10), py = C + ((ny - C) / d) * (C - 10);
      g.fillStyle = '#1b1530cc'; g.beginPath(); g.arc(px, py, 8.5, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff'; g.font = 'bold 11px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('N', px, py + 1);
    }
    this.drawFights(g, toPx, true, C);
    // you, in the middle
    if (!this.dead) this.drawArrow(g, C, C, settings.radarRotate ? 0 : v.yaw, '#fff');
    g.restore();
    g.strokeStyle = '#1b1530'; g.lineWidth = 4;
    g.beginPath(); g.arc(C, C, C - 2, 0, Math.PI * 2); g.stroke();
  }

  /** 💥 gunfire and 💀 soaks. On the radar, fights off the edge are pinned to the rim with an arrow. */
  drawFights(g, toPx, rim, C) {
    if (!this.fights.size) return;
    const pulse = 0.5 + Math.sin(this.time * 10) * 0.5;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const f of this.fights.values()) {
      let [x, y] = toPx(f.x, f.z);
      const a = Math.min(1, f.t / 0.8);
      let pinned = false, ang = 0;
      if (rim) {
        const dx = x - C, dy = y - C, d = Math.hypot(dx, dy), max = C - 26; // inside the N badge's ring
        if (d > max) { x = C + (dx / d) * max; y = C + (dy / d) * max; pinned = true; ang = Math.atan2(dy, dx); }
      }
      g.globalAlpha = a;
      if (f.kind === 'kill') {
        g.font = `${rim ? 14 : 18}px system-ui`; g.fillText('💀', x, y);
      } else {
        g.fillStyle = f.kind === 'boom' ? 'rgba(255,90,90,0.85)' : 'rgba(255,159,28,0.9)';
        g.strokeStyle = '#1b1530'; g.lineWidth = 2;
        g.beginPath(); g.arc(x, y, (rim ? 4 : 6) + pulse * 2, 0, Math.PI * 2); g.fill(); g.stroke();
        g.strokeStyle = `rgba(255,210,63,${0.7 * (1 - pulse)})`; g.lineWidth = 2;
        g.beginPath(); g.arc(x, y, (rim ? 8 : 12) + pulse * 6, 0, Math.PI * 2); g.stroke();
      }
      if (pinned) { // little arrow pointing outwards: "the fight is further that way"
        g.save(); g.translate(x, y); g.rotate(ang);
        g.fillStyle = '#ffd23f'; g.beginPath(); g.moveTo(11, 0); g.lineTo(5, -4); g.lineTo(5, 4); g.closePath(); g.fill();
        g.restore();
      }
      g.globalAlpha = 1;
    }
  }

  drawZone(g, toPx, k) {
    const z = this.zone;
    g.fillStyle = 'rgba(120,80,255,0.35)';
    g.beginPath(); g.rect(-1000, -1000, 3000, 3000);
    const [zx, zz] = toPx(z.cx, z.cz);
    g.arc(zx, zz, Math.max(0, z.r * k), 0, Math.PI * 2, true);
    g.fill('evenodd');
    g.strokeStyle = '#fff'; g.lineWidth = 2;
    g.beginPath(); g.arc(zx, zz, Math.max(0, z.r * k), 0, Math.PI * 2); g.stroke();
    const [tx, tz] = toPx(z.tcx, z.tcz);
    g.setLineDash([5, 4]); g.strokeStyle = '#ffffffcc';
    g.beginPath(); g.arc(tx, tz, Math.max(0, z.tr * k), 0, Math.PI * 2); g.stroke();
    g.setLineDash([]);
  }

  drawHill(g, toPx, k, clampEdge) {
    let [x, y] = toPx(this.hill.x, this.hill.z);
    const S = 200, c = S / 2;
    if (clampEdge) { // off the minimap: pin it to the edge so you know where to go
      const dx = x - c, dy = y - c, d = Math.hypot(dx, dy), max = c - 12;
      if (d > max) { x = c + dx / d * max; y = c + dy / d * max; }
    }
    g.fillStyle = 'rgba(255,210,63,0.45)'; g.strokeStyle = '#ffd23f'; g.lineWidth = 3;
    g.beginPath(); g.arc(x, y, Math.max(6, this.hill.r * k), 0, Math.PI * 2); g.fill(); g.stroke();
    g.font = '14px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('⛰️', x, y);
  }

  drawArrow(g, x, y, yaw, color) {
    g.save(); g.translate(x, y); g.rotate(-yaw);
    g.fillStyle = color; g.strokeStyle = '#1b1530'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -8); g.lineTo(6, 6); g.lineTo(0, 3); g.lineTo(-6, 6); g.closePath();
    g.fill(); g.stroke(); g.restore();
  }

  drawBigMap() {
    // CS:GO-style overview: north-up, with a lettered grid so friends can call out "fight at C4!".
    const c = this.hud.bigmap.querySelector('canvas');
    const g = c.getContext('2d'), S = c.width;
    const H = this.W.MAP_HALF, SZ = H * 2;
    const toPx = (x, z) => [((x + H) / SZ) * S, ((z + H) / SZ) * S];
    g.drawImage(this.ctx.minimapImg, 0, 0, S, S);
    const N = 8, cell = S / N;
    g.strokeStyle = 'rgba(27,21,48,0.35)'; g.lineWidth = 1;
    for (let i = 1; i < N; i++) {
      g.beginPath(); g.moveTo(i * cell, 0); g.lineTo(i * cell, S); g.stroke();
      g.beginPath(); g.moveTo(0, i * cell); g.lineTo(S, i * cell); g.stroke();
    }
    g.font = 'bold 15px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i < N; i++) {
      for (const [t, x, y] of [[String.fromCharCode(65 + i), (i + 0.5) * cell, 12], [String(i + 1), 12, (i + 0.5) * cell]]) {
        g.lineWidth = 4; g.strokeStyle = 'rgba(27,21,48,0.8)'; g.strokeText(t, x, y);
        g.fillStyle = '#fff'; g.fillText(t, x, y);
      }
    }
    if (this.zone && !this.koth) this.drawZone(g, toPx, S / SZ);
    if (this.hill) this.drawHill(g, toPx, S / SZ, false);
    g.font = 'bold 13px system-ui'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    for (const p of this.W.POIS) {
      const [x, y] = toPx(p.x, p.z);
      g.lineWidth = 4; g.strokeStyle = '#1b1530'; g.strokeText(p.name, x, y);
      g.fillStyle = '#fff'; g.fillText(p.name, x, y);
    }
    this.drawFights(g, toPx, false, 0);
    const v = this.viewPos();
    if (!this.dead) { const [x, y] = toPx(v.x, v.z); this.drawArrow(g, x, y, v.yaw, '#ffde59'); }
    // where am I + legend
    const col = Math.floor(((v.x + H) / SZ) * N), row = Math.floor(((v.z + H) / SZ) * N);
    const here = `📍 You: ${String.fromCharCode(65 + Math.max(0, Math.min(N - 1, col)))}${Math.max(1, Math.min(N, row + 1))}`;
    const legend = `${here}   💥 gunfire   💀 soaked${this.koth ? '   ⛰️ hill' : ''}`;
    g.font = 'bold 14px system-ui'; g.textAlign = 'left'; g.textBaseline = 'middle';
    const w = g.measureText(legend).width + 20;
    g.fillStyle = 'rgba(27,21,48,0.75)'; g.fillRect(S - w - 8, S - 32, w, 24);
    g.fillStyle = '#fff'; g.fillText(legend, S - w + 2, S - 20);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    stopAmbient();
    this.props?.dispose();
    this.ctx.env.setWeather?.('clear');
    for (const f of this.fights.values()) f.el?.remove();
    this.fights.clear();
    for (const mk of this.hurtMarks) mk.el.remove();
    this.hurtMarks = [];
    for (const e of [this.hud.edgeL, this.hud.edgeR, this.hud.edgeB]) e.style.opacity = 0;
    cancelAnimationFrame(this.raf);
    document.removeEventListener('keydown', this.handlers.keydown);
    document.removeEventListener('keyup', this.handlers.keyup);
    document.removeEventListener('mousemove', this.handlers.mousemove);
    document.removeEventListener('mousedown', this.handlers.mousedown);
    document.removeEventListener('mouseup', this.handlers.mouseup);
    document.removeEventListener('wheel', this.handlers.wheel);
    document.removeEventListener('contextmenu', this.handlers.contextmenu);
    document.removeEventListener('pointerlockchange', this.handlers.lockchange);
    window.removeEventListener('blur', this.handlers.blur);
    document.exitPointerLock?.();
    this.touch?.dispose();
    this.scene.remove(this.dyn);
    this.camera.remove(this.vm);
    this.ctx.env.zoneWall.visible = false;
    clear(this.hud.floaters);
  }
}
