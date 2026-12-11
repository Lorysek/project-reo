// CSV reading and writing for the data files in /data, compatible with Excel (also the Czech Excel: ";" and decimal comma).
// Pure functions, no game imports: used by the game (data/load.js) and by tables.html.
//
// parseCsv(text) → { sep, header: [{ name, col }], rows: [{ line, cells: [string] }] }
//   - a UTF-8 BOM is dropped; the separator is ";" or "," (whichever the header row uses more, outside quotes)
//   - quoted cells ("…", "" = a quote) may hold separators and line breaks
//   - rows whose cells are all empty are skipped (Excel leaves ";;;;" lines); `line` is the row number as Excel shows it
// parseNumber("1,5" | "1.5" | " 2 " | "35 %") → number or NaN (a decimal comma or point; "%" divides by 100 when allowed)
// toCsv(columns, rows) → text in the Czech Excel form: BOM, ";" and decimal comma

export function parseCsv(text) {
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const sep = detectSeparator(text);
  const records = []; let cells = [], cell = '', quoted = false, line = 1, start = 1, i = 0;
  const endCell = () => { cells.push(cell); cell = ''; };
  const endRow = () => { endCell(); records.push({ line: start, cells }); cells = []; };
  while (i < text.length) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i += 2; continue; } quoted = false; i++; continue; }
      if (c === '\n') line++;
      cell += c; i++; continue;
    }
    if (c === '"' && cell.trim() === '') { quoted = true; cell = ''; i++; continue; }
    if (c === sep) { endCell(); i++; continue; }
    if (c === '\r' || c === '\n') {
      endRow(); if (c === '\r' && text[i + 1] === '\n') i++;
      i++; line++; start = line; continue;
    }
    cell += c; i++;
  }
  if (cell !== '' || cells.length) endRow();
  const nonEmpty = records.filter(r => r.cells.some(v => v.trim() !== ''));
  const head = nonEmpty.shift();
  const header = head ? head.cells.map((name, col) => ({ name: name.trim(), col })) : [];
  return { sep, header, rows: nonEmpty.map(r => ({ line: r.line, cells: r.cells.map(v => v.trim()) })) };
}

function detectSeparator(text) {
  let semi = 0, comma = 0, quoted = false;
  for (const c of text) {
    if (c === '"') quoted = !quoted;
    else if (!quoted && (c === '\n' || c === '\r')) break;
    else if (!quoted && c === ';') semi++;
    else if (!quoted && c === ',') comma++;
  }
  return semi >= comma && semi > 0 ? ';' : ',';
}

export function parseNumber(s, { percent = false } = {}) {
  if (typeof s === 'number') return s;
  let t = String(s ?? '').replace(/[\s  ]/g, '');
  let k = 1;
  if (percent && t.endsWith('%')) { t = t.slice(0, -1); k = .01; }
  if (!/^[+-]?(\d+([.,]\d*)?|[.,]\d+)([eE][+-]?\d+)?$/.test(t)) return NaN;
  return Number(t.replace(',', '.')) * k;
}

// Spreadsheet column letter of a 0-based column index: 0 → A, 26 → AA.
export function columnLetter(i) {
  let s = ''; i++;
  while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
  return s;
}

const fmt = v => {
  if (v == null) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(+v.toFixed(6)).replace('.', ',') : '';
  if (typeof v === 'boolean') return v ? '1' : '0';
  const s = String(v); return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function toCsv(columns, rows) {
  return '﻿' + [columns.map(fmt).join(';'), ...rows.map(r => r.map(fmt).join(';'))].join('\r\n') + '\r\n';
}
