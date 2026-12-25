// One worker that does one job at a time. Cancelling a running job replaces the worker.
export function makeRunner() {
  let worker = null, waiting = null;
  const stop = () => { worker?.terminate(); worker = null; waiting = null; };
  const start = () => {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const w = waiting;
      waiting = null;
      if (data.error) w?.reject(new Error(data.error)); else w?.resolve(data.ok);
    };
    worker.onerror = (e) => {
      const w = waiting;
      stop();
      w?.reject(new Error(e.message || 'The solver could not start in this browser.'));
    };
  };
  return {
    cancel() { if (waiting) stop(); },
    run(job) {
      if (waiting) stop();
      if (!worker) start();
      return new Promise((resolve, reject) => {
        waiting = { resolve, reject };
        worker.postMessage(job);
      });
    },
  };
}

/** Wrap an async function so that calls made while it runs collapse into one more run with the latest argument. */
export function latestOnly(fn) {
  let busy = false, next = null;
  return async function go(arg) {
    if (busy) { next = { arg }; return; }
    busy = true;
    try { await fn(arg); } finally {
      busy = false;
      if (next) { const { arg: a } = next; next = null; go(a); }
    }
  };
}
