// The game's data, loaded once at startup (top-level await: every module that imports config.js waits for it).
// Files: /data/*.csv and /data/*.json (data/load.js reads and checks them; data/README.md explains them).
// Problems go to the console and to the F3 debug panel (dataProblems); a missing or broken config.json stops the game
// with the message on the loading screen.
import { loadGameData } from './load.js';

export const DATA = await loadGameData(new URL('../../data/', import.meta.url));

const problems = [];
// Every data problem as one line (errors first); later checks (src/config.js) add theirs with dataError.
export const dataProblems = () => problems;
export function dataError(file, where, msg) {
  const text = `data/${file}${where ? ` – ${where}` : ''}: ${msg}`;
  problems.push({ level: 'error', text }); console.error(`Data error: ${text}`);
}
for (const e of DATA.errors) { problems.push({ level: 'error', text: e.text }); console.error(`Data error: ${e.text}`); }
for (const w of DATA.warnings) { problems.push({ level: 'warning', text: w.text }); console.warn(`Data warning: ${w.text}`); }

if (DATA.fatal) {
  const el = typeof document !== 'undefined' && document.getElementById('loading');
  if (el) { el.style.whiteSpace = 'pre-wrap'; el.style.color = '#A8442E'; el.textContent = `The game data could not be loaded:\n${DATA.errors.map(e => e.text).join('\n')}`; }
  throw new Error('data/config.json is missing or invalid');
}
