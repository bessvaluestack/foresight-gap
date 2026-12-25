// The electricity bill, and the three ways this demo runs a battery against it:
//   perfectForesight   a linear program that sees the whole year (the ceiling)
//   controller, twice  a rule that knows the past and today's published prices. The simple one sets its aim once
//                      a month; the bill tracker works it out again each morning, against the bill so far

import { HOURS, MONTH, DAY, HOUR, DAY_OFF } from './calendar.js';
import { ratesOf } from './prices.js';

// ---------------------------------------------------------------- the bill

/** The year's bill for hourly import and export (kW). Demand is charged on each month's highest hour of import. */
export function yearBill(grid, sold, tariff) {
  const { price, credit: paid, demand: charge } = ratesOf(tariff);
  let energy = 0, credit = 0;
  const peaks = new Float64Array(12);
  for (let t = 0; t < HOURS; t++) {
    energy += grid[t] * price[t];
    credit += sold[t] * paid[t];
    peaks[MONTH[t]] = Math.max(peaks[MONTH[t]], grid[t]);
  }
  const demand = peaks.reduce((sum, x, m) => sum + x * charge[m], 0);
  return { energy, credit, demand, total: energy + demand - credit, peaks };
}

export const billWithout = (net, tariff) => yearBill(net.map((x) => Math.max(0, x)), net.map((x) => Math.max(0, -x)), tariff);

/** Yearly cost of a battery project: the installed cost as an annuity, plus upkeep. */
export function yearlyCost(b) {
  const annuity = b.discountRate > 0 ? b.discountRate / (1 - (1 + b.discountRate) ** -b.lifeYears) : 1 / b.lifeYears;
  const factor = annuity + b.upkeepShare;
  return { perKw: b.costPerKw * factor, perKwh: b.costPerKwh * factor, fixed: b.fixedCost * factor };
}

// ---------------------------------------------------------------- perfect foresight

const num = (x) => (Math.abs(x) < 5e-7 ? 0 : x).toFixed(6);

// One linear program for any set of hours. `steps` lists them; each block in `blocks` is a run of
// consecutive steps whose battery ends as full as it began.
//   g grid import, x export, c charge, d discharge, s stored energy at the start of the hour,
//   m the month's peak, P and E the battery's kW and kWh
function program({ steps, blocks, demand }, battery, size) {
  const eta = Math.sqrt(battery.roundTripEfficiency), cost = yearlyCost(battery), wear = battery.wearPerKwh;
  const goal = [], rows = [], bounds = [];
  steps.forEach((k, i) => {
    const spare = Math.max(0, -k.net); // solar beyond the load; only this may be exported
    goal.push(`+ ${num(k.price * k.weight)} g${i} + ${num(wear * k.weight)} d${i}${spare ? ` - ${num(k.credit * k.weight)} x${i}` : ''}`);
    rows.push(`a${i}: g${i}${spare ? ` - x${i}` : ''} - c${i} + d${i} = ${num(k.net)}`);
    rows.push(`b${i}: c${i} + d${i} - P <= 0`);
    rows.push(`f${i}: s${i} - E <= 0`);
    rows.push(`h${i}: g${i} - m${k.month} <= 0`);
    if (spare) bounds.push(`x${i} <= ${num(spare)}`);
  });
  for (const block of blocks) {
    block.forEach((i, j) => rows.push(`k${i}: s${block[(j + 1) % block.length]} - s${i} - ${num(eta)} c${i} + ${num(1 / eta)} d${i} = 0`));
  }
  for (let m = 0; m < 12; m++) goal.push(`+ ${num(demand[m])} m${m}`);
  goal.push(`+ ${num(cost.perKw)} P + ${num(cost.perKwh)} E`);
  bounds.push(size ? `P = ${num(size.kw)}` : 'P <= 100000', size ? `E = ${num(size.kwh)}` : 'E <= 1000000');
  return `Minimize\n goal: ${goal.join('\n ')}\nSubject To\n ${rows.join('\n ')}\nBounds\n ${bounds.join('\n ')}\nEnd\n`;
}

const wholeYear = (net, { price, credit, demand }) => ({
  steps: Array.from({ length: HOURS }, (_, t) => ({ net: net[t], month: MONTH[t], price: price[t], credit: credit[t], weight: 1 })),
  blocks: [Array.from({ length: HOURS }, (_, t) => t)],
  demand,
});

