// The balance test's viewer (tools/balance.html): shows a tools/results/balance_*.json written by tools/balance.js.
// The run list comes from the dev server (GET /api/results?prefix=balance_); any result file can also be opened from disk.
const $ = id => document.getElementById(id);
const S = { J: null, set: 'data', tab: 'matrix', f: { arm: '', tier: '', type: '', shield: '', tactic: '', food: 'hungry', skill: '25', group: '' } };
const ARMS = ['starter', 'leather', 'bronze', 'iron', 'steel'], TIERS = ['wood', 'bronze', 'iron', 'steel'];
const TYPES = ['club', 'sax', 'sword', 'axe', 'bearded', 'mace', 'greatsword', 'greataxe', 'warhammer', 'dual'], TACTICS = ['stand', 'hitrun', 'stand+m', 'hitrun+m'];
const SUFFIX = { sax: 'sax', sword: 'sword', axe: 'axe', bearded: 'bearded_axe', mace: 'mace', greatsword: 'greatsword', greataxe: 'greataxe', warhammer: 'warhammer', dual: 'sax' };
const weaponId = (tier, type) => tier === 'wood' ? 'wooden_club' : `${tier}_${SUFFIX[type]}`;
const GROUP_NAMES = { bandit: 'Bandité', game: 'Zvěř a dobytek', predator: 'Šelmy' };
const CA = '#257de0', CB = '#f47230';

const cls = r => !r ? null : r.win >= .8 && r.kill != null && r.kill < 60 ? 'green' : r.win < .4 || r.kill == null || r.kill > 120 ? 'red' : 'orange';
const CLS = { green: 'g', orange: 'o', red: 'r' }, CNAME = { green: '● zvládne', orange: '▲ riskantní', red: '✕ nezvládne' }, ORDER = ['red', 'orange', 'green'];
const P = v => v == null ? '–' : `${Math.round(v * 100)} %`, SEC = v => v == null ? '–' : `${v.toFixed(v < 10 ? 1 : 0)} s`, F = (v, d = 1) => v == null ? '–' : (+v).toFixed(d);
const SIGNED = v => v == null ? '–' : `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v * 100))} %`;
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const parse = k => { const [arm, tier, t, tac, food, skill, scen] = k.split('|'); return { arm, tier, type: t.replace('+s', ''), shield: t.endsWith('+s'), tactic: tac, food, skill: +skill, scen, row: k.slice(0, k.lastIndexOf('|')) }; };
const N = () => S.J.names, tn = t => N().type[t] || t, armN = a => N().armor[a], tierN = t => N().tier[t], tacN = t => N().tactic[t] || t;
const rowName = r => `${N().weapons[weaponId(r.tier, r.type)]}${r.type === 'dual' ? ' ×2' : ''}${r.shield ? ' + ' + N().shield[r.arm] : ''}`;
const scenName = id => S.J.scenarios.find(s => s.id === id)?.name || id;
const hasProposal = () => !!S.J?.sets.proposal;
const aSet = () => S.set !== 'data' && hasProposal() ? 'proposal' : 'data';

/* ---------- tooltip ---------- */
const tip = $('tip');
function showTip(html, e) { tip.innerHTML = html; tip.style.display = 'block'; const w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = Math.min(innerWidth - w - 8, e.clientX + 14) + 'px'; tip.style.top = Math.min(innerHeight - h - 8, e.clientY + 14) + 'px'; }
document.addEventListener('mousemove', e => { const t = e.target.closest?.('[data-tip]'); if (!t) { tip.style.display = 'none'; return; } showTip(t.dataset.tip, e); });

/* ---------- loading ---------- */
async function init() {
  let files = [];
  try { const r = await fetch('/api/results?prefix=balance_'); if (r.ok) files = (await r.json()).files || []; } catch { /* no dev server */ }
  $('file').innerHTML = files.length ? files.map(f => `<option>${esc(f)}</option>`).join('') : '<option value="">(no saved runs found: open a file)</option>';
  $('file').onchange = () => $('file').value && loadUrl('results/' + $('file').value);
  $('pick').onchange = async () => { const f = $('pick').files[0]; if (f) show(JSON.parse(await f.text())); };
  $('set').onclick = e => { const b = e.target.closest('button'); if (!b || b.disabled) return; S.set = b.dataset.v; render(); };
  $('tabs').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.tab = b.dataset.t; render(); };
  const want = new URLSearchParams(location.search).get('file') || files[0];
  if (want) loadUrl('results/' + want);
}
async function loadUrl(u) { $('err').textContent = 'Loading…'; try { const r = await fetch(u); if (!r.ok) throw new Error(r.status + ' ' + r.statusText); show(await r.json()); } catch (e) { $('err').textContent = `Cannot load ${u}: ${e.message}`; } }
function show(J) { S.J = J; $('err').textContent = ''; if (!hasProposal() && S.set !== 'data') S.set = 'data'; render(); }

