// Tiny synthesized sound effects (no audio files needed).
let ctx = null, master = null, noiseBuf = null;
import { BREEDS } from './config.js';

const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, String(v)); } catch { /* ignore */ } } };
let volume = Number(ls.get('cr_volume', 0.6));
let musicOn = ls.get('cr_music', '1') === '1';
let musicVol = Number(ls.get('cr_music_vol', 0.35));
let musicGain = null, ambGain = null;

function ensure() {
  if (ctx) return true;
  try {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = volume;
    master.connect(ctx.destination);
    musicGain = ctx.createGain(); musicGain.gain.value = 0; musicGain.connect(ctx.destination);
    ambGain = ctx.createGain(); ambGain.gain.value = 0; ambGain.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return true;
  } catch { return false; }
}

export function setVolume(v) { volume = v; ls.set('cr_volume', v); if (master) master.gain.value = v; }
export function getVolume() { return volume; }
export function unlockAudio() { if (ensure() && ctx.state === 'suspended') ctx.resume(); if (musicWanted) startMusic(); }
export function getMusicOn() { return musicOn; }
export function setMusicOn(on) { musicOn = !!on; ls.set('cr_music', musicOn ? '1' : '0'); if (musicOn && musicWanted) startMusic(); else if (!musicOn) fadeMusic(); }
export function getMusicVolume() { return musicVol; }
export function setMusicVolume(v) { musicVol = v; ls.set('cr_music_vol', v); if (musicGain && music.playing) musicGain.gain.setTargetAtTime(v * 0.5, ctx.currentTime, 0.05); }

function noise(dur, freq, q, gain, sweepTo, when = 0) {
  if (!ensure()) return;
  const t = ctx.currentTime + when;
  const src = ctx.createBufferSource(); src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
}

function tone(freq, dur, type = 'sine', gain = 0.2, to, when = 0, out = null, atAbs = null) {
  if (!ensure()) return;
  const t = atAbs ?? ctx.currentTime + when;
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(out || master); o.start(t); o.stop(t + dur + 0.05);
}

// ---------- cat voices: every breed meows differently ----------
// v = { p: pitch, len: length, wob: vibrato, growl: 0..1, nasal: 0..1 } (set in config.js BREEDS.*.meow)
function meowVoice(v, vol = 1, when = 0) {
  if (!ensure() || vol <= 0.01) return;
  const t = ctx.currentTime + when;
  const len = 0.42 * (v.len || 1), base = 560 * (v.p || 1);
  const o = ctx.createOscillator(); o.type = v.growl > 0.5 ? 'sawtooth' : 'triangle';
  // "mi-AA-ow": quick rise, hold, droop
  o.frequency.setValueAtTime(base * 0.8, t);
  o.frequency.exponentialRampToValueAtTime(base * 1.45, t + len * 0.28);
  o.frequency.exponentialRampToValueAtTime(base * 1.3, t + len * 0.6);
  o.frequency.exponentialRampToValueAtTime(base * 0.72, t + len);
  // vibrato
  const lfo = ctx.createOscillator(); lfo.frequency.value = 6 + (v.wob || 0) * 8;
  const lg = ctx.createGain(); lg.gain.value = base * 0.04 * (v.wob || 0.2);
  lfo.connect(lg).connect(o.frequency);
  // mouth: a filter that opens on "AA" and closes on "ow"
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 4 + (v.nasal || 0) * 8;
  f.frequency.setValueAtTime(base * 1.4, t);
  f.frequency.exponentialRampToValueAtTime(base * 4.5, t + len * 0.35);
  f.frequency.exponentialRampToValueAtTime(base * 1.2, t + len);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.22 * vol, t + 0.04);
  g.gain.setValueAtTime(0.2 * vol, t + len * 0.7);
  g.gain.exponentialRampToValueAtTime(0.001, t + len);
  o.connect(f).connect(g).connect(master);
  o.start(t); lfo.start(t); o.stop(t + len + 0.05); lfo.stop(t + len + 0.05);
  if (v.growl > 0) noise(len * 0.9, 300, 1.5, 0.12 * v.growl * vol, 180, when); // rumbly purr under it
}

// ---------- menu music: a small looping chiptune, made on the fly ----------
const music = { playing: false, timer: null, next: 0, step: 0 };
let musicWanted = false;
const BPM = 112, STEP = 60 / BPM / 2; // eighth notes
const CHORDS = [[48, 55, 64], [45, 52, 60], [41, 48, 57], [43, 50, 59]]; // C, Am, F, G
const MELODY = [72, 76, 79, 76, 74, 72, 69, 72, 72, 74, 76, 79, 81, 79, 76, -1,
  69, 72, 76, 72, 74, 72, 69, 67, 65, 69, 72, 69, 67, 71, 74, -1];
