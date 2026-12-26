// Puts the page together: the map opens a case, the controls change it, workers solve it, the charts show it.
import { DAY, HOURS, MONTH, MONTHS, dayLabel } from '../engine/calendar.js';
import { resolveCase } from '../engine/case.js';
import { ratesOf } from '../engine/prices.js';
import { buildLoad, describeLoad } from '../engine/profiles.js';
import { makeRecord } from '../engine/record.js';
import { setUpAudit } from './audit.js';
import { buildingStrip, dayChart, dayShapes, loadShapes, monthlyPeaks, priceChart, priceShapes, savingBars } from './charts.js';
import { makeControls } from './controls.js';
import { byId, chart, html, legend, table } from './draw.js';
import { batterySize, capital, money, perKwh, percent, whole } from './format.js';
import { savingsMap } from './map.js';
import { latestOnly, makeRunner } from './runner.js';
import { fillTerms, term } from './terms.js';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const load = async (path) => {
  const r = await fetch(new URL(path, import.meta.url));
  if (!r.ok) throw new Error(`Could not load ${path}.`);
  return r.json();
};
const [market, index, bare, comstock] = await Promise.all(['../market/demo-market.json', '../data/map/index.json', '../data/map/solar-0.json', '../data/comstock.json'].map(load));

// ---------------------------------------------------------------- one case

const cellCase = (r, c, s, battery = {}) => ({ building: { type: 'generic', ...index.rows[r] }, tariff: { type: 'mixed', demandCharge: index.charges[c] }, solar: { shareOfUse: index.solar[s] }, battery });
const START = cellCase(2, index.charges.indexOf(30), 0); // the generic building as the market file has it
const quick = makeRunner(), full = makeRunner(), status = byId('status'), results = byId('results'), save = byId('save');
const drawBars = chart(byId('bars'), savingBars), drawMonths = chart(byId('months'), monthlyPeaks), drawDay = chart(byId('day'), dayChart), drawShape = chart(byId('shape'), loadShapes), drawPrices = chart(byId('prices'), priceChart);
let turn = 0, solved = null, timers = [];

const tell = (text, problem = false) => { status.textContent = text; status.classList.toggle('problem', problem); };
const caseName = ({ building, tariff, solar }) => `${market.buildings[building.type].label}, ${whole(building.peakKw)} kW peak, $${tariff.demandCharge} demand charge${solar.shareOfUse > 0 ? `, ${percent(solar.shareOfUse)} solar` : ''}`;

function openCase(file) {
  const { inputs, own, problems } = resolveCase(file, market), mine = ++turn;
  controls.show(file, inputs);
  timers.forEach(clearTimeout);
  full.cancel();
  save.disabled = true;
  if (problems.length) { tell(problems.join(' '), true); results.classList.add('working'); return; }

  const kw = buildLoad(inputs.building), about = describeLoad(kw);
  savings.mark(about.peakLasts, inputs.tariff.demandCharge);
  byId('case-name').textContent = caseName(inputs);
  showShape(kw, about, inputs.building.type);
  showPrices(inputs.tariff);
  results.classList.add('working');
  tell('Working…');
  timers = [setTimeout(() => estimate({ inputs, mine }), 60), setTimeout(() => solve({ inputs, own, mine }), 500)];
}

const estimate = latestOnly(async ({ inputs, mine }) => {
  try {
    const { result } = await quick.run({ kind: 'quick', inputs });
    if (mine !== turn || solved?.mine === mine) return;
    showResult(result, inputs);
    tell('First estimate from typical days. Now solving all 8,760 hours…');
  } catch { /* the full run reports what went wrong */ }
});

async function solve({ inputs, own, mine }) {
  const began = performance.now();
  try {
    const run = await full.run({ kind: 'full', inputs });
    if (mine !== turn) return;
    solved = { mine, inputs, own, ...run };
    showResult(run.result, inputs);
    showHours();
    results.classList.remove('working');
    const passed = run.checks.filter((c) => c.pass).length;
    tell(`Solved over all 8,760 hours in ${((performance.now() - began) / 1000).toFixed(1)} s. ${passed} of ${run.checks.length} checks passed.${passed < run.checks.length ? ` Failed: ${run.checks.filter((c) => !c.pass).map((c) => c.label.toLowerCase()).join('; ')}.` : ''}`, passed < run.checks.length);
    save.disabled = false;
  } catch (e) {
    if (mine === turn) tell(`This case could not be solved. ${e.message}`, true);
  }
}

