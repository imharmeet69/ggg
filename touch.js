// Touch controls for phones and tablets: virtual joystick, drag-to-look, on-screen buttons.
import { el } from './dom.js';

// ---------- device detection & saved choice ----------
export function detectTouchDevice() {
  const coarse = matchMedia?.('(pointer: coarse)').matches;
  const fine = matchMedia?.('(any-pointer: fine)').matches;
  const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  const uaMobile = /Android|iPhone|iPad|iPod|Mobile|Tablet|Silk|Kindle/i.test(navigator.userAgent);
  // iPadOS reports itself as a Mac, but has touch points.
  const iPad = /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
  return uaMobile || iPad || (touch && coarse && !fine);
}

export function getControlSetting() {
  const s = localStorage.getItem('cr_controls');
  return s === 'pc' || s === 'mobile' ? s : 'auto';
}
export function setControlSetting(v) { localStorage.setItem('cr_controls', v); applyBodyClass(); }
export function getControlMode() {
  const s = getControlSetting();
  if (s !== 'auto') return s;
  return detectTouchDevice() ? 'mobile' : 'pc';
}
export function applyBodyClass() { document.body.classList.toggle('touch-mode', getControlMode() === 'mobile'); }

// ---------- on-screen controls ----------
const JOY_R = 55;

export class TouchControls {
  constructor(game, parent) {
    this.game = game;
    this.axis = { x: 0, y: 0, mag: 0 };
    this.sens = Number(localStorage.getItem('cr_tsens') || 0.0055);
    this.joy = null;  // { id, ox, oy }
    this.looks = new Map(); // pointerId -> { x, y }

    const btn = (cls, label, down, up) => {
      const b = el('div', { class: `tbtn ${cls}` }, el('span', { text: label }));
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation();
        b.classList.add('pressed');
        try { b.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        down?.(e);
      });
      const release = (e) => { b.classList.remove('pressed'); up?.(e); };
      b.addEventListener('pointerup', release);
      b.addEventListener('pointercancel', release);
      return b;
    };

    this.knobBase = el('div', { class: 'joy-base' }, this.knob = el('div', { class: 'joy-knob' }));
    // Fire: hold to shoot; dragging the finger on it also aims.
    this.fireBtn = btn('fire', '💦', (e) => {
      game.mouseDown = true; game.mouseClicked = true;
      if (game.dead) game.cycleSpectate(); else game.tryFire();
      this.looks.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }, (e) => { game.mouseDown = false; this.looks.delete(e.pointerId); });
    this.fireBtn.addEventListener('pointermove', (e) => this.lookMove(e));
    this.fireBtnL = btn('fire-left', '💦', (e) => { game.mouseDown = true; game.mouseClicked = true; if (!game.dead) game.tryFire(); },
      () => { game.mouseDown = false; });
    this.aimBtn = btn('aim', '🎯', () => { game.aiming = !game.aiming; });
    this.jumpBtn = btn('jump', '⤒', () => { game.keys.Space = true; }, () => { game.keys.Space = false; });
    this.reloadBtn = btn('reload', 'R 💧', () => game.send({ t: 'reload' }));
    this.pickBtn = btn('pick', '✋ Pick up', () => game.interact()); // context button: pick up / box / climb
    this.swapBtn = btn('swap', '🔄', () => game.switchSlot(game.me.slot === 0 ? 1 : 0));
    this.treatBtns = {
      fish: btn('treat', '🐟', () => game.useTreat('fish')),
      tuna: btn('treat', '🥫', () => game.useTreat('tuna')),
      catnip: btn('treat', '🍪', () => game.useTreat('catnip')),
    };
    for (const [k, b] of Object.entries(this.treatBtns)) b.append(this[`c_${k}`] = el('b', { class: 'count', text: '0' }));
    this.mapBtn = btn('small map', '🗺️', () => game.toggleBigMap());
    this.pauseBtn = btn('small pause', '⏸', () => game.showPause());
    this.nextBtn = btn('next', '👁 Watch next cat', () => game.cycleSpectate());
    // Always reachable while you're soaked (waiting to respawn or out of lives).
    this.leaveBtn = btn('small leave', '🏠 Lobby', () => game.leave());

