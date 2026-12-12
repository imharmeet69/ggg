// Player settings (saved on this device): crosshair, field of view, sensitivity,
// graphics quality and sound. Used by the menu ⚙️ Settings panel and the pause screen.
import { el } from './dom.js';
import { getVolume, setVolume, getMusicOn, setMusicOn, getMusicVolume, setMusicVolume } from './audio.js';
import { detectTouchDevice } from './touch.js';

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, String(v)); } catch { /* private mode */ } },
};
const num = (k, d, lo, hi) => { const n = Number(store.get(k, d)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

export const CROSSHAIR_STYLES = { circle: '◯ Circle', dot: '• Dot', cross: '✚ Cross', t: '┬ T' };
export const CROSSHAIR_COLORS = { '#ffffff': 'White', '#7dff5a': 'Green', '#ffe14d': 'Yellow', '#5ec8ff': 'Blue', '#ff6fae': 'Pink' };
export const GRAPHICS = { auto: 'Auto', high: 'High', low: 'Low (old phones)' };
export const RADAR_ZOOM = { near: 'Near', normal: 'Normal', far: 'Far' };
export const RADAR_VIEW = { near: 70, normal: 110, far: 160 }; // metres shown across the radar
const ONOFF = { on: 'On', off: 'Off' };

export const settings = {
  get crosshair() {
    const style = store.get('cr_xh_style', 'circle');
    const color = store.get('cr_xh_color', '#ffffff');
    return {
      style: Object.hasOwn(CROSSHAIR_STYLES, style) ? style : 'circle',
      color: Object.hasOwn(CROSSHAIR_COLORS, color) ? color : '#ffffff',
      size: num('cr_xh_size', 22, 12, 44),
    };
  },
  get fov() { return num('cr_fov', 75, 60, 100); },
  get sens() { return num('cr_sens', 0.0022, 0.0006, 0.006); },
  get tsens() { return num('cr_tsens', 0.0055, 0.002, 0.014); },
  /** Radar turns with you (CS:GO style) or stays north-up. */
  get radarRotate() { return store.get('cr_radar_rot', 'on') !== 'off'; },
  get radarZoom() { const z = store.get('cr_radar_zoom', 'normal'); return Object.hasOwn(RADAR_ZOOM, z) ? z : 'normal'; },
  /** Show far-away gunfire and soaks on the radar, big map and around the crosshair. */
  get fightMarks() { return store.get('cr_fightmarks', 'on') !== 'off'; },
  get graphics() { const g = store.get('cr_gfx', 'auto'); return Object.hasOwn(GRAPHICS, g) ? g : 'auto'; },
  /** 'high' or 'low', with Auto resolved for this device. */
  get quality() {
    const g = this.graphics;
    if (g !== 'auto') return g;
    const weak = (navigator.hardwareConcurrency || 4) <= 4 || (navigator.deviceMemory || 4) <= 3;
    return detectTouchDevice() && weak ? 'low' : 'high';
  },
};

/** Draws the crosshair element in the chosen style, colour and size. */
export function applyCrosshair(elm) {
  if (!elm) return;
  const c = settings.crosshair;
  for (const s of Object.keys(CROSSHAIR_STYLES)) elm.classList.toggle(`xh-${s}`, s === c.style);
  elm.style.setProperty('--xh-color', c.color);
  elm.style.setProperty('--xh-size', `${c.size}px`);
}

/**
 * Builds the settings controls. opts.onChange(key) is called after a change,
 * opts.touch says whether to show touch sensitivity (true/false/'both').
 */
export function buildSettings(opts = {}) {
  const onChange = opts.onChange || (() => {});
  const box = el('div', { class: 'settings' });
  const row = (label, ...kids) => el('label', { class: 'field set-row' }, el('span', { text: label }), ...kids);
  const seg = (choices, current, key, cb) => {
    const wrap = el('div', { class: 'seg' });
    for (const [v, text] of Object.entries(choices)) {
      wrap.append(el('button', {
        type: 'button', text, class: v === current ? 'active' : '',
        onclick: () => { store.set(key, v); [...wrap.children].forEach((b) => b.classList.toggle('active', b.textContent === text)); cb?.(v); onChange(key); },
      }));
    }
    return wrap;
  };
  const slider = (key, min, max, step, value, cb, fmt) => {
    const out = el('span', { class: 'set-val', text: fmt ? fmt(value) : String(value) });
    const inp = el('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value) });
    inp.oninput = () => { store.set(key, inp.value); out.textContent = fmt ? fmt(Number(inp.value)) : inp.value; cb?.(Number(inp.value)); onChange(key); };
    return el('span', { class: 'set-slider' }, inp, out);
  };

  // --- crosshair with a live preview
  const preview = el('div', { class: 'xh-preview' }, el('div', { class: 'xh' }));
  const redraw = () => applyCrosshair(preview.firstChild);
  redraw();
  const c = settings.crosshair;
  box.append(el('h3', { text: '🎯 Crosshair' }),
    el('div', { class: 'set-xh' }, preview, el('div', { class: 'set-xh-ctl' },
      row('Style', seg(CROSSHAIR_STYLES, c.style, 'cr_xh_style', redraw)),
      row('Colour', (() => {
        const wrap = el('div', { class: 'swatches' });
        for (const [hex, name] of Object.entries(CROSSHAIR_COLORS)) {
          const b = el('button', {
            type: 'button', title: name, class: `swatch-btn ${hex === c.color ? 'active' : ''}`,
            onclick: () => { store.set('cr_xh_color', hex); [...wrap.children].forEach((x) => x.classList.toggle('active', x.title === name)); redraw(); onChange('cr_xh_color'); },
          });
          b.style.background = hex; // set via script: inline style attributes are blocked by the page's security policy
          wrap.append(b);
        }
        return wrap;
      })()),
      row('Size', slider('cr_xh_size', 12, 44, 1, c.size, redraw, (v) => `${v}px`)))));

  // --- view & aim
  box.append(el('h3', { text: '👀 View & aim' }),
    row('Field of view (FOV)', slider('cr_fov', 60, 100, 1, settings.fov, null, (v) => `${v}°`)));
  if (opts.touch !== true) box.append(row('Mouse sensitivity', slider('cr_sens', 0.0006, 0.006, 0.0001, settings.sens, null, (v) => `${Math.round(v * 10000) / 10}`)));
  if (opts.touch) box.append(row('Touch look sensitivity', slider('cr_tsens', 0.002, 0.014, 0.0005, settings.tsens, null, (v) => `${Math.round(v * 1000) / 1}`)));

  // --- map & radar
  box.append(el('h3', { text: '🗺️ Map & radar' }),
    row('Radar turns with me', seg(ONOFF, settings.radarRotate ? 'on' : 'off', 'cr_radar_rot')),
    row('Radar zoom', seg(RADAR_ZOOM, settings.radarZoom, 'cr_radar_zoom')),
    row('Show far-away fights', seg(ONOFF, settings.fightMarks ? 'on' : 'off', 'cr_fightmarks')),
    el('p', { class: 'muted small', text: '💥 = a cat shooting more than 30 m away, 💀 = a cat got soaked there. Shown on the radar, the big map (M) and around your crosshair.' }));

  // --- graphics
  if (!opts.inGame) {
    box.append(el('h3', { text: '🖥️ Graphics' }),
      row('Quality', seg(GRAPHICS, settings.graphics, 'cr_gfx')),
      el('p', { class: 'muted small', text: 'Low = smoother on old phones (no shadows, fewer bushes, shorter view). Auto picks Low on weak phones. Applies from the next match.' }));
  }

  // --- sound
  const mus = el('input', { type: 'checkbox', checked: getMusicOn() });
  mus.onchange = () => { setMusicOn(mus.checked); onChange('cr_music'); };
  const vol = el('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(getVolume()) });
  vol.oninput = () => { setVolume(Number(vol.value)); onChange('cr_volume'); };
  const mvol = el('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(getMusicVolume()) });
  mvol.oninput = () => { setMusicVolume(Number(mvol.value)); onChange('cr_music_vol'); };
  box.append(el('h3', { text: '🔊 Sound' }),
    row('Sound effects', el('span', { class: 'set-slider' }, vol)),
    el('label', { class: 'field set-row' }, el('span', { text: '🎵 Menu music' }), mus),
    row('Music volume', el('span', { class: 'set-slider' }, mvol)));
  return box;
}
