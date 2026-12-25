// Runs the demo on 40 modelled ComStock buildings and keeps small derived shapes -> data/comstock.json
// Needs data/raw/comstock_hourly.json (see "ComStock" in the README).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DAY, DAY_OFF, HOLIDAYS, HOUR, HOURS, MONTH } from '../engine/calendar.js';
import { ENGINE_VERSION, runOnLoad } from '../engine/case.js';
import { createSolver } from '../engine/solver.js';
import { inPool, runPool, servePool } from './pool.mjs';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const market = read('../market/demo-market.json');
const CHARGES = [20, 30, 40];
const NAMES = { MediumOffice: 'office', RetailStandalone: 'shop', SecondarySchool: 'school', Warehouse: 'warehouse', Grocery: 'grocery', LargeHotel: 'hotel' };
const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;

if (inPool(import.meta.url)) {
  const solver = createSolver({ timeLimit: 300 }), { buildings } = read('../data/raw/comstock_hourly.json');
  servePool(async ({ i, demandCharge }) => {
    const { result: r, checks } = await runOnLoad(solver, Float64Array.from(buildings[i].kw), { tariff: { ...market.tariffs.mixed, demandCharge }, battery: { ...market.battery, size: 'best' } });
    const failed = checks.filter((c) => !c.pass);
    if (failed.length) throw new Error(`failed checks: ${failed.map((c) => `${c.id} ${c.found}`).join(', ')}`);
    return { site: r.site, bill: round(r.billBefore.total, 0), kw: round(r.battery.kw, 1), kwh: round(r.battery.kwh, 1), perfect: round(r.perfectForesight.netSaving, 0), tracker: round(r.billTracker.netSaving, 0), simple: round(r.simpleController.netSaving, 0), best: round(r.bestForTracker.netSaving, 0), bestKw: round(r.bestForTracker.kw, 1) };
  });
} else {
  const { buildings, totals } = read('../data/raw/comstock_hourly.json');
  const runs = await runPool(new URL(import.meta.url), CHARGES.flatMap((demandCharge) => buildings.map((_, i) => ({ i, demandCharge }))));

  // Typical days of each building type's total, against its mean load: winter weekday, summer weekday, weekend.
  // Holidays are left out: ComStock's buildings work through them.
  const typical = {};
  for (const [kind, kw] of Object.entries(totals)) {
    const sum = [0, 1, 2].map(() => new Float64Array(24)), n = [0, 0, 0];
    for (let t = 0; t < HOURS; t++) {
      const k = HOLIDAYS.includes(DAY[t]) ? -1 : DAY_OFF[t] ? 2 : MONTH[t] === 11 || MONTH[t] <= 1 ? 0 : MONTH[t] >= 5 && MONTH[t] <= 7 ? 1 : -1;
      if (k < 0) continue;
      sum[k][HOUR[t]] += kw[t];
      if (HOUR[t] === 0) n[k]++;
    }
    const [winter, summer, weekend] = sum.map((a, k) => Array.from(a, (x) => round(x / n[k], 3)));
    typical[NAMES[kind]] = { winter, summer, weekend };
  }
  const list = buildings.map((b, i) => {
    const at = CHARGES.map((_, c) => runs[c * buildings.length + i]), { peakKw, loadFactor, peakLasts } = at[0].site;
    return { type: NAMES[b.type], id: b.id, ft2: b.ft2, peakKw: round(peakKw, 0), loadFactor: round(loadFactor, 2), peakLasts: round(peakLasts, 1), runs: at.map(({ site, ...r }) => r) };
  });
  const out = new URL('../data/comstock.json', import.meta.url);
  writeFileSync(out, `{"source":"ComStock 2025 Release 3 (AMY 2018), National Laboratory of the Rockies, CC BY 4.0, https://doi.org/10.25984/1876417","changes":"Hourly averages in Colorado standard time; battery results added by this demo.","engine":"${ENGINE_VERSION}","charges":${JSON.stringify(CHARGES)},"typical":${JSON.stringify(typical)},"buildings":[\n${list.map((b) => JSON.stringify(b)).join(',\n')}\n]}\n`);
  console.log(`wrote ${fileURLToPath(out)}`);
}
