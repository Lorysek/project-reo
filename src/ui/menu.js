// The Esc menu (#menu): Resume, Save, Load, Export save, Import save, Data tables (tables.html in a new tab), under Debug the
// World benchmark (tools/worldbench.html in a new tab), New game (asks, then opens the character creation).
// The game pauses while it is open.
export function setupMenu(saves, onNewGame, el = document.getElementById('menu')) {
  const fileInput = el.querySelector('input[type=file]');
  const newBtn = el.querySelector('[data-action=new]'), newLabel = newBtn.textContent;
  let open = false, armed = 0;
  const disarm = () => { clearTimeout(armed); armed = 0; newBtn.textContent = newLabel; newBtn.classList.remove('armed'); };
  const show = v => { open = v; el.hidden = !v; disarm(); if (v) el.querySelector('button')?.focus(); };
  const actions = {
    resume: () => show(false),
    save: () => { saves.save(); show(false); },
    load: () => { saves.load(); show(false); },
    export: () => saves.exportFile(),
    import: () => fileInput.click(),
    tables: () => window.open('tables.html', '_blank', 'noopener'),
    worldbench: () => window.open('tools/worldbench.html', '_blank', 'noopener'),   // debug: the world-size benchmark (DESIGN.md §35)
    new: () => {   // two clicks: the first one asks, the second one (within 4 s) opens the character creation
      if (!armed) { newBtn.textContent = 'Delete the save and start over?'; newBtn.classList.add('armed'); armed = setTimeout(disarm, 4000); return; }
      show(false); onNewGame();
    },
  };
  el.addEventListener('click', e => { const a = e.target.closest('button')?.dataset.action; if (a) actions[a](); else if (e.target === el) show(false); });
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files[0]; fileInput.value = ''; if (!f) return;
    if (await saves.importFile(f)) show(false);
  });
  return { get isOpen() { return open; }, toggle: () => show(!open), close: () => show(false) };
}
