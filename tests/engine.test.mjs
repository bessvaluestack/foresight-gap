import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DAY, HOLIDAYS, HOUR, HOURS, MONTH, DAY_OFF, dayLabel } from '../engine/calendar.js';
import { buildLoad, buildSolar, describeLoad } from '../engine/profiles.js';
import { RULES, bestForController, controller, optimizer, yearBill, yearlyCost } from '../engine/dispatch.js';
import { isPeakHour, isSummer, ratesOf } from '../engine/prices.js';
import { FIELDS, marketProblems, resolveCase, runCase } from '../engine/case.js';
import { createSolver } from '../engine/solver.js';

const market = JSON.parse(readFileSync(new URL('../market/demo-market.json', import.meta.url)));
const solver = createSolver({ timeLimit: 120 });
const ready = (file) => { const r = resolveCase(file, market); assert.deepEqual(r.problems, []); return r.inputs; };

test('the calendar is a 365-day year that starts on a Monday', () => {
  assert.equal(HOURS, 8760);
  assert.equal(dayLabel(0), 'Mon 1 Jan');
  assert.equal(dayLabel(364), 'Mon 31 Dec');
  assert.equal(dayLabel(59), 'Thu 1 Mar');
  assert.equal(DAY_OFF.reduce((a, b) => a + b, 0), (104 + 6) * 24);
  assert.deepEqual(HOLIDAYS.map(dayLabel), ['Mon 1 Jan', 'Mon 28 May', 'Wed 4 Jul', 'Mon 3 Sep', 'Thu 22 Nov', 'Tue 25 Dec']);
  assert.deepEqual([MONTH[8759], DAY[8759], HOUR[8759]], [11, 364, 23]);
});

test('a generated load repeats exactly, peaks where asked and changes with its seed', () => {
  for (const b of Object.values(market.buildings)) {
    const a = buildLoad(b), again = buildLoad(b), other = buildLoad({ ...b, seed: b.seed + 1 });
    assert.deepEqual(a, again);
    assert.notDeepEqual(a, other);
    assert.ok(Math.abs(Math.max(...a) - b.peakKw) < 1e-9);
    assert.ok(Math.min(...a) > 0);
  }
});

test('solar yields what it should and nothing at night', () => {
  const s = buildSolar(market.solar);
  assert.ok(Math.abs(s.reduce((a, b) => a + b, 0) / market.solar.yieldKwhPerKw - 1) < 0.01);
  for (let t = 0; t < HOURS; t++) if (HOUR[t] < 4 || HOUR[t] > 20) assert.equal(s[t], 0);
});

test('the bill adds up on a load small enough to do by hand', () => {
  const grid = new Float64Array(HOURS).fill(10), none = new Float64Array(HOURS);
  grid[36] = 50; // Tuesday 2 January, noon: a peak-price hour
  const tariff = { demandCharge: 20, supplyPrice: 0.06, supplySwing: 0, supplySeed: 1, deliveryPeakPrice: 0.14, deliveryOffPeakPrice: 0.04, summerRatio: 1, peakFrom: 12, peakTo: 20, exportShare: 0.5 };
  const b = yearBill(grid, none, tariff), peakHours = 255 * 8;
  assert.ok(Math.abs(b.energy - (10 * (peakHours * 0.2 + (HOURS - peakHours) * 0.1) + 40 * 0.2)) < 1e-6);
  assert.ok(Math.abs(b.demand - 20 * (50 + 11 * 10)) < 1e-9);
  const summer = yearBill(grid, none, { ...tariff, summerRatio: 2 }); // 12 / (8 + 4 * 2) = 0.75 of the rate, and 1.5 in the four summer months
  assert.ok(Math.abs(summer.demand - 20 * (0.75 * (50 + 7 * 10) + 1.5 * 4 * 10)) < 1e-9);
});

test('prices move as described: the right averages, dear evenings, and never less for an import than for an export', () => {
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  for (const tariff of Object.values(market.tariffs)) {
    const r = ratesOf(tariff), hour = (h) => mean(r.supply.filter((_, t) => HOUR[t] === h));
    assert.ok(Math.abs(mean(r.supply) - tariff.supplyPrice) < 1e-9);
    assert.ok(Math.abs(mean(r.demand) - tariff.demandCharge) < 1e-9);
    assert.ok(hour(18) > 1.5 * hour(4) && Math.max(...r.supply) > 4 * tariff.supplyPrice && Math.min(...r.supply) > 0);
    r.demand.forEach((x, m) => assert.equal(x > tariff.demandCharge, isSummer(m)));
    for (let t = 0; t < HOURS; t++) assert.ok(r.price[t] >= r.credit[t]);
    assert.ok(r.delivery.every((x, t) => t >= 24 * 31 || x === r.delivery[isPeakHour(t, tariff) ? 24 + tariff.peakFrom : 0]));
    assert.deepEqual(ratesOf({ ...tariff }), r);
    assert.notDeepEqual(ratesOf({ ...tariff, supplySeed: 99 }).supply, r.supply);
    assert.ok(ratesOf({ ...tariff, supplySwing: 0 }).supply.every((x) => Math.abs(x - tariff.supplyPrice) < 1e-12));
  }
});