const SIZED = { best: 'perfect foresight', 'best-for-tracker': 'the bill tracker', 'best-for-simple': 'the simple controller' };

function showResult(r, { battery: { size } }) {
  const p = r.perfectForesight.netSaving, b = r.billTracker.netSaving, s = r.simpleController.netSaving, has = r.battery.kw > 0;
  const answer = byId('answer'), strong = (x) => html('strong', {}, x);
  if (!has) answer.replaceChildren(size === 'best' ? 'No battery saves money here, even with perfect foresight.' : `No battery of any size saves money here with ${SIZED[size]}.`, r.nearMiss ? ` The closest, ${batterySize(r.nearMiss)}, would lose ${money(-r.nearMiss.netSaving)} a year.` : '');
  else {
    const saves = [[p, 'perfect foresight'], [b, 'the bill tracker'], [s, 'the simple controller']].filter(([x]) => x > 0).map(([, name]) => name);
    const lead = saves.length === 3 ? 'The battery saves money with all three' : saves.length ? `The battery saves money ${saves.length === 1 ? 'only ' : ''}with ${saves.join(' and ')}` : 'This battery loses money with all three';
    answer.replaceChildren(`${lead}. A year nets `, strong(money(p)), ' with perfect foresight, ', strong(money(b)), ' with the bill tracker and ', strong(money(s)), ' with the simple controller.');
  }

  byId('bars').hidden = !has;
  if (has) drawBars(r);
  const years = (x) => (x === null ? 'never' : `${x.toFixed(1)} years`), kept = (x) => (x.keptShare > 0 ? percent(x.keptShare) : 'none');
  const facts = [
    has && ['Battery', `${batterySize(r.battery)}${SIZED[size] ? `, sized for ${SIZED[size]}` : ''}, ${money(r.battery.installedCost)} installed`],
    has && ['Bill saving kept', `${kept(r.billTracker)} with the bill tracker, ${kept(r.simpleController)} with the simple controller`],
    has && ['Simple payback', `${years(r.perfectForesight.paybackYears)} with perfect foresight, ${years(r.billTracker.paybackYears)} with the bill tracker, ${years(r.simpleController.paybackYears)} with the simple controller`],
    ['Bill without a battery', `${money(r.billBefore.total)} a year, ${percent(r.billBefore.demand / r.billBefore.total)} of it demand charges`],
  ];
  byId('facts').replaceChildren(...facts.filter(Boolean).flatMap(([k, v]) => [html('dt', {}, k), html('dd', {}, v)]));
  if (has) controls.suggestSize(r.battery);
}

// ---------------------------------------------------------------- the hourly charts

function showShape(kw, about, type) {
  const typical = comstock.typical[type], shapes = dayShapes(kw, typical);
  byId('shape-note').textContent = `Load by hour of day, in kW. The yearly load factor is ${percent(about.loadFactor)} and a monthly peak lasts ${about.peakLasts.toFixed(1)} h.${typical ? ` The dashed line is ComStock's average for all buildings of this type, scaled to the same mean load.` : ''}`;
  legend(byId('shape-legend'), [['load', 'line', 'Average day'], ['band', '', 'Lowest to highest over the year'], ...(typical ? [['', 'dash', 'ComStock average']] : [])]);
  drawShape(shapes);
  table(byId('shape-table'), ['Hour', ...shapes.map((s) => s.label)], Array.from({ length: 24 }, (_, h) => [`${h}:00`, ...shapes.map((s) => whole(s.mean[h]))]));
}

function showPrices(tariff) {
  const rates = ratesOf(tariff), shapes = priceShapes(rates), top = rates.price.reduce((a, b) => Math.max(a, b), 0), [winter, summer] = [rates.demand[0], rates.demand[6]].map((x) => `$${x.toFixed(2)}`);
  byId('prices-note').textContent = `Supply plus delivery in $/kWh, by hour of day. The most expensive hour of the year costs ${perKwh(top, 2)}. The demand charge is ${winter === summer ? `${summer} all year` : `${summer} per kW from June to September and ${winter} in other months`}.`;
  legend(byId('prices-legend'), [['load', 'line', 'Average day'], ['band', '', 'Nine days in ten'], ['', 'dash', 'Delivery part']]);
  drawPrices(shapes);
  table(byId('prices-table'), ['Hour', ...shapes.map((s) => s.label)], Array.from({ length: 24 }, (_, h) => [`${h}:00`, ...shapes.map((s) => perKwh(s.mean[h]))]));
}

