// The baker's worker threads: every one holds the same world state over the main thread's shared arrays (worker.js) and takes jobs from one queue. What a
// job returns depends on the job alone, so neither the number of the workers nor who does what changes the world.
import { Worker } from 'node:worker_threads';

export class Pool {
  constructor(n, data) {
    this.queue = []; this.waiting = new Map(); this.id = 0; this.failed = null;
    this.workers = Array.from({ length: n }, () => { const w = new Worker(new URL('./worker.js', import.meta.url), { workerData: data }); w.idle = false;
      w.on('message', m => { if (m.up) { w.idle = true; return this.next(); } w.idle = true; const j = this.waiting.get(m.id); this.waiting.delete(m.id); if (m.error) this.fail(new Error(m.error)); else j.resolve(m.result); this.next(); });
      w.on('error', e => this.fail(e)); return w; });
  }
  fail(e) { this.failed = e; for (const j of this.waiting.values()) j.reject(e); this.waiting.clear(); this.queue.length = 0; }
  next() { for (const w of this.workers) if (w.idle && this.queue.length) { const j = this.queue.shift(); w.idle = false; w.postMessage(j); } }
  run(type, args) { if (this.failed) return Promise.reject(this.failed); const id = this.id++; return new Promise((resolve, reject) => { this.waiting.set(id, { resolve, reject }); this.queue.push({ id, type, args }); this.next(); }); }
  // the same job on every worker, before anything queued later on any of them: sent past the queue (a worker takes its messages in order)
  all(type, args) { return Promise.all(this.workers.map(w => { const id = this.id++; return new Promise((resolve, reject) => { this.waiting.set(id, { resolve, reject }); w.idle = false; w.postMessage({ id, type, args }); }); })); }
  close() { return Promise.all(this.workers.map(w => w.terminate())); }
}
// n things cut into parts of at least `min`
export function parts(n, k, min = 1) { const size = Math.max(min, Math.ceil(n / k)), out = []; for (let a = 0; a < n; a += size) out.push([a, Math.min(n, a + size)]); return out; }
