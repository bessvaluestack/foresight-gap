// One case from start to finish: read the inputs, run the three controllers, check the arithmetic.

import { HOURS } from './calendar.js';
import { buildLoad, buildSolar, describeLoad } from './profiles.js';
import { RULES, billWithout, bestForController, controller, optimizer, yearBill, yearlyCost } from './dispatch.js';

export const ENGINE_VERSION = '1.2.0';

// Every number a case can set: where it lives, what it means and the range the engine accepts.
export const FIELDS = [
  ['building.peakKw', 'Peak load', 'kW', 50, 5000, 'the highest hour of the year'],
  ['building.baseShare', 'Load when closed', 'share', 0.05, 0.95, 'against the load when open'],
  ['building.openHour', 'Opens at', 'hour', 0, 23, 'hour of the day, 0 to 23'],
  ['building.openHours', 'Open for', 'hours', 1, 24, 'hours a day'],
  ['building.weekendShare', 'Weekend/Holiday activity', 'share', 0, 1, 'against a weekday'],
  ['building.coolingShare', 'Summer cooling', 'share', 0, 0.6, 'share of the open load that follows summer heat'],
  ['building.spikeShare', 'Equipment spikes', 'share', 0, 0.8, 'height against the open load'],
  ['building.spikeDays', 'Days with a spike', 'share', 0, 1, 'share of open days, at a random time'],
  ['building.noise', 'Hour-to-hour noise', 'share', 0, 0.08, 'randomness between hours'],
  ['building.seed', 'Random year', 'number', 1, 999999, 'the same seed always gives the same year'],
  ['solar.shareOfUse', 'Rooftop solar', 'share', 0, 0.8, 'yearly output against yearly use'],
  ['solar.yieldKwhPerKw', 'Solar yield', 'kWh/kW', 600, 2400, 'yearly output of one kW'],
  ['solar.latitude', 'Latitude', 'degrees', 20, 60, 'sets the length of the days'],
  ['solar.tilt', 'Panel tilt', 'degrees', 0, 60, 'facing south'],
  ['solar.seed', 'Random weather', 'number', 1, 999999, 'picks the cloudy days'],
  ['tariff.demandCharge', 'Demand charge', '$/kW-month', 0, 80, "on each month's highest hour; the average of the twelve months"],
  ['tariff.supplyPrice', 'Supply price', '$/kWh', 0, 1, 'the average of the year'],
  ['tariff.supplySwing', 'Supply price swings', 'share', 0, 2, '0% is a fixed price, 100% an ordinary hourly market'],
  ['tariff.supplySeed', 'Random prices', 'number', 1, 999999, "picks the year's price swings"],
  ['tariff.deliveryPeakPrice', 'Peak delivery price', '$/kWh', 0, 1, 'weekdays in the peak window, except holidays'],
  ['tariff.deliveryOffPeakPrice', 'Off-peak delivery price', '$/kWh', 0, 1, 'all other hours'],
  ['tariff.summerRatio', 'Summer delivery rates', 'times', 1, 4, 'June to September against the other months, for delivery prices and the demand charge'],
  ['tariff.peakFrom', 'Peak window starts', 'hour', 0, 23, 'hour of the day'],
  ['tariff.peakTo', 'Peak window ends', 'hour', 1, 24, 'hour of the day'],
  ['tariff.exportShare', 'Paid for exports', 'share', 0, 1, "of that hour's supply price; solar only, the battery never exports"],
  ['battery.costPerKw', 'Battery cost per kW', '$/kW', 0, 3000, 'installed'],
  ['battery.costPerKwh', 'Battery cost per kWh', '$/kWh', 0, 3000, 'installed'],
  ['battery.fixedCost', 'Fixed project cost', '$', 0, 1000000, 'engineering, permits and connection'],
  ['battery.lifeYears', 'Battery life', 'years', 1, 30, 'spreads the cost'],
  ['battery.discountRate', 'Discount rate', 'share', 0, 0.3, 'a year'],
  ['battery.upkeepShare', 'Upkeep', 'share', 0, 0.2, 'of the installed cost, a year'],
  ['battery.roundTripEfficiency', 'Round-trip efficiency', 'share', 0.5, 1, 'energy out against energy in'],
  ['battery.wearPerKwh', 'Wear cost', '$/kWh', 0, 1, 'on each kWh discharged, in the dispatch only'],
].map(([path, label, unit, min, max, note]) => ({ path, label, unit, min, max, note }));

