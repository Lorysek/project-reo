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
