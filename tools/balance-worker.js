// A worker thread of the balance test (tools/balance.js): runs batches of cells on its own copy of the game's modules.
// Message in: { job, ovId, overrides, cells, opts } → out: { job, results: [[key, result], …] }, or { job, error }.
import { parentPort } from 'node:worker_threads';
const E = await import('./balance-sim.js');
let current = null;
parentPort.on('message', ({ job, ovId, overrides, cells, opts }) => {
  try {
    if (ovId !== current) { E.applyOverrides(overrides); current = ovId; }
    parentPort.postMessage({ job, results: cells.map(c => [E.cellKey(c), E.runCell(c, opts)]) });
  } catch (e) { parentPort.postMessage({ job, error: e.stack || String(e) }); }
});
parentPort.postMessage({ ready: true });