/** Whom the battery can be sized for, by the name a case gives in battery.size. */
export const SIZED_FOR = { best: 'perfect', 'best-for-tracker': 'tracker', 'best-for-simple': 'simple' };

const WHOLE = new Set(['building.openHour', 'building.openHours', 'building.seed', 'solar.seed', 'tariff.supplySeed', 'tariff.peakFrom', 'tariff.peakTo', 'battery.lifeYears']);
export const readPath = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

const GROUPS = ['building', 'solar', 'tariff', 'battery'];
const isTable = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

/**
 * Turn a short case file into explicit inputs. The case names a building type and a tariff type from the
 * market file and overrides what it knows. Returns { inputs, own, problems }. `own` lists the case's own
 * inputs: every value that differs from the market file or comes with a source.
 */
export function resolveCase(file, market) {
  if (!isTable(file)) return { inputs: {}, own: [], problems: ['A case must be a JSON object.'] };
  const problems = [], inputs = {}, pack = {}, sources = isTable(file.sources) ? file.sources : {};
  for (const key of Object.keys(file)) {
    if (key === 'title' || key === 'market') continue;
    if (key !== 'sources' && !GROUPS.includes(key)) problems.push(`"${key}" is not part of a case. Use title, market, ${GROUPS.join(', ')} and sources.`);
    else if (!isTable(file[key])) problems.push(`"${key}" must be an object.`);
  }
  const pick = (kind, table) => {
    const name = file[kind]?.type ?? Object.keys(table)[0], found = Object.hasOwn(table, name);
    if (!found) problems.push(`${kind}.type "${name}" is not in the market file. Use one of: ${Object.keys(table).join(', ')}.`);
    return found ? { type: name, ...table[name] } : { type: null, ...Object.values(table)[0] };
  };
  pack.building = pick('building', market.buildings);
  pack.tariff = pick('tariff', market.tariffs);
  pack.solar = market.solar;
  pack.battery = market.battery;
  const known = new Set([...FIELDS.map((f) => f.path), 'battery.size', 'building.type', 'tariff.type']);
  for (const path of Object.keys(sources)) if (!known.has(path)) problems.push(`sources names "${path}", which is not an input.`);
  for (const group of GROUPS) {
    const given = isTable(file[group]) ? file[group] : {};
    inputs[group] = {};
    for (const key of Object.keys(given)) if (!known.has(`${group}.${key}`)) problems.push(`${group}.${key} is not an input. Run "node foresight.mjs fields" for the list.`);
    if (pack[group].type) inputs[group].type = pack[group].type;
    for (const f of FIELDS.filter((x) => x.path.startsWith(group + '.'))) {
      const key = f.path.slice(group.length + 1), v = given[key] ?? pack[group][key];
      if (typeof v !== 'number' || !Number.isFinite(v)) problems.push(`${f.path} must be a number.`);
      else if (v < f.min || v > f.max) problems.push(`${f.path} is ${v}; it must be between ${f.min} and ${f.max} (${f.unit}).`);
      else if (WHOLE.has(f.path) && !Number.isInteger(v)) problems.push(`${f.path} is ${v}; it must be a whole number.`);
      inputs[group][key] = v;
    }
  }
  const size = file.battery?.size ?? 'best';
  if (typeof size === 'string' && Object.hasOwn(SIZED_FOR, size)) inputs.battery.size = size;
  else if (Number.isFinite(size?.kw) && Number.isFinite(size?.kwh) && size.kw >= 1 && size.kwh >= 1 && size.kw <= 20000 && size.kwh <= 200000) inputs.battery.size = { kw: size.kw, kwh: size.kwh };
  else problems.push(`battery.size must be ${Object.keys(SIZED_FOR).map((x) => `"${x}"`).join(', ')} or { "kw": …, "kwh": … }, each at least 1.`);
  const { tariff } = inputs;
  if (tariff.peakTo <= tariff.peakFrom) problems.push('tariff.peakTo must be later than tariff.peakFrom.');

  const own = [], note = (path, value, marketValue) => {
    const source = typeof sources[path] === 'string' && sources[path].trim() ? sources[path] : null;
    if (value !== marketValue || source) own.push({ path, value, marketValue, source });
  };
  for (const f of FIELDS) note(f.path, readPath(inputs, f.path), readPath(pack, f.path));
  note('battery.size', inputs.battery.size, 'best');
  return { inputs, own, problems };
}

