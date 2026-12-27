// A slider with number fields for its value (the brush panel). Leaving a field confirms it (Enter leaves it: main.js), what is out of range
// is clamped, "," and "." are both decimal separators; arrow up / down = one step, with Shift ten.
// While a field has the focus the editor's shortcuts are off (the keydown handler in main.js).

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const roundTo = (v, decimals) => Number(v.toFixed(decimals));

// "0,35", "0.35", "16 u" → a number; anything else → null
export function parseNumber(text) {
  const m = /^([+-]?(?:\d+[.,]?\d*|[.,]\d+))\s*u?$/i.exec(text.trim());
  return m ? Number(m[1].replace(',', '.')) : null;
}

// `fields`: one per number shown, { title, step, show(value) → text, read(number) → value }; all of them edit the slider's one value.
// `decimals`: how finely the value is kept (a typed number may lie between two slider steps). Returns { slider, inputs }.
export function sliderFields({ min, max, step, decimals = 0, value, fields = [{}] }, onChange) {
  const slider = Object.assign(document.createElement('input'), { type: 'range', min, max, step, value });
  const all = fields.map(({ title = `${min} to ${max}`, step: by = step, show = v => String(v), read = n => n }) => {
    const input = Object.assign(document.createElement('input'), { type: 'text', inputMode: 'decimal', className: 'numfield', autocomplete: 'off', title });
    const typed = () => (input.value === show(value) ? null : parseNumber(input.value));     // null: nothing new, or not a number
    input.onblur = () => { const n = typed(); if (n != null) set(read(n)); else refresh(); };
    input.onkeydown = e => {
      if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      set(read((typed() ?? parseNumber(show(value))) + (e.key === 'ArrowUp' ? 1 : -1) * by * (e.shiftKey ? 10 : 1)));
    };
    return { input, show };
  });
  function refresh() { slider.value = value; for (const f of all) f.input.value = f.show(value); }
  function set(v) {
    const next = clamp(roundTo(v, decimals), min, max), changed = next !== value;
    value = next; refresh(); if (changed) onChange(value);
  }
  slider.oninput = () => set(Number(slider.value));
  refresh();
  return { slider, inputs: all.map(f => f.input) };
}