function showHours(month = null) {
  const { hours, inputs } = solved, { net, simple, tracker, perfect } = hours, { demand, price } = ratesOf(inputs.tariff);
  const none = new Float64Array(12);
  for (let t = 0; t < HOURS; t++) none[MONTH[t]] = Math.max(none[MONTH[t]], net[t]);
  const over = (run) => Array.from({ length: 12 }, (_, m) => (run.bill.peaks[m] - perfect.bill.peaks[m]) * demand[m]), sum = (list) => list.reduce((a, b) => a + b, 0);
  const extra = tracker ? over(tracker) : [...none]; // open on the month where the bill tracker lost the most
  const m = month ?? extra.indexOf(Math.max(...extra)), grid = tracker ? tracker.grid : net;
  let peakHour = -1;
  for (let t = 0; t < HOURS; t++) if (MONTH[t] === m && (peakHour < 0 || grid[t] > grid[peakHour] + 1e-6)) peakHour = t;
  const day = DAY[peakHour], label = dayLabel(day), S = simple?.bill.peaks[m], B = tracker?.bill.peaks[m], P = perfect?.bill.peaks[m];

  const both = simple ? [['load', 'line', 'Without a battery'], ['perfect', 'dot', 'Perfect foresight'], ['tracker', 'dot', 'Bill tracker'], ['simple', 'dot', 'Simple controller']] : [['load', 'line', 'Without a battery']];
  legend(byId('months-legend'), both);
  byId('months-note').textContent = simple ? `The highest hour of each month, in kW. Against perfect foresight, extra peaks cost ${money(sum(over(tracker)))} a year in demand charges with the bill tracker and ${money(sum(over(simple)))} with the simple controller. Pick a month to see its day.` : 'The highest hour of each month, in kW. No battery saves money here, so there is only the load.';
  drawMonths({ peaks: { none: [...none], simple: simple && [...simple.bill.peaks], tracker: tracker && [...tracker.bill.peaks], perfect: perfect && [...perfect.bill.peaks] }, selected: m, onSelect: (k) => { showHours(k); byId('months').querySelectorAll('.pick')[k]?.focus({ preventScroll: true }); } });
  table(byId('months-table'), ['Month', 'No battery', ...(simple ? ['Perfect', 'Tracker', 'Simple'] : [])], MONTHS.map((name, k) => [name, whole(none[k]), ...(simple ? [whole(perfect.bill.peaks[k]), whole(tracker.bill.peaks[k]), whole(simple.bill.peaks[k])] : [])]));

  legend(byId('day-legend'), [...both.map(([k, , text]) => [k, 'line', text]), ...(tracker && Number.isFinite(tracker.cap[peakHour]) ? [['', 'dash', "Bill tracker's aim"]] : [])]);
  byId('day-title').textContent = `The day that set ${MONTH_NAMES[m]}'s peak`;
  byId('day-note').textContent = !simple ? `On ${label} the load reached ${whole(none[m])} kW.` : B - P > 1
    ? `On ${label} the bill tracker let ${whole(B)} kW through${reason(peakHour)}. Perfect foresight held the month to ${whole(P)} kW, the simple controller to ${whole(S)} kW.`
    : `The bill tracker held ${MONTH_NAMES[m]} to ${whole(B)} kW, as well as perfect foresight. The simple controller let ${whole(S)} kW through.`;
  drawDay({ hours, day, price });
  const from = Math.max(0, Math.min(362, day - 1)) * 24;
  table(byId('day-table'), ['Hour', 'No battery', ...(simple ? ['Perfect', 'Tracker', 'Simple', 'Stored, perfect', 'Stored, tracker', 'Stored, simple'] : []), 'Price'], Array.from({ length: 72 }, (_, i) => from + i).map((t) => [`${dayLabel(DAY[t])}, ${t % 24}:00`, whole(net[t]), ...(simple ? [...[perfect, tracker, simple].map((r) => whole(r.grid[t] - r.sold[t])), ...[perfect, tracker, simple].map((r) => whole(r.stored[t]))] : []), perKwh(price[t])]));
}

