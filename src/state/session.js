// Save system wiring: save / load / new game / export / import on top of save.js, autosave every
// CONFIG.save.autosaveInterval seconds and when the page is hidden, and loading the stored save at start.
import { CONFIG } from '../config.js';
import { gameState, replaceGameState } from './gameState.js';
import { SaveError, buildSave, clearSave, downloadSave, hasSave, readSaveFile, readStoredSave, writeSave } from './save.js';

// entities: EntityManager; notify(text, kind): on-screen message; onStateApplied(): after a load / new game (camera snap …);
// canSave(): false while there is nothing to save yet (the hero is being created): no autosave, no save on hiding the page;
// beforeSave(): bring derived data into gameState first (the exploration mask)
export function createSaveSystem({ scene, entities, notify, onStateApplied, canSave = () => true, beforeSave }) {
  let sinceSave = 0;
  const reason = e => e instanceof SaveError ? e.message : String(e?.message || e);

  function apply(state) {
    replaceGameState(state);
    entities.applyState(scene);
    onStateApplied?.();
  }

  function save({ auto = false, quiet = false } = {}) {
    beforeSave?.(); const ok = writeSave(buildSave(entities)); sinceSave = 0;
    if (!quiet) notify(ok ? (auto ? 'Game saved (auto)' : 'Game saved') : 'Saving failed: storage is not available', ok ? 'ok' : 'error');
    return ok;
  }

  function load() {
    try {
      const state = readStoredSave();
      if (!state) { notify('No saved game', 'error'); return false; }
      apply(state); sinceSave = 0; notify('Game loaded'); return true;
    } catch (e) { notify('Could not load the save: ' + reason(e), 'error'); return false; }
  }

  // hero = { sex, name, appearance } from the creation dialog (omitted: the default male hero)
  function newGame(hero = {}) {
    clearSave();
    apply({ player: { ...entities.player.spawn, ...hero } });   // fresh state; the player back at the start
    sinceSave = 0; notify('New game');
  }

  function exportFile() { beforeSave?.(); const name = downloadSave(buildSave(entities)); notify('Save exported: ' + name); }

  async function importFile(file) {
    try {
      const state = await readSaveFile(file);
      apply(state); save({ quiet: true }); notify('Save imported'); return true;
    } catch (e) { notify('Could not import the save: ' + reason(e), 'error'); return false; }
  }

  // At start: load the stored save if there is one. A broken save is reported and left in storage (and a new game starts).
  function loadOnStart() { return hasSave() ? load() : false; }   // → whether a save was loaded

  // Per frame (real time, also while paused): autosave.
  function update(dt) {
    sinceSave += dt;
    if (sinceSave >= CONFIG.save.autosaveInterval && canSave()) save({ auto: true });
  }

  // Save when the page is hidden (tab switched, window minimised, page closed).
  addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && canSave()) save({ quiet: true }); });

  return { save, load, newGame, exportFile, importFile, loadOnStart, update, get gameState() { return gameState; } };
}