function render() {
  const J = S.J; if (!J) return;
  for (const b of $('set').children) { b.classList.toggle('on', b.dataset.v === S.set); b.disabled = b.dataset.v !== 'data' && !hasProposal(); }
  for (const b of $('tabs').children) b.classList.toggle('on', b.dataset.t === S.tab);
  for (const s of document.querySelectorAll('section[id^=t-]')) s.classList.toggle('hidden', s.id !== 't-' + S.tab);
  const M = J.meta;
  $('meta').innerHTML = `${esc(M.name)} · ${esc(M.localDate)} · ${M.cells.data.toLocaleString('en')} cells, up to ${M.n} fights a cell (${M.fights.data.toLocaleString('en')} fights), seed ${M.seed}, ` +
    `${(M.seconds / 60).toFixed(1)} min on ${M.workers} threads · fed = ${M.fed.foods.map(esc).join(' + ')} (+${M.fed.hp} HP)` + (hasProposal() ? ` · <b>with a proposal</b> (${J.proposal.changes.length} changes)` : ' · no proposal in this run') + (M.quick ? ' · <b>quick run</b>' : '');
  ({ matrix, summary, tiers, styles, wild, eco, sens })[S.tab]();
}

/* ---------- the matrix ---------- */
function sourceSets() {
  const J = S.J, sk = S.f.skill;
  if (sk === '0') return { a: J.sets.skill0, b: null, label: 'skill 0' };
  if (sk === '50') return { a: J.sets.skill50, b: null, label: 'skill 50' };
  if (S.set === 'proposal' && hasProposal()) return { a: J.sets.proposal, b: null };
  if (S.set === 'delta' && hasProposal()) return { a: J.sets.data, b: J.sets.proposal };
  return { a: J.sets.data, b: null };
}
function filters() {
  const f = S.f, opt = (k, label, vals, names) => `<label class="f">${label} <select data-k="${k}"><option value="">all</option>${vals.map(v => `<option value="${v}"${f[k] === v ? ' selected' : ''}>${esc(names(v))}</option>`).join('')}</select></label>`;
  const skills = ['25', ...(S.J.sets.skill0 ? ['0'] : []), ...(S.J.sets.skill50 ? ['50'] : [])];
  $('filters').innerHTML = opt('arm', 'Armour', ARMS, armN) + opt('tier', 'Weapon tier', TIERS, tierN) + opt('type', 'Weapon', TYPES, tn) +
    opt('shield', 'Shield', ['1', '0'], v => v === '1' ? 'with shield' : 'without') + opt('tactic', 'Tactic', TACTICS, tacN) + opt('food', 'Food', ['hungry', 'fed'], v => v === 'fed' ? 'fed' : 'hungry') +
    `<label class="f">Skill <select data-k="skill">${skills.map(s => `<option${f.skill === s ? ' selected' : ''}>${s}</option>`).join('')}</select></label>` +
    opt('group', 'Enemies', ['bandit', 'game', 'predator'], g => GROUP_NAMES[g]) + `<button id="reset">Reset filters</button>`;
  $('filters').onchange = e => { const k = e.target.dataset.k; if (!k) return; S.f[k] = e.target.value; matrix(); };
  $('reset').onclick = () => { S.f = { arm: '', tier: '', type: '', shield: '', tactic: '', food: 'hungry', skill: '25', group: '' }; matrix(); };
}
function matrix() {
  filters();
  const { a, b, label } = sourceSets(), f = S.f;
  if (!a) { $('hmwrap').innerHTML = '<p class="note">This run has no cells for that skill level.</p>'; return; }
  const rows = new Map();
  for (const k of Object.keys(a)) { const p = parse(k); if (!rows.has(p.row)) rows.set(p.row, p); }
  const list = [...rows.values()].filter(r => (!f.arm || r.arm === f.arm) && (!f.tier || r.tier === f.tier) && (!f.type || r.type === f.type) && (!f.shield || r.shield === (f.shield === '1'))
    && (!f.tactic || r.tactic === f.tactic) && (!f.food || r.food === f.food))
    .sort((x, y) => ARMS.indexOf(x.arm) - ARMS.indexOf(y.arm) || TIERS.indexOf(x.tier) - TIERS.indexOf(y.tier) || TYPES.indexOf(x.type) - TYPES.indexOf(y.type) || (y.shield - x.shield)
      || TACTICS.indexOf(x.tactic) - TACTICS.indexOf(y.tactic) || x.food.localeCompare(y.food));
  const scens = S.J.scenarios.filter(s => !f.group || s.group === f.group);
  let html = `<table class="hm"><thead><tr><th class="rowh">Loadout${label ? ` · ${label}` : ''}${b ? ' · Δ proposal − data' : ''}</th>` +
    scens.map((s, i) => `<th class="scen${i && s.group !== scens[i - 1].group ? ' gsep' : ''}" title="${esc(s.name)}"><div>${esc(s.name)}</div></th>`).join('') + '</tr></thead><tbody>';
  let last = '', cnt = { green: 0, orange: 0, red: 0 }, changed = 0;
  for (const r of list) {
    const g = `${r.arm}|${r.tier}`;
    if (g !== last) { html += `<tr class="grp"><td colspan="${scens.length + 1}">${esc(armN(r.arm))} zbroj · ${esc(tierN(r.tier))}</td></tr>`; last = g; }
    html += `<tr><td class="rh">${esc(rowName(r))}<span class="t">${esc(tacN(r.tactic))} · ${r.food === 'fed' ? 'najedený' : 'hladový'}</span></td>`;
    scens.forEach((s, i) => {
      const k = `${r.row}|${s.id}`, x = a[k], y = b?.[k], sep = i && s.group !== scens[i - 1].group ? ' gsep' : '';
      if (!x) { html += `<td class="c na${sep}">·</td>`; return; }
      const cv = b ? (y ? cls(y) : null) : cls(x); if (cv) cnt[cv]++;
      let txt = Math.round(x.win * 100), extra = '';
      if (b && y) { txt = Math.round((y.win - x.win) * 100); const d = ORDER.indexOf(cls(y)) - ORDER.indexOf(cls(x)); extra = d > 0 ? ' up' : d < 0 ? ' down' : ' d'; if (d) changed++; txt = (txt > 0 ? '+' : '') + txt; }
      html += `<td class="c ${CLS[cv] || 'na'}${extra}${sep}" data-tip="${esc(cellTip(r, s, x, y))}">${txt}</td>`;
    });
    html += '</tr>';
  }
  $('hmwrap').innerHTML = html + '</tbody></table>';
  $('count').textContent = `${list.length} loadouts × ${scens.length} enemies · ● ${cnt.green} ▲ ${cnt.orange} ✕ ${cnt.red}` + (b ? ` · ${changed} cells changed class` : '');
}
function cellLines(x) {
  return [`${CNAME[cls(x)]}`, `win <b>${P(x.win)}</b> · draw ${P(x.draw)} · lost ${P(x.loss)}  <span class="k">(${x.n} fights)</span>`,
    `kill ${SEC(x.kill)}${x.killSd != null ? ` ± ${F(x.killSd)}` : ''} · fight ${SEC(x.dur)}`, `health left when won ${P(x.hpLeft)}${x.hpLeftAbs != null ? ` (${F(x.hpLeftAbs, 0)} HP)` : ''}`,
    `damage taken ${F(x.dmgMin)} / min · hits ${F(x.hits)} · blocks ${F(x.blocks)} a fight`].join('<br>');
}
function cellTip(r, s, x, y) {
  return `<b>${esc(rowName(r))}</b><br><span class="k">${esc(armN(r.arm))} zbroj · ${esc(tacN(r.tactic))} · ${r.food === 'fed' ? 'najedený' : 'hladový'} · skill ${r.skill}</span><br>vs <b>${esc(s.name)}</b><br>` +
    (y ? `<span class="k">data</span><br>${cellLines(x)}<br><span class="k">proposal</span><br>${cellLines(y)}` : cellLines(x));
}