// Four days stand for each month: its two weekdays with the highest peaks, the mean of its other weekdays
// and its mean weekend or holiday.
function typicalDays(net, { price, credit, demand }) {
  const steps = [], blocks = [];
  for (let m = 0; m < 12; m++) {
    const days = [];
    for (let d = 0; d < 365; d++) if (MONTH[d * 24] === m) days.push(d);
    const top = (d) => { let x = -Infinity; for (let h = 0; h < 24; h++) x = Math.max(x, net[d * 24 + h]); return x; };
    const work = days.filter((d) => !DAY_OFF[d * 24]).sort((a, b) => top(b) - top(a) || a - b), rest = days.filter((d) => DAY_OFF[d * 24]);
    for (const [group, weight] of [[[work[0]], 1], [[work[1]], 1], [work.slice(2), work.length - 2], [rest, rest.length]]) {
      const block = [], mean = (a, h) => group.reduce((sum, d) => sum + a[d * 24 + h], 0) / group.length;
      for (let h = 0; h < 24; h++) {
        block.push(steps.length);
        steps.push({ net: mean(net, h), month: m, price: mean(price, h), credit: mean(credit, h), weight });
      }
      blocks.push(block);
    }
  }
  return { steps, blocks, demand };
}

async function optimum(solver, lp) {
  const r = await solver.solve(lp);
  if (r.Status !== 'Optimal') throw new Error(`The solver stopped without an answer (${r.Status}).`);
  return r;
}

/**
 * The best a battery could do knowing every hour of the year in advance.
 * Sizes the battery too, unless `size` fixes it. Returns the size, hourly flows and the year's bill.
 */
export async function perfectForesight(solver, net, tariff, battery, size) {
  const r = await optimum(solver, program(wholeYear(net, ratesOf(tariff)), battery, size));
  const read = (name) => (r.Columns[name] ? r.Columns[name].Primal : 0);
  const out = { kw: read('P'), kwh: read('E'), objective: r.ObjectiveValue };
  for (const [key, letter] of [['grid', 'g'], ['sold', 'x'], ['charge', 'c'], ['discharge', 'd'], ['stored', 's']]) {
    out[key] = Float64Array.from({ length: HOURS }, (_, t) => Math.max(0, read(letter + t)));
  }
  out.bill = yearBill(out.grid, out.sold, tariff);
  return out;
}

/** Size and bill saving from typical days only: about twenty times faster, for a first estimate. */
export async function quickEstimate(solver, net, tariff, battery, size) {
  const days = typicalDays(net, ratesOf(tariff)), cost = yearlyCost(battery);
  const r = await optimum(solver, program(days, battery, size));
  const kw = r.Columns.P.Primal, kwh = r.Columns.E.Primal;
  const peaks = new Float64Array(12);
  let before = 0;
  for (const k of days.steps) {
    before += k.weight * (Math.max(0, k.net) * k.price - Math.max(0, -k.net) * k.credit);
    peaks[k.month] = Math.max(peaks[k.month], k.net);
  }
  before += peaks.reduce((sum, x, m) => sum + x * days.demand[m], 0);
  return { kw, kwh, billSaving: before - (r.ObjectiveValue - cost.perKw * kw - cost.perKwh * kwh) };
}

// ---------------------------------------------------------------- the two controllers without a forecast

/** How each one sets its aim: from how many past days, and how often. */
export const RULES = {
  simple: { aimDays: 28, every: 'month' },
  tracker: { aimDays: 7, every: 'day' },
};
const LOOK_BACK = 28, RESERVE = 2; // both keep back twice the energy that the hardest of the past 28 days needed

// The lowest grid import this battery could have held on day d, starting full and not recharging.
function lowestCap(net, d, size, eta) {
  let hi = 0;
  for (let h = 0; h < 24; h++) hi = Math.max(hi, net[d * 24 + h]);
  let lo = Math.max(0, hi - size.kw);
  for (let k = 0; k < 30; k++) {
    const cap = (lo + hi) / 2;
    let need = 0;
    for (let h = 0; h < 24; h++) need += Math.max(0, net[d * 24 + h] - cap) / eta;
    if (need > size.kwh) lo = cap; else hi = cap;
  }
  return hi;
}

// Today's hours worth discharging in: the dearest ones, as many as a full battery lasts, if they beat the cost of
// refilling in the cheapest ones. Refilling waits for a price below the day's mean.
function dayPlan(price, d, { kw, kwh }, efficiency, plan) {
  const today = price.subarray(d * 24, d * 24 + 24), order = Array.from(today.keys()).sort((a, b) => today[b] - today[a] || a - b);
  const n = Math.min(12, Math.ceil((kwh * Math.sqrt(efficiency)) / kw - 1e-9)), refill = order.slice(24 - n).reduce((sum, h) => sum + today[h], 0) / n, mean = today.reduce((a, b) => a + b, 0) / 24;
  for (let h = 0; h < 24; h++) plan[h] = today[h] <= mean ? -1 : 0;
  for (const h of order.slice(0, n)) if (today[h] * efficiency > refill) plan[h] = 1;
}