/** What stops a market file from being used. A real market (fictional: false) needs a source for every number. */
export function marketProblems(market) {
  const problems = new Set();
  for (const part of ['tariffs', 'buildings', 'solar', 'battery']) if (!isTable(market?.[part]) || !Object.keys(market[part]).length) problems.add(`${part} is missing.`);
  if (problems.size) return [...problems];
  for (const kind of ['tariff', 'building']) for (const type of Object.keys(market[`${kind}s`])) for (const p of resolveCase({ [kind]: { type } }, market).problems) problems.add(`${kind}s.${type}: ${p}`);
  if (typeof market.version !== 'string') problems.add('version is missing.');
  if (market.fictional !== true) {
    const numbers = (at, table) => Object.entries(table).flatMap(([k, v]) => (isTable(v) ? numbers(`${at}.${k}`, v) : typeof v === 'number' ? [`${at}.${k}`] : []));
    for (const path of ['tariffs', 'buildings', 'solar', 'battery'].flatMap((part) => numbers(part, market[part]))) {
      const source = market.sources?.[path];
      if (typeof source !== 'string' || !source.trim()) problems.add(`${path} has no entry in "sources". Every number in a real market needs one.`);
    }
  }
  return [...problems];
}

/** The building's hourly load, its solar and the net of the two. */
export function buildSite(inputs) {
  const load = buildLoad(inputs.building), use = load.reduce((a, b) => a + b, 0);
  const solarKw = (inputs.solar.shareOfUse * use) / inputs.solar.yieldKwhPerKw;
  const one = solarKw > 0 ? buildSolar(inputs.solar) : null;
  const net = one ? load.map((x, t) => x - solarKw * one[t]) : load;
  return { load, net, solarKw, ...describeLoad(net), annualUse: use };
}

const HELD = 0.5; // kW or kWh below which the optimizer has in effect chosen no battery

/**
 * Run a case. `quick` sizes the battery from typical days only and skips the hourly ceiling and the checks.
 * Money is in dollars a year unless named otherwise.
 */
export async function runCase(solver, inputs, options) {
  const { load, net, solarKw, ...site } = buildSite(inputs);
  const run = await runOnLoad(solver, net, inputs, options);
  return { ...run, result: { site: { ...run.result.site, annualUse: site.annualUse, solarKw }, ...without(run.result, 'site') }, hours: { ...run.hours, load } };
}

const without = (obj, key) => Object.fromEntries(Object.entries(obj).filter(([k]) => k !== key));

/** The same run on any year of hourly net load (kW), such as a ComStock building. */
export async function runOnLoad(solver, net, inputs, { quick = false } = {}) {
  const ideal = optimizer(solver, net, inputs.tariff, inputs.battery, { quick });
  try { return await solveWith(ideal, net, inputs, quick); } finally { ideal.close(); }
}

