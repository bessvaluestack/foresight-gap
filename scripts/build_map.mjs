// Computes the savings map: eight buildings by nine demand charges, without solar and at seven solar shares -> data/map.json
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ENGINE_VERSION, resolveCase, runCase } from '../engine/case.js';
import { createSolver } from '../engine/solver.js';
import { inPool, runPool, servePool } from './pool.mjs';

const market = JSON.parse(readFileSync(new URL('../market/demo-market.json', import.meta.url)));

// One 200 kW building eight times: its equipment spikes shrink, so its peak lasts longer. The longest is close to the longest among the ComStock buildings (7.2 h).
export const ROWS = [
  { spikeShare: 0.35 }, { spikeShare: 0.2 }, { spikeShare: 0.15 }, { spikeShare: 0.12 }, { spikeShare: 0.1 },
  { spikeShare: 0.07 }, { spikeShare: 0.05 }, { spikeShare: 0 },
];
export const CHARGES = [5, 10, 15, 20, 25, 30, 35, 40, 45];
export const SOLAR = [0, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8];
export const cellCase = (row, charge, solar) => ({ building: { type: 'generic', ...ROWS[row] }, tariff: { type: 'mixed', demandCharge: CHARGES[charge] }, solar: { shareOfUse: SOLAR[solar] } });

const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;

/** What the map keeps of one run. Savings are net, in dollars a year and as a share of the bill without a battery. */
export async function runCell(solver, { row, charge, solar }) {
  const { inputs, problems } = resolveCase(cellCase(row, charge, solar), market);
  if (problems.length) throw new Error(problems.join(' '));
  const { result: r, checks } = await runCase(solver, inputs);
  const failed = checks.filter((c) => !c.pass);
  if (failed.length) throw new Error(`failed checks: ${failed.map((c) => `${c.id} ${c.found}`).join(', ')}`);
  return {
    row, charge, solar, peakLasts: round(r.site.peakLasts, 2), bill: round(r.billBefore.total, 0),
    kw: round(r.battery.kw, 1), kwh: round(r.battery.kwh, 1), perfect: round(r.perfectForesight.netSaving, 0), tracker: round(r.billTracker.netSaving, 0), simple: round(r.simpleController.netSaving, 0),
    bestKw: round(r.bestForTracker.kw, 1), bestKwh: round(r.bestForTracker.kwh, 1), best: round(r.bestForTracker.netSaving, 0),
  };
}

if (inPool(import.meta.url)) {
  const solver = createSolver({ timeLimit: 300 });
  servePool((job) => runCell(solver, job));
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const jobs = [];
  for (let solar = 0; solar < SOLAR.length; solar++) for (let row = 0; row < ROWS.length; row++) for (let charge = 0; charge < CHARGES.length; charge++) jobs.push({ row, charge, solar });
  const cells = await runPool(new URL(import.meta.url), jobs);
  const out = new URL('../data/map.json', import.meta.url);
  writeFileSync(out, `{"engine":"${ENGINE_VERSION}","market":"${market.id} ${market.version}","rows":${JSON.stringify(ROWS)},"charges":${JSON.stringify(CHARGES)},"solar":${JSON.stringify(SOLAR)},"cells":[\n${cells.map((c) => JSON.stringify(c)).join(',\n')}\n]}\n`);
  console.log(`wrote ${fileURLToPath(out)}`);
}