/**
 * A controller with no forecast. It knows the load up to now and today's 24 prices, which a day-ahead market
 * publishes the day before. It defends an aim: the highest of the caps it could have held on the past days, or
 * the month's billed peak so far if that is higher, since shaving below what is already billed saves nothing.
 * The billed peak starts again at zero each month. `rule` says how the aim is set. What the battery need not keep
 * back goes to the day's dearest hours. January looks back into the same year's December.
 * Without a demand charge there is no peak to hold.
 */
export function controller(net, tariff, battery, size, { aimDays, every } = RULES.simple) {
  const eta = Math.sqrt(battery.roundTripEfficiency), { kw, kwh } = size, { price } = ratesOf(tariff);
  const make = () => new Float64Array(HOURS);
  const grid = make(), sold = make(), charge = make(), discharge = make(), stored = make(), cap = make();
  const back = (d, k) => (d - k + 365) % 365;
  const could = Float64Array.from({ length: 365 }, (_, d) => lowestCap(net, d, size, eta)), reserve = new Float64Array(25), plan = new Int8Array(24);
  let level = 0, target = 0, billed = 0; // the year starts with an empty battery, so no energy is free

  for (let t = 0; t < HOURS; t++) {
    const h = HOUR[t], d = DAY[t];
    if (h === 0) {
      const newMonth = d === 0 || MONTH[t] !== MONTH[t - 1];
      if (newMonth) billed = 0;
      if (newMonth || every === 'day') {
        target = 0;
        for (let k = 1; k <= aimDays; k++) target = Math.max(target, could[back(d, k)]);
        if (!(tariff.demandCharge > 0)) target = Infinity;
      }
      reserve.fill(0);
      const hold = Math.max(target, billed);
      for (let k = 1; k <= LOOK_BACK; k++) {
        let need = 0;
        for (let q = 23; q >= 0; q--) {
          need += Math.min(kw, Math.max(0, net[back(d, k) * 24 + q] - hold)) / eta;
          reserve[q] = Math.max(reserve[q], need);
        }
      }
      dayPlan(price, d, size, battery.roundTripEfficiency, plan);
    }
    const hold = Math.max(target, billed), keep = Math.min(kwh, RESERVE * reserve[h + 1]), room = (goal) => Math.max(0, goal - level) / eta;
    let c = 0, x = 0;
    if (net[t] > hold) x = Math.min(kw, net[t] - hold, level * eta); // hold the aim
    else if (net[t] < 0) c = Math.min(kw, -net[t], room(kwh)); // store spare solar
    else if (plan[h] > 0 && level > keep) x = Math.min(kw, net[t], (level - keep) * eta); // use what need not be kept
    else c = Math.min(kw, hold - net[t], room(plan[h] < 0 ? kwh : keep)); // refill below the aim
    stored[t] = level;
    level = Math.min(kwh, Math.max(0, level + eta * c - x / eta));
    charge[t] = c;
    discharge[t] = x;
    cap[t] = hold;
    grid[t] = Math.max(0, net[t] + c - x);
    sold[t] = Math.max(0, x - c - net[t]);
    billed = Math.max(billed, grid[t]);
  }
  return { kw, kwh, grid, sold, charge, discharge, stored, cap, bill: yearBill(grid, sold, tariff) };
}

/** The battery size that suits a controller best, by trying sizes, `first` among them, and then refining around the winner. */
export function bestForController(net, tariff, battery, rule, first = null) {
  const cost = yearlyCost(battery), before = billWithout(net, tariff).total;
  let peak = 0;
  for (const x of net) peak = Math.max(peak, x);
  let best = { kw: 0, kwh: 0, billSaving: 0, netSaving: 0 };
  const attempt = (kw, hours) => {
    const kwh = kw * hours, billSaving = before - controller(net, tariff, battery, { kw, kwh }, rule).bill.total;
    const netSaving = billSaving - cost.perKw * kw - cost.perKwh * kwh - cost.fixed;
    if (netSaving > best.netSaving) best = { kw, kwh, billSaving, netSaving };
  };
  if (first) attempt(first.kw, first.kwh / first.kw);
  for (const share of [0.03, 0.06, 0.1, 0.15, 0.2, 0.27, 0.35, 0.45]) for (const hours of [1, 1.5, 2, 3, 4]) attempt(share * peak, hours);
  if (best.kw > 0) {
    const { kw, kwh } = best;
    for (const a of [0.8, 0.9, 1, 1.12, 1.25]) for (const b of [0.8, 0.9, 1, 1.12, 1.25]) attempt(kw * a, (kwh / kw) * b);
  }
  return best;
}