async function solveWith(optimum, net, { tariff, battery }, quick) {
  const site = describeLoad(net), sizedFor = SIZED_FOR[battery.size] ?? null;
  const before = billWithout(net, tariff), cost = yearlyCost(battery);
  const costOf = ({ kw, kwh }) => cost.perKw * kw + cost.perKwh * kwh + cost.fixed;

  let ideal = await optimum.solve(sizedFor ? null : battery.size);
  const found = ideal.kw > HELD && ideal.kwh > HELD;
  // The solver weighs each kW and kWh but not the fixed cost. If the best battery does not cover that too,
  // the best choice is no battery, and this one is only a near miss.
  let has = found && (!sizedFor || ideal.billSaving > costOf(ideal));
  const nearMiss = sizedFor === 'perfect' && found && !has ? { kw: ideal.kw, kwh: ideal.kwh, netSaving: ideal.billSaving - costOf(ideal) } : null;
  // Where no battery saves with perfect foresight none can for a controller, so there is nothing to search.
  const bestFor = (rule) => (has || !sizedFor ? bestForController(net, tariff, battery, RULES[rule], has ? { kw: ideal.kw, kwh: ideal.kwh } : null) : { kw: 0, kwh: 0, billSaving: 0, netSaving: 0 });
  const bestForTracker = bestFor('tracker');
  if (sizedFor === 'tracker' || sizedFor === 'simple') {
    const best = sizedFor === 'tracker' ? bestForTracker : bestFor('simple');
    has = best.kw > 0;
    if (has) ideal = await optimum.solve(best, battery, { fresh: true });
  }

  const size = has ? { kw: ideal.kw, kwh: ideal.kwh } : { kw: 0, kwh: 0 }, yearly = has ? costOf(size) : 0;
  const capex = has ? battery.costPerKw * size.kw + battery.costPerKwh * size.kwh + battery.fixedCost : 0;
  const money = (billSaving) => {
    const kept = billSaving - battery.upkeepShare * capex;
    return { billSaving, netSaving: billSaving - yearly, paybackYears: has && kept > 0 ? capex / kept : null };
  };
  const simple = has ? controller(net, tariff, battery, size, RULES.simple) : null, tracker = has ? controller(net, tariff, battery, size, RULES.tracker) : null;
  const perfect = money(has ? ideal.billSaving : 0), saves = (run) => money(run ? before.total - run.bill.total : 0), share = (x) => (perfect.billSaving > 0 ? x.billSaving / perfect.billSaving : null);
  const simpleSaves = saves(simple), trackerSaves = saves(tracker);

  const result = {
    site: { peakKw: site.peakKw, loadFactor: site.loadFactor, peakLasts: site.peakLasts },
    billBefore: { energy: before.energy - before.credit, demand: before.demand, total: before.total },
    battery: { kw: size.kw, kwh: size.kwh, installedCost: capex, yearlyCost: yearly },
    nearMiss,
    perfectForesight: perfect,
    billTracker: { ...trackerSaves, keptShare: share(trackerSaves) },
    simpleController: { ...simpleSaves, keptShare: share(simpleSaves) },
    bestForTracker,
  };
  if (quick) return { result, hours: { net, simple, tracker } };
  return { result, checks: check(net, tariff, battery, cost, ideal, [tracker, simple].filter(Boolean), before), hours: { net, perfect: has ? ideal : null, simple, tracker } };
}

// Checks on every full run. They test the arithmetic, not whether the inputs are right.
function check(net, tariff, battery, cost, ideal, rules, before) {
  const eta = Math.sqrt(battery.roundTripEfficiency), runs = [ideal, ...rules];
  let imbalance = 0, outside = 0, drift = 0, exported = 0, wear = 0;
  for (const r of runs) {
    for (let t = 0; t < HOURS; t++) {
      imbalance = Math.max(imbalance, Math.abs(r.grid[t] - r.sold[t] - net[t] - r.charge[t] + r.discharge[t]));
      outside = Math.max(outside, r.charge[t] - r.kw, r.discharge[t] - r.kw, r.stored[t] - r.kwh, -r.stored[t]);
      if (t + 1 < HOURS) drift = Math.max(drift, Math.abs(r.stored[t + 1] - r.stored[t] - eta * r.charge[t] + r.discharge[t] / eta));
      exported = Math.max(exported, r.sold[t] - Math.max(0, -net[t]));
    }
  }
  for (let t = 0; t < HOURS; t++) wear += battery.wearPerKwh * ideal.discharge[t];
  const rebuilt = yearBill(ideal.grid, ideal.sold, tariff).total + cost.perKw * ideal.kw + cost.perKwh * ideal.kwh + wear;
  const billGap = Math.abs(rebuilt - ideal.objective), lead = Math.max(0, ...rules.map((r) => ideal.bill.total - r.bill.total));
  const item = (id, label, value, limit, unit) => ({ id, label, pass: value <= limit, found: value, limit, unit });
  return [
    item('balance', 'Power in equals power out, every hour', imbalance, 0.01, 'kW'),
    item('limits', 'The battery stays within its kW and kWh', outside, 0.01, 'kW or kWh'),
    item('losses', 'Stored energy follows the stated efficiency', drift, 0.01, 'kWh'),
    item('export', 'The battery never sells to the grid', exported, 0.01, 'kW'),
    item('bill', "A separate bill calculation matches the solver's total", billGap, Math.max(1, 0.0001 * before.total), '$'),
    item('ceiling', 'No controller beats perfect foresight', lead, Math.max(1, 0.0005 * before.total), '$'),
  ];
}
