// Short on-screen messages ("Game saved", "Game loaded" …) in the #toast element, and the small skill-gain log
// ("Sekery +0.1 (23.4)") in #skilllog: unobtrusive lines at the bottom right that fade after CONFIG.skills.messageTime.
import { CONFIG } from '../config.js';

export function createMessages(el = document.getElementById('toast')) {
  let timer = 0;
  return function notify(text, kind = 'ok') {
    el.textContent = text; el.dataset.kind = kind; el.classList.add('show');
    clearTimeout(timer); timer = setTimeout(() => el.classList.remove('show'), CONFIG.save.messageTime * 1000 * (kind === 'error' ? 1.8 : 1));
  };
}

export function createSkillLog(el = document.getElementById('skilllog')) {
  return function skillGain({ name, gain, value }) {
    const line = document.createElement('div'); line.textContent = `${name} +${gain.toFixed(1)} (${value.toFixed(1)})`;
    el.appendChild(line); while (el.children.length > 4) el.firstChild.remove();
    requestAnimationFrame(() => line.classList.add('show'));
    setTimeout(() => { line.classList.remove('show'); setTimeout(() => line.remove(), 400); }, CONFIG.skills.messageTime * 1000);
  };
}