/* ---------- tables and charts ---------- */
const T = (head, rows, opts = {}) => `<div class="tw"><table class="t"><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>` +
  rows.map(r => `<tr>${r.map((c, i) => { const v = c && typeof c === 'object' && 'html' in c ? c.html : esc(c); const num = typeof c === 'number' || /^[−+–\d.,\s%s×*/()-]+$/.test(String(c ?? '')) && i > 0; return `<td class="${opts.wide?.includes(i) ? 'w' : num ? 'n' : ''}">${v}</td>`; }).join('')}</tr>`).join('') + '</tbody></table></div>';
const flag = (text, kind = 'bad') => ({ html: `<span class="flag ${kind}">${esc(text)}</span>` });
// horizontal bars: items [{ label, a, b?, tipA?, tipB? }], values in `unit`; band = [lo, hi] shaded target
function hbar({ title, items, fmt = v => F(v), min = 0, max, band, series = ['data'], width = 520 }) {
  const lw = 230, bw = width - lw - 50, rowH = series.length > 1 ? 26 : 18, h = items.length * rowH + 28;
  const vals = items.flatMap(i => [i.a, i.b]).filter(v => v != null && Number.isFinite(v)); max ??= Math.max(...vals, band?.[1] ?? 0) * 1.08 || 1; min = Math.min(min, ...vals);
  const x = v => lw + (clamp(v, min, max) - min) / (max - min) * bw;
  let s = `<svg width="${width}" height="${h}" font-size="11" font-family="system-ui, Segoe UI, sans-serif">`;
  if (band) s += `<rect x="${x(band[0])}" y="2" width="${x(band[1]) - x(band[0])}" height="${h - 24}" fill="#4F7A2C" opacity=".09"/><text x="${x(band[0]) + 3}" y="${h - 8}" fill="#4F7A2C">target ${fmt(band[0])}–${fmt(band[1])}</text>`;
  if (min < 0) s += `<line x1="${x(0)}" x2="${x(0)}" y1="2" y2="${h - 22}" stroke="#8A6440" stroke-width="1"/>`;
  items.forEach((it, i) => {
    const y0 = 4 + i * rowH; s += `<text x="${lw - 6}" y="${y0 + (series.length > 1 ? 14 : 10)}" text-anchor="end" fill="#2E3A24">${esc(it.label)}</text>`;
    [it.a, it.b].slice(0, series.length).forEach((v, j) => { if (v == null || !Number.isFinite(v)) return; const yy = y0 + j * 11, x0 = x(Math.max(min, 0)), x1 = x(v);
      s += `<rect x="${Math.min(x0, x1)}" y="${yy}" width="${Math.max(1, Math.abs(x1 - x0))}" height="9" rx="2" fill="${j ? CB : CA}" data-tip="${esc(`${it.label}${series.length > 1 ? ' · ' + series[j] : ''}: ${fmt(v)}`)}"/>`;
      s += `<text x="${Math.max(x0, x1) + 4}" y="${yy + 8}" fill="#5A3B22">${esc(fmt(v))}</text>`; });
  });
  return `<div class="chart"><div class="ct">${esc(title)}</div>${series.length > 1 ? `<div class="cl">${series.map((n, j) => `<span><span class="sw" style="background:${j ? CB : CA}"></span>${esc(n)}</span>`).join('')}</div>` : ''}${s}</svg></div>`;
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const A = () => S.J.analyses[aSet()], B = () => hasProposal() ? S.J.analyses.proposal : null;
const which = () => `<p class="note">Showing the analyses of <b>${aSet() === 'proposal' ? 'the proposal' : 'the data'}</b>${hasProposal() ? ' (switch with Data / Proposal above).' : '.'}</p>`;

/* ---------- summary ---------- */
function summary() {
  const J = S.J, a = J.analyses.data, b = B(); let h = '<h2>Summary</h2>';
  const tot = x => Object.values(x.counts.byArmor).reduce((s, c) => ({ green: s.green + c.green, orange: s.orange + c.orange, red: s.red + c.red }), { green: 0, orange: 0, red: 0 });
  if (J.proposal) {
    h += '<h3>Main imbalances, by severity</h3><ol class="findings">' + J.proposal.findings.map(f => `<li><b>${esc(f.title)}</b> <span class="flag ${f.severity === 'high' ? 'bad' : f.severity === 'medium' ? 'warn' : 'ok'}">${esc(f.severity)}</span><br>${esc(f.text)}</li>`).join('') + '</ol>';
    h += '<h3>Proposed data changes (not applied)</h3>' + T(['File', 'Row', 'Column', 'From', 'To', 'Why'], J.proposal.changes.map(c => [c.file, c.id, c.column, String(c.from), String(c.to), c.why]), { wide: [5] });
    const ta = tot(a), tb = tot(b);
    h += '<h3>Before / after</h3>' + T(['', '● zvládne', '▲ riskantní', '✕ nezvládne', 'cells that changed class'], [['data', ta.green, ta.orange, ta.red, ''], ['proposal', tb.green, tb.orange, tb.red, `${J.compare.proposal.changed} (${J.compare.proposal.up} better, ${J.compare.proposal.down} worse)`]]);
    h += '<div class="charts">' + hbar({ title: 'Tier steps: main gain (weapon: faster kill; armour: less damage taken)', series: ['data', 'proposal'], fmt: SIGNED, band: [.2, .4], items: a.progression.map((s, i) => ({ label: s.label, a: mainGain(s), b: mainGain(b.progression[i]) })) })
      + hbar({ title: 'Gating: share of the weapon types that zvládne (standing)', series: ['data', 'proposal'], fmt: P, max: 1, items: a.gating.map((g, i) => ({ label: `${g.expect ? '✓ ' : '✗ '}${scenName(g.scen)} · ${armN(g.arm)} + ${tierN(g.tier)}`, a: g.m['stand|hungry'].green, b: b.gating[i].m['stand|hungry'].green })) }) + '</div>';
  } else h += '<p class="note">This run has no proposal: <code>node tools/balance.js --proposal</code> simulates tools/balance-proposal.json next to the data.</p>';
  h += '<h3>Results by armour set (data)</h3>' + T(['Armour', '● zvládne', '▲ riskantní', '✕ nezvládne'], ARMS.map(x => [armN(x), a.counts.byArmor[x].green, a.counts.byArmor[x].orange, a.counts.byArmor[x].red]));
  h += '<h3>Results by enemy (data, every loadout)</h3>' + T(['Enemy', '● zvládne', '▲ riskantní', '✕ nezvládne'], J.scenarios.map(s => [s.name, a.counts.byScenario[s.id].green, a.counts.byScenario[s.id].orange, a.counts.byScenario[s.id].red]));
  $('t-summary').innerHTML = h;
}
const mainGain = s => s.kind === 'weapon' ? s.killGain : s.kind === 'armor' ? s.dmgGain : (s.killGain != null && s.dmgGain != null ? (s.killGain + s.dmgGain) / 2 : null);

/* ---------- tiers ---------- */
function tiers() {
  const a = A(), J = S.J, types = TYPES.filter(t => t !== 'club'); let h = '<h2>Tier steps and dominance</h2>' + which();
  h += '<h3>Progression: one tier step at a time</h3><p class="note">Median over the scenarios and weapon types (both tactics, hungry). kill = how much faster the kill gets (won ≥ 50 % before and after); dmg = how much less damage per minute is taken. Target +20–40 %; flagged below 15 % (flat) or above 60 % (excessive).</p>';
  h += T(['Step', 'kind', 'kill', 'dmg', 'Δ win', 'cells better / worse', 'flag'], a.progression.map(s => [s.label, s.kind, SIGNED(s.killGain), SIGNED(s.dmgGain), SIGNED(s.winDelta), `${s.improved} / ${s.worse} of ${s.pairs}`, s.flag ? flag(s.flag, s.flag === 'flat' ? 'warn' : 'bad') : '']));
  h += '<div class="charts">' + hbar({ title: 'Faster kill per step (median)', fmt: SIGNED, band: [.2, .4], items: a.progression.filter(s => s.kind !== 'armor').map(s => ({ label: s.label, a: s.killGain })) })
    + hbar({ title: 'Less damage taken per step (median)', fmt: SIGNED, band: [.2, .4], items: a.progression.filter(s => s.kind !== 'weapon').map(s => ({ label: s.label, a: s.dmgGain })) }) + '</div>';
  h += '<h3>Dominance within a tier</h3><p class="note">The share of the contested scenarios (where the types differ by more than 5 points of score) in which a type is best or tied for best.</p>';
  h += T(['Tier', 'contested', ...types.map(tn), 'never best', 'best in ≥ 90 %'], ['bronze', 'iron', 'steel'].map(t => { const d = a.dominance[t]; return [tierN(t), d.contested, ...types.map(x => P(d.best[x])), d.never.length ? flag(d.never.map(tn).join(', ')) : '–', d.nearlyAlways.length ? flag(d.nearlyAlways.map(tn).join(', ')) : '–']; }));
  h += '<div class="charts">' + ['bronze', 'iron', 'steel'].map(t => hbar({ title: `${tierN(t)}: best or tied`, fmt: P, max: 1, width: 400, items: types.map(x => ({ label: tn(x), a: a.dominance[t].best[x] })) })).join('') + '</div>';
  const dom = Object.values(a.dominance).flatMap(d => d.dominant);
  h += `<p class="note">${dom.length ? `Best-or-tied in every contested scenario of a group (${dom.length}): ` + dom.map(d => `${esc(tn(d.type))} (${esc(d.group)})`).join('; ') : 'No type is best-or-tied in every contested scenario of any group.'}</p>`;
  const AN = aSet() === 'proposal' && J.analyticProposal ? J.analyticProposal : J.analytic, tg = AN.targets;
  h += '<h3>Analytic damage per second (skill 25)</h3><p class="note">Exact expectation of the formulas: hit chance, the target\'s shield block, hit location, armour less armorPen, natural armour, toughness. Without regeneration; hover a value for the time to kill with the regeneration.</p>';
  h += T(['Weapon', ...tg.map(t => t.name)], AN.dps.map(d => [`${N().weapons[d.weapon]}${d.type === 'dual' ? ' ×2' : ''}`, ...tg.map(t => ({ html: `<span data-tip="${esc(`time to kill ${t.name}: ${d.ttk[t.id] == null ? 'never (regeneration outpaces it)' : d.ttk[t.id] + ' s'}`)}">${F(d.dps[t.id], 2)}</span>` }))]));
  const atk = Object.keys(AN.armor[0].hit);
  h += '<h3>Analytic damage of one enemy hit on each armour set (no shield)</h3>' + T(['Armour (AR head / chest / legs)', 'price', ...atk.map(id => tg.find(t => t.id === id)?.name || id)], AN.armor.map(x => [`${armN(x.set)} (${x.ar.join(' / ')})`, x.price, ...atk.map(id => F(x.hit[id]))]));
  $('t-tiers').innerHTML = h;
}

/* ---------- styles ---------- */
function styles() {
  const a = A(); let h = '<h2>Shield, two-handed or two saxes · tactics · mount</h2>' + which();
  const C = a.categories;
  h += '<h3>Shield vs two-handed vs two saxes</h3><p class="note">Per group (armour, tier, tactic, food) and scenario the best loadout of each category. Best = highest score (win, health left, kill speed); counted only where the categories differ.</p>';
  h += T(['Category', 'best: all', 'bandits', 'game', 'predators', 'most health left', 'fastest kill', 'mean win', 'median kill'], C.cats.map(c => [c, ...['all', 'bandit', 'game', 'predator'].map(k => P(C.best[k][c] / C.n[k])), P(C.surv.all[c] / C.n.all), P(C.fast.all[c] / C.n.all), P(C.mean[c].win), SEC(C.mean[c].kill)]));
  h += '<div class="charts">' + hbar({ title: 'Best in a scenario (share)', fmt: P, max: 1, items: C.cats.map(c => ({ label: c, a: C.best.all[c] / C.n.all })) })
    + hbar({ title: 'Keeps the most health (share)', fmt: P, max: 1, items: C.cats.map(c => ({ label: c, a: C.surv.all[c] / C.n.all })) }) + '</div>';
  h += '<h3>Armour penetration</h3><p class="note">How much faster the mace (among one-handed, with the shield) and the warhammer (among two-handed) kill than the median of the others, and how often they are the fastest. They should lead against armoured targets and not against unarmoured ones.</p>';
  h += T(['Weapon', 'Target', 'armoured', 'faster than the others', 'fastest in'], a.armorPen.map(x => [x.focus === 'mace' ? 'palcát' : 'válečné kladivo', scenName(x.scen), x.armored ? 'yes' : 'no', SIGNED(x.speedup), P(x.fastestShare)]));
  h += '<h3>Hit&amp;run against standing</h3><p class="note">Per weapon over every armour set and scenario (hungry). "untouched" = hit&amp;run wins ≥ 99 % with ≥ 98 % health left.</p>';
  h += T(['Weapon', 'Δ win', 'Δ health', 'kill time ×', 'better', 'worse', 'untouched', 'flag'], a.hitrun.map(x => [`${tierN(x.tier)} ${tn(x.type)}`, SIGNED(x.dWin), SIGNED(x.dSurv), F(x.killRatio, 2), P(x.better), P(x.worse), P(x.untouchable),
    x.flag ? flag({ strong: 'too strong', useless: 'useless', worse: 'worse than standing' }[x.flag], x.flag === 'strong' ? 'bad' : 'warn') : '']));
  h += '<div class="charts">' + hbar({ title: 'Hit&run clearly better than standing (share of scenarios)', fmt: P, max: 1, items: a.hitrun.filter(x => x.tier === 'iron' || x.tier === 'wood').map(x => ({ label: `${tierN(x.tier)} ${tn(x.type)}`, a: x.better })) }) + '</div>';
  if (a.mounted) {
    h += '<h3>Mounted (Válečný oř) against on foot</h3>' + T(['Gear', 'tactic', 'Δ win', 'Δ health', 'better', 'zvládne foot → horse', 'untouched foot → horse', 'newly zvládne'], a.mounted.map(m => [`${armN(m.arm)} + ${tierN(m.tier)}`, tacN(m.tactic), SIGNED(m.dWin), SIGNED(m.dSurv), P(m.better),
      `${P(m.greenFoot)} → ${P(m.greenHorse)}`, `${P(m.untouchedFoot)} → ${P(m.untouchedHorse)}`, m.flipped.slice(0, 6).map(f => `${scenName(f.scen)} (${f.types})`).join(', ') || '–']), { wide: [7] });
  }
  $('t-styles').innerHTML = h;
}

/* ---------- wildlife and food ---------- */
function wild() {
  const a = A(); let h = '<h2>Wildlife gating and food</h2>' + which();
  h += '<h3>Gating</h3><p class="note">The share of the weapon types of that tier that "zvládne" the animal (best of with / without shield), hungry. The verdict is on the standing fight: expected yes = ≥ 50 % of the types, expected no = ≤ 25 %. Hit&run keeps reach weapons out of the animal’s reach (an attacking animal steps in only at walkSpeed × 1.4), so it beats nearly every gate: "h&r bypass" marks those.</p>';
  h += T(['Gate', 'Animal', 'Expected', 'stand', 'hit&run', 'stand fed', 'hit&run fed', 'best weapon', 'verdict'], a.gating.map(g => { const bs = [g.m['stand|hungry'].best, g.m['hitrun|hungry'].best].filter(x => x && x.win > 0).sort((x, y) => y.win - x.win)[0];
    return [g.label, scenName(g.scen), g.expect ? 'yes' : 'no', P(g.m['stand|hungry'].green), P(g.m['hitrun|hungry'].green), P(g.m['stand|fed'].green), P(g.m['hitrun|fed'].green), bs ? `${tn(bs.type)} ${P(bs.win)} ${SEC(bs.kill)}` : '–', { html: (g.pass ? flag('✓ as intended', 'ok') : flag('✗ mismatch')).html + (g.bypass ? ' ' + flag('h&r bypass', 'warn').html : '') }]; }), { wide: [0] });
  h += '<h3>Wolves</h3>' + T(['Gear', '1 wolf (stand / h&r)', '2 wolves', '3 wolves'], a.wolves.map(w => [`${armN(w.arm)} + ${tierN(w.tier)}`, ...['wolf', 'wolf2', 'wolf3'].map(s => `${P(w.m[s].stand)} / ${P(w.m[s].hitrun)}`)]));
  h += '<h3>Food: fed against hungry</h3>' + T(['Armour + tier', 'tactic', 'Δ win', 'Δ health', 'cells better'], a.food.map(f => [`${armN(f.arm)} + ${tierN(f.tier)}`, tacN(f.tactic), SIGNED(f.dWin), SIGNED(f.dSurv), P(f.improved)]));
  h += '<h3>Food against the next gear tier</h3><p class="note">Only the scenarios where the gear step matters: the share where being fed in the lower gear is as good as the next tier hungry. Above 50 %: food replaces the gear.</p>';
  h += T(['Gear step', 'tactic', 'scenarios where the step matters', 'fed lower tier ≥ next tier'], a.foodVsGear.map(f => [f.step, tacN(f.tactic), f.matters, f.replaced > .5 ? flag(P(f.replaced)) : P(f.replaced)]));
  $('t-wild').innerHTML = h;
}

/* ---------- economy and skills ---------- */
function eco() {
  const a = A(), E = a.economy; let h = '<h2>Economy and skills</h2>' + which();
  h += `<p class="note">Loot sold to a merchant, coins at 1. A farm cycle = kill + healing the damage taken + ${E.overhead} s walking and looting, limited by the respawn of every one of that kind in the world (*). The best weapon type and tactic of the level; only enemies it wins ≥ 90 %. ${esc(E.note)}</p>`;
  h += T(['Enemy', 'loot value', 'weight kg', 'in the world', 'respawn s'], Object.entries(E.loot).map(([k, l]) => [k, F(l.value), F(l.weight), l.count, l.respawn]));
  const kinds = E.levels[0].farms.map(f => f.kind);
  h += '<h3>Zlaťáky per minute of farming, per gear level</h3>' + T(['Level', ...kinds, 'next level costs', 'minutes'], E.levels.map(l => [l.label, ...l.farms.map(f => f.ok ? F(f.value) + (f.respawnLimited ? '*' : '') : '–'), l.next ? `${l.next.cost} (${l.next.items.join(', ')})` : '–', l.next ? F(l.next.minutes, 0) : '–']), { wide: [kinds.length + 1] });
  h += '<div class="charts">' + hbar({ title: 'Minutes of the best farm to afford the next level', fmt: v => F(v, 0) + ' min', items: E.levels.filter(l => l.next).map(l => ({ label: `${l.label} → next`, a: l.next.minutes })) }) + '</div>';
  if (E.exploits.length) h += `<p class="note">${E.exploits.map(e => `<span class="flag warn">${esc(e.kind)}</span> pays ${F(e.value)} / min at "${esc(e.level)}", over twice the next best (${esc(e.next)} ${F(e.nextValue)})`).join(' · ')}</p>`;
  const K = a.skills;
  h += `<h3>Skill progression</h3><p class="note">${F(K.hits25, 0)} landed hits to skill 25, ${F(K.hits50, 0)} more to 50. Fights = hits needed / hits per won fight (standing, hungry; 0 → 25 in kožená + bronz, 25 → 50 in bronzová + železo).</p>`;
  h += T(['Weapon', 'bandit: fights to 25', 'to 50', 'wolf: to 25', 'to 50', 'doe: to 25', 'to 50'], K.rows.map(r => [tn(r.type), F(r.bandit.fights25, 0), F(r.bandit.fights50, 0), F(r.wolf.fights25, 0), F(r.wolf.fights50, 0), F(r.doe.fights25, 0), F(r.doe.fights50, 0)]));
  h += `<p class="note">Blocking (sword + Dřevěný štít against a bandit): ${F(K.blocking.perFight)} blocks a fight → ${F(K.blocking.fights25, 0)} fights to 25, ${F(K.blocking.fights50, 0)} more to 50.</p>`;
  h += '<div class="charts">' + hbar({ title: 'Fights against bandits to reach weapon skill 25', fmt: v => F(v, 0), items: K.rows.map(r => ({ label: tn(r.type), a: r.bandit.fights25 })) }) + '</div>';
  $('t-eco').innerHTML = h;
}

/* ---------- sensitivity ---------- */
function sens() {
  const J = S.J; let h = '<h2>Sensitivity</h2>';
  if (!J.sens) { $('t-sens').innerHTML = h + '<p class="note">This run has no sensitivity runs (it was made with --no-extra).</p>'; return; }
  h += `<p class="note">Each parameter changed alone on a subset (${J.meta.cells.sensBase} cells: kožená + bronz, bronzová + bronz, železná + železo, ocelová + ocel; every weapon type, one-handed with the shield; both tactics; hungry; up to ${J.meta.sensN} fights a cell), compared with the same subset on the data.</p>`;
  h += T(['Change', 'cells changed class', 'better / worse', 'mean |Δ win|', 'median Δ kill time'], J.sens.map(s => [s.label, `${s.changed} (${P(s.changedShare)})`, `${s.up} / ${s.down}`, P(s.adWin), SIGNED(s.dKill)]));
  h += '<div class="charts">' + hbar({ title: 'Cells that changed class', fmt: v => F(v, 0), width: 620, items: J.sens.map(s => ({ label: s.label, a: s.changed })) }) + '</div>';
  h += '<h3>Skill level</h3>' + T(['Skill', 'cells changed class vs 25', 'better / worse', 'mean Δ win', 'median Δ kill time'], J.skillCompare.map(s => [s.skill, `${s.changed} (${P(s.changedShare)})`, `${s.up} / ${s.down}`, SIGNED(s.dWin), SIGNED(s.dKill)]));
  $('t-sens').innerHTML = h;
}

init();
