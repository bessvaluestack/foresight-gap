// The sample days on how.html, cut from the page's opening case -> data/explainer.json
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ENGINE_VERSION, resolveCase, runCase } from '../engine/case.js';
import { createSolver } from '../engine/solver.js';
import { CHARGES, cellCase } from './build_map.mjs';

export const DAYS = [360, 295, 116]; // a spike all three flatten, one only the bill tracker catches, one only the bill tracker misses
const round = (x) => Math.round(x * 10) / 10;

export async function explainer(solver) {
  const market = JSON.parse(readFileSync(new URL('../market/demo-market.json', import.meta.url)));
  const { inputs } = resolveCase(cellCase(2, CHARGES.indexOf(30), 0), market), { result: r, hours: { net, perfect, tracker, simple } } = await runCase(solver, inputs);
  const cut = (a, d) => Array.from(a.subarray(d * 24, d * 24 + 24), round);
  return {
    engine: ENGINE_VERSION, peakKw: inputs.building.peakKw, demandCharge: inputs.tariff.demandCharge,
    battery: r.battery, perfectForesight: r.perfectForesight, billTracker: r.billTracker, simpleController: r.simpleController,
    days: DAYS.map((day) => ({
      day, load: cut(net, day),
      perfect: { grid: cut(perfect.grid, day), stored: cut(perfect.stored, day) },
      tracker: { grid: cut(tracker.grid, day), stored: cut(tracker.stored, day), aim: cut(tracker.cap, day) },
      simple: { grid: cut(simple.grid, day), stored: cut(simple.stored, day), aim: cut(simple.cap, day) },
    })),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = new URL('../data/explainer.json', import.meta.url);
  writeFileSync(out, `${JSON.stringify(await explainer(createSolver()))}\n`);
  console.log(`wrote ${fileURLToPath(out)}`);
}
