// Keyboard shortcuts: bindings = { 'F5': fn, 'Escape': fn, … } keyed by KeyboardEvent.key.
// Bound keys skip the browser default (F5 reload, F3 find …); auto-repeat and typing in form fields are ignored.
export function setupHotkeys(bindings) {
  addEventListener('keydown', e => {
    const fn = bindings[e.key]; if (!fn || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    e.preventDefault(); if (!e.repeat) fn(e);
  });
}
