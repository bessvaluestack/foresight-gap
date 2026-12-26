// Computes the savings map -> data/map/index.json, and one file for each solar share. Eight buildings by nine demand
// charges, for 36 pairs of battery costs, with the battery sized for each of the three ways to run it.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ENGINE_VERSION, SIZED_FOR, buildSite, resolveCase } from '../engine/case.js';
import { RULES, bestForController, billWithout, controller, optimizer, yearlyCost } from '../engine/dispatch.js';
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
export const COSTS = [150, 200, 250, 300, 350, 400]; // for each kW and for each kWh
export const SIZES = Object.keys(SIZED_FOR);
export const cellCase = (row, charge, solar, battery = {}) => ({ building: { type: 'generic', ...ROWS[row] }, tariff: { type: 'mixed', demandCharge: CHARGES[charge] }, solar: { shareOfUse: SOLAR[solar] }, battery });

const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;
/** A net saving in hundredths of a percent of the bill without a battery. Never rounds a gain or a loss to nothing. */
export const points = (x, bill) => (Math.abs(x) < 0.005 ? 0 : Math.sign(x) * Math.max(1, Math.round((10000 * Math.abs(x)) / bill)));

/**
 * One building, demand charge and solar share, at every battery cost and for every way to size the battery. Each run is
 * [kW, kWh, perfect foresight, bill tracker, simple controller], or 0 where no battery saves: in order of the size's
 * purpose, then the cost per kW, then the cost per kWh. The optimizer stays open, so each solve starts near its answer.
 */
export async function runCell(solver, { row, charge, solar }) {
  const { inputs, problems } = resolveCase(cellCase(row, charge, solar), market);
  if (problems.length) throw new Error(problems.join(' '));
  const { tariff, battery } = inputs, { net, peakLasts } = buildSite(inputs), before = billWithout(net, tariff).total;
  const ideal = optimizer(solver, net, tariff, battery), known = { tracker: new Map(), simple: new Map() }, ceilings = new Map(), runs = SIZES.map(() => []);
  const save = { tracker: (size) => remember(known.tracker, size, () => before - controller(net, tariff, battery, size, RULES.tracker).bill.total), simple: (size) => remember(known.simple, size, () => before - controller(net, tariff, battery, size, RULES.simple).bill.total) };
  try {
    // First every cost with the size left free, going back and forth so that neighbours follow each other.
    const best = COSTS.map(() => []);
    for (let i = COSTS.length - 1; i >= 0; i--) {
      for (let n = 0; n < COSTS.length; n++) {
        const j = (COSTS.length - 1 - i) % 2 ? n : COSTS.length - 1 - n, { kw, kwh, billSaving } = await ideal.solve(null, { ...battery, costPerKw: COSTS[i], costPerKwh: COSTS[j] });
        best[i][j] = { kw, kwh, billSaving };
      }
    }
    const chosen = [];
    COSTS.forEach((costPerKw, i) => COSTS.forEach((costPerKwh, j) => {
      const costs = { ...battery, costPerKw, costPerKwh }, cost = yearlyCost(costs), yearly = ({ kw, kwh }) => cost.perKw * kw + cost.perKwh * kwh + cost.fixed;
      const p = best[i][j], saves = p.kw > 0.5 && p.kwh > 0.5 && p.billSaving > yearly(p), first = { kw: p.kw, kwh: p.kwh };
      SIZES.forEach((name, k) => {
        const who = SIZED_FOR[name], size = !saves ? null : who === 'perfect' ? first : bestForController(net, tariff, costs, RULES[who], first, known[who]);
        if (size?.kw > 0) chosen.push({ k, at: i * COSTS.length + j, size: { kw: size.kw, kwh: size.kwh }, yearly: yearly(size) });
      });
      if (saves) ceilings.set(`${p.kw} ${p.kwh}`, p.billSaving);
    }));
    // Then what perfect foresight makes of the sizes chosen for the controllers, in order of size.
    for (const { size } of [...chosen].sort((a, b) => a.size.kwh - b.size.kwh || a.size.kw - b.size.kw)) {
      const key = `${size.kw} ${size.kwh}`;
      if (!ceilings.has(key)) ceilings.set(key, (await ideal.solve(size)).billSaving);
    }
    for (const list of runs) list.push(...new Array(COSTS.length ** 2).fill(0));
    for (const { k, at, size, yearly } of chosen) {
      const nets = [ceilings.get(`${size.kw} ${size.kwh}`), save.tracker(size), save.simple(size)].map((x) => x - yearly);
      if (Math.max(nets[1], nets[2]) > nets[0] + 0.0005 * before) throw new Error('a controller beat perfect foresight');
      runs[k][at] = [round(size.kw, 0), round(size.kwh, 0), ...nets.map((x) => points(x, before))];
    }
    return { peakLasts: round(peakLasts, 2), runs };
  } finally { ideal.close(); }
}
const remember = (map, { kw, kwh }, make) => { const key = `${kw} ${kwh}`; if (!map.has(key)) map.set(key, make()); return map.get(key); };

if (inPool(import.meta.url)) {
  const solver = createSolver({ timeLimit: 300 });
  servePool((job) => runCell(solver, job));
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const jobs = [];
  for (let solar = 0; solar < SOLAR.length; solar++) for (let row = 0; row < ROWS.length; row++) for (let charge = 0; charge < CHARGES.length; charge++) jobs.push({ row, charge, solar });
  const cells = await runPool(new URL(import.meta.url), jobs), out = new URL('../data/map/', import.meta.url), each = ROWS.length * CHARGES.length;
  mkdirSync(out, { recursive: true });
  // A share's file lists its cells row by row; each holds its runs for the three sizes.
  SOLAR.forEach((share, s) => writeFileSync(new URL(`solar-${Math.round(100 * share)}.json`, out), `[\n${cells.slice(s * each, (s + 1) * each).map((c) => JSON.stringify(c.runs)).join(',\n')}\n]\n`));
  writeFileSync(new URL('index.json', out), `${JSON.stringify({ engine: ENGINE_VERSION, market: `${market.id} ${market.version}`, rows: ROWS, peakLasts: ROWS.map((_, r) => cells[r * CHARGES.length].peakLasts), charges: CHARGES, solar: SOLAR, costs: COSTS, sizes: SIZES })}\n`);
  console.log(`wrote ${fileURLToPath(out)}`);
}
