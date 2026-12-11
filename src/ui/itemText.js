// Item tooltip text shared by the character window and the trade window: the kind of item and its stat lines.
import { CLASS_NAMES, SLOT_NAMES } from '../items/items.js';
import { heroSkill, skillName } from '../combat/skills.js';
import { armorReduction } from '../combat/defense.js';
import { foodCategory } from '../items/food.js';

const fmt = (v, d = 1) => v.toFixed(d);
const pct = v => `${Math.round(v * 100)} %`;
export const kg = v => `${v < 10 ? v.toFixed(2).replace(/0$/, '') : v.toFixed(1)} kg`;
export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// "zbraň", "zbroj · hruď", "jídlo" …
export function itemTypeName(it) {
  const t = { weapon: 'zbraň', shield: 'štít', armor: 'zbroj', food: 'jídlo', misc: 'předmět' }[it.type] || 'předmět';
  return it.type === 'armor' ? `${t} · ${SLOT_NAMES[it.slot].toLowerCase()}` : t;
}

// The stat lines of an item (n = the stack's count, for the weight line)
export function itemStatLines(it, n = 1) {
  const s = it.stats, L = [];
  if (it.type === 'weapon') L.push(`Poškození ${s.damage[0]}–${s.damage[1]} · švih ${s.swingTime} s · dosah ${s.reach}`, `Třída: ${CLASS_NAMES[s.weaponClass]} (${skillName(s.weaponClass)} ${fmt(heroSkill(s.weaponClass))})`);
  if (it.type === 'armor') L.push(`AR ${s.ar} · snížení zásahu ${pct(armorReduction(s.ar))} (${SLOT_NAMES[it.slot].toLowerCase()})`);
  if (it.type === 'shield') L.push(`Blok ${pct(s.baseBlock)} + ${pct(s.skillBonus)} × Blokování`, `Teď: ${fmt((s.baseBlock + heroSkill('blocking') / 100 * s.skillBonus) * 100)} %`);
  if (s.food) L.push(`+${s.food.hpBonus} max. zdraví na ${Math.round(s.food.duration / 60)} min${s.food.regenBonus ? ` · regenerace +${s.food.regenBonus}/s` : ''}`,
    `Kategorie: ${(foodCategory(it.id)?.name ?? '').toLowerCase()} · stejné jídlo obnoví čas, jiné z kategorie ho nahradí`);
  L.push(it.stackable ? `Počet ${n} · váha ${kg(it.weight * n)} (${kg(it.weight)} / ks)` : `Váha ${kg(it.weight)}`);
  return L;
}
