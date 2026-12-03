// Short on-screen messages ("Game saved", "Game loaded" …) in the #toast element.
import { CONFIG } from '../config.js';

export function createMessages(el = document.getElementById('toast')) {
  let timer = 0;
  return function notify(text, kind = 'ok') {
    el.textContent = text; el.dataset.kind = kind; el.classList.add('show');
    clearTimeout(timer); timer = setTimeout(() => el.classList.remove('show'), CONFIG.save.messageTime * 1000 * (kind === 'error' ? 1.8 : 1));
  };
}