// Why the bill tracker let its monthly peak through, read off the hour it happened.
function reason(t) {
  const { tracker: run } = solved.hours, aim = run.cap[t - (t % 24)], eta = Math.sqrt(solved.inputs.battery.roundTripEfficiency);
  if (!Number.isFinite(aim)) return '';
  if (run.grid[t] <= aim + 0.5) return `: it aimed for ${whole(aim)} kW, the best it could have done over the past week`;
  let sold = 0;
  for (let k = t - (t % 24); k < t; k++) if (solved.hours.net[k] <= run.cap[k]) sold += run.discharge[k];
  if (run.stored[t] * eta <= run.discharge[t] + 0.5) return `: it aimed for ${whole(aim)} kW, but the battery ran empty${sold > 0.1 * run.kwh ? ', having used some of its energy earlier that day' : ''}`;
  return `: it aimed for ${whole(aim)} kW, but the load rose further than the battery's ${whole(run.kw)} kW could cover`;
}

save.addEventListener('click', async () => {
  const { inputs, own, result, checks } = solved, record = await makeRecord({ title: caseName(inputs), inputs, own, result, checks, market });
  const url = URL.createObjectURL(new Blob([`${JSON.stringify(record, null, 2)}\n`], { type: 'application/json' }));
  html('a', { href: url, download: 'run.json' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
});

// ---------------------------------------------------------------- the 40 ComStock buildings

const drawBuildings = chart(byId('buildings'), buildingStrip), count = (n, of) => (n === 0 ? 'none' : n === of ? `all ${n}` : String(n));
function showBuildings(k) {
  const groups = savings.types.map(({ type }) => ({ type, list: comstock.buildings.filter((b) => b.type === type).map((b) => ({ ...b, ...b.runs[k], perfect: b.runs[k].perfect / b.runs[k].bill, tracker: b.runs[k].tracker / b.runs[k].bill, simple: b.runs[k].simple / b.runs[k].bill, perfectMoney: b.runs[k].perfect, trackerMoney: b.runs[k].tracker, simpleMoney: b.runs[k].simple })).sort((a, b) => b.perfect - a.perfect) }));
  const all = groups.flatMap((g) => g.list), saves = all.filter((b) => b.perfect > 0).length, tracked = all.filter((b) => b.tracker > 0).length, still = all.filter((b) => b.simple > 0).length, resized = all.filter((b) => b.best > 0).length;
  byId('buildings-note').replaceChildren(`At a $${comstock.charges[k]} demand charge a battery saves money in ${count(saves, 40)} of 40 buildings with perfect foresight `, term('perfect'), '. With the same batteries, it saves money in ', `${count(tracked, 40)} with the bill tracker `, term('tracker'), ` (${count(resized, 40)} with batteries sized for it) and in ${count(still, 40)} with the simple controller `, term('simple'), '.');
  drawBuildings({ groups, demandCharge: comstock.charges[k] });
  table(byId('buildings-table'), ['Building', 'Peak kW', 'Peak lasts', 'Battery', 'Perfect foresight', 'Bill tracker', 'Simple controller'], groups.flatMap((g) => g.list.map((b) => [`${capital(g.type)} ${b.id}`, whole(b.peakKw), `${b.peakLasts.toFixed(1)} h`, b.kw > 0 ? batterySize(b) : 'none', b.kw > 0 ? money(b.perfectMoney) : '', b.kw > 0 ? money(b.trackerMoney) : '', b.kw > 0 ? money(b.simpleMoney) : ''])));
}

// ---------------------------------------------------------------- start

const savings = savingsMap({ index, first: bare, load: (share) => load(`../data/map/solar-${Math.round(100 * share)}.json`), comstock, battery: market.battery, onOpen: (r, c, s, battery) => { openCase(cellCase(r, c, s, battery)); byId('case-title').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); } });
const controls = makeControls({ market, start: START, onChange: openCase });
legend(byId('buildings-legend'), [['perfect', 'dot', 'Perfect foresight'], ['tracker', 'dot', 'Bill tracker, same battery'], ['simple', 'dot', 'Simple controller, same battery'], ['load', 'dot', 'No battery saves']]);
byId('charges').append(...comstock.charges.map((x, k) => html('label', {}, html('input', { type: 'radio', name: 'charge', checked: k === 1, change: () => showBuildings(k) }), ` $${x} per kW`)));
showBuildings(1);
fillTerms();
setUpAudit({ runner: makeRunner(), market });
openCase(START);
