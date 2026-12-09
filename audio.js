// Tiny synthesized sound effects (no audio files needed).
let ctx = null, master = null, noiseBuf = null;
let volume = Number(localStorage.getItem('cr_volume') ?? 0.6);

function ensure() {
  if (ctx) return true;
  try {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = volume;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return true;
  } catch { return false; }
}

export function setVolume(v) { volume = v; localStorage.setItem('cr_volume', v); if (master) master.gain.value = v; }
export function getVolume() { return volume; }
export function unlockAudio() { if (ensure() && ctx.state === 'suspended') ctx.resume(); }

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

function tone(freq, dur, type = 'sine', gain = 0.2, to, when = 0) {
  if (!ensure()) return;
  const t = ctx.currentTime + when;
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.05);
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
  meow(pitch = 1) { tone(700 * pitch, 0.12, 'triangle', 0.18, 1000 * pitch); tone(1000 * pitch, 0.35, 'triangle', 0.18, 520 * pitch, 0.1); },
  kill() { tone(660, 0.1, 'square', 0.12); tone(990, 0.2, 'square', 0.12, null, 0.1); },
  click() { tone(600, 0.05, 'triangle', 0.1); },
  win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.3, 'triangle', 0.18, null, i * 0.15)); },
  step(water) { if (water) noise(0.12, 900, 1, 0.08, 400); },
};
