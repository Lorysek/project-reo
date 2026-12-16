// Shops: what a merchant NPC sells (its `shop` in data/npcs.json), for the trade window (ui/tradeWindow.js).
// - A normal shop is CONFIG.merchants[shop] from data/merchants.csv: { stock: [{ id, price, stock }] }.
// - The test shop (data/config.json testShop.id, sold by the dev merchant "Zkušební kupec", npcs.json flag testMerchant) is
//   generated once at startup from the whole item registry (ITEMS: every weapon, armour, shield, food and misc item of the
//   data tables), so a new item shows up there with no extra change: every item except the currency, for testShop.price
//   zlaťáky, unlimited. It is grouped into testShop.sections: { sections: [{ title }], stock: [{ id, price, stock, section }] },
//   the stock ordered section by section.
import { CONFIG } from '../config.js';
import { ITEMS, CURRENCY } from './items.js';
import { WEAPON_CLASSES } from '../data/schema.js';

// Sort keys of a section (data/config.json testShop.sections[].sort; schema SHOP_SORTS): a number per item, low first
// ("-key": high first). An item the key does not apply to sorts after those it does.
const NA = Infinity;
const SORT_KEYS = {
  weaponClass: it => it.stats.weaponClass ? (WEAPON_CLASSES.indexOf(it.stats.weaponClass) + 1 || WEAPON_CLASSES.length + 1) : NA,
  damage: it => it.stats.damage ? (it.stats.damage[0] + it.stats.damage[1]) / 2 + it.stats.damage[1] * 1e-3 : NA,   // average, then max
  ar: it => it.stats.ar ?? NA,
  block: it => it.stats.baseBlock != null ? it.stats.baseBlock + (it.stats.skillBonus ?? 0) * 1e-3 : NA,
  foodCategory: it => { const c = it.stats.food?.category; if (!c) return NA; const i = CONFIG.food.categories.findIndex(o => o.id === c); return i < 0 ? CONFIG.food.categories.length : i; },
  hpBonus: it => it.stats.food?.hpBonus ?? NA,
  price: it => it.price ?? NA,
  weight: it => it.weight ?? NA,
  name: () => 0,   // the tie-break below
};
const byName = (a, b) => a.name.localeCompare(b.name, 'cs');

function comparator(keys = []) {
  const fns = (Array.isArray(keys) ? keys : []).filter(k => typeof k === 'string').map(k => { const desc = k.startsWith('-'), f = SORT_KEYS[k.replace(/^-/, '')]; return f && { f, desc }; }).filter(Boolean);
  return (a, b) => {
    for (const { f, desc } of fns) {
      const x = f(a), y = f(b); if (x === y) continue;
      if (x === NA) return 1; if (y === NA) return -1;   // not applicable: last, also when sorting high to low
      return desc ? y - x : x - y;
    }
    return byName(a, b) || (a.id < b.id ? -1 : 1);
  };
}

// The test shop from ITEMS and data/config.json testShop. A section takes the items whose type (and slot, when given)
// match; the first matching section wins. A section with neither (Ostatní) takes every item no other section took; without
// one, those items go into an "Ostatní" section added at the end, so a new item type never gets lost. Empty sections stay out.
export function buildTestShop(S = CONFIG.testShop) {
  const defs = (Array.isArray(S?.sections) ? S.sections : []).filter(d => d && typeof d === 'object'), groups = defs.map(() => []);   // bad entries: reported by data/load.js
  const price = Number.isFinite(S?.price) ? S.price : 1;
  const matches = (d, it) => (d.type != null || d.slot != null) && (d.type == null || d.type === it.type) && (d.slot == null || d.slot === it.slot);
  let rest = defs.findIndex(d => d.type == null && d.slot == null), extra = null;
  for (const it of Object.values(ITEMS)) {
    if (it.id === CURRENCY) continue;
    let k = defs.findIndex(d => matches(d, it));
    if (k < 0) { if (rest < 0) { rest = defs.length; extra = { title: 'Ostatní' }; groups.push([]); } k = rest; }
    groups[k].push(it);
  }
  const all = extra ? [...defs, extra] : defs, sections = [], stock = [];
  all.forEach((d, k) => {
    if (!groups[k].length) return;
    const section = sections.push({ title: String(d.title ?? '') }) - 1;
    for (const it of groups[k].sort(comparator(d.sort))) stock.push({ id: it.id, price, stock: null, section });
  });
  return { sections, stock };
}

const TEST_SHOP = CONFIG.testMerchant ? buildTestShop() : null;   // built once at startup (no rand)

// The shop of a merchant NPC's `shop` id, or null.
// Selling to a merchant: the price the hero gets per piece (data/config.json trade.sellRatio of the item's price, rounded,
// at least 1 zlaťák), and whether an NPC buys the item (npcs.json buys: "all", or a list of item types; missing = buys nothing).
export const sellPrice = it => Math.max(1, Math.round((it?.price || 0) * CONFIG.trade.sellRatio));
export function merchantBuys(npc, it) {
  const b = CONFIG.npcs.find(d => d.id === npc?.key)?.buys;
  return !!it && (b === 'all' || (Array.isArray(b) && b.includes(it.type)));
}
export const getShop = id => (TEST_SHOP && id === CONFIG.testShop.id ? TEST_SHOP : CONFIG.merchants[id]) || null;