test('the yearly cost matches the annuity formula', () => {
  const c = yearlyCost({ ...market.battery, costPerKw: 100, costPerKwh: 0, fixedCost: 0, discountRate: 0, lifeYears: 10, upkeepShare: 0.02 });
  assert.ok(Math.abs(c.perKw - 12) < 1e-9);
});

test('how long a peak lasts is measured in hours of storage per kW cut', () => {
  const net = new Float64Array(HOURS).fill(50);
  for (let t = 0; t < HOURS; t++) if (HOUR[t] >= 10 && HOUR[t] < 13) net[t] = 100;
  assert.ok(Math.abs(describeLoad(net).peakLasts - 3) < 1e-9);
});

test('neither controller can see ahead: changing a later day changes nothing before it', () => {
  const net = buildLoad(market.buildings.generic), size = { kw: 40, kwh: 80 }, tariff = market.tariffs.mixed, changed = net.slice(), cut = 200 * 24;
  for (let t = cut; t < 330 * 24; t++) changed[t] = net[t] * 1.3; // leave December alone: January looks back into it
  for (const rule of Object.values(RULES)) {
    const a = controller(net, tariff, market.battery, size, rule), b = controller(changed, tariff, market.battery, size, rule);
    assert.deepEqual(a.grid.slice(0, cut), b.grid.slice(0, cut));
    assert.notDeepEqual(a.grid.slice(cut), b.grid.slice(cut));
  }
});

test("the bill tracker never aims below the month's billed peak, starts each month afresh and can lower its aim", () => {
  let lowered = 0, fresh = 0;
  for (const building of Object.values(market.buildings)) {
    const run = controller(buildLoad(building), market.tariffs.mixed, market.battery, { kw: 40, kwh: 80 }, RULES.tracker);
    for (let t = 0, billed = 0; t < HOURS; t++) {
      const newMonth = t > 0 && MONTH[t] !== MONTH[t - 1];
      if (newMonth && run.cap[t] < billed) fresh++;
      if (newMonth) billed = 0;
      assert.ok(run.cap[t] >= billed - 1e-9);
      if (t && !newMonth && run.cap[t] < run.cap[t - 1] - 1e-9) { assert.equal(HOUR[t], 0); lowered++; }
      billed = Math.max(billed, run.grid[t]);
    }
  }
  assert.ok(fresh > 0 && lowered > 0);
});

test('every check passes on each tariff, with and without solar, and foresight never loses', async () => {
  for (const [building, tariff, share] of [['generic', 'mixed', 0], ['school', 'demand-heavy', 0.4], ['shop', 'time-of-use', 0.2]]) {
    const { result, checks } = await runCase(solver, ready({ building: { type: building }, tariff: { type: tariff }, solar: { shareOfUse: share } }));
    assert.deepEqual(checks.filter((c) => !c.pass), [], `${building} ${tariff}`);
    assert.ok(result.perfectForesight.billSaving >= Math.max(result.simpleController.billSaving, result.billTracker.billSaving));
    assert.ok(result.bestForTracker.netSaving >= Math.max(0, result.billTracker.netSaving) - 1, 'the best size is at least as good as the given one');
  }
});

test('a battery sized for a controller suits it at least as well as the one sized for perfect foresight', async () => {
  const at = async (size) => (await runCase(solver, ready({ building: { spikeShare: 0.2 }, tariff: { demandCharge: 40 }, battery: { size } }))).result;
  const [best, tracker, simple] = [await at('best'), await at('best-for-tracker'), await at('best-for-simple')];
  assert.ok(tracker.billTracker.netSaving >= best.billTracker.netSaving && simple.simpleController.netSaving >= best.simpleController.netSaving);
  assert.ok(best.perfectForesight.netSaving >= Math.max(tracker.perfectForesight.netSaving, simple.perfectForesight.netSaving) - 1);
  assert.ok(Math.abs(tracker.billTracker.netSaving - best.bestForTracker.netSaving) < 1 && tracker.battery.kw !== best.battery.kw);
});

