// Run a list of jobs across worker threads, leaving two cores free.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';

/** In the main thread: run `jobs` with the worker in `file`; resolves to the results in order. */
export async function runPool(file, jobs) {
  const out = new Array(jobs.length), started = Date.now();
  let next = 0, done = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(availableParallelism() - 2, jobs.length)) }, () => new Promise((resolve, reject) => {
    const w = new Worker(file, { workerData: { pool: String(file) } });
    const feed = () => { if (next < jobs.length) { const i = next++; w.postMessage({ i, job: jobs[i] }); } else { w.terminate(); resolve(); } };
    w.on('message', ({ i, result, error }) => { if (error) { w.terminate(); reject(new Error(error)); return; } out[i] = result; done++; feed(); });
    w.on('error', reject);
    feed();
  })));
  if (done !== jobs.length) throw new Error(`${jobs.length} jobs gave ${done} answers.`);
  console.log(`${done} runs in ${((Date.now() - started) / 1000).toFixed(0)} s`);
  return out;
}

/** In a worker thread: answer each job with `fn(job)`. */
export function servePool(fn) {
  parentPort.on('message', async ({ i, job }) => {
    try { parentPort.postMessage({ i, result: await fn(job) }); } catch (e) { parentPort.postMessage({ i, error: `${JSON.stringify(job).slice(0, 200)}: ${e.message}` }); }
  });
}

/** True in a worker that runPool started for this very file, so importing a pool script elsewhere starts nothing. */
export const inPool = (url) => !isMainThread && workerData?.pool === url;
