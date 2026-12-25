// Runs the engine off the main thread, so the page never freezes.
import { runCase } from '../engine/case.js';
import { auditRecord } from '../engine/record.js';
import { createSolver } from '../engine/solver.js';

const solver = createSolver({ timeLimit: 90 });
const jobs = {
  quick: ({ inputs }) => runCase(solver, inputs, { quick: true }),
  full: ({ inputs }) => runCase(solver, inputs),
  audit: ({ record, market }) => auditRecord(solver, record, market),
};

self.onmessage = async ({ data }) => {
  try {
    self.postMessage({ ok: await jobs[data.kind](data) });
  } catch (e) {
    self.postMessage({ error: e?.message || String(e) });
  }
};