test('an optimizer solved again gives the same answer as a fresh one', async () => {
  const { tariff, battery, building } = ready({ tariff: { demandCharge: 40 } }), net = buildLoad(building), dear = { ...battery, costPerKwh: 400 };
  const again = optimizer(solver, net, tariff, battery), fresh = optimizer(solver, net, tariff, dear);
  try {
    await again.solve();
    await again.solve({ kw: 20, kwh: 40 });
    const [a, b] = [await again.solve(null, dear), await fresh.solve()];
    assert.ok(Math.abs(a.objective - b.objective) < 0.1 && Math.abs(a.kw - b.kw) < 0.1 && Math.abs(a.kwh - b.kwh) < 0.1);
  } finally { again.close(); fresh.close(); }
});

test('the quick estimate lands near the full year', async () => {
  const inputs = ready({ building: { type: 'generic', spikeShare: 0.2 }, tariff: { type: 'mixed', demandCharge: 30 } });
  const [quick, full] = [await runCase(solver, inputs, { quick: true }), await runCase(solver, inputs)];
  const q = quick.result.perfectForesight.billSaving, f = full.result.perfectForesight.billSaving;
  assert.ok(Math.abs(q / f - 1) < 0.25, `quick ${q.toFixed(0)}, full ${f.toFixed(0)}`);
});

test('no size is offered when none saves money', () => {
  const flat = new Float64Array(HOURS).fill(100);
  assert.equal(bestForController(flat, { ...market.tariffs.mixed, supplySwing: 0, deliveryPeakPrice: 0.025 }, market.battery, RULES.tracker).kw, 0);
});

test('a battery that cannot cover its fixed cost is a near miss, not the best choice', async () => {
  const at = (demandCharge) => runCase(solver, ready({ building: { spikeShare: 0.12 }, tariff: { demandCharge } })).then((r) => r.result);
  const [near, saves] = [await at(20), await at(30)];
  assert.deepEqual([near.battery.kw, near.perfectForesight.netSaving, near.billTracker.netSaving, near.simpleController.netSaving], [0, 0, 0, 0]);
  assert.ok(near.nearMiss.kw > 0 && near.nearMiss.netSaving < 0);
  assert.ok(saves.battery.kw > 0 && saves.perfectForesight.netSaving > 0);
  assert.equal(saves.nearMiss, null);
});

test('a value with a source is listed even when it equals the market value', () => {
  const { own } = resolveCase({ tariff: { demandCharge: 20 }, building: { peakKw: 400 }, sources: { 'tariff.demandCharge': 'June bill, page 2' } }, market);
  assert.deepEqual(own.map((c) => [c.path, c.source]), [['building.peakKw', null], ['tariff.demandCharge', 'June bill, page 2']]);
});

test('a bad case file is refused with a reason, not run', () => {
  const says = (file, pattern) => assert.match(resolveCase(file, market).problems.join('\n'), pattern);
  says({ building: { type: 'castle' } }, /castle/);
  says({ building: { type: 'constructor' } }, /constructor/);
  says({ bulding: { type: 'office' } }, /"bulding" is not part of a case/);
  says({ building: 500 }, /must be an object/);
  says({ sources: { 'tariff.demandcharge': 'June bill' } }, /not an input/);
  says(null, /JSON object/);
  says({ building: { peakKw: 5 } }, /between 50 and 5000/);
  says({ building: { peakKw: '500' } }, /must be a number/);
  says({ building: { peakKW: 500 } }, /peakKW is not an input/);
  says({ building: { openHour: 7.5 } }, /whole number/);
  says({ tariff: { peakFrom: 20, peakTo: 12 } }, /later than/);
  says({ tariff: { exportShare: 1.5 } }, /exportShare/);
  says({ tariff: { peakPrice: 0.2 } }, /peakPrice is not an input/);
  says({ battery: { size: { kw: 0, kwh: 100 } } }, /battery\.size/);
  says({ battery: { size: 'constructor' } }, /best-for-tracker/);
  assert.deepEqual(resolveCase({}, market).problems, []);
});

test('a real market is refused until every number has a source', () => {
  assert.deepEqual(marketProblems(market), []);
  const real = { ...structuredClone(market), fictional: false }, missing = marketProblems(real);
  assert.ok(missing.some((p) => p.startsWith('tariffs.mixed.demandCharge has no entry')));
  real.sources = Object.fromEntries(missing.map((p) => [p.split(' ')[0], 'Filed tariff, page 1']));
  assert.deepEqual(marketProblems(real), []);
  real.tariffs.mixed.demandCharge = 900;
  assert.match(marketProblems(real).join(), /between 0 and 80/);
  assert.ok(marketProblems({}).length && marketProblems(null).length);
});

test('every input has a value in range in every market type', () => {
  for (const type of Object.keys(market.buildings)) assert.deepEqual(resolveCase({ building: { type } }, market).problems, []);
  for (const type of Object.keys(market.tariffs)) assert.deepEqual(resolveCase({ tariff: { type } }, market).problems, []);
  assert.equal(new Set(FIELDS.map((f) => f.path)).size, FIELDS.length);
});
