// Quest logic over the data in quests/quests.js. Quest records live in gameState.quests (saved):
//   { [quest id]: { state: 'active' | 'readyToTurnIn' | 'completed', progress: [count per objective] } }
// A quest without a record is 'available' (once every quest it `requires` is completed).
// Only kills made while a quest is active count toward it. When every objective is done the quest becomes
// 'readyToTurnIn' and its readyMessage shows once; turning it in gives the reward (into the pack even when that makes the hero
// overweight; an item that finds no cell drops in a bag at his feet) and completes it.
// Pure reads (questState, questProgress, giverMarker) work on gameState alone, so entities can use them (the NPC marker).
import { CONFIG } from '../config.js';
import { gameState } from '../state/gameState.js';
import { combatEvents, createEmitter } from '../utils/events.js';
import { getItem, makeItem } from '../items/items.js';
import { QUESTS } from './quests.js';

export const questRecord = id => gameState.quests[id] || null;
export function questState(id) {
  const Q = QUESTS[id]; if (!Q) return null;
  const r = questRecord(id); if (r) return r.state;
  return (Q.requires || []).every(q => questRecord(q)?.state === 'completed') ? 'available' : 'locked';
}
// [{ label, have, need, done }] for the journal
export const questProgress = id => (QUESTS[id]?.objectives || []).map((o, k) => {
  const have = Math.min(o.count, questRecord(id)?.progress?.[k] ?? 0); return { label: o.label, have, need: o.count, done: have >= o.count };
});
// The marker above a quest giver (by NPC id): 'ready' (something to turn in) > 'available' > 'active' > null (nothing more)
export function giverMarker(npcId) {
  const st = Object.keys(QUESTS).filter(id => QUESTS[id].giver === npcId).map(questState);
  return st.includes('readyToTurnIn') ? 'ready' : st.includes('available') ? 'available' : st.includes('active') ? 'active' : null;
}
export const npcName = npcId => CONFIG.npcs.find(n => n.id === npcId)?.name ?? npcId;

// ctx: { player, inventory (items/inventory.js API: give), notify(text, kind) }
export function createQuestSystem({ player, inventory, notify }) {
  const events = createEmitter();   // 'changed' (any quest state or progress)
  const changed = id => events.emit('changed', id);

  function accept(id) {
    if (questState(id) !== 'available') return false;
    gameState.quests[id] = { state: 'active', progress: QUESTS[id].objectives.map(() => 0) };
    notify(`Nový úkol: ${QUESTS[id].title}`);
    changed(id); return true;
  }
  function checkDone(id) {
    const r = questRecord(id); if (r?.state !== 'active' || !questProgress(id).every(o => o.done)) return;
    r.state = 'readyToTurnIn'; notify(QUESTS[id].readyMessage || `Úkol splněn: ${QUESTS[id].title}`);
  }
  function turnIn(id) {
    if (questState(id) !== 'readyToTurnIn') return false;
    const Q = QUESTS[id]; gameState.quests[id].state = 'completed';
    for (const [itemId, n] of Q.reward?.items || []) {
      inventory.give(makeItem(itemId, n));
      notify(`Získáno: ${n}× ${getItem(itemId)?.name ?? itemId}`);
    }
    changed(id); return true;
  }

  // kills by the hero count toward every active quest with a matching 'kill' objective
  combatEvents.on('death', ({ entity, killer }) => {
    if (killer !== player || entity.type !== 'enemy') return;
    for (const [id, Q] of Object.entries(QUESTS)) {
      const r = questRecord(id); if (r?.state !== 'active') continue;
      let hit = false;
      Q.objectives.forEach((o, k) => { if (o.type === 'kill' && o.enemyType === entity.state.enemyType && (r.progress[k] || 0) < o.count) { r.progress[k] = (r.progress[k] || 0) + 1; hit = true; } });
      if (hit) { checkDone(id); changed(id); }
    }
  });

  // Dialogue actions (quests/dialogues.js)
  function runAction(a) {
    if (a.type === 'acceptQuest') return accept(a.quest);
    if (a.type === 'turnInQuest') return turnIn(a.quest);
    return false;
  }

  // the quests for the journal: tab 'active' (active + ready to turn in) or 'completed'
  const list = tab => Object.keys(QUESTS).filter(id => { const s = questState(id); return tab === 'completed' ? s === 'completed' : s === 'active' || s === 'readyToTurnIn'; });

  return { events, accept, turnIn, runAction, list, state: questState, progress: questProgress };
}