    this.root = el('div', { id: 'touch' },
      this.knobBase,
      el('div', { class: 'treats-col' }, Object.values(this.treatBtns)),
      el('div', { class: 'top-btns' }, this.mapBtn, this.pauseBtn, this.leaveBtn),
      this.fireBtnL, this.fireBtn, this.aimBtn, this.jumpBtn, this.reloadBtn, this.swapBtn, this.pickBtn, this.nextBtn);
    parent.append(this.root);

    // Background touches: left side = joystick, right side = look around.
    this.onDown = (e) => {
      if (e.target !== this.root && e.target !== this.knobBase && e.target !== this.knob) return;
      e.preventDefault();
      if (e.clientX < innerWidth * 0.45 && !this.joy) {
        this.joy = { id: e.pointerId, ox: e.clientX, oy: e.clientY };
        this.knobBase.classList.add('active');
        this.knobBase.style.left = `${e.clientX}px`;
        this.knobBase.style.top = `${e.clientY}px`;
        this.knob.style.transform = 'translate(-50%, -50%)';
      } else {
        this.looks.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
      try { this.root.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    };
    this.onMove = (e) => {
      if (this.joy && e.pointerId === this.joy.id) {
        let dx = e.clientX - this.joy.ox, dy = e.clientY - this.joy.oy;
        const d = Math.hypot(dx, dy);
        if (d > JOY_R) { dx *= JOY_R / d; dy *= JOY_R / d; }
        this.axis = { x: dx / JOY_R, y: dy / JOY_R, mag: Math.min(1, d / JOY_R) };
        this.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
        this.knobBase.classList.toggle('sprint', d > JOY_R * 1.25 && dy < 0);
        this.sprint = d > JOY_R * 1.25 && dy < -JOY_R * 0.5;
      } else this.lookMove(e);
    };
    this.onUp = (e) => {
      if (this.joy && e.pointerId === this.joy.id) {
        this.joy = null; this.axis = { x: 0, y: 0, mag: 0 }; this.sprint = false;
        this.knobBase.classList.remove('active', 'sprint');
        this.knobBase.style.left = ''; this.knobBase.style.top = '';
        this.knob.style.transform = 'translate(-50%, -50%)';
      }
      this.looks.delete(e.pointerId);
    };
    this.root.addEventListener('pointerdown', this.onDown);
    this.root.addEventListener('pointermove', this.onMove);
    this.root.addEventListener('pointerup', this.onUp);
    this.root.addEventListener('pointercancel', this.onUp);
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  lookMove(e) {
    const l = this.looks.get(e.pointerId);
    if (!l) return;
    const g = this.game;
    const z = g.zoomFactor();
    g.yaw -= (e.clientX - l.x) * this.sens * z;
    g.pitch = Math.max(-1.45, Math.min(1.45, g.pitch - (e.clientY - l.y) * this.sens * z));
    l.x = e.clientX; l.y = e.clientY;
  }

  update() {
    const g = this.game;
    const dead = g.dead || g.ended;
    this.root.classList.toggle('dead', dead);
    this.pickBtn.classList.toggle('hidden', !g.interactKind || dead);
    const lbl = g.interactKind === 'weapon' ? '✋ Pick up' : g.interactKind === 'box' ? '📦 Hide' : g.interactKind === 'unbox' ? '📦 Get out'
      : g.interactKind === 'climb' ? '🌳 Climb' : g.interactKind === 'down' ? '🌳 Down' : '';
    if (lbl && this.pickBtn.firstChild?.nodeValue !== lbl) this.pickBtn.textContent = lbl;
    this.aimBtn.classList.toggle('on', g.aiming);
    for (const k of ['fish', 'tuna', 'catnip']) {
      const n = g.me.treats[k] || 0;
      if (this[`c_${k}`].textContent !== String(n)) this[`c_${k}`].textContent = String(n);
      this.treatBtns[k].classList.toggle('empty', n === 0);
    }
  }

  dispose() { this.root.remove(); }
}

// Fullscreen + landscape where the browser allows it (not supported on iPhone Safari).
export async function goFullscreenLandscape() {
  try {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  } catch { /* ignore */ }
  try { await screen.orientation?.lock?.('landscape'); } catch { /* ignore */ }
}
