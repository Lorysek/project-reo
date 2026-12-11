// Quest journal (Q, the "Úkoly" button beside "Postava", Esc or × closes it): two tabs, "Aktivní" (active and ready to turn
// in) and "Dokončené". The quests are listed on the left; the selected one is shown on the right: title, giver and place,
// description, objectives with progress ("Zabití bandité: 2 / 4", a checkmark when done), the reward with item icons, and
// the current step. Everything comes from quests/quests.js and gameState.quests; it re-renders when a quest changes.
// Enemy AI pauses while it is open.
import { QUESTS } from '../quests/quests.js';
import { npcName } from '../quests/questSystem.js';
import { getItem } from '../items/items.js';
import { esc } from './itemText.js';

// ctx: { quests (quests/questSystem.js API), icons (item id → data URL), onToggle(open) }
export function createJournal({ quests, icons, onToggle }, root = document.getElementById('journal')) {
  const list = root.querySelector('.qlist'), detail = root.querySelector('.qdetail'), tabs = [...root.querySelectorAll('.tabs button')];
  let open = false, tab = 'active', sel = null;

  function render() {
    tabs.forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    const ids = quests.list(tab);
    if (!ids.includes(sel)) sel = ids[0] ?? null;
    list.innerHTML = ids.length ? ids.map(id => `<button data-id="${id}" class="${id === sel ? 'on' : ''}">${esc(QUESTS[id].title)}` +
      `${quests.state(id) === 'readyToTurnIn' ? '<i title="Splněno">✓</i>' : ''}</button>`).join('')
      : `<div class="empty">${tab === 'active' ? 'Žádné rozpracované úkoly.' : 'Zatím žádné dokončené úkoly.'}</div>`;
    detail.innerHTML = sel ? questHtml(sel) : '';
  }
  function questHtml(id) {
    const Q = QUESTS[id], st = quests.state(id);
    const objectives = quests.progress(id).map(o => `<li class="${o.done ? 'done' : ''}"><span class="chk">${o.done ? '✓' : ''}</span>${esc(o.label)}: ${o.have} / ${o.need}</li>`).join('');
    const reward = (Q.reward?.items || []).map(([iid, n]) => `<div class="rw" title="${esc(getItem(iid)?.name ?? iid)}"><img src="${icons[iid] || ''}" alt="" draggable="false"><span>${n}× ${esc(getItem(iid)?.name ?? iid)}</span></div>`).join('');
    const step = st === 'completed' ? 'Dokončeno' : Q.steps?.[st] ?? '';
    return `<h4>${esc(Q.title)}</h4><div class="giver">${esc(npcName(Q.giver))}, ${esc(Q.location)}</div>` +
      `<p>${esc(Q.description)}</p>` +
      `<div class="sub">Cíle</div><ul class="obj">${objectives}</ul>` +
      (reward ? `<div class="sub">Odměna</div><div class="rewards">${reward}</div>` : '') +
      (step ? `<div class="sub">${st === 'completed' ? 'Stav' : 'Další krok'}</div><div class="step${st === 'readyToTurnIn' ? ' ready' : ''}">${esc(step)}</div>` : '');
  }

  tabs.forEach(b => b.addEventListener('click', () => { tab = b.dataset.tab; sel = null; render(); }));
  list.addEventListener('click', e => { const b = e.target.closest('button[data-id]'); if (b) { sel = b.dataset.id; render(); } });
  root.querySelector('.close').addEventListener('click', () => close());
  quests.events.on('changed', () => { if (open) render(); });

  function show() { if (open) return; open = true; root.hidden = false; render(); onToggle?.(true); }
  function close() { if (!open) return; open = false; root.hidden = true; onToggle?.(false); }
  return { get isOpen() { return open; }, open: show, close, toggle: () => (open ? close() : show()), render };
}
