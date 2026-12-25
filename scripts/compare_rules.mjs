// Is tracking the bill an improvement, and how long a memory does it need? Tries it on 400 random buildings that
// were not used to design it, half of them with solar, against the simple controller running the same battery.
import { readFileSync } from 'node:fs';
import { buildSite, resolveCase } from '../engine/case.js';
import { RULES, billWithout, controller } from '../engine/dispatch.js';
import { randomFrom } from '../engine/random.js';

const market = JSON.parse(readFileSync(new URL('../market/demo-market.json', import.meta.url))), tariffs = Object.keys(market.tariffs);
const cases = Array.from({ length: 400 }, (_, i) => {
  const seed = 1000 + i, rand = randomFrom(seed), between = (a, b) => a + (b - a) * rand();
  const { inputs, problems } = resolveCase({
    building: { baseShare: between(0.12, 0.62), openHour: Math.floor(between(5, 11)), openHours: Math.floor(between(6, 22)), weekendShare: rand(), coolingShare: between(0, 0.5), spikeShare: between(0, 0.4), spikeDays: between(0, 0.6), noise: between(0.01, 0.06), seed },
    solar: { shareOfUse: i % 2 ? between(0.2, 0.7) : 0, seed }, tariff: { type: tariffs[i % tariffs.length], demandCharge: 30, supplySeed: seed },
  }, market);
  if (problems.length) throw new Error(problems.join(' '));
  const { net } = buildSite(inputs), kw = inputs.building.peakKw * between(0.08, 0.22), size = { kw, kwh: kw * between(1, 3) }, before = billWithout(net, inputs.tariff).total;
  return (rule) => before - controller(net, inputs.tariff, inputs.battery, size, rule).bill.total;
});
const at = (list, share) => `${(100 * [...list].sort((a, b) => a - b)[Math.floor(share * (list.length - 1))]).toFixed(0)}%`.padStart(5), total = (list) => list.reduce((a, b) => a + b, 0);

const simple = cases.map((run) => run(RULES.simple));
console.log(`Bill saving of the bill tracker against the simple controller, ${cases.length} random buildings\n\nmemory and re-check   low 10%  median  top 10%   all together   better in  worse in`);
for (const [aimDays, every] of [[0, 'day'], [1, 'day'], [3, 'day'], [5, 'day'], [7, 'day'], [7, 'month'], [10, 'day'], [14, 'day'], [21, 'day'], [28, 'day']]) {
  const saving = cases.map((run) => run({ aimDays, every })), change = saving.map((s, i) => s / simple[i] - 1);
  console.log(`${String(aimDays).padStart(2)} days, each ${every.padEnd(5)}  ${at(change, 0.1)}   ${at(change, 0.5)}    ${at(change, 0.9)}          ${at([total(saving) / total(simple) - 1], 0)}   ${String(saving.filter((s, i) => s > simple[i] + 1).length).padStart(9)} ${String(saving.filter((s, i) => s < simple[i] - 1).length).padStart(9)}${aimDays === RULES.tracker.aimDays && every === RULES.tracker.every ? '   <- used' : ''}`);
}