const midi = (n) => 440 * 2 ** ((n - 69) / 12);
function scheduleMusic() {
  while (music.next < ctx.currentTime + 0.35) {
    const s = music.step % 64, bar = Math.floor(s / 16) % 4, t = music.next;
    const ch = CHORDS[bar];
    if (s % 4 === 0) tone(midi(ch[0] - 12), STEP * 3.5, 'square', 0.07, null, 0, musicGain, t);
    if (s % 4 === 2) tone(midi(ch[0]), STEP * 1.5, 'square', 0.05, null, 0, musicGain, t);
    if (s % 2 === 1) tone(midi(ch[1 + ((s >> 1) & 1)] + 12), STEP * 0.9, 'triangle', 0.035, null, 0, musicGain, t);
    const m = MELODY[s % 32];
    if (s >= 16 && m > 0 && (s % 2 === 0 || s % 7 === 3)) tone(midi(m), STEP * 1.8, 'triangle', 0.07, null, 0, musicGain, t);
    if (s % 4 === 2) { // soft hi-hat
      const src = ctx.createBufferSource(); src.buffer = noiseBuf;
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 7000;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.05, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
      src.connect(hp).connect(g).connect(musicGain); src.start(t, Math.random() * 0.5); src.stop(t + 0.06);
    }
    music.next += STEP; music.step++;
  }
}
export function startMusic() {
  musicWanted = true;
  if (!musicOn || !ensure() || ctx.state !== 'running') return;
  musicGain.gain.cancelScheduledValues(ctx.currentTime);
  musicGain.gain.setTargetAtTime(musicVol * 0.5, ctx.currentTime, 0.4);
  if (music.playing) return;
  music.playing = true; music.next = ctx.currentTime + 0.05;
  music.timer = setInterval(scheduleMusic, 100); scheduleMusic();
}
function fadeMusic() {
  if (!ctx || !music.playing) return;
  musicGain.gain.cancelScheduledValues(ctx.currentTime);
  musicGain.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
  clearInterval(music.timer); music.playing = false;
}
export function stopMusic() { musicWanted = false; fadeMusic(); }
export function isMusicPlaying() { return music.playing; }

// ---------- weather sounds (rain, wind, night crickets) ----------
const amb = { nodes: [], timer: null };
export function startAmbient(kind) {
  stopAmbient();
  if (!kind || kind === 'clear' || !ensure()) return;
  const t = ctx.currentTime;
  ambGain.gain.cancelScheduledValues(t); ambGain.gain.setValueAtTime(0, t); ambGain.gain.linearRampToValueAtTime(1, t + 2);
  const loopNoise = (type, freq, q, gain) => {
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(f).connect(g).connect(ambGain); src.start();
    amb.nodes.push(src); return { f, g };
  };
  if (kind === 'rain') { loopNoise('lowpass', 3200, 0.5, 0.09); loopNoise('bandpass', 7000, 1, 0.03); }
  if (kind === 'fog') {
    const { f } = loopNoise('bandpass', 400, 2, 0.07);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.12; const lg = ctx.createGain(); lg.gain.value = 250;
    lfo.connect(lg).connect(f.frequency); lfo.start(); amb.nodes.push(lfo);
  }
  if (kind === 'night') {
    loopNoise('lowpass', 500, 0.5, 0.02);
    amb.timer = setInterval(() => { // crickets
      if (Math.random() < 0.6) for (let i = 0; i < 3; i++) tone(4200 + Math.random() * 300, 0.035, 'sine', 0.025, null, i * 0.07, ambGain);
    }, 700);
  }
}
export function stopAmbient() {
  for (const n of amb.nodes) { try { n.stop(); } catch { /* already stopped */ } }
  amb.nodes = []; clearInterval(amb.timer); amb.timer = null;
}

export const sfx = {
  squirt(type = 'pistol', vol = 1) {
    const big = type === 'shotgun' || type === 'balloon';
    noise(big ? 0.25 : 0.12, type === 'sniper' ? 2600 : big ? 900 : 1800, 1.2, 0.35 * vol, big ? 400 : 900);
    if (type === 'balloon') tone(300, 0.15, 'triangle', 0.15 * vol, 120);
  },
  splash(vol = 0.5) { noise(0.3, 1200, 0.8, 0.3 * vol, 300); },
  boom() { noise(0.6, 600, 0.6, 0.6, 120); tone(140, 0.4, 'sine', 0.3, 50); },
  hit(head) { tone(head ? 1500 : 1100, 0.08, 'square', 0.08); },
  hurt() { tone(520, 0.18, 'sawtooth', 0.08, 320); },
  pickup() { tone(880, 0.08, 'triangle', 0.15); tone(1320, 0.12, 'triangle', 0.12, null, 0.07); },
  reload() { noise(0.4, 600, 3, 0.2, 1400); },
  eat() { for (let i = 0; i < 3; i++) noise(0.06, 2500, 2, 0.15, null, i * 0.12); },
  /** meow('mainecoon') uses that breed's voice; meow(1.2) is a generic meow at that pitch. vol 0..1 (distance). */
  meow(who = 1, vol = 1) {
    const v = typeof who === 'string' ? (BREEDS[who]?.meow || { p: 1 }) : { p: Number(who) || 1, len: 1, wob: 0.3 };
    meowVoice(v, vol);
  },
  kill() { tone(660, 0.1, 'square', 0.12); tone(990, 0.2, 'square', 0.12, null, 0.1); },
  click() { tone(600, 0.05, 'triangle', 0.1); },
  win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.3, 'triangle', 0.18, null, i * 0.15)); },
  step(water) { if (water) noise(0.12, 900, 1, 0.08, 400); },
};
