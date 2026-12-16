// Item tooltip text shared by the character window and the trade window: the kind of item and its stat lines.
import { CLASS_NAMES, MATERIAL_NAMES, SLOT_NAMES } from '../items/items.js';
import { heroSkill, skillName } from '../combat/skills.js';
import { armorReduction } from '../combat/defense.js';
import { foodCategory } from '../items/food.js';
import { CONFIG } from '../config.js';

const fmt = (v, d = 1) => v.toFixed(d);
const pct = v => `${Math.round(v * 100)} %`;
export const kg = v => `${v < 10 ? v.toFixed(2).replace(/0$/, '') : v.toFixed(1)} kg`;
export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// "zbraň · obouruční", "zbroj · hruď", "jídlo" …
export function itemTypeName(it) {
  const t = { weapon: 'zbraň', shield: 'štít', armor: 'zbroj', food: 'jídlo', misc: 'předmět', trophy: 'trofej' }[it.type] || 'předmět';
  if (it.type === 'armor') return `${t} · ${SLOT_NAMES[it.slot].toLowerCase()}`;
  if (it.type === 'weapon') return it.stats.hands >= 2 ? `${t} · obouruční` : it.stats.dualWield ? `${t} · i do levé ruky` : t;
  return t;
}
// "bronz · stupeň 2" (weapons, armour, shields with a material)
export const materialLine = it => it.material ? `Materiál: ${MATERIAL_NAMES[it.material] ?? it.material} · stupeň ${it.tier ?? 0}` : null;

// The stat lines of an item (n = the stack's count, for the weight line)
export function itemStatLines(it, n = 1) {
  const s = it.stats, L = [];
  if (it.type === 'weapon') {
    L.push(`Poškození ${s.damage[0]}–${s.damage[1]} · švih ${s.swingTime} s · dosah ${s.reach}`, `Třída: ${CLASS_NAMES[s.weaponClass]} (${skillName(s.weaponClass)} ${fmt(heroSkill(s.weaponClass))})`,
      [`průraz ${pct(s.armorPen || 0)}`, s.blockedDamage && `přes blok ${pct(s.blockedDamage)}`, s.parryBonus && `kryt +${pct(s.parryBonus)}`].filter(Boolean).join(' · '));
    if (s.hands >= 2) L.push('Obouruční: se štítem ani druhou zbraní ji nelze nosit');
    else if (s.dualWield) L.push(`Do obou rukou: údery se střídají po ${fmt(s.swingTime * CONFIG.combat.dualWield.interval, 2)} s, každý za ${pct(CONFIG.combat.dualWield.damage)} poškození`);
  }
  if (it.type === 'armor') L.push(`AR ${s.ar} · snížení zásahu ${pct(armorReduction(s.ar))} (${SLOT_NAMES[it.slot].toLowerCase()})`);
  if (it.type === 'shield') L.push(`Blok ${pct(s.baseBlock)} + ${pct(s.skillBonus)} × Blokování · odolnost ${pct(s.breakResist || 0)}`, `Teď: ${fmt((s.baseBlock + heroSkill('blocking') / 100 * s.skillBonus) * 100)} % · zbraň přes blok projde jen z ${pct(1 - (s.breakResist || 0))}`);
  const m = materialLine(it); if (m) L.push(m);
  if (s.food) L.push(`+${s.food.hpBonus} max. zdraví na ${Math.round(s.food.duration / 60)} min${s.food.regenBonus ? ` · regenerace +${s.food.regenBonus}/s` : ''}`,
    `Kategorie: ${(foodCategory(it.id)?.name ?? '').toLowerCase()} · stejné jídlo obnoví čas, jiné z kategorie ho nahradí`);
  L.push(it.stackable ? `Počet ${n} · váha ${kg(it.weight * n)} (${kg(it.weight)} / ks)` : `Váha ${kg(it.weight)}`);
  return L;
}
