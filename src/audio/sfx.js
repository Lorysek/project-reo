// Synthesized sound effects (Web Audio, no sound files). The context starts on the first user gesture,
// as browsers require; until then (or with CONFIG.audio.volume 0) the effects are silent.
import { CONFIG } from '../config.js';

let ac = null, noise = null;
function ctx() {
  if (ac || !CONFIG.audio.volume) return ac;
  try { ac = new AudioContext(); } catch { return null; }
  noise = ac.createBuffer(1, ac.sampleRate * .25, ac.sampleRate);
  const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return ac;
}
addEventListener('pointerdown', () => { const a = ctx(); if (a?.state === 'suspended') a.resume(); }, { once: false, passive: true });

function out(gain) { const a = ac; if (!a || a.state !== 'running') return null; const o = a.createGain(); o.gain.value = CONFIG.audio.volume * gain; o.connect(a.destination); return o; }
function tone(o, type, f0, f1, len, vol, t0 = 0) {   // a pitched knock gliding f0 → f1
  const a = ac, t = a.currentTime + t0, s = a.createOscillator(), g = a.createGain(); s.type = type;
  s.frequency.setValueAtTime(f0, t); s.frequency.exponentialRampToValueAtTime(f1, t + len * .8);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + len); s.connect(g).connect(o); s.start(t); s.stop(t + len + .02);
}
function burst(o, type, freq, q, len, vol, t0 = 0) {   // a filtered noise burst
  const a = ac, t = a.currentTime + t0, n = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(); n.buffer = noise;
  f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + len);
  n.connect(f).connect(g).connect(o); n.start(t); n.stop(t + len + .01);
}

// A blow that breaks through a block: a sharp wooden crack, then a deep heavy thud.
export function playCrunch(gain = 1) {
  const o = out(gain); if (!o) return;
  burst(o, 'highpass', 1800, .7, .05, .9); burst(o, 'lowpass', 600, .8, .18, .8, .02);
  tone(o, 'triangle', 140, 42, .26, 1, .015);
}
// A parry (blade on blade, no shield): a short metallic ring.
export function playClang(gain = 1) {
  const o = out(gain); if (!o) return;
  burst(o, 'highpass', 3000, .7, .02, .6);
  tone(o, 'sine', 1320, 1250, .3, .35); tone(o, 'sine', 1975, 1900, .22, .22); tone(o, 'triangle', 640, 600, .12, .25);
}
// Armour pierced (armorPen against worn armour): the rattle of rings or leather giving way, with a dull thud.
export function playPierce(gain = 1) {
  const o = out(gain); if (!o) return;
  burst(o, 'bandpass', 3600, 2.5, .07, .7); burst(o, 'bandpass', 2400, 3, .05, .5, .03);
  tone(o, 'triangle', 160, 60, .14, .7);
}

// A dull wooden "thunk": a low pitched knock plus a short low-passed noise burst.
export function playThunk(gain = 1) {
  const a = ac; if (!a || a.state !== 'running') return;
  const t = a.currentTime, v = CONFIG.audio.volume * gain, out = a.createGain(); out.gain.value = v; out.connect(a.destination);
  const o = a.createOscillator(), og = a.createGain(); o.type = 'triangle';
  o.frequency.setValueAtTime(190, t); o.frequency.exponentialRampToValueAtTime(70, t + .12);
  og.gain.setValueAtTime(.9, t); og.gain.exponentialRampToValueAtTime(.001, t + .16); o.connect(og).connect(out); o.start(t); o.stop(t + .18);
  const n = a.createBufferSource(), f = a.createBiquadFilter(), ng = a.createGain(); n.buffer = noise;
  f.type = 'lowpass'; f.frequency.value = 900; ng.gain.setValueAtTime(.7, t); ng.gain.exponentialRampToValueAtTime(.001, t + .09);
  n.connect(f).connect(ng).connect(out); n.start(t); n.stop(t + .1);
}
