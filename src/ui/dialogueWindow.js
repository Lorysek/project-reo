// Dialogue window (parchment, like the other windows): the NPC's name at the top, the text, and the choice buttons at the
// bottom. Any NPC with `dialogue` in CONFIG.npcs talks through it; the dialogue itself is data (data/dialogues.json): the
// first matching `entry` rule picks the opening node, a choice runs its actions (accept / turn in a quest, close) and then
// shows its `next` node or closes the window. It closes beyond CONFIG.npc.leaveRange, on death and with Esc; enemy AI pauses
// while it is open.
import { CONFIG } from '../config.js';
import { DIALOGUES } from '../quests/dialogues.js';
import { esc } from './itemText.js';

// ctx: { player, quests (quests/questSystem.js API), onToggle(open) }
export function createDialogueWindow({ player, quests, onToggle }, root = document.getElementById('dialog')) {
  const title = root.querySelector('.winhead h3'), text = root.querySelector('.say'), choicesEl = root.querySelector('.choices');
  let npc = null, dlg = null, node = null;

  function entryNode(D) {
    for (const r of D.entry) if (!r.quest || quests.state(r.quest) === r.state) return r.node;
    return null;
  }
  function show(id) {
    node = dlg.nodes[id]; if (!node) return close();
    text.textContent = node.text;
    choicesEl.innerHTML = node.choices.map((c, k) => `<button data-k="${k}">${esc(c.label)}</button>`).join('');
  }
  function choose(k) {
    const c = node?.choices[k]; if (!c) return;
    let closeNow = !c.next;
    for (const a of c.actions || []) { if (a.type === 'close') closeNow = true; else quests.runAction(a); }
    if (closeNow || !npc) close(); else show(c.next);
  }
  choicesEl.addEventListener('click', e => { const b = e.target.closest('button[data-k]'); if (b) choose(+b.dataset.k); });
  root.querySelector('.close').addEventListener('click', () => close());

  function open(n) {
    const D = DIALOGUES[n?.dialogue]; if (!D) return false;
    const start = entryNode(D); if (!start) return false;
    npc = n; dlg = D; n.interact(player);
    title.textContent = n.name; root.hidden = false; show(start); onToggle?.(true);
    return true;
  }
  function close() { if (!npc) return; npc = dlg = node = null; root.hidden = true; onToggle?.(false); }

  function update() {
    if (npc && (!player.alive || !npc.manager || Math.hypot(npc.x - player.x, npc.z - player.z) > CONFIG.npc.leaveRange)) close();
  }

  return { get isOpen() { return !!npc; }, get npc() { return npc; }, open, close, update, choose };
}
